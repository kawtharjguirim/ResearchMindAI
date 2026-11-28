"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AddToTwin } from "@/components/add-to-twin";
import { AssistantPanel } from "@/components/assistant-panel";
import { btnSecondary, card, inputPill, SourceIcon } from "@/components/ui";
import { api, type Project } from "@/lib/api";
import { twinApi, type Twin } from "@/lib/twin";
import { videoApi, type AnswerCitation, type Source } from "@/lib/video";

// "hh:mm:ss" (or "hh:mm:ss - hh:mm:ss") -> seconds.
function timeToSeconds(ts: string): number {
  const [h, m, s] = ts.split(" - ")[0].split(":").map(Number);
  return h * 3600 + m * 60 + s;
}

const MAX_QUESTIONS = 8;

// Question posée pour une hypothèse du Twin ; la réponse est proposée comme preuve de cette hypothèse.
const questionHypothese = (titre: string) => `What evidence supports this hypothesis: ${titre}`;

export function AssistantView() {
  const router = useRouter();
  const params = useSearchParams();
  const [projects, setProjects] = useState<Project[]>([]);
  const [sources, setSources] = useState<Source[] | null>(null);
  const [error, setError] = useState("");
  const [projectId, setProjectId] = useState(params.get("project") ?? "");
  const [sourceId, setSourceId] = useState("");
  const [twin, setTwin] = useState<Twin | null>(null);

  useEffect(() => {
    videoApi
      .listSources()
      .then((all) => setSources(all.filter((s) => s.status === "ready")))
      .catch((err) => setError((err as Error).message));
    // Le filtre par projet est facultatif : sans la liste des projets, toutes les sources restent proposées.
    api.listProjects().then(setProjects).catch(() => setProjects([]));
  }, []);

  const visibles = useMemo(() => sources?.filter((s) => !projectId || s.project_id === projectId) ?? null, [sources, projectId]);

  // Si la source choisie n'est plus dans la liste (changement de projet), on prend la première.
  useEffect(() => {
    if (visibles && !visibles.some((s) => s.id === sourceId)) setSourceId(visibles[0]?.id ?? "");
  }, [visibles, sourceId]);

  const selected = visibles?.find((s) => s.id === sourceId) ?? null;
  // Research Twin relié aux réponses : celui du projet filtré, sinon celui du projet de la source.
  const twinProjectId = projectId || selected?.project_id || "";

  useEffect(() => {
    setTwin(null);
    if (!twinProjectId) return;
    let actif = true;
    twinApi
      .get(twinProjectId)
      .then((t) => actif && setTwin(t))
      .catch(() => {
        // Sans Twin, l'assistant fonctionne normalement, sans questions proposées.
      });
    return () => {
      actif = false;
    };
  }, [twinProjectId]);

  // Questions tirées du Twin : question de recherche, questions liées, puis une par hypothèse.
  const { questions, hypotheseDe } = useMemo(() => {
    const hypotheseDe = new Map<string, string>();
    if (!twin) return { questions: [] as string[], hypotheseDe };
    const liste = [twin.research_question, ...twin.related_questions].map((q) => q.trim()).filter(Boolean);
    for (const h of twin.items.filter((i) => i.section === "hypothesis")) {
      const q = questionHypothese(h.title);
      hypotheseDe.set(q, h.id);
      liste.push(q);
    }
    return { questions: [...new Set(liste)].slice(0, MAX_QUESTIONS), hypotheseDe };
  }, [twin]);

  function chooseProject(id: string) {
    setProjectId(id);
    router.replace(id ? `/assistant?project=${id}` : "/assistant");
  }

  function jump(citation: AnswerCitation) {
    if (citation.timestamp) {
      router.push(`/sources/${citation.document_id}#t=${timeToSeconds(citation.timestamp)}`);
    } else if (citation.url?.startsWith("/")) {
      router.push(citation.url);
    } else if (citation.url) {
      window.open(citation.url, "_blank", "noopener,noreferrer");
    }
  }

  return (
    <div className="mx-auto max-w-[900px] px-5 py-8 sm:px-8">
      <h1 className="text-2xl font-semibold text-gray-800 dark:text-white/90">Research assistant</h1>
      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
        Ask a question about one of your sources. Answers quote the exact passage, with a citation you can jump to, and can be saved in the project&apos;s Research Twin.
      </p>

      <div className={`${card} mt-6 p-4`}>
        {error ? (
          <div className="text-sm">
            <p className="text-error-500">{error}</p>
            <button type="button" onClick={() => location.reload()} className={`${btnSecondary} mt-3`}>
              Try again
            </button>
          </div>
        ) : (
          <div className={`grid gap-4 ${projects.length > 0 ? "sm:grid-cols-2" : ""}`}>
            {projects.length > 0 && (
              <div>
                <label htmlFor="assistant-project" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Project
                </label>
                <select id="assistant-project" className={`${inputPill} appearance-none`} value={projectId} onChange={(e) => chooseProject(e.target.value)}>
                  <option value="">All projects</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label htmlFor="assistant-source" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
                Source
              </label>
              {visibles === null ? (
                <div className="h-12 animate-pulse rounded-full bg-gray-100 dark:bg-white/10" />
              ) : visibles.length === 0 ? (
                <p className="flex h-12 items-center text-sm text-gray-500 dark:text-gray-400">
                  {projectId ? "No ready source in this project yet. Link one from the Sources page." : "No ready source yet. Import one from the Sources page first."}
                </p>
              ) : (
                <div className="relative">
                  <select id="assistant-source" className={`${inputPill} appearance-none pl-11`} value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
                    {visibles.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                  {selected && (
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">
                      <SourceIcon type={selected.source_type} small />
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {twin ? (
          <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
            Linked to the Research Twin of{" "}
            <Link href={`/research-twin?project=${twin.project_id}`} className="font-medium text-primary-600 hover:underline dark:text-primary-300">
              {twin.title}
            </Link>
            : suggested questions come from it, and you can add answers to it.
          </p>
        ) : (
          selected &&
          !twinProjectId && (
            <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">This source is not linked to a project. Link it from the Sources page to save answers in a Research Twin.</p>
          )
        )}
      </div>

      <div className="mt-6">
        <AssistantPanel
          key={sourceId}
          emptyIcon="chat"
          emptyTitle="Ask a question about your sources"
          emptyText="Select a source above, then ask a question. The answer cites the exact passage and tells you whether it was verified."
          disabled={!sourceId}
          disabledHint="Select a source first"
          documentId={sourceId}
          onAsk={(question) => videoApi.answer(sourceId, question)}
          onJump={jump}
          suggestedQuestions={questions}
          suggestionsLabel="From your Research Twin"
          answerActions={
            twinProjectId
              ? (question, answer) => <AddToTwin projectId={twinProjectId} question={question} answer={answer} defaultItemId={hypotheseDe.get(question)} />
              : undefined
          }
        />
      </div>
    </div>
  );
}
