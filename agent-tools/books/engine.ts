/**
 * #108 part 3 (lead core2-task r122): the accounting books engine. A book
 * (regional/books/types.ts) is read from the live ledger (reports'
 * GeneralLedger selection: live rows, a cancelled document and its
 * reversal both left out) or from the fixed asset register, and given in
 * the book's own columns:
 *
 * - `sections`: one per account, party or asset account as the book says
 *   (a journal has one), each with its heading, its rows (the fixed rows in
 *   the form's words, and the entries), and its opening, movements and
 *   closing as money strings;
 * - `checks`: what the book must tie to, computed another way: a journal's
 *   debits = its credits = the trial balance's movements; each ledger
 *   section's opening, movements and closing = get_trial_balance's for the
 *   same account (and party); the asset register's cost and depreciation =
 *   the ledger's balances of the asset accounts (get_fixed_asset_register's
 *   ties); a revenue book's total = the trial balance's revenue, and = the
 *   till's posted sales (from the documents) + the other revenue (#112).
 *
 * Every cell is a string, blank when the column has nothing for the row;
 * amounts are exact decimal strings in the company currency.
 */
import { Fyo } from 'fyo';
import {
  assetMatchBook,
  assetState,
  disposalRemark,
  fixedAssetRegister,
  fixedAssets,
  linesOf,
  postedDisposals,
} from 'models/fixedAssets/fixedAssets';
import { allocationsOf } from 'models/fixedAssets/matches';
import { reconciliationOut } from '../tools/fixedAssets';
import { Money } from 'pesa';
import {
  AccountingBookDefinition,
  ASSET_BOOK_COLUMNS,
  BOOK_AMOUNT_COLUMNS,
  BOOK_FOREIGN_COLUMNS,
  FOREIGN_DEBT_BOOK_COLUMNS,
  BookColumn,
  LEDGER_BOOK_COLUMNS,
  REVENUE_BOOK_COLUMNS,
  STOCK_BOOK_COLUMNS,
  VAT_BOOK_COLUMNS,
} from 'regional/books/types';
import type { Label } from 'regional/forms/types';
import { LedgerEntry } from 'reports/types';
import { companyCurrency } from '../helpers';
import { accountRows, remarksOf, resolveAccount } from '../ledgerAccounts';
import { addDays, moneyToString } from '../money';
import { accountLineages, formAccountNumbers } from '../forms/validate';
import { statedFiscalYear, yearOfStated } from 'models/fiscalYear';
import { fiscalYearStartOf, ledgerRows } from '../tools/statements';
import { getTrialBalance } from '../tools/trialBalance';
import {
  booksStartDate,
  bookStartOpeningRowsOn,
  moveBookStartOpening,
} from 'reports/statements/ledger';
import { oldWriteOffRows, oldWriteOffWords } from './oldWriteOffs';
import type { CorrectedTax } from './correctedTax';
import type { OldWriteOffs } from './oldWriteOffs';
import type { WriteOffCost } from './writeOffCosts';
import {
  businessLineShares,
  NO_BUSINESS_LINE,
  revenueVouchers,
  tillSales,
} from './revenue';
import type { ToolContext } from '../types';
import {
  householdTax,
  HouseholdTaxResult,
  inTaxTable,
  sectorGroupRow,
} from '../householdTax';
import { microRevenueTax, microShares } from '../microRevenueTax';
import type { MicroKindTax } from '../microRevenueTax';
import {
  HOUSEHOLD_VAT_CUT,
  HouseholdSectorGroup,
} from 'regional/vnHouseholdTax';
import { isMicroBook, microBook, MicroBookScope } from './microSpans';
import { ownerRowWords } from '../householdOwnerMoney';
import type { HouseholdOwnerBeside } from '../householdOwnerMoney';
import { taxDue, vatBook } from './vat';
import { costsBook } from './costs';
import { stockBook } from './stock';
import { foreignDebtsBook } from './foreignDebts';
import { getCurrencyMinorUnit } from 'utils/currency';
import { PRINT_LANGUAGES } from 'utils/printLanguage';

export type BookRowKind =
  // #116 (116-2): S2d-DNSN's money in and out; S3b-DNSN's fixed rows.
  | 'totalIn'
  | 'totalOut'
  | 'openingCarried'
  | 'openingPayable'
  | 'payable'
  | 'paid'
  | 'refunded'
  | 'closingCarried'
  | 'closingPayable'
  | 'opening'
  | 'movements'
  | 'entry'
  | 'monthTotal'
  | 'monthClosing'
  | 'quarterToDate'
  | 'total'
  | 'closing'
  // #112: a revenue book by business line (S2a-HKD).
  | 'groupTotal'
  | 'groupVat'
  | 'groupPit'
  // A company's: TNDN, not a person's TNCN.
  | 'groupCit'
  // Task vn12 (issue 116, piece 4): the groups' tax added up, and that the
  // ledger holds another amount.
  | 'taxWorkedOut'
  // The same while some revenue has no figure.
  | 'taxWorkedOutPart'
  // Financial income (515), beside the CIT and not in it.
  | 'taxNotCounted'
  | 'taxNotBooked'
  | 'payableVat'
  // Task vn12 (issue 188): the VAT is at the full rate.
  | 'payableVatCut'
  | 'payableVatCutBack'
  // The cut the owner entered: taken off a group's VAT, and the total's.
  | 'groupVatCutOff'
  | 'payableVatFull'
  | 'payableVatCutOff'
  | 'payableVatCutRest'
  | 'groupVatCutReturned'
  | 'payableVatCutReturned'
  | 'payableVatFullRate'
  | 'payablePit'
  // #136 (task hh4): S2c-HKD's Decree 398/2026 30 % under line 4.
  | 'pitReduction'
  // #116 (116-3): S2c-DNSN's weighted-average cost of what went out less
  // the ledger's.
  | 'priceDifference';

export interface BookRow {
  kind: BookRowKind;
  /** One per column of the book, '' when blank. */
  cells: Record<string, string>;
  /** TT58's tax rows: which tax, where a book has both (vn12-9 S4-4). */
  tax?: 'vat' | 'cit';
  /** An entry's document. */
  reference?: { referenceType: string; referenceName: string };
  /**
   * Task vn10: what the note says in foreign currency, for a page to write
   * in its reader's format: an entry's signed movement, a balance's amount.
   */
  foreign?: { currency: string; amount: string }[];
  /**
   * Issue 204, a book of foreign-currency debts: where the row's foreign
   * amount comes from (foreignDebts.ts), and why there is none.
   */
  foreignFrom?:
    | 'row'
    | 'invoice'
    | 'moneyLine'
    | 'setOff'
    | 'oldPayment'
    | 'revaluation'
    | 'none';
  foreignMissing?: ForeignMissing;
  /**
   * Issue 204 follow-up (Product/UX S3-1 b): on an opening row, the rows a
   * check names that it folds in (they have no row of their own).
   */
  inside?: { referenceType: string; referenceName: string }[];
}

/** Issue 204: why a row of a foreign-currency debt has no foreign amount. */
export type ForeignMissing =
  | 'noForeignLine'
  | 'twoForeignLines'
  | 'otherLines'
  | 'extraLines'
  | 'amountsDiffer'
  | 'invoiceRows'
  | 'adjustment'
  | 'notKept';

export interface BookSection {
  key: string;
  /** The heading's parts: the account (code, name), the party. */
  account: { name: string; code: string | null } | null;
  party: string | null;
  /** The heading as one line, in the book's words. */
  heading: string;
  /**
   * Issue 204: a section of a book of foreign-currency debts is in one
   * currency; its foreign columns (`foreign` on the column) are in it.
   */
  currency?: string;
  rows: BookRow[];
  /**
   * #116: documents the book read but shows in no row (S3b-DNSN's
   * deduction, 133 against 33311 alone), so no coverage lists them.
   * Task vn12: the asset books' too, whose rows are assets, not entries:
   * each asset's purchase, depreciation and disposal.
   */
  alsoReads?: { referenceType: string; referenceName: string }[];
  /**
   * Issue 263: what payments posted before it have too much on each side of
   * this cash account (oldWriteOffs.ts); absent with none.
   */
  oldWriteOffs?: OldWriteOffs;
  /** Issue 279: what a tax book showed too high before (correctedTax.ts). */
  correctedTax?: CorrectedTax[];
  /** Issue 272: payments closed for less, inside a costs book's costs. */
  writeOffCosts?: WriteOffCost[];
  opening: string;
  debit: string;
  credit: string;
  closing: string;
}

export interface BookCheck {
  id: string;
  label: Label;
  ties: boolean;
  /** What did not tie, one line each. */
  differences: string[];
  /**
   * Issue 204: the check names rows to look at (no foreign amount; đồng
   * left at 0 in the currency); the book still ties to the ledger.
   */
  notice?: boolean;
  /**
   * Issue 204 follow-up (Product/UX S3-1, S3-2): what the check names, as
   * data, for a page to write in its reader's language and number format;
   * `differences` says the same in English.
   */
  items?: BookCheckItem[];
  /**
   * Task fa1 (#246), the fixed asset register's check: each account's
   * state (reconciled, unreconciled, contradicted, indeterminate), the
   * entries on it that name no asset, and the words (local, en).
   */
  reconciliation?: BookReconciliation[];
}

/** Task fa1 (#246): one account of the fixed asset register's check. */
export interface BookReconciliation
  extends Omit<ReturnType<typeof reconciliationOut>, 'words'> {
  account: string;
  kind: 'asset' | 'accumulated';
  words: Label | null;
}

