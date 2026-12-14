import type { MetadataRoute } from "next";
import { prisma } from "@/lib/prisma";

const appUrl =
  process.env.NEXT_PUBLIC_APP_URL || "https://ngeprint.gellona.web.id";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const lastModified = "2026-12-14T00:00:00.000Z";
  const staticEntries: MetadataRoute.Sitemap = [
    {
      url: `${appUrl}/`,
      lastModified,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${appUrl}/mitra`,
      lastModified,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${appUrl}/tools`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.85,
    },
    {
      url: `${appUrl}/sekolah`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.85,
    },
    {
      url: `${appUrl}/panduan`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${appUrl}/brosur`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${appUrl}/register`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${appUrl}/privasi`,
      lastModified,
      changeFrequency: "yearly",
      priority: 0.4,
    },
    {
      url: `${appUrl}/ketentuan`,
      lastModified,
      changeFrequency: "yearly",
      priority: 0.4,
    },
  ];

  try {
    const shops = await prisma.shop.findMany({
      where: { showInDirectory: true, isTestShop: false },
      select: { shopCode: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
      take: 500,
    });
    const partnerEntries: MetadataRoute.Sitemap = shops.map((shop) => ({
      url: `${appUrl}/s/${shop.shopCode}`,
      lastModified: shop.updatedAt.toISOString(),
      changeFrequency: "weekly",
      priority: 0.85,
    }));
    return [...staticEntries, ...partnerEntries];
  } catch {
    return staticEntries;
  }
}
