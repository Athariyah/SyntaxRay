/**
 * СинтексПруф — подписанная сессия в cookie (JWT HS256) без внешних зависимостей.
 *
 * Секрет берётся из NEXTAUTH_SECRET (≥ 32 символов). В разработке допускается
 * фиксированный dev-секрет, в production без секрета сессии не выдаются и не
 * принимаются — иначе любой мог бы подделать cookie известным ключом.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "sinteksproof_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 дней

const DEV_SECRET = "sinteksproof-dev-only-secret-not-for-production-use";

export interface SessionPayload {
  userId: number;
  name: string | null;
  email: string | null;
  image: string | null;
  provider: string;
  /** Секунды с начала эпохи. */
  iat: number;
  exp: number;
}

export class SessionSecretError extends Error {
  constructor() {
    super("NEXTAUTH_SECRET не задан или короче 32 символов — вход отключён.");
    this.name = "SessionSecretError";
  }
}

/** Секрет подписи или null, если в production он не настроен. */
function getSecret(): string | null {
  const secret = process.env.NEXTAUTH_SECRET?.trim();
  if (secret && secret.length >= 32) return secret;
  if (process.env.NODE_ENV !== "production") return DEV_SECRET;
  return null;
}

export function isSessionSecretConfigured(): boolean {
  return getSecret() !== null;
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function sign(data: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(data).digest();
}

const HEADER = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));

export function signSession(
  payload: Omit<SessionPayload, "iat" | "exp">,
  maxAgeSec = SESSION_MAX_AGE,
): string {
  const secret = getSecret();
  if (!secret) throw new SessionSecretError();
  const now = Math.floor(Date.now() / 1000);
  const body = b64url(JSON.stringify({ ...payload, iat: now, exp: now + maxAgeSec } satisfies SessionPayload));
  const data = `${HEADER}.${body}`;
  return `${data}.${b64url(sign(data, secret))}`;
}

export function verifySession(token: string | null | undefined): SessionPayload | null {
  if (!token) return null;
  const secret = getSecret();
  if (!secret) return null;

  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, signature] = parts;
  // Принимаем ровно наш заголовок: защита от подмены алгоритма.
  if (header !== HEADER) return null;

  const expected = sign(`${header}.${body}`, secret);
  let given: Buffer;
  try {
    given = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<SessionPayload>;
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.userId !== "number" || !Number.isInteger(payload.userId) || payload.userId <= 0) return null;
    if (typeof payload.exp !== "number" || payload.exp <= now) return null;
    return {
      userId: payload.userId,
      name: typeof payload.name === "string" ? payload.name : null,
      email: typeof payload.email === "string" ? payload.email : null,
      image: typeof payload.image === "string" ? payload.image : null,
      provider: typeof payload.provider === "string" ? payload.provider : "unknown",
      iat: typeof payload.iat === "number" ? payload.iat : now,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

/** Общие параметры cookie сессии и служебных cookie входа. */
export function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}
