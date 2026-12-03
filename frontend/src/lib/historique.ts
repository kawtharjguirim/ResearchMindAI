// Client API de l'historique de la personne connectée : questions, sources, projets et actions d'équipe.
import { request } from "./api";

export type HistoryType = "question" | "source" | "project" | "team" | "research";
export type AnswerStatus = "repondu" | "confiance_faible" | "hors_sujet";

export type HistoryItem = {
  id: string; // identifiant de l'entrée, par exemple « source-<id> »
  ref: string; // identifiant de l'objet lui-même (source, projet, question, action)
  type: HistoryType;
  title: string;
  detail: string;
  status: AnswerStatus | null; // statut de la réponse, pour les questions
  link: string | null; // page à ouvrir, quand elle existe encore
  pinned: boolean; // épinglée par la personne (seulement les sources)
  when: string; // date ISO (UTC)
};

export type HistoryRead = { items: HistoryItem[]; counts: Record<HistoryType | "all", number>; total: number };

export const historiqueApi = {
  get: () => request<HistoryRead>("/me/history"),
  pin: (entree: string) => request<void>(`/me/history/pins/${encodeURIComponent(entree)}`, { method: "PUT" }),
  unpin: (entree: string) => request<void>(`/me/history/pins/${encodeURIComponent(entree)}`, { method: "DELETE" }),
  // Titre personnel d'une question ou d'une action du journal (l'objet d'origine ne change pas).
  rename: (entree: string, titre: string) =>
    request<void>(`/me/history/entries/${encodeURIComponent(entree)}`, { method: "PATCH", body: JSON.stringify({ title: titre }) }),
  // Retrait d'une question ou d'une action du journal de l'historique (l'objet d'origine reste en place).
  hide: (entree: string) => request<void>(`/me/history/entries/${encodeURIComponent(entree)}`, { method: "DELETE" }),
};
