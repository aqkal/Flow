import type { AppStateSnapshot } from "../api";

/**
 * What is due, as a dense list rather than a stack of cards.
 *
 * Financial tables earn their keep by being scannable: figures right aligned
 * and tabular, one line per row, hairlines instead of borders around each item.
 */
export function ObligationList({ state }: { state: AppStateSnapshot }) {
  return (
    <section className="animate-rise">
      <div className="hair-b flex items-baseline justify-between pb-2.5">
        <h2 className="text-body font-medium text-ink">Due next</h2>
        <span className="text-caption text-faint">soonest first</span>
      </div>

      <ul>
        {state.obligations.map((o) => {
          const pct = Math.min(
            100,
            Math.round((o.funded_cents / Math.max(o.amount_cents, 1)) * 100),
          );
          const covered = o.shortfall_cents === 0;
          const urgent = o.days_until_due <= 3 && !covered;

          return (
            <li key={o.id} className="hair-b py-3.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-body text-ink">{o.name}</span>
                <span className="fig shrink-0 text-caption text-faint">
                  <span className={covered ? "text-pos" : "text-muted"}>{o.funded}</span>
                  {" / "}
                  {o.amount}
                </span>
              </div>

              <div className="mt-2 h-0.5 overflow-hidden rounded-pill bg-hair">
                <div
                  className={`h-full origin-left animate-sweep rounded-pill ${
                    covered ? "bg-pos" : urgent ? "bg-neg" : "bg-[#7d8590]"
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-2 text-caption">
                <span className={urgent ? "text-neg" : "text-faint"}>
                  {o.days_until_due < 0
                    ? `${Math.abs(o.days_until_due)} days overdue`
                    : o.days_until_due === 0
                      ? "due today"
                      : `in ${o.days_until_due} day${o.days_until_due === 1 ? "" : "s"}`}
                  {" · "}
                  {o.cadence.toLowerCase()}
                </span>
                <span className={covered ? "text-pos" : "fig text-faint"}>
                  {covered ? "covered" : `${o.shortfall} to go`}
                </span>
              </div>

              {o.warning && (
                <p className="mt-2 text-caption leading-relaxed text-caution">
                  {o.warning}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
