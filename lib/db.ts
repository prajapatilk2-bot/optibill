import { PrismaClient } from "@prisma/client";
import { withAccelerate } from "@prisma/extension-accelerate";

// One Prisma client per server instance.
// The vendor's own app (Neon) uses a normal postgresql:// URL. A client deployment on Prisma Postgres uses a
// prisma+postgres:// URL, which needs the Accelerate extension. (Migrations and the seed use DIRECT_URL instead.)
function create(): PrismaClient {
  const client = new PrismaClient();
  if (process.env.DATABASE_URL?.startsWith("prisma+postgres://")) {
    // The extension changes the client's TypeScript type; the rest of the app keeps using the plain PrismaClient type.
    return client.$extends(withAccelerate()) as unknown as PrismaClient;
  }
  return client;
}

const g = globalThis as unknown as { prisma?: PrismaClient };
export const prisma = g.prisma ?? create();
if (process.env.NODE_ENV !== "production") g.prisma = prisma;
