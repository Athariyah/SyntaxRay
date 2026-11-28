/**
 * СинтексПруф — провайдер YandexGPT (Yandex Cloud Foundation Models).
 * Документация: https://yandex.cloud/ru/docs/foundation-models/concepts/yandexgpt/
 *
 * POST https://llm.api.cloud.yandex.net/foundationModels/v1/completion
 * Authorization: Api-Key <ключ>, x-folder-id: <каталог>.
 */
import type { DirectAIConfig } from "@/lib/ai/direct-config";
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

const ENDPOINT = "https://llm.api.cloud.yandex.net/foundationModels/v1/completion";

const model = (c?: DirectAIConfig) => c?.model?.trim() || process.env.YANDEXGPT_MODEL?.trim() || "yandexgpt";
const folderId = (c?: DirectAIConfig) => c?.folderId?.trim() || process.env.YANDEX_FOLDER_ID?.trim() || undefined;
const apiKey = (c?: DirectAIConfig) =>
  c?.apiKey?.trim() || process.env.YANDEX_API_KEY?.trim() || process.env.YANDEXGPT_API_KEY?.trim() || undefined;

/** Полный modelUri: gpt://<folder>/<model>/latest или заданный напрямую. */
function modelUri(c?: DirectAIConfig): string | null {
  const m = model(c);
  if (m.startsWith("gpt://")) return m;
  const folder = folderId(c);
  return folder ? `gpt://${folder}/${m}/latest` : null;
}

export function isYandexGPTConfigured(config?: DirectAIConfig): boolean {
  return Boolean(apiKey(config) && modelUri(config));
}

export function getYandexGPTModelName(config?: DirectAIConfig): string {
  const uri = modelUri(config);
  return uri ? uri.replace(/^gpt:\/\/[^/]+\//, "yandexgpt/") : `yandexgpt/${model(config)}`;
}

export async function requestYandexGPTReview(req: ProviderRequest): Promise<AIReview> {
  const key = apiKey(req.aiConfig);
  const uri = modelUri(req.aiConfig);
  if (!key || !uri) throw new ProviderError("yandexgpt", "не заданы ключ и Folder ID");

  const headers: Record<string, string> = { "Content-Type": "application/json", Authorization: `Api-Key ${key}` };
  const folder = folderId(req.aiConfig) ?? /^gpt:\/\/([^/]+)\//.exec(uri)?.[1];
  if (folder) headers["x-folder-id"] = folder;

  const json = (await postJson("yandexgpt", ENDPOINT, {
    headers,
    timeoutMs: req.timeoutMs,
    body: JSON.stringify({
      modelUri: uri,
      completionOptions: { stream: false, temperature: 0.25, maxTokens: "8000" },
      messages: [
        { role: "system", text: SYSTEM_PROMPT },
        { role: "user", text: buildUserPrompt(req) },
      ],
    }),
  })) as { result?: { alternatives?: Array<{ message?: { text?: string } }> } };

  const text = json.result?.alternatives?.[0]?.message?.text ?? "";
  if (!text.trim()) throw new ProviderError("yandexgpt", "пустой ответ");
  return normalizeAIResponse(parseJsonBlock(text), req.files, "yandexgpt");
}
