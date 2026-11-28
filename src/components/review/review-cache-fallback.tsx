"use client";

import { useEffect, useState } from "react";
import { ReviewView } from "@/components/review/review-view";
import { ReviewMissing } from "@/components/review/review-missing";
import { ReviewSkeleton } from "@/components/review/review-skeleton";
import { readReview } from "@/lib/review-cache";
import type { ReviewContentData } from "@/lib/review-types";

/**
 * Фолбэк страницы ревью, когда серверная БД заявку не вернула
 * (PGlite без DATABASE_URL эфемерна и не делится между инстансами).
 * Если ревью только что создано в этой вкладке — показываем его
 * из sessionStorage, иначе экран «работа не найдена».
 */
export function ReviewCacheFallback({ publicId }: { publicId: string }) {
  const [data, setData] = useState<ReviewContentData | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    // sessionStorage есть только в браузере: читаем после гидрации.
    const timer = setTimeout(() => {
      setData(readReview(publicId));
      setChecked(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [publicId]);

  if (!checked) return <ReviewSkeleton />;
  if (!data) return <ReviewMissing />;

  return (
    <>
      <div className="mx-auto max-w-[1600px] px-4 pt-6 sm:px-6">
        <p className="rounded-2xl border border-major/30 bg-major/[0.08] px-5 py-3 text-sm leading-relaxed text-ink">
          Ревью показано из памяти этой вкладки: на сервере не настроена постоянная база (DATABASE_URL). После закрытия
          вкладки отчёт пропадёт — скачайте его в блоке «Поделиться и выгрузить».
        </p>
      </div>
      <ReviewView data={data} similarPairs={[]} />
    </>
  );
}
