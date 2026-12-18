import type { ToolResult } from "./tool-executor";
import { ICONS, type DesktopIconId, type IconId } from "./desktop-config";
import { getCssAssetRecord } from "./css-asset-storage";
import { loadMediaBlob } from "./media-cache-storage";
import { readThemeProfile, saveThemeAssetFromBlob, writeThemeProfile } from "./theme-storage";
import { readThemePresets, saveThemePreset } from "./theme-preset-storage";
import { loadDesktopFolders, loadDesktopIconLayout, loadDockLayout } from "./desktop-layout-storage";
import { loadWidgets } from "./widget-storage";
import { THEME_PACKAGE_INSTALLED_EVENT } from "./theme-package";
import { loadCustomSplashConfig, resetCustomSplashConfig, saveCustomSplashConfig } from "./splash-config";
import { requestSplashPreview } from "./mascot-events";

const CORE_THEME_COLOR_VARS: Array<[string, string]> = [
  ["--c-header-bg", "标题栏底色"],
  ["--c-page-body-bg", "页面内容区底色"],
  ["--c-card", "卡片底色"],
  ["--c-card-border", "卡片边框"],
  ["--c-panel", "操作面板底色"],
  ["--c-panel-border", "操作面板边框"],
  ["--c-text-title", "主要标题文字"],
  ["--c-text", "普通正文文字"],
  ["--c-icon-active", "强调图标/品牌色"],
  ["--c-icon", "普通图标色"],
  ["--c-input", "输入框底色"],
  ["--c-input-border", "输入框边框"],
  ["--c-bubble-self", "己方聊天气泡"],
  ["--c-bubble-other", "对方聊天气泡"],
  ["--c-success", "成功色"],
  ["--c-danger", "警示色"],
  ["--c-warning", "警告色"],
];

function resolveBuiltinIconId(raw: string): IconId | null {
  const key = raw.trim();
  if (!key) return null;
  if (key in ICONS) return key as IconId;
  const lower = key.toLowerCase();
  for (const [id, meta] of Object.entries(ICONS)) {
    if (id.toLowerCase() === lower || meta.label === key || meta.label.toLowerCase() === lower) {
      return id as IconId;
    }
  }
  return null;
}

function notifyThemeProfileUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("theme-css-updated"));
  }
}

function applyIconSkinToProfile(iconId: DesktopIconId, assetId: string) {
  const profile = readThemeProfile();
  const activeId = profile.activeIconSchemeId || "icon_scheme_default";
  const nextSchemes = profile.iconSchemes.map((scheme) =>
    scheme.id === activeId
      ? { ...scheme, iconSkins: { ...scheme.iconSkins, [iconId]: assetId }, updatedAt: new Date().toISOString() }
      : scheme
  );
  return writeThemeProfile({
    ...profile,
    iconSkins: { ...profile.iconSkins, [iconId]: assetId },
    iconSchemes: nextSchemes,
  });
}

export async function handleReadThemeOverview(): Promise<ToolResult> {
  const profile = readThemeProfile();
  const presets = readThemePresets();
  const splash = loadCustomSplashConfig();
  const colorLines = CORE_THEME_COLOR_VARS.map(([key, label]) => {
    const val = profile.cssOverrides[key];
    return `· ${key}（${label}）：${val || "默认"}`;
  });
  const iconCount = Object.values(profile.iconSkins).filter(Boolean).length;
  const lines = [
    `当前主题：${profile.name}`,
    `已设壁纸：${profile.wallpaperAssetId ? "是" : "否"} | 已设全局CSS：${profile.globalCustomCSS.trim() ? `${profile.globalCustomCSS.length} 字符` : "空"} | 已换图标数：${iconCount}`,
    `自定义开屏：${splash.enabled ? `已启用「${splash.name}」（${splash.htmlString.length} 字符）` : "默认流体气球"}`,
    `已保存桌面方案（${presets.length} 个）：${presets.length ? presets.map((p) => `「${p.name}」`).join("、") : "无"}`,
    "",
    "核心配色变量（cssOverrides）：",
    ...colorLines,
  ];
  return { name: "读取主题配置", success: true, data: lines.join("\n") };
}

