/**
 * The surface the interface calls.
 *
 * Thin on purpose. Every entry point is a translation of a ledger call; no
 * allocation logic lives here. This file is the browser's stand-in for the HTTP
 * layer, so it keeps that layer's shapes exactly: the same payloads, the same
 * validation, the same status codes on refusal. The interface above it cannot
 * tell the difference, and the engine below it was never told there was one.
 */

import { classify, explain } from "./classification";
import type { ISODate } from "./dates";
import { daysBetween, today as realToday } from "./dates";
import { ApiError } from "./errors";
import { FixtureDataConnector, UnknownPersona } from "./fixtures";
import { UnsupportedRegion, loadPersona, makeIncome } from "./bootstrap";
import { Ledger, LedgerError } from "./ledger";
import type {
  AllocationPlan,
  Cadence,
  Classification,
  IncomeEvent,
  Obligation,
  OptionalGoal,
  Share,
  ShareKind,
} from "./models";
import {
  describeShare,
  effectiveClassification,
  isEligible,
  needsUserInput,
  planTotal,
} from "./models";
import {
  compareDecimals,
  formatCents,
  formatRatePercent,
  multiplyTruncate,
  normalizeDecimal,
  toCents,
} from "./money";
import { ProviderUnavailable } from "./payments";
import { DuplicateIncome } from "./store";
import { session } from "./session";
import { uniqueId } from "./ids";

const MAX_AMOUNT = "10000000";

// ------------------------------------------------------------------ payloads

export interface ShareInput {
  kind: ShareKind;
  /** A percentage when kind is PERCENT and whole currency units when it is
   * AMOUNT, matching how the rest of this surface takes money from a person. */
  value: string;
}

export interface ConfigPatch {
  investment_rate?: string;
  count_government_as_income?: boolean;
  count_loans_as_income?: boolean;
  automation_paused?: boolean;
  // An absent share is left alone; clearing one is an explicit `clear_*` flag,
  // because "not mentioned" and "remove it" are different intentions and one
  // nullable field cannot express both.
  bills_share?: ShareInput | null;
  buffer_share?: ShareInput | null;
  clear_bills_share?: boolean;
  clear_buffer_share?: boolean;
}

export interface GoalInput {
  name: string;
  /** Whole currency units, because that is what a person types. It becomes
   * integer cents at this boundary and never travels as anything else. */
  target: string;
  priority?: number;
  share?: ShareInput | null;
}

export interface GoalPatch {
  name?: string;
  target?: string;
  priority?: number;
  share?: ShareInput | null;
  clear_share?: boolean;
}

export interface ObligationInput {
  name: string;
  amount: string;
  cadence?: Cadence;
  next_due_date: ISODate;
  priority?: number;
}

export interface ObligationPatch {
  name?: string;
  amount?: string;
  cadence?: Cadence;
  next_due_date?: ISODate;
  priority?: number;
}

// ---------------------------------------------------------------- validation

const requireName = (name: string): string => {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > 60) {
    throw new ApiError("a name has to be between 1 and 60 characters", 422);
  }
  return trimmed;
};

const requireAmount = (value: string): string => {
  if (!/^\s*\d+(\.\d+)?\s*$/.test(value)) {
    throw new ApiError("that is not an amount we can read", 422);
  }
  const trimmed = value.trim();
  if (compareDecimals(trimmed, "0") <= 0 || compareDecimals(trimmed, MAX_AMOUNT) > 0) {
    throw new ApiError("that amount is out of range", 422);
  }
  return trimmed;
};

const requirePriority = (priority: number | undefined): number => {
  const value = priority ?? 100;
  if (!Number.isInteger(value) || value < 1 || value > 999) {
    throw new ApiError("priority has to be a whole number between 1 and 999", 422);
  }
  return value;
};

const toShare = (input: ShareInput): Share => {
  if (!/^\s*-?\d+(\.\d+)?\s*$/.test(input.value)) {
    throw new ApiError("that is not a share we can read", 422);
  }
  const value = input.value.trim();
  if (compareDecimals(value, "0") < 0) {
    throw new ApiError("a share cannot be negative", 422);
  }
  if (input.kind === "PERCENT" && compareDecimals(value, "100") > 0) {
    throw new ApiError("a percentage share cannot exceed 100", 422);
  }
  return { kind: input.kind, value };
};

const cents = (value: string): number => toCents(requireAmount(value));

const slug = (name: string, existing: Set<string>): string => {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "-")
      .replace(/^-+|-+$/g, "") || "item";
  if (!existing.has(base)) return base;
  return `${base}-${uniqueId("goal").slice(-4)}`;
};

