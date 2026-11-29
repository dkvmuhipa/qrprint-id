import { NextResponse } from "next/server";
import { getCurrentShop } from "@/lib/auth";
import { decryptSecret } from "@/lib/crypto-secrets";

export async function POST(req: Request) {
  const shop = await getCurrentShop();
  if (!shop) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const rawInputKey =
      typeof body.midtransServerKey === "string"
        ? body.midtransServerKey.trim()
        : "";
    const storedKey = decryptSecret(shop.midtransServerKey);
    const serverKey = (
      rawInputKey ||
      storedKey ||
      process.env.MIDTRANS_SERVER_KEY ||
      ""
    ).trim();

    if (!serverKey) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Server Key Midtrans belum diisi dan belum tersimpan untuk toko ini.",
        },
        { status: 400 }
      );
    }

    const isProd = serverKey.startsWith("SB-Mid-")
      ? false
      : Boolean(
          body.midtransIsProd !== undefined
            ? body.midtransIsProd
            : shop.midtransIsProd
        );
    const mode = isProd ? "Production" : "Sandbox";
    const baseUrl = isProd
      ? "https://api.midtrans.com"
      : "https://api.sandbox.midtrans.com";

    const res = await fetch(`${baseUrl}/v2/ngeprint-ping-check/status`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Basic ${Buffer.from(`${serverKey}:`).toString("base64")}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });

    if (res.status === 401) {
      return NextResponse.json({
        ok: false,
        mode,
        error: `Autentikasi Midtrans ${mode} ditolak (HTTP 401). Periksa kecocokan Server Key dengan mode ${mode}.`,
      });
    }

    if (res.status === 200 || res.status === 404) {
      return NextResponse.json({
        ok: true,
        mode,
        message: `Koneksi Midtrans ${mode} valid dan terautentikasi. Siap menerima QRIS dinamis.`,
      });
    }

    return NextResponse.json({
      ok: false,
      mode,
      error: `Midtrans ${mode} merespons status HTTP ${res.status}. Periksa kembali konfigurasi akun Anda.`,
    });
  } catch (err) {
    return NextResponse.json({
      ok: false,
      error:
        err instanceof Error && err.name === "TimeoutError"
          ? "Koneksi ke server Midtrans timeout (>10 detik). Coba lagi."
          : "Gagal menghubungi server Midtrans. Periksa koneksi server.",
    });
  }
}
