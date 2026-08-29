import { useCallback, useEffect, useMemo, useState } from "react";
import {
  api,
  ApiError,
  type AppStateSnapshot,
  type Classification,
  type Income,
  type Persona,
  type Plan,
} from "./api";
import { Adjust } from "./components/Adjust";
import { DemoTray, type Sample } from "./components/DemoTray";
import { IncomeInbox } from "./components/IncomeInbox";
import { Wordmark } from "./components/Logo";
import { GoalList } from "./components/GoalList";
import { ObligationList } from "./components/ObligationList";
import { SteeringWheel } from "./components/SteeringWheel";
import { Button } from "./components/ui/Button";
import { Select } from "./components/ui/Select";
import { Verdict } from "./components/Verdict";

/**
 * Sample credits follow the connected account's region.
 *
 * Offering an Osko transfer from an Australian rideshare platform while a US
 * account is loaded undercuts the exact claim the US persona exists to make:
 * that region comes from the bank rather than from anything hardcoded.
 */
const SAMPLES: Record<string, Sample[]> = {
  AU: [
    { label: "$600 rideshare", cents: 60000, text: "UBER BV DRIVER PAYOUT" },
    { label: "$2,600 invoice", cents: 260000, text: "CONTRACT PAYMENT INVOICE 0042" },
    { label: "$300 unknown", cents: 30000, text: "OSKO XFER FROM J SMITH" },
    { label: "$125 refund", cents: 12500, text: "REFUND JB HI-FI ONLINE" },
  ],
  US: [
    { label: "$600 payout", cents: 60000, text: "STRIPE TRANSFER PAYOUT" },
    { label: "$2,600 invoice", cents: 260000, text: "CONTRACT PAYMENT INVOICE 2291" },
    { label: "$300 unknown", cents: 30000, text: "VENMO CASHOUT" },
    { label: "$125 refund", cents: 12500, text: "REFUND B&H PHOTO" },
  ],
};

