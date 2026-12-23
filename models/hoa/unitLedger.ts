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
 *   invoices naming no unit, plus what is owed or paid back without an
 *   invoice, less receipts and other credits not yet applied, equals the
 *   account's balance. Figures are as they stand now.
 * - **What names no invoice** (issue 334) is read from the payments and
 *   journal entries, never from the ledger rows: "balance less invoices"
 *   would always agree and check nothing.
 */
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
    ],
    filters: { submitted: true, cancelled: false },
  })) as unknown as InvoiceRow[];
}

/**
 * Billed, paid and outstanding. A credit note's own row shows what it
 * credits (billed, negative) and nothing paid; its invoice's paid leaves
 * out what credit notes took. So over a unit's rows, billed − paid =
 * outstanding. The core keeps the outstanding amount in the books' currency,
 * so a foreign invoice's needs no rate here either (issue 334).
 */
function figures(fyo: Fyo, r: InvoiceRow, credited?: Money) {
  const billed = fyo.pesa(String(r.baseGrandTotal ?? 0));
  const outstanding = fyo.pesa(String(r.outstandingAmount ?? 0));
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
  /** Unit owners' credits that name no invoice; never below 0. */
  unappliedReceipts: Money;
  /** What unit owners owe that no invoice shows; never below 0. */
  withoutInvoice: Money;
  /** The account's balance from its posted rows (debit − credit). */
  balance: Money;
  ties: boolean;
}

/**
 * Issue 334: what is on a receivable account and names no invoice. Read from
 * the posted payments, on either side of the account (a refund has it as
 * `paymentAccount`), and the posted journal entries' lines on it. A
 * settlement or a refund's tie (issue 317) has one such line, so it takes
 * away what the receipt or the refund added.
 *
 * Added up for each owner, so a charge taken back leaves nothing, and one
 * owner's credit doesn't hide what another owes. Lines without a party count
 * together, as one owner.
 */
async function namingNoInvoice(
  fyo: Fyo,
  account: string
): Promise<{ unappliedReceipts: Money; withoutInvoice: Money }> {
  const zero = fyo.pesa(0);
  const money = (v: unknown) => fyo.pesa(String(v ?? 0));
  const credits = new Map<string, Money>();
  const add = (party: string | null, credit: Money) =>
    credits.set(party ?? '', (credits.get(party ?? '') ?? zero).add(credit));

  const payments = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: ['name', 'party', 'amount', 'account', 'paymentAccount'],
    filters: { submitted: true, cancelled: false },
  })) as {
    name: string;
    party: string | null;
    amount: unknown;
    account: string;
    paymentAccount: string;
  }[];
  const refs = (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
    fields: ['parent', 'amount'],
  })) as { parent: string; amount: unknown }[];
  const named = new Map<string, Money>();
  for (const r of refs)
    named.set(r.parent, (named.get(r.parent) ?? zero).add(money(r.amount)));
  for (const p of payments) {
    const left = money(p.amount).sub(named.get(p.name) ?? zero);
    if (p.account === account) add(p.party, left);
    if (p.paymentAccount === account) add(p.party, left.neg());
  }

  const entries = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { submitted: true, cancelled: false },
      })) as { name: string }[]
    ).map((e) => e.name)
  );
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'party', 'debit', 'credit', 'referenceName'],
    filters: { account },
  })) as {
    parent: string;
    party: string | null;
    debit: unknown;
    credit: unknown;
    referenceName: string | null;
  }[];
  for (const l of lines)
    if (!l.referenceName && entries.has(l.parent))
      add(l.party, money(l.credit).sub(money(l.debit)));

  let unappliedReceipts = zero;
  let withoutInvoice = zero;
  for (const credit of credits.values())
    if (credit.isNegative()) withoutInvoice = withoutInvoice.sub(credit);
    else unappliedReceipts = unappliedReceipts.add(credit);
  return { unappliedReceipts, withoutInvoice };
}

/**
 * The tie for one receivable account: units' outstanding + invoices with no
 * unit + owed without an invoice − credits not applied = its balance.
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
  const { unappliedReceipts, withoutInvoice } = await namingNoInvoice(
    fyo,
    account
  );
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
    withoutInvoice,
    balance,
    ties: unitsOutstanding
      .add(noUnitOutstanding)
      .add(withoutInvoice)
      .sub(unappliedReceipts)
      .eq(balance),
  };
}