export async function handleUpdateThemeColors(args: Record<string, unknown>): Promise<ToolResult> {
  const rawColors = args.colors;
  if (!rawColors || typeof rawColors !== "object" || Array.isArray(rawColors)) {
    return { name: "设置主题配色", success: false, error: "colors 必须是对象，键为 -- 开头的 CSS 变量名，如 { \"--c-page-body-bg\": \"#12131a\" }" };
  }
  const profile = readThemeProfile();
  const nextOverrides: Record<string, string> = args.replace === true ? {} : { ...profile.cssOverrides };
  const updatedKeys: string[] = [];
  for (const [k, v] of Object.entries(rawColors as Record<string, unknown>)) {
    const key = k.trim();
    if (!key.startsWith("--")) continue;
    const val = typeof v === "string" ? v.trim() : "";
    if (!val) {
      delete nextOverrides[key];
    } else {
      nextOverrides[key] = val;
    }
    updatedKeys.push(key);
  }
  if (updatedKeys.length === 0) {
    return { name: "设置主题配色", success: false, error: "没有识别到有效的 -- 变量名" };
  }
  writeThemeProfile({ ...profile, cssOverrides: nextOverrides });
  notifyThemeProfileUpdated();
  return { name: "设置主题配色", success: true, data: `已更新 ${updatedKeys.length} 个主题配色变量（${updatedKeys.slice(0, 8).join("、")}${updatedKeys.length > 8 ? " 等" : ""}），桌面与应用已实时生效。` };
}

export async function handleSaveDesktopPreset(args: Record<string, unknown>): Promise<ToolResult> {
  const name = typeof args.name === "string" ? args.name.trim() : "";
  if (!name) return { name: "保存桌面方案", success: false, error: "请提供方案名称 name" };
  const profile = readThemeProfile();
  const widgets = loadWidgets();
  const iconLayout = loadDesktopIconLayout(widgets);
  const saved = saveThemePreset(name, { themeProfile: profile, iconLayout, widgets });
  return { name: "保存桌面方案", success: true, data: `已将当前整机外观与桌面布局保存为方案「${saved.name}」（含主题配色、全局CSS、图标皮肤、壁纸、小组件与布局），随时可一键还原。` };
}

export async function handleApplyDesktopPreset(args: Record<string, unknown>): Promise<ToolResult> {
  const name = typeof args.name === "string" ? args.name.trim() : "";
  if (!name) return { name: "应用桌面方案", success: false, error: "请提供方案名称 name" };
  const presets = readThemePresets();
  const target = presets.find((p) => p.name.toLowerCase() === name.toLowerCase())
    || presets.find((p) => p.name.toLowerCase().includes(name.toLowerCase()));
  if (!target) {
    return { name: "应用桌面方案", success: false, error: `找不到方案「${name}」。已有方案：${presets.map((p) => `「${p.name}」`).join("、") || "无"}` };
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(THEME_PACKAGE_INSTALLED_EVENT, {
      detail: {
        themeProfile: target.themeProfile,
        iconLayout: target.iconLayout,
        widgets: target.widgets,
        dock: target.dock,
        folders: target.folders,
      },
    }));
  }
  return { name: "应用桌面方案", success: true, data: `已切换到桌面方案「${target.name}」，桌面与主题已实时刷新。` };
}

