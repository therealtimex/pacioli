/**
 * Issue 293, part 1: purchases of 5 million đồng or more, VAT included, that
 * weren't paid by bank. Their VAT may not be deductible (Decree 181/2025
 * Art. 26) nor their cost (Decree 320/2025 Art. 9(1)(c)). This names them,
 * by the account the money left; it changes no figure and refuses nothing.
 *
 * - A purchase is every bill of one taxpayer of one day, by the VAT invoice's
 *   date: `LIMIT` is for all of them together.
 * - VAT comes off in the period the due date is in, for the part not paid by
 *   bank by that period's end, and comes back in the period a bank pays it.
 *   Cash paid by the due date takes it off in the payment's own period. Each
 *   đồng comes off once.
 * - A cost is named in the year the cash was paid.
 * - Without a due date, a bill's own period is that of its day in the books:
 *   the return that has its VAT.
 * - Cash to such a supplier that names no bill is apart (`namesNoBill`).
 * - What the books can't tell is `toCheck`, with the reason, never added up.
 * - While the period runs, what a bank payment can still save is named too:
 *   the bills about to fall due, and those past due in this period.
 *
 * Everything is as the books stand today: posted documents that aren't
 * cancelled, by their dates. Raw reads only, no document is opened.
 */
import type { Fyo } from 'fyo';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { inputVatOn } from 'models/baseModels/Invoice/vatInCost';
import { companyTodaySync } from 'models/companyTimeZone';
import { microTaxGroupOn } from 'models/microTaxGroup';
import { organizationTypeOn } from 'models/organizationType';
import { filingPeriods, savedFiling } from 'models/taxFilingChoices';
import { ModelNameEnum } from 'models/types';
import { whoCannotDeductOn } from 'models/vatMethod';
import type { Money } from 'pesa';
import { householdTaxStatusOn } from './household';
import { addDays, dateToISO } from './money';
import {
  anyAgreedDueDate,
  BillAnswers,
  documentKey,
  InForce,
  purchaseAnswers,
} from './purchasePaymentAnswers';
import { vatPeriod } from './tools/taxPeriod';
import type {
  CashCostView,
  NotByBankReason,
  NotByBankRow,
  NotByBankView,
  PayByBankView,
} from './viewTypes';

/** With VAT, for one taxpayer's purchases of one day. */
export const LIMIT = 5_000_000;
/** The day the limit holds from: VAT, and the tax on income. */
export const VAT_LIMIT_FROM = '2025-07-01';
export const COST_LIMIT_FROM = '2025-12-15';
/**
 * A household's costs: Decree 68/2026 Art. 6(1), in force from this day. It
 * doesn't say whether that counts for the whole year 2026.
 */
export const HOUSEHOLD_COST_LIMIT_FROM = '2026-03-05';
/** VAT comes back for a bank payment from this day (Decree 144/2026). */
export const VAT_BACK_FROM = '2026-06-20';

/** Bills due within these days are named, though the period ends before. */
export const SOON_DAYS = 14;

export const NOT_BY_BANK_LIMITS =
  "As the books stand today; no figure of the return is changed by this. Pacioli reads which account the money left. It can't see cash paid into the supplier's own bank account (that counts as cash), or a due date in the contract that differs from the bill's, unless somebody entered it on Pacioli's VAT return page. Some cash purchases from households or persons in a disadvantaged area are allowed for the tax on income. Purchases entered only as a journal entry aren't named.";
/** The same for a household's costs: due dates don't matter to them. */
export const NOT_BY_BANK_LIMITS_HOUSEHOLD =
  "As the books stand today; no figure of the return is changed by this. Pacioli reads which account the money left. It can't see cash paid into the supplier's own bank account (that counts as cash). Purchases entered only as a journal entry aren't named.";

const { PurchaseInvoice, Payment, JournalEntry } = ModelNameEnum;

type Raw = Record<string, unknown>;
type Kind = 'cash' | 'bank' | 'unknown';
interface Part {
  /** Never before the bill's own day. */
  on: string;
  kind: Kind;
  /** The payment's own day, where `on` is a later one: see inBooks. */
  paidOn?: string;
  /** Below zero for money the supplier gave back. */
  amount: Money;
  by: { schemaName: string; name: string };
  why?: NotByBankReason;
  account?: string;
  /** `account` names a cash account too: no answer covers that part. */
  withCash?: true;
  /** The payment's method, when it says otherwise than its account. */
  method?: string;
  /** How it was paid by an answer, for an account that doesn't say. */
  answer?: InForce;
  /** The payment's own day, where the answer or the bill's day is another. */
  ownDay?: string;
  /** Cash that counts as paid without it, because of these (allowCash). */
  allowedBy?: Settled[];
}
/** A part that an answer says was set off, or paid by a third party. */
interface Settled {
  bill: string;
  by: Part['by'];
  amount: Money;
  answer: InForce;
}
interface Bill {
  name: string;
  party: string;
  taxId: string | null;
  number: string | null;
  day: string;
  /** The day in the books: the return its VAT is on. */
  booked: string;
  due: string | null;
  total: Money;
  /** That could be deducted; zero when it is in the cost. */
  vat: Money;
  account: string;
  currency: string;
  rate: number;
  notes: { name: string; on: string; total: Money; vat: Money }[];
  parts: Part[];
  /** The same by the books alone, without any answer. */
  ownParts: Part[];
  group: Group;
  /** The due date by an answer, and the one the bill has. */
  agreed?: InForce;
  ownDue: string | null;
}
interface Group {
  key: string;
  bills: Bill[];
}
interface Range {
  fromDate: string;
  toDate: string;
}

const dayOf = (v: unknown) => dateToISO(v) ?? '';
/** Due on the invoice's own day at the earliest. */
const dueOf = (r: Raw): string | null => {
  const day = dayOf(r.invoiceDate || r.date);
  const due = r.dueDate ? dayOf(r.dueDate) : null;
  return due && due < day ? day : due;
};
const str = (v: unknown) => String(v ?? '');
const lesser = (a: Money, b: Money) => (a.lt(b) ? a : b);
const within = (day: string, r: Range) => day >= r.fromDate && day <= r.toDate;

/** Cash or bank by the account's type, else by its Vietnamese number. */
async function kindsOfAccounts(fyo: Fyo) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber', 'accountType'],
  })) as Raw[];
  const kinds = new Map<string, Kind>();
  const transit = new Set<string>();
  const payable = new Set<string>();
  for (const r of rows) {
    const number = str(r.accountNumber);
    const type = str(r.accountType);
    if (type === 'Payable') payable.add(str(r.name));
    // 113 is money on its way: from cash or from a bank, it doesn't say.
    if (number.startsWith('113')) {
      transit.add(str(r.name));
      continue;
    }
    if (type === 'Cash' || (!type && number.startsWith('111')))
      kinds.set(str(r.name), 'cash');
    if (type === 'Bank' || (!type && number.startsWith('112')))
      kinds.set(str(r.name), 'bank');
  }
  return {
    payable,
    transit,
    of: (account: unknown): Kind => kinds.get(str(account)) ?? 'unknown',
  };
}

type Accounts = Awaited<ReturnType<typeof kindsOfAccounts>>;

interface LoosePart {
  party: string;
  on: string;
  amount: Money;
  /** The money left a cash account, or one that doesn't say. */
  cash: boolean;
  /** It may have been cash: the account doesn't say. */
  unclear: boolean;
  by: { schemaName: string; name: string };
}

interface Books {
  groups: Group[];
  byName: Map<string, Bill>;
  /** Paid to a supplier up to a day for no bill, less what was used since. */
  loose: (groupKey: string, day: string) => Money;
  /** Of it, what may have been cash, in a stretch of days. */
  looseCash: (groupKey: string, range: Range) => LoosePart[];
  accounts: Accounts;
}

