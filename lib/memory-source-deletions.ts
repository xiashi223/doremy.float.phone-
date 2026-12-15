import { loadCharacters } from "./character-storage";
import {
  deleteMemoryEntries,
  getAllCharacterIdsWithMemories,
  getLastCoreSummarizedTimestamp,
  getLastSummarizedTimestamp,
  loadMemoryEntries,
  setLastCoreSummarizedTimestamp,
  setLastSummarizedTimestamp,
} from "./memory-storage";

export type MemoryRepairReport = {
  scannedCharacters: number;
  scannedEntries: number;
  orphanEntryIds: string[];
  orphanCharacterIds: string[];
  duplicateEntryIds: string[];
  emptyOrCorruptEntryIds: string[];
  futureCursorCharacterIds: string[];
};

export type MemoryRepairOptions = {
  cleanOrphans: boolean;
  cleanDuplicates: boolean;
  cleanEmptyOrCorrupt: boolean;
  resetFutureCursors: boolean;
};

export type MemoryRepairResult = {
  removedOrphans: number;
  removedDuplicates: number;
  removedEmptyOrCorrupt: number;
  resetCursors: number;
};

export async function inspectMemoryRepairReport(): Promise<MemoryRepairReport> {
  const validCharacters = new Set(loadCharacters().map((c) => c.id));
  const memoryCharacterIds = await getAllCharacterIdsWithMemories();
  const allCharIds = Array.from(new Set([...validCharacters, ...memoryCharacterIds]));

  const orphanEntryIds: string[] = [];
  const orphanCharacterIds: string[] = [];
  const duplicateEntryIds: string[] = [];
  const emptyOrCorruptEntryIds: string[] = [];
  const futureCursorCharacterIds: string[] = [];

  let scannedEntries = 0;
  const nowUpperBound = Date.now() + 5 * 60 * 1000;

  for (const charId of allCharIds) {
    const entries = await loadMemoryEntries(charId);
    scannedEntries += entries.length;

    if (!validCharacters.has(charId)) {
      if (entries.length > 0) {
        orphanCharacterIds.push(charId);
        for (const e of entries) orphanEntryIds.push(e.id);
      }
      continue;
    }

    // Check future/corrupted summary timestamps
    const lastLong = getLastSummarizedTimestamp(charId);
    const lastCore = getLastCoreSummarizedTimestamp(charId);
    const longTs = lastLong ? Date.parse(lastLong) : NaN;
    const coreTs = lastCore ? Date.parse(lastCore) : NaN;
    if (
      (lastLong && (!Number.isFinite(longTs) || longTs > nowUpperBound))
      || (lastCore && (!Number.isFinite(coreTs) || coreTs > nowUpperBound))
    ) {
      futureCursorCharacterIds.push(charId);
    }

    // Check empty/corrupt & duplicates (keep latest per type + normalized text)
    const seen = new Map<string, string>();
    for (const entry of entries) {
      const normalized = (entry.content || "").replace(/\s+/g, " ").trim();
      const tsValid = Boolean(entry.createdAt && Number.isFinite(Date.parse(entry.createdAt)));
      if (!normalized || !tsValid) {
        emptyOrCorruptEntryIds.push(entry.id);
        continue;
      }
      const sig = `${entry.type}::${normalized}`;
      const prevId = seen.get(sig);
      if (prevId) {
        // entries are sorted ascending by createdAt, so drop older duplicate
        duplicateEntryIds.push(prevId);
      }
      seen.set(sig, entry.id);
    }
  }

  return {
    scannedCharacters: allCharIds.length,
    scannedEntries,
    orphanEntryIds,
    orphanCharacterIds,
    duplicateEntryIds,
    emptyOrCorruptEntryIds,
    futureCursorCharacterIds,
  };
}

export async function runMemoryRepair(
  report: MemoryRepairReport,
  options: MemoryRepairOptions,
): Promise<MemoryRepairResult> {
  const toDelete = new Set<string>();
  let removedOrphans = 0;
  let removedDuplicates = 0;
  let removedEmptyOrCorrupt = 0;
  let resetCursors = 0;

  if (options.cleanOrphans && report.orphanEntryIds.length > 0) {
    for (const id of report.orphanEntryIds) toDelete.add(id);
    removedOrphans = report.orphanEntryIds.length;
  }
  if (options.cleanDuplicates && report.duplicateEntryIds.length > 0) {
    for (const id of report.duplicateEntryIds) toDelete.add(id);
    removedDuplicates = report.duplicateEntryIds.length;
  }
  if (options.cleanEmptyOrCorrupt && report.emptyOrCorruptEntryIds.length > 0) {
    for (const id of report.emptyOrCorruptEntryIds) toDelete.add(id);
    removedEmptyOrCorrupt = report.emptyOrCorruptEntryIds.length;
  }

  if (toDelete.size > 0) {
    await deleteMemoryEntries(Array.from(toDelete));
  }

  if (options.resetFutureCursors && report.futureCursorCharacterIds.length > 0) {
    const fallbackIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    for (const charId of report.futureCursorCharacterIds) {
      const lastLong = getLastSummarizedTimestamp(charId);
      if (lastLong && (!Number.isFinite(Date.parse(lastLong)) || Date.parse(lastLong) > Date.now() + 5 * 60 * 1000)) {
        setLastSummarizedTimestamp(charId, fallbackIso);
      }
      const lastCore = getLastCoreSummarizedTimestamp(charId);
      if (lastCore && (!Number.isFinite(Date.parse(lastCore)) || Date.parse(lastCore) > Date.now() + 5 * 60 * 1000)) {
        setLastCoreSummarizedTimestamp(charId, fallbackIso);
      }
      resetCursors += 1;
    }
  }

  return {
    removedOrphans,
    removedDuplicates,
    removedEmptyOrCorrupt,
    resetCursors,
  };
}
