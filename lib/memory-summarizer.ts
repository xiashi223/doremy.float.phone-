// lib/memory-summarizer.ts
// Auto-summarization engine: summarizes short-term events into long-term memories.
// Trigger: every N events (configurable). Short-term events are NOT deleted after summarization.

import type { MemoryEntry } from "./memory-types";
import { DEFAULT_SUMMARIZATION_PROMPT } from "./memory-types";
import {
    loadMemoryConfig,
    loadMemoryEntries,
    saveMemoryEntry,
    deleteMemoryEntries,
    getEventCounter,
    saveMemorySummaryStatus,
    resetEventCounter,
    getLastSummarizedTimestamp,
    getLastCoreSummarizedTimestamp,
    setLastSummarizedTimestamp,
    incrementCoreMemoryCounter,
} from "./memory-storage";
import { resolveAuxiliaryApiConfig } from "./settings-storage";
import { loadNativeTimeline, formatTimelineForSummarization, filterTimelineByAllowedSources } from "./short-term-assembler";
import type { NativeTimelineEntry } from "./short-term-assembler";
import { generateEmbedding, resolveEmbeddingModel } from "./memory-embedding";
import { simpleLLMCall } from "./api-helpers";
import { maybeRunCoreMemoryPipeline, runCoreMemoryPipeline } from "./core-memory-builder";

/** Per-character lock to prevent concurrent summarization. */
const summarizingSet = new Set<string>();

/**
 * 心意手作工坊的点评/制作流水只属于短期时间线。
 * 这些是功能操作记录，不是角色关系事实；即使 custom_app 来源开关打开，
 * 也不应该被卷进长期记忆总结。已有历史条目不会被自动删除。
 */
function isShortTermOnlyCustomAppEntry(entry: NativeTimelineEntry): boolean {
    if (entry.sourceApp !== "custom_app") return false;
    const appId = String(entry.customAppId || "");
    return appId === "heartcraft.doris"
        || appId.startsWith("app_heartcraft.doris_")
        || entry.customAppName === "心意手作工坊";
}

/**
 * Check if summarization should run based on event counter, then execute.
 * Trigger: counter >= summarizationEventInterval.
 * API config is resolved from auxiliary binding (global, not per-character).
 */
export async function maybeRunSummarization(
    characterId: string,
    characterName: string,
    memoryWrites?: { writeLongTermMemory?: boolean; writeCoreMemory?: boolean },
): Promise<void> {
    const config = loadMemoryConfig();
    if (!config.autoSummarizeEnabled) return;

    const counter = getEventCounter(characterId);
    if (counter < config.summarizationEventInterval) return;

    if (summarizingSet.has(characterId)) return;
    summarizingSet.add(characterId);
    try {
        const result = await runSummarizationPipeline(characterId, characterName, memoryWrites);
        saveMemorySummaryStatus(characterId, {
            at: new Date().toISOString(),
            ok: result.success,
            error: result.success ? undefined : result.error,
            eventCount: counter,
        });
    } finally {
        summarizingSet.delete(characterId);
    }
}

/**
 * Run the full summarization pipeline.
 * Reads events since last summarization, summarizes them, saves as long-term memory.
 * Does NOT delete short-term events — they are only trimmed by token budget elsewhere.
 * API config is resolved from auxiliary binding (global, not per-character).
 */
