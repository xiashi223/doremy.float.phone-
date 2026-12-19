import { kvGet, kvRemove, kvSet, registerKvMigration } from "./kv-db";
import { formatPromptTimestamp } from "./prompt-time";
import {
  loadPhoneSnapshot,
  readPhoneSnapshotCache,
  recordCheckPhoneProjectionEntry,
  removeCheckPhoneProjectionEntry,
  savePhoneSnapshot,
} from "./checkphone-storage";
import {
  CHECKPHONE_APP_SPECS,
  type CheckPhoneAppId,
  type CheckPhoneChatPayload,
  type CheckPhoneMessagesPayload,
  type CheckPhoneNotesPayload,
  type CheckPhoneReadingBookStatus,
  type CheckPhoneReadingPayload,
  type CheckPhoneSnapshot,
  type CheckPhoneXiaohongshuPayload,
} from "./checkphone-config";
import {
  getEnabledReverseCheckPhonePermissionKeys,
  isReverseCheckPhoneAllowedForCharacter,
  loadCheckPhoneSettings,
  REVERSE_CHECKPHONE_PERMISSION_META,
  type ReverseCheckPhonePermissionKey,
} from "./checkphone-settings";
import { loadCharacters } from "./character-storage";
import { loadChatSessions, saveChatSessions } from "./chat-storage";
import { loadDiaryEntries } from "./diary-entry-storage";
import { loadMomentPosts } from "./moments-storage";
import { loadCalendarWeekPlan } from "./calendar-storage";
import { getWeekStartIso } from "./calendar-utils";
import { loadCharacterLedger } from "./economy/character-ledger";

const CHECKPHONE_ACTION_LOG_KEY = "ai_phone_checkphone_action_logs_v1";
const MAX_ACTION_LOGS = 180;

registerKvMigration(CHECKPHONE_ACTION_LOG_KEY);

export const CHECKPHONE_ACTION_LOGS_CHANGED_EVENT = "checkphone-action-logs-changed";

export type CheckPhoneActionKind = "substitute_reply" | "reverse_check";

export type CheckPhoneSubstituteUndoPayload = {
  appId: "chat" | "messages" | "notes" | "reading" | "xiaohongshu";
  targetKind:
    | "conversation"
    | "group"
    | "message_thread"
    | "note_annotation"
    | "reading_highlight_annotation"
    | "reading_note_annotation"
    | "reading_book_bookmark"
    | "reading_book_status"
    | "xhs_note_like"
    | "xhs_note_save"
    | "xhs_note_comment"
    | "xhs_thread_reply"
    | "dynamic_remark";
  targetId: string;
  targetName: string;
  messageId: string;
  prevPreview: string;
  prevTimeLabel: string;
  sentText: string;
  projectionEntryId?: string | null;
  /** 扩展还原字段：用于笔记/阅读/小红书/动态备注等一键撤回 */
  prevBool?: boolean;
  prevCount?: number;
  prevStatus?: CheckPhoneReadingBookStatus;
  prevBookmarkNote?: string;
  prevRemark?: string;
  prevRemarkUpdatedAt?: string;
  sessionId?: string;
};

