/**
 * Issue 391: which entries took the VAT of foreign contractors' bills off 1331
 * again. No return deducts that VAT, so the tax calendar takes it off the
 * books' credit; once an entry has done so, it is taken off no more.
 *
 * The books don't say whose VAT an entry on 1331 is about. Taken wrongly for
 * the contractors', the company's own would make the credit too high, and the
 * calendar would ask for too little. So an entry counts only when
 * - it names a contractor on a payable line, or has a link to their bill; or
 * - its amount is what is left of one of the bills, or of all of them, and it
 *   puts nothing on cash, a bank or a receivable, as a refund does.
 *
 * What is set off against 33311 in the entry isn't taken off: the return asks
 * for that VAT all the same.
 */
import type { Fyo } from 'fyo';
import type { contractorDocuments } from './contractorTax';
import { above, least } from './contractorTaxPaid';
import { parseUnits, Units, ZERO } from './decimal';
import { ledgerDateToISO } from './money';

const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;

export async function contractorVatOff1331(
  fyo: Fyo,
  { output, inputs }: { output: string; inputs: string[] },
  documents: ReturnType<typeof contractorDocuments>,
  /** The bills no return deducts; below zero for a debit note. */
  bills: { date: string; vat: Units }[]
): Promise<{ date: string; amount: Units }[]> {
  if (!bills.length) return [];
  type Line = { account: string; referenceName: string; date: unknown } & {
    debit: unknown;
    credit: unknown;
  };
  const read = async (filters: Record<string, unknown>) =>
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'referenceName', 'date', 'debit', 'credit'],
      filters: {
        referenceType: 'JournalEntry',
        reverted: false,
        ...filters,
      } as never,
    })) as Line[];
  const names = [
    ...new Set(
      (await read({ account: ['in', inputs] }))
        .filter((r) => u(r.credit) > u(r.debit))
        .map((r) => r.referenceName)
    ),
  ];
  if (!names.length) return [];
  const back = new Set(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountType', 'accountNumber'],
      })) as {
        name: string;
        accountType?: string | null;
        accountNumber?: string | null;
      }[]
    )
      .filter(
        (a) =>
          !inputs.includes(a.name) &&
          (['Bank', 'Cash', 'Receivable'].includes(a.accountType ?? '') ||
            /^1[123]/.test(a.accountNumber ?? ''))
      )
      .map((a) => a.name)
  );
  const entries = new Map<
    string,
    { name: string; date: string; off: Units; out: Units; refund: boolean }
  >();
  for (const r of await read({ referenceName: ['in', names] })) {
    const debit = u(r.debit) - u(r.credit);
    const e = entries.get(r.referenceName) ?? {
      name: r.referenceName,
      date: ledgerDateToISO(r.date) ?? '',
      off: ZERO,
      out: ZERO,
      refund: false,
    };
    if (inputs.includes(r.account)) e.off -= debit;
    else if (r.account === output) e.out += debit;
    else if (debit > ZERO && back.has(r.account)) e.refund = true;
    entries.set(r.referenceName, e);
  }

  const taken: { date: string; amount: Units }[] = [];
  const waiting = [...bills].sort((a, b) => a.date.localeCompare(b.date));
  /** What is left of each bill on 1331, the oldest first. */
  let open: Units[] = [];
  const takeOff = (amount: Units) => {
    let rest = amount;
    open = open
      .map((vat) => {
        const part = least(vat, rest);
        rest -= part;
        return vat - part;
      })
      .filter((vat) => vat > ZERO);
  };
  for (const e of [...entries.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
  )) {
    while (waiting.length && waiting[0].date <= e.date) {
      const { vat } = waiting.shift()!;
      if (vat > ZERO) open.push(vat);
      else takeOff(-vat);
    }
    const all = open.reduce((n, vat) => n + vat, ZERO);
    const off = e.off - least(above(e.off), above(e.out));
    if (off <= ZERO || all === ZERO) continue;
    let amount = ZERO;
    if (
      (await documents.of({ schemaName: 'JournalEntry', name: e.name })) ===
      'theirs'
    )
      amount = least(off, all);
    else if (!e.refund && (off === all || open.includes(off))) amount = off;
    if (amount === ZERO) continue;
    const one = open.indexOf(amount);
    if (one >= 0) open.splice(one, 1);
    else takeOff(amount);
    taken.push({ date: e.date, amount });
  }
  return taken;
}
