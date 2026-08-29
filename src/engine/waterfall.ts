/**
 * The priority waterfall. This module is the product.
 *
 * A pure function of its inputs: no I/O, no network, no clock access (`today`
 * is passed in). Everything here is reproducible and testable in isolation,
 * which is the whole reason the fixture and payment adapters live somewhere
 * else.
 *
 * The order is deliberate and never varies:
 *
 *     obligations -> safety buffer -> investment catch-up -> optional goals -> spendable
 *
 * The one thing that is NOT a simple split is the investment step. Rather than
 * taking a fixed percentage of each payment, it tops the user up toward a
 * target computed on cumulative eligible income. A lean fortnight does not
 * permanently lose its contribution: the next good fortnight catches it back up.
 *
 * On the "never invest while an obligation is projected short" rule: that holds
 * BY CONSTRUCTION, not by the check below. Obligations are funded to the full
 * shortfall before the investment step is reached, and the fill loop only stops
 * early when the money runs out. So any surviving shortfall means there was
 * nothing left to invest in the first place. `obligationsProjectedShort` never
 * diverts a cent away from investing; it exists to EXPLAIN an absent
 * contribution and to feed user-facing warnings.
 */

import type { ISODate } from "./dates";
import { daysBetween, shortDate } from "./dates";
import type {
  AllocationLine,
  AllocationPlan,
  Config,
  IncomeEvent,
  LedgerState,
  Obligation,
} from "./models";
import {
  bufferShortfall,
  describeShare,
  effectiveClassification,
  goalShortfall,
  isEligible,
  needsUserInput,
  obligationShortfall,
  planTotal,
  requestedCents,
} from "./models";
import { applyRate, formatCents, formatRatePercent } from "./money";

/**
 * How far an obligation is expected to fall short, and why in words.
 *
 * Both halves matter. The sentence is what a person reads; the figure is what
 * the interface needs so the headline and the detail line cannot disagree about
 * the same number.
 */
export interface ProjectedShortfall {
  obligation_id: string;
  gap_cents: number;
  reason: string;
}

/**
 * Soonest due first, with priority breaking ties on the same date.
 *
 * Deliberately date-before-priority. Ranking by priority first meant a power
 * bill due in eight days was passed over so rent due in twenty could be funded
 * early, and the power bill was then missed. Rent is still the more important
 * obligation; it just does not need the money yet.
 */
const byRank = (left: Obligation, right: Obligation): number =>
  left.next_due_date === right.next_due_date
    ? left.priority - right.priority
    : left.next_due_date < right.next_due_date
      ? -1
      : 1;

/**
 * Which obligations look like they will not be funded by their due date.
 *
 * Each obligation is judged on the income expected before it falls due, minus
 * what everything ranked above it will consume first.
 *
 * This is a WARNING source, not a gate. See the module comment: the waterfall
 * ordering already makes it impossible to invest past an unfunded obligation.
 * Useful on its own for telling someone rent is heading for trouble while there
 * is still time to do something about it.
 */
export const obligationsProjectedShort = (
  obligations: Obligation[],
  today: ISODate,
  forecastDailyCents: number,
): Map<string, ProjectedShortfall> => {
  const short = new Map<string, ProjectedShortfall>();
  const ranked = [...obligations].sort(byRank);

  ranked.forEach((obligation, index) => {
    if (obligationShortfall(obligation) === 0) return;

    const daysLeft = daysBetween(obligation.next_due_date, today);
    if (daysLeft < 0) {
      short.set(obligation.id, {
        obligation_id: obligation.id,
        gap_cents: obligationShortfall(obligation),
        reason: `${obligation.name} is overdue`,
      });
      return;
    }

    const higherNeed = ranked
      .slice(0, index)
      .reduce((total, other) => total + obligationShortfall(other), 0);
    const expected = forecastDailyCents * daysLeft;
    const available = expected - higherNeed;
    const projected = obligation.funded_cents + (available > 0 ? available : 0);

    if (projected < obligation.amount_cents) {
      const gap = obligation.amount_cents - projected;
      const dayWord = daysLeft === 1 ? "day" : "days";
      short.set(obligation.id, {
        obligation_id: obligation.id,
        gap_cents: gap,
        reason:
          `${obligation.name} is projected to be ${formatCents(gap)} ` +
          `short in ${daysLeft} ${dayWord}`,
      });
    }
  });

  return short;
};

/**
 * Divide a budget as evenly as it will go, respecting a cap on each share.
 *
 * Claimants that hit their cap drop out and what they could not take is spread
 * over the ones still open, so a goal that needs ten dollars takes ten dollars
 * and the rest of the money keeps moving rather than stopping there.
 *
 * Integer cents throughout, and it never hands out more than the budget: the
 * plan has a conservation check that would refuse the result otherwise.
 */
