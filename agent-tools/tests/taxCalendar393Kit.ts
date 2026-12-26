/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issues 393 and 400: a company in Vietnam with its books in dollars or đồng,
 * for the specs on the tax calendar. Synthetic (shared rule 9).
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { closeCore, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { taxCalendar } from '../finance/taxCalendar';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';

export type Any = any;
export type Row = [code: string, amount: number, vnd?: number, party?: string];
let seq = 0;
const opened: Any[] = [];

export async function company(currency = 'USD') {
  const fyo = getTestFyo();
  opened.push(fyo);
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: `Mẫu 393 ${++seq}`,
      bankName: 'Ngân hàng Mẫu',
      currency,
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  const code = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  const bank = await createSubAccount(fyo, {
    parent: '1121',
    code: '1121-09',
    name: 'Ngân hàng Mẫu (VND)',
    currency: 'VND',
  });
  code.set('1121-09', bank.name);
  const usd = await createSubAccount(fyo, {
    parent: '1121',
    code: '1121-01',
    name: 'Ngân hàng Mẫu',
  });
  code.set('1121-01', usd.name);
  if (currency === 'VND') {
    const dollars = await createSubAccount(fyo, {
      parent: '1121',
      code: '1121-10',
      name: 'Ngân hàng Mẫu (USD)',
      currency: 'USD',
    });
    code.set('1121-10', dollars.name);
  }
  const acc = (c: string) => code.get(c) as string;
  const add = async (schemaName: string, values: Any, submit = false) => {
    const doc = fyo.doc.getNewDoc(schemaName, values) as Any;
    await doc.sync();
    if (submit) await doc.submit();
    return doc.name as string;
  };
  await add('Item', {
    name: 'Tư vấn',
    rate: fyo.pesa(1),
    for: 'Both',
    itemType: 'Service',
    trackItem: false,
    expenseAccount: acc('6422'),
    incomeAccount: acc('5113'),
  });
  for (const [name, role, account] of [
    ['Khách', 'Customer', '131'],
    ['Nhà cung cấp', 'Supplier', '331'],
  ])
    await add('Party', {
      name,
      role,
      currency: 'VND',
      defaultAccount: acc(account),
    });
  /** An invoice in đồng with this VAT, 10%. */
  const invoice = (sale: boolean, date: string, vat: number) =>
    add(
      sale ? 'SalesInvoice' : 'PurchaseInvoice',
      {
        party: sale ? 'Khách' : 'Nhà cung cấp',
        account: acc(sale ? '131' : '331'),
        date: dateFromISO(date),
        currency: 'VND',
        exchangeRate: currency === 'VND' ? 1 : 0.00004,
        items: [
          {
            item: 'Tư vấn',
            quantity: 1,
            rate: fyo.pesa(vat * 10),
            tax: sale ? 'VAT-10-OUT' : 'VAT-10-IN',
            account: acc(sale ? '5113' : '6422'),
          },
        ],
      },
      true
    );
  /** Lines in the books' currency; with `vnd`, a đồng account's own amount. */
  const post = (date: string, ...rows: Row[]) => entry(date, rows);
  const entry = (date: string, rows: Row[], more: Any = {}) =>
    add(
      'JournalEntry',
      {
        entryType: 'Journal Entry',
        date: dateFromISO(date),
        accounts: rows.map(([c, amount, vnd, party]) => ({
          account: acc(c),
          [amount > 0 ? 'debit' : 'credit']: fyo.pesa(Math.abs(amount)),
          ...(party ? { party } : {}),
          ...(vnd
            ? {
                currency: 'VND',
                exchangeRate: Math.abs(amount) / vnd,
                [amount > 0 ? 'foreignDebit' : 'foreignCredit']: vnd,
              }
            : {}),
        })),
        ...more,
      },
      true
    );
  const rate = (referenceName: string, value: string) =>
    invokeAgentTool(fyo, 'set_vnd_rates', {
      idempotencyKey: `t393-rate-${++seq}`,
      agentId: 'agent',
      reason: 'the payment slip',
      rates: [
        {
          referenceType: 'JournalEntry',
          referenceName,
          rate: value,
          source: 'Sample payment slip',
        },
      ],
    });
  /** Corporate tax of the second quarter, at 25,000. */
  const setAside = async (dollars: number) =>
    rate(
      await post('2026-06-30', ['821', dollars], ['3334', -dollars]),
      '25000'
    );
  const calendar = async (asOf: string, extra: Any = {}) => {
    const r: Any = JSON.parse(
      JSON.stringify(
        await taxCalendar({ fyo } as Any, {
          asOf,
          horizon: '13weeks',
          vatFrequency: 'monthly',
          ...extra,
        })
      )
    );
    const all: Any[] = [...r.obligations, ...r.credits, ...r.unknown];
    return {
      ...r,
      of: (id: string): Any => all.find((o) => o.id === id),
    };
  };
  return { fyo, acc, add, invoice, post, entry, rate, setAside, calendar };
}
export const n = (v: unknown) =>
  v === null || v === undefined ? v : Number(v);
/** [amount, currency, paid and corrected, unpaid, status] */
export const view = (o: Any) =>
  o && [
    n(o.amount),
    o.currency,
    Number(o.paid) + Number(o.corrected ?? 0),
    n(o.unpaid),
    o.status,
  ];

export async function closeAll() {
  await closeCore();
  for (const fyo of opened.splice(0)) await fyo.close();
}
