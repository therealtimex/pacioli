/**
 * Pacioli #104 P3a (plan-104 §P3a.3): a unit's ledger, and its tie to the
 * receivable account.
 *
 * - **The ledger:** each posted sales invoice naming the unit (and each
 *   credit note against one), with the unit owner it billed, what it
 *   billed, what has been paid and what is outstanding. After a sale both
 *   owners' rows show, each with their own outstanding (plan Q2). A credit
 *   note carries its invoice's unit (Invoice.getReturnDoc copies it).
 * - **The tie:** for a receivable account, the units' outstanding plus the
 *   invoices naming no unit, less receipts not yet applied to an invoice,
 *   equals the account's balance. Figures are as they stand now.
 */
import { inBooks } from 'models/baseModels/Invoice/bookRate';
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { ModelNameEnum } from 'models/types';
import { isoDay } from './units';

export interface UnitLedgerLine {
  invoice: string;
  date: string;
  unitOwner: string;
  /** The credit note's original invoice, for a credit note. */
  returnAgainst: string | null;
  billed: Money;
  paid: Money;
  outstanding: Money;
}

interface InvoiceRow {
  name: string;
  date: unknown;
  party: string;
  account: string;
  propertyUnit: string | null;
  returnAgainst: string | null;
  baseGrandTotal: unknown;
  outstandingAmount: unknown;
  exchangeRate: unknown;
}

async function postedInvoices(fyo: Fyo): Promise<InvoiceRow[]> {
  return (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: [
      'name',
      'date',
      'party',
      'account',
      'propertyUnit',
      'returnAgainst',
      'baseGrandTotal',
      'outstandingAmount',
      'exchangeRate',
    ],
    filters: { submitted: true, cancelled: false },
  })) as unknown as InvoiceRow[];
}

/**
 * Billed, paid and outstanding. A credit note's own row shows what it
 * credits (billed, negative) and nothing paid; its invoice's paid leaves
 * out what credit notes took. So over a unit's rows, billed − paid =
 * outstanding.
 */
function figures(fyo: Fyo, r: InvoiceRow, credited?: Money) {
  const rate = Number(r.exchangeRate) || 1;
  const billed = fyo.pesa(String(r.baseGrandTotal ?? 0));
  const outstanding = inBooks(fyo.pesa(String(r.outstandingAmount ?? 0)), rate);
  if (r.returnAgainst) return { billed, outstanding, paid: fyo.pesa(0) };
  return {
    billed,
    outstanding,
    paid: billed.sub(outstanding).sub(credited ?? fyo.pesa(0)),
  };
}

export async function unitLedger(
  fyo: Fyo,
  unit: string
): Promise<{ lines: UnitLedgerLine[]; outstanding: Money }> {
  const all = await postedInvoices(fyo);
  const credited = new Map<string, Money>();
  for (const r of all)
    if (r.returnAgainst)
      credited.set(
        r.returnAgainst,
        (credited.get(r.returnAgainst) ?? fyo.pesa(0)).sub(
          fyo.pesa(String(r.baseGrandTotal ?? 0))
        )
      );
  const lines = all
    .filter((r) => r.propertyUnit === unit)
    .map((r) => ({
      invoice: r.name,
      date: isoDay(r.date),
      unitOwner: r.party,
      returnAgainst: r.returnAgainst || null,
      ...figures(fyo, r, credited.get(r.name)),
    }))
    .sort((a, b) =>
      a.date === b.date
        ? a.invoice < b.invoice
          ? -1
          : 1
        : a.date < b.date
        ? -1
        : 1
    );
  const outstanding = lines.reduce((s, l) => s.add(l.outstanding), fyo.pesa(0));
  return { lines, outstanding };
}

export interface ReceivableTie {
  account: string;
  unitsOutstanding: Money;
  noUnitOutstanding: Money;
  unappliedReceipts: Money;
  /** The account's balance from its posted rows (debit − credit). */
  balance: Money;
  ties: boolean;
}

/**
 * The tie for one receivable account: units' outstanding + invoices with
 * no unit − receipts not applied = the account's balance.
 */
export async function receivableTie(
  fyo: Fyo,
  account: string
): Promise<ReceivableTie> {
  const zero = fyo.pesa(0);
  const all = (await postedInvoices(fyo)).filter((r) => r.account === account);
  let unitsOutstanding = zero;
  let noUnitOutstanding = zero;
  for (const r of all) {
    const { outstanding } = figures(fyo, r);
    if (r.propertyUnit) unitsOutstanding = unitsOutstanding.add(outstanding);
    else noUnitOutstanding = noUnitOutstanding.add(outstanding);
  }
  const payments = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: ['name', 'amount', 'paymentType', 'account'],
    filters: { submitted: true, cancelled: false, account },
  })) as { name: string; amount: unknown; paymentType: string }[];
  const refs = (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
    fields: ['parent', 'amount'],
  })) as { parent: string; amount: unknown }[];
  const applied = new Map<string, Money>();
  for (const r of refs)
    applied.set(
      r.parent,
      (applied.get(r.parent) ?? zero).add(fyo.pesa(String(r.amount ?? 0)))
    );
  let unappliedReceipts = zero;
  for (const p of payments) {
    const left = fyo
      .pesa(String(p.amount ?? 0))
      .sub(applied.get(p.name) ?? zero);
    unappliedReceipts =
      p.paymentType === 'Receive'
        ? unappliedReceipts.add(left)
        : unappliedReceipts.sub(left);
  }
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { account, reverted: false },
  })) as { debit: unknown; credit: unknown }[];
  const balance = rows.reduce(
    (s, r) =>
      s
        .add(fyo.pesa(String(r.debit ?? 0)))
        .sub(fyo.pesa(String(r.credit ?? 0))),
    zero
  );
  return {
    account,
    unitsOutstanding,
    noUnitOutstanding,
    unappliedReceipts,
    balance,
    ties: unitsOutstanding
      .add(noUnitOutstanding)
      .sub(unappliedReceipts)
      .eq(balance),
  };
}
