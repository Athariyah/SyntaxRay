/**
 * Право управлять работой (удалять её).
 *
 * Работа принадлежит либо вошедшему пользователю (submissions.user_id), либо
 * владельцу секретного токена, который выдаётся один раз при создании.
 * В БД хранится только SHA-256 от токена.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const OWNER_TOKEN_HEADER = "x-owner-token";

export function createOwnerToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashOwnerToken(token) };
}

export function hashOwnerToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function ownerTokenMatches(token: string | null, storedHash: string | null): boolean {
  if (!token || !storedHash || storedHash.length !== 64) return false;
  const a = Buffer.from(hashOwnerToken(token), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function canManageSubmission(params: {
  sessionUserId: number | null;
  ownerToken: string | null;
  submission: { userId: number | null; ownerTokenHash: string | null };
}): boolean {
  const { sessionUserId, ownerToken, submission } = params;
  if (sessionUserId !== null && submission.userId !== null && sessionUserId === submission.userId) return true;
  return ownerTokenMatches(ownerToken, submission.ownerTokenHash);
}

/** Публичный идентификатор для URL: 12 случайных символов base62-подобного алфавита. */
export function createPublicId(): string {
  return `sr_${randomBytes(9).toString("base64url").replace(/[-_]/g, "x")}`;
}