// -------------------------------------------------------------- presentation

/** A share as the interface needs it: the raw parts to edit, and words to show. */
const renderShare = (share: Share | null) =>
  share === null
    ? null
    : {
        kind: share.kind,
        value: normalizeDecimal(share.value),
        label: describeShare(share),
      };

const renderPlan = (plan: AllocationPlan, ledger: Ledger) => {
  // Which credit this plan is for.
  //
  // A plan is an allocation of one specific payment, but nothing in the payload
  // said which, so the interface could only render it as "the plan". With two
  // credits in flight, one sitting unidentified in the review queue and a
  // second already planned, the screen showed an unlabelled cascade directly
  // beneath an unrelated payment, and the obvious reading was that they were
  // the same money.
  const source = ledger.store.incomeEvent(plan.income_event_id);

  return {
    id: plan.id,
    income_event_id: plan.income_event_id,
    source:
      source === null
        ? null
        : {
            description: source.raw_description,
            amount_cents: source.amount_cents,
            amount: formatCents(source.amount_cents),
            posted_at: source.posted_at,
          },
    status: plan.status,
    total_cents: planTotal(plan),
    total: formatCents(planTotal(plan)),
    lines: plan.lines.map((line) => ({
      id: line.id,
      target_type: line.target_type,
      target_id: line.target_id,
      label: line.label,
      amount_cents: line.amount_cents,
      amount: formatCents(line.amount_cents),
      reason: line.reason,
      movable: line.target_type !== "HOLD",
    })),
    transfers: ledger.store.transfersForPlan(plan.id).map((transfer) => ({
      id: transfer.id,
      allocation_line_id: transfer.allocation_line_id,
      amount_cents: transfer.amount_cents,
      amount: formatCents(transfer.amount_cents),
      status: transfer.status,
      failure_reason: transfer.failure_reason,
    })),
    unallocated_cents: ledger.unallocatedCents(plan.id),
    simulated: true,
  };
};

const renderIncome = (event: IncomeEvent, ledger: Ledger) => {
  const plan = ledger.store.planForIncome(event.id);
  const result = classify(event.raw_description);
  return {
    id: event.id,
    posted_at: event.posted_at,
    amount_cents: event.amount_cents,
    amount: formatCents(event.amount_cents),
    description: event.raw_description,
    classification: effectiveClassification(event),
    auto_classification: event.classification,
    user_override: event.user_override,
    why: explain(result),
    needs_review: needsUserInput(event),
    eligible: isEligible(event, ledger.store.config()),
    plan_id: plan ? plan.id : null,
    plan_status: plan ? plan.status : null,
  };
};

/** Ledger refusals carry a status; everything else is a bug, not a message. */
const asApiError = (error: unknown, status: number): ApiError => {
  if (error instanceof ApiError) return error;
  if (error instanceof LedgerError) return new ApiError(error.message, status);
  throw error;
};

// ------------------------------------------------------------- entry points

export const personas = () => ({
  personas: FixtureDataConnector.available().map((name) => {
    const connector = new FixtureDataConnector(name);
    return { id: name, label: connector.label, description: connector.description };
  }),
});

export const load = (persona: string, resetClock = false) => {
  const state = session();

  // Before the load, not after: obligation due dates are anchored to the clock,
  // so rewinding afterwards would leave every bill dated relative to a day that
  // no longer exists.
  if (resetClock) state.today = realToday();

  // Shares are a preference, not demo data. Loading a persona rewrites the
  // whole settings row from the fixture, which silently threw them away.
  // Clearing the ledger should clear the ledger.
  const previous = state.store.config();

  let summary;
  try {
    summary = loadPersona(state.store, persona, state.today);
  } catch (error) {
    if (error instanceof UnknownPersona) throw new ApiError(error.message, 404);
    // The refused persona must NOT become the current one. 422, not 500: the
    // account is understood perfectly well; it is simply somewhere Flow cannot
    // legally move money, and the user should be told that in words rather than
    // shown a crash.
    if (error instanceof UnsupportedRegion) throw new ApiError(error.message, 422);
    throw error;
  }

  state.store.saveConfig({
    ...state.store.config(),
    bills_share: previous.bills_share,
    buffer_share: previous.buffer_share,
  });

  state.persona = persona;
  state.region = summary.region;
  state.resetPayments();
  return summary;
};

