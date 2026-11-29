"use client";

// Espace équipe : invitations reçues, projets que je gère (je peux inviter), et projets partagés avec moi.
import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge, btnPrimary, btnSmSecondary, card } from "@/components/ui";
import { api, type Project } from "@/lib/api";
import { collaborationApi, ROLE_LABEL, type Invitation, type ShareRole } from "@/lib/collaboration";
import { ShareModal } from "../projects/share-modal";

function Skeleton() {
  return <div className="mt-3 h-16 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/10" />;
}

export function TeamView() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [invitations, setInvitations] = useState<Invitation[] | null>(null);
  const [error, setError] = useState("");
  const [sharing, setSharing] = useState<Project | null>(null);

  useEffect(() => {
    api.listProjects().then(setProjects).catch((err) => setError((err as Error).message));
    collaborationApi.invitations().then(setInvitations).catch(() => setInvitations([]));
  }, []);

  // Un projet sans rôle, ou dont le rôle est « owner », est à moi : je peux gérer son équipe.
  const mesProjets = (projects ?? []).filter((p) => !p.role || p.role === "owner");
  const partages = (projects ?? []).filter((p) => p.role && p.role !== "owner");

  return (
    <>
      <div className="mx-auto max-w-[1000px] px-5 py-8 sm:px-8">
        <h1 className="text-2xl font-semibold text-gray-800 dark:text-white/90">Team</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Invite people to your projects, and find the projects shared with you.
        </p>

        {error && <p className="mt-6 text-sm text-error-500">{error}</p>}

        <section className="mt-8">
          <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Invitations</h2>
          {invitations === null ? (
            <Skeleton />
          ) : invitations.length === 0 ? (
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">No pending invitation.</p>
          ) : (
            <div className={`${card} mt-3 flex flex-wrap items-center justify-between gap-3 p-5`}>
              <p className="text-sm text-gray-700 dark:text-gray-300">
                You have {invitations.length} project invitation{invitations.length > 1 ? "s" : ""} waiting.
              </p>
              <Link href="/invitations" className={btnPrimary}>
                Review invitations
              </Link>
            </div>
          )}
        </section>

        <section className="mt-8">
          <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Projects you manage</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Invite collaborators, and choose who can edit or only read.</p>
          {projects === null ? (
            <Skeleton />
          ) : mesProjets.length === 0 ? (
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              You have no project yet.{" "}
              <Link href="/projects" className="text-primary-600 hover:underline dark:text-primary-300">
                Create one
              </Link>{" "}
              to invite collaborators.
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {mesProjets.map((p) => (
                <li key={p.id} className={`${card} flex flex-wrap items-center justify-between gap-3 p-5`}>
                  <p className="min-w-0 truncate text-sm font-semibold text-gray-800 dark:text-white/90">{p.title}</p>
                  <button type="button" onClick={() => setSharing(p)} className={btnSmSecondary}>
                    Manage team
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-8">
          <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Shared with you</h2>
          {projects === null ? (
            <Skeleton />
          ) : partages.length === 0 ? (
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">No project is shared with you yet.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {partages.map((p) => (
                <li key={p.id} className={`${card} flex flex-wrap items-center justify-between gap-3 p-5`}>
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-semibold text-gray-800 dark:text-white/90">{p.title}</p>
                    <Badge tone="blue">{ROLE_LABEL[p.role as ShareRole]}</Badge>
                  </div>
                  <Link href={`/research-twin?project=${p.id}`} className={btnSmSecondary}>
                    Open
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {sharing && <ShareModal project={sharing} onClose={() => setSharing(null)} />}
    </>
  );
}
