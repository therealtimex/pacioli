/**
 * Issue 382: what of each payment to a foreign contractor is for goods, by the
 * bills it names, when the owner said that goods and services have prices of
 * their own. A payment has its bill's proportion, in the order of the days and
 * then of the names, over the whole life of the bill, so that the parts add up
 * to the bill's goods. A debit note changes only what is paid after it.
 *
 * What names no bill has no part here, so it is taxed in full. Tax in an entry
 * of its own that names none goes with the payment the owner linked it to, as
 * the next part of that payment's bill; if the two name different bills,
 * neither is split.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import {
  GoodsApart,
  goodsApartFor,
  savedGoodsApart,
  savedTaxLinks,
} from 'models/regionalModels/vn/fctReturnChoices';
import { abs, parseUnits, Units, ZERO } from '../decimal';
import { appliedToOriginal } from '../invoiceSettlements';
import { dateToISO } from '../money';
import { BillGoods, billGoods, noteGoods } from './billGoods';
import { BillParts, DONG, goodsIn } from './goodsApart';

type Row = Record<string, unknown>;
const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;
export const docKey = (d: { schemaName: string; name: string }) =>
  `${d.schemaName}\u0000${d.name}`;

interface PaidBy {
  /** Of `named`. */
  goods: Units;
  /** What it settles by naming a bill, whether or not that is split. */
  named: Units;
}

/** What one document settles of the bills whose goods have their own price. */
export interface GoodsPaid {
  /** By bills in the books' currency. */
  own: PaidBy;
  /** By bills in another currency, in that currency. */
  foreign: PaidBy;
  /** Of a journal entry with bills in another currency. */
  entry?: EntryLines;
  bills: string[];
  /** Linked to an entry that names another bill: not split. */
  conflict?: true;
}

/**
 * A journal entry's own lines for a party, and the exchange difference it
 * made. The ledger merges the lines on one account, so there a part that names
 * no bill can't be told from the bill's.
 */
interface EntryLines {
  lines: { account: string; debit: Units; foreign: Units }[];
  exchange: Units;
}

interface Settled {
  key: string;
  name: string;
  date: string;
  /** After the documents of that day and name: tax linked to a payment. */
  after?: string;
  amount: Units;
}

const inOrder = (a: Settled, b: Settled) =>
  a.date.localeCompare(b.date) ||
  a.name.localeCompare(b.name) ||
  (a.after ?? '').localeCompare(b.after ?? '');

/**
 * The books' value of 1 in the bills' currency, by a payment's own lines, as
 * two numbers: what it settled of them, and what that cost at its own rate.
 */
async function rateOf(
  fyo: Fyo,
  entry: string,
  bills: Set<string>
): Promise<{ foreign: Units; value: Units }> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: [
      'debit',
      'credit',
      'foreignDebit',
      'foreignCredit',
      'referenceName',
      'isExchangeDifference',
    ],
    filters: { parent: entry },
  })) as Row[];
  let [foreign, value] = [ZERO, ZERO];
  for (const r of rows) {
    const named = bills.has(String(r.referenceName));
    if (named) foreign += u(r.foreignDebit) - u(r.foreignCredit);
    if (named || Number(r.isExchangeDifference))
      value += u(r.debit) - u(r.credit);
  }
  return { foreign, value };
}

async function entryLines(
  fyo: Fyo,
  entry: string,
  party: string
): Promise<EntryLines> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: [
      'account',
      'party',
      'debit',
      'credit',
      'foreignDebit',
      'foreignCredit',
      'isExchangeDifference',
    ],
    filters: { parent: entry },
  })) as Row[];
  return {
    lines: rows
      .filter((r) => r.party === party)
      .map((r) => ({
        account: String(r.account),
        debit: u(r.debit) - u(r.credit),
        foreign: u(r.foreignDebit) - u(r.foreignCredit),
      })),
    exchange: rows
      .filter((r) => Number(r.isExchangeDifference))
      .reduce((n, r) => n + u(r.debit) - u(r.credit), ZERO),
  };
}

/**
 * Adds the tax entries that the owner linked to a payment and that name no
 * bill, to the payment's bills by what it pays of each. Returns the documents
 * whose link joins two different bills.
 */
