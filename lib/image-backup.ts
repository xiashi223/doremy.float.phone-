import JSZip from "jszip";
import { downloadFile } from "./download-utils";
import { openIndexedDbAtLeast } from "./idb-open";

const THEME_DB_NAME = "ai_phone_theme_db_v1";
const THEME_ASSET_STORE = "assets";
const MEDIA_CACHE_DB_NAME = "AiPhoneMediaCacheDB";
const MEDIA_CACHE_STORE = "entries";

export const IMAGE_BACKUP_RESTORED_EVENT = "ai-phone-image-backup-restored";

export type ImageBackupRange = "all" | "7d" | "3d";

export type ImageBackupSummary = {
  themeImageCount: number;
  themeImageBytes: number;
  mediaCacheImageCount: number;
  mediaCacheImageBytes: number;
  totalCount: number;
  totalBytes: number;
};

export type ImageBackupManifest = {
  format: "ai-phone-image-backup";
  version: 1;
  createdAt: string;
  range: ImageBackupRange;
  totalCount: number;
  totalBytes: number;
  items: Array<{
    store: "theme_assets" | "media_cache";
    id: string;
    type?: string;
    mimeType: string;
    updatedAt?: string;
    createdAt?: number;
    retainedBy?: string[];
    sha256?: string;
    fileName: string;
    bytes: number;
  }>;
};

function runIdbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string } | null {
  const match = /^data:([^;]+);base64,([\s\S]+)$/.exec(dataUrl);
  if (!match) return null;
  const mimeType = match[1] || "image/png";
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { blob: new Blob([bytes], { type: mimeType }), mimeType };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.readAsDataURL(blob);
  });
}

function withinRange(timestampMs: number | undefined, range: ImageBackupRange): boolean {
  if (range === "all" || !timestampMs || !Number.isFinite(timestampMs)) return true;
  const days = range === "3d" ? 3 : 7;
  return Date.now() - timestampMs <= days * 24 * 60 * 60 * 1000;
}

export async function inspectImageBackupSummary(): Promise<ImageBackupSummary> {
  let themeImageCount = 0;
  let themeImageBytes = 0;
  let mediaCacheImageCount = 0;
  let mediaCacheImageBytes = 0;

  try {
    const themeDb = await openIndexedDbAtLeast(THEME_DB_NAME, 2, (db) => {
      if (!db.objectStoreNames.contains(THEME_ASSET_STORE)) {
        db.createObjectStore(THEME_ASSET_STORE, { keyPath: "id" });
      }
    });
    const tx = themeDb.transaction(THEME_ASSET_STORE, "readonly");
    const records = await runIdbRequest<Array<{ id: string; mimeType?: string; dataUrl?: string; type?: string }>>(
      tx.objectStore(THEME_ASSET_STORE).getAll(),
    );
    for (const rec of records || []) {
      if (!rec?.dataUrl || rec.type === "chat_sound" || (rec.mimeType && !rec.mimeType.startsWith("image/"))) continue;
      themeImageCount += 1;
      themeImageBytes += Math.floor((rec.dataUrl.length * 3) / 4);
    }
    themeDb.close();
  } catch {
    // ignore
  }

  try {
    const cacheDb = await openIndexedDbAtLeast(MEDIA_CACHE_DB_NAME, 1, () => {});
    if (cacheDb.objectStoreNames.contains(MEDIA_CACHE_STORE)) {
      const tx = cacheDb.transaction(MEDIA_CACHE_STORE, "readonly");
      const entries = await runIdbRequest<Array<{ id: string; blob?: Blob; mimeType?: string; mediaCategory?: string }>>(
        tx.objectStore(MEDIA_CACHE_STORE).getAll(),
      );
      for (const entry of entries || []) {
        const isImg = entry?.mediaCategory === "image" || Boolean(entry?.mimeType?.startsWith("image/"));
        if (!isImg || !entry?.blob) continue;
        mediaCacheImageCount += 1;
        mediaCacheImageBytes += entry.blob.size;
      }
    }
    cacheDb.close();
  } catch {
    // ignore
  }

  return {
    themeImageCount,
    themeImageBytes,
    mediaCacheImageCount,
    mediaCacheImageBytes,
    totalCount: themeImageCount + mediaCacheImageCount,
    totalBytes: themeImageBytes + mediaCacheImageBytes,
  };
}

