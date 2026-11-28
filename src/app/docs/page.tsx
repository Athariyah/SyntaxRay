import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "Документация" };

const TOC = [
  { id: "architecture", label: "Архитектура" },
  { id: "stack", label: "Стек" },
  { id: "structure", label: "Структура проекта" },
  { id: "env", label: "Переменные окружения" },
  { id: "run", label: "Запуск и деплой" },
  { id: "contract", label: "Контракт песочницы" },
  { id: "security", label: "Безопасность" },
];

const STACK = [
  { title: "Фронтенд", items: ["Next.js 16, App Router", "React 19, Tailwind CSS 4", "Framer Motion, Monaco Editor", "Развёрнут на Vercel"] },
  { title: "Бэкенд", items: ["API-роуты Next.js (Node.js)", "Песочница: Python, FastAPI, Docker без сети", "gcc/g++, cppcheck, ruff, radon"] },
  { title: "Данные и ИИ", items: ["PostgreSQL и Drizzle ORM", "YandexGPT и GigaChat", "Gemini как запасной вариант", "Вход: Госуслуги, Яндекс, VK, MAX"] },
];

const ENV_VARS: Array<[string, string, string]> = [
  ["DATABASE_URL", "Строка подключения PostgreSQL (Neon, Supabase, Vercel Postgres). Без неё данные живут во встроенной PGlite до перезапуска.", "для продакшена"],
  ["AI_PROVIDER, AI_FALLBACK", "auto, gigachat, yandexgpt, gemini или heuristic. В режиме auto: GigaChat, затем YandexGPT, затем Gemini. AI_FALLBACK=false запрещает переход к следующему после ошибки.", "необязательно"],
  ["GIGACHAT_AUTH_KEY или GIGACHAT_CLIENT_ID + _SECRET", "Ключи GigaChat, GIGACHAT_SCOPE=GIGACHAT_API_PERS. Серверы Сбера подписаны НУЦ Минцифры: укажите GIGACHAT_CA_CERT (PEM) или NODE_EXTRA_CA_CERTS.", "необязательно"],
  ["YANDEX_API_KEY, YANDEX_FOLDER_ID", "Yandex Cloud Foundation Models, модель задаёт YANDEXGPT_MODEL.", "необязательно"],
  ["GEMINI_API_KEY, GEMINI_MODEL", "Запасной провайдер, если российские не настроены.", "необязательно"],
  ["OPENAI_BASE_URL, OPENAI_API_KEY, OPENAI_MODEL", "Любой OpenAI-совместимый API как серверная нейросеть: OpenAI, DeepSeek, OpenRouter, Mistral, vLLM.", "необязательно"],
  ["AI_KEYS_SECRET", "Секрет шифрования ключей, которые пользователи сохраняют в профиле («Мои нейросети»). По умолчанию — NEXTAUTH_SECRET.", "необязательно"],
  ["AI_ALLOW_PRIVATE_ENDPOINTS", "1 — разрешить пользовательские адреса во внутренней сети и http (локальная Ollama). В продакшене выключено.", "необязательно"],
  ["NEXTAUTH_SECRET", "Секрет подписи сессий, от 32 символов. В продакшене без него вход отключён.", "для входа"],
  ["NEXTAUTH_URL", "Публичный адрес приложения для redirect_uri. Если не задан, берётся адрес текущего запроса.", "для OAuth"],
  ["YANDEX_CLIENT_ID, VK_CLIENT_ID, MAX_CLIENT_ID, GOSUSLUGI_CLIENT_ID", "OAuth-приложения провайдеров и их секреты (…_CLIENT_SECRET). Провайдер без ключей показан как «не подключён».", "для входа"],
  ["AUTH_DEMO_MODE", "1 — демо-вход для провайдеров без ключей (тестовый профиль). Локально включён по умолчанию, в продакшене выключен.", "для показа"],
  ["SANDBOX_API_URL, SANDBOX_API_TOKEN", "Адрес и токен FastAPI-раннера. Его находки (gcc, cppcheck, ruff) дополняют встроенный движок.", "необязательно"],
  ["SUBMISSIONS_PER_10_MIN", "Сколько проверок можно отправить с одного IP за 10 минут, по умолчанию 30.", "необязательно"],
  ["GITHUB_TOKEN", "Повышает лимит GitHub API с 60 до 5000 запросов в час.", "необязательно"],
];

