"use client";

import { useState } from "react";
import {
  Bluetooth,
  Copy,
  Download,
  Printer,
  QrCode,
  Receipt,
  Share2,
  Smartphone,
} from "lucide-react";
import { formatRupiah } from "@/lib/utils";
import { formatOpenDaysLabel, getShopTimeZoneShortLabel } from "@/lib/shop-hours";
import {
  downloadShopStoryCardPng,
  POSTER_THEMES,
  type PosterThemeId,
} from "./helpers";
import type { ShopInfo } from "./types";

const STORY_HEADLINE_PRESETS = [
  "Kirim File dari Kos, Tinggal Ambil!",
  "Ngeprint Tanpa Antre & Bebas Virus!",
  "Scan QR, Upload PDF/Word, Bayar QRIS!",
] as const;

interface QrTabProps {
  shop: ShopInfo;
  qrImage: string;
  qrUrl: string;
  posterSize: "A5" | "A4";
  posterTheme: PosterThemeId;
  downloadingPoster: boolean;
  printingThermal: boolean;
  thermalMsg: { type: "ok" | "err"; text: string } | null;
  copiedText: string | null;
  onSetPosterSize: (sz: "A5" | "A4") => void;
  onSetPosterTheme: (theme: PosterThemeId) => void;
  onDownloadPosterPng: () => void;
  onCopyUrl: (url: string, key: string) => void;
  onPrintMiniQr58mm: () => void;
  onPrintMiniQrBluetooth: () => void;
  onPrintMiniQrRawBt: () => void;
}

