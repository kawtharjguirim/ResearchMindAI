"use client";

// Onglet « Ask the graph » : questions au Reasoning Agent. Chaque réponse vient du graphe validé,
// avec les étapes suivies par l'agent et les phrases exactes qui justifient chaque résultat.
import { useMemo, useState, type FormEvent } from "react";
import { Icon } from "@/components/icons";
import { Badge, btnPrimary, btnSmSecondary, card, inputPill, type Tone } from "@/components/ui";
import { knowledgeApi, type EvidenceLink, type GraphView, type ReasonItem, type ReasonRequest, type ReasonResponse } from "@/lib/knowledge";
import { SourceLink } from "./graph-explorer";

type Turn = { request: ReasonRequest; question: string; response?: ReasonResponse; error?: string; busy: boolean };
type Example = { question: string; request: ReasonRequest };

const STATUS: Record<ReasonResponse["status"], [string, Tone]> = {
  answered: ["Answered", "green"],
  no_result: ["Nothing found", "gray"],
  not_understood: ["Not understood", "orange"],
  empty_graph: ["Empty graph", "gray"],
};
const UNDERSTOOD: Record<ReasonResponse["understood_by"], string> = {
  form: "Suggested analysis",
  rules: "Understood with keyword rules",
  llm: "Interpreted by the language model",
  none: "",
};
const VERB: Record<string, string> = { USES: "uses", EVALUATES: "evaluates", MENTIONS: "mentions" };

// Exemples tirés du graphe : les entités les plus reliées, pour des questions qui ont une réponse.
function examples(view: GraphView | null): Example[] {
  if (!view) return [];
  const degre = new Map<string, number>();
  view.edges.forEach((e) => {
    degre.set(e.target, (degre.get(e.target) ?? 0) + 1);
    degre.set(e.source, (degre.get(e.source) ?? 0) + 1);
  });
  const meilleur = (type: string) => view.nodes.filter((n) => n.type === type).sort((a, b) => (degre.get(b.id) ?? 0) - (degre.get(a.id) ?? 0))[0];
  const methode = meilleur("Method");
  const dataset = meilleur("Dataset");
  const document = meilleur("Document");
  const liste: Example[] = [];
  if (dataset) liste.push({ question: `Which methods are used with ${dataset.label}?`, request: { intent: "related", entities: [dataset.id], entity_type: "Method" } });
  if (methode && dataset) liste.push({ question: `How is ${methode.label} related to ${dataset.label}?`, request: { intent: "connection", entities: [methode.id, dataset.id] } });
  if (methode) liste.push({ question: `Which datasets were never used with ${methode.label}?`, request: { intent: "gaps", entities: [methode.id], entity_type: "Dataset" } });
  if (document) liste.push({ question: `Which documents are similar to ${document.label}?`, request: { intent: "similar", entities: [document.id] } });
  liste.push({ question: "What are the most frequent methods?", request: { intent: "top", entity_type: "Method" } });
  return liste;
}

export function EvidenceLine({ l }: { l: EvidenceLink }) {
  return (
    <li className="text-sm">
      <p className="text-xs text-gray-500 dark:text-gray-400">
        <SourceLink documentKey={l.document_key} title={l.document_title} /> {VERB[l.relation] ?? l.relation} <span className="font-medium text-gray-700 dark:text-gray-300">{l.entity}</span>
      </p>
      {l.evidences.map((v, i) => (
        <blockquote key={i} className="mt-1 border-l-2 border-primary-200 pl-3 text-gray-600 dark:border-primary-500/40 dark:text-gray-300">
          « {v.phrase} »{v.location && <span className="ml-1 text-xs text-gray-400">{v.location}</span>}
        </blockquote>
      ))}
    </li>
  );
}

