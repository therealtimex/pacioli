/**
 * Pacioli (#101 part 2, preview; tools r153, plan-101-scorp.md §4–§5, on
 * core-dev-2's shared engine, agent-tools/forms/usLines.ts):
 * `get_form_1120s_summary`, a US S corporation's tax year on Form 1120-S:
 * page 1 (ordinary business income, line 22), Schedule K, Schedule L,
 * Schedule M-2 column (a) (the AAA, rolled forward) and each shareholder's
 * Schedule K-1 by share-days, with three checks for the preparer; and
 * `set_account_form_1120s_line`, the company's own line for an account.
 *
 * - Only a US company that is an S corporation on every day of the tax
 *   year, and only a tax year in the dated table (regional/forms/
 *   usForm1120S.ts). The tax year is the fiscal year that begins in it.
 * - Page 1 holds trade or business items only. Interest, dividends,
 *   royalties, rents, capital gains and charitable contributions are
 *   stated separately on Schedule K; fines, penalties, entertainment and
 *   the meals not deductible are nondeductible expenses (K 16c).
 * - K-1 box 1 is line 22 by share-days (models/sCorp/shareholding.ts:
 *   exact, the boxes add up to the line); box 16 code D is each
 *   shareholder's own distributions, from the ledger rows' party.
 * - The AAA: line 1 is the previous year's line 8, as stated by the owner
 *   (sCorpOpeningAAA), else Pacioli's own figure for that year, else zero in
 *   the first year as an S corporation; never guessed.
 * - The checks (no wages, out of proportion, beyond the AAA) are listed,
 *   never refused.
 *
 * A preview: every answer and the CSV say to check it with a US preparer.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  companyCountryCode,
  organizationTypeHistory,
  organizationTypeOn,
  storedOrganizationType,
} from 'models/organizationType';
import { usW2Totals } from 'models/payroll/us/w2';
import {
  allocateByShareDays,
  ShareAllocationError,
  shareDaysOver,
  shareholdingHistory,
} from 'models/sCorp/shareholding';
import { ModelNameEnum } from 'models/types';
import {
  CorpKey,
  L_CONTRA_KEYS,
  L_UNPLACED,
  LKey,
  PlacedBy,
  rootOfCorpKey,
  sideOfLKey,
  smallCorporationTest,
} from 'regional/forms/usCorpLines';
import { FORM_1120_YEARS, lKeyOfLine } from 'regional/forms/usForm1120';
import {
  form1120SYear,
  Form1120SYear,
  FORM_1120S_LINE_VALUES,
  FORM_1120S_PREVIEW_NOTE,
  FORM_1120S_YEARS,
  fromCents,
  K_PREFIX,
  keyOf1120SLine,
  limitOf1120S,
  MEALS,
  OUTSIDE,
  OUTSIDE_WHY_1120S,
  toCents,
} from 'regional/forms/usForm1120S';
import { deductibleMeals } from 'regional/forms/usScheduleC';
import { configAuditName, recordConfigAudit } from '../auditLog';
import { AgentToolError, fieldError } from '../errors';
import {
  FiscalYear,
  fiscalYearOf,
  statedFiscalYear,
  yearOfStated,
} from '../forms/fiscalYear';
import {
  BookTaxItem,
  bookDepreciationOf,
  bookTaxItems,
  PlacedPLRow,
  placedPLRows,
} from '../forms/usBookTax';
import { TAX_DEPRECIATION_PATTERN } from './usForm1120';
import { formatOwnerAmount } from 'regional/forms/us990';
import {
  CorpChart,
  corpChart,
  equityMovements,
  DISTRIBUTIONS_PAYABLE_WORDS,
  distributionReturns,
  returnEvents,
  paidFromOpening,
  placeAccount,
  placeLAccount,
  scheduleLBalances,
  tradeRoles,
} from '../forms/usLines';
import { shareholderPayrollCodes, statedOpeningAAA } from '../sCorpFigures';
import { typeWords } from '../shareholding';
import { bookStartOpeningRowsOn } from 'reports/statements/ledger';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { findChartAccount } from './chart';
import { percentOf } from './shareholderDistribution';
import { setupYearStart } from './shareholders';
import { csvLine } from './vnReports';
import {
  savedTaxDepreciation,
  taxDepreciationFor,
} from '../taxDepreciationFigures';

const ACCOUNT = ModelNameEnum.Account;
const PAGE1_FIELD = 'form1120sLine';
const L_FIELD = 'scheduleLLine';
const S_CORP = 's-corp';

/* ------------------------------------------------------------------ */
/* The gate and the year                                               */
/* ------------------------------------------------------------------ */

const dayBefore = (d: string) => {
  const x = new Date(`${d}T00:00:00.000Z`);
  x.setUTCDate(x.getUTCDate() - 1);
  return x.toISOString().slice(0, 10);
};

/** The days the type is read on: the span's first and each change inside it. */
async function typeDays(fyo: Fyo, fromDate: string, toDate: string) {
  return [
    fromDate,
    ...(await organizationTypeHistory(fyo))
      .map((h) => h.effectiveFrom)
      .filter((d) => d > fromDate && d <= toDate),
  ];
}

/** Whether the company is an S corporation on every day of the span. */
async function sCorpThroughout(fyo: Fyo, fromDate: string, toDate: string) {
  for (const d of await typeDays(fyo, fromDate, toDate))
    if ((await organizationTypeOn(fyo, d)) !== S_CORP) return false;
  return true;
}

async function assertSCorpThroughout(
  fyo: Fyo,
  fromDate: string,
  toDate: string
) {
  const country = await companyCountryCode(fyo);
  if (country !== 'us')
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      'The Form 1120-S summary is for a US S corporation; this company is not a US company.',
      { reason: 'FORM_1120S_NOT_AN_S_CORPORATION', countryCode: country }
    );
  for (const d of await typeDays(fyo, fromDate, toDate)) {
    const type = await organizationTypeOn(fyo, d);
    if (type === S_CORP) continue;
    // Product/UX r153 S3-1: an election starts a tax year (IRC §1362(b));
    // only an S status that ends inside a year splits it (§1362(e)).
    const ended =
      d > fromDate && (await organizationTypeOn(fyo, fromDate)) === S_CORP;
    const sFrom = (await organizationTypeHistory(fyo))
      .filter((h) => h.toType === S_CORP && h.effectiveFrom > d)
      .map((h) => h.effectiveFrom)
      .sort()[0];
    const next = ended
      ? ` Its S status ended on ${d}: the year S status ends is two short tax years (IRC §1362(e)), the preparer's.`
      : sFrom
      ? ` It is an S corporation from ${sFrom}: the summary is for the tax years from then.`
      : '';
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `The Form 1120-S summary is for a tax year the company is an S corporation throughout (${fromDate} to ${toDate}); on ${d} this company was ${typeWords(
        type
      )}.${next} A C corporation files Form 1120 (get_form_1120_summary).`,
      {
        reason: 'FORM_1120S_NOT_AN_S_CORPORATION',
        organizationType: type,
        day: d,
        countryCode: country,
        ...(sFrom ? { sCorporationFrom: sFrom } : {}),
      }
    );
  }
}

function tableOf(value: string): Form1120SYear {
  const y = form1120SYear(Number(value));
  if (y) return y;
  const years = FORM_1120S_YEARS.map((x) => x.year);
  const latest = Math.max(...years);
  throw fieldError(
    'taxYear',
    Number(value) > latest
      ? `The IRS hasn't posted the final ${value} Form 1120-S yet; Pacioli adds it when it does.`
      : `Pacioli has Form 1120-S for ${years.join(
          ', '
        )} only (the form's lines and rules come from that year's IRS form and instructions); ${value} isn't in its table, so there is no summary for it.`,
    'VALIDATION_ERROR',
    { years: years.map(String) }
  );
}

/**
 * tools r176 (verifier-2 r175 S4-2): the return a day is in, from core2
 * r165's year model (it was the fiscal start's month-day, twice): its tax
 * year, the year its fiscal year begins in; a year that isn't 12 months is
 * named by both its dates (Product/UX's rule). Setup refuses such a year
 * for a US company today, so every US answer is the tax year.
 */
export function returnYearOf(stated: FiscalYear | null, day: string): string {
  const fy = yearOfStated(stated, day);
  return fy.otherLength ? `${fy.start} – ${fy.end}` : fy.start.slice(0, 4);
}

/** The fiscal year that begins in `year` (as Form 1120-S's Period Covered reads). */
async function taxYearSpan(fyo: Fyo, year: number) {
  const fy = await fiscalYearOf(fyo, `${year}-12-31`);
  if (fy.start.slice(0, 4) !== String(year))
    throw fieldError(
      'taxYear',
      `No fiscal year of this company begins in ${year}: the one holding ${year}-12-31 runs ${fy.start} to ${fy.end}. A Form 1120-S for ${year} covers the calendar year or a fiscal year that begins in ${year}.`
    );
  return fy;
}

/* ------------------------------------------------------------------ */
/* One year's figures (the summary's, and the AAA roll-forward's)      */
/* ------------------------------------------------------------------ */

type By = PlacedBy;

export interface Form1120SAccount {
  account: string;
  accountNumber: string | null;
  amount: string;
  by: By;
  from?: string;
}

const page1KeyOf =
  (y: Form1120SYear) =>
  (value: string): CorpKey | 'outside' | undefined =>
    value === OUTSIDE ? 'outside' : keyOf1120SLine(y, value);

interface YearFigures {
  /** Page 1 and Schedule K sums by line, in cents (K lines as "K4"). */
  sums: Map<string, bigint>;
  accountsOf: Map<string, Form1120SAccount[]>;
  outside: {
    account: string;
    accountNumber: string | null;
    rootType: string;
    amount: string;
    by: By;
    why: string;
  }[];
  unmapped: {
    account: string;
    accountNumber: string | null;
    rootType: string;
    amount: string;
  }[];
  netIncome: bigint;
  /** The year's P&L rows as placed: core2's book-to-tax items read them. */
  rows: PlacedPLRow[];
  /** tools r157 (core2 r140): the books' depreciation (line 14's accounts). */
  bookDep: bigint;
  /** tools r157: the tax depreciation given (line 14), in cents; undefined: none. */
  taxDep: bigint | undefined;
  /** #143 (task set4): "given" (the argument) or "saved" (the owner's), for the words. */
  taxSaid: 'given' | 'saved';
  mealsTotal: bigint;
  mealsDeductible: bigint;
  mealsPercent: number;
  page1: Record<string, bigint>;
  k: Record<string, bigint>;
  distributions: Distribution[];
  stockMoves: Distribution[];
  /**
   * tools r154 (core2 r139's settledBy): the part of a distribution
   * declared to a payable still unpaid at the year's end. Not this year's
   * 16d: an S corporation's distribution counts when made (I-1120S line
   * 16d; IRC §1368(a)).
   */
  declaredUnpaid: Distribution[];
  /**
   * tools r168 (core2 r158's distributionReturns; Product/UX's r157 answer,
   * words-r168): payments beyond what was declared, counted in an earlier
   * year's 16d, and paid back in this one: M-2 column (a) line 3.
   */
  returns: DistributionReturns;
  /**
   * tools r175 (milestone-verify v0.4.14 fork B S3; words-r175): the parts
   * of the year's declarations settled by payments already counted in an
   * earlier year (core2 r153's 'earlier' moves): in neither 16d nor a K-1.
   */
  countedEarlier: CountedEarlier[];
}

/** tools r175: a declaration's part settled by earlier payments. */
interface CountedEarlier {
  date: string;
  account: string;
  party: string | null;
  referenceName: string;
  amount: bigint;
  /** Made while the company was a C corporation (before the S election). */
  cYear: boolean;
  paid: { date: string; referenceName: string; kind: 'cash' | 'property' }[];
}

type DistributionReturns = Awaited<ReturnType<typeof distributionReturns>> & {
  /** tools r171: the year's equity movements, for returnEvents. */
  moves: Parameters<typeof returnEvents>[0];
  /**
   * tools r171b (Product/UX answer-r171): the parts of the year's returns
   * taken from payments made while the company was a C corporation (that
   * year's Form 1120 dividend): never in the AAA, listed for the preparer.
   */
  cYear: DistributionReturnsBase['returned'];
};

type DistributionReturnsBase = Awaited<ReturnType<typeof distributionReturns>>;

export interface Distribution {
  date: string;
  account: string;
  /** Positive: paid out; negative: paid back. Cents. */
  amount: bigint;
  kind: 'cash' | 'property' | 'stock';
  party: string | null;
  /**
   * tools r159 (Product/UX words-r159 S3): why no shareholder is named:
   * the entry names several, or none.
   */
  unnamed?: 'many' | 'none';
  /**
   * tools r161b (core2 r147): paid beyond what was declared to the party
   * on the payable `payable`, by the payment's day: what 16d counts so.
   */
  paidBeyond?: { payable: string };
  referenceType: string;
  referenceName: string;
  /**
   * tools r154b (core2 r139d's paidFromOpening, Product/UX r154 S2-2): paid
   * this year on a distributions payable owed at the year's start, so made
   * this year. `account` is the payable.
   */
  declaredBefore?: true;
}

/** Equity accounts on Schedule L's retained earnings: where distributions are booked. */
function distributionAccounts(chart: CorpChart) {
  return [...chart.values()]
    .filter((r) => {
      if (r.isGroup || r.rootType !== 'Equity') return false;
      const k = placeLAccount(chart, r.name, L_FIELD, lKeyOfLine)?.key;
      return k === 'retained' || k === 'retainedAppropriated';
    })
    .map((r) => r.name);
}

/**
 * The shareholder of a distribution whose equity line names none: the one
 * party the entry's other lines name (e.g. a distribution declared to a
 * payable that names the shareholder). Until core r109 a journal line on
 * an equity account takes no party (journalParty.ts); the lead's decision
 * (r153) lets Shareholder Distributions name one, read first. Two or more
 * parties: 'many' (listed with why, never guessed); none: absent.
 * tools r159 (core2 r141): only the entry's credit rows count: the
 * declaration's (or the shareholder's own payment's) side. A payment to
 * another shareholder in the same entry is a debit to the payable, so
 * "B declares 1,000 and pays A 700" names B, not nobody.
 */
async function entryParties(
  fyo: Fyo,
  refs: string[],
  shareholders: ReadonlySet<string>,
  isEquity: (account: string) => boolean
): Promise<Map<string, string | 'many'>> {
  const out = new Map<string, string | 'many'>();
  if (!refs.length) return out;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceType', 'referenceName', 'party', 'credit', 'account'],
    filters: { reverted: false, referenceName: ['in', [...new Set(refs)]] },
  })) as Record<string, unknown>[];
  const seen = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!r.party || !(Number(r.credit ?? 0) > 0)) continue;
    // Product/UX r159 S2-1: an equity credit (a shareholder paying a
    // distribution back) is its own movement, named on its own line: it
    // never makes the declaration's shareholder ambiguous.
    if (isEquity(String(r.account))) continue;
    // Product/UX words-r159 case 1: with shareholders recorded, only they
    // count: a supplier on the same entry is neither named nor ambiguous.
    if (shareholders.size && !shareholders.has(String(r.party))) continue;
    const k = `${String(r.referenceType)}\u0000${String(r.referenceName)}`;
    seen.set(k, (seen.get(k) ?? new Set()).add(String(r.party)));
  }
  for (const [k, ps] of seen) out.set(k, ps.size === 1 ? [...ps][0] : 'many');
  return out;
}

/**
 * "Riley Chen 1200.00 declared 2025-12-18; 500.00 declared 2025-12-20
 * (JE-0007): the entry names more than one shareholder, so the preparer
 * assigns it": what is still owed, per shareholder and declaration day
 * (Product/UX r154 S4); one with no shareholder, by its entry and why
 * (tools r159, Product/UX words-r159 S3).
 */
