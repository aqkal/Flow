import { useEffect, useState } from "react";
import type { AllocationLine, Plan } from "../api";
import { money } from "../api";
import { useCountUp } from "../useCountUp";
import { Button } from "./ui/Button";

/**
 * Destination colours, all desaturated.
 *
 * The chromatic accent belongs to the confirm button and nothing else, so no
 * row in this list is allowed to compete with the only irreversible control on
 * the page. These are markers, not decoration.
 */
const DOT: Record<string, string> = {
  OBLIGATION: "bg-[#7d8590]",
  BUFFER: "bg-[#8b7fd4]",
  INVESTMENT: "bg-[#3fb950]",
  GOAL: "bg-[#d29922]",
  SPENDABLE: "bg-[#4d5259]",
  HOLD: "bg-[#d29922]",
};

const BAR: Record<string, string> = {
  OBLIGATION: "bg-[#7d8590]",
  BUFFER: "bg-[#8b7fd4]",
  INVESTMENT: "bg-[#3fb950]",
  GOAL: "bg-[#d29922]",
  SPENDABLE: "bg-[#33383e]",
  HOLD: "bg-[#d29922]",
};

interface Props {
  plan: Plan;
  onReroute: (from: string, to: string, cents: number) => void;
  onConfirm: () => void;
  busy: boolean;
}

/**
 * The cascade, with the money still movable.
 *
 * Automation people cannot interrupt is automation they will not trust, so
 * nothing moves until this has been seen and approved.
 *
 * Two ways to move money, deliberately. Dragging is the nice gesture, but HTML5
 * drag and drop is unusable with a keyboard and does not exist on touch, so
 * every row is also a button: pick one up, then choose where it goes.
 */
function RowAmount({ cents }: { cents: number }) {
  const shown = useCountUp(cents, 460);
  return (
    <span
      className={`fig w-24 text-lede font-medium ${
        cents > 0 ? "text-ink" : "text-faint"
      }`}
    >
      {money(shown)}
    </span>
  );
}

/**
 * Autofocus is right on a desktop, where a keyboard is already there and the
 * amount field is unambiguously the next thing you want. On a phone it throws
 * the software keyboard over the list you are about to choose from, so it is
 * limited to pointers that can hover.
 */
const wantsAutoFocus = () =>
  typeof window !== "undefined" && window.matchMedia("(hover: hover)").matches;

