/**
 * POST /api/ai/test — проверить ключ и получить список моделей.
 *
 * Тело: { config } — подключение из браузера (ключ передаётся в запросе),
 *   или { connectionId, config? } — сохранённое в профиле; поля config поверх
 *   сохранённых, пустой apiKey — взять сохранённый. Результат проверки
 *   сохранённого подключения записывается в профиль.
 */
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { aiConnections } from "@/db/schema";
import { getRequestSession } from "@/lib/auth/session";
import { isConnectionProvider, parseDirectAIConfig, type DirectAIConfig } from "@/lib/ai/direct-config";
import { verifyConnection } from "@/lib/ai/verify";
import { clientIp, dbUnavailable, jsonError, rateLimit } from "@/lib/server/http";
import { connectionConfig, findOwnConnection } from "@/lib/server/ai-connections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: Request) {
  const limit = rateLimit(`ai-test:${clientIp(request)}`, 20, 10 * 60_000);
  if (!limit.ok) return jsonError("Слишком много проверок подряд. Подождите несколько минут.", 429);

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object") throw new Error();
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonError("Ожидается JSON", 400);
  }

  const overrides = parseDirectAIConfig(body.config);
  let config: DirectAIConfig | undefined;
  let savedId: number | null = null;

  if (typeof body.connectionId === "string") {
    const session = getRequestSession(request);
    if (!session) return jsonError("Войдите в профиль", 401);
    try {
      const db = await getDb();
      const row = await findOwnConnection(db, session.userId, body.connectionId);
      if (!row) return jsonError("Подключение не найдено", 404);
      const stored = connectionConfig(row);
      if (!stored) return jsonError("Сохранённый ключ не удалось расшифровать — введите его заново.", 409);
      savedId = overrides ? null : row.id; // результат пишем, только если проверяли сохранённое как есть
      if (!overrides) {
        config = stored;
      } else {
        const merged = { ...stored, ...Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== undefined)) };
        // Другой провайдер — сохранённый ключ ему не отправляем.
        if (overrides.provider !== stored.provider && !overrides.apiKey) merged.apiKey = undefined;
        config = merged as DirectAIConfig;
      }
    } catch (error) {
      console.error("[ai-test] БД:", error);
      return dbUnavailable();
    }
  } else {
    config = overrides;
  }

  if (!config || !isConnectionProvider(config.provider)) return jsonError("Выберите нейросеть для проверки", 400);

  const result = await verifyConnection(config);

  if (savedId !== null) {
    try {
      const db = await getDb();
      await db
        .update(aiConnections)
        .set({ lastCheckOk: result.ok, lastCheckMessage: result.message.slice(0, 300), lastCheckedAt: new Date() })
        .where(eq(aiConnections.id, savedId));
    } catch (error) {
      console.warn("[ai-test] результат не сохранён:", error);
    }
  }

  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
