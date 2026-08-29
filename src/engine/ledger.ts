/**
 * The ledger: everything that happens between the engine and the store.
 *
 * The engine decides. The ledger records, executes, and reconciles. Keeping
 * them apart is what lets the engine stay a pure function.
 *
 * Money only counts as delivered when a transfer SETTLES. A submitted transfer
 * is a promise, and a failed one restores its amount rather than quietly
 * vanishing.
 */

import type { ISODate } from "./dates";
import { forecastDailyEligibleCents } from "./forecast";
import { uniqueId } from "./ids";
import type {
  AllocationPlan,
  Classification,
  IncomeEvent,
  LedgerState,
  Obligation,
  TargetType,
  Transfer,
  TransferStatus,
} from "./models";
import { isEligible, nextOccurrence, planTotal } from "./models";
import type { SimulatedPaymentConnector } from "./payments";
import { Store } from "./store";
import { obligationsProjectedShort, planAllocation } from "./waterfall";
import type { ProjectedShortfall } from "./waterfall";

// Lines that actually move money. Spendable and held funds simply stay put in
// the user's everyday account, so there is nothing to transfer.
const MOVES_MONEY: TargetType[] = ["OBLIGATION", "BUFFER", "INVESTMENT", "GOAL"];

/** A request that the ledger cannot honour. */
export class LedgerError extends Error {}

/**
 * Stable across retries and unique per line.
 *
 * Derived from the bank's transaction id rather than anything we generate, so
 * replaying the same deposit can never produce a second payment. The server
 * hashes this pair into a fixed-width token; the pair itself carries the same
 * guarantee, and being readable is worth more here than being opaque.
 */
export const idempotencyKey = (sourceTxnId: string, lineId: string): string =>
  `${sourceTxnId}:${lineId}`;

export class Ledger {
  constructor(
    readonly store: Store,
    readonly payments: SimulatedPaymentConnector | null = null,
  ) {}

  // ------------------------------------------------------------------- state

  /** Assemble what the engine needs. The two totals that matter are derived
   * from the log, never incremented in place. */
  state(today: ISODate): LedgerState {
    const config = this.store.config();
    const events = this.store.incomeEvents();

    // Two different windows on purpose. The forecast wants ALL the history it
    // can get, but the investment target only counts income the app was
    // actually managing, or connecting an account with months of history would
    // owe a large retroactive contribution nobody agreed to.
    const activated = this.store.activatedOn();
    const cumulative = events
      .filter(
        (event) =>
          isEligible(event, config) &&
          (activated === null || event.posted_at >= activated),
      )
      .reduce((total, event) => total + event.amount_cents, 0);

    return {
      obligations: this.store.obligations(),
      buffer: this.store.buffer(),
      investment: {
        destination_account_id: this.store.investmentDestination(),
        invested_cents: this.store.investedCents(),
      },
      goals: this.store.goals(),
      cumulative_eligible_income_cents: cumulative,
      forecast_daily_eligible_cents: forecastDailyEligibleCents(events, config, today),
    };
  }

  warnings(today: ISODate): Map<string, ProjectedShortfall> {
    const state = this.state(today);
    return obligationsProjectedShort(
      state.obligations,
      today,
      state.forecast_daily_eligible_cents,
    );
  }

  // ------------------------------------------------------------------ income

  /**
   * Record a credit and preview what would happen to it.
   *
   * Throws `DuplicateIncome` from the store if this bank transaction has
   * already been seen, which is the outer guard against double-paying.
   */
  ingest(event: IncomeEvent, today?: ISODate): AllocationPlan {
    this.store.addIncome(event);
    return this.preview(event.id, today ?? event.posted_at);
  }

  /**
   * Record past credits as forecast history without planning them.
   *
   * These predate activation, so they shape the income forecast but never
   * produce an allocation or a transfer.
   */
  importHistory(events: IncomeEvent[]): number {
    let added = 0;
    for (const event of events) {
      try {
        this.store.addIncome(event);
        added += 1;
      } catch {
        continue; // already seen; history import is safe to re-run
      }
    }
    return added;
  }

  preview(incomeEventId: string, today: ISODate): AllocationPlan {
    const event = this.store.incomeEvent(incomeEventId);
    if (event === null) {
      throw new LedgerError(`no such income event: ${incomeEventId}`);
    }

    // The state must not include this event's own contribution yet: the engine
    // adds it. Subtract it back out if it is already recorded.
    let state = this.state(today);
    const config = this.store.config();
    if (isEligible(event, config)) {
      state = {
        ...state,
        cumulative_eligible_income_cents:
          state.cumulative_eligible_income_cents - event.amount_cents,
      };
    }

    const plan = planAllocation(
      event,
      state,
      config,
      today,
      `plan-${event.id}`,
      new Date().toISOString(),
    );
    this.store.savePlan(plan);
    return plan;
  }

