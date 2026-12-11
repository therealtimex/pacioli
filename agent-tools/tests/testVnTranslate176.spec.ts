/**
 * core2 r176 (#111 P1): Circular 99's B01-DN and B02-DN presented in VND
 * for a company in Vietnam keeping its books in USD (Art. 6.3): assets and
 * liabilities at the closing rate, income and expenses at the average,
 * equity at its VND at the year's start plus each movement at its spot
 * rate; what's left is the translation difference, in 417 and shown under
 * it ("of which"). Rates come with the read; a missing one is refused by
 * name. Synthetic companies only.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { Fyo } from 'fyo';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-translate176-0123456789';

const usd = getTestFyo({ postingGate: approvalsPostingGate });
const vnd = getTestFyo({ postingGate: approvalsPostingGate });

let seq = 0;
const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  read(fyo, tool, {
    idempotencyKey: `translate176-${tool}-${++seq}`,
    agentId: 'translate-agent',
    reason: 'translation test',
    ...input,
  });
const refusal = async (fyo: Fyo, input: Record<string, unknown>) => {
  try {
    await read(fyo, 'get_statutory_form', input);
  } catch (e) {
    return e as Any;
  }
  throw new Error('expected a refusal');
};
async function post(fyo: Fyo, names: string[]) {
  const req = await write(fyo, 'request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const out = await write(fyo, 'submit_batch', { batchId: req.batch.id });
  if (out.posted !== names.length)
    throw new Error(JSON.stringify(out.stoppedAt));
}
const je = async (fyo: Fyo, date: string, ref: string, lines: Any[]) =>
  (
    await write(fyo, 'create_draft_journal_entry', {
      date,
      referenceNumber: ref,
      userRemark: `synthetic ${ref}`,
      lines,
    })
  ).name as string;

const line = (out: Any, code: string) =>
  out.lines.find((l: Any) => l.code === code);

const RATES = {
  closingRate: '26000',
  openingRate: '25000',
  averageRate: '25500',
  spotRates: [{ date: '2026-01-05', rate: '25000' }],
};

test('setup: a TT99 company in Vietnam keeping its books in USD, and one in VND', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const [fyo, currency] of [
    [usd, 'USD'],
    [vnd, 'VND'],
  ] as const) {
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        companyName: `Công ty TNHH Mẫu ${currency}`,
        bankName: 'Ngân hàng Mẫu',
        country: 'Vietnam',
        currency,
        organizationType: 'tt99',
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
      } as Any),
      fyo
    );
  }
  // Capital 10,000 on 2026-01-05; sales 5,000; costs 2,000: cash 13,000.
  await post(usd, [
    await je(usd, '2026-01-05', 'VON-1', [
      { account: '1111', debit: '10000' },
      { account: '41111', credit: '10000' },
    ]),
    await je(usd, '2026-03-01', 'BH-1', [
      { account: '1111', debit: '5000' },
      { account: '5113', credit: '5000' },
    ]),
    await je(usd, '2026-04-01', 'CP-1', [
      { account: '6422', debit: '2000' },
      { account: '1111', credit: '2000' },
    ]),
  ]);
  t.pass('ready');
});

test('B01-DN in VND: assets at the closing rate, capital at its spot rate, profit at the average; the rest is 417 and its "of which"', async (t) => {
  const out = await read(usd, 'get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2026-12-31',
    translation: RATES,
  });
  t.equal(out.currency, 'VND');
  t.equal(
    out.translation.header,
    'Presented in VND, translated from the books in USD.'
  );
  t.equal(
    out.translation.rates,
    "Rates (VND per USD): assets and liabilities 26,000, at 2026-12-31; income and expenses 25,500, the year's average; capital at the rate on each contribution's date."
  );
  // 13,000 × 26,000; 10,000 × 25,000; 3,000 × 25,500; 338M − 250M − 76.5M.
  t.equal(
    line(out, '111').amounts.current,
    '338000000.00',
    '111: cash at the closing rate'
  );
  t.equal(
    line(out, '411a').amounts.current,
    '250000000.00',
    "411a: capital at its contribution's rate"
  );
  t.equal(
    line(out, '420b').amounts.current,
    '76500000.00',
    "420b: the year's profit at the average"
  );
  t.equal(
    line(out, '417').amounts.current,
    '11500000.00',
    '417: the translation difference'
  );
  const memo = line(out, '417a');
  t.deepEqual(
    [
      memo.label.en,
      memo.label.local,
      memo.memo,
      memo.amounts.current,
      memo.amounts.opening,
    ],
    [
      'of which: translation difference',
      'Trong đó: chênh lệch tỷ giá do chuyển đổi báo cáo tài chính',
      true,
      '11500000.00',
      '0.00',
    ],
    '417a right under 417, shown for information'
  );
  t.equal(
    out.lines.findIndex((l: Any) => l.code === '417a'),
    out.lines.findIndex((l: Any) => l.code === '417') + 1
  );
  t.equal(line(out, '280').amounts.current, '338000000.00');
  t.equal(line(out, '440').amounts.current, '338000000.00');
  t.ok(
    out.checks.every((c: Any) => c.ties),
    '280 = 440 in both columns'
  );
  t.deepEqual(
    out.leftOut,
    [],
    'the difference row is taken by 417, not left out'
  );
});

test('B01-DN without translation: in USD, as before', async (t) => {
  const out = await read(usd, 'get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2026-12-31',
  });
  t.equal(out.currency, 'USD');
  t.equal(out.translation, undefined);
  t.equal(line(out, '417a'), undefined);
  t.equal(line(out, '111').amounts.current, '13000.00');
});

test('B01-DN with rates missing: refused, each named, with its input', async (t) => {
  const err = await refusal(usd, {
    form: 'VN-B01-DN',
    asOf: '2026-12-31',
    translation: {},
  });
  t.equal(err.details?.reason, 'TRANSLATION_RATES_MISSING');
  t.equal(err.details?.field, 'translation');
  t.deepEqual(
    err.details.missing.map((m: Any) => m.input),
    ['closingRate', 'openingRate', 'averageRate', 'spotRates']
  );
  t.equal(
    err.message,
    'The books are in USD, so B01-DN in VND needs the closing rate at 2026-12-31, the closing rate at 2025-12-31, the average rate for 2026-01-01 – 2026-12-31 and a rate on or before 2026-01-05 for the movement on 41111. Give closingRate, openingRate, averageRate and spotRates.'
  );
});

test('B02-DN in VND: income and expenses at the period average; its comparative at the year before', async (t) => {
  const out = await read(usd, 'get_statutory_form', {
    form: 'VN-B02-DN',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    translation: { averageRate: '25500', comparativeAverageRate: '24000' },
  });
  t.equal(out.currency, 'VND');
  t.equal(
    line(out, '01').amounts.current,
    '127500000.00',
    '01: 5,000 × 25,500'
  );
  t.equal(line(out, '417a'), undefined, 'no "of which" on B02-DN');
  t.equal(
    out.translation.rates,
    "Rates (VND per USD): income and expenses 25,500, the period's average."
  );
  const missing = await refusal(usd, {
    form: 'VN-B02-DN',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    translation: { averageRate: '25500' },
  });
  t.deepEqual(
    missing.details.missing.map((m: Any) => m.input),
    ['comparativeAverageRate']
  );
});

test('B01-DN as CSV: the header and the rates under the date, and the "of which" row', async (t) => {
  const out = await read(usd, 'get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2026-12-31',
    format: 'csv',
    translation: RATES,
  });
  const rows = out.csv.split(/\r?\n/);
  t.ok(
    rows[2].includes('Presented in VND, translated from the books in USD.'),
    rows[2]
  );
  t.ok(rows[3].includes('Rates (VND per USD)'), rows[3]);
  const memo = rows.find((r: string) =>
    r.includes('Trong đó: chênh lệch tỷ giá do chuyển đổi báo cáo tài chính')
  );
  t.ok(memo?.includes('11500000'), `417a prints its figure: ${memo}`);
});

test("a year later: equity needs its VND at the year start, and unclosed income last year's average", async (t) => {
  const base = { form: 'VN-B01-DN', asOf: '2027-06-30' };
  const r1 = await refusal(usd, {
    ...base,
    translation: {
      closingRate: '26500',
      openingRate: '26000',
      averageRate: '26200',
    },
  });
  t.deepEqual(r1.details.missing, [
    { input: 'equityAtStart', words: "41111's VND at 2027-01-01" },
  ]);
  const r2 = await refusal(usd, {
    ...base,
    translation: {
      closingRate: '26500',
      openingRate: '26000',
      averageRate: '26200',
      equityAtStart: [{ account: '41111', amount: '250000000' }],
    },
  });
  t.equal(r2.details.missing[0].input, 'comparativeAverageRate');
  const out = await read(usd, 'get_statutory_form', {
    ...base,
    translation: {
      closingRate: '26500',
      openingRate: '26000',
      averageRate: '26200',
      comparativeAverageRate: '25500',
      equityAtStart: [{ account: '41111', amount: '250000000' }],
    },
  });
  t.equal(
    line(out, '411a').amounts.current,
    '250000000.00',
    "41111 at the year start's VND"
  );
  t.equal(line(out, '411a').amounts.opening, '250000000.00');
  t.equal(
    line(out, '111').amounts.opening,
    '338000000.00',
    'opening column at the opening rate'
  );
  t.ok(
    out.checks.every((c: Any) => c.ties),
    'ties in both columns'
  );
});

test('refused: a form Pacioli does not translate, and a company already in VND', async (t) => {
  const b03 = await refusal(usd, {
    form: 'VN-B03-DN',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    translation: { averageRate: '25500' },
  });
  t.equal(b03.details?.reason, 'TRANSLATION_NOT_FOR_FORM');
  t.equal(
    b03.message,
    'Pacioli presents VN-B01-DN and VN-B02-DN in VND from books in USD, not VN-B03-DN yet. Leave translation out to read it in USD.'
  );
  const inVnd = await refusal(vnd, {
    form: 'VN-B01-DN',
    asOf: '2026-12-31',
    translation: RATES,
  });
  t.equal(inVnd.details?.reason, 'BOOKS_IN_VND');
  t.equal(
    inVnd.message,
    'This company keeps its books in VND, so VN-B01-DN is in VND already: leave translation out.'
  );
});

/*
 * core2 r176b (verifier-2's S2-1): after a posted year-end close, the year
 * start moves last year's profit 4212 → 4211 at 4212's own book rate, so
 * 420a shows it at the VND it was shown at (not as a loss), and 417 is only
 * the year's translation difference. FY 2025, so the close can post.
 */
