import { cn } from "@/lib/cn";

/**
 * Знак СинтексПруф: угловые скобки кода, внутри которых
 * «доказательство» — галочка проверки. Плашка — фирменный
 * градиент мов → стальной синий.
 */
export function LogoMark({
  className,
  gradientId = "sp-mark",
  animated = false,
}: {
  className?: string;
  /** Уникальный id градиента, если знак встречается на странице несколько раз. */
  gradientId?: string;
  /** Галочка дорисовывается при появлении. */
  animated?: boolean;
}) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
          <stop stopColor="#9a7584" />
          <stop offset="1" stopColor="#4a63aa" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill={`url(#${gradientId})`} />
      <rect x="0.75" y="0.75" width="38.5" height="38.5" rx="10.25" fill="none" stroke="#fff" strokeOpacity="0.28" strokeWidth="1.5" />
      <path
        d="M14.6 12.4 9.2 20l5.4 7.6M25.4 12.4 30.8 20l-5.4 7.6"
        fill="none"
        stroke="#fff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="m16.6 20.4 2.7 2.8 4.3-6.2"
        fill="none"
        stroke="#fff"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={1}
        className={animated ? "logo-tick" : undefined}
      />
    </svg>
  );
}

export function Logo({ className, gradientId }: { className?: string; gradientId?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark className="h-9 w-9 shrink-0" gradientId={gradientId} animated />
      <span className="font-display text-[15px] font-semibold tracking-[-0.01em] text-ink">СинтексПруф</span>
    </span>
  );
}
