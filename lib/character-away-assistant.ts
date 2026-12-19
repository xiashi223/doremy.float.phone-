/**
 * 角色内置「离线小助手」模块：
 * - 状态判定直接复用虚拟生活引擎（schedules / actorStates）与可选临时勿扰覆盖，零新增轮询。
 * - 默认走「静态自动回复（0 token）」按概率触发，持续发消息时升级由小助手接管聊天。
 * - 角色可通过内置工具随时自定义小助手的隐藏设定档案、设置临时勿扰、切换「本人亲自回复 / 小助手接管 / 智能」。
 * - 小助手人设档案对用户常规 UI 不可见；原始用户消息始终正常入库，不吞消息、不丢记忆，醒后集中补看。
 */

import { kvGet, kvSet, registerKvMigration } from "./kv-db";
import { loadVirtualLifeState } from "./life/life-storage";
import { getActorClock, getCurrentActorSchedule, resolveActorLifeNow } from "./life/life-runtime";
import { loadCharacters } from "./character-storage";
import type { ChatMessage } from "./chat-storage";

const STORAGE_KEY = "ai_phone_character_away_assistant_v1";
export const AWAY_ASSISTANT_UPDATED_EVENT = "away-assistant-updated";
registerKvMigration(STORAGE_KEY);

const MAX_PENDING_NOTES = 30;
const STATIC_REPLY_COOLDOWN_MS = 15_000;
const URGENT_KEYWORD_RE = /救命|紧急|出事了|危险|受伤|快来|急救|医院|急事|马上回/;
const SLEEP_ACTIVITY_RE = /睡眠|睡觉|入睡|午休/;
const BUSY_ACTIVITY_RE = /工作|上班|开会|会议|上课|自习|复习|加班|出差|开车|驾驶|运动|健身|洗澡|做饭|忙碌|赶稿|画稿|录播|直播|看诊|手术|考试|上课/;

export type AwayModeOverride = "auto" | "assistant" | "self";
export type AwayStatusKind = "online" | "sleep" | "busy" | "manual_override";

/**
 * 小助手隐藏设定档案：仅角色本人与小助手代回请求可见，常规 UI 不返回、不展示。
 */
export type AwayAssistantPrivateProfile = {
    name: string;
    persona: string;
    rules: string;
    /** 若角色明确提及允许在特定情境下扮演/暗示本人，可写在这里；默认禁止假装角色本人。 */
    impersonateHint?: string;
    /** 可选：角色自撰的静态自动回复模板，支持 {reason} 占位符。 */
    staticReplyTemplate?: string;
    updatedAt?: string;
    updatedBy?: "character" | "default";
};

export type AwayPendingNote = {
    id: string;
    sessionId: string;
    messageId?: string;
    userText: string;
    createdAt: string;
    urgency: "normal" | "urgent";
    handledBy: "silent" | "static" | "assistant";
    assistantNote?: string;
};

export type AwayAssistantCharacterRecord = {
    enabled: boolean;
    /** 离开状态前几条消息触发 0-token 静态自动回复的概率（0–1），默认 0.7 */
    autoReplyProbability: number;
    /** 持续发消息达到该条数后，升级由小助手接管聊天，默认 2 */
    escalateAfterMessages: number;
    /** 角色或用户设置的临时勿扰原因 */
    temporaryAwayReason?: string;
    /** 临时勿扰自动到期时间（ISO），读取时惰性判断是否过期，无需定时器 */
    temporaryAwayUntil?: string;
    /** 角色随时可切换：auto=按情景智能切换，assistant=继续由小助手沟通，self=本人亲自回复 */
    characterModeOverride: AwayModeOverride;
    /** 隐藏的小助手设定档案（常规 UI 绝不透出正文） */
    privateProfile: AwayAssistantPrivateProfile;
    /** 角色离线/忙碌期间代收的留言队列 */
    pendingNotes: AwayPendingNote[];
    /** 上次发静态自动回复的时间戳，用于避免极短时间连发两条静态回复 */
    lastStaticReplyAt?: number;
    /** 是否有尚未提醒角色的留言摘要 */
    hasUnreadForCharacter?: boolean;
};

type AwayAssistantStore = Record<string, AwayAssistantCharacterRecord>;

export type AwayStatusInfo = {
    away: boolean;
    kind: AwayStatusKind;
    reason: string;
    label: string;
    until?: string;
};

