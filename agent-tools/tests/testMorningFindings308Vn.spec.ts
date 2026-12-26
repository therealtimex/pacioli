/**
 * Issue 308, a Vietnamese company: the bill that is the same by its e-invoice
 * key, the VAT return's period, and what the bank shows of two payments.
 *
 * Synthetic VND company. All names, tax codes and figures are made up (rule 9).
 */
import { withDbTransaction } from 'models/dbTransaction';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { decideApproval } from '../approvals';
import { invokeAgentTool, serialized } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setSourcesDir } from '../sources/store';
import { setTaxFilingFrequency } from '../taxFilingFrequency';
import {
  draftPurchaseVatInvoice,
  PurchaseVatInvoiceInput,
} from '../tools/vatInvoiceImports';
import { setupVnTestFyo } from './vnFixture';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return */
type Any = any;
const TOKEN = 'test-approver-token-308-vn';
const PI = 'PurchaseInvoice';
const HUMAN = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
pinClock('2026-07-20T08:30:00+07:00');
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;

setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const write = async (tool: string, input: Record<string, unknown> = {}) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `t308vn-${tool}-${++seq}`,
      agentId: 't308vn-agent',
      reason: '308 test',
      ...input,
    })
  ).result as Any;
const draft = async (extra: Partial<PurchaseVatInvoiceInput> = {}) =>
  (
    (await serialized(() =>
      withDbTransaction(fyo, () =>
        draftPurchaseVatInvoice(
          fyo,
          {
            vendor: { taxId: '9900000301', name: 'Công ty Mẫu Thiết bị' },
            series: '1C26TPA',
            number: '123',
            date: '2026-07-03',
            account: '64227',
            lines: [{ rate: '10', net: '1000000', vat: '100000' }],
            description: 'Thiết bị văn phòng',
            ...extra,
          },
          { agentId: 't308vn-agent', key: `t308vn-claim-${++seq}` }
        )
      )
    )) as Any
  ).draft.name as string;
async function post(name: string) {
  const req = await write('request_approval', { schemaName: PI, name });
  await decideApproval(
    fyo,
    req.approval.id,
    { decision: 'approve', ...HUMAN },
    TOKEN
  );
  await write('submit_document', { schemaName: PI, name });
}
/** The same e-invoice twice, as books older than the once-only check have it. */
async function twice(number: string, date: string, net: string) {
  const lines = [{ rate: '10', net, vat: String(Number(net) / 10) }];
  const a = await draft({ number, date, lines } as Any);
  const b = await draft({ number: `9${number}`, date, lines } as Any);
  await fyo.db.update(PI, { name: b, invoiceNumber: number });
  await post(a);
  await post(b);
  return [a, b];
}

test('in Vietnamese: the proposal, and the accountant first once the period is over', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await fyo.db.update('SystemSettings', {
    tellOwner: '{"what":"paidTwice","language":"vi"}',
  } as Any);
  const [a, b] = await twice('123', '2026-07-03', '1000000');
  let r = await write('take_new_findings');
  const said = `Hóa đơn 1C26TPA 123 ngày 03/07/2026 của Công ty Mẫu Thiết bị, 1.100.000 VND, được ghi sổ hai lần: ${a} và ${b}. ${b} được nhập sau, chưa có thanh toán hay hàng hóa gắn với bản này. Tôi gửi yêu cầu để bạn duyệt hủy nhé?`;
  t.equal(
    r.message,
    `${said}\nXem tất cả: Khóa sổ cuối kỳ, Phát hiện kiểm soát.`,
    'July isn’t over'
  );
  t.deepEqual(r.proposal, { action: 'cancel', schemaName: PI, name: b });

  // Not confirmed; in August the same one, and nothing is saved on how often.
  pinClock('2026-08-03T08:30:00+07:00');
  r = await write('take_new_findings');
  t.equal(
    r.message.split('\n')[0],
    `${said} Nếu tờ khai thuế GTGT của tháng 07/2026 đã nộp, hãy hỏi kế toán trước khi hủy.`,
    'July is over'
  );
  t.match(
    r.message,
    /Có thể bạn đã nhận một phần nội dung này ngày 20\/07\/2026\./
  );

  await setTaxFilingFrequency(
    fyo,
    { stretches: [{ from: '2026-01', months: 3 }] },
    HUMAN
  );
  pinClock('2026-08-04T08:30:00+07:00');
  r = await write('take_new_findings');
  t.equal(r.message.split('\n')[0], said, 'the quarter isn’t');
  pinClock('2026-10-01T08:30:00+07:00');
  r = await write('take_new_findings');
  t.ok(
    r.message.includes('Nếu tờ khai thuế GTGT của quý 3/2026 đã nộp'),
    'nor the message without the quarter'
  );
  await write('confirm_owner_told', { report: r.report });
});

test('a copy with the tax that the first lacks: a question', async (t) => {
  pinClock('2026-10-02T08:30:00+07:00');
  const a = await draft({ number: '200', date: '2026-10-01' });
  const b = await draft({ number: '9200', date: '2026-10-01' });
  await fyo.db.update(PI, { name: b, invoiceNumber: '200' });
  for (const { name } of (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
    fields: ['name'],
    filters: { parent: a },
  })) as { name: string }[])
    await fyo.db.update('PurchaseInvoiceItem', { name, tax: null } as Any);
  const r = await write('take_new_findings');
  t.equal(r.proposal, null);
  t.ok(
    r.message.includes(`Chỉ bản nháp ${b} có thuế. Nên giữ lại bản nào?`),
    r.message
  );
});

test('posted, and only the later one has the file: the return before either', async (t) => {
  setSourcesDir(fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-308vn-')));
  pinClock('2026-10-05T08:30:00+07:00');
  await setTaxFilingFrequency(
    fyo,
    { stretches: [{ from: '2026-01', months: 1 }] },
    HUMAN
  );
  const lines = [{ rate: '10', net: '3000000', vat: '300000' }];
  const a = await draft({ number: '300', date: '2026-09-10', lines } as Any);
  const b = await draft({ number: '9300', date: '2026-09-10', lines } as Any);
  const file = await PDFDocument.create();
  file.addPage([200, 200]);
  await write('attach_source', {
    schemaName: PI,
    name: b,
    fileName: 'bill.pdf',
    mediaType: 'application/pdf',
    contentBase64: Buffer.from(await file.save()).toString('base64'),
  });
  await post(a);
  await post(b);
  await fyo.db.update(PI, { name: b, invoiceNumber: '300' });
  const r = await write('take_new_findings');
  t.equal(r.proposal, null);
  t.ok(
    r.message.includes(
      `${b} được nhập sau, nhưng chỉ bản này có tệp hóa đơn này. Nên giữ lại bản nào? Nếu tờ khai thuế GTGT của tháng 09/2026 đã nộp, hãy hỏi kế toán trước khi hủy một trong hai bản.`
    ),
    r.message
  );
});

test('teardown', async () => {
  setSourcesDir(null);
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
});
