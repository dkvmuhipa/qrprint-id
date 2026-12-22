import { NextResponse } from "next/server";
import { PDFDocument } from "pdf-lib";
import { prisma } from "@/lib/prisma";
import {
  deleteUploadedFile,
  detectVerifiedFileType,
  saveUploadedFile,
} from "@/lib/storage";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  calculatePrintPrice,
  generateBatchCode,
  generateJobCode,
  normalizeBindingType,
  parsePageRangeIndices,
} from "@/lib/utils";
import { canUseHoldPrint, evaluateShopEntitlement } from "@/lib/plans";
import { convertStaticQrisToDynamic, isValidStaticQris } from "@/lib/qris";
import { analyzePdfColorPages } from "@/lib/pdf-color-detect";
import { evaluateShopOpenStatus } from "@/lib/shop-hours";

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB per file
const MAX_BATCH_SIZE = 100 * 1024 * 1024; // 100MB total per batch
const MAX_BATCH_ITEMS = 10;
const ALLOWED_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];

interface BatchItemMeta {
  copies?: number;
  colorMode?: string;
  paperSize?: string;
  duplex?: boolean;
  printQuality?: string;
  pageRange?: string;
  bindingType?: string;
  pageCount?: number;
}

async function cleanupSavedFiles(paths: string[]) {
  await Promise.all(paths.map((p) => deleteUploadedFile(p).catch(() => {})));
}

