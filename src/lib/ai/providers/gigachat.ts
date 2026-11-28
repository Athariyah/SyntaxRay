/**
 * СинтексПруф — провайдер GigaChat (Сбер).
 * Документация: https://developers.sber.ru/docs/ru/gigachat/api/overview
 *
 * 1. OAuth client credentials: POST {GIGACHAT_AUTH_URL}, Authorization: Basic <ключ авторизации>.
 * 2. Чат: POST {GIGACHAT_BASE_URL}/chat/completions, Authorization: Bearer <access_token>.
 *
 * Серверы Сбера подписаны сертификатом НУЦ Минцифры, которому Node не доверяет
 * по умолчанию. Варианты: NODE_EXTRA_CA_CERTS=/path/russian_trusted_root_ca.pem
 * при запуске процесса или GIGACHAT_CA_CERT (PEM-текст) в окружении.
 * GIGACHAT_TLS_INSECURE=1 отключает проверку — только для локальной отладки.
 */
import { randomUUID } from "node:crypto";
import { request as httpsRequest } from "node:https";
import type { DirectAIConfig } from "@/lib/ai/direct-config";
import {
  buildUserPrompt,
  normalizeAIResponse,
  parseJsonBlock,
  ProviderError,
  SYSTEM_PROMPT,
  type AIReview,
  type ProviderRequest,
} from "./common";

const cachedTokens = new Map<string, { token: string; expiresAt: number }>();

const authUrl = () => process.env.GIGACHAT_AUTH_URL?.trim() || "https://ngw.devices.sberbank.ru:9443/api/v2/oauth";
const baseUrl = () => (process.env.GIGACHAT_BASE_URL?.trim() || "https://gigachat.devices.sberbank.ru/api/v1").replace(/\/+$/, "");
const scope = () => process.env.GIGACHAT_SCOPE?.trim() || "GIGACHAT_API_PERS";

export function getGigachatModelName(config?: DirectAIConfig): string {
  return config?.model?.trim() || process.env.GIGACHAT_MODEL?.trim() || "GigaChat";
}

function buildAuthHeader(config?: DirectAIConfig): string | null {
  const direct = config?.apiKey?.trim();
  if (direct) {
    if (/^Basic\s+/i.test(direct)) return direct;
    if (direct.includes(":")) return `Basic ${Buffer.from(direct).toString("base64")}`;
    return `Basic ${direct}`;
  }
  const authKey = process.env.GIGACHAT_AUTH_KEY?.trim();
  if (authKey) return `Basic ${authKey.replace(/^Basic\s+/i, "")}`;
  const id = process.env.GIGACHAT_CLIENT_ID?.trim();
  const secret = process.env.GIGACHAT_CLIENT_SECRET?.trim();
  if (id && secret) return `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`;
  return null;
}

export function isGigachatConfigured(config?: DirectAIConfig): boolean {
  return buildAuthHeader(config) !== null;
}

