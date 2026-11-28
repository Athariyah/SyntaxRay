"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";

type Provider = { name: string; label: string; color: string; mode: "oauth" | "demo" | "off" };

/** Кнопки входа через российские сервисы. */
export function ProviderList() {
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/providers")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { providers?: Provider[] }) => {
        if (alive) setProviders(d.providers ?? []);
      })
      .catch(() => {
        if (alive) {
          setFailed(true);
          setProviders([]);
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  if (providers === null) {
    return (
      <div className="space-y-3" aria-busy="true">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="skeleton h-[68px]" />
        ))}
      </div>
    );
  }

  if (providers.length === 0) {
    return (
      <p role="alert" className="rounded-2xl bg-crit/[0.08] px-5 py-4 text-sm text-crit">
        {failed ? "Не удалось загрузить способы входа. Обновите страницу." : "Способы входа не настроены на сервере."}
      </p>
    );
  }

  const anyAvailable = providers.some((p) => p.mode !== "off");
  const anyDemo = providers.some((p) => p.mode === "demo");

  return (
    <>
      <ul className="space-y-3">
        {providers.map((p, i) => (
          <motion.li
            key={p.name}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 * i, duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          >
            {p.mode === "off" ? (
              <div
                aria-disabled="true"
                className="flex items-center gap-4 rounded-2xl border border-dashed border-silver-deep/80 px-4 py-3.5 opacity-60"
              >
                <ProviderIcon name={p.name} color={p.color} />
                <span className="flex-1 font-medium text-graphite">{p.label}</span>
                <span className="text-xs text-ash">не подключён</span>
              </div>
            ) : (
              /* Вход — серверный редирект на OAuth, поэтому обычная ссылка */
              <a
                href={`/api/auth/${p.name}`}
                className="group flex items-center gap-4 rounded-2xl border border-silver-deep/70 bg-white/70 px-4 py-3.5 transition-all hover:border-ash hover:bg-white hover:shadow-[0_12px_30px_-20px_rgba(20,22,28,0.5)]"
              >
                <ProviderIcon name={p.name} color={p.color} />
                <span className="flex-1 font-medium text-ink">Войти через {p.label}</span>
                {p.mode === "demo" && (
                  <span className="rounded-full border border-silver-deep px-2 py-0.5 text-[11px] text-graphite">демо</span>
                )}
                <svg viewBox="0 0 16 16" className="h-4 w-4 text-ash transition-transform group-hover:translate-x-0.5" aria-hidden="true">
                  <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </a>
            )}
          </motion.li>
        ))}
      </ul>
      {!anyAvailable && (
        <p className="mt-4 text-sm leading-relaxed text-graphite">
          На этом сервере вход ещё не настроен. Проверять код можно и без профиля.
        </p>
      )}
      {anyDemo && (
        <p className="mt-4 text-xs leading-relaxed text-ash">
          «Демо» — ключи провайдера не заданы, поэтому вход создаёт тестовый профиль без обращения к сервису.
        </p>
      )}
    </>
  );
}

function ProviderIcon({ name, color }: { name: string; color: string }) {
  const box = "grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl";
  if (name === "max" || name === "gosuslugi") {
    return (
      <span className={`${box} border border-silver-deep/60 bg-white`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/auth/${name}.svg`} alt="" className="h-full w-full object-contain" />
      </span>
    );
  }
  if (name === "vk") {
    return (
      <span className={box} style={{ background: color }}>
        <svg viewBox="0 0 28 28" className="h-6 w-6 text-white" aria-hidden="true">
          <path
            fill="currentColor"
            d="M14.8 20.4c-6.1 0-9.6-4.2-9.8-11.2h3.1c.1 5.1 2.4 7.3 4.1 7.8V9.2h3v4.4c1.7-.2 3.4-2.2 4-4.4h3c-.5 2.7-2.6 4.7-4.1 5.6 1.5.7 4 2.5 5 5.6h-3.3c-.7-2.1-2.2-3.7-4.6-4v4h-.4Z"
          />
        </svg>
      </span>
    );
  }
  return (
    <span className={`${box} font-display text-lg font-bold text-white`} style={{ background: color }} aria-hidden="true">
      Я
    </span>
  );
}