export async function POST(req: Request) {
  const savedPaths: string[] = [];
  try {
    const rl = checkRateLimit("public_create_job", req, 20, 15 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: `Terlalu banyak permintaan unggah. Coba lagi dalam ${rl.retryAfterSec} detik.`,
        },
        { status: 429 }
      );
    }

    const formData = await req.formData();
    const shopCode = String(formData.get("shopCode") || "").trim();
    const customerName =
      String(formData.get("customerName") || "").trim() || "Pelanggan";
    const rawNotes = String(formData.get("customerNotes") || "")
      .replace(/[\r\n]+/g, " ")
      .trim()
      .slice(0, 120);
    const customerNotes = rawNotes || null;
    const rawWa = String(formData.get("customerWhatsapp") || "")
      .replace(/\D/g, "")
      .slice(0, 16);
    const customerWhatsapp =
      rawWa.length >= 9
        ? rawWa.startsWith("0")
          ? `62${rawWa.slice(1)}`
          : rawWa.startsWith("62")
          ? rawWa
          : `62${rawWa}`
        : null;

    const paymentMethodRaw = String(
      formData.get("paymentMethod") || "QRIS"
    ).toUpperCase();
    const paymentMethod: "QRIS" | "CASH" | "QUOTA_PIN" =
      paymentMethodRaw === "CASH"
        ? "CASH"
        : paymentMethodRaw === "QUOTA_PIN"
        ? "QUOTA_PIN"
        : "QRIS";
    const quotaPinCode = String(formData.get("quotaPinCode") || "")
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, "")
      .slice(0, 20);
    const wantsHold =
      String(formData.get("holdUntilArrival") || "").toLowerCase() === "true";

    const rawItemsMeta = String(formData.get("itemsMeta") || "[]");
    let itemsMeta: BatchItemMeta[] = [];
    try {
      const parsed = JSON.parse(rawItemsMeta);
      if (Array.isArray(parsed)) {
        itemsMeta = parsed;
      }
    } catch {
      return NextResponse.json(
        { error: "Format daftar file keranjang tidak valid." },
        { status: 400 }
      );
    }

    if (!shopCode || itemsMeta.length === 0) {
      return NextResponse.json(
        { error: "Kode toko dan minimal 1 file dokumen wajib disertakan." },
        { status: 400 }
      );
    }

    if (itemsMeta.length > MAX_BATCH_ITEMS) {
      return NextResponse.json(
        { error: `Maksimal ${MAX_BATCH_ITEMS} file dalam satu keranjang cetak.` },
        { status: 400 }
      );
    }

    const files: File[] = [];
    let totalUploadBytes = 0;
    for (let i = 0; i < itemsMeta.length; i++) {
      const file = formData.get(`file_${i}`) as File | null;
      if (!file) {
        return NextResponse.json(
          { error: `File ke-${i + 1} tidak ditemukan dalam pengiriman.` },
          { status: 400 }
        );
      }
      if (file.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { error: `Ukuran file "${file.name}" melebihi batas 50 MB.` },
          { status: 400 }
        );
      }
      if (!ALLOWED_TYPES.includes(file.type)) {
        return NextResponse.json(
          {
            error: `Format file "${file.name}" tidak didukung. Gunakan PDF, JPG, PNG, atau WEBP.`,
          },
          { status: 400 }
        );
      }
      totalUploadBytes += file.size;
      files.push(file);
    }

    if (totalUploadBytes > MAX_BATCH_SIZE) {
      return NextResponse.json(
        { error: "Total ukuran seluruh file dalam keranjang maksimal 100 MB." },
        { status: 400 }
      );
    }

    const shop = await prisma.shop.findFirst({
      where: {
        OR: [
          { shopCode },
          { shopCode: shopCode.toLowerCase() },
          { shopCode: shopCode.toUpperCase() },
        ],
      },
    });
    if (!shop) {
      return NextResponse.json(
        { error: "Toko tidak ditemukan." },
        { status: 404 }
      );
    }

    const totalJobsCount = await prisma.printJob.count({
      where: {
        shopId: shop.id,
        printStatus: { not: "CANCELLED" },
      },
    });
    const entitlement = evaluateShopEntitlement({
      planId: shop.plan,
      planExpiresAt: shop.planExpiresAt,
      totalJobsCount,
    });

    if (!entitlement.canAcceptJobs) {
      return NextResponse.json(
        {
          error:
            entitlement.blockReason ||
            "Langganan toko sedang tidak aktif. Hubungi kasir toko.",
        },
        { status: 403 }
      );
    }

    const openStatus = evaluateShopOpenStatus({
      isOpenManual: shop.isOpenManual,
      openHour: shop.openHour,
      closeHour: shop.closeHour,
      openDays: shop.openDays,
      timeZone: shop.timeZone,
      closedMessage: shop.closedMessage,
    });
    if (!openStatus.isOpen) {
      return NextResponse.json(
        {
          error:
            openStatus.reason ||
            "Toko sedang tutup. Silakan kirim pesanan saat toko buka.",
        },
        { status: 403 }
      );
    }

    if (shop.accountType === "SCHOOL_LAB" && shop.quotaOnlyMode) {
      if (paymentMethod !== "QUOTA_PIN") {
        return NextResponse.json(
          { error: "Portal lab/sekolah ini hanya menerima cetak dengan Kode PIN Kuota." },
          { status: 400 }
        );
      }
      if (customerName.trim().length < 3 || customerName.trim().toLowerCase() === "pelanggan") {
        return NextResponse.json(
          { error: "Masukkan Nama Lengkap & Kelas/NIS Anda terlebih dahulu." },
          { status: 400 }
        );
      }
    }

    const processedItems: Array<{
      jobCode: string;
      safeDisplayName: string;
      storedFilePath: string;
      mimeType: string;
      fileSize: number;
      copies: number;
      colorMode: "BW" | "COLOR" | "AUTO";
      paperSize: "A4" | "F4" | "PHOTO_4X6";
      duplex: boolean;
      printQuality: "STANDARD" | "HIGH";
      pageRange: string;
      bindingType: "NONE" | "LAKBAN" | "MIKA" | "SPIRAL";
      pricing: ReturnType<typeof calculatePrintPrice>;
    }> = [];

    for (let i = 0; i < itemsMeta.length; i++) {
      const meta = itemsMeta[i] || {};
      const file = files[i];

      const copies = Math.max(1, Math.min(50, Number(meta.copies) || 1));
      const colorModeRaw = String(meta.colorMode || "BW").toUpperCase();
      let colorMode: "BW" | "COLOR" | "AUTO" =
        colorModeRaw === "COLOR"
          ? "COLOR"
          : colorModeRaw === "AUTO"
          ? "AUTO"
          : "BW";
      const paperSizeRaw = String(meta.paperSize || "A4");
      const paperSize: "A4" | "F4" | "PHOTO_4X6" =
        paperSizeRaw === "F4" || paperSizeRaw === "PHOTO_4X6"
          ? paperSizeRaw
          : "A4";
      const effectivePaperSize =
        !entitlement.plan.allowExtraPaper && paperSize !== "A4"
          ? "A4"
          : paperSize;
      const effectiveDuplex = !entitlement.plan.allowDuplex
        ? false
        : Boolean(meta.duplex);
      const printQuality: "STANDARD" | "HIGH" =
        String(meta.printQuality || "STANDARD").toUpperCase() === "HIGH"
          ? "HIGH"
          : "STANDARD";
      const pageRange = String(meta.pageRange || "ALL").trim() || "ALL";
      const requestedBindingType = normalizeBindingType(
        String(meta.bindingType || "NONE")
      );

      const buffer = Buffer.from(await file.arrayBuffer());
      const verifiedType = detectVerifiedFileType(buffer);
      if (!verifiedType) {
        await cleanupSavedFiles(savedPaths);
        return NextResponse.json(
          {
            error: `Isi file "${file.name}" tidak valid. Pastikan file benar-benar PDF, JPG, PNG, atau WEBP.`,
          },
          { status: 400 }
        );
      }

      let originalPageCount = 1;
      let finalBuffer: Buffer = buffer;

      if (verifiedType.mimeType === "application/pdf") {
        try {
          const pdfDoc = await PDFDocument.load(buffer, {
            ignoreEncryption: true,
          });
          originalPageCount = Math.max(1, pdfDoc.getPageCount());

          const selectedIndices = parsePageRangeIndices(
            originalPageCount,
            pageRange
          );
          if (
            pageRange.trim().toUpperCase() !== "ALL" &&
            selectedIndices.length > 0 &&
            selectedIndices.length < originalPageCount
          ) {
            const trimmedPdf = await PDFDocument.create();
            const copied = await trimmedPdf.copyPages(pdfDoc, selectedIndices);
            for (const page of copied) {
              trimmedPdf.addPage(page);
            }
            const trimmedBytes = await trimmedPdf.save();
            finalBuffer = Buffer.from(trimmedBytes);
          }
        } catch {
          originalPageCount = Math.max(1, Number(meta.pageCount) || 1);
        }
      }

      let bindingUnitPrice = 0;
      let effectiveBindingType = requestedBindingType;
      if (effectivePaperSize === "PHOTO_4X6") {
        effectiveBindingType = "NONE";
      } else if (effectiveBindingType === "LAKBAN") {
        bindingUnitPrice = shop.bindingLakbanPrice;
      } else if (effectiveBindingType === "MIKA") {
        bindingUnitPrice = shop.bindingMikaPrice;
      } else if (effectiveBindingType === "SPIRAL") {
        bindingUnitPrice = shop.bindingSpiralPrice;
      }
      if (bindingUnitPrice <= 0) {
        effectiveBindingType = "NONE";
        bindingUnitPrice = 0;
      }

      let autoColorPages: number | undefined;
      let autoBwPages: number | undefined;

      if (colorMode === "AUTO" && effectivePaperSize !== "PHOTO_4X6") {
        if (verifiedType.mimeType === "application/pdf") {
          const analysis = await analyzePdfColorPages(finalBuffer);
          autoColorPages = analysis.colorCount;
          autoBwPages = analysis.bwCount;
          if (analysis.colorCount === 0) {
            colorMode = "BW";
          } else if (analysis.bwCount === 0) {
            colorMode = "COLOR";
          }
        } else {
          colorMode = "COLOR";
        }
      }

      const pricing = calculatePrintPrice({
        pageCount: originalPageCount,
        pageRange,
        copies,
        colorMode,
        paperSize: effectivePaperSize,
        duplex: effectiveDuplex,
        bwPrice: shop.bwPrice,
        colorPrice: shop.colorPrice,
        photoPrice: shop.photoPrice,
        duplexDiscount: shop.duplexDiscount,
        f4ExtraPrice: shop.f4ExtraPrice,
        bindingUnitPrice,
        autoColorPages,
        autoBwPages,
      });

      const storedFilePath = await saveUploadedFile(
        finalBuffer,
        verifiedType.ext
      );
      savedPaths.push(storedFilePath);

      const safeDisplayName = file.name
        .replace(/[\r\n<>:"/\\|?*]+/g, "_")
        .slice(0, 120);

      processedItems.push({
        jobCode: generateJobCode(),
        safeDisplayName,
        storedFilePath,
        mimeType: verifiedType.mimeType,
        fileSize: finalBuffer.length,
        copies,
        colorMode,
        paperSize: effectivePaperSize,
        duplex: effectiveDuplex,
        printQuality,
        pageRange,
        bindingType: effectiveBindingType,
        pricing,
      });
    }

    const batchCode = generateBatchCode();
    const baseBatchTotal = processedItems.reduce(
      (acc, it) => acc + it.pricing.totalPrice,
      0
    );

    let effectivePaymentMethod: "QRIS" | "CASH" | "QUOTA_PIN" = paymentMethod;
    let paymentProvider = "CASH";
    let qrisString: string | null = null;
    let initialPaymentStatus = "PENDING";
    const effectiveHold =
      wantsHold &&
      canUseHoldPrint({
        planId: shop.plan,
        planExpiresAt: shop.planExpiresAt,
        hasHoldPrintAddon: shop.hasHoldPrintAddon,
        isTestShop: shop.isTestShop,
      });
    let initialPrintStatus = "WAITING_PAYMENT";
    let quotaPinId: string | null = null;
    let quotaLabel: string | null = null;
    let finalBatchTotal = baseBatchTotal;
    let leaderUniqueOffset = 0;

    if (paymentMethod === "QUOTA_PIN") {
      const totalRequiredPages = processedItems.reduce(
        (acc, it) => acc + Math.max(1, it.pricing.effectivePages * it.copies),
        0
      );
      const pin = quotaPinCode
        ? await prisma.shopQuotaPin.findFirst({
            where: {
              shopId: shop.id,
              pinCode: quotaPinCode,
              isActive: true,
            },
          })
        : null;

      if (!pin) {
        await cleanupSavedFiles(savedPaths);
        return NextResponse.json(
          { error: "Kode PIN Kuota tidak ditemukan atau sudah dinonaktifkan." },
          { status: 400 }
        );
      }
      if (pin.expiresAt && new Date(pin.expiresAt) < new Date()) {
        await cleanupSavedFiles(savedPaths);
        return NextResponse.json(
          { error: "Masa berlaku Kode PIN Kuota sudah habis." },
          { status: 403 }
        );
      }
      if (
        !pin.allowColor &&
        processedItems.some((it) => it.colorMode === "COLOR" || it.colorMode === "AUTO")
      ) {
        await cleanupSavedFiles(savedPaths);
        return NextResponse.json(
          {
            error:
              "PIN Kuota ini khusus cetak Hitam Putih (BW). Ubah seluruh file di keranjang ke Hitam Putih.",
          },
          { status: 400 }
        );
      }
      if (pin.maxPagesPerJob && totalRequiredPages > pin.maxPagesPerJob) {
        await cleanupSavedFiles(savedPaths);
        return NextResponse.json(
          {
            error: `Maksimal ${pin.maxPagesPerJob} lembar per sekali cetak untuk PIN ${pin.label} (pesanan Anda ${totalRequiredPages} lembar).`,
          },
          { status: 400 }
        );
      }
      if (pin.usedPages + totalRequiredPages > pin.maxPages) {
        const remaining = Math.max(0, pin.maxPages - pin.usedPages);
        await cleanupSavedFiles(savedPaths);
        return NextResponse.json(
          {
            error: `Sisa kuota PIN "${pin.label}" tidak cukup (${remaining} hal tersisa, butuh ${totalRequiredPages} hal).`,
          },
          { status: 403 }
        );
      }

      const dec = await prisma.shopQuotaPin.updateMany({
        where: {
          id: pin.id,
          isActive: true,
          usedPages: { lte: pin.maxPages - totalRequiredPages },
        },
        data: { usedPages: { increment: totalRequiredPages } },
      });
      if (dec.count === 0) {
        await cleanupSavedFiles(savedPaths);
        return NextResponse.json(
          {
            error:
              "Sisa kuota PIN baru saja habis. Hubungi admin lab/sekolah.",
          },
          { status: 409 }
        );
      }

      effectivePaymentMethod = "QUOTA_PIN";
      paymentProvider = "QUOTA_PIN";
      finalBatchTotal = 0;
      initialPaymentStatus = "PAID";
      initialPrintStatus = pin.requireApproval
        ? "PENDING_APPROVAL"
        : effectiveHold
        ? "HOLD_FOR_PICKUP"
        : "QUEUED";
      quotaPinId = pin.id;
      quotaLabel = pin.label;
    } else if (paymentMethod === "QRIS") {
      if (shop.staticQrisString && isValidStaticQris(shop.staticQrisString)) {
        const sixtyMinsAgo = new Date(Date.now() - 60 * 60 * 1000);
        const recentPending = await prisma.printJob.findMany({
          where: {
            shopId: shop.id,
            paymentStatus: "PENDING",
            createdAt: { gte: sixtyMinsAgo },
          },
          select: { totalPrice: true, batchTotalPrice: true },
        });
        const usedTotals = new Set<number>();
        for (const j of recentPending) {
          usedTotals.add(j.totalPrice);
          if (typeof j.batchTotalPrice === "number") {
            usedTotals.add(j.batchTotalPrice);
          }
        }
        let uniqueOffset = Math.floor(Math.random() * 89) + 11; // 11..99
        for (let attempt = 0; attempt < 50; attempt++) {
          if (!usedTotals.has(baseBatchTotal + uniqueOffset)) break;
          uniqueOffset = ((uniqueOffset + 7) % 89) + 11;
        }
        leaderUniqueOffset = uniqueOffset;
        finalBatchTotal = baseBatchTotal + uniqueOffset;
        paymentProvider = "MERCHANT_QRIS";
        qrisString = convertStaticQrisToDynamic(
          shop.staticQrisString,
          finalBatchTotal
        );
      } else if (shop.isTestShop) {
        paymentProvider = "TEST_SANDBOX";
        qrisString = `NGEPRINT-TEST-QRIS|${batchCode}|RP${finalBatchTotal}`;
      } else {
        effectivePaymentMethod = "CASH";
      }
    }

    const createdJobs = await prisma.$transaction(
      processedItems.map((it, idx) => {
        const isLeader = idx === 0;
        const itemTotalPrice =
          effectivePaymentMethod === "QUOTA_PIN"
            ? 0
            : it.pricing.totalPrice + (isLeader ? leaderUniqueOffset : 0);

        return prisma.printJob.create({
          data: {
            jobCode: it.jobCode,
            batchCode,
            batchTotalPrice: isLeader ? finalBatchTotal : null,
            shopId: shop.id,
            customerName: customerName.slice(0, 60),
            customerWhatsapp,
            customerNotes,
            fileName: it.safeDisplayName,
            storedFilePath: it.storedFilePath,
            mimeType: it.mimeType,
            fileSize: it.fileSize,
            pageCount: it.pricing.effectivePages,
            copies: it.copies,
            colorMode: it.colorMode,
            paperSize: it.paperSize,
            duplex: it.duplex,
            printQuality: it.printQuality,
            pageRange: it.pageRange,
            bindingType: it.bindingType,
            bindingPrice: it.pricing.bindingTotal,
            totalPrice: itemTotalPrice,
            paymentMethod: effectivePaymentMethod,
            paymentProvider,
            paymentOrderId: null,
            qrisUrl: null,
            qrisString,
            quotaPinId,
            quotaLabel,
            paymentStatus: initialPaymentStatus,
            printStatus: initialPrintStatus,
            holdUntilArrival: effectiveHold,
          },
        });
      })
    );

    const leader = createdJobs[0];

    return NextResponse.json(
      {
        ok: true,
        batchCode,
        job: {
          jobCode: leader.jobCode,
          batchCode,
          batchTotalPrice: finalBatchTotal,
          quotaLabel: leader.quotaLabel,
          customerName: leader.customerName,
          customerNotes: leader.customerNotes,
          fileName: leader.fileName,
          pageCount: leader.pageCount,
          effectivePages: processedItems[0].pricing.effectivePages,
          copies: leader.copies,
          colorMode: leader.colorMode,
          paperSize: leader.paperSize,
          duplex: leader.duplex,
          printQuality: leader.printQuality,
          pageRange: leader.pageRange,
          bindingType: leader.bindingType,
          bindingPrice: leader.bindingPrice,
          totalPrice: leader.totalPrice,
          paymentMethod: leader.paymentMethod,
          paymentProvider: leader.paymentProvider,
          paymentOrderId: leader.paymentOrderId,
          qrisUrl: leader.qrisUrl,
          qrisString: leader.qrisString,
          midtransIsProd: false,
          paymentStatus: leader.paymentStatus,
          printStatus: leader.printStatus,
          holdUntilArrival: leader.holdUntilArrival,
          fileDeletedAt: leader.fileDeletedAt,
          createdAt: leader.createdAt,
          batchItems: createdJobs.map((j) => ({
            jobCode: j.jobCode,
            fileName: j.fileName,
            pageCount: j.pageCount,
            copies: j.copies,
            colorMode: j.colorMode,
            paperSize: j.paperSize,
            duplex: j.duplex,
            pageRange: j.pageRange,
            bindingType: j.bindingType,
            totalPrice: j.totalPrice,
            printStatus: j.printStatus,
            paymentStatus: j.paymentStatus,
          })),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    await cleanupSavedFiles(savedPaths);
    console.error("Batch upload job error:", err);
    return NextResponse.json(
      { error: "Gagal mengunggah keranjang dokumen. Coba lagi." },
      { status: 500 }
    );
  }
}
