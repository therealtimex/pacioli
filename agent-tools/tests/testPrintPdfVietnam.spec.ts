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

test('the self-check a built app runs (plugin/build.mjs)', async (t) => {
  const r = await printSelfCheck();
  t.deepEqual(r.fonts, ['NotoSans-Regular.ttf', 'NotoSans-Bold.ttf']);
  t.ok(r.bytes > 0 && r.pages === 1, 'a one-page PDF');
  t.end();
});

closeTestFyo(fyo, __filename);
