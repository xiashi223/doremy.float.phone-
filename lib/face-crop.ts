export type FaceCropRect = {
  x: number;
  y: number;
  /** 归一化宽度 (0.15 - 1) */
  width: number;
  /** 归一化高度 (0.15 - 1) */
  height: number;
  /** 兼容旧版正方形选区字段 */
  size?: number;
};

export type LegacyOrRectFaceCrop = {
  x: number;
  y: number;
  size?: number;
  width?: number;
  height?: number;
};

export const DEFAULT_FACE_CROP: FaceCropRect = {
  x: 0.24,
  y: 0.1,
  width: 0.52,
  height: 0.52,
  size: 0.52,
};

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

export function normalizeFaceCrop(crop?: LegacyOrRectFaceCrop | null): FaceCropRect {
  if (!crop) return { ...DEFAULT_FACE_CROP };
  const baseSize = typeof crop.size === "number" && Number.isFinite(crop.size) ? crop.size : DEFAULT_FACE_CROP.width;
  const width = clamp(typeof crop.width === "number" ? crop.width : baseSize, 0.15, 1);
  const height = clamp(typeof crop.height === "number" ? crop.height : baseSize, 0.15, 1);
  const x = clamp(crop.x, 0, Math.max(0, 1 - width));
  const y = clamp(crop.y, 0, Math.max(0, 1 - height));
  return {
    x,
    y,
    width,
    height,
    size: Math.round(((width + height) / 2) * 100) / 100,
  };
}

export function resolvePixelFaceCrop(
  imageWidth: number,
  imageHeight: number,
  crop?: LegacyOrRectFaceCrop | null,
): { sx: number; sy: number; sw: number; sh: number } {
  const safeW = Math.max(1, imageWidth);
  const safeH = Math.max(1, imageHeight);
  if (!crop) {
    return { sx: 0, sy: 0, sw: safeW, sh: safeH };
  }
  const normalized = normalizeFaceCrop(crop);
  const sw = Math.max(1, Math.min(safeW, Math.round(normalized.width * safeW)));
  const sh = Math.max(1, Math.min(safeH, Math.round(normalized.height * safeH)));
  const sx = Math.max(0, Math.min(safeW - sw, Math.round(normalized.x * safeW)));
  const sy = Math.max(0, Math.min(safeH - sh, Math.round(normalized.y * safeH)));
  return { sx, sy, sw, sh };
}
