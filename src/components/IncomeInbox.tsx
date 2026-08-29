import type { Classification, Income } from "../api";
import { Button } from "./ui/Button";

const CHOICES: { value: Classification; label: string; income: boolean }[] = [
  { value: "GIG", label: "Gig work", income: true },
  { value: "SALARY", label: "Salary", income: true },
  { value: "INTERNAL_TRANSFER", label: "My own money", income: false },
  { value: "REFUND", label: "Refund", income: false },
  { value: "LOAN", label: "Borrowed", income: false },
  { value: "GOVERNMENT", label: "Government", income: false },
];

interface Props {
  inbox: Income[];
  onClassify: (id: string, classification: Classification) => void;
  busy: boolean;
}

/**
 * Credits the classifier would not guess at.
 *
 * A queue, not an error state. Rules over bank descriptions will always be
 * wrong sometimes, and an app that asks "is this income?" is more trustworthy
 * than one that quietly guesses and then moves money on the guess.
 */
export function IncomeInbox({ inbox, onClassify, busy }: Props) {
  if (inbox.length === 0) return null;

  return (
    <section className="animate-rise overflow-hidden rounded-lg border border-caution/20 bg-s1">
      <header className="hair-b flex items-center gap-2 px-5 py-3">
        <span className="h-1.5 w-1.5 rounded-pill bg-caution" />
        <h2 className="text-body font-medium text-ink">Needs you</h2>
        <span className="fig text-caption text-faint">{inbox.length}</span>
      </header>

      <ul>
        {inbox.map((item) => (
          <li key={item.id} className="hair-b px-5 py-4 last:border-0">
            <div className="flex items-baseline justify-between gap-3">
              <span className="truncate font-mono text-caption text-subtle">
                {item.description}
              </span>
              <span className="fig shrink-0 text-figure font-medium text-ink">
                {item.amount}
              </span>
            </div>
            <p className="mt-1 text-caption text-faint">{item.why}</p>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {CHOICES.map((c) => (
                <Button
                  key={c.value}
                  size="sm"
                  disabled={busy}
                  onClick={() => onClassify(item.id, c.value)}
                >
                  {c.label}
                  <span className="font-normal text-faint">
                    {c.income ? "income" : "not"}
                  </span>
                </Button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
