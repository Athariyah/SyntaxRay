"use client";

import { motion } from "framer-motion";
import { ROADMAP } from "@/lib/site-content";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion";
import { cn } from "@/lib/cn";

const N = ROADMAP.length;
/** Вертикальная позиция узла (0 — верх, 100 — низ): линия поднимается вправо. */
const nodeY = (i: number) => 86 - (i / (N - 1)) * 72;

export function Roadmap() {
  const reduce = usePrefersReducedMotion();
  const points = ROADMAP.map((_, i) => `${((i + 0.5) / N) * 100},${nodeY(i)}`).join(" ");

  return (
    <>
      {/* Десктоп: восходящая линия и семь колонок */}
      <div className="hidden lg:block">
        <div key={reduce ? "static" : "motion"} className="relative h-40">
          {/* Линия «прорисовывается» слева направо через clip-path:
              pathLength несовместим с non-scaling-stroke в растянутом SVG. */}
          <motion.svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full"
            aria-hidden="true"
            initial={reduce ? false : { clipPath: "inset(0 100% 0 0)" }}
            whileInView={{ clipPath: "inset(0 0% 0 0)" }}
            viewport={{ once: true, margin: "-100px" }}
            transition={{ duration: 1.6, ease: [0.65, 0, 0.35, 1] }}
          >
            <polyline
              points={points}
              fill="none"
              stroke="var(--color-ink)"
              strokeWidth="2.5"
              vectorEffect="non-scaling-stroke"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </motion.svg>
          {ROADMAP.map((step, i) => (
            <motion.span
              key={step.title}
              initial={reduce ? false : { scale: 0, opacity: 0 }}
              whileInView={{ scale: 1, opacity: 1 }}
              viewport={{ once: true, margin: "-100px" }}
              transition={{ delay: 0.2 + (i / N) * 1.4, type: "spring", stiffness: 420, damping: 22 }}
              className={cn(
                "absolute grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full font-display text-sm font-semibold",
                step.state === "done" && "bg-ink text-white",
                step.state === "now" && "animate-pulse-dot bg-brand text-white",
                step.state === "next" && "border-2 border-ink bg-pearl text-ink",
              )}
              style={{ left: `${((i + 0.5) / N) * 100}%`, top: `${nodeY(i)}%` }}
              aria-hidden="true"
            >
              {i + 1}
            </motion.span>
          ))}
        </div>
        <ol className="mt-6 grid grid-cols-7 gap-3">
          {ROADMAP.map((step, i) => (
            <li key={step.title}>
              <StepCard step={step} index={i} />
            </li>
          ))}
        </ol>
      </div>

      {/* Мобильные и планшет: вертикальная шкала */}
      <ol className="relative space-y-4 border-l-2 border-ink/80 pl-6 lg:hidden">
        {ROADMAP.map((step, i) => (
          <li key={step.title} className="relative">
            <span
              className={cn(
                "absolute -left-[37px] top-3 grid h-6 w-6 place-items-center rounded-full font-display text-[11px] font-semibold",
                step.state === "done" && "bg-ink text-white",
                step.state === "now" && "animate-pulse-dot bg-brand text-white",
                step.state === "next" && "border-2 border-ink bg-pearl text-ink",
              )}
              aria-hidden="true"
            >
              {i + 1}
            </span>
            <StepCard step={step} index={i} />
          </li>
        ))}
      </ol>
    </>
  );
}

function StepCard({ step, index }: { step: (typeof ROADMAP)[number]; index: number }) {
  return (
    <div
      className={cn(
        "h-full rounded-2xl border p-4",
        step.state === "now" ? "border-steel/50 bg-white shadow-[0_12px_30px_-18px_rgba(79,104,174,0.7)]" : "border-silver-deep/70 bg-white/55",
      )}
    >
      <span className="sr-only">Этап {index + 1}. </span>
      <div className="flex flex-col items-start gap-2">
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[11px] font-medium",
            step.state === "now" ? "bg-brand text-white" : step.state === "done" ? "bg-ink text-white" : "border border-silver-deep text-graphite",
          )}
        >
          {step.trl}
        </span>
        <span className="text-xs text-graphite">{step.date}</span>
      </div>
      <p className="mt-3 font-display text-sm font-semibold leading-snug text-ink">{step.title}</p>
      <p className="mt-1.5 text-xs leading-relaxed text-graphite">{step.text}</p>
    </div>
  );
}
