import { NextResponse } from "next/server";
import { getCurrentShop } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

function randomSuffix(): string {
  const chars = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let out = "";
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export async function GET(req: Request) {
  const shop = await getCurrentShop();
  if (!shop) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const monthParam = String(url.searchParams.get("month") || "").trim();
  const formatParam = String(url.searchParams.get("format") || "").trim();

  let dateFilter: { gte?: Date; lt?: Date } | undefined;
  if (/^\d{4}-\d{2}$/.test(monthParam)) {
    const [yStr, mStr] = monthParam.split("-");
    const y = Number(yStr);
    const m = Number(mStr);
    if (y >= 2020 && m >= 1 && m <= 12) {
      const startWibUtc = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0) - 7 * 3600 * 1000);
      const endWibUtc = new Date(Date.UTC(y, m, 1, 0, 0, 0) - 7 * 3600 * 1000);
      dateFilter = { gte: startWibUtc, lt: endWibUtc };
    }
  }

  const [pins, allQuotaJobs] = await Promise.all([
    prisma.shopQuotaPin.findMany({
      where: { shopId: shop.id },
      orderBy: { createdAt: "desc" },
    }),
    prisma.printJob.findMany({
      where: {
        shopId: shop.id,
        paymentMethod: "QUOTA_PIN",
        printStatus: { not: "CANCELLED" },
        ...(dateFilter ? { createdAt: dateFilter } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 1000,
      select: {
        id: true,
        jobCode: true,
        customerName: true,
        fileName: true,
        pageCount: true,
        copies: true,
        colorMode: true,
        paperSize: true,
        quotaPinId: true,
        quotaLabel: true,
        printStatus: true,
        createdAt: true,
      },
    }),
  ]);

  const recentJobs = allQuotaJobs.slice(0, 25);

  const reportMap = new Map<
    string,
    {
      label: string;
      jobsCount: number;
      bwPages: number;
      colorPages: number;
      totalPages: number;
    }
  >();

  for (const j of allQuotaJobs) {
    const label = j.quotaLabel || "PIN Terhapus / Lainnya";
    const pages = Math.max(1, (j.pageCount || 1) * (j.copies || 1));
    const entry = reportMap.get(label) || {
      label,
      jobsCount: 0,
      bwPages: 0,
      colorPages: 0,
      totalPages: 0,
    };
    entry.jobsCount += 1;
    if (j.colorMode === "COLOR" || j.colorMode === "AUTO") {
      entry.colorPages += pages;
    } else {
      entry.bwPages += pages;
    }
    entry.totalPages += pages;
    reportMap.set(label, entry);
  }

  const pinReport = Array.from(reportMap.values()).sort(
    (a, b) => b.totalPages - a.totalPages
  );

  if (formatParam === "csv") {
    const esc = (v: unknown) => {
      const s = String(v ?? "").replace(/"/g, '""');
      return `"${s}"`;
    };
    const lines: string[] = [];
    lines.push(
      `REKAP PEMAKAIAN KERTAS PIN KUOTA — ${shop.name}${
        monthParam ? ` (${monthParam})` : ""
      }`
    );
    lines.push(
      ["Label Kelas / Guru", "Jumlah Cetak", "Lembar Hitam Putih", "Lembar Warna", "Total Lembar"]
        .map(esc)
        .join(",")
    );
    for (const r of pinReport) {
      lines.push(
        [r.label, r.jobsCount, r.bwPages, r.colorPages, r.totalPages]
          .map(esc)
          .join(",")
      );
    }
    lines.push("");
    lines.push("LOG DETAIL TRANSAKSI PIN KUOTA");
    lines.push(
      ["Waktu (WIB)", "Kode Antrean", "Nama / Kelas", "PIN / Label", "Nama File", "Halaman", "Rangkap", "Total Lembar", "Mode", "Status"]
        .map(esc)
        .join(",")
    );
    for (const j of allQuotaJobs) {
      const wibTime = new Date(j.createdAt).toLocaleString("id-ID", {
        timeZone: "Asia/Jakarta",
      });
      lines.push(
        [
          wibTime,
          j.jobCode,
          j.customerName,
          j.quotaLabel || "-",
          j.fileName,
          j.pageCount,
          j.copies,
          j.pageCount * j.copies,
          j.colorMode,
          j.printStatus,
        ]
          .map(esc)
          .join(",")
      );
    }
    const csvContent = "\uFEFF" + lines.join("\r\n");
    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="rekap-kuota-${shop.shopCode}${
          monthParam ? `-${monthParam}` : ""
        }.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const summary = pins.reduce(
    (acc, pin) => {
      acc.totalPins += 1;
      if (pin.isActive) acc.activePins += 1;
      acc.totalMaxPages += pin.maxPages;
      acc.totalUsedPages += pin.usedPages;
      return acc;
    },
    { totalPins: 0, activePins: 0, totalMaxPages: 0, totalUsedPages: 0 }
  );

  return NextResponse.json({ pins, recentJobs, summary, pinReport });
}

export async function POST(req: Request) {
  const shop = await getCurrentShop();
  if (!shop) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));

  if (body.action === "RESET_ALL_USED") {
    const res = await prisma.shopQuotaPin.updateMany({
      where: { shopId: shop.id },
      data: { usedPages: 0 },
    });
    const pins = await prisma.shopQuotaPin.findMany({
      where: { shopId: shop.id },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ ok: true, resetCount: res.count, pins });
  }

  if (body.action === "SEED_SCHOOL_PRESETS") {
    const existingCount = await prisma.shopQuotaPin.count({
      where: { shopId: shop.id },
    });
    if (existingCount + 3 > 50) {
      return NextResponse.json(
        { error: "Maksimal 50 PIN kuota per toko." },
        { status: 400 }
      );
    }

    const presets = [
      {
        label: "Kuota Kelas / Siswa (BW)",
        pinCode: `SISWA-${randomSuffix()}`,
        maxPages: 100,
        allowColor: false,
        maxPagesPerJob: 15,
        requireApproval: false,
      },
      {
        label: "Kuota Guru / Dosen",
        pinCode: `GURU-${randomSuffix()}`,
        maxPages: 500,
        allowColor: true,
        maxPagesPerJob: null,
        requireApproval: false,
      },
      {
        label: "Kuota Lab Komputer",
        pinCode: `LAB-${randomSuffix()}`,
        maxPages: 300,
        allowColor: true,
        maxPagesPerJob: null,
        requireApproval: false,
      },
    ];

    let addedCount = 0;
    for (const preset of presets) {
      try {
        await prisma.shopQuotaPin.create({
          data: {
            shopId: shop.id,
            label: preset.label,
            pinCode: preset.pinCode,
            maxPages: preset.maxPages,
            allowColor: preset.allowColor,
            maxPagesPerJob: preset.maxPagesPerJob,
            requireApproval: preset.requireApproval,
            isActive: true,
          },
        });
        addedCount += 1;
      } catch {
        // skip rare collision
      }
    }

    const pins = await prisma.shopQuotaPin.findMany({
      where: { shopId: shop.id },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ ok: true, addedCount, pins });
  }

  const currentCount = await prisma.shopQuotaPin.count({
    where: { shopId: shop.id },
  });
  if (currentCount >= 50) {
    return NextResponse.json(
      { error: "Maksimal 50 PIN kuota per toko." },
      { status: 400 }
    );
  }

  const label = String(body.label || "").trim().slice(0, 60);
  if (label.length < 2) {
    return NextResponse.json(
      { error: "Nama kelas/guru minimal 2 karakter." },
      { status: 400 }
    );
  }

  const pinCode = String(body.pinCode || "")
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, 16);
  if (pinCode.length < 4) {
    return NextResponse.json(
      { error: "Kode PIN minimal 4 karakter (huruf/angka/tanda hubung)." },
      { status: 400 }
    );
  }

  const maxPages = Math.round(Number(body.maxPages) || 0);
  if (maxPages < 1 || maxPages > 100000) {
    return NextResponse.json(
      { error: "Kuota lembar harus antara 1 dan 100.000 lembar." },
      { status: 400 }
    );
  }

  const duplicate = await prisma.shopQuotaPin.findFirst({
    where: { shopId: shop.id, pinCode },
    select: { id: true },
  });
  if (duplicate) {
    return NextResponse.json(
      { error: `Kode PIN "${pinCode}" sudah digunakan di toko Anda.` },
      { status: 409 }
    );
  }

  const allowColor = body.allowColor !== false;
  const rawPerJob = body.maxPagesPerJob;
  const parsedPerJob =
    rawPerJob === null || rawPerJob === undefined || rawPerJob === ""
      ? null
      : Math.round(Number(rawPerJob));
  if (
    parsedPerJob !== null &&
    (!Number.isFinite(parsedPerJob) || parsedPerJob < 1 || parsedPerJob > 1000)
  ) {
    return NextResponse.json(
      { error: "Batas maks lembar per cetak harus antara 1 dan 1.000 lembar." },
      { status: 400 }
    );
  }
  const requireApproval = Boolean(body.requireApproval);

  const pin = await prisma.shopQuotaPin.create({
    data: {
      shopId: shop.id,
      label,
      pinCode,
      maxPages,
      allowColor,
      maxPagesPerJob: parsedPerJob,
      requireApproval,
      isActive: true,
    },
  });

  return NextResponse.json({ ok: true, pin }, { status: 201 });
}

