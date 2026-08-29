import { useEffect, useRef } from "react";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

/**
 * A slide-over panel.
 *
 * Editing your own setup deserves its own surface: doing it inline would put
 * five input fields permanently next to the numbers they change, and the page
 * would stop being a dashboard and start being a form.
 *
 * The parts that are easy to skip and make a dialog feel cheap when missing:
 * the background scroll is locked, focus moves in and is trapped, Escape and a
 * backdrop click both close it, and focus returns to whatever opened it. On a
 * narrow screen it becomes a bottom sheet, because a 400px drawer on a 375px
 * phone is just a page with a stripe down the side.
 */
export function Sheet({ open, onClose, title, subtitle, children, footer }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  /**
   * The close callback, held somewhere the effect below does not have to watch.
   *
   * Callers pass an inline arrow function, so `onClose` is a different value on
   * every render of the page behind the sheet, and every save made inside the
   * sheet re-renders that page. With `onClose` in the dependency list the setup
   * effect tore itself down and rebuilt on each of those renders, and its
   * teardown is the line that returns focus to whatever opened the dialog: the
   * caret jumped out of the field you were typing in and back onto the Adjust
   * button every time an edit saved. Only `open` should drive this effect.
   */
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement;

    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        /**
         * Whatever is focused inside the panel gets first refusal on Escape.
         *
         * This listener is on the document in the capture phase, so it runs
         * before anything inside the panel and `stopPropagation` down there
         * cannot reach it. Without the check, pressing Escape to abandon one
         * mistyped amount tore down the entire dialog and every other edit in
         * it. A field reverts and blurs on the first press; a second press
         * lands here, with focus no longer inside a scope, and closes the
         * sheet. `data-escape-scope` is how anything that is not a text field,
         * such as an open delete confirmation, claims the same right.
         */
        const active = document.activeElement;
        if (active instanceof HTMLElement && panel.current?.contains(active)) {
          if (
            active instanceof HTMLInputElement ||
            active.closest("[data-escape-scope]")
          ) {
            return;
          }
        }
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key !== "Tab" || !panel.current) return;

      // Trap. Without this, tabbing walks out of the dialog and into the page
      // behind it, which is still there and still clickable.
      const focusable = panel.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);

    /**
     * Focus the panel, not the first control in it.
     *
     * The first control in the markup is the close button, so focusing it meant
     * the dialog opened with the caret already on the one thing that throws the
     * dialog away, and a stray Enter or Space closed it. Focusing the container
     * announces the dialog and its title, leaves Tab to reach the controls in
     * order, and points the arrow keys at nothing that acts.
     */
    const raf = requestAnimationFrame(() => panel.current?.focus());

    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = overflow;
      cancelAnimationFrame(raf);
      (opener.current as HTMLElement | null)?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-end sm:items-stretch">
      <div
        className="animate-fade absolute inset-0 bg-black/70 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        style={{ overscrollBehavior: "contain" }}
        className={[
          "relative flex w-full flex-col bg-s1 shadow-2xl shadow-black/80 outline-none",
          // Phone: a bottom sheet that stops short of the top, so the page it
          // came from stays visible behind it and the thing still reads as a
          // layer over the app rather than a second page.
          "animate-slide-up sheet-height rounded-t-lg",
          // Tablet and up: the full-height drawer down the right edge.
          "sm:animate-slide-in sm:h-full sm:max-w-[26rem]",
          "sm:rounded-none sm:border-l sm:border-hairStrong",
        ].join(" ")}
      >
        {/* Grab handle. It does not drag, and is not pretending to: on a sheet
            that rises from the bottom edge it is the affordance that says this
            is dismissible, and its absence is what makes a mobile sheet feel
            like a page that got stuck. */}
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
          <span className="h-1 w-9 rounded-pill bg-white/15" />
        </div>

        <header className="hair-b flex items-start gap-4 px-5 pb-4 pt-3 sm:pt-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-lede font-medium text-ink">{title}</h2>
            {subtitle && (
              <p className="mt-0.5 text-caption leading-relaxed text-faint">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-1 -mt-1 shrink-0 rounded p-1.5 text-faint transition-colors hover:bg-s3 hover:text-ink"
          >
            <svg
              viewBox="0 0 14 14"
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <path d="M3.5 3.5l7 7M10.5 3.5l-7 7" strokeLinecap="round" />
            </svg>
          </button>
        </header>

        <div className="scroll-fade min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {children}
        </div>

        {footer && (
          <footer className="hair-t safe-bottom bg-s2 px-5 py-3.5">{footer}</footer>
        )}
      </div>
    </div>
  );
}