function owedWords(rows: readonly Distribution[]): string {
  const by = new Map<string, bigint>();
  // An unnamed one is kept apart by its entry, to say which and why.
  for (const d of rows) {
    const id = d.party
      ? `${d.party}\u0000${d.date}\u0000\u0000`
      : `\u0000${d.date}\u0000${d.referenceName}\u0000${d.unnamed ?? 'none'}`;
    by.set(id, (by.get(id) ?? 0n) + d.amount);
  }
  return [...by]
    .map(([id, cents]) => {
      const [party, date, ref, why] = id.split('\u0000');
      const head = `${party ? `${party} ` : ''}${formatOwnerAmount(
        cents
      )} declared ${date}`;
      // tools r159 (Product/UX words-r159 S3): where, and why unnamed.
      return party
        ? head
        : `${head} (${ref}): the entry names ${
            why === 'many' ? 'more than one shareholder' : 'no shareholder'
          }, so the preparer assigns it`;
    })
    .join('; ');
}

/**
 * verifier-2 r154d S4-1: what the books' Opening Entry (on the year's first
 * day, so the books' first year) owes each shareholder on a liability that
 * isn't trade payables and isn't named for distributions payable, which
 * core2's paidFromOpening doesn't read. Per account and party, in cents.
 */
async function openingOwedToShareholders(
  fyo: Fyo,
  chart: CorpChart,
  fromDate: string,
  shareholders: ReadonlySet<string>
): Promise<{ account: string; party: string; amount: bigint }[]> {
  const by = new Map<string, bigint>();
  for (const r of await bookStartOpeningRowsOn(fyo, fromDate)) {
    const a = chart.get(r.account);
    if (
      !a ||
      a.rootType !== 'Liability' ||
      a.accountType === 'Payable' ||
      DISTRIBUTIONS_PAYABLE_WORDS.test(a.name) ||
      !r.party ||
      !shareholders.has(r.party)
    )
      continue;
    const id = `${r.account}\u0000${r.party}`;
    by.set(
      id,
      (by.get(id) ?? 0n) +
        toCents(r.credit.round(2)) -
        toCents(r.debit.round(2))
    );
  }
  return [...by]
    .filter(([, c]) => c > 0n)
    .map(([id, amount]) => {
      const [account, party] = id.split('\u0000');
      return { account, party, amount };
    })
    .sort((x, y) =>
      `${x.account}\u0000${x.party}`.localeCompare(
        `${y.account}\u0000${y.party}`
      )
    );
}

/* ---- Schedule M-1 (tools r154, on core2 r139's book-to-tax items) ---- */

type M1ItemLine = '3' | '3a' | '3b' | '5' | '5a' | '6a';

/** An item's M-1 line, as Form 1120-S numbers the shared keys. */
function m1LineOf(b: BookTaxItem): M1ItemLine {
  if (b.side === 'income') return b.key === 'taxExemptInterest' ? '5a' : '5';
  // tools r157 (core2 r140): with the tax depreciation given, the books'
  // over it is 3a, the tax figure over the books' 6a.
  if (b.side === 'deduction') return '6a';
  if (b.key === 'bookDepreciation') return '3a';
  return b.key === 'mealsNotDeducted' || b.key === 'entertainment' ? '3b' : '3';
}

/**
 * Schedule M-1 from the year's book-to-tax items (one answer with Form
 * 1120's M-1): line 1 the net income per books; 3 the expenses in the books
 * not on Schedule K lines 1–12e and 16f (3b meals not deducted and
 * entertainment; fines, federal income tax, the books' asset-sale loss and
 * accounts set outside itemized); 5 income in the books not on K lines
 * 1–10 (5a tax-exempt interest; the books' asset-sale gain and income set
 * outside itemized); 2, 3a, 6, 6a the preparer's (null, counted as 0);
 * line 8 tied to Schedule K line 18.
 */
function m1Of(
  table: Form1120SYear,
  f: YearFigures,
  small: boolean,
  m3: boolean
) {
  const taxDep = f.taxDep;
  const bookTax = bookTaxItems(
    f.rows,
    { percent: f.mealsPercent },
    taxDep,
    f.taxSaid
  );
  const items = bookTax
    .filter((b) => !b.listed)
    .map((b) => ({
      line: m1LineOf(b),
      key: b.key,
      amount: b.amount,
      accounts: b.accounts,
      rule: b.rule,
    }));
  const sum = (...lines: M1ItemLine[]) =>
    items
      .filter((i) => lines.includes(i.line))
      .reduce((t, i) => t + toCents(i.amount), 0n);
  const a: Record<string, bigint> = {
    '1': f.netIncome,
    '3': sum('3', '3a', '3b'),
    '3a': sum('3a'),
    '3b': sum('3b'),
    '5': sum('5', '5a'),
    '5a': sum('5a'),
    '6': sum('6a'),
    '6a': sum('6a'),
  };
  a['4'] = a['1'] + a['3'];
  a['7'] = a['5'] + a['6'];
  a['8'] = a['4'] - a['7'];
  const depreciation = bookTax.find((b) => b.key === 'bookDepreciation');
  const asBooked = depreciation
    ? `the books’ depreciation, ${formatOwnerAmount(
        depreciation.amount
      )}, is deducted on page 1 (line 14) as booked; `
    : '';
  // tools r157 (core2 r140's words, the 1120-S's lines): with the tax
  // depreciation given, 3a, 6a and 6 are figures.
  const given = (line: string) =>
    taxDep !== undefined && ['3a', '6', '6a'].includes(line);
  const depNote = (line: '3a' | '6a') => {
    if (taxDep === undefined) return null;
    const book = formatOwnerAmount(f.bookDep);
    const tax = formatOwnerAmount(taxDep);
    // Product/UX words-r157 S3-2, r157 build S3-1 (words-r157b §1): the
    // figure leaves out 1125-A and 8825; that part goes on the line that
    // takes the difference: 3a when the figure is less, 6a when it isn't.
    const on3a = f.bookDep > taxDep;
    const part =
      f.bookDep === 0n
        ? ''
        : line === '3a' && on3a
        ? ' If the books’ depreciation includes depreciation in cost of goods sold (Form 1125-A) or on rental real estate (Form 8825), that part isn’t a difference: the preparer takes it off line 3a; if it’s more than line 3a, the rest goes on line 6a.'
        : line === '6a' && !on3a
        ? ' If the books’ depreciation includes depreciation in cost of goods sold (Form 1125-A) or on rental real estate (Form 8825), that part isn’t in the comparison: the preparer adds it to line 6a.'
        : '';
    if (taxDep === f.bookDep)
      return `None: the tax figure ${f.taxSaid} equals the books’ depreciation.${part}`;
    if (line === '3a')
      return `${
        on3a
          ? `The books’ depreciation, ${book}, less the tax figure ${f.taxSaid}, ${tax}.`
          : `None: the tax figure ${f.taxSaid} is more than the books’ depreciation (line 6a).`
      }${part}`;
    return `${
      taxDep > f.bookDep
        ? `The tax figure ${f.taxSaid}, ${tax}, less the books’ depreciation, ${book}.`
        : `None: the tax figure ${f.taxSaid} is less than the books’ depreciation (line 3a).`
    }${part}`;
  };
  const notes: Record<string, string> = {
    '2': 'The preparer’s: income on Schedule K that the books don’t have this year (a gain on an asset sold, figured from its tax basis on Form 4797, among them).',
    '3a':
      depNote('3a') ??
      `The preparer’s: ${asBooked}when the tax figure (Form 4562) is less than the books’, the difference goes here.`,
    '6':
      taxDep !== undefined
        ? 'Line 6a; other deductions on Schedule K that the books don’t have this year are the preparer’s.'
        : 'The preparer’s: deductions on Schedule K that the books don’t have this year.',
    '6a':
      depNote('6a') ??
      `The preparer’s: ${asBooked}when the tax figure (Form 4562) is more than the books’, the difference goes here.`,
  };
  const difference = a['8'] - f.k['18'];
  return {
    state: small
      ? ('notRequired' as const)
      : m3
      ? ('M3Instead' as const)
      : ('required' as const),
    note: small
      ? 'Not required: Schedule B question 11 is Yes (total receipts and total assets under the limit). Shown anyway.'
      : m3
      ? 'Schedule M-3 (Form 1120-S) is required instead (total assets at the year’s end at the limit or more); Pacioli doesn’t build it. M-1 is shown for its reconciliation.'
      : 'Required.',
    lines: table.m1.map((l) => ({
      line: l.line,
      label: l.label,
      kind: given(l.line) ? 'account' : l.kind,
      amount:
        l.kind === 'listed' && !given(l.line)
          ? null
          : fromCents(a[l.line] ?? 0n),
      note: notes[l.line] ?? null,
    })),
    items,
    tie: {
      line8: fromCents(a['8']),
      line18: fromCents(f.k['18']),
      ties: difference === 0n,
      difference: fromCents(difference),
      note:
        difference === 0n
          ? 'Line 8 equals Schedule K line 18. The listed lines count as 0 here; the preparer’s figures change both.'
          : `Line 8 is ${formatOwnerAmount(
              difference < 0n ? -difference : difference
            )} ${
              // tools r161 (Product/UX r142 S4, as core2's 1120): a
              // direction word, never a signed amount.
              difference > 0n ? 'more' : 'less'
            } than Schedule K line 18: accounts on no line (${f.unmapped
              .map((u) => u.account)
              .join(
                '; '
              )}) are in the books’ income but not on Schedule K. Set their Form 1120-S lines.`,
    },
  };
}

/**
 * The year's distributions, as Schedule K line 16d and the K-1s read them:
 * movements on retained-earnings accounts (Schedule L), each attributed to
 * the shareholder its distribution line names, else the one party the
 * entry's other lines name (e.g. a payable row); the part declared to a
 * payable still unpaid at the year's end is not this year's
 * (`declaredUnpaid`), and one owed at the year's start and paid in it is
 * (`declaredBefore`). Shared with draft_shareholder_distribution's
 * proportion check (agent r206, Product/UX r156b S2): one reading, so the
 * check and the K-1s agree. `chart`: corpChart(fyo, [PAGE1_FIELD, L_FIELD]),
 * read here when null.
 */
/** A distribution's shareholder, or why there's none (tools r159). */
function partyOf(
  p: string | 'many' | null
): Pick<Distribution, 'party' | 'unnamed'> {
  return p === 'many'
    ? { party: null, unnamed: 'many' }
    : p === null
    ? { party: null, unnamed: 'none' }
    : { party: p };
}

const ledgerDay = (v: unknown) =>
  new Date(String(v)).toISOString().slice(0, 10);
const dayAfter = (d: string) => {
  const x = new Date(`${d}T00:00:00.000Z`);
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
};

/**
 * tools r161 (Product/UX's ruling on verifier-2 r160 S4-2): a shareholder
 * whose own side of a distributions payable ends the year in debit, paid
 * more than was declared to them. The payable: a liability named for
 * distributions payable; never trade payables (tools r161b: a shared
 * shareholder account's debit is a loan, Product/UX on r146b S3-1).
 * `at` is the entry that took their side into the year-end debit (an entry nets first); none when it
 * was in debit at the year's start and stayed there (their case e).
 * Product/UX r161 finding 2: what settled an unnamed declaration isn't
 * flagged (r145's rule 2 made it that shareholder's, and nothing is
 * wrong): each payable's unnamed balance (credits less debits with no
 * party) offsets the over-paid amounts, the earliest into debit first.
 */
async function paidOverDeclared(
  fyo: Fyo,
  chart: CorpChart,
  { fromDate, toDate }: { fromDate: string; toDate: string },
  shareholders: ReadonlySet<string>
): Promise<
  {
    account: string;
    /** null: paid beyond every declaration on it, naming no shareholder. */
    party: string | null;
    amount: bigint;
    at: { date: string; referenceName: string } | null;
    /** tools r162: what each of the party's entries paid on it, by entry. */
    paidIn?: Map<string, bigint>;
  }[]
> {
  if (!shareholders.size) return [];
  const LEDGER = ModelNameEnum.AccountingLedgerEntry;
  const end = dayAfter(toDate);
  // tools r161b (Product/UX ruling on verifier-2 r146b S3-1): only an
  // account named for distributions payable is read here. A debit left on
  // a shared shareholder account (due to shareholders, a shareholder loan)
  // is a loan, never counted, and not flagged as a distribution. Named for
  // distributions, its account type doesn't matter (verifier-2 r161 S3-1,
  // as core2 r146b reads it): trade payables aren't named so.
  const accounts = new Set(
    [...chart.values()]
      .filter(
        (a) =>
          !a.isGroup &&
          a.rootType === 'Liability' &&
          DISTRIBUTIONS_PAYABLE_WORDS.test(a.name)
      )
      .map((a) => a.name)
  );
  if (!accounts.size) return [];
  const rows = (await fyo.db.getAllRaw(LEDGER, {
    fields: ['account', 'party', 'debit', 'credit', 'date', 'referenceName'],
    filters: {
      reverted: false,
      account: ['in', [...accounts]],
      date: ['<', end],
    },
  })) as Record<string, unknown>[];
  const cents = (r: Record<string, unknown>) =>
    // Raw ledger amounts carry more places than cents: rounded to cents.
    toCents(Number(r.credit ?? 0).toFixed(2)) -
    toCents(Number(r.debit ?? 0).toFixed(2));
  const unnamed = new Map<string, bigint>();
  for (const r of rows)
    if (!r.party)
      unnamed.set(
        String(r.account),
        (unnamed.get(String(r.account)) ?? 0n) + cents(r)
      );
  // Per account and shareholder, each entry's net (credit − debit), by day.
  const steps = new Map<
    string,
    Map<string, { date: string; referenceName: string; net: bigint }>
  >();
  for (const r of rows) {
    if (!r.party || !shareholders.has(String(r.party))) continue;
    const k = `${String(r.account)}\u0000${String(r.party)}`;
    const date = ledgerDay(r.date);
    const ref = String(r.referenceName);
    const by =
      steps.get(k) ??
      new Map<string, { date: string; referenceName: string; net: bigint }>();
    const e = by.get(`${date}\u0000${ref}`) ?? {
      date,
      referenceName: ref,
      net: 0n,
    };
    e.net += cents(r);
    by.set(`${date}\u0000${ref}`, e);
    steps.set(k, by);
  }
  // When a balance last went into its year-end debit, in the year; null
  // when it was in debit at the year's start and stayed there.
  const lastInto = (
    entries: Iterable<{ date: string; referenceName: string; net: bigint }>
  ) => {
    let balance = 0n;
    let at: { date: string; referenceName: string } | null = null;
    for (const e of [...entries].sort(
      (x, y) =>
        x.date.localeCompare(y.date) ||
        x.referenceName.localeCompare(y.referenceName)
    )) {
      const before = balance;
      balance += e.net;
      if (e.date < fromDate) continue;
      if (before >= 0n && balance < 0n)
        at = { date: e.date, referenceName: e.referenceName };
    }
    return { balance, at };
  };
  const out: Awaited<ReturnType<typeof paidOverDeclared>> = [];
  for (const [k, by] of steps) {
    const [account, party] = k.split('\u0000');
    const { balance, at } = lastInto(by.values());
    if (balance < 0n)
      out.push({
        account,
        party,
        amount: -balance,
        at,
        paidIn: new Map(
          [...by.values()]
            .filter((e) => e.net < 0n)
            .map((e) => [e.referenceName, -e.net] as const)
        ),
      });
  }
  const left = new Map(
    [...unnamed].map(([a, v]) => [a, v > 0n ? v : 0n] as const)
  );
  const firstIn = (o: typeof out[number]) => o.at?.date ?? '';
  for (const o of [...out].sort(
    (x, y) =>
      firstIn(x).localeCompare(firstIn(y)) ||
      String(x.party).localeCompare(String(y.party))
  )) {
    const pool = left.get(o.account) ?? 0n;
    const take = pool < o.amount ? pool : o.amount;
    o.amount -= take;
    left.set(o.account, pool - take);
  }
  const named = out.filter((o) => o.amount > 0n);
  // Product/UX on core2 r146: paid beyond every declaration on the payable,
  // naming no shareholder (r146 counts it for no one): the payable's whole
  // year-end debit, less what's flagged to named shareholders.
  const whole = new Map<
    string,
    Map<string, { date: string; referenceName: string; net: bigint }>
  >();
  for (const r of rows) {
    const date = ledgerDay(r.date);
    const ref = String(r.referenceName);
    const by =
      whole.get(String(r.account)) ??
      new Map<string, { date: string; referenceName: string; net: bigint }>();
    const e = by.get(`${date}\u0000${ref}`) ?? {
      date,
      referenceName: ref,
      net: 0n,
    };
    e.net += cents(r);
    by.set(`${date}\u0000${ref}`, e);
    whole.set(String(r.account), by);
  }
  const beyond: typeof out = [];
  for (const [account, by] of whole) {
    const { balance, at } = lastInto(by.values());
    const flagged = named
      .filter((o) => o.account === account)
      .reduce((t, o) => t + o.amount, 0n);
    const amount = -balance - flagged;
    if (amount > 0n) beyond.push({ account, party: null, amount, at });
  }
  return [
    ...named.sort(
      (x, y) =>
        String(x.party).localeCompare(String(y.party)) ||
        x.account.localeCompare(y.account)
    ),
    ...beyond.sort((x, y) => x.account.localeCompare(y.account)),
  ];
}

