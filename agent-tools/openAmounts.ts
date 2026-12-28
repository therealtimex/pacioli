/**
 * Issue 416: an invoice from Frappe Books can show another amount still open
 * than is owed. It had an amount from before the discount or the tax in memory,
 * and the next payment wrote the open amount from that one. The entries are
 * right, so the balance is what the books say; the arithmetic below only tells
 * where the shown amount came from.
 *
 * Reads only.
 */
import { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';
import { invoiceSettlements } from './invoiceSettlements';
import { partyStatement } from './tools/partyStatement';

type Row = Record<string, unknown>;

/** The source of the records of those put right (server/openAmountsOnOpen.ts). */
export const OPEN_AMOUNTS = 'repair-open-amounts';

export type OpenAmountState =
  /** The books and the payments agree on `owed`, and it is known why. */
  | 'provable'
  /** As above, but more was paid than the invoice asks for: only a person knows
   * whether that money moved. */
  | 'paidTooMuch'
  /** Something doesn't fit: said, never changed. */
  | 'unclear';

export interface OpenAmount {
  schemaName: string;
  name: string;
  party: string;
  currency: string;
  state: OpenAmountState;
  /** As stored, in the company's currency. */
  shown: Money;
  /** The invoice's total less what settled it; below zero: paid too much. */
  owed: Money;
  /** What settled it last. */
  last: string | null;
}

interface Line {
  amount: Money;
  /** Its taxes' rate in all, 0.18 for 18%. */
  rate: number;
  quantity: number;
  percent: number;
  /** Its own amount off, where it has one instead of a percentage. */
  own: Money | null;
}

interface Terms {
  lines: Line[];
  afterTax: boolean;
  percent: number;
  own: Money | null;
  total: Money;
}

/** Settlements, the newest last. */
export const byDate = <T extends { date?: string | null }>(all: T[]): T[] =>
  [...all].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));

/** What the invoice should show: what is owed, and 0 where more was paid. */
export function rightAmount(fyo: Fyo, owed: Money): Money {
  return owed.isNegative() ? fyo.pesa(0) : owed;
}

/** Every document counts, whatever its date. */
const LAST_DAY = '9999-12-31';

const INVOICES = [ModelNameEnum.SalesInvoice, ModelNameEnum.PurchaseInvoice];

/** What Frappe Books could have had in memory, by the total it stored. */
export function amountsInMemory(fyo: Fyo, terms: Terms): Money[] {
  const zero = fyo.pesa(0);
  const { lines, afterTax, total } = terms;
  const sum = (of: (line: Line) => Money) =>
    lines.reduce((all, line) => all.add(of(line)), zero);
  const whole = (on: Money) => terms.own ?? on.mul(terms.percent / 100);
  const taxed = (line: Line) => line.amount.mul(1 + line.rate);
  const goods = sum((line) => line.amount);
  const all = sum(taxed);
  const off = (line: Line, on: Money, each: boolean) =>
    line.own
      ? each
        ? line.own.mul(line.quantity)
        : line.own
      : on.mul(line.percent / 100);
  const net = (each: boolean) =>
    sum((line) => line.amount.sub(off(line, line.amount, each)));
  const netTaxed = (each: boolean) =>
    sum((line) =>
      line.amount.sub(off(line, line.amount, each)).mul(1 + line.rate)
    );
  const lineOff = (each: boolean) =>
    sum((line) => off(line, taxed(line), each));

  const found: Money[] = [];
  // Up to v0.31.
  const old = afterTax
    ? all.sub(lineOff(false)).sub(whole(all))
    : netTaxed(false).sub(whole(net(false)));
  if (same(old, total)) {
    found.push(all);
    if (afterTax)
      found.push(
        all.sub(sum((line) => off(line, total, false))).sub(whole(all))
      );
    else {
      found.push(all.sub(sum((line) => off(line, line.amount, false))));
      // A copy made up to v0.12, without its tax: too little.
      found.push(
        goods
          .sub(sum((line) => off(line, line.amount, false)))
          .sub(terms.own ?? zero)
      );
    }
  }
  // From v0.32 on: no tax with a discount after it, a line's own amount for
  // each piece, and with both percentages the second one of the first.
  const discounted = lines.filter((line) => line.percent || line.own);
  const base =
    discounted.length === 0
      ? goods
      : discounted.length === lines.length
      ? sum((line) => off(line, line.amount, true))
      : null;
  const none = !terms.percent && !terms.own;
  const recent = afterTax
    ? goods.sub(lineOff(true)).sub(whole(all))
    : none
    ? netTaxed(true)
    : base && netTaxed(true).sub(whole(base));
  if (recent && same(recent, total))
    found.push(...(afterTax ? [goods] : [all, netTaxed(true)]));
  return found;
}

