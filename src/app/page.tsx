import Link from "next/link";
import { count } from "drizzle-orm";
import { getDb } from "@/db";
import { findings, submissions } from "@/db/schema";
import { getActiveProviderName } from "@/lib/ai/providers";
import {
  ASKS,
  AUDIENCE,
  COMPETITORS,
  CONTACTS,
  MVP_STAGES,
  PARTNERS,
  PILLARS,
  PIPELINE,
  PLANS,
  PROBLEMS,
  TEAM,
} from "@/lib/site-content";
import { HeroScan } from "@/components/landing/hero-scan";
import { LiveDemo } from "@/components/landing/live-demo";
import { RoiCalculator } from "@/components/landing/roi-calculator";
import { MarketRings } from "@/components/landing/market-rings";
import { Roadmap } from "@/components/landing/roadmap";
import { Reveal } from "@/components/ui/reveal";
import { Section, SectionHeading } from "@/components/ui/section";
import { cn } from "@/lib/cn";

export const dynamic = "force-dynamic";

const TOOLCHAIN = ["gcc", "clang-tidy", "cppcheck", "valgrind", "ruff", "radon", "YandexGPT", "GigaChat", "Docker", "PostgreSQL", "GitHub", "GitLab CI"];

const PROVIDER_LABEL: Record<string, string> = {
  gigachat: "GigaChat подключён",
  yandexgpt: "YandexGPT подключён",
  gemini: "Gemini подключён",
  openai: "Нейросеть подключена",
  heuristic: "Работает статический движок без нейросети",
};

const fmt = new Intl.NumberFormat("ru-RU");

