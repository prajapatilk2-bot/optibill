// Creates / updates the database tables during the build.
//   default:                  prisma migrate deploy   (the normal path, needs a direct postgres:// DIRECT_URL)
//   PRISMA_DB_SYNC=push:      prisma db push          (client deployments whose Prisma Postgres gave no direct postgres:// address)
// `db push` builds the tables straight from schema.prisma and keeps no migration history.
import { spawnSync } from "node:child_process";

const push = (process.env.PRISMA_DB_SYNC ?? "").trim().toLowerCase() === "push";
const args = push ? ["prisma", "db", "push", "--skip-generate"] : ["prisma", "migrate", "deploy"];
console.log(`[db-sync] ${push ? "PRISMA_DB_SYNC=push" : "default"}: npx ${args.join(" ")}`);
const r = spawnSync("npx", args, { stdio: "inherit", shell: process.platform === "win32" });
process.exit(r.status ?? 1);
