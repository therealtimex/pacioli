/**
 * Task vn10 (#108, #110): get_cash_flow_statement's lines, re-sorted so the
 * Vietnamese B03 forms' lines 21 to 36 show cash that moved. Only a form with
 * `cashLines` reads this; the statement itself (reports/statements/
 * cashFlow.ts, every country's) isn't touched. Amounts only move between
 * lines, so 50 and 70 stay the statement's.
 *
 * The text, the same in both circulars (TT133 Điều 81; Circular 99 Phụ lục
 * IV, B03-DN):
 * - 2.4.1.7 / 1.7: "Các giao dịch về đầu tư và tài chính không trực tiếp sử
 *   dụng tiền hay các khoản tương đương tiền không được trình bày trong Báo
 *   cáo lưu chuyển tiền tệ";
 * - 2.4.1.10 / 1.10: "Trường hợp doanh nghiệp đi vay để thanh toán thẳng cho
 *   nhà thầu, người cung cấp hàng hóa, dịch vụ (tiền vay được chuyển thẳng từ
 *   bên cho vay sang nhà thầu, người cung cấp mà không chuyển qua tài khoản
 *   của doanh nghiệp) thì doanh nghiệp vẫn phải trình bày trên báo cáo lưu
 *   chuyển tiền tệ": the loan as financing received, the payment as operating
 *   or investing paid;
 * - 2.4.1.11 / 1.11: an offset with one party between different flows "không
 *   được trình bày trên cơ sở thuần mà phải trình bày riêng rẽ giá trị của
 *   từng giao dịch (Ví dụ bù trừ tiền bán hàng phải thu với khoản đi vay…)".
 *
 * Each entry is read on its own. Its rows off cash are its sources (credit)
 * and uses (debit); its net cash is matched first, to investing and financing
 * accounts before others, assets first. What is left moved no cash:
 * - a loan (341 but not a finance lease, 3412; or bonds, 343) against an
 *   asset, a payable or a purchase: shown, as 1.10 says; not against interest
 *   (635, 335);
 * - a loan against a customer's debt (131, 136, 138): both sides shown, 1.11;
 * - an asset against stock (15x), an advance to staff (141) or another
 *   account that isn't a supplier's: on 21 as the statement has it (the
 *   text counts materials bought for construction); named in `unplaced`,
 *   but for 141;
 * - any other investing or financing amount: off its line, and off the line
 *   of what it stood against (income or expense: the adjustments).
 *
 * A stake or a property sold on credit (to 131 or 138, issue 211): the gain
 * is on 05 as in a cash sale, and what the buyer owes for it is no
 * operating debt. What the buyer pays later moves to the item's line, in the
 * period it is received, up to what is owed for the sale: a receipt linked
 * to the sale's entry, or one from a buyer who owes for nothing else. Any
 * other receipt from that buyer stays in operating, named (never moved on a
 * guess). Of a sale with VAT, the price's share of what is paid.
 *
 * Then: what was paid for an asset bought on 331 moves from payables to 21
 * (assetPayments.ts, with the text on advances); a payment of profit declared on 3388
 * (TT133) moves to the profit paid line, by party, up to what was declared;
 * deferred tax (8212) is set against 243 and 347.
 *
 * Entries the statement reads apart keep its treatment: the opening entries
 * that start the books, revaluations, the year-end close and disposals.
 */