export async function PATCH(req: Request) {
  const shop = await getCurrentShop();
  if (!shop) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const id = String(body.id || "").trim();
  if (!id) {
    return NextResponse.json(
      { error: "ID PIN kuota wajib diisi." },
      { status: 400 }
    );
  }

  const existing = await prisma.shopQuotaPin.findFirst({
    where: { id, shopId: shop.id },
  });
  if (!existing) {
    return NextResponse.json(
      { error: "PIN kuota tidak ditemukan." },
      { status: 404 }
    );
  }

  if (body.action === "RESET_USED") {
    const pin = await prisma.shopQuotaPin.update({
      where: { id: existing.id },
      data: { usedPages: 0 },
    });
    return NextResponse.json({ ok: true, pin });
  }

  if (body.action === "TOPUP") {
    const addPages = Math.max(
      1,
      Math.min(50000, Math.round(Number(body.addPages) || 100))
    );
    const pin = await prisma.shopQuotaPin.update({
      where: { id: existing.id },
      data: { maxPages: { increment: addPages } },
    });
    return NextResponse.json({ ok: true, pin });
  }

  const updateData: {
    label?: string;
    maxPages?: number;
    allowColor?: boolean;
    maxPagesPerJob?: number | null;
    requireApproval?: boolean;
    isActive?: boolean;
  } = {};

  if (body.label !== undefined) {
    const label = String(body.label || "").trim().slice(0, 60);
    if (label.length < 2) {
      return NextResponse.json(
        { error: "Nama kelas/guru minimal 2 karakter." },
        { status: 400 }
      );
    }
    updateData.label = label;
  }

  if (body.maxPages !== undefined) {
    const maxPages = Math.round(Number(body.maxPages) || 0);
    if (maxPages < 1 || maxPages > 100000) {
      return NextResponse.json(
        { error: "Kuota lembar harus antara 1 dan 100.000 lembar." },
        { status: 400 }
      );
    }
    updateData.maxPages = maxPages;
  }

  if (body.allowColor !== undefined) {
    updateData.allowColor = Boolean(body.allowColor);
  }

  if (body.maxPagesPerJob !== undefined) {
    const raw = body.maxPagesPerJob;
    if (raw === null || raw === "") {
      updateData.maxPagesPerJob = null;
    } else {
      const n = Math.round(Number(raw));
      if (!Number.isFinite(n) || n < 1 || n > 1000) {
        return NextResponse.json(
          { error: "Batas maks lembar per cetak harus antara 1 dan 1.000 lembar." },
          { status: 400 }
        );
      }
      updateData.maxPagesPerJob = n;
    }
  }

  if (body.requireApproval !== undefined) {
    updateData.requireApproval = Boolean(body.requireApproval);
  }

  if (body.isActive !== undefined) {
    updateData.isActive = Boolean(body.isActive);
  }

  const pin = await prisma.shopQuotaPin.update({
    where: { id: existing.id },
    data: updateData,
  });

  return NextResponse.json({ ok: true, pin });
}

export async function DELETE(req: Request) {
  const shop = await getCurrentShop();
  if (!shop) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  let id = String(url.searchParams.get("id") || "").trim();
  if (!id) {
    const body = await req.json().catch(() => ({}));
    id = String(body.id || "").trim();
  }

  if (!id) {
    return NextResponse.json(
      { error: "ID PIN kuota wajib diisi." },
      { status: 400 }
    );
  }

  const existing = await prisma.shopQuotaPin.findFirst({
    where: { id, shopId: shop.id },
  });
  if (!existing) {
    return NextResponse.json(
      { error: "PIN kuota tidak ditemukan." },
      { status: 404 }
    );
  }

  await prisma.shopQuotaPin.delete({
    where: { id: existing.id },
  });

  return NextResponse.json({ ok: true });
}
