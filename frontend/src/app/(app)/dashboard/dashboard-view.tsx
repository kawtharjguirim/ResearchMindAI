"use client";

// Personal dashboard: the user's activity by day, by week and by year, with animated charts and filters.
import { useCallback, useEffect, useState, type MouseEvent } from "react";
import { CountUp } from "@/components/animated-amount";
import { Icon, type IconName } from "@/components/icons";
import { card } from "@/components/ui";
import { dashboardApi, TYPE_META, TYPES, type ActivityType, type Bucket, type Dashboard, type Period } from "@/lib/dashboard";

const PERIODS: [Period, string][] = [
  ["day", "Day"],
  ["week", "Week"],
  ["year", "Year"],
];

// Light that follows the pointer over a card (CSS `.spot` in globals.css).
function spotlight(e: MouseEvent<HTMLDivElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
}

const zeros = (): Record<ActivityType, number> => Object.fromEntries(TYPES.map((t) => [t, 0])) as Record<ActivityType, number>;

// Adds the buckets together, type by type.
function sumTypes(list: Bucket[]): Record<ActivityType, number> {
  const out = zeros();
  for (const b of list) for (const t of TYPES) out[t] += b.by_type[t];
  return out;
}

const dayOf = (iso: string) => new Date(`${iso}T00:00:00`);

