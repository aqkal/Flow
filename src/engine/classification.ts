/**
 * Working out what a credit actually is.
 *
 * Bank descriptions are short, abbreviated and inconsistent, so this is rules
 * over substrings and nothing cleverer. The important design choice is that it
 * is CONSERVATIVE: anything it cannot place confidently becomes UNKNOWN and
 * goes to the user rather than being guessed at.
 *
 * Guessing wrong here is expensive in both directions. Treating a loan as
 * income inflates the investment target and invests money that has to be paid
 * back; treating wages as an internal transfer means rent never gets funded. An
 * honest "we are not sure, is this income?" beats either.
 */

import type { Classification } from "./models";

// Ordered. The first table to match wins, so the unambiguous markers are checked
// before the looser ones.
const RULES: [Classification, string[]][] = [
  [
    "INTERNAL_TRANSFER",
    [
      "TRANSFER FROM SAVINGS",
      "TFR FROM",
      "TRANSFER FROM",
      "OWN ACCOUNT",
      "NETBANK XFER",
      "INTERNAL TRANSFER",
      "FROM MY ",
    ],
  ],
  ["REFUND", ["REFUND", "REVERSAL", "REVERSED", "CHARGEBACK", "RETURNED PURCHASE"]],
  [
    "GOVERNMENT",
    [
      "CENTRELINK",
      "SERVICES AUSTRALIA",
      "SERVICESAUST",
      "FAMILY TAX",
      "MEDICARE",
      "ATO ",
      "AUSTRALIAN TAXATION",
      "JOBSEEKER",
      "YOUTH ALLOWANCE",
      "AUSTUDY",
    ],
  ],
  [
    "LOAN",
    [
      "LOAN ADVANCE",
      "LOAN DRAWDOWN",
      "PERSONAL LOAN",
      "CREDIT LINE",
      "CASH ADVANCE",
      "AFTERPAY",
      "ZIP PAY",
      "WAGE ADVANCE",
    ],
  ],
  [
    "GIG",
    [
      "UBER",
      "DIDI",
      "OLA ",
      "DOORDASH",
      "MENULOG",
      "DELIVEROO",
      "AMAZON FLEX",
      "AIRTASKER",
      "FIVERR",
      "UPWORK",
      "FREELANCER",
      "HIPAGES",
      "RIDESHARE",
      "DRIVER PAYOUT",
      "WEEKLY PAYOUT",
      "PAYOUT",
      "INVOICE",
      "CONTRACT PAYMENT",
    ],
  ],
  [
    "SALARY",
    [
      "SALARY",
      "PAYROLL",
      "WAGES",
      "PAY RUN",
      "FORTNIGHTLY PAY",
      "NET PAY",
      "STAFF PAY",
    ],
  ],
];

// Credits that look like a person sending money by hand. Common, ambiguous, and
// exactly the case worth asking about rather than assuming.
//
// Both regions are listed. A US account seeing "VENMO CASHOUT" deserves the same
// "we think a person sent you this, which is it?" prompt an Australian account
// gets for an Osko transfer, rather than falling through to a shrug.
const PERSON_TO_PERSON =
  /\b(OSKO|PAYID|PAY ID|BPAY|DIRECT CREDIT|CREDIT TRANSFER|VENMO|ZELLE|CASH APP|CASHAPP|SQUARE CASH|POPMONEY)\b/i;

export interface ClassificationResult {
  classification: Classification;
  /** The substring that decided it. Shown in the UI so the call is inspectable
   * rather than magic. */
  matched: string | null;
}

export const needsReview = (result: ClassificationResult): boolean =>
  result.classification === "UNKNOWN";

export const explain = (result: ClassificationResult): string => {
  if (result.classification === "UNKNOWN") {
    if (result.matched) {
      return (
        `Looks like a person-to-person payment (${result.matched}). ` +
        `That could be a client paying you or a friend settling up.`
      );
    }
    return "No rule matched this description";
  }
  return `Matched "${result.matched}"`;
};

export const classify = (description: string): ClassificationResult => {
  const haystack = (description || "").toUpperCase();
  if (!haystack.trim()) return { classification: "UNKNOWN", matched: null };

  for (const [classification, markers] of RULES) {
    for (const marker of markers) {
      if (haystack.includes(marker)) {
        return { classification, matched: marker.trim() };
      }
    }
  }

  const person = PERSON_TO_PERSON.exec(haystack);
  if (person) {
    // Deliberately NOT income. An Osko transfer is just as likely to be a
    // friend repaying dinner as it is to be a client paying an invoice. Still
    // worth naming what we spotted, so the review prompt can explain itself
    // rather than just shrugging.
    return { classification: "UNKNOWN", matched: person[0] };
  }

  return { classification: "UNKNOWN", matched: null };
};
