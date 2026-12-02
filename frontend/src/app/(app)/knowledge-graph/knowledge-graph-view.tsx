"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CountUp } from "@/components/animated-amount";
import { Icon, type IconName } from "@/components/icons";
import { useEntree } from "@/components/motion";
import { useToast } from "@/components/toast";
import { Badge, btnPrimary, btnSecondary, btnSmPrimary, btnSmSecondary, card, inputPill, Progress, type Tone } from "@/components/ui";
import {
  ENTITY_TYPES,
  knowledgeApi,
  type CriticAction,
  type CriticDecision,
  type CriticIssue,
  type CriticReport,
  type EntityType,
  type GraphNode,
  type GraphStats,
  type GraphView,
  type Job,
  type Proposal,
  type Verification,
} from "@/lib/knowledge";
import { api, type Project } from "@/lib/api";
import { videoApi, type Source } from "@/lib/video";
import { GraphExplorer, SourceLink, TYPE_TONE, typeColor } from "./graph-explorer";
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

// Couleurs des indicateurs du bandeau et des perspectives.
const VIOLET = "#7A5AF8";
const BLEU = "#4E6EFF";
const VERT = "#12B76A";
const ORANGE = "#F79009";
const CIEL = "#0BA5EC";

// Nœuds décoratifs du bandeau (position, couleur, rayon) : illustration, pas de données.
const NOEUDS_DECOR: [number, number, string, number][] = [
  [60, 90, VIOLET, 7],
  [140, 40, BLEU, 9],
  [220, 70, VERT, 6],
  [280, 130, ORANGE, 8],
  [160, 130, VIOLET, 11],
];

// Nombre lu dans le résumé de la tâche (ex. « 4 already known »), ou null s'il n'y figure pas.
function compte(message: string | undefined, motif: RegExp): number | null {
  const m = message ? motif.exec(message) : null;
  return m ? Number(m[1]) : null;
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

// Onglets : une pastille blanche glisse sous l'onglet choisi.
type Tab = "agents" | "review" | "reasoning" | "critic" | "history";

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

// Barre qui se remplit en glissant depuis zéro à l'affichage.
function Barre({ valeur, couleur }: { valeur: number; couleur: string }) {
  const entre = useEntree();
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-white/10">
      <div className="h-full rounded-full transition-[width] duration-700 ease-out" style={{ width: `${entre ? valeur : 0}%`, background: couleur }} />
    </div>
  );
}

// ---------- Bandeau ----------

// Illustration décorative : un petit réseau qui flotte, sans données.
function ReseauDecor() {
  return (
    <svg viewBox="0 0 320 180" aria-hidden className="pointer-events-none absolute -right-2 top-1/2 hidden h-[150%] -translate-y-1/2 sm:block md:right-4">
      <g stroke="#B9B2FE" strokeWidth="1.5" fill="none">
        <path d="M60 90 L140 40 L220 70 L280 130" />
        <path d="M140 40 L160 130 L60 90" />
        <path d="M220 70 L160 130 L280 130" />
      </g>
      {NOEUDS_DECOR.map(([x, y, couleur, r], i) => (
        <circle key={i} cx={x} cy={y} r={r} fill={couleur} className={i % 2 ? "float-b" : "float-a"} />
      ))}
    </svg>
  );
}

function Bandeau({ view }: { view: GraphView | null }) {
  return (
    <div className="fade-cell relative overflow-hidden rounded-[20px] border border-primary-100 bg-gradient-to-r from-primary-50 via-white to-violet-50 p-6 sm:p-8 dark:border-primary-500/20 dark:from-primary-500/10 dark:via-dark-secondary dark:to-violet-500/10">
      <div className="relative z-10 max-w-xl">
        <Badge tone="violet">
          <Icon name="network" className="size-3" />
          AI powered
        </Badge>
        <h1 className="mt-3 text-3xl font-semibold text-primary-600 dark:text-primary-300">Knowledge Graph</h1>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">Explore the connections between your research papers, concepts, authors and more.</p>
        {view && (
          <p className="mt-3 text-xs tabular-nums text-gray-500 dark:text-gray-400">
            {pluriel(view.nodes.length, "node")} · {pluriel(view.edges.length, "relation")} in this graph
          </p>
        )}
      </div>
      <ReseauDecor />
    </div>
  );
}

// ---------- Indicateurs ----------

type Kpi = { label: string; icon: IconName; valeur: number | null; note: string; color: string };

