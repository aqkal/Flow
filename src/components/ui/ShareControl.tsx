import { useEffect, useState } from "react";
import type { Share, ShareKind } from "../../api";

interface Props {
  label: string;
  /** Distinguishes this control for screen readers when several share a label. */
  name?: string;
  share: Share | null;
  onChange: (share: { kind: ShareKind; value: string } | null) => void;
  disabled?: boolean;
}

/**
 * How much of each credit a destination takes.
 *
 * One control for two units, because people mean both. "A fifth of whatever
 * comes in" and "three hundred for rent" describe the same intent, and making
 * someone convert one into the other is asking them to do arithmetic the app
 * is already doing. The % / $ pair switches which one this is; the number stays
 * where it is so flipping units does not lose what was typed.
 *
 * Empty means no share, which is a real setting rather than a zero: a
 * destination with no share is simply not part of the split, and it reads
 * differently from one deliberately set to nothing.
 */
export function ShareControl({ label, name, share, onChange, disabled }: Props) {
  const [kind, setKind] = useState<ShareKind>(share?.kind ?? "PERCENT");
  const [value, setValue] = useState(share?.value ?? "");

  // The server is the source of truth: it clamps, rounds and can refuse. Adopt
  // whatever it settled on rather than leaving a local draft that disagrees.
  useEffect(() => {
    setKind(share?.kind ?? "PERCENT");
    setValue(share?.value ?? "");
  }, [share?.kind, share?.value]);

  const commit = (nextKind: ShareKind, nextValue: string) => {
    const trimmed = nextValue.trim().replace(/[$,%\s]/g, "");
    if (!trimmed) return onChange(null);
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    if (parsed === 0) return onChange(null);
    onChange({ kind: nextKind, value: trimmed });
  };

  return (
    <div className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-caption text-subtle">
        {label}
      </span>

      <div
        className={`flex items-center rounded border transition-[border-color,box-shadow] duration-150 ${
          disabled
            ? "border-hair opacity-50"
            : "border-hairStrong focus-within:border-accent focus-within:shadow-[0_0_0_3px_rgba(94,106,210,0.15)]"
        }`}
      >
        {kind === "AMOUNT" && (
          <span className="fig select-none pl-2 text-caption text-faint">$</span>
        )}
        <input
          value={value}
          disabled={disabled}
          inputMode="decimal"
          placeholder="0"
          aria-label={`${name ?? label} share`}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => setValue(e.target.value)}
          // Read the committed text off the event rather than out of state.
          // They are the same thing once React has re-rendered, and they are
          // not if focus leaves in the same tick the value changed -- at which
          // point the stale empty string reads as "no share" and silently
          // clears the one just typed.
          onBlur={(e) => commit(kind, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setValue(share?.value ?? "");
              e.currentTarget.blur();
            }
          }}
          className="fig h-8 w-14 bg-transparent px-2 text-right text-caption text-ink outline-none placeholder:text-faint"
        />
        {kind === "PERCENT" && (
          <span className="fig select-none pr-2 text-caption text-faint">%</span>
        )}
      </div>

      {/* Two units, one at a time. A segmented pair rather than a dropdown:
          there are exactly two options and both fit, so hiding one behind a
          menu costs a click and tells the user nothing. */}
      <div className="flex shrink-0 overflow-hidden rounded-sm border border-hair">
        {(["PERCENT", "AMOUNT"] as const).map((option) => (
          <button
            key={option}
            type="button"
            disabled={disabled}
            aria-pressed={kind === option}
            aria-label={option === "PERCENT" ? "As a percentage" : "As an amount"}
            onClick={() => {
              setKind(option);
              // Switching units re-commits what is already there, so flipping
              // % to $ changes the meaning of the number rather than losing it.
              commit(option, value);
            }}
            className={`h-8 w-7 text-caption transition-colors ${
              kind === option
                ? "bg-accent/15 text-ink"
                : "text-faint hover:text-subtle"
            }`}
          >
            {option === "PERCENT" ? "%" : "$"}
          </button>
        ))}
      </div>
    </div>
  );
}
