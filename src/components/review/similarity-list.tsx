import Link from "next/link";
import { similarityVerdict, type SimilarPair } from "@/lib/similarity";

/** Пары работ с подозрительно похожим кодом — для ручной проверки. */
export function SimilarityList({ pairs, title = "Возможные заимствования" }: { pairs: SimilarPair[]; title?: string }) {
  return (
    <div className="rounded-[1.25rem] border border-silver-deep/70 bg-white/55 p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold text-ink">{title}</h2>
          <p className="mt-1 text-sm text-graphite">Сравниваем структуру кода, переименование переменных не спасает.</p>
        </div>
        <span className="shrink-0 rounded-full bg-pearl px-2.5 py-1 text-xs tabular-nums text-graphite">
          {pairs.length} {pairs.length === 1 ? "пара" : pairs.length >= 2 && pairs.length <= 4 ? "пары" : "пар"}
        </span>
      </div>

      {pairs.length === 0 ? (
        <p className="mt-5 rounded-xl bg-ok/10 px-4 py-3 text-sm text-ok">
          Похожих пар не нашлось: работы выглядят самостоятельными.
        </p>
      ) : (
        <ul className="mt-5 divide-y divide-silver-deep/50">
          {pairs.map((p) => {
            const pct = Math.round(p.score * 100);
            return (
              <li key={`${p.aId}-${p.bId}`} className="py-4 first:pt-0 last:pb-0">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 text-sm">
                    <Link href={`/review/${p.aId}`} className="font-medium text-ink underline-offset-4 hover:underline">
                      {p.aTitle}
                    </Link>
                    <span className="mx-2 text-ash" aria-label="и">
                      ⇄
                    </span>
                    <Link href={`/review/${p.bId}`} className="font-medium text-ink underline-offset-4 hover:underline">
                      {p.bTitle}
                    </Link>
                  </p>
                  <span className="shrink-0 font-display text-lg font-semibold tabular-nums text-major">{pct}%</span>
                </div>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-silver" aria-hidden="true">
                  <div className="h-full rounded-full bg-major" style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1.5 text-xs text-graphite">
                  {p.aAuthor} и {p.bAuthor}: {similarityVerdict(p.score).toLowerCase()}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
