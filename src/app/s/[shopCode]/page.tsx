"use client";

import {
  Suspense,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { PDFDocument } from "pdf-lib";
import QRCode from "qrcode";
import {
  QrCode,
  UploadCloud,
  FileText,
  Printer,
  ShieldCheck,
  CheckCircle2,
  Clock,
  CreditCard,
  Banknote,
  Minus,
  Plus,
  AlertCircle,
  Trash2,
  ArrowLeft,
  Loader2,
  RefreshCw,
  ExternalLink,
  Copy,
  Palette,
  Eye,
  X,
  BookOpen,
  Sparkles,
  Camera,
  Download,
  MapPin,
  MessageCircle,
  KeyRound,
  ChevronDown,
} from "lucide-react";
import {
  calculatePrintPrice,
  formatRupiah,
  getBindingLabel,
  parsePageRangeIndices,
  type BindingType,
} from "@/lib/utils";
import { ENABLE_PASFOTO_GRID } from "@/lib/feature-flags";
import { PasFotoModal } from "@/components/PasFotoModal";
import {
  inspectSingleFile,
  mergeFilesToSinglePdf,
  type DetectedPaperInfo,
} from "@/lib/merge-files-pdf";
import {
  estimateClientPrintSeconds,
  playCustomerCompleteFeedback,
} from "@/lib/client-print-feedback";
import { downloadCustomerReceiptPng } from "@/lib/customer-receipt-png";
import {
  CustomerCustomServiceForm,
  type PublicCustomService,
} from "@/components/CustomerCustomServiceForm";
import { CustomerRatingCard } from "@/components/CustomerRatingCard";

interface PublicShop {
  shopCode: string;
  name: string;
  address: string;
  phone: string;
  logoDataUrl?: string | null;
  city?: string;
  tagline?: string;
  mapsUrl?: string;
  latitude?: number | null;
  longitude?: number | null;
  instagramHandle?: string;
  bwPrice: number;
  colorPrice: number;
  photoPrice: number;
  duplexDiscount: number;
  f4ExtraPrice?: number;
  bindingLakbanPrice?: number;
  bindingMikaPrice?: number;
  bindingSpiralPrice?: number;
  qrisName: string;
  isTestShop?: boolean;
  accountType?: "COMMERCIAL" | "SCHOOL_LAB" | string;
  quotaOnlyMode?: boolean;
  hasQrisPayment?: boolean;
  isAgentOnline: boolean;
  plan?: string;
  allowExtraPaper?: boolean;
  allowDuplex?: boolean;
  allowPasFoto?: boolean;
  allowHoldPrint?: boolean;
  canAcceptJobs?: boolean;
  blockReason?: string | null;
  isShopOpen?: boolean;
  shopClosedReason?: string | null;
  scheduleLabel?: string | null;
  activeQueueCount?: number;
  customServices?: PublicCustomService[];
  hasQuotaMode?: boolean;
}

interface ActiveJob {
  jobCode: string;
  batchCode?: string | null;
  batchTotalPrice?: number | null;
  batchItems?: Array<{
    jobCode: string;
    fileName: string;
    pageCount: number;
    copies: number;
    colorMode: string;
    paperSize: string;
    duplex: boolean;
    pageRange: string;
    bindingType: string;
    totalPrice: number;
    printStatus: string;
    paymentStatus: string;
  }> | null;
  jobType?: string;
  serviceName?: string | null;
  serviceUnit?: string | null;
  quotaLabel?: string | null;
  customerName: string;
  customerNotes?: string | null;
  fileName: string;
  pageCount: number;
  copies: number;
  colorMode: string;
  paperSize: string;
  duplex: boolean;
  pageRange: string;
  bindingType?: string;
  bindingPrice?: number;
  totalPrice: number;
  paymentMethod: string;
  paymentProvider?: string;
  paymentOrderId?: string | null;
  qrisUrl?: string | null;
  qrisString?: string | null;
  midtransIsProd?: boolean;
  paymentStatus: string;
  printStatus: string;
  holdUntilArrival?: boolean;
  fileDeletedAt: string | null;
  ratingScore?: number | null;
  ratingTags?: string | null;
  ratingComment?: string | null;
  createdAt?: string;
  qrisName?: string;
}

function CustomerScanPortalContent({
  params,
}: {
  params: Promise<{ shopCode: string }>;
}) {
  const { shopCode } = use(params);
  const [shop, setShop] = useState<PublicShop | null>(null);
  const [shopError, setShopError] = useState<string | null>(null);
  const [shopNotFound, setShopNotFound] = useState(false);
  const [loadingShop, setLoadingShop] = useState(true);
  const hasLoadedShopRef = useRef(false);
  const loadingShopInFlightRef = useRef(false);

  const [file, setFile] = useState<File | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<
    Array<{ file: File; pages: number; paperInfo?: DetectedPaperInfo | null }>
  >([]);
  const [detectedPaperInfo, setDetectedPaperInfo] =
    useState<DetectedPaperInfo | null>(null);
  const [detectedPages, setDetectedPages] = useState<number>(1);
  const [countingPages, setCountingPages] = useState(false);
  const [hasConvertedOffice, setHasConvertedOffice] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerWhatsapp, setCustomerWhatsapp] = useState("");
  const [customerNotes, setCustomerNotes] = useState("");
  const [colorMode, setColorMode] = useState<"BW" | "COLOR" | "AUTO">("BW");
  const userOverrodeColorRef = useRef(false);
  const [colorAnalysis, setColorAnalysis] = useState<{
    colorPageNumbers: number[];
    bwPageNumbers: number[];
    totalPages: number;
  } | null>(null);
  const [analyzingColor, setAnalyzingColor] = useState(false);
  const [showPasFotoModal, setShowPasFotoModal] = useState(false);
  const [paperSize, setPaperSize] = useState<"A4" | "F4" | "PHOTO_4X6">("A4");
  const [copies, setCopies] = useState(1);
  const [duplex, setDuplex] = useState(false);
  const [printQuality, setPrintQuality] = useState<"STANDARD" | "HIGH">(
    "STANDARD"
  );
  const [pageRange, setPageRange] = useState("ALL");
  const [bindingType, setBindingType] = useState<BindingType>("NONE");
  const [paymentMethod, setPaymentMethod] = useState<
    "QRIS" | "CASH" | "QUOTA_PIN"
  >("QRIS");
  const [quotaPinCode, setQuotaPinCode] = useState("");
  const [holdUntilArrival, setHoldUntilArrival] = useState(false);
  const [showAdvancedPrintOpts, setShowAdvancedPrintOpts] = useState(false);
  const [releasingHold, setReleasingHold] = useState(false);
  const [previewModal, setPreviewModal] = useState<{
    name: string;
    url: string;
    isPdf: boolean;
    pages: number;
  } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [cartItems, setCartItems] = useState<
    Array<{
      id: string;
      file: File;
      fileName: string;
      pages: number;
      effectivePages: number;
      colorMode: "BW" | "COLOR" | "AUTO";
      paperSize: "A4" | "F4" | "PHOTO_4X6";
      copies: number;
      duplex: boolean;
      printQuality: "STANDARD" | "HIGH";
      pageRange: string;
      bindingType: BindingType;
      subtotal: number;
    }>
  >([]);
  const [addingToCart, setAddingToCart] = useState(false);
  const [portalMode, setPortalMode] = useState<"DOCUMENT" | "CUSTOM_SERVICE">(
    "DOCUMENT"
  );

  const [activeJob, setActiveJob] = useState<ActiveJob | null>(null);
  const [printingProgressPct, setPrintingProgressPct] = useState(0);
  const prevPrintStatusRef = useRef<string | null>(null);
  const [qrisDataUrl, setQrisDataUrl] = useState<string>("");
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [simulatingPay, setSimulatingPay] = useState(false);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [copiedQrUrl, setCopiedQrUrl] = useState(false);
  const [copiedReceipt, setCopiedReceipt] = useState(false);
  const [downloadingReceipt, setDownloadingReceipt] = useState(false);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [recentOrders, setRecentOrders] = useState<
    Array<{
      jobCode: string;
      shopCode: string;
      fileName: string;
      totalPrice: number;
      createdAt: number;
    }>
  >([]);

  // Load recent customer orders from localStorage (prevents losing receipt if tab is closed)
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem("ngeprint_recent_orders_v1");
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const valid = parsed.filter(
        (x) =>
          x &&
          typeof x.jobCode === "string" &&
          typeof x.createdAt === "number" &&
          x.createdAt > sevenDaysAgo
      );
      setRecentOrders(valid);
    } catch {
      // ignore storage errors
    }
  }, []);

  // Persist active order to localStorage automatically
  useEffect(() => {
    if (!activeJob || !shop || typeof window === "undefined") return;
    try {
      setRecentOrders((prev) => {
        const filtered = prev.filter((x) => x.jobCode !== activeJob.jobCode);
        const next = [
          {
            jobCode: activeJob.jobCode,
            shopCode: shop.shopCode,
            fileName: activeJob.fileName,
            totalPrice: activeJob.batchTotalPrice ?? activeJob.totalPrice,
            createdAt: Date.now(),
          },
          ...filtered,
        ].slice(0, 10);
        window.localStorage.setItem(
          "ngeprint_recent_orders_v1",
          JSON.stringify(next)
        );
        return next;
      });
    } catch {
      // ignore storage errors
    }
  }, [activeJob?.jobCode, activeJob?.fileName, activeJob?.totalPrice, shop?.shopCode]);

  useEffect(() => {
    if (!file || !file.type.startsWith("image/")) {
      setFilePreviewUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(file);
    setFilePreviewUrl(objUrl);
    return () => URL.revokeObjectURL(objUrl);
  }, [file]);

  const loadShop = useCallback(
    async (isManualRetry = false) => {
      if (loadingShopInFlightRef.current) return;
      if (isManualRetry) {
        setLoadingShop(true);
        setShopError(null);
      }
      loadingShopInFlightRef.current = true;
      const cleanCode = encodeURIComponent(
        String(shopCode || "")
          .replace(/[\u200B-\u200D\uFEFF\s]+/g, "")
          .trim()
      );
      const maxAttempts = hasLoadedShopRef.current ? 1 : 3;

      try {
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          try {
            const res = await fetch(
              `/api/public/shop/${cleanCode}?t=${Date.now()}`,
              { cache: "no-store" }
            );
            const data = await res.json().catch(() => ({}));
            if (res.ok && data.shop) {
              hasLoadedShopRef.current = true;
              setShop(data.shop);
              setShopError(null);
              setShopNotFound(false);
              if (
                data.shop.accountType === "SCHOOL_LAB" &&
                data.shop.quotaOnlyMode
              ) {
                setPaymentMethod("QUOTA_PIN");
              } else if (data.shop.hasQrisPayment === false) {
                setPaymentMethod("CASH");
              }
              return;
            }
            if (res.status === 404) {
              if (!hasLoadedShopRef.current) {
                setShopNotFound(true);
                setShopError(
                  data.error || "Toko tidak ditemukan. Periksa kembali kode QR."
                );
              }
              return;
            }
            // Non-404 server error: retry if initial load
            if (attempt < maxAttempts) {
              await new Promise((r) => setTimeout(r, 700));
              continue;
            }
            if (!hasLoadedShopRef.current) {
              setShopNotFound(false);
              setShopError(
                data.error || "Gagal memuat halaman toko. Silakan coba lagi."
              );
            }
          } catch {
            // Mobile browsers often abort background fetches when switching to file picker / WA
            if (attempt < maxAttempts) {
              await new Promise((r) => setTimeout(r, 700));
              continue;
            }
            if (!hasLoadedShopRef.current) {
              setShopNotFound(false);
              setShopError(
                "Koneksi internet terputus saat memuat toko. Silakan tekan Coba Lagi."
              );
            }
          }
        }
      } finally {
        loadingShopInFlightRef.current = false;
        setLoadingShop(false);
      }
    },
    [shopCode]
  );

  useEffect(() => {
    hasLoadedShopRef.current = false;
    loadShop();
    // Auto-sync shop status (open/closed), tariff & agent status every 5 seconds when tab is visible
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      loadShop();
    }, 5000);
    const onVisibility = () => {
      if (typeof document !== "undefined" && !document.hidden) {
        loadShop();
      }
    };
    const onFocus = () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      loadShop();
    };
    const onOnline = () => {
      loadShop();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
    };
  }, [loadShop]);

  useEffect(() => {
    if (!activeJob || activeJob.paymentMethod !== "QRIS") return;
    if (activeJob.paymentProvider === "MIDTRANS" && activeJob.qrisUrl) {
      setQrisDataUrl(activeJob.qrisUrl);
      return;
    }
    if (!activeJob.qrisString) {
      setQrisDataUrl("");
      return;
    }
    QRCode.toDataURL(activeJob.qrisString, {
      width: 260,
      margin: 2,
      color: { dark: "#1f1b16", light: "#ffffff" },
    })
      .then(setQrisDataUrl)
      .catch(() => setQrisDataUrl(""));
  }, [activeJob, shop]);

  useEffect(() => {
    if (!activeJob) return;
    if (
      activeJob.printStatus === "COMPLETED" ||
      activeJob.printStatus === "CANCELLED"
    ) {
      return;
    }

    const jobCodeToPoll = activeJob.jobCode;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(
          `/api/public/jobs/${jobCodeToPoll}?t=${Date.now()}`,
          { cache: "no-store" }
        );
        if (res.ok) {
          const data = await res.json();
          setActiveJob(data.job);
        }
      } catch {
        // ignore transient network errors
      }
    }, 2500);

    return () => clearInterval(timer);
  }, [activeJob?.jobCode, activeJob?.printStatus]);

  useEffect(() => {
    const curStatus = activeJob?.printStatus ?? null;
    const prevStatus = prevPrintStatusRef.current;
    if (
      (prevStatus === "PRINTING" || prevStatus === "QUEUED") &&
      curStatus === "COMPLETED"
    ) {
      playCustomerCompleteFeedback();
    }
    prevPrintStatusRef.current = curStatus;
  }, [activeJob?.jobCode, activeJob?.printStatus]);

  useEffect(() => {
    if (!activeJob || activeJob.printStatus !== "PRINTING") {
      setPrintingProgressPct(activeJob?.printStatus === "COMPLETED" ? 100 : 0);
      return;
    }
    const estSeconds = estimateClientPrintSeconds(activeJob);
    const startedAt = Date.now();
    setPrintingProgressPct(10);
    const timer = setInterval(() => {
      const elapsed = (Date.now() - startedAt) / 1000;
      const pct = Math.min(
        94,
        Math.max(10, Math.round(10 + (elapsed / estSeconds) * 84))
      );
      setPrintingProgressPct(pct);
    }, 1000);
    return () => clearInterval(timer);
  }, [
    activeJob?.jobCode,
    activeJob?.printStatus,
    activeJob?.pageCount,
    activeJob?.pageRange,
    activeJob?.copies,
    activeJob?.colorMode,
    activeJob?.paperSize,
    activeJob?.duplex,
  ]);

  function isOfficeDocument(f: File): boolean {
    return /\.(docx?|xlsx?|pptx?)$/i.test(f.name || "");
  }

  async function convertOfficeFileToPdf(f: File): Promise<{
    file: File;
    pages: number;
    paperInfo: DetectedPaperInfo | null;
  }> {
    const fd = new FormData();
    fd.append("file", f);
    const res = await fetch("/api/public/convert-office", {
      method: "POST",
      body: fd,
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(
        errData.error || `Gagal mengonversi ${f.name} ke PDF.`
      );
    }
    const blob = await res.blob();
    const headerPages = Number(res.headers.get("X-Page-Count"));
    const pdfName = f.name.replace(/\.(docx?|xlsx?|pptx?)$/i, ".pdf");
    const pdfFile = new File([blob], pdfName, { type: "application/pdf" });
    const inspected = await inspectSingleFile(pdfFile);
    const pages =
      Number.isFinite(headerPages) && headerPages >= 1
        ? headerPages
        : inspected.pages;
    return { file: pdfFile, pages, paperInfo: inspected.paperInfo };
  }

  function applyDetectedPaperFromFiles(
    items: Array<{ file: File; pages: number; paperInfo?: DetectedPaperInfo | null }>,
    autoSelect: boolean
  ) {
    const primary = items.find((item) => item.paperInfo)?.paperInfo || null;
    setDetectedPaperInfo(primary);
    if (!autoSelect || !primary) return;
    const canUseExtra = shop?.allowExtraPaper !== false;
    if (primary.recommendedPaper === "A4") {
      setPaperSize("A4");
    } else if (canUseExtra) {
      setPaperSize(primary.recommendedPaper);
    } else {
      setPaperSize("A4");
    }
  }

  async function handleFilesAdd(fileList: FileList | null) {
    setSubmitError(null);
    if (!fileList || fileList.length === 0) return;

    const incoming = Array.from(fileList).slice(0, 10 - selectedFiles.length);
    if (incoming.length === 0) {
      setSubmitError("Maksimal 10 file dalam 1 pesanan.");
      return;
    }

    setCountingPages(true);
    try {
      const counted: Array<{
        file: File;
        pages: number;
        paperInfo?: DetectedPaperInfo | null;
      }> = [];
      let officeUsed = false;
      for (const f of incoming) {
        if (isOfficeDocument(f)) {
          const converted = await convertOfficeFileToPdf(f);
          counted.push(converted);
          officeUsed = true;
        } else {
          const inspected = await inspectSingleFile(f);
          counted.push({
            file: f,
            pages: inspected.pages,
            paperInfo: inspected.paperInfo,
          });
        }
      }
      const next = [...selectedFiles, ...counted].slice(0, 10);
      const totalBytes = next.reduce((acc, item) => acc + item.file.size, 0);
      if (totalBytes > 50 * 1024 * 1024) {
        setSubmitError(
          "Total ukuran gabungan file melebihi batas 50 MB. Hapus sebagian file terlebih dahulu."
        );
        return;
      }
      const wasEmpty = selectedFiles.length === 0;
      setSelectedFiles(next);
      setFile(next[0]?.file || null);
      const totalPgs = next.reduce((acc, item) => acc + item.pages, 0);
      setDetectedPages(Math.max(1, totalPgs));
      applyDetectedPaperFromFiles(next, wasEmpty || !detectedPaperInfo);
      if (officeUsed) {
        setHasConvertedOffice(true);
      }
      if (next.length > 1) {
        setPageRange("ALL");
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "Gagal memproses dokumen yang dipilih."
      );
    } finally {
      setCountingPages(false);
    }
  }

  function handleRemoveFile(idx: number) {
    const next = selectedFiles.filter((_, i) => i !== idx);
    setSelectedFiles(next);
    setFile(next[0]?.file || null);
    const totalPgs = next.reduce((acc, item) => acc + item.pages, 0);
    setDetectedPages(Math.max(1, totalPgs || 1));
    applyDetectedPaperFromFiles(next, next.length === 0);
    if (next.length === 0) {
      setPaperSize("A4");
      setHasConvertedOffice(false);
    }
  }

  // Analyze color vs B&W pages automatically immediately when customer uploads files
  useEffect(() => {
    if (selectedFiles.length === 0) {
      setColorAnalysis(null);
      userOverrodeColorRef.current = false;
      return;
    }
    let cancelled = false;
    async function runColorAnalysis() {
      setAnalyzingColor(true);
      try {
        const allColorPages: number[] = [];
        const allBwPages: number[] = [];
        let pageOffset = 0;

        for (const item of selectedFiles) {
          const isPdf =
            item.file.type === "application/pdf" ||
            item.file.name.toLowerCase().endsWith(".pdf");
          if (isPdf) {
            const fd = new FormData();
            fd.append("file", item.file);
            const res = await fetch("/api/public/analyze-color", {
              method: "POST",
              body: fd,
            });
            if (res.ok) {
              const d = await res.json();
              for (const p of (d.colorPageNumbers || []) as number[]) {
                allColorPages.push(pageOffset + p);
              }
              for (const p of (d.bwPageNumbers || []) as number[]) {
                allBwPages.push(pageOffset + p);
              }
              pageOffset += Number(d.totalPages) || item.pages;
            } else {
              for (let i = 1; i <= item.pages; i++) {
                allColorPages.push(pageOffset + i);
              }
              pageOffset += item.pages;
            }
          } else {
            // Image file -> 1 color page
            allColorPages.push(pageOffset + 1);
            pageOffset += 1;
          }
        }

        if (!cancelled) {
          setColorAnalysis({
            colorPageNumbers: allColorPages,
            bwPageNumbers: allBwPages,
            totalPages: Math.max(1, pageOffset),
          });
          if (!userOverrodeColorRef.current) {
            if (allColorPages.length === 0) {
              setColorMode("BW");
            } else if (allBwPages.length === 0) {
              setColorMode("COLOR");
            } else {
              setColorMode("AUTO");
            }
          }
        }
      } catch {
        if (!cancelled) setColorAnalysis(null);
      } finally {
        if (!cancelled) setAnalyzingColor(false);
      }
    }
    runColorAnalysis();
    return () => {
      cancelled = true;
    };
  }, [selectedFiles]);

  const autoSplitCounts = useMemo(() => {
    if (colorMode !== "AUTO" || !colorAnalysis) return null;
    const selectedIndices = parsePageRangeIndices(detectedPages, pageRange);
    const colorSet = new Set(colorAnalysis.colorPageNumbers);
    let colorCount = 0;
    let bwCount = 0;
    for (const idx0 of selectedIndices) {
      if (colorSet.has(idx0 + 1)) colorCount += 1;
      else bwCount += 1;
    }
    return { colorCount, bwCount };
  }, [colorMode, colorAnalysis, detectedPages, pageRange]);

  const priceCalc = useMemo(() => {
    if (!shop) {
      return { effectivePages: 1, unitPrice: 500, bindingTotal: 0, totalPrice: 500 };
    }
    const bindingUnitPrice =
      paperSize === "PHOTO_4X6"
        ? 0
        : bindingType === "LAKBAN"
        ? shop.bindingLakbanPrice ?? 3000
        : bindingType === "MIKA"
        ? shop.bindingMikaPrice ?? 5000
        : bindingType === "SPIRAL"
        ? shop.bindingSpiralPrice ?? 10000
        : 0;

    return calculatePrintPrice({
      pageCount: detectedPages,
      pageRange,
      copies,
      colorMode,
      paperSize,
      duplex,
      bwPrice: shop.bwPrice,
      colorPrice: shop.colorPrice,
      photoPrice: shop.photoPrice,
      duplexDiscount: shop.duplexDiscount,
      f4ExtraPrice: shop.f4ExtraPrice ?? 100,
      bindingUnitPrice,
      autoColorPages: autoSplitCounts?.colorCount,
      autoBwPages: autoSplitCounts?.bwCount,
    });
  }, [
    shop,
    detectedPages,
    pageRange,
    copies,
    colorMode,
    paperSize,
    duplex,
    bindingType,
    autoSplitCounts,
  ]);

  const cartSubtotal = useMemo(
    () => cartItems.reduce((acc, it) => acc + it.subtotal, 0),
    [cartItems]
  );
  const cartRequiredQuotaPages = useMemo(
    () => cartItems.reduce((acc, it) => acc + it.effectivePages * it.copies, 0),
    [cartItems]
  );
  const grandTotalPrice =
    cartSubtotal + (selectedFiles.length > 0 ? priceCalc.totalPrice : 0);
  const grandTotalQuotaPages =
    cartRequiredQuotaPages +
    (selectedFiles.length > 0 ? priceCalc.effectivePages * copies : 0);

  async function handleAddCurrentToCart() {
    if (selectedFiles.length === 0 || addingToCart || cartItems.length >= 10) {
      return;
    }
    setAddingToCart(true);
    setSubmitError(null);
    try {
      const readyFile =
        selectedFiles.length > 1
          ? await mergeFilesToSinglePdf(selectedFiles.map((s) => s.file))
          : selectedFiles[0].file;

      setCartItems((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          file: readyFile,
          fileName: readyFile.name,
          pages: detectedPages,
          effectivePages: priceCalc.effectivePages,
          colorMode,
          paperSize,
          copies,
          duplex: paperSize === "PHOTO_4X6" ? false : duplex,
          printQuality,
          pageRange: pageRange || "ALL",
          bindingType: paperSize === "PHOTO_4X6" ? "NONE" : bindingType,
          subtotal: priceCalc.totalPrice,
        },
      ]);

      setSelectedFiles([]);
      setFile(null);
      setHasConvertedOffice(false);
      setDetectedPages(1);
      setDetectedPaperInfo(null);
      setColorAnalysis(null);
      userOverrodeColorRef.current = false;
      setColorMode("BW");
      setPaperSize("A4");
      setCopies(1);
      setDuplex(false);
      setPrintQuality("STANDARD");
      setPageRange("ALL");
      setBindingType("NONE");
    } catch {
      setSubmitError("Gagal menambahkan file ke keranjang. Coba lagi.");
    } finally {
      setAddingToCart(false);
    }
  }

  function openFilePreview(targetFile: File, pages: number) {
    if (previewModal?.url) {
      URL.revokeObjectURL(previewModal.url);
    }
    const url = URL.createObjectURL(targetFile);
    setPreviewModal({
      name: targetFile.name,
      url,
      isPdf: targetFile.type === "application/pdf",
      pages,
    });
  }

  function closeFilePreview() {
    if (previewModal?.url) {
      URL.revokeObjectURL(previewModal.url);
    }
    setPreviewModal(null);
  }

  async function handleUploadAndOrder(e: React.FormEvent) {
    e.preventDefault();
    if ((selectedFiles.length === 0 && cartItems.length === 0) || !shop) return;
    if (
      shop.accountType === "SCHOOL_LAB" &&
      shop.quotaOnlyMode &&
      (customerName.trim().length < 3 ||
        customerName.trim().toLowerCase() === "pelanggan")
    ) {
      setSubmitError("Masukkan Nama Lengkap & Kelas/NIS Anda terlebih dahulu.");
      return;
    }
    if (paymentMethod === "QUOTA_PIN" && quotaPinCode.trim().length < 4) {
      setSubmitError(
        "Masukkan Kode PIN Kuota kelas/guru (minimal 4 karakter) terlebih dahulu."
      );
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const pendingItems = cartItems.map((it) => ({
        file: it.file,
        pages: it.pages,
        colorMode: it.colorMode,
        paperSize: it.paperSize,
        copies: it.copies,
        duplex: it.duplex,
        printQuality: it.printQuality,
        pageRange: it.pageRange,
        bindingType: it.bindingType,
      }));

      if (selectedFiles.length > 0) {
        const readyFile =
          selectedFiles.length > 1
            ? await mergeFilesToSinglePdf(selectedFiles.map((s) => s.file))
            : selectedFiles[0].file;
        pendingItems.push({
          file: readyFile,
          pages: detectedPages,
          colorMode,
          paperSize,
          copies,
          duplex: paperSize === "PHOTO_4X6" ? false : duplex,
          printQuality,
          pageRange: pageRange || "ALL",
          bindingType: paperSize === "PHOTO_4X6" ? "NONE" : bindingType,
        });
      }

      if (pendingItems.length === 1) {
        const only = pendingItems[0];
        const fd = new FormData();
        fd.append("shopCode", shop.shopCode);
        fd.append("file", only.file);
        fd.append("customerName", customerName || "Pelanggan");
        if (customerWhatsapp.trim()) {
          fd.append("customerWhatsapp", customerWhatsapp.trim());
        }
        if (customerNotes.trim()) {
          fd.append("customerNotes", customerNotes.trim().slice(0, 120));
        }
        fd.append("copies", String(only.copies));
        fd.append("colorMode", only.colorMode);
        fd.append("paperSize", only.paperSize);
        fd.append("duplex", String(only.duplex));
        fd.append("printQuality", only.printQuality);
        fd.append("pageRange", only.pageRange);
        fd.append("pageCount", String(only.pages));
        fd.append("bindingType", only.bindingType);
        fd.append("paymentMethod", paymentMethod);
        if (paymentMethod === "QUOTA_PIN") {
          fd.append("quotaPinCode", quotaPinCode.trim().toUpperCase());
        }
        fd.append(
          "holdUntilArrival",
          String(Boolean(shop.allowHoldPrint && holdUntilArrival))
        );

        const res = await fetch("/api/public/jobs", {
          method: "POST",
          body: fd,
        });
        const data = await res.json();
        if (!res.ok) {
          setSubmitError(data.error || "Gagal mengunggah dokumen");
        } else {
          setCartItems([]);
          setSelectedFiles([]);
          setFile(null);
          setActiveJob(data.job);
          if (typeof window !== "undefined") {
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
        }
      } else {
        const fd = new FormData();
        fd.append("shopCode", shop.shopCode);
        fd.append("customerName", customerName || "Pelanggan");
        if (customerWhatsapp.trim()) {
          fd.append("customerWhatsapp", customerWhatsapp.trim());
        }
        if (customerNotes.trim()) {
          fd.append("customerNotes", customerNotes.trim().slice(0, 120));
        }
        fd.append("paymentMethod", paymentMethod);
        if (paymentMethod === "QUOTA_PIN") {
          fd.append("quotaPinCode", quotaPinCode.trim().toUpperCase());
        }
        fd.append(
          "holdUntilArrival",
          String(Boolean(shop.allowHoldPrint && holdUntilArrival))
        );
        fd.append(
          "itemsMeta",
          JSON.stringify(
            pendingItems.map((it) => ({
              copies: it.copies,
              colorMode: it.colorMode,
              paperSize: it.paperSize,
              duplex: it.duplex,
              printQuality: it.printQuality,
              pageRange: it.pageRange,
              bindingType: it.bindingType,
              pageCount: it.pages,
            }))
          )
        );
        pendingItems.forEach((it, idx) => {
          fd.append(`file_${idx}`, it.file);
        });

        const res = await fetch("/api/public/jobs/batch", {
          method: "POST",
          body: fd,
        });
        const data = await res.json();
        if (!res.ok) {
          setSubmitError(data.error || "Gagal mengunggah keranjang dokumen");
        } else {
          setCartItems([]);
          setSelectedFiles([]);
          setFile(null);
          setActiveJob(data.job);
          if (typeof window !== "undefined") {
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
        }
      }
    } catch {
      setSubmitError("Gagal mengirim dokumen ke server");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCheckStatusNow() {
    if (!activeJob) return;
    setCheckingStatus(true);
    try {
      const refreshed = await fetch(`/api/public/jobs/${activeJob.jobCode}`, {
        cache: "no-store",
      });
      if (refreshed.ok) {
        const data = await refreshed.json();
        setActiveJob(data.job);
      }
    } finally {
      setCheckingStatus(false);
    }
  }

  async function handleSimulatePaid() {
    if (!activeJob || simulatingPay) return;
    setSimulatingPay(true);
    try {
      const res = await fetch(`/api/public/jobs/${activeJob.jobCode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SIMULATE_PAID" }),
      });
      if (res.ok) {
        const refreshed = await fetch(
          `/api/public/jobs/${activeJob.jobCode}?t=${Date.now()}`,
          { cache: "no-store" }
        );
        if (refreshed.ok) {
          const data = await refreshed.json();
          setActiveJob(data.job);
        }
      }
    } finally {
      setSimulatingPay(false);
    }
  }

  async function handleCancelOrder() {
    if (!activeJob || cancellingOrder) return;
    const confirmed = window.confirm(
      "Batalkan pesanan cetak ini? File dokumen Anda akan langsung dihapus permanen dari server."
    );
    if (!confirmed) return;

    setCancellingOrder(true);
    try {
      const res = await fetch(`/api/public/jobs/${activeJob.jobCode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CANCEL" }),
      });
      if (res.ok) {
        const refreshed = await fetch(
          `/api/public/jobs/${activeJob.jobCode}?t=${Date.now()}`,
          { cache: "no-store" }
        );
        if (refreshed.ok) {
          const data = await refreshed.json();
          setActiveJob(data.job);
        }
      }
    } finally {
      setCancellingOrder(false);
    }
  }

  function resetOrder() {
    setActiveJob(null);
    setFile(null);
    setSelectedFiles([]);
    setDetectedPages(1);
    setDetectedPaperInfo(null);
    setPaperSize("A4");
    setCopies(1);
    setPageRange("ALL");
    setBindingType("NONE");
    setCustomerNotes("");
    setColorAnalysis(null);
    setColorMode("BW");
    userOverrodeColorRef.current = false;
    closeFilePreview();
    setSubmitError(null);
  }

  if (loadingShop) {
    return (
      <div className="bg-ambient flex min-h-screen items-center justify-center p-4">
        <div className="flex items-center gap-2.5 rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7] px-5 py-3.5 text-sm text-[#1f1b16]">
          <Loader2 className="h-4 w-4 animate-spin text-[#7b7266]" strokeWidth={1.5} />
          <span>Memuat portal cetak toko...</span>
        </div>
      </div>
    );
  }

  if (!shop) {
    return (
      <div className="bg-ambient flex min-h-screen flex-col items-center justify-center p-4 text-center">
        <div className="max-w-md rounded-2xl border border-[#1f1b16]/10 bg-[#fdfbf7] p-8">
          <AlertCircle
            className="mx-auto h-10 w-10 text-[#dc2626]"
            strokeWidth={1.5}
          />
          <h1 className="mt-3 text-xl font-medium text-[#1f1b16]">
            {shopNotFound ? "Toko tidak ditemukan" : "Gagal memuat portal toko"}
          </h1>
          <p className="mt-1.5 text-xs text-[#7b7266]">
            {shopError ||
              (shopNotFound
                ? "Kode QR toko tidak terdaftar"
                : "Periksa koneksi internet Anda lalu coba lagi.")}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={() => loadShop(true)}
              className="btn-action inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#1f1b16] px-4 text-xs font-medium text-[#fdfbf7]"
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.6} />
              <span>Coba lagi</span>
            </button>
            {shopNotFound && (
              <Link
                href="/register"
                className="btn-action inline-flex h-9 items-center rounded-lg border border-[#1f1b16]/15 px-4 text-xs font-medium text-[#1f1b16]"
              >
                Daftarkan toko baru
              </Link>
            )}
            <Link
              href="/"
              className="btn-action inline-flex h-9 items-center rounded-lg border border-[#1f1b16]/15 px-4 text-xs font-medium text-[#1f1b16]"
            >
              Ke beranda
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-ambient min-h-screen pb-32">
      {/* Compact Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#1f1b16]/8 bg-[#f7f4ee]/95 backdrop-blur-xs">
        <div className="mx-auto flex h-13 max-w-xl items-center justify-between px-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-medium text-[#5e554a] hover:text-[#1f1b16]"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
            <span>Ngeprint</span>
            <span className="font-mono-num text-[#7b7266]">by Gellona</span>
          </Link>
          <span className="inline-flex items-center gap-2 rounded-md border border-[#1f1b16]/10 bg-[#fdfbf7] px-2.5 py-1 text-xs text-[#1f1b16]">
            <span
              className={`h-2 w-2 rounded-full ${
                shop.isAgentOnline ? "bg-[#16a34a]" : "bg-[#b45309]"
              }`}
            />
            <span>
              {shop.isAgentOnline ? "Printer siap cetak" : "Menerima antrean"}
            </span>
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-xl px-4 pt-5">
        {/* Shop Identity Card */}
        <div className="overflow-hidden rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7]">
          {shop.logoDataUrl && (
            <div className="flex h-24 w-full items-center justify-center border-b border-[#1f1b16]/8 bg-white px-6 py-3 sm:h-28">
              <img
                src={shop.logoDataUrl}
                alt={shop.name}
                className="max-h-[76px] max-w-[86%] w-auto object-contain sm:max-h-[84px]"
              />
            </div>
          )}
          <div className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <span className="font-mono-num text-xs text-[#7b7266]">
                  {shop.shopCode}
                </span>
                <h1 className="mt-1 text-xl font-medium text-[#1f1b16]">
                  {shop.name}
                </h1>
                {shop.tagline && (
                  <p className="mt-1 text-xs leading-relaxed text-[#5e554a]">
                    {shop.tagline}
                  </p>
                )}
                <p className="mt-1 text-xs text-[#7b7266]">
                  {shop.city ? `${shop.city} · ` : ""}
                  {shop.address}
                  {shop.scheduleLabel ? ` · Jam buka: ${shop.scheduleLabel}` : ""}
                </p>
                {(shop.mapsUrl ||
                  (shop.latitude != null && shop.longitude != null) ||
                  shop.phone ||
                  shop.instagramHandle) && (() => {
                  const resolvedMapsHref =
                    shop.mapsUrl ||
                    (shop.latitude != null && shop.longitude != null
                      ? `https://www.google.com/maps/dir/?api=1&destination=${shop.latitude},${shop.longitude}`
                      : "");
                  return (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {resolvedMapsHref && (
                      <a
                        href={resolvedMapsHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-[#1f1b16]/12 bg-white px-2 py-1 text-[11px] font-medium text-[#1f1b16] hover:bg-[#efe9df]"
                      >
                        <MapPin className="h-3 w-3 text-[#d9381e]" strokeWidth={1.6} />
                        <span>Lokasi Maps</span>
                      </a>
                    )}
                    {shop.phone && (
                      <a
                        href={`https://wa.me/${(() => {
                          const d = shop.phone.replace(/\D/g, "");
                          if (d.startsWith("0")) return `62${d.slice(1)}`;
                          if (d.startsWith("62")) return d;
                          return `62${d}`;
                        })()}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-[#16a34a]/25 bg-[#16a34a]/8 px-2 py-1 text-[11px] font-medium text-[#15803d] hover:bg-[#16a34a]/15"
                      >
                        <MessageCircle className="h-3 w-3" strokeWidth={1.6} />
                        <span>WA Toko</span>
                      </a>
                    )}
                    {shop.instagramHandle && (
                      <span className="font-mono-num rounded-md border border-[#1f1b16]/10 bg-[#f7f4ee] px-2 py-1 text-[11px] text-[#5e554a]">
                        {shop.instagramHandle}
                      </span>
                    )}
                  </div>
                  );
                })()}
              </div>
              {!shop.logoDataUrl && (
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1f1b16] text-[#fdfbf7]">
                  <Printer className="h-5 w-5" strokeWidth={1.5} />
                </div>
              )}
            </div>

          <div className="mt-4 grid grid-cols-3 gap-1.5 border-t border-[#1f1b16]/8 pt-3.5 sm:gap-2">
            <div className="min-w-0 rounded-lg bg-[#f7f4ee] p-2 sm:p-2.5">
              <p className="truncate text-[10px] text-[#7b7266] sm:text-[11px]">
                Hitam Putih
              </p>
              <p className="font-mono-num mt-0.5 truncate text-[11px] font-medium text-[#1f1b16] sm:text-xs">
                {formatRupiah(shop.bwPrice)}/lbr
              </p>
            </div>
            <div className="min-w-0 rounded-lg bg-[#f7f4ee] p-2 sm:p-2.5">
              <p className="truncate text-[10px] text-[#7b7266] sm:text-[11px]">
                Warna
              </p>
              <p className="font-mono-num mt-0.5 truncate text-[11px] font-medium text-[#1f1b16] sm:text-xs">
                {formatRupiah(shop.colorPrice)}/lbr
              </p>
            </div>
            <div className="min-w-0 rounded-lg bg-[#f7f4ee] p-2 sm:p-2.5">
              <p className="truncate text-[10px] text-[#7b7266] sm:text-[11px]">
                Foto 4×6
              </p>
              <p className="font-mono-num mt-0.5 truncate text-[11px] font-medium text-[#1f1b16] sm:text-xs">
                {formatRupiah(shop.photoPrice)}/lbr
              </p>
            </div>
          </div>

          {/* Live Queue Indicator */}
          {typeof shop.activeQueueCount === "number" && (
            <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-[#1f1b16]/8 bg-[#f7f4ee]/70 px-3 py-2 text-xs">
              <div className="flex items-center gap-2 text-[#1f1b16]">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    shop.activeQueueCount === 0
                      ? "bg-[#16a34a]"
                      : "bg-[#d97706] animate-pulse"
                  }`}
                />
                <span>
                  {shop.activeQueueCount === 0 ? (
                    <>
                      <strong>Antrean kosong</strong> · Dokumen langsung diproses
                    </>
                  ) : (
                    <>
                      Sedang ada{" "}
                      <strong className="font-mono-num">
                        {shop.activeQueueCount} antrean cetak
                      </strong>{" "}
                      di depan Anda
                    </>
                  )}
                </span>
              </div>
              <span className="font-mono-num shrink-0 text-[10px] text-[#7b7266]">
                Live
              </span>
            </div>
          )}
          </div>
        </div>

        {/* Internal Test Shop Banner */}
        {shop.isTestShop && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-purple-300 bg-purple-50 px-4 py-2.5 text-xs text-purple-900">
            <span>
              <strong>Mode Toko Testing Internal</strong> — Semua fitur (termasuk
              Pas Foto Grid &amp; Simulasi Bayar QRIS) terbuka di toko ini.
            </span>
          </div>
        )}

        {/* Sales Closing Banner for Public Demo Showcase */}
        {shop.plan === "DEMO" && !shop.isTestShop && (
          <div className="mt-3 flex flex-col justify-between gap-3 rounded-xl border border-[#d9381e]/25 bg-[#fdfbf7] px-4 py-3 text-xs text-[#1f1b16] sm:flex-row sm:items-center">
            <div className="flex items-start gap-2.5">
              <Sparkles
                className="mt-0.5 h-4 w-4 shrink-0 text-[#d9381e]"
                strokeWidth={1.7}
              />
              <div>
                <p className="font-semibold text-[#1f1b16]">
                  Mode Demo Simulasi Ngeprint
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[#5e554a]">
                  Ingin fotokopi atau lab sekolah Anda punya portal cetak mandiri
                  seperti ini?
                </p>
              </div>
            </div>
            <Link
              href="/register"
              className="btn-action inline-flex h-8 shrink-0 items-center justify-center rounded-lg bg-[#d9381e] px-3 text-[11px] font-medium text-white hover:bg-[#be2e17]"
            >
              Daftar Gratis 24 Jam →
            </Link>
          </div>
        )}

        {/* Privacy Assurance */}
        <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-[#1f1b16]/10 bg-[#efe9df] px-4 py-2.5 text-xs text-[#1f1b16]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#16a34a]" strokeWidth={1.5} />
          <span>
            Dokumen Anda otomatis dihapus dari server dan PC toko segera setelah tercetak
          </span>
        </div>

        {/* Shop Closed Notice */}
        {shop.isShopOpen === false && (
          <div className="mt-3 rounded-xl border border-[#b45309]/30 bg-[#b45309]/10 p-4 text-xs text-[#92400e]">
            <p className="font-semibold">Toko sedang tutup sementara</p>
            <p className="mt-0.5 text-[#1f1b16]/85">
              {shop.shopClosedReason ||
                "Layanan cetak mandiri sedang ditutup sementara oleh kasir toko."}
            </p>
          </div>
        )}

        {/* Recent Orders Saved on This Phone (Anti-Lost Queue Code & Receipt) */}
        {!activeJob &&
          recentOrders.filter(
            (o) => o.shopCode.toLowerCase() === shop.shopCode.toLowerCase()
          ).length > 0 && (
            <div className="mt-3 rounded-xl border border-[#1f1b16]/10 bg-white p-3.5 text-xs">
              <p className="font-medium text-[#1f1b16]">
                Pesanan terakhir Anda di toko ini
              </p>
              <div className="mt-2 space-y-1.5">
                {recentOrders
                  .filter(
                    (o) =>
                      o.shopCode.toLowerCase() === shop.shopCode.toLowerCase()
                  )
                  .slice(0, 3)
                  .map((o) => (
                    <Link
                      key={o.jobCode}
                      href={`/track/${o.jobCode}`}
                      className="flex items-center justify-between gap-3 rounded-lg border border-[#1f1b16]/8 bg-[#f7f4ee] px-3 py-2.5 transition-colors hover:bg-[#efe9df]"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                        <span className="font-mono-num shrink-0 whitespace-nowrap rounded bg-[#1f1b16]/8 px-1.5 py-0.5 text-[11px] font-semibold text-[#1f1b16]">
                          {o.jobCode}
                        </span>
                        <span
                          title={o.fileName}
                          className="min-w-0 flex-1 truncate text-[#5e554a]"
                        >
                          {o.fileName}
                        </span>
                      </div>
                      <span className="shrink-0 whitespace-nowrap font-medium text-[#d9381e]">
                        Lacak / Bukti →
                      </span>
                    </Link>
                  ))}
              </div>
            </div>
          )}

        {/* SaaS Plan Quota / Expiry Notice */}
        {shop.canAcceptJobs === false && (
          <div className="mt-3 rounded-xl border border-[#dc2626]/25 bg-[#dc2626]/10 p-4 text-xs text-[#dc2626]">
            <p className="font-medium">Layanan cetak mandiri toko sedang dijeda</p>
            <p className="mt-0.5 text-[#1f1b16]/80">
              {shop.blockReason ||
                "Kuota atau masa aktif paket toko ini telah berakhir. Silakan hubungi petugas kasir."}
            </p>
          </div>
        )}

        {/* STEP 2: ACTIVE JOB TRACKER & PAYMENT */}
        {activeJob ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-[#1f1b16]/12 bg-[#fdfbf7] p-6">
              <div className="flex items-center justify-between border-b border-[#1f1b16]/8 pb-4">
                <div>
                  <p className="text-xs text-[#7b7266]">Nomor antrean cetak</p>
                  <p className="font-mono-num mt-0.5 text-2xl font-medium text-[#1f1b16]">
                    {activeJob.jobCode}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-[#7b7266]">Total biaya</p>
                  <p className="font-mono-num mt-0.5 text-xl font-medium text-[#d9381e]">
                    {formatRupiah(activeJob.batchTotalPrice ?? activeJob.totalPrice)}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex items-start gap-2.5 rounded-lg bg-[#f7f4ee] p-3.5 text-xs">
                <FileText
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#5e554a]"
                  strokeWidth={1.5}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-[#1f1b16]">
                    {activeJob.fileName}
                  </p>
                  <p className="font-mono-num mt-1 text-[#7b7266]">
                    {activeJob.pageCount} hal · {activeJob.copies} rangkap ·{" "}
                    {activeJob.colorMode === "COLOR"
                      ? "Warna"
                      : activeJob.colorMode === "AUTO"
                      ? "Otomatis (HP+Warna)"
                      : "Hitam Putih"}{" "}
                    ·{" "}
                    {activeJob.paperSize}
                    {activeJob.duplex ? " · Bolak-balik" : ""}
                    {activeJob.bindingType && activeJob.bindingType !== "NONE"
                      ? ` · ${getBindingLabel(activeJob.bindingType)}`
                      : ""}
                  </p>
                  {activeJob.customerNotes && (
                    <p className="mt-1.5 rounded-md border border-[#b45309]/20 bg-[#b45309]/8 px-2 py-1 text-[11px] font-medium text-[#92400e]">
                      Catatan kasir: {activeJob.customerNotes}
                    </p>
                  )}
                </div>
              </div>

              {activeJob.batchItems && activeJob.batchItems.length > 1 && (
                <div className="mt-3 rounded-lg border border-[#1f1b16]/10 bg-white p-3.5 text-xs">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="font-medium text-[#1f1b16]">
                      Rincian Keranjang ({activeJob.batchItems.length} file)
                    </span>
                    {activeJob.batchCode && (
                      <span className="font-mono-num rounded bg-[#f7f4ee] px-2 py-0.5 text-[10px] font-semibold text-[#5e554a]">
                        {activeJob.batchCode}
                      </span>
                    )}
                  </div>
                  <div className="divide-y divide-[#1f1b16]/8">
                    {activeJob.batchItems.map((bi) => (
                      <div
                        key={bi.jobCode}
                        className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-[#1f1b16]">
                            {bi.fileName}
                          </p>
                          <p className="font-mono-num text-[10px] text-[#7b7266]">
                            {bi.jobCode} · {bi.pageCount} hal × {bi.copies} ·{" "}
                            {bi.colorMode === "COLOR"
                              ? "Warna"
                              : bi.colorMode === "AUTO"
                              ? "Otomatis"
                              : "HP"}{" "}
                            · {bi.paperSize}
                            {bi.bindingType && bi.bindingType !== "NONE"
                              ? ` · ${getBindingLabel(bi.bindingType)}`
                              : ""}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-mono-num text-[11px] font-medium text-[#1f1b16]">
                            {formatRupiah(bi.totalPrice)}
                          </p>
                          <p className="text-[10px] text-[#7b7266]">
                            {bi.printStatus === "COMPLETED"
                              ? "Selesai"
                              : bi.printStatus === "PRINTING"
                              ? "Mencetak"
                              : bi.printStatus === "PENDING_APPROVAL"
                              ? "Menunggu Acc"
                              : bi.printStatus === "QUEUED"
                              ? "Antre"
                              : bi.printStatus === "HOLD_FOR_PICKUP"
                              ? "Ditahan"
                              : "Menunggu"}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Cancelled Banner */}
              {activeJob.printStatus === "CANCELLED" && (
                <div className="mt-5 rounded-xl border border-[#dc2626]/25 bg-[#dc2626]/5 p-5 text-center">
                  <AlertCircle
                    className="mx-auto h-6 w-6 text-[#dc2626]"
                    strokeWidth={1.5}
                  />
                  <p className="mt-2 text-sm font-medium text-[#1f1b16]">
                    Pesanan cetak dibatalkan
                  </p>
                  <p className="mt-1 text-xs text-[#5e554a]">
                    Antrean ini sudah dibatalkan atau melewati batas waktu bayar 30 menit. File dokumen Anda telah dihapus dari server.
                  </p>
                </div>
              )}

              {/* Payment Block if Pending & Not Cancelled */}
              {activeJob.paymentStatus === "PENDING" &&
                activeJob.printStatus !== "CANCELLED" && (
                <div className="mt-5 rounded-xl border border-[#1f1b16]/10 bg-white p-5 text-center">
                  {activeJob.paymentMethod === "QRIS" ? (
                    <>
                      <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1f1b16]">
                        <QrCode className="h-4 w-4 text-[#d9381e]" strokeWidth={1.5} />
                        <span>
                          {activeJob.paymentProvider === "MIDTRANS"
                            ? activeJob.midtransIsProd
                              ? "Pembayaran QRIS Midtrans"
                              : "QRIS Midtrans (Sandbox)"
                            : "QRIS Toko (Nominal Otomatis)"}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#7b7266]">
                        {shop.qrisName}
                      </p>

                      {qrisDataUrl && (
                        <div className="crop-frame mx-auto my-4 inline-block rounded-xl border border-[#1f1b16]/12 bg-white p-3">
                          <img
                            src={qrisDataUrl}
                            alt="QRIS Pembayaran"
                            className="h-48 w-48 object-contain"
                          />
                        </div>
                      )}

                      {activeJob.paymentProvider === "MIDTRANS" ? (
                        <div className="mt-2 space-y-3">
                          <p className="text-xs text-[#5e554a]">
                            {activeJob.midtransIsProd
                              ? "Pindai kode QRIS di atas menggunakan GoPay, OVO, DANA, ShopeePay, atau Mobile Banking. Printer bekerja otomatis setelah lunas."
                              : "Mode Sandbox Midtrans aktif. Salin tautan QRIS di bawah lalu tempelkan pada Midtrans QRIS Simulator."}
                          </p>

                          {!activeJob.midtransIsProd && activeJob.qrisUrl && (
                            <div className="rounded-lg border border-[#1f1b16]/10 bg-[#f7f4ee] p-3 text-left text-xs">
                              <p className="font-medium text-[#1f1b16]">
                                Pengujian pembayaran Midtrans Simulator
                              </p>
                              <div className="mt-2 flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(
                                      activeJob.qrisUrl || ""
                                    );
                                    setCopiedQrUrl(true);
                                    setTimeout(
                                      () => setCopiedQrUrl(false),
                                      2000
                                    );
                                  }}
                                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-[#1f1b16] px-3 py-1.5 text-xs font-medium text-[#fdfbf7]"
                                >
                                  <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                                  <span>
                                    {copiedQrUrl
                                      ? "URL QRIS tersalin"
                                      : "1. Salin URL QRIS"}
                                  </span>
                                </button>
                                <a
                                  href="https://simulator.sandbox.midtrans.com/v2/qris/index"
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1.5 rounded-md border border-[#1f1b16]/15 bg-white px-3 py-1.5 text-xs font-medium text-[#1f1b16]"
                                >
                                  <span>2. Buka simulator</span>
                                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                                </a>
                              </div>
                            </div>
                          )}

                          <button
                            type="button"
                            disabled={checkingStatus}
                            onClick={handleCheckStatusNow}
                            className="btn-action inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#1f1b16]/15 bg-[#f7f4ee] text-xs font-medium text-[#1f1b16] hover:bg-[#efe9df] disabled:opacity-60"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${
                                checkingStatus ? "animate-spin" : ""
                              }`}
                              strokeWidth={1.5}
                            />
                            <span>
                              {checkingStatus
                                ? "Memeriksa status ke Midtrans..."
                                : "Periksa status pembayaran"}
                            </span>
                          </button>
                        </div>
                      ) : (
                        <div className="mt-2 space-y-2.5 text-xs text-[#5e554a]">
                          <p>
                            Pindai kode QRIS di atas dengan GoPay, OVO, DANA, ShopeePay, atau Mobile Banking. Nominal unik{" "}
                            <strong className="font-mono-num text-[#1f1b16]">
                              {formatRupiah(activeJob.batchTotalPrice ?? activeJob.totalPrice)}
                            </strong>{" "}
                            otomatis terisi agar pembayaran langsung terverifikasi otomatis.
                          </p>
                          <p className="rounded-lg bg-[#f7f4ee] p-2.5 text-[11px] text-[#7b7266]">
                            Mohon bayar sesuai nominal tepat (termasuk 2 digit kode unik) agar printer langsung mencetak secara otomatis.
                          </p>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <Banknote
                        className="mx-auto h-8 w-8 text-[#16a34a]"
                        strokeWidth={1.5}
                      />
                      <h3 className="mt-2 text-base font-medium text-[#1f1b16]">
                        Pembayaran tunai di kasir
                      </h3>
                      <p className="mt-1 text-xs text-[#5e554a]">
                        Sebutkan kode antrean{" "}
                        <strong className="font-mono-num font-medium text-[#1f1b16]">
                          {activeJob.jobCode}
                        </strong>{" "}
                        dan bayar sejumlah{" "}
                        <strong className="font-mono-num font-medium text-[#1f1b16]">
                          {formatRupiah(activeJob.batchTotalPrice ?? activeJob.totalPrice)}
                        </strong>{" "}
                        kepada petugas kasir.
                      </p>
                    </>
                  )}

                  {shop.isTestShop && (
                    <div className="mt-4 border-t border-dashed border-purple-200 pt-3">
                      <button
                        type="button"
                        disabled={simulatingPay}
                        onClick={handleSimulatePaid}
                        className="btn-action inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-purple-700 px-4 text-xs font-medium text-white hover:bg-purple-800 disabled:opacity-60"
                      >
                        <Sparkles className="h-3.5 w-3.5" strokeWidth={1.6} />
                        <span>
                          {simulatingPay
                            ? "Memproses simulasi lunas..."
                            : "Simulasi Bayar Lunas (Khusus Toko Testing)"}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Pending Teacher / Lab Approval Banner */}
              {activeJob.printStatus === "PENDING_APPROVAL" && (
                <div className="mt-5 rounded-xl border border-blue-300 bg-blue-50 p-5 text-center">
                  <p className="text-xs font-semibold tracking-wider text-blue-800 uppercase">
                    Menunggu Persetujuan Guru / Kepala Lab
                  </p>
                  <p className="mt-1 text-sm font-medium text-[#1f1b16]">
                    Dokumen Terkirim — Belum Dicetak
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#5e554a]">
                    PIN kelas Anda memerlukan persetujuan guru atau admin lab sebelum masuk ke printer. Halaman ini akan otomatis diperbarui saat disetujui.
                  </p>
                </div>
              )}

              {/* Hold-to-Print Secret Mode Banner */}
              {activeJob.printStatus === "HOLD_FOR_PICKUP" && (
                <div className="mt-5 rounded-xl border border-purple-300 bg-purple-50 p-5 text-center">
                  <p className="text-xs font-semibold tracking-wider text-purple-800 uppercase">
                    Mode Cetak Rahasia Aktif
                  </p>
                  <p className="mt-1 text-sm font-medium text-[#1f1b16]">
                    Dokumen Lunas &amp; Ditahan Aman — Belum Dicetak
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#5e554a]">
                    File Anda ditahan aman agar tidak terbaca orang lain. Tekan
                    tombol di bawah ini saat Anda sudah berada di depan printer
                    toko.
                  </p>
                  <button
                    type="button"
                    disabled={releasingHold}
                    onClick={async () => {
                      setReleasingHold(true);
                      try {
                        const res = await fetch(
                          `/api/public/jobs/${encodeURIComponent(
                            activeJob.jobCode
                          )}`,
                          {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ action: "RELEASE_HOLD" }),
                          }
                        );
                        if (res.ok) {
                          const refreshed = await fetch(
                            `/api/public/jobs/${encodeURIComponent(
                              activeJob.jobCode
                            )}?t=${Date.now()}`,
                            { cache: "no-store" }
                          );
                          if (refreshed.ok) {
                            const j = await refreshed.json();
                            if (j.job) setActiveJob(j.job);
                          }
                        }
                      } finally {
                        setReleasingHold(false);
                      }
                    }}
                    className="btn-action mt-4 inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-purple-700 px-4 text-xs font-semibold text-white hover:bg-purple-800 disabled:opacity-60"
                  >
                    <Printer className="h-4 w-4" strokeWidth={1.75} />
                    <span>
                      {releasingHold
                        ? "Mengirim ke printer..."
                        : "Saya Sudah di Depan Printer — Mulai Cetak Sekarang"}
                    </span>
                  </button>
                </div>
              )}

              {activeJob.printStatus === "FAILED" && (
                <div className="mt-5 rounded-xl border border-[#dc2626]/25 bg-[#fef2f2] p-4 text-left">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#dc2626]" strokeWidth={1.6} />
                    <div className="text-xs">
                      <p className="font-semibold text-[#991b1b]">
                        Printer toko sedang terkendala (offline / kertas habis)
                      </p>
                      <p className="mt-1 leading-relaxed text-[#7f1d1d]">
                        Pesanan Anda sudah lunas dan file masih tersimpan aman.
                        Tunjukkan kode antrean{" "}
                        <strong className="font-mono-num">{activeJob.jobCode}</strong>{" "}
                        ke kasir untuk cetak ulang tanpa bayar lagi.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Live Status Stepper */}
              <div className="mt-6 space-y-2.5">
                <p className="text-xs font-medium text-[#7b7266]">
                  Progres pencetakan
                </p>

                {[
                  {
                    done: activeJob.paymentStatus === "PAID",
                    active: activeJob.paymentStatus === "PENDING",
                    title: "Verifikasi pembayaran",
                    desc:
                      activeJob.paymentStatus === "PAID"
                        ? "Pembayaran telah diterima"
                        : "Menunggu penyelesaian pembayaran",
                  },
                  {
                    done:
                      activeJob.printStatus === "PRINTING" ||
                      activeJob.printStatus === "COMPLETED",
                    active:
                      activeJob.printStatus === "QUEUED" ||
                      activeJob.printStatus === "PENDING_APPROVAL" ||
                      activeJob.printStatus === "HOLD_FOR_PICKUP",
                    title:
                      activeJob.jobType === "CUSTOM_SERVICE"
                        ? "Antrean pengerjaan toko"
                        : activeJob.printStatus === "PENDING_APPROVAL"
                        ? "Persetujuan Guru / Kepala Lab"
                        : "Antrean printer toko",
                    desc:
                      activeJob.jobType === "CUSTOM_SERVICE"
                        ? activeJob.printStatus === "QUEUED"
                          ? "Diterima kasir — sedang diproses manual oleh tim toko"
                          : activeJob.printStatus === "WAITING_PAYMENT"
                          ? "Masuk antrean toko setelah pembayaran lunas"
                          : "Sedang atau sudah dikerjakan oleh tim toko"
                        : activeJob.printStatus === "PENDING_APPROVAL"
                        ? "Menunggu guru atau admin lab menyetujui cetak Anda"
                        : activeJob.printStatus === "HOLD_FOR_PICKUP"
                        ? "Ditahan aman — menunggu Anda menekan Mulai Cetak di depan printer"
                        : activeJob.printStatus === "QUEUED"
                        ? "Menunggu komputer kasir mengambil dokumen"
                        : activeJob.printStatus === "WAITING_PAYMENT"
                        ? "Masuk antrean otomatis setelah pembayaran lunas"
                        : "Dokumen telah diteruskan ke printer",
                  },
                  {
                    done: activeJob.printStatus === "COMPLETED",
                    active: activeJob.printStatus === "PRINTING",
                    title:
                      activeJob.jobType === "CUSTOM_SERVICE"
                        ? "Penyelesaian layanan"
                        : "Pencetakan & penghapusan file",
                    desc:
                      activeJob.jobType === "CUSTOM_SERVICE"
                        ? activeJob.printStatus === "COMPLETED"
                          ? "Selesai dikerjakan — silakan ambil di meja kasir"
                          : "Dikerjakan manual oleh tim toko"
                        : activeJob.printStatus === "PRINTING"
                        ? "Kertas sedang keluar dari mesin printer"
                        : activeJob.printStatus === "COMPLETED"
                        ? "Selesai dicetak, silakan ambil dokumen Anda di baki printer"
                        : "Menunggu giliran cetak",
                  },
                ].map((step) => (
                  <div
                    key={step.title}
                    className={`flex items-start gap-3 rounded-lg border p-3.5 ${
                      step.done
                        ? "border-[#16a34a]/25 bg-[#16a34a]/5"
                        : step.active
                        ? "border-[#1f1b16]/20 bg-white"
                        : "border-[#1f1b16]/8 bg-[#f7f4ee]/50 opacity-60"
                    }`}
                  >
                    {step.done ? (
                      <CheckCircle2
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#16a34a]"
                        strokeWidth={1.5}
                      />
                    ) : step.active ? (
                      <Loader2
                        className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#1f1b16]"
                        strokeWidth={1.5}
                      />
                    ) : (
                      <Clock
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#7b7266]"
                        strokeWidth={1.5}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-[#1f1b16]">
                        {step.title}
                      </p>
                      <p className="mt-0.5 text-xs text-[#5e554a]">
                        {step.desc}
                      </p>
                      {step.active &&
                        step.title === "Pencetakan & penghapusan file" && (
                          <div className="mt-2.5 space-y-1">
                            <div className="flex items-center justify-between font-mono-num text-[10px] text-[#5e554a]">
                              <span>Sedang mencetak di printer toko...</span>
                              <span className="font-semibold text-[#16a34a]">
                                {printingProgressPct}%
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1f1b16]/10">
                              <div
                                className="h-full rounded-full bg-[#16a34a] transition-all duration-700"
                                style={{ width: `${printingProgressPct}%` }}
                              />
                            </div>
                          </div>
                        )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Customer Digital Receipt Card (shown once PAID) */}
              {activeJob.paymentStatus === "PAID" && (
                <div className="mt-4 rounded-xl border border-dashed border-[#1f1b16]/25 bg-[#f7f4ee] p-4 text-xs">
                  <div className="flex items-center justify-between gap-2 border-b border-dashed border-[#1f1b16]/15 pb-2.5">
                    <div>
                      <p className="font-mono-num text-[10px] tracking-wider text-[#7b7266] uppercase">
                        Bukti Antrean Digital · Lunas
                      </p>
                      <p className="font-mono-num mt-0.5 text-lg font-bold tracking-wider text-[#1f1b16]">
                        {activeJob.jobCode}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={downloadingReceipt}
                        onClick={async () => {
                          setDownloadingReceipt(true);
                          try {
                            await downloadCustomerReceiptPng({
                              shopName: shop.name,
                              shopAddress: shop.address,
                              jobCode: activeJob.jobCode,
                              createdAt: activeJob.createdAt,
                              customerName: activeJob.customerName,
                              customerNotes: activeJob.customerNotes,
                              fileName: activeJob.fileName,
                              pageCount: activeJob.pageCount,
                              pageRange: activeJob.pageRange,
                              copies: activeJob.copies,
                              colorMode: activeJob.colorMode,
                              paperSize: activeJob.paperSize,
                              duplex: activeJob.duplex,
                              bindingType: activeJob.bindingType,
                              bindingPrice: activeJob.bindingPrice,
                              paymentMethod: activeJob.paymentMethod,
                              totalPrice: activeJob.batchTotalPrice ?? activeJob.totalPrice,
                            });
                          } finally {
                            setDownloadingReceipt(false);
                          }
                        }}
                        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#1f1b16] px-2.5 text-[11px] font-medium text-[#fdfbf7] hover:bg-[#333] disabled:opacity-60"
                      >
                        <Download className="h-3 w-3" strokeWidth={1.6} />
                        <span>
                          {downloadingReceipt ? "Menyiapkan..." : "Unduh Bukti"}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const txt = [
                            `BUKTI CETAK — ${shop.name}`,
                            `Kode Antrean: ${activeJob.jobCode}`,
                            `File: ${activeJob.fileName}`,
                            `Rincian: ${activeJob.pageCount} hal (${activeJob.pageRange}) x${activeJob.copies} · ${activeJob.colorMode === "COLOR" ? "Warna" : activeJob.colorMode === "AUTO" ? "Otomatis" : "HP"} · ${activeJob.paperSize}${activeJob.duplex ? " · Bolak-balik" : ""}${activeJob.bindingType && activeJob.bindingType !== "NONE" ? ` · ${getBindingLabel(activeJob.bindingType)}` : ""}`,
                            `Bayar: ${activeJob.paymentMethod} (LUNAS)`,
                            `Total: ${formatRupiah(activeJob.batchTotalPrice ?? activeJob.totalPrice)}`,
                          ].join("\n");
                          navigator.clipboard.writeText(txt);
                          setCopiedReceipt(true);
                          setTimeout(() => setCopiedReceipt(false), 2000);
                        }}
                        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#1f1b16]/15 bg-white px-2.5 text-[11px] font-medium text-[#1f1b16] hover:bg-[#efe9df]"
                      >
                        <Copy className="h-3 w-3" strokeWidth={1.5} />
                        <span>{copiedReceipt ? "Tersalin!" : "Salin Bukti"}</span>
                      </button>
                    </div>
                  </div>
                  <div className="mt-2.5 space-y-1 text-[11px] text-[#5e554a]">
                    <div className="flex justify-between gap-2">
                      <span>Dokumen</span>
                      <span className="max-w-[200px] truncate font-medium text-[#1f1b16]">
                        {activeJob.fileName}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>Rincian</span>
                      <span className="font-mono-num text-right text-[#1f1b16]">
                        {activeJob.jobType === "CUSTOM_SERVICE" ? (
                          <>
                            {activeJob.copies}{" "}
                            {activeJob.serviceUnit || "pcs"} · Layanan Custom
                          </>
                        ) : (
                          <>
                            {activeJob.pageCount} hal × {activeJob.copies} ·{" "}
                            {activeJob.colorMode === "COLOR"
                              ? "Warna"
                              : activeJob.colorMode === "AUTO"
                              ? "Otomatis"
                              : "HP"}{" "}
                            · {activeJob.paperSize}
                            {activeJob.bindingType &&
                            activeJob.bindingType !== "NONE"
                              ? ` · ${getBindingLabel(activeJob.bindingType)}`
                              : ""}
                          </>
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 pt-1 font-medium text-[#1f1b16]">
                      <span>
                        {activeJob.paymentMethod === "QUOTA_PIN"
                          ? `PIN Kuota (${activeJob.quotaLabel || "Sekolah"})`
                          : `Total Dibayar (${activeJob.paymentMethod})`}
                      </span>
                      <span className="font-mono-num text-[#16a34a]">
                        {activeJob.paymentMethod === "QUOTA_PIN"
                          ? "Rp 0 (Kuota)"
                          : formatRupiah(activeJob.batchTotalPrice ?? activeJob.totalPrice)}
                      </span>
                    </div>
                    {activeJob.customerNotes && (
                      <div className="flex justify-between gap-2">
                        <span>Catatan</span>
                        <span className="max-w-[200px] text-right font-medium text-[#92400e]">
                          {activeJob.customerNotes}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-dashed border-[#1f1b16]/12 pt-2 text-[10px] text-[#7b7266]">
                    <span>
                      Tunjukkan kode antrean di atas saat mengambil hasil cetakan di meja kasir.
                    </span>
                    <Link
                      href={`/track/${activeJob.jobCode}`}
                      className="shrink-0 font-medium text-[#d9381e] underline"
                    >
                      Link Lacak Permanen →
                    </Link>
                  </div>
                </div>
              )}

              {/* Privacy Deleted Banner */}
              {activeJob.fileDeletedAt && (
                <div className="mt-4 flex items-center gap-2.5 rounded-lg border border-[#16a34a]/30 bg-[#16a34a]/10 p-3.5 text-xs text-[#1f1b16]">
                  <Trash2
                    className="h-4 w-4 shrink-0 text-[#16a34a]"
                    strokeWidth={1.5}
                  />
                  <span>
                    File dokumen Anda telah dihapus permanen dari server pada pukul{" "}
                    <span className="font-mono-num font-medium">
                      {new Date(activeJob.fileDeletedAt).toLocaleTimeString(
                        "id-ID"
                      )}
                    </span>
                  </span>
                </div>
              )}

              {activeJob.printStatus === "COMPLETED" && (
                <CustomerRatingCard
                  jobCode={activeJob.jobCode}
                  shopName={shop.name}
                  initialScore={activeJob.ratingScore}
                  initialTags={activeJob.ratingTags}
                  initialComment={activeJob.ratingComment}
                  onRated={(r) =>
                    setActiveJob((prev) =>
                      prev
                        ? {
                            ...prev,
                            ratingScore: r.ratingScore,
                            ratingTags: r.ratingTags,
                            ratingComment: r.ratingComment,
                          }
                        : prev
                    )
                  }
                />
              )}

              {activeJob.paymentStatus === "PENDING" &&
                activeJob.printStatus === "WAITING_PAYMENT" && (
                  <div className="mt-4 space-y-2">
                    <p className="text-center text-[11px] text-[#7b7266]">
                      Pesanan otomatis dibatalkan &amp; file dihapus jika belum dibayar dalam 30 menit.
                    </p>
                    <button
                      type="button"
                      disabled={cancellingOrder}
                      onClick={handleCancelOrder}
                      className="btn-action h-10 w-full cursor-pointer rounded-lg border border-[#dc2626]/30 bg-white text-xs font-medium text-[#dc2626] hover:bg-[#dc2626]/5 disabled:opacity-50"
                    >
                      {cancellingOrder
                        ? "Membatalkan pesanan..."
                        : "Batalkan pesanan & hapus file"}
                    </button>
                  </div>
                )}

              <button
                onClick={resetOrder}
                className="btn-action mt-3 h-10 w-full cursor-pointer rounded-lg border border-[#1f1b16]/15 bg-white text-xs font-medium text-[#1f1b16] hover:bg-[#efe9df]"
              >
                Cetak dokumen lainnya
              </button>
            </div>
          </div>
        ) : (
          /* STEP 1: UPLOAD & PRINT OPTIONS OR CUSTOM SERVICE FORM */
          <div className="mt-5">
            {(shop.customServices?.length || 0) > 0 && (
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#1f1b16]/12 bg-[#f7f4ee] p-1">
                <button
                  type="button"
                  onClick={() => setPortalMode("DOCUMENT")}
                  className={`cursor-pointer rounded-lg px-3 py-2 text-xs font-medium transition-all ${
                    portalMode === "DOCUMENT"
                      ? "bg-[#1f1b16] text-[#fdfbf7] shadow-xs"
                      : "text-[#5e554a] hover:text-[#1f1b16]"
                  }`}
                >
                  Cetak Dokumen (A4/F4)
                </button>
                <button
                  type="button"
                  onClick={() => setPortalMode("CUSTOM_SERVICE")}
                  className={`cursor-pointer rounded-lg px-3 py-2 text-xs font-medium transition-all ${
                    portalMode === "CUSTOM_SERVICE"
                      ? "bg-[#1f1b16] text-[#fdfbf7] shadow-xs"
                      : "text-[#5e554a] hover:text-[#1f1b16]"
                  }`}
                >
                  Layanan Lainnya ({shop.customServices?.length || 0})
                </button>
              </div>
            )}

            {portalMode === "CUSTOM_SERVICE" &&
            (shop.customServices?.length || 0) > 0 ? (
              <CustomerCustomServiceForm
                shopCode={shop.shopCode}
                shopName={shop.name}
                hasQrisPayment={shop.hasQrisPayment !== false}
                isShopOpen={shop.isShopOpen !== false}
                canAcceptJobs={shop.canAcceptJobs !== false}
                services={shop.customServices || []}
                onOrderCreated={(job) => {
                  setActiveJob(job);
                  if (typeof window !== "undefined") {
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }
                }}
              />
            ) : (
              <form onSubmit={handleUploadAndOrder} className="mt-4 space-y-4">
            {shop.accountType === "SCHOOL_LAB" && shop.quotaOnlyMode && (
              <div className="rounded-xl border border-[#16a34a]/30 bg-[#16a34a]/8 px-4 py-3 text-xs text-[#15803d]">
                <strong>Portal Cetak Sekolah / Lab</strong> — Menggunakan{" "}
                <strong>Kode PIN Kuota</strong> (tanpa QRIS/tunai). Wajib isi Nama Lengkap &amp; Kelas sebelum mengirim file.
              </div>
            )}

            {submitError && (
              <div className="rounded-lg border border-[#dc2626]/20 bg-[#dc2626]/10 p-3.5 text-xs font-medium text-[#dc2626]">
                {submitError}
              </div>
            )}

            {cartItems.length > 0 && (
              <div className="rounded-xl border border-[#d9381e]/25 bg-[#fdfbf7] p-4 sm:p-5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#1f1b16]">
                    Keranjang Cetak ({cartItems.length} file · 1× bayar QRIS)
                  </p>
                  <span className="font-mono-num text-xs font-semibold text-[#d9381e]">
                    {formatRupiah(cartSubtotal)}
                  </span>
                </div>
                <div className="divide-y divide-[#1f1b16]/8 rounded-lg border border-[#1f1b16]/10 bg-white">
                  {cartItems.map((item, idx) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2.5 px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-[#1f1b16]">
                          {idx + 1}. {item.fileName}
                        </p>
                        <p className="font-mono-num mt-0.5 text-[11px] text-[#7b7266]">
                          {item.effectivePages} hal × {item.copies} ·{" "}
                          {item.colorMode === "COLOR"
                            ? "Warna"
                            : item.colorMode === "AUTO"
                            ? "Otomatis (HP+Warna)"
                            : "Hitam Putih"}{" "}
                          · {item.paperSize}
                          {item.duplex ? " · Bolak-balik" : ""}
                          {item.bindingType !== "NONE"
                            ? ` · ${getBindingLabel(item.bindingType)}`
                            : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono-num font-semibold text-[#1f1b16]">
                          {formatRupiah(item.subtotal)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCartItems((prev) =>
                              prev.filter((c) => c.id !== item.id)
                            )
                          }
                          aria-label={`Hapus ${item.fileName} dari keranjang`}
                          className="cursor-pointer rounded-md p-1 text-[#7b7266] hover:bg-[#dc2626]/10 hover:text-[#dc2626]"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* File Dropzone (Single or Multi-File 1x QRIS) */}
            <div className="rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7] p-5">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-[#1f1b16]">
                  1. Pilih dokumen PDF, Word/Office, atau foto
                </label>
                {selectedFiles.length > 1 && (
                  <span className="font-mono-num rounded bg-[#16a34a]/10 px-2 py-0.5 text-[10px] font-semibold text-[#15803d]">
                    {selectedFiles.length} file · 1× bayar
                  </span>
                )}
              </div>

              {selectedFiles.length === 0 ? (
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#1f1b16]/25 bg-[#f7f4ee]/70 px-4 py-7 text-center transition-colors hover:border-[#1f1b16] hover:bg-[#efe9df]/50">
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      handleFilesAdd(e.target.files);
                      e.target.value = "";
                    }}
                    className="hidden"
                  />
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#1f1b16]/12 bg-white text-[#1f1b16]">
                    {countingPages ? (
                      <Loader2 className="h-5 w-5 animate-spin text-[#d9381e]" strokeWidth={1.5} />
                    ) : (
                      <UploadCloud className="h-5 w-5" strokeWidth={1.5} />
                    )}
                  </div>
                  <p className="mt-3 text-sm font-medium text-[#1f1b16]">
                    {countingPages
                      ? "Mengonversi & menghitung halaman dokumen..."
                      : "Ketuk untuk memilih 1 atau beberapa file dari HP"}
                  </p>
                  <p className="mt-1 text-xs text-[#7b7266]">
                    PDF, Word (.docx), Excel, PPT, JPG, PNG, WEBP · Maks. 10 file dalam 1× bayar
                  </p>
                </label>
              ) : (
                <div className="space-y-3">
                  {selectedFiles.length === 1 && filePreviewUrl && (
                    <div className="flex justify-center rounded-xl border border-[#1f1b16]/12 bg-white p-2">
                      <img
                        src={filePreviewUrl}
                        alt={`Pratinjau ${selectedFiles[0].file.name}`}
                        className="max-h-36 max-w-[240px] rounded-lg object-contain"
                      />
                    </div>
                  )}

                  <div className="divide-y divide-[#1f1b16]/8 rounded-xl border border-[#1f1b16]/12 bg-white">
                    {selectedFiles.map((item, idx) => (
                      <div
                        key={`${item.file.name}-${idx}`}
                        className="flex items-center justify-between gap-2.5 px-3 py-2.5 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1f1b16] text-[#fdfbf7]">
                            <FileText className="h-4 w-4" strokeWidth={1.5} />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-[#1f1b16]">
                              {item.file.name}
                            </p>
                            <p className="font-mono-num text-[11px] text-[#7b7266]">
                              {item.pages} hal ·{" "}
                              {(item.file.size / 1024 / 1024).toFixed(2)} MB
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openFilePreview(item.file, item.pages)}
                            title="Pratinjau dokumen"
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#1f1b16]/12 bg-[#f7f4ee] px-2 py-1 text-[11px] font-medium text-[#1f1b16] hover:bg-[#efe9df]"
                          >
                            <Eye className="h-3.5 w-3.5" strokeWidth={1.5} />
                            <span>Pratinjau</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveFile(idx)}
                            title="Hapus file ini"
                            className="cursor-pointer rounded-md p-1.5 text-[#7b7266] hover:bg-[#dc2626]/10 hover:text-[#dc2626]"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono-num text-[#5e554a]">
                      {countingPages
                        ? "Menghitung halaman..."
                        : `Total: ${selectedFiles.length} file · ${detectedPages} halaman`}
                    </span>
                    {selectedFiles.length < 10 && (
                      <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#1f1b16]/15 bg-white px-3 py-1.5 text-xs font-medium text-[#1f1b16] hover:bg-[#efe9df]">
                        <input
                          type="file"
                          multiple
                          accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,image/jpeg,image/png,image/webp"
                          onChange={(e) => {
                            handleFilesAdd(e.target.files);
                            e.target.value = "";
                          }}
                          className="hidden"
                        />
                        <Plus className="h-3.5 w-3.5 text-[#d9381e]" strokeWidth={2} />
                        <span>Tambah file lagi</span>
                      </label>
                    )}
                  </div>

                  {hasConvertedOffice && (
                    <div className="rounded-lg border border-amber-300/60 bg-amber-50/90 px-3 py-2 text-[11px] leading-relaxed text-amber-950">
                      File Word/Office dikonversi otomatis ke PDF. Tekan{" "}
                      <strong>Pratinjau</strong> untuk memastikan margin &amp;
                      halaman sudah pas. Untuk layout 100% identik (font khusus
                      / skripsi), disarankan simpan sebagai <strong>PDF</strong>{" "}
                      langsung dari Microsoft Word atau Canva.
                    </div>
                  )}
                </div>
              )}
              {/* Add-On Generator Grid Pas Foto (Aktif di paket PREMIUM, Add-On Pas Foto, atau Toko Testing) */}
              {(ENABLE_PASFOTO_GRID || shop.allowPasFoto || shop.isTestShop) && (
                <div className="mt-3 border-t border-[#1f1b16]/8 pt-3">
                  <button
                    type="button"
                    onClick={() => setShowPasFotoModal(true)}
                    className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#1f1b16]/15 bg-white text-xs font-medium text-[#1f1b16] hover:bg-[#efe9df]"
                  >
                    <Camera className="h-3.5 w-3.5 text-[#d9381e]" strokeWidth={1.6} />
                    <span>Susun Grid Pas Foto Otomatis (2×3, 3×4, 4×6)</span>
                  </button>
                </div>
              )}
            </div>

            {/* Print Options */}
            <div className="space-y-4 rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7] p-5">
              <p className="text-xs font-medium text-[#1f1b16]">
                2. Pengaturan cetak kertas
              </p>

              <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
                <div>
                  <label className="mb-1 block text-xs text-[#5e554a]">
                    {shop.accountType === "SCHOOL_LAB" && shop.quotaOnlyMode
                      ? "Nama lengkap & kelas / NIS (wajib) *"
                      : "Nama pemesan (penanda baki)"}
                  </label>
                  <input
                    required={Boolean(
                      shop.accountType === "SCHOOL_LAB" && shop.quotaOnlyMode
                    )}
                    placeholder={
                      shop.accountType === "SCHOOL_LAB" && shop.quotaOnlyMode
                        ? "Contoh: Budi Santoso — XI DKV 1"
                        : "Contoh: Andi"
                    }
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#1f1b16]/12 bg-white px-3.5 text-sm outline-none focus:border-[#1f1b16]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#5e554a]">
                    No. WA (opsional · info siap ambil)
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    placeholder="Contoh: 0812xxxxxxxx"
                    value={customerWhatsapp}
                    onChange={(e) => setCustomerWhatsapp(e.target.value)}
                    className="font-mono-num h-10 w-full rounded-lg border border-[#1f1b16]/12 bg-white px-3.5 text-sm outline-none focus:border-[#1f1b16]"
                  />
                </div>
              </div>

              {/* Color Mode — Hidden when PHOTO_4X6 since Photo uses fixed photoPrice */}
              {paperSize !== "PHOTO_4X6" && (
                <div className="space-y-2">
                  <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3">
                    <button
                      type="button"
                      onClick={() => {
                        userOverrodeColorRef.current = true;
                        setColorMode("BW");
                      }}
                      className={`flex cursor-pointer flex-col items-start rounded-xl border p-2.5 text-left transition-colors ${
                        colorMode === "BW"
                          ? "border-2 border-[#1f1b16] bg-white"
                          : "border-[#1f1b16]/10 bg-[#f7f4ee]/60"
                      }`}
                    >
                      <FileText
                        className="h-4 w-4 shrink-0 text-[#5e554a]"
                        strokeWidth={1.5}
                      />
                      <p className="mt-1.5 text-xs font-medium text-[#1f1b16]">
                        Hitam Putih
                      </p>
                      <p className="font-mono-num mt-0.5 text-[11px] text-[#7b7266]">
                        {formatRupiah(shop.bwPrice)}/lbr
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        userOverrodeColorRef.current = true;
                        setColorMode("COLOR");
                      }}
                      className={`flex cursor-pointer flex-col items-start rounded-xl border p-2.5 text-left transition-colors ${
                        colorMode === "COLOR"
                          ? "border-2 border-[#d9381e] bg-white"
                          : "border-[#1f1b16]/10 bg-[#f7f4ee]/60"
                      }`}
                    >
                      <Palette
                        className="h-4 w-4 shrink-0 text-[#d9381e]"
                        strokeWidth={1.5}
                      />
                      <p className="mt-1.5 text-xs font-medium text-[#1f1b16]">
                        Warna Semua
                      </p>
                      <p className="font-mono-num mt-0.5 text-[11px] text-[#7b7266]">
                        {formatRupiah(shop.colorPrice)}/lbr
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        userOverrodeColorRef.current = true;
                        setColorMode("AUTO");
                      }}
                      className={`flex cursor-pointer flex-col items-start rounded-xl border p-2.5 text-left transition-colors ${
                        colorMode === "AUTO"
                          ? "border-2 border-[#16a34a] bg-white"
                          : "border-[#1f1b16]/10 bg-[#f7f4ee]/60"
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <Sparkles
                          className="h-4 w-4 shrink-0 text-[#16a34a]"
                          strokeWidth={1.6}
                        />
                        <span className="rounded bg-[#16a34a]/12 px-1.5 py-0.5 font-mono-num text-[9px] font-semibold text-[#15803d]">
                          HEMAT
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs font-medium text-[#1f1b16]">
                        Otomatis
                      </p>
                      <p className="mt-0.5 text-[10px] leading-tight text-[#7b7266]">
                        Deteksi HP/Warna
                      </p>
                    </button>
                  </div>

                  {selectedFiles.length > 0 && analyzingColor && colorMode !== "AUTO" && (
                    <div className="flex items-center gap-1.5 rounded-lg border border-[#16a34a]/25 bg-[#16a34a]/8 px-3 py-2 text-[11px] text-[#15803d]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.6} />
                      <span>Mendeteksi halaman hitam-putih &amp; warna otomatis...</span>
                    </div>
                  )}

                  {selectedFiles.length > 0 && !analyzingColor && colorAnalysis && colorMode !== "AUTO" && (
                    <div className="rounded-lg border border-[#1f1b16]/10 bg-[#f7f4ee]/80 px-3 py-2 text-[11px] text-[#5e554a]">
                      {colorAnalysis.colorPageNumbers.length === 0 ? (
                        <span>
                          Terdeteksi otomatis: <strong className="text-[#1f1b16]">Semua halaman Hitam Putih</strong>.
                        </span>
                      ) : colorAnalysis.bwPageNumbers.length === 0 ? (
                        <span>
                          Terdeteksi otomatis: <strong className="text-[#1f1b16]">Semua halaman Berwarna</strong> (pilih Hitam Putih jika ingin cetak hemat).
                        </span>
                      ) : (
                        <span>
                          Terdeteksi <strong className="text-[#1f1b16]">{colorAnalysis.bwPageNumbers.length} hal Hitam Putih + {colorAnalysis.colorPageNumbers.length} hal Warna</strong>. Gunakan mode <strong>Otomatis</strong> untuk tarif paling hemat.
                        </span>
                      )}
                    </div>
                  )}

                  {colorMode === "AUTO" && (
                    <div className="rounded-lg border border-[#16a34a]/25 bg-[#16a34a]/8 px-3 py-2 text-[11px] text-[#1f1b16]">
                      {selectedFiles.length === 0 ? (
                        <span>
                          Halaman teks dihitung tarif Hitam Putih, halaman bergambar dihitung tarif Warna — lebih hemat tanpa perlu pisah file.
                        </span>
                      ) : analyzingColor ? (
                        <span className="inline-flex items-center gap-1.5 text-[#15803d]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.6} />
                          <span>Memindai halaman warna &amp; hitam-putih...</span>
                        </span>
                      ) : autoSplitCounts ? (
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-mono-num font-medium text-[#15803d]">
                            Terdeteksi: {autoSplitCounts.bwCount} hal Hitam Putih +{" "}
                            {autoSplitCounts.colorCount} hal Warna
                          </span>
                          {autoSplitCounts.bwCount > 0 &&
                            autoSplitCounts.colorCount > 0 &&
                            shop.colorPrice > shop.bwPrice && (
                              <span className="font-mono-num rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#15803d]">
                                Hemat{" "}
                                {formatRupiah(
                                  autoSplitCounts.bwCount *
                                    (shop.colorPrice - shop.bwPrice) *
                                    copies
                                )}
                              </span>
                            )}
                        </div>
                      ) : (
                        <span>
                          Tarif otomatis dihitung terpisah per halaman HP &amp; Warna di server.
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Copies — Always visible for quick 3-step checkout */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#1f1b16]/10 bg-white px-3.5 py-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#1f1b16]">
                    Jumlah rangkap
                  </label>
                  <p className="text-[11px] text-[#7b7266]">
                    {detectedPages > 0
                      ? `${priceCalc.effectivePages} hal × ${copies} rangkap`
                      : "Atur jumlah salinan cetak"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCopies((c) => Math.max(1, c - 1))}
                    aria-label="Kurangi rangkap"
                    className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#1f1b16]/12 bg-[#f7f4ee] text-[#1f1b16] hover:bg-[#efe9df]"
                  >
                    <Minus className="h-4 w-4" strokeWidth={1.5} />
                  </button>
                  <span className="font-mono-num min-w-[36px] text-center text-sm font-semibold text-[#1f1b16]">
                    {copies}×
                  </span>
                  <button
                    type="button"
                    onClick={() => setCopies((c) => Math.min(50, c + 1))}
                    aria-label="Tambah rangkap"
                    className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#1f1b16]/12 bg-[#f7f4ee] text-[#1f1b16] hover:bg-[#efe9df]"
                  >
                    <Plus className="h-4 w-4" strokeWidth={1.5} />
                  </button>
                </div>
              </div>

              {/* Collapsible Advanced Print Options */}
              {(() => {
                const activeTags: string[] = [];
                if (paperSize === "F4") activeTags.push("F4/Folio");
                else if (paperSize === "PHOTO_4X6") activeTags.push("Foto 4×6");
                if (
                  pageRange.trim() &&
                  pageRange.trim().toUpperCase() !== "ALL"
                ) {
                  activeTags.push(`Hal. ${pageRange.trim()}`);
                }
                if (duplex && paperSize !== "PHOTO_4X6") {
                  activeTags.push("Bolak-balik");
                }
                if (printQuality === "HIGH") {
                  activeTags.push("High Quality");
                }
                if (bindingType !== "NONE" && paperSize !== "PHOTO_4X6") {
                  activeTags.push(getBindingLabel(bindingType));
                }
                if (customerNotes.trim()) activeTags.push("Catatan");
                if (shop.allowHoldPrint && holdUntilArrival) {
                  activeTags.push("Cetak Rahasia");
                }

                return (
                  <div className="overflow-hidden rounded-xl border border-[#1f1b16]/10 bg-[#f7f4ee]/60">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedPrintOpts((v) => !v)}
                      aria-expanded={showAdvancedPrintOpts}
                      className="flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-3 text-left transition-colors hover:bg-[#efe9df]/60"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#1f1b16]">
                          Opsi Cetak Lanjutan
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-[#7b7266]">
                          {activeTags.length > 0
                            ? `Aktif: ${activeTags.join(" · ")}`
                            : "Kertas F4/Foto, rentang halaman, bolak-balik, jilid & catatan"}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {activeTags.length > 0 && (
                          <span className="font-mono-num rounded-full bg-[#1f1b16] px-2 py-0.5 text-[10px] font-semibold text-[#fdfbf7]">
                            {activeTags.length}
                          </span>
                        )}
                        <ChevronDown
                          className={`h-4 w-4 text-[#5e554a] transition-transform duration-150 ${
                            showAdvancedPrintOpts ? "rotate-180" : ""
                          }`}
                          strokeWidth={1.75}
                        />
                      </div>
                    </button>

                    {showAdvancedPrintOpts && (
                      <div className="space-y-4 border-t border-[#1f1b16]/10 bg-[#fdfbf7] px-3.5 pt-3.5 pb-4">
              {/* Paper Size */}
              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs text-[#5e554a]">
                    Ukuran kertas
                  </label>
                  {detectedPaperInfo ? (
                    <span className="inline-flex items-center gap-1 rounded-md border border-[#16a34a]/25 bg-[#16a34a]/10 px-2 py-0.5 font-mono-num text-[10px] font-medium text-[#15803d]">
                      <Sparkles className="h-3 w-3 shrink-0" strokeWidth={1.6} />
                      <span>
                        Terdeteksi: {detectedPaperInfo.detectedLabel} (
                        {detectedPaperInfo.widthMm}×{detectedPaperInfo.heightMm}{" "}
                        mm · {detectedPaperInfo.orientation}
                        {detectedPaperInfo.isMixed ? " · Campuran" : ""})
                      </span>
                    </span>
                  ) : shop.allowExtraPaper === false ? (
                    <span className="text-[11px] text-[#7b7266]">
                      F4 &amp; Foto 4×6 tersedia mulai paket berbayar
                    </span>
                  ) : null}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: "A4" as const, label: "A4 Standar", locked: false },
                    {
                      id: "F4" as const,
                      label: "F4 / Folio",
                      locked: shop.allowExtraPaper === false,
                    },
                    {
                      id: "PHOTO_4X6" as const,
                      label: "Foto 4×6",
                      locked: shop.allowExtraPaper === false,
                    },
                  ].map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      disabled={s.locked}
                      onClick={() => setPaperSize(s.id)}
                      className={`flex min-h-[38px] cursor-pointer flex-col items-center justify-center rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        paperSize === s.id
                          ? "border-[#1f1b16] bg-[#1f1b16] text-[#fdfbf7]"
                          : "border-[#1f1b16]/12 bg-white text-[#1f1b16] hover:bg-[#efe9df]"
                      }`}
                    >
                      <span>{s.label}</span>
                      {s.id === "F4" && !s.locked && (shop.f4ExtraPrice ?? 100) > 0 && (
                        <span
                          className={`font-mono-num text-[10px] font-normal ${
                            paperSize === s.id ? "text-[#fdfbf7]/75" : "text-[#7b7266]"
                          }`}
                        >
                          +{formatRupiah(shop.f4ExtraPrice ?? 100)}/lbr
                        </span>
                      )}
                      {s.locked && (
                        <span className="text-[10px] font-normal text-[#7b7266]">
                          Paket Pro
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                {detectedPaperInfo &&
                  detectedPaperInfo.recommendedPaper !== paperSize && (
                    <p className="mt-2 rounded-lg border border-[#d97706]/25 bg-[#d97706]/8 px-3 py-1.5 text-[11px] text-[#92400e]">
                      {shop.allowExtraPaper === false &&
                      detectedPaperInfo.recommendedPaper !== "A4" ? (
                        <>
                          Dokumen asli berukuran{" "}
                          <strong>{detectedPaperInfo.detectedLabel}</strong> (
                          {detectedPaperInfo.widthMm}×{detectedPaperInfo.heightMm}{" "}
                          mm). Toko ini hanya mengaktifkan kertas A4, sehingga hasil cetak akan disesuaikan skalanya ke A4.
                        </>
                      ) : (
                        <>
                          Dokumen asli terdeteksi{" "}
                          <strong>{detectedPaperInfo.detectedLabel}</strong> (
                          {detectedPaperInfo.widthMm}×{detectedPaperInfo.heightMm}{" "}
                          mm). Printer akan menyesuaikan skala ke{" "}
                          <strong>
                            {paperSize === "F4"
                              ? "F4 / Folio"
                              : paperSize === "PHOTO_4X6"
                              ? "Foto 4×6"
                              : "A4"}
                          </strong>
                          .
                        </>
                      )}
                    </p>
                  )}
              </div>

              {/* Print Quality */}
              <div>
                <label className="mb-1.5 block text-xs text-[#5e554a]">
                  Kualitas cetak
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPrintQuality("STANDARD")}
                    className={`flex min-h-[38px] cursor-pointer flex-col items-center justify-center rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      printQuality === "STANDARD"
                        ? "border-[#1f1b16] bg-[#1f1b16] text-[#fdfbf7]"
                        : "border-[#1f1b16]/12 bg-white text-[#1f1b16] hover:bg-[#efe9df]"
                    }`}
                  >
                    <span>Standar</span>
                    <span
                      className={`text-[10px] font-normal ${
                        printQuality === "STANDARD"
                          ? "text-[#fdfbf7]/75"
                          : "text-[#7b7266]"
                      }`}
                    >
                      Cepat · Dokumen harian
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintQuality("HIGH")}
                    className={`flex min-h-[38px] cursor-pointer flex-col items-center justify-center rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      printQuality === "HIGH"
                        ? "border-[#16a34a] bg-[#16a34a] text-white"
                        : "border-[#1f1b16]/12 bg-white text-[#1f1b16] hover:bg-[#efe9df]"
                    }`}
                  >
                    <span>High Quality</span>
                    <span
                      className={`text-[10px] font-normal ${
                        printQuality === "HIGH"
                          ? "text-white/85"
                          : "text-[#7b7266]"
                      }`}
                    >
                      Tajam · Foto &amp; Desain
                    </span>
                  </button>
                </div>
              </div>

              {/* Page Range */}
              <div>
                <label className="mb-1.5 block text-xs text-[#5e554a]">
                  Rentang halaman (Semua / mis. 1-5, 8)
                </label>
                <input
                  value={pageRange}
                  onChange={(e) => setPageRange(e.target.value)}
                  placeholder="ALL (Semua halaman)"
                  className="font-mono-num h-10 w-full rounded-lg border border-[#1f1b16]/12 bg-white px-3.5 text-sm font-medium outline-none focus:border-[#1f1b16]"
                />
              </div>

              {/* Quick Page Range Pills when document has multiple pages */}
              {detectedPages > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#f7f4ee] px-3 py-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[#7b7266]">Pilih cepat:</span>
                    {[
                      { label: `Semua (1-${detectedPages})`, val: "ALL" },
                      { label: "Hal. 1", val: "1" },
                      ...(detectedPages >= 5 ? [{ label: "1-5", val: "1-5" }] : []),
                      ...(detectedPages >= 10 ? [{ label: "1-10", val: "1-10" }] : []),
                    ].map((preset) => (
                      <button
                        key={preset.val}
                        type="button"
                        onClick={() => setPageRange(preset.val)}
                        className={`cursor-pointer rounded-md px-2 py-0.5 font-mono-num font-medium transition-colors ${
                          pageRange.trim().toUpperCase() === preset.val
                            ? "bg-[#1f1b16] text-[#fdfbf7]"
                            : "border border-[#1f1b16]/12 bg-white text-[#1f1b16] hover:bg-[#efe9df]"
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <span className="font-mono-num font-medium text-[#1f1b16]">
                    Dicetak: {priceCalc.effectivePages} / {detectedPages} hal
                  </span>
                </div>
              )}

              {/* Duplex toggle */}
              {paperSize !== "PHOTO_4X6" && shop.allowDuplex !== false && (
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[#1f1b16]/10 bg-[#f7f4ee] px-4 py-3">
                  <div>
                    <p className="text-xs font-medium text-[#1f1b16]">
                      Cetak bolak-balik (2 sisi)
                    </p>
                    <p className="text-xs text-[#7b7266]">
                      Hemat kertas dengan potongan {shop.duplexDiscount}% (minimal 2 halaman)
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={duplex}
                    onChange={(e) => setDuplex(e.target.checked)}
                    className="h-4 w-4 accent-[#1f1b16]"
                  />
                </label>
              )}

              {/* Add-on Binding / Finishing */}
              {paperSize !== "PHOTO_4X6" &&
                ((shop.bindingLakbanPrice ?? 3000) > 0 ||
                  (shop.bindingMikaPrice ?? 5000) > 0 ||
                  (shop.bindingSpiralPrice ?? 10000) > 0) && (
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-1.5 text-xs text-[#5e554a]">
                        <BookOpen className="h-3.5 w-3.5 text-[#d9381e]" strokeWidth={1.5} />
                        <span>Tambah Jilid / Finishing (opsional)</span>
                      </label>
                      {bindingType !== "NONE" && (
                        <span className="font-mono-num text-[11px] font-medium text-[#d9381e]">
                          +{formatRupiah(priceCalc.bindingTotal)}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
                      {(
                        [
                          { id: "NONE" as const, label: "Tanpa Jilid", price: 0 },
                          {
                            id: "LAKBAN" as const,
                            label: "Jilid Lakban",
                            price: shop.bindingLakbanPrice ?? 3000,
                          },
                          {
                            id: "MIKA" as const,
                            label: "Jilid Mika + Lakban",
                            price: shop.bindingMikaPrice ?? 5000,
                          },
                          {
                            id: "SPIRAL" as const,
                            label: "Jilid Spiral",
                            price: shop.bindingSpiralPrice ?? 10000,
                          },
                        ] as const
                      )
                        .filter((opt) => opt.id === "NONE" || opt.price > 0)
                        .map((opt) => {
                          const active = bindingType === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setBindingType(opt.id)}
                              className={`flex cursor-pointer flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors ${
                                active
                                  ? "border-2 border-[#1f1b16] bg-white"
                                  : "border-[#1f1b16]/12 bg-[#f7f4ee]/60 hover:bg-[#efe9df]/60"
                              }`}
                            >
                              <span className="text-xs font-medium text-[#1f1b16]">
                                {opt.label}
                              </span>
                              <span className="font-mono-num mt-0.5 text-[11px] text-[#7b7266]">
                                {opt.price > 0
                                  ? `+${formatRupiah(opt.price)}/eks`
                                  : "Gratis"}
                              </span>
                            </button>
                          );
                        })}
                    </div>
                  </div>
                )}

              {/* Optional Customer Notes */}
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="block text-xs text-[#5e554a]">
                    Catatan untuk kasir (opsional)
                  </label>
                  <span className="font-mono-num text-[10px] text-[#7b7266]">
                    {customerNotes.length}/120
                  </span>
                </div>
                <input
                  type="text"
                  maxLength={120}
                  value={customerNotes}
                  onChange={(e) => setCustomerNotes(e.target.value)}
                  placeholder="Contoh: Jilid mika warna biru, steples pojok kiri atas..."
                  className="h-10 w-full rounded-lg border border-[#1f1b16]/12 bg-white px-3.5 text-sm outline-none focus:border-[#1f1b16]"
                />
              </div>

              {shop.allowHoldPrint && (
                <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl border border-purple-200 bg-purple-50/70 p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={holdUntilArrival}
                    onChange={(e) => setHoldUntilArrival(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-purple-700"
                  />
                  <div>
                    <p className="font-medium text-purple-950">
                      Cetak Rahasia (Tahan Sampai Saya Tiba)
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-purple-900/75">
                      Cocok untuk KTP, kontrak, atau dokumen penting. File ditahan
                      aman setelah bayar dan baru dicetak saat Anda menekan{" "}
                      <strong>Mulai Cetak</strong> di depan printer toko.
                    </p>
                  </div>
                </label>
              )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {selectedFiles.length > 0 && cartItems.length < 10 && (
                <div className="mt-4 border-t border-[#1f1b16]/10 pt-4">
                  <button
                    type="button"
                    disabled={addingToCart || countingPages || analyzingColor}
                    onClick={handleAddCurrentToCart}
                    className="btn-action flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#1f1b16]/20 bg-white px-4 text-xs font-medium text-[#1f1b16] hover:bg-[#efe9df] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4 text-[#d9381e]" strokeWidth={2} />
                    <span>
                      {addingToCart
                        ? "Menyimpan ke keranjang..."
                        : `Simpan ke Keranjang & Unggah File Lain (${cartItems.length}/10)`}
                    </span>
                  </button>
                  <p className="mt-1.5 text-center text-[11px] text-[#7b7266]">
                    Gunakan tombol ini jika file berikutnya memakai pengaturan warna, kertas, atau rangkap yang berbeda.
                  </p>
                </div>
              )}
            </div>

            {/* Payment Method */}
            <div className="rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7] p-5">
              <p className="mb-3 text-xs font-medium text-[#1f1b16]">
                {shop.accountType === "SCHOOL_LAB" && shop.quotaOnlyMode
                  ? "3. Kode PIN Kuota Sekolah / Lab"
                  : "3. Metode pembayaran"}
              </p>
              {!(shop.accountType === "SCHOOL_LAB" && shop.quotaOnlyMode) && (
              <div className="grid grid-cols-1 gap-2.5 min-[380px]:grid-cols-2">
                <button
                  type="button"
                  disabled={shop.hasQrisPayment === false}
                  onClick={() => setPaymentMethod("QRIS")}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    paymentMethod === "QRIS"
                      ? "border-[#1f1b16] bg-white"
                      : "border-[#1f1b16]/10 bg-[#f7f4ee]/60"
                  }`}
                >
                  <CreditCard
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#d9381e]"
                    strokeWidth={1.5}
                  />
                  <div>
                    <p className="text-xs font-medium text-[#1f1b16]">
                      QRIS instan
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#7b7266]">
                      {shop.hasQrisPayment === false
                        ? "Belum diaktifkan toko"
                        : "Otomatis langsung cetak"}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod("CASH")}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-left transition-colors ${
                    paymentMethod === "CASH"
                      ? "border-[#1f1b16] bg-white"
                      : "border-[#1f1b16]/10 bg-[#f7f4ee]/60"
                  }`}
                >
                  <Banknote
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#5e554a]"
                    strokeWidth={1.5}
                  />
                  <div>
                    <p className="text-xs font-medium text-[#1f1b16]">
                      Tunai di kasir
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#7b7266]">
                      Bayar setelah unggah
                    </p>
                  </div>
                </button>
                {shop.hasQuotaMode && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("QUOTA_PIN")}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-left transition-colors min-[380px]:col-span-2 ${
                      paymentMethod === "QUOTA_PIN"
                        ? "border-[#16a34a] bg-[#16a34a]/8"
                        : "border-[#1f1b16]/10 bg-[#f7f4ee]/60"
                    }`}
                  >
                    <KeyRound
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#16a34a]"
                      strokeWidth={1.6}
                    />
                    <div>
                      <p className="text-xs font-medium text-[#1f1b16]">
                        PIN Kuota Sekolah / Lab (Tanpa QRIS)
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#7b7266]">
                        Cetak gratis untuk siswa/guru — langsung potong kuota lembar kelas
                      </p>
                    </div>
                  </button>
                )}
              </div>
              )}

              {(paymentMethod === "QUOTA_PIN" ||
                (shop.accountType === "SCHOOL_LAB" && shop.quotaOnlyMode)) && (
                <div className="mt-3 rounded-xl border border-[#16a34a]/30 bg-[#16a34a]/6 p-3.5">
                  <label className="mb-1.5 block text-xs font-medium text-[#1f1b16]">
                    Masukkan Kode PIN Kelas / Guru *
                  </label>
                  <input
                    required
                    type="text"
                    maxLength={20}
                    value={quotaPinCode}
                    onChange={(e) =>
                      setQuotaPinCode(
                        e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "")
                      )
                    }
                    placeholder="Contoh: LAB-AB12"
                    className="font-mono-num h-10 w-full rounded-lg border border-[#16a34a]/35 bg-white px-3.5 text-sm font-semibold uppercase tracking-wider outline-none focus:border-[#16a34a]"
                  />
                  <p className="mt-1.5 text-[11px] text-[#5e554a]">
                    Memerlukan{" "}
                    <span className="font-mono-num font-semibold text-[#1f1b16]">
                      {grandTotalQuotaPages} lembar
                    </span>{" "}
                    dari kuota PIN Anda.
                  </p>
                </div>
              )}
            </div>

            {/* Sticky Price Summary & Submit — Fixed cleanly at bottom with safe-area inset */}
            <div className="fixed right-0 bottom-0 left-0 z-30 border-t border-[#1f1b16]/15 bg-[#161513]/98 px-3.5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] text-[#efe9de] backdrop-blur-sm sm:px-4">
              <div className="mx-auto flex max-w-xl items-center justify-between gap-2.5 sm:gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-mono-num truncate text-[11px] text-[#aaa398] sm:text-xs">
                    {cartItems.length > 0
                      ? `Keranjang (${
                          cartItems.length + (selectedFiles.length > 0 ? 1 : 0)
                        } file · 1× bayar)`
                      : `Total (${priceCalc.effectivePages} hal × ${copies}${
                          priceCalc.bindingTotal > 0 ? " + Jilid" : ""
                        })`}
                  </p>
                  <p className="font-mono-num mt-0.5 truncate text-base font-semibold text-[#efe9de] sm:text-xl">
                    {paymentMethod === "QUOTA_PIN"
                      ? "Rp 0 (PIN Kuota)"
                      : formatRupiah(grandTotalPrice)}
                  </p>
                </div>
                <button
                  disabled={
                    (!file && cartItems.length === 0) ||
                    submitting ||
                    shop.canAcceptJobs === false ||
                    shop.isShopOpen === false ||
                    (paymentMethod === "QUOTA_PIN" &&
                      quotaPinCode.trim().length < 4)
                  }
                  type="submit"
                  className="btn-action h-11 shrink-0 cursor-pointer rounded-lg bg-[#d9381e] px-3.5 text-xs font-medium text-white hover:bg-[#be2e17] disabled:cursor-not-allowed disabled:opacity-50 sm:px-5 sm:text-sm"
                >
                  {shop.isShopOpen === false
                    ? "Toko sedang tutup"
                    : submitting
                    ? "Mengunggah..."
                    : !file && cartItems.length === 0
                    ? "Pilih file dulu"
                    : paymentMethod === "QUOTA_PIN"
                    ? "Cetak dengan PIN Kuota →"
                    : "Lanjut pembayaran →"}
                </button>
              </div>
            </div>
              </form>
            )}
          </div>
        )}
      </main>

      {/* Add-On Pas Foto Modal */}
      {(ENABLE_PASFOTO_GRID || shop.allowPasFoto || shop.isTestShop) && showPasFotoModal && (
        <PasFotoModal
          allowPhotoPaper={shop.allowExtraPaper !== false}
          onClose={() => setShowPasFotoModal(false)}
          onAttachPdf={(pdfFile, targetPaper, isHighQuality) => {
            setSelectedFiles([{ file: pdfFile, pages: 1 }]);
            setFile(pdfFile);
            setDetectedPages(1);
            setPageRange("ALL");
            setPaperSize(targetPaper);
            if (isHighQuality) setPrintQuality("HIGH");
            if (targetPaper === "A4") setColorMode("COLOR");
          }}
        />
      )}

      {/* Document Preview Modal (PDF & Images, including converted Word/Excel/PPT) */}
      {previewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-xs">
          <div className="flex h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#1f1b16]/15 bg-[#fdfbf7] shadow-2xl">
            <div className="flex items-center justify-between gap-2 border-b border-[#1f1b16]/10 bg-white px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-[#1f1b16]">
                  {previewModal.name}
                </p>
                <p className="font-mono-num text-[11px] text-[#7b7266]">
                  {previewModal.pages} halaman · Pastikan tata letak rapi sebelum bayar
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <a
                  href={previewModal.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#1f1b16]/15 bg-[#f7f4ee] px-2.5 text-[11px] font-medium text-[#1f1b16] hover:bg-[#efe9df]"
                >
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span className="hidden sm:inline">Layar Penuh</span>
                </a>
                <button
                  type="button"
                  onClick={closeFilePreview}
                  aria-label="Tutup pratinjau"
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-[#1f1b16] text-white hover:bg-[#333]"
                >
                  <X className="h-4 w-4" strokeWidth={1.6} />
                </button>
              </div>
            </div>

            <div className="relative flex-1 overflow-auto bg-[#e9e4db] p-2">
              {previewModal.isPdf ? (
                <iframe
                  src={`${previewModal.url}#toolbar=0&navpanes=0`}
                  title={`Pratinjau ${previewModal.name}`}
                  className="h-full w-full rounded-lg border border-[#1f1b16]/10 bg-white"
                />
              ) : (
                <div className="flex h-full items-center justify-center p-4">
                  <img
                    src={previewModal.url}
                    alt={previewModal.name}
                    className="max-h-full max-w-full rounded-lg bg-white object-contain shadow-md"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[#1f1b16]/10 bg-white px-4 py-2.5 text-[11px] text-[#7b7266]">
              <span>
                Jika pratinjau PDF tidak muncul di browser HP, ketuk tombol{" "}
                <strong className="text-[#1f1b16]">Layar Penuh</strong>.
              </span>
              <button
                type="button"
                onClick={closeFilePreview}
                className="shrink-0 cursor-pointer rounded-lg bg-[#1f1b16] px-3 py-1.5 text-xs font-medium text-white"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CustomerScanPortalPage({
  params,
}: {
  params: Promise<{ shopCode: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="bg-ambient flex min-h-screen items-center justify-center p-4">
          <div className="flex items-center gap-2.5 rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7] px-5 py-3.5 text-sm text-[#1f1b16]">
            <Loader2 className="h-4 w-4 animate-spin text-[#7b7266]" strokeWidth={1.5} />
            <span>Memuat portal cetak toko...</span>
          </div>
        </div>
      }
    >
      <CustomerScanPortalContent params={params} />
    </Suspense>
  );
}
