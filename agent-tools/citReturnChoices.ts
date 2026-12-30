/**
 * Pacioli (#130, task set2): the CIT return's choices, saved by the owner on
 * the CIT page (POST /api/approvals/settings `citReturnChoices`, recorded as
 * an approver action, as the year filings are) and read by get_cit_return
 * when the caller passes none. The agent never saves one (lead, set2 plan
 * Q1): a non-deductible account and a lower rate are the owner's tax
 * positions. Nothing here is signed, posted or read by the approval gate.
 *
 * The checks are the read's own, in one place, so a saved choice is never
 * one the read refuses.
 */
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { withDbTransaction } from 'models/dbTransaction';
import {
  CIT_ACCOUNT_CHOICES,
  CIT_CHOICES,
  CIT_RETURN_CHOICE,
  CIT_YEAR_CHOICES,
  CitChoice,
  EARLIER_RETURNS_CHOICE,
  isAccountChoice,
  savedCitReturnChoices,
  SavedCitReturnChoices,
} from 'models/regionalModels/vn/citReturnChoices';
import { AgentToolError, fieldError } from './errors';
import type { EarlierReturnsInput } from './earlierReturns';
import { earlierReturnsText, savedEarlierReturns } from './earlierReturnsEntry';
import { recordApproverAction } from './selfApproval';
import { amountArg } from './tools/citQuarters';
import { checkCodeUnder, INTEREST_WHAT } from './tools/interestCap';

/** The first year 03/TNDN is read for (get_cit_return refuses earlier). */
export const CIT_CHOICES_FIRST_YEAR = 2026;
const NOTHING = 'Nothing was saved.';

/** A stated CIT rate, in percent: above 0 and at most 50. */
export function citRateOf(rate: string, field = 'rate'): number {
  const r = Number(rate);
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(rate) || r <= 0 || r > 50)
    throw fieldError(
      field,
      `"${rate}" is not a percent above 0 and at most 50`
    );
  return r;
}

/**
 * A non-deductible account for B4: in the chart, an expense account, and
 * not 821 or a code taking it in.
 */
export async function checkNonDeductibleCode(
  fyo: Fyo,
  code: string,
  field: string
) {
  // agent r186 (Product/UX on ui r143/r144): 821, the CIT expense, is below
  // [A1] (profit before tax), so it never reduced it; named here it would
  // add tax that isn't owed. A code covering 821 (82, 8) is refused too.
  if (code && (code.startsWith('821') || '821'.startsWith(code)))
    throw fieldError(
      field,
      `${code} ${
        code.startsWith('821') ? 'is' : 'takes in'
      } 821, the corporate income tax expense: [A1] is the profit before tax, so 821 never reduced it, and adding it back in B4 would add tax that isn't owed. Name the expense accounts that are non-deductible, not 821.`
    );
  const acc = await getAccountByCode(fyo, code);
  if (!acc)
    throw fieldError(
      field,
      `no account ${code} in this company's chart`,
      'NOT_FOUND'
    );
  if (acc.rootType !== 'Expense')
    throw fieldError(field, `${code} is not an expense account`);
  return acc;
}

/** One list's codes, each checked as the read checks it. */
async function checkCodes(
  fyo: Fyo,
  choice: typeof CIT_ACCOUNT_CHOICES[number],
  codes: string[],
  prefix: string
) {
  for (const [i, code] of codes.entries()) {
    const field = `${prefix}${choice}[${i}]`;
    if (choice === 'nonDeductibleAccounts')
      await checkNonDeductibleCode(fyo, code, field);
    else
      await checkCodeUnder(
        fyo,
        code,
        choice === 'interestAccounts' ? '635' : '515',
        field,
        INTEREST_WHAT[choice]
      );
  }
}

export type ChoiceSource = 'argument' | 'saved' | 'none';
export interface ChoiceReport {
  value: string[] | string | null;
  from: ChoiceSource;
  savedOn?: string | null;
  actionId?: string | null;
}

interface ChoiceArgs {
  nonDeductibleAccounts?: string[];
  interestAccounts?: string[];
  interestIncomeAccounts?: string[];
  rate?: string;
  priorYearInQ1?: string;
}

/**
 * The choices get_cit_return reads: all but the 31 December true-up (#235
 * round 4), which only get_tax_calendar reads.
 */
const RETURN_CHOICES = CIT_CHOICES.filter(
  (c): c is Exclude<CitChoice, 'yearEndTrueUp'> => c !== 'yearEndTrueUp'
);
type ReturnChoice = typeof RETURN_CHOICES[number];

export const CHOICES_NOTE =
  'Choices passed in the call win; the others are the owner’s saved choices from the CIT page (the accounts for the company, the rate and the Q1 amount for the year). Nothing saved and nothing passed: none (the general 20% rate).';

/**
 * get_cit_return's choices: an argument wins; else the owner's saved one;
 * else none. `report` says which, per choice.
 */
export async function citReturnChoicesFor(
  fyo: Fyo,
  year: number,
  args: ChoiceArgs
): Promise<
  ChoiceArgs & {
    report: Record<ReturnChoice, ChoiceReport> & { note: string };
  }
