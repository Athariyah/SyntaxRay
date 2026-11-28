"use client";

import { useEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion";

const fmt = new Intl.NumberFormat("ru-RU");

/** Число, плавно перетекающее к новому значению. */
export function AnimatedNumber({
  value,
  duration = 600,
  from,
}: {
  value: number;
  duration?: number;
  /** С какого числа начать при первом показе (по умолчанию — сразу value). */
  from?: number;
}) {
  const reduce = usePrefersReducedMotion();
  const [shown, setShown] = useState(from ?? value);
  const fromRef = useRef(from ?? value);

  useEffect(() => {
    if (reduce) {
      fromRef.current = value;
      return;
    }
    const from = fromRef.current;
    if (from === value) return;
    let raf = 0;
    const start = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 4);
      const current = Math.round(from + (value - from) * eased);
      fromRef.current = current;
      setShown(current);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, reduce]);

  return <span className="tabular-nums">{fmt.format(reduce ? value : shown)}</span>;
}