/**
 * tools r162 (Product/UX's S3 on their r146b loan ruling): a shareholder
 * whose side of a shared shareholder account (a liability not named for
 * distributions payable, not trade payables or a tax account) ends the year
 * in debit owes it: a loan to the shareholder (Schedule L line 7), never a
 * distribution. `at` is the entry that last took it into debit; none when
 * it was in debit at the year's start and stayed there.
 */
async function shareholderLoans(
  fyo: Fyo,
  chart: CorpChart,
  { fromDate, toDate }: { fromDate: string; toDate: string },
  shareholders: ReadonlySet<string>
): Promise<
  {
    account: string;
    party: string;
    amount: bigint;
    at: string | null;
    /**
     * tools r164 (Product/UX on verifier-2 r162 S3-1/S4-1): `loan`, the
     * r162 loan line; `role`, a Payable-typed row of a shareholder who is
     * also a supplier or customer (a sentence, no move); `tax`, a Tax-typed
     * row (an item, no move).
     */
    kind: 'loan' | 'role' | 'tax';
    roles: ('supplier' | 'customer')[];
  }[]
> {
  if (!shareholders.size) return [];
  const accounts = [...chart.values()]
    .filter(
      (a) =>
        !a.isGroup &&
        a.rootType === 'Liability' &&
        !DISTRIBUTIONS_PAYABLE_WORDS.test(a.name)
    )
    .map((a) => a.name);
  if (!accounts.length) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'party', 'debit', 'credit', 'date', 'referenceName'],
    filters: {
      reverted: false,
      account: ['in', accounts],
      party: ['in', [...shareholders]],
      date: ['<', dayAfter(toDate)],
    },
  })) as Record<string, unknown>[];
  // Per account and shareholder, each entry's net (credit − debit), by day.
  const steps = new Map<string, Map<string, { date: string; net: bigint }>>();
  for (const r of rows) {
    const k = `${String(r.account)}\u0000${String(r.party)}`;
    const date = ledgerDay(r.date);
    const e = `${date}\u0000${String(r.referenceName)}`;
    const by = steps.get(k) ?? new Map<string, { date: string; net: bigint }>();
    const x = by.get(e) ?? { date, net: 0n };
    x.net +=
      toCents(Number(r.credit ?? 0).toFixed(2)) -
      toCents(Number(r.debit ?? 0).toFixed(2));
    by.set(e, x);
    steps.set(k, by);
  }
  const out: Awaited<ReturnType<typeof shareholderLoans>> = [];
  for (const [k, by] of steps) {
    const [account, party] = k.split('\u0000');
    let balance = 0n;
    let at: string | null = null;
    for (const [key, e] of [...by].sort(([x], [y]) => x.localeCompare(y))) {
      void key;
      const before = balance;
      balance += e.net;
      if (e.date >= fromDate && before >= 0n && balance < 0n) at = e.date;
    }
    if (balance >= 0n) continue;
    const type = chart.get(account)?.accountType;
    const roles =
      type === 'Payable'
        ? await tradeRoles(fyo, party, { fromDate, toDate })
        : [];
    out.push({
      account,
      party,
      amount: -balance,
      at,
      kind: type === 'Tax' ? 'tax' : roles.length ? 'role' : 'loan',
      roles,
    });
  }
  return out.sort(
    (x, y) =>
      x.party.localeCompare(y.party) || x.account.localeCompare(y.account)
  );
}

export async function yearDistributions(
  fyo: Fyo,
  chartOrNull: CorpChart | null,
  { fromDate, toDate }: { fromDate: string; toDate: string }
): Promise<{
  distributions: Distribution[];
  stockMoves: Distribution[];
  declaredUnpaid: Distribution[];
  returns: DistributionReturns;
  countedEarlier: CountedEarlier[];
}> {
  const chart = chartOrNull ?? (await corpChart(fyo, [PAGE1_FIELD, L_FIELD]));
  const moves = await equityMovements(
    fyo,
    chart,
    distributionAccounts(chart),
    { fromDate, toDate },
    (name) => placeLAccount(chart, name, L_FIELD, lKeyOfLine)?.key
  );
  const holders = new Set((await shareholdingHistory(fyo)).map((r) => r.party));
  const entryParty = await entryParties(
    fyo,
    moves.filter((m) => !m.party).map((m) => m.referenceName),
    holders,
    (account) => chart.get(account)?.rootType === 'Equity'
  );
  const distributions: Distribution[] = [];
  const stockMoves: Distribution[] = [];
  const declaredUnpaid: Distribution[] = [];
  const earlier: typeof moves[number][] = [];
  for (const m of moves) {
    // core2 r153: 'earlier' was paid and counted in an earlier year: not
    // this year's; tools r175 lists it (below).
    if (m.kind === 'earlier') {
      earlier.push(m);
      continue;
    }
    if (m.kind === 'internal' || m.kind === 'other') continue;
    // tools r162b (Product/UX on verifier-2 r161b S4-1: "naming a
    // shareholder"): a payment beyond what was declared that names someone
    // who isn't a shareholder is no distribution; the item lists it as paid
    // with no shareholder named (verifier-2 r161 S4-3).
    if (m.paidBeyond && m.party && !holders.has(m.party)) continue;
    // Declared to a payable, not yet paid at the year's end (core2 r139's
    // settledBy.open): made in a later year, so not this year's.
    const open =
      m.side === 'debit' && m.settledBy ? toCents(m.settledBy.open) : 0n;
    const cents = toCents(m.amount) * (m.side === 'debit' ? 1n : -1n) - open;
    const d: Distribution = {
      date: m.date,
      account: m.account,
      amount: cents,
      kind: m.kind,
      ...partyOf(
        m.party ??
          entryParty.get(`${m.referenceType}\u0000${m.referenceName}`) ??
          null
      ),
      referenceType: m.referenceType,
      referenceName: m.referenceName,
      ...(m.paidBeyond && m.against.length
        ? { paidBeyond: { payable: m.against[0] } }
        : {}),
    };
    if (open !== 0n) declaredUnpaid.push({ ...d, amount: open });
    if (cents === 0n) continue;
    if (m.kind === 'stock') stockMoves.push(d);
    else distributions.push(d);
  }
  // Declared before the year, paid in it: made this year (I-1120S 16d;
  // IRC §1368(a)), so this year's, by the payable row's shareholder.
  for (const p of await paidFromOpening(
    fyo,
    chart,
    distributionAccounts(chart),
    { fromDate, toDate }
  ))
    distributions.push({
      date: p.date,
      account: p.account,
      amount: toCents(p.amount),
      kind: p.kind,
      party: p.party,
      referenceType: p.referenceType,
      referenceName: p.referenceName,
      declaredBefore: true,
    });
  // tools r168: the settlement of payments carried in, shared with the
  // Form 1120 (core2 r158).
  const all = await distributionReturns(fyo, chart, moves, {
    fromDate,
    toDate,
  });
  // tools r171 (verifier-2 r168 S4-2): the AAA counts only what an S year's
  // 16d counted. A payment beyond made while the company was a C
  // corporation (its Form 1120's dividend) never reduced the AAA, so its
  // return adds nothing back: only the part of each return taken from
  // payments made since the latest S election stays.
  const sStart = (await organizationTypeHistory(fyo))
    .filter((h) => h.toType === S_CORP && h.effectiveFrom <= toDate)
    .map((h) => h.effectiveFrom)
    .sort()
    .pop();
  const cYear = sStart
    ? all.returned
        .map((r) => {
          const of = r.of.filter((o) => o.date < sStart);
          return { ...r, of, amount: of.reduce((t, o) => t + o.amount, 0n) };
        })
        .filter((r) => r.amount > 0n)
    : [];
  const returns = sStart
    ? {
        ...all,
        moves,
        cYear,
        returned: all.returned
          .map((r) => {
            const of = r.of.filter((o) => o.date >= sStart);
            return {
              ...r,
              of,
              amount: of.reduce((t, o) => t + o.amount, 0n),
            };
          })
          .filter((r) => r.amount > 0n),
      }
    : { ...all, moves, cYear };
  // tools r175: each 'earlier' part, split by when its payments were made
  // (r171's split: before the S election is a C corporation year).
  const countedEarlier: CountedEarlier[] = [];
  for (const m of earlier) {
    const party =
      m.party ??
      entryParty.get(`${m.referenceType}\u0000${m.referenceName}`) ??
      null;
    for (const cy of [true, false]) {
      const ce = (m.countedEarlier ?? []).filter(
        (e) => (sStart ? e.date < sStart : false) === cy
      );
      const amount = ce.reduce((t, e) => t + toCents(e.amount), 0n);
      if (amount <= 0n) continue;
      countedEarlier.push({
        date: m.date,
        account: m.account,
        party,
        referenceName: m.referenceName,
        amount,
        cYear: cy,
        paid: [...ce]
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((e) => ({
            date: e.date,
            referenceName: e.referenceName,
            kind: e.kind,
          })),
      });
    }
  }
  return { distributions, stockMoves, declaredUnpaid, returns, countedEarlier };
}

async function yearFigures(
  fyo: Fyo,
  table: Form1120SYear,
  fromDate: string,
  toDate: string,
  chart: CorpChart,
  taxDep?: bigint,
  taxSaid: 'given' | 'saved' = 'given'
): Promise<YearFigures> {
  // One read of the year's P&L, shared with Schedule M-1's book-to-tax
  // items (core2 r139's D): placed through the 1120-S field and numbering.
  const rows = await placedPLRows(
    fyo,
    chart,
    { fromDate, toDate },
    PAGE1_FIELD,
    page1KeyOf(table)
  );
  const sums = new Map<string, bigint>();
  const accountsOf = new Map<string, Form1120SAccount[]>();
  const outside: YearFigures['outside'] = [];
  const unmapped: YearFigures['unmapped'] = [];
  let netIncome = 0n;
  let mealsTotal = 0n;
  for (const r of rows) {
    const natural = r.natural;
    netIncome += r.rootType === 'Income' ? natural : -natural;
    const place = r.place;
    if (!place) {
      unmapped.push({
        account: r.account,
        accountNumber: r.accountNumber,
        rootType: r.rootType,
        amount: fromCents(natural),
      });
      continue;
    }
    const where =
      place.key === 'outside'
        ? { outside: OUTSIDE_WHY_1120S.company }
        : table.places[place.key];
    if ('outside' in where) {
      outside.push({
        account: r.account,
        accountNumber: r.accountNumber,
        rootType: r.rootType,
        amount: fromCents(natural),
        by: place.by,
        why: where.outside,
      });
      continue;
    }
    const line = 'schedule' in where ? `${K_PREFIX}${where.line}` : where.line;
    // Returns and allowances (1b) are an income account's debits.
    const onLine = place.key === 'returnsAllowances' ? -natural : natural;
    if (place.key === 'meals') mealsTotal += onLine;
    sums.set(line, (sums.get(line) ?? 0n) + onLine);
    accountsOf.set(line, [
      ...(accountsOf.get(line) ?? []),
      {
        account: r.account,
        accountNumber: r.accountNumber,
        amount: fromCents(onLine),
        by: place.by,
        ...(place.from ? { from: place.from } : {}),
      },
    ]);
  }
  const mealsPercent = Number(limitOf1120S(table, 'meals').amount);
  const mealsDeductible = deductibleMeals(mealsTotal, mealsPercent);
  // tools r157 (core2 r140, words-r157): the tax depreciation given is line 14.
  const of = (l: string) =>
    l === '20'
      ? (sums.get('20') ?? 0n) - mealsTotal + mealsDeductible
      : l === '14' && taxDep !== undefined
      ? taxDep
      : sums.get(l) ?? 0n;
  const l1c = of('1a') - of('1b');
  const l3 = l1c - of('2');
  const l6 = l3 + of('4') + of('5');
  const l21 = table.page1
    .filter(
      (l) => l.kind === 'account' && Number(l.line) >= 7 && Number(l.line) <= 20
    )
    .reduce((t, l) => t + of(l.line), 0n);
  const l22 = l6 - l21;
  const page1: Record<string, bigint> = {
    '1c': l1c,
    '3': l3,
    '6': l6,
    '21': l21,
    '22': l22,
  };
  for (const l of table.page1)
    if (l.kind === 'account') page1[l.line] = of(l.line);

  /* Schedule K */
  const ks = (l: string) => sums.get(`${K_PREFIX}${l}`) ?? 0n;
  const k: Record<string, bigint> = {};
  for (const l of table.scheduleK) {
    if (l.kind === 'line1') k[l.line] = l22;
    else if (l.kind === 'keys')
      // 3c: the books keep no separate rental expenses (3b, the preparer's).
      k[l.line] = l.line === '3c' ? ks('3a') : ks(l.line);
    else if (l.kind === 'nondeductible')
      k[l.line] = ks(l.line) + (mealsTotal - mealsDeductible);
  }

  /* Distributions: the year's movements on retained-earnings accounts */
  const { distributions, stockMoves, declaredUnpaid, returns, countedEarlier } =
    await yearDistributions(fyo, chart, { fromDate, toDate });
  k['16d'] = distributions.reduce((t, d) => t + d.amount, 0n);
  k['18'] = table.scheduleK
    .filter((l) => l.in18 && k[l.line] !== undefined)
    .reduce((t, l) => t + BigInt(l.in18!) * k[l.line], 0n);

  return {
    sums,
    accountsOf,
    outside,
    unmapped,
    netIncome,
    rows,
    bookDep: bookDepreciationOf(rows),
    taxDep,
    taxSaid,
    mealsTotal,
    mealsDeductible,
    mealsPercent,
    page1,
    k,
    distributions,
    stockMoves,
    declaredUnpaid,
    countedEarlier,
    returns,
  };
}

/* ------------------------------------------------------------------ */
/* Schedule M-2, column (a): the AAA                                   */
/* ------------------------------------------------------------------ */

export type AAAOpeningBy = 'stated' | 'rolled' | 'firstSYear' | 'unknown';

export interface RolledYear {
  taxYear: string;
  depreciation: { from: 'saved' | 'books'; amount: string | null };
}

export interface AAAFigures {
  opening: {
    amount: bigint | null;
    by: AAAOpeningBy;
    note: string;
    /** For an agent: the approver setting that states it (unknown only). */
    toState?: { setting: 'sCorpOpeningAAA'; fiscalYear: string };
    /**
     * #143 (task set4; lead's condition on plan Q2): rolled only: each
     * earlier year Pacioli worked out to roll it, oldest first, with the
     * depreciation its line 14 used (the owner's saved figure, else the
     * books').
     */
    rolledFrom?: RolledYear[];
  };
  /** #143: the depreciation this year's line 14 used (aaaFor only). */
  yearDepreciation?: RolledYear['depreciation'];
  lines: Record<'1' | '2' | '3' | '4' | '5' | '6' | '7' | '8', bigint | null>;
  distributions: bigint;
  netNegativeAdjustment: boolean;
  /** Distributions beyond what the AAA covers (null: not known). */
  beyond: bigint | null;
}

/**
 * Schedule M-2 column (a) (I-1120S, Column (a), and its Example): line 3
 * adds the separately stated income (Schedule K 2–10, income only); line
 * 5 takes away their losses, the separately stated deductions (11–12e) and
 * the nondeductible expenses (16c). Lines Pacioli doesn't compute count 0.
 */
const ADDITION_K = ['2', '3c', '4', '5a', '6', '7', '8a', '9', '10'];
const REDUCTION_K = ['11', '12a', '12b', '12c', '12d', '12e', '16c'];

