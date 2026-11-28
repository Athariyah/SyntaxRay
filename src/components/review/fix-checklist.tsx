"use client";

import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import type { WorkspaceFinding } from "@/lib/review-types";
import { cn } from "@/lib/cn";

interface Item {
  key: string;
  label: string;
  detail: string;
  severity: string;
}

/**
 * Чек-лист «Готовность к пересдаче»: отмечаете исправленное,
 * прогресс хранится в браузере.
 */
export function FixChecklist({
  publicId,
  actionItems,
  findings,
}: {
  publicId: string;
  actionItems: string[];
  findings: WorkspaceFinding[];
}) {
  const storageKey = `sr-checklist-${publicId}`;

  const items: Item[] = useMemo(() => {
    const list: Item[] = actionItems.slice(0, 8).map((label, i) => ({
      key: `action-${i}`,
      label,
      detail: "Из плана правок",
      severity: "minor",
    }));
    for (const f of findings) {
      if (list.length >= 14) break;
      if (f.severity !== "critical" && f.severity !== "major") continue;
      list.push({ key: `finding-${f.id}`, label: f.title, detail: `${f.filePath}:${f.line}`, severity: f.severity });
    }
    return list;
  }, [actionItems, findings]);

  const [done, setDone] = useState<Record<string, boolean>>({});
  const [loaded, setLoaded] = useState(false);

  // localStorage читаем после монтирования, чтобы разметка сервера и клиента совпала.
  useEffect(() => {
    const id = setTimeout(() => {
      try {
        const raw = localStorage.getItem(storageKey);
        setDone(raw ? (JSON.parse(raw) as Record<string, boolean>) : {});
      } catch {
        setDone({});
      }
      setLoaded(true);
    }, 0);
    return () => clearTimeout(id);
  }, [storageKey]);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(done));
    } catch {
      /* приватный режим — прогресс просто не сохранится */
    }
  }, [done, loaded, storageKey]);

  if (items.length === 0) return null;

  const doneCount = items.filter((i) => done[i.key]).length;
  const pct = Math.round((doneCount / items.length) * 100);

  return (
    <div className="rounded-[1.25rem] border border-silver-deep/70 bg-white/55 p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold text-ink">Готовность к пересдаче</h2>
          <p className="mt-1 text-sm text-graphite">
            Исправлено {doneCount} из {items.length}. Прогресс сохраняется в этом браузере.
          </p>
        </div>
        <span className="font-display text-2xl font-semibold tabular-nums text-ink">{pct}%</span>
      </div>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-silver" aria-hidden="true">
        <motion.div
          className="h-full rounded-full bg-brand"
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
        />
      </div>
      {pct === 100 && (
        <p className="mt-4 rounded-xl bg-ok/10 px-4 py-3 text-sm text-ok">
          Всё исправлено. Отправьте новую версию кода, чтобы сравнить баллы.
        </p>
      )}
      <ul className="mt-4 space-y-1.5">
        {items.map((item) => {
          const checked = !!done[item.key];
          return (
            <li key={item.key}>
              <label
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors",
                  checked ? "text-ash" : "text-ink hover:bg-white",
                )}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => setDone((d) => ({ ...d, [item.key]: !d[item.key] }))}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[#4f68ae]"
                />
                <span className="min-w-0">
                  <span className={cn("block leading-snug", checked && "line-through")}>{item.label}</span>
                  <span className="mt-0.5 flex items-center gap-1.5 truncate font-mono text-[11px] text-ash">
                    {(item.severity === "critical" || item.severity === "major") && (
                      <span
                        className={cn("h-1.5 w-1.5 shrink-0 rounded-full", item.severity === "critical" ? "bg-crit" : "bg-major")}
                        aria-hidden="true"
                      />
                    )}
                    {item.detail}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
