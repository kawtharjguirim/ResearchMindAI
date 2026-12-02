import type { IconName } from "@/components/icons";
import { request } from "./api";

export type ActivityType = "project" | "source" | "question" | "team" | "research";
export type Period = "day" | "week" | "year";

export const TYPES: ActivityType[] = ["project", "source", "question", "team", "research"];

// Colour and icon of each kind of activity, used by the charts, the legend and the feed.
export const TYPE_META: Record<ActivityType, { label: string; color: string; icon: IconName }> = {
  project: { label: "Projects", color: "#7a5af8", icon: "folder" },
  source: { label: "Sources", color: "#1C9EF6", icon: "library" },
  question: { label: "Questions", color: "#f472b6", icon: "chat" },
  team: { label: "Team", color: "#12b76a", icon: "users" },
  research: { label: "Research", color: "#F79009", icon: "target" },
};

export type Bucket = { start: string; total: number; by_type: Record<ActivityType, number> };

export type Dashboard = {
  year: number;
  years: { year: number; total: number }[];
  totals: Record<ActivityType | "all", number>;
  year_totals: Record<ActivityType | "all", number>;
  days: Bucket[];
  weeks: Bucket[];
  months: Bucket[];
  heatmap: { date: string; total: number }[];
  streak: number;
  active_days: number;
  best_day: { date: string; total: number } | null;
  recent: { type: ActivityType; label: string; when: string }[];
};

export const dashboardApi = {
  // The browser's offset lets the server count days in the user's own timezone.
  get: (year?: number) => {
    const query = new URLSearchParams({ tz_offset: String(new Date().getTimezoneOffset()) });
    if (year) query.set("year", String(year));
    return request<Dashboard>(`/me/dashboard?${query.toString()}`);
  },
};