/** One row or section a check names (Issue 204 follow-up). */
export interface BookCheckItem {
  /**
   * Why: a ForeignMissing key for a row; for a section, `zeroForeign` (0 in
   * the currency, đồng left) or `zeroDong` (a foreign balance, 0 đồng).
   */
  reason: ForeignMissing | 'zeroForeign' | 'zeroDong';
  /** The section's key and heading. */
  section: string;
  heading: string;
  /** A row: its document and day. */
  reference?: { referenceType: string; referenceName: string };
  date?: string;
  /** A row in the section's opening balance, with no row of its own. */
  inOpening?: boolean;
  /** A section: what is left (zeroForeign: đồng; zeroDong: the currency). */
  amount?: string;
  currency?: string;
  side?: 'debit' | 'credit';
}

export interface BookArgs {
  fromDate: string;
  toDate: string;
  /** Only the sections of this account (a name or a code, with what is under it). */
  account?: string;
  /** Only this party's sections (a party book). */
  party?: string;
}

export interface EvaluatedBook {
  book: {
    id: string;
    country: string;
    name: Label;
    basis: string;
    source: AccountingBookDefinition['source'];
    status: AccountingBookDefinition['status'];
    statusNote: string;
  };
  fromDate: string;
  toDate: string;
  currency: string;
  columns: {
    key: BookColumn;
    code: string;
    label: Label;
    group: Label | null;
    amount: boolean;
    /** Issue 204: an amount in the section's currency, not the company's. */
    foreign: boolean;
  }[];
  filters: { account: string | null; party: string | null };
  /**
   * #116, a micro-enterprise's book (TT58): the days its tax group keeps
   * it within the period, each span with its group(s), and the regime of
   * its fiscal year (a TT132 year: figures shown, with the note).
   */
  micro?: MicroBookScope;
  sections: BookSection[];
  totals: { debit: string; credit: string };
  checks: BookCheck[];
  /**
   * #112, a revenue book: its total as the till's posted sales (from the
   * documents) and the other revenue (the rest of the ledger's).
   */
  tie?: { till: string; other: string; total: string };
  /**
   * Issue 138 (task vn9), S2c-HKD: the owner's own money, put in, taken
   * out and to check, outside the form: no figure of the book counts it.
   */
  beside?: HouseholdOwnerBeside;
}

/* ------------------------------------------------------------------ */

interface ChartRow {
  name: string;
  accountNumber: string | null;
  parentAccount: string | null;
}

/** The chart: each account's code (its own or its nearest ancestor's), lineage and level-1 account. */
export async function chartOf(fyo: Fyo) {
  const rows = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountNumber', 'parentAccount'],
    })) as Record<string, unknown>[]
  ).map(
    (a): ChartRow => ({
      name: String(a.name),
      accountNumber: (a.accountNumber as string) || null,
      parentAccount: (a.parentAccount as string) || null,
    })
  );
  const own = new Map(rows.map((r) => [r.name, r.accountNumber]));
  const codes = formAccountNumbers(rows);
  const lineages = accountLineages(rows);
  /** The highest numbered account in the lineage (TK cấp 1). */
  const level1 = (name: string): string => {
    const line = lineages.get(name) ?? [name];
    for (let i = line.length - 1; i >= 0; i--)
      if (own.get(line[i])) return line[i];
    return name;
  };
  const code = (name: string): string | null => codes.get(name) ?? null;
  return { code, level1, lineages };
}

export const takes = (
  code: string | null,
  accounts: string[],
  exclude: string[] | undefined
): boolean => {
  if (!code) return accounts.length === 0;
  if (exclude?.some((x) => code.startsWith(x))) return false;
  return !accounts.length || accounts.some((x) => code.startsWith(x));
};

/** Code order for sections and accounts: by the code, then the name. */
const byCode = (
  a: { code: string | null; name: string },
  b: { code: string | null; name: string }
) => {
  const ka = a.code ?? `~${a.name}`;
  const kb = b.code ?? `~${b.name}`;
  return ka < kb ? -1 : ka > kb ? 1 : a.name.localeCompare(b.name);
};

/**
 * An account in a heading: its code once, then its name. A chart's name
 * often carries the code already ("131 - Phải thu của khách hàng"), so that
 * prefix is not repeated (verifier-2 r122 S4 3).
 */
export function accountWords(code: string | null, name: string): string {
  if (!code) return name;
  const own = name.startsWith(`${code} `)
    ? name.slice(code.length).replace(/^\s*[-–]\s*/, '')
    : name;
  return `${code} – ${own || name}`;
}

export const DOCUMENT_WORDS: Record<string, string> = {
  SalesInvoice: 'Bán hàng',
  PurchaseInvoice: 'Mua hàng',
  Payment: 'Thanh toán',
  JournalEntry: 'Bút toán',
  StockMovement: 'Nhập xuất kho',
  Shipment: 'Xuất kho',
  PurchaseReceipt: 'Nhập kho',
};

const day = (e: LedgerEntry) => e.date!.toISOString().slice(0, 10);
const voucherOf = (e: LedgerEntry) =>
  `${e.referenceType}\u0000${e.referenceName}`;

/* ------------------------------------------------------------------ */

/** Evaluate a book for fromDate..toDate (both inclusive). */
export async function evaluateBook(
  ctx: ToolContext,
  def: AccountingBookDefinition,
  args: BookArgs
): Promise<EvaluatedBook> {
  const { fyo } = ctx;
  const head = {
    book: {
      id: def.id,
      country: def.country,
      name: def.name,
      basis: def.basis,
      source: def.source,
      status: def.status,
      statusNote: def.statusNote,
    },
    fromDate: args.fromDate,
    toDate: args.toDate,
    currency: companyCurrency(fyo),
    columns: def.columns.map((c) => ({
      key: c.key,
      code: c.code,
      label: c.label,
      group: c.group ?? null,
      amount: AMOUNT.has(c.key),
      foreign: FOREIGN.has(c.key),
    })),
    filters: { account: args.account ?? null, party: args.party ?? null },
  };
  const read = (a: BookArgs) =>
    def.reads.kind === 'fixedAssets'
      ? assetBook(fyo, def, a)
      : def.reads.kind === 'revenue'
      ? revenueBook(ctx, def, a)
      : def.reads.kind === 'vat'
      ? vatBook(ctx, def, a)
      : def.reads.kind === 'costs'
      ? costsBook(ctx, def, a)
      : def.reads.kind === 'stock'
      ? stockBook(ctx, def, a)
      : def.reads.kind === 'foreignDebts'
      ? foreignDebtsBook(ctx, def, a)
      : ledgerBook(ctx, def, a);
  // #116: a micro-enterprise's book, over the days its group keeps it.
  const body = isMicroBook(def.id)
    ? await microBook(ctx, def, args, read)
    : await read(args);
  return { ...head, ...body };
}

const AMOUNT: ReadonlySet<string> = new Set(BOOK_AMOUNT_COLUMNS);
const FOREIGN: ReadonlySet<string> = new Set(BOOK_FOREIGN_COLUMNS);

/* ------------------------------------------------------------------ */
/* Ledger books: the journal and the books of accounts                 */
/* ------------------------------------------------------------------ */

interface Part {
  /** The book row's amount, signed: + debit, − credit. */
  net: Money;
  contra: string;
}

interface ForeignAmount {
  currency: string;
  /** Signed: + debit, − credit, in `currency`. */
  net: Money;
}

/** The live ledger rows kept in a foreign currency, by row. */
async function foreignAmounts(
  fyo: Fyo,
  toDate: string
): Promise<Map<number, ForeignAmount>> {
  const base = companyCurrency(fyo);
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['name', 'currency', 'foreignDebit', 'foreignCredit'],
    filters: { reverted: false, date: ['<=', `${toDate}T23:59:59.999Z`] },
  })) as Record<string, unknown>[];
  const out = new Map<number, ForeignAmount>();
  for (const r of rows) {
    const currency = String(r.currency ?? '');
    if (!currency || currency === base) continue;
    const net = fyo
      .pesa(String(r.foreignDebit ?? 0))
      .sub(fyo.pesa(String(r.foreignCredit ?? 0)));
    if (!net.isZero()) out.set(Number(r.name), { currency, net });
  }
  return out;
}

/** A foreign amount as the books write it: "1.234,50 USD". */
function foreignWords(currency: string, v: Money, signed = false): string {
  const decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;
  const [whole, part = ''] = v.abs().round(decimals).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, '.');
  return `${v.isNegative() ? '-' : signed ? '+' : ''}${grouped}${
    decimals ? `,${part.padEnd(decimals, '0')}` : ''
  } ${currency}`;
}

