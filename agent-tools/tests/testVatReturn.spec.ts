/**
 * #109 part 1 (agent r181): get_vat_return, the VAT return 01/GTGT
 * (Circular 89/2026/TT-BTC form) on a synthetic TT133 company (rule 9:
 * every name, tax id and amount is made up).
 *
 * - June 2026 (before the form): a purchase at 10%, so Q3 starts with
 *   5,000,000 to carry in ([22] from the ledger).
 * - Q3, quarterly: sales at 10%, 8% and 0%; purchases at 10% (deductible,
 *   on 1331), with no VAT category (VAT in the cost, not deductible) and
 *   KCT. [40a] = 14,000,000 − 3,000,000 − 5,000,000 = 6,000,000.
 * - Q4, monthly and quarterly: October's sale (payable), November's big
 *   purchase (carried forward out), the Q3 offset and payments left out of
 *   the ledger tie, December carrying November's [43] in; then a stray
 *   entry on 1331 the tie names.
 * - Refusals: a period before 2026-07, a bad period, [42] beyond [41], a
 *   company outside Vietnam; the preview sentence in every answer.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { VAT_RETURN_PREVIEW_NOTE } from '../tools/vatReturn';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-vat-return-0123456';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = { agentId: 'vat-return-agent', reason: 'VAT return test' };
let seq = 0;
const k = (label: string) => `vat-return-${label}-${++seq}`;
async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
const vatReturn = (input: Record<string, unknown>) =>
  run('get_vat_return', input);
async function refusal(input: Record<string, unknown>) {
  try {
    await vatReturn(input);
    return null;
  } catch (e) {
    return e as AgentToolError;
  }
}

const SALES_HEAD =
  'Ký hiệu HĐ,Số HĐ,Ngày,Mã số thuế người mua,Tên người mua,Giá trị chưa có thuế,Thuế suất,Thuế GTGT';
const PURCHASE_HEAD =
  'Ký hiệu HĐ,Số HĐ,Ngày,Mã số thuế người bán,Tên người bán,Giá trị chưa có thuế,Thuế suất,Thuế GTGT';

async function post(documents: Any[]) {
  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents,
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req.batch.id,
  });
  return out.posted as number;
}
async function sales(rows: string[]) {
  const out = await run('import_sales_invoices', {
    idempotencyKey: k('si'),
    ...who,
    layout: 'vat-list',
    content: [SALES_HEAD, ...rows].join('\n') + '\n',
    account: '5113-05',
  });
  return out.drafts as Any[];
}
async function purchases(rows: string[]) {
  const out = await run('import_purchase_invoices', {
    idempotencyKey: k('pi'),
    ...who,
    layout: 'vat-list',
    content: [PURCHASE_HEAD, ...rows].join('\n') + '\n',
    account: '64227',
  });
  return out.drafts as Any[];
}
async function journal(date: string, lines: Record<string, string>[]) {
  const je = await run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date,
    lines,
  });
  return {
    schemaName: 'JournalEntry',
    name: (je.name ?? je.draft?.name) as string,
  };
}

/** The indicators as { id: value }. */
const ind = (r: Any): Record<string, string | boolean> =>
  Object.fromEntries(r.indicators.map((i: Any) => [i.id, i.value]));
const pick = (r: Any, ids: string[]) => {
  const all = ind(r);
  return Object.fromEntries(ids.map((id) => [id, all[id]]));
};

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

