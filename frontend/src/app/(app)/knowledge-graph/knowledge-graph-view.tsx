"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CountUp } from "@/components/animated-amount";
import { Icon, type IconName } from "@/components/icons";
import { useToast } from "@/components/toast";
import { Badge, btnPrimary, btnSecondary, btnSmPrimary, btnSmSecondary, card, inputPill, Progress, type Tone } from "@/components/ui";
import {
  ENTITY_TYPES,
  knowledgeApi,
  type EntityType,
  type CriticAction,
  type CriticDecision,
  type CriticIssue,
  type CriticReport,
  type GraphStats,
  type GraphView,
  type Job,
  type Proposal,
  type Verification,
} from "@/lib/knowledge";
import { api, type Project } from "@/lib/api";
import { videoApi, type Source } from "@/lib/video";
import { GraphExplorer, SourceLink, TYPE_TONE } from "./graph-explorer";
import { CriticPanel, KIND } from "./critic-panel";
import { ReasoningPanel } from "./reasoning-panel";

const POLL_MS = 3000;
const DOUBLONS = /(\d+) (?:already known|déjà connues)/;
const REJETEES = /(\d+) (?:rejected|rejetées)/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const VERIFICATION: Record<Verification, [string, Tone]> = {
  VERIFIED: ["Verified", "green"],
  NEEDS_REVIEW: ["Needs review", "orange"],
  REJECTED: ["Rejected", "red"],
};

// Étapes du chemin d'une connaissance, de la lecture du document jusqu'au graphe.
const ETAPES = ["Read", "Extract", "Verify", "Review", "Graph"];

// Nombre lu dans le résumé de la tâche (ex. « 4 already known »), ou null s'il n'y figure pas.
function compte(message: string | undefined, motif: RegExp): number | null {
  const m = message ? motif.exec(message) : null;
  return m ? Number(m[1]) : null;
}

// Onglets : une pastille blanche glisse sous l'onglet choisi.
type Tab = "review" | "graph" | "reasoning" | "critic" | "history";

function OngletsBar({ tab, onChange, items }: { tab: Tab; onChange: (t: Tab) => void; items: [Tab, string][] }) {
  const boutons = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const [zone, setZone] = useState({ left: 0, top: 0, width: 0, height: 0 });
  // La signature change quand un compteur change : la pastille est recalée sur le bon onglet.
  const signature = items.map(([, libelle]) => libelle).join("|");

  useEffect(() => {
    function mesure() {
      const el = boutons.current[tab];
      if (el) setZone({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight });
    }
    mesure();
    window.addEventListener("resize", mesure);
    return () => window.removeEventListener("resize", mesure);
  }, [tab, signature]);

  return (
    <nav aria-label="Knowledge Graph sections" className="relative flex flex-wrap gap-1 rounded-2xl bg-gray-100 p-1.5 dark:bg-white/5">
      <span
        aria-hidden
        className="absolute rounded-xl bg-white shadow-md transition-all duration-300 ease-out dark:bg-white/15"
        style={{ left: zone.left, top: zone.top, width: zone.width, height: zone.height }}
      />
      {items.map(([id, libelle]) => {
        const actif = tab === id;
        return (
          <button
            key={id}
            ref={(el) => {
              boutons.current[id] = el;
            }}
            type="button"
            onClick={() => onChange(id)}
            aria-current={actif ? "page" : undefined}
            className={`relative z-10 rounded-xl px-3.5 py-2 text-sm transition-colors duration-300 ${
              actif ? "font-medium text-primary-700 dark:text-primary-300" : "text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
            }`}
          >
            {libelle}
          </button>
        );
      })}
    </nav>
  );
}

// ---------- Statistiques ----------

// Chiffre du graphe : un nombre qui monte, dans une carte qui se soulève au survol.
function Chiffre({ icone, libelle, valeur, index }: { icone: IconName; libelle: string; valeur: number | null; index: number }) {
  return (
    <div className={`${card} fade-cell flex items-center gap-3 p-4 transition duration-300 hover:-translate-y-0.5 hover:shadow-md`} style={{ animationDelay: `${index * 60}ms` }}>
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-300">
        <Icon name={icone} className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs text-gray-500 dark:text-gray-400">{libelle}</p>
        <p className="text-xl font-semibold tabular-nums text-gray-800 dark:text-white/90">
          {valeur === null ? "—" : <CountUp value={valeur} format={(n) => n.toLocaleString("en-GB")} />}
        </p>
      </div>
    </div>
  );
}

