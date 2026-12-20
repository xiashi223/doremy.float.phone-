// 栖星第二期 · 茶歇与星环总结独立存储（与「楼层收藏」和主进度完全隔离，避免混杂）。

import { kvGet, kvSet, registerKvMigration } from "./kv-db";

export const STARDWELL_BISTRO_STORAGE_KEY = "ai_phone_stardwell_bistro_v1";
export const STARDWELL_BISTRO_UPDATED_EVENT = "stardwell-bistro-updated";

registerKvMigration(STARDWELL_BISTRO_STORAGE_KEY);

export type BistroMode = "drink" | "dessert";
export type BistroRarity = "common" | "rare" | "epic";

export type BistroIngredientSnapshot = {
  characterId: string;
  characterName: string;
  planetName: string;
  archetype: string;
  archetypeLabel: string;
  baseLabel: string;
  seed: number;
  paletteHexes: string[];
  hasRing: boolean;
  moonCount: number;
  edgeMotif: string;
  hasAurora?: boolean;
  hasComet?: boolean;
  craterCount?: number;
  bandCount?: number;
  iridescent?: boolean;
  moonHasRing?: boolean;
};

export type BistroCreation = {
  id: string;
  mode: BistroMode;
  name: string;
  rarity: BistroRarity;
  rarityLabel: string;
  spriteDataUrl: string;
  palette: string[];
  ingredients: BistroIngredientSnapshot[];
  groupSessionId?: string;
  groupName?: string;
  weatherCondition: string;
  weatherLabel: string;
  solarTerm: string;
  festivalLabel?: string;
  garnishLabel: string;
  techniqueId: string;
  techniqueLabel: string;
  processText: string;
  eventText?: string;
  isHiddenReaction?: boolean;
  noteLabels: [string, string, string];
  noteValues: [string, string, string];
  quoteText?: string;
  quoteSource?: string;
  characterReview: string;
  reviewIsAi?: boolean;
  reviewModel?: string;
  spriteIsAi?: boolean;
  userNote: string;
  pinned: boolean;
  codexKeys: string[];
  createdAt: string;
};

export type RingSummaryRecord = {
  id: string;
  characterId: string;
  characterName: string;
  planetName: string;
  mode: "quick" | "ai_chronicle" | "ai_tavern";
  daysLabel: string;
  title: string;
  body: string;
  model?: string;
  createdAt: string;
};

export type StardwellBistroState = {
  version: 1;
  items: BistroCreation[];
  unlockedCodexKeys: string[];
  summaries: RingSummaryRecord[];
  /** 大世界推演是否勾选调取 API（默认 false，完全 0-token） */
  worldEventUseAi?: boolean;
  preferredAiConfigId?: string;
};

export function createDefaultBistroState(): StardwellBistroState {
  return {
    version: 1,
    items: [],
    unlockedCodexKeys: [],
    summaries: [],
    worldEventUseAi: false,
  };
}

export function loadBistroState(): StardwellBistroState {
  if (typeof window === "undefined") return createDefaultBistroState();
  try {
    const raw = kvGet(STARDWELL_BISTRO_STORAGE_KEY);
    if (!raw) return createDefaultBistroState();
    const parsed = JSON.parse(raw) as Partial<StardwellBistroState> | null;
    if (!parsed || typeof parsed !== "object") return createDefaultBistroState();
    const items = Array.isArray(parsed.items)
      ? parsed.items.filter((i): i is BistroCreation => Boolean(i && typeof i === "object" && typeof i.id === "string" && typeof i.name === "string")).slice(0, 160)
      : [];
    const unlockedCodexKeys = Array.isArray(parsed.unlockedCodexKeys)
      ? Array.from(new Set(parsed.unlockedCodexKeys.filter((k): k is string => typeof k === "string" && Boolean(k)))).slice(0, 600)
      : [];
    const summaries = Array.isArray(parsed.summaries)
      ? parsed.summaries.filter((s): s is RingSummaryRecord => Boolean(s && typeof s === "object" && typeof s.id === "string" && typeof s.body === "string")).slice(0, 80)
      : [];
    return {
      version: 1,
      items,
      unlockedCodexKeys,
      summaries,
      worldEventUseAi: parsed.worldEventUseAi === true,
      ...(typeof parsed.preferredAiConfigId === "string" && parsed.preferredAiConfigId ? { preferredAiConfigId: parsed.preferredAiConfigId } : {}),
    };
  } catch {
    return createDefaultBistroState();
  }
}