test('June and Q3 2026: invoices posted', async (t) => {
  const june = await purchases([
    'C26JUN,1,2026-06-15,9900000301,Công ty Mẫu Thiết bị,50000000,10%,5000000',
  ]);
  const q3sales = await sales([
    '1C26TVR,1,2026-07-10,9900000401,Công ty Khách hàng Mẫu A,100000000,10%,10000000',
    '1C26TVR,2,2026-08-12,9900000402,Công ty Khách hàng Mẫu B,50000000,8%,4000000',
    '1C26TVR,3,2026-09-05,9900000403,Công ty Khách hàng Mẫu C,20000000,0%,0',
  ]);
  const q3purchases = await purchases([
    'C26AAA,11,2026-07-20,9900000302,Công ty Mẫu Dịch vụ,30000000,10%,3000000',
    'C26CCC,13,2026-09-22,9900000304,Hộ kinh doanh Mẫu,1000000,KCT,0',
  ]);
  // VAT not deductible: booked in the cost, no VAT template (rule 9:
  // synthetic supplier and item).
  await run('create_party', {
    idempotencyKey: k('party'),
    ...who,
    name: 'Công ty Mẫu Tiếp khách',
    role: 'Supplier',
  });
  await run('create_item', {
    idempotencyKey: k('item'),
    ...who,
    name: 'Tiếp khách (mẫu)',
    for: 'Purchases',
    itemType: 'Service',
    expenseAccount: accountName('64227'),
    incomeAccount: accountName('5113-05'),
    tax: null,
  });
  const noVat = await run('create_draft_purchase_invoice', {
    idempotencyKey: k('pinv'),
    ...who,
    party: 'Công ty Mẫu Tiếp khách',
    date: '2026-08-21',
    items: [
      { item: 'Tiếp khách (mẫu)', quantity: 1, rate: '2200000', tax: null },
    ],
  });
  t.deepEqual(
    [june.length, q3sales.length, q3purchases.length],
    [1, 3, 2],
    'drafts'
  );
  t.equal(
    await post([
      ...june,
      ...q3sales,
      ...q3purchases,
      { schemaName: 'PurchaseInvoice', name: noVat.name },
    ]),
    7,
    'posted'
  );
});

test('Q3 as a quarterly declarer: each indicator, by the printed formulas', async (t) => {
  const r = await vatReturn({ period: '2026-Q3' });
  t.deepEqual(
    [r.preview, r.form, r.declares, r.periodLabel, r.fromDate, r.toDate],
    [
      VAT_RETURN_PREVIEW_NOTE,
      '01/GTGT',
      'quarterly',
      'Quý 3 năm 2026',
      '2026-07-01',
      '2026-09-30',
    ],
    'the preview sentence, the form, the quarter'
  );
  t.deepEqual(
    pick(r, ['21', '22', '23', '24', '25']),
    {
      21: false,
      22: '5000000.00',
      23: '33200000.00',
      24: '3000000.00',
      25: '3000000.00',
    },
    "[22] June's 5,000,000 from the ledger; [23] every purchase (30,000,000 + 2,200,000 with its VAT in the cost + 1,000,000 KCT); [24] = [25] the VAT on 1331"
  );
  t.equal(
    r.indicators.find((i: Any) => i.id === '22').source,
    'ledger',
    '[22] from the ledger'
  );
  t.deepEqual(
    pick(r, [
      '26',
      '27',
      '28',
      '29',
      '30',
      '31',
      '32',
      '33',
      '32a',
      '34',
      '35',
    ]),
    {
      26: '0.00',
      27: '170000000.00',
      28: '14000000.00',
      29: '20000000.00',
      30: '0.00',
      31: '0.00',
      32: '150000000.00',
      33: '14000000.00',
      '32a': '0.00',
      34: '170000000.00',
      35: '14000000.00',
    },
    'sales: 0% on [29]; 10% and 8% on [32]/[33]; [27] = [29]+[30]+[32]+[32a]-[32b]; [34] = [26]+[27]+[34a]'
  );
  t.deepEqual(
    pick(r, ['36', '37', '38', '39a', '40a', '40b', '40', '41', '42', '43']),
    {
      36: '11000000.00',
      37: '0.00',
      38: '0.00',
      '39a': '0.00',
      '40a': '6000000.00',
      '40b': '0.00',
      40: '6000000.00',
      41: '0.00',
      42: '0.00',
      43: '0.00',
    },
    '[36] = 14,000,000 − 3,000,000; [40a] = [36] − [22] = 6,000,000 payable; nothing carried out'
  );
  t.deepEqual(
    [
      r.reducedRate.basis,
      r.reducedRate.net,
      r.reducedRate.vat,
      r.reducedRate.tenPercent.net,
      r.reducedRate.tenPercent.vat,
      r.indicators.find((i: Any) => i.id === '33').basis,
    ],
    [
      'secondary',
      '50000000.00',
      '4000000.00',
      '100000000.00',
      '10000000.00',
      'secondary',
    ],
    '8% apart from 10% in reducedRate; [32]/[33] say their basis is secondary'
  );
  t.deepEqual(
    r.purchasesWithoutVat.map((p: Any) => [p.rate, p.net]),
    [
      ['KCT', '1000000.00'],
      ['none', '2200000.00'],
    ],
    'the purchases with no deductible VAT, by category'
  );
  t.deepEqual(
    r.notFilled.map((n: Any) => n.ids.join('/')),
    ['23a/24a', '32b', '34a', '37', '38', '39a', '40b'],
    'what the books do not tell, said'
  );
  t.deepEqual(
    [
      r.ledger.ties,
      r.ledger.outputVat.ledger,
      r.ledger.inputVat.ledger,
      r.ledger.differences,
      r.issues,
    ],
    [true, '14000000.00', '3000000.00', [], []],
    'ties to 33311 and 1331'
  );
  t.ok(r.note.includes(VAT_RETURN_PREVIEW_NOTE), 'the note says it too');
});

