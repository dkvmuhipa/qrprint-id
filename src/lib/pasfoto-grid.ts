import { PDFDocument } from "pdf-lib";

export type PasFotoSizeId = "2x3" | "3x4" | "4x6";
export type PasFotoPaperId = "PHOTO_4X6" | "A4";
export type PasFotoCounts = Record<PasFotoSizeId, number>;

export interface PasFotoPreset {
  id: PasFotoSizeId;
  label: string;
  widthMm: number;
  heightMm: number;
}

export interface PasFotoCropTransform {
  zoom: number; // 1.0 .. 3.0
  offsetX: number; // -1 .. +1 (fraction of pannable overflow)
  offsetY: number; // -1 .. +1
  rotation: 0 | 90 | 180 | 270;
}

export const DEFAULT_PASFOTO_CROP: PasFotoCropTransform = {
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  rotation: 0,
};

export const PASFOTO_PRESETS: Record<PasFotoSizeId, PasFotoPreset> = {
  "2x3": { id: "2x3", label: "2×3 cm", widthMm: 20, heightMm: 30 },
  "3x4": { id: "3x4", label: "3×4 cm", widthMm: 30, heightMm: 40 },
  "4x6": { id: "4x6", label: "4×6 cm", widthMm: 40, heightMm: 60 },
};

const PAPER_MM: Record<PasFotoPaperId, { w: number; h: number }> = {
  PHOTO_4X6: { w: 102, h: 152 }, // 4R photo paper
  A4: { w: 210, h: 297 },
};

const MM_TO_PT = 72 / 25.4;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function loadImageFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Gagal membaca file foto."));
    };
    img.src = url;
  });
}

function getRotatedSource(
  img: HTMLImageElement,
  rotation: 0 | 90 | 180 | 270
): { source: HTMLImageElement | HTMLCanvasElement; w: number; h: number } {
  const nw = img.naturalWidth || img.width;
  const nh = img.naturalHeight || img.height;
  if (rotation === 0) {
    return { source: img, w: nw, h: nh };
  }
  const c = document.createElement("canvas");
  const swap = rotation === 90 || rotation === 270;
  c.width = swap ? nh : nw;
  c.height = swap ? nw : nh;
  const ctx = c.getContext("2d");
  if (!ctx) return { source: img, w: nw, h: nh };

  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(img, -nw / 2, -nh / 2, nw, nh);
  return { source: c, w: c.width, h: c.height };
}

/**
 * Shared WYSIWYG crop renderer used by both the live interactive editor
 * and the 300-DPI print sheet generator so preview and print match 1:1.
 */
