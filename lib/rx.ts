// Optical prescription rules and helpers (pure: used by the screens and the API).

export const LENS_TYPES = ["Single Vision", "Bifocal", "Progressive", "Contact Lens", "No Power", "Sunglasses"] as const;
export const LENS_COATINGS = ["None", "AR Coating", "Blue Cut", "Photochromic", "Anti-Scratch", "UV Protection"] as const;

export type RxField = "sph" | "cyl" | "axis" | "add" | "pdFar" | "pdNear";

interface Rule {
  label: string;
  min: number;
  max: number;
  step: number; // 0 = any whole number
  signed: boolean; // shown with a + for positive values
  integer?: boolean;
}

export const RX_RULES: Record<RxField, Rule> = {
  sph: { label: "SPH", min: -20, max: 20, step: 0.25, signed: true },
  cyl: { label: "CYL", min: -10, max: 10, step: 0.25, signed: true },
  axis: { label: "AXIS", min: 1, max: 180, step: 1, signed: false, integer: true },
  add: { label: "ADD", min: 0, max: 4, step: 0.25, signed: true },
  pdFar: { label: "Far PD", min: 50, max: 80, step: 0.5, signed: false },
  pdNear: { label: "Near PD", min: 45, max: 75, step: 0.5, signed: false },
};

/** -2 -> "-2.00", 1.5 -> "+1.50", 0 -> "0.00" (power values); PD / axis are plain numbers */
export function formatValue(field: RxField, n: number): string {
  const r = RX_RULES[field];
  if (field === "axis") return String(Math.round(n));
  if (field === "pdFar" || field === "pdNear") return String(n);
  return `${r.signed && n > 0 ? "+" : ""}${n.toFixed(2)}`;
}

/**
 * Checks one typed value. Returns { value: "" } for empty, { value: "+1.25" } (normalised) or { error }.
 * "PL" / "Plano" mean 0.00.
 */
export function checkValue(field: RxField, raw: string | null | undefined): { value: string } | { error: string } {
  const text = (raw ?? "").trim();
  if (text === "") return { value: "" };
  const r = RX_RULES[field];
  if ((field === "sph" || field === "cyl") && /^(pl|plano)$/i.test(text)) return { value: "0.00" };
  if (!/^[+-]?\d+(\.\d+)?$/.test(text)) return { error: `${r.label}: enter a number` };
  const n = Number(text);
  if (n < r.min || n > r.max) return { error: `${r.label} must be between ${formatBound(field, r.min)} and ${formatBound(field, r.max)}` };
  if (r.integer && !Number.isInteger(n)) return { error: `${r.label} must be a whole number` };
  if (r.step > 0 && !r.integer && Math.abs(n / r.step - Math.round(n / r.step)) > 1e-9) return { error: `${r.label} must be in steps of ${r.step}` };
  return { value: formatValue(field, n) };
}
const formatBound = (field: RxField, n: number) => (RX_RULES[field].signed && n > 0 ? `+${n}` : String(n));

/** Number for comparisons (null for empty / non-numeric legacy text such as "PL") */
export function num(v: string | null | undefined): number | null {
  if (v === null || v === undefined || v.trim() === "") return null;
  if (/^(pl|plano)$/i.test(v.trim())) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** The fields compared between two prescriptions */
export interface RxPower {
  odSph?: string | null; odCyl?: string | null; odAxis?: string | null; odAdd?: string | null;
  osSph?: string | null; osCyl?: string | null; osAxis?: string | null; osAdd?: string | null;
  pdFar?: string | null;
}

export interface RxChange {
  eye: "OD" | "OS" | "PD";
  field: string; // SPH, CYL, AXIS, ADD, Far PD
  from: string | null;
  to: string | null;
  delta: number | null; // to - from, when both are numbers
}

/** Every power value that differs between the previous and the latest prescription */
export function comparePowers(prev: RxPower, latest: RxPower): RxChange[] {
  const out: RxChange[] = [];
  const rows: [RxChange["eye"], string, string | null | undefined, string | null | undefined][] = [
    ["OD", "SPH", prev.odSph, latest.odSph], ["OD", "CYL", prev.odCyl, latest.odCyl], ["OD", "AXIS", prev.odAxis, latest.odAxis], ["OD", "ADD", prev.odAdd, latest.odAdd],
    ["OS", "SPH", prev.osSph, latest.osSph], ["OS", "CYL", prev.osCyl, latest.osCyl], ["OS", "AXIS", prev.osAxis, latest.osAxis], ["OS", "ADD", prev.osAdd, latest.osAdd],
    ["PD", "Far PD", prev.pdFar, latest.pdFar],
  ];
  for (const [eye, field, a, b] of rows) {
    const from = a?.trim() || null;
    const to = b?.trim() || null;
    if (from === to) continue;
    const x = num(from), y = num(to);
    if (x !== null && y !== null && x === y) continue; // "-2" and "-2.00" are the same power
    out.push({ eye, field, from, to, delta: x !== null && y !== null ? Math.round((y - x) * 100) / 100 : null });
  }
  return out;
}

/** "OD SPH changed from -2.00 to -2.50 (-0.50)" */
export function describeChange(c: RxChange): string {
  const d = c.delta === null ? "" : ` (${c.delta > 0 ? "+" : ""}${c.delta.toFixed(c.field === "AXIS" || c.eye === "PD" ? 0 : 2)}${c.field === "AXIS" ? "°" : c.eye === "PD" ? " mm" : ""})`;
  const who = c.eye === "PD" ? "" : `${c.eye} `;
  if (c.from === null) return `${who}${c.field} added: ${c.to}`;
  if (c.to === null) return `${who}${c.field} removed (was ${c.from})`;
  return `${who}${c.field} changed from ${c.from} to ${c.to}${d}`;
}

/** One eye as one line: "SPH -2.00  CYL -0.50  AXIS 90  ADD +1.50" */
export function eyeLine(sph?: string | null, cyl?: string | null, axis?: string | null, add?: string | null): string {
  const parts = [`SPH ${sph || "—"}`, `CYL ${cyl || "—"}`, `AXIS ${axis || "—"}`, `ADD ${add || "—"}`];
  return parts.join("  ");
}