export type CheckPhoneReverseUndoPayload = {
  scopes: ReverseCheckPhonePermissionKey[];
  projectionEntryId?: string | null;
  /** 若反查时留下了备忘录互动小尾巴，还原时一并撤回 */
  tailNoteId?: string | null;
  tailAnnotationId?: string | null;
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

function updateXhsNoteAcrossSections(
  payload: CheckPhoneXiaohongshuPayload,
  noteId: string,
  updater: (note: CheckPhoneXiaohongshuPayload["homeNotes"][number]) => CheckPhoneXiaohongshuPayload["homeNotes"][number],
): { payload: CheckPhoneXiaohongshuPayload; changed: boolean } {
  let changed = false;
  const mapList = (list: CheckPhoneXiaohongshuPayload["homeNotes"]) =>
    list.map((note) => {
      if (note.id !== noteId) return note;
      changed = true;
      return updater(note);
    });
  return {
    changed,
    payload: {
      ...payload,
      homeNotes: mapList(payload.homeNotes),
      videoNotes: mapList(payload.videoNotes ?? []),
      myNotes: mapList(payload.myNotes),
    },
  };
}

function readWalletSummarySafe(): string {
  try {
    const raw = kvGet("ai_phone_wallet_state_v1");
    if (!raw) return "暂无钱包记录";
    const parsed = JSON.parse(raw) as {
      balance?: number;
      transactions?: Array<{ category?: string; amount?: number; title?: string }>;
    };
    const balance = typeof parsed.balance === "number" && Number.isFinite(parsed.balance)
      ? parsed.balance.toFixed(2)
      : "0.00";
    const latest = Array.isArray(parsed.transactions) ? parsed.transactions[0] : undefined;
    const latestText = latest && typeof latest.amount === "number"
      ? `，最近：${latest.title || latest.category || "流水"} ${latest.amount >= 0 ? "+" : ""}${latest.amount.toFixed(2)}`
      : "";
    return `余额 ¥${balance}${latestText}`;
  } catch {
    return "读取钱包摘要失败";
  }
}

function readAllCheckPhoneAppsSummary(characterId: string): string {
  const appIds = Object.keys(CHECKPHONE_APP_SPECS) as CheckPhoneAppId[];
  const found: string[] = [];
  for (const appId of appIds) {
    const snap = readPhoneSnapshotCache(characterId, appId);
    if (!snap) continue;
    const label = CHECKPHONE_APP_SPECS[appId].shortLabel || CHECKPHONE_APP_SPECS[appId].label;
    const firstLine = (snap.summary || "").split(/\r?\n/).map((line) => line.trim()).find(Boolean) || "已同步";
    found.push(`${label}(${firstLine.slice(0, 18)})`);
  }
  if (found.length === 0) return "暂未生成任何查手机应用快照";
  return `已同步 ${found.length}/${appIds.length} 个：${found.slice(0, 10).join("、")}${found.length > 10 ? ` 等${found.length}项` : ""}`;
}

/** 动态更新角色对用户的真实私聊备注，并记入可一键还原的操作日志 */
export function applyDynamicUserRemarkChange(
  characterId: string,
  newRemark: string,
  options?: { reason?: string; mood?: string },
): { changed: boolean; prevRemark: string; newRemark: string; logId?: string } {
  const clean = newRemark.replace(/\s+/g, " ").trim().slice(0, 24);
  if (!clean) return { changed: false, prevRemark: "", newRemark: "" };
  const sessions = loadChatSessions();
  const idx = sessions.findIndex((s) => !s.isGroup && s.contactId === characterId);
  if (idx < 0) return { changed: false, prevRemark: "", newRemark: clean };
  const session = sessions[idx];
  const prevRemark = session.characterRemarkForUser || "";
  const prevRemarkUpdatedAt = session.characterRemarkForUserUpdatedAt || "";
  if (prevRemark === clean) return { changed: false, prevRemark, newRemark: clean };

  const nowIso = new Date().toISOString();
  const nextSessions = sessions.slice();
  nextSessions[idx] = {
    ...session,
    characterRemarkForUser: clean,
    characterRemarkForUserUpdatedAt: nowIso,
  };
  saveChatSessions(nextSessions);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("chat-character-remark-updated", { detail: { sessionId: session.id } }));
  }

  const character = loadCharacters().find((c) => c.id === characterId);
  const characterName = character?.name || "未知角色";
  const metaParts = [
    options?.mood ? `情绪：${options.mood}` : "",
    options?.reason ? `原因：${options.reason}` : "",
  ].filter(Boolean);
  const entry = appendCheckPhoneActionLog({
    kind: "substitute_reply",
    characterId,
    characterName,
    appId: "chat",
    title: `动态备注 · 改为「${clean}」`,
    detail: `${prevRemark ? `原备注「${prevRemark}」 → ` : "原无备注 → "}「${clean}」${metaParts.length ? `（${metaParts.join("，")}）` : ""}`,
    createdAt: nowIso,
    undoSubstitute: {
      appId: "chat",
      targetKind: "dynamic_remark",
      targetId: session.id,
      targetName: characterName,
      messageId: "",
      prevPreview: prevRemark,
      prevTimeLabel: prevRemarkUpdatedAt,
      sentText: clean,
      prevRemark,
      prevRemarkUpdatedAt,
      sessionId: session.id,
    },
  });
  return { changed: true, prevRemark, newRemark: clean, logId: entry.id };
}

