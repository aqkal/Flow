import { useEffect, useRef, useState } from "react";
import { api, money, type AppStateSnapshot } from "../api";
import { useReveal } from "../useReveal";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";
import { RateSlider } from "./ui/RateSlider";
import { ShareControl } from "./ui/ShareControl";
import { Sheet } from "./ui/Sheet";

interface Props {
  open: boolean;
  onClose: () => void;
  state: AppStateSnapshot;
  onChanged: () => Promise<void>;
}

const CADENCES = ["WEEKLY", "FORTNIGHTLY", "MONTHLY", "ONCE"] as const;

/** Whole currency units, as typed. Empty and malformed both mean "not yet". */
function parseAmount(text: string): number | null {
  const cleaned = text.replace(/[$,\s]/g, "");
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * Everything the user is allowed to change about their own setup.
 *
 * Grouped by what the money does rather than by which table it lives in: the
 * split first because it is the product, then bills, then goals. Each edit
 * saves on its own and refreshes the page behind, so the numbers on the left
 * move as you change things and you never have to guess what a change did.
 */
export function Adjust({ open, onClose, state, onChanged }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rate, setRate] = useState(() =>
    Math.round(Number(state.config.investment_rate) * 100),
  );
  const [buffer, setBuffer] = useState(() =>
    (state.buffer.target_cents / 100).toString(),
  );
  const banner = useRef<HTMLDivElement>(null);

  /**
   * Bring the reason for a failure to the user rather than the other way round.
   *
   * The banner sits at the top of a panel that scrolls, and the edits most
   * likely to fail are the goal and bill rows at the bottom of it. Announcing
   * "Not saved" in the footer without ever showing why is worse than not
   * announcing it.
   */
  useEffect(() => {
    if (error) banner.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  useEffect(() => {
    if (!open) return;
    setRate(Math.round(Number(state.config.investment_rate) * 100));
    setBuffer((state.buffer.target_cents / 100).toString());
    setError(null);
  }, [open, state.config.investment_rate, state.buffer.target_cents]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not save.");
    } finally {
      setBusy(false);
    }
  };

  const commitRate = (next: number) => {
    setRate(next);
    void run(() => api.setInvestmentRate(next));
  };

  const commitBuffer = () => {
    const value = parseAmount(buffer);
    if (value === null) {
      setError("The buffer needs to be an amount, like 500.");
      return;
    }
    void run(() => api.setBufferTarget(String(value)));
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Adjust"
      subtitle="Changes apply to the next money that arrives. Nothing already settled moves."
      footer={
        <div className="flex items-center justify-between gap-3">
          {/* The only part of the panel that is always on screen. An edit made
              at the bottom of a long scroll needs to report back somewhere the
              user is already looking, not in a banner four sections above the
              fold. */}
          <span
            role="status"
            aria-live="polite"
            className={`min-w-0 truncate text-caption ${
              error ? "text-neg" : "text-faint"
            }`}
          >
            {error ? "Not saved" : busy ? "Saving…" : "Saved as you go"}
          </span>
          <Button onClick={onClose}>Done</Button>
        </div>
      }
    >
      {error && (
        <div
          ref={banner}
          role="alert"
          className="animate-rise mb-5 rounded border border-neg/25 bg-neg/[0.06] px-3 py-2 text-caption leading-relaxed text-neg"
        >
          {error}
        </div>
      )}

      <div className="space-y-9">
        <section>
          <h3 className="eyebrow mb-3">Your split</h3>
          <RateSlider value={rate} onChange={commitRate} disabled={busy} />
          <p className="mt-2 text-caption leading-relaxed text-faint">
            Taken from everything you earn, not from each payment. A lean week
            does not lose its contribution — the next good one catches it up.
          </p>

          <div className="mt-5">
            <Field
              label="Safety buffer target"
              value={buffer}
              onChange={setBuffer}
              onCommit={commitBuffer}
              prefix="$"
              inputMode="decimal"
              placeholder="500"
              disabled={busy}
              hint={`Currently holding ${state.buffer.current}.`}
            />
          </div>
        </section>

        <ObligationEditor state={state} busy={busy} run={run} />
        <GoalEditor state={state} busy={busy} run={run} />
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------------- bills

function ObligationEditor({
  state,
  busy,
  run,
}: {
  state: AppStateSnapshot;
  busy: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [due, setDue] = useState(state.today);
  const [cadence, setCadence] = useState<string>("MONTHLY");
  const form = useReveal<HTMLDivElement>(adding);

  const reset = () => {
    setAdding(false);
    setName("");
    setAmount("");
    setDue(state.today);
    setCadence("MONTHLY");
  };

  const create = async () => {
    const value = parseAmount(amount);
    if (!name.trim() || value === null || value <= 0) return;
    await run(() =>
      api.createObligation({
        name: name.trim(),
        amount: String(value),
        cadence,
        next_due_date: due,
      }),
    );
    reset();
  };

  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="eyebrow">Bills</h3>
        <span className="text-caption text-faint">funded first, soonest due</span>
      </div>

      {state.obligations.length === 0 && !adding && (
        <p className="mb-2 text-caption leading-relaxed text-faint">
          Nothing yet. Bills are funded before anything else, so adding them is
          what makes the rest of the split mean something.
        </p>
      )}

      <ul className="space-y-1">
        {state.obligations.map((o) => (
          <EditableRow
            key={o.id}
            name={o.name}
            amountCents={o.amount_cents}
            meta={`${o.cadence.toLowerCase()} · ${
              o.funded_cents > 0 ? `${o.funded} set aside` : "nothing set aside yet"
            }`}
            busy={busy}
            onRename={(next) => run(() => api.updateObligation(o.id, { name: next }))}
            onRetarget={(next) =>
              run(() => api.updateObligation(o.id, { amount: next }))
            }
            onRemove={() => run(() => api.deleteObligation(o.id))}
          />
        ))}
      </ul>

      {adding ? (
        // Raised off the panel, not sunk into it. A card on `canvas` is darker
        // than the `s1` sheet behind it, which reads as a hole rather than as
        // something sitting on top; the inputs inside it keep the recessed
        // treatment, which is where a well belongs.
        <div
          ref={form}
          // The scroll margin clears the fade the sheet draws where its content
          // meets the footer, so "fully in view" means fully legible.
          className="animate-rise mt-3 scroll-mb-6 space-y-3 rounded border border-hairStrong bg-s2 p-3"
        >
          <Field
            label="What is it?"
            value={name}
            onChange={setName}
            onEnter={create}
            onEscape={reset}
            autoFocus
            placeholder="Internet"
          />
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="How much"
              value={amount}
              onChange={setAmount}
              onEnter={create}
              onEscape={reset}
              prefix="$"
              inputMode="decimal"
              placeholder="89.90"
            />
            <Field label="Next due" value={due} onChange={setDue} type="date" />
          </div>
          <div>
            <span className="mb-1.5 block text-caption font-medium text-subtle">
              How often
            </span>
            <div className="flex flex-wrap gap-1.5">
              {CADENCES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCadence(c)}
                  aria-pressed={cadence === c}
                  // Selected is a tinted surface, not the solid accent. The
                  // filled accent belongs to the one irreversible action on
                  // screen, and here that is "Add bill" sitting eight pixels
                  // below: two solid accent blocks in one small form and
                  // neither of them reads as the thing to press.
                  className={`rounded-sm border px-2.5 py-1 text-caption capitalize transition-colors ${
                    cadence === c
                      ? "border-accent/50 bg-accent/15 text-ink"
                      : "border-hair text-subtle hover:border-hairStrong hover:text-ink"
                  }`}
                >
                  {c.toLowerCase()}
                </button>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-1.5">
            <Button size="sm" variant="ghost" onClick={reset}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={create}
              loading={busy}
              disabled={!name.trim() || parseAmount(amount) === null}
            >
              Add bill
            </Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="ghost" className="mt-2" onClick={() => setAdding(true)}>
          + Add a bill
        </Button>
      )}
    </section>
  );
}

// ------------------------------------------------------------------- goals

function GoalEditor({
  state,
  busy,
  run,
}: {
  state: AppStateSnapshot;
  busy: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const form = useReveal<HTMLDivElement>(adding);

  const reset = () => {
    setAdding(false);
    setName("");
    setTarget("");
  };

  const create = async () => {
    const value = parseAmount(target);
    if (!name.trim() || value === null || value <= 0) return;
    await run(() => api.createGoal(name.trim(), String(value)));
    reset();
  };

  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="eyebrow">Goals</h3>
        <span className="text-caption text-faint">
          split evenly unless you pin one
        </span>
      </div>

      {state.goals.length === 0 && !adding && (
        <p className="mb-2 text-caption leading-relaxed text-faint">
          Nothing yet. Goals divide whatever is left once your bills, buffer and
          investment are covered.
        </p>
      )}

      <ul className="space-y-1">
        {state.goals.map((g) => (
          <EditableRow
            key={g.id}
            name={g.name}
            amountCents={g.target_cents}
            meta={
              g.saved_cents > 0
                ? `${money(g.saved_cents)} saved`
                : "nothing saved yet"
            }
            busy={busy}
            onRename={(next) => run(() => api.updateGoal(g.id, { name: next }))}
            onRetarget={(next) => run(() => api.updateGoal(g.id, { target: next }))}
            onRemove={() => run(() => api.deleteGoal(g.id))}
            share={
              <ShareControl
                label="Takes"
                name={g.name}
                share={g.share}
                disabled={busy}
                onChange={(share) => void run(() => api.setGoalShare(g.id, share))}
              />
            }
          />
        ))}
      </ul>

      {adding ? (
        <div
          ref={form}
          className="animate-rise mt-3 scroll-mb-6 space-y-3 rounded border border-hairStrong bg-s2 p-3"
        >
          <Field
            label="What are you saving for?"
            value={name}
            onChange={setName}
            onEnter={create}
            onEscape={reset}
            autoFocus
            placeholder="New laptop"
          />
          <Field
            label="How much do you need?"
            value={target}
            onChange={setTarget}
            onEnter={create}
            onEscape={reset}
            prefix="$"
            inputMode="decimal"
            placeholder="2400"
          />
          <div className="flex justify-end gap-1.5">
            <Button size="sm" variant="ghost" onClick={reset}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={create}
              loading={busy}
              disabled={!name.trim() || parseAmount(target) === null}
            >
              Add goal
            </Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="ghost" className="mt-2" onClick={() => setAdding(true)}>
          + Add a goal
        </Button>
      )}
    </section>
  );
}

// ------------------------------------------------------------------- row

/**
 * One editable line.
 *
 * Edit in place rather than opening a second dialog on top of the first.
 *
 * Enter saves the row and Escape abandons it, from either field, because the
 * two fields are one edit: a name and an amount that have to be committed
 * together. Blur deliberately does nothing here, so that clicking Cancel is
 * still a cancel rather than a save followed by a button that has nothing left
 * to undo.
 */
function EditableRow({
  name,
  amountCents,
  meta,
  busy,
  onRename,
  onRetarget,
  onRemove,
  share = null,
}: {
  name: string;
  amountCents: number;
  meta: string;
  busy: boolean;
  onRename: (value: string) => void;
  onRetarget: (value: string) => void;
  onRemove: () => void;
  /** Optional per-credit share control, shown only in shares mode. */
  share?: React.ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(name);
  const [draftAmount, setDraftAmount] = useState(
    (amountCents / 100).toString(),
  );
  const [confirming, setConfirming] = useState(false);
  const row = useReveal<HTMLLIElement>(editing);

  useEffect(() => {
    setDraftName(name);
    setDraftAmount((amountCents / 100).toString());
  }, [name, amountCents]);

  const commit = () => {
    setEditing(false);
    if (draftName.trim() && draftName.trim() !== name) onRename(draftName.trim());
    const value = parseAmount(draftAmount);
    if (value !== null && Math.round(value * 100) !== amountCents) {
      onRetarget(String(value));
    }
  };

  const cancel = () => {
    setDraftName(name);
    setDraftAmount((amountCents / 100).toString());
    setEditing(false);
  };

  if (editing) {
    return (
      // Surface, not accent. Marking the open row with `border-accent/40` put a
      // third accent element on a card that already has an accent Save button
      // and an accent focus state on the field being typed into, so the eye had
      // no idea which one meant "act here". A step up the grey ladder says
      // "this row is open" without spending the one colour on it.
      <li
        ref={row}
        className="animate-rise scroll-mb-6 rounded border border-hairStrong bg-s2 p-3"
      >
        <div className="grid grid-cols-[1fr_7rem] gap-2">
          <Field
            label="Name"
            value={draftName}
            onChange={setDraftName}
            onEnter={commit}
            onEscape={cancel}
            autoFocus
          />
          <Field
            label="Amount"
            value={draftAmount}
            onChange={setDraftAmount}
            onEnter={commit}
            onEscape={cancel}
            prefix="$"
            inputMode="decimal"
          />
        </div>
        <div className="mt-2.5 flex justify-end gap-1.5">
          <Button size="sm" variant="ghost" onClick={cancel}>
            Cancel
          </Button>
          <Button size="sm" variant="primary" onClick={commit} loading={busy}>
            Save
          </Button>
        </div>
      </li>
    );
  }

  const rowBody = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body text-ink">{name}</span>
        <span className="block truncate text-caption text-faint">{meta}</span>
      </span>
      <span className="fig shrink-0 text-body text-muted">{money(amountCents)}</span>

      {confirming ? (
        // Focus goes to Keep, and Escape backs out. The trash icon that was
        // just pressed no longer exists, so without moving focus deliberately
        // it falls to the body and a keyboard user is dropped back at the top
        // of the panel. It goes to the safe half of the pair: a confirmation
        // that answers itself on a stray Enter is not a confirmation.
        <span
          data-escape-scope
          className="animate-rise flex shrink-0 items-center gap-1"
          onKeyDown={(e) => e.key === "Escape" && setConfirming(false)}
        >
          <Button
            size="sm"
            variant="ghost"
            autoFocus
            onClick={() => setConfirming(false)}
          >
            Keep
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={() => {
              setConfirming(false);
              onRemove();
            }}
          >
            Remove
          </Button>
        </span>
      ) : (
        <span className="flex shrink-0 items-center gap-0.5">
          <IconButton label={`Edit ${name}`} onClick={() => setEditing(true)}>
            <path d="M9.5 2.5l2 2L5 11H3V9l6.5-6.5z" />
          </IconButton>
          <IconButton
            label={`Remove ${name}`}
            tone="danger"
            onClick={() => setConfirming(true)}
          >
            <path d="M3 4h8M5.5 4V2.5h3V4M4.5 4l.5 7h4l.5-7" />
          </IconButton>
        </span>
      )}
    </>
  );

  // The share control gets a line of its own. It is three controls wide, and
  // sitting it beside the name and the amount pushed the row into a horizontal
  // scrollbar on a phone.
  if (share) {
    return (
      <li className="group rounded px-2.5 py-2 transition-colors hover:bg-s2">
        <div className="flex items-center gap-2">{rowBody}</div>
        <div className="mt-2">{share}</div>
      </li>
    );
  }

  return (
    <li className="group flex items-center gap-2 rounded px-2.5 py-2 transition-colors hover:bg-s2">
      {rowBody}
    </li>
  );
}

function IconButton({
  label,
  onClick,
  tone = "default",
  children,
}: {
  label: string;
  onClick: () => void;
  tone?: "default" | "danger";
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={[
        "rounded p-1.5 text-faint opacity-100",
        // `transition-colors` alone left the opacity change unanimated, so the
        // icons snapped into existence the instant the pointer crossed the row.
        "transition-[opacity,background-color,color] duration-150",
        // Visible on hover for pointers, but always present for keyboards and
        // touch: opacity-0 alone would hide it from anyone not using a mouse.
        "sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100",
        tone === "danger"
          ? "hover:bg-neg/10 hover:text-neg"
          : "hover:bg-s3 hover:text-ink",
      ].join(" ")}
    >
      <svg
        viewBox="0 0 14 14"
        className="h-3.5 w-3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {children}
      </svg>
    </button>
  );
}
