"use client";

// Fenêtre de partage : inviter une personne par email, changer son rôle, retirer un membre.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { FormError } from "@/components/auth-panel";
import { useToast } from "@/components/toast";
import { Badge, btnPrimary, btnSecondary, inputPill } from "@/components/ui";
import type { Project } from "@/lib/api";
import { collaborationApi, ROLE_LABEL, type Member, type ShareRole } from "@/lib/collaboration";

export function ShareModal({ project, onClose }: { project: Project; onClose: () => void }) {
  const toast = useToast();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<ShareRole>("editor");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    emailRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Chargement à l'ouverture (et si le projet change) : pas à chaque rendu du parent.
  useEffect(() => {
    collaborationApi
      .members(project.id)
      .then(setMembers)
      .catch((err) => setError((err as Error).message));
  }, [project.id]);

  async function invite(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const created = await collaborationApi.invite(project.id, email.trim(), role);
      setMembers((list) => [...(list ?? []), created]);
      setEmail("");
      // Sans SMTP configuré, l'invitation existe mais aucun email ne part : on le dit.
      setNotice(
        created.courriel_configure
          ? `Invitation created. The email to ${created.email} is being sent.`
          : "Invitation created, but no email was sent: the server's SMTP settings are not configured (backend/.env).",
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(m: Member, nouveau: ShareRole) {
    try {
      const maj = await collaborationApi.changeRole(project.id, m.id, nouveau);
      setMembers((list) => (list ?? []).map((x) => (x.id === m.id ? { ...x, role: maj.role } : x)));
    } catch (err) {
      toast((err as Error).message, false);
    }
  }

  async function remove(m: Member) {
    const texte = m.status === "pending" ? `Cancel the invitation to ${m.email}?` : `Remove ${m.email} from this project?`;
    if (!window.confirm(texte)) return;
    try {
      await collaborationApi.remove(project.id, m.id);
      setMembers((list) => (list ?? []).filter((x) => x.id !== m.id));
    } catch (err) {
      toast((err as Error).message, false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto" role="dialog" aria-modal="true" aria-labelledby="share-title">
      <div onClick={onClose} className="fixed inset-0 bg-gray-800/70 backdrop-blur-sm" />
      <div className="relative flex min-h-full items-center justify-center p-4">
        <div className="relative w-full max-w-[600px] rounded-3xl bg-white p-6 shadow-theme-lg dark:bg-dark-secondary sm:p-8">
          <h2 id="share-title" className="text-xl font-semibold text-gray-800 dark:text-white/90">
            Share « {project.title} »
          </h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Editors can change the project and its sources. Readers can only consult it. Invited people sign in with the email address you enter.
          </p>

          <form onSubmit={invite} className="mt-6 flex flex-col gap-3 sm:flex-row">
            <input
              ref={emailRef}
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="colleague@example.com"
              aria-label="Email address"
              className={`${inputPill} h-11 flex-1`}
            />
            <select value={role} onChange={(e) => setRole(e.target.value as ShareRole)} aria-label="Role" className={`${inputPill} h-11 sm:w-36`}>
              <option value="editor">Editor</option>
              <option value="reader">Reader</option>
            </select>
            <button type="submit" disabled={busy || !email.trim()} className={`${btnPrimary} h-11 shrink-0 disabled:opacity-50`}>
              {busy ? "Inviting…" : "Invite"}
            </button>
          </form>
          {error && <div className="mt-3"><FormError message={error} /></div>}
          {notice && <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">{notice}</p>}

          <h3 className="mt-6 text-sm font-semibold text-gray-800 dark:text-white/90">People on this project</h3>
          {members === null ? (
            <div className="mt-3 h-12 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/10" />
          ) : members.length === 0 ? (
            <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">Nobody yet. Invite a colleague above.</p>
          ) : (
            <ul className="mt-3 divide-y divide-gray-100 dark:divide-white/5">
              {members.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-gray-800 dark:text-white/90">{m.email}</p>
                    <div className="mt-1">
                      <Badge tone={m.status === "active" ? "green" : "orange"}>{m.status === "active" ? "Active" : "Pending"}</Badge>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={m.role}
                      onChange={(e) => changeRole(m, e.target.value as ShareRole)}
                      aria-label={`Role of ${m.email}`}
                      className={`${inputPill} h-9 w-32`}
                    >
                      <option value="editor">{ROLE_LABEL.editor}</option>
                      <option value="reader">{ROLE_LABEL.reader}</option>
                    </select>
                    <button type="button" onClick={() => remove(m)} className={`${btnSecondary} h-9 px-3`}>
                      {m.status === "pending" ? "Cancel" : "Remove"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-6 flex justify-end">
            <button type="button" onClick={onClose} className={btnSecondary}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
