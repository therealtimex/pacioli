/**
 * Issue 204 (task vn10): the books of debts in a foreign currency, S13-DNN
 * (131, 331) and S14-DNN (136, 138, 141, 334, 336, 338) under Circular 133,
 * S32-DN and S33-DN under Circular 99. One section per account, party and
 * currency; each row in the currency and in đồng, with its rate (the form's
 * column 1: đồng = rate × foreign amount, so the rate the row was posted at).
 *
 * The ledger keeps a foreign amount on some rows only, so each row's comes
 * from the first of these that holds (probe in team/task/vn10/SOURCES-204.md):
 * 1. `row`: the ledger row's own (a journal line settling a foreign invoice,
 *    a line on an account kept in a currency). Rate = đồng ÷ foreign.
 * 2. `invoice`: an invoice or credit note in a foreign currency, whose row on
 *    the account and party is its only one there and is its whole total: the
 *    document's grand total, at its rate.
 * 3. `revaluation`: a year-end revaluation's line (in the currency, no
 *    foreign amount): đồng only, rate blank.
 * 4. `moneyLine` (the lead's answer, LEAD-ANSWER-204-advance.md, with its
 *    addendum): an entry that names no invoice, such as an advance before
 *    any invoice, when the voucher has exactly one line on the account and
 *    only that line names a party, exactly one line in a foreign currency,
 *    on cash or a bank, and no other line but the exchange difference the
 *    posting generated; and the account line's đồng are the bank line's
 *    (money in), or, beside a generated exchange line (money out of the
 *    currency, posted at its book rate), the bank line's foreign amount ×
 *    its own rate, exactly. That line's amount, at the voucher's rate.
 *    Never a share worked out; a fee, a split or a hand-made exchange line
 *    is refused.
 * 5. Otherwise none (`foreignMissing` says why): in the party's currency's
 *    section, marked, and named by a check, when the party is kept in a
 *    foreign currency; else the row is a debt in đồng, outside this book and
 *    counted only in the tie to the party book.
 */
import {
  atStoredRate,
  printedRate,
  toBooks,
} from 'models/baseModels/Invoice/bookRate';
import {
  foreignInvoicePosition,
  isForeignCurrencyDoc,
} from 'models/baseModels/Invoice/foreignInvoice';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import type { AccountingBookDefinition } from 'regional/books/types';
import type { Label } from 'regional/forms/types';
import { LedgerEntry } from 'reports/types';
import {
  booksStartDate,
  bookStartOpeningRowsOn,
} from 'reports/statements/ledger';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { companyCurrency } from '../helpers';
import { dongOnForeignBooks } from '../vndRate';
import { remarksOf } from '../ledgerAccounts';
import { moneyToString } from '../money';
import { ledgerRows } from '../tools/statements';
import type { ToolContext } from '../types';
import {
  accountWords,
  BookArgs,
  BookCheck,
  BookCheckItem,
  BookRow,
  BookRowKind,
  BookSection,
  chartOf,
  DOCUMENT_WORDS,
  EvaluatedBook,
  ForeignMissing,
  pick,
  resolveFilterAccount,
  takes,
  trialBalanceRows,
} from './engine';

type Raw = Record<string, unknown>;

/** A row of the book, with its foreign amount (or why there is none). */
interface Classified {
  e: LedgerEntry;
  /** The taken account: the highest one in its lineage the book reads. */
  account: string;
  party: string;
  /** Signed: + debit, − credit, in đồng. */
  net: Money;
  /** The section's currency; null: a debt in đồng, outside the book. */
  currency: string | null;
  /** Signed like `net`, in `currency`; null when not recorded. */
  foreign: Money | null;
  rate: string;
  from: NonNullable<BookRow['foreignFrom']>;
  missing?: ForeignMissing;
  /**
   * The foreign invoices the row belongs to, if any: more than one when the
   * ledger merged a voucher's lines for several invoices into the row.
   */
  invoices?: { schemaName: string; name: string }[];
}

/** Local words added to a row's description. */
const MARK: Partial<Record<Classified['from'], string>> = {
  moneyLine: 'nguyên tệ theo dòng tiền cùng chứng từ',
  setOff: 'nguyên tệ theo các dòng cấn trừ hóa đơn cùng chứng từ',
  oldPayment: 'nguyên tệ ước tính theo tỷ giá của hóa đơn',
  revaluation: 'đánh giá lại, chỉ có số đồng',
  none: 'không ghi nhận nguyên tệ',
};

