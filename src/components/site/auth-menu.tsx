"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type SessionUser = {
  id: number;
  email?: string | null;
  name?: string | null;
  image?: string | null;
  provider?: string | null;
};

/** Кнопка входа или аватар текущего пользователя в шапке. */
export function AuthMenu() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/session")
      .then((r) => (r.ok ? r.json() : { user: null }))
      .then((data: { user?: SessionUser | null }) => {
        if (alive) setUser(data.user ?? null);
      })
      .catch(() => {
        /* без сессии показываем кнопку входа */
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (loading) {
    return <span className="skeleton block h-9 w-20 !rounded-full" aria-hidden="true" />;
  }

  if (!user) {
    return (
      <Link href="/login" className="btn btn-sm btn-ghost">
        Войти
      </Link>
    );
  }

  const display = user.name ?? user.email ?? "Профиль";

  return (
    <div className="flex items-center gap-2">
      {user.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={user.image} alt="" className="h-8 w-8 rounded-full border border-silver-deep object-cover" />
      ) : (
        <span
          className="grid h-8 w-8 place-items-center rounded-full bg-brand font-display text-xs font-semibold text-white"
          aria-hidden="true"
        >
          {display.slice(0, 1).toUpperCase()}
        </span>
      )}
      <span className="hidden max-w-32 truncate text-sm text-ink lg:inline">{display}</span>
      {/* Выход — серверный роут с редиректом, поэтому обычная ссылка */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/api/auth/signout" className="btn btn-sm btn-ghost">
        Выйти
      </a>
    </div>
  );
}
