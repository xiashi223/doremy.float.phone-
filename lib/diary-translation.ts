import { kvGet, kvSet, registerKvMigration } from "./kv-db";
import { loadApiConfigs, loadBindingConfig, resolveBinding } from "./settings-storage";
import { simpleLLMCall } from "./api-helpers";

const DIARY_STYLE_KEY = "ai_phone_diary_character_styles_v1";
const DIARY_TRANSLATE_PREFS_KEY = "ai_phone_diary_translate_prefs_v1";
const DIARY_TRANSLATE_CACHE_KEY = "ai_phone_diary_translate_cache_v1";

registerKvMigration(DIARY_STYLE_KEY);
registerKvMigration(DIARY_TRANSLATE_PREFS_KEY);
registerKvMigration(DIARY_TRANSLATE_CACHE_KEY);

export const DIARY_TRANSLATE_PRESETS = [
  { id: "auto_zh", label: "自动译为简体中文", promptTarget: "自然流畅的简体中文" },
  { id: "ja", label: "日语", promptTarget: "自然地道的日语（日常手记口吻）" },
  { id: "ko", label: "韩语", promptTarget: "自然地道的韩语（日常日记口吻）" },
  { id: "en", label: "英语", promptTarget: "自然地道的英语（日常日记口吻）" },
  { id: "fr", label: "法语", promptTarget: "浪漫自然的法语" },
  { id: "classical_zh", label: "古风文言", promptTarget: "雅致有趣的古代文言文手记体" },
  { id: "jp_dub", label: "日剧翻译腔", promptTarget: "带一点搞怪戏剧感的日剧/轻小说中文翻译腔" },
  { id: "shakespeare", label: "莎士比亚英式", promptTarget: "莎士比亚戏剧风格的华丽英文" },
] as const;

export type DiaryTranslatePrefs = {
  /** 全局默认目标：auto_zh / 预设 id / "custom" */
  defaultPresetId: string;
  /** 当 defaultPresetId === "custom" 时的自定义语种或腔调说明 */
  customTargetLabel: string;
};

export const DEFAULT_DIARY_TRANSLATE_PREFS: DiaryTranslatePrefs = {
  defaultPresetId: "auto_zh",
  customTargetLabel: "",
};

export type DiaryTranslationResult = {
  title: string;
  body: string;
  targetLabel: string;
  updatedAt: string;
};

export const DIARY_PREFS_UPDATED_EVENT = "diary-prefs-updated";

// ── 角色独立日记风格 ────────────────────────────────────

export function loadAllCharacterDiaryStyles(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = kvGet(DIARY_STYLE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string" && v.trim()) result[k] = v.trim().slice(0, 600);
    }
    return result;
  } catch {
    return {};
  }
}

export function loadCharacterDiaryStyle(characterId: string): string {
  if (!characterId) return "";
  return loadAllCharacterDiaryStyles()[characterId] || "";
}

export function saveCharacterDiaryStyle(characterId: string, style: string): Record<string, string> {
  const all = loadAllCharacterDiaryStyles();
  const cleaned = style.trim().slice(0, 600);
  if (cleaned) all[characterId] = cleaned;
  else delete all[characterId];
  if (typeof window !== "undefined") {
    kvSet(DIARY_STYLE_KEY, JSON.stringify(all));
    window.dispatchEvent(new Event(DIARY_PREFS_UPDATED_EVENT));
  }
  return all;
}

// ── 手记全局翻译偏好 ────────────────────────────────────

export function loadDiaryTranslatePrefs(): DiaryTranslatePrefs {
  if (typeof window === "undefined") return DEFAULT_DIARY_TRANSLATE_PREFS;
  try {
    const raw = kvGet(DIARY_TRANSLATE_PREFS_KEY);
    if (!raw) return DEFAULT_DIARY_TRANSLATE_PREFS;
    const parsed = JSON.parse(raw) as Partial<DiaryTranslatePrefs>;
    return {
      defaultPresetId: typeof parsed.defaultPresetId === "string" && parsed.defaultPresetId.trim()
        ? parsed.defaultPresetId.trim()
        : "auto_zh",
      customTargetLabel: typeof parsed.customTargetLabel === "string"
        ? parsed.customTargetLabel.trim().slice(0, 60)
        : "",
    };
  } catch {
    return DEFAULT_DIARY_TRANSLATE_PREFS;
  }
}

export function saveDiaryTranslatePrefs(prefs: DiaryTranslatePrefs): DiaryTranslatePrefs {
  const next: DiaryTranslatePrefs = {
    defaultPresetId: prefs.defaultPresetId?.trim() || "auto_zh",
    customTargetLabel: (prefs.customTargetLabel || "").trim().slice(0, 60),
  };
  if (typeof window !== "undefined") {
    kvSet(DIARY_TRANSLATE_PREFS_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(DIARY_PREFS_UPDATED_EVENT));
  }
  return next;
}

