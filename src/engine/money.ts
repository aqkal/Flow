/**
 * Money is integer cents. No floats, ever.
 *
 * The Python original leaned on `decimal.Decimal` for the handful of places
 * where a rate meets an amount. JavaScript has no Decimal, and a float cannot
 * represent 0.1 exactly, so rates travel as strings and every multiplication
 * goes through BigInt at a fixed scale. The arithmetic below is exact for the
 * same reason the original was: a cent that rounds the wrong way is a cent
 * somebody has to explain.
 */

export const CENTS_PER_UNIT = 100;

/** A decimal number as an exact integer and the power of ten it is scaled by. */
interface Scaled {
  digits: bigint;
  scale: number;
}

const parseScaled = (value: string): Scaled => {
  const text = value.trim();
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(text)) {
    throw new TypeError(`not a decimal number: ${value}`);
  }
  const negative = text.startsWith("-");
  const unsigned = text.replace(/^[+-]/, "");
  const [whole, fraction = ""] = unsigned.split(".");
  const digits = BigInt(`${whole || "0"}${fraction}`);
  return { digits: negative ? -digits : digits, scale: fraction.length };
};

/** Divide, rounding half away from zero. Python's ROUND_HALF_UP. */
const divideHalfUp = (numerator: bigint, denominator: bigint): bigint => {
  const negative = numerator < 0n !== denominator < 0n;
  const a = numerator < 0n ? -numerator : numerator;
  const b = denominator < 0n ? -denominator : denominator;
  const quotient = a / b;
  const doubled = (a % b) * 2n;
  const rounded = doubled >= b ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
};

/** Divide, rounding half to even. Python's default for `format(x, "%")`. */
const divideHalfEven = (numerator: bigint, denominator: bigint): bigint => {
  const negative = numerator < 0n !== denominator < 0n;
  const a = numerator < 0n ? -numerator : numerator;
  const b = denominator < 0n ? -denominator : denominator;
  const quotient = a / b;
  const doubled = (a % b) * 2n;
  let rounded = quotient;
  if (doubled > b || (doubled === b && quotient % 2n === 1n)) {
    rounded = quotient + 1n;
  }
  return negative ? -rounded : rounded;
};

const pow10 = (exponent: number): bigint => 10n ** BigInt(exponent);

/**
 * Parse a money amount into integer cents.
 *
 * Accepts strings ("12.34", "-5") and whole numbers. A float that is not an
 * integer is refused on purpose: it cannot be trusted to mean what it prints.
 */
export const toCents = (amount: string | number): number => {
  if (typeof amount === "number") {
    if (!Number.isInteger(amount)) {
      throw new TypeError("floats are not accepted as money; pass a string");
    }
    return amount * CENTS_PER_UNIT;
  }
  const { digits, scale } = parseScaled(amount);
  return Number(divideHalfUp(digits * BigInt(CENTS_PER_UNIT), pow10(scale)));
};

/** Render cents for display. UI edge only. */
export const formatCents = (cents: number, symbol = "$"): string => {
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  const whole = Math.floor(absolute / CENTS_PER_UNIT);
  const part = absolute % CENTS_PER_UNIT;
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${symbol}${grouped}.${part.toString().padStart(2, "0")}`;
};

/**
 * Apply a rate (e.g. an investment percentage) to a cent amount.
 *
 * Rounds half-up to the nearest cent. Used for the investment target, where a
 * consistent, explainable rounding rule matters more than which rule it is.
 */
export const applyRate = (cents: number, rate: string): number => {
  const { digits, scale } = parseScaled(rate);
  return Number(divideHalfUp(BigInt(cents) * digits, pow10(scale)));
};

/**
 * Multiply a cent amount by a rate and truncate toward zero.
 *
 * Distinct from `applyRate`, which rounds half-up. The investment TARGET shown
 * on screen truncates, and the two have to stay told apart: a target that
 * rounded up would sit a cent above what the waterfall ever contributes, and
 * the panel would read "behind" forever.
 */
export const multiplyTruncate = (cents: number, rate: string): number => {
  const { digits, scale } = parseScaled(rate);
  const product = BigInt(cents) * digits;
  const divisor = pow10(scale);
  const negative = product < 0n;
  const absolute = negative ? -product : product;
  const quotient = absolute / divisor;
  return Number(negative ? -quotient : quotient);
};

/** Divide a decimal string by a whole number, keeping enough places to be exact
 * for the scales this app actually uses. */
export const divideDecimal = (value: string, by: number, places = 10): string => {
  const { digits, scale } = parseScaled(value);
  const scaled = digits * pow10(places);
  return unscale({ digits: scaled / BigInt(by), scale: scale + places });
};

const unscale = ({ digits, scale }: Scaled): string => {
  const negative = digits < 0n;
  const text = (negative ? -digits : digits).toString().padStart(scale + 1, "0");
  const whole = text.slice(0, text.length - scale) || "0";
  const fraction = scale > 0 ? text.slice(text.length - scale) : "";
  const joined = fraction ? `${whole}.${fraction}` : whole;
  return `${negative ? "-" : ""}${joined}`;
};

/**
 * Strip trailing zeros the way `Decimal.normalize()` does, but never into
 * exponent notation: `format(Decimal("20").normalize(), "f")` is "20", and a
 * number input cannot do anything with "2E+1".
 */
export const normalizeDecimal = (value: string): string => {
  const { digits, scale } = parseScaled(value);
  const text = unscale({ digits, scale });
  if (!text.includes(".")) return text;
  const trimmed = text.replace(/0+$/, "").replace(/\.$/, "");
  return trimmed === "-0" || trimmed === "" ? "0" : trimmed;
};

/** A rate as a whole percentage, the way Python renders `f"{rate:.0%}"`. */
export const formatRatePercent = (rate: string): string => {
  const { digits, scale } = parseScaled(rate);
  const whole = divideHalfEven(digits * 100n, pow10(scale));
  return `${whole}%`;
};

export const compareDecimals = (left: string, right: string): number => {
  const a = parseScaled(left);
  const b = parseScaled(right);
  const scale = Math.max(a.scale, b.scale);
  const lifted = (x: Scaled) => x.digits * pow10(scale - x.scale);
  const difference = lifted(a) - lifted(b);
  return difference === 0n ? 0 : difference > 0n ? 1 : -1;
};
