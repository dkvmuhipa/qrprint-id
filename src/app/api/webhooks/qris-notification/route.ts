import crypto from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  expireStalePendingJobs,
  PENDING_JOB_EXPIRE_MINUTES,
} from "@/lib/jobs-cleanup";
import {
  buildShopUpdateForPaidInvoice,
  canUseListener,
  formatInvoicePlanLabel,
} from "@/lib/plans";
import { rewardReferrerIfEligible } from "@/lib/referral";
import {
  escapeTelegramHtml,
  sendFounderAlert,
} from "@/lib/founder-alert";

function safeEqualSecret(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Ekstrak nominal Rupiah dari teks notifikasi Android (GoPay Merchant, GoBiz, DANA Bisnis, OVO, BRI, BCA, dll).
 * Contoh teks:
 * - "Pembayaran QRIS sebesar Rp4.512 berhasil diterima"
 * - "Kamu menerima Rp 12.034 dari QRIS"
 * - "Incoming QRIS IDR 5,021"
 */
function extractRupiahCandidates(text: string): number[] {
  const clean = String(text || "");
  const seen = new Set<number>();
  const addCandidate = (rawDigits: string) => {
    const digits = rawDigits.replace(/[.,]/g, "");
    if (!digits) return;
    const num = parseInt(digits, 10);
    if (Number.isFinite(num) && num >= 100 && num <= 50_000_000) {
      seen.add(num);
    }
  };

  // Pattern 1: Preceded by Rp / IDR (ignoring optional ,00 or .00 decimals)
  const rpMatches = clean.matchAll(
    /(?:Rp\.?|IDR)\s*([0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]{3,9})(?:[.,][0-9]{2}\b)?/gi
  );
  for (const m of rpMatches) {
    if (m[1]) addCandidate(m[1]);
  }

  // Pattern 2: Fallback standalone formatted numbers like 4.512 or 12.500
  const numMatches = clean.matchAll(/\b([0-9]{1,3}(?:\.[0-9]{3})+)\b/g);
  for (const m of numMatches) {
    if (m[1]) addCandidate(m[1]);
  }

  return Array.from(seen);
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "Ngeprint GoPay Merchant Notification Listener Webhook",
    usage:
      "POST JSON { title, text, amount } dengan header x-agent-key atau query ?key=AGT_KEY_TOKO",
  });
}

