"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A number that counts smoothly to its new value (about 600 ms).
 * Used for prices and counters, so every change is visible rather than jumping.
 */
export function CountUp({ value, format = (n: number) => String(n) }: { value: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(value);
  const current = useRef(value);

  useEffect(() => {
    const from = current.current;
    if (from === value || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      current.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 600);
      const eased = 1 - Math.pow(1 - k, 3);
      const v = Math.round(from + (value - from) * eased);
      current.current = v;
      setShown(v);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return <>{format(shown)}</>;
}

/** Euro price for the plan cards, for example "€144". */
export function Montant({ valeur }: { valeur: number }) {
  return <CountUp value={valeur} format={(n) => `€${n}`} />;
}

/** Amount in minor units (cents) with its currency, for example "€384.00". */
export function formatMoney(cents: number, currency: string) {
  return new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);
}
