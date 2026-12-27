/**
 * Issue 237: the control rules' names and settings. This file imports nothing,
 * on purpose. findings.ts builds the rules' list from them while it loads, and
 * duplicates.ts leads back to it through the statement of a party: with the
 * names in duplicates.ts, a process that loaded that file first had a list
 * without the two duplicate rules (testImportCycle137).
 */
export const DUPLICATE_BILL = 'DUPLICATE_BILL';
export const DUPLICATE_PAYMENT = 'DUPLICATE_PAYMENT';
export type DuplicateRule = typeof DUPLICATE_BILL | typeof DUPLICATE_PAYMENT;

/** Round 1's settings: named constants, echoed in every log (§4.10). */
export const BILL_SETTINGS = { likelyDays: 7 } as const;
export const PAYMENT_SETTINGS = { days: 3 } as const;
export const RULE_VERSION = 1;

export const UNSUPPORTED_MANUAL_JE = 'UNSUPPORTED_MANUAL_JE';
export const UNUSUAL_PAIR = 'UNUSUAL_PAIR';
export type JournalRule = typeof UNSUPPORTED_MANUAL_JE | typeof UNUSUAL_PAIR;

/** Round 2's settings: named constants, echoed in every log (§4.10). */
export const JE_SETTINGS = {
  periodEndDays: 3,
  postedLateDays: 10,
  roundUnit: { VND: 1_000_000, other: 1_000 },
  minDescription: 10,
  seldomUsedMax: 2,
  lookbackDays: 365,
} as const;
export const PAIR_SETTINGS = { lookbackDays: 365, minHistoryDays: 90 } as const;

export const MARKERS = [
  'PERIOD_END',
  'POSTED_LATE',
  'ROUND_AMOUNT',
  'LITTLE_DESCRIPTION',
  'SELDOM_USED_ACCOUNT',
  'UNUSUAL_PREPARER',
  'SELF_APPROVED',
  'UNUSUAL_PAIR',
] as const;
export type Marker = typeof MARKERS[number];

export const PRICE_CREEP = 'PRICE_CREEP';
export const PRICE_SETTINGS = {
  jumpPercent: 10,
  jumpOf: 3,
  driftPercent: 15,
  driftMinDays: 180,
  lookbackDays: 365,
} as const;

/**
 * The rules' list as it was given, or an error that stops the program: a rule
 * without its name or settings would go unread, and nobody would see it.
 */
export function wholeList<T extends { rule: string; settings: object }>(
  names: readonly string[],
  list: T[]
): T[] {
  const bad = list.findIndex(
    (r, i) => !r.rule || r.rule !== names[i] || !Object.keys(r.settings).length
  );
  if (bad >= 0 || list.length !== names.length)
    throw new Error(
      `The control rules' list isn't whole: ${
        bad >= 0
          ? `rule ${bad + 1} (${String(list[bad].rule)})`
          : `${list.length} rules, ${names.length} names`
      }. A file that it takes names or settings from was still loading (agent-tools/controls/rules.ts).`
    );
  return list;
}
