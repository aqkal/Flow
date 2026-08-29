/**
 * Income forecasting for irregular earners.
 *
 * A mean is wrecked by a single big gig payment. The obvious fix is a median of
 * daily income, but for gig work most days are zero, so that median collapses to
 * zero and the forecast becomes useless.
 *
 * Weekly buckets fix the zeros: few weeks are entirely empty, and a week is the
 * unit people already think in ("a typical week I make about X"). But a plain
 * MEDIAN of those buckets turned out to be biased, because a payment cadence
 * that does not divide into seven makes weeks alternate between two and three
 * payments and the median snaps to whichever is more common. Measured at -14%
 * for money every third day and +14% for money every fourth. The positive
 * direction is the dangerous one: it makes an obligation look covered when it
 * is not.
 *
 * So we take a WINSORIZED MEAN instead. Buckets are capped at twice the median
 * before averaging, which keeps the mean's accuracy on regular income while
 * clipping a windfall down to something that cannot dominate the estimate.
 */

import type { ISODate } from "./dates";
import { addDays, daysBetween, minDate } from "./dates";
import type { Config, IncomeEvent } from "./models";
import { isEligible } from "./models";

export const DEFAULT_WINDOW_DAYS = 60;
const MIN_WEEKS_FOR_MEDIAN = 2;
const WINDFALL_CAP_MULTIPLE = 2;

const eligibleInWindow = (
  events: IncomeEvent[],
  config: Config,
  start: ISODate,
  end: ISODate,
): IncomeEvent[] =>
  events.filter(
    (event) =>
      isEligible(event, config) &&
      start <= event.posted_at &&
      event.posted_at < end &&
      event.amount_cents > 0,
  );

/**
 * Total eligible income per complete 7-day bucket, counting back from today.
 *
 * Empty weeks are kept as zeros. For someone with irregular income a dry week
 * is signal, not missing data.
 */
export const weeklyTotalsCents = (
  events: IncomeEvent[],
  config: Config,
  today: ISODate,
  weeks: number,
): number[] => {
  const buckets: number[] = [];
  for (let week = 0; week < weeks; week += 1) {
    const end = addDays(today, -7 * week);
    const start = addDays(end, -7);
    buckets.push(
      eligibleInWindow(events, config, start, end).reduce(
        (total, event) => total + event.amount_cents,
        0,
      ),
    );
  }
  return buckets;
};

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

/**
 * Winsorized mean: cap each week at twice the median, then average.
 *
 * The cap is what makes one enormous payment stop mattering. Averaging the
 * capped values, rather than taking the median outright, is what keeps regular
 * earners from being systematically mis-estimated.
 */
export const typicalWeekCents = (buckets: number[]): number => {
  if (buckets.length === 0) return 0;
  const midpoint = median(buckets);
  const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);
  if (midpoint <= 0) {
    // Mostly dry weeks. Capping at zero would erase the earning weeks entirely,
    // so fall back to a plain average.
    return Math.trunc(total(buckets) / buckets.length);
  }
  const cap = Math.trunc(midpoint * WINDFALL_CAP_MULTIPLE);
  return Math.trunc(
    total(buckets.map((bucket) => Math.min(bucket, cap))) / buckets.length,
  );
};

/**
 * Expected eligible income per day.
 *
 * Returns 0 when there is no history at all. That is deliberate: with nothing
 * to go on, every obligation reads as projected-short and the safeguard gates
 * investing until we have actually seen the user earn something.
 */
export const forecastDailyEligibleCents = (
  events: IncomeEvent[],
  config: Config,
  today: ISODate,
  historyStart: ISODate | null = null,
  windowDays: number = DEFAULT_WINDOW_DAYS,
): number => {
  if (events.length === 0) return 0;

  const earliest = minDate(events.map((event) => event.posted_at));
  const start = historyStart ?? earliest;
  const observedDays = Math.min(daysBetween(today, start), windowDays);
  if (observedDays <= 0) return 0;

  const weeks = Math.floor(observedDays / 7);
  if (weeks >= MIN_WEEKS_FOR_MEDIAN) {
    return Math.floor(typicalWeekCents(weeklyTotalsCents(events, config, today, weeks)) / 7);
  }

  const windowStart = addDays(today, -observedDays);
  const total = eligibleInWindow(events, config, windowStart, today).reduce(
    (sum, event) => sum + event.amount_cents,
    0,
  );
  return Math.floor(total / observedDays);
};
