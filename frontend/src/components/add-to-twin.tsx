"use client";

// « Add to Research Twin » sous une réponse de l'assistant. La citation de la réponse devient soit
// un nouvel élément du Twin, soit une preuve jointe à un élément existant (une hypothèse, par
// exemple). Le backend vérifie que la citation se trouve bien dans la source avant de l'enregistrer.
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Icon } from "./icons";
import { btnSmPrimary, btnSmSecondary, inputPill } from "./ui";
import type { AnswerResponse } from "@/lib/video";
import { SECTION_LABELS, twinApi, type Section, type TwinItem } from "@/lib/twin";

const SECTIONS = Object.keys(SECTION_LABELS) as Section[];
const textarea =
  "w-full rounded-2xl border border-gray-300 bg-transparent px-4 py-3 text-sm text-gray-800 placeholder:text-gray-400 focus:border-primary-300 focus:outline-0 dark:border-gray-700 dark:text-white/90";
const labelCls = "mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300";

export function AddToTwin({
  projectId,
  question,
  answer,
  defaultItemId,
}: {
  projectId: string;
  question: string;
  answer: AnswerResponse;
  // Élément proposé d'office comme cible (question posée depuis une hypothèse du Twin).
  defaultItemId?: string;
}) {
  const citation = answer.citations[0];
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<TwinItem[] | null>(null);
  const [mode, setMode] = useState<"new" | "attach">(defaultItemId ? "attach" : "new");
  const [section, setSection] = useState<Section>("result");
  const [title, setTitle] = useState(question.slice(0, 300));
  const [description, setDescription] = useState(answer.reponse.slice(0, 5000));
  const [itemId, setItemId] = useState(defaultItemId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [added, setAdded] = useState<{ item: TwinItem; attached: boolean } | null>(null);

  // Sans citation, il n'y a rien de vérifiable à garder dans le Twin.
  if (!citation || answer.status === "hors_sujet") return null;

  async function openForm() {
    setOpen(true);
    setError("");
    if (items !== null) return;
    try {
      const twin = await twinApi.get(projectId);
      setItems(twin.items);
      if (!itemId && twin.items.length > 0) setItemId(twin.items[0].id);
    } catch (err) {
      setItems([]);
      setError((err as Error).message);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (mode === "new" && !title.trim()) {
      setError("A title is required.");
      return;
    }
    if (mode === "attach" && !itemId) {
      setError("Choose an item.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const base = { source_id: citation.document_id, excerpt: citation.text, location: citation.timestamp ?? "" };
      const item = await twinApi.addFromAnswer(
        projectId,
        mode === "attach" ? { ...base, item_id: itemId } : { ...base, section, title: title.trim(), description },
      );
      setAdded({ item, attached: mode === "attach" });
      setOpen(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (added) {
    return (
      <p className="mt-3 inline-flex flex-wrap items-center gap-1.5 text-xs text-success-600 dark:text-[#6CE9A6]">
        <Icon name="check" className="size-3.5" />
        {added.attached ? `Quote attached to « ${added.item.title} »` : `${SECTION_LABELS[added.item.section]} added to the Research Twin`}
        <Link href={`/research-twin?project=${projectId}`} className="font-medium text-primary-600 hover:underline dark:text-primary-300">
          Open the Research Twin
        </Link>
      </p>
    );
  }

  if (!open) {
    return (
      <button type="button" onClick={openForm} className={`${btnSmSecondary} mt-3`}>
        <Icon name="layers" className="size-3.5" />
        Add to Research Twin
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3 rounded-2xl border border-primary-200 bg-primary-50/40 p-4 dark:border-primary-500/30 dark:bg-white/5">
      <div className="flex flex-wrap gap-4 text-sm text-gray-700 dark:text-gray-300" role="radiogroup" aria-label="How to add the answer">
        <label className="inline-flex items-center gap-1.5">
          <input type="radio" name="mode" checked={mode === "new"} onChange={() => setMode("new")} />
          New item
        </label>
        <label className={`inline-flex items-center gap-1.5 ${items?.length === 0 ? "opacity-50" : ""}`}>
          <input type="radio" name="mode" checked={mode === "attach"} disabled={items?.length === 0} onChange={() => setMode("attach")} />
          Attach as evidence to an item
        </label>
      </div>

      {mode === "new" ? (
        <>
          <div>
            <label className={labelCls} htmlFor="att-section">
              Section
            </label>
            <select id="att-section" className={inputPill} value={section} onChange={(e) => setSection(e.target.value as Section)}>
              {SECTIONS.map((s) => (
                <option key={s} value={s}>
                  {SECTION_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls} htmlFor="att-title">
              Title
            </label>
            <input id="att-title" className={inputPill} value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label className={labelCls} htmlFor="att-desc">
              Description
            </label>
            <textarea id="att-desc" className={textarea} rows={3} value={description} maxLength={5000} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </>
      ) : (
        <div>
          <label className={labelCls} htmlFor="att-item">
            Item
          </label>
          {items === null ? (
            <div className="h-12 animate-pulse rounded-full bg-gray-100 dark:bg-white/10" />
          ) : (
            <select id="att-item" className={inputPill} value={itemId} onChange={(e) => setItemId(e.target.value)}>
              {SECTIONS.filter((s) => items.some((i) => i.section === s)).map((s) => (
                <optgroup key={s} label={SECTION_LABELS[s]}>
                  {items
                    .filter((i) => i.section === s)
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.title}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          )}
        </div>
      )}

      <div className="text-xs">
        <p className="font-medium text-gray-700 dark:text-gray-300">Quote kept as the source</p>
        <blockquote className="mt-1 border-l-2 border-primary-200 pl-3 text-gray-600 dark:border-primary-500/40 dark:text-gray-300">
          « {citation.text} »
        </blockquote>
        <p className="mt-1 text-gray-500 dark:text-gray-400">
          {citation.source}
          {citation.timestamp ? ` · ${citation.timestamp}` : ""}
        </p>
        {answer.status === "confiance_faible" && <p className="mt-1 text-[#B54708] dark:text-[#FEC84B]">Low confidence: check that the quote answers the question before adding it.</p>}
      </div>

      {error && <p className="text-sm text-error-500">{error}</p>}
      <div className="flex gap-1.5">
        <button type="submit" disabled={busy || (mode === "attach" && items === null)} className={`${btnSmPrimary} disabled:opacity-50`}>
          <Icon name="check" className="size-3.5" />
          {busy ? "Saving…" : mode === "attach" ? "Attach" : "Add"}
        </button>
        <button type="button" disabled={busy} onClick={() => setOpen(false)} className={btnSmSecondary}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// Actions à passer à <AssistantPanel answerActions={…}> : rien si la source n'est liée à aucun projet.
export function twinActions(projectId: string | null | undefined) {
  if (!projectId) return undefined;
  return function TwinAction(question: string, answer: AnswerResponse) {
    return <AddToTwin projectId={projectId} question={question} answer={answer} />;
  };
}
