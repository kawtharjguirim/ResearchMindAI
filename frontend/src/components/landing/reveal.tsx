"use client";

import { useEffect } from "react";

/**
 * Marks every [data-reveal] element with a data-visible attribute once it scrolls into view (fade-up effect).
 * It uses an attribute, not a class: React rewrites `className` when a component re-renders, which would
 * silently remove a class added here and leave the element hidden for good.
 */
export function RevealOnScroll() {
  useEffect(() => {
    const show = (el: Element) => el.setAttribute("data-visible", "");
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (reduce || !("IntersectionObserver" in window)) {
      document.querySelectorAll("[data-reveal]").forEach(show);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            show(entry.target);
            observer.unobserve(entry.target);
          }
        }),
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" },
    );

    const watched = new WeakSet<Element>();
    const watch = () => {
      document.querySelectorAll("[data-reveal]:not([data-visible])").forEach((el) => {
        if (watched.has(el)) return;
        watched.add(el);
        observer.observe(el);
      });
    };
    watch();

    // Elements added later (client-side rendering, re-mounted sections) are picked up as well.
    const mutations = new MutationObserver(watch);
    mutations.observe(document.body, { childList: true, subtree: true });

    return () => {
      mutations.disconnect();
      observer.disconnect();
    };
  }, []);

  return null;
}
