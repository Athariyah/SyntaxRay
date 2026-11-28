import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { CONTACTS } from "@/lib/site-content";

export function SiteFooter() {
  return (
    <footer className="relative mt-24 border-t border-silver">
      <div className="mx-auto grid max-w-[1240px] gap-10 px-5 py-12 sm:px-8 md:grid-cols-[1.4fr_1fr_1fr]">
        <div className="max-w-sm">
          <Logo gradientId="sp-mark-footer" />
          <p className="mt-4 text-sm leading-relaxed text-graphite">
            Платформа автоматизированного анализа и ИИ-ревью программного кода. Проект акселератора TECHNET
            Дагестанского государственного университета.
          </p>
        </div>

        <nav aria-label="Разделы сайта" className="text-sm">
          <p className="font-display text-xs font-semibold text-ink">Продукт</p>
          <ul className="mt-4 space-y-2.5 text-graphite">
            <li>
              <Link href="/new" className="hover:text-ink">
                Проверить код
              </Link>
            </li>
            <li>
              <Link href="/dashboard" className="hover:text-ink">
                Дашборд
              </Link>
            </li>
            <li>
              <Link href="/#pricing" className="hover:text-ink">
                Тарифы
              </Link>
            </li>
            <li>
              <Link href="/docs" className="hover:text-ink">
                Документация
              </Link>
            </li>
          </ul>
        </nav>

        <div className="text-sm">
          <p className="font-display text-xs font-semibold text-ink">Связаться</p>
          <ul className="mt-4 space-y-2.5 text-graphite">
            <li>{CONTACTS.person}</li>
            <li>
              <a href={`mailto:${CONTACTS.email}`} className="hover:text-ink">
                {CONTACTS.email}
              </a>
            </li>
            <li>
              <a href={`tel:${CONTACTS.phoneHref}`} className="hover:text-ink">
                {CONTACTS.phone}
              </a>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-silver/70">
        <p className="mx-auto max-w-[1240px] px-5 py-5 text-xs text-ash sm:px-8">
          © 2026 СинтексПруф. Анализ C, C++, Python и ещё 21 языка.
        </p>
      </div>
    </footer>
  );
}