function Item({ item, onShow }: { item: ReasonItem; onShow: (ids: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [premier, ...autres] = item.links;
  return (
    <li className="rounded-2xl border border-gray-100 p-4 transition duration-300 hover:-translate-y-0.5 hover:border-primary-200 hover:shadow-md dark:border-white/5 dark:hover:border-primary-500/40">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words text-sm font-medium text-gray-800 dark:text-white/90">{item.label}</p>
          {item.note && <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{item.note}</p>}
        </div>
        <button type="button" onClick={() => onShow(item.node_ids)} className={btnSmSecondary}>
          <Icon name="network" className="size-3.5" />
          Show in graph
        </button>
      </div>
      <ul className="mt-3 space-y-3">
        {premier && <EvidenceLine l={premier} />}
        {open && autres.map((l, i) => <EvidenceLine key={i} l={l} />)}
      </ul>
      {autres.length > 0 && (
        <button type="button" onClick={() => setOpen((o) => !o)} className="mt-2 text-xs font-medium text-primary-600 hover:underline dark:text-primary-300">
          {open ? "Hide the other relations" : `Show ${autres.length} more relation${autres.length > 1 ? "s" : ""}`}
        </button>
      )}
    </li>
  );
}

function Answer({ r, onShow, onAsk }: { r: ReasonResponse; onShow: (ids: string[]) => void; onAsk: (question: string, request: ReasonRequest) => void }) {
  const [label, tone] = STATUS[r.status];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={tone}>{label}</Badge>
        {UNDERSTOOD[r.understood_by] && <span className="text-xs text-gray-500 dark:text-gray-400">{UNDERSTOOD[r.understood_by]}</span>}
      </div>
      <p className="mt-3 text-sm leading-relaxed text-gray-800 dark:text-white/90">{r.answer}</p>

      {r.suggestions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {r.suggestions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onAsk(`Tell me about ${s.label}`, { intent: "overview", entities: [s.id] })}
              className="rounded-full border border-primary-200 bg-primary-50/60 px-3 py-1 text-xs text-primary-700 hover:bg-primary-50 dark:border-primary-500/30 dark:bg-primary-500/10 dark:text-primary-300"
            >
              {s.label}
            </button>
          ))}
        </div>
      )}

      {r.spotlight.length > 0 && r.status === "answered" && (
        <button type="button" onClick={() => onShow(r.spotlight)} className={`${btnSmSecondary} mt-3`}>
          <Icon name="network" className="size-3.5" />
          Show all results in the graph
        </button>
      )}

      <details className="mt-4" open>
        <summary className="cursor-pointer text-xs font-medium text-gray-700 dark:text-gray-300">How the agent reasoned</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-gray-600 dark:text-gray-300">
          {r.steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      </details>

      {r.items.length > 0 && (
        <ul className="mt-4 space-y-3">
          {r.items.map((item, i) => (
            <Item key={i} item={item} onShow={onShow} />
          ))}
        </ul>
      )}
    </div>
  );
}

export function ReasoningPanel({
  view,
  onShowInGraph,
  reason = knowledgeApi.reason,
}: {
  view: GraphView | null;
  onShowInGraph: (ids: string[]) => void;
  // Appel du Reasoning Agent ; remplaçable pour tester l'affichage sans backend.
  reason?: (body: ReasonRequest) => Promise<ReasonResponse>;
}) {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const exemples = useMemo(() => examples(view), [view]);
  const busy = turns.some((t) => t.busy);

  async function ask(texte: string, request: ReasonRequest) {
    if (busy) return;
    setTurns((l) => [{ request, question: texte, busy: true }, ...l]);
    try {
      const response = await reason({ ...request, question: texte });
      setTurns((l) => l.map((t, i) => (i === 0 ? { ...t, response, busy: false } : t)));
    } catch (err) {
      setTurns((l) => l.map((t, i) => (i === 0 ? { ...t, error: (err as Error).message, busy: false } : t)));
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q) return;
    setQuestion("");
    ask(q, {});
  }

  return (
    <div className="mt-4 space-y-4">
      <div className={`${card} p-5`}>
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Ask a question about your validated graph. The Reasoning Agent only reads the relations you approved: every result comes with the exact sentences that support it, and it says so when the graph has no answer.
        </p>
        <form onSubmit={submit} className="mt-4 flex gap-2">
          <input
            className={inputPill}
            value={question}
            maxLength={500}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. Which methods are used with this dataset?"
            aria-label="Question for the Reasoning Agent"
          />
          <button type="submit" disabled={busy || !question.trim()} className={`${btnPrimary} shrink-0 disabled:opacity-50`}>
            <Icon name={busy ? "refresh" : "chat"} className={`size-4 ${busy ? "animate-spin" : ""}`} />
            Ask
          </button>
        </form>
        {exemples.length > 0 && (
          <div className="mt-3">
            <p className="mb-2 text-xs font-medium text-gray-500 dark:text-gray-400">Try one of these</p>
            <div className="flex flex-wrap gap-2">
              {exemples.map((ex) => (
                <button
                  key={ex.question}
                  type="button"
                  disabled={busy}
                  onClick={() => ask(ex.question, ex.request)}
                  title={ex.question}
                  className="max-w-full truncate rounded-full border border-gray-200 px-3 py-1 text-xs text-gray-700 transition hover:border-primary-300 hover:bg-primary-50/60 disabled:opacity-50 dark:border-white/10 dark:text-gray-300 dark:hover:bg-white/5"
                >
                  {ex.question}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {turns.map((t, i) => (
        <div key={turns.length - i} className={`${card} fade-cell p-5`}>
          <div className="flex items-start gap-2">
            <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-white/10 dark:text-gray-400">
              <Icon name="chat" className="size-3.5" />
            </span>
            <p className="rounded-2xl bg-gray-50 px-4 py-2.5 text-sm text-gray-800 dark:bg-white/5 dark:text-white/90">{t.question}</p>
          </div>
          <div className="mt-3 pl-8">
            {t.busy && (
              <p className="inline-flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
                <span className="typing-dots text-primary-500"><i /><i /><i /></span>
                The Reasoning Agent is exploring your graph…
              </p>
            )}
            {t.error && <p className="text-sm text-error-500">{t.error}</p>}
            {t.response && <Answer r={t.response} onShow={onShowInGraph} onAsk={ask} />}
          </div>
        </div>
      ))}
    </div>
  );
}
