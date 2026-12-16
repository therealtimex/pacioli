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
 * - a loan (341, not a finance lease, 3412) against an asset, a payable or a
 *   purchase: shown, as 1.10 says; not against interest (635, 335);
 * - a loan against a customer's debt (131, 136, 138): both sides shown, 1.11;
 * - an asset against stock (15x): as before, since line 21 counts the
 *   materials bought for construction; named in `unplaced`;
 * - any other investing or financing amount: off its line, and off the line
 *   of what it stood against (income or expense: the adjustments).
 *
 * Then: a payment linked to a purchase invoice with fixed assets on it moves
 * the assets' part from payables to 21; a payment of profit declared on 3388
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
import { lineInfo, loadClassification } from 'models/statements/classification';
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

/** Why an amount is on another line than the statement's. */
export type CashLineRule =
  | 'noCash'
  | 'loanPaidDirectly'
  | 'offset'
  | 'assetInvoicePaid'
  | 'profitPaid'
  | 'deferredTax'
  | 'assetTakesCashFirst';

/** Why an entry keeps the statement's treatment though it may not be right. */
export type UnplacedReason =
  | 'materials'
  | 'incomeTax'
  | 'foreignInvoice'
  | 'partlyCash'
  | 'refund'
  | 'unlinkedPayment'
  | 'paidInAdvance'
  | 'assetByJournal'
  | 'assetOtherAccount';