export type AwayAssistantPublicSummary = {
    enabled: boolean;
    autoReplyProbability: number;
    escalateAfterMessages: number;
    characterModeOverride: AwayModeOverride;
    awayStatus: AwayStatusInfo;
    pendingCount: number;
    hasCustomProfile: boolean;
    temporaryAwayReason?: string;
    temporaryAwayUntil?: string;
};

function defaultPrivateProfile(): AwayAssistantPrivateProfile {
    return {
        name: "小助手",
        persona: "礼貌、简短、温和但不越界的代收消息小助手，说话干脆利落。",
        rules: "帮对方记下留言和紧急程度，告诉对方本人此刻不在、看到后会尽快回复。不编造角色的私密行程或承诺。",
        impersonateHint: "",
        staticReplyTemplate: "",
        updatedBy: "default",
    };
}

function defaultRecord(): AwayAssistantCharacterRecord {
    return {
        enabled: false,
        autoReplyProbability: 0.7,
        escalateAfterMessages: 2,
        characterModeOverride: "auto",
        privateProfile: defaultPrivateProfile(),
        pendingNotes: [],
        hasUnreadForCharacter: false,
    };
}

function clampProbability(value: unknown, fallback: number): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(1, Math.round(n * 100) / 100));
}

function clampEscalate(value: unknown, fallback: number): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(1, Math.min(10, Math.round(n)));
}