/** Line 2–8 of column (a) from a year's figures and its opening. */
export function aaaLines(
  f: {
    page1: Record<string, bigint>;
    k: Record<string, bigint>;
    returns?: { returned: { amount: bigint }[] };
  },
  opening: AAAFigures['opening']
): Omit<AAAFigures, 'opening'> {
  const l22 = f.page1['22'];
  const kOf = (l: string) => f.k[l] ?? 0n;
  const add = ADDITION_K.reduce((t, l) => t + (kOf(l) > 0n ? kOf(l) : 0n), 0n);
  const lossK = ADDITION_K.reduce(
    (t, l) => t + (kOf(l) < 0n ? kOf(l) : 0n),
    0n
  );
  const reduce = REDUCTION_K.reduce((t, l) => t + (f.k[l] ?? 0n), 0n);
  const l2 = l22 > 0n ? l22 : 0n;
  // tools r168 (Product/UX words-r168 Q1): a payment beyond counted in an
  // earlier year's 16d and returned in this one, added back on line 3
  // (line 7 stays this year's 16d).
  const l3 =
    add + (f.returns?.returned ?? []).reduce((t, r) => t + r.amount, 0n);
  const l4 = l22 < 0n ? l22 : 0n;
  const l5 = lossK - reduce;
  const dist = f.k['16d'] > 0n ? f.k['16d'] : 0n;
  // Reductions over additions: a net negative adjustment; distributions
  // are then figured on the AAA before it (I-1120S, Schedule M-2).
  const netNegative = -(l4 + l5) > l2 + l3;
  if (opening.amount === null)
    return {
      lines: {
        '1': null,
        '2': l2,
        '3': l3,
        '4': l4,
        '5': l5,
        '6': null,
        '7': null,
        '8': null,
      },
      distributions: dist,
      netNegativeAdjustment: netNegative,
      beyond: null,
    };
  const l1 = opening.amount;
  const l6 = l1 + l2 + l3 + l4 + l5;
  const base = netNegative ? l1 : l6;
  const room = base > 0n ? base : 0n;
  const l7 = dist < room ? dist : room;
  return {
    lines: {
      '1': l1,
      '2': l2,
      '3': l3,
      '4': l4,
      '5': l5,
      '6': l6,
      '7': l7,
      '8': l6 - l7,
    },
    distributions: dist,
    netNegativeAdjustment: netNegative,
    beyond: dist - l7,
  };
}

/**
 * Column (a) for the tax year `year` (its span `fy`): line 1 stated, else
 * rolled from the year before (wholly an S corporation, in Pacioli's books
 * and table), else zero in the first year as an S corporation, else
 * unknown. `tables` is the dated table (a parameter for the roll-forward's
 * pin).
 */
export async function aaaFor(
  fyo: Fyo,
  year: number,
  tables: readonly Form1120SYear[] = FORM_1120S_YEARS,
  depth = 0
): Promise<AAAFigures> {
  const table = tables.find((t) => t.year === year)!;
  const fy = await fiscalYearOf(fyo, `${year}-12-31`);
  const chart = await corpChart(fyo, [PAGE1_FIELD, L_FIELD]);
  // #143 (task set4, lead's plan Q2): the year's saved tax depreciation, as
  // its return took it; nothing saved: the books', as before.
  const saved = await savedTaxDepreciation(fyo, year);
  const figures = await yearFigures(
    fyo,
    table,
    fy.start,
    fy.end,
    chart,
    saved ? toCents(saved.amount) : undefined,
    'saved'
  );
  const opening = await aaaOpening(fyo, year, fy.start, tables, depth);
  return {
    opening,
    ...aaaLines(figures, opening),
    yearDepreciation: saved
      ? { from: 'saved', amount: saved.amount }
      : { from: 'books', amount: null },
  };
}

async function aaaOpening(
  fyo: Fyo,
  year: number,
  start: string,
  tables: readonly Form1120SYear[],
  depth: number
): Promise<AAAFigures['opening']> {
  const stated = await statedOpeningAAA(fyo, start);
  if (stated)
    return {
      amount: toCents(stated.value),
      by: 'stated',
      note: `As stated by ${stated.approverId}: the AAA at the start of the year (the previous year's closing figure, Schedule M-2 line 8, column (a); 0 in the first year as an S corporation).`,
    };
  const before = dayBefore(start);
  const books = await setupYearStart(fyo);
  const prior = tables.find((t) => t.year === year - 1);
  const typeBefore = await organizationTypeOn(fyo, before);
  if (prior && depth < 20 && books && before >= books) {
    const pfy = await fiscalYearOf(fyo, `${year - 1}-12-31`);
    if (
      pfy.start.slice(0, 4) === String(year - 1) &&
      pfy.start >= books &&
      (await sCorpThroughout(fyo, pfy.start, pfy.end))
    ) {
      const p = await aaaFor(fyo, year - 1, tables, depth + 1);
      const dep: RolledYear['depreciation'] = p.yearDepreciation ?? {
        from: 'books',
        amount: null,
      };
      if (p.lines['8'] !== null)
        return {
          amount: p.lines['8'],
          by: 'rolled',
          note: `Rolled forward: Pacioli's line 8 for the tax year ${
            year - 1
          } (${pfy.start} to ${pfy.end}). Its line 14 ${
            dep.from === 'saved' && dep.amount !== null
              ? `used the tax depreciation saved for ${
                  year - 1
                }, ${formatOwnerAmount(dep.amount)}`
              : `used the books' depreciation (no tax depreciation is saved for ${
                  year - 1
                })`
          }.`,
          rolledFrom: [
            ...(p.opening.rolledFrom ?? []),
            { taxYear: String(year - 1), depreciation: dep },
          ],
        };
    }
  }
  // The first year as an S corporation, after a type change in the books.
  if (
    typeBefore !== S_CORP &&
    (await organizationTypeHistory(fyo)).some(
      (h) => h.effectiveFrom === start && h.toType === S_CORP
    )
  )
    return {
      amount: 0n,
      by: 'firstSYear',
      note: `The first tax year as an S corporation (it elected from ${start}; ${typeWords(
        typeBefore
      )} before): the AAA starts at zero.`,
    };
  return {
    amount: null,
    by: 'unknown',
    note: `The AAA at ${start}, the start of fiscal year ${year}, isn't known to Pacioli: the books don't hold the S corporation's earlier years. The owner states it for ${year} in Settings: ${
      year - 1
    }'s closing figure, Schedule M-2 line 8, column (a), as filed. If ${year} is the company's first year, the AAA starts at 0: state 0. Until then lines 1 and 6–8 are empty.`,
    toState: { setting: 'sCorpOpeningAAA', fiscalYear: String(year) },
  };
}

/* ------------------------------------------------------------------ */
/* The summary                                                         */
/* ------------------------------------------------------------------ */

const summaryInput = s.object({
  taxYear: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'a tax year, e.g. 2025',
    description:
      'The tax year: the calendar year, or the fiscal year that begins in it. Only a year in the dated table (2025).',
  }),
  format: s.optional(
    s.enum(
      ['json', 'csv'] as const,
      '"json" (default). "csv": the summary for a preparer in `csv`, the preview line first.'
    )
  ),
  taxDepreciation: s.optional(
    s.string({
      pattern: TAX_DEPRECIATION_PATTERN,
      patternHint: 'the year’s tax depreciation in dollars, e.g. 7000.00',
      description:
        'Optional (tools r157, as Form 1120’s): the year’s depreciation deducted on page 1 line 14, in dollars: Form 4562 line 22 (for an S corporation, already without section 179), less any on Form 1125-A or Form 8825. Given: line 14 is this figure, and Schedule M-1 reconciles the books’ (3a when the books’ is more, 6a when it is less); line 22, Schedule K line 1, each K-1 box 1 and the AAA follow. It overrides the owner’s saved figure for this read only. Absent: the owner’s saved figure for the tax year (#143, saved on the Form 1120-S page), else line 14 is the books’ figure and 3a/6a are the preparer’s.',
    })
  ),
});
type SummaryInput = InferShape<typeof summaryInput.shape>;

interface LineOut {
  line: string;
  label: string;
  kind: string;
  amount: string | null;
  note: string | null;
  accounts: Form1120SAccount[];
  /** tools r157b: line 14 only: the books' depreciation, or the figure given. */
  source?: 'books' | 'given' | 'saved';
}

interface ScheduleLOut {
  line: string;
  label: string;
  less: boolean;
  beginning: string;
  end: string;
  net: { beginning: string; end: string } | null;
  accounts: {
    account: string;
    accountNumber: string | null;
    beginning: string;
    end: string;
    by: By | 'unmapped' | 'books';
    from?: string;
  }[];
}

export interface K1 {
  shareholder: string;
  shareDays: number;
  /** The share of the year's items, per share, per day (4 decimals). */
  percent: string;
  boxes: { box: string; kLine: string; label: string; amount: string }[];
  /** Box 16 code D: the shareholder's own distributions. */
  distributions: string;
}

export interface Form1120SCheck {
  check: 'no-wages' | 'out-of-proportion' | 'beyond-aaa';
  shareholder: string | null;
  status: 'flag' | 'unknown';
  amount: string | null;
  note: string;
  /** For an agent: the approver setting that would settle it. */
  toState?: { setting: 'shareholderPayrollCode'; party: string };
}

/**
 * tools r157 (words-r157 §2; Product/UX words-r140 S3-1, S3-3, S4): line
 * 14's note: which depreciation it is, and where the other is reconciled.
 */
function line14Note(
  bookDep: bigint,
  taxDep: bigint | undefined,
  taxSaid: 'given' | 'saved' = 'given'
) {
  if (taxDep === undefined)
    return bookDep !== 0n
      ? `The books’ depreciation, ${formatOwnerAmount(
          bookDep
        )}. If the tax depreciation (Form 4562 line 22, for an S corporation already without section 179, less any on Form 1125-A or Form 8825) differs, give it, and the difference goes on Schedule M-1.`
      : // tools r157b (Product/UX r157 build S3-2): the option, visible.
        'The books show no depreciation. If the company has tax depreciation (Form 4562 line 22, for an S corporation already without section 179, less any on Form 1125-A or Form 8825), give it: it goes on line 14 and on Schedule M-1, line 6a.';
  if (bookDep === 0n && taxDep !== 0n)
    return `The books show no depreciation. The tax figure ${taxSaid}, ${formatOwnerAmount(
      taxDep
    )}, is all on Schedule M-1, line 6a.`;
  if (taxDep === bookDep)
    return `The tax figure ${taxSaid} (Form 4562): ${formatOwnerAmount(
      taxDep
    )}, the same as the books’.`;
  return `The tax figure ${taxSaid} (Form 4562): ${formatOwnerAmount(
    taxDep
  )}. The books’ depreciation, ${formatOwnerAmount(
    bookDep
  )}, is reconciled on Schedule M-1, line ${bookDep > taxDep ? '3a' : '6a'}.`;
}

const byName = <T extends { account: string }>(xs: T[]) =>
  xs.sort((a, b) => a.account.localeCompare(b.account));

