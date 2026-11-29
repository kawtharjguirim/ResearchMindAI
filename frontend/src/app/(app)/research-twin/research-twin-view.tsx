"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@/components/icons";
import { useToast } from "@/components/toast";
import { Badge, btnPrimary, btnSecondary, btnSmPrimary, btnSmSecondary, card, inputPill, Progress, type Tone } from "@/components/ui";
import { api, type Project, type ProjectStatus } from "@/lib/api";
import { knowledgeApi, type Job } from "@/lib/knowledge";
import { collaborationApi, type ActivityEvent } from "@/lib/collaboration";
import { STATUSES, twinApi, type HistoryEvent, type ItemInput, type Section, type SourceRef, type Suggestion, type Twin, type TwinItem } from "@/lib/twin";

const POLL_MS = 3000;
const field = "w-full rounded-2xl border border-gray-300 bg-transparent px-4 py-3 text-sm text-gray-800 placeholder:text-gray-400 focus:border-primary-300 focus:outline-0 dark:border-gray-700 dark:text-white/90";
const labelCls = "mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300";

// Vrai quand l'utilisateur ne fait que consulter le projet (rôle lecteur) : les actions de modification sont masquées.
const LectureSeuleContext = createContext(false);

const PROJECT_STATUS: Record<ProjectStatus, string> = { in_progress: "In progress", literature_review: "Literature review", writing: "Writing" };

const STATUS_LABEL: Record<string, [string, Tone]> = {
  not_started: ["Not started", "gray"],
  in_progress: ["In progress", "blue"],
  achieved: ["Achieved", "green"],
  proposed: ["Proposed", "gray"],
  supported: ["Supported", "green"],
  rejected: ["Rejected", "red"],
  needs_review: ["Needs review", "orange"],
  planned: ["Planned", "gray"],
  running: ["Running", "blue"],
  completed: ["Completed", "green"],
  open: ["Open", "orange"],
  explored: ["Explored", "green"],
};

type DetailField = { key: string; label: string; multiline?: boolean; options?: [string, string][] };

// Description de chaque section : libellés et champs propres (rangés dans `details` côté backend).
const SECTIONS: Record<Section, { label: string; plural: string; empty: string; details: DetailField[] }> = {
  objective: { label: "Objective", plural: "Objectives", empty: "No objective yet. Add the main and specific objectives of the project.", details: [] },
  hypothesis: {
    label: "Hypothesis",
    plural: "Hypotheses",
    empty: "No hypothesis yet.",
    details: [{ key: "evidence", label: "Supporting evidence", multiline: true }],
  },
  method: {
    label: "Method",
    plural: "Methods",
    empty: "No method yet. Add the methods, models and approaches you use.",
    details: [
      { key: "architecture", label: "Model architecture" },
      { key: "approach", label: "Experimental approach" },
      { key: "reason", label: "Why this method", multiline: true },
    ],
  },
  dataset: { label: "Dataset", plural: "Datasets", empty: "No dataset yet.", details: [{ key: "link", label: "Source or download link" }] },
  experiment: {
    label: "Experiment",
    plural: "Experiments",
    empty: "No experiment yet.",
    details: [
      { key: "parameters", label: "Parameters and configuration", multiline: true },
      { key: "dataset", label: "Dataset used" },
    ],
  },
  result: {
    label: "Result",
    plural: "Results",
    empty: "No result yet. Record findings with their metrics and sources.",
    details: [
      { key: "metrics", label: "Metrics and measurements" },
      { key: "related", label: "Related hypotheses or experiments" },
    ],
  },
  limitation: {
    label: "Limitation",
    plural: "Limitations",
    empty: "No limitation yet.",
    details: [
      {
        key: "origin",
        label: "Origin",
        options: [
          ["paper", "Identified in scientific papers"],
          ["own", "Limitation of my own work"],
          ["technical", "Technical or methodological challenge"],
        ],
      },
    ],
  },
  gap: {
    label: "Research gap",
    plural: "Research gaps",
    empty: "No research gap yet.",
    details: [
      {
        key: "kind",
        label: "Kind",
        options: [
          ["underexplored", "Underexplored topic"],
          ["recurring_limitation", "Recurring limitation across papers"],
          ["contradiction", "Contradiction between studies"],
          ["untested_method", "Method not sufficiently tested"],
          ["future_direction", "Potential future direction"],
        ],
      },
    ],
  },
};