test('Q4 as a monthly declarer: payable in October, carried forward in November, carried in in December', async (t) => {
  const oct = await sales([
    '1C26TVR,4,2026-10-15,9900000401,Công ty Khách hàng Mẫu A,50000000,10%,5000000',
  ]);
  const nov = await purchases([
    'C26DDD,14,2026-11-10,9900000305,Công ty Mẫu Máy móc,200000000,10%,20000000',
  ]);
  // Q3 settled: 1331 offset against 33311 (5,000,000 carried in + 3,000,000)
  // and the 6,000,000 paid; October's 5,000,000 paid in November.
  const offset = await journal('2026-10-20', [
    { account: '33311', debit: '8000000' },
    { account: '1331', credit: '8000000' },
  ]);
  const payQ3 = await journal('2026-10-20', [
    { account: '33311', debit: '6000000' },
    { account: '1121-02', credit: '6000000' },
  ]);
  const payOct = await journal('2026-11-18', [
    { account: '33311', debit: '5000000' },
    { account: '1121-02', credit: '5000000' },
  ]);
  t.equal(await post([...oct, ...nov, offset, payQ3, payOct]), 5, 'posted');

  const o = await vatReturn({ period: '2026-10' });
  t.deepEqual(
    [o.declares, o.periodLabel, o.preview],
    ['monthly', 'Tháng 10 năm 2026', VAT_RETURN_PREVIEW_NOTE],
    'a month'
  );
  t.deepEqual(
    pick(o, ['22', '24', '28', '36', '40a', '40', '41', '43']),
    {
      22: '0.00',
      24: '0.00',
      28: '5000000.00',
      36: '5000000.00',
      '40a': '5000000.00',
      40: '5000000.00',
      41: '0.00',
      43: '0.00',
    },
    "October: [22] 0 (Q3's 6,000,000 still owed on 1 October nets the ledger below zero); 5,000,000 payable"
  );
  t.deepEqual(
    [
      o.ledger.ties,
      o.ledger.settlementsLeftOut.map((x: Any) => `${x.name}:${x.kind}`).sort(),
    ],
    [true, [`${offset.name}:offset`, `${payQ3.name}:payment`].sort()],
    'October ties; the offset and the payment are left out of the tie, and listed'
  );

  const n = await vatReturn({ period: '2026-11' });
  t.deepEqual(
    pick(n, ['22', '23', '24', '25', '28', '36', '40a', '41', '42', '43']),
    {
      22: '0.00',
      23: '200000000.00',
      24: '20000000.00',
      25: '20000000.00',
      28: '0.00',
      36: '-20000000.00',
      '40a': '0.00',
      41: '20000000.00',
      42: '0.00',
      43: '20000000.00',
    },
    'November: [36] −20,000,000; [41] 20,000,000 (a positive amount), carried forward out on [43]'
  );
  const withRefund = await vatReturn({
    period: '2026-11',
    refundRequested: '5000000',
  });
  t.deepEqual(
    pick(withRefund, ['41', '42', '43']),
    { 41: '20000000.00', 42: '5000000.00', 43: '15000000.00' },
    '[43] = [41] − [42]'
  );

  const d = await vatReturn({ period: '2026-12' });
  t.deepEqual(
    [pick(d, ['21', '22', '41', '43']), d.indicators[1].source],
    [
      { 21: true, 22: '20000000.00', 41: '20000000.00', 43: '20000000.00' },
      'ledger',
    ],
    "December: nothing bought or sold ([21]); November's [43] carried in on [22] from the ledger"
  );
  const statedIn = await vatReturn({
    period: '2026-12',
    carriedForwardIn: '15000000',
  });
  t.deepEqual(
    [
      pick(statedIn, ['22', '43']),
      statedIn.indicators[1].source,
      statedIn.indicators[1].fromLedger,
    ],
    [{ 22: '15000000.00', 43: '15000000.00' }, 'stated', '20000000.00'],
    "[22] as stated (November's return with its refund), the ledger's figure beside it"
  );
});

