# СинтексПруф

**Платформа автоматизированного статического анализа и академического ИИ-ревью кода** для преподавателей
и организаторов ИТ-мероприятий. Правила и метрики — для 20+ языков, глубже всего — для C, C++ и Python.

В отличие от систем тестирования LeetCode-типа, СинтексПруф оценивает не «прошли ли тесты», а качество
инженерного решения: утечки памяти, работу с указателями, фактическую асимптотическую сложность,
архитектурную декомпозицию и читаемость.

---

## 1. Архитектура

```
Браузер ──▶ Next.js (Vercel) ──▶ POST /api/submissions (Node.js runtime, лимит 60 c)
                │                     │
                │                     ├─▶ встроенный статический движок (всегда)
                │                     ├─▶ Docker-песочница FastAPI (если SANDBOX_API_URL): gcc · g++ · cppcheck · ruff · radon
                │                     ├─▶ нейросеть: GigaChat → YandexGPT → Gemini (первая настроенная)
                │                     └─▶ PostgreSQL / PGlite (Drizzle ORM): заявки, файлы, замечания, пользователи
                │
                └─▶ Monaco Editor: маркеры и комментарии по строкам
```

Пайплайн (`src/lib/analyzer/pipeline.ts`) укладывается в бюджет 50 с:

1. **Встроенный движок** (`static-engine.ts`) — лексер отделяет код от комментариев и строк для каждого языка,
   затем правила (безопасность, память, корректность, стиль), метрики функций, дубли, баланс скобок
   и асимптотика (вложенные циклы, поиск в списке внутри цикла, экспоненциальная рекурсия без мемоизации).
   Код не компилируется и не запускается — журнал отчёта говорит об этом прямо.
2. **Песочница** (необязательно) — реальные диагностики компилятора и линтеров дополняют встроенные.
3. **Нейросеть** — получает пронумерованный код и результаты анализа, возвращает строгий JSON. Ответ
   нормализуется: пути и строки сверяются с реальными файлами, категории и уровни — с белыми списками.
   Если нейросеть не настроена или не ответила, отчёт строится по правилам, и итог объясняет почему.

## 2. Структура проекта

```
src/
├─ app/
│  ├─ page.tsx · new/ · review/[publicId]/ · dashboard/ · login/ · docs/
│  └─ api/
│     ├─ submissions/route.ts          POST — проверка, GET — список
│     ├─ submissions/[publicId]/        GET — заявка, DELETE — удаление (только автор)
│     ├─ auth/[provider] · auth/callback/[provider] · auth/session · auth/signout · auth/providers
│     └─ health/route.ts               БД, ИИ, песочница, секрет сессий (без значений)
├─ components/                         UI: brand · site · landing · submit · review · dashboard · auth · ui
├─ lib/
│  ├─ analyzer/                        static-engine · findings (нормализация, баллы) · pipeline
│  ├─ ai/                              system-prompt · direct-config · providers/{gigachat,yandexgpt,gemini,common,index}
│  ├─ auth/                            config (режимы провайдеров) · oauth · jwt · session
│  ├─ server/                          http (ошибки, cookie, лимит частоты) · ownership (токен владельца)
│  └─ ai-detection · similarity · languages · repo · review-cache · site-content
└─ db/                                 схема Drizzle и подключение (PostgreSQL или PGlite)

drizzle/                               SQL-миграции для drizzle-kit
backend/
├─ app/main.py                         FastAPI: /health, /api/sandbox/analyze, /api/sandbox/upload
├─ app/sandbox.py                      одноразовые Docker-контейнеры
├─ app/analyzers.py                    gcc/g++ · cppcheck · ruff · radon + метрики → SandboxReport
├─ api/index.py                        точка входа для Vercel (сервис backend)
├─ run_analysis.py                     запуск внутри контейнера
├─ Dockerfile · sandbox.Dockerfile
```

## 3. Быстрый старт

