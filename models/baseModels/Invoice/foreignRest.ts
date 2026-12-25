/**
 * Issue 295: an invoice in another currency, returned in parts. Each document
 * rounds its rows to the books' currency by itself, so three returns of
 * 10.00 EUR at 1.1115 come to 33.36 against the invoice's 33.35, and a cent
 * stayed on the customer's account.
 *
 * **The rule:** the return that brings back the last goods of an account takes
 * what rounding left there.
 * - **What rounding left** is what the account's rows came to in the books,
 *   less what is left of them in the invoice's currency, at its rate. So only
 *   rounding is taken: goods returned at another price leave their difference
 *   where it is.
 * - **Lines:** an account is the line's tax template, account, cost centre,
 *   project and donor restriction together.
 * - **Tax rows:** once the last goods that carry the tax are back; per account
 *   and rate in Vietnam, per account elsewhere (taxRowKey).
 * - **The discount,** and every row the return has, once all goods are back.
 * - **All or nothing:** where the return, or one of its rows, comes to less
 *   than what it would take (a few cents), it takes none of it.
 * - **What is still over then** (an account the last return has no row for)
 *   goes on its last line, as in the invoice's own currency
 *   (getReturnCompletion). So the party's account holds just what is owed.
 *
 * Counted from the invoice and its live returns, never from an account's
 * balance: an entry made by hand changes nothing here.
 *
 * It is worked out for a draft (Invoice.loadTaxBase), signed with its approval
 * when there is any (postingContent.ts), and kept by the submit in
 * `foreignRest`. A posted document only reads that.
 */