async function ledgerBook(
  ctx: ToolContext,
  def: AccountingBookDefinition,
  args: BookArgs
): Promise<Pick<EvaluatedBook, 'sections' | 'totals' | 'checks'>> {
  const { fyo } = ctx;
  const zero = () => fyo.pesa(0);
  const chart = await chartOf(fyo);
  const codeOrName = (a: string) => chart.code(a) ?? a;
  const all = await ledgerRows(fyo, {}, undefined, args.toDate);
  // core2 r125 (lead r125 item 2, agreed with core-dev): the books follow
  // B01. The opening entries that start the books (#85) are the opening of
  // a range that starts on their day, not its rows or movements.
  const booksStart = await booksStartDate(fyo);
  const starters = booksStart
    ? new Set(
        (await bookStartOpeningRowsOn(fyo, booksStart)).map(
          (r) => r.referenceName
        )
      )
    : new Set<string>();
  const opens = (e: LedgerEntry, first: string) =>
    first === booksStart &&
    day(e) === first &&
    e.referenceType === 'JournalEntry' &&
    starters.has(e.referenceName);
  const isBefore = (e: LedgerEntry) =>
    day(e) < args.fromDate || opens(e, args.fromDate);
  const inPeriod = all.filter((e) => !isBefore(e));
  const netOf = (e: LedgerEntry) =>
    fyo
      .pesa(0)
      .add(e.debit ?? 0)
      .sub(e.credit ?? 0);

  // The journal's order: entry by entry, debit rows first, a line each.
  const vouchers = new Map<string, LedgerEntry[]>();
  for (const e of inPeriod) {
    const k = `${day(e)}\u0000${voucherOf(e)}`;
    vouchers.set(k, [...(vouchers.get(k) ?? []), e]);
  }
  const journal: LedgerEntry[] = [];
  for (const rows of vouchers.values()) {
    journal.push(
      ...rows.filter((e) => !netOf(e).isNegative()),
      ...rows.filter((e) => netOf(e).isNegative())
    );
  }
  const lineOf = new Map(journal.map((e, i) => [e.name, i + 1]));

  const remarks = await remarksOf(
    fyo,
    inPeriod.map((e) => ({
      referenceType: e.referenceType,
      referenceName: e.referenceName,
    })),
    { bookWords: true }
  );
  const describe = (e: LedgerEntry) =>
    remarks.get(`${e.referenceType}:${e.referenceName}`) ??
    [DOCUMENT_WORDS[e.referenceType] ?? e.referenceType, e.party || '']
      .filter(Boolean)
      .join(' – ');

  // Issue 138 (task vn9), S2e-HKD: a row of the owner's money says so,
  // whoever wrote the remark (the entry that starts the books doesn't).
  const ownerWords = def.ownerMoney
    ? await ownerRowWords(
        fyo,
        inPeriod
          .filter((e) => e.referenceType === 'JournalEntry')
          .map((e) => e.referenceName)
      )
    : null;
  const describeRow = (e: LedgerEntry) => {
    const text = describe(e);
    if (
      !ownerWords ||
      e.referenceType !== 'JournalEntry' ||
      starters.has(e.referenceName)
    )
      return text;
    const inflow = !netOf(e).isNegative();
    const contra = (vouchers.get(`${day(e)}\u0000${voucherOf(e)}`) ?? [])
      .filter((r) => !netOf(r).isZero() && !netOf(r).isNegative() !== inflow)
      .map((r) => r.account);
    const words = ownerWords(e.referenceName, contra, inflow);
    return !words || text.startsWith(words) ? text : `${words}: ${text}`;
  };

  // Task vn10 (#108 G3): a row kept in a foreign currency (1112, 1122)
  // says its foreign amount in the book's note column, as does its
  // section's opening and closing balance.
  const foreign =
    def.foreignNote && def.columns.some((c) => c.key === 'note')
      ? await foreignAmounts(fyo, args.toDate)
      : new Map<number, ForeignAmount>();
  const foreignOf = (rows: LedgerEntry[]): [string, Money][] => {
    const sums = new Map<string, Money>();
    for (const e of rows) {
      const f = foreign.get(Number(e.name));
      if (f) sums.set(f.currency, (sums.get(f.currency) ?? zero()).add(f.net));
    }
    return [...sums];
  };
  /** Both forms of a row's foreign amounts; an entry's with its sign. */
  const noteForeign = (r: BookRow, rows: LedgerEntry[]) => {
    const sums = foreignOf(rows);
    if (!sums.length) return;
    const signed = r.kind === 'entry';
    r.cells.note = sums.map(([c, v]) => foreignWords(c, v, signed)).join('; ');
    r.foreign = sums.map(([currency, v]) => ({
      currency,
      amount: v.round(getCurrencyMinorUnit(currency)?.decimals ?? 2),
    }));
  };

  const split = def.columns.some((c) => c.key === 'contraAccount');
  /** A row's lines: split by contra account when it is its side's only row. */
  const partsOf = (e: LedgerEntry): Part[] => {
    const net = netOf(e);
    const rows = vouchers.get(`${day(e)}\u0000${voucherOf(e)}`) ?? [e];
    const debitSide = !net.isNegative();
    const same = rows.filter(
      (r) => !netOf(r).isZero() && !netOf(r).isNegative() === debitSide
    );
    const other = rows.filter(
      (r) => !netOf(r).isZero() && !netOf(r).isNegative() !== debitSide
    );
    const contraCodes = [...new Set(other.map((r) => codeOrName(r.account)))];
    if (!split || same.length !== 1 || other.length < 1) {
      return [{ net, contra: split ? contraCodes.join(', ') : '' }];
    }
    const byContra = new Map<string, Money>();
    for (const r of other) {
      const c = codeOrName(r.account);
      byContra.set(c, (byContra.get(c) ?? zero()).sub(netOf(r)));
    }
    const total = [...byContra.values()].reduce((a, v) => a.add(v), zero());
    if (!total.eq(net)) return [{ net, contra: contraCodes.join(', ') }];
    return [...byContra].map(([contra, v]) => ({ net: v, contra }));
  };

  const blank = (): Record<string, string> =>
    Object.fromEntries(def.columns.map((c) => [c.key, '']));
  // #116 (116-4): a column `from` another key counts as that key.
  const has = (k: BookColumn) =>
    def.columns.some((c) => c.key === k || c.from?.key === k);
  const money = (v: Money) => moneyToString(v);
  /**
   * pick, with S4a-DNSN's columns `from` another key (filled only in the
   * sections of their accounts).
   */
  const pickFor = (account: string, c: Record<string, string>) =>
    Object.fromEntries(
      def.columns.map((x) => [
        x.key,
        x.from
          ? takes(chart.code(account), x.from.accounts, undefined)
            ? c[x.from.key] ?? ''
            : ''
          : c[x.key] ?? '',
      ])
    );

  /** An entry's cells, without the balance. */
  const entryCells = (e: LedgerEntry, part: Part): Record<string, string> => {
    const c = blank();
    const date = day(e);
    const inflow = !part.net.isNegative();
    const amount = part.net.abs();
    c.postingDate = date;
    c.voucherDate = date;
    c.voucherNo = e.referenceName;
    if (has('receiptNo') && inflow) c.receiptNo = e.referenceName;
    if (has('paymentNo') && !inflow) c.paymentNo = e.referenceName;
    c.description = describeRow(e);
    c.postedToLedger = 'x';
    c.journalLine = String(lineOf.get(e.name) ?? '');
    c.account = codeOrName(e.account);
    c.contraAccount = part.contra;
    if (inflow) {
      c.debit = money(amount);
      c.inflow = money(amount);
    } else {
      c.credit = money(amount);
      c.outflow = money(amount);
    }
    return c;
  };

  /* The journal: one section, every row. */
  if (def.reads.kind === 'journal') {
    let debit = zero();
    let credit = zero();
    const rows: BookRow[] = journal.map((e) => {
      const net = netOf(e);
      if (net.isNegative()) credit = credit.sub(net);
      else debit = debit.add(net);
      return {
        kind: 'entry',
        cells: entryCells(e, { net, contra: '' }),
        reference: {
          referenceType: e.referenceType,
          referenceName: e.referenceName,
        },
      };
    });
    const total = blank();
    total.description = def.rows.total.local;
    total.debit = money(debit);
    total.credit = money(credit);
    if (has('postedToLedger')) total.postedToLedger = 'x';
    if (has('journalLine')) total.journalLine = 'x';
    if (has('account')) total.account = 'x';
    rows.push({ kind: 'total', cells: pick(def, total) });
    const tb = await trialBalanceRows(ctx, args, false);
    const tbDebit = tb.reduce((a, r) => a.add(r.debit), zero());
    const tbCredit = tb.reduce((a, r) => a.add(r.credit), zero());
    const differences: string[] = [];
    if (!debit.eq(credit))
      differences.push(`debits ${money(debit)} ≠ credits ${money(credit)}`);
    if (!debit.eq(tbDebit) || !credit.eq(tbCredit))
      differences.push(
        `trial balance movements ${money(tbDebit)} | ${money(
          tbCredit
        )}, journal ${money(debit)} | ${money(credit)}`
      );
    return {
      sections: [
        {
          key: 'journal',
          account: null,
          party: null,
          heading: '',
          rows,
          opening: money(zero()),
          debit: money(debit),
          credit: money(credit),
          closing: money(zero()),
        },
      ],
      totals: { debit: money(debit), credit: money(credit) },
      checks: [
        {
          id: 'journal-balances-and-equals-trial-balance',
          label: {
            local: 'Tổng phát sinh Nợ = Có = Bảng cân đối tài khoản',
            en: 'Debits = credits = the trial balance’s movements',
          },
          ties: !differences.length,
          differences,
        },
      ],
    };
  }

  /* Books of accounts: sections. */
  const reads = def.reads as Extract<
    AccountingBookDefinition['reads'],
    { kind: 'accounts' }
  >;
  const filterAccount = args.account
    ? await resolveFilterAccount(fyo, args.account)
    : null;
  const sectionKey = (e: LedgerEntry): string | null => {
    if (!takes(chart.code(e.account), reads.accounts, reads.exclude))
      return null;
    if (
      filterAccount &&
      !(chart.lineages.get(e.account) ?? [e.account]).includes(filterAccount)
    )
      return null;
    if (args.party !== undefined && (e.party || '') !== args.party) return null;
    if (reads.sectionBy === 'account') return e.account;
    const l1 = chart.level1(e.account);
    if (reads.sectionBy === 'level1') return l1;
    // 116-4b: a party book sections by the highest account its reads take
    // (S4a's 3335 under 333, 334, 341; S12's 131 and 331, as before), so a
    // section ties to its own accounts, not the whole level-1 account.
    const taken = (chart.lineages.get(e.account) ?? [e.account])
      .map((name) => ({ name, code: chart.code(name) }))
      .filter((x) => takes(x.code, reads.accounts, reads.exclude))
      .sort((x, y) => (x.code ?? '').length - (y.code ?? '').length)[0];
    return `${taken?.name ?? l1}\u0000${e.party || ''}`;
  };

  const groups = new Map<
    string,
    { before: LedgerEntry[]; period: LedgerEntry[] }
  >();
  for (const e of all) {
    const k = sectionKey(e);
    if (k === null) continue;
    const g = groups.get(k) ?? { before: [], period: [] };
    (isBefore(e) ? g.before : g.period).push(e);
    groups.set(k, g);
  }

  const fyStart = await fiscalYearStartOf(fyo, args.fromDate);
  // core2 r163: each day's own year (models/fiscalYear), read once.
  const stated = await statedFiscalYear(fyo);
  const quarterStart = (date: string) => {
    const fy = yearOfStated(stated, date).start;
    const months =
      (Number(date.slice(0, 4)) - Number(fy.slice(0, 4))) * 12 +
      Number(date.slice(5, 7)) -
      Number(fy.slice(5, 7));
    return addMonths(fy, Math.floor(months / 3) * 3);
  };

  const backOut = await oldWriteOffRows(fyo, inPeriod);
  const sections: BookSection[] = [];
  let bookDebit = zero();
  let bookCredit = zero();
  for (const [key, g] of groups) {
    const opening = g.before.reduce((a, e) => a.add(netOf(e)), zero());
    if (opening.isZero() && !g.period.length) continue;
    const [account, party] = key.split('\u0000');
    // #116, S2d-DNSN: the section's part (cash; non-term deposits).
    const part =
      def.parts?.find((x) =>
        takes(chart.code(account), x.accounts, undefined)
      ) ?? null;
    const rows: BookRow[] = [];
    const balanceCells = (c: Record<string, string>, v: Money) => {
      c.balance = money(v);
      c.creditBalance = money(v.neg());
      if (v.isNegative()) c.balanceCredit = money(v.neg());
      else c.balanceDebit = money(v);
    };
    const fixedRow = (
      kind: BookRowKind,
      label: Label,
      fill?: (c: Record<string, string>) => void
    ) => {
      const c = blank();
      c.description = label.local;
      fill?.(c);
      const row: BookRow = { kind, cells: pickFor(account, c) };
      rows.push(row);
      return row;
    };
    const sideCells = (c: Record<string, string>, v: Money) => {
      if (v.isNegative()) c.credit = money(v.neg());
      else c.debit = money(v);
    };
    const balanceRow = (c: Record<string, string>, v: Money) => {
      // A book with a balance column puts a balance there; a book in parts
      // (S2d-DNSN, no such column) in its first amount column; else in Nợ
      // or Có.
      // (S4d-DNSN: a book in parts with a balance column puts it there.)
      if (has('balance') || has('balanceDebit') || has('creditBalance'))
        balanceCells(c, v);
      else if (part) c.inflow = money(v);
      else sideCells(c, v);
    };
    const openingLabel = part
      ? part.rows.opening
      : def.rows.openingOfYear && args.fromDate === fyStart
      ? def.rows.openingOfYear
      : def.rows.opening;
    if (openingLabel)
      noteForeign(
        fixedRow('opening', openingLabel, (c) => balanceRow(c, opening)),
        g.before
      );

    let running = opening;
    let debit = zero();
    let credit = zero();
    let month = '';
    let monthDebit = zero();
    let monthCredit = zero();
    const closeMonth = () => {
      if (!def.monthly || !month) return;
      fixedRow('monthTotal', def.monthly.total, (c) => {
        c.debit = money(monthDebit);
        c.credit = money(monthCredit);
      });
      fixedRow('monthClosing', def.monthly.closing, (c) =>
        balanceRow(c, running)
      );
      // From the quarter's start, rows before the period included.
      const qs = quarterStart(`${month}-01`);
      const end = monthEndOf(month);
      let qd = zero();
      let qc = zero();
      for (const e of [...g.before, ...g.period]) {
        const d = day(e);
        if (d < qs || d > end || opens(e, qs)) continue;
        const n = netOf(e);
        if (n.isNegative()) qc = qc.sub(n);
        else qd = qd.add(n);
      }
      fixedRow('quarterToDate', def.monthly.quarterToDate, (c) => {
        c.debit = money(qd);
        c.credit = money(qc);
      });
    };
    const movementsLabel = part?.rows.movements ?? def.rows.movements;
    if (movementsLabel && !def.monthly) fixedRow('movements', movementsLabel);
    const entries: BookRow[] = [];
    g.period.forEach((e, i) => {
      const m = day(e).slice(0, 7);
      if (def.monthly && m !== month) {
        if (entries.length) closeMonth();
        month = m;
        monthDebit = zero();
        monthCredit = zero();
        if (def.rows.movements)
          fixedRow('movements', {
            local: `${def.rows.movements.local} ${m.slice(5)}/${m.slice(0, 4)}`,
            en: `${def.rows.movements.en} ${m}`,
          });
      }
      let last: BookRow | null = null;
      for (const [at, part] of partsOf(e).entries()) {
        const c = entryCells(e, part);
        running = running.add(part.net);
        if (part.net.isNegative()) {
          credit = credit.sub(part.net);
          monthCredit = monthCredit.sub(part.net);
        } else {
          debit = debit.add(part.net);
          monthDebit = monthDebit.add(part.net);
        }
        if (def.balanceEach !== 'day' && def.balanceEach !== 'none')
          balanceCells(c, running);
        const row: BookRow = {
          kind: 'entry',
          cells: pickFor(e.account, c),
          reference: {
            referenceType: e.referenceType,
            referenceName: e.referenceName,
          },
        };
        // A row split by contra account says its foreign amount once.
        if (at === 0) noteForeign(row, [e]);
        rows.push(row);
        entries.push(row);
        last = row;
      }
      // S04a-DNN: the cash at the day's end, on the day's last row.
      const lastOfDay =
        i === g.period.length - 1 || day(g.period[i + 1]) !== day(e);
      if (def.balanceEach === 'day' && lastOfDay && last && has('balance'))
        last.cells.balance = money(running);
    });
    if (entries.length) closeMonth();
    if (part) {
      if (part.rows.totalIn)
        fixedRow('totalIn', part.rows.totalIn, (c) => {
          c.inflow = money(debit);
        });
      if (part.rows.totalOut)
        fixedRow('totalOut', part.rows.totalOut, (c) => {
          c.outflow = money(credit);
        });
    } else
      fixedRow('total', def.rows.total, (c) => {
        c.debit = money(debit);
        c.credit = money(credit);
        c.inflow = money(debit);
        c.outflow = money(credit);
      });
    const closingLabel = part ? part.rows.closing : def.rows.closing;
    if (closingLabel)
      noteForeign(
        fixedRow('closing', closingLabel, (c) => balanceRow(c, running)),
        [...g.before, ...g.period]
      );
    bookDebit = bookDebit.add(debit);
    bookCredit = bookCredit.add(credit);
    const headingWords = part
      ? [`${part.heading.local}: ${accountWords(chart.code(account), account)}`]
      : [
          def.headings.account
            ? `${def.headings.account.local}: ${accountWords(
                chart.code(account),
                account
              )}`
            : '',
          def.headings.party && reads.sectionBy === 'party'
            ? `${def.headings.party.local}: ${party || '(không có đối tượng)'}`
            : '',
        ].filter(Boolean);
    const tooMuch = g.period.reduce(
      (a, e) => a.add(backOut.get(e.name) ?? 0),
      zero()
    );
    sections.push({
      key: key.replace('\u0000', '|'),
      account: { name: account, code: chart.code(account) },
      party: reads.sectionBy === 'party' ? party || null : null,
      heading: headingWords.join('; '),
      rows,
      ...(tooMuch.isZero()
        ? {}
        : {
            oldWriteOffs: {
              amount: money(tooMuch),
              words: oldWriteOffWords(money(tooMuch)),
            },
          }),
      opening: money(opening),
      debit: money(debit),
      credit: money(credit),
      closing: money(running),
    });
  }
  // #116 (116-4): a book in parts in the parts' order (S4d-DNSN: capital,
  // profit, funds), then by code.
  const partIndex = (code: string | null) =>
    def.parts && code
      ? def.parts.findIndex((x) => takes(code, x.accounts, undefined))
      : 0;
  sections.sort(
    (a, b) =>
      partIndex(a.account!.code) - partIndex(b.account!.code) ||
      byCode(
        { code: a.account!.code, name: a.account!.name },
        { code: b.account!.code, name: b.account!.name }
      ) ||
      (a.party ?? '').localeCompare(b.party ?? '')
  );

  // Each section against get_trial_balance (by party for a party book).
  const tb = await trialBalanceRows(ctx, args, reads.sectionBy === 'party');
  const differences: string[] = [];
  for (const s of sections) {
    let o = zero();
    let d = zero();
    let c = zero();
    let cl = zero();
    for (const r of tb) {
      const lineage = chart.lineages.get(r.account) ?? [r.account];
      const same =
        reads.sectionBy === 'account'
          ? r.account === s.account!.name
          : lineage.includes(s.account!.name) &&
            (reads.sectionBy !== 'party' ||
              (r.party ?? '') === (s.party ?? ''));
      if (!same) continue;
      o = o.add(r.opening);
      d = d.add(r.debit);
      c = c.add(r.credit);
      cl = cl.add(r.closing);
    }
    const mine = [s.opening, s.debit, s.credit, s.closing];
    const theirs = [o, d, c, cl].map(money);
    if (mine.some((v, i) => !fyo.pesa(v).eq(theirs[i])))
      differences.push(
        `${s.heading}: book ${mine.join(' | ')}, trial balance ${theirs.join(
          ' | '
        )}`
      );
  }
  return {
    sections,
    totals: { debit: money(bookDebit), credit: money(bookCredit) },
    checks: [
      {
        id: 'sections-equal-trial-balance',
        label: {
          local: 'Số dư và số phát sinh = Bảng cân đối tài khoản',
          en: 'Each section’s balances and movements = the trial balance’s',
        },
        ties: !differences.length,
        differences,
      },
    ],
  };
}

