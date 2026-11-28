/** Скелетон дашборда — страница отзывается сразу, пока идёт запрос к БД. */
export default function DashboardLoading() {
  return (
    <div className="mx-auto max-w-[1240px] px-5 pt-10 sm:px-8 sm:pt-14" aria-busy="true" aria-label="Загрузка дашборда">
      <div className="skeleton h-12 w-64" />
      <div className="skeleton mt-4 h-5 w-96 max-w-full" />
      <div className="mt-10 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="skeleton h-32" />
        ))}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="skeleton h-64" />
        ))}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_380px]">
        <div className="skeleton h-96" />
        <div className="skeleton h-64" />
      </div>
    </div>
  );
}
