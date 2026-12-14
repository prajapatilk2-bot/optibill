/* eslint-disable no-console */
// Restores an OptiBill backup file (.optibackup) into an EMPTY database.
//
//   1. Create a new empty database and put its address in .env (DATABASE_URL / DIRECT_URL), then create the tables:  npx prisma migrate deploy
//   2. BACKUP_PASSPHRASE="the passphrase" npx tsx scripts/restore-backup.ts path/to/optibill-backup-2026-12-14.optibackup
//      (if you never set BACKUP_PASSPHRASE, the passphrase is your JWT_SECRET: put it in the environment instead)
//
// All or nothing: it runs in one transaction, so a problem leaves the database empty, never half full. It refuses to touch a database that
// already has data, and checks every table's row count afterwards.
import { readFileSync } from "fs";
import { Prisma, PrismaClient } from "@prisma/client";
import { unpackBackup } from "../lib/backupFormat";
import { foreignKeys, restoreOrder, rowPasses } from "../lib/backupRestore";

const lcFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const CHUNK = 500;

type Delegate = { createMany: (a: { data: unknown[] }) => Promise<{ count: number }>; count: () => Promise<number> };

async function main() {
  try { (process as unknown as { loadEnvFile?: (p: string) => void }).loadEnvFile?.(".env"); } catch { /* no .env file: the variables must already be set */ }
  const file = process.argv[2];
  const passphrase = process.env.BACKUP_PASSPHRASE?.trim() || process.env.JWT_SECRET?.trim();
  if (!file || !passphrase) {
    console.error('Usage: BACKUP_PASSPHRASE="..." npx tsx scripts/restore-backup.ts <backup file>\n(no BACKUP_PASSPHRASE: JWT_SECRET is used)');
    process.exit(1);
  }
  const data = unpackBackup(readFileSync(file), passphrase);
  console.log(`Backup made ${data.meta.createdAt}: ${Object.values(data.meta.counts).reduce((s, n) => s + n, 0)} records in ${Object.keys(data.tables).length} tables.`);

  const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL / DIRECT_URL is not set");
  const prisma = new PrismaClient({ datasourceUrl: url });
  const models = Prisma.dmmf.datamodel.models;
  const known = new Set(models.map((m) => m.name));
  const unknown = Object.keys(data.tables).filter((t) => !known.has(t) && data.tables[t].length);
  if (unknown.length) throw new Error(`The backup has tables this version of the app does not have (${unknown.join(", ")}). Restore with the same version of the code that made it.`);

  // refuse a database that already holds data
  for (const m of models) {
    if (!(m.name in data.tables)) continue;
    const n = await (prisma as unknown as Record<string, Delegate>)[lcFirst(m.name)].count();
    if (n > 0) throw new Error(`The database is not empty (table ${m.name} has ${n} rows). Restore into a new, empty database.`);
  }

  const { order, cyclic } = restoreOrder(models.map((m) => ({ name: m.name, fields: m.fields.map((f) => ({ name: f.name, type: f.type, isId: f.isId, relationFromFields: f.relationFromFields })) })));
  if (cyclic.length) console.warn(`Note: tables in a reference loop (${cyclic.join(", ")}) are inserted last.`);

  await prisma.$transaction(
    async (tx) => {
      const t = tx as unknown as Record<string, Delegate>;
      for (const name of order) {
        const rows = data.tables[name];
        if (!rows?.length) continue;
        const model = models.find((m) => m.name === name)!;
        const idCol = model.fields.find((f) => f.isId)?.name ?? "id";
        const selfCols = foreignKeys({ name, fields: model.fields.map((f) => ({ name: f.name, type: f.type, relationFromFields: f.relationFromFields })) }).filter((k) => k.target === name).map((k) => k.column);
        const jsonCols = model.fields.filter((f) => f.type === "Json").map((f) => f.name);
        const clean = rows.map((r) => { // a Json column that was NULL comes back as null: Prisma wants that spelled out
          const c = { ...r };
          for (const col of jsonCols) if (c[col] === null) c[col] = Prisma.DbNull;
          return c;
        });
        let n = 0;
        for (const pass of rowPasses(clean, idCol, selfCols)) {
          for (let i = 0; i < pass.length; i += CHUNK) n += (await t[lcFirst(name)].createMany({ data: pass.slice(i, i + CHUNK) })).count;
        }
        console.log(`  ${name.padEnd(24)} ${n}`);
      }
      // the id counters must continue after the biggest restored id
      for (const m of models) {
        const id = m.fields.find((f) => f.isId);
        if (id && id.type === "Int" && id.default && typeof id.default === "object" && "name" in id.default && id.default.name === "autoincrement" && data.tables[m.name]?.length) {
          await tx.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"${m.name}"', '${id.name}'), (SELECT MAX("${id.name}") FROM "${m.name}"), true)`);
        }
      }
    },
    { timeout: 30 * 60_000, maxWait: 60_000 }
  );

  // verify
  let bad = 0;
  for (const [name, expected] of Object.entries(data.meta.counts)) {
    const got = await (prisma as unknown as Record<string, Delegate>)[lcFirst(name)].count();
    if (got !== expected) { bad++; console.error(`MISMATCH ${name}: backup ${expected}, database ${got}`); }
  }
  await prisma.$disconnect();
  if (bad) process.exit(1);
  console.log("\nRestore finished: every table matches the backup.");
}

main().catch((e) => { console.error(`\nRestore failed: ${e instanceof Error ? e.message : e}`); process.exit(1); });
