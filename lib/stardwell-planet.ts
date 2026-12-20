export type PlanetArchetype =
  | "terran"
  | "ocean"
  | "gas"
  | "ice"
  | "volcanic"
  | "desert"
  | "moss"
  | "sakura"
  | "core";

export type PlanetRenderLayer = "full" | "back" | "body" | "front" | "moons";

export type PlanetRenderOptions = {
  weather?: "clear" | "cloudy" | "fog" | "rain" | "snow" | "storm";
  festivalTint?: [number, number, number] | null;
  paletteSeed?: number;
  layer?: PlanetRenderLayer;
  /** 画布留白比例（<=1）。球体与星环按 size * contentScale 计算，扩画布时可保持球体像素大小不变。 */
  contentScale?: number;
};

export type PlanetMoonSprite = {
  dataUrl: string;
  spritePx: number;
  orbitRatio: number;
  verticalRatio: number;
  periodSec: number;
  phaseRatio: number;
  axialTilt: number;
};

export type PlanetPalette = {
  deep: [number, number, number];
  base: [number, number, number];
  mid: [number, number, number];
  high: [number, number, number];
  accent: [number, number, number];
  rim: [number, number, number];
  ring: [number, number, number];
  css: {
    deep: string;
    base: string;
    mid: string;
    high: string;
    accent: string;
  };
};

export type PlanetGenome = {
  seed: number;
  archetype: PlanetArchetype;
  archetypeLabel: string;
  palette: PlanetPalette;
  hasRing: boolean;
  ringTilt: number;
  ringWidth: number;
  moonCount: number;
  craterCount: number;
  hasAurora: boolean;
  bandCount: number;
  axialTilt: number;
  lightX: number;
  lightY: number;
  cloudDensity: number;
  phaseOffset: number;
  iridescent: boolean;
  edgeMotif: "none" | "sprout" | "crystal" | "spire" | "ears" | "bloom";
  moonHasRing: boolean;
  hasComet: boolean;
};

const ARCHETYPE_LIST: readonly { id: PlanetArchetype; label: string }[] = [
  { id: "terran", label: "苍屿星" },
  { id: "ocean", label: "曜海星" },
  { id: "gas", label: "彩带巨星" },
  { id: "ice", label: "霜晶星" },
  { id: "volcanic", label: "炽烬星" },
  { id: "desert", label: "金砂星" },
  { id: "moss", label: "翠苔星" },
  { id: "sakura", label: "绯樱星" },
  { id: "core", label: "曦核星" },
];

type CuratedPalette = {
  deep: [number, number, number];
  base: [number, number, number];
  mid: [number, number, number];
  high: [number, number, number];
  accent: [number, number, number];
  rim: [number, number, number];
  ring: [number, number, number];
};

const CURATED_PALETTES: ReadonlyArray<CuratedPalette> = [
  // 1. 晴海奶杏（柔和蓝 + 暖杏）
  { deep: [34, 52, 86], base: [74, 122, 178], mid: [128, 178, 220], high: [246, 232, 208], accent: [228, 166, 126], rim: [176, 216, 242], ring: [236, 206, 178] },
  // 2. 鼠尾草薄荷（低饱和雾绿）
  { deep: [36, 62, 58], base: [72, 128, 114], mid: [134, 192, 170], high: [234, 244, 232], accent: [174, 214, 188], rim: [184, 226, 212], ring: [212, 230, 216] },
  // 3. 烟粉奶油（豆沙粉 + 香槟黄）
  { deep: [78, 46, 68], base: [168, 102, 134], mid: [220, 158, 184], high: [250, 238, 214], accent: [238, 202, 146], rim: [242, 198, 218], ring: [240, 218, 206] },
  // 4. 雾蓝樱云（粉蓝柔和条纹）
  { deep: [44, 52, 88], base: [92, 124, 176], mid: [152, 190, 226], high: [240, 242, 248], accent: [224, 158, 188], rim: [182, 216, 244], ring: [222, 188, 214] },
  // 5. 霜蓝冰晶（冷冽雾蓝）
  { deep: [36, 46, 74], base: [76, 98, 142], mid: [138, 168, 206], high: [232, 238, 248], accent: [148, 212, 226], rim: [194, 228, 242], ring: [186, 210, 232] },
  // 6. 焦糖可可（暖棕 + 燕麦奶）
  { deep: [62, 46, 38], base: [128, 96, 76], mid: [182, 148, 118], high: [246, 232, 206], accent: [226, 192, 132], rim: [236, 208, 168], ring: [230, 206, 174] },
  // 7. 陶土暮色（低饱和珊瑚 + 杏光）
  { deep: [62, 38, 42], base: [148, 84, 82], mid: [208, 134, 118], high: [248, 226, 212], accent: [228, 168, 124], rim: [238, 192, 172], ring: [236, 202, 188] },
  // 8. 薰衣草月（灰紫 + 冰青）
  { deep: [46, 40, 78], base: [102, 88, 152], mid: [158, 142, 204], high: [236, 230, 248], accent: [154, 210, 212], rim: [192, 198, 240], ring: [204, 192, 232] },
  // 9. 抹茶燕麦（茶绿 + 淡黄）
  { deep: [48, 60, 44], base: [104, 128, 88], mid: [162, 186, 136], high: [240, 242, 218], accent: [216, 210, 146], rim: [204, 220, 178], ring: [222, 226, 192] },
  // 10. 浅潮瓷蓝（青瓷 + 银白）
  { deep: [30, 56, 72], base: [64, 122, 146], mid: [122, 182, 200], high: [232, 244, 246], accent: [168, 218, 212], rim: [176, 224, 232], ring: [198, 226, 228] },
  // 11. 蜜桃乌龙（暖橘粉 + 淡金）
  { deep: [78, 48, 46], base: [174, 112, 98], mid: [224, 166, 142], high: [250, 234, 216], accent: [236, 194, 148], rim: [244, 206, 182], ring: [238, 214, 194] },
  // 12. 暮灰靛青（午夜蓝 + 柔月银）
  { deep: [28, 36, 56], base: [62, 80, 118], mid: [118, 138, 178], high: [226, 232, 244], accent: [166, 188, 218], rim: [184, 202, 232], ring: [194, 206, 226] },
  // 13. 琥珀松烟（古铜金 + 灰绿）
  { deep: [52, 48, 38], base: [118, 108, 76], mid: [176, 160, 116], high: [244, 234, 202], accent: [218, 192, 128], rim: [224, 214, 176], ring: [228, 216, 182] },
  // 14. 藕荷薄雾（灰粉紫 + 淡天青）
  { deep: [58, 48, 68], base: [128, 108, 142], mid: [184, 164, 196], high: [242, 236, 244], accent: [168, 204, 218], rim: [208, 196, 226], ring: [216, 204, 224] },
  // 15. 海盐奶蓝（清爽浅天蓝 + 奶白）
  { deep: [42, 62, 82], base: [92, 140, 176], mid: [154, 198, 226], high: [244, 246, 248], accent: [202, 226, 238], rim: [204, 228, 244], ring: [220, 234, 244] },
  // 16. 玫瑰木（复古酒粉 + 暖米）
  { deep: [68, 40, 48], base: [144, 86, 98], mid: [198, 138, 146], high: [246, 230, 222], accent: [222, 176, 152], rim: [232, 192, 196], ring: [230, 202, 200] },
];

