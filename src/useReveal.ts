import { useEffect, useRef } from "react";

/**
 * Scroll something that has just opened fully into view.
 *
 * Progressive disclosure inside a scrolling panel has a failure mode: the thing
 * you revealed appears below the fold. Pressing "Add a goal" at the bottom of
 * the Adjust sheet opened a form whose Cancel and Add buttons sat under the
 * footer, so the form looked like it had no way to finish. The same happens to
 * an edit row, which is taller than the row it replaces.
 *
 * `block: "nearest"` scrolls the least it can to bring the whole element into
 * view, which means a form already fully visible does not move at all. That
 * matters more than it sounds: an interface that jumps when nothing needed to
 * move is worse than one that never scrolls.
 */
export function useReveal<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T>(null);

  useEffect(() => {
    if (!open) return;

    // Next frame, so the element has been laid out and has a real height. On
    // the frame it mounts, its box is still whatever the browser last knew.
    const frame = requestAnimationFrame(() => {
      const reduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      ref.current?.scrollIntoView({
        block: "nearest",
        behavior: reduced ? "auto" : "smooth",
      });
    });

    return () => cancelAnimationFrame(frame);
  }, [open]);

  return ref;
}