export function drawCroppedPasFoto(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  destX: number,
  destY: number,
  destW: number,
  destH: number,
  crop: PasFotoCropTransform = DEFAULT_PASFOTO_CROP
): { maxPanX: number; maxPanY: number } {
  const { source, w: srcW, h: srcH } = getRotatedSource(img, crop.rotation);
  const zoom = clamp(crop.zoom || 1, 1, 3);
  const baseScale = Math.max(destW / srcW, destH / srcH);
  const scale = baseScale * zoom;
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const maxPanX = Math.max(0, (drawW - destW) / 2);
  const maxPanY = Math.max(0, (drawH - destH) / 2);

  const cx = destX + destW / 2 + clamp(crop.offsetX || 0, -1, 1) * maxPanX;
  const cy = destY + destH / 2 + clamp(crop.offsetY || 0, -1, 1) * maxPanY;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.beginPath();
  ctx.rect(destX, destY, destW, destH);
  ctx.clip();
  ctx.drawImage(source, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
  ctx.restore();

  return { maxPanX, maxPanY };
}

export interface GeneratedPasFotoSheet {
  previewDataUrl: string;
  pdfFile: File;
  placedCount: number;
  requestedCount: number;
  overflowCount: number;
  maxPerSheet: number;
}

/**
 * Generates a print-ready Pas Foto grid sheet (supporting mixed 2x3, 3x4, 4x6 sizes)
 * with dashed cut borders & L-corner crop marks on 4R (PHOTO_4X6) or A4 paper.
 */
export async function generatePasFotoSheet(params: {
  sourceImage: File;
  loadedImg?: HTMLImageElement | null;
  sizeId?: PasFotoSizeId;
  count?: number;
  counts?: PasFotoCounts;
  paper: PasFotoPaperId;
  crop?: PasFotoCropTransform;
  showCutMarks?: boolean;
  highQuality?: boolean;
}): Promise<GeneratedPasFotoSheet> {
  const paper = PAPER_MM[params.paper];
  const showCutMarks = params.showCutMarks !== false;
  const highQuality = Boolean(params.highQuality);
  const crop = params.crop || DEFAULT_PASFOTO_CROP;

  const targetDpi = highQuality
    ? params.paper === "PHOTO_4X6"
      ? 600
      : 450
    : 300;
  const mmToPx = targetDpi / 25.4;

  const canvasW = Math.round(paper.w * mmToPx);
  const canvasH = Math.round(paper.h * mmToPx);
  const marginPx = Math.round(6 * mmToPx);
  const gapPx = Math.round(4.5 * mmToPx);
  const maxUsableW = canvasW - marginPx * 2;
  const maxUsableH = canvasH - marginPx * 2;

  const normalizedCounts: PasFotoCounts = params.counts
    ? {
        "4x6": Math.max(0, Math.min(40, Math.round(params.counts["4x6"] || 0))),
        "3x4": Math.max(0, Math.min(40, Math.round(params.counts["3x4"] || 0))),
        "2x3": Math.max(0, Math.min(40, Math.round(params.counts["2x3"] || 0))),
      }
    : {
        "4x6": params.sizeId === "4x6" ? Math.max(1, params.count || 1) : 0,
        "3x4": params.sizeId === "3x4" ? Math.max(1, params.count || 1) : 0,
        "2x3": params.sizeId === "2x3" ? Math.max(1, params.count || 1) : 0,
      };

  const sizeOrder: PasFotoSizeId[] = ["4x6", "3x4", "2x3"];
  const queue: Array<{ sizeId: PasFotoSizeId; w: number; h: number }> = [];
  for (const sId of sizeOrder) {
    const qty = normalizedCounts[sId];
    if (qty <= 0) continue;
    const preset = PASFOTO_PRESETS[sId];
    const w = Math.round(preset.widthMm * mmToPx);
    const h = Math.round(preset.heightMm * mmToPx);
    for (let i = 0; i < qty; i++) {
      queue.push({ sizeId: sId, w, h });
    }
  }
  if (queue.length === 0) {
    const fallback = PASFOTO_PRESETS["3x4"];
    queue.push({
      sizeId: "3x4",
      w: Math.round(fallback.widthMm * mmToPx),
      h: Math.round(fallback.heightMm * mmToPx),
    });
  }

  const img = params.loadedImg || (await loadImageFile(params.sourceImage));

  // Pre-render up to 3 cropped cell canvases (one per requested size)
  const cellCanvasMap: Partial<Record<PasFotoSizeId, HTMLCanvasElement>> = {};
  for (const sId of sizeOrder) {
    if (normalizedCounts[sId] <= 0 && !(queue.length === 1 && queue[0].sizeId === sId)) {
      continue;
    }
    const preset = PASFOTO_PRESETS[sId];
    const cellW = Math.round(preset.widthMm * mmToPx);
    const cellH = Math.round(preset.heightMm * mmToPx);
    const cellCanvas = document.createElement("canvas");
    cellCanvas.width = cellW;
    cellCanvas.height = cellH;
    const cellCtx = cellCanvas.getContext("2d");
    if (!cellCtx) throw new Error("Canvas tidak tersedia di browser ini.");
    cellCtx.fillStyle = "#ffffff";
    cellCtx.fillRect(0, 0, cellW, cellH);
    drawCroppedPasFoto(cellCtx, img, 0, 0, cellW, cellH, crop);
    cellCanvasMap[sId] = cellCanvas;
  }

  // Shelf bin-packing into centered rows
  const rows: Array<{
    items: Array<{ sizeId: PasFotoSizeId; w: number; h: number }>;
    width: number;
    height: number;
  }> = [];
  let cursorY = 0;
  let currentRow: {
    items: Array<{ sizeId: PasFotoSizeId; w: number; h: number }>;
    width: number;
    height: number;
  } | null = null;
  let placedCount = 0;

  for (const item of queue) {
    if (!currentRow) {
      if (item.h > maxUsableH || item.w > maxUsableW) continue;
      currentRow = { items: [item], width: item.w, height: item.h };
      placedCount += 1;
      continue;
    }

    const nextRowW = currentRow.width + gapPx + item.w;
    const nextRowH = Math.max(currentRow.height, item.h);
    if (nextRowW <= maxUsableW && cursorY + nextRowH <= maxUsableH) {
      currentRow.items.push(item);
      currentRow.width = nextRowW;
      currentRow.height = nextRowH;
      placedCount += 1;
    } else {
      rows.push(currentRow);
      cursorY += currentRow.height + gapPx;
      if (cursorY + item.h > maxUsableH || item.w > maxUsableW) {
        currentRow = null;
        break;
      }
      currentRow = { items: [item], width: item.w, height: item.h };
      placedCount += 1;
    }
  }
  if (currentRow) {
    rows.push(currentRow);
  }

  const canvas = document.createElement("canvas");
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas tidak tersedia di browser ini.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvasW, canvasH);

  let rowY = marginPx;
  for (const row of rows) {
    let curX = Math.round((canvasW - row.width) / 2);
    for (const item of row.items) {
      const cellCanvas = cellCanvasMap[item.sizeId];
      if (cellCanvas) {
        ctx.drawImage(cellCanvas, curX, rowY, item.w, item.h);
      }
      if (showCutMarks) {
        ctx.save();
        const strokeW = Math.max(2, Math.round(0.25 * mmToPx));
        const dashLen = Math.max(8, Math.round(1.0 * mmToPx));
        const dashGap = Math.max(6, Math.round(0.65 * mmToPx));
        const halfStroke = strokeW / 2;

        // 1. Garis tepi potong putus-putus tepat di luar area foto
        ctx.strokeStyle = "#524c46";
        ctx.lineWidth = strokeW;
        ctx.setLineDash([dashLen, dashGap]);
        ctx.strokeRect(
          curX - halfStroke,
          rowY - halfStroke,
          item.w + strokeW,
          item.h + strokeW
        );
        ctx.setLineDash([]);

        // 2. Tanda siku potong (crop marks) di 4 sudut luar sel
        const markLen = Math.round(2.2 * mmToPx);
        const markOff = Math.max(3, Math.round(0.35 * mmToPx));
        ctx.strokeStyle = "#262320";
        ctx.lineWidth = strokeW;
        ctx.beginPath();
        // Kiri atas
        ctx.moveTo(curX - markOff - markLen, rowY);
        ctx.lineTo(curX - markOff, rowY);
        ctx.moveTo(curX, rowY - markOff - markLen);
        ctx.lineTo(curX, rowY - markOff);
        // Kanan atas
        ctx.moveTo(curX + item.w + markOff, rowY);
        ctx.lineTo(curX + item.w + markOff + markLen, rowY);
        ctx.moveTo(curX + item.w, rowY - markOff - markLen);
        ctx.lineTo(curX + item.w, rowY - markOff);
        // Kiri bawah
        ctx.moveTo(curX - markOff - markLen, rowY + item.h);
        ctx.lineTo(curX - markOff, rowY + item.h);
        ctx.moveTo(curX, rowY + item.h + markOff);
        ctx.lineTo(curX, rowY + item.h + markOff + markLen);
        // Kanan bawah
        ctx.moveTo(curX + item.w + markOff, rowY + item.h);
        ctx.lineTo(curX + item.w + markOff + markLen, rowY + item.h);
        ctx.moveTo(curX + item.w, rowY + item.h + markOff);
        ctx.lineTo(curX + item.w, rowY + item.h + markOff + markLen);
        ctx.stroke();
        ctx.restore();
      }
      curX += item.w + gapPx;
    }
    rowY += row.height + gapPx;
  }

  const previewDataUrl = canvas.toDataURL("image/jpeg", 0.9);
  const imageDataUrl = highQuality
    ? canvas.toDataURL("image/png")
    : canvas.toDataURL("image/jpeg", 0.94);
  const base64 = imageDataUrl.split(",")[1] || "";
  const bin = atob(base64);
  const imageBytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    imageBytes[i] = bin.charCodeAt(i);
  }

  const descParts = sizeOrder
    .filter((sId) => normalizedCounts[sId] > 0)
    .map((sId) => `${sId}x${normalizedCounts[sId]}`);
  const fileLabel = descParts.length > 0 ? descParts.join("-") : "3x4x1";

  let pdfFile: File;
  if (highQuality) {
    // Kirim PNG lossless langsung agar Print Agent mencetak lewat .NET PrintDocument (Max Driver DPI)
    pdfFile = new File(
      [imageBytes],
      `PasFoto-${fileLabel}-${params.paper}-HQ.png`,
      { type: "image/png" }
    );
  } else {
    const pdf = await PDFDocument.create();
    const pageW = paper.w * MM_TO_PT;
    const pageH = paper.h * MM_TO_PT;
    const page = pdf.addPage([pageW, pageH]);
    const embedded = await pdf.embedJpg(imageBytes);
    page.drawImage(embedded, { x: 0, y: 0, width: pageW, height: pageH });

    const pdfBytes = await pdf.save();
    pdfFile = new File(
      [new Uint8Array(pdfBytes)],
      `PasFoto-${fileLabel}-${params.paper}.pdf`,
      { type: "application/pdf" }
    );
  }

  const requestedCount = queue.length;
  const overflowCount = Math.max(0, requestedCount - placedCount);

  return {
    previewDataUrl,
    pdfFile,
    placedCount,
    requestedCount,
    overflowCount,
    maxPerSheet: Math.max(placedCount, 1),
  };
}
