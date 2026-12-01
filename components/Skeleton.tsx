// Grey placeholder shapes shown the moment a page opens (and while its data loads), shaped like the real content.
// Plain markup, no hooks: usable from loading.tsx (server) and from client pages.

export const Sk = ({ className = "" }: { className?: string }) => <div className={`animate-pulse rounded bg-gray-200 ${className}`} aria-hidden />;

export function PageHeaderSkeleton({ title, button = true }: { title?: string; button?: boolean }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-2">
      {title ? <h1 className="text-2xl font-bold text-gray-900">{title}</h1> : <Sk className="h-8 w-48" />}
      {button && <Sk className="h-11 w-32 rounded-lg" />}
    </div>
  );
}

export const SearchSkeleton = () => <Sk className="mb-4 h-12 w-full rounded-xl" />;

/** A table on wide screens, cards on phones: `cols` grey cells per row. */
export function RowsSkeleton({ rows = 8, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <>
      <ul className="space-y-2 md:hidden" role="status" aria-label="Loading">
        {Array.from({ length: Math.min(rows, 6) }).map((_, i) => (
          <li key={i} className="card space-y-2 p-4">
            <Sk className="h-4 w-2/3" />
            <Sk className="h-3 w-1/2" />
            <Sk className="h-3 w-1/3" />
          </li>
        ))}
      </ul>
      <div className="card hidden overflow-hidden md:block" role="status" aria-label="Loading">
        <div className="flex gap-4 border-b border-gray-200 bg-gray-50 px-4 py-3">
          {Array.from({ length: cols }).map((_, i) => (
            <Sk key={i} className="h-3 flex-1" />
          ))}
        </div>
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="flex items-center gap-4 border-b border-gray-100 px-4 py-4 last:border-0">
            {Array.from({ length: cols }).map((_, c) => (
              <Sk key={c} className={`h-4 flex-1 ${c === 0 ? "max-w-[10rem]" : ""}`} />
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

export function StatCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="card space-y-3 p-4">
          <Sk className="h-3 w-24" />
          <Sk className="h-7 w-32" />
        </div>
      ))}
    </div>
  );
}

/** Header + (optional) search box + rows: the shape of Customers, Prescriptions, Suppliers … */
export function ListPageSkeleton({ title, search = true, cols = 5, rows = 8, button = true }: { title?: string; search?: boolean; cols?: number; rows?: number; button?: boolean }) {
  return (
    <>
      <PageHeaderSkeleton title={title} button={button} />
      {search && <SearchSkeleton />}
      <RowsSkeleton rows={rows} cols={cols} />
    </>
  );
}

export function DashboardSkeleton() {
  return (
    <>
      <PageHeaderSkeleton title="Dashboard" />
      <StatCardsSkeleton count={4} />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card space-y-3 p-4">
          <Sk className="h-4 w-40" />
          {Array.from({ length: 5 }).map((_, i) => (
            <Sk key={i} className="h-5 w-full" />
          ))}
        </div>
        <div className="card space-y-3 p-4">
          <Sk className="h-4 w-32" />
          {Array.from({ length: 5 }).map((_, i) => (
            <Sk key={i} className="h-5 w-full" />
          ))}
        </div>
      </div>
    </>
  );
}

export function BillingSkeleton() {
  return (
    <>
      <PageHeaderSkeleton title="Billing" />
      <div className="mb-4 grid grid-cols-2 gap-3">
        {[0, 1].map((i) => (
          <div key={i} className="card space-y-3 p-4">
            <Sk className="h-3 w-28" />
            <Sk className="h-7 w-24" />
          </div>
        ))}
      </div>
      <SearchSkeleton />
      <RowsSkeleton rows={8} cols={6} />
    </>
  );
}

export function StockSkeleton() {
  return (
    <>
      <PageHeaderSkeleton title="Stock Management" button={false} />
      <StatCardsSkeleton count={3} />
      <RowsSkeleton rows={7} cols={6} />
    </>
  );
}

/** A form / detail page: a header and a few blocks of lines. */
export function DetailSkeleton() {
  return (
    <>
      <PageHeaderSkeleton />
      <div className="space-y-3" role="status" aria-label="Loading">
        {[0, 1, 2].map((i) => (
          <div key={i} className="card space-y-3 p-4">
            <Sk className="h-4 w-40" />
            <Sk className="h-10 w-full" />
            <Sk className="h-10 w-2/3" />
          </div>
        ))}
      </div>
    </>
  );
}
