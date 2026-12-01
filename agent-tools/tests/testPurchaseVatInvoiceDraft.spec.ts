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

const human = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
/** Post an invoice through a batch, then cancel it (a Human's). */
async function postThenCancel(name: string, schemaName = 'PurchaseInvoice') {
  const b = await write('request_batch_approval', {
    documents: [{ schemaName, name }],
  });
  await decideBatch(fyo, b.batch.id, human, TOKEN);
  await write('submit_batch', { batchId: b.batch.id });
  const c = await write('request_approval', {
    schemaName,
    name,
    action: 'cancel',
  });
  await decideApproval(fyo, c.approval.id, human, TOKEN);
  await write('cancel_document', { schemaName, name });
}
const live = async (series: string, number: string) =>
  (
    (await fyo.db.getAllRaw('PurchaseInvoice', {
      fields: ['name', 'cancelled'],
      filters: { invoiceSeries: series, invoiceNumber: number },
    })) as Any[]
  )
    .filter((r) => !Number(r.cancelled))
    .map((r) => r.name as string);

test('lead r65: a receipt posted and cancelled, then the receipt again: drafted anew, naming the cancelled one; a discarded draft drafts anew', async (t) => {
  const first = await draft(receipt({ number: '555' }));
  await postThenCancel(first.draft.name);
  const again = await draft(receipt({ number: '555' }));
  t.deepEqual(
    [
      again.created,
      again.duplicate,
      again.replacesCancelled,
      again.draft.name !== first.draft.name,
    ],
    [true, false, first.draft.name, true],
    're-entered: a new draft, replacesCancelled names the cancelled invoice'
  );
  const twice = await draft(receipt({ number: '555' }));
  t.deepEqual(
    [twice.draft.name, twice.duplicate, twice.replacesCancelled],
    [again.draft.name, true, null],
    'the same again: the live re-entered draft, a duplicate'
  );

  const drafted = await draft(receipt({ number: '556' }));
  await write('discard_draft', {
    schemaName: 'PurchaseInvoice',
    name: drafted.draft.name,
  });
  const anew = await draft(receipt({ number: '556' }));
  t.deepEqual(
    [anew.created, anew.duplicate, anew.replacesCancelled],
    [true, false, null],
    'a discarded draft: the receipt drafts anew (nothing cancelled to name)'
  );
});

test('lead r65: import, cancel, import again drafts anew; import, cancel, then a receipt; the bảng kê lists only the live one', async (t) => {
  const row = (number: string, vat = '8000') =>
    `1,1,C26TCC,${number},10/07/2026,9900000202,Công ty Mẫu Taxi,100000,${vat},0,0,${
      100000 + Number(vat)
    },VND,Hóa đơn mới,Tổng cục thuế đã nhận không mã`;
  const first = await importList([row('801')]);
  const old = first.documents[0].name as string;
  await postThenCancel(old);
  const again = await importList([row('801')]);
  t.deepEqual(
    [
      again.created,
      again.existing,
      again.documents[0].replacesCancelled,
      again.documents[0].name !== old,
    ],
    [1, 0, old, true],
    'the import drafts it again, its row naming the cancelled invoice'
  );
  const reimport = await importList([row('801')]);
  t.deepEqual(
    [reimport.created, reimport.existing],
    [0, 1],
    'and once only holds for the live one'
  );

  const second = await importList([row('802')]);
  const old2 = second.documents[0].name as string;
  await postThenCancel(old2);
  const claim = await draft(
    receipt({
      vendor: { taxId: '9900000202' },
      series: '1C26TCC',
      number: '802',
      date: '2026-07-10',
      lines: [{ rate: '8', net: '100000', vat: '8000' }],
    })
  );
  t.deepEqual(
    [claim.created, claim.replacesCancelled],
    [true, old2],
    'an imported invoice cancelled: a receipt of it drafts anew, naming it'
  );

  // The re-entered 801 posted: the bảng kê has it once, not the cancelled one.
  const b = await write('request_batch_approval', {
    documents: [
      { schemaName: 'PurchaseInvoice', name: again.documents[0].name },
    ],
  });
  await decideBatch(fyo, b.batch.id, human, TOKEN);
  await write('submit_batch', { batchId: b.batch.id });
  const list = await read('get_vat_invoice_list', {
    kind: 'purchase',
    fromDate: '2026-07-01',
    toDate: '2026-07-31',
  });
  const rows801 = (list.rows as Any[]).filter(
    (r) => r.invoiceSeries === '1C26TCC' && r.invoiceNumber === '801'
  );
  t.deepEqual(
    rows801.map((r) => r.invoice),
    [again.documents[0].name],
    'the bảng kê lists the live 801 only'
  );
  t.deepEqual(
    await live('1C26TCC', '801'),
    [again.documents[0].name],
    'one live 801 in the books'
  );
});

