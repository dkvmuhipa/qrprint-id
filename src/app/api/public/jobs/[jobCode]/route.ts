import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  checkMidtransOrderStatus,
  resolveMidtransConfig,
} from "@/lib/midtrans";
import { deleteUploadedFile } from "@/lib/storage";
import { PENDING_JOB_EXPIRE_MINUTES } from "@/lib/jobs-cleanup";
import { finalizeDuePrintingJobs } from "@/lib/print-progress";

const SHOP_SELECT = {
  name: true,
  shopCode: true,
  qrisName: true,
  address: true,
  city: true,
  phone: true,
  mapsUrl: true,
  latitude: true,
  longitude: true,
  agentLastSeen: true,
  midtransServerKey: true,
  midtransIsProd: true,
} as const;

export async function GET(
  _req: Request,
  context: { params: Promise<{ jobCode: string }> }
) {
  const { jobCode } = await context.params;
  let job = await prisma.printJob.findUnique({
    where: { jobCode: jobCode.toUpperCase() },
    include: { shop: { select: SHOP_SELECT } },
  });

  if (!job) {
    return NextResponse.json(
      { error: "Pesanan cetak tidak ditemukan." },
      { status: 404 }
    );
  }

  // Auto-cancel abandoned pending jobs older than 30 minutes
  const expireCutoff =
    Date.now() - PENDING_JOB_EXPIRE_MINUTES * 60 * 1000;
  if (
    job.paymentStatus === "PENDING" &&
    job.printStatus === "WAITING_PAYMENT" &&
    new Date(job.createdAt).getTime() < expireCutoff
  ) {
    await deleteUploadedFile(job.storedFilePath);
    job = await prisma.printJob.update({
      where: { id: job.id },
      data: {
        printStatus: "CANCELLED",
        storedFilePath: null,
        fileDeletedAt: new Date(),
      },
      include: { shop: { select: SHOP_SELECT } },
    });
  }

  const midtransConfig = resolveMidtransConfig(job.shop || {});

  // Auto-sync Midtrans status so localhost testing works even without webhook tunnel!
  if (
    job.paymentProvider === "MIDTRANS" &&
    job.paymentStatus === "PENDING" &&
    job.printStatus === "WAITING_PAYMENT" &&
    job.paymentOrderId &&
    midtransConfig
  ) {
    try {
      const status = await checkMidtransOrderStatus(
        midtransConfig,
        job.paymentOrderId
      );
      if (status) {
        const isPaid =
          status.transactionStatus === "settlement" ||
          (status.transactionStatus === "capture" &&
            status.fraudStatus === "accept");
        const isFailed = ["cancel", "deny", "expire", "failure"].includes(
          status.transactionStatus
        );

        if (isPaid) {
          job = await prisma.printJob.update({
            where: { id: job.id },
            data: {
              paymentStatus: "PAID",
              printStatus:
                job.printStatus === "WAITING_PAYMENT"
                  ? job.holdUntilArrival
                    ? "HOLD_FOR_PICKUP"
                    : "QUEUED"
                  : job.printStatus,
            },
            include: { shop: { select: SHOP_SELECT } },
          });
        } else if (isFailed && job.printStatus === "WAITING_PAYMENT") {
          await deleteUploadedFile(job.storedFilePath);
          job = await prisma.printJob.update({
            where: { id: job.id },
            data: {
              printStatus: "CANCELLED",
              storedFilePath: null,
              fileDeletedAt: new Date(),
            },
            include: { shop: { select: SHOP_SELECT } },
          });
        }
      }
    } catch {
      // Ignore transient Midtrans status check error
    }
  }

  if (job.printStatus === "PRINTING") {
    await finalizeDuePrintingJobs(job.shopId || undefined).catch(() => {});
    const refreshed = await prisma.printJob.findUnique({
      where: { id: job.id },
      include: { shop: { select: SHOP_SELECT } },
    });
    if (refreshed) {
      job = refreshed;
    }
  }

  let batchItems: Array<{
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
  }> | null = null;
  let resolvedBatchTotalPrice: number | null = job.batchTotalPrice ?? null;

  if (job.batchCode && job.shopId) {
    const siblings = await prisma.printJob.findMany({
      where: { shopId: job.shopId, batchCode: job.batchCode },
      orderBy: { createdAt: "asc" },
      select: {
        jobCode: true,
        fileName: true,
        pageCount: true,
        copies: true,
        colorMode: true,
        paperSize: true,
        duplex: true,
        pageRange: true,
        bindingType: true,
        totalPrice: true,
        batchTotalPrice: true,
        printStatus: true,
        paymentStatus: true,
      },
    });
    if (siblings.length > 0) {
      const leaderWithTotal = siblings.find(
        (s) => typeof s.batchTotalPrice === "number"
      );
      resolvedBatchTotalPrice =
        leaderWithTotal?.batchTotalPrice ??
        siblings.reduce((acc, s) => acc + s.totalPrice, 0);
      batchItems = siblings.map((s) => ({
        jobCode: s.jobCode,
        fileName: s.fileName,
        pageCount: s.pageCount,
        copies: s.copies,
        colorMode: s.colorMode,
        paperSize: s.paperSize,
        duplex: s.duplex,
        pageRange: s.pageRange,
        bindingType: s.bindingType,
        totalPrice: s.totalPrice,
        printStatus: s.printStatus,
        paymentStatus: s.paymentStatus,
      }));
    }
  }

  return NextResponse.json(
    {
      job: {
        jobCode: job.jobCode,
        batchCode: job.batchCode ?? null,
        batchTotalPrice: resolvedBatchTotalPrice,
        batchItems,
        jobType: job.jobType,
        serviceName: job.serviceName,
        serviceUnit: job.serviceUnit,
        quotaLabel: job.quotaLabel,
        customerName: job.customerName,
        customerNotes: job.customerNotes,
        fileName: job.fileName,
        pageCount: job.pageCount,
        copies: job.copies,
        colorMode: job.colorMode,
        paperSize: job.paperSize,
        duplex: job.duplex,
        printQuality: job.printQuality || "STANDARD",
        pageRange: job.pageRange,
        bindingType: job.bindingType,
        bindingPrice: job.bindingPrice,
        totalPrice: job.totalPrice,
        paymentMethod: job.paymentMethod,
        paymentProvider: job.paymentProvider,
        paymentOrderId: job.paymentOrderId,
        qrisUrl: job.qrisUrl,
        qrisString: job.qrisString,
        midtransIsProd: midtransConfig?.isProduction ?? false,
        paymentStatus: job.paymentStatus,
        printStatus: job.printStatus,
        holdUntilArrival: Boolean(job.holdUntilArrival),
        fileDeletedAt: job.fileDeletedAt,
        ratingScore: job.ratingScore ?? null,
        ratingTags: job.ratingTags ?? null,
        ratingComment: job.ratingComment ?? null,
        createdAt: job.createdAt,
        shopName: job.shop?.name || job.shopNameSnapshot || "Toko",
        shopCode: job.shop?.shopCode || job.shopCodeSnapshot || "",
        qrisName: job.shop?.qrisName || "QRIS Toko",
        shopAddress: job.shop?.address || "",
        shopCity: job.shop?.city || "",
        shopPhone: job.shop?.phone || "",
        shopMapsUrl: job.shop?.mapsUrl || "",
        shopLatitude: job.shop?.latitude ?? null,
        shopLongitude: job.shop?.longitude ?? null,
      },
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

export async function POST(
  req: Request,
  context: { params: Promise<{ jobCode: string }> }
) {
  const { jobCode } = await context.params;
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");

  const job = await prisma.printJob.findUnique({
    where: { jobCode: jobCode.toUpperCase() },
    include: { shop: { select: { isTestShop: true } } },
  });

  if (!job) {
    return NextResponse.json(
      { error: "Pesanan cetak tidak ditemukan." },
      { status: 404 }
    );
  }

  if (action === "SIMULATE_PAID") {
    if (!job.shop?.isTestShop) {
      return NextResponse.json(
        { error: "Simulasi pembayaran hanya diizinkan pada Toko Testing internal." },
        { status: 403 }
      );
    }
    if (job.printStatus === "CANCELLED") {
      return NextResponse.json(
        { error: "Pesanan sudah dibatalkan." },
        { status: 400 }
      );
    }
    if (job.batchCode && job.shopId) {
      await prisma.printJob.updateMany({
        where: {
          shopId: job.shopId,
          batchCode: job.batchCode,
          printStatus: { not: "CANCELLED" },
        },
        data: {
          paymentStatus: "PAID",
          printStatus: job.holdUntilArrival ? "HOLD_FOR_PICKUP" : "QUEUED",
        },
      });
      const updated = await prisma.printJob.findUnique({
        where: { id: job.id },
      });
      return NextResponse.json({ ok: true, job: updated });
    }
    const updated = await prisma.printJob.update({
      where: { id: job.id },
      data: {
        paymentStatus: "PAID",
        printStatus:
          job.printStatus === "WAITING_PAYMENT"
            ? job.holdUntilArrival
              ? "HOLD_FOR_PICKUP"
              : "QUEUED"
            : job.printStatus,
      },
    });
    return NextResponse.json({ ok: true, job: updated });
  }

  if (action === "RELEASE_HOLD") {
    if (
      job.paymentStatus !== "PAID" ||
      job.printStatus !== "HOLD_FOR_PICKUP" ||
      !job.storedFilePath
    ) {
      return NextResponse.json(
        {
          error:
            "Dokumen belum siap dicetak atau sudah masuk antrean printer.",
        },
        { status: 400 }
      );
    }
    if (job.batchCode && job.shopId) {
      await prisma.printJob.updateMany({
        where: {
          shopId: job.shopId,
          batchCode: job.batchCode,
          paymentStatus: "PAID",
          printStatus: "HOLD_FOR_PICKUP",
          storedFilePath: { not: null },
        },
        data: { printStatus: "QUEUED" },
      });
      const updated = await prisma.printJob.findUnique({
        where: { id: job.id },
      });
      return NextResponse.json({ ok: true, job: updated });
    }
    const updated = await prisma.printJob.update({
      where: { id: job.id },
      data: { printStatus: "QUEUED" },
    });
    return NextResponse.json({ ok: true, job: updated });
  }

  if (action === "CANCEL") {
    if (job.paymentStatus === "PAID") {
      return NextResponse.json(
        {
          error:
            "Pesanan sudah dibayar dan masuk antrean cetak. Hubungi kasir untuk pembatalan.",
        },
        { status: 400 }
      );
    }

    if (job.printStatus === "CANCELLED") {
      return NextResponse.json({ ok: true, job });
    }

    if (job.batchCode && job.shopId) {
      const siblings = await prisma.printJob.findMany({
        where: { shopId: job.shopId, batchCode: job.batchCode },
        select: { id: true, storedFilePath: true },
      });
      await Promise.all(
        siblings.map((s) => deleteUploadedFile(s.storedFilePath).catch(() => {}))
      );
      await prisma.printJob.updateMany({
        where: {
          shopId: job.shopId,
          batchCode: job.batchCode,
          paymentStatus: "PENDING",
        },
        data: {
          printStatus: "CANCELLED",
          storedFilePath: null,
          fileDeletedAt: new Date(),
        },
      });
      const updated = await prisma.printJob.findUnique({
        where: { id: job.id },
      });
      return NextResponse.json({ ok: true, job: updated });
    }
    await deleteUploadedFile(job.storedFilePath);
    const updated = await prisma.printJob.update({
      where: { id: job.id },
      data: {
        printStatus: "CANCELLED",
        storedFilePath: null,
        fileDeletedAt: new Date(),
      },
    });
    return NextResponse.json({ ok: true, job: updated });
  }

  if (action === "RATE") {
    if (job.printStatus !== "COMPLETED") {
      return NextResponse.json(
        { error: "Penilaian hanya bisa dikirim setelah cetakan selesai." },
        { status: 400 }
      );
    }
    if (job.ratedAt) {
      return NextResponse.json(
        { error: "Pesanan ini sudah pernah dinilai. Terima kasih!" },
        { status: 400 }
      );
    }

    const score = Math.round(Number(body.score) || 0);
    if (score < 1 || score > 5) {
      return NextResponse.json(
        { error: "Pilih rating bintang antara 1 sampai 5." },
        { status: 400 }
      );
    }

    const ALLOWED_TAGS = new Set([
      "Cepat",
      "Hasil Tajam",
      "Ramah",
      "Harga Pas",
      "Rapi",
    ]);
    const rawTags = Array.isArray(body.tags) ? body.tags : [];
    const cleanTags = Array.from(
      new Set(
        rawTags
          .map((t: unknown) => String(t || "").trim())
          .filter((t: string) => ALLOWED_TAGS.has(t))
      )
    ).slice(0, 4);
    const ratingTags = cleanTags.length > 0 ? cleanTags.join(",") : null;
    const ratingComment =
      String(body.comment || "")
        .replace(/[\r\n]+/g, " ")
        .trim()
        .slice(0, 160) || null;

    await prisma.printJob.update({
      where: { id: job.id },
      data: {
        ratingScore: score,
        ratingTags,
        ratingComment,
        ratedAt: new Date(),
      },
    });

    return NextResponse.json({
      ok: true,
      ratingScore: score,
      ratingTags,
      ratingComment,
    });
  }

  return NextResponse.json({ error: "Aksi tidak dikenal." }, { status: 400 });
}