const BAYER4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const lig = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  const hex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const v00 = hash2D(ix, iy, seed);
  const v10 = hash2D(ix + 1, iy, seed);
  const v01 = hash2D(ix, iy + 1, seed);
  const v11 = hash2D(ix + 1, iy + 1, seed);
  const nx0 = v00 + (v10 - v00) * sx;
  const nx1 = v01 + (v11 - v01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function fbm(x: number, y: number, seed: number, octaves = 3): number {
  let total = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    total += valueNoise2D(x * freq, y * freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return total / norm;
}

export function describePlanetGenome(seed: number, options?: Pick<PlanetRenderOptions, "paletteSeed">): PlanetGenome {
  const rand = mulberry32(seed);
  const arch = ARCHETYPE_LIST[Math.floor(rand() * ARCHETYPE_LIST.length)] ?? ARCHETYPE_LIST[0];

  const palRand = options?.paletteSeed !== undefined ? mulberry32(options.paletteSeed >>> 0) : rand;
  const useCurated = palRand() < 0.85;
  let deep: [number, number, number];
  let base: [number, number, number];
  let mid: [number, number, number];
  let high: [number, number, number];
  let accent: [number, number, number];
  let rim: [number, number, number];
  let ring: [number, number, number];

  if (useCurated) {
    const picked = CURATED_PALETTES[Math.floor(palRand() * CURATED_PALETTES.length)] ?? CURATED_PALETTES[0];
    const tintJit = () => Math.round((palRand() - 0.5) * 18);
    const j = (rgb: [number, number, number]): [number, number, number] => [
      Math.max(0, Math.min(255, rgb[0] + tintJit())),
      Math.max(0, Math.min(255, rgb[1] + tintJit())),
      Math.max(0, Math.min(255, rgb[2] + tintJit())),
    ];
    deep = j(picked.deep);
    base = j(picked.base);
    mid = j(picked.mid);
    high = j(picked.high);
    accent = j(picked.accent);
    rim = j(picked.rim);
    ring = j(picked.ring);
  } else {
    const baseHue = palRand() * 360;
    const accentShift = (palRand() > 0.5 ? 1 : -1) * (28 + palRand() * 36);
    const ringShift = (palRand() > 0.5 ? 1 : -1) * (18 + palRand() * 32);
    const sat = arch.id === "ice" ? 0.28 + palRand() * 0.18 : 0.34 + palRand() * 0.22;
    const baseLight = arch.id === "volcanic" ? 0.38 + palRand() * 0.1
      : arch.id === "ice" ? 0.62 + palRand() * 0.12
      : 0.48 + palRand() * 0.12;
    deep = hslToRgb(baseHue - 14, Math.min(0.58, sat + 0.08), Math.max(0.16, baseLight - 0.24));
    base = hslToRgb(baseHue, sat, baseLight - 0.04);
    mid = hslToRgb(baseHue + 12, Math.min(0.6, sat + 0.04), Math.min(0.78, baseLight + 0.1));
    high = hslToRgb(baseHue + 24, Math.min(0.52, Math.max(0.2, sat - 0.08)), Math.min(0.92, baseLight + 0.26));
    accent = hslToRgb(baseHue + accentShift, Math.min(0.62, sat + 0.08), 0.68);
    rim = hslToRgb(baseHue + 18, 0.56, 0.82);
    ring = hslToRgb(baseHue + ringShift, 0.42, 0.78);
  }

  const lightAngle = -0.85 + (rand() - 0.5) * 0.9;
  const hasRing = arch.id === "gas" ? rand() < 0.78 : rand() < 0.52;
  const iridescent = arch.id === "sakura" ? rand() < 0.68 : rand() < 0.28;
  const motifPool: PlanetGenome["edgeMotif"][] = ["none", "none", "sprout", "crystal", "spire", "ears", "bloom"];
  const edgeMotif = arch.id === "gas" ? "none" : (motifPool[Math.floor(rand() * motifPool.length)] ?? "none");
  const moonHasRing = rand() < 0.36;
  const hasComet = rand() < 0.34;

  return {
    seed,
    archetype: arch.id,
    archetypeLabel: arch.label,
    palette: {
      deep,
      base,
      mid,
      high,
      accent,
      rim,
      ring,
      css: {
        deep: rgbToHex(deep),
        base: rgbToHex(base),
        mid: rgbToHex(mid),
        high: rgbToHex(high),
        accent: rgbToHex(accent),
      },
    },
    hasRing,
    ringTilt: 0.24 + rand() * 0.18,
    ringWidth: 0.32 + rand() * 0.24,
    moonCount: rand() < 0.35 ? 2 : rand() < 0.72 ? 1 : 0,
    craterCount: arch.id === "gas" ? 0 : 2 + Math.floor(rand() * 5),
    hasAurora: rand() < 0.52,
    bandCount: 4 + Math.floor(rand() * 5),
    axialTilt: (rand() - 0.5) * 0.45,
    lightX: Math.cos(lightAngle),
    lightY: Math.sin(lightAngle),
    cloudDensity: 0.2 + rand() * 0.55,
    phaseOffset: rand() * 100,
    iridescent,
    edgeMotif,
    moonHasRing,
    hasComet,
  };
}

function blendRgb(
  dst: [number, number, number],
  src: [number, number, number],
  alpha: number,
): [number, number, number] {
  const a = Math.max(0, Math.min(1, alpha));
  return [
    Math.round(dst[0] * (1 - a) + src[0] * a),
    Math.round(dst[1] * (1 - a) + src[1] * a),
    Math.round(dst[2] * (1 - a) + src[2] * a),
  ];
}

function setPixel(
  data: Uint8ClampedArray,
  size: number,
  x: number,
  y: number,
  rgb: [number, number, number],
  alpha = 255,
): void {
  if (x < 0 || y < 0 || x >= size || y >= size) return;
  const idx = (y * size + x) * 4;
  if (alpha >= 255) {
    data[idx] = rgb[0];
    data[idx + 1] = rgb[1];
    data[idx + 2] = rgb[2];
    data[idx + 3] = 255;
    return;
  }
  const existingA = data[idx + 3] / 255;
  const srcA = alpha / 255;
  const outA = srcA + existingA * (1 - srcA);
  if (outA <= 0) return;
  data[idx] = Math.round((rgb[0] * srcA + data[idx] * existingA * (1 - srcA)) / outA);
  data[idx + 1] = Math.round((rgb[1] * srcA + data[idx + 1] * existingA * (1 - srcA)) / outA);
  data[idx + 2] = Math.round((rgb[2] * srcA + data[idx + 2] * existingA * (1 - srcA)) / outA);
  data[idx + 3] = Math.round(outA * 255);
}

const PLANET_CACHE = new Map<string, string>();
const MAX_CACHE_ENTRIES = 160;

/**
 * 围绕角色自定像素物品绘制一层轻盈的绕云/星环/星尘环境层（不含星球主体）。
 */
export function renderAmbientOverlayDataUrl(
  seed: number,
  stage: number,
  size = 96,
  options?: {
    paletteSeed?: number;
    layer: "back" | "front" | "moons";
    wrapClouds?: boolean;
    wrapRing?: boolean;
    wrapMoons?: boolean;
    weather?: PlanetRenderOptions["weather"];
    festivalTint?: [number, number, number] | null;
    contentScale?: number;
  },
): string {
  if (typeof document === "undefined") return "";
  const safeStage = Math.max(0, Math.min(5, Math.floor(stage)));
  const safeSize = Math.max(32, Math.min(160, Math.floor(size)));
  const contentScale = options?.contentScale !== undefined
    ? Math.max(0.5, Math.min(1, options.contentScale))
    : 1;
  const refSize = safeSize * contentScale;
  const layer = options?.layer ?? "front";
  const wrapClouds = options?.wrapClouds !== false;
  const wrapRing = options?.wrapRing === true;
  const wrapMoons = options?.wrapMoons === true;
  const palKey = options?.paletteSeed !== undefined ? String(options.paletteSeed >>> 0) : "";
  const wKey = options?.weather ?? "clear";
  const fKey = options?.festivalTint ? options.festivalTint.join(",") : "";
  const cKey = contentScale === 1 ? "" : contentScale.toFixed(3);
  const key = `ov|${seed >>> 0}|${safeStage}|${safeSize}|${cKey}|${palKey}|${wKey}|${fKey}|${layer}|${wrapClouds ? 1 : 0}${wrapRing ? 1 : 0}${wrapMoons ? 1 : 0}`;
  const cached = PLANET_CACHE.get(key);
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = safeSize;
  canvas.height = safeSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(safeSize, safeSize);
  const data = img.data;

  const genome = describePlanetGenome(seed >>> 0, { paletteSeed: options?.paletteSeed });
  const rand = mulberry32((seed ^ 0x51f15e) >>> 0);
  const cx = safeSize / 2 - 0.5;
  const cy = safeSize / 2 - 0.5;
  const radius = refSize * 0.34;
  const cosTilt = Math.cos(genome.axialTilt);
  const sinTilt = Math.sin(genome.axialTilt);
  const festTint = options?.festivalTint ?? null;

  if (layer === "back") {
    const dustCount = Math.max(12, Math.floor(refSize * 0.28));
    for (let i = 0; i < dustCount; i += 1) {
      const a = rand() * Math.PI * 2;
      const dist = radius * (1.02 + rand() * 0.42);
      const sx = Math.round(cx + Math.cos(a) * dist);
      const sy = Math.round(cy + Math.sin(a) * dist);
      const col = festTint && i % 2 === 0 ? festTint : (i % 3 === 0 ? genome.palette.accent : genome.palette.high);
      setPixel(data, safeSize, sx, sy, col, 185);
    }
    if (wrapRing) {
      const ringInner = radius * 1.18;
      const ringOuter = radius * 1.48;
      for (let y = 0; y < safeSize; y += 1) {
        for (let x = 0; x < safeSize; x += 1) {
          const dx = x - cx;
          const dy = y - cy;
          const rx = dx * cosTilt + dy * sinTilt;
          const ry = -dx * sinTilt + dy * cosTilt;
          if (ry >= 0) continue;
          const ey = ry / genome.ringTilt;
          const dist = Math.sqrt(rx * rx + ey * ey);
          if (dist < ringInner || dist > ringOuter) continue;
          const bayer = BAYER4[(y & 3) * 4 + (x & 3)] / 16;
          if (bayer > 0.35) setPixel(data, safeSize, x, y, genome.palette.ring, 145);
        }
      }
    }
  }

  if (layer === "front") {
    if (wrapRing) {
      const ringInner = radius * 1.18;
      const ringOuter = radius * 1.48;
      for (let y = 0; y < safeSize; y += 1) {
        for (let x = 0; x < safeSize; x += 1) {
          const dx = x - cx;
          const dy = y - cy;
          const rx = dx * cosTilt + dy * sinTilt;
          const ry = -dx * sinTilt + dy * cosTilt;
          if (ry < 0) continue;
          const ey = ry / genome.ringTilt;
          const dist = Math.sqrt(rx * rx + ey * ey);
          if (dist < ringInner || dist > ringOuter) continue;
          const t = (dist - ringInner) / Math.max(1, ringOuter - ringInner);
          const col = t > 0.4 && t < 0.65 ? genome.palette.high : genome.palette.ring;
          setPixel(data, safeSize, x, y, col, 205);
        }
      }
    }
    if (wrapClouds) {
      const cloudCol: [number, number, number] = wKey === "storm" || wKey === "rain"
        ? [206, 218, 232]
        : wKey === "fog"
        ? [226, 232, 238]
        : [246, 248, 246];
      const cloudShade = blendRgb(cloudCol, genome.palette.deep, 0.2);
      const clusters = [
        { a: 0.42, dist: radius * 1.06, r: radius * 0.22 },
        { a: 2.58, dist: radius * 1.02, r: radius * 0.2 },
        { a: -0.62, dist: radius * 1.08, r: radius * 0.16 },
        { a: -2.28, dist: radius * 1.04, r: radius * 0.15 },
      ];
      for (let ci = 0; ci < clusters.length; ci += 1) {
        const cl = clusters[ci];
        const bx = cx + Math.cos(cl.a) * cl.dist;
        const by = cy + Math.sin(cl.a) * cl.dist * 0.85;
        for (let bi = -1; bi <= 1; bi += 1) {
          const px0 = bx + bi * cl.r * 0.72;
          const py0 = by + (bi === 0 ? -cl.r * 0.28 : 0);
          const br = bi === 0 ? cl.r : cl.r * 0.76;
          for (let dy = -Math.ceil(br); dy <= Math.ceil(br); dy += 1) {
            for (let dx = -Math.ceil(br); dx <= Math.ceil(br); dx += 1) {
              if (dx * dx + dy * dy <= br * br) {
                setPixel(data, safeSize, Math.round(px0 + dx), Math.round(py0 + dy), dy > br * 0.25 ? cloudShade : cloudCol, 235);
              }
            }
          }
        }
      }
    }
  }

  if (layer === "moons" && wrapMoons) {
    const angle = 2.48 + genome.axialTilt;
    const mx = Math.round(cx + Math.cos(angle) * radius * 1.24);
    const my = Math.round(cy + Math.sin(angle) * radius * 0.88);
    const mr = refSize >= 80 ? 5.5 : 3.5;
    for (let dy = -Math.ceil(mr); dy <= Math.ceil(mr); dy += 1) {
      for (let dx = -Math.ceil(mr); dx <= Math.ceil(mr); dx += 1) {
        if (dx * dx + dy * dy <= mr * mr + 0.35) {
          const col = dx - dy < 0 ? genome.palette.high : blendRgb(genome.palette.deep, genome.palette.mid, 0.4);
          setPixel(data, safeSize, mx + dx, my + dy, col, 245);
        }
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  const url = canvas.toDataURL("image/png");
  if (PLANET_CACHE.size >= MAX_CACHE_ENTRIES) {
    const firstKey = PLANET_CACHE.keys().next().value;
    if (firstKey) PLANET_CACHE.delete(firstKey);
  }
  PLANET_CACHE.set(key, url);
  return url;
}

export function renderPixelPlanetDataUrl(
  seed: number,
  stage: number,
  size = 64,
  options?: PlanetRenderOptions,
): string {
  if (typeof document === "undefined") return "";
  const safeStage = Math.max(0, Math.min(5, Math.floor(stage)));
  const safeSize = Math.max(16, Math.min(160, Math.floor(size)));
  const contentScale = options?.contentScale !== undefined
    ? Math.max(0.5, Math.min(1, options.contentScale))
    : 1;
  const refSize = safeSize * contentScale;
  const weatherKey = options?.weather ?? "clear";
  const festKey = options?.festivalTint ? options.festivalTint.join(",") : "";
  const palKey = options?.paletteSeed !== undefined ? String(options.paletteSeed >>> 0) : "";
  const cKey = contentScale === 1 ? "" : contentScale.toFixed(3);
  const layer: PlanetRenderLayer = options?.layer ?? "full";
  const drawBack = layer === "full" || layer === "back";
  const drawBody = layer === "full" || layer === "body";
  const drawFront = layer === "full" || layer === "front";
  const drawMoons = layer === "full" || layer === "moons";
  const key = `${seed >>> 0}|${safeStage}|${safeSize}|${cKey}|${weatherKey}|${festKey}|${palKey}|${layer}`;
  const cached = PLANET_CACHE.get(key);
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = safeSize;
  canvas.height = safeSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(safeSize, safeSize);
  const data = img.data;

  const genome = describePlanetGenome(seed >>> 0, { paletteSeed: options?.paletteSeed });
  const rand = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const cx = safeSize / 2 - 0.5;
  const cy = safeSize / 2 - 0.5;

  const radiusScale = [0.21, 0.28, 0.31, 0.33, 0.34, 0.33][safeStage] ?? 0.32;
  const radius = Math.max(4, refSize * radiusScale);

  const cosTilt = Math.cos(genome.axialTilt);
  const sinTilt = Math.sin(genome.axialTilt);

  const lx = genome.lightX * 0.72;
  const ly = genome.lightY * 0.72;
  const lz = Math.sqrt(Math.max(0.08, 1 - lx * lx - ly * ly));

  const craters: Array<{ x: number; y: number; r: number }> = [];
  if (safeStage >= 2) {
    for (let i = 0; i < genome.craterCount; i += 1) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * 0.68;
      craters.push({
        x: Math.cos(a) * d,
        y: Math.sin(a) * d,
        r: 0.1 + rand() * 0.14,
      });
    }
  }

  const showRing = (genome.hasRing && safeStage >= 4) || (safeStage === 5);
  const ringInner = radius * 1.24;
  const ringOuter = radius * (1.24 + genome.ringWidth + (safeStage === 5 ? 0.14 : 0.04));

  const drawRingHalf = (front: boolean) => {
    if (!showRing) return;
    for (let y = 0; y < safeSize; y += 1) {
      for (let x = 0; x < safeSize; x += 1) {
        const dx = x - cx;
        const dy = y - cy;
        const rx = dx * cosTilt + dy * sinTilt;
        const ry = -dx * sinTilt + dy * cosTilt;
        if (front ? ry < 0 : ry >= 0) continue;
        const ey = ry / genome.ringTilt;
        const dist = Math.sqrt(rx * rx + ey * ey);
        if (dist < ringInner || dist > ringOuter) continue;
        const t = (dist - ringInner) / Math.max(1, ringOuter - ringInner);
        const gap = Math.sin(t * Math.PI * (3 + (seed % 3)));
        if (gap < -0.58) continue;
        const stripe = t > 0.35 && t < 0.62 ? genome.palette.high : t < 0.22 ? genome.palette.accent : genome.palette.ring;
        const shade = front ? (rx * lx + ry * ly > 0 ? 1 : 0.72) : 0.56;
        const c: [number, number, number] = [
          Math.round(stripe[0] * shade),
          Math.round(stripe[1] * shade),
          Math.round(stripe[2] * shade),
        ];
        const bayer = BAYER4[(y & 3) * 4 + (x & 3)] / 16;
        const alpha = (front ? 0.86 : 0.55) * (gap < -0.25 ? 0.6 : 1);
        if (alpha + bayer * 0.15 > 0.48) {
          setPixel(data, safeSize, x, y, c, front ? 235 : 175);
        }
      }
    }
  };

  const festTint = options?.festivalTint ?? null;
  const dustCount = safeStage === 0 ? Math.max(22, Math.floor(refSize * 0.7))
    : safeStage === 1 ? Math.max(14, Math.floor(refSize * 0.38))
    : safeStage >= 4 ? Math.max(18, Math.floor(refSize * 0.48))
    : Math.max(8, Math.floor(refSize * 0.24));
  for (let i = 0; i < dustCount; i += 1) {
    const a = rand() * Math.PI * 2;
    const minD = safeStage === 0 ? radius * 0.8 : radius * 1.18;
    const maxD = Math.min(safeSize * 0.485, Math.max(refSize * 0.52, ringOuter * 1.04));
    const dist = minD + rand() * Math.max(1, maxD - minD);
    const sx = Math.round(cx + Math.cos(a) * dist);
    const sy = Math.round(cy + Math.sin(a) * dist);
    const col = festTint && i % 2 === 0
      ? festTint
      : i % 3 === 0
      ? genome.palette.accent
      : i % 5 === 0
      ? genome.palette.rim
      : genome.palette.high;
    const alpha = safeStage === 0 ? 225 : festTint ? 235 : (safeStage >= 4 ? 190 : 145);
    if (drawBack) setPixel(data, safeSize, sx, sy, col, alpha);
    if (refSize >= 72 && rand() > 0.74 && drawBack) {
      setPixel(data, safeSize, sx + 1, sy, col, Math.round(alpha * 0.7));
    }
  }
  if (safeStage >= 4 && refSize >= 64) {
    for (let i = 0; i < 20; i += 1) {
      const side = i % 2 === 0 ? 1 : -1;
      const rx = side * (radius * (0.95 + rand() * 0.48));
      const ry = (rand() - 0.5) * radius * 0.88;
      const px = Math.round(cx + rx * cosTilt - ry * sinTilt);
      const py = Math.round(cy + rx * sinTilt + ry * cosTilt);
      const pCol = festTint && i % 3 === 0 ? festTint : (i % 2 === 0 ? genome.palette.accent : genome.palette.high);
      if (drawBack) setPixel(data, safeSize, px, py, pCol, 210);
      if (rand() > 0.5 && drawBack) setPixel(data, safeSize, px, py + 1, pCol, 180);
    }
  }

  if (!drawBack) {
    // 仅跳过绘制，保留上方随机状态一致性
  }
  if (drawBack) drawRingHalf(false);

  if (drawBody) for (let y = 0; y < safeSize; y += 1) {
    for (let x = 0; x < safeSize; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > radius) {
        if (safeStage >= 3 && dist <= radius + 1.05) {
          const nx = dx / Math.max(0.001, dist);
          const ny = dy / Math.max(0.001, dist);
          const facing = nx * lx + ny * ly;
          if (facing > 0.15) {
            setPixel(data, safeSize, x, y, genome.palette.rim, safeStage >= 4 ? 130 : 85);
          }
        }
        continue;
      }

      const nx = dx / radius;
      const ny = dy / radius;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));

      const tx = nx * cosTilt + ny * sinTilt;
      const ty = -nx * sinTilt + ny * cosTilt;

      let elevation = 0.5;
      if (genome.archetype === "gas") {
        const swirl = fbm(tx * 2.2 + genome.phaseOffset, ty * 2.2, seed, 2) * 0.25;
        elevation = 0.5 + 0.45 * Math.sin((ty + swirl) * Math.PI * genome.bandCount);
      } else {
        const n = fbm(tx * 2.4 + genome.phaseOffset, ty * 2.4 + genome.phaseOffset * 0.37, seed, 3);
        elevation = n;
        if (genome.archetype === "ice") {
          const crack = Math.abs(fbm(tx * 4.2, ty * 4.2, seed + 511, 2) - 0.5);
          if (crack < 0.045 && safeStage >= 2) elevation = 0.96;
        } else if (genome.archetype === "volcanic") {
          const fissure = Math.abs(fbm(tx * 3.8, ty * 3.8, seed + 701, 2) - 0.5);
          if (fissure < 0.055 && safeStage >= 2) elevation = 0.98;
        }
      }

      let col: [number, number, number];
      let emissive = false;
      if (safeStage === 0) {
        col = elevation > 0.62 ? [178, 168, 158] : elevation > 0.42 ? [126, 118, 112] : [76, 72, 70];
      } else if (safeStage === 1) {
        const vein = Math.abs(fbm(tx * 3.8 + 1.3, ty * 3.8 - 0.7, seed + 409, 2) - 0.5);
        const pool = fbm(tx * 2.5 - 0.4, ty * 2.5 + 1.1, seed + 613, 2);
        if (vein < 0.042 || pool > 0.76) {
          col = pool > 0.8 ? [255, 198, 76] : [248, 92, 42];
          emissive = true;
        } else if (vein < 0.078 || pool > 0.71) {
          col = [186, 48, 38];
          emissive = true;
        } else {
          col = elevation > 0.58 ? [86, 90, 82] : [52, 56, 52];
        }
      } else if (safeStage === 2) {
        const crack = Math.abs(fbm(tx * 4.0 + 0.8, ty * 4.0, seed + 511, 2) - 0.5);
        const frostBase = blendRgb(genome.palette.high, [218, 246, 238], 0.55);
        const frostMid = blendRgb(genome.palette.mid, [138, 184, 178], 0.48);
        const frostDeep = blendRgb(genome.palette.deep, [78, 92, 98], 0.45);
        col = crack < 0.045 ? [246, 252, 255] : elevation > 0.56 ? frostBase : elevation > 0.36 ? frostMid : frostDeep;
      } else if (genome.archetype === "core") {
        const coreD = Math.hypot(nx * 0.92, ny * 0.92);
        if (coreD < 0.28) {
          col = [255, 236, 148];
          emissive = true;
        } else if (coreD < 0.44) {
          col = blendRgb(genome.palette.mid, [255, 192, 96], 0.55);
          emissive = true;
        } else {
          col = elevation > 0.62 ? genome.palette.high : elevation > 0.42 ? genome.palette.mid : genome.palette.base;
        }
      } else if (genome.iridescent && safeStage >= 3) {
        // 多色暮光虹彩带：天青 → 紫粉 → 奶黄 → 薄荷绿（粗 Bayer 抖动过渡）
        const swirlI = fbm(tx * 2.1 + genome.phaseOffset * 0.4, ty * 2.3, seed + 223, 2) * 0.26;
        const bandDither = (BAYER4[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 0.09;
        const t = Math.max(0, Math.min(1, (ty + 1) * 0.5 + swirlI - 0.13 + bandDither));
        const stopA: [number, number, number] = [146, 212, 248];
        const stopB: [number, number, number] = [242, 168, 224];
        const stopC: [number, number, number] = [254, 238, 164];
        const stopD: [number, number, number] = [146, 226, 174];
        if (t < 0.34) col = blendRgb(stopA, stopB, t / 0.34);
        else if (t < 0.68) col = blendRgb(stopB, stopC, (t - 0.34) / 0.34);
        else col = blendRgb(stopC, stopD, (t - 0.68) / 0.32);
        if (elevation > 0.66) col = blendRgb(col, [252, 248, 255], 0.42);
        else if (elevation < 0.34) col = blendRgb(col, genome.palette.base, 0.28);
      } else if (genome.archetype === "sakura") {
        col = elevation > 0.72 ? genome.palette.high
          : elevation > 0.58 ? genome.palette.accent
          : elevation > 0.42 ? genome.palette.mid
          : genome.palette.base;
      } else if (genome.archetype === "ocean") {
        col = elevation > 0.68 ? genome.palette.high
          : elevation > 0.56 ? genome.palette.accent
          : elevation > 0.4 ? genome.palette.mid
          : genome.palette.base;
      } else if (genome.archetype === "volcanic") {
        col = elevation > 0.88 ? genome.palette.accent
          : elevation > 0.6 ? genome.palette.mid
          : genome.palette.base;
        if (elevation > 0.9) emissive = true;
      } else if (genome.archetype === "ice") {
        col = elevation > 0.86 ? [242, 250, 255]
          : elevation > 0.6 ? genome.palette.accent
          : elevation > 0.4 ? genome.palette.mid
          : genome.palette.base;
      } else if (genome.archetype === "gas") {
        col = elevation > 0.76 ? genome.palette.high
          : elevation > 0.58 ? genome.palette.accent
          : elevation > 0.36 ? genome.palette.mid
          : genome.palette.base;
      } else {
        col = elevation > 0.68 ? genome.palette.high
          : elevation > 0.54 ? genome.palette.accent
          : elevation > 0.38 ? genome.palette.mid
          : genome.palette.base;
      }

      if (safeStage >= 2 && craters.length > 0) {
        for (const c of craters) {
          const cd = Math.hypot(tx - c.x, ty - c.y);
          if (cd < c.r) {
            col = cd > c.r * 0.72
              ? blendRgb(col, genome.palette.high, 0.25)
              : blendRgb(col, genome.palette.deep, 0.48);
            break;
          }
        }
      }

      if (safeStage >= 3 && genome.archetype !== "gas") {
        const cn = fbm(tx * 3.1 - genome.phaseOffset * 0.5, ty * 5.2, seed + 131, 2);
        if (cn > 0.74 - genome.cloudDensity * 0.22) {
          col = blendRgb(col, [242, 244, 248], 0.52);
        }
      }

      if (safeStage >= 4 && genome.hasAurora && Math.abs(ty) > 0.62 && Math.abs(ty) < 0.82) {
        const an = valueNoise2D(tx * 5 + genome.phaseOffset, ty * 3, seed + 911);
        if (an > 0.56) {
          col = blendRgb(col, genome.palette.accent, 0.68);
        }
      }

      const ndotl = nx * lx + ny * ly + nz * lz;
      const bayer = (BAYER4[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 0.24;
      const lit = ndotl + bayer;

      if (!emissive) {
        if (lit < 0.08) {
          col = blendRgb(col, genome.palette.deep, 0.84);
        } else if (lit < 0.28) {
          col = blendRgb(col, genome.palette.deep, 0.5);
        } else if (lit < 0.44) {
          col = blendRgb(col, genome.palette.deep, 0.22);
        } else if (lit > 0.8) {
          col = blendRgb(col, [255, 255, 255], 0.28);
        }
      }

      if (safeStage >= 4 && ndotl < 0.2 && nz > 0.22) {
        const city = hash2D(x + (seed % 13), y + (seed % 17), seed + 303);
        if (city > 0.955) {
          col = [255, 224, 136];
        }
      }

      setPixel(data, safeSize, x, y, col, 255);
    }
  }

  // 溢出球体轮廓的蓬松像素云团（阶段 4+）
  if (safeStage >= 4 && refSize >= 48) {
    const cloudCount = safeStage === 5 ? 8 : 6;
    const cloudColor: [number, number, number] = options?.weather === "storm" || options?.weather === "rain"
      ? [206, 218, 232]
      : options?.weather === "fog"
      ? [226, 232, 238]
      : [246, 248, 242];
    const cloudShadow = blendRgb(cloudColor, genome.palette.deep, 0.22);
    for (let ci = 0; ci < cloudCount; ci += 1) {
      const ca = (ci / cloudCount) * Math.PI * 2 + (genome.phaseOffset % 3);
      const distC = radius * (0.78 + rand() * 0.26);
      const ccx = cx + Math.cos(ca) * distC;
      const ccy = cy + Math.sin(ca) * distC * 0.88;
      const blobs = 2 + (ci % 2);
      for (let bi = 0; bi < blobs; bi += 1) {
        const bx = ccx + (bi - 0.5) * radius * 0.2;
        const by = ccy + (rand() - 0.5) * radius * 0.14;
        const br = Math.max(1.8, radius * (0.14 + rand() * 0.08));
        for (let dy = -Math.ceil(br); dy <= Math.ceil(br); dy += 1) {
          for (let dx = -Math.ceil(br); dx <= Math.ceil(br); dx += 1) {
            if (dx * dx + dy * dy <= br * br) {
              const isShade = dy > br * 0.22 || dx * lx + dy * ly < -br * 0.2;
              if (drawFront) setPixel(data, safeSize, Math.round(bx + dx), Math.round(by + dy), isShade ? cloudShadow : cloudColor, 242);
            }
          }
        }
      }
    }
  }

  if (drawFront) drawRingHalf(true);

  // 轮廓边缘微型像素意象（阶段 3+ 显现，纯程序像素剪影）
  if (safeStage >= 3 && refSize >= 48 && genome.edgeMotif !== "none") {
    const motifCount = safeStage >= 4 ? 3 : 2;
    const scale = refSize >= 80 ? 1 : 0;
    const stemCol = blendRgb(genome.palette.mid, genome.palette.high, 0.42);
    const tipCol = festTint ?? blendRgb(genome.palette.accent, [255, 244, 214], 0.35);
    for (let mi = 0; mi < motifCount; mi += 1) {
      const angle = -1.95 + mi * 0.46 + (genome.axialTilt * 0.6);
      const ox = Math.cos(angle);
      const oy = Math.sin(angle);
      const txN = -oy;
      const tyN = ox;
      const bx = cx + ox * (radius - 0.5);
      const by = cy + oy * (radius - 0.5);
      const putLocal = (u: number, v: number, c: [number, number, number], a = 245) => {
        if (!drawBody) return;
        const px = Math.round(bx + txN * u + ox * v);
        const py = Math.round(by + tyN * u + oy * v);
        setPixel(data, safeSize, px, py, c, a);
      };
      const h = scale ? 5 : 3;
      if (genome.edgeMotif === "sprout") {
        for (let v = 0; v <= h - 1; v += 1) putLocal(0, v, stemCol);
        putLocal(-1, h, tipCol);
        putLocal(1, h, tipCol);
        if (scale) { putLocal(-2, h - 1, stemCol); putLocal(2, h - 1, stemCol); }
      } else if (genome.edgeMotif === "ears") {
        for (let v = 0; v <= h; v += 1) {
          putLocal(-1, v, v >= h - 1 ? tipCol : stemCol);
          putLocal(1, v, v >= h - 1 ? tipCol : stemCol);
        }
        if (scale) { putLocal(0, 0, stemCol); putLocal(-2, 0, stemCol); putLocal(2, 0, stemCol); }
      } else if (genome.edgeMotif === "crystal") {
        for (let v = 0; v <= h; v += 1) putLocal(0, v, v >= h - 1 ? [240, 250, 255] : tipCol);
        if (scale) {
          for (let v = 0; v <= 3; v += 1) putLocal(-2, v, stemCol);
          for (let v = 0; v <= 2; v += 1) putLocal(2, v, tipCol);
        }
      } else if (genome.edgeMotif === "spire") {
        for (let v = 0; v <= h + (scale ? 1 : 0); v += 1) putLocal(0, v, v === h + (scale ? 1 : 0) ? [255, 240, 172] : stemCol);
        putLocal(-1, 1, stemCol);
        putLocal(1, 1, stemCol);
      } else if (genome.edgeMotif === "bloom") {
        for (let v = 0; v <= h - 1; v += 1) putLocal(0, v, stemCol);
        putLocal(0, h, [255, 244, 210]);
        putLocal(-1, h, tipCol);
        putLocal(1, h, tipCol);
        putLocal(0, h + 1, tipCol);
      }
    }
  }

  // 弧形拖尾光带与彗星（阶段 4+ 或节日/节气当天随机触发）
  if (refSize >= 48 && (festTint || (genome.hasComet && safeStage >= 4))) {
    const trailSteps = refSize >= 80 ? 28 : 18;
    const trailCol = festTint ?? blendRgb(genome.palette.accent, [255, 224, 244], 0.45);
    const startAng = 2.65 + genome.axialTilt * 0.5;
    for (let s = 0; s < trailSteps; s += 1) {
      const frac = s / Math.max(1, trailSteps - 1);
      const ang = startAng - frac * 1.45;
      const rx = Math.cos(ang) * (radius * 1.38);
      const ry = Math.sin(ang) * (radius * 0.78);
      const px = Math.round(cx + rx * cosTilt - ry * sinTilt);
      const py = Math.round(cy + rx * sinTilt + ry * cosTilt);
      const alpha = Math.round(18 + frac * 170);
      if (drawFront) {
        setPixel(data, safeSize, px, py, blendRgb(trailCol, [255, 255, 255], frac * 0.4), alpha);
        if (s === trailSteps - 1) {
          setPixel(data, safeSize, px + 1, py, [255, 250, 255], 240);
          setPixel(data, safeSize, px - 1, py, [255, 250, 255], 220);
          setPixel(data, safeSize, px, py + 1, trailCol, 220);
          setPixel(data, safeSize, px, py - 1, trailCol, 220);
        }
      }
    }
  }

  // 伴星（阶段 3+ 明显可见并带明暗交界，概率自带细环）
  const visibleMoons = safeStage >= 5 ? Math.max(1, genome.moonCount)
    : safeStage >= 3 ? Math.max(1, genome.moonCount)
    : 0;
  for (let m = 0; m < visibleMoons; m += 1) {
    const angle = (m === 0 ? 2.48 : -0.52) + genome.axialTilt;
    const orbit = radius * (m === 0 ? 1.24 : 1.38);
    const mx = Math.round(cx + Math.cos(angle) * orbit);
    const my = Math.round(cy + Math.sin(angle) * orbit * 0.72);
    const mr = refSize >= 80 ? (m === 0 ? 7 : 3.5) : refSize >= 48 ? (m === 0 ? 4 : 2) : 1.4;
    for (let dy = -Math.ceil(mr); dy <= Math.ceil(mr); dy += 1) {
      for (let dx = -Math.ceil(mr); dx <= Math.ceil(mr); dx += 1) {
        const d2 = dx * dx + dy * dy;
        if (d2 <= mr * mr + 0.35) {
          const mnx = dx / Math.max(1, mr);
          const mny = dy / Math.max(1, mr);
          const mDot = mnx * lx + mny * ly;
          const craterN = valueNoise2D((dx + mx) * 0.55, (dy + my) * 0.55, seed + m * 97);
          let mc = mDot > 0.15
            ? blendRgb(genome.palette.mid, genome.palette.high, 0.35)
            : blendRgb(genome.palette.deep, genome.palette.base, 0.32);
          if (craterN > 0.72) mc = blendRgb(mc, genome.palette.deep, 0.32);
          if (drawMoons) setPixel(data, safeSize, mx + dx, my + dy, mc, 255);
        }
      }
    }
    if (m === 0 && genome.moonHasRing && refSize >= 48) {
      const rIn = mr + 1.4;
      const rOut = mr + (refSize >= 80 ? 3.8 : 2.5);
      for (let dy = -Math.ceil(rOut); dy <= Math.ceil(rOut); dy += 1) {
        for (let dx = -Math.ceil(rOut); dx <= Math.ceil(rOut); dx += 1) {
          const rx = dx * cosTilt + dy * sinTilt;
          const ry = (-dx * sinTilt + dy * cosTilt) / 0.36;
          const rd = Math.hypot(rx, ry);
          if (rd >= rIn && rd <= rOut && (ry >= 0 || Math.hypot(dx, dy) > mr + 0.2)) {
            if (drawMoons) setPixel(data, safeSize, mx + dx, my + dy, blendRgb(genome.palette.accent, genome.palette.high, 0.3), ry >= 0 ? 225 : 155);
          }
        }
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  const url = canvas.toDataURL("image/png");
  if (PLANET_CACHE.size >= MAX_CACHE_ENTRIES) {
    const firstKey = PLANET_CACHE.keys().next().value;
    if (firstKey) PLANET_CACHE.delete(firstKey);
  }
  PLANET_CACHE.set(key, url);
  return url;
}

/**
 * 独立渲染每颗伴星（直立精灵），供 CSS 沿与星环一致的倾角椭圆轨道公转并自动前后穿插，
 * 避免整张画布旋转导致伴星倒转、光影翻转或脱离星环平面。
 */
export function renderPlanetMoonSprites(
  seed: number,
  stage: number,
  canvasSize = 136,
  options?: Pick<PlanetRenderOptions, "paletteSeed" | "contentScale"> & { customObjectMode?: boolean },
): PlanetMoonSprite[] {
  if (typeof document === "undefined") return [];
  const safeStage = Math.max(0, Math.min(5, Math.floor(stage)));
  const safeSize = Math.max(32, Math.min(160, Math.floor(canvasSize)));
  const contentScale = options?.contentScale !== undefined
    ? Math.max(0.5, Math.min(1, options.contentScale))
    : 1;
  const refSize = safeSize * contentScale;
  const genome = describePlanetGenome(seed >>> 0, { paletteSeed: options?.paletteSeed });
  const customMode = options?.customObjectMode === true;

  const visibleMoons = customMode
    ? 1
    : (safeStage >= 3 ? Math.max(1, genome.moonCount) : 0);
  if (visibleMoons === 0) return [];

  const radiusScale = customMode ? 0.34 : ([0.21, 0.28, 0.31, 0.33, 0.34, 0.33][safeStage] ?? 0.32);
  const radius = Math.max(4, refSize * radiusScale);
  const lx = genome.lightX * 0.72;
  const ly = genome.lightY * 0.72;
  const cosTilt = Math.cos(genome.axialTilt);
  const sinTilt = Math.sin(genome.axialTilt);
  const palKey = options?.paletteSeed !== undefined ? String(options.paletteSeed >>> 0) : "";
  const showRing = (genome.hasRing && safeStage >= 4) || safeStage === 5;

  const results: PlanetMoonSprite[] = [];
  for (let m = 0; m < visibleMoons; m += 1) {
    const mr = customMode
      ? (refSize >= 80 ? 5.5 : 3.5)
      : (refSize >= 80 ? (m === 0 ? 7 : 3.5) : refSize >= 48 ? (m === 0 ? 4 : 2) : 1.4);
    const hasMoonRing = !customMode && m === 0 && genome.moonHasRing && refSize >= 48;
    const rIn = mr + 1.4;
    const rOut = mr + (refSize >= 80 ? 3.8 : 2.5);
    const pad = hasMoonRing ? Math.ceil(rOut) + 2 : Math.ceil(mr) + 2;
    const spritePx = pad * 2 + 1;

    const cacheKey = `moon|${seed >>> 0}|${safeStage}|${safeSize}|${contentScale.toFixed(3)}|${palKey}|${customMode ? 1 : 0}|${m}`;
    let dataUrl = PLANET_CACHE.get(cacheKey);
    if (!dataUrl) {
      const canvas = document.createElement("canvas");
      canvas.width = spritePx;
      canvas.height = spritePx;
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      const img = ctx.createImageData(spritePx, spritePx);
      const data = img.data;
      const mcx = pad;
      const mcy = pad;

      for (let dy = -Math.ceil(mr); dy <= Math.ceil(mr); dy += 1) {
        for (let dx = -Math.ceil(mr); dx <= Math.ceil(mr); dx += 1) {
          if (dx * dx + dy * dy <= mr * mr + 0.35) {
            const mnx = dx / Math.max(1, mr);
            const mny = dy / Math.max(1, mr);
            const mDot = mnx * lx + mny * ly;
            const craterN = valueNoise2D((dx + 19) * 0.55, (dy + 23) * 0.55, seed + m * 97);
            let mc: [number, number, number];
            if (customMode) {
              mc = dx - dy < 0
                ? genome.palette.high
                : blendRgb(genome.palette.deep, genome.palette.mid, 0.4);
            } else {
              mc = mDot > 0.15
                ? blendRgb(genome.palette.mid, genome.palette.high, 0.35)
                : blendRgb(genome.palette.deep, genome.palette.base, 0.32);
              if (craterN > 0.72) mc = blendRgb(mc, genome.palette.deep, 0.32);
            }
            setPixel(data, spritePx, mcx + dx, mcy + dy, mc, customMode ? 245 : 255);
          }
        }
      }
      if (hasMoonRing) {
        for (let dy = -Math.ceil(rOut); dy <= Math.ceil(rOut); dy += 1) {
          for (let dx = -Math.ceil(rOut); dx <= Math.ceil(rOut); dx += 1) {
            const rx = dx * cosTilt + dy * sinTilt;
            const ry = (-dx * sinTilt + dy * cosTilt) / 0.36;
            const rd = Math.hypot(rx, ry);
            if (rd >= rIn && rd <= rOut && (ry >= 0 || Math.hypot(dx, dy) > mr + 0.2)) {
              setPixel(data, spritePx, mcx + dx, mcy + dy, blendRgb(genome.palette.accent, genome.palette.high, 0.3), ry >= 0 ? 225 : 155);
            }
          }
        }
      }
      ctx.putImageData(img, 0, 0);
      dataUrl = canvas.toDataURL("image/png");
      if (PLANET_CACHE.size >= MAX_CACHE_ENTRIES) {
        const firstKey = PLANET_CACHE.keys().next().value;
        if (firstKey) PLANET_CACHE.delete(firstKey);
      }
      PLANET_CACHE.set(cacheKey, dataUrl);
    }

    // 轨道半长轴：贴近星环外缘（不超出扩充后的画布），半短轴严格匹配星环倾角
    const orbitRadiusPx = customMode
      ? radius * 1.28
      : showRing
        ? Math.min(safeSize * 0.42, radius * (1.24 + genome.ringWidth * 0.62 + (m === 0 ? 0.14 : 0.26)))
        : radius * (m === 0 ? 1.28 : 1.42);
    const vRatio = customMode ? 0.42 : Math.max(0.28, Math.min(0.46, genome.ringTilt + (m === 0 ? 0.04 : 0.09)));
    const startAngle = (m === 0 ? 2.48 : -0.52) / (Math.PI * 2);

    results.push({
      dataUrl,
      spritePx,
      orbitRatio: orbitRadiusPx / safeSize,
      verticalRatio: (orbitRadiusPx * vRatio) / safeSize,
      periodSec: m === 0 ? 20 : 28,
      phaseRatio: ((startAngle % 1) + 1) % 1,
      axialTilt: genome.axialTilt,
    });
  }
  return results;
}

export type PlanetCodexMeta = {
  rarity: "common" | "rare" | "epic";
  rarityLabel: string;
  tags: string[];
  blurb: string;
};

export function getPlanetCodexMeta(genome: PlanetGenome): PlanetCodexMeta {
  const motifLabels: Record<PlanetGenome["edgeMotif"], string> = {
    none: "",
    sprout: "萌芽",
    crystal: "晶簇",
    spire: "尖塔",
    ears: "耳影",
    bloom: "花苞",
  };
  const score =
    (genome.archetype === "core" || genome.archetype === "sakura" ? 2 : 0)
    + (genome.iridescent ? 1 : 0)
    + (genome.hasRing ? 1 : 0)
    + (genome.moonHasRing ? 1 : 0)
    + (genome.hasComet ? 1 : 0)
    + (genome.moonCount >= 2 ? 1 : 0)
    + (genome.hasAurora ? 1 : 0);
  const rarity = score >= 4 ? "epic" : score >= 2 ? "rare" : "common";
  const rarityLabel = rarity === "epic" ? "史诗" : rarity === "rare" ? "稀有" : "常见";
  const tags = [genome.archetypeLabel];
  if (genome.iridescent) tags.push("虹彩");
  if (genome.hasRing) tags.push("行星环");
  if (genome.moonCount > 0) tags.push(genome.moonHasRing ? "环月" : genome.moonCount >= 2 ? `伴星 ${genome.moonCount}` : "卫星");
  if (genome.hasComet) tags.push("彗尾");
  if (genome.hasAurora) tags.push("极光");
  const mLabel = motifLabels[genome.edgeMotif];
  if (mLabel) tags.push(mLabel);
  const blurbMap: Record<PlanetArchetype, string> = {
    terran: "蔚蓝潮海与暖色陆块并存，云团常常越过昼夜线。",
    ocean: "深海之下藏着回响，每次对话都会推起一层新潮汐。",
    gas: "流光条纹包裹气态大气层，碎屑沿斜向星环缓慢旋转。",
    ice: "晶澈冰原折射星辉，极夜里浮现淡青极光。",
    volcanic: "暗玄武岩裂开赤红脉络，热流在夜晚亮成星图。",
    desert: "暖金沙海记录风向，日落时地平线泛出温柔琥珀光。",
    moss: "高饱和苔原铺满大陆，像一颗漂浮在宇宙里的翡翠种子。",
    sakura: "绯粉与明黄交错的奇异陆地，飘着细碎微光花屑。",
    core: "柔和的内核光芒穿透夜色，像宇宙中一盏安静的灯。",
  };
  return { rarity, rarityLabel, tags, blurb: blurbMap[genome.archetype] };
}
