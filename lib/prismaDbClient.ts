// Prisma Postgres (Management API): one database per client deployment.
//
// What the app needs from Prisma for each new database:
//   - the runtime address (DATABASE_URL): usually prisma+postgres://accelerate.prisma-data.net/?api_key=…
//   - a DIRECT postgres:// address (DIRECT_URL) so `prisma migrate deploy` and the seed can talk to the database.
// The shape of the create reply could not be checked against Prisma's docs, so everything here is tolerant: it logs the whole
// reply (secrets masked) and looks for the addresses wherever they are, under any field name, including as separate
// host / user / password parts (which it assembles into a postgres:// URL) or as a jdbc:postgresql:// string.

const PRISMA_API = (process.env.PRISMA_API_URL || "https://api.prisma.io/v1").replace(/\/+$/, "");
const REGION = process.env.PRISMA_DB_REGION || "ap-southeast-1";

export interface PrismaDbResult {
  projectId: string;
  /** What the running app uses (DATABASE_URL): prisma+postgres://… when Prisma returns one, else the direct URL. */
  connectionString: string;
  /** What `prisma migrate deploy` and the seed use (DIRECT_URL): a postgres:// URL, or the Accelerate URL when Prisma gave no direct one. */
  directUrl: string;
  /** false = Prisma returned no postgres:// address: DIRECT_URL is the Accelerate URL and the build uses `prisma db push` */
  hasDirect: boolean;
}

function token(): string {
  const t = process.env.PRISMA_SERVICE_TOKEN;
  if (!t) throw new Error("PRISMA_SERVICE_TOKEN not set");
  return t;
}

// ------------------------------------------------------------------------------------------------ safe logging
const SECRET_KEY = /pass|secret|token|credential|auth|api_?key$/i;

/** postgres://user:SECRET@host/db?api_key=SECRET -> postgres://user:***@host/db?api_key=*** */
export function maskUrl(s: string): string {
  return s.replace(/(:\/\/[^:/@\s]+:)[^@\s]+@/g, "$1***@").replace(/([?&](?:api_key|apikey|password|pass|token|secret)=)[^&\s]+/gi, "$1***");
}

/** The reply with every secret hidden but the structure, field names, hosts and URL schemes kept: safe to log and to show. */
export function redact(v: unknown, key = "", depth = 0): unknown {
  if (depth > 8) return "…";
  if (typeof v === "string") {
    if (/^(prisma\+postgres|postgres(ql)?|jdbc:postgresql):/.test(v)) return maskUrl(v);
    return SECRET_KEY.test(key) ? `***(${v.length} chars)` : v.length > 120 ? `${v.slice(0, 40)}…(${v.length} chars)` : v;
  }
  if (Array.isArray(v)) return v.map((x) => redact(x, key, depth + 1));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, redact(x, k, depth + 1)]));
  return v;
}

// ------------------------------------------------------------------------------------------------ extraction
/** Every string value in a JSON reply (depth-first). */
function strings(v: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 8) return out;
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out, depth + 1));
  else if (v && typeof v === "object") Object.values(v as Record<string, unknown>).forEach((x) => strings(x, out, depth + 1));
  return out;
}

/** Every object in the reply that has a host and credentials, e.g. { host, user, pass } -> a postgres:// URL. */
function fromParts(v: unknown, depth = 0): string | null {
  if (depth > 8 || !v || typeof v !== "object") return null;
  if (!Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    const host = typeof o.host === "string" ? o.host : typeof o.hostname === "string" ? o.hostname : "";
    const user = [o.user, o.username].find((x) => typeof x === "string") as string | undefined;
    const pass = [o.pass, o.password].find((x) => typeof x === "string") as string | undefined;
    if (host && user && pass) {
      const port = o.port != null ? `:${o.port}` : host.includes(":") ? "" : ":5432";
      const db = typeof o.database === "string" && o.database ? o.database : typeof o.dbname === "string" && o.dbname ? o.dbname : "postgres";
      return `postgres://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host}${port}/${db}?sslmode=require`;
    }
  }
  for (const x of Object.values(v as object)) {
    const r = fromParts(x, depth + 1);
    if (r) return r;
  }
  return null;
}

/** jdbc:postgresql://host:5432/db?user=u&password=p -> postgres://u:p@host:5432/db */
function fromJdbc(s: string): string | null {
  const m = s.match(/^jdbc:postgresql:\/\/([^/?]+)(?:\/([^?]*))?(?:\?(.*))?$/i);
  if (!m) return null;
  const q = new URLSearchParams(m[3] ?? "");
  const user = q.get("user"), pass = q.get("password");
  if (!user || !pass) return `postgres://${m[1]}/${m[2] ?? "postgres"}`;
  q.delete("user");
  q.delete("password");
  const rest = q.toString();
  return `postgres://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${m[1]}/${m[2] || "postgres"}${rest ? `?${rest}` : "?sslmode=require"}`;
}

