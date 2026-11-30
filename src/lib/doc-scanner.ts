export type ScanFilter = "magic" | "bw" | "gray" | "original";

export interface Point2D {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

// Order: Top-Left, Top-Right, Bottom-Right, Bottom-Left
export type QuadCorners = [Point2D, Point2D, Point2D, Point2D];

export const DEFAULT_QUAD: QuadCorners = [
  { x: 0.08, y: 0.08 },
  { x: 0.92, y: 0.08 },
  { x: 0.92, y: 0.92 },
  { x: 0.08, y: 0.92 },
];

export function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Gagal memuat gambar."));
    };
    img.src = url;
  });
}

/**
 * Solve 8x8 linear system A*x = b via Gaussian elimination with partial pivoting
 * to find homography matrix H mapping dst (u,v) -> src (sx,sy).
 */
function computeHomography(
  dstPts: [Point2D, Point2D, Point2D, Point2D],
  srcPts: [Point2D, Point2D, Point2D, Point2D]
): [number, number, number, number, number, number, number, number, number] {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const u = dstPts[i].x;
    const v = dstPts[i].y;
    const x = srcPts[i].x;
    const y = srcPts[i].y;

    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    b.push(x);

    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    b.push(y);
  }

  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(A[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(A[row][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = row;
      }
    }

    if (pivotRow !== col) {
      [A[col], A[pivotRow]] = [A[pivotRow], A[col]];
      [b[col], b[pivotRow]] = [b[pivotRow], b[col]];
    }

    const pivot = A[col][col] || 1e-12;
    for (let j = col; j < n; j++) A[col][j] /= pivot;
    b[col] /= pivot;

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = A[row][col];
      if (factor === 0) continue;
      for (let j = col; j < n; j++) {
        A[row][j] -= factor * A[col][j];
      }
      b[row] -= factor * b[col];
    }
  }

  return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

/**
 * Estimate local background luminance on a coarse 24x24 grid (taking max/brightest
 * neighborhood luminance per cell) to cleanly remove phone/hand shadows.
 */
function buildBackgroundGrid(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  gridSize = 24
): Float32Array {
  const grid = new Float32Array(gridSize * gridSize);
  const cellW = w / gridSize;
  const cellH = h / gridSize;

  for (let gy = 0; gy < gridSize; gy++) {
    const y0 = Math.floor(gy * cellH);
    const y1 = Math.min(h - 1, Math.floor((gy + 1) * cellH));
    for (let gx = 0; gx < gridSize; gx++) {
      const x0 = Math.floor(gx * cellW);
      const x1 = Math.min(w - 1, Math.floor((gx + 1) * cellW));

      // Sample 9 points in cell and pick high percentile (85th) as paper white
      const samples: number[] = [];
      const stepX = Math.max(1, Math.floor((x1 - x0) / 4));
      const stepY = Math.max(1, Math.floor((y1 - y0) / 4));
      for (let sy = y0; sy <= y1; sy += stepY) {
        for (let sx = x0; sx <= x1; sx += stepX) {
          const idx = (sy * w + sx) * 4;
          const lum =
            0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
          samples.push(lum);
        }
      }
      samples.sort((a, b) => a - b);
      const pick = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.85))] || 220;
      grid[gy * gridSize + gx] = Math.max(90, pick);
    }
  }

  // Smooth grid once (3x3 box) so transitions between cells are seamless
  const smoothed = new Float32Array(grid.length);
  for (let gy = 0; gy < gridSize; gy++) {
    for (let gx = 0; gx < gridSize; gx++) {
      let sum = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const ny = gy + dy;
          const nx = gx + dx;
          if (ny >= 0 && ny < gridSize && nx >= 0 && nx < gridSize) {
            sum += grid[ny * gridSize + nx];
            count++;
          }
        }
      }
      smoothed[gy * gridSize + gx] = sum / count;
    }
  }
  return smoothed;
}

function sampleGrid(
  grid: Float32Array,
  gridSize: number,
  uNorm: number,
  vNorm: number
): number {
  const gx = Math.max(0, Math.min(gridSize - 1.001, uNorm * (gridSize - 1)));
  const gy = Math.max(0, Math.min(gridSize - 1.001, vNorm * (gridSize - 1)));
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;

  const g00 = grid[y0 * gridSize + x0];
  const g10 = grid[y0 * gridSize + x0 + 1];
  const g01 = grid[(y0 + 1) * gridSize + x0];
  const g11 = grid[(y0 + 1) * gridSize + x0 + 1];

  return (
    g00 * (1 - fx) * (1 - fy) +
    g10 * fx * (1 - fy) +
    g01 * (1 - fx) * fy +
    g11 * fx * fy
  );
}