export default async function LandingPage() {
  // Статистика не должна ронять главную, если БД недоступна.
  let reviewsDone = 0;
  let issuesFound = 0;
  try {
    const db = await getDb();
    const [[s], [f]] = await Promise.all([
      db.select({ value: count() }).from(submissions),
      db.select({ value: count() }).from(findings),
    ]);
    reviewsDone = s?.value ?? 0;
    issuesFound = f?.value ?? 0;
  } catch (error) {
    console.error("[landing] статистика БД недоступна:", error);
  }
  const provider = getActiveProviderName();

  return (
    <>
      {/* ── Первый экран ─────────────────────────────────── */}
      <section className="mx-auto max-w-[1240px] px-5 pt-8 sm:px-8 sm:pt-12">
        <p
          aria-hidden="true"
          className="chrome-sheen text-chrome select-none font-display text-[min(8.9vw,114px)] font-bold uppercase leading-[0.92] tracking-[-0.05em]"
        >
          СинтексПруф
        </p>

        <div className="mt-10 grid grid-cols-1 items-start gap-12 lg:mt-14 lg:grid-cols-[0.9fr_1.1fr] lg:gap-14">
          <div className="lg:pt-4">
            <p className="inline-flex items-center gap-2 rounded-full border border-silver-deep bg-white/60 px-3 py-1.5 text-xs text-graphite">
              <span
                className={cn("h-1.5 w-1.5 rounded-full", provider === "heuristic" ? "bg-major" : "bg-ok")}
                aria-hidden="true"
              />
              {PROVIDER_LABEL[provider] ?? PROVIDER_LABEL.heuristic}
            </p>
            <h1 className="mt-6 font-display text-[clamp(2.1rem,4.6vw,3.6rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-balance text-ink">
              Рентген для исходного кода
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-graphite text-pretty">
              Платформа автоматизированного анализа и ИИ-ревью. Проверяет алгоритмы, написанные человеком,
              отличает их от фрагментов, сгенерированных нейросетью, и контролирует качество кода до того, как
              он попадёт в продакшен или в зачётку.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link href="/new" className="btn btn-md btn-ink">
                Проверить код
              </Link>
              <Link href="#demo" className="btn btn-md btn-ghost">
                Попробовать без регистрации
              </Link>
            </div>
            {reviewsDone > 0 && (
            <dl className="mt-12 grid max-w-md grid-cols-2 gap-6 border-t border-silver-deep/70 pt-6">
              <div>
                <dt className="text-sm text-graphite">Проверено работ</dt>
                <dd className="mt-1 font-display text-2xl font-semibold tabular-nums text-ink">{fmt.format(reviewsDone)}</dd>
              </div>
              <div>
                <dt className="text-sm text-graphite">Найдено замечаний</dt>
                <dd className="mt-1 font-display text-2xl font-semibold tabular-nums text-ink">{fmt.format(issuesFound)}</dd>
              </div>
            </dl>
            )}
          </div>

          <HeroScan />
        </div>
      </section>

      {/* ── Инструменты: бегущая строка ───────────────────── */}
      <div className="mt-20 overflow-hidden border-y border-film-line bg-film py-4 text-film-dim sm:mt-28" aria-label="Инструменты и нейросети">
        <div className="animate-marquee flex w-max gap-10 pr-10">
          {[...TOOLCHAIN, ...TOOLCHAIN].map((t, i) => (
            <span key={`${t}-${i}`} className="flex items-center gap-10 font-mono text-sm" aria-hidden={i >= TOOLCHAIN.length}>
              {t}
              <span className="h-1.5 w-1.5 rotate-45 bg-brand" aria-hidden="true" />
            </span>
          ))}
        </div>
      </div>

      {/* ── Проблема ──────────────────────────────────────── */}
      <Section id="problem">
        <SectionHeading
          title="Нейросети пишут код быстрее, чем люди успевают его проверять"
          lead="Мы поговорили с преподавателями и тимлидами. Все называют одни и те же три проблемы."
        />
        <div className="mt-14 grid gap-12 md:grid-cols-3 md:gap-0 md:divide-x md:divide-silver-deep/70">
          {PROBLEMS.map((p, i) => (
            <Reveal key={p.title} delay={i * 0.08} className="md:px-8 md:first:pl-0 md:last:pr-0">
              <article>
                <p className="text-brand font-display text-[clamp(2.6rem,5vw,3.75rem)] font-semibold leading-none tracking-[-0.05em]">
                  {p.figure}
                </p>
                <p className="mt-3 text-sm text-graphite md:min-h-10">{p.figureNote}</p>
                <h3 className="mt-8 font-display text-lg font-semibold text-ink">{p.title}</h3>
                <p className="mt-3 leading-relaxed text-graphite">{p.text}</p>
                <blockquote className="mt-5 border-l-2 border-mauve/60 pl-4 text-sm italic leading-relaxed text-graphite">
                  {p.example}
                </blockquote>
              </article>
            </Reveal>
          ))}
        </div>
      </Section>

      {/* ── Решение ───────────────────────────────────────── */}
      <Section id="solution" className="pt-0 sm:pt-0">
        <div className="grid grid-cols-1 gap-12 rounded-[2rem] border border-silver-deep/70 bg-white/55 p-6 sm:p-12 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <SectionHeading
              title="Достоверная проверка, а не ещё один чат-бот"
              lead="Автоматизированная среда верификации исходного кода. Сначала точные правила и инструменты, затем российская нейросеть, которая объясняет каждую проблему."
            />
          </div>
          <ul className="divide-y divide-silver-deep/70">
            {PILLARS.map((p) => (
              <li key={p.title} className="py-7 first:pt-0 last:pb-0">
                <h3 className="font-display text-xl font-semibold leading-snug tracking-[-0.02em] text-ink">{p.title}</h3>
                <p className="mt-3 leading-relaxed text-graphite">{p.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </Section>

      {/* ── Живое демо ────────────────────────────────────── */}
      <Section id="demo" className="pt-0 sm:pt-0">
        <SectionHeading
          title="Сломайте пример и посмотрите на оценку"
          lead="Уберите gets(), освободите память или перепишите поиск дубликатов — балл и замечания пересчитаются сразу."
        />
        <Reveal className="mt-10">
          <LiveDemo />
        </Reveal>
      </Section>

      {/* ── Как это работает ──────────────────────────────── */}
      <Section id="how" className="pt-0 sm:pt-0">
        <SectionHeading title="Четыре шага от файла до отчёта" lead="Полное ревью проекта занимает до минуты." />
        <ol className="relative mt-14 grid gap-10 md:grid-cols-4 md:gap-6">
          <span className="absolute left-0 right-0 top-5 hidden h-px bg-silver-deep md:block" aria-hidden="true" />
          {PIPELINE.map((s, i) => (
            <li key={s.title} className="relative">
              <span className="relative z-10 grid h-10 w-10 place-items-center rounded-full border border-silver-deep bg-pearl font-display text-sm font-semibold text-ink">
                {i + 1}
              </span>
              <h3 className="mt-5 font-display text-lg font-semibold text-ink">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-graphite">{s.text}</p>
            </li>
          ))}
        </ol>
      </Section>

      {/* ── Экономика ─────────────────────────────────────── */}
      <Section id="roi" className="pt-0 sm:pt-0">
        <SectionHeading
          title="Сколько стоит ручное ревью вашей команде"
          lead="По умолчанию — пример из нашего исследования: десять старших разработчиков тратят четверть времени на проверку кода младших."
        />
        <div className="mt-12">
          <RoiCalculator />
        </div>
      </Section>

      {/* ── Конкуренты ────────────────────────────────────── */}
      <Section id="compare" className="pt-0 sm:pt-0">
        <SectionHeading
          title="Чем мы отличаемся от SonarQube, CodeRabbit и Copilot"
          lead="Ставим оценку, ловим заимствования и ИИ-код, работаем на российских нейросетях и на вашем сервере."
        />
        <div className="mt-12 overflow-x-auto rounded-[1.25rem] border border-silver-deep/70 bg-white/45">
          <table className="w-full min-w-[860px] border-collapse text-left text-sm">
            <caption className="sr-only">Сравнение СинтексПруф с конкурентами</caption>
            <thead>
              <tr>
                <th scope="col" className="w-40 p-5 font-normal text-graphite">
                  Критерий
                </th>
                {COMPETITORS.columns.map((c) => (
                  <th
                    key={c.name}
                    scope="col"
                    className={cn("p-5 align-bottom", c.ours && "bg-ink text-white")}
                  >
                    <span className="block font-display text-base font-semibold">{c.name}</span>
                    <span className={cn("mt-1 block text-xs font-normal", c.ours ? "text-white/70" : "text-graphite")}>
                      {c.origin}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {COMPETITORS.rows.map((row) => (
                <tr key={row.criterion} className="border-t border-silver-deep/60">
                  <th scope="row" className="p-5 align-top font-medium text-ink">
                    {row.criterion}
                  </th>
                  {row.values.map((v, i) => (
                    <td
                      key={i}
                      className={cn(
                        "p-5 align-top leading-relaxed",
                        COMPETITORS.columns[i]?.ours ? "bg-ink/[0.94] text-white" : "text-graphite",
                      )}
                    >
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      {/* ── Тарифы ────────────────────────────────────────── */}
      <Section id="pricing" className="pt-0 sm:pt-0">
        <SectionHeading
          title="Бесплатно для старта, по подписке для команд"
          lead="Платят ИТ-команды и кафедры. Тариф «Старт» бесплатный, чтобы преподаватели и разработчики могли попробовать без договора."
        />
        <div className="mt-12 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {PLANS.map((plan) => (
            <article
              key={plan.name}
              className={cn(
                "relative flex flex-col rounded-[1.5rem] p-7",
                plan.featured
                  ? "bg-ink text-white shadow-[0_30px_60px_-30px_rgba(20,22,28,0.7)] xl:-my-3 xl:py-10"
                  : "border border-silver-deep/70 bg-white/55",
              )}
            >
              {plan.featured && (
                <span className="absolute inset-x-7 top-0 h-[3px] rounded-b-full bg-brand" aria-hidden="true" />
              )}
              <h3 className="font-display text-xl font-semibold">{plan.name}</h3>
              <p className={cn("mt-1.5 text-sm", plan.featured ? "text-white/70" : "text-graphite")}>{plan.audience}</p>
              <p className="mt-7 whitespace-nowrap font-display text-[1.65rem] font-semibold leading-none tracking-[-0.03em]">{plan.price}</p>
              <p className={cn("mt-2 min-h-5 text-sm", plan.featured ? "text-white/70" : "text-graphite")}>{plan.period}</p>
              <ul className={cn("mt-7 flex-1 space-y-2.5 text-sm", plan.featured ? "text-white/90" : "text-ink")}>
                {plan.features.map((f) => (
                  <li key={f} className="flex gap-2.5">
                    <svg viewBox="0 0 16 16" className={cn("mt-0.5 h-4 w-4 shrink-0", plan.featured ? "text-[#a9b8f5]" : "text-steel")} aria-hidden="true">
                      <path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    {f}
                  </li>
                ))}
              </ul>
              {plan.name === "On-prem" ? (
                <a
                  href={`mailto:${CONTACTS.email}?subject=${encodeURIComponent("On-prem СинтексПруф")}`}
                  className="btn btn-md btn-ghost mt-8"
                >
                  {plan.cta}
                </a>
              ) : (
                <Link href="/new" className={cn("btn btn-md mt-8", plan.featured ? "btn-brand" : "btn-ghost")}>
                  {plan.cta}
                </Link>
              )}
            </article>
          ))}
        </div>
        <p className="mt-8 max-w-2xl text-sm text-graphite">
          К 2028 году «Команда» должна давать около 85% выручки, «Кафедра» — около 8%, on-prem — около 7%.
        </p>
      </Section>

      {/* ── Рынок и аудитория ─────────────────────────────── */}
      <Section id="market" className="pt-0 sm:pt-0">
        <SectionHeading
          title="Рынок ревью кода в России — 13 миллиардов рублей в год"
          lead="Начинаем с C, C++ и Python в российском облаке. Цель к концу 2028 года — 42,3 млн ₽."
        />
        <div className="mt-14">
          <MarketRings />
        </div>
        <div className="mt-16 grid gap-4 md:grid-cols-2">
          <div className="rounded-[1.5rem] bg-ink p-7 text-white">
            <p className="text-sm text-white/70">В первую очередь</p>
            <p className="mt-2 font-display text-2xl font-semibold">{AUDIENCE.primary.name}</p>
            <ul className="mt-5 space-y-2 text-white/90">
              {AUDIENCE.primary.segments.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-[1.5rem] border border-silver-deep/70 bg-white/55 p-7">
            <p className="text-sm text-graphite">Также заинтересует</p>
            <p className="mt-2 font-display text-2xl font-semibold text-ink">{AUDIENCE.secondary.name}</p>
            <ul className="mt-5 space-y-2 text-ink">
              {AUDIENCE.secondary.segments.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
        </div>
      </Section>

      {/* ── Дорожная карта ────────────────────────────────── */}
      <Section id="roadmap" className="pt-0 sm:pt-0">
        <SectionHeading
          title="От прототипа к серийным продажам"
          lead="Прототип готов, сейчас мы в акселераторе. В период акселерации ориентируемся на уровень готовности технологии 4–6."
        />
        <div className="mt-12">
          <Roadmap />
        </div>

        <h3 className="mt-20 font-display text-xl font-semibold text-ink">План разработки MVP: декабрь 2026 — февраль 2027</h3>
        <ol className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {MVP_STAGES.map((stage, i) => (
            <li key={stage.title} className="flex flex-col rounded-[1.25rem] border border-silver-deep/70 bg-white/55 p-6">
              <div className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-ink font-display text-sm font-semibold text-white">
                  {i + 1}
                </span>
                <span className="text-xs text-graphite">{stage.dates}</span>
              </div>
              <p className="mt-4 font-display font-semibold leading-snug text-ink">{stage.title}</p>
              <ul className="mt-3 flex-1 space-y-1.5 text-sm text-graphite">
                {stage.items.map((it) => (
                  <li key={it}>{it}</li>
                ))}
              </ul>
              <p className="mt-5 rounded-xl bg-ink px-4 py-3 text-sm text-white">
                <span className="block text-xs text-white/60">Результат</span>
                {stage.result}
              </p>
            </li>
          ))}
        </ol>
      </Section>

      {/* ── Команда и партнёры ────────────────────────────── */}
      <Section id="team" className="pt-0 sm:pt-0">
        <div className="grid grid-cols-1 gap-14 lg:grid-cols-[1.2fr_0.8fr]">
          <div>
            <SectionHeading title="Команда из пяти человек" />
            <ul className="mt-10 divide-y divide-silver-deep/70 border-y border-silver-deep/70">
              {TEAM.map((m) => {
                const [last, first] = m.name.split(" ");
                return (
                  <li key={m.name} className="flex items-center gap-5 py-5">
                    <span
                      className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-brand font-display text-sm font-semibold text-white"
                      aria-hidden="true"
                    >
                      {first?.[0]}
                      {last?.[0]}
                    </span>
                    <div className="min-w-0">
                      <p className="font-medium text-ink">{m.name}</p>
                      <p className="mt-0.5 text-sm text-graphite">{m.role}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
          <div>
            <SectionHeading title="Партнёры" />
            <ul className="mt-10 space-y-3">
              {PARTNERS.current.map((p) => (
                <li key={p} className="rounded-2xl border border-silver-deep/70 bg-white/60 px-6 py-5 font-display text-lg font-semibold text-ink">
                  {p}
                </li>
              ))}
              {PARTNERS.prospective.map((p) => (
                <li key={p} className="rounded-2xl border border-dashed border-silver-deep px-6 py-5">
                  <span className="font-display text-lg font-semibold text-ink">{p}</span>
                  <span className="mt-1 block text-sm text-graphite">ведём переговоры</span>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-sm leading-relaxed text-graphite">
              Проект развивается в акселераторе TECHNET Дагестанского государственного университета.
            </p>
          </div>
        </div>
      </Section>

      {/* ── Запрос и контакты ─────────────────────────────── */}
      <Section id="contact" className="pt-0 pb-0 sm:pt-0 sm:pb-0">
        <div className="film relative overflow-hidden p-7 sm:p-12">
          <div
            className="pointer-events-none absolute -right-40 -top-40 h-[28rem] w-[28rem] rounded-full bg-[radial-gradient(circle,rgba(79,104,174,0.35),transparent_65%)]"
            aria-hidden="true"
          />
          <div className="relative grid grid-cols-1 gap-12 lg:grid-cols-2">
            <div>
              <h2 className="font-display text-[clamp(1.75rem,3.4vw,2.6rem)] font-semibold leading-[1.08] tracking-[-0.035em] text-film-text text-balance">
                Ищем команды и кафедры для пилота
              </h2>
              <ol className="mt-8 space-y-5">
                {ASKS.map((a, i) => (
                  <li key={a.title} className="flex gap-4">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-film-line font-display text-sm text-film-text">
                      {i + 1}
                    </span>
                    <div>
                      <p className="font-medium text-film-text">{a.title}</p>
                      <p className="mt-1 text-sm leading-relaxed text-film-dim">{a.text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <div className="flex h-fit flex-col gap-8 rounded-[1.25rem] border border-film-line bg-film-2/70 p-7">
              <div>
                <p className="text-sm text-film-dim">Руководитель проекта</p>
                <p className="mt-1 font-display text-xl font-semibold text-film-text">{CONTACTS.person}</p>
                <div className="mt-6 space-y-2 text-film-text">
                  <a href={`mailto:${CONTACTS.email}`} className="block text-lg underline decoration-film-line underline-offset-4 hover:decoration-film-text">
                    {CONTACTS.email}
                  </a>
                  <a href={`tel:${CONTACTS.phoneHref}`} className="block text-lg underline decoration-film-line underline-offset-4 hover:decoration-film-text">
                    {CONTACTS.phone}
                  </a>
                </div>
              </div>
              <div className="flex flex-wrap gap-3">
                <a href={`mailto:${CONTACTS.email}?subject=${encodeURIComponent("Пилот СинтексПруф")}`} className="btn btn-md btn-brand">
                  Предложить пилот
                </a>
                <Link href="/new" className="btn btn-md btn-film">
                  Проверить код
                </Link>
              </div>
            </div>
          </div>
        </div>
      </Section>
    </>
  );
}