import type { Fyo } from 'fyo';
import { postedDisposals } from 'models/fixedAssets/fixedAssets';
import {
  companyCurrency,
  currencyDecimals,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import {
  BONDS_ISSUED,
  lineInfo,
  loadClassification,
} from 'models/statements/classification';
import { closingEntriesOf } from 'models/statements/closingEntries';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { REVALUATION_ENTRY_TYPE } from 'reports/statements/cashFlow';
import {
  bookStartOpenings,
  openingEntriesOf,
  StatementRow,
} from 'reports/statements/ledger';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import type { CashFlowBody } from '../tools/cashFlowEquity';
import { assetPayments } from './assetPayments';
import {
  INTEREST_ADDED,
  INTEREST_PAID,
  InterestOwed,
  NO_INTEREST,
  ownDifferences,
} from './interest';
import type { InterestCodes } from './interest';
import type {
  AssetPayment,
  AssetPaymentReason,
  EntryRef,
  SupplierEvent,
} from './assetPayments';

/** Why an amount is on another line than the statement's. */
export type CashLineRule =
  | 'noCash'
  | 'loanPaidDirectly'
  | 'offset'
  | AssetPayment['rule']
  | 'profitPaid'
  | 'deferredTax'
  | 'assetTakesCashFirst'
  | 'soldForMore'
  | 'saleReceived'
  | 'bondCost'
  | 'interestPaid';

/** Why an entry is named: its line may not be right. */
export type UnplacedReason =
  | 'materials'
  | 'assetOtherAccount'
  | 'incomeTax'
  | 'advanceBilledLater'
  | 'bondRepo'
  | 'preferredShares'
  | 'bondPaid'
  | 'stakeFromLoan'
  | 'stakePaid'
  | 'soldApart'
  | 'saleReceivedUnclear'
  | 'saleReceivedApart'
  | 'interestUnclear'
  | AssetPaymentReason;

/**
 * What only moves between two lines inside 30 or inside 40: nothing to ask on
 * a condensed form, which has the totals only.
 */
export const INSIDE_A_TOTAL: UnplacedReason[] = ['preferredShares', 'bondPaid'];

/** In words, for the agent; the page has its own (forms.cashLines.*). */
export const UNPLACED_WORDS: Record<UnplacedReason, string> = {
  materials:
    'Materials from stock used on an asset are on line 21 as if paid for now, and off the change in inventories.',
  assetOtherAccount:
    "Fixed assets were recorded against an account that isn't a supplier's, such as import duty: the amount is on line 21 as if paid now.",
  bondRepo:
    'Cash was paid or received for government bonds sold with a promise to buy them back (171). It is on lines 16 and 17, because the account does not say which side of the deal the company is on. If it sold the bonds, the cash belongs on 33 and 34; if it bought them, on 23 and 24. set_statement_classification puts the account in financing (borrowings) or in investing (investments), and the form follows.',
  preferredShares:
    'Cash was paid or received for preferred shares (41112). It is on lines 31 and 32, as equity. If the company must buy the shares back, they are a debt and the cash belongs on 33 and 34. set_statement_classification puts the account in financing (borrowings), and the form follows.',
  bondPaid:
    'Cash was paid on bonds issued (343) in a period in which bonds were issued. It is on line 34 as a repayment, because the account does not say what it was for. If it was the cost of issuing the bonds, take it off line 33 instead.',
  stakeFromLoan:
    "A stake in another company (221, 222, 228) was paid for straight from a loan, and no cash passed through the company's accounts: it is on no line. The circular does not say whether the loan and the stake belong on the form (33, and 25 on B03-DN or 23 on B03-DNN). Ask the accountant before filing.",
  stakePaid:
    'Cash was paid to, or came back from, the seller of a stake in another company, and the books do not say exactly what it was for. It is on the line for stakes (25 on B03-DN, 23 on B03-DNN) as far as the stake goes. Link the payment to its invoice, or check the amount.',
  interestUnclear:
    'Loan interest may have been paid here, and the books do not say: the account paid from (such as 335) also holds other debts, or the interest was paid in advance (242) and is only known as interest now. The cash is on the line of that account, not on the line for interest paid. A separate account for interest only, numbered under 335 or 242 (such as 3351), would make it certain.',
  soldApart:
    'A stake in another company or an investment property left the books in an entry that does not have all the cash: its cost was written off on its own, or it was sold on credit to more than one buyer in one entry. What is received for it is in operating. It belongs on 22 for property, and on 26 (B03-DN) or 24 (B03-DNN) for a stake, in the period it is received: correct the form before you file it.',
  saleReceivedApart:
    'Part of what a buyer owed for a stake in another company or an investment property sold on credit was settled without cash in this entry: it was received before the sale (an advance), or set off against another account (a deposit, or what is owed to the buyer). It is on no investing line. Up to the amount beside it may be for the sale. If it came as cash, it belongs on 22 for property, and on 26 (B03-DN) or 24 (B03-DNN) for a stake, in the period it was received: correct the form before you file it.',
  saleReceivedUnclear:
    'Cash came in from a buyer who owes for a stake in another company or an investment property sold on credit, and for other things too, and the receipt is not linked to the sale. It is in operating. If it was for the sale, it belongs on 22 for property, and on 26 (B03-DN) or 24 (B03-DNN) for a stake, up to what is still owed for the sale (the amount beside it). Link the receipt to the journal entry of the sale, or correct the form before you file it.',
  incomeTax:
    'An investing or financing amount stood against income tax, with no cash: it is still on its line.',
  foreignInvoice:
    "A foreign-currency invoice with fixed assets on it was paid: line 21 has the assets at the invoice's rate; the exchange difference is in operating.",
  partlyCash:
    'A debt for fixed assets was settled against another account, not in cash: it is on line 21 as if paid.',
  refund:
    "A supplier who took fixed assets back paid money that isn't linked to the credit note: it is taken off line 21.",
  unlinkedPayment:
    "A payment to a supplier with an unpaid invoice for fixed assets isn't linked to an invoice: it is on line 21 as if it paid for the assets. Link it to the invoice it paid.",
  paidInAdvance:
    'Fixed assets were billed by a supplier who had been paid in advance: the advance is on line 21 with the bill. It was paid in an earlier period, or is not linked to the bill.',
  openAdvance:
    "A supplier was paid in advance and has no bill yet. The advance is in payables. If it was for building work, it belongs on line 21 in the period it was paid: correct the form before you file it. Pacioli moves it there when the contractor's bill is posted. If it was for anything else, leave it.",
  advanceFreed:
    "This entry shows that an earlier payment to the supplier has no bill yet: it is an advance from this entry on, and is in payables. If it was for building work, it belongs on line 21 in this entry's period: correct the form before you file it. Pacioli moves it there when the contractor's bill is posted. If it was for anything else, leave it.",
  correctedHere:
    "This entry shows that an earlier payment, linked to nothing, was for something else than Pacioli had taken it to pay. Line 21 is put right here, in this entry's period, so a form already filed stays as it is.",
  advanceBilledLater:
    'An advance to a building contractor is on line 21 because of a bill dated after this period. Before the bill was posted it was in payables, so a form already filed shows the old split; the totals are the same.',
  assetByJournal:
    'A payment to a supplier owed for fixed assets and for other things: it is on line 21, up to the assets.',
};

export interface CashLineMove {
  referenceType: string;
  referenceName: string;
  date: string;
  rule: CashLineRule;
  account: string;
  amount: string;
}
export interface CashLineUnplaced {
  referenceType: string;
  referenceName: string;
  date: string;
  reason: UnplacedReason;
  /** advanceBilledLater: the bill, and what it moved to line 21. */
  bill?: EntryRef;
  amount?: string;
}
export interface CashLines {
  body: CashFlowBody;
  moves: CashLineMove[];
  unplaced: CashLineUnplaced[];
}

/**
 * A part of a line as cashLines gives it: received or paid, whatever its
 * sign. What comes off a payment (a refund) stays with the payments.
 */
export interface CashPart {
  side?: 'in' | 'out';
}

interface Row extends StatementRow {
  party: string | null;
}
/** One account of an entry (and party, on 331 and a profit payable). */
interface Node {
  account: string;
  code: string;
  party: string;
  /** Credit − debit. */
  cd: Money;
  /** Of |cd|, not matched yet. */
  rest: Money;
  /** Of |cd|, that cash paid or received, or that is shown as if it did. */
  shown: Money;
  /** Of `shown`, the entry's cash (step 1); the rest is shown without it. */
  cash: Money;
  item: boolean;
  asset: boolean;
}
interface Settlement {
  invoice: string;
  account: string | null;
  amount: Money;
}

const starts = (code: string, prefixes: string[]) =>
  prefixes.some((p) => code.startsWith(p));
const isLoan = (code: string) =>
  (code.startsWith('341') && !code.startsWith('3412')) ||
  code.startsWith(BONDS_ISSUED);
const INVESTMENT_PROPERTY = '217';
/** Stakes in other companies: 25 and 26 on B03-DN, 23 and 24 on B03-DNN. */
const STAKES = ['221', '222', '228'];
/** Where a sale's gain is, in the entry that sells. */
const GAINS = { stake: ['515', '711'], property: ['511', '711', '515'] };
const PROPERTY_DEPRECIATION = '2147';
/** Circular 99's accounts whose line depends on what the company agreed. */
const ONLY_THE_COMPANY_KNOWS: [string, UnplacedReason][] = [
  ['171', 'bondRepo'],
  ['41112', 'preferredShares'],
];
/** Read from the trial balance by the form, not from the statement. */
const INCOME_TAX = ['3334', '821'];
const INTEREST = ['635', '335'];
const CUSTOMER_DEBT = ['131', '136', '138'];
const TRADING_SECURITIES = ['121'];
const PROFIT_PAYABLE = ['3388'];
const CUSTOMERS = ['131', '138'];
/**
 * Issue 211 (verifier v3): taxes payable. A debit to them (a credit note's
 * VAT) settles nothing the buyer paid or is owed, so it is no set-off.
 */
const TAXES = '333';
const ACCRUED = ['335'];
const PREPAID = ['242'];
const SUPPLIERS = ['331'];
const DEFERRED_TAX = ['243', '347'];

export async function cashLines(
  fyo: Fyo,
  cf: CashFlowBody,
  span: { fromDate: string; toDate: string },
  codeOf: (account: string) => string | null,
  /** Issue 205: the accounts the owner says hold interest. */
  interest: InterestCodes = NO_INTEREST
): Promise<CashLines> {
  const zero = () => fyo.pesa(0);
  const min = (a: Money, b: Money) => (a.lte(b) ? a : b);
  const decimals = currencyDecimals(companyCurrency(fyo));
  const classification = await loadClassification(fyo);
  const classOf = (a: string) => classification.accounts.get(a);
  const sectionOf = (a: string) => classOf(a)?.cashFlow?.section;
  const isProfitOrLoss = (a: string) =>
    ['Income', 'Expense'].includes(String(classOf(a)?.rootType));

  const rows: Row[] = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: [
        'name',
        'account',
        'party',
        'date',
        'debit',
        'credit',
        'referenceType',
        'referenceName',
      ],
      filters: { reverted: false },
    })) as Record<string, unknown>[]
  )
    .map((r) => ({
      account: String(r.account),
      party: (r.party as string | null) ?? null,
      date: storedCalendarDate(r.date as string) ?? '',
      debit: fyo.pesa(String(r.debit ?? 0)),
      credit: fyo.pesa(String(r.credit ?? 0)),
      referenceType: String(r.referenceType),
      referenceName: String(r.referenceName),
      order: Number(r.name),
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);

  // What the statement reads apart.
  const opening = bookStartOpenings(rows, await openingEntriesOf(fyo));
  const apart = new Set<string>(
    [
      ...(await closingEntriesOf(fyo, rows, classification)).map((c) => c.name),
      ...opening,
      ...(
        (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
          fields: ['name'],
          filters: { entryType: REVALUATION_ENTRY_TYPE },
        })) as { name: string }[]
      ).map((r) => r.name),
      ...(await postedDisposals(fyo, '9999-12-31')).map((d) => d.entry),
    ].map((n) => `${ModelNameEnum.JournalEntry}|${n}`)
  );

  const entries = new Map<string, Row[]>();
  for (const r of rows) {
    const key = `${r.referenceType}|${r.referenceName}`;
    if (apart.has(key)) continue;
    entries.set(key, [...(entries.get(key) ?? []), r]);
  }
  const ticked = new Set(
    interest.expense.length
      ? [...classification.accounts.keys()].filter((a) =>
          starts(codeOf(a) ?? '', interest.expense)
        )
      : []
  );
  const differences = await ownDifferences(
    fyo,
    ticked,
    span.fromDate,
    span.toDate
  );
  const owedInterest = new InterestOwed(zero());
  const interestAdded = new Map<string, Money>();
  const interestPaid = new Map<string, Money>();
  const otherCosts = new Map<string, Money>();
  // Brought in on 335, the books don't say what is interest; on another
  // payable it is an older debt, which a payment may be for as well.
  if (ticked.size)
    for (const r of rows) {
      const code = codeOf(r.account) ?? '';
      if (!opening.has(r.referenceName) || !code.startsWith('3')) continue;
      if (sectionOf(r.account) !== 'operating') continue;
      const v = r.credit.sub(r.debit);
      if (v.isPositive())
        owedInterest.owe(
          r.party ? `${r.account}|${r.party}` : r.account,
          v,
          starts(code, ACCRUED) ? null : zero()
        );
    }
  const settlements = await purchaseSettlements(fyo, entries);
  const linksOf = await journalLinks(fyo, ModelNameEnum.JournalEntry);
  /** Journal entries linked to a sales invoice (issue 231's links). */
  const toInvoices = await journalLinks(fyo, ModelNameEnum.SalesInvoice);
  /** What receipts paid of sales invoices: a payment's rows, a line's. */
  const invoiceParts = await salesSettlements(fyo, entries);
  /**
   * Issue 211 (verifier v1, S2): per customer account and buyer, once a
   * receipt was named, "owes for nothing else" can't be read from the
   * balance any more: it can't say which debt that receipt paid. Until the
   * buyer owes nothing on the account (saleReceipts).
   */
  const unsure = new Set<string>();
  /**
   * Issue 211: per customer account and buyer, the stakes and properties
   * sold on credit, oldest first: what is still owed for the sale (to its
   * items' lines) and in all (with the VAT, which stays in operating).
   */
  const saleLots = new Map<string, SaleLot[]>();
  const invoices = await purchaseInvoices(fyo);

  const moves: CashLineMove[] = [];
  const unplaced: CashLineUnplaced[] = [];
  /** Per investing or financing account: received, paid, and all its rows. */
  const flows = new Map<string, { in: Money; out: Money; all: Money }>();
  const flowOf = (account: string) => {
    let f = flows.get(account);
    if (!f) flows.set(account, (f = { in: zero(), out: zero(), all: zero() }));
    return f;
  };
  /** Gains and losses on what was sold, per account: on 05 (TT133 06). */
  const soldFor = new Map<string, Money>();
  const onSale = (account: string, v: Money) =>
    soldFor.set(account, (soldFor.get(account) ?? zero()).add(v));
  /** Per other account: what to add to its own line. */
  const deltas = new Map<string, Money>();
  const delta = (account: string, v: Money) =>
    deltas.set(account, (deltas.get(account) ?? zero()).add(v));
  /** Cash paid on bonds while some were owed. */
  const bondsPaid: { account: string; at: Row }[] = [];
  /** Profit paid through a payable (3388), per account. */
  const profitPaid = new Map<string, Money>();
  /** Profit declared on 3388 and not yet paid, per party. */
  const declared = new Map<string, Money>();
  /** What happened on 331, per supplier, the opening entry first. */
  const suppliers: SupplierEvent[] = [];
  for (const r of rows) {
    if (!opening.has(r.referenceName) || !onSuppliers(r)) continue;
    const { date, referenceType, referenceName } = r;
    const v = r.debit.sub(r.credit);
    const event = {
      ...{ date, referenceType, referenceName },
      party: r.party ?? '',
      payable: r.account,
    };
    if (v.isPositive())
      suppliers.push({
        ...event,
        kind: 'payment',
        amount: v,
        shown: v,
        unclear: zero(),
        set: zero(),
        links: [],
        opening: true,
      });
    else suppliers.push({ ...event, ...billOf(null, v.neg(), new Map()) });
  }

  for (const [key, own] of entries) {
    const { date, referenceType, referenceName } = own[0];
    const inSpan = date >= span.fromDate && date <= span.toDate;
    const move = (rule: CashLineRule, account: string, amount: Money) => {
      if (inSpan && !amount.isZero())
        moves.push({
          referenceType,
          referenceName,
          date,
          rule,
          account,
          amount: amount.round(decimals),
        });
    };
    const leave = (reason: UnplacedReason) => {
      if (inSpan) unplaced.push({ referenceType, referenceName, date, reason });
    };

    const nodes = nodesOf(own);
    const cash = own
      .filter((r) => sectionOf(r.account) === 'cash')
      .reduce((a, r) => a.add(r.debit).sub(r.credit), zero());
    const sources = nodes.filter((n) => n.cd.isPositive());
    const uses = nodes.filter((n) => n.cd.isNegative());

    // 1. The cash, to items before others, assets first.
    let left = cash.abs();
    const side = cash.isPositive() ? sources : uses;
    // In a sale, the tax collected with the price is no part of what the
    // property brought in, whichever row comes first.
    const selling = side === sources && sources.some(isSold);
    // Issue 205 (verifier S4): loan interest takes the cash last, whichever
    // row comes first, so it is paid only of what can't be anything else's.
    const rank = (n: Node) =>
      (n.asset
        ? 0
        : n.item
        ? 1
        : selling && n.code.startsWith('3331')
        ? 2
        : 3) + (ticked.has(n.account) ? 0.5 : 0);
    for (const n of [...side].sort((a, b) => rank(a) - rank(b))) {
      const take = min(n.rest, left);
      n.rest = n.rest.sub(take);
      n.shown = n.shown.add(take);
      n.cash = n.cash.add(take);
      left = left.sub(take);
      if (n.asset && !take.isZero() && side.some((x) => !x.item))
        if (sources.some((x) => !x.rest.isZero()))
          move('assetTakesCashFirst', n.account, take.neg());
    }

    // All that a stake or a property was sold for is its line's: the gain's
    // cash too, and 05 takes the gain out of the profit.
    for (const s of sources.filter((n) => isSold(n) && !n.shown.isZero())) {
      const property = s.code.startsWith(INVESTMENT_PROPERTY);
      const gains = sources.filter(
        (n) =>
          isProfitOrLoss(n.account) &&
          !starts(n.code, interest.income) &&
          starts(n.code, property ? GAINS.property : GAINS.stake)
      );
      for (const g of gains) {
        if (g.shown.isZero()) continue;
        const v = g.shown;
        g.shown = zero();
        s.shown = s.shown.add(v);
        if (inSpan) onSale(g.account, v.neg());
        move('soldForMore', s.account, v);
      }
      if (!property) continue;
      // Its depreciation, written off against the gain.
      for (const d of uses.filter((n) =>
        n.code.startsWith(PROPERTY_DEPRECIATION)
      ))
        for (const g of gains) {
          const v = min(d.rest, g.rest);
          d.rest = d.rest.sub(v);
          g.rest = g.rest.sub(v);
          if (!inSpan || v.isZero()) continue;
          delta(d.account, v);
          onSale(g.account, v.neg());
        }
    }

    // Issue 211: a property sold on credit has its depreciation written off
    // against the gain too, before the buyer's debt is read: as in a cash
    // sale, 05 has the whole gain over the cost, and the debt the price.
    if (
      uses.some((n) => starts(n.code, CUSTOMERS)) &&
      sources.some(
        (n) =>
          isSold(n) &&
          n.shown.isZero() &&
          n.code.startsWith(INVESTMENT_PROPERTY)
      )
    ) {
      {
        const gains = sources.filter(
          (n) =>
            isProfitOrLoss(n.account) &&
            !starts(n.code, interest.income) &&
            starts(n.code, GAINS.property)
        );
        for (const d of uses.filter((n) =>
          n.code.startsWith(PROPERTY_DEPRECIATION)
        ))
          for (const g of gains) {
            const v = min(d.rest, g.rest);
            d.rest = d.rest.sub(v);
            g.rest = g.rest.sub(v);
            if (!inSpan || v.isZero()) continue;
            delta(d.account, v);
            onSale(g.account, v.neg());
          }
      }
    }

    // 2. What moved no cash, pair by pair.
    const pair = (
      a: Node[],
      b: Node[],
      then: (x: Node, y: Node, v: Money) => void
    ) => {
      for (const x of a)
        for (const y of b) {
          const v = min(x.rest, y.rest);
          if (v.isZero()) continue;
          x.rest = x.rest.sub(v);
          y.rest = y.rest.sub(v);
          then(x, y, v);
        }
    };
    const show = (x: Node, y: Node, v: Money) => {
      x.shown = x.shown.add(v);
      y.shown = y.shown.add(v);
    };
    const loans = (l: Node[]) => l.filter((n) => isLoan(n.code));
    const others = (l: Node[]) => l.filter((n) => !n.item);
    const bought = (n: Node) =>
      n.asset || (!n.item && !starts(n.code, [...INTEREST, ...INCOME_TAX]));
    pair(
      loans(sources),
      [...uses.filter(bought)].sort((a, b) => rank(a) - rank(b)),
      (x, y, v) => {
        show(x, y, v);
        move('loanPaidDirectly', x.account, v);
      }
    );
    pair(
      loans(uses),
      others(sources).filter((n) => starts(n.code, CUSTOMER_DEBT)),
      (x, y, v) => {
        show(x, y, v);
        move('offset', x.account, v.neg());
      }
    );
    // 1.11, between a supplier or an owner and a customer: each side stays
    // on its own line, the assets' part on 21 and profit on 35 (below).
    pair(
      others(uses).filter((n) => starts(n.code, ['331', ...PROFIT_PAYABLE])),
      others(sources).filter((n) => starts(n.code, CUSTOMER_DEBT)),
      show
    );
    let materials = false;
    pair(
      uses.filter((n) => n.asset),
      others(sources).filter((n) => n.code.startsWith('15')),
      (x, y, v) => {
        show(x, y, v);
        materials = true;
      }
    );
    if (materials) leave('materials');
    let otherAccount = false;
    pair(
      uses.filter((n) => n.asset),
      others(sources).filter(
        (n) =>
          !starts(n.code, [...SUPPLIERS, ...INCOME_TAX, '214']) &&
          !isProfitOrLoss(n.account)
      ),
      (x, y, v) => {
        show(x, y, v);
        if (!y.code.startsWith('141')) otherAccount = true;
      }
    );
    if (otherAccount) leave('assetOtherAccount');
    const items = (l: Node[]) => l.filter((n) => n.item);
    pair(items(sources), items(uses), (x, y, v) => {
      move('noCash', x.account, v.neg());
      move('noCash', y.account, v);
      // Bonds given for a stake are on no line, by the text of 25.
      if (
        isStake(y.account) &&
        isLoan(x.code) &&
        !x.code.startsWith(BONDS_ISSUED)
      )
        leave('stakeFromLoan');
    });
    const payablesFirst = (l: Node[]) =>
      others(l)
        .filter((n) => !starts(n.code, INCOME_TAX))
        .sort(
          (a, b) =>
            Number(b.code.startsWith('3')) - Number(a.code.startsWith('3'))
        );
    /** Assets this entry put on 331, per supplier. */
    const bought331 = new Map<string, Map<string, Money>>();
    let apartFromCash = false;
    /** Issue 211: what each item was sold for on credit, per buyer's account. */
    const onCredit: { item: Node; buyer: Node; v: Money }[] = [];
    /** Sold against a loss or an expense, with no cash. */
    const writtenOff = new Set<Node>();
    const take = (item: Node, other: Node, v: Money) => {
      const back = other.cd.isPositive() ? v.neg() : v;
      const sold = isSold(item) && isProfitOrLoss(other.account);
      if (inSpan) (sold ? onSale : delta)(other.account, back);
      if (isSold(item) && starts(other.code, CUSTOMERS))
        onCredit.push({ item, buyer: other, v });
      else if (sold && item.shown.isZero()) writtenOff.add(item);
      if (isBought(item.account) && starts(other.code, SUPPLIERS)) {
        const own = bought331.get(other.party) ?? new Map<string, Money>();
        own.set(item.account, (own.get(item.account) ?? zero()).add(v));
        bought331.set(other.party, own);
      }
      move('noCash', item.account, back.neg());
      if (
        item.code.startsWith('421') &&
        item.cd.isNegative() &&
        starts(other.code, PROFIT_PAYABLE)
      )
        declared.set(other.party, (declared.get(other.party) ?? zero()).add(v));
    };
    pair(items(uses), payablesFirst(sources), take);
    pair(items(sources), payablesFirst(uses), take);
    for (const item of writtenOff)
      if (!onCredit.some((c) => c.item === item)) apartFromCash = true;
    if (onCredit.length && !soldOnCredit(own, nodes, onCredit, inSpan))
      apartFromCash = true;
    if (apartFromCash) leave('soldApart');
    // Against income tax, which the form reads from the trial balance: as
    // the statement has it.
    if (items(nodes).some((n) => !n.rest.isZero())) {
      leave('incomeTax');
      for (const n of items(nodes)) n.shown = n.shown.add(n.rest);
    }

    for (const [code, reason] of ONLY_THE_COMPANY_KNOWS)
      if (
        nodes.some(
          (n) =>
            n.code.startsWith(code) &&
            !n.shown.isZero() &&
            classOf(n.account)?.cashFlow?.source !== 'company'
        )
      )
        leave(reason);

    if (ticked.size) interestOf(nodes, referenceName, inSpan, leave, move);

    // Issue 211: what a buyer paid for a stake or property sold on credit.
    saleCredits(own, nodes, inSpan, move);

    // 3. What it did on 331, for the assets' payments (below).
    for (const party of new Set(own.filter(onSuppliers).map((r) => r.party)))
      onSupplier(key, own, nodes, party ?? '', cash, bought331);

    // 4. Profit declared on 3388, paid; or settled without cash (turned
    // into capital), and then not owed any more.
    for (const n of uses.filter((x) => starts(x.code, PROFIT_PAYABLE))) {
      const owed = declared.get(n.party) ?? zero();
      const v = min(n.shown, owed);
      declared.set(n.party, owed.sub(min(n.cd.abs(), owed)));
      if (!inSpan || v.isZero()) continue;
      delta(n.account, v);
      profitPaid.set(n.account, (profitPaid.get(n.account) ?? zero()).sub(v));
      move('profitPaid', n.account, v.neg());
    }
    if (!inSpan) continue;

    // 5. Deferred tax against 243 and 347; what else 8212 stood against
    // stays, on the adjustments.
    for (const t of nodes.filter((n) => n.code.startsWith('8212'))) {
      let open = t.cd;
      for (const n of nodes.filter((x) => starts(x.code, DEFERRED_TAX))) {
        if (open.isZero() || n.cd.isPositive() === open.isPositive()) continue;
        const v = min(open.abs(), n.cd.abs());
        const back = n.cd.isPositive() ? v.neg() : v;
        delta(n.account, back);
        move('deferredTax', n.account, back);
        open = open.isPositive() ? open.sub(v) : open.add(v);
      }
      if (!open.isZero()) delta(t.account, open);
    }

    for (const n of items(nodes)) {
      const f = flowOf(n.account);
      f.all = f.all.add(n.cd);
      // Paid on bonds when none are owed, it is no repayment but the cost of
      // issuing them, which line 33 is after.
      if (
        n.code.startsWith(BONDS_ISSUED) &&
        n.cd.isNegative() &&
        cash.isNegative()
      ) {
        if (!owedBefore(n.account, own[0]).isPositive()) {
          f.in = f.in.sub(n.shown);
          move('bondCost', n.account, n.shown.neg());
          continue;
        }
        bondsPaid.push({ account: n.account, at: own[0] });
      }
      if (n.cd.isPositive()) f.in = f.in.add(n.shown);
      else f.out = f.out.sub(n.shown);
    }
  }

  for (const { account, at } of bondsPaid)
    if (flows.get(account)?.in.isPositive()) {
      const { date, referenceType, referenceName } = at;
      unplaced.push({ referenceType, referenceName, date, reason: 'bondPaid' });
    }

  // 3, for every supplier: what was paid for the assets, when.
  const within = (date: string) => date >= span.fromDate && date <= span.toDate;
  const { payments, named } = assetPayments(suppliers, zero(), decimals);
  /** Per advance and bill: what a bill after the span moved into it. */
  const later = new Map<string, { at: EntryRef; bill: EntryRef; sum: Money }>();
  for (const p of payments) {
    if (!within(p.at.date)) continue;
    const f = flowOf(p.account);
    // Issue 211: bonds billed by a supplier are the cost of issuing them,
    // which comes off what they brought in (33), as when paid in cash.
    const bondCost = codeOf(p.account)?.startsWith(BONDS_ISSUED);
    // A refund or a correction too: off what was paid, not a sale.
    if (bondCost) f.in = f.in.sub(p.amount);
    else f.out = f.out.sub(p.amount);
    delta(p.payable, p.amount);
    moves.push({
      ...p.at,
      rule: bondCost ? 'bondCost' : p.rule,
      account: p.account,
      amount: p.amount.neg().round(decimals),
    });
    // Shown with its bill, and paid in an earlier period.
    if (
      p.rule === 'advance' &&
      p.at.referenceName === p.bill?.referenceName &&
      (p.paidOn ?? '') < span.fromDate
    )
      named.push({ at: p.at, reason: 'paidInAdvance' });
    if (p.bill && p.bill.date > span.toDate) {
      const key = [p.at, p.bill]
        .flatMap((r) => [r.referenceType, r.referenceName])
        .join('|');
      const sum = later.get(key)?.sum ?? zero();
      later.set(key, { at: p.at, bill: p.bill, sum: sum.add(p.amount) });
    }
  }
  for (const { at, bill, sum } of later.values())
    unplaced.push({
      ...at,
      reason: 'advanceBilledLater',
      bill,
      amount: sum.round(decimals),
    });
  for (const { at, reason: why, paidOn } of named) {
    // Within one period a correction changes nothing that was filed.
    if (why === 'correctedHere' && (paidOn ?? '') >= span.fromDate) continue;
    // The reasons speak of fixed assets and line 21; a stake has its own.
    const paidFor = payments.filter(
      (p) =>
        p.at.referenceType === at.referenceType &&
        p.at.referenceName === at.referenceName
    );
    const reason =
      paidFor.length && paidFor.every((p) => isStake(p.account))
        ? 'stakePaid'
        : why;
    const same = (u: CashLineUnplaced) =>
      u.reason === reason &&
      u.referenceType === at.referenceType &&
      u.referenceName === at.referenceName;
    if (within(at.date) && !unplaced.some(same))
      unplaced.push({ ...at, reason });
  }

  return { body: sorted(), moves, unplaced };

  function onSuppliers(r: Row) {
    return starts(codeOf(r.account) ?? '', SUPPLIERS);
  }
  /** On lines 21 and 22: fixed assets, and investment property (217), which
   * the statement has with the investments. */
  function isAsset(account: string): boolean {
    const c = classOf(account)?.cashFlow;
    return (
      c?.line === 'fixedAssets' ||
      (c?.section === 'investing' &&
        !!codeOf(account)?.startsWith(INVESTMENT_PROPERTY))
    );
  }

  /**
   * Issue 205: the interest an entry has, and what it pays of interest owed.
   * The expense is on its own line whole; paid, on the other; what is owed or
   * was paid in advance leaves the line of its account.
   */
  function interestOf(
    nodes: Node[],
    entry: string,
    inSpan: boolean,
    leave: (reason: UnplacedReason) => void,
    move: (rule: CashLineRule, account: string, amount: Money) => void
  ) {
    const add = (m: Map<string, Money>, account: string, v: Money) => {
      if (inSpan) m.set(account, (m.get(account) ?? zero()).add(v));
    };
    const others = nodes.filter(
      (n) => !ticked.has(n.account) && !isProfitOrLoss(n.account)
    );
    /** Per counter account: how much of it is interest. */
    const of = new Map<Node, Money>();
    for (const n of nodes.filter((x) => ticked.has(x.account))) {
      const apart = differences.get(entry)?.get(n.account) ?? zero();
      const expense = n.cd.neg().sub(apart);
      if (expense.isZero()) continue;
      add(interestAdded, n.account, expense);
      const back = expense.isNegative();
      const signed = (v: Money) => (back ? v.neg() : v);
      let left = expense.abs();
      const cash = min(n.shown, left);
      left = left.sub(cash);
      if (!cash.isZero()) {
        add(interestPaid, n.account, signed(cash).neg());
        move('interestPaid', n.account, signed(cash).neg());
      }
      const rank = (x: Node) => (starts(x.code, ACCRUED) ? 0 : x.item ? 2 : 1);
      for (const o of others
        .filter((x) => x.cd.isPositive() !== back)
        .sort((a, b) => rank(a) - rank(b))) {
        const v = min(
          left,
          o.cd
            .abs()
            .sub(o.shown)
            .sub(of.get(o)?.abs() ?? zero())
        );
        if (!v.isPositive()) continue;
        left = left.sub(v);
        // Added to a loan: the loan's line left it on the expense already.
        if (o.item) {
          if (inSpan) delta(n.account, signed(v).neg());
          continue;
        }
        of.set(o, (of.get(o) ?? zero()).add(signed(v)));
        if (inSpan) delta(o.account, signed(v).neg());
        if (starts(o.code, PREPAID) && !back) leave('interestUnclear');
      }
      // Against another cost or income, no cash: not interest paid.
      if (!left.isZero()) add(otherCosts, n.account, signed(left).neg());
    }
    for (const o of others) {
      if (o.item || !o.code.startsWith('3')) continue;
      const key = o.party ? `${o.account}|${o.party}` : o.account;
      const own = of.get(o) ?? zero();
      if (o.cd.isPositive()) {
        owedInterest.owe(key, o.cd, own);
        continue;
      }
      // Taken back in the same entry, it was no payment: the interest taken
      // back is no longer owed, and only the rest pays what is (verifier S4).
      if (own.isNegative()) {
        const back = min(own.abs(), o.cd.abs());
        owedInterest.takeBack(key, back);
        const rest = o.cd.abs().sub(back);
        if (rest.isPositive()) owedInterest.pay(key, rest);
        continue;
      }
      const paid = owedInterest.pay(key, o.cd.abs());
      if (o.shown.isZero()) continue;
      if (!paid) leave('interestUnclear');
      else {
        const v = min(paid, o.shown);
        if (v.isZero()) continue;
        if (inSpan) delta(o.account, v);
        add(interestPaid, o.account, v.neg());
        move('interestPaid', o.account, v.neg());
      }
    }
  }
  function isStake(account: string): boolean {
    return (
      classOf(account)?.cashFlow?.section === 'investing' &&
      starts(codeOf(account) ?? '', STAKES)
    );
  }
  /**
   * Bought on credit, its line has the cash when the supplier is paid. Bonds
   * issued (343) billed by a supplier are the cost of issuing them (issue
   * 211): a repayment never goes through a supplier.
   */
  function isBought(account: string): boolean {
    return (
      isAsset(account) ||
      isStake(account) ||
      (sectionOf(account) === 'financing' &&
        !!codeOf(account)?.startsWith(BONDS_ISSUED))
    );
  }
  /** Sold, all the cash is its line's, the gain too. A fixed asset's sale is
   * posted from the register. */
  function isSold(n: Node): boolean {
    return (
      n.cd.isPositive() &&
      n.item &&
      (isStake(n.account) || n.code.startsWith(INVESTMENT_PROPERTY))
    );
  }
  /**
   * Issue 211: a sale on credit, as lots of what each buyer owes for it. The
   * gain is on 05 and leaves operating with the debt it raised. False when
   * a customer account has no one buyer in the entry: then named.
   */
  function soldOnCredit(
    own: Row[],
    nodes: Node[],
    sold: { item: Node; buyer: Node; v: Money }[],
    inSpan: boolean
  ): boolean {
    const { referenceType, referenceName } = own[0];
    const buyers = new Map<Node, string>();
    for (const b of new Set(sold.map((c) => c.buyer))) {
      const parties = new Set(
        own
          .filter((r) => r.account === b.account && r.debit.gt(r.credit))
          .map((r) => r.party ?? '')
      );
      if (parties.size !== 1 || parties.has('')) return false;
      buyers.set(b, [...parties][0]);
    }
    // The gain, to the first item's line, as in a cash sale.
    const first = sold[0].item;
    const gains = nodes.filter(
      (n) =>
        n.cd.isPositive() &&
        isProfitOrLoss(n.account) &&
        !starts(n.code, interest.income) &&
        starts(
          n.code,
          first.code.startsWith(INVESTMENT_PROPERTY)
            ? GAINS.property
            : GAINS.stake
        )
    );
    const parts = new Map<Node, { item: string; left: Money }[]>();
    const add = (b: Node, item: string, v: Money) => {
      const l = parts.get(b) ?? [];
      const was = l.find((x) => x.item === item);
      if (was) was.left = was.left.add(v);
      else l.push({ item, left: v });
      parts.set(b, l);
    };
    for (const c of sold) add(c.buyer, c.item.account, c.v);
    for (const g of gains)
      for (const b of buyers.keys()) {
        const v = min(g.rest, b.rest);
        if (v.isZero()) continue;
        g.rest = g.rest.sub(v);
        b.rest = b.rest.sub(v);
        add(b, first.account, v);
        if (!inSpan) continue;
        onSale(g.account, v.neg());
        delta(b.account, v);
      }
    for (const [b, party] of buyers) {
      const items = parts.get(b) ?? [];
      const debt = own
        .filter((r) => r.account === b.account && (r.party ?? '') === party)
        .reduce((a, r) => a.add(r.debit).sub(r.credit), zero());
      const key = `${b.account}|${party}`;
      const lot: SaleLot = {
        entry: { referenceType, referenceName },
        items,
        sale: items.reduce((a, x) => a.add(x.left), zero()),
        debt,
      };
      saleLots.set(key, [...(saleLots.get(key) ?? []), lot]);
      // What the buyer had paid on the account before (verifier v2): received
      // before the sale, not here; named, with the amount.
      const before = balanceBefore(b.account, party, own[0]);
      if (before.isNegative()) {
        const forSale = payLots([lot], min(before.neg(), debt));
        if (inSpan && forSale.isPositive())
          unplaced.push({
            ...{ referenceType, referenceName, date: own[0].date },
            reason: 'saleReceivedApart',
            amount: forSale.round(decimals),
          });
      }
    }
    return true;
  }

  /**
   * Issue 211: what an entry credits a buyer of a stake or property on
   * credit, with cash or without. Linked to the sale, or from a buyer who
   * owes for nothing else, it pays the sale: its cash to the item's line;
   * what it sets off against what the company owes (a deposit, 3388; what
   * is owed to the buyer, 331) named, with the amount (verifier v2), as no
   * cash came for it here. Else it is named, and the balance can't say what
   * later ones pay (`unsure`). What a credit note takes off (revenue,
   * returns, its VAT) or a write-off against a provision is no payment
   * (verifier v3). A buyer who owes nothing on the account after it has
   * paid the sales too.
   */
  function saleCredits(
    own: Row[],
    nodes: Node[],
    inSpan: boolean,
    move: (rule: CashLineRule, account: string, amount: Money) => void
  ) {
    const { date, referenceType, referenceName } = own[0];
    const name = (reason: UnplacedReason, amount: Money) => {
      if (inSpan && amount.isPositive())
        unplaced.push({
          ...{ referenceType, referenceName, date },
          reason,
          amount: amount.round(decimals),
        });
    };
    const linked =
      referenceType === ModelNameEnum.JournalEntry
        ? linksOf.get(referenceName) ?? new Set<string>()
        : new Set<string>();
    // What the entry debits, without cash, on what the company owes (3xx: a
    // deposit, 3388; the buyer as supplier, 331; a loan from them), that a
    // credit to the buyer can be set off against. Not taxes (a credit
    // note's VAT, 33311) nor a provision (2293) written off (verifier v3).
    let room = nodes
      .filter(
        (n) =>
          n.cd.isNegative() &&
          n.code.startsWith('3') &&
          !n.code.startsWith(TAXES)
      )
      .reduce((a, n) => a.add(n.cd.abs().sub(n.cash)), zero());
    for (const n of nodes) {
      if (!starts(n.code, CUSTOMERS) || !n.cd.isPositive()) continue;
      let cash = n.cash;
      const parties = new Set(
        own.filter((r) => r.account === n.account).map((r) => r.party ?? '')
      );
      for (const party of parties) {
        const key = `${n.account}|${party}`;
        const lots = (saleLots.get(key) ?? []).filter((l) =>
          l.debt.isPositive()
        );
        if (!lots.length) continue;
        const paid = own
          .filter((r) => r.account === n.account && (r.party ?? '') === party)
          .reduce((a, r) => a.add(r.credit).sub(r.debit), zero());
        // What is linked to a sales invoice paid that invoice, never the
        // sale (verifier v1, S3).
        const forInvoices = (
          invoiceParts.get(`${referenceType}|${referenceName}`) ?? []
        )
          .filter(
            (x) =>
              (x.account === null || x.account === n.account) &&
              (x.party === null || x.party === party)
          )
          .reduce((a, x) => a.add(x.amount), zero());
        let free = paid.sub(forInvoices);
        if (!free.isPositive()) continue;
        const received = min(free, cash);
        cash = cash.sub(received);
        free = free.sub(received);
        const setOff = min(free, room);
        room = room.sub(setOff);
        if (received.isZero() && setOff.isZero()) continue;
        const toLink = lots.filter(
          (l) =>
            l.entry.referenceType === ModelNameEnum.JournalEntry &&
            linked.has(l.entry.referenceName)
        );
        // Linked to invoices and not to the sale: for those invoices.
        if (
          !toLink.length &&
          referenceType === ModelNameEnum.JournalEntry &&
          toInvoices.has(referenceName)
        )
          continue;
        const owed = lots.reduce((a, l) => a.add(l.debt), zero());
        const only =
          !unsure.has(key) && !balanceBefore(n.account, party, own[0]).gt(owed);
        const use = toLink.length ? toLink : only ? lots : [];
        if (!use.length) {
          unsure.add(key);
          const forSale = lots.reduce((a, l) => a.add(l.sale), zero());
          if (!received.isZero()) name('saleReceivedUnclear', forSale);
          if (!setOff.isZero()) name('saleReceivedApart', min(setOff, forSale));
          continue;
        }
        // The cash first, to the item's line; then what is set off, named.
        payLots(use, received, (item, v) => {
          if (!inSpan) return;
          delta(n.account, v.neg());
          const f = flowOf(item);
          f.in = f.in.add(v);
          move('saleReceived', item, v);
        });
        name('saleReceivedApart', payLots(use, setOff));
      }
    }
    // Owing nothing on the account any more, the buyer has paid the sales
    // too, whatever paid them: nothing more is moved or named for them
    // (verifier v2, W: a credit note too).
    for (const n of nodes) {
      if (!starts(n.code, CUSTOMERS)) continue;
      for (const party of new Set(
        own.filter((r) => r.account === n.account).map((r) => r.party ?? '')
      )) {
        const key = `${n.account}|${party}`;
        if (!saleLots.has(key)) continue;
        const after = own
          .filter((r) => r.account === n.account && (r.party ?? '') === party)
          .reduce(
            (a, r) => a.add(r.debit).sub(r.credit),
            balanceBefore(n.account, party, own[0])
          );
        if (after.isPositive()) continue;
        for (const l of saleLots.get(key) ?? []) {
          l.debt = zero();
          l.sale = zero();
          for (const x of l.items) x.left = zero();
        }
        unsure.delete(key);
      }
    }
  }

  /**
   * Issue 211: `v` paid off sale lots, oldest first: of each, the price's
   * share (the VAT's is no sale), per item to `each` when given. The
   * sale's part of what was paid.
   */
  function payLots(
    lots: SaleLot[],
    v: Money,
    each?: (item: string, v: Money) => void
  ): Money {
    let rec = v;
    let forSale = zero();
    for (const l of lots) {
      const take = min(rec, l.debt);
      if (take.isZero()) continue;
      let toLine = take.eq(l.debt)
        ? l.sale
        : roundHalfAwayFromZero(take.mul(l.sale).div(l.debt), decimals);
      rec = rec.sub(take);
      l.debt = l.debt.sub(take);
      l.sale = l.sale.sub(toLine);
      forSale = forSale.add(toLine);
      for (const x of l.items) {
        const part = min(x.left, toLine);
        if (part.isZero()) continue;
        x.left = x.left.sub(part);
        toLine = toLine.sub(part);
        each?.(x.item, part);
      }
    }
    return forSale;
  }

  /** What a party owed on an account before an entry, by date and posting. */
  function balanceBefore(account: string, party: string, entry: Row): Money {
    let owed = zero();
    for (const r of rows) {
      if (
        r.referenceType === entry.referenceType &&
        r.referenceName === entry.referenceName
      )
        break;
      if (r.account === account && (r.party ?? '') === party)
        owed = owed.add(r.debit).sub(r.credit);
    }
    return owed;
  }

  /** What an account owed before an entry, by date and posting. */
  function owedBefore(account: string, entry: Row): Money {
    let owed = zero();
    for (const r of rows) {
      if (
        r.referenceType === entry.referenceType &&
        r.referenceName === entry.referenceName
      )
        break;
      if (r.account === account) owed = owed.add(r.credit).sub(r.debit);
    }
    return owed;
  }

  function billOf(
    invoice: string | null,
    total: Money,
    assets: Map<string, Money>
  ) {
    const onSite = [...assets.keys()].some((a) => codeOf(a)?.startsWith('241'));
    const foreign = !!invoice && !!invoices.get(invoice)?.foreign;
    return { kind: 'bill' as const, invoice, total, assets, foreign, onSite };
  }

  /** An entry's part on one supplier's 331, as an event. */
  function onSupplier(
    key: string,
    own: Row[],
    nodes: Node[],
    party: string,
    cash: Money,
    bought331: Map<string, Map<string, Money>>
  ) {
    const { date, referenceType, referenceName } = own[0];
    const mine = own.filter((r) => onSuppliers(r) && (r.party ?? '') === party);
    const debit = mine.reduce((a, r) => a.add(r.debit), zero());
    const credit = mine.reduce((a, r) => a.add(r.credit), zero());
    const net = debit.sub(credit);
    const event = {
      ...{ date, referenceType, referenceName, party },
      payable: mine[0].account,
    };
    const invoice =
      referenceType === ModelNameEnum.PurchaseInvoice
        ? invoices.get(referenceName)
        : undefined;
    if (invoice) {
      const assets = new Map<string, Money>();
      for (const r of own) {
        if (!isBought(r.account)) continue;
        const v = r.debit.sub(r.credit);
        assets.set(
          r.account,
          (assets.get(r.account) ?? zero()).add(invoice.returns ? v.neg() : v)
        );
      }
      if (invoice.returns)
        suppliers.push({
          ...event,
          kind: 'note',
          of: invoice.returns,
          total: net,
          assets,
        });
      else
        suppliers.push({
          ...event,
          ...billOf(referenceName, net.neg(), assets),
        });
      return;
    }
    const settled = settlements.get(key) ?? [];
    const links = settled
      .filter((s) => s.amount.isPositive())
      .filter((s) => {
        const i = invoices.get(s.invoice);
        return i && !i.returns && i.party === party;
      });
    const set = min(debit, credit);
    if (net.isPositive() || (links.length && set.isPositive())) {
      const at331 = nodes.filter(
        (n) =>
          starts(n.code, SUPPLIERS) && n.party === party && n.cd.isNegative()
      );
      const total = (f: (n: Node) => Money, l: Node[]) =>
        l.reduce((a, n) => a.add(f(n)), zero());
      const rest = total((n) => n.rest, at331);
      // A discount is no cash and no doubt; another account is a doubt.
      const gains = total(
        (n) => n.rest,
        nodes.filter((n) => n.cd.isPositive() && isProfitOrLoss(n.account))
      );
      const unclear = rest.gt(gains) ? rest.sub(gains) : zero();
      const amount = net.isPositive() ? net : zero();
      suppliers.push({
        ...event,
        kind: 'payment',
        amount,
        shown: min(
          amount,
          total((n) => n.shown, at331)
        ),
        unclear,
        set,
        links,
        opening: false,
      });
    }
    if (!net.isNegative()) return;
    if (cash.isPositive())
      suppliers.push({
        ...event,
        kind: 'receipt',
        amount: net.neg(),
        linked: settled.some((s) => invoices.get(s.invoice)?.returns),
      });
    else
      suppliers.push({
        ...event,
        ...billOf(
          null,
          net.neg(),
          bought331.get(party) ?? new Map<string, Money>()
        ),
      });
  }

  function nodesOf(own: Row[]): Node[] {
    const map = new Map<string, Node>();
    for (const r of own) {
      const section = sectionOf(r.account);
      if (section === 'cash') continue;
      const code = codeOf(r.account) ?? '';
      const party = starts(code, [...SUPPLIERS, ...PROFIT_PAYABLE])
        ? r.party ?? ''
        : '';
      const key = `${r.account}\u0000${party}`;
      let n = map.get(key);
      if (!n) {
        const item =
          (section === 'investing' || section === 'financing') &&
          !starts(code, TRADING_SECURITIES);
        n = {
          account: r.account,
          code,
          party,
          cd: zero(),
          rest: zero(),
          shown: zero(),
          cash: zero(),
          item,
          asset: item && isAsset(r.account),
        };
        map.set(key, n);
      }
      n.cd = n.cd.add(r.credit).sub(r.debit);
    }
    for (const n of map.values()) n.rest = n.cd.abs();
    return [...map.values()];
  }

  /** The statement's body with the parts moved. */
  function sorted(): CashFlowBody {
    const body = JSON.parse(JSON.stringify(cf)) as CashFlowBody;
    type Part = CashFlowBody['unclassified']['accounts'][number];
    const figures = (v: Money) => {
      const total = v.round(decimals);
      return { amounts: [total], total };
    };
    const partsOn = (account: string): Part[] => {
      const c = classOf(account)?.cashFlow;
      if (isProfitOrLoss(account)) return lineOf('adjustments', 'nonCashItems');
      if (!c || c.section === 'cash') return body.unclassified.accounts;
      const key = c.line ?? 'other';
      if (c.section !== 'operating') return lineOf(c.section, key);
      return lineOf(
        lineInfo(key)?.kind === 'adjustment' ? 'adjustments' : 'workingCapital',
        key
      );
    };
    function lineOf(
      where: 'adjustments' | 'workingCapital' | 'investing' | 'financing',
      key: string
    ): Part[] {
      const lines =
        where === 'investing'
          ? body.investing.lines
          : where === 'financing'
          ? body.financing.lines
          : body.operating[where];
      let l = lines.find((x) => x.line === key);
      if (!l) {
        l = { line: key, label: key, accounts: [], ...figures(zero()) };
        lines.push(l);
      }
      return l.accounts;
    }
    const pesa = (p: Part | undefined) => fyo.pesa(p?.total ?? '0');
    const put = (
      parts: Part[],
      account: string,
      v: Money,
      side?: CashPart['side']
    ) => {
      if (!v.isZero())
        parts.push({
          account,
          ...figures(v),
          ...(side ? { side } : {}),
        } as Part);
    };
    const removed = (parts: Part[], account: string): Money => {
      const i = parts.findIndex((p) => p.account === account);
      return i < 0 ? zero() : pesa(parts.splice(i, 1)[0]);
    };
    for (const [account, v] of deltas) {
      const parts = partsOn(account);
      put(parts, account, removed(parts, account).add(v));
    }
    for (const [account, f] of flows) {
      const parts = partsOn(account);
      // What the statement adds to the account's rows (a realised exchange
      // difference) belongs to the side that settles.
      const extra = removed(parts, account).sub(f.all);
      const settles = sectionOf(account) === 'financing' ? 'out' : 'in';
      const other = settles === 'out' ? 'in' : 'out';
      const to = f[settles].isZero() && !f[other].isZero() ? other : settles;
      f[to] = f[to].add(extra);
      put(parts, account, f.in, 'in');
      put(parts, account, f.out, 'out');
    }
    for (const [account, v] of interestAdded)
      put(lineOf('adjustments', INTEREST_ADDED), account, v);
    for (const [account, v] of interestPaid)
      put(lineOf('workingCapital', INTEREST_PAID), account, v);
    for (const [account, v] of otherCosts)
      put(lineOf('adjustments', 'nonCashItems'), account, v);
    for (const [account, v] of soldFor)
      put(lineOf('adjustments', 'disposalGainLoss'), account, v);
    for (const [account, v] of profitPaid)
      put(lineOf('financing', 'distributions'), account, v);
    // The form reads a line's own total when no account is left on it.
    const retotal = (l: { accounts: Part[]; total: string }, had: boolean) => {
      if (had || l.accounts.length)
        Object.assign(
          l,
          figures(l.accounts.reduce((sum, p) => sum.add(pesa(p)), zero()))
        );
    };
    const listed = new Set(
      [
        ...cf.operating.adjustments,
        ...cf.operating.workingCapital,
        ...cf.investing.lines,
        ...cf.financing.lines,
      ]
        .filter((l) => l.accounts.length)
        .map((l) => l.line)
    );
    for (const l of [
      ...body.operating.adjustments,
      ...body.operating.workingCapital,
      ...body.investing.lines,
      ...body.financing.lines,
    ])
      retotal(l, listed.has(l.line));
    body.unclassified.total = figures(
      body.unclassified.accounts.reduce((sum, p) => sum.add(pesa(p)), zero())
    );
    return body;
  }
}

