/**
 * Pacioli (#104 P5, tools-dev; team/core-dev/plan-104.md §P5, Product/UX
 * W9 and words-104-p5): `get_form_1120h_preview`, a homeowners'
 * association's Form 1120-H tests and, when they allow the form, lines
 * 1–20, read from the year's books into the pure engine
 * (regional/forms/us1120h.ts). A preview: Pacioli files nothing.
 *
 * - Income: each Income account's year (credits less debits, closing
 *   entries left out), classed by its number (INCOME_DEFAULTS: 41xx and
 *   4200 exempt function income; 4300, 49xx other, on their lines). An
 *   income account the table doesn't name is other, on line 7, and listed
 *   in `unclassed`, so nothing counts as exempt function income unseen.
 * - Expenditures: each Expense account's year (debits less credits), the
 *   association's property unless named (6800 Income taxes), and the
 *   year's debits to 15xx (capital spending). Debits to 39xx (transfers to
 *   funds for future costs) and 14xx (investments) are listed as excluded
 *   (Form 1120-H instructions, Item C).
 * - Homes: the units (PropertyUnit, not disabled), each residential or not
 *   with its area, and the kind of association (HoaSettings
 *   associationKind, P3a).
 * The default classes' notes are shown beside their accounts.
 * - #104 P5b: the owner's choice in force for the year (form1120hCounts.ts)
 *   decides in place of the default, and its note says so with the
 *   default beside it. Every note and the unsorted sentence carry
 *   `recordAt` (the account and the year), for the page to link to the
 *   place; the agent's words name it.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import {
  CAPITAL_PREFIX,
  defaultExpenseClass,
  defaultIncomeClass,
  EXCLUDED_PREFIXES,
  ExcludedItem,
  ExpenditureItem,
  form1120HPreview,
  FORM_1120H_YEARS,
  DeductionLine,
  HoaKind,
  IncomeItem,
  IncomeLine,
  UnitItem,
} from 'regional/forms/us1120h';
import { formatOwnerAmount, fromCents, toCents } from 'regional/forms/us990';
import { AgentToolError, fieldError } from '../errors';
import { moneyToString } from '../money';
import {
  choiceWords,
  COUNTS_PLACE,
  countRows,
  countsInForce,
  defaultWords,
  fromWords,
  HOA,
  notAnAssociationIn,
  numberIn,
  typeSaid,
} from '../form1120hCounts';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { listWords } from './investmentValues';
import { getTrialBalance } from './trialBalance';
import { fiscalYearRange } from './us990';

export { HOA };

interface ChartRow {
  name: string;
  accountNumber: string | null;
  parentAccount: string | null;
}

async function chartRows(fyo: Fyo): Promise<ChartRow[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber', 'parentAccount'],
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    name: String(r.name),
    accountNumber: (r.accountNumber as string) || null,
    parentAccount: (r.parentAccount as string) || null,
  }));
}

async function assertAssociationYear(
  fyo: Fyo,
  year: string,
  range: { fromDate: string; toDate: string }
) {
  const off = await notAnAssociationIn(fyo, range);
  if (!off) return;
  const other = off.type;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `Form 1120-H is for a homeowners' or condo association, and this company is ${typeSaid(
      other
    )} in ${year}, so there's no Form 1120-H preview. If it is an association, change its type in Settings.`,
    { reason: 'FORM_1120H_NOT_AN_ASSOCIATION', organizationType: other }
  );
}

async function kindOf(fyo: Fyo): Promise<HoaKind | null> {
  const v = (await fyo
    .getValue(ModelNameEnum.HoaSettings, 'associationKind')
    .catch(() => null)) as string | null | undefined;
  return v === 'condominium' || v === 'residential' ? v : null;
}

async function unitsOf(fyo: Fyo): Promise<UnitItem[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PropertyUnit, {
    fields: ['name', 'area', 'residential', 'disabled'],
  })) as Record<string, unknown>[];
  return rows
    .filter((r) => !r.disabled)
    .map((r) => ({
      name: String(r.name),
      residential: !!r.residential,
      area:
        r.area === null || r.area === undefined || r.area === ''
          ? null
          : Number(r.area),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export async function form1120HOf(ctx: ToolContext, fiscalYear: string) {
  const { fyo } = ctx;
  const range = await fiscalYearRange(fyo, Number(fiscalYear));
  // verifier-2 r187 S3-1: a year before the form's table is a refusal in
  // words, not the engine's RangeError (HTTP 500).
  const first = FORM_1120H_YEARS[0].effectiveFrom;
  if (range.fromDate < first)
    throw fieldError(
      'fiscalYear',
      `Pacioli's Form 1120-H preview starts with ${first.slice(
        0,
        4
      )}, so there's no preview for ${fiscalYear}. Choose ${first.slice(
        0,
        4
      )} or later.`
    );
  await assertAssociationYear(fyo, fiscalYear, range);
  const rows = await chartRows(fyo);
  const tb = (await getTrialBalance.run(ctx, {
    ...range,
    excludeClosingEntries: true,
  })) as {
    accounts: {
      account: string;
      rootType: string;
      debit: unknown;
      credit: unknown;
    }[];
  };
  const cents = (v: unknown) =>
    toCents(typeof v === 'string' ? v : moneyToString(v as never));

  const income: IncomeItem[] = [];
  const expenditures: ExpenditureItem[] = [];
  const excluded: ExcludedItem[] = [];
  const recordAt = (account: string) => ({ account, fromYear: fiscalYear });
  const notes: {
    account: string;
    note: string;
    recordAt: { account: string; fromYear: string };
  }[] = [];
  const unclassed: {
    account: string;
    amount: string;
    recordAt: { account: string; fromYear: string };
  }[] = [];
  let unclassedCents = 0n;
  // P5b: the owner's choices in force this year (a `default` row is none).
  const chosen = new Map(
    [...countsInForce(await countRows(fyo), fiscalYear)].filter(
      ([, r]) => r.countsAs !== 'default'
    )
  );
  const counts: {
    account: string;
    fromYear: string;
    countsAs: string;
    line: string | null;
    why: string;
    actionId: string | null;
    words: string;
  }[] = [];
  const ownerNote = (
    account: string,
    rootType: 'Income' | 'Expense',
    n: string
  ) => {
    const row = chosen.get(account)!;
    const words = `Counts as ${fromWords(
      choiceWords(row.countsAs, row.line),
      row.fromYear
    )}, as you recorded ('${row.why}'). Pacioli's default: ${defaultWords(
      rootType,
      n
    )}${
      // Product/UX: the default says "not directly connected" when that's
      // what the owner changed.
      rootType === 'Expense' && row.line ? ', not directly connected' : ''
    }.`;
    counts.push({
      account,
      fromYear: row.fromYear,
      countsAs: row.countsAs,
      line: row.line,
      why: row.why,
      actionId: row.actionId,
      words,
    });
    notes.push({ account, note: words, recordAt: recordAt(account) });
  };
  for (const r of tb.accounts) {
    const debit = cents(r.debit);
    const credit = cents(r.credit);
    const n = numberIn(rows, r.account) ?? '';
    if (r.rootType === 'Income') {
      const amount = credit - debit;
      if (amount === 0n) continue;
      const own = chosen.get(r.account);
      if (own && (own.countsAs === 'exempt' || own.countsAs === 'other')) {
        income.push({
          account: r.account,
          amount,
          class: own.countsAs,
          ...(own.countsAs === 'other'
            ? { line: (own.line ?? '7') as IncomeLine }
            : {}),
        });
        ownerNote(r.account, 'Income', n);
        continue;
      }
      const c = defaultIncomeClass(n);
      income.push({
        account: r.account,
        amount,
        class: c.class,
        ...(c.line ? { line: c.line } : {}),
      });
      if (c.note)
        notes.push({
          account: r.account,
          note: c.note,
          recordAt: recordAt(r.account),
        });
      if (!c.named) {
        unclassedCents += amount;
        unclassed.push({
          account: r.account,
          amount: fromCents(amount),
          recordAt: recordAt(r.account),
        });
      }
      continue;
    }
    if (r.rootType === 'Expense') {
      const amount = debit - credit;
      if (amount === 0n) continue;
      const own = chosen.get(r.account);
      if (
        own &&
        (own.countsAs === 'property' || own.countsAs === 'notProperty')
      ) {
        expenditures.push({
          account: r.account,
          amount,
          kind: 'expense',
          property: own.countsAs === 'property',
          directlyConnected: own.line !== null,
          ...(own.line ? { line: own.line as DeductionLine } : {}),
        });
        ownerNote(r.account, 'Expense', n);
        continue;
      }
      const c = defaultExpenseClass(n);
      expenditures.push({
        account: r.account,
        amount,
        kind: 'expense',
        property: c.property,
        directlyConnected: c.directlyConnected,
      });
      if (c.note)
        notes.push({
          account: r.account,
          note: c.note,
          recordAt: recordAt(r.account),
        });
      continue;
    }
    if (debit === 0n) continue;
    if (n.startsWith(CAPITAL_PREFIX)) {
      expenditures.push({
        account: r.account,
        amount: debit,
        kind: 'capital',
        property: true,
        directlyConnected: false,
      });
      continue;
    }
    const ex = EXCLUDED_PREFIXES.find((e) => n.startsWith(e.prefix));
    if (ex) excluded.push({ account: r.account, amount: debit, why: ex.why });
  }
  const preview = form1120HPreview({
    fiscalYear,
    ...range,
    kind: await kindOf(fyo),
    income,
    expenditures,
    excluded,
    units: await unitsOf(fyo),
  });
  // Product/UX S3: a failed 60% test names the unsorted amount in it, and
  // points at the accounts, which follow the test in the answer (PUX -b).
  const grossFailed = preview.grossIncome.result === 'not-met';
  if (grossFailed && unclassedCents !== 0n)
    preview.grossIncome.words += ` ${formatOwnerAmount(
      unclassedCents
    )} of the gross income is in accounts Pacioli doesn't sort by default (see the accounts below).`;
  return {
    ...preview,
    notes,
    counts,
    unclassed,
    unclassedWords: unclassedWords(
      unclassed.map((u) => u.account),
      {
        linesShown: preview.mayFile1120H,
        grossFailed,
      }
    ),
  };
}

/**
 * Product/UX on P5 as built (S3), at a96510ac and on words-104-p5b: one
 * sentence for the income accounts the defaults don't sort; null when there
 * are none. Its variant follows whether the lines show (no "taxed on line
 * 7" when they don't); "the test may pass" only when the 60% test failed;
 * every variant ends with the way out, the place to record the answer.
 */