const closed = getTestFyo({ postingGate: approvalsPostingGate });

test('setup: a USD-books TT99 company, 2025 closed', async (t) => {
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(closed, {
      companyName: 'Công ty TNHH Mẫu USD 2025',
      bankName: 'Ngân hàng Mẫu',
      country: 'Vietnam',
      currency: 'USD',
      organizationType: 'tt99',
      fiscalYearStart: '2025-01-01',
      fiscalYearEnd: '2025-12-31',
    } as Any),
    closed
  );
  await post(closed, [
    await je(closed, '2025-01-05', 'VON-1', [
      { account: '1111', debit: '10000' },
      { account: '41111', credit: '10000' },
    ]),
    await je(closed, '2025-03-01', 'BH-1', [
      { account: '1111', debit: '5000' },
      { account: '5113', credit: '5000' },
    ]),
    await je(closed, '2025-04-01', 'CP-1', [
      { account: '6422', debit: '2000' },
      { account: '1111', credit: '2000' },
    ]),
  ]);
  const close = await write(closed, 'create_draft_closing_entries', {
    toDate: '2025-12-31',
  });
  const names = (close.drafts as Any[]).map((d) => d.name as string);
  await post(closed, names);
  t.ok(
    names.length >= 2,
    `the close and the year start posted: ${names.join(', ')}`
  );
});

