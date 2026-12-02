import { beginAction } from "@/lib/pending";

/**
 * Small client-side fetch wrapper: throws Error(message) for non-2xx responses.
 * A request that changes data also puts the clicked button into its loading state (see lib/pending.ts).
 */
// The read-only lists may be cached by the browser for a few seconds (Cache-Control: stale-while-revalidate=30). So that a
// change made here never comes back looking un-done, reads skip that cache for a little longer than the window after any change.
const HTTP_CACHE_WINDOW_MS = 35_000;
let lastChange = 0;

export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const method = (rest.method ?? "GET").toUpperCase();
  const isRead = method === "GET" || method === "HEAD";
  if (isRead && !rest.cache && Date.now() - lastChange < HTTP_CACHE_WINDOW_MS) rest.cache = "no-store";
  const end = beginAction(rest.method);
  try {
    const result = await request<T>(url, json, rest);
    if (!isRead) lastChange = Date.now();
    return result;
  } catch (e) {
    if (!isRead) lastChange = Date.now(); // it may have half-worked: don't trust cached lists
    throw e;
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
  // A new account must choose its own password before anything else
  if (res.status === 403 && (data as { code?: string } | null)?.code === "PASSWORD_CHANGE_REQUIRED" && typeof window !== "undefined") {
    window.location.href = "/change-password";
  }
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
