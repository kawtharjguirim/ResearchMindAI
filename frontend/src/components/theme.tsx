"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Icon } from "./icons";

export type Theme = "light" | "dark";
// Préférence choisie : clair, sombre, ou « système » (suit l'appareil, sans rien mémoriser).
export type Preference = "light" | "dark" | "system";

type ThemeValue = { theme: Theme; preference: Preference; toggle: () => void; choose: (p: Preference) => void };
const ThemeContext = createContext<ThemeValue>({ theme: "light", preference: "system", toggle: () => {}, choose: () => {} });

const STORAGE_KEY = "rm-theme";
const SYSTEM_QUERY = "(prefers-color-scheme: dark)";

// Runs before hydration (inlined in <head>) so the page never flashes the wrong theme.
export const themeInitScript = `(function(){try{var t=localStorage.getItem('${STORAGE_KEY}');if(!t){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}document.documentElement.setAttribute('data-theme',t);document.documentElement.style.colorScheme=t}catch(e){}})();`;

// Préférence enregistrée sur cet appareil ; sans choix, c'est le système.
function lirePreference(): Preference {
  try {
    const enregistre = localStorage.getItem(STORAGE_KEY);
    return enregistre === "light" || enregistre === "dark" ? enregistre : "system";
  } catch {
    return "system";
  }
}

function themeDuSysteme(): Theme {
  return window.matchMedia(SYSTEM_QUERY).matches ? "dark" : "light";
}

function appliquer(theme: Theme) {
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.style.colorScheme = theme;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState<Preference>("system");
  const [theme, setTheme] = useState<Theme>("light");

  // Au chargement : la préférence enregistrée, et le thème réellement affiché.
  useEffect(() => {
    const p = lirePreference();
    setPreference(p);
    setTheme(p === "system" ? themeDuSysteme() : p);
  }, []);

  // Quand la préférence est « système », on suit le réglage de l'appareil en direct.
  useEffect(() => {
    if (preference !== "system") return;
    const media = window.matchMedia(SYSTEM_QUERY);
    const suivre = () => {
      const t = themeDuSysteme();
      appliquer(t);
      setTheme(t);
    };
    media.addEventListener("change", suivre);
    return () => media.removeEventListener("change", suivre);
  }, [preference]);

  const choose = useCallback((p: Preference) => {
    try {
      if (p === "system") localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, p);
    } catch {}
    const t = p === "system" ? themeDuSysteme() : p;
    appliquer(t);
    setPreference(p);
    setTheme(t);
  }, []);

  const toggle = useCallback(() => choose(theme === "dark" ? "light" : "dark"), [choose, theme]);

  return <ThemeContext.Provider value={{ theme, preference, toggle, choose }}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);

export function ThemeButton() {
  const { theme, toggle } = useTheme();
  return (
    <button
      type="button"
      onClick={toggle}
      className="inline-flex size-11 items-center justify-center rounded-full bg-[#F2F4F7] text-[#667085] hover:bg-gray-100 hover:text-gray-800 dark:bg-white/5 dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white/90"
      aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
    >
      <Icon name={theme === "dark" ? "sun" : "moon"} />
    </button>
  );
}
