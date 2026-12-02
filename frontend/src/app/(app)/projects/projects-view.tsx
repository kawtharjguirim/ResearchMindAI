"use client";

// My projects: search, filters and sorting, animated cards with a progress ring, and the create and share windows.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type MouseEvent } from "react";
import { CountUp } from "@/components/animated-amount";
import { Icon, type IconName } from "@/components/icons";
import { useToast } from "@/components/toast";
import { Badge, btnPrimary, btnSecondary, btnSmSecondary, card, inputPill, SourceIcon, type SourceType, type Tone } from "@/components/ui";
import { api, type DashboardStats, type Project, type ProjectInput, type ProjectStatus } from "@/lib/api";
import { collaborationApi, ROLE_LABEL, type Invitation, type ShareRole } from "@/lib/collaboration";
import { NewProjectModal } from "./new-project-modal";
import { ShareModal } from "./share-modal";

const STATUS: Record<ProjectStatus, { label: string; tone: Tone; color: string; bar: string }> = {
  in_progress: { label: "In progress", tone: "violet", color: "#7a5af8", bar: "from-violet-400 via-purple-500 to-fuchsia-500" },
  literature_review: { label: "Literature review", tone: "blue", color: "#1C9EF6", bar: "from-sky-400 via-blue-500 to-indigo-600" },
  writing: { label: "Writing", tone: "green", color: "#12b76a", bar: "from-emerald-300 via-teal-400 to-cyan-500" },
};

const FILTERS: [ProjectStatus | "all", string][] = [
  ["all", "All"],
  ["in_progress", "In progress"],
  ["literature_review", "Literature review"],
  ["writing", "Writing"],
];

const STATS: { key: keyof DashboardStats; label: string; icon: IconName; color: string }[] = [
  { key: "active_projects", label: "Active projects", icon: "folder", color: "#7a5af8" },
  { key: "indexed_sources", label: "Indexed sources", icon: "library", color: "#1C9EF6" },
  { key: "questions_asked", label: "Questions asked", icon: "chat", color: "#f472b6" },
  { key: "pending_suggestions", label: "Suggestions to review", icon: "target", color: "#F79009" },
];

// Light that follows the pointer over a card (CSS `.spot` in globals.css).
function spotlight(e: MouseEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
}

function updatedLabel(iso: string) {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return "Updated just now";
  if (diff < 3600) return `Updated ${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `Updated ${Math.floor(diff / 3600)} h ago`;
  if (diff < 172800) return "Updated yesterday";
  return `Updated on ${new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
}

// Circular progress that fills up from zero when the card appears.
function Ring({ value, color }: { value: number; color: string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(value), 150);
    return () => window.clearTimeout(timer);
  }, [value]);
  return (
    <div className="relative size-12 shrink-0">
      <svg viewBox="0 0 48 48" className="-rotate-90 size-full">
        <circle cx="24" cy="24" r="19" fill="none" strokeWidth="5" className="stroke-gray-100 dark:stroke-white/10" />
        <circle
          cx="24"
          cy="24"
          r="19"
          fill="none"
          strokeWidth="5"
          strokeLinecap="round"
          pathLength={100}
          stroke={color}
          strokeDasharray={`${shown} 100`}
          style={{ transition: "stroke-dasharray 1s ease" }}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold tabular-nums text-gray-700 dark:text-gray-200">
        {value}%
      </span>
    </div>
  );
}

