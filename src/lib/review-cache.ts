import type { ReviewContentData } from "@/lib/review-types";

const KEY_PREFIX = "sr:review:";

function cacheKey(publicId: string): string {
  return `${KEY_PREFIX}${publicId}`;
}

/**
 * Временное хранилище только что созданного ревью (sessionStorage).
 *
 * На Vercel без DATABASE_URL встроенная PGlite живёт внутри одного
 * инстанса функции: POST /api/submissions пишет в одну песочницу,
 * а страница /review читает из другой (пустой). Чтобы только что
 * запущенное ревью не показывало 404, результат передаём через
 * сессию браузера и показываем его как фолбэк.
 */
export function saveReview(payload: ReviewContentData): void {
  try {
    sessionStorage.setItem(cacheKey(payload.publicId), JSON.stringify(payload));
  } catch {
    /* приватный режим / переполнение — молча пропускаем */
  }
}

export function readReview(publicId: string): ReviewContentData | null {
  try {
    const raw = sessionStorage.getItem(cacheKey(publicId));
    return raw ? (JSON.parse(raw) as ReviewContentData) : null;
  } catch {
    return null;
  }
}

/* ── Токен владельца работы ──
 * Выдаётся сервером один раз при создании работы и позволяет удалить её без входа.
 * Хранится в localStorage этого браузера; на сервере лежит только его хеш.
 */
const OWNER_PREFIX = "sp:owner:";
const OWNER_EVENT = "sp-owner-change";

export function saveOwnerToken(publicId: string, token: string): void {
  try {
    localStorage.setItem(`${OWNER_PREFIX}${publicId}`, token);
    window.dispatchEvent(new Event(OWNER_EVENT));
  } catch {
    /* хранилище недоступно — удалить работу можно будет после входа */
  }
}

export function readOwnerToken(publicId: string): string | null {
  try {
    return localStorage.getItem(`${OWNER_PREFIX}${publicId}`);
  } catch {
    return null;
  }
}

export function forgetOwnerToken(publicId: string): void {
  try {
    localStorage.removeItem(`${OWNER_PREFIX}${publicId}`);
    window.dispatchEvent(new Event(OWNER_EVENT));
  } catch {
    /* нечего чистить */
  }
}

/** Работы, отправленные из этого браузера, — id через запятую (стабильный снимок). */
export function ownedIdsSnapshot(): string {
  try {
    const ids: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(OWNER_PREFIX)) ids.push(key.slice(OWNER_PREFIX.length));
    }
    return ids.sort().join(",");
  } catch {
    return "";
  }
}

export function subscribeOwnedIds(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(OWNER_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(OWNER_EVENT, onChange);
  };
}
