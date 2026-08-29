import { useId } from "react";

interface Props {
  value: number;
  onChange: (percent: number) => void;
  disabled?: boolean;
}

const STEPS = [0, 5, 10, 15, 20, 25, 30, 40, 50];

/**
 * The investment split.
 *
 * A native `<input type="range">` on purpose. A hand-built slider means
 * reimplementing arrow keys, Home and End, page steps and the touch target, and
 * hand-built ones almost always ship without them. `accent-color` gets the
 * palette onto the native control, so the only thing given up is a few pixels
 * of thumb styling.
 *
 * Stepped at 5% rather than continuous: nobody means 13%, and discrete stops
 * make the control land where you intended instead of near it.
 */
export function RateSlider({ value, onChange, disabled }: Props) {
  const id = useId();
  const index = Math.max(
    0,
    STEPS.indexOf(STEPS.reduce((a, b) => (Math.abs(b - value) < Math.abs(a - value) ? b : a))),
  );

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-caption font-medium text-subtle">
          Invest this much of what you earn
        </label>
        <span className="fig text-lede font-medium text-ink">{value}%</span>
      </div>

      <input
        id={id}
        type="range"
        min={0}
        max={STEPS.length - 1}
        step={1}
        value={index}
        disabled={disabled}
        onChange={(e) => onChange(STEPS[Number(e.target.value)])}
        aria-valuetext={`${value} percent`}
        className="h-6 w-full cursor-pointer accent-accent disabled:opacity-50"
      />

      <div className="mt-1 flex justify-between">
        {STEPS.map((step) => (
          <button
            key={step}
            type="button"
            disabled={disabled}
            onClick={() => onChange(step)}
            aria-label={`Set to ${step} percent`}
            className={`fig -mx-1 rounded-sm px-1 text-[10px] tabular-nums transition-colors ${
              step === value
                ? "text-accent"
                : "text-faint hover:text-subtle disabled:hover:text-faint"
            }`}
          >
            {step}
          </button>
        ))}
      </div>
    </div>
  );
}
