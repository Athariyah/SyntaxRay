/**
 * Проверка пользовательского подключения к нейросети и список доступных моделей.
 *
 * Используются самые дешёвые запросы: списки моделей у GigaChat, Gemini и
 * OpenAI-совместимых API бесплатны; у YandexGPT списка нет, поэтому отправляем
 * минимальный запрос на 1 токен.
 */
import type { DirectAIConfig } from "@/lib/ai/direct-config";
import { missingCredentials } from "@/lib/ai/direct-config";
import { ProviderError, postJson, requestJson } from "@/lib/ai/providers/common";
import { getGeminiModelName } from "@/lib/ai/providers/gemini";
import { listGigachatModels } from "@/lib/ai/providers/gigachat";
import { openAIHeaders } from "@/lib/ai/providers/openai";
import { assertSafeEndpoint, UnsafeUrlError } from "@/lib/server/safe-url";

export interface VerifyResult {
  ok: boolean;
  message: string;
  /** Модели, которые видит ключ (если провайдер умеет их перечислять). */
  models: string[];
}

const TIMEOUT_MS = 12_000;

function explain(error: unknown): string {
  const raw = error instanceof Error ? error.message.replace(/^\[[^\]]+\]\s*/, "") : String(error);
  if (/HTTP 401|HTTP 403|API key not valid|PERMISSION_DENIED|Unauthorized/i.test(raw)) {
    return "Ключ не принят: проверьте, что он скопирован целиком и не отозван.";
  }
  if (/HTTP 404/.test(raw)) return "Сервис ответил «не найдено»: проверьте адрес API или название модели.";
  if (/HTTP 429/.test(raw)) return "Превышен лимит запросов у провайдера. Повторите позже.";
  if (/таймаут/i.test(raw)) return "Сервис не ответил за 12 секунд.";
  if (/НУЦ Минцифры/.test(raw)) return "Сервер не доверяет сертификату Сбера — администратору нужно задать GIGACHAT_CA_CERT.";
  return raw.replace(/\s+/g, " ").slice(0, 220);
}

function withModelCheck(models: string[], wanted: string | undefined, okText: string): VerifyResult {
  const sorted = Array.from(new Set(models)).sort((a, b) => a.localeCompare(b));
  if (wanted && sorted.length > 0 && !sorted.includes(wanted)) {
    return {
      ok: false,
      message: `Ключ работает, но модели «${wanted}» среди доступных нет. Выберите модель из списка.`,
      models: sorted,
    };
  }
  return { ok: true, message: okText, models: sorted };
}

export async function verifyConnection(config: DirectAIConfig): Promise<VerifyResult> {
  const missing = missingCredentials(config);
  if (missing) return { ok: false, message: missing, models: [] };

  try {
    switch (config.provider) {
      case "gigachat": {
        const models = await listGigachatModels(config, TIMEOUT_MS);
        return withModelCheck(models, config.model, "GigaChat принял ключ.");
      }

      case "gemini": {
        const json = (await requestJson("gemini", "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
          method: "GET",
          headers: { "x-goog-api-key": config.apiKey ?? "" },
          timeoutMs: TIMEOUT_MS,
        })) as { models?: Array<{ name?: string; supportedGenerationMethods?: string[] }> };
        const models = (json.models ?? [])
          .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
          .map((m) => (m.name ?? "").replace(/^models\//, ""))
          .filter(Boolean);
        return withModelCheck(models, config.model ? getGeminiModelName(config) : undefined, "Gemini принял ключ.");
      }

      case "yandexgpt": {
        const model = config.model || "yandexgpt";
        const uri = model.startsWith("gpt://") ? model : `gpt://${config.folderId}/${model}/latest`;
        await postJson("yandexgpt", "https://llm.api.cloud.yandex.net/foundationModels/v1/completion", {
          headers: {
            "Content-Type": "application/json",
            Authorization: `Api-Key ${config.apiKey}`,
            ...(config.folderId ? { "x-folder-id": config.folderId } : {}),
          },
          timeoutMs: TIMEOUT_MS,
          body: JSON.stringify({
            modelUri: uri,
            completionOptions: { stream: false, temperature: 0, maxTokens: "1" },
            messages: [{ role: "user", text: "ok" }],
          }),
        });
        return { ok: true, message: `YandexGPT принял ключ, модель ${model} отвечает.`, models: [] };
      }

      case "openai": {
        const base = await assertSafeEndpoint(config.baseUrl ?? "");
        try {
          const json = (await requestJson("openai", `${base}/models`, {
            method: "GET",
            headers: openAIHeaders(config.apiKey),
            timeoutMs: TIMEOUT_MS,
          })) as { data?: Array<{ id?: string }> };
          const models = (json.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === "string");
          return withModelCheck(models, config.model, `Сервис ${new URL(base).host} принял ключ.`);
        } catch (error) {
          // Некоторые совместимые API не отдают /models — проверяем сам чат на 1 токен.
          if (!(error instanceof ProviderError) || !/HTTP 404|HTTP 405/.test(error.message)) throw error;
          await postJson("openai", `${base}/chat/completions`, {
            headers: openAIHeaders(config.apiKey),
            timeoutMs: TIMEOUT_MS,
            body: JSON.stringify({ model: config.model, max_tokens: 1, messages: [{ role: "user", content: "ok" }] }),
          });
          return { ok: true, message: `Модель ${config.model} отвечает.`, models: [] };
        }
      }

      default:
        return { ok: true, message: "Для этого режима ключ не нужен.", models: [] };
    }
  } catch (error) {
    if (error instanceof UnsafeUrlError) return { ok: false, message: error.message, models: [] };
    return { ok: false, message: explain(error), models: [] };
  }
}
