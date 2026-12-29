/**
 * Pacioli #109 part 3 (agent r184): get_cit_return, the annual CIT
 * finalisation 03/TNDN (Circular 89/2026, pp. 270–273), on a synthetic TT133
 * company (rule 9: every code and amount made up).
 *
 * 2026: revenue 1,000,000,000; expenses 600,000,000; a fine of 10,000,000
 * on 811 (named non-deductible). A1 = 390,000,000; B4 = 10,000,000;
 * B13 = 400,000,000; at 20% the tax is 80,000,000. Provisional: 15,000,000
 * set aside each quarter; Q1 and Q2 paid in the year, Q3 on 2027-02-10 (by
 * 31 March: G2), Q4 on 2027-04-15 (after it: named, not in G2). G2 =
 * 45,000,000, I1 = 35,000,000 payable. At a stated 17%: C8/C8a, tax
 * 68,000,000. 2027: a loss year; 2028: an overpayment carried in (G1).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { TAX_RETURN_PREVIEW_NOTE } from '../tools/pitReturn';
import { g2SchemaName } from '../tools/citReturn';
import { interestCapBlock } from '../tools/interestCap';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-cit-return-012345';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = { agentId: 'cit-return-agent', reason: 'CIT return test' };
let seq = 0;
const k = (label: string) => `cit-ret-${label}-${++seq}`;
async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function refusal(tool: string, input: Record<string, unknown>) {
  try {
    await run(tool, input);
    return null;
  } catch (e) {
    return e as AgentToolError;
  }
}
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
const pair = (date: string, dr: string, cr: string, amount: string) =>
  journal(date, [
    { account: dr, debit: amount },
    { account: cr, credit: amount },
  ]);
const ind = (r: Any): Record<string, Any> =>
  Object.fromEntries(r.indicators.map((i: Any) => [i.id, i.value]));
const BANK = '1121-02';

test('setup: the approver token', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

let q4Pay = '';
test('2026: revenue, expenses, a fine, CIT set aside and paid', async (t) => {
  const docs = [
    await pair('2026-03-10', BANK, '5113-05', '1000000000'),
    await pair('2026-05-12', '64227', BANK, '600000000'),
    await pair('2026-06-01', '811', BANK, '10000000'),
  ];
  for (const [d, pay] of [
    ['2026-03-31', '2026-04-20'],
    ['2026-06-30', '2026-07-30'],
    ['2026-09-30', '2027-02-10'],
    ['2026-12-31', '2027-04-15'],
  ]) {
    docs.push(await pair(d, '821', '3334', '15000000'));
    const p = await pair(pay, '3334', BANK, '15000000');
    docs.push(p);
    if (pay === '2027-04-15') q4Pay = p.name;
  }
  t.equal(await post(docs), 11, 'posted');
});

test('get_cit_return 2026: the form’s indicators from the books', async (t) => {
  const r = await run('get_cit_return', {
    year: 2026,
    nonDeductibleAccounts: ['811'],
  });
  t.equal(r.preview, TAX_RETURN_PREVIEW_NOTE, 'the preview sentence');
  t.equal(r.form, '03/TNDN');
  const v = ind(r);
  t.deepEqual(
    [v.A1, v.B4, v.B1, v.B8, v.B13, v.B14, v.C1, v.C4, v.C6],
    [
      '390000000.00',
      '10000000.00',
      '10000000.00',
      '0.00',
      '400000000.00',
      '400000000.00',
      '400000000.00',
      '400000000.00',
      '400000000.00',
    ],
    'A1 from B02-DNN line 50; B4 the fine; B13 = A1 + B1 − B8'
  );
  t.deepEqual(
    [v.C7, v.C7a, v.C8, v.C8a, v.C9, v.C17, v.E1, v.E],
    [
      '400000000.00',
      20,
      '0.00',
      null,
      '80000000.00',
      '80000000.00',
      '80000000.00',
      '80000000.00',
    ],
    'at the general 20%: C7/C7a; C9 = C17 = E1 = E'
  );
  t.deepEqual(
    [v.G1, v.G2, v.G, v.H1, v.I1, v.I],
    [
      '0.00',
      '45000000.00',
      '45000000.00',
      '35000000.00',
      '35000000.00',
      '35000000.00',
    ],
    'G2: paid for the year by 31 March 2027; I1 = E1 − G1 − G2'
  );
  t.deepEqual(r.result, { kind: 'payable', amount: '35000000.00' });
  const g2 = r.indicators.find((i: Any) => i.id === 'G2');
  t.deepEqual(
    g2.payments.map((p: Any) => p.date),
    ['2026-04-20', '2026-07-30', '2027-02-10'],
    'G2’s payments'
  );
  // agent r188 (ui r144): each names its document type, so a page links it.
  t.deepEqual(
    g2.payments.map((p: Any) => p.schemaName),
    ['JournalEntry', 'JournalEntry', 'JournalEntry'],
    'G2’s payments carry their schemaName'
  );
  // agent r189 (verify2 r121 S4 2): a row without one reads null.
  t.deepEqual(
    [{ schemaName: 'Payment' }, {}, { schemaName: '' }, null].map(g2SchemaName),
    ['Payment', null, null, null],
    'no schemaName: null, never "undefined"'
  );
  t.equal(g2.window.to, '2027-03-31', 'the form’s note 3');
  const late = r.issues.find(
    (i: Any) => i.code === 'CIT_PAID_AFTER_FILING_DEADLINE'
  );
  t.deepEqual(late.entries, [q4Pay], 'Q4 paid in April 2027: named, not in G2');
  t.ok(
    r.issues.some((i: Any) => i.code === 'CIT_RATE_CHECK'),
    'nothing booked in 2025, no rate stated: CIT_RATE_CHECK'
  );
  t.deepEqual(
    r.provisional.issues.map((i: Any) => [i.code, i.required]),
    [['CIT_PROVISIONAL_SHORT', '64000000.00']],
    'get_cit_quarters’ 80% against E: 60,000,000 of 64,000,000'
  );
  const nf = r.notFilled.map((n: Any) => n.id);
  for (const id of [
    'B2',
    'B5',
    'B6',
    'B15',
    'C2',
    'C3',
    'C5',
    'C10',
    'D',
    'G5',
  ])
    t.ok(nf.includes(id), `${id} not filled`);
  t.equal(r.appendices.length, 7, 'seven appendices listed');
  t.ok(
    r.appendices.every((a: Any) => a.filled === false),
    'none filled from the books'
  );
  t.ok(
    r.appendices.some((a: Any) => /03-9.*real estate/.test(a.form)),
    '03-9 is the real-estate progress-payment list (p. 298)'
  );
});

test('get_cit_return 2026 at a stated 17%: C8/C8a', async (t) => {
  const r = await run('get_cit_return', {
    year: 2026,
    nonDeductibleAccounts: ['811'],
    rate: '17',
  });
  const v = ind(r);
  t.deepEqual(
    [v.C7, v.C7a, v.C8, v.C8a, v.C9, v.I1],
    ['0.00', 20, '400000000.00', 17, '68000000.00', '23000000.00'],
    'C8 × 17% = 68,000,000; I1 = 23,000,000'
  );
  t.equal(
    r.issues.find((i: Any) => i.code === 'CIT_RATE_CHECK')?.why,
    'nothingBooked',
    'a stated 17% with no 2025 in the books: to check'
  );
  const none = await run('get_cit_return', { year: 2026 });
  t.deepEqual(
    [ind(none).B4, ind(none).C9],
    ['0.00', '78000000.00'],
    'no accounts named: B4 0, the fine is deducted'
  );
  // Task co1: purchases paid in cash aren't checked, said with B4 whether
  // or not accounts are named; no figure moves.
  for (const [ret, when] of [
    [none, 'no accounts named'],
    [r, 'accounts named'],
  ] as const)
    t.equal(
      ret.indicators.find((i: Any) => i.id === 'B4').notChecked,
      "Purchases of 5 million đồng or more paid in cash may not be deductible (Decree 320/2025 Art. 9(1), amended by Decree 441/2026). Pacioli names those it finds and doesn't add them. It can't see cash paid into the supplier's own bank account, or a purchase entered only as a journal entry. Ask your accountant.",
      when
    );
});

test('2027: a loss year; 2028: an overpayment carried in (G1)', async (t) => {
  const docs = [
    await pair('2027-05-05', '64227', BANK, '20000000'),
    await pair('2027-11-01', '3334', BANK, '5000000'),
  ];
  t.equal(await post(docs), 2, 'posted');
  const r = await run('get_cit_return', { year: 2027 });
  const v = ind(r);
  t.deepEqual(
    [v.A1, v.B13, v.C4, v.C9, r.loss],
    ['-20000000.00', '-20000000.00', '0.00', '0.00', '20000000.00'],
    'a loss: no tax, the loss named for 03-2'
  );
  t.ok(
    r.issues.some((i: Any) => i.code === 'CIT_LOSS_YEAR'),
    'CIT_LOSS_YEAR'
  );
  // Issue 277: one sentence more only while the year may be exempt.
  const warned = (x: Any) =>
    x.issues.some((i: Any) =>
      ['CIT_MAY_BE_EXEMPT', 'CIT_EXEMPTION_CHECK'].includes(i.code)
    );
  const lossOf = (x: Any) =>
    x.issues.find((i: Any) => i.code === 'CIT_LOSS_YEAR');
  t.ok(warned(r), 'the year before had at most 1 billion');
  t.equal(lossOf(r).rules.length, 1);
  t.ok(lossOf(r).message.endsWith(lossOf(r).rules[0].en), 'the agent too');
  t.deepEqual(
    [v.G2, r.result],
    ['5000000.00', { kind: 'overpaid', amount: '5000000.00' }],
    'the November payment beyond 2026’s balance is 2027’s: overpaid'
  );
  const r28 = await run('get_cit_return', { year: 2028 });
  t.deepEqual(
    [ind(r28).G1, ind(r28).I1, r28.result.kind],
    ['5000000.00', '-5000000.00', 'overpaid'],
    'G1: 3334 overpaid on 1 January 2028'
  );
  t.equal(ind(r28).B13, '0.00', '2028: exactly 0');
  t.notOk(
    r28.issues.some((i: Any) => i.code === 'CIT_LOSS_YEAR'),
    'that is no loss year'
  );
});

test('get_cit_return: refusals', async (t) => {
  const early = await refusal('get_cit_return', { year: 2025 });
  t.deepEqual(
    [early?.code, early?.details?.reason, Boolean(early?.details?.preview)],
    ['BUSINESS_RULE_VIOLATION', 'CIT_RETURN_FORM_NOT_VERIFIED', true],
    'before 2026: the form isn’t Circular 89’s'
  );
  for (const rate of ['0', '60', 'abc'])
    t.equal(
      (await refusal('get_cit_return', { year: 2026, rate }))?.details?.field,
      'rate',
      `rate "${rate}"`
    );
  const notExpense = await refusal('get_cit_return', {
    year: 2026,
    nonDeductibleAccounts: ['3334'],
  });
  t.equal(
    notExpense?.details?.field,
    'nonDeductibleAccounts[0]',
    'not an expense account'
  );
  const missing = await refusal('get_cit_return', {
    year: 2026,
    nonDeductibleAccounts: ['811', '9999'],
  });
  t.deepEqual(
    [missing?.code, missing?.details?.field],
    ['NOT_FOUND', 'nonDeductibleAccounts[1]'],
    'no such account'
  );
});

test('get_cit_return: overlapping codes count each account once, in either order (verify r139 S2-1)', async (t) => {
  const b4Of = async (codes: string[]) => {
    const r = await run('get_cit_return', {
      year: 2026,
      nonDeductibleAccounts: codes,
    });
    const b4 = r.indicators.find((i: Any) => i.id === 'B4');
    return { v: ind(r), rows: b4.accounts as Any[] };
  };
  const once = await b4Of(['642']);
  t.deepEqual(
    [once.v.B4, once.v.C9],
    ['600000000.00', '198000000.00'],
    '642 alone: 600,000,000 on 64227; tax (390m + 600m) × 20%'
  );
  for (const codes of [
    ['642', '6422'],
    ['6422', '642'],
    ['6422', '64227'],
    ['64227', '6422'],
    ['642', '6422', '64227'],
  ]) {
    const { v, rows } = await b4Of(codes);
    t.deepEqual(
      [v.B4, v.B13, v.C9],
      ['600000000.00', '990000000.00', '198000000.00'],
      `${codes.join(' + ')}: 64227 counted once`
    );
    t.deepEqual(rows[0].accounts, ['64227'], `${codes[0]} counts 64227`);
    for (const later of rows.slice(1))
      t.deepEqual(
        [later.amount, later.accounts, later.alreadyCounted],
        ['0.00', [], ['64227']],
        `${later.code} names 64227 as already counted, adds 0`
      );
  }
  const both = await b4Of(['811', '642', '64227']);
  t.equal(both.v.B4, '610000000.00', 'disjoint codes still add: 811 + 642');
});

// agent r185 (lead item 3): Decree 141/2026 Art. 2, the ≤ 1 billion đồng
// prior-year revenue exemption, as a note: the figures never change.
test('Decree 141/2026 Art. 2: the exemption is a note, never applied', async (t) => {
  const codes = (r: Any) => (r.issues as Any[]).map((i) => i.code);
  // 2026: 2025 has nothing on the books.
  const r26 = await run('get_cit_return', {
    year: 2026,
    nonDeductibleAccounts: ['811'],
  });
  t.deepEqual(
    [r26.exemption.priorYear, r26.exemption.withinThreshold],
    [2025, null],
    '2026: nothing booked for 2025, so not judged'
  );
  t.ok(codes(r26).includes('CIT_EXEMPTION_CHECK'), 'and point c is named');
  t.equal(
    r26.exemption.source.basis,
    'reproduction',
    'the source is a reproduction'
  );
  t.equal(ind(r26).C9, '80000000.00', 'the tax is unchanged');

  // 2027: 2026's revenue is exactly 1,000,000,000: at most 1 billion.
  const q27 = await run('get_cit_quarters', {
    year: 2027,
    annualEstimate: '0',
  });
  t.deepEqual(
    [q27.exemption.priorYearRevenue.total, q27.exemption.withinThreshold],
    ['1000000000', true],
    '2027: 2026 total revenue 1 billion, within (at most)'
  );
  const may = (q27.issues as Any[]).find((i) => i.code === 'CIT_MAY_BE_EXEMPT');
  t.ok(
    may &&
      /subsidiary|linked/.test(may.message) &&
      /not changed/.test(may.message),
    'CIT_MAY_BE_EXEMPT, naming the linked-company exclusion'
  );
  // agent r186 (verify r140 S4-1): a shortfall names the exemption.
  const s27 = await run('get_cit_quarters', {
    year: 2027,
    annualEstimate: '100000000',
  });
  const short27 = (s27.issues as Any[]).find(
    (i) => i.code === 'CIT_PROVISIONAL_SHORT'
  );
  t.ok(short27, '2027 against 100,000,000: short');
  t.equal(short27?.exemptionIssue, 'CIT_MAY_BE_EXEMPT', 'naming the exemption');
  t.ok(
    /no provisional payment is due/.test(short27?.message) &&
      /Art\. 4\.2/.test(short27?.message),
    'in words: no provisional payment is due if exempt'
  );
  t.deepEqual(
    [short27?.required, short27?.paid, short27?.shortfall],
    ['80000000.00', '5000000.00', '75000000.00'],
    'the figures are unchanged: 80% of 100,000,000 less 5,000,000 paid'
  );
  const r27 = await run('get_cit_return', { year: 2027 });
  t.ok(codes(r27).includes('CIT_MAY_BE_EXEMPT'), '03/TNDN carries it too');

  // 2028: net revenue 700m alone is within; with financial revenue (515)
  // and other income (711) the total passes 1 billion by 1 đồng.
  t.equal(
    await post([
      await pair('2028-03-01', BANK, '5113-05', '700000000'),
      await pair('2028-06-01', BANK, '515-05', '200000000'),
      await pair('2028-09-01', BANK, '711', '100000001'),
    ]),
    3,
    'posted'
  );
  const q29 = await run('get_cit_quarters', {
    year: 2029,
    annualEstimate: '0',
  });
  t.deepEqual(
    [
      q29.exemption.priorYearRevenue.netRevenue,
      q29.exemption.priorYearRevenue.total,
      q29.exemption.withinThreshold,
    ],
    ['700000000', '1000000001', false],
    'point a: net + financial + other, so 2028 is over'
  );
  t.notOk(
    (q29.issues as Any[]).some((i) =>
      /^CIT_(MAY_BE_EXEMPT|EXEMPTION_CHECK)$/.test(i.code)
    ),
    'and no exemption issue'
  );
  const s29 = await run('get_cit_quarters', {
    year: 2029,
    annualEstimate: '100000000',
  });
  const short29 = (s29.issues as Any[]).find(
    (i) => i.code === 'CIT_PROVISIONAL_SHORT'
  );
  t.ok(
    short29 &&
      !('exemptionIssue' in short29) &&
      !/Decree 141/.test(short29.message),
    '2029 short: no exemption named'
  );
});

// agent r186 (Product/UX on ui r144): 821 is never non-deductible in B4.
test('get_cit_return: 821, or a code taking it in, is refused in nonDeductibleAccounts', async (t) => {
  for (const [i, codes] of [
    [0, ['821']],
    [1, ['811', '8211']],
    [0, ['82']],
  ] as const) {
    const e = await refusal('get_cit_return', {
      year: 2026,
      nonDeductibleAccounts: [...codes],
    });
    t.deepEqual(
      [e?.code, e?.details?.field],
      ['VALIDATION_ERROR', `nonDeductibleAccounts[${i}]`],
      `${codes.join(', ')}: refused on the 821 code`
    );
    t.ok(
      /profit before tax/.test(e?.message ?? '') &&
        /isn't owed/.test(e?.message ?? ''),
      'in words: [A1] is before tax; it would add tax not owed'
    );
  }
  t.ok(
    await run('get_cit_return', { year: 2026, nonDeductibleAccounts: ['811'] }),
    '811 alone: answered'
  );
});

test('get_cit_return: a fiscal year not starting 1 January is refused', async (t) => {
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  const before = s.fiscalYearStart;
  await s.setAndSync({
    fiscalYearStart: new Date('2026-04-01T00:00:00'),
  } as never);
  const e = await refusal('get_cit_return', { year: 2026 });
  t.equal(e?.details?.reason, 'CIT_RETURN_CALENDAR_YEAR_ONLY', e?.message);
  await s.setAndSync({ fiscalYearStart: before } as never);
  t.ok(await run('get_cit_return', { year: 2026 }), 'restored: answered');
});

test('core2 r184 (#111 P3): the related-party interest cap, a block beside the form', async (t) => {
  const plain = await run('get_cit_return', { year: 2026 });
  t.equal(plain.interestCap, undefined, 'no related party: no block');
  const formBefore = ind(plain);

  await fyo.doc
    .getNewDoc('Party', {
      name: 'Công ty mẹ (mẫu)',
      role: 'Both',
      relatedParty: 'a',
    })
    .sync();
  const ask = await run('get_cit_return', { year: 2026 });
  t.deepEqual(
    [ask.interestCap?.title, ask.interestCap?.prompt, ask.interestCap?.rows],
    [
      'Interest cap (Decree 255/2026, Art. 16(3))',
      'Tick the accounts that hold loan interest above to see the cap.',
      undefined,
    ],
    'a related party, no interest accounts named: the prompt'
  );

  // The year's loan interest, deposit interest and depreciation; 515-05
  // (exchange gains, the fixture's) stays out of the netting.
  await createSubAccount(fyo, {
    parent: '635',
    code: '635-07',
    name: 'Lãi vay (thử nghiệm)',
  });
  await createSubAccount(fyo, {
    parent: '515',
    code: '515-07',
    name: 'Lãi tiền gửi (thử nghiệm)',
  });
  t.equal(
    await post([
      await pair('2026-08-31', '635-07', BANK, '300000000'),
      await pair('2026-09-30', BANK, '515-07', '20000000'),
      await pair('2026-10-31', BANK, '515-05', '40000000'),
      await pair('2026-12-31', '64227', '2141', '50000000'),
    ]),
    4
  );
  const out = await run('get_cit_return', {
    year: 2026,
    interestAccounts: ['635-07'],
  });
  const rows = Object.fromEntries(
    (out.interestCap.rows as Any[]).map((r: Any) => [r.id, r.value])
  );
  t.deepEqual(
    [
      rows.interestExpense,
      rows.interestIncome,
      rows.netInterest,
      rows.depreciation,
    ],
    ['300000000.00', '0.00', '300000000.00', '50000000.00'],
    'no income netted until interestIncomeAccounts is named'
  );
  const netted = await run('get_cit_return', {
    year: 2026,
    interestAccounts: ['635-07'],
    interestIncomeAccounts: ['515-07'],
  });
  const r2 = Object.fromEntries(
    (netted.interestCap.rows as Any[]).map((r: Any) => [r.id, r.value])
  );
  // Whole đồng, written with .00.
  const n = (v: string) => BigInt(v.replace(/\.00$/, ''));
  t.equal(r2.netInterest, '280000000.00', '300m less the 20m deposit interest');
  t.equal(
    n(r2.base),
    n(r2.profit) + n(r2.netInterest) + n(r2.depreciation),
    'the base: profit + net interest + depreciation'
  );
  t.equal(n(r2.cap), (n(r2.base) * 3n) / 10n, 'the cap: 30% of the base');
  const over =
    n(r2.netInterest) > n(r2.cap) ? n(r2.netInterest) - n(r2.cap) : 0n;
  t.equal(n(r2.over), over);
  t.equal(netted.interestCap.over, r2.over);
  t.deepEqual(
    netted.interestCap.rows.find((r: Any) => r.id === 'interestIncome')
      .accounts,
    ['515-07'],
    'the row names the accounts it read (not 515-05, the exchange gains)'
  );
  t.deepEqual(
    [r2.base, r2.cap, r2.over],
    ['440000000.00', '132000000.00', '148000000.00'],
    'net 280m against a cap of 30% of 440m'
  );
  t.equal(
    netted.interestCap.note,
    "By law, the 148000000.00 over the cap isn't deductible this year; it can be carried forward for up to 5 years. The form above still deducts it: where it goes on 03/TNDN is for your accountant."
  );
  const within = await interestCapBlock(fyo, {
    tb: [{ accountNumber: '635-07', debit: '100000000', credit: '0' }],
    profit: 2000000000n * 10n ** 12n,
    year: { from: '2026-01-01', to: '2026-12-31' },
    interestAccounts: ['635-07'],
  });
  t.deepEqual(
    [within!.over, within!.note],
    ['0.00', "This year's net interest expense is within the cap."]
  );
  t.equal(netted.interestCap.formUnchanged, true);
  const formAfter = ind(netted);
  t.equal(
    formAfter.B4,
    formBefore.B4,
    'no figure on the form moves (B4 as before)'
  );

  const wrong = await refusal('get_cit_return', {
    year: 2026,
    interestAccounts: ['64227'],
  });
  t.deepEqual(
    [wrong?.code, wrong?.details?.field],
    ['VALIDATION_ERROR', 'interestAccounts[0]'],
    String(wrong?.message)
  );
  t.ok(
    /isn't under 635.*Name the 635 sub-accounts that hold loan interest\./.test(
      String(wrong?.message)
    )
  );

  // A loss year's base: 0 or below gives a cap of 0 (the lead's call).
  const loss = await interestCapBlock(fyo, {
    tb: [
      { accountNumber: '635', debit: '100000000', credit: '0' },
      { accountNumber: '2141', debit: '0', credit: '10000000' },
    ],
    profit: -500000000n * 10n ** 12n,
    year: { from: '2026-01-01', to: '2026-12-31' },
    interestAccounts: ['635'],
  });
  const lr = Object.fromEntries(loss!.rows!.map((r) => [r.id, r.value]));
  t.deepEqual(
    [lr.base, lr.cap, lr.over],
    ['-390000000.00', '0.00', '100000000.00'],
    'base −500m + 100m + 10m: cap 0, all 100m over'
  );
  t.ok(
    loss!.note!.startsWith(
      'The base is 0 or below, so the cap is 0. Ask your accountant how Art. 16(3) applies.'
    ),
    loss!.note
  );
});

test('cleanup', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
});
