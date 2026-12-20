// 栖星第二期 · 原创星球象征像素酒杯 / 甜点渲染器（0 Token，80x80 crisp-edges）。
// 调酒：杯中悬浮微缩星球冰球 + 立体星环/卫星浮珠/彗星签/极光/全5种边缘徽记 + 3星分层混色。
// 甜点：9原型差异化星球淋面慕斯球/水信玄饼/熔岩黑巧球 + 立体前后星环 + 卫星马卡龙 + 彗星尾迹。
// 同时预留「AI 精绘像素化」入口，直接复用 lib/image-generation-service.ts。

import { generateImageFromConfiguredApi } from "./image-generation-service";
import type { BistroCreation, BistroMode } from "./stardwell-bistro-storage";

type Rgb = [number, number, number];

export type BistroSpriteIngredient = {
  archetype: string;
  paletteHexes: string[];
  hasRing?: boolean;
  moonCount?: number;
  edgeMotif?: string;
  hasAurora?: boolean;
  hasComet?: boolean;
  craterCount?: number;
  bandCount?: number;
  iridescent?: boolean;
  moonHasRing?: boolean;
  seed: number;
};

function hexToRgb(hex: string): Rgb {
  const h = (hex || "").replace("#", "").trim();
  if (h.length !== 6) return [150, 176, 206];
  const n = Number.parseInt(h, 16);
  if (Number.isNaN(n)) return [150, 176, 206];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] * (1 - k) + b[0] * k),
    Math.round(a[1] * (1 - k) + b[1] * k),
    Math.round(a[2] * (1 - k) + b[2] * k),
  ];
}

function paletteFromHexes(hexes: string[]): [Rgb, Rgb, Rgb, Rgb, Rgb] {
  return [
    hexToRgb(hexes[0] || "#2b3a54"),
    hexToRgb(hexes[1] || "#5f88b8"),
    hexToRgb(hexes[2] || "#a2c4df"),
    hexToRgb(hexes[3] || "#f2e6d6"),
    hexToRgb(hexes[4] || "#e4a88e"),
  ];
}

function hash2(x: number, y: number, seed: number): number {
  let n = Math.imul(Math.round(x), 374761393) + Math.imul(Math.round(y), 668265263) + Math.imul(seed | 0, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function px(data: Uint8ClampedArray, size: number, x: number, y: number, rgb: Rgb, alpha = 255): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= size || iy >= size) return;
  const i = (iy * size + ix) * 4;
  if (alpha >= 255) {
    data[i] = rgb[0];
    data[i + 1] = rgb[1];
    data[i + 2] = rgb[2];
    data[i + 3] = 255;
    return;
  }
  const sa = alpha / 255;
  const da = data[i + 3] / 255;
  const oa = sa + da * (1 - sa);
  if (oa <= 0) return;
  data[i] = Math.round((rgb[0] * sa + data[i] * da * (1 - sa)) / oa);
  data[i + 1] = Math.round((rgb[1] * sa + data[i + 1] * da * (1 - sa)) / oa);
  data[i + 2] = Math.round((rgb[2] * sa + data[i + 2] * da * (1 - sa)) / oa);
  data[i + 3] = Math.round(oa * 255);
}

function fillRect(data: Uint8ClampedArray, size: number, x0: number, y0: number, w: number, h: number, rgb: Rgb, alpha = 255): void {
  for (let y = y0; y < y0 + h; y += 1) {
    for (let x = x0; x < x0 + w; x += 1) px(data, size, x, y, rgb, alpha);
  }
}

function fillEllipse(data: Uint8ClampedArray, size: number, cx: number, cy: number, rx: number, ry: number, rgb: Rgb, alpha = 255): void {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y += 1) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x += 1) {
      const nx = (x - cx) / Math.max(0.5, rx);
      const ny = (y - cy) / Math.max(0.5, ry);
      if (nx * nx + ny * ny <= 1) px(data, size, x, y, rgb, alpha);
    }
  }
}

function drawLine(data: Uint8ClampedArray, size: number, x0: number, y0: number, x1: number, y1: number, rgb: Rgb, alpha = 255): void {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    px(data, size, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, rgb, alpha);
  }
}

