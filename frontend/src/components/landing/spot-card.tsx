"use client";

import type { CSSProperties, MouseEvent, ReactNode } from "react";

/**
 * Card with a soft light that follows the pointer (CSS `.spot` in globals.css).
 * It is also a [data-reveal] element, so it fades in on scroll like its siblings.
 */
export function SpotCard({ children, className = "", style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  const onMove = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
  };

  return (
    <div data-reveal onMouseMove={onMove} className={`spot relative overflow-hidden ${className}`} style={style}>
      {children}
    </div>
  );
}
