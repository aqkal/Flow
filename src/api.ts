/**
 * The interface's view of the app.
 *
 * The types and the `api` object below are unchanged from the version that
 * talked to a FastAPI server over `/api`. What changed is what sits behind
 * them: `src/engine` is that server, ported to TypeScript and running in the
 * page. Every call is still async, still throws `ApiError` with the same status
 * codes, and still returns the same payloads, so no component above this file
 * knows or needs to know that nothing leaves the browser.
 */

import * as engine from "./engine/routes";
import { ApiError } from "./engine/errors";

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

export type ShareKind = "PERCENT" | "AMOUNT";

/**
 * One destination's cut of each credit.
 *
 * `value` is a percentage when the kind is PERCENT and whole currency units
 * when it is AMOUNT. `label` is the engine's own wording for it, so the
 * sentence a person reads is written in one place rather than reassembled in
 * the UI and drifting out of step with the engine.
 */
export interface Share {
  kind: ShareKind;
  value: string;
  label: string;
}

export type Classification =
  | "SALARY"
  | "GIG"
  | "INTERNAL_TRANSFER"
  | "REFUND"
  | "LOAN"
  | "GOVERNMENT"
  | "UNKNOWN";

export interface AllocationLine {
  id: string;
  target_type: TargetType;
  target_id: string | null;
  label: string;
  amount_cents: number;
  amount: string;
  reason: string;
  movable: boolean;
}

export interface Transfer {
  id: string;
  allocation_line_id: string;
  amount_cents: number;
  amount: string;
  status: "PENDING" | "SUBMITTED" | "SETTLED" | "FAILED";
  failure_reason: string | null;
}

export interface Plan {
  id: string;
  income_event_id: string;
  /** The credit this plan allocates. Null only if the event has been purged. */
  source: {
    description: string;
    amount_cents: number;
    amount: string;
    posted_at: string;
  } | null;
  status: PlanStatus;
  total_cents: number;
  total: string;
  lines: AllocationLine[];
  transfers: Transfer[];
  unallocated_cents: number;
  simulated: boolean;
}

export interface Income {
  id: string;
  posted_at: string;
  amount_cents: number;
  amount: string;
  description: string;
  classification: Classification;
  auto_classification: Classification;
  user_override: Classification | null;
  why: string;
  needs_review: boolean;
  eligible: boolean;
  plan_id: string | null;
  plan_status: PlanStatus | null;
}

export interface Obligation {
  id: string;
  name: string;
  amount_cents: number;
  amount: string;
  funded_cents: number;
  funded: string;
  shortfall_cents: number;
  shortfall: string;
  next_due_date: string;
  days_until_due: number;
  priority: number;
  cadence: string;
  warning: string | null;
  projected_short_cents: number;
  projected_short: string | null;
}

export interface AppStateSnapshot {
  today: string;
  persona: string | null;
  region: string | null;
  simulated: boolean;
  config: {
    investment_rate: string;
    investment_rate_label: string;
    count_government_as_income: boolean;
    count_loans_as_income: boolean;
    automation_paused: boolean;
    bills_share: Share | null;
    buffer_share: Share | null;
  };
  obligations: Obligation[];
  buffer: {
    target_cents: number;
    target: string;
    current_cents: number;
    current: string;
  };
  investment: {
    destination_account_id: string | null;
    invested_cents: number;
    invested: string;
    target_cents: number;
    target: string;
    behind_cents: number;
    behind: string;
  };
  goals: {
    id: string;
    name: string;
    target_cents: number;
    saved_cents: number;
    priority: number;
    share: Share | null;
  }[];
  /** What confirmed plans have left free to spend. No transfer moves it. */
  spendable_cents: number;
  spendable: string;
  cumulative_eligible_income_cents: number;
  cumulative_eligible_income: string;
  forecast_daily_cents: number;
  forecast_daily: string;
  warnings: string[];
}

export interface Persona {
  id: string;
  label: string;
  description: string;
}

/**
 * Run an engine call as if it were a request.
 *
 * Async because every caller already awaits it, and because keeping the seam
 * asynchronous is what would let a real API slide back in behind this file
 * without touching a single component.
 */
