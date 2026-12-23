/**
 * Task vn10 (issue 242): a purchase invoice typed on "New invoice"
 * (create_draft_purchase_invoice) may carry the seller's VAT invoice, its
 * series (ký hiệu) and number, stored as the imports store them (#240):
 * without spaces, in capitals, the number without leading zeros. The
 * once-only key is the same: a typed bill already in the books from a list
 * or a receipt is refused, and a list or receipt finds a typed one. A bill
 * without them is as before, to its approval hash. And (vatcase follow-up
 * 1) a bill typed in the desk with leading zeros is the list's number.
 *
 * Synthetic VND company (TT133). All names, tax codes and figures are made
 * up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool, serialized } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { contentHashOf, postingContent } from '../approvals';
import { draftPurchaseVatInvoice } from '../tools/vatInvoiceImports';
import { withDbTransaction } from 'models/dbTransaction';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const SELLER = 'Công ty Mẫu Giấy Bút';
const TAX_ID = '9900000242';
const call = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `vat-242-${tool}-${++seq}`,
      agentId: 'bill-agent',
      reason: 'issue 242 test',
      ...input,
    })
  ).result as Any;
const refusal = async (tool: string, input: Record<string, unknown>) => {
  try {
    await call(tool, input);
  } catch (e) {
    return e as Any;
  }
  return null;
};
const bill = (more: Record<string, unknown> = {}) => ({
  party: SELLER,
  date: '2026-07-03',
  items: [{ item: 'Giấy in Mẫu', quantity: 1, rate: '300000', tax: null }],
  ...more,
});
const receipt = (series: string, number: string) =>
  serialized(() =>
    withDbTransaction(fyo, () =>
      draftPurchaseVatInvoice(
        fyo,
        {
          vendor: { taxId: TAX_ID, name: SELLER },
          series,
          number,
          date: '2026-07-03',
          account: '64227',
          lines: [{ rate: '10', net: '300000', vat: '30000' }],
          description: 'Giấy in',
        },
        { agentId: 'bill-agent', key: `receipt-${++seq}` }
      )
    )
  );
const row = (form: string, series: string, number: string) =>
  `1,${form},${series},${number},03/07/2026,${TAX_ID},${SELLER},300000,30000,0,0,330000,VND,Hóa đơn mới,Tổng cục thuế đã nhận không mã`;
const importList = (rows: string[]) =>
  call('import_purchase_invoices', {
    layout: 'vat-list',
    content: [
      'DANH SÁCH HÓA ĐƠN',
      'STT,Ký hiệu mẫu số,Ký hiệu hóa đơn,Số hóa đơn,Ngày lập,MST người bán,Tên người bán,Tổng tiền chưa thuế,Tổng tiền thuế,Tổng tiền chiết khấu,Tổng tiền phí,Tổng tiền thanh toán,Đơn vị tiền tệ,Trạng thái hóa đơn,Kết quả kiểm tra hóa đơn',
      ...rows,
    ].join('\n'),
    account: '642290',
  });
const count = () => fyo.db.count('PurchaseInvoice');
const stored = async (name: string) =>
  (await fyo.db.get('PurchaseInvoice', name, [
    'invoiceSeries',
    'invoiceNumber',
  ])) as Any;

test('setup: an item and the seller, with its tax code', async (t) => {
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Giấy in Mẫu',
      rate: fyo.pesa(300000),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: accountName('5113-05'),
      expenseAccount: accountName('6422'),
    })
    .sync();
  await call('create_party', {
    name: SELLER,
    role: 'Supplier',
    taxId: TAX_ID,
  });
  t.end();
});

test('a bill without a VAT invoice: as before, to its approval hash', async (t) => {
  const out = await call('create_draft_purchase_invoice', bill());
  t.deepEqual(
    [
      'invoiceSeries' in out,
      'invoiceNumber' in out,
      (await stored(out.name)).invoiceSeries,
    ],
    [false, false, null],
    'no series or number, in the result or the books'
  );
  // The same bill's hash on master 5d87cf27, before issue 242.
  t.equal(
    out.contentHash,
    '09df81a9a6bcd258fc4d04adb60e5e843b49886187beeaf6fe6f669e7b880c87',
    'its approval hash is byte-identical'
  );
});

test('typed with its VAT invoice: stored as the imports store it', async (t) => {
  const out = await call(
    'create_draft_purchase_invoice',
    bill({ invoiceSeries: ' 1c26 tkk ', invoiceNumber: '0000100' })
  );
  t.deepEqual(
    [out.invoiceSeries, out.invoiceNumber],
    ['1C26TKK', '100'],
    'the result: no spaces, capitals, no leading zeros'
  );
  t.deepEqual(
    await stored(out.name),
    { invoiceSeries: '1C26TKK', invoiceNumber: '100' },
    'the books the same'
  );
  const doc = await fyo.doc.getDoc('PurchaseInvoice', out.name);
  const content = postingContent(doc);
  t.ok(
    content.invoiceSeries === '1C26TKK' &&
      content.invoiceNumber === '100' &&
      contentHashOf(content) === out.contentHash,
    'signed as stored, since issue 340'
  );
});

test('typed again, either way of the series: refused, nothing saved', async (t) => {
  const first = (
    (await fyo.db.getAllRaw('PurchaseInvoice', {
      fields: ['name'],
      filters: { invoiceSeries: '1C26TKK' },
    })) as Any[]
  )[0].name;
  const before = await count();
  for (const [series, number] of [
    ['C26TKK', '100'],
    ['1c26tkk', '00100'],
  ]) {
    const e = await refusal(
      'create_draft_purchase_invoice',
      bill({ invoiceSeries: series, invoiceNumber: number })
    );
    t.deepEqual(
      [e?.code, e?.details?.field, e?.details?.document],
      ['CONFLICT', 'invoiceNumber', first],
      `${series} ${number}: names the bill in the books (${String(
        e?.message
      ).slice(0, 90)})`
    );
  }
  t.equal(await count(), before, 'nothing new');
});

test('a list or a receipt finds the typed bill', async (t) => {
  const typed = await call(
    'create_draft_purchase_invoice',
    bill({ invoiceSeries: 'C26TLL', invoiceNumber: '200' })
  );
  const before = await count();
  const imp = await importList([row('1', 'c26tll', '00200')]);
  t.equal(imp.created, 0, 'the list drafts nothing');
  t.deepEqual(
    [...imp.conflicts.map((c: Any) => c.document), imp.existing],
    [typed.name, 0],
    'it finds the typed bill (which has no VAT on it, so says it differs)'
  );
  let e: Any = null;
  try {
    await receipt('1C26TLL', '200');
  } catch (err) {
    e = err;
  }
  t.deepEqual(
    [e?.code, e?.details?.document],
    ['CONFLICT', typed.name],
    'so does a receipt'
  );
  t.equal(await count(), before, 'nothing new');
});

test('a list row, then the bill typed: refused', async (t) => {
  const imp = await importList([row('1', 'C26TMM', '300')]);
  t.equal(imp.created, 1, 'imported');
  const e = await refusal(
    'create_draft_purchase_invoice',
    bill({ invoiceSeries: '1c26tmm', invoiceNumber: '300' })
  );
  t.deepEqual(
    [e?.code, e?.details?.document],
    ['CONFLICT', imp.documents[0].name],
    'the typed bill names the imported one'
  );
});

test('a discarded draft does not count; another seller is another invoice', async (t) => {
  const first = await call(
    'create_draft_purchase_invoice',
    bill({ invoiceSeries: 'C26TNN', invoiceNumber: '400' })
  );
  await (await fyo.doc.getDoc('PurchaseInvoice', first.name)).delete();
  const again = await call(
    'create_draft_purchase_invoice',
    bill({ invoiceSeries: 'C26TNN', invoiceNumber: '400' })
  );
  t.ok(again.name && again.name !== first.name, 'typed again once discarded');
  await call('create_party', {
    name: 'Công ty Mẫu Khác',
    role: 'Supplier',
    taxId: '9900000243',
  });
  const other = await call(
    'create_draft_purchase_invoice',
    bill({
      party: 'Công ty Mẫu Khác',
      invoiceSeries: 'C26TNN',
      invoiceNumber: '400',
    })
  );
  t.ok(other.name, 'the same series and number from another seller: its own');
});

test('the series and the number go together', async (t) => {
  for (const [given, missing] of [
    [{ invoiceSeries: 'C26TPP' }, 'invoiceNumber'],
    [{ invoiceNumber: '500' }, 'invoiceSeries'],
    [{ invoiceSeries: ' ', invoiceNumber: '500' }, 'invoiceSeries'],
  ] as [Record<string, string>, string][]) {
    const e = await refusal('create_draft_purchase_invoice', bill(given));
    t.deepEqual(
      [e?.code, (e?.details?.issues ?? []).map((i: Any) => i.field)],
      ['VALIDATION_ERROR', [missing]],
      `${JSON.stringify(given)}: ${missing} asked for`
    );
  }
});

test('vatcase follow-up 1: a bill typed in the desk as 0000600 is the list’s 600', async (t) => {
  const [{ item }] = (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
    fields: ['item'],
    limit: 1,
  })) as Any[];
  const desk = fyo.doc.getNewDoc('PurchaseInvoice', {
    party: SELLER,
    date: '2026-07-03',
    account: accountName('331'),
    invoiceSeries: '1C26TQQ',
    invoiceNumber: '0000600',
    items: [{ item, quantity: 1, rate: fyo.pesa(330000) }],
  });
  await desk.sync();
  const before = await count();
  const imp = await importList([row('1', 'C26TQQ', '600')]);
  t.deepEqual(
    [imp.created, imp.conflicts.map((c: Any) => c.document)],
    [0, [desk.name]],
    'the list finds it'
  );
  const e = await refusal(
    'create_draft_purchase_invoice',
    bill({ invoiceSeries: 'C26TQQ', invoiceNumber: '600' })
  );
  t.equal(e?.details?.document, desk.name, 'and so does a typed bill');
  t.equal(await count(), before, 'nothing new');
});

test('verifier S3: a typed bill moved to a seller who has its VAT invoice is refused', async (t) => {
  await call('create_party', { name: 'Hộ Mẫu Không Mã', role: 'Supplier' });
  const mine = await call(
    'create_draft_purchase_invoice',
    bill({ invoiceSeries: '1C26TUP', invoiceNumber: '9' })
  );
  const moved = await call(
    'create_draft_purchase_invoice',
    bill({
      party: 'Hộ Mẫu Không Mã',
      invoiceSeries: '1C26TUP',
      invoiceNumber: '9',
    })
  );
  const update = (party: string) =>
    refusal('update_draft_invoice', {
      schemaName: 'PurchaseInvoice',
      name: moved.name,
      party,
      date: '2026-07-03',
      items: bill().items,
    });
  const e = await update(SELLER);
  t.deepEqual(
    [e?.code, e?.details?.field, e?.details?.document],
    ['CONFLICT', 'invoiceNumber', mine.name],
    `moved onto ${SELLER}: refused, naming ${mine.name}`
  );
  t.equal(
    ((await fyo.db.get('PurchaseInvoice', moved.name, ['party'])) as Any).party,
    'Hộ Mẫu Không Mã',
    'nothing changed'
  );
  t.equal(
    await update('Hộ Mẫu Không Mã'),
    null,
    'kept on its own seller: changed as before (not its own duplicate)'
  );
  t.equal(
    await update('Công ty Mẫu Khác'),
    null,
    'moved to a seller without that invoice: changed'
  );
});

test('a company outside Vietnam: no series or number to give', async (t) => {
  const us = getTestFyo({ postingGate: approvalsPostingGate });
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(us, {
      country: 'United States',
      companyName: 'Sample Paper Co',
      currency: 'USD',
      fiscalYearStart: '2026-01-01',
    }),
    us
  );
  let e: Any = null;
  try {
    await invokeAgentTool(us, 'create_draft_purchase_invoice', {
      idempotencyKey: 'vat-242-us-1',
      agentId: 'bill-agent',
      reason: 'issue 242 test',
      ...bill({ invoiceSeries: 'C26TRR', invoiceNumber: '700' }),
    });
  } catch (err) {
    e = err;
  }
  t.deepEqual(
    (e?.details?.issues ?? [])
      .filter((i: Any) => /^invoice(Series|Number)$/.test(i.field))
      .map((i: Any) => [i.field, /isn't in Vietnam/.test(i.message)]),
    [
      ['invoiceSeries', true],
      ['invoiceNumber', true],
    ],
    `refused, each by name (${String(e?.code)})`
  );
  await us.close();
});

closeTestFyo(fyo, __filename);