async function addLinkedTax(
  fyo: Fyo,
  settled: Map<string, Settled[]>,
  foreign: Set<string>
): Promise<Set<string>> {
  const conflicts = new Set<string>();
  for (const link of await savedTaxLinks(fyo)) {
    const [pay, tax] = [docKey(link.payment), docKey(link.withholding)];
    const of = (key: string) =>
      [...settled].flatMap(([bill, all]) =>
        all.filter((x) => x.key === key).map((x) => ({ bill, ...x }))
      );
    const paid = of(pay);
    const own = of(tax);
    if (own.length) {
      if (own.some((x) => !paid.some((y) => y.bill === x.bill)))
        for (const key of [pay, tax]) conflicts.add(key);
      continue;
    }
    const total = paid.reduce((n, x) => n + x.amount, ZERO);
    if (total <= ZERO || link.withholding.schemaName !== 'JournalEntry')
      continue;
    // Bills in two currencies have no common proportion.
    const inForeign = foreign.has(paid[0].bill);
    if (paid.some((x) => foreign.has(x.bill) !== inForeign)) continue;
    const [entry] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name'],
      filters: {
        name: link.withholding.name,
        submitted: true,
        cancelled: false,
      },
    })) as Row[];
    if (!entry) continue;
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
      fields: ['debit', 'credit', 'foreignDebit', 'foreignCredit'],
      filters: { parent: link.withholding.name, party: link.party },
    })) as Row[];
    const sum = (debit: string, credit: string) =>
      rows.reduce((n, r) => n + u(r[debit]) - u(r[credit]), ZERO);
    let amount = inForeign
      ? sum('foreignDebit', 'foreignCredit')
      : sum('debit', 'credit');
    // A line that names no bill may have no foreign amount: at the payment's
    // rate then.
    if (inForeign && amount === ZERO) {
      const { foreign: of, value } = await rateOf(
        fyo,
        link.payment.name,
        new Set(paid.map((x) => x.bill))
      );
      if (value > ZERO) amount = (sum('debit', 'credit') * of) / value;
    }
    let given = ZERO;
    for (const [i, x] of paid.entries()) {
      const part =
        i === paid.length - 1 ? amount - given : (amount * x.amount) / total;
      given += part;
      settled.get(x.bill)!.push({
        key: tax,
        name: x.name,
        date: x.date,
        after: link.withholding.name,
        amount: part,
      });
    }
  }
  return conflicts;
}

/** The live documents that name these bills, by bill. */
async function settledBy(
  fyo: Fyo,
  bills: { name: string; foreign: boolean }[]
): Promise<Map<string, Settled[]>> {
  const out = new Map<string, Settled[]>(bills.map((b) => [b.name, []]));
  const foreign = new Set(bills.filter((b) => b.foreign).map((b) => b.name));
  const live = async (schemaName: string, names: string[]) =>
    new Map(
      (names.length
        ? ((await fyo.db.getAllRaw(schemaName, {
            fields: ['name', 'date'],
            filters: {
              name: ['in', [...new Set(names)]],
              submitted: true,
              cancelled: false,
            },
          })) as Row[])
        : []
      ).map((r) => [String(r.name), dateToISO(r.date) ?? ''])
    );
  for (const [schemaName, child, fields, of] of [
    [
      ModelNameEnum.Payment,
      ModelNameEnum.PaymentFor,
      ['amount'],
      (r: Row) => u(r.amount),
    ],
    [
      ModelNameEnum.JournalEntry,
      ModelNameEnum.JournalEntryAccount,
      ['debit', 'credit', 'foreignDebit', 'foreignCredit'],
      (r: Row) =>
        foreign.has(String(r.referenceName))
          ? u(r.foreignDebit) - u(r.foreignCredit)
          : u(r.debit) - u(r.credit),
    ],
  ] as [string, string, string[], (r: Row) => Units][]) {
    const rows = (await fyo.db.getAllRaw(child, {
      fields: ['parent', 'referenceName', ...fields],
      filters: {
        referenceType: ModelNameEnum.PurchaseInvoice,
        referenceName: ['in', bills.map((b) => b.name)],
      },
    })) as Row[];
    const dates = await live(
      schemaName,
      rows.map((r) => String(r.parent))
    );
    for (const r of rows) {
      const name = String(r.parent);
      const date = dates.get(name);
      if (date === undefined) continue;
      const list = out.get(String(r.referenceName))!;
      const key = docKey({ schemaName, name });
      const had = list.find((x) => x.key === key);
      if (had) had.amount += of(r);
      else list.push({ key, name, date, amount: of(r) });
    }
  }
  return out;
}