export const appState = () => {
  const state = session();
  const ledger = state.ledger;
  const today = state.today;
  const snapshot = ledger.state(today);
  const config = state.store.config();
  const warnings = ledger.warnings(today);

  const target = multiplyTruncate(
    snapshot.cumulative_eligible_income_cents,
    config.investment_rate,
  );
  const behind = Math.max(0, target - snapshot.investment.invested_cents);

  return {
    today,
    simulated: true,
    // The single source of truth for which persona is loaded. The interface
    // showing a hardcoded default meant the label could describe a persona that
    // was never loaded.
    persona: state.persona,
    region: state.region,
    config: {
      investment_rate: config.investment_rate,
      investment_rate_label: formatRatePercent(config.investment_rate),
      count_government_as_income: config.count_government_as_income,
      count_loans_as_income: config.count_loans_as_income,
      automation_paused: config.automation_paused,
      bills_share: renderShare(config.bills_share),
      buffer_share: renderShare(config.buffer_share),
    },
    obligations: snapshot.obligations.map((obligation) => {
      const warning = warnings.get(obligation.id);
      const shortfall = Math.max(0, obligation.amount_cents - obligation.funded_cents);
      return {
        id: obligation.id,
        name: obligation.name,
        amount_cents: obligation.amount_cents,
        amount: formatCents(obligation.amount_cents),
        funded_cents: obligation.funded_cents,
        funded: formatCents(obligation.funded_cents),
        shortfall_cents: shortfall,
        shortfall: formatCents(shortfall),
        next_due_date: obligation.next_due_date,
        days_until_due: daysBetween(obligation.next_due_date, today),
        priority: obligation.priority,
        cadence: obligation.cadence,
        warning: warning ? warning.reason : null,
        projected_short_cents: warning ? warning.gap_cents : 0,
        projected_short: warning ? formatCents(warning.gap_cents) : null,
      };
    }),
    buffer: {
      target_cents: snapshot.buffer.target_cents,
      target: formatCents(snapshot.buffer.target_cents),
      current_cents: snapshot.buffer.current_cents,
      current: formatCents(snapshot.buffer.current_cents),
    },
    investment: {
      destination_account_id: snapshot.investment.destination_account_id,
      invested_cents: snapshot.investment.invested_cents,
      invested: formatCents(snapshot.investment.invested_cents),
      target_cents: target,
      target: formatCents(target),
      behind_cents: behind,
      behind: formatCents(behind),
    },
    goals: snapshot.goals.map((goal) => ({
      id: goal.id,
      name: goal.name,
      target_cents: goal.target_cents,
      saved_cents: goal.saved_cents,
      priority: goal.priority,
      share: renderShare(goal.share),
    })),
    // Read straight off the store rather than through the ledger state: the
    // engine does not need to know what has already been spent in order to plan
    // the next credit, and putting it in the snapshot would suggest it does.
    spendable_cents: ledger.store.spendableCents(),
    spendable: formatCents(ledger.store.spendableCents()),
    cumulative_eligible_income_cents: snapshot.cumulative_eligible_income_cents,
    cumulative_eligible_income: formatCents(snapshot.cumulative_eligible_income_cents),
    forecast_daily_cents: snapshot.forecast_daily_eligible_cents,
    forecast_daily: formatCents(snapshot.forecast_daily_eligible_cents),
    warnings: [...warnings.values()].map((warning) => warning.reason),
  };
};

export const incomeList = () => {
  const ledger = session().ledger;
  const events = ledger.store
    .incomeEvents()
    .filter((event) => ledger.store.planForIncome(event.id) !== null)
    .map((event) => renderIncome(event, ledger));
  events.reverse();
  return { income: events };
};

/** Credits the classifier would not guess at. A first-class queue, not an error
 * state: showing the uncertainty is the honest thing to do. */
export const inbox = () => {
  const ledger = session().ledger;
  const pending = ledger.store
    .incomeEvents()
    .filter(
      (event) => needsUserInput(event) && ledger.store.planForIncome(event.id) !== null,
    )
    .map((event) => renderIncome(event, ledger));
  pending.reverse();
  return { inbox: pending, count: pending.length };
};