export async function runSummarizationPipeline(
    characterId: string,
    characterName: string,
    options?: {
        force?: boolean;
        /** 手动指定总结起点（覆盖进度水位线）；force 为真时忽略 */
        sinceTimestamp?: string;
        writeLongTermMemory?: boolean;
        writeCoreMemory?: boolean;
    }
): Promise<{ success: boolean; error?: string }> {
    const config = loadMemoryConfig();

    // Resolve API from auxiliary binding
    const apiConfig = resolveAuxiliaryApiConfig("memorySummaryApiConfigId");
    if (!apiConfig) {
        return { success: false, error: "未配置记忆总结 API（请在绑定配置 → 辅助API绑定中设置）" };
    }

    // Read native app data (chat messages, moments) directly — no separate event log
    const coreOnly = options?.writeLongTermMemory === false && options?.writeCoreMemory !== false;
    const afterTimestamp = options?.force
        ? undefined
        : options?.sinceTimestamp ?? (
            coreOnly
                ? getLastCoreSummarizedTimestamp(characterId)
                : getLastSummarizedTimestamp(characterId)
        ) ?? undefined;
    // 长期总结来源独立于短期提示词来源开关；关闭短期注入不应阻止重要经历进入长期记忆。
    // 心意手作等纯操作流水例外：它们只走短期时间线，不参与长期总结。
    const allEntries = filterTimelineByAllowedSources(
        loadNativeTimeline(characterId, { ...(afterTimestamp ? { afterTimestamp } : {}), memoryTarget: options?.writeLongTermMemory === false ? "core" : "long_term" }),
        config.longTermAllowedSources ?? config.shortTermAllowedSources,
    ).filter(entry => !isShortTermOnlyCustomAppEntry(entry) && entry.sourceDetail !== "life_shared_event");

    if (allEntries.length < 4) {
        if (!options?.force) resetEventCounter(characterId);
        return { success: false, error: allEntries.length === 0 ? "没有可总结的事件" : "事件不足 4 条" };
    }

    const formatted = formatTimelineForSummarization(allEntries);
    if (!formatted) return { success: false, error: "格式化事件数据失败" };

    const { eventsText, earliest, latest } = formatted;

    // Use user-editable prompt template from config, with placeholder substitution
    const promptTemplate = config.summarizationPrompt?.trim() || DEFAULT_SUMMARIZATION_PROMPT;
    const summaryPrompt = promptTemplate
        .replace(/\{\{char\}\}/gi, characterName)
        .replace(/\{\{earliest\}\}/gi, earliest)
        .replace(/\{\{latest\}\}/gi, latest)
        .replace(/\{\{events\}\}/gi, eventsText);

    // Call LLM for summarization — compatible with all providers
    // label 用于在「底层调用大模型日志」中标识这是记忆总结调用
    const result = await simpleLLMCall(
        apiConfig,
        [{ role: "user", content: summaryPrompt }],
        { temperature: 0.3, label: `记忆总结·${characterName}` },
    );

    if (!result.content) {
        return { success: false, error: result.error || "LLM 返回了空内容" };
    }

    if (result.wasTruncated) {
        console.warn("[MemorySummarizer] Summary generation truncated:", result.finishReason);
        return { success: false, error: "记忆总结结果疑似被截断，已取消入库，请稍后重试或提高模型输出上限" };
    }

    const summary = result.content;

    // Generate embedding for the summary (only if vector recall is enabled)
    let embedding: number[] | undefined;
    const embeddingApiConfig = config.vectorRecallEnabled ? resolveAuxiliaryApiConfig("embeddingApiConfigId") : null;
    if (embeddingApiConfig && resolveEmbeddingModel(embeddingApiConfig)) {
        try {
            const emb = await generateEmbedding(summary, embeddingApiConfig);
            if (emb) embedding = emb;
        } catch { /* ignore */ }
    }

    // Determine sourceApp: use the most common source among summarized entries
    const sourceCounts = new Map<string, number>();
    for (const e of allEntries) {
        sourceCounts.set(e.sourceApp, (sourceCounts.get(e.sourceApp) || 0) + 1);
    }
    let dominantSource = "chat";
    let maxCount = 0;
    for (const [src, count] of sourceCounts) {
        if (count > maxCount) { dominantSource = src; maxCount = count; }
    }
    const sourceSessionIds = Array.from(new Set(
        allEntries
            .map(entry => entry.sessionId)
            .filter((sessionId): sessionId is string => Boolean(sessionId)),
    ));

    // 保存目标分别受分线开关控制；关闭写入不会删除已有记忆。
    const now = new Date().toISOString();
    if (options?.writeLongTermMemory !== false) {
        const longTermEntry: MemoryEntry = {
            id: `mem_lt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            characterId,
            sourceApp: dominantSource as MemoryEntry["sourceApp"],
            type: "long_term",
            content: summary,
            embedding,
            importance: 0.8,
            createdAt: now,
            updatedAt: now,
            metadata: {
                summarizedEvents: allEntries.length,
                timeSpan: `${earliest} ~ ${latest}`,
                sourceSessionIds,
            },
        };
        await saveMemoryEntry(longTermEntry);
        setLastSummarizedTimestamp(characterId, latest);

        const allLongTerm = await loadMemoryEntries(characterId);
        if (allLongTerm.length > config.maxLongTermEntries) {
            const excess = allLongTerm.slice(0, allLongTerm.length - config.maxLongTermEntries);
            await deleteMemoryEntries(excess.map(e => e.id));
        }
    }

    resetEventCounter(characterId);
    if (options?.writeCoreMemory !== false) {
        incrementCoreMemoryCounter(characterId);
        if (options?.writeLongTermMemory === false) {
            await runCoreMemoryPipeline(characterId, characterName, {
                force: true,
                additionalSummary: {
                    content: summary,
                    createdAt: now,
                    sourceApp: dominantSource as MemoryEntry["sourceApp"],
                    sourceSessionIds,
                },
            });
        } else {
            await maybeRunCoreMemoryPipeline(characterId, characterName);
        }
    }

    console.log(`[MemorySummarizer] Summarized ${allEntries.length} entries`);
    return { success: true };
}

export type ManualExtractionFilter =
    | { mode: "session"; targetKey: string }
    | { mode: "recent_hours"; hours: number }
    | { mode: "date_range"; startDate: string; endDate: string };

export type ManualExtractionSessionOption = {
    key: string;
    label: string;
    count: number;
    latestAt: string;
};

function sessionKeyForEntry(entry: NativeTimelineEntry): { key: string; label: string } {
    if (entry.sourceApp === "chat" && entry.sourceDetail === "group") {
        const gid = entry.groupSessionId || entry.sessionId || "group";
        return { key: `group:${gid}`, label: `群聊 · ${entry.groupName || "未命名群聊"}` };
    }
    if (entry.sourceApp === "chat" && entry.sourceDetail === "chat_offline") {
        return { key: "chat:offline", label: "线下聊天记录" };
    }
    if (entry.sourceApp === "chat") {
        return { key: "chat:direct", label: "私聊对话" };
    }
    const appLabels: Record<string, string> = {
        moments: "朋友圈",
        checkphone: "查手机",
        diary: "手记与便签",
        story: "剧情与小剧场",
        vn: "漫卷",
        map: "地图冒险",
        game: "内置小游戏",
        xiaohongshu: "小红书",
        interview_magazine: "在场访谈",
        cocreate: "共创",
        life: "生活系统",
        photo_wall: "照片墙",
        watch: "一起看",
        global_watch: "全局陪看",
        memo: "备忘录",
        custom_app: entry.customAppName ? `应用 · ${entry.customAppName}` : "自定义应用",
    };
    return { key: `app:${entry.sourceApp}`, label: appLabels[entry.sourceApp] || `应用 · ${entry.sourceApp}` };
}

/** 列出该角色可按会话/来源提炼的选项（基于真实未删短期时间线） */
export function listManualExtractionSessions(characterId: string): ManualExtractionSessionOption[] {
    const config = loadMemoryConfig();
    const allEntries = filterTimelineByAllowedSources(
        loadNativeTimeline(characterId, { memoryTarget: "long_term" }),
        config.longTermAllowedSources ?? config.shortTermAllowedSources,
    ).filter(entry => !isShortTermOnlyCustomAppEntry(entry) && entry.sourceDetail !== "life_shared_event");
    const map = new Map<string, ManualExtractionSessionOption>();
    for (const entry of allEntries) {
        const { key, label } = sessionKeyForEntry(entry);
        const existing = map.get(key);
        if (!existing) {
            map.set(key, { key, label, count: 1, latestAt: entry.timestamp });
        } else {
            existing.count += 1;
            if (entry.timestamp > existing.latestAt) existing.latestAt = entry.timestamp;
        }
    }
    return Array.from(map.values()).sort((a, b) => b.latestAt.localeCompare(a.latestAt));
}

/** 按会话 / 连续时间 / 指定日期范围预览命中的短期事件记录（不改自动总结进度、不删原文） */
export function previewManualExtractionEntries(
    characterId: string,
    filter: ManualExtractionFilter,
): NativeTimelineEntry[] {
    const config = loadMemoryConfig();
    const allEntries = filterTimelineByAllowedSources(
        loadNativeTimeline(characterId, { memoryTarget: "long_term" }),
        config.longTermAllowedSources ?? config.shortTermAllowedSources,
    ).filter(entry => !isShortTermOnlyCustomAppEntry(entry) && entry.sourceDetail !== "life_shared_event");

    if (filter.mode === "session") {
        return allEntries.filter(entry => sessionKeyForEntry(entry).key === filter.targetKey);
    }
    if (filter.mode === "recent_hours") {
        const hours = Math.max(1, Number(filter.hours) || 24);
        const cutoffIso = new Date(Date.now() - hours * 3600_000).toISOString();
        return allEntries.filter(entry => entry.timestamp >= cutoffIso);
    }
    const startMs = filter.startDate ? new Date(`${filter.startDate}T00:00:00`).getTime() : NaN;
    const endMs = filter.endDate ? new Date(`${filter.endDate}T23:59:59.999`).getTime() : NaN;
    return allEntries.filter(entry => {
        const ts = Date.parse(entry.timestamp);
        if (!Number.isFinite(ts)) return false;
        if (Number.isFinite(startMs) && ts < startMs) return false;
        if (Number.isFinite(endMs) && ts > endMs) return false;
        return true;
    });
}

/** 基于命中的事件生成可编辑的长期记忆草稿（不推进自动总结水位线、不删原文、不自动入库） */
export async function generateManualExtractionDraft(
    characterId: string,
    characterName: string,
    entries: NativeTimelineEntry[],
): Promise<{
    success: boolean;
    draft?: string;
    earliest?: string;
    latest?: string;
    dominantSource?: MemoryEntry["sourceApp"];
    sourceSessionIds?: string[];
    error?: string;
}> {
    if (entries.length === 0) {
        return { success: false, error: "所选范围内没有命中的事件记录" };
    }
    const config = loadMemoryConfig();
    const apiConfig = resolveAuxiliaryApiConfig("memorySummaryApiConfigId");
    if (!apiConfig) {
        return { success: false, error: "未配置记忆总结 API（请在绑定配置 → 辅助API绑定中设置）" };
    }
    const formatted = formatTimelineForSummarization(entries);
    if (!formatted) return { success: false, error: "格式化事件数据失败" };
    const { eventsText, earliest, latest } = formatted;
    const promptTemplate = config.summarizationPrompt?.trim() || DEFAULT_SUMMARIZATION_PROMPT;
    const summaryPrompt = promptTemplate
        .replace(/\{\{char\}\}/gi, characterName)
        .replace(/\{\{earliest\}\}/gi, earliest)
        .replace(/\{\{latest\}\}/gi, latest)
        .replace(/\{\{events\}\}/gi, eventsText);

    const result = await simpleLLMCall(
        apiConfig,
        [{ role: "user", content: summaryPrompt }],
        { temperature: 0.3, label: `记忆手动提炼·${characterName}` },
    );
    if (!result.content) {
        return { success: false, error: result.error || "LLM 返回了空内容" };
    }
    if (result.wasTruncated) {
        return { success: false, error: "提炼草稿疑似被截断，请缩小范围或提高模型输出上限后重试" };
    }

    const sourceCounts = new Map<string, number>();
    for (const e of entries) {
        sourceCounts.set(e.sourceApp, (sourceCounts.get(e.sourceApp) || 0) + 1);
    }
    let dominantSource = "chat";
    let maxCount = 0;
    for (const [src, count] of sourceCounts) {
        if (count > maxCount) { dominantSource = src; maxCount = count; }
    }
    const sourceSessionIds = Array.from(new Set(
        entries.map(entry => entry.sessionId).filter((sid): sid is string => Boolean(sid)),
    ));

    return {
        success: true,
        draft: result.content.trim(),
        earliest,
        latest,
        dominantSource: dominantSource as MemoryEntry["sourceApp"],
        sourceSessionIds,
    };
}
