import type { Metadata } from "next";
import Link from "next/link";
import { count, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { findings, reviewFiles, submissions } from "@/db/schema";
import { SubmissionsTable, type SubmissionRow } from "@/components/dashboard/submissions-table";
import { Analytics, type AnalyticsData } from "@/components/dashboard/analytics";
import { SimilarityList } from "@/components/review/similarity-list";
import { CATEGORY_LABEL } from "@/lib/review-types";
import { topSimilarPairs, type SimilarPair } from "@/lib/similarity";
import { getSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Дашборд" };

const fmt = new Intl.NumberFormat("ru-RU");

export default async function DashboardPage() {
  // Дашборд не должен падать, если БД недоступна.
  let rows: Array<Omit<SubmissionRow, "createdAt" | "mine"> & { createdAt: Date; userId: number | null }> = [];
  let severityRows: Array<{ severity: string; count: number }> = [];
  let categoryRows: Array<{ category: string; count: number }> = [];
  let pairs: SimilarPair[] = [];
  let dbFailed = false;

  try {
    const db = await getDb();
    rows = await db
      .select({
        publicId: submissions.publicId,
        title: submissions.title,
        author: submissions.author,
        cohort: submissions.cohort,
        language: submissions.language,
        sourceKind: submissions.sourceKind,
        status: submissions.status,
        score: submissions.score,
        complexity: submissions.complexity,
        verdict: submissions.verdict,
        engine: submissions.engine,
        createdAt: submissions.createdAt,
        userId: submissions.userId,
        // Агрегаты через LEFT JOIN + GROUP BY по PK (коррелированный
        // подзапрос drizzle квалифицирует неверно).
        findingsCount: count(findings.id),
        criticalCount: sql<number>`count(*) filter (where ${findings.severity} = 'critical')::int`,
      })
      .from(submissions)
      .leftJoin(findings, eq(findings.submissionId, submissions.id))
      .groupBy(submissions.id)
      .orderBy(desc(submissions.createdAt))
      .limit(60);

    [severityRows, categoryRows] = await Promise.all([
      db.select({ severity: findings.severity, count: count() }).from(findings).groupBy(findings.severity),
      db.select({ category: findings.category, count: count() }).from(findings).groupBy(findings.category),
    ]);

    // Антиплагиат по 25 последним завершённым работам.
    const completedIds = rows.filter((r) => r.status === "completed").slice(0, 25).map((r) => r.publicId);
    if (completedIds.length >= 2) {
      const fileRows = await db
        .select({
          publicId: submissions.publicId,
          title: submissions.title,
          author: submissions.author,
          language: submissions.language,
          content: sql<string>`substring(${reviewFiles.content}, 1, 20000)`,
        })
        .from(submissions)
        .innerJoin(reviewFiles, eq(reviewFiles.submissionId, submissions.id))
        .where(inArray(submissions.publicId, completedIds));

      const byId = new Map<string, { publicId: string; title: string; author: string; language: string; contents: string[] }>();
      for (const fr of fileRows) {
        const entry = byId.get(fr.publicId) ?? {
          publicId: fr.publicId,
          title: fr.title,
          author: fr.author,
          language: fr.language,
          contents: [],
        };
        if (entry.contents.length < 25 && fr.content) entry.contents.push(fr.content);
        byId.set(fr.publicId, entry);
      }
      pairs = topSimilarPairs(Array.from(byId.values()), 4, 0.45);
    }
  } catch (error) {
    console.error("[dashboard] БД недоступна:", error);
    dbFailed = true;
  }

  const session = await getSession();
  const serialized: SubmissionRow[] = rows.map(({ userId, ...r }) => ({
    ...r,
    findingsCount: Number(r.findingsCount),
    criticalCount: Number(r.criticalCount),
    createdAt: new Date(r.createdAt).toISOString(),
    mine: session !== null && userId === session.userId,
  }));

  const completed = serialized.filter((r) => r.status === "completed" && r.score !== null);
  const avgScore = completed.length
    ? Math.round(completed.reduce((s, r) => s + (r.score ?? 0), 0) / completed.length)
    : null;
  const totalFindings = serialized.reduce((s, r) => s + r.findingsCount, 0);
  const totalCritical = serialized.reduce((s, r) => s + r.criticalCount, 0);
  const polynomial = serialized.filter((r) => (r.complexity ?? "").includes("^")).length;

  const stats = [
    { label: "Проверок", value: fmt.format(serialized.length), hint: "последние 60 работ" },
    { label: "Средний балл", value: avgScore === null ? "—" : String(avgScore), hint: "по завершённым" },
    { label: "Замечаний", value: fmt.format(totalFindings), hint: `из них критических: ${totalCritical}` },
    { label: "O(N²) и хуже", value: fmt.format(polynomial), hint: "работ с полиномиальной сложностью" },
  ];

  const analytics: AnalyticsData = {
    histogram: (() => {
      const buckets = Array<number>(10).fill(0);
      for (const r of completed) buckets[Math.min(9, Math.floor((r.score ?? 0) / 10))] += 1;
      return buckets;
    })(),
    severity: {
      critical: Number(severityRows.find((r) => r.severity === "critical")?.count ?? 0),
      major: Number(severityRows.find((r) => r.severity === "major")?.count ?? 0),
      minor: Number(severityRows.find((r) => r.severity === "minor")?.count ?? 0),
      info: Number(severityRows.find((r) => r.severity === "info")?.count ?? 0),
    },
    categories: categoryRows
      .map((r) => ({ key: r.category, label: CATEGORY_LABEL[r.category] ?? r.category, count: Number(r.count) }))
      .sort((a, b) => b.count - a.count),
    trend: (() => {
      const byDay = new Map<string, { sum: number; n: number; ts: number }>();
      for (const r of completed) {
        const d = new Date(r.createdAt);
        const key = d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", timeZone: "Europe/Moscow" });
        const entry = byDay.get(key) ?? { sum: 0, n: 0, ts: d.getTime() };
        entry.sum += r.score ?? 0;
        entry.n += 1;
        byDay.set(key, entry);
      }
      return Array.from(byDay.entries())
        .sort((a, b) => a[1].ts - b[1].ts)
        .slice(-14)
        .map(([day, v]) => ({ day, avg: Math.round(v.sum / v.n), n: v.n }));
    })(),
  };

  return (
    <div className="mx-auto max-w-[1240px] px-5 pb-8 pt-10 sm:px-8 sm:pt-14">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="font-display text-[clamp(2rem,4.2vw,3.25rem)] font-semibold leading-[1.04] tracking-[-0.045em] text-ink">
            Дашборд
          </h1>
          <p className="mt-3 max-w-xl text-lg text-graphite">
            Очередь работ, качество группы и пары с подозрительно похожим кодом.
          </p>
        </div>
        <Link href="/new" className="btn btn-md btn-ink">
          Проверить код
        </Link>
      </div>

      {dbFailed && (
        <p role="alert" className="mt-8 rounded-2xl border border-major/30 bg-major/[0.08] px-5 py-4 text-sm text-ink">
          База данных не отвечает, поэтому список пуст. Проверьте DATABASE_URL в настройках деплоя и обновите страницу.
        </p>
      )}

      <dl className="mt-10 grid grid-cols-2 gap-px overflow-hidden rounded-[1.25rem] border border-silver-deep/70 bg-silver-deep/70 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="bg-mist/95 p-6">
            <dt className="text-sm text-graphite">{s.label}</dt>
            <dd className="mt-2 font-display text-4xl font-semibold tracking-[-0.04em] tabular-nums text-ink">{s.value}</dd>
            <dd className="mt-1 text-xs text-ash">{s.hint}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-4">
        <Analytics data={analytics} />
      </div>

      <div className="mt-4 grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <SubmissionsTable rows={serialized} />
        <div className="space-y-4">
          <SimilarityList pairs={pairs} />
          <div className="rounded-[1.25rem] bg-ink p-6 text-white">
            <h2 className="font-display text-base font-semibold">Как читать дашборд</h2>
            <ul className="mt-4 space-y-3 text-sm leading-relaxed text-white/80">
              <li>Гистограмма смещена влево — тема не усвоена, разберите её на занятии.</li>
              <li>Растёт число критических — запретите опасные функции: gets, strcpy без длины, malloc без проверки.</li>
              <li>Пара в антиплагиате выше 70% — откройте обе работы и сравните построчно.</li>
              <li>Тренд вниз — задание оказалось сложнее, скорректируйте дедлайн.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
