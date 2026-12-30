/**
 * Pacioli (#130, task set2): the CIT return's choices the owner saved on the
 * CIT page, so the return, its print and CSV, and get_cit_return read them
 * without the page's address. Append-only (CitReturnChoice), as AnnualFiling:
 * the latest row per choice (and year, for the per-year ones) is in force;
 * the earlier rows stay as the history. An empty value is a cleared choice.
 *
 * Per company: the non-deductible accounts (B4), the interest accounts (635)
 * and the interest-income accounts (515). Per year: the rate, an earlier
 * year's tax booked in Q1, and (#235 round 4) the year's 31 December
 * true-up: how much of Q4's set-aside is the year's tax due with the
 * return, read by get_tax_calendar only. Nothing here is signed, posted or read by the
 * approval gate.
 */
import type { Fyo } from 'fyo';
import { companyTimeZone, dateIn } from 'models/companyTimeZone';

export const CIT_RETURN_CHOICE = 'CitReturnChoice';

export const CIT_ACCOUNT_CHOICES = [
  'nonDeductibleAccounts',
  'interestAccounts',
  'interestIncomeAccounts',
] as const;
export const CIT_YEAR_CHOICES = [
  'rate',
  'priorYearInQ1',
  'yearEndTrueUp',
] as const;
/**
 * Issue 277: what the returns of the five years before showed, as text
 * (agent-tools/earlierReturnsEntry.ts). Not one of CIT_CHOICES: read and
 * checked by itself. A version before it skips the row.
 */
export const EARLIER_RETURNS_CHOICE = 'earlierReturns';
export type CitAccountChoice = typeof CIT_ACCOUNT_CHOICES[number];
export type CitYearChoice = typeof CIT_YEAR_CHOICES[number];
export type CitChoice = CitAccountChoice | CitYearChoice;
export const CIT_CHOICES: readonly CitChoice[] = [
  ...CIT_ACCOUNT_CHOICES,
  ...CIT_YEAR_CHOICES,
];

export const isAccountChoice = (c: CitChoice): c is CitAccountChoice =>
  (CIT_ACCOUNT_CHOICES as readonly string[]).includes(c);

/** One saved choice: its value (a list for the accounts) and its record. */
export interface SavedCitChoice<V> {
  value: V;
  name: string;
  actionId: string | null;
  savedOn: string | null;
}

export interface SavedCitReturnChoices {
  nonDeductibleAccounts: SavedCitChoice<string[]> | null;
  interestAccounts: SavedCitChoice<string[]> | null;
  interestIncomeAccounts: SavedCitChoice<string[]> | null;
  rate: SavedCitChoice<string> | null;
  priorYearInQ1: SavedCitChoice<string> | null;
  yearEndTrueUp: SavedCitChoice<string> | null;
}

/** "8111, 8112" → ["8111", "8112"]; empty → []. */
export const codesOf = (v: unknown): string[] =>
  String(v ?? '')
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);

/** task set2b (#84): the day a row was saved, in the company's zone. */
const dayOf = (v: unknown, timeZone: string): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : dateIn(d, timeZone);
};

const NONE: SavedCitReturnChoices = {
  nonDeductibleAccounts: null,
  interestAccounts: null,
  interestIncomeAccounts: null,
  rate: null,
  priorYearInQ1: null,
  yearEndTrueUp: null,
};

/**
 * The choices in force for `year`: the accounts per company, the rate and
 * the Q1 amount for that year. A cleared choice (the latest row empty) is
 * null, as one never saved.
 */
export async function savedCitReturnChoices(
  fyo: Fyo,
  year: string | number
): Promise<SavedCitReturnChoices> {
  if (!fyo.schemaMap[CIT_RETURN_CHOICE]) return { ...NONE };
  const rows = (await fyo.db.getAllRaw(CIT_RETURN_CHOICE, {
    fields: ['name', 'choice', 'year', 'value', 'actionId', 'created'],
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, unknown>[];
  // `created` can tie within a second: the autoincrement name breaks it.
  rows.sort(
    (a, b) =>
      String(a.created ?? '').localeCompare(String(b.created ?? '')) ||
      Number(a.name) - Number(b.name)
  );
  const y = String(year);
  const out: SavedCitReturnChoices = { ...NONE };
  const zone = rows.length ? (await companyTimeZone(fyo)).timeZone : 'UTC';
  for (const r of rows) {
    const choice = String(r.choice) as CitChoice;
    if (!CIT_CHOICES.includes(choice)) continue;
    if (!isAccountChoice(choice) && String(r.year ?? '') !== y) continue;
    const meta = {
      name: String(r.name),
      actionId: r.actionId ? String(r.actionId) : null,
      savedOn: dayOf(r.created, zone),
    };
    const raw = String(r.value ?? '').trim();
    if (isAccountChoice(choice)) {
      const codes = codesOf(raw);
      out[choice] = codes.length ? { value: codes, ...meta } : null;
    } else out[choice] = raw ? { value: raw, ...meta } : null;
  }
  return out;
}
