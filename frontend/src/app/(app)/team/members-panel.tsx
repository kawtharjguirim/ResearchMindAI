"use client";

// Members of a project: invite by email with a role switch, change roles, and remove people with an exit animation.
// Used on the Team page (under each project) and in the share window.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { FormError } from "@/components/auth-panel";
import { Icon } from "@/components/icons";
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

const ROLE_HELP: Record<ShareRole, string> = {
  editor: "Can add sources and update the Research Twin.",
  reader: "Can read the sources and the Research Twin.",
};

// Two first letters of the email (« jean.dupont@… » gives « JD »).
export function initiales(email: string): string {
  const base = email.split("@")[0] ?? "";
  const morceaux = base.split(/[._+-]+/).filter(Boolean);
  const lettres = morceaux.length > 1 ? `${morceaux[0][0]}${morceaux[1][0]}` : base.slice(0, 2);
  return lettres.toUpperCase() || "?";
}

// Stable colour for the same person, computed from the email.
function couleur(email: string): string {
  let somme = 0;
  for (const c of email) somme = (somme * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[somme % PALETTE.length];
}

// Coloured initials. A ring shows whether the person has joined (green) or is still invited (amber).
export function Avatar({ email, taille = "md", statut }: { email: string; taille?: "sm" | "md"; statut?: Member["status"] }) {
  const dimension = taille === "sm" ? "size-7 text-[10px]" : "size-9 text-xs";
  const anneau = statut === "active" ? "ring-2 ring-success-500" : statut === "pending" ? "ring-2 ring-amber-400" : "";
  return (
    <span
      aria-hidden
      className={`inline-flex ${dimension} shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${couleur(email)} font-semibold text-white shadow-sm ${anneau}`}
    >
      {initiales(email)}
    </span>
  );
}

// Two roles side by side, with a sliding highlight.
function RoleSwitch({ value, onChange }: { value: ShareRole; onChange: (r: ShareRole) => void }) {
  const roles: ShareRole[] = ["editor", "reader"];
  const index = roles.indexOf(value);
  return (
    <div className="relative grid grid-cols-2 rounded-full bg-white p-1 shadow-theme-xs dark:bg-white/10" role="radiogroup" aria-label="Role">
      <span
        aria-hidden
        className="absolute bottom-1 top-1 rounded-full bg-primary-500 shadow-md transition-transform duration-300 ease-out"
        style={{ left: 4, width: "calc((100% - 8px) / 2)", transform: `translateX(${index * 100}%)` }}
      />
      {roles.map((r) => (
        <button
          key={r}
          type="button"
          role="radio"
          aria-checked={value === r}
          onClick={() => onChange(r)}
          className={`relative z-10 h-9 rounded-full px-4 text-sm font-medium transition-colors duration-300 ${
            value === r ? "text-white" : "text-gray-500 hover:text-gray-800 dark:text-gray-300 dark:hover:text-white"
          }`}
        >
          {ROLE_LABEL[r]}
        </button>
      ))}
    </div>
  );
}

function LigneMembre({
  membre,
  index,
  sortant,
  onRole,
  onRetirer,
}: {
  membre: Member;
  index: number;
  sortant: boolean;
  onRole: (role: ShareRole) => void;
  onRetirer: () => void;
}) {
  const entre = useEntree();
  const e = entree(entre, index);
  return (
    <li
      className={`group flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-100 bg-white p-3 transition-all duration-300 ease-out hover:-translate-y-0.5 hover:border-primary-200 hover:shadow-md motion-reduce:transition-none dark:border-white/5 dark:bg-white/[0.03] dark:hover:border-primary-500/40 ${
        sortant ? "scale-95 opacity-0" : e.className
      }`}
      style={e.style}
    >
      <div className="flex min-w-0 items-center gap-3">
        <Avatar email={membre.email} statut={membre.status} />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-gray-800 dark:text-white/90">{membre.email}</p>
          <div className="mt-1 flex items-center gap-2">
            <Badge tone={membre.status === "active" ? "green" : "orange"}>{membre.status === "active" ? "Active" : "Pending"}</Badge>
            <span className="text-xs text-gray-400">{ROLE_LABEL[membre.role]}</span>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <select
          value={membre.role}
          onChange={(ev) => onRole(ev.target.value as ShareRole)}
          aria-label={`Role of ${membre.email}`}
          className={`${inputPill} h-9 w-32 transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`}
        >
          <option value="editor">{ROLE_LABEL.editor}</option>
          <option value="reader">{ROLE_LABEL.reader}</option>
        </select>
        <button
          type="button"
          onClick={onRetirer}
          className={`${btnSmSecondary} transition-all duration-200 hover:border-error-200 hover:text-error-500 dark:hover:text-error-400`}
        >
          <Icon name="x" className="size-3.5" />
          {membre.status === "pending" ? "Cancel" : "Remove"}
        </button>
      </div>
    </li>
  );
}

export function MembersPanel({ project, onChange }: { project: Project; onChange?: (membres: Member[]) => void }) {
  const toast = useToast();
  const [membres, setMembres] = useState<Member[] | null>(null);
  const [sortants, setSortants] = useState<string[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<ShareRole>("editor");
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState("");
  const [avis, setAvis] = useState<{ ok: boolean; texte: string } | null>(null);
  const notifier = useRef(onChange);
  notifier.current = onChange;

  useEffect(() => {
    collaborationApi.members(project.id).then(setMembres).catch((err) => setErreur((err as Error).message));
  }, [project.id]);

  // The parent (for example the avatar stack) learns about every change of the list.
  useEffect(() => {
    if (membres) notifier.current?.(membres);
  }, [membres]);

  async function inviter(e: FormEvent) {
    e.preventDefault();
    setErreur("");
    setAvis(null);
    setOccupe(true);
    try {
      const cree = await collaborationApi.invite(project.id, email.trim(), role);
      setMembres((liste) => [...(liste ?? []), cree]);
      setEmail("");
      // Without SMTP configured, the invitation exists but no email is sent: say so.
      setAvis(
        cree.courriel_configure
          ? { ok: true, texte: `Invitation sent. ${cree.email} will receive an email.` }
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
      toast(`${m.email} is now ${ROLE_LABEL[maj.role]}`);
    } catch (err) {
      toast((err as Error).message, false);
    }
  }

  async function retirer(m: Member) {
    const texte = m.status === "pending" ? `Cancel the invitation to ${m.email}?` : `Remove ${m.email} from this project?`;
    if (!window.confirm(texte)) return;
    try {
      await collaborationApi.remove(project.id, m.id);
      // The row fades out first, then leaves the list.
      setSortants((s) => [...s, m.id]);
      window.setTimeout(() => {
        setMembres((liste) => (liste ?? []).filter((x) => x.id !== m.id));
        setSortants((s) => s.filter((x) => x !== m.id));
      }, 280);
    } catch (err) {
      toast((err as Error).message, false);
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={inviter} className="rounded-2xl border border-gray-100 bg-gray-50/70 p-4 dark:border-white/5 dark:bg-white/[0.03]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-800 dark:text-white/90">Invite someone</p>
            <p key={role} className="fade-cell mt-0.5 text-xs text-gray-500 dark:text-gray-400">
              {ROLE_HELP[role]}
            </p>
          </div>
          <RoleSwitch value={role} onChange={setRole} />
        </div>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="email"
            required
            value={email}
            onChange={(ev) => setEmail(ev.target.value)}
            placeholder="colleague@example.com"
            aria-label="Email address"
            className={`${inputPill} h-10 flex-1 transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`}
          />
          <button type="submit" disabled={occupe || !email.trim()} className={`${btnPrimary} btn-shine h-10 shrink-0 disabled:opacity-50`}>
            <Icon name="plus" className="size-4" />
            {occupe ? "Sending…" : "Invite"}
          </button>
        </div>
      </form>

      {erreur && <FormError message={erreur} />}
      {avis && (
        <p
          key={avis.texte}
          className={`fade-cell flex items-start gap-3 rounded-xl px-4 py-3 text-sm ${
            avis.ok
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
              : "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
          }`}
        >
          <Icon name={avis.ok ? "check" : "alert"} className="mt-0.5 size-4 shrink-0" />
          {avis.texte}
        </p>
      )}

      <div>
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold text-gray-800 dark:text-white/90">People</p>
          <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium tabular-nums text-gray-600 dark:bg-white/10 dark:text-gray-300">
            {membres?.length ?? 0}
          </span>
        </div>
        {membres === null ? (
          <div className="mt-3 h-16 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/10" />
        ) : membres.length === 0 ? (
          <div className="fade-cell mt-3 flex flex-col items-center rounded-2xl border border-dashed border-gray-200 p-6 text-center dark:border-white/10">
            <span className="float-a inline-flex size-11 items-center justify-center rounded-xl bg-primary-50 text-primary-500 dark:bg-primary-500/15">
              <Icon name="users" className="size-5" />
            </span>
            <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">Nobody yet. Invite a colleague above.</p>
          </div>
        ) : (
          <ul className="mt-3 space-y-2">
            {membres.map((m, i) => (
              <LigneMembre
                key={m.id}
                membre={m}
                index={i}
                sortant={sortants.includes(m.id)}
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
