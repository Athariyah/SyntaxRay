"use client";

import { useId, useState, type CSSProperties } from "react";
import { AnimatedNumber } from "@/components/ui/animated-number";

/** Допущение калькулятора: доля ручной проверки, которую снимает пре-фильтр. */
const PREFILTER_SHARE = 0.4;
const TEAM_PRICE = 1490;

/**
 * Сколько стоит ручное ревью и сколько вернёт пре-фильтр.
 * Значения по умолчанию — пример из презентации: 10 старших
 * разработчиков по 300 тыс. ₽, 25% времени на ревью.
 */
export function RoiCalculator() {
  const [seniors, setSeniors] = useState(10);
  const [salary, setSalary] = useState(300);
  const [share, setShare] = useState(25);
  const [users, setUsers] = useState(30);

  const yearly = seniors * salary * 1000 * (share / 100) * 12;
  const returned = yearly * PREFILTER_SHARE;
  const tariff = users * TEAM_PRICE * 12;
  const net = returned - tariff;

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
      <div className="space-y-7">
        <Slider label="Старших разработчиков в команде" value={seniors} min={1} max={60} step={1} onChange={setSeniors} format={(v) => `${v}`} />
        <Slider label="Зарплата старшего, тыс. ₽ в месяц" value={salary} min={100} max={700} step={10} onChange={setSalary} format={(v) => `${v}`} />
        <Slider label="Время на ревью" value={share} min={5} max={40} step={1} onChange={setShare} format={(v) => `${v}%`} />
        <Slider label="Пользователей тарифа «Команда»" value={users} min={5} max={300} step={5} onChange={setUsers} format={(v) => `${v}`} />
        <p className="max-w-md text-xs leading-relaxed text-ash">
          Допущение: пре-фильтр снимает {Math.round(PREFILTER_SHARE * 100)}% ручной проверки. Эту цифру мы
          подтверждаем на пилоте, где сравниваем отчёты с ручным ревью.
        </p>
      </div>

      <dl className="grid content-start gap-px overflow-hidden rounded-[1.25rem] border border-silver-deep/70 bg-silver-deep/70 sm:grid-cols-2">
        <div className="bg-mist/90 p-6 sm:col-span-2">
          <dt className="text-sm text-graphite">Ручное ревью обходится в год</dt>
          <dd className="mt-2 font-display text-[clamp(2rem,4.4vw,3.25rem)] font-semibold leading-none tracking-[-0.03em] text-ink">
            <AnimatedNumber value={yearly} /> ₽
          </dd>
        </div>
        <div className="bg-mist/90 p-6">
          <dt className="text-sm text-graphite">Вернёт пре-фильтр</dt>
          <dd className="mt-2 font-display text-2xl font-semibold text-steel">
            <AnimatedNumber value={returned} /> ₽
          </dd>
        </div>
        <div className="bg-mist/90 p-6">
          <dt className="text-sm text-graphite">Стоимость «Команды» в год</dt>
          <dd className="mt-2 font-display text-2xl font-semibold text-ink">
            <AnimatedNumber value={tariff} /> ₽
          </dd>
        </div>
        <div className="bg-ink p-6 text-white sm:col-span-2">
          <dt className="text-sm text-white/70">{net >= 0 ? "Чистая экономия в год" : "Пока дороже ручного ревью на"}</dt>
          <dd className="mt-2 font-display text-3xl font-semibold">
            <AnimatedNumber value={Math.abs(net)} /> ₽
          </dd>
        </div>
      </dl>
    </div>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format: (v: number) => string;
}) {
  const id = useId();
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={id} className="text-sm text-graphite">
          {label}
        </label>
        <span className="font-display text-lg font-semibold tabular-nums text-ink">{format(value)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="range mt-3 w-full"
        style={{ "--range-pct": `${pct}%` } as CSSProperties}
      />
    </div>
  );
}
