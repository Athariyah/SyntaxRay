/**
 * Пользовательская конфигурация нейросети для одной проверки: провайдер, модель, ключ.
 *
 * Приходит либо из тела запроса (подключение хранится в браузере пользователя),
 * либо собирается на сервере из сохранённого в профиле подключения (ключ расшифровывается
 * только на время запроса). Ключ не пишется в БД заявки, отчёт и логи и отправляется
 * только выбранному провайдеру (см. lib/ai/providers/index.ts).
 */

export const DIRECT_PROVIDERS = ["auto", "gigachat", "yandexgpt", "gemini", "openai", "heuristic"] as const;
export type DirectAIProviderName = (typeof DIRECT_PROVIDERS)[number];
/** Провайдеры, для которых пользователь может сохранить своё подключение. */
export type ConnectionProvider = Exclude<DirectAIProviderName, "auto" | "heuristic">;
export const CONNECTION_PROVIDERS: readonly ConnectionProvider[] = ["gigachat", "yandexgpt", "gemini", "openai"];

export interface DirectAIConfig {
  provider: DirectAIProviderName;
  model?: string;
  apiKey?: string;
  /** Yandex Cloud: идентификатор каталога. */
  folderId?: string;
  /** OpenAI-совместимый API: адрес, например https://api.deepseek.com/v1. */
  baseUrl?: string;
}

const PROVIDER_SET = new Set<string>(DIRECT_PROVIDERS);

function clean(value: unknown, max = 512): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

export function isConnectionProvider(value: unknown): value is ConnectionProvider {
  return typeof value === "string" && (CONNECTION_PROVIDERS as readonly string[]).includes(value);
}

export function parseDirectAIConfig(value: unknown): DirectAIConfig | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const provider = clean(raw.provider, 32)?.toLowerCase();
  if (!provider || !PROVIDER_SET.has(provider)) return undefined;

  return {
    provider: provider as DirectAIProviderName,
    model: clean(raw.model, 160),
    apiKey: clean(raw.apiKey, 4096),
    folderId: clean(raw.folderId, 160),
    baseUrl: clean(raw.baseUrl, 300)?.replace(/\/+$/, ""),
  };
}

/** Чего не хватает в конфигурации; null — всё заполнено. */
export function missingCredentials(config: DirectAIConfig | undefined): string | null {
  if (!config || config.provider === "auto" || config.provider === "heuristic") return null;
  switch (config.provider) {
    case "yandexgpt":
      return config.apiKey && (config.folderId || config.model?.startsWith("gpt://"))
        ? null
        : "Для YandexGPT укажите API-ключ и Folder ID (или полный modelUri gpt://...).";
    case "openai":
      if (!config.baseUrl) return "Укажите адрес OpenAI-совместимого API, например https://api.openai.com/v1.";
      if (!config.model) return "Укажите название модели.";
      return null;
    default:
      return config.apiKey ? null : "Для выбранной нейросети укажите API-ключ.";
  }
}

export function directConfigHasCredentials(config: DirectAIConfig | undefined): boolean {
  return missingCredentials(config) === null;
}