test('verifier-2 r74 note 1: the index path, a cancelled invoice with no import record (as one entered by hand), is named too', async (t) => {
  const first = await draft(receipt({ series: '1C26IDX', number: '900' }));
  const records = (await fyo.db.getAllRaw('AgentImportRecord', {
    fields: ['name'],
    filters: { referenceName: first.draft.name },
  })) as { name: string }[];
  t.equal(records.length, 1, 'the receipt left one import record');
  await fyo.db.delete('AgentImportRecord', records[0].name);
  await postThenCancel(first.draft.name);
  const again = await draft(receipt({ series: '1C26IDX', number: '900' }));
  t.deepEqual(
    [
      again.created,
      again.duplicate,
      again.replacesCancelled,
      again.draft.name !== first.draft.name,
    ],
    [true, false, first.draft.name, true],
    'no record: found in the books, drafted anew, naming the cancelled invoice'
  );
});

test('verifier-2 r74 note 2: the sales gate, a cancelled sales invoice still blocks its row', async (t) => {
  const sales = () =>
    write('import_sales_invoices', {
      layout: 'vat-list',
      content:
        'Ký hiệu HĐ,Số HĐ,Ngày,Mã số thuế người mua,Tên người mua,Giá trị chưa có thuế,Thuế suất,Thuế GTGT\n' +
        '1C26TSG,31,2026-07-14,9900000203,Công ty Khách hàng Mẫu C,200000,10%,20000\n',
      account: '5113-05',
    });
  const first = await sales();
  t.equal(first.created, 1, 'the sales row drafted');
  const name = first.documents[0].name as string;
  await postThenCancel(name, 'SalesInvoice');
  const again = await sales();
  t.deepEqual(
    [
      again.created,
      again.existing,
      again.documents[0].name,
      again.documents[0].replacesCancelled ?? null,
    ],
    [0, 1, name, null],
    'cancelled, the sales row is still existing: lead r65 is for seller invoices'
  );
});

test('lead r65: a draft or a posted invoice under the key still blocks', async (t) => {
  const drafted = await draft(receipt({ number: '901' }));
  const dup = await draft(receipt({ number: '901' }));
  t.deepEqual(
    [dup.draft.name, dup.duplicate, dup.replacesCancelled],
    [drafted.draft.name, true, null],
    'a draft: duplicate'
  );
  const b = await write('request_batch_approval', {
    documents: [drafted.draft],
  });
  await decideBatch(fyo, b.batch.id, human, TOKEN);
  await write('submit_batch', { batchId: b.batch.id });
  const posted = await draft(receipt({ number: '901' }));
  t.deepEqual(
    [posted.draft.name, posted.duplicate, posted.submitted],
    [drafted.draft.name, true, true],
    'posted: still the same invoice, a duplicate'
  );
  const differs = await refused(() =>
    draft(
      receipt({
        number: '901',
        lines: [{ rate: '10', net: '300000', vat: '30001' }],
      })
    )
  );
  t.equal(differs.code, 'CONFLICT', 'other figures for a posted one: CONFLICT');
});

test('verifier-2 r68 note 1, r70 notes 1-2: accounts a purchase line never posts to are refused, in plain words', async (t) => {
  const words: Record<string, RegExp> = {
    '1111': /is an asset account \(Cash\)/,
    '131': /is an asset account \(Receivable\)/,
    '5111': /is an income account/,
    '3388-05': /is a liability account/,
    '4111': /is an equity account/,
  };
  for (const [code, said] of Object.entries(words)) {
    const e = await refused(() =>
      draft(receipt({ number: `6${code.replace('-', '')}`, account: code }))
    );
    t.deepEqual(
      [e.code, e.details?.field, said.test(e.message)],
      ['VALIDATION_ERROR', 'account', true],
      `${code}: ${String(e.message)}`
    );
  }
  const stock = await draft(receipt({ number: '61561', account: '1561' }));
  t.equal(stock.created, true, '1561 (stock): drafted');
});

closeTestFyo(fyo, __filename);