/** The purchases that reach the limit. `drafts`: bills not posted yet. */
async function read(fyo: Fyo, drafts = new Set<string>()): Promise<Books> {
  const zero = fyo.pesa(0);
  const money = (v: unknown) => fyo.pesa(str(v ?? 0) || '0');
  const accounts = await kindsOfAccounts(fyo);
  const parties = new Map(
    (
      (await fyo.db.getAllRaw('Party', { fields: ['name', 'taxId'] })) as Raw[]
    ).map((r) => [str(r.name), str(r.taxId).replace(/\s/g, '') || null])
  );
  const payer = (party: string) => parties.get(party) || `\n${party}`;
  const heads = (
    (await fyo.db.getAllRaw(PurchaseInvoice, {
      fields: [
        'name',
        'date',
        'invoiceDate',
        'invoiceNumber',
        'supplierReference',
        'party',
        'account',
        'returnAgainst',
        'baseGrandTotal',
        'currency',
        'exchangeRate',
        'dueDate',
        'vatPostedTo',
        'submitted',
      ],
      filters: { cancelled: false },
    })) as Raw[]
  ).filter((r) => r.submitted || drafts.has(str(r.name)));

  const answers = await purchaseAnswers(fyo);
  const byName = new Map<string, Bill>();
  const groups = new Map<string, Group>();
  for (const r of heads) {
    if (r.returnAgainst) continue;
    const party = str(r.party);
    const day = dayOf(r.invoiceDate || r.date);
    const key = `${day}\n${payer(party)}`;
    const group = groups.get(key) ?? { key: payer(party), bills: [] };
    groups.set(key, group);
    const agreed = answers.get(str(r.name))?.dueDate;
    const bill: Bill = {
      name: str(r.name),
      party,
      taxId: parties.get(party) ?? null,
      number: str(r.invoiceNumber) || str(r.supplierReference) || null,
      day,
      booked: dayOf(r.date),
      due: agreed ? agreed.dueDate : dueOf(r),
      ownDue: dueOf(r),
      ...(agreed ? { agreed } : {}),
      total: money(r.baseGrandTotal),
      vat: zero,
      account: str(r.account),
      currency: str(r.currency),
      rate: Number(r.exchangeRate) || 1,
      notes: [],
      parts: [],
      ownParts: [],
      group,
    };
    group.bills.push(bill);
    byName.set(bill.name, bill);
  }
  const big = [...groups.values()].filter((g) =>
    g.bills.reduce((a, b) => a.add(b.total), zero).gte(LIMIT)
  );
  const kept = new Map(big.flatMap((g) => g.bills.map((b) => [b.name, b])));
  const books: Books = {
    groups: big,
    byName: kept,
    loose: () => zero,
    looseCash: () => [],
    accounts,
  };
  if (!big.length) return books;

  // Their debit notes, and the VAT of both.
  const notes = new Map<string, { bill: Bill; note: Bill['notes'][number] }>();
  for (const r of heads) {
    const bill = kept.get(str(r.returnAgainst));
    if (!bill || !r.submitted) continue;
    const on = dayOf(r.date);
    const note = {
      name: str(r.name),
      on: on < bill.day ? bill.day : on,
      total: money(r.baseGrandTotal).abs(),
      vat: zero,
    };
    bill.notes.push(note);
    notes.set(str(r.name), { bill, note });
  }
  await addVat(fyo, heads, kept, notes);

  const add: Add = (name, paid) => {
    const bill = kept.get(name) ?? notes.get(name)?.bill;
    if (!bill || paid.amount.isZero()) return;
    const push = (parts: Part[], part: Part) =>
      parts.push(
        part.on < bill.day ? { ownDay: part.on, ...part, on: bill.day } : part
      );
    push(bill.parts, asAnswered(paid, answers.get(bill.name)));
    push(bill.ownParts, paid);
  };
  const loose = new Map<string, LoosePart[]>();
  const addLoose: Loose = (part) => {
    const key = payer(part.party);
    loose.set(key, [...(loose.get(key) ?? []), part]);
  };
  await addPayments(fyo, accounts.of, add, addLoose);
  await addEntries(
    fyo,
    accounts,
    (name) => kept.get(name) ?? notes.get(name)?.bill,
    add,
    addLoose
  );
  for (const group of big) allowCash(fyo, group);
  books.loose = (key, day) =>
    (loose.get(key) ?? [])
      .filter((l) => l.on <= day)
      .reduce((a, l) => a.add(l.amount), zero);
  books.looseCash = (key, range) =>
    (loose.get(key) ?? []).filter((l) => l.cash && within(l.on, range));
  return books;
}

/** A payment its account doesn't tell, as a person or a Delegate answered. */
function asAnswered(part: Part, answers?: BillAnswers): Part {
  const answer =
    part.why === 'otherAccount' &&
    !part.withCash &&
    answers?.payments.get(documentKey(part.by));
  if (!answer) return part;
  return {
    by: part.by,
    amount: part.amount,
    ...(part.method ? { method: part.method } : {}),
    ownDay: part.on,
    kind: answer.answer === 'cash' ? 'cash' : 'bank',
    on: answer.day ?? part.on,
    answer,
  };
}

const SETTLES: string[] = ['setOffGoods', 'setOffDebt', 'thirdParty'];

/**
 * After a set-off or a third party's payment, a rest under the limit may be
 * paid in cash (Decree 181/2025 Art. 26(2)(đ)): what had settled the rest of
 * the day's purchases by `day`, when the cash was paid, or null when cash
 * isn't allowed. The earlier of an entry's day and its answer's counts, so
 * that papers signed later do no harm. A debit note counts from its own day:
 * one after the cash doesn't change what was left when it was paid.
 */
function restMayBeCash(fyo: Fyo, group: Group, day: string): Settled[] | null {
  const zero = fyo.pesa(0);
  const settled = group.bills.flatMap((b) =>
    b.parts.flatMap(({ by, answer, amount, ownDay }) =>
      answer &&
      SETTLES.includes(answer.answer) &&
      [ownDay!, answer.day!].sort()[0] <= day
        ? [{ bill: b.name, by, amount, answer }]
        : []
    )
  );
  const sum = settled.reduce((a, s) => a.add(s.amount), zero);
  if (!sum.gt(0)) return null;
  const total = group.bills.reduce(
    (a, b) =>
      b.notes
        .filter((n) => n.on <= day)
        .reduce((c, n) => c.sub(n.total), a.add(b.total)),
    zero
  );
  return total.sub(sum).lt(LIMIT) ? settled : null;
}
/**
 * Cash of a later month than the due date isn't settled by that: the VAT came
 * off when it was due.
 */
const whileDue = (bill: Bill, on: string) =>
  !bill.due || on.slice(0, 7) <= bill.due.slice(0, 7);

function allowCash(fyo: Fyo, group: Group) {
  for (const bill of group.bills)
    bill.parts = bill.parts.map((p) => {
      if (p.kind !== 'cash' || !whileDue(bill, p.on)) return p;
      const allowedBy = restMayBeCash(fyo, group, p.ownDay ?? p.on);
      return allowedBy ? { ...p, kind: 'bank', allowedBy } : p;
    });
}

/** The same books without any answer; null when none is in force. */
function byBooksAlone(books: Books): Books | null {
  const bills = books.groups.flatMap((g) => g.bills);
  if (!bills.some((b) => b.agreed || b.parts.some((p) => p.answer)))
    return null;
  const groups = books.groups.map(({ key, bills }) => {
    const group: Group = { key, bills: [] };
    group.bills = bills.map((b) => ({
      ...b,
      agreed: undefined,
      due: b.ownDue,
      parts: b.ownParts,
      group,
    }));
    return group;
  });
  return {
    ...books,
    groups,
    byName: new Map(groups.flatMap((g) => g.bills.map((b) => [b.name, b]))),
  };
}