/** In words, for the agent; the page has its own (forms.cashLines.*). */
export const UNPLACED_WORDS: Record<UnplacedReason, string> = {
  materials:
    'Materials from stock used on an asset are on line 21 as if paid for, and off the change in inventories.',
  incomeTax:
    'An investing or financing amount stood against income tax, with no cash: it is still on its line.',
  foreignInvoice:
    "A payment of a foreign-currency invoice with fixed assets on it: the assets' part is in payables, not on line 21.",
  partlyCash:
    "A payment entry settled an invoice with fixed assets on it partly without cash: the assets' part is in payables, not on line 21.",
  refund:
    "A supplier's refund on returned fixed assets is in payables; it isn't taken off line 21.",
  unlinkedPayment:
    "A payment to a supplier with an unpaid invoice for fixed assets isn't linked to an invoice: it is in payables, not on line 21. Link it to the invoice if it paid for the asset.",
  paidInAdvance:
    'Fixed assets were billed by a supplier who had been paid in advance, or the advance was set against the bill: the advance is in payables, not on line 21.',
  assetByJournal:
    'A payment to a supplier owed for fixed assets that were recorded by journal entry, with no invoice: it is in payables, not on line 21.',
  assetOtherAccount:
    "Fixed assets were recorded against an account that isn't a supplier's, such as a staff advance or import duty: what was paid for them is on that account's line, not on line 21.",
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
}
export interface CashLines {
  body: CashFlowBody;
  moves: CashLineMove[];
  unplaced: CashLineUnplaced[];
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
  code.startsWith('341') && !code.startsWith('3412');
/** Read from the trial balance by the form, not from the statement. */
const INCOME_TAX = ['3334', '821'];
const INTEREST = ['635', '335'];
const CUSTOMER_DEBT = ['131', '136', '138'];
const TRADING_SECURITIES = ['121'];
const PROFIT_PAYABLE = ['3388'];
const SUPPLIERS = ['331'];
const DEFERRED_TAX = ['243', '347'];

export async function cashLines(
  fyo: Fyo,
  cf: CashFlowBody,
  span: { fromDate: string; toDate: string },
  codeOf: (account: string) => string | null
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
    .filter((r) => r.date <= span.toDate)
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
      ...(await postedDisposals(fyo, span.toDate)).map((d) => d.entry),
    ].map((n) => `${ModelNameEnum.JournalEntry}|${n}`)
  );

  const entries = new Map<string, Row[]>();
  for (const r of rows) {
    const key = `${r.referenceType}|${r.referenceName}`;
    if (apart.has(key)) continue;
    entries.set(key, [...(entries.get(key) ?? []), r]);
  }
  const settlements = await purchaseSettlements(fyo, entries);
  const invoices = await assetInvoices(fyo, entries, (a) => ({
    asset: classOf(a)?.cashFlow?.line === 'fixedAssets',
    payable: codeOf(a)?.startsWith('331') ?? false,
  }));

  const moves: CashLineMove[] = [];
  const unplaced: CashLineUnplaced[] = [];
  /** Per investing or financing account: received, paid, and all its rows. */
  const flows = new Map<string, { in: Money; out: Money; all: Money }>();
  const flowOf = (account: string) => {
    let f = flows.get(account);
    if (!f) flows.set(account, (f = { in: zero(), out: zero(), all: zero() }));
    return f;
  };
  /** Per other account: what to add to its own line. */
  const deltas = new Map<string, Money>();
  const delta = (account: string, v: Money) =>
    deltas.set(account, (deltas.get(account) ?? zero()).add(v));
  /** Profit paid through a payable (3388), per account. */
  const profitPaid = new Map<string, Money>();
  /** Profit declared on 3388 and not yet paid, per party. */
  const declared = new Map<string, Money>();
  /** On 331, per supplier: what it was paid less what it billed. */
  const advanced = new Map<string, Money>();
  const advance = (r: Row) =>
    advanced.set(
      r.party ?? '',
      (advanced.get(r.party ?? '') ?? zero()).add(r.debit).sub(r.credit)
    );
  const onSuppliers = (r: Row) => starts(codeOf(r.account) ?? '', SUPPLIERS);
  for (const r of rows)
    if (opening.has(r.referenceName) && onSuppliers(r)) advance(r);
  /** Assets on 331 with no invoice, not paid yet, per supplier. */
  const journalAssets = new Map<string, Money>();

  for (const [key, own] of entries) {
    const { date, referenceType, referenceName } = own[0];
    const inSpan = date >= span.fromDate;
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
    const rank = (n: Node) => (n.asset ? 0 : n.item ? 1 : 2);
    for (const n of [...side].sort((a, b) => rank(a) - rank(b))) {
      const take = min(n.rest, left);
      n.rest = n.rest.sub(take);
      n.shown = n.shown.add(take);
      left = left.sub(take);
      if (n.asset && !take.isZero() && side.some((x) => !x.item))
        if (sources.some((x) => !x.rest.isZero()))
          move('assetTakesCashFirst', n.account, take.neg());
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
    const items = (l: Node[]) => l.filter((n) => n.item);
    pair(items(sources), items(uses), (x, y, v) => {
      move('noCash', x.account, v.neg());
      move('noCash', y.account, v);
    });
    const payablesFirst = (l: Node[]) =>
      others(l)
        .filter((n) => !starts(n.code, INCOME_TAX))
        .sort(
          (a, b) =>
            Number(b.code.startsWith('3')) - Number(a.code.startsWith('3'))
        );
    let [otherAccount, paidBefore] = [false, false];
    const take = (item: Node, other: Node, v: Money) => {
      const back = other.cd.isPositive() ? v.neg() : v;
      if (inSpan) delta(other.account, back);
      if (item.asset && item.cd.isNegative()) {
        if (!starts(other.code, SUPPLIERS)) {
          if (!isProfitOrLoss(other.account) && !other.code.startsWith('214'))
            otherAccount = true;
        } else {
          if (advanced.get(other.party)?.isPositive()) paidBefore = true;
          if (referenceType !== ModelNameEnum.PurchaseInvoice)
            journalAssets.set(
              other.party,
              (journalAssets.get(other.party) ?? zero()).add(v)
            );
        }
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
    if (otherAccount) leave('assetOtherAccount');
    if (paidBefore) leave('paidInAdvance');
    own.filter(onSuppliers).forEach(advance);
    // Against income tax, which the form reads from the trial balance: as
    // the statement has it.
    if (items(nodes).some((n) => !n.rest.isZero())) {
      leave('incomeTax');
      for (const n of items(nodes)) n.shown = n.shown.add(n.rest);
    }

    // 3. A payment linked to a purchase invoice with assets on it.
    const settled = settlements.get(key) ?? [];
    for (const party of new Set(own.map((r) => r.party))) {
      if (!party || referenceType === ModelNameEnum.PurchaseInvoice) continue;
      const paid = own
        .filter(
          (r) => r.party === party && codeOf(r.account)?.startsWith('331')
        )
        .reduce((sum, r) => sum.add(r.debit).sub(r.credit), zero());
      const linked = settled
        .filter((s) => invoices.partyOf(s.invoice) === party)
        .reduce((sum, s) => sum.add(s.amount), zero());
      if (paid.gt(linked) && paid.isPositive()) {
        const owed = journalAssets.get(party) ?? zero();
        if (invoices.unpaidAssets(party, date)) leave('unlinkedPayment');
        else if (owed.isPositive()) {
          leave('assetByJournal');
          journalAssets.set(party, owed.sub(min(owed, paid.sub(linked))));
        }
      }
      // A refund of returned assets, linked to nothing (linked: below).
      if (paid.isNegative() && cash.isPositive() && !settled.length)
        if (invoices.returnedAssets(party, date)) leave('refund');
    }
    for (const s of settled) {
      if (invoices.isReturnOfAssets(s.invoice)) {
        leave('refund');
        continue;
      }
      const invoice = invoices.get(s.invoice);
      if (!invoice || !s.amount.isPositive()) continue;
      const parts = invoice.pay(s.amount, date);
      if (!parts.length || !inSpan) continue;
      if (invoice.foreign) {
        leave('foreignInvoice');
        continue;
      }
      const payable = uses.find(
        (n) =>
          n.party === invoice.party &&
          starts(n.code, SUPPLIERS) &&
          (!s.account || n.account === s.account)
      );
      if (!payable) {
        // An advance set against the bill: 331 on both sides.
        leave('paidInAdvance');
        continue;
      }
      if (payable.shown.lt(payable.cd.abs())) {
        leave('partlyCash');
        continue;
      }
      for (const [account, v] of parts) {
        const f = flowOf(account);
        f.out = f.out.sub(v);
        delta(payable.account, v);
        move('assetInvoicePaid', account, v.neg());
      }
    }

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
      if (n.cd.isPositive()) f.in = f.in.add(n.shown);
      else f.out = f.out.sub(n.shown);
    }
  }

  return { body: sorted(), moves, unplaced };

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
          item,
          asset: item && classOf(r.account)?.cashFlow?.line === 'fixedAssets',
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
    const put = (parts: Part[], account: string, v: Money) => {
      if (!v.isZero()) parts.push({ account, ...figures(v) } as Part);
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
      put(parts, account, f.in);
      put(parts, account, f.out);
    }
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

interface AssetInvoice {
  foreign: boolean;
  party: string;
  date: string;
  /** Whether part of an asset is still unpaid. */
  open(): boolean;
  /**
   * The assets' part of a payment of `amount`, per asset account: by what is
   * still unpaid, so the last payment takes the rest. A credit note takes
   * its own off both from its date.
   */
  pay(amount: Money, date: string): [string, Money][];
}

interface AssetInvoices {
  get(name: string): AssetInvoice | undefined;
  partyOf(name: string): string | undefined;
  unpaidAssets(party: string, date: string): boolean;
  isReturnOfAssets(name: string): boolean;
  returnedAssets(party: string, date: string): boolean;
}

/** The posted purchase invoices with fixed assets on them. */
async function assetInvoices(
  fyo: Fyo,
  entries: Map<string, Row[]>,
  kind: (account: string) => { asset: boolean; payable: boolean }
): Promise<AssetInvoices> {
  const base = companyCurrency(fyo);
  const decimals = currencyDecimals(base);
  const invoices = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'party', 'currency', 'returnAgainst'],
  })) as {
    name: string;
    party: string;
    currency: string | null;
    returnAgainst?: string | null;
  }[];
  const read = (name: string) => {
    let payable = fyo.pesa(0);
    const assets = new Map<string, Money>();
    const own = entries.get(`${ModelNameEnum.PurchaseInvoice}|${name}`) ?? [];
    for (const r of own) {
      const k = kind(r.account);
      const dc = r.debit.sub(r.credit);
      if (k.payable) payable = payable.sub(dc);
      else if (k.asset)
        assets.set(r.account, (assets.get(r.account) ?? fyo.pesa(0)).add(dc));
    }
    return { payable, assets, date: own[0]?.date ?? '' };
  };
  const out = new Map<string, AssetInvoice>();
  for (const i of invoices) {
    if (i.returnAgainst) continue;
    const { payable, assets } = read(i.name);
    if (!assets.size || !payable.isPositive()) continue;
    const notes = invoices
      .filter((n) => n.returnAgainst === i.name)
      .map((n) => read(n.name))
      .filter((n) => n.date);
    let unpaid = payable;
    const floor = (v: Money) => (v.isNegative() ? fyo.pesa(0) : v);
    out.set(i.name, {
      foreign: !!i.currency && i.currency !== base,
      party: i.party,
      date: read(i.name).date,
      open: () =>
        unpaid.isPositive() && [...assets.values()].some((v) => !v.isZero()),
      pay(amount, date) {
        for (const n of notes.filter((x) => x.date <= date)) {
          notes.splice(notes.indexOf(n), 1);
          unpaid = floor(unpaid.add(n.payable));
          for (const [a, v] of n.assets)
            assets.set(a, floor((assets.get(a) ?? fyo.pesa(0)).add(v)));
        }
        const paid = amount.lte(unpaid) ? amount : unpaid;
        if (!paid.isPositive()) return [];
        const parts: [string, Money][] = [];
        for (const [a, v] of assets) {
          const part = paid.eq(unpaid)
            ? v
            : roundHalfAwayFromZero(v.mul(paid).div(unpaid), decimals);
          if (part.isZero()) continue;
          parts.push([a, part]);
          assets.set(a, v.sub(part));
        }
        unpaid = unpaid.sub(paid);
        return parts;
      },
    });
  }
  const byName = new Map(invoices.map((i) => [i.name, i]));
  const isReturnOfAssets = (name: string) =>
    !!byName.get(name)?.returnAgainst && read(name).assets.size > 0;
  return {
    get: (name) => out.get(name),
    partyOf: (name) => byName.get(name)?.party,
    unpaidAssets: (party, date) =>
      [...out.values()].some(
        (i) => i.party === party && i.date <= date && i.open()
      ),
    isReturnOfAssets,
    returnedAssets: (party, date) =>
      invoices.some(
        (i) =>
          i.party === party &&
          isReturnOfAssets(i.name) &&
          read(i.name).date <= date
      ),
  };
}
