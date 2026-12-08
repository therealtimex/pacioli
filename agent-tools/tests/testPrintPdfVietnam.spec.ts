/**
 * A PDF in Vietnamese (#6, lead tools-task r5): a synthetic VND company
 * (TT133) whose party, item and address carry ơ, ư and ạ. The bundled Noto
 * Sans has every glyph, so it prints without a data-folder font, with the
 * posted values and the VAT template's tax.
 */
import { PDFDocument } from 'pdf-lib';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { handleViewRequest } from '../viewHttp';
import { invokeAgentTool } from '../invoke';
import { getPdfEngine } from '../print/pdfEngine';
import { printModel } from '../print/printModel';
import { printSelfCheck } from '../print/selfCheck';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-printvn-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, subAccounts: true });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const who = { agentId: 'print-agent', reason: 'in tiếng Việt' };
let seq = 0;
const k = (label: string) => `printvn-${label}-${++seq}`;
const run = async (
  tool: string,
  input: Record<string, unknown>
): Promise<Any> => (await invokeAgentTool(fyo, tool, input)).result;

async function post(schemaName: string, name: string) {
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName,
    name,
  });
  const out = await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.approval.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'đã kiểm tra',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  return run('submit_document', {
    idempotencyKey: k('s'),
    ...who,
    schemaName,
    name,
  });
}

const PARTY = 'Công ty Cổ phần Thử Nghiệm Phương Bạch';
const ITEM = 'Dịch vụ tư vấn hợp đồng';

test('setup: a Vietnamese party with an address, a service', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await run('create_party', {
    idempotencyKey: k('p'),
    ...who,
    name: PARTY,
    role: 'Customer',
  });
  // TT133 has no "Debtors": the party's receivable is 131 (synthetic setup).
  const party = await fyo.doc.getDoc('Party', PARTY);
  await party.setAndSync({
    defaultAccount: (await getAccountByCode(fyo, '131'))!.name,
  });
  await run('set_party_contact', {
    idempotencyKey: k('c'),
    ...who,
    party: PARTY,
    address: {
      addressLine1: 'Số 1 Đường Thử Nghiệm',
      city: 'Phường Mẫu, Quận Một',
      state: 'Hồ Chí Minh',
      postalCode: '700000',
      country: 'Vietnam',
    },
  });
  await run('create_item', {
    idempotencyKey: k('i'),
    ...who,
    name: ITEM,
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    tax: null,
    rate: '1000000',
  });
  t.pass('ready');
});

test('a posted Vietnamese invoice prints with the bundled font', async (t) => {
  const d = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: PARTY,
    date: '2026-03-02',
    items: [{ item: ITEM, quantity: 3, rate: '1250000', tax: 'VAT-10-OUT' }],
  });
  await post('SalesInvoice', d.name);
  const model = await printModel(fyo, 'SalesInvoice', d.name);
  const out = await getPdfEngine().render(model, { fontDirs: [] });
  t.deepEqual(
    out.fonts,
    ['NotoSans-Regular.ttf', 'NotoSans-Bold.ttf'],
    'the bundled fonts only'
  );
  const shown = out.texts.join('\n');
  for (const s of [
    PARTY,
    ITEM,
    'Số 1 Đường Thử Nghiệm',
    'Công ty TNHH Mẫu Thử',
  ]) {
    t.ok(shown.includes(s), `shows "${s}"`);
  }
  for (const ch of ['ơ', 'ư', 'ạ']) t.ok(shown.includes(ch), `draws ${ch}`);
  // The model keeps the stored strings; the PDF prints them grouped the
  // Vietnamese way, without decimals for VND (lead tools-task r7).
  t.deepEqual(
    [model.totals!.netTotal, model.totals!.grandTotal, model.taxes[0].amount],
    ['3750000.00', '4125000.00', '375000.00'],
    'the model: stored values'
  );
  t.deepEqual(model.numberStyle, { locale: 'vi-VN', decimals: 0 });
  for (const shown of ['3.750.000', '4.125.000', '375.000', '1.250.000']) {
    t.ok(out.texts.includes(shown), `the PDF: ${shown}`);
  }
  t.notOk(out.texts.includes('3750000.00'), 'not the raw string');
  t.equal(model.currency, 'VND');
  t.notOk(out.texts.includes('DRAFT'), 'posted: no watermark');

  const pdf = await PDFDocument.load(out.bytes);
  t.equal(pdf.getPageCount(), out.pages, 'a valid PDF with its pages');
  t.equal(pdf.getTitle(), `Sales Invoice ${d.name}`);
  t.end();
});

