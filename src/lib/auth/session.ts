/**
 * СинтексПруф — чтение сессии на сервере.
 */
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { readCookie } from "@/lib/server/http";
import { SESSION_COOKIE, verifySession, type SessionPayload } from "./jwt";

export interface CurrentUser {
  id: number;
  name: string | null;
  email: string | null;
  image: string | null;
  provider: string;
}

/** Сессия из cookies() — для серверных компонентов и роутов без Request. */
export async function getSession(): Promise<SessionPayload | null> {
  const store = await cookies();
  return verifySession(store.get(SESSION_COOKIE)?.value);
}

/** Сессия из конкретного запроса — для API-роутов. */
export function getRequestSession(request: Request): SessionPayload | null {
  return verifySession(readCookie(request, SESSION_COOKIE));
}

/**
 * Текущий пользователь. Если запись удалена из БД — сессия недействительна.
 * Если БД временно недоступна — доверяем подписанным данным из cookie.
 */
export async function getCurrentUser(): Promise<{ user: CurrentUser; expires: Date } | null> {
  const session = await getSession();
  if (!session) return null;
  const fromToken: CurrentUser = {
    id: session.userId,
    name: session.name,
    email: session.email,
    image: session.image,
    provider: session.provider,
  };
  const expires = new Date(session.exp * 1000);

  try {
    const db = await getDb();
    const [row] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (!row) return null;
    return {
      user: { id: row.id, name: row.name, email: row.email, image: row.image, provider: row.provider ?? session.provider },
      expires,
    };
  } catch (error) {
    console.warn("[auth] БД недоступна, используем данные сессии:", error);
    return { user: fromToken, expires };
  }
}
