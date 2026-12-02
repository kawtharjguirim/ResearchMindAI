"use client";

// Personal dashboard: a welcome, key figures with trends, activity by day, week or year, projects,
// calendar, insights and quick actions. Every row of cards shares the same height, so no space is left empty.
import { useCallback, useEffect, useState } from "react";
import { CountUp } from "@/components/animated-amount";
import { type IconName } from "@/components/icons";
import { card } from "@/components/ui";
import { api, type Project } from "@/lib/api";
import { RANGES, TYPES, dashboardApi, type ActivityType, type Bucket, type Dashboard, type Range } from "@/lib/dashboard";
import {
  ActivityChart,
  Breakdown,
  Checklist,
  Heatmap,
  Hero,
  Insights,
  Kpi,
  Legend,
  ProjectsPanel,
  QuickActions,
  Timeline,
  ViewSwitch,
  YearPills,
  dayOf,
} from "./dashboard-widgets";

const KPIS: { type: ActivityType | "all"; label: string; icon: IconName; color: string }[] = [
  { type: "project", label: "Projects", icon: "folder", color: "#7a5af8" },
  { type: "source", label: "Sources", icon: "library", color: "#1C9EF6" },
  { type: "question", label: "Questions asked", icon: "chat", color: "#f472b6" },
  { type: "all", label: "All actions", icon: "bar", color: "#12b76a" },
];

// Adds the buckets together, type by type.
function sumTypes(list: Bucket[]): Record<ActivityType, number> {
  const out = Object.fromEntries(TYPES.map((t) => [t, 0])) as Record<ActivityType, number>;
  for (const b of list) for (const t of TYPES) out[t] += b.by_type[t];
  return out;
}

export function DashboardView() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [range, setRange] = useState<Range>("day");
  const [year, setYear] = useState<number | undefined>(undefined);
  const [hidden, setHidden] = useState<ActivityType[]>([]);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async (nextRange: Range, nextYear?: number) => {
    setError("");
    try {
      setData(await dashboardApi.get({ range: nextRange, year: nextYear }));
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    load(range, year);
  }, [load, range, year]);

  useEffect(() => {
    api
      .me()
      .then((me) => setName((me.full_name || me.email?.split("@")[0] || "").split(" ")[0]))
      .catch(() => setName(""));
    api.listProjects().then(setProjects).catch(() => setProjects([]));
  }, []);

  if (!data) {
    return (
      <div className="mx-auto max-w-[1200px] px-5 py-8 sm:px-8">
        <h1 className="text-3xl font-bold text-gray-800 dark:text-white/90">Dashboard</h1>
        {error ? (
          <p className="mt-6 text-sm text-error-500">{error}</p>
        ) : (
          <div className="mt-8 grid gap-6 lg:grid-cols-3">
            <div className={`${card} h-44 animate-pulse lg:col-span-2`} />
            <div className={`${card} h-44 animate-pulse`} />
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`${card} h-28 animate-pulse`} />
            ))}
          </div>
        )}
      </div>
    );
  }

  const info = RANGES.find((r) => r.key === data.range) ?? RANGES[0];
  const active = TYPES.filter((t) => !hidden.includes(t));
  const periodTotals = sumTypes(data.series);
  const bestDay = data.best_day
    ? dayOf(data.best_day.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })
    : null;
  const subtitle =
    data.range === "year"
      ? `Months of ${data.year}, compared with ${data.year - 1}`
      : data.range === "week"
        ? "The last 12 weeks, compared with the 12 weeks before"
        : "The last 30 days, compared with the 30 days before";

  return (
    <div className="mx-auto max-w-[1200px] px-5 py-8 sm:px-8">
      <div className="mb-6">
        <h1 className="bg-gradient-to-r from-primary-600 via-violet-500 to-fuchsia-500 bg-clip-text text-3xl font-bold text-transparent dark:from-primary-300 dark:via-violet-300 dark:to-fuchsia-300">
          Dashboard
        </h1>
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">Your research, your progress and your activity in one place.</p>
      </div>

      {/* Welcome and getting started: same height */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Hero name={name} lastActivity={data.last_activity} totals={data.totals} />
        <Checklist totals={data.totals} />
      </div>

      {/* Key figures, with the change against the previous period */}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {KPIS.map((k, i) => (
          <Kpi
            key={k.type}
            icon={k.icon}
            label={k.label}
            value={data.totals[k.type]}
            trend={data.trends[k.type]}
            caption={data.range === "year" ? `${data.trends[k.type].current} in ${data.year}` : `${data.trends[k.type].current} in the last ${info.words}`}
            color={k.color}
            index={i}
          />
        ))}
      </div>

      {/* Activity by day, week or year, and the breakdown: the chart takes the height of the right column */}
      <div className="mt-6 grid items-stretch gap-6 lg:grid-cols-3">
        <section className={`${card} flex flex-col p-6 lg:col-span-2`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Activity</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400">{subtitle}</p>
            </div>
            <ViewSwitch value={data.range} onChange={setRange} />
          </div>
          <div className="mt-5">
            <Legend hidden={hidden} onToggle={(t, on) => setHidden((h) => (on ? [...h, t] : h.filter((x) => x !== t)))} />
          </div>
          <div className="mt-6 flex flex-1 flex-col">
            <ActivityChart series={data.series} unit={info.unit} hidden={hidden} />
          </div>
        </section>

        <div className="flex flex-col gap-6">
          <section className={`${card} flex flex-1 flex-col p-6`}>
            <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Breakdown</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">Where your actions went in this view</p>
            <div className="mt-5 flex flex-1">
              <Breakdown totals={periodTotals} active={active} />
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
                {bestDay && <p className="text-xs text-gray-400">{bestDay}</p>}
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Projects and the recent timeline: same height */}
      <div className="mt-6 grid items-stretch gap-6 lg:grid-cols-3">
        <div className="flex lg:col-span-2">
          <ProjectsPanel projects={projects} />
        </div>
        <section className={`${card} flex flex-col p-6`}>
          <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Recent activity</h2>
          <Timeline recent={data.recent.slice(0, 5)} />
        </section>
      </div>

      {/* Calendar of the chosen year, and insights: same height */}
      <div className="mt-6 grid items-stretch gap-6 lg:grid-cols-3">
        <section className={`${card} flex flex-col p-6 lg:col-span-2`}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Calendar {data.year}</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400">Each square is a day. The darker it is, the busier the day.</p>
            </div>
            <YearPills years={data.years} current={data.year} onPick={setYear} />
          </div>
          <div className="flex flex-1 flex-col justify-center">
            <Heatmap key={data.year} year={data.year} cells={data.heatmap} />
          </div>
        </section>
        <section className={`${card} flex flex-col p-6`}>
          <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Insights</h2>
          <Insights data={data} />
        </section>
      </div>

      <div className="mt-8">
        <h2 className="mb-4 text-lg font-semibold text-gray-800 dark:text-white/90">Quick actions</h2>
        <QuickActions />
      </div>
    </div>
  );
}
