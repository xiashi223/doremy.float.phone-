import { kvGet, kvSet } from "./kv-db";
import { DEFAULT_CHECKPHONE_BILINGUAL_PROMPT } from "./bilingual-prompt-defaults";
import { isCheckPhoneAppId, type CheckPhoneAppId } from "./checkphone-config";

const CHECKPHONE_SETTINGS_KEY = "checkphone-settings";

export type CheckPhoneSettings = {
  bilingualTranslationEnabled: boolean;
  collapseBilingualTranslation: boolean;
  bilingualTranslationPrompt: string;
  /** 按角色自定义启用的查手机子应用列表；未配置时沿用 AI 默认分配 */
  customAppsByCharacter?: Record<string, CheckPhoneAppId[]>;
};

const DEFAULT_CHECKPHONE_SETTINGS: CheckPhoneSettings = {
  bilingualTranslationEnabled: true,
  collapseBilingualTranslation: true,
  bilingualTranslationPrompt: DEFAULT_CHECKPHONE_BILINGUAL_PROMPT,
  customAppsByCharacter: {},
};

export const CHECKPHONE_SETTINGS_CHANGED_EVENT = "checkphone-settings-changed";

export function loadCheckPhoneSettings(): CheckPhoneSettings {
  try {
    const raw = kvGet(CHECKPHONE_SETTINGS_KEY);
    if (!raw) return DEFAULT_CHECKPHONE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<CheckPhoneSettings>;
    const rawCustom = parsed.customAppsByCharacter;
    const customAppsByCharacter: Record<string, CheckPhoneAppId[]> = {};
    if (rawCustom && typeof rawCustom === "object" && !Array.isArray(rawCustom)) {
      for (const [charId, ids] of Object.entries(rawCustom)) {
        if (!Array.isArray(ids)) continue;
        const cleanIds = Array.from(new Set(ids.filter((id): id is CheckPhoneAppId => typeof id === "string" && isCheckPhoneAppId(id))));
        if (cleanIds.length > 0) customAppsByCharacter[charId] = cleanIds;
      }
    }
    return {
      ...DEFAULT_CHECKPHONE_SETTINGS,
      bilingualTranslationEnabled: parsed.bilingualTranslationEnabled !== false,
      collapseBilingualTranslation: parsed.collapseBilingualTranslation !== false,
      bilingualTranslationPrompt:
        typeof parsed.bilingualTranslationPrompt === "string"
          ? parsed.bilingualTranslationPrompt
          : DEFAULT_CHECKPHONE_BILINGUAL_PROMPT,
      customAppsByCharacter,
    };
  } catch {
    return DEFAULT_CHECKPHONE_SETTINGS;
  }
}

export function saveCheckPhoneSettings(settings: CheckPhoneSettings): void {
  kvSet(CHECKPHONE_SETTINGS_KEY, JSON.stringify(settings));
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<CheckPhoneSettings>(CHECKPHONE_SETTINGS_CHANGED_EVENT, {
      detail: settings,
    }),
  );
}