/** Per document: what it settles on purchase invoices. */
async function purchaseSettlements(
  fyo: Fyo,
  entries: Map<string, Row[]>
): Promise<Map<string, Settlement[]>> {
  const out = new Map<string, Settlement[]>();
  const add = (key: string, s: Settlement) => {
    if (entries.has(key) && !s.amount.isZero())
      out.set(key, [...(out.get(key) ?? []), s]);
  };
  for (const p of (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['parent', 'referenceName', 'amount'],
    filters: { referenceType: ModelNameEnum.PurchaseInvoice },
  })) as Record<string, unknown>[])
    add(`${ModelNameEnum.Payment}|${String(p.parent)}`, {
      invoice: String(p.referenceName),
      account: null,
      amount: fyo.pesa(String(p.amount ?? 0)),
    });
  for (const l of (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'account', 'referenceName', 'debit', 'credit'],
    filters: { referenceType: ModelNameEnum.PurchaseInvoice },
  })) as Record<string, unknown>[])
    add(`${ModelNameEnum.JournalEntry}|${String(l.parent)}`, {
      invoice: String(l.referenceName),
      account: String(l.account),
      amount: fyo
        .pesa(String(l.debit ?? 0))
        .sub(fyo.pesa(String(l.credit ?? 0))),
    });
  return out;
}

