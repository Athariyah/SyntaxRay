import Link from "next/link";
import { ScoreDial } from "@/components/review/score-dial";
import { ReviewWorkspace } from "@/components/review/review-workspace";
import { ExportPanel } from "@/components/review/export-panel";
import { FixChecklist } from "@/components/review/fix-checklist";
import { SimilarityList } from "@/components/review/similarity-list";
import { AIDetectionCard } from "@/components/review/ai-detection-card";
import { isDetectionInsufficient } from "@/lib/ai-detection";
import { languageLabel } from "@/lib/languages";
import type { ReviewContentData } from "@/lib/review-types";
import type { SimilarPair } from "@/lib/similarity";
import { cn } from "@/lib/cn";

const dateFmt = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Moscow",
});

/** Страница ревью — общая для серверного пути (БД) и кэша сессии. */
export function ReviewView({ data, similarPairs }: { data: ReviewContentData; similarPairs: SimilarPair[] }) {
  const criticals = data.findings.filter((f) => f.severity === "critical").length;
  const ai = data.report?.aiDetection ?? null;

  const facts: Array<{ label: string; value: string; tone?: "crit" | "steel" }> = [
    { label: "Вердикт", value: data.verdict ?? (data.status === "failed" ? "Ошибка анализа" : data.status), tone: "steel" },
    { label: "Асимптотика", value: data.complexity ?? "—" },
    { label: "Читаемость", value: data.readability === null ? "—" : `${data.readability}/100` },
    { label: "Архитектура", value: data.architecture === null ? "—" : `${data.architecture}/100` },
    { label: "Замечаний", value: String(data.findings.length) },
    { label: "Критических", value: String(criticals), tone: criticals > 0 ? "crit" : undefined },
  ];
  if (ai) {
    const insufficient = isDetectionInsufficient(ai);
    facts.push({
      label: "ИИ-генерация",
      value: insufficient ? "мало кода" : `${ai.probability}%`,
      tone: !insufficient && ai.level === "high" ? "crit" : undefined,
    });
  }

  const meta = [
    data.author,
    data.cohort,
    data.language === "plaintext" ? null : `Язык: ${languageLabel(data.language)}`,
    dateFmt.format(new Date(data.createdAt)),
    data.durationMs === null
      ? null
      : data.durationMs < 100
        ? "быстрее 0,1 с"
        : `${(data.durationMs / 1000).toFixed(1).replace(".", ",")} с`,
  ].filter(Boolean) as string[];

  return (
    <div className="mx-auto max-w-[1600px] px-4 pb-8 pt-8 sm:px-6">
      <header className="rounded-[1.5rem] border border-silver-deep/70 bg-white/60 p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-8">
          <div className="min-w-[min(100%,18rem)] flex-1">
            <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-sm text-graphite hover:text-ink">
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true">
                <path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Все работы
            </Link>
            <h1 className="mt-3 font-display text-[clamp(1.6rem,3vw,2.4rem)] font-semibold leading-tight tracking-[-0.035em] text-ink break-words hyphens-auto">
              {data.title}
            </h1>
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-graphite">
              {meta.map((m, i) => (
                <li key={`${i}-${m}`}>{m}</li>
              ))}
              <li className="font-mono text-xs leading-5 text-ash">{data.engine}</li>
            </ul>
          </div>
          <ScoreDial score={data.score} />
        </div>

        <dl className="mt-8 flex flex-wrap gap-px overflow-hidden rounded-2xl border border-silver-deep/60 bg-silver-deep/60">
          {facts.map((f, i) => (
            <div key={f.label} className={cn("min-w-0 flex-1 bg-mist/95 px-4 py-3.5", i === 0 ? "grow-[2] basis-[15rem]" : "basis-[9.5rem]")}>
              <dt className="text-xs text-graphite">{f.label}</dt>
              <dd
                className={cn(
                  "mt-1 font-display text-base font-semibold leading-snug break-words hyphens-auto",
                  f.tone === "crit" ? "text-crit" : f.tone === "steel" ? "text-steel" : "text-ink",
                )}
                title={f.value}
              >
                {f.value}
              </dd>
            </div>
          ))}
        </dl>

        {data.status === "failed" && (
          <p role="alert" className="mt-5 rounded-2xl border border-crit/30 bg-crit/[0.07] px-5 py-4 text-sm text-crit">
            Анализ завершился с ошибкой: {data.summary ?? "причина не указана"}. Отправьте код ещё раз или выберите
            другую нейросеть.
          </p>
        )}
      </header>

      <div className="mt-5">
        <ReviewWorkspace files={data.files} findings={data.findings} report={data.report} />
      </div>

      <div className="mt-5 grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-4">
          <ExportPanel
            title={data.title}
            author={data.author}
            publicId={data.publicId}
            score={data.score}
            report={data.report}
            findings={data.findings}
          />
          {ai && <AIDetectionCard report={ai} />}
          {similarPairs.length > 0 && <SimilarityList pairs={similarPairs} />}
        </div>
        <FixChecklist publicId={data.publicId} actionItems={data.report?.actionItems ?? []} findings={data.findings} />
      </div>
    </div>
  );
}
