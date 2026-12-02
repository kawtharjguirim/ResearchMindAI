"use client";

// Fenêtre de partage : la gestion des membres d'un projet, ouverte par-dessus la liste des projets.
import { useEffect } from "react";
import { btnSecondary } from "@/components/ui";
import type { Project } from "@/lib/api";
import { MembersPanel } from "../team/members-panel";

export function ShareModal({ project, onClose }: { project: Project; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto" role="dialog" aria-modal="true" aria-labelledby="share-title">
      <div onClick={onClose} className="fade-cell fixed inset-0 bg-gray-800/70 backdrop-blur-sm" />
      <div className="relative flex min-h-full items-center justify-center p-4">
        <div className="modal-in relative w-full max-w-[600px] rounded-3xl bg-white p-6 shadow-theme-lg dark:bg-dark-secondary sm:p-8">
          <h2 id="share-title" className="text-xl font-semibold text-gray-800 dark:text-white/90">
            Share « {project.title} »
          </h2>
          <p className="mb-6 mt-1 text-sm text-gray-500 dark:text-gray-400">
            Editors can change the project and its sources. Readers can only consult it.
          </p>
          <MembersPanel project={project} />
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
