import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { JetBrains_Mono, Onest, Unbounded } from "next/font/google";
import { SiteHeader } from "@/components/site/site-header";
import { SiteFooter } from "@/components/site/site-footer";
import { PageTransition } from "@/components/site/page-transition";
import "./globals.css";

// Широкий гротеск для заголовков — перекликается с вытянутым
// словесным знаком из презентации.
const unbounded = Unbounded({
  subsets: ["latin", "cyrillic"],
  weight: "variable",
  variable: "--font-unbounded",
  display: "swap",
});

// Современный русский гротеск для текста и интерфейса.
const onest = Onest({
  subsets: ["latin", "cyrillic"],
  weight: "variable",
  variable: "--font-onest",
  display: "swap",
});

// Моноширинный — только для кода и формул сложности.
const jetbrains = JetBrains_Mono({
  subsets: ["latin", "cyrillic"],
  weight: "variable",
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "СинтексПруф — анализ и ИИ-ревью программного кода",
    template: "%s — СинтексПруф",
  },
  description:
    "Платформа автоматизированного анализа и ИИ-ревью программного кода: проверка алгоритмов, контроль происхождения кода и безопасности. YandexGPT и GigaChat, песочница Docker, вход через Госуслуги, Яндекс и VK.",
};

export const viewport: Viewport = {
  themeColor: "#eceef3",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="ru"
      className={`${unbounded.variable} ${onest.variable} ${jetbrains.variable}`}
      suppressHydrationWarning
    >
      <body className="antialiased">
        <a
          href="#content"
          className="sr-only z-[100] rounded-full bg-ink px-4 py-2 text-sm text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
        >
          Перейти к содержимому
        </a>
        <div className="relative z-10 flex min-h-screen flex-col">
          <SiteHeader />
          <PageTransition>{children}</PageTransition>
          <SiteFooter />
        </div>
      </body>
    </html>
  );
}
