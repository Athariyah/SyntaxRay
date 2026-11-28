/**
 * Оркестратор ревью СинтексПруф.
 *
 *  1. Встроенный статический анализ (всегда, миллисекунды).
 *  2. Docker-песочница с gcc/cppcheck/ruff, если задан SANDBOX_API_URL:
 *     её находки дополняют встроенные, а не заменяют их.
 *  3. Семантическое ревью нейросетью (GigaChat → YandexGPT → Gemini, см. AI_PROVIDER).
 *  4. Слияние находок, баллы, вердикт, оценка ИИ-генерации.
 *
 * Весь прогон укладывается в ANALYSIS_BUDGET_MS, чтобы серверная функция
 * (лимит 60 c на Vercel Hobby) успела сохранить результат.
 */
import { requestAIReview } from "@/lib/ai/providers";
import type { DirectAIConfig } from "@/lib/ai/direct-config";
import { runStaticAnalysis } from "@/lib/analyzer/static-engine";
import { dedupeFindings, normalizeFindings, scoreFromFindings, verdictFor } from "@/lib/analyzer/findings";
import { detectAIGeneratedCode, mergeWithLLMOpinion } from "@/lib/ai-detection";
import type { AnalysisFinding, ReviewReport, SandboxReport, SourceFile } from "@/lib/types";

export const ANALYSIS_BUDGET_MS = 50_000;
const SANDBOX_TIMEOUT_MS = 20_000;
const MAX_MERGED_FINDINGS = 140;

const toStrings = (v: unknown, max = 40): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 300)).slice(0, max) : [];

/** Внешняя песочница. null — не настроена или не ответила (причина уходит в журнал). */
async function runExternalSandbox(
  files: SourceFile[],
  log: string[],
): Promise<Pick<SandboxReport, "engine" | "toolchain" | "findings" | "log"> | null> {
  const url = process.env.SANDBOX_API_URL?.trim();
  if (!url) return null;
  try {
    const response = await fetch(`${url.replace(/\/+$/, "")}/api/sandbox/analyze`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.SANDBOX_API_TOKEN ? { Authorization: `Bearer ${process.env.SANDBOX_API_TOKEN}` } : {}),
      },
      body: JSON.stringify({ files: files.map(({ path, language, content }) => ({ path, language, content })) }),
      signal: AbortSignal.timeout(SANDBOX_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = (await response.json()) as Record<string, unknown>;
    return {
      engine: typeof data.engine === "string" ? data.engine.slice(0, 60) : "docker-sandbox",
      toolchain: toStrings(data.toolchain, 12),
      log: toStrings(data.log),
      findings: normalizeFindings(data.findings, files, "sandbox", { limit: 80, fallbackToFirstFile: false }),
    };
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "таймаут" : String(error).slice(0, 120);
    console.warn("[pipeline] песочница недоступна:", reason);
    log.push(`[sandbox] Docker-песочница не ответила (${reason}) — использован только встроенный анализ`);
    return null;
  }
}

/** Встроенный отчёт + (опционально) песочница. */
async function buildSandboxReport(files: SourceFile[]): Promise<SandboxReport> {
  const local = runStaticAnalysis(files);
  const extraLog: string[] = [];
  const external = await runExternalSandbox(files, extraLog);
  if (!external) return { ...local, log: [...extraLog, ...local.log] };

  return {
    ...local,
    engine: `${external.engine} + ${local.engine}`,
    toolchain: Array.from(new Set([...external.toolchain, ...local.toolchain])),
    // Реальные диагностики компилятора важнее эвристик — ставим их первыми.
    findings: dedupeFindings([...external.findings, ...local.findings]).slice(0, MAX_MERGED_FINDINGS),
    log: [...external.log, ...local.log],
  };
}

function categoryScore(findings: AnalysisFinding[], categories: AnalysisFinding["category"][], weight: number): number {
  const hits = findings.filter((f) => categories.includes(f.category));
  const penalty = hits.reduce((s, f) => s + (f.severity === "critical" ? 3 : f.severity === "major" ? 2 : f.severity === "minor" ? 1 : 0.4), 0);
  return Math.max(10, Math.round(100 - penalty * weight));
}

