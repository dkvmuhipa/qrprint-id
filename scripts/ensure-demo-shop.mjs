import crypto from "crypto";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const existing = await prisma.shop.findUnique({
    where: { shopCode: "gellona-fotokopi" },
    select: { id: true, shopCode: true, name: true, plan: true },
  });

  if (existing) {
    console.log(
      `Demo shop "${existing.shopCode}" already exists (id=${existing.id}, plan=${existing.plan}). Left untouched.`
    );
    return;
  }

  const passwordHash = await bcrypt.hash(
    crypto.randomBytes(24).toString("hex"),
    10
  );
  const agentKey = `demo_${crypto.randomBytes(16).toString("hex")}`;

  const created = await prisma.shop.create({
    data: {
      shopCode: "gellona-fotokopi",
      name: "Gellona Fotokopi",
      ownerName: "Tim Demo Ngeprint",
      email: "demo-showcase@ngeprint.gellona.web.id",
      phone: "085961194621",
      address: "Portal Demo & Simulasi Resmi Ngeprint",
      city: "Samarinda",
      tagline: "Simulasi cetak mandiri QRIS instan 24 jam — tanpa antre WA.",
      passwordHash,
      agentKey,
      plan: "DEMO",
      planStatus: "ACTIVE",
      planExpiresAt: new Date("2099-12-31T23:59:59.000Z"),
      showInDirectory: false,
      isTestShop: false,
      isOpenManual: true,
      timeZone: "Asia/Makassar",
      qrisName: "Gellona Fotokopi (Demo)",
      bwPrice: 500,
      colorPrice: 1500,
      photoPrice: 3000,
    },
    select: { id: true, shopCode: true, name: true },
  });

  console.log(
    `Created permanent demo showcase shop "${created.shopCode}" (id=${created.id}).`
  );
}

main()
  .catch((err) => {
    console.error("Failed to ensure demo shop:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
