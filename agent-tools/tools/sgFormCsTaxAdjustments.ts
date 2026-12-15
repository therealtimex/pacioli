/**
 * Pacioli (issue 120, preview): `get_sg_form_cs_tax_adjustments`, Part B of
 * Singapore's Form C-S ("Tax Adjustments" on myTax), items 1 to 20, for one
 * financial year, read-only from the books. It prepares figures and a
 * preview only: it never files, submits, sends or saves anything, makes no
 * network call, and gives no tax figure (no exempt amount, rate, rebate or
 * tax payable). Item 20 carries only its form label.
 *
 * - The front half (company, year, refusals, item 1, the warnings about the
 *   year) is ../sgCitBooks.ts's, shared with get_sg_form_cs_headline.
 * - Items 2 to 4 and 15 come from the profit and loss, closing entries left
 *   out, by the Singapore chart's account names: the defaults (Interest
 *   Income for items 2 and 15, CIT-18; depreciation, Donations and Loss on
 *   Disposal of FA for item 4, CIT-3), which can't be switched off, plus
 *   the owner's three account lists, passed in the call for this answer
 *   only and never saved. A list names accounts; a group takes its leaves;
 *   each account counts once.
 * - Items 6 to 8, 10 to 13, 14a, 14b, 16, 18, 19a and 19b are stated in the
 *   call (`stated`) or not filled. myTax shows 0 in every Part B field until
 *   one is entered, so a figure Pacioli doesn't know is null, never 0.
 * - Items 5, 9, 14c, 17 and 20 are worked out from the items they use: the
 *   figure to enter from their whole dollars (as myTax does, CIT-21), the
 *   exact amount from their cents. One with an input unknown is null and
 *   names it (`missing`); no partial total is given. Item 17 or 20 is null
 *   when the amounts set off are more than the income before them
 *   (CIT-20).
 * - Books not in SGD: items 1 to 5 in the books' currency with no figure to
 *   enter, items 6 to 20 left to the accountant, and `stated` refused.
 */
import {
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
  Units,
  ZERO,
} from '../decimal';
import { fieldError } from '../errors';
import {
  SG_CIT_ADJUSTMENTS_SOURCE,
  SG_CIT_CHOICES_NOTE,
  SG_CIT_DEFAULTS,
  SG_CIT_QUOTES,
  SG_CIT_SOURCES,
  SG_FORM_CS_NOT_IN_ADJUSTMENTS,
  SG_FORM_CS_PART_B_LABELS,
  SG_FORM_CS_PART_B_SOURCES,
  SG_FORM_CS_STATED_ITEMS,
  SG_FORM_CS_THRESHOLD,
  SG_FORM_CS_WHERE,
  SgCitSource,
  SgFormCsStatedItem,
} from '../sgCit';
import {
  booksCurrencyOf,
  cents,
  ChartAccount,
  exactOf,
  item1Of,
  MEDICAL_ACCOUNTS,
  medicalWarningOf,
  plReaderOf,
  REMUNERATION_ACCOUNTS,
  REVENUE_GROUP,
  sgCitBooksOf,
  sgCitYearOf,
  SgCitChart,
  SgFormCsWarning,
  TAX_GROUP,
  yearOut,
  yearWarningsOf,
} from '../sgCitBooks';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { ModelNameEnum } from 'models/types';
import { GST_F5_PREVIEW_NOTE } from './sgGstF5';

const accountList = (what: string) =>
  s.optional(
    s.array(
      s.string({
        max: 200,
        description: 'An account name, as in the chart of accounts.',
      }),
      {
        max: 50,
        description: `${what} Account names (at most 50); a group takes the accounts under it. For this answer only: never saved. [] means none.`,
      }
    )
  );

export const sgFormCsTaxAdjustmentsInput = s.object({
  fiscalYearEnd: s.optional(
    s.date(
      'The last day of one of the company’s financial years (YYYY-MM-DD), as set in Settings. Left out: the latest financial year that has ended.'
    )
  ),
  nonDeductibleAccounts: accountList(
    'Expense accounts that are not tax deductible, added back in item 4 beside the defaults (fines and penalties, private expenses, S-plate car costs, expenses that earn rent or interest). Not Tax Expenses, which item 1 adds back already.'
  ),
  nonTaxableAccounts: accountList(
    'Income accounts that are not taxable, taken out in item 3 (a gain on disposing of fixed assets, exempt dividends, a grant the accountant calls not taxable). Not under Direct Income.'
  ),
  separateSourceAccounts: accountList(
    'Income accounts outside the company’s trade, taken out in item 2 beside the interest under Interest Income (rent, for example). Not under Direct Income.'
  ),
  stated: s.optional(
    s.array(
      s.object({
        item: s.enum(
          SG_FORM_CS_STATED_ITEMS,
          'The item: "6", "7", "8", "10", "11", "12", "13", "14a", "14b", "16", "18", "19a" or "19b".'
        ),
        amount: s.money({
          description:
            'The amount, 0 or more, to the cent (e.g. "2000.00"); "0" is an answer.',
        }),
        from: s.optional(
          s.string({
            max: 140,
            description:
              'Where the amount comes from, echoed back (e.g. "IRAS pre-fill on myTax").',
          })
        ),
      }),
      {
        max: 13,
        description:
          'Amounts the owner or the accountant gives for the items the books can’t show, each item once. Refused when the books aren’t in SGD.',
      }
    )
  ),
});
export type SgFormCsTaxAdjustmentsArgs = InferShape<
  typeof sgFormCsTaxAdjustmentsInput.shape
