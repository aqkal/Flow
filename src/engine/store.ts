/**
 * In-memory persistence.
 *
 * Deliberately thin. The engine is a pure function of a `LedgerState`, so this
 * layer only has to hand it one and record what came back. The server version
 * of this file is SQLite; here it is plain maps, which is the one place the
 * browser build genuinely differs. The read and write semantics are the same,
 * ordering included, because the engine above it is unchanged.
 *
 * Two values are ALWAYS recomputed from the log rather than incremented in
 * place: `cumulative_eligible_income_cents` and `invested_cents`. That is what
 * makes reclassifying a past credit correct without any repair logic: the
 * totals simply come out different next time they are read.
 */

import type { ISODate } from "./dates";
import type {
  AllocationLine,
  AllocationPlan,
  Classification,
  Config,
  IncomeEvent,
  Obligation,
  OptionalGoal,
  PlanStatus,
  SafetyBuffer,
  Transfer,
} from "./models";
import { defaultConfig } from "./models";

export class DuplicateIncome extends Error {}

/** Byte-wise string ordering, the way SQLite's default collation sorts ids. */
const compare = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

interface Settings {
  config: Config;
  buffer: SafetyBuffer;
  investment_destination: string | null;
  /**
   * When the user connected the app.
   *
   * Income before this date informs the forecast but is NOT counted toward the
   * investment target. Otherwise connecting an account with three months of
   * history would immediately owe a large retroactive contribution the user
   * never agreed to.
   */
  activated_on: ISODate | null;
}

export class Store {
  private incomeById = new Map<string, IncomeEvent>();
  private seenTxnIds = new Set<string>();
  private obligationsById = new Map<string, Obligation>();
  private goalsById = new Map<string, OptionalGoal>();
  private plansById = new Map<string, AllocationPlan>();
  /** Insertion order of plans, standing in for `ORDER BY created_at, id`. */
  private planOrder: string[] = [];
  private transfersById = new Map<string, Transfer>();
  private transferKeys = new Map<string, string>();
  private settings: Settings = {
    config: defaultConfig(),
    buffer: { target_cents: 0, current_cents: 0 },
    investment_destination: null,
    activated_on: null,
  };

  reset(): void {
    this.incomeById.clear();
    this.seenTxnIds.clear();
    this.obligationsById.clear();
    this.goalsById.clear();
    this.plansById.clear();
    this.planOrder = [];
    this.transfersById.clear();
    this.transferKeys.clear();
    this.settings.buffer = { ...this.settings.buffer, current_cents: 0 };
  }

  // ------------------------------------------------------------------ income

  /**
   * Record a credit. Throws `DuplicateIncome` if the bank transaction has
   * already been seen, which is the first line of defence against paying an
   * allocation out twice.
   */
  addIncome(event: IncomeEvent): IncomeEvent {
    if (this.seenTxnIds.has(event.source_txn_id)) {
      throw new DuplicateIncome(
        `transaction ${event.source_txn_id} has already been ingested`,
      );
    }
    this.seenTxnIds.add(event.source_txn_id);
    this.incomeById.set(event.id, clone(event));
    return event;
  }

  incomeEvents(): IncomeEvent[] {
    return [...this.incomeById.values()]
      .map(clone)
      .sort(
        (left, right) =>
          compare(left.posted_at, right.posted_at) || compare(left.id, right.id),
      );
  }

  incomeEvent(eventId: string): IncomeEvent | null {
    const event = this.incomeById.get(eventId);
    return event ? clone(event) : null;
  }

  /** Override the classifier. Totals are recomputed on read, so nothing else
   * needs repairing, including plans that have already settled. */
  reclassify(eventId: string, classification: Classification): void {
    const event = this.incomeById.get(eventId);
    if (event) event.user_override = classification;
  }

  // ------------------------------------------------------------- obligations

  upsertObligation(obligation: Obligation): void {
    this.obligationsById.set(obligation.id, clone(obligation));
  }

  obligations(): Obligation[] {
    return [...this.obligationsById.values()]
      .map(clone)
      .sort(
        (left, right) =>
          compare(left.next_due_date, right.next_due_date) ||
          left.priority - right.priority,
      );
  }

  obligation(obligationId: string): Obligation | null {
    const found = this.obligationsById.get(obligationId);
    return found ? clone(found) : null;
  }

  deleteObligation(obligationId: string): void {
    this.obligationsById.delete(obligationId);
  }

  creditObligation(obligationId: string, cents: number): void {
    const obligation = this.obligationsById.get(obligationId);
    if (obligation) obligation.funded_cents += cents;
  }

  // ------------------------------------------------------------------- goals

  upsertGoal(goal: OptionalGoal): void {
    this.goalsById.set(goal.id, clone(goal));
  }

  goals(): OptionalGoal[] {
    return [...this.goalsById.values()]
      .map(clone)
      .sort(
        (left, right) => left.priority - right.priority || compare(left.id, right.id),
      );
  }

