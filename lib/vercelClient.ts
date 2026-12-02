import { Vercel } from "@vercel/sdk";

// Vercel projects for client deployments, through the official SDK. (VERCEL_TEAM_ID is optional: unset = personal account.)
const client = () => {
  const bearerToken = process.env.VERCEL_API_TOKEN;
  if (!bearerToken) throw new Error("VERCEL_API_TOKEN not set");
  return new Vercel({ bearerToken, timeoutMs: 15_000, ...(process.env.VERCEL_API_URL ? { serverURL: process.env.VERCEL_API_URL } : {}) }); // VERCEL_API_URL: for tests only
};
const team = () => (process.env.VERCEL_TEAM_ID ? { teamId: process.env.VERCEL_TEAM_ID } : {});

export interface VercelProjectResult {
  projectId: string;
  deploymentId: string;
  /** The project's own address (<name>.vercel.app) */
  url: string;
}

const secretKeys = /(URL|SECRET|PASSWORD|KEY|TOKEN|PASS)$/;

/**
 * Creates the Vercel project from the GitHub repo (with the client's environment variables) and starts its first
 * production deployment. It does NOT wait for the build: see checkVercelDeployment(), called while the page polls.
 * Build and install commands come from the repo's vercel.json (prisma migrate deploy + seed).
 */
export async function createVercelProject(projectName: string, envVars: Record<string, string>): Promise<VercelProjectResult> {
  const owner = process.env.GITHUB_REPO_OWNER;
  const repo = process.env.GITHUB_REPO_NAME;
  if (!owner || !repo) throw new Error("GITHUB_REPO_OWNER or GITHUB_REPO_NAME not set");
  const vercel = client();

  const project = await vercel.projects.createProject({
    ...team(),
    requestBody: {
      name: projectName,
      framework: "nextjs",
      gitRepository: { type: "github", repo: `${owner}/${repo}` },
      environmentVariables: Object.entries(envVars).map(([key, value]) => ({
        key,
        value,
        type: secretKeys.test(key) && !key.startsWith("NEXT_PUBLIC_") ? ("encrypted" as const) : ("plain" as const),
        target: ["production", "preview"] as ("production" | "preview")[],
      })),
    },
  });

  // Creating a project from a repo does not build it by itself: start the first production deployment from the main branch.
  const deployment = await vercel.deployments.createDeployment({
    ...team(),
    requestBody: {
      name: projectName,
      project: project.id,
      target: "production",
      gitSource: { type: "github", org: owner, repo, ref: process.env.GITHUB_REPO_BRANCH || "main" },
    },
  });
  return { projectId: project.id, deploymentId: deployment.id, url: `https://${projectName}.vercel.app` };
}

export type VercelDeployState = "BUILDING" | "READY" | "FAILED";

/** One look at the deployment: still building, ready (with its address) or failed. */
export async function checkVercelDeployment(deploymentId: string): Promise<{ state: VercelDeployState; url?: string; detail?: string }> {
  const d = await client().deployments.getDeployment({ idOrUrl: deploymentId, ...team() });
  const rs = String(d.readyState);
  if (rs === "READY") {
    // prefer the project's own address (<name>.vercel.app) over the one-off deployment address
    const x = d as unknown as { url?: string; alias?: string[] };
    const host = x.alias?.find((a) => a.endsWith(".vercel.app")) ?? x.url;
    return { state: "READY", url: host ? `https://${host}` : undefined };
  }
  if (rs === "ERROR" || rs === "CANCELED") return { state: "FAILED", detail: `Vercel deployment ${rs}` };
  return { state: "BUILDING" };
}

export async function deleteVercelProject(projectId: string): Promise<void> {
  try {
    await client().projects.deleteProject({ idOrName: projectId, ...team() });
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    if (!/404|not.?found/i.test(m)) throw e;
  }
}