/** HTTP-запрос с собственными настройками TLS (через node:https), иначе обычный fetch. */
async function call(
  method: "GET" | "POST",
  url: string,
  headers: Record<string, string>,
  body: string | undefined,
  timeoutMs: number,
): Promise<unknown> {
  const ca = process.env.GIGACHAT_CA_CERT?.trim();
  const insecure = process.env.GIGACHAT_TLS_INSECURE === "1";

  if (!ca && !insecure) {
    let res: Response;
    try {
      res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    } catch (error) {
      const cause = (error as { cause?: { code?: string } })?.cause?.code;
      const hint = cause?.includes("CERT") || cause === "UNABLE_TO_GET_ISSUER_CERT_LOCALLY"
        ? " (нет доверия к сертификату НУЦ Минцифры — задайте GIGACHAT_CA_CERT или NODE_EXTRA_CA_CERTS)"
        : "";
      throw new ProviderError("gigachat", `сеть: ${cause ?? String(error)}${hint}`);
    }
    const text = await res.text();
    if (!res.ok) throw new ProviderError("gigachat", `HTTP ${res.status}: ${text.slice(0, 400)}`);
    try {
      return JSON.parse(text);
    } catch {
      throw new ProviderError("gigachat", "ответ не JSON");
    }
  }

  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method,
        headers: body === undefined ? headers : { ...headers, "Content-Length": Buffer.byteLength(body) },
        ...(ca ? { ca: ca.replace(/\\n/g, "\n") } : {}),
        rejectUnauthorized: !insecure,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          if ((res.statusCode ?? 500) >= 400) {
            reject(new ProviderError("gigachat", `HTTP ${res.statusCode}: ${text.slice(0, 400)}`));
            return;
          }
          try {
            resolve(JSON.parse(text));
          } catch {
            reject(new ProviderError("gigachat", "ответ не JSON"));
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new ProviderError("gigachat", "сеть: таймаут")));
    req.on("error", (e) => reject(e instanceof ProviderError ? e : new ProviderError("gigachat", `сеть: ${e.message}`)));
    req.end(body);
  });
}

async function getAccessToken(authHeader: string, timeoutMs: number): Promise<string> {
  const key = `${authHeader}:${scope()}`;
  const cached = cachedTokens.get(key);
  if (cached && Date.now() < cached.expiresAt - 60_000) return cached.token;

  const data = (await call(
    "POST",
    authUrl(),
    {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      RqUID: randomUUID(),
      Authorization: authHeader,
    },
    new URLSearchParams({ scope: scope() }).toString(),
    Math.min(timeoutMs, 10_000),
  )) as { access_token?: string; expires_at?: number };

  if (!data.access_token) throw new ProviderError("gigachat", "OAuth не вернул access_token");
  // expires_at у GigaChat — миллисекунды Unix-времени; по умолчанию токен живёт 30 минут.
  const expiresAt = typeof data.expires_at === "number" && data.expires_at > Date.now() ? data.expires_at : Date.now() + 30 * 60_000;
  cachedTokens.set(key, { token: data.access_token, expiresAt });
  if (cachedTokens.size > 50) cachedTokens.delete(cachedTokens.keys().next().value as string);
  return data.access_token;
}

export async function requestGigachatReview(req: ProviderRequest): Promise<AIReview> {
  const authHeader = buildAuthHeader(req.aiConfig);
  if (!authHeader) throw new ProviderError("gigachat", "ключ не задан");
  const started = Date.now();
  const token = await getAccessToken(authHeader, req.timeoutMs);

  const json = (await call(
    "POST",
    `${baseUrl()}/chat/completions`,
    { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${token}` },
    JSON.stringify({
      model: getGigachatModelName(req.aiConfig),
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildUserPrompt(req) },
      ],
      temperature: 0.25,
      top_p: 0.9,
      max_tokens: 8192,
      repetition_penalty: 1,
    }),
    Math.max(1000, req.timeoutMs - (Date.now() - started)),
  )) as { choices?: Array<{ message?: { content?: string } }> };

  const text = json.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) throw new ProviderError("gigachat", "пустой ответ");
  return normalizeAIResponse(parseJsonBlock(text), req.files, "gigachat");
}

/** Модели, доступные по ключу: GET /models. Заодно проверяет сам ключ. */
export async function listGigachatModels(config: DirectAIConfig | undefined, timeoutMs: number): Promise<string[]> {
  const authHeader = buildAuthHeader(config);
  if (!authHeader) throw new ProviderError("gigachat", "ключ не задан");
  const token = await getAccessToken(authHeader, timeoutMs);
  const json = (await call(
    "GET",
    `${baseUrl()}/models`,
    { Accept: "application/json", Authorization: `Bearer ${token}` },
    undefined,
    timeoutMs,
  )) as { data?: Array<{ id?: string }> };
  return (json.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === "string");
}
