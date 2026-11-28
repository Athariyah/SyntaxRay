/** GET /api/auth/session — текущий пользователь или null. */
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const current = await getCurrentUser();
  return NextResponse.json(
    current
      ? { user: current.user, session: { expires: current.expires.toISOString() } }
      : { user: null, session: null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