/** The VAT the supplier charged that went, or will go, to an account of 133. */
async function addVat(
  fyo: Fyo,
  heads: Raw[],
  kept: Map<string, Bill>,
  notes: Map<string, { bill: Bill; note: Bill['notes'][number] }>
) {
  const { ours, holding } = await inputVatOn(fyo);
  const taxes = new Map<string, Raw[]>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
    fields: ['parent', 'account', 'rate', 'amount'],
    filters: { parentSchemaName: PurchaseInvoice },
  })) as Raw[])
    taxes.set(str(r.parent), [...(taxes.get(str(r.parent)) ?? []), r]);
  for (const head of heads) {
    const name = str(head.name);
    const bill = kept.get(name);
    const note = notes.get(name)?.note;
    if (!bill && !note) continue;
    const day = dayOf(head.invoiceDate || head.date);
    const inCost = head.submitted
      ? head.vatPostedTo === 'Cost'
      : !!(await whoCannotDeductOn(fyo, day));
    const rows = taxes.get(name) ?? [];
    // One the company owes itself isn't in what the supplier is paid.
    if (inCost || rows.some((r) => Number(r.rate) < 0)) continue;
    const vat = rows
      .filter((r) => ours.has(str(r.account)) || holding.has(str(r.account)))
      .reduce((a, r) => a.add(fyo.pesa(str(r.amount ?? 0))), fyo.pesa(0))
      .mul(Number(head.exchangeRate) || 1);
    if (bill) bill.vat = vat;
    else note!.vat = vat.abs();
  }
}

type Add = (name: string, part: Part) => void;
type Loose = (part: LoosePart) => void;

/** The lines of these documents only, 500 at a time; null for all there are. */
async function linesOf(
  fyo: Fyo,
  schemaName: string,
  parents: string[] | null,
  fields: string[]
): Promise<Raw[]> {
  const some = async (filters?: { parent: ['in', string[]] }) =>
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['parent', ...fields],
      ...(filters ? { filters } : {}),
    })) as Raw[];
  if (!parents) return await some();
  const lines: Raw[] = [];
  for (let i = 0; i < parents.length; i += 500)
    lines.push(...(await some({ parent: ['in', parents.slice(i, i + 500)] })));
  return lines;
}

async function addPayments(
  fyo: Fyo,
  kindOf: (account: unknown) => Kind,
  add: Add,
  loose: Loose,
  submitted = true
) {
  const methods = new Map(
    (
      (await fyo.db.getAllRaw('PaymentMethod', {
        fields: ['name', 'type'],
      })) as Raw[]
    ).map((r) => [str(r.name), str(r.type)])
  );
  const payments = (await fyo.db.getAllRaw(Payment, {
    fields: [
      'name',
      'party',
      'date',
      'paymentType',
      'account',
      'paymentAccount',
      'paymentMethod',
      'amount',
      'roundOff',
      'writeoff',
    ],
    filters: { submitted, cancelled: false },
  })) as Raw[];
  const rows = new Map<string, Raw[]>();
  for (const r of await linesOf(
    fyo,
    'PaymentFor',
    submitted ? null : payments.map((p) => str(p.name)),
    ['referenceType', 'referenceName', 'amount']
  ))
    rows.set(str(r.parent), [...(rows.get(str(r.parent)) ?? []), r]);
  for (const p of payments) {
    const pays = p.paymentType === 'Pay';
    const on = dayOf(p.date);
    const whole = fyo.pesa(str(p.amount ?? 0));
    const off = fyo.pesa(str(p.writeoff ?? 0));
    const account = str(pays ? p.account : p.paymentAccount);
    const kind = kindOf(account);
    const type = methods.get(str(p.paymentMethod));
    const says =
      type === 'Cash'
        ? 'cash'
        : type === 'Bank' || type === 'Transfer'
        ? 'bank'
        : kind;
    const by = { schemaName: Payment, name: str(p.name) };
    let named = fyo.pesa(0);
    for (const r of rows.get(str(p.name)) ?? []) {
      const amount = fyo.pesa(str(r.amount ?? 0)).abs();
      named = named.add(amount);
      if (r.referenceType !== PurchaseInvoice) continue;
      const written = whole.isZero() ? off : amount.mul(off).div(whole);
      const sign = pays ? 1 : -1;
      add(str(r.referenceName), {
        on,
        kind,
        amount: amount.sub(written).mul(sign),
        by,
        ...(kind === 'unknown' ? { why: 'otherAccount', account } : {}),
        ...(kind !== 'unknown' && says !== kind
          ? { method: str(p.paymentMethod) }
          : {}),
      });
      add(str(r.referenceName), {
        on,
        kind: 'unknown',
        amount: written.mul(sign),
        by,
        why: 'writtenOff',
      });
    }
    // Issue 420: a rounding difference is no advance.
    const settled = whole.sub(str(p.roundOff ?? 0));
    if (p.party && settled.gt(named))
      loose({
        party: str(p.party),
        on,
        amount: settled.sub(named).mul(pays ? 1 : -1),
        cash: kind !== 'bank',
        unclear: kind === 'unknown',
        by,
      });
  }
}

/** Journal lines that name a bill, and those that name only the supplier. */
async function addEntries(
  fyo: Fyo,
  accounts: Accounts,
  billOf: (name: string) => Bill | undefined,
  add: Add,
  loose: Loose,
  submitted = true
) {
  const entries = new Map(
    (
      (await fyo.db.getAllRaw(JournalEntry, {
        fields: ['name', 'date', 'entryType'],
        filters: { submitted, cancelled: false },
      })) as Raw[]
    ).map((r) => [str(r.name), r])
  );
  if (!entries.size) return;
  const s = fyo.singles.AccountingSettings;
  const exchange = new Set(
    [
      s?.exchangeGainAccount,
      s?.exchangeLossAccount,
      s?.exchangeRevaluationAccount,
    ].filter(Boolean)
  );
  const lines = new Map<string, Raw[]>();
  for (const r of await linesOf(
    fyo,
    'JournalEntryAccount',
    submitted ? null : [...entries.keys()],
    [
      'account',
      'party',
      'debit',
      'credit',
      'currency',
      'foreignDebit',
      'foreignCredit',
      'referenceType',
      'referenceName',
      'fxAdjustment',
      'isExchangeDifference',
    ]
  ))
    if (entries.has(str(r.parent)))
      lines.set(str(r.parent), [...(lines.get(str(r.parent)) ?? []), r]);
  const net = (r: Raw) =>
    fyo.pesa(str(r.debit ?? 0)).sub(fyo.pesa(str(r.credit ?? 0)));
  for (const [name, rows] of lines) {
    const entry = entries.get(name)!;
    const on = dayOf(entry.date);
    // The money's side of a line: every line against it but exchange rows.
    const against = (r: Raw) =>
      rows.filter(
        (o) =>
          !o.fxAdjustment &&
          !o.isExchangeDifference &&
          !exchange.has(str(o.account)) &&
          (net(r).gt(0) ? net(o).lt(0) : net(o).gt(0))
      );
    for (const r of rows) {
      const bill =
        r.referenceType === PurchaseInvoice
          ? billOf(str(r.referenceName))
          : undefined;
      if (!bill || r.account !== bill.account) {
        if (r.party && !r.referenceName && accounts.payable.has(str(r.account)))
          loose({
            party: str(r.party),
            on,
            amount: net(r),
            cash:
              entry.entryType !== 'Opening Entry' &&
              against(r).some(
                (o) =>
                  accounts.of(o.account) === 'cash' ||
                  accounts.transit.has(str(o.account))
              ),
            unclear: !against(r).some((o) => accounts.of(o.account) === 'cash'),
            by: { schemaName: JournalEntry, name },
          });
        continue;
      }
      if (r.fxAdjustment || r.isExchangeDifference) continue;
      const foreign =
        r.currency === bill.currency && bill.rate !== 1
          ? fyo
              .pesa(str(r.foreignDebit ?? 0))
              .sub(fyo.pesa(str(r.foreignCredit ?? 0)))
          : null;
      const amount =
        foreign && !foreign.isZero() ? foreign.mul(bill.rate) : net(r);
      const others = against(r);
      const kinds = new Set(others.map((o) => accounts.of(o.account)));
      const kind: Kind =
        entry.entryType !== 'Opening Entry' && kinds.size === 1
          ? [...kinds][0]
          : 'unknown';
      add(str(r.referenceName), {
        on,
        kind,
        amount,
        by: { schemaName: JournalEntry, name },
        ...(kind === 'unknown'
          ? {
              why: 'otherAccount' as const,
              account: [...new Set(others.map((o) => str(o.account)))].join(
                ', '
              ),
              ...(entry.entryType !== 'Opening Entry' && kinds.has('cash')
                ? { withCash: true as const }
                : {}),
            }
          : {}),
      });
    }
  }
}

