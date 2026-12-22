"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  BookOpen,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Gift,
  Lock,
  MessageCircle,
  Printer,
  QrCode,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";
import {
  formatRupiah,
  getBindingLabel,
  parsePageRangeIndices,
} from "@/lib/utils";
import type { DashboardStats, PrintJobItem, ShopInfo } from "./types";

interface QueueTabProps {
  shop: ShopInfo;
  stats: DashboardStats;
  jobs: PrintJobItem[];
  busyJobId: string | null;
  focusMode?: boolean;
  onNavigateTab: (tab: "queue" | "qr" | "billing" | "settings" | "agent") => void;
  onSelectReceiptJob: (job: PrintJobItem) => void;
  onJobAction: (
    jobId: string,
    action:
      | "CONFIRM_CASH"
      | "COMPLETE"
      | "CANCEL"
      | "REQUEUE"
      | "RELEASE_HOLD"
      | "APPROVE_JOB"
      | "REJECT_JOB",
    extra?: { resumePageRange?: string }
  ) => void;
}

function isActionRequiredJob(j: PrintJobItem): boolean {
  if (j.printStatus === "COMPLETED" || j.printStatus === "CANCELLED") {
    return false;
  }
  return (
    j.paymentStatus === "PENDING" ||
    j.printStatus === "PENDING_APPROVAL" ||
    j.printStatus === "HOLD_FOR_PICKUP" ||
    j.printStatus === "FAILED" ||
    j.jobType === "CUSTOM_SERVICE"
  );
}

function formatCompactChartRp(amount: number): string {
  if (amount <= 0) return "";
  if (amount >= 1_000_000) {
    const jt = amount / 1_000_000;
    return `${jt >= 10 ? Math.round(jt) : Number(jt.toFixed(1))}jt`;
  }
  if (amount >= 1000) {
    return `${Math.round(amount / 1000)}rb`;
  }
  return `${amount}`;
}

