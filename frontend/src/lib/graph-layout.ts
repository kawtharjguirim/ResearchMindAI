// Placement des nœuds d'un graphe par forces (Fruchterman-Reingold) : les nœuds liés se
// rapprochent, les autres se repoussent. Le calcul est déterministe (positions de départ tirées
// des identifiants) : le même graphe s'affiche toujours de la même façon.

export type Point = { x: number; y: number };

const LONGUEUR = 60; // distance visée entre deux nœuds liés
const GRAVITE = 0.02; // rappel vers le centre, pour garder les composantes isolées près du reste
const PORTEE_REPULSION = 8 * LONGUEUR; // au-delà, la répulsion est négligée (calcul plus rapide)
const DISTANCE_MINIMALE = 40; // aucun nœud plus près d'un autre : les plus gros font environ 26 de large, plus la place du nom
const PASSES_COLLISION = 30;

// Nombre entre 0 et 1 tiré d'un texte (FNV-1a), pour des positions de départ stables.
function hash(texte: string): number {
  let h = 2166136261;
  for (let i = 0; i < texte.length; i++) {
    h ^= texte.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

export function forceLayout(ids: string[], liens: [string, string][]): Map<string, Point> {
  const n = ids.length;
  const position = new Map<string, Point>();
  if (n === 0) return position;
  if (n === 1) return position.set(ids[0], { x: 0, y: 0 });

  const index = new Map(ids.map((id, i) => [id, i]));
  const aretes = liens
    .map(([a, b]) => [index.get(a), index.get(b)] as const)
    .filter((e): e is readonly [number, number] => e[0] !== undefined && e[1] !== undefined && e[0] !== e[1]);

  const rayon = LONGUEUR * Math.sqrt(n);
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  ids.forEach((id, i) => {
    const angle = hash(id) * 2 * Math.PI;
    const r = rayon * Math.sqrt(hash(`${id}#r`));
    x[i] = r * Math.cos(angle);
    y[i] = r * Math.sin(angle);
  });

  // Moins d'itérations pour un grand graphe : la répulsion coûte n² par itération.
  const iterations = Math.max(60, Math.min(300, Math.floor(3e7 / (n * n))));
  const k2 = LONGUEUR * LONGUEUR;
  const portee2 = PORTEE_REPULSION * PORTEE_REPULSION;
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);
  const temperature0 = rayon / 3;

  for (let it = 0; it < iterations; it++) {
    dx.fill(0);
    dy.fill(0);
    // Répulsion entre toutes les paires proches : k² / d.
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let ex = x[i] - x[j];
        let ey = y[i] - y[j];
        let d2 = ex * ex + ey * ey;
        if (d2 > portee2) continue;
        if (d2 < 0.01) {
          // Deux nœuds superposés : on les écarte dans une direction tirée de leurs indices.
          ex = Math.cos(i + j);
          ey = Math.sin(i + j);
          d2 = 1;
        }
        const f = k2 / d2;
        dx[i] += ex * f;
        dy[i] += ey * f;
        dx[j] -= ex * f;
        dy[j] -= ey * f;
      }
    }
    // Attraction le long des liens : d² / k.
    for (const [a, b] of aretes) {
      const ex = x[a] - x[b];
      const ey = y[a] - y[b];
      const f = Math.sqrt(ex * ex + ey * ey) / LONGUEUR;
      dx[a] -= ex * f;
      dy[a] -= ey * f;
      dx[b] += ex * f;
      dy[b] += ey * f;
    }
    // Gravité, puis déplacement borné par la température, qui baisse à chaque itération.
    const temperature = temperature0 * (1 - it / iterations) + 1;
    for (let i = 0; i < n; i++) {
      dx[i] -= x[i] * GRAVITE * LONGUEUR;
      dy[i] -= y[i] * GRAVITE * LONGUEUR;
      const longueur = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]);
      if (longueur > 0) {
        const pas = Math.min(longueur, temperature) / longueur;
        x[i] += dx[i] * pas;
        y[i] += dy[i] * pas;
      }
    }
  }

  // Les nœuds qui partagent beaucoup de voisins restent parfois collés : on les écarte jusqu'à
  // la distance minimale, en déplaçant chacun de la moitié du chevauchement.
  for (let passe = 0; passe < PASSES_COLLISION; passe++) {
    let bouge = false;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const ex = x[i] - x[j];
        const ey = y[i] - y[j];
        const d = Math.sqrt(ex * ex + ey * ey);
        if (d >= DISTANCE_MINIMALE) continue;
        const [ux, uy] = d > 1e-6 ? [ex / d, ey / d] : [Math.cos(i + j), Math.sin(i + j)];
        const demi = (DISTANCE_MINIMALE - d) / 2;
        x[i] += ux * demi;
        y[i] += uy * demi;
        x[j] -= ux * demi;
        y[j] -= uy * demi;
        bouge = true;
      }
    }
    if (!bouge) break;
  }

  ids.forEach((id, i) => position.set(id, { x: x[i], y: y[i] }));
  return position;
}
