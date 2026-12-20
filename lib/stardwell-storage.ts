import { kvGet, kvSet, registerKvMigration } from "./kv-db";

export const STARDWELL_STORAGE_KEY = "ai_phone_stardwell_v1";
export const STARDWELL_UPDATED_EVENT = "stardwell-updated";

registerKvMigration(STARDWELL_STORAGE_KEY);

export type StardwellPlanetProfile = {
  characterId: string;
  seed: number;
  rerollCount: number;
  alias?: string;
  createdAt: string;
  updatedAt: string;
};

export type StardwellFavorite = {
  id: string;
  characterId: string;
  sessionId: string;
  sessionLabel: string;
  isGroup: boolean;
  messageId: string;
  floorIndex: number;
  role: "user" | "assistant" | "system";
  senderName: string;
  content: string;
  note: string;
  tags: string[];
  pinned: boolean;
  messageCreatedAt: string;
  savedAt: string;
};

export type StardwellState = {
  version: 1;
  planets: Record<string, StardwellPlanetProfile>;
  favorites: StardwellFavorite[];
  focusActiveMinutes: number;
  focusTodayDate: string;
  focusTodayMinutes: number;
};

export type StardwellStageInfo = {
  stage: 0 | 1 | 2 | 3 | 4 | 5;
  label: string;
  description: string;
  minPoints: number;
  nextPoints: number | null;
};

export type StardwellGrowthBreakdown = {
  totalPoints: number;
  messagePoints: number;
  favoritePoints: number;
  focusPoints: number;
  messageCount: number;
  favoriteCount: number;
  focusMinutes: number;
  stage: 0 | 1 | 2 | 3 | 4 | 5;
  stageLabel: string;
  stageDescription: string;
  stageMin: number;
  stageNext: number | null;
  progress: number;
};

export const STARDWELL_STAGES: readonly StardwellStageInfo[] = [
  { stage: 0, label: "星尘", description: "微光初聚，尚未凝成星核", minPoints: 0, nextPoints: 20 },
  { stage: 1, label: "微核", description: "核心成形，偶有碎屑环绕", minPoints: 20, nextPoints: 80 },
  { stage: 2, label: "岩壳", description: "表面沉降出最初的纹理", minPoints: 80, nextPoints: 200 },
  { stage: 3, label: "潮汐", description: "大气层与云带开始流动", minPoints: 200, nextPoints: 450 },
  { stage: 4, label: "栖光", description: "极光与微光点缀昼夜边界", minPoints: 450, nextPoints: 1000 },
  { stage: 5, label: "星环", description: "轨道稳固，星环与伴星长驻", minPoints: 1000, nextPoints: null },
];

export const FAVORITE_GROWTH_WEIGHT = 8;
export const FOCUS_MINUTES_PER_POINT = 2;

function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function hashStringToSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

export function createDefaultStardwellState(): StardwellState {
  return {
    version: 1,
    planets: {},
    favorites: [],
    focusActiveMinutes: 0,
    focusTodayDate: getTodayKey(),
    focusTodayMinutes: 0,
  };
}

function sanitizeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim().slice(0, 24);
    if (trimmed && !out.includes(trimmed)) out.push(trimmed);
    if (out.length >= 12) break;
  }
  return out;
}

function normalizeFavorite(raw: unknown): StardwellFavorite | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<StardwellFavorite>;
  if (typeof item.id !== "string" || typeof item.characterId !== "string" || typeof item.messageId !== "string") {
    return null;
  }
  const role = item.role === "user" || item.role === "assistant" || item.role === "system" ? item.role : "assistant";
  return {
    id: item.id,
    characterId: item.characterId,
    sessionId: typeof item.sessionId === "string" ? item.sessionId : "",
    sessionLabel: typeof item.sessionLabel === "string" ? item.sessionLabel : "会话",
    isGroup: item.isGroup === true,
    messageId: item.messageId,
    floorIndex: typeof item.floorIndex === "number" && Number.isFinite(item.floorIndex) ? Math.max(1, Math.floor(item.floorIndex)) : 1,
    role,
    senderName: typeof item.senderName === "string" ? item.senderName : "",
    content: typeof item.content === "string" ? item.content : "",
    note: typeof item.note === "string" ? item.note : "",
    tags: sanitizeStringArray(item.tags),
    pinned: item.pinned === true,
    messageCreatedAt: typeof item.messageCreatedAt === "string" ? item.messageCreatedAt : new Date().toISOString(),
    savedAt: typeof item.savedAt === "string" ? item.savedAt : new Date().toISOString(),
  };
}

