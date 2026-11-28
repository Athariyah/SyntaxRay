"use client";

import Link from "next/link";
import { useDeferredValue, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { runStaticAnalysis } from "@/lib/analyzer/static-engine";
import { scoreFromFindings } from "@/lib/analyzer/findings";
import { SEVERITY_LABEL } from "@/lib/review-types";
import type { Severity } from "@/lib/types";
import { cn } from "@/lib/cn";

const DEFAULT_CODE = `#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int has_duplicates(int *data, int n) {
    for (int i = 0; i < n; i++) {
        for (int j = i + 1; j < n; j++) {
            if (data[i] == data[j])
                return 1;
        }
    }
    return 0;
}

int main(void) {
    int *buffer = malloc(1000 * sizeof(int));
    char name[16];
    gets(name);
    for (int i = 0; i < 1000; i++)
        buffer[i] = rand() % 5000;
    printf("%d\\n", has_duplicates(buffer, 1000));
    return 0;
}
`;

const CHIP: Record<Severity, string> = {
  critical: "bg-[#2a1520] text-crit-film",
  major: "bg-[#2a2115] text-major-film",
  minor: "bg-[#18203a] text-minor-film",
  info: "bg-[#241c22] text-info-film",
};

/**
 * Живое демо: статический движок выполняется прямо в браузере,
 * без сервера и регистрации. Правите код — оценка пересчитывается.
 */
export function LiveDemo() {
  const [code, setCode] = useState(DEFAULT_CODE);
  // Анализ не блокирует ввод на длинных файлах.
  const deferred = useDeferredValue(code);

  const result = useMemo(() => {
    try {
      const sandbox = runStaticAnalysis([{ path: "demo.c", language: "c", content: deferred }]);
      // Та же шкала штрафов, что у серверного отчёта без ИИ.
      const score = scoreFromFindings(sandbox.findings);
      // Стабильные уникальные ключи: одинаковое замечание может встретиться
      // на одной строке несколько раз.
      const seen = new Map<string, number>();
      const items = sandbox.findings.slice(0, 12).map((f) => {
        const base = `${f.line}:${f.title}`;
        const n = seen.get(base) ?? 0;
        seen.set(base, n + 1);
        return { ...f, key: `${base}:${n}` };
      });
      return { ok: true as const, sandbox, score, items };
    } catch {
      return { ok: false as const };
    }
  }, [deferred]);

  return (
    <div className="film overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-film-line px-5 py-4">
        <div>
          <p className="font-display text-base font-semibold text-film-text">Попробуйте на своём коде</p>
          <p className="mt-1 text-xs text-film-dim">
            Движок статического анализа работает в вашем браузере. Регистрация не нужна.
          </p>
        </div>
        {result.ok && (
          <div className="flex items-center gap-5">
            <div className="text-right">
              <p className="font-display text-3xl font-semibold leading-none tabular-nums text-film-text">
                {result.score}
                <span className="ml-1 text-sm text-film-dim">/100</span>
              </p>
              <p className="mt-1 font-mono text-[11px] text-film-dim">{result.sandbox.complexity.estimate}</p>
            </div>
            <Link href="/new" className="btn btn-sm btn-brand">
              Полное ИИ-ревью
            </Link>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_1fr]">
        <label className="sr-only" htmlFor="demo-code">
          Код на C для проверки
        </label>
        <textarea
          id="demo-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          spellCheck={false}
          rows={22}
          className="min-h-[360px] w-full resize-y bg-transparent p-5 font-mono text-[12.5px] leading-[1.7] text-film-text focus:outline-none focus-visible:bg-white/[0.02]"
        />
        <div className="max-h-[520px] overflow-auto border-t border-film-line p-4 lg:border-l lg:border-t-0">
          {!result.ok ? (
            <p className="p-2 text-sm text-crit-film">Не удалось разобрать код. Проверьте, что это C.</p>
          ) : result.sandbox.findings.length === 0 ? (
            <p className="p-2 text-sm text-ok-film">Замечаний нет. Попробуйте добавить gets() или вложенный цикл.</p>
          ) : (
            <ul className="space-y-2">
              <AnimatePresence initial={false}>
                {result.items.map((f) => (
                  <motion.li
                    key={f.key}
                    layout
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, height: 0, marginTop: 0 }}
                    transition={{ duration: 0.25 }}
                    className="rounded-xl border border-film-line bg-film-2/60 p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={cn("rounded-md px-1.5 py-0.5", CHIP[f.severity])}>
                        {SEVERITY_LABEL[f.severity]}
                      </span>
                      <span className="font-mono text-film-dim">стр. {f.line}</span>
                      <span className="min-w-0 truncate font-medium text-film-text">{f.title}</span>
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-film-dim">{f.message}</p>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
          {result.ok && result.sandbox.findings.length > 12 && (
            <p className="mt-3 px-1 text-xs text-film-dim">
              И ещё {result.sandbox.findings.length - 12}. Полный список с разбором нейросети — в полном ревью.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
