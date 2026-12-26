/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 382: a company whose supplier is a foreign contractor with goods and
 * services on one bill, for the specs. Synthetic (shared rule 9).
 */
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { Any, make } from './vatCompany287';

/** `gated`: documents post only with an approval, as for a user. */
export const company = async (gated = false) => {
  const c = await make('tt133', undefined, gated);
  await c.fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  const add = async (schemaName: string, values: Any) => {
    const doc = c.fyo.doc.getNewDoc(schemaName, values) as Any;
    await doc.sync();
    return doc;
  };
  for (const [name, codes] of [
    ['Import', ['1331', '33312']],
    ['Duty in the cost', ['6422', '3333']],
  ] as const)
    await add('Tax', {
      name,
      details: codes.map((code, i) => ({
        account: c.acc(code),
        rate: i ? -10 : 10,
      })),
    });
  await add('Party', {
    name: 'Contractor',
    role: 'Supplier',
    defaultAccount: c.acc('331'),
    foreignContractor: true,
  });
  const bill = async (
    lines: [
      tax: string | null,
      rate: number,
      item?: string,
      quantity?: number
    ][],
    more: Any = {}
  ) => {
    const doc = await add('PurchaseInvoice', {
      party: 'Contractor',
      account: c.acc('331'),
      date: dateFromISO('2026-08-05'),
      items: lines.map(([tax, rate, item, quantity]) => ({
        item: item ?? 'Dịch vụ',
        quantity: quantity ?? 1,
        rate: c.fyo.pesa(rate),
        tax,
        account: c.acc('6422'),
      })),
      ...more,
    });
    if (gated) await c.post('PurchaseInvoice', doc.name);
    else await doc.submit();
    return doc;
  };
  const answer = (value: Any) =>
    add('FctReturnChoice', {
      choice: 'goodsPricedApart',
      year: '2026',
      value: typeof value === 'string' ? value : JSON.stringify(value),
      approverId: 'Owner',
      reason: 'test',
      actionId: 'x',
    });
  return { ...c, add, bill, answer };
};

/** Contractor's terms, and entries as [account, amount, bill]. */
export const returns = async (terms: Any = {}, gated = false) => {
  const c = await company(gated);
  const party = (await c.fyo.doc.getDoc('Party', 'Contractor')) as Any;
  await party.setMultiple({
    fctVatGroup: 'services',
    fctCitLine: 'services',
    fctPriceIncludesTax: 'includes',
    fctTreatyCitReliefPercent: 0,
    ...terms,
  });
  await party.sync();
  const entry = async (date: string, rows: [string, number, string?][]) => {
    const doc = await c.add('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO(date),
      accounts: rows.map(([code, amount, bill]) => ({
        account: c.acc(code),
        ...(code === '331' ? { party: 'Contractor' } : {}),
        ...(bill
          ? { referenceType: 'PurchaseInvoice', referenceName: bill }
          : {}),
        [amount > 0 ? 'debit' : 'credit']: c.fyo.pesa(Math.abs(amount)),
      })),
    });
    await doc.submit();
    return doc;
  };
  const read = async (tool: string, input: Any) =>
    (await invokeAgentTool(c.fyo, tool, input)).result as Any;
  const link = (tax: Any, pay: Any) =>
    c.add('FctReturnChoice', {
      choice: 'taxForPayment',
      year: '2026',
      value: JSON.stringify({
        party: 'Contractor',
        withholding: { schemaName: tax.schemaName, name: tax.name },
        payment: { schemaName: pay.schemaName, name: pay.name },
      }),
      approverId: 'Owner',
      reason: 'test',
      actionId: 'y',
    });
  /** The owner's list on the VAT return page. */
  const choose = () =>
    c.add('FctReturnChoice', {
      choice: 'fctContractors',
      year: '2026',
      value: JSON.stringify(['Contractor']),
      approverId: 'Owner',
      reason: 'test',
      actionId: 'z',
    });
  const month = (period = '2026-08', more: Any = {}) =>
    read('get_fct_return', { period, ...more });
  return { ...c, entry, month, read, link, choose };
};
/** Columns 5, 7, 9, 12, 13 and 14 of a row. */
export const row = (r: Any) =>
  r && ['5', '7', '9', '12', '13', '14'].map((k) => Number(r.columns[k]));
export const codes = (r: Any) =>
  r.issues.map((x: Any) => x.code).filter((x: string) => /GOODS/.test(x));
export const MIXED: [string | null, number][] = [
  ['Import', 3_000_000],
  [null, 1_000_000],
];

/** Drafts a payment as an agent does, and posts it. */
export const drafting = (c: Any) => {
  let seq = 0;
  return async (bill: Any, date: string, amount: number, more: Any = {}) => {
    const input = {
      invoiceType: 'PurchaseInvoice',
      invoice: bill.name,
      amount: String(amount),
      date,
      cashAccount: c.acc('1121'),
      paymentMethod: 'Cash',
      idempotencyKey: `goods-apart-${++seq}`,
      agentId: 'agent',
      reason: 'test',
      ...more,
    };
    const out = await c.read('create_draft_payment', input);
    const post = async () => {
      const [draft] = out.drafts;
      const doc = await c.fyo.doc.getDoc(draft.schemaName, draft.name);
      await doc.submit();
      return doc;
    };
    return { ...out, input, post };
  };
};
export const vnd = (x: Any) => Number(x);