function drawCrossSpark(data: Uint8ClampedArray, size: number, cx: number, cy: number, col: Rgb, bright = true): void {
  px(data, size, cx, cy, bright ? [255, 255, 255] : col, 250);
  px(data, size, cx - 1, cy, col, bright ? 200 : 140);
  px(data, size, cx + 1, cy, col, bright ? 200 : 140);
  px(data, size, cx, cy - 1, col, bright ? 200 : 140);
  px(data, size, cx, cy + 1, col, bright ? 200 : 140);
}

/** 画一圈倾斜的立体星环（half = "back" | "front" | "all"） */
function drawTiltedRing(
  d: Uint8ClampedArray,
  S: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  tilt: number,
  thickness: number,
  ringCol: Rgb,
  outline: Rgb,
  half: "back" | "front" | "all",
  alpha = 238,
): void {
  const steps = Math.max(64, Math.round(rx * 10));
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);
  for (let i = 0; i < steps; i += 1) {
    const a = (i / steps) * Math.PI * 2;
    const sinA = Math.sin(a);
    if (half === "back" && sinA > 0.05) continue;
    if (half === "front" && sinA < -0.05) continue;
    for (let w = -thickness; w <= thickness; w += 0.65) {
      const lx = Math.cos(a) * (rx + w);
      const ly = sinA * (ry + w * 0.34);
      const x = cx + lx * cosT - ly * sinT;
      const y = cy + lx * sinT + ly * cosT;
      const isEdge = Math.abs(w) > thickness - 0.5;
      const col = isEdge ? outline : w < 0 ? mixRgb(ringCol, [255, 250, 232], 0.38) : ringCol;
      px(d, S, x, y, col, isEdge ? Math.min(220, alpha) : alpha);
    }
  }
}

