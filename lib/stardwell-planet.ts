export type PlanetArchetype =
  | "terran"
  | "ocean"
  | "gas"
  | "ice"
  | "volcanic"
  | "desert"
  | "moss";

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
};

const ARCHETYPE_LIST: readonly { id: PlanetArchetype; label: string }[] = [
  { id: "terran", label: "岩屿星" },
  { id: "ocean", label: "潮汐星" },
  { id: "gas", label: "气带星" },
  { id: "ice", label: "霜晶星" },
  { id: "volcanic", label: "余烬星" },
  { id: "desert", label: "沙丘星" },
  { id: "moss", label: "苔原星" },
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

export function describePlanetGenome(seed: number): PlanetGenome {
  const rand = mulberry32(seed);
  const arch = ARCHETYPE_LIST[Math.floor(rand() * ARCHETYPE_LIST.length)] ?? ARCHETYPE_LIST[0];

  const baseHue = rand() * 360;
  const accentShift = (rand() > 0.5 ? 1 : -1) * (35 + rand() * 110);
  const ringShift = (rand() > 0.5 ? 1 : -1) * (15 + rand() * 45);
  const sat = arch.id === "ice" ? 0.24 + rand() * 0.22
    : arch.id === "desert" ? 0.28 + rand() * 0.28
    : 0.34 + rand() * 0.34;
  const baseLight = arch.id === "volcanic" ? 0.34 + rand() * 0.1
    : arch.id === "ice" ? 0.66 + rand() * 0.14
    : 0.44 + rand() * 0.16;

  const deep = hslToRgb(baseHue - 12, Math.min(0.8, sat + 0.08), Math.max(0.14, baseLight - 0.26));
  const base = hslToRgb(baseHue, sat, baseLight - 0.06);
  const mid = hslToRgb(baseHue + 10, Math.min(0.82, sat + 0.05), Math.min(0.8, baseLight + 0.08));
  const high = hslToRgb(baseHue + 22, Math.max(0.16, sat - 0.06), Math.min(0.9, baseLight + 0.22));
  const accent = hslToRgb(baseHue + accentShift, Math.min(0.85, 0.42 + rand() * 0.32), arch.id === "volcanic" ? 0.64 : 0.68);
  const rim = hslToRgb(baseHue + 16, Math.min(0.8, sat + 0.1), Math.min(0.92, baseLight + 0.28));
  const ring = hslToRgb(baseHue + ringShift, Math.max(0.14, sat - 0.08), Math.min(0.85, 0.66 + rand() * 0.16));

  const lightAngle = -0.85 + (rand() - 0.5) * 0.9;
  const hasRing = rand() < 0.46;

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
const MAX_CACHE_ENTRIES = 120;

export function renderPixelPlanetDataUrl(seed: number, stage: number, size = 64): string {
  if (typeof document === "undefined") return "";
  const safeStage = Math.max(0, Math.min(5, Math.floor(stage)));
  const safeSize = Math.max(16, Math.min(96, Math.floor(size)));
  const key = `${seed >>> 0}|${safeStage}|${safeSize}`;
  const cached = PLANET_CACHE.get(key);
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = safeSize;
  canvas.height = safeSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(safeSize, safeSize);
  const data = img.data;

  const genome = describePlanetGenome(seed >>> 0);
  const rand = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const cx = safeSize / 2 - 0.5;
  const cy = safeSize / 2 - 0.5;

  const radiusScale = [0.16, 0.23, 0.29, 0.32, 0.34, 0.34][safeStage] ?? 0.32;
  const radius = Math.max(3.5, safeSize * radiusScale);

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

  const showRing = (genome.hasRing && safeStage >= 2) || (safeStage === 5 && genome.moonCount === 0);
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

  const dustCount = safeStage === 0 ? Math.max(16, Math.floor(safeSize * 0.65))
    : safeStage === 1 ? Math.max(10, Math.floor(safeSize * 0.35))
    : Math.max(6, Math.floor(safeSize * 0.22));
  for (let i = 0; i < dustCount; i += 1) {
    const a = rand() * Math.PI * 2;
    const minD = safeStage === 0 ? radius * 0.75 : radius * 1.38;
    const maxD = safeSize * 0.48;
    const dist = minD + rand() * Math.max(1, maxD - minD);
    const sx = Math.round(cx + Math.cos(a) * dist);
    const sy = Math.round(cy + Math.sin(a) * dist);
    const col = i % 3 === 0 ? genome.palette.accent : genome.palette.high;
    setPixel(data, safeSize, sx, sy, col, safeStage === 0 ? 225 : 145);
  }

  drawRingHalf(false);

  for (let y = 0; y < safeSize; y += 1) {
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
      if (safeStage === 0) {
        col = elevation > 0.56 ? genome.palette.high : genome.palette.mid;
      } else if (safeStage === 1) {
        col = elevation > 0.6 ? genome.palette.mid : elevation > 0.4 ? genome.palette.base : genome.palette.deep;
      } else if (genome.archetype === "ocean") {
        col = elevation > 0.68 ? genome.palette.high
          : elevation > 0.58 ? genome.palette.accent
          : elevation > 0.42 ? genome.palette.mid
          : genome.palette.base;
      } else if (genome.archetype === "volcanic") {
        col = elevation > 0.9 ? genome.palette.accent
          : elevation > 0.6 ? genome.palette.mid
          : genome.palette.base;
      } else if (genome.archetype === "ice") {
        col = elevation > 0.88 ? genome.palette.high
          : elevation > 0.62 ? genome.palette.accent
          : elevation > 0.42 ? genome.palette.mid
          : genome.palette.base;
      } else {
        col = elevation > 0.7 ? genome.palette.high
          : elevation > 0.52 ? genome.palette.mid
          : elevation > 0.36 ? genome.palette.base
          : genome.palette.deep;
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
      const bayer = (BAYER4[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 0.16;
      const lit = ndotl + bayer;

      if (lit < 0.14) {
        col = blendRgb(col, genome.palette.deep, 0.76);
      } else if (lit < 0.36) {
        col = blendRgb(col, genome.palette.deep, 0.38);
      } else if (lit > 0.78) {
        col = blendRgb(col, [255, 255, 255], 0.24);
      }

      if (safeStage >= 4 && ndotl < 0.22 && nz > 0.25) {
        const city = hash2D(x + (seed % 13), y + (seed % 17), seed + 303);
        if (city > 0.962) {
          col = genome.palette.accent;
        }
      }

      setPixel(data, safeSize, x, y, col, 255);
    }
  }

  drawRingHalf(true);

  const visibleMoons = safeStage >= 5 ? Math.max(1, genome.moonCount)
    : safeStage >= 3 ? genome.moonCount
    : safeStage >= 2 ? Math.min(1, genome.moonCount)
    : 0;
  for (let m = 0; m < visibleMoons; m += 1) {
    const angle = (m === 0 ? -0.45 : 2.35) + genome.axialTilt;
    const orbit = radius * (m === 0 ? 1.56 : 1.48);
    const mx = Math.round(cx + Math.cos(angle) * orbit);
    const my = Math.round(cy + Math.sin(angle) * orbit * 0.72);
    const mr = safeSize >= 48 ? (m === 0 ? 2 : 1.5) : 1;
    for (let dy = -Math.ceil(mr); dy <= Math.ceil(mr); dy += 1) {
      for (let dx = -Math.ceil(mr); dx <= Math.ceil(mr); dx += 1) {
        if (dx * dx + dy * dy <= mr * mr + 0.25) {
          const lit = dx * lx + dy * ly > 0;
          setPixel(data, safeSize, mx + dx, my + dy, lit ? genome.palette.high : genome.palette.deep, 255);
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