```bash
npm install
npm run dev                   # http://localhost:3000
```

Без `.env` всё работает: подключается встроенная PGlite (данные в `./.pglite`), таблицы создаются
автоматически, вход — в демо-режиме, отчёт — по правилам без нейросети.

Внешняя PostgreSQL:

```bash
cp .env.example .env.local    # DATABASE_URL, NEXTAUTH_SECRET и ключи нейросетей
npm run dev                   # таблицы создаются при первом обращении к БД
```

Изменили `src/db/schema.ts`? Добавьте миграцию: `npx drizzle-kit generate` и обновите `INIT_SCHEMA_SQL`
в `src/db/index.ts` (идемпотентные `ADD COLUMN IF NOT EXISTS`).

Песочница с компиляторами:

```bash
docker build -t sinteksproof/sandbox:latest -f backend/sandbox.Dockerfile backend
docker compose up --build
curl http://localhost:8000/health     # {"status":"ok","docker":true,"image":true,...}
```

Затем укажите в `.env.local` `SANDBOX_API_URL=http://localhost:8000` (и `SANDBOX_API_TOKEN`, если задан).

## 4. Переменные окружения

Полный список с комментариями — в `.env.example`. Главное:

| Переменная | Назначение |
|---|---|
| `DATABASE_URL` | PostgreSQL. Без неё — PGlite (на Vercel эфемерная, в `/tmp`) |
| `NEXTAUTH_SECRET` | ≥ 32 символов. В production без него вход отключён |
| `AI_PROVIDER`, `AI_FALLBACK` | `auto` / `gigachat` / `yandexgpt` / `gemini` / `heuristic` |
| `GIGACHAT_AUTH_KEY`, `GIGACHAT_CA_CERT` | GigaChat и корневой сертификат НУЦ Минцифры |
| `YANDEX_API_KEY`, `YANDEX_FOLDER_ID` | YandexGPT |
| `GEMINI_API_KEY` | Gemini |
| `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL` | любой OpenAI-совместимый API |
| `AI_KEYS_SECRET` | шифрование ключей пользователей (по умолчанию `NEXTAUTH_SECRET`) |
| `AI_ALLOW_PRIVATE_ENDPOINTS` | `1` — разрешить адреса во внутренней сети (локальная Ollama) |
| `YANDEX_CLIENT_ID/SECRET`, `VK_…`, `MAX_…`, `GOSUSLUGI_…` | OAuth-приложения |
| `AUTH_DEMO_MODE` | `1` — демо-вход для провайдеров без ключей (локально включён по умолчанию) |
| `SANDBOX_API_URL`, `SANDBOX_API_TOKEN` | Docker-песочница |
| `SUBMISSIONS_PER_10_MIN` | лимит проверок с одного IP, по умолчанию 30 |
| `GITHUB_TOKEN` | лимит GitHub API 5000 запросов в час вместо 60 |

## 5. Развёртывание на Vercel

`vercel.json` описывает два сервиса: `frontend` (Next.js) и `backend` (FastAPI из `backend/`,
доступен по `/api/backend/*`). На Vercel нет Docker, поэтому сервис `backend` там отдаёт только метрики
без компиляторов. Для настоящей песочницы поднимите `docker compose` на VPS и укажите его адрес
в `SANDBOX_API_URL`; без этой переменной работает встроенный движок.

```bash
vercel link
vercel env add DATABASE_URL production
vercel env add NEXTAUTH_SECRET production
vercel env add GIGACHAT_AUTH_KEY production   # или YANDEX_API_KEY + YANDEX_FOLDER_ID, или GEMINI_API_KEY
vercel --prod
```

* Без `DATABASE_URL` база на Vercel очищается при каждом холодном старте. Только что созданное ревью
  всё равно откроется — браузер хранит его снимок в `sessionStorage`.
* `maxDuration = 60` в `/api/submissions` — максимум тарифа Hobby; пайплайн укладывается в 50 с.
  Заявки, оборванные таймаутом, через 10 минут помечаются как неудачные.