function StatsRow({ stats, error }: { stats: GraphStats | null; error: string }) {
  if (error) {
    return (
      <div className={`${card} fade-cell mt-6 flex items-start gap-3 p-5 text-sm`}>
        <Icon name="alert" className="mt-0.5 size-4 shrink-0 text-error-500" />
        <div>
          <p className="font-medium text-gray-800 dark:text-white/90">The graph database is unavailable</p>
          <p className="mt-1 text-gray-500 dark:text-gray-400">{error} Start it with « docker compose up -d neo4j ».</p>
        </div>
      </div>
    );
  }
  const items: [string, IconName, number | undefined][] = [
    ["Corpus articles", "book", stats?.noeuds.Paper],
    ["References", "link", stats?.noeuds.Reference],
    ["Authors", "users", stats?.noeuds.Author],
    ["Citations", "notes", stats?.relations.CITES],
    ["Your entities", "layers", ENTITY_TYPES.reduce((s, t) => s + (stats?.noeuds[t] ?? 0), 0)],
  ];
  return (
    <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
      {items.map(([label, icone, value], i) => (
        <Chiffre key={label} icone={icone} libelle={label} valeur={stats ? (value ?? 0) : null} index={i} />
      ))}
    </div>
  );
}

// ---------- Agents ----------

function AgentCard({
  title,
  icon,
  state,
  tone,
  enCours = false,
  index,
  children,
}: {
  title: string;
  icon: IconName;
  state: string;
  tone: Tone;
  enCours?: boolean;
  index: number;
  children: ReactNode;
}) {
  return (
    <div className={`${card} fade-cell flex flex-col p-5 transition duration-300 hover:-translate-y-0.5 hover:shadow-md`} style={{ animationDelay: `${index * 70}ms` }}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="relative flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-300">
            <Icon name={icon} className="size-4" />
            {enCours && <span aria-hidden className="absolute -right-0.5 -top-0.5 size-2.5 animate-ping rounded-full bg-primary-500" />}
          </span>
          <h3 className="text-sm font-semibold text-gray-800 dark:text-white/90">{title}</h3>
        </div>
        <Badge tone={tone}>{state}</Badge>
      </div>
      <div className="mt-3 flex-1 space-y-1.5 text-xs text-gray-600 dark:text-gray-300">{children}</div>
    </div>
  );
}

