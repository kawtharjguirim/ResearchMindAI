"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import Link from "next/link";
import { CountUp } from "@/components/animated-amount";
import { Icon, type IconName } from "@/components/icons";
import { entree, useEntree } from "@/components/motion";
import { useToast } from "@/components/toast";
import { Badge, btnPrimary, btnSecondary, card, inputPill, SourceIcon, type SourceType, type Tone } from "@/components/ui";
import { api, type Project } from "@/lib/api";
import { VIDEO_EXTENSIONS, videoApi, youtubeId, type Source, type SourceStatus } from "@/lib/video";

const STATUS: Record<SourceStatus, { label: string; tone: Tone; icon: IconName; spin?: boolean }> = {
  pending: { label: "Queued", tone: "gray", icon: "clock" },
  transcribing: { label: "Reading", tone: "blue", icon: "refresh", spin: true },
  indexing: { label: "Indexing", tone: "violet", icon: "refresh", spin: true },
  ready: { label: "Ready", tone: "green", icon: "check" },
  error: { label: "Error", tone: "red", icon: "alert" },
};

const LANGUAGES = [
  ["fr", "French"],
  ["en", "English"],
  ["es", "Spanish"],
  ["de", "German"],
] as const;

// Formats acceptés par la zone de dépôt (le backend vérifie le contenu du fichier).
const DOCUMENT_EXTENSIONS = [".pdf", ".png", ".jpg", ".jpeg", ".docx", ".md", ".txt"];
const ACCEPTED = [...VIDEO_EXTENSIONS, ...DOCUMENT_EXTENSIONS];

// Filtres de la liste, dans l'ordre affiché.
const FILTRES = [
  { id: "all", label: "All" },
  { id: "pdf", label: "PDF" },
  { id: "web", label: "Web" },
  { id: "figure", label: "Figures" },
  { id: "video", label: "Videos" },
  { id: "personal", label: "Personal documents" },
] as const;
type Filtre = (typeof FILTRES)[number]["id"];

// Couleurs des indicateurs de synthèse.
const CHIP: Record<"violet" | "green" | "blue" | "red", string> = {
  violet: "bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-300",
  green: "bg-success-50 text-[#027A48] dark:bg-success-600/15 dark:text-[#6CE9A6]",
  blue: "bg-[#EEF2FF] text-[#3B55E6] dark:bg-[#4E6EFF]/15 dark:text-[#9DB0FF]",
  red: "bg-error-50 text-error-600 dark:bg-error-500/15 dark:text-[#FDA29B]",
};

const POLL_MS = 3000;
const label = "mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300";