function shortLabel(start: string, period: Period) {
  const d = dayOf(start);
  return period === "year" ? d.toLocaleDateString(undefined, { month: "short" }) : d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function fullLabel(start: string, period: Period) {
  const d = dayOf(start);
  if (period === "week") return `Week of ${d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;
  if (period === "year") return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

// "2 hours ago", "yesterday"…
const relative = typeof Intl !== "undefined" ? new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }) : null;
function ago(iso: string) {
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000;
  for (const [unit, size] of [["day", 86400], ["hour", 3600], ["minute", 60]] as const) {
    if (Math.abs(seconds) >= size) return relative?.format(Math.round(seconds / size), unit) ?? iso;
  }
  return relative?.format(0, "minute") ?? "now";
}

export function DashboardView() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [period, setPeriod] = useState<Period>("day");
  const [hidden, setHidden] = useState<ActivityType[]>([]);
  const [hover, setHover] = useState<number | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async (year?: number) => {
    setError("");
    try {
      setData(await dashboardApi.get(year));
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!data) {
    return (
      <div className="mx-auto max-w-[1200px] px-5 py-8 sm:px-8">
        <h1 className="text-3xl font-bold text-gray-800 dark:text-white/90">Dashboard</h1>
        {error ? (
          <p className="mt-6 text-sm text-error-500">{error}</p>
        ) : (
          <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className={`${card} h-32 animate-pulse`} />
            ))}
          </div>
        )}
      </div>
    );
  }

  const active = TYPES.filter((t) => !hidden.includes(t));
  const buckets = period === "day" ? data.days : period === "week" ? data.weeks : data.months;
  const sumOf = (b: Bucket) => active.reduce((s, t) => s + b.by_type[t], 0);
  const max = Math.max(1, ...buckets.map(sumOf));
  const totals = sumTypes(buckets);
  const grand = active.reduce((s, t) => s + totals[t], 0);
  const showLabel = (i: number) => buckets.length <= 12 || i % 3 === 0;
  const hovered = hover !== null ? buckets[hover] : undefined;

  return (
    <div className="mx-auto max-w-[1200px] px-5 py-8 sm:px-8">
      {/* Header and filters */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="bg-gradient-to-r from-primary-600 via-violet-500 to-fuchsia-500 bg-clip-text text-3xl font-bold text-transparent dark:from-primary-300 dark:via-violet-300 dark:to-fuchsia-300">
            Dashboard
          </h1>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">Your activity, day by day, week by week and year by year.</p>
        </div>
        <PeriodSwitch value={period} onChange={setPeriod} />
      </div>

      {period === "year" && (
        <div className="mt-5 flex flex-wrap gap-2">
          {[...data.years].reverse().map((y) => (
            <button
              key={y.year}
              type="button"
              aria-pressed={data.year === y.year}
              onClick={() => load(y.year)}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition hover:-translate-y-0.5 ${
                data.year === y.year
                  ? "bg-gray-900 text-white dark:bg-white dark:text-gray-900"
                  : "border border-gray-200 bg-white text-gray-600 dark:border-white/10 dark:bg-white/5 dark:text-gray-300"
              }`}
            >
              {y.year}
              <span className="ml-2 text-xs opacity-70">{y.total}</span>
            </button>
          ))}
        </div>
      )}

      {/* Key figures */}
      <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icon="folder" label="Projects" value={data.totals.project} caption={`${data.year_totals.project} in ${data.year}`} color="#7a5af8" />
        <Kpi icon="library" label="Sources" value={data.totals.source} caption={`${data.year_totals.source} in ${data.year}`} color="#1C9EF6" />
        <Kpi icon="chat" label="Questions asked" value={data.totals.question} caption={`${data.year_totals.question} in ${data.year}`} color="#f472b6" />
        <Kpi icon="bar" label="All actions" value={data.totals.all} caption={`${data.year_totals.all} in ${data.year}`} color="#12b76a" />
      </div>

      {/* Chart and breakdown */}
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <section className={`${card} p-6 lg:col-span-2`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Activity</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {period === "day" ? "Last 30 days" : period === "week" ? "Last 12 weeks" : `Months of ${data.year}`}
              </p>
            </div>
            <Legend hidden={hidden} onToggle={(t, on) => setHidden((h) => (on ? [...h, t] : h.filter((x) => x !== t)))} />
          </div>

          <div className="relative mt-8">
            <div key={`${period}-${data.year}-${hidden.join(",")}`} className="flex h-56 items-end gap-1.5 sm:gap-2">
              {buckets.map((b, i) => (
                <div
                  key={b.start}
                  className="flex h-full min-w-0 flex-1 items-end"
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                >
                  <div
                    className="grow-y flex w-full flex-col-reverse overflow-hidden rounded-t-md transition-[height] duration-700 ease-out hover:brightness-110"
                    style={{ height: `${(sumOf(b) / max) * 100}%`, animationDelay: `${i * 30}ms` }}
                  >
                    {active.map((t) =>
                      b.by_type[t] > 0 ? <div key={t} style={{ flex: b.by_type[t], background: TYPE_META[t].color }} /> : null,
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-1.5 sm:gap-2">
              {buckets.map((b, i) => (
                <span key={b.start} className="min-w-0 flex-1 truncate text-center text-[11px] text-gray-400">
                  {showLabel(i) ? shortLabel(b.start, period) : ""}
                </span>
              ))}
            </div>

            {hovered && hover !== null && (
              <div
                className="pointer-events-none absolute top-0 z-10 w-52 -translate-x-1/2 rounded-xl border border-gray-200 bg-white p-3 text-xs shadow-theme-lg dark:border-white/10 dark:bg-dark-secondary"
                style={{ left: `${((hover + 0.5) / buckets.length) * 100}%` }}
              >
                <p className="font-semibold text-gray-800 dark:text-white/90">{fullLabel(hovered.start, period)}</p>
                <p className="mt-1 text-gray-500 dark:text-gray-400">{sumOf(hovered)} actions</p>
                <ul className="mt-2 space-y-1">
                  {active.map((t) => (
                    <li key={t} className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2">
                        <span className="size-2 rounded-full" style={{ background: TYPE_META[t].color }} />
                        {TYPE_META[t].label}
                      </span>
                      <span className="tabular-nums">{hovered.by_type[t]}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {grand === 0 && (
              <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-sm text-gray-400">No activity in this period yet.</p>
            )}
          </div>
        </section>

        <div className="grid content-start gap-6">
          <section className={`${card} p-6`}>
            <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Breakdown</h2>
            <div className="mt-5 flex items-center gap-6">
              <Donut totals={totals} active={active} />
              <ul className="min-w-0 flex-1 space-y-2.5">
                {active.map((t) => (
                  <li key={t} className="flex items-center justify-between gap-3 text-sm">
                    <span className="flex min-w-0 items-center gap-2 text-gray-600 dark:text-gray-300">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ background: TYPE_META[t].color }} />
                      <span className="truncate">{TYPE_META[t].label}</span>
                    </span>
                    <span className="tabular-nums text-gray-800 dark:text-white/90">
                      <CountUp value={totals[t]} />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section className={`${card} p-6`}>
            <p className="text-sm text-gray-500 dark:text-gray-400">Current streak</p>
            <p className="mt-2 text-4xl font-semibold text-gray-800 dark:text-white/90">
              <CountUp value={data.streak} />
              <span className="ml-2 text-base font-normal text-gray-500">{data.streak === 1 ? "day" : "days"}</span>
            </p>
            <div className="mt-5 grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-gray-500 dark:text-gray-400">Active days in {data.year}</p>
                <p className="mt-1 text-xl font-semibold text-gray-800 dark:text-white/90">
                  <CountUp value={data.active_days} />
                </p>
              </div>
              <div>
                <p className="text-gray-500 dark:text-gray-400">Best day</p>
                <p className="mt-1 text-xl font-semibold text-gray-800 dark:text-white/90">
                  {data.best_day ? <CountUp value={data.best_day.total} /> : "—"}
                </p>
                {data.best_day && (
                  <p className="text-xs text-gray-400">{dayOf(data.best_day.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</p>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Calendar and recent activity */}
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <section className={`${card} p-6 lg:col-span-2`}>
          <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Calendar {data.year}</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">Each square is a day. Darker means more actions.</p>
          <Heatmap key={data.year} year={data.year} cells={data.heatmap} />
        </section>

        <section className={`${card} p-6`}>
          <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Recent activity</h2>
          <ul className="mt-4 divide-y divide-gray-100 dark:divide-white/10">
            {data.recent.length === 0 && (
              <li className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">
                No activity yet. Create a project or import a source to start.
              </li>
            )}
            {data.recent.map((r, i) => (
              <li key={`${r.when}-${i}`} className="pop-in flex items-center gap-3 py-3" style={{ animationDelay: `${i * 40}ms` }}>
                <span
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl text-white"
                  style={{ background: TYPE_META[r.type].color }}
                >
                  <Icon name={TYPE_META[r.type].icon} className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-gray-800 dark:text-white/90">{r.label}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {TYPE_META[r.type].label} · {ago(r.when)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

function PeriodSwitch({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const index = PERIODS.findIndex(([p]) => p === value);
  return (
    <div className="relative inline-grid grid-cols-3 rounded-full bg-gray-100 p-1.5 dark:bg-white/5" role="tablist" aria-label="Period">
      <span
        aria-hidden
        className="absolute bottom-1.5 top-1.5 rounded-full bg-white shadow-theme-xs transition-transform duration-300 ease-out dark:bg-white/15"
        style={{ left: 6, width: "calc((100% - 12px) / 3)", transform: `translateX(${index * 100}%)` }}
      />
      {PERIODS.map(([p, label]) => (
        <button
          key={p}
          type="button"
          role="tab"
          aria-selected={value === p}
          onClick={() => onChange(p)}
          className={`relative z-10 h-9 w-24 rounded-full text-sm font-medium transition ${
            value === p ? "text-gray-800 dark:text-white" : "text-gray-500 dark:text-gray-400"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Legend({ hidden, onToggle }: { hidden: ActivityType[]; onToggle: (t: ActivityType, on: boolean) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {TYPES.map((t) => {
        const on = !hidden.includes(t);
        return (
          <button
            key={t}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(t, !on)}
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition hover:-translate-y-0.5 ${
              on
                ? "border-transparent bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-200"
                : "border-gray-200 text-gray-400 line-through dark:border-white/10"
            }`}
          >
            <span className="size-2.5 rounded-full" style={{ background: TYPE_META[t].color }} />
            {TYPE_META[t].label}
          </button>
        );
      })}
    </div>
  );
}

function Kpi({ icon, label, value, caption, color }: { icon: IconName; label: string; value: number; caption: string; color: string }) {
  return (
    <div
      onMouseMove={spotlight}
      className={`spot ${card} relative overflow-hidden p-5 transition duration-300 hover:-translate-y-1 hover:shadow-theme-lg`}
    >
      <div className="flex items-center justify-between">
        <span className="inline-flex size-10 items-center justify-center rounded-xl text-white shadow-md" style={{ background: color }}>
          <Icon name={icon} className="size-5" />
        </span>
        <span className="text-xs text-gray-400">{caption}</span>
      </div>
      <p className="mt-4 text-3xl font-semibold tabular-nums text-gray-800 dark:text-white/90">
        <CountUp value={value} />
      </p>
      <p className="text-sm text-gray-500 dark:text-gray-400">{label}</p>
    </div>
  );
}

function Donut({ totals, active }: { totals: Record<ActivityType, number>; active: ActivityType[] }) {
  const grand = active.reduce((s, t) => s + totals[t], 0);
  const radius = 46;
  let start = 0;
  return (
    <div className="relative size-40 shrink-0">
      <svg viewBox="0 0 120 120" className="-rotate-90 size-full">
        <circle cx="60" cy="60" r={radius} fill="none" strokeWidth="14" className="stroke-gray-100 dark:stroke-white/10" />
        {active.map((t) => {
          const share = grand ? (totals[t] / grand) * 100 : 0;
          const segment = (
            <circle
              key={t}
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              strokeWidth="14"
              stroke={TYPE_META[t].color}
              pathLength={100}
              strokeDasharray={`${share} ${100 - share}`}
              strokeDashoffset={-start}
              style={{ transition: "stroke-dasharray 0.8s ease, stroke-dashoffset 0.8s ease" }}
            />
          );
          start += share;
          return segment;
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <p className="text-2xl font-semibold tabular-nums text-gray-800 dark:text-white/90">
          <CountUp value={grand} />
        </p>
        <p className="text-xs text-gray-500 dark:text-gray-400">actions</p>
      </div>
    </div>
  );
}

// Five shades of the brand colour, from no activity (0) to the busiest days.
const SHADES = [
  "bg-gray-100 dark:bg-white/5",
  "bg-primary-100 dark:bg-primary-500/25",
  "bg-primary-300 dark:bg-primary-500/45",
  "bg-primary-400 dark:bg-primary-500/65",
  "bg-primary-600 dark:bg-primary-400",
];

function Heatmap({ year, cells }: { year: number; cells: { date: string; total: number }[] }) {
  const busiest = Math.max(1, ...cells.map((c) => c.total));
  const shade = (n: number) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / busiest) * 4)));
  // Weeks start on Monday: the first column is padded so each day lands on its weekday.
  const padding = Array.from({ length: (new Date(year, 0, 1).getDay() + 6) % 7 }, () => null);
  return (
    <div className="mt-6 overflow-x-auto pb-2">
      <div className="grid w-max grid-flow-col grid-rows-7 gap-1">
        {[...padding, ...cells].map((c, i) =>
          c ? (
            <span
              key={c.date}
              title={`${c.date}: ${c.total} actions`}
              className={`fade-cell size-3 rounded-[3px] transition-transform hover:scale-150 ${SHADES[shade(c.total)]}`}
              style={{ animationDelay: `${Math.floor(i / 7) * 14}ms` }}
            />
          ) : (
            <span key={`pad-${i}`} className="size-3" />
          ),
        )}
      </div>
    </div>
  );
}
