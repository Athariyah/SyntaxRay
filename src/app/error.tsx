"use client";

import { useEffect } from "react";
import Link from "next/link";

/** Экран непредвиденной ошибки рендера с повтором без перезагрузки. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto max-w-2xl px-6 py-24 text-center">
      <h1 className="font-display text-3xl font-semibold tracking-[-0.035em] text-ink">Страница не загрузилась</h1>
      <p className="mx-auto mt-4 max-w-md leading-relaxed text-graphite">
        Произошла ошибка при отрисовке. Попробуйте ещё раз — если не поможет, вернитесь на главную.
        {error.digest ? ` Код ошибки: ${error.digest}.` : ""}
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button type="button" onClick={reset} className="btn btn-md btn-ink">
          Повторить
        </button>
        <Link href="/" className="btn btn-md btn-ghost">
          На главную
        </Link>
      </div>
    </div>
  );
}