type Tab = "overview" | "question" | "problem" | "objectives" | "hypotheses" | "methods" | "datasets" | "results" | "limitations" | "gaps";
const TABS: [Tab, string, Section[]][] = [
  ["overview", "Overview", []],
  ["question", "Research Question", []],
  ["problem", "Problem Statement", []],
  ["objectives", "Objectives", ["objective"]],
  ["hypotheses", "Hypotheses", ["hypothesis"]],
  ["methods", "Methods", ["method"]],
  ["datasets", "Datasets & Experiments", ["dataset", "experiment"]],
  ["results", "Results", ["result"]],
  ["limitations", "Limitations", ["limitation"]],
  ["gaps", "Research Gaps", ["gap"]],
];

function dateCourte(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function SourceRefLine({ s }: { s: SourceRef }) {
  const texte = `${s.document_title}${s.location ? ` · ${s.location}` : ""}`;
  const lien = s.document_key.startsWith("source:") ? `/sources/${s.document_key.slice(7)}` : null;
  return (
    <div className="mt-2 text-xs">
      {s.excerpt && <blockquote className="border-l-2 border-primary-200 pl-3 text-gray-600 dark:border-primary-500/40 dark:text-gray-300">« {s.excerpt} »</blockquote>}
      <p className="mt-1 text-gray-500 dark:text-gray-400">
        Source:{" "}
        {lien ? (
          <Link href={lien} className="text-primary-600 hover:underline dark:text-primary-300">
            {texte}
          </Link>
        ) : (
          texte
        )}
      </p>
    </div>
  );
}

// ---------- Formulaire d'élément ----------

function ItemForm({ section, initial, onSubmit, onCancel }: { section: Section; initial?: TwinItem; onSubmit: (input: Omit<ItemInput, "section">) => Promise<void>; onCancel: () => void }) {
  const info = SECTIONS[section];
  const statuts = STATUSES[section];
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [status, setStatus] = useState(initial?.status ?? statuts?.[0] ?? "");
  const [progress, setProgress] = useState(initial?.progress ?? 0);
  const [details, setDetails] = useState<Record<string, string>>(initial?.details ?? {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError("A title is required.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const nettoyes = Object.fromEntries(Object.entries(details).filter(([, v]) => v.trim()));
      await onSubmit({ title: title.trim(), description, ...(statuts ? { status } : {}), ...(section === "objective" ? { progress } : {}), details: nettoyes });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-2xl border border-primary-200 bg-primary-50/40 p-4 dark:border-primary-500/30 dark:bg-white/5">
      <div>
        <label className={labelCls} htmlFor={`t-${section}`}>
          {info.label} title
        </label>
        <input id={`t-${section}`} className={inputPill} value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div>
        <label className={labelCls} htmlFor={`d-${section}`}>
          Description
        </label>
        <textarea id={`d-${section}`} className={field} rows={3} value={description} maxLength={5000} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {statuts && (
          <div>
            <label className={labelCls} htmlFor={`s-${section}`}>
              Status
            </label>
            <select id={`s-${section}`} className={inputPill} value={status} onChange={(e) => setStatus(e.target.value)}>
              {statuts.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]?.[0] ?? s}
                </option>
              ))}
            </select>
          </div>
        )}
        {section === "objective" && (
          <div>
            <label className={labelCls} htmlFor="p-objective">
              Progress (%)
            </label>
            <input id="p-objective" type="number" min={0} max={100} className={inputPill} value={progress} onChange={(e) => setProgress(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} />
          </div>
        )}
        {info.details.map((d) => (
          <div key={d.key} className={d.multiline ? "sm:col-span-2" : ""}>
            <label className={labelCls} htmlFor={`x-${section}-${d.key}`}>
              {d.label}
            </label>
            {d.options ? (
              <select id={`x-${section}-${d.key}`} className={inputPill} value={details[d.key] ?? ""} onChange={(e) => setDetails((v) => ({ ...v, [d.key]: e.target.value }))}>
                <option value="">—</option>
                {d.options.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            ) : d.multiline ? (
              <textarea id={`x-${section}-${d.key}`} className={field} rows={2} value={details[d.key] ?? ""} onChange={(e) => setDetails((v) => ({ ...v, [d.key]: e.target.value }))} />
            ) : (
              <input id={`x-${section}-${d.key}`} className={inputPill} value={details[d.key] ?? ""} onChange={(e) => setDetails((v) => ({ ...v, [d.key]: e.target.value }))} />
            )}
          </div>
        ))}
      </div>
      {error && <p className="text-sm text-error-500">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={`${btnPrimary} h-9 px-4 disabled:opacity-50`}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onCancel} className={`${btnSecondary} h-9 px-4`}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// ---------- Élément et section ----------

function ItemCard({ item, onEdit, onDelete }: { item: TwinItem; onEdit: () => void; onDelete: () => void }) {
  const info = SECTIONS[item.section];
  const statut = STATUS_LABEL[item.status];
  const lectureSeule = useContext(LectureSeuleContext);
  return (
    <li className="rounded-2xl border border-gray-100 p-4 dark:border-white/5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-gray-800 dark:text-white/90">{item.title}</span>
          {statut && <Badge tone={statut[1]}>{statut[0]}</Badge>}
          {item.origin === "suggestion" && <Badge tone="violet">From a source</Badge>}
          {item.origin === "assistant" && <Badge tone="blue">From the assistant</Badge>}
        </div>
        {!lectureSeule && (
        <div className="flex gap-1">
          <button type="button" onClick={onEdit} className="rounded-full px-2.5 py-1 text-xs text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10">
            Edit
          </button>
          <button type="button" onClick={onDelete} className="rounded-full px-2.5 py-1 text-xs text-gray-500 hover:bg-gray-100 hover:text-error-500 dark:hover:bg-white/10" aria-label={`Delete ${item.title}`}>
            Delete
          </button>
        </div>
        )}
      </div>
      {item.section === "objective" && (
        <div className="mt-2 flex items-center gap-2">
          <Progress value={item.progress} />
          <span className="text-xs text-gray-500">{item.progress}%</span>
        </div>
      )}
      {item.description && <p className="mt-2 whitespace-pre-line text-sm text-gray-600 dark:text-gray-300">{item.description}</p>}
      {info.details
        .filter((d) => item.details[d.key])
        .map((d) => (
          <p key={d.key} className="mt-1 text-xs text-gray-600 dark:text-gray-300">
            <span className="font-medium">{d.label}:</span> {d.options?.find(([v]) => v === item.details[d.key])?.[1] ?? item.details[d.key]}
          </p>
        ))}
      {item.sources.map((s, i) => (
        <SourceRefLine key={i} s={s} />
      ))}
    </li>
  );
}

function ItemsSection({ projectId, section, items, onChanged, onGenerate, generating }: { projectId: string; section: Section; items: TwinItem[]; onChanged: () => Promise<void>; onGenerate: () => void; generating: boolean }) {
  const toast = useToast();
  const info = SECTIONS[section];
  const lectureSeule = useContext(LectureSeuleContext);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  async function remove(item: TwinItem) {
    if (!window.confirm(`Delete « ${item.title} »?`)) return;
    try {
      await twinApi.deleteItem(projectId, item.id);
      await onChanged();
      toast(`${info.label} deleted`);
    } catch (err) {
      toast((err as Error).message, false);
    }
  }

  return (
    <div className="mt-6">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-800 dark:text-white/90">
          {info.plural} <span className="font-normal text-gray-400">({items.length})</span>
        </h3>
        {!adding && !lectureSeule && (
          <button type="button" onClick={() => setAdding(true)} className={`${btnSecondary} h-9 px-4`}>
            <Icon name="plus" className="size-4" />
            Add {info.label.toLowerCase()}
          </button>
        )}
      </div>
      {section === "gap" && <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">Research gaps are potential opportunities to explore, not confirmed scientific facts.</p>}
      {adding && (
        <div className="mt-3">
          <ItemForm
            section={section}
            onCancel={() => setAdding(false)}
            onSubmit={async (input) => {
              await twinApi.addItem(projectId, { section, ...input });
              await onChanged();
              setAdding(false);
              toast(`${info.label} added`);
            }}
          />
        </div>
      )}
      {items.length === 0 && !adding ? (
        <div className="mt-3 rounded-2xl border border-dashed border-gray-200 p-6 text-center dark:border-white/10">
          <p className="text-sm text-gray-500 dark:text-gray-400">{info.empty}</p>
          {!lectureSeule && (
          <div className="mt-3 flex justify-center gap-2">
            <button type="button" onClick={() => setAdding(true)} className={`${btnSecondary} h-9 px-4`}>
              Add manually
            </button>
            {section !== "objective" && section !== "hypothesis" && section !== "experiment" && (
              <button type="button" disabled={generating} onClick={onGenerate} className={`${btnPrimary} h-9 px-4 disabled:opacity-50`}>
                Generate suggestions from sources
              </button>
            )}
          </div>
          )}
        </div>
      ) : (
        <ul className="mt-3 space-y-3">
          {items.map((item) =>
            editing === item.id ? (
              <li key={item.id}>
                <ItemForm
                  section={section}
                  initial={item}
                  onCancel={() => setEditing(null)}
                  onSubmit={async (input) => {
                    await twinApi.updateItem(projectId, item.id, input);
                    await onChanged();
                    setEditing(null);
                    toast(`${info.label} updated`);
                  }}
                />
              </li>
            ) : (
              <ItemCard key={item.id} item={item} onEdit={() => setEditing(item.id)} onDelete={() => remove(item)} />
            ),
          )}
        </ul>
      )}
    </div>
  );
}

// ---------- Champs texte de la fiche (question, problématique) ----------

function TextEditor({ fields, twin, onSave }: { fields: { key: keyof Twin; label: string; rows?: number }[]; twin: Twin; onSave: (changes: Partial<Twin>) => Promise<void> }) {
  const lectureSeule = useContext(LectureSeuleContext);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.key, String(twin[f.key] ?? "")])));
  const [busy, setBusy] = useState(false);
  const modifie = fields.some((f) => values[f.key] !== String(twin[f.key] ?? ""));
  return (
    <form
      className="mt-6 space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await onSave(Object.fromEntries(fields.map((f) => [f.key, values[f.key]])) as Partial<Twin>);
        } finally {
          setBusy(false);
        }
      }}
    >
      {fields.map((f) => (
        <div key={String(f.key)}>
          <label className={labelCls} htmlFor={`f-${String(f.key)}`}>
            {f.label}
          </label>
          <textarea id={`f-${String(f.key)}`} className={field} rows={f.rows ?? 4} readOnly={lectureSeule} value={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
        </div>
      ))}
      {!lectureSeule && (
        <button type="submit" disabled={!modifie || busy} className={`${btnPrimary} h-10 px-5 disabled:opacity-50`}>
          {busy ? "Saving…" : "Save changes"}
        </button>
      )}
    </form>
  );
}