export async function handleSetThemeWallpaper(args: Record<string, unknown>): Promise<ToolResult> {
  const assetId = typeof args.assetId === "string" ? args.assetId.trim() : "";
  const profile = readThemeProfile();
  if (!assetId || args.clear === true) {
    writeThemeProfile({ ...profile, wallpaperAssetId: null });
    notifyThemeProfileUpdated();
    return { name: "设置桌面壁纸", success: true, data: "已清除桌面壁纸，恢复纯色背景。" };
  }
  const record = getCssAssetRecord(assetId);
  if (!record) return { name: "设置桌面壁纸", success: false, error: `找不到素材：${assetId}` };
  const media = await loadMediaBlob(record.mediaRef);
  if (!media?.blob) return { name: "设置桌面壁纸", success: false, error: `素材文件已失效：${assetId}` };
  const themeAssetId = await saveThemeAssetFromBlob(media.blob, "wallpaper");
  const opacity = typeof args.opacity === "number" ? Math.max(0.1, Math.min(1, args.opacity)) : profile.wallpaperOpacity;
  const blur = typeof args.blur === "number" ? Math.max(0, Math.min(40, args.blur)) : profile.wallpaperBlur;
  writeThemeProfile({
    ...profile,
    wallpaperAssetId: themeAssetId,
    wallpaperOpacity: opacity,
    wallpaperBlur: blur,
  });
  notifyThemeProfileUpdated();
  return { name: "设置桌面壁纸", success: true, data: `已将桌面壁纸设置为「${record.label}」（不透明度 ${opacity}，模糊 ${blur}px），桌面已实时生效。` };
}

export async function handleSetDesktopIconSkin(args: Record<string, unknown>): Promise<ToolResult> {
  const targetRaw = typeof args.app === "string" ? args.app : "";
  const assetId = typeof args.assetId === "string" ? args.assetId.trim() : "";
  const iconId = resolveBuiltinIconId(targetRaw);
  if (!iconId) {
    const sample = Object.values(ICONS).slice(0, 12).map((i) => `${i.label}(${i.id})`).join("、");
    return { name: "设置桌面图标", success: false, error: `找不到内置应用「${targetRaw}」。例如：${sample}` };
  }
  if (!assetId) return { name: "设置桌面图标", success: false, error: "缺少素材 assetId（请先用图像处理套件导入/生成/去底拿到 assetId）" };
  const record = getCssAssetRecord(assetId);
  if (!record) return { name: "设置桌面图标", success: false, error: `找不到素材：${assetId}` };
  const media = await loadMediaBlob(record.mediaRef);
  if (!media?.blob) return { name: "设置桌面图标", success: false, error: `素材文件已失效：${assetId}` };
  const themeAssetId = await saveThemeAssetFromBlob(media.blob, "icon_skin");
  applyIconSkinToProfile(iconId, themeAssetId);
  notifyThemeProfileUpdated();
  return { name: "设置桌面图标", success: true, data: `已把「${ICONS[iconId].label}」(${iconId}) 的桌面图标更换为素材「${record.label}」，桌面已实时生效。` };
}