>;

/** Default account names on the Singapore chart, by item. */
const INTEREST_GROUP = 'Interest Income';
const DEPRECIATION_GROUP = 'Depreciation';
const DEPRECIATION_TYPE = 'Depreciation';
const DONATIONS = 'Donations';
const LOSS_ON_DISPOSAL = 'Loss on Disposal of FA';
const GRANTS = ['Government Grants'];
const EXCHANGE = ['Currency Exchange Differences'];
const OTHER_INCOME = ['Other Income', 'Service Charges'];

type ListKey =
  | 'nonDeductibleAccounts'
  | 'nonTaxableAccounts'
  | 'separateSourceAccounts';
const LISTS: ListKey[] = [
  'nonDeductibleAccounts',
  'nonTaxableAccounts',
  'separateSourceAccounts',
];
const LIST_WORDS: Record<ListKey, string> = {
  nonDeductibleAccounts: 'the non-deductible accounts',
  nonTaxableAccounts: 'the non-taxable accounts',
  separateSourceAccounts: 'the separate-source accounts',
};

export interface SgCitChoiceReport {
  value: string[] | null;
  from: 'argument' | 'saved' | 'none';
  savedOn?: string | null;
  actionId?: string | null;
}

export interface SgPartBAccount {
  account: string;
  amount: string;
  why: string;
}

export interface SgPartBRow {
  item: number;
  sub?: 'a' | 'b' | 'c';
  label: string;
  from: 'books' | 'stated' | 'computed' | 'notFilled';
  exact: string | null;
  toEnter: string | null;
  how: string;
  accounts?: SgPartBAccount[];
  formula?: string;
  inputs?: string[];
  missing?: string[];
  statedFrom?: string;
  source: SgCitSource;
  default?: string;
}

/** "14a" → item 14, sub "a". */
const itemOf = (key: string) => {
  const m = /^(\d+)([abc])?$/.exec(key)!;
  return {
    item: Number(m[1]),
    ...(m[2] ? { sub: m[2] as 'a' | 'b' | 'c' } : {}),
  };
};
/** "items 6, 7 and 8". */
const listWords = (keys: string[]) =>
  keys.length < 2
    ? keys.join('')
    : `${keys.slice(0, -1).join(', ')} and ${keys[keys.length - 1]}`;
const whole = (u: Units) => roundHalfAwayFromZero(u, 0);
const max0 = (u: Units) => (u < ZERO ? ZERO : u);
const STATED_AMOUNT = /^\d{1,15}(\.\d{1,2})?$/;

/** A figure: the exact amount to the cent and the whole dollars to enter. */
interface Figure {
  exact: Units;
  enter: Units;
}

/**
 * The owner's lists, checked: each name in the chart, of the right kind,
 * not Tax Expenses (non-deductible) or Direct Income (income lists), and
 * no account in two lists. Returns each list's leaves.
 */
function checkedLists(
  chart: SgCitChart,
  args: SgFormCsTaxAdjustmentsArgs
): Record<ListKey, { value: string[] | null; leaves: Map<string, string> }> {
  const out = {} as Record<
    ListKey,
    { value: string[] | null; leaves: Map<string, string> }
  >;
  /** Each leaf already in a list: the list and the name that reached it. */
  const taken = new Map<string, { list: ListKey; name: string }>();
  const related = (a: string, b: string) =>
    chart.ancestors(a).includes(b) || chart.ancestors(b).includes(a);
  for (const list of LISTS) {
    const given = args[list];
    const leaves = new Map<string, string>();
    if (given === undefined) {
      out[list] = { value: null, leaves };
      continue;
    }
    const value: string[] = [];
    for (const [i, raw] of given.entries()) {
      const name = String(raw ?? '').trim();
      const field = `${list}[${i}]`;
      if (!name || value.includes(name)) continue;
      const acc = chart.get(name);
      if (!acc)
        throw fieldError(
          field,
          `"${name}" isn't in this company's chart of accounts. Check the name in the chart (it must match exactly), or leave it out. Nothing else was read.`,
          'NOT_FOUND'
        );
      const income = list !== 'nonDeductibleAccounts';
      const want = income ? 'Income' : 'Expense';
      if (acc.rootType !== want)
        throw fieldError(
          field,
          `"${name}" is ${
            acc.rootType === 'Income' || acc.rootType === 'Expense'
              ? `an ${acc.rootType.toLowerCase()}`
              : `a ${acc.rootType.toLowerCase()}`
          } account, and ${
            LIST_WORDS[list]
          } are ${want.toLowerCase()} accounts. Name ${want.toLowerCase()} accounts only.`
        );
      if (!income && chart.has(TAX_GROUP) && related(name, TAX_GROUP))
        throw fieldError(
          field,
          `"${name}" ${
            name === TAX_GROUP
              ? 'is'
              : chart.ancestors(name).includes(TAX_GROUP)
              ? 'is under'
              : 'takes in'
          } Tax Expenses, which item 1 already adds back, so naming it here would count it twice. Name the other expense accounts that aren't deductible.`
        );
      if (income && chart.has(REVENUE_GROUP) && related(name, REVENUE_GROUP))
        throw fieldError(
          field,
          `"${name}" ${
            name === REVENUE_GROUP
              ? 'is'
              : chart.ancestors(name).includes(REVENUE_GROUP)
              ? 'is under'
              : 'takes in'
          } Direct Income, the revenue from the company's trade, so it can't be ${
            list === 'nonTaxableAccounts' ? 'non-taxable' : 'separate-source'
          } income here. Name the income accounts outside it.`
        );
      for (const leaf of chart.under(name) ?? []) {
        const other = taken.get(leaf.name);
        if (other && other.list !== list)
          throw fieldError(
            field,
            `"${name}" ${
              leaf.name === name ? 'is' : `takes in "${leaf.name}", which is`
            } also in ${LIST_WORDS[other.list]} (as "${
              other.name
            }"): an account can be in one list only. Take it out of one of them.`
          );
        if (!other) taken.set(leaf.name, { list, name });
        if (!leaves.has(leaf.name)) leaves.set(leaf.name, name);
      }
      value.push(name);
    }
    out[list] = { value, leaves };
  }
  return out;
}

