/**
 * СинтексПруф — OAuth 2.0 (authorization code) для Яндекс ID, VK ID, MAX и Госуслуг.
 *
 * Секрет клиента передаётся только сервер-сервер при обмене кода на токен
 * и никогда не попадает в URL браузера. Токены провайдера используются один раз
 * для чтения профиля и не сохраняются.
 */
import { randomBytes } from "node:crypto";
import type { OAuthProvider } from "./config";

export interface OAuthProfile {
  id: string;
  email: string | null;
  name: string | null;
  avatar: string | null;
}

interface TokenResult {
  accessToken: string;
  /** VK отдаёт email вместе с токеном, а не в профиле. */
  email: string | null;
}

interface Credentials {
  clientId: string;
  clientSecret: string;
}

const TIMEOUT_MS = 10_000;
const VK_API_VERSION = "5.199";

export const STATE_COOKIE_PREFIX = "sp_oauth_state_";
export const DEMO_CODE = "demo";

export function createState(): string {
  return randomBytes(24).toString("base64url");
}

export function redirectUri(origin: string, provider: OAuthProvider): string {
  return `${origin}/api/auth/callback/${provider.name}`;
}

export function buildAuthorizeUrl(provider: OAuthProvider, creds: Credentials, origin: string, state: string): string {
  const url = new URL(provider.authorizeUrl);
  const params: Record<string, string> = {
    response_type: "code",
    client_id: creds.clientId,
    redirect_uri: redirectUri(origin, provider),
    scope: provider.scope,
    state,
  };
  if (provider.name === "vk") {
    params.v = VK_API_VERSION;
    params.display = "page";
  }
  if (provider.name === "gosuslugi") params.access_type = "online";
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

async function fetchJson(url: string, init?: RequestInit): Promise<Record<string, unknown> | null> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  const text = await res.text();
  if (!res.ok) {
    console.error(`[oauth] ${new URL(url).host} HTTP ${res.status}: ${text.slice(0, 300)}`);
    return null;
  }
  try {
    const data = JSON.parse(text) as unknown;
    return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  } catch {
    console.error(`[oauth] ${new URL(url).host}: ответ не JSON`);
    return null;
  }
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

export async function exchangeCode(
  provider: OAuthProvider,
  creds: Credentials,
  origin: string,
  code: string,
): Promise<TokenResult | null> {
  try {
    if (provider.name === "vk") {
      const query = new URLSearchParams({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        redirect_uri: redirectUri(origin, provider),
        code,
      });
      const data = await fetchJson(`${provider.tokenUrl}?${query}`);
      const accessToken = str(data?.access_token);
      return accessToken ? { accessToken, email: str(data?.email) } : null;
    }

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      redirect_uri: redirectUri(origin, provider),
    });
    const data = await fetchJson(provider.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: body.toString(),
    });
    const accessToken = str(data?.access_token);
    return accessToken ? { accessToken, email: null } : null;
  } catch (error) {
    console.error(`[oauth:${provider.name}] обмен кода не удался`, error);
    return null;
  }
}

/** Claims из JWT без проверки подписи — только чтобы узнать oid ЕСИА для запроса профиля. */
function unverifiedClaims(token: string): Record<string, unknown> {
  try {
    const part = token.split(".")[1];
    return part ? (JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function fetchProfile(provider: OAuthProvider, token: TokenResult): Promise<OAuthProfile | null> {
  try {
    if (provider.name === "yandex") {
      const d = await fetchJson(provider.userInfoUrl, { headers: { Authorization: `OAuth ${token.accessToken}` } });
      const id = str(d?.id) ?? (typeof d?.id === "number" ? String(d.id) : null);
      if (!d || !id) return null;
      const avatarId = str(d.default_avatar_id);
      return {
        id,
        email: str(d.default_email),
        name: str(d.display_name) ?? str(d.real_name) ?? str(d.login),
        avatar: avatarId && d.is_avatar_empty !== true ? `https://avatars.yandex.net/get-yapic/${avatarId}/islands-200` : null,
      };
    }

    if (provider.name === "vk") {
      const query = new URLSearchParams({ access_token: token.accessToken, v: VK_API_VERSION, fields: "photo_200" });
      const d = await fetchJson(`${provider.userInfoUrl}?${query}`);
      const list = Array.isArray(d?.response) ? (d.response as Array<Record<string, unknown>>) : [];
      const u = list[0];
      if (!u || typeof u.id !== "number") return null;
      const name = [str(u.first_name), str(u.last_name)].filter(Boolean).join(" ");
      return { id: String(u.id), email: token.email, name: name || null, avatar: str(u.photo_200) };
    }

    let url = provider.userInfoUrl;
    if (url.includes("{oid}")) {
      const claims = unverifiedClaims(token.accessToken);
      const oid = claims["urn:esia:sbj_id"] ?? claims.sub;
      if (oid === undefined || oid === null) return null;
      url = url.replace("{oid}", encodeURIComponent(String(oid)));
    }
    const d = await fetchJson(url, { headers: { Authorization: `Bearer ${token.accessToken}`, Accept: "application/json" } });
    if (!d) return null;
    const rawId = d.sub ?? d.id ?? d.oid ?? d.user_id;
    const id = typeof rawId === "number" ? String(rawId) : str(rawId);
    if (!id) return null;
    const fullName =
      str(d.name) ??
      str(d.fullname) ??
      ([str(d.lastName), str(d.firstName), str(d.middleName)].filter(Boolean).join(" ") || null);
    return { id, email: str(d.email), name: fullName, avatar: str(d.picture) ?? str(d.avatar) };
  } catch (error) {
    console.error(`[oauth:${provider.name}] профиль не получен`, error);
    return null;
  }
}

/** Тестовый профиль для демо-режима (без обращения к внешним сервисам). */
export function demoProfile(provider: OAuthProvider): OAuthProfile {
  return {
    id: `demo-${provider.name}`,
    email: null,
    name: `Демо-пользователь (${provider.label})`,
    avatar: null,
  };
}