function duration(sec: number | null) {
  if (sec == null) return null;
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, "0")}` : `${m} min ${String(s % 60).padStart(2, "0")}`;
}

// Origin shown in the list: the link's domain, or the kind of file.
function origine(s: Source): string {
  if (s.url) {
    try {
      return new URL(s.url).hostname.replace(/^www\./, "");
    } catch {
      // Not a valid address: fall back to the file kind.
    }
  }
  const types: Record<string, string> = {
    video: "Video file",
    pdf: "PDF file",
    web: "Web page",
    figure: "Image",
    personal: "Personal document",
  };
  return types[s.source_type] ?? "—";
}

function dateCourte(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

// Type de fichier déduit de son extension, pour choisir l'icône de l'aperçu.
function typeDuFichier(f: File): SourceType {
  const nom = f.name.toLowerCase();
  if (VIDEO_EXTENSIONS.some((ext) => nom.endsWith(ext))) return "video";
  if (nom.endsWith(".pdf")) return "pdf";
  if (/\.(png|jpe?g)$/.test(nom)) return "figure";
  return "personal";
}

// Ce que l'adresse saisie deviendra : vidéo YouTube, page web, ou adresse incomplète.
function typeDeLien(valeur: string): { label: string; tone: "violet" | "blue" | "orange"; ok: boolean } | null {
  const v = valeur.trim();
  if (!v) return null;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return { label: "Enter a full address starting with https://", tone: "orange", ok: false };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    return { label: "Only web addresses (http or https) can be imported", tone: "orange", ok: false };
  }
  if (youtubeId(v) !== null || u.hostname.includes("youtu")) {
    return { label: "YouTube video · transcribed with timestamps", tone: "violet", ok: true };
  }
  return { label: "Web page · its text is read and indexed", tone: "blue", ok: true };
}

// Filtres en pastilles : une pastille glisse sous le filtre choisi, avec son nombre d'éléments.
function FiltreBar({ valeur, onChange, compte }: { valeur: Filtre; onChange: (f: Filtre) => void; compte: (f: Filtre) => number | null }) {
  const boutons = useRef<Partial<Record<Filtre, HTMLButtonElement | null>>>({});
  const [zone, setZone] = useState({ left: 0, top: 0, width: 0, height: 0 });
  const comptes = FILTRES.map((f) => compte(f.id));
  // La signature change quand un compteur change : la pastille est alors recalée sur le bon bouton.
  const signature = comptes.join("|");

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
    <div role="tablist" aria-label="Filter sources" className="relative flex flex-wrap gap-1 rounded-full bg-gray-100 p-1 dark:bg-white/5">
      <span
        aria-hidden
        className="absolute rounded-full bg-gray-900 shadow-md transition-all duration-300 ease-out dark:bg-white"
        style={{ left: zone.left, top: zone.top, width: zone.width, height: zone.height }}
      />
      {FILTRES.map((f, i) => {
        const actif = valeur === f.id;
        const n = comptes[i];
        return (
          <button
            key={f.id}
            ref={(el) => {
              boutons.current[f.id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={actif}
            onClick={() => onChange(f.id)}
            className={`relative z-10 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm transition-colors duration-300 ${
              actif ? "text-white dark:text-gray-900" : "text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
            }`}
          >
            {f.label}
            {n !== null && (
              <span
                className={`rounded-full px-1.5 text-xs tabular-nums transition-colors duration-300 ${
                  actif ? "bg-white/20 dark:bg-gray-900/10" : "bg-white text-gray-500 dark:bg-white/10 dark:text-gray-400"
                }`}
              >
                {n}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function UploadCard({ projects, onUploaded }: { projects: Project[]; onUploaded: (s: Source) => void }) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [title, setTitle] = useState("");
  const [language, setLanguage] = useState("fr");
  const [projectId, setProjectId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // The file type comes from its extension; the backend then checks the content.
  const estDocument = (f: File) => DOCUMENT_EXTENSIONS.some((ext) => f.name.toLowerCase().endsWith(ext));

  function choisir(f: File | null | undefined) {
    if (!f) return;
    setFile(f);
    setError("");
  }

  function retirer() {
    setFile(null);
    setTitle("");
    if (fileRef.current) fileRef.current.value = "";
  }

  function depose(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    choisir(e.dataTransfer.files?.[0]);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const source = estDocument(file)
        ? await videoApi.uploadDocument({ file, title, projectId: projectId || undefined })
        : await videoApi.uploadVideo({ file, title, language, projectId: projectId || undefined });
      onUploaded(source);
      toast(estDocument(file) ? "File imported: text is being read" : "Video imported: transcription started");
      retirer();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={`${card} flex flex-col p-6`}>
      <div className="flex items-center gap-3">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-500 dark:bg-primary-500/15">
          <Icon name="upload" className="size-5" />
        </span>
        <div>
          <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Upload a file</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">Videos are transcribed; documents are read page by page.</p>
        </div>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={depose}
        onClick={() => fileRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") fileRef.current?.click();
        }}
        className={`group relative mt-5 flex min-h-[220px] cursor-pointer select-none flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl border-2 border-dashed px-6 py-8 text-center outline-none transition-all duration-300 focus-visible:ring-3 focus-visible:ring-primary-300/40 ${
          dragging
            ? "scale-[1.01] border-primary-500 bg-primary-50 shadow-lg shadow-primary-500/15 dark:bg-primary-500/15"
            : "border-primary-200 bg-primary-50/60 hover:border-primary-400 hover:bg-primary-50 dark:border-primary-500/30 dark:bg-white/5"
        }`}
      >
        {dragging && (
          <span aria-hidden className="absolute inset-0 animate-pulse bg-gradient-to-br from-primary-200/60 to-violet-200/60 dark:from-primary-500/20 dark:to-violet-500/20" />
        )}

        {file ? (
          <div key={file.name} className="pop-in relative flex w-full max-w-sm items-center gap-3 rounded-2xl bg-white p-3 text-left shadow-md dark:bg-white/10">
            <SourceIcon type={typeDuFichier(file)} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-gray-800 dark:text-white/90">{file.name}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">{(file.size / 1024 ** 2).toFixed(1)} MB · ready to import</p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation();
                retirer();
              }}
              aria-label="Remove file"
              className="rounded-full p-1.5 text-gray-400 transition hover:rotate-90 hover:bg-gray-100 hover:text-error-500 disabled:opacity-40 dark:hover:bg-white/10"
            >
              <Icon name="x" className="size-4" />
            </button>
          </div>
        ) : (
          <>
            <span className="relative flex size-14 items-center justify-center">
              <span aria-hidden className={`absolute inset-0 rounded-full bg-primary-400/30 ${dragging ? "animate-ping" : "opacity-0"}`} />
              <span
                className={`relative flex size-14 items-center justify-center rounded-full bg-white shadow-sm transition-transform duration-300 dark:bg-white/10 ${
                  dragging ? "scale-110" : "float-a group-hover:-translate-y-1"
                }`}
              >
                <Icon name="upload" className="size-6 text-primary-500" />
              </span>
            </span>
            <p className="relative text-sm text-gray-800 dark:text-white/90">
              {dragging ? (
                <span className="font-medium text-primary-600 dark:text-primary-300">Release to add this file</span>
              ) : (
                <>
                  Drag your files here or <span className="font-medium text-primary-600 dark:text-primary-300">browse</span>
                </>
              )}
            </p>
            <p className="relative text-xs text-gray-500 dark:text-gray-400">Accepted formats: PDF, PNG, JPG, {VIDEO_EXTENSIONS.map((x) => x.slice(1).toUpperCase()).join(", ")}</p>
          </>
        )}

        <input
          ref={fileRef}
          type="file"
          accept={ACCEPTED.join(",")}
          className="sr-only"
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => choisir(e.target.files?.[0])}
        />

        {busy && (
          <div className="absolute inset-x-0 bottom-0 h-1 overflow-hidden bg-primary-100 dark:bg-white/10">
            <span className="indeter" />
          </div>
        )}
      </div>

      {file && (
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="fade-cell sm:col-span-2" style={{ animationDelay: "60ms" }}>
            <label htmlFor="file-title" className={label}>
              Title <span className="font-normal text-gray-400">(optional)</span>
            </label>
            <input
              id="file-title"
              className={`${inputPill} transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`}
              value={title}
              maxLength={300}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={file.name.replace(/\.[^.]+$/, "")}
            />
          </div>
          {!estDocument(file) && (
            <div className="fade-cell" style={{ animationDelay: "120ms" }}>
              <label htmlFor="file-language" className={label}>
                Spoken language
              </label>
              <select
                id="file-language"
                className={`${inputPill} transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`}
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
              >
                {LANGUAGES.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className={`fade-cell ${estDocument(file) ? "sm:col-span-2" : ""}`} style={{ animationDelay: "180ms" }}>
            <label htmlFor="file-project" className={label}>
              Project <span className="font-normal text-gray-400">(optional)</span>
            </label>
            <select
              id="file-project"
              className={`${inputPill} transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`}
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {error && (
        <p key={error} className="fade-cell mt-4 flex items-start gap-2 rounded-xl bg-error-50 px-4 py-3 text-sm text-error-600 dark:bg-error-500/10 dark:text-[#FDA29B]">
          <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}
      <div className="mt-auto pt-5">
        <button type="submit" disabled={!file || busy} className={`${btnPrimary} btn-shine w-full disabled:opacity-50`}>
          <Icon name={busy ? "refresh" : "plus"} className={`size-4 ${busy ? "animate-spin" : ""}`} />
          {busy ? "Importing…" : "Import"}
        </button>
      </div>
    </form>
  );
}

function UrlCard({ projects, onImported }: { projects: Project[]; onImported: (s: Source) => void }) {
  const toast = useToast();
  const [url, setUrl] = useState("");
  const [projectId, setProjectId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lien = typeDeLien(url);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    setBusy(true);
    setError("");
    try {
      const source = await videoApi.importUrl({ url, projectId: projectId || undefined });
      onImported(source);
      toast("Link added: its content is being read");
      setUrl("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={`${card} flex flex-col p-6`}>
      <div className="flex items-center gap-3">
        <SourceIcon type="web" />
        <div>
          <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Paste a URL (web page or YouTube video)</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">Videos are transcribed with timestamps, so citations point to the exact second.</p>
        </div>
      </div>

      <div className="mt-5">
        <label htmlFor="source-url" className={label}>
          Link
        </label>
        <div className="relative">
          <span aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400">
            <Icon name="link" className="size-4" />
          </span>
          <input
            id="source-url"
            type="url"
            className={`${inputPill} pl-11 pr-12 transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://..."
            aria-invalid={lien ? !lien.ok : undefined}
          />
          {url && (
            <button
              type="button"
              onClick={() => setUrl("")}
              aria-label="Clear link"
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-gray-400 transition hover:rotate-90 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/10"
            >
              <Icon name="x" className="size-4" />
            </button>
          )}
        </div>
        {lien && (
          <p
            key={lien.label}
            className={`fade-cell mt-2 flex items-center gap-2 text-xs ${
              lien.ok ? "text-primary-600 dark:text-primary-300" : "text-amber-700 dark:text-amber-300"
            }`}
          >
            <span className={`size-1.5 shrink-0 rounded-full ${lien.ok ? "bg-primary-500" : "bg-amber-500"}`} />
            {lien.label}
          </p>
        )}
      </div>

      <div className="mt-4">
        <label htmlFor="url-project" className={label}>
          Project <span className="font-normal text-gray-400">(optional)</span>
        </label>
        <select
          id="url-project"
          className={`${inputPill} transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`}
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
        >
          <option value="">No project</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <p key={error} className="fade-cell mt-4 flex items-start gap-2 rounded-xl bg-error-50 px-4 py-3 text-sm text-error-600 dark:bg-error-500/10 dark:text-[#FDA29B]">
          <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}
      <div className="mt-auto pt-5">
        <button
          type="submit"
          disabled={!url.trim() || busy || lien?.ok === false}
          className={`${btnPrimary} btn-shine w-full disabled:opacity-50`}
        >
          <Icon name={busy ? "refresh" : "plus"} className={`size-4 ${busy ? "animate-spin" : ""}`} />
          {busy ? "Adding…" : "Add"}
        </button>
      </div>
    </form>
  );
}

