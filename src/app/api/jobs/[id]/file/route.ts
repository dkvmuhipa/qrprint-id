import fs from "fs/promises";
import { NextResponse } from "next/server";
import { PDFDocument } from "pdf-lib";
import { getCurrentShop } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getUploadFullPath } from "@/lib/storage";
import { parsePageRangeIndices } from "@/lib/utils";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const agentKey = req.headers.get("x-agent-key");

  let shopId: string | null = null;
  let isAgentRequest = false;

  if (agentKey) {
    const shop = await prisma.shop.findUnique({ where: { agentKey } });
    if (shop) {
      shopId = shop.id;
      isAgentRequest = true;
    }
  } else {
    const shop = await getCurrentShop();
    if (shop) shopId = shop.id;
  }

  if (!shopId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const job = await prisma.printJob.findFirst({
    where: { id, shopId },
  });

  if (!job) {
    return NextResponse.json(
      { error: "File sudah dihapus dari server (Privacy by Design)." },
      { status: 404 }
    );
  }

  if (!isAgentRequest && job.jobType !== "CUSTOM_SERVICE") {
    return NextResponse.json(
      {
        error:
          "Privasi Terjaga: File cetak mandiri hanya dapat diakses oleh Print Agent saat proses cetak otomatis.",
      },
      { status: 403 }
    );
  }

  if (!job.storedFilePath) {
    return NextResponse.json(
      { error: "File sudah dihapus dari server (Privacy by Design)." },
      { status: 404 }
    );
  }

  try {
    const fullPath = getUploadFullPath(job.storedFilePath);
    let fileBuffer: Buffer = await fs.readFile(fullPath);

    if (
      isAgentRequest &&
      job.resumePageRange &&
      job.mimeType === "application/pdf"
    ) {
      try {
        const srcDoc = await PDFDocument.load(fileBuffer, {
          ignoreEncryption: true,
        });
        const totalPages = Math.max(1, srcDoc.getPageCount());
        const indices = parsePageRangeIndices(totalPages, job.resumePageRange);
        if (indices.length > 0 && indices.length < totalPages) {
          const trimmedPdf = await PDFDocument.create();
          const copied = await trimmedPdf.copyPages(srcDoc, indices);
          for (const page of copied) {
            trimmedPdf.addPage(page);
          }
          const trimmedBytes = await trimmedPdf.save();
          fileBuffer = Buffer.from(trimmedBytes);
        }
      } catch (trimErr) {
        console.error("Resume page range PDF trim fallback:", trimErr);
      }
    }

    return new NextResponse(new Uint8Array(fileBuffer), {
      status: 200,
      headers: {
        "Content-Type": job.mimeType || "application/octet-stream",
        "Content-Disposition": `inline; filename="${encodeURIComponent(
          job.fileName
        )}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "File tidak ditemukan di disk." },
      { status: 404 }
    );
  }
}
