"use client";

// Generic question/answer panel, reused by the Research assistant and the source pages. Questions appear as
// chat bubbles, answers write themselves, citations and passages are interactive, and the newest turn stays in view.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Icon } from "./icons";
import { Badge, btnPrimary, card, inputPill, type Tone } from "./ui";
import type { AnswerCitation, AnswerResponse } from "@/lib/video";

const STATUS_LABEL: Record<AnswerResponse["status"], [string, Tone]> = {
  repondu: ["Answer found", "green"],
  confiance_faible: ["Low confidence: check the passages", "orange"],
  hors_sujet: ["Not in the sources", "gray"],
};

type Turn = { question: string; answer?: AnswerResponse; error?: string; busy: boolean };

// Writes the answer progressively; with reduced motion it appears at once.
function Ecrit({ texte }: { texte: string }) {
  const longueur = texte.length;
  const [affiche, setAffiche] = useState(() =>
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? longueur : 0,
  );
  useEffect(() => {
    if (affiche >= longueur) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setAffiche(longueur);
      return;
    }
    const pas = Math.max(2, Math.ceil(longueur / 90));
    const id = window.setTimeout(() => setAffiche((n) => Math.min(longueur, n + pas)), 16);
    return () => window.clearTimeout(id);
  }, [affiche, longueur]);
  return (
    <>
      {texte.slice(0, affiche)}
      {affiche < longueur && <span aria-hidden className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse bg-primary-500" />}
    </>
  );
}

// Three bouncing dots and a line of status text, shown while the answer is being prepared.
function EnCours({ texte }: { texte: string }) {
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-3 text-sm text-gray-500 dark:text-gray-400">
        <span className="typing-dots text-primary-500">
          <i />
          <i />
          <i />
        </span>
        {texte}
      </p>
      <div className="space-y-2">
        <div className="h-3 w-4/5 animate-pulse rounded-full bg-gray-100 dark:bg-white/10" />
        <div className="h-3 w-3/5 animate-pulse rounded-full bg-gray-100 dark:bg-white/10" />
      </div>
    </div>
  );
}

// Copies the answer, and confirms it for a moment.
function Copier({ texte }: { texte: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(texte);
          setOk(true);
          window.setTimeout(() => setOk(false), 1600);
        } catch {
          // Clipboard refused: nothing to confirm.
        }
      }}
      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 text-xs font-medium text-gray-600 transition hover:-translate-y-0.5 hover:border-primary-300 hover:text-primary-600 dark:border-white/10 dark:bg-white/5 dark:text-gray-300"
    >
      <Icon name={ok ? "check" : "notes"} className="size-3.5" />
      {ok ? "Copied" : "Copy answer"}
    </button>
  );
}

