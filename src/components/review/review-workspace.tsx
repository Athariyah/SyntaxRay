"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CodeViewer, type EditorMarker } from "@/components/review/code-viewer";
import {
  CATEGORY_LABEL,
  SEVERITY_LABEL,
  SEVERITY_ORDER,
  originLabel,
  type WorkspaceFile,
  type WorkspaceFinding,
} from "@/lib/review-types";
import type { ReviewReport, Severity } from "@/lib/types";
import { cn } from "@/lib/cn";

export const SEVERITY_TONE: Record<Severity, { dot: string; chip: string }> = {
  critical: { dot: "bg-crit", chip: "bg-crit/10 text-crit" },
  major: { dot: "bg-major", chip: "bg-major/10 text-major" },
  minor: { dot: "bg-minor", chip: "bg-minor/10 text-minor" },
  info: { dot: "bg-info", chip: "bg-info/10 text-info" },
};

type Tab = "findings" | "report" | "sandbox";

const TABS: Array<{ id: Tab; label: string; key: string }> = [
  { id: "findings", label: "Замечания", key: "1" },
  { id: "report", label: "Отчёт", key: "2" },
  { id: "sandbox", label: "Песочница", key: "3" },
];

export function ReviewWorkspace({
  files,
  findings,
  report,
}: {
  files: WorkspaceFile[];
  findings: WorkspaceFinding[];
  report: ReviewReport | null;
}) {
  const [activePath, setActivePath] = useState(files[0]?.path ?? "");
  const [activeLine, setActiveLine] = useState<number | null>(null);
  const [severityFilter, setSeverityFilter] = useState<"all" | Severity>("all");
  const [tab, setTab] = useState<Tab>("findings");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [fileQuery, setFileQuery] = useState("");
  const [onlyWithIssues, setOnlyWithIssues] = useState(false);
  const [findingQuery, setFindingQuery] = useState("");

  const activeFile = useMemo(() => files.find((f) => f.path === activePath) ?? files[0], [files, activePath]);

  const issuesByFile = useMemo(() => {
    const map = new Map<string, { total: number; critical: number }>();
    for (const f of findings) {
      const entry = map.get(f.filePath) ?? { total: 0, critical: 0 };
      entry.total += 1;
      if (f.severity === "critical") entry.critical += 1;
      map.set(f.filePath, entry);
    }
    return map;
  }, [findings]);

  const visibleFiles = useMemo(() => {
    const q = fileQuery.trim().toLowerCase();
    return files.filter((f) => {
      if (onlyWithIssues && (issuesByFile.get(f.path)?.total ?? 0) === 0) return false;
      return !q || f.path.toLowerCase().includes(q);
    });
  }, [files, fileQuery, onlyWithIssues, issuesByFile]);

  const fileFindings = useMemo(
    () =>
      findings
        .filter((f) => f.filePath === activeFile?.path)
        .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.line - b.line),
    [findings, activeFile],
  );

  const visibleFindings = useMemo(() => {
    const q = findingQuery.trim().toLowerCase();
    return fileFindings.filter((f) => {
      if (severityFilter !== "all" && f.severity !== severityFilter) return false;
      if (q && !`${f.title} ${f.message} ${CATEGORY_LABEL[f.category] ?? f.category}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [fileFindings, severityFilter, findingQuery]);

  const markers: EditorMarker[] = useMemo(
    () =>
      fileFindings.map((f) => ({
        id: f.id,
        line: f.line,
        endLine: f.endLine,
        severity: f.severity,
        title: f.title,
        message: f.message,
        suggestion: f.suggestion,
        origin: f.origin,
      })),
    [fileFindings],
  );

  const severityCounts = useMemo(() => {
    const base: Record<Severity, number> = { critical: 0, major: 0, minor: 0, info: 0 };
    for (const f of fileFindings) base[f.severity] += 1;
    return base;
  }, [fileFindings]);

  // Горячие клавиши: 1/2/3 — вкладки, j/k — следующее/предыдущее замечание, Esc — сброс.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable))
      ) {
        return;
      }
      // Внутри Monaco клавиши принадлежат редактору.
      if (target?.closest(".monaco-editor")) return;
      if (e.key === "1") setTab("findings");
      else if (e.key === "2") setTab("report");
      else if (e.key === "3") setTab("sandbox");
      else if (e.key === "Escape") {
        setActiveLine(null);
        setExpanded(null);
      } else if ((e.key === "j" || e.key === "k") && tab === "findings" && visibleFindings.length > 0) {
        e.preventDefault();
        const idx = visibleFindings.findIndex((f) => f.id === expanded);
        const nextIdx =
          idx === -1 ? 0 : e.key === "j" ? Math.min(idx + 1, visibleFindings.length - 1) : Math.max(idx - 1, 0);
        const next = visibleFindings[nextIdx];
        if (next) {
          setActiveLine(next.line);
          setExpanded(next.id);
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab, visibleFindings, expanded]);

  if (!activeFile) {
    return (
      <p className="rounded-[1.25rem] border border-silver-deep/70 bg-white/55 p-8 text-graphite">
        В работе нет файлов для показа.
      </p>
    );
  }

  function selectFile(path: string) {
    setActivePath(path);
    setActiveLine(null);
    setExpanded(null);
  }

  function toggleFinding(f: WorkspaceFinding) {
    setActiveLine(f.line);
    setExpanded(expanded === f.id ? null : f.id);
  }

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[220px_minmax(0,1fr)_400px]">
      {/* Файлы */}
      <aside className="h-fit rounded-[1.25rem] border border-silver-deep/70 bg-white/55 p-3 xl:sticky xl:top-20" aria-label="Файлы работы">
        <p className="px-2 py-1 text-sm font-medium text-ink">
          Файлы <span className="font-normal text-graphite">{visibleFiles.length} из {files.length}</span>
        </p>
        {files.length > 6 && (
          <input
            value={fileQuery}
            onChange={(e) => setFileQuery(e.target.value)}
            placeholder="Найти файл"
            aria-label="Найти файл"
            className="field mt-2 !py-1.5 font-mono !text-xs"
          />
        )}
        {findings.length > 0 && files.length > 1 && (
          <label className="mt-2 flex cursor-pointer items-center gap-2 px-2 py-1 text-xs text-graphite hover:text-ink">
            <input
              type="checkbox"
              checked={onlyWithIssues}
              onChange={(e) => setOnlyWithIssues(e.target.checked)}
              className="accent-[#4f68ae]"
            />
            Только с замечаниями
          </label>
        )}
        <ul className="mt-1 max-h-[50vh] space-y-0.5 overflow-auto">
          {visibleFiles.map((file) => {
            const stats = issuesByFile.get(file.path) ?? { total: 0, critical: 0 };
            const active = file.path === activeFile.path;
            return (
              <li key={file.id}>
                <button
                  type="button"
                  onClick={() => selectFile(file.path)}
                  title={file.path}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors",
                    active ? "bg-ink text-white" : "text-graphite hover:bg-white",
                  )}
                >
                  <span className="truncate font-mono">{file.path.split("/").pop()}</span>
                  <span className="ml-auto flex shrink-0 items-center gap-1.5">
                    {stats.critical > 0 && <span className="h-1.5 w-1.5 rounded-full bg-crit" aria-label="есть критические" />}
                    <span className={cn("tabular-nums", active ? "text-white/70" : "text-ash")}>{stats.total}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {visibleFiles.length === 0 && <p className="px-2 py-4 text-xs text-ash">Под фильтр ничего не подходит.</p>}
      </aside>

      {/* Редактор */}
      <section className="film min-w-0 overflow-hidden" aria-label={`Код файла ${activeFile.path}`}>
        <div className="flex items-center justify-between gap-3 border-b border-film-line px-4 py-2.5">
          <span className="truncate font-mono text-xs text-film-text" title={activeFile.path}>
            {activeFile.path}
          </span>
          <span className="shrink-0 text-xs text-film-dim">
            {activeFile.lineCount} строк{markers.length > 0 ? `, ${markers.length} меток` : ""}
          </span>
        </div>
        <div className="h-[calc(100vh-14rem)] min-h-[520px]">
          <CodeViewer
            path={activeFile.path}
            language={activeFile.language}
            content={activeFile.content}
            markers={markers}
            activeLine={activeLine}
          />
        </div>
      </section>

      {/* Панель ревью */}
      <aside className="flex max-h-[calc(100vh-7rem)] min-h-[480px] flex-col overflow-hidden rounded-[1.25rem] border border-silver-deep/70 bg-white/70 xl:sticky xl:top-20">
        <div className="flex border-b border-silver-deep/60 px-2" role="tablist" aria-label="Панель ревью">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              onClick={() => setTab(t.id)}
              title={`Клавиша ${t.key}`}
              className={cn(
                "relative flex-1 px-2 py-3.5 text-sm transition-colors",
                tab === t.id ? "font-medium text-ink" : "text-graphite hover:text-ink",
              )}
            >
              {t.label}
              {t.id === "findings" && <span className="ml-1 tabular-nums text-ash">{findings.length}</span>}
              {tab === t.id && (
                <motion.span layoutId="review-tab" className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-brand" />
              )}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-auto" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === "findings" && (
            <div key={`findings-${activeFile.path}`} className="animate-page-in">
              <div className="flex flex-wrap gap-1.5 border-b border-silver-deep/50 p-3">
                {(["all", "critical", "major", "minor", "info"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSeverityFilter(s)}
                    aria-pressed={severityFilter === s}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs transition-colors",
                      severityFilter === s ? "border-ink bg-ink text-white" : "border-silver-deep text-graphite hover:text-ink",
                    )}
                  >
                    {s === "all" ? "Все" : SEVERITY_LABEL[s]}{" "}
                    <span className="tabular-nums opacity-70">{s === "all" ? fileFindings.length : severityCounts[s]}</span>
                  </button>
                ))}
              </div>
              {fileFindings.length > 4 && (
                <div className="border-b border-silver-deep/50 p-3">
                  <input
                    value={findingQuery}
                    onChange={(e) => setFindingQuery(e.target.value)}
                    placeholder="Поиск по замечаниям (j и k — переход)"
                    aria-label="Поиск по замечаниям"
                    className="field !py-1.5 !text-sm"
                  />
                </div>
              )}

              {visibleFindings.length === 0 ? (
                <p className="p-6 text-sm leading-relaxed text-graphite">
                  {fileFindings.length === 0
                    ? "В этом файле замечаний нет."
                    : "Под выбранный фильтр ничего не подходит. Выберите «Все»."}
                </p>
              ) : (
                <ul className="divide-y divide-silver-deep/50">
                  {visibleFindings.map((f) => {
                    const open = expanded === f.id;
                    return (
                      <li key={f.id} className={cn("transition-colors", open && "bg-white")}>
                        <button
                          type="button"
                          onClick={() => toggleFinding(f)}
                          aria-expanded={open}
                          className="w-full px-4 py-3.5 text-left hover:bg-white/80"
                        >
                          <div className="flex items-start gap-3">
                            <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", SEVERITY_TONE[f.severity].dot)} aria-hidden="true" />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium leading-snug text-ink">{f.title}</p>
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                                <span className="rounded-md bg-pearl px-1.5 py-0.5 font-mono text-graphite">
                                  стр. {f.line}
                                  {f.endLine && f.endLine !== f.line ? `–${f.endLine}` : ""}
                                </span>
                                <span className={cn("rounded-md px-1.5 py-0.5", SEVERITY_TONE[f.severity].chip)}>
                                  {SEVERITY_LABEL[f.severity]}, {(CATEGORY_LABEL[f.category] ?? f.category).toLowerCase()}
                                </span>
                                <span className="text-ash">{originLabel(f.origin)}</span>
                              </div>
                            </div>
                          </div>
                        </button>
                        <AnimatePresence initial={false}>
                          {open && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                              className="overflow-hidden"
                            >
                              <div className="px-4 pb-4 pl-9">
                                <p className="whitespace-pre-wrap text-sm leading-relaxed text-graphite">{f.message}</p>
                                {f.suggestion && (
                                  <p className="mt-3 rounded-xl border border-ok/25 bg-ok/[0.07] p-3 text-sm leading-relaxed text-ink">
                                    <span className="font-medium text-ok">Как исправить. </span>
                                    {f.suggestion}
                                  </p>
                                )}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {tab === "report" && (
            <div key="report" className="animate-page-in space-y-6 p-5">
              {!report ? (
                <p className="text-sm text-graphite">Отчёт нейросети для этой работы не сформирован.</p>
              ) : (
                <>
                  <p className="leading-relaxed text-ink">{report.summary}</p>
                  {report.strengths.length > 0 && <ReportList title="Сильные стороны" items={report.strengths} tone="ok" />}
                  {report.risks.length > 0 && <ReportList title="Риски" items={report.risks} tone="crit" />}
                  {report.actionItems.length > 0 && <ReportList title="План правок" items={report.actionItems} tone="steel" />}
                  {report.sections.map((section) => (
                    <div key={section.title}>
                      <h4 className="font-display text-sm font-semibold text-ink">{section.title}</h4>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-graphite">{section.body}</p>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}

          {tab === "sandbox" && (
            <div key="sandbox" className="animate-page-in space-y-6 p-5">
              {report?.sandbox ? (
                <>
                  <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-silver-deep/60 bg-silver-deep/60">
                    {(
                      [
                        ["Файлов", report.sandbox.metrics.files],
                        ["Строк", report.sandbox.metrics.totalLines],
                        ["Комментарии", `${(report.sandbox.metrics.commentRatio * 100).toFixed(1)}%`],
                        ["Средняя функция", `${report.sandbox.metrics.avgFunctionLength} стр.`],
                        ["Макс. вложенность", report.sandbox.metrics.maxNestingDepth],
                        ["Цикломатическая", report.sandbox.metrics.cyclomaticComplexity],
                        ["Дубли блоков", report.sandbox.metrics.duplicateBlocks],
                        ["Асимптотика", report.sandbox.complexity.estimate],
                      ] as const
                    ).map(([k, v]) => (
                      <div key={k} className="bg-white/90 p-3">
                        <dt className="text-xs text-graphite">{k}</dt>
                        <dd className="mt-1 font-mono text-sm text-ink">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  {report.sandbox.toolchain.length > 0 && (
                    <div>
                      <h4 className="font-display text-sm font-semibold text-ink">Инструменты</h4>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {report.sandbox.toolchain.map((tool) => (
                          <span key={tool} className="rounded-md bg-pearl px-2 py-1 font-mono text-xs text-graphite">
                            {tool}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {report.sandbox.log.length > 0 && (
                    <div>
                      <h4 className="font-display text-sm font-semibold text-ink">Лог контейнера</h4>
                      <pre className="film mt-2 max-h-72 overflow-auto !rounded-xl p-3 font-mono text-[11px] leading-relaxed">
                        {report.sandbox.log.join("\n")}
                      </pre>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-sm text-graphite">Данных песочницы для этой работы нет.</p>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

function ReportList({ title, items, tone }: { title: string; items: string[]; tone: "ok" | "crit" | "steel" }) {
  const bar = tone === "ok" ? "bg-ok" : tone === "crit" ? "bg-crit" : "bg-steel";
  return (
    <div>
      <h4 className="font-display text-sm font-semibold text-ink">{title}</h4>
      <ul className="mt-2.5 space-y-2">
        {items.map((item, i) => (
          <li key={`${i}-${item}`} className="flex gap-3 text-sm leading-relaxed text-graphite">
            <span className={cn("mt-2 h-1 w-3 shrink-0 rounded-full", bar)} aria-hidden="true" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