import type { Fyo } from 'fyo';
import type { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';
import { postedWith } from './approvedLines';
import type { PostedWith } from './approvedLines';
import { toBooks } from './bookRate';
import {
  amountsAtStoredRate,
  foreignBaseAmounts,
  foreignRestText,
  readForeignRest,
  hasForeignRest,
  isForeignCurrencyDoc,
  postedAtPrintedRate,
} from './foreignInvoice';
import type { ForeignRest } from './foreignInvoice';
import { clearPostedReadingCaches } from './Invoice';
import type { Invoice } from './Invoice';
import { isVietnamCompany, taxRowKey } from './vietnamInvoice';

/** One posted row: its account's key, and its amounts signed as a sale's. */
interface Row {
  key: string;
  at: 'lines' | 'taxes' | 'discount';
  index: number;
  foreign: Money;
  base: Money;
}

const EPSILON = 1e-9;
const DISCOUNT = 'discount';
/** Stored for a posted return that took nothing; null: not told yet. */
export const NONE = '';

const lineKey = (row: Record<string, unknown>) =>
  JSON.stringify([
    'line',
    ...['tax', 'account', 'costCenter', 'project', 'donorRestriction'].map(
      (f) => row[f] || null
    ),
  ]);

/** What `doc` posts, by row. Its tax base is loaded (loadTaxBase). */
function rowsOf(doc: Invoice): Row[] {
  const { fyo } = doc;
  const zero = fyo.pesa(0);
  const perRate = isVietnamCompany(fyo);
  const base = foreignBaseAmounts(doc);
  const own = doc.getPostedLineAmounts();
  // A return entered with positive quantities holds magnitudes.
  const flip = doc.isReturn && !doc.netTotal?.isNegative();
  const signed = (m: Money | undefined) =>
    flip ? (m ?? zero).neg() : m ?? zero;
  return [
    ...(doc.items ?? []).map((item, index) => ({
      key: lineKey(item as unknown as Record<string, unknown>),
      at: 'lines' as const,
      index,
      foreign: signed(own.lines[index]),
      base: signed(base.lines[index]),
    })),
    ...(doc.taxes ?? []).map((tax, index) => ({
      key: `tax ${taxRowKey(perRate, tax.account!, tax.rate ?? 0)}`,
      at: 'taxes' as const,
      index,
      foreign: signed(tax.amount),
      base: signed(base.taxes[index]),
    })),
    {
      key: DISCOUNT,
      at: DISCOUNT,
      index: 0,
      foreign: signed(own.discount).neg(),
      base: signed(base.discount).neg(),
    },
  ];
}

/** What is still out of the invoice, by `keyOf` a line. */
function stillOut(
  invoice: Invoice,
  returns: Invoice[],
  keyOf: (row: Record<string, unknown>) => string
) {
  const left = new Map<string, number>();
  const count = (doc: Invoice, sign: number) => {
    for (const item of doc.items ?? []) {
      const key = keyOf(item as unknown as Record<string, unknown>);
      left.set(key, (left.get(key) ?? 0) + sign * Math.abs(item.quantity ?? 0));
    }
  };
  count(invoice, 1);
  const ofInvoice = new Set(left.keys());
  for (const ret of returns) count(ret, -1);
  return {
    /** Whether the invoice has it, and none of it is still out. */
    isBack: (key: string) =>
      ofInvoice.has(key) && (left.get(key) ?? 0) <= EPSILON,
    allBack: [...ofInvoice].every((key) => (left.get(key) ?? 0) <= EPSILON),
  };
}

/** The tax rows (their keys) whose goods are all back. */
async function taxesBack(ret: Invoice, invoice: Invoice, returns: Invoice[]) {
  const perRate = isVietnamCompany(ret.fyo);
  const out = stillOut(invoice, returns, (row) => String(row.tax || ''));
  const carriers = new Map<string, string[]>();
  for (const name of new Set((invoice.items ?? []).map((i) => i.tax))) {
    if (!name) continue;
    const { details } = (await ret.getTax(name)) as {
      details?: { account: string; rate: number }[];
    };
    for (const { account, rate } of details ?? []) {
      const key = `tax ${taxRowKey(perRate, account, rate ?? 0)}`;
      carriers.set(key, [...(carriers.get(key) ?? []), name]);
    }
  }
  return (key: string) => {
    const taxes = carriers.get(key);
    return !!taxes && taxes.every(out.isBack);
  };
}

/**
 * What `ret`, a draft, takes beside its own rows at the rate; null when that
 * is nothing, and when it can't be told: a document converted another way
 * (issue 276), more than rounding explains, or more than the return itself
 * comes to. It then posts as its rows are.
 *
 * The documents before it are read as they posted (loadOwnTaxBase). Only a
 * till return that waits for its session has none yet: worked out here, each
 * once (`known`). One that is being worked out isn't before the one that asks.
 */
export async function foreignRestOf(
  ret: Invoice,
  known = new Map<string, ForeignRest | null | 'asked'>()
): Promise<ForeignRest | null> {
  const { fyo } = ret;
  if (!ret.isReturn || !ret.returnAgainst || !ret.netTotal?.isNegative())
    return null;
  const invoice = await ret.returnedInvoice();
  if (
    !invoice?.submitted ||
    invoice.cancelled ||
    invoice.currency !== ret.currency ||
    Number(invoice.exchangeRate) !== Number(ret.exchangeRate)
  )
    return null;

  known.set(ret.name!, 'asked');
  const earlier = (await invoice.getSubmittedReturns(ret)).filter(
    (doc) => doc.keepsStoredAmounts || known.get(doc.name!) !== 'asked'
  );
  const returns = [...earlier, ret];
  const { allBack } = stillOut(invoice, returns, (row) => String(row.item));
  const line = stillOut(invoice, returns, lineKey);
  const taxIsBack = await taxesBack(ret, invoice, returns);

  const zero = fyo.pesa(0);
  const sums = new Map<string, { foreign: Money; base: Money; rows: number }>();
  const whole = { foreign: zero, base: zero, rows: 0 };
  ret._foreignRest = null;
  const mine = rowsOf(ret);
  for (const doc of [invoice, ...earlier]) {
    await doc.loadOwnTaxBase();
    if (!doc.keepsStoredAmounts) {
      const name = doc.name!;
      if (!known.has(name)) known.set(name, await foreignRestOf(doc, known));
      doc._foreignRest = known.get(name) as ForeignRest | null;
    }
    if (!postedAtPrintedRate(doc)) return null;
  }
  for (const { key, foreign, base } of [
    ...[invoice, ...earlier].flatMap(rowsOf),
    ...mine,
  ]) {
    const sum = sums.get(key) ?? { foreign: zero, base: zero, rows: 0 };
    sums.set(key, sum);
    for (const s of [sum, whole]) {
      s.foreign = s.foreign.add(foreign);
      s.base = s.base.add(base);
      s.rows++;
    }
  }

  const company = fyo.singles.SystemSettings?.currency as string;
  const decimals = getCurrencyMinorUnit(company)?.decimals ?? 2;
  const halfUnit = fyo.pesa(1).div(String(2 * 10 ** decimals));
  /** What rounding left there, to put on a row; undefined over the bound. */
  const over = (sum: typeof whole): Money | undefined => {
    const rest = toBooks(sum.foreign, ret.exchangeRate, decimals).sub(sum.base);
    return rest.abs().lte(halfUnit.mul(String(sum.rows + 1)))
      ? rest
      : undefined;
  };

  const rest: ForeignRest = { lines: {}, taxes: {} };
  const put = (row: Row, amount: Money) => {
    const { at, index } = row;
    if (at === DISCOUNT) rest.discount = amount.neg();
    else rest[at][index] = (rest[at][index] ?? zero).add(amount);
    whole.base = whole.base.add(amount);
    row.base = row.base.add(amount);
  };
  const rowsWith = (key: string) =>
    mine.filter((r) => r.key === key && !r.foreign.isZero());
  for (const key of new Set(mine.map((r) => r.key))) {
    const isBack =
      allBack ||
      (key.startsWith('tax ')
        ? taxIsBack(key)
        : key !== DISCOUNT && line.isBack(key));
    const [first, ...others] = isBack ? rowsWith(key) : [];
    // A row of 0.00 isn't posted.
    if (!first) continue;
    const amount = over(sums.get(key)!);
    if (!amount) return null;
    // On its largest row.
    if (!amount.isZero())
      put(
        others.reduce(
          (a, b) => (b.foreign.abs().gt(a.foreign.abs()) ? b : a),
          first
        ),
        amount
      );
  }
  if (allBack) {
    const amount = over(whole);
    if (!amount) return null;
    const last = mine
      .filter((r) => r.at === 'lines' && !r.foreign.isZero())
      .pop();
    if (last && !amount.isZero()) put(last, amount);
  }
  // More can be left than a return, or a row of a few cents, comes to. It
  // would then charge what it gives back: all or nothing, so nothing.
  const turned = mine.some(
    (r) => !r.base.isZero() && r.base.isNegative() !== r.foreign.isNegative()
  );
  const total = mine.reduce((sum, r) => sum.add(r.base), zero);
  if (turned || !total.isNegative()) return null;
  return hasForeignRest(rest) ? rest : null;
}

/** Net debits by account, cost centre and project; none that is zero. */
type Nets = Map<string, Money>;

function netsOf(
  fyo: Fyo,
  rows: { [field: string]: unknown }[],
  skip?: unknown
): Nets {
  const nets: Nets = new Map();
  const money = (v: unknown) => fyo.pesa(String(v ?? 0));
  for (const r of rows) {
    if (r.account === skip) continue;
    const key = placeOf(r);
    nets.set(
      key,
      (nets.get(key) ?? fyo.pesa(0)).add(money(r.debit)).sub(money(r.credit))
    );
  }
  return withoutZeros(nets);
}

const placeOf = (r: { [field: string]: unknown }) =>
  JSON.stringify([r.account, r.costCenter || null, r.project || null]);
const withoutZeros = (nets: Nets): Nets =>
  new Map([...nets].filter(([, m]) => !m.isZero()));

/** a less b. */
function less(a: Nets, b: Nets): Nets {
  const out: Nets = new Map(a);
  for (const [key, m] of b) out.set(key, out.get(key)?.sub(m) ?? m.neg());
  return withoutZeros(out);
}

/**
 * An older Pacioli has no `foreignRest`, and drops the column when it opens a
 * file. The approval it was posted with signed it row by row, so it is read
 * from there. It is not worked out again: a return before it can have been
 * cancelled since. Kept only where the posting it then describes is the
 * ledger's. That is compared by account, so a text wrong within one account
 * would pass: no other approval is read, and this one only if `isGenuine`
 * (its hash and its signature hold). One that signed nothing: nothing. Null: it
 * can't be told yet, and the return is left for a later opening. What is filled
 * is never looked at again, so the ledger mustn't answer for it meanwhile.
 *
 * Without such an approval its own ledger rows tell what they hold beside its
 * amounts at the rate. They tell it by account: with two rows on one account
 * it can come back on the other row, and opposite cents of the two not at all.
 * Its accounts are right either way.
 *
 * Each one looked at is loaded and posted in memory once or more: only those
 * that hold more than their rows at the rate, or whose approval says so. A
 * file that no older Pacioli has opened has none of them.
 *
 * One that took nothing gets an empty text: told, so that no later opening
 * looks at it again. A new posting has it from the start. An older version
 * drops the field, and then each is looked at once more.
 *
 * No other field and no ledger row changes. Returns the documents filled.
 */
export async function restoreForeignRest(
  fyo: Fyo,
  isGenuine: (approval: PostedWith) => Promise<boolean | null>
): Promise<string[]> {
  const told: { schemaName: string; name: string; foreignRest: string }[] = [];
  for (const schemaName of [
    ModelNameEnum.SalesInvoice,
    ModelNameEnum.PurchaseInvoice,
  ]) {
    const returns = (
      (await fyo.db.getAllRaw(schemaName, {
        fields: [
          'name',
          'currency',
          'returnAgainst',
          'exchangeRate',
          'account',
        ],
        filters: { submitted: true, foreignRest: null },
        orderBy: 'name',
        order: 'asc',
      })) as unknown as PostedReturn[]
    ).filter((r) => r.returnAgainst && isForeignCurrencyDoc(fyo, r.currency));
    const names = returns.map((r) => r.name);
    const look = new Set([
      ...(await signedToTake(fyo, schemaName, names)),
      ...(await notAtTheRate(fyo, schemaName, returns)),
    ]);
    for (const name of names) {
      const foreignRest = look.has(name)
        ? await restOf(fyo, schemaName, name, isGenuine)
        : NONE;
      if (foreignRest !== null) told.push({ schemaName, name, foreignRest });
    }
  }
  if (told.length)
    await withDbTransaction(fyo, async () => {
      for (const { schemaName, name, foreignRest } of told)
        await fyo.db.update(schemaName, { name, foreignRest });
    });
  const found = told.filter((f) => f.foreignRest !== NONE);
  // Read before it was filled, a return may be kept there as not told.
  if (found.length) clearPostedReadingCaches();
  return found.map((f) => f.name);
}

/** Those of `names` whose used approval, alone or in a batch, holds one. */
async function signedToTake(
  fyo: Fyo,
  schemaName: string,
  names: string[]
): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < names.length; i += 500)
    for (const table of ['AgentApproval', 'AgentApprovalBatchItem'])
      for (const { referenceName, consumedAt } of (await fyo.db.getAllRaw(
        table,
        {
          fields: ['referenceName', 'consumedAt'],
          filters: {
            referenceType: schemaName,
            referenceName: ['in', names.slice(i, i + 500)],
            snapshot: ['like', '%"foreignRest":%'],
          },
        }
      )) as Record<string, string | null>[])
        if (consumedAt) out.push(referenceName as string);
  return out;
}

