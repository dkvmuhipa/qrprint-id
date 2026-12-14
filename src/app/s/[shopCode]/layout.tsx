import { Suspense } from "react";
import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import { prisma } from "@/lib/prisma";

const appUrl =
  process.env.NEXT_PUBLIC_APP_URL || "https://ngeprint.gellona.web.id";

async function getShopMetadataInfo(rawShopCode: string) {
  "use cache";
  cacheLife("minutes");
  try {
    let decoded = String(rawShopCode || "");
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      // keep raw if malformed URI component
    }
    const cleaned = decoded.replace(/[\u200B-\u200D\uFEFF\s]+/g, "").trim();
    const slugCleaned = cleaned.replace(/[^a-zA-Z0-9_-]/g, "").toLowerCase();
    const candidates = Array.from(
      new Set(
        [
          cleaned,
          cleaned.toLowerCase(),
          cleaned.toUpperCase(),
          slugCleaned,
        ].filter(Boolean)
      )
    );
    if (candidates.length === 0) return null;

    return await prisma.shop.findFirst({
      where: {
        OR: candidates.map((code) => ({ shopCode: code })),
      },
      select: {
        shopCode: true,
        name: true,
        address: true,
        city: true,
        tagline: true,
        bwPrice: true,
        phone: true,
        latitude: true,
        longitude: true,
        isTestShop: true,
        showInDirectory: true,
      },
    });
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ shopCode: string }>;
}): Promise<Metadata> {
  const { shopCode } = await params;
  const shop = await getShopMetadataInfo(shopCode);

  if (!shop) {
    return {
      title: "Portal Cetak Mandiri",
      description:
        "Unggah dokumen PDF, Word, Excel, PPT, atau foto dari HP, bayar QRIS otomatis, langsung tercetak tanpa antre di kasir.",
    };
  }

  const priceLabel = shop.bwPrice.toLocaleString("id-ID");
  const title = `Cetak Mandiri di ${shop.name} — Mulai Rp ${priceLabel}/lbr`;
  const locationText = shop.city
    ? `${shop.city}${shop.address ? ` · ${shop.address}` : ""}`
    : shop.address;
  const description = `${shop.tagline ? `${shop.tagline}. ` : ""}Unggah PDF, Word, Excel, PPT, atau foto langsung dari HP ke printer ${shop.name}${
    locationText ? ` (${locationText})` : ""
  }. Bayar QRIS instan, langsung tercetak & file otomatis terhapus.`;
  const isPrivateOrTest = shop.isTestShop || shop.showInDirectory === false;

  return {
    title,
    description,
    ...(isPrivateOrTest
      ? { robots: { index: false, follow: false } }
      : {}),
    alternates: {
      canonical: `/s/${shop.shopCode}`,
    },
    openGraph: {
      type: "website",
      locale: "id_ID",
      url: `${appUrl}/s/${shop.shopCode}`,
      siteName: "Ngeprint by Gellona Teknologi",
      title,
      description,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}

async function ShopLocalBusinessJsonLd({
  params,
}: {
  params: Promise<{ shopCode: string }>;
}) {
  const { shopCode } = await params;
  const shop = await getShopMetadataInfo(shopCode);
  if (!shop || shop.isTestShop || shop.showInDirectory === false) {
    return null;
  }

  const priceLabel = shop.bwPrice.toLocaleString("id-ID");
  const hasGeo =
    typeof shop.latitude === "number" &&
    Number.isFinite(shop.latitude) &&
    typeof shop.longitude === "number" &&
    Number.isFinite(shop.longitude);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "@id": `${appUrl}/s/${shop.shopCode}#business`,
    name: shop.name,
    url: `${appUrl}/s/${shop.shopCode}`,
    description: `${shop.tagline ? `${shop.tagline}. ` : ""}Layanan cetak mandiri via QR & QRIS di ${shop.name}.`,
    priceRange: `Mulai Rp ${priceLabel}/lbr`,
    address: {
      "@type": "PostalAddress",
      streetAddress: shop.address,
      ...(shop.city ? { addressLocality: shop.city } : {}),
      addressCountry: "ID",
    },
    ...(shop.phone ? { telephone: shop.phone } : {}),
    ...(hasGeo
      ? {
          geo: {
            "@type": "GeoCoordinates",
            latitude: shop.latitude,
            longitude: shop.longitude,
          },
        }
      : {}),
    isPartOf: {
      "@type": "WebSite",
      name: "Ngeprint by Gellona Teknologi",
      url: appUrl,
    },
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
    />
  );
}

export default function ShopPortalLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ shopCode: string }>;
}) {
  return (
    <>
      <Suspense fallback={null}>
        <ShopLocalBusinessJsonLd params={params} />
      </Suspense>
      {children}
    </>
  );
}