export function AssistantPanel({
  emptyIcon = "chat",
  emptyTitle,
  emptyText,
  placeholder = "Ask a question…",
  disabled = false,
  disabledHint,
  busyText = "Searching the sources and checking the answer… (can take up to 20 s)",
  documentId = "",
  onAsk,
  onJump,
  linkLabel = "open the paper",
  suggestedQuestions = [],
  suggestionsLabel = "Suggested questions",
  answerActions,
}: {
  emptyIcon?: Parameters<typeof Icon>[0]["name"];
  emptyTitle: string;
  emptyText: string;
  placeholder?: string;
  disabled?: boolean;
  disabledHint?: string;
  busyText?: string;
  // Source the current question/answer belongs to: needed so "Jump to it" on a passage (which
  // has no document_id of its own) can still navigate back to the right source.
  documentId?: string;
  onAsk: (question: string) => Promise<AnswerResponse>;
  // Libellé du lien d'une citation sans horodatage (« open the paper » pour un article, « open the page » pour une page web).
  linkLabel?: string;
  onJump?: (citation: AnswerCitation) => void;
  // Questions proposées (tirées du Research Twin, par exemple) : un clic les place dans le champ.
  suggestedQuestions?: string[];
  suggestionsLabel?: string;
  // Actions affichées sous chaque réponse (bouton « Add to Research Twin », par exemple).
  answerActions?: (question: string, answer: AnswerResponse) => ReactNode;
}) {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const fin = useRef<HTMLDivElement>(null);

  // A new turn scrolls into view, so the answer is never left below the fold.
  useEffect(() => {
    if (turns.length > 0) fin.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [turns.length]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q || disabled) return;
    setQuestion("");
    setTurns((t) => [...t, { question: q, busy: true }]);
    try {
      const answer = await onAsk(q);
      setTurns((t) => t.map((turn, i) => (i === t.length - 1 ? { ...turn, answer, busy: false } : turn)));
    } catch (err) {
      setTurns((t) => t.map((turn, i) => (i === t.length - 1 ? { ...turn, error: (err as Error).message, busy: false } : turn)));
    }
  }

  return (
    <div className={`${card} flex flex-col p-6`}>
      {turns.length === 0 ? (
        <div className="fade-cell flex flex-col items-center px-2 py-12 text-center">
          <div className="relative">
            <span aria-hidden className="absolute inset-0 -m-6 rounded-full bg-primary-200/50 blur-2xl dark:bg-primary-500/20" />
            <span className="float-a relative inline-flex size-16 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-500 to-violet-500 text-white shadow-lg shadow-primary-500/30">
              <Icon name={emptyIcon} className="size-7" />
            </span>
          </div>
          <p className="mt-6 text-lg font-semibold text-gray-800 dark:text-white/90">{emptyTitle}</p>
          <p className="mt-2 max-w-md text-sm text-gray-500 dark:text-gray-400">{emptyText}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-8">
          {turns.map((turn, i) => (
            <AnswerTurn
              key={i}
              turn={turn}
              busyText={busyText}
              documentId={documentId}
              onJump={onJump}
              linkLabel={linkLabel}
              answerActions={answerActions}
            />
          ))}
          <div ref={fin} />
        </div>
      )}

      {suggestedQuestions.length > 0 && !disabled && (
        <div className={`fade-cell ${turns.length > 0 ? "mt-6" : ""}`}>
          <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-gray-500 dark:text-gray-400">
            <Icon name="target" className="size-3.5 text-primary-500" />
            {suggestionsLabel}
          </p>
          <div className="flex flex-wrap gap-2">
            {suggestedQuestions.map((q, i) => (
              <button
                key={q}
                type="button"
                title={q}
                onClick={() => {
                  setQuestion(q.slice(0, 1000));
                  input.current?.focus();
                }}
                className="fade-cell max-w-full truncate rounded-full border border-primary-200 bg-primary-50/60 px-3 py-1.5 text-xs text-primary-700 transition duration-200 hover:-translate-y-0.5 hover:bg-primary-50 hover:shadow-theme-sm dark:border-primary-500/30 dark:bg-primary-500/10 dark:text-primary-300"
                style={{ animationDelay: `${i * 50}ms` }}
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      )}

      <form
        onSubmit={submit}
        className={`group flex items-center gap-2 rounded-full transition-shadow duration-300 focus-within:shadow-lg focus-within:shadow-primary-500/10 ${
          turns.length > 0 || suggestedQuestions.length > 0 ? "mt-5" : ""
        }`}
      >
        <input
          ref={input}
          className={`${inputPill} h-12 transition-colors duration-300`}
          value={question}
          maxLength={1000}
          disabled={disabled}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={disabled ? disabledHint ?? placeholder : placeholder}
          aria-label="Question"
        />
        <button
          type="submit"
          disabled={disabled || !question.trim()}
          aria-label="Send question"
          className={`${btnPrimary} btn-shine h-12 w-12 shrink-0 justify-center px-0 disabled:opacity-50`}
        >
          <Icon name="arrowLeft" className="size-4 rotate-180 transition-transform duration-300 group-focus-within:translate-x-0.5" />
        </button>
      </form>
    </div>
  );
}

function AnswerTurn({
  turn,
  busyText,
  documentId,
  onJump,
  linkLabel,
  answerActions,
}: {
  turn: Turn;
  busyText: string;
  documentId: string;
  onJump?: (citation: AnswerCitation) => void;
  linkLabel: string;
  answerActions?: (question: string, answer: AnswerResponse) => ReactNode;
}) {
  return (
    <div className="fade-cell">
      <div className="flex items-start justify-end gap-2">
        <p className="max-w-[85%] rounded-2xl rounded-tr-md bg-gradient-to-br from-primary-500 to-violet-500 px-4 py-2.5 text-sm text-white shadow-md shadow-primary-500/20">
          {turn.question}
        </p>
      </div>

      <div className="mt-4 flex items-start gap-3">
        <span className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-gray-100 text-primary-500 dark:bg-white/10">
          <Icon name="shield" className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          {turn.busy && <EnCours texte={busyText} />}
          {turn.error && (
            <p className="fade-cell flex items-start gap-2 rounded-xl bg-error-50 px-4 py-3 text-sm text-error-600 dark:bg-error-500/10 dark:text-[#FDA29B]">
              <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
              {turn.error}
            </p>
          )}
          {turn.answer && (
            <>
              <AnswerBody answer={turn.answer} documentId={documentId} onJump={onJump} linkLabel={linkLabel} />
              {answerActions && <div className="fade-cell mt-4">{answerActions(turn.question, turn.answer)}</div>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function AnswerBody({
  answer,
  documentId,
  onJump,
  linkLabel,
}: {
  answer: AnswerResponse;
  documentId: string;
  onJump?: (citation: AnswerCitation) => void;
  linkLabel: string;
}) {
  const [label, tone] = STATUS_LABEL[answer.status];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={tone}>{label}</Badge>
        {answer.verifie && (
          <span
            className="inline-flex items-center gap-1.5 text-xs font-medium text-success-600 dark:text-[#6CE9A6]"
            title="The answer is grounded in a retrieved passage — this does not confirm the passage is the correct one."
          >
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-success-500 opacity-60" />
              <span className="relative inline-flex size-2 rounded-full bg-success-600" />
            </span>
            Grounded in a source
          </span>
        )}
      </div>

      <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-gray-800 dark:text-white/90">
        <Ecrit texte={answer.reponse} />
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Copier texte={answer.reponse} />
        {Object.entries(answer.timings).map(([k, v]) => (
          <span key={k} className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-500 dark:bg-white/10 dark:text-gray-400">
            {k} {v.toFixed(1)} s
          </span>
        ))}
      </div>

      {answer.citations.length > 0 && (
        <div className="mt-4 space-y-2.5">
          {answer.citations.map((c, i) => (
            <CitationCard key={i} citation={c} index={i} onJump={onJump} linkLabel={linkLabel} />
          ))}
        </div>
      )}

      {answer.passages.length > 0 && (
        <details className="group mt-4" open={answer.status !== "repondu"}>
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-gray-700 [&::-webkit-details-marker]:hidden dark:text-gray-300">
            Passages used ({answer.passages.length})
            <Icon name="chevronDown" className="size-4 transition-transform duration-300 group-open:rotate-180" />
          </summary>
          <ol className="mt-3 space-y-3">
            {answer.passages.map((p, i) => (
              <li key={p.chunk_id} className="fade-cell rounded-xl bg-gray-50 p-3 text-sm dark:bg-white/5" style={{ animationDelay: `${i * 60}ms` }}>
                <div className="mb-1 flex items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
                  <span className="font-medium">{p.timestamp}</span>
                  <div className="flex items-center gap-2">
                    <span title="Reranker relevance score" className="tabular-nums">
                      score {p.rerank.toFixed(3)}
                    </span>
                    {onJump && (
                      <button
                        type="button"
                        onClick={() => onJump({ chunk_id: p.chunk_id, document_id: documentId, source: "", text: p.text, timestamp: p.timestamp, url: null })}
                        className="font-medium text-primary-600 transition hover:underline dark:text-primary-300"
                      >
                        Jump to it
                      </button>
                    )}
                  </div>
                </div>
                <p className="line-clamp-4 text-gray-700 dark:text-gray-300">{p.text}</p>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}

function CitationCard({
  citation,
  index,
  onJump,
  linkLabel,
}: {
  citation: AnswerCitation;
  index: number;
  onJump?: (citation: AnswerCitation) => void;
  linkLabel: string;
}) {
  const clickable = Boolean(onJump && citation.timestamp) || Boolean(citation.url);
  // A video citation is violet, a web or paper citation is blue.
  const bord = citation.timestamp ? "border-violet-500" : "border-sky-500";
  const body = (
    <blockquote className={`border-l-4 ${bord} rounded-r-xl bg-white pl-4 pr-3 py-2.5 shadow-theme-xs transition duration-300 group-hover:translate-x-1 group-hover:shadow-theme-sm dark:bg-white/[0.03]`}>
      <p className="text-sm leading-relaxed text-gray-800 dark:text-white/90">« {citation.text} »</p>
      <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-primary-600 dark:text-primary-300">
        {citation.timestamp ? (
          <>
            <Icon name="clock" className="size-3.5" />
            {citation.timestamp}
          </>
        ) : (
          <>
            <Icon name="web" className="size-3.5" />
            {citation.source}
          </>
        )}
        {clickable && (
          <span className="flex items-center gap-1 text-gray-400">
            · {citation.timestamp ? "jump to it" : linkLabel}
            <Icon name="arrowLeft" className="size-3 rotate-180 transition-transform duration-300 group-hover:translate-x-0.5" />
          </span>
        )}
      </p>
    </blockquote>
  );

  const classes = `group fade-cell block w-full text-left`;
  const style = { animationDelay: `${index * 80}ms` };
  if (onJump && (citation.timestamp || citation.url)) {
    return (
      <button type="button" onClick={() => onJump(citation)} className={classes} style={style}>
        {body}
      </button>
    );
  }
  if (citation.url) {
    return (
      <a href={citation.url} target="_blank" rel="noreferrer" className={classes} style={style}>
        {body}
      </a>
    );
  }
  return (
    <div className={classes} style={style}>
      {body}
    </div>
  );
}