/** Only the book's own columns. */
export function pick(def: AccountingBookDefinition, c: Record<string, string>) {
  return Object.fromEntries(def.columns.map((x) => [x.key, c[x.key] ?? '']));
}

export async function resolveFilterAccount(
  fyo: Fyo,
  value: string
): Promise<string> {
  return (await resolveAccount(fyo, value, await accountRows(fyo))).name;
}

/** get_trial_balance's rows as money: net opening and closing, movements. */
export async function trialBalanceRows(
  ctx: ToolContext,
  args: BookArgs,
  byParty: boolean,
  excludeClosingEntries = false
) {
  const out = (await getTrialBalance.run(ctx, {
    bookStartOpening: false,
    fromDate: args.fromDate,
    toDate: args.toDate,
    ...(byParty ? { byParty: true } : {}),
    ...(excludeClosingEntries ? { excludeClosingEntries: true } : {}),
  })) as {
    accounts: {
      account: string;
      party?: string | null;
      openingDebit: string;
      openingCredit: string;
      debit: string;
      credit: string;
      closingDebit: string;
      closingCredit: string;
    }[];
  };
  // core2 r125: the opening as the book's (B01's).
  await moveBookStartOpening(ctx.fyo, args.fromDate, out.accounts, byParty);
  const p = (v: string) => ctx.fyo.pesa(v);
  return out.accounts.map((r) => ({
    account: r.account,
    party: r.party ?? null,
    opening: p(r.openingDebit).sub(r.openingCredit),
    debit: p(r.debit),
    credit: p(r.credit),
    closing: p(r.closingDebit).sub(r.closingCredit),
  }));
}