/** The two addresses (and the project id) in whatever shape the reply has. */
export function extractConnections(data: unknown): { accelerate: string | null; direct: string | null } {
  const all = strings(data);
  const accelerate = all.find((s) => s.startsWith("prisma+postgres://")) ?? null;
  const direct = all.find((s) => /^postgres(ql)?:\/\//.test(s)) ?? all.map(fromJdbc).find((x) => !!x) ?? fromParts(data);
  return { accelerate, direct: direct ?? null };
}

const projectIdOf = (data: unknown): string => {
  const d = data as { id?: unknown; data?: { id?: unknown }; project?: { id?: unknown } } | null;
  return String(d?.id ?? d?.data?.id ?? d?.project?.id ?? "");
};
const databaseIdOf = (data: unknown): string => {
  const d = data as { database?: { id?: unknown }; data?: { database?: { id?: unknown } } } | null;
  return String(d?.data?.database?.id ?? d?.database?.id ?? "");
};

/** The create reply (plus anything fetched afterwards) -> ids and addresses. Throws, with the masked reply, if there is no address at all. */
export function parseCreateReply(data: unknown): PrismaDbResult {
  const projectId = projectIdOf(data);
  const shape = JSON.stringify(redact(data)).slice(0, 1500);
  if (!projectId) throw new Error(`Prisma DB creation: the reply has no project id. Reply (secrets hidden): ${shape}`);
  const { accelerate, direct } = extractConnections(data);
  if (!accelerate && !direct) throw new Error(`Prisma DB creation: the reply has no connection string at all. Reply (secrets hidden): ${shape}`);
  // Only an Accelerate URL: it is used for both DATABASE_URL and DIRECT_URL, and the build creates the tables with `prisma db push`
  return { projectId, connectionString: accelerate ?? (direct as string), directUrl: direct ?? (accelerate as string), hasDirect: !!direct };
}

// ------------------------------------------------------------------------------------------------ API calls
async function get(path: string): Promise<unknown | null> {
  try {
    const res = await fetch(`${PRISMA_API}${path}`, { headers: { Authorization: `Bearer ${token()}` }, signal: AbortSignal.timeout(10_000) });
    console.log(`[prisma-db] GET ${path} -> ${res.status}`);
    if (!res.ok) return null;
    const j = await res.json();
    console.log(`[prisma-db] GET ${path} reply (secrets masked):`, JSON.stringify(redact(j)));
    return j;
  } catch (e) {
    console.log(`[prisma-db] GET ${path} failed:`, e instanceof Error ? e.message : e);
    return null;
  }
}

export async function createPrismaDatabase(clientSlug: string): Promise<PrismaDbResult> {
  const res = await fetch(`${PRISMA_API}/projects`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name: `optibill-${clientSlug}`, region: REGION }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) throw new Error(`Prisma DB creation failed: ${res.status} ${maskUrl((await res.text()).slice(0, 300))}`);
  const created = await res.json();

  // The whole reply, every field, with only the secrets hidden: this is how to see what Prisma really returns
  console.log(`[prisma-db] create project -> ${res.status}; reply (secrets masked):`, JSON.stringify(redact(created), null, 1));

  let merged: unknown = created;
  const found = extractConnections(created);
  if (!found.direct) {
    // Not in the create reply: look at the project / database (and its connections) for it
    const projectId = projectIdOf(created);
    const databaseId = databaseIdOf(created);
    const extra: unknown[] = [];
    if (databaseId) extra.push(await get(`/databases/${encodeURIComponent(databaseId)}/connections`));
    if (projectId) extra.push(await get(`/projects/${encodeURIComponent(projectId)}`));
    merged = { created, extra: extra.filter(Boolean), id: projectId };
  }
  const result = parseCreateReply(merged);
  console.log(`[prisma-db] project ${result.projectId}: direct postgres:// address ${result.hasDirect ? "found" : "NOT found (using db push over the Accelerate URL)"}`);
  return result;
}

export async function deletePrismaDatabase(projectId: string): Promise<void> {
  const res = await fetch(`${PRISMA_API}/projects/${encodeURIComponent(projectId)}`, { method: "DELETE", headers: { Authorization: `Bearer ${token()}` }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok && res.status !== 404) throw new Error(`Prisma DB deletion failed: ${res.status} ${maskUrl((await res.text()).slice(0, 300))}`);
}
