import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Секция лендинга с единым ритмом отступов и шириной. */
export function Section({
  id,
  children,
  className,
}: {
  id?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={cn("mx-auto max-w-[1240px] px-5 py-20 sm:px-8 sm:py-28", className)}>
      {children}
    </section>
  );
}

/** Заголовок секции: крупный широкий гротеск и короткий лид. */
export function SectionHeading({
  title,
  lead,
  className,
}: {
  title: ReactNode;
  lead?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("max-w-3xl", className)}>
      <h2 className="font-display text-[clamp(1.75rem,3.6vw,2.75rem)] font-semibold leading-[1.08] tracking-[-0.035em] text-balance text-ink">
        {title}
      </h2>
      {lead && <p className="mt-5 max-w-2xl text-lg leading-relaxed text-graphite text-pretty">{lead}</p>}
    </div>
  );
}