/** Why a row has no foreign amount, for the check's lines. */
export const FOREIGN_MISSING_WORDS: Record<ForeignMissing, Label> = {
  noForeignLine: {
    local: 'chứng từ không có dòng tiền bằng ngoại tệ',
    en: 'the voucher has no cash or bank line in a foreign currency',
  },
  twoForeignLines: {
    local: 'chứng từ có hơn một dòng bằng ngoại tệ',
    en: 'the voucher has more than one line in a foreign currency',
  },
  otherLines: {
    local: 'chứng từ có dòng khác trên tài khoản hoặc đối tượng khác',
    en: 'the voucher has another line on the account, or another party',
  },
  extraLines: {
    local: 'chứng từ có dòng khác (phí, chênh lệch tỷ giá ghi tay)',
    en: 'the voucher has another line (a fee, an exchange line made by hand)',
  },
  amountsDiffer: {
    local: 'số đồng của dòng tiền khác (phí hoặc tách dòng)',
    en: 'the money line’s đồng differ (a fee or a split)',
  },
  invoiceRows: {
    local: 'các dòng của hóa đơn trên tài khoản không bằng tổng hóa đơn',
    en: 'the invoice’s rows on the account are not its whole total',
  },
  adjustment: {
    local: 'điều chỉnh chỉ có số đồng trên tài khoản ngoại tệ',
    en: 'an adjustment in đồng only on a foreign-currency account',
  },
  notKept: {
    local: 'chứng từ không giữ số nguyên tệ',
    en: 'the document keeps no foreign amount',
  },
};

const CURRENCY_HEADING: Label = { local: 'Loại ngoại tệ', en: 'Currency' };
const INVOICES = new Set<string>([
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
]);

