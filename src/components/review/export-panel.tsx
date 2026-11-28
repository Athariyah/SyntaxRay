"use client";

import { useState } from "react";
import type { ReviewReport } from "@/lib/types";
import type { WorkspaceFinding } from "@/lib/review-types";

function toMarkdown(p: {
  title: string;
  author: string;
  publicId: string;
  report: ReviewReport | null;
  findings: WorkspaceFinding[];
  score: number | null;
}): string {
  const lines = [`# Ревью: ${p.title}`, ``, `Автор: ${p.author}. Балл: ${p.score ?? "—"}/100. Замечаний: ${p.findings.length}.`, ``];
  if (p.report) {
    lines.push(`## Вердикт`, ``, `${p.report.verdict}: ${p.report.summary}`, ``);
    if (p.report.strengths.length) lines.push(`## Сильные стороны`, ``, ...p.report.strengths.map((s) => `- ${s}`), ``);
    if (p.report.risks.length) lines.push(`## Риски`, ``, ...p.report.risks.map((s) => `- ${s}`), ``);
    if (p.report.actionItems.length) lines.push(`## План правок`, ``, ...p.report.actionItems.map((s) => `- [ ] ${s}`), ``);
    for (const section of p.report.sections) lines.push(`## ${section.title}`, ``, section.body, ``);
  }
  if (p.findings.length) {
    lines.push(`## Замечания`, ``);
    for (const f of p.findings) {
      lines.push(`- **[${f.severity}]** \`${f.filePath}:${f.line}\` — ${f.title}`);
      if (f.suggestion) lines.push(`  Исправление: ${f.suggestion}`);
    }
    lines.push(``);
  }
  lines.push(`_Сгенерировано СинтексПруф, /review/${p.publicId}_`);
  return lines.join("\n");
}

function download(filename: string, text: string, mime: string) {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Экспорт ревью: Markdown и строка для ведомости в буфер, файлы .md и .json. */
export function ExportPanel(props: {
  title: string;
  author: string;
  publicId: string;
  score: number | null;
  report: ReviewReport | null;
  findings: WorkspaceFinding[];
}) {
  const { title, author, publicId, score, report, findings } = props;
  const [copied, setCopied] = useState<string | null>(null);

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
    } catch {
      setCopied("error");
    }
    setTimeout(() => setCopied((c) => (c === key || c === "error" ? null : c)), 1800);
  }

  const md = () => toMarkdown({ title, author, publicId, report, findings, score });
  const link = () => `${window.location.origin}/review/${publicId}`;
  const verdictLine = () =>
    `${author} — ${title}: ${score ?? "—"}/100 (${report?.verdict ?? "—"}), замечаний ${findings.length}, критических ${
      findings.filter((f) => f.severity === "critical").length
    }. ${link()}`;

  const actions: Array<{ key: string; label: string; done: string; run: () => void }> = [
    { key: "link", label: "Скопировать ссылку", done: "Ссылка скопирована", run: () => void copy(link(), "link") },
    { key: "verdict", label: "Строка для ведомости", done: "Строка скопирована", run: () => void copy(verdictLine(), "verdict") },
    { key: "md", label: "Markdown в буфер", done: "Markdown скопирован", run: () => void copy(md(), "md") },
    { key: "md-file", label: "Скачать .md", done: "", run: () => download(`review-${publicId}.md`, md(), "text/markdown") },
    {
      key: "json",
      label: "Скачать .json",
      done: "",
      run: () =>
        download(
          `review-${publicId}.json`,
          JSON.stringify({ title, author, publicId, score, report, findings }, null, 2),
          "application/json",
        ),
    },
  ];

  return (
    <div className="rounded-[1.25rem] border border-silver-deep/70 bg-white/55 p-6">
      <h2 className="font-display text-base font-semibold text-ink">Поделиться и выгрузить</h2>
      <p className="mt-1 text-sm text-graphite">Ссылка для студента, строка для ведомости, файлы для архива кафедры.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {actions.map((a) => (
          <button key={a.key} type="button" onClick={a.run} className="btn btn-sm btn-ghost">
            {copied === a.key && a.done ? (
              <>
                <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-ok" aria-hidden="true">
                  <path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {a.done}
              </>
            ) : (
              a.label
            )}
          </button>
        ))}
      </div>
      <p className="mt-3 min-h-5 text-xs text-crit" aria-live="polite">
        {copied === "error" ? "Браузер не дал доступ к буферу обмена. Разрешите его и попробуйте снова." : ""}
      </p>
    </div>
  );
}
