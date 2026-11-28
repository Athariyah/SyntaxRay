/**
 * СинтексПруф — единый роутер ИИ-провайдеров.
 *
 *  - AI_PROVIDER=auto (по умолчанию): GigaChat → YandexGPT → Gemini → OpenAI-совместимый, первый настроенный;
 *  - AI_PROVIDER=gigachat | yandexgpt | gemini | heuristic — принудительный выбор;
 *  - AI_FALLBACK=false — не переходить к следующему провайдеру после ошибки.
 *
 * Если пользователь выбрал провайдера в форме и ввёл свой ключ, используется
 * только он: разовый ключ никогда не отправляется другому сервису.
 */
import type { DirectAIConfig } from "@/lib/ai/direct-config";
import type { SandboxReport, SourceFile } from "@/lib/types";
import type { AIReview } from "./common";
import { getGeminiModelName, isGeminiConfigured, requestGeminiReview } from "./gemini";
import { getGigachatModelName, isGigachatConfigured, requestGigachatReview } from "./gigachat";
import { getOpenAIModelName, isOpenAIConfigured, requestOpenAIReview } from "./openai";
import { getYandexGPTModelName, isYandexGPTConfigured, requestYandexGPTReview } from "./yandexgpt";

export type AIProviderName = "gigachat" | "yandexgpt" | "gemini" | "openai" | "heuristic";
type LLMProvider = Exclude<AIProviderName, "heuristic">;

export interface AIProviderStatus {
  provider: AIProviderName;
  configured: boolean;
  model: string;
}

const AUTO_ORDER: LLMProvider[] = ["gigachat", "yandexgpt", "gemini", "openai"];

const REGISTRY: Record<
  LLMProvider,
  {
    configured: (c?: DirectAIConfig) => boolean;
    model: (c?: DirectAIConfig) => string;
    request: typeof requestGeminiReview;
  }
> = {
  gigachat: { configured: isGigachatConfigured, model: getGigachatModelName, request: requestGigachatReview },
  yandexgpt: { configured: isYandexGPTConfigured, model: getYandexGPTModelName, request: requestYandexGPTReview },
  gemini: { configured: isGeminiConfigured, model: getGeminiModelName, request: requestGeminiReview },
  openai: { configured: isOpenAIConfigured, model: getOpenAIModelName, request: requestOpenAIReview },
};

function preferredFromEnv(): "auto" | AIProviderName {
  const raw = (process.env.AI_PROVIDER ?? "auto").trim().toLowerCase();
  if (raw === "yandex") return "yandexgpt";
  if (raw === "gigachat" || raw === "yandexgpt" || raw === "gemini" || raw === "openai" || raw === "heuristic") return raw;
  return "auto";
}

function fallbackAllowed(): boolean {
  const v = (process.env.AI_FALLBACK ?? "true").trim().toLowerCase();
  return v !== "false" && v !== "0" && v !== "no";
}

export function getAvailableProviders(): AIProviderStatus[] {
  return [
    ...AUTO_ORDER.map((p) => ({ provider: p, configured: REGISTRY[p].configured(), model: REGISTRY[p].model() })),
    { provider: "heuristic" as const, configured: true, model: "heuristic-engine" },
  ];
}

/** Какой провайдер ответит на заявку без разовых ключей (для подписи на главной). */
export function getActiveProviderName(): AIProviderName {
  const preferred = preferredFromEnv();
  if (preferred !== "auto") return preferred === "heuristic" || REGISTRY[preferred].configured() ? preferred : "heuristic";
  return AUTO_ORDER.find((p) => REGISTRY[p].configured()) ?? "heuristic";
}

export interface AIResult {
  review: AIReview;
  provider: LLMProvider;
  model: string;
}

/**
 * Ревью через ИИ. null — ИИ не настроен, выбран «без ИИ» или все попытки упали;
 * тогда пайплайн строит отчёт по правилам.
 *
 * @param deadline момент (Date.now()), к которому ответ нужен обязательно.
 */
export async function requestAIReview(params: {
  title: string;
  language: string;
  files: SourceFile[];
  sandbox: SandboxReport;
  aiConfig?: DirectAIConfig;
  deadline: number;
}): Promise<{ result: AIResult | null; attempts: string[] }> {
  const attempts: string[] = [];
  const direct = params.aiConfig && params.aiConfig.provider !== "auto" ? params.aiConfig : undefined;

  if (direct?.provider === "heuristic") return { result: null, attempts: ["выбран анализ без ИИ"] };

  let order: LLMProvider[];
  let fallback: boolean;
  if (direct) {
    order = [direct.provider as LLMProvider];
    fallback = false;
  } else {
    const preferred = preferredFromEnv();
    if (preferred === "heuristic") return { result: null, attempts: ["AI_PROVIDER=heuristic"] };
    order = preferred === "auto" ? AUTO_ORDER : [preferred];
    fallback = fallbackAllowed();
  }

  for (const provider of order) {
    const entry = REGISTRY[provider];
    const config = direct?.provider === provider ? direct : undefined;
    if (!entry.configured(config)) continue;

    const remaining = params.deadline - Date.now();
    if (remaining < 4000) {
      attempts.push(`${provider}: пропущен — не осталось времени`);
      break;
    }
    const model = entry.model(config);
    try {
      const review = await entry.request({ ...params, aiConfig: config, timeoutMs: remaining });
      attempts.push(`${provider}: ответ получен (${model})`);
      return { result: { review, provider, model }, attempts };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[ai] ${provider} не ответил:`, message);
      const detail = message.replace(/^\[[^\]]+\]\s*/, "").replace(/\s+/g, " ").slice(0, 160);
      attempts.push(`${provider}: ошибка — ${detail}`);
      if (!fallback) break;
    }
  }
  if (attempts.length === 0) attempts.push("ни один ИИ-провайдер не настроен");
  return { result: null, attempts };
}
