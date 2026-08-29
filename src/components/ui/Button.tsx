import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "quiet" | "danger";
type Size = "sm" | "md";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  children: ReactNode;
}

/**
 * One button, four voices.
 *
 * Every control on the page routes through here so that padding, radius, focus
 * ring, disabled treatment and transition timing cannot drift apart. Mismatched
 * buttons are the fastest way for an interface to look assembled rather than
 * designed.
 *
 * Only `primary` carries the accent, and there is at most one of those on
 * screen at a time, because it marks the single irreversible action.
 *
 * `danger` is the one exception to that, and it is not competing: it only ever
 * appears as the second half of a confirmation the user has already opened, in
 * place of the primary, never beside one. Destructive confirms were previously
 * borrowing the dashed `quiet` treatment, which is the same styling the demo
 * strip uses for a harmless replay button. "Delete this permanently" and "send
 * a test transaction" should not look alike.
 */
const VARIANT: Record<Variant, string> = {
  primary:
    "bg-accent text-white hover:bg-accent-hover active:bg-accent " +
    "disabled:bg-accent/40 disabled:text-white/60",
  secondary:
    "hair-box bg-s1 text-muted hover:border-hairStrong hover:bg-s2 hover:text-ink " +
    "active:bg-s3",
  ghost: "text-subtle hover:bg-s2 hover:text-ink active:bg-s3",
  quiet:
    "text-faint hover:text-ink border border-dashed border-hairStrong " +
    "hover:border-caution hover:text-caution",
  danger:
    "border border-neg/30 bg-neg/[0.08] text-neg " +
    "hover:border-neg/60 hover:bg-neg/[0.16] active:bg-neg/20",
};

// 32px and 36px tall. Below 32 the target gets hard to hit; the demo strip uses
// the smaller one because those controls are secondary to the product itself.
const SIZE: Record<Size, string> = {
  sm: "h-8 gap-1.5 px-2.5 text-caption rounded-sm",
  md: "h-9 gap-2 px-3.5 text-body rounded",
};

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  disabled,
  className = "",
  children,
  ...rest
}: Props) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={[
        "inline-flex select-none items-center justify-center whitespace-nowrap font-medium",
        // Only transform and opacity-adjacent properties animate; nothing here
        // triggers layout.
        "transition-[background-color,border-color,color,transform] duration-150",
        "active:scale-[0.985] disabled:pointer-events-none disabled:opacity-50",
        SIZE[size],
        VARIANT[variant],
        className,
      ].join(" ")}
      {...rest}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

function Spinner() {
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-3 w-3 shrink-0 animate-spin"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <path
        d="M14 8a6 6 0 0 0-6-6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
