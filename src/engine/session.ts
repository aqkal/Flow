/**
 * One visitor's world: a ledger, a store, a clock and a loaded persona.
 *
 * On the server this was handed out per visitor and kept behind a session
 * cookie. In the browser the visitor is the only one there is, so there is
 * exactly one of these, and it lives for as long as the tab does. Reloading the
 * page is the same event as a new visitor arriving: a fresh ledger, seeded from
 * the persona, with nothing carried over. Nothing is written to disk and
 * nothing leaves the machine.
 *
 * The clock is controllable, which is what lets someone walk a due date forward
 * during a demo.
 */

import { DEFAULT_PERSONA, loadPersona } from "./bootstrap";
import type { ISODate } from "./dates";
import { addDays, today as realToday } from "./dates";
import { Ledger } from "./ledger";
import { SimulatedPaymentConnector } from "./payments";
import { Store } from "./store";

export class AppState {
  store = new Store();
  payments = new SimulatedPaymentConnector();
  ledger = new Ledger(this.store, this.payments);
  today: ISODate = realToday();

  /** Which persona is actually loaded. The interface must not have to assume. */
  persona: string | null = null;

  /** Derived from the connected account, never chosen. Drives which sample
   * credits the demo offers, so a US account is not shown Australian gig
   * platforms. */
  region: string | null = null;

  constructor(persona: string | null = DEFAULT_PERSONA) {
    // Bootstrapped in the constructor so a visitor who has just arrived is not
    // shown an empty screen while they work out that they were supposed to pick
    // a persona first.
    if (persona) {
      const summary = loadPersona(this.store, persona, this.today);
      this.persona = persona;
      this.region = summary.region;
    }
  }

  resetPayments(): void {
    this.payments = new SimulatedPaymentConnector();
    this.ledger = new Ledger(this.store, this.payments);
  }

  advance(days: number): ISODate {
    this.today = addDays(this.today, days);
    return this.today;
  }
}

let current: AppState | null = null;

/** The session for this tab, built on first use. */
export const session = (): AppState => {
  if (current === null) current = new AppState();
  return current;
};
