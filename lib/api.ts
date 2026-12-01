import { beginAction } from "@/lib/pending";

/**
 * Small client-side fetch wrapper: throws Error(message) for non-2xx responses.
 * A request that changes data also puts the clicked button into its loading state (see lib/pending.ts).
 */
export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const end = beginAction(rest.method);
  try {
    return await request<T>(url, json, rest);
  } finally {
    end();
  }
}

async function request<T>(url: string, json: unknown, rest: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...rest,
    headers: json !== undefined ? { "Content-Type": "application/json", ...rest.headers } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 401 && typeof window !== "undefined" && !url.startsWith("/api/auth/")) {
    window.location.href = "/login";
  }
  if (res.status === 402 && typeof window !== "undefined") {
    window.location.href = "/subscription-expired"; // subscription ended while the page was open
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error || "Request failed";
    throw new Error(msg);
  }
  return data as T;
}

export const qs = (params: Record<string, string | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
};
