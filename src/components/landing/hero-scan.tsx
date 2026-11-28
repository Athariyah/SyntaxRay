"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion";
import { cn } from "@/lib/cn";

const CODE = [
  "#include <stdio.h>",
  "#include <stdlib.h>",
  "",
  "int has_duplicates(int *data, int n) {",
  "    for (int i = 0; i < n; i++)",
  "        for (int j = i + 1; j < n; j++)",
  "            if (data[i] == data[j]) return 1;",
  "    return 0;",
  "}",
  "",
  "int main(void) {",
  "    int *buffer = malloc(1000 * sizeof(int));",
  "    char name[16];",
  "    gets(name);",
  "    for (int i = 0; i < 1000; i++)",
  "        buffer[i] = rand() % 5000;",
  '    printf("%d\\n", has_duplicates(buffer, 1000));',
  "    return 0;",
  "}",
];

type Tone = "crit" | "major" | "info";

/** Индексы строк (с нуля), на которых сканер «находит» проблему. */
const FLAGS: Record<number, { tone: Tone; text: string }> = {
  5: { tone: "major", text: "O(N²): вложенный цикл" },
  11: { tone: "major", text: "malloc без free и проверки NULL" },
  13: { tone: "crit", text: "gets() удалена из C11: переполнение буфера" },
  15: { tone: "info", text: "магическая константа 5000" },
};

const FINAL_SCORE = 41;
const LINE_H = 22;
const PAD_Y = 18;
const SCAN_MS = 4200;
const IDLE_MS = 7000;

const TONE_STYLE: Record<Tone, { line: string; chip: string; dot: string }> = {
  crit: {
    line: "bg-[rgba(255,122,147,0.12)]",
    chip: "border-crit-film/40 bg-[#2a1520] text-crit-film",
    dot: "bg-crit-film",
  },
  major: {
    line: "bg-[rgba(242,180,90,0.1)]",
    chip: "border-major-film/35 bg-[#2a2115] text-major-film",
    dot: "bg-major-film",
  },
  info: {
    line: "bg-[rgba(201,166,182,0.09)]",
    chip: "border-info-film/30 bg-[#241c22] text-info-film",
    dot: "bg-info-film",
  },
};

const KEYWORDS = new Set(["int", "char", "return", "for", "if", "void", "sizeof"]);

/** Мини-подсветка C для статичного примера — без внешних зависимостей. */
function highlight(line: string) {
  const parts: Array<{ text: string; cls?: string }> = [];
  const re = /(#include\s*<[^>]+>)|("(?:[^"\\]|\\.)*")|\b(\d+)\b|\b([A-Za-z_]\w*)(?=\s*\()|\b([A-Za-z_]\w*)\b/g;
  let last = 0;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m.index > last) parts.push({ text: line.slice(last, m.index) });
    if (m[1]) parts.push({ text: m[1], cls: "text-[#c9a6b6]" });
    else if (m[2]) parts.push({ text: m[2], cls: "text-[#9fd7b8]" });
    else if (m[3]) parts.push({ text: m[3], cls: "text-[#f2b45a]" });
    else if (m[4]) parts.push({ text: m[4], cls: KEYWORDS.has(m[4]) ? "text-[#a9b8f5]" : "text-[#e8ebf2]" });
    else if (m[5]) parts.push({ text: m[5], cls: KEYWORDS.has(m[5]) ? "text-[#a9b8f5]" : undefined });
    last = m.index + m[0].length;
  }
  if (last < line.length) parts.push({ text: line.slice(last) });
  return parts;
}

