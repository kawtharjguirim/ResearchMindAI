import type { IconName } from "@/components/icons";
import { request } from "./api";

export type ActivityType = "project" | "source" | "question" | "team" | "research";
// The three views of the activity chart: day, week and year.
export type Range = "day" | "week" | "year";

// Label, period compared with the previous one (in words), and the unit of one bar.
export const RANGES: { key: Range; label: string; words: string; unit: "day" | "week" | "month" }[] = [
  { key: "day", label: "Day", words: "30 days", unit: "day" },
  { key: "week", label: "Week", words: "12 weeks", unit: "week" },
  { key: "year", label: "Year", words: "year", unit: "month" },
];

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
export type Trend = { current: number; previous: number; change: number };

export type Dashboard = {
  range: Range;
  year: number;
  years: { year: number; total: number }[];
  series: Bucket[];
  trends: Record<ActivityType | "all", Trend>;
  last_activity: string | null;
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
  get: (options: { range?: Range; year?: number } = {}) => {
    const query = new URLSearchParams({ tz_offset: String(new Date().getTimezoneOffset()) });
    if (options.range) query.set("range", options.range);
    if (options.year) query.set("year", String(options.year));
    return request<Dashboard>(`/me/dashboard?${query.toString()}`);
  },
};