/** 画一颗带地貌特征的微缩像素星球（用于杯中星球冰球 & 甜点星球慕斯球） */
function drawMiniPlanetSphere(
  d: Uint8ClampedArray,
  S: number,
  cx: number,
  cy: number,
  r: number,
  ing: BistroSpriteIngredient,
  outline: Rgb,
  opts: { dessert?: boolean; translucent?: boolean } = {},
): void {
  const [p0, p1, p2, p3, p4] = paletteFromHexes(ing.paletteHexes);
  const arch = ing.archetype || "terran";
  const seed = ing.seed || 1;
  const dessert = Boolean(opts.dessert);
  const translucent = Boolean(opts.translucent);
  const gold: Rgb = [242, 206, 126];
  const cream: Rgb = [252, 246, 236];
  const bandCount = Math.max(3, Math.min(7, ing.bandCount ?? 4));

  for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y += 1) {
    for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= r + 0.9 && dist > r - 0.1) {
        px(d, S, x, y, arch === "core" ? mixRgb(outline, [110, 56, 28], 0.35) : outline, translucent ? 220 : 255);
      }
    }
  }

  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y += 1) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > r - 0.05) continue;
      const nx = dx / r;
      const ny = dy / r;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const light = Math.max(0, Math.min(1, nx * -0.45 + ny * -0.5 + nz * 0.72));
      const n1 = hash2(Math.floor((nx + 1) * 5.2), Math.floor((ny + 1) * 5.2), seed);
      const n2 = hash2(Math.floor((nx + 1) * 10.5), Math.floor((ny + 1) * 10.5), seed + 37);
      const dither = ((x + y) & 1) === 0 ? 0.04 : -0.04;

      let col: Rgb = p1;
      let alpha = translucent ? 218 : 255;

      if (arch === "gas") {
        const wave = Math.sin(ny * bandCount * Math.PI + nx * 1.4 + (seed % 7) * 0.4);
        col = wave > 0.35 ? p2 : wave > -0.15 ? p1 : wave > -0.6 ? mixRgb(p1, p4, 0.45) : mixRgb(p0, p4, 0.25);
      } else if (arch === "ocean") {
        const ripple = Math.sin(ny * 10 + nx * 3 + seed * 0.3);
        col = ripple > 0.55 ? mixRgb(p2, [242, 252, 255], 0.48) : ripple > -0.2 ? p1 : mixRgb(p0, p1, 0.6);
        if (dessert) alpha = 236;
      } else if (arch === "ice") {
        const facet = ((Math.floor((nx + 1) * 3.1) + Math.floor((ny + 1) * 2.6)) & 1) === 0;
        col = facet ? mixRgb(p2, [244, 252, 255], 0.46) : mixRgb(p1, p3, 0.32);
        if (n2 > 0.84) col = [252, 254, 255];
      } else if (arch === "volcanic") {
        const crack = Math.abs(Math.sin(nx * 4.5 + ny * 3.2 + n1 * 1.9)) < 0.14 && ny > -0.5;
        col = crack ? mixRgb([255, 138, 54], gold, n2 * 0.6) : mixRgb(p0, [48, 32, 34], 0.55);
      } else if (arch === "desert") {
        const dune = Math.sin(ny * 8.5 + Math.cos(nx * 3.2) * 1.2);
        col = dune > 0.25 ? mixRgb(p3, p4, 0.45) : mixRgb(p1, p4, 0.5);
        if (dessert && n2 > 0.72) col = mixRgb(col, gold, 0.35);
      } else if (arch === "moss") {
        const patch = n1 * 0.65 + n2 * 0.35;
        col = patch > 0.58 ? mixRgb(p2, [158, 210, 146], 0.45) : patch > 0.3 ? mixRgb(p1, [94, 148, 102], 0.42) : mixRgb(p0, [52, 86, 62], 0.45);
      } else if (arch === "sakura") {
        const petal = n1 > 0.74 && Math.abs(ny) < 0.6;
        col = petal ? [255, 224, 234] : mixRgb(p2, [244, 186, 206], 0.42 + ny * 0.2);
        alpha = translucent || dessert ? 214 : 246;
      } else if (arch === "core") {
        const coreDist = Math.sqrt(nx * nx + ny * ny);
        col = coreDist < 0.46 ? mixRgb([255, 238, 180], p3, 0.35) : mixRgb(p4, p1, Math.min(1, coreDist * 0.9));
      } else {
        const land = n1 * 0.7 + Math.sin(nx * 3 + seed) * 0.16;
        col = land > 0.53 ? mixRgb(p4, [132, 186, 134], 0.55) : mixRgb(p1, p2, n2 * 0.4);
        if (n2 > 0.8 && ny < 0.2) col = mixRgb(col, cream, 0.65);
      }

      if (dessert && arch === "gas") col = mixRgb(col, cream, 0.08);
      if ((ing.hasAurora || ing.iridescent) && Math.abs(ny + 0.34 - Math.sin(nx * 2.6) * 0.16) < 0.15) {
        const aurCol: Rgb = ing.iridescent ? [242, 198, 250] : [142, 246, 218];
        col = mixRgb(col, aurCol, ing.iridescent ? 0.38 : 0.46);
      }
      if (light + dither > 0.74) {
        col = mixRgb(col, [255, 252, 246], (light - 0.66) * 0.85);
      } else if (light + dither < 0.36) {
        col = mixRgb(col, p0, (0.42 - light) * 0.95);
      }
      if (dist > r - 1.35 && nx + ny < 0.35) col = mixRgb(col, p3, 0.35);
      px(d, S, x, y, col, alpha);
    }
  }

  const craterCount = arch === "gas" || arch === "ocean" || arch === "sakura" ? 0 : Math.min(3, ing.craterCount ?? (arch === "desert" ? 3 : 2));
  for (let c = 0; c < craterCount; c += 1) {
    const angle = (seed * 0.7 + c * 2.15) % (Math.PI * 2);
    const cr = r * (0.28 + (c % 2) * 0.18);
    const cx0 = cx + Math.cos(angle) * cr;
    const cy0 = cy + Math.sin(angle) * cr * 0.7;
    const crRad = Math.max(1.2, r * 0.14);
    fillEllipse(d, S, cx0, cy0, crRad, crRad * 0.72, mixRgb(p0, [24, 22, 34], 0.35), 115);
    px(d, S, cx0 - crRad * 0.3, cy0 - crRad * 0.25, mixRgb(p3, [255, 255, 255], 0.4), 150);
  }

  px(d, S, cx - r * 0.38, cy - r * 0.42, [255, 255, 255], 240);
  px(d, S, cx - r * 0.26, cy - r * 0.5, [255, 255, 255], 185);
  px(d, S, cx - r * 0.48, cy - r * 0.28, [255, 255, 255], 170);
}