export function unclassedWords(
  accounts: string[],
  shown: { linesShown: boolean; grossFailed: boolean }
): string | null {
  if (!accounts.length) return null;
  const one = accounts.length === 1;
  const subject = `${listWords(accounts)} ${
    one ? "isn't" : "aren't"
  } among the accounts Pacioli sorts by default, so ${
    one ? "it's" : "they're"
  } counted as other income`;
  const ask = `Ask your preparer whether ${
    one ? "it's" : "they're"
  } exempt function income instead`;
  const way = `and record their answer in ${COUNTS_PLACE}.`;
  if (shown.linesShown)
    return `${subject}: taxed on line 7, and not as exempt function income in the 60% test. ${ask}, ${way}`;
  return `${subject}, not as exempt function income, in the 60% test. ${ask}${
    shown.grossFailed
      ? ` (if ${one ? 'it is' : 'they are'}, the test may pass)`
      : ''
  }, ${way}`;
}

const previewInput = s.object({
  fiscalYear: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'the calendar year the fiscal year begins in, e.g. 2026',
    description: 'The fiscal year, by the calendar year it begins in.',
  }),
});

export const getForm1120HPreview: ReadTool = {
  name: 'get_form_1120h_preview',
  kind: 'read',
  description:
    "#104 P5 (US homeowners' and condo associations, preview): Form 1120-H for a `fiscalYear`, read from the books (closing entries left out). The three tests, each with its percent (one decimal, cut down, never up), threshold, result (met, not-met, not-stated), the shortfall and words: gross income (at least 60% exempt function income: assessments, dues and fees from owners as owners; 41xx and 4200 by default; 4300 and 49xx other, on their lines), expenditures (at least 90% for the association's property: expense accounts but 6800 Income taxes, plus debits to 15xx; debits to 39xx transfers and 14xx investments are excluded, Item C), and homes (at least 85%: a condominium by the units' area used as homes, a residential association by the lots zoned residential; HoaSettings associationKind and PropertyUnit). When the tests allow the form: lines 1–20 (other income by line, the directly connected deductions, the 100 specific deduction, taxable income, tax at 30%); otherwise `notThisYear` says why and no figures. The due date (moved past a weekend), the choice each year with Form 1120, what isn't covered (timeshares, the 1120 comparison), `notes` beside their accounts (the default class's, or the owner's choice with the default: #104 P5b), `counts` (the owner's choices in force for the year, recorded in the approval page's settings, under Accounts on Form 1120-H; an agent can't set them), and `unclassed` (income accounts the defaults don't name: other, line 7) with `unclassedWords`, one sentence for them. Notes and unclassed accounts carry `recordAt` {account, fromYear} for the page's link. Refused (BUSINESS_RULE_VIOLATION, FORM_1120H_NOT_AN_ASSOCIATION) for a year the company isn't an association on both its first and last days. \"Preview: review with a US preparer. Not a filing. Pacioli never files a tax return.\"",
  input: previewInput,
  async run(ctx, input: InferShape<typeof previewInput.shape>) {
    return form1120HOf(ctx, input.fiscalYear);
  },
};
