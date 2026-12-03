import { NextResponse } from "next/server";

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string, public headers?: Record<string, string>) {
    super(message);
  }
}

export const ok = <T>(data: T, status = 200) => NextResponse.json(data, { status });

/**
 * A read-only list the browser may keep for a moment: it can show the cached copy while it re-checks in the background
 * (up to 30 s). Private (never a shared cache) and keyed by the login cookie, so another user's login never sees it.
 */
export const okCached = <T>(data: T) =>
  NextResponse.json(data, { headers: { "Cache-Control": "private, s-maxage=0, stale-while-revalidate=30", Vary: "Cookie" } });

/** Wrap a route handler so thrown HttpErrors / unexpected errors become JSON responses. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message, ...(e.code ? { code: e.code } : {}) }, { status: e.status, ...(e.headers ? { headers: e.headers } : {}) });
      console.error(e);
      return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
    }
  };
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    if (body && typeof body === "object") return body as Record<string, unknown>;
  } catch {}
  throw new HttpError(400, "Invalid request body");
}

export function parseId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "Invalid id");
  return id;
}

/** Trimmed string or null if empty / not a string. */
export function str(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
}

export function requiredStr(v: unknown, label: string): string {
  const s = str(v);
  if (!s) throw new HttpError(400, `${label} is required`);
  return s;
}

export function isDateStr(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
