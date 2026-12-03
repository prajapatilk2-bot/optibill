import { HttpError } from "@/lib/http";

/**
 * Bulk delete: runs the section's own single-row DELETE handler for every id, so each row gets exactly the same checks and the same
 * (soft) delete as the single-row button: permission, stock put back, prescriptions with the customer… One row failing does not stop the rest.
 */
export async function bulkDelete(
  req: Request,
  ids: (string | number)[],
  handler: (req: Request, ctx: { params: { id: string } }) => Promise<Response>,
  query = ""
): Promise<{ deleted: number; failed: { id: string; reason: string }[] }> {
  if (ids.length === 0) throw new HttpError(400, "Choose at least one item");
  if (ids.length > 200) throw new HttpError(400, "Too many items at once (200 at most)");
  const url = new URL(req.url);
  url.search = query;
  let deleted = 0;
  const failed: { id: string; reason: string }[] = [];
  for (const id of [...new Set(ids.map(String))]) {
    const res = await handler(new Request(url, { method: "DELETE", headers: req.headers }), { params: { id } });
    if (res.ok) deleted++;
    else failed.push({ id, reason: ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `HTTP ${res.status}` });
  }
  return { deleted, failed };
}