export function saveBistroState(next: StardwellBistroState): void {
  if (typeof window === "undefined") return;
  kvSet(STARDWELL_BISTRO_STORAGE_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(STARDWELL_BISTRO_UPDATED_EVENT));
}

export function addBistroCreation(item: BistroCreation): StardwellBistroState {
  const state = loadBistroState();
  const unlocked = new Set(state.unlockedCodexKeys);
  for (const k of item.codexKeys) unlocked.add(k);
  const next: StardwellBistroState = {
    ...state,
    items: [item, ...state.items].slice(0, 160),
    unlockedCodexKeys: Array.from(unlocked).slice(0, 600),
  };
  saveBistroState(next);
  return next;
}

export function updateBistroCreation(
  id: string,
  patch: Partial<Pick<BistroCreation, "name" | "userNote" | "pinned" | "characterReview" | "reviewIsAi" | "reviewModel" | "spriteDataUrl" | "spriteIsAi">>,
): StardwellBistroState {
  const state = loadBistroState();
  const next: StardwellBistroState = {
    ...state,
    items: state.items.map(item => {
      if (item.id !== id) return item;
      return {
        ...item,
        ...(patch.name !== undefined ? { name: patch.name.trim().slice(0, 28) || item.name } : {}),
        ...(patch.userNote !== undefined ? { userNote: patch.userNote.slice(0, 400) } : {}),
        ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
        ...(patch.characterReview !== undefined ? { characterReview: patch.characterReview } : {}),
        ...(patch.reviewIsAi !== undefined ? { reviewIsAi: patch.reviewIsAi } : {}),
        ...(patch.reviewModel !== undefined ? { reviewModel: patch.reviewModel } : {}),
        ...(patch.spriteDataUrl !== undefined ? { spriteDataUrl: patch.spriteDataUrl } : {}),
        ...(patch.spriteIsAi !== undefined ? { spriteIsAi: patch.spriteIsAi } : {}),
      };
    }),
  };
  saveBistroState(next);
  return next;
}

export function removeBistroCreation(id: string): StardwellBistroState {
  const state = loadBistroState();
  const next: StardwellBistroState = {
    ...state,
    items: state.items.filter(item => item.id !== id),
  };
  saveBistroState(next);
  return next;
}

export function addRingSummaryRecord(record: RingSummaryRecord): StardwellBistroState {
  const state = loadBistroState();
  const next: StardwellBistroState = {
    ...state,
    summaries: [record, ...state.summaries].slice(0, 80),
  };
  saveBistroState(next);
  return next;
}

export function removeRingSummaryRecord(id: string): StardwellBistroState {
  const state = loadBistroState();
  const next: StardwellBistroState = {
    ...state,
    summaries: state.summaries.filter(s => s.id !== id),
  };
  saveBistroState(next);
  return next;
}

export function setBistroPrefs(patch: { worldEventUseAi?: boolean; preferredAiConfigId?: string }): StardwellBistroState {
  const state = loadBistroState();
  const next: StardwellBistroState = {
    ...state,
    ...(patch.worldEventUseAi !== undefined ? { worldEventUseAi: patch.worldEventUseAi } : {}),
    ...(patch.preferredAiConfigId !== undefined ? { preferredAiConfigId: patch.preferredAiConfigId || undefined } : {}),
  };
  saveBistroState(next);
  return next;
}