export function resolveTargetSpec(presetId: string, customLabel?: string): { cacheKey: string; label: string; promptTarget: string } {
  if (presetId === "custom") {
    const clean = (customLabel || "").trim().slice(0, 60) || "简体中文";
    return { cacheKey: `custom:${clean}`, label: clean, promptTarget: clean };
  }
  const preset = DIARY_TRANSLATE_PRESETS.find(item => item.id === presetId);
  if (preset) return { cacheKey: preset.id, label: preset.label, promptTarget: preset.promptTarget };
  const clean = presetId.trim().slice(0, 60) || "简体中文";
  return { cacheKey: `custom:${clean}`, label: clean, promptTarget: clean };
}

// ── 本地译文缓存 ────────────────────────────────────────

type TranslationCacheMap = Record<string, DiaryTranslationResult>;

function loadCacheMap(): TranslationCacheMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = kvGet(DIARY_TRANSLATE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as TranslationCacheMap : {};
  } catch {
    return {};
  }
}

function saveCacheMap(map: TranslationCacheMap): void {
  if (typeof window === "undefined") return;
  const entries = Object.entries(map);
  const trimmed = entries.length > 260
    ? Object.fromEntries(entries.sort((a, b) => (b[1].updatedAt || "").localeCompare(a[1].updatedAt || "")).slice(0, 220))
    : map;
  kvSet(DIARY_TRANSLATE_CACHE_KEY, JSON.stringify(trimmed));
}

export function buildTranslationCacheKey(entryKey: string, targetCacheKey: string): string {
  return `${entryKey}::${targetCacheKey}`;
}

export function getCachedDiaryTranslation(entryKey: string, targetCacheKey: string): DiaryTranslationResult | null {
  if (!entryKey) return null;
  return loadCacheMap()[buildTranslationCacheKey(entryKey, targetCacheKey)] || null;
}

export function saveCachedDiaryTranslation(entryKey: string, targetCacheKey: string, value: DiaryTranslationResult): void {
  if (!entryKey) return;
  const map = loadCacheMap();
  map[buildTranslationCacheKey(entryKey, targetCacheKey)] = value;
  saveCacheMap(map);
}

// ── 翻译执行 ────────────────────────────────────────────

export async function translateDiaryContent(params: {
  entryKey: string;
  title?: string;
  body: string;
  presetId: string;
  customTargetLabel?: string;
  characterId?: string;
  force?: boolean;
}): Promise<DiaryTranslationResult> {
  const spec = resolveTargetSpec(params.presetId, params.customTargetLabel);
  if (!params.force) {
    const cached = getCachedDiaryTranslation(params.entryKey, spec.cacheKey);
    if (cached) return cached;
  }

  const bindings = loadBindingConfig();
  const slot = resolveBinding(bindings, params.characterId, "diary");
  const configs = loadApiConfigs();
  const apiConfig = configs.find(item => item.id === slot.apiConfigId) ?? configs.find(item => item.apiKey?.trim()) ?? configs[0];
  if (!apiConfig) {
    throw new Error("请先在「设置 → API 设置」中配置可用的文字 API。");
  }

  const title = (params.title || "").trim();
  const body = (params.body || "").trim();
  if (!title && !body) throw new Error("当前日记内容为空，无法翻译。");

  const prompt = [
    `请将下面这篇日记翻译/改写为「${spec.promptTarget}」。`,
    "要求：",
    "1. 忠实保留原日记的意思、情绪、口吻和段落换行；如果目标带有特定风格/腔调，请自然融入该风味。",
    "2. 只输出合法 JSON，格式严格为 {\"title\":\"翻译后的标题(无标题则空串)\",\"body\":\"翻译后的正文(保留换行)\"}，不要输出 Markdown 代码块或任何额外解释。",
    "",
    `原标题：${title || "（无标题）"}`,
    `原正文：\n${body}`,
  ].join("\n");

  const res = await simpleLLMCall(
    apiConfig,
    [{ role: "user", content: prompt }],
    { temperature: 0.4, label: `手记翻译·${spec.label}` },
  );
  if (!res.content) {
    throw new Error(res.error || "翻译返回为空，请重试。");
  }

  let parsedTitle = "";
  let parsedBody = "";
  const match = res.content.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const obj = JSON.parse(match[0]) as { title?: unknown; body?: unknown };
      parsedTitle = typeof obj.title === "string" ? obj.title.trim() : "";
      parsedBody = typeof obj.body === "string" ? obj.body.trim() : "";
    } catch { /* fallback below */ }
  }
  if (!parsedBody) {
    parsedBody = res.content.replace(/^```(?:json)?\s*|```$/g, "").trim();
  }

  const result: DiaryTranslationResult = {
    title: title ? (parsedTitle || title) : "",
    body: parsedBody,
    targetLabel: spec.label,
    updatedAt: new Date().toISOString(),
  };
  saveCachedDiaryTranslation(params.entryKey, spec.cacheKey, result);
  return result;
}
