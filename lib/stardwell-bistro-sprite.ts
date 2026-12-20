// 栖星茶歇 · 精致程序化像素酒杯 / 甜点渲染器（0 Token，64x64 crisp-edges）。
// 同时预留「AI 精绘像素化」入口，直接复用 lib/image-generation-service.ts。

import { generateImageFromConfiguredApi } from "./image-generation-service";
import type { BistroCreation, BistroMode } from "./stardwell-bistro-storage";

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "").trim();
  if (h.length !== 6) return [150, 176, 206];
  const n = Number.parseInt(h, 16);
  if (Number.isNaN(n)) return [150, 176, 206];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixRgb(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] * (1 - k) + b[0] * k),
    Math.round(a[1] * (1 - k) + b[1] * k),
    Math.round(a[2] * (1 - k) + b[2] * k),
  ];
}

function px(data: Uint8ClampedArray, size: number, x: number, y: number, rgb: [number, number, number], alpha = 255): void {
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

function fillRect(data: Uint8ClampedArray, size: number, x0: number, y0: number, w: number, h: number, rgb: [number, number, number], alpha = 255): void {
  for (let y = y0; y < y0 + h; y += 1) {
    for (let x = x0; x < x0 + w; x += 1) {
      px(data, size, x, y, rgb, alpha);
    }
  }
}

function fillEllipse(data: Uint8ClampedArray, size: number, cx: number, cy: number, rx: number, ry: number, rgb: [number, number, number], alpha = 255): void {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y += 1) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x += 1) {
      const nx = (x - cx) / Math.max(0.5, rx);
      const ny = (y - cy) / Math.max(0.5, ry);
      if (nx * nx + ny * ny <= 1) px(data, size, x, y, rgb, alpha);
    }
  }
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
}): string {
  if (typeof document === "undefined") return "";
  const S = 64;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(S, S);
  const d = img.data;

  const p0 = hexToRgb(input.palette[0] || "#2b3a54");
  const p1 = hexToRgb(input.palette[1] || "#5f88b8");
  const p2 = hexToRgb(input.palette[2] || "#a2c4df");
  const p3 = hexToRgb(input.palette[3] || "#f2e6d6");
  const p4 = hexToRgb(input.palette[4] || "#e4a88e");

  const outline: [number, number, number] = mixRgb(p0, [26, 24, 34], 0.52);
  const glassRim: [number, number, number] = [238, 246, 255];
  const cream: [number, number, number] = [252, 246, 236];
  const plateTop: [number, number, number] = [238, 236, 240];
  const plateSide: [number, number, number] = [184, 186, 200];
  const gold: [number, number, number] = [238, 198, 118];

  if (input.mode === "drink") {
    // 柔和杯垫/碟影
    fillEllipse(d, S, 32, 55, 16, 4, outline, 48);

    // 高脚杯底座与杯脚
    fillEllipse(d, S, 32, 53, 11, 3, outline);
    fillEllipse(d, S, 32, 52, 10, 2.2, glassRim, 230);
    fillRect(d, S, 30, 39, 4, 13, outline);
    fillRect(d, S, 31, 39, 2, 13, glassRim, 225);
    px(d, S, 31, 41, [255, 255, 255], 255);

    // 倒三角/郁金香鸡尾酒杯轮廓
    const style = Math.abs(input.seed) % 2;
    for (let y = 17; y <= 39; y += 1) {
      const t = (y - 17) / 22;
      const halfW = style === 0 ? Math.round(18 - t * 14) : Math.round(12 + Math.sin(t * Math.PI * 0.85) * 4 - t * 4);
      const xL = 32 - halfW;
      const xR = 32 + halfW;

      // 描边
      px(d, S, xL - 1, y, outline);
      px(d, S, xR + 1, y, outline);
      px(d, S, xL, y, glassRim, 215);
      px(d, S, xR, y, glassRim, 205);

      // 渐变分层酒液（22行以后）
      if (y >= 22) {
        const lt = (y - 22) / 17;
        const layerCol = lt < 0.38 ? mixRgb(p2, p3, 0.25) : lt < 0.72 ? p1 : mixRgb(p0, p4, 0.25);
        for (let x = xL + 1; x <= xR - 1; x += 1) {
          const edgeShade = x < xL + 3 ? mixRgb(layerCol, p3, 0.25) : x > xR - 3 ? mixRgb(layerCol, p0, 0.35) : layerCol;
          const dither = ((x + y) & 1) === 0 ? 0.04 : -0.04;
          px(d, S, x, y, mixRgb(edgeShade, p4, Math.max(0, dither + (lt > 0.75 ? 0.14 : 0))), 242);
        }
      } else {
        // 上部通透玻璃
        for (let x = xL + 1; x <= xR - 1; x += 1) {
          px(d, S, x, y, glassRim, 36);
        }
      }
      // 左侧高光弧
      if (xL + 2 < xR - 2) {
        px(d, S, xL + 2, y, [255, 255, 255], y >= 22 ? 170 : 120);
      }
    }

    // 液面椭圆高光
    const rimW = style === 0 ? 15 : 13;
    fillEllipse(d, S, 32, 22, rimW - 1, 2.2, mixRgb(p3, p2, 0.35), 220);

    // 杯口与天气限定挂边（霜糖/金边/露珠）
    const cupTopW = style === 0 ? 18 : 12;
    for (let x = 32 - cupTopW; x <= 32 + cupTopW; x += 1) {
      const isFrost = input.weather === "snow" || input.weather === "fog";
      const rimCol: [number, number, number] = isFrost ? [252, 254, 255] : input.isHiddenReaction ? gold : glassRim;
      px(d, S, x, 16, outline);
      px(d, S, x, 17, rimCol, 248);
      if (isFrost && x % 3 === 0) px(d, S, x, 18, [246, 252, 255], 235);
    }

    // 冰块
    fillRect(d, S, 26, 23, 5, 5, mixRgb(p3, [255, 255, 255], 0.55), 210);
    px(d, S, 27, 24, [255, 255, 255], 255);
    fillRect(d, S, 33, 25, 4, 4, mixRgb(p3, [255, 255, 255], 0.45), 195);

    // 细吸管 / 搅拌签 + 小装饰
    for (let i = 0; i < 12; i += 1) {
      px(d, S, 37 + Math.round(i * 0.45), 21 - i, outline);
      px(d, S, 38 + Math.round(i * 0.45), 21 - i, p4);
    }
    if (input.hasRing) {
      fillEllipse(d, S, 20, 17, 5, 4, outline);
      fillEllipse(d, S, 20, 17, 4, 3, p4);
      fillEllipse(d, S, 20, 17, 2, 1.5, mixRgb(p3, gold, 0.35));
    }
    if (input.weather === "rain" || input.edgeMotif === "sprout") {
      // 薄荷嫩芽
      px(d, S, 23, 15, [86, 158, 108]);
      px(d, S, 22, 14, [118, 192, 134]);
      px(d, S, 24, 14, [142, 212, 156]);
    }

    // 漂浮气泡与星尘微光
    const sparkCoords: Array<[number, number]> = [[14, 24], [50, 20], [46, 33], [17, 36], [28, 11], [44, 10]];
    sparkCoords.forEach(([sx, sy], idx) => {
      const col = idx % 2 === 0 ? gold : p3;
      px(d, S, sx, sy, col, input.isHiddenReaction ? 250 : 180);
      if (input.isHiddenReaction && idx < 3) {
        px(d, S, sx - 1, sy, col, 140);
        px(d, S, sx + 1, sy, col, 140);
        px(d, S, sx, sy - 1, col, 140);
        px(d, S, sx, sy + 1, col, 140);
      }
    });
  } else {
    // 精致像素甜点：浅瓷碟 + 立体蛋糕/慕斯主体 + 奶油淋面 + 星环/马卡龙摆盘
    fillEllipse(d, S, 32, 49, 23, 7, outline, 52);
    fillEllipse(d, S, 32, 47, 22, 7, outline);
    fillEllipse(d, S, 32, 47, 21, 6, plateSide);
    fillEllipse(d, S, 32, 45.5, 20, 5.5, plateTop);
    fillEllipse(d, S, 32, 45, 16, 3.8, mixRgb(plateTop, [255, 255, 255], 0.5));

    // 蛋糕胚体（双层夹心）
    for (let y = 29; y <= 44; y += 1) {
      px(d, S, 18, y, outline);
      px(d, S, 46, y, outline);
      const isCreamLayer = y >= 35 && y <= 37;
      const col = isCreamLayer ? cream : y < 35 ? mixRgb(p1, p2, 0.3) : mixRgb(p0, p1, 0.65);
      for (let x = 19; x <= 45; x += 1) {
        const shade = x < 24 ? mixRgb(col, p3, 0.22) : x > 40 ? mixRgb(col, p0, 0.32) : col;
        px(d, S, x, y, shade);
      }
    }
    fillEllipse(d, S, 32, 44, 14, 3.5, outline);
    fillEllipse(d, S, 32, 43.5, 13, 3, mixRgb(p0, p1, 0.6));

    // 顶部蓬松奶油/糖霜淋面 + 自然滴落
    fillEllipse(d, S, 32, 29, 14.5, 5, outline);
    fillEllipse(d, S, 32, 29, 13.5, 4.2, cream);
    const drips = [21, 25, 30, 35, 40, 43];
    drips.forEach((dx, idx) => {
      const len = 3 + ((idx + input.seed) % 4);
      fillRect(d, S, dx, 30, 3, len, mixRgb(p4, cream, 0.58));
      px(d, S, dx + 1, 30 + len, mixRgb(p4, cream, 0.45));
    });
    // 顶面柔和果胶色晕
    fillEllipse(d, S, 32, 27.5, 10, 2.8, mixRgb(p2, p3, 0.38));

    // 顶饰：焦糖星环 / 莓果 / 奶油花苞
    fillEllipse(d, S, 32, 24, 5, 4, outline);
    fillEllipse(d, S, 32, 24, 4, 3, p4);
    px(d, S, 30, 23, [255, 246, 248]);

    if (input.hasRing) {
      // 焦糖星环插片
      for (let a = -8; a <= 8; a += 1) {
        const ry = Math.round(22 + Math.sin(a * 0.28) * 3 - Math.abs(a) * 0.2);
        px(d, S, 32 + a * 1.4, ry, outline);
        px(d, S, 32 + a * 1.4, ry - 1, gold);
      }
    }
    if ((input.moonCount ?? 0) > 0) {
      // 盘边迷你马卡龙/团子
      fillEllipse(d, S, 15, 45, 4, 3, outline);
      fillEllipse(d, S, 15, 44.5, 3, 2.2, p2);
      fillRect(d, S, 13, 45, 5, 1, cream);
      if ((input.moonCount ?? 0) >= 2) {
        fillEllipse(d, S, 49, 45, 3.8, 2.8, outline);
        fillEllipse(d, S, 49, 44.5, 2.8, 2, p4);
        fillRect(d, S, 47, 45, 4, 1, cream);
      }
    }
    if (input.weather === "snow" || input.weather === "fog") {
      // 细糖霜/椰蓉散点
      [[24, 26], [28, 28], [36, 26], [40, 28], [31, 25], [34, 29]].forEach(([sx, sy]) => {
        px(d, S, sx, sy, [255, 255, 255], 240);
      });
    }
    if (input.edgeMotif === "sprout" || input.edgeMotif === "bloom") {
      px(d, S, 36, 21, [94, 168, 114]);
      px(d, S, 37, 20, [132, 206, 146]);
      px(d, S, 35, 20, [156, 222, 168]);
    }
    // 金箔/星屑
    [[15, 26], [48, 24], [50, 35], [14, 34]].forEach(([sx, sy], i) => {
      px(d, S, sx, sy, i % 2 === 0 ? gold : p3, input.isHiddenReaction ? 250 : 175);
    });
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

/** 可选：手动点「精绘像素画」时调用生图 API 并做像素化降采样，需提前配好生图 API */ 
export async function generateBistroAiSprite(item: BistroCreation): Promise<{ dataUrl: string; error?: string }> {
  const kind = item.mode === "drink" ? "特调鸡尾酒玻璃杯" : "精致小蛋糕甜点瓷盘";
  const ing = item.ingredients.map(i => i.baseLabel).join("、");
  const prompt = [
    `精致复古像素艺术插画（pixel art sprite），居中单个${kind}：「${item.name}」。`,
    `元素融合：${ing}，${item.garnishLabel}，柔和配色 ${item.palette.slice(0, 4).join(" ")}。`,
    "高精细度 64-96 像素感，清晰暗色像素描边，细腻玻璃通透感/奶油层次与柔和星屑高光。",
    "纯单一平涂浅灰或深蓝背景，无文字、无水印、无边框、无人物，主体占画面约 72%。",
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