function ProjectCard({ p, index, onShare }: { p: Project; index: number; onShare: (p: Project) => void }) {
  const meta = STATUS[p.status];
  const sources = (Object.entries(p.sources) as [SourceType, number][]).filter(([, n]) => n > 0);
  // A project shared with you has a role other than owner; only the owner can share it.
  const partage = p.role !== undefined && p.role !== "owner";
  return (
    <article
      onMouseMove={spotlight}
      className="group spot fade-cell relative flex flex-col overflow-hidden rounded-[20px] border border-gray-200 bg-white p-6 shadow-theme-xs transition duration-300 hover:-translate-y-1 hover:border-primary-200 hover:shadow-theme-lg dark:border-white/10 dark:bg-dark-secondary dark:hover:border-primary-500/40"
      style={{ animationDelay: `${index * 60}ms` }}
    >
      <span aria-hidden className={`absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r transition-all duration-500 group-hover:h-2 ${meta.bar}`} />
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge tone={meta.tone}>{meta.label}</Badge>
          {partage && <Badge tone="blue">Shared · {ROLE_LABEL[p.role as ShareRole]}</Badge>}
        </div>
        <Ring value={p.progress} color={meta.color} />
      </div>
      <h3 className="mt-5 text-base font-semibold leading-snug text-gray-800 dark:text-white/90">
        <Link href={`/research-twin?project=${p.id}`} className="transition hover:text-primary-600 dark:hover:text-primary-300">
          {p.title}
        </Link>
      </h3>
      <p className="mt-2 line-clamp-2 text-sm text-gray-500 dark:text-gray-400">{p.research_question || "Research question to be defined"}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        {sources.length ? (
          sources.map(([type, n]) => (
            <span
              key={type}
              className="inline-flex items-center gap-1.5 rounded-full bg-gray-50 px-2.5 py-1 text-xs font-medium text-gray-600 transition group-hover:bg-white dark:bg-white/5 dark:text-gray-300"
            >
              <SourceIcon type={type} small />
              <CountUp value={n} />
            </span>
          ))
        ) : (
          <span className="text-xs text-gray-400">No sources yet</span>
        )}
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-6">
        <span className="inline-flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
          <Icon name="clock" className="size-3.5" />
          {updatedLabel(p.updated_at)}
        </span>
        <div className="flex items-center gap-2">
          {!partage && (
            <button type="button" onClick={() => onShare(p)} className={btnSmSecondary}>
              Share
            </button>
          )}
          <Link
            href={`/research-twin?project=${p.id}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-gray-900 px-3.5 text-xs font-medium text-white transition hover:-translate-y-0.5 dark:bg-white dark:text-gray-900"
          >
            Open
            <Icon name="arrowLeft" className="size-3 rotate-180 transition group-hover:translate-x-0.5" />
          </Link>
        </div>
      </div>
    </article>
  );
}

function SkeletonCard() {
  return (
    <div className={`${card} min-h-[260px] animate-pulse p-6`}>
      <div className="h-5 w-24 rounded-full bg-gray-100 dark:bg-white/10" />
      <div className="mt-5 h-4 w-4/5 rounded-full bg-gray-100 dark:bg-white/10" />
      <div className="mt-3 h-3 w-full rounded-full bg-gray-100 dark:bg-white/10" />
      <div className="mt-2 h-3 w-2/3 rounded-full bg-gray-100 dark:bg-white/10" />
    </div>
  );
}

function StatCard({ label, icon, color, value, index }: { label: string; icon: IconName; color: string; value: number | undefined; index: number }) {
  return (
    <div
      onMouseMove={spotlight}
      className={`spot ${card} fade-cell relative overflow-hidden px-5 py-4 transition duration-300 hover:-translate-y-0.5 hover:shadow-theme-lg`}
      style={{ animationDelay: `${index * 70}ms` }}
    >
      <div className="flex items-center gap-3">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-white shadow-md" style={{ background: color }}>
          <Icon name={icon} className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm text-gray-500 dark:text-gray-400">{label}</p>
          <p className="text-2xl font-semibold tabular-nums text-gray-800 dark:text-white/90">{value === undefined ? "–" : <CountUp value={value} />}</p>
        </div>
      </div>
    </div>
  );
}

export function ProjectsView() {
  const toast = useToast();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [error, setError] = useState("");
  const [modal, setModal] = useState(false);
  const [sharing, setSharing] = useState<Project | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<ProjectStatus | "all">("all");
  const [sort, setSort] = useState<"recent" | "name" | "progress">("recent");

  const load = useCallback(async () => {
    setError("");
    try {
      const [list, s] = await Promise.all([api.listProjects(), api.stats()]);
      setProjects(list);
      setStats(s);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
    collaborationApi.invitations().then(setInvitations).catch(() => setInvitations([]));
  }, [load]);

  async function create(body: ProjectInput) {
    const created = await api.createProject(body);
    setProjects((list) => [created, ...(list ?? [])]);
    setStats((s) => (s ? { ...s, active_projects: s.active_projects + 1 } : s));
    setModal(false);
    toast("Project created");
  }

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (projects ?? []).filter(
      (p) => (status === "all" || p.status === status) && (!q || `${p.title} ${p.research_question}`.toLowerCase().includes(q)),
    );
    if (sort === "name") return [...list].sort((a, b) => a.title.localeCompare(b.title));
    if (sort === "progress") return [...list].sort((a, b) => b.progress - a.progress);
    return [...list].sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
  }, [projects, query, status, sort]);

  const countOf = (key: ProjectStatus | "all") => (key === "all" ? (projects?.length ?? 0) : (projects ?? []).filter((p) => p.status === key).length);
  const noProjects = projects !== null && projects.length === 0;
  const noMatch = projects !== null && projects.length > 0 && visible.length === 0;

  return (
    <>
      <div className="mx-auto max-w-[1200px] px-5 py-8 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="bg-gradient-to-r from-primary-600 via-violet-500 to-fuchsia-500 bg-clip-text text-3xl font-bold text-transparent dark:from-primary-300 dark:via-violet-300 dark:to-fuchsia-300">
              My projects
            </h1>
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">Find your research projects and their sources</p>
          </div>
          <button type="button" onClick={() => setModal(true)} className={`${btnPrimary} btn-shine`}>
            <Icon name="plus" className="size-4" />
            New project
          </button>
        </div>

        {invitations.length > 0 && (
          <div className={`${card} fade-cell mt-6 flex flex-wrap items-center justify-between gap-3 p-4`}>
            <p className="flex items-center gap-3 text-sm text-gray-700 dark:text-gray-300">
              <span className="relative flex size-2.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary-400 opacity-75" />
                <span className="relative inline-flex size-2.5 rounded-full bg-primary-500" />
              </span>
              You have {invitations.length} project invitation{invitations.length > 1 ? "s" : ""} waiting.
            </p>
            <Link href="/invitations" className={btnSecondary}>
              Review invitations
            </Link>
          </div>
        )}

        <div className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
          {STATS.map((s, i) => (
            <StatCard key={s.key} label={s.label} icon={s.icon} color={s.color} value={stats?.[s.key]} index={i} />
          ))}
        </div>

        {error ? (
          <div className={`${card} fade-cell mt-8 flex flex-col items-center px-6 py-12 text-center`}>
            <span className="inline-flex size-12 items-center justify-center rounded-full bg-error-50 text-error-500 dark:bg-error-500/15">
              <Icon name="alert" className="size-6" />
            </span>
            <p className="mt-4 font-semibold text-gray-800 dark:text-white/90">Your projects could not be loaded</p>
            <p className="mt-1 max-w-md text-sm text-gray-500 dark:text-gray-400">{error}</p>
            <button type="button" onClick={load} className={`${btnSecondary} mt-6`}>
              <Icon name="refresh" className="size-4" />
              Try again
            </button>
          </div>
        ) : noProjects ? (
          <div className={`${card} fade-cell mt-8 flex flex-col items-center px-6 py-16 text-center`}>
            <span className="float-a inline-flex size-16 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-500 to-violet-500 text-white shadow-lg shadow-primary-500/30">
              <Icon name="folder" className="size-7" />
            </span>
            <p className="mt-6 text-lg font-semibold text-gray-800 dark:text-white/90">Start your first research project</p>
            <p className="mt-2 max-w-md text-sm text-gray-500 dark:text-gray-400">
              A project groups its sources, its questions and its Research Twin in one place.
            </p>
            <button type="button" onClick={() => setModal(true)} className={`${btnPrimary} btn-shine mt-6`}>
              <Icon name="plus" className="size-4" />
              Create a project
            </button>
          </div>
        ) : (
          <>
            {/* Search, status filters and sorting */}
            <div className="mt-8 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex flex-wrap gap-2">
                {FILTERS.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={status === key}
                    onClick={() => setStatus(key)}
                    className={`inline-flex h-9 items-center gap-2 rounded-full px-4 text-sm font-medium transition duration-200 hover:-translate-y-0.5 ${
                      status === key
                        ? "bg-gray-900 text-white shadow-md dark:bg-white dark:text-gray-900"
                        : "border border-gray-200 bg-white text-gray-600 dark:border-white/10 dark:bg-white/5 dark:text-gray-300"
                    }`}
                  >
                    {label}
                    <span className="rounded-full bg-black/5 px-1.5 text-xs dark:bg-white/10">{countOf(key)}</span>
                  </button>
                ))}
              </div>
              <div className="flex flex-col gap-3 sm:flex-row xl:w-[480px]">
                <div className="relative flex-1">
                  <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search by title or research question"
                    aria-label="Search projects"
                    className={`${inputPill} h-11 pl-11 pr-10 transition-shadow duration-300 focus:shadow-lg focus:shadow-primary-500/10`}
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      aria-label="Clear search"
                      className="absolute right-3 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/10"
                    >
                      <Icon name="x" className="size-3.5" />
                    </button>
                  )}
                </div>
                <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort projects" className={`${inputPill} h-11 sm:w-44`}>
                  <option value="recent">Recently updated</option>
                  <option value="name">Name (A–Z)</option>
                  <option value="progress">Progress</option>
                </select>
              </div>
            </div>

            {noMatch ? (
              <div className={`${card} fade-cell mt-8 flex flex-col items-center px-6 py-14 text-center`}>
                <span className="inline-flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-100 to-violet-100 text-primary-500 dark:from-primary-500/20 dark:to-violet-500/20">
                  <Icon name="search" className="size-6" />
                </span>
                <p className="mt-4 font-semibold text-gray-800 dark:text-white/90">No project matches</p>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Try another word, or clear the filters.</p>
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setStatus("all");
                  }}
                  className={`${btnSecondary} mt-5`}
                >
                  Clear filters
                </button>
              </div>
            ) : (
              <div key={`${status}-${sort}`} className="mt-6 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                {projects === null ? (
                  <>
                    <SkeletonCard />
                    <SkeletonCard />
                  </>
                ) : (
                  visible.map((p, i) => <ProjectCard key={p.id} p={p} index={i} onShare={setSharing} />)
                )}
                <button
                  type="button"
                  onClick={() => setModal(true)}
                  className="group flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-[20px] border-2 border-dashed border-primary-200 bg-primary-50/40 text-primary-600 transition duration-300 hover:-translate-y-1 hover:border-primary-400 hover:bg-primary-50 dark:border-primary-500/30 dark:bg-primary-500/5 dark:text-primary-300"
                >
                  <span className="inline-flex size-12 items-center justify-center rounded-full bg-white shadow-theme-xs transition duration-300 group-hover:rotate-90 group-hover:scale-110 dark:bg-white/10">
                    <Icon name="plus" className="size-6" />
                  </span>
                  <span className="text-sm font-medium">Create a project</span>
                </button>
              </div>
            )}
          </>
        )}
      </div>
      {modal && <NewProjectModal onClose={() => setModal(false)} onCreate={create} />}
      {sharing && <ShareModal project={sharing} onClose={() => setSharing(null)} />}
    </>
  );
}
