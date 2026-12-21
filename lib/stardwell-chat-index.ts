import { loadCharacters } from "./character-storage";
import type { Character } from "./character-types";
import { estimateTokens } from "./token-counter";
import {
  getChatMessagePreview,
  isSystemInstructionMessage,
  loadChatMessages,
  loadChatSessions,
  resolveSessionCharacterId,
  type ChatMessage,
  type ChatSession,
} from "./chat-storage";

export type StardwellFloorItem = {
  key: string;
  sessionId: string;
  sessionLabel: string;
  isGroup: boolean;
  floorIndex: number;
  messageId: string;
  role: "user" | "assistant" | "system";
  senderName: string;
  text: string;
  mediaType: string;
  createdAt: string;
  charCount: number;
  tokenCount: number;
  hasMedia?: boolean;
  mediaCount?: number;
  fileSize?: number;
  extraTextChars?: number;
  extraTextTokens?: number;
};

export type StardwellChatSummary = {
  characterId: string;
  directSessionCount: number;
  groupSessionCount: number;
  directMessageCount: number;
  groupCharacterMessageCount: number;
  growthMessageCount: number;
  assistantMessageCount: number;
  userMessageCount: number;
  totalCharCount: number;
  totalTokenCount: number;
  activeDays: number;
  firstMessageAt: string | null;
  lastMessageAt: string | null;
  hourlyDistribution: number[];
  dailyCounts: Record<string, number>;
  mediaCounts: Array<{ type: string; label: string; count: number }>;
};

export type FloorScopeFilter = "all" | "direct" | "group";
export type FloorRoleFilter = "all" | "assistant" | "user";
export type FloorSortOrder = "desc" | "asc" | "tokens";

const MEDIA_LABELS: Record<string, string> = {
  text: "文字",
  image: "图片",
  audio: "语音",
  video: "视频",
  sticker: "表情",
  quote: "引用",
  red_packet: "红包",
  transfer: "转账",
  location: "位置",
  poke: "拍一拍",
  gift: "礼物",
  voice_call: "语音通话",
  video_call: "视频通话",
  music_share: "音乐分享",
  moment_share: "朋友圈",
  xiaohongshu_note_share: "笔记分享",
  app_card: "应用卡片",
  media_file: "文件",
  group_poll: "群投票",
  group_chain: "群接龙",
  user_thought: "心声",
  system_instruction: "系统事件",
};

export function getMediaLabel(type: string): string {
  return MEDIA_LABELS[type] || (type ? type : "文字");
}

function getFloorMediaMeta(msg: ChatMessage): Pick<StardwellFloorItem, "hasMedia" | "mediaCount" | "fileSize" | "extraTextChars" | "extraTextTokens"> {
  const refs = Array.isArray(msg.mediaData?.imageRefs) ? msg.mediaData.imageRefs.filter(Boolean) : [];
  const hasPrimary = Boolean(msg.mediaUrl);
  let mediaCount = 0;
  if (refs.length > 0) {
    mediaCount = msg.mediaData?.imageRefsExcludePrimary
      ? refs.length + (hasPrimary ? 1 : 0)
      : Math.max(refs.length, hasPrimary ? 1 : 0);
  } else if (hasPrimary) {
    mediaCount = 1;
  }
  const fileSize = typeof msg.mediaData?.fileSize === "number" && Number.isFinite(msg.mediaData.fileSize) && msg.mediaData.fileSize > 0
    ? msg.mediaData.fileSize
    : undefined;
  const fileText = typeof msg.mediaData?.fileText === "string" ? msg.mediaData.fileText : "";
  const extraTextChars = fileText.length > 0 ? fileText.length : undefined;
  const extraTextTokens = fileText.length > 0 ? estimateTokens(fileText) : undefined;
  return {
    hasMedia: mediaCount > 0 || Boolean(fileSize),
    mediaCount: mediaCount > 0 ? mediaCount : undefined,
    fileSize,
    extraTextChars,
    extraTextTokens,
  };
}

function isIndexableMessage(msg: ChatMessage): boolean {
  if (msg.isTyping || msg.role === "tool") return false;
  if (msg.mediaType === "tool_call" || msg.mediaType === "tool_result" || msg.mediaType === "tool_notice") return false;
  if (msg.isRetracted) return false;
  return true;
}

