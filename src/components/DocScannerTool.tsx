"use client";

import { useRef, useState } from "react";
import { PDFDocument } from "pdf-lib";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Download,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Plus,
  RotateCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  DEFAULT_QUAD,
  loadImageFromFile,
  renderRotatedPreview,
  renderScannedPage,
  type QuadCorners,
  type ScanFilter,
} from "@/lib/doc-scanner";

interface ScannedPageItem {
  id: string;
  dataUrl: string;
  width: number;
  height: number;
  filter: ScanFilter;
}

interface DocScannerToolProps {
  onStatus: (msg: { type: "ok" | "err"; text: string } | null) => void;
}

const FILTER_OPTIONS: Array<{
  id: ScanFilter;
  label: string;
  hint: string;
}> = [
  { id: "magic", label: "Warna Cerah", hint: "Hapus bayangan + warna jelas" },
  { id: "bw", label: "Hitam Putih", hint: "Teks pekat hemat tinta" },
  { id: "gray", label: "Abu-abu", hint: "Bersih & netral" },
  { id: "original", label: "Asli", hint: "Tanpa ubah warna" },
];

function triggerPdfDownload(bytes: Uint8Array, filename: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DocScannerTool({ onStatus }: DocScannerToolProps) {
  const [draftImage, setDraftImage] = useState<HTMLImageElement | null>(null);
  const [draftPreviewUrl, setDraftPreviewUrl] = useState<string | null>(null);
  const [corners, setCorners] = useState<QuadCorners>(DEFAULT_QUAD);
  const [rotationDeg, setRotationDeg] = useState<number>(0);
  const [filter, setFilter] = useState<ScanFilter>("magic");
  const [stepMode, setStepMode] = useState<"crop" | "enhance">("crop");
  const [processedPage, setProcessedPage] = useState<{
    dataUrl: string;
    width: number;
    height: number;
  } | null>(null);

  const [scannedPages, setScannedPages] = useState<ScannedPageItem[]>([]);
  const [paperSize, setPaperSize] = useState<"A4" | "F4">("A4");
  const [busy, setBusy] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const draggingIdxRef = useRef<number | null>(null);

  async function handleSelectPhoto(fileList: FileList | null) {
    const f = fileList?.[0];
    if (!f) return;
    onStatus(null);
    setBusy(true);
    try {
      const img = await loadImageFromFile(f);
      const preview = renderRotatedPreview(img, 0, 1200);
      setDraftImage(img);
      setDraftPreviewUrl(preview);
      setRotationDeg(0);
      setCorners(DEFAULT_QUAD);
      setFilter("magic");
      setProcessedPage(null);
      setStepMode("crop");
    } catch {
      onStatus({
        type: "err",
        text: "Gagal membaca foto. Pastikan format JPG, PNG, atau WEBP.",
      });
    } finally {
      setBusy(false);
    }
  }

  function handleRotate90() {
    if (!draftImage) return;
    const nextRot = (rotationDeg + 90) % 360;
    setRotationDeg(nextRot);
    setDraftPreviewUrl(renderRotatedPreview(draftImage, nextRot, 1200));
    setCorners(DEFAULT_QUAD);
  }

  function updateCornerFromPointer(clientX: number, clientY: number) {
    const idx = draggingIdxRef.current;
    const el = containerRef.current;
    if (idx === null || !el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = Math.max(0.01, Math.min(0.99, (clientX - rect.left) / rect.width));
    const ny = Math.max(0.01, Math.min(0.99, (clientY - rect.top) / rect.height));

    setCorners((prev) => {
      const next: QuadCorners = [
        { ...prev[0] },
        { ...prev[1] },
        { ...prev[2] },
        { ...prev[3] },
      ];
      next[idx] = { x: nx, y: ny };
      return next;
    });
  }

  async function runPerspectiveWarp(targetFilter: ScanFilter) {
    if (!draftImage) return;
    setBusy(true);
    onStatus(null);
    try {
      // Yield 1 frame so spinner renders smoothly on mobile
      await new Promise((r) => setTimeout(r, 20));
      const res = await renderScannedPage({
        image: draftImage,
        corners,
        filter: targetFilter,
        rotationDeg,
      });
      setProcessedPage(res);
      setStepMode("enhance");
    } catch {
      onStatus({
        type: "err",
        text: "Gagal meluruskan dokumen. Coba atur ulang 4 sudutnya.",
      });
    } finally {
      setBusy(false);
    }
  }

  function handleSavePage() {
    if (!processedPage) return;
    setScannedPages((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        dataUrl: processedPage.dataUrl,
        width: processedPage.width,
        height: processedPage.height,
        filter,
      },
    ]);
    setDraftImage(null);
    setDraftPreviewUrl(null);
    setProcessedPage(null);
    setStepMode("crop");
  }

  function moveScannedPage(idx: number, dir: -1 | 1) {
    setScannedPages((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  }

  async function handleExportPdf() {
    if (scannedPages.length === 0) return;
    setBusy(true);
    onStatus(null);
    try {
      const doc = await PDFDocument.create();
      const pageW = 595.28;
      const pageH = paperSize === "F4" ? 935.43 : 841.89;
      const margin = 18;
      const maxW = pageW - margin * 2;
      const maxH = pageH - margin * 2;

      for (const p of scannedPages) {
        const resp = await fetch(p.dataUrl);
        const bytes = await resp.arrayBuffer();
        const embedded = await doc.embedJpg(bytes);
        const scale = Math.min(maxW / embedded.width, maxH / embedded.height);
        const drawW = embedded.width * scale;
        const drawH = embedded.height * scale;
        const page = doc.addPage([pageW, pageH]);
        page.drawImage(embedded, {
          x: (pageW - drawW) / 2,
          y: (pageH - drawH) / 2,
          width: drawW,
          height: drawH,
        });
      }

      const out = await doc.save();
      triggerPdfDownload(out, `ngeprint-scan-${paperSize.toLowerCase()}-${Date.now()}.pdf`);
      onStatus({
        type: "ok",
        text: `PDF hasil scan (${scannedPages.length} halaman ${paperSize}) berhasil dibuat dan siap dicetak!`,
      });
    } catch {
      onStatus({
        type: "err",
        text: "Gagal menyusun PDF hasil scan.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Step 1 / 2: Draft Capture, 4-Corner Crop & Enhance */}
      {!draftImage ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#d9381e]/35 bg-[#fdfbf7] px-4 py-7 text-center transition-colors hover:border-[#d9381e] hover:bg-[#d9381e]/5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#d9381e] text-white">
              <Camera className="h-5 w-5" strokeWidth={1.7} />
            </div>
            <p className="mt-3 text-sm font-semibold text-[#1f1b16]">
              Buka Kamera HP
            </p>
            <p className="mt-0.5 text-xs text-[#7b7266]">
              Foto kertas/buku langsung dari kamera belakang
            </p>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => {
                handleSelectPhoto(e.target.files);
                e.target.value = "";
              }}
              className="hidden"
            />
          </label>

          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#1f1b16]/20 bg-[#f7f4ee]/70 px-4 py-7 text-center transition-colors hover:border-[#1f1b16]/45">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#1f1b16] text-white">
              <ImageIcon className="h-5 w-5" strokeWidth={1.7} />
            </div>
            <p className="mt-3 text-sm font-semibold text-[#1f1b16]">
              Pilih Foto dari Galeri
            </p>
            <p className="mt-0.5 text-xs text-[#7b7266]">
              Luruskan foto dokumen miring &amp; hapus bayangan
            </p>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => {
                handleSelectPhoto(e.target.files);
                e.target.value = "";
              }}
              className="hidden"
            />
          </label>
        </div>
      ) : stepMode === "crop" && draftPreviewUrl ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[#1f1b16]">
                Geser 4 titik sudut ke pojok kertas dokumen
              </p>
              <p className="text-[11px] text-[#7b7266]">
                Otomatis diluruskan seperti hasil mesin scanner
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleRotate90}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-[#1f1b16]/15 bg-white px-2.5 text-[11px] font-medium text-[#1f1b16] hover:bg-[#f7f4ee]"
              >
                <RotateCw className="h-3.5 w-3.5" />
                <span>Putar 90°</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setCorners([
                    { x: 0.02, y: 0.02 },
                    { x: 0.98, y: 0.02 },
                    { x: 0.98, y: 0.98 },
                    { x: 0.02, y: 0.98 },
                  ])
                }
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-[#1f1b16]/15 bg-white px-2.5 text-[11px] font-medium text-[#1f1b16] hover:bg-[#f7f4ee]"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Penuh</span>
              </button>
            </div>
          </div>

          <div className="flex justify-center rounded-xl border border-[#1f1b16]/12 bg-[#161513] p-3">
            <div
              ref={containerRef}
              onPointerMove={(e) => {
                if (draggingIdxRef.current !== null) {
                  e.preventDefault();
                  updateCornerFromPointer(e.clientX, e.clientY);
                }
              }}
              onPointerUp={() => {
                draggingIdxRef.current = null;
              }}
              onPointerCancel={() => {
                draggingIdxRef.current = null;
              }}
              className="relative inline-block max-h-[60vh] select-none touch-none overflow-hidden"
            >
              <img
                src={draftPreviewUrl}
                alt="Atur sudut dokumen"
                draggable={false}
                className="block max-h-[60vh] w-auto max-w-full object-contain"
              />

              {/* Polygon Line Overlay */}
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 h-full w-full"
              >
                <polygon
                  points={corners
                    .map((p) => `${p.x * 100},${p.y * 100}`)
                    .join(" ")}
                  fill="rgba(217, 56, 30, 0.12)"
                  stroke="#d9381e"
                  strokeWidth="0.7"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>

              {/* 4 Draggable Corner Handles */}
              {corners.map((pt, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Sudut ${idx + 1}`}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    draggingIdxRef.current = idx;
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    if (draggingIdxRef.current === idx) {
                      e.preventDefault();
                      updateCornerFromPointer(e.clientX, e.clientY);
                    }
                  }}
                  onPointerUp={() => {
                    draggingIdxRef.current = null;
                  }}
                  style={{
                    left: `${pt.x * 100}%`,
                    top: `${pt.y * 100}%`,
                  }}
                  className="absolute z-10 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center rounded-full border-2 border-white bg-[#d9381e] shadow-md active:cursor-grabbing active:scale-110"
                >
                  <span className="h-2 w-2 rounded-full bg-white" />
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setDraftImage(null);
                setDraftPreviewUrl(null);
              }}
              className="h-10 cursor-pointer rounded-lg border border-[#1f1b16]/15 bg-white px-4 text-xs font-medium text-[#5e554a] hover:text-[#1f1b16]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => runPerspectiveWarp(filter)}
              className="btn-action inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#d9381e] px-5 text-xs font-medium text-white hover:bg-[#be2e17] disabled:opacity-60"
            >
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Meluruskan &amp; membersihkan...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Luruskan &amp; Proses →</span>
                </>
              )}
            </button>
          </div>
        </div>
      ) : (
        /* Step 2: Filter & Preview Result */
        processedPage && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#1f1b16]">
                Pilih filter dokumen &amp; cek kejernihan teks
              </p>
              <span className="font-mono-num text-[11px] text-[#7b7266]">
                {processedPage.width} × {processedPage.height} px
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {FILTER_OPTIONS.map((opt) => {
                const active = filter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setFilter(opt.id);
                      runPerspectiveWarp(opt.id);
                    }}
                    className={`cursor-pointer rounded-lg border p-2.5 text-left transition-colors ${
                      active
                        ? "border-[#d9381e] bg-[#d9381e]/8 ring-1 ring-[#d9381e]"
                        : "border-[#1f1b16]/12 bg-white hover:bg-[#f7f4ee]"
                    }`}
                  >
                    <p className="text-xs font-semibold text-[#1f1b16]">
                      {opt.label}
                    </p>
                    <p className="mt-0.5 text-[10px] text-[#7b7266]">
                      {opt.hint}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="relative flex justify-center rounded-xl border border-[#1f1b16]/12 bg-[#e9e4db] p-3">
              {busy && (
                <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-white/60 backdrop-blur-[1px]">
                  <Loader2 className="h-6 w-6 animate-spin text-[#d9381e]" />
                </div>
              )}
              <img
                src={processedPage.dataUrl}
                alt="Hasil scan dokumen"
                className="max-h-[55vh] rounded border border-[#1f1b16]/10 bg-white object-contain shadow-sm"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setStepMode("crop")}
                className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-[#1f1b16]/15 bg-white px-4 text-xs font-medium text-[#1f1b16] hover:bg-[#f7f4ee]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Ubah Sudut</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleSavePage}
                className="btn-action inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#16a34a] px-5 text-xs font-medium text-white hover:bg-[#15803d] disabled:opacity-60"
              >
                <Check className="h-4 w-4" />
                <span>Simpan Halaman {scannedPages.length + 1}</span>
              </button>
            </div>
          </div>
        )
      )}

      {/* Saved Scanned Pages Queue -> Export PDF */}
      {scannedPages.length > 0 && !draftImage && (
        <div className="rounded-xl border border-[#1f1b16]/12 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[#1f1b16]">
                Halaman terscan ({scannedPages.length} halaman)
              </p>
              <p className="text-[11px] text-[#7b7266]">
                Atur urutan atau tambah halaman lain sebelum unduh PDF
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              {(["A4", "F4"] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setPaperSize(sz)}
                  className={`h-8 cursor-pointer rounded-lg border px-2.5 text-[11px] font-medium ${
                    paperSize === sz
                      ? "border-[#1f1b16] bg-[#1f1b16] text-white"
                      : "border-[#1f1b16]/15 bg-[#f7f4ee] text-[#1f1b16]"
                  }`}
                >
                  {sz === "F4" ? "F4 Folio" : "A4"}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {scannedPages.map((p, idx) => (
              <div
                key={p.id}
                className="overflow-hidden rounded-lg border border-[#1f1b16]/12 bg-[#f7f4ee]"
              >
                <div className="relative aspect-[3/4] bg-white p-1.5">
                  <img
                    src={p.dataUrl}
                    alt={`Halaman ${idx + 1}`}
                    className="h-full w-full object-contain"
                  />
                  <span className="font-mono-num absolute top-2 left-2 rounded bg-[#1f1b16]/80 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    Hal {idx + 1}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-[#1f1b16]/8 px-2 py-1.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveScannedPage(idx, -1)}
                      className="cursor-pointer rounded p-1 text-[#5e554a] hover:bg-white disabled:opacity-30"
                      title="Geser ke kiri"
                    >
                      <ArrowLeft className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === scannedPages.length - 1}
                      onClick={() => moveScannedPage(idx, 1)}
                      className="cursor-pointer rounded p-1 text-[#5e554a] hover:bg-white disabled:opacity-30"
                      title="Geser ke kanan"
                    >
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setScannedPages((prev) =>
                        prev.filter((_, i) => i !== idx)
                      )
                    }
                    className="cursor-pointer rounded p-1 text-[#7b7266] hover:text-[#dc2626]"
                    title="Hapus halaman"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}

            {/* Quick Add Page Card */}
            <label className="flex aspect-[3/4] cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-[#1f1b16]/15 bg-[#fdfbf7] p-3 text-center hover:border-[#d9381e]">
              <Plus className="h-5 w-5 text-[#d9381e]" />
              <span className="mt-1.5 text-[11px] font-medium text-[#1f1b16]">
                Tambah Halaman
              </span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => {
                  handleSelectPhoto(e.target.files);
                  e.target.value = "";
                }}
                className="hidden"
              />
            </label>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleExportPdf}
            className="btn-action mt-4 inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#d9381e] px-4 text-xs font-medium text-white hover:bg-[#be2e17] disabled:opacity-50"
          >
            <Download className="h-4 w-4" strokeWidth={1.7} />
            <span>
              {busy
                ? "Menyusun PDF..."
                : `Unduh PDF Hasil Scan (${scannedPages.length} Hal · ${paperSize})`}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
