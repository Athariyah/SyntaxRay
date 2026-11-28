/**
 * Общие серверные помощники для API-роутов: ответы с ошибками,
 * чтение cookie, IP клиента и ограничение частоты запросов.
 * Только для сервера — модуль не импортируется из клиентских компонентов.
 */
import { NextResponse } from "next/server";

export function jsonError(message: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export function dbUnavailable() {
  return jsonError(
    "База данных недоступна. Проверьте DATABASE_URL в переменных окружения и повторите запрос.",
    503,
  );
}

/** Значение cookie из заголовка запроса (без зависимости от next/headers). */
export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const value = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
}

/** IP клиента за прокси Vercel / nginx. Нужен только для лимитов, не для доверия. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Простой лимитер «скользящее окно» в памяти процесса.
 * На serverless каждый инстанс считает отдельно, поэтому это защита
 * от случайного флуда, а не строгая квота. Для строгой квоты нужен Redis.
 */
const buckets = new Map<string, number[]>();

export function rateLimit(key: string, limit: number, windowMs: number): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  const hits = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) {
    buckets.set(key, hits);
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((windowMs - (now - hits[0])) / 1000)) };
  }
  hits.push(now);
  buckets.set(key, hits);
  // Не даём карте расти бесконечно.
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (v.every((t) => now - t >= windowMs)) buckets.delete(k);
  }
  return { ok: true, retryAfterSec: 0 };
}

/** Безопасный внутренний путь для редиректа: только относительный, без `//host`. */
export function safeRedirectPath(value: string | null | undefined, fallback = "/"): string {
  if (!value) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  return value;
}
