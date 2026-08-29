/** Domain models. No provider names appear in this module, ever. */

import type { ISODate } from "./dates";
import { addDays, addMonth } from "./dates";
import {
  applyRate,
  compareDecimals,
  divideDecimal,
  formatCents,
  normalizeDecimal,
  toCents,
} from "./money";

export type Classification =
  | "SALARY"
  | "GIG"
  | "INTERNAL_TRANSFER"
  | "REFUND"
  | "LOAN"
  | "GOVERNMENT"
  | "UNKNOWN";

export const ALWAYS_ELIGIBLE: Classification[] = ["SALARY", "GIG"];

export type Cadence = "WEEKLY" | "FORTNIGHTLY" | "MONTHLY" | "ONCE";

export type TargetType =
  | "OBLIGATION"
  | "BUFFER"
  | "INVESTMENT"
  | "GOAL"
  | "SPENDABLE"
  | "HOLD";

export type PlanStatus =
  | "PREVIEW"
  | "CONFIRMED"
  | "EXECUTING"
  | "SETTLED"
  | "PARTIAL"
  | "FAILED";

export type TransferStatus = "PENDING" | "SUBMITTED" | "SETTLED" | "FAILED";

export type ShareKind = "PERCENT" | "AMOUNT";

export type Region = "AU" | "US" | "UNSUPPORTED";

/**
 * One destination's cut of an incoming credit.
 *
 * Either a percentage of the credit or a flat amount off it, because people
 * think in both: "a fifth of whatever comes in" and "three hundred for rent"
 * are equally natural ways to describe the same intent, and forcing one into
 * the other means doing arithmetic the app should be doing.
 *
 * A share is a request, not a promise. It is capped by what its destination
 * can still absorb, and scaled down if the credit cannot cover every request.
 */
export interface Share {
  kind: ShareKind;
  /** A decimal string: a percentage, or whole currency units. */
  value: string;
}

export const requestedCents = (share: Share, incomeCents: number): number => {
  if (compareDecimals(share.value, "0") <= 0) return 0;
  if (share.kind === "PERCENT") {
    return applyRate(incomeCents, divideDecimal(share.value, 100));
  }
  return toCents(share.value);
};

export const describeShare = (share: Share): string => {
  if (share.kind === "PERCENT") {
    return `${normalizeDecimal(share.value)}% of each credit`;
  }
  return `${formatCents(requestedCents(share, 0))} of each credit`;
};

/** User-tunable policy. Never inferred from anything but explicit user choice. */
export interface Config {
  /** A decimal string, e.g. "0.10". */
  investment_rate: string;
  count_government_as_income: boolean;
  count_loans_as_income: boolean;
  automation_paused: boolean;
  /** Caps what bills may take from a single credit. Unset means they are funded
   * in full and first, which is the default and the safe one. */
  bills_share: Share | null;
  buffer_share: Share | null;
}

export const defaultConfig = (): Config => ({
  investment_rate: "0.10",
  count_government_as_income: false,
  count_loans_as_income: false,
  automation_paused: false,
  bills_share: null,
  buffer_share: null,
});

export const eligibleClassifications = (config: Config): Classification[] => {
  const eligible = [...ALWAYS_ELIGIBLE];
  if (config.count_government_as_income) eligible.push("GOVERNMENT");
  if (config.count_loans_as_income) eligible.push("LOAN");
  return eligible;
};

export interface IncomeEvent {
  id: string;
  account_id: string;
  source_txn_id: string;
  posted_at: ISODate;
  amount_cents: number;
  raw_description: string;
  classification: Classification;
  user_override: Classification | null;
}

export const effectiveClassification = (event: IncomeEvent): Classification =>
  event.user_override ?? event.classification;

export const isEligible = (event: IncomeEvent, config: Config): boolean =>
  eligibleClassifications(config).includes(effectiveClassification(event));

export const needsUserInput = (event: IncomeEvent): boolean =>
  effectiveClassification(event) === "UNKNOWN";

export interface Obligation {
  id: string;
  name: string;
  amount_cents: number;
  cadence: Cadence;
  next_due_date: ISODate;
  priority: number;
  funded_cents: number;
}

export const obligationShortfall = (obligation: Obligation): number => {
  const gap = obligation.amount_cents - obligation.funded_cents;
  return gap > 0 ? gap : 0;
};

export interface SafetyBuffer {
  target_cents: number;
  current_cents: number;
}

export const bufferShortfall = (buffer: SafetyBuffer): number => {
  const gap = buffer.target_cents - buffer.current_cents;
  return gap > 0 ? gap : 0;
};

export interface InvestmentGoal {
  destination_account_id: string | null;
  /** Settled transfers only. Submitted-but-unsettled never counts. */
  invested_cents: number;
}

export interface OptionalGoal {
  id: string;
  name: string;
  target_cents: number;
  saved_cents: number;
  priority: number;
  /** A fixed cut of each credit, if this goal should not simply take an even
   * slice of what is left. Unset is the normal case. */
  share: Share | null;
}

export const goalShortfall = (goal: OptionalGoal): number => {
  const gap = goal.target_cents - goal.saved_cents;
  return gap > 0 ? gap : 0;
};

export interface AllocationLine {
  /** Assigned as `{plan_id}:{index}` once the plan is sealed, so it is stable. */
  id: string;
  target_type: TargetType;
  target_id: string | null;
  label: string;
  amount_cents: number;
  /** Human-readable. This string drives the UI copy, so the engine writes it. */
  reason: string;
}

export interface AllocationPlan {
  id: string;
  income_event_id: string;
  created_at: string;
  status: PlanStatus;
  lines: AllocationLine[];
}

export const planTotal = (plan: AllocationPlan): number =>
  plan.lines.reduce((total, line) => total + line.amount_cents, 0);

export interface Transfer {
  id: string;
  allocation_line_id: string;
  idempotency_key: string;
  amount_cents: number;
  status: TransferStatus;
  provider_ref: string | null;
  failure_reason: string | null;
}

/**
 * Everything the engine needs to plan one income event.
 *
 * `cumulative_eligible_income_cents` is the total BEFORE the event being
 * planned; the engine adds the current event itself. Both this and
 * `investment.invested_cents` are always recomputed from the event log rather
 * than mutated in place, which is what makes reclassification correct for free.
 */
export interface LedgerState {
  obligations: Obligation[];
  buffer: SafetyBuffer;
  investment: InvestmentGoal;
  goals: OptionalGoal[];
  cumulative_eligible_income_cents: number;
  /** Precomputed by forecast.ts so the engine stays a pure function of its inputs. */
  forecast_daily_eligible_cents: number;
}

/** Roll to the next cycle. ONCE obligations retire, handled by the ledger. */
export const nextOccurrence = (current: ISODate, cadence: Cadence): ISODate => {
  if (cadence === "WEEKLY") return addDays(current, 7);
  if (cadence === "FORTNIGHTLY") return addDays(current, 14);
  if (cadence === "MONTHLY") return addMonth(current);
  return current;
};
