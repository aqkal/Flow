/**
 * A payment rail that behaves like a real one, including badly.
 *
 * A simulator that always succeeds instantly teaches you nothing and hides
 * every bug that matters. This one fails on demand, settles only when told to,
 * and returns the original transfer for a reused idempotency key the way a real
 * provider does.
 */

import type { TransferStatus } from "./models";

const reference = (): string =>
  `sim-${Math.random().toString(16).slice(2, 8)}${Math.random().toString(16).slice(2, 8)}`;

export class SimulatedPaymentConnector {
  readonly name = "simulated";
  readonly simulated = true;

  private byRef = new Map<string, TransferStatus>();
  private byKey = new Map<string, string>();
  private amounts = new Map<string, number>();

  failNext = false;
  unavailable = false;

  constructor(private autoSettle = false) {}

  createTransfer(idempotencyKey: string, amountCents: number): string {
    if (this.unavailable) {
      throw new ProviderUnavailable("payment provider is unavailable");
    }

    // Real rails return the ORIGINAL transfer for a replayed key rather than
    // creating a second one. Anything else means a retry pays twice.
    const existing = this.byKey.get(idempotencyKey);
    if (existing) return existing;

    const ref = reference();
    this.byKey.set(idempotencyKey, ref);
    this.amounts.set(ref, amountCents);
    if (this.failNext) {
      this.byRef.set(ref, "FAILED");
      this.failNext = false;
    } else if (this.autoSettle) {
      this.byRef.set(ref, "SETTLED");
    } else {
      this.byRef.set(ref, "SUBMITTED");
    }
    return ref;
  }

  getStatus(providerRef: string): TransferStatus {
    return this.byRef.get(providerRef) ?? "PENDING";
  }

  // ------------------------------------------------------ demo-side controls

  settle(providerRef: string): void {
    this.byRef.set(providerRef, "SETTLED");
  }

  settleAll(): string[] {
    const settled = [...this.byRef.entries()]
      .filter(([, status]) => status === "SUBMITTED")
      .map(([ref]) => ref);
    for (const ref of settled) this.byRef.set(ref, "SETTLED");
    return settled;
  }

  breakNextTransfer(): void {
    this.failNext = true;
  }

  goOffline(): void {
    this.unavailable = true;
  }

  comeBackOnline(): void {
    this.unavailable = false;
  }
}

/** The rail is down. Distinct from a refusal: nothing was even attempted. */
export class ProviderUnavailable extends Error {}
