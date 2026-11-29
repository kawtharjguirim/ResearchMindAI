// Client API du partage de projet : membres, invitations par email et rôles (phase 4).
import { request } from "./api";

export type ShareRole = "editor" | "reader";

export type Member = {
  id: string;
  email: string;
  role: ShareRole;
  status: "pending" | "active";
  invited_at: string;
};

// Réponse à une invitation : courriel_configure indique si le serveur peut envoyer l'email.
export type InvitedMember = Member & { courriel_configure: boolean };

export type Invitation = {
  id: string;
  project_id: string;
  project_title: string;
  role: ShareRole;
  invited_at: string;
};

// Journal du projet : qui a fait quoi (phase 5). actor : email de l'auteur, ou « A member ».
export type ActivityEvent = {
  id: string;
  actor: string;
  action: string;
  summary: string;
  created_at: string;
};

export const ROLE_LABEL: Record<ShareRole, string> = { editor: "Editor", reader: "Reader" };

export const collaborationApi = {
  members: (projectId: string) => request<Member[]>(`/projects/${projectId}/members`),
  invite: (projectId: string, email: string, role: ShareRole) =>
    request<InvitedMember>(`/projects/${projectId}/members`, { method: "POST", body: JSON.stringify({ email, role }) }),
  changeRole: (projectId: string, memberId: string, role: ShareRole) =>
    request<Member>(`/projects/${projectId}/members/${memberId}`, { method: "PATCH", body: JSON.stringify({ role }) }),
  remove: (projectId: string, memberId: string) => request<void>(`/projects/${projectId}/members/${memberId}`, { method: "DELETE" }),
  invitations: () => request<Invitation[]>("/me/invitations"),
  accept: (invitationId: string) => request<Invitation>(`/me/invitations/${invitationId}/accept`, { method: "POST" }),
  decline: (invitationId: string) => request<void>(`/me/invitations/${invitationId}/decline`, { method: "POST" }),
  activity: (projectId: string) => request<ActivityEvent[]>(`/projects/${projectId}/activity`),
};
