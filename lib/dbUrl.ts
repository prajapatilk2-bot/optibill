// Makes sure the running app talks to Neon through its POOLED endpoint.
//
// Neon's direct endpoint (ep-xxx.region.aws.neon.tech) opens a brand-new database connection for every cold serverless
// instance, which is slow and can run out of connections. The pooled endpoint (ep-xxx-pooler.region.aws.neon.tech, behind
// PgBouncer) reuses connections. Prisma then also needs `pgbouncer=true`, and a small `connection_limit` suits serverless.
// Only Neon hosts are changed (a local database or any other host is left alone). Migrations use DIRECT_URL, never this.

export interface TunedUrl {
  url: string;
  /** what was changed, for the startup log (empty = nothing) */
  changes: string[];
}

export function tunedDatabaseUrl(raw: string | undefined, connectionLimit = Number(process.env.DB_CONNECTION_LIMIT) || 5): TunedUrl | null {
  if (!raw) return null;
  if (raw.startsWith("prisma+postgres://") || raw.startsWith("prisma://")) return { url: raw, changes: [] }; // Prisma Postgres: not Neon
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { url: raw, changes: [] }; // not parseable: leave it for Prisma to report
  }
  const changes: string[] = [];
  const [first, ...rest] = u.hostname.split(".");
  if (!/\.neon\.tech$/i.test(u.hostname) || !/^ep-/i.test(first)) return { url: raw, changes: [] };

  if (!/-pooler$/i.test(first)) {
    u.hostname = [`${first}-pooler`, ...rest].join(".");
    changes.push("direct endpoint -> pooled endpoint (-pooler)");
  }
  if (!u.searchParams.has("pgbouncer")) {
    u.searchParams.set("pgbouncer", "true");
    changes.push("pgbouncer=true");
  }
  if (!u.searchParams.has("connection_limit")) {
    u.searchParams.set("connection_limit", String(connectionLimit));
    changes.push(`connection_limit=${connectionLimit}`);
  }
  return { url: changes.length ? u.toString() : raw, changes };
}
