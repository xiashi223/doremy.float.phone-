import { kvGet, kvRemove, kvSet, registerKvMigration } from "./kv-db";
import { formatPromptTimestamp } from "./prompt-time";
import {
  loadPhoneSnapshot,
  recordCheckPhoneProjectionEntry,
  removeCheckPhoneProjectionEntry,
  savePhoneSnapshot,
} from "./checkphone-storage";
import type {
  CheckPhoneAppId,
  CheckPhoneChatPayload,
  CheckPhoneMessagesPayload,
  CheckPhoneSnapshot,
} from "./checkphone-config";
import {
  getEnabledReverseCheckPhonePermissionKeys,
  isReverseCheckPhoneAllowedForCharacter,
  loadCheckPhoneSettings,
  REVERSE_CHECKPHONE_PERMISSION_META,
  type ReverseCheckPhonePermissionKey,
} from "./checkphone-settings";
import { loadCharacters } from "./character-storage";
import { loadChatSessions } from "./chat-storage";
import { loadDiaryEntries } from "./diary-entry-storage";
import { loadMomentPosts } from "./moments-storage";
import { loadCalendarWeekPlan } from "./calendar-storage";
import { getWeekStartIso } from "./calendar-utils";
import { loadCharacterLedger } from "./economy/character-ledger";

const CHECKPHONE_ACTION_LOG_KEY = "ai_phone_checkphone_action_logs_v1";
const MAX_ACTION_LOGS = 160;

registerKvMigration(CHECKPHONE_ACTION_LOG_KEY);

export const CHECKPHONE_ACTION_LOGS_CHANGED_EVENT = "checkphone-action-logs-changed";

export type CheckPhoneActionKind = "substitute_reply" | "reverse_check";

export type CheckPhoneSubstituteUndoPayload = {
  appId: "chat" | "messages";
  targetKind: "conversation" | "group" | "message_thread";
  targetId: string;
  targetName: string;
  messageId: string;
  prevPreview: string;
  prevTimeLabel: string;
  sentText: string;
  projectionEntryId?: string | null;
};

export type CheckPhoneReverseUndoPayload = {
  scopes: ReverseCheckPhonePermissionKey[];
  projectionEntryId?: string | null;
};

export type CheckPhoneActionLogEntry = {
  id: string;
  kind: CheckPhoneActionKind;
  characterId: string;
  characterName: string;
  appId: CheckPhoneAppId;
  title: string;
  detail: string;
  createdAt: string;
  reverted?: boolean;
  revertedAt?: string;
  undoSubstitute?: CheckPhoneSubstituteUndoPayload;
  undoReverse?: CheckPhoneReverseUndoPayload;
};

function emitLogsChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(CHECKPHONE_ACTION_LOGS_CHANGED_EVENT));
}

function generateLogId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function readAllLogs(): CheckPhoneActionLogEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = kvGet(CHECKPHONE_ACTION_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is CheckPhoneActionLogEntry =>
        Boolean(
          entry &&
            typeof entry.id === "string" &&
            (entry.kind === "substitute_reply" || entry.kind === "reverse_check") &&
            typeof entry.characterId === "string" &&
            typeof entry.createdAt === "string",
        ),
    );
  } catch {
    return [];
  }
}

function writeAllLogs(entries: CheckPhoneActionLogEntry[]): void {
  if (typeof window === "undefined") return;
  const compacted = [...entries]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_ACTION_LOGS);
  kvSet(CHECKPHONE_ACTION_LOG_KEY, JSON.stringify(compacted));
  emitLogsChanged();
}

export function loadCheckPhoneActionLogs(characterId?: string): CheckPhoneActionLogEntry[] {
  const all = readAllLogs().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!characterId) return all;
  return all.filter((entry) => entry.characterId === characterId);
}