export async function foreignDebtsBook(
  ctx: ToolContext,
  def: AccountingBookDefinition,
  args: BookArgs
): Promise<Pick<EvaluatedBook, 'sections' | 'totals' | 'checks'>> {
  const { fyo } = ctx;
  const reads = def.reads as Extract<
    AccountingBookDefinition['reads'],
    { kind: 'foreignDebts' }
  >;
  const base = companyCurrency(fyo);
  const zero = () => fyo.pesa(0);
  const p = (v: unknown) =>
    fyo.pesa(v === null || v === undefined || v === '' ? 0 : String(v));
  const money = (v: Money) => moneyToString(v);
  const decimalsOf = (c: string) => getCurrencyMinorUnit(c)?.decimals ?? 2;
  /** An exact decimal string in `c`'s minor unit (pesa's round). */
  const inCurrency = (v: Money, c: string) => v.round(decimalsOf(c));
  /** Issue 276: đồng on other books, the đồng for one unit of theirs. */
  const rateText = (r: number, c: string) => {
    if (!Number.isFinite(r) || !(r > 0)) return '';
    return dongOnForeignBooks(fyo, c)
      ? printedRate(r) ?? String(Number((1 / r).toFixed(2)))
      : String(Number(r.toFixed(6)));
  };
  const chart = await chartOf(fyo);
  const codeOrName = (a: string) => chart.code(a) ?? a;
  const day = (e: LedgerEntry) => e.date!.toISOString().slice(0, 10);
  const netOf = (e: LedgerEntry) =>
    zero()
      .add(e.debit ?? 0)
      .sub(e.credit ?? 0);

  // As the party book (engine ledgerBook): the entries that start the books
  // are the opening of a range that starts on their day.
  const booksStart = await booksStartDate(fyo);
  const starters = booksStart
    ? new Set(
        (await bookStartOpeningRowsOn(fyo, booksStart)).map(
          (r) => r.referenceName
        )
      )
    : new Set<string>();
  const isBefore = (e: LedgerEntry) =>
    day(e) < args.fromDate ||
    (args.fromDate === booksStart &&
      day(e) === booksStart &&
      e.referenceType === 'JournalEntry' &&
      starters.has(e.referenceName));

  const filterAccount = args.account
    ? await resolveFilterAccount(fyo, args.account)
    : null;
  const takenOf = (account: string): string | null => {
    const line = chart.lineages.get(account) ?? [account];
    if (!takes(chart.code(account), reads.accounts, undefined)) return null;
    if (filterAccount && !line.includes(filterAccount)) return null;
    const taken = line
      .map((name) => ({ name, code: chart.code(name) }))
      .filter((x) => takes(x.code, reads.accounts, undefined))
      .sort((x, y) => (x.code ?? '').length - (y.code ?? '').length)[0];
    return taken?.name ?? account;
  };

  const all = await ledgerRows(fyo, {}, undefined, args.toDate);
  const mine = all.filter(
    (e) =>
      takenOf(e.account) !== null &&
      (args.party === undefined || (e.party || '') === args.party)
  );

  /* What the ledger, the documents and the vouchers keep. */
  const ownForeign = new Map<number, { currency: string; net: Money }>();
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['name', 'currency', 'foreignDebit', 'foreignCredit'],
    filters: { reverted: false, date: ['<=', `${args.toDate}T23:59:59.999Z`] },
  })) as Raw[]) {
    const currency = String(r.currency ?? '');
    if (!currency || currency === base) continue;
    ownForeign.set(Number(r.name), {
      currency,
      net: p(r.foreignDebit).sub(p(r.foreignCredit)),
    });
  }
  const namesOf = (type: string) => [
    ...new Set(
      mine.filter((e) => e.referenceType === type).map((e) => e.referenceName)
    ),
  ];
  const docs = new Map<string, Raw>();
  for (const type of INVOICES) {
    const names = namesOf(type);
    if (!names.length) continue;
    for (const d of (await fyo.db.getAllRaw(type, {
      fields: [
        'name',
        'currency',
        'exchangeRate',
        'grandTotal',
        'baseGrandTotal',
        'returnAgainst',
      ],
      filters: { name: ['in', names] },
    })) as Raw[])
      docs.set(`${type}:${String(d.name)}`, d);
  }
  const entries = namesOf('JournalEntry');
  const lines = new Map<string, Raw[]>();
  const entryType = new Map<string, string>();
  if (entries.length) {
    for (const l of (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: [
        'parent',
        'account',
        'party',
        'debit',
        'credit',
        'currency',
        'foreignDebit',
        'foreignCredit',
        'exchangeRate',
        'fxAdjustment',
        'isExchangeDifference',
        'referenceType',
        'referenceName',
      ],
      filters: { parent: ['in', entries] },
    })) as Raw[]) {
      const k = String(l.parent);
      lines.set(k, [...(lines.get(k) ?? []), l]);
    }
    for (const j of (await fyo.db.getAllRaw('JournalEntry', {
      fields: ['name', 'entryType'],
      filters: { name: ['in', entries] },
    })) as Raw[])
      entryType.set(String(j.name), String(j.entryType ?? ''));
  }
  const accounts = new Map<string, { currency: string; type: string }>();
  for (const a of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'currency', 'accountType'],
  })) as Raw[])
    accounts.set(String(a.name), {
      currency: String(a.currency ?? ''),
      type: String(a.accountType ?? ''),
    });
  const partyCurrency = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Party', {
    fields: ['name', 'currency'],
  })) as Raw[])
    if (isForeignCurrencyDoc(fyo, r.currency))
      partyCurrency.set(String(r.name), String(r.currency));

  /** A journal line's đồng, signed: + debit, − credit. */
  const lineNet = (l: Raw) => p(l.debit).sub(p(l.credit));
  /** A book row read from one journal line of a merged ledger row (below). */
  const lineFor = new Map<number, Raw>();
  /** The journal line a ledger row came from. */
  const lineOf = (e: LedgerEntry): Raw | undefined =>
    lineFor.get(e.name) ??
    (lines.get(e.referenceName) ?? []).find(
      (l) =>
        l.account === e.account &&
        String(l.party ?? '') === (e.party || '') &&
        lineNet(l).eq(netOf(e))
    );
  /**
   * The journal lines a ledger row came from: its one line, or (verifier
   * v2, S2) the voucher's lines on its account, party and side that the
   * ledger merged into it, when their đồng add up to the row's. Else none.
   */
  const linesOf = (e: LedgerEntry): Raw[] => {
    const one = lineOf(e);
    if (one) return [one];
    const net = netOf(e);
    const merged = (lines.get(e.referenceName) ?? []).filter(
      (l) =>
        l.account === e.account &&
        String(l.party ?? '') === (e.party || '') &&
        !lineNet(l).isZero() &&
        lineNet(l).isNegative() === net.isNegative()
    );
    return merged.length > 1 &&
      merged.reduce((sum, l) => sum.add(lineNet(l)), zero()).eq(net)
      ? merged
      : [];
  };
  /**
   * The lead and verifier v3: the ledger merges a voucher's lines on one
   * account, party and side into one row. Such a row is read line by line,
   * one book row per journal line, as the form lists them: a line against a
   * foreign invoice keeps its own foreign amount and invoice; a line on
   * account goes through the set-off and bank-line rules, else đồng only,
   * named. Its rows take names below 0, which no ledger row has.
   */
  let virtual = 0;
  const read: LedgerEntry[] = [];
  for (const e of mine) {
    const ls = e.referenceType === 'JournalEntry' ? linesOf(e) : [];
    if (ls.length < 2) {
      read.push(e);
      continue;
    }
    for (const l of ls) {
      const name = --virtual;
      read.push({ ...e, name, debit: p(l.debit), credit: p(l.credit) });
      lineFor.set(name, l);
      const f = p(l.foreignDebit).sub(p(l.foreignCredit));
      if (isForeignCurrencyDoc(fyo, l.currency) && !f.isZero())
        ownForeign.set(name, { currency: String(l.currency), net: f });
    }
  }
  /** Rows of one document on one taken account and party. */
  const docRows = new Map<string, LedgerEntry[]>();
  for (const e of mine) {
    const k = `${e.referenceType}:${e.referenceName}\u0000${String(
      takenOf(e.account)
    )}\u0000${e.party || ''}`;
    docRows.set(k, [...(docRows.get(k) ?? []), e]);
  }

  /**
   * The lead's addendum 2: a set-off voucher read exactly. The row's line
   * names no invoice; every other line on its account and party is against
   * an invoice in one foreign currency, and any other line is an exchange
   * difference the posting generated. The row takes those lines' foreign
   * amounts, summed, on its own side, at its own đồng ÷ that sum. Else null:
   * the bank-line rule, then đồng only, named.
   */
  const setOff = (
    e: LedgerEntry,
    self: Raw | undefined
  ): { currency: string; foreign: Money; rate: string } | null => {
    if (!self) return null;
    const ls = lines.get(e.referenceName) ?? [];
    const taken = takenOf(e.account);
    const party = e.party || '';
    const against = ls.filter(
      (l) =>
        l !== self &&
        takenOf(String(l.account)) === taken &&
        String(l.party ?? '') === party
    );
    const foreignOf = (l: Raw) => p(l.foreignDebit).sub(p(l.foreignCredit));
    if (
      !against.length ||
      !against.every(
        (l) =>
          INVOICES.has(String(l.referenceType ?? '')) &&
          isForeignCurrencyDoc(fyo, l.currency) &&
          !foreignOf(l).isZero()
      ) ||
      new Set(against.map((l) => String(l.currency))).size !== 1 ||
      ls.some(
        (l) =>
          l !== self && !against.includes(l) && !Number(l.isExchangeDifference)
      )
    )
      return null;
    const foreign = against
      .reduce((sum, l) => sum.add(foreignOf(l)), zero())
      .neg();
    const net = lineNet(self);
    if (
      foreign.isZero() ||
      net.isZero() ||
      foreign.isNegative() !== net.isNegative()
    )
      return null;
    return {
      currency: String(against[0].currency),
      foreign,
      rate: rateText(
        net.abs().float / foreign.abs().float,
        String(against[0].currency)
      ),
    };
  };

  /** Rule 4: the voucher's one foreign money line, or why not. */
  const moneyLine = (
    e: LedgerEntry
  ):
    | { line: Raw; currency: string; rate: string }
    | { missing: ForeignMissing } => {
    const ls = lines.get(e.referenceName) ?? [];
    const taken = takenOf(e.account);
    const onAccount = ls.filter(
      (l) => takenOf(String(l.account)) === taken && taken !== null
    );
    const withParty = ls.filter((l) => String(l.party ?? ''));
    if (onAccount.length !== 1 || withParty.length > 1)
      return { missing: 'otherLines' };
    const foreignLines = ls.filter((l) => {
      const c = accounts.get(String(l.account))?.currency ?? '';
      return (
        (isForeignCurrencyDoc(fyo, c) ||
          isForeignCurrencyDoc(fyo, l.currency)) &&
        l !== onAccount[0]
      );
    });
    if (!foreignLines.length) return { missing: 'noForeignLine' };
    if (foreignLines.length > 1) return { missing: 'twoForeignLines' };
    const [line] = foreignLines;
    const a = accounts.get(String(line.account));
    if (
      !a ||
      !['Bank', 'Cash'].includes(a.type) ||
      Number(line.fxAdjustment) ||
      Number(line.isExchangeDifference)
    )
      return { missing: 'noForeignLine' };
    const generated = ls.filter((l) => Number(l.isExchangeDifference));
    if (
      ls.some((l) => l !== onAccount[0] && l !== line && !generated.includes(l))
    )
      return { missing: 'extraLines' };
    const currency = a.currency || String(line.currency);
    const foreign = p(line.foreignDebit).sub(p(line.foreignCredit)).abs();
    if (!generated.length) {
      if (!lineNet(line).neg().eq(netOf(e)))
        return { missing: 'amountsDiffer' };
      return {
        line,
        currency,
        rate: rateText(netOf(e).abs().float / foreign.float, currency),
      };
    }
    // Money out of the currency: the bank line at its book rate, the
    // difference generated; the account line at the voucher's own rate.
    const atRate = toBooks(foreign, line.exchangeRate, decimalsOf(base));
    // A payment saved before issue 276 keeps the amount it was saved with.
    const before = atStoredRate(foreign, line.exchangeRate, decimalsOf(base));
    if (
      !Number(line.exchangeRate) ||
      ![atRate, before].some((x) => x.eq(netOf(e).abs())) ||
      lineNet(line).isNegative() === netOf(e).isNegative()
    )
      return { missing: 'amountsDiffer' };
    return {
      line,
      currency,
      rate: rateText(Number(line.exchangeRate), currency),
    };
  };

  /**
   * Issue 432: a payment that Frappe Books recorded on foreign invoices, in
   * đồng only: what it counts for on its own day, at the invoice's rate. Where
   * an entry pays more than that leaves, the estimate gives way on the entry's
   * day, in a row of its own (`gaveWay`): so a day's balance is the same in
   * every book, and the last one is what the open invoices owe.
   */
  const oldPayments = new Map<number, Partial<Classified>>();
  const gaveWay = new Map<number, Classified[]>();
  const invoicesOf = new Map<
    LedgerEntry,
    { schemaName: string; name: string }[]
  >();
  for (const e of read) {
    if (e.referenceType !== 'Payment') continue;
    const of = new Map<string, { schemaName: string; name: string }>();
    for (const f of (await fyo.db.getAllRaw('PaymentFor', {
      fields: ['referenceType', 'referenceName'],
      filters: { parent: e.referenceName },
    })) as Raw[])
      of.set(`${String(f.referenceType)}:${String(f.referenceName)}`, {
        schemaName: String(f.referenceType),
        name: String(f.referenceName),
      });
    invoicesOf.set(e, [...of.values()]);
  }
  const settled = new Map(
    [...invoicesOf.values()]
      .flat()
      .map((of) => [`${of.schemaName}:${of.name}`, of])
  );
  /** Per payment and invoice: [đồng, foreign amount, currency]. */
  const counts = new Map<string, [Money, Money, string]>();
  for (const [key, of] of settled) {
    const on = (day: string) =>
      foreignInvoicePosition(fyo, of.schemaName, of.name, undefined, [], day);
    const old = (await on(args.toDate))?.old;
    if (!old) continue;
    const entries = read.filter(
      (e) =>
        e.referenceType === 'JournalEntry' &&
        linesOf(e).some(
          (l) =>
            l.referenceType === of.schemaName && l.referenceName === of.name
        )
    );
    const days = new Set([
      ...old.each.map((one) => one.day),
      ...entries.map((e) => day(e)),
    ]);
    const shown = old.each.map((one) => ({ ...one, foreign: one.estimate }));
    let gave = zero();
    let currency = '';
    for (const d of [...days].sort()) {
      const at = await on(d);
      if (!at?.old) continue;
      currency = at.currency;
      const now = at.old.paidForeign.sub(at.old.counted);
      const more = now.sub(gave);
      gave = now;
      if (more.isZero()) continue;
      const by = entries.filter((e) => day(e) === d).pop();
      if (!by) {
        // Paid in full before: this payment itself counts for less.
        const own = shown.filter((one) => one.day === d).pop()!;
        own.foreign = own.foreign.sub(more);
        continue;
      }
      const sales = of.schemaName === ModelNameEnum.SalesInvoice;
      gaveWay.set(by.name, [
        ...(gaveWay.get(by.name) ?? []),
        {
          e: { ...by, name: --virtual, debit: zero(), credit: zero() },
          account: takenOf(by.account)!,
          party: by.party || '',
          net: zero(),
          currency,
          foreign: sales ? more : more.neg(),
          rate: '',
          from: 'oldPayment',
          invoices: [of],
        },
      ]);
    }
    for (const one of shown) {
      const k = `${one.payment}\u0000${key}`;
      const [paid, foreign] = counts.get(k) ?? [zero(), zero()];
      counts.set(k, [paid.add(one.paid), foreign.add(one.foreign), currency]);
    }
  }
  for (const [e, of] of invoicesOf) {
    const net = netOf(e);
    let paid = zero();
    let foreign = zero();
    const currencies = new Set<string | undefined>();
    for (const i of of) {
      const own = counts.get(
        `${e.referenceName}\u0000${i.schemaName}:${i.name}`
      );
      currencies.add(own?.[2]);
      paid = paid.add(own?.[0] ?? zero());
      foreign = foreign.add(own?.[1] ?? zero());
    }
    // Not told when a part isn't on a foreign invoice, in one currency.
    const [currency] = currencies;
    if (currencies.size !== 1 || !currency || !paid.eq(net.abs())) continue;
    oldPayments.set(e.name, {
      currency,
      foreign: net.isNegative() ? foreign.neg() : foreign,
      rate: foreign.isZero()
        ? ''
        : rateText(net.abs().float / foreign.float, currency),
      invoices: of,
    });
  }

  const classify = (e: LedgerEntry): Classified => {
    const account = takenOf(e.account)!;
    const party = e.party || '';
    const net = netOf(e);
    const row = (x: Partial<Classified>): Classified => ({
      e,
      account,
      party,
      net,
      currency: null,
      foreign: null,
      rate: '',
      from: 'none',
      ...x,
    });
    const missing = (why: ForeignMissing, currency?: string): Classified =>
      row({
        currency: currency ?? partyCurrency.get(party) ?? null,
        missing: why,
      });
    const own = ownForeign.get(e.name);
    const line = e.referenceType === 'JournalEntry' ? lineOf(e) : undefined;
    const from = e.referenceType === 'JournalEntry' ? linesOf(e) : [];
    const invoices =
      from.length &&
      from.every((l) => INVOICES.has(String(l.referenceType ?? '')))
        ? from.map((l) => ({
            schemaName: String(l.referenceType),
            name: String(l.referenceName),
          }))
        : undefined;
    if (own) {
      if (!own.net.isZero())
        return row({
          currency: own.currency,
          foreign: own.net,
          rate: rateText(net.abs().float / own.net.abs().float, own.currency),
          from: 'row',
          invoices,
        });
      if (entryType.get(e.referenceName) === 'Exchange Rate Revaluation')
        return row({ currency: own.currency, from: 'revaluation', invoices });
      return missing('adjustment', own.currency);
    }
    if (INVOICES.has(e.referenceType)) {
      const d = docs.get(`${e.referenceType}:${e.referenceName}`);
      if (!d || !isForeignCurrencyDoc(fyo, d.currency)) return row({}); // a debt in đồng
      const currency = String(d.currency);
      const original = String(d.returnAgainst ?? '') || e.referenceName;
      const ofDoc = { schemaName: e.referenceType, name: original };
      const rows =
        docRows.get(
          `${e.referenceType}:${e.referenceName}\u0000${account}\u0000${party}`
        ) ?? [];
      if (rows.length !== 1 || !net.abs().eq(p(d.baseGrandTotal).abs()))
        return { ...missing('invoiceRows', currency), invoices: [ofDoc] };
      const total = p(d.grandTotal).abs();
      return row({
        currency,
        foreign: net.isNegative() ? total.neg() : total,
        rate: rateText(Number(d.exchangeRate), currency),
        from: 'invoice',
        invoices: [ofDoc],
      });
    }
    if (e.referenceType === 'JournalEntry') {
      const set = setOff(e, line);
      if (set) return row({ ...set, from: 'setOff' });
      const m = moneyLine(e);
      if ('missing' in m) return missing(m.missing);
      const f = p(m.line.foreignDebit).sub(p(m.line.foreignCredit)).neg();
      if (f.isZero()) return missing('noForeignLine');
      return row({
        currency: m.currency,
        foreign: f,
        rate: m.rate,
        from: 'moneyLine',
      });
    }
    const old = oldPayments.get(e.name);
    if (old) return row({ ...old, from: 'oldPayment' });
    return missing('notKept');
  };

  const rows = read.flatMap((e) => [
    classify(e),
    ...(gaveWay.get(e.name) ?? []),
  ]);
  /* The parties in the book: kept in a foreign currency, or with a row in one. */
  const inBook = new Set<string>();
  for (const r of rows)
    if (r.currency) inBook.add(`${r.account}\u0000${r.party}`);

  const remarks = await remarksOf(
    fyo,
    rows
      .filter((r) => !isBefore(r.e))
      .map((r) => ({
        referenceType: r.e.referenceType,
        referenceName: r.e.referenceName,
      })),
    { bookWords: true }
  );
  const describe = (r: Classified) => {
    const text =
      remarks.get(`${r.e.referenceType}:${r.e.referenceName}`) ??
      [DOCUMENT_WORDS[r.e.referenceType] ?? r.e.referenceType, r.party]
        .filter(Boolean)
        .join(' – ');
    const mark = MARK[r.from];
    return mark ? `${text} (${mark})` : text;
  };
  /** The voucher's other side: its accounts' codes. */
  const contraOf = (r: Classified) => {
    const debitSide = !r.net.isNegative();
    const codes = all
      .filter(
        (x) =>
          x.referenceType === r.e.referenceType &&
          x.referenceName === r.e.referenceName &&
          !netOf(x).isZero() &&
          !netOf(x).isNegative() !== debitSide
      )
      .map((x) => codeOrName(x.account));
    return [...new Set(codes)].join(', ');
  };

  /* Sections: account, party, currency. */
  const groups = new Map<string, Classified[]>();
  const dongOnly = new Map<string, Classified[]>();
  for (const r of rows) {
    const pair = `${r.account}\u0000${r.party}`;
    if (!inBook.has(pair)) continue;
    if (!r.currency) {
      dongOnly.set(pair, [...(dongOnly.get(pair) ?? []), r]);
      continue;
    }
    const k = `${pair}\u0000${r.currency}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }

  const blank = (): Record<string, string> =>
    Object.fromEntries(def.columns.map((c) => [c.key, '']));
  const sections: BookSection[] = [];
  const missingLines: string[] = [];
  const missingItems: BookCheckItem[] = [];
  const zeroLeft: string[] = [];
  const zeroItems: BookCheckItem[] = [];
  const invoiceDiffs: string[] = [];
  let bookDebit = zero();
  let bookCredit = zero();
  const sums = new Map<
    string,
    { opening: Money; debit: Money; credit: Money; closing: Money }
  >();
  const addSums = (pair: string, rs: Classified[]) => {
    const s = sums.get(pair) ?? {
      opening: zero(),
      debit: zero(),
      credit: zero(),
      closing: zero(),
    };
    for (const r of rs) {
      if (isBefore(r.e)) s.opening = s.opening.add(r.net);
      else if (r.net.isNegative()) s.credit = s.credit.sub(r.net);
      else s.debit = s.debit.add(r.net);
      s.closing = s.closing.add(r.net);
    }
    sums.set(pair, s);
  };
  for (const [pair, rs] of dongOnly) addSums(pair, rs);

  for (const [key, rs] of groups) {
    const [account, party, currency] = key.split('\u0000');
    addSums(`${account}\u0000${party}`, rs);
    const before = rs.filter((r) => isBefore(r.e));
    const period = rs.filter((r) => !isBefore(r.e));
    const sum = (xs: Classified[], f: (r: Classified) => Money | null) =>
      xs.reduce((a, r) => a.add(f(r) ?? zero()), zero());
    const opening = sum(before, (r) => r.net);
    const openingForeign = sum(before, (r) => r.foreign);
    if (opening.isZero() && openingForeign.isZero() && !period.length) continue;
    const heading = [
      def.headings.account
        ? `${def.headings.account.local}: ${accountWords(
            chart.code(account),
            account
          )}`
        : '',
      def.headings.party
        ? `${def.headings.party.local}: ${party || '(không có đối tượng)'}`
        : '',
      `${(def.headings.currency ?? CURRENCY_HEADING).local}: ${currency}`,
    ]
      .filter(Boolean)
      .join('; ');
    const out: BookRow[] = [];
    const balance = (
      c: Record<string, string>,
      v: Money,
      f: Money,
      opening = false
    ) => {
      if (v.isNegative()) c.balanceCredit = money(v.neg());
      else if (!v.isZero() || f.isZero()) c.balanceDebit = money(v);
      if (f.isNegative())
        c.foreignBalanceCredit = inCurrency(f.neg(), currency);
      // Follow-up S3-1 (c): after the opening, 0 in the currency beside the
      // đồng left, on its side, so the row says what the zero-left check
      // says. An opening in đồng only stays blank: its rows recorded none.
      else if (f.isZero() && !v.isZero()) {
        if (opening) return;
        if (v.isNegative()) c.foreignBalanceCredit = inCurrency(f, currency);
        else c.foreignBalanceDebit = inCurrency(f, currency);
      } else c.foreignBalanceDebit = inCurrency(f, currency);
    };
    const fixed = (
      kind: BookRowKind,
      label: Label | undefined,
      fill?: (c: Record<string, string>) => void
    ) => {
      if (!label) return;
      const c = blank();
      c.description = label.local;
      fill?.(c);
      out.push({ kind, cells: pick(def, c) });
    };
    fixed('opening', def.rows.opening, (c) =>
      balance(c, opening, openingForeign, true)
    );
    // Follow-up S3-1 (b): named rows the opening balance folds in, marked
    // there as a row of their own is.
    const inside = before.filter((r) => r.missing);
    const openingRow = out.find((r) => r.kind === 'opening');
    if (openingRow && inside.length) {
      openingRow.inside = inside.map((r) => ({
        referenceType: r.e.referenceType,
        referenceName: r.e.referenceName,
      }));
      if ('description' in openingRow.cells)
        openingRow.cells.description += ` (gồm ${inside
          .map((r) => r.e.referenceName)
          .join(', ')}: ${MARK.none ?? ''})`;
    }
    fixed('movements', def.rows.movements);
    let running = opening;
    let runningForeign = openingForeign;
    let debit = zero();
    let credit = zero();
    let foreignDebit = zero();
    let foreignCredit = zero();
    for (const r of period) {
      const c = blank();
      c.postingDate = day(r.e);
      c.voucherDate = day(r.e);
      c.voucherNo = r.e.referenceName;
      c.description = describe(r);
      c.contraAccount = contraOf(r);
      c.exchangeRate = r.rate;
      const f = r.foreign ?? zero();
      if (r.net.isNegative()) {
        c.credit = money(r.net.neg());
        credit = credit.sub(r.net);
      } else {
        c.debit = money(r.net);
        debit = debit.add(r.net);
      }
      if (r.foreign) {
        if (f.isNegative()) {
          c.foreignCredit = inCurrency(f.neg(), currency);
          foreignCredit = foreignCredit.sub(f);
        } else {
          c.foreignDebit = inCurrency(f, currency);
          foreignDebit = foreignDebit.add(f);
        }
      }
      running = running.add(r.net);
      runningForeign = runningForeign.add(f);
      balance(c, running, runningForeign);
      out.push({
        kind: 'entry',
        cells: pick(def, c),
        reference: {
          referenceType: r.e.referenceType,
          referenceName: r.e.referenceName,
        },
        foreignFrom: r.from,
        ...(r.missing ? { foreignMissing: r.missing } : {}),
      });
    }
    fixed('total', def.rows.total, (c) => {
      c.debit = money(debit);
      c.credit = money(credit);
      c.foreignDebit = inCurrency(foreignDebit, currency);
      c.foreignCredit = inCurrency(foreignCredit, currency);
    });
    fixed('closing', def.rows.closing, (c) =>
      balance(c, running, runningForeign)
    );
    bookDebit = bookDebit.add(debit);
    bookCredit = bookCredit.add(credit);

    const sectionKey = key.split('\u0000').join('|');
    for (const r of rs.filter((x) => x.missing)) {
      const inOpening = isBefore(r.e);
      missingLines.push(
        `${r.e.referenceName} ${day(r.e)} (${heading}): ${
          FOREIGN_MISSING_WORDS[r.missing!].en
        }${inOpening ? '; in the opening balance' : ''}`
      );
      missingItems.push({
        reason: r.missing!,
        section: sectionKey,
        heading,
        reference: {
          referenceType: r.e.referenceType,
          referenceName: r.e.referenceName,
        },
        date: day(r.e),
        ...(inOpening ? { inOpening: true } : {}),
      });
    }
    // Addendum 2: both ways, a foreign balance with no đồng too.
    const side = (m: Money) => (m.isNegative() ? 'credit' : 'debit');
    if (runningForeign.isZero() && !running.isZero()) {
      zeroLeft.push(
        `${heading}: 0 ${currency}, ${money(
          running.abs()
        )} ${base} left on the ${side(running)} side`
      );
      zeroItems.push({
        reason: 'zeroForeign',
        section: sectionKey,
        heading,
        amount: money(running.abs()),
        currency: base,
        side: side(running),
      });
    }
    if (!runningForeign.isZero() && running.isZero()) {
      zeroLeft.push(
        `${heading}: ${inCurrency(
          runningForeign.abs(),
          currency
        )} ${currency} left on the ${side(runningForeign)} side, 0 ${base}`
      );
      zeroItems.push({
        reason: 'zeroDong',
        section: sectionKey,
        heading,
        amount: inCurrency(runningForeign.abs(), currency),
        currency,
        side: side(runningForeign),
      });
    }
    // What the open invoices still owe, against the rows that belong to them.
    const invoices = new Map<string, { schemaName: string; name: string }>();
    for (const r of rs)
      for (const inv of r.invoices ?? [])
        invoices.set(`${inv.schemaName}:${inv.name}`, inv);
    let owed = zero();
    for (const inv of invoices.values()) {
      const pos = await foreignInvoicePosition(
        fyo,
        inv.schemaName,
        inv.name,
        undefined,
        [],
        args.toDate
      );
      if (!pos || pos.currency !== currency) continue;
      owed =
        inv.schemaName === ModelNameEnum.SalesInvoice
          ? owed.add(pos.foreign)
          : owed.sub(pos.foreign);
    }
    const other = sum(
      rs.filter((r) => !r.invoices?.length),
      (r) => r.foreign
    );
    if (!runningForeign.sub(other).eq(owed))
      invoiceDiffs.push(
        `${heading}: balance ${inCurrency(
          runningForeign,
          currency
        )} ${currency}; open invoices ${inCurrency(
          owed,
          currency
        )}, rows that name no invoice ${inCurrency(other, currency)}`
      );

    sections.push({
      key: sectionKey,
      account: { name: account, code: chart.code(account) },
      party: party || null,
      currency,
      heading,
      rows: out,
      opening: money(opening),
      debit: money(debit),
      credit: money(credit),
      closing: money(running),
    });
  }
  sections.sort(
    (a, b) =>
      (a.account!.code ?? a.account!.name).localeCompare(
        b.account!.code ?? b.account!.name
      ) ||
      (a.party ?? '').localeCompare(b.party ?? '') ||
      (a.currency ?? '').localeCompare(b.currency ?? '')
  );

  /* Each party's đồng, all currencies and đồng only, = the party book's. */
  const tb = await trialBalanceRows(ctx, args, true);
  const tieDiffs: string[] = [];
  for (const [pair, s] of [...sums].sort(([a], [b]) => a.localeCompare(b))) {
    const [account, party] = pair.split('\u0000');
    let o = zero();
    let d = zero();
    let c = zero();
    let cl = zero();
    for (const r of tb) {
      const line = chart.lineages.get(r.account) ?? [r.account];
      if (!line.includes(account) || (r.party ?? '') !== party) continue;
      o = o.add(r.opening);
      d = d.add(r.debit);
      c = c.add(r.credit);
      cl = cl.add(r.closing);
    }
    const ours = [s.opening, s.debit, s.credit, s.closing];
    const theirs = [o, d, c, cl];
    if (ours.some((v, i) => !v.eq(theirs[i])))
      tieDiffs.push(
        `${codeOrName(account)} ${party || '(no party)'}: book ${ours
          .map(money)
          .join(' | ')}, party book ${theirs.map(money).join(' | ')}`
      );
  }

  const check = (
    id: string,
    label: Label,
    differences: string[],
    notice = false,
    items?: BookCheckItem[]
  ): BookCheck => ({
    id,
    label,
    ties: !differences.length,
    differences,
    ...(notice ? { notice: true } : {}),
    ...(items ? { items } : {}),
  });
  return {
    sections,
    totals: { debit: money(bookDebit), credit: money(bookCredit) },
    checks: [
      check(
        'foreign-sections-equal-party-book',
        {
          local:
            'Số đồng của mỗi đối tượng (mọi loại ngoại tệ và phần chỉ có đồng) = sổ chi tiết thanh toán / số dư tài khoản',
          en: 'Each party’s đồng, across its currencies and what is in đồng only, = its section of the party book (the trial balance by party)',
        },
        tieDiffs
      ),
      check(
        'foreign-amounts-recorded',
        {
          local: 'Mọi dòng có số nguyên tệ',
          en: 'Every row has its foreign amount',
        },
        missingLines,
        true,
        missingItems
      ),
      check(
        'foreign-balance-equals-open-invoices',
        {
          local:
            'Số dư nguyên tệ = số hóa đơn còn phải thu, phải trả + các dòng không gắn hóa đơn',
          en: 'The foreign balance = what the open invoices still owe + the rows that name no invoice',
        },
        invoiceDiffs
      ),
      check(
        'foreign-zero-dong-left',
        {
          local: 'Số nguyên tệ và số đồng cùng về 0',
          en: 'The foreign balance and the đồng reach 0 together',
        },
        zeroLeft,
        true,
        zeroItems
      ),
    ],
  };
}