test('Q4 as a quarterly declarer; then a stray entry on 1331: the tie names it', async (t) => {
  const q = await vatReturn({ period: '2026-Q4' });
  t.deepEqual(
    pick(q, ['22', '24', '28', '36', '40', '41', '43']),
    {
      22: '0.00',
      24: '20000000.00',
      28: '5000000.00',
      36: '-15000000.00',
      40: '0.00',
      41: '15000000.00',
      43: '15000000.00',
    },
    'the quarter: 5,000,000 out, 20,000,000 in: 15,000,000 carried forward'
  );
  t.deepEqual(
    [q.ledger.ties, q.ledger.settlementsLeftOut.length, q.issues],
    [true, 3, []],
    'ties; the offset and both payments left out'
  );

  // VAT paid at customs, posted straight to 1331: on no invoice.
  const stray = await journal('2026-12-05', [
    { account: '1331', debit: '1000000' },
    { account: '33312', credit: '1000000' },
  ]);
  t.equal(await post([stray]), 1, 'posted');
  const after = await vatReturn({ period: '2026-Q4' });
  t.deepEqual(
    [
      after.ledger.ties,
      after.ledger.inputVat.ledger,
      after.ledger.inputVat.declared24,
      after.ledger.inputVat.difference,
      after.ledger.outputVat.difference,
      after.ledger.differences.map((x: Any) => [
        x.name,
        x.inputVat,
        x.outputVat,
      ]),
      after.issues.map((i: Any) => i.code),
      pick(after, ['24']),
    ],
    [
      false,
      '21000000.00',
      '20000000.00',
      '1000000.00',
      '0.00',
      [[stray.name, '1000000.00', '0.00']],
      ['LEDGER_DIFFERS', 'IMPORT_VAT_NOT_ON_RETURN'],
      { 24: '20000000.00' },
    ],
    'the mismatch reported: 1331 is 1,000,000 more than [24], the entry named; the return itself unchanged'
  );
  t.ok(after.preview === VAT_RETURN_PREVIEW_NOTE, 'the preview sentence');
});

test('r182 (verifier r136 S3-1, S3-2): a refund received is a settlement; [22] from the ledger says when it is not the last [43]', async (t) => {
  // A refund received: 1331 credited against the bank alone.
  const refund = await journal('2026-12-10', [
    { account: '1121-02', debit: '4000000' },
    { account: '1331', credit: '4000000' },
  ]);
  // Not a refund: the bank's debit doesn't cover 1331's credit alone.
  const mixed = await journal('2026-12-11', [
    { account: '1121-02', debit: '300000' },
    { account: '1331', credit: '200000' },
    { account: '711', credit: '100000' },
  ]);
  t.equal(await post([refund, mixed]), 2, 'posted');
  const q = await vatReturn({ period: '2026-Q4' });
  t.deepEqual(
    [
      q.ledger.settlementsLeftOut
        .filter((x: Any) => x.name === refund.name)
        .map((x: Any) => [x.kind, x.inputVat]),
      q.ledger.differences.map((x: Any) => x.name).includes(mixed.name),
      q.ledger.differences.map((x: Any) => x.name).includes(refund.name),
    ],
    [[['refund', '-4000000.00']], true, false],
    'the refund left out as kind "refund"; the mixed entry named a difference'
  );
  const dec = await vatReturn({ period: '2026-12' });
  const l22 = dec.indicators.find((i: Any) => i.id === '22');
  t.deepEqual(
    [l22.source, typeof l22.caveat],
    ['ledger', 'string'],
    '[22] from the ledger carries its caveat'
  );
  t.ok(
    /refund asked for/.test(l22.caveat) &&
      /still unpaid/.test(l22.caveat) &&
      /carriedForwardIn/.test(l22.caveat),
    'it names the refund asked for and the older payable, and says to state carriedForwardIn'
  );
  const stated = await vatReturn({ period: '2026-12', carriedForwardIn: '0' });
  t.equal(
    'caveat' in stated.indicators.find((i: Any) => i.id === '22'),
    false,
    'stated: no caveat'
  );
});

