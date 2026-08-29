/**
 * Load a persona into a fresh ledger.
 *
 * Everything a demo needs in one call: obligations, buffer, settings, and
 * enough transaction history for the forecast to mean something.
 */

import { classify } from "./classification";
import type { ISODate } from "./dates";
import { addDays, today as realToday } from "./dates";
import type { Account, Transaction } from "./fixtures";
import { FixtureDataConnector, accountRegion, regionProblem } from "./fixtures";
import { uniqueId } from "./ids";
import { Ledger } from "./ledger";
import type { IncomeEvent } from "./models";
import { Store } from "./store";

export const DEFAULT_PERSONA = "persona_gig_volatile";

/** The connected account is not in a jurisdiction Flow can act in. */
export class UnsupportedRegion extends Error {}

export interface PersonaSummary {
  persona: string;
  label: string;
  description: string;
  region: string;
  currency: string;
  accounts: Account[];
  history_imported: number;
  obligations: number;
  goals: number;
  activated_on: ISODate;
}

/** Wipe the ledger and set it up as this persona. Returns a summary. */
export const loadPersona = (
  store: Store,
  persona: string = DEFAULT_PERSONA,
  today: ISODate = realToday(),
): PersonaSummary => {
  const connector = new FixtureDataConnector(persona, today);
  const setup = connector.setup();

  // Region is settled before anything is written. Loading an account whose
  // jurisdiction we cannot establish and then discovering it at payment time is
  // how money ends up on the wrong rails.
  const accounts = connector.listAccounts();
  const everyday = accounts[0];
  if (accountRegion(everyday) === "UNSUPPORTED") {
    throw new UnsupportedRegion(regionProblem(everyday) ?? "unsupported account");
  }

  store.reset();

  for (const spec of setup.obligations ?? []) {
    store.upsertObligation({
      id: spec.id,
      name: spec.name,
      amount_cents: spec.amount_cents,
      cadence: spec.cadence,
      next_due_date: addDays(today, spec.due_in_days),
      priority: spec.priority ?? 100,
      funded_cents: spec.funded_cents ?? 0,
    });
  }

  for (const spec of setup.goals ?? []) {
    store.upsertGoal({
      id: spec.id,
      name: spec.name,
      target_cents: spec.target_cents,
      saved_cents: spec.saved_cents ?? 0,
      priority: spec.priority ?? 100,
      share: null,
    });
  }

  store.saveBuffer({
    target_cents: setup.buffer_target_cents ?? 0,
    current_cents: setup.buffer_current_cents ?? 0,
  });
  store.saveConfig({
    investment_rate: String(setup.investment_rate ?? "0.10"),
    count_government_as_income: setup.count_government_as_income ?? false,
    count_loans_as_income: setup.count_loans_as_income ?? false,
    automation_paused: false,
    bills_share: null,
    buffer_share: null,
  });
  store.setInvestmentDestination(setup.investment_destination ?? null);

  // Everything already in the account is history: it teaches the forecast what
  // this person earns, but the app was not managing it, so it owes nothing.
  store.setActivatedOn(today);

  const ledger = new Ledger(store);
  const history = connector
    .incoming(everyday.id)
    .filter((transaction) => transaction.posted_at < today)
    .map(toIncomeEvent);
  const imported = ledger.importHistory(history);

  return {
    persona,
    label: connector.label,
    description: connector.description,
    region: accountRegion(everyday),
    currency: everyday.currency,
    accounts,
    history_imported: imported,
    obligations: (setup.obligations ?? []).length,
    goals: (setup.goals ?? []).length,
    activated_on: today,
  };
};

const toIncomeEvent = (transaction: Transaction): IncomeEvent => {
  const result = classify(transaction.description);
  return {
    id: uniqueId("inc"),
    account_id: transaction.account_id,
    source_txn_id: transaction.id,
    posted_at: transaction.posted_at,
    amount_cents: transaction.amount_cents,
    raw_description: transaction.description,
    classification: result.classification,
    user_override: null,
  };
};

/** Build a classified income event for a newly observed credit. */
export const makeIncome = (
  accountId: string,
  amountCents: number,
  description: string,
  postedAt: ISODate,
  sourceTxnId: string | null = null,
): IncomeEvent => {
  const result = classify(description);
  return {
    id: uniqueId("inc"),
    account_id: accountId,
    source_txn_id: sourceTxnId ?? uniqueId("txn"),
    posted_at: postedAt,
    amount_cents: amountCents,
    raw_description: description,
    classification: result.classification,
    user_override: null,
  };
};
