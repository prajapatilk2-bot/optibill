import type { ClientStatus } from "@/lib/subscriptionDates";

// Client records as the admin screens receive them (see clientView in lib/clients.ts).
export interface ClientRow {
  id: string;
  shopName: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  deploymentUrl: string;
  licenseKey: string;
  plan: string;
  subscriptionStart: string;
  subscriptionEnd: string;
  endDate: string; // last valid day, YYYY-MM-DD
  daysLeft: number;
  status: string;
  effectiveStatus: ClientStatus;
  notes: string | null;
  settingsPrefill?: Record<string, string> | null;
  createdAt: string;
  deploymentStatus?: DeploymentStatus;
  deployedAt?: string | null;
  deploymentError?: string | null;
}

export type DeploymentStatus = "NOT_DEPLOYED" | "CREATING_DB" | "CREATING_PROJECT" | "DEPLOYING" | "LIVE" | "FAILED";
export const DEPLOY_IN_PROGRESS: DeploymentStatus[] = ["CREATING_DB", "CREATING_PROJECT", "DEPLOYING"];
/** Text under the badge while a deployment runs */
export const DEPLOY_STEP_LABEL: Partial<Record<DeploymentStatus, string>> = {
  CREATING_DB: "Creating database…",
  CREATING_PROJECT: "Creating project…",
  DEPLOYING: "Building…",
};

export interface ClientLogRow {
  id: number;
  action: string;
  detail: string | null;
  createdAt: string;
}

/** Badge text + colours: green ACTIVE, yellow TRIAL, orange when ending within 7 days, red EXPIRED / SUSPENDED. */
export function statusBadge(c: Pick<ClientRow, "effectiveStatus" | "daysLeft">): { label: string; className: string } {
  const s = c.effectiveStatus;
  if (s === "SUSPENDED") return { label: "SUSPENDED", className: "bg-red-100 text-red-800" };
  if (s === "EXPIRED") return { label: "EXPIRED", className: "bg-red-100 text-red-800" };
  if (c.daysLeft <= 7) return { label: `${c.daysLeft} DAY${c.daysLeft === 1 ? "" : "S"} LEFT`, className: "bg-orange-100 text-orange-800" };
  if (s === "TRIAL") return { label: "TRIAL", className: "bg-yellow-100 text-yellow-800" };
  return { label: "ACTIVE", className: "bg-green-100 text-green-800" };
}