function addMonths(date: string, months: number): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7)) - 1 + months;
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${yy}-${String(mm + 1).padStart(2, '0')}-${date.slice(8, 10)}`;
}

function monthEndOf(month: string): string {
  return addDays(addMonths(`${month}-01`, 1), -1);
}

/* ------------------------------------------------------------------ */
/* The fixed asset register (S09-DNN)                                  */
/* ------------------------------------------------------------------ */

async function assetBook(
  fyo: Fyo,
  def: AccountingBookDefinition,
  args: BookArgs
): Promise<Pick<EvaluatedBook, 'sections' | 'totals' | 'checks'>> {
  const zero = () => fyo.pesa(0);
  const money = (v: Money) => moneyToString(v);
  const chart = await chartOf(fyo);
  const disposals = new Map(
    (await postedDisposals(fyo, args.toDate)).map((d) => [d.asset, d])
  );
  const remarks = new Map(
    (
      (await fyo.db.getAllRaw('JournalEntry', {
        fields: ['name', 'userRemark'],
        filters: {
          name: ['in', [...[...disposals.values()].map((d) => d.entry), '']],
        } as never,
      })) as Record<string, unknown>[]
    ).map((r) => [String(r.name), String(r.userRemark ?? '')])
  );
  const filterAccount = args.account
    ? await resolveFilterAccount(fyo, args.account)
    : null;
  const byAccount = new Map<string, Record<string, string>[]>();
  const sums = new Map<
    string,
    {
      cost: Money;
      annual: Money;
      removed: Money;
      period: Money;
      accumulated: Money;
    }
  >();
  const assets = (await fixedAssets(fyo)).sort((x, y) =>
    x.name.localeCompare(y.name)
  );
  const vouchers = await increaseVouchers(fyo, assets);
  // Task fa2 (#246 round 2): a person's valid matches count as lines naming
  // the asset (assetState), read once for the book.
  const book = await assetMatchBook(fyo);
  // Task vn12 (#116): the entries behind each account's rows, in the period.
  const entriesOf = new Map<
    string,
    Map<string, { referenceType: string; referenceName: string }>
  >();
  for (const a of assets) {
    const start = a.openingDate ?? a.inServiceDate;
    const d = disposals.get(a.name);
    if (start > args.toDate || (d && d.date < args.fromDate)) continue;
    if (
      filterAccount &&
      !(chart.lineages.get(a.assetAccount) ?? []).includes(filterAccount)
    )
      continue;
    const voucher = vouchers.get(a.name) ?? null;
    // #116 (116-4), S4b-DNSN: the accumulated depreciation at the period's
    // end (or the decrease), and its growth in the period; an asset
    // brought in part-way in the period starts from its opening (not
    // depreciation of the period).
    const accumulatedAt = async (date: string) =>
      (await assetState(fyo, a, date, book)).accumulated;
    const accumulatedEnd = d
      ? d.accumulatedRemoved
      : await accumulatedAt(args.toDate);
    const accumulatedStart =
      a.openingDate && a.openingDate >= args.fromDate
        ? a.openingAccumulated
        : await accumulatedAt(addDays(args.fromDate, -1));
    const months = a.usefulLifeMonths;
    const annual =
      months > 0
        ? fyo.pesa(a.cost.sub(a.residualValue).mul(12).div(months).round(2))
        : zero();
    const c: Record<string, string> = {
      seq: '',
      voucherNo: voucher?.no ?? '',
      voucherDate: voucher?.date ?? '',
      // The increase voucher's date, else the month in use (an asset with
      // no voucher does not sort first: verifier-2 r122 S4 2).
      sortDate: voucher?.date ?? a.openingDate ?? a.inServiceDate,
      assetName: a.assetName,
      madeIn: '',
      inServiceMonth: `${a.inServiceDate.slice(5, 7)}/${a.inServiceDate.slice(
        0,
        4
      )}`,
      assetCode: a.name,
      cost: money(a.cost),
      depreciationRate:
        months > 0 ? String(Number((1200 / months).toFixed(2))) : '',
      annualDepreciation: money(annual),
      depreciationToDecrease: d ? money(d.accumulatedRemoved) : '',
      periodDepreciation: money(accumulatedEnd.sub(accumulatedStart)),
      accumulatedDepreciation: money(accumulatedEnd),
      decreaseVoucherNo: d?.entry ?? '',
      decreaseVoucherDate: d?.date ?? '',
      // L: the company's own words only; Pacioli's disposal remark is not
      // a reason (verifier-2 r122 S4 4).
      decreaseReason: d ? ownRemark(remarks.get(d.entry), a) : '',
    };
    const entries =
      entriesOf.get(a.assetAccount) ??
      new Map<string, { referenceType: string; referenceName: string }>();
    entriesOf.set(a.assetAccount, entries);
    const behind = (type: string, name: string, date: string) => {
      if (date >= args.fromDate && date <= args.toDate)
        entries.set(`${type}\u0000${name}`, {
          referenceType: type,
          referenceName: name,
        });
    };
    if (voucher) behind(voucher.type, voucher.no, voucher.date);
    for (const l of await linesOf(fyo, a.name))
      if (
        l.submitted &&
        (l.account === a.assetAccount ||
          l.account === a.accumulatedDepreciationAccount)
      )
        behind('JournalEntry', l.entry, l.date);
    for (const { match } of allocationsOf(book, a.name))
      behind('JournalEntry', match.entry, match.entryDate);
    byAccount.set(a.assetAccount, [
      ...(byAccount.get(a.assetAccount) ?? []),
      c,
    ]);
    const s = sums.get(a.assetAccount) ?? {
      cost: zero(),
      annual: zero(),
      removed: zero(),
      period: zero(),
      accumulated: zero(),
    };
    sums.set(a.assetAccount, {
      cost: s.cost.add(a.cost),
      annual: s.annual.add(annual),
      removed: d ? s.removed.add(d.accumulatedRemoved) : s.removed,
      period: s.period.add(accumulatedEnd.sub(accumulatedStart)),
      accumulated: s.accumulated.add(accumulatedEnd),
    });
  }
  const sections: BookSection[] = [...byAccount.keys()]
    .map((name) => ({ name, code: chart.code(name) }))
    .sort(byCode)
    .map(({ name, code }) => {
      const assets = byAccount
        .get(name)!
        .sort(
          (x, y) =>
            x.sortDate.localeCompare(y.sortDate) ||
            x.assetCode.localeCompare(y.assetCode)
        )
        .map((c, i) => ({ ...c, seq: String(i + 1) }));
      const s = sums.get(name)!;
      const total: Record<string, string> = {
        ...Object.fromEntries(def.columns.map((x) => [x.key, ''])),
        assetName: def.rows.total.local,
        madeIn: 'x',
        inServiceMonth: 'x',
        assetCode: 'x',
        cost: money(s.cost),
        annualDepreciation: money(s.annual),
        depreciationToDecrease: money(s.removed),
        periodDepreciation: money(s.period),
        accumulatedDepreciation: money(s.accumulated),
        decreaseVoucherNo: 'x',
        decreaseVoucherDate: 'x',
        decreaseReason: 'x',
      };
      return {
        key: name,
        account: { name, code },
        party: null,
        heading: `${def.headings.account?.local ?? ''}: ${accountWords(
          code,
          name
        )}`,
        rows: [
          ...assets.map((c) => ({
            kind: 'entry' as const,
            cells: pick(def, c),
          })),
          { kind: 'total' as const, cells: pick(def, total) },
        ],
        ...(entriesOf.get(name)?.size
          ? { alsoReads: [...entriesOf.get(name)!.values()] }
          : {}),
        opening: money(zero()),
        debit: money(s.cost),
        credit: money(zero()),
        closing: money(zero()),
      };
    });
  const register = await fixedAssetRegister(fyo, args.toDate);
  const differences = [
    ...register.ledger.assetAccounts,
    ...register.ledger.accumulatedAccounts,
  ]
    .filter((r) => !r.balance.eq(r.register))
    .map(
      (r) =>
        `${r.account}: register ${money(r.register)}, ledger ${money(
          r.balance
        )}`
    );
  // Task fa1 (#246, lead's L-3): equal totals with entries naming no asset
  // don't tie; the amounts' lines above are unchanged.
  for (const r of register.ledger.accumulatedAccounts) {
    const rc = r.reconciliation;
    if (rc.state !== 'indeterminate') continue;
    const n = rc.unlinked.length + (rc.mixed?.entries.length ?? 0);
    differences.push(
      `${r.account}: register ${money(r.register)}, ledger ${money(
        r.balance
      )}; ${n} ${n === 1 ? 'entry names' : 'entries name'} no asset`
    );
  }
  const localWords = (w: { en: string; vi: string } | null): Label | null =>
    w ? { local: w.vi, en: w.en } : null;
  const reconciliation: BookReconciliation[] = [
    ...register.ledger.assetAccounts,
    ...register.ledger.accumulatedAccounts,
  ].map((r) => {
    const out = reconciliationOut(r.reconciliation);
    return {
      account: r.account,
      kind: r.reconciliation.kind,
      ...out,
      words: localWords(out.words),
    };
  });
  // Task vn12 (#116): a fixed asset account with a balance and no registered
  // asset is a difference too. Task fa4 (#246): the register finds them.
  for (const r of register.ledger.unregisteredAccounts) {
    const out = reconciliationOut(r.reconciliation);
    differences.push(
      `${r.account}: register ${money(r.register)}, ledger ${money(r.balance)}`
    );
    reconciliation.push({
      account: r.account,
      kind: r.reconciliation.kind,
      ...out,
      words: localWords(out.words),
    });
  }
  const cost = [...sums.values()].reduce((a, s) => a.add(s.cost), zero());
  return {
    sections,
    totals: { debit: money(cost), credit: money(zero()) },
    checks: [
      {
        id: 'register-equals-ledger',
        label: {
          local: 'Nguyên giá và hao mòn = số dư tài khoản',
          en: 'The register’s cost and depreciation = the accounts’ balances',
        },
        ties: !differences.length,
        differences,
        reconciliation,
      },
    ],
  };
}

/** The disposal entry's remark when the company wrote it, else blank. */
function ownRemark(
  remark: string | undefined,
  asset: { name: string; assetName: string }
): string {
  const words = (remark ?? '').trim();
  // Task lr1: Pacioli's remark in any of its languages is not the company's.
  return words &&
    !PRINT_LANGUAGES.some((l) => words === disposalRemark(asset, l))
    ? words
    : '';
}

/**
 * Each asset's increase voucher (S09-DNN B, C): the first live entry line
 * that names the asset on its asset account; else, for an asset not
 * brought in with an opening balance, a live ledger row debiting its
 * account with exactly its cost on or before it was put in use.
 *
 * Every asset is matched once, whatever the period or account a book is
 * read for, so a book's rows never depend on what it shows. Assets are
 * taken from the last put in use back (then by name, backwards), each
 * taking the latest row not yet taken: two assets of the same cost take
 * the entries in their own order, never crossed, and no row twice
 * (verifier-2 r122 S3 1: K4, K5, K18).
 */
async function increaseVouchers(
  fyo: Fyo,
  assets: Awaited<ReturnType<typeof fixedAssets>>
): Promise<Map<string, { type: string; no: string; date: string }>> {
  const out = new Map<string, { type: string; no: string; date: string }>();
  // A match is on or before the asset's day in use: the last such day
  // bounds every row read.
  const last = assets.reduce(
    (x, a) => (a.inServiceDate > x ? a.inServiceDate : x),
    ''
  );
  const debitsOn = new Map<string, LedgerEntry[]>();
  for (const account of new Set(assets.map((a) => a.assetAccount))) {
    debitsOn.set(
      account,
      (await ledgerRows(fyo, { account }, undefined, last)).filter((e) =>
        fyo
          .pesa(0)
          .add(e.debit ?? 0)
          .sub(e.credit ?? 0)
          .isPositive()
      )
    );
  }
  const taken = new Set<number>();
  const order = [...assets].sort(
    (x, y) =>
      y.inServiceDate.localeCompare(x.inServiceDate) ||
      y.name.localeCompare(x.name)
  );
  const unnamed: typeof assets = [];
  for (const a of order) {
    const increase = (await linesOf(fyo, a.name))
      .filter(
        (l) =>
          l.submitted &&
          l.account === a.assetAccount &&
          l.debit.sub(l.credit).isPositive()
      )
      .sort(
        (x, y) => x.date.localeCompare(y.date) || x.entry.localeCompare(y.entry)
      )[0];
    if (increase)
      out.set(a.name, {
        type: 'JournalEntry',
        no: increase.entry,
        date: increase.date,
      });
    else if (!a.openingDate) unnamed.push(a);
  }
  // A row an asset names is its own: never another's by amount.
  const named = new Set([...out.values()].map((v) => v.no));
  for (const a of unnamed) {
    const match = (debitsOn.get(a.assetAccount) ?? [])
      .filter(
        (e) =>
          !taken.has(e.name) &&
          !named.has(e.referenceName) &&
          day(e) <= a.inServiceDate &&
          fyo
            .pesa(0)
            .add(e.debit ?? 0)
            .sub(e.credit ?? 0)
            .eq(a.cost)
      )
      .pop();
    if (match) {
      taken.add(match.name);
      out.set(a.name, {
        type: match.referenceType,
        no: match.referenceName,
        date: day(match),
      });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Revenue books (#112: S1a-HKD, S2a-HKD's revenue part)               */
/* ------------------------------------------------------------------ */

const ddmmyyyy = (d: string) =>
  `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