export function QrTab({
  shop,
  qrImage,
  qrUrl,
  posterSize,
  posterTheme,
  downloadingPoster,
  printingThermal,
  thermalMsg,
  copiedText,
  onSetPosterSize,
  onSetPosterTheme,
  onDownloadPosterPng,
  onCopyUrl,
  onPrintMiniQr58mm,
  onPrintMiniQrBluetooth,
  onPrintMiniQrRawBt,
}: QrTabProps) {
  const [cardMode, setCardMode] = useState<"poster" | "story">("poster");
  const [storyHeadline, setStoryHeadline] = useState<string>(
    STORY_HEADLINE_PRESETS[0]
  );
  const [downloadingStory, setDownloadingStory] = useState(false);

  const theme = POSTER_THEMES[posterTheme] || POSTER_THEMES.vermilion;
  const cleanUrl = qrUrl.replace(/^https?:\/\//, "");
  const effectiveHeadline =
    storyHeadline.trim() || STORY_HEADLINE_PRESETS[0];

  async function handleDownloadStoryCardPng() {
    if (!qrImage) return;
    setDownloadingStory(true);
    try {
      await downloadShopStoryCardPng({
        shop,
        qrImage,
        qrUrl,
        theme: posterTheme,
        headline: storyHeadline,
      });
    } finally {
      setDownloadingStory(false);
    }
  }

  const themePickerControl = (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#171717]/8 bg-[#fafafa] px-3 py-2 text-xs">
      <span className="text-[#525252]">Tema warna desain</span>
      <div className="flex flex-wrap gap-1.5">
        {Object.values(POSTER_THEMES).map((th) => (
          <button
            key={th.id}
            type="button"
            onClick={() => onSetPosterTheme(th.id)}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ${
              posterTheme === th.id
                ? "bg-[#171717] text-white"
                : "border border-[#171717]/12 bg-white text-[#525252] hover:text-[#171717]"
            }`}
          >
            <span
              style={{ backgroundColor: th.swatch }}
              className="h-2.5 w-2.5 rounded-full"
            />
            <span>{th.label}</span>
          </button>
        ))}
      </div>
    </div>
  );

  const sharePromoBox = (
    <div className="min-w-0 overflow-hidden rounded-xl border border-[#16a34a]/20 bg-[#f0fdf4] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-[#171717]">
          Promosi &quot;Pesan dari Kos, Tinggal Ambil&quot;
        </p>
        <span className="shrink-0 rounded border border-[#16a34a]/20 bg-white px-2 py-0.5 text-[10px] font-medium text-[#15803d]">
          WA &amp; Bio IG
        </span>
      </div>
      <p className="mt-1 text-[11px] text-[#525252]">
        Bagikan link ini ke Bio Instagram, Google Maps, atau Status WA supaya
        pelanggan bisa kirim PDF &amp; bayar QRIS dari kos/kampus, lalu tinggal
        ambil hasil cetakan tanpa antre!
      </p>
      <div className="mt-2.5 grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
        <button
          type="button"
          onClick={() => {
            const bioText = `Cetak PDF/Foto tanpa antre di ${shop.name}! Upload dari HP & bayar QRIS, tinggal ambil 👉 ${qrUrl}`;
            onCopyUrl(bioText, "promo_bio");
          }}
          className="btn-action inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#171717]/15 bg-white px-2.5 text-[11px] font-medium text-[#171717] hover:bg-[#f4f4f5]"
        >
          <Copy className="h-3 w-3" strokeWidth={1.5} />
          <span>
            {copiedText === "promo_bio"
              ? "Teks Tersalin!"
              : "Salin Teks Bio IG/WA"}
          </span>
        </button>
        <a
          href={`https://wa.me/?text=${encodeURIComponent(
            `Mau ngeprint di ${shop.name} tanpa antre? Kirim file PDF/foto & bayar QRIS dari HP sekarang, tinggal ambil hasil cetakannya di toko:\n${qrUrl}`
          )}`}
          target="_blank"
          rel="noreferrer"
          className="btn-action inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-[#16a34a] px-2.5 text-[11px] font-medium text-white hover:bg-[#15803d]"
        >
          <Share2 className="h-3 w-3" strokeWidth={1.5} />
          <span>Bagikan ke WA</span>
        </a>
      </div>
      {cardMode === "poster" && (
        <button
          type="button"
          onClick={() => setCardMode("story")}
          className="btn-action mt-2 inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#16a34a]/25 bg-white px-3 text-[11px] font-medium text-[#15803d] hover:bg-[#dcfce7]/60"
        >
          <Smartphone className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>Buat Kartu IG Story / Status WA (9:16)</span>
        </button>
      )}
    </div>
  );

  return (
    <div className="min-w-0 space-y-4">
      {/* Mode Switcher */}
      <div className="no-print inline-flex max-w-full flex-wrap gap-1.5 rounded-xl border border-[#171717]/10 bg-white p-1">
        <button
          type="button"
          onClick={() => setCardMode("poster")}
          className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
            cardMode === "poster"
              ? "bg-[#171717] text-white"
              : "text-[#525252] hover:bg-[#f4f4f5] hover:text-[#171717]"
          }`}
        >
          <QrCode className="h-3.5 w-3.5" strokeWidth={1.6} />
          <span>Poster Standee Meja (A5 / A4)</span>
        </button>
        <button
          type="button"
          onClick={() => setCardMode("story")}
          className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
            cardMode === "story"
              ? "bg-[#171717] text-white"
              : "text-[#525252] hover:bg-[#f4f4f5] hover:text-[#171717]"
          }`}
        >
          <Smartphone className="h-3.5 w-3.5" strokeWidth={1.6} />
          <span>Kartu IG Story / Status WA (9:16)</span>
        </button>
      </div>

      {cardMode === "poster" ? (
        <div className="grid min-w-0 gap-6 md:grid-cols-12">
          {/* Live Styled Poster Preview */}
          <div
            style={{ backgroundColor: theme.bg }}
            className="print-poster relative min-w-0 w-full overflow-hidden rounded-2xl border border-[#171717]/15 shadow-sm md:col-span-6"
          >
            {/* Top Accent Bar */}
            <div
              style={{ backgroundColor: theme.headerAccent }}
              className="h-1.5 w-full"
            />

            {/* Colored Header Banner */}
            <div
              style={{ backgroundColor: theme.headerBg }}
              className="px-4 pt-5 pb-14 text-center text-white sm:px-6"
            >
              <span
                style={{ backgroundColor: theme.headerAccent }}
                className="inline-block rounded-full px-3 py-1 font-mono-num text-[10px] font-semibold tracking-wider text-white uppercase"
              >
                Ngeprint · Cetak Mandiri Tanpa Antre
              </span>
              <h2 className="mt-2.5 text-xl font-bold tracking-tight text-white">
                {shop.name}
              </h2>
              <p className="mt-0.5 text-[11px] text-white/75">{shop.address}</p>
            </div>

            {/* Floating Hero QR Card */}
            <div className="px-4 pb-5 sm:px-6 sm:pb-6">
              <div className="-mt-10 mx-auto max-w-[260px] rounded-2xl border border-black/8 bg-white p-4 text-center shadow-lg">
                {qrImage && (
                  <div className="relative mx-auto inline-block p-2.5">
                    <span
                      style={{ borderColor: theme.primary }}
                      className="absolute top-0 left-0 h-4 w-4 rounded-tl-md border-t-[3px] border-l-[3px]"
                    />
                    <span
                      style={{ borderColor: theme.primary }}
                      className="absolute top-0 right-0 h-4 w-4 rounded-tr-md border-t-[3px] border-r-[3px]"
                    />
                    <span
                      style={{ borderColor: theme.primary }}
                      className="absolute bottom-0 left-0 h-4 w-4 rounded-bl-md border-b-[3px] border-l-[3px]"
                    />
                    <span
                      style={{ borderColor: theme.primary }}
                      className="absolute right-0 bottom-0 h-4 w-4 rounded-br-md border-r-[3px] border-b-[3px]"
                    />
                    <img
                      src={qrImage}
                      alt={`QR ${shop.name}`}
                      className="h-44 w-44 max-w-full"
                    />
                  </div>
                )}
                <div
                  style={{ backgroundColor: theme.primary }}
                  className="mt-2 inline-block rounded-full px-4 py-1 text-[10px] font-bold tracking-wider text-white uppercase"
                >
                  Scan QR Untuk Cetak
                </div>
              </div>

              {/* 3-Step Mini Cards */}
              <div className="mt-4 grid grid-cols-3 gap-1.5 text-center sm:gap-2">
                {[
                  { num: "1", color: theme.primary, title: "Scan & Upload" },
                  { num: "2", color: theme.secondary, title: "Bayar QRIS" },
                  { num: "3", color: theme.tertiary, title: "Langsung Jadi" },
                ].map((st) => (
                  <div
                    key={st.num}
                    className="min-w-0 rounded-xl border border-black/6 bg-white p-2 shadow-2xs sm:p-2.5"
                  >
                    <span
                      style={{ backgroundColor: st.color }}
                      className="mx-auto flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white"
                    >
                      {st.num}
                    </span>
                    <p
                      style={{ color: theme.ink }}
                      className="mt-1.5 text-[10px] leading-tight font-semibold sm:text-[11px]"
                    >
                      {st.title}
                    </p>
                  </div>
                ))}
              </div>

              {/* 2-Column Color Tariff Cards */}
              <div className="mt-3 grid grid-cols-2 gap-2.5 text-center">
                <div
                  style={{ backgroundColor: theme.tariffBg }}
                  className="rounded-xl p-3 text-white"
                >
                  <p className="text-[9px] font-semibold tracking-wider text-white/70 uppercase">
                    Hitam Putih (A4)
                  </p>
                  <p className="font-mono-num mt-0.5 text-base font-bold">
                    {formatRupiah(shop.bwPrice)}
                  </p>
                  <p className="text-[9px] text-white/65">per lembar</p>
                </div>
                <div
                  style={{ backgroundColor: theme.tariffAccentBg }}
                  className="rounded-xl p-3 text-white"
                >
                  <p className="text-[9px] font-semibold tracking-wider text-white/85 uppercase">
                    Full Warna (A4)
                  </p>
                  <p className="font-mono-num mt-0.5 text-base font-bold">
                    {formatRupiah(shop.colorPrice)}
                  </p>
                  <p className="text-[9px] text-white/80">per lembar</p>
                </div>
              </div>

              {/* Trust Banner */}
              <div
                style={{
                  backgroundColor: theme.trustBg,
                  color: theme.trustText,
                }}
                className="mt-3 rounded-lg px-3 py-1.5 text-center text-[10px] font-semibold"
              >
                ✓ Privasi 100% Terjaga — File otomatis terhapus setelah dicetak
              </div>

              <p
                style={{ color: theme.muted }}
                className="font-mono-num mt-2.5 truncate text-center text-[10px]"
              >
                {cleanUrl}
              </p>
            </div>
          </div>

          {/* Right Control Panel */}
          <div className="no-print min-w-0 w-full space-y-4 rounded-xl border border-[#171717]/8 bg-white p-4 sm:p-6 md:col-span-6">
            <h3 className="text-base font-medium text-[#171717]">
              Poster QR Siap Cetak (Full Color)
            </h3>
            <p className="text-xs leading-relaxed text-[#525252]">
              Pilih tema warna dan ukuran kertas (A5 Meja atau A4 Dinding), lalu
              unduh file PNG resolusi tinggi yang sudah lengkap dengan desain,
              panduan 3 langkah, dan tarif cetak toko Anda.
            </p>

            <div className="min-w-0 overflow-hidden rounded-lg border border-[#171717]/8 bg-[#fafafa] p-3.5">
              <p className="text-xs text-[#737373]">
                Tautan langsung portal pelanggan
              </p>
              <div className="mt-1.5 flex min-w-0 items-center justify-between gap-2">
                <code className="font-mono-num min-w-0 flex-1 truncate text-xs text-[#171717]">
                  {qrUrl}
                </code>
                <button
                  onClick={() => onCopyUrl(qrUrl, "url")}
                  className="shrink-0 cursor-pointer rounded-md bg-[#171717] px-2.5 py-1 text-xs font-medium text-white"
                >
                  {copiedText === "url" ? "Tersalin" : "Salin"}
                </button>
              </div>
            </div>

            <div className="space-y-3 pt-1">
              {themePickerControl}

              {/* Size Picker */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#171717]/8 bg-[#fafafa] px-3 py-2 text-xs">
                <span className="text-[#525252]">Ukuran poster unduhan</span>
                <div className="flex gap-1.5">
                  {(["A5", "A4"] as const).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => onSetPosterSize(sz)}
                      className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium ${
                        posterSize === sz
                          ? "bg-[#171717] text-white"
                          : "border border-[#171717]/12 bg-white text-[#525252] hover:text-[#171717]"
                      }`}
                    >
                      {sz === "A5" ? "A5 Meja" : "A4 Dinding"}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={downloadingPoster || !qrImage}
                onClick={onDownloadPosterPng}
                className="btn-action inline-flex h-auto min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#d9381e] px-3 py-2 text-center text-xs leading-snug font-medium whitespace-normal text-white hover:bg-[#be2e17] disabled:opacity-50"
              >
                <Download className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>
                  {downloadingPoster
                    ? "Menyiapkan poster resolusi tinggi..."
                    : `Unduh Poster Standee (${theme.label} · ${posterSize} PNG)`}
                </span>
              </button>

              <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2 sm:gap-2.5">
                {qrImage && (
                  <a
                    href={qrImage}
                    download={`QR-${shop.shopCode}.png`}
                    className="btn-action inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#171717]/15 bg-white px-2 text-xs font-medium text-[#171717] hover:bg-[#f4f4f5]"
                  >
                    <QrCode className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>Unduh QR saja</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="btn-action inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#171717]/15 bg-white px-2 text-xs font-medium text-[#171717] hover:bg-[#f4f4f5]"
                >
                  <Printer className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>Cetak Poster A4/A5</span>
                </button>
              </div>

              {/* Mini QR Thermal 58mm (Bluetooth / USB) */}
              <div className="min-w-0 rounded-xl border border-[#171717]/10 bg-[#fafafa] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[#171717]">
                    Cetak Mini QR Thermal 58mm
                  </p>
                  <span className="font-mono-num shrink-0 rounded border border-[#171717]/10 bg-white px-2 py-0.5 text-[10px] text-[#525252]">
                    Bluetooth / USB
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[#737373]">
                  Punya printer struk 58mm? Cetak QR toko langsung di kertas
                  thermal untuk ditempel sementara di meja kasir.
                </p>
                <div className="mt-2.5 grid grid-cols-1 gap-2 min-[380px]:grid-cols-3">
                  <button
                    type="button"
                    disabled={!qrImage}
                    onClick={onPrintMiniQr58mm}
                    className="btn-action inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-lg bg-[#171717] px-2 text-[11px] font-medium text-white hover:bg-[#171717]/90 disabled:opacity-50"
                  >
                    <Printer className="h-3 w-3" strokeWidth={1.5} />
                    <span>Cetak 58mm</span>
                  </button>
                  <button
                    type="button"
                    disabled={printingThermal}
                    onClick={onPrintMiniQrBluetooth}
                    className="btn-action inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-lg border border-[#171717]/15 bg-white px-2 text-[11px] font-medium text-[#171717] hover:bg-[#f4f4f5] disabled:opacity-50"
                  >
                    <Bluetooth className="h-3 w-3" strokeWidth={1.5} />
                    <span>{printingThermal ? "Kirim..." : "Bluetooth"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onPrintMiniQrRawBt}
                    className="btn-action inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-lg border border-[#171717]/15 bg-white px-2 text-[11px] font-medium text-[#171717] hover:bg-[#f4f4f5]"
                  >
                    <Receipt className="h-3 w-3" strokeWidth={1.5} />
                    <span>RawBT HP</span>
                  </button>
                </div>
                {thermalMsg && (
                  <p
                    className={`mt-2 text-[11px] ${
                      thermalMsg.type === "ok"
                        ? "text-[#16a34a]"
                        : "text-[#dc2626]"
                    }`}
                  >
                    {thermalMsg.text}
                  </p>
                )}
              </div>

              {sharePromoBox}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid min-w-0 gap-6 md:grid-cols-12">
          {/* Live 9:16 IG Story / WA Status Preview */}
          <div className="flex min-w-0 flex-col items-center justify-center rounded-2xl border border-[#171717]/10 bg-[#fafafa] p-4 sm:p-6 md:col-span-6">
            <div
              style={{ backgroundColor: theme.bg }}
              className="relative flex aspect-[9/16] w-full max-w-[310px] flex-col justify-between overflow-hidden rounded-[24px] border border-[#171717]/15 shadow-lg"
            >
              <div>
                {/* Top Accent Bar */}
                <div
                  style={{ backgroundColor: theme.headerAccent }}
                  className="h-1 w-full"
                />

                {/* Header with top safe margin */}
                <div
                  style={{ backgroundColor: theme.headerBg }}
                  className="px-4 pt-6 pb-8 text-center text-white"
                >
                  <span
                    style={{ backgroundColor: theme.headerAccent }}
                    className="font-mono-num inline-block rounded-full px-2.5 py-0.5 text-[8px] font-bold tracking-wider text-white uppercase"
                  >
                    Cetak Mandiri QRIS · Tanpa Antre
                  </span>
                  <h2 className="mt-2 line-clamp-2 text-sm leading-snug font-bold text-white">
                    {effectiveHeadline}
                  </h2>
                  <div className="mt-1.5 flex items-center justify-center gap-1.5">
                    {shop.logoDataUrl && (
                      <img
                        src={shop.logoDataUrl}
                        alt={shop.name}
                        className="h-5 max-w-[96px] w-auto rounded bg-white px-1.5 py-0.5 object-contain"
                      />
                    )}
                    <p className="truncate text-[11px] font-bold text-[#FDE68A]">
                      {shop.name}
                    </p>
                  </div>
                  <p className="mt-0.5 truncate text-[9px] text-white/75">
                    {shop.city ? `${shop.city} · ` : ""}
                    {shop.address}
                    {(() => {
                      const daysLabel = formatOpenDaysLabel(shop.openDays);
                      const tzShort = getShopTimeZoneShortLabel(shop.timeZone);
                      const hoursLabel =
                        shop.openHour && shop.closeHour
                          ? `${shop.openHour}–${shop.closeHour} ${tzShort}`
                          : "";
                      const sched =
                        daysLabel && hoursLabel
                          ? `${daysLabel} · ${hoursLabel}`
                          : daysLabel || hoursLabel;
                      return sched ? ` · Buka ${sched}` : "";
                    })()}
                  </p>
                </div>

                {/* Floating QR Card */}
                <div className="px-4">
                  <div className="-mt-5 rounded-2xl border border-black/8 bg-white p-3 text-center shadow-md">
                    {qrImage && (
                      <div className="relative mx-auto inline-block p-2">
                        <span
                          style={{ borderColor: theme.primary }}
                          className="absolute top-0 left-0 h-3 w-3 rounded-tl border-t-[2.5px] border-l-[2.5px]"
                        />
                        <span
                          style={{ borderColor: theme.primary }}
                          className="absolute top-0 right-0 h-3 w-3 rounded-tr border-t-[2.5px] border-r-[2.5px]"
                        />
                        <span
                          style={{ borderColor: theme.primary }}
                          className="absolute bottom-0 left-0 h-3 w-3 rounded-bl border-b-[2.5px] border-l-[2.5px]"
                        />
                        <span
                          style={{ borderColor: theme.primary }}
                          className="absolute right-0 bottom-0 h-3 w-3 rounded-br border-r-[2.5px] border-b-[2.5px]"
                        />
                        <img
                          src={qrImage}
                          alt={`QR Story ${shop.name}`}
                          className="h-28 w-28"
                        />
                      </div>
                    )}
                    <div
                      style={{ backgroundColor: theme.primary }}
                      className="mt-1 inline-block rounded-full px-3 py-0.5 text-[8px] font-bold tracking-wider text-white uppercase"
                    >
                      Scan QR atau Klik Link di Bio
                    </div>
                    <p
                      style={{ color: theme.ink }}
                      className="font-mono-num mt-1 truncate text-[9px] font-semibold"
                    >
                      {cleanUrl}
                    </p>
                  </div>

                  {/* 2-Column Tariff */}
                  <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-center">
                    <div
                      style={{ backgroundColor: theme.tariffBg }}
                      className="rounded-lg px-2 py-2 text-white"
                    >
                      <p className="text-[7px] font-semibold tracking-wider text-white/70 uppercase">
                        Hitam Putih (A4)
                      </p>
                      <p className="font-mono-num mt-0.5 text-xs font-bold">
                        {formatRupiah(shop.bwPrice)}
                      </p>
                      <p className="text-[7px] text-white/65">per lembar</p>
                    </div>
                    <div
                      style={{ backgroundColor: theme.tariffAccentBg }}
                      className="rounded-lg px-2 py-2 text-white"
                    >
                      <p className="text-[7px] font-semibold tracking-wider text-white/85 uppercase">
                        Full Warna (A4)
                      </p>
                      <p className="font-mono-num mt-0.5 text-xs font-bold">
                        {formatRupiah(shop.colorPrice)}
                      </p>
                      <p className="text-[7px] text-white/80">per lembar</p>
                    </div>
                  </div>

                  {/* 3 Feature Chips */}
                  <div className="mt-2 grid grid-cols-3 gap-1 text-center">
                    {["PDF · Word · Foto", "Bayar QRIS", "Auto-Hapus"].map(
                      (chip) => (
                        <div
                          key={chip}
                          style={{ color: theme.ink }}
                          className="rounded-md border border-black/8 bg-white py-1 text-[8px] font-semibold"
                        >
                          {chip}
                        </div>
                      )
                    )}
                  </div>

                  {/* Trust Bar */}
                  <div
                    style={{
                      backgroundColor: theme.trustBg,
                      color: theme.trustText,
                    }}
                    className="mt-2 rounded-md px-2 py-1 text-center text-[8px] font-semibold"
                  >
                    ✓ Privasi Terjaga — Auto-hapus usai cetak
                  </div>
                </div>
              </div>

              {/* Bottom Safe Area Brand Footer */}
              <p
                style={{ color: theme.muted }}
                className="pb-6 text-center text-[8px] font-medium"
              >
                Powered by Ngeprint · Gellona Teknologi
              </p>
            </div>
            <p className="mt-3 text-center text-[11px] text-[#737373]">
              Margin atas &amp; bawah disiapkan aman agar tidak tertutup UI
              profil atau kolom balas IG Story / Status WA.
            </p>
          </div>

          {/* Right Controls for Story Card */}
          <div className="min-w-0 w-full space-y-4 rounded-xl border border-[#171717]/8 bg-white p-4 sm:p-6 md:col-span-6">
            <h3 className="text-base font-medium text-[#171717]">
              Kartu Promo IG Story &amp; Status WA (1080×1920)
            </h3>
            <p className="text-xs leading-relaxed text-[#525252]">
              Unduh gambar promo vertikal resolusi tinggi (9:16) yang otomatis
              memuat nama toko, logo, tarif cetak, dan QR portal pelanggan Anda.
              Cocok untuk diunggah rutin ke Status WA, Instagram Story, dan
              Facebook Story.
            </p>

            {themePickerControl}

            {/* Headline Presets & Custom Input */}
            <div className="space-y-2 rounded-lg border border-[#171717]/8 bg-[#fafafa] p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[#171717]">
                  Judul promo di kartu
                </span>
                <span className="font-mono-num text-[11px] text-[#737373]">
                  {storyHeadline.length}/48
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {STORY_HEADLINE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setStoryHeadline(preset)}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      storyHeadline === preset
                        ? "bg-[#171717] text-white"
                        : "border border-[#171717]/12 bg-white text-[#525252] hover:text-[#171717]"
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <input
                type="text"
                maxLength={48}
                value={storyHeadline}
                onChange={(e) => setStoryHeadline(e.target.value)}
                placeholder="Tulis judul promo toko Anda..."
                className="h-9 w-full rounded-lg border border-[#171717]/12 bg-white px-3 text-xs text-[#171717] outline-none focus:border-[#171717]"
              />
            </div>

            <button
              type="button"
              disabled={downloadingStory || !qrImage}
              onClick={handleDownloadStoryCardPng}
              className="btn-action inline-flex h-auto min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#d9381e] px-3 py-2 text-center text-xs leading-snug font-medium whitespace-normal text-white hover:bg-[#be2e17] disabled:opacity-50"
            >
              <Download className="h-4 w-4 shrink-0" strokeWidth={1.5} />
              <span>
                {downloadingStory
                  ? "Menyiapkan kartu Story PNG..."
                  : `Unduh Kartu IG Story / Status WA (1080×1920 PNG)`}
              </span>
            </button>

            {sharePromoBox}
          </div>
        </div>
      )}
    </div>
  );
}
