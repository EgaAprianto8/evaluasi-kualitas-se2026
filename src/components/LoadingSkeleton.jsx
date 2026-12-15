"use client";

/** Reusable neutral loading skeletons shown on cards and panels while connecting to the database. */

export function SkeletonBar({ className = "h-3 w-24" }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-md bg-slate-200/80 ${className}`} />;
}

export function StatCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <SkeletonBar className="h-3.5 w-24" />
        <SkeletonBar className="h-3.5 w-3.5 rounded-full" />
      </div>
      <SkeletonBar className="mt-3 h-7 w-32" />
      <SkeletonBar className="mt-2.5 h-3 w-40 max-w-full" />
    </div>
  );
}

export function StatusRowsSkeleton({ rows = 2 }) {
  return (
    <div
      aria-hidden="true"
      className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white"
    >
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <SkeletonBar className="h-3.5 w-3.5 rounded-full" />
            <SkeletonBar className="h-3.5 w-56 max-w-full" />
          </div>
          <SkeletonBar className="h-3.5 w-24" />
        </div>
      ))}
    </div>
  );
}

export function SourceFileCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-3"
    >
      <div className="min-w-0 flex-1 space-y-2">
        <SkeletonBar className="h-3.5 w-36" />
        <SkeletonBar className="h-3 w-48 max-w-full" />
        <SkeletonBar className="h-3 w-32" />
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <SkeletonBar className="h-7 w-14 rounded-lg" />
        <SkeletonBar className="h-7 w-16 rounded-lg" />
      </div>
    </div>
  );
}

export function ActionCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5"
    >
      <div className="space-y-2">
        <SkeletonBar className="h-4 w-40" />
        <SkeletonBar className="h-3 w-52 max-w-full" />
      </div>
      <div className="space-y-2">
        <SkeletonBar className="h-9 w-full rounded-xl" />
        <SkeletonBar className="h-8 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function PanelSkeleton({ rows = 4, showProgressBar = false }) {
  return (
    <div
      aria-hidden="true"
      className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <SkeletonBar className="h-4 w-4 rounded-full" />
          <SkeletonBar className="h-4 w-36" />
        </div>
        <SkeletonBar className="h-3.5 w-20" />
      </div>

      {showProgressBar && (
        <div className="space-y-2 rounded-xl bg-slate-50 p-3">
          <div className="flex items-center justify-between gap-2">
            <SkeletonBar className="h-3 w-24" />
            <SkeletonBar className="h-3 w-28" />
          </div>
          <SkeletonBar className="h-2 w-full rounded-full" />
        </div>
      )}

      <div className="divide-y divide-slate-100">
        {Array.from({ length: rows }).map((_, idx) => (
          <div key={idx} className="flex items-center justify-between gap-3 py-2.5">
            <SkeletonBar className="h-3.5 w-48 max-w-[65%]" />
            <SkeletonBar className="h-3 w-20 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function TableRowsSkeleton({ cols = 5, rows = 5 }) {
  return Array.from({ length: rows }).map((_, rIdx) => (
    <tr key={`sk-${rIdx}`} aria-hidden="true">
      {Array.from({ length: cols }).map((__, cIdx) => (
        <td key={cIdx} className="px-4 py-3.5">
          <SkeletonBar className={`h-3.5 ${cIdx === 0 ? "w-36" : cIdx === cols - 1 ? "ml-auto w-16" : "w-24"}`} />
        </td>
      ))}
    </tr>
  ));
}
