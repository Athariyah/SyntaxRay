import Link from "next/link";

/** Экран «работа не найдена» — общий для 404 и фолбэка без кэша. */
export function ReviewMissing() {
  return (
    <div className="mx-auto max-w-2xl px-6 py-24 text-center">
      <p className="font-display text-[clamp(4rem,12vw,7rem)] font-bold leading-none tracking-[-0.06em] text-chrome" aria-hidden="true">
        404
      </p>
      <h1 className="mt-6 font-display text-3xl font-semibold tracking-[-0.035em] text-ink">Работа не найдена</h1>
      <p className="mx-auto mt-4 max-w-md leading-relaxed text-graphite">
        Возможно, ревью удалили или временное хранилище сбросилось после перезапуска сервера. Отправьте код ещё раз —
        это займёт меньше минуты.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/new" className="btn btn-md btn-ink">
          Проверить код
        </Link>
        <Link href="/dashboard" className="btn btn-md btn-ghost">
          К списку работ
        </Link>
      </div>
    </div>
  );
}
