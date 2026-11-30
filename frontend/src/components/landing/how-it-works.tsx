"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Icon, type IconName } from "@/components/icons";
import { SectionTitle } from "./bits";

const STEPS: [IconName, string, string, string][] = [
  [
    "layers",
    "Gather your sources",
    "Create a project and bring in PDFs, web pages, figures, YouTube talks and your own notes.",
    "Everything is indexed in one place, so a single question searches all of it.",
  ],
  [
    "chat",
    "Ask, and get cited answers",
    "Questions are answered only from your sources.",
    "Each claim links back to the page, the figure or the timestamp it comes from. Without evidence, the assistant says so.",
  ],
  [
    "target",
    "Build your research, together",
    "The Research Twin and the Knowledge Graph follow your project as it grows.",
    "Invite your team to read, edit or manage the project, and follow who changed what in its activity journal.",
  ],
];

/**
 * A small illustration per step. Its pieces pop in one after another when the step becomes active.
 * Changing `key` replays the animation each time the step is selected.
 */
function StepVisual({ index, on }: { index: number; on: boolean }) {
  const show = on ? "pop-in" : "opacity-0";
  const replay = on ? "on" : "off";

  if (index === 0) {
    return (
      <div key={replay} className="mt-6 flex flex-wrap gap-2" aria-hidden="true">
        {["PDF", "Web", "Video"].map((label, i) => (
          <span
            key={label}
            className={`${show} rounded-full bg-white px-3 py-1 text-xs font-medium text-gray-600 shadow-theme-xs dark:bg-white/10 dark:text-gray-300`}
            style={{ animationDelay: `${0.15 + i * 0.15}s` }}
          >
            {label}
          </span>
        ))}
      </div>
    );
  }

  if (index === 1) {
    return (
      <div key={replay} className="mt-6 rounded-xl bg-gray-50 p-3 dark:bg-white/5" aria-hidden="true">
        <div className={`${show} h-2 w-4/5 rounded-full bg-gray-300 dark:bg-white/20`} style={{ animationDelay: "0.1s" }} />
        <div className={`${show} mt-2 h-2 w-3/5 rounded-full bg-gray-300 dark:bg-white/20`} style={{ animationDelay: "0.25s" }} />
        <span
          className={`${show} mt-3 inline-flex rounded-md bg-primary-50 px-2 py-0.5 text-xs font-semibold text-primary-600 dark:bg-primary-500/15 dark:text-primary-300`}
          style={{ animationDelay: "0.4s" }}
        >
          [1] p. 4
        </span>
      </div>
    );
  }

  return (
    <div key={replay} className="mt-6 flex items-center" aria-hidden="true">
      {["AM", "SL", "JR"].map((initials, i) => (
        <span
          key={initials}
          className={`${show} -ml-2 inline-flex size-9 items-center justify-center rounded-full border-2 border-white bg-gradient-to-br from-primary-500 to-violet-500 text-xs font-bold text-white first:ml-0 dark:border-dark-secondary`}
          style={{ animationDelay: `${0.1 + i * 0.12}s` }}
        >
          {initials}
        </span>
      ))}
    </div>
  );
}

/**
 * Three steps. Scrolling fills the line and moves the active step along.
 * A step can also be chosen with the mouse, a tap or the keyboard (Enter or Space).
 */
export function HowItWorks() {
  const ref = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const r = el.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (window.innerHeight * 0.75 - r.top) / (r.height + window.innerHeight * 0.25)));
      el.style.setProperty("--p", p.toFixed(3));
      setActive(Math.min(STEPS.length - 1, Math.floor(p * STEPS.length)));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  const onKey = (e: KeyboardEvent<HTMLDivElement>, i: number) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setActive(i);
    }
  };

  return (
    <section id="how" ref={ref} className="relative overflow-hidden bg-white py-24 dark:bg-dark-primary">
      <div className="mx-auto max-w-[1100px] px-5">
        <SectionTitle
          title="From scattered sources to evidence-backed research"
          subtitle="ResearchMind AI brings your sources into one project, answers from them with citations, and keeps your research structured as it grows."
        />

        <div className="relative mt-16 grid gap-6 md:grid-cols-3">
          {/* Progress line between the step badges, drawn as the section scrolls (desktop only). */}
          <div aria-hidden className="absolute left-[16.6%] right-[16.6%] top-7 hidden h-0.5 rounded-full bg-gray-200 md:block dark:bg-white/10">
            <div className="h-full origin-left rounded-full bg-gradient-to-r from-primary-400 to-fuchsia-400" style={{ transform: "scaleX(var(--p, 0))" }} />
          </div>

          {STEPS.map(([icon, title, text, detail], i) => {
            const on = i <= active;
            // The outer element carries the reveal attribute and never changes its class,
            // so the reveal cannot be undone by a re-render.
            return (
              <div key={title} data-reveal style={{ transitionDelay: `${i * 120}ms` }} className="relative z-10">
                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={i === active}
                  onClick={() => setActive(i)}
                  onMouseEnter={() => setActive(i)}
                  onKeyDown={(e) => onKey(e, i)}
                  className={`h-full cursor-pointer rounded-[20px] border p-7 transition duration-500 ${
                    on
                      ? "border-primary-200 bg-white shadow-theme-lg dark:border-primary-500/40 dark:bg-dark-secondary"
                      : "border-gray-200 bg-gray-50 dark:border-white/10 dark:bg-white/[0.03]"
                  }`}
                >
                  <span
                    className={`inline-flex size-14 items-center justify-center rounded-2xl transition duration-500 ${
                      on ? "feature-icon" : "bg-gray-200 text-gray-400 dark:bg-white/10"
                    }`}
                  >
                    <Icon name={icon} className="size-6" />
                  </span>
                  <p className="mt-6 text-xs font-semibold uppercase tracking-wider text-primary-500">Step {i + 1}</p>
                  <h3 className="mt-2 text-xl font-semibold text-gray-800 dark:text-white/90">{title}</h3>
                  <p className="mt-3 text-sm leading-relaxed text-gray-600 dark:text-gray-300">{text}</p>
                  <StepVisual index={i} on={on} />
                  <p className="mt-5 text-sm leading-relaxed text-gray-500 dark:text-gray-400">{detail}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