interface RevenueLine {
  date: string;
  /** A day of till sales (lines 'tillDay'). */
  till: boolean;
  sessions: Set<string>;
  invoices: Set<string>;
  /** The document of a document's line. */
  voucher: {
    referenceType: string;
    referenceName: string;
    party: string;
  } | null;
  net: Money;
}

/** A tax row's amount where a rate gives no figure yet. */
const NO_FIGURE_YET = { local: 'chưa có số', en: 'no figure yet' };

/**
 * A revenue book: per section (the business location, or each business
 * line), a line per document, or per day of till sales; then the fixed
 * rows. Checks: the total = the trial balance's revenue accounts (credits
 * − debits), and = the till's posted sales from the documents + the other
 * revenue.
 */
async function revenueBook(
  ctx: ToolContext,
  def: AccountingBookDefinition,
  args: BookArgs
): Promise<Pick<EvaluatedBook, 'sections' | 'totals' | 'checks' | 'tie'>> {
  const { fyo } = ctx;
  const reads = def.reads as Extract<
    AccountingBookDefinition['reads'],
    { kind: 'revenue' }
  >;
  const zero = () => fyo.pesa(0);
  const money = (v: Money) => moneyToString(v);
  const vouchers = await revenueVouchers(
    fyo,
    args.fromDate,
    args.toDate,
    reads.accounts
  );
  const remarks = await remarksOf(
    fyo,
    vouchers.map((v) => ({
      referenceType: v.referenceType,
      referenceName: v.referenceName,
    })),
    { bookWords: true }
  );
  const describe = (v: NonNullable<RevenueLine['voucher']>) =>
    remarks.get(`${v.referenceType}:${v.referenceName}`) ??
    [DOCUMENT_WORDS[v.referenceType] ?? v.referenceType, v.party]
      .filter(Boolean)
      .join(' – ');
  const shares =
    reads.groupBy === 'businessLine'
      ? await businessLineShares(fyo, vouchers, reads.accounts)
      : null;
  // #134 (task hh2): a household's tax preview; null outside the table's
  // year, for a period over two years, or a company that is not a household.
  const hh = def.revenueGroups?.householdTax;
  let tax: HouseholdTaxResult | null = null;
  if (
    hh &&
    inTaxTable(args.fromDate, args.toDate) &&
    args.fromDate.slice(0, 4) === args.toDate.slice(0, 4) &&
    args.fromDate <= args.toDate
  ) {
    try {
      tax = await householdTax(fyo, args.fromDate, args.toDate);
    } catch (e) {
      if (
        (e as { details?: { reason?: string } }).details?.reason !==
        'NOT_HOUSEHOLD'
      )
        throw e;
    }
  }
  // Task vn12 (issue 116, piece 4): a micro-enterprise's revenue by the kind
  // of business the owner chose, with the Tax page's own figures.
  const micro = def.revenueGroups?.microTax;
  const kindShares = micro ? await microShares(fyo, vouchers) : null;
  const microTax = micro
    ? await microRevenueTax(fyo, args.fromDate, args.toDate)
    : null;
  const sectorOf = new Map<string, HouseholdSectorGroup>();
  for (const g of tax?.groups ?? [])
    for (const line of g.businessLines) sectorOf.set(line, g.group);
  /** A share's group: its line's sector group, or the line itself. */
  const groupKey = (line: string) =>
    sectorOf.has(line) ? `\u0002${sectorOf.get(line)}` : line;

  const LOCATION = 'location';
  const groups = new Map<string, Map<string, RevenueLine>>();
  const add = (group: string, v: typeof vouchers[number], net: Money) => {
    const till = reads.lines === 'tillDay' && !!v.tillSession;
    // A day's till line before its documents.
    const key = till
      ? `${v.date}\u0000`
      : `${v.date}\u0001${v.referenceType}\u0000${v.referenceName}`;
    const lines = groups.get(group) ?? new Map<string, RevenueLine>();
    const line = lines.get(key) ?? {
      date: v.date,
      till,
      sessions: new Set<string>(),
      invoices: new Set<string>(),
      voucher: till
        ? null
        : {
            referenceType: v.referenceType,
            referenceName: v.referenceName,
            party: v.party,
          },
      net: zero(),
    };
    if (v.tillSession) line.sessions.add(v.tillSession);
    line.invoices.add(v.referenceName);
    line.net = line.net.add(net);
    lines.set(key, line);
    groups.set(group, lines);
  };
  for (const v of vouchers) {
    if (kindShares)
      for (const s of kindShares.get(v) ?? [])
        add(s.kind ? `\u0002${s.kind}` : s.line, v, s.net);
    else if (!shares) add(LOCATION, v, v.net);
    else for (const s of shares.get(v) ?? []) add(groupKey(s.line), v, s.net);
  }

  const blank = (): Record<string, string> =>
    Object.fromEntries(def.columns.map((c) => [c.key, '']));
  const fixed = (
    kind: BookRowKind,
    label: { local: string },
    amount: string
  ): BookRow => {
    const c = blank();
    c.description = label.local;
    c.amount = amount;
    return { kind, cells: pick(def, c) };
  };
  /**
   * A tax row: the figure, or in the amount a few words and in the
   * description, which wraps, the sentence that says why there is none
   * (Product/UX vn12-9 S2-2: in the amount it ran off the printed page).
   */
  const taxRow = (
    kind: BookRowKind,
    label: { local: string },
    amount: string | null,
    why: string | undefined,
    none: string
  ): BookRow =>
    amount !== null || !why
      ? fixed(kind, label, amount ?? none)
      : fixed(kind, { local: `${label.local}. ${why}` }, NO_FIGURE_YET.local);
  const entries = (lines: Map<string, RevenueLine>) => {
    const rows: BookRow[] = [];
    let total = zero();
    for (const key of [...lines.keys()].sort()) {
      const l = lines.get(key)!;
      if (l.net.isZero()) continue;
      total = total.add(l.net);
      const c = blank();
      c.postingDate = l.date;
      c.voucherDate = l.date;
      c.voucherNo = l.till
        ? [...l.sessions].sort().join(', ')
        : l.voucher!.referenceName;
      c.description = l.till
        ? `Bán hàng tại quầy ngày ${ddmmyyyy(l.date)} (${
            l.invoices.size
          } hóa đơn)`
        : describe(l.voucher!);
      c.amount = money(l.net);
      rows.push({
        kind: 'entry',
        cells: pick(def, c),
        ...(l.voucher
          ? {
              reference: {
                referenceType: l.voucher.referenceType,
                referenceName: l.voucher.referenceName,
              },
            }
          : {}),
      });
    }
    return { rows, total };
  };
  const section = (
    key: string,
    heading: string,
    rows: BookRow[],
    credit: Money
  ): BookSection => ({
    key,
    account: null,
    party: null,
    heading,
    rows,
    opening: money(zero()),
    debit: money(zero()),
    credit: money(credit),
    closing: money(zero()),
  });

  const sections: BookSection[] = [];
  let bookTotal = zero();
  let due: Awaited<ReturnType<typeof taxDue>> | null = null;
  if (!shares) {
    const companyName =
      ((await fyo.getValue('AccountingSettings', 'companyName')) as string) ||
      '';
    const { rows, total } = entries(groups.get(LOCATION) ?? new Map());
    rows.push(fixed('total', def.rows.total, money(total)));
    bookTotal = total;
    sections.push(
      section(
        LOCATION,
        def.headings.location
          ? `${def.headings.location.local}: ${companyName}`
          : '',
        rows,
        total
      )
    );
  } else {
    const g = def.revenueGroups!;
    // #134: sector groups first, in the table's order, then the lines
    // with no group.
    const sectorRank = (k: string) =>
      k.startsWith('\u0002')
        ? microTax
          ? microTax.kinds.findIndex((x) => `\u0002${x.kind}` === k)
          : (tax?.groups ?? []).findIndex((x) => `\u0002${x.group}` === k)
        : -1;
    // #134 (verifier hh2 v1 S2-2): a sector group owing tax in the period
    // with no revenue of its own in it (the allowance moved to another
    // group as that one's revenue grew) still has its rows, so the groups
    // add up to the payable rows.
    const taxed = new Set(
      (tax?.groups ?? [])
        .filter(
          (x) =>
            (x.vat !== null && !fyo.pesa(x.vat).isZero()) ||
            (hh?.taxes === 'vatAndPit' &&
              x.pit !== null &&
              !fyo.pesa(x.pit).isZero())
        )
        .map((x) => `\u0002${x.group}`)
    );
    const names = [...new Set([...groups.keys(), ...taxed])].sort((a, b) => {
      const ra = sectorRank(a);
      const rb = sectorRank(b);
      if (ra >= 0 || rb >= 0) return ra < 0 ? 1 : rb < 0 ? -1 : ra - rb;
      return a === NO_BUSINESS_LINE
        ? 1
        : b === NO_BUSINESS_LINE
        ? -1
        : a.localeCompare(b, 'vi');
    });
    let n = 0;
    for (const name of names) {
      const { rows, total } = entries(groups.get(name) ?? new Map());
      if (!rows.length && !taxed.has(name)) continue;
      n++;
      // #116 (TT58): "Tổng cộng (n)", one number per group.
      const totalLabel = g.numberTotals
        ? { local: `${g.total.local} (${n})`, en: `${g.total.en} (${n})` }
        : g.total;
      rows.push(fixed('groupTotal', totalLabel, money(total)));
      const sector = name.startsWith('\u0002')
        ? tax?.groups.find((x) => `\u0002${x.group}` === name) ?? null
        : null;
      const kind = microTax?.kinds.find((x) => `\u0002${x.kind}` === name);
      if (hh) {
        // #134: the preview's figures, or why there is none.
        const why = !tax ? hh.yearNotInTable.local : hh.noGroup.local;
        const row = sector ? sectorGroupRow(sector.group) : null;
        if (g.vat)
          rows.push(
            sector
              ? taxRow(
                  'groupVat',
                  g.vat,
                  sector.vat,
                  row!.vatUnconfirmed?.vi,
                  g.taxNotConfirmed.local
                )
              : fixed('groupVat', g.vat, why),
            // Task vn12 (#188): what the owner's amounts took off it.
            ...(sector?.vatCut
              ? [
                  fixed(
                    'groupVatCutOff',
                    hh.vatCutOff,
                    money(fyo.pesa(sector.vatCut))
                  ),
                ]
              : []),
            // Issue 188: goods sold with the cut that came back later.
            ...(sector?.vatCutBack
              ? [
                  fixed(
                    'groupVatCutReturned',
                    hh.vatCutReturned,
                    money(fyo.pesa(sector.vatCutBack))
                  ),
                ]
              : [])
          );
        if (g.pit && hh.taxes === 'vatAndPit')
          rows.push(
            fixed(
              'groupPit',
              g.pit,
              !sector ? why : sector.pit ?? hh.pitOnIncome.local
            )
          );
      } else {
        // The figure, or why there is none: no kind chosen, or a rate that
        // gives none yet.
        const figure = (
          k: BookRowKind,
          label: { local: string },
          t?: MicroKindTax['vat']
        ) =>
          taxRow(
            k,
            label,
            t?.amount ?? null,
            t?.noFigure?.vi,
            g.taxNotConfirmed.local
          );
        if (g.vat) rows.push(figure('groupVat', g.vat, kind?.vat));
        if (g.pit)
          rows.push(figure(micro ? 'groupCit' : 'groupPit', g.pit, kind?.cit));
      }
      bookTotal = bookTotal.add(total);
      const percent = (p: string) => `${p.replace('.', ',')}%`;
      // No rate where it gives no figure (agents' VAT): the row says why.
      const sectorRates = sector
        ? [
            ...(sector.vatUnconfirmed
              ? []
              : [`GTGT ${percent(sector.vatPercent)}`]),
            ...(hh!.taxes === 'vatAndPit'
              ? [`TNCN ${percent(sector.pitPercent)}`]
              : []),
          ]
        : [];
      const rates = sectorRates.length ? ` (${sectorRates.join(', ')})` : '';
      const kindHeading = kind
        ? `${kind.words.vi}: ${kind.businessLines.join('; ')} (${[
            // No rate where the rate gives no figure: the tax row says why.
            ...(g.vat && !kind.vat.noFigure
              ? [`GTGT ${percent(kind.vat.percent)}`]
              : []),
            ...(g.pit && !kind.cit.noFigure
              ? [`TNDN ${percent(kind.cit.percent)}`]
              : []),
          ].join(', ')})`.replace(' ()', '')
        : name;
      sections.push(
        section(
          sector
            ? `sector|${sector.group}`
            : kind
            ? `kind|${kind.kind}`
            : `line|${name}`,
          `${g.lettered ? String.fromCharCode(64 + n) : n}. ${
            sector
              ? `${hh!.groupHeading.local}: ${sector.words.vi}${rates}`
              : `${
                  def.headings.businessLine?.local ?? 'Ngành nghề'
                }: ${kindHeading}`
          }`,
          rows,
          total
        )
      );
    }
    if (def.taxDue) {
      // #116 (TT58): the tax due, from the ledger.
      // 515 stands beside the CIT also when no kind has a CIT figure.
      const worked = (tax: 'vat' | 'cit') => {
        if (!microTax) return null;
        const amount = microTax.kinds.some((k) => k[tax].amount !== null)
          ? fyo.pesa(microTax.totals[tax])
          : null;
        const beside =
          tax === 'cit' && microTax.financialIncome
            ? fyo.pesa(microTax.financialIncome)
            : null;
        return amount || beside
          ? { amount, complete: microTax.totals[`${tax}Complete`], beside }
          : null;
      };
      due = await taxDue(ctx, def, args, {
        vat: worked('vat'),
        cit: worked('cit'),
      });
      sections.unshift(...due.before);
      sections.push(...due.after);
    } else if (hh && tax && tax.groups.length) {
      // #134: the preview's totals; "incomplete" when some revenue has no
      // group or no confirmed VAT rate.
      const more = tax.totals.complete ? '' : ` (${hh.incomplete.local})`;
      const vatTotal = fyo.pesa(tax.totals.vat);
      const pitTotal =
        hh.taxes === 'vatAndPit' && tax.totals.pit !== null
          ? fyo.pesa(tax.totals.pit)
          : zero();
      sections.push(
        section(
          'payable',
          g.payableHeading!.local,
          [
            fixed('payableVat', g.payableVat!, `${money(vatTotal)}${more}`),
            // Task vn12 (#188): the figure is at the full rate. A sentence
            // in the wide column (Product/UX ask 1 S3-3), no amount.
            ...(tax.vatCut && Number(tax.vatCut.cut) !== 0
              ? [
                  fixed(
                    'payableVatFull',
                    hh.vatFull,
                    money(fyo.pesa(tax.vatCut.full))
                  ),
                  fixed(
                    'payableVatCutOff',
                    hh.vatCutOff,
                    money(fyo.pesa(tax.vatCut.cut))
                  ),
                  // Some of it at the full rate: nothing entered, more than
                  // the books hold, or a period these dates cut (verifier v9:
                  // a status that changes inside a quarter).
                  ...(tax.vatCut.missing.length ||
                  tax.vatCut.dropped.length ||
                  tax.vatCut.partDates.length
                    ? [fixed('payableVatCutRest', hh.vatCutRest, '')]
                    : []),
                ]
              : args.fromDate <= HOUSEHOLD_VAT_CUT.through && !vatTotal.isZero()
              ? [
                  vatTotal.isNegative()
                    ? fixed('payableVatCutBack', hh.vatCutBack, '')
                    : fixed('payableVatCut', hh.vatCut, ''),
                ]
              : []),
            ...(tax.cutReturned
              ? [
                  ...(tax.vatCut && Number(tax.vatCut.cut) !== 0
                    ? []
                    : [
                        fixed(
                          'payableVatFullRate',
                          hh.vatFullRate,
                          money(fyo.pesa(tax.cutReturned.full))
                        ),
                      ]),
                  fixed(
                    'payableVatCutReturned',
                    hh.vatCutReturned,
                    money(fyo.pesa(tax.cutReturned.amount))
                  ),
                ]
              : []),
            ...(g.payablePit && hh.taxes === 'vatAndPit'
              ? [
                  fixed(
                    'payablePit',
                    g.payablePit,
                    tax.totals.pit === null
                      ? hh.pitOnIncome.local
                      : `${money(pitTotal)}${more}`
                  ),
                ]
              : []),
          ],
          vatTotal.add(pitTotal)
        )
      );
    } else {
      // The tax payable is not worked out (no table year; before #134,
      // Decree 68/2026 not read): its section's credit says so too, not
      // "0.00" (verifier v1 S3-1).
      // #134: no group chosen at all, or no table year.
      const why = hh
        ? tax
          ? hh.noGroup
          : hh.yearNotInTable
        : g.taxNotConfirmed;
      sections.push({
        ...section(
          'payable',
          g.payableHeading!.local,
          [
            fixed('payableVat', g.payableVat!, why.local),
            // r131: S2b-HKD has no PIT row.
            ...(g.payablePit && hh?.taxes !== 'vatOnly'
              ? [fixed('payablePit', g.payablePit, why.local)]
              : []),
          ],
          zero()
        ),
        credit: why.local,
      });
    }
  }

  // The total against the trial balance's revenue accounts, closing
  // entries left out as revenueVouchers leaves them (task 112 v2).
  const chart = await chartOf(fyo);
  const tb = await trialBalanceRows(ctx, args, false, true);
  const ledger = tb
    .filter((r) => {
      const c = chart.code(r.account);
      return !!c && reads.accounts.some((a) => c.startsWith(a));
    })
    .reduce((a, r) => a.add(r.credit).sub(r.debit), zero());
  // The total as the till's sales (from the documents) + the rest.
  const till = await tillSales(fyo, args.fromDate, args.toDate);
  const other = vouchers
    .filter((v) => !v.tillSession)
    .reduce((a, v) => a.add(v.net), zero());
  const tillPlusOther = till.total.add(other);
  return {
    sections,
    totals: { debit: money(zero()), credit: money(bookTotal) },
    checks: [
      {
        id: 'revenue-equals-ledger',
        label: {
          local:
            'Tổng doanh thu = số phát sinh tài khoản doanh thu (Bảng cân đối tài khoản)',
          en: 'The book’s revenue = the revenue accounts’ movements (trial balance)',
        },
        ties: ledger.eq(bookTotal),
        differences: ledger.eq(bookTotal)
          ? []
          : [`book ${money(bookTotal)}, trial balance ${money(ledger)}`],
      },
      {
        id: 'revenue-equals-till-plus-other',
        label: {
          local:
            'Tổng doanh thu = doanh số bán tại quầy đã ghi sổ + doanh thu khác',
          en: 'The book’s revenue = the till’s posted sales (from its invoices) + the other revenue',
        },
        ties: tillPlusOther.eq(bookTotal),
        differences: tillPlusOther.eq(bookTotal)
          ? []
          : [
              `till ${money(till.total)} + other ${money(other)} = ${money(
                tillPlusOther
              )}, book ${money(bookTotal)}`,
            ],
      },
      ...(due ? [due.check] : []),
      ...(tax ? [householdTaxCheck(fyo, tax, bookTotal)] : []),
    ],
    tie: {
      till: money(till.total),
      other: money(other),
      total: money(bookTotal),
    },
  };
}

