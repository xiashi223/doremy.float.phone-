// lib/group-activities.ts
// Pure helpers for group polls (群投票) and group chains (群接龙).
// All mutations return new objects so React state & IndexedDB stay consistent.

import type { ChatMessage } from "./chat-storage";

export type GroupPollOption = {
    id: string;
    text: string;
    voterKeys: string[];
};

export type GroupPollData = {
    pollId: string;
    title: string;
    multiple: boolean;
    status: "open" | "closed";
    creatorKey: string;
    creatorName: string;
    options: GroupPollOption[];
    createdAt: string;
    closedAt?: string;
};

export type GroupChainEntry = {
    key: string;
    name: string;
    text: string;
    updatedAt: string;
};

export type GroupChainData = {
    chainId: string;
    title: string;
    example?: string;
    status: "open" | "closed";
    creatorKey: string;
    creatorName: string;
    entries: GroupChainEntry[];
    createdAt: string;
    closedAt?: string;
};

function makeShortId(prefix: string): string {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createGroupPollData(params: {
    title: string;
    options: string[];
    multiple?: boolean;
    creatorKey: string;
    creatorName: string;
}): GroupPollData {
    const cleanOptions = params.options
        .map(item => item.trim().slice(0, 48))
        .filter(Boolean)
        .slice(0, 8);
    return {
        pollId: makeShortId("poll"),
        title: params.title.trim().slice(0, 60) || "群投票",
        multiple: Boolean(params.multiple),
        status: "open",
        creatorKey: params.creatorKey,
        creatorName: params.creatorName.trim() || "群成员",
        options: cleanOptions.map((text, idx) => ({
            id: `opt_${idx + 1}`,
            text,
            voterKeys: [],
        })),
        createdAt: new Date().toISOString(),
    };
}

export function toggleGroupPollVote(
    poll: GroupPollData,
    voterKey: string,
    optionId: string,
): GroupPollData {
    if (poll.status !== "open" || !voterKey) return poll;
    const exists = poll.options.some(opt => opt.id === optionId);
    if (!exists) return poll;

    const nextOptions = poll.options.map(opt => {
        const hasVoted = opt.voterKeys.includes(voterKey);
        if (opt.id === optionId) {
            return {
                ...opt,
                voterKeys: hasVoted
                    ? opt.voterKeys.filter(k => k !== voterKey)
                    : [...opt.voterKeys, voterKey],
            };
        }
        if (!poll.multiple && hasVoted) {
            return {
                ...opt,
                voterKeys: opt.voterKeys.filter(k => k !== voterKey),
            };
        }
        return opt;
    });
    return { ...poll, options: nextOptions };
}

export function setGroupPollVoteByAi(
    poll: GroupPollData,
    voterKey: string,
    targetRef: string,
): GroupPollData | null {
    if (poll.status !== "open" || !voterKey) return null;
    const trimmed = targetRef.trim();
    if (!trimmed) return null;
    let targetOpt = poll.options.find(opt => opt.text === trimmed);
    if (!targetOpt) {
        const num = Number.parseInt(trimmed.replace(/^#/, ""), 10);
        if (Number.isFinite(num) && num >= 1 && num <= poll.options.length) {
            targetOpt = poll.options[num - 1];
        }
    }
    if (!targetOpt) {
        targetOpt = poll.options.find(opt => opt.text.includes(trimmed) || trimmed.includes(opt.text));
    }
    if (!targetOpt) return null;
    if (targetOpt.voterKeys.includes(voterKey)) return null;
    return toggleGroupPollVote(poll, voterKey, targetOpt.id);
}

export function closeGroupPollData(poll: GroupPollData): GroupPollData {
    if (poll.status === "closed") return poll;
    return { ...poll, status: "closed", closedAt: new Date().toISOString() };
}

export function getGroupPollTotalVoters(poll: GroupPollData): number {
    const set = new Set<string>();
    for (const opt of poll.options) {
        for (const k of opt.voterKeys) set.add(k);
    }
    return set.size;
}

export function formatGroupPollForHistory(poll: GroupPollData): string {
    const mode = poll.multiple ? "多选" : "单选";
    const state = poll.status === "closed" ? "已截止" : "进行中";
    const optLines = poll.options.map((opt, idx) => `${idx + 1}. ${opt.text}（${opt.voterKeys.length}票）`);
    return `[群投票:${poll.title}|${mode}|${state}|${optLines.join("；")}]`;
}

export function createGroupChainData(params: {
    title: string;
    example?: string;
    creatorKey: string;
    creatorName: string;
    initialText?: string;
}): GroupChainData {
    const now = new Date().toISOString();
    const init = params.initialText?.trim().slice(0, 80);
    return {
        chainId: makeShortId("chain"),
        title: params.title.trim().slice(0, 60) || "群接龙",
        example: params.example?.trim().slice(0, 48) || undefined,
        status: "open",
        creatorKey: params.creatorKey,
        creatorName: params.creatorName.trim() || "群成员",
        entries: init
            ? [{ key: params.creatorKey, name: params.creatorName.trim() || "群成员", text: init, updatedAt: now }]
            : [],
        createdAt: now,
    };
}

export function upsertGroupChainEntry(
    chain: GroupChainData,
    key: string,
    name: string,
    text: string,
): GroupChainData {
    if (chain.status !== "open" || !key) return chain;
    const clean = text.trim().slice(0, 80);
    if (!clean) return chain;
    const now = new Date().toISOString();
    const cleanName = name.trim() || "群成员";
    const idx = chain.entries.findIndex(e => e.key === key);
    const nextEntries = idx >= 0
        ? chain.entries.map((e, i) => (i === idx ? { ...e, name: cleanName, text: clean, updatedAt: now } : e))
        : [...chain.entries, { key, name: cleanName, text: clean, updatedAt: now }];
    return { ...chain, entries: nextEntries };
}

export function removeGroupChainEntry(chain: GroupChainData, key: string): GroupChainData {
    if (chain.status !== "open" || !key) return chain;
    return { ...chain, entries: chain.entries.filter(e => e.key !== key) };
}

export function closeGroupChainData(chain: GroupChainData): GroupChainData {
    if (chain.status === "closed") return chain;
    return { ...chain, status: "closed", closedAt: new Date().toISOString() };
}

export function formatGroupChainForHistory(chain: GroupChainData): string {
    const state = chain.status === "closed" ? "已截止" : "进行中";
    const lines = chain.entries.map((e, idx) => `${idx + 1}. ${e.name}: ${e.text}`);
    return `[群接龙:${chain.title}|${state}|${lines.length > 0 ? lines.join("；") : "暂无参与者"}]`;
}

/**
 * Build a concise prompt block describing currently open group polls & chains
 * so AI members can naturally vote or join via bracket directives.
 */
export function buildGroupActivitiesPrompt(messages: ChatMessage[]): string {
    const openPolls: GroupPollData[] = [];
    const openChains: GroupChainData[] = [];
    for (const msg of messages) {
        if (msg.isRetracted) continue;
        if (msg.mediaType === "group_poll" && msg.mediaData?.groupPoll?.status === "open") {
            openPolls.push(msg.mediaData.groupPoll);
        } else if (msg.mediaType === "group_chain" && msg.mediaData?.groupChain?.status === "open") {
            openChains.push(msg.mediaData.groupChain);
        }
    }
    if (openPolls.length === 0 && openChains.length === 0) return "";

    const lines: string[] = ["### 当前群内进行中的互动"];
    for (const p of openPolls.slice(-3)) {
        const opts = p.options.map((o, i) => `${i + 1}.${o.text}`).join(" / ");
        lines.push(`- 群投票「${p.title}」（${p.multiple ? "多选" : "单选"}）：${opts}`);
    }
    for (const c of openChains.slice(-3)) {
        const joined = c.entries.length > 0 ? c.entries.map((e, i) => `${i + 1}.${e.name}:${e.text}`).join("、") : "暂无";
        lines.push(`- 群接龙「${c.title}」${c.example ? `（例：${c.example}）` : ""}：已参与 ${joined}`);
    }
    lines.push("群成员若想参与投票或接龙，可在各自发言中加入：");
    if (openPolls.length > 0) lines.push("- [投票:选项序号或文本]（如 [投票:1] 或 [投票:吃火锅]；指定标题时写 [投票:标题:选项]）");
    if (openChains.length > 0) lines.push("- [接龙:你的接龙内容]（指定标题时写 [接龙:标题:内容]）");
    return lines.join("\n");
}

/** Extract and strip [投票:...] and [接龙:...] directives from a single member's reply text. */
export function extractGroupActivityDirectives(text: string): {
    cleanText: string;
    votes: Array<{ title?: string; option: string }>;
    chains: Array<{ title?: string; text: string }>;
} {
    const votes: Array<{ title?: string; option: string }> = [];
    const chains: Array<{ title?: string; text: string }> = [];
    let cleanText = text.replace(/\[投票\s*[:：]\s*([^\]]+)\]/g, (_, raw: string) => {
        const body = raw.trim();
        const sep = body.search(/[:：]/);
        if (sep > 0) {
            votes.push({ title: body.slice(0, sep).trim(), option: body.slice(sep + 1).trim() });
        } else if (body) {
            votes.push({ option: body });
        }
        return "";
    });
    cleanText = cleanText.replace(/\[接龙\s*[:：]\s*([^\]]+)\]/g, (_, raw: string) => {
        const body = raw.trim();
        const sep = body.search(/[:：]/);
        if (sep > 0) {
            chains.push({ title: body.slice(0, sep).trim(), text: body.slice(sep + 1).trim() });
        } else if (body) {
            chains.push({ text: body });
        }
        return "";
    });
    cleanText = cleanText.replace(/\n{3,}/g, "\n\n").trim();
    return { cleanText, votes, chains };
}
