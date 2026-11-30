"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";

type Role = "reader" | "editor" | "owner";

const ROLE_LABEL: Record<Role, string> = { reader: "Reader", editor: "Editor", owner: "Owner" };
const ROLE_TEXT: Record<Role, string> = {
  reader: "Reads and explores. Suited to a supervisor or a reviewer.",
  editor: "Contributes. Adds sources and keeps the research up to date.",
  owner: "Leads. Manages the project and the people in it.",
};
// Lowest role that can do each action, as enforced by the backend.
const RANK: Record<Role, number> = { reader: 1, editor: 2, owner: 3 };
const PERMISSIONS: [string, Role][] = [
  ["Read the sources and the Research Twin", "reader"],
  ["Explore the shared Knowledge Graph", "reader"],
  ["Add sources to the project", "editor"],
  ["Update the Research Twin and the graph", "editor"],
  ["Invite members and manage their roles", "owner"],
];

// Illustrative members and activity, to show what the project view looks like.
const MEMBERS: [string, string, Role][] = [
  ["AM", "You", "owner"],
  ["SL", "Colleague", "editor"],
  ["JR", "Colleague", "reader"],
];
const ACTIVITY = ["SL added Benali et al. (2023) as a source", "AM updated the Research Twin: methods", "JR opened the Knowledge Graph"];

const PILL: Record<Role, string> = {
  owner: "bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-300",
  editor: "bg-[#EEF2FF] text-[#4E6EFF] dark:bg-[#4E6EFF]/15",
  reader: "bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300",
};

/** Choose a role to see what it allows. The project panel on the right reflects the same choice. */
export function TeamShowcase() {
  const [role, setRole] = useState<Role>("editor");

  return (
    <section id="team" className="bg-white py-24 dark:bg-dark-primary">
      <div className="mx-auto grid max-w-[1100px] items-center gap-12 px-5 md:grid-cols-2">
        <div data-reveal>
          <p className="text-sm font-semibold uppercase tracking-wider text-primary-500">Team</p>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-gray-800 dark:text-white/90 md:text-[40px] md:leading-[48px]">
            Work on one project, as a team
          </h2>
          <p className="mt-4 text-base leading-relaxed text-gray-500 dark:text-gray-400">
            Invite colleagues by email and give each one the access they need. Everyone works on the same sources, the same Research Twin and
            the same Knowledge Graph.
          </p>

          <div className="mt-8 inline-flex rounded-full bg-gray-100 p-1.5 dark:bg-white/5" role="group" aria-label="Choose a role">
            {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={role === r}
                onClick={() => setRole(r)}
                className={`h-10 rounded-full px-5 text-sm font-medium transition ${
                  role === r
                    ? "bg-white text-gray-800 shadow-theme-xs dark:bg-white/15 dark:text-white"
                    : "text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-white"
                }`}
              >
                {ROLE_LABEL[r]}
              </button>
            ))}
          </div>
          <p className="mt-4 text-sm text-gray-500 dark:text-gray-400">{ROLE_TEXT[role]}</p>

          <ul key={role} className="mt-6 space-y-3">
            {PERMISSIONS.map(([label, min], i) => {
              const ok = RANK[role] >= RANK[min];
              return (
                <li
                  key={label}
                  className={`pop-in flex items-center gap-3 text-sm ${
                    ok ? "text-gray-700 dark:text-gray-200" : "text-gray-400 line-through dark:text-gray-500"
                  }`}
                  style={{ animationDelay: `${i * 70}ms` }}
                >
                  <span
                    className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full ${
                      ok ? "bg-success-50 text-success-600 dark:bg-success-600/15" : "bg-gray-100 text-gray-400 dark:bg-white/5"
                    }`}
                  >
                    <Icon name={ok ? "check" : "x"} className="size-3.5" />
                  </span>
                  {label}
                </li>
              );
            })}
          </ul>
        </div>

        <div
          data-reveal
          style={{ transitionDelay: "120ms" }}
          className="rounded-[28px] border border-gray-200 bg-white p-6 shadow-theme-lg dark:border-white/10 dark:bg-dark-secondary"
        >
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-gray-800 dark:text-white/90">Project members</p>
            <span className="text-xs text-gray-400">Illustrative</span>
          </div>
          <ul className="mt-4 space-y-2.5">
            {MEMBERS.map(([initials, name, r]) => (
              <li key={initials} className="flex items-center gap-3 rounded-2xl bg-gray-50 px-4 py-3 dark:bg-white/5">
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary-500 to-violet-500 text-xs font-bold text-white">
                  {initials}
                </span>
                <span className="flex-1 text-sm text-gray-700 dark:text-gray-200">{name}</span>
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${PILL[r]}`}>{ROLE_LABEL[r]}</span>
              </li>
            ))}
            <li className="flex items-center gap-3 rounded-2xl border border-dashed border-primary-300 px-4 py-3 text-sm text-primary-600 dark:text-primary-300">
              <span className="size-2 shrink-0 animate-pulse rounded-full bg-primary-500" />
              Invitation sent by email as {ROLE_LABEL[role].toLowerCase()}
            </li>
          </ul>

          <p className="mt-6 text-xs font-semibold uppercase tracking-wider text-gray-400">Recent activity</p>
          <ul className="mt-3 space-y-2.5">
            {ACTIVITY.map((line, i) => (
              <li
                key={line}
                className="trace-line flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300"
                style={{ animationDelay: `${0.2 + i * 0.5}s` }}
              >
                <span className="size-2 shrink-0 rounded-full bg-primary-400" />
                {line}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
