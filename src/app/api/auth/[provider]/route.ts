/** GET /api/auth/[provider] — начало входа: state в cookie и редирект к провайдеру. */
import { NextResponse } from "next/server";
import { getAppOrigin, getClientCredentials, getProvider, providerMode } from "@/lib/auth/config";
import { buildAuthorizeUrl, createState, DEMO_CODE, redirectUri, STATE_COOKIE_PREFIX } from "@/lib/auth/oauth";
import { cookieOptions, isSessionSecretConfigured } from "@/lib/auth/jwt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider: name } = await params;
  const origin = getAppOrigin(request);
  const provider = getProvider(name);
  if (!provider) return NextResponse.redirect(`${origin}/login?error=unknown_provider`);
  if (!isSessionSecretConfigured()) return NextResponse.redirect(`${origin}/login?error=no_secret`);

  const mode = providerMode(provider);
  if (mode === "off") return NextResponse.redirect(`${origin}/login?error=provider_off`);

  const state = createState();
  const creds = getClientCredentials(provider);
  const target =
    mode === "oauth" && creds
      ? buildAuthorizeUrl(provider, creds, origin, state)
      : `${redirectUri(origin, provider)}?${new URLSearchParams({ code: DEMO_CODE, state })}`;

  const res = NextResponse.redirect(target);
  res.cookies.set(`${STATE_COOKIE_PREFIX}${provider.name}`, state, cookieOptions(600));
  return res;
}