> {
  const saved = await savedCitReturnChoices(fyo, year);
  const out: ChoiceArgs = {};
  const report = { note: CHOICES_NOTE } as Record<
    ReturnChoice,
    ChoiceReport
  > & {
    note: string;
  };
  for (const c of RETURN_CHOICES) {
    const given = args[c];
    const kept = saved[c];
    if (given !== undefined) {
      (out as Record<string, unknown>)[c] = given;
      report[c] = { value: given, from: 'argument' };
    } else if (kept) {
      (out as Record<string, unknown>)[c] = kept.value;
      report[c] = {
        value: kept.value,
        from: 'saved',
        savedOn: kept.savedOn,
        actionId: kept.actionId,
      };
    } else report[c] = { value: null, from: 'none' };
  }
  return { ...out, report };
}

/**
 * A refusal at a list the caller didn't pass says it is the owner's saved
 * one, and the way out (verifier set2 v1 S3-2): the code, the field and
 * the details stay; `savedChoice` names the list.
 */
export async function sayingSavedChoice<T>(
  report: Partial<Record<CitChoice, ChoiceReport>>,
  run: () => Promise<T>
): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (!(e instanceof AgentToolError)) throw e;
    const field = typeof e.details?.field === 'string' ? e.details.field : '';
    const c = CIT_ACCOUNT_CHOICES.find(
      (k) => field === k || field.startsWith(`${k}[`)
    );
    if (!c || report[c]?.from !== 'saved') throw e;
    throw new AgentToolError(
      e.code,
      `${e.message} (the owner’s saved choice on the CIT page; pass ${c} to use another list, or ask the owner to save a new one)`,
      { ...e.details, savedChoice: c }
    );
  }
}

export interface CitReturnChoicesInput {
  year: string;
  nonDeductibleAccounts?: string[] | null;
  interestAccounts?: string[] | null;
  interestIncomeAccounts?: string[] | null;
  rate?: string | null;
  priorYearInQ1?: string | null;
  yearEndTrueUp?: string | null;
  /** Issue 277: the owner's only; null clears it. */
  earlierReturns?: EarlierReturnsInput | null;
}

/** A list as saved: trimmed, each code once, in the order given. */
const listOf = (v: string[] | null) => [
  ...new Set((v ?? []).map((c) => c.trim()).filter(Boolean)),
];

const savedText = (s: SavedCitReturnChoices, c: CitChoice): string => {
  const v = s[c]?.value;
  return Array.isArray(v) ? v.join(',') : v ?? '';
};

const LIST_WORDS: Record<typeof CIT_ACCOUNT_CHOICES[number], string> = {
  nonDeductibleAccounts: 'non-deductible accounts',
  interestAccounts: 'interest accounts (635)',
  interestIncomeAccounts: 'interest-income accounts (515)',
};

function changeWords(
  c: CitChoice,
  year: string,
  before: string,
  after: string
) {
  const list = (v: string) => (v ? v.split(',').join(', ') : 'none');
  if (isAccountChoice(c))
    return `${LIST_WORDS[c]} ${list(after)} (they were ${list(before)})`;
  if (c === 'rate')
    return `the rate for ${year} is ${
      after ? `${after}%` : 'the general 20%'
    } (it was ${before ? `${before}%` : 'the general 20%'})`;
  if (c === 'yearEndTrueUp')
    return `${year}'s tax set aside on 31 December and due with the return is ${
      after ? `${after} đồng` : 'none'
    } (it was ${before ? `${before} đồng` : 'none'})`;
  return `an earlier year’s tax booked in Q1 ${year} is ${
    after ? `${after} đồng` : 'none'
  } (it was ${before ? `${before} đồng` : 'none'})`;
}

/**
 * The owner saves the choices given (only those; null or empty clears one).
 * One approver action for the save, its rows carrying its id, in one
 * transaction; a save that changes nothing records nothing.
 */
