/**
 * #109 part 4 (task 109q): get_pit_finalisation (05/QTT-TNCN) and
 * get_fct_return (01/NTNN) on a synthetic TT133 company (rule 9: every
 * code, name and amount is made up).
 *
 * PIT 2026: one payroll run a quarter (March, June, September, December),
 * the same three people as testPitCitReturns (family deduction 15,500,000,
 * insurance 10.5%):
 * - NV001, resident, gross 40,000,000: insurance 4,200,000; assessable
 *   20,300,000; tax 2,410,000 a run;
 * - NV002, resident, gross 15,000,000: insurance 1,575,000; assessable 0;
 *   no tax;
 * - NN01, non-resident, gross 30,000,000: 20% → 6,000,000.
 * Year: [15] 3, [16] 2, [17] 2 = [18] 1 + [19] 1, [21] 2;
 * [22] 340,000,000 = 220,000,000 + 120,000,000; [30] 280,000,000 =
 * 160,000,000 + 120,000,000; [33] 33,640,000 = 9,640,000 + 24,000,000.
 * Annex 05-1 (residents): [26] 220,000,000; [30] 124,000,000 (4 × 2 ×
 * 15,500,000); [32] 23,100,000 (4 × 5,775,000); [34] 81,200,000;
 * [35] 9,640,000.
 *
 * FCT, August 2026 (rates: Circular 69/2025 Appendix I; Decree 320/2025
 * Art. 12.3):
 * - Alpha, consulting, price includes tax: 100,000,000 settled (90,000,000
 *   paid, 5,000,000 VAT and 5,000,000 CIT withheld in the same entry):
 *   VAT 5% → 5,000,000, CIT 5% → 5,000,000;
 * - Beta, machinery lease, price excludes tax, treaty relief 50% of CIT:
 *   45,000,000 paid → base 45,000,000 / (1 − 5% − 5%) = 50,000,000; VAT
 *   2,500,000; CIT 2,500,000 less 1,250,000 → 1,250,000; total 3,750,000;
 * - Gamma, named with no CIT line: undecided, no figures;
 * - Delta, a USD supplier not named: listed as a possible contractor.
 */
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { TAX_RETURN_PREVIEW_NOTE } from '../tools/pitReturn';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-pit-fin-fct-0123456';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = {
  agentId: 'pit-fin-fct-agent',
  reason: 'PIT finalisation and FCT test',
};
let seq = 0;
const k = (label: string) => `pit-fin-fct-${label}-${++seq}`;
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
const ind = (r: Any): Record<string, string | number> =>
  Object.fromEntries(r.indicators.map((i: Any) => [i.id, i.value]));

const NV001 = { code: 'NV001', grossPay: '40000000', dependants: 0 };
const NV002 = { code: 'NV002', grossPay: '15000000', dependants: 0 };
const NN01 = {
  code: 'NN01',
  grossPay: '30000000',
  insuranceSalary: '0',
  dependants: 0,
  resident: false,
};
const runOf = (period: string, employees: Any[] = [NV001, NV002, NN01]) => ({
  period,
  region: 'I',
  employees,
});
const MONTHS = ['2026-03', '2026-06', '2026-09', '2026-12'];
const YEAR_RUNS = MONTHS.map((m) => runOf(m));

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

test('a year of payroll posted, one run a quarter, and a PIT payment', async (t) => {
  const docs: Any[] = [];
  for (const m of MONTHS) {
    const out = await run('create_draft_vn_payroll_entry', {
      idempotencyKey: k('pay'),
      ...who,
      ...runOf(m),
      expenseAccount: '6421',
      referenceNumber: `BL-${m}`,
    });
    t.equal(out.run.totals.pit, '8410000', `${m}: 2,410,000 + 6,000,000`);
    docs.push({ schemaName: 'JournalEntry', name: out.journalEntry.name });
  }
  docs.push(
    await journal('2026-10-20', [
      { account: '3335', debit: '8410000' },
      { account: '1121-02', credit: '8410000' },
    ])
  );
  t.equal(await post(docs), 5, 'posted');
});