/** What a bill was, and what was paid on it, up to a day. */
class At {
  readonly total: Money;
  readonly vat: Money;
  constructor(readonly fyo: Fyo, readonly bill: Bill, readonly day: string) {
    const notes = bill.notes.filter((n) => n.on <= day);
    this.total = notes.reduce((a, n) => a.sub(n.total), bill.total);
    this.vat = notes.reduce((a, n) => a.sub(n.vat), bill.vat);
  }
  /** Of the total on `day`, paid this way by `by` (or by `day`). */
  paid(kind: Kind, by = this.day): Money {
    const zero = this.fyo.pesa(0);
    const sum = this.bill.parts
      .filter((p) => p.kind === kind && p.on <= by)
      .reduce((a, p) => a.add(p.amount), zero);
    return sum.lt(0) ? zero : lesser(sum, this.total);
  }
  /** Not paid in any way by `by`. */
  unpaid(by = this.day): Money {
    const left = this.total
      .sub(this.paid('bank', by))
      .sub(this.paid('cash', by))
      .sub(this.paid('unknown', by));
    return left.gt(0) ? left : this.fyo.pesa(0);
  }
  vatOf(amount: Money): Money {
    return this.vat.isZero() || this.total.isZero()
      ? this.vat
      : this.fyo.pesa(this.vat.mul(amount).div(this.total).round(0));
  }
}

/** Whether only debit notes bring the day's purchases under the limit. */
const underByNotes = (fyo: Fyo, group: Group, day: string) =>
  group.bills
    .reduce((a, b) => a.add(new At(fyo, b, day).total), fyo.pesa(0))
    .lt(LIMIT);

interface Found {
  group: 'off' | 'back' | 'toCheck';
  reason: NotByBankReason;
  amount: Money;
  /** The day it is named by: the payment's, the due date, or the bill's. */
  on: string;
  parts?: Part[];
  /** Where it isn't the bill's average: what debit notes take off. */
  vat?: Money;
  /** The debit notes, where they are the reason. */
  by?: Part['by'][];
}

const periodOf = (day: string, kind: 'month' | 'quarter') =>
  vatPeriod(
    kind === 'month'
      ? day.slice(0, 7)
      : `${day.slice(0, 4)}-Q${Math.ceil(Number(day.slice(5, 7)) / 3)}`
  );

/**
 * The bill as the VAT returns see it: its VAT is on the return of its day in
 * the books, so what was paid before counts from that day.
 */
const inBooks = (bill: Bill): Bill => ({
  ...bill,
  parts: bill.parts.map((p) =>
    p.on < bill.booked ? { ...p, on: bill.booked, paidOn: p.on } : p
  ),
});

/** What the period's VAT return would name of one bill, as `inBooks`. */
function vatOfBill(
  fyo: Fyo,
  books: Books,
  at: At,
  period: Range & { kind: 'month' | 'quarter' },
  today: string
): Found[] {
  const { bill, day: asOf } = at;
  const found: Found[] = [];
  const add = (f: Found) => {
    if (f.amount.gt(0)) found.push(f);
  };
  const before = addDays(period.fromDate, -1);
  const inPeriod = (kind: Kind) =>
    bill.parts.filter((p) => p.kind === kind && p.on > before && p.on <= asOf);
  const last = (parts: Part[]) =>
    parts
      .map((p) => p.paidOn ?? p.on)
      .sort()
      .pop() ?? bill.day;
  const cash = inPeriod('cash');
  const cashNow = at.paid('cash').sub(at.paid('cash', before));
  const inCash = (group: Found['group'], reason: NotByBankReason) =>
    add({ group, reason, amount: cashNow, on: last(cash), parts: cash });
  const rest = (reason: NotByBankReason, on: string) => {
    const loose = books.loose(bill.group.key, asOf).gt(0);
    add({
      group: loose || reason === 'noDueDate' ? 'toCheck' : 'off',
      reason: loose ? 'paymentNamesNoBill' : reason,
      amount: at.unpaid(),
      on,
    });
  };

  // Due before it was in the books: it comes off on its first return.
  const due = bill.due && bill.due < bill.booked ? bill.booked : bill.due;
  /**
   * A debit note takes its VAT off the return, also where that VAT came off
   * before: the bill was past due, or paid in cash. Of what had come off, the
   * goods kept and not paid by bank stay off; of the rest, the goods sent back
   * go twice. What a bank paid in this period comes back by its own row, which
   * is of the goods kept only.
   */
  const offTwice = () => {
    const notes = bill.notes.filter((n) => n.on > before && n.on <= asOf);
    // Under the older rule nothing surely came off.
    if (!notes.length || bill.day < VAT_LIMIT_FROM) return;
    const zero = fyo.pesa(0);
    const then = new At(fyo, bill, before);
    const wasDue = !!due && due < period.fromDate;
    // Without a due date, only cash of the bill's own period, as it came off.
    const cashOff = bill.due
      ? then.paid('cash')
      : then.paid('cash', periodOf(bill.booked, period.kind).toDate);
    const unpaidOff = wasDue ? then.unpaid() : zero;
    const off = cashOff.add(unpaidOff);
    const kept = at.total
      .sub(at.paid('bank'))
      .sub(at.paid('unknown'))
      .sub(wasDue ? zero : at.unpaid());
    const stays = kept.gt(0) ? lesser(kept, off) : zero;
    const sum = (of: 'total' | 'vat') =>
      notes.reduce((a, n) => a.add(n[of]), zero);
    // By the VAT itself: what was sent back may have had none, or all of it.
    const vat = lesser(then.vatOf(off).sub(at.vatOf(stays)), sum('vat'));
    if (!vat.gt(0)) return;
    add({
      group: 'toCheck',
      reason: unpaidOff.gt(0) ? 'offTwicePastDue' : 'offTwiceCash',
      amount: lesser(off.sub(stays), sum('total')),
      vat,
      on: notes.map((n) => n.on).sort()[notes.length - 1],
      by: notes.map((n) => ({ schemaName: PurchaseInvoice, name: n.name })),
    });
  };

  if (!bill.due || !due) {
    // Cash in the bill's own period: that period, whenever it was due.
    if (within(bill.booked, period)) {
      inCash('off', 'paidInCash');
      rest('noDueDate', bill.booked);
    } else inCash('toCheck', 'noDueDate');
  } else if (due > period.toDate || bill.due >= today)
    inCash('off', 'paidInCash');
  else if (within(due, period)) {
    inCash('off', 'paidInCash');
    rest('pastDue', bill.due);
  } else {
    // It came off when due; what a bank pays now comes back.
    const dueEnd = periodOf(due, period.kind).toDate;
    const paidSince = (['bank', 'cash', 'unknown'] as const).reduce(
      (a, kind) => a.add(at.paid(kind, before)).sub(at.paid(kind, dueEnd)),
      fyo.pesa(0)
    );
    let left = at.unpaid(dueEnd).sub(paidSince);
    for (const p of inPeriod('bank').sort((a, b) => (a.on < b.on ? -1 : 1))) {
      const amount = lesser(p.amount, left);
      if (!amount.gt(0)) continue;
      left = left.sub(amount);
      const older = p.on < VAT_BACK_FROM;
      add({
        group: older ? 'toCheck' : 'back',
        reason: older ? 'olderRule' : 'paidByBankLater',
        amount,
        on: p.on,
        parts: [p],
      });
    }
  }
  offTwice();
  for (const p of inPeriod('unknown'))
    add({
      group: 'toCheck',
      reason: p.why!,
      amount: lesser(p.amount, at.total),
      on: p.paidOn ?? p.on,
      parts: [p],
    });
  return found;
}