export async function POST(req: Request) {
  try {
    const rl = checkRateLimit("qris_webhook", req, 60, 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: `Terlalu banyak notifikasi dalam waktu singkat. Coba lagi dalam ${rl.retryAfterSec} detik.`,
        },
        { status: 429 }
      );
    }

    const url = new URL(req.url);
    const agentKey =
      req.headers.get("x-agent-key") ||
      url.searchParams.get("key") ||
      "";

    if (!agentKey) {
      return NextResponse.json(
        { error: "Agent Key (x-agent-key atau ?key=...) wajib disertakan." },
        { status: 401 }
      );
    }

    // Parse payload once so both Platform SaaS Listener and Shop Listener share the same parser
    let rawText = "";
    let explicitAmount: number | null = null;
    const contentType = req.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {
      const body = await req.json().catch(() => ({}));
      if (body.amount !== undefined && !isNaN(Number(body.amount))) {
        explicitAmount = Math.round(Number(body.amount));
      }
      rawText = [body.title, body.text, body.message, body.content, body.bigText]
        .filter(Boolean)
        .join(" ");
    } else if (contentType.includes("application/x-www-form-urlencoded")) {
      const fd = await req.formData().catch(() => null);
      if (fd) {
        const amt = fd.get("amount");
        if (amt && !isNaN(Number(amt))) explicitAmount = Math.round(Number(amt));
        rawText = [
          fd.get("title"),
          fd.get("text"),
          fd.get("message"),
          fd.get("content"),
        ]
          .filter(Boolean)
          .map(String)
          .join(" ");
      }
    } else {
      rawText = await req.text().catch(() => "");
    }

    const textCandidates = extractRupiahCandidates(rawText);
    const candidateAmounts = Array.from(
      new Set([
        ...(explicitAmount !== null && explicitAmount >= 100
          ? [explicitAmount]
          : []),
        ...textCandidates,
      ])
    );

    // MODE 1: PLATFORM SAAS LISTENER (Auto-approve SubscriptionInvoices when Gellona QRIS receives payment)
    const platformListenerKey = (process.env.PLATFORM_LISTENER_KEY || "").trim();
    if (platformListenerKey && safeEqualSecret(agentKey, platformListenerKey)) {
      if (candidateAmounts.length === 0) {
        return NextResponse.json(
          {
            ok: false,
            matched: false,
            mode: "PLATFORM_SAAS",
            error: "Nominal Rupiah tidak ditemukan di teks notifikasi.",
            receivedText: rawText.slice(0, 160),
          },
          { status: 400 }
        );
      }

      // Match latest PENDING SaaS invoice within 6 hours matching any extracted amount
      const invoiceCutoff = new Date(Date.now() - 6 * 60 * 60 * 1000);
      const matchingInvoice = await prisma.subscriptionInvoice.findFirst({
        where: {
          status: "PENDING",
          amount: { in: candidateAmounts },
          createdAt: { gte: invoiceCutoff },
        },
        include: { shop: true },
        orderBy: { createdAt: "desc" },
      });

      if (!matchingInvoice || !matchingInvoice.shop || !matchingInvoice.shopId) {
        return NextResponse.json({
          ok: true,
          matched: false,
          mode: "PLATFORM_SAAS",
          detectedAmount: candidateAmounts[0],
          message: `Tidak ada tagihan SaaS tertunda dengan nominal ${candidateAmounts
            .map((amt) => `Rp ${amt}`)
            .join(" / ")}.`,
        });
      }

      const detectedAmount = matchingInvoice.amount;
      const fulfillment = buildShopUpdateForPaidInvoice(
        matchingInvoice.plan,
        matchingInvoice.shop
      );

      // Atomic conditional claim prevents double-fulfillment on concurrent duplicate notifications
      const claimed = await prisma.$transaction(async (tx) => {
        const claim = await tx.subscriptionInvoice.updateMany({
          where: { id: matchingInvoice.id, status: "PENDING" },
          data: { status: "PAID", paidAt: new Date() },
        });
        if (claim.count !== 1) return false;
        await tx.shop.update({
          where: { id: matchingInvoice.shopId! },
          data: fulfillment.data,
        });
        return true;
      });

      if (!claimed) {
        return NextResponse.json({
          ok: true,
          matched: false,
          mode: "PLATFORM_SAAS",
          detectedAmount,
          message: "Tagihan sudah diproses sebelumnya.",
        });
      }

      await rewardReferrerIfEligible(
        matchingInvoice.shopId,
        matchingInvoice.plan
      ).catch(() => null);

      void sendFounderAlert(
        [
          "<b>💰 Pembayaran SaaS LUNAS Otomatis — Ngeprint</b>",
          `Invoice: <code>${escapeTelegramHtml(matchingInvoice.invoiceCode)}</code>`,
          `Toko: <b>${escapeTelegramHtml(matchingInvoice.shop.name)}</b> (<code>${escapeTelegramHtml(matchingInvoice.shop.shopCode)}</code>)`,
          `Paket: <b>${escapeTelegramHtml(formatInvoicePlanLabel(matchingInvoice.plan))}</b>`,
          `Nominal: <b>Rp ${detectedAmount.toLocaleString("id-ID")}</b>`,
        ].join("\n")
      );

      return NextResponse.json({
        ok: true,
        matched: true,
        mode: "PLATFORM_SAAS",
        detectedAmount,
        invoiceCode: matchingInvoice.invoiceCode,
        shopCode: matchingInvoice.shop.shopCode,
        plan: matchingInvoice.plan,
        message: `Tagihan ${matchingInvoice.invoiceCode} (${matchingInvoice.shop.name} · ${formatInvoicePlanLabel(matchingInvoice.plan)}) otomatis LUNAS & paket aktif!`,
      });
    }

    // MODE 2: PARTNER SHOP LISTENER (Auto-confirm PrintJobs)
    const shop = await prisma.shop.findUnique({ where: { agentKey } });
    if (!shop) {
      return NextResponse.json(
        { error: "Agent Key toko tidak valid." },
        { status: 401 }
      );
    }

    // Gate automatic QRIS Listener to Pro/Premium plans or active Listener Add-On (+Rp 25.000/bln)
    if (
      !canUseListener({
        planId: shop.plan,
        planExpiresAt: shop.planExpiresAt,
        hasListenerAddon: shop.hasListenerAddon,
      })
    ) {
      return NextResponse.json(
        {
          ok: false,
          matched: false,
          error:
            "Fitur Ngeprint Listener otomatis tersedia di paket Pro/Premium Tahunan atau Add-On Bulanan (+Rp 25.000/bln). Upgrade di Dashboard untuk mengaktifkan.",
        },
        { status: 403 }
      );
    }

    if (candidateAmounts.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          matched: false,
          error: "Nominal Rupiah tidak ditemukan di teks notifikasi.",
          receivedText: rawText.slice(0, 160),
        },
        { status: 400 }
      );
    }

    await expireStalePendingJobs(shop.id).catch(() => 0);

    // Match the most recent PENDING QRIS job within the active 30-minute window matching any extracted amount
    const activeCutoff = new Date(
      Date.now() - PENDING_JOB_EXPIRE_MINUTES * 60 * 1000
    );
    const matchingJob = await prisma.printJob.findFirst({
      where: {
        shopId: shop.id,
        paymentMethod: "QRIS",
        paymentStatus: "PENDING",
        printStatus: "WAITING_PAYMENT",
        createdAt: { gte: activeCutoff },
        OR: [
          { batchCode: null, totalPrice: { in: candidateAmounts } },
          { batchTotalPrice: { in: candidateAmounts } },
        ],
      },
      orderBy: { createdAt: "desc" },
    });

    if (!matchingJob) {
      return NextResponse.json({
        ok: true,
        matched: false,
        detectedAmount: candidateAmounts[0],
        message: `Tidak ada antrean QRIS tertunda dengan nominal ${candidateAmounts
          .map((amt) => `Rp ${amt}`)
          .join(" / ")}.`,
      });
    }

    const detectedAmount =
      matchingJob.batchTotalPrice ?? matchingJob.totalPrice;

    const claim = await prisma.printJob.updateMany({
      where: matchingJob.batchCode
        ? {
            shopId: shop.id,
            batchCode: matchingJob.batchCode,
            paymentStatus: "PENDING",
            printStatus: "WAITING_PAYMENT",
          }
        : {
            id: matchingJob.id,
            paymentStatus: "PENDING",
            printStatus: "WAITING_PAYMENT",
          },
      data: {
        paymentStatus: "PAID",
        printStatus: matchingJob.holdUntilArrival
          ? "HOLD_FOR_PICKUP"
          : "QUEUED",
      },
    });

    if (claim.count < 1) {
      return NextResponse.json({
        ok: true,
        matched: false,
        detectedAmount,
        message: "Antrean sudah diproses sebelumnya.",
      });
    }

    return NextResponse.json({
      ok: true,
      matched: true,
      detectedAmount,
      jobCode: matchingJob.jobCode,
      batchCode: matchingJob.batchCode ?? null,
      fileName: matchingJob.fileName,
      message: matchingJob.batchCode
        ? `Antrean keranjang ${matchingJob.batchCode} (${claim.count} file) otomatis LUNAS & masuk antrean printer.`
        : `Antrean ${matchingJob.jobCode} (${matchingJob.fileName}) otomatis LUNAS & masuk antrean printer.`,
    });
  } catch (err) {
    console.error("QRIS Notification Webhook error:", err);
    return NextResponse.json(
      { error: "Gagal memproses notifikasi pembayaran." },
      { status: 500 }
    );
  }
}
