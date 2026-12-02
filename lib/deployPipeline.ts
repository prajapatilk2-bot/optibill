import { createHmac, randomBytes } from "crypto";
import { prisma } from "@/lib/db";
import { logClient } from "@/lib/clients";
import { sendEmail } from "@/lib/email";
import { welcomeEmail } from "@/lib/emailTemplates";
import { createPrismaDatabase, deletePrismaDatabase, type PrismaDbResult } from "@/lib/prismaDbClient";
import { checkVercelDeployment, createVercelProject, deleteVercelProject, type VercelDeployState, type VercelProjectResult } from "@/lib/vercelClient";

// The steps that turn a client row into its own live deployment (a Prisma Postgres database + a Vercel project):
//   NOT_DEPLOYED -> CREATING_DB -> CREATING_PROJECT -> DEPLOYING -> LIVE        (any step can end in FAILED)
// Serverless functions can't wait for a build, so startDeployment() only creates the resources and starts the build;
// syncDeployment() (called whenever the page polls the status) is what notices the build is READY or FAILED.

export interface DeployServices {
  createDb: (slug: string) => Promise<PrismaDbResult>;
  deleteDb: (projectId: string) => Promise<void>;
  createProject: (name: string, env: Record<string, string>) => Promise<VercelProjectResult>;
  checkDeployment: (deploymentId: string) => Promise<{ state: VercelDeployState; url?: string; detail?: string }>;
  deleteProject: (projectId: string) => Promise<void>;
}
export const realServices: DeployServices = {
  createDb: createPrismaDatabase,
  deleteDb: deletePrismaDatabase,
  createProject: createVercelProject,
  checkDeployment: checkVercelDeployment,
  deleteProject: deleteVercelProject,
};

export const IN_PROGRESS = ["CREATING_DB", "CREATING_PROJECT", "DEPLOYING"] as const;
const SETUP_TIMEOUT_MS = 5 * 60_000; // creating the database + project should take seconds
const BUILD_TIMEOUT_MS = 20 * 60_000;

/** lower-case, letters / digits / dashes, plus the tail of the client id so two shops with the same name never clash */
export function projectSlug(shopName: string, id: string): string {
  const base = shopName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "shop";
  return `${base}-${id.slice(-5).toLowerCase()}`;
}

const secret = (bytes = 32) => randomBytes(bytes).toString("base64url");

/**
 * The owner's temporary password: 12 characters derived from a keyed hash of the client's id (key = this deployment's JWT_SECRET).
 * It is never stored anywhere, yet the same value goes into the client's environment (ADMIN_PASSWORD), into the vendor's one-time
 * dialog and into the welcome email when the deployment goes live. The owner must replace it at the first login.
 */
export function ownerTempPassword(clientId: string): string {
  const key = process.env.JWT_SECRET;
  if (!key) throw new Error("JWT_SECRET is not set");
  return createHmac("sha256", key).update(`owner-temp-password:${clientId}`).digest("base64url").slice(0, 12);
}

/** Settings the vendor's own deployment already has and each client deployment should share (email, vendor contact …). */
const COPIED = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "VENDOR_WHATSAPP", "VENDOR_BUSINESS_NAME", "NEXT_PUBLIC_VENDOR_EMAIL", "NEXT_PUBLIC_VENDOR_WHATSAPP", "NEXT_PUBLIC_VENDOR_STATE", "NEXT_PUBLIC_APP_TIMEZONE", "WHATSAPP_SERVER_URL", "RESEND_API_KEY", "EMAIL_FROM"];

