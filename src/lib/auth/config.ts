/**
 * СинтексПруф — конфигурация OAuth-провайдеров: Яндекс ID, VK ID, MAX, Госуслуги.
 *
 * У каждого провайдера три режима:
 *  - "oauth" — заданы CLIENT_ID и CLIENT_SECRET, вход идёт через настоящий сервис;
 *  - "demo"  — ключей нет, но демо-вход разрешён (локальная разработка или
 *              AUTH_DEMO_MODE=1): создаётся тестовый профиль без внешних запросов;
 *  - "off"   — ключей нет и демо запрещено (production по умолчанию).
 */

export type ProviderName = "yandex" | "vk" | "max" | "gosuslugi";
export type ProviderMode = "oauth" | "demo" | "off";

export interface OAuthProvider {
  name: ProviderName;
  label: string;
  color: string;
  authorizeUrl: string;
  tokenUrl: string;
  userInfoUrl: string;
  scope: string;
  clientIdEnv: string;
  clientSecretEnv: string;
}

const PROVIDERS: Record<ProviderName, OAuthProvider> = {
  yandex: {
    name: "yandex",
    label: "Яндекс ID",
    color: "#FC3F1D",
    authorizeUrl: "https://oauth.yandex.ru/authorize",
    tokenUrl: "https://oauth.yandex.ru/token",
    userInfoUrl: "https://login.yandex.ru/info?format=json",
    scope: "login:email login:info login:avatar",
    clientIdEnv: "YANDEX_CLIENT_ID",
    clientSecretEnv: "YANDEX_CLIENT_SECRET",
  },
  vk: {
    name: "vk",
    label: "VK ID",
    color: "#0077FF",
    authorizeUrl: "https://oauth.vk.com/authorize",
    tokenUrl: "https://oauth.vk.com/access_token",
    userInfoUrl: "https://api.vk.com/method/users.get",
    scope: "email",
    clientIdEnv: "VK_CLIENT_ID",
    clientSecretEnv: "VK_CLIENT_SECRET",
  },
  max: {
    name: "max",
    label: "MAX",
    color: "#4A90E2",
    // Адреса MAX выдаются партнёрам, поэтому задаются через окружение.
    authorizeUrl: process.env.MAX_AUTHORIZE_URL?.trim() || "https://oauth.max.ru/authorize",
    tokenUrl: process.env.MAX_TOKEN_URL?.trim() || "https://oauth.max.ru/token",
    userInfoUrl: process.env.MAX_USERINFO_URL?.trim() || "https://oauth.max.ru/userinfo",
    scope: process.env.MAX_SCOPE?.trim() || "profile",
    clientIdEnv: "MAX_CLIENT_ID",
    clientSecretEnv: "MAX_CLIENT_SECRET",
  },
  gosuslugi: {
    name: "gosuslugi",
    label: "Госуслуги",
    color: "#0D4CD3",
    // Боевая ЕСИА требует подписи запросов ГОСТ-сертификатом. Укажите здесь адреса
    // шлюза, который выполняет подпись и говорит на стандартном OAuth 2.0.
    authorizeUrl:
      process.env.GOSUSLUGI_AUTHORIZE_URL?.trim() || "https://esia.gosuslugi.ru/aas/oauth2/v2/ac",
    tokenUrl: process.env.GOSUSLUGI_TOKEN_URL?.trim() || "https://esia.gosuslugi.ru/aas/oauth2/v3/te",
    // {oid} подставляется из access_token (claim urn:esia:sbj_id).
    userInfoUrl: process.env.GOSUSLUGI_USERINFO_URL?.trim() || "https://esia.gosuslugi.ru/rs/prns/{oid}",
    scope: process.env.GOSUSLUGI_SCOPE?.trim() || "openid fullname email",
    clientIdEnv: "GOSUSLUGI_CLIENT_ID",
    clientSecretEnv: "GOSUSLUGI_CLIENT_SECRET",
  },
};

/** Порядок вывода на странице входа. */
const ORDER: ProviderName[] = ["gosuslugi", "yandex", "vk", "max"];

export function getProvider(name: string): OAuthProvider | null {
  return Object.hasOwn(PROVIDERS, name) ? PROVIDERS[name as ProviderName] : null;
}

export function getClientCredentials(provider: OAuthProvider): { clientId: string; clientSecret: string } | null {
  const clientId = process.env[provider.clientIdEnv]?.trim();
  const clientSecret = process.env[provider.clientSecretEnv]?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** Разрешён ли демо-вход для провайдеров без ключей. */
export function isDemoAllowed(): boolean {
  const flag = process.env.AUTH_DEMO_MODE?.trim().toLowerCase();
  if (flag === "1" || flag === "true") return true;
  if (flag === "0" || flag === "false") return false;
  return process.env.NODE_ENV !== "production";
}

export function providerMode(provider: OAuthProvider): ProviderMode {
  if (getClientCredentials(provider)) return "oauth";
  return isDemoAllowed() ? "demo" : "off";
}

export interface ProviderStatus {
  name: ProviderName;
  label: string;
  color: string;
  mode: ProviderMode;
}

export function getProviderStatus(): ProviderStatus[] {
  return ORDER.map((name) => {
    const p = PROVIDERS[name];
    return { name: p.name, label: p.label, color: p.color, mode: providerMode(p) };
  });
}

/**
 * Публичный адрес приложения для redirect_uri. NEXTAUTH_URL (или APP_URL) важнее,
 * иначе берём origin текущего запроса — так вход работает и на preview-доменах,
 * где cookie с state выставлена на том же хосте.
 */
export function getAppOrigin(request: Request): string {
  const explicit = (process.env.NEXTAUTH_URL || process.env.APP_URL)?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  return new URL(request.url).origin;
}
