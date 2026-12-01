/**
 * #44, lead r56: draftPurchaseVatInvoice, one Vietnamese VAT purchase
 * invoice drafted the way import_purchase_invoices drafts a list row, for
 * tools-dev's expense claims to call.
 *
 * - The draft: the lines' account on the import's generic item, the
 *   seller's series, number and date, the printed VAT as stated; posted, it
 *   is in the VAT list (bảng kê mua vào) with its series and number.
 * - Once only, shared with the import both ways: a claim receipt then an
 *   import of the same list row (existing), and an import then a claim
 *   receipt (duplicate: true, the imported invoice); the same again is the
 *   same; a different figure is CONFLICT.
 * - Refusals by field, nothing saved.
 *
 * Synthetic VND company (TT133). All names, tax codes and figures are made
 * up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool, serialized } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  PurchaseVatInvoiceInput,
  draftPurchaseVatInvoice,
} from '../tools/vatInvoiceImports';
import { dateToISO } from '../money';
import { withDbTransaction } from 'models/dbTransaction';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-vat-receipt-0123456789';
let seq = 0;

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `vat-receipt-${tool}-${++seq}`,
    agentId: 'claims-agent',
    reason: 'vat receipt test',
    ...input,
  });
/** As a caller does: in the write queue, in one transaction. */
const draft = (input: PurchaseVatInvoiceInput) =>
  serialized(() =>
    withDbTransaction(fyo, () =>
      draftPurchaseVatInvoice(fyo, input, {
        agentId: 'claims-agent',
        key: `claim-call-${++seq}`,
      })
    )
  );
const refused = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    return e as Any;
  }
  throw new Error('not refused');
};
const grandTotal = async (name: string) =>
  (
    (
      await fyo.doc.getDoc('PurchaseInvoice', name, {
        skipDocumentCache: true,
      })
    ).grandTotal as { float: number }
  ).float;
const LIST = (rows: string[]) =>
  [
    'DANH SÁCH HÓA ĐƠN',
    'STT,Ký hiệu mẫu số,Ký hiệu hóa đơn,Số hóa đơn,Ngày lập,MST người bán,Tên người bán,Tổng tiền chưa thuế,Tổng tiền thuế,Tổng tiền chiết khấu,Tổng tiền phí,Tổng tiền thanh toán,Đơn vị tiền tệ,Trạng thái hóa đơn,Kết quả kiểm tra hóa đơn',
    ...rows,
  ].join('\n');
const importList = (rows: string[]) =>
  write('import_purchase_invoices', {
    layout: 'vat-list',
    content: LIST(rows),
    account: '642290',
  });
const receipt = (
  extra: Partial<PurchaseVatInvoiceInput> = {}
): PurchaseVatInvoiceInput => ({
  vendor: { taxId: '9900000201', name: 'Công ty Mẫu Văn phòng phẩm' },
  series: '1C26TAA',
  number: '0000123',
  date: '2026-07-03',
  account: '64227',
  lines: [{ rate: '10', net: '300000', vat: '30000' }],
  description: 'Văn phòng phẩm',
  ...extra,
});

test('a receipt drafted: the generic item, its account, series/number/date, stated VAT; posted, it is in the bảng kê', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const out = await draft(receipt());
  t.deepEqual(
    [out.created, out.duplicate, out.submitted, out.lineAccounts],
    [true, false, false, [accountName('64227')]],
    'drafted, on 64227'
  );
  t.deepEqual(
    out.partyCreated,
    { name: 'Công ty Mẫu Văn phòng phẩm', taxId: '9900000201' },
    'the seller created from its tax code and name'
  );
  const doc = (await fyo.db.get('PurchaseInvoice', out.draft.name, [
    'invoiceSeries',
    'invoiceNumber',
    'invoiceDate',
    'grandTotal',
  ])) as Any;
  t.deepEqual(
    [doc.invoiceSeries, doc.invoiceNumber, dateToISO(doc.invoiceDate)].map(
      String
    ),
    ['1C26TAA', '123', '2026-07-03'],
    'series, number (leading zeros dropped, as the import), invoice date'
  );
  t.equal(await grandTotal(out.draft.name), 330000, 'total 330,000');

  const b = await write('request_batch_approval', {
    documents: [out.draft],
  });
  await decideBatch(
    fyo,
    b.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
  t.equal((await write('submit_batch', { batchId: b.batch.id })).posted, 1);
  const list = await read('get_vat_invoice_list', {
    kind: 'purchase',
    fromDate: '2026-07-01',
    toDate: '2026-07-31',
  });
  const row = (list.rows as Any[]).find((r) => r.invoice === out.draft.name);
  t.deepEqual(
    [
      row?.invoiceSeries,
      row?.invoiceNumber,
      row?.invoiceDate,
      row?.taxId,
      row?.rate,
      Number(row?.net),
      Number(row?.vat),
    ],
    ['1C26TAA', '123', '2026-07-03', '9900000201', '10', 300000, 30000],
    'in the bảng kê mua vào with its series, number, tax code, net and VAT'
  );
});