async function sliceGridImageToBlobs(blob: Blob, rows: number, cols: number, trimMarginRatio: number): Promise<Blob[]> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("切图只能在浏览器环境中执行");
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("图片解码失败"));
      el.src = url;
    });
    const cellW = img.naturalWidth / cols;
    const cellH = img.naturalHeight / rows;
    const outSize = 256;
    const results: Blob[] = [];
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const padX = cellW * trimMarginRatio;
        const padY = cellH * trimMarginRatio;
        const sx = Math.max(0, c * cellW + padX);
        const sy = Math.max(0, r * cellH + padY);
        const sw = Math.max(1, cellW - padX * 2);
        const sh = Math.max(1, cellH - padY * 2);
        const canvas = document.createElement("canvas");
        canvas.width = outSize;
        canvas.height = outSize;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("无法创建切图画布");
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outSize, outSize);
        const cellBlob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("切片导出失败"))), "image/png");
        });
        results.push(cellBlob);
      }
    }
    return results;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function handleSliceGridIcons(args: Record<string, unknown>): Promise<ToolResult> {
  const assetId = typeof args.assetId === "string" ? args.assetId.trim() : "";
  const rows = Math.max(1, Math.min(6, Math.round(Number(args.rows) || 3)));
  const cols = Math.max(1, Math.min(6, Math.round(Number(args.cols) || 3)));
  const rawApps = Array.isArray(args.apps) ? args.apps.filter((x): x is string => typeof x === "string") : [];
  if (!assetId) return { name: "切图批量换图标", success: false, error: "缺少素材 assetId" };
  if (rawApps.length === 0) return { name: "切图批量换图标", success: false, error: "apps 不能为空，请按从左到右、从上到下的顺序传入应用名或 id 数组" };

  const record = getCssAssetRecord(assetId);
  if (!record) return { name: "切图批量换图标", success: false, error: `找不到素材：${assetId}` };
  const media = await loadMediaBlob(record.mediaRef);
  if (!media?.blob) return { name: "切图批量换图标", success: false, error: `素材文件已失效：${assetId}` };

  const marginRatio = Math.max(0, Math.min(0.2, Number(args.marginRatio) || 0.04));
  const blobs = await sliceGridImageToBlobs(media.blob, rows, cols, marginRatio);
  const profile = readThemeProfile();
  const activeId = profile.activeIconSchemeId || "icon_scheme_default";
  const nextIconSkins = { ...profile.iconSkins };
  const applied: string[] = [];
  const skipped: string[] = [];

  const limit = Math.min(blobs.length, rawApps.length);
  for (let i = 0; i < limit; i += 1) {
    const target = resolveBuiltinIconId(rawApps[i]);
    if (!target) {
      skipped.push(rawApps[i]);
      continue;
    }
    const themeAssetId = await saveThemeAssetFromBlob(blobs[i], "icon_skin");
    nextIconSkins[target] = themeAssetId;
    applied.push(`${ICONS[target].label}(${target})`);
  }
  if (applied.length === 0) {
    return { name: "切图批量换图标", success: false, error: `没有匹配到任何内置应用（跳过：${skipped.join("、")}）` };
  }
  const nextSchemes = profile.iconSchemes.map((scheme) =>
    scheme.id === activeId
      ? { ...scheme, iconSkins: { ...scheme.iconSkins, ...nextIconSkins }, updatedAt: new Date().toISOString() }
      : scheme
  );
  writeThemeProfile({ ...profile, iconSkins: nextIconSkins, iconSchemes: nextSchemes });
  notifyThemeProfileUpdated();
  return {
    name: "切图批量换图标",
    success: true,
    data: `已将「${record.label}」按 ${rows}×${cols} 切图并更换 ${applied.length} 个桌面图标：${applied.join("、")}${skipped.length ? `（未识别跳过：${skipped.join("、")}）` : ""}。桌面已实时生效。`,
  };
}

export async function handleSetCustomSplash(args: Record<string, unknown>): Promise<ToolResult> {
  const htmlString = typeof args.htmlString === "string" ? args.htmlString.trim() : "";
  const name = typeof args.name === "string" ? args.name.trim() : "自定义开屏";
  if (!htmlString) return { name: "设置自定义开屏", success: false, error: "htmlString 不能为空" };
  if (htmlString.length > 60_000) return { name: "设置自定义开屏", success: false, error: "开屏 HTML 过长（上限 60000 字符）" };
  const saved = saveCustomSplashConfig({ name, htmlString, enabled: true });
  const previewed = args.autoPreview !== false ? requestSplashPreview({ name: saved.name, htmlString: saved.htmlString }) : false;
  return {
    name: "设置自定义开屏",
    success: true,
    data: `已保存并启用自定义开屏「${saved.name}」（${saved.htmlString.length} 字符）${previewed ? "，已自动弹出真机比例预览" : ""}。下次刷新进入小手机即可看到新开屏。`,
  };
}

export async function handlePreviewCustomSplash(): Promise<ToolResult> {
  const current = loadCustomSplashConfig();
  if (!current.enabled || !current.htmlString.trim()) {
    return { name: "预览自定义开屏", success: false, error: "当前使用的是默认流体气球开屏，还没有自定义开屏 HTML" };
  }
  const handled = requestSplashPreview({ name: current.name, htmlString: current.htmlString });
  if (!handled) return { name: "预览自定义开屏", success: false, error: "预览弹窗未挂载" };
  return { name: "预览自定义开屏", success: true, data: `已弹出自定义开屏「${current.name}」的真机比例预览。` };
}

export async function handleResetCustomSplash(): Promise<ToolResult> {
  resetCustomSplashConfig();
  return { name: "恢复默认开屏", success: true, data: "已恢复默认的流体气球开屏动画。" };
}
