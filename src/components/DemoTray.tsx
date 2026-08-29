import { useEffect, useState } from "react";
import { shortDate } from "../api";
import { Button } from "./ui/Button";

// The same 640px boundary Tailwind's `sm:` uses, named once so the
// component and the stylesheet cannot drift apart.
const PHONE = "(max-width: 639px)";

export interface Sample {
  label: string;
  cents: number;
  text: string;
}

interface Props {
  samples: Sample[];
  onCredit: (cents: number, text: string) => void;
  onReplay: () => void;
  onAdvance: (days: number) => void;
  canReplay: boolean;
  today: string;
  busy: boolean;
}

/**
 * Demo controls, kept out of the product.
 *
 * These fake a bank feed. Putting them in the main layout would make the whole
 * thing read as a test harness, so they live in a docked, collapsible strip
 * that is quieter than everything above it.
 */
export function DemoTray({
  samples,
  onCredit,
  onReplay,
  onAdvance,
  canReplay,
  today,
  busy,
}: Props) {
  /**
   * Open on a desktop, closed on a phone.
   *
   * Expanded, this strip wraps onto two rows and takes roughly a fifth of a
   * 375px screen, and it is sticky, so that fifth is gone for the whole session
   * while it sits on top of the product it is meant to be demonstrating. It is
   * a demo harness; it should not be the largest thing on the page.
   *
   * Measured with matchMedia against the same 640px breakpoint Tailwind uses,
   * and re-measured after mount rather than trusted once. A viewport read taken
   * during the first render can be wrong -- an embedded or backgrounded frame
   * reports a width of 0 until it has been laid out, which looks exactly like a
   * phone and left the tray shut on a full desktop window with no way back but
   * a click. The listener also handles a genuine resize or a rotation.
   */
  const [narrow, setNarrow] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia(PHONE).matches,
  );
  // Null until the user expresses a preference, after which it is theirs and
  // the viewport stops getting a vote.
  const [choice, setChoice] = useState<boolean | null>(null);

  useEffect(() => {
    const query = window.matchMedia(PHONE);
    const sync = () => setNarrow(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  const open = choice ?? !narrow;

  return (
    <div className="hair-t sticky bottom-0 z-20 mt-12 bg-canvas">
      <div className="mx-auto max-w-5xl px-6">
        <button
          type="button"
          onClick={() => setChoice(!open)}
          aria-expanded={open}
          className="group flex w-full items-center gap-3 py-3 text-left"
        >
          <span className="eyebrow transition-colors group-hover:text-subtle">
            Demo feed
          </span>
          <span className="h-px flex-1 bg-white/[0.07]" />
          <span className="fig text-caption text-faint">{shortDate(today)}</span>
          <svg
            viewBox="0 0 12 12"
            className={`h-2.5 w-2.5 text-faint transition-transform duration-200 ${
              open ? "" : "rotate-180"
            }`}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            aria-hidden="true"
          >
            <path d="M3 7.5 6 4.5 9 7.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        {open && (
          <div className="flex flex-wrap items-center gap-1.5 pb-4">
            {samples.map((sample) => (
              <Button
                key={sample.label}
                size="sm"
                disabled={busy}
                onClick={() => onCredit(sample.cents, sample.text)}
              >
                {sample.label}
              </Button>
            ))}

            {canReplay && (
              <Button
                size="sm"
                variant="quiet"
                disabled={busy}
                onClick={onReplay}
                title="Send the exact same bank transaction again"
              >
                Replay it
              </Button>
            )}

            <Button
              size="sm"
              disabled={busy}
              onClick={() => onAdvance(7)}
              className="ml-auto"
            >
              Skip a week
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
