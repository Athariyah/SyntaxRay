/** GET /api/health — живость сервиса и конфигурация (без секретов). */
import { sql } from "drizzle-orm";
import { getDb, isPersistentDatabaseConfigured } from "@/db";
import { getAvailableProviders } from "@/lib/ai/providers";
import { isSessionSecretConfigured } from "@/lib/auth/jwt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let database = false;
  try {
    const db = await getDb();
    await db.execute(sql`select 1`);
    database = true;
  } catch (error) {
    console.error("[health] БД недоступна:", error);
  }

  return Response.json(
    {
      ok: database,
      database: { reachable: database, persistent: isPersistentDatabaseConfigured() },
      ai: getAvailableProviders().map(({ provider, configured }) => ({ provider, configured })),
      sandbox: Boolean(process.env.SANDBOX_API_URL?.trim()),
      auth: { sessionSecret: isSessionSecretConfigured() },
    },
    { status: database ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
