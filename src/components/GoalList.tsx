import type { AppStateSnapshot } from "../api";
import { money } from "../api";

/**
 * Optional goals, kept visually below what is due.
 *
 * The distinction the whole product rests on is that obligations are owed and
 * goals are wanted, so these get a quieter treatment than "Due next": no urgency
 * colour, no countdown, and an amber track rather than the grey of a bill. A
 * goal falling behind is a preference not being met, not a bill being missed,
 * and the interface should never make the two look equally alarming.
 */
export function GoalList({ state }: { state: AppStateSnapshot }) {
  if (state.goals.length === 0) return null;

  return (
    <section className="animate-rise">
      <div className="hair-b flex items-baseline justify-between pb-2.5">
        <h2 className="text-body font-medium text-ink">Saving toward</h2>
        <span className="text-caption text-faint">after everything due</span>
      </div>

      <ul>
        {state.goals.map((goal) => {
          const pct = Math.min(
            100,
            Math.round((goal.saved_cents / Math.max(goal.target_cents, 1)) * 100),
          );
          const met = goal.saved_cents >= goal.target_cents;
          const left = Math.max(0, goal.target_cents - goal.saved_cents);

          return (
            <li key={goal.id} className="hair-b py-3.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-body text-ink">{goal.name}</span>
                <span className="fig shrink-0 text-caption text-faint">
                  <span className={met ? "text-pos" : "text-muted"}>
                    {money(goal.saved_cents)}
                  </span>
                  {" / "}
                  {money(goal.target_cents)}
                </span>
              </div>

              <div className="mt-2 h-0.5 overflow-hidden rounded-pill bg-hair">
                <div
                  className={`h-full origin-left animate-sweep rounded-pill ${
                    met ? "bg-pos" : "bg-[#d29922]"
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-2 text-caption">
                <span className="fig text-faint">{pct}%</span>
                <span className={met ? "text-pos" : "fig text-faint"}>
                  {met ? "reached" : `${money(left)} to go`}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
