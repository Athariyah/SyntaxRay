import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Страница не найдена",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <div className="mx-auto max-w-2xl px-6 py-24 text-center">
      <p className="font-display text-[clamp(5rem,16vw,9rem)] font-bold leading-none tracking-[-0.06em] text-chrome" aria-hidden="true">
        404
      </p>
      <h1 className="mt-6 font-display text-3xl font-semibold tracking-[-0.035em] text-ink">Такой страницы нет</h1>
      <p className="mx-auto mt-4 max-w-md leading-relaxed text-graphite">
        Возможно, ссылка устарела или в адресе опечатка. Начните с главной или сразу отправьте код на проверку.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/" className="btn btn-md btn-ink">
          На главную
        </Link>
        <Link href="/new" className="btn btn-md btn-ghost">
          Проверить код
        </Link>
      </div>
    </div>
  );
}
