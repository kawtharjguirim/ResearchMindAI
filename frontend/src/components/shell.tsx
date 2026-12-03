"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { Logo } from "./logo";
import { NotificationsBell } from "./notifications-bell";
import { ThemeButton } from "./theme";
import { PlanWidget } from "./plan-widget";

// Ordre du menu : Dashboard, My projects, Sources, Research assistant, Research Twin, Knowledge Graph,
// History, Team, Plan & billing. Library, absente de cet ordre, reste accessible en dernier, suivie des
// réglages du profil.
const NAV: [string, string, IconName][] = [
  ["/dashboard", "Dashboard", "bar"],
  ["/projects", "My projects", "folder"],
  ["/sources", "Sources", "library"],
  ["/assistant", "Research assistant", "chat"],
  ["/research-twin", "Research Twin", "layers"],
  ["/knowledge-graph", "Knowledge Graph", "network"],
  ["/historique", "History", "clock"],
  ["/team", "Team", "users"],
  ["/billing", "Plan & billing", "shield"],
  ["/papers", "Library", "book"],
  ["/profile", "Profile & settings", "user"],
];

export type ShellUser = { email: string | null; name: string | null };

function initials(user: ShellUser) {
  const base = user.name || user.email || "?";
  const parts = base.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export function Shell({ user, children }: { user: ShellUser; children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [pathname]);

  // Pastille qui glisse vers l'entrée active : sa position est mesurée sur le lien correspondant.
  const liens = useRef<Partial<Record<string, HTMLAnchorElement | null>>>({});
  const [indicateur, setIndicateur] = useState<{ top: number; height: number } | null>(null);

  useEffect(() => {
    function mesure() {
      const actif = NAV.find(([href]) => pathname === href || pathname.startsWith(`${href}/`))?.[0];
      const el = actif ? liens.current[actif] : null;
      setIndicateur(el ? { top: el.offsetTop, height: el.offsetHeight } : null);
    }
    mesure();
    window.addEventListener("resize", mesure);
    return () => window.removeEventListener("resize", mesure);
  }, [pathname]);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-gray-50 dark:bg-dark-primary">
      <header className="z-50 flex h-[65px] shrink-0 items-center border-b border-gray-100 bg-white px-4 dark:border-gray-800 dark:bg-dark-primary sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <button type="button" onClick={() => setOpen((o) => !o)} className="rounded-md p-1 text-gray-500 lg:hidden" aria-label="Menu">
            <Icon name={open ? "x" : "menu"} className="size-6" />
          </button>
          <Logo />
        </div>
        <div className="flex items-center gap-3">
          <ThemeButton />
          <NotificationsBell />
          <Link
            href="/profile"
            title="Profile and settings"
            aria-label="Profile and settings"
            aria-current={pathname === "/profile" ? "page" : undefined}
            className={`inline-flex size-11 items-center justify-center rounded-full bg-primary-100 text-sm font-semibold text-primary-700 transition hover:scale-105 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primary-300/40 dark:bg-primary-500/20 dark:text-primary-200 ${
              pathname === "/profile" ? "ring-2 ring-primary-400" : ""
            }`}
          >
            {initials(user)}
          </Link>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <aside
          className={`z-40 flex w-[280px] shrink-0 flex-col border-r border-gray-100 bg-white transition-transform duration-300 dark:border-gray-800 dark:bg-dark-primary max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:top-[65px] ${
            open ? "translate-x-0" : "max-lg:-translate-x-full"
          }`}
        >
          <div className="custom-scrollbar flex flex-1 flex-col justify-between overflow-y-auto">
            <div className="px-4 py-6">
              <h2 className="fade-cell px-2 text-xs font-medium tracking-wider text-gray-400">My workspace</h2>
              <nav className="relative mt-3 flex flex-col gap-1" aria-label="Main navigation">
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 rounded-full bg-gray-100 shadow-sm transition-all duration-300 ease-out dark:bg-white/10"
                  style={{ top: indicateur?.top ?? 0, height: indicateur?.height ?? 0, opacity: indicateur ? 1 : 0 }}
                />
                {NAV.map(([href, label, icon], i) => {
                  const on = pathname === href || pathname.startsWith(`${href}/`);
                  return (
                    <Link
                      key={href}
                      ref={(el) => {
                        liens.current[href] = el;
                      }}
                      href={href}
                      aria-current={on ? "page" : undefined}
                      className={`group fade-cell relative z-10 flex h-11 items-center gap-3 rounded-full px-4 text-sm font-medium transition-all duration-300 ease-out focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primary-300/40 motion-reduce:transition-none ${
                        on
                          ? "text-gray-800 dark:text-white/90"
                          : "text-gray-500 hover:translate-x-1 hover:text-gray-800 dark:text-gray-400 dark:hover:text-white/90"
                      }`}
                      style={{ animationDelay: `${i * 50}ms` }}
                    >
                      <Icon
                        name={icon}
                        className={`size-5 shrink-0 transition-transform duration-300 ease-out group-hover:-rotate-6 group-hover:scale-110 ${on ? "text-primary-500" : ""}`}
                      />
                      <span className="min-w-0 flex-1 truncate">{label}</span>
                      {on && (
                        <span aria-hidden className="relative flex size-2 shrink-0">
                          <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary-400 opacity-60" />
                          <span className="relative inline-flex size-2 rounded-full bg-primary-500" />
                        </span>
                      )}
                    </Link>
                  );
                })}
              </nav>
            </div>
            <div className="px-4 pb-6">
              <PlanWidget />
            </div>
          </div>
        </aside>
        {open && (
          <div onClick={() => setOpen(false)} className="fixed inset-0 top-[65px] z-30 bg-gray-800/60 backdrop-blur-sm lg:hidden" />
        )}
        <main id="main" className="custom-scrollbar min-w-0 flex-1 overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