  goal(goalId: string): OptionalGoal | null {
    const found = this.goalsById.get(goalId);
    return found ? clone(found) : null;
  }

  deleteGoal(goalId: string): void {
    this.goalsById.delete(goalId);
  }

  creditGoal(goalId: string, cents: number): void {
    const goal = this.goalsById.get(goalId);
    if (goal) goal.saved_cents += cents;
  }

  // ------------------------------------------------------------------- plans

  savePlan(plan: AllocationPlan): void {
    if (!this.plansById.has(plan.id)) this.planOrder.push(plan.id);
    this.plansById.set(plan.id, clone(plan));
  }

  plan(planId: string): AllocationPlan | null {
    const found = this.plansById.get(planId);
    return found ? clone(found) : null;
  }

  plans(): AllocationPlan[] {
    return this.planOrder
      .map((id) => this.plansById.get(id))
      .filter((plan): plan is AllocationPlan => plan !== undefined)
      .map(clone);
  }

  planForIncome(incomeEventId: string): AllocationPlan | null {
    for (let index = this.planOrder.length - 1; index >= 0; index -= 1) {
      const plan = this.plansById.get(this.planOrder[index]);
      if (plan && plan.income_event_id === incomeEventId) return clone(plan);
    }
    return null;
  }

  setPlanStatus(planId: string, status: PlanStatus): void {
    const plan = this.plansById.get(planId);
    if (plan) plan.status = status;
  }

  // --------------------------------------------------------------- transfers

  saveTransfer(transfer: Transfer): void {
    this.transfersById.set(transfer.id, clone(transfer));
    this.transferKeys.set(transfer.idempotency_key, transfer.id);
  }

  transferForKey(idempotencyKey: string): Transfer | null {
    const id = this.transferKeys.get(idempotencyKey);
    if (!id) return null;
    const transfer = this.transfersById.get(id);
    return transfer ? clone(transfer) : null;
  }

  transfers(): Transfer[] {
    return [...this.transfersById.values()]
      .map(clone)
      .sort((left, right) => compare(left.id, right.id));
  }

  transfersForPlan(planId: string): Transfer[] {
    const plan = this.plansById.get(planId);
    if (!plan) return [];
    const positions = new Map(plan.lines.map((line, index) => [line.id, index]));
    return [...this.transfersById.values()]
      .filter((transfer) => positions.has(transfer.allocation_line_id))
      .map(clone)
      .sort(
        (left, right) =>
          (positions.get(left.allocation_line_id) ?? 0) -
          (positions.get(right.allocation_line_id) ?? 0),
      );
  }

  /** The line with the id given, and the plan it belongs to. */
  line(lineId: string): [AllocationLine, string] | null {
    for (const plan of this.plansById.values()) {
      const found = plan.lines.find((entry) => entry.id === lineId);
      if (found) return [clone(found), plan.id];
    }
    return null;
  }

  // ---------------------------------------------------------------- settings

  config(): Config {
    return clone(this.settings.config);
  }

  saveConfig(config: Config): void {
    this.settings.config = clone(config);
  }

  buffer(): SafetyBuffer {
    return { ...this.settings.buffer };
  }

  saveBuffer(buffer: SafetyBuffer): void {
    this.settings.buffer = { ...buffer };
  }

  creditBuffer(cents: number): void {
    this.settings.buffer.current_cents += cents;
  }

  activatedOn(): ISODate | null {
    return this.settings.activated_on;
  }

  setActivatedOn(when: ISODate | null): void {
    this.settings.activated_on = when;
  }

  investmentDestination(): string | null {
    return this.settings.investment_destination;
  }

  setInvestmentDestination(accountId: string | null): void {
    this.settings.investment_destination = accountId ?? null;
  }

  // ----------------------------------------------------------- derived state

  /**
   * What the plans have left the user free to spend.
   *
   * Summed from allocation lines rather than transfers, because spendable money
   * is the one destination nothing is sent to: it stays put in the everyday
   * account, so there is no transfer to settle and no ledger row to count. What
   * makes it real is the plan being confirmed, which is why PREVIEW is
   * excluded: money in a plan you have not agreed to yet is not yours to spend,
   * it is a proposal.
   */
  spendableCents(): number {
    let total = 0;
    for (const plan of this.plansById.values()) {
      if (plan.status === "PREVIEW") continue;
      for (const line of plan.lines) {
        if (line.target_type === "SPENDABLE") total += line.amount_cents;
      }
    }
    return total;
  }

  /** Settled investment transfers only. Submitted-but-unsettled never counts,
   * because money that has not landed is not invested. */
  investedCents(): number {
    let total = 0;
    for (const transfer of this.transfersById.values()) {
      if (transfer.status !== "SETTLED") continue;
      const found = this.line(transfer.allocation_line_id);
      if (found && found[0].target_type === "INVESTMENT") total += transfer.amount_cents;
    }
    return total;
  }
}
