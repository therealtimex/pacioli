/**
 * Issue 133: a posted invoice whose lines have a VAT rate while the books have
 * no VAT for it, as Frappe Books makes them once a discount is after tax. The
 * VAT lists and the return name it and change no figure. Not named: lines at
 * 0% or exempt, a VAT that rounds to nothing or is on another account, and
 * days on the direct method.
 * Synthetic company; every name and figure is made up (shared rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import * as wrongSide from 'models/baseModels/Tax/wrongSide';
import {
  clearPostedReadingCaches,
  Invoice,
} from 'models/baseModels/Invoice/Invoice';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setVatMethod } from '../vatMethod';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-no-vat-posted-133';
const SI = 'SalesInvoice';
const PI = 'PurchaseInvoice';
type Side = typeof SI | typeof PI;
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const read = async (name: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, name, input)).result as Any;
const write = (name: string, input: Record<string, unknown>) =>
  read(name, {
    idempotencyKey: `no-vat-133-${++seq}`,
    agentId: 'tro-ly',
    reason: 'thử',
    ...input,
  });
async function post(doc: Invoice): Promise<string> {
  await doc.runFormulas();
  await doc.sync();
  const of = { schemaName: doc.schemaName, name: doc.name! };
  const { approval } = await write('request_approval', of);
  await decideApproval(
    fyo,
    approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đã kiểm tra',
    },
    TOKEN
  );
  await write('submit_document', of);
  return of.name;
}
/** 10% off after tax, and lines of [tax, amount]. */
const draft = (
  schemaName: Side,
  date: string,
  lines: [tax: string, amount: number][],
  discount = 10
) =>
  fyo.doc.getNewDoc(schemaName, {
    party: schemaName === SI ? 'Khách Mẫu' : 'Nhà Cung Cấp Mẫu',
    date: parseCalendarDate(date),
    items: lines.map(([tax, amount]) => ({
      item: 'Dịch vụ mẫu',
      account: accountName(schemaName === SI ? '5111' : '64227'),
      quantity: 1,
      rate: fyo.pesa(amount),
      tax,
    })),
    ...(discount ? { discountAfterTax: true, discountPercent: discount } : {}),
  } as DocValueMap) as Invoice;
/** As Frappe Books since June 2025: no tax row, the discount off the lines. */
async function untaxed<T>(run: () => Promise<T>): Promise<T> {
  const proto = Invoice.prototype as Any;
  const { taxBaseWay, getTaxItems } = proto;
  Object.assign(proto, {
    taxBaseWay: () => Promise.resolve('old'),
    getTaxItems: () => Promise.resolve([]),
  });
  try {
    return await run();
  } finally {
    Object.assign(proto, { taxBaseWay, getTaxItems });
    clearPostedReadingCaches();
  }
}
const old = (...of: Parameters<typeof draft>) =>
  untaxed(() => post(draft(...of)));

const list = (kind: 'sales' | 'purchase', month: string, more = {}) =>
  read('get_vat_invoice_list', {
    kind,
    fromDate: `${month}-01`,
    toDate: `${month}-28`,
    ...more,
  });
/** What the return says of it, by code. */
const told = async (period: string) =>
  ((await read('get_vat_return', { period })).issues as Any[])
    .filter((i) => /NO_VAT_POSTED/.test(i.code))
    .map((i) => [i.code, i.documents]);

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await write('create_party', { name: 'Khách Mẫu', role: 'Customer' });
  await write('create_party', { name: 'Nhà Cung Cấp Mẫu', role: 'Supplier' });
  await write('create_item', {
    name: 'Dịch vụ mẫu',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('64227'),
    tax: null,
  });
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync({
    enableDiscounting: true,
    discountAccount: accountName('5111'),
  } as DocValueMap);
  t.end();
});

