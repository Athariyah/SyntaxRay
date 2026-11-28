/**
 * Подключения пользователей к нейросетям, сохранённые в профиле.
 * Ключ хранится зашифрованным и наружу не отдаётся никогда — только подсказка «…3f9a».
 */
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { aiConnections, type AIConnection } from "@/db/schema";
import { isConnectionProvider, type ConnectionProvider, type DirectAIConfig } from "@/lib/ai/direct-config";
import { assertSafeEndpoint, UnsafeUrlError } from "@/lib/server/safe-url";
import { openSecret } from "@/lib/server/secret-box";

export const MAX_CONNECTIONS_PER_USER = 20;

/** То, что видит клиент. */
export interface ConnectionView {
  id: string;
  name: string;
  provider: ConnectionProvider;
  model: string;
  folderId: string | null;
  baseUrl: string | null;
  keyHint: string | null;
  lastCheck: { ok: boolean; message: string; at: string } | null;
}

export function toView(row: AIConnection): ConnectionView {
  return {
    id: row.publicId,
    name: row.name,
    provider: (isConnectionProvider(row.provider) ? row.provider : "openai") as ConnectionProvider,
    model: row.model,
    folderId: row.folderId,
    baseUrl: row.baseUrl,
    keyHint: row.keyHint,
    lastCheck:
      row.lastCheckedAt && row.lastCheckOk !== null
        ? { ok: row.lastCheckOk, message: row.lastCheckMessage ?? "", at: row.lastCheckedAt.toISOString() }
        : null,
  };
}

export function createConnectionId(): string {
  return `ac_${randomBytes(9).toString("base64url").replace(/[-_]/g, "x")}`;
}

export const CONNECTION_ID = /^ac_[A-Za-z0-9]{6,29}$/;

export interface ConnectionInput {
  name: string;
  provider: ConnectionProvider;
  model: string;
  folderId: string | null;
  baseUrl: string | null;
  /** undefined — оставить прежний ключ (при редактировании). */
  apiKey: string | undefined;
}

export class InputError extends Error {}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const MODEL_NAME = /^[\w.:/@+-]{1,160}$/;

/** Проверка ввода. Для openai адрес проверяется на безопасность сразу, чтобы ошибку увидели при сохранении. */
export async function parseConnectionInput(body: unknown, existing?: AIConnection): Promise<ConnectionInput> {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const provider = raw.provider ?? existing?.provider;
  if (!isConnectionProvider(provider)) throw new InputError("Выберите нейросеть: GigaChat, YandexGPT, Gemini или OpenAI-совместимый API.");

  const name = str(raw.name, 80) || existing?.name || "";
  if (!name) throw new InputError("Дайте подключению название, например «Мой GigaChat».");

  const model = "model" in raw ? str(raw.model, 160) : (existing?.model ?? "");
  if (model && !MODEL_NAME.test(model)) throw new InputError("В названии модели допустимы латиница, цифры и символы . : / @ + - _");
  if (provider === "openai" && !model) throw new InputError("Для OpenAI-совместимого API укажите модель.");

  const folderId = provider === "yandexgpt" ? str("folderId" in raw ? raw.folderId : existing?.folderId, 160) || null : null;

  let baseUrl: string | null = null;
  if (provider === "openai") {
    const candidate = str("baseUrl" in raw ? raw.baseUrl : existing?.baseUrl, 300);
    if (!candidate) throw new InputError("Укажите адрес API, например https://api.openai.com/v1");
    try {
      baseUrl = await assertSafeEndpoint(candidate);
    } catch (error) {
      throw new InputError(error instanceof UnsafeUrlError ? error.message : "Недопустимый адрес API.");
    }
  }

  const key = typeof raw.apiKey === "string" ? raw.apiKey.trim().slice(0, 4096) : "";
  const apiKey = key || undefined;
  const hasKey = Boolean(apiKey || existing?.keyCipher);
  if (!hasKey && provider !== "openai") throw new InputError("Вставьте API-ключ.");
  if (provider === "yandexgpt" && !folderId && !model.startsWith("gpt://")) {
    throw new InputError("Для YandexGPT нужен Folder ID каталога Yandex Cloud (или modelUri вида gpt://…).");
  }

  return { name, provider, model, folderId, baseUrl, apiKey };
}

export async function findOwnConnection(db: Db, userId: number, publicId: string): Promise<AIConnection | null> {
  if (!CONNECTION_ID.test(publicId)) return null;
  const [row] = await db
    .select()
    .from(aiConnections)
    .where(and(eq(aiConnections.publicId, publicId), eq(aiConnections.userId, userId)))
    .limit(1);
  return row ?? null;
}

/** Конфигурация для запроса к нейросети. null — ключ не расшифровать (сменился секрет сервера). */
export function connectionConfig(row: AIConnection): DirectAIConfig | null {
  const apiKey = row.keyCipher ? openSecret(row.keyCipher) : undefined;
  if (row.keyCipher && apiKey === null) return null;
  return {
    provider: isConnectionProvider(row.provider) ? row.provider : "openai",
    model: row.model || undefined,
    apiKey: apiKey ?? undefined,
    folderId: row.folderId ?? undefined,
    baseUrl: row.baseUrl ?? undefined,
  };
}
