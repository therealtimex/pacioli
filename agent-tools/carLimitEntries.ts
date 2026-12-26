/**
 * Issue 381: the entry that takes a car's VAT over the limit off 1331 or 1332
 * and into the car's price or a cost. The one place that recognises it.
 *
 * It has a link to the bill, or to a debit note the answer knows; it moves
 * nothing but input VAT, against fixed assets or costs; and its amount is
 * exactly the amount over the limit, or the same the other way round. A bill
 * paid in cash can need an entry of the same shape, so whatever doesn't fit is
 * named (`unclear`) and counted as nothing.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { accountsBelow } from './accountsBelow';
import { parseUnits, Units, ZERO } from './decimal';
import { ledgerDateToISO } from './money';

export interface CarEntry {
  name: string;
  date: string;
  /** Off the input VAT; below zero: put back on it. */
  amount: Units;
}

export interface CarEntries {
  taken: CarEntry[];
  unclear: CarEntry[];
}

const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;

export async function carLimitEntries(
  fyo: Fyo,
  inputs: string[],
  { bill, notes }: { bill: string; notes: string[] },
  over: Units
): Promise<CarEntries> {
  const none: CarEntries = { taken: [], unclear: [] };
  const ofBill = [bill, ...notes];
  const links = (await fyo.db.getAllRaw('JournalEntryLink', {
    fields: ['parent', 'linkedName'],
    filters: { linkedType: ModelNameEnum.PurchaseInvoice },
  })) as { parent: string; linkedName: string }[];
  const names = new Set(
    links.filter((l) => ofBill.includes(l.linkedName)).map((l) => l.parent)
  );
  if (!names.size) return none;
  const others = new Set(
    links
      .filter((l) => names.has(l.parent) && !ofBill.includes(l.linkedName))
      .map((l) => l.parent)
  );
  const costs = new Set([
    ...(await accountsBelow(fyo, ['211', '212', '213', '241'], {
      anyNumber: true,
    })),
    ...(
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { rootType: 'Expense' },
      })) as { name: string }[]
    ).map((a) => a.name),
  ]);
  const found = new Map<string, CarEntry & { other: boolean }>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'referenceName', 'date', 'debit', 'credit'],
    filters: {
      referenceType: ModelNameEnum.JournalEntry,
      referenceName: ['in', [...names]],
      reverted: false,
    } as never,
  })) as Record<string, unknown>[]) {
    const name = String(r.referenceName);
    const e = found.get(name) ?? {
      name,
      date: ledgerDateToISO(r.date) ?? '',
      amount: ZERO,
      other: false,
    };
    const account = String(r.account);
    if (inputs.includes(account)) e.amount += u(r.credit) - u(r.debit);
    else if (!costs.has(account)) e.other = true;
    found.set(name, e);
  }
  const shaped = [...found.values()]
    .filter((e) => !e.other && e.amount !== ZERO)
    .sort(
      (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
    )
    .map(({ name, date, amount }) => ({ name, date, amount }));
  const fits = shaped.filter(
    (e) =>
      over > ZERO &&
      !others.has(e.name) &&
      (e.amount === over || e.amount === -over)
  );
  const net = fits.reduce((n, e) => n + e.amount, ZERO);
  // Two that fit, and it can't be told which is the car's.
  if (net !== over && net !== ZERO) return { taken: [], unclear: shaped };
  return { taken: fits, unclear: shaped.filter((e) => !fits.includes(e)) };
}