export async function setCitReturnChoices(
  fyo: Fyo,
  input: CitReturnChoicesInput & {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  year: string;
  changed: boolean;
  actionId: string | null;
  saved: Record<CitChoice, string[] | string | null>;
  words: string;
}> {
  const prefix = 'citReturnChoices.';
  if (fyo.singles.SystemSettings?.countryCode !== 'vn')
    throw fieldError(
      'citReturnChoices',
      `The CIT return's choices are saved for a Vietnamese company only. ${NOTHING}`
    );
  const year = String(input.year ?? '').trim();
  if (!/^\d{4}$/.test(year) || Number(year) < CIT_CHOICES_FIRST_YEAR)
    throw fieldError(
      `${prefix}year`,
      `"${year}" isn't a year the CIT return reads: give it as YYYY, ${CIT_CHOICES_FIRST_YEAR} or later. ${NOTHING}`
    );

  // What each given choice becomes, as stored text; checked first.
  const next = new Map<CitChoice, string>();
  for (const c of CIT_CHOICES) {
    const v = input[c];
    if (v === undefined) continue;
    if (isAccountChoice(c)) {
      const codes = listOf(v as string[] | null);
      try {
        await checkCodes(fyo, c, codes, prefix);
      } catch (e) {
        throw withNothingSaved(e);
      }
      next.set(c, codes.join(','));
    } else {
      const text = String(v ?? '').trim();
      try {
        if (text && c === 'rate') citRateOf(text, `${prefix}rate`);
        if (text && (c === 'priorYearInQ1' || c === 'yearEndTrueUp'))
          amountArg(`${prefix}${c}`, text);
      } catch (e) {
        throw withNothingSaved(e);
      }
      next.set(c, text);
    }
  }

  let earlier: string | undefined;
  if (input.earlierReturns !== undefined) {
    if (input.approverKind === 'delegate')
      throw new AgentToolError(
        'OWNER_ONLY',
        `${prefix}earlierReturns: only the owner says what the earlier returns showed, signed in; a Delegate can't. ${NOTHING}`,
        { field: 'approverKind', route: 'settings' }
      );
    earlier = input.earlierReturns
      ? earlierReturnsText(
          Number(year),
          input.earlierReturns,
          `${prefix}earlierReturns.`
        )
      : '';
  }

  const before = await savedCitReturnChoices(fyo, year);
  const changes: Partial<
    Record<
      CitChoice | typeof EARLIER_RETURNS_CHOICE,
      { before: string; after: string }
    >
  > = {};
  if (earlier !== undefined) {
    const was = (await savedEarlierReturns(fyo, Number(year)))?.text ?? '';
    if (was !== earlier)
      changes[EARLIER_RETURNS_CHOICE] = { before: was, after: earlier };
  }
  for (const [c, after] of next) {
    const was = savedText(before, c);
    if (was !== after) changes[c] = { before: was, after };
  }
  const changed = Object.keys(changes) as (keyof typeof changes)[];
  const savedNow = () => {
    const out = {} as Record<CitChoice, string[] | string | null>;
    for (const c of CIT_CHOICES) {
      const text = changes[c]?.after ?? savedText(before, c);
      out[c] = isAccountChoice(c)
        ? text
          ? text.split(',')
          : null
        : text || null;
    }
    return out;
  };
  if (!changed.length)
    return {
      year,
      changed: false,
      actionId: null,
      saved: savedNow(),
      words: 'Nothing changed: these are already the saved choices.',
    };

  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_cit_return_choices',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: { year, changed: changes },
    });
    for (const c of changed)
      await fyo.doc
        .getNewDoc(CIT_RETURN_CHOICE, {
          choice: c,
          year:
            c !== EARLIER_RETURNS_CHOICE && isAccountChoice(c) ? null : year,
          value: changes[c]?.after ?? '',
          approverId: input.approverId,
          reason: input.reason,
          actionId: id,
        })
        .sync();
    return id;
  });
  return {
    year,
    changed: true,
    actionId,
    saved: savedNow(),
    words: `Saved for the CIT return: ${changed
      .map((c) =>
        c === EARLIER_RETURNS_CHOICE
          ? `what the returns of the five years before ${year} showed ${
              changes[c]?.after ? 'is entered' : 'is no longer entered'
            }`
          : changeWords(
              c,
              year,
              changes[c]?.before ?? '',
              changes[c]?.after ?? ''
            )
      )
      .join('; ')}. Recorded as ${actionId}.`,
  };
}

/** A refusal from the read's checks, saying nothing was saved. */
function withNothingSaved(e: unknown): unknown {
  if (e instanceof Error && !e.message.endsWith(NOTHING))
    e.message = `${e.message}${e.message.endsWith('.') ? '' : '.'} ${NOTHING}`;
  return e;
}

/**
 * Settings: the saved choices (Vietnam only), the accounts and each year
 * with a saved rate or Q1 amount, for set3's read-only row.
 */
export async function citReturnChoiceSettings(
  fyo: Fyo
): Promise<Record<string, unknown>> {
  if (fyo.singles.SystemSettings?.countryCode !== 'vn') return {};
  if (!fyo.schemaMap[CIT_RETURN_CHOICE]) return {};
  const rows = (await fyo.db.getAllRaw(CIT_RETURN_CHOICE, {
    fields: ['year'],
    filters: { choice: ['in', [...CIT_YEAR_CHOICES]] },
  })) as { year: string | null }[];
  const years = [
    ...new Set(rows.map((r) => r.year).filter((y): y is string => !!y)),
  ]
    .sort()
    .reverse();
  const accounts = await savedCitReturnChoices(fyo, '');
  const byYear: Record<string, unknown> = {};
  for (const y of years) {
    const s = await savedCitReturnChoices(fyo, y);
    byYear[y] = {
      rate: s.rate?.value ?? null,
      priorYearInQ1: s.priorYearInQ1?.value ?? null,
      yearEndTrueUp: s.yearEndTrueUp?.value ?? null,
    };
  }
  return {
    citReturnChoices: {
      nonDeductibleAccounts: accounts.nonDeductibleAccounts?.value ?? [],
      interestAccounts: accounts.interestAccounts?.value ?? [],
      interestIncomeAccounts: accounts.interestIncomeAccounts?.value ?? [],
      years: byYear,
    },
  };
}
