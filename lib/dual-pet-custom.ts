"use client";

import { kvGet, kvSet } from "@/lib/kv-db";

export type CustomActionKey = "kiss" | "hug" | "bonk";
export type CustomActionCgs = Partial<Record<CustomActionKey, string>>;

export type CustomPetSprites = {
  /** 是否优先自动同步「织梦纪事」里当前角色与用户的小人立绘（默认开启） */
  syncFromZhimeng?: boolean;
  /** 手动上传的用户小人立绘 DataURL */
  userSprite?: string;
  /** 手动上传的角色小人立绘（按角色 ID 存储，另有 default 兜底） */
  roleSprites?: Record<string, string>;
};

const SPRITES_KEY = "ai_phone_dual_pet_custom_sprites_v1";

export function loadCustomPetSprites(): CustomPetSprites {
  if (typeof window === "undefined") return { syncFromZhimeng: true, roleSprites: {} };
  try {
    const raw = kvGet(SPRITES_KEY);
    if (!raw) return { syncFromZhimeng: true, roleSprites: {} };
    const parsed = JSON.parse(raw) as CustomPetSprites;
    return {
      syncFromZhimeng: parsed.syncFromZhimeng !== false,
      userSprite: typeof parsed.userSprite === "string" && parsed.userSprite.startsWith("data:image/") ? parsed.userSprite : undefined,
      roleSprites: parsed.roleSprites && typeof parsed.roleSprites === "object" ? parsed.roleSprites : {},
    };
  } catch {
    return { syncFromZhimeng: true, roleSprites: {} };
  }
}

export function saveCustomPetSprites(value: CustomPetSprites): CustomPetSprites {
  const next: CustomPetSprites = {
    syncFromZhimeng: value.syncFromZhimeng !== false,
    userSprite: value.userSprite && value.userSprite.startsWith("data:image/") ? value.userSprite : undefined,
    roleSprites: value.roleSprites ?? {},
  };
  if (typeof window !== "undefined") {
    kvSet(SPRITES_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(EVENT));
  }
  return next;
}

/**
 * 读取「织梦纪事」保存在本机的小人透明底立绘缓存（bigar_fast_sprites_<charId>）
 */
export function readZhimengSprites(characterId?: string): { role?: string; user?: string } {
  if (typeof window === "undefined") return {};
  try {
    const cid = characterId || window.localStorage.getItem("bigar_last_active_char_id") || "";
    const keysToTry = cid ? [`bigar_fast_sprites_${cid}`] : [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith("bigar_fast_sprites_") && !keysToTry.includes(k)) keysToTry.push(k);
    }
    for (const key of keysToTry) {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { c?: string; u?: string };
      const role = typeof parsed?.c === "string" && parsed.c.startsWith("data:image/") ? parsed.c : undefined;
      const user = typeof parsed?.u === "string" && parsed.u.startsWith("data:image/") ? parsed.u : undefined;
      if (role || user) return { role, user };
    }
  } catch {
    /* ignore */
  }
  return {};
}

/**
 * 解析最终用于展示的单人小人立绘（优先织梦纪事同步 -> 手动导入 -> 空则回退默认拼图）
 */
export function resolveActivePetSprites(characterId?: string, sprites = loadCustomPetSprites()): { role?: string; user?: string; fromZhimeng: boolean } {
  const zm = sprites.syncFromZhimeng !== false ? readZhimengSprites(characterId) : {};
  const manualRole = (characterId && sprites.roleSprites?.[characterId]) || sprites.roleSprites?.default;
  const manualUser = sprites.userSprite;
  return {
    role: zm.role || manualRole,
    user: zm.user || manualUser,
    fromZhimeng: Boolean(zm.role || zm.user),
  };
}

const KEYS: CustomActionKey[] = ["kiss", "hug", "bonk"];

const KEY = "ai_phone_dual_pet_action_cgs_v1";
const EVENT = "dual-pet-custom-updated";

export function loadCustomActionCgs(): CustomActionCgs {
  if (typeof window === "undefined") return {};
  try {
    const raw = kvGet(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as CustomActionCgs;
    const result: CustomActionCgs = {};
    for (const key of KEYS) {
      if (typeof parsed[key] === "string" && parsed[key]!.startsWith("data:image/")) result[key] = parsed[key];
    }
    return result;
  } catch {
    return {};
  }
}

export function saveCustomActionCgs(value: CustomActionCgs): CustomActionCgs {
  // An upload for an action that no longer exists (摸头) is dropped here.
  const next: CustomActionCgs = Object.fromEntries(KEYS.filter(key => value[key]).map(key => [key, value[key]]));
  if (typeof window !== "undefined") {
    kvSet(KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(EVENT));
  }
  return next;
}

export function subscribeCustomActionCgs(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

/** Keep the uploaded pair's own aspect ratio (2:1, square, etc.) but cap the
 *  long side at 1024 so the local IndexedDB record stays small. */
export async function fileToActionCg(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas 2D unavailable");
    context.drawImage(bitmap, 0, 0, width, height);
    return canvas.toDataURL("image/webp", 0.92);
  } finally {
    bitmap.close();
  }
}
