"use client";

// Onglet « Critic » : problèmes repérés par le Critic Agent dans le graphe validé. Rien n'est modifié
// sans la décision de l'utilisateur : fusionner deux entités, supprimer une relation, ou garder tel quel.
import { useState } from "react";
import { Icon } from "@/components/icons";
import { Badge, btnSmPrimary, btnSmSecondary, card, type Tone } from "@/components/ui";
import type { CriticAction, CriticDecision, CriticIssue, CriticReport, IssueKind } from "@/lib/knowledge";
import { typeColor } from "./graph-explorer";
import { EvidenceLine } from "./reasoning-panel";

export const KIND: Record<IssueKind, [string, string, Tone]> = {
  contradiction: ["Different results", "Different results reported", "red"],
  duplicate: ["Possible duplicate", "Possible duplicates", "violet"],
  type_conflict: ["Type conflict", "Type conflicts", "blue"],
  weak_evidence: ["Uncertain sentence", "Uncertain sentences", "orange"],
};
const KINDS = Object.keys(KIND) as IssueKind[];
const DISMISS: Record<IssueKind, string> = {
  contradiction: "Mark as reviewed",
  duplicate: "Not a duplicate",
  type_conflict: "Keep both",
  weak_evidence: "Keep it",
};
const DECISION: Record<CriticDecision["decision"], [string, Tone]> = { merged: ["Merged", "violet"], removed: ["Removed", "red"], dismissed: ["Kept", "gray"] };

type Decide = (issue: CriticIssue, action: CriticAction, keep?: string) => Promise<void>;