test('get_pit_finalisation 2026: Part I, the annex by code, ties to 3335 and the quarters', async (t) => {
  const r = await run('get_pit_finalisation', {
    year: 2026,
    runs: YEAR_RUNS,
    filedQuarters: [
      { quarter: '2026-Q3', taxWithheld: '8410000' },
      { quarter: '2026-Q4', taxWithheld: '8410000' },
    ],
  });
  t.equal(r.preview, TAX_RETURN_PREVIEW_NOTE, 'the preview sentence');
  t.equal(r.form, '05/QTT-TNCN');
  t.equal(r.year, 2026);
  t.deepEqual(
    ind(r),
    {
      15: 3,
      16: 2,
      17: 2,
      18: 1,
      19: 1,
      21: 2,
      22: '340000000.00',
      23: '220000000.00',
      24: '120000000.00',
      30: '280000000.00',
      31: '160000000.00',
      32: '120000000.00',
      33: '33640000.00',
      34: '9640000.00',
      35: '24000000.00',
    },
    'every indicator, by hand'
  );
  t.equal(
    r.indicators.find((i: Any) => i.id === '30').basis,
    'secondary',
    '[30] read as the people withheld from, as 05/KK’s [29]'
  );
  t.deepEqual(
    r.notFilled.flatMap((n: Any) => n.ids),
    [
      '20',
      '25',
      '36',
      '26',
      '27',
      '28',
      '29',
      '37',
      '38',
      '39',
      '40',
      '41',
      '42',
      '43',
      '44',
      '45',
    ],
    'what the books don’t tell, Part II among it'
  );

  // The annex 05-1: residents by anonymous code, never a name.
  t.equal(r.annex.form, '05-1/BK-QTT-TNCN');
  t.deepEqual(
    r.annex.rows.map((x: Any) => [
      x.code,
      x['12'],
      x['15'],
      x['16'],
      x['18'],
      x['20'],
      x['21'],
    ]),
    [
      [
        'NV001',
        '160000000.00',
        0,
        '62000000.00',
        '16800000.00',
        '81200000.00',
        '9640000.00',
      ],
      ['NV002', '60000000.00', 0, '62000000.00', '6300000.00', '0.00', '0.00'],
    ],
    'one row per resident'
  );
  t.notOk(
    JSON.stringify(r.annex).includes('NN01'),
    'the non-resident is not on 05-1 (05-2 is the flat-rate annex)'
  );
  t.deepEqual(
    r.annex.totals,
    {
      26: '220000000.00',
      27: '0.00',
      28: '0.00',
      29: 0,
      30: '124000000.00',
      32: '23100000.00',
      34: '81200000.00',
      35: '9640000.00',
    },
    'the annex totals by code'
  );
  t.ok(
    r.annex.notFilled.some((n: Any) => n.ids.includes('31')),
    'charity [31] and the like: not in the runs'
  );

  // The four quarters.
  t.deepEqual(
    r.quarters.map((q: Any) => [q.quarter, q.fromRuns, q.form]),
    [
      ['2026-Q1', '8410000.00', 'before Circular 89/2026 (Art. 100.1)'],
      ['2026-Q2', '8410000.00', 'before Circular 89/2026 (Art. 100.1)'],
      ['2026-Q3', '8410000.00', '05/KK-TNCN'],
      ['2026-Q4', '8410000.00', '05/KK-TNCN'],
    ],
    'each quarter from the runs'
  );
  t.equal(r.quartersTotal, '33640000.00', 'the quarters add to [33]');
  t.equal(r.quarters[2].filed, '8410000.00', 'Q3 as filed');
  t.equal(r.quarters[2].ties, true);
  t.equal(r.quarters[0].filed, null, 'Q1: none given');
  const q3 = await run('get_pit_return', {
    period: '2026-Q3',
    runs: [runOf('2026-09')],
  });
  t.equal(
    q3.indicators.find((i: Any) => i.id === '42').value,
    r.quarters[2].fromRuns,
    'Q3 = get_pit_return’s [42]'
  );

  // The year's tie to 3335.
  t.equal(r.ledger.ties, true, 'ties to 3335');
  t.deepEqual(
    r.ledger.months.map((m: Any) => [m.month, m.fromRuns, m.ledger]),
    MONTHS.map((m) => [m, '8410000.00', '8410000.00'])
  );
  t.equal(r.ledger.withheld, '33640000.00');
  t.equal(r.ledger.paymentsLeftOut.length, 1, 'the payment left out');
  t.deepEqual(r.issues, [], 'no issue');
  t.ok(
    r.partII && /08\/UQ-QTT-TNCN/.test(r.partII.why),
    'Part II says what it needs'
  );
});

