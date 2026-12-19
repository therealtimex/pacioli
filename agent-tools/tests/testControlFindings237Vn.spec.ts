/**
 * Issue 237 round 1, company V (Vietnam, TT133): DUPLICATE_BILL by the
 * e-invoice key (the seller's tax code + the series as the once-only check
 * compares it + the number, leading zeros dropped).
 *
 * The once-only check (#44, #240) keeps a new import or claim from drafting
 * the same e-invoice twice, so the duplicate here is legacy data: a bill
 * stored before that check, series "1c26tpa" and number "0000123", written
 * by a helper. The control finds it beside the bill drafted the normal way
 * (series 1C26TPA, number 123); the same series and number from another
 * seller is no match. Bills that can't match exactly are counted by reason
 * (no series or number; a supplier with no tax code). Reasons in Vietnamese.
 *
 * Synthetic VND company. All names, tax codes and figures are made up
 * (shared rule 9).
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { withDbTransaction } from 'models/dbTransaction';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool, serialized } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  PurchaseVatInvoiceInput,
  draftPurchaseVatInvoice,
} from '../tools/vatInvoiceImports';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-237-control-findings-vn';
const PI = 'PurchaseInvoice';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;

setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `t237vn-${tool}-${++seq}`,
    agentId: 't237vn-agent',
    reason: '237 test',
    ...input,
  });
const draft = async (extra: Partial<PurchaseVatInvoiceInput>) =>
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
          { agentId: 't237vn-agent', key: `t237vn-claim-${++seq}` }
        )
      )
    )) as Any
  ).draft.name as string;
const log = (extra: Record<string, unknown> = {}) =>
  read('get_control_findings', {
    fromDate: '2026-07-01',
    toDate: '2026-07-31',
    ...extra,
  });
const names = (f: Any) => f.subject.map((s: Any) => s.name);

let x = '';
let legacy = '';

test('the e-invoice key: a legacy "1c26tpa" / "0000123" bill and the same e-invoice drafted as 1C26TPA / 123', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  x = await draft({});
  t.deepEqual((await log()).findings, [], 'one bill: no finding');
  legacy = await draft({ number: '0000777', date: '2026-07-10' });
  // Stored before the once-only check: written as it was typed then.
  await fyo.db.update(PI, {
    name: legacy,
    invoiceSeries: '1c26tpa',
    invoiceNumber: '0000123',
  });
  const out = await log();
  t.deepEqual(
    out.findings.map((f: Any) => [
      f.rule,
      f.strength,
      names(f),
      f.facts.matchedBy,
      f.facts.keys,
    ]),
    [
      [
        'DUPLICATE_BILL',
        'exact',
        [x, legacy].sort(),
        ['einvoice'],
        ['einvoice:9900000301|C26TPA|123'],
      ],
    ],
    'one exact finding: the seller’s tax code, the series (1C26TPA, 1c26tpa: C26TPA) and the number (0000123: 123)'
  );
  t.match(
    out.findings[0].reason.vi,
    /có vẻ là cùng một hóa đơn: cùng hóa đơn điện tử \(mã số thuế người bán, ký hiệu và số hóa đơn\)\.$/,
    'the reason in Vietnamese'
  );
  t.match(
    out.findings[0].reason.en,
    /look like the same bill: the same e-invoice \(seller's tax code, series and number\)\.$/,
    'and in English'
  );
  t.end();
});

test('the same series and number from another seller: no match', async (t) => {
  const other = await draft({
    vendor: { taxId: '9900000302', name: 'Công ty Mẫu Khác' },
    lines: [{ rate: '10', net: '2000000', vat: '200000' }],
  });
  const out = await log();
  t.deepEqual(
    out.findings.map(names),
    [[x, legacy].sort()],
    `${other} is in no finding`
  );
  t.end();
});

test('the approval view of the drafted bill warns; nothing is refused', async (t) => {
  const req = await write('request_approval', { schemaName: PI, name: x });
  const view = (
    (await handleApprovalsRequest(
      {
        method: 'GET',
        id: req.approval.id,
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    )) as Any
  ).payload.approval;
  t.deepEqual(
    view.controlFindings?.map((f: Any) => [f.strength, f.others, f.matchedBy]),
    [['exact', [legacy], ['einvoice']]],
    'the finding beside the approval'
  );
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
  await write('submit_document', { schemaName: PI, name: x });
  t.equal(
    ((await fyo.db.get(PI, x, ['submitted'])) as Any).submitted,
    true,
    'it posts'
  );
  t.end();
});

test('a bill with an e-invoice key is never matched by the supplier’s bill number', async (t) => {
  const one = await draft({
    number: '301',
    date: '2026-07-01',
    lines: [{ rate: '10', net: '5000000', vat: '500000' }],
  });
  const two = await draft({
    number: '302',
    date: '2026-07-20',
    lines: [{ rate: '10', net: '6000000', vat: '600000' }],
  });
  for (const n of [one, two])
    await fyo.db.update(PI, { name: n, supplierReference: 'HD-9' });
  const out = await log();
  t.notOk(
    out.findings.some((f: Any) => names(f).includes(one)),
    'the same typed number "HD-9", other e-invoices: no finding (the e-invoice is the key)'
  );
  for (const n of [one, two])
    await write('discard_draft', { schemaName: PI, name: n });
  t.end();
});

test('likely by the seller’s invoice date, not the posting date', async (t) => {
  const net = { lines: [{ rate: '10', net: '5000000', vat: '500000' }] };
  const one = await draft({ number: '701', date: '2026-08-03', ...net });
  const two = await draft({ number: '702', date: '2026-08-05', ...net });
  // Booked 17 days after the first; the seller dated it 2 days after.
  await fyo.db.update(PI, { name: two, date: '2026-08-20' });
  const aug = await read('get_control_findings', {
    fromDate: '2026-08-01',
    toDate: '2026-08-31',
  });
  t.deepEqual(
    aug.findings.map((f: Any) => [f.strength, names(f), f.facts.days]),
    [['likely', [one, two].sort(), 2]],
    'two different e-invoices of one total, 2 days apart by the seller: likely'
  );
  for (const n of [one, two])
    await write('discard_draft', { schemaName: PI, name: n });
  t.end();
});

test('cannotCheck: a bill with no number, a supplier with no tax code', async (t) => {
  const noNumber = await draft({
    number: '555',
    lines: [{ rate: '10', net: '3000000', vat: '300000' }],
  });
  await fyo.db.update(PI, { name: noNumber, invoiceNumber: '' });
  const noTax = await draft({
    vendor: { taxId: '9900000303', name: 'Hộ kinh doanh Mẫu' },
    number: '9',
    lines: [{ rate: '10', net: '4000000', vat: '400000' }],
  });
  const party = (await fyo.db.get(PI, noTax, ['party'])) as Any;
  await fyo.db.update('Party', { name: party.party, taxId: '' });
  const out = await log();
  // The oracle: posted, live lines on the item the VN imports book.
  const posted = (await fyo.db.getAllRaw(PI, {
    fields: ['name'],
    filters: { submitted: true, cancelled: false },
  })) as Any[];
  const generic = (
    (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
      fields: ['name'],
      filters: {
        item: 'Hàng hóa, dịch vụ mua vào',
        parent: ['in', posted.map((p) => p.name)],
      },
    })) as Any[]
  ).length;
  t.ok(generic > 0, `${generic} posted line(s) on the generic item`);
  t.deepEqual(
    out.cannotCheck,
    {
      DUPLICATE_BILL: [
        { reason: 'noSeriesOrNumber', count: 1 },
        { reason: 'noSupplierTaxCode', count: 1 },
      ],
      PRICE_CREEP: [{ reason: 'genericItem', count: generic }],
    },
    'counted by reason; the posted bill’s lines on the generic item can’t be priced'
  );
  t.deepEqual(
    [out.population.purchaseInvoiceLines, out.counts.PRICE_CREEP],
    [{ examined: 0 }, { open: 0, dismissed: 0, resolved: 0 }],
    'check 6: no line examined for prices, no price finding'
  );
  t.deepEqual(
    out.population.purchaseInvoices,
    { examined: 5, drafts: 4 },
    'five bills in July, one posted'
  );
  t.end();
});

test('ROUND_AMOUNT in VND: a multiple of 1,000,000, not of 1,000 (verifier 237 r2 J17)', async (t) => {
  const round = async (amount: string) => {
    const je = await write('create_draft_journal_entry', {
      date: '2026-07-14',
      userRemark: 'phí dịch vụ tháng 7 chưa có hóa đơn',
      lines: [
        { account: accountName('642290'), debit: amount },
        { account: accountName('3388-05'), credit: amount },
      ],
    });
    return (je.controlFindings ?? [])
      .filter((f: Any) => f.rule === 'UNSUPPORTED_MANUAL_JE')
      .some((f: Any) => f.markers.includes('ROUND_AMOUNT'));
  };
  t.deepEqual(
    [await round('1500000'), await round('2000000')],
    [false, true],
    '1,500,000 is not round in VND; 2,000,000 is'
  );
  t.end();
});

test('teardown', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
  t.end();
});