function IssueCard({ issue, onDecide, onShow, lectureSeule }: { issue: CriticIssue; onDecide: Decide; onShow: (ids: string[]) => void; lectureSeule: boolean }) {
  const [keep, setKeep] = useState(issue.suggested_keep ?? issue.nodes[0]?.id ?? "");
  const [busy, setBusy] = useState<CriticAction | null>(null);
  const [open, setOpen] = useState(false);
  const [kindLabel, , tone] = KIND[issue.kind];
  const nom = (id: string) => issue.nodes.find((n) => n.id === id)?.label ?? id;
  const merge = issue.actions.includes("merge");

  async function run(action: CriticAction) {
    if (action === "merge") {
      const autre = issue.nodes.find((n) => n.id !== keep);
      if (!window.confirm(`Merge « ${autre?.label} » into « ${nom(keep)} »?\n\nIts relations and sentences move to « ${nom(keep)} », and its name becomes an alias.`)) return;
    }
    if (action === "remove" && !window.confirm("Remove this relation from your graph?\n\nThe proposal stays in the History tab.")) return;
    setBusy(action);
    try {
      await onDecide(issue, action, action === "merge" ? keep : undefined);
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="fade-cell rounded-2xl border border-gray-100 p-4 transition duration-300 hover:-translate-y-0.5 hover:border-primary-200 hover:shadow-md dark:border-white/5 dark:hover:border-primary-500/40">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Badge tone={tone}>{kindLabel}</Badge>
          <p className="mt-2 break-words text-sm font-medium text-gray-800 dark:text-white/90">{issue.title}</p>
        </div>
        <button type="button" onClick={() => onShow(issue.nodes.map((n) => n.id))} className={btnSmSecondary}>
          <Icon name="network" className="size-3.5" />
          Show in graph
        </button>
      </div>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{issue.explanation}</p>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {issue.nodes.map((n) => (
          <span key={n.id} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-gray-200 px-2.5 py-1 text-xs text-gray-700 dark:border-white/10 dark:text-gray-300">
            <span className="size-2 shrink-0 rounded-full" style={{ background: typeColor(n.type) }} />
            <span className="truncate">{n.label}</span>
            <span className="shrink-0 text-gray-400">{n.type === "Document" ? "document" : `${n.type.toLowerCase()} · ${n.documents} doc${n.documents > 1 ? "s" : ""}`}</span>
          </span>
        ))}
      </div>

      <ul className="mt-3 space-y-3">
        {(open ? issue.links : issue.links.slice(0, 2)).map((l, i) => (
          <EvidenceLine key={i} l={l} />
        ))}
      </ul>
      {issue.links.length > 2 && (
        <button type="button" onClick={() => setOpen((o) => !o)} className="mt-2 text-xs font-medium text-primary-600 hover:underline dark:text-primary-300">
          {open ? "Show fewer sentences" : `Show ${issue.links.length - 2} more sentence${issue.links.length - 2 > 1 ? "s" : ""}`}
        </button>
      )}

      {merge && !lectureSeule && (
        <fieldset className="mt-4">
          <legend className="text-xs font-medium text-gray-700 dark:text-gray-300">If you merge, keep:</legend>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
            {issue.nodes.map((n) => (
              <label key={n.id} className="inline-flex items-center gap-1.5 text-sm text-gray-700 dark:text-gray-300">
                <input type="radio" name={`keep-${issue.key}`} checked={keep === n.id} onChange={() => setKeep(n.id)} />
                « {n.label} »{n.id === issue.suggested_keep && <span className="text-xs text-gray-400">(suggested)</span>}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {!lectureSeule && (
      <div className="mt-3 flex flex-wrap gap-1.5">
        {merge && (
          <button type="button" disabled={!!busy} onClick={() => run("merge")} className={`${btnSmPrimary} disabled:opacity-50`}>
            <Icon name={busy === "merge" ? "refresh" : "check"} className={`size-3.5 ${busy === "merge" ? "animate-spin" : ""}`} />
            Merge
          </button>
        )}
        {issue.actions.includes("remove") && (
          <button type="button" disabled={!!busy} onClick={() => run("remove")} className={`${btnSmPrimary} disabled:opacity-50`}>
            <Icon name={busy === "remove" ? "refresh" : "x"} className={`size-3.5 ${busy === "remove" ? "animate-spin" : ""}`} />
            Remove this relation
          </button>
        )}
        <button type="button" disabled={!!busy} onClick={() => run("dismiss")} className={btnSmSecondary}>
          {DISMISS[issue.kind]}
        </button>
      </div>
      )}
    </li>
  );
}

export function CriticPanel({
  report,
  error,
  history,
  onDecide,
  onShow,
  onRefresh,
  lectureSeule,
}: {
  report: CriticReport | null;
  error: string;
  history: CriticDecision[];
  onDecide: Decide;
  onShow: (ids: string[]) => void;
  onRefresh: () => Promise<void>;
  lectureSeule: boolean;
}) {
  const [kind, setKind] = useState<IssueKind | "all">("all");
  const [refreshing, setRefreshing] = useState(false);

  if (error) return <p className="mt-6 text-sm text-error-500">{error}</p>;
  if (report === null) return <div className="mt-4 h-40 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/10" />;
  const visibles = report.issues.filter((i) => kind === "all" || i.kind === kind);

  return (
    <div className="mt-4 space-y-4">
      <div className={`${card} p-5`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <p className="max-w-2xl text-sm text-gray-600 dark:text-gray-300">
            The Critic Agent checks your validated graph for duplicates, conflicting results and uncertain sentences. It changes nothing by itself: each fix waits for your decision.
          </p>
          <button
            type="button"
            disabled={refreshing}
            onClick={async () => {
              setRefreshing(true);
              try {
                await onRefresh();
              } finally {
                setRefreshing(false);
              }
            }}
            className={btnSmSecondary}
          >
            <Icon name="refresh" className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Check again
          </button>
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-xs font-medium text-gray-700 dark:text-gray-300">What the agent checked</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-gray-600 dark:text-gray-300">
            {report.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </details>
        <div className="mt-4 flex flex-wrap gap-2">
          {(["all", ...KINDS] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={`rounded-full px-3 py-1 text-xs transition ${kind === k ? "bg-gray-900 text-white dark:bg-white dark:text-gray-900" : "border border-gray-200 text-gray-600 dark:border-white/10 dark:text-gray-300"}`}
            >
              {k === "all" ? `All (${report.total})` : `${KIND[k][1]} (${report.counts[k] ?? 0})`}
            </button>
          ))}
        </div>
      </div>

      {visibles.length === 0 ? (
        <div className={`${card} flex items-center gap-3 p-5 text-sm text-gray-600 dark:text-gray-300`}>
          <Icon name="shield" className="size-5 text-success-600" />
          {report.total === 0 ? "No issue found in your validated graph." : "No issue of this kind."}
        </div>
      ) : (
        <ul className="space-y-3">
          {visibles.map((issue) => (
            <IssueCard key={issue.key} issue={issue} onDecide={onDecide} onShow={onShow} lectureSeule={lectureSeule} />
          ))}
        </ul>
      )}
      {report.total > report.issues.length && (
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Showing the first {report.issues.length} of {report.total} issues: decide some of them, then check again.
        </p>
      )}

      {history.length > 0 && (
        <details className={`${card} p-5`}>
          <summary className="cursor-pointer text-sm font-medium text-gray-800 dark:text-white/90">Your decisions ({history.length})</summary>
          <ul className="mt-3 space-y-2">
            {history.map((d, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                <Badge tone={DECISION[d.decision][1]}>{DECISION[d.decision][0]}</Badge>
                <span className="min-w-0 break-words">{d.summary}</span>
                {d.created_at && <span className="text-xs text-gray-400">{d.created_at.slice(0, 10)}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
