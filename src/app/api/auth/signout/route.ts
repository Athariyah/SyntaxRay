/** Выход: удаляет cookie сессии и возвращает на внутреннюю страницу. */
import { NextResponse } from "next/server";
import { getAppOrigin } from "@/lib/auth/config";
import { cookieOptions, SESSION_COOKIE } from "@/lib/auth/jwt";
import { safeRedirectPath } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function signOut(request: Request) {
  const url = new URL(request.url);
  // Только относительные пути: ?callbackUrl=https://evil.example не сработает.
  const next = safeRedirectPath(url.searchParams.get("callbackUrl"), "/");
  const res = NextResponse.redirect(`${getAppOrigin(request)}${next}`, 303);
  res.cookies.set(SESSION_COOKIE, "", cookieOptions(0));
  return res;
}

export const GET = signOut;
export const POST = signOut;
