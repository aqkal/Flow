import { money, type AppStateSnapshot, type Income } from "../api";
import { useCountUp } from "../useCountUp";

interface Props {
  state: AppStateSnapshot;
  inbox: Income[];
}

type Tone = "pos" | "caution" | "neg";

const DOT: Record<Tone, string> = {
  pos: "bg-pos",
  caution: "bg-caution",
  neg: "bg-neg",
};

/**
 * The "am I okay?" answer, in the largest type on the page.
 *
 * Everything else is detail. Someone with irregular income opens this to find
 * out one thing, and making them assemble it from four separate numbers is a
 * failure of hierarchy.
 *
 * The headline is composed from the underlying figures rather than printed from
 * a warning string, because display type has to be short to work. The long
 * sentence belongs beside the obligation it describes.
 */
export function Verdict({ state, inbox }: Props) {
  const short = state.obligations
    .filter((o) => o.shortfall_cents > 0)
    .sort((a, b) => a.days_until_due - b.days_until_due);
  const atRisk = short.filter((o) => o.warning);
  const overdue = short.filter((o) => o.days_until_due < 0);

  let tone: Tone = "pos";
  let headline = "Everything due is covered";
  let detail = "Nothing needs you right now.";

  if (inbox.length > 0) {
    tone = "caution";
    headline =
      inbox.length === 1
        ? "One credit to identify"
        : `${inbox.length} credits to identify`;
    detail = "Nothing moves until you say what they are.";
  } else if (overdue.length > 0) {
    const o = overdue[0];
    tone = "neg";
    headline = `${o.name} is overdue`;
    detail = `${o.shortfall} still owing, ${Math.abs(o.days_until_due)} days past due.`;
  } else if (atRisk.length > 0) {
    const o = atRisk[0];
    tone = "caution";
    // The PROJECTED gap, not the raw unfunded amount. Rent can be $1,800
    // unfunded and still only $882 short once expected earnings are counted,
    // and the headline must not contradict the warning sitting below it.
    headline = `${o.name} is heading ${o.projected_short} short`;
    detail =
      `Due in ${o.days_until_due} days. At ${state.forecast_daily} a day you do not close it` +
      (atRisk.length > 1
        ? `, and ${atRisk.length - 1} more are heading the same way.`
        : ".");
  } else if (short.length > 0) {
    const o = short[0];
    headline = "On track";
    detail = `${o.name} still needs ${o.shortfall}, due in ${o.days_until_due} days. Your usual earnings cover it.`;
  }

  return (
    <section className="ambient">
      <div className="stagger">
        <div className="flex items-center gap-2">
          <span className={`h-1 w-1 rounded-pill ${DOT[tone]}`} />
          <span className="eyebrow">Where you stand</span>
        </div>

        <h1 className="mt-5 max-w-3xl text-balance text-[30px] font-book leading-[1.08] tracking-[-0.03em] text-ink sm:text-display">
          {headline}
        </h1>

        <p className="mt-4 max-w-md text-lede leading-relaxed text-subtle">{detail}</p>
      </div>

      {/* Five figures, so the wrap points move: two columns on a phone, five
          across from `md` up. Not `sm`, because five money figures at 21px do
          not fit in a 640px viewport without the digits colliding. */}
      <dl className="hair-t stagger mt-12 grid grid-cols-2 md:grid-cols-5">
        <Figure
          label="Typical day"
          cents={state.forecast_daily_cents}
          note="from your history"
        />
        <Figure
          label="Managed"
          cents={state.cumulative_eligible_income_cents}
          note="since you connected"
        />
        <Figure
          label="Buffer"
          cents={state.buffer.current_cents}
          note={`of ${state.buffer.target}`}
          done={
            state.buffer.target_cents > 0 &&
            state.buffer.current_cents >= state.buffer.target_cents
          }
        />
        <Figure
          label="Invested"
          cents={state.investment.invested_cents}
          note={
            state.investment.behind_cents > 0
              ? `${state.investment.behind} behind`
              : `of ${state.investment.target}`
          }
          behind={state.investment.behind_cents > 0}
        />
        <Figure
          label="Spendable"
          cents={state.spendable_cents}
          note="yours, already"
        />
      </dl>
    </section>
  );
}

function Figure({
  label,
  cents,
  note,
  done = false,
  behind = false,
}: {
  label: string;
  cents: number;
  note: string;
  done?: boolean;
  behind?: boolean;
}) {
  const shown = useCountUp(cents);

  return (
    <div className="py-6 pr-6 [&:nth-child(n+3)]:hair-t md:[&:not(:first-child)]:hair-l md:[&:not(:first-child)]:pl-6 md:[&:nth-child(n+3)]:border-t-0">
      <dt className="eyebrow">{label}</dt>
      <dd className="fig mt-3 text-figure font-medium text-ink">{money(shown)}</dd>
      <div
        className={`mt-1.5 text-caption ${
          behind ? "text-caution" : done ? "text-pos" : "text-faint"
        }`}
      >
        {note}
      </div>
    </div>
  );
}
