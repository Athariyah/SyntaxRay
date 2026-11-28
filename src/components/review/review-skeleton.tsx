/** Скелетон страницы ревью: навигация ощущается мгновенной. */
export function ReviewSkeleton() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 pt-8 sm:px-6" aria-busy="true" aria-label="Загрузка ревью">
      <div className="rounded-[1.5rem] border border-silver-deep/70 bg-white/60 p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-8">
          <div className="min-w-0 flex-1 space-y-3">
            <div className="skeleton h-4 w-24" />
            <div className="skeleton h-9 w-2/3 max-w-lg" />
            <div className="skeleton h-4 w-80 max-w-full" />
          </div>
          <div className="skeleton h-[148px] w-[148px] !rounded-full" />
        </div>
        <div className="mt-8 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="skeleton h-16" />
          ))}
        </div>
      </div>
      <div className="mt-5 grid gap-4 xl:grid-cols-[220px_minmax(0,1fr)_400px]">
        <div className="space-y-2 rounded-[1.25rem] border border-silver-deep/70 bg-white/55 p-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="skeleton h-8" />
          ))}
        </div>
        <div className="film space-y-2.5 p-6">
          {Array.from({ length: 18 }).map((_, i) => (
            <div key={i} className="skeleton h-3" style={{ width: `${40 + ((i * 17) % 50)}%` }} />
          ))}
        </div>
        <div className="space-y-3 rounded-[1.25rem] border border-silver-deep/70 bg-white/55 p-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="skeleton h-16" />
          ))}
        </div>
      </div>
    </div>
  );
}
