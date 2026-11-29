// Client API du Research Twin d'un projet.
import { request, type ProjectStatus } from "./api";
import type { Job } from "./knowledge";

export type Section = "objective" | "hypothesis" | "method" | "dataset" | "experiment" | "result" | "limitation" | "gap";

export type SourceRef = { document_key: string; document_title: string; location: string; excerpt: string };

export type TwinItem = {
  id: string;
  section: Section;
  title: string;
  description: string;
  status: string;
  progress: number;
  details: Record<string, string>;
  sources: SourceRef[];
  origin: "manual" | "suggestion" | "assistant";
  created_at: string;
  updated_at: string;
};

export type Twin = {
  project_id: string;
  role: string; // owner, editor ou reader : un lecteur consulte le Research Twin sans le modifier
  title: string;
  problem: string;
  research_question: string;
  status: ProjectStatus;
  progress: number;
  description: string;
  related_questions: string[];
  context: string;
  challenges: string;
  main_objective: string;
  created_at: string;
  updated_at: string;
  counts: { sources: number; objectives: number; hypotheses: number; experiments: number; pending_suggestions: number };
  items: TwinItem[];
};

export type TwinUpdate = Partial<
  Pick<Twin, "title" | "problem" | "research_question" | "status" | "progress" | "description" | "related_questions" | "context" | "challenges" | "main_objective">
>;

export type ItemInput = {
  section: Section;
  title: string;
  description?: string;
  status?: string;
  progress?: number;
  details?: Record<string, string>;
  sources?: SourceRef[];
};

export type Suggestion = {
  id: string;
  section: Section;
  title: string;
  description: string;
  document_key: string;
  document_title: string;
  location: string;
  excerpt: string;
  verification_status: "VERIFIED" | "NEEDS_REVIEW";
  status: "pending" | "accepted" | "rejected";
  created_at: string;
  decided_at: string | null;
};

// actor : email de l'auteur du changement, ou « A member » s'il n'est pas connu.
export type HistoryEvent = { id: string; action: string; section: string; summary: string; created_at: string; actor?: string };

// Citation d'une réponse de l'assistant : nouvel élément (section et titre) ou preuve jointe à un élément (item_id).
export type AnswerToTwin = {
  source_id: string;
  excerpt: string;
  location?: string;
  item_id?: string;
  section?: Section;
  title?: string;
  description?: string;
};

export const SECTION_LABELS: Record<Section, string> = {
  objective: "Objective",
  hypothesis: "Hypothesis",
  method: "Method",
  dataset: "Dataset",
  experiment: "Experiment",
  result: "Result",
  limitation: "Limitation",
  gap: "Research gap",
};

// Statuts autorisés par section (le premier est la valeur par défaut), comme dans le backend.
export const STATUSES: Partial<Record<Section, string[]>> = {
  objective: ["not_started", "in_progress", "achieved"],
  hypothesis: ["proposed", "supported", "rejected", "needs_review"],
  experiment: ["planned", "running", "completed"],
  gap: ["open", "explored"],
};

const base = (projectId: string) => `/projects/${projectId}/twin`;

export const twinApi = {
  get: (projectId: string) => request<Twin>(base(projectId)),
  update: (projectId: string, body: TwinUpdate) => request<Twin>(base(projectId), { method: "PATCH", body: JSON.stringify(body) }),
  addItem: (projectId: string, body: ItemInput) => request<TwinItem>(`${base(projectId)}/items`, { method: "POST", body: JSON.stringify(body) }),
  updateItem: (projectId: string, id: string, body: Partial<Omit<ItemInput, "section">>) =>
    request<TwinItem>(`${base(projectId)}/items/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteItem: (projectId: string, id: string) => request<void>(`${base(projectId)}/items/${id}`, { method: "DELETE" }),
  addFromAnswer: (projectId: string, body: AnswerToTwin) =>
    request<TwinItem>(`${base(projectId)}/items/from-answer`, { method: "POST", body: JSON.stringify(body) }),
  generate: (projectId: string) => request<Job>(`${base(projectId)}/suggestions/generate`, { method: "POST" }),
  suggestions: (projectId: string) => request<Suggestion[]>(`${base(projectId)}/suggestions`),
  accept: (projectId: string, id: string, edits?: { title?: string; description?: string; section?: Section }) =>
    request<TwinItem>(`${base(projectId)}/suggestions/${id}/accept`, { method: "POST", body: JSON.stringify(edits ?? {}) }),
  reject: (projectId: string, id: string) => request<Suggestion>(`${base(projectId)}/suggestions/${id}/reject`, { method: "POST" }),
  history: (projectId: string) => request<HistoryEvent[]>(`${base(projectId)}/history`),
};