export function buildEnv(
  client: { licenseKey: string; ownerEmail: string; shopName: string },
  db: PrismaDbResult,
  projectName: string,
  masterUrl: string,
  adminPassword: string,
  source: NodeJS.ProcessEnv = process.env
): Record<string, string> {
  const env: Record<string, string> = {
    DATABASE_URL: db.connectionString,
    DIRECT_URL: db.directUrl,
    LICENSE_KEY: client.licenseKey,
    LICENSE_SERVER_URL: masterUrl,
    NEXT_PUBLIC_APP_URL: `https://${projectName}.vercel.app`,
    // Each deployment signs its own logins and cron calls with its own secrets (never the vendor's)
    JWT_SECRET: secret(48),
    CRON_SECRET: secret(32),
    // The first login, created by the seed during the build
    ADMIN_USERNAME: "admin",
    ADMIN_PASSWORD: adminPassword,
    ADMIN_MUST_CHANGE_PASSWORD: "1", // the seed marks this first login as temporary: the owner must choose a new password
    ADMIN_EMAIL: client.ownerEmail,
    SHOP_NAME: client.shopName, // the shop's name in WhatsApp messages, bills and the tracking page until the owner edits it in Settings
  };
  // Prisma gave no postgres:// address: DIRECT_URL is the Accelerate URL (set above) and the build creates the tables with
  // `prisma db push` instead of `prisma migrate deploy` (scripts/db-sync.mjs reads this)
  if (!db.hasDirect) env.PRISMA_DB_SYNC = "push";
  for (const k of COPIED) if (source[k]?.trim()) env[k] = source[k]!.trim();
  // WhatsApp: every shop uses the same server and key, which only ever live in environment variables
  const waKey = (source.WHATSAPP_API_KEY || source.MASTER_API_KEY)?.trim();
  if (waKey) env.WHATSAPP_API_KEY = waKey;
  return env;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

/** Delete whatever was created (best effort) and mark the run failed. */
async function fail(clientId: string, reason: string, s: DeployServices) {
  const c = await prisma.client.findUnique({ where: { id: clientId }, select: { dbProjectId: true, vercelProjectId: true } });
  const leftovers: string[] = [];
  if (c?.vercelProjectId) await s.deleteProject(c.vercelProjectId).catch((e) => leftovers.push(`Vercel project ${c.vercelProjectId} not deleted: ${msg(e)}`));
  if (c?.dbProjectId) await s.deleteDb(c.dbProjectId).catch((e) => leftovers.push(`Prisma database ${c.dbProjectId} not deleted: ${msg(e)}`));
  await prisma.client.update({
    where: { id: clientId },
    data: { deploymentStatus: "FAILED", dbProjectId: null, vercelProjectId: null, vercelDeploymentId: null, deploymentError: [reason, ...leftovers].join(" | ").slice(0, 900) },
  });
  await logClient(clientId, "UPDATED", `Deployment failed: ${reason}`.slice(0, 300)).catch(() => {});
}

/**
 * Claims the client for a deployment run: only one run at a time, and only from NOT_DEPLOYED / FAILED.
 * Returns false when it is already running or live.
 */
export async function claimDeployment(clientId: string): Promise<boolean> {
  const r = await prisma.client.updateMany({
    where: { id: clientId, deploymentStatus: { in: ["NOT_DEPLOYED", "FAILED"] } },
    data: { deploymentStatus: "CREATING_DB", deploymentStartedAt: new Date(), deploymentError: null },
  });
  return r.count === 1;
}

/** Steps 1-3 (after claimDeployment): database, Vercel project, first build started. Never throws. */
export async function startDeployment(clientId: string, masterUrl: string, adminPassword: string, s: DeployServices = realServices) {
  try {
    const client = await prisma.client.findUnique({ where: { id: clientId } });
    if (!client) throw new Error("Client not found");
    const slug = projectSlug(client.shopName, client.id);
    const projectName = `optibill-${slug}`;

    const db = await s.createDb(slug);
    await prisma.client.update({ where: { id: clientId }, data: { dbProjectId: db.projectId, deploymentStatus: "CREATING_PROJECT" } });
    if (!db.hasDirect) await logClient(clientId, "UPDATED", "Prisma returned no direct postgres:// address: using the Accelerate URL for both and `prisma db push` for the tables").catch(() => {});

    const project = await s.createProject(projectName, buildEnv(client, db, projectName, masterUrl, adminPassword));
    await prisma.client.update({
      where: { id: clientId },
      data: { vercelProjectId: project.projectId, vercelDeploymentId: project.deploymentId, deploymentStatus: "DEPLOYING", deploymentStartedAt: new Date() },
    });
    await logClient(clientId, "UPDATED", `Deployment started (${projectName})`).catch(() => {});
  } catch (e) {
    console.error("[deploy] failed:", e);
    await fail(clientId, msg(e), s).catch((err) => console.error("[deploy] could not record the failure:", err)); // e.g. the client was deleted meanwhile
  }
}

/** The welcome email to the shop owner: app address, login and temporary password. Sent once, when the deployment goes live. */
export async function sendWelcomeEmail(clientId: string, appUrl: string): Promise<void> {
  const c = await prisma.client.findUnique({ where: { id: clientId }, select: { shopName: true, ownerName: true, ownerEmail: true } });
  if (!c?.ownerEmail || !appUrl) return;
  const mail = welcomeEmail({ shopName: c.shopName, ownerName: c.ownerName, appUrl, email: c.ownerEmail, username: "admin", temporaryPassword: ownerTempPassword(clientId) });
  const r = await sendEmail({ to: c.ownerEmail, subject: `Welcome to OptiBill: ${c.shopName} is ready`, ...mail });
  await logClient(clientId, "UPDATED", r.ok ? `Welcome email ${r.via === "log" ? "not sent (no email service set up)" : "sent"} to ${c.ownerEmail}` : `Welcome email could not be sent: ${r.error}`.slice(0, 250)).catch(() => {});
}

/** What the status poll runs: notices a finished build, a failed one, or a run that stalled. Returns the client's state. */
export async function syncDeployment(clientId: string, s: DeployServices = realServices) {
  const c = await prisma.client.findUnique({ where: { id: clientId } });
  if (!c) return null;
  const age = c.deploymentStartedAt ? Date.now() - c.deploymentStartedAt.getTime() : 0;

  if ((c.deploymentStatus === "CREATING_DB" || c.deploymentStatus === "CREATING_PROJECT") && age > SETUP_TIMEOUT_MS) {
    await fail(clientId, "The setup stopped part-way (the server was interrupted). Try again.", s);
  } else if (c.deploymentStatus === "DEPLOYING") {
    if (age > BUILD_TIMEOUT_MS) await fail(clientId, "The Vercel build did not finish within 20 minutes.", s);
    else if (c.vercelDeploymentId) {
      try {
        const r = await s.checkDeployment(c.vercelDeploymentId);
        if (r.state === "READY") {
          // only the first poll to see READY wins
          const won = await prisma.client.updateMany({
            where: { id: clientId, deploymentStatus: "DEPLOYING" },
            data: { deploymentStatus: "LIVE", deployedAt: new Date(), deploymentError: null, ...(r.url ? { deploymentUrl: r.url } : {}) },
          });
          if (won.count === 1) {
            await logClient(clientId, "UPDATED", `Deployment live${r.url ? `: ${r.url}` : ""}`).catch(() => {});
            await sendWelcomeEmail(clientId, r.url ?? c.deploymentUrl).catch((e) => console.warn("[deploy] welcome email failed:", msg(e)));
          }
        } else if (r.state === "FAILED") await fail(clientId, r.detail ?? "The Vercel build failed.", s);
      } catch (e) {
        console.warn("[deploy] status check failed (will retry):", msg(e)); // a blip is not a failed deployment
      }
    }
  }
  return prisma.client.findUnique({ where: { id: clientId }, select: { deploymentStatus: true, deploymentUrl: true, deployedAt: true, deploymentError: true } });
}

/** Delete the client's Vercel project and database. Returns what could not be deleted ([] = all gone). */
export async function teardownDeployment(clientId: string, s: DeployServices = realServices): Promise<string[]> {
  const c = await prisma.client.findUnique({ where: { id: clientId } });
  if (!c) return ["Client not found"];
  const problems: string[] = [];
  const data: Record<string, null | string> = {};
  if (c.vercelProjectId) {
    try {
      await s.deleteProject(c.vercelProjectId);
      data.vercelProjectId = null;
    } catch (e) {
      problems.push(`Vercel project: ${msg(e)}`);
    }
  }
  if (c.dbProjectId) {
    try {
      await s.deleteDb(c.dbProjectId);
      data.dbProjectId = null;
    } catch (e) {
      problems.push(`Database: ${msg(e)}`);
    }
  }
  if (problems.length === 0) {
    await prisma.client.update({ where: { id: clientId }, data: { deploymentStatus: "NOT_DEPLOYED", dbProjectId: null, vercelProjectId: null, vercelDeploymentId: null, deployedAt: null, deploymentError: null } });
    await logClient(clientId, "UPDATED", "Deployment torn down (database and Vercel project deleted)").catch(() => {});
  } else {
    await prisma.client.update({ where: { id: clientId }, data: { ...data, deploymentError: `Teardown incomplete: ${problems.join(" | ")}`.slice(0, 900) } }); // ids that are gone are cleared; the rest can be retried
  }
  return problems;
}