test('get_pit_finalisation: a quarter filed differently, and a year that differs from 3335, are named', async (t) => {
  const r = await run('get_pit_finalisation', {
    year: 2026,
    runs: YEAR_RUNS,
    filedQuarters: [{ quarter: '2026-Q2', taxWithheld: '8000000' }],
  });
  const q2 = r.quarters.find((q: Any) => q.quarter === '2026-Q2');
  t.equal(q2.ties, false);
  t.equal(q2.difference, '-410000.00', 'filed 410,000 less than the runs');
  const issue = r.issues.find((i: Any) => i.code === 'QUARTER_DIFFERS');
  t.deepEqual(issue.quarters, ['2026-Q2'], 'the quarter named');
  t.ok(
    /2026-Q2: filed 8000000.00 against the runs' 8410000.00/.test(issue.message)
  );

  // December's run as told differs from what was posted.
  const dec = runOf('2026-12', [
    { ...NV001, grossPay: '41000000' },
    NV002,
    NN01,
  ]);
  const r2 = await run('get_pit_finalisation', {
    year: 2026,
    runs: [...YEAR_RUNS.slice(0, 3), dec],
  });
  t.equal(r2.ledger.ties, false);
  const diff = r2.issues.find((i: Any) => i.code === 'LEDGER_DIFFERS');
  t.deepEqual(diff.months, ['2026-12'], 'December named');
});

test('v2 agent-dev S4-1: a person resident in one run and not in another, in words', async (t) => {
  const flip = [
    runOf('2026-03', [NV001]),
    runOf('2026-06', [{ ...NV001, resident: false, insuranceSalary: '0' }]),
  ];
  for (const [tool, input] of [
    ['get_pit_finalisation', { year: 2026, runs: flip }],
    [
      'get_pit_return',
      {
        period: '2026-Q3',
        runs: [
          runOf('2026-07', [NV001]),
          runOf('2026-08', [
            { ...NV001, resident: false, insuranceSalary: '0' },
          ]),
        ],
      },
    ],
  ] as const) {
    const e = await refusal(tool, input);
    t.equal(e?.code, 'VALIDATION_ERROR', `${tool}: refused`);
    t.ok(
      /NV001 is a resident in another run of 2026(-Q3)?; a person is one or the other for the return/.test(
        JSON.stringify(e?.details)
      ),
      `${tool}: the words`
    );
  }
});

test('get_pit_finalisation: refusals in words', async (t) => {
  const early = await refusal('get_pit_finalisation', {
    year: 2025,
    runs: [runOf('2025-12')],
  });
  t.equal(early?.code, 'BUSINESS_RULE_VIOLATION');
  t.equal(early?.details?.reason, 'PIT_FINALISATION_FORM_NOT_VERIFIED');
  t.ok(/Circular 89\/2026/.test(early?.message ?? ''), 'names the circular');
  t.ok(/Art\. 100\.1/.test(early?.message ?? ''), 'and the article');
  t.equal(early?.details?.preview, TAX_RETURN_PREVIEW_NOTE);

  const outside = await refusal('get_pit_finalisation', {
    year: 2026,
    runs: [runOf('2027-01')],
  });
  t.equal(outside?.code, 'VALIDATION_ERROR');
  t.ok(
    JSON.stringify(outside?.details).includes('is not a month of 2026'),
    'a run outside the year'
  );

  const badQuarter = await refusal('get_pit_finalisation', {
    year: 2026,
    runs: YEAR_RUNS,
    filedQuarters: [{ quarter: '2027-Q1', taxWithheld: '1' }],
  });
  t.equal(badQuarter?.code, 'VALIDATION_ERROR');
  t.ok(
    JSON.stringify(badQuarter?.details).includes('not a quarter of 2026'),
    'a quarter outside the year'
  );
});

// ---------------------------------------------------------------- FCT

const ALPHA = 'Alpha Consulting Pte (synthetic)';
const BETA = 'Beta Leasing GmbH (synthetic)';
const GAMMA = 'Gamma Services Ltd (synthetic)';
const DELTA = 'Delta Trading Inc (synthetic)';
const CONTRACTORS = [
  {
    party: ALPHA,
    vatGroup: 'services',
    citLine: 'services',
    priceIncludesTax: true,
    treatyCitReliefPercent: 0,
  },
  {
    party: BETA,
    vatGroup: 'services',
    citLine: 'machineryLease',
    priceIncludesTax: false,
    treatyCitReliefPercent: 50,
  },
  { party: GAMMA, vatGroup: 'services', priceIncludesTax: true },
];

