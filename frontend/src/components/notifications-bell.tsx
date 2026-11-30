"use client";

// Cloche de la barre supérieure : nombre de notifications non lues, et panneau de la liste.
// La liste se rafraîchit toutes les 30 secondes ; cliquer sur une notification la marque comme lue
// et ouvre la page concernée.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { entree, useEntree } from "./motion";
import { Icon } from "./icons";
import { useToast } from "./toast";
import { notificationsApi, type NotificationItem, type NotificationList } from "@/lib/notifications";

const INTERVALLE_MS = 30000;

// « 5 min ago », « 2 h ago », puis la date.
function depuis(iso: string): string {
  const secondes = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (secondes < 60) return "just now";
  if (secondes < 3600) return `${Math.floor(secondes / 60)} min ago`;
  if (secondes < 86400) return `${Math.floor(secondes / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function Panneau({
  donnees,
  onOuvrirItem,
  onToutLire,
  erreur,
}: {
  donnees: NotificationList | null;
  erreur: string;
  onOuvrirItem: (n: NotificationItem) => void;
  onToutLire: () => void;
}) {
  const entre = useEntree();
  const etat = entre ? "scale-100 opacity-100" : "scale-95 opacity-0";
  return (
    <div
      role="dialog"
      aria-label="Notifications"
      className={`absolute right-0 top-full z-[70] mt-3 w-[min(380px,calc(100vw-2rem))] origin-top-right rounded-2xl border border-gray-100 bg-white p-2 shadow-theme-lg transition duration-200 ease-out motion-reduce:transition-none dark:border-white/10 dark:bg-dark-secondary ${etat}`}
    >
      <div className="flex items-center justify-between px-3 py-2">
        <p className="text-sm font-semibold text-gray-800 dark:text-white/90">Notifications</p>
        {donnees && donnees.unread > 0 && (
          <button type="button" onClick={onToutLire} className="text-xs font-medium text-primary-600 hover:underline dark:text-primary-300">
            Mark all as read
          </button>
        )}
      </div>

      {donnees === null && erreur ? (
        <div className="px-3 py-6 text-center text-sm text-gray-500 dark:text-gray-400">
          <p>Notifications could not be loaded.</p>
          <p className="mt-1 break-words text-xs text-gray-400">{erreur}</p>
        </div>
      ) : donnees === null ? (
        <div className="space-y-2 p-2">
          <div className="h-14 animate-pulse rounded-xl bg-gray-100 dark:bg-white/10" />
          <div className="h-14 animate-pulse rounded-xl bg-gray-100 dark:bg-white/10" />
        </div>
      ) : donnees.items.length === 0 ? (
        <p className="px-3 py-8 text-center text-sm text-gray-500 dark:text-gray-400">You are all caught up.</p>
      ) : (
        <ul className="custom-scrollbar max-h-[360px] space-y-1 overflow-y-auto">
          {donnees.items.map((n, i) => {
            const e = entree(entre, i);
            return (
              <li key={n.id} style={e.style} className={`transition-all duration-300 ease-out motion-reduce:transition-none ${e.className}`}>
                <button
                  type="button"
                  onClick={() => onOuvrirItem(n)}
                  className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-gray-50 dark:hover:bg-white/5 ${
                    n.read ? "" : "bg-primary-50/50 dark:bg-primary-500/5"
                  }`}
                >
                  <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read ? "bg-transparent" : "bg-primary-500"}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm ${n.read ? "font-normal text-gray-700 dark:text-gray-300" : "font-semibold text-gray-900 dark:text-white/90"}`}>
                      {n.title}
                    </span>
                    {n.body && <span className="mt-0.5 line-clamp-2 block text-xs text-gray-500 dark:text-gray-400">{n.body}</span>}
                    <span className="mt-1 block text-[11px] text-gray-400">{depuis(n.created_at)}</span>
                  </span>
                  {n.link && <Icon name="link" className="mt-1 size-3.5 shrink-0 text-gray-400" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function NotificationsBell() {
  const router = useRouter();
  const toast = useToast();
  const [ouvert, setOuvert] = useState(false);
  const [donnees, setDonnees] = useState<NotificationList | null>(null);
  const [erreur, setErreur] = useState("");
  const racine = useRef<HTMLDivElement>(null);

  const charger = useCallback(async () => {
    try {
      setDonnees(await notificationsApi.list());
      setErreur("");
    } catch (err) {
      // Erreur passagère : affichée dans le panneau, et nouvel essai au prochain intervalle.
      setErreur((err as Error).message || "Notifications are unavailable.");
    }
  }, []);

  useEffect(() => {
    charger();
    const id = window.setInterval(charger, INTERVALLE_MS);
    return () => window.clearInterval(id);
  }, [charger]);

  // Fermer en cliquant ailleurs, ou avec Échap.
  useEffect(() => {
    if (!ouvert) return;
    const surClic = (e: MouseEvent) => {
      if (racine.current && !racine.current.contains(e.target as Node)) setOuvert(false);
    };
    const surTouche = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOuvert(false);
    };
    document.addEventListener("mousedown", surClic);
    document.addEventListener("keydown", surTouche);
    return () => {
      document.removeEventListener("mousedown", surClic);
      document.removeEventListener("keydown", surTouche);
    };
  }, [ouvert]);

  async function ouvrirItem(n: NotificationItem) {
    setOuvert(false);
    try {
      if (!n.read) await notificationsApi.readOne(n.id);
      await charger();
      if (n.link) router.push(n.link);
    } catch (err) {
      toast((err as Error).message, false);
    }
  }

  async function toutLire() {
    try {
      await notificationsApi.readAll();
      await charger();
    } catch (err) {
      toast((err as Error).message, false);
    }
  }

  const non = donnees?.unread ?? 0;
  return (
    <div ref={racine} className="relative">
      <button
        type="button"
        onClick={() => setOuvert((v) => !v)}
        aria-expanded={ouvert}
        aria-label={non > 0 ? `Notifications, ${non} unread` : "Notifications"}
        className="relative inline-flex size-11 items-center justify-center rounded-full border border-gray-200 text-gray-500 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-white/5"
      >
        <Icon name="bell" />
        {non > 0 && (
          <span className="absolute -right-1 -top-1 flex min-w-[20px] items-center justify-center rounded-full bg-[#F79009] px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white shadow-sm ring-2 ring-white dark:ring-dark-primary">
            {non > 9 ? "9+" : non}
          </span>
        )}
      </button>
      {ouvert && <Panneau donnees={donnees} erreur={erreur} onOuvrirItem={ouvrirItem} onToutLire={toutLire} />}
    </div>
  );
}
