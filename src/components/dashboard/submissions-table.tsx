"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { languageLabel } from "@/lib/languages";
import { cn } from "@/lib/cn";
import { forgetOwnerToken, ownedIdsSnapshot, readOwnerToken, subscribeOwnedIds } from "@/lib/review-cache";

export interface SubmissionRow {
  publicId: string;
  title: string;
  author: string;
  cohort: string;
  language: string;
  sourceKind: string;
  status: string;
  score: number | null;
  complexity: string | null;
  verdict: string | null;
  engine: string;
  createdAt: string;
  findingsCount: number;
  criticalCount: number;
  /** Работа принадлежит вошедшему пользователю. */
  mine: boolean;
}

type SortKey = "date" | "score" | "findings";

const SORT_LABEL: Record<SortKey, string> = {
  date: "Сначала новые",
  score: "По баллу",
  findings: "По числу замечаний",
};

const STATUS_FILTERS = [
  ["all", "Все"],
  ["completed", "Готово"],
  ["failed", "С ошибкой"],
  ["analyzing", "В работе"],
] as const;

const dateFmt = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Moscow",
});

function scoreClass(score: number | null): string {
  if (score === null) return "text-ash";
  if (score >= 85) return "text-ok";
  if (score >= 70) return "text-steel";
  if (score >= 50) return "text-major";
  return "text-crit";
}

const langName = (l: string) => (l === "plaintext" ? "—" : languageLabel(l));