test('the lists and the return name it, and change no figure', async (t) => {
  const sale = await old(SI, '2026-07-10', [['VAT-10-OUT', 1_000_000]]);
  const doc = (await fyo.doc.getDoc(SI, sale)) as Invoice;
  t.deepEqual(
    [doc.taxes!.length, doc.grandTotal!.float],
    [0, 890_000],
    'a sale at 10% without a tax row, as in a file of Frappe Books'
  );
  const both = await old(SI, '2026-07-11', [
    ['VAT-8-OUT', 1_000_000],
    ['VAT-KCT-OUT', 500_000],
  ]);
  const bill = await old(PI, '2026-07-12', [['VAT-10-IN', 1_000_000]]);
  // With its VAT, exempt, at 0%, without a discount; too small for a dong.
  await post(draft(SI, '2026-07-13', [['VAT-10-OUT', 1_000_000]]));
  await post(draft(PI, '2026-07-13', [['VAT-10-IN', 1_000_000]]));
  await post(draft(SI, '2026-07-13', [['VAT-10-OUT', 1_000_000]], 0));
  await old(SI, '2026-07-14', [
    ['VAT-KCT-OUT', 1_000_000],
    ['VAT-0-OUT', 1_000_000],
  ]);
  await old(PI, '2026-07-14', [['VAT-KCT-IN', 1_000_000]]);
  await post(draft(SI, '2026-07-15', [['VAT-10-OUT', 4]], 0));

  const sales = await list('sales', '2026-07');
  t.deepEqual(sales.noVatPosted.invoices, [sale, both]);
  t.match(sales.noVatPosted.note, /whether VAT was due on it/);
  const bills = await list('purchase', '2026-07');
  t.deepEqual(bills.noVatPosted.invoices, [bill]);
  t.match(bills.noVatPosted.note, /can still be deducted/);
  t.deepEqual(
    sales.rows
      .filter((r: Any) => r.invoice === sale)
      .map((r: Any) => [r.rate, Number(r.net), Number(r.vat)]),
    [['10', 890_000, 0]],
    'listed as posted'
  );
  const csv = await list('sales', '2026-07', { format: 'csv' });
  t.deepEqual(csv.noVatPosted.invoices, [sale, both], 'with the CSV too');
  t.deepEqual(await told('2026-07'), [
    ['SALES_NO_VAT_POSTED', [sale, both]],
    ['BILLS_NO_VAT_POSTED', [bill]],
  ]);
  t.end();
});

test('a VAT that is somewhere else isn’t missing', async (t) => {
  // A bill on a sales template: its VAT is on 33311, and that is said.
  const { wrongSideOf, wrongSidesOf } = wrongSide;
  Object.assign(wrongSide, {
    wrongSideOf: () => Promise.resolve(null),
    wrongSidesOf: () => Promise.resolve([]),
  });
  try {
    await post(draft(PI, '2026-08-03', [['VAT-10-OUT', 1_000_000]], 0));
  } finally {
    Object.assign(wrongSide, { wrongSideOf, wrongSidesOf });
  }
  const bills = await list('purchase', '2026-08');
  t.deepEqual(
    bills.rows.map((r: Any) => [r.rate, Number(r.vat)]),
    [['10', 0]],
    'listed at 10% with VAT 0'
  );
  t.equal(bills.noVatPosted, undefined);
  const r = await read('get_vat_return', { period: '2026-08' });
  t.deepEqual(
    r.issues.map((i: Any) => i.code).filter((c: string) => /^BILLS_/.test(c)),
    ['BILLS_ON_SALES_VAT']
  );
  t.end();
});

test('its credit note is named by itself; not on the direct method', async (t) => {
  const sale = await old(SI, '2026-09-10', [['VAT-10-OUT', 1_000_000]]);
  const note = await untaxed(async () => {
    const back = (await (
      (await fyo.doc.getDoc(SI, sale)) as Invoice
    ).getReturnDoc()) as Invoice;
    await back.set('date', parseCalendarDate('2026-10-05'));
    await back.set('returnReason', 'trả hàng');
    return post(back);
  });
  t.deepEqual(await told('2026-09'), [['SALES_NO_VAT_POSTED', [sale]]]);
  t.deepEqual(await told('2026-10'), [['SALES_NO_VAT_POSTED', [note]]]);

  await setVatMethod(fyo, {
    method: 'direct',
    effectiveFrom: '2026-11-01',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'phương pháp trực tiếp',
  });
  await old(SI, '2026-11-10', [['VAT-10-OUT', 1_000_000]]);
  await old(PI, '2026-11-10', [['VAT-10-IN', 1_000_000]]);
  for (const kind of ['sales', 'purchase'] as const)
    t.equal((await list(kind, '2026-11')).noVatPosted, undefined, kind);
  t.deepEqual(
    (await list('sales', '2026-10')).noVatPosted.invoices,
    [note],
    'the months before are named still'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