function applyDocumentFilter(
  imgData: ImageData,
  filter: ScanFilter
): void {
  if (filter === "original") return;

  const { data, width, height } = imgData;
  const gridSize = 24;
  const bgGrid = buildBackgroundGrid(data, width, height, gridSize);

  for (let y = 0; y < height; y++) {
    const vNorm = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      const bg = sampleGrid(bgGrid, gridSize, x / Math.max(1, width - 1), vNorm);
      const gain = 250 / bg;

      if (filter === "magic") {
        // Normalize paper white, boost ink contrast & keep stamp/pen colors vivid
        const nr = Math.min(255, r * gain);
        const ng = Math.min(255, g * gain);
        const nb = Math.min(255, b * gain);
        const lum = 0.299 * nr + 0.587 * ng + 0.114 * nb;

        if (lum > 218) {
          // Clean white paper background
          const push = (lum - 218) / 37;
          data[idx] = clampByte(nr + (255 - nr) * push * 0.85);
          data[idx + 1] = clampByte(ng + (255 - ng) * push * 0.85);
          data[idx + 2] = clampByte(nb + (255 - nb) * push * 0.85);
        } else {
          // Crisp dark text & vivid color ink
          const contrast = 1.28;
          const cr = (nr - 128) * contrast + 118;
          const cg = (ng - 128) * contrast + 118;
          const cb = (nb - 128) * contrast + 118;
          // Mild saturation boost
          const clum = 0.299 * cr + 0.587 * cg + 0.114 * cb;
          const sat = 1.2;
          data[idx] = clampByte(clum + (cr - clum) * sat);
          data[idx + 1] = clampByte(clum + (cg - clum) * sat);
          data[idx + 2] = clampByte(clum + (cb - clum) * sat);
        }
      } else if (filter === "gray") {
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) * gain;
        const val =
          lum > 215
            ? 255
            : clampByte((lum - 120) * 1.35 + 120);
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
      } else if (filter === "bw") {
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) * gain;
        // Soft-edge thresholding for crisp readable text without jaggedness
        let val: number;
        if (lum >= 195) {
          val = 255;
        } else if (lum <= 125) {
          val = Math.max(0, Math.round(lum * 0.35));
        } else {
          const t = (lum - 125) / 70;
          val = clampByte(40 + t * t * 215);
        }
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
      }
    }
  }
}

