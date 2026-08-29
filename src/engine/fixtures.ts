/**
 * Bank data from a JSON file.
 *
 * This is the build path and the demo path, not a stopgap. Fixtures are
 * deterministic, which means a demo behaves identically every time it is run,
 * and they cost nothing when a sandbox is slow or a network is hostile. The
 * files are the same ones the server reads; here they are bundled rather than
 * read off disk, which is the only difference.
 */

import type { ISODate } from "./dates";
import { addDays, today as realToday } from "./dates";
import type { Cadence, Region } from "./models";

import gigVolatile from "./fixtures/persona_gig_volatile.json";
import mixedMessy from "./fixtures/persona_mixed_messy.json";
import salarySteady from "./fixtures/persona_salary_steady.json";
import ukUnsupported from "./fixtures/persona_uk_unsupported.json";
import usFreelance from "./fixtures/persona_us_freelance.json";

// Explicit tables rather than a fallback branch. Adding a country means adding
// a row here and the rails that go with it, which is the point: an unlisted
// jurisdiction should fail loudly, not inherit somebody else's payment system.
const CURRENCY_REGION: Record<string, Region> = { AUD: "AU", USD: "US" };
const COUNTRY_REGION: Record<string, Region> = { AU: "AU", US: "US" };

export interface Account {
  id: string;
  name: string;
  currency: string;
  institution: string;
  institution_country: string;
  balance_cents: number;
}

export interface Transaction {
  id: string;
  account_id: string;
  posted_at: ISODate;
  amount_cents: number;
  description: string;
}

interface ObligationSpec {
  id: string;
  name: string;
  amount_cents: number;
  cadence: Cadence;
  due_in_days: number;
  priority?: number;
  funded_cents?: number;
}

interface GoalSpec {
  id: string;
  name: string;
  target_cents: number;
  saved_cents?: number;
  priority?: number;
}

export interface PersonaSetup {
  obligations?: ObligationSpec[];
  goals?: GoalSpec[];
  buffer_target_cents?: number;
  buffer_current_cents?: number;
  investment_rate?: string;
  investment_destination?: string;
  count_government_as_income?: boolean;
  count_loans_as_income?: boolean;
}

interface PersonaFile {
  label?: string;
  description?: string;
  accounts: Account[];
  setup?: PersonaSetup;
  transactions: {
    id?: string;
    account_id: string;
    days_ago: number;
    amount_cents: number;
    description: string;
  }[];
}

const FIXTURES: Record<string, PersonaFile> = {
  persona_gig_volatile: gigVolatile as PersonaFile,
  persona_mixed_messy: mixedMessy as PersonaFile,
  persona_salary_steady: salarySteady as PersonaFile,
  persona_uk_unsupported: ukUnsupported as PersonaFile,
  persona_us_freelance: usFreelance as PersonaFile,
};

export class UnknownPersona extends Error {}

/**
 * Derived from the account, never from a user-facing country toggle.
 *
 * A toggle would let someone connect an Australian account and drive it with US
 * rules and US payment rails.
 *
 * Currency and institution country must BOTH point at the same region, or the
 * answer is UNSUPPORTED. Two reasons that is not pedantry:
 *
 * - An earlier version returned AU for anything Australian and US for
 *   everything else, so a GBP account at a UK bank came back as US and would
 *   have been pointed at US payment rails.
 * - A USD account at an Australian bank agrees with neither. It cannot use
 *   PayTo, which settles in AUD over the NPP, so calling it AU would be just as
 *   wrong as calling it US.
 *
 * Guessing a region is guessing which rails may legally move someone's money.
 * Refusing is the only safe default.
 */
export const accountRegion = (account: Account): Region => {
  const byCurrency = CURRENCY_REGION[account.currency.trim().toUpperCase()];
  const byCountry = COUNTRY_REGION[account.institution_country.trim().toUpperCase()];
  if (byCurrency !== undefined && byCurrency === byCountry) return byCurrency;
  return "UNSUPPORTED";
};

/** Why this account has no region, phrased for a person. */
export const regionProblem = (account: Account): string | null => {
  if (accountRegion(account) !== "UNSUPPORTED") return null;
  return (
    `${account.institution} holds this account in ${account.currency} under ` +
    `${account.institution_country}. Flow only supports Australian and ` +
    `United States accounts, and the currency and country have to match.`
  );
};

export class FixtureDataConnector {
  readonly name = "fixtures";
  private data: PersonaFile;

  /** `anchor` re-bases relative day offsets onto a real date, so a persona
   * stays "the last 60 days" no matter when it is loaded. */
  constructor(
    readonly persona: string,
    private anchor: ISODate = realToday(),
  ) {
    const found = FIXTURES[persona];
    if (!found) {
      throw new UnknownPersona(
        `unknown persona ${persona}; have ${FixtureDataConnector.available().join(", ")}`,
      );
    }
    this.data = found;
  }

  static available(): string[] {
    return Object.keys(FIXTURES).sort();
  }

  get label(): string {
    return this.data.label ?? this.persona;
  }

  get description(): string {
    return this.data.description ?? "";
  }

  /** Obligations, buffer and settings this persona starts with. */
  setup(): PersonaSetup {
    return this.data.setup ?? {};
  }

  listAccounts(): Account[] {
    return this.data.accounts.map((account) => ({ ...account }));
  }

  listTransactions(accountId: string, since: ISODate | null = null): Transaction[] {
    const out: Transaction[] = [];
    this.data.transactions.forEach((row, index) => {
      if (row.account_id !== accountId) return;
      const posted = addDays(this.anchor, -row.days_ago);
      if (since && posted < since) return;
      out.push({
        id: row.id ?? `${this.persona}-txn-${index}`,
        account_id: row.account_id,
        posted_at: posted,
        amount_cents: row.amount_cents,
        description: row.description,
      });
    });
    return out.sort((left, right) =>
      left.posted_at < right.posted_at ? -1 : left.posted_at > right.posted_at ? 1 : 0,
    );
  }

  /** Credits only. Debits are not income and never enter the waterfall. */
  incoming(accountId: string, since: ISODate | null = null): Transaction[] {
    return this.listTransactions(accountId, since).filter(
      (transaction) => transaction.amount_cents > 0,
    );
  }
}