function KpiRow({ stats, error, entites, relations }: { stats: GraphStats | null; error: string; entites: number; relations: number }) {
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
  const kpis: Kpi[] = [
    { label: "Your entities", icon: "layers", valeur: stats ? entites : null, note: "approved by you", color: VIOLET },
    { label: "Corpus articles", icon: "book", valeur: stats ? (stats.noeuds.Paper ?? 0) : null, note: "in the arXiv corpus", color: BLEU },
    { label: "Authors", icon: "users", valeur: stats ? (stats.noeuds.Author ?? 0) : null, note: "from the corpus", color: CIEL },
    { label: "Concepts", icon: "target", valeur: stats ? (stats.noeuds.Concept ?? 0) : null, note: "approved concepts", color: ORANGE },
    { label: "Relationships", icon: "link", valeur: stats ? relations : null, note: "validated in this graph", color: VERT },
  ];
  return (
    <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-5">
      {kpis.map((k, i) => (
        <div
          key={k.label}
          className={`${card} fade-cell p-4 transition duration-300 hover:-translate-y-0.5 hover:shadow-md`}
          style={{ animationDelay: `${i * 60}ms` }}
        >
          <span className="inline-flex size-9 items-center justify-center rounded-xl" style={{ background: `${k.color}1a`, color: k.color }}>
            <Icon name={k.icon} className="size-4" />
          </span>
          <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">{k.label}</p>
          <p className="mt-0.5 text-2xl font-semibold tabular-nums text-gray-800 dark:text-white/90">
            {k.valeur === null ? "—" : <CountUp value={k.valeur} format={(n) => n.toLocaleString("en-GB")} />}
          </p>
          <p className="mt-1 text-xs text-gray-400">{k.note}</p>
        </div>
      ))}
    </div>
  );
}

// ---------- Colonne latérale ----------