/** To the last stored digit but for the last place of the arithmetic. */
function same(a: Money, b: Money): boolean {
  return a.sub(b).abs().float <= 0.00000001;
}

/** When Pacioli first opened the file: what is older is from another program. */
export async function firstOpened(fyo: Fyo): Promise<number | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PatchRun, {
    fields: ['name', 'created'],
    filters: { name: 'repairReturnPostings' },
  })) as Row[];
  return rows.length ? new Date(String(rows[0].created)).getTime() : null;
}

/** Whether anything here is older: not so in a company that began in Pacioli. */
async function anyBefore(fyo: Fyo, opened: number): Promise<boolean> {
  for (const schemaName of INVOICES) {
    const [first] = (await fyo.db.getAllRaw(schemaName, {
      fields: ['created'],
      orderBy: 'created',
      order: 'asc',
      limit: 1,
    })) as Row[];
    if (first && new Date(String(first.created)).getTime() < opened)
      return true;
  }
  return false;
}

/** Every invoice and bill whose open amount isn't what the books say; of one
 * customer or supplier only, if named. */
export async function readOpenAmounts(
  fyo: Fyo,
  party?: string
): Promise<OpenAmount[]> {
  const zero = fyo.pesa(0);
  const money = (value: unknown) => fyo.pesa(String(value || 0));
  const opened = await firstOpened(fyo);
  if (opened !== null && !(await anyBefore(fyo, opened))) return [];
  const paid = await paidFor(fyo);
  const setBefore = await paidTooMuchBefore(fyo);
  const out: OpenAmount[] = [];
  let rates: Map<string, number> | undefined;
  const company = fyo.singles.SystemSettings?.currency;
  const decimals = getCurrencyMinorUnit(company)?.decimals;
  const unit = decimals === undefined ? null : fyo.pesa(1).div(10 ** decimals);
  for (const schemaName of INVOICES) {
    const invoices = (await fyo.db.getAllRaw(schemaName, {
      fields: ['*'],
      filters: {
        submitted: true,
        cancelled: false,
        ...(party ? { party } : {}),
      },
    })) as Row[];
    for (const inv of invoices) {
      if (inv.returnAgainst) continue;
      const name = String(inv.name);
      const total = money(inv.baseGrandTotal);
      const shown = money(inv.outstandingAmount);
      const less = paid.get(`${schemaName} ${name}`) ?? zero;
      if (same(total.sub(less), shown)) continue;
      const { settlements } = await invoiceSettlements(fyo, schemaName, name);
      const owed = settlements.reduce(
        (left, { amount }) => left.sub(money(amount)),
        total
      );
      if (same(owed, shown)) continue;
      const exchange = Number(inv.exchangeRate) || 1;
      const ours =
        opened !== null && new Date(String(inv.created)).getTime() >= opened;
      // Each settlement in another currency is rounded for itself: nobody
      // proposed that.
      if (
        ours &&
        inv.currency !== company &&
        unit &&
        !owed.sub(shown).abs().gt(unit.mul(settlements.length))
      )
        continue;
      rates ??= await taxRates(fyo);
      const inMemory = shown.add(total.sub(owed));
      const provable =
        !ours &&
        settlements.every(({ kind }) => kind === 'payment') &&
        same(await onTheParty(fyo, schemaName, name, inv), total) &&
        (await openOnStatement(fyo, schemaName, name, inv)).eq(
          rightAmount(fyo, owed)
        ) &&
        (same(
          total.add(setBefore.get(`${schemaName} ${name}`) ?? zero),
          inMemory
        ) ||
          amountsInMemory(fyo, await termsOf(fyo, schemaName, inv, rates)).some(
            (amount) => same(amount.mul(exchange), inMemory)
          ));
      out.push({
        schemaName,
        name,
        party: String(inv.party),
        currency: String(inv.currency ?? ''),
        state: !provable
          ? 'unclear'
          : owed.isNegative()
          ? 'paidTooMuch'
          : 'provable',
        shown,
        owed,
        last: byDate(settlements).at(-1)?.name ?? null,
      });
    }
  }
  return out;
}