export function loadStardwellState(): StardwellState {
  if (typeof window === "undefined") return createDefaultStardwellState();
  try {
    const raw = kvGet(STARDWELL_STORAGE_KEY);
    if (!raw) return createDefaultStardwellState();
    const parsed = JSON.parse(raw) as Partial<StardwellState> | null;
    if (!parsed || typeof parsed !== "object") return createDefaultStardwellState();

    const planets: Record<string, StardwellPlanetProfile> = {};
    if (parsed.planets && typeof parsed.planets === "object") {
      for (const [key, value] of Object.entries(parsed.planets)) {
        if (!value || typeof value !== "object") continue;
        const p = value as Partial<StardwellPlanetProfile>;
        const charId = typeof p.characterId === "string" && p.characterId ? p.characterId : key;
        const seed = typeof p.seed === "number" && Number.isFinite(p.seed) ? ((Math.floor(p.seed) >>> 0) || 1) : hashStringToSeed(charId);
        planets[charId] = {
          characterId: charId,
          seed,
          rerollCount: typeof p.rerollCount === "number" && Number.isFinite(p.rerollCount) ? Math.max(0, Math.floor(p.rerollCount)) : 0,
          ...(typeof p.alias === "string" && p.alias.trim() ? { alias: p.alias.trim().slice(0, 24) } : {}),
          createdAt: typeof p.createdAt === "string" ? p.createdAt : new Date().toISOString(),
          updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : new Date().toISOString(),
        };
      }
    }

    const favorites = Array.isArray(parsed.favorites)
      ? parsed.favorites.map(normalizeFavorite).filter((x): x is StardwellFavorite => Boolean(x))
      : [];

    const today = getTodayKey();
    const savedDate = typeof parsed.focusTodayDate === "string" ? parsed.focusTodayDate : today;
    const focusActiveMinutes = typeof parsed.focusActiveMinutes === "number" && Number.isFinite(parsed.focusActiveMinutes)
      ? Math.max(0, Math.floor(parsed.focusActiveMinutes))
      : 0;
    const rawToday = typeof parsed.focusTodayMinutes === "number" && Number.isFinite(parsed.focusTodayMinutes)
      ? Math.max(0, Math.floor(parsed.focusTodayMinutes))
      : 0;

    return {
      version: 1,
      planets,
      favorites,
      focusActiveMinutes,
      focusTodayDate: today,
      focusTodayMinutes: savedDate === today ? rawToday : 0,
    };
  } catch {
    return createDefaultStardwellState();
  }
}

export function saveStardwellState(next: StardwellState): void {
  if (typeof window === "undefined") return;
  kvSet(STARDWELL_STORAGE_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(STARDWELL_UPDATED_EVENT));
}