/** Doubt about the whole purchase goes before any reason but a debit note's. */
const doubted = (f: Found, before: Before | null, notes: boolean): Found =>
  !f.by && (before || notes)
    ? { ...f, group: 'toCheck', reason: before ?? 'debitNote' }
    : f;

/** Why a purchase before the limit is to check. */
type Before = 'olderRule' | 'householdRule';
const beforeLimit = (day: string, from: string): Before | null =>
  day >= from
    ? null
    : from === HOUSEHOLD_COST_LIMIT_FROM
    ? 'householdRule'
    : 'olderRule';

function rowOf(at: At, f: Found, amounts: Partial<NotByBankRow>): NotByBankRow {
  const { bill } = at;
  const parts = f.parts ?? [];
  const methods = [...new Set(parts.flatMap((p) => p.method ?? []))];
  const accounts = [...new Set(parts.flatMap((p) => p.account ?? []))];
  return {
    bill: bill.name,
    party: bill.party,
    taxId: bill.taxId,
    invoiceNumber: bill.number,
    day: bill.day,
    dueDate: bill.due,
    total: at.total.round(0),
    amount: f.amount.round(0),
    ...amounts,
    reason: f.reason,
    on: f.on,
    paidBy: f.by ?? parts.map((p) => p.by),
    ...(methods.length ? { method: methods.join(', ') } : {}),
    ...(accounts.length ? { account: accounts.join(', ') } : {}),
    ...(parts.some((p) => p.withCash) ? { withCash: true } : {}),
  };
}

/** The lists of a period, and the suppliers `namesNoBill` names, by key. */
interface Lists {
  view: NotByBankView;
  loose: Map<string, string>;
}
const rowsByBill = ({ off, back, toCheck, inTime }: NotByBankView) => {
  const by = new Map<string, NotByBankRow[]>();
  const lists = [off.rows, back.rows, toCheck, inTime?.rows ?? []];
  for (const [k, rows] of lists.entries())
    for (const r of rows)
      by.set(r.bill, [...(by.get(r.bill) ?? []), { ...r, list: k } as never]);
  return by;
};

/**
 * With what goes by an answer, and who gave it. An answer never takes a bill
 * off a list without a word: wherever the lists differ from what the books
 * alone would name, the bill's answers are named, and the cash they allow, right
 * after the answer that allows it, also when that is another bill's. An answer
 * is also named in the period of its day, `inRange`.
 */
function withAnswered(
  fyo: Fyo,
  books: Books,
  lists: (books: Books) => Lists,
  inRange: (day: string) => boolean,
  dueDates: boolean
): NotByBankView {
  const { view, loose } = lists(books);
  const alone = byBooksAlone(books);
  if (!alone) return view;
  const before = lists(alone);
  const now = rowsByBill(view);
  const was = rowsByBill(before.view);
  const moved = ({ name, group }: Bill) =>
    JSON.stringify(now.get(name)) !== JSON.stringify(was.get(name)) ||
    loose.get(group.key) !== before.loose.get(group.key);
  const bills = books.groups.flatMap((g) => g.bills);
  const changes = new Set(bills.filter(moved));
  const keyOf = (bill: string, by: Part['by']) => `${bill}\n${documentKey(by)}`;
  // The answers that allow cash of this period's lists.
  const allows = new Set(
    [...changes].flatMap((b) =>
      b.parts.flatMap((p) =>
        (p.allowedBy ?? []).map((s) => keyOf(s.bill, s.by))
      )
    )
  );
  type Named = NonNullable<NotByBankView['answered']>[number];
  const rows: Named[] = [];
  const cash: { rows: Named[]; after: Set<string> }[] = [];
  for (const bill of bills) {
    const changed = changes.has(bill);
    const about = (days: (string | null | undefined)[]) =>
      changed || days.some((d) => !!d && inRange(d));
    const head = {
      bill: bill.name,
      party: bill.party,
      invoiceNumber: bill.number,
      day: bill.day,
      total: bill.total.round(0),
    };
    const said = ({ answer, dueDate, day, papers, by, kind, at }: InForce) => ({
      answer,
      ...(dueDate ? { dueDate } : {}),
      ...(day ? { countsFrom: day } : {}),
      ...(papers ? { papers } : {}),
      by,
      kind,
      at,
    });
    const { agreed } = bill;
    if (agreed && dueDates && about([bill.booked, bill.due]))
      rows.push({ ...head, about: 'dueDate', ...said(agreed) });
    const paid = new Map<string, Part[]>();
    for (const p of bill.parts)
      if (p.answer || p.allowedBy)
        paid.set(documentKey(p.by), [
          ...(paid.get(documentKey(p.by)) ?? []),
          p,
        ]);
    for (const parts of paid.values()) {
      const [{ by, on, ownDay, answer, allowedBy }] = parts;
      const amount = parts
        .reduce((a, p) => a.add(p.amount), fyo.pesa(0))
        .round(0);
      const its: Named[] =
        answer &&
        (allows.has(keyOf(bill.name, by)) ||
          about(parts.flatMap((p) => [p.on, p.ownDay])))
          ? [
              {
                ...head,
                about: 'payment',
                payment: by,
                amount,
                ...said(answer),
              },
            ]
          : [];
      if (allowedBy && changed) {
        // Who answered last, and every bill that was settled so.
        const [last] = [...allowedBy].sort((a, b) =>
          str(b.answer.at).localeCompare(str(a.answer.at))
        );
        cash.push({
          rows: [
            {
              ...head,
              about: 'restInCash',
              payment: by,
              amount,
              paidOn: ownDay ?? on,
              settled: [...new Set(allowedBy.map((s) => s.bill))].sort(),
              answer: last.answer.answer,
              by: last.answer.by,
              kind: last.answer.kind,
              at: last.answer.at,
            },
            // Who said that this was cash, which can be somebody else.
            ...its,
          ],
          after: new Set(allowedBy.map((s) => keyOf(s.bill, s.by))),
        });
      } else rows.push(...its);
    }
  }
  const byDay = (a: Named, b: Named) =>
    a.day.localeCompare(b.day) || a.bill.localeCompare(b.bill);
  rows.sort(byDay);
  // The cash after the last of the answers that allow it.
  for (const { rows: its, after } of cash.sort((a, b) =>
    byDay(b.rows[0], a.rows[0])
  )) {
    const last = rows.reduce(
      (at, r, k) =>
        r.about === 'payment' && after.has(keyOf(r.bill, r.payment!)) ? k : at,
      rows.length - 1
    );
    rows.splice(last + 1, 0, ...its);
  }
  const { note, ...rest } = view;
  return { ...rest, ...(rows.length ? { answered: rows } : {}), note };
}

const inOrder = (a: NotByBankRow, b: NotByBankRow) =>
  a.on.localeCompare(b.on) || a.bill.localeCompare(b.bill);

/** Null when it isn't for this company; `unread` when it can't be told. */
async function booksFor(fyo: Fyo): Promise<Books | 'currency' | null> {
  if (!isVietnamCompany(fyo)) return null;
  if (fyo.singles.SystemSettings?.currency !== 'VND') return 'currency';
  return await read(fyo);
}

type Drafts = Map<string, Part[]>;

/**
 * The drafts that pay a purchase bill, by bill: read as posted payments are,
 * so a refund is none, and what a write-off closes isn't paid.
 */
async function draftsThatPay(fyo: Fyo, books: Books): Promise<Drafts> {
  const drafts: Drafts = new Map();
  const add: Add = (bill, p) =>
    void drafts.set(bill, [...(drafts.get(bill) ?? []), p]);
  const none = () => undefined;
  await addPayments(fyo, books.accounts.of, add, none, false);
  await addEntries(
    fyo,
    books.accounts,
    (name) => books.byName.get(name),
    add,
    none,
    false
  );
  return drafts;
}