test("the year after a close: 420a is last year's profit at its VND, 417 only the year's difference", async (t) => {
  const out = await read(closed, 'get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2026-06-30',
    translation: {
      closingRate: '26500',
      openingRate: '26000',
      averageRate: '26200',
      comparativeAverageRate: '25500',
      equityAtStart: [
        { account: '41111', amount: '250000000' },
        { account: '4212', amount: '76500000' },
      ],
    },
  });
  const at = (code: string) => {
    const a = line(out, code).amounts;
    return [a.current, a.opening];
  };
  t.deepEqual(
    at('111'),
    ['344500000.00', '338000000.00'],
    '111: 13,000 at 26,500 / 26,000'
  );
  t.deepEqual(at('411a'), ['250000000.00', '250000000.00']);
  t.deepEqual(
    at('420a'),
    ['76500000.00', '0.00'],
    "420a: 2025's profit, moved to 4211 at its own VND"
  );
  t.deepEqual(
    at('420b'),
    ['0.00', '76500000.00'],
    '420b: before the move, 2025 profit on 4212'
  );
  t.deepEqual(
    at('417'),
    ['18000000.00', '11500000.00'],
    '417: 344.5M − 250M − 76.5M; 338M − 250M − 76.5M'
  );
  t.deepEqual(at('417a'), ['18000000.00', '11500000.00']);
  t.ok(
    out.checks.every((c: Any) => c.ties),
    '280 = 440 in both columns'
  );
});

test('teardown: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(usd, __filename);
closeTestFyo(vnd, __filename);
closeTestFyo(closed, __filename);
