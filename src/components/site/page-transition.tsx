"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Лёгкое появление страницы при навигации. Чистый CSS: новая страница
 * монтируется сразу и не ждёт exit-анимации предыдущей.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <main id="content" key={pathname} className="animate-page-in flex-1">
      {children}
    </main>
  );
}
