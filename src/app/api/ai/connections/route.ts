/**
 * GET  /api/ai/connections — подключения текущего пользователя (без ключей).
 * POST /api/ai/connections — сохранить новое подключение; ключ шифруется.
 */
import { NextResponse } from "next/server";
import { asc, count, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { aiConnections } from "@/db/schema";
import { getRequestSession } from "@/lib/auth/session";
import { dbUnavailable, jsonError } from "@/lib/server/http";
import { isSecretBoxReady, sealSecret, secretHint } from "@/lib/server/secret-box";
import {
  createConnectionId,
  InputError,
  MAX_CONNECTIONS_PER_USER,
  parseConnectionInput,
  toView,
} from "@/lib/server/ai-connections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const session = getRequestSession(request);
  if (!session) return jsonError("Войдите, чтобы хранить подключения в профиле", 401);
  try {
    const db = await getDb();
    const rows = await db
      .select()
      .from(aiConnections)
      .where(eq(aiConnections.userId, session.userId))
      .orderBy(asc(aiConnections.createdAt));
    return NextResponse.json({ connections: rows.map(toView), storageReady: isSecretBoxReady() }, { headers: NO_STORE });
  } catch (error) {
    console.error("[ai-connections] чтение:", error);
    return dbUnavailable();
  }
}

export async function POST(request: Request) {
  const session = getRequestSession(request);
  if (!session) return jsonError("Войдите, чтобы хранить подключения в профиле", 401);
  if (!isSecretBoxReady()) return jsonError("Хранение ключей на сервере не настроено (нет секрета шифрования).", 503);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Ожидается JSON", 400);
  }

  let input;
  try {
    input = await parseConnectionInput(body);
  } catch (error) {
    if (error instanceof InputError) return jsonError(error.message, 400);
    throw error;
  }

  try {
    const db = await getDb();
    const [{ n }] = await db.select({ n: count() }).from(aiConnections).where(eq(aiConnections.userId, session.userId));
    if (Number(n) >= MAX_CONNECTIONS_PER_USER) {
      return jsonError(`Можно сохранить до ${MAX_CONNECTIONS_PER_USER} подключений. Удалите лишние.`, 409);
    }
    const [row] = await db
      .insert(aiConnections)
      .values({
        publicId: createConnectionId(),
        userId: session.userId,
        name: input.name,
        provider: input.provider,
        model: input.model,
        folderId: input.folderId,
        baseUrl: input.baseUrl,
        keyCipher: input.apiKey ? sealSecret(input.apiKey) : null,
        keyHint: secretHint(input.apiKey),
      })
      .returning();
    return NextResponse.json({ connection: toView(row) }, { status: 201, headers: NO_STORE });
  } catch (error) {
    console.error("[ai-connections] сохранение:", error);
    return dbUnavailable();
  }
}