export function formatFloorText(msg: ChatMessage): string {
  if (isSystemInstructionMessage(msg)) {
    return getChatMessagePreview(msg) || "[系统事件]";
  }
  const raw = typeof msg.content === "string" ? msg.content.trim() : "";
  if (raw) return raw;
  return getChatMessagePreview(msg) || (msg.mediaType ? `[${getMediaLabel(msg.mediaType)}]` : "");
}

function formatDateKey(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function matchGroupMessageToCharacter(
  msg: ChatMessage,
  characterId: string,
  characterName: string,
): boolean {
  if (msg.role !== "assistant") return false;
  if (msg.senderCharacterId) return msg.senderCharacterId === characterId;
  if (characterName && msg.senderName) return msg.senderName === characterName;
  return false;
}

function getCharacterRelatedSessions(
  characterId: string,
  allSessions?: ChatSession[],
): { direct: ChatSession[]; group: ChatSession[] } {
  const sessions = allSessions ?? loadChatSessions();
  const direct: ChatSession[] = [];
  const group: ChatSession[] = [];
  for (const session of sessions) {
    if (session.isGroup) {
      if (Array.isArray(session.participantIds) && session.participantIds.includes(characterId)) {
        group.push(session);
      }
      continue;
    }
    const resolvedId = resolveSessionCharacterId(session);
    if (resolvedId === characterId) direct.push(session);
  }
  return { direct, group };
}

function getSessionLabel(session: ChatSession, characterName: string): string {
  if (session.isGroup) return session.groupName?.trim() || "群聊";
  return session.alias?.trim() || characterName || "私聊";
}

function resolveSenderName(
  msg: ChatMessage,
  session: ChatSession,
  characterName: string,
  charNameMap: Map<string, string>,
): string {
  if (msg.role === "user") return "我";
  if (msg.role === "system") return "系统";
  if (msg.senderName?.trim()) return msg.senderName.trim();
  if (msg.senderCharacterId) return charNameMap.get(msg.senderCharacterId) || "角色";
  if (!session.isGroup) return characterName || "角色";
  return "群成员";
}

export function buildCharacterChatIndex(character: Character): {
  summary: StardwellChatSummary;
  floors: StardwellFloorItem[];
} {
  const allChars = loadCharacters();
  const charNameMap = new Map(allChars.map(c => [c.id, c.name]));
  const { direct, group } = getCharacterRelatedSessions(character.id);

  const floors: StardwellFloorItem[] = [];
  const activeDaySet = new Set<string>();
  const dailyCounts: Record<string, number> = {};
  const hourly = new Array<number>(24).fill(0);
  const mediaMap = new Map<string, number>();

  let directMessageCount = 0;
  let groupCharacterMessageCount = 0;
  let assistantMessageCount = 0;
  let userMessageCount = 0;
  let totalCharCount = 0;
  let totalTokenCount = 0;
  let firstMs = Number.POSITIVE_INFINITY;
  let lastMs = 0;
  let firstMessageAt: string | null = null;
  let lastMessageAt: string | null = null;

  const pushStats = (msg: ChatMessage, text: string, countTowardGrowth: boolean) => {
    if (countTowardGrowth) {
      if (msg.role === "assistant") assistantMessageCount += 1;
      else if (msg.role === "user") userMessageCount += 1;
      totalCharCount += text.length;
      totalTokenCount += estimateTokens(text);
      const day = formatDateKey(msg.createdAt);
      if (day) {
        activeDaySet.add(day);
        dailyCounts[day] = (dailyCounts[day] || 0) + 1;
      }
      const d = new Date(msg.createdAt);
      const ms = d.getTime();
      if (!Number.isNaN(ms)) {
        hourly[d.getHours()] += 1;
        if (ms < firstMs) {
          firstMs = ms;
          firstMessageAt = msg.createdAt;
        }
        if (ms > lastMs) {
          lastMs = ms;
          lastMessageAt = msg.createdAt;
        }
      }
      const mt = msg.mediaType || "text";
      mediaMap.set(mt, (mediaMap.get(mt) || 0) + 1);
    }
  };

  for (const session of direct) {
    const sessionLabel = getSessionLabel(session, character.name);
    const msgs = loadChatMessages(session.id);
    let floor = 0;
    for (const msg of msgs) {
      if (!isIndexableMessage(msg)) continue;
      floor += 1;
      const text = formatFloorText(msg);
      const role = msg.role === "user" ? "user" : msg.role === "system" ? "system" : "assistant";
      directMessageCount += 1;
      pushStats(msg, text, true);
      floors.push({
        key: `${session.id}:${msg.id}`,
        sessionId: session.id,
        sessionLabel,
        isGroup: false,
        floorIndex: floor,
        messageId: msg.id,
        role,
        senderName: resolveSenderName(msg, session, character.name, charNameMap),
        text,
        mediaType: msg.mediaType || "text",
        createdAt: msg.createdAt,
        charCount: text.length,
        tokenCount: estimateTokens(text),
        ...getFloorMediaMeta(msg),
      });
    }
  }

  for (const session of group) {
    const sessionLabel = getSessionLabel(session, character.name);
    const msgs = loadChatMessages(session.id);
    let floor = 0;
    for (const msg of msgs) {
      if (!isIndexableMessage(msg)) continue;
      floor += 1;
      const isTargetChar = matchGroupMessageToCharacter(msg, character.id, character.name);
      if (!isTargetChar) continue;
      const text = formatFloorText(msg);
      groupCharacterMessageCount += 1;
      pushStats(msg, text, true);
      floors.push({
        key: `${session.id}:${msg.id}`,
        sessionId: session.id,
        sessionLabel,
        isGroup: true,
        floorIndex: floor,
        messageId: msg.id,
        role: "assistant",
        senderName: resolveSenderName(msg, session, character.name, charNameMap),
        text,
        mediaType: msg.mediaType || "text",
        createdAt: msg.createdAt,
        charCount: text.length,
        tokenCount: estimateTokens(text),
        ...getFloorMediaMeta(msg),
      });
    }
  }

  const mediaCounts = Array.from(mediaMap.entries())
    .map(([type, count]) => ({ type, label: getMediaLabel(type), count }))
    .sort((a, b) => b.count - a.count);

  return {
    summary: {
      characterId: character.id,
      directSessionCount: direct.length,
      groupSessionCount: group.length,
      directMessageCount,
      groupCharacterMessageCount,
      growthMessageCount: directMessageCount + groupCharacterMessageCount,
      assistantMessageCount,
      userMessageCount,
      totalCharCount,
      totalTokenCount,
      activeDays: activeDaySet.size,
      firstMessageAt,
      lastMessageAt,
      hourlyDistribution: hourly,
      dailyCounts,
      mediaCounts,
    },
    floors,
  };
}

export function filterFloors(
  floors: StardwellFloorItem[],
  opts: {
    scope: FloorScopeFilter;
    role: FloorRoleFilter;
    query: string;
    bookmarkedIds: Set<string>;
    onlyBookmarked: boolean;
    mediaType: string;
    jumpFloor: string;
    sort: FloorSortOrder;
  },
): StardwellFloorItem[] {
  const q = opts.query.trim().toLowerCase();
  const floorNum = opts.jumpFloor.trim() ? Number.parseInt(opts.jumpFloor.trim().replace(/^#/, ""), 10) : NaN;

  const filtered = floors.filter(item => {
    if (opts.scope === "direct" && item.isGroup) return false;
    if (opts.scope === "group" && !item.isGroup) return false;
    if (opts.role !== "all" && item.role !== opts.role) return false;
    if (opts.onlyBookmarked && !opts.bookmarkedIds.has(item.messageId)) return false;
    if (opts.mediaType !== "all" && item.mediaType !== opts.mediaType) return false;
    if (Number.isFinite(floorNum) && item.floorIndex !== floorNum) return false;
    if (q) {
      const hit =
        item.text.toLowerCase().includes(q)
        || item.senderName.toLowerCase().includes(q)
        || item.sessionLabel.toLowerCase().includes(q)
        || `#${item.floorIndex}` === q;
      if (!hit) return false;
    }
    return true;
  });

  if (opts.sort === "tokens") {
    return [...filtered].sort((a, b) => b.tokenCount - a.tokenCount);
  }
  if (opts.sort === "desc") {
    return [...filtered].sort((a, b) => {
      const tDiff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (!Number.isNaN(tDiff) && tDiff !== 0) return tDiff;
      return b.floorIndex - a.floorIndex;
    });
  }
  return [...filtered].sort((a, b) => {
    const tDiff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    if (!Number.isNaN(tDiff) && tDiff !== 0) return tDiff;
    return a.floorIndex - b.floorIndex;
  });
}
