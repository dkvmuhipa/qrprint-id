import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { evaluateShopOpenStatus } from "@/lib/shop-hours";

const PLAN_RANK: Record<string, number> = {
  PREMIUM: 3,
  PRO: 2,
  BULANAN: 1,
};

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawLimit = Number(searchParams.get("limit"));
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(100, Math.floor(rawLimit)))
    : 24;

  try {
    const shops = await prisma.shop.findMany({
      where: {
        showInDirectory: true,
        planStatus: "ACTIVE",
        OR: [
          { plan: { in: ["BULANAN", "PRO", "PREMIUM"] } },
          { isTestShop: true },
          { isFeaturedPartner: true },
        ],
      },
      select: {
        id: true,
        shopCode: true,
        name: true,
        address: true,
        city: true,
        tagline: true,
        mapsUrl: true,
        latitude: true,
        longitude: true,
        instagramHandle: true,
        logoDataUrl: true,
        plan: true,
        planExpiresAt: true,
        isTestShop: true,
        isFeaturedPartner: true,
        bwPrice: true,
        colorPrice: true,
        agentLastSeen: true,
        isOpenManual: true,
        openHour: true,
        closeHour: true,
        openDays: true,
        timeZone: true,
        closedMessage: true,
        createdAt: true,
      },
    });

    const nowMs = Date.now();
    const eligibleShops = shops.filter(
      (s) => !s.planExpiresAt || new Date(s.planExpiresAt).getTime() > nowMs
    );
    const shopIds = eligibleShops.map((s) => s.id);
    const ratingRows =
      shopIds.length > 0
        ? await prisma.printJob.groupBy({
            by: ["shopId"],
            where: {
              shopId: { in: shopIds },
              ratingScore: { not: null },
            },
            _avg: { ratingScore: true },
            _count: { ratingScore: true },
          })
        : [];
    const ratingMap = new Map<string, { avg: number; count: number }>();
    for (const row of ratingRows) {
      if (!row.shopId || row._avg.ratingScore == null) continue;
      ratingMap.set(row.shopId, {
        avg: Number(row._avg.ratingScore.toFixed(1)),
        count: row._count.ratingScore,
      });
    }

    const activePartners = eligibleShops
      .map((s) => {
        const ratingInfo = ratingMap.get(s.id);
        const isAgentOnline = s.agentLastSeen
          ? nowMs - new Date(s.agentLastSeen).getTime() < 20_000
          : false;
        const openStatus = evaluateShopOpenStatus({
          isOpenManual: s.isOpenManual,
          openHour: s.openHour,
          closeHour: s.closeHour,
          openDays: s.openDays,
          timeZone: s.timeZone,
          closedMessage: s.closedMessage,
        });
        return {
          shopCode: s.shopCode,
          name: s.name,
          address: s.address,
          city: s.city || "",
          tagline: s.tagline || "",
          mapsUrl: s.mapsUrl || "",
          latitude: s.latitude ?? null,
          longitude: s.longitude ?? null,
          instagramHandle: s.instagramHandle || "",
          logoDataUrl: s.logoDataUrl || null,
          plan: s.plan,
          isTestShop: Boolean(s.isTestShop),
          isFeaturedPartner: Boolean(s.isFeaturedPartner),
          bwPrice: s.bwPrice,
          colorPrice: s.colorPrice,
          isAgentOnline,
          isShopOpen: openStatus.isOpen,
          scheduleLabel: openStatus.scheduleLabel,
          ratingAvg: ratingInfo?.avg ?? null,
          ratingCount: ratingInfo?.count ?? 0,
          _rank: PLAN_RANK[s.plan] || 0,
          _createdMs: new Date(s.createdAt).getTime(),
        };
      })
      .sort((a, b) => {
        const aFeat = a.isFeaturedPartner ? 1 : 0;
        const bFeat = b.isFeaturedPartner ? 1 : 0;
        if (bFeat !== aFeat) return bFeat - aFeat;
        const aReady = a.isShopOpen && a.isAgentOnline ? 1 : 0;
        const bReady = b.isShopOpen && b.isAgentOnline ? 1 : 0;
        if (bReady !== aReady) return bReady - aReady;
        const aRealPaid = !a.isTestShop ? 1 : 0;
        const bRealPaid = !b.isTestShop ? 1 : 0;
        if (bRealPaid !== aRealPaid) return bRealPaid - aRealPaid;
        if (b._rank !== a._rank) return b._rank - a._rank;
        const aHasLogo = a.logoDataUrl ? 1 : 0;
        const bHasLogo = b.logoDataUrl ? 1 : 0;
        if (bHasLogo !== aHasLogo) return bHasLogo - aHasLogo;
        return a._createdMs - b._createdMs;
      })
      .slice(0, limit)
      .map(({ _rank, _createdMs, ...rest }) => rest);

    return NextResponse.json(
      { partners: activePartners },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        },
      }
    );
  } catch (err) {
    console.error("Fetch public partners error:", err);
    return NextResponse.json({ partners: [] }, { status: 200 });
  }
}