  /**
   * Tell the app what an unknown credit really was, and re-plan it.
   *
   * Only re-plans while the plan is still a preview. Once money has moved,
   * reclassifying changes future targets but never reverses what settled.
   */
  reclassify(
    incomeEventId: string,
    classification: Classification,
    today: ISODate,
  ): AllocationPlan {
    const plan = this.store.planForIncome(incomeEventId);
    this.store.reclassify(incomeEventId, classification);
    if (plan && plan.status !== "PREVIEW") return plan;
    return this.preview(incomeEventId, today);
  }

  // -------------------------------------------------------------- the wheel

  /**
   * Move money between two lines of a preview, for the Steering Wheel.
   *
   * Conservation is preserved by construction: this only ever takes from one
   * line and gives the identical amount to another.
   */
  reroute(
    planId: string,
    fromLineId: string,
    toLineId: string,
    cents: number,
  ): AllocationPlan {
    const plan = this.store.plan(planId);
    if (plan === null) throw new LedgerError(`no such plan: ${planId}`);
    if (plan.status !== "PREVIEW") throw new LedgerError("only a preview can be rerouted");
    if (cents <= 0) throw new LedgerError("reroute amount must be positive");

    const source = plan.lines.find((line) => line.id === fromLineId);
    const target = plan.lines.find((line) => line.id === toLineId);
    if (source === undefined || target === undefined) {
      throw new LedgerError("both lines must belong to this plan");
    }
    if (source.id === target.id) throw new LedgerError("cannot reroute a line into itself");
    if (cents > source.amount_cents) {
      throw new LedgerError(`cannot move more than the ${source.label} line holds`);
    }

    source.amount_cents -= cents;
    target.amount_cents += cents;
    source.reason = `Reduced by you, moved to ${target.label}`;
    target.reason = `Increased by you, moved from ${source.label}`;

    if (planTotal(plan) !== this.incomeAmount(plan)) {
      throw new Error("reroute broke conservation");
    }

    this.store.savePlan(plan);
    return plan;
  }

  private incomeAmount(plan: AllocationPlan): number {
    const event = this.store.incomeEvent(plan.income_event_id);
    return event ? event.amount_cents : 0;
  }

  // ----------------------------------------------------------------- execute

  /**
   * Turn an approved preview into transfers.
   *
   * Idempotent. Confirming twice returns the transfers already created rather
   * than making a second set.
   */
  confirm(planId: string): Transfer[] {
    const plan = this.store.plan(planId);
    if (plan === null) throw new LedgerError(`no such plan: ${planId}`);
    if (this.store.config().automation_paused) {
      throw new LedgerError("automation is paused");
    }

    // A plan that is entirely on hold has nothing to execute. Letting it
    // through would create no transfers, mark the plan settled, and quietly
    // retire the very prompt asking the user what the money is.
    if (plan.lines.every((line) => line.target_type === "HOLD")) {
      throw new LedgerError(
        "nothing to confirm: this credit still needs to be identified",
      );
    }

    if (plan.status !== "PREVIEW") return this.store.transfersForPlan(planId);

    const event = this.store.incomeEvent(plan.income_event_id);
    let transfers: Transfer[] = [];
    for (const line of plan.lines) {
      if (!MOVES_MONEY.includes(line.target_type) || line.amount_cents <= 0) continue;
      const key = idempotencyKey(event ? event.source_txn_id : "", line.id);
      const existing = this.store.transferForKey(key);
      if (existing) {
        transfers.push(existing);
        continue;
      }
      const transfer: Transfer = {
        id: uniqueId("tr"),
        allocation_line_id: line.id,
        idempotency_key: key,
        amount_cents: line.amount_cents,
        status: "PENDING",
        provider_ref: null,
        failure_reason: null,
      };
      this.store.saveTransfer(transfer);
      transfers.push(transfer);
    }

    this.store.setPlanStatus(planId, "EXECUTING");

    if (this.payments !== null) {
      transfers = transfers.map((transfer) => this.submit(transfer));
    }

    this.refreshPlanStatus(planId);
    return transfers;
  }