/**
 * #134: the preview's revenue (its groups and the lines with none) = the
 * book's total, so every đồng in the book is in a group or named as having
 * none.
 */
function householdTaxCheck(
  fyo: ToolContext['fyo'],
  tax: HouseholdTaxResult,
  bookTotal: Money
) {
  const sum = [
    ...tax.groups,
    ...tax.unassigned,
    ...(tax.noLine ? [tax.noLine] : []),
  ].reduce((a, x) => a.add(fyo.pesa(x.revenue)), fyo.pesa(0));
  const ties = sum.eq(bookTotal);
  return {
    id: 'household-tax-revenue',
    label: {
      local:
        'Doanh thu theo nhóm ngành nghề (kể cả ngành nghề chưa chọn nhóm) = tổng doanh thu của sổ',
      en: 'The tax preview’s revenue by sector group (and lines with none) = the book’s total',
    },
    ties,
    differences: ties
      ? []
      : [`groups ${moneyToString(sum)}, book ${moneyToString(bookTotal)}`],
  };
}

/* ------------------------------------------------------------------ */
/* A definition's own checks                                           */
/* ------------------------------------------------------------------ */

/**
 * What is wrong with a book's definition, one line each (none: it is
 * sound): a column twice, a letter twice, a column the engine does not
 * fill for what the book reads, a ledger book with no amount column, a
 * day's balance without a balance column.
 */