// Indicateur de synthèse : un chiffre qui monte, dans une carte qui se soulève au survol.
function Indicateur({ icone, libelle, valeur, ton = "violet" }: { icone: IconName; libelle: string; valeur: number; ton?: keyof typeof CHIP }) {
  return (
    <div className={`${card} flex items-center gap-3 p-4 transition-transform duration-300 hover:-translate-y-0.5`}>
      <span className={`inline-flex size-10 shrink-0 items-center justify-center rounded-xl ${CHIP[ton]}`}>
        <Icon name={icone} className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="text-xs text-gray-500 dark:text-gray-400">{libelle}</p>
        <p className="text-xl font-semibold tabular-nums text-gray-800 dark:text-white/90">
          <CountUp value={valeur} />
        </p>
      </div>
    </div>
  );
}

// Une ligne de la liste : entrée échelonnée, sortie en fondu lors de la suppression.
function LigneSource({
  s,
  index,
  sortante,
  peutSupprimer,
  onDelete,
}: {
  s: Source;
  index: number;
  sortante: boolean;
  peutSupprimer: boolean;
  onDelete: () => void;
}) {
  const entre = useEntree();
  const e = entree(entre, index);
  const statut = STATUS[s.status];
  const working = s.status === "pending" || s.status === "transcribing" || s.status === "indexing";
  // Imported sources (video, web page, PDF, image): openable once ready, and deletable.
  const stockee = ["video", "web", "pdf", "figure", "personal"].includes(s.source_type);
  const canOpen = stockee && s.status === "ready";
  const detail = [duration(s.duration), s.chunk_count ? `${s.chunk_count} passages` : null].filter(Boolean).join(" · ");

  return (
    <li
      className={`group flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-4 transition-all duration-300 ease-out hover:-translate-y-0.5 hover:border-primary-200 hover:shadow-md motion-reduce:transition-none sm:flex-row sm:items-center dark:border-white/5 dark:bg-white/[0.03] dark:hover:border-primary-500/40 ${
        sortante ? "scale-95 opacity-0" : e.className
      }`}
      style={e.style}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <SourceIcon type={s.source_type} />
        <div className="min-w-0 flex-1">
          {canOpen ? (
            <Link href={`/sources/${s.id}`} className="block truncate text-sm font-medium text-gray-800 transition hover:text-primary-600 dark:text-white/90 dark:hover:text-primary-300">
              {s.title}
            </Link>
          ) : (
            <span className="block truncate text-sm font-medium text-gray-800 dark:text-white/90">{s.title}</span>
          )}
          <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">
            {origine(s)} · added {dateCourte(s.created_at)}
          </p>
          {working && (
            <div className="relative mt-2 h-1 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10">
              <span className="indeter" />
            </div>
          )}
          {s.status === "error" && <p className="mt-1.5 break-words text-xs text-error-500">{s.error}</p>}
          {s.excerpt && <p className="mt-1.5 line-clamp-2 text-xs text-gray-500 dark:text-gray-400">{s.excerpt}</p>}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
        {detail && <span className="text-xs tabular-nums text-gray-500 dark:text-gray-400">{detail}</span>}
        <Badge tone={statut.tone}>
          <Icon name={statut.icon} className={`size-3 ${statut.spin ? "animate-spin" : ""}`} />
          {statut.label}
        </Badge>
        {stockee && peutSupprimer && (
          <button
            type="button"
            onClick={onDelete}
            className="rounded-full p-1.5 text-gray-400 transition hover:rotate-90 hover:bg-error-50 hover:text-error-500 dark:hover:bg-error-500/10"
            aria-label={`Delete ${s.title}`}
          >
            <Icon name="x" className="size-4" />
          </button>
        )}
      </div>
    </li>
  );
}