interface Bill {
  name: string;
  party: string;
  foreign: boolean;
}

const INVOICE_FIELDS = [
  'name',
  'party',
  'date',
  'currency',
  'returnAgainst',
  'baseGrandTotal',
  'grandTotal',
  'outstandingAmount',
  'submitted',
  'cancelled',
];

const billOf = (fyo: Fyo, b: Row): Bill => ({
  name: String(b.name),
  party: String(b.party),
  foreign:
    String(b.currency) !==
    String(fyo.singles.SystemSettings?.currency ?? 'VND'),
});

/** What of each document that settles a bill is for its goods, in order. */
async function goodsByOrder(
  fyo: Fyo,
  bill: Bill,
  parts: BillGoods | null,
  settled: Settled[],
  /** Its debit notes, as rows of PurchaseInvoice. */
  notes: Row[],
  conflicts: Set<string>
): Promise<{ key: string; amount: Units; goods: Units }[]> {
  const back: (Settled & { parts: BillParts | null })[] = [];
  if (parts)
    for (const n of notes)
      back.push({
        key: '',
        date: dateToISO(n.date) ?? '',
        name: String(n.name),
        amount: bill.foreign
          ? abs(u(n.grandTotal))
          : (await appliedToOriginal(fyo, ModelNameEnum.PurchaseInvoice, n)) ??
            ZERO,
        parts: await noteGoods(fyo, String(n.name), parts),
      });
  const events = [
    ...settled.map((x) => ({ ...x, note: false as const })),
    ...back.map((x) => ({ ...x, note: true as const })),
  ].sort(inOrder);
  /** What is left of the bill since the last debit note, and paid of it. */
  let left: BillParts = parts ?? { goods: ZERO, total: ZERO, step: DONG };
  let paid = ZERO;
  const out: { key: string; amount: Units; goods: Units }[] = [];
  for (const x of events) {
    if (x.note) {
      // What goes back is off the rest; what was paid before stays as it is.
      const off = x.parts?.total
        ? (x.parts.goods * x.amount) / x.parts.total
        : ZERO;
      const total = above(left.total - paid - x.amount);
      const goods = above(left.goods - goodsIn(left, ZERO, paid) - off);
      left = { ...left, total, goods: goods < total ? goods : total };
      paid = ZERO;
      continue;
    }
    out.push({
      key: x.key,
      amount: x.amount,
      goods: conflicts.has(x.key) ? ZERO : goodsIn(left, paid, x.amount),
    });
    paid += x.amount;
  }
  return out;
}

/**
 * By document: what it settles of these contractors' bills, and what of that
 * is for goods. Only bills with a "yes" are split; null when there is none.
 */
export async function goodsPaid(
  fyo: Fyo,
  parties: Set<string>,
  /** The owner's answers on an earlier day, in place of those in force. */
  answered?: GoodsApart[]
): Promise<{
  /** Who has a "yes", for all their bills or for one. */
  parties: Set<string>;
  byDocument: Map<string, Map<string, GoodsPaid>>;
} | null> {
  const answers = (answered ?? (await savedGoodsApart(fyo))).filter((a) =>
    parties.has(a.party)
  );
  if (!answers.some((a) => a.apart)) return null;
  const all = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: INVOICE_FIELDS,
    filters: {
      party: ['in', [...new Set(answers.map((a) => a.party))]],
      submitted: true,
      cancelled: false,
    },
  })) as Row[];
  const bills = all.filter((b) => !b.returnAgainst).map((b) => billOf(fyo, b));
  const settled = await settledBy(fyo, bills);
  const conflicts = await addLinkedTax(fyo, settled, foreignOf(bills));
  const out = new Map<string, Map<string, GoodsPaid>>();
  for (const bill of bills) {
    const answer = goodsApartFor(answers, bill.party, bill.name);
    const parts = answer?.apart
      ? await billGoods(fyo, bill.name, answer.goods)
      : null;
    for (const x of await goodsByOrder(
      fyo,
      bill,
      parts,
      settled.get(bill.name)!,
      all.filter((n) => n.returnAgainst === bill.name),
      conflicts
    )) {
      const byParty = out.get(x.key) ?? new Map<string, GoodsPaid>();
      const its = byParty.get(bill.party) ?? {
        own: { goods: ZERO, named: ZERO },
        foreign: { goods: ZERO, named: ZERO },
        bills: [],
        ...(conflicts.has(x.key) ? { conflict: true as const } : {}),
      };
      const by = bill.foreign ? its.foreign : its.own;
      by.goods += x.goods;
      by.named += x.amount;
      its.bills.push(bill.name);
      byParty.set(bill.party, its);
      out.set(x.key, byParty);
    }
  }
  const entries = `${ModelNameEnum.JournalEntry}\u0000`;
  for (const [key, byParty] of out)
    if (key.startsWith(entries))
      for (const [party, its] of byParty)
        if (its.foreign.named > ZERO)
          its.entry = await entryLines(fyo, key.slice(entries.length), party);
  const yes = new Set(answers.filter((a) => a.apart).map((a) => a.party));
  return { parties: yes, byDocument: out };
}

