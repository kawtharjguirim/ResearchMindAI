"use client";

// Profil et paramètres. Le nom et l'adresse viennent du compte (Supabase) ; les statistiques et le plan viennent
// du serveur ; le thème est enregistré sur cet appareil.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CountUp } from "@/components/animated-amount";
import { Icon, type IconName } from "@/components/icons";
import { useToast } from "@/components/toast";
import { useTheme, type Preference } from "@/components/theme";
import { Badge, btnPrimary, btnSecondary, card, inputPill } from "@/components/ui";
import { api, type DashboardStats } from "@/lib/api";
import { billingApi, type BillingStatus } from "@/lib/billing";
import { getSupabase } from "@/lib/supabase/client";

type Onglet = "profile" | "appearance" | "security";

// Compte de la personne, tel que Supabase le connaît.
type Compte = { email: string; nom: string; creeLe: string | null; derniereConnexion: string | null };

const ONGLETS: [Onglet, string][] = [
  ["profile", "Profile"],
  ["appearance", "Appearance"],
  ["security", "Security"],
];

const PLAN_LABEL: Record<BillingStatus["plan"], string> = { student: "Student", researcher: "Researcher", lab: "Lab" };
const STATUT_LABEL: Record<string, string> = {
  free: "Free",
  active: "Active",
  trialing: "Trial",
  past_due: "Payment late",
  canceled: "Cancelled",
  unpaid: "Unpaid",
  incomplete_expired: "Expired",
};

// Force d'un mot de passe, de 0 à 5 : longueur, casse, chiffres et symboles.
function force(mdp: string): number {
  let score = 0;
  if (mdp.length >= 8) score++;
  if (mdp.length >= 12) score++;
  if (/[a-z]/.test(mdp) && /[A-Z]/.test(mdp)) score++;
  if (/\d/.test(mdp)) score++;
  if (/[^A-Za-z0-9]/.test(mdp)) score++;
  return score;
}
const FORCE_LIBELLE = ["Too short", "Weak", "Fair", "Good", "Strong", "Very strong"];
const FORCE_COULEUR = ["#D0D5DD", "#F04438", "#F79009", "#4E6EFF", "#12B76A", "#039855"];

// Initiales : deux lettres, comme dans l'en-tête.
function initiales(nom: string, email: string): string {
  const base = nom || email || "?";
  const morceaux = base.split(/[\s@._-]+/).filter(Boolean);
  return ((morceaux[0]?.[0] ?? "") + (morceaux[1]?.[0] ?? "")).toUpperCase() || "?";
}

function dateLongue(iso: string | null): string {
  return iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "—";
}

