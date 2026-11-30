"use client";

// Bibliothèque : articles arXiv du corpus. Cartes colorées par domaine, statistiques animées,
// recherche et filtres. Chaque carte mène à la fiche de l'article.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon, type IconName } from "@/components/icons";
import { CompteurAnime, entree, useEntree } from "@/components/motion";
import { Badge, btnSecondary, card, inputPill, type Tone } from "@/components/ui";
import { domainLabel, domainTone, DOMAINS, licenseLabel, papersApi, type MyPapersSummary, type PaperSummary } from "@/lib/papers";

type Sort = "title" | "newest" | "oldest";

// Lowercase without accents, so "modele" finds "modèle".
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Couleurs par domaine : bande du haut des cartes, et pastille des filtres.
const BANDE: Record<Tone, string> = {
  violet: "from-violet-400 via-purple-500 to-fuchsia-500",
  blue: "from-sky-400 via-blue-500 to-indigo-600",
  orange: "from-amber-300 via-orange-400 to-rose-400",
  green: "from-emerald-300 via-teal-400 to-cyan-500",
  red: "from-rose-300 via-red-400 to-orange-500",
  gray: "from-slate-300 via-slate-400 to-slate-500",
};
const PASTILLE: Record<Tone, string> = {
  violet: "bg-violet-500",
  blue: "bg-blue-500",
  orange: "bg-orange-400",
  green: "bg-emerald-500",
  red: "bg-rose-500",
  gray: "bg-slate-400",
};

function Statistique({ icone, valeur, libelle, index }: { icone: IconName; valeur: number | string | null; libelle: string; index: number }) {
  const entre = useEntree();
  const e = entree(entre, index);
  return (
    <div
      className={`${card} group relative overflow-hidden p-5 transition-all duration-500 ease-out hover:-translate-y-0.5 hover:shadow-lg motion-reduce:transition-none ${e.className}`}
      style={e.style}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute -right-8 -top-8 size-28 rounded-full bg-gradient-to-br from-primary-200 to-transparent opacity-50 blur-2xl transition duration-500 group-hover:opacity-100 dark:from-primary-500/30"
      />
      <div className="relative flex items-center gap-4">
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary-500 to-violet-500 text-white shadow-md shadow-primary-500/25">
          <Icon name={icone} className="size-5" />
        </span>
        <div>
          <p className="text-2xl font-semibold text-gray-800 dark:text-white/90">
            {typeof valeur === "number" ? <CompteurAnime valeur={valeur} /> : (valeur ?? "—")}
          </p>
          <p className="text-sm text-gray-500 dark:text-gray-400">{libelle}</p>
        </div>
      </div>
    </div>
  );
}

