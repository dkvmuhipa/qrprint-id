import { NextResponse } from "next/server";
import { getCurrentShop } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { cancelScheduledCompletion } from "@/lib/print-progress";
import { deleteUploadedFile } from "@/lib/storage";
import { parsePageRangeIndices } from "@/lib/utils";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const shop = await getCurrentShop();
  if (!shop) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");

  const job = await prisma.printJob.findFirst({
    where: { id, shopId: shop.id },
  });

  if (!job) {
    return NextResponse.json(
      { error: "Antrean tidak ditemukan." },
      { status: 404 }
    );
  }

  if (action === "CONFIRM_CASH") {
    if (job.batchCode) {
      await prisma.printJob.updateMany({
        where: {
          shopId: shop.id,
          batchCode: job.batchCode,
          paymentStatus: "PENDING",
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
        printStatus: job.holdUntilArrival ? "HOLD_FOR_PICKUP" : "QUEUED",
      },
    });
    return NextResponse.json({ ok: true, job: updated });
  }

  if (action === "APPROVE_JOB") {
    cancelScheduledCompletion(job.id);
    if (job.printStatus !== "PENDING_APPROVAL" || !job.storedFilePath) {
      return NextResponse.json(
        { error: "Antrean ini tidak dalam status menunggu persetujuan atau file sudah dihapus." },
        { status: 400 }
      );
    }
    const nextStatus = job.holdUntilArrival ? "HOLD_FOR_PICKUP" : "QUEUED";
    if (job.batchCode) {
      await prisma.printJob.updateMany({
        where: {
          shopId: shop.id,
          batchCode: job.batchCode,
          printStatus: "PENDING_APPROVAL",
          storedFilePath: { not: null },
        },
        data: { printStatus: nextStatus },
      });
      const updated = await prisma.printJob.findUnique({ where: { id: job.id } });
      return NextResponse.json({ ok: true, job: updated });
    }
    const updated = await prisma.printJob.update({
      where: { id: job.id },
      data: { printStatus: nextStatus },
    });
    return NextResponse.json({ ok: true, job: updated });
  }

  if (action === "REJECT_JOB") {
    cancelScheduledCompletion(job.id);
    if (job.printStatus !== "PENDING_APPROVAL") {
      return NextResponse.json(
        { error: "Hanya antrean berstatus menunggu persetujuan yang bisa ditolak dengan pengembalian kuota." },
        { status: 400 }
      );
    }
    if (job.batchCode) {
      const siblings = await prisma.printJob.findMany({
        where: {
          shopId: shop.id,
          batchCode: job.batchCode,
          printStatus: "PENDING_APPROVAL",
        },
      });
      await Promise.all(
        siblings.map((s) => deleteUploadedFile(s.storedFilePath).catch(() => {}))
      );
      await prisma.printJob.updateMany({
        where: {
          shopId: shop.id,
          batchCode: job.batchCode,
          printStatus: "PENDING_APPROVAL",
        },
        data: {
          printStatus: "CANCELLED",
          storedFilePath: null,
          fileDeletedAt: new Date(),
        },
      });
      const refundByPin = new Map<string, number>();
      for (const s of siblings) {
        if (s.quotaPinId) {
          const pages = Math.max(1, (s.pageCount || 1) * (s.copies || 1));
          refundByPin.set(s.quotaPinId, (refundByPin.get(s.quotaPinId) || 0) + pages);
        }
      }
      for (const [pinId, refundPages] of refundByPin.entries()) {
        const pin = await prisma.shopQuotaPin.findUnique({ where: { id: pinId } });
        if (pin) {
          await prisma.shopQuotaPin.update({
            where: { id: pinId },
            data: { usedPages: Math.max(0, pin.usedPages - refundPages) },
          });
        }
      }
      const updated = await prisma.printJob.findUnique({ where: { id: job.id } });
      return NextResponse.json({ ok: true, job: updated });
    }

    await deleteUploadedFile(job.storedFilePath).catch(() => {});
    const updated = await prisma.printJob.update({
      where: { id: job.id },
      data: {
        printStatus: "CANCELLED",
        storedFilePath: null,
        fileDeletedAt: new Date(),
      },
    });
    if (job.quotaPinId) {
      const refundPages = Math.max(1, (job.pageCount || 1) * (job.copies || 1));
      const pin = await prisma.shopQuotaPin.findUnique({
        where: { id: job.quotaPinId },
      });
      if (pin) {
        await prisma.shopQuotaPin.update({
          where: { id: pin.id },
          data: { usedPages: Math.max(0, pin.usedPages - refundPages) },
        });
      }
    }
    return NextResponse.json({ ok: true, job: updated });
  }

  if (action === "RELEASE_HOLD") {
    cancelScheduledCompletion(job.id);
    if (job.paymentStatus !== "PAID" || !job.storedFilePath) {
      return NextResponse.json(
        {
          error:
            "Antrean tidak bisa dilepas ke printer karena belum lunas atau file sudah dihapus.",
        },
        { status: 400 }
      );
    }
    const updated = await prisma.printJob.update({
      where: { id: job.id },
      data: { printStatus: "QUEUED" },
    });
    return NextResponse.json({ ok: true, job: updated });
  }

  if (action === "REQUEUE") {
    cancelScheduledCompletion(job.id);
    if (job.paymentStatus !== "PAID" || !job.storedFilePath) {
      return NextResponse.json(
        {
          error:
            "Antrean tidak bisa dicetak ulang karena belum lunas atau file sudah dihapus.",
        },
        { status: 400 }
      );
    }

    const rawResumeRange = String(body.resumePageRange || "").trim();
    let nextResumeRange: string | null = null;
    if (rawResumeRange && rawResumeRange.toUpperCase() !== "ALL") {
      const totalPages = Math.max(1, job.pageCount || 1);
      const indices = parsePageRangeIndices(totalPages, rawResumeRange, false);
      if (indices.length === 0) {
        return NextResponse.json(
          {
            error: `Rentang halaman tidak valid. Gunakan angka 1–${totalPages} (misal: ${Math.min(
              2,
              totalPages
            )}-${totalPages}).`,
          },
          { status: 400 }
        );
      }
      nextResumeRange = rawResumeRange.slice(0, 60);
    }

    const updated = await prisma.printJob.update({
      where: { id: job.id },
      data: {
        printStatus: "QUEUED",
        resumePageRange: nextResumeRange,
      },
    });
    return NextResponse.json({ ok: true, job: updated });
  }

  if (action === "PRINTING") {
    cancelScheduledCompletion(job.id);
    const updated = await prisma.printJob.update({
      where: { id: job.id },
      data: { printStatus: "PRINTING" },
    });
    return NextResponse.json({ ok: true, job: updated });
  }

  if (action === "COMPLETE") {
    cancelScheduledCompletion(job.id);
    await deleteUploadedFile(job.storedFilePath);
    const updated = await prisma.printJob.update({
      where: { id: job.id },
      data: {
        paymentStatus: "PAID",
        printStatus: "COMPLETED",
        storedFilePath: null,
        fileDeletedAt: new Date(),
      },
    });
    return NextResponse.json({ ok: true, job: updated });
  }

  if (action === "CANCEL") {
    cancelScheduledCompletion(job.id);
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

  return NextResponse.json({ error: "Aksi tidak valid." }, { status: 400 });
}
