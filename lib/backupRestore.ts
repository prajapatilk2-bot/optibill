// The ordering rules for putting a backup back (pure: used by scripts/restore-backup.ts and tested without a database).

export interface RestoreField {
  name: string;
  type: string;
  isId?: boolean;
  relationFromFields?: readonly string[];
}
export interface RestoreModel {
  name: string;
  fields: readonly RestoreField[];
}

/** The foreign-key columns of a model: [column, the model it points at]. */
export const foreignKeys = (m: RestoreModel): { column: string; target: string }[] =>
  m.fields.flatMap((f) => (f.relationFromFields?.length ? f.relationFromFields.map((c) => ({ column: c, target: f.type })) : []));

/**
 * Tables in an order where every table comes after the tables it points at (parents before children).
 * Self-references (a bill that points at another bill) are handled row by row, see `rowPasses`.
 * Returns the order plus any tables caught in a cycle (inserted last; the restore reports them).
 */
export function restoreOrder(models: readonly RestoreModel[]): { order: string[]; cyclic: string[] } {
  const names = new Set(models.map((m) => m.name));
  const deps = new Map(models.map((m) => [m.name, new Set(foreignKeys(m).map((k) => k.target).filter((t) => t !== m.name && names.has(t)))]));
  const order: string[] = [];
  const done = new Set<string>();
  let progress = true;
  while (progress && order.length < models.length) {
    progress = false;
    for (const m of models) {
      if (done.has(m.name)) continue;
      if ([...deps.get(m.name)!].every((d) => done.has(d))) {
        order.push(m.name);
        done.add(m.name);
        progress = true;
      }
    }
  }
  const cyclic = models.filter((m) => !done.has(m.name)).map((m) => m.name);
  return { order: [...order, ...cyclic], cyclic };
}

/**
 * Splits the rows of ONE table into insert rounds so that a row that points at another row of the same table comes after it.
 * `selfColumns` = the self-referencing foreign-key columns; `idColumn` = the primary key. Throws if some rows can never be placed.
 */
export function rowPasses<T extends Record<string, unknown>>(rows: T[], idColumn: string, selfColumns: string[]): T[][] {
  if (selfColumns.length === 0) return rows.length ? [rows] : [];
  const allIds = new Set(rows.map((r) => r[idColumn]));
  const placed = new Set<unknown>();
  let pending = rows;
  const passes: T[][] = [];
  while (pending.length) {
    const ready = pending.filter((r) => selfColumns.every((c) => r[c] == null || placed.has(r[c]) || !allIds.has(r[c])));
    if (ready.length === 0) throw new Error(`Rows of one table point at each other in a loop (e.g. id ${String(pending[0][idColumn])})`);
    passes.push(ready);
    ready.forEach((r) => placed.add(r[idColumn]));
    const readySet = new Set(ready);
    pending = pending.filter((r) => !readySet.has(r));
  }
  return passes;
}