export function SteeringWheel({ plan, onReroute, onConfirm, busy }: Props) {
  const [holding, setHolding] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [split, setSplit] = useState<Record<string, string>>({});

  const editable = plan.status === "PREVIEW";
  const total = Math.max(plan.total_cents, 1);

  useEffect(() => {
    const escape = (e: KeyboardEvent) => e.key === "Escape" && setHolding(null);
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);

  useEffect(() => setHolding(null), [plan.id, plan.status]);

  const amountFor = (source: AllocationLine) => {
    const typed = Number(split[source.id]);
    return Number.isFinite(typed) && typed > 0
      ? Math.min(Math.round(typed * 100), source.amount_cents)
      : source.amount_cents;
  };

  const place = (sourceId: string, target: AllocationLine) => {
    const source = plan.lines.find((l) => l.id === sourceId);
    setHolding(null);
    setOver(null);
    if (!source || source.id === target.id || source.amount_cents <= 0) return;
    onReroute(source.id, target.id, amountFor(source));
    setSplit((s) => ({ ...s, [source.id]: "" }));
  };

  const activate = (line: AllocationLine) => {
    if (!editable) return;
    if (holding === null) {
      if (line.amount_cents > 0) setHolding(line.id);
      return;
    }
    if (holding === line.id) return setHolding(null);
    place(holding, line);
  };

  const held = plan.lines.find((l) => l.id === holding);

  // A plan made entirely of held money has nothing to execute. Offering Confirm
  // here would be offering a button that cannot do anything: the answer the
  // app needs is in the review queue above, not down here.
  const awaitingReview = plan.lines.every((l) => l.target_type === "HOLD");
  /**
   * While the plan can still be edited, show every line including the empty
   * ones. They are destinations, not results.
   *
   * Filtering zeroes out made the wheel one-way: drag everything into
   * Investment and every other row disappeared, so there was nothing left to
   * drag it back to. Once the plan is locked the zeroes are just noise, so they
   * go.
   */
  const rows = editable
    ? plan.lines
    : plan.lines.filter((l) => l.amount_cents > 0);

  return (
    <section className="hair-box animate-rise overflow-hidden rounded-lg bg-s1">
      <header className="flex items-start justify-between gap-4 px-5 pb-4 pt-5">
        <div>
          <h2 className="text-lede font-medium text-ink">
            {awaitingReview
              ? "Waiting on you"
              : editable
                ? "Here is the plan"
                : "What happened"}
          </h2>
          {/* text-body, not Tailwind's text-sm. Both are 14px, but text-sm
              carries the stock line-height and tracking rather than the ones
              this project's scale defines, so it drifted a hair off every other
              paragraph on the page. */}
          {/* Which payment this is the plan for.
              A plan allocates one specific credit, and the panel used to say
              only "Here is the plan". That is unambiguous while a single credit
              is in flight and misleading the moment a second one is sitting in
              the review queue above: an unlabelled cascade under an unrelated
              payment reads as belonging to it. The amount and the bank's own
              description are what let someone tell the two apart. */}
          {plan.source && (
            <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-caption">
              <span className="fig font-medium text-muted">
                {plan.source.amount}
              </span>
              <span className="truncate font-mono text-faint">
                {plan.source.description}
              </span>
            </p>
          )}

          <p className="mt-1.5 text-body leading-relaxed text-subtle">
            {awaitingReview
              ? "Tell us what this credit is and a plan will appear."
              : !editable
                ? "Locked. Money can only be moved before you confirm."
                : held
                  ? `Holding ${money(amountFor(held))} from ${held.label}. Choose where it goes, or press Escape.`
                  : "Pick a row up, then choose where it goes. Dragging works too."}
          </p>
        </div>
        <span className="hair-box shrink-0 rounded-pill px-2 py-0.5 text-eyebrow text-faint">
          Simulated
        </span>
      </header>

      {/* The whole split in one bar, before the rows break it down. */}
      <div className="mx-5 flex h-1.5 gap-[2px] overflow-hidden rounded-pill">
        {rows
          .filter((l) => l.amount_cents > 0)
          .map((line) => (
            <div
              key={line.id}
              className={`h-full origin-left animate-sweep ${BAR[line.target_type]}`}
              style={{ width: `${(line.amount_cents / total) * 100}%` }}
              title={`${line.label} ${line.amount}`}
            />
          ))}
      </div>

      <ul className="stagger mt-1">
        {rows.map((line) => {
          const isHeld = holding === line.id;
          const isTarget = holding !== null && holding !== line.id;
          const lit = over === line.id && holding !== line.id;
          const pct = Math.round((line.amount_cents / total) * 100);

          return (
            <li
              key={line.id}
              draggable={editable && line.amount_cents > 0}
              onDragStart={() => setHolding(line.id)}
              onDragEnd={() => {
                setHolding(null);
                setOver(null);
              }}
              onDragOver={(e) => {
                if (!editable || holding === null) return;
                e.preventDefault();
                setOver(line.id);
              }}
              onDragLeave={() => setOver((id) => (id === line.id ? null : id))}
              onDrop={(e) => {
                e.preventDefault();
                if (holding) place(holding, line);
              }}
              className={[
                "relative hair-t transition-colors first:border-t-0",
                // A drag that also selects text smears highlight across the
                // rows behind it.
                holding !== null ? "select-none" : "",
                isHeld ? "bg-s3" : "",
                lit ? "bg-s2" : "",
                isTarget && !lit ? "hover:bg-s2" : "",
              ].join(" ")}
            >
              <button
                type="button"
                disabled={
                  !editable || busy || (holding === null && line.amount_cents <= 0)
                }
                onClick={() => activate(line)}
                aria-pressed={isHeld}
                aria-label={
                  isHeld
                    ? `${line.label}, holding ${line.amount}. Choose a destination.`
                    : isTarget
                      ? `Move money into ${line.label}`
                      : `${line.label}, ${line.amount}. Pick up to move.`
                }
                className="flex w-full items-center gap-3 px-5 py-3 text-left disabled:cursor-default"
              >
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-pill ${DOT[line.target_type]}`}
                />

                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-body font-medium text-ink">
                      {line.label}
                    </span>
                    {isHeld && (
                      <span className="shrink-0 rounded-sm bg-s3 px-1.5 py-px text-eyebrow text-muted">
                        holding
                      </span>
                    )}
                    {isTarget && (
                      <span className="shrink-0 text-eyebrow text-accent">
                        move here
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block truncate text-caption text-faint">
                    {line.reason}
                  </span>
                </span>

                <span className="flex shrink-0 items-baseline gap-2.5 text-right">
                  {line.amount_cents > 0 && (
                    <span className="fig w-8 text-[11px] text-faint">{pct}%</span>
                  )}
                  <RowAmount cents={line.amount_cents} />
                </span>
              </button>

              {/* Progressive disclosure. Showing an amount field on every row
                  at once doubles the height of the list and adds five inputs
                  nobody has asked for yet. It appears on the row you actually
                  picked up, where it is the obvious next question. */}
              {isHeld && (
                <div className="flex items-center gap-2 px-5 pb-3 pl-11 text-caption text-faint">
                  <span>Move</span>
                  <input
                    autoFocus={wantsAutoFocus()}
                    value={split[line.id] ?? ""}
                    onChange={(e) =>
                      setSplit((s) => ({ ...s, [line.id]: e.target.value }))
                    }
                    placeholder={(line.amount_cents / 100).toFixed(2)}
                    inputMode="decimal"
                    aria-label={`Amount to move from ${line.label}`}
                    // Matches the Field frame's focus treatment rather than
                    // inventing a third one: accent border plus a soft spread,
                    // and no offset ring to draw a box inside the box.
                    className="fig w-24 rounded-sm border border-hairStrong bg-canvas px-2 py-1 text-right text-caption text-ink outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-faint focus:border-accent focus:shadow-[0_0_0_3px_rgba(94,106,210,0.15)]"
                  />
                  <span>then choose a destination</span>
                </div>
              )}

            </li>
          );
        })}
      </ul>

      <footer className="hair-t flex flex-wrap items-center justify-between gap-3 bg-s2 px-5 py-3.5">
        <p className="text-caption text-faint">
          <span className="fig text-muted">{plan.total}</span> allocated · every cent
          accounted for
        </p>
        <div className="flex items-center gap-1">
          {held && (
            <Button variant="ghost" onClick={() => setHolding(null)}>
              Cancel
            </Button>
          )}
          {editable && awaitingReview ? (
            <span className="text-caption text-caution">
              Identify it first
            </span>
          ) : editable ? (
            <Button variant="primary" onClick={onConfirm} loading={busy}>
              Confirm
            </Button>
          ) : (
            <span className="flex items-center gap-2 text-caption text-pos">
              <span className="h-1.5 w-1.5 rounded-pill bg-pos" />
              {plan.status.toLowerCase()}
            </span>
          )}
        </div>
      </footer>
    </section>
  );
}
