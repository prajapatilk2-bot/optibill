import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const DEFAULT_CATEGORIES = ["Lens", "Frame", "Sunglasses", "Contact Lens", "Accessories", "Other"];

async function main() {
  for (const name of DEFAULT_CATEGORIES) {
    await prisma.category.upsert({ where: { name }, update: {}, create: { name } });
  }

  // Shop settings row (defaults only; never overwrites what the owner has saved).
  await prisma.shopSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });

  // First login = SUPER_ADMIN. Skipped if that username already exists (never overwrites a changed password).
  const username = (process.env.ADMIN_USERNAME || "admin").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "admin123";
  const existing = await prisma.user.findFirst({ where: { username: { equals: username, mode: "insensitive" } } });
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase() || null; // optional: enables "Forgot password" for this login
  if (!existing) {
    await prisma.user.create({
      data: { name: "Admin", username, email: adminEmail, passwordHash: await bcrypt.hash(password, 10), role: "SUPER_ADMIN" },
    });
    console.log(`Created SUPER_ADMIN user "${username}"`);
  } else if (adminEmail && !existing.email) {
    // only fills a missing email; never overwrites anything the owner has set
    await prisma.user.update({ where: { id: existing.id }, data: { email: adminEmail } }).catch(() => {});
  }
  console.log("Seed complete");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