export function renderRotatedPreview(
  image: HTMLImageElement,
  rotationDeg: number,
  maxPreviewPx = 1200
): string {
  const rad = ((rotationDeg % 360) * Math.PI) / 180;
  const swap = rotationDeg % 180 !== 0;
  const rawW = swap ? image.naturalHeight : image.naturalWidth;
  const rawH = swap ? image.naturalWidth : image.naturalHeight;
  const scale = Math.min(1, maxPreviewPx / Math.max(rawW, rawH));
  const w = Math.max(1, Math.round(rawW * scale));
  const h = Math.max(1, Math.round(rawH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  ctx.translate(w / 2, h / 2);
  ctx.rotate(rad);
  const drawW = swap ? h : w;
  const drawH = swap ? w : h;
  ctx.drawImage(image, -drawW / 2, -drawH / 2, drawW, drawH);

  return canvas.toDataURL("image/jpeg", 0.85);
}

export async function renderScannedPage(params: {
  image: HTMLImageElement;
  corners: QuadCorners;
  filter: ScanFilter;
  rotationDeg: number;
  maxOutputPx?: number;
}): Promise<{ dataUrl: string; width: number; height: number }> {
  const { image, corners, filter, rotationDeg, maxOutputPx = 1400 } = params;

  // 1. Draw rotated source image onto working canvas (capped at 1600px for mobile speed)
  const rad = ((rotationDeg % 360) * Math.PI) / 180;
  const swap = rotationDeg % 180 !== 0;
  const rawW = swap ? image.naturalHeight : image.naturalWidth;
  const rawH = swap ? image.naturalWidth : image.naturalHeight;
  const srcScale = Math.min(1, 1600 / Math.max(rawW, rawH));
  const srcW = Math.max(1, Math.round(rawW * srcScale));
  const srcH = Math.max(1, Math.round(rawH * srcScale));

  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const srcCtx = srcCanvas.getContext("2d", { willReadFrequently: true });
  if (!srcCtx) throw new Error("Canvas tidak tersedia di browser.");

  srcCtx.translate(srcW / 2, srcH / 2);
  srcCtx.rotate(rad);
  const drawW = swap ? srcH : srcW;
  const drawH = swap ? srcW : srcH;
  srcCtx.drawImage(image, -drawW / 2, -drawH / 2, drawW, drawH);

  const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;

  // 2. Compute pixel coordinates of quad corners & target output dimensions
  const srcPts: [Point2D, Point2D, Point2D, Point2D] = [
    { x: corners[0].x * srcW, y: corners[0].y * srcH },
    { x: corners[1].x * srcW, y: corners[1].y * srcH },
    { x: corners[2].x * srcW, y: corners[2].y * srcH },
    { x: corners[3].x * srcW, y: corners[3].y * srcH },
  ];

  const dist = (a: Point2D, b: Point2D) =>
    Math.hypot(a.x - b.x, a.y - b.y);
  const avgW = (dist(srcPts[0], srcPts[1]) + dist(srcPts[3], srcPts[2])) / 2;
  const avgH = (dist(srcPts[0], srcPts[3]) + dist(srcPts[1], srcPts[2])) / 2;

  const outScale = Math.min(1, maxOutputPx / Math.max(1, avgW, avgH));
  const outW = Math.max(120, Math.round(avgW * outScale));
  const outH = Math.max(120, Math.round(avgH * outScale));

  const dstPts: [Point2D, Point2D, Point2D, Point2D] = [
    { x: 0, y: 0 },
    { x: outW - 1, y: 0 },
    { x: outW - 1, y: outH - 1 },
    { x: 0, y: outH - 1 },
  ];

  const H = computeHomography(dstPts, srcPts);

  const dstCanvas = document.createElement("canvas");
  dstCanvas.width = outW;
  dstCanvas.height = outH;
  const dstCtx = dstCanvas.getContext("2d", { willReadFrequently: true });
  if (!dstCtx) throw new Error("Canvas output gagal dibuat.");

  const dstImageData = dstCtx.createImageData(outW, outH);
  const dstData = dstImageData.data;

  // 3. Inverse perspective warp with bilinear sampling
  for (let v = 0; v < outH; v++) {
    const h0v = H[1] * v + H[2];
    const h3v = H[4] * v + H[5];
    const h6v = H[7] * v + H[8];

    for (let u = 0; u < outW; u++) {
      const denom = H[6] * u + h6v;
      const sx = (H[0] * u + h0v) / denom;
      const sy = (H[3] * u + h3v) / denom;

      const dstIdx = (v * outW + u) * 4;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);

      if (x0 < 0 || y0 < 0 || x0 >= srcW - 1 || y0 >= srcH - 1) {
        const cx = Math.max(0, Math.min(srcW - 1, Math.round(sx)));
        const cy = Math.max(0, Math.min(srcH - 1, Math.round(sy)));
        const sIdx = (cy * srcW + cx) * 4;
        dstData[dstIdx] = srcData[sIdx];
        dstData[dstIdx + 1] = srcData[sIdx + 1];
        dstData[dstIdx + 2] = srcData[sIdx + 2];
        dstData[dstIdx + 3] = 255;
        continue;
      }

      const fx = sx - x0;
      const fy = sy - y0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + srcW * 4;
      const i11 = i01 + 4;

      dstData[dstIdx] =
        srcData[i00] * w00 +
        srcData[i10] * w10 +
        srcData[i01] * w01 +
        srcData[i11] * w11;
      dstData[dstIdx + 1] =
        srcData[i00 + 1] * w00 +
        srcData[i10 + 1] * w10 +
        srcData[i01 + 1] * w01 +
        srcData[i11 + 1] * w11;
      dstData[dstIdx + 2] =
        srcData[i00 + 2] * w00 +
        srcData[i10 + 2] * w10 +
        srcData[i01 + 2] * w01 +
        srcData[i11 + 2] * w11;
      dstData[dstIdx + 3] = 255;
    }
  }

  // 4. Apply CamScanner-style document enhancement filter
  applyDocumentFilter(dstImageData, filter);
  dstCtx.putImageData(dstImageData, 0, 0);

  return {
    dataUrl: dstCanvas.toDataURL("image/jpeg", 0.88),
    width: outW,
    height: outH,
  };
}