export function findBistroPairing(
  target: BistroCreation,
  allItems: BistroCreation[],
): { partner: BistroCreation; reason: string; comment: string } | null {
  const oppositeMode: BistroMode = target.mode === "drink" ? "dessert" : "drink";
  const candidates = allItems.filter(item => item.id !== target.id && item.mode === oppositeMode);
  if (candidates.length === 0) return null;

  const sameGroup = target.groupSessionId
    ? candidates.find(c => c.groupSessionId === target.groupSessionId)
    : undefined;
  if (sameGroup) {
    return {
      partner: sameGroup,
      reason: `同群聊「${target.groupName || "共居客厅"}」`,
      comment: `「${target.name}」遇上「${sameGroup.name}」，恰好是同一场群聊里端出来的默契茶歇。饮品的尾调把甜点的层次托得更轻盈，像一场刚好聊到兴起时的下午茶。`,
    };
  }

  const sameTerm = candidates.find(c => c.solarTerm === target.solarTerm);
  if (sameTerm) {
    return {
      partner: sameTerm,
      reason: `同节气「${target.solarTerm}」`,
      comment: `都是「${target.solarTerm}」这一旬里落笔的配方。「${target.name}」与「${sameTerm.name}」一清一润，放在同一只浅瓷托盘上格外相宜。`,
    };
  }

  const targetCharIds = new Set(target.ingredients.map(i => i.characterId));
  const sameChar = candidates.find(c => c.ingredients.some(i => targetCharIds.has(i.characterId)));
  if (sameChar) {
    const shared = sameChar.ingredients.find(i => targetCharIds.has(i.characterId));
    return {
      partner: sameChar,
      reason: `同角色「${shared?.characterName || "星主"}」`,
      comment: `两道作品里都藏着「${shared?.characterName || "TA"}」的星球风味。把「${target.name}」配着「${sameChar.name}」慢慢品，会发现同一种底色原来能开出两种截然不同的温柔。`,
    };
  }

  return null;
}

function triggerDownload(filename: string, content: string, mime: string): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportBistroAsJson(items: BistroCreation[]): void {
  const today = new Date().toISOString().slice(0, 10);
  triggerDownload(
    `栖星茶歇收藏_${today}.json`,
    JSON.stringify({ schema: "stardwell_bistro", version: 1, exportedAt: new Date().toISOString(), count: items.length, items }, null, 2),
    "application/json;charset=utf-8",
  );
}

export function exportBistroAsMarkdown(items: BistroCreation[]): void {
  const today = new Date().toISOString().slice(0, 10);
  const lines = [
    "# 栖星茶歇收藏柜",
    "",
    `导出时间：${new Date().toLocaleString("zh-CN")}`,
    `藏品数：${items.length}`,
    "",
  ];
  for (const item of items) {
    lines.push(`## ${item.mode === "drink" ? "特饮" : "甜点"} · ${item.name}（${item.rarityLabel}）`);
    lines.push("");
    lines.push(`- 原料：${item.ingredients.map(i => `${i.characterName}（${i.baseLabel}）`).join(" + ")}`);
    lines.push(`- 时令：${item.solarTerm} · ${item.weatherLabel}（${item.garnishLabel}）`);
    lines.push(`- 手法：${item.techniqueLabel}`);
    lines.push(`- ${item.noteLabels[0]}：${item.noteValues[0]}`);
    lines.push(`- ${item.noteLabels[1]}：${item.noteValues[1]}`);
    lines.push(`- ${item.noteLabels[2]}：${item.noteValues[2]}`);
    if (item.quoteText) lines.push(`- 题词：「${item.quoteText}」`);
    lines.push(`- 品鉴评语：${item.characterReview}`);
    if (item.userNote.trim()) lines.push(`- 个人笔记：${item.userNote.trim()}`);
    lines.push("");
  }
  triggerDownload(`栖星茶歇收藏_${today}.md`, lines.join("\n"), "text/markdown;charset=utf-8");
}