// Onglets à pastille glissante.
function Onglets({ valeur, onChange }: { valeur: Onglet; onChange: (o: Onglet) => void }) {
  const boutons = useRef<Partial<Record<Onglet, HTMLButtonElement | null>>>({});
  const [zone, setZone] = useState({ left: 0, top: 0, width: 0, height: 0 });

  useEffect(() => {
    function mesure() {
      const el = boutons.current[valeur];
      if (el) setZone({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight });
    }
    mesure();
    window.addEventListener("resize", mesure);
    return () => window.removeEventListener("resize", mesure);
  }, [valeur]);

  return (
    <div role="tablist" aria-label="Profile sections" className="relative flex flex-wrap gap-1 rounded-2xl bg-gray-100 p-1.5 dark:bg-white/5">
      <span
        aria-hidden
        className="absolute rounded-xl bg-white shadow-md transition-all duration-300 ease-out dark:bg-white/15"
        style={{ left: zone.left, top: zone.top, width: zone.width, height: zone.height }}
      />
      {ONGLETS.map(([id, libelle]) => {
        const actif = valeur === id;
        return (
          <button
            key={id}
            ref={(el) => {
              boutons.current[id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={actif}
            onClick={() => onChange(id)}
            className={`relative z-10 rounded-xl px-4 py-2 text-sm transition-colors duration-300 ${
              actif ? "font-medium text-primary-700 dark:text-primary-300" : "text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
            }`}
          >
            {libelle}
          </button>
        );
      })}
    </div>
  );
}

// Indicateur : un chiffre qui monte, dans une carte qui se soulève au survol.
function Chiffre({ icone, libelle, valeur, couleur, index }: { icone: IconName; libelle: string; valeur: number | null; couleur: string; index: number }) {
  return (
    <div className={`${card} fade-cell flex items-center gap-3 p-4 transition duration-300 hover:-translate-y-0.5 hover:shadow-md`} style={{ animationDelay: `${index * 70}ms` }}>
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl" style={{ background: `${couleur}1a`, color: couleur }}>
        <Icon name={icone} className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs text-gray-500 dark:text-gray-400">{libelle}</p>
        <p className="text-xl font-semibold tabular-nums text-gray-800 dark:text-white/90">{valeur === null ? "—" : <CountUp value={valeur} />}</p>
      </div>
    </div>
  );
}

// ---------- Profil ----------

function ProfilTab({ compte, stats, plan, onNom }: { compte: Compte | null; stats: DashboardStats | null; plan: BillingStatus | null; onNom: (nom: string) => void }) {
  const router = useRouter();
  const toast = useToast();
  const [saisie, setSaisie] = useState<string | null>(null); // null tant que la personne n'a rien modifié
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState("");
  const [enregistre, setEnregistre] = useState(false);
  const nomCourant = compte?.nom ?? "";
  const affiche = saisie ?? nomCourant;
  const modifie = affiche.trim() !== nomCourant.trim();

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    const propre = affiche.trim();
    if (!propre) {
      setErreur("Your name cannot be empty.");
      return;
    }
    setErreur("");
    setOccupe(true);
    const { error } = await getSupabase().auth.updateUser({ data: { full_name: propre } });
    if (error) {
      setOccupe(false);
      setErreur(error.message);
      return;
    }
    // Le nom est lu dans la session : on la renouvelle pour que le serveur voie le nouveau nom.
    await getSupabase().auth.refreshSession();
    setOccupe(false);
    onNom(propre);
    setSaisie(null);
    setEnregistre(true);
    window.setTimeout(() => setEnregistre(false), 2000);
    toast("Profile saved");
    router.refresh();
  }

  async function copierCourriel() {
    if (!compte?.email) return;
    try {
      await navigator.clipboard.writeText(compte.email);
      toast("Email copied");
    } catch {
      toast("Could not copy the email", false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Chiffre index={0} icone="folder" libelle="Active projects" valeur={stats?.active_projects ?? null} couleur="#7A5AF8" />
        <Chiffre index={1} icone="book" libelle="Indexed sources" valeur={stats?.indexed_sources ?? null} couleur="#4E6EFF" />
        <Chiffre index={2} icone="chat" libelle="Questions asked" valeur={stats?.questions_asked ?? null} couleur="#12B76A" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <form onSubmit={enregistrer} className={`${card} fade-cell space-y-5 p-6`} style={{ animationDelay: "160ms" }}>
          <div>
            <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Your details</h2>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">The name your team sees on projects and in the activity log.</p>
          </div>

          <div>
            <label htmlFor="nom" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
              Display name
            </label>
            <div className="relative">
              <span aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400">
                <Icon name="user" className="size-4" />
              </span>
              <input
                id="nom"
                value={affiche}
                maxLength={80}
                onChange={(e) => setSaisie(e.target.value)}
                className={`${inputPill} pl-11 transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-error-500">{erreur}</span>
              <span className="tabular-nums text-gray-400">{affiche.length}/80</span>
            </div>
          </div>

          <div>
            <label htmlFor="courriel" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
              Email
            </label>
            <div className="flex gap-2">
              <div className="relative min-w-0 flex-1">
                <span aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400">
                  <Icon name="mail" className="size-4" />
                </span>
                <input id="courriel" readOnly value={compte?.email ?? ""} className={`${inputPill} pl-11 text-gray-500 dark:text-gray-400`} />
              </div>
              <button type="button" onClick={copierCourriel} aria-label="Copy email" className={`${btnSecondary} h-12 shrink-0 px-4`}>
                <Icon name="copy" className="size-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-gray-400">Your email belongs to your account and is not changed here.</p>
          </div>

          <button type="submit" disabled={occupe || !modifie || !affiche.trim()} className={`${btnPrimary} btn-shine disabled:opacity-50`}>
            <Icon name={occupe ? "refresh" : "check"} className={`size-4 ${occupe ? "animate-spin" : ""}`} />
            {occupe ? "Saving…" : enregistre ? "Saved" : "Save changes"}
          </button>
        </form>

        <div className={`${card} fade-cell flex flex-col gap-5 p-6`} style={{ animationDelay: "220ms" }}>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-gray-400">Current plan</p>
            <p className="mt-2 text-2xl font-semibold text-primary-600 dark:text-primary-300">{plan ? `${PLAN_LABEL[plan.plan]} plan` : "…"}</p>
            {plan && <Badge tone={plan.status === "active" ? "green" : "gray"}>{STATUT_LABEL[plan.status] ?? plan.status}</Badge>}
          </div>
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-gray-500 dark:text-gray-400">Member since</dt>
              <dd className="text-gray-800 dark:text-white/90">{dateLongue(compte?.creeLe ?? null)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-gray-500 dark:text-gray-400">Last sign-in</dt>
              <dd className="text-gray-800 dark:text-white/90">{dateLongue(compte?.derniereConnexion ?? null)}</dd>
            </div>
          </dl>
          <Link href="/billing" className={`${btnSecondary} mt-auto justify-center`}>
            Manage plan
          </Link>
        </div>
      </div>
    </div>
  );
}

// ---------- Apparence ----------

// Miniature d'une fenêtre : claire, sombre, ou coupée en deux pour « système ».
function ApercuTheme({ valeur }: { valeur: Preference }) {
  const fond = valeur === "dark" ? "bg-gray-900" : valeur === "light" ? "bg-white" : "bg-[linear-gradient(90deg,#ffffff_50%,#101828_50%)]";
  const trait = valeur === "dark" ? "bg-white/20" : "bg-gray-200";
  return (
    <div className={`relative h-24 overflow-hidden rounded-xl border border-gray-200 dark:border-white/10 ${fond}`}>
      <span className="absolute inset-x-3 top-3 h-2 rounded-full bg-primary-400" />
      <span className={`absolute left-3 right-10 top-8 h-2 rounded-full ${trait}`} />
      <span className={`absolute left-3 right-16 top-12 h-2 rounded-full ${trait}`} />
      <span className="absolute bottom-3 left-3 h-6 w-12 rounded-md bg-primary-500/80" />
    </div>
  );
}

function AspectTab() {
  const { preference, choose } = useTheme();
  const toast = useToast();
  const choix: { valeur: Preference; libelle: string; texte: string }[] = [
    { valeur: "light", libelle: "Light", texte: "Bright surfaces, for daytime work." },
    { valeur: "dark", libelle: "Dark", texte: "Dark surfaces, easier on the eyes at night." },
    { valeur: "system", libelle: "System", texte: "Follows the setting of this device." },
  ];
  return (
    <div className={`${card} fade-cell p-6`}>
      <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Theme</h2>
      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Your choice is saved on this device only.</p>
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        {choix.map((c, i) => {
          const actif = preference === c.valeur;
          return (
            <button
              key={c.valeur}
              type="button"
              aria-pressed={actif}
              onClick={() => {
                choose(c.valeur);
                toast(`${c.libelle} theme`);
              }}
              className={`fade-cell rounded-2xl border p-4 text-left transition-all duration-300 hover:-translate-y-1 hover:shadow-lg ${
                actif
                  ? "border-primary-400 bg-primary-50/60 ring-2 ring-primary-400/40 dark:bg-primary-500/10"
                  : "border-gray-100 hover:border-primary-200 dark:border-white/5"
              }`}
              style={{ animationDelay: `${i * 80}ms` }}
            >
              <ApercuTheme valeur={c.valeur} />
              <div className="mt-3 flex items-center justify-between gap-2">
                <p className="text-sm font-medium text-gray-800 dark:text-white/90">{c.libelle}</p>
                {actif && (
                  <span className="pop-in inline-flex size-6 items-center justify-center rounded-full bg-primary-500 text-white">
                    <Icon name="check" className="size-3.5" />
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{c.texte}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------- Sécurité ----------

function SecuriteTab() {
  const router = useRouter();
  const toast = useToast();
  const [nouveau, setNouveau] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState("");
  const score = force(nouveau);
  const valide = nouveau.length >= 8 && nouveau === confirmation;

  async function changerMotDePasse(e: FormEvent) {
    e.preventDefault();
    if (!valide) return;
    setErreur("");
    setOccupe(true);
    const { error } = await getSupabase().auth.updateUser({ password: nouveau });
    setOccupe(false);
    if (error) {
      setErreur(error.message);
      return;
    }
    setNouveau("");
    setConfirmation("");
    toast("Password updated");
  }

  async function deconnecter(partout: boolean) {
    if (partout && !window.confirm("Sign out of every device? You will need to sign in again on each one.")) return;
    await getSupabase().auth.signOut(partout ? { scope: "global" } : undefined);
    router.replace("/signin");
    router.refresh();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form onSubmit={changerMotDePasse} className={`${card} fade-cell space-y-5 p-6`}>
        <div>
          <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Change password</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">At least 8 characters. Mix letters, digits and symbols for a stronger one.</p>
        </div>

        <div>
          <label htmlFor="nouveau" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
            New password
          </label>
          <div className="relative">
            <span aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400">
              <Icon name="lock" className="size-4" />
            </span>
            <input
              id="nouveau"
              type="password"
              autoComplete="new-password"
              value={nouveau}
              onChange={(e) => setNouveau(e.target.value)}
              className={`${inputPill} pl-11 transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`}
            />
          </div>
          <div className="mt-3">
            <div className="h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10">
              <div className="h-full rounded-full transition-all duration-500 ease-out" style={{ width: `${(score / 5) * 100}%`, background: FORCE_COULEUR[score] }} />
            </div>
            <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">{nouveau ? FORCE_LIBELLE[score] : "Start typing to see its strength."}</p>
          </div>
        </div>

        <div>
          <label htmlFor="confirmation" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
            Confirm new password
          </label>
          <input
            id="confirmation"
            type="password"
            autoComplete="new-password"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            className={`${inputPill} transition-shadow duration-300 focus:shadow-md focus:shadow-primary-500/10`}
          />
          {confirmation && confirmation !== nouveau && <p className="mt-1.5 text-xs text-error-500">The passwords do not match.</p>}
        </div>

        {erreur && <p className="rounded-xl bg-error-50 px-4 py-3 text-sm text-error-600 dark:bg-error-500/10 dark:text-[#FDA29B]">{erreur}</p>}

        <button type="submit" disabled={!valide || occupe} className={`${btnPrimary} btn-shine disabled:opacity-50`}>
          <Icon name={occupe ? "refresh" : "lock"} className={`size-4 ${occupe ? "animate-spin" : ""}`} />
          {occupe ? "Updating…" : "Update password"}
        </button>
      </form>

      <div className={`${card} fade-cell space-y-4 p-6`} style={{ animationDelay: "120ms" }}>
        <div>
          <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Sessions</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Sign out here, or on every device where your account is signed in.</p>
        </div>
        <button type="button" onClick={() => deconnecter(false)} className={`${btnSecondary} w-full justify-center`}>
          <Icon name="logout" className="size-4" />
          Sign out of this device
        </button>
        <button
          type="button"
          onClick={() => deconnecter(true)}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-error-200 px-5 text-sm font-medium text-error-600 transition hover:bg-error-50 dark:border-error-500/30 dark:text-[#FDA29B] dark:hover:bg-error-500/10"
        >
          <Icon name="monitor" className="size-4" />
          Sign out everywhere
        </button>
      </div>
    </div>
  );
}

// ---------- Page ----------

export function ProfileView() {
  const [compte, setCompte] = useState<Compte | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [plan, setPlan] = useState<BillingStatus | null>(null);
  const [onglet, setOnglet] = useState<Onglet>("profile");

  useEffect(() => {
    let actif = true;
    getSupabase()
      .auth.getUser()
      .then(({ data }) => {
        const u = data.user;
        if (!actif || !u) return;
        const meta = u.user_metadata ?? {};
        setCompte({
          email: u.email ?? "",
          nom: meta.full_name ?? meta.name ?? "",
          creeLe: u.created_at ?? null,
          derniereConnexion: u.last_sign_in_at ?? null,
        });
      })
      .catch(() => {});
    api
      .stats()
      .then((s) => {
        if (actif) setStats(s);
      })
      .catch(() => {});
    billingApi
      .me()
      .then((p) => {
        if (actif) setPlan(p);
      })
      .catch(() => {});
    return () => {
      actif = false;
    };
  }, []);

  const nom = compte?.nom ?? "";
  const email = compte?.email ?? "";

  return (
    <div className="mx-auto max-w-[1000px] px-5 py-8 sm:px-8">
      <header className="fade-cell">
        <h1 className="text-2xl font-semibold text-primary-600 dark:text-primary-300">Profile & settings</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Your name, your appearance and the security of your account.</p>
      </header>

      <div className={`${card} fade-cell mt-6 flex flex-wrap items-center gap-5 p-6`} style={{ animationDelay: "60ms" }}>
        <span className="float-a inline-flex size-20 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-500 to-violet-500 text-2xl font-semibold text-white shadow-lg shadow-primary-500/30">
          {initiales(nom, email)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold text-gray-800 dark:text-white/90">{nom || "Your name"}</p>
          <p className="truncate text-sm text-gray-500 dark:text-gray-400">{email || " "}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Badge tone="violet">{plan ? `${PLAN_LABEL[plan.plan]} plan` : "Plan"}</Badge>
            {compte?.creeLe && <Badge tone="gray">Member since {dateLongue(compte.creeLe)}</Badge>}
          </div>
        </div>
      </div>

      <div className="mt-6">
        <Onglets valeur={onglet} onChange={setOnglet} />
      </div>

      <div key={onglet} className="swap-in mt-6">
        {onglet === "profile" && (
          <ProfilTab compte={compte} stats={stats} plan={plan} onNom={(n) => setCompte((c) => (c ? { ...c, nom: n } : c))} />
        )}
        {onglet === "appearance" && <AspectTab />}
        {onglet === "security" && <SecuriteTab />}
      </div>
    </div>
  );
}