/** 绘制边缘象征徽记（全 5 种：sprout / bloom / crystal / spire / ears） */
function drawEdgeMotif(d: Uint8ClampedArray, S: number, motif: string, x: number, y: number, p2: Rgb, p3: Rgb, p4: Rgb, outline: Rgb): void {
  if (motif === "sprout") {
    px(d, S, x, y + 1, [74, 142, 92]);
    px(d, S, x, y, [94, 168, 114]);
    fillEllipse(d, S, x - 2, y - 2, 2.2, 1.3, [126, 206, 142]);
    fillEllipse(d, S, x + 2, y - 2, 2.2, 1.3, [152, 224, 164]);
  } else if (motif === "bloom") {
    px(d, S, x, y, [255, 232, 148]);
    px(d, S, x - 2, y, mixRgb(p4, [255, 206, 222], 0.55));
    px(d, S, x + 2, y, mixRgb(p4, [255, 206, 222], 0.55));
    px(d, S, x, y - 2, mixRgb(p3, [255, 224, 234], 0.55));
    px(d, S, x, y + 2, mixRgb(p4, [255, 194, 212], 0.55));
    px(d, S, x - 1, y - 1, [255, 240, 246], 200);
    px(d, S, x + 1, y - 1, [255, 240, 246], 200);
  } else if (motif === "crystal") {
    drawLine(d, S, x - 2, y + 2, x - 3, y - 2, outline);
    drawLine(d, S, x - 2, y + 1, x - 2, y - 2, mixRgb(p2, [238, 250, 255], 0.6));
    drawLine(d, S, x, y + 2, x, y - 4, mixRgb(p3, [246, 254, 255], 0.72));
    px(d, S, x, y - 5, [255, 255, 255]);
    drawLine(d, S, x + 2, y + 2, x + 3, y - 1, mixRgb(p2, [212, 244, 255], 0.55));
  } else if (motif === "spire") {
    for (let i = 0; i < 7; i += 1) {
      const w = i < 2 ? 2 : i < 5 ? 1 : 0;
      fillRect(d, S, x - w, y + 2 - i, w * 2 + 1, 1, i === 6 ? [255, 236, 172] : mixRgb([212, 146, 72], p4, 0.35));
    }
    px(d, S, x, y - 5, [255, 248, 210]);
  } else if (motif === "ears") {
    fillEllipse(d, S, x - 3, y, 2.2, 3, outline);
    fillEllipse(d, S, x - 3, y, 1.3, 2, mixRgb(p4, [118, 76, 68], 0.55));
    fillEllipse(d, S, x + 3, y, 2.2, 3, outline);
    fillEllipse(d, S, x + 3, y, 1.3, 2, mixRgb(p4, [118, 76, 68], 0.55));
  }
}

/** 绘制彗星尾迹签（调酒搅拌签） */
function drawCometSkewer(d: Uint8ClampedArray, S: number, x0: number, y0: number, x1: number, y1: number, tailCol: Rgb, outline: Rgb): void {
  const steps = Math.max(10, Math.round(Math.hypot(x1 - x0, y1 - y0)));
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const sx = x0 + (x1 - x0) * t;
    const sy = y0 + (y1 - y0) * t;
    px(d, S, sx - 1, sy, outline, Math.round(140 + t * 90));
    px(d, S, sx, sy, mixRgb(tailCol, [255, 250, 224], t * 0.72), Math.round(150 + t * 105));
    if (t > 0.45 && i % 2 === 0) px(d, S, sx + 1, sy + 1, [255, 244, 198], Math.round(90 + t * 120));
  }
  drawCrossSpark(d, S, x1, y1, [255, 232, 146], true);
}

