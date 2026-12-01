/**
 * Optimistic list updates: remove rows from the screen at once, call the server in the background, and put exactly
 * those rows back (in their old places) if the server says no.
 */
export function withoutIds<T extends { id: number }>(list: T[], ids: number[]): T[] {
  const gone = new Set(ids);
  return list.filter((x) => !gone.has(x.id));
}

/** `current` plus the rows of `original` whose ids are in `ids` and are missing from it, ordered as in `original`. */
export function restoreIds<T extends { id: number }>(current: T[], original: T[], ids: number[]): T[] {
  const want = new Set(ids);
  const have = new Set(current.map((x) => x.id));
  const back = original.filter((x) => want.has(x.id) && !have.has(x.id));
  if (back.length === 0) return current;
  const order = new Map(original.map((x, i) => [x.id, i]));
  return [...current, ...back].sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
}
