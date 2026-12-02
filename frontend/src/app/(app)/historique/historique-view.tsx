"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CountUp } from "@/components/animated-amount";
import { Icon, type IconName } from "@/components/icons";
import { useToast } from "@/components/toast";
import { Badge, btnSecondary, btnSmPrimary, btnSmSecondary, card, inputPill, type Tone } from "@/components/ui";
import { api } from "@/lib/api";
import { historiqueApi, type AnswerStatus, type HistoryItem, type HistoryRead, type HistoryType } from "@/lib/historique";
import { videoApi } from "@/lib/video";

// Présentation de chaque type d'entrée : libellé, icône et couleur.
const TYPE_META: Record<HistoryType, { label: string; icon: IconName; color: string }> = {
  question: { label: "Question", icon: "chat", color: "#7A5AF8" },
  source: { label: "Source", icon: "book", color: "#4E6EFF" },
  project: { label: "Project", icon: "layers", color: "#12B76A" },
  team: { label: "Team", icon: "users", color: "#F79009" },
  research: { label: "Research", icon: "network", color: "#0BA5EC" },
};

const STATUS: Record<AnswerStatus, [string, Tone]> = {
  repondu: ["Answered", "green"],
  confiance_faible: ["Low confidence", "orange"],
  hors_sujet: ["Not in sources", "gray"],
};

// Filtres par type, dans l'ordre affiché.
const FILTRES: [HistoryType | "all", string][] = [
  ["all", "All"],
  ["question", "Questions"],
  ["source", "Sources"],
  ["project", "Projects"],
  ["team", "Team"],
  ["research", "Research"],
];

const PAR_PAGE = 60;

// Actions d'une entrée de l'historique : épingler, modifier son titre, la supprimer ou la retirer.
type ActionsEntree = {
  deleteLabel: string; // « Delete » pour une source ou un projet, « Remove » pour une question ou une action
  onPin: () => void;
  onRename: (titre: string) => Promise<void>;
  onDelete: () => void;
};

