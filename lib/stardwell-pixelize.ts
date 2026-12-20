// 栖星与后续茶歇共用的像素画后处理工具：自动去背、裁切居中、降采样为锐利像素图。

export type PixelizeOptions = {
  size?: number;
  removeBackground?: boolean;
  tolerance?: number;
};

function colorDistSq(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return dr * dr + dg * dg + db * db;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith("data:")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片解码失败"));
    img.src = src;
  });
}

function sampleCornerBackground(data: Uint8ClampedArray, w: number, h: number): [number, number, number] {
  const coords: Array<[number, number]> = [
    [0, 0],
    [Math.max(0, w - 1), 0],
    [0, Math.max(0, h - 1)],
    [Math.max(0, w - 1), Math.max(0, h - 1)],
    [Math.floor(w / 2), 0],
    [Math.floor(w / 2), Math.max(0, h - 1)],
    [0, Math.floor(h / 2)],
    [Math.max(0, w - 1), Math.floor(h / 2)],
  ];
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (const [x, y] of coords) {
    const idx = (y * w + x) * 4;
    if (data[idx + 3] < 20) continue;
    r += data[idx];
    g += data[idx + 1];
    b += data[idx + 2];
    count += 1;
  }
  if (count === 0) return [0, 0, 0];
  return [Math.round(r / count), Math.round(g / count), Math.round(b / count)];
}

/**
 * 把任意位图（生图 API 输出或用户上传）去背、居中裁切并降采样为 crisp-edges 像素 PNG。
 * 通过从四边泛洪消除背景色，避免误伤主体内部的高光白色或同色系细节。
 */
export async function pixelizeDataUrlToSprite(
  dataUrl: string,
  options?: PixelizeOptions,
): Promise<string> {
  if (typeof document === "undefined") return dataUrl;
  const targetSize = Math.max(32, Math.min(128, Math.floor(options?.size ?? 96)));
  const removeBg = options?.removeBackground !== false;
  const tol = Math.max(12, Math.min(90, options?.tolerance ?? 44));
  const tolSq = tol * tol;

  const img = await loadImageElement(dataUrl);
  const workCap = 256;
  const scale = Math.min(1, workCap / Math.max(1, img.naturalWidth || img.width, img.naturalHeight || img.height));
  const sw = Math.max(16, Math.round((img.naturalWidth || img.width || workCap) * scale));
  const sh = Math.max(16, Math.round((img.naturalHeight || img.height || workCap) * scale));

  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = sw;
  srcCanvas.height = sh;
  const srcCtx = srcCanvas.getContext("2d", { willReadFrequently: true });
  if (!srcCtx) return dataUrl;
  srcCtx.drawImage(img, 0, 0, sw, sh);
  const imgData = srcCtx.getImageData(0, 0, sw, sh);
  const px = imgData.data;

  // 检测是否已自带透明通道
  let transparentPixels = 0;
  for (let i = 3; i < px.length; i += 4) {
    if (px[i] < 40) transparentPixels += 1;
  }
  const alreadyTransparent = transparentPixels > sw * sh * 0.08;

  if (removeBg && !alreadyTransparent) {
    const [br, bg, bb] = sampleCornerBackground(px, sw, sh);
    const visited = new Uint8Array(sw * sh);
    const queue = new Int32Array(sw * sh);
    let head = 0;
    let tail = 0;

    const pushIfMatch = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= sw || y >= sh) return;
      const pos = y * sw + x;
      if (visited[pos]) return;
      const idx = pos * 4;
      if (px[idx + 3] < 20 || colorDistSq(px[idx], px[idx + 1], px[idx + 2], br, bg, bb) <= tolSq) {
        visited[pos] = 1;
        queue[tail] = pos;
        tail += 1;
      }
    };

    for (let x = 0; x < sw; x += 1) {
      pushIfMatch(x, 0);
      pushIfMatch(x, sh - 1);
    }
    for (let y = 0; y < sh; y += 1) {
      pushIfMatch(0, y);
      pushIfMatch(sw - 1, y);
    }

    while (head < tail) {
      const pos = queue[head];
      head += 1;
      const x = pos % sw;
      const y = (pos - x) / sw;
      px[pos * 4 + 3] = 0;
      pushIfMatch(x + 1, y);
      pushIfMatch(x - 1, y);
      pushIfMatch(x, y + 1);
      pushIfMatch(x, y - 1);
    }

    // 轻度去除 1px 背景残留羽化边
    for (let y = 1; y < sh - 1; y += 1) {
      for (let x = 1; x < sw - 1; x += 1) {
        const pos = y * sw + x;
        const idx = pos * 4;
        if (px[idx + 3] === 0) continue;
        const nearClear =
          px[((y - 1) * sw + x) * 4 + 3] === 0
          || px[((y + 1) * sw + x) * 4 + 3] === 0
          || px[(y * sw + (x - 1)) * 4 + 3] === 0
          || px[(y * sw + (x + 1)) * 4 + 3] === 0;
        if (nearClear && colorDistSq(px[idx], px[idx + 1], px[idx + 2], br, bg, bb) <= tolSq * 1.65) {
          px[idx + 3] = 0;
        }
      }
    }

    srcCtx.putImageData(imgData, 0, 0);
  }

  // 查找主体包围盒
  let minX = sw;
  let minY = sh;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < sh; y += 1) {
    for (let x = 0; x < sw; x += 1) {
      if (px[(y * sw + x) * 4 + 3] > 60) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) {
    minX = 0;
    minY = 0;
    maxX = sw - 1;
    maxY = sh - 1;
  }

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const outCanvas = document.createElement("canvas");
  outCanvas.width = targetSize;
  outCanvas.height = targetSize;
  const outCtx = outCanvas.getContext("2d", { willReadFrequently: true });
  if (!outCtx) return dataUrl;

  const pad = Math.max(4, Math.round(targetSize * 0.1));
  const fit = Math.min((targetSize - pad * 2) / bw, (targetSize - pad * 2) / bh);
  const dw = Math.max(1, Math.round(bw * fit));
  const dh = Math.max(1, Math.round(bh * fit));
  const dx = Math.floor((targetSize - dw) / 2);
  const dy = Math.floor((targetSize - dh) / 2);

  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = "high";
  outCtx.clearRect(0, 0, targetSize, targetSize);
  outCtx.drawImage(srcCanvas, minX, minY, bw, bh, dx, dy, dw, dh);

  // 量化 Alpha 并做轻度色阶收束，强化像素画利落质感
  const outImg = outCtx.getImageData(0, 0, targetSize, targetSize);
  const outPx = outImg.data;
  for (let i = 0; i < outPx.length; i += 4) {
    if (outPx[i + 3] < 110) {
      outPx[i + 3] = 0;
      continue;
    }
    outPx[i + 3] = 255;
    outPx[i] = Math.min(255, Math.round(outPx[i] / 12) * 12);
    outPx[i + 1] = Math.min(255, Math.round(outPx[i + 1] / 12) * 12);
    outPx[i + 2] = Math.min(255, Math.round(outPx[i + 2] / 12) * 12);
  }
  outCtx.putImageData(outImg, 0, 0);
  return outCanvas.toDataURL("image/png");
}
