import { kvGet, kvUpdatePersistedEntries, registerKvMigration } from "./kv-db";
import type { PersonalNote } from "./personal-notes-storage";

export const PERSONAL_NOTE_REACTIONS_EVENT = "personal-note-reactions-updated";
const REACTIONS_KEY = "ai_phone_personal_note_reactions_v1";
const DELETED_IDS_KEY = "ai_phone_personal_note_deleted_reactions_v1";
registerKvMigration(REACTIONS_KEY);
registerKvMigration(DELETED_IDS_KEY);

export type NotePeekMode = "online" | "offline";

export type NoteReaction = {
  id: string;
  identityId: string | null;
  characterId: string;
  characterName: string;
  notes: Array<Pick<PersonalNote, "id" | "date" | "kind"> & { title: string }>;
  premise: string;
  text: string;
  createdAt: string;
  stopped?: boolean;
  proactiveMessage?: string;
  mode?: NotePeekMode;
  trigger?: "manual" | "automatic";
  memoryText?: string;
};

export type NoteReactionTimelineProjection = {
  id: string;
  timestamp: string;
  content: string;
};

export const PRIVATE_NOTE_GUIDANCE =
  "偷看是角色私下知道的事。与手记作者互动时，可以按人设自然关心或安慰，避免主动交代消息来源、引用手记原文，或刻意说出「我看了你的日记」。只有人设和当前互动确实需要时才自然提起。";

export const noteReactionMemoryId = (reactionId: string) => `personal_note_reaction_${reactionId}`;

function parseReactions(raw: string | null): NoteReaction[] {
  const parsed: unknown = JSON.parse(raw ?? "[]");
  if (!Array.isArray(parsed)) throw new Error("无法读取偷看观后感。");
  return parsed as NoteReaction[];
}

function parseDeletedIds(raw: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function isNoteReactionDeleted(reactionId: string): boolean {
  return parseDeletedIds(kvGet(DELETED_IDS_KEY)).includes(reactionId);
}

export function loadPersonalNoteReactions(identityId: string | null): NoteReaction[] {
  return parseReactions(kvGet(REACTIONS_KEY))
    .filter(entry => entry && entry.identityId === identityId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function loadNoteReactionProjectionEntries(
  characterId: string,
  options?: { afterTimestamp?: string; identityId?: string | null },
): NoteReactionTimelineProjection[] {
  let reactions: NoteReaction[];
  try {
    reactions = parseReactions(kvGet(REACTIONS_KEY));
  } catch {
    return [];
  }
  return reactions
    .filter(entry =>
      Boolean(entry?.memoryText)
      && entry.characterId === characterId
      && (options?.identityId === undefined || entry.identityId === options.identityId)
      && (!options?.afterTimestamp || entry.createdAt > options.afterTimestamp),
    )
    .map(entry => ({
      id: noteReactionMemoryId(entry.id),
      timestamp: entry.createdAt,
      content: entry.memoryText!,
    }));
}

export function hasNoteReactionMemory(entry: NoteReaction): boolean {
  return Boolean(entry.memoryText) && !isNoteReactionDeleted(entry.id);
}

function announce(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PERSONAL_NOTE_REACTIONS_EVENT));
}

let pendingWrite: Promise<void> = Promise.resolve();
function serialize(action: () => Promise<void>): Promise<void> {
  const write = pendingWrite.then(action);
  pendingWrite = write.catch(() => {});
  return write;
}

export function savePersonalNoteReaction(
  reaction: NoteReaction & { memoryExcerpt?: string },
  remember: boolean,
): Promise<void> {
  const { memoryExcerpt, ...record } = reaction;
  return serialize(async () => {
    if (isNoteReactionDeleted(reaction.id)) {
      throw new Error("偷看记录已删除。");
    }
    const titles = reaction.notes.map(note => `${note.date}《${note.title}》`).join("、");
    const memoryText = remember
      ? [
          `[手记] ${reaction.characterName}偷看了${titles}。情境：${reaction.premise}`,
          memoryExcerpt && `日记记载的事情（作者的记录）：\n${memoryExcerpt}`,
          `角色心声：${reaction.text}`,
          `互动时：${PRIVATE_NOTE_GUIDANCE}`,
        ].filter(Boolean).join("\n")
      : undefined;
    await kvUpdatePersistedEntries({
      [REACTIONS_KEY]: raw => JSON.stringify([
        ...parseReactions(raw).filter(entry => entry?.id !== record.id),
        { ...record, memoryText },
      ]),
    });
    announce();
  });
}

export function deletePersonalNoteReaction(reaction: NoteReaction, identityId: string | null): Promise<void> {
  return serialize(async () => {
    await kvUpdatePersistedEntries({
      [REACTIONS_KEY]: raw => {
        const entries = parseReactions(raw);
        const entry = entries.find(item => item?.id === reaction.id);
        if (!entry || entry.identityId !== identityId || entry.characterId !== reaction.characterId) {
          throw new Error("记录已变化，请重新打开。");
        }
        return JSON.stringify(entries.filter(item => item?.id !== reaction.id));
      },
      [DELETED_IDS_KEY]: raw => {
        const ids = parseDeletedIds(raw);
        return JSON.stringify(Array.from(new Set([...ids, reaction.id])).slice(-200));
      },
    });
    announce();
  });
}
