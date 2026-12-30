/** Issue128 piece5: synthetic USD books and document-based VND CIT. */
import test from 'tape';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'USD' });
const TOKEN = 'sample-cit128-approver-token';
let seq = 0;
const read = async (name: string, args: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, name, args)).result as Any;
const write = (name: string, args: Record<string, unknown>) =>
  read(name, {
    idempotencyKey: `cit128-${++seq}`,
    agentId: 'sample-agent',
    reason: 'Synthetic document CIT preview',
    ...args,
  });
async function post(names: string[]) {
  const request = await write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await decideBatch(
    fyo,
    request.batch.id,
    {
      decision: 'approve',
      approverId: 'sample-owner',
      approverKind: 'human',
      reason: 'Reviewed synthetic documents',
    },
    TOKEN
  );
  return write('submit_batch', { batchId: request.batch.id });
}
async function journal(date: string, lines: Record<string, string>[]) {
  const r = await write('create_draft_journal_entry', { date, lines });
  return r.name as string;
}
async function refuse(name: string, args: Record<string, unknown>) {
  try {
    await read(name, args);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error('Expected complete missing-rate refusal');
}
const names: string[] = [];
const values = (r: Any) =>
  Object.fromEntries(r.indicators.map((i: Any) => [i.id, i.value]));
test('USD CIT: approved income, expense, provision and payment each carry their own rate', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  names.push(
    await journal('2026-07-01', [
      { account: '1121-02', debit: '1000' },
      { account: '5113-05', credit: '1000' },
    ]),
    await journal('2026-08-01', [
      { account: '1121-02', debit: '2000' },
      { account: '5113-05', credit: '2000' },
    ]),
    await journal('2026-08-20', [
      { account: '64227', debit: '400' },
      { account: '1121-02', credit: '400' },
    ]),
    await journal('2026-09-30', [
      { account: '821', debit: '500' },
      { account: '3334', credit: '500' },
    ]),
    await journal('2026-10-10', [
      { account: '3334', debit: '300' },
      { account: '1121-02', credit: '300' },
    ])
  );
  t.equal((await post(names)).posted, 5);
  await write('set_vnd_rates', {
    rates: names.map((referenceName, i) => ({
      referenceType: 'JournalEntry',
      referenceName,
      rate: ['25000', '26000', '25500', '25000', '26000'][i],
      source: `Sample CIT source ${i + 1}`,
    })),
  });
});
test('USD CIT quarters use VND amounts and estimates, with an explicitly USD ledger check', async (t) => {
  const r = await read('get_cit_quarters', {
    year: 2026,
    annualEstimate: '20000000',
    priorYearInQ1: '0',
  });
  t.equal(r.currency, 'VND');
  t.equal(r.quarters[2].setAside, '12500000.00');
  t.equal(r.yearTotals.provisionalPaid, '7800000.00');
  t.equal(r.yearTotals.requiredShare.amount, '16000000.00');
  t.equal(r.yearTotals.meetsShare, false);
  t.equal(r.ledger.currency, 'USD');
  t.equal(r.ledger.closing, '200.00');
});
test('USD CIT annual profit and tax are VND, and G2 reads VND payment allocations', async (t) => {
  const r = await read('get_cit_return', {
    year: 2026,
    rate: '20',
    priorYearInQ1: '0',
  });
  const v = values(r);
  t.equal(r.currency, 'VND');
  t.equal(v.A1, '66800000.00');
  t.equal(v.C9, '13360000.00');
  t.equal(v.G2, '7800000.00');
  t.equal(v.I1, '5560000.00');
  t.ok(r.vndFrom.documents.some((d: Any) => d.referenceName === names[0]));
  t.ok(r.vndFrom.documents.some((d: Any) => d.referenceName === names[4]));
});
test('USD CIT refuses once with every missing income document rate', async (t) => {
  const missing = [
    await journal('2026-10-15', [
      { account: '1121-02', debit: '10' },
      { account: '5113-05', credit: '10' },
    ]),
    await journal('2026-10-16', [
      { account: '1121-02', debit: '10' },
      { account: '5113-05', credit: '10' },
    ]),
  ];
  await post(missing);
  const e = await refuse('get_cit_return', {
    year: 2026,
    rate: '20',
    priorYearInQ1: '0',
  });
  t.equal(e.code, 'VALIDATION_ERROR');
  t.equal(e.details?.reason, 'VND_RATE_MISSING');
  t.deepEqual(
    ((e.details?.documents ?? []) as Any[]).map((d) => d.referenceName).sort(),
    missing.sort()
  );
  await write('set_vnd_rates', {
    rates: missing.map((referenceName) => ({
      referenceType: 'JournalEntry',
      referenceName,
      rate: '25000',
      source: 'Sample late source',
    })),
  });
});
test('USD CIT keeps manual interest on configured FX accounts and omits only the generated line', async (t) => {
  const bank = await createSubAccount(fyo, {
    parent: '1122',
    code: '1122-128',
    name: 'Sample dong bank',
    currency: 'VND',
  });
  const settings = fyo.singles.AccountingSettings!;
  await settings.set({
    exchangeLossAccount: accountName('635-05'),
    exchangeGainAccount: accountName('515-05'),
  });
  await settings.sync();
  const acquire = await journal('2026-11-01', [
    { account: bank.name, foreignDebit: '25000000', exchangeRate: '0.00004' },
    { account: '1121-02', credit: '1000' },
  ]);
  await post([acquire]);
  const interest = await journal('2026-11-02', [
    { account: '635-05', debit: '100' },
    { account: '1121-02', credit: '100' },
  ]);
  const payment = await journal('2026-11-03', [
    { account: '64227', debit: '1050' },
    { account: bank.name, foreignCredit: '25000000', exchangeRate: '0.000042' },
  ]);
  await post([interest, payment]);
  await write('set_vnd_rates', {
    rates: [interest, payment].map((referenceName) => ({
      referenceType: 'JournalEntry',
      referenceName,
      rate: '25000',
      source: 'Sample financial source',
    })),
  });
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Sample related company',
      role: 'Both',
      relatedParty: 'a',
    })
    .sync();
  const r = await read('get_cit_return', {
    year: 2026,
    priorYearInQ1: '0',
    interestAccounts: ['635'],
    nonDeductibleAccounts: ['635', '635-05'],
  });
  t.equal(r.vndFrom.excluded.length, 1, 'only the generated FX line is listed');
  t.equal(r.vndFrom.excluded[0].name, payment);
  t.equal(r.vndFrom.excluded[0].amount, '-50.00');
  t.deepEqual(
    r.issues
      .filter((i: Any) => i.code === 'CIT_EXCHANGE_LEFT_OUT')
      .map((i: Any) => i.entries),
    [[payment]],
    'the annual return says what it leaves out, once'
  );
  t.equal(
    values(r).A1,
    '38550000.00',
    'manual interest and ordinary payment expense count'
  );
  t.equal(values(r).B4, '2500000.00', 'parent and child interest counted once');
  t.equal(
    r.interestCap.rows.find((row: Any) => row.id === 'interestExpense')?.value,
    '2500000.00',
    'cap counts manual interest'
  );
});
test('USD CIT prior-year exemption is measured in VND; changing a source changes the preview with history', async (t) => {
  const prior = await journal('2025-07-01', [
    { account: '1121-02', debit: '50000' },
    { account: '5113-05', credit: '50000' },
  ]);
  await post([prior]);
  await write('set_vnd_rates', {
    rates: [
      {
        referenceType: 'JournalEntry',
        referenceName: prior,
        rate: '25000',
        source: 'Sample prior-year source',
      },
    ],
  });
  const r = await read('get_cit_return', { year: 2026, priorYearInQ1: '0' });
  t.equal(r.exemption.priorYearRevenue.total, '1250000000');
  t.equal(
    r.exemption.withinThreshold,
    false,
    '50,000 USD is above one billion VND at this rate'
  );
  await write('set_vnd_rates', {
    rates: [
      {
        referenceType: 'JournalEntry',
        referenceName: prior,
        rate: '19000',
        source: 'Sample revised prior-year source',
      },
    ],
  });
  const q = await read('get_cit_quarters', { year: 2026, priorYearInQ1: '0' });
  t.equal(q.exemption.priorYearRevenue.total, '950000000');
  t.equal(q.exemption.withinThreshold, true);
  t.ok(
    q.issues.some(
      (i: Any) => i.code === 'VND_RATE_CHANGED' && i.entries.includes(prior)
    )
  );
  const annual = await read('get_cit_return', {
    year: 2026,
    priorYearInQ1: '0',
  });
  const changed = annual.issues.filter(
    (i: Any) => i.code === 'VND_RATE_CHANGED'
  );
  t.equal(changed.length, 1, 'the annual return says it too, once');
  t.deepEqual(changed[0]?.entries, [prior]);
  t.match(changed[0]?.message ?? '', /was 25000 .*it is now 19000/);
});
test('USD CIT opening and next-year payment use separate document rates', async (t) => {
  const opening = await journal('2025-12-31', [
    { account: '821', debit: '50' },
    { account: '3334', credit: '50' },
  ]);
  const paid = await journal('2027-01-10', [
    { account: '3334', debit: '100' },
    { account: '1121-02', credit: '100' },
  ]);
  await post([opening, paid]);
  const e = await refuse('get_cit_quarters', {
    year: 2026,
    priorYearInQ1: '0',
  });
  t.deepEqual(
    (e.details?.documents as Any[]).map((d) => d.referenceName).sort(),
    [opening, paid].sort()
  );
  await write('set_vnd_rates', {
    rates: [opening, paid].map((referenceName, i) => ({
      referenceType: 'JournalEntry',
      referenceName,
      rate: i ? '27000' : '24000',
      source: 'Sample tax source',
    })),
  });
  const r = await read('get_cit_quarters', { year: 2026, priorYearInQ1: '0' });
  t.equal(r.openingOwed.amount, '1200000.00');
  t.equal(r.ledger.opening, '50.00');
  t.equal(r.yearTotals.paidAfterYearEnd, '2700000.00');
});
test('USD CIT: the annual return warns too when the prior year leaves out an exchange difference', async (t) => {
  const code = 'CIT_EXEMPTION_SOURCE_INCOMPLETE';
  const warned = async (tool: string) =>
    (await read(tool, { year: 2026, priorYearInQ1: '0' })).issues.filter(
      (i: Any) => i.code === code
    ).length;
  t.equal(await warned('get_cit_return'), 0, 'not without one');
  const { name: bank } = await createSubAccount(fyo, {
    parent: '1122',
    code: '1122-129',
    name: 'Sample second dong bank',
    currency: 'VND',
  });
  const day = async (date: string, lines: Record<string, string>[]) => {
    const name = await journal(date, lines);
    await post([name]);
    return name;
  };
  await day('2025-10-01', [
    { account: bank, foreignDebit: '25000000', exchangeRate: '0.00004' },
    { account: '1121-02', credit: '1000' },
  ]);
  const paid = await day('2025-10-03', [
    { account: '64227', debit: '1050' },
    { account: bank, foreignCredit: '25000000', exchangeRate: '0.000042' },
  ]);
  await write('set_vnd_rates', {
    rates: [
      {
        referenceType: 'JournalEntry',
        referenceName: paid,
        rate: '25000',
        source: 'Sample financial source',
      },
    ],
  });
  t.equal(await warned('get_cit_quarters'), 1, 'the quarters warn');
  t.equal(await warned('get_cit_return'), 1, 'and so does the annual return');
});
closeTestFyo(fyo, __filename);