export async function form1120SSummary(ctx: { fyo: Fyo }, args: SummaryInput) {
  const fyo = ctx.fyo;
  const table = tableOf(args.taxYear);
  const fy = await taxYearSpan(fyo, table.year);
  const fromDate = fy.start;
  const toDate = fy.end;
  // tools r176: the year model, read once, names the return a day is in.
  const stated = await statedFiscalYear(fyo);
  await assertSCorpThroughout(fyo, fromDate, toDate);
  const chart = await corpChart(fyo, [PAGE1_FIELD, L_FIELD]);
  const currency = String(
    (await fyo.getValue('AccountingSettings', 'currency')) ?? 'USD'
  );
  // #143 (task set4): the argument, else the owner's saved figure for the
  // year, else the books'.
  const { cents: taxDepCents, report: taxDepreciationFrom } =
    await taxDepreciationFor(fyo, table.year, args.taxDepreciation, '14');
  const f = await yearFigures(
    fyo,
    table,
    fromDate,
    toDate,
    chart,
    taxDepCents,
    taxDepreciationFrom.from === 'saved' ? 'saved' : 'given'
  );
  const amt = (v: bigint | undefined) => fromCents(v ?? 0n);

  /* ---- page 1 ---- */
  const page1: LineOut[] = table.page1.map((l) => ({
    line: l.line,
    label: l.label,
    kind: l.kind,
    amount: l.kind === 'listed' ? null : amt(f.page1[l.line]),
    note:
      l.kind === 'listed'
        ? 'The preparer’s: never computed by Pacioli.'
        : l.line === '20' && f.mealsTotal !== 0n
        ? `Includes meals at ${f.mealsPercent}%: ${formatOwnerAmount(
            f.mealsDeductible
          )} of ${formatOwnerAmount(
            f.mealsTotal
          )}; the rest is on Schedule K line 16c.`
        : l.line === '14'
        ? line14Note(f.bookDep, f.taxDep, f.taxSaid)
        : null,
    // tools r157b (Product/UX r157 build S4-3, words-r157b (4)): a figure
    // given that differs from the books' is line 14, not the books'
    // accounts: those are on Schedule M-1's depreciation item. Equal, there
    // is no item, and the accounts add up to the figure: they stay here.
    accounts:
      l.line === '14' && f.taxDep !== undefined && f.taxDep !== f.bookDep
        ? []
        : byName(f.accountsOf.get(l.line) ?? []),
    ...(l.line === '14'
      ? {
          source: f.taxDep === undefined ? ('books' as const) : f.taxSaid,
        }
      : {}),
  }));

  /* ---- Schedule K ---- */
  const scheduleK: LineOut[] = table.scheduleK.map((l) => {
    const known = l.kind !== 'listed';
    return {
      line: l.line,
      label: l.label,
      kind: l.kind,
      amount: known ? amt(f.k[l.line]) : null,
      note:
        l.kind === 'listed'
          ? 'The preparer’s: the books don’t hold it.'
          : l.kind === 'line1'
          ? 'Page 1, line 22.'
          : l.line === '3c'
          ? 'Line 3a less 3b; the books keep no separate rental expenses, so 3b is the preparer’s.'
          : l.kind === 'nondeductible' && f.mealsTotal !== f.mealsDeductible
          ? `Includes the meals not deductible: ${formatOwnerAmount(
              f.mealsTotal - f.mealsDeductible
            )}.`
          : l.kind === 'distributions'
          ? 'The year’s distributions: debits to retained-earnings accounts (Shareholder Distributions) against cash or property, less any paid back.'
          : l.kind === 'reconciliation'
          ? 'Lines 1 through 10 less 11 through 12e and 16f, of the lines Pacioli computes.'
          : null,
      accounts: byName(f.accountsOf.get(`${K_PREFIX}${l.line}`) ?? []),
    };
  });

  /* ---- the tie: books to Schedule K line 18 ---- */
  const differences: {
    kind:
      | 'outside'
      | 'nondeductible'
      | 'taxExempt'
      | 'unmapped'
      | 'depreciation';
    account?: string;
    amount: string;
    why: string;
  }[] = [];
  for (const o of f.outside)
    differences.push({
      kind: 'outside',
      account: o.account,
      amount: fromCents(
        o.rootType === 'Expense' ? toCents(o.amount) : -toCents(o.amount)
      ),
      why: o.why,
    });
  if (f.k['16c'] !== 0n)
    differences.push({
      kind: 'nondeductible',
      amount: fromCents(f.k['16c']),
      why: 'nondeductible expenses (Schedule K line 16c): in the books, not in line 18',
    });
  if ((f.k['16a'] ?? 0n) !== 0n)
    differences.push({
      kind: 'taxExempt',
      amount: fromCents(-(f.k['16a'] ?? 0n)),
      why: 'tax-exempt interest (Schedule K line 16a): in the books, not in line 18',
    });
  if (f.taxDep !== undefined && f.taxDep !== f.bookDep)
    differences.push({
      kind: 'depreciation',
      amount: fromCents(f.bookDep - f.taxDep),
      why: `the tax depreciation ${f.taxSaid} (Form 4562), ${formatOwnerAmount(
        f.taxDep
      )}, in place of the books’ ${formatOwnerAmount(f.bookDep)}`,
    });
  for (const u of f.unmapped)
    differences.push({
      kind: 'unmapped',
      account: u.account,
      amount: fromCents(
        u.rootType === 'Expense' ? toCents(u.amount) : -toCents(u.amount)
      ),
      why: 'on no line: set its Form 1120-S line',
    });
  const diffSum = differences.reduce((t, d) => t + toCents(d.amount), 0n);

  /* ---- Schedule L ---- */
  const lb = await scheduleLBalances(
    fyo,
    chart,
    { fromDate, toDate },
    L_FIELD,
    lKeyOfLine
  );
  const byKey = new Map<LKey, ScheduleLOut['accounts']>();
  const lUnmapped: {
    account: string;
    accountNumber: string | null;
    rootType: string;
    line: string;
    beginning: string;
    end: string;
  }[] = [];
  const keyLine = new Map<LKey, string>();
  for (const l of table.scheduleL)
    for (const k of l.keys ?? []) keyLine.set(k, l.line);
  const naturalL = (key: LKey, dr: bigint) => {
    const n = sideOfLKey(key) === 'asset' ? dr : -dr;
    return L_CONTRA_KEYS.includes(key) ? -n : n;
  };
  const addL = (key: LKey, row: ScheduleLOut['accounts'][number]) =>
    byKey.set(key, [...(byKey.get(key) ?? []), row]);
  for (const a of lb.accounts) {
    const side =
      a.rootType === 'Asset'
        ? 'asset'
        : a.rootType === 'Liability'
        ? 'liability'
        : 'equity';
    const key = a.placement?.key ?? L_UNPLACED[side];
    const row = {
      account: a.account,
      accountNumber: a.accountNumber,
      beginning: fromCents(naturalL(key, a.beginning)),
      end: fromCents(naturalL(key, a.end)),
      by: a.placement?.by ?? ('unmapped' as const),
      ...(a.placement?.from ? { from: a.placement.from } : {}),
    };
    addL(key, row);
    if (!a.placement)
      lUnmapped.push({
        account: a.account,
        accountNumber: a.accountNumber,
        rootType: a.rootType,
        line: keyLine.get(key) ?? '',
        beginning: row.beginning,
        end: row.end,
      });
  }
  if (lb.profitNotClosed.beginning !== 0n || lb.profitNotClosed.end !== 0n)
    addL('retained', {
      account: 'Income and expense not yet closed',
      accountNumber: null,
      beginning: fromCents(-lb.profitNotClosed.beginning),
      end: fromCents(-lb.profitNotClosed.end),
      by: 'books',
    });
  const lineSum = (keys: readonly LKey[], at: 'beginning' | 'end') =>
    keys.reduce(
      (t, k) =>
        t + (byKey.get(k) ?? []).reduce((u, r) => u + toCents(r[at]), 0n),
      0n
    );
  const lValues = new Map<string, { beginning: bigint; end: bigint }>();
  let assets = { beginning: 0n, end: 0n };
  let claims = { beginning: 0n, end: 0n };
  for (const l of table.scheduleL) {
    if (!l.keys) continue;
    const v = {
      beginning: lineSum(l.keys, 'beginning'),
      end: lineSum(l.keys, 'end'),
    };
    lValues.set(l.line, v);
    const sign = l.less ? -1n : 1n;
    const side = sideOfLKey(l.keys[0]);
    const next = (x: { beginning: bigint; end: bigint }) => ({
      beginning: x.beginning + sign * v.beginning,
      end: x.end + sign * v.end,
    });
    if (side === 'asset') assets = next(assets);
    else claims = next(claims);
  }
  const lLines: ScheduleLOut[] = [];
  let prev: { beginning: bigint; end: bigint } | null = null;
  for (const l of table.scheduleL) {
    const v = l.total
      ? l.total === 'assets'
        ? assets
        : claims
      : (lValues.get(l.line) as { beginning: bigint; end: bigint });
    // A "less" line under its asset: (b)/(d) is the net; treasury stock
    // (26) reduces equity, not the line above it.
    const isAssetLess = l.less && l.keys && sideOfLKey(l.keys[0]) === 'asset';
    lLines.push({
      line: l.line,
      label: l.label,
      less: !!l.less,
      beginning: fromCents(v.beginning),
      end: fromCents(v.end),
      net:
        isAssetLess && prev
          ? {
              beginning: fromCents(prev.beginning - v.beginning),
              end: fromCents(prev.end - v.end),
            }
          : null,
      accounts: byName(l.keys ? l.keys.flatMap((k) => byKey.get(k) ?? []) : []),
    });
    prev = v;
  }
  const totalAssets = lb.accounts
    .filter((a) => a.rootType === 'Asset')
    .reduce(
      (t, a) => ({ beginning: t.beginning + a.beginning, end: t.end + a.end }),
      { beginning: 0n, end: 0n }
    );
  const lTies =
    totalAssets.beginning === assets.beginning &&
    totalAssets.end === assets.end &&
    assets.beginning === claims.beginning &&
    assets.end === claims.end;

  /* ---- Schedule M-2, column (a) ---- */
  const opening = await aaaOpening(
    fyo,
    table.year,
    fromDate,
    FORM_1120S_YEARS,
    0
  );
  const aaa = aaaLines(f, opening);
  const m2 = table.m2.map((l) => {
    const v = aaa.lines[l.line as keyof AAAFigures['lines']];
    return {
      line: l.line,
      label: l.label,
      aaa: v === null ? null : fromCents(v),
      // (b)–(d): the preparer's.
      ptep: null,
      accumulatedEP: null,
      otherAdjustments: null,
    };
  });

  /* ---- Schedule B question 11: income or net gain only (I-1120S) ---- */
  const positive = (v: bigint | undefined) => (v && v > 0n ? v : 0n);
  const totalReceipts =
    (f.page1['1a'] ?? 0n) +
    (f.page1['4'] ?? 0n) +
    (f.page1['5'] ?? 0n) +
    table.totalReceiptsK.reduce(
      (t, l) => t + positive(l === '3a' ? f.sums.get(`${K_PREFIX}3a`) : f.k[l]),
      0n
    );
  const small = smallCorporationTest(
    { totalReceipts, totalAssets: assets.end },
    limitOf1120S(table, 'smallCorporation')
  );
  const m3 = assets.end >= toCents(limitOf1120S(table, 'scheduleM3').amount);
  const scheduleM1 = m1Of(table, f, small.small, m3);

  /* ---- K-1s ---- */
  const rows = await shareholdingHistory(fyo);
  const k1Lines = table.scheduleK.filter(
    (l) =>
      l.k1 &&
      l.kind !== 'listed' &&
      l.kind !== 'distributions' &&
      (f.k[l.line] ?? 0n) !== 0n
  );
  let k1: K1[] | null = null;
  let k1Note: string;
  const named = new Map<string, bigint>();
  let unnamed = 0n;
  for (const d of f.distributions)
    if (d.party) named.set(d.party, (named.get(d.party) ?? 0n) + d.amount);
    else unnamed += d.amount;
  let year: ReturnType<typeof shareDaysOver> | null = null;
  try {
    year = shareDaysOver(rows, fromDate, toDate);
    const allocated = new Map<string, Map<string, bigint>>();
    // The engine takes whole cents as a number (exact to 2^53).
    for (const l of k1Lines)
      allocated.set(
        l.line,
        new Map(
          [
            ...allocateByShareDays(rows, fromDate, toDate, Number(f.k[l.line])),
          ].map(([p, c]) => [p, BigInt(c)])
        )
      );
    // Every allocation checks the days; one with nothing to allocate too.
    if (!k1Lines.length) allocateByShareDays(rows, fromDate, toDate, 0);
    k1 = year.shareholders.map((sh) => ({
      shareholder: sh.party,
      shareDays: sh.shareDays,
      percent: sh.percent,
      boxes: k1Lines.map((l) => ({
        box: l.k1!,
        kLine: l.line,
        label: l.label,
        amount: fromCents(allocated.get(l.line)!.get(sh.party) ?? 0n),
      })),
      distributions: fromCents(named.get(sh.party) ?? 0n),
    }));
    k1Note =
      'Each box is the Schedule K line by share-days (per share, per day; the seller holds on the day of a sale): the boxes add up to the line exactly. Box 12 holds the cash contributions; its code (A at 60%, B at 30%) is the preparer’s. Box 16 code D is the shareholder’s own distributions.';
  } catch (e) {
    if (!(e instanceof ShareAllocationError)) throw e;
    k1Note =
      e.code === 'NO_SHAREHOLDERS'
        ? 'No shareholders are recorded for this year: the owner records them on the Shareholders page, under Lists; the K-1s come then.'
        : `${e.message} The K-1s come when every day of the year has its shareholders recorded.`;
  }
  const distributionsOut = f.distributions.map((d) => ({
    date: d.date,
    account: d.account,
    amount: fromCents(d.amount),
    kind: d.kind,
    party: d.party,
    referenceType: d.referenceType,
    referenceName: d.referenceName,
  }));
  for (const party of named.keys())
    if (k1 && !k1.some((x) => x.shareholder === party) && named.get(party))
      k1Note += ` ${party} received distributions but held no shares this year.`;

  /* ---- the checks ---- */
  const checks: Form1120SCheck[] = [];
  const codes = await shareholderPayrollCodes(fyo);
  let w2: Awaited<ReturnType<typeof usW2Totals>> | null = null;
  let w2Why = '';
  try {
    w2 = await usW2Totals(fyo, { year: table.year });
  } catch (e) {
    w2Why = e instanceof Error ? e.message : String(e);
  }
  const caution = `Distributions and other payments to a corporate officer must be treated as wages to the extent they are reasonable compensation (${table.instructions}, Line 7, Caution).`;
  for (const [party, paid] of [...named].sort((a, b) =>
    a[0].localeCompare(b[0])
  )) {
    if (paid <= 0n) continue;
    const code = codes.get(party);
    if (!code) {
      checks.push({
        check: 'no-wages',
        shareholder: party,
        status: 'unknown',
        amount: fromCents(paid),
        note: `${party} received ${formatOwnerAmount(
          paid
        )} in distributions; no payroll code is stated for them, so Pacioli can't tell whether they were paid wages. If they work in the business, the owner states their payroll code on the Shareholders page, under Lists; otherwise the preparer checks. ${caution}`,
        toState: { setting: 'shareholderPayrollCode', party },
      });
      continue;
    }
    if (!w2 || w2.employees === null) {
      checks.push({
        check: 'no-wages',
        shareholder: party,
        status: 'unknown',
        amount: fromCents(paid),
        note: `${party} (payroll code ${code}) received ${formatOwnerAmount(
          paid
        )} in distributions; ${
          !w2
            ? `their wages can’t be read: ${w2Why}`
            : w2.runs.length === 0
            ? `no payroll runs for ${table.year} are in the books, so their W-2 wages can’t be read`
            : 'the payroll runs keep no totals per employee (a choice on the payroll mapping), so their W-2 wages can’t be read'
        }. The preparer checks. ${caution}`,
      });
      continue;
    }
    const emp = w2.employees.find((e) => e.code === code);
    const wages = emp ? toCents(emp.boxes['1']) : 0n;
    if (wages === 0n)
      checks.push({
        check: 'no-wages',
        shareholder: party,
        status: 'flag',
        amount: fromCents(paid),
        note: `${party} (payroll code ${code}) received ${formatOwnerAmount(
          paid
        )} in distributions and no wages in ${
          table.year
        } (W-2 box 1). ${caution}`,
      });
  }
  const namedTotal = [...named.values()].reduce((t, v) => t + v, 0n);
  if (namedTotal > 0n && !k1)
    checks.push({
      check: 'out-of-proportion',
      shareholder: null,
      status: 'unknown',
      amount: fromCents(namedTotal),
      note: `The year's distributions to named shareholders are ${formatOwnerAmount(
        namedTotal
      )}; the year's shareholders aren't all recorded, so whether they follow the shares can't be told. ${k1Note}`,
    });
  if (namedTotal > 0n && year && k1) {
    const earlyAll = f.countedEarlier
      .filter((e) => e.party)
      .reduce((t, e) => t + e.amount, 0n);
    // "600.00 of A's and 200.00 of B's declarations, settled by payments
    // counted in an earlier year".
    const earlyBy = new Map<string, bigint>();
    for (const e of f.countedEarlier)
      if (e.party)
        earlyBy.set(e.party, (earlyBy.get(e.party) ?? 0n) + e.amount);
    const earlyRefs = new Set(
      f.countedEarlier
        .filter((e) => e.party)
        .flatMap((e) => e.paid.map((p) => p.referenceName))
    );
    const earlyMany = earlyBy.size > 1 || earlyRefs.size > 1;
    const earlyParts = [...earlyBy]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([who, amt]) => `${formatOwnerAmount(amt)} of ${who}'s`);
    const earlyWords = earlyParts.length
      ? `${
          earlyParts.length <= 1
            ? earlyParts.join('')
            : `${earlyParts.slice(0, -1).join(', ')} and ${
                earlyParts[earlyParts.length - 1]
              }`
        } declarations, settled by ${
          earlyMany ? 'payments' : 'a payment'
        } counted in an earlier year`
      : '';
    const tol = Number(limitOf1120S(table, 'proportion').amount);
    const parties = new Set([
      ...named.keys(),
      ...year.shareholders.map((x) => x.party),
    ]);
    for (const party of [...parties].sort()) {
      const paid = named.get(party) ?? 0n;
      const paidPct = Number(percentOf(paid, namedTotal));
      const early = f.countedEarlier
        .filter((e) => e.party === party)
        .reduce((t, e) => t + e.amount, 0n);
      const sharePct = Number(
        year.shareholders.find((x) => x.party === party)?.percent ?? '0'
      );
      if (Math.abs(paidPct - sharePct) > tol)
        checks.push({
          check: 'out-of-proportion',
          shareholder: party,
          status: 'flag',
          amount: fromCents(paid),
          note: `${party} received ${paidPct.toFixed(
            4
          )}% of the year's distributions to named shareholders and holds ${sharePct.toFixed(
            4
          )}% of its share-days: more than ${tol} percentage point${
            tol === 1 ? '' : 's'
          } apart. An S corporation has one class of stock, so distributions follow shares (IRC §1361(b)(1)(D)); the preparer checks.${
            // tools r175 (Product/UX words-r175 Q2): every flagged
            // shareholder, when the year has such amounts.
            earlyWords
              ? ` Not in these figures: ${earlyWords}; with ${
                  earlyMany ? 'them' : 'it'
                }, ${party} received ${Number(
                  percentOf(paid + early, namedTotal + earlyAll)
                ).toFixed(4)}%.`
              : ''
          }`,
        });
    }
  }
  if (aaa.beyond === null && aaa.distributions > 0n)
    checks.push({
      check: 'beyond-aaa',
      shareholder: null,
      status: 'unknown',
      amount: fromCents(aaa.distributions),
      note: `The year's distributions are ${formatOwnerAmount(
        aaa.distributions
      )}; the AAA at the year's start isn't known, so whether they are beyond it can't be told. ${
        opening.note
      }`,
    });
  else if (aaa.beyond !== null && aaa.beyond > 0n)
    checks.push({
      check: 'beyond-aaa',
      shareholder: null,
      status: 'flag',
      amount: fromCents(aaa.beyond),
      note: `The year's distributions (${formatOwnerAmount(
        aaa.distributions
      )}) are ${formatOwnerAmount(
        aaa.beyond
      )} beyond the AAA (Schedule M-2 line 7 takes ${formatOwnerAmount(
        aaa.lines['7']!
      )}; distributions reduce the AAA but not below zero). The rest comes from accumulated earnings and profits, if any (a dividend), or reduces stock basis: the preparer's (${
        table.instructions
      }, Schedule M-2).`,
    });

  /* ---- for the preparer ---- */
  const forThePreparer: {
    item: string;
    line: string;
    amount: string | null;
    note: string;
  }[] = [
    {
      item: 'lines-23a-28',
      line: '23a–28',
      amount: null,
      note: 'The taxes an S corporation itself may owe (excess net passive income, LIFO recapture, built-in gains), payments and any penalty: the preparer’s. Pacioli computes no tax.',
    },
    {
      item: 'm2-columns-b-d',
      line: 'M-2 (b)–(d)',
      amount: null,
      note: `Previously taxed income, accumulated earnings and profits (from C corporation years) and the other adjustments account (tax-exempt income and its expenses): the preparer’s.${
        (f.k['16a'] ?? 0n) !== 0n
          ? ` This year’s tax-exempt interest, ${formatOwnerAmount(
              f.k['16a'] ?? 0n
            )} (Schedule K line 16a), adds to column (d), never to the AAA.`
          : ''
      }`,
    },
  ];
  if (f.page1['2'] !== 0n)
    forThePreparer.push({
      item: 'form-1125-a',
      line: '2',
      amount: amt(f.page1['2']),
      note: `Cost of goods sold comes from Form 1125-A (${table.instructions}, Line 2); the books' figure is shown.`,
    });
  if (totalReceipts >= toCents(limitOf1120S(table, 'form1125E').amount))
    forThePreparer.push({
      item: 'form-1125-e',
      line: '7',
      amount: amt(f.page1['7']),
      note: `Total receipts are ${formatOwnerAmount(
        totalReceipts
      )}: Form 1125-E, Compensation of Officers (${
        limitOf1120S(table, 'form1125E').source
      }).`,
    });
  if (f.page1['14'] !== 0n || f.bookDep !== 0n)
    forThePreparer.push({
      item: 'form-4562',
      line: '14',
      amount: amt(f.page1['14']),
      note:
        f.taxDep !== undefined
          ? `Line 14 uses the tax figure ${f.taxSaid}, ${formatOwnerAmount(
              f.taxDep
            )}. Form 4562 itself is the preparer’s; section 179 goes on Schedule K line 11.`
          : // tools r157b (Product/UX r157 build S4-1).
            `Line 14 uses the books’ depreciation, ${formatOwnerAmount(
              f.bookDep
            )}. Give the tax figure to use it instead.`,
    });
  if (f.mealsTotal !== 0n)
    forThePreparer.push({
      item: 'meals-exceptions',
      line: '20',
      amount: fromCents(f.mealsTotal),
      note: `Meals at ${f.mealsPercent}%, the rest on line 16c. Exceptions aren't applied: the preparer's.`,
    });
  if ((f.sums.get(`${K_PREFIX}3a`) ?? 0n) !== 0n)
    forThePreparer.push({
      item: 'rental-real-estate',
      line: 'K 2/3a',
      amount: fromCents(f.sums.get(`${K_PREFIX}3a`) ?? 0n),
      note: 'Rents received are on line 3a. Rental real estate goes through Form 8825 to line 2 instead, and rental expenses on 3b: the preparer’s.',
    });
  if (f.k['8a'] !== 0n)
    forThePreparer.push({
      item: 'capital-gains',
      line: 'K 7/8a',
      amount: amt(f.k['8a']),
      note: 'Capital gains are on line 8a; a short-term part goes on line 7 (the books don’t hold holding periods), and Schedule D is the preparer’s.',
    });
  const property = f.distributions.filter((d) => d.kind === 'property');
  if (property.length)
    forThePreparer.push({
      item: 'property-distributions',
      line: 'K 16d',
      amount: fromCents(property.reduce((t, d) => t + d.amount, 0n)),
      note: `Distributions of property, given in the distribution's own entry or in payment of a payable it was declared to, are at the books' value here; line 16d takes the property's fair market value on the date of distribution, and an appreciated property's gain is recognized (${table.instructions}, Line 16d): the preparer's.`,
    });
  if (f.declaredUnpaid.length)
    forThePreparer.push({
      item: 'distributions-declared-not-paid',
      line: 'K 16d',
      amount: fromCents(f.declaredUnpaid.reduce((t, d) => t + d.amount, 0n)),
      note: `Distributions declared to a payable and not paid, in cash or property, by the year's end (paid oldest first for each shareholder): ${owedWords(
        f.declaredUnpaid
      )}. Not in this year's line 16d, on no K-1 and out of the AAA. Line 16d takes the distributions made in the year (${
        table.instructions
      }, Line 16d; IRC §1368(a)), so they count in the year they're paid: the preparer's.`,
    });
  // verifier-2 r154d S4-1: owed to a shareholder at the books' start on a
  // liability not named for distributions: never guessed, listed.
  const owedAtStart = await openingOwedToShareholders(
    fyo,
    chart,
    fromDate,
    new Set(rows.map((r) => r.party))
  );
  if (owedAtStart.length)
    forThePreparer.push({
      item: 'opening-owed-to-shareholders',
      line: 'K 16d, 16e',
      amount: fromCents(owedAtStart.reduce((t, o) => t + o.amount, 0n)),
      note: `Owed to shareholders when the books begin, on an account not named for distributions (${owedAtStart
        .map((o) => `${o.account}: ${o.party} ${formatOwnerAmount(o.amount)}`)
        .join(
          '; '
        )}). If it is a distribution declared before the books began, what of it is paid this year is this year's distribution (line 16d), which Pacioli doesn't read from this account; if it is a loan from the shareholder, its repayment is line 16e. The preparer's. An account named for distributions payable (such as "Distributions Payable") is read.`,
    });
  // tools r161 (Product/UX's ruling on verifier-2 r160 S4-2): a shareholder
  // paid more than was declared to them; it counts as theirs (16d, box 16
  // D), and the preparer sees it.
  const over = await paidOverDeclared(
    fyo,
    chart,
    { fromDate, toDate },
    new Set(rows.map((r) => r.party))
  );
  const overNamed = over.filter(
    (o): o is typeof over[number] & { party: string } => o.party !== null
  );
  const overNobody = over.filter((o) => o.party === null);
  // tools r161b (Product/UX r161 pair S2-1): the payments 16d counts beyond
  // what was declared (core2 r147's paidBeyond), oldest first, per
  // shareholder and payable; a balance's crossing only when there are none.
  const beyondOf = (party: string, payable: string) =>
    f.distributions
      .filter((d) => d.party === party && d.paidBeyond?.payable === payable)
      .sort(
        (x, y) =>
          x.date.localeCompare(y.date) ||
          x.referenceName.localeCompare(y.referenceName)
      );
  const listed = (xs: string[]) =>
    xs.length < 2
      ? xs.join('')
      : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
  const CORRECTED =
    "If a payment was meant for another shareholder, its row's name is corrected and this changes.";
  // core2 r150's account for a payment beyond with nothing declared.
  const hasDistAccount = distributionAccounts(chart).some(
    (n) =>
      /\b(dividends?|distributions?)\b/i.test(n) &&
      !DISTRIBUTIONS_PAYABLE_WORDS.test(n)
  );
  if (overNamed.length)
    forThePreparer.push({
      item: 'distributions-paid-over-declared',
      line: 'K 16d',
      amount: fromCents(overNamed.reduce((t, o) => t + o.amount, 0n)),
      note: overNamed
        .map((o) => {
          const head = `${o.party} was paid ${formatOwnerAmount(
            o.amount
          )} more than was declared to them`;
          const counts = `It counts as ${o.party}'s distribution here. ${CORRECTED}`;
          const cites = beyondOf(o.party, o.account);
          // tools r162 (Product/UX's S4 on core2 r149): one payment, all of
          // it what's flagged: named simply; otherwise what's still out of
          // each payment that went beyond what was declared by its day.
          if (
            cites.length === 1 &&
            cites[0].amount === o.amount &&
            o.paidIn?.get(cites[0].referenceName) === o.amount
          )
            return `${head} (${o.account}, ${cites[0].referenceName} on ${cites[0].date}). ${counts}`;
          // Product/UX words-r162 S3-1: the parts that add up to it.
          if (cites.length)
            return `${head} (${o.account}): ${listed(
              cites.map(
                (d) =>
                  `${formatOwnerAmount(d.amount)} of ${d.referenceName} on ${
                    d.date
                  }`
              )
            )}. ${counts}`;
          // Product/UX on verifier-2 r161b S4-1 (core2 r150 counts it on
          // the distributions account): with no such account, nothing
          // counts, and the item says so.
          if (o.at && !hasDistAccount)
            return `${o.party} was paid ${formatOwnerAmount(o.amount)} from ${
              o.account
            } (${o.at.referenceName}, ${
              o.at.date
            }), and nothing was declared on it. It's in no line here, because the books have no distributions account. If it was a distribution, your preparer counts it in line 16d for ${
              o.party
            }; if it wasn't, the entry is moved to the right account.`;
          if (o.at)
            return `${head} (${o.account}, ${o.at.referenceName} on ${o.at.date}). ${counts}`;
          return `${head} at the year's start (${o.account}): before this year, so not in this year's line 16d. ${CORRECTED}`;
        })
        .join(' '),
    });
  // Product/UX on core2 r146: beside it, what left a payable beyond every
  // declaration on it with no shareholder named: in no line.
  if (overNobody.length)
    forThePreparer.push({
      item: 'distributions-paid-over-declared-unnamed',
      line: 'K 16d',
      amount: fromCents(overNobody.reduce((t, o) => t + o.amount, 0n)),
      note: overNobody
        .map((o) =>
          o.at
            ? `${o.account} was paid ${formatOwnerAmount(
                o.amount
              )} more than was declared on it, with no shareholder named (${
                o.at.referenceName
              }, ${
                o.at.date
              }). It's in no line here. If it was a distribution, the row names the shareholder and it counts for them; if it wasn't, the entry is moved to the right account.`
            : `${o.account} was paid ${formatOwnerAmount(
                o.amount
              )} more than was declared on it, with no shareholder named, at the year's start: before this year, so in no line here. If it was a distribution, the row names the shareholder; if it wasn't, the entry is moved to the right account.`
        )
        .join(' '),
    });
  // Product/UX words-r162 (3), and their r164 S4 for the two items below:
  // where Schedule L shows a shareholder's debit now. With `move`, the loan
  // item's "the preparer moves it to line 7"; without, only where it is (an
  // advance stays; tax paid may be a distribution).
  const whereOnL = (account: string, move: boolean) => {
    const key = placeLAccount(chart, account, L_FIELD, lKeyOfLine)?.key;
    const l = key ? table.scheduleL.find((x) => x.keys?.includes(key)) : null;
    // Product/UX words-r165 S4-2: no nested brackets in a sentence.
    const label = l?.label.replace(/\s*\(attach statement\)$/i, '');
    return !l
      ? move
        ? 'Schedule L has no line for its account yet: the preparer puts it on line 7.'
        : 'Schedule L has no line for its account yet.'
      : l.line === '7'
      ? 'Schedule L shows it on line 7.'
      : move
      ? `Schedule L nets it in line ${l.line} (${label}): the preparer moves it to line 7.`
      : `Schedule L nets it in line ${l.line} (${label}) now.`;
  };
  // tools r162 (Product/UX's S3 on their r146b loan ruling): owed by a
  // shareholder on a shared shareholder account: a loan, listed.
  const debits = await shareholderLoans(
    fyo,
    chart,
    { fromDate, toDate },
    new Set(rows.map((r) => r.party))
  );
  const loans = debits.filter((d) => d.kind === 'loan');
  if (loans.length) {
    // Product/UX words-r162 (3): where Schedule L shows it, so "L 7" and
    // the balance sheet agree.
    const lineWords = (account: string) => whereOnL(account, true);
    const dist =
      distributionAccounts(chart).find((n) => /distribution/i.test(n)) ??
      distributionAccounts(chart)[0] ??
      'the distributions account';
    forThePreparer.push({
      item: 'shareholder-loans',
      line: 'L 7',
      amount: fromCents(loans.reduce((t, l) => t + l.amount, 0n)),
      note: loans
        .map(
          (l) =>
            `${l.party} owes ${formatOwnerAmount(l.amount)} on ${
              l.account
            } at the year's end (${
              l.at ? `advanced ${l.at}` : 'owed since before the year'
            }). It's read as a loan to the shareholder, not a distribution. ${lineWords(
              l.account
            )} If it was a distribution, the entry is moved to ${dist}, naming ${
              l.party
            }.`
        )
        .join(' '),
    });
  }
  // tools r164 (Product/UX r162 follow-ups, refinement 1): a shareholder
  // who is also a supplier or customer, in debit on a payable: what the
  // books know, no move.
  const roleDebits = debits.filter((d) => d.kind === 'role');
  if (roleDebits.length)
    forThePreparer.push({
      item: 'shareholder-payable-debit',
      line: 'L 7',
      amount: fromCents(roleDebits.reduce((t, d) => t + d.amount, 0n)),
      note: roleDebits
        .map((d) => {
          const both = d.roles.length > 1;
          const who = both
            ? 'a supplier and a customer'
            : d.roles[0] === 'supplier'
            ? 'a supplier'
            : 'a customer';
          const what = both
            ? 'what they supply or buy'
            : d.roles[0] === 'supplier'
            ? 'what they supply'
            : 'what they buy';
          return `${
            d.party
          }, also ${who} in these books, is ${formatOwnerAmount(
            d.amount
          )} in debit on ${d.account} (a payable) at the year's end (${
            d.at ? `since ${d.at}` : 'since before the year'
          }). If it's an advance for ${what}, it stays where it is; if it's a loan to them, it belongs on Schedule L line 7. ${whereOnL(
            d.account,
            false
          )} The preparer decides.`;
        })
        .join(' '),
    });
  // tools r164 (Product/UX r162 follow-ups, refinement 2): tax paid for a
  // shareholder: an item, no loan line and no 16d.
  const taxDebits = debits.filter((d) => d.kind === 'tax');
  if (taxDebits.length)
    forThePreparer.push({
      item: 'shareholder-tax-paid',
      // the preparer's choice: a distribution (16d) or a loan (L 7)
      line: 'K 16d or L 7',
      amount: fromCents(taxDebits.reduce((t, d) => t + d.amount, 0n)),
      note: taxDebits
        .map(
          (d) =>
            `${d.party} is ${formatOwnerAmount(d.amount)} in debit on ${
              d.account
            } (a tax account) at the year's end. Tax paid for a shareholder isn't the company's own tax: it's in no line of page 1 or Schedule K, and the preparer decides whether it's a distribution or a loan to them. ${whereOnL(
              d.account,
              false
            )}`
        )
        .join(' '),
    });
  const earlier = f.distributions.filter((d) => d.declaredBefore);
  if (earlier.length)
    forThePreparer.push({
      item: 'distributions-declared-before',
      line: 'K 16d',
      amount: fromCents(earlier.reduce((t, d) => t + d.amount, 0n)),
      note: `Distributions declared before this year and paid in it (${earlier
        .map(
          (d) =>
            `${d.party ? `${d.party} ` : ''}${formatOwnerAmount(
              d.amount
            )} paid ${d.date}${d.kind === 'property' ? ' in property' : ''}`
        )
        .join(
          '; '
        )}): in this year's line 16d, the K-1s and the AAA, since a distribution counts in the year it is made (${
        table.instructions
      }, Line 16d; IRC §1368(a)).`,
    });
  // tools r168 (Product/UX words-r168, and their r158 S3-1 on the 1120's
  // item): each payment beyond carried in and paid back this year, on M-2
  // column (a) line 3, naming the shareholder; what came back beyond it is
  // owed back to them, said before the preparer's sentence.
  {
    const { carriedIn, returned, overReturned, moves } = f.returns;
    const sumOf = (cs: { amount: bigint }[]) =>
      cs.reduce((t, c) => t + c.amount, 0n);
    const andList = (xs: string[]) =>
      xs.length <= 1
        ? xs.join('')
        : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
    const taxYearOfDay = (d: string) => returnYearOf(stated, d);
    for (const r of returned) {
      const from = carriedIn
        .filter(
          (c) =>
            c.account === r.account &&
            c.party === r.party &&
            r.of.some((o) => o.referenceName === c.referenceName)
        )
        .sort((x, y) => x.date.localeCompare(y.date));
      const carried = sumOf(from);
      const years = [...new Set(from.map((c) => taxYearOfDay(c.date)))];
      const over = sumOf(
        overReturned.filter(
          (o) =>
            o.account === r.account &&
            o.party === r.party &&
            o.referenceName === r.referenceName
        )
      );
      const whole = r.amount === carried;
      const yearsWords = andList(years.map(String));
      const refsWords = andList([...new Set(from.map((c) => c.referenceName))]);
      // tools r171 (Product/UX answer-r159-q5b, the Form 1120's core2
      // r160): when a declaration in the year, or an earlier return, took
      // part of the same payments, one sentence in date order (core2
      // r160b's returnEvents) says where each part went.
      const events = returnEvents(moves, returned, from, r);
      const withMore = over ? `, with ${formatOwnerAmount(over)} more` : '';
      const parts = events.map((e, n) => {
        const what =
          n === 0
            ? formatOwnerAmount(e.amount)
            : e.amount === e.before
            ? `the other ${formatOwnerAmount(e.before)}`
            : `${formatOwnerAmount(e.amount)} of the other ${formatOwnerAmount(
                e.before
              )}`;
        return `${what} was ${e.verb} on ${e.date} (${e.referenceName})${
          e.self ? withMore : ''
        }`;
      });
      const happened =
        events.length > 1
          ? `Of the ${formatOwnerAmount(carried)} paid to ${
              r.party
            } in ${yearsWords} beyond what was declared (${refsWords}), ${
              parts.length === 2
                ? `${parts[0]}, and ${parts[1]}`
                : // tools r171c (verifier-2 r171b S4-1; Product/UX's words-r171b
                  // S4, as core2 r161 on the 1120): three or more read
                  // "A, B and C", as the app's other lists do.
                  `${parts.slice(0, -1).join(', ')} and ${
                    parts[parts.length - 1]
                  }`
            }.`
          : null;
      forThePreparer.push({
        item: 'distribution-returned',
        line: 'M-2 (a) 3',
        amount: fromCents(r.amount),
        note: `${
          happened ??
          `${
            whole ? 'The' : `${formatOwnerAmount(r.amount)} of the`
          } ${formatOwnerAmount(carried)} paid to ${
            r.party
          } in ${yearsWords} beyond what was declared (${refsWords}) was returned on ${
            r.date
          } (${r.referenceName})${withMore}.`
        } ${andList(years.map((y) => `${y}'s`))} line 16d counted ${
          happened || over ? `the ${formatOwnerAmount(r.amount)}` : 'it'
        } as a distribution, so it's added back here, on Schedule M-2 line 3 (other additions).${
          over
            ? ` The other ${formatOwnerAmount(
                over
              )} is owed back to them (a credit on ${
                r.account
              }), not on line 3.`
            : ''
        } How the repayment is treated, for the AAA and for the shareholder, is the preparer's.`,
      });
    }
  }
  // tools r171b (Product/UX answer-r171, S3): a return of a payment made
  // while the company was a C corporation: not on line 3 (r171), but said,
  // since it bears on accumulated E&P and on the shareholder's dividend.
  for (const r of f.returns.cYear) {
    const andList = (xs: string[]) =>
      xs.length <= 1
        ? xs.join('')
        : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
    const paid = [...r.of].sort((x, y) => x.date.localeCompare(y.date));
    const paidTotal = f.returns.carriedIn
      .filter(
        (c) =>
          c.account === r.account &&
          c.party === r.party &&
          paid.some((o) => o.referenceName === c.referenceName)
      )
      .reduce((t, c) => t + c.amount, 0n);
    const whole = r.amount === paidTotal;
    // The owed-back part goes with this item only when no S-year part of
    // the same return has its own line 3 item.
    const sItem = f.returns.returned.some(
      (x) =>
        x.account === r.account &&
        x.party === r.party &&
        x.referenceName === r.referenceName
    );
    const over = sItem
      ? 0n
      : f.returns.overReturned
          .filter(
            (o) =>
              o.account === r.account &&
              o.party === r.party &&
              o.referenceName === r.referenceName
          )
          .reduce((t, o) => t + o.amount, 0n);
    const lines = [
      ...new Set(paid.map((o) => (o.kind === 'property' ? '5c' : '5a'))),
    ].sort();
    forThePreparer.push({
      item: 'c-year-dividend-returned',
      line: 'M-2 (c)',
      amount: fromCents(r.amount),
      note: `${r.party} returned ${formatOwnerAmount(r.amount)} on ${r.date} (${
        r.referenceName
      }) of ${
        whole ? 'a payment' : `a ${formatOwnerAmount(paidTotal)} payment`
      } made on ${andList([...new Set(paid.map((o) => o.date))])} (${andList([
        ...new Set(paid.map((o) => o.referenceName)),
      ])}) beyond what was declared, while the company was a C corporation. That year's Form 1120 counted it as a dividend (Schedule M-2 line ${andList(
        lines
      )}). It never entered the AAA, so it isn't on line 3.${
        // tools r171c (Product/UX r171b S4): said once, above.
        over
          ? ` The other ${formatOwnerAmount(
              over
            )} is owed back to them (a credit on ${r.account}).`
          : ''
      } Its effect on accumulated earnings and profits (column (c)) and for the shareholder is the preparer's.`,
    });
  }
  // tools r175 (milestone-verify v0.4.14 fork B S3; words-r175): a
  // declaration settled by payments already counted in an earlier year is
  // in neither 16d nor a K-1: said, as the Form 1120's "not counted again".
  {
    const andList = (xs: string[]) =>
      xs.length <= 1
        ? xs.join('')
        : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
    const taxYearOfDay = (d: string) => returnYearOf(stated, d);
    for (const e of f.countedEarlier) {
      const who = e.party ? `${e.party}: ` : '';
      const dates = andList([...new Set(e.paid.map((p) => p.date))]);
      const refs = andList([...new Set(e.paid.map((p) => p.referenceName))]);
      const several = new Set(e.paid.map((p) => p.referenceName)).size > 1;
      const years = [...new Set(e.paid.map((p) => taxYearOfDay(p.date)))];
      const lines = [
        ...new Set(e.paid.map((p) => (p.kind === 'property' ? '5c' : '5a'))),
      ].sort();
      forThePreparer.push({
        item: 'distribution-counted-earlier',
        line: 'K 16d',
        // Product/UX words-r175 S3: the sheet prints an amount after its
        // place; this one is exactly what isn't on line 16d.
        amount: null,
        note: e.cYear
          ? `${who}${formatOwnerAmount(e.amount)} of what was declared on ${
              e.date
            } (${e.referenceName}) was settled by ${
              several ? 'payments' : 'a payment'
            } made on ${dates} (${refs}), beyond what had been declared then, while the company was a C corporation. ${
              years.length > 1 ? "Those years' Forms" : "That year's Form"
            } 1120 counted it as a dividend (Schedule M-2, line ${andList(
              lines
            )}), so it isn't in this year's line 16d or on ${
              e.party ? 'their' : 'a'
            } K-1 (box 16, code D), and it never entered the AAA. Its effect on accumulated earnings and profits (column (c)) and for the shareholder is the preparer's.`
          : `${who}${formatOwnerAmount(e.amount)} of what was declared on ${
              e.date
            } (${
              e.referenceName
            }) was paid on ${dates} (${refs}) and counted in the ${andList(
              years.map(String)
            )} ${
              years.length > 1 ? "returns'" : "return's"
            } line 16d: not counted again.`,
      });
    }
  }
  if (f.stockMoves.length)
    forThePreparer.push({
      item: 'stock-movements',
      line: 'K 16d',
      amount: fromCents(f.stockMoves.reduce((t, d) => t + d.amount, 0n)),
      note: 'Retained earnings moved to or from stock accounts are not counted as distributions: the preparer confirms.',
    });
  if (unnamed !== 0n)
    forThePreparer.push({
      item: 'distributions-not-named',
      line: 'K 16d',
      amount: fromCents(unnamed),
      note: 'Distributions with no shareholder on the ledger row: in line 16d, on no K-1 (box 16 code D) and out of the proportion check. Name the shareholder on the entry’s distributions line: a shareholder holding shares on the entry’s day.',
    });
  if (aaa.netNegativeAdjustment && opening.amount !== null)
    forThePreparer.push({
      item: 'net-negative-adjustment',
      line: 'M-2 (a) 7',
      amount: aaa.lines['7'] === null ? null : fromCents(aaa.lines['7']),
      note: 'The year’s reductions exceed its additions: distributions are figured on the AAA before that net negative adjustment (line 7 here). The preparer confirms.',
    });
  if (year && year.stretches.length > 1)
    forThePreparer.push({
      item: 'section-1377a2-election',
      line: 'K-1',
      amount: null,
      note: 'Shares changed hands in the year. The K-1s are per share, per day; closing the books on a shareholder’s termination (section 1377(a)(2)) needs every affected shareholder’s consent: the preparer’s.',
    });
  if (fy.months !== 12)
    forThePreparer.push({
      item: 'short-tax-year',
      line: 'top of page 1',
      amount: null,
      note: `This tax year is ${fy.months} months (${fromDate} to ${toDate}), not 12: the preparer decides how it's filed.`,
    });

  const complete = f.unmapped.length === 0;
  return {
    status: 'preview' as const,
    complete,
    statusNote: complete
      ? FORM_1120S_PREVIEW_NOTE
      : `${FORM_1120S_PREVIEW_NOTE} Not final: ${f.unmapped.length} account${
          f.unmapped.length === 1 ? ' is' : 's are'
        } on no line.`,
    taxYear: String(table.year),
    fromDate,
    toDate,
    months: fy.months,
    currency,
    taxDepreciation: f.taxDep === undefined ? null : fromCents(f.taxDep),
    taxDepreciationFrom,
    source: {
      form: table.form,
      instructions: table.instructions,
      k1Instructions: table.k1Instructions,
      checkedOn: table.checkedOn,
    },
    page1,
    meals: {
      line: '20',
      total: fromCents(f.mealsTotal),
      percent: f.mealsPercent,
      deductible: fromCents(f.mealsDeductible),
      notDeductible: fromCents(f.mealsTotal - f.mealsDeductible),
    },
    scheduleK,
    tie: {
      netIncomePerBooks: fromCents(f.netIncome),
      line18: amt(f.k['18']),
      differences,
      ties: f.netIncome + diffSum === f.k['18'],
      difference: fromCents(f.k['18'] - f.netIncome - diffSum),
      note: complete
        ? 'Schedule K line 18 is the net income per books plus each difference named.'
        : 'Line 18 leaves out the unmapped accounts; it is final once each is on a line.',
    },
    outside: byName(f.outside),
    unmapped: byName(f.unmapped),
    scheduleL: {
      lines: lLines,
      unmapped: byName(lUnmapped),
      tie: {
        totalAssets: {
          beginning: fromCents(totalAssets.beginning),
          end: fromCents(totalAssets.end),
        },
        line15: {
          beginning: fromCents(assets.beginning),
          end: fromCents(assets.end),
        },
        line27: {
          beginning: fromCents(claims.beginning),
          end: fromCents(claims.end),
        },
        ties: lTies,
        note: 'Schedule L is the books’ balance sheet: line 15 is its total assets, and line 27 equals line 15. Income and expense not yet closed, and Shareholder Distributions, are in retained earnings (line 24).',
      },
    },
    scheduleM1,
    scheduleM2: {
      lines: m2,
      opening: {
        amount: opening.amount === null ? null : fromCents(opening.amount),
        by: opening.by,
        note: opening.note,
        ...(opening.toState ? { toState: opening.toState } : {}),
        // #143 (task set4): each year rolled, with its line 14's depreciation.
        ...(opening.rolledFrom ? { rolledFrom: opening.rolledFrom } : {}),
      },
      distributions: distributionsOut,
      note: 'Column (a), the accumulated adjustments account: line 1 is the previous year’s line 8. Line 3 is the separately stated income (Schedule K 2–10); line 5 their losses, the separately stated deductions (11–12e) and the nondeductible expenses (16c), as the instructions’ example reads. When the reductions exceed the additions (a net negative adjustment), distributions are figured on the AAA before it. Distributions reduce it but not below zero; it may be negative at the year’s end. Columns (b)–(d) are the preparer’s.',
    },
    schedules: {
      smallCorporation: { ...small, question11: small.small },
      L: small.small ? ('notRequired' as const) : ('required' as const),
      M1: scheduleM1.state,
      M2: 'required' as const,
      M3: m3 ? ('required' as const) : ('notRequired' as const),
      note: small.small
        ? `Total receipts and total assets at the year's end are both less than ${formatOwnerAmount(
            small.limit
          )}: Schedule B question 11 is Yes, and Schedules L and M-1 aren't required (shown anyway).`
        : m3
        ? 'Schedule L is required, and Schedule M-3 (Form 1120-S) instead of M-1; Pacioli doesn’t build M-3.'
        : 'Schedules L and M-1 are required.',
      limits: table.limits.map((l) => ({
        id: l.id,
        when: l.when,
        amount: l.amount,
        source: l.source,
        checkedOn: l.checkedOn,
      })),
    },
    k1,
    k1Note,
    checks,
    forThePreparer,
  };
}