test('refusals: before 2026-07, a bad period, [42] beyond [41], [40b] beyond [40a]', async (t) => {
  const early = await refusal({ period: '2026-06' });
  t.deepEqual(
    [early?.code, early?.details?.reason, early?.details?.preview],
    [
      'BUSINESS_RULE_VIOLATION',
      'VAT_RETURN_FORM_NOT_VERIFIED',
      VAT_RETURN_PREVIEW_NOTE,
    ],
    'June 2026: the old forms, not verified; the preview sentence in the refusal'
  );
  t.match(
    early?.message ?? '',
    /Circular 89\/2026/,
    'the words name the circular'
  );
  const q2 = await refusal({ period: '2026-Q2' });
  t.equal(q2?.details?.reason, 'VAT_RETURN_FORM_NOT_VERIFIED', 'Q2 2026 too');
  const bad = await refusal({ period: '2026-13' });
  t.deepEqual(
    [bad?.code, bad?.details?.field],
    ['VALIDATION_ERROR', 'period'],
    'not a month or a quarter: the field named'
  );
  const refund = await refusal({
    period: '2026-11',
    refundRequested: '25000000',
  });
  t.deepEqual(
    [refund?.code, refund?.details?.field],
    ['VALIDATION_ERROR', 'refundRequested'],
    '[42] beyond [41]'
  );
  const offsetTooBig = await refusal({
    period: '2026-10',
    investmentOffset: '6000000',
  });
  t.deepEqual(
    [offsetTooBig?.code, offsetTooBig?.details?.field],
    ['VALIDATION_ERROR', 'investmentOffset'],
    '[40b] beyond [40a]'
  );
  const stated = await vatReturn({
    period: '2026-10',
    investmentOffset: '2000000',
    adjustmentUp: '1000000',
  });
  t.deepEqual(
    [
      pick(stated, ['38', '40a', '40b', '40']),
      stated.indicators.find((i: Any) => i.id === '38').source,
      stated.notFilled.map((x: Any) => x.ids.join('/')),
    ],
    [
      {
        38: '1000000.00',
        '40a': '4000000.00',
        '40b': '2000000.00',
        40: '2000000.00',
      },
      'stated',
      ['23a/24a', '32b', '34a', '37', '39a'],
    ],
    'stated [38] and [40b]: in the formulas, and no longer in notFilled'
  );
});

test('a company outside Vietnam: refused, with the preview sentence', async (t) => {
  await fyo.doc
    .getDoc('AccountingSettings')
    .then((s) => s.setAndSync({ country: 'India' }));
  const e = await refusal({ period: '2026-10' });
  t.deepEqual(
    [e?.code, e?.details?.reason, e?.details?.preview],
    [
      'BUSINESS_RULE_VIOLATION',
      'VAT_RETURN_NOT_VIETNAM_TT133',
      VAT_RETURN_PREVIEW_NOTE,
    ]
  );
  // agent r195 (Product/UX r148 S4): the words say Circular 133 or 99, as
  // the page does, not "the TT133 chart".
  t.ok(
    /Circular 133 or Circular 99/.test(e?.message ?? '') &&
      !/TT133 chart/.test(e?.message ?? ''),
    `the words name both charts: ${e?.message ?? ''}`
  );
  await fyo.doc
    .getDoc('AccountingSettings')
    .then((s) => s.setAndSync({ country: 'Vietnam' }));
});

closeTestFyo(fyo, __filename);