/** Отчёт без ИИ — по правилам и метрикам. */
function heuristicReport(sandbox: SandboxReport, files: SourceFile[], aiNote: string): ReviewReport {
  const { findings, metrics, complexity } = sandbox;
  const score = scoreFromFindings(findings);
  const critical = findings.filter((f) => f.severity === "critical").length;
  const memory = findings.filter((f) => f.category === "memory" || f.category === "pointers");
  const security = findings.filter((f) => f.category === "security");

  const strengths: string[] = [];
  if (critical === 0) strengths.push("Нет критических ошибок: опасных функций и явного неопределённого поведения не найдено.");
  if (metrics.maxNestingDepth <= 3 && metrics.avgFunctionLength > 0) strengths.push(`Вложенность блоков в норме (не глубже ${metrics.maxNestingDepth}).`);
  if (metrics.commentRatio >= 0.08) strengths.push(`Код прокомментирован: ${(metrics.commentRatio * 100).toFixed(0)}% строк.`);
  if (metrics.duplicateBlocks === 0 && metrics.codeLines > 30) strengths.push("Нет повторяющихся блоков кода.");
  if (["O(1)", "O(log N)", "O(N)", "O(N log N)"].includes(complexity.estimate)) strengths.push(`Асимптотика не хуже ${complexity.estimate}.`);

  const risks = [
    ...findings.filter((f) => f.severity === "critical").map((f) => `${f.filePath}:${f.line} — ${f.title}`),
    ...complexity.hotspots.map((h) => `${h.file}:${h.line} — ${h.estimate}`),
    ...memory.filter((f) => f.severity !== "info").map((f) => `${f.filePath}:${f.line} — ${f.title}`),
  ];

  const ordered = [...findings].sort(
    (a, b) => ["critical", "major", "minor", "info"].indexOf(a.severity) - ["critical", "major", "minor", "info"].indexOf(b.severity),
  );
  const actionItems = Array.from(new Set(ordered.filter((f) => f.suggestion).map((f) => f.suggestion as string))).slice(0, 8);

  return {
    score,
    readability: categoryScore(findings, ["readability", "style"], 4),
    architecture: categoryScore(findings, ["architecture", "complexity"], 5),
    complexity: complexity.estimate,
    verdict: verdictFor(score),
    summary:
      `Проверено файлов: ${metrics.files}, строк: ${metrics.totalLines}. Найдено замечаний: ${findings.length}, ` +
      `из них критических: ${critical}. Худшая оценка сложности — ${complexity.estimate}. ${aiNote}`,
    strengths: strengths.slice(0, 5),
    risks: Array.from(new Set(risks)).slice(0, 6),
    actionItems,
    sections: [
      {
        title: "Асимптотическая сложность",
        body: complexity.hotspots.length
          ? complexity.hotspots.map((h) => `• ${h.file}:${h.line} — ${h.estimate}. ${h.reason}`).join("\n")
          : "Вложенных циклов по входным данным и экспоненциальной рекурсии не найдено.",
      },
      {
        title: "Управление памятью и ресурсами",
        body: memory.length
          ? memory.map((f) => `• ${f.filePath}:${f.line} — ${f.title}. ${f.message}`).join("\n")
          : "Проблем с выделением и освобождением ресурсов правила не нашли.",
      },
      {
        title: "Безопасность",
        body: security.length
          ? security.map((f) => `• ${f.filePath}:${f.line} — ${f.title}. ${f.suggestion ?? ""}`).join("\n")
          : "Опасных функций (gets, strcpy, eval и т. п.) не найдено.",
      },
      {
        title: "Архитектура и читаемость",
        body:
          `Функций: средняя длина ${metrics.avgFunctionLength} строк, самая длинная — ` +
          `${metrics.longestFunction ? `${metrics.longestFunction.name}() (${metrics.longestFunction.lines} строк)` : "не определена"}. ` +
          `Максимальная вложенность — ${metrics.maxNestingDepth}, повторяющихся блоков — ${metrics.duplicateBlocks}, ` +
          `комментарии — ${(metrics.commentRatio * 100).toFixed(1)}% строк.`,
      },
    ],
    sandbox,
    engine: sandbox.engine,
    aiDetection: detectAIGeneratedCode(files),
  };
}

/** Полный прогон ревью. */
export async function analyzeSubmission(params: {
  title: string;
  language: string;
  files: SourceFile[];
  aiConfig?: DirectAIConfig;
  /** Когда начался запрос — от него считается бюджет времени. */
  startedAt?: number;
}): Promise<ReviewReport> {
  const deadline = (params.startedAt ?? Date.now()) + ANALYSIS_BUDGET_MS;
  const sandbox = await buildSandboxReport(params.files);

  const { result, attempts } = await requestAIReview({
    title: params.title,
    language: params.language,
    files: params.files,
    sandbox,
    aiConfig: params.aiConfig,
    deadline,
  });
  for (const a of attempts) sandbox.log.push(`[ai] ${a}`);

  if (!result) {
    const chosen = params.aiConfig?.provider === "heuristic";
    const note = chosen
      ? "Отчёт построен по правилам без нейросети, как выбрано в форме."
      : attempts.some((a) => /HTTP 40[013]\b/.test(a))
        ? "Нейросеть отклонила ключ доступа (подробности — в журнале анализа), поэтому отчёт построен по правилам. Проверьте ключ и отправьте работу ещё раз."
        : attempts.some((a) => a.includes("ошибка") || a.includes("времени"))
        ? "Нейросеть не ответила, поэтому отчёт построен по правилам — отправьте работу ещё раз позже для смыслового ревью."
        : "Нейросеть не подключена, поэтому отчёт построен по правилам.";
    return heuristicReport(sandbox, params.files, note);
  }

  const { review, model } = result;
  // Находки модели — первыми; правила дополняют их там, где модель промолчала.
  const aiKeys = new Set(review.findings.map((f) => `${f.filePath}:${f.line}`));
  const merged = [...review.findings, ...sandbox.findings.filter((f) => !aiKeys.has(`${f.filePath}:${f.line}`))].slice(
    0,
    MAX_MERGED_FINDINGS,
  );

  return {
    score: review.score,
    readability: review.readability,
    architecture: review.architecture,
    complexity: review.complexity || sandbox.complexity.estimate,
    verdict: review.verdict || verdictFor(review.score),
    summary: review.summary || `Ревью выполнено моделью ${model}.`,
    strengths: review.strengths,
    risks: review.risks,
    actionItems: review.actionItems,
    sections: review.sections,
    sandbox: { ...sandbox, findings: merged },
    engine: model,
    aiDetection: mergeWithLLMOpinion(detectAIGeneratedCode(params.files), review.aiGenerated),
  };
}