export function appendCheckPhoneActionLog(
  input: Omit<CheckPhoneActionLogEntry, "id" | "createdAt"> & {
    id?: string;
    createdAt?: string;
  },
): CheckPhoneActionLogEntry {
  const entry: CheckPhoneActionLogEntry = {
    ...input,
    id: input.id || generateLogId("cp_log"),
    createdAt: input.createdAt || new Date().toISOString(),
  };
  const current = readAllLogs();
  writeAllLogs([entry, ...current.filter((item) => item.id !== entry.id)]);
  return entry;
}

export function removeCheckPhoneActionLog(logId: string): void {
  const next = readAllLogs().filter((item) => item.id !== logId);
  if (next.length === 0) {
    kvRemove(CHECKPHONE_ACTION_LOG_KEY);
    emitLogsChanged();
    return;
  }
  writeAllLogs(next);
}

export function clearCheckPhoneActionLogs(characterId?: string): void {
  if (!characterId) {
    kvRemove(CHECKPHONE_ACTION_LOG_KEY);
    emitLogsChanged();
    return;
  }
  const next = readAllLogs().filter((item) => item.characterId !== characterId);
  if (next.length === 0) {
    kvRemove(CHECKPHONE_ACTION_LOG_KEY);
    emitLogsChanged();
    return;
  }
  writeAllLogs(next);
}

export async function revertCheckPhoneActionLog(
  logId: string,
): Promise<{ ok: boolean; message: string }> {
  const all = readAllLogs();
  const target = all.find((item) => item.id === logId);
  if (!target) return { ok: false, message: "未找到对应操作记录" };
  if (target.reverted) return { ok: false, message: "该操作已还原" };

  const nowIso = new Date().toISOString();

  if (target.kind === "substitute_reply" && target.undoSubstitute) {
    const undo = target.undoSubstitute;
    if (undo.appId === "chat") {
      const snapshot = await loadPhoneSnapshot<CheckPhoneChatPayload>(target.characterId, "chat");
      if (snapshot?.payload) {
        let changed = false;
        let nextPayload: CheckPhoneChatPayload = snapshot.payload;
        if (undo.targetKind === "conversation") {
          nextPayload = {
            ...snapshot.payload,
            conversations: snapshot.payload.conversations.map((conv) => {
              if (conv.id !== undo.targetId) return conv;
              const filtered = conv.messages.filter((m) => m.id !== undo.messageId);
              if (filtered.length !== conv.messages.length) changed = true;
              return {
                ...conv,
                messages: filtered,
                preview: undo.prevPreview,
                timeLabel: undo.prevTimeLabel,
              };
            }),
          };
        } else if (undo.targetKind === "group") {
          nextPayload = {
            ...snapshot.payload,
            groups: snapshot.payload.groups.map((grp) => {
              if (grp.id !== undo.targetId) return grp;
              const filtered = grp.messages.filter((m) => m.id !== undo.messageId);
              if (filtered.length !== grp.messages.length) changed = true;
              return {
                ...grp,
                messages: filtered,
                preview: undo.prevPreview,
                timeLabel: undo.prevTimeLabel,
              };
            }),
          };
        }
        if (changed) {
          const nextSnapshot: CheckPhoneSnapshot<CheckPhoneChatPayload> = {
            ...snapshot,
            updatedAt: nowIso,
            payload: nextPayload,
          };
          await savePhoneSnapshot(nextSnapshot, { skipProjectionEvent: true });
        }
      }
    } else if (undo.appId === "messages") {
      const snapshot = await loadPhoneSnapshot<CheckPhoneMessagesPayload>(target.characterId, "messages");
      if (snapshot?.payload) {
        let changed = false;
        const nextPayload: CheckPhoneMessagesPayload = {
          ...snapshot.payload,
          threads: snapshot.payload.threads.map((thread) => {
            if (thread.id !== undo.targetId) return thread;
            const filtered = thread.messages.filter((m) => m.id !== undo.messageId);
            if (filtered.length !== thread.messages.length) changed = true;
            return {
              ...thread,
              messages: filtered,
              preview: undo.prevPreview,
              timeLabel: undo.prevTimeLabel,
            };
          }),
        };
        if (changed) {
          const nextSnapshot: CheckPhoneSnapshot<CheckPhoneMessagesPayload> = {
            ...snapshot,
            updatedAt: nowIso,
            payload: nextPayload,
          };
          await savePhoneSnapshot(nextSnapshot, { skipProjectionEvent: true });
        }
      }
    }
    if (undo.projectionEntryId) {
      removeCheckPhoneProjectionEntry(target.characterId, undo.projectionEntryId);
    }
    const next = all.map((item) =>
      item.id === logId ? { ...item, reverted: true, revertedAt: nowIso } : item,
    );
    writeAllLogs(next);
    return { ok: true, message: "已撤回替回复消息并清理对应记忆记录" };
  }

  if (target.kind === "reverse_check" && target.undoReverse) {
    if (target.undoReverse.projectionEntryId) {
      removeCheckPhoneProjectionEntry(target.characterId, target.undoReverse.projectionEntryId);
    }
    const next = all.map((item) =>
      item.id === logId ? { ...item, reverted: true, revertedAt: nowIso } : item,
    );
    writeAllLogs(next);
    return { ok: true, message: "已撤销该次反查记录及其短期记忆注入" };
  }

  const next = all.map((item) =>
    item.id === logId ? { ...item, reverted: true, revertedAt: nowIso } : item,
  );
  writeAllLogs(next);
  return { ok: true, message: "已标记为已还原" };
}