function RelatedQuestions({ twin, onSave }: { twin: Twin; onSave: (changes: Partial<Twin>) => Promise<void> }) {
  const lectureSeule = useContext(LectureSeuleContext);
  const [nouvelle, setNouvelle] = useState("");
  const questions = twin.related_questions;
  return (
    <div className="mt-6">
      <h3 className="text-sm font-semibold text-gray-800 dark:text-white/90">Related scientific questions</h3>
      {questions.length === 0 ? (
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">No related question yet.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {questions.map((q, i) => (
            <li key={i} className="flex items-start justify-between gap-2 rounded-xl border border-gray-100 px-3 py-2 text-sm text-gray-700 dark:border-white/5 dark:text-gray-300">
              {q}
              {!lectureSeule && (
                <button type="button" onClick={() => onSave({ related_questions: questions.filter((_, j) => j !== i) })} className="text-xs text-gray-400 hover:text-error-500" aria-label="Remove question">
                  <Icon name="x" className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!lectureSeule && (
      <form
        className="mt-3 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!nouvelle.trim()) return;
          await onSave({ related_questions: [...questions, nouvelle.trim()] });
          setNouvelle("");
        }}
      >
        <input className={inputPill} value={nouvelle} onChange={(e) => setNouvelle(e.target.value)} placeholder="Add a related question" />
        <button type="submit" disabled={!nouvelle.trim()} className={`${btnSecondary} shrink-0 disabled:opacity-50`}>
          Add
        </button>
      </form>
      )}
    </div>
  );
}

// ---------- Suggestions ----------

function SuggestionCard({ s, onAccept, onReject }: { s: Suggestion; onAccept: (edits?: { title?: string; description?: string; section?: Section }) => Promise<void>; onReject: () => Promise<void> }) {
  const lectureSeule = useContext(LectureSeuleContext);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(s.title);
  const [description, setDescription] = useState(s.description);
  const [section, setSection] = useState<Section>(s.section);
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="rounded-2xl border border-gray-100 p-4 dark:border-white/5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="violet">{SECTIONS[s.section].label}</Badge>
        <Badge tone={s.verification_status === "VERIFIED" ? "green" : "orange"}>{s.verification_status === "VERIFIED" ? "Verified" : "Needs review"}</Badge>
      </div>
      {editing ? (
        <div className="mt-3 space-y-2">
          <input className={inputPill} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Suggestion title" />
          <textarea className={field} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} aria-label="Suggestion description" />
          <select className={inputPill} value={section} onChange={(e) => setSection(e.target.value as Section)} aria-label="Target section">
            {(Object.keys(SECTIONS) as Section[]).map((k) => (
              <option key={k} value={k}>
                {SECTIONS[k].label}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <>
          <p className="mt-2 text-sm font-medium text-gray-800 dark:text-white/90">{s.title}</p>
          {s.description && <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{s.description}</p>}
        </>
      )}
      <SourceRefLine s={s} />
      {/* Boutons compacts : le panneau est étroit, les trois actions tiennent sur une ligne. */}
      {!lectureSeule && (
      <div className="mt-3 flex flex-nowrap gap-1.5">
        <button
          type="button"
          disabled={busy || !title.trim()}
          onClick={() => run(() => onAccept(editing ? { title: title.trim(), description, section } : undefined))}
          className={`${btnSmPrimary} disabled:opacity-50`}
        >
          <Icon name="check" className="size-3.5" />
          Accept
        </button>
        {editing ? (
          <button type="button" disabled={busy} onClick={() => setEditing(false)} className={btnSmSecondary}>
            Cancel
          </button>
        ) : (
          <button type="button" disabled={busy} onClick={() => setEditing(true)} className={btnSmSecondary}>
            Edit
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => run(onReject)} className={btnSmSecondary}>
          <Icon name="x" className="size-3.5" />
          Reject
        </button>
      </div>
      )}
    </li>
  );
}

// ---------- Vue principale ----------

const ACTION_LABEL: Record<string, string> = {
  twin_created: "Project created",
  question_updated: "Research question updated",
  overview_updated: "Overview updated",
  item_created: "Added",
  item_updated: "Updated",
  item_deleted: "Removed",
  suggestion_accepted: "Suggestion accepted",
  suggestion_rejected: "Suggestion rejected",
  answer_added: "Added from the assistant",
  source_added: "New source added",
};

export function ResearchTwinView() {
  const toast = useToast();
  const router = useRouter();
  const params = useSearchParams();
  const projectParam = params.get("project");

  const [projects, setProjects] = useState<Project[] | null>(null);
  const [twin, setTwin] = useState<Twin | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("overview");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [history, setHistory] = useState<HistoryEvent[]>([]);
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const [job, setJob] = useState<Job | null>(null);
  const [editingOverview, setEditingOverview] = useState(false);

  const projectId = projectParam ?? projects?.[0]?.id ?? null;

  useEffect(() => {
    api.listProjects().then(setProjects).catch((err) => setError((err as Error).message));
  }, []);

  const load = useCallback(async () => {
    if (!projectId) return;
    try {
      const [t, s, h] = await Promise.all([twinApi.get(projectId), twinApi.suggestions(projectId), twinApi.history(projectId)]);
      setTwin(t);
      setSuggestions(s);
      setHistory(h);
      collaborationApi.activity(projectId).then(setActivity).catch(() => setActivity([]));
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  }, [projectId]);

  useEffect(() => {
    setTwin(null);
    setJob(null);
    load();
  }, [load]);

  // Suivi de la génération des suggestions, puis rechargement à la fin.
  const generating = job?.status === "queued" || job?.status === "running";
  useEffect(() => {
    if (!job || !generating) return;
    const t = setInterval(async () => {
      try {
        const j = await knowledgeApi.job(job.id);
        setJob(j);
        if (j.status === "done" || j.status === "failed") {
          await load();
          toast(j.status === "done" ? j.message : `AI update failed: ${j.message}`, j.status === "done");
        }
      } catch {
        // Erreur réseau passagère : nouvel essai au prochain intervalle.
      }
    }, POLL_MS);
    return () => clearInterval(t);
  }, [job, generating, load, toast]);

  async function generate() {
    if (!projectId) return;
    try {
      setJob(await twinApi.generate(projectId));
      toast("AI update started: reading the project sources");
    } catch (err) {
      toast((err as Error).message, false);
    }
  }

  async function save(changes: Partial<Twin>) {
    if (!projectId) return;
    try {
      setTwin(await twinApi.update(projectId, changes));
      setHistory(await twinApi.history(projectId));
      collaborationApi.activity(projectId).then(setActivity).catch(() => setActivity([]));
      toast("Research Twin updated");
    } catch (err) {
      toast((err as Error).message, false);
      throw err;
    }
  }

  const parSection = useMemo(() => {
    const m: Record<Section, TwinItem[]> = { objective: [], hypothesis: [], method: [], dataset: [], experiment: [], result: [], limitation: [], gap: [] };
    twin?.items.forEach((i) => m[i.section].push(i));
    return m;
  }, [twin]);

  if (projects !== null && projects.length === 0) {
    return (
      <div className="mx-auto max-w-[900px] px-5 py-16 text-center sm:px-8">
        <h1 className="text-2xl font-semibold text-gray-800 dark:text-white/90">Research Twin</h1>
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">Create a project first: its question, objectives and hypotheses initialise its Research Twin.</p>
        <Link href="/projects" className={`${btnPrimary} mt-6 inline-flex`}>
          Go to my projects
        </Link>
      </div>
    );
  }

  if (error && !twin) {
    return (
      <div className="mx-auto max-w-[1200px] px-5 py-8 sm:px-8">
        <p className="text-sm text-error-500">{error}</p>
        <button type="button" onClick={load} className={`${btnSecondary} mt-4`}>
          Try again
        </button>
      </div>
    );
  }

  if (!twin || !projectId) {
    return (
      <div className="mx-auto max-w-[1200px] px-5 py-8 sm:px-8">
        <div className={`${card} h-40 animate-pulse`} />
      </div>
    );
  }

  const lectureSeule = twin.role === "reader";
  const sectionsDuTab = TABS.find(([t]) => t === tab)?.[2] ?? [];
  const compteurs: [string, number][] = [
    ["Linked sources", twin.counts.sources],
    ["Objectives", twin.counts.objectives],
    ["Hypotheses", twin.counts.hypotheses],
    ["Experiments", twin.counts.experiments],
    ["Pending suggestions", twin.counts.pending_suggestions],
  ];

  return (
    <LectureSeuleContext.Provider value={lectureSeule}>
    <div className="mx-auto max-w-[1300px] px-5 py-8 sm:px-8">
      {/* En-tête */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold text-gray-800 dark:text-white/90">{twin.title}</h1>
            <Badge tone="blue">{PROJECT_STATUS[twin.status]}</Badge>
          </div>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Research Twin · last updated {dateCourte(twin.updated_at)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {projects && projects.length > 1 && (
            <select className={`${inputPill} h-11 w-56`} value={projectId} onChange={(e) => router.push(`/research-twin?project=${e.target.value}`)} aria-label="Switch project">
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          )}
          <Link href={`/assistant?project=${projectId}`} className={btnSecondary}>
            <Icon name="chat" className="size-4" />
            Ask the assistant
          </Link>
          {!lectureSeule && (
            <>
              <button type="button" onClick={() => setEditingOverview((v) => !v)} className={btnSecondary}>
                Edit
              </button>
              <button type="button" disabled={generating} onClick={generate} className={`${btnPrimary} disabled:opacity-60`}>
                <Icon name={generating ? "refresh" : "layers"} className={`size-4 ${generating ? "animate-spin" : ""}`} />
                {generating ? "AI update running…" : "AI Update"}
              </button>
            </>
          )}
        </div>
      </div>

      {lectureSeule && (
        <div className={`${card} mt-4 p-4 text-sm text-gray-600 dark:text-gray-300`}>
          Lecture seule : ce projet vous est partagé en lecture. Vous consultez le Research Twin sans pouvoir le modifier.
        </div>
      )}

      {generating && job && (
        <div className={`${card} mt-4 p-4 text-sm text-gray-600 dark:text-gray-300`}>
          <p>Reading the project sources and checking every suggestion against its source sentence.</p>
          {job.total > 0 && (
            <div className="mt-2 flex items-center gap-3">
              <Progress value={Math.round((100 * job.progress) / job.total)} />
              <span className="shrink-0 text-xs">
                {job.progress} / {job.total} passages
              </span>
            </div>
          )}
        </div>
      )}

      {editingOverview && (
        <div className={`${card} mt-4 p-5`}>
          <OverviewForm twin={twin} onCancel={() => setEditingOverview(false)} onSave={async (c) => {
            await save(c);
            setEditingOverview(false);
          }} />
        </div>
      )}

      {/* Tableau de bord */}
      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <div className={`${card} col-span-2 p-4 sm:col-span-3 lg:col-span-1`}>
          <p className="text-xs text-gray-500 dark:text-gray-400">Research progress</p>
          <p className="mt-1 text-xl font-semibold text-gray-800 dark:text-white/90">{twin.progress}%</p>
          <Progress value={twin.progress} className="mt-2 h-1.5" />
        </div>
        {compteurs.map(([label, n]) => (
          <div key={label} className={`${card} p-4`}>
            <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
            <p className="mt-1 text-xl font-semibold text-gray-800 dark:text-white/90">{n}</p>
          </div>
        ))}
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)_340px]">
        {/* Navigation */}
        <nav className={`${card} h-fit self-start p-2 lg:sticky lg:top-4`} aria-label="Research Twin sections">
          {TABS.map(([id, label, sections]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition ${tab === id ? "bg-primary-50 font-medium text-primary-700 dark:bg-primary-500/15 dark:text-primary-300" : "text-gray-600 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-white/5"}`}
            >
              {label}
              {sections.length > 0 && <span className="text-xs text-gray-400">{sections.reduce((n, s) => n + parSection[s].length, 0)}</span>}
            </button>
          ))}
        </nav>

        {/* Contenu */}
        <section className={`${card} min-w-0 self-start p-6`}>
          {tab === "overview" && (
            <div>
              <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Overview</h2>
              <p className="mt-3 whitespace-pre-line text-sm text-gray-600 dark:text-gray-300">{twin.description || "No description yet. Use Edit to describe the project in a few lines."}</p>
              {twin.main_objective && (
                <p className="mt-3 text-sm text-gray-700 dark:text-gray-300">
                  <span className="font-medium">Main objective:</span> {twin.main_objective}
                </p>
              )}
              <p className="mt-3 text-sm text-gray-700 dark:text-gray-300">
                <span className="font-medium">Research question:</span> {twin.research_question || "—"}
              </p>
              <h3 className="mt-8 text-sm font-semibold text-gray-800 dark:text-white/90">Project activity</h3>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Who did what on this project, most recent first.</p>
              {activity.length === 0 ? (
                <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">No activity yet.</p>
              ) : (
                <ul className="mt-3 divide-y divide-gray-100 dark:divide-white/5">
                  {activity.slice(0, 30).map((e) => (
                    <li key={e.id} className="py-2 text-sm">
                      <p className="text-gray-800 dark:text-white/90">{e.summary}</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {e.actor} · {dateCourte(e.created_at)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              <h3 className="mt-8 text-sm font-semibold text-gray-800 dark:text-white/90">Research timeline</h3>
              {history.length === 0 ? (
                <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">No event yet.</p>
              ) : (
                <ol className="mt-3 space-y-3 border-l border-gray-200 pl-4 dark:border-white/10">
                  {history.slice(0, 40).map((h) => (
                    <li key={h.id} className="relative text-sm">
                      <span className="absolute -left-[21px] top-1.5 size-2.5 rounded-full bg-primary-400" />
                      <p className="text-gray-800 dark:text-white/90">{h.summary || ACTION_LABEL[h.action] || h.action}</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {h.actor && `${h.actor} · `}
                        {ACTION_LABEL[h.action] ?? h.action} · {dateCourte(h.created_at)}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          {tab === "question" && (
            <div>
              <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Research Question</h2>
              <TextEditor key={`q-${twin.updated_at}`} twin={twin} onSave={save} fields={[{ key: "research_question", label: "Main research question", rows: 3 }]} />
              <RelatedQuestions twin={twin} onSave={save} />
            </div>
          )}

          {tab === "problem" && (
            <div>
              <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Problem Statement</h2>
              <TextEditor
                key={`p-${twin.updated_at}`}
                twin={twin}
                onSave={save}
                fields={[
                  { key: "problem", label: "Scientific problem being addressed" },
                  { key: "context", label: "Context and motivation" },
                  { key: "challenges", label: "Existing challenges" },
                ]}
              />
            </div>
          )}

          {sectionsDuTab.length > 0 && (
            <div>
              <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">{TABS.find(([t]) => t === tab)?.[1]}</h2>
              {sectionsDuTab.map((s) => (
                <ItemsSection key={s} projectId={projectId} section={s} items={parSection[s]} onChanged={load} onGenerate={generate} generating={generating} />
              ))}
            </div>
          )}
        </section>

        {/* Suggestions de l'IA */}
        <aside className={`${card} flex flex-col self-start p-5 lg:sticky lg:top-4 lg:max-h-[calc(100vh-7rem)]`}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-800 dark:text-white/90">AI suggestions</h2>
            <Badge tone={suggestions.length ? "orange" : "gray"}>{suggestions.length} pending</Badge>
          </div>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Extracted from the project sources, each with its source sentence. Nothing is added without your approval.</p>
          {suggestions.length === 0 ? (
            <div className="mt-4 text-sm text-gray-500 dark:text-gray-400">
              <p>{twin.counts.sources === 0 ? "Link sources to this project (Sources page) to get suggestions." : "No pending suggestion."}</p>
              {!lectureSeule && (
                <button type="button" disabled={generating || twin.counts.sources === 0} onClick={generate} className={`${btnSecondary} mt-3 h-9 px-4 disabled:opacity-50`}>
                  Generate suggestions
                </button>
              )}
            </div>
          ) : (
            <ul className="custom-scrollbar mt-4 space-y-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1">
              {suggestions.map((s) => (
                <SuggestionCard
                  key={s.id}
                  s={s}
                  onAccept={async (edits) => {
                    try {
                      await twinApi.accept(projectId, s.id, edits);
                      await load();
                      toast("Suggestion added to the Research Twin");
                    } catch (err) {
                      toast((err as Error).message, false);
                    }
                  }}
                  onReject={async () => {
                    try {
                      await twinApi.reject(projectId, s.id);
                      await load();
                    } catch (err) {
                      toast((err as Error).message, false);
                    }
                  }}
                />
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
    </LectureSeuleContext.Provider>
  );
}

function OverviewForm({ twin, onSave, onCancel }: { twin: Twin; onSave: (changes: Partial<Twin>) => Promise<void>; onCancel: () => void }) {
  const [title, setTitle] = useState(twin.title);
  const [description, setDescription] = useState(twin.description);
  const [mainObjective, setMainObjective] = useState(twin.main_objective);
  const [status, setStatus] = useState<ProjectStatus>(twin.status);
  const [progress, setProgress] = useState(twin.progress);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim()) return;
        setBusy(true);
        try {
          await onSave({ title: title.trim(), description, main_objective: mainObjective, status, progress });
        } catch {
          // Le message d'erreur est déjà affiché par onSave.
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="sm:col-span-2">
        <label className={labelCls} htmlFor="ov-title">
          Project title
        </label>
        <input id="ov-title" className={inputPill} value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls} htmlFor="ov-desc">
          Short description
        </label>
        <textarea id="ov-desc" className={field} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls} htmlFor="ov-main">
          Main objective
        </label>
        <input id="ov-main" className={inputPill} value={mainObjective} onChange={(e) => setMainObjective(e.target.value)} />
      </div>
      <div>
        <label className={labelCls} htmlFor="ov-status">
          Research status
        </label>
        <select id="ov-status" className={inputPill} value={status} onChange={(e) => setStatus(e.target.value as ProjectStatus)}>
          {(Object.keys(PROJECT_STATUS) as ProjectStatus[]).map((s) => (
            <option key={s} value={s}>
              {PROJECT_STATUS[s]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="ov-progress">
          Overall progress (%)
        </label>
        <input id="ov-progress" type="number" min={0} max={100} className={inputPill} value={progress} onChange={(e) => setProgress(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} />
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" disabled={busy || !title.trim()} className={`${btnPrimary} h-10 px-5 disabled:opacity-50`}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onCancel} className={`${btnSecondary} h-10 px-5`}>
          Cancel
        </button>
      </div>
    </form>
  );
}
