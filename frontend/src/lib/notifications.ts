// Client API des notifications (phase 6) : liste, nombre de non lues, marquage comme lues.
import { request } from "./api";

export type NotificationItem = {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string;
  read: boolean;
  created_at: string;
};

export type NotificationList = { unread: number; items: NotificationItem[] };

export const notificationsApi = {
  list: () => request<NotificationList>("/me/notifications"),
  readOne: (id: string) => request<NotificationItem>(`/me/notifications/${id}/read`, { method: "POST" }),
  readAll: () => request<{ marked: number }>("/me/notifications/read-all", { method: "POST" }),
};