/** The parts of one bill, by document: what each pays, and from what. */
function paying(fyo: Fyo, parts: Part[], open: Money, payBy: string) {
  const by = new Map<string, Part[]>();
  for (const p of parts)
    if (p.why !== 'writtenOff')
      by.set(p.by.name, [...(by.get(p.by.name) ?? []), p]);
  return [...by.values()].flatMap((of) => {
    const amount = of.reduce((a, p) => a.add(p.amount), fyo.pesa(0));
    // One document pays a bill from one kind of account, or doesn't say.
    const { by: document, kind, on, paidOn } = of[0];
    const date = paidOn ?? on;
    return amount.gt(0)
      ? [
          {
            ...document,
            kind,
            amount,
            date,
            ...(amount.lt(open) ? { part: true as const } : {}),
            ...(date > payBy ? { late: true as const } : {}),
          },
        ]
      : [];
  });
}

/** The purchases to name beside the VAT return of a month or a quarter. */
export async function vatNotByBank(
  fyo: Fyo,
  period: string,
  today = companyTodaySync(fyo)
): Promise<NotByBankView | null> {
  return (await vatNotByBankIn(fyo, [period], today))[0];
}

/** The last due date that counts as soon. */
function lastSoon(range: Range, today: string): string {
  const soon = addDays(today, SOON_DAYS);
  return soon > range.toDate ? soon : range.toDate;
}

/**
 * Whether any bill's due date makes it past due in the running period, or due
 * soon: most often none does, and the books needn't be read. The days as
 * `read` and `vatOfBill` have them: due on the invoice's day at the earliest,
 * and past due from the day in the books. By dates alone: `outstandingAmount`
 * is 0 already for a payment dated after today.
 */
async function anyDue(fyo: Fyo, range: Range, today: string): Promise<boolean> {
  if (await anyAgreedDueDate(fyo)) return true;
  const bills = (await fyo.db.getAllRaw(PurchaseInvoice, {
    fields: ['date', 'invoiceDate', 'dueDate', 'returnAgainst'],
    filters: { submitted: true, cancelled: false },
  })) as Raw[];
  const last = lastSoon(range, today);
  return bills.some((r) => {
    if (!r.dueDate || r.returnAgainst) return false;
    const due = dueOf(r)!;
    return (
      due <= last && (due >= range.fromDate || dayOf(r.date) >= range.fromDate)
    );
  });
}

/**
 * For Home: what a bank payment still saves in the running VAT period, by the
 * saved filing frequency, else by month. Null with nothing to do.
 */
export async function payByBankNow(
  fyo: Fyo,
  today = companyTodaySync(fyo)
): Promise<PayByBankView | null> {
  if (!isVietnamCompany(fyo)) return null;
  const month = today.slice(0, 7);
  const { stretches } = await savedFiling(fyo);
  const quarterly = filingPeriods(stretches, month, month)[0]?.months === 3;
  const period = quarterly
    ? `${month.slice(0, 4)}-Q${Math.ceil(Number(month.slice(5)) / 3)}`
    : month;
  if (!(await anyDue(fyo, vatPeriod(period), today))) return null;
  const found = (await vatNotByBank(fyo, period, today))?.inTime;
  if (!found?.payBy) return null;
  const { late, soon, total, payBy } = found;
  const drafted = found.rows.filter((r) => !r.maybePaid && r.drafted).length;
  return { period, late, soon, total, payBy, drafted };
}

/** The same for several periods, the books read once. */
export async function vatNotByBankIn(
  fyo: Fyo,
  periods: string[],
  today = companyTodaySync(fyo)
): Promise<(NotByBankView | null)[]> {
  const books = periods.length ? await booksFor(fyo) : null;
  const drafts: Drafts =
    books &&
    books !== 'currency' &&
    books.groups.length &&
    periods.some((p) => within(today, vatPeriod(p)))
      ? await draftsThatPay(fyo, books)
      : (new Map() as Drafts);
  return periods.map((p) =>
    !books
      ? null
      : books === 'currency'
      ? unread()
      : withAnswered(
          fyo,
          books,
          (of) => vatOf(fyo, of, p, today, drafts),
          (day) => within(day, vatPeriod(p)),
          true
        )
  );
}

function vatOf(
  fyo: Fyo,
  books: Books,
  period: string,
  today: string,
  drafts: Drafts
): Lists {
  const range = vatPeriod(period);
  const running = within(today, range);
  const lastDue = lastSoon(range, today);
  const asOf = range.toDate < today ? range.toDate : today;
  const rows = { off: [], back: [], toCheck: [] } as Record<
    Found['group'],
    NotByBankRow[]
  >;
  const sums = { off: fyo.pesa(0), back: fyo.pesa(0) };
  const inTime = {
    rows: [] as NotByBankRow[],
    late: 0,
    soon: 0,
    total: fyo.pesa(0),
    payBy: null as string | null,
  };
  const save = (at: At, f: Found, payBy: string, maybePaid: boolean) => {
    const vat = at.vatOf(f.amount);
    // Posted payments of a later day too: the bill isn't paid yet.
    const after = at.bill.parts.filter((p) => p.on > asOf);
    const pays = [
      ...paying(fyo, after, f.amount, payBy).map((p) => ({
        ...p,
        posted: true as const,
      })),
      ...paying(fyo, drafts.get(at.bill.name) ?? [], f.amount, payBy),
    ];
    const inTimeByBank = pays
      .filter((p) => p.kind === 'bank' && !p.late)
      .reduce((a, p) => a.add(p.amount), fyo.pesa(0));
    inTime.rows.push(
      rowOf(at, f, {
        vat: vat.round(0),
        payBy,
        ...(maybePaid ? { maybePaid } : {}),
        ...(pays.length
          ? { drafts: pays.map((p) => ({ ...p, amount: p.amount.round(0) })) }
          : {}),
        ...(inTimeByBank.gte(f.amount) ? { drafted: true as const } : {}),
      })
    );
    if (maybePaid) return;
    inTime[f.reason === 'pastDue' ? 'late' : 'soon']++;
    inTime.total = inTime.total.add(vat);
    if (!inTime.payBy || payBy < inTime.payBy) inTime.payBy = payBy;
  };
  for (const group of books.groups) {
    const notes = underByNotes(fyo, group, asOf);
    for (const bill of group.bills) {
      const at = new At(fyo, inBooks(bill), asOf);
      // One with nothing left may still have a debit note to name.
      if (bill.booked > asOf || !bill.vat.gt(0)) continue;
      const older = bill.day < VAT_LIMIT_FROM;
      for (const raw of vatOfBill(fyo, books, at, range, today)) {
        if (!raw.vat && !at.vat.gt(0)) continue;
        // Past due in the running period: a bank payment still saves it.
        if (
          running &&
          !older &&
          raw.reason === 'pastDue' &&
          bill.due! >= VAT_BACK_FROM
        ) {
          save(at, raw, range.toDate, false);
          continue;
        }
        const f = doubted(raw, older ? 'olderRule' : null, notes);
        const vat = f.vat ?? at.vatOf(f.amount);
        rows[f.group].push(rowOf(at, f, { vat: vat.round(0) }));
        if (f.group !== 'toCheck') sums[f.group] = sums[f.group].add(vat);
      }
      const amount = at.unpaid();
      if (!running || older || !amount.gt(0) || !at.vat.gt(0)) continue;
      if (!bill.due || bill.due < today || bill.due > lastDue) continue;
      save(
        at,
        { group: 'off', reason: 'dueSoon', amount, on: bill.due },
        bill.due,
        books.loose(bill.group.key, asOf).gt(0)
      );
    }
  }
  const unnamed = namesNoBill(
    fyo,
    books,
    range,
    asOf,
    (bill) =>
      bill.vat.gt(0) &&
      // Said already of its bill.
      !rows.toCheck.some(
        (r) => r.bill === bill.name && r.reason === 'paymentNamesNoBill'
      )
  );
  const view: NotByBankView = {
    from: range.fromDate,
    to: range.toDate,
    off: { rows: rows.off.sort(inOrder), total: sums.off.round(0) },
    back: { rows: rows.back.sort(inOrder), total: sums.back.round(0) },
    toCheck: rows.toCheck.sort(inOrder),
    ...(inTime.rows.length
      ? {
          inTime: {
            ...inTime,
            rows: inTime.rows.sort(
              (a, b) =>
                Number(b.reason === 'pastDue') -
                  Number(a.reason === 'pastDue') || inOrder(a, b)
            ),
            total: inTime.total.round(0),
          },
        }
      : {}),
    ...unnamed.view,
    note: NOT_BY_BANK_LIMITS,
  };
  return { view, loose: unnamed.loose };
}

