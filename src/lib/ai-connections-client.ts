/**
 * Клиентская часть «Моих нейросетей»: описание провайдеров, пресеты адресов
 * и хранилище подключений в браузере (для тех, кто не вошёл в профиль).
 */
import type { ConnectionProvider } from "@/lib/ai/direct-config";

export type { ConnectionProvider };

export interface ProviderMeta {
  label: string;
  hint: string;
  keyLabel: string;
  keyPlaceholder: string;
  keyOptional?: boolean;
  needsFolder?: boolean;
  needsBaseUrl?: boolean;
  models: string[];
  docs: string;
}

export const PROVIDER_META: Record<ConnectionProvider, ProviderMeta> = {
  gigachat: {
    label: "GigaChat",
    hint: "Ключ авторизации из личного кабинета GigaChat API (Base64) или пара client_id:client_secret.",
    keyLabel: "Ключ авторизации",
    keyPlaceholder: "MDE5Y2…",
    models: ["GigaChat-2", "GigaChat-2-Pro", "GigaChat-2-Max", "GigaChat", "GigaChat-Pro", "GigaChat-Max"],
    docs: "https://developers.sber.ru/docs/ru/gigachat/quickstart/ind-using-api",
  },
  yandexgpt: {
    label: "YandexGPT",
    hint: "API-ключ сервисного аккаунта с ролью ai.languageModels.user и ID каталога Yandex Cloud.",
    keyLabel: "API-ключ Yandex Cloud",
    keyPlaceholder: "AQVN…",
    needsFolder: true,
    models: ["yandexgpt", "yandexgpt-lite", "yandexgpt-32k"],
    docs: "https://yandex.cloud/ru/docs/foundation-models/quickstart/yandexgpt",
  },
  gemini: {
    label: "Gemini",
    hint: "Ключ из Google AI Studio.",
    keyLabel: "API-ключ",
    keyPlaceholder: "AIza…",
    models: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.5-flash-lite"],
    docs: "https://aistudio.google.com/apikey",
  },
  openai: {
    label: "OpenAI-совместимый API",
    hint: "Любой сервис с протоколом OpenAI: OpenAI, DeepSeek, OpenRouter, Mistral, свой сервер vLLM или Ollama.",
    keyLabel: "API-ключ",
    keyPlaceholder: "sk-…",
    keyOptional: true,
    needsBaseUrl: true,
    models: [],
    docs: "https://platform.openai.com/docs/api-reference/chat",
  },
};

export const OPENAI_PRESETS: Array<{ label: string; baseUrl: string; model: string }> = [
  { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "" },
  { label: "Mistral", baseUrl: "https://api.mistral.ai/v1", model: "mistral-small-latest" },
  { label: "Ollama (локально)", baseUrl: "http://localhost:11434/v1", model: "qwen2.5-coder" },
];

export interface ConnectionCheck {
  ok: boolean;
  message: string;
  at: string;
}

export interface ClientConnection {
  id: string;
  name: string;
  provider: ConnectionProvider;
  model: string;
  folderId: string | null;
  baseUrl: string | null;
  keyHint: string | null;
  lastCheck: ConnectionCheck | null;
  /** Где хранится: в профиле (ключ на сервере, зашифрован) или в этом браузере. */
  storage: "account" | "browser";
  /** Только у подключений в браузере. */
  apiKey?: string;
}

/** То, что вводит пользователь в редакторе. */
export interface ConnectionDraft {
  name: string;
  provider: ConnectionProvider;
  model: string;
  apiKey: string;
  folderId: string;
  baseUrl: string;
}

export interface VerifyResult {
  ok: boolean;
  message: string;
  models: string[];
}

export function keyHint(key: string): string | null {
  const v = key.trim();
  if (!v) return null;
  return v.length <= 8 ? "••••" : v.slice(-4);
}

export function describeConnection(c: Pick<ClientConnection, "provider" | "model" | "baseUrl">): string {
  const parts: string[] = [PROVIDER_META[c.provider].label];
  if (c.provider === "openai" && c.baseUrl) {
    try {
      parts[0] = new URL(c.baseUrl).host;
    } catch {
      /* оставляем название провайдера */
    }
  }
  if (c.model) parts.push(c.model);
  return parts.join(" · ");
}

/* ── хранилище в браузере ── */

const LOCAL_KEY = "sp:ai-connections";

export function loadLocalConnections(): ClientConnection[] {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(list)) return [];
    return list
      .filter((c): c is ClientConnection => Boolean(c && typeof c === "object" && typeof (c as ClientConnection).id === "string"))
      .map((c) => ({ ...c, storage: "browser" as const }));
  } catch {
    return [];
  }
}

export function saveLocalConnections(list: ClientConnection[]): void {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(list.filter((c) => c.storage === "browser")));
  } catch {
    /* хранилище недоступно (приватный режим) */
  }
}

export function localConnectionId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `lc_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Конфигурация для API (подключение из браузера передаёт ключ в теле запроса). */
export function draftToConfig(d: ConnectionDraft) {
  return {
    provider: d.provider,
    model: d.model.trim(),
    apiKey: d.apiKey.trim(),
    folderId: d.provider === "yandexgpt" ? d.folderId.trim() : "",
    baseUrl: d.provider === "openai" ? d.baseUrl.trim() : "",
  };
}

export function connectionToDraft(c: ClientConnection): ConnectionDraft {
  return {
    name: c.name,
    provider: c.provider,
    model: c.model,
    apiKey: c.storage === "browser" ? (c.apiKey ?? "") : "",
    folderId: c.folderId ?? "",
    baseUrl: c.baseUrl ?? "",
  };
}

export function emptyDraft(provider: ConnectionProvider = "gigachat"): ConnectionDraft {
  const preset = provider === "openai" ? OPENAI_PRESETS[0] : null;
  return {
    name: provider === "openai" ? "Моя модель" : `Мой ${PROVIDER_META[provider].label}`,
    provider,
    model: preset?.model ?? PROVIDER_META[provider].models[0] ?? "",
    apiKey: "",
    folderId: "",
    baseUrl: preset?.baseUrl ?? "",
  };
}
