/** GET / DELETE конкретной заявки по публичному идентификатору. */
import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { getDb, type Db } from "@/db";
import { findings as findingsTable, reviewFiles, submissions } from "@/db/schema";
import { getRequestSession } from "@/lib/auth/session";
import { dbUnavailable, jsonError } from "@/lib/server/http";
import { canManageSubmission, OWNER_TOKEN_HEADER } from "@/lib/server/ownership";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ publicId: string }> };

const PUBLIC_ID = /^sr_[A-Za-z0-9]{6,29}$/;

async function connect(): Promise<Db | null> {
  try {
    return await getDb();
  } catch (error) {
    console.error("[submission] БД недоступна:", error);
    return null;
  }
}

export async function GET(_request: Request, { params }: Params) {
  const { publicId } = await params;
  if (!PUBLIC_ID.test(publicId)) return jsonError("Заявка не найдена", 404);
  const db = await connect();
  if (!db) return dbUnavailable();

  try {
    const [row] = await db.select().from(submissions).where(eq(submissions.publicId, publicId)).limit(1);
    if (!row) return jsonError("Заявка не найдена", 404);

    const [files, issues] = await Promise.all([
      db.select().from(reviewFiles).where(eq(reviewFiles.submissionId, row.id)).orderBy(asc(reviewFiles.path)),
      db.select().from(findingsTable).where(eq(findingsTable.submissionId, row.id)).orderBy(asc(findingsTable.line)),
    ]);

    // Служебные поля (id владельца, хеш токена) наружу не отдаём.
    const { userId: _userId, ownerTokenHash: _hash, ...submission } = row;
    void _userId;
    void _hash;
    return NextResponse.json({ submission, files, findings: issues });
  } catch (error) {
    console.error("[submission] ошибка чтения:", error);
    return dbUnavailable();
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const { publicId } = await params;
  if (!PUBLIC_ID.test(publicId)) return jsonError("Заявка не найдена", 404);
  const db = await connect();
  if (!db) return dbUnavailable();

  try {
    const [row] = await db
      .select({ id: submissions.id, userId: submissions.userId, ownerTokenHash: submissions.ownerTokenHash })
      .from(submissions)
      .where(eq(submissions.publicId, publicId))
      .limit(1);
    if (!row) return jsonError("Заявка не найдена", 404);

    const allowed = canManageSubmission({
      sessionUserId: getRequestSession(request)?.userId ?? null,
      ownerToken: request.headers.get(OWNER_TOKEN_HEADER),
      submission: row,
    });
    if (!allowed) return jsonError("Удалить работу может только её автор: войдите в профиль или используйте браузер, из которого её отправили.", 403);

    await db.delete(submissions).where(eq(submissions.id, row.id));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[submission] ошибка удаления:", error);
    return dbUnavailable();
  }
}