test('a claim receipt, then an import of the same row: existing, not twice', async (t) => {
  const before = await fyo.db.count('PurchaseInvoice');
  const out = await importList([
    '1,1,C26TAA,123,03/07/2026,9900000201,Công ty Mẫu Văn phòng phẩm,300000,30000,0,0,330000,VND,Hóa đơn mới,Tổng cục thuế đã nhận không mã',
  ]);
  t.deepEqual(
    [out.created, out.existing, out.conflicts.length],
    [0, 1, 0],
    'the import finds it'
  );
  t.equal(await fyo.db.count('PurchaseInvoice'), before, 'nothing new');
});

test('an import, then a claim receipt of it: duplicate, the imported invoice', async (t) => {
  const imp = await importList([
    '1,1,C26TBB,456,05/07/2026,9900000202,Công ty Mẫu Taxi,100000,8000,0,0,108000,VND,Hóa đơn mới,Tổng cục thuế đã nhận không mã',
  ]);
  t.equal(imp.created, 1, 'imported');
  const name = imp.documents[0].name as string;
  const claim = await draft(
    receipt({
      vendor: { taxId: '9900000202' },
      series: '1C26TBB',
      number: '456',
      date: '2026-07-05',
      lines: [{ rate: '8', net: '100000', vat: '8000' }],
    })
  );
  t.deepEqual(
    [claim.draft.name, claim.created, claim.duplicate, claim.lineAccounts],
    [name, false, true, [accountName('642290')]],
    'the imported draft, with its own account (642290), not the claim’s'
  );
  const again = await draft(
    receipt({
      vendor: { taxId: '9900000202' },
      series: '1c26tbb',
      number: '0456',
      date: '2026-07-05',
      lines: [{ rate: '8', net: '100000', vat: '8000' }],
    })
  );
  t.deepEqual(
    [again.draft.name, again.duplicate],
    [name, true],
    'series in lower case and the number with a leading zero: the same invoice'
  );
  const differs = await refused(() =>
    draft(
      receipt({
        vendor: { taxId: '9900000202' },
        series: '1C26TBB',
        number: '456',
        date: '2026-07-05',
        lines: [{ rate: '8', net: '100000', vat: '8001' }],
      })
    )
  );
  t.deepEqual(
    [differs.code, differs.details?.document],
    ['CONFLICT', name],
    `another figure for it: CONFLICT (${String(differs.message)})`
  );
});