export const addIncome = (
  amountCents: number,
  description: string,
  sourceTxnId?: string,
  postedAt?: ISODate,
) => {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new ApiError("a credit has to be a positive amount", 422);
  }
  const state = session();
  const ledger = state.ledger;
  const accounts = ledger.store.incomeEvents();
  const accountId = accounts.length > 0 ? accounts[0].account_id : "acct-everyday";
  const event = makeIncome(
    accountId,
    amountCents,
    description,
    postedAt ?? state.today,
    sourceTxnId ?? null,
  );
  let plan;
  try {
    plan = ledger.ingest(event, state.today);
  } catch (error) {
    if (error instanceof DuplicateIncome) throw new ApiError(error.message, 409);
    throw error;
  }
  const stored = ledger.store.incomeEvent(event.id);
  return {
    income: renderIncome(stored as IncomeEvent, ledger),
    plan: renderPlan(plan, ledger),
  };
};

export const reclassify = (eventId: string, classification: Classification) => {
  const state = session();
  const ledger = state.ledger;
  let plan;
  try {
    plan = ledger.reclassify(eventId, classification, state.today);
  } catch (error) {
    throw asApiError(error, 404);
  }
  const stored = ledger.store.incomeEvent(eventId);
  if (stored === null) throw new ApiError(`no such income event: ${eventId}`, 404);
  return { income: renderIncome(stored, ledger), plan: renderPlan(plan, ledger) };
};

export const getPlan = (planId: string) => {
  const ledger = session().ledger;
  const plan = ledger.store.plan(planId);
  if (plan === null) throw new ApiError(`no such plan: ${planId}`, 404);
  return renderPlan(plan, ledger);
};

export const reroute = (planId: string, from: string, to: string, amount: number) => {
  const ledger = session().ledger;
  try {
    return renderPlan(ledger.reroute(planId, from, to, amount), ledger);
  } catch (error) {
    throw asApiError(error, 400);
  }
};

export const confirm = (planId: string) => {
  const ledger = session().ledger;
  try {
    ledger.confirm(planId);
  } catch (error) {
    if (error instanceof ProviderUnavailable) {
      throw new ApiError(`payment provider unavailable: ${error.message}`, 503);
    }
    throw asApiError(error, 409);
  }
  const plan = ledger.store.plan(planId);
  if (plan === null) throw new ApiError(`no such plan: ${planId}`, 404);
  return renderPlan(plan, ledger);
};

export const failTransfer = (transferId: string, reason: string) => {
  const ledger = session().ledger;
  try {
    const transfer = ledger.fail(transferId, reason);
    return {
      id: transfer.id,
      status: transfer.status,
      failure_reason: transfer.failure_reason,
    };
  } catch (error) {
    throw asApiError(error, 409);
  }
};

/** Advance every submitted transfer to settled. Stands in for the provider
 * webhook that would do this in production. */
export const settleAll = () => {
  const ledger = session().ledger;
  const settled: string[] = [];
  for (const transfer of ledger.store.transfers()) {
    if (transfer.status === "PENDING" || transfer.status === "SUBMITTED") {
      ledger.settle(transfer.id);
      settled.push(transfer.id);
    }
  }
  return { settled, count: settled.length };
};

// --------------------------------------------------------------------- goals

export const createGoal = (payload: GoalInput) => {
  const store = session().store;
  const goal: OptionalGoal = {
    id: slug(payload.name, new Set(store.goals().map((existing) => existing.id))),
    name: requireName(payload.name),
    target_cents: cents(payload.target),
    saved_cents: 0,
    priority: requirePriority(payload.priority),
    share: payload.share ? toShare(payload.share) : null,
  };
  store.upsertGoal(goal);
  return { goal };
};

export const updateGoal = (goalId: string, payload: GoalPatch) => {
  const store = session().store;
  const goal = store.goal(goalId);
  if (goal === null) throw new ApiError(`no such goal: ${goalId}`, 404);

  const updated: OptionalGoal = { ...goal };
  if (payload.name !== undefined) updated.name = requireName(payload.name);
  if (payload.priority !== undefined) updated.priority = requirePriority(payload.priority);
  if (payload.clear_share) {
    updated.share = null;
  } else if (payload.share) {
    updated.share = toShare(payload.share);
  }
  if (payload.target !== undefined) {
    const target = cents(payload.target);
    // Lowering a target below what is already saved would make the goal report
    // more than 100% and leave money the engine can never explain. Refuse
    // rather than silently clamp: the user may have meant to withdraw.
    if (target < goal.saved_cents) {
      throw new ApiError(
        `${goal.name} already holds ${formatCents(goal.saved_cents)}. ` +
          `Set the target to at least that, or remove the goal.`,
        409,
      );
    }
    updated.target_cents = target;
  }

  store.upsertGoal(updated);
  return { goal: updated };
};