const TREE = `sinteksproof/
├─ src/
│  ├─ app/
│  │  ├─ page.tsx                 главная
│  │  ├─ new/                     отправка кода
│  │  ├─ review/[publicId]/       ревью в Monaco Editor
│  │  ├─ dashboard/               дашборд и ведомость
│  │  ├─ login/  docs/
│  │  └─ api/                     auth, submissions, health
│  ├─ components/
│  │  ├─ brand/                   логотип
│  │  ├─ site/                    шапка, подвал, меню входа
│  │  ├─ landing/                 сканер, живое демо, калькулятор
│  │  ├─ submit/  review/  dashboard/  auth/  ui/
│  ├─ lib/
│  │  ├─ analyzer/                статический движок и пайплайн
│  │  ├─ ai/                      промпт и провайдеры
│  │  ├─ auth/                    OAuth и сессии
│  │  └─ site-content.ts          тексты и цифры главной
│  └─ db/                         схема Drizzle
├─ backend/                       FastAPI и Docker-песочница
├─ docker-compose.yml
└─ .env.example`;

const RUN: Array<{ title: string; code: string }> = [
  {
    title: "Локально",
    code: `cp .env.example .env.local
npm install
npm run dev              # http://localhost:3000
# без DATABASE_URL поднимется встроенная PGlite`,
  },
  {
    title: "Бэкенд и песочница",
    code: `docker build -t sinteksproof/sandbox:latest -f backend/sandbox.Dockerfile backend
docker compose up --build
curl http://localhost:8000/health`,
  },
  {
    title: "Vercel",
    code: `vercel link
vercel env add DATABASE_URL production
vercel env add GIGACHAT_AUTH_KEY production   # или YANDEX_API_KEY
vercel --prod
# лимит функции ревью — 60 с (maxDuration в api/submissions)`,
  },
];