test('#59: labels in the company language (vi), English or Polish when asked', async (t) => {
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Khách hàng Có Hạn',
      role: 'Customer',
      paymentTermDays: 30,
      // TT133 has no "Debtors": its receivable is 131.
      defaultAccount: (await getAccountByCode(fyo, '131'))!.name,
    })
    .sync();
  const d = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si59'),
    ...who,
    party: 'Khách hàng Có Hạn',
    date: '2026-03-05',
    items: [{ item: ITEM, quantity: 1, rate: '1000000', tax: null }],
  });
  const vi = await run('print_document', {
    schemaName: 'SalesInvoice',
    name: d.name,
  });
  const facts = (texts: string[], from: string) =>
    texts.slice(texts.indexOf(from), texts.indexOf(from) + 4);
  t.equal(vi.print.language, 'vi', "the company's language by default");
  const viTexts = (await getPdfEngine().render(vi.print, { fontDirs: [] }))
    .texts;
  t.deepEqual(
    facts(viTexts, 'Ngày: 2026-03-05'),
    [
      'Ngày: 2026-03-05',
      'Hạn thanh toán: 2026-04-04',
      'Trạng thái: Nháp',
      'Tiền tệ: VND',
    ],
    'the facts in Vietnamese, the due date under the date'
  );
  for (const s of [
    'Hóa đơn bán hàng',
    'Đơn vị',
    'Khách hàng',
    'Hàng hóa, dịch vụ',
    'SL',
    'Đơn giá',
    'Thành tiền',
    'Cộng tiền hàng',
    'Tổng cộng (VND)',
    'BẢN NHÁP',
  ])
    t.ok(viTexts.includes(s), `vi: ${s}`);
  t.notOk(
    viTexts.some((x) => /^(Date|Due|Status|Currency): /.test(x)) ||
      viTexts.includes('DRAFT') ||
      viTexts.includes('Item'),
    'no English label'
  );

  const en = await run('print_document', {
    schemaName: 'SalesInvoice',
    name: d.name,
    language: 'en',
  });
  const enTexts = (await getPdfEngine().render(en.print, { fontDirs: [] }))
    .texts;
  t.deepEqual(
    facts(enTexts, 'Date: 2026-03-05'),
    ['Date: 2026-03-05', 'Due: 2026-04-04', 'Status: Draft', 'Currency: VND'],
    'English when asked'
  );
  for (const s of [
    'Sales Invoice',
    'Bill to',
    'Item',
    'Grand total (VND)',
    'DRAFT',
  ])
    t.ok(enTexts.includes(s), `en: ${s}`);
  const pl = await run('print_document', {
    schemaName: 'SalesInvoice',
    name: d.name,
    language: 'pl',
  });
  // 91b v4 (lead, from Product/UX): a VN company's tax id is "MST" in vi,
  // and the print language's word with MST in brackets in en and pl.
  t.deepEqual(
    [vi.print.taxIdLabel, en.print.taxIdLabel, pl.print.taxIdLabel],
    ['MST', 'Tax code (MST)', 'Numer podatkowy (MST)'],
    'a VN company: MST, Tax code (MST), Numer podatkowy (MST)'
  );
  const plTexts = (await getPdfEngine().render(pl.print, { fontDirs: [] }))
    .texts;
  for (const s of [
    'Faktura sprzedaży',
    'Termin płatności: 2026-04-04',
    'Nabywca',
    'SZKIC',
  ])
    t.ok(plTexts.includes(s), `pl: ${s}`);

  // A print without a due date: no due line, in either language.
  const posted = (
    (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['name'],
      filters: { submitted: true, party: PARTY },
      limit: 1,
    })) as { name: string }[]
  )[0].name;
  for (const language of ['vi', 'en'] as const) {
    const out = await run('print_document', {
      schemaName: 'SalesInvoice',
      name: posted,
      language,
    });
    const texts = (await getPdfEngine().render(out.print, { fontDirs: [] }))
      .texts;
    const first = language === 'vi' ? 'Ngày: 2026-03-02' : 'Date: 2026-03-02';
    const at = texts.indexOf(first);
    t.deepEqual(
      texts.slice(at, at + 3),
      language === 'vi'
        ? ['Ngày: 2026-03-02', 'Trạng thái: Đã ghi sổ', 'Tiền tệ: VND']
        : ['Date: 2026-03-02', 'Status: Posted', 'Currency: VND'],
      `${language}: date, status, currency`
    );
    t.notOk(
      texts.some((x) => /^(Due|Hạn thanh toán): /.test(x)),
      `${language}: no due date, no due line`
    );
  }

  // The view: ?language=en.
  const view = await handleViewRequest(
    {
      method: 'GET',
      route: 'print' as never,
      params: { schemaName: 'SalesInvoice', name: d.name },
      query: { language: 'en' },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  t.deepEqual(
    [view.status, (view.payload as Any).print.print.language],
    [200, 'en'],
    'GET /api/view/print/…?language=en'
  );
  t.end();
});

test('the self-check a built app runs (plugin/build.mjs)', async (t) => {
  const r = await printSelfCheck();
  t.deepEqual(r.fonts, ['NotoSans-Regular.ttf', 'NotoSans-Bold.ttf']);
  t.ok(r.bytes > 0 && r.pages === 1, 'a one-page PDF');
  t.end();
});

closeTestFyo(fyo, __filename);
