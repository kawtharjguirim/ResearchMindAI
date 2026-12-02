"use client";

// Building blocks of the dashboard: hero, indicators with trends, the activity chart, projects,
// getting-started list, insights, quick actions and the recent-activity timeline.
import Link from "next/link";
import { useEffect, useState, type MouseEvent } from "react";
import { CountUp } from "@/components/animated-amount";
import { Icon, type IconName } from "@/components/icons";
import { Badge, card } from "@/components/ui";
import { type Project, type ProjectStatus } from "@/lib/api";
import { RANGES, TYPES, TYPE_META, type ActivityType, type Bucket, type Dashboard, type Range, type Trend } from "@/lib/dashboard";

// Light that follows the pointer over a card (CSS `.spot` in globals.css).
export function spotlight(e: MouseEvent<HTMLDivElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
}

export const dayOf = (iso: string) => new Date(`${iso}T00:00:00`);

// "2 hours ago", "yesterday"…
const relative = typeof Intl !== "undefined" ? new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }) : null;
export function ago(iso: string) {
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000;
  for (const [unit, size] of [["day", 86400], ["hour", 3600], ["minute", 60]] as const) {
    if (Math.abs(seconds) >= size) return relative?.format(Math.round(seconds / size), unit) ?? iso;
  }
  return relative?.format(0, "minute") ?? "now";
}

export function Hero({
  name,
  lastActivity,
  totals,
}: {
  name: string;
  lastActivity: string | null;
  totals: Dashboard["totals"];
}) {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const today = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  return (
    <section className={`${card} relative flex h-full flex-col justify-between overflow-hidden p-7 lg:col-span-2`}>
      <div
        aria-hidden
        className="pointer-events-none absolute -right-24 -top-28 size-96 rounded-full bg-gradient-to-br from-primary-200 via-violet-200 to-fuchsia-200 opacity-60 blur-3xl dark:from-primary-500/30 dark:via-violet-500/20 dark:to-fuchsia-500/20"
      />
      <div className="relative">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-500 dark:text-gray-400">
          <span className="inline-flex items-center gap-1.5">
            <Icon name="clock" className="size-4" />
            {today}
          </span>
          <span aria-hidden>·</span>
          <span>{lastActivity ? `Last activity ${ago(lastActivity)}` : "No activity yet"}</span>
        </p>
        <h2 className="mt-2 text-3xl font-bold text-gray-800 dark:text-white/90">
          {greeting}
          {name ? `, ${name}` : ""}
        </h2>
        <p className="mt-2 max-w-lg text-sm text-gray-500 dark:text-gray-400">Here is where your research stands today.</p>
      </div>
      <div className="relative mt-8 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap gap-5 text-sm">
          <span className="text-gray-500 dark:text-gray-400">
            <strong className="text-gray-800 dark:text-white/90">{totals.project}</strong> projects
          </span>
          <span className="text-gray-500 dark:text-gray-400">
            <strong className="text-gray-800 dark:text-white/90">{totals.source}</strong> sources
          </span>
          <span className="text-gray-500 dark:text-gray-400">
            <strong className="text-gray-800 dark:text-white/90">{totals.question}</strong> questions
          </span>
        </div>
        <Link
          href="/projects"
          className="cta-aurora inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold text-white shadow-lg transition hover:-translate-y-0.5"
        >
          <Icon name="plus" className="size-4" />
          New project
        </Link>
      </div>
    </section>
  );
}

