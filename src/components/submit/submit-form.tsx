"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import JSZip from "jszip";
import { AnalysisProgress } from "@/components/submit/analysis-progress";
import { isAnalyzableFile, SUPPORTED_EXTENSIONS_HINT } from "@/lib/languages";
import { saveOwnerToken, saveReview } from "@/lib/review-cache";
import Link from "next/link";
import { ConnectionEditor } from "@/components/ai/connection-editor";
import { describeConnection } from "@/lib/ai-connections-client";
import { useAIConnections } from "@/lib/use-ai-connections";
import type { ReviewContentData } from "@/lib/review-types";
import { cn } from "@/lib/cn";

type Mode = "paste" | "archive" | "repo";

interface PendingFile {
  path: string;
  content: string;
}

const MAX_FILES = 25;
const MAX_FILE_CHARS = 120_000;

const SAMPLE = `#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* Поиск дубликатов: наивная реализация */
int has_duplicates(int *data, int n) {
    for (int i = 0; i < n; i++) {
        for (int j = i + 1; j < n; j++) {
            if (data[i] == data[j]) {
                return 1;
            }
        }
    }
    return 0;
}

int main(void) {
    int *buffer = malloc(1000 * sizeof(int));
    char name[16];
    gets(name);

    for (int i = 0; i < 1000; i++) {
        buffer[i] = rand() % 5000;
    }

    printf("%d\\n", has_duplicates(buffer, 1000));
    return 0;
}
`;

const TABS: Array<{ id: Mode; label: string }> = [
  { id: "paste", label: "Вставить код" },
  { id: "archive", label: "Архив .zip" },
  { id: "repo", label: "GitHub" },
];

/** «Автоматически» и «Без нейросети» — встроенные варианты, остальное — подключения пользователя. */
type AIChoice = "auto" | "heuristic" | (string & {});

const BUILTIN_AI: Array<{ id: "auto" | "heuristic"; label: string; hint: string }> = [
  { id: "auto", label: "Автоматически", hint: "Нейросеть сервиса или отчёт по правилам" },
  { id: "heuristic", label: "Без нейросети", hint: "Код не уходит во внешние сервисы" },
];

