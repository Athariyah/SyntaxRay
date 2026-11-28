/**
 * POST /api/submissions — создать заявку и синхронно провести ревью.
 * GET  /api/submissions — последние заявки (метаданные, без исходников).
 */
import { NextResponse } from "next/server";
import { and, count, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db";
import { findings as findingsTable, reviewFiles, submissions } from "@/db/schema";
import { analyzeSubmission } from "@/lib/analyzer/pipeline";
import { aggregateLanguage, detectLanguage } from "@/lib/languages";
import { fetchRepoFiles, RepoError } from "@/lib/repo";
import type { AnalysisFinding, ReviewReport, SourceFile } from "@/lib/types";
import type { ReviewContentData } from "@/lib/review-types";
import { getRequestSession } from "@/lib/auth/session";
import { missingCredentials, parseDirectAIConfig, type DirectAIConfig } from "@/lib/ai/direct-config";
import { connectionConfig, findOwnConnection } from "@/lib/server/ai-connections";
import { clientIp, dbUnavailable, jsonError, rateLimit } from "@/lib/server/http";
import { createOwnerToken, createPublicId } from "@/lib/server/ownership";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Hobby-тариф Vercel допускает максимум 60 c. Пайплайн укладывается в бюджет
// ANALYSIS_BUDGET_MS (см. lib/analyzer/pipeline.ts) с запасом на запись в БД.
export const maxDuration = 60;

const MAX_FILES = 25;
const MAX_TOTAL_CHARS = 400_000;
const MAX_FILE_CHARS = 200_000;
const STALE_AFTER_MINUTES = 10;
const RATE_WINDOW_MS = 10 * 60_000;

function rateLimitPerWindow(): number {
  const n = Number(process.env.SUBMISSIONS_PER_10_MIN);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 30;
}

/** Нормализация пути файла: прямые слэши, без `..`, без ведущего `/`. */
function cleanPath(raw: unknown, fallback: string): string {
  const value = typeof raw === "string" ? raw : "";
  const parts = value
    .replace(/\\/g, "/")
    .split("/")
    .map((p) => p.trim())
    .filter((p) => p && p !== "." && p !== "..");
  const joined = parts.join("/").slice(0, 300);
  return joined || fallback;
}

function uniquePaths(files: SourceFile[]): SourceFile[] {
  const seen = new Map<string, number>();
  return files.map((f) => {
    const n = seen.get(f.path) ?? 0;
    seen.set(f.path, n + 1);
    if (n === 0) return f;
    const dot = f.path.lastIndexOf(".");
    const path = dot > 0 ? `${f.path.slice(0, dot)} (${n + 1})${f.path.slice(dot)}` : `${f.path} (${n + 1})`;
    return { ...f, path };
  });
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/**
 * Снапшот ревью для клиента. На деплое без постоянной БД страница /review может
 * попасть в другой инстанс функции и не увидеть строку — тогда клиент покажет
 * этот снапшот из sessionStorage (см. lib/review-cache.ts).
 */
function buildReviewPayload(params: {
  publicId: string;
  title: string;
  author: string;
  cohort: string;
  language: string;
  createdAt: Date;
  durationMs: number;
  files: SourceFile[];
  report: ReviewReport | null;
  failure?: string;
}): ReviewContentData {
  const { report } = params;
  const findings: AnalysisFinding[] = report?.sandbox.findings ?? [];
  return {
    publicId: params.publicId,
    title: params.title,
    author: params.author,
    cohort: params.cohort,
    language: params.language,
    status: report ? "completed" : "failed",
    score: report?.score ?? null,
    readability: report?.readability ?? null,
    architecture: report?.architecture ?? null,
    complexity: report?.complexity ?? null,
    verdict: report?.verdict ?? null,
    summary: report ? report.summary : (params.failure ?? "Ошибка анализа"),
    engine: report?.engine.slice(0, 48) ?? "",
    durationMs: params.durationMs,
    createdAt: params.createdAt.toISOString(),
    files: params.files.map((f, i) => ({
      id: i + 1,
      path: f.path,
      language: f.language,
      content: f.content,
      lineCount: f.content.split("\n").length,
    })),
    findings: findings.map((f, i) => ({
      id: i + 1,
      filePath: f.filePath,
      line: f.line,
      endLine: f.endLine ?? null,
      severity: f.severity,
      category: f.category,
      title: f.title,
      message: f.message,
      suggestion: f.suggestion ?? null,
      origin: f.origin,
    })),
    report,
  };
}

/** Заявки, «зависшие» после обрыва функции по таймауту, помечаем как неудачные. */
async function failStaleSubmissions(db: Db): Promise<void> {
  try {
    await db
      .update(submissions)
      .set({ status: "failed", summary: "Проверка прервана: сервер не успел завершить анализ. Отправьте работу ещё раз." })
      .where(
        and(
          inArray(submissions.status, ["queued", "sandbox", "analyzing"]),
          lt(submissions.createdAt, sql`now() - make_interval(mins => ${STALE_AFTER_MINUTES})`),
        ),
      );
  } catch (error) {
    console.warn("[submissions] не удалось закрыть зависшие заявки:", error);
  }
}

export async function GET() {
  let db: Db;
  try {
    db = await getDb();
  } catch (error) {
    console.error("[submissions] БД недоступна:", error);
    return dbUnavailable();
  }
  try {
    const rows = await db
      .select({
        publicId: submissions.publicId,
        title: submissions.title,
        author: submissions.author,
        cohort: submissions.cohort,
        language: submissions.language,
        sourceKind: submissions.sourceKind,
        status: submissions.status,
        score: submissions.score,
        complexity: submissions.complexity,
        verdict: submissions.verdict,
        engine: submissions.engine,
        createdAt: submissions.createdAt,
        // LEFT JOIN + GROUP BY по PK: коррелированный подзапрос drizzle
        // квалифицирует колонку неверно (findings.id вместо submissions.id).
        findingsCount: count(findingsTable.id),
        criticalCount: sql<number>`count(*) filter (where ${findingsTable.severity} = 'critical')::int`,
      })
      .from(submissions)
      .leftJoin(findingsTable, eq(findingsTable.submissionId, submissions.id))
      .groupBy(submissions.id)
      .orderBy(desc(submissions.createdAt))
      .limit(50);
    return NextResponse.json({ submissions: rows });
  } catch (error) {
    console.error("[submissions] ошибка чтения:", error);
    return dbUnavailable();
  }
}

export async function POST(request: Request) {
  const startedAt = Date.now();

  const limit = rateLimit(`submit:${clientIp(request)}`, rateLimitPerWindow(), RATE_WINDOW_MS);
  if (!limit.ok) {
    return NextResponse.json(
      { error: `Слишком много проверок подряд. Повторите через ${Math.ceil(limit.retryAfterSec / 60)} мин.` },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonError("Ожидается JSON-объект в теле запроса", 400);
  }

  const sourceKind = body.sourceKind === "repo" || body.sourceKind === "archive" ? body.sourceKind : "paste";
  // Нейросеть: сохранённое в профиле подключение или конфигурация из браузера.
  let aiConfig: DirectAIConfig | undefined;
  if (typeof body.aiConnectionId === "string") {
    const session = getRequestSession(request);
    if (!session) return jsonError("Войдите в профиль, чтобы использовать сохранённое подключение", 401);
    try {
      const row = await findOwnConnection(await getDb(), session.userId, body.aiConnectionId);
      if (!row) return jsonError("Подключение к нейросети не найдено — выберите другое", 404);
      const config = connectionConfig(row);
      if (!config) return jsonError("Сохранённый ключ не удалось расшифровать. Откройте «Мои нейросети» и введите ключ заново.", 409);
      aiConfig = config;
    } catch (error) {
      console.error("[submissions] подключение не прочитано:", error);
      return dbUnavailable();
    }
  } else {
    aiConfig = parseDirectAIConfig(body.aiConfig);
  }
  const missing = missingCredentials(aiConfig);
  if (missing) return jsonError(missing, 400);

  // ── Исходники ──
  let files: SourceFile[];
  const repoUrl = sourceKind === "repo" ? text(body.repoUrl, 500) : "";
  try {
    if (sourceKind === "repo") {
      if (!repoUrl) return jsonError("Укажите ссылку на репозиторий", 400);
      files = await fetchRepoFiles(repoUrl, { maxFiles: MAX_FILES, maxTotalChars: MAX_TOTAL_CHARS });
    } else {
      const raw = Array.isArray(body.files) ? (body.files as unknown[]) : [];
      if (raw.length > MAX_FILES) return jsonError(`Слишком много файлов: ${raw.length}. Лимит — ${MAX_FILES}.`, 413);
      files = raw
        .filter((f): f is { path?: unknown; content: string } =>
          Boolean(f && typeof f === "object" && typeof (f as { content?: unknown }).content === "string"),
        )
        .filter((f) => f.content.trim().length > 0)
        .map((f, i) => {
          const path = cleanPath(f.path, i === 0 ? "main.txt" : `file${i + 1}.txt`);
          return { path, language: detectLanguage(path), content: f.content.slice(0, MAX_FILE_CHARS) };
        });
      files = uniquePaths(files);
    }
  } catch (error) {
    if (error instanceof RepoError) return jsonError(error.message, error.status);
    console.error("[submissions] исходники не получены:", error);
    return jsonError("Не удалось получить исходники", 400);
  }

  if (files.length === 0) return jsonError("Не найдено ни одного файла с кодом", 400);
  const totalChars = files.reduce((sum, f) => sum + f.content.length, 0);
  if (totalChars > MAX_TOTAL_CHARS) {
    return jsonError(
      `Слишком большой объём кода: ${totalChars.toLocaleString("ru-RU")} символов. Лимит — ${MAX_TOTAL_CHARS.toLocaleString("ru-RU")}.`,
      413,
    );
  }

  const language = aggregateLanguage(files.map((f) => f.language));
  const title = text(body.title, 200) || files[0].path.slice(0, 200);
  const author = text(body.author, 120) || "Аноним";
  const cohort = text(body.cohort, 120);
  const publicId = createPublicId();
  const owner = createOwnerToken();
  const userId = getRequestSession(request)?.userId ?? null;

  // ── Запись заявки ──
  let db: Db;
  let submissionId: number;
  let createdAt: Date;
  try {
    db = await getDb();
    await failStaleSubmissions(db);
    const [created] = await db
      .insert(submissions)
      .values({
        publicId,
        title,
        author,
        cohort,
        language,
        sourceKind,
        repoUrl: repoUrl || null,
        status: "analyzing",
        userId,
        ownerTokenHash: owner.hash,
      })
      .returning({ id: submissions.id, createdAt: submissions.createdAt });
    submissionId = created.id;
    createdAt = created.createdAt;
    await db.insert(reviewFiles).values(
      files.map((f) => ({
        submissionId,
        path: f.path,
        language: f.language,
        content: f.content,
        lineCount: f.content.split("\n").length,
      })),
    );
  } catch (error) {
    console.error("[submissions] не удалось сохранить заявку:", error);
    return dbUnavailable();
  }

  // ── Анализ ──
  let report: ReviewReport;
  try {
    report = await analyzeSubmission({ title, language, files, aiConfig, startedAt });
  } catch (error) {
    console.error("[submissions] анализ упал:", error);
    const failure = error instanceof Error ? error.message.slice(0, 500) : "Ошибка анализа";
    await db
      .update(submissions)
      .set({ status: "failed", summary: failure, durationMs: Date.now() - startedAt })
      .where(eq(submissions.id, submissionId))
      .catch((e: unknown) => console.error("[submissions] статус failed не записан:", e));
    const review = buildReviewPayload({
      publicId, title, author, cohort, language, createdAt,
      durationMs: Date.now() - startedAt, files, report: null, failure,
    });
    return NextResponse.json(
      { error: "Анализ завершился с ошибкой", publicId, ownerToken: owner.token, review },
      { status: 500 },
    );
  }

  const durationMs = Date.now() - startedAt;
  try {
    const found = report.sandbox.findings;
    if (found.length > 0) {
      await db.insert(findingsTable).values(
        found.map((f) => ({
          submissionId,
          filePath: f.filePath.slice(0, 400),
          line: f.line,
          endLine: f.endLine ?? null,
          severity: f.severity,
          category: f.category,
          title: f.title.slice(0, 240),
          message: f.message,
          suggestion: f.suggestion ?? null,
          origin: f.origin,
        })),
      );
    }
    await db
      .update(submissions)
      .set({
        status: "completed",
        score: report.score,
        readability: report.readability,
        architecture: report.architecture,
        complexity: report.complexity.slice(0, 48),
        verdict: report.verdict.slice(0, 48),
        summary: report.summary,
        report: report as unknown as Record<string, unknown>,
        engine: report.engine.slice(0, 48),
        durationMs,
        completedAt: new Date(),
      })
      .where(eq(submissions.id, submissionId));
  } catch (error) {
    // Отчёт уже готов — отдаём его, даже если запись результата не удалась.
    console.error("[submissions] результат не сохранён:", error);
  }

  const review = buildReviewPayload({
    publicId, title, author, cohort, language, createdAt, durationMs, files, report,
  });
  return NextResponse.json({
    publicId,
    ownerToken: owner.token,
    score: report.score,
    verdict: report.verdict,
    review,
  });
}