export function SubmissionsTable({ rows }: { rows: SubmissionRow[] }) {
  const [query, setQuery] = useState("");
  const [lang, setLang] = useState("all");
  const [status, setStatus] = useState<(typeof STATUS_FILTERS)[number][0]>("all");
  const [sort, setSort] = useState<SortKey>("date");
  const [busy, setBusy] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const router = useRouter();
  // Работы, отправленные из этого браузера (токен владельца в localStorage).
  const ownedSnapshot = useSyncExternalStore(subscribeOwnedIds, ownedIdsSnapshot, () => "");
  const owned = useMemo(() => new Set(ownedSnapshot.split(",").filter(Boolean)), [ownedSnapshot]);

  const langs = useMemo(
    () => Array.from(new Set(rows.map((r) => r.language))).filter((l) => l && l !== "plaintext").sort(),
    [rows],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (lang !== "all" && r.language !== lang) return false;
      if (status !== "all" && r.status !== status) return false;
      return !q || `${r.title} ${r.author} ${r.cohort}`.toLowerCase().includes(q);
    });
    if (sort === "score") list.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    else if (sort === "findings") list.sort((a, b) => b.findingsCount - a.findingsCount);
    else list.sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
    return list;
  }, [rows, query, lang, status, sort]);

  function exportCsv() {
    const header = "Название;Автор;Группа;Язык;Статус;Балл;Сложность;Вердикт;Замечаний;Критических;Дата";
    const esc = (v: string | number | null) => {
      let s = v === null ? "" : String(v);
      // Защита от CSV-инъекции: Excel выполняет ячейки, начинающиеся с = + - @.
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = filtered.map((r) =>
      [
        esc(r.title),
        esc(r.author),
        esc(r.cohort),
        esc(r.language),
        esc(r.status),
        r.score ?? "",
        esc(r.complexity),
        esc(r.verdict),
        r.findingsCount,
        r.criticalCount,
        esc(new Date(r.createdAt).toLocaleString("ru-RU")),
      ].join(";"),
    );
    const blob = new Blob(["﻿" + [header, ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sinteksproof-vedomost.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function remove(row: SubmissionRow) {
    if (!window.confirm(`Удалить «${row.title}» вместе с файлами и замечаниями? Это действие нельзя отменить.`)) return;
    setBusy(row.publicId);
    setDeleteError(null);
    try {
      const token = readOwnerToken(row.publicId);
      const res = await fetch(`/api/submissions/${row.publicId}`, {
        method: "DELETE",
        headers: token ? { "x-owner-token": token } : undefined,
      });
      if (res.status === 403) {
        setDeleteError(`«${row.title}» может удалить только автор работы.`);
        return;
      }
      // 404 — работу уже удалили в другой вкладке: просто обновляем список.
      if (!res.ok && res.status !== 404) throw new Error(String(res.status));
      forgetOwnerToken(row.publicId);
      router.refresh();
    } catch {
      setDeleteError(`Не удалось удалить «${row.title}». Обновите страницу и попробуйте снова.`);
    } finally {
      setBusy(null);
    }
  }

  const chip = (active: boolean) =>
    cn(
      "rounded-full border px-3 py-1.5 text-sm transition-colors",
      active ? "border-ink bg-ink text-white" : "border-silver-deep bg-white/60 text-graphite hover:text-ink",
    );

  return (
    <section className="overflow-hidden rounded-[1.25rem] border border-silver-deep/70 bg-white/55" aria-labelledby="queue-title">
      <div className="space-y-4 border-b border-silver-deep/60 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="queue-title" className="font-display text-base font-semibold text-ink">
            Работы <span className="font-sans text-sm font-normal tabular-nums text-graphite">{filtered.length} из {rows.length}</span>
          </h2>
          <div className="flex items-center gap-2">
            <label className="sr-only" htmlFor="sort">
              Сортировка
            </label>
            <select id="sort" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="field !w-auto !py-2 !text-sm">
              {(Object.keys(SORT_LABEL) as SortKey[]).map((key) => (
                <option key={key} value={key}>
                  {SORT_LABEL[key]}
                </option>
              ))}
            </select>
            <button type="button" onClick={exportCsv} disabled={filtered.length === 0} className="btn btn-sm btn-ghost">
              Скачать ведомость CSV
            </button>
          </div>
        </div>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск по названию, автору или группе"
          aria-label="Поиск работ"
          className="field"
        />
        <div className="flex flex-wrap gap-2">
          {STATUS_FILTERS.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)} className={chip(status === value)}>
              {label}
            </button>
          ))}
          {langs.length > 1 && <span className="mx-1 w-px self-stretch bg-silver-deep" aria-hidden="true" />}
          {langs.length > 1 &&
            ["all", ...langs].map((value) => (
              <button key={value} type="button" aria-pressed={lang === value} onClick={() => setLang(value)} className={chip(lang === value)}>
                {value === "all" ? "Все языки" : langName(value)}
              </button>
            ))}
        </div>
        {deleteError && (
          <p role="alert" className="rounded-xl bg-crit/[0.08] px-4 py-2.5 text-sm text-crit">
            {deleteError}
          </p>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="px-6 py-16 text-center">
          <p className="font-display text-lg font-semibold text-ink">
            {rows.length === 0 ? "Здесь появятся проверенные работы" : "Ничего не нашлось"}
          </p>
          <p className="mt-2 text-sm text-graphite">
            {rows.length === 0 ? "Отправьте первую работу — отчёт будет готов через минуту." : "Смягчите фильтры или очистите поиск."}
          </p>
          {rows.length === 0 && (
            <Link href="/new" className="btn btn-md btn-ink mt-6">
              Проверить код
            </Link>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-silver-deep/50">
          <AnimatePresence initial={false}>
            {filtered.map((row) => (
              <motion.li
                key={row.publicId}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.25 }}
                className="group relative flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-white/80 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <Link href={`/review/${row.publicId}`} prefetch={false} className="block rounded-md after:absolute after:inset-0">
                    <p className="truncate font-medium text-ink">{row.title}</p>
                  </Link>
                  <p className="mt-1 flex flex-wrap gap-x-3 text-sm text-graphite">
                    <span>{row.author}</span>
                    {row.cohort && <span>{row.cohort}</span>}
                    <span>{dateFmt.format(new Date(row.createdAt))}</span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-md bg-pearl px-2 py-1 text-graphite">{langName(row.language)}</span>
                  {row.complexity && <span className="rounded-md bg-pearl px-2 py-1 font-mono text-graphite">{row.complexity}</span>}
                  <span className="rounded-md bg-pearl px-2 py-1 tabular-nums text-graphite">{row.findingsCount} замеч.</span>
                  {row.criticalCount > 0 && (
                    <span className="rounded-md bg-crit/10 px-2 py-1 tabular-nums text-crit">{row.criticalCount} крит.</span>
                  )}
                  <span className={cn("w-14 text-right font-display text-xl font-semibold tabular-nums", scoreClass(row.score))}>
                    {row.status === "failed" ? <span className="text-sm text-crit">ошибка</span> : (row.score ?? "…")}
                  </span>
                  {(row.mine || owned.has(row.publicId)) && (
                    <button
                      type="button"
                      onClick={() => void remove(row)}
                      disabled={busy === row.publicId}
                      aria-label={`Удалить «${row.title}»`}
                      className="relative z-10 grid h-8 w-8 place-items-center rounded-full text-ash opacity-100 transition-all hover:bg-crit/10 hover:text-crit focus-visible:opacity-100 disabled:opacity-40 sm:opacity-0 sm:group-hover:opacity-100"
                    >
                      <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
                        <path d="M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.6 8.5h4.8l.6-8.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  )}
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </section>
  );
}