export function SubmitForm() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("paste");
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [cohort, setCohort] = useState("");
  const [code, setCode] = useState(SAMPLE);
  const [fileName, setFileName] = useState("main.c");
  const [repoUrl, setRepoUrl] = useState("");
  const [archiveFiles, setArchiveFiles] = useState<PendingFile[]>([]);
  const [archiveName, setArchiveName] = useState("");
  const [aiOpen, setAiOpen] = useState(false);
  const [aiChoice, setAiChoice] = useState<AIChoice>("auto");
  const [addingAI, setAddingAI] = useState(false);
  const ai = useAIConnections();
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const aiPanelId = useId();

  const chosenConnection = ai.connections.find((c) => c.id === aiChoice) ?? null;
  const aiLabel =
    BUILTIN_AI.find((b) => b.id === aiChoice)?.label ?? (chosenConnection ? chosenConnection.name : "Автоматически");

  async function handleZip(file: File) {
    setError(null);
    if (!/\.zip$/i.test(file.name)) {
      setError("Нужен архив .zip. Другие форматы пока не поддерживаются.");
      return;
    }
    try {
      const zip = await JSZip.loadAsync(file);
      const entries = Object.values(zip.files).filter((e) => !e.dir && isAnalyzableFile(e.name));
      const collected: PendingFile[] = [];
      for (const entry of entries.slice(0, MAX_FILES)) {
        const content = await entry.async("string");
        if (content.trim()) collected.push({ path: entry.name, content: content.slice(0, MAX_FILE_CHARS) });
      }
      if (collected.length === 0) {
        setError(`В архиве нет исходников поддерживаемых языков (${SUPPORTED_EXTENSIONS_HINT}).`);
        return;
      }
      setArchiveFiles(collected);
      setArchiveName(file.name);
      if (!title) setTitle(file.name.replace(/\.zip$/i, ""));
    } catch {
      setError("Не удалось прочитать архив. Проверьте, что файл не повреждён.");
    }
  }

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        title,
        author,
        cohort,
        sourceKind: mode,
      };
      if (aiChoice === "auto" || aiChoice === "heuristic") {
        payload.aiConfig = { provider: aiChoice };
      } else {
        const fields = ai.submissionFields(aiChoice);
        if (!fields) throw new Error("Выбранное подключение к нейросети не найдено. Выберите другое.");
        Object.assign(payload, fields);
      }
      if (mode === "repo") payload.repoUrl = repoUrl;
      else if (mode === "archive") payload.files = archiveFiles;
      else payload.files = [{ path: fileName.trim() || "main.c", content: code }];

      const response = await fetch("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const text = await response.text();
      let data: { publicId?: string; ownerToken?: string; error?: string; review?: ReviewContentData } = {};
      try {
        data = text ? (JSON.parse(text) as typeof data) : {};
      } catch {
        data = { error: text.slice(0, 300) || `Сервер ответил ошибкой ${response.status}` };
      }
      // Заявка создана, даже если анализ упал (500 + publicId): ведём на
      // страницу ревью, где показан статус. Снапшот кладём в sessionStorage —
      // на деплое без DATABASE_URL страница покажет его как фолбэк.
      if (data.publicId) {
        if (data.ownerToken) saveOwnerToken(data.publicId, data.ownerToken);
        if (data.review) saveReview(data.review);
        router.push(`/review/${data.publicId}`);
        router.refresh();
        return;
      }
      throw new Error(data.error ?? "Не удалось выполнить проверку");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Непредвиденная ошибка");
      setBusy(false);
    }
  }

  const sourceReady =
    (mode === "paste" && code.trim().length > 10) ||
    (mode === "archive" && archiveFiles.length > 0) ||
    (mode === "repo" && /github\.com\/[^/\s]+\/[^/\s]+/i.test(repoUrl));
  const aiReady = aiChoice === "auto" || aiChoice === "heuristic" || chosenConnection !== null;
  const canSubmit = !busy && sourceReady && aiReady;

  const blocker = !sourceReady
    ? mode === "paste"
      ? "Вставьте код, чтобы запустить проверку."
      : mode === "archive"
        ? "Добавьте архив с исходниками."
        : "Укажите ссылку вида github.com/владелец/репозиторий."
    : !aiReady
      ? "Выбранное подключение к нейросети не найдено — выберите другое."
      : null;

  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(320px,1fr)]">
      <form
        className="min-w-0 space-y-8"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSubmit) void submit();
        }}
      >
        {/* Источник */}
        <fieldset>
          <legend className="font-display text-sm font-semibold text-ink">Что проверяем</legend>
          <div role="group" aria-label="Источник кода" className="mt-3 inline-flex rounded-full border border-silver-deep bg-white/60 p-1">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={mode === tab.id}
                onClick={() => setMode(tab.id)}
                className={cn(
                  "relative rounded-full px-4 py-2 text-sm transition-colors sm:px-5",
                  mode === tab.id ? "text-white" : "text-graphite hover:text-ink",
                )}
              >
                {mode === tab.id && (
                  <motion.span
                    layoutId="source-pill"
                    className="absolute inset-0 rounded-full bg-ink"
                    transition={{ type: "spring", stiffness: 500, damping: 40 }}
                  />
                )}
                <span className="relative">{tab.label}</span>
              </button>
            ))}
          </div>

          <div className="mt-5">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={mode}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
              >
                {mode === "paste" && (
                  <div className="film overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-film-line px-4 py-2.5">
                      <label className="flex items-center gap-2 text-xs text-film-dim">
                        Имя файла
                        <input
                          value={fileName}
                          onChange={(e) => setFileName(e.target.value)}
                          placeholder="main.c"
                          className="w-40 rounded-md border border-film-line bg-film-2 px-2.5 py-1.5 font-mono text-xs text-film-text placeholder:text-film-dim/60 focus:border-minor-film focus:outline-none"
                        />
                      </label>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setCode(SAMPLE)} className="btn btn-sm btn-film">
                          Пример с ошибками
                        </button>
                        <button type="button" onClick={() => setCode("")} className="btn btn-sm btn-film">
                          Очистить
                        </button>
                      </div>
                    </div>
                    <label htmlFor="code-input" className="sr-only">
                      Исходный код
                    </label>
                    <textarea
                      id="code-input"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      spellCheck={false}
                      rows={20}
                      placeholder="Вставьте сюда код на C, C++, Python или другом языке"
                      className="block min-h-[380px] w-full resize-y bg-transparent p-5 font-mono text-[13px] leading-[1.7] text-film-text placeholder:text-film-dim/60 focus:outline-none"
                    />
                    <p className="border-t border-film-line px-4 py-2 text-right font-mono text-[11px] text-film-dim">
                      {code.split("\n").length} строк
                    </p>
                  </div>
                )}

                {mode === "archive" && (
                  <div>
                    <button
                      type="button"
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragging(true);
                      }}
                      onDragLeave={() => setDragging(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragging(false);
                        const file = e.dataTransfer.files?.[0];
                        if (file) void handleZip(file);
                      }}
                      onClick={() => inputRef.current?.click()}
                      className={cn(
                        "flex w-full flex-col items-center justify-center rounded-[1.25rem] border-2 border-dashed px-6 py-16 text-center transition-all duration-300",
                        dragging ? "scale-[1.01] border-steel bg-steel/[0.06]" : "border-silver-deep bg-white/50 hover:border-ash",
                      )}
                    >
                      <svg viewBox="0 0 48 48" className={cn("h-12 w-12 transition-transform duration-300", dragging ? "-translate-y-1 text-steel" : "text-graphite")} aria-hidden="true">
                        <path d="M14 30v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6M24 10v20m0-20-7 7m7-7 7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <span className="mt-4 font-display text-base font-semibold text-ink">
                        {dragging ? "Отпустите архив" : "Перетащите .zip или выберите файл"}
                      </span>
                      <span className="mt-2 max-w-md text-sm text-graphite">
                        Возьмём до {MAX_FILES} файлов исходного кода. Служебные папки вроде node_modules пропускаем.
                      </span>
                    </button>
                    <input
                      ref={inputRef}
                      type="file"
                      accept=".zip,application/zip"
                      className="sr-only"
                      tabIndex={-1}
                      aria-hidden="true"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleZip(file);
                        e.target.value = "";
                      }}
                    />
                    {archiveFiles.length > 0 && (
                      <div className="mt-4 rounded-2xl border border-silver-deep/70 bg-white/60 p-4">
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-sm text-ink">
                            <span className="font-medium">{archiveName}</span>: {archiveFiles.length} файлов готово
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setArchiveFiles([]);
                              setArchiveName("");
                            }}
                            className="text-sm text-graphite underline underline-offset-4 hover:text-ink"
                          >
                            Убрать
                          </button>
                        </div>
                        <ul className="mt-3 max-h-40 space-y-1 overflow-auto font-mono text-xs text-graphite">
                          {archiveFiles.map((f) => (
                            <li key={f.path} className="truncate">
                              {f.path}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {mode === "repo" && (
                  <div className="rounded-[1.25rem] border border-silver-deep/70 bg-white/55 p-6">
                    <label className="block">
                      <span className="text-sm text-graphite">Ссылка на публичный репозиторий</span>
                      <input
                        value={repoUrl}
                        onChange={(e) => setRepoUrl(e.target.value)}
                        placeholder="https://github.com/user/project"
                        inputMode="url"
                        className="field mt-2 font-mono"
                      />
                    </label>
                    <p className="mt-3 text-sm leading-relaxed text-graphite">
                      Загрузим до {MAX_FILES} файлов из ветки по умолчанию. Для приватных репозиториев администратор
                      задаёт GITHUB_TOKEN на сервере.
                    </p>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </fieldset>

        {/* Метаданные */}
        <fieldset>
          <legend className="font-display text-sm font-semibold text-ink">Для ведомости</legend>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <TextField label="Название работы" value={title} onChange={setTitle} placeholder="Лабораторная №4" />
            <TextField label="Автор" value={author} onChange={setAuthor} placeholder="Иванов И." />
            <TextField label="Группа или команда" value={cohort} onChange={setCohort} placeholder="БПИ-231" />
          </div>
          <p className="mt-2 text-xs text-ash">Необязательно, но так работу проще найти в дашборде.</p>
        </fieldset>

        {/* Нейросеть */}
        <div className="rounded-[1.25rem] border border-silver-deep/70 bg-white/55">
          <button
            type="button"
            onClick={() => setAiOpen((v) => !v)}
            aria-expanded={aiOpen}
            aria-controls={aiPanelId}
            className="flex w-full items-center justify-between gap-4 rounded-[1.25rem] px-5 py-4 text-left"
          >
            <span className="min-w-0">
              <span className="block font-display text-sm font-semibold text-ink">Нейросеть для ревью</span>
              <span className="mt-0.5 block truncate text-sm text-graphite">
                {aiLabel}
                {chosenConnection ? ` — ${describeConnection(chosenConnection)}` : ""}
              </span>
            </span>
            <svg
              viewBox="0 0 16 16"
              className={cn("h-4 w-4 shrink-0 text-graphite transition-transform duration-300", aiOpen && "rotate-180")}
              aria-hidden="true"
            >
              <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <AnimatePresence initial={false}>
            {aiOpen && (
              <motion.div
                id={aiPanelId}
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden"
              >
                <div className="space-y-4 border-t border-silver-deep/60 px-5 pb-5 pt-4">
                  <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Нейросеть для ревью">
                    {BUILTIN_AI.map((b) => (
                      <AIOption key={b.id} active={aiChoice === b.id} onSelect={() => setAiChoice(b.id)} title={b.label} subtitle={b.hint} />
                    ))}
                    {ai.connections.map((c) => (
                      <AIOption
                        key={c.id}
                        active={aiChoice === c.id}
                        onSelect={() => setAiChoice(c.id)}
                        title={c.name}
                        subtitle={describeConnection(c)}
                        status={c.lastCheck ? (c.lastCheck.ok ? "ok" : "error") : undefined}
                      />
                    ))}
                  </div>
                  {ai.mode === "loading" && <div className="skeleton h-12" aria-hidden="true" />}

                  {addingAI ? (
                    <div className="rounded-2xl border border-ink/15 bg-white/80 p-4">
                      <p className="mb-4 font-display text-sm font-semibold text-ink">Новое подключение</p>
                      <ConnectionEditor
                        storage={ai.mode === "account" ? "account" : "browser"}
                        saveLabel="Сохранить и выбрать"
                        onTest={(draft) => ai.test(null, draft)}
                        onSave={async (draft) => {
                          const created = await ai.create(draft);
                          setAiChoice(created.id);
                          setAddingAI(false);
                        }}
                        onCancel={() => setAddingAI(false)}
                      />
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                      <button type="button" onClick={() => setAddingAI(true)} className="btn btn-sm btn-ghost">
                        Добавить свою нейросеть
                      </button>
                      <Link href="/settings/ai" className="text-sm text-graphite underline underline-offset-4 hover:text-ink">
                        Управлять подключениями
                      </Link>
                    </div>
                  )}
                  <p className="text-xs leading-relaxed text-ash">
                    Свой ключ: GigaChat, YandexGPT, Gemini или любой OpenAI-совместимый API (DeepSeek, OpenRouter, Mistral…).
                    Ключ уходит только выбранному сервису и не попадает в отчёт.
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <AnimatePresence>
          {error && (
            <motion.p
              role="alert"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="rounded-2xl border border-crit/30 bg-crit/[0.07] px-5 py-4 text-sm text-crit"
            >
              {error}
            </motion.p>
          )}
        </AnimatePresence>

        <div className="flex flex-wrap items-center gap-4">
          <button type="submit" disabled={!canSubmit} className="btn btn-md btn-ink min-w-52">
            {busy ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true" />
                Проверяем
              </>
            ) : (
              "Запустить проверку"
            )}
          </button>
          {blocker && !busy && <p className="text-sm text-graphite">{blocker}</p>}
        </div>
      </form>

      <aside className="lg:sticky lg:top-24">
        <AnimatePresence mode="wait" initial={false}>
          {busy ? (
            <motion.div key="progress" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <AnalysisProgress />
            </motion.div>
          ) : (
            <motion.div
              key="info"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="rounded-[1.25rem] border border-silver-deep/70 bg-white/55 p-6"
            >
              <p className="font-display text-base font-semibold text-ink">Что будет дальше</p>
              <ol className="mt-5 space-y-4 text-sm text-graphite">
                {[
                  "Анализатор разбирает код: правила безопасности и памяти, метрики, асимптотика.",
                  "Если подключена песочница, код дополнительно проверяют компиляторы и линтеры без доступа к сети.",
                  "Выбранная нейросеть получает код с номерами строк и результаты анализа.",
                  "Вы видите оценку и замечания прямо на строках кода.",
                ].map((text, i) => (
                  <li key={text} className="flex gap-3">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-silver-deep font-display text-[11px] font-semibold text-ink">
                      {i + 1}
                    </span>
                    <span className="pt-0.5 leading-relaxed">{text}</span>
                  </li>
                ))}
              </ol>
              <div className="mt-6 border-t border-silver-deep/60 pt-5 text-sm text-graphite">
                <p className="font-medium text-ink">Ограничения</p>
                <ul className="mt-2 space-y-1.5">
                  <li>До {MAX_FILES} файлов и 400 000 символов за раз</li>
                  <li>До 60 секунд на проверку</li>
                  <li>C, C++, Python и ещё 21 язык</li>
                </ul>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </aside>
    </div>
  );
}

function TextField({
  label,
  value,
  onChange,
  placeholder,
  secret,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  secret?: boolean;
}) {
  return (
    <label className="block">
      <span className="text-sm text-graphite">{label}</span>
      <input
        type={secret ? "password" : "text"}
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="field mt-1.5"
      />
    </label>
  );
}

function AIOption({
  active,
  onSelect,
  title,
  subtitle,
  status,
}: {
  active: boolean;
  onSelect: () => void;
  title: string;
  subtitle: string;
  status?: "ok" | "error";
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onSelect}
      className={cn(
        "min-w-0 rounded-2xl border px-4 py-3 text-left transition-colors",
        active ? "border-ink bg-ink text-white" : "border-silver-deep/80 bg-white/70 text-ink hover:border-ash",
      )}
    >
      <span className="flex items-center gap-2 text-sm font-medium">
        <span className="truncate">{title}</span>
        {status && (
          <span
            className={cn("h-1.5 w-1.5 shrink-0 rounded-full", status === "ok" ? "bg-ok" : "bg-crit")}
            title={status === "ok" ? "Последняя проверка прошла" : "Последняя проверка не прошла"}
          />
        )}
      </span>
      <span className={cn("mt-0.5 block truncate text-xs", active ? "text-white/70" : "text-graphite")}>{subtitle}</span>
    </button>
  );
}