/** The stated items, checked: each a stated item, once, 0 or more, to the cent. */
function checkedStated(
  args: SgFormCsTaxAdjustmentsArgs,
  currency: string
): Map<string, { amount: Units; from?: string }> {
  const stated = new Map<string, { amount: Units; from?: string }>();
  const given = args.stated ?? [];
  if (given.length && currency !== 'SGD')
    throw fieldError(
      'stated',
      `The books are kept in ${
        currency || 'another currency'
      }, not Singapore dollars, and the return's amounts are in Singapore dollars, so Pacioli takes no stated items for these books: items 6 to 20 are left to the accountant, who works them out in Singapore dollars. Ask again without stated items.`
    );
  const at = new Map<string, number>();
  for (const [i, row] of given.entries()) {
    const key = String(row?.item ?? '');
    if (!(SG_FORM_CS_STATED_ITEMS as readonly string[]).includes(key))
      throw fieldError(
        `stated[${i}].item`,
        `"${key}" isn't an item that can be stated here. Give one of ${listWords(
          [...SG_FORM_CS_STATED_ITEMS]
        )}: items 1 to 5 and 15 come from the books, and 9, 14c, 17 and 20 are worked out from the others.`
      );
    if (at.has(key))
      throw fieldError(
        `stated[${i}].item`,
        `item ${key} is given twice (also at stated[${at.get(
          key
        )}]). Give each item once.`
      );
    at.set(key, i);
    const text = String(row?.amount ?? '').trim();
    if (text.startsWith('-'))
      throw fieldError(
        `stated[${i}].amount`,
        `"${text}" for item ${key} is below 0. Give the amount as 0 or more, as the form asks.`
      );
    if (!STATED_AMOUNT.test(text))
      throw fieldError(
        `stated[${i}].amount`,
        /^\d+\.\d{3,}$/.test(text)
          ? `"${text}" for item ${key} has more than 2 decimals. Give it to the cent.`
          : `"${text}" for item ${key} isn't an amount. Give it like "2000.00".`
      );
    const from = row?.from === undefined ? undefined : String(row.from).trim();
    if (from !== undefined && from.length > 140)
      throw fieldError(
        `stated[${i}].from`,
        'is longer than 140 characters. Shorten it.'
      );
    stated.set(key, {
      amount: parseUnits(text)!,
      ...(from ? { from } : {}),
    });
  }
  return stated;
}

/** Leaves under a name, or [] when it isn't in the chart. */
const leavesOf = (chart: SgCitChart, name: string): ChartAccount[] =>
  chart.under(name) ?? [];

/**
 * The tax adjustments; `opts.today` stands in for the company's today
 * (specs). The refusals are the headline's (BUSINESS_RULE_VIOLATION with
 * details.reason and the preview line), then the field errors
 * (VALIDATION_ERROR or NOT_FOUND, details.field); nothing is read after one.
 */
