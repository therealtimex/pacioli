/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 293: bills, payments and entries in a synthetic Vietnamese company
 * (vatCompany287), and what is named of them (shared rule 9).
 */
import { costNotByBank, vatNotByBank } from '../notByBank';
import type { NotByBankView } from '../viewTypes';
import { Any, Company, LINE, PI } from './vatCompany287';

export const deduction = {
  vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
};
export const YEAR = { fromDate: '2026-01-01', toDate: '2026-12-31' };
export const NEXT = { fromDate: '2027-01-01', toDate: '2027-12-31' };
export const TODAY = '2026-12-31';

export function kit(c: Company) {
  let n = 0;
  const submit = async (schemaName: string, name: string) => {
    await (await c.doc(schemaName, name)).submit();
    return name;
  };
  const cancel = async (schemaName: string, name: string) =>
    void (await (await c.doc(schemaName, name)).cancel());
  const supplier = async (taxId?: string) => {
    const name = `NCC ${++n}`;
    await c.write('create_party', {
      name,
      role: 'Supplier',
      ...(taxId ? { taxId } : {}),
    });
    return name;
  };
  /** `net` before 10% VAT. */
  const draft = async (party: string, net: number, date: string, more = {}) =>
    (
      await c.bill({
        party,
        date,
        items: [{ ...LINE, rate: String(net) }],
        ...more,
      })
    ).name as string;
  const bill = async (party: string, net: number, date: string, more = {}) =>
    submit(PI, await draft(party, net, date, more));
  const pays = async (
    invoice: string,
    amount: number,
    date: string,
    from = '1111',
    more: Any = {}
  ) => {
    const r = await c.write('create_draft_payment', {
      invoiceType: PI,
      invoice,
      amount: String(amount),
      date,
      cashAccount: c.acc(from),
      paymentMethod: from.startsWith('111') ? 'Cash' : 'Bank',
      ...(from.startsWith('111')
        ? {}
        : { referenceId: `CK${++n}`, clearanceDate: date }),
      ...more,
    });
    return r.payment.name as string;
  };
  const pay = async (...a: Parameters<typeof pays>) =>
    submit('Payment', await pays(...a));
  /** A bill of five, and a note for one of them. */
  const five = (rate: number) => ({
    items: [{ ...LINE, quantity: 5, rate: String(rate) }],
  });
  const note = async (
    invoice: string,
    date: string,
    quantity = 1,
    item = LINE.item
  ) =>
    submit(
      PI,
      (
        await c.write('create_draft_credit_note', {
          invoiceType: PI,
          invoice,
          date,
          returnReason: 'mẫu',
          lines: [{ item, quantity }],
        })
      ).name
    );
  const entry = async (date: string, lines: Any[]) =>
    submit(
      'JournalEntry',
      (await c.write('create_draft_journal_entry', { date, lines })).name
    );
  const against = (name: string) => ({ schemaName: PI, name });
  const vat = async (period: string, bills: string[], today = TODAY) =>
    short(await vatNotByBank(c.fyo, period, today), bills, 'vat');
  const cost = async (year: Any, bills: string[], today = TODAY) =>
    short((await costNotByBank(c.fyo, [year], today))[0], bills, 'cost');
  return {
    submit,
    cancel,
    supplier,
    draft,
    bill,
    pays,
    pay,
    five,
    note,
    entry,
    against,
    vat,
    cost,
  };
}

/** `off 5500000 500000 paidInCash 2026-08-10`, of these bills only. */
function short(
  view: NotByBankView | null,
  bills: string[],
  of: 'vat' | 'cost'
) {
  const line = (g: string) => (r: Any) =>
    [g, Number(r.amount), Number(r[of]), r.reason, r.on].join(' ');
  const mine = (rows: Any[]) => rows.filter((r) => bills.includes(r.bill));
  return [
    ...mine(view!.off.rows).map(line('off')),
    ...mine(view!.back.rows).map(line('back')),
    ...mine(view!.toCheck).map(line('check')),
  ];
}
