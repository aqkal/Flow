import { useEffect, useRef, useState } from "react";

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Count a figure up to its new value.
 *
 * Money that snaps from one number to another gives no sense that anything
 * happened; money that rolls tells you which figures just moved and roughly by
 * how much, which is most of what someone wants to know after confirming a
 * plan.
 *
 * Driven by requestAnimationFrame against a wall clock rather than a per-frame
 * increment, so a slow frame shortens the animation instead of stretching it.
 * Honours prefers-reduced-motion by jumping straight to the value.
 */
export function useCountUp(target: number, duration = 620): number {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  const frame = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (prefersReducedMotion()) {
      from.current = target;
      setValue(target);
      return;
    }

    const origin = from.current;
    const delta = target - origin;
    if (delta === 0) return;

    const start = performance.now();

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      // Ease out quart: quick enough to feel responsive, settled enough to read.
      const eased = 1 - Math.pow(1 - t, 4);
      setValue(Math.round(origin + delta * eased));
      if (t < 1) {
        frame.current = requestAnimationFrame(tick);
      } else {
        from.current = target;
      }
    };

    frame.current = requestAnimationFrame(tick);
    return () => {
      if (frame.current) cancelAnimationFrame(frame.current);
      from.current = target;
    };
  }, [target, duration]);

  return value;
}