function loadStore(): AwayAssistantStore {
    if (typeof window === "undefined") return {};
    try {
        const raw = kvGet(STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as unknown;
        return parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? (parsed as AwayAssistantStore)
            : {};
    } catch {
        return {};
    }
}

function saveStore(store: AwayAssistantStore): void {
    if (typeof window === "undefined") return;
    kvSet(STORAGE_KEY, JSON.stringify(store));
    window.dispatchEvent(new CustomEvent(AWAY_ASSISTANT_UPDATED_EVENT));
}

function normalizeRecord(raw: unknown): AwayAssistantCharacterRecord {
    const base = defaultRecord();
    if (!raw || typeof raw !== "object") return base;
    const src = raw as Partial<AwayAssistantCharacterRecord>;
    const profRaw = (src.privateProfile && typeof src.privateProfile === "object")
        ? src.privateProfile
        : defaultPrivateProfile();
    const mode: AwayModeOverride = src.characterModeOverride === "assistant" || src.characterModeOverride === "self"
        ? src.characterModeOverride
        : "auto";
    const notes = Array.isArray(src.pendingNotes)
        ? src.pendingNotes.filter(n => n && typeof n.id === "string" && typeof n.userText === "string").slice(-MAX_PENDING_NOTES)
        : [];
    return {
        enabled: src.enabled === true,
        autoReplyProbability: clampProbability(src.autoReplyProbability, base.autoReplyProbability),
        escalateAfterMessages: clampEscalate(src.escalateAfterMessages, base.escalateAfterMessages),
        temporaryAwayReason: typeof src.temporaryAwayReason === "string" ? src.temporaryAwayReason.trim().slice(0, 80) : undefined,
        temporaryAwayUntil: typeof src.temporaryAwayUntil === "string" ? src.temporaryAwayUntil : undefined,
        characterModeOverride: mode,
        privateProfile: {
            name: typeof profRaw.name === "string" && profRaw.name.trim() ? profRaw.name.trim().slice(0, 20) : "小助手",
            persona: typeof profRaw.persona === "string" ? profRaw.persona.trim().slice(0, 500) : base.privateProfile.persona,
            rules: typeof profRaw.rules === "string" ? profRaw.rules.trim().slice(0, 500) : base.privateProfile.rules,
            impersonateHint: typeof profRaw.impersonateHint === "string" ? profRaw.impersonateHint.trim().slice(0, 300) : "",
            staticReplyTemplate: typeof profRaw.staticReplyTemplate === "string" ? profRaw.staticReplyTemplate.trim().slice(0, 160) : "",
            updatedAt: typeof profRaw.updatedAt === "string" ? profRaw.updatedAt : undefined,
            updatedBy: profRaw.updatedBy === "character" ? "character" : "default",
        },
        pendingNotes: notes,
        lastStaticReplyAt: typeof src.lastStaticReplyAt === "number" && Number.isFinite(src.lastStaticReplyAt) ? src.lastStaticReplyAt : undefined,
        hasUnreadForCharacter: src.hasUnreadForCharacter === true,
    };
}

export function loadAwayAssistantRecord(characterId: string): AwayAssistantCharacterRecord {
    if (!characterId) return defaultRecord();
    const store = loadStore();
    return normalizeRecord(store[characterId]);
}

function saveAwayAssistantRecord(characterId: string, record: AwayAssistantCharacterRecord): AwayAssistantCharacterRecord {
    if (!characterId) return record;
    const store = loadStore();
    const normalized = normalizeRecord(record);
    store[characterId] = normalized;
    saveStore(store);
    return normalized;
}

export function isAwayAssistantEnabled(characterId?: string): boolean {
    if (!characterId) return false;
    return loadAwayAssistantRecord(characterId).enabled;
}

/** 用户设置页/聊天信息页更新（不接触隐藏档案正文）。 */
export function updateAwayAssistantSettings(
    characterId: string,
    patch: {
        enabled?: boolean;
        autoReplyProbability?: number;
        escalateAfterMessages?: number;
        temporaryAwayReason?: string | null;
        temporaryAwayMinutes?: number | null;
        characterModeOverride?: AwayModeOverride;
    },
): AwayAssistantCharacterRecord {
    const cur = loadAwayAssistantRecord(characterId);
    const next: AwayAssistantCharacterRecord = { ...cur };
    if (typeof patch.enabled === "boolean") next.enabled = patch.enabled;
    if (patch.autoReplyProbability !== undefined) {
        next.autoReplyProbability = clampProbability(patch.autoReplyProbability, cur.autoReplyProbability);
    }
    if (patch.escalateAfterMessages !== undefined) {
        next.escalateAfterMessages = clampEscalate(patch.escalateAfterMessages, cur.escalateAfterMessages);
    }
    if (patch.characterModeOverride === "auto" || patch.characterModeOverride === "assistant" || patch.characterModeOverride === "self") {
        next.characterModeOverride = patch.characterModeOverride;
    }
    if (patch.temporaryAwayReason === null || patch.temporaryAwayMinutes === 0) {
        next.temporaryAwayReason = undefined;
        next.temporaryAwayUntil = undefined;
    } else if (patch.temporaryAwayReason !== undefined || patch.temporaryAwayMinutes !== undefined) {
        const reason = typeof patch.temporaryAwayReason === "string"
            ? patch.temporaryAwayReason.trim().slice(0, 80)
            : (cur.temporaryAwayReason || "暂时有事不在");
        const mins = typeof patch.temporaryAwayMinutes === "number" && Number.isFinite(patch.temporaryAwayMinutes)
            ? Math.max(5, Math.min(24 * 60, Math.round(patch.temporaryAwayMinutes)))
            : 120;
        if (reason) {
            next.temporaryAwayReason = reason;
            next.temporaryAwayUntil = new Date(Date.now() + mins * 60_000).toISOString();
        }
    }
    return saveAwayAssistantRecord(characterId, next);
}

/** 重置角色的小助手隐藏档案回默认状态（供用户排查/重开用，不读取原内容）。 */
export function resetAwayAssistantProfile(characterId: string): AwayAssistantCharacterRecord {
    const cur = loadAwayAssistantRecord(characterId);
    return saveAwayAssistantRecord(characterId, {
        ...cur,
        privateProfile: defaultPrivateProfile(),
        characterModeOverride: "auto",
        temporaryAwayReason: undefined,
        temporaryAwayUntil: undefined,
    });
}

/**
 * 角色工具专用：更新小助手的隐藏设定档案。
 * 常规 UI 永不返回该对象的内容。
 */
export function updateAwayAssistantPrivateProfile(
    characterId: string,
    patch: {
        name?: string;
        persona?: string;
        rules?: string;
        impersonateHint?: string;
        staticReplyTemplate?: string;
        autoReplyProbability?: number;
        escalateAfterMessages?: number;
    },
): AwayAssistantCharacterRecord {
    const cur = loadAwayAssistantRecord(characterId);
    const nextProfile: AwayAssistantPrivateProfile = {
        ...cur.privateProfile,
        ...(patch.name !== undefined && patch.name.trim() ? { name: patch.name.trim().slice(0, 20) } : {}),
        ...(patch.persona !== undefined && patch.persona.trim() ? { persona: patch.persona.trim().slice(0, 500) } : {}),
        ...(patch.rules !== undefined && patch.rules.trim() ? { rules: patch.rules.trim().slice(0, 500) } : {}),
        ...(patch.impersonateHint !== undefined ? { impersonateHint: patch.impersonateHint.trim().slice(0, 300) } : {}),
        ...(patch.staticReplyTemplate !== undefined ? { staticReplyTemplate: patch.staticReplyTemplate.trim().slice(0, 160) } : {}),
        updatedAt: new Date().toISOString(),
        updatedBy: "character",
    };
    return saveAwayAssistantRecord(characterId, {
        ...cur,
        privateProfile: nextProfile,
        ...(patch.autoReplyProbability !== undefined
            ? { autoReplyProbability: clampProbability(patch.autoReplyProbability, cur.autoReplyProbability) }
            : {}),
        ...(patch.escalateAfterMessages !== undefined
            ? { escalateAfterMessages: clampEscalate(patch.escalateAfterMessages, cur.escalateAfterMessages) }
            : {}),
    });
}

/**
 * 状态判定（零轮询）：先查临时勿扰覆盖，再读取虚拟生活引擎当前日程/活动。
 */
export function resolveCharacterAwayStatus(characterId: string, nowMs = Date.now()): AwayStatusInfo {
    if (!characterId) return { away: false, kind: "online", reason: "", label: "在线" };
    const record = loadAwayAssistantRecord(characterId);
    if (record.temporaryAwayUntil) {
        const untilMs = Date.parse(record.temporaryAwayUntil);
        if (Number.isFinite(untilMs) && untilMs > nowMs) {
            const reason = record.temporaryAwayReason?.trim() || "暂时有事不在";
            return {
                away: true,
                kind: "manual_override",
                reason,
                label: `勿扰 · ${reason}`,
                until: record.temporaryAwayUntil,
            };
        }
    }
    try {
        const life = loadVirtualLifeState();
        if (!life.settings.enabled) {
            return { away: false, kind: "online", reason: "", label: "在线" };
        }
        const clock = getActorClock(life, "character", characterId);
        const now = resolveActorLifeNow(clock);
        const schedule = getCurrentActorSchedule(life, "character", characterId, now);
        const presence = life.actorStates.find(item => item.ownerType === "character" && item.ownerId === characterId);
        const activityText = `${presence?.activity || ""} ${schedule?.title || ""}`.trim();
        const sleeping = SLEEP_ACTIVITY_RE.test(activityText);
        if (sleeping && life.settings.allowCharactersToStaySilent && !life.settings.allowOnlineChatDuringSleep) {
            const reason = schedule?.title?.trim() || presence?.activity?.trim() || "正在休息/睡觉";
            return { away: true, kind: "sleep", reason, label: `休息中 · ${reason}` };
        }
        const busy = BUSY_ACTIVITY_RE.test(activityText)
            || schedule?.kind === "work"
            || schedule?.kind === "study"
            || schedule?.kind === "commute"
            || schedule?.kind === "appointment";
        if (busy) {
            const reason = presence?.activity?.trim() || schedule?.title?.trim() || "正在忙";
            return { away: true, kind: "busy", reason, label: `忙碌中 · ${reason}` };
        }
    } catch {
        // Ignore life state read errors; default to online.
    }
    return { away: false, kind: "online", reason: "", label: "在线" };
}

/** 对常规 UI 暴露的脱敏摘要（绝不包含小助手人设/规则/模板正文）。 */
export function getAwayAssistantPublicSummary(characterId: string): AwayAssistantPublicSummary {
    const record = loadAwayAssistantRecord(characterId);
    const awayStatus = resolveCharacterAwayStatus(characterId);
    const untilMs = record.temporaryAwayUntil ? Date.parse(record.temporaryAwayUntil) : NaN;
    const tempActive = Number.isFinite(untilMs) && untilMs > Date.now();
    return {
        enabled: record.enabled,
        autoReplyProbability: record.autoReplyProbability,
        escalateAfterMessages: record.escalateAfterMessages,
        characterModeOverride: record.characterModeOverride,
        awayStatus,
        pendingCount: record.pendingNotes.length,
        hasCustomProfile: record.privateProfile.updatedBy === "character",
        temporaryAwayReason: tempActive ? record.temporaryAwayReason : undefined,
        temporaryAwayUntil: tempActive ? record.temporaryAwayUntil : undefined,
    };
}

export function isUrgentAwayMessage(text: string): boolean {
    return URGENT_KEYWORD_RE.test(text);
}

export function buildStaticAutoReplyText(characterId: string, status: AwayStatusInfo): string {
    const record = loadAwayAssistantRecord(characterId);
    const reason = status.reason || (status.kind === "sleep" ? "已经睡了" : "正在忙");
    const template = record.privateProfile.staticReplyTemplate?.trim();
    if (template) {
        return template.replace(/\{reason\}/g, reason);
    }
    if (status.kind === "sleep") {
        return `[自动回复] 对方${reason}，暂时没看手机。有急事可以连发几条，或留言给我转达。`;
    }
    if (status.kind === "manual_override") {
        return `[自动回复] ${reason}，暂时不方便看消息，稍后看到会回复你。`;
    }
    return `[自动回复] 对方当前${reason}，暂时没法立刻回消息。继续发消息可由小助手帮你代收留言。`;
}

export type AwayIncomingDecision =
    | { action: "bypass" }
    | { action: "urgent_wake"; status: AwayStatusInfo; pendingCount: number }
    | { action: "self_reply"; status: AwayStatusInfo; pendingCount: number }
    | { action: "static_reply"; text: string; status: AwayStatusInfo; pendingCount: number }
    | { action: "silent_wait"; status: AwayStatusInfo; pendingCount: number }
    | { action: "assistant_takeover"; status: AwayStatusInfo; pendingCount: number; assistantName: string };

/**
 * 在用户发送一条私聊消息后调用：
 * 决定走本人正常回复、0-token 静态自动回复、静默代收，还是升级由小助手接管。
 */
export function evaluateAwayIncomingMessage(params: {
    characterId: string;
    sessionId: string;
    messageId?: string;
    userText: string;
}): AwayIncomingDecision {
    const { characterId, sessionId, messageId, userText } = params;
    if (!characterId || !userText.trim()) return { action: "bypass" };
    const record = loadAwayAssistantRecord(characterId);
    if (!record.enabled) return { action: "bypass" };

    const status = resolveCharacterAwayStatus(characterId);
    const isEffectiveAway = status.away || record.characterModeOverride === "assistant";

    if (record.characterModeOverride === "self") {
        return { action: "self_reply", status, pendingCount: record.pendingNotes.length };
    }
    if (!isEffectiveAway) {
        return { action: "bypass" };
    }

    const urgent = isUrgentAwayMessage(userText);
    const note: AwayPendingNote = {
        id: `away_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        sessionId,
        messageId,
        userText: userText.trim().slice(0, 400),
        createdAt: new Date().toISOString(),
        urgency: urgent ? "urgent" : "normal",
        handledBy: "silent",
    };

    const nextNotes = [...record.pendingNotes, note].slice(-MAX_PENDING_NOTES);
    const pendingCount = nextNotes.length;

    if (urgent) {
        saveAwayAssistantRecord(characterId, {
            ...record,
            pendingNotes: nextNotes,
            hasUnreadForCharacter: true,
            characterModeOverride: "self",
        });
        return { action: "urgent_wake", status, pendingCount };
    }

    const shouldTakeover = record.characterModeOverride === "assistant"
        || pendingCount >= record.escalateAfterMessages;

    if (shouldTakeover) {
        note.handledBy = "assistant";
        saveAwayAssistantRecord(characterId, {
            ...record,
            pendingNotes: nextNotes,
            hasUnreadForCharacter: true,
        });
        return {
            action: "assistant_takeover",
            status,
            pendingCount,
            assistantName: record.privateProfile.name || "小助手",
        };
    }

    const now = Date.now();
    const cooldownOk = !record.lastStaticReplyAt || now - record.lastStaticReplyAt >= STATIC_REPLY_COOLDOWN_MS;
    const rollHit = Math.random() < record.autoReplyProbability;
    if (cooldownOk && rollHit) {
        note.handledBy = "static";
        const text = buildStaticAutoReplyText(characterId, status);
        saveAwayAssistantRecord(characterId, {
            ...record,
            pendingNotes: nextNotes,
            lastStaticReplyAt: now,
            hasUnreadForCharacter: true,
        });
        return { action: "static_reply", text, status, pendingCount };
    }

    saveAwayAssistantRecord(characterId, {
        ...record,
        pendingNotes: nextNotes,
        hasUnreadForCharacter: true,
    });
    return { action: "silent_wait", status, pendingCount };
}

export function attachAssistantNoteToLatestPending(characterId: string, assistantNote: string, urgency?: "normal" | "urgent"): void {
    const record = loadAwayAssistantRecord(characterId);
    if (record.pendingNotes.length === 0) return;
    const nextNotes = [...record.pendingNotes];
    const last = { ...nextNotes[nextNotes.length - 1] };
    last.handledBy = "assistant";
    last.assistantNote = assistantNote.trim().slice(0, 200);
    if (urgency === "urgent") last.urgency = "urgent";
    nextNotes[nextNotes.length - 1] = last;
    saveAwayAssistantRecord(characterId, { ...record, pendingNotes: nextNotes });
}

export function clearAwayPendingNotes(characterId: string, sessionId?: string): number {
    const record = loadAwayAssistantRecord(characterId);
    const remaining = sessionId
        ? record.pendingNotes.filter(note => note.sessionId !== sessionId)
        : [];
    const cleared = record.pendingNotes.length - remaining.length;
    if (cleared > 0 || record.hasUnreadForCharacter) {
        saveAwayAssistantRecord(characterId, {
            ...record,
            pendingNotes: remaining,
            hasUnreadForCharacter: remaining.length > 0,
        });
    }
    return cleared;
}

/** 用户点「叫醒 TA」或本人切回亲自回复时调用：临时切到 self 并保留代收留言给角色集中补看。 */
export function wakeCharacterFromAway(characterId: string): AwayAssistantCharacterRecord {
    const cur = loadAwayAssistantRecord(characterId);
    return saveAwayAssistantRecord(characterId, {
        ...cur,
        characterModeOverride: "self",
    });
}

/** 角色亲自回复完成后调用：清理本会话积压的待看留言，并在不再需要强制本人接管时保持现状。 */
export function markAwayBacklogReadOnCharacterReply(characterId: string, sessionId: string): void {
    const record = loadAwayAssistantRecord(characterId);
    if (!record.enabled && record.pendingNotes.length === 0) return;
    const status = resolveCharacterAwayStatus(characterId);
    const hasSessionNotes = record.pendingNotes.some(n => n.sessionId === sessionId);
    if (!hasSessionNotes && !record.hasUnreadForCharacter) return;
    const remaining = record.pendingNotes.filter(n => n.sessionId !== sessionId);
    saveAwayAssistantRecord(characterId, {
        ...record,
        pendingNotes: remaining,
        hasUnreadForCharacter: remaining.length > 0,
        // 如果当前已经不处于离线/忙碌状态，自动把临时的 self/assistant 覆写归位到 auto。
        ...(!status.away && record.characterModeOverride === "self" ? { characterModeOverride: "auto" as const } : {}),
    });
}

/**
 * 注入给角色本体的上下文（私聊）：
 * 1. 让角色知道自己有「离线小助手」工具、当前状态与接管开关；
 * 2. 有代收留言时，集中打包给角色本体一次性补看并自然回应。
 */
export function buildAwayAssistantPromptContext(characterId: string, sessionId: string): string {
    const record = loadAwayAssistantRecord(characterId);
    const sessionNotes = record.pendingNotes.filter(n => n.sessionId === sessionId);
    if (!record.enabled && sessionNotes.length === 0) return "";
    const status = resolveCharacterAwayStatus(characterId);
    const lines: string[] = [];
    if (record.enabled) {
        lines.push(
            "【离线小助手状态】",
            `当前状态判定：${status.label}；接管模式：${record.characterModeOverride === "assistant" ? "由小助手继续沟通" : record.characterModeOverride === "self" ? "你本人亲自回复" : "智能切换（默认先发静态自动回复，连发后由小助手接管）"}。`,
            `你可以通过内置工具随时自定义「离线小助手」的隐藏设定档案（常规界面不对用户展示）、设置临时勿扰原因，或用「切换小助手接管」决定继续由小助手沟通还是切回你本人亲自回复。`,
        );
    }
    if (sessionNotes.length > 0) {
        lines.push(
            `【你不在期间代收的留言（共 ${sessionNotes.length} 条，请集中浏览并自然回应）】`,
            ...sessionNotes.map((n, i) => {
                const t = new Date(n.createdAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
                const flag = n.urgency === "urgent" ? "[紧急] " : "";
                const handled = n.handledBy === "assistant" ? `（小助手已代收${n.assistantNote ? `：${n.assistantNote}` : ""}）` : n.handledBy === "static" ? "（已发静态自动回复）" : "（静默待看）";
                return `${i + 1}. [${t}] ${flag}${n.userText} ${handled}`;
            }),
            "说明：用户发来的原始消息都在聊天记录里。小助手此前说过的话不是你本人说的（除非你在小助手设定里明确允许提及或扮演）。请结合这些留言自然承接。",
        );
    }
    return lines.join("\n");
}

/**
 * 轻量小助手代回：独立于角色主对话，使用最轻量的可用 API，携带角色设定的隐藏档案。
 */
export async function generateAwayAssistantReply(params: {
    characterId: string;
    sessionId: string;
    userName: string;
    status: AwayStatusInfo;
    recentMessages: ChatMessage[];
    signal?: AbortSignal;
}): Promise<{ text: string; assistantName: string; urgency: "normal" | "urgent" }> {
    const { characterId, sessionId, userName, status, recentMessages, signal } = params;
    const record = loadAwayAssistantRecord(characterId);
    const profile = record.privateProfile;
    const assistantName = profile.name || "小助手";
    const charName = loadCharacters().find(c => c.id === characterId)?.name || "对方";

    const [{ loadApiConfigs, loadBindingConfig, resolveBinding }, { sendLLMRequest }] = await Promise.all([
        import("./settings-storage"),
        import("./chat-engine"),
    ]);
    const apiConfigs = loadApiConfigs();
    const bindings = loadBindingConfig();
    const chatSlot = resolveBinding(bindings, characterId, "chat");
    const configId = bindings.memorySummaryApiConfigId
        || bindings.mascotApiConfigId
        || chatSlot.apiConfigId
        || bindings.globalDefaults?.apiConfigId;
    const config = apiConfigs.find(c => c.id === configId) || apiConfigs[0];
    if (!config) {
        return {
            text: `你好，我是${charName}的${assistantName}。TA 目前${status.reason || "暂时不在"}，你的留言我已帮忙记下，等 TA 空下来会第一时间回复你。`,
            assistantName,
            urgency: "normal",
        };
    }

    const impersonateRule = profile.impersonateHint?.trim()
        ? `关于是否提及/扮演本人，角色本人曾特别说明：${profile.impersonateHint.trim()}`
        : `严格边界：你不是${charName}本人，绝不要假装是本人说话，也不要替 TA 做承诺；始终以${assistantName}的身份礼貌代回。`;

    const systemPrompt = [
        `你是「${charName}」名下的内置离线小助手，名叫「${assistantName}」。`,
        `主人当前状态：${status.reason || (status.kind === "sleep" ? "正在睡觉/休息" : "暂时忙碌中")}。`,
        `你的内部人设与语气（不对用户明说）：${profile.persona}`,
        `你的职责与边界：${profile.rules}`,
        impersonateRule,
        "回复要求：简短自然（1-3 句话，80 字以内），像真实手机里的贴身小助手；告知已帮忙登记留言，并视情况确认是否有急事。",
        "在回复最末尾另起一行输出紧急度标记（会被程序自动剥离）：[URGENCY:normal] 或 [URGENCY:high]。",
    ].join("\n");

    const recentLines = recentMessages
        .filter(m => m.role === "user" || (m.role === "assistant" && m.mediaData?.awayReplyKind === "assistant"))
        .slice(-6)
        .map(m => `${m.role === "user" ? userName : assistantName}：${(m.content || "").trim().slice(0, 160)}`)
        .filter(Boolean);

    const llmMessages = [
        { role: "system" as const, content: systemPrompt },
        { role: "user" as const, content: `以下是近期留言记录：\n${recentLines.join("\n")}\n\n请以「${assistantName}」的身份简短回复${userName}最新一条消息。` },
    ];

    const raw = await sendLLMRequest(config, null, llmMessages, [], {
        characterName: `${charName}的小助手`,
        userName,
    }, {
        skipOutputRegex: true,
        appId: "chat",
        appTags: ["chat", "away_assistant"],
        debugSessionId: sessionId,
        signal,
    });

    const urgencyMatch = raw.match(/\[URGENCY:(high|normal)\]/i);
    const urgency: "normal" | "urgent" = urgencyMatch?.[1]?.toLowerCase() === "high" ? "urgent" : "normal";
    const cleaned = raw.replace(/\[URGENCY:(high|normal)\]/gi, "").trim();
    const finalText = cleaned || `好的，你的留言我已帮忙记下，等${charName}方便时会尽快回复你。`;
    return { text: finalText, assistantName, urgency };
}
