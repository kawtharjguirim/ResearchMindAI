"use client";

// Invitations reçues : accepter ou refuser. Le lien de l'email mène ici.
import Link from "next/link";
import { useEffect, useState } from "react";
import { useToast } from "@/components/toast";
import { Badge, btnPrimary, btnSecondary, card } from "@/components/ui";
import { collaborationApi, ROLE_LABEL, type Invitation } from "@/lib/collaboration";

function dateCourte(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function InvitationsView() {
  const toast = useToast();
  const [items, setItems] = useState<Invitation[] | null>(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [joined, setJoined] = useState<Record<string, Invitation>>({});

  useEffect(() => {
    collaborationApi
      .invitations()
      .then(setItems)
      .catch((err) => setError((err as Error).message));
  }, []);

  async function repondre(inv: Invitation, action: "accept" | "decline") {
    setBusyId(inv.id);
    try {
      if (action === "accept") {
        await collaborationApi.accept(inv.id);
        setJoined((j) => ({ ...j, [inv.id]: inv }));
        setItems((l) => (l ?? []).filter((x) => x.id !== inv.id));
        toast(`You joined « ${inv.project_title} » as ${ROLE_LABEL[inv.role]}`);
      } else {
        await collaborationApi.decline(inv.id);
        toast(`Invitation to « ${inv.project_title} » declined`);
        setItems((l) => (l ?? []).filter((x) => x.id !== inv.id));
      }
    } catch (err) {
      toast((err as Error).message, false);
    } finally {
      setBusyId("");
    }
  }

  return (
    <div className="mx-auto max-w-[800px] px-5 py-8 sm:px-8">
      <Link href="/projects" className="text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400">
        ← My projects
      </Link>
      <h1 className="mt-4 text-2xl font-semibold text-gray-800 dark:text-white/90">Project invitations</h1>
      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
        Invitations are sent to the email address you signed in with. Accepting gives you access to the project's Research Twin and sources.
      </p>

      {error ? (
        <p className="mt-6 text-sm text-error-500">{error}</p>
      ) : items === null ? (
        <div className="mt-6 h-24 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/10" />
      ) : items.length === 0 && Object.keys(joined).length === 0 ? (
        <p className={`${card} mt-6 p-6 text-sm text-gray-500 dark:text-gray-400`}>No pending invitation.</p>
      ) : (
        <ul className="mt-6 space-y-4">
          {items.map((inv) => (
            <li key={inv.id} className={`${card} flex flex-wrap items-center justify-between gap-4 p-5`}>
              <div className="min-w-0">
                <p className="truncate text-base font-semibold text-gray-800 dark:text-white/90">{inv.project_title}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Badge tone="blue">{ROLE_LABEL[inv.role]}</Badge>
                  <span className="text-xs text-gray-500 dark:text-gray-400">Invited on {dateCourte(inv.invited_at)}</span>
                </div>
              </div>
              <div className="flex gap-2">
                <button type="button" disabled={busyId === inv.id} onClick={() => repondre(inv, "accept")} className={`${btnPrimary} h-10 px-4 disabled:opacity-50`}>
                  Accept
                </button>
                <button type="button" disabled={busyId === inv.id} onClick={() => repondre(inv, "decline")} className={`${btnSecondary} h-10 px-4 disabled:opacity-50`}>
                  Decline
                </button>
              </div>
            </li>
          ))}
          {Object.values(joined).map((inv) => (
            <li key={`joined-${inv.id}`} className={`${card} flex flex-wrap items-center justify-between gap-4 p-5`}>
              <div className="min-w-0">
                <p className="truncate text-base font-semibold text-gray-800 dark:text-white/90">{inv.project_title}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Badge tone="green">Joined as {ROLE_LABEL[inv.role]}</Badge>
                </div>
              </div>
              <Link href={`/research-twin?project=${inv.project_id}`} className={btnSecondary}>
                Open the project
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
