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
  generateJobCode,
  normalizeBindingType,
  parsePageRangeIndices,
} from "@/lib/utils";
import { canUseHoldPrint, evaluateShopEntitlement } from "@/lib/plans";
import { convertStaticQrisToDynamic, isValidStaticQris } from "@/lib/qris";
import { analyzePdfColorPages } from "@/lib/pdf-color-detect";
import { evaluateShopOpenStatus } from "@/lib/shop-hours";

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
const ALLOWED_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];

export async function POST(req: Request) {
  try {
    const rl = checkRateLimit("public_upload", req, 20, 15 * 60 * 1000);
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
    const file = formData.get("file") as File | null;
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
    const copies = Math.max(1, Math.min(50, Number(formData.get("copies")) || 1));
    const colorModeRaw = String(formData.get("colorMode") || "BW").toUpperCase();
    let colorMode: "BW" | "COLOR" | "AUTO" =
      colorModeRaw === "COLOR"
        ? "COLOR"
        : colorModeRaw === "AUTO"
        ? "AUTO"
        : "BW";
    const paperSizeRaw = String(formData.get("paperSize") || "A4");
    const paperSize =
      paperSizeRaw === "F4" || paperSizeRaw === "PHOTO_4X6"
        ? paperSizeRaw
        : "A4";
    const duplex = String(formData.get("duplex")) === "true";
    const printQualityRaw = String(
      formData.get("printQuality") || "STANDARD"
    ).toUpperCase();
    const printQuality = printQualityRaw === "HIGH" ? "HIGH" : "STANDARD";
    const pageRange = String(formData.get("pageRange") || "ALL").trim() || "ALL";
    const requestedBindingType = normalizeBindingType(
      String(formData.get("bindingType") || "NONE")
    );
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

    if (!shopCode || !file) {
      return NextResponse.json(
        { error: "Kode toko dan file dokumen wajib disertakan." },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: "Ukuran file maksimal 50 MB." },
        { status: 400 }
      );
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json(
        { error: "Format file didukung: PDF, JPG, PNG, atau WEBP." },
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

    // SaaS Plan Entitlement & Quota Check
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

    const effectivePaperSize =
      !entitlement.plan.allowExtraPaper && paperSize !== "A4"
        ? "A4"
        : paperSize;
    const effectiveDuplex = !entitlement.plan.allowDuplex ? false : duplex;

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const verifiedType = detectVerifiedFileType(buffer);
    if (!verifiedType) {
      return NextResponse.json(
        {
          error:
            "Isi file tidak valid. Pastikan file benar-benar PDF, JPG, PNG, atau WEBP.",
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

        // Real server-side PDF page-range trimming so printers only print selected pages
        const selectedIndices = parsePageRangeIndices(originalPageCount, pageRange);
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
        originalPageCount = Math.max(1, Number(formData.get("pageCount")) || 1);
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
        // Single image upload -> treat as COLOR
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

    const storedFilePath = await saveUploadedFile(finalBuffer, verifiedType.ext);
    const safeDisplayName = file.name.replace(/[\r\n<>:"/\\|?*]+/g, "_").slice(0, 120);
    const jobCode = generateJobCode();

    let effectivePaymentMethod = paymentMethod;
    let paymentProvider = "CASH";
    let paymentOrderId: string | null = null;
    let qrisUrl: string | null = null;
    let qrisString: string | null = null;
    let midtransIsProd = false;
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

    let finalTotalPrice = pricing.totalPrice;

    if (paymentMethod === "QUOTA_PIN") {
      const requiredPages = Math.max(1, pricing.effectivePages * copies);
      const pin = quotaPinCode
        ? await prisma.shopQuotaPin.findFirst({
            where: {
              shopId: shop.id,
              pinCode: quotaPinCode,
              isActive: true,
            },
          })
        : null;

      if (!quotaPinCode || !pin) {
        await deleteUploadedFile(storedFilePath).catch(() => {});
        return NextResponse.json(
          { error: "Kode PIN Kuota tidak ditemukan atau sedang nonaktif." },
          { status: 400 }
        );
      }

      if (pin.expiresAt && new Date(pin.expiresAt).getTime() < Date.now()) {
        await deleteUploadedFile(storedFilePath).catch(() => {});
        return NextResponse.json(
          { error: "Kode PIN Kuota sudah kedaluwarsa." },
          { status: 400 }
        );
      }

      if (!pin.allowColor && (colorMode === "COLOR" || colorMode === "AUTO")) {
        await deleteUploadedFile(storedFilePath).catch(() => {});
        return NextResponse.json(
          {
            error:
              "PIN Kuota ini khusus cetak Hitam Putih (BW). Ubah pilihan warna ke Hitam Putih.",
          },
          { status: 400 }
        );
      }

      if (pin.maxPagesPerJob && requiredPages > pin.maxPagesPerJob) {
        await deleteUploadedFile(storedFilePath).catch(() => {});
        return NextResponse.json(
          {
            error: `Maksimal ${pin.maxPagesPerJob} lembar per sekali cetak untuk PIN ${pin.label} (pesanan Anda ${requiredPages} lembar).`,
          },
          { status: 400 }
        );
      }

      const remaining = Math.max(0, pin.maxPages - pin.usedPages);
      if (pin.usedPages + requiredPages > pin.maxPages) {
        await deleteUploadedFile(storedFilePath).catch(() => {});
        return NextResponse.json(
          {
            error: `Sisa kuota PIN ${pin.label} tidak cukup (tersisa ${remaining} lembar, butuh ${requiredPages} lembar).`,
          },
          { status: 400 }
        );
      }

      const dec = await prisma.shopQuotaPin.updateMany({
        where: {
          id: pin.id,
          isActive: true,
          usedPages: { lte: pin.maxPages - requiredPages },
        },
        data: { usedPages: { increment: requiredPages } },
      });
      if (dec.count === 0) {
        await deleteUploadedFile(storedFilePath).catch(() => {});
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
      finalTotalPrice = 0;
      initialPaymentStatus = "PAID";
      initialPrintStatus = pin.requireApproval
        ? "PENDING_APPROVAL"
        : effectiveHold
        ? "HOLD_FOR_PICKUP"
        : "QUEUED";
      quotaPinId = pin.id;
      quotaLabel = pin.label;
    } else if (paymentMethod === "QRIS") {
      if (
        shop.staticQrisString &&
        isValidStaticQris(shop.staticQrisString)
      ) {
        // GoPay Merchant / Static QRIS -> Auto-Dynamic QRIS + Unique 11-99 Rupiah Code
        const sixtyMinsAgo = new Date(Date.now() - 60 * 60 * 1000);
        const recentPending = await prisma.printJob.findMany({
          where: {
            shopId: shop.id,
            paymentStatus: "PENDING",
            createdAt: { gte: sixtyMinsAgo },
          },
          select: { totalPrice: true },
        });
        const usedTotals = new Set(recentPending.map((j) => j.totalPrice));
        let uniqueOffset = Math.floor(Math.random() * 89) + 11; // 11..99
        for (let attempt = 0; attempt < 50; attempt++) {
          if (!usedTotals.has(pricing.totalPrice + uniqueOffset)) break;
          uniqueOffset = ((uniqueOffset + 7) % 89) + 11;
        }
        finalTotalPrice = pricing.totalPrice + uniqueOffset;

        paymentProvider = "MERCHANT_QRIS";
        qrisString = convertStaticQrisToDynamic(
          shop.staticQrisString,
          finalTotalPrice
        );
      }

      // Production safety: if shop has neither Midtrans nor Static QRIS configured,
      // allow TEST_SANDBOX QRIS only for internal Test Shops; real shops fall back to CASH.
      if (paymentProvider === "CASH") {
        if (shop.isTestShop) {
          paymentProvider = "TEST_SANDBOX";
          qrisString = `NGEPRINT-TEST-QRIS|${jobCode}|RP${finalTotalPrice}`;
        } else {
          effectivePaymentMethod = "CASH";
        }
      }
    }

    const job = await prisma.printJob.create({
      data: {
        jobCode,
        shopId: shop.id,
        customerName: customerName.slice(0, 60),
        customerWhatsapp,
        customerNotes,
        fileName: safeDisplayName,
        storedFilePath,
        mimeType: verifiedType.mimeType,
        fileSize: finalBuffer.length,
        pageCount: pricing.effectivePages,
        copies,
        colorMode,
        paperSize: effectivePaperSize,
        duplex: effectiveDuplex,
        printQuality,
        pageRange,
        bindingType: effectiveBindingType,
        bindingPrice: pricing.bindingTotal,
        totalPrice: finalTotalPrice,
        paymentMethod: effectivePaymentMethod,
        paymentProvider,
        paymentOrderId,
        qrisUrl,
        qrisString,
        quotaPinId,
        quotaLabel,
        paymentStatus: initialPaymentStatus,
        printStatus: initialPrintStatus,
        holdUntilArrival: effectiveHold,
      },
    });

    return NextResponse.json(
      {
        job: {
          jobCode: job.jobCode,
          quotaLabel: job.quotaLabel,
          customerName: job.customerName,
          customerNotes: job.customerNotes,
          fileName: job.fileName,
          pageCount: job.pageCount,
          effectivePages: pricing.effectivePages,
          copies: job.copies,
          colorMode: job.colorMode,
          paperSize: job.paperSize,
          duplex: job.duplex,
          printQuality: job.printQuality,
          pageRange: job.pageRange,
          bindingType: job.bindingType,
          bindingPrice: job.bindingPrice,
          totalPrice: job.totalPrice,
          paymentMethod: job.paymentMethod,
          paymentProvider: job.paymentProvider,
          paymentOrderId: job.paymentOrderId,
          qrisUrl: job.qrisUrl,
          qrisString: job.qrisString,
          midtransIsProd,
          paymentStatus: job.paymentStatus,
          printStatus: job.printStatus,
          holdUntilArrival: job.holdUntilArrival,
          fileDeletedAt: job.fileDeletedAt,
          createdAt: job.createdAt,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Upload job error:", err);
    return NextResponse.json(
      { error: "Gagal mengunggah dokumen. Coba lagi." },
      { status: 500 }
    );
  }
}
