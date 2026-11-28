import type { Metadata } from "next";
import { LogoMark } from "@/components/brand/logo";
import { ProviderList } from "@/components/auth/provider-list";

export const metadata: Metadata = { title: "Вход" };

/** Коды ошибок из /api/auth/* → понятный текст. */
const LOGIN_ERRORS: Record<string, string> = {
  access_denied: "Вы отменили вход у провайдера. Попробуйте ещё раз или выберите другой способ.",
  state_mismatch: "Сессия входа устарела или открыта в другой вкладке. Начните вход заново.",
  token_exchange_failed: "Провайдер не подтвердил вход. Попробуйте ещё раз через минуту.",
  userinfo_failed: "Не удалось получить профиль у провайдера. Попробуйте ещё раз.",
  provider_off: "Этот способ входа не подключён на сервере. Выберите другой.",
  provider_error: "Провайдер вернул ошибку. Попробуйте ещё раз или выберите другой способ.",
  db_unavailable: "Хранилище профилей сейчас недоступно. Повторите вход через минуту.",
  no_secret: "Вход отключён: на сервере не задан NEXTAUTH_SECRET.",
  unknown_provider: "Такого способа входа нет.",
  no_code: "Провайдер не передал код подтверждения. Начните вход заново.",
  account_broken: "Профиль повреждён. Обратитесь к администратору сервиса.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const { error } = await searchParams;
  const code = Array.isArray(error) ? error[0] : error;
  const errorText = code ? (LOGIN_ERRORS[code] ?? "Вход не удался. Попробуйте ещё раз.") : null;

  return (
    <div className="mx-auto grid max-w-[1240px] grid-cols-1 gap-12 px-5 pb-8 pt-10 sm:px-8 sm:pt-16 lg:grid-cols-[1fr_440px] lg:gap-20">
      <div className="lg:pt-6">
        <LogoMark className="h-14 w-14" gradientId="sp-mark-login" animated />
        <h1 className="mt-8 font-display text-[clamp(2rem,4.2vw,3.25rem)] font-semibold leading-[1.04] tracking-[-0.045em] text-ink">
          Войдите, чтобы работы сохранялись в профиле
        </h1>
        <p className="mt-5 max-w-lg text-lg leading-relaxed text-graphite">
          Без входа проверка тоже работает. Профиль нужен, чтобы видеть свои ревью с любого устройства и делиться ими с
          преподавателем или тимлидом.
        </p>
        <dl className="mt-10 grid max-w-lg gap-5 sm:grid-cols-2">
          <div>
            <dt className="font-medium text-ink">Госуслуги</dt>
            <dd className="mt-1 text-sm leading-relaxed text-graphite">Подтверждённый профиль для вузов и государственных программ.</dd>
          </div>
          <div>
            <dt className="font-medium text-ink">Яндекс ID</dt>
            <dd className="mt-1 text-sm leading-relaxed text-graphite">Одна учётная запись для всех сервисов Яндекса.</dd>
          </div>
          <div>
            <dt className="font-medium text-ink">VK ID</dt>
            <dd className="mt-1 text-sm leading-relaxed text-graphite">Быстрый вход без пароля.</dd>
          </div>
          <div>
            <dt className="font-medium text-ink">MAX</dt>
            <dd className="mt-1 text-sm leading-relaxed text-graphite">Удобно для хакатонов и командных чатов.</dd>
          </div>
        </dl>
      </div>

      <div className="h-fit rounded-[1.5rem] border border-silver-deep/70 bg-white/60 p-6 shadow-[0_30px_60px_-40px_rgba(20,22,28,0.45)] sm:p-8">
        <p className="font-display text-lg font-semibold text-ink">Способ входа</p>
        {errorText && (
          <p role="alert" className="mt-4 rounded-2xl bg-crit/[0.08] px-4 py-3 text-sm leading-relaxed text-crit">
            {errorText}
          </p>
        )}
        <div className="mt-6">
          <ProviderList />
        </div>
        <p className="mt-6 text-xs leading-relaxed text-ash">
          Нажимая «Войти», вы соглашаетесь на обработку данных профиля. Мы получаем только имя, адрес почты и аватар —
          токены провайдера не сохраняются.
        </p>
      </div>
    </div>
  );
}