export type Form1120SSummary = Awaited<ReturnType<typeof form1120SSummary>>;

/**
 * The summary for a preparer: the preview line first, then each section
 * under its own header row (Product/UX r153 S4-1): the first cell names the
 * section, the rest the columns.
 */
export function form1120SCsv(r: Form1120SSummary): string {
  const nums = (xs: { account: string; accountNumber: string | null }[]) =>
    xs.map((a) => a.accountNumber ?? a.account).join('; ');
  const lineRow = (section: string, l: LineOut) =>
    csvLine([
      section,
      l.line,
      l.label,
      l.amount ?? '',
      section === 'page1' && l.line === '14' && r.taxDepreciation !== null
        ? 'given (Form 4562)'
        : nums(l.accounts),
      l.note ?? '',
    ]);
  return `${[
    csvLine(['key', 'value', 'source', 'note']),
    csvLine(['status', r.statusNote]),
    csvLine(['taxYear', r.taxYear]),
    csvLine(['fromDate', r.fromDate]),
    csvLine(['toDate', r.toDate]),
    csvLine(['currency', r.currency]),
    csvLine(['form', r.source.form, '', `checked ${r.source.checkedOn}`]),
    csvLine(['instructions', r.source.instructions]),
    // tools r157 (Product/UX words-r140 S3-1): which depreciation line 14 uses.
    csvLine([
      'taxDepreciation',
      r.taxDepreciation ?? '',
      '',
      r.taxDepreciationFrom.from === 'none'
        ? 'not given or saved: line 14 is the books’ depreciation'
        : `${
            r.taxDepreciationFrom.from === 'saved'
              ? `saved by the owner (${
                  r.taxDepreciationFrom.saved?.source ?? ''
                })`
              : 'given'
          }: line 14 is this figure; Schedule M-1 reconciles the books’`,
    ]),
    csvLine(['page1', 'line', 'label', 'amount', 'accounts', 'note']),
    ...r.page1.map((l) => lineRow('page1', l)),
    csvLine(['scheduleK', 'line', 'label', 'amount', 'accounts', 'note']),
    ...r.scheduleK.map((l) => lineRow('scheduleK', l)),
    csvLine([
      'tie',
      'net income per books',
      'Schedule K line 18',
      'not explained',
      'ties',
    ]),
    csvLine([
      'tie',
      r.tie.netIncomePerBooks,
      r.tie.line18,
      r.tie.difference,
      r.tie.ties ? 'yes' : 'no',
    ]),
    csvLine(['difference', 'kind', 'account', 'amount', 'why']),
    ...r.tie.differences.map((d) =>
      csvLine(['difference', d.kind, d.account ?? '', d.amount, d.why])
    ),
    csvLine(['unmapped', 'account number', 'account', 'amount', 'root type']),
    ...r.unmapped.map((x) =>
      csvLine([
        'unmapped',
        x.accountNumber ?? '',
        x.account,
        x.amount,
        x.rootType,
      ])
    ),
    csvLine([
      'scheduleL',
      'line',
      'label',
      'beginning',
      'end',
      'net beginning',
      'net end',
      'accounts',
    ]),
    ...r.scheduleL.lines.map((l) =>
      csvLine([
        'scheduleL',
        l.line,
        l.label,
        l.beginning,
        l.end,
        l.net?.beginning ?? '',
        l.net?.end ?? '',
        nums(l.accounts),
      ])
    ),
    // tools r154: M-1, each part under its own header row; the items in
    // words (no key names in the CSV, Product/UX r153 S4-4).
    csvLine(['scheduleM1', 'line', 'label', 'amount', 'note']),
    ...r.scheduleM1.lines.map((l) =>
      csvLine(['scheduleM1', l.line, l.label, l.amount ?? '', l.note ?? ''])
    ),
    csvLine(['scheduleM1-item', 'line', 'amount', 'accounts', 'what it is']),
    ...r.scheduleM1.items.map((x) =>
      csvLine(['scheduleM1-item', x.line, x.amount, nums(x.accounts), x.rule])
    ),
    csvLine([
      'scheduleM1-tie',
      'line 8',
      'Schedule K line 18',
      'difference',
      'ties',
    ]),
    csvLine([
      'scheduleM1-tie',
      r.scheduleM1.tie.line8,
      r.scheduleM1.tie.line18,
      r.scheduleM1.tie.difference,
      r.scheduleM1.tie.ties ? 'yes' : 'no',
    ]),
    csvLine(['scheduleM2-a', 'line', 'label', 'AAA, column (a)']),
    ...r.scheduleM2.lines.map((l) =>
      csvLine(['scheduleM2-a', l.line, l.label, l.aaa ?? ''])
    ),
    csvLine(['aaa-opening', 'amount', 'by', 'note']),
    csvLine([
      'aaa-opening',
      r.scheduleM2.opening.amount ?? '',
      r.scheduleM2.opening.by,
      r.scheduleM2.opening.note,
    ]),
    csvLine(['k1', 'shareholder', 'share-days', 'percent']),
    ...(r.k1 ?? []).map((x) =>
      csvLine(['k1', x.shareholder, x.shareDays, `${x.percent}%`])
    ),
    csvLine(['k1-box', 'shareholder', 'box', 'amount', 'label']),
    ...(r.k1 ?? []).flatMap((x) => [
      ...x.boxes.map((b) =>
        csvLine(['k1-box', x.shareholder, b.box, b.amount, b.label])
      ),
      csvLine([
        'k1-box',
        x.shareholder,
        '16 D',
        x.distributions,
        'Distributions',
      ]),
    ]),
    csvLine(['k1-note', r.k1Note]),
    csvLine(['check', 'check', 'shareholder', 'status', 'amount', 'note']),
    ...r.checks.map((c) =>
      csvLine([
        'check',
        c.check,
        c.shareholder ?? '',
        c.status,
        c.amount ?? '',
        c.note,
      ])
    ),
    csvLine([
      'schedules',
      'Schedule L',
      'Schedule M-1',
      'Schedule M-2',
      'note',
    ]),
    csvLine([
      'schedules',
      r.schedules.L,
      r.schedules.M1,
      r.schedules.M2,
      r.schedules.note,
    ]),
    csvLine(['preparer', 'item', 'line', 'amount', 'note']),
    ...r.forThePreparer.map((x) =>
      csvLine(['preparer', x.item, x.line, x.amount ?? '', x.note])
    ),
  ].join('\n')}\n`;
}