/**
 * Cash of the period to a supplier that names no bill, while such a bill of
 * theirs (`counts`) isn't paid: it may be for that one. By supplier, and only
 * what wasn't used for a bill since.
 */
function namesNoBill(
  fyo: Fyo,
  books: Books,
  range: Range,
  asOf: string,
  counts: (bill: Bill) => boolean
): { view: Pick<NotByBankView, 'namesNoBill'>; loose: Lists['loose'] } {
  const loose: Lists['loose'] = new Map();
  const keys = new Set(
    books.groups
      .filter((g) =>
        g.bills.some((b) => counts(b) && new At(fyo, b, asOf).unpaid().gt(0))
      )
      .map((g) => g.key)
  );
  const found: NonNullable<NotByBankView['namesNoBill']> = [];
  for (const key of keys) {
    const parts = books.looseCash(key, {
      fromDate: range.fromDate,
      toDate: asOf,
    });
    const amount = lesser(
      parts.reduce((a, p) => a.add(p.amount), fyo.pesa(0)),
      books.loose(key, asOf)
    );
    if (!amount.gt(0)) continue;
    const paid = parts.filter((p) => p.amount.gt(0));
    loose.set(key, amount.round(0));
    found.push({
      party: paid[0].party,
      amount: amount.round(0),
      on: paid.map((p) => p.on).sort()[paid.length - 1],
      paidBy: paid.map((p) => p.by),
      ...(paid.some((p) => p.unclear) ? { unclear: true as const } : {}),
    });
  }
  found.sort(
    (a, b) => a.on.localeCompare(b.on) || a.party.localeCompare(b.party)
  );
  return { view: found.length ? { namesNoBill: found } : {}, loose };
}

const unread = (): NotByBankView => ({
  from: '',
  to: '',
  off: { rows: [], total: '0' },
  back: { rows: [], total: '0' },
  toCheck: [],
  unread: 'currency',
  note: "Pacioli names purchases not paid by bank only in books kept in đồng, so these weren't checked.",
});

/**
 * From which day the limit holds for the cost of what is bought that day; null
 * when it is no cost against a tax on income.
 */
async function costLimitOn(fyo: Fyo, day: string): Promise<string | null> {
  const type = await organizationTypeOn(fyo, day);
  if (type === 'landlord') return null;
  if (type === 'household')
    return (await householdTaxStatusOn(fyo, day)).inForce?.status ===
      'taxableIncome'
      ? HOUSEHOLD_COST_LIMIT_FROM
      : null;
  if (
    type === 'micro' &&
    (await microTaxGroupOn(fyo, day)).inForce?.cit !== 'taxableIncome'
  )
    return null;
  return COST_LIMIT_FROM;
}

/**
 * The purchases paid in cash in each year, to name beside its costs: without
 * the VAT that could be deducted, with the VAT that couldn't.
 */
export async function costNotByBank(
  fyo: Fyo,
  years: Range[],
  today = companyTodaySync(fyo)
): Promise<(NotByBankView | null)[]> {
  const books = await booksFor(fyo);
  if (!books) return years.map(() => null);
  if (books === 'currency') return years.map(unread);
  const limits = new Map<string, string | null>();
  for (const { bills } of books.groups)
    if (!limits.has(bills[0].day))
      limits.set(bills[0].day, await costLimitOn(fyo, bills[0].day));
  return years.map((year) =>
    withAnswered(
      fyo,
      books,
      (of) => costOf(fyo, of, year, today, limits),
      (day) => within(day, year),
      false
    )
  );
}

function costOf(
  fyo: Fyo,
  books: Books,
  year: Range,
  today: string,
  limits: Map<string, string | null>
): Lists {
  const asOf = year.toDate < today ? year.toDate : today;
  const off: NotByBankRow[] = [];
  const toCheck: NotByBankRow[] = [];
  let total = fyo.pesa(0);
  for (const group of books.groups) {
    const notes = underByNotes(fyo, group, asOf);
    for (const bill of group.bills) {
      const at = new At(fyo, bill, asOf);
      if (bill.day > asOf || !at.total.gt(0)) continue;
      const parts = bill.parts.filter(
        (p) => p.kind !== 'bank' && p.on <= asOf && within(p.on, year)
      );
      if (!parts.length) continue;
      const from = limits.get(bill.day);
      if (!from) continue;
      const cash = parts.filter((p) => p.kind === 'cash');
      const found: Found[] = [
        {
          group: 'off',
          reason: 'paidInCash',
          amount: at
            .paid('cash')
            .sub(at.paid('cash', addDays(year.fromDate, -1))),
          on:
            cash
              .map((p) => p.on)
              .sort()
              .pop() ?? bill.day,
          parts: cash,
        },
        ...parts
          .filter((p) => p.kind === 'unknown')
          .map(
            (p): Found => ({
              group: 'toCheck',
              reason: p.why!,
              amount: lesser(p.amount, at.total),
              on: p.on,
              parts: [p],
            })
          ),
      ];
      for (const raw of found) {
        if (!raw.amount.gt(0)) continue;
        const f = doubted(raw, beforeLimit(bill.day, from), notes);
        const cost = f.amount.sub(at.vatOf(f.amount));
        (f.group === 'off' ? off : toCheck).push(
          rowOf(at, f, { cost: cost.round(0) })
        );
        if (f.group === 'off') total = total.add(cost);
      }
    }
  }
  const unnamed = namesNoBill(
    fyo,
    books,
    year,
    asOf,
    (bill) => !!limits.get(bill.day)
  );
  const view: NotByBankView = {
    from: year.fromDate,
    to: year.toDate,
    off: { rows: off.sort(inOrder), total: total.round(0) },
    back: { rows: [], total: '0' },
    toCheck: toCheck.sort(inOrder),
    ...unnamed.view,
    note: NOT_BY_BANK_LIMITS,
  };
  return { view, loose: unnamed.loose };
}

/**
 * The posted bills an answer can be about, and of each the payments whose
 * account doesn't say cash or bank, answered or not. Not an entry that pays
 * partly in cash: one answer for all of it would hide what the books show.
 */
export async function billsToAnswer(fyo: Fyo): Promise<
  Map<
    string,
    {
      party: string;
      /** The same for one taxpayer entered twice. */
      supplier: string;
      day: string;
      total: string;
      payments: Set<string>;
    }
  >
> {
  const books = await booksFor(fyo);
  if (!books || books === 'currency') return new Map();
  return new Map(
    books.groups
      .flatMap((g) => g.bills)
      .map((b) => [
        b.name,
        {
          party: b.party,
          supplier: b.group.key,
          day: b.day,
          total: b.total.round(0),
          payments: new Set(
            b.parts
              .filter(
                (p) => p.answer || (p.why === 'otherAccount' && !p.withCash)
              )
              .map((p) => documentKey(p.by))
          ),
        },
      ])
  );
}

