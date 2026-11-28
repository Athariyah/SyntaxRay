/**
 * GET /api/auth/callback/[provider] — возврат от провайдера.
 *
 * 1. Обязательная проверка state (защита от CSRF-входа).
 * 2. Обмен кода на токен и чтение профиля (или демо-профиль).
 * 3. Поиск пользователя строго по паре provider + id аккаунта. Склейки по email
 *    нет: адрес у разных провайдеров не всегда подтверждён, и склейка позволила бы
 *    захватить чужой профиль.
 * 4. Подписанная cookie сессии и редирект в дашборд.
 */
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, users } from "@/db/schema";
import { getAppOrigin, getClientCredentials, getProvider, providerMode, type OAuthProvider } from "@/lib/auth/config";
import {
  DEMO_CODE,
  demoProfile,
  exchangeCode,
  fetchProfile,
  STATE_COOKIE_PREFIX,
  type OAuthProfile,
} from "@/lib/auth/oauth";
import { cookieOptions, SESSION_COOKIE, SESSION_MAX_AGE, signSession } from "@/lib/auth/jwt";
import { readCookie } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider: name } = await params;
  const origin = getAppOrigin(request);
  const fail = (code: string, provider?: OAuthProvider) => {
    const res = NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(code)}`);
    if (provider) res.cookies.set(`${STATE_COOKIE_PREFIX}${provider.name}`, "", cookieOptions(0));
    return res;
  };

  const provider = getProvider(name);
  if (!provider) return fail("unknown_provider");

  const url = new URL(request.url);
  const providerError = url.searchParams.get("error");
  if (providerError) return fail(providerError === "access_denied" ? "access_denied" : "provider_error", provider);

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expectedState = readCookie(request, `${STATE_COOKIE_PREFIX}${provider.name}`);
  if (!code) return fail("no_code", provider);
  if (!state || !expectedState || state !== expectedState) return fail("state_mismatch", provider);

  let profile: OAuthProfile | null = null;
  const mode = providerMode(provider);
  if (mode === "oauth") {
    const creds = getClientCredentials(provider);
    const token = creds ? await exchangeCode(provider, creds, origin, code) : null;
    if (!token) return fail("token_exchange_failed", provider);
    profile = await fetchProfile(provider, token);
    if (!profile) return fail("userinfo_failed", provider);
  } else if (mode === "demo" && code === DEMO_CODE) {
    profile = demoProfile(provider);
  } else {
    return fail("provider_off", provider);
  }

  let userId: number;
  let displayName = profile.name;
  let image = profile.avatar;
  let email = profile.email;
  try {
    const db = await getDb();
    const [account] = await db
      .select({ id: accounts.id, userId: accounts.userId })
      .from(accounts)
      .where(and(eq(accounts.provider, provider.name), eq(accounts.providerAccountId, profile.id)))
      .limit(1);

    if (account) {
      userId = account.userId;
      const [existing] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!existing) return fail("account_broken", provider);
      displayName = profile.name ?? existing.name;
      image = profile.avatar ?? existing.image;
      email = profile.email ?? existing.email;
      await db
        .update(users)
        .set({ name: displayName, image, email, provider: provider.name, updatedAt: new Date() })
        .where(eq(users.id, userId));
    } else {
      displayName = profile.name ?? `Пользователь ${provider.label}`;
      const [created] = await db
        .insert(users)
        .values({
          email: profile.email,
          name: displayName.slice(0, 120),
          image: profile.avatar,
          provider: provider.name,
          providerAccountId: profile.id.slice(0, 128),
        })
        .returning({ id: users.id });
      userId = created.id;
      await db.insert(accounts).values({
        userId,
        provider: provider.name,
        providerAccountId: profile.id.slice(0, 128),
        scope: provider.scope,
      });
    }
  } catch (error) {
    // Без БД нельзя надёжно сопоставить аккаунт — выдумывать id нельзя.
    console.error("[auth:callback] ошибка БД", error);
    return fail("db_unavailable", provider);
  }

  let token: string;
  try {
    token = signSession({ userId, name: displayName, email, image, provider: provider.name });
  } catch {
    return fail("no_secret", provider);
  }

  const res = NextResponse.redirect(`${origin}/dashboard`);
  res.cookies.set(SESSION_COOKIE, token, cookieOptions(SESSION_MAX_AGE));
  res.cookies.set(`${STATE_COOKIE_PREFIX}${provider.name}`, "", cookieOptions(0));
  return res;
}
