import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "crypto";
import { gunzipSync, gzipSync } from "zlib";

// The file format of an OptiBill backup. Pure (no database, no app imports) so the restore script can use it too.
//   file   = "OPTIBKP1" | salt(16) | iv(12) | auth tag(16) | AES-256-GCM ciphertext
//   plain  = gzip( JSON { meta, tables: { ModelName: [row, ...] } } )
// The key is derived from a passphrase with scrypt; GCM authenticates everything, so a wrong passphrase or a damaged / altered file
// is detected instead of silently restoring garbage. Dates, bigints, decimals and bytes keep their type through JSON via tagged values.

export const BACKUP_MAGIC = "OPTIBKP1";
const SALT = 16, IV = 12, TAG = 16;

export type BackupRow = Record<string, unknown>;
export type BackupTables = Record<string, BackupRow[]>;
export interface BackupMeta {
  format: "optibill-backup";
  version: 1;
  createdAt: string;
  counts: Record<string, number>; // rows per table, checked again on restore
}
export interface BackupData {
  meta: BackupMeta;
  tables: BackupTables;
}

const T_DATE = "$$optibill:date", T_BIG = "$$optibill:bigint", T_DEC = "$$optibill:decimal", T_BYTES = "$$optibill:bytes";

function replacer(this: Record<string, unknown>, key: string, value: unknown): unknown {
  const raw = this[key]; // JSON.stringify has already turned a Date into a string by the time `value` arrives
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : { [T_DATE]: raw.toISOString() };
  if (typeof raw === "bigint") return { [T_BIG]: raw.toString() };
  if (raw instanceof Uint8Array) return { [T_BYTES]: Buffer.from(raw).toString("base64") };
  if (raw && typeof raw === "object" && (raw as { constructor?: { name?: string } }).constructor?.name === "Decimal") return { [T_DEC]: String(raw) };
  return value;
}

function reviver(_key: string, value: unknown): unknown {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const o = value as Record<string, unknown>;
    if (typeof o[T_DATE] === "string") return new Date(o[T_DATE] as string);
    if (typeof o[T_BIG] === "string") return BigInt(o[T_BIG] as string);
    if (typeof o[T_DEC] === "string") return o[T_DEC]; // restored as a string: Prisma accepts it for a Decimal column
    if (typeof o[T_BYTES] === "string") return Buffer.from(o[T_BYTES] as string, "base64");
  }
  return value;
}

const deriveKey = (passphrase: string, salt: Buffer) => scryptSync(passphrase, salt, 32);

export function encryptBackup(plain: Buffer, passphrase: string): Buffer {
  if (!passphrase) throw new Error("No backup passphrase");
  const salt = randomBytes(SALT);
  const iv = randomBytes(IV);
  const header = Buffer.concat([Buffer.from(BACKUP_MAGIC), salt, iv]);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(passphrase, salt), iv);
  cipher.setAAD(header); // the header is authenticated too
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([header, cipher.getAuthTag(), body]);
}

export function decryptBackup(file: Buffer, passphrase: string): Buffer {
  const headerLen = BACKUP_MAGIC.length + SALT + IV;
  if (file.length < headerLen + TAG || file.subarray(0, BACKUP_MAGIC.length).toString() !== BACKUP_MAGIC) throw new Error("This is not an OptiBill backup file");
  const header = file.subarray(0, headerLen);
  const salt = header.subarray(BACKUP_MAGIC.length, BACKUP_MAGIC.length + SALT);
  const iv = header.subarray(BACKUP_MAGIC.length + SALT);
  const decipher = createDecipheriv("aes-256-gcm", deriveKey(passphrase, salt), iv);
  decipher.setAAD(header);
  decipher.setAuthTag(file.subarray(headerLen, headerLen + TAG));
  try {
    return Buffer.concat([decipher.update(file.subarray(headerLen + TAG)), decipher.final()]);
  } catch {
    throw new Error("Wrong passphrase, or the backup file is damaged");
  }
}

/** tables -> the encrypted file */
export function packBackup(tables: BackupTables, passphrase: string, now: Date = new Date()): { file: Buffer; meta: BackupMeta } {
  const counts = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
  const meta: BackupMeta = { format: "optibill-backup", version: 1, createdAt: now.toISOString(), counts };
  const json = Buffer.from(JSON.stringify({ meta, tables }, replacer));
  return { file: encryptBackup(gzipSync(json, { level: 6 }), passphrase), meta };
}

/** the encrypted file -> tables (checks the row counts against the ones written at backup time) */
export function unpackBackup(file: Buffer, passphrase: string): BackupData {
  const data = JSON.parse(gunzipSync(decryptBackup(file, passphrase)).toString("utf8"), reviver) as BackupData;
  if (data?.meta?.format !== "optibill-backup" || data.meta.version !== 1 || !data.tables) throw new Error("Unsupported backup version");
  for (const [name, n] of Object.entries(data.meta.counts)) {
    if ((data.tables[name]?.length ?? 0) !== n) throw new Error(`Backup is incomplete: table ${name} has ${data.tables[name]?.length ?? 0} rows, expected ${n}`);
  }
  return data;
}