export async function sgFormCsTaxAdjustmentsOf(
  ctx: ToolContext,
  args: SgFormCsTaxAdjustmentsArgs,
  opts: { today?: string } = {}
) {
  const { fyo } = ctx;
  const year = await sgCitYearOf(fyo, args, {
    today: opts.today,
    twelveMonthsSource: SG_CIT_SOURCES.twelveMonthsPartB,
  });
  const currency = booksCurrencyOf(fyo);
  const sgd = currency === 'SGD';
  const stated = checkedStated(args, currency);
  const books = await sgCitBooksOf(fyo, year);
  const { chart, pl, plAmount } = books;
  const lists = checkedLists(chart, args);

  const warnings: SgFormCsWarning[] = [];
  const used = new Set<string>();
  const reader = plReaderOf(books, warnings);
  const amountOf = (name: string) => plAmount.get(name) ?? ZERO;
  const figureOf = (total: Units): Figure => ({
    exact: cents(total),
    enter: whole(total),
  });

  // Each row's figure, or null when not known, by its key ("14a").
  const figures = new Map<string, Figure | null>();
  const rows: SgPartBRow[] = [];
  const base = (key: string) => ({
    ...itemOf(key),
    label: SG_FORM_CS_PART_B_LABELS[key],
  });
  const out = (
    key: string,
    from: SgPartBRow['from'],
    figure: Figure | null,
    how: string,
    more: Partial<SgPartBRow> = {}
  ) => {
    figures.set(key, figure);
    if (more.default) used.add(more.default);
    rows.push({
      ...base(key),
      from,
      exact: figure ? formatUnits(figure.exact, 2) : null,
      toEnter: figure && sgd ? formatUnits(figure.enter, 0) : null,
      how,
      ...more,
      source: SG_FORM_CS_PART_B_SOURCES[key],
    } as SgPartBRow);
  };
  const noEnter = sgd
    ? ''
    : ` No figure to enter is given: the books are in ${
        currency || 'another currency'
      }, and the return's amounts are in Singapore dollars.`;
  const accountRows = (
    leaves: Map<string, string>
  ): { accounts: SgPartBAccount[]; total: Units } => {
    let total = ZERO;
    const accounts = [...leaves].map(([account, why]) => {
      const a = amountOf(account);
      total += a;
      return { account, amount: exactOf(a), why };
    });
    return { accounts, total };
  };

  // Item 1 (CIT-2): the profit for the year plus Tax Expenses.
  const one = item1Of(reader, pl, warnings);
  out('1', 'books', figureOf(one.total), `${one.how}${noEnter}`, {
    accounts: one.tax.accounts.map((a) => ({
      ...a,
      why: 'Under Tax Expenses, added back (a default)',
    })),
    default: 'CIT-2',
  });

  // Item 2 (CIT-18): the interest under Interest Income, unless named
  // non-taxable, and the accounts named separate-source.
  const nonTaxable = lists.nonTaxableAccounts.leaves;
  const separate = lists.separateSourceAccounts.leaves;
  if (!chart.has(INTEREST_GROUP))
    reader.missing(
      2,
      INTEREST_GROUP,
      ' Item 15 reads it too, so it is 0 as well.'
    );
  const interest = leavesOf(chart, INTEREST_GROUP).filter(
    (l) => !nonTaxable.has(l.name)
  );
  const item2Leaves = new Map<string, string>();
  for (const l of interest)
    item2Leaves.set(l.name, 'Under Interest Income (a default)');
  for (const [leaf, name] of separate)
    item2Leaves.set(
      leaf,
      leaf === name
        ? 'Named separate-source'
        : `Named separate-source (under "${name}")`
    );
  const two = accountRows(item2Leaves);
  out(
    '2',
    'books',
    figureOf(two.total),
    `Income outside the company's trade, as in the profit and loss: the interest under Interest Income${
      nonTaxable.size &&
      interest.length < leavesOf(chart, INTEREST_GROUP).length
        ? ' (less any named non-taxable, which is in item 3)'
        : ''
    }${
      separate.size
        ? ', and the accounts named separate-source; income other than interest comes back in items 14a or 16'
        : ''
    }. Each account counts once.${noEnter}`,
    { accounts: two.accounts, default: 'CIT-18' }
  );

  // Item 3: only the accounts named non-taxable.
  const three = accountRows(
    new Map(
      [...nonTaxable].map(([leaf, name]) => [
        leaf,
        leaf === name
          ? 'Named non-taxable'
          : `Named non-taxable (under "${name}")`,
      ])
    )
  );
  out(
    '3',
    'books',
    figureOf(three.total),
    nonTaxable.size
      ? `The accounts named non-taxable, as in the profit and loss.${noEnter}`
      : `No account is named non-taxable, so this is 0 from the books. A gain on disposing of fixed assets, exempt dividends and other income that isn't taxable count here only when their accounts are named.${noEnter}`,
    { accounts: three.accounts }
  );

  // Item 4 (CIT-3): depreciation (the group, other accounts of its type and
  // each fixed asset's expense account), Donations and Loss on Disposal of
  // FA, always; and the accounts named non-deductible. Each account once.
  const item4Leaves = new Map<string, string>();
  if (!chart.has(DEPRECIATION_GROUP)) reader.missing(4, DEPRECIATION_GROUP);
  for (const l of leavesOf(chart, DEPRECIATION_GROUP))
    item4Leaves.set(l.name, 'Under Depreciation (a default)');
  for (const l of chart.leaves)
    if (
      l.rootType === 'Expense' &&
      l.accountType === DEPRECIATION_TYPE &&
      !item4Leaves.has(l.name)
    )
      item4Leaves.set(
        l.name,
        'An expense account of the Depreciation type (a default)'
      );
  const assets = (await fyo.db.getAllRaw(ModelNameEnum.FixedAsset, {
    fields: ['name', 'depreciationExpenseAccount'],
  })) as { name: string; depreciationExpenseAccount: string | null }[];
  for (const a of assets) {
    for (const l of leavesOf(chart, a.depreciationExpenseAccount ?? '')) {
      if (l.rootType === 'Expense' && !item4Leaves.has(l.name))
        item4Leaves.set(
          l.name,
          `The depreciation expense account of fixed asset ${a.name} (a default)`
        );
    }
  }
  for (const name of [DONATIONS, LOSS_ON_DISPOSAL]) {
    if (!chart.has(name)) reader.missing(4, name);
    for (const l of leavesOf(chart, name))
      if (!item4Leaves.has(l.name))
        item4Leaves.set(l.name, `${name} (a default)`);
  }
  for (const [leaf, name] of lists.nonDeductibleAccounts.leaves)
    item4Leaves.set(
      leaf,
      leaf === name
        ? 'Named non-deductible'
        : `Named non-deductible (under "${name}")`
    );
  const four = accountRows(item4Leaves);
  out(
    '4',
    'books',
    figureOf(four.total),
    `The expenses added back, as in the profit and loss: depreciation, Donations and Loss on Disposal of FA always${
      lists.nonDeductibleAccounts.leaves.size
        ? ', and the accounts named non-deductible'
        : ''
    }. Each account counts once.${noEnter}`,
    { accounts: four.accounts, default: 'CIT-3' }
  );

  // Stated items, or not filled. Books not in SGD: items 6 to 20 are left
  // to the accountant.
  const notFilledHow = sgd
    ? `Not filled: Pacioli doesn't know this amount, so it gives none. myTax shows 0 in every Part B field until an amount is entered, so that 0 isn't an answer.`
    : `Left to the accountant: the books are in ${
        currency || 'another currency'
      }, not Singapore dollars, and the return's amounts are in Singapore dollars.`;
  const statedRow = (key: SgFormCsStatedItem) => {
    const given = stated.get(key);
    if (!given) return out(key, 'notFilled', null, notFilledHow);
    out(
      key,
      'stated',
      figureOf(given.amount),
      `Stated in the request${
        given.from ? `, from ${given.from}` : ''
      }: Pacioli didn't read it from the books.`,
      given.from ? { statedFrom: given.from } : {}
    );
  };

  /** A computed row: null with `missing` when an input has no figure. */
  const computed = (
    key: string,
    inputs: string[],
    formula: string,
    how: string,
    work: (f: (k: string) => Units) => Units,
    setOff?: (f: (k: string) => Units) => { set: Units; against: Units }
  ) => {
    if (!sgd && key !== '5') return out(key, 'notFilled', null, notFilledHow);
    const missing = inputs.filter((k) => !figures.get(k));
    const more = { formula, inputs };
    if (missing.length)
      return out(
        key,
        'computed',
        null,
        `No figure: it needs ${
          missing.length > 1 ? 'items' : 'item'
        } ${listWords(missing)}, which ${
          missing.length > 1 ? "don't" : "doesn't"
        } have one yet. Pacioli gives no total until every item it uses has a figure.`,
        { ...more, missing }
      );
    const exactOfKey = (k: string) => figures.get(k)!.exact;
    const enterOfKey = (k: string) => figures.get(k)!.enter;
    if (setOff) {
      const e = setOff(exactOfKey);
      const w = setOff(enterOfKey);
      const over = (x: { set: Units; against: Units }) =>
        x.set > ZERO && x.set > max0(x.against);
      if (over(e) || over(w)) {
        used.add('CIT-20');
        const [setItems, againstWords] =
          key === '17'
            ? [
                'items 11 to 13',
                'the income before them (items 9, 10 and 14c to 16)',
              ]
            : ['items 18 and 19', 'item 17'];
        warnings.push({
          code: 'SET_OFF_MORE_THAN_INCOME',
          message: `Item ${key} has no figure: ${setItems}, ${exactOf(
            e.set
          )}, are more than ${againstWords}, ${exactOf(
            e.against
          )}. IRAS's page on unutilised items says: "${
            key === '17'
              ? SG_CIT_QUOTES.unutilisedCa
              : SG_CIT_QUOTES.unutilisedDonations
          }" The part not used is carried forward, in an order IRAS sets; Pacioli doesn't work out how much, so the accountant enters item ${key}${
            key === '17' ? ' and item 20' : ''
          }.`,
          item: Number(key),
          setOff: exactOf(e.set),
          against: exactOf(e.against),
          question: 'CIT-20',
          source: SG_CIT_SOURCES.setOff,
        });
        return out(
          key,
          'computed',
          null,
          `No figure: the amounts set off, ${exactOf(
            e.set
          )}, are more than the income they are set against, ${exactOf(
            e.against
          )}. IRAS carries the part not used forward; Pacioli doesn't work out how much, so the accountant fills this item.`,
          { ...more, default: 'CIT-20' }
        );
      }
    }
    const exact = cents(work(exactOfKey));
    const enter = work(enterOfKey);
    const differs = sgd && whole(exact) !== enter;
    return out(
      key,
      'computed',
      { exact, enter },
      `${how}${
        sgd
          ? ` The figure to enter is worked out from the whole dollars of the items it uses, as myTax works it out${
              differs
                ? `; rounded on its own, the exact amount would be ${formatUnits(
                    whole(exact),
                    0
                  )}`
                : ''
            }.`
          : noEnter
      }`,
      { ...more, ...(sgd ? { default: 'CIT-21' } : {}) }
    );
  };

  // The rows, in IRAS's order.
  computed(
    '5',
    ['1', '2', '3', '4'],
    'item 1 − item 2 − item 3 + item 4',
    'Item 1 less items 2 and 3, plus item 4.',
    (f) => f('1') - f('2') - f('3') + f('4')
  );
  statedRow('6');
  statedRow('7');
  statedRow('8');
  computed(
    '9',
    ['5', '6', '7', '8'],
    'item 5 − item 6 − item 7 − item 8',
    'Item 5 less items 6, 7 and 8.',
    (f) => f('5') - f('6') - f('7') - f('8')
  );
  statedRow('10');
  statedRow('11');
  statedRow('12');
  statedRow('13');
  statedRow('14a');
  statedRow('14b');
  computed(
    '14c',
    ['14a', '14b'],
    'item 14a − item 14b, or 0 when below 0',
    'Item 14a less item 14b, and 0 when the expenses are more than the rent, as IRAS shows it.',
    (f) => max0(f('14a') - f('14b'))
  );

  // Item 15 (CIT-18): the interest under Interest Income, gross, at least 0.
  const fifteen = accountRows(
    new Map(interest.map((l) => [l.name, 'Under Interest Income (a default)']))
  );
  if (sgd) {
    const f = figureOf(fifteen.total);
    out(
      '15',
      'books',
      { exact: max0(f.exact), enter: max0(f.enter) },
      `The interest under Interest Income, as in the profit and loss, gross: no expenses are set against it${
        nonTaxable.size &&
        interest.length < leavesOf(chart, INTEREST_GROUP).length
          ? ', and none named non-taxable'
          : ''
      }.${
        f.exact < ZERO
          ? ` It is below 0 (${exactOf(f.exact)}), so it is 0, as IRAS asks.`
          : ''
      }`,
      { accounts: fifteen.accounts, default: 'CIT-18' }
    );
  } else out('15', 'notFilled', null, notFilledHow);
  statedRow('16');
  computed(
    '17',
    ['9', '10', '11', '12', '13', '14c', '15', '16'],
    'item 9 + item 10 − item 11 − item 12 − item 13 + item 14c + item 15 + item 16',
    'Items 9 and 10, less items 11 to 13, plus items 14c to 16.',
    (f) =>
      f('9') +
      f('10') -
      f('11') -
      f('12') -
      f('13') +
      f('14c') +
      f('15') +
      f('16'),
    (f) => ({
      set: f('11') + f('12') + f('13'),
      against: f('9') + f('10') + f('14c') + f('15') + f('16'),
    })
  );
  statedRow('18');
  statedRow('19a');
  statedRow('19b');
  computed(
    '20',
    ['17', '18', '19a', '19b'],
    'item 17 − item 18 − item 19a − item 19b',
    'Item 17 less items 18 and 19 (19a and 19b together).',
    (f) => f('17') - f('18') - f('19a') - f('19b'),
    (f) => ({ set: f('18') + f('19a') + f('19b'), against: f('17') })
  );

  // Flags: what the defaults leave as booked, and what comes back.
  const named = new Set([
    ...lists.nonDeductibleAccounts.leaves.keys(),
    ...nonTaxable.keys(),
    ...separate.keys(),
  ]);
  const unnamed = (names: string[]) =>
    names
      .flatMap((n) => leavesOf(chart, n))
      .filter((l) => !named.has(l.name) && cents(amountOf(l.name)) !== ZERO)
      .map((l) => ({ account: l.name, amount: exactOf(amountOf(l.name)) }));
  const inWordsOf = (accounts: { account: string; amount: string }[]) =>
    accounts.map((a) => `${a.account} ${a.amount}`).join(', ');

  const comesBack = two.accounts.filter(
    (a) => !interest.some((l) => l.name === a.account) && a.amount !== '0.00'
  );
  if (comesBack.length) {
    warnings.push({
      code: 'SEPARATE_SOURCE_COMES_BACK',
      message: `Item 2 takes out income other than the interest under Interest Income: ${inWordsOf(
        comesBack
      )}. IRAS's notes say: "Details of such income must also be entered in Items 14a, 15 and 16, where applicable." Rent goes in item 14a, with its expenses in item 14b, and other income outside the trade in item 16; item 15 here holds only the interest under Interest Income. Check the stated items include it.`,
      accounts: comesBack.map(({ account, amount }) => ({ account, amount })),
      source: SG_CIT_SOURCES.separateSourceComesBack,
    });
  }
  const grants = unnamed(GRANTS);
  if (grants.length) {
    used.add('CIT-4');
    warnings.push({
      code: 'GRANTS_NOT_ADJUSTED',
      message: `Government grants stay in the profit as booked: ${inWordsOf(
        grants
      )}. Whether a grant is taxable is the accountant's call; if it isn't, name its account as non-taxable (item 3), or as separate-source if it is taxed apart from the trade.`,
      accounts: grants,
    });
  }
  const exchangeNames = [...EXCHANGE];
  for (const f of [
    'exchangeGainAccount',
    'exchangeLossAccount',
    'exchangeRevaluationAccount',
  ]) {
    const name = (await fyo.getValue('AccountingSettings', f)) as
      | string
      | null
      | undefined;
    if (name && !exchangeNames.includes(name)) exchangeNames.push(name);
  }
  const exchange = unnamed(exchangeNames);
  if (exchange.length) {
    used.add('CIT-5');
    warnings.push({
      code: 'EXCHANGE_DIFFERENCES_NOT_ADJUSTED',
      message: `Currency exchange differences stay in the profit as booked: ${inWordsOf(
        exchange
      )}. An unrealised or capital part may not be taxable or deductible; the accountant decides, and can name the account in a list.`,
      accounts: exchange,
    });
  }
  const otherIncome = unnamed(OTHER_INCOME);
  if (otherIncome.length) {
    used.add('CIT-19');
    warnings.push({
      code: 'OTHER_INCOME_TREATED_AS_TRADE',
      message: `Other income stays in the trade profit: ${inWordsOf(
        otherIncome
      )}. If any of it is outside the company's trade, such as rent, name its account as separate-source (item 2); if it isn't taxable, name it as non-taxable (item 3).`,
      accounts: otherIncome,
    });
  }

  // Item 28 above 1% of item 27 (CIT-6, CIT-7): a hint; no figure moves.
  const sumOf = (names: string[]) =>
    names
      .flatMap((n) => leavesOf(chart, n))
      .reduce((t, l) => t + amountOf(l.name), ZERO);
  const medical = medicalWarningOf(
    sumOf(MEDICAL_ACCOUNTS),
    sumOf(REMUNERATION_ACCOUNTS),
    " Any part that isn't deductible belongs in item 4, which doesn't include it here."
  );
  if (medical) {
    used.add('CIT-6');
    used.add('CIT-7');
    warnings.push(medical);
  }

  // Revenue above $5 million (CIT-1): Form C-S isn't the form, by revenue.
  // Books not in SGD aren't compared (issue 120): the limit is in Singapore
  // dollars, and BOOKS_NOT_SGD says so.
  const revenue = cents(sumOf([REVENUE_GROUP]));
  if (
    sgd &&
    chart.has(REVENUE_GROUP) &&
    revenue > parseUnits(SG_FORM_CS_THRESHOLD)!
  ) {
    used.add('CIT-1');
    warnings.push({
      code: 'REVENUE_ABOVE_FORM_CS',
      message: `Revenue (the accounts under Direct Income) is ${exactOf(
        revenue
      )}, above $5 million. Form C-S is for revenue of $5 million or below, so the company files Form C, unless IRAS's one-year concession applies: Pacioli's Form C-S headline figures say more. These items are Form C-S's.`,
      revenue: exactOf(revenue),
      source: SG_CIT_SOURCES.eligibility,
    });
  }

  // The lists the owner didn't give: what the defaults can't see.
  const notGiven = LISTS.filter((l) => args[l] === undefined);
  if (notGiven.length) {
    const unseen: Record<ListKey, string> = {
      nonDeductibleAccounts:
        'fines and penalties, private expenses, S-plate car expenses, and expenses that earn rent or interest (item 4)',
      nonTaxableAccounts:
        'gains on disposing of fixed assets and other income that isn’t taxable (item 3)',
      separateSourceAccounts:
        'rent and other income outside the company’s trade (item 2)',
    };
    warnings.push({
      code: 'NO_OWNER_CHOICES',
      message: `${
        notGiven.length === LISTS.length
          ? 'None of the three account lists was given'
          : `The list of ${notGiven
              .map((l) => LIST_WORDS[l].replace(/^the /, ''))
              .join(' or ')} wasn't given`
      }, so items 2 to 4 use the defaults only. The defaults can't see: ${notGiven
        .map((l) => unseen[l])
        .join(
          '; '
        )}. Ask the owner which accounts hold them, and name them in the lists.`,
      lists: notGiven,
    });
  }

  // The year, the books' currency, and what isn't filled.
  warnings.push(...yearWarningsOf(year));
  if (!sgd) {
    used.add('CIT-15');
    warnings.push({
      code: 'BOOKS_NOT_SGD',
      message: `The books are kept in ${
        currency || 'another currency'
      }, not Singapore dollars. Items 1 to 5 are in the books' currency, taken to be the company's functional currency, the one IRAS has the tax computation prepared in. No figure to enter is given, because IRAS says "${
        SG_CIT_QUOTES.declaredInSgd
      }": items 6 to 20 are left to the accountant, who works them out in Singapore dollars. Revenue isn't checked against Form C-S's limit of S$5 million either, as that limit is in Singapore dollars: convert the year's revenue to Singapore dollars to check it.`,
      currency,
      source: SG_CIT_SOURCES.booksNotSgd,
    });
  } else {
    used.add('CIT-14');
  }

  const keyOf = (r: SgPartBRow) => `${r.item}${r.sub ?? ''}`;
  const complete = ['9', '17', '20'].every((k) => !!figures.get(k));
  const stillNeeded = rows
    .filter((r) => r.from === 'notFilled' && keyOf(r) in SG_FORM_CS_WHERE)
    .map((r) => ({
      item: r.item,
      ...(r.sub ? { sub: r.sub } : {}),
      label: r.label,
      where: SG_FORM_CS_WHERE[keyOf(r) as SgFormCsStatedItem | '15'],
    }));
  if (!complete) {
    const blank = rows.filter((r) => r.exact === null).map(keyOf);
    warnings.push({
      code: 'ITEMS_NOT_FILLED',
      message: `Items ${listWords(
        blank
      )} have no figure in this answer, so it isn't complete: Pacioli gives no total that leaves an item out. The answer says where each missing amount comes from.`,
      items: blank,
      source: SG_CIT_SOURCES.notFilled,
    });
  }

  const choices = {
    ...(Object.fromEntries(
      LISTS.map((l) => [
        l,
        lists[l].value === null
          ? { value: null, from: 'none' }
          : { value: lists[l].value, from: 'argument' },
      ])
    ) as Record<ListKey, SgCitChoiceReport>),
    note: SG_CIT_CHOICES_NOTE,
  };

  const defaults = Object.keys(SG_CIT_DEFAULTS)
    .filter((k) => used.has(k))
    .map((k) => ({ question: k, assumed: SG_CIT_DEFAULTS[k] }));

  return {
    preview: GST_F5_PREVIEW_NOTE,
    form: 'Form C-S Part B: tax adjustments',
    source: SG_CIT_ADJUSTMENTS_SOURCE,
    currency,
    ...yearOut(year),
    items: rows,
    complete,
    stillNeeded,
    choices,
    notInThisAnswer: SG_FORM_CS_NOT_IN_ADJUSTMENTS,
    defaults,
    warnings,
  };
}

