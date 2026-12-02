"use client";

// Exploration interactive du graphe validé : placement par forces, zoom et déplacement, filtres,
// recherche, et panneau de détails qui montre la phrase exacte justifiant chaque relation.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { Badge, card, inputPill, type Tone } from "@/components/ui";
import { forceLayout, type Point } from "@/lib/graph-layout";
import { documentHref, ENTITY_TYPES, type EntityType, type GraphNode, type GraphView, type SimilarLink } from "@/lib/knowledge";

export const TYPE_TONE: Record<EntityType, Tone> = { Method: "violet", Dataset: "blue", Result: "green", Concept: "orange" };
const TYPE_COLOR: Record<EntityType, string> = { Method: "#7A5AF8", Dataset: "#4E6EFF", Result: "#12B76A", Concept: "#F79009" };

type Kind = "paper" | "source";
const KINDS: Kind[] = ["paper", "source"];
const KIND_LABEL: Record<Kind, string> = { paper: "Corpus articles", source: "My sources" };
const KIND_COLOR: Record<Kind, string> = { paper: "#667085", source: "#0BA5EC" };
const KIND_SINGULAR: Record<Kind, string> = { paper: "Corpus article", source: "Your source" };
const RELATION_LABEL: Record<string, string> = { USES: "uses", EVALUATES: "evaluates", MENTIONS: "mentions" };
const SIMILAR_COLOR = "#0BA5EC";
const SIMILAR_WIDTH: Record<SimilarLink["level"], number> = { "very close": 2.6, close: 1.9, related: 1.3 };
const SIMILAR_TONE: Record<SimilarLink["level"], Tone> = { "very close": "green", close: "blue", related: "gray" };

const ZOOM_MIN = 0.1;
const ZOOM_MAX = 4;
const ZOOM_LABELS = 1.4; // à partir de ce zoom, tous les noms d'entités sont affichés
const ZOOM_DOCS = 1.1; // à partir de ce zoom, tous les noms de documents sont affichés
const MAX_RESULTS = 8;

type Evidence = { phrase: string; location: string; documentKey: string; date: string };
type Edge = { key: string; source: string; target: string; relation: string; evidences: Evidence[] };
type Transform = { k: number; x: number; y: number };
type Gesture = { kind: "pan"; x0: number; y0: number; t0: Transform; moved: boolean } | { kind: "node"; id: string; x0: number; y0: number; moved: boolean };

const isDoc = (n: GraphNode) => n.type === "Document";
const kindOf = (n: GraphNode): Kind => (n.document_key?.startsWith("corpus:") ? "paper" : "source");
const colorOf = (n: GraphNode) => (isDoc(n) ? KIND_COLOR[kindOf(n)] : TYPE_COLOR[n.type as EntityType]);
// Couleur d'un nœud d'après son seul type (les documents prennent la couleur des articles du corpus).
export const typeColor = (type: string) => TYPE_COLOR[type as EntityType] ?? KIND_COLOR.paper;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const shorten = (s: string, max = 28) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

// Lien vers le document d'origine (source importée ou article arXiv).
export function SourceLink({ documentKey, title, location }: { documentKey: string; title: string; location?: string }) {
  const lien = documentHref(documentKey);
  const texte = `${title}${location ? ` · ${location}` : ""}`;
  if (!lien) return <span>{texte}</span>;
  return lien.external ? (
    <a href={lien.href} target="_blank" rel="noopener noreferrer" className="text-primary-600 hover:underline dark:text-primary-300">
      {texte}
    </a>
  ) : (
    <Link href={lien.href} className="text-primary-600 hover:underline dark:text-primary-300">
      {texte}
    </Link>
  );
}

// Zoom de facteur f autour du point (mx, my) de l'écran.
function zoomAround(t: Transform, mx: number, my: number, f: number): Transform {
  const k = clamp(t.k * f, ZOOM_MIN, ZOOM_MAX);
  return { k, x: mx - ((mx - t.x) * k) / t.k, y: my - ((my - t.y) * k) / t.k };
}

// Cadrage qui fait tenir tous les points dans la zone (w × h).
function fitTransform(points: Point[], w: number, h: number): Transform | null {
  if (!w || !h || points.length === 0) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const marge = 70;
  const k = clamp(Math.min((w - 2 * marge) / Math.max(x1 - x0, 1), (h - 2 * marge) / Math.max(y1 - y0, 1)), ZOOM_MIN, 1.5);
  return { k, x: w / 2 - (k * (x0 + x1)) / 2, y: h / 2 - (k * (y0 + y1)) / 2 };
}

// Groupe de filtres de la légende, avec son intitulé.
function Grupo({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">{titre}</span>
      {children}
    </div>
  );
}