export function QueueTab({
  shop,
  stats,
  jobs,
  busyJobId,
  focusMode = false,
  onNavigateTab,
  onSelectReceiptJob,
  onJobAction,
}: QueueTabProps) {
  const [hideOnboarding, setHideOnboarding] = useState(false);
  const [jobSearch, setJobSearch] = useState("");
  const [jobFilter, setJobFilter] = useState<
    "ALL" | "ACTION" | "PENDING" | "ACTIVE" | "COMPLETED" | "CANCELLED"
  >("ALL");
  const [exportMonth, setExportMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copiedRef, setCopiedRef] = useState(false);
  const [selectedDayIdx, setSelectedDayIdx] = useState<number | null>(null);
  const [resumeModalJob, setResumeModalJob] = useState<PrintJobItem | null>(
    null
  );
  const [resumeMode, setResumeMode] = useState<"FROM" | "CUSTOM" | "ALL">(
    "FROM"
  );
  const [resumeFromPage, setResumeFromPage] = useState("2");
  const [resumeCustomRange, setResumeCustomRange] = useState("");

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const stuckPaidJobs = jobs.filter(
    (j) =>
      j.jobType !== "CUSTOM_SERVICE" &&
      j.paymentStatus === "PAID" &&
      j.printStatus === "QUEUED" &&
      nowMs - new Date(j.createdAt).getTime() >= 3 * 60 * 1000
  );

  const hasPaymentReady = shop.hasStaticQris || shop.hasMidtransKey;
  const hasAgentEverConnected = Boolean(shop.agentLastSeen);
  const showOnboarding =
    !hideOnboarding && (!hasPaymentReady || !hasAgentEverConnected);

  const q = jobSearch.trim().toLowerCase();
  const counts = {
    ALL: jobs.length,
    ACTION: jobs.filter(isActionRequiredJob).length,
    PENDING: jobs.filter((j) => j.printStatus === "WAITING_PAYMENT").length,
    ACTIVE: jobs.filter(
      (j) =>
        j.printStatus === "QUEUED" ||
        j.printStatus === "PRINTING" ||
        j.printStatus === "HOLD_FOR_PICKUP" ||
        j.printStatus === "FAILED"
    ).length,
    COMPLETED: jobs.filter((j) => j.printStatus === "COMPLETED").length,
    CANCELLED: jobs.filter((j) => j.printStatus === "CANCELLED").length,
  };

  const filteredJobs = jobs.filter((j) => {
    if (jobFilter === "ACTION" && !isActionRequiredJob(j)) return false;
    if (jobFilter === "PENDING" && j.printStatus !== "WAITING_PAYMENT")
      return false;
    if (
      jobFilter === "ACTIVE" &&
      j.printStatus !== "QUEUED" &&
      j.printStatus !== "PRINTING" &&
      j.printStatus !== "HOLD_FOR_PICKUP" &&
      j.printStatus !== "FAILED"
    )
      return false;
    if (jobFilter === "COMPLETED" && j.printStatus !== "COMPLETED")
      return false;
    if (jobFilter === "CANCELLED" && j.printStatus !== "CANCELLED")
      return false;
    if (q) {
      const hay = `${j.jobCode} ${j.customerName} ${j.fileName}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const dailySeries = stats.dailyRevenue7d || [];
  const maxDayRev = Math.max(1, ...dailySeries.map((d) => d.revenue));
  const activeDayIdx =
    dailySeries.length > 0
      ? Math.min(
          dailySeries.length - 1,
          Math.max(
            0,
            selectedDayIdx === null ? dailySeries.length - 1 : selectedDayIdx
          )
        )
      : 0;
  const activeDay = dailySeries[activeDayIdx];
  const totalReams = ((stats.totalPagesPrinted || 0) / 500).toFixed(2);
  const qrisRev = stats.qrisRevenue || 0;
  const cashRev = stats.cashRevenue || 0;
  const totalMethodRev = Math.max(1, qrisRev + cashRev);
  const qrisPct = Math.round((qrisRev / totalMethodRev) * 100);

  return (
    <div className="space-y-4">
      {/* Stuck-Queue Guardrail (>3 minutes paid QUEUED) */}
      {stuckPaidJobs.length > 0 && (
        <div className="no-print rounded-xl border border-[#dc2626]/30 bg-[#fef2f2] p-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#dc2626] text-white">
                <AlertTriangle className="h-4 w-4" strokeWidth={1.8} />
              </div>
              <div>
                <p className="text-xs font-semibold text-[#991b1b]">
                  Peringatan Antrean Macet: {stuckPaidJobs.length} pesanan lunas
                  menunggu &gt; 3 menit belum dicetak
                </p>
                <p className="mt-0.5 text-[11px] text-[#7f1d1d]">
                  {stuckPaidJobs
                    .slice(0, 3)
                    .map((j) => `${j.jobCode} (${j.customerName})`)
                    .join(", ")}
                  {stuckPaidJobs.length > 3
                    ? `, dan +${stuckPaidJobs.length - 3} lainnya`
                    : ""}
                  .{" "}
                  {!shop.isAgentOnline
                    ? "Print Agent terlihat offline — buka kembali aplikasi Ngeprint Print Agent di PC toko."
                    : "Periksa koneksi printer, antrean Windows, atau pastikan kertas tidak habis."}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigateTab("agent")}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#dc2626] px-3 text-[11px] font-medium text-white hover:bg-[#b91c1c]"
              >
                Buka Tab Print Agent
              </button>
              <button
                type="button"
                onClick={() => setJobFilter("ACTIVE")}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#dc2626]/30 bg-white px-3 text-[11px] font-medium text-[#991b1b] hover:bg-[#fee2e2]"
              >
                Lihat Antrean Aktif
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Onboarding Checklist (auto-hides when setup is complete or Focus Mode active) */}
      {!focusMode && showOnboarding && (
        <div className="no-print rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7] p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-[#1f1b16]">
                Checklist persiapan toko baru
              </p>
              <p className="mt-0.5 text-xs text-[#6b6257]">
                Selesaikan 3 langkah ini agar pelanggan bisa scan QR, bayar
                otomatis, dan langsung mencetak
              </p>
            </div>
            <button
              type="button"
              onClick={() => setHideOnboarding(true)}
              className="shrink-0 cursor-pointer text-xs text-[#6b6257] hover:text-[#1f1b16]"
            >
              Sembunyikan
            </button>
          </div>
          <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => onNavigateTab("settings")}
              className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-left transition-colors ${
                hasPaymentReady
                  ? "border-[#16a34a]/25 bg-[#16a34a]/5"
                  : "border-[#1f1b16]/10 bg-[#f7f4ee] hover:border-[#1f1b16]/30"
              }`}
            >
              <CheckCircle2
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  hasPaymentReady ? "text-[#16a34a]" : "text-[#6b6257]/40"
                }`}
                strokeWidth={1.5}
              />
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#1f1b16]">
                  1. Pasang QRIS Toko Anda
                </p>
                <p className="mt-0.5 text-[11px] text-[#6b6257]">
                  {hasPaymentReady
                    ? "QRIS sudah terpasang"
                    : "Unggah foto QRIS toko Anda →"}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab("agent")}
              className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-left transition-colors ${
                hasAgentEverConnected
                  ? "border-[#16a34a]/25 bg-[#16a34a]/5"
                  : "border-[#1f1b16]/10 bg-[#f7f4ee] hover:border-[#1f1b16]/30"
              }`}
            >
              <CheckCircle2
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  hasAgentEverConnected ? "text-[#16a34a]" : "text-[#6b6257]/40"
                }`}
                strokeWidth={1.5}
              />
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#1f1b16]">
                  2. Jalankan Windows Print Agent
                </p>
                <p className="mt-0.5 text-[11px] text-[#6b6257]">
                  {hasAgentEverConnected
                    ? "Print Agent sudah terhubung"
                    : "Hubungkan printer komputer kasir →"}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab("qr")}
              className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#1f1b16]/10 bg-[#f7f4ee] p-3 text-left transition-colors hover:border-[#1f1b16]/30"
            >
              <QrCode
                className="mt-0.5 h-4 w-4 shrink-0 text-[#d9381e]"
                strokeWidth={1.5}
              />
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#1f1b16]">
                  3. Cetak Poster QR Meja Kasir
                </p>
                <p className="mt-0.5 text-[11px] text-[#6b6257]">
                  Unduh PNG atau cetak langsung →
                </p>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* 7-Day Revenue & Payment Split Analytics */}
      {!focusMode && dailySeries.length > 0 && (
        <div className="no-print grid gap-3 lg:grid-cols-12">
          <div className="rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7] p-4 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-[#1f1b16]">
                  Tren omzet 7 hari terakhir
                </p>
                {activeDay && (
                  <p className="font-mono-num mt-0.5 text-[11px] text-[#6b6257]">
                    <span className="font-semibold text-[#d9381e]">
                      {activeDay.date}
                    </span>{" "}
                    · {formatRupiah(activeDay.revenue)} · {activeDay.jobs}{" "}
                    transaksi
                  </p>
                )}
              </div>
              <span className="font-mono-num rounded-md border border-[#1f1b16]/10 bg-[#f7f4ee] px-2 py-0.5 text-[11px] text-[#1f1b16]">
                {(stats.totalPagesPrinted || 0).toLocaleString("id-ID")} hal (≈{" "}
                {totalReams} rim)
              </span>
            </div>
            <div className="mt-4 grid h-28 grid-cols-7 items-end gap-1.5 sm:gap-2">
              {dailySeries.map((day, idx) => {
                const isSelected = idx === activeDayIdx;
                const hPct =
                  day.revenue > 0
                    ? Math.max(14, Math.round((day.revenue / maxDayRev) * 100))
                    : 6;
                const compactVal = formatCompactChartRp(day.revenue);
                return (
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => setSelectedDayIdx(idx)}
                    title={`${day.date}: ${formatRupiah(day.revenue)} (${day.jobs} transaksi)`}
                    className="group flex h-full cursor-pointer flex-col items-center justify-end gap-1 focus:outline-none"
                  >
                    <span
                      className={`font-mono-num h-3.5 text-[9px] leading-none font-medium ${
                        isSelected
                          ? "text-[#d9381e]"
                          : day.revenue > 0
                          ? "text-[#6b6257]"
                          : "text-transparent"
                      }`}
                    >
                      {compactVal || "-"}
                    </span>
                    <div className="flex w-full flex-1 items-end">
                      <div
                        style={{ height: `${hPct}%` }}
                        className={`w-full rounded-t-md transition-all ${
                          isSelected
                            ? "bg-[#d9381e]"
                            : day.revenue > 0
                            ? "bg-[#1f1b16] group-hover:bg-[#1f1b16]/80"
                            : "bg-[#1f1b16]/10"
                        }`}
                      />
                    </div>
                    <span
                      className={`font-mono-num text-[10px] ${
                        isSelected
                          ? "font-semibold text-[#d9381e]"
                          : "text-[#6b6257]"
                      }`}
                    >
                      {day.date}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7] p-4 lg:col-span-4">
            <p className="text-xs font-medium text-[#1f1b16]">
              Komposisi pembayaran (Lunas)
            </p>
            <div className="mt-3 space-y-2.5 text-xs">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[#5e554a]">QRIS</span>
                  <span className="font-mono-num font-medium text-[#1f1b16]">
                    {formatRupiah(qrisRev)}
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#1f1b16]/10">
                  <div
                    style={{
                      width: `${qrisRev + cashRev > 0 ? qrisPct : 0}%`,
                    }}
                    className="h-full rounded-full bg-[#d9381e]"
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[#5e554a]">Tunai Kasir</span>
                  <span className="font-mono-num font-medium text-[#1f1b16]">
                    {formatRupiah(cashRev)}
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#1f1b16]/10">
                  <div
                    style={{
                      width: `${qrisRev + cashRev > 0 ? 100 - qrisPct : 0}%`,
                    }}
                    className="h-full rounded-full bg-[#1f1b16]"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Monthly Financial Report Export & Paper Ream Audit */}
      {!focusMode && (
        <div className="no-print flex flex-col justify-between gap-3 rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7] p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#16a34a]/10 text-[#15803d]">
              <FileSpreadsheet className="h-4 w-4" strokeWidth={1.7} />
            </div>
            <div>
              <p className="text-xs font-medium text-[#1f1b16]">
                Laporan Keuangan Bulanan &amp; Audit Rim Kertas
              </p>
              <p className="mt-0.5 text-[11px] text-[#6b6257]">
                Total cetak tercatat:{" "}
                <strong className="font-mono-num text-[#1f1b16]">
                  {(stats.totalPagesPrinted || 0).toLocaleString("id-ID")} lembar
                </strong>{" "}
                (≈{" "}
                <strong className="font-mono-num text-[#1f1b16]">
                  {totalReams} rim
                </strong>
                ) · Cocok untuk audit setoran kasir &amp; stok kertas.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={exportMonth}
              onChange={(e) => setExportMonth(e.target.value)}
              aria-label="Pilih bulan laporan"
              className="font-mono-num h-9 rounded-lg border border-[#1f1b16]/15 bg-[#f7f4ee] px-2.5 text-xs font-medium text-[#1f1b16] outline-none focus:border-[#1f1b16] focus:bg-white"
            />
            <a
              href={`/api/shop/export?month=${encodeURIComponent(exportMonth)}&format=csv`}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1f1b16] px-3 text-xs font-medium text-[#fdfbf7] transition-colors hover:bg-[#1f1b16]/90"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.6} />
              <span>Export Excel/CSV</span>
            </a>
            <a
              href="/api/shop/export?month=all&format=csv"
              className="inline-flex h-9 items-center rounded-lg border border-[#1f1b16]/15 bg-white px-2.5 text-xs font-medium text-[#5e554a] transition-colors hover:bg-[#efe9df] hover:text-[#1f1b16]"
            >
              Semua
            </a>
          </div>
        </div>
      )}

      {/* Queue List Card with Search & Filter Bar */}
      <div className="rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7]">
        {jobs.length > 0 && (
          <div className="no-print flex flex-col gap-3 border-b border-[#1f1b16]/8 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: "ALL", label: "Semua" },
                  { id: "ACTION", label: "Perlu Aksi" },
                  { id: "PENDING", label: "Menunggu Bayar" },
                  { id: "ACTIVE", label: "Antrean & Cetak" },
                  { id: "COMPLETED", label: "Selesai" },
                  { id: "CANCELLED", label: "Dibatalkan" },
                ] as const
              ).map((f) => {
                const active = jobFilter === f.id;
                const isUrgentAction = f.id === "ACTION" && counts.ACTION > 0;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setJobFilter(f.id)}
                    className={`cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "bg-[#1f1b16] text-[#fdfbf7]"
                        : isUrgentAction
                        ? "border border-[#d9381e]/30 bg-[#d9381e]/10 text-[#d9381e] hover:bg-[#d9381e]/15"
                        : "bg-[#f7f4ee] text-[#5e554a] hover:bg-[#efe9df] hover:text-[#1f1b16]"
                    }`}
                  >
                    {f.label}{" "}
                    <span
                      className={`font-mono-num ml-1 ${
                        active
                          ? "text-[#fdfbf7]/80"
                          : isUrgentAction
                          ? "font-bold text-[#d9381e]"
                          : "text-[#6b6257]"
                      }`}
                    >
                      {counts[f.id]}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative w-full sm:w-60">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#6b6257]"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={jobSearch}
                onChange={(e) => setJobSearch(e.target.value)}
                placeholder="Cari kode job, nama, file..."
                className="h-9 w-full rounded-lg border border-[#1f1b16]/12 bg-[#f7f4ee] pr-3 pl-8 text-xs outline-none focus:border-[#1f1b16] focus:bg-white"
              />
            </div>
          </div>
        )}

        {jobs.length === 0 ? (
          <div className="py-16 text-center">
            <Printer
              className="mx-auto h-8 w-8 text-[#737373]/50"
              strokeWidth={1.5}
            />
            <p className="mt-3 text-sm font-medium text-[#171717]">
              Belum ada antrean cetak masuk
            </p>
            <p className="mt-1 text-xs text-[#737373]">
              Buka portal pelanggan untuk menguji unggah dokumen dan pembayaran
              QRIS
            </p>
          </div>
        ) : filteredJobs.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-medium text-[#171717]">
              Tidak ada pesanan yang cocok dengan filter ini
            </p>
            <button
              type="button"
              onClick={() => {
                setJobFilter("ALL");
                setJobSearch("");
              }}
              className="mt-2 cursor-pointer text-xs font-medium text-[#d9381e] hover:underline"
            >
              Reset filter &amp; pencarian
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#171717]/8">
            {filteredJobs.map((job) => {
              const busy = busyJobId === job.id;
              const isCustom = job.jobType === "CUSTOM_SERVICE";
              return (
                <div
                  key={job.id}
                  className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono-num font-medium text-[#171717]">
                        {job.jobCode}
                      </span>
                      {job.batchCode && (
                        <span className="font-mono-num rounded bg-[#1f1b16]/8 px-1.5 py-0.5 text-[10px] font-semibold text-[#1f1b16]">
                          Keranjang · {job.batchCode}
                        </span>
                      )}
                      {isCustom && (
                        <span className="rounded bg-[#b45309]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#92400e]">
                          Layanan Custom · Manual
                        </span>
                      )}
                      {job.paymentMethod === "QUOTA_PIN" && (
                        <span className="rounded bg-[#16a34a]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#15803d]">
                          PIN Kuota · {job.quotaLabel || "Sekolah"}
                        </span>
                      )}
                      <span className="text-[#737373]">·</span>
                      <span
                        className={`inline-flex items-center gap-1.5 font-medium ${
                          job.printStatus === "COMPLETED"
                            ? "text-[#16a34a]"
                            : job.printStatus === "PRINTING"
                            ? "text-[#171717]"
                            : job.printStatus === "PENDING_APPROVAL"
                            ? "text-blue-700"
                            : job.printStatus === "HOLD_FOR_PICKUP"
                            ? "text-purple-700"
                            : job.printStatus === "QUEUED"
                            ? "text-[#d9381e]"
                            : job.printStatus === "FAILED" ||
                              job.printStatus === "CANCELLED"
                            ? "text-[#dc2626]"
                            : "text-[#b45309]"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            job.printStatus === "COMPLETED"
                              ? "bg-[#16a34a]"
                              : job.printStatus === "PENDING_APPROVAL"
                              ? "bg-blue-600"
                              : job.printStatus === "HOLD_FOR_PICKUP"
                              ? "bg-purple-600"
                              : job.printStatus === "QUEUED"
                              ? "bg-[#d9381e]"
                              : job.printStatus === "FAILED" ||
                                job.printStatus === "CANCELLED"
                              ? "bg-[#dc2626]"
                              : "bg-[#b45309]"
                          }`}
                        />
                        {job.printStatus === "WAITING_PAYMENT"
                          ? "Menunggu pembayaran"
                          : job.printStatus === "PENDING_APPROVAL"
                          ? "Menunggu Persetujuan Guru"
                          : job.printStatus === "HOLD_FOR_PICKUP"
                          ? "Ditahan (Tunggu Pelanggan)"
                          : job.printStatus === "QUEUED"
                          ? "Dalam antrean"
                          : job.printStatus === "PRINTING"
                          ? "Sedang mencetak"
                          : job.printStatus === "FAILED"
                          ? "Gagal dicetak (Cek printer)"
                          : job.printStatus === "COMPLETED"
                          ? "Selesai dicetak"
                          : "Dibatalkan"}
                      </span>
                      <span className="text-[#737373]">·</span>
                      <span className="font-mono-num text-[#525252]">
                        {job.paymentMethod === "QUOTA_PIN"
                          ? "PIN Kuota"
                          : job.paymentMethod}{" "}
                        {job.paymentStatus === "PAID"
                          ? "(Lunas)"
                          : "(Belum lunas)"}
                      </span>
                      {job.fileDeletedAt && (
                        <span className="inline-flex items-center gap-1 text-[#737373]">
                          <ShieldCheck
                            className="h-3.5 w-3.5 text-[#16a34a]"
                            strokeWidth={1.5}
                          />
                          <span>File dihapus</span>
                        </span>
                      )}
                    </div>

                    <p className="mt-1 truncate text-sm font-medium text-[#171717]">
                      {job.fileName}
                    </p>
                    <p className="mt-0.5 text-xs text-[#737373]">
                      Pelanggan:{" "}
                      <span className="text-[#525252]">{job.customerName}</span>{" "}
                      ·{" "}
                      {isCustom ? (
                        <>
                          <span className="font-medium text-[#525252]">
                            {job.serviceName || job.fileName}
                          </span>{" "}
                          ·{" "}
                          <span className="font-mono-num">
                            {job.copies} {job.serviceUnit || "pcs"}
                          </span>{" "}
                          · Dikerjakan manual di kasir
                        </>
                      ) : (
                        <>
                          <span className="font-mono-num">
                            {job.pageCount} hal ({job.pageRange}) × {job.copies}
                          </span>{" "}
                          ·{" "}
                          {job.colorMode === "COLOR"
                            ? "Warna"
                            : job.colorMode === "AUTO"
                            ? "Otomatis (HP+Warna)"
                            : "Hitam Putih"}{" "}
                          ·{" "}
                          {job.paperSize}
                          {job.duplex ? " · Bolak-balik" : ""}
                          {job.printQuality === "HIGH" && (
                            <span className="ml-1.5 inline-flex items-center rounded bg-emerald-600/12 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-emerald-800">
                              High Quality
                            </span>
                          )}
                          {job.resumePageRange && (
                            <span className="ml-1.5 inline-flex items-center rounded bg-amber-500/15 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-amber-800">
                              Lanjut hal: {job.resumePageRange}
                            </span>
                          )}
                          {job.bindingType && job.bindingType !== "NONE" && (
                            <span className="ml-1.5 inline-flex items-center gap-1 rounded bg-[#d9381e]/10 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-[#d9381e]">
                              <BookOpen className="h-2.5 w-2.5" strokeWidth={1.8} />
                              {getBindingLabel(job.bindingType)}
                            </span>
                          )}
                        </>
                      )}
                    </p>
                    {job.customerNotes && (
                      <p className="mt-1.5 inline-block rounded-md border border-[#b45309]/25 bg-[#b45309]/8 px-2 py-1 text-[11px] font-medium text-[#92400e]">
                        Catatan kasir: &ldquo;{job.customerNotes}&rdquo;
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <div className="mr-2 flex flex-col items-end">
                      <span className="font-mono-num text-sm font-medium text-[#171717]">
                        {formatRupiah(job.totalPrice)}
                      </span>
                      {job.paymentStatus === "PENDING" &&
                        typeof job.batchTotalPrice === "number" &&
                        job.batchTotalPrice > job.totalPrice && (
                          <span className="font-mono-num text-[10px] font-medium text-[#d9381e]">
                            QRIS Gabungan: {formatRupiah(job.batchTotalPrice)}
                          </span>
                        )}
                    </div>

                    {job.storedFilePath && isCustom && (
                      <a
                        href={`/api/jobs/${job.id}/file`}
                        target="_blank"
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#171717]/10 bg-[#fafafa] px-2.5 text-xs font-medium text-[#171717] hover:bg-[#f4f4f5]"
                      >
                        <FileText
                          className="h-3.5 w-3.5 text-[#737373]"
                          strokeWidth={1.5}
                        />
                        <span>Buka file</span>
                      </a>
                    )}

                    {job.storedFilePath && !isCustom && (
                      <span
                        title="Privasi terjaga: file cetak mandiri hanya diakses otomatis oleh Print Agent dan langsung dihapus setelah selesai dicetak."
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#16a34a]/20 bg-[#16a34a]/8 px-2.5 text-[11px] font-medium text-[#15803d]"
                      >
                        <Lock className="h-3 w-3" strokeWidth={1.6} />
                        <span>File privat</span>
                      </span>
                    )}

                    {job.paymentStatus === "PAID" && (
                      <button
                        type="button"
                        onClick={() => onSelectReceiptJob(job)}
                        title="Lihat & cetak nota struk pembayaran"
                        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#171717]/10 bg-[#fafafa] px-2.5 text-xs font-medium text-[#171717] hover:bg-[#f4f4f5]"
                      >
                        <Receipt
                          className="h-3.5 w-3.5 text-[#737373]"
                          strokeWidth={1.5}
                        />
                        <span>Struk</span>
                      </button>
                    )}

                    {job.customerWhatsapp && job.paymentStatus === "PAID" && (
                      <a
                        href={`https://wa.me/${job.customerWhatsapp}?text=${encodeURIComponent(
                          isCustom
                            ? `Halo Kak ${job.customerName}, pesanan layanan Anda di ${shop.name} (${job.jobCode} · ${job.serviceName || job.fileName}) sudah selesai dikerjakan dan siap diambil di meja kasir. Terima kasih!`
                            : `Halo Kak ${job.customerName}, cetakan Anda di ${shop.name} (${job.jobCode} · ${job.fileName}) sudah selesai dicetak dan siap diambil di meja kasir. Terima kasih!`
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                        title="Kabari pelanggan lewat WhatsApp bahwa cetakan siap diambil"
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#16a34a]/25 bg-[#16a34a]/10 px-2.5 text-xs font-medium text-[#15803d] hover:bg-[#16a34a]/15"
                      >
                        <MessageCircle className="h-3.5 w-3.5" strokeWidth={1.5} />
                        <span>Kabari WA</span>
                      </a>
                    )}

                    {job.printStatus === "PENDING_APPROVAL" && (
                      <>
                        {job.storedFilePath && (
                          <button
                            disabled={busy}
                            onClick={() => onJobAction(job.id, "APPROVE_JOB")}
                            title="Setujui cetak & kirim ke antrean printer"
                            className="btn-action inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-blue-700 px-3 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                            <span>Setujui &amp; Cetak</span>
                          </button>
                        )}
                        <button
                          disabled={busy}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Tolak antrean ${job.jobCode} (${job.customerName}) dan kembalikan kuota lembar ke PIN?`
                              )
                            ) {
                              onJobAction(job.id, "REJECT_JOB");
                            }
                          }}
                          title="Tolak cetakan & kembalikan kuota lembar ke PIN"
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#dc2626]/30 bg-[#dc2626]/8 px-2.5 text-xs font-medium text-[#dc2626] hover:bg-[#dc2626]/15 disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" strokeWidth={1.5} />
                          <span>Tolak &amp; Kembalikan Kuota</span>
                        </button>
                      </>
                    )}

                    {job.printStatus === "HOLD_FOR_PICKUP" &&
                      job.storedFilePath && (
                        <button
                          disabled={busy}
                          onClick={() => onJobAction(job.id, "RELEASE_HOLD")}
                          title="Lepas dokumen dari mode tahan & kirim ke printer sekarang"
                          className="btn-action inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-purple-700 px-3 text-xs font-medium text-white hover:bg-purple-800 disabled:opacity-50"
                        >
                          <Printer className="h-3.5 w-3.5" strokeWidth={1.5} />
                          <span>Lepas &amp; Cetak</span>
                        </button>
                      )}

                    {(job.printStatus === "PRINTING" ||
                      job.printStatus === "FAILED") &&
                      job.storedFilePath && (
                        <button
                          disabled={busy}
                          onClick={() => {
                            if (
                              job.pageCount > 1 &&
                              job.jobType !== "CUSTOM_SERVICE"
                            ) {
                              setResumeModalJob(job);
                              setResumeMode("FROM");
                              setResumeFromPage("2");
                              setResumeCustomRange(`2-${job.pageCount}`);
                            } else {
                              onJobAction(job.id, "REQUEUE");
                            }
                          }}
                          title="Lanjutkan dari halaman tertentu atau ulangi cetak"
                          className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium disabled:opacity-50 ${
                            job.printStatus === "FAILED"
                              ? "bg-[#d9381e] text-white hover:bg-[#be2e17]"
                              : "border border-[#171717]/10 bg-[#fafafa] text-[#171717] hover:bg-[#f4f4f5]"
                          }`}
                        >
                          <RotateCcw
                            className={`h-3.5 w-3.5 ${
                              job.printStatus === "FAILED"
                                ? "text-white"
                                : "text-[#737373]"
                            }`}
                            strokeWidth={1.5}
                          />
                          <span>
                            {job.pageCount > 1 &&
                            job.jobType !== "CUSTOM_SERVICE"
                              ? "Lanjutkan / Ulangi"
                              : "Ulangi cetak"}
                          </span>
                        </button>
                      )}

                    {job.paymentStatus === "PENDING" &&
                      job.printStatus !== "CANCELLED" && (
                        <button
                          disabled={busy}
                          onClick={() => onJobAction(job.id, "CONFIRM_CASH")}
                          className="btn-action inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#16a34a] px-3 text-xs font-medium text-white hover:bg-[#16a34a]/90 disabled:opacity-50"
                        >
                          <Banknote className="h-3.5 w-3.5" strokeWidth={1.5} />
                          <span>
                            {job.paymentMethod === "QRIS"
                              ? "Konfirmasi lunas"
                              : "Terima tunai"}
                          </span>
                        </button>
                      )}

                    {(job.printStatus === "QUEUED" ||
                      job.printStatus === "PRINTING" ||
                      job.printStatus === "FAILED") && (
                      <button
                        disabled={busy}
                        onClick={() => onJobAction(job.id, "COMPLETE")}
                        className="btn-action inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#171717] px-3 text-xs font-medium text-white hover:bg-[#171717]/90 disabled:opacity-50"
                      >
                        <CheckCircle2
                          className="h-3.5 w-3.5"
                          strokeWidth={1.5}
                        />
                        <span>
                          {isCustom && !job.storedFilePath
                            ? "Tandai selesai"
                            : "Selesai & hapus file"}
                        </span>
                      </button>
                    )}

                    {job.printStatus !== "COMPLETED" &&
                      job.printStatus !== "CANCELLED" && (
                        <button
                          disabled={busy}
                          onClick={() => onJobAction(job.id, "CANCEL")}
                          title="Batalkan & hapus file"
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[#171717]/10 text-[#737373] hover:border-[#dc2626]/30 hover:text-[#dc2626] disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </button>
                      )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick-Share Referral Mitra (+10 Hari Gratis) */}
      {!focusMode && (() => {
        const refOrigin =
          typeof window !== "undefined"
            ? window.location.origin
            : "https://ngeprint.gellona.web.id";
        const referralUrl = `${refOrigin}/register?ref=${encodeURIComponent(
          shop.shopCode
        )}`;
        const waShareText = `Halo Kak, toko kami sekarang pakai Ngeprint supaya pelanggan bisa scan QR & bayar QRIS langsung keluar di printer tanpa kirim file WA/flashdisk. Daftar pakai link ini ya buat coba gratis 24 jam:\n${referralUrl}`;

        return (
          <div className="no-print flex flex-col justify-between gap-3 rounded-xl border border-[#16a34a]/25 bg-[#f0fdf4] p-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#16a34a] text-white">
                <Gift className="h-4 w-4" strokeWidth={1.7} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-[#14532d]">
                    Program Referral Mitra (+10 Hari Gratis)
                  </p>
                  <span className="font-mono-num rounded-full border border-[#16a34a]/25 bg-white px-2 py-0.5 text-[10px] font-semibold text-[#15803d]">
                    {shop.referralCount || 0} toko diajak
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[#166534]">
                  Ajak fotokopi lain pakai link Anda — tiap toko yang upgrade ke
                  paket berbayar memberi toko Anda bonus{" "}
                  <strong>+10 hari aktif otomatis</strong>.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(referralUrl).catch(() => {});
                  setCopiedRef(true);
                  setTimeout(() => setCopiedRef(false), 2000);
                }}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#16a34a]/30 bg-white px-3 text-[11px] font-medium text-[#15803d] hover:bg-[#dcfce7]"
              >
                <Copy className="h-3.5 w-3.5" strokeWidth={1.6} />
                <span>{copiedRef ? "Tersalin!" : "Salin Link"}</span>
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(waShareText)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#16a34a] px-3 text-[11px] font-medium text-white hover:bg-[#15803d]"
              >
                <MessageCircle className="h-3.5 w-3.5" strokeWidth={1.6} />
                <span>Bagikan WA</span>
              </a>
              <button
                type="button"
                onClick={() => onNavigateTab("billing")}
                className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-[#171717]/15 bg-white px-3 text-[11px] font-medium text-[#171717] hover:bg-[#f4f4f5]"
              >
                Detail
              </button>
            </div>
          </div>
        );
      })()}

      {/* Modal Lanjutkan Cetak dari Halaman Tertentu */}
      {resumeModalJob && (() => {
        const total = Math.max(1, resumeModalJob.pageCount || 1);
        const fromNum = Math.max(
          1,
          Math.min(total, Math.floor(Number(resumeFromPage) || 1))
        );
        const targetRange =
          resumeMode === "ALL"
            ? ""
            : resumeMode === "FROM"
            ? `${fromNum}-${total}`
            : resumeCustomRange.trim();
        const previewIndices =
          resumeMode === "ALL"
            ? Array.from({ length: total }, (_, i) => i)
            : parsePageRangeIndices(total, targetRange, false);
        const isValid =
          resumeMode === "ALL" || previewIndices.length > 0;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-2xl border border-[#171717]/10 bg-white p-5 shadow-xl">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#171717]">
                    Lanjutkan / Ulangi Cetak
                  </h3>
                  <p className="mt-0.5 text-xs text-[#737373]">
                    <span className="font-mono-num font-medium text-[#171717]">
                      {resumeModalJob.jobCode}
                    </span>{" "}
                    · {resumeModalJob.fileName} ({total} hal)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setResumeModalJob(null)}
                  className="cursor-pointer rounded-lg p-1 text-[#737373] hover:bg-[#f4f4f5] hover:text-[#171717]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 space-y-2.5 text-xs">
                <label
                  className={`block cursor-pointer rounded-xl border p-3 ${
                    resumeMode === "FROM"
                      ? "border-[#d9381e] bg-[#d9381e]/5"
                      : "border-[#171717]/12 bg-[#fafafa]"
                  }`}
                >
                  <div className="flex items-center gap-2 font-medium text-[#171717]">
                    <input
                      type="radio"
                      name="resumeMode"
                      checked={resumeMode === "FROM"}
                      onChange={() => setResumeMode("FROM")}
                      className="accent-[#d9381e]"
                    />
                    <span>Lanjutkan dari halaman tertentu (kertas habis)</span>
                  </div>
                  {resumeMode === "FROM" && (
                    <div className="mt-2.5 flex items-center gap-2 pl-5">
                      <span className="text-[#525252]">Mulai cetak dari hal:</span>
                      <input
                        type="number"
                        min={1}
                        max={total}
                        value={resumeFromPage}
                        onChange={(e) => setResumeFromPage(e.target.value)}
                        className="font-mono-num h-8 w-20 rounded-lg border border-[#171717]/15 bg-white px-2.5 text-xs font-semibold outline-none focus:border-[#d9381e]"
                      />
                      <span className="font-mono-num text-[#737373]">
                        s/d hal {total} ({total - fromNum + 1} hal)
                      </span>
                    </div>
                  )}
                </label>

                <label
                  className={`block cursor-pointer rounded-xl border p-3 ${
                    resumeMode === "CUSTOM"
                      ? "border-[#d9381e] bg-[#d9381e]/5"
                      : "border-[#171717]/12 bg-[#fafafa]"
                  }`}
                >
                  <div className="flex items-center gap-2 font-medium text-[#171717]">
                    <input
                      type="radio"
                      name="resumeMode"
                      checked={resumeMode === "CUSTOM"}
                      onChange={() => setResumeMode("CUSTOM")}
                      className="accent-[#d9381e]"
                    />
                    <span>Pilih rentang halaman bebas</span>
                  </div>
                  {resumeMode === "CUSTOM" && (
                    <div className="mt-2.5 space-y-1 pl-5">
                      <input
                        type="text"
                        value={resumeCustomRange}
                        onChange={(e) => setResumeCustomRange(e.target.value)}
                        placeholder={`Contoh: 18-${total} atau 5, 8-12`}
                        className="font-mono-num h-8 w-full rounded-lg border border-[#171717]/15 bg-white px-2.5 text-xs outline-none focus:border-[#d9381e]"
                      />
                      <p className="text-[11px] text-[#737373]">
                        {previewIndices.length > 0
                          ? `Akan mencetak ${previewIndices.length} halaman terpilih.`
                          : `Masukkan angka antara 1–${total}.`}
                      </p>
                    </div>
                  )}
                </label>

                <label
                  className={`block cursor-pointer rounded-xl border p-3 ${
                    resumeMode === "ALL"
                      ? "border-[#171717] bg-[#f4f4f5]"
                      : "border-[#171717]/12 bg-[#fafafa]"
                  }`}
                >
                  <div className="flex items-center gap-2 font-medium text-[#171717]">
                    <input
                      type="radio"
                      name="resumeMode"
                      checked={resumeMode === "ALL"}
                      onChange={() => setResumeMode("ALL")}
                      className="accent-[#171717]"
                    />
                    <span>Ulangi semua dari halaman 1 ({total} hal)</span>
                  </div>
                </label>
              </div>

              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResumeModalJob(null)}
                  className="h-9 cursor-pointer rounded-lg border border-[#171717]/15 bg-white px-4 text-xs font-medium text-[#525252] hover:text-[#171717]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!isValid || busyJobId === resumeModalJob.id}
                  onClick={() => {
                    const targetId = resumeModalJob.id;
                    const rangeToSend =
                      resumeMode === "ALL" ? "" : targetRange;
                    setResumeModalJob(null);
                    onJobAction(targetId, "REQUEUE", {
                      resumePageRange: rangeToSend,
                    });
                  }}
                  className="btn-action inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#d9381e] px-4 text-xs font-medium text-white hover:bg-[#be2e17] disabled:opacity-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>
                    {resumeMode === "ALL"
                      ? "Cetak Ulang Semua"
                      : `Kirim ke Printer (${previewIndices.length} Hal)`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
