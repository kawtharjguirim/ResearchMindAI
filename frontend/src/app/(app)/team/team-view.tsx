"use client";

// Espace équipe : chiffres animés, projets que je gère (équipe dépliable sur place), invitations
// à traiter directement, et projets partagés avec moi.
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons";
import { CompteurAnime, entree, useEntree } from "@/components/motion";
import { useToast } from "@/components/toast";
import { Badge, btnSmPrimary, btnSmSecondary, card } from "@/components/ui";
import { api, type Project } from "@/lib/api";
import { collaborationApi, ROLE_LABEL, type Invitation, type ShareRole } from "@/lib/collaboration";
import { MembersPanel } from "./members-panel";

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
    <div className="mt-4 rounded-2xl border border-dashed border-gray-200 p-6 text-center text-sm text-gray-500 dark:border-white/10 dark:text-gray-400">
      {texte}
    </div>
  );
}

// Un chiffre clé : il monte jusqu'à sa valeur, et la carte se soulève au survol.
function Indicateur({ label, valeur, icone, index, href }: { label: string; valeur: number; icone: IconName; index: number; href?: string }) {
  const entre = useEntree();
  const e = entree(entre, index);
  const contenu = (
    <>
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</p>
        <Icon name={icone} className="size-4 text-primary-500" />
      </div>
      <p className="mt-2 text-3xl font-semibold text-gray-800 dark:text-white/90">
        <CompteurAnime valeur={valeur} />
      </p>
    </>
  );
  const classes = `${card} block p-5 transition-all duration-500 ease-out hover:-translate-y-0.5 hover:shadow-lg motion-reduce:transition-none ${e.className}`;
  return href ? (
    <Link href={href} className={classes} style={e.style}>
      {contenu}
    </Link>
  ) : (
    <div className={classes} style={e.style}>
      {contenu}
    </div>
  );
}

// Un projet que je gère. « Manage team » déplie la liste des membres sur place, sans fenêtre.
function ProjetGere({ projet, index }: { projet: Project; index: number }) {
  const entre = useEntree();
  const e = entree(entre, index);
  const [ouvert, setOuvert] = useState(false);
  const [deja, setDeja] = useState(false); // le panneau n'est chargé qu'à la première ouverture

  function basculer() {
    setOuvert((v) => !v);
    setDeja(true);
  }

  return (
    <li className={`${card} overflow-hidden p-5 transition-all duration-500 ease-out motion-reduce:transition-none ${e.className}`} style={e.style}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-300">
            <Icon name="folder" className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="truncate font-semibold text-gray-800 dark:text-white/90">{projet.title}</p>
            <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
              {ouvert ? "Who can read or edit this project" : "Invite people and choose their role"}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Link href={`/research-twin?project=${projet.id}`} className={btnSmSecondary}>
            Open
          </Link>
          <button type="button" aria-expanded={ouvert} onClick={basculer} className={btnSmPrimary}>
            {ouvert ? "Close" : "Manage team"}
          </button>
        </div>
      </div>
      <div className={`grid transition-[grid-template-rows] duration-500 ease-out motion-reduce:transition-none ${ouvert ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
        <div className="overflow-hidden">
          <div className="mt-5 border-t border-gray-100 pt-5 dark:border-white/5">{deja && <MembersPanel project={projet} />}</div>
        </div>
      </div>
    </li>
  );
}

// Une invitation reçue : répondre sans quitter la page. La ligne s'efface après la réponse.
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
      className={`rounded-2xl border border-gray-100 bg-white p-4 transition-all duration-300 ease-out motion-reduce:transition-none dark:border-white/5 dark:bg-white/[0.03] ${
        sortie ? "scale-95 opacity-0" : e.className
      }`}
      style={e.style}
    >
      <p className="truncate text-sm font-semibold text-gray-800 dark:text-white/90">{invitation.project_title}</p>
      <div className="mt-1">
        <Badge tone="blue">{ROLE_LABEL[invitation.role]}</Badge>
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

// Un projet partagé avec moi, avec mon rôle.
function PartageLigne({ projet, index }: { projet: Project; index: number }) {
  const entre = useEntree();
  const e = entree(entre, index);
  return (
    <li
      className={`${card} flex flex-wrap items-center justify-between gap-3 p-4 transition-all duration-500 ease-out hover:-translate-y-0.5 hover:shadow-lg motion-reduce:transition-none ${e.className}`}
      style={e.style}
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

  // Un projet sans rôle, ou de rôle « owner », est à moi : je peux gérer son équipe.
  const mesProjets = (projects ?? []).filter((p) => !p.role || p.role === "owner");
  const partages = (projects ?? []).filter((p) => p.role && p.role !== "owner");

  function invitationTraitee(id: string, action: "accept" | "decline") {
    setInvitations((liste) => (liste ?? []).filter((x) => x.id !== id));
    if (action === "accept") charger(); // un projet vient d'être rejoint : la liste se met à jour
  }

  return (
    <div className="mx-auto max-w-[1200px] px-5 py-8 sm:px-8">
      <header>
        <h1 className="text-2xl font-semibold text-gray-800 dark:text-white/90">Team</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Invite people to your projects, see who can do what, and find the projects shared with you.
        </p>
      </header>

      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <Indicateur index={0} label="Invitations waiting" valeur={invitations?.length ?? 0} icone="bell" href="/invitations" />
        <Indicateur index={1} label="Projects you manage" valeur={mesProjets.length} icone="folder" />
        <Indicateur index={2} label="Shared with you" valeur={partages.length} icone="users" />
      </div>

      {erreur && <p className="mt-6 text-sm text-error-500">{erreur}</p>}

      <div className="mt-10 grid gap-8 lg:grid-cols-3">
        <section className="lg:col-span-2">
          <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Projects you manage</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Expand a project to see its people and change their role.</p>
          {projects === null ? (
            <Squelette />
          ) : mesProjets.length === 0 ? (
            <Vide
              texte={
                <>
                  You have no project yet.{" "}
                  <Link href="/projects" className="text-primary-600 hover:underline dark:text-primary-300">
                    Create one
                  </Link>{" "}
                  to invite collaborators.
                </>
              }
            />
          ) : (
            <ul className="mt-4 space-y-4">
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
        </aside>
      </div>
    </div>
  );
}