export const evenFill = (budget: number, caps: number[]): number[] => {
  const takes = new Array(caps.length).fill(0);
  let remaining = budget;
  let openSlots = caps.map((cap, index) => (cap > 0 ? index : -1)).filter((i) => i >= 0);

  while (remaining > 0 && openSlots.length > 0) {
    const portion = Math.floor(remaining / openSlots.length);
    if (portion === 0) {
      // Fewer cents left than claimants. Hand them out one each, in order,
      // rather than looping forever trying to halve a cent.
      for (const index of openSlots.slice(0, remaining)) takes[index] += 1;
      remaining -= Math.min(remaining, openSlots.length);
      break;
    }

    let moved = 0;
    for (const index of [...openSlots]) {
      const give = Math.min(portion, caps[index] - takes[index]);
      takes[index] += give;
      moved += give;
      if (takes[index] >= caps[index]) {
        openSlots = openSlots.filter((slot) => slot !== index);
      }
    }
    remaining -= moved;
    if (moved === 0) break;
  }

  return takes;
};

const line = (partial: Partial<AllocationLine> & Pick<AllocationLine, "target_type" | "label" | "amount_cents">): AllocationLine => ({
  id: "",
  target_id: null,
  reason: "",
  ...partial,
});

export const planAllocation = (
  income: IncomeEvent,
  state: LedgerState,
  config: Config,
  today: ISODate,
  planId = "plan",
  now: string = new Date().toISOString(),
): AllocationPlan => {
  const seal = (built: AllocationLine[]): AllocationPlan => {
    built.forEach((entry, index) => {
      entry.id = `${planId}:${index}`;
    });
    const plan: AllocationPlan = {
      id: planId,
      income_event_id: income.id,
      created_at: now,
      status: "PREVIEW",
      lines: built,
    };
    // The conservation invariant. Every cent in lands in exactly one bucket.
    if (planTotal(plan) !== income.amount_cents) {
      throw new Error(
        `allocation does not conserve: ${planTotal(plan)} != ${income.amount_cents}`,
      );
    }
    return plan;
  };

  if (config.automation_paused) {
    return seal([
      line({
        target_type: "HOLD",
        label: "On hold",
        amount_cents: income.amount_cents,
        reason: "Automation is paused. Nothing moves until you resume it.",
      }),
    ]);
  }

  if (needsUserInput(income)) {
    return seal([
      line({
        target_type: "HOLD",
        label: "Needs your review",
        amount_cents: income.amount_cents,
        reason:
          `We could not tell what ${formatCents(income.amount_cents)} ` +
          `from "${income.raw_description}" is. ` +
          `Tell us and we will allocate it.`,
      }),
    ]);
  }

  if (!isEligible(income, config)) {
    const kind = effectiveClassification(income).replace("_", " ").toLowerCase();
    return seal([
      line({
        target_type: "SPENDABLE",
        label: "Spendable",
        amount_cents: income.amount_cents,
        reason: `Counted as ${kind}, not income, so it does not change your targets.`,
      }),
    ]);
  }

  const lines: AllocationLine[] = [];
  let remaining = income.amount_cents;

  // 1. Essential obligations, most essential and soonest due first.
  //
  // A destination that still has room gets a line even when it receives
  // nothing. The preview is not just a report, it is the control surface the
  // user reroutes money on, and a destination with no line cannot be dragged
  // to. Leaving them out made the Steering Wheel one-way: move everything into
  // one row and every other row vanished, stranding the money there.
  const working: Obligation[] = state.obligations.map((obligation) => ({ ...obligation }));

  // A bills share caps what this step may take. Without one, bills are funded
  // in full and first, which is the promise the whole product rests on: money
  // that is owed is protected before anything optional sees a cent.
  let billsBudget = remaining;
  if (config.bills_share !== null) {
    billsBudget = Math.min(remaining, requestedCents(config.bills_share, income.amount_cents));
  }

  for (const obligation of [...working].sort(byRank)) {
    if (obligationShortfall(obligation) <= 0) continue; // already covered, so not somewhere money can go
    const take = billsBudget > 0 ? Math.min(billsBudget, obligationShortfall(obligation)) : 0;
    billsBudget -= take;
    obligation.funded_cents += take;
    remaining -= take;
    const reason =
      obligationShortfall(obligation) === 0
        ? `${obligation.name} is fully covered for ${shortDate(obligation.next_due_date)}`
        : `${formatCents(obligationShortfall(obligation))} still to go before ` +
          `${shortDate(obligation.next_due_date)}`;
    lines.push(
      line({
        target_type: "OBLIGATION",
        target_id: obligation.id,
        label: obligation.name,
        amount_cents: take,
        reason,
      }),
    );
  }

  // 2. Safety buffer.
  const bufferRoom = bufferShortfall(state.buffer);
  let bufferBudget = remaining;
  if (config.buffer_share !== null) {
    bufferBudget = Math.min(
      remaining,
      requestedCents(config.buffer_share, income.amount_cents),
    );
  }
  const bufferTake = bufferBudget > 0 ? Math.min(bufferBudget, bufferRoom) : 0;
  if (bufferRoom > 0) {
    remaining -= bufferTake;
    lines.push(
      line({
        target_type: "BUFFER",
        label: "Safety buffer",
        amount_cents: bufferTake,
        reason: `Rebuilding your buffer toward ${formatCents(state.buffer.target_cents)}`,
      }),
    );
  }

  // 3. Investment catch-up, gated on every obligation looking safe.
  const cumulative = state.cumulative_eligible_income_cents + income.amount_cents;
  const targetInvested = applyRate(cumulative, config.investment_rate);
  const catchup = targetInvested - state.investment.invested_cents;
  const shortfalls = obligationsProjectedShort(
    working,
    today,
    state.forecast_daily_eligible_cents,
  );

  if (catchup > 0 && shortfalls.size > 0) {
    lines.push(
      line({
        target_type: "INVESTMENT",
        label: "Investment",
        amount_cents: 0,
        reason:
          "Skipped: " +
          [...shortfalls.values()].map((shortfall) => shortfall.reason).join("; "),
      }),
    );
  } else if (catchup > 0 && remaining > 0) {
    const invest = Math.min(remaining, catchup);
    remaining -= invest;
    const behind = catchup - invest;
    let reason =
      `Catching you up to ${formatRatePercent(config.investment_rate)} of the ` +
      `${formatCents(cumulative)} you have earned`;
    if (behind > 0) reason += `, still ${formatCents(behind)} behind`;
    lines.push(
      line({
        target_type: "INVESTMENT",
        target_id: state.investment.destination_account_id,
        label: "Investment",
        amount_cents: invest,
        reason,
      }),
    );
  } else if (catchup < 0) {
    lines.push(
      line({
        target_type: "INVESTMENT",
        label: "Investment",
        amount_cents: 0,
        reason:
          `You are ${formatCents(-catchup)} ahead of target, so investing ` +
          `pauses until your income catches up. Nothing is being taken back.`,
      }),
    );
  }

  // 4. Optional goals, split rather than queued.
  //
  // These used to be filled one at a time in priority order, the same way bills
  // are. For money that is owed that is right: a bill is a cliff, and half a
  // rent payment is worth nothing. Goals are not like that. Funding one
  // completely while the next two sit at zero is not what anybody means by
  // saving for three things, and the order it happened in came from a priority
  // field that was never exposed, so it read as arbitrary.
  //
  // What is left after everything owed is now divided evenly between the goals
  // that still have room AND spendable, so every goal moves on every credit and
  // money still comes out the far end. A goal with an explicit share takes that
  // instead, and is left out of the even split.
  const openGoals = [...state.goals]
    .sort((left, right) =>
      left.priority === right.priority
        ? left.id < right.id
          ? -1
          : left.id > right.id
            ? 1
            : 0
        : left.priority - right.priority,
    )
    .filter((goal) => goalShortfall(goal) > 0);

  const takes = new Map<string, number>();

  // Explicit shares first: they are an instruction, not a preference.
  for (const goal of openGoals) {
    if (goal.share === null) continue;
    const take = Math.min(
      remaining,
      requestedCents(goal.share, income.amount_cents),
      goalShortfall(goal),
    );
    takes.set(goal.id, take);
    remaining -= take;
  }

  // Then everything else splits what is left with spendable.
  const even = openGoals.filter((goal) => goal.share === null);
  if (even.length > 0 && remaining > 0) {
    // Spendable is the last claimant, which is what stops the goals from
    // swallowing the entire credit between them.
    const caps = [...even.map((goal) => goalShortfall(goal)), remaining];
    const filled = evenFill(remaining, caps);
    even.forEach((goal, index) => {
      takes.set(goal.id, filled[index]);
      remaining -= filled[index];
    });
  }

  for (const goal of openGoals) {
    const take = takes.get(goal.id) ?? 0;
    const still = goalShortfall(goal) - take;
    const note = goal.share !== null ? ` ${describeShare(goal.share)}.` : "";
    lines.push(
      line({
        target_type: "GOAL",
        target_id: goal.id,
        label: goal.name,
        amount_cents: take,
        reason:
          still === 0
            ? `${goal.name} is fully funded`
            : `Toward ${goal.name}, ${formatCents(still)} to go.${note}`,
      }),
    );
  }

  // 5. Whatever is left is genuinely yours to spend.
  lines.push(
    line({
      target_type: "SPENDABLE",
      label: "Spendable",
      amount_cents: remaining,
      reason: "Everything due is covered. This is yours to spend.",
    }),
  );

  return seal(lines);
};