// « Today », « Yesterday », ou la date complète.
function libelleJour(date: Date): string {
  const aujourdhui = new Date();
  const hier = new Date();
  hier.setDate(hier.getDate() - 1);
  if (date.toDateString() === aujourdhui.toDateString()) return "Today";
  if (date.toDateString() === hier.toDateString()) return "Yesterday";
  return date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

// Onglets à pastille glissante : la pastille suit le filtre choisi, avec le nombre d'entrées.
function Onglets({ valeur, onChange, comptes }: { valeur: HistoryType | "all"; onChange: (f: HistoryType | "all") => void; comptes: Record<string, number> }) {
  const boutons = useRef<Partial<Record<HistoryType | "all", HTMLButtonElement | null>>>({});
  const [zone, setZone] = useState({ left: 0, top: 0, width: 0, height: 0 });
  const signature = FILTRES.map(([id]) => comptes[id] ?? "").join("|");

  useEffect(() => {
    function mesure() {
      const el = boutons.current[valeur];
      if (el) setZone({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight });
    }
    mesure();
    window.addEventListener("resize", mesure);
    return () => window.removeEventListener("resize", mesure);
  }, [valeur, signature]);

  return (
    <div role="tablist" aria-label="Filter history" className="relative flex flex-wrap gap-1 rounded-2xl bg-gray-100 p-1.5 dark:bg-white/5">
      <span
        aria-hidden
        className="absolute rounded-xl bg-white shadow-md transition-all duration-300 ease-out dark:bg-white/15"
        style={{ left: zone.left, top: zone.top, width: zone.width, height: zone.height }}
      />
      {FILTRES.map(([id, libelle]) => {
        const actif = valeur === id;
        return (
          <button
            key={id}
            ref={(el) => {
              boutons.current[id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={actif}
            onClick={() => onChange(id)}
            className={`relative z-10 inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm transition-colors duration-300 ${
              actif ? "font-medium text-primary-700 dark:text-primary-300" : "text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
            }`}
          >
            {libelle}
            <span
              className={`rounded-full px-1.5 text-xs tabular-nums ${
                actif ? "bg-primary-50 text-primary-600 dark:bg-primary-500/20 dark:text-primary-200" : "bg-white text-gray-500 dark:bg-white/10 dark:text-gray-400"
              }`}
            >
              {comptes[id] ?? 0}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// Indicateur du haut de page : un chiffre qui monte.
function Chiffre({ icone, libelle, valeur, couleur, index }: { icone: IconName; libelle: string; valeur: number; couleur: string; index: number }) {
  return (
    <div className={`${card} fade-cell flex items-center gap-3 p-4 transition duration-300 hover:-translate-y-0.5 hover:shadow-md`} style={{ animationDelay: `${index * 60}ms` }}>
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl" style={{ background: `${couleur}1a`, color: couleur }}>
        <Icon name={icone} className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs text-gray-500 dark:text-gray-400">{libelle}</p>
        <p className="text-xl font-semibold tabular-nums text-gray-800 dark:text-white/90">
          <CountUp value={valeur} />
        </p>
      </div>
    </div>
  );
}

// Une entrée de la chronologie : le type, l'heure, le contenu et, pour une source, ses actions.
function Entree({ i, index, actions }: { i: HistoryItem; index: number; actions?: ActionsEntree }) {
  const meta = TYPE_META[i.type];
  const date = new Date(i.when);
  const statut = i.status ? STATUS[i.status] : null;
  const [modifie, setModifie] = useState(false);
  const [brouillon, setBrouillon] = useState(i.title);
  const [occupe, setOccupe] = useState(false);

  function commencerModification() {
    setBrouillon(i.title);
    setModifie(true);
  }

  function annuler() {
    setBrouillon(i.title);
    setModifie(false);
  }

  async function enregistrer() {
    const titre = brouillon.trim();
    if (!actions) return;
    if (!titre || titre === i.title) {
      annuler();
      return;
    }
    setOccupe(true);
    try {
      await actions.onRename(titre);
      setModifie(false);
    } catch {
      // Le message d'erreur est déjà affiché par la page : on reste en mode modification.
    } finally {
      setOccupe(false);
    }
  }

  return (
    <li className="fade-cell relative flex gap-4" style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }}>
      <span className="relative mt-1 flex size-9 shrink-0 items-center justify-center rounded-xl" style={{ background: `${meta.color}1a`, color: meta.color }}>
        <Icon name={meta.icon} className="size-4" />
      </span>
      <div className="min-w-0 flex-1 rounded-2xl border border-gray-100 p-4 transition duration-300 hover:-translate-y-0.5 hover:border-primary-200 hover:shadow-md dark:border-white/5 dark:hover:border-primary-500/40">
        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          <span className="font-medium" style={{ color: meta.color }}>
            {meta.label}
          </span>
          <span aria-hidden>·</span>
          <time dateTime={i.when}>{date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</time>
          {statut && <Badge tone={statut[1]}>{statut[0]}</Badge>}
          {i.pinned && (
            <Badge tone="violet">
              <Icon name="pin" className="size-3" />
              Pinned
            </Badge>
          )}
        </div>

        {modifie ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              autoFocus
              value={brouillon}
              maxLength={300}
              disabled={occupe}
              aria-label="New title"
              onChange={(e) => setBrouillon(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") enregistrer();
                if (e.key === "Escape") annuler();
              }}
              className={`${inputPill} h-10 min-w-0 flex-1 px-4 text-sm transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`}
            />
            <button type="button" disabled={occupe} onClick={enregistrer} className={`${btnSmPrimary} disabled:opacity-50`}>
              Save
            </button>
            <button type="button" disabled={occupe} onClick={annuler} className={btnSmSecondary}>
              Cancel
            </button>
          </div>
        ) : (
          <p className={`mt-2 break-words text-sm text-gray-800 dark:text-white/90 ${i.type === "question" ? "italic" : "font-medium"}`}>
            {i.type === "question" ? `« ${i.title} »` : i.title}
          </p>
        )}

        {i.detail && <p className="mt-1 truncate text-xs text-gray-500 dark:text-gray-400">{i.detail}</p>}

        {(i.link || actions) && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {i.link && (
              <Link href={i.link} className="inline-flex items-center gap-1 px-1 text-xs font-medium text-primary-600 transition hover:underline dark:text-primary-300">
                Open
                <Icon name="arrowLeft" className="size-3 rotate-180" />
              </Link>
            )}
            {actions && !modifie && (
              <>
                <button
                  type="button"
                  onClick={actions.onPin}
                  aria-pressed={i.pinned}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition ${
                    i.pinned
                      ? "bg-primary-50 text-primary-700 hover:bg-primary-100 dark:bg-primary-500/15 dark:text-primary-300"
                      : "border border-gray-200 text-gray-600 hover:border-primary-200 hover:text-primary-600 dark:border-white/10 dark:text-gray-300"
                  }`}
                >
                  <Icon name="pin" className="size-3.5" />
                  {i.pinned ? "Unpin" : "Pin"}
                </button>
                <button
                  type="button"
                  onClick={commencerModification}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gray-200 px-3 text-xs font-medium text-gray-600 transition hover:border-primary-200 hover:text-primary-600 dark:border-white/10 dark:text-gray-300"
                >
                  <Icon name="pencil" className="size-3.5" />
                  Edit
                </button>
                <button
                  type="button"
                  onClick={actions.onDelete}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gray-200 px-3 text-xs font-medium text-gray-600 transition hover:border-error-200 hover:text-error-500 dark:border-white/10 dark:text-gray-300"
                >
                  <Icon name="x" className="size-3.5" />
                  {actions.deleteLabel}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

export function HistoriqueView() {
  const toast = useToast();
  const [data, setData] = useState<HistoryRead | null>(null);
  const [erreur, setErreur] = useState("");
  const [filtre, setFiltre] = useState<HistoryType | "all">("all");
  const [recherche, setRecherche] = useState("");
  const [periode, setPeriode] = useState<"all" | "7" | "30">("all");
  const [affiches, setAffiches] = useState(PAR_PAGE);

  const load = useCallback(() => {
    setErreur("");
    historiqueApi.get().then(setData).catch((err) => setErreur((err as Error).message));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visibles = useMemo(() => {
    if (!data) return [];
    const q = recherche.trim().toLowerCase();
    const depuis = periode === "all" ? 0 : Date.now() - Number(periode) * 86400000;
    return data.items.filter(
      (i) =>
        (filtre === "all" || i.type === filtre) &&
        (!q || `${i.title} ${i.detail}`.toLowerCase().includes(q)) &&
        new Date(i.when).getTime() >= depuis,
    );
  }, [data, filtre, recherche, periode]);

  // Les entrées épinglées sont en tête ; le reste forme la chronologie.
  const epinglees = useMemo(() => visibles.filter((i) => i.pinned), [visibles]);
  const timeline = useMemo(() => visibles.filter((i) => !i.pinned), [visibles]);

  // Chronologie groupée par jour ; une page de PAR_PAGE entrées à la fois.
  const jours = useMemo(() => {
    const groupes: { cle: string; titre: string; items: HistoryItem[] }[] = [];
    for (const i of timeline.slice(0, affiches)) {
      const date = new Date(i.when);
      const cle = date.toDateString();
      let groupe = groupes[groupes.length - 1];
      if (!groupe || groupe.cle !== cle) {
        groupe = { cle, titre: libelleJour(date), items: [] };
        groupes.push(groupe);
      }
      groupe.items.push(i);
    }
    return groupes;
  }, [timeline, affiches]);

  // Épingler ou désépingler : l'effet est immédiat, et annulé si le serveur refuse.
  async function basculerEpingle(i: HistoryItem) {
    const nouveau = !i.pinned;
    const marquer = (valeur: boolean) =>
      setData((d) => (d ? { ...d, items: d.items.map((x) => (x.id === i.id ? { ...x, pinned: valeur } : x)) } : d));
    marquer(nouveau);
    try {
      if (nouveau) await historiqueApi.pin(i.id);
      else await historiqueApi.unpin(i.id);
    } catch (err) {
      marquer(i.pinned);
      toast((err as Error).message, false);
    }
  }

  // Renommage : une source ou un projet change de titre à la source ; une question ou une action
  // reçoit seulement un titre personnel dans l'historique.
  async function renommer(i: HistoryItem, titre: string) {
    try {
      if (i.type === "source") await videoApi.renameSource(i.ref, titre);
      else if (i.type === "project") await api.updateProject(i.ref, { title: titre });
      else await historiqueApi.rename(i.id, titre);
      setData((d) => (d ? { ...d, items: d.items.map((x) => (x.id === i.id ? { ...x, title: titre } : x)) } : d));
      toast("Renamed");
    } catch (err) {
      toast((err as Error).message, false);
      throw err;
    }
  }

  // Suppression : une source ou un projet est supprimé, avec ce qui lui est rattaché ; une question
  // ou une action est seulement retirée de l'historique, l'objet d'origine reste en place.
  async function supprimer(i: HistoryItem) {
    try {
      if (i.type === "source") {
        if (!window.confirm(`Delete "${i.title}" and its content?`)) return;
        await videoApi.deleteSource(i.ref);
        toast("Source deleted");
      } else if (i.type === "project") {
        if (!window.confirm(`Delete the project "${i.title}" and everything attached to it? This cannot be undone.`)) return;
        await api.deleteProject(i.ref);
        toast("Project deleted");
      } else {
        if (!window.confirm("Remove this entry from your history? The original stays where it is.")) return;
        await historiqueApi.hide(i.id);
        toast("Removed from your history");
      }
      load(); // on relit l'historique : les compteurs et la chronologie suivent
    } catch (err) {
      toast((err as Error).message, false);
    }
  }

  const actionsPour = (i: HistoryItem): ActionsEntree => ({
    deleteLabel: i.type === "source" || i.type === "project" ? "Delete" : "Remove",
    onPin: () => basculerEpingle(i),
    onRename: (titre) => renommer(i, titre),
    onDelete: () => supprimer(i),
  });

  const comptes: Record<string, number> = data ? { ...data.counts } : {};
  const repondues = data?.items.filter((i) => i.type === "question" && i.status === "repondu").length ?? 0;

  return (
    <div className="mx-auto max-w-[1000px] px-5 py-8 sm:px-8">
      <header className="fade-cell flex items-start gap-4">
        <span className="float-a inline-flex size-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-500 to-violet-500 text-white shadow-lg shadow-primary-500/30">
          <Icon name="clock" className="size-6" />
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-primary-600 dark:text-primary-300">History</h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Your questions to the assistant, the sources and projects you added, and the changes you made, newest first.
          </p>
        </div>
      </header>

      {erreur && (
        <div className={`${card} fade-cell mt-6 p-5 text-sm`}>
          <p className="text-error-500">{erreur}</p>
          <button type="button" onClick={load} className={`${btnSecondary} mt-3`}>
            Try again
          </button>
        </div>
      )}

      {data && data.total > 0 && (
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Chiffre index={0} icone="chat" libelle="Questions asked" valeur={data.counts.question} couleur="#7A5AF8" />
          <Chiffre index={1} icone="check" libelle="Answered" valeur={repondues} couleur="#12B76A" />
          <Chiffre index={2} icone="book" libelle="Sources" valeur={data.counts.source} couleur="#4E6EFF" />
          <Chiffre index={3} icone="layers" libelle="Projects" valeur={data.counts.project} couleur="#F79009" />
        </div>
      )}

      <section className={`${card} fade-cell mt-6 p-5 sm:p-6`} style={{ animationDelay: "120ms" }}>
        <Onglets
          valeur={filtre}
          onChange={(f) => {
            setFiltre(f);
            setAffiches(PAR_PAGE);
          }}
          comptes={comptes}
        />

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-sm">
            <span aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400">
              <Icon name="search" className="size-4" />
            </span>
            <input
              type="search"
              value={recherche}
              onChange={(e) => {
                setRecherche(e.target.value);
                setAffiches(PAR_PAGE);
              }}
              placeholder="Search your history"
              aria-label="Search your history"
              className={`${inputPill} pl-11 transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`}
            />
          </div>
          <select
            aria-label="Period"
            value={periode}
            onChange={(e) => {
              setPeriode(e.target.value as "all" | "7" | "30");
              setAffiches(PAR_PAGE);
            }}
            className={`${inputPill} w-auto min-w-44 transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`}
          >
            <option value="all">All time</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
          </select>
        </div>

        <div className="mt-6">
          {data === null && !erreur ? (
            <div className="space-y-2.5">
              {[0, 1, 2].map((n) => (
                <div key={n} className="relative h-[84px] overflow-hidden rounded-2xl bg-gray-100 dark:bg-white/10">
                  <span className="sheen-bar" style={{ animationDelay: `${n * 0.15}s` }} />
                </div>
              ))}
            </div>
          ) : data && data.total === 0 ? (
            <div className="fade-cell flex flex-col items-center rounded-2xl border border-dashed border-primary-200 bg-primary-50/40 px-6 py-12 text-center dark:border-primary-500/30 dark:bg-white/[0.02]">
              <span className="float-b inline-flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-500 to-violet-500 text-white shadow-lg shadow-primary-500/30">
                <Icon name="clock" className="size-6" />
              </span>
              <p className="mt-4 text-base font-semibold text-gray-800 dark:text-white/90">Nothing here yet</p>
              <p className="mt-1 max-w-sm text-sm text-gray-500 dark:text-gray-400">
                Ask a question in the Research assistant or import a source: your activity will appear here.
              </p>
            </div>
          ) : epinglees.length === 0 && jours.length === 0 ? (
            <div className="fade-cell flex flex-col items-center rounded-2xl border border-dashed border-gray-200 p-8 text-center dark:border-white/10">
              <span className="inline-flex size-11 items-center justify-center rounded-xl bg-gray-100 text-gray-400 dark:bg-white/10">
                <Icon name="search" className="size-5" />
              </span>
              <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">No entry matches these filters.</p>
              <button
                type="button"
                onClick={() => {
                  setFiltre("all");
                  setRecherche("");
                  setPeriode("all");
                }}
                className={`${btnSecondary} mt-4 h-9 px-4`}
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="space-y-8">
              {epinglees.length > 0 && (
                <div>
                  <h3 className="mb-4 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary-600 dark:text-primary-300">
                    <Icon name="pin" className="size-3.5" />
                    Pinned
                    <span className="rounded-full bg-primary-50 px-2 py-0.5 normal-case tracking-normal tabular-nums text-primary-600 dark:bg-primary-500/15 dark:text-primary-300">
                      {epinglees.length}
                    </span>
                  </h3>
                  <ol className="space-y-4">
                    {epinglees.map((i, n) => (
                      <Entree key={i.id} i={i} index={n} actions={actionsPour(i)} />
                    ))}
                  </ol>
                </div>
              )}
              {jours.map((groupe) => (
                <div key={groupe.cle} className="relative">
                  <h3 className="mb-4 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-gray-400">
                    {groupe.titre}
                    <span className="rounded-full bg-gray-100 px-2 py-0.5 normal-case tracking-normal tabular-nums text-gray-500 dark:bg-white/10 dark:text-gray-400">
                      {groupe.items.length}
                    </span>
                  </h3>
                  <span aria-hidden className="absolute bottom-2 left-[17px] top-10 w-px bg-gray-200 dark:bg-white/10" />
                  <ol className="space-y-4">
                    {groupe.items.map((i, n) => (
                      <Entree key={i.id} i={i} index={n} actions={actionsPour(i)} />
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          )}
        </div>

        {timeline.length > affiches && (
          <div className="mt-6 flex justify-center">
            <button type="button" onClick={() => setAffiches((n) => n + PAR_PAGE)} className={`${btnSecondary} h-10 px-5`}>
              Show {Math.min(PAR_PAGE, timeline.length - affiches)} more
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