/**
 * What of a payment being drafted is for goods, in the bill's currency, with
 * the owner's answer for that bill: null when nobody has said. Then `goods` is
 * what it would be by the lines that show goods themselves.
 */
export async function goodsOfDraft(
  fyo: Fyo,
  draft: {
    party: string;
    bill: string;
    date: string;
    amount: Units;
    /** The journal entry it became, for an answer given again. */
    voucher?: string;
  }
): Promise<{ answer: boolean | null; goods: Units }> {
  const answers = await savedGoodsApart(fyo);
  const answer = goodsApartFor(answers, draft.party, draft.bill);
  if (answer?.apart === false) return { answer: false, goods: ZERO };
  const said = answer?.apart ?? null;
  const parts = await billGoods(fyo, draft.bill, answer?.goods);
  if (!parts || parts.goods <= ZERO) return { answer: said, goods: ZERO };
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: INVOICE_FIELDS,
    filters: { party: draft.party, submitted: true, cancelled: false },
  })) as Row[];
  const bill = billOf(fyo, rows.find((r) => r.name === draft.bill)!);
  const settled = await settledBy(fyo, [bill]);
  const conflicts = await addLinkedTax(fyo, settled, foreignOf([bill]));
  const key = docKey({
    schemaName: ModelNameEnum.JournalEntry,
    name: draft.voucher ?? '',
  });
  const others = settled.get(bill.name)!.filter((x) => x.key !== key);
  const mine: Settled = {
    key,
    // After what is posted on its day.
    name: draft.voucher ?? '\uffff',
    date: draft.date,
    amount: draft.amount,
  };
  const all = await goodsByOrder(
    fyo,
    bill,
    parts,
    [...others, mine],
    rows.filter((n) => n.returnAgainst === bill.name),
    // A link to another bill's tax can't be on a draft; others' don't matter.
    new Set([...conflicts].filter((x) => x !== key))
  );
  return { answer: said, goods: all.find((x) => x.key === key)!.goods };
}

const foreignOf = (bills: Bill[]) =>
  new Set(bills.filter((b) => b.foreign).map((b) => b.name));
const above = (v: Units) => (v > ZERO ? v : ZERO);

/**
 * Of `amount`, what a party's payable lines settle in all, how much is for
 * goods; and whether a part of those lines names no bill (`rest`), which is
 * then taxed in full. One division, so nothing is rounded on the way.
 * `exchange`: the difference between those lines and `amount`, which comes
 * from the lines in another currency.
 */
export function goodsOfLines(
  paid: GoodsPaid,
  lines: { debit: Units; foreign: Units }[],
  amount: Units,
  exchange = ZERO
): { goods: Units; rest: boolean } {
  const add = (all: typeof lines, k: 'debit' | 'foreign') =>
    all.reduce((n, l) => n + l[k], ZERO);
  const { own, foreign } = paid;
  const isForeign = (l: typeof lines[number]) =>
    foreign.named > ZERO && l.foreign !== ZERO;
  const theirs = lines.filter(isForeign);
  const rate = add(theirs, 'foreign');
  const total = add(lines, 'debit') + exchange;
  const value = add(theirs, 'debit') + exchange;
  // Tax linked to a payment in another currency, with no foreign amount.
  if (foreign.named > ZERO && rate === ZERO && own.named === ZERO)
    return { goods: (amount * foreign.goods) / foreign.named, rest: false };
  const rest = rate > foreign.named || total - value > own.named;
  if (total <= ZERO) return { goods: ZERO, rest };
  const [part, whole] =
    rate > ZERO
      ? [value * foreign.goods + rate * own.goods, total * rate]
      : [own.goods, total];
  return { goods: (amount * part) / whole, rest };
}