export async function exportImageBackupZip(range: ImageBackupRange = "all"): Promise<{ blob: Blob; manifest: ImageBackupManifest }> {
  const zip = new JSZip();
  const items: ImageBackupManifest["items"] = [];
  let totalBytes = 0;

  try {
    const themeDb = await openIndexedDbAtLeast(THEME_DB_NAME, 2, (db) => {
      if (!db.objectStoreNames.contains(THEME_ASSET_STORE)) {
        db.createObjectStore(THEME_ASSET_STORE, { keyPath: "id" });
      }
    });
    const tx = themeDb.transaction(THEME_ASSET_STORE, "readonly");
    const records = await runIdbRequest<Array<{ id: string; type?: string; mimeType?: string; dataUrl?: string; updatedAt?: string }>>(
      tx.objectStore(THEME_ASSET_STORE).getAll(),
    );
    for (const rec of records || []) {
      if (!rec?.id || !rec.dataUrl || rec.type === "chat_sound") continue;
      const updatedMs = rec.updatedAt ? Date.parse(rec.updatedAt) : undefined;
      if (rec.type === "chat_bg" && !withinRange(updatedMs, range)) continue;
      const converted = dataUrlToBlob(rec.dataUrl);
      if (!converted || !converted.mimeType.startsWith("image/")) continue;
      const ext = (converted.mimeType.split("/")[1] || "png").replace("jpeg", "jpg");
      const fileName = `images/theme_${rec.id}.${ext}`;
      zip.file(fileName, converted.blob);
      totalBytes += converted.blob.size;
      items.push({
        store: "theme_assets",
        id: rec.id,
        type: rec.type || "chat_bg",
        mimeType: converted.mimeType,
        updatedAt: rec.updatedAt,
        fileName,
        bytes: converted.blob.size,
      });
    }
    themeDb.close();
  } catch {
    // ignore
  }

  try {
    const cacheDb = await openIndexedDbAtLeast(MEDIA_CACHE_DB_NAME, 1, () => {});
    if (cacheDb.objectStoreNames.contains(MEDIA_CACHE_STORE)) {
      const tx = cacheDb.transaction(MEDIA_CACHE_STORE, "readonly");
      const entries = await runIdbRequest<Array<{
        id: string;
        blob?: Blob;
        mimeType?: string;
        mediaCategory?: string;
        createdAt?: number;
        retainedBy?: string[];
        sha256?: string;
      }>>(tx.objectStore(MEDIA_CACHE_STORE).getAll());
      for (const entry of entries || []) {
        const isImg = entry?.mediaCategory === "image" || Boolean(entry?.mimeType?.startsWith("image/"));
        if (!entry?.id || !isImg || !entry.blob) continue;
        if (!withinRange(entry.createdAt, range)) continue;
        const mimeType = entry.mimeType || entry.blob.type || "image/png";
        const ext = (mimeType.split("/")[1] || "png").replace("jpeg", "jpg");
        const fileName = `images/cache_${entry.id}.${ext}`;
        zip.file(fileName, entry.blob);
        totalBytes += entry.blob.size;
        items.push({
          store: "media_cache",
          id: entry.id,
          mimeType,
          createdAt: entry.createdAt,
          retainedBy: entry.retainedBy,
          sha256: entry.sha256,
          fileName,
          bytes: entry.blob.size,
        });
      }
    }
    cacheDb.close();
  } catch {
    // ignore
  }

  const manifest: ImageBackupManifest = {
    format: "ai-phone-image-backup",
    version: 1,
    createdAt: new Date().toISOString(),
    range,
    totalCount: items.length,
    totalBytes,
    items,
  };
  zip.file("image-backup-manifest.json", JSON.stringify(manifest, null, 2));
  const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", mimeType: "application/zip" });
  return { blob, manifest };
}