  private submit(transfer: Transfer): Transfer {
    if (this.payments === null) return transfer;
    const ref = this.payments.createTransfer(
      transfer.idempotency_key,
      transfer.amount_cents,
    );
    const submitted: Transfer = { ...transfer, status: "SUBMITTED", provider_ref: ref };
    this.store.saveTransfer(submitted);
    return submitted;
  }

  // -------------------------------------------------------------- settlement

  /** Money has landed. Only now does it count. */
  settle(transferId: string): Transfer {
    const transfer = this.transfer(transferId);
    if (transfer.status === "SETTLED") return transfer;

    const found = this.store.line(transfer.allocation_line_id);
    if (found === null) throw new LedgerError("transfer has no allocation line");
    const [line, planId] = found;

    if (line.target_type === "OBLIGATION" && line.target_id) {
      this.store.creditObligation(line.target_id, transfer.amount_cents);
    } else if (line.target_type === "BUFFER") {
      this.store.creditBuffer(transfer.amount_cents);
    } else if (line.target_type === "GOAL" && line.target_id) {
      this.store.creditGoal(line.target_id, transfer.amount_cents);
    }
    // Investment needs no write: invested_cents is summed from settled
    // transfers, so settling this row is itself the record.

    const settled: Transfer = { ...transfer, status: "SETTLED" };
    this.store.saveTransfer(settled);
    this.refreshPlanStatus(planId);
    return settled;
  }

  /**
   * A transfer did not go through.
   *
   * Nothing is credited, so the money is still sitting in the everyday account.
   * That is the honest outcome: it is unallocated again, not moved.
   */
  fail(transferId: string, reason: string): Transfer {
    const transfer = this.transfer(transferId);
    if (transfer.status === "SETTLED") {
      throw new LedgerError("cannot fail a transfer that already settled");
    }
    const failed: Transfer = { ...transfer, status: "FAILED", failure_reason: reason };
    this.store.saveTransfer(failed);
    const found = this.store.line(transfer.allocation_line_id);
    if (found) this.refreshPlanStatus(found[1]);
    return failed;
  }

  /** What a plan promised to move but did not manage to. */
  unallocatedCents(planId: string): number {
    return this.store
      .transfersForPlan(planId)
      .filter((transfer) => transfer.status === "FAILED")
      .reduce((total, transfer) => total + transfer.amount_cents, 0);
  }

  private transfer(transferId: string): Transfer {
    const found = this.store.transfers().find((transfer) => transfer.id === transferId);
    if (!found) throw new LedgerError(`no such transfer: ${transferId}`);
    return found;
  }

  private refreshPlanStatus(planId: string): void {
    const transfers = this.store.transfersForPlan(planId);
    if (transfers.length === 0) {
      this.store.setPlanStatus(planId, "SETTLED");
      return;
    }
    const statuses = new Set<TransferStatus>(transfers.map((transfer) => transfer.status));
    const only = (status: TransferStatus) => statuses.size === 1 && statuses.has(status);

    if (only("SETTLED")) {
      this.store.setPlanStatus(planId, "SETTLED");
    } else if (only("FAILED")) {
      this.store.setPlanStatus(planId, "FAILED");
    } else if (statuses.has("FAILED") && statuses.has("SETTLED")) {
      this.store.setPlanStatus(planId, "PARTIAL");
    } else {
      this.store.setPlanStatus(planId, "EXECUTING");
    }
  }

  // ------------------------------------------------------------------ cycles

  /**
   * Advance obligations whose due date has passed.
   *
   * Returns `[obligation, wasCovered]` per rollover. A missed obligation still
   * rolls, because the bill does not go away, but it is reported as missed so
   * the UI can say so rather than silently resetting the bucket.
   */
  rollDueObligations(today: ISODate): [Obligation, boolean][] {
    const rolled: [Obligation, boolean][] = [];
    for (const obligation of this.store.obligations()) {
      if (obligation.next_due_date > today) continue;
      const covered = obligation.funded_cents >= obligation.amount_cents;
      const carried = Math.max(0, obligation.funded_cents - obligation.amount_cents);
      rolled.push([obligation, covered]);

      // A one-off does not recur, so it retires rather than rolling. Without
      // this it would re-roll on every call, its due date never advancing.
      if (obligation.cadence === "ONCE") {
        this.store.deleteObligation(obligation.id);
        continue;
      }

      this.store.upsertObligation({
        ...obligation,
        funded_cents: carried,
        next_due_date: nextOccurrence(obligation.next_due_date, obligation.cadence),
      });
    }
    return rolled;
  }
}
