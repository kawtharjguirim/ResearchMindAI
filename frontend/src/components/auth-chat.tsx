"use client";

// Démonstration animée du chat, sur le panneau de connexion : la question apparaît, la réponse s'écrit,
// ses sources surgissent une à une, puis la vérification s'allume. La scène se rejoue toutes les 9 secondes.
import { useEffect, useState } from "react";
import { Icon } from "./icons";
import { LogoMark } from "./logo";

const CITATIONS = ["Gulshan et al. · p. 4", "Fig. 2", "MICCAI · 12:20"];

function cite(n: number) {
  return <span className="rounded bg-primary-50 px-1 text-[10px] font-semibold text-primary-600">[{n}]</span>;
}

// Une scène, jouée du début à la fin : l'étape n'avance que dans un sens.
function Scene() {
  const [etape, setEtape] = useState(0);

  useEffect(() => {
    // Avec « réduire les animations », la scène est affichée d'un coup.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setEtape(4);
      return;
    }
    const minuteries = [350, 1100, 2400, 3300].map((delai, i) => window.setTimeout(() => setEtape(i + 1), delai));
    return () => minuteries.forEach((m) => window.clearTimeout(m));
  }, []);

  return (
    <div className="floating w-full max-w-[420px] rounded-3xl bg-white p-5 shadow-[0_30px_60px_-20px_rgba(23,31,46,0.45)] dark:bg-dark-secondary">
      {etape >= 1 && (
        <div className="fade-cell flex justify-end">
          <p className="max-w-[85%] rounded-2xl rounded-tr-md bg-gray-100 px-4 py-2.5 text-xs text-gray-800 dark:bg-white/10 dark:text-white/90">
            Which datasets are used in these papers?
          </p>
        </div>
      )}
      <div className="mt-4 flex gap-2.5">
        <LogoMark className="size-7" />
        <div className="min-h-[120px] flex-1 space-y-2.5">
          {etape === 2 && (
            <span className="typing-dots inline-flex h-5 items-center gap-1 text-primary-500">
              <i />
              <i />
              <i />
            </span>
          )}
          {etape >= 3 && (
            <>
              <p className="fade-cell text-xs leading-relaxed text-gray-600 dark:text-gray-300">
                EyePACS-1 and Messidor-2 {cite(1)}, then APTOS 2019 in the MICCAI talk {cite(3)}.
              </p>
              <div className="flex flex-wrap gap-1.5">
                {CITATIONS.map((c, i) => (
                  <span
                    key={c}
                    className="pop-in rounded-full border border-gray-200 px-2.5 py-0.5 text-[10px] font-medium text-gray-600 transition-transform duration-300 hover:-translate-y-0.5 dark:border-white/10 dark:text-gray-300"
                    style={{ animationDelay: `${i * 120}ms` }}
                  >
                    {c}
                  </span>
                ))}
              </div>
            </>
          )}
          {etape >= 4 && (
            <p className="pop-in flex items-center gap-1.5 text-[10px] font-medium text-[#027A48] dark:text-[#6CE9A6]">
              <Icon name="shield" className="size-3.5" />3 of 3 claims linked to a source
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function ChatAnime() {
  // Changer la clé rejoue toute la scène depuis le début.
  const [cycle, setCycle] = useState(0);
  useEffect(() => {
    const t = window.setTimeout(() => setCycle((c) => c + 1), 9000);
    return () => window.clearTimeout(t);
  }, [cycle]);
  return <Scene key={cycle} />;
}
