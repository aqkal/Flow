import { useId } from "react";

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onCommit?: () => void;
  onEnter?: () => void;
  onEscape?: () => void;
  prefix?: string;
  suffix?: string;
  type?: "text" | "number" | "date";
  inputMode?: "text" | "decimal" | "numeric";
  placeholder?: string;
  error?: string | null;
  hint?: string;
  min?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}

/**
 * A labelled input.
 *
 * The label is a real `<label htmlFor>`, so the whole thing is a hit target and
 * screen readers name the field without an aria attribute standing in for
 * markup that should have been there.
 *
 * A currency prefix is drawn as static text inside the frame rather than typed
 * by the user. People type "1200", not "$1200", and a field that rejects one of
 * those is a field that argues with you.
 */
export function Field({
  label,
  value,
  onChange,
  onCommit,
  onEnter,
  onEscape,
  prefix,
  suffix,
  type = "text",
  inputMode,
  placeholder,
  error,
  hint,
  min,
  disabled,
  autoFocus,
}: Props) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div className="min-w-0">
      <label
        htmlFor={id}
        className="mb-1.5 block text-caption font-medium text-subtle"
      >
        {label}
      </label>

      {/* The focus treatment lives here, on the frame, as a border change plus a
          soft spread. A hard offset ring on a control that already has a border
          draws a second box around the first one; three pixels of low-alpha
          accent bleeding off the edge reads as the field lighting up instead. */}
      <div
        className={[
          "flex items-center gap-1.5 rounded border bg-canvas px-2.5",
          "transition-[border-color,box-shadow] duration-150",
          // The hover lift is scoped away from the focused state, and lives only
          // on the healthy branch. Tailwind emits both focus-within and plain
          // utilities before an arbitrary variant, so an unscoped `hover:`
          // would repaint the accent border grey the moment the pointer crossed
          // a focused field, and would paint over the red on a field that is
          // reporting an error.
          error
            ? "border-neg/60 focus-within:shadow-[0_0_0_3px_rgba(242,85,90,0.15)]"
            : "border-hairStrong focus-within:border-accent " +
              "focus-within:shadow-[0_0_0_3px_rgba(94,106,210,0.15)] " +
              (disabled ? "" : "[&:hover:not(:focus-within)]:border-white/20"),
          disabled ? "opacity-50" : "",
        ].join(" ")}
      >
        {prefix && (
          <span className="fig shrink-0 select-none text-body text-faint">
            {prefix}
          </span>
        )}
        <input
          id={id}
          type={type}
          inputMode={inputMode}
          value={value}
          disabled={disabled}
          autoFocus={autoFocus}
          placeholder={placeholder}
          min={min}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
          // Commit on blur or Enter, revert on Escape: the behaviour of a
          // spreadsheet cell, which is what a small inline amount field is.
          //
          // `onEnter` and `onEscape` exist because blurring is not saving. A
          // field inside an edit row needs Enter to mean "save this row" and
          // Escape to mean "throw the row away", and neither of those is
          // something the field can do to itself.
          onBlur={onCommit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
              onEnter?.();
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.currentTarget.blur();
              onEscape?.();
            }
          }}
          // The focus treatment lives on the wrapper via focus-within, so the
          // input must not draw a second one inside it. `outline-none` lands in
          // the utilities layer and so overrides the base :focus-visible rule.
          className="fig h-9 w-full min-w-0 bg-transparent text-body text-ink outline-none placeholder:text-faint"
        />
        {suffix && (
          <span className="shrink-0 select-none text-caption text-faint">
            {suffix}
          </span>
        )}
      </div>

      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-caption text-neg">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-caption text-faint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