export default function App() {
  const [state, setState] = useState<AppStateSnapshot | null>(null);
  const [personas, setPersonas] = useState<Persona[]>([]);
  // Seeded from the server on every refresh rather than assumed. See the
  // `persona` field on /api/state.
  const [persona, setPersona] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [income, setIncome] = useState<Income[]>([]);
  const [inbox, setInbox] = useState<Income[]>([]);
  const [busy, setBusy] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastCredit, setLastCredit] = useState<{
    cents: number;
    text: string;
    txn: string;
  } | null>(null);

  const refresh = useCallback(async () => {
    const [snapshot, incomeList, inboxList] = await Promise.all([
      api.state(),
      api.income(),
      api.inbox(),
    ]);
    setState(snapshot);
    if (snapshot.persona) setPersona(snapshot.persona);
    setIncome(incomeList.income);
    setInbox(inboxList.inbox);
    // A successful read means we are talking to the API again, so any earlier
    // connection error is stale. Without this a transient failure during the
    // first paint leaves a "cannot reach the API" banner above working data.
    setError(null);
  }, []);

  const run = useCallback(
    async (action: () => Promise<void>) => {
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        await action();
        await refresh();
      } catch (e) {
        setError(
          e instanceof ApiError ? e.message : "Something went wrong.",
        );
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  useEffect(() => {
    api
      .personas()
      .then((r) => setPersonas(r.personas))
      .catch(() => undefined);
    refresh().catch(() =>
      setError("The demo engine failed to start. Reload the page to try again."),
    );
  }, [refresh]);

  /**
   * Commit the selection only once the server has accepted it.
   *
   * Setting it first meant a refused persona still won the dropdown: picking the
   * unsupported UK account left the control reading "UK account (unsupported)"
   * above figures that still belonged to whichever persona was actually loaded.
   * The label has to describe what is on screen.
   */
  const loadPersona = (id: string) =>
    run(async () => {
      await api.loadPersona(id);
      setPlan(null);
      setLastCredit(null);
    });

  const addIncome = (cents: number, text: string) =>
    run(async () => {
      const txn = `txn-${crypto.randomUUID().slice(0, 12)}`;
      const result = await api.addIncome(cents, text, txn);
      setLastCredit({ cents, text, txn });
      setPlan(result.plan);
    });

  /**
   * Re-send the exact same bank transaction.
   *
   * Worth its own control: a bank replaying a webhook is one of the most common
   * ways a payments system pays somebody twice, and the guard against it is
   * otherwise invisible. Here you can watch it refuse.
   */
  const replayLastCredit = async () => {
    if (!lastCredit) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.addIncome(lastCredit.cents, lastCredit.text, lastCredit.txn);
      setError("The replay was accepted. That should not happen.");
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setNotice(
          "Replay refused. That bank transaction was already handled, so nothing was allocated and no transfer was created.",
        );
      } else {
        setError(e instanceof ApiError ? e.message : "Something went wrong.");
      }
    } finally {
      setBusy(false);
      await refresh();
    }
  };

  const reroute = (from: string, to: string, cents: number) =>
    run(async () => {
      if (!plan) return;
      setPlan(await api.reroute(plan.id, from, to, cents));
    });

  const confirm = () =>
    run(async () => {
      if (!plan) return;
      setPlan(await api.confirm(plan.id));
    });

  const settle = () =>
    run(async () => {
      await api.settleAll();
      if (plan) setPlan(await api.plan(plan.id));
    });

  const classify = (id: string, classification: Classification) =>
    run(async () => {
      const result = await api.reclassify(id, classification);
      setPlan(result.plan);
    });

  /**
   * Put the demo back how it was found.
   *
   * Reloading the current persona wipes the ledger and re-seeds it, which is
   * what someone actually wants after clicking around: a way back to the start
   * that does not involve clearing cookies. It reloads whichever persona is
   * loaded rather than the default, so the region and the sample credits do not
   * change underneath them.
   */
  const reset = () =>
    run(async () => {
      setConfirmingReset(false);
      // The clock too: someone who skipped three weeks and then asked to
      // start over means the date as well as the ledger.
      await api.loadPersona(persona || "persona_gig_volatile", true);
      setPlan(null);
      setLastCredit(null);
      setNotice("Back to the start. Nothing here was ever real money.");
    });

  const advance = (days: number) =>
    run(async () => {
      await api.advanceClock(days);
      await api.roll();
    });

  const openPlan = (id: string) => run(async () => setPlan(await api.plan(id)));

  const samples = SAMPLES[state?.region ?? "AU"] ?? SAMPLES.AU;
  const pending = useMemo(
    () => plan?.transfers.some((t) => t.status === "SUBMITTED") ?? false,
    [plan],
  );

  return (
    <div className="flex min-h-screen flex-col">
      <header className="hair-b sticky top-0 z-30 bg-canvas">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-6 py-3">
          <Wordmark />

          <div className="ml-auto flex items-center gap-2">
            <Select
              label="Demo persona"
              value={persona}
              disabled={busy}
              onChange={loadPersona}
              options={personas.map((p) => ({
                value: p.id,
                label: p.label,
                hint: p.description,
              }))}
            />

            <Button
              variant="secondary"
              onClick={() => setAdjusting(true)}
              disabled={busy || !state}
            >
              Adjust
            </Button>

            {/* Two steps, because it throws away everything on screen and
                there is no undo. Inline rather than a modal: a dialog to guard
                a demo reset is heavier than the thing it guards, and the second
                click lands within a few pixels of the first. */}
            {confirmingReset ? (
              <span
                className="animate-rise flex items-center gap-2"
                onKeyDown={(e) => e.key === "Escape" && setConfirmingReset(false)}
              >
                <Button
                  variant="ghost"
                  autoFocus
                  onClick={() => setConfirmingReset(false)}
                >
                  Cancel
                </Button>
                <Button variant="danger" onClick={reset} loading={busy}>
                  Reset everything
                </Button>
              </span>
            ) : (
              <Button
                variant="secondary"
                onClick={() => setConfirmingReset(true)}
                disabled={busy || !state}
                title="Clear everything you have done and reload this persona"
              >
                Reset
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* The demo strip below is sticky, so the page has to reserve room for
          it or the last card on screen sits underneath it the whole way down.
          It is taller on a phone, where its buttons wrap. */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-6 pb-28 pt-12 sm:pb-20">
        {error && (
          <div
            role="alert"
            className="mb-8 rounded border border-neg/25 bg-neg/[0.06] px-4 py-2.5 text-body text-neg"
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="mb-8 rounded border border-pos/25 bg-pos/[0.06] px-4 py-2.5 text-body text-pos"
          >
            {notice}
          </div>
        )}

        {state && <Verdict state={state} inbox={inbox} />}

        {/* min-w-0 on both columns is load-bearing, not decoration. A grid item
            defaults to min-width:auto, so it refuses to shrink below its own
            content and the column silently grows past the viewport instead.
            Without these the page scrolled sideways by 122px at 364px wide. */}
        <div className="mt-12 grid items-start gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_260px]">
          <div className="min-w-0 space-y-4">
            <IncomeInbox inbox={inbox} onClassify={classify} busy={busy} />

            {plan ? (
              <>
                <SteeringWheel
                  plan={plan}
                  onReroute={reroute}
                  onConfirm={confirm}
                  busy={busy}
                />
                {pending && (
                  <Button
                    variant="secondary"
                    onClick={settle}
                    loading={busy}
                    className="w-full"
                  >
                    Settle transfers
                    <span className="font-normal text-faint">
                      stands in for the provider webhook
                    </span>
                  </Button>
                )}
              </>
            ) : (
              <div className="rounded-lg border border-dashed border-hair px-6 py-20 text-center">
                <p className="mx-auto max-w-xs text-body leading-relaxed text-faint">
                  When money lands, the plan for it appears here before anything
                  moves.
                </p>
              </div>
            )}
          </div>

          <div className="min-w-0 space-y-10">
            {state && <ObligationList state={state} />}

            {state && <GoalList state={state} />}

            {income.length > 0 && (
              <section className="animate-rise">
                <div className="hair-b pb-2.5">
                  <h2 className="text-body font-medium text-ink">Recent credits</h2>
                </div>
                <ul>
                  {income.slice(0, 6).map((item) => (
                    <li key={item.id}>
                      <button
                        onClick={() => item.plan_id && openPlan(item.plan_id)}
                        className="hair-b flex w-full items-baseline justify-between gap-3 py-2.5 text-left transition-colors hover:text-ink"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-mono text-caption text-subtle">
                            {item.description}
                          </span>
                          <span className="mt-0.5 block text-caption text-faint">
                            {item.classification.replace("_", " ").toLowerCase()}
                            {!item.eligible && " · not income"}
                          </span>
                        </span>
                        <span className="fig shrink-0 text-body text-muted">
                          {item.amount}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <p className="text-caption leading-relaxed text-faint">
              Every figure and transfer here is simulated. No bank is contacted and
              no money moves. Transfers would go only to an account you already own.
              Flow never selects an asset, never places a trade, and never holds
              your funds.
            </p>
          </div>
        </div>
      </main>

      {state && (
        <Adjust
          open={adjusting}
          onClose={() => setAdjusting(false)}
          state={state}
          onChanged={refresh}
        />
      )}

      <DemoTray
        samples={samples}
        onCredit={addIncome}
        onReplay={replayLastCredit}
        onAdvance={advance}
        canReplay={lastCredit !== null}
        today={state?.today ?? ""}
        busy={busy}
      />
    </div>
  );
}