const call = async <T>(work: () => T): Promise<T> => work();

export const api = {
  personas: () => call(() => engine.personas() as { personas: Persona[] }),
  loadPersona: (persona: string, resetClock = false) =>
    call(() => engine.load(persona, resetClock)),
  setBillsShare: (share: { kind: ShareKind; value: string } | null) =>
    call(() =>
      engine.patchConfig(share ? { bills_share: share } : { clear_bills_share: true }),
    ),
  setGoalShare: (id: string, share: { kind: ShareKind; value: string } | null) =>
    call(() => engine.updateGoal(id, share ? { share } : { clear_share: true })),
  state: () => call(() => engine.appState() as AppStateSnapshot),
  income: () => call(() => engine.incomeList() as { income: Income[] }),
  inbox: () => call(() => engine.inbox() as { inbox: Income[]; count: number }),
  addIncome: (amount_cents: number, description: string, source_txn_id?: string) =>
    call(
      () =>
        engine.addIncome(amount_cents, description, source_txn_id) as {
          income: Income;
          plan: Plan;
        },
    ),
  reclassify: (id: string, classification: Classification) =>
    call(
      () => engine.reclassify(id, classification) as { income: Income; plan: Plan },
    ),
  plan: (id: string) => call(() => engine.getPlan(id) as Plan),
  reroute: (planId: string, from: string, to: string, cents: number) =>
    call(() => engine.reroute(planId, from, to, cents) as Plan),
  confirm: (planId: string) => call(() => engine.confirm(planId) as Plan),
  settleAll: () => call(() => engine.settleAll()),
  failTransfer: (id: string, reason: string) =>
    call(() => engine.failTransfer(id, reason)),
  setPaused: (automation_paused: boolean) =>
    call(() => engine.patchConfig({ automation_paused })),
  advanceClock: (days: number) => call(() => engine.advanceClock(days)),
  roll: () => call(() => engine.roll()),

  // --- customisation ---
  // Amounts arrive as strings of whole currency units, matching what a person
  // types. The engine turns them into integer cents; no float ever touches a
  // money value on either side.
  createGoal: (name: string, target: string, priority = 100) =>
    call(() => engine.createGoal({ name, target, priority })),
  updateGoal: (id: string, patch: { name?: string; target?: string; priority?: number }) =>
    call(() => engine.updateGoal(id, patch)),
  deleteGoal: (id: string) => call(() => engine.deleteGoal(id)),

  createObligation: (body: {
    name: string;
    amount: string;
    cadence: string;
    next_due_date: string;
    priority?: number;
  }) =>
    call(() =>
      engine.createObligation({
        ...body,
        cadence: body.cadence as "WEEKLY" | "FORTNIGHTLY" | "MONTHLY" | "ONCE",
      }),
    ),
  updateObligation: (
    id: string,
    patch: {
      name?: string;
      amount?: string;
      cadence?: string;
      next_due_date?: string;
      priority?: number;
    },
  ) =>
    call(() =>
      engine.updateObligation(id, {
        ...patch,
        cadence: patch.cadence as
          | "WEEKLY"
          | "FORTNIGHTLY"
          | "MONTHLY"
          | "ONCE"
          | undefined,
      }),
    ),
  deleteObligation: (id: string) => call(() => engine.deleteObligation(id)),

  setBufferTarget: (target: string) => call(() => engine.updateBuffer(target)),
  setInvestmentRate: (rate: number) =>
    call(() => engine.patchConfig({ investment_rate: (rate / 100).toFixed(4) })),
};

export { ApiError };

/**
 * Render an ISO date in the reader's own locale.
 *
 * The engine speaks ISO because that is unambiguous, but "2026-08-29" is not a
 * date format anyone reads for pleasure, and hardcoding "29 Aug" picks a
 * convention for people who may not use it.
 */
export const shortDate = (iso: string): string => {
  if (!iso) return "";
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
  }).format(date);
};

export const money = (cents: number): string => {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}$${(abs / 100).toLocaleString("en-AU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};
