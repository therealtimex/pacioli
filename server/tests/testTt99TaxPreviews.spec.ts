/**
 * agent r187 (#110, #109): every Vietnamese tax preview on a Circular 99
 * company (organization type tt99): 01/GTGT, 05/KK-TNCN, 05/QTT-TNCN, the
 * CIT quarters, 03/TNDN and 01/NTNN. They read accounts, which Circular
 * 99's chart has with the same codes; where 03/TNDN and the Decree 141
 * check read B02-DNN (a Circular 133 form), a tt99 company reads its own
 * B02-DN (core2 r123). Synthetic figures only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { decideBatch } from 'agent-tools/batches';
import { invokeAgentTool } from 'agent-tools/invoke';
import { approvalsPostingGate } from 'agent-tools/postingGate';
import {
  closeCore,
  NewCompanyOptions,
  resolveSetupWizardOptions,
} from 'server/core';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-tt99-tax-0123456789';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
delete process.env.PACIOLI_AGENT_TOOL_TOKEN;

const opened: Fyo[] = [];
let fyo: Fyo;
let bank = '';
const who = { agentId: 'tt99-tax-agent', reason: 'tt99 tax previews test' };
let seq = 0;
const k = (label: string) => `tt99-tax-${label}-${++seq}`;
const ALPHA = 'Alpha Consulting Pte (synthetic)';
const CONTRACTORS = [
  {
    party: ALPHA,
    vatGroup: 'services',
    citLine: 'services',
    priceIncludesTax: true,
    treatyCitReliefPercent: 0,
  },
];
const NV001 = { code: 'NV001', grossPay: '40000000', dependants: 0 };
const NV002 = { code: 'NV002', grossPay: '15000000', dependants: 0 };
const runOf = (period: string) => ({
  period,
  // Paid within its own month.
  payrollDate: `${period}-28`,
  region: 'I',
  employees: [NV001, NV002],
});

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function journal(date: string, lines: Record<string, string>[]) {
  const je = await run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date,
    lines: lines.map((l) =>
      l.account === 'BANK' ? { ...l, account: bank } : l
    ),
  });
  return {
    schemaName: 'JournalEntry',
    name: (je.name ?? je.draft?.name) as string,
  };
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
const ind = (r: Any, id: string) =>
  (r.indicators as Any[]).find((i) => i.id === id);
const codes = (r: Any) => ((r.issues ?? []) as Any[]).map((i) => i.code);

test('setup: a tt99 company, a contractor, and its year of books', async (t) => {
  fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Công ty Mẫu Thông tư 99',
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    organizationType: 'tt99',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  const banks = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  bank = banks[0].name;
  await run('create_party', {
    idempotencyKey: k('party'),
    ...who,
    name: ALPHA,
    role: 'Supplier',
  });

  const docs: Any[] = [];
  // 2026's income statement on Circular 99's accounts (đồng):
  // 511 2,000m; 521 100m; 632 900m; 515 20m; 635 10m; 641 50m; 6421 300m;
  // 711 30m; 811 40m: A1 = 1,900 − 900 + 20 − 10 − 50 − 300 + 30 − 40 = 650m.
  // 627 7m, a production cost not carried to 154: not counted, listed.
  for (const [date, lines] of [
    [
      '2026-02-10',
      [
        { account: 'BANK', debit: '2000000000' },
        { account: '5113', credit: '2000000000' },
      ],
    ],
    [
      '2026-02-20',
      [
        { account: '521', debit: '100000000' },
        { account: 'BANK', credit: '100000000' },
      ],
    ],
    [
      '2026-03-05',
      [
        { account: '632', debit: '900000000' },
        { account: '1561', credit: '900000000' },
      ],
    ],
    [
      '2026-04-10',
      [
        { account: 'BANK', debit: '20000000' },
        { account: '515', credit: '20000000' },
      ],
    ],
    [
      '2026-04-12',
      [
        { account: '635', debit: '10000000' },
        { account: 'BANK', credit: '10000000' },
      ],
    ],
    [
      '2026-05-08',
      [
        { account: '6411', debit: '50000000' },
        { account: 'BANK', credit: '50000000' },
      ],
    ],
    [
      '2026-05-09',
      [
        { account: '6427', debit: '300000000' },
        { account: 'BANK', credit: '300000000' },
      ],
    ],
    [
      '2026-06-15',
      [
        { account: 'BANK', debit: '30000000' },
        { account: '711', credit: '30000000' },
      ],
    ],
    [
      '2026-06-16',
      [
        { account: '811', debit: '40000000' },
        { account: 'BANK', credit: '40000000' },
      ],
    ],
    [
      '2026-06-20',
      [
        { account: '6277', debit: '7000000' },
        { account: 'BANK', credit: '7000000' },
      ],
    ],
    // CIT set aside each quarter (821) and paid.
    [
      '2026-03-31',
      [
        { account: '82111', debit: '30000000' },
        { account: '3334', credit: '30000000' },
      ],
    ],
    [
      '2026-04-25',
      [
        { account: '3334', debit: '30000000' },
        { account: 'BANK', credit: '30000000' },
      ],
    ],
    // Alpha, a foreign contractor: billed 100m, paid net, taxes withheld.
    [
      '2026-08-05',
      [
        { account: '6427', debit: '100000000' },
        { account: '331', credit: '100000000', party: ALPHA },
      ],
    ],
    [
      '2026-08-20',
      [
        { account: '331', debit: '100000000', party: ALPHA },
        { account: 'BANK', credit: '90000000' },
        { account: '33311', credit: '5000000' },
        { account: '3334', credit: '5000000' },
      ],
    ],
  ] as [string, Record<string, string>[]][])
    docs.push(await journal(date, lines));
  // Payroll, one run in each of July and August.
  for (const m of ['2026-07', '2026-08']) {
    const out = await run('create_draft_vn_payroll_entry', {
      idempotencyKey: k('pay'),
      ...who,
      ...runOf(m),
      expenseAccount: '6421',
      referenceNumber: `BL-${m}`,
    });
    docs.push({ schemaName: 'JournalEntry', name: out.journalEntry.name });
  }
  t.equal(await post(docs), docs.length, `${docs.length} entries posted`);
});

const accountOf = async (code: string) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: code },
    })) as { name: string }[]
  )[0]?.name;

test('payroll on tt99: unemployment insurance on 3386, Circular 99’s account (3385 is Circular 133’s)', async (t) => {
  const a3386 = await accountOf('3386');
  t.equal(await accountOf('3385'), undefined, 'no 3385 on the chart');
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['credit'],
    filters: { account: a3386, reverted: false },
  })) as { credit: unknown }[];
  t.equal(
    rows.reduce((a, r) => a + Number(r.credit), 0),
    2 * 2 * 550000,
    'two months, employee 1% + employer 1% of 55,000,000'
  );
  const m = await run('set_payroll_mapping', {
    idempotencyKey: k('map'),
    ...who,
    name: 'Default',
    preset: 'vn-tt133',
    expenseAccount: '6421',
    bankAccount: bank,
  });
  t.deepEqual(
    (m.mapping.columns as Any[])
      .filter((c) => /Bhtn$/.test(c.column))
      .map((c) => c.account),
    [a3386, a3386],
    'the import preset takes 3386 too'
  );
});

test('01/GTGT on tt99: answered, and the FCT VAT goes into [23]/[24]/[25]', async (t) => {
  const r = await run('get_vat_return', {
    period: '2026-08',
    fctContractors: CONTRACTORS,
  });
  t.equal(r.form, '01/GTGT', 'answered');
  t.deepEqual(
    [ind(r, '24')?.ofWhichFct, ind(r, '25')?.ofWhichFct],
    ['5000000.00', '5000000.00'],
    'Alpha’s 5,000,000 withheld VAT, from 33311/331 on the Circular 99 chart'
  );
});

test('05/KK-TNCN and 05/QTT-TNCN on tt99: tied to 3335 on the Circular 99 chart', async (t) => {
  const q = await run('get_pit_return', {
    period: '2026-Q3',
    runs: [runOf('2026-07'), runOf('2026-08')],
  });
  t.deepEqual([q.form, q.ledger.ties], ['05/KK-TNCN', true], '05/KK: ties');
  const y = await run('get_pit_finalisation', {
    year: 2026,
    runs: [runOf('2026-07'), runOf('2026-08')],
  });
  t.deepEqual([y.form, y.ledger.ties], ['05/QTT-TNCN', true], '05/QTT: ties');
});

test('01/NTNN on tt99: Alpha’s VAT and CIT from 3331 and 3334', async (t) => {
  const r = await run('get_fct_return', {
    period: '2026-08',
    contractors: CONTRACTORS,
  });
  const a = (r.contractors as Any[]).find((c) => c.party === ALPHA);
  t.deepEqual(
    [a.ledger.vat, a.ledger.cit, r.ledger.ties],
    ['5000000.00', '5000000.00', true],
    'answered and tied'
  );
});

test('the CIT quarters on tt99: answered; the Decree 141 check reads B02-DN', async (t) => {
  const r = await run('get_cit_quarters', {
    year: 2026,
    annualEstimate: '130000000',
    fctPayments: [],
  });
  t.equal(r.quarters[0].setAside, '30000000.00', 'Q1 set aside on 821');
  t.deepEqual(
    (r.ledger.fct.withheld as Any[]).map((w) => w.parties),
    [[ALPHA]],
    'Alpha’s CIT withheld, not the company’s'
  );
  t.equal(
    r.exemption?.priorYearRevenue?.total,
    '0',
    '2025: nothing on the books'
  );
  t.equal(
    r.exemption?.priorYearRevenue?.from?.slice(0, 31),
    'B02-DN 2025, lines 10 + 22 + 31',
    'read from its own B02-DN (financial income is line 22 there)'
  );
  t.ok(codes(r).includes('CIT_EXEMPTION_CHECK'), 'CIT_EXEMPTION_CHECK');
});

test('03/TNDN on tt99: A1 and the net revenue are its own B02-DN’s lines 50 and 10', async (t) => {
  const r = await run('get_cit_return', { year: 2026, fctPayments: [] });
  const a1 = ind(r, 'A1');
  t.equal(
    a1.value,
    '416350000.00',
    'A1: 650,000,000 − Alpha 100,000,000 − payroll 2 × (55,000,000 + 21.5% 11,825,000); 6277, a production cost, isn’t on B02-DN'
  );
  t.equal(a1.from, 'B02-DN line 50', 'A1 names its form');
  const b02 = await run('get_statutory_form', {
    form: 'VN-B02-DN',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  const line = (code: string) =>
    (b02.lines as Any[]).find((l) => l.code === code)?.amounts?.current;
  t.equal(Number(line('50')), Number(a1.value), 'the same as B02-DN line 50');
  t.equal(Number(line('10')), 1900000000, 'B02-DN line 10: 2,000m − 521 100m');
  const rate = (r.issues as Any[]).find((i) => i.code === 'CIT_RATE_CHECK');
  t.deepEqual(
    [rate?.why, rate?.priorYear, r.rateCheck.priorYearTotal],
    ['nothingBooked', 2025, '0'],
    'the rate goes by 2025, which the books don’t hold, not by 2026’s line 10'
  );
  t.ok(/: B02-DN, 3334/.test(r.note), 'the note names the form');
});

test('cleanup', async (t) => {
  for (const f of opened) await f.close().catch(() => undefined);
  await closeCore();
  t.end();
});
