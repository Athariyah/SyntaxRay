/**
 * Нормализация замечаний из внешних источников (ответ нейросети, отчёт
 * Docker-песочницы): белые списки значений, привязка к реальным файлам
 * и строкам, обрезка длинных полей. Чистый модуль — работает и в браузере.
 */
import type { AnalysisFinding, FindingCategory, Severity, SourceFile } from "@/lib/types";

export const SEVERITIES: readonly Severity[] = ["critical", "major", "minor", "info"];
export const CATEGORIES: readonly FindingCategory[] = [
  "memory",
  "pointers",
  "complexity",
  "architecture",
  "readability",
  "security",
  "style",
  "correctness",
];

const SEVERITY_SET = new Set<string>(SEVERITIES);
const CATEGORY_SET = new Set<string>(CATEGORIES);

/** Штраф к баллу за одно замечание — общий для сервера и живого демо. */
export const SEVERITY_PENALTY: Record<Severity, number> = { critical: 15, major: 7, minor: 2, info: 0.5 };

export function scoreFromFindings(findings: Array<{ severity: Severity }>): number {
  const total = findings.reduce((sum, f) => sum + SEVERITY_PENALTY[f.severity], 0);
  return Math.max(5, Math.min(100, Math.round(100 - total)));
}

export function verdictFor(score: number): string {
  if (score >= 90) return "Отлично";
  if (score >= 75) return "Хорошо";
  if (score >= 60) return "Удовлетворительно";
  if (score >= 40) return "Требует доработки";
  return "Неудовлетворительно";
}

/** Сопоставление пути из внешнего отчёта с реальным файлом заявки. */
function matchPath(raw: unknown, files: SourceFile[]): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const wanted = raw.trim().replace(/\\/g, "/").replace(/^\.?\/+/, "");
  const exact = files.find((f) => f.path === wanted);
  if (exact) return exact.path;
  // Инструменты иногда печатают абсолютный путь или только имя файла.
  const bySuffix = files.filter((f) => wanted.endsWith(`/${f.path}`) || f.path.endsWith(`/${wanted}`));
  if (bySuffix.length === 1) return bySuffix[0].path;
  const byName = files.filter((f) => f.path.split("/").pop() === wanted.split("/").pop());
  return byName.length === 1 ? byName[0].path : null;
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * @param fallbackToFirstFile ИИ иногда ошибается в пути — тогда привязываем
 *   замечание к первому файлу; для песочницы неизвестный путь = отбросить.
 */
export function normalizeFindings(
  raw: unknown,
  files: SourceFile[],
  origin: AnalysisFinding["origin"],
  options: { limit: number; fallbackToFirstFile: boolean },
): AnalysisFinding[] {
  if (!Array.isArray(raw) || files.length === 0) return [];
  const lineCount = new Map(files.map((f) => [f.path, Math.max(1, f.content.split("\n").length)]));
  const out: AnalysisFinding[] = [];

  for (const item of raw) {
    if (out.length >= options.limit) break;
    if (!item || typeof item !== "object") continue;
    const f = item as Record<string, unknown>;
    const filePath = matchPath(f.filePath, files) ?? (options.fallbackToFirstFile ? files[0].path : null);
    if (!filePath) continue;

    const title = str(f.title, 200);
    const message = str(f.message, 2000);
    if (!title && !message) continue;

    const maxLine = lineCount.get(filePath) ?? 1;
    const lineNum = Math.trunc(Number(f.line));
    const line = Number.isFinite(lineNum) ? Math.max(1, Math.min(maxLine, lineNum)) : 1;
    const endNum = Math.trunc(Number(f.endLine));
    const endLine = f.endLine != null && Number.isFinite(endNum) ? Math.max(line, Math.min(maxLine, endNum)) : null;
    const severity = String(f.severity);
    const category = String(f.category);
    const suggestion = str(f.suggestion, 1200);

    out.push({
      filePath,
      line,
      endLine: endLine === line ? null : endLine,
      severity: SEVERITY_SET.has(severity) ? (severity as Severity) : "minor",
      category: CATEGORY_SET.has(category) ? (category as FindingCategory) : "style",
      title: title || message.slice(0, 90),
      message: message || title,
      suggestion: suggestion || null,
      origin,
    });
  }
  return out;
}

/** Удаление дублей по «файл:строка:заголовок» с сохранением порядка. */
export function dedupeFindings(findings: AnalysisFinding[]): AnalysisFinding[] {
  const seen = new Set<string>();
  return findings.filter((f) => {
    const key = `${f.filePath}:${f.line}:${f.title}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