export function HeroScan() {
  const reduce = usePrefersReducedMotion();
  const beamRef = useRef<HTMLDivElement>(null);
  const [scanned, setScanned] = useState(-1);
  const [score, setScore] = useState<number | null>(null);
  const height = CODE.length * LINE_H + PAD_Y * 2;

  // Поставить итог без анимации (уменьшенное движение).
  const done = reduce;
  const visibleUpTo = done ? CODE.length : scanned;
  const shownScore = done ? FINAL_SCORE : score;

  useEffect(() => {
    if (reduce) return;
    let raf = 0;
    let start = 0;
    let lastLine = -1;
    let finished = false;

    const tick = (t: number) => {
      if (!start) start = t;
      const elapsed = t - start;
      const beam = beamRef.current;

      if (!finished) {
        const p = Math.min(1, elapsed / SCAN_MS);
        const y = p * height;
        if (beam) {
          beam.style.transform = `translateY(${y}px)`;
          beam.style.opacity = "1";
        }
        const line = Math.floor((y - PAD_Y) / LINE_H);
        if (line !== lastLine) {
          lastLine = line;
          setScanned(line);
        }
        if (p >= 1) {
          finished = true;
          start = t;
        }
      } else {
        // После первого прохода луч тихо скользит, ничего не сбрасывая.
        const p = (elapsed % IDLE_MS) / IDLE_MS;
        if (beam) {
          beam.style.transform = `translateY(${p * height}px)`;
          beam.style.opacity = String(0.35 * Math.sin(Math.PI * p));
        }
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reduce, height]);

  // Балл досчитывается, когда луч прошёл весь файл.
  useEffect(() => {
    if (reduce || scanned < CODE.length) return;
    let n = 100;
    const id = setInterval(() => {
      n -= 3;
      if (n <= FINAL_SCORE) {
        n = FINAL_SCORE;
        clearInterval(id);
      }
      setScore(n);
    }, 28);
    return () => clearInterval(id);
  }, [scanned, reduce]);

  const found = Object.keys(FLAGS).filter((k) => Number(k) <= visibleUpTo).length;

  return (
    <div className="film relative min-w-0 overflow-hidden" aria-label="Пример проверки файла main.c">
      <div className="flex items-center justify-between gap-3 border-b border-film-line px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2.5">
          <span className="flex gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-film-line" />
            <span className="h-2.5 w-2.5 rounded-full bg-film-line" />
            <span className="h-2.5 w-2.5 rounded-full bg-film-line" />
          </span>
          <span className="font-mono text-xs text-film-dim">main.c</span>
        </div>
        <span className="text-xs text-film-dim" aria-live="polite">
          {shownScore === null ? `Найдено проблем: ${found}` : "Проверка завершена"}
        </span>
      </div>

      <div className="relative overflow-x-auto" style={{ height }}>
        {/* Луч рентгена */}
        {!done && (
          <div
            ref={beamRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 z-20 h-0 opacity-0"
          >
            <div className="absolute inset-x-0 -top-16 h-16 bg-gradient-to-b from-transparent to-[rgba(142,166,242,0.16)]" />
            <div className="absolute inset-x-0 top-0 h-px bg-[#c8d3ff] shadow-[0_0_18px_3px_rgba(142,166,242,0.75)]" />
          </div>
        )}

        <pre className="relative min-w-[560px] font-mono text-[12.5px]" style={{ paddingBlock: PAD_Y }}>
          {CODE.map((line, i) => {
            const flag = FLAGS[i];
            const lit = flag && i <= visibleUpTo;
            const passed = i <= visibleUpTo;
            return (
              <div
                key={i}
                className={cn(
                  "relative flex items-center pr-4 transition-colors duration-500",
                  lit && TONE_STYLE[flag.tone].line,
                )}
                style={{ height: LINE_H }}
              >
                <span className="w-11 shrink-0 select-none pr-4 text-right text-[11px] text-[#4b5266]">{i + 1}</span>
                <code
                  className={cn(
                    "whitespace-pre transition-opacity duration-500",
                    passed || done ? "opacity-100" : "opacity-45",
                  )}
                >
                  {highlight(line).map((p, j) => (
                    <Fragment key={j}>{p.cls ? <span className={p.cls}>{p.text}</span> : p.text}</Fragment>
                  ))}
                </code>
                <AnimatePresence>
                  {lit && (
                    <motion.span
                      initial={done ? false : { opacity: 0, x: 12, scale: 0.96 }}
                      animate={{ opacity: 1, x: 0, scale: 1 }}
                      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                      className={cn(
                        "ml-auto hidden shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 font-sans text-[11px] sm:inline-flex",
                        TONE_STYLE[flag.tone].chip,
                      )}
                    >
                      <span className={cn("h-1.5 w-1.5 rounded-full", TONE_STYLE[flag.tone].dot)} aria-hidden="true" />
                      {flag.text}
                    </motion.span>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </pre>
      </div>

      <div className="flex items-end justify-between gap-4 border-t border-film-line px-4 py-4 sm:px-5">
        <div className="text-xs leading-relaxed text-film-dim">
          <p>
            Асимптотика <span className="font-mono text-film-text">O(N²)</span>
          </p>
          <p>Критических: {visibleUpTo >= 13 ? 1 : 0}, серьёзных: {Object.entries(FLAGS).filter(([k, f]) => f.tone === "major" && Number(k) <= visibleUpTo).length}</p>
        </div>
        <div className="text-right">
          <p className="font-display text-4xl font-semibold leading-none text-film-text tabular-nums">
            {shownScore ?? "··"}
            <span className="ml-1 text-base text-film-dim">/100</span>
          </p>
          <p className="mt-1.5 text-xs text-film-dim">итоговый балл</p>
        </div>
      </div>
    </div>
  );
}
