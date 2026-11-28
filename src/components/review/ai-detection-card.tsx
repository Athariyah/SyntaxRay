"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { isDetectionInsufficient, type AIDetectionReport } from "@/lib/ai-detection";
import { cn } from "@/lib/cn";

const LEVEL = {
  low: { label: "Низкая вероятность", color: "#2f7d5b", chip: "bg-ok/10 text-ok" },
  medium: { label: "Средняя вероятность", color: "#a76b12", chip: "bg-major/10 text-major" },
  high: { label: "Высокая вероятность", color: "#c23a57", chip: "bg-crit/10 text-crit" },
} as const;

/** «Написано нейросетью?» — стилометрия кода и мнение ИИ-ревьюера. */
export function AIDetectionCard({ report }: { report: AIDetectionReport }) {
  const [open, setOpen] = useState(false);
  if (isDetectionInsufficient(report)) {
    return (
      <div className="rounded-[1.25rem] border border-silver-deep/70 bg-white/55 p-6">
        <h2 className="font-display text-base font-semibold text-ink">Написано нейросетью?</h2>
        <p className="mt-2 text-sm leading-relaxed text-graphite">{report.summary}</p>
      </div>
    );
  }
  return <DetectionDetails report={report} open={open} setOpen={setOpen} />;
}

function DetectionDetails({
  report,
  open,
  setOpen,
}: {
  report: AIDetectionReport;
  open: boolean;
  setOpen: (v: boolean | ((prev: boolean) => boolean)) => void;
}) {
  const level = LEVEL[report.level];
  const pro = report.signals.filter((s) => s.weight > 0).length;
  const con = report.signals.filter((s) => s.weight < 0).length;

  return (
    <div className="rounded-[1.25rem] border border-silver-deep/70 bg-white/55 p-6">
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold text-ink">Написано нейросетью?</h2>
          <p className="mt-1 text-sm text-graphite">
            Вероятностная оценка по стилю кода{report.llmProbability !== null ? " и мнению ИИ-ревьюера" : ""}. Это
            повод задать вопросы, а не вердикт.
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-display text-4xl font-semibold leading-none tracking-[-0.04em]" style={{ color: level.color }}>
            {report.probability}%
          </p>
          <span className={cn("mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs", level.chip)}>{level.label}</span>
        </div>
      </div>

      {/* Шкала: где находится оценка между «человек» и «нейросеть» */}
      <div className="mt-5" aria-hidden="true">
        <div className="relative h-2 rounded-full bg-gradient-to-r from-ok/30 via-major/30 to-crit/40">
          <motion.span
            className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow"
            style={{ background: level.color }}
            initial={{ left: "0%" }}
            animate={{ left: `${report.probability}%` }}
            transition={{ duration: 1, ease: [0.16, 1, 0.3, 1], delay: 0.2 }}
          />
        </div>
        <div className="mt-1.5 flex justify-between text-xs text-ash">
          <span>человек</span>
          <span>нейросеть</span>
        </div>
      </div>

      <p className="mt-5 text-sm leading-relaxed text-ink">{report.summary}</p>
      <p className="mt-2 text-xs text-graphite">
        Эвристика: {report.heuristicProbability}%{report.llmProbability !== null ? `, ИИ-ревьюер: ${report.llmProbability}%` : ""}
      </p>

      {report.signals.length > 0 && (
        <div className="mt-5">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="flex w-full items-center justify-between rounded-xl border border-silver-deep/70 bg-white/70 px-4 py-2.5 text-sm text-ink hover:bg-white"
          >
            <span>
              Признаки: {pro} за нейросеть, {con} за человека
            </span>
            <svg viewBox="0 0 16 16" className={cn("h-4 w-4 text-graphite transition-transform duration-300", open && "rotate-180")} aria-hidden="true">
              <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <AnimatePresence initial={false}>
            {open && (
              <motion.ul
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden"
              >
                {report.signals.map((s) => (
                  <li key={s.id} className="flex items-start gap-3 border-b border-silver-deep/50 py-3 last:border-0">
                    <span
                      className={cn(
                        "mt-0.5 w-10 shrink-0 rounded-md py-0.5 text-center font-mono text-[11px]",
                        s.weight > 0 ? "bg-crit/10 text-crit" : "bg-ok/10 text-ok",
                      )}
                    >
                      {s.weight > 0 ? "+" : ""}
                      {s.weight}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm text-ink">{s.label}</p>
                      <p className="mt-0.5 break-words text-xs leading-relaxed text-graphite">{s.detail}</p>
                    </div>
                  </li>
                ))}
              </motion.ul>
            )}
          </AnimatePresence>
        </div>
      )}

      {report.llmReasoning && (
        <p className="mt-4 border-l-2 border-mauve/60 pl-4 text-sm leading-relaxed text-graphite">
          <span className="font-medium text-ink">ИИ-ревьюер: </span>
          {report.llmReasoning}
        </p>
      )}

      {report.questions.length > 0 && (
        <div className="mt-6">
          <h3 className="font-display text-sm font-semibold text-ink">Вопросы для устной защиты</h3>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-graphite marker:text-ash">
            {report.questions.map((q, i) => (
              <li key={`${i}-${q}`}>{q}</li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