export function Checklist({ totals }: { totals: Dashboard["totals"] }) {
  const steps: [boolean, string, string][] = [
    [totals.project > 0, "Create your first project", "/projects"],
    [totals.source > 0, "Import a source", "/sources"],
    [totals.question > 0, "Ask the assistant a question", "/assistant"],
    [totals.research > 0, "Build your Research Twin", "/research-twin"],
    [totals.team > 0, "Invite a teammate", "/team"],
  ];
  const done = steps.filter(([ok]) => ok).length;
  return (
    <section className={`${card} flex h-full flex-col p-6`}>
      <div className="flex items-center gap-5">
        <div className="relative size-16 shrink-0">
          <svg viewBox="0 0 64 64" className="-rotate-90 size-full">
            <circle cx="32" cy="32" r="26" fill="none" strokeWidth="6" className="stroke-gray-100 dark:stroke-white/10" />
            <circle
              cx="32"
              cy="32"
              r="26"
              fill="none"
              strokeWidth="6"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={`${(done / steps.length) * 100} 100`}
              className="stroke-primary-500"
              style={{ transition: "stroke-dasharray 1s ease" }}
            />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold text-gray-800 dark:text-white/90">
            {done}/{steps.length}
          </span>
        </div>
        <div>
          <h2 className="font-semibold text-gray-800 dark:text-white/90">Getting started</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {done === steps.length ? "All done. Your workspace is set up." : "Complete these steps to get the most out of ResearchMind."}
          </p>
        </div>
      </div>
      <ul className="mt-5 flex-1 space-y-1.5">
        {steps.map(([ok, label, href], i) => (
          <li key={label} className="fade-cell" style={{ animationDelay: `${i * 70}ms` }}>
            <Link href={href} className="flex items-center gap-3 rounded-xl px-2 py-2 text-sm transition hover:bg-gray-50 dark:hover:bg-white/5">
              <span
                className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full ${
                  ok ? "bg-success-600 text-white" : "border-2 border-gray-200 dark:border-white/20"
                }`}
              >
                {ok && <Icon name="check" className="size-3.5" />}
              </span>
              <span className={ok ? "text-gray-400 line-through dark:text-gray-500" : "text-gray-700 dark:text-gray-200"}>{label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Kpi({
  icon,
  label,
  value,
  trend,
  caption,
  color,
  index,
}: {
  icon: IconName;
  label: string;
  value: number;
  trend: Trend;
  caption: string;
  color: string;
  index: number;
}) {
  const flat = trend.change === 0;
  const up = trend.change > 0;
  return (
    <div
      onMouseMove={spotlight}
      className={`spot ${card} fade-cell relative overflow-hidden p-5 transition duration-300 hover:-translate-y-1 hover:shadow-theme-lg`}
      style={{ animationDelay: `${index * 80}ms` }}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="inline-flex size-11 items-center justify-center rounded-xl text-white shadow-md" style={{ background: color }}>
          <Icon name={icon} className="size-5" />
        </span>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
            flat
              ? "bg-gray-100 text-gray-500 dark:bg-white/10 dark:text-gray-300"
              : up
                ? "bg-success-50 text-success-600 dark:bg-success-600/15 dark:text-[#6CE9A6]"
                : "bg-error-50 text-error-600 dark:bg-error-500/15 dark:text-[#FDA29B]"
          }`}
        >
          {!flat && <Icon name="arrowLeft" className={`size-3 ${up ? "rotate-90" : "-rotate-90"}`} />}
          {up ? "+" : ""}
          {trend.change}%
        </span>
      </div>
      <p className="mt-4 text-3xl font-semibold tabular-nums text-gray-800 dark:text-white/90">
        <CountUp value={value} />
      </p>
      <p className="text-sm text-gray-500 dark:text-gray-400">{label}</p>
      <p className="mt-2 text-xs text-gray-400">{caption}</p>
    </div>
  );
}

// Day / Week / Year switch with a sliding indicator.
export function ViewSwitch({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  const index = Math.max(0, RANGES.findIndex((r) => r.key === value));
  return (
    <div className="relative inline-grid grid-cols-3 rounded-full bg-gray-100 p-1.5 dark:bg-white/5" role="tablist" aria-label="Activity view">
      <span
        aria-hidden
        className="absolute bottom-1.5 top-1.5 rounded-full bg-white shadow-theme-xs transition-transform duration-300 ease-out dark:bg-white/15"
        style={{ left: 6, width: "calc((100% - 12px) / 3)", transform: `translateX(${index * 100}%)` }}
      />
      {RANGES.map((r) => (
        <button
          key={r.key}
          type="button"
          role="tab"
          aria-selected={value === r.key}
          onClick={() => onChange(r.key)}
          className={`relative z-10 h-9 w-24 rounded-full text-sm font-medium transition ${
            value === r.key ? "text-gray-800 dark:text-white" : "text-gray-500 dark:text-gray-400"
          }`}
        >
          {r.label}
        </button>
      ))}
    </div>
  );
}

export function Legend({ hidden, onToggle }: { hidden: ActivityType[]; onToggle: (t: ActivityType, on: boolean) => void }) {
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

export function ActivityChart({
  series,
  unit,
  hidden,
}: {
  series: Bucket[];
  unit: "day" | "week" | "month";
  hidden: ActivityType[];
}) {
  const [hover, setHover] = useState<number | null>(null);
  const active = TYPES.filter((t) => !hidden.includes(t));
  const sumOf = (b: Bucket) => active.reduce((s, t) => s + b.by_type[t], 0);
  const max = Math.max(1, ...series.map(sumOf));
  const grand = series.reduce((s, b) => s + sumOf(b), 0);
  const step = Math.ceil(series.length / 10);
  const short = (iso: string) => {
    const d = dayOf(iso);
    if (unit === "month") return d.toLocaleDateString(undefined, { month: "short" });
    if (unit === "week") return `Week ${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
    return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
  };
  const full = (iso: string) => {
    const d = dayOf(iso);
    if (unit === "week") return `Week of ${d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;
    if (unit === "month") return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  };
  const hovered = hover !== null ? series[hover] : undefined;

  return (
    <div className="relative flex flex-1 flex-col">
      <div className="relative flex min-h-[260px] flex-1 pt-7">
        {/* Reference lines, so the heights can be read. */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 top-7">
          {[25, 50, 75, 100].map((p) => (
            <div key={p} className="absolute inset-x-0 border-t border-dashed border-gray-200 dark:border-white/10" style={{ bottom: `${p}%` }} />
          ))}
        </div>
        {/* The key replays the growth animation when the view or the filters change. */}
        <div key={`${unit}-${hidden.join(",")}`} className="relative flex w-full items-end gap-1.5 sm:gap-2">
          {series.map((b, i) => {
            const total = sumOf(b);
            return (
              <div
                key={b.start}
                className="group relative flex h-full min-w-0 flex-1 items-end justify-center"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                <div className="absolute inset-0 rounded-xl transition-colors duration-200 group-hover:bg-gray-50 dark:group-hover:bg-white/5" />
                <div className="relative w-full max-w-[56px]" style={{ height: `${(total / max) * 100}%` }}>
                  <div
                    className="grow-y flex h-full w-full flex-col-reverse overflow-hidden rounded-t-lg transition-[filter] duration-200 group-hover:brightness-110"
                    style={{ animationDelay: `${i * 25}ms` }}
                  >
                    {active.map((t) => (b.by_type[t] > 0 ? <div key={t} style={{ flex: b.by_type[t], background: TYPE_META[t].color }} /> : null))}
                  </div>
                  {total > 0 && (
                    <span className="absolute -top-6 left-1/2 -translate-x-1/2 text-xs font-semibold tabular-nums text-gray-600 dark:text-gray-300">
                      {total}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {hovered && hover !== null && (
          <div
            className="pointer-events-none absolute top-0 z-10 w-56 -translate-x-1/2 rounded-xl border border-gray-200 bg-white p-3 text-xs shadow-theme-lg dark:border-white/10 dark:bg-dark-secondary"
            style={{ left: `${((hover + 0.5) / series.length) * 100}%` }}
          >
            <p className="font-semibold text-gray-800 dark:text-white/90">{full(hovered.start)}</p>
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
      <div className="mt-2 flex gap-1.5 sm:gap-2">
        {series.map((b, i) => (
          <span key={b.start} className="min-w-0 flex-1 truncate text-center text-[11px] text-gray-400">
            {i % step === 0 ? short(b.start) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Breakdown({ totals, active }: { totals: Record<ActivityType, number>; active: ActivityType[] }) {
  const grand = active.reduce((s, t) => s + totals[t], 0);
  const segments = active.map((t) => ({ t, share: grand ? (totals[t] / grand) * 100 : 0 }));
  const offsets = segments.reduce<number[]>((acc, s, i) => [...acc, i === 0 ? 0 : acc[i - 1] + segments[i - 1].share], []);
  const radius = 46;
  return (
    <div className="flex flex-1 items-center gap-6">
      <div className="relative size-36 shrink-0">
        <svg viewBox="0 0 120 120" className="-rotate-90 size-full">
          <circle cx="60" cy="60" r={radius} fill="none" strokeWidth="14" className="stroke-gray-100 dark:stroke-white/10" />
          {segments.map((s, i) => (
            <circle
              key={s.t}
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              strokeWidth="14"
              stroke={TYPE_META[s.t].color}
              pathLength={100}
              strokeDasharray={`${s.share} ${100 - s.share}`}
              strokeDashoffset={-offsets[i]}
              style={{ transition: "stroke-dasharray 0.8s ease, stroke-dashoffset 0.8s ease" }}
            />
          ))}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <p className="text-2xl font-semibold tabular-nums text-gray-800 dark:text-white/90">
            <CountUp value={grand} />
          </p>
          <p className="text-xs text-gray-500 dark:text-gray-400">actions</p>
        </div>
      </div>
      <ul className="min-w-0 flex-1 space-y-3">
        {segments.map((s) => (
          <li key={s.t} className="text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-gray-600 dark:text-gray-300">{TYPE_META[s.t].label}</span>
              <span className="tabular-nums text-gray-800 dark:text-white/90">{Math.round(s.share)}%</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10">
              <div className="h-full rounded-full transition-[width] duration-1000 ease-out" style={{ width: `${s.share}%`, background: TYPE_META[s.t].color }} />
            </div>
          </li>
        ))}
      </ul>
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

// Calendar: one square per day, spread over the full width of the card.
export function Heatmap({ year, cells }: { year: number; cells: { date: string; total: number }[] }) {
  const busiest = Math.max(1, ...cells.map((c) => c.total));
  const shade = (n: number) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / busiest) * 4)));
  // Weeks start on Monday: the first column is padded so each day lands on its weekday.
  const padding = Array.from({ length: (new Date(year, 0, 1).getDay() + 6) % 7 }, () => null);
  return (
    <div className="mt-5 w-full overflow-x-auto">
      <div className="grid min-w-[640px] grid-flow-col auto-cols-fr grid-rows-7 gap-[3px] sm:min-w-0">
        {[...padding, ...cells].map((c, i) =>
          c ? (
            <span
              key={c.date}
              title={`${c.date}: ${c.total} actions`}
              className={`fade-cell aspect-square w-full rounded-[3px] transition-transform hover:scale-125 ${SHADES[shade(c.total)]}`}
              style={{ animationDelay: `${Math.floor(i / 7) * 12}ms` }}
            />
          ) : (
            <span key={`pad-${i}`} className="aspect-square w-full" />
          ),
        )}
      </div>
      <div className="mt-3 flex items-center justify-end gap-1.5 text-xs text-gray-400">
        Less
        {SHADES.map((s, i) => (
          <span key={i} className={`size-3 rounded-[3px] ${s}`} />
        ))}
        More
      </div>
    </div>
  );
}

export function YearPills({ years, current, onPick }: { years: { year: number; total: number }[]; current: number; onPick: (y: number) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {[...years].reverse().map((y) => (
        <button
          key={y.year}
          type="button"
          aria-pressed={current === y.year}
          onClick={() => onPick(y.year)}
          className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition hover:-translate-y-0.5 ${
            current === y.year
              ? "bg-gray-900 text-white dark:bg-white dark:text-gray-900"
              : "border border-gray-200 bg-white text-gray-600 dark:border-white/10 dark:bg-white/5 dark:text-gray-300"
          }`}
        >
          {y.year}
          <span className="ml-2 text-xs opacity-70">{y.total}</span>
        </button>
      ))}
    </div>
  );
}

const STATUS: Record<ProjectStatus, { label: string; tone: "violet" | "blue" | "green" }> = {
  in_progress: { label: "In progress", tone: "violet" },
  literature_review: { label: "Literature review", tone: "blue" },
  writing: { label: "Writing", tone: "green" },
};

// Four slots: real projects first, then "add a project" tiles, so the card is always full.
export function ProjectsPanel({ projects }: { projects: Project[] | null }) {
  return (
    <section className={`${card} flex h-full flex-col p-6`}>
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">My projects</h2>
        <Link href="/projects" className="text-sm font-medium text-primary-600 hover:underline dark:text-primary-300">
          View all
        </Link>
      </div>
      {projects === null ? (
        <div className="mt-5 grid flex-1 gap-4 sm:grid-cols-2 sm:grid-rows-2">
          {[0, 1].map((i) => (
            <div key={i} className="min-h-[120px] animate-pulse rounded-2xl bg-gray-50 dark:bg-white/5" />
          ))}
        </div>
      ) : (
        <div className="mt-5 grid flex-1 gap-4 sm:grid-cols-2 sm:grid-rows-2">
          {projects.slice(0, 4).map((p, i) => (
            <ProjectCard key={p.id} project={p} index={i} />
          ))}
          {Array.from({ length: Math.max(0, 4 - projects.length) }, (_, i) => (
            <Link
              key={`slot-${i}`}
              href="/projects"
              className="flex min-h-[120px] flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-200 text-sm text-gray-400 transition hover:border-primary-300 hover:text-primary-600 dark:border-white/10 dark:hover:border-primary-500/50 dark:hover:text-primary-300"
            >
              <Icon name="plus" className="size-5" />
              <span className="mt-2">{projects.length === 0 && i === 0 ? "Create your first project" : "Add a project"}</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

function ProjectCard({ project, index }: { project: Project; index: number }) {
  // The progress bar starts empty and grows to the project's real progress.
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => setWidth(project.progress), 150 + index * 100);
    return () => window.clearTimeout(timer);
  }, [project.progress, index]);
  const sources = Object.values(project.sources).reduce((s, n) => s + n, 0);
  const status = STATUS[project.status];
  return (
    <div
      onMouseMove={spotlight}
      className="spot fade-cell relative flex min-h-[120px] flex-col justify-between overflow-hidden rounded-2xl border border-gray-200 bg-white p-5 transition duration-300 hover:-translate-y-1 hover:shadow-theme-lg dark:border-white/10 dark:bg-dark-secondary"
      style={{ animationDelay: `${index * 70}ms` }}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 truncate font-semibold text-gray-800 dark:text-white/90">{project.title}</p>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      <div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10">
          <div
            className="h-full rounded-full bg-gradient-to-r from-primary-500 via-violet-500 to-fuchsia-500 transition-[width] duration-1000 ease-out"
            style={{ width: `${width}%` }}
          />
        </div>
        <div className="mt-3 flex justify-between text-xs text-gray-500 dark:text-gray-400">
          <span>{project.progress}% complete</span>
          <span>
            {sources} {sources === 1 ? "source" : "sources"}
          </span>
        </div>
      </div>
    </div>
  );
}

export function Insights({ data }: { data: Dashboard }) {
  const words = RANGES.find((r) => r.key === data.range)?.words ?? "period";
  const all = data.trends.all;
  const items: { text: string; href?: string }[] = [];
  if (all.current > 0 || all.previous > 0) {
    items.push({
      text:
        all.change >= 0
          ? `Your activity is up ${all.change}% compared with the previous ${words}.`
          : `Your activity is down ${Math.abs(all.change)}% compared with the previous ${words}.`,
    });
  }
  const questions = data.trends.question.current;
  if (questions > 0) {
    items.push({ text: `You asked ${questions} ${questions === 1 ? "question" : "questions"} in this ${data.range === "year" ? "year" : words}.`, href: "/assistant" });
  }
  if (data.streak > 1) items.push({ text: `You have been active ${data.streak} days in a row. Keep it going.` });
  if (data.best_day) {
    const when = dayOf(data.best_day.date).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
    items.push({ text: `Your busiest day in ${data.year} was ${when}, with ${data.best_day.total} actions.` });
  }
  // The next step always points to the first thing still missing.
  if (data.totals.project === 0) items.push({ text: "Next step: create a project to group your research.", href: "/projects" });
  else if (data.totals.source === 0) items.push({ text: "Next step: import a source to build your evidence.", href: "/sources" });
  else if (data.totals.question === 0) items.push({ text: "Next step: ask the assistant a question about one of your sources.", href: "/assistant" });
  else if (data.trends.team.current === 0) items.push({ text: "Next step: invite a colleague to work on your projects together.", href: "/team" });
  if (items.length === 0) items.push({ text: "Insights appear here as you use the platform." });

  return (
    <ul className="mt-4 flex-1 space-y-2">
      {items.slice(0, 5).map((item, i) => {
        const body = (
          <>
            <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary-500" />
            <span className="min-w-0 flex-1">{item.text}</span>
            {item.href && <Icon name="arrowLeft" className="mt-0.5 size-4 shrink-0 rotate-180 text-gray-400 transition group-hover:translate-x-1" />}
          </>
        );
        return (
          <li key={i} className="fade-cell" style={{ animationDelay: `${i * 90}ms` }}>
            {item.href ? (
              <Link href={item.href} className="group flex items-start gap-3 rounded-xl p-3 text-sm text-gray-700 transition hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-white/5">
                {body}
              </Link>
            ) : (
              <div className="group flex items-start gap-3 rounded-xl p-3 text-sm text-gray-700 dark:text-gray-200">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function Timeline({ recent }: { recent: Dashboard["recent"] }) {
  if (recent.length === 0) {
    return (
      <p className="flex flex-1 items-center justify-center py-8 text-center text-sm text-gray-500 dark:text-gray-400">
        No activity yet. Create a project or import a source to start.
      </p>
    );
  }
  return (
    <div className="relative mt-6 flex-1">
      <span aria-hidden className="absolute bottom-2 left-[17px] top-2 w-px bg-gray-200 dark:bg-white/10" />
      <ul className="space-y-5">
        {recent.map((r, i) => (
          <li key={`${r.when}-${i}`} className="pop-in relative flex gap-4" style={{ animationDelay: `${i * 50}ms` }}>
            <span
              className="relative z-10 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-white shadow-md"
              style={{ background: TYPE_META[r.type].color }}
            >
              <Icon name={TYPE_META[r.type].icon} className="size-4" />
            </span>
            <div className="min-w-0 pt-1">
              <p className="truncate text-sm font-medium text-gray-800 dark:text-white/90">{r.label}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {TYPE_META[r.type].label} · {ago(r.when)}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const ACTIONS: { label: string; href: string; icon: IconName; color: string }[] = [
  { label: "New project", href: "/projects", icon: "plus", color: "#7a5af8" },
  { label: "Import a source", href: "/sources", icon: "upload", color: "#1C9EF6" },
  { label: "Ask the assistant", href: "/assistant", icon: "chat", color: "#f472b6" },
  { label: "Search the library", href: "/papers", icon: "book", color: "#12b76a" },
  { label: "Plan & billing", href: "/billing", icon: "shield", color: "#F79009" },
];

export function QuickActions() {
  return (
    <div className="grid gap-4 sm:grid-cols-3 xl:grid-cols-5">
      {ACTIONS.map((a, i) => (
        <Link
          key={a.href}
          href={a.href}
          className={`${card} group fade-cell flex items-center gap-4 p-4 transition duration-300 hover:-translate-y-1 hover:shadow-theme-lg`}
          style={{ animationDelay: `${i * 60}ms` }}
        >
          <span
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-white shadow-md transition duration-300 group-hover:rotate-6 group-hover:scale-110"
            style={{ background: a.color }}
          >
            <Icon name={a.icon} className="size-5" />
          </span>
          <span className="text-sm font-semibold text-gray-800 dark:text-white/90">{a.label}</span>
        </Link>
      ))}
    </div>
  );
}
