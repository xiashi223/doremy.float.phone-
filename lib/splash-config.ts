import { kvGet, kvRemove, kvSet, registerKvMigration } from "./kv-db";

export const SPLASH_CONFIG_STORAGE_KEY = "ai_phone_custom_splash_v1";
export const SPLASH_CONFIG_CHANGED_EVENT = "splash-config-updated";

registerKvMigration(SPLASH_CONFIG_STORAGE_KEY);

export type CustomSplashConfig = {
  enabled: boolean;
  name: string;
  htmlString: string;
  updatedAt: string;
};

export const DEFAULT_CUSTOM_SPLASH_CONFIG: CustomSplashConfig = {
  enabled: false,
  name: "默认流体气球开屏",
  htmlString: "",
  updatedAt: "",
};

export function loadCustomSplashConfig(): CustomSplashConfig {
  if (typeof window === "undefined") return { ...DEFAULT_CUSTOM_SPLASH_CONFIG };
  const raw = kvGet(SPLASH_CONFIG_STORAGE_KEY);
  if (!raw) return { ...DEFAULT_CUSTOM_SPLASH_CONFIG };
  try {
    const parsed = JSON.parse(raw) as Partial<CustomSplashConfig>;
    const htmlString = typeof parsed.htmlString === "string" ? parsed.htmlString : "";
    return {
      enabled: parsed.enabled === true && htmlString.trim().length > 0,
      name: typeof parsed.name === "string" && parsed.name.trim()
        ? parsed.name.trim().slice(0, 40)
        : "自定义开屏",
      htmlString,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
  } catch {
    return { ...DEFAULT_CUSTOM_SPLASH_CONFIG };
  }
}

export function saveCustomSplashConfig(input: {
  enabled?: boolean;
  name?: string;
  htmlString?: string;
}): CustomSplashConfig {
  const current = loadCustomSplashConfig();
  const htmlString = typeof input.htmlString === "string" ? input.htmlString : current.htmlString;
  const enabled = input.enabled !== undefined ? input.enabled : htmlString.trim().length > 0;
  const next: CustomSplashConfig = {
    enabled: enabled && htmlString.trim().length > 0,
    name: typeof input.name === "string" && input.name.trim()
      ? input.name.trim().slice(0, 40)
      : (current.name || "自定义开屏"),
    htmlString,
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    kvSet(SPLASH_CONFIG_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(SPLASH_CONFIG_CHANGED_EVENT, { detail: next }));
  }
  return next;
}

export function resetCustomSplashConfig(): CustomSplashConfig {
  if (typeof window !== "undefined") {
    kvRemove(SPLASH_CONFIG_STORAGE_KEY);
    window.dispatchEvent(new CustomEvent(SPLASH_CONFIG_CHANGED_EVENT, { detail: DEFAULT_CUSTOM_SPLASH_CONFIG }));
  }
  return { ...DEFAULT_CUSTOM_SPLASH_CONFIG };
}