test('FCT: foreign contractors billed, paid and withheld in August 2026', async (t) => {
  for (const name of [ALPHA, BETA, GAMMA])
    await run('create_party', {
      idempotencyKey: k('party'),
      ...who,
      name,
      role: 'Supplier',
    });
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: DELTA,
      role: 'Supplier',
      defaultAccount: accountName('331'),
      currency: 'USD',
    })
    .sync();
  const docs = [
    // Alpha: billed 100,000,000; paid net, taxes withheld in one entry.
    await journal('2026-08-05', [
      { account: '64227', debit: '100000000' },
      { account: '331', credit: '100000000', party: ALPHA },
    ]),
    await journal('2026-08-20', [
      { account: '331', debit: '100000000', party: ALPHA },
      { account: '1121-02', credit: '90000000' },
      { account: '33311', credit: '5000000' },
      { account: '3334', credit: '5000000' },
    ]),
    // Beta: billed and paid 45,000,000 net; the taxes are the company's.
    await journal('2026-08-10', [
      { account: '64227', debit: '45000000' },
      { account: '331', credit: '45000000', party: BETA },
    ]),
    await journal('2026-08-25', [
      { account: '331', debit: '45000000', party: BETA },
      { account: '1121-02', credit: '45000000' },
    ]),
    await journal('2026-08-25', [
      { account: '64227', debit: '3750000' },
      { account: '331', credit: '3750000', party: BETA },
    ]),
    await journal('2026-08-26', [
      { account: '331', debit: '3750000', party: BETA },
      { account: '33311', credit: '2500000' },
      { account: '3334', credit: '1250000' },
    ]),
    // Gamma and Delta: paid.
    await journal('2026-08-12', [
      { account: '331', debit: '10000000', party: GAMMA },
      { account: '1121-02', credit: '10000000' },
    ]),
    await journal('2026-08-14', [
      { account: '331', debit: '7000000', party: DELTA },
      { account: '1121-02', credit: '7000000' },
    ]),
  ];
  t.equal(await post(docs), docs.length, 'posted');
});

test('get_fct_return 2026-08: 01/NTNN Part I by contractor, tied to 3331 and 3334', async (t) => {
  const r = await run('get_fct_return', {
    period: '2026-08',
    contractors: CONTRACTORS,
  });
  t.equal(r.preview, TAX_RETURN_PREVIEW_NOTE);
  t.equal(r.form, '01/NTNN');
  t.equal(r.method, 'direct');
  const by = Object.fromEntries(r.contractors.map((c: Any) => [c.party, c]));
  const cols = (c: Any) => [
    c.columns['5'],
    c.columns['7'],
    c.columns['8'],
    c.columns['9'],
    c.columns['10'],
    c.columns['11'],
    c.columns['12'],
    c.columns['13'],
    c.columns['14'],
  ];
  t.deepEqual(
    cols(by[ALPHA]),
    [
      '90000000.00',
      '100000000.00',
      5,
      '5000000.00',
      '100000000.00',
      5,
      '0.00',
      '5000000.00',
      '10000000.00',
    ],
    'Alpha: the price includes tax'
  );
  t.deepEqual(
    cols(by[BETA]),
    [
      '45000000.00',
      '50000000.00',
      5,
      '2500000.00',
      '50000000.00',
      5,
      '1250000.00',
      '1250000.00',
      '3750000.00',
    ],
    'Beta: grossed up once, 45,000,000 / 0.90; half the CIT by treaty'
  );
  t.equal(by[BETA].grossUp, 'net / (1 − 5% − 5%)', 'the gross-up said');
  t.deepEqual(
    by[ALPHA].payments.map((p: Any) => [p.date, p.paid]),
    [['2026-08-20', '90000000.00']],
    'the payment row'
  );
  t.equal(
    by[ALPHA].vatRate.source,
    'Circular 69/2025/TT-BTC, Appendix I, group 2'
  );
  t.ok(
    /Decree 320\/2025\/NĐ-CP, Art\. 12\.3\(a\)/.test(by[ALPHA].citRate.source)
  );
  t.ok(
    /Art\. 12\.3\(đ\)/.test(by[BETA].citRate.source),
    'machinery lease: (đ)'
  );
  t.ok(by[ALPHA].citRate.read, 'how the rate was read');
  t.deepEqual(r.totals, {
    9: '7500000.00',
    12: '1250000.00',
    13: '6250000.00',
    14: '13750000.00',
  });

  // What the books can't decide.
  t.deepEqual(
    r.undecided.map((u: Any) => [u.party, u.missing]),
    [[GAMMA, ['citLine', 'treatyCitReliefPercent']]],
    'Gamma: no CIT line and no word on a treaty'
  );
  t.equal(r.undecided[0].paid, '10000000.00', 'its payment, without a tax');
  t.deepEqual(
    r.possibleContractors.map((p: Any) => [p.party, p.currency, p.paid]),
    [[DELTA, 'USD', '7000000.00']],
    'a USD supplier paid in the month and not named'
  );

  // The tie.
  t.equal(r.ledger.ties, true, 'ties');
  t.deepEqual(
    [by[ALPHA].ledger.vat, by[ALPHA].ledger.cit, by[ALPHA].ledger.ties],
    ['5000000.00', '5000000.00', true]
  );
  t.deepEqual(
    [by[BETA].ledger.vat, by[BETA].ledger.cit, by[BETA].ledger.ties],
    ['2500000.00', '1250000.00', true]
  );
  t.deepEqual(
    r.issues.map((i: Any) => i.code),
    ['FCT_UNDECIDED'],
    'Gamma named'
  );
});