async function leaveReverseTailOnNotes(
  characterId: string,
  characterName: string,
  scopeLabels: string,
  nowIso: string,
): Promise<{ tailNoteId: string; tailAnnotationId: string } | null> {
  const snapshot = await loadPhoneSnapshot<CheckPhoneNotesPayload>(characterId, "notes");
  if (!snapshot?.payload?.notes?.length) return null;
  const targetNote = snapshot.payload.notes[0];
  const annotationId = `cp_tail_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const formattedTime = formatPromptTimestamp(nowIso) || nowIso.slice(11, 16);
  const nextPayload: CheckPhoneNotesPayload = {
    ...snapshot.payload,
    notes: snapshot.payload.notes.map((note) =>
      note.id === targetNote.id
        ? {
            ...note,
            userAnnotations: [
              ...(note.userAnnotations ?? []),
              {
                id: annotationId,
                text: `[反查小尾巴 ${formattedTime}] ${characterName}刚才顺路翻看了你的「${scopeLabels}」。`,
                createdAt: nowIso,
                kind: "tail",
              },
            ],
          }
        : note,
    ),
  };
  await savePhoneSnapshot({ ...snapshot, updatedAt: nowIso, payload: nextPayload }, { skipProjectionEvent: true });
  return { tailNoteId: targetNote.id, tailAnnotationId: annotationId };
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

    if (undo.targetKind === "dynamic_remark" && undo.sessionId) {
      const sessions = loadChatSessions();
      const idx = sessions.findIndex((s) => s.id === undo.sessionId);
      if (idx >= 0) {
        const nextSessions = sessions.slice();
        nextSessions[idx] = {
          ...nextSessions[idx],
          characterRemarkForUser: undo.prevRemark || undefined,
          characterRemarkForUserUpdatedAt: undo.prevRemarkUpdatedAt || undefined,
        };
        saveChatSessions(nextSessions);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("chat-character-remark-updated", { detail: { sessionId: undo.sessionId } }));
        }
      }
      const next = all.map((item) =>
        item.id === logId ? { ...item, reverted: true, revertedAt: nowIso } : item,
      );
      writeAllLogs(next);
      return { ok: true, message: undo.prevRemark ? `已还原备注为「${undo.prevRemark}」` : "已清除该次动态备注" };
    }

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
              return { ...conv, messages: filtered, preview: undo.prevPreview, timeLabel: undo.prevTimeLabel };
            }),
          };
        } else if (undo.targetKind === "group") {
          nextPayload = {
            ...snapshot.payload,
            groups: snapshot.payload.groups.map((grp) => {
              if (grp.id !== undo.targetId) return grp;
              const filtered = grp.messages.filter((m) => m.id !== undo.messageId);
              if (filtered.length !== grp.messages.length) changed = true;
              return { ...grp, messages: filtered, preview: undo.prevPreview, timeLabel: undo.prevTimeLabel };
            }),
          };
        }
        if (changed) {
          await savePhoneSnapshot({ ...snapshot, updatedAt: nowIso, payload: nextPayload }, { skipProjectionEvent: true });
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
            return { ...thread, messages: filtered, preview: undo.prevPreview, timeLabel: undo.prevTimeLabel };
          }),
        };
        if (changed) {
          await savePhoneSnapshot({ ...snapshot, updatedAt: nowIso, payload: nextPayload }, { skipProjectionEvent: true });
        }
      }
    } else if (undo.appId === "notes" && undo.targetKind === "note_annotation") {
      const snapshot = await loadPhoneSnapshot<CheckPhoneNotesPayload>(target.characterId, "notes");
      if (snapshot?.payload) {
        let changed = false;
        const nextPayload: CheckPhoneNotesPayload = {
          ...snapshot.payload,
          notes: snapshot.payload.notes.map((note) => {
            if (note.id !== undo.targetId) return note;
            const filtered = (note.userAnnotations ?? []).filter((a) => a.id !== undo.messageId);
            if (filtered.length !== (note.userAnnotations ?? []).length) changed = true;
            return { ...note, userAnnotations: filtered };
          }),
        };
        if (changed) {
          await savePhoneSnapshot({ ...snapshot, updatedAt: nowIso, payload: nextPayload }, { skipProjectionEvent: true });
        }
      }
    } else if (undo.appId === "reading") {
      const snapshot = await loadPhoneSnapshot<CheckPhoneReadingPayload>(target.characterId, "reading");
      if (snapshot?.payload) {
        let changed = false;
        let nextPayload: CheckPhoneReadingPayload = snapshot.payload;
        if (undo.targetKind === "reading_highlight_annotation") {
          nextPayload = {
            ...snapshot.payload,
            highlights: snapshot.payload.highlights.map((h) => {
              if (h.id !== undo.targetId) return h;
              const filtered = (h.userAnnotations ?? []).filter((a) => a.id !== undo.messageId);
              if (filtered.length !== (h.userAnnotations ?? []).length) changed = true;
              return { ...h, userAnnotations: filtered };
            }),
          };
        } else if (undo.targetKind === "reading_note_annotation") {
          nextPayload = {
            ...snapshot.payload,
            notes: snapshot.payload.notes.map((n) => {
              if (n.id !== undo.targetId) return n;
              const filtered = (n.userAnnotations ?? []).filter((a) => a.id !== undo.messageId);
              if (filtered.length !== (n.userAnnotations ?? []).length) changed = true;
              return { ...n, userAnnotations: filtered };
            }),
          };
        } else if (undo.targetKind === "reading_book_bookmark") {
          const updateBook = (b: CheckPhoneReadingPayload["currentBooks"][number]) => {
            if (b.id !== undo.targetId) return b;
            changed = true;
            return { ...b, userBookmarkNote: undo.prevBookmarkNote || undefined };
          };
          nextPayload = {
            ...snapshot.payload,
            currentBooks: snapshot.payload.currentBooks.map(updateBook),
            libraryBooks: snapshot.payload.libraryBooks.map(updateBook),
          };
        } else if (undo.targetKind === "reading_book_status" && undo.prevStatus) {
          const updateBook = (b: CheckPhoneReadingPayload["currentBooks"][number]) => {
            if (b.id !== undo.targetId) return b;
            changed = true;
            return { ...b, status: undo.prevStatus! };
          };
          nextPayload = {
            ...snapshot.payload,
            currentBooks: snapshot.payload.currentBooks.map(updateBook),
            libraryBooks: snapshot.payload.libraryBooks.map(updateBook),
          };
        }
        if (changed) {
          await savePhoneSnapshot({ ...snapshot, updatedAt: nowIso, payload: nextPayload }, { skipProjectionEvent: true });
        }
      }
    } else if (undo.appId === "xiaohongshu") {
      const snapshot = await loadPhoneSnapshot<CheckPhoneXiaohongshuPayload>(target.characterId, "xiaohongshu");
      if (snapshot?.payload) {
        let changed = false;
        let nextPayload: CheckPhoneXiaohongshuPayload = snapshot.payload;
        if (undo.targetKind === "xhs_note_like") {
          const res = updateXhsNoteAcrossSections(snapshot.payload, undo.targetId, (note) => ({
            ...note,
            liked: undo.prevBool ?? false,
            likeCount: typeof undo.prevCount === "number" ? undo.prevCount : note.likeCount,
          }));
          changed = res.changed;
          nextPayload = res.payload;
        } else if (undo.targetKind === "xhs_note_save") {
          const res = updateXhsNoteAcrossSections(snapshot.payload, undo.targetId, (note) => ({
            ...note,
            saved: undo.prevBool ?? false,
            saveCount: typeof undo.prevCount === "number" ? undo.prevCount : note.saveCount,
          }));
          changed = res.changed;
          nextPayload = res.payload;
        } else if (undo.targetKind === "xhs_note_comment") {
          const res = updateXhsNoteAcrossSections(snapshot.payload, undo.targetId, (note) => {
            const filtered = note.comments.filter((c) => c.id !== undo.messageId);
            return {
              ...note,
              comments: filtered,
              commentCount: typeof undo.prevCount === "number" ? undo.prevCount : Math.max(0, note.commentCount - 1),
            };
          });
          changed = res.changed;
          nextPayload = res.payload;
        } else if (undo.targetKind === "xhs_thread_reply") {
          nextPayload = {
            ...snapshot.payload,
            messageThreads: snapshot.payload.messageThreads.map((thread) => {
              if (thread.id !== undo.targetId) return thread;
              const filtered = thread.messages.filter((m) => m.id !== undo.messageId);
              if (filtered.length !== thread.messages.length) changed = true;
              return { ...thread, messages: filtered };
            }),
          };
        }
        if (changed) {
          await savePhoneSnapshot({ ...snapshot, updatedAt: nowIso, payload: nextPayload }, { skipProjectionEvent: true });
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
    return { ok: true, message: "已撤回互动并清理对应记忆记录" };
  }

  if (target.kind === "reverse_check" && target.undoReverse) {
    if (target.undoReverse.projectionEntryId) {
      removeCheckPhoneProjectionEntry(target.characterId, target.undoReverse.projectionEntryId);
    }
    if (target.undoReverse.tailNoteId && target.undoReverse.tailAnnotationId) {
      const snapshot = await loadPhoneSnapshot<CheckPhoneNotesPayload>(target.characterId, "notes");
      if (snapshot?.payload) {
        const nextPayload: CheckPhoneNotesPayload = {
          ...snapshot.payload,
          notes: snapshot.payload.notes.map((note) =>
            note.id === target.undoReverse!.tailNoteId
              ? {
                  ...note,
                  userAnnotations: (note.userAnnotations ?? []).filter((a) => a.id !== target.undoReverse!.tailAnnotationId),
                }
              : note,
          ),
        };
        await savePhoneSnapshot({ ...snapshot, updatedAt: nowIso, payload: nextPayload }, { skipProjectionEvent: true });
      }
    }
    const next = all.map((item) =>
      item.id === logId ? { ...item, reverted: true, revertedAt: nowIso } : item,
    );
    writeAllLogs(next);
    return { ok: true, message: "已撤销该次反查记录、小尾巴及记忆注入" };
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
  options?: { recordLog?: boolean; recordMemory?: boolean; leaveTail?: boolean },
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
  const readScopes = scopes.filter((key) => key !== "leave_tail");
  if (readScopes.length === 0) {
    return {
      allowed: false,
      reason: "尚未开启任何反查读取权限（至少勾选 1 项除「留存互动尾巴」外的权限）",
      characterId,
      characterName,
      requireConfirm: settings.reverseCheckPhoneRequireConfirm,
      scopes: [],
      sections: [],
    };
  }

  const sections: Array<{ key: ReverseCheckPhonePermissionKey; label: string; summary: string }> = [];

  for (const key of readScopes) {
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
      } else if (key === "wallet") {
        sections.push({ key, label, summary: readWalletSummarySafe() });
      } else if (key === "phone_apps") {
        sections.push({ key, label, summary: readAllCheckPhoneAppsSummary(characterId) });
      } else if (key === "music") {
        sections.push({ key, label, summary: "本地音乐曲库（异步加载，正式反查时返回曲目数与常听歌单）" });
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

  const shouldLeaveTail = options?.leaveTail !== false && scopes.includes("leave_tail");
  let logId: string | undefined;
  if (options?.recordLog !== false) {
    const scopeLabels = sections.map((s) => s.label).join("、");
    const nowIso = new Date().toISOString();
    const formattedTime = formatPromptTimestamp(nowIso);
    let projectionEntryId: string | null = null;
    if (options?.recordMemory || shouldLeaveTail) {
      projectionEntryId = recordCheckPhoneProjectionEntry(
        characterId,
        "chat",
        `${formattedTime ? `[反查手机 ${formattedTime}]` : "[反查手机]"} {{char}}反查了{{user}}的手机（${scopeLabels}）${shouldLeaveTail ? "，并留下了一枚小尾巴。" : "。"}`,
        { timestamp: nowIso },
      );
    }
    const entry = appendCheckPhoneActionLog({
      kind: "reverse_check",
      characterId,
      characterName,
      appId: "chat",
      title: `反查手机（${sections.length} 项权限${shouldLeaveTail ? " · 留尾巴" : ""}）`,
      detail: sections.map((s) => `【${s.label}】${s.summary}`).join(" | "),
      createdAt: nowIso,
      undoReverse: {
        scopes,
        projectionEntryId,
      },
    });
    logId = entry.id;
    if (shouldLeaveTail) {
      void leaveReverseTailOnNotes(characterId, characterName, scopeLabels, nowIso).then((tail) => {
        if (!tail) return;
        const current = readAllLogs();
        const next = current.map((item) =>
          item.id === entry.id
            ? {
                ...item,
                undoReverse: {
                  ...item.undoReverse!,
                  tailNoteId: tail.tailNoteId,
                  tailAnnotationId: tail.tailAnnotationId,
                },
              }
            : item,
        );
        writeAllLogs(next);
      });
    }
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