// Un graphe de la liste : le personnel, ou un projet. Le choisi est mis en évidence.
function OptionGraphe({ label, icone, actif, sousTitre, onClick }: { label: string; icone: IconName; actif: boolean; sousTitre?: string; onClick: () => void }) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={actif}
        onClick={onClick}
        className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm transition-all duration-200 hover:-translate-y-0.5 ${
          actif
            ? "border-primary-200 bg-primary-50 text-primary-700 shadow-sm dark:border-primary-500/40 dark:bg-primary-500/15 dark:text-primary-300"
            : "border-transparent text-gray-600 hover:border-gray-200 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-white/5"
        }`}
      >
        <Icon name={icone} className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {sousTitre && <span className="shrink-0 text-xs text-gray-400">{sousTitre}</span>}
        {actif && <span className="size-2 shrink-0 rounded-full bg-primary-500" />}
      </button>
    </li>
  );
}

function ControlesGraphe({
  projets,
  projet,
  lectureSeule,
  sources,
  sourceId,
  onSourceChange,
  corpusLimit,
  onCorpusChange,
  extracting,
  running,
  onExtractSource,
  onExtractCorpus,
  onGraphChange,
  onAsk,
  onCritic,
}: {
  projets: Project[];
  projet: string;
  lectureSeule: boolean;
  sources: Source[];
  sourceId: string;
  onSourceChange: (id: string) => void;
  corpusLimit: number;
  onCorpusChange: (n: number) => void;
  extracting: boolean;
  running: boolean;
  onExtractSource: () => void;
  onExtractCorpus: () => void;
  onGraphChange: (id: string) => void;
  onAsk: () => void;
  onCritic: () => void;
}) {
  return (
    <div className={`${card} fade-cell p-5`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-gray-800 dark:text-white/90">Graph controls</h2>
        {lectureSeule && <Badge tone="gray">Read only</Badge>}
      </div>

      <p className="mb-2 mt-4 text-xs font-medium uppercase tracking-wide text-gray-400">Graph</p>
      <ul className="space-y-1.5">
        <OptionGraphe label="My personal graph" icone="book" actif={projet === ""} onClick={() => onGraphChange("")} />
        {projets.map((p) => (
          <OptionGraphe
            key={p.id}
            label={p.title}
            icone="layers"
            actif={projet === p.id}
            sousTitre={p.role === "reader" ? "Read only" : undefined}
            onClick={() => onGraphChange(p.id)}
          />
        ))}
      </ul>

      {!lectureSeule && (
        <>
          <p className="mb-2 mt-5 text-xs font-medium uppercase tracking-wide text-gray-400">Extract knowledge</p>
          <div className="space-y-2.5">
            <label htmlFor="kg-source" className="sr-only">
              {projet ? "Extract from a source of this project" : "Extract from one of your sources"}
            </label>
            <div className="flex gap-2">
              <select id="kg-source" className={`${inputPill} min-w-0 flex-1 transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`} value={sourceId} onChange={(e) => onSourceChange(e.target.value)}>
                <option value="">Choose a ready source</option>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
              <button type="button" disabled={!sourceId || extracting || running} onClick={onExtractSource} className={`${btnPrimary} btn-shine shrink-0 disabled:opacity-50`}>
                Extract
              </button>
            </div>
            {!projet && (
              <div className="flex gap-2">
                <input
                  id="kg-corpus"
                  type="number"
                  min={1}
                  max={80}
                  aria-label="Number of corpus articles to extract"
                  className={`${inputPill} min-w-0 flex-1 transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`}
                  value={corpusLimit}
                  onChange={(e) => onCorpusChange(Math.min(80, Math.max(1, Number(e.target.value) || 1)))}
                />
                <button type="button" disabled={extracting || running} onClick={onExtractCorpus} className={`${btnSecondary} shrink-0 disabled:opacity-50`}>
                  Corpus
                </button>
              </div>
            )}
            <p className="text-xs text-gray-400">Corpus extraction takes several minutes per article.</p>
          </div>
        </>
      )}

      <p className="mb-2 mt-5 text-xs font-medium uppercase tracking-wide text-gray-400">Quick actions</p>
      <div className="grid gap-2">
        <button type="button" onClick={onAsk} className={`${btnSmSecondary} h-10 justify-start px-3`}>
          <Icon name="chat" className="size-4" />
          Ask the graph
        </button>
        <button type="button" onClick={onCritic} className={`${btnSmSecondary} h-10 justify-start px-3`}>
          <Icon name="shield" className="size-4" />
          Check the graph
        </button>
      </div>
    </div>
  );
}

// Entités les plus connectées : celles qui apparaissent dans le plus de documents.
function EntitesTop({ classement }: { classement: { node: GraphNode; docs: number }[] }) {
  const max = Math.max(1, ...classement.map((c) => c.docs));
  return (
    <div className={`${card} fade-cell p-5`} style={{ animationDelay: "100ms" }}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-gray-800 dark:text-white/90">Top entities</h2>
        <span className="text-xs text-gray-400">by documents</span>
      </div>
      {classement.length === 0 ? (
        <p className="mt-4 text-sm text-gray-500 dark:text-gray-400">No entity is linked to a document yet.</p>
      ) : (
        <ol className="mt-4 space-y-3.5">
          {classement.map(({ node, docs }, i) => (
            <li key={node.id} className="fade-cell" style={{ animationDelay: `${i * 50}ms` }}>
              <div className="flex items-center gap-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-gray-200 text-[11px] font-medium text-gray-600 dark:border-white/10 dark:text-gray-300">
                  {i + 1}
                </span>
                <span className="size-2 shrink-0 rounded-full" style={{ background: typeColor(node.type) }} />
                <span className="min-w-0 flex-1 truncate text-sm text-gray-800 dark:text-white/90">{node.label}</span>
                <span className="shrink-0 text-xs tabular-nums text-gray-500 dark:text-gray-400">{pluriel(docs, "doc")}</span>
              </div>
              <div className="ml-9 mt-1.5">
                <Barre valeur={(100 * docs) / max} couleur={typeColor(node.type)} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// Perspectives calculées à partir des données réelles du graphe (rien n'est inventé).
type Perspective = { titre: string; detail: string; icone: IconName; color: string; onClick?: () => void };

function Perspectives({ items }: { items: Perspective[] }) {
  return (
    <div className={`${card} fade-cell p-5`} style={{ animationDelay: "160ms" }}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-gray-800 dark:text-white/90">Related insights</h2>
        <Badge tone="violet">AI</Badge>
      </div>
      <ul className="mt-4 space-y-2.5">
        {items.map((p, i) => {
          const contenu = (
            <>
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl" style={{ background: `${p.color}1a`, color: p.color }}>
                <Icon name={p.icone} className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-gray-800 dark:text-white/90">{p.titre}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-gray-500 dark:text-gray-400">{p.detail}</span>
              </span>
              {p.onClick && <Icon name="arrowLeft" className="mt-2.5 size-3.5 shrink-0 rotate-180 text-gray-300 transition group-hover:translate-x-0.5 group-hover:text-primary-500" />}
            </>
          );
          const classe = "group fade-cell flex w-full items-start gap-3 rounded-xl border border-gray-100 p-3 text-left transition duration-300 dark:border-white/5";
          return (
            <li key={i} style={{ animationDelay: `${i * 60}ms` }}>
              {p.onClick ? (
                <button type="button" onClick={p.onClick} className={`${classe} hover:-translate-y-0.5 hover:border-primary-200 hover:shadow-md dark:hover:border-primary-500/40`}>
                  {contenu}
                </button>
              ) : (
                <div className={classe}>{contenu}</div>
              )}
            </li>
          );
        })}
      </ul>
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
      ? `${pluriel(review, "proposal")} need a close check. Approve or reject each one in the Review tab.`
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

function Agents({
  job,
  pending,
  view,
  critic,
  onAsk,
  onReview,
}: {
  job: Job | null;
  pending: Proposal[];
  view: GraphView | null;
  critic: CriticReport | null;
  onAsk: () => void;
  onReview: () => void;
}) {
  const running = job?.status === "queued" || job?.status === "running";
  const [docState, docTone]: [string, Tone] = !job ? ["Idle", "gray"] : running ? ["Processing", "blue"] : job.status === "done" ? ["Completed", "green"] : ["Failed", "red"];
  const parType = ENTITY_TYPES.map((t) => [t, pending.filter((p) => p.entity_type === t).length] as const);
  const verified = pending.filter((p) => p.verification_status === "VERIFIED").length;
  const review = pending.filter((p) => p.verification_status === "NEEDS_REVIEW").length;

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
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
          <p>Start an extraction from the graph controls to read a document.</p>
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
  if (pending === null) return <div className="h-24 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/10" />;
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
            {pending.length === 0 ? "No proposal waiting for review. Start an extraction from the graph controls." : "No proposal matches these filters."}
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
  if (view === null) return <div className="mt-4 h-[600px] animate-pulse rounded-[20px] bg-gray-100 dark:bg-white/10" />;
  if (view.nodes.length === 0)
    return (
      <div className={`${card} fade-cell mt-4 flex flex-col items-center p-10 text-center`}>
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
            `Dashed lines link sources with similar content (${view.similar?.length ?? 0}); shared validated entities link documents too.`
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
  const [sources, setSources] = useState<Source[]>([]);
  const [sourceId, setSourceId] = useState("");
  const [corpusLimit, setCorpusLimit] = useState(1);
  const [extracting, setExtracting] = useState(false);
  const tabsRef = useRef<HTMLElement>(null);
  const graphRef = useRef<HTMLElement>(null);

  function openTab(id: Tab) {
    setTab(id);
    tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // Résultats du Reasoning Agent montrés dans le graphe (une nouvelle liste à chaque demande).
  function showInGraph(ids: string[]) {
    setSpotlight([...ids]);
    graphRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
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

  // Sources prêtes de ce graphe : celles du projet, ou les sources personnelles (sans projet).
  useEffect(() => {
    setSourceId("");
    videoApi
      .listSources()
      .then((list) => setSources(list.filter((s) => s.status === "ready" && UUID.test(s.id) && (s.project_id ?? "") === projet)))
      .catch(() => setSources([]));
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

  async function lancer(demarrer: () => Promise<Job>) {
    setExtracting(true);
    try {
      setJob(await demarrer());
      toast("Extraction started");
    } catch (err) {
      toast((err as Error).message, false);
    } finally {
      setExtracting(false);
    }
  }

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

  // Données dérivées du graphe affiché : entités les plus présentes, et perspectives.
  const entites = stats ? ENTITY_TYPES.reduce((s, t) => s + (stats.noeuds[t] ?? 0), 0) : 0;
  const classement = useMemo(() => {
    if (!view) return [];
    const documents = new Map<string, Set<string>>();
    for (const e of view.edges) {
      if (!documents.has(e.target)) documents.set(e.target, new Set());
      documents.get(e.target)!.add(e.source);
    }
    return view.nodes
      .filter((n) => n.type !== "Document")
      .map((node) => ({ node, docs: documents.get(node.id)?.size ?? 0 }))
      .filter((x) => x.docs > 0)
      .sort((a, b) => b.docs - a.docs)
      .slice(0, 8);
  }, [view]);

  const pendingCount = pending?.length ?? 0;
  const criticTotal = critic?.total ?? 0;
  const liens = view?.similar?.length ?? 0;
  const perspectives: Perspective[] = [];
  if (pendingCount > 0)
    perspectives.push({
      titre: `${pluriel(pendingCount, "proposal")} waiting`,
      detail: "Approve or reject them to grow your graph.",
      icone: "check",
      color: VIOLET,
      onClick: () => openTab("review"),
    });
  if (criticTotal > 0)
    perspectives.push({
      titre: `${pluriel(criticTotal, "issue")} to check`,
      detail: "Duplicates, conflicting results and uncertain sentences.",
      icone: "shield",
      color: ORANGE,
      onClick: () => openTab("critic"),
    });
  if (classement[0])
    perspectives.push({
      titre: `"${classement[0].node.label}" is the most connected`,
      detail: `Found in ${pluriel(classement[0].docs, "document")} of this graph.`,
      icone: "network",
      color: VERT,
    });
  if (liens > 0)
    perspectives.push({
      titre: `${pluriel(liens, "content link")} between sources`,
      detail: "Similar passages were found across your sources. Read them before relying on a link.",
      icone: "link",
      color: CIEL,
    });
  if (perspectives.length === 0)
    perspectives.push({ titre: "Your graph is up to date", detail: "Start an extraction to add entities from a new source.", icone: "check", color: VERT });

  const tabs: [Tab, string][] = [
    ["agents", "Agents"],
    ["review", `Review${pending ? ` (${pending.length})` : ""}`],
    ["reasoning", "Ask the graph"],
    ["critic", `Critic${critic ? ` (${critic.total})` : ""}`],
    ["history", "History"],
  ];

  return (
    <div className="mx-auto max-w-[1320px] px-5 py-8 sm:px-8">
      <Bandeau view={view} />
      {lectureSeule && (
        <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">
          You read this project&apos;s graph. Validating proposals, merging entities and computing links are reserved to editors.
        </p>
      )}

      <KpiRow stats={stats} error={statsError} entites={entites} relations={view?.edges.length ?? 0} />

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          {/* Explorateur du graphe */}
          <section ref={graphRef} className="scroll-mt-6">
            <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Graph explorer</h2>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Click a node for its sources, drag to move, Ctrl + scroll to zoom.</p>
            <GraphPanel view={view} error={viewError} spotlight={spotlight} linkJob={linkJob} onRelink={startLinks} lectureSeule={lectureSeule} />
          </section>

          {/* Onglets : agents, validation, questions, contrôles, historique */}
          <section ref={tabsRef} className={`${card} scroll-mt-6 p-5 sm:p-6`}>
            <OngletsBar tab={tab} items={tabs} onChange={setTab} />
            <div key={tab} className="swap-in mt-5">
              {tab === "agents" && (
                <Agents job={job} pending={pending ?? []} view={view} critic={critic} onAsk={() => openTab("reasoning")} onReview={() => openTab("critic")} />
              )}
              {tab === "review" && (
                <ReviewList pending={pending} sortants={sortants} onDecide={decide} onApproveVerified={approveVerified} lectureSeule={lectureSeule} />
              )}
              {tab === "critic" && (
                <CriticPanel report={critic} error={criticError} history={criticHistory} onDecide={decideIssue} onShow={showInGraph} onRefresh={loadCritic} lectureSeule={lectureSeule} />
              )}
              {tab === "history" &&
                (history === null ? (
                  <div className="h-24 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/10" />
                ) : history.length === 0 ? (
                  <p className="mt-6 text-sm text-gray-500 dark:text-gray-400">No decision yet.</p>
                ) : (
                  <ul className="space-y-3">
                    {history.map((p) => (
                      <ProposalCard key={p.id} p={p} />
                    ))}
                  </ul>
                ))}
            </div>

            {/* Gardé monté (caché) : les réponses restent visibles en changeant d'onglet. */}
            <div hidden={tab !== "reasoning"} className={tab === "reasoning" ? "swap-in mt-5" : "mt-5"}>
              <ReasoningPanel view={view} onShowInGraph={showInGraph} reason={(b) => knowledgeApi.reason(b, projet || undefined)} />
            </div>
          </section>
        </div>

        {/* Colonne latérale : contrôles, entités les plus présentes, perspectives */}
        <aside className="space-y-6">
          <ControlesGraphe
            projets={projets}
            projet={projet}
            lectureSeule={lectureSeule}
            sources={sources}
            sourceId={sourceId}
            onSourceChange={setSourceId}
            corpusLimit={corpusLimit}
            onCorpusChange={setCorpusLimit}
            extracting={extracting}
            running={running}
            onExtractSource={() => lancer(() => knowledgeApi.extractSource(sourceId))}
            onExtractCorpus={() => lancer(() => knowledgeApi.extractCorpus(corpusLimit))}
            onGraphChange={(id) => router.push(id ? `/knowledge-graph?project=${id}` : "/knowledge-graph")}
            onAsk={() => openTab("reasoning")}
            onCritic={() => openTab("critic")}
          />
          <EntitesTop classement={classement} />
          <Perspectives items={perspectives} />
        </aside>
      </div>
    </div>
  );
}