test('get_fct_return: a difference and an unattributed entry on 3334 are named', async (t) => {
  const stray = await journal('2026-08-28', [
    { account: '64225', debit: '300000' },
    { account: '3334', credit: '300000' },
  ]);
  t.equal(await post([stray]), 1, 'posted');
  const r = await run('get_fct_return', {
    period: '2026-08',
    // Alpha said to be a royalty (10%): the ledger withheld 5%.
    contractors: [{ ...CONTRACTORS[0], citLine: 'royalties' }, CONTRACTORS[1]],
  });
  t.equal(r.ledger.ties, false);
  const alpha = r.contractors.find((c: Any) => c.party === ALPHA);
  t.equal(alpha.columns['13'], '10000000.00', '10% of 100,000,000');
  t.equal(alpha.ledger.ties, false);
  const diff = r.issues.find((i: Any) => i.code === 'LEDGER_DIFFERS');
  t.ok(diff, 'named');
  t.ok(
    diff.message.includes(
      `${ALPHA}: CIT credited 5000000.00 against 10000000.00`
    ),
    'the contractor and both figures'
  );
  t.deepEqual(
    r.ledger.unattributed.map((d: Any) => [d.name, d.amount]),
    [[stray.name, '300000.00']],
    'the stray 3334 credit, naming no contractor'
  );
  t.ok(r.issues.some((i: Any) => i.code === 'FCT_TAX_UNATTRIBUTED'));
  t.deepEqual(r.undecided, [], 'Gamma not named: not undecided');
  t.deepEqual(
    r.possibleContractors.map((p: Any) => p.party),
    [DELTA],
    'only a foreign-currency supplier is suggested, not Gamma'
  );
});

// v2 (lead, after v1): the verifier's S3-1, agent-dev's S3-1 and S4-1.
test('v2 S3-1: one entry paying two contractors is split by their payable lines, not given whole to each', async (t) => {
  const shared = await journal('2026-09-15', [
    { account: '331', debit: '100000000', party: ALPHA },
    { account: '331', debit: '50000000', party: BETA },
    { account: '1121-02', credit: '135000000' },
    { account: '33311', credit: '7500000' },
    { account: '3334', credit: '7500000' },
  ]);
  t.equal(await post([shared]), 1, 'posted');
  const both = [
    CONTRACTORS[0],
    {
      ...CONTRACTORS[1],
      citLine: 'services',
      priceIncludesTax: true,
      treatyCitReliefPercent: 0,
    },
  ];
  const r = await run('get_fct_return', {
    period: '2026-09',
    contractors: both,
  });
  const by = Object.fromEntries(r.contractors.map((c: Any) => [c.party, c]));
  t.deepEqual(
    [
      by[ALPHA].columns['5'],
      by[ALPHA].columns['7'],
      by[ALPHA].columns['9'],
      by[ALPHA].columns['13'],
    ],
    ['90000000.00', '100000000.00', '5000000.00', '5000000.00'],
    'Alpha: two thirds of the money and the taxes'
  );
  t.deepEqual(
    [
      by[BETA].columns['5'],
      by[BETA].columns['7'],
      by[BETA].columns['9'],
      by[BETA].columns['13'],
    ],
    ['45000000.00', '50000000.00', '2500000.00', '2500000.00'],
    'Beta: one third'
  );
  t.deepEqual(
    [
      by[ALPHA].ledger.vat,
      by[ALPHA].ledger.cit,
      by[BETA].ledger.vat,
      by[BETA].ledger.cit,
    ],
    ['5000000.00', '5000000.00', '2500000.00', '2500000.00'],
    'each contractor’s share of the tax credits'
  );
  t.equal(r.ledger.ties, true, 'no false LEDGER_DIFFERS');
  t.notOk(r.issues.some((i: Any) => i.code === 'LEDGER_DIFFERS'));
  const sharedIssue = r.issues.find((i: Any) => i.code === 'FCT_SHARED_ENTRY');
  t.ok(sharedIssue, 'the shared entry is named');
  t.deepEqual(sharedIssue?.entries, [shared.name]);
  t.equal(by[ALPHA].payments[0].shared, true, 'the row says it is a share');

  // A remainder that doesn't divide goes to the last party, so the shares add up.
  const odd = await journal('2026-10-05', [
    { account: '331', debit: '1', party: ALPHA },
    { account: '331', debit: '2', party: BETA },
    { account: '1121-02', credit: '1' },
    { account: '33311', credit: '1' },
    { account: '3334', credit: '1' },
  ]);
  t.equal(await post([odd]), 1, 'posted');
  const r2 = await run('get_fct_return', {
    period: '2026-10',
    contractors: both,
  });
  const paid = r2.contractors.map((c: Any) => Number(c.columns['5']));
  t.equal(
    paid.reduce((a: number, b: number) => a + b, 0),
    1,
    'the shares of 1 đồng add to 1'
  );
});