function CarteArticle({ p, index }: { p: PaperSummary; index: number }) {
  const entre = useEntree();
  const e = entree(entre, index);
  const ton = domainTone(p.domain);
  return (
    <Link
      href={`/papers/${encodeURIComponent(p.doc_id)}`}
      className={`${card} group relative flex flex-col overflow-hidden p-6 transition-all duration-500 ease-out hover:-translate-y-1 hover:shadow-xl motion-reduce:transition-none ${e.className}`}
      style={e.style}
    >
      <span aria-hidden className={`absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r transition-all duration-500 group-hover:h-2 ${BANDE[ton]}`} />

      <div className="flex items-center justify-between gap-2">
        <Badge tone={ton}>{domainLabel(p.domain)}</Badge>
        <div className="flex items-center gap-2 text-xs text-gray-400">
          {p.update_date && <span>{p.update_date.slice(0, 4)}</span>}
          {p.has_pdf && (
            <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 font-medium text-gray-500 dark:bg-white/10 dark:text-gray-300">
              <Icon name="pdf" className="size-3" />
              PDF
            </span>
          )}
        </div>
      </div>

      <h2 className="mt-4 line-clamp-2 text-lg font-semibold leading-snug text-gray-800 transition-colors group-hover:text-primary-600 dark:text-white/90 dark:group-hover:text-primary-300">
        {p.title}
      </h2>
      {p.authors && <p className="mt-2 line-clamp-1 text-xs text-gray-500 dark:text-gray-400">{p.authors}</p>}
      {p.abstract && <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-gray-600 dark:text-gray-300">{p.abstract}</p>}

      <div className="min-h-4 flex-1" />
      <div className="mt-5 flex items-center justify-between gap-2 border-t border-gray-100 pt-4 text-xs text-gray-500 dark:border-white/5 dark:text-gray-400">
        <span className="truncate font-mono">
          arXiv:{p.doc_id} · {p.license ? licenseLabel(p.license) : "Licence non renseignée"}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-primary-600 dark:text-primary-300">
          Read
          <Icon name="arrowLeft" className="size-3.5 rotate-180 transition-transform duration-300 group-hover:translate-x-1" />
        </span>
      </div>
    </Link>
  );
}

export function LibraryView() {
  const [papers, setPapers] = useState<PaperSummary[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [domain, setDomain] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>("title");
  const [mine, setMine] = useState<MyPapersSummary | null>(null);

  useEffect(() => {
    papersApi.summary().then(setMine).catch(() => setMine(null));
  }, []);

  const load = useCallback(async () => {
    setError("");
    try {
      setPapers(await papersApi.list());
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const p of papers ?? []) c[p.domain] = (c[p.domain] ?? 0) + 1;
    return c;
  }, [papers]);

  const shown = useMemo(() => {
    const q = fold(query.trim());
    const list = (papers ?? []).filter(
      (p) =>
        (!domain || p.domain === domain) &&
        (!q || fold(`${p.title} ${p.authors} ${p.abstract} ${p.doc_id} ${p.categories}`).includes(q)),
    );
    if (sort === "title") return list;
    const dir = sort === "newest" ? -1 : 1;
    return [...list].sort((a, b) => dir * a.update_date.localeCompare(b.update_date));
  }, [papers, query, domain, sort]);

  const domainKeys = Object.keys(DOMAINS).filter((k) => counts[k]);

  return (
    <div className="mx-auto max-w-[1200px] px-5 py-8 sm:px-8">
      <h1 className="bg-gradient-to-r from-primary-600 via-violet-500 to-fuchsia-500 bg-clip-text text-3xl font-bold text-transparent dark:from-primary-300 dark:via-violet-300 dark:to-fuchsia-300">
        Library
      </h1>

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <Statistique icone="book" valeur={papers ? papers.length : null} libelle="Papers" index={0} />
        <Statistique icone="layers" valeur={papers ? domainKeys.length : null} libelle="Domains" index={1} />
        <Statistique icone="folder" valeur={mine ? mine.papers : null} libelle="Articles in my projects" index={2} />
      </div>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
          <input
            className={`${inputPill} pl-11 transition-shadow duration-300 focus:shadow-lg focus:shadow-primary-500/10`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by title, author, abstract or arXiv id…"
            aria-label="Search the library"
          />
        </div>
        <select className={`${inputPill} sm:w-48`} value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
          <option value="title">Title (A–Z)</option>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
      </div>

      {papers && (
        <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setDomain(null)}
            className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-medium transition-all duration-200 ${
              domain === null
                ? "bg-gradient-to-r from-primary-500 to-violet-500 text-white shadow-md shadow-primary-500/25"
                : "border border-gray-200 bg-white text-gray-600 hover:-translate-y-0.5 hover:border-primary-300 dark:border-gray-700 dark:bg-white/5 dark:text-gray-300"
            }`}
          >
            All
            <span className="rounded-full bg-white/20 px-1.5 text-xs">{papers.length}</span>
          </button>
          {domainKeys.map((k) => {
            const actif = domain === k;
            const ton = domainTone(k);
            return (
              <button
                key={k}
                type="button"
                onClick={() => setDomain(actif ? null : k)}
                className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-medium transition-all duration-200 ${
                  actif
                    ? "bg-gray-900 text-white shadow-md dark:bg-white dark:text-gray-900"
                    : "border border-gray-200 bg-white text-gray-600 hover:-translate-y-0.5 hover:border-primary-300 dark:border-gray-700 dark:bg-white/5 dark:text-gray-300"
                }`}
              >
                <span className={`size-2 rounded-full ${PASTILLE[ton]}`} aria-hidden />
                {domainLabel(k)}
                <span className="rounded-full bg-black/5 px-1.5 text-xs dark:bg-white/10">{counts[k]}</span>
              </button>
            );
          })}
        </div>
      )}

      {error ? (
        <div className={`${card} mt-6 p-6 text-sm`}>
          <p className="text-error-500">{error}</p>
          <button type="button" onClick={load} className={`${btnSecondary} mt-3`}>
            Try again
          </button>
        </div>
      ) : papers === null ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className={`${card} h-60 animate-pulse`} />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <div className={`${card} mt-6 flex flex-col items-center px-6 py-14 text-center`}>
          <span className="inline-flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-100 to-violet-100 text-primary-500 dark:from-primary-500/20 dark:to-violet-500/20">
            <Icon name="search" className="size-6" />
          </span>
          <p className="mt-4 font-semibold text-gray-800 dark:text-white/90">No paper matches your search</p>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Try another word, or clear the filters.</p>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setDomain(null);
            }}
            className={`${btnSecondary} mt-5`}
          >
            Clear filters
          </button>
        </div>
      ) : (
        <>
          <p className="mt-6 text-sm text-gray-500 dark:text-gray-400">
            {shown.length === papers.length ? `${papers.length} papers` : `${shown.length} of ${papers.length} papers`}
          </p>
          <div className="mt-3 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((p, i) => (
              <CarteArticle key={p.doc_id} p={p} index={i} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
