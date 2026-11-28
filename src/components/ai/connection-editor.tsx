"use client";

import { useId, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  emptyDraft,
  OPENAI_PRESETS,
  PROVIDER_META,
  type ConnectionDraft,
  type ConnectionProvider,
  type VerifyResult,
} from "@/lib/ai-connections-client";
import { cn } from "@/lib/cn";

const PROVIDERS = Object.keys(PROVIDER_META) as ConnectionProvider[];

/**
 * Форма подключения к нейросети: провайдер, модель, ключ.
 * «Проверить» обращается к сервису и подгружает список доступных моделей.
 */
export function ConnectionEditor({
  initial,
  editing = false,
  storedKeyHint = null,
  storage,
  onSave,
  onTest,
  onCancel,
  saveLabel = "Сохранить",
}: {
  initial?: ConnectionDraft;
  /** Правка сохранённого подключения: пустой ключ = оставить прежний. */
  editing?: boolean;
  storedKeyHint?: string | null;
  storage: "account" | "browser";
  onSave: (draft: ConnectionDraft) => Promise<void>;
  onTest: (draft: ConnectionDraft) => Promise<VerifyResult>;
  onCancel?: () => void;
  saveLabel?: string;
}) {
  const [draft, setDraft] = useState<ConnectionDraft>(initial ?? emptyDraft());
  const [models, setModels] = useState<string[]>([]);
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [busy, setBusy] = useState<"test" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const listId = useId();
  const meta = PROVIDER_META[draft.provider];

  const set = <K extends keyof ConnectionDraft>(key: K, value: ConnectionDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setResult(null);
  };

  function switchProvider(provider: ConnectionProvider) {
    if (provider === draft.provider) return;
    const fresh = emptyDraft(provider);
    // Название, введённое вручную, сохраняем.
    const autoName = draft.name === emptyDraft(draft.provider).name;
    setDraft({ ...fresh, name: autoName ? fresh.name : draft.name });
    setModels([]);
    setResult(null);
  }

  async function test() {
    setBusy("test");
    setError(null);
    try {
      const r = await onTest(draft);
      setResult(r);
      if (r.models.length > 0) setModels(r.models);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Проверка не удалась");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    setError(null);
    try {
      await onSave(draft);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить");
      setBusy(null);
    }
  }

  const suggestions = Array.from(new Set([...models, ...meta.models]));
  const keyMissing = !draft.apiKey.trim() && !(editing && storedKeyHint) && !meta.keyOptional;
  const folderMissing = meta.needsFolder && !draft.folderId.trim() && !draft.model.startsWith("gpt://");
  const baseMissing = meta.needsBaseUrl && !draft.baseUrl.trim();
  const modelMissing = draft.provider === "openai" && !draft.model.trim();
  const incomplete = keyMissing || folderMissing || baseMissing || modelMissing || !draft.name.trim();

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!incomplete && !busy) void save();
      }}
    >
      <fieldset>
        <legend className="text-sm text-graphite">Нейросеть</legend>
        <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Нейросеть">
          {PROVIDERS.map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={draft.provider === p}
              onClick={() => switchProvider(p)}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-sm transition-colors",
                draft.provider === p ? "border-ink bg-ink text-white" : "border-silver-deep bg-white/70 text-graphite hover:border-ash hover:text-ink",
              )}
            >
              {PROVIDER_META[p].label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-sm leading-relaxed text-graphite">
          {meta.hint}{" "}
          <a href={meta.docs} target="_blank" rel="noreferrer" className="text-steel underline underline-offset-4 hover:text-ink">
            Где взять ключ
          </a>
        </p>
      </fieldset>

      {draft.provider === "openai" && (
        <div>
          <p className="text-sm text-graphite">Сервис</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {OPENAI_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setDraft((d) => ({ ...d, baseUrl: preset.baseUrl, model: preset.model || d.model }));
                  setModels([]);
                  setResult(null);
                }}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs transition-colors",
                  draft.baseUrl === preset.baseUrl ? "border-steel bg-steel/10 text-ink" : "border-silver-deep text-graphite hover:text-ink",
                )}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Название" value={draft.name} onChange={(v) => set("name", v)} placeholder="Мой GigaChat" />
        <label className="block">
          <span className="text-sm text-graphite">Модель</span>
          <input
            value={draft.model}
            onChange={(e) => set("model", e.target.value)}
            list={listId}
            placeholder={meta.models[0] ?? "название модели"}
            autoComplete="off"
            spellCheck={false}
            className="field mt-1.5 font-mono !text-sm"
          />
          <datalist id={listId}>
            {suggestions.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>
        {meta.needsBaseUrl && (
          <Field
            label="Адрес API"
            value={draft.baseUrl}
            onChange={(v) => set("baseUrl", v)}
            placeholder="https://api.openai.com/v1"
            mono
            wide
          />
        )}
        <Field
          label={`${meta.keyLabel}${meta.keyOptional ? " (если нужен)" : ""}`}
          value={draft.apiKey}
          onChange={(v) => set("apiKey", v)}
          placeholder={editing && storedKeyHint ? `сохранён …${storedKeyHint} — оставьте пустым` : meta.keyPlaceholder}
          secret
          mono
        />
        {meta.needsFolder && (
          <Field label="Folder ID" value={draft.folderId} onChange={(v) => set("folderId", v)} placeholder="b1g…" mono />
        )}
      </div>

      {models.length > 0 && (
        <div>
          <p className="text-sm text-graphite">Доступные модели — нажмите, чтобы выбрать</p>
          <div className="mt-2 flex max-h-32 flex-wrap gap-1.5 overflow-auto">
            {models.slice(0, 60).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => set("model", m)}
                className={cn(
                  "rounded-md border px-2 py-0.5 font-mono text-xs",
                  draft.model === m ? "border-ink bg-ink text-white" : "border-silver-deep bg-white/70 text-graphite hover:text-ink",
                )}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      )}

      <AnimatePresence initial={false}>
        {(result || error) && (
          <motion.p
            role="status"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className={cn(
              "rounded-xl px-4 py-2.5 text-sm leading-relaxed",
              error || !result?.ok ? "bg-crit/[0.08] text-crit" : "bg-ok/10 text-ok",
            )}
          >
            {error ?? result?.message}
          </motion.p>
        )}
      </AnimatePresence>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={incomplete || busy !== null} className="btn btn-sm btn-ink">
          {busy === "save" ? "Сохраняем…" : saveLabel}
        </button>
        <button type="button" onClick={() => void test()} disabled={busy !== null || baseMissing} className="btn btn-sm btn-ghost">
          {busy === "test" ? "Проверяем…" : "Проверить ключ"}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="text-sm text-graphite underline underline-offset-4 hover:text-ink">
            Отмена
          </button>
        )}
      </div>
      <p className="text-xs leading-relaxed text-ash">
        {storage === "account"
          ? "Ключ хранится в вашем профиле в зашифрованном виде и никогда не показывается обратно — только последние 4 символа."
          : "Вы не вошли, поэтому подключение хранится только в этом браузере. Ключ уходит на сервер лишь в момент проверки и не сохраняется там."}
      </p>
    </form>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  secret,
  mono,
  wide,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  secret?: boolean;
  mono?: boolean;
  wide?: boolean;
}) {
  return (
    <label className={cn("block", wide && "sm:col-span-2")}>
      <span className="text-sm text-graphite">{label}</span>
      <input
        type={secret ? "password" : "text"}
        autoComplete={secret ? "new-password" : "off"}
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={cn("field mt-1.5", mono && "font-mono !text-sm")}
      />
    </label>
  );
}
