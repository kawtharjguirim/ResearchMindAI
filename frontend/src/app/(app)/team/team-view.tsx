"use client";

// Team space: key figures, the projects I manage (team shown in place), invitations to answer,
// projects shared with me, the project activity journal, and an explanation of the roles.
import Link from "next/link";
import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { CountUp } from "@/components/animated-amount";
import { Icon, type IconName } from "@/components/icons";
import { entree, useEntree } from "@/components/motion";
import { useToast } from "@/components/toast";
import { Badge, btnSmPrimary, btnSmSecondary, card } from "@/components/ui";
import { api, type Project } from "@/lib/api";
import { collaborationApi, ROLE_LABEL, type ActivityEvent, type Invitation, type Member, type ShareRole } from "@/lib/collaboration";
import { Avatar, MembersPanel } from "./members-panel";

// Light that follows the pointer over a card (CSS `.spot` in globals.css).
function spotlight(e: MouseEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
}

// "2 hours ago", "yesterday"…
const relative = typeof Intl !== "undefined" ? new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }) : null;
function ilYa(iso: string) {
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000;
  for (const [unit, size] of [["day", 86400], ["hour", 3600], ["minute", 60]] as const) {
    if (Math.abs(seconds) >= size) return relative?.format(Math.round(seconds / size), unit) ?? iso;
  }
  return relative?.format(0, "minute") ?? "now";
}

// Icon of an action in the journal, from its name.
function iconeAction(action: string): IconName {
  if (action.startsWith("member")) return "users";
  if (action.startsWith("invitation")) return "bell";
  if (action.startsWith("source")) return "library";
  if (action.startsWith("proposal")) return "target";
  return "clock";
}

const RIGHTS: Record<ShareRole | "owner", { label: string; text: string; can: string[]; cannot: string[] }> = {
  reader: {
    label: "Reader",
    text: "Follows the project without changing it.",
    can: ["Read the sources and the Research Twin", "Explore the shared Knowledge Graph"],
    cannot: ["Add sources", "Update the Research Twin", "Invite people"],
  },
  editor: {
    label: "Editor",
    text: "Builds the research together with the owner.",
    can: ["Everything a reader can do", "Add sources", "Update the Research Twin and the graph"],
    cannot: ["Invite people", "Change roles or remove members"],
  },
  owner: {
    label: "Owner",
    text: "Leads the project and its team.",
    can: ["Everything an editor can do", "Invite people and choose their roles", "Remove members"],
    cannot: [],
  },
};

function Squelette() {
  return (
    <div className="mt-4 space-y-3">
      {[0, 1].map((i) => (
        <div key={i} className="h-20 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/10" />
      ))}
    </div>
  );
}

function Vide({ texte }: { texte: ReactNode }) {
  return (
    <div className="fade-cell mt-4 rounded-2xl border border-dashed border-gray-200 p-6 text-center text-sm text-gray-500 dark:border-white/10 dark:text-gray-400">
      {texte}
    </div>
  );
}

// A key figure: it counts up to its value and lifts on hover.
function Indicateur({
  label,
  valeur,
  icone,
  couleur,
  index,
  href,
  pulse,
}: {
  label: string;
  valeur: number;
  icone: IconName;
  couleur: string;
  index: number;
  href?: string;
  pulse?: boolean;
}) {
  const contenu = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="inline-flex size-11 items-center justify-center rounded-xl text-white shadow-md" style={{ background: couleur }}>
          <Icon name={icone} className="size-5" />
        </span>
        {pulse && (
          <span className="relative mt-1 flex size-2.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-amber-400 opacity-75" />
            <span className="relative inline-flex size-2.5 rounded-full bg-amber-500" />
          </span>
        )}
      </div>
      <p className="mt-4 text-3xl font-semibold tabular-nums text-gray-800 dark:text-white/90">
        <CountUp value={valeur} />
      </p>
      <p className="text-sm text-gray-500 dark:text-gray-400">{label}</p>
    </>
  );
  const classes = `spot ${card} fade-cell relative block overflow-hidden p-5 transition duration-300 hover:-translate-y-1 hover:shadow-theme-lg`;
  return href ? (
    <Link href={href} onMouseMove={spotlight} className={classes} style={{ animationDelay: `${index * 80}ms` }}>
      {contenu}
    </Link>
  ) : (
    <div onMouseMove={spotlight} className={classes} style={{ animationDelay: `${index * 80}ms` }}>
      {contenu}
    </div>
  );
}