/** Issue 211: a stake or property sold on credit to one buyer. */
interface SaleLot {
  entry: Pick<EntryRef, 'referenceType' | 'referenceName'>;
  /** Still owed for it, per item's account, in row order. */
  items: { item: string; left: Money }[];
  /** Still owed for the items, and in all (with VAT). */
  sale: Money;
  debt: Money;
}

/**
 * Issue 211: the records of one type each journal entry is linked to (issue
 * 231's links), by entry.
 */
async function journalLinks(
  fyo: Fyo,
  linkedType: string
): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  for (const l of (await fyo.db.getAllRaw('JournalEntryLink', {
    fields: ['parent', 'linkedName'],
    filters: { linkedType },
  })) as { parent: string; linkedName: string }[]) {
    const s = out.get(l.parent) ?? new Set<string>();
    s.add(l.linkedName);
    out.set(l.parent, s);
  }
  return out;
}

/**
 * Issue 211 (verifier v1, S3): what each receipt paid of sales invoices: a
 * payment's rows for them, and a journal entry's lines against them (by
 * account and party, credit − debit).
 */
async function salesSettlements(
  fyo: Fyo,
  entries: Map<string, Row[]>
): Promise<
  Map<string, { account: string | null; party: string | null; amount: Money }[]>
> {
  type Part = { account: string | null; party: string | null; amount: Money };
  const out = new Map<string, Part[]>();
  const add = (key: string, s: Part) => {
    if (entries.has(key) && !s.amount.isZero())
      out.set(key, [...(out.get(key) ?? []), s]);
  };
  for (const p of (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['parent', 'amount'],
    filters: { referenceType: ModelNameEnum.SalesInvoice },
  })) as Record<string, unknown>[])
    add(`${ModelNameEnum.Payment}|${String(p.parent)}`, {
      account: null,
      party: null,
      amount: fyo.pesa(String(p.amount ?? 0)),
    });
  for (const l of (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'account', 'party', 'debit', 'credit'],
    filters: { referenceType: ModelNameEnum.SalesInvoice },
  })) as Record<string, unknown>[])
    add(`${ModelNameEnum.JournalEntry}|${String(l.parent)}`, {
      account: String(l.account),
      party: (l.party as string | null) ?? null,
      amount: fyo
        .pesa(String(l.credit ?? 0))
        .sub(fyo.pesa(String(l.debit ?? 0))),
    });
  return out;
}

interface PurchaseInvoiceInfo {
  party: string;
  foreign: boolean;
  /** The invoice a credit note is of. */
  returns: string | null;
}
async function purchaseInvoices(
  fyo: Fyo
): Promise<Map<string, PurchaseInvoiceInfo>> {
  const base = companyCurrency(fyo);
  const all = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'party', 'currency', 'returnAgainst'],
  })) as {
    name: string;
    party: string;
    currency: string | null;
    returnAgainst?: string | null;
  }[];
  return new Map(
    all.map((i) => [
      i.name,
      {
        party: i.party,
        foreign: !!i.currency && i.currency !== base,
        returns: i.returnAgainst || null,
      },
    ])
  );
}