test('v2 agent-dev S3-1: the ledger is read by account, never whole', async (t) => {
  const db = fyo.db as Any;
  const original = db.getAllRaw;
  const unfiltered: string[] = [];
  db.getAllRaw = function (schema: string, options: Any = {}) {
    if (schema === 'AccountingLedgerEntry' && !options?.filters?.account)
      unfiltered.push(JSON.stringify(options?.filters ?? {}));
    return original.call(this, schema, options);
  };
  try {
    await run('get_fct_return', {
      period: '2026-08',
      contractors: CONTRACTORS,
    });
  } finally {
    db.getAllRaw = original;
  }
  t.deepEqual(unfiltered, [], 'every ledger read names its accounts');
});

test('v2 S4-1: a named contractor with nothing in the month is listed at zero', async (t) => {
  const r = await run('get_fct_return', {
    period: '2026-07',
    contractors: [CONTRACTORS[0], CONTRACTORS[2]],
  });
  t.deepEqual(
    r.contractors.map((c: Any) => [
      c.party,
      c.movement,
      c.columns['5'],
      c.columns['14'],
      c.ledger.ties,
    ]),
    [[ALPHA, false, '0.00', '0.00', true]],
    'Alpha: listed, nothing paid or withheld'
  );
  t.deepEqual(
    r.undecided.map((u: Any) => [u.party, u.movement, u.paid]),
    [[GAMMA, false, '0.00']],
    'Gamma: undecided, and nothing in the month'
  );
  t.deepEqual(r.totals['14'], '0.00');
});

test('get_fct_return: refusals in words', async (t) => {
  const early = await refusal('get_fct_return', {
    period: '2026-06',
    contractors: CONTRACTORS,
  });
  t.equal(early?.code, 'BUSINESS_RULE_VIOLATION');
  t.equal(early?.details?.reason, 'FCT_RETURN_FORM_NOT_VERIFIED');
  t.ok(/Circular 89\/2026/.test(early?.message ?? ''));

  const quarter = await refusal('get_fct_return', {
    period: '2026-Q3',
    contractors: CONTRACTORS,
  });
  t.equal(quarter?.details?.reason, 'FCT_RETURN_MONTHLY_ONLY');
  t.ok(/\[01b\]/.test(quarter?.message ?? ''), 'names the form’s month box');

  const unknown = await refusal('get_fct_return', {
    period: '2026-08',
    contractors: [{ ...CONTRACTORS[0], party: 'Nobody (synthetic)' }],
  });
  t.equal(unknown?.code, 'VALIDATION_ERROR');
  t.ok(JSON.stringify(unknown?.details).includes('Nobody (synthetic)'));

  const twice = await refusal('get_fct_return', {
    period: '2026-08',
    contractors: [CONTRACTORS[0], CONTRACTORS[0]],
  });
  t.equal(twice?.code, 'VALIDATION_ERROR', 'a contractor named twice');
});

closeTestFyo(fyo, __filename);
