/**
 * Dates as plain ISO strings.
 *
 * The engine only ever needs whole days, and a `Date` carries a time zone that
 * would quietly shift a due date across midnight depending on where the browser
 * is. Everything below works on "YYYY-MM-DD" through UTC arithmetic, so a bill
 * due on the 5th is due on the 5th in Perth and in New York alike.
 */

export type ISODate = string;

const MS_PER_DAY = 86_400_000;

const toUTC = (iso: ISODate): number => {
  const [year, month, day] = iso.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
};

const fromUTC = (ms: number): ISODate => new Date(ms).toISOString().slice(0, 10);

export const today = (): ISODate => {
  const now = new Date();
  return fromUTC(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
};

export const addDays = (iso: ISODate, days: number): ISODate =>
  fromUTC(toUTC(iso) + days * MS_PER_DAY);

/** Whole days from `from` to `to`, the way `(a - b).days` reads in Python. */
export const daysBetween = (to: ISODate, from: ISODate): number =>
  Math.round((toUTC(to) - toUTC(from)) / MS_PER_DAY);

export const isBefore = (left: ISODate, right: ISODate): boolean => left < right;

export const minDate = (dates: ISODate[]): ISODate =>
  dates.reduce((earliest, candidate) => (candidate < earliest ? candidate : earliest));

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** `5 Mar`. Fixed English abbreviations, so the engine's own copy does not
 * change wording with the reader's locale halfway through a sentence. */
export const shortDate = (iso: ISODate): string => {
  const [, month, day] = iso.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]}`;
};

const daysInMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

/**
 * Same day next month, clamped to the last valid day.
 *
 * 31 Jan becomes 28/29 Feb rather than overflowing into March.
 */
export const addMonth = (iso: ISODate): ISODate => {
  const [year, month, day] = iso.split("-").map(Number);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const clamped = Math.min(day, daysInMonth(nextYear, nextMonth));
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
};
