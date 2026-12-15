import { kvGet, kvSet, registerKvMigration } from "./kv-db";
import { loadChatContacts, loadChatMessages, loadChatSessions } from "./chat-storage";

export const SMS_KEY = "ai_phone_sms_v1";
export const SMS_EVENT = "sms-updated";
registerKvMigration(SMS_KEY);

export type SmsIdentity = {
  id: string;
  number: string;
  region: string;
  createdAt: number;
};

export type SmsReaction = {
  id: string;
  emoji: string;
  by: "user" | "character";
};

export type SmsAwareness = "unknown" | "suspected" | "confirmed";

export type SmsMessage = {
  id: string;
  threadId: string;
  direction: "outgoing" | "incoming";
  original: string;
  translated?: string;
  createdAt: number;
  delivered: boolean;
  batchId?: string;
  awarenessAt?: SmsAwareness;
  reactions?: SmsReaction[];
};

export type SmsThread = {
  id: string;
  characterId: string;
  identityId: string; // "real" | SmsIdentity.id
  number: string;
  characterNumber: string;
  alias?: string;
  backgroundUrl?: string;
  blockedByMe: boolean;
  blockedByCharacter: boolean;
  awareness: SmsAwareness;
  suspicion?: string;
  summary?: string;
  updatedAt: number;
  readAt: number;
  hiddenFromList?: boolean;
};

export type SmsObservation = {
  id: string;
  threadId: string;
  createdAt: number;
  text: string;
};

export type SmsState = {
  version: 1;
  realNumber: string;
  characterNumbers: Record<string, string>;
  contactAliases: Record<string, string>;
  identities: SmsIdentity[];
  threads: SmsThread[];
  messages: SmsMessage[];
  observations: SmsObservation[];
  background: string;
  autoExpandTranslation: boolean;
  emojiChoices: string[];
};

export const DEFAULT_SMS_EMOJI = [
  "❤️", "👍", "😂", "😮", "😢", "👀", "🔥", "🫶",
  "🥺", "😍", "✨", "💀", "👏", "😡", "💕", "🤔",
];

export const SMS_REGIONS = [
  { code: "CN", name: "中国 +86", prefix: "+86 1", groups: [2, 4, 4] },
  { code: "KR", name: "韩国 +82", prefix: "+82 10", groups: [4, 4] },
  { code: "JP", name: "日本 +81", prefix: "+81 90", groups: [4, 4] },
  { code: "US", name: "美国 +1", prefix: "+1", groups: [3, 3, 4] },
  { code: "GB", name: "英国 +44", prefix: "+44 7", groups: [3, 3, 3] },
] as const;