// Filtre de la légende : une pastille (un trait pour les liens) et un compteur. Éteint, il s'estompe.
function Toggle({ on, color, label, count, ligne = false, onClick }: { on: boolean; color: string; label: string; count: number; ligne?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-xs transition-all duration-200 hover:-translate-y-0.5 ${
        on
          ? "bg-white text-gray-800 shadow-sm ring-1 ring-gray-200 dark:bg-white/10 dark:text-white/90 dark:ring-white/10"
          : "text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300"
      }`}
    >
      {ligne ? (
        <svg width="16" height="6" aria-hidden className="shrink-0">
          <line x1="0" y1="3" x2="16" y2="3" stroke={color} strokeWidth="2" strokeDasharray="4 3" strokeLinecap="round" />
        </svg>
      ) : (
        <span className={`size-2.5 shrink-0 rounded-full transition-all duration-300 ${on ? "scale-100" : "scale-75 opacity-30"}`} style={{ background: color }} />
      )}
      <span className={on ? "" : "line-through"}>{label}</span>
      <span className="tabular-nums text-gray-400">{count}</span>
    </button>
  );
}

// spotlight : nœuds à mettre en évidence (résultats du Reasoning Agent) ; une nouvelle liste les recadre.
export function GraphExplorer({ view, spotlight = null }: { view: GraphView; spotlight?: string[] | null }) {
  const [types, setTypes] = useState<EntityType[]>([...ENTITY_TYPES]);
  const [kinds, setKinds] = useState<Kind[]>([...KINDS]);
  const [showSimilar, setShowSimilar] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string[] | null>(null);
  const applied = useRef<string[] | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [t, setT] = useState<Transform>({ k: 1, x: 0, y: 0 });
  const [dragged, setDragged] = useState<Record<string, Point>>({});
  const [size, setSize] = useState({ w: 0, h: 0 });
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const gesture = useRef<Gesture | null>(null);

  const byId = useMemo(() => new Map(view.nodes.map((n) => [n.id, n])), [view]);

  // Une seule arête par (document, relation, entité), avec toutes ses phrases justificatives.
  const allEdges = useMemo(() => {
    const m = new Map<string, Edge>();
    for (const e of view.edges) {
      const key = `${e.source}|${e.relation}|${e.target}`;
      const edge = m.get(key) ?? { key, source: e.source, target: e.target, relation: e.relation, evidences: [] };
      if (!edge.evidences.some((v) => v.phrase === e.phrase && v.location === e.location)) {
        edge.evidences.push({ phrase: e.phrase, location: e.location, documentKey: e.document_key, date: e.date ?? "" });
      }
      m.set(key, edge);
    }
    return [...m.values()];
  }, [view]);

  // Graphe visible : relations dont les deux extrémités passent les filtres ; vos sources, même sans
  // entité validée ; les articles du corpus qui ont une relation visible ; les liens de contenu entre documents visibles.
  const { nodes, edges, similar } = useMemo(() => {
    const garde = (n: GraphNode | undefined) => !!n && (isDoc(n) ? kinds.includes(kindOf(n)) : types.includes(n.type as EntityType));
    const edges = allEdges.filter((e) => garde(byId.get(e.source)) && garde(byId.get(e.target)));
    const ids = new Set(edges.flatMap((e) => [e.source, e.target]));
    const docs = new Set(view.nodes.filter((n) => isDoc(n) && garde(n) && (kindOf(n) === "source" || ids.has(n.id))).map((n) => n.id));
    const similar = showSimilar ? (view.similar ?? []).filter((l) => docs.has(l.source) && docs.has(l.target)) : [];
    return { nodes: view.nodes.filter((n) => (isDoc(n) ? docs.has(n.id) : ids.has(n.id))), edges, similar };
  }, [allEdges, byId, types, kinds, view, showSimilar]);

  const layout = useMemo(
    () => forceLayout(nodes.map((n) => n.id), [...edges.map((e) => [e.source, e.target] as [string, string]), ...similar.map((l) => [l.source, l.target] as [string, string])]),
    [nodes, edges, similar],
  );
  const pos = (id: string): Point => dragged[id] ?? layout.get(id) ?? { x: 0, y: 0 };

  // Voisins : entités et documents reliés, y compris par un lien de contenu.
  const neighbors = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const e of [...edges, ...similar]) {
      if (!m.has(e.source)) m.set(e.source, new Set());
      if (!m.has(e.target)) m.set(e.target, new Set());
      m.get(e.source)!.add(e.target);
      m.get(e.target)!.add(e.source);
    }
    return m;
  }, [edges, similar]);
  const visibles = useMemo(() => new Set(nodes.map((n) => n.id)), [nodes]);
  const degree = (id: string) => neighbors.get(id)?.size ?? 0;

  // Taille de la zone de dessin.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Nouveau placement (données ou filtres) : on oublie les nœuds déplacés à la main et on recadre.
  useEffect(() => {
    setDragged({});
    const cadre = fitTransform([...layout.values()], size.w, size.h);
    if (cadre) setT(cadre);
  }, [layout, size.w, size.h]);

  // Résultats du Reasoning Agent : mis en évidence et cadrés, une seule fois par nouvelle demande.
  // (Déclaré après le recadrage général : à l'arrivée sur l'onglet, c'est ce cadrage-ci qui l'emporte.)
  useEffect(() => {
    if (!spotlight?.length || applied.current === spotlight || !size.w) return;
    const points = spotlight.map((id) => layout.get(id)).filter((p): p is Point => !!p);
    if (points.length === 0) return;
    applied.current = spotlight;
    setSelected(null);
    setPinned(spotlight);
    const cadre = fitTransform(points, size.w, size.h);
    if (cadre) setT(cadre);
  }, [spotlight, layout, size.w, size.h]);

  // Ctrl (ou Cmd) + molette : zoom. La molette seule fait défiler la page, comme ailleurs.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setT((t) => zoomAround(t, e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.002)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const sel = selected && visibles.has(selected) ? selected : null; // nœud masqué par un filtre : plus sélectionné
  const visiblesEpingles = useMemo(() => pinned?.filter((id) => visibles.has(id)) ?? [], [pinned, visibles]);
  // Mise en évidence : le nœud choisi et ses voisins, sinon les nœuds épinglés par le Reasoning Agent.
  const focus = useMemo(
    () => (sel ? new Set([sel, ...(neighbors.get(sel) ?? [])]) : visiblesEpingles.length ? new Set(visiblesEpingles) : null),
    [sel, neighbors, visiblesEpingles],
  );

  // Sélection depuis la recherche ou le panneau : le nœud est centré.
  function select(id: string | null, center = false) {
    setSelected(id);
    if (!id || !center || !size.w) return;
    const p = pos(id);
    setT((t) => {
      const k = Math.max(t.k, 1);
      return { k, x: size.w / 2 - p.x * k, y: size.h / 2 - p.y * k };
    });
  }

  function fit() {
    const cadre = fitTransform(nodes.map((n) => pos(n.id)), size.w, size.h);
    if (cadre) setT(cadre);
  }

  // ---------- Gestes : déplacer la vue, déplacer un nœud, cliquer ----------

  function onBackgroundDown(e: ReactPointerEvent<SVGSVGElement>) {
    gesture.current = { kind: "pan", x0: e.clientX, y0: e.clientY, t0: t, moved: false };
    svgRef.current?.setPointerCapture(e.pointerId);
  }

  function onNodeDown(e: ReactPointerEvent<SVGGElement>, id: string) {
    e.stopPropagation();
    gesture.current = { kind: "node", id, x0: e.clientX, y0: e.clientY, moved: false };
    svgRef.current?.setPointerCapture(e.pointerId);
  }

  function onMove(e: ReactPointerEvent<SVGSVGElement>) {
    const g = gesture.current;
    if (!g) return;
    const dx = e.clientX - g.x0;
    const dy = e.clientY - g.y0;
    if (!g.moved && Math.hypot(dx, dy) < 4) return; // petit tremblement : reste un clic
    g.moved = true;
    if (g.kind === "pan") {
      setT({ ...g.t0, x: g.t0.x + dx, y: g.t0.y + dy });
    } else {
      const r = svgRef.current!.getBoundingClientRect();
      const p = { x: (e.clientX - r.left - t.x) / t.k, y: (e.clientY - r.top - t.y) / t.k };
      setDragged((d) => ({ ...d, [g.id]: p }));
    }
  }

  function onUp() {
    const g = gesture.current;
    gesture.current = null;
    if (!g || g.moved) return;
    if (g.kind === "node") select(g.id === sel ? null : g.id);
    else {
      setSelected(null);
      setPinned(null);
    }
  }

  // ---------- Recherche ----------

  const resultats = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return nodes
      .filter((n) => n.label.toLowerCase().includes(q))
      .sort((a, b) => Number(b.label.toLowerCase().startsWith(q)) - Number(a.label.toLowerCase().startsWith(q)) || (neighbors.get(b.id)?.size ?? 0) - (neighbors.get(a.id)?.size ?? 0))
      .slice(0, MAX_RESULTS);
  }, [query, nodes, neighbors]);

  function choose(id: string) {
    select(id, true);
    setQuery("");
  }

  // ---------- Dessin ----------

  // Libellés : à l'arrivée, seuls les nœuds importants sont nommés (les grappes de sources restent lisibles) ;
  // le reste apparaît en zoomant, au survol, ou pour le nœud choisi et ses voisins.
  const showLabel = (n: GraphNode) => {
    if (n.id === hovered || n.id === sel) return true;
    if (focus) return focus.has(n.id);
    if (isDoc(n)) return t.k >= ZOOM_DOCS || degree(n.id) >= 3;
    return t.k >= ZOOM_LABELS || degree(n.id) >= 3;
  };
  const radius = (n: GraphNode) => (isDoc(n) ? 7 + Math.min(6, Math.sqrt(degree(n.id))) : 4 + Math.min(6, 1.5 * Math.sqrt(degree(n.id))));
  // Nœuds mis en avant dessinés en dernier, donc au-dessus des autres.
  const ordre = focus ? [...nodes.filter((n) => !focus.has(n.id)), ...nodes.filter((n) => focus.has(n.id))] : nodes;

  const compteType = (ty: EntityType) => view.nodes.filter((n) => n.type === ty).length;
  const compteKind = (k: Kind) => view.nodes.filter((n) => isDoc(n) && kindOf(n) === k).length;

  return (
    <div className="@container mt-4">
      <div className="grid gap-4 @4xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className={`${card} min-w-0 p-4 sm:p-5`}>
          {/* En-tête : ce qui est affiché, et la recherche */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gray-800 dark:text-white/90">Graph explorer</p>
              <p className="mt-0.5 text-xs tabular-nums text-gray-500 dark:text-gray-400">
                {pluriel(nodes.length, "node")} · {pluriel(edges.length, "relation")} · {pluriel(similar.length, "content link")}
              </p>
            </div>
            <div className="relative w-full sm:w-72">
              <input
                className={`${inputPill} pl-11 transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && resultats[0]) choose(resultats[0].id);
                  if (e.key === "Escape") setQuery("");
                }}
                placeholder="Find a node…"
                aria-label="Find a node in the graph"
              />
              <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
              {query.trim() && (
                <ul className="fade-cell absolute z-10 mt-1 w-full overflow-hidden rounded-2xl border border-gray-100 bg-white py-1 shadow-theme-md dark:border-white/10 dark:bg-dark-secondary">
                  {resultats.length === 0 ? (
                    <li className="px-4 py-2 text-sm text-gray-500">No match</li>
                  ) : (
                    resultats.map((n) => (
                      <li key={n.id}>
                        <button type="button" onClick={() => choose(n.id)} className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-white/5">
                          <span className="size-2 shrink-0 rounded-full" style={{ background: colorOf(n) }} />
                          <span className="truncate">{n.label}</span>
                          <span className="ml-auto shrink-0 text-xs text-gray-400">{isDoc(n) ? "Document" : n.type}</span>
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              )}
            </div>
          </div>

          {/* Légende et filtres : un clic masque ou affiche une catégorie */}
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl bg-gray-50/80 p-2.5 dark:bg-white/[0.03]">
            <Grupo titre="Entities">
              {ENTITY_TYPES.map((ty) => (
                <Toggle
                  key={ty}
                  on={types.includes(ty)}
                  color={TYPE_COLOR[ty]}
                  label={ty}
                  count={compteType(ty)}
                  onClick={() => setTypes((l) => (l.includes(ty) ? l.filter((x) => x !== ty) : [...l, ty]))}
                />
              ))}
            </Grupo>
            <Grupo titre="Sources">
              {KINDS.map((k) => (
                <Toggle
                  key={k}
                  on={kinds.includes(k)}
                  color={KIND_COLOR[k]}
                  label={KIND_LABEL[k]}
                  count={compteKind(k)}
                  onClick={() => setKinds((l) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k]))}
                />
              ))}
            </Grupo>
            <Grupo titre="Links">
              <Toggle ligne on={showSimilar} color={SIMILAR_COLOR} label="Similar content" count={view.similar?.length ?? 0} onClick={() => setShowSimilar((v) => !v)} />
            </Grupo>
          </div>

          {/* Zone de dessin */}
          <div
            ref={boxRef}
            className="relative mt-4 h-[440px] overflow-hidden rounded-2xl border border-gray-100 bg-white bg-[radial-gradient(rgba(102,112,133,0.22)_1px,transparent_1px)] [background-size:18px_18px] sm:h-[580px] dark:border-white/5 dark:bg-dark-secondary dark:bg-[radial-gradient(rgba(255,255,255,0.07)_1px,transparent_1px)]"
          >
            {nodes.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
                <span className="inline-flex size-11 items-center justify-center rounded-xl bg-gray-100 text-gray-400 dark:bg-white/10">
                  <Icon name="search" className="size-5" />
                </span>
                <p className="text-sm text-gray-500 dark:text-gray-400">No node matches these filters. Turn a category back on in the legend above.</p>
              </div>
            ) : (
              // Dessin seulement dans le navigateur, une fois la zone mesurée : le placement peut
              // différer très légèrement entre le serveur et le navigateur (calcul en virgule flottante).
              size.w > 0 && (
                <svg
                  ref={svgRef}
                  width={size.w}
                  height={size.h}
                  className="cursor-grab touch-none select-none active:cursor-grabbing"
                  role="img"
                  aria-label={`Knowledge graph: ${nodes.length} nodes, ${edges.length} relations and ${similar.length} content links`}
                  onPointerDown={onBackgroundDown}
                  onPointerMove={onMove}
                  onPointerUp={onUp}
                  onPointerCancel={() => (gesture.current = null)}
                >
                  <g transform={`translate(${t.x} ${t.y}) scale(${t.k})`}>
                    {/* Liens de contenu entre sources : pointillés, plus épais quand le contenu est plus proche. */}
                    {similar.map((l) => {
                      const a = pos(l.source);
                      const b = pos(l.target);
                      const actif = focus !== null && (sel !== null ? l.source === sel || l.target === sel : focus.has(l.source) && focus.has(l.target));
                      return (
                        <line
                          key={`sim-${l.source}-${l.target}`}
                          x1={a.x}
                          y1={a.y}
                          x2={b.x}
                          y2={b.y}
                          stroke={SIMILAR_COLOR}
                          strokeDasharray="6 4"
                          strokeWidth={SIMILAR_WIDTH[l.level] * (actif ? 1.4 : 1)}
                          strokeOpacity={focus && !actif ? 0.15 : 0.85}
                          vectorEffect="non-scaling-stroke"
                        />
                      );
                    })}
                    {edges.map((e) => {
                      const a = pos(e.source);
                      const b = pos(e.target);
                      const actif = focus !== null && (sel !== null ? e.source === sel || e.target === sel : focus.has(e.source) && focus.has(e.target));
                      return (
                        <line
                          key={e.key}
                          x1={a.x}
                          y1={a.y}
                          x2={b.x}
                          y2={b.y}
                          stroke={actif ? "#7A5AF8" : undefined}
                          className={`transition-all duration-300 ${actif ? "" : "stroke-gray-300 dark:stroke-white/15"}`}
                          strokeWidth={(actif ? 2 : 1) * (1 + 0.5 * Math.log2(e.evidences.length))}
                          strokeOpacity={focus && !actif ? 0.25 : 1}
                          vectorEffect="non-scaling-stroke"
                        />
                      );
                    })}
                    {ordre.map((n) => {
                      const p = pos(n.id);
                      const r = radius(n);
                      const estompe = focus !== null && !focus.has(n.id);
                      const libelle = shorten(n.label, isDoc(n) && t.k < ZOOM_LABELS ? 20 : 28);
                      return (
                        <g
                          key={n.id}
                          transform={`translate(${p.x} ${p.y})`}
                          opacity={estompe ? 0.2 : 1}
                          className="cursor-pointer transition-opacity duration-300"
                          onPointerDown={(e) => onNodeDown(e, n.id)}
                          onPointerEnter={() => setHovered(n.id)}
                          onPointerLeave={() => setHovered((h) => (h === n.id ? null : h))}
                        >
                          <title>{`${n.label} · ${isDoc(n) ? KIND_SINGULAR[kindOf(n)] : n.type}`}</title>
                          {n.id === sel && <circle r={r + 5} fill="none" stroke="#7A5AF8" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
                          {isDoc(n) ? (
                            <rect x={-r} y={-r} width={2 * r} height={2 * r} rx={3} fill={colorOf(n)} className="stroke-white dark:stroke-dark-secondary" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                          ) : (
                            <circle r={r} fill={colorOf(n)} className="stroke-white dark:stroke-dark-secondary" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                          )}
                          {showLabel(n) && (
                            <text
                              x={r + 4 / t.k}
                              y={4 / t.k}
                              fontSize={11 / t.k}
                              strokeWidth={3 / t.k}
                              paintOrder="stroke"
                              className={`fill-gray-700 stroke-white dark:fill-gray-200 dark:stroke-dark-secondary ${n.id === sel ? "font-semibold" : ""}`}
                            >
                              {libelle}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </g>
                </svg>
              )
            )}

            {/* Commandes de zoom, regroupées dans un petit bloc */}
            <div className="absolute right-3 top-3 flex flex-col overflow-hidden rounded-xl border border-gray-200 bg-white/95 shadow-md backdrop-blur dark:border-white/10 dark:bg-dark-secondary/95">
              {(
                [
                  ["Zoom in", "+", 1.3],
                  ["Zoom out", "−", 1 / 1.3],
                ] as const
              ).map(([label, text, facteur]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setT((t) => zoomAround(t, size.w / 2, size.h / 2, facteur))}
                  aria-label={label}
                  title={label}
                  className="flex size-9 items-center justify-center text-lg text-gray-600 transition hover:bg-primary-50 hover:text-primary-600 dark:text-gray-300 dark:hover:bg-white/5"
                >
                  {text}
                </button>
              ))}
              <button
                type="button"
                onClick={fit}
                aria-label="Fit the graph"
                title="Fit the graph"
                className="flex size-9 items-center justify-center border-t border-gray-100 text-gray-600 transition hover:bg-primary-50 hover:text-primary-600 dark:border-white/10 dark:text-gray-300 dark:hover:bg-white/5"
              >
                <Icon name="target" className="size-4" />
              </button>
            </div>

            {/* Aide et niveau de zoom */}
            <div className="pointer-events-none absolute bottom-3 left-3 hidden items-center gap-2 rounded-full border border-gray-200 bg-white/90 px-3 py-1.5 text-[11px] text-gray-500 shadow-sm backdrop-blur sm:flex dark:border-white/10 dark:bg-dark-secondary/90 dark:text-gray-400">
              <span>Drag to move · Ctrl + scroll to zoom · Click a node for details</span>
              <span className="tabular-nums text-gray-400">{Math.round(t.k * 100)}%</span>
            </div>
          </div>
        </div>

        {/* Détails : à côté du graphe quand la zone est assez large, sinon dessous */}
        <div className={`${card} custom-scrollbar p-5 @4xl:max-h-[660px] @4xl:overflow-y-auto`}>
          <div key={sel ?? (visiblesEpingles.length ? "pinned" : "overview")} className="swap-in">
            <Details
              node={sel ? byId.get(sel) ?? null : null}
              nodes={nodes}
              edges={edges}
              similar={similar}
              byId={byId}
              neighbors={neighbors}
              onSelect={(id) => select(id, true)}
              onClear={() => setSelected(null)}
              pinned={visiblesEpingles}
              onClearPinned={() => setPinned(null)}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- Panneau de détails ----------

function NodeChip({ n, note, onSelect }: { n: GraphNode; note?: string; onSelect: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(n.id)}
      className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-gray-200 px-2.5 py-1 text-xs text-gray-700 transition hover:border-primary-300 hover:bg-primary-50/60 dark:border-white/10 dark:text-gray-300 dark:hover:bg-white/5"
    >
      <span className="size-2 shrink-0 rounded-full" style={{ background: colorOf(n) }} />
      <span className="truncate">{n.label}</span>
      {note && <span className="shrink-0 text-gray-400">{note}</span>}
    </button>
  );
}

function EvidenceList({ evidences }: { evidences: Evidence[] }) {
  return (
    <ul className="mt-2 space-y-2">
      {evidences.map((v, i) => (
        <li key={i}>
          <blockquote className="border-l-2 border-primary-200 pl-3 text-sm text-gray-600 dark:border-primary-500/40 dark:text-gray-300">« {v.phrase} »</blockquote>
          <p className="mt-0.5 pl-3 text-xs text-gray-400">
            {[v.location, v.date && `extracted ${v.date.slice(0, 10)}`].filter(Boolean).join(" · ")}
          </p>
        </li>
      ))}
    </ul>
  );
}

function Details({
  node,
  nodes,
  edges,
  similar,
  byId,
  neighbors,
  onSelect,
  onClear,
  pinned,
  onClearPinned,
}: {
  node: GraphNode | null;
  nodes: GraphNode[];
  edges: Edge[];
  similar: SimilarLink[];
  byId: Map<string, GraphNode>;
  neighbors: Map<string, Set<string>>;
  onSelect: (id: string) => void;
  onClear: () => void;
  pinned: string[];
  onClearPinned: () => void;
}) {
  // Nœuds mis en évidence par le Reasoning Agent, tant qu'aucun nœud n'est choisi.
  if (!node && pinned.length > 0) {
    return (
      <div>
        <div className="flex items-start justify-between gap-2">
          <div>
            <Badge tone="violet">Reasoning Agent</Badge>
            <h3 className="mt-2 text-sm font-semibold text-gray-800 dark:text-white/90">{pinned.length} highlighted node{pinned.length > 1 ? "s" : ""}</h3>
          </div>
          <button type="button" onClick={onClearPinned} aria-label="Clear the highlight" className="shrink-0 rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-white/10">
            <Icon name="x" className="size-4" />
          </button>
        </div>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">The nodes of the agent&apos;s answer. Click one to see its relations and sentences.</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {pinned.map((id) => byId.get(id) && <NodeChip key={id} n={byId.get(id)!} onSelect={onSelect} />)}
        </div>
      </div>
    );
  }
  // Aucun nœud choisi : vue d'ensemble et entités les plus reliées.
  if (!node) {
    const docs = nodes.filter(isDoc);
    const entites = nodes.filter((n) => !isDoc(n));
    const top = [...entites].sort((a, b) => (neighbors.get(b.id)?.size ?? 0) - (neighbors.get(a.id)?.size ?? 0)).slice(0, 10);
    return (
      <div>
        <h3 className="text-sm font-semibold text-gray-800 dark:text-white/90">Explore the graph</h3>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          {docs.length} documents ({docs.filter((d) => kindOf(d) === "paper").length} corpus articles, {docs.filter((d) => kindOf(d) === "source").length} of your sources), {entities(entites)} and {similar.length} content link{similar.length === 1 ? "" : "s"} between your sources.
        </p>
        <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">Click a document or an entity to see its relations and the exact sentences that support them.</p>
        {top.length > 0 && (
          <>
            <h4 className="mt-5 text-xs font-medium text-gray-700 dark:text-gray-300">Most connected entities</h4>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {top.map((n) => (
                <NodeChip key={n.id} n={n} note={`${neighbors.get(n.id)?.size ?? 0} docs`} onSelect={onSelect} />
              ))}
            </div>
          </>
        )}
      </div>
    );
  }

  const header = (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          {isDoc(node) ? <Badge tone="gray">{KIND_SINGULAR[kindOf(node)]}</Badge> : <Badge tone={TYPE_TONE[node.type as EntityType]}>{node.type}</Badge>}
          {node.domain && <span className="text-xs text-gray-400">{node.domain}</span>}
        </div>
        <h3 className="mt-2 break-words text-base font-semibold text-gray-800 dark:text-white/90">{node.label}</h3>
      </div>
      <button type="button" onClick={onClear} aria-label="Clear the selection" className="shrink-0 rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-white/10">
        <Icon name="x" className="size-4" />
      </button>
    </div>
  );

  // Document : ses entités, regroupées par type, chacune avec sa phrase.
  if (isDoc(node)) {
    const liens = edges.filter((e) => e.source === node.id);
    const lien = node.document_key ? documentHref(node.document_key) : null;
    return (
      <div>
        {header}
        {lien && (
          <p className="mt-1 text-xs">
            {lien.external ? (
              <a href={lien.href} target="_blank" rel="noopener noreferrer" className="text-primary-600 hover:underline dark:text-primary-300">
                Open on arXiv
              </a>
            ) : (
              <Link href={lien.href} className="text-primary-600 hover:underline dark:text-primary-300">
                Open the source
              </Link>
            )}
          </p>
        )}
        {liens.length > 0 ? (
          <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">{entities(liens.map((e) => byId.get(e.target)!).filter(Boolean))} validated in this document</p>
        ) : (
          <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">No validated entity yet: approve its proposals in the Review tab, or extract it with the Document Agent.</p>
        )}
        <RelatedSources node={node} similar={similar} edges={edges} byId={byId} onSelect={onSelect} />
        {ENTITY_TYPES.map((ty) => {
          const duType = liens.filter((e) => byId.get(e.target)?.type === ty);
          if (duType.length === 0) return null;
          return (
            <div key={ty} className="mt-4">
              <h4 className="text-xs font-medium text-gray-700 dark:text-gray-300">
                {ty === "Dataset" ? "Datasets" : `${ty}s`} ({duType.length})
              </h4>
              <ul className="mt-2 space-y-3">
                {duType.map((e) => (
                  <li key={e.key}>
                    <NodeChip n={byId.get(e.target)!} note={RELATION_LABEL[e.relation]} onSelect={onSelect} />
                    <EvidenceList evidences={e.evidences} />
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    );
  }

  // Entité : les documents qui la citent, avec leurs phrases, puis les entités souvent présentes avec elle.
  const liens = edges.filter((e) => e.target === node.id).sort((a, b) => b.evidences.length - a.evidences.length);
  const phrases = liens.reduce((s, e) => s + e.evidences.length, 0);
  const voisines = new Map<string, number>();
  for (const e of liens) {
    for (const autre of neighbors.get(e.source) ?? []) {
      if (autre !== node.id && byId.get(autre) && !isDoc(byId.get(autre)!)) voisines.set(autre, (voisines.get(autre) ?? 0) + 1);
    }
  }
  const ensemble = [...voisines.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  return (
    <div>
      {header}
      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
        Found in {liens.length} document{liens.length > 1 ? "s" : ""} · {phrases} supporting sentence{phrases > 1 ? "s" : ""}
      </p>
      <ul className="mt-4 space-y-4">
        {liens.map((e) => {
          const doc = byId.get(e.source)!;
          return (
            <li key={e.key}>
              <div className="flex flex-wrap items-center gap-1.5">
                <NodeChip n={doc} note={RELATION_LABEL[e.relation]} onSelect={onSelect} />
                {doc.document_key && (
                  <span className="text-xs">
                    <SourceLink documentKey={doc.document_key} title="open" />
                  </span>
                )}
              </div>
              <EvidenceList evidences={e.evidences} />
            </li>
          );
        })}
      </ul>
      {ensemble.length > 0 && (
        <>
          <h4 className="mt-5 text-xs font-medium text-gray-700 dark:text-gray-300">Often found with</h4>
          <p className="mt-0.5 text-xs text-gray-400">Entities that appear in the same documents.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {ensemble.map(([id, n]) => (
              <NodeChip key={id} n={byId.get(id)!} note={`${n} doc${n > 1 ? "s" : ""}`} onSelect={onSelect} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function RelatedSources({
  node,
  similar,
  edges,
  byId,
  onSelect,
}: {
  node: GraphNode;
  similar: SimilarLink[];
  edges: Edge[];
  byId: Map<string, GraphNode>;
  onSelect: (id: string) => void;
}) {
  const proches = similar.filter((l) => l.source === node.id || l.target === node.id).sort((a, b) => b.score - a.score);
  const propres = new Set(edges.filter((e) => e.source === node.id).map((e) => e.target));
  const partages = new Map<string, number>();
  for (const e of edges) {
    if (e.source !== node.id && propres.has(e.target)) partages.set(e.source, (partages.get(e.source) ?? 0) + 1);
  }
  if (proches.length === 0 && partages.size === 0) return null;
  return (
    <div className="mt-5 border-t border-gray-100 pt-4 dark:border-white/5">
      <h4 className="text-xs font-semibold text-gray-800 dark:text-white/90">Linked documents</h4>
      {proches.length > 0 && (
        <>
          <p className="mt-1 text-xs text-gray-400">Similar content, linked automatically from the closest passages of both sources. Read them before relying on the link.</p>
          <ul className="mt-3 space-y-4">
            {proches.map((l) => {
              const autre = l.source === node.id ? l.target : l.source;
              const [ici, ailleurs] = l.source === node.id ? [[l.passage_a, l.location_a], [l.passage_b, l.location_b]] : [[l.passage_b, l.location_b], [l.passage_a, l.location_a]];
              const n = byId.get(autre);
              if (!n) return null;
              return (
                <li key={autre}>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <NodeChip n={n} onSelect={onSelect} />
                    <Badge tone={SIMILAR_TONE[l.level]}>{l.level}</Badge>
                  </div>
                  <blockquote className="mt-2 line-clamp-4 border-l-2 border-sky-200 pl-3 text-xs text-gray-600 dark:border-sky-500/40 dark:text-gray-300" title={ici[0]}>
                    <span className="font-medium">Here{ici[1] ? ` (${ici[1]})` : ""}:</span> « {ici[0]} »
                  </blockquote>
                  <blockquote className="mt-1.5 line-clamp-4 border-l-2 border-sky-200 pl-3 text-xs text-gray-600 dark:border-sky-500/40 dark:text-gray-300" title={ailleurs[0]}>
                    <span className="font-medium">There{ailleurs[1] ? ` (${ailleurs[1]})` : ""}:</span> « {ailleurs[0]} »
                  </blockquote>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {partages.size > 0 && (
        <>
          <p className="mt-4 text-xs text-gray-400">Shared validated entities</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[...partages.entries()]
              .sort((a, b) => b[1] - a[1])
              .map(([id, n]) => byId.get(id) && <NodeChip key={id} n={byId.get(id)!} note={`${n} shared`} onSelect={onSelect} />)}
          </div>
        </>
      )}
    </div>
  );
}

// « 3 entities (2 methods, 1 dataset) »
function entities(liste: GraphNode[]): string {
  const parType = ENTITY_TYPES.map((ty) => [ty, liste.filter((n) => n.type === ty).length] as const).filter(([, n]) => n > 0);
  const detail = parType.map(([ty, n]) => `${n} ${ty.toLowerCase()}${n > 1 ? "s" : ""}`).join(", ");
  return `${liste.length} entit${liste.length > 1 ? "ies" : "y"}${detail ? ` (${detail})` : ""}`;
}
