/** GET /api/auth/providers — способы входа и их режим (oauth | demo | off). */
import { NextResponse } from "next/server";
import { getProviderStatus } from "@/lib/auth/config";
import { isSessionSecretConfigured } from "@/lib/auth/jwt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const ready = isSessionSecretConfigured();
  const providers = getProviderStatus().map((p) => (ready ? p : { ...p, mode: "off" as const }));
  return NextResponse.json({ providers, sessionReady: ready }, { headers: { "Cache-Control": "no-store" } });
}
