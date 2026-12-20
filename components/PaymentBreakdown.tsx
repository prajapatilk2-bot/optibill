import { formatMoney } from "@/lib/format";

export interface ModeStat {
  mode: string;
  total: number;
  count: number;
}

const COLORS: Record<string, string> = {
  Cash: "bg-green-500",
  UPI: "bg-purple-500",
  Card: "bg-blue-500",
  Other: "bg-gray-400",
};

/** Stacked horizontal bar + per-mode legend. */
export default function PaymentBreakdown({ stats }: { stats: ModeStat[] }) {
  const sum = stats.reduce((s, m) => s + Math.max(0, m.total), 0); // a mode can be below zero when more was paid back than came in today
  return (
    <div>
      <div className="flex h-4 overflow-hidden rounded-full bg-gray-100" role="img" aria-label="Payment mode breakdown">
        {sum > 0 &&
          stats
            .filter((m) => m.total > 0)
            .map((m) => (
              <div key={m.mode} className={COLORS[m.mode]} style={{ width: `${(m.total / sum) * 100}%` }} title={`${m.mode}: ${formatMoney(m.total)}`} />
            ))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map((m) => (
          <li key={m.mode} className="rounded-lg border border-gray-200 px-3 py-2">
            <div className="flex items-center gap-2 text-xs font-medium text-gray-600">
              <span className={`h-2.5 w-2.5 rounded-full ${COLORS[m.mode]}`} />
              {m.mode}
            </div>
            <p className="mt-0.5 font-semibold">{formatMoney(m.total)}</p>
            <p className="text-xs text-gray-500">{m.count} bill{m.count === 1 ? "" : "s"}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