export const getForm1120SSummary: ReadTool = {
  name: 'get_form_1120s_summary',
  kind: 'read',
  description: `United States S corporations (#101, preview): a tax year's books on Form 1120-S, U.S. Income Tax Return for an S Corporation. Only for a US company that is an S corporation (organization type "${S_CORP}") on every day of the tax year (BUSINESS_RULE_VIOLATION, details.reason FORM_1120S_NOT_AN_S_CORPORATION, otherwise, naming the day it becomes one in details.sCorporationFrom: an election starts a tax year), and only for a tax year in Pacioli's dated table (2025, from the IRS's 2025 form and instructions; VALIDATION_ERROR on taxYear otherwise, and for a year the IRS hasn't posted). \`taxYear\` is the calendar year, or the fiscal year that begins in it. \`page1\`: lines 1a to 28 as printed: trade or business items only, totals 1c, 3, 6, 21 and **22 (ordinary business income)** worked out, 23a–28 listed (amount null: the preparer's; no tax is computed). An account goes on the line the company set (set_account_form_1120s_line, or a group's) or its default by type, Standard name or words; \`by\` says which. \`scheduleK\`: line 1 is line 22; interest (4), dividends (5a), royalties (6), rents (3a/3c), capital gains (8a) and cash charitable contributions (12a) are stated separately there, never on page 1; tax-exempt interest is 16a, in neither line 18 nor the AAA; fines, penalties, entertainment and the meals not deductible (line 20 holds 50%) are nondeductible expenses (16c); 16d is the year's distributions made (debits to retained-earnings accounts such as Shareholder Distributions against cash or property; one declared to a payable is the kind of what paid it, matched to its own shareholder's payable rows and settlements first; the part still owed at the year's end is not this year's: listed as distributions-declared-not-paid; one owed at the year's start and paid in it is this year's: listed as distributions-declared-before); 18 the income reconciliation; lines the books don't hold are listed (null). \`outside\`: accounts on neither (federal income tax, the books' gain or loss on an asset sale, or the company's choice), each with its why. \`unmapped\`: on no line, never guessed; \`complete\` false while any. \`tie\`: line 18 against the net income per books, each difference named. \`scheduleM1\`: lines 1–8 as printed from the books' book-to-tax items (\`items\`, each with its line, accounts and rule; shared with Form 1120's M-1): 1 net income per books; 3 expenses in the books not on Schedule K lines 1–12e and 16f (3b the meals not deducted and entertainment; fines, federal income tax, the books' asset-sale loss and accounts set outside itemized); 5 income in the books not on K lines 1–10 (5a tax-exempt interest; the books' asset-sale gain itemized); 2, 3a, 6, 6a listed for the preparer (amount null: income or deductions the books don't have, tax depreciation), counted as 0, unless a tax depreciation is given (\`taxDepreciation\`) or saved by the owner for the year (#143) (3a, 6a and 6 then figures: the books' depreciation against it; line 14 is it; \`taxDepreciationFrom\` {from: argument, saved or none; saved: the owner's figure, also when an argument overrides it; note} says which; only the owner saves it, never the agent); \`tie\` line 8 against Schedule K line 18; \`state\` notRequired, required or M3Instead (total assets of 10,000,000 or more: Schedule M-3, which Pacioli doesn't build). \`scheduleL\`: the books' balance sheet at the year's start and end (lines 1–27; the equity lines are the 1120-S's own: 22 capital stock, 23 paid-in capital, 24 retained earnings, 25 adjustments, 26 treasury stock). \`scheduleM2\`: column (a), the AAA: line 1 is the previous year's line 8, as the owner stated it (sCorpOpeningAAA on the approver surface), else Pacioli's own figure for that year (its line 14 with that year's saved tax depreciation, else the books'; \`opening.rolledFrom\` lists each year rolled and which it used), else zero in the first year as an S corporation, else unknown (null; \`opening.note\` says what to state and \`opening.toState\` names the setting and fiscalYear); distributions reduce it but not below zero; columns (b)–(d) are the preparer's (null). \`k1\`: each shareholder's Schedule K-1: \`shareDays\`, \`percent\`, each box (1 = line 22, and the separately stated lines) by share-days, adding up to the line exactly, and box 16 code D, their own distributions (the shareholder named on the distribution line, else the one party the entry's other lines name); null with \`k1Note\` when the year's shareholders aren't all recorded. \`checks\`, listed, never refused: no-wages (a shareholder with distributions and no W-2 wages for their stated payroll code; "unknown" without a code, payroll runs or employee totals; \`toState\` names shareholderPayrollCode when the code is missing), out-of-proportion (distributions vs share-days, over 1 percentage point), beyond-aaa. \`schedules\`: Schedule B question 11 (total receipts and assets both under 250,000: L and M-1 not required) and M-3. \`forThePreparer\`: listed, never decided. Amounts are decimal strings in dollars. ${FORM_1120S_PREVIEW_NOTE} format "csv": the summary as rows, the preview line first.`,
  input: summaryInput,
  async run(ctx, args: SummaryInput) {
    const r = await form1120SSummary(ctx, args);
    if (args.format !== 'csv') return r;
    return {
      status: r.status,
      statusNote: r.statusNote,
      taxYear: r.taxYear,
      csv: form1120SCsv(r),
    };
  },
};

