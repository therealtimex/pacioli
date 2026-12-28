/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 419: a made-up Vietnamese company as from Frappe Books: its VAT is on
 * two accounts that have the numbers only in their names. March's bill has
 * 700,000 of VAT; July to October each sales with 200,000, bills with 300,000.
 */
import type { Fyo } from 'fyo';
import setupInstance from 'setup/setupInstance';
import { getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { handleApprovalsRequest } from '../approverHttp';

type Any = any;
export const OUT = '33311 - Thuế GTGT đầu ra';
export const IN = '1331 - Thuế GTGT được khấu trừ';
export const MONTHS = ['2026-07', '2026-08', '2026-09', '2026-10'];
export const TOKEN = 'test-approver-token-419-0123456789';

export const post = async (
  fyo: Fyo,
  sale: boolean,
  date: string,
  vat: number,
  more: Any = {}
) => {
  const doc = fyo.doc.getNewDoc(sale ? 'SalesInvoice' : 'PurchaseInvoice', {
    party: 'Khách Mẫu',
    account: sale ? 'Debtors' : 'Creditors',
    date: parseCalendarDate(date),
    items: [
      {
        item: 'Việc',
        account: sale ? 'Sales' : 'Marketing Expenses',
        quantity: 1,
        rate: fyo.pesa(vat * 10),
        tax: sale ? 'VAT ra' : 'VAT vào',
      },
    ],
    ...more,
  }) as Any;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc.name as string;
};

/** The company without any document, in `fyo`, a new one. */
export async function emptyCompany(
  fyo: Fyo,
  { dbPath = ':memory:', ...options }: Any = {}
): Promise<void> {
  await setupInstance(
    dbPath,
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Công ty TNHH Mẫu Thử',
      country: 'Vietnam',
      currency: 'VND',
      bankName: 'Ngân hàng Mẫu',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Standard Chart of Accounts',
      ...options,
    },
    fyo
  );
  const add = (schema: string, values: Any) =>
    fyo.doc.getNewDoc(schema, values).sync();
  await add('Account', {
    name: OUT,
    rootType: 'Liability',
    parentAccount: 'Duties and Taxes',
    accountType: 'Tax',
  });
  await add('Account', {
    name: IN,
    rootType: 'Asset',
    parentAccount: 'Tax Assets',
    accountType: 'Tax',
  });
  await add('Tax', { name: 'VAT ra', details: [{ account: OUT, rate: 10 }] });
  await add('Tax', { name: 'VAT vào', details: [{ account: IN, rate: 10 }] });
  await add('Party', { name: 'Khách Mẫu', role: 'Both' });
  await add('Item', {
    name: 'Việc',
    itemType: 'Service',
    rate: fyo.pesa(1),
    incomeAccount: 'Sales',
    expenseAccount: 'Marketing Expenses',
    unit: 'Unit',
  });
}

/** With its documents. */
export async function unnumberedCompany(
  fyo: Fyo,
  options: Any = {}
): Promise<void> {
  await emptyCompany(fyo, options);
  await post(fyo, false, '2026-03-05', 700_000);
  for (const month of MONTHS) {
    await post(fyo, true, `${month}-10`, 200_000);
    await post(fyo, false, `${month}-12`, 300_000);
  }
}

export const BOTH = [
  { number: '33311', account: OUT },
  { number: '1331', account: IN },
];
export const JUNE = {
  period: '2026-06',
  kind: 'first',
  filedOn: '2026-07-20',
  figures: { '43': '50000' },
};
export const why = (r: Any) => r.details?.reason ?? r.code;

/** The owner's calls, as the page makes them. */
export function owner(fyo: Fyo, key = TOKEN) {
  const ask = async (method: string, more: Any) => {
    const { status, payload } = (await handleApprovalsRequest(
      {
        method,
        action: 'settings',
        query: {},
        headers: { authorization: `Bearer ${key}` },
        ...more,
      },
      { getFyo: () => fyo } as Any
    )) as Any;
    return { status, ...payload };
  };
  const get = async (choice?: Any) =>
    ask('GET', {
      query: { vatNumbers: choice ? JSON.stringify(choice) : '' },
    });
  const page = async () => (await get()).settings.vatNumbers;
  const preview = async (choice: Any) =>
    (await get(choice)).settings?.vatNumbersPreview;
  const save = (body: Any, more: Any = {}) =>
    ask('POST', {
      body: {
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'our VAT accounts',
        ...body,
        ...more,
      },
    });
  const give = (choice: Any, more: Any = {}) =>
    save({ vatNumbers: choice }, more);
  return { get, page, preview, save, give };
}
