/**
 * СинтексПруф — любой OpenAI-совместимый API: OpenAI, DeepSeek, OpenRouter, Mistral,
 * Together, vLLM, Ollama и др. Используется POST {baseUrl}/chat/completions.
 *
 * Адрес задаёт пользователь (или OPENAI_BASE_URL на сервере), поэтому перед каждым
 * запросом он проверяется: https и только публичные адреса (lib/server/safe-url.ts).
 */
import type { DirectAIConfig } from "@/lib/ai/direct-config";
import { assertSafeEndpoint } from "@/lib/server/safe-url";
import {
  buildUserPrompt,
  normalizeAIResponse,
  parseJsonBlock,
  postJson,
  ProviderError,
  SYSTEM_PROMPT,
  type AIReview,
  type ProviderRequest,
} from "./common";

const DEFAULT_BASE = "https://api.openai.com/v1";

const baseUrl = (c?: DirectAIConfig) =>
  (c?.provider === "openai" ? c.baseUrl : undefined) || process.env.OPENAI_BASE_URL?.trim() || DEFAULT_BASE;
const apiKey = (c?: DirectAIConfig) =>
  (c?.provider === "openai" ? c.apiKey : undefined) || process.env.OPENAI_API_KEY?.trim() || undefined;
const model = (c?: DirectAIConfig) =>
  (c?.provider === "openai" ? c.model : undefined) || process.env.OPENAI_MODEL?.trim() || undefined;

export function isOpenAIConfigured(config?: DirectAIConfig): boolean {
  if (config?.provider === "openai") return Boolean(config.baseUrl && config.model);
  return Boolean(process.env.OPENAI_API_KEY?.trim() && process.env.OPENAI_MODEL?.trim());
}

export function getOpenAIModelName(config?: DirectAIConfig): string {
  const m = model(config) ?? "model";
  try {
    return `${m} · ${new URL(baseUrl(config)).host}`.slice(0, 48);
  } catch {
    return m.slice(0, 48);
  }
}

export function openAIHeaders(key: string | undefined): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  if (key) h.Authorization = `Bearer ${key}`;
  return h;
}

export async function requestOpenAIReview(req: ProviderRequest): Promise<AIReview> {
  const m = model(req.aiConfig);
  if (!m) throw new ProviderError("openai", "не указана модель");
  let base: string;
  try {
    base = await assertSafeEndpoint(baseUrl(req.aiConfig));
  } catch (error) {
    throw new ProviderError("openai", error instanceof Error ? error.message : "недопустимый адрес");
  }

  const json = (await postJson("openai", `${base}/chat/completions`, {
    headers: openAIHeaders(apiKey(req.aiConfig)),
    timeoutMs: req.timeoutMs,
    body: JSON.stringify({
      model: m,
      temperature: 0.25,
      max_tokens: 8192,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildUserPrompt(req) },
      ],
    }),
  })) as { choices?: Array<{ message?: { content?: string | null } }> };

  const text = json.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) throw new ProviderError("openai", "пустой ответ");
  return normalizeAIResponse(parseJsonBlock(text), req.files, "openai");
}