// Trois lignes grises qui scintillent pendant le premier chargement.
function Chargement() {
  return (
    <div className="mt-6 space-y-2.5">
      {[0, 1, 2].map((i) => (
        <div key={i} className="relative h-[76px] overflow-hidden rounded-2xl bg-gray-100 dark:bg-white/10">
          <span className="sheen-bar" style={{ animationDelay: `${i * 0.15}s` }} />
        </div>
      ))}
    </div>
  );
}

function BibliothequeVide() {
  return (
    <div className="fade-cell mt-6 flex flex-col items-center rounded-2xl border border-dashed border-primary-200 bg-primary-50/40 px-6 py-10 text-center dark:border-primary-500/30 dark:bg-white/[0.02]">
      <span className="float-b inline-flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-500 to-violet-500 text-white shadow-lg shadow-primary-500/30">
        <Icon name="book" className="size-6" />
      </span>
      <p className="mt-4 text-base font-semibold text-gray-800 dark:text-white/90">Your library is empty</p>
      <p className="mt-1 max-w-sm text-sm text-gray-500 dark:text-gray-400">
        Drop a PDF, a video or a web link above. Its text is indexed, and you can ask questions about it from the Research assistant.
      </p>
    </div>
  );
}

export function SourcesView() {
  const toast = useToast();
  const [sources, setSources] = useState<Source[] | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState("");
  const [filtre, setFiltre] = useState<Filtre>("all");
  const [recherche, setRecherche] = useState("");
  const [sortantes, setSortantes] = useState<string[]>([]);
  const [tours, setTours] = useState(0);

  const load = useCallback(async () => {
    setError("");
    try {
      setSources(await videoApi.listSources());
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
    api.listProjects().then(setProjects).catch(() => setProjects([]));
  }, [load]);

  // Follow processing: poll while a source is still being read, transcribed or indexed.
  const working = sources?.some((s) => s.status !== "ready" && s.status !== "error");
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => videoApi.listSources().then(setSources).catch(() => {}), POLL_MS);
    return () => clearInterval(t);
  }, [working]);

  async function remove(s: Source) {
    if (!window.confirm(`Delete "${s.title}" and its content?`)) return;
    try {
      await videoApi.deleteSource(s.id);
      // The row fades out first, then leaves the list.
      setSortantes((x) => [...x, s.id]);
      window.setTimeout(() => {
        setSources((list) => list?.filter((x) => x.id !== s.id) ?? null);
        setSortantes((x) => x.filter((id) => id !== s.id));
      }, 280);
      toast("Source deleted");
    } catch (err) {
      toast((err as Error).message, false);
    }
  }

  const compte = (id: Filtre): number | null =>
    sources === null ? null : id === "all" ? sources.length : sources.filter((s) => s.source_type === id).length;
  const affichees = (sources ?? []).filter(
    (s) => (filtre === "all" || s.source_type === filtre) && s.title.toLowerCase().includes(recherche.trim().toLowerCase()),
  );
  const pretes = sources?.filter((s) => s.status === "ready").length ?? 0;
  const enCours = sources?.filter((s) => s.status === "pending" || s.status === "transcribing" || s.status === "indexing").length ?? 0;
  const erreurs = sources?.filter((s) => s.status === "error").length ?? 0;
  const projetsEcriture = projects.filter((p) => p.role !== "reader");

  return (
    <div className="mx-auto max-w-[1100px] px-5 py-8 sm:px-8">
      <header className="fade-cell flex items-start gap-4">
        <span className="float-a inline-flex size-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-500 to-violet-500 text-white shadow-lg shadow-primary-500/30">
          <Icon name="book" className="size-6" />
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-primary-600 dark:text-primary-300">Project sources</h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Import videos, PDFs, images, Word, Markdown or text files, then follow their processing. Ask questions from the Research assistant page.
          </p>
        </div>
      </header>

      {sources !== null && (
        <div className="fade-cell mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4" style={{ animationDelay: "60ms" }}>
          <Indicateur icone="book" libelle="Sources" valeur={sources.length} />
          <Indicateur icone="check" libelle="Ready" valeur={pretes} ton="green" />
          <Indicateur icone="refresh" libelle="In progress" valeur={enCours} ton="blue" />
          <Indicateur icone="alert" libelle="Need attention" valeur={erreurs} ton="red" />
        </div>
      )}

      <div className="mt-6 space-y-6">
        <div className="grid items-stretch gap-6 lg:grid-cols-2">
          <div className="fade-cell" style={{ animationDelay: "120ms" }}>
            <UploadCard projects={projetsEcriture} onUploaded={(s) => setSources((list) => [s, ...(list ?? [])])} />
          </div>
          <div className="fade-cell" style={{ animationDelay: "180ms" }}>
            <UrlCard projects={projetsEcriture} onImported={(s) => setSources((list) => [s, ...(list ?? [])])} />
          </div>
        </div>

        <div className={`${card} fade-cell p-6`} style={{ animationDelay: "240ms" }}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <FiltreBar valeur={filtre} onChange={setFiltre} compte={compte} />
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <div className="relative flex-1 sm:flex-none">
                <span aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400">
                  <Icon name="search" className="size-4" />
                </span>
                <input
                  type="search"
                  value={recherche}
                  onChange={(e) => setRecherche(e.target.value)}
                  placeholder="Search sources"
                  aria-label="Search sources"
                  className={`${inputPill} pl-11 transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10 sm:w-64`}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setTours((t) => t + 1);
                  load();
                }}
                className="inline-flex size-12 shrink-0 items-center justify-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/10"
                aria-label="Refresh"
              >
                <span className="inline-flex transition-transform duration-700 ease-out" style={{ transform: `rotate(${tours * 360}deg)` }}>
                  <Icon name="refresh" className="size-4" />
                </span>
              </button>
            </div>
          </div>

          {error ? (
            <div className="mt-6 text-sm">
              <p className="text-error-500">{error}</p>
              <button type="button" onClick={load} className={`${btnSecondary} mt-3`}>
                Try again
              </button>
            </div>
          ) : sources === null ? (
            <Chargement />
          ) : sources.length === 0 ? (
            <BibliothequeVide />
          ) : affichees.length === 0 ? (
            <div className="fade-cell mt-6 flex flex-col items-center rounded-2xl border border-dashed border-gray-200 p-8 text-center dark:border-white/10">
              <span className="inline-flex size-11 items-center justify-center rounded-xl bg-gray-100 text-gray-400 dark:bg-white/10">
                <Icon name="search" className="size-5" />
              </span>
              <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">No source matches this filter or search.</p>
            </div>
          ) : (
            <ul className="mt-6 space-y-2.5">
              {affichees.map((s, i) => (
                <LigneSource
                  key={s.id}
                  s={s}
                  index={i}
                  sortante={sortantes.includes(s.id)}
                  peutSupprimer={!projects.some((p) => p.id === s.project_id && p.role === "reader")}
                  onDelete={() => remove(s)}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
