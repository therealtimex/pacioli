/**
 * Task vn10 (vatcase brief): a purchase VAT invoice is drafted once, whatever
 * the letter case or spacing of its series (ký hiệu) on each path. The list
 * import (bảng kê) kept the series as given, the expense receipt
 * upper-cased it, and the once-only key taxId|series|number compared them
 * as stored: `c26tcc` from a list and `1C26TCC` from a receipt, same seller
 * and number, gave two live bills for one e-invoice. Now every path stores
 * it spaces out, in capitals, and the check compares it so, without the
 * template digit in front of a six-character series (C26TFF is 1C26TFF's);
 * an older row in another case is left as it is and still blocks.
 *
 * Synthetic VND company (TT133). All names, tax codes and figures are made
 * up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool, serialized } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  PurchaseVatInvoiceInput,
  draftPurchaseVatInvoice,
} from '../tools/vatInvoiceImports';
import { withDbTransaction } from 'models/dbTransaction';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `vat-series-case-${tool}-${++seq}`,
      agentId: 'claims-agent',
      reason: 'vat series case test',
      ...input,
    })
  ).result as Any;
const draft = (input: Partial<PurchaseVatInvoiceInput>) =>
  serialized(() =>
    withDbTransaction(fyo, () =>
      draftPurchaseVatInvoice(
        fyo,
        {
          vendor: { taxId: '9900000301', name: 'Công ty Mẫu Hoa Văn' },
          series: '1C26TCC',
          number: '100',
          date: '2026-07-03',
          account: '64227',
          lines: [{ rate: '10', net: '300000', vat: '30000' }],
          description: 'Văn phòng phẩm',
          ...input,
        },
        { agentId: 'claims-agent', key: `claim-call-${++seq}` }
      )
    )
  );
/** One list row: form, series, number; the rest as the receipt's. */
const row = (form: string, series: string, number: string) =>
  `1,${form},${series},${number},03/07/2026,9900000301,Công ty Mẫu Hoa Văn,300000,30000,0,0,330000,VND,Hóa đơn mới,Tổng cục thuế đã nhận không mã`;
const importList = (rows: string[]) =>
  write('import_purchase_invoices', {
    layout: 'vat-list',
    content: [
      'DANH SÁCH HÓA ĐƠN',
      'STT,Ký hiệu mẫu số,Ký hiệu hóa đơn,Số hóa đơn,Ngày lập,MST người bán,Tên người bán,Tổng tiền chưa thuế,Tổng tiền thuế,Tổng tiền chiết khấu,Tổng tiền phí,Tổng tiền thanh toán,Đơn vị tiền tệ,Trạng thái hóa đơn,Kết quả kiểm tra hóa đơn',
      ...rows,
    ].join('\n'),
    account: '642290',
  });
const count = () => fyo.db.count('PurchaseInvoice');

test('a list row in lower case, then a receipt of it: one invoice', async (t) => {
  const imp = await importList([row('1', 'c26tcc', '100')]);
  t.equal(imp.created, 1, 'imported');
  const before = await count();
  const claim = await draft({ series: '1C26TCC', number: '100' });
  t.deepEqual(
    [claim.duplicate, claim.draft.name],
    [true, imp.documents[0].name],
    'the receipt finds the imported invoice'
  );
  t.equal(await count(), before, 'nothing new');
});

test('a receipt, then a list row of it in lower case: one invoice', async (t) => {
  const claim = await draft({ series: '1C26TDD', number: '200' });
  t.equal(claim.created, true, 'drafted');
  const before = await count();
  const imp = await importList([row('1', 'c26tdd', '200')]);
  t.deepEqual(
    [imp.created, imp.existing, imp.conflicts.length],
    [0, 1, 0],
    'the import finds the receipt'
  );
  t.equal(await count(), before, 'nothing new');
});

test('a list, then the same row in another case and spacing: one invoice', async (t) => {
  const first = await importList([row('1', 'C26TEE', '300')]);
  t.equal(first.created, 1, 'imported');
  const before = await count();
  const again = await importList([row(' 1', 'c26 tee ', '300')]);
  t.deepEqual(
    [again.created, again.existing],
    [0, 1],
    'the second import finds the first'
  );
  t.equal(await count(), before, 'nothing new');
});

test('a list row, then a receipt without the template digit: one invoice', async (t) => {
  const imp = await importList([row('1', 'C26TFF', '400')]);
  const claim = await draft({ series: 'c26tff', number: '400' });
  t.deepEqual(
    [claim.duplicate, claim.draft.name],
    [true, imp.documents[0].name],
    'C26TFF and 1C26TFF are one invoice’s'
  );
});

test('an older bill typed by hand in lower case still blocks a new draft of it', async (t) => {
  // No import record: only the books know it, as they stored it.
  const [{ item }] = (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
    fields: ['item'],
    limit: 1,
  })) as Any[];
  const bill = fyo.doc.getNewDoc('PurchaseInvoice', {
    party: 'Công ty Mẫu Hoa Văn',
    date: '2026-07-03',
    account: accountName('331'),
    invoiceSeries: '1c26tgg',
    invoiceNumber: '500',
    items: [{ item, quantity: 1, rate: fyo.pesa(330000) }],
  });
  await bill.sync();
  t.equal(
    (await fyo.db.get('PurchaseInvoice', bill.name!, ['invoiceSeries']))
      .invoiceSeries,
    '1c26tgg',
    'the stored row is left as it was'
  );
  const before = await count();
  // Typed by hand without its VAT, it differs from the receipt: found, so
  // refused as a conflict, never drafted again.
  let refused: Any = null;
  try {
    await draft({ series: '1C26TGG', number: '500' });
  } catch (e) {
    refused = e;
  }
  t.deepEqual(
    [refused?.code, refused?.details?.document],
    ['CONFLICT', bill.name],
    `a receipt finds the older bill (${String(refused?.message).slice(0, 80)})`
  );
  const imp = await importList([row('1', 'C26TGG', '500')]);
  t.deepEqual(
    [imp.created, imp.conflicts.map((c: Any) => c.document)],
    [0, [bill.name]],
    'and so does a list import'
  );
  t.equal(await count(), before, 'nothing new');
});

test('stored in capitals; the series filter ignores case', async (t) => {
  const imp = await importList([row('1', 'c26thh', '600')]);
  t.equal(
    (
      await fyo.db.get('PurchaseInvoice', imp.documents[0].name, [
        'invoiceSeries',
      ])
    ).invoiceSeries,
    '1C26THH',
    'the list row’s series is stored as printed'
  );
  const picked = await write('import_purchase_invoices', {
    layout: 'vat-list',
    content: [
      'DANH SÁCH HÓA ĐƠN',
      'STT,Ký hiệu mẫu số,Ký hiệu hóa đơn,Số hóa đơn,Ngày lập,MST người bán,Tên người bán,Tổng tiền chưa thuế,Tổng tiền thuế,Tổng tiền chiết khấu,Tổng tiền phí,Tổng tiền thanh toán,Đơn vị tiền tệ,Trạng thái hóa đơn,Kết quả kiểm tra hóa đơn',
      row('1', 'C26TJJ', '700'),
      row('1', 'C26TKK', '800'),
    ].join('\n'),
    account: '642290',
    series: ['1c26tjj'],
  });
  t.deepEqual(
    [picked.created, picked.skipped.length],
    [1, 1],
    'a filter in lower case picks its series, and skips the other'
  );
});

closeTestFyo(fyo, __filename);