export function bookIssues(def: AccountingBookDefinition): string[] {
  const out: string[] = [];
  const keys = def.columns.map((c) => c.key);
  const codes = def.columns.map((c) => c.code);
  const twice = (xs: string[]) => [
    ...new Set(xs.filter((x, i) => xs.indexOf(x) !== i)),
  ];
  for (const k of twice(keys)) out.push(`column ${k} is there twice`);
  for (const c of twice(codes)) out.push(`letter ${c} is there twice`);
  const allowed: readonly string[] =
    def.reads.kind === 'fixedAssets'
      ? ASSET_BOOK_COLUMNS
      : def.reads.kind === 'revenue'
      ? REVENUE_BOOK_COLUMNS
      : def.reads.kind === 'vat'
      ? VAT_BOOK_COLUMNS
      : def.reads.kind === 'stock'
      ? STOCK_BOOK_COLUMNS
      : def.reads.kind === 'costs'
      ? REVENUE_BOOK_COLUMNS
      : def.reads.kind === 'foreignDebts'
      ? FOREIGN_DEBT_BOOK_COLUMNS
      : LEDGER_BOOK_COLUMNS;
  for (const k of keys)
    if (!allowed.includes(k))
      out.push(`column ${k} is not filled for a ${def.reads.kind} book`);
  if (def.reads.kind !== 'fixedAssets' && !keys.some((k) => AMOUNT.has(k)))
    out.push('a ledger book needs an amount column');
  if (def.balanceEach === 'day' && !keys.includes('balance'))
    out.push("balanceEach 'day' needs the balance column");
  if (def.monthly && def.reads.kind !== 'accounts')
    out.push('monthly rows are for a book of accounts');
  if (def.reads.kind === 'revenue' && !keys.includes('amount'))
    out.push('a revenue book needs the amount column');
  if (
    def.reads.kind === 'revenue' &&
    def.reads.groupBy === 'businessLine' &&
    !def.revenueGroups
  )
    out.push('a revenue book by business line needs its group rows');
  // #116 (116-2): the tax due's rows replace the payable rows; 116-3: a
  // costs book (S2b-DNSN) has them too.
  if (def.taxDue && def.reads.kind !== 'revenue' && def.reads.kind !== 'costs')
    out.push('the tax due is for a revenue or costs book');
  // #116 (116-3).
  if (def.reads.kind === 'costs') {
    if (!keys.includes('amount'))
      out.push('a costs book needs the amount column');
    if (!def.costKinds?.length || !def.costRows)
      out.push('a costs book needs its kinds and fixed rows');
    // r131 (S2c-HKD): a tax row needs the words for its unread rate.
    if (def.costRows?.tax && !def.costRows.taxNotConfirmed)
      out.push("a costs book's tax row needs its not-confirmed words");
  }
  if (def.reads.kind === 'stock') {
    for (const k of ['inQuantity', 'inValue', 'outQuantity', 'outValue'])
      if (!keys.includes(k as BookColumn))
        out.push(`a stock book needs the ${k} column`);
    if (!def.stockRows || !def.rows.opening || !def.rows.closing)
      out.push(
        'a stock book needs its opening, closing and price difference rows'
      );
  }
  if (
    def.revenueGroups &&
    !def.taxDue &&
    !(def.revenueGroups.payableHeading && def.revenueGroups.payableVat)
  )
    out.push(
      'a revenue book by business line needs its payable rows, or the tax due'
    );
  // #116 (116-2).
  if (def.parts && def.reads.kind !== 'accounts')
    out.push('parts are for a book of accounts');
  if (def.parts && def.monthly) out.push('a book in parts has no monthly rows');
  // #116 (116-4).
  for (const c of def.columns.filter((x) => x.from)) {
    if (def.reads.kind !== 'accounts')
      out.push(`column ${c.key} from ${c.from!.key} is for a book of accounts`);
    if (!c.from!.accounts.length)
      out.push(`column ${c.key} from ${c.from!.key} names no accounts`);
  }
  if (def.reads.kind === 'vat' && !def.vatRows)
    out.push('a VAT book needs its fixed rows (vatRows)');
  return out;
}