export function smsId(): string {
  return `sms_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

function emptySmsState(): SmsState {
  return {
    version: 1,
    realNumber: "",
    characterNumbers: {},
    contactAliases: {},
    identities: [],
    threads: [],
    messages: [],
    observations: [],
    background: "",
    autoExpandTranslation: false,
    emojiChoices: [...DEFAULT_SMS_EMOJI],
  };
}

export function loadSms(): SmsState {
  if (typeof window === "undefined") return emptySmsState();
  try {
    const raw = kvGet(SMS_KEY);
    if (!raw) return emptySmsState();
    const parsed = JSON.parse(raw) as Partial<SmsState>;
    return {
      ...emptySmsState(),
      ...parsed,
      autoExpandTranslation: parsed.autoExpandTranslation === true,
      characterNumbers: parsed.characterNumbers && typeof parsed.characterNumbers === "object" ? parsed.characterNumbers : {},
      contactAliases: parsed.contactAliases && typeof parsed.contactAliases === "object" ? parsed.contactAliases : {},
      identities: Array.isArray(parsed.identities) ? parsed.identities : [],
      threads: Array.isArray(parsed.threads) ? parsed.threads : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      observations: Array.isArray(parsed.observations) ? parsed.observations : [],
      emojiChoices: Array.isArray(parsed.emojiChoices) && parsed.emojiChoices.length
        ? parsed.emojiChoices.filter((v): v is string => typeof v === "string" && v.length <= 32).slice(0, 80)
        : [...DEFAULT_SMS_EMOJI],
    };
  } catch {
    return emptySmsState();
  }
}

export function saveSms(state: SmsState): void {
  if (typeof window === "undefined") return;
  const previous = loadSms();
  const oldMessages = new Map(previous.messages.map(m => [m.id, m]));
  for (const old of previous.messages) {
    const cur = state.messages.find(m => m.id === old.id);
    if (!cur || cur.original !== old.original) {
      const thread = state.threads.find(t => t.id === old.threadId);
      if (thread) thread.summary = undefined;
    }
  }
  const observations = [...(state.observations || [])];
  const observe = (threadId: string, text: string) => {
    observations.push({ id: smsId(), threadId, createdAt: Date.now(), text });
  };
  for (const thread of state.threads) {
    const old = previous.threads.find(t => t.id === thread.id);
    const label = `短信号码 ${thread.number || (thread.identityId === "real" ? "已知号码" : "陌生号码")}`;
    if (old && old.blockedByCharacter !== thread.blockedByCharacter) {
      observe(thread.id, `你${thread.blockedByCharacter ? "屏蔽了" : "解除了屏蔽"}${label}。`);
    }
    if (old && old.awareness !== thread.awareness) {
      observe(thread.id, `${label}：你当时${thread.awareness === "confirmed" ? "根据来信确认是用户" : thread.awareness === "suspected" ? "怀疑是用户，尚未确认" : "无法确认身份"}。${thread.suspicion || ""}`);
    }
    for (const m of state.messages.filter(m => m.threadId === thread.id && !oldMessages.has(m.id) && m.direction === "incoming" && !m.delivered)) {
      observe(thread.id, `你向${label}发送的短信未送达；不要推断具体原因。`);
    }
  }
  state.observations = observations.filter(o => state.threads.some(t => t.id === o.threadId)).slice(-200);
  kvSet(SMS_KEY, JSON.stringify(state));
  window.dispatchEvent(new Event(SMS_EVENT));
}

export function createVirtualIdentity(state: SmsState, regionCode: string): SmsIdentity {
  const spec = SMS_REGIONS.find(r => r.code === regionCode) ?? SMS_REGIONS[0];
  let number = "";
  let guard = 0;
  do {
    const body = spec.groups.map(len => Array.from({ length: len }, () => Math.floor(Math.random() * 10)).join("")).join(" ");
    number = `${spec.prefix}${spec.code === "CN" ? "" : " "}${body}`;
    guard += 1;
  } while (guard < 30 && (state.identities.some(x => x.number === number) || state.realNumber === number));
  const identity: SmsIdentity = { id: smsId(), number, region: spec.code, createdAt: Date.now() };
  state.identities.push(identity);
  return identity;
}

export function ensureSmsThread(
  state: SmsState,
  characterId: string,
  identityId: string,
  characterNumber = "",
): SmsThread {
  const id = `${characterId}:${identityId}`;
  let thread = state.threads.find(item => item.id === id);
  if (!thread) {
    const resolvedNumber = identityId === "real"
      ? state.realNumber
      : (state.identities.find(x => x.id === identityId)?.number ?? "");
    thread = {
      id,
      characterId,
      identityId,
      number: resolvedNumber,
      characterNumber: characterNumber || state.characterNumbers[characterId] || "",
      blockedByMe: false,
      blockedByCharacter: false,
      awareness: identityId === "real" ? "confirmed" : "unknown",
      updatedAt: Date.now(),
      readAt: Date.now(),
    };
    state.threads.push(thread);
  }
  return thread;
}

export function addSmsMessage(
  state: SmsState,
  thread: SmsThread,
  direction: SmsMessage["direction"],
  original: string,
  translated?: string,
  batchId?: string,
): SmsMessage {
  const now = Math.max(Date.now(), thread.updatedAt + 1);
  const message: SmsMessage = {
    id: smsId(),
    threadId: thread.id,
    direction,
    original: original.trim(),
    translated: translated?.trim() || undefined,
    createdAt: now,
    delivered: direction === "outgoing" ? !thread.blockedByCharacter : !thread.blockedByMe,
    batchId,
    awarenessAt: thread.awareness,
  };
  state.messages.push(message);
  if (message.delivered) thread.hiddenFromList = false;
  thread.updatedAt = now;
  return message;
}

export function getSmsThreadUnreadCount(state: SmsState, threadId: string): number {
  const thread = state.threads.find(item => item.id === threadId);
  if (!thread) return 0;
  return state.messages.filter(
    m => m.threadId === threadId && m.direction === "incoming" && m.delivered && m.createdAt > thread.readAt,
  ).length;
}

export function markSmsThreadRead(threadId: string): void {
  const state = loadSms();
  const thread = state.threads.find(item => item.id === threadId);
  if (!thread) return;
  const latest = state.messages
    .filter(m => m.threadId === threadId && m.direction === "incoming" && m.delivered)
    .at(-1)?.createdAt || 0;
  if (latest <= thread.readAt) return;
  thread.readAt = Math.max(Date.now(), latest);
  saveSms(state);
}

export function phoneFromPersona(persona: string): string {
  const match = persona.match(/(?:韩国电话|手机号码|手机(?:号|电话)|联系电话|phone\s*number|전화번호)\s*[：:]\s*(\+?\d[\d\s-]{7,19}\d)/i);
  return match?.[1]?.trim() ?? "";
}

export function smsContactDisplayName(characterId: string, fallbackName: string, state: SmsState = loadSms()): string {
  const alias = state.contactAliases?.[characterId]?.trim();
  return alias || fallbackName;
}

export function getChatBlacklistStatus(characterId: string): { blocked: boolean; recent: string[] } {
  const contacts = loadChatContacts().filter(x => x.characterId === characterId);
  const session = loadChatSessions().find(s => !s.isGroup && (s.contactId === characterId || s.characterId === characterId || contacts.some(c => c.id === s.contactId)));
  const recent = session
    ? loadChatMessages(session.id, 8)
        .filter(m => (m.role === "user" || m.role === "assistant") && !m.isRetracted && !m.mediaType)
        .slice(-5)
        .map(m => `${m.role === "user" ? "用户" : "角色"}：${m.content.replace(/\s+/g, " ").trim().slice(0, 100)}`)
    : [];
  return { blocked: Boolean(session?.isBlacklisted), recent };
}

export type SmsTimelineProjectionEntry = {
  id: string;
  timestamp: string;
  content: string;
  authorType: "user" | "character";
};

/**
 * 防剧透短信时间线投影：供短期记忆/主聊天室参考。
 * 严格遵循“未确认身份的小号绝不泄露给角色这是用户”。
 */
export function loadSmsProjectionEntries(
  characterId: string,
  options?: { afterTimestamp?: string; userName?: string; charName?: string; excludeThreadId?: string },
): SmsTimelineProjectionEntry[] {
  const state = loadSms();
  const threads = new Map(
    state.threads
      .filter(thread => thread.characterId === characterId && thread.id !== options?.excludeThreadId)
      .map(thread => [thread.id, thread]),
  );
  if (threads.size === 0) return [];
  const after = options?.afterTimestamp ? Date.parse(options.afterTimestamp) : 0;
  const rows: SmsTimelineProjectionEntry[] = [];
  for (const message of state.messages) {
    const thread = threads.get(message.threadId);
    if (!thread || !message.delivered) continue;
    if (Number.isFinite(after) && after > 0 && message.createdAt <= after) continue;
    const isKnownUser = message.awarenessAt === "confirmed" || thread.identityId === "real";
    const sender = message.direction === "incoming"
      ? (options?.charName || "我")
      : isKnownUser
        ? (options?.userName || "用户")
        : `未确认身份的陌生号码 ${thread.number || "匿名"}`;
    const translated = message.translated && message.translated !== message.original ? `（译：${message.translated}）` : "";
    rows.push({
      id: `sms:${message.id}`,
      timestamp: new Date(message.createdAt).toISOString(),
      content: `[短信 · ${thread.identityId === "real" ? "已知号码" : `号码 ${thread.number || "陌生"}`}] ${sender}：${message.original}${translated}`,
      authorType: message.direction === "outgoing" ? "user" : "character",
    });
  }
  for (const obs of state.observations || []) {
    if (!threads.has(obs.threadId)) continue;
    if (Number.isFinite(after) && after > 0 && obs.createdAt <= after) continue;
    rows.push({
      id: `sms_obs:${obs.id}`,
      timestamp: new Date(obs.createdAt).toISOString(),
      content: `[短信状态] ${obs.text}`,
      authorType: "character",
    });
  }
  return rows.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}