// Le chemin de la connaissance : où en est le graphe, et ce qui attend l'utilisateur.
function PipelineCard({ index, job, pending, review, graphe }: { index: number; job: Job | null; pending: number; review: number; graphe: number }) {
  const running = job?.status === "queued" || job?.status === "running";
  const actif = running ? 1 : pending > 0 ? 3 : graphe > 0 ? 4 : 0;
  const [etat, ton]: [string, Tone] = running
    ? ["Running", "blue"]
    : pending > 0
      ? [`${pending} to review`, "orange"]
      : graphe > 0
        ? ["Up to date", "green"]
        : ["Empty", "gray"];
  const texte = running
    ? "Reading the documents and extracting their entities…"
    : pending > 0
      ? `${review} proposal${review > 1 ? "s" : ""} need a close check. Approve or reject each one in the Review tab.`
      : graphe > 0
        ? "Every approved entity is in your graph."
        : "Start an extraction to fill the graph.";
  return (
    <div className={`${card} fade-cell flex flex-col p-5 transition duration-300 hover:-translate-y-0.5 hover:shadow-md`} style={{ animationDelay: `${index * 70}ms` }}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-800 dark:text-white/90">Pipeline</h3>
        <Badge tone={ton}>{etat}</Badge>
      </div>
      <div className="relative mt-6 flex items-start justify-between">
        <span aria-hidden className="absolute left-3.5 right-3.5 top-3.5 h-0.5 rounded-full bg-gray-100 dark:bg-white/10" />
        <span
          aria-hidden
          className="absolute left-3.5 top-3.5 h-0.5 rounded-full bg-primary-500 transition-all duration-700 ease-out"
          style={{ width: `calc((100% - 28px) * ${actif / (ETAPES.length - 1)})` }}
        />
        {ETAPES.map((nom, i) => (
          <div key={nom} className="relative flex flex-col items-center gap-1.5">
            <span
              className={`relative flex size-7 items-center justify-center rounded-full text-[11px] font-semibold transition-all duration-500 ${
                i < actif
                  ? "bg-primary-500 text-white"
                  : i === actif
                    ? "bg-white text-primary-600 ring-2 ring-primary-500 dark:bg-dark-secondary dark:text-primary-300"
                    : "bg-gray-100 text-gray-400 dark:bg-white/10"
              }`}
            >
              {i < actif ? <Icon name="check" className="size-3.5" /> : i + 1}
              {i === actif && <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-primary-400/40" />}
            </span>
            <span className={`text-[11px] ${i <= actif ? "text-gray-800 dark:text-white/90" : "text-gray-400"}`}>{nom}</span>
          </div>
        ))}
      </div>
      <p className="mt-6 text-xs text-gray-600 dark:text-gray-300">{texte}</p>
    </div>
  );
}

function AgentsPanel({
  job,
  pending,
  onStart,
  view,
  onAsk,
  critic,
  onReview,
  projet,
  lectureSeule,
}: {
  job: Job | null;
  pending: Proposal[];
  onStart: (job: Job) => void;
  view: GraphView | null;
  onAsk: () => void;
  critic: CriticReport | null;
  onReview: () => void;
  projet: string;
  lectureSeule: boolean;
}) {
  const toast = useToast();
  const [sources, setSources] = useState<Source[]>([]);
  const [sourceId, setSourceId] = useState("");
  const [corpusLimit, setCorpusLimit] = useState(1);
  const [busy, setBusy] = useState(false);

  // Sources de ce graphe : celles du projet, ou les sources personnelles (sans projet).
  useEffect(() => {
    setSourceId("");
    videoApi
      .listSources()
      .then((list) => setSources(list.filter((s) => s.status === "ready" && UUID.test(s.id) && (s.project_id ?? "") === projet)))
      .catch(() => setSources([]));
  }, [projet]);

  const running = job?.status === "queued" || job?.status === "running";
  const [docState, docTone]: [string, Tone] = !job ? ["Idle", "gray"] : running ? ["Processing", "blue"] : job.status === "done" ? ["Completed", "green"] : ["Failed", "red"];
  const parType = ENTITY_TYPES.map((t) => [t, pending.filter((p) => p.entity_type === t).length] as const);
  const verified = pending.filter((p) => p.verification_status === "VERIFIED").length;
  const review = pending.filter((p) => p.verification_status === "NEEDS_REVIEW").length;

  async function start(lancer: () => Promise<Job>) {
    setBusy(true);
    try {
      onStart(await lancer());
      toast("Extraction started");
    } catch (err) {
      toast((err as Error).message, false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-8">
      <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">AI Knowledge Agents</h2>
      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Entities are extracted from your documents with their exact sentence. Nothing enters the graph until you approve it.</p>

      {!lectureSeule && (
        <div className={`${card} fade-cell mt-4 grid gap-5 p-5 lg:grid-cols-2`} style={{ animationDelay: "80ms" }}>
          <div>
            <label htmlFor="kg-source" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
              {projet ? "Extract from a source of this project" : "Extract from one of your sources"}
            </label>
            <div className="flex gap-2">
              <select id="kg-source" className={`${inputPill} transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`} value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
                <option value="">Choose a ready source</option>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!sourceId || busy || running}
                onClick={() => start(() => knowledgeApi.extractSource(sourceId))}
                className={`${btnPrimary} btn-shine shrink-0 disabled:opacity-50`}
              >
                Extract
              </button>
            </div>
          </div>
          {!projet && (
            <div>
              <label htmlFor="kg-corpus" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
                Extract from corpus articles (several minutes each)
              </label>
              <div className="flex gap-2">
                <input
                  id="kg-corpus"
                  type="number"
                  min={1}
                  max={80}
                  className={`${inputPill} transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`}
                  value={corpusLimit}
                  onChange={(e) => setCorpusLimit(Math.min(80, Math.max(1, Number(e.target.value) || 1)))}
                />
                <button type="button" disabled={busy || running} onClick={() => start(() => knowledgeApi.extractCorpus(corpusLimit))} className={`${btnSecondary} shrink-0 disabled:opacity-50`}>
                  Extract
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <AgentCard index={0} title="Document Agent" icon="pdf" state={docState} tone={docTone} enCours={running}>
          {job ? (
            <>
              <p>{job.kind === "corpus" ? `Corpus: ${job.target}` : "One source"}</p>
              {job.total > 0 && <Progress value={Math.round((100 * job.progress) / job.total)} />}
              <p>
                {job.progress} / {job.total} {job.kind === "corpus" ? "articles" : "passages"}
              </p>
              {job.message && <p className="text-gray-500 dark:text-gray-400">{job.message}</p>}
            </>
          ) : (
            <p>Start an extraction to read a document.</p>
          )}
        </AgentCard>
        <AgentCard index={1} title="Knowledge Agent" icon="network" state={`${pending.length} pending`} tone="violet">
          {parType.map(([t, n]) => (
            <p key={t} className="flex justify-between">
              <span>{t}</span>
              <span className="font-medium tabular-nums">{n}</span>
            </p>
          ))}
          {compte(job?.message, DOUBLONS) !== null && <p>Duplicates skipped: {compte(job?.message, DOUBLONS)}</p>}
        </AgentCard>
        <AgentCard index={2} title="Verification Agent" icon="shield" state={review ? `${review} to review` : "Up to date"} tone={review ? "orange" : "green"}>
          <p className="flex justify-between">
            <span>Verified (sentence found in the passage)</span>
            <span className="font-medium tabular-nums">{verified}</span>
          </p>
          <p className="flex justify-between">
            <span>Needs review</span>
            <span className="font-medium tabular-nums">{review}</span>
          </p>
          {compte(job?.message, REJETEES) !== null && (
            <p className="flex justify-between">
              <span>Rejected in the last run</span>
              <span className="font-medium tabular-nums">{compte(job?.message, REJETEES)}</span>
            </p>
          )}
        </AgentCard>
        <AgentCard index={3} title="Reasoning Agent" icon="search" state={view?.edges.length ? "Ready" : "No data yet"} tone={view?.edges.length ? "violet" : "gray"}>
          <p>Answers questions from the relations you validated, with their sentences.</p>
          <p className="flex justify-between">
            <span>Documents</span>
            <span className="font-medium tabular-nums">{view?.nodes.filter((n) => n.type === "Document").length ?? 0}</span>
          </p>
          <p className="flex justify-between">
            <span>Entities</span>
            <span className="font-medium tabular-nums">{view?.nodes.filter((n) => n.type !== "Document").length ?? 0}</span>
          </p>
          <button type="button" onClick={onAsk} className={`${btnSmSecondary} mt-2`}>
            <Icon name="chat" className="size-3.5" />
            Ask the graph
          </button>
        </AgentCard>
        <AgentCard
          index={4}
          title="Critic Agent"
          icon="alert"
          state={!critic ? "Not checked" : critic.total ? `${critic.total} to review` : "No issue"}
          tone={!critic ? "gray" : critic.total ? "orange" : "green"}
        >
          <p>Looks for duplicates, conflicting results and uncertain sentences. Nothing changes without your decision.</p>
          {(Object.keys(KIND) as (keyof typeof KIND)[]).map((k) => (
            <p key={k} className="flex justify-between">
              <span>{KIND[k][1]}</span>
              <span className="font-medium tabular-nums">{critic?.counts[k] ?? 0}</span>
            </p>
          ))}
          <button type="button" onClick={onReview} className={`${btnSmSecondary} mt-2`}>
            <Icon name="shield" className="size-3.5" />
            Review issues
          </button>
        </AgentCard>
        <PipelineCard index={5} job={job} pending={pending.length} review={review} graphe={view?.nodes.length ?? 0} />
      </div>
    </section>
  );
}

// ---------- Validation ----------

// Une proposition : elle sort en fondu une fois validée ou rejetée.
function ProposalCard({ p, onDecide, sortante = false }: { p: Proposal; onDecide?: (p: Proposal, decision: "approve" | "reject") => Promise<void>; sortante?: boolean }) {
  const [busy, setBusy] = useState<"" | "approve" | "reject">("");
  const [vText, vTone] = VERIFICATION[p.verification_status];
  async function decide(d: "approve" | "reject") {
    if (!onDecide) return;
    setBusy(d);
    try {
      await onDecide(p, d);
    } finally {
      setBusy("");
    }
  }
  return (
    <li className={`rounded-2xl transition-all duration-300 ease-out motion-reduce:transition-none ${sortante ? "scale-95 opacity-0" : ""}`}>
      <div className="fade-cell rounded-2xl border border-gray-100 p-4 transition duration-300 hover:-translate-y-0.5 hover:border-primary-200 hover:shadow-md dark:border-white/5 dark:hover:border-primary-500/40">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={TYPE_TONE[p.entity_type]}>{p.entity_type}</Badge>
          <span className="text-sm font-medium text-gray-800 dark:text-white/90">{p.name}</span>
          <Badge tone={vTone}>{vText}</Badge>
          {p.status !== "pending" && <Badge tone={p.status === "approved" ? "green" : "gray"}>{p.status === "approved" ? "Approved" : "Rejected"}</Badge>}
        </div>
        <blockquote className="mt-2 border-l-2 border-primary-200 pl-3 text-sm text-gray-600 dark:border-primary-500/40 dark:text-gray-300">« {p.excerpt} »</blockquote>
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          Source: <SourceLink documentKey={p.document_key} title={p.document_title} location={p.location} />
        </p>
        {onDecide && (
          <div className="mt-3 flex gap-2">
            <button type="button" disabled={!!busy} onClick={() => decide("approve")} className={`${btnPrimary} btn-shine h-9 px-4 disabled:opacity-50`}>
              <Icon name={busy === "approve" ? "refresh" : "check"} className={`size-4 ${busy === "approve" ? "animate-spin" : ""}`} />
              Approve
            </button>
            <button type="button" disabled={!!busy} onClick={() => decide("reject")} className={`${btnSecondary} h-9 px-4 transition-colors hover:text-error-500 disabled:opacity-50`}>
              <Icon name="x" className="size-4" />
              Reject
            </button>
          </div>
        )}
      </div>
    </li>
  );
}

function ReviewList({
  pending,
  sortants,
  onDecide,
  onApproveVerified,
  lectureSeule,
}: {
  pending: Proposal[] | null;
  sortants: string[];
  onDecide: (p: Proposal, d: "approve" | "reject") => Promise<void>;
  onApproveVerified: () => Promise<void>;
  lectureSeule: boolean;
}) {
  const [type, setType] = useState<EntityType | "all">("all");
  const [verif, setVerif] = useState<Verification | "all">("all");
  const [approving, setApproving] = useState(false);
  if (pending === null) return <div className="mt-4 h-24 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/10" />;
  const visibles = pending.filter((p) => (type === "all" || p.entity_type === type) && (verif === "all" || p.verification_status === verif));
  const chip = (actif: boolean) =>
    `rounded-full px-3 py-1 text-xs transition-all duration-200 hover:-translate-y-0.5 ${
      actif ? "bg-gray-900 text-white shadow-md dark:bg-white dark:text-gray-900" : "border border-gray-200 text-gray-600 hover:border-primary-200 dark:border-white/10 dark:text-gray-300"
    }`;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {(["all", ...ENTITY_TYPES] as const).map((t) => (
          <button key={t} type="button" onClick={() => setType(t)} className={chip(type === t)}>
            {t === "all" ? "All types" : t}
          </button>
        ))}
        <span className="mx-1 hidden h-5 w-px bg-gray-200 sm:block dark:bg-white/10" />
        {(["all", "VERIFIED", "NEEDS_REVIEW"] as const).map((v) => (
          <button key={v} type="button" onClick={() => setVerif(v)} className={chip(verif === v)}>
            {v === "all" ? "Any status" : VERIFICATION[v][0]}
          </button>
        ))}
        {!lectureSeule && pending.some((p) => p.verification_status === "VERIFIED") && (
          <button
            type="button"
            disabled={approving}
            onClick={async () => {
              setApproving(true);
              try {
                await onApproveVerified();
              } finally {
                setApproving(false);
              }
            }}
            className={`${btnSmPrimary} btn-shine ml-auto disabled:opacity-50`}
          >
            <Icon name={approving ? "refresh" : "check"} className={`size-3.5 ${approving ? "animate-spin" : ""}`} />
            Approve all verified ({pending.filter((p) => p.verification_status === "VERIFIED").length})
          </button>
        )}
      </div>
      {visibles.length === 0 ? (
        <div className="fade-cell mt-6 flex flex-col items-center rounded-2xl border border-dashed border-primary-200 bg-primary-50/40 p-8 text-center dark:border-primary-500/30 dark:bg-white/[0.02]">
          <span className="float-b inline-flex size-11 items-center justify-center rounded-xl bg-primary-50 text-primary-500 dark:bg-primary-500/15">
            <Icon name="check" className="size-5" />
          </span>
          <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">
            {pending.length === 0 ? "No proposal waiting for review. Start an extraction above." : "No proposal matches these filters."}
          </p>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {visibles.map((p) => (
            <ProposalCard key={p.id} p={p} sortante={sortants.includes(p.id)} onDecide={lectureSeule ? undefined : onDecide} />
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------- Graphe ----------

function GraphPanel({
  view,
  error,
  spotlight,
  linkJob,
  onRelink,
  lectureSeule,
}: {
  view: GraphView | null;
  error: string;
  spotlight: string[] | null;
  linkJob: Job | null;
  onRelink: () => void;
  lectureSeule: boolean;
}) {
  if (error) return <p className="mt-6 text-sm text-error-500">{error}</p>;
  if (view === null) return <div className="mt-4 h-64 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/10" />;
  if (view.nodes.length === 0)
    return (
      <div className="fade-cell mt-6 flex flex-col items-center rounded-2xl border border-dashed border-primary-200 bg-primary-50/40 p-8 text-center dark:border-primary-500/30 dark:bg-white/[0.02]">
        <span className="float-a inline-flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-500 to-violet-500 text-white shadow-lg shadow-primary-500/30">
          <Icon name="network" className="size-6" />
        </span>
        <p className="mt-4 text-sm text-gray-600 dark:text-gray-300">The graph is empty: import a source from the Sources page, or approve proposals from the corpus.</p>
      </div>
    );
  const linking = linkJob?.status === "queued" || linkJob?.status === "running";
  return (
    <>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
        <p className="inline-flex items-center gap-2">
          {linking ? (
            <>
              <span className="typing-dots text-primary-500">
                <i />
                <i />
                <i />
              </span>
              Comparing the content of your sources to link them…
            </>
          ) : (
            `All your sources are shown. Dashed lines link sources with similar content (${view.similar?.length ?? 0}); shared validated entities link documents too.`
          )}
        </p>
        {!lectureSeule && (
          <button type="button" disabled={linking} onClick={onRelink} className={`${btnSmSecondary} disabled:opacity-50`}>
            <Icon name="refresh" className={`size-3.5 ${linking ? "animate-spin" : ""}`} />
            Update content links
          </button>
        )}
      </div>
      <GraphExplorer view={view} spotlight={spotlight} />
    </>
  );
}

// ---------- Page ----------

export function KnowledgeGraphView() {
  const toast = useToast();
  const router = useRouter();
  // Graphe affiché : ?project=ID pour le graphe partagé d'un projet, sans paramètre pour le graphe personnel.
  const projet = useSearchParams().get("project") ?? "";
  const [projets, setProjets] = useState<Project[]>([]);
  const lectureSeule = projet !== "" && projets.find((p) => p.id === projet)?.role === "reader";
  const [tab, setTab] = useState<Tab>("review");
  const [stats, setStats] = useState<GraphStats | null>(null);
  const [statsError, setStatsError] = useState("");
  const [view, setView] = useState<GraphView | null>(null);
  const [viewError, setViewError] = useState("");
  const [pending, setPending] = useState<Proposal[] | null>(null);
  const [sortants, setSortants] = useState<string[]>([]);
  const [history, setHistory] = useState<Proposal[] | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [linkJob, setLinkJob] = useState<Job | null>(null);
  const autoLinked = useRef(false);
  const [spotlight, setSpotlight] = useState<string[] | null>(null);
  const [critic, setCritic] = useState<CriticReport | null>(null);
  const [criticError, setCriticError] = useState("");
  const [criticHistory, setCriticHistory] = useState<CriticDecision[]>([]);
  const tabsRef = useRef<HTMLElement>(null);

  function openTab(id: Tab) {
    setTab(id);
    tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // Résultats du Reasoning Agent montrés dans le graphe (une nouvelle liste à chaque demande).
  function showInGraph(ids: string[]) {
    setSpotlight([...ids]);
    openTab("graph");
  }

  const loadGraph = useCallback(async () => {
    try {
      setStats(await knowledgeApi.stats());
      setStatsError("");
    } catch (err) {
      setStatsError((err as Error).message);
    }
    try {
      setView(await knowledgeApi.view(1000, projet || undefined));
      setViewError("");
    } catch (err) {
      setViewError((err as Error).message);
    }
  }, [projet]);

  const loadCritic = useCallback(async () => {
    try {
      const [r, h] = await Promise.all([knowledgeApi.critic(projet || undefined), knowledgeApi.criticHistory(projet || undefined)]);
      setCritic(r);
      setCriticHistory(h);
      setCriticError("");
    } catch (err) {
      setCriticError((err as Error).message);
    }
  }, [projet]);

  const loadProposals = useCallback(async () => {
    try {
      const [p, h] = await Promise.all([knowledgeApi.proposals("pending", projet || undefined), knowledgeApi.history(projet || undefined)]);
      setPending(p);
      setHistory(h);
    } catch (err) {
      toast((err as Error).message, false);
      setPending([]);
      setHistory([]);
    }
  }, [toast, projet]);

  // Liste des projets (pour choisir le graphe). Changer de graphe repart de zéro, liens compris.
  useEffect(() => {
    api.listProjects().then(setProjets).catch(() => setProjets([]));
  }, []);

  useEffect(() => {
    autoLinked.current = false;
    setView(null);
    setPending(null);
    setHistory(null);
    setCritic(null);
    setLinkJob(null);
    setJob(null);
    setSpotlight(null);
  }, [projet]);

  useEffect(() => {
    loadGraph();
    loadProposals();
    loadCritic();
  }, [loadGraph, loadProposals, loadCritic]);

  // Suivi de la tâche en cours : progression, puis rechargement des propositions à la fin.
  const running = job?.status === "queued" || job?.status === "running";
  useEffect(() => {
    if (!job || !running) return;
    const t = setInterval(async () => {
      try {
        const j = await knowledgeApi.job(job.id);
        setJob(j);
        if (j.status === "done" || j.status === "failed") loadProposals();
      } catch {
        // Erreur réseau passagère : nouvel essai au prochain intervalle.
      }
    }, POLL_MS);
    return () => clearInterval(t);
  }, [job, running, loadProposals]);

  async function decide(p: Proposal, d: "approve" | "reject") {
    try {
      const updated = d === "approve" ? await knowledgeApi.approve(p.id) : await knowledgeApi.reject(p.id);
      // La carte sort en fondu, puis disparaît de la liste.
      setSortants((x) => [...x, p.id]);
      window.setTimeout(() => {
        setPending((l) => l?.filter((x) => x.id !== p.id) ?? null);
        setSortants((x) => x.filter((id) => id !== p.id));
      }, 280);
      setHistory((l) => [updated, ...(l ?? [])]);
      toast(d === "approve" ? `${p.name} added to the graph` : `${p.name} rejected`);
      if (d === "approve") {
        loadGraph();
        loadCritic();
      }
    } catch (err) {
      toast((err as Error).message, false);
    }
  }

  // Liens de contenu entre sources : recalculés en tâche de fond, automatiquement quand les sources ont changé.
  const startLinks = useCallback(async () => {
    try {
      setLinkJob(await knowledgeApi.computeLinks(projet || undefined));
    } catch (err) {
      toast((err as Error).message, false);
    }
  }, [toast, projet]);

  useEffect(() => {
    if (view?.links_stale && !autoLinked.current && !lectureSeule) {
      autoLinked.current = true; // une seule fois par visite : pas de boucle si le calcul échoue
      startLinks();
    }
  }, [view, startLinks, lectureSeule]);

  const linking = linkJob?.status === "queued" || linkJob?.status === "running";
  useEffect(() => {
    if (!linkJob || !linking) return;
    const t = setInterval(async () => {
      try {
        const j = await knowledgeApi.job(linkJob.id);
        setLinkJob(j);
        if (j.status === "done") {
          toast(j.message);
          loadGraph();
        } else if (j.status === "failed") {
          toast(`Content links failed: ${j.message}`, false);
        }
      } catch {
        // Erreur réseau passagère : nouvel essai au prochain intervalle.
      }
    }, POLL_MS);
    return () => clearInterval(t);
  }, [linkJob, linking, loadGraph, toast]);

  // Approuve d'un coup les propositions vérifiées, puis relit le graphe et les contrôles.
  async function approveVerified() {
    const n = pending?.filter((p) => p.verification_status === "VERIFIED").length ?? 0;
    if (!n || !window.confirm(`Approve the ${n} verified proposals?\n\nTheir exact sentence was found in the passage. The proposals to review stay pending.`)) return;
    try {
      const r = await knowledgeApi.approveVerified(projet || undefined);
      toast(`${r.approved} proposals added to the graph`);
    } catch (err) {
      toast((err as Error).message, false);
    }
    await Promise.all([loadProposals(), loadGraph(), loadCritic()]);
  }

  // Décision sur un problème du Critic Agent ; le graphe est relu s'il a changé.
  async function decideIssue(issue: CriticIssue, action: CriticAction, keep?: string) {
    try {
      const d = await knowledgeApi.decide({ key: issue.key, action, keep }, projet || undefined);
      toast(d.summary);
      await Promise.all([loadCritic(), action === "dismiss" ? null : loadGraph()]);
    } catch (err) {
      toast((err as Error).message, false);
    }
  }

  const tabs: [Tab, string][] = [
    ["review", `Review${pending ? ` (${pending.length})` : ""}`],
    ["graph", "Graph"],
    ["reasoning", "Ask the graph"],
    ["critic", `Critic${critic ? ` (${critic.total})` : ""}`],
    ["history", "History"],
  ];

  return (
    <div className="mx-auto max-w-[1320px] px-5 py-8 sm:px-8">
      {/* En-tête : titre et choix du graphe côte à côte */}
      <header className="fade-cell flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-primary-600 dark:text-primary-300">Knowledge Graph</h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Articles, references and authors from the corpus, plus the methods, datasets, results and concepts you approved.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Graph"
            className={`${inputPill} transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10 sm:w-72`}
            value={projet}
            onChange={(e) => router.push(e.target.value ? `/knowledge-graph?project=${e.target.value}` : "/knowledge-graph")}
          >
            <option value="">My personal graph</option>
            {projets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          {lectureSeule && <Badge tone="gray">Read only</Badge>}
        </div>
      </header>
      {lectureSeule && (
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
          You read this project&apos;s graph. Validating proposals, merging entities and computing links are reserved to editors.
        </p>
      )}

      <StatsRow stats={stats} error={statsError} />
      <AgentsPanel
        job={job}
        pending={pending ?? []}
        onStart={setJob}
        view={view}
        onAsk={() => openTab("reasoning")}
        critic={critic}
        onReview={() => openTab("critic")}
        projet={projet}
        lectureSeule={lectureSeule}
      />

      <section ref={tabsRef} className="mt-8 scroll-mt-4">
        <OngletsBar
          tab={tab}
          items={tabs}
          onChange={(id) => {
            if (id === "graph") setSpotlight(null); // ouvert à la main : graphe sans mise en évidence
            setTab(id);
          }}
        />

        <div key={tab} className="swap-in mt-4">
          {tab === "review" && <ReviewList pending={pending} sortants={sortants} onDecide={decide} onApproveVerified={approveVerified} lectureSeule={lectureSeule} />}
          {tab === "graph" && <GraphPanel view={view} error={viewError} spotlight={spotlight} linkJob={linkJob} onRelink={startLinks} lectureSeule={lectureSeule} />}
          {tab === "critic" && (
            <CriticPanel report={critic} error={criticError} history={criticHistory} onDecide={decideIssue} onShow={showInGraph} onRefresh={loadCritic} lectureSeule={lectureSeule} />
          )}
          {tab === "history" &&
            (history === null ? (
              <div className="mt-4 h-24 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/10" />
            ) : history.length === 0 ? (
              <p className="mt-6 text-sm text-gray-500 dark:text-gray-400">No decision yet.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {history.map((p) => (
                  <ProposalCard key={p.id} p={p} />
                ))}
              </ul>
            ))}
        </div>

        {/* Gardé monté (caché) : les réponses restent visibles en revenant de l'onglet Graph. */}
        <div hidden={tab !== "reasoning"} className={tab === "reasoning" ? "swap-in mt-4" : "mt-4"}>
          <ReasoningPanel view={view} onShowInGraph={showInGraph} reason={(b) => knowledgeApi.reason(b, projet || undefined)} />
        </div>
      </section>
    </div>
  );
}