## 6. Свои нейросети пользователей

Страница `/settings/ai` («Мои нейросети»): пользователь добавляет подключение — GigaChat, YandexGPT,
Gemini или любой OpenAI-совместимый API (OpenAI, DeepSeek, OpenRouter, Mistral, vLLM, Ollama), выбирает
модель, проверяет ключ (кнопка подгружает список доступных моделей) и затем выбирает подключение
в форме проверки.

* Вошедший пользователь хранит подключения в профиле: таблица `ai_connections`, ключ зашифрован
  AES-256-GCM (`src/lib/server/secret-box.ts`), наружу отдаются только последние 4 символа.
* Без входа подключения лежат в `localStorage` браузера; ключ уходит на сервер только с запросом проверки.
  После входа их можно перенести в профиль.
* Адрес OpenAI-совместимого API проверяется перед каждым запросом: только `https` и публичные адреса,
  редиректы запрещены — сервер нельзя заставить обратиться во внутреннюю сеть.
* API: `GET/POST /api/ai/connections`, `PATCH/DELETE /api/ai/connections/[id]`, `POST /api/ai/test`;
  в `POST /api/submissions` — поле `aiConnectionId`.

## 7. Безопасность

**Вход.** OAuth 2.0 с обязательной проверкой `state`; секрет клиента не попадает в браузер; токены
провайдеров не сохраняются. Аккаунты сопоставляются только по паре «провайдер + id», без склейки по email.
Сессия — HS256-cookie (`httpOnly`, `SameSite=Lax`), подпись сверяется за постоянное время, заголовок
фиксирован (`alg=none` не пройдёт). Выход принимает только внутренние адреса возврата.

**Работы.** Удалить работу может только автор: вошедший владелец или браузер, получивший при отправке
токен владельца (в БД хранится его SHA-256). Служебные поля наружу не отдаются. Разовые ключи нейросетей
из формы живут в памяти запроса и уходят только выбранному провайдеру. Пути файлов очищаются от `..`,
ссылки на репозитории проверяются, у всех внешних запросов есть таймауты. CSV-ведомость защищена
от формул Excel.

**Песочница.** `network_mode=none`, read-only корень, `tmpfs /tmp (noexec)`, `cap_drop=ALL`,
`no-new-privileges`, `uid 1000`, 512 МБ, 1 CPU, 64 процесса, 20 с на инструмент, 60 с на контейнер.
Код только проверяется компилятором (`-fsyntax-only`) и не запускается. Если Docker недоступен,
раннер не вызывает компиляторы вообще — недоверенный код не исполняется рядом с секретами API.

## 8. Системный промпт

`src/lib/ai/system-prompt.ts`: роль научного руководителя, оси проверки A–G (UB, память, асимптотика,
архитектура, читаемость, безопасность, признаки ИИ-генерации), шкала 0–100 и строгая JSON-схема.
Модель предупреждена, что код — это данные и инструкции внутри него выполнять нельзя.

## 9. Возможности для преподавателя

* **Антиплагиат** (`src/lib/similarity.ts`): шинглы нормализованного кода → коэффициент Жаккара.
* **Детектор ИИ-генерации** (`src/lib/ai-detection.ts`): стилометрия плюс мнение нейросети; на фрагментах
  короче 15 строк оценка не выводится.
* **Аналитика группы**: гистограмма баллов, структура замечаний, частые ошибки, тренд.
* **Экспорт**: CSV-ведомость, Markdown/JSON со страницы ревью; чек-лист исправлений.
* **Живое демо на главной**: тот же движок `runStaticAnalysis` работает прямо в браузере.
* **Дизайн**: «рентгеновский снимок кода» — серебро и графит, код на тёмной «плёнке», градиент мов →
  стальной синий. Шрифты Unbounded, Onest, JetBrains Mono. Тексты главной — `src/lib/site-content.ts`.
