// Prisma Postgres (Management API): one database per client deployment.
// NOTE: the response parsing below is deliberately tolerant. The shape of the create-project reply could not be checked
// against Prisma's docs when this was written, so it looks for the project id and for the two connection strings
// (prisma+postgres://… for the app, postgres://… for migrations) wherever they are in the reply.

const PRISMA_API = (process.env.PRISMA_API_URL || "https://api.prisma.io/v1").replace(/\/+$/, "");
const REGION = process.env.PRISMA_DB_REGION || "ap-southeast-1";

export interface PrismaDbResult {
  projectId: string;
  /** What the running app uses (DATABASE_URL): prisma+postgres://… when Prisma returns one, else the direct URL. */
  connectionString: string;
  /** postgres://… used by `prisma migrate deploy` and the seed (DIRECT_URL). */
  directUrl: string;
}

function token(): string {
  const t = process.env.PRISMA_SERVICE_TOKEN;
  if (!t) throw new Error("PRISMA_SERVICE_TOKEN not set");
  return t;
}

/** Every string value in a JSON reply (depth-first), to find the connection strings wherever they sit. */
function strings(v: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 6) return out;
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out, depth + 1));
  else if (v && typeof v === "object") Object.values(v as Record<string, unknown>).forEach((x) => strings(x, out, depth + 1));
  return out;
}

/** The Prisma reply -> project id + connection strings. Throws a clear error when something needed is missing. */
export function parseCreateReply(data: unknown): PrismaDbResult {
  const d = data as { id?: unknown; data?: { id?: unknown } } | null;
  const projectId = String(d?.id ?? d?.data?.id ?? "");
  if (!projectId) throw new Error("Prisma DB creation: the reply has no project id");
  const all = strings(data);
  const accelerate = all.find((s) => s.startsWith("prisma+postgres://"));
  const direct = all.find((s) => /^postgres(ql)?:\/\//.test(s));
  if (!direct) throw new Error("Prisma DB creation: the reply has no direct postgres:// connection string, so migrations can't run");
  return { projectId, connectionString: accelerate ?? direct, directUrl: direct };
}

export async function createPrismaDatabase(clientSlug: string): Promise<PrismaDbResult> {
  const res = await fetch(`${PRISMA_API}/projects`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name: `optibill-${clientSlug}`, region: REGION }),
  });
  if (!res.ok) throw new Error(`Prisma DB creation failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return parseCreateReply(await res.json());
}

export async function deletePrismaDatabase(projectId: string): Promise<void> {
  const res = await fetch(`${PRISMA_API}/projects/${encodeURIComponent(projectId)}`, { method: "DELETE", headers: { Authorization: `Bearer ${token()}` } });
  if (!res.ok && res.status !== 404) throw new Error(`Prisma DB deletion failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
}