/** What a draft would pay in cash, by bill, and on which day. */
interface DraftCash {
  on: string;
  paid: Map<string, Money>;
}
async function draftCash(
  fyo: Fyo,
  schemaName: string,
  name: string,
  kindOf: (account: unknown) => Kind
): Promise<DraftCash> {
  const paid = new Map<string, Money>();
  const [head] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'date', 'submitted', 'cancelled'],
    filters: { name },
  })) as Raw[];
  const cash = { on: dayOf(head?.date), paid };
  if (!head || head.submitted || head.cancelled) return cash;
  const add = (bill: unknown, amount: Money) =>
    amount.gt(0) &&
    paid.set(str(bill), (paid.get(str(bill)) ?? fyo.pesa(0)).add(amount));
  if (schemaName === Payment) {
    const [p] = (await fyo.db.getAllRaw(Payment, {
      fields: ['paymentType', 'account', 'amount', 'writeoff'],
      filters: { name },
    })) as Raw[];
    if (p.paymentType !== 'Pay' || kindOf(p.account) !== 'cash') return cash;
    const whole = fyo.pesa(str(p.amount ?? 0));
    const off = fyo.pesa(str(p.writeoff ?? 0));
    for (const r of (await fyo.db.getAllRaw('PaymentFor', {
      fields: ['referenceType', 'referenceName', 'amount'],
      filters: { parent: name },
    })) as Raw[]) {
      const amount = fyo.pesa(str(r.amount ?? 0)).abs();
      if (r.referenceType === PurchaseInvoice)
        add(
          r.referenceName,
          whole.isZero() ? amount : amount.sub(amount.mul(off).div(whole))
        );
    }
  }
  if (schemaName === JournalEntry) {
    const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['account', 'debit', 'credit', 'referenceType', 'referenceName'],
      filters: { parent: name },
    })) as Raw[];
    const from = new Set(
      rows
        .filter((r) => fyo.pesa(str(r.credit ?? 0)).gt(0))
        .map((r) => kindOf(r.account))
    );
    if (from.size !== 1 || !from.has('cash')) return cash;
    for (const r of rows)
      if (r.referenceType === PurchaseInvoice)
        add(r.referenceName, fyo.pesa(str(r.debit ?? 0)));
  }
  if (schemaName === PurchaseInvoice) {
    const [bill] = (await fyo.db.getAllRaw(PurchaseInvoice, {
      fields: ['makeAutoPayment', 'returnAgainst', 'baseGrandTotal'],
      filters: { name },
    })) as Raw[];
    const account = fyo.singles.Defaults?.purchasePaymentAccount;
    if (
      bill.makeAutoPayment &&
      !bill.returnAgainst &&
      account &&
      kindOf(account) === 'cash'
    )
      add(name, fyo.pesa(str(bill.baseGrandTotal ?? 0)));
  }
  return cash;
}

interface Asked {
  schemaName: string;
  name: string;
  action?: string;
  status?: string;
}
const PAYS = [Payment, JournalEntry, PurchaseInvoice] as string[];

/**
 * What drafts that pay bills in cash may cost in tax, each by itself. Read
 * live, for display only: not in contentHash, the snapshot or the signature.
 * The books are read once for all of them.
 */
async function cashCosts(
  fyo: Fyo,
  asked: Asked[]
): Promise<{ schemaName: string; name: string; cashCost: CashCostView }[]> {
  const docs = asked.filter(
    ({ schemaName, action, status }) =>
      PAYS.includes(schemaName) &&
      (!action || action === 'submit') &&
      status !== 'rejected' &&
      status !== 'superseded'
  );
  if (
    !docs.length ||
    !isVietnamCompany(fyo) ||
    fyo.singles.SystemSettings?.currency !== 'VND'
  )
    return [];
  const { of: kindOf } = await kindsOfAccounts(fyo);
  const paying: { doc: Asked; cash: DraftCash }[] = [];
  for (const doc of docs) {
    const cash = await draftCash(fyo, doc.schemaName, doc.name, kindOf);
    if (cash.paid.size) paying.push({ doc, cash });
  }
  if (!paying.length) return [];
  const books = await read(
    fyo,
    new Set(
      paying
        .filter(({ doc }) => doc.schemaName === PurchaseInvoice)
        .map(({ doc }) => doc.name)
    )
  );
  const answers = [];
  for (const { doc, cash } of paying) {
    const cashCost = await cashCostOf(fyo, books, cash);
    if (cashCost)
      answers.push({ schemaName: doc.schemaName, name: doc.name, cashCost });
  }
  return answers;
}

/** Beside one draft or its approval. */
export async function withCashCost(
  fyo: Fyo,
  doc: Asked
): Promise<{ cashCost?: CashCostView }> {
  const [found] = await cashCosts(fyo, [doc]);
  return found ? { cashCost: found.cashCost } : {};
}

/** Beside a batch of approvals, until it is decided. */
export async function batchCashCosts(
  fyo: Fyo,
  items: { schemaName: string; name: string }[],
  status?: string
): Promise<{ cashCosts?: Awaited<ReturnType<typeof cashCosts>> }> {
  if (status !== 'pending') return {};
  const found = await cashCosts(
    fyo,
    items.map(({ schemaName, name }) => ({ schemaName, name }))
  );
  return found.length ? { cashCosts: found } : {};
}

async function cashCostOf(
  fyo: Fyo,
  books: Books,
  { on, paid }: DraftCash
): Promise<CashCostView | null> {
  const today = companyTodaySync(fyo);
  const bills: CashCostView['bills'] = [];
  let vat = fyo.pesa(0);
  let cost = fyo.pesa(0);
  let household = false;
  let paidBefore = false;
  for (const [billName, wanted] of paid) {
    const bill = books.byName.get(billName);
    if (!bill) continue;
    // As the lists have it once it is posted.
    if (whileDue(bill, on) && restMayBeCash(fyo, bill.group, on)) continue;
    const at = new At(fyo, bill, today < bill.day ? bill.day : today);
    if (!at.total.gt(0)) continue;
    const amount = lesser(wanted, at.total);
    const itsVat = at.vatOf(amount);
    const from = await costLimitOn(fyo, bill.day);
    const itsCost = from ? amount.sub(itsVat) : null;
    if (itsVat.isZero() && !itsCost) continue;
    const check =
      beforeLimit(bill.day, from ?? COST_LIMIT_FROM) ??
      (underByNotes(fyo, bill.group, at.day) ? ('debitNote' as const) : null);
    if ((await organizationTypeOn(fyo, bill.day)) === 'household')
      household = true;
    if (at.paid('cash').gt(0)) paidBefore = true;
    bills.push({
      bill: bill.name,
      party: bill.party,
      day: bill.day,
      invoiceNumber: bill.number,
      total: at.total.round(0),
      amount: amount.round(0),
      vat: itsVat.isZero() ? null : itsVat.round(0),
      cost: itsCost ? itsCost.round(0) : null,
      sameDay: bill.group.bills
        .filter((b) => b !== bill)
        .map((b) => b.name)
        .sort(),
      ...(check ? { check } : {}),
    });
    if (check) continue;
    vat = vat.add(itsVat);
    if (itsCost) cost = cost.add(itsCost);
  }
  if (!bills.length) return null;
  const view = {
    bills,
    vat: vat.isZero() ? null : vat.round(0),
    cost: cost.isZero() ? null : cost.round(0),
    household,
    paidBefore,
  };
  return { ...view, note: cashNote(view) };
}

/** What the agent is told. The page has the owner's words. */
function cashNote(view: Omit<CashCostView, 'note'>): string {
  const lost = [
    ...(view.vat ? [`VAT of ${view.vat} đồng may not be deductible`] : []),
    ...(view.cost
      ? [`${view.cost} đồng may not count as a cost for the tax on income`]
      : []),
  ];
  const check = view.bills.filter((b) => b.check).map((b) => b.bill);
  const keeps = view.household
    ? 'keeps it a deductible cost'
    : 'keeps it deductible';
  return [
    `This pays ${view.bills
      .map((b) => b.bill)
      .join(
        ', '
      )} in cash. A supplier's purchases of one day that come to 5 million đồng or more, VAT included, must be paid by bank to be deductible.`,
    ...(lost.length ? [`Paid like this, ${lost.join(', and ')}.`] : []),
    ...(check.length
      ? [
          `An accountant should check ${check.join(', ')}: ${
            view.household
              ? "it is from before the rule of 5 March 2026 and the decree doesn't say whether it counts for the whole year"
              : 'an older limit may apply'
          }, or only a debit note brings the purchase under 5 million.`,
        ]
      : []),
    `If this hasn't been paid yet, a transfer from the business's bank account to the supplier's account ${keeps}. Cash paid into the supplier's account counts as cash.`,
    ...(view.paidBefore
      ? [
          "Only the part paid by transfer stays deductible. The part already paid in cash doesn't become deductible again.",
        ]
      : []),
    'Tell the Human this before they decide. If the cash is paid already, record it as it was: this never refuses it.',
  ].join(' ');
}