export const deleteGoal = (goalId: string) => {
  const store = session().store;
  const goal = store.goal(goalId);
  if (goal === null) throw new ApiError(`no such goal: ${goalId}`, 404);
  store.deleteGoal(goalId);
  return {
    deleted: goalId,
    released_cents: goal.saved_cents,
    released: formatCents(goal.saved_cents),
  };
};

// --------------------------------------------------------------- obligations

export const createObligation = (payload: ObligationInput) => {
  const store = session().store;
  const obligation: Obligation = {
    id: slug(payload.name, new Set(store.obligations().map((existing) => existing.id))),
    name: requireName(payload.name),
    amount_cents: cents(payload.amount),
    cadence: payload.cadence ?? "MONTHLY",
    next_due_date: requireDate(payload.next_due_date),
    priority: requirePriority(payload.priority),
    funded_cents: 0,
  };
  store.upsertObligation(obligation);
  return { obligation };
};

export const updateObligation = (obligationId: string, payload: ObligationPatch) => {
  const store = session().store;
  const obligation = store.obligation(obligationId);
  if (obligation === null) {
    throw new ApiError(`no such obligation: ${obligationId}`, 404);
  }

  const updated: Obligation = { ...obligation };
  if (payload.name !== undefined) updated.name = requireName(payload.name);
  if (payload.cadence !== undefined) updated.cadence = payload.cadence;
  if (payload.next_due_date !== undefined) {
    updated.next_due_date = requireDate(payload.next_due_date);
  }
  if (payload.priority !== undefined) updated.priority = requirePriority(payload.priority);
  if (payload.amount !== undefined) {
    const amount = cents(payload.amount);
    // Same reasoning as goals: funded money must stay explainable.
    if (amount < obligation.funded_cents) {
      throw new ApiError(
        `${obligation.name} is already funded ` +
          `${formatCents(obligation.funded_cents)} this cycle. ` +
          `Set the amount to at least that.`,
        409,
      );
    }
    updated.amount_cents = amount;
  }

  store.upsertObligation(updated);
  return { obligation: updated };
};

export const deleteObligation = (obligationId: string) => {
  const store = session().store;
  const obligation = store.obligation(obligationId);
  if (obligation === null) {
    throw new ApiError(`no such obligation: ${obligationId}`, 404);
  }
  store.deleteObligation(obligationId);
  return {
    deleted: obligationId,
    released_cents: obligation.funded_cents,
    released: formatCents(obligation.funded_cents),
  };
};

const requireDate = (value: ISODate): ISODate => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) {
    throw new ApiError("that is not a date we can read", 422);
  }
  return value;
};

export const updateBuffer = (target: string) => {
  const store = session().store;
  const buffer = store.buffer();
  if (!/^\s*\d+(\.\d+)?\s*$/.test(target)) {
    throw new ApiError("that is not an amount we can read", 422);
  }
  store.saveBuffer({
    target_cents: toCents(target.trim()),
    current_cents: buffer.current_cents,
  });
  return { buffer: store.buffer() };
};

export const roll = () => {
  const state = session();
  return {
    rolled: state.ledger
      .rollDueObligations(state.today)
      .map(([obligation, covered]) => ({
        id: obligation.id,
        name: obligation.name,
        covered,
      })),
  };
};

export const patchConfig = (payload: ConfigPatch) => {
  const store = session().store;
  const config = { ...store.config() };

  if (payload.clear_bills_share) {
    config.bills_share = null;
  } else if (payload.bills_share) {
    config.bills_share = toShare(payload.bills_share);
  }
  if (payload.clear_buffer_share) {
    config.buffer_share = null;
  } else if (payload.buffer_share) {
    config.buffer_share = toShare(payload.buffer_share);
  }
  if (payload.investment_rate !== undefined) {
    if (!/^\s*\d+(\.\d+)?\s*$/.test(payload.investment_rate)) {
      throw new ApiError("that is not a rate we can read", 422);
    }
    config.investment_rate = payload.investment_rate.trim();
  }
  if (payload.count_government_as_income !== undefined) {
    config.count_government_as_income = payload.count_government_as_income;
  }
  if (payload.count_loans_as_income !== undefined) {
    config.count_loans_as_income = payload.count_loans_as_income;
  }
  if (payload.automation_paused !== undefined) {
    config.automation_paused = payload.automation_paused;
  }

  store.saveConfig(config);
  return { config: store.config() };
};

/** Move the demo clock. Lets a presenter show a due date arriving. */
export const advanceClock = (days: number) => {
  const state = session();
  state.advance(days);
  return { today: state.today };
};
