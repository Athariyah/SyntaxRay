"use client";

import { motion } from "framer-motion";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion";

export function scoreTone(score: number | null): { color: string; label: string } {
  if (score === null) return { color: "#656d80", label: "нет оценки" };
  if (score >= 85) return { color: "#2f7d5b", label: "отлично" };
  if (score >= 70) return { color: "#4f68ae", label: "хорошо" };
  if (score >= 50) return { color: "#a76b12", label: "есть над чем поработать" };
  return { color: "#c23a57", label: "нужна доработка" };
}

/** Кольцо итогового балла: дуга дорисовывается, число досчитывается. */
export function ScoreDial({ score, size = 148 }: { score: number | null; size?: number }) {
  const reduce = usePrefersReducedMotion();
  const r = 58;
  const c = 2 * Math.PI * r;
  const value = Math.max(0, Math.min(100, score ?? 0));
  const tone = scoreTone(score);

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="70" cy="70" r={r} fill="none" stroke="var(--color-silver)" strokeWidth="10" />
        <motion.circle
          cx="70"
          cy="70"
          r={r}
          fill="none"
          stroke={tone.color}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={c}
          initial={reduce ? false : { strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - value / 100) }}
          transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1], delay: 0.15 }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-[2.6rem] font-semibold leading-none tracking-[-0.04em] text-ink">
          {score === null ? "—" : <AnimatedNumber value={score} from={0} duration={1100} />}
        </span>
        <span className="mt-1 text-xs text-graphite">из 100</span>
      </div>
      <span className="sr-only">
        Итоговый балл: {score ?? "нет"} из 100, {tone.label}
      </span>
    </div>
  );
}
