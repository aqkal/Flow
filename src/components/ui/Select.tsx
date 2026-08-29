import { useEffect, useLayoutEffect, useRef, useState } from "react";

export interface Option {
  value: string;
  label: string;
  hint?: string;
}

interface Props {
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  label: string;
  disabled?: boolean;
}

let selectSeq = 0;

/**
 * A listbox, because a native select cannot be styled.
 *
 * The browser renders `<select>` options with the platform's own chrome, so on
 * a near-black interface it drops a white system menu into the middle of the
 * design. That single element was the loudest thing on the page.
 *
 * Rebuilt with the ARIA listbox pattern rather than a div soup: roving
 * selection with the arrow keys, Home and End, Enter and Space to commit,
 * Escape to cancel, focus returned to the trigger on close, and typeahead. It
 * behaves like the native control it replaces, which is the only thing that
 * justifies replacing one.
 */
export function Select({ value, options, onChange, label, disabled }: Props) {
  const [open, setOpen] = useState(false);
  // Stable per-instance prefix so aria-activedescendant can point at an option.
  const [uid] = useState(() => `sel-${++selectSeq}`);
  const [active, setActive] = useState(() =>
    Math.max(0, options.findIndex((o) => o.value === value)),
  );
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ query: "", at: 0 });
  const [panelMax, setPanelMax] = useState<number>();

  const selected = options.find((o) => o.value === value);

  // Close on any click that lands outside, which is what people expect and
  // what a focus-only check would miss.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  /**
   * Escape closes it from anywhere, not only from the trigger or the list.
   *
   * The keydown handlers below cover the normal path, but focus can end up
   * outside the component while the panel is still open, and an open menu that
   * ignores Escape is a trap. This is the backstop.
   */
  useEffect(() => {
    if (!open) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("keydown", escape, true);
    return () => document.removeEventListener("keydown", escape, true);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
  }, [open, options, value]);

  /**
   * Clamp the panel so it cannot run off the left edge.
   *
   * The panel is anchored right-0 to the trigger, so a CSS width cap does not
   * help: a 304px panel hanging off a trigger 195px from the left simply starts
   * at -109px. The only figure that bounds it is the distance from the viewport
   * edge to the trigger's right edge, and that has to be measured.
   */
  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const measure = () => {
      const rect = trigger.current?.getBoundingClientRect();
      if (rect) setPanelMax(Math.max(176, rect.right - 12));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    list.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const commit = (index: number) => {
    const option = options[index];
    if (option) onChange(option.value);
    setOpen(false);
    trigger.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    switch (e.key) {
      case "Escape":
        e.preventDefault();
        setOpen(false);
        trigger.current?.focus();
        break;
      case "ArrowDown":
        e.preventDefault();
        setActive((i) => Math.min(options.length - 1, i + 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive((i) => Math.max(0, i - 1));
        break;
      case "Home":
        e.preventDefault();
        setActive(0);
        break;
      case "End":
        e.preventDefault();
        setActive(options.length - 1);
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        commit(active);
        break;
      case "Tab":
        setOpen(false);
        break;
      default: {
        // Typeahead. Keystrokes within a second of each other build one query.
        if (e.key.length !== 1) return;
        const now = Date.now();
        const state = typed.current;
        state.query = now - state.at > 1000 ? e.key : state.query + e.key;
        state.at = now;
        const found = options.findIndex((o) =>
          o.label.toLowerCase().startsWith(state.query.toLowerCase()),
        );
        if (found >= 0) setActive(found);
      }
    }
  };

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKeyDown}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${uid}-list` : undefined}
        // Focus stays on the trigger while the panel is open, so this is the
        // only way a screen reader learns which option the arrows are on.
        aria-activedescendant={open ? `${uid}-opt-${active}` : undefined}
        aria-label={`${label}: ${selected?.label ?? ""}`}
        className={[
          "hair-box inline-flex h-9 select-none items-center gap-2 rounded bg-s1 px-3",
          "text-body text-muted transition-[background-color,border-color,color]",
          "duration-150 hover:border-hairStrong hover:bg-s2 hover:text-ink",
          "disabled:pointer-events-none disabled:opacity-50",
          open ? "border-hairStrong bg-s2 text-ink" : "",
        ].join(" ")}
      >
        <span className="truncate">{selected?.label ?? label}</span>
        <svg
          viewBox="0 0 12 12"
          className={`h-2.5 w-2.5 shrink-0 text-faint transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden="true"
        >
          <path d="M3 4.5 6 7.5 9 4.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <ul
          ref={list}
          id={`${uid}-list`}
          role="listbox"
          tabIndex={-1}
          aria-label={label}
          onKeyDown={onKeyDown}
          style={{ maxWidth: panelMax, overscrollBehavior: "contain" }}
          className="animate-rise absolute right-0 z-50 mt-1.5 max-h-72 w-[19rem] min-w-full overflow-auto rounded-lg border border-hairStrong bg-s2 p-1 shadow-2xl shadow-black/60"
        >
          {options.map((option, index) => {
            const isSelected = option.value === value;
            return (
              <li
                key={option.value}
                id={`${uid}-opt-${index}`}
                data-index={index}
                role="option"
                aria-selected={isSelected}
                onPointerEnter={() => setActive(index)}
                onClick={() => commit(index)}
                className={[
                  "flex cursor-pointer items-start gap-2 rounded-sm px-2.5 py-2",
                  "text-body transition-colors duration-100",
                  index === active ? "bg-white/[0.06] text-ink" : "text-muted",
                ].join(" ")}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{option.label}</span>
                  {option.hint && (
                    <span className="mt-0.5 line-clamp-2 block text-caption leading-snug text-faint">
                      {option.hint}
                    </span>
                  )}
                </span>
                {isSelected && (
                  <svg
                    viewBox="0 0 12 12"
                    className="mt-1 h-3 w-3 shrink-0 text-accent"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    aria-hidden="true"
                  >
                    <path d="M2.5 6.5 5 9l4.5-5.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
