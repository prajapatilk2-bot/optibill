import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

// The seed talks to the database directly (DIRECT_URL, a postgres:// address); DATABASE_URL may be a prisma+postgres:// one.
const prisma = new PrismaClient(process.env.DIRECT_URL ? { datasourceUrl: process.env.DIRECT_URL } : undefined);

const DEFAULT_CATEGORIES = ["Lens", "Frame", "Sunglasses", "Contact Lens", "Accessories", "Other"];

async function main() {
  for (const name of DEFAULT_CATEGORIES) {
    await prisma.category.upsert({ where: { name }, update: {}, create: { name } });
  }

  // Shop settings row (defaults only; never overwrites what the owner has saved).
  // SHOP_NAME (set on a client deployment by the vendor's deploy pipeline) is the shop's name until the owner changes it in Settings → Shop:
  // it is only ever used for a name that is still the default, so a name the owner saved is never overwritten.
  const shopName = process.env.SHOP_NAME?.trim().slice(0, 80);
  await prisma.shopSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1, ...(shopName ? { shopName } : {}) } });
  if (shopName) await prisma.shopSettings.updateMany({ where: { id: 1, shopName: "Optical Shop" }, data: { shopName } });

  // First login = SUPER_ADMIN. Skipped if that username already exists (never overwrites a changed password).
  const username = (process.env.ADMIN_USERNAME || "admin").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "admin123";
  const existing = await prisma.user.findFirst({ where: { username: { equals: username, mode: "insensitive" } } });
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase() || null; // optional: enables "Forgot password" for this login
  if (!existing) {
    await prisma.user.create({
      // ADMIN_MUST_CHANGE_PASSWORD=1 (set for client deployments): the password above is temporary, the owner must choose their own
      data: { name: "Admin", username, email: adminEmail, passwordHash: await bcrypt.hash(password, 10), role: "SUPER_ADMIN", mustChangePassword: process.env.ADMIN_MUST_CHANGE_PASSWORD === "1" },
    });
    console.log(`Created SUPER_ADMIN user "${username}"`);
  } else if (adminEmail && !existing.email) {
    // only fills a missing email; never overwrites anything the owner has set
    await prisma.user.update({ where: { id: existing.id }, data: { email: adminEmail } }).catch(() => {});
  }
  // The vendor's own deployment: MASTER_USERNAME / MASTER_PASSWORD create the MASTER_ADMIN login (access to /admin) and
  // exempt this deployment from the subscription clock. Never overwrites an existing login.
  const masterName = process.env.MASTER_USERNAME?.trim().toLowerCase();
  const masterPass = process.env.MASTER_PASSWORD;
  if (masterName && masterPass) {
    const found = await prisma.user.findFirst({ where: { username: { equals: masterName, mode: "insensitive" } } });
    if (!found) {
      await prisma.user.create({
        data: {
          name: "Master Admin",
          username: masterName,
          email: process.env.MASTER_EMAIL?.trim().toLowerCase() || null,
          passwordHash: await bcrypt.hash(masterPass, 10),
          role: "MASTER_ADMIN",
        },
      });
      console.log(`Created MASTER_ADMIN user "${masterName}"`);
    }
    await prisma.shopSettings.update({ where: { id: 1 }, data: { subscriptionStatus: "ACTIVE", subscriptionEnd: null } });
  }
  console.log("Seed complete");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