export async function downloadImageBackupZip(range: ImageBackupRange = "all"): Promise<ImageBackupManifest> {
  const { blob, manifest } = await exportImageBackupZip(range);
  const date = manifest.createdAt.replace(/[:.]/g, "-").slice(0, 19);
  await downloadFile(blob, `ai-phone-images-${range}-${date}.zip`);
  return manifest;
}

export async function restoreImageBackupZip(
  file: Blob,
  options: { overwrite?: boolean } = { overwrite: true },
): Promise<{ restored: number; skipped: number }> {
  const zip = await JSZip.loadAsync(file);
  const manifestFile = zip.file("image-backup-manifest.json");
  if (!manifestFile) throw new Error("不是有效的图片专项备份包（缺少 image-backup-manifest.json）");
  const manifest = JSON.parse(await manifestFile.async("string")) as ImageBackupManifest;
  if (manifest?.format !== "ai-phone-image-backup" || !Array.isArray(manifest.items)) {
    throw new Error("图片专项备份包格式不受支持");
  }

  let restored = 0;
  let skipped = 0;
  const overwrite = options.overwrite !== false;

  const themeItems = manifest.items.filter((item) => item.store === "theme_assets");
  if (themeItems.length > 0) {
    const themeDb = await openIndexedDbAtLeast(THEME_DB_NAME, 2, (db) => {
      if (!db.objectStoreNames.contains(THEME_ASSET_STORE)) {
        db.createObjectStore(THEME_ASSET_STORE, { keyPath: "id" });
      }
    });
    for (const item of themeItems) {
      const zipEntry = zip.file(item.fileName);
      if (!zipEntry) { skipped += 1; continue; }
      const rawBlob = await zipEntry.async("blob");
      const typedBlob = new Blob([rawBlob], { type: item.mimeType || "image/png" });
      const dataUrl = await blobToDataUrl(typedBlob);
      const tx = themeDb.transaction(THEME_ASSET_STORE, "readwrite");
      const store = tx.objectStore(THEME_ASSET_STORE);
      if (!overwrite) {
        const existing = await runIdbRequest(store.get(item.id));
        if (existing) { skipped += 1; continue; }
      }
      await runIdbRequest(
        store.put({
          id: item.id,
          type: item.type || "chat_bg",
          mimeType: item.mimeType || "image/png",
          dataUrl,
          updatedAt: item.updatedAt || new Date().toISOString(),
        }),
      );
      restored += 1;
    }
    themeDb.close();
  }

  const cacheItems = manifest.items.filter((item) => item.store === "media_cache");
  if (cacheItems.length > 0) {
    const cacheDb = await openIndexedDbAtLeast(MEDIA_CACHE_DB_NAME, 2, (db) => {
      if (!db.objectStoreNames.contains(MEDIA_CACHE_STORE)) {
        db.createObjectStore(MEDIA_CACHE_STORE, { keyPath: "id" });
      }
    });
    for (const item of cacheItems) {
      const zipEntry = zip.file(item.fileName);
      if (!zipEntry) { skipped += 1; continue; }
      const rawBlob = await zipEntry.async("blob");
      const typedBlob = new Blob([rawBlob], { type: item.mimeType || "image/png" });
      const tx = cacheDb.transaction(MEDIA_CACHE_STORE, "readwrite");
      const store = tx.objectStore(MEDIA_CACHE_STORE);
      if (!overwrite) {
        const existing = await runIdbRequest(store.get(item.id));
        if (existing) { skipped += 1; continue; }
      }
      await runIdbRequest(
        store.put({
          id: item.id,
          blob: typedBlob,
          mimeType: item.mimeType || "image/png",
          mediaCategory: "image",
          createdAt: item.createdAt || Date.now(),
          retainedBy: item.retainedBy,
          sha256: item.sha256,
          byteLength: typedBlob.size,
        }),
      );
      restored += 1;
    }
    cacheDb.close();
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(IMAGE_BACKUP_RESTORED_EVENT, { detail: { restored, skipped } }));
    window.dispatchEvent(new CustomEvent("moments-updated"));
  }

  return { restored, skipped };
}