export function getOrCreatePlanetProfile(state: StardwellState, characterId: string): StardwellPlanetProfile {
  const existing = state.planets[characterId];
  if (existing) return existing;
  const now = new Date().toISOString();
  return {
    characterId,
    seed: hashStringToSeed(`stardwell:${characterId}`),
    rerollCount: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export function rerollCharacterPlanet(characterId: string): StardwellPlanetProfile {
  const state = loadStardwellState();
  const prev = getOrCreatePlanetProfile(state, characterId);
  const entropy = `${characterId}:${prev.rerollCount + 1}:${Date.now()}:${Math.random()}`;
  const nextSeed = hashStringToSeed(entropy);
  const nextProfile: StardwellPlanetProfile = {
    ...prev,
    seed: nextSeed === prev.seed ? ((prev.seed + 2654435761) >>> 0) || 1 : nextSeed,
    rerollCount: prev.rerollCount + 1,
    updatedAt: new Date().toISOString(),
  };
  saveStardwellState({
    ...state,
    planets: { ...state.planets, [characterId]: nextProfile },
  });
  return nextProfile;
}

export function renameCharacterPlanet(characterId: string, alias: string): StardwellPlanetProfile {
  const state = loadStardwellState();
  const prev = getOrCreatePlanetProfile(state, characterId);
  const cleaned = alias.trim().slice(0, 24);
  const nextProfile: StardwellPlanetProfile = {
    ...prev,
    updatedAt: new Date().toISOString(),
  };
  if (cleaned) nextProfile.alias = cleaned;
  else delete nextProfile.alias;
  saveStardwellState({
    ...state,
    planets: { ...state.planets, [characterId]: nextProfile },
  });
  return nextProfile;
}

export function toggleFavoriteMessage(input: {
  characterId: string;
  sessionId: string;
  sessionLabel: string;
  isGroup: boolean;
  messageId: string;
  floorIndex: number;
  role: "user" | "assistant" | "system";
  senderName: string;
  content: string;
  messageCreatedAt: string;
}): { state: StardwellState; added: boolean; item?: StardwellFavorite } {
  const state = loadStardwellState();
  const idx = state.favorites.findIndex(
    item => item.characterId === input.characterId && item.messageId === input.messageId,
  );
  if (idx >= 0) {
    const nextFavorites = state.favorites.filter((_, i) => i !== idx);
    const nextState: StardwellState = { ...state, favorites: nextFavorites };
    saveStardwellState(nextState);
    return { state: nextState, added: false };
  }
  const now = new Date().toISOString();
  const created: StardwellFavorite = {
    id: `fav_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    characterId: input.characterId,
    sessionId: input.sessionId,
    sessionLabel: input.sessionLabel,
    isGroup: input.isGroup,
    messageId: input.messageId,
    floorIndex: input.floorIndex,
    role: input.role,
    senderName: input.senderName,
    content: input.content,
    note: "",
    tags: [],
    pinned: false,
    messageCreatedAt: input.messageCreatedAt,
    savedAt: now,
  };
  const nextState: StardwellState = {
    ...state,
    planets: {
      ...state.planets,
      [input.characterId]: state.planets[input.characterId] ?? getOrCreatePlanetProfile(state, input.characterId),
    },
    favorites: [created, ...state.favorites],
  };
  saveStardwellState(nextState);
  return { state: nextState, added: true, item: created };
}

export function removeFavorite(id: string): StardwellState {
  const state = loadStardwellState();
  const nextState: StardwellState = {
    ...state,
    favorites: state.favorites.filter(item => item.id !== id),
  };
  saveStardwellState(nextState);
  return nextState;
}

export function updateFavorite(
  id: string,
  patch: Partial<Pick<StardwellFavorite, "note" | "tags" | "pinned">>,
): StardwellState {
  const state = loadStardwellState();
  const nextFavorites = state.favorites.map(item => {
    if (item.id !== id) return item;
    return {
      ...item,
      ...(patch.note !== undefined ? { note: patch.note.slice(0, 400) } : {}),
      ...(patch.tags !== undefined ? { tags: sanitizeStringArray(patch.tags) } : {}),
      ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
    };
  });
  const nextState: StardwellState = { ...state, favorites: nextFavorites };
  saveStardwellState(nextState);
  return nextState;
}

export function computePlanetGrowth(input: {
  messageCount: number;
  favoriteCount: number;
  focusMinutes: number;
}): StardwellGrowthBreakdown {
  const messageCount = Math.max(0, Math.floor(input.messageCount));
  const favoriteCount = Math.max(0, Math.floor(input.favoriteCount));
  const focusMinutes = Math.max(0, Math.floor(input.focusMinutes));

  const messagePoints = messageCount;
  const favoritePoints = favoriteCount * FAVORITE_GROWTH_WEIGHT;
  const focusPoints = Math.floor(focusMinutes / FOCUS_MINUTES_PER_POINT);
  const totalPoints = messagePoints + favoritePoints + focusPoints;

  let current: StardwellStageInfo = STARDWELL_STAGES[0];
  for (const s of STARDWELL_STAGES) {
    if (totalPoints >= s.minPoints) current = s;
  }
  const progress = current.nextPoints === null
    ? 1
    : Math.max(0, Math.min(1, (totalPoints - current.minPoints) / Math.max(1, current.nextPoints - current.minPoints)));

  return {
    totalPoints,
    messagePoints,
    favoritePoints,
    focusPoints,
    messageCount,
    favoriteCount,
    focusMinutes,
    stage: current.stage,
    stageLabel: current.label,
    stageDescription: current.description,
    stageMin: current.minPoints,
    stageNext: current.nextPoints,
    progress,
  };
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

export function exportFavoritesAsJson(items: StardwellFavorite[], label: string): void {
  const safeName = (label || "all").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 32);
  const payload = {
    schema: "stardwell_favorites",
    version: 1,
    exportedAt: new Date().toISOString(),
    scope: label,
    count: items.length,
    items,
  };
  triggerDownload(`栖星收藏_${safeName}_${getTodayKey()}.json`, JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
}

export function exportFavoritesAsMarkdown(items: StardwellFavorite[], label: string): void {
  const safeName = (label || "all").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 32);
  const lines: string[] = [
    `# 栖星收藏 · ${label}`,
    "",
    `导出时间：${new Date().toLocaleString("zh-CN")}`,
    `条目数：${items.length}`,
    "",
  ];
  for (const item of items) {
    const header = `## #${item.floorIndex} · ${item.senderName || (item.role === "user" ? "我" : "角色")}（${item.sessionLabel}）`;
    lines.push(header);
    lines.push("");
    lines.push(`- 时间：${new Date(item.messageCreatedAt).toLocaleString("zh-CN")}`);
    if (item.tags.length > 0) lines.push(`- 标签：${item.tags.join(" / ")}`);
    if (item.pinned) lines.push("- 状态：已置顶");
    lines.push("");
    lines.push(item.content || "[无文本内容]");
    if (item.note.trim()) {
      lines.push("");
      lines.push(`> 备注：${item.note.trim()}`);
    }
    lines.push("");
  }
  triggerDownload(`栖星收藏_${safeName}_${getTodayKey()}.md`, lines.join("\n"), "text/markdown;charset=utf-8");
}

export function startStardwellActivityTracker(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};

  let lastInteractionAt = Date.now();
  const touch = () => {
    lastInteractionAt = Date.now();
  };

  const eventOptions: AddEventListenerOptions = { passive: true, capture: true };
  window.addEventListener("pointerdown", touch, eventOptions);
  window.addEventListener("keydown", touch, eventOptions);
  window.addEventListener("scroll", touch, eventOptions);
  document.addEventListener("visibilitychange", touch, { passive: true });

  const timer = window.setInterval(() => {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - lastInteractionAt > 90_000) return;
    const state = loadStardwellState();
    const today = getTodayKey();
    const nextTodayMinutes = state.focusTodayDate === today ? state.focusTodayMinutes + 1 : 1;
    saveStardwellState({
      ...state,
      focusActiveMinutes: state.focusActiveMinutes + 1,
      focusTodayDate: today,
      focusTodayMinutes: nextTodayMinutes,
    });
  }, 60_000);

  return () => {
    window.clearInterval(timer);
    window.removeEventListener("pointerdown", touch, eventOptions);
    window.removeEventListener("keydown", touch, eventOptions);
    window.removeEventListener("scroll", touch, eventOptions);
    document.removeEventListener("visibilitychange", touch);
  };
}