/**
 * By how much each invoice was paid too much when it was set to 0. A payment
 * that is cancelled after that leaves it too high by this sum again.
 */
async function paidTooMuchBefore(fyo: Fyo): Promise<Map<string, Money>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['targetType', 'targetName', 'note'],
    filters: { source: OPEN_AMOUNTS },
    orderBy: 'created',
    order: 'asc',
  })) as Row[];
  const out = new Map<string, Money>();
  for (const { targetType, targetName, note } of rows) {
    const { owed } = JSON.parse(String(note ?? '{}')) as { owed?: string };
    const left = fyo.pesa(owed ?? 0);
    out.set(
      `${String(targetType)} ${String(targetName)}`,
      left.isNegative() ? left.neg() : fyo.pesa(0)
    );
  }
  return out;
}

/** What posted payments gave each invoice, by schema and name. */
async function paidFor(fyo: Fyo): Promise<Map<string, Money>> {
  const live = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
        fields: ['name'],
        filters: { submitted: true, cancelled: false },
      })) as Row[]
    ).map(({ name }) => String(name))
  );
  const rows = (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['parent', 'referenceType', 'referenceName', 'amount'],
  })) as Row[];
  const out = new Map<string, Money>();
  for (const row of rows) {
    if (!live.has(String(row.parent))) continue;
    const key = `${String(row.referenceType)} ${String(row.referenceName)}`;
    out.set(
      key,
      (out.get(key) ?? fyo.pesa(0)).add(fyo.pesa(String(row.amount || 0)))
    );
  }
  return out;
}

/** What the invoice's own entries put on its party's account. */
async function onTheParty(
  fyo: Fyo,
  schemaName: string,
  name: string,
  inv: Row
): Promise<Money> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: {
      referenceType: schemaName,
      referenceName: name,
      account: String(inv.account),
      party: String(inv.party),
      reverted: false,
    },
  })) as Row[];
  return rows
    .reduce(
      (sum, row) =>
        sum
          .add(fyo.pesa(String(row.debit || 0)))
          .sub(fyo.pesa(String(row.credit || 0))),
      fyo.pesa(0)
    )
    .abs();
}

/** What the statement and the list of what is overdue say is open on it. */
async function openOnStatement(
  fyo: Fyo,
  schemaName: string,
  name: string,
  inv: Row
): Promise<Money> {
  const { ageing } = await partyStatement(fyo, {
    party: String(inv.party),
    fromDate: LAST_DAY,
    toDate: LAST_DAY,
    side: schemaName === ModelNameEnum.SalesInvoice ? 'receivable' : 'payable',
  });
  const item = ageing.items.find(
    (one) =>
      one.schemaName === schemaName &&
      one.name === name &&
      one.bucket !== 'onAccount'
  );
  return item?.outstanding ?? fyo.pesa(0);
}

async function taxRates(fyo: Fyo): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const { parent, rate } of (await fyo.db.getAllRaw('TaxDetail', {
    fields: ['parent', 'rate'],
  })) as Row[])
    out.set(
      String(parent),
      (out.get(String(parent)) ?? 0) + Number(rate) / 100
    );
  return out;
}

async function termsOf(
  fyo: Fyo,
  schemaName: string,
  inv: Row,
  rates: Map<string, number>
): Promise<Terms> {
  const money = (value: unknown) => fyo.pesa(String(value || 0));
  const items = (await fyo.db.getAllRaw(`${schemaName}Item`, {
    fields: [
      'amount',
      'tax',
      'quantity',
      'setItemDiscountAmount',
      'itemDiscountAmount',
      'itemDiscountPercent',
    ],
    filters: { parent: String(inv.name) },
  })) as Row[];
  return {
    lines: items.map((item) => ({
      amount: money(item.amount),
      rate: item.tax ? rates.get(String(item.tax)) ?? 0 : 0,
      quantity: Number(item.quantity),
      percent: item.setItemDiscountAmount
        ? 0
        : Number(item.itemDiscountPercent ?? 0),
      own: item.setItemDiscountAmount ? money(item.itemDiscountAmount) : null,
    })),
    afterTax: Boolean(inv.discountAfterTax),
    percent: inv.setDiscountAmount ? 0 : Number(inv.discountPercent ?? 0),
    own: inv.setDiscountAmount ? money(inv.discountAmount) : null,
    total: money(inv.grandTotal),
  };
}
