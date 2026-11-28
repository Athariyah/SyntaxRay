"use client";

import { motion } from "framer-motion";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion";

export interface AnalyticsData {
  /** 10 корзин баллов: 0–9, 10–19, …, 90–100 */
  histogram: number[];
  severity: { critical: number; major: number; minor: number; info: number };
  categories: Array<{ key: string; label: string; count: number }>;
  /** Средний балл по дням */
  trend: Array<{ day: string; avg: number; n: number }>;
}

const SEV = [
  { key: "critical", label: "Критические", color: "var(--color-crit)" },
  { key: "major", label: "Серьёзные", color: "var(--color-major)" },
  { key: "minor", label: "Незначительные", color: "var(--color-minor)" },
  { key: "info", label: "Инфо", color: "var(--color-info)" },
] as const;

const card = "rounded-[1.25rem] border border-silver-deep/70 bg-white/55 p-6";

export function Analytics({ data }: { data: AnalyticsData }) {
  const reduce = usePrefersReducedMotion();
  const totalSev = SEV.reduce((s, m) => s + data.severity[m.key], 0);
  const maxBucket = Math.max(1, ...data.histogram);
  const maxCat = Math.max(1, ...data.categories.map((c) => c.count));
  const grow = (i: number) => ({
    initial: reduce ? false : ({ scaleY: 0 } as const),
    animate: { scaleY: 1 },
    transition: { duration: 0.6, delay: i * 0.04, ease: [0.16, 1, 0.3, 1] as const },
  });

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <section className={card} aria-labelledby="an-hist">
        <h2 id="an-hist" className="font-display text-base font-semibold text-ink">
          Распределение баллов
        </h2>
        <p className="mt-1 text-sm text-graphite">Сколько работ попало в каждый диапазон</p>
        <div className="mt-6 flex h-32 items-end gap-1.5" role="img" aria-label={`Гистограмма: ${data.histogram.join(", ")}`}>
          {data.histogram.map((n, i) => (
            <div key={i} className="group relative flex h-full flex-1 items-end" title={`${i * 10}–${i === 9 ? 100 : i * 10 + 9}: ${n}`}>
              <motion.div
                {...grow(i)}
                style={{ height: `${Math.max(3, (n / maxBucket) * 100)}%`, transformOrigin: "bottom" }}
                className={n > 0 ? "w-full rounded-t-md bg-brand" : "w-full rounded-t-md bg-silver"}
              />
              {n > 0 && (
                <span className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 rounded bg-ink px-1.5 py-0.5 text-[10px] tabular-nums text-white opacity-0 transition-opacity group-hover:opacity-100">
                  {n}
                </span>
              )}
            </div>
          ))}
        </div>
        <div className="mt-2 flex justify-between text-xs tabular-nums text-ash">
          <span>0</span>
          <span>50</span>
          <span>100</span>
        </div>
      </section>

      <section className={card} aria-labelledby="an-sev">
        <h2 id="an-sev" className="font-display text-base font-semibold text-ink">
          Структура замечаний
        </h2>
        <p className="mt-1 text-sm text-graphite">{totalSev === 0 ? "Замечаний пока нет" : `Всего ${totalSev}`}</p>
        <div className="mt-6 flex h-3 w-full overflow-hidden rounded-full bg-silver" aria-hidden="true">
          {totalSev > 0 &&
            SEV.map((m, i) =>
              data.severity[m.key] > 0 ? (
                <motion.div
                  key={m.key}
                  initial={reduce ? false : { width: 0 }}
                  animate={{ width: `${(data.severity[m.key] / totalSev) * 100}%` }}
                  transition={{ duration: 0.8, delay: i * 0.08, ease: [0.16, 1, 0.3, 1] }}
                  style={{ background: m.color }}
                />
              ) : null,
            )}
        </div>
        <ul className="mt-5 space-y-2.5">
          {SEV.map((m) => (
            <li key={m.key} className="flex items-center gap-2.5 text-sm">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: m.color }} aria-hidden="true" />
              <span className="text-graphite">{m.label}</span>
              <span className="ml-auto font-medium tabular-nums text-ink">{data.severity[m.key]}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className={card} aria-labelledby="an-cat">
        <h2 id="an-cat" className="font-display text-base font-semibold text-ink">
          Частые проблемы
        </h2>
        <p className="mt-1 text-sm text-graphite">Что разобрать на следующем занятии</p>
        <ul className="mt-5 space-y-3">
          {data.categories.length === 0 && <li className="text-sm text-ash">Данных пока мало.</li>}
          {data.categories.slice(0, 5).map((c, i) => (
            <li key={c.key}>
              <div className="flex items-center justify-between text-sm">
                <span className="text-ink">{c.label}</span>
                <span className="tabular-nums text-graphite">{c.count}</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-silver">
                <motion.div
                  className="h-full rounded-full bg-ink"
                  initial={reduce ? false : { width: 0 }}
                  animate={{ width: `${(c.count / maxCat) * 100}%` }}
                  transition={{ duration: 0.8, delay: i * 0.06, ease: [0.16, 1, 0.3, 1] }}
                />
              </div>
            </li>
          ))}
        </ul>
        {data.trend.length > 1 && <Trend trend={data.trend} />}
      </section>
    </div>
  );
}

function Trend({ trend }: { trend: AnalyticsData["trend"] }) {
  const reduce = usePrefersReducedMotion();
  const W = 280;
  const H = 64;
  const PAD = 6;
  const x = (i: number) => PAD + (i / Math.max(1, trend.length - 1)) * (W - PAD * 2);
  const y = (v: number) => H - PAD - (Math.max(0, Math.min(100, v)) / 100) * (H - PAD * 2);
  const points = trend.map((t, i) => `${x(i)},${y(t.avg)}`).join(" ");
  const first = trend[0];
  const last = trend[trend.length - 1];
  const delta = last.avg - first.avg;

  return (
    <div className="mt-6 border-t border-silver-deep/60 pt-4">
      <div className="flex items-center justify-between text-sm">
        <span className="text-graphite">Средний балл по дням</span>
        <span className={delta >= 0 ? "font-medium text-ok" : "font-medium text-crit"}>
          {delta >= 0 ? "+" : "−"}
          {Math.abs(delta)}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img" aria-label={`Тренд среднего балла с ${first.day} по ${last.day}`}>
        <motion.polyline
          points={points}
          fill="none"
          stroke="var(--color-steel)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={reduce ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1.1, ease: [0.65, 0, 0.35, 1] }}
        />
        {trend.map((t, i) => (
          <circle key={t.day} cx={x(i)} cy={y(t.avg)} r="3" fill="var(--color-mist)" stroke="var(--color-steel)" strokeWidth="2">
            <title>{`${t.day}: ${t.avg} (работ: ${t.n})`}</title>
          </circle>
        ))}
      </svg>
      <div className="flex justify-between text-xs tabular-nums text-ash">
        <span>{first.day}</span>
        <span>{last.day}</span>
      </div>
    </div>
  );
}
