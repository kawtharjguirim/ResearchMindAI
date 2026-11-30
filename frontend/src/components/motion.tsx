"use client";

// Petites animations partagées : entrée échelonnée, compteur qui monte. Elles respectent
// la préférence « réduire les animations » du système (motion-reduce).
import { useEffect, useState, type CSSProperties } from "react";

// Vrai une fois le composant monté : permet de lancer une transition d'entrée.
export function useEntree(): boolean {
  const [entre, setEntre] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setEntre(true));
    return () => cancelAnimationFrame(id);
  }, []);
  return entre;
}

// Classes d'état et délai d'entrée. Les transitions elles-mêmes sont posées par le composant.
export function entree(entre: boolean, index = 0): { className: string; style: CSSProperties } {
  return {
    className: entre ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0",
    style: { transitionDelay: `${Math.min(index, 8) * 60}ms` },
  };
}

// Nombre qui monte jusqu'à sa valeur finale.
export function CompteurAnime({ valeur, className }: { valeur: number; className?: string }) {
  const [affiche, setAffiche] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setAffiche(valeur);
      return;
    }
    const debut = performance.now();
    const duree = 600;
    let id = 0;
    const etape = (t: number) => {
      const p = Math.min(1, (t - debut) / duree);
      setAffiche(Math.round(valeur * p));
      if (p < 1) id = requestAnimationFrame(etape);
    };
    id = requestAnimationFrame(etape);
    return () => cancelAnimationFrame(id);
  }, [valeur]);
  return <span className={className}>{affiche}</span>;
}
