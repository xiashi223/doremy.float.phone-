import {
  loadPersistedPersonalNoteTimerSettings,
  noteTimerClaimPrefix,
  PERSONAL_NOTE_TIMER_EVENT,
} from "./personal-note-timer-settings";
import { kvGet, kvReadPersisted, kvRemoveClaims, kvUpdatePersisted, registerKvMigration } from "./kv-db";

export const PERSONAL_NOTES_KEY = "ai_phone_personal_notes_v1";
registerKvMigration(PERSONAL_NOTES_KEY);

export type PersonalNoteKind = "diary";

export type PersonalNote = {
  id: string;
  identityId: string | null;
  kind: PersonalNoteKind;
  title: string;
  body: string;
  date: string;
  updatedAt: string;
  autoPeek?: { dueAt: number; epoch: string; characterIds: string[] };
};

function parseNotes(current: string | null): PersonalNote[] {
  if (current === null) return [];
  const parsed: unknown = JSON.parse(current);
  if (!Array.isArray(parsed)) throw new Error("无法读取日记数据");
  return parsed as PersonalNote[];
}

export async function loadPersistedPersonalNotes(): Promise<PersonalNote[]> {
  return parseNotes(await kvReadPersisted(PERSONAL_NOTES_KEY)).filter(note => note && note.kind === "diary");
}

export function loadPersonalNotes(identityId: string | null): PersonalNote[] {
  return parseNotes(kvGet(PERSONAL_NOTES_KEY))
    .filter(note => note && note.identityId === identityId && note.kind === "diary")
    .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
}

async function updateNotes(update: (notes: PersonalNote[]) => PersonalNote[]): Promise<void> {
  await kvUpdatePersisted(PERSONAL_NOTES_KEY, value => JSON.stringify(update(parseNotes(value))));
}

export async function savePersonalNote(note: Omit<PersonalNote, "updatedAt">): Promise<void> {
  if (!note.title.trim() && !note.body.trim()) throw new Error("请填写标题或正文");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(note.date)) throw new Error("请选择日记日期");
  const settings = await loadPersistedPersonalNoteTimerSettings();
  await updateNotes(notes => {
    const index = notes.findIndex(item => item?.id === note.id);
    const autoPeek = index >= 0
      ? notes[index].autoPeek
      : settings.enabled && settings.characterIds.length
        ? { dueAt: Date.now() + settings.delayMinutes * 60_000, epoch: settings.epoch, characterIds: settings.characterIds }
        : undefined;
    const saved: PersonalNote = { ...note, kind: "diary", title: note.title.trim(), updatedAt: new Date().toISOString(), autoPeek };
    if (index < 0) return [...notes, saved];
    if (notes[index].identityId !== note.identityId) throw new Error("无法更新这条日记");
    notes[index] = saved;
    return notes;
  });
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PERSONAL_NOTE_TIMER_EVENT));
}

export async function deletePersonalNote(id: string, identityId: string | null): Promise<void> {
  await updateNotes(notes => notes.filter(note => note?.id !== id || note.identityId !== identityId));
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PERSONAL_NOTE_TIMER_EVENT));
  await kvRemoveClaims(noteTimerClaimPrefix(id)).catch(() => {});
}