export type ReverseCheckPhonePreviewResult = {
  allowed: boolean;
  reason?: string;
  characterId: string;
  characterName: string;
  requireConfirm: boolean;
  scopes: ReverseCheckPhonePermissionKey[];
  sections: Array<{ key: ReverseCheckPhonePermissionKey; label: string; summary: string }>;
  logId?: string;
};

export function executeReverseCheckPhonePreview(
  characterId: string,
  options?: { recordLog?: boolean; recordMemory?: boolean },
): ReverseCheckPhonePreviewResult {
  const settings = loadCheckPhoneSettings();
  const character = loadCharacters().find((c) => c.id === characterId);
  const characterName = character?.name || "未知角色";

  if (!settings.reverseCheckPhoneEnabled) {
    return {
      allowed: false,
      reason: "反查手机总开关当前处于关闭状态",
      characterId,
      characterName,
      requireConfirm: settings.reverseCheckPhoneRequireConfirm,
      scopes: [],
      sections: [],
    };
  }

  if (!isReverseCheckPhoneAllowedForCharacter(settings, characterId)) {
    return {
      allowed: false,
      reason: `${characterName} 不在反查手机授权白名单内`,
      characterId,
      characterName,
      requireConfirm: settings.reverseCheckPhoneRequireConfirm,
      scopes: [],
      sections: [],
    };
  }

  const scopes = getEnabledReverseCheckPhonePermissionKeys(settings);
  if (scopes.length === 0) {
    return {
      allowed: false,
      reason: "尚未开启任何反查分项权限",
      characterId,
      characterName,
      requireConfirm: settings.reverseCheckPhoneRequireConfirm,
      scopes: [],
      sections: [],
    };
  }

  const sections: Array<{ key: ReverseCheckPhonePermissionKey; label: string; summary: string }> = [];

  for (const key of scopes) {
    const meta = REVERSE_CHECKPHONE_PERMISSION_META.find((m) => m.key === key);
    const label = meta?.label || key;
    try {
      if (key === "chat") {
        const sessions = loadChatSessions();
        const allChars = loadCharacters();
        const recentNames = sessions
          .slice(0, 5)
          .map((s) => {
            if (s.isGroup) return `[群] ${s.groupName || "未命名群聊"}`;
            if (s.alias?.trim()) return s.alias.trim();
            const cId = s.characterId || s.contactId;
            return allChars.find((c) => c.id === cId)?.name || "私聊会话";
          })
          .join("、");
        sections.push({
          key,
          label,
          summary: sessions.length > 0
            ? `共 ${sessions.length} 个会话，最近：${recentNames}`
            : "暂无聊天会话",
        });
      } else if (key === "notes") {
        const entries = loadDiaryEntries().slice(0, 3);
        const titles = entries
          .map((e) => (e.title || e.body || "无标题").replace(/\s+/g, " ").slice(0, 18))
          .join("、");
        sections.push({
          key,
          label,
          summary: entries.length > 0
            ? `共 ${loadDiaryEntries().length} 篇手记，最近：${titles}`
            : "暂无手记内容",
        });
      } else if (key === "moments") {
        const posts = loadMomentPosts();
        const latest = posts.slice(0, 2).map((p) => (p.content || "").replace(/\s+/g, " ").slice(0, 22)).filter(Boolean).join("；");
        sections.push({
          key,
          label,
          summary: posts.length > 0
            ? `共 ${posts.length} 条动态${latest ? `，最新：「${latest}」` : ""}`
            : "暂无朋友圈动态",
        });
      } else if (key === "calendar") {
        const weekStart = getWeekStartIso(new Date());
        const plan = loadCalendarWeekPlan("user", "user", weekStart);
        const items = plan?.items ?? [];
        const sample = items.slice(0, 3).map((i) => `${i.date.slice(5)} ${i.startTime} ${i.title}`).join("；");
        sections.push({
          key,
          label,
          summary: items.length > 0
            ? `本周共 ${items.length} 条日程：${sample}`
            : "本周暂无明确日程",
        });
      } else if (key === "economy") {
        const ledger = loadCharacterLedger(characterId);
        if (ledger) {
          const latestTx = ledger.transactions[0];
          sections.push({
            key,
            label,
            summary: `关联账本余额 ¥${ledger.balance.toFixed(2)}${latestTx ? `，最近：${latestTx.category} ${latestTx.amount >= 0 ? "+" : ""}${latestTx.amount.toFixed(2)}` : ""}`,
          });
        } else {
          sections.push({ key, label, summary: "暂无该角色关联账本记录" });
        }
      } else if (key === "device") {
        const now = new Date();
        const online = typeof navigator !== "undefined" ? (navigator.onLine ? "在线" : "离线") : "未知";
        const viewport = typeof window !== "undefined" ? `${window.innerWidth}×${window.innerHeight}` : "未知";
        sections.push({
          key,
          label,
          summary: `时间 ${now.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}，网络${online}，视口 ${viewport}`,
        });
      }
    } catch {
      sections.push({ key, label, summary: "读取摘要时出现异常（已安全跳过）" });
    }
  }

  let logId: string | undefined;
  if (options?.recordLog !== false) {
    const scopeLabels = sections.map((s) => s.label).join("、");
    const nowIso = new Date().toISOString();
    const formattedTime = formatPromptTimestamp(nowIso);
    let projectionEntryId: string | null = null;
    if (options?.recordMemory) {
      projectionEntryId = recordCheckPhoneProjectionEntry(
        characterId,
        "chat",
        `${formattedTime ? `[反查手机 ${formattedTime}]` : "[反查手机]"} {{char}}反查了{{user}}的手机（${scopeLabels}）。`,
        { timestamp: nowIso },
      );
    }
    const entry = appendCheckPhoneActionLog({
      kind: "reverse_check",
      characterId,
      characterName,
      appId: "chat",
      title: `反查手机（${sections.length} 项权限）`,
      detail: sections.map((s) => `【${s.label}】${s.summary}`).join(" | "),
      createdAt: nowIso,
      undoReverse: {
        scopes,
        projectionEntryId,
      },
    });
    logId = entry.id;
  }

  return {
    allowed: true,
    characterId,
    characterName,
    requireConfirm: settings.reverseCheckPhoneRequireConfirm,
    scopes,
    sections,
    logId,
  };
}