export const getSgFormCsTaxAdjustmentsTool: ReadTool = {
  name: 'get_sg_form_cs_tax_adjustments',
  kind: 'read',
  description:
    'Singapore, preview: Part B of Form C-S, the tax adjustments (items 1 to 20), for one financial year, read-only from the books. It prepares figures only: it never files, submits, sends or saves anything, and gives no tax (no exempt amount, rate, rebate or tax payable; item 20 is the last item). `fiscalYearEnd` ("YYYY-MM-DD"): the last day of one of the company’s financial years, as set in Settings; left out, the latest that has ended before the company’s today. The owner’s account lists, each optional, apply to this answer only and are never saved ([] means none; a group takes the accounts under it; each account counts once; an account may be in one list only): `nonDeductibleAccounts` (expense accounts added back in item 4, such as fines, private expenses, S-plate car costs and expenses that earn rent or interest; not Tax Expenses, which item 1 adds back), `nonTaxableAccounts` (income taken out in item 3, such as a gain on disposing of fixed assets; not under Direct Income), `separateSourceAccounts` (income outside the trade taken out in item 2, such as rent; not under Direct Income). `stated` [{item, amount, from?}]: amounts the books can’t show, for items 6, 7, 8, 10, 11, 12, 13, 14a, 14b, 16, 18, 19a and 19b, each once, 0 or more, to the cent ("0" is an answer); `from` is echoed back; refused when the books aren’t in SGD. Defaults, always on: items 2 and 15 take the interest under Interest Income (item 15 gross, never below 0; an account named non-taxable moves to item 3); item 4 adds back depreciation (the Depreciation group, other expense accounts of its type, each fixed asset’s depreciation expense account), Donations and Loss on Disposal of FA. Answer: `preview`; `form`; `source`; `currency`; `financialYear`; `ya`; `items`, items 1 to 20 in IRAS’s order (14a, 14b, 14c, 19a and 19b as rows), each {item, sub?, label, from (books, stated, computed or notFilled), exact (to the cent), toEnter (whole dollars, half away from zero), how, accounts? [{account, amount, why}], formula?, inputs?, missing?, statedFrom?, source, default?}: exact and toEnter are null for an item not filled, never 0, and for a computed item (5, 9, 14c, 17, 20) missing an input, which names it in missing (no partial total); a computed toEnter is worked out from its inputs’ toEnter, as myTax does; `complete` (items 9, 17 and 20 all have a figure); `stillNeeded` [{item, sub?, label, where}]: each item still to be given and where it comes from (IRAS’s pre-fill and View Donations for 11, 13, 18 and 19a; the capital allowance schedule for 10 and 12; the accountant for the rest); `choices` {nonDeductibleAccounts, nonTaxableAccounts, separateSourceAccounts, each {value, from: argument or none}, note}; `notInThisAnswer`; `defaults` [{question, assumed}], each labelled CIT-n; `warnings` [{code, message, ...}]: YEAR_NOT_ENDED, YA_NOTES_NOT_PUBLISHED, SHORT_YEAR, DUE_DATE_PASSED, ACCOUNT_NOT_IN_CHART (a default account renamed or removed: it counts 0, named), TAX_EXPENSES_ADDED_BACK, BOOKS_NOT_SGD (items 1 to 5 in the books’ currency, no toEnter, items 6 to 20 left to the accountant), ITEMS_NOT_FILLED, NO_OWNER_CHOICES (a list not given: what the defaults can’t see), GRANTS_NOT_ADJUSTED, EXCHANGE_DIFFERENCES_NOT_ADJUSTED, OTHER_INCOME_TREATED_AS_TRADE, SEPARATE_SOURCE_COMES_BACK (income other than interest in item 2 comes back in items 14a or 16), SET_OFF_MORE_THAN_INCOME (items 11 to 13 above the income before them, or items 18 and 19 above item 17: item 17 or 20 is null), REVENUE_ABOVE_FORM_CS, MEDICAL_ABOVE_ONE_PERCENT. Refused as get_sg_form_cs_headline is (BUSINESS_RULE_VIOLATION, details.reason, details.preview): SG_FORM_CS_NOT_SINGAPORE, SG_FORM_CS_NOT_A_YEAR_END, SG_FORM_CS_NO_ENDED_YEAR, SG_FORM_CS_YEAR_OVER_12_MONTHS, SG_FORM_CS_YA_NOT_READ, SG_FORM_CS_NO_POSTED_ENTRIES; a list or stated item that doesn’t pass is VALIDATION_ERROR or NOT_FOUND with details.field.',
  input: sgFormCsTaxAdjustmentsInput,
  run: (ctx, args: SgFormCsTaxAdjustmentsArgs) =>
    sgFormCsTaxAdjustmentsOf(ctx, args),
};