/* ------------------------------------------------------------------ */
/* set_account_form_1120s_line                                         */
/* ------------------------------------------------------------------ */

/** Schedule L's lines as the 1120-S numbers them, with their keys. */
const latest1120S = () => FORM_1120S_YEARS[FORM_1120S_YEARS.length - 1];
const L_LINE_VALUES_1120S = latest1120S()
  .scheduleL.filter((l) => l.keys)
  .map((l) => `L${l.line}`);

/** The 1120 number a key is stored as in `Account.scheduleLLine` (shared). */
function scheduleLLineOfKey(key: LKey): string | undefined {
  const y = FORM_1120_YEARS[FORM_1120_YEARS.length - 1];
  return y.scheduleL.find((l) => l.keys?.includes(key))?.line;
}

const setInput = s.object({
  ...writeFields,
  account: s.string({
    max: 200,
    description: 'The account or group, by name or code.',
  }),
  line: s.nullable(
    s.enum([
      ...FORM_1120S_LINE_VALUES,
      ...L_LINE_VALUES_1120S,
    ] as unknown as readonly [string, ...string[]]),
    'The Form 1120-S line. An income or expense account: a page-1 line (income 1a, 1b, 4, 5; expense 2, 7–20), a Schedule K line for an item stated separately ("K4" interest, "K5a" dividends, "K6" royalties, "K3a" rents, "K8a" capital gains, "K12a" cash charity, "K16c" nondeductible), "meals" (line 20 at the year’s share) or "outside". A balance-sheet account: its Schedule L line as the 1120-S numbers it, prefixed "L" ("L1"–"L14" assets, "L16"–"L21" liabilities, "L22"–"L26" equity), kept in Account.scheduleLLine shared with Form 1120. null: the default again. A group’s line applies to its sub-accounts that have none.'
  ),
});

interface Who {
  idempotencyKey: string;
  agentId: string;
  reason: string;
}

const isPL = (rootType: string) =>
  rootType === 'Income' || rootType === 'Expense';

/** Where an account goes on the latest 1120-S, and by what. */
async function lineState(fyo: Fyo, name: string) {
  const chart: CorpChart = await corpChart(fyo, [PAGE1_FIELD, L_FIELD]);
  const a = chart.get(name);
  const y = latest1120S();
  if (!a) return { own: null, line: null, by: null };
  if (isPL(a.rootType)) {
    const p = placeAccount(chart, name, PAGE1_FIELD, page1KeyOf(y));
    const where = !p || p.key === 'outside' ? null : y.places[p.key];
    return {
      own: a.own[PAGE1_FIELD] || null,
      line: !p
        ? null
        : p.key === 'outside' || (where && 'outside' in where)
        ? OUTSIDE
        : p.key === 'meals'
        ? MEALS
        : where && 'schedule' in where
        ? `${K_PREFIX}${where.line}`
        : (where as { line: string }).line,
      by: p?.by ?? null,
    };
  }
  const p = placeLAccount(chart, name, L_FIELD, lKeyOfLine);
  const l = p ? y.scheduleL.find((x) => x.keys?.includes(p.key)) : undefined;
  // Product/UX r153 S4-2: the own setting in the 1120-S's numbering; the
  // shared stored value (Form 1120's numbering) beside it.
  const stored = a.own[L_FIELD] || null;
  const ownKey = stored ? lKeyOfLine(stored) : undefined;
  const ownLine = ownKey
    ? y.scheduleL.find((x) => x.keys?.includes(ownKey))
    : undefined;
  return {
    own: ownLine ? `L${ownLine.line}` : stored,
    storedScheduleLLine: stored,
    line: l ? `L${l.line}` : null,
    by: p?.by ?? null,
  };
}

async function assertSCorpNow(fyo: Fyo) {
  const country = await companyCountryCode(fyo);
  const type = await storedOrganizationType(fyo);
  if (country === 'us' && type === S_CORP) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `Form 1120-S lines are set for a US S corporation; this company is ${
      country === 'us' ? typeWords(type) : 'not a US company'
    }. A C corporation sets its lines with set_account_form_1120_line.`,
    {
      reason: 'FORM_1120S_NOT_AN_S_CORPORATION',
      organizationType: type,
      countryCode: country,
    }
  );
}

export const setAccountForm1120SLineTool: WriteTool = {
  name: 'set_account_form_1120s_line',
  kind: 'write',
  description:
    '#101 (US S corporations, preview): the Form 1120-S line of an account or group, for get_form_1120s_summary. An income or expense account takes a page-1 line, a Schedule K line ("K4", "K12a", …), "meals" or "outside" (Account.form1120sLine); a balance-sheet account takes a Schedule L line as the 1120-S numbers it ("L1"–"L26"), kept in Account.scheduleLLine, shared with Form 1120 (by meaning: 1120-S L24, retained earnings, is the 1120\'s 25). Master data: a recorded configuration change, no approval, posts nothing. Only for a US S corporation (BUSINESS_RULE_VIOLATION, FORM_1120S_NOT_AN_S_CORPORATION). A line of the wrong kind for the account: VALIDATION_ERROR on line. The same setting again: changed false, no record. Leaves an AuditRecord (AccountForm1120SLineChanged). Returns the account, before and after (own setting, the line it goes on, and by what) and the auditRecord.',
  input: setInput,
  async run(ctx, input: InferShape<typeof setInput.shape> & Who, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === ACCOUNT &&
      (await fyo.db.exists(ACCOUNT, call.reference.name))
    ) {
      const auditRecord = configAuditName(call.key, call.reference.name);
      const changed = await fyo.db.exists(
        ModelNameEnum.AuditRecord,
        auditRecord
      );
      const now = await lineState(fyo, call.reference.name);
      return {
        result: {
          account: call.reference.name,
          before: now,
          after: now,
          changed,
          auditRecord: changed ? auditRecord : null,
        },
        reference: call.reference,
      };
    }
    await assertSCorpNow(fyo);
    const account = await findChartAccount(fyo, input.account, 'account');
    const asked = input.line ?? '';
    const pl = isPL(account.rootType);
    const field = pl ? PAGE1_FIELD : L_FIELD;
    let stored = asked;
    if (asked) {
      if (pl) {
        if (asked.startsWith('L') && L_LINE_VALUES_1120S.includes(asked))
          throw fieldError(
            'line',
            `"${account.name}" is ${account.rootType}: it takes a page-1 line, a Schedule K line, "meals" or "outside"; ${asked} is a Schedule L line`
          );
        const key =
          asked === OUTSIDE ? undefined : keyOf1120SLine(latest1120S(), asked);
        if (key && rootOfCorpKey(key) !== account.rootType)
          throw fieldError(
            'line',
            `${
              asked.startsWith(K_PREFIX)
                ? `Schedule K line ${asked.slice(1)}`
                : `line ${asked}`
            } takes ${
              rootOfCorpKey(key) === 'Income' ? 'income' : 'expense'
            } accounts; "${account.name}" is ${account.rootType}`
          );
      } else {
        const l = asked.startsWith('L')
          ? latest1120S().scheduleL.find(
              (x) => `L${x.line}` === asked && x.keys
            )
          : undefined;
        if (!l)
          throw fieldError(
            'line',
            `"${account.name}" is ${account.rootType}: it takes a Schedule L line, "L1"–"L26"; ${asked} is not one`
          );
        const key = l.keys![l.keys!.length - 1];
        const side =
          account.rootType === 'Asset'
            ? 'asset'
            : account.rootType === 'Liability'
            ? 'liability'
            : 'equity';
        if (sideOfLKey(key) !== side)
          throw fieldError(
            'line',
            `Schedule L line ${l.line} is for ${
              sideOfLKey(key) === 'asset'
                ? 'assets'
                : sideOfLKey(key) === 'liability'
                ? 'liabilities'
                : 'equity'
            }; "${account.name}" is ${account.rootType}`
          );
        stored = scheduleLLineOfKey(key) ?? '';
      }
    }
    const reference = { schemaName: ACCOUNT, name: account.name };
    const before = await lineState(fyo, account.name);
    const storedNow =
      'storedScheduleLLine' in before ? before.storedScheduleLLine : before.own;
    if ((storedNow ?? '') === stored)
      return {
        result: {
          account: account.name,
          before,
          after: before,
          changed: false,
          auditRecord: null,
        },
        reference,
      };
    const auditRecord = await withDbTransaction(fyo, async () => {
      const doc = await fyo.doc.getDoc(ACCOUNT, account.name, {
        skipDocumentCache: true,
      });
      await doc.setAndSync(field, stored);
      const record = await recordConfigAudit(fyo, {
        tool: 'set_account_form_1120s_line',
        kind: 'AccountForm1120SLineChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: ACCOUNT,
        targetName: account.name,
        before,
        after: await lineState(fyo, account.name),
      });
      await call.attach(ACCOUNT, account.name);
      return record;
    });
    return {
      result: {
        account: account.name,
        before,
        after: await lineState(fyo, account.name),
        changed: true,
        auditRecord,
      },
      reference,
    };
  },
};
