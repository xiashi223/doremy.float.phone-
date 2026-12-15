"use client";

import { useMemo, useState } from "react";
import { Check, Sparkles, X } from "lucide-react";
import type { MemoryEntry } from "@/lib/memory-types";
import { loadMemoryConfig, saveMemoryEntry } from "@/lib/memory-storage";
import {
    generateManualExtractionDraft,
    listManualExtractionSessions,
    previewManualExtractionEntries,
    type ManualExtractionFilter,
} from "@/lib/memory-summarizer";
import { resolveAuxiliaryApiConfig } from "@/lib/settings-storage";
import { generateEmbedding, resolveEmbeddingModel } from "@/lib/memory-embedding";

const formatDateInput = (date: Date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
};

const formatShortTime = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
};

export function MemoryRangeExtractModal({
    characterId,
    characterName,
    onClose,
    onSaved,
    onNotice,
}: {
    characterId: string;
    characterName: string;
    onClose: () => void;
    onSaved: (entry: MemoryEntry) => void;
    onNotice?: (message: string) => void;
}) {
    const sessions = useMemo(() => listManualExtractionSessions(characterId), [characterId]);
    const [mode, setMode] = useState<"session" | "recent_hours" | "date_range">("recent_hours");
    const [targetKey, setTargetKey] = useState<string>(() => sessions[0]?.key || "chat:direct");
    const [hours, setHours] = useState<number>(24);
    const [startDate, setStartDate] = useState<string>(() => formatDateInput(new Date(Date.now() - 3 * 86400_000)));
    const [endDate, setEndDate] = useState<string>(() => formatDateInput(new Date()));

    const [generating, setGenerating] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [draft, setDraft] = useState<string | null>(null);
    const [draftMeta, setDraftMeta] = useState<{
        earliest?: string;
        latest?: string;
        dominantSource?: MemoryEntry["sourceApp"];
        sourceSessionIds?: string[];
        count: number;
    } | null>(null);

    const filter: ManualExtractionFilter = useMemo(() => {
        if (mode === "session") return { mode: "session", targetKey };
        if (mode === "date_range") return { mode: "date_range", startDate, endDate };
        return { mode: "recent_hours", hours };
    }, [mode, targetKey, hours, startDate, endDate]);

    const matched = useMemo(() => previewManualExtractionEntries(characterId, filter), [characterId, filter]);

    const handleGenerate = async () => {
        if (generating || matched.length === 0) return;
        setGenerating(true);
        setError("");
        try {
            const res = await generateManualExtractionDraft(characterId, characterName, matched);
            if (!res.success || !res.draft) {
                setError(res.error || "生成草稿失败");
                return;
            }
            setDraft(res.draft);
            setDraftMeta({
                earliest: res.earliest,
                latest: res.latest,
                dominantSource: res.dominantSource,
                sourceSessionIds: res.sourceSessionIds,
                count: matched.length,
            });
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setGenerating(false);
        }
    };

    const handleSave = async () => {
        if (saving || !draft?.trim()) return;
        setSaving(true);
        setError("");
        try {
            const content = draft.trim();
            const config = loadMemoryConfig();
            let embedding: number[] | undefined;
            const embeddingApi = config.vectorRecallEnabled ? resolveAuxiliaryApiConfig("embeddingApiConfigId") : null;
            if (embeddingApi && resolveEmbeddingModel(embeddingApi)) {
                try { embedding = (await generateEmbedding(content, embeddingApi)) ?? undefined; } catch { /* ignore */ }
            }
            const now = new Date().toISOString();
            const entry: MemoryEntry = {
                id: `mem_lt_extract_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                characterId,
                sourceApp: draftMeta?.dominantSource ?? "chat",
                type: "long_term",
                content,
                embedding,
                importance: 0.85,
                createdAt: now,
                updatedAt: now,
                metadata: {
                    origin: "user_manual",
                    manualExtraction: true,
                    summarizedEvents: draftMeta?.count ?? matched.length,
                    timeSpan: draftMeta?.earliest && draftMeta?.latest ? `${draftMeta.earliest} ~ ${draftMeta.latest}` : undefined,
                    sourceSessionIds: draftMeta?.sourceSessionIds,
                },
            };
            // 注意：绝不推进 lastSummarizedTimestamp，不重置自动总结计数，不删原文。
            await saveMemoryEntry(entry);
            onNotice?.("已入库一条手动提炼的长期记忆（未影响自动总结进度）");
            onSaved(entry);
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="modal-overlay modal-overlay-bottom" data-ui="modal" onClick={() => (!generating && !saving ? onClose() : undefined)}>
            <div className="modal-sheet" data-ui="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxHeight: "86vh", display: "flex", flexDirection: "column" }}>
                <div className="modal-header" data-ui="modal-header">
                    <button className="modal-header-btn modal-header-btn-muted" onClick={onClose} disabled={generating || saving} aria-label="关闭">
                        <X size={18} />
                    </button>
                    <h3 className="modal-title">按范围手动提炼</h3>
                    <span style={{ width: 32 }} />
                </div>
                <div className="modal-body" data-ui="modal-body" style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 12 }}>
                    <p className="ts-12 text-secondary" style={{ margin: 0, lineHeight: 1.55 }}>
                        先预览命中记录 → 生成可编辑草稿 → 确认入库。不会推进自动总结进度，也不会删除任何原文。
                    </p>

                    {draft === null ? (
                        <>
                            <div className="flex gap-2">
                                {([
                                    { id: "recent_hours" as const, label: "连续时间" },
                                    { id: "date_range" as const, label: "指定日期" },
                                    { id: "session" as const, label: "按会话/来源" },
                                ]).map((tab) => (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => setMode(tab.id)}
                                        className={`flex-1 rounded-xl px-2.5 py-2 text-xs font-medium transition ${mode === tab.id ? "ui-btn-primary" : "ui-btn-outline"}`}
                                    >
                                        {tab.label}
                                    </button>
                                ))}
                            </div>

                            {mode === "recent_hours" && (
                                <div className="flex flex-col gap-2">
                                    <div className="flex flex-wrap gap-1.5">
                                        {[6, 12, 24, 48, 72, 168].map((h) => (
                                            <button
                                                key={h}
                                                type="button"
                                                onClick={() => setHours(h)}
                                                className={`rounded-full px-3 py-1 text-xs ${hours === h ? "ui-btn-primary" : "ui-btn-outline"}`}
                                            >
                                                {h >= 24 ? `最近 ${h / 24} 天` : `最近 ${h} 小时`}
                                            </button>
                                        ))}
                                    </div>
                                    <label className="flex items-center gap-2 text-xs text-secondary">
                                        <span>自定义小时数</span>
                                        <input
                                            type="number"
                                            min={1}
                                            max={2160}
                                            value={hours}
                                            onChange={(e) => setHours(Math.max(1, Number(e.target.value) || 1))}
                                            className="ui-input w-24"
                                        />
                                    </label>
                                </div>
                            )}

                            {mode === "date_range" && (
                                <div className="grid grid-cols-2 gap-2">
                                    <label className="flex flex-col gap-1 text-xs text-secondary">
                                        <span>开始日期</span>
                                        <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="ui-input" />
                                    </label>
                                    <label className="flex flex-col gap-1 text-xs text-secondary">
                                        <span>结束日期</span>
                                        <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="ui-input" />
                                    </label>
                                </div>
                            )}

                            {mode === "session" && (
                                <div className="flex flex-col gap-1.5">
                                    {sessions.length === 0 ? (
                                        <p className="ts-12 text-secondary">当前暂无可提炼的会话记录。</p>
                                    ) : (
                                        <select value={targetKey} onChange={(e) => setTargetKey(e.target.value)} className="ui-select w-full">
                                            {sessions.map((s) => (
                                                <option key={s.key} value={s.key}>
                                                    {s.label}（{s.count} 条 · 最近 {formatShortTime(s.latestAt)}）
                                                </option>
                                            ))}
                                        </select>
                                    )}
                                </div>
                            )}

                            <div className="rounded-xl p-3" style={{ background: "var(--c-input)", border: "1px solid var(--c-panel-border)" }}>
                                <div className="flex items-center justify-between text-xs font-medium">
                                    <span>命中预览：{matched.length} 条记录</span>
                                    {matched.length > 0 && (
                                        <span className="text-[11px] text-secondary">
                                            {formatShortTime(matched[0].timestamp)} ~ {formatShortTime(matched[matched.length - 1].timestamp)}
                                        </span>
                                    )}
                                </div>
                                {matched.length > 0 ? (
                                    <div className="mt-2 flex max-h-40 flex-col gap-1.5 overflow-y-auto pr-1 text-[11px] text-secondary">
                                        {matched.slice(-8).map((item) => (
                                            <div key={item.id} className="truncate">
                                                [{formatShortTime(item.timestamp)}] {item.content.replace(/\s+/g, " ").slice(0, 90)}
                                            </div>
                                        ))}
                                        {matched.length > 8 && (
                                            <div className="text-[10px] opacity-70">仅展示最近 8 条预览，全部 {matched.length} 条都会参与提炼</div>
                                        )}
                                    </div>
                                ) : (
                                    <div className="mt-1.5 text-xs text-secondary">当前条件下没有命中任何记录，请调整范围。</div>
                                )}
                            </div>

                            {error && <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-600">{error}</div>}

                            <button
                                type="button"
                                className="ui-btn ui-btn-primary w-full"
                                disabled={generating || matched.length === 0}
                                onClick={() => { void handleGenerate(); }}
                            >
                                <Sparkles size={14} className="mr-1 inline" />
                                {generating ? "正在生成提炼草稿..." : `生成提炼草稿（${matched.length} 条）`}
                            </button>
                        </>
                    ) : (
                        <>
                            <div className="flex items-center justify-between text-xs text-secondary">
                                <span>草稿已生成（基于 {draftMeta?.count ?? matched.length} 条记录），可自由修改后再入库：</span>
                                <button type="button" className="underline" onClick={() => setDraft(null)} disabled={saving}>重选范围</button>
                            </div>
                            <textarea
                                className="ui-textarea"
                                rows={8}
                                value={draft}
                                disabled={saving}
                                onChange={(e) => setDraft(e.target.value)}
                            />
                            {error && <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-600">{error}</div>}
                            <div className="flex gap-2">
                                <button type="button" className="ui-btn ui-btn-outline flex-1" onClick={() => setDraft(null)} disabled={saving}>返回重选</button>
                                <button type="button" className="ui-btn ui-btn-primary flex-1" onClick={() => { void handleSave(); }} disabled={saving || !draft.trim()}>
                                    <Check size={14} className="mr-1 inline" />
                                    {saving ? "正在入库..." : "确认入库"}
                                </button>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