test('refusals by field; nothing saved', async (t) => {
  const before = await fyo.db.count('PurchaseInvoice');
  const parties = await fyo.db.count('Party');
  const cases: [string, Partial<PurchaseVatInvoiceInput>, string, string?][] = [
    ['a group account', { number: '901', account: '642' }, 'account'],
    [
      'an unknown rate',
      { number: '902', lines: [{ rate: '7', net: '1000', vat: '70' }] },
      'lines[0].rate',
    ],
    [
      'VAT outside the core’s bound',
      { number: '903', lines: [{ rate: '10', net: '300000', vat: '30005' }] },
      'lines',
      'STATED_VAT_OUT_OF_BOUNDS',
    ],
    [
      'an unknown seller, createParty false',
      { number: '904', vendor: { taxId: '9900000299' }, createParty: false },
      'vendor',
    ],
    ['no date', { number: '905', date: '03/07/2026' }, 'date'],
  ];
  for (const [what, extra, field, coreCode] of cases) {
    const e = await refused(() => draft(receipt(extra)));
    t.deepEqual(
      [e.code, e.details?.field, ...(coreCode ? [e.details?.coreCode] : [])],
      ['VALIDATION_ERROR', field, ...(coreCode ? [coreCode] : [])],
      `${what}: ${String(e.message)}`
    );
  }
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Khách Có MST',
      role: 'Customer',
      taxId: '9900000203',
      defaultAccount: accountName('131'),
    })
    .sync();
  const role = await refused(() =>
    draft(receipt({ number: '906', vendor: { taxId: '9900000203' } }))
  );
  t.deepEqual(
    [role.code, role.details?.field],
    ['VALIDATION_ERROR', 'vendor'],
    `a Customer's tax code: refused (${String(role.message)})`
  );
  t.equal(await fyo.db.count('PurchaseInvoice'), before, 'no invoice saved');
  t.equal(await fyo.db.count('Party'), parties + 1, 'no party but mine');
});

test('one line per printed line: two lines at 10% within the bound', async (t) => {
  const out = await draft(
    receipt({
      number: '777',
      lines: [
        { rate: '10', net: '15005', vat: '1501', description: 'Bút' },
        { rate: '10', net: '25005', vat: '2501', description: 'Giấy' },
      ],
    })
  );
  const items = (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
    fields: ['description', 'amount'],
    filters: { parent: out.draft.name },
    orderBy: 'idx',
    order: 'asc',
  })) as Any[];
  t.deepEqual(
    items.map((i) => [i.description, Number(i.amount)]),
    [
      ['Bút', 15005],
      ['Giấy', 25005],
    ],
    'booked line by line'
  );
  const total = await grandTotal(out.draft.name);
  t.equal(total, 15005 + 25005 + 1501 + 2501, 'the printed VAT, as stated');
});

test('verifier-2 r68: a posted invoice cancelled, then the receipt again: CONFLICT, cancelled; a discarded draft drafts anew', async (t) => {
  const human = {
    decision: 'approve' as const,
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'checked',
  };
  const first = await draft(receipt({ number: '555' }));
  const b = await write('request_batch_approval', { documents: [first.draft] });
  await decideBatch(fyo, b.batch.id, human, TOKEN);
  await write('submit_batch', { batchId: b.batch.id });
  const c = await write('request_approval', {
    schemaName: 'PurchaseInvoice',
    name: first.draft.name,
    action: 'cancel',
  });
  await decideApproval(fyo, c.approval.id, human, TOKEN);
  await write('cancel_document', {
    schemaName: 'PurchaseInvoice',
    name: first.draft.name,
  });
  const again = await refused(() => draft(receipt({ number: '555' })));
  t.deepEqual(
    [again.code, again.details?.cancelled, again.details?.document],
    ['CONFLICT', true, first.draft.name],
    `the cancelled invoice: refused, saying so, never a duplicate (${String(
      again.message
    )})`
  );

  const drafted = await draft(receipt({ number: '556' }));
  await write('discard_draft', {
    schemaName: 'PurchaseInvoice',
    name: drafted.draft.name,
  });
  const anew = await draft(receipt({ number: '556' }));
  t.deepEqual(
    [anew.created, anew.duplicate, anew.draft.name !== drafted.draft.name],
    [true, false, true],
    'a discarded draft: the receipt drafts anew'
  );
});

test('verifier-2 r68 note 1: an account a purchase line never posts to is refused', async (t) => {
  for (const code of ['1111', '131', '5111']) {
    const e = await refused(() =>
      draft(receipt({ number: `6${code}`, account: code }))
    );
    t.deepEqual(
      [e.code, e.details?.field],
      ['VALIDATION_ERROR', 'account'],
      `${code}: ${String(e.message)}`
    );
  }
});

closeTestFyo(fyo, __filename);
