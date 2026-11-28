"use client";

import Link from "next/link";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ConnectionEditor } from "@/components/ai/connection-editor";
import { connectionToDraft, describeConnection, type ClientConnection } from "@/lib/ai-connections-client";
import { useAIConnections } from "@/lib/use-ai-connections";
import { cn } from "@/lib/cn";

const dateFmt = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Страница «Мои нейросети»: список подключений, добавление, проверка, удаление. */
export function ConnectionsManager() {
  const ai = useAIConnections();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const storage = ai.mode === "account" ? "account" : "browser";

  if (ai.mode === "loading") {
    return (
      <div className="space-y-3" aria-busy="true">
        <div className="skeleton h-24" />
        <div className="skeleton h-24" />
      </div>
    );
  }

  async function check(c: ClientConnection) {
    setChecking(c.id);
    setNotice(null);
    try {
      const r = await ai.test(c.id, null);
      setNotice({ ok: r.ok, text: `${c.name}: ${r.message}` });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : "Проверка не удалась" });
    } finally {
      setChecking(null);
    }
  }

  async function remove(c: ClientConnection) {
    if (!window.confirm(`Удалить подключение «${c.name}» вместе с ключом?`)) return;
    try {
      await ai.remove(c.id);
      if (editing === c.id) setEditing(null);
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : "Не удалось удалить" });
    }
  }

  return (
    <div className="space-y-6">
      <div
        className={cn(
          "rounded-2xl border px-5 py-4 text-sm leading-relaxed",
          storage === "account" ? "border-ok/30 bg-ok/[0.06] text-ink" : "border-silver-deep/70 bg-white/55 text-graphite",
        )}
      >
        {storage === "account" ? (
          <>Подключения хранятся в вашем профиле и доступны с любого устройства. Ключи зашифрованы.</>
        ) : (
          <>
            Вы не вошли, поэтому подключения хранятся только в этом браузере.{" "}
            <Link href="/login" className="text-steel underline underline-offset-4 hover:text-ink">
              Войдите
            </Link>
            , чтобы ключи были доступны на любом устройстве.
          </>
        )}
        {ai.loadError && <span className="mt-1 block text-crit">Профиль недоступен: {ai.loadError}</span>}
      </div>

      {ai.mode === "account" && ai.localPending.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-steel/30 bg-steel/[0.06] px-5 py-4 text-sm text-ink">
          <span>В этом браузере остались подключения без входа: {ai.localPending.length}. Перенести их в профиль?</span>
          <span className="flex gap-2">
            <button
              type="button"
              className="btn btn-sm btn-ink"
              onClick={() =>
                void ai
                  .importLocal()
                  .then(() => setNotice({ ok: true, text: "Подключения перенесены в профиль, из браузера ключи удалены." }))
                  .catch((e: unknown) => setNotice({ ok: false, text: e instanceof Error ? e.message : "Перенос не удался" }))
              }
            >
              Перенести
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={ai.forgetLocal}>
              Удалить из браузера
            </button>
          </span>
        </div>
      )}

      <AnimatePresence>
        {notice && (
          <motion.p
            role="status"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className={cn("rounded-xl px-4 py-2.5 text-sm", notice.ok ? "bg-ok/10 text-ok" : "bg-crit/[0.08] text-crit")}
          >
            {notice.text}
          </motion.p>
        )}
      </AnimatePresence>

      <ul className="space-y-3">
        {ai.connections.map((c) => (
          <li key={c.id} className="rounded-[1.25rem] border border-silver-deep/70 bg-white/60 p-5">
            {editing === c.id ? (
              <ConnectionEditor
                initial={connectionToDraft(c)}
                editing
                storedKeyHint={c.keyHint}
                storage={c.storage}
                onTest={(draft) => ai.test(c.id, draft)}
                onSave={async (draft) => {
                  await ai.update(c.id, draft);
                  setEditing(null);
                  setNotice({ ok: true, text: `«${draft.name}» сохранено.` });
                }}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-display text-base font-semibold text-ink">{c.name}</p>
                  <p className="mt-1 truncate font-mono text-xs text-graphite">{describeConnection(c)}</p>
                  <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ash">
                    <span>{c.keyHint ? `ключ …${c.keyHint}` : "без ключа"}</span>
                    {c.folderId && <span>каталог {c.folderId}</span>}
                    {c.lastCheck ? (
                      <span className={c.lastCheck.ok ? "text-ok" : "text-crit"} title={c.lastCheck.message}>
                        {c.lastCheck.ok ? "работает" : "ошибка"} · {dateFmt.format(new Date(c.lastCheck.at))}
                      </span>
                    ) : (
                      <span>ещё не проверялось</span>
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void check(c)} disabled={checking === c.id} className="btn btn-sm btn-ghost">
                    {checking === c.id ? "Проверяем…" : "Проверить"}
                  </button>
                  <button type="button" onClick={() => setEditing(c.id)} className="btn btn-sm btn-ghost">
                    Изменить
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(c)}
                    className="btn btn-sm btn-ghost hover:!border-crit/40 hover:!text-crit"
                    aria-label={`Удалить «${c.name}»`}
                  >
                    Удалить
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>

      {editing === "new" ? (
        <div className="rounded-[1.25rem] border border-ink/20 bg-white/75 p-5">
          <p className="mb-4 font-display text-base font-semibold text-ink">Новое подключение</p>
          <ConnectionEditor
            storage={storage}
            onTest={(draft) => ai.test(null, draft)}
            onSave={async (draft) => {
              await ai.create(draft);
              setEditing(null);
              setNotice({ ok: true, text: `«${draft.name}» добавлено. Выберите его на странице проверки.` });
            }}
            onCancel={() => setEditing(null)}
          />
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" onClick={() => setEditing("new")} className="btn btn-md btn-ink">
            Добавить нейросеть
          </button>
          {ai.connections.length > 0 && (
            <Link href="/new" className="text-sm text-graphite underline underline-offset-4 hover:text-ink">
              Перейти к проверке кода
            </Link>
          )}
        </div>
      )}

      {ai.connections.length === 0 && editing !== "new" && (
        <p className="text-sm leading-relaxed text-graphite">
          Подключений пока нет. Добавьте GigaChat, YandexGPT, Gemini или любую модель с OpenAI-совместимым API — например
          DeepSeek или локальную Ollama, — и проверяйте код своей нейросетью.
        </p>
      )}
    </div>
  );
}
