"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { MARKET } from "@/lib/site-content";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion";
import { cn } from "@/lib/cn";

/** Диаметры кругов в процентах от ширины блока: TAM, SAM, SOM. */
const SIZES = [100, 66, 30];

export function MarketRings() {
  const reduce = usePrefersReducedMotion();
  const [active, setActive] = useState<number | null>(null);

  return (
    <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
      {/* key пересоздаёт круги, если после гидрации включилось «уменьшить движение» */}
      <div key={reduce ? "static" : "motion"} className="relative mx-auto aspect-square w-full max-w-[440px]" aria-hidden="true">
        {MARKET.map((m, i) => {
          const size = SIZES[i];
          const isSom = i === 2;
          return (
            <motion.div
              key={m.key}
              initial={reduce ? false : { scale: 0.4, opacity: 0 }}
              whileInView={{ scale: 1, opacity: 1 }}
              viewport={{ once: true, margin: "-120px" }}
              transition={{ duration: 0.9, delay: 0.15 * i, ease: [0.16, 1, 0.3, 1] }}
              style={{ width: `${size}%`, height: `${size}%`, left: `${(100 - size) / 2}%`, transformOrigin: "50% 100%" }}
              className={cn(
                "absolute bottom-0 flex flex-col items-center rounded-full border transition-[box-shadow,border-color] duration-300",
                i === 0 && "border-silver-deep bg-white/70 pt-[9%]",
                i === 1 && "border-silver-deep bg-pearl pt-[10%]",
                isSom && "justify-center border-transparent bg-brand text-white",
                active === i && "border-steel shadow-[0_0_0_4px_rgba(79,104,174,0.15)]",
              )}
            >
              <span className={cn("text-xs", isSom ? "text-white/80" : "text-graphite")}>{m.key}</span>
              <span
                className={cn(
                  "font-display font-semibold tracking-[-0.03em]",
                  isSom ? "text-[clamp(0.8rem,2.4vw,1rem)]" : "text-[clamp(1.1rem,3.2vw,1.75rem)] text-ink",
                )}
              >
                {m.value}
              </span>
            </motion.div>
          );
        })}
      </div>

      <ul className="divide-y divide-silver-deep/70 border-y border-silver-deep/70">
        {MARKET.map((m, i) => (
          <li
            key={m.key}
            onMouseEnter={() => setActive(i)}
            onMouseLeave={() => setActive(null)}
            className="grid gap-x-6 gap-y-2 py-6 sm:grid-cols-[5.5rem_1fr]"
          >
            <p className="font-display text-sm font-semibold text-steel">{m.key}</p>
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="font-medium text-ink">{m.title}</p>
                <p className="font-display text-xl font-semibold tracking-[-0.02em] text-ink">{m.value}</p>
              </div>
              <ul className="mt-2 space-y-1 text-sm text-graphite">
                {m.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
