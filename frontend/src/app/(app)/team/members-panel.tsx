"use client";

// Gestion des membres d'un projet : inviter par email, changer un rôle, retirer une personne.
// Utilisé dans la page Team (dépliée sur chaque projet) et dans la fenêtre de partage.
import { useEffect, useState, type FormEvent } from "react";
import { FormError } from "@/components/auth-panel";
import { entree, useEntree } from "@/components/motion";
import { useToast } from "@/components/toast";
import { Badge, btnPrimary, btnSmSecondary, inputPill } from "@/components/ui";
import type { Project } from "@/lib/api";
import { collaborationApi, ROLE_LABEL, type Member, type ShareRole } from "@/lib/collaboration";

const PALETTE = [
  "from-primary-400 to-primary-600",
  "from-emerald-400 to-teal-600",
  "from-amber-400 to-orange-500",
  "from-sky-400 to-blue-600",
  "from-fuchsia-400 to-purple-600",
];

// Deux premières lettres de l'email (« jean.dupont@… » donne « JD »).
export function initiales(email: string): string {
  const base = email.split("@")[0] ?? "";
  const morceaux = base.split(/[._+-]+/).filter(Boolean);
  const lettres = morceaux.length > 1 ? `${morceaux[0][0]}${morceaux[1][0]}` : base.slice(0, 2);
  return lettres.toUpperCase() || "?";
}

// Couleur stable pour une même personne, d'après son email.
function couleur(email: string): string {
  let somme = 0;
  for (const c of email) somme = (somme * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[somme % PALETTE.length];
}

export function Avatar({ email, taille = "md" }: { email: string; taille?: "sm" | "md" }) {
  const dimension = taille === "sm" ? "size-7 text-[10px]" : "size-9 text-xs";
  return (
    <span
      aria-hidden
      className={`inline-flex ${dimension} shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${couleur(email)} font-semibold text-white shadow-sm`}
    >
      {initiales(email)}
    </span>
  );
}

function LigneMembre({
  membre,
  index,
  onRole,
  onRetirer,
}: {
  membre: Member;
  index: number;
  onRole: (role: ShareRole) => void;
  onRetirer: () => void;
}) {
  const entre = useEntree();
  const e = entree(entre, index);
  return (
    <li
      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-100 bg-white p-3 transition-all duration-500 ease-out hover:-translate-y-0.5 hover:border-primary-200 hover:shadow-md motion-reduce:transition-none dark:border-white/5 dark:bg-white/[0.03] dark:hover:border-primary-500/40 ${e.className}`}
      style={e.style}
    >
      <div className="flex min-w-0 items-center gap-3">
        <Avatar email={membre.email} />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-gray-800 dark:text-white/90">{membre.email}</p>
          <div className="mt-1">
            <Badge tone={membre.status === "active" ? "green" : "orange"}>{membre.status === "active" ? "Active" : "Pending"}</Badge>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <select
          value={membre.role}
          onChange={(ev) => onRole(ev.target.value as ShareRole)}
          aria-label={`Role of ${membre.email}`}
          className={`${inputPill} h-9 w-32`}
        >
          <option value="editor">{ROLE_LABEL.editor}</option>
          <option value="reader">{ROLE_LABEL.reader}</option>
        </select>
        <button type="button" onClick={onRetirer} className={`${btnSmSecondary} transition-colors hover:text-error-500`}>
          {membre.status === "pending" ? "Cancel" : "Remove"}
        </button>
      </div>
    </li>
  );
}

export function MembersPanel({ project }: { project: Project }) {
  const toast = useToast();
  const [membres, setMembres] = useState<Member[] | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<ShareRole>("editor");
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState("");
  const [avis, setAvis] = useState<{ ok: boolean; texte: string } | null>(null);

  useEffect(() => {
    collaborationApi.members(project.id).then(setMembres).catch((err) => setErreur((err as Error).message));
  }, [project.id]);

  async function inviter(e: FormEvent) {
    e.preventDefault();
    setErreur("");
    setAvis(null);
    setOccupe(true);
    try {
      const cree = await collaborationApi.invite(project.id, email.trim(), role);
      setMembres((liste) => [...(liste ?? []), cree]);
      setEmail("");
      // Sans SMTP configuré, l'invitation existe mais aucun email ne part : on le dit.
      setAvis(
        cree.courriel_configure
          ? { ok: true, texte: `Invitation created. The email to ${cree.email} is on its way.` }
          : { ok: false, texte: "Invitation created, but no email was sent: the server's SMTP settings are not configured." },
      );
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setOccupe(false);
    }
  }

  async function changerRole(m: Member, nouveau: ShareRole) {
    try {
      const maj = await collaborationApi.changeRole(project.id, m.id, nouveau);
      setMembres((liste) => (liste ?? []).map((x) => (x.id === m.id ? { ...x, role: maj.role } : x)));
    } catch (err) {
      toast((err as Error).message, false);
    }
  }

  async function retirer(m: Member) {
    const texte = m.status === "pending" ? `Cancel the invitation to ${m.email}?` : `Remove ${m.email} from this project?`;
    if (!window.confirm(texte)) return;
    try {
      await collaborationApi.remove(project.id, m.id);
      setMembres((liste) => (liste ?? []).filter((x) => x.id !== m.id));
    } catch (err) {
      toast((err as Error).message, false);
    }
  }

  return (
    <div className="space-y-5">
      <form onSubmit={inviter} className="rounded-2xl bg-gray-50 p-4 dark:bg-white/5">
        <p className="text-sm font-medium text-gray-800 dark:text-white/90">Invite someone</p>
        <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">They sign in with this email address to accept.</p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="email"
            required
            value={email}
            onChange={(ev) => setEmail(ev.target.value)}
            placeholder="colleague@example.com"
            aria-label="Email address"
            className={`${inputPill} h-10 flex-1`}
          />
          <select value={role} onChange={(ev) => setRole(ev.target.value as ShareRole)} aria-label="Role" className={`${inputPill} h-10 sm:w-36`}>
            <option value="editor">Editor</option>
            <option value="reader">Reader</option>
          </select>
          <button type="submit" disabled={occupe || !email.trim()} className={`${btnPrimary} h-10 shrink-0 disabled:opacity-50`}>
            {occupe ? "Sending…" : "Invite"}
          </button>
        </div>
      </form>

      {erreur && <FormError message={erreur} />}
      {avis && (
        <p
          className={`rounded-xl px-4 py-3 text-sm ${
            avis.ok
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
              : "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
          }`}
        >
          {avis.texte}
        </p>
      )}

      <div>
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold text-gray-800 dark:text-white/90">People</p>
          <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600 dark:bg-white/10 dark:text-gray-300">
            {membres?.length ?? 0}
          </span>
        </div>
        {membres === null ? (
          <div className="mt-3 space-y-2">
            <div className="h-16 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/10" />
          </div>
        ) : membres.length === 0 ? (
          <div className="mt-3 rounded-2xl border border-dashed border-gray-200 p-5 text-center text-sm text-gray-500 dark:border-white/10 dark:text-gray-400">
            Nobody yet. Invite a colleague above.
          </div>
        ) : (
          <ul className="mt-3 space-y-2">
            {membres.map((m, i) => (
              <LigneMembre
                key={m.id}
                membre={m}
                index={i}
                onRole={(nouveau) => changerRole(m, nouveau)}
                onRetirer={() => retirer(m)}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