interface PostedReturn {
  name: string;
  currency: unknown;
  returnAgainst: unknown;
  exchangeRate: unknown;
  account: unknown;
}

/**
 * Those of `returns` whose ledger rows aren't just their own rows at the rate.
 * Most took nothing, at every opening; read together, they needn't be opened.
 * One with a discount, or with rows of another kind, is always given back: it
 * is looked at whole. The party's own row is their sum, so it is left out.
 */
async function notAtTheRate(
  fyo: Fyo,
  schemaName: string,
  returns: PostedReturn[]
): Promise<string[]> {
  const company = fyo.singles.SystemSettings?.currency as string;
  const decimals = getCurrencyMinorUnit(company)?.decimals ?? 2;
  const sale = schemaName === ModelNameEnum.SalesInvoice;
  const out: string[] = [];
  for (let i = 0; i < returns.length; i += 500) {
    const some = returns.slice(i, i + 500);
    const names = ['in', some.map((r) => r.name)] as [string, string[]];
    const byName = async (table: string, key: string, fields: string[]) => {
      const rows = new Map<unknown, Record<string, unknown>[]>();
      for (const r of (await fyo.db.getAllRaw(table, {
        fields: [key, ...fields],
        filters: { [key]: names },
      })) as Record<string, unknown>[])
        rows.set(r[key], [...(rows.get(r[key]) ?? []), r]);
      return (name: string) => rows.get(name) ?? [];
    };
    const place = ['account', 'costCenter', 'project'];
    const items = await byName(`${schemaName}Item`, 'parent', [
      ...place,
      'amount',
    ]);
    const taxes = await byName(ModelNameEnum.TaxSummary, 'parent', [
      'account',
      'amount',
    ]);
    const ledger = await byName(
      ModelNameEnum.AccountingLedgerEntry,
      'referenceName',
      [...place, 'debit', 'credit', 'referenceType', 'reverts']
    );
    for (const { name, exchangeRate, account } of some) {
      const side = sale ? 'credit' : 'debit';
      const own = [...items(name), ...taxes(name)].map((r) => ({
        ...r,
        [side]: toBooks(
          fyo.pesa(String(r.amount ?? 0)),
          Number(exchangeRate),
          decimals
        ).store,
      }));
      const posted = ledger(name).filter(
        (r) => r.referenceType === schemaName && !r.reverts
      );
      if (less(netsOf(fyo, own), netsOf(fyo, posted, account)).size)
        out.push(name);
    }
  }
  return out;
}

