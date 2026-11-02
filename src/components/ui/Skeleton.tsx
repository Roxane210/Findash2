import React from 'react';

export const SkeletonBlock: React.FC<{ className?: string }> = ({ className = 'h-4 w-24' }) => (
  <div className={`animate-pulse rounded bg-zinc-800/70 ${className}`} />
);

export const DashboardPageSkeleton: React.FC<{ rows?: number }> = ({ rows = 6 }) => {
  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2.5">
          <SkeletonBlock className="h-7 w-64" />
          <SkeletonBlock className="h-4 w-96 max-w-full" />
        </div>
        <SkeletonBlock className="h-9 w-36 rounded-lg" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-3"
          >
            <SkeletonBlock className="h-3.5 w-28" />
            <SkeletonBlock className="h-7 w-36" />
            <SkeletonBlock className="h-3 w-20" />
          </div>
        ))}
      </div>

      <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-800/80 flex items-center justify-between">
          <SkeletonBlock className="h-5 w-48" />
          <SkeletonBlock className="h-8 w-52 rounded-lg" />
        </div>
        <div className="divide-y divide-zinc-800/60">
          {Array.from({ length: rows }).map((_, idx) => (
            <div key={idx} className="px-6 py-3.5 flex items-center justify-between gap-4">
              <div className="space-y-1.5 flex-1">
                <SkeletonBlock className="h-4 w-44" />
                <SkeletonBlock className="h-3 w-28" />
              </div>
              <SkeletonBlock className="h-4 w-20" />
              <SkeletonBlock className="h-4 w-24" />
              <SkeletonBlock className="h-4 w-16" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
