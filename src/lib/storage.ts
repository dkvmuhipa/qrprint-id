import fs from "fs/promises";
import path from "path";
import os from "os";
import crypto from "crypto";

// On Vercel / read-only serverless filesystems, process.cwd() is read-only; use /tmp or UPLOADS_DIR env
const UPLOADS_DIR =
  process.env.UPLOADS_DIR ||
  (process.env.VERCEL
    ? path.join(os.tmpdir(), "ngeprint-uploads")
    : path.join(process.cwd(), "uploads"));

export interface VerifiedFileType {
  mimeType: "application/pdf" | "image/jpeg" | "image/png" | "image/webp";
  ext: ".pdf" | ".jpg" | ".png" | ".webp";
}

/**
 * Inspects actual file magic bytes instead of trusting client-supplied MIME or extension.
 */
export function detectVerifiedFileType(buffer: Buffer): VerifiedFileType | null {
  if (buffer.length < 12) return null;

  // PDF: %PDF-
  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return { mimeType: "application/pdf", ext: ".pdf" };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: "image/jpeg", ext: ".jpg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: "image/png", ext: ".png" };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return { mimeType: "image/webp", ext: ".webp" };
  }

  return null;
}

export async function ensureUploadsDir() {
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
}

export async function saveUploadedFile(
  buffer: Buffer,
  verifiedExt: ".pdf" | ".jpg" | ".png" | ".webp"
): Promise<string> {
  await ensureUploadsDir();
  const safeName = `${Date.now()}-${crypto.randomBytes(12).toString("hex")}${verifiedExt}`;
  const fullPath = path.join(UPLOADS_DIR, safeName);
  await fs.writeFile(fullPath, buffer);
  return safeName;
}

export function getUploadFullPath(storedFileName: string): string {
  const baseName = path.basename(storedFileName);
  const resolved = path.resolve(UPLOADS_DIR, baseName);
  if (!resolved.startsWith(path.resolve(UPLOADS_DIR))) {
    throw new Error("Invalid file path");
  }
  return resolved;
}

export async function deleteUploadedFile(
  storedFileName: string | null | undefined
): Promise<boolean> {
  if (!storedFileName) return false;
  try {
    const fullPath = getUploadFullPath(storedFileName);
    await fs.unlink(fullPath);
    return true;
  } catch {
    return false;
  }
}

let lastSweepAt = 0;
const SWEEP_INTERVAL_MS = 60 * 60 * 1000; // max 1x per hour

/**
 * Deletes orphaned upload files on disk older than `maxAgeHours` (default 24h).
 */
export async function cleanupOldUploadFiles(maxAgeHours = 24): Promise<number> {
  const now = Date.now();
  if (now - lastSweepAt < SWEEP_INTERVAL_MS) return 0;
  lastSweepAt = now;

  try {
    await ensureUploadsDir();
    const entries = await fs.readdir(UPLOADS_DIR, { withFileTypes: true });
    const cutoffMs = now - maxAgeHours * 60 * 60 * 1000;
    let deleted = 0;

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const fullPath = path.join(UPLOADS_DIR, entry.name);
      try {
        const stat = await fs.stat(fullPath);
        if (stat.mtimeMs < cutoffMs) {
          await fs.unlink(fullPath);
          deleted += 1;
        }
      } catch {
        // ignore individual file errors
      }
    }
    return deleted;
  } catch {
    return 0;
  }
}