/** The text to keep for a posted return; NONE: at the rate. Null: not told yet. */
async function restOf(
  fyo: Fyo,
  schemaName: string,
  name: string,
  isGenuine: (approval: PostedWith) => Promise<boolean | null>
): Promise<string | null> {
  const load = async () =>
    (await fyo.doc.getDoc(schemaName, name, {
      skipDocumentCache: true,
    })) as Invoice;
  const roundOff = fyo.singles.AccountingSettings?.roundOffAccount;
  const ledger = netsOf(
    fyo,
    (
      (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: [
          'account',
          'costCenter',
          'project',
          'debit',
          'credit',
          'reverts',
        ],
        filters: { referenceType: schemaName, referenceName: name },
      })) as Record<string, unknown>[]
    ).filter((r) => !r.reverts)
  );
  // A sale's return debits its lines, whose amounts are below zero.
  const sign = schemaName === ModelNameEnum.SalesInvoice ? -1 : 1;
  const asDebit = (m: Money, at: Row['at']) =>
    sign < 0 === (at !== DISCOUNT) ? m.neg() : m;
  const posting = async (of: Invoice, withRoundOff: boolean) =>
    netsOf(
      fyo,
      ((await of.buildPosting()) as LedgerPosting).entries.map((e) => ({
        account: e.account,
        costCenter: e.costCenter,
        project: e.project,
        debit: e.debit?.store,
        credit: e.credit?.store,
      })),
      withRoundOff ? undefined : roundOff
    );

  const posts = async (text: string) => {
    const proof = await load();
    proof.foreignRest = text;
    return !less(ledger, await posting(proof, true)).size;
  };
  const approval = await postedWith(fyo, schemaName, name);
  const genuine = approval ? await isGenuine(approval) : false;
  if (genuine === null) return null;
  if (approval && genuine) {
    const { foreignRest } = approval.snapshot;
    if (!foreignRest) return NONE;
    const signed = readForeignRest(fyo, JSON.stringify(foreignRest));
    const text = foreignRestText(fyo, signed);
    if (text && (await posts(text))) return text;
  }

  // Which way it took its discount off can be told by its ledger rows, and
  // those don't tell while this is missing (wayItsLedgerTells): each is tried.
  let nothing = false;
  for (const way of [undefined, 'spread', 'old'] as const) {
    const tried = await load();
    tried._postingWay = way;
    const over = less(ledger, await posting(tried, false));
    if (!over.size) {
      if (way === undefined) return NONE;
      nothing = true;
      continue;
    }
    // Issue 276: one whose total was the same at both rates can have posted
    // its rows at the stored one. It took nothing.
    const stored = amountsAtStoredRate(tried);
    const printed = foreignBaseAmounts(tried);
    const places: { row: Row['at']; index: number; key: string }[] = [
      ...(tried.items ?? []).map((r, index) => ({
        row: 'lines' as const,
        index,
        key: placeOf(r as unknown as Record<string, unknown>),
      })),
      ...(tried.taxes ?? []).map((r, index) => ({
        row: 'taxes' as const,
        index,
        key: placeOf({ account: r.account }),
      })),
      {
        row: DISCOUNT,
        index: 0,
        key: placeOf({ account: tried.discountAccount }),
      },
    ];
    const other: Nets = new Map();
    for (const { row, index, key } of places) {
      const gap =
        row === DISCOUNT
          ? stored.discount.sub(printed.discount)
          : stored[row][index].sub(printed[row][index]);
      const net = asDebit(gap, row);
      other.set(key, other.get(key)?.add(net) ?? net);
    }
    if (!less(over, other).size) return NONE;

    const rest: ForeignRest = { lines: {}, taxes: {} };
    const placed = [...over].every(([key, net]) => {
      // An account of the balance sheet keeps no cost centre on its row.
      const account = (JSON.parse(key) as unknown[])[0];
      const on = places.filter(
        (p) => p.key === key || (JSON.parse(p.key) as unknown[])[0] === account
      );
      const place = on.filter((p) => p.key === key).pop() ?? on.pop();
      if (!place) return false;
      const amount = asDebit(net, place.row);
      if (place.row === DISCOUNT) rest.discount = amount;
      else rest[place.row][place.index] = amount;
      return true;
    });
    if (!placed || !(await isRounding(tried, over))) continue;
    const text = foreignRestText(fyo, rest);
    if (text && (await posts(text))) return text;
  }
  // More than rounding explains: not told, so it is looked at again.
  return nothing ? NONE : null;
}

/**
 * Whether each amount is within what the rounding of so many rows can be.
 * Cancelled returns count: they can have been live when this one posted.
 */
async function isRounding(ret: Invoice, over: Nets): Promise<boolean> {
  const { fyo } = ret;
  const documents = (await fyo.db.getAllRaw(ret.schemaName, {
    fields: ['name'],
    filters: { returnAgainst: ret.returnAgainst!, submitted: true },
  })) as { name: string }[];
  const rows =
    (documents.length + 1) *
    ((ret.items ?? []).length + (ret.taxes ?? []).length + 1);
  const company = fyo.singles.SystemSettings?.currency as string;
  const decimals = getCurrencyMinorUnit(company)?.decimals ?? 2;
  const most = fyo.pesa(rows + 1).div(String(2 * 10 ** decimals));
  return [...over.values()].every((m) => m.abs().lte(most));
}
