"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/cn";

const STAGES = [
  "Сохраняем исходники",
  "Поднимаем изолированный контейнер без сети",
  "Компилируем: gcc -Wall -Wextra, ruff",
  "Статанализ: cppcheck, clang-tidy, valgrind",
  "Оцениваем асимптотическую сложность",
  "Нейросеть разбирает архитектуру и читаемость",
  "Привязываем замечания к строкам",
];

/** Пошаговый индикатор, пока сервер выполняет ревью. */
export function AnalysisProgress() {
  const [stage, setStage] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setStage((s) => Math.min(s + 1, STAGES.length - 1)), 2200);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="film p-6" role="status" aria-live="polite">
      <div className="flex items-center justify-between gap-3">
        <p className="font-display text-base font-semibold text-film-text">Идёт проверка</p>
        <span className="font-mono text-xs text-film-dim">
          {stage + 1}/{STAGES.length}
        </span>
      </div>
      <div className="mt-4 h-1 overflow-hidden rounded-full bg-film-line">
        <motion.div
          className="h-full rounded-full bg-brand"
          animate={{ width: `${((stage + 1) / STAGES.length) * 100}%` }}
          transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
        />
      </div>
      <ol className="mt-6 space-y-3">
        {STAGES.map((text, i) => (
          <li key={text} className="flex items-center gap-3 text-sm">
            <span
              className={cn(
                "grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-colors duration-500",
                i < stage && "border-ok-film bg-ok-film/15",
                i === stage && "border-minor-film",
                i > stage && "border-film-line",
              )}
              aria-hidden="true"
            >
              {i < stage ? (
                <svg viewBox="0 0 12 12" className="h-3 w-3 text-ok-film">
                  <path d="m2.5 6.5 2.2 2.2 4.8-5.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : i === stage ? (
                <span className="h-1.5 w-1.5 animate-ping rounded-full bg-minor-film" />
              ) : null}
            </span>
            <span className={cn("transition-colors duration-500", i <= stage ? "text-film-text" : "text-film-dim/60")}>
              {text}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-6 text-xs leading-relaxed text-film-dim">
        Обычно 10–40 секунд: зависит от объёма кода и загрузки нейросети. Не закрывайте вкладку.
      </p>
    </div>
  );
}
