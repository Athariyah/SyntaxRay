/**
 * PATCH  /api/ai/connections/[id] — изменить подключение (пустой apiKey = оставить прежний).
 * DELETE /api/ai/connections/[id] — удалить подключение вместе с зашифрованным ключом.
 */
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { aiConnections } from "@/db/schema";
import { getRequestSession } from "@/lib/auth/session";
import { dbUnavailable, jsonError } from "@/lib/server/http";
import { sealSecret, secretHint } from "@/lib/server/secret-box";
import { findOwnConnection, InputError, parseConnectionInput, toView } from "@/lib/server/ai-connections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  const session = getRequestSession(request);
  if (!session) return jsonError("Войдите в профиль", 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Ожидается JSON", 400);
  }

  try {
    const db = await getDb();
    const existing = await findOwnConnection(db, session.userId, id);
    if (!existing) return jsonError("Подключение не найдено", 404);

    let input;
    try {
      input = await parseConnectionInput(body, existing);
    } catch (error) {
      if (error instanceof InputError) return jsonError(error.message, 400);
      throw error;
    }
    // Сменили провайдера — старый ключ к новому сервису не подходит.
    const providerChanged = input.provider !== existing.provider;
    if (providerChanged && !input.apiKey && input.provider !== "openai") {
      return jsonError("Для другой нейросети вставьте её API-ключ.", 400);
    }

    const [row] = await db
      .update(aiConnections)
      .set({
        name: input.name,
        provider: input.provider,
        model: input.model,
        folderId: input.folderId,
        baseUrl: input.baseUrl,
        ...(input.apiKey
          ? { keyCipher: sealSecret(input.apiKey), keyHint: secretHint(input.apiKey) }
          : providerChanged
            ? { keyCipher: null, keyHint: null }
            : {}),
        // Настройки изменились — прежний результат проверки больше не актуален.
        lastCheckOk: null,
        lastCheckMessage: null,
        lastCheckedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(aiConnections.id, existing.id))
      .returning();
    return NextResponse.json({ connection: toView(row) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[ai-connections] изменение:", error);
    return dbUnavailable();
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const { id } = await params;
  const session = getRequestSession(request);
  if (!session) return jsonError("Войдите в профиль", 401);
  try {
    const db = await getDb();
    const existing = await findOwnConnection(db, session.userId, id);
    if (!existing) return jsonError("Подключение не найдено", 404);
    await db.delete(aiConnections).where(eq(aiConnections.id, existing.id));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[ai-connections] удаление:", error);
    return dbUnavailable();
  }
}