// Overlapping avatars of the members, with the total.
function PileAvatars({ membres }: { membres: Member[] | null }) {
  if (membres === null) return <span className="h-7 w-24 animate-pulse rounded-full bg-gray-100 dark:bg-white/10" />;
  const shown = membres.slice(0, 4);
  return (
    <div className="flex items-center gap-3">
      <div className="flex -space-x-2">
        {shown.map((m) => (
          <span key={m.id} className="rounded-full ring-2 ring-white dark:ring-dark-secondary">
            <Avatar email={m.email} taille="sm" statut={m.status} />
          </span>
        ))}
        {membres.length > shown.length && (
          <span className="inline-flex size-7 items-center justify-center rounded-full bg-gray-100 text-[10px] font-semibold text-gray-600 ring-2 ring-white dark:bg-white/10 dark:text-gray-300 dark:ring-dark-secondary">
            +{membres.length - shown.length}
          </span>
        )}
      </div>
      <span className="text-xs text-gray-500 dark:text-gray-400">
        <CountUp value={membres.length} /> {membres.length === 1 ? "person" : "people"}
      </span>
    </div>
  );
}

// The activity journal of a project: who did what, most recent first.
function Journal({ projectId }: { projectId: string }) {
  const [events, setEvents] = useState<ActivityEvent[] | null>(null);
  useEffect(() => {
    let vivant = true;
    collaborationApi
      .activity(projectId)
      .then((e) => vivant && setEvents(e))
      .catch(() => vivant && setEvents([]));
    return () => {
      vivant = false;
    };
  }, [projectId]);

  if (events === null) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-12 animate-pulse rounded-xl bg-gray-100 dark:bg-white/10" />
        ))}
      </div>
    );
  }
  if (events.length === 0) {
    return <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">No activity recorded yet.</p>;
  }
  return (
    <ol className="relative space-y-4">
      <span aria-hidden className="absolute bottom-2 left-[15px] top-2 w-px bg-gray-200 dark:bg-white/10" />
      {events.slice(0, 6).map((ev, i) => (
        <li key={ev.id} className="fade-cell relative flex gap-3" style={{ animationDelay: `${i * 60}ms` }}>
          <span className="relative z-10 inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-300">
            <Icon name={iconeAction(ev.action)} className="size-3.5" />
          </span>
          <div className="min-w-0 pt-0.5">
            <p className="text-sm text-gray-700 dark:text-gray-200">{ev.summary}</p>
            <p className="mt-0.5 text-xs text-gray-400">
              {ev.actor} · {ilYa(ev.created_at)}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

// A project I manage. Its team opens in place, with the journal next to it.
function ProjetGere({ projet, index }: { projet: Project; index: number }) {
  const [ouvert, setOuvert] = useState(false);
  const [deja, setDeja] = useState(false); // the panels load at the first opening
  const [membres, setMembres] = useState<Member[] | null>(null);

  useEffect(() => {
    let vivant = true;
    collaborationApi
      .members(projet.id)
      .then((m) => vivant && setMembres(m))
      .catch(() => vivant && setMembres([]));
    return () => {
      vivant = false;
    };
  }, [projet.id]);

  function basculer() {
    setOuvert((v) => !v);
    setDeja(true);
  }

  return (
    <li
      onMouseMove={spotlight}
      className={`spot fade-cell relative overflow-hidden rounded-[20px] border border-gray-200 bg-white p-5 shadow-theme-xs transition duration-300 hover:border-primary-200 hover:shadow-theme-lg dark:border-white/10 dark:bg-dark-secondary dark:hover:border-primary-500/40 ${
        ouvert ? "shadow-theme-lg" : ""
      }`}
      style={{ animationDelay: `${index * 70}ms` }}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary-500 to-violet-500 text-white shadow-md shadow-primary-500/25">
            <Icon name="folder" className="size-5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate font-semibold text-gray-800 dark:text-white/90">{projet.title}</p>
              <Badge tone="violet">Owner</Badge>
            </div>
            <div className="mt-1.5">
              <PileAvatars membres={membres} />
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          <Link href={`/research-twin?project=${projet.id}`} className={btnSmSecondary}>
            Open
          </Link>
          <button type="button" aria-expanded={ouvert} onClick={basculer} className={`${btnSmPrimary} gap-1.5`}>
            {ouvert ? "Close" : "Manage team"}
            <Icon name="chevronDown" className={`size-3.5 transition-transform duration-300 ${ouvert ? "rotate-180" : ""}`} />
          </button>
        </div>
      </div>

      <div className={`grid transition-[grid-template-rows] duration-500 ease-out motion-reduce:transition-none ${ouvert ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
        <div className="overflow-hidden">
          {deja && (
            <div className="mt-6 grid gap-8 border-t border-gray-100 pt-6 dark:border-white/5 xl:grid-cols-[1fr_280px]">
              <MembersPanel project={projet} onChange={setMembres} />
              <div>
                <p className="mb-4 text-sm font-semibold text-gray-800 dark:text-white/90">Recent activity</p>
                <Journal projectId={projet.id} />
              </div>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

// An invitation I received: answer without leaving the page. The row fades out after the answer.
function InvitationLigne({
  invitation,
  index,
  onTraitee,
}: {
  invitation: Invitation;
  index: number;
  onTraitee: (id: string, action: "accept" | "decline") => void;
}) {
  const toast = useToast();
  const entre = useEntree();
  const e = entree(entre, index);
  const [occupe, setOccupe] = useState(false);
  const [sortie, setSortie] = useState(false);

  async function repondre(action: "accept" | "decline") {
    setOccupe(true);
    try {
      if (action === "accept") {
        await collaborationApi.accept(invitation.id);
        toast(`You joined « ${invitation.project_title} » as ${ROLE_LABEL[invitation.role]}`);
      } else {
        await collaborationApi.decline(invitation.id);
        toast(`Invitation to « ${invitation.project_title} » declined`);
      }
      setSortie(true);
      window.setTimeout(() => onTraitee(invitation.id, action), 300);
    } catch (err) {
      toast((err as Error).message, false);
      setOccupe(false);
    }
  }

  return (
    <li
      onMouseMove={spotlight}
      className={`spot relative overflow-hidden rounded-2xl border border-gray-100 bg-white p-4 transition-all duration-300 ease-out motion-reduce:transition-none dark:border-white/5 dark:bg-white/[0.03] ${
        sortie ? "scale-95 opacity-0" : e.className
      }`}
      style={e.style}
    >
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
          <Icon name="bell" className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-gray-800 dark:text-white/90">{invitation.project_title}</p>
          <div className="mt-1">
            <Badge tone="blue">{ROLE_LABEL[invitation.role]}</Badge>
          </div>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <button type="button" disabled={occupe} onClick={() => repondre("accept")} className={`${btnSmPrimary} disabled:opacity-50`}>
          Accept
        </button>
        <button type="button" disabled={occupe} onClick={() => repondre("decline")} className={`${btnSmSecondary} disabled:opacity-50`}>
          Decline
        </button>
      </div>
    </li>
  );
}

// A project shared with me, with my role.
function PartageLigne({ projet, index }: { projet: Project; index: number }) {
  return (
    <li
      onMouseMove={spotlight}
      className={`spot fade-cell relative flex flex-wrap items-center justify-between gap-3 overflow-hidden rounded-2xl border border-gray-100 bg-white p-4 transition duration-300 hover:-translate-y-0.5 hover:shadow-theme-lg dark:border-white/5 dark:bg-white/[0.03]`}
      style={{ animationDelay: `${index * 60}ms` }}
    >
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-gray-800 dark:text-white/90">{projet.title}</p>
        <div className="mt-1">
          <Badge tone="blue">{ROLE_LABEL[projet.role as ShareRole]}</Badge>
        </div>
      </div>
      <Link href={`/research-twin?project=${projet.id}`} className={btnSmSecondary}>
        Open
      </Link>
    </li>
  );
}

// The three roles, one at a time: what each one can and cannot do.
function Roles() {
  const [choisi, setChoisi] = useState<ShareRole | "owner">("editor");
  const role = RIGHTS[choisi];
  return (
    <section className={`${card} p-5`}>
      <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">How roles work</h2>
      <div className="mt-4 grid grid-cols-3 gap-2 rounded-full bg-gray-100 p-1 dark:bg-white/5" role="group" aria-label="Choose a role">
        {(["reader", "editor", "owner"] as const).map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={choisi === r}
            onClick={() => setChoisi(r)}
            className={`h-8 rounded-full text-xs font-medium transition duration-300 ${
              choisi === r ? "bg-white text-gray-800 shadow-theme-xs dark:bg-white/15 dark:text-white" : "text-gray-500 hover:text-gray-800 dark:text-gray-400"
            }`}
          >
            {RIGHTS[r].label}
          </button>
        ))}
      </div>
      <div key={choisi} className="fade-cell mt-4">
        <p className="text-sm text-gray-500 dark:text-gray-400">{role.text}</p>
        <ul className="mt-3 space-y-2">
          {role.can.map((t) => (
            <li key={t} className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-200">
              <span className="mt-0.5 text-success-600 dark:text-[#6CE9A6]">
                <Icon name="check" className="size-4" />
              </span>
              {t}
            </li>
          ))}
          {role.cannot.map((t) => (
            <li key={t} className="flex items-start gap-2 text-sm text-gray-400 line-through dark:text-gray-500">
              <span className="mt-0.5">
                <Icon name="x" className="size-4" />
              </span>
              {t}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function TeamView() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [invitations, setInvitations] = useState<Invitation[] | null>(null);
  const [erreur, setErreur] = useState("");

  const charger = useCallback(async () => {
    try {
      setProjects(await api.listProjects());
      setErreur("");
    } catch (err) {
      setErreur((err as Error).message);
    }
  }, []);

  useEffect(() => {
    charger();
    collaborationApi.invitations().then(setInvitations).catch(() => setInvitations([]));
  }, [charger]);

  // A project without a role, or with the « owner » role, is mine: I can manage its team.
  const mesProjets = (projects ?? []).filter((p) => !p.role || p.role === "owner");
  const partages = (projects ?? []).filter((p) => p.role && p.role !== "owner");

  function invitationTraitee(id: string, action: "accept" | "decline") {
    setInvitations((liste) => (liste ?? []).filter((x) => x.id !== id));
    if (action === "accept") charger(); // a project was just joined: the list is refreshed
  }

  return (
    <div className="mx-auto max-w-[1200px] px-5 py-8 sm:px-8">
      <div className="mb-8">
        <h1 className="bg-gradient-to-r from-primary-600 via-violet-500 to-fuchsia-500 bg-clip-text text-3xl font-bold text-transparent dark:from-primary-300 dark:via-violet-300 dark:to-fuchsia-300">
          Team
        </h1>
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">Work together on your research projects.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Indicateur
          index={0}
          label="Invitations waiting"
          valeur={invitations?.length ?? 0}
          icone="bell"
          couleur="#F79009"
          href="/invitations"
          pulse={(invitations?.length ?? 0) > 0}
        />
        <Indicateur index={1} label="Projects you manage" valeur={mesProjets.length} icone="folder" couleur="#7a5af8" />
        <Indicateur index={2} label="Shared with you" valeur={partages.length} icone="users" couleur="#1C9EF6" />
      </div>

      {erreur && <p className="mt-6 text-sm text-error-500">{erreur}</p>}

      <div className="mt-10 grid items-start gap-8 lg:grid-cols-3">
        <section className="space-y-4 lg:col-span-2">
          <div>
            <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Projects you manage</h2>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Manage team shows the people and the activity of a project, in place.</p>
          </div>
          {projects === null ? (
            <Squelette />
          ) : mesProjets.length === 0 ? (
            <Vide
              texte={
                <>
                  You have no project yet.{" "}
                  <Link href="/projects" className="font-medium text-primary-600 hover:underline dark:text-primary-300">
                    Create one
                  </Link>{" "}
                  to invite collaborators.
                </>
              }
            />
          ) : (
            <ul className="space-y-4">
              {mesProjets.map((p, i) => (
                <ProjetGere key={p.id} projet={p} index={i} />
              ))}
            </ul>
          )}
        </section>

        <aside className="space-y-8">
          <section>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Invitations</h2>
              {invitations && invitations.length > 3 && (
                <Link href="/invitations" className="text-xs font-medium text-primary-600 hover:underline dark:text-primary-300">
                  See all {invitations.length}
                </Link>
              )}
            </div>
            {invitations === null ? (
              <Squelette />
            ) : invitations.length === 0 ? (
              <Vide texte="No pending invitation." />
            ) : (
              <ul className="mt-4 space-y-3">
                {invitations.slice(0, 3).map((inv, i) => (
                  <InvitationLigne key={inv.id} invitation={inv} index={i} onTraitee={invitationTraitee} />
                ))}
              </ul>
            )}
          </section>

          <section>
            <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Shared with you</h2>
            {projects === null ? (
              <Squelette />
            ) : partages.length === 0 ? (
              <Vide texte="No project is shared with you yet." />
            ) : (
              <ul className="mt-4 space-y-3">
                {partages.map((p, i) => (
                  <PartageLigne key={p.id} projet={p} index={i} />
                ))}
              </ul>
            )}
          </section>

          <Roles />
        </aside>
      </div>
    </div>
  );
}