export function renderBistroPixelSprite(input: {
  mode: BistroMode;
  palette: string[];
  weather: string;
  hasRing?: boolean;
  moonCount?: number;
  edgeMotif?: string;
  isHiddenReaction?: boolean;
  seed: number;
  ingredients?: BistroSpriteIngredient[];
}): string {
  if (typeof document === "undefined") return "";
  const S = 80;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(S, S);
  const d = img.data;

  const list: BistroSpriteIngredient[] = input.ingredients && input.ingredients.length > 0
    ? input.ingredients.slice(0, 3)
    : [{
        archetype: "terran",
        paletteHexes: input.palette,
        hasRing: input.hasRing,
        moonCount: input.moonCount,
        edgeMotif: input.edgeMotif,
        seed: input.seed,
      }];

  const primary = list[0];
  const [p0, p1, p2, p3, p4] = paletteFromHexes(input.palette.length >= 5 ? input.palette : primary.paletteHexes);
  const pB = list[1] ? paletteFromHexes(list[1].paletteHexes) : null;
  const pC = list[2] ? paletteFromHexes(list[2].paletteHexes) : null;

  const outline: Rgb = mixRgb(p0, [24, 22, 34], 0.54);
  const glassRim: Rgb = [238, 246, 255];
  const plateTop: Rgb = [242, 238, 242];
  const plateSide: Rgb = [186, 188, 204];
  const gold: Rgb = [242, 204, 122];
  const ringColor: Rgb = mixRgb(p3, gold, 0.42);

  const anyRing = list.some(i => i.hasRing) || Boolean(input.hasRing);
  const maxMoons = Math.max(input.moonCount ?? 0, ...list.map(i => i.moonCount ?? 0));
  const anyMoonRing = list.some(i => i.moonHasRing);
  const anyAurora = list.some(i => i.hasAurora || i.iridescent);
  const anyComet = list.some(i => i.hasComet);
  const motif = primary.edgeMotif && primary.edgeMotif !== "none"
    ? primary.edgeMotif
    : (list.find(i => i.edgeMotif && i.edgeMotif !== "none")?.edgeMotif ?? input.edgeMotif ?? "none");

  if (input.mode === "drink") {
    fillEllipse(d, S, 40, 70, 20, 4.5, outline, 52);
    fillEllipse(d, S, 40, 68, 13, 3.2, outline);
    fillEllipse(d, S, 40, 67, 12, 2.3, glassRim, 230);
    fillRect(d, S, 38, 51, 4, 16, outline);
    fillRect(d, S, 39, 51, 2, 16, glassRim, 228);
    px(d, S, 39, 53, [255, 255, 255]);

    const glassStyle = (primary.archetype === "sakura" || primary.archetype === "gas")
      ? "coupe"
      : (primary.archetype === "ocean" || primary.archetype === "moss" || primary.archetype === "core")
      ? "tulip"
      : "martini";

    const cupTopY = glassStyle === "coupe" ? 26 : 21;
    const cupBotY = 50;
    const getHalfW = (t: number): number => {
      if (glassStyle === "martini") return Math.round(23 - t * 18);
      if (glassStyle === "coupe") return Math.round(22 - Math.pow(t, 2.2) * 16);
      return Math.round(14 + Math.sin(t * Math.PI * 0.88) * 6.5 - t * 5);
    };

    if (anyRing) {
      drawTiltedRing(d, S, 40, 36, 28, 7.5, -0.22, 1.3, ringColor, outline, "back", 225);
    }

    const liquidTopY = cupTopY + 6;
    for (let y = cupTopY; y <= cupBotY; y += 1) {
      const t = (y - cupTopY) / (cupBotY - cupTopY);
      const halfW = getHalfW(t);
      const xL = 40 - halfW;
      const xR = 40 + halfW;
      px(d, S, xL - 1, y, outline);
      px(d, S, xR + 1, y, outline);
      px(d, S, xL, y, glassRim, 210);
      px(d, S, xR, y, glassRim, 200);

      if (y >= liquidTopY) {
        const lt = (y - liquidTopY) / Math.max(1, cupBotY - liquidTopY);
        let layerCol: Rgb;
        if (pC) {
          layerCol = lt < 0.34 ? mixRgb(pC[2], pC[3], 0.22) : lt < 0.68 ? pB![1] : mixRgb(p0, p1, 0.72);
        } else if (pB) {
          layerCol = lt < 0.48 ? mixRgb(pB[2], pB[3], 0.2) : mixRgb(p0, p1, 0.76);
        } else {
          layerCol = lt < 0.36 ? mixRgb(p2, p3, 0.22) : lt < 0.72 ? p1 : mixRgb(p0, p4, 0.22);
        }
        for (let x = xL + 1; x <= xR - 1; x += 1) {
          const edgeShade = x < xL + 3 ? mixRgb(layerCol, p3, 0.26) : x > xR - 3 ? mixRgb(layerCol, p0, 0.35) : layerCol;
          const dither = ((x + y) & 1) === 0 ? 0.03 : -0.03;
          px(d, S, x, y, mixRgb(edgeShade, p4, Math.max(0, dither + (lt > 0.8 ? 0.12 : 0))), 232);
        }
      } else {
        for (let x = xL + 1; x <= xR - 1; x += 1) px(d, S, x, y, glassRim, 32);
      }
    }

    const rimW = getHalfW((liquidTopY - cupTopY) / (cupBotY - cupTopY));
    fillEllipse(d, S, 40, liquidTopY, rimW - 1, 2.8, mixRgb(p3, p2, 0.42), 215);
    if (anyAurora) {
      for (let x = 40 - rimW + 2; x <= 40 + rimW - 2; x += 1) {
        const wave = Math.sin(x * 0.25);
        px(d, S, x, liquidTopY + wave, list[0].iridescent ? [246, 200, 252] : [134, 246, 214], 185);
      }
    }
    if (input.weather === "cloudy") {
      fillEllipse(d, S, 40, liquidTopY, rimW - 1.5, 2.2, [252, 248, 240], 215);
    }

    if (list.length === 1) {
      drawMiniPlanetSphere(d, S, 40, liquidTopY + 9, 8.2, primary, outline, { translucent: true });
    } else if (list.length === 2) {
      drawMiniPlanetSphere(d, S, 35, liquidTopY + 10, 6.6, list[0], outline, { translucent: true });
      drawMiniPlanetSphere(d, S, 46, liquidTopY + 6, 5.2, list[1], outline, { translucent: true });
    } else {
      drawMiniPlanetSphere(d, S, 40, liquidTopY + 11, 6.2, list[0], outline, { translucent: true });
      drawMiniPlanetSphere(d, S, 32, liquidTopY + 5, 4.6, list[1], outline, { translucent: true });
      drawMiniPlanetSphere(d, S, 49, liquidTopY + 6, 4.4, list[2], outline, { translucent: true });
    }

    const moonPos: Array<[number, number]> = [[28, liquidTopY - 1], [52, liquidTopY - 1], [42, liquidTopY - 2]];
    for (let m = 0; m < Math.min(3, maxMoons); m += 1) {
      const [mx, my] = moonPos[m];
      fillEllipse(d, S, mx, my, 2.6, 2.3, outline);
      fillEllipse(d, S, mx, my, 1.9, 1.6, m === 0 ? p3 : p4);
      px(d, S, mx - 1, my - 1, [255, 255, 255]);
      if (m === 0 && anyMoonRing) drawLine(d, S, mx - 4, my + 1, mx + 4, my - 1, gold, 235);
    }

    for (let y = cupTopY + 2; y <= cupBotY - 2; y += 1) {
      const t = (y - cupTopY) / (cupBotY - cupTopY);
      const xL = 40 - getHalfW(t);
      px(d, S, xL + 2, y, [255, 255, 255], y >= liquidTopY ? 165 : 115);
    }

    if (anyComet) {
      drawCometSkewer(d, S, 45, liquidTopY + 4, 60, 10, p4, outline);
    } else {
      drawLine(d, S, 46, liquidTopY + 1, 55, 11, outline);
      drawLine(d, S, 47, liquidTopY + 1, 56, 11, p4);
      px(d, S, 56, 10, gold);
    }

    const cupTopW = getHalfW(0);
    const isFrost = input.weather === "snow" || input.weather === "fog";
    for (let x = 40 - cupTopW; x <= 40 + cupTopW; x += 1) {
      const rimCol: Rgb = isFrost ? [252, 254, 255] : input.isHiddenReaction ? gold : input.weather === "storm" ? [168, 224, 255] : glassRim;
      px(d, S, x, cupTopY - 1, outline);
      px(d, S, x, cupTopY, rimCol, 248);
      if (isFrost && x % 3 === 0) px(d, S, x, cupTopY + 1, [246, 252, 255], 235);
      if (input.weather === "rain" && x % 7 === 0) px(d, S, x, cupTopY + 2, [196, 236, 255], 220);
    }

    if (anyRing) {
      drawTiltedRing(d, S, 40, 36, 28, 7.5, -0.22, 1.3, ringColor, outline, "front", 242);
    }

    if (motif !== "none") {
      drawEdgeMotif(d, S, motif, 40 - cupTopW + 3, cupTopY - 2, p2, p3, p4, outline);
    } else if (input.weather === "rain") {
      drawEdgeMotif(d, S, "sprout", 40 - cupTopW + 3, cupTopY - 2, p2, p3, p4, outline);
    }

    const sparks: Array<[number, number]> = [[14, 22], [65, 24], [61, 43], [16, 46], [30, 11], [50, 8]];
    sparks.forEach(([sx, sy], idx) => {
      const col = idx % 2 === 0 ? gold : p3;
      if (input.isHiddenReaction && idx < 4) drawCrossSpark(d, S, sx, sy, col, true);
      else px(d, S, sx, sy, col, input.isHiddenReaction ? 250 : 185);
    });
  } else {
    fillEllipse(d, S, 40, 62, 30, 8.5, outline, 52);
    fillEllipse(d, S, 40, 59, 29, 8.2, outline);
    fillEllipse(d, S, 40, 59, 28, 7.2, plateSide);
    fillEllipse(d, S, 40, 57, 26.5, 6.2, plateTop);
    fillEllipse(d, S, 40, 56.5, 21, 4.4, mixRgb(plateTop, [255, 255, 255], 0.55));

    if (anyComet) {
      for (let i = 0; i <= 26; i += 1) {
        const t = i / 26;
        const tx = 16 + t * 44;
        const ty = 58 - Math.sin(t * Math.PI) * 3.5;
        px(d, S, tx, ty, mixRgb(gold, p4, 1 - t), Math.round(90 + t * 145));
        if (i % 3 === 0) px(d, S, tx, ty + 1, [255, 240, 192], 145);
      }
      drawCrossSpark(d, S, 61, 57, gold, true);
    }

    fillEllipse(d, S, 40, 53, list.length >= 2 ? 19 : 14, 3.8, [252, 246, 236], 235);

    const mainX = list.length === 1 ? 40 : 34;
    const mainY = list.length === 1 ? 40 : 41;
    const mainR = list.length === 1 ? 16 : 13;
    if (anyRing) {
      drawTiltedRing(d, S, mainX, mainY + 2, mainR + 10, 6.2, -0.18, 1.5, ringColor, outline, "back", 235);
    }

    if (list[2]) {
      drawMiniPlanetSphere(d, S, 55, 36, 7.6, list[2], outline, { dessert: true, translucent: list[2].archetype === "sakura" || list[2].archetype === "ocean" });
    }
    if (list[1]) {
      drawMiniPlanetSphere(d, S, 52, 46, 9.2, list[1], outline, { dessert: true, translucent: list[1].archetype === "sakura" || list[1].archetype === "ocean" });
    }

    drawMiniPlanetSphere(d, S, mainX, mainY, mainR, primary, outline, {
      dessert: true,
      translucent: primary.archetype === "sakura" || primary.archetype === "ocean",
    });

    if (primary.archetype === "core") {
      fillEllipse(d, S, mainX, mainY - mainR + 2, 5.5, 2.2, [255, 224, 134]);
      fillEllipse(d, S, mainX, mainY - mainR + 2, 3.2, 1.2, [255, 248, 212]);
    } else if (primary.archetype === "ice") {
      drawEdgeMotif(d, S, "crystal", mainX, mainY - mainR, p2, p3, p4, outline);
    } else if (primary.archetype === "sakura") {
      px(d, S, mainX - 2, mainY - 2, [255, 198, 216]);
      px(d, S, mainX + 1, mainY, [255, 218, 232]);
      px(d, S, mainX, mainY - mainR + 1, gold);
    } else if (primary.archetype === "volcanic") {
      for (let i = 0; i < 4; i += 1) {
        px(d, S, mainX - 3 + i * 2, mainY + mainR - 3 + (i % 2), [255, 132, 48]);
      }
    }

    if (anyRing) {
      drawTiltedRing(d, S, mainX, mainY + 2, mainR + 10, 6.2, -0.18, 1.5, ringColor, outline, "front", 248);
    }

    if (input.weather === "snow" || input.weather === "fog") {
      [[mainX - 7, mainY - 8], [mainX + 5, mainY - 7], [mainX - 2, mainY - 12], [mainX + 8, mainY - 3], [mainX - 9, mainY - 2]].forEach(([sx, sy]) => {
        px(d, S, sx, sy, [255, 255, 255], 240);
      });
    } else if (input.weather === "cloudy") {
      fillEllipse(d, S, mainX, mainY - mainR + 1, 6, 2.2, [252, 248, 240], 215);
    } else if (input.weather === "clear") {
      px(d, S, mainX + 4, mainY - 7, gold);
      px(d, S, mainX - 5, mainY - 5, gold);
    }

    const satPos: Array<[number, number, Rgb]> = [
      [16, 56, p2],
      [63, 55, p4],
      [24, 60, p3],
    ];
    for (let m = 0; m < Math.min(3, maxMoons); m += 1) {
      const [sx, sy, scol] = satPos[m];
      fillEllipse(d, S, sx, sy, 4.2, 3.2, outline);
      fillEllipse(d, S, sx, sy - 0.5, 3.3, 2.4, scol);
      fillRect(d, S, sx - 2, sy, 5, 1, [252, 246, 236]);
      if (m === 0 && anyMoonRing) {
        drawTiltedRing(d, S, sx, sy, 5.5, 1.5, -0.2, 0.5, [118, 76, 56], outline, "front", 240);
      }
    }

    if (motif !== "none") {
      drawEdgeMotif(d, S, motif, mainX + (primary.archetype === "ice" ? 6 : 0), mainY - mainR - 1, p2, p3, p4, outline);
    }

    const sparks: Array<[number, number]> = [[15, 25], [64, 22], [67, 41], [12, 41], [34, 14]];
    sparks.forEach(([sx, sy], idx) => {
      const col = idx % 2 === 0 ? gold : p3;
      if (input.isHiddenReaction && idx < 4) drawCrossSpark(d, S, sx, sy, col, true);
      else px(d, S, sx, sy, col, input.isHiddenReaction ? 250 : 185);
    });
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

/** 可选：手动点「精绘像素画」时调用生图 API 并做像素化降采样，需提前配好生图 API */
export async function generateBistroAiSprite(item: BistroCreation): Promise<{ dataUrl: string; error?: string }> {
  const kind = item.mode === "drink"
    ? "杯中悬浮微缩星球冰球的特调鸡尾酒玻璃杯"
    : "浅瓷碟上的星球淋面慕斯球甜点";
  const ing = item.ingredients.map(i => {
    const traits = [
      i.archetypeLabel,
      i.hasRing ? "带星环" : "",
      i.moonCount > 0 ? `${i.moonCount}颗卫星` : "",
      i.hasAurora ? "极光纹" : "",
      i.iridescent ? "虹彩" : "",
      i.hasComet ? "彗星尾" : "",
    ].filter(Boolean).join("/");
    return `${i.baseLabel}（${traits}）`;
  }).join("、");
  const prompt = [
    `精致复古像素艺术插画（pixel art sprite），居中单个${kind}：「${item.name}」。`,
    `星球象征融合：${ing}，点缀 ${item.garnishLabel}，柔和配色 ${item.palette.slice(0, 4).join(" ")}。`,
    "清晰暗色像素描边，细腻玻璃通透感/淋面光泽与星屑高光，一眼能看出星球地貌与星环意象。",
    "纯单一平涂浅灰或深蓝背景，无文字、无水印、无边框、无人物，主体占画面约 74%。",
  ].join(" ");
  try {
    const generated = await generateImageFromConfiguredApi({
      description: prompt,
      characterId: item.ingredients[0]?.characterId,
      appId: "stardwell",
      useReferenceImage: false,
      storeInMediaCache: false,
    });
    if (!generated?.dataUrl) {
      return { dataUrl: "", error: "未配置可用的生图 API，已保留现有像素图" };
    }
    const { pixelizeDataUrlToSprite } = await import("./stardwell-pixelize");
    const sprite = await pixelizeDataUrlToSprite(generated.dataUrl, { size: 96, removeBackground: true, tolerance: 46 });
    return { dataUrl: sprite };
  } catch (err) {
    return { dataUrl: "", error: err instanceof Error ? err.message : String(err) };
  }
}