export default function DocsPage() {
  return (
    <div className="mx-auto max-w-[1240px] px-5 pb-8 pt-10 sm:px-8 sm:pt-14">
      <h1 className="font-display text-[clamp(2rem,4.2vw,3.25rem)] font-semibold leading-[1.04] tracking-[-0.045em] text-ink">
        Документация
      </h1>
      <p className="mt-4 max-w-2xl text-lg leading-relaxed text-graphite">
        Как устроен СинтексПруф, какие переменные окружения нужны и как развернуть платформу у себя.
      </p>

      <div className="mt-12 grid grid-cols-1 gap-12 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="Содержание" className="lg:sticky lg:top-24 lg:self-start">
          <ul className="flex flex-wrap gap-2 lg:block lg:space-y-1">
            {TOC.map((t) => (
              <li key={t.id}>
                <a href={`#${t.id}`} className="block rounded-lg px-3 py-1.5 text-sm text-graphite hover:bg-white/70 hover:text-ink">
                  {t.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 max-w-3xl space-y-16">
          <DocSection id="architecture" title="Архитектура">
            <p>
              Проверка идёт в две ступени. Сначала детерминированная: встроенный движок разбирает код, отделяя
              комментарии и строки, применяет правила и считает метрики и асимптотику. Если подключена Docker-песочница,
              она дополнительно прогоняет gcc, cppcheck и ruff, и их диагностики добавляются к отчёту. Затем
              семантическая: нейросеть получает код с номерами строк и результаты анализа, объясняет каждую проблему и
              ставит оценку.
            </p>
            <p>
              Встроенный движок работает без внешних сервисов, поэтому платформа запускается сразу после деплоя. Если
              нейросеть не настроена или не ответила, отчёт строится по правилам, и об этом написано в итоге. Ключ
              нейросети можно передать разово на странице проверки: он живёт только в памяти запроса и уходит только
              выбранному провайдеру.
            </p>
          </DocSection>

          <DocSection id="stack" title="Стек">
            <div className="grid gap-4 sm:grid-cols-3">
              {STACK.map((g) => (
                <div key={g.title} className="rounded-2xl border border-silver-deep/70 bg-white/55 p-5">
                  <p className="font-display text-sm font-semibold text-ink">{g.title}</p>
                  <ul className="mt-3 space-y-1.5 text-sm text-graphite">
                    {g.items.map((it) => (
                      <li key={it}>{it}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </DocSection>

          <DocSection id="structure" title="Структура проекта">
            <Code>{TREE}</Code>
          </DocSection>

          <DocSection id="env" title="Переменные окружения">
            <div className="overflow-x-auto rounded-2xl border border-silver-deep/70 bg-white/55">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-silver-deep/60 text-graphite">
                    <th scope="col" className="px-4 py-3 font-medium">Переменная</th>
                    <th scope="col" className="px-4 py-3 font-medium">Назначение</th>
                    <th scope="col" className="px-4 py-3 font-medium">Когда нужна</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-silver-deep/50">
                  {ENV_VARS.map(([name, purpose, when]) => (
                    <tr key={name}>
                      <td className="px-4 py-3 align-top font-mono text-xs text-steel">{name}</td>
                      <td className="px-4 py-3 align-top leading-relaxed text-graphite">{purpose}</td>
                      <td className="whitespace-nowrap px-4 py-3 align-top text-xs text-ash">{when}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>Ключи нейросетей читаются только на сервере: они не сохраняются в базе, не попадают в браузер и в отчёт.</p>
          </DocSection>

          <DocSection id="run" title="Запуск и деплой">
            {RUN.map((r) => (
              <div key={r.title}>
                <p className="font-medium text-ink">{r.title}</p>
                <Code>{r.code}</Code>
              </div>
            ))}
          </DocSection>

          <DocSection id="contract" title="Контракт песочницы">
            <Code>{`POST {SANDBOX_API_URL}/api/sandbox/analyze
Authorization: Bearer <SANDBOX_API_TOKEN>
{ "files": [ { "path": "src/main.c", "content": "..." } ] }   // до 25 файлов

200 → { engine, toolchain[], metrics{...}, complexity{...}, findings[], log[] }
      findings[].filePath — путь из запроса, origin = "sandbox"`}</Code>
          </DocSection>

          <DocSection id="security" title="Безопасность песочницы">
            <ul className="space-y-2.5">
              {[
                "Контейнер полностью отключён от сети (network=none).",
                "Корневая файловая система только для чтения, /tmp смонтирован с noexec.",
                "Сброшены все capabilities, включён no-new-privileges, код выполняется от непривилегированного пользователя.",
                "Лимиты: 1 CPU, 512 МБ памяти, не больше 64 процессов, 20 секунд на инструмент, 60 секунд на контейнер.",
                "Исходники монтируются только для чтения, результат отдаётся в stdout как JSON.",
                "Код только компилируется в режиме проверки синтаксиса и не запускается. Без Docker раннер не вызывает компиляторы вообще.",
              ].map((item) => (
                <li key={item} className="flex gap-3">
                  <span className="mt-2.5 h-1 w-3 shrink-0 rounded-full bg-steel" aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
          </DocSection>
        </div>
      </div>
    </div>
  );
}

function DocSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="font-display text-2xl font-semibold tracking-[-0.03em] text-ink">{title}</h2>
      <div className="mt-5 space-y-4 leading-relaxed text-graphite">{children}</div>
    </section>
  );
}

function Code({ children }: { children: string }) {
  return (
    <pre className="film mt-3 overflow-x-auto !rounded-2xl p-5 font-mono text-[12.5px] leading-relaxed">
      <code>{children}</code>
    </pre>
  );
}
