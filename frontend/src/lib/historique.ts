// Client API de l'historique de la personne connectée : questions, sources, projets et actions d'équipe.
import { request } from "./api";

export type HistoryType = "question" | "source" | "project" | "team" | "research";
export type AnswerStatus = "repondu" | "confiance_faible" | "hors_sujet";

export type HistoryItem = {
  id: string;
  type: HistoryType;
  title: string;
  detail: string;
  status: AnswerStatus | null; // statut de la réponse, pour les questions
  link: string | null; // page à ouvrir, quand elle existe encore
  when: string; // date ISO (UTC)
};

export type HistoryRead = { items: HistoryItem[]; counts: Record<HistoryType | "all", number>; total: number };

export const historiqueApi = {
  get: () => request<HistoryRead>("/me/history"),
};
