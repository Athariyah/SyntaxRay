/**
 * Шифрование API-ключей пользователей перед записью в БД (AES-256-GCM).
 *
 * Ключ шифрования выводится через HKDF из AI_KEYS_SECRET (если задан) или из
 * NEXTAUTH_SECRET. Если секрет сменить, сохранённые ключи перестанут
 * расшифровываться — пользователю нужно будет ввести их заново.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const VERSION = "v1";
const DEV_SECRET = "sinteksproof-dev-only-ai-keys-secret-not-for-production";

function masterSecret(): string | null {
  for (const candidate of [process.env.AI_KEYS_SECRET, process.env.NEXTAUTH_SECRET]) {
    const v = candidate?.trim();
    if (v && v.length >= 32) return v;
  }
  return process.env.NODE_ENV !== "production" ? DEV_SECRET : null;
}

function key(): Buffer | null {
  const secret = masterSecret();
  if (!secret) return null;
  return Buffer.from(hkdfSync("sha256", secret, "sinteksproof", "ai-connection-keys/v1", 32));
}

export function isSecretBoxReady(): boolean {
  return key() !== null;
}

export function sealSecret(plain: string): string {
  const k = key();
  if (!k) throw new Error("Хранение ключей отключено: задайте AI_KEYS_SECRET или NEXTAUTH_SECRET (от 32 символов).");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `${VERSION}:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url")}`;
}

/** null — секрет сменился или запись повреждена. */
export function openSecret(sealed: string | null | undefined): string | null {
  const k = key();
  if (!k || !sealed?.startsWith(`${VERSION}:`)) return null;
  try {
    const raw = Buffer.from(sealed.slice(VERSION.length + 1), "base64url");
    const decipher = createDecipheriv("aes-256-gcm", k, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Последние символы ключа для подписи в интерфейсе: «•••• 3f9a». */
export function secretHint(plain: string | undefined): string | null {
  const v = plain?.trim();
  if (!v) return null;
  return v.length <= 8 ? "••••" : v.slice(-4);
}
