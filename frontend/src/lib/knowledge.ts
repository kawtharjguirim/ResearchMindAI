// Client API du graphe de connaissances : statistiques, extraction, propositions et vue du graphe.
import { request } from "./api";

export type EntityType = "Method" | "Dataset" | "Result" | "Concept";
export type Verification = "VERIFIED" | "NEEDS_REVIEW" | "REJECTED";
export type ProposalStatus = "pending" | "approved" | "rejected";
export type JobStatus = "queued" | "running" | "done" | "failed";

export type GraphStats = { noeuds: Record<string, number>; relations: Record<string, number> };

export type Proposal = {
  id: string;
  document_key: string; // corpus:<arXiv id> ou source:<uuid>
  document_title: string;
  entity_type: EntityType;
  name: string;
  excerpt: string; // phrase exacte du passage
  location: string; // « p. 3 », « § 2 »…
  verification_status: Verification;
  status: ProposalStatus;
  extraction_date: string;
  decided_at: string | null;
};

export type Job = {
  id: string;
  kind: "source" | "corpus" | "twin" | "links";
  target: string;
  status: JobStatus;
  progress: number;
  total: number;
  message: string;
  created_at: string;
  updated_at: string;
};

// domain : discipline d'un article du corpus ; date : date d'extraction de la relation (ISO).
// source_type : type d'une source importée (pdf, video, web, figure, personal).
export type GraphNode = { id: string; type: "Document" | EntityType; label: string; document_key?: string; domain?: string; source_type?: string };
export type GraphEdge = { source: string; target: string; relation: string; phrase: string; location: string; document_key: string; date?: string };
// Lien automatique entre deux sources au contenu proche, avec les deux passages qui le justifient.
export type SimilarLink = {
  source: string;
  target: string;
  score: number;
  level: "very close" | "close" | "related";
  passage_a: string;
  location_a: string;
  passage_b: string;
  location_b: string;
};
// similar : liens de contenu entre sources ; links_stale : les sources ont changé depuis le dernier calcul.
export type GraphView = { nodes: GraphNode[]; edges: GraphEdge[]; similar?: SimilarLink[]; links_stale?: boolean };

export const ENTITY_TYPES: EntityType[] = ["Method", "Dataset", "Result", "Concept"];

// ---------- Reasoning Agent ----------

export type ReasonIntent = "overview" | "related" | "connection" | "similar" | "top" | "gaps";
export type ReasonRequest = { question?: string; intent?: ReasonIntent; entities?: string[]; entity_type?: EntityType | "Document" };
export type ReasonNode = { id: string; label: string; type: string };
// Relation validée document → entité, avec les phrases exactes qui la justifient.
export type EvidenceLink = {
  document_id: string;
  document_title: string;
  document_key: string;
  entity_id: string;
  entity: string;
  entity_type: string;
  relation: string;
  evidences: { phrase: string; location: string }[];
};
export type ReasonItem = { label: string; node_ids: string[]; count: number; note: string; links: EvidenceLink[] };
export type ReasonResponse = {
  question: string;
  intent: ReasonIntent | null;
  understood_by: "form" | "rules" | "llm" | "none";
  entities: ReasonNode[];
  target_type: string | null;
  status: "answered" | "no_result" | "not_understood" | "empty_graph";
  answer: string;
  items: ReasonItem[];
  steps: string[];
  spotlight: string[];
  suggestions: ReasonNode[];
};

// Lien vers le document d'origine d'une proposition ou d'une relation.
export function documentHref(documentKey: string): { href: string; external: boolean } | null {
  if (documentKey.startsWith("source:")) return { href: `/sources/${documentKey.slice(7)}`, external: false };
  if (documentKey.startsWith("corpus:")) return { href: `https://arxiv.org/abs/${documentKey.slice(7)}`, external: true };
  return null;
}

// Portée du graphe : sans projet, le graphe personnel ; avec un projet, son graphe partagé (?project=).
const avecProjet = (chemin: string, projet?: string) => (projet ? `${chemin}${chemin.includes("?") ? "&" : "?"}project=${projet}` : chemin);

export const knowledgeApi = {
  stats: () => request<GraphStats>("/knowledge-graph"),
  view: (limit = 300, projet?: string) => request<GraphView>(avecProjet(`/knowledge-graph/view?limit=${limit}`, projet)),
  extractSource: (sourceId: string) => request<Job>(`/knowledge/extract/source/${sourceId}`, { method: "POST" }),
  extractCorpus: (limit: number) => request<Job>(`/knowledge/extract/corpus?limit=${limit}`, { method: "POST" }),
  job: (id: string) => request<Job>(`/knowledge/jobs/${id}`),
  proposals: (status: ProposalStatus = "pending", projet?: string) => request<Proposal[]>(avecProjet(`/knowledge/proposals?status=${status}`, projet)),
  approve: (id: string) => request<Proposal>(`/knowledge/proposals/${id}/approve`, { method: "POST" }),
  reject: (id: string) => request<Proposal>(`/knowledge/proposals/${id}/reject`, { method: "POST" }),
  history: (projet?: string) => request<Proposal[]>(avecProjet("/knowledge/history", projet)),
  approveVerified: (projet?: string) => request<{ approved: number }>(avecProjet("/knowledge/proposals/approve-verified", projet), { method: "POST" }),
  computeLinks: (projet?: string) => request<Job>(avecProjet("/knowledge-graph/links", projet), { method: "POST" }),
  reason: (body: ReasonRequest, projet?: string) => request<ReasonResponse>(avecProjet("/knowledge-graph/reason", projet), { method: "POST", body: JSON.stringify(body) }),
  critic: (projet?: string) => request<CriticReport>(avecProjet("/knowledge-graph/critic", projet)),
  decide: (body: CriticDecide, projet?: string) => request<CriticDecision>(avecProjet("/knowledge-graph/critic/decide", projet), { method: "POST", body: JSON.stringify(body) }),
  criticHistory: (projet?: string) => request<CriticDecision[]>(avecProjet("/knowledge-graph/critic/history", projet)),
};

// ---------- Critic Agent ----------

export type IssueKind = "contradiction" | "duplicate" | "type_conflict" | "weak_evidence";
export type CriticAction = "merge" | "remove" | "dismiss";
export type CriticIssue = {
  key: string;
  kind: IssueKind;
  title: string;
  explanation: string;
  nodes: { id: string; label: string; type: string; documents: number }[];
  links: EvidenceLink[];
  actions: CriticAction[];
  suggested_keep: string | null;
  target: { document_id: string; entity_id: string; location: string } | null;
};
export type CriticReport = { counts: Record<IssueKind, number>; issues: CriticIssue[]; total: number; steps: string[] };
export type CriticDecide = { key: string; action: CriticAction; keep?: string };
export type CriticDecision = { key: string; kind: IssueKind; decision: "merged" | "removed" | "dismissed"; summary: string; created_at: string | null };
