/**
 * #111 C3 (task vn11, LEAD-OK-C3): equity's VND at the start of a year,
 * worked out from the year before's B01-DN in VND when that year's rates
 * are complete; never stored. The owner's saved figure wins, with the
 * worked-out one beside it when they differ; a year whose rates aren't
 * complete stops the chain and is named. Synthetic company only.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { companyToday } from 'models/companyTimeZone';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { runInCompany } from '../companyContext';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { CHAIN_YEARS, savedYearInput } from '../forms/savedRates';
import { fiscalYearOf } from '../forms/fiscalYear';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-statement-equity-111-0123456';
const AGENT_TOKEN = 'test-agent-token-statement-equity-111-012345678';
const OWNER = 'Owner (synthetic)';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const company = {
  id: 'main',
  fyo: () => fyo,
  approverToken: () => APPROVER_TOKEN,
  agentToken: () => AGENT_TOKEN,
};

let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `statement-equity-${tool}-${++seq}`,
    agentId: 'rates-agent',
    reason: 'synthetic',
    ...input,
  });
const refusal = async (tool: string, input: Record<string, unknown>) => {
  try {
    await read(tool, input);
  } catch (e) {
    return e as Any;
  }
  throw new Error(`${tool} was not refused`);
};
const save = async (
  vndStatementRates: Record<string, unknown>,
  token = APPROVER_TOKEN
) => {
  const r = (await runInCompany(company, () =>
    handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: {
          vndStatementRates,
          approverId: OWNER,
          approverKind: 'human',
          reason: 'rates from the bank',
        },
        headers: { authorization: `Bearer ${token}` },
      },
      { getFyo: () => fyo }
    )
  ).catch((error: unknown) => ({ status: 0, payload: { error } }))) as {
    status: number;
    payload: Any;
  };
  return r;
};
async function post(names: string[]) {
  const req = await write('request_batch_approval', {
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
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== names.length)
    throw new Error(JSON.stringify(out.stoppedAt));
}
const je = async (date: string, ref: string, lines: Any[]) =>
  (
    await write('create_draft_journal_entry', {
      date,
      referenceNumber: ref,
      userRemark: `synthetic ${ref}`,
      lines,
    })
  ).name as string;

const Y24 = { fromDate: '2024-01-01', toDate: '2024-12-31' };
const Y25 = { fromDate: '2025-01-01', toDate: '2025-12-31' };
const rates = (fiscalYear: string) =>
  read('get_vnd_statement_rates', { fiscalYear });
const equityOf = (r: Any) =>
  r.saved.used.find(
    (u: Any) => u.input === 'equityAtStart' && u.key === '41111'
  );
const ok = async (body: Record<string, unknown>) => {
  const r = await save(body);
  if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
};

test('setup: capital in 2024 and 2025, books in USD; 2024 and 2025 rates saved, no equity', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: 'Công ty TNHH Mẫu vốn đầu năm',
      bankName: 'Ngân hàng Mẫu',
      country: 'Vietnam',
      currency: 'USD',
      organizationType: 'tt99',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as Any),
    fyo
  );
  await post([
    await je('2024-03-01', 'VON-24', [
      { account: '1111', debit: '10000' },
      { account: '41111', credit: '10000' },
    ]),
    await je('2024-06-15', 'BH-24', [
      { account: '1111', debit: '3000' },
      { account: '5113', credit: '3000' },
    ]),
    await je('2025-06-01', 'VON-25', [
      { account: '1111', debit: '2000' },
      { account: '41111', credit: '2000' },
    ]),
  ]);
  await ok({
    fiscalYear: '2024-01-01',
    closingRate: '24000',
    averageRate: '23800',
    spotRates: [{ date: '2024-03-01', rate: '23500' }],
  });
  await ok({
    fiscalYear: '2025-01-01',
    closingRate: '25000',
    averageRate: '24800',
    spotRates: [{ date: '2025-06-01', rate: '24900' }],
  });
  t.pass('ready');
});

test('C3: equity at the start worked out from the year before’s statement, two years down the chain, never stored', async (t) => {
  const y25 = await rates('2025-01-01');
  t.notOk(
    y25.missing.some((m: Any) => m.input === 'equityAtStart'),
    '2025: not asked'
  );
  t.deepEqual(
    [
      equityOf(y25)?.value,
      equityOf(y25)?.fromStatement,
      equityOf(y25)?.savedOn,
    ],
    ['235000000', Y24, null],
    '2025: 10,000 USD at 23,500, from 2024’s statement'
  );
  t.deepEqual(
    y25.missing.map((m: Any) => [m.input, m.forms]),
    [['comparativeOpeningRate', ['VN-B03-DN']]],
    '2025: only B03-DN’s own comparative left, nothing for equity'
  );
  const y26 = await rates('2026-01-01');
  t.deepEqual(
    [equityOf(y26)?.value, equityOf(y26)?.fromStatement],
    ['284800000', Y25],
    '2026: 2025’s start plus 2,000 USD at 24,900, from 2025’s statement'
  );
  t.equal(y26.chainStops, null);
  t.equal(
    (
      await fyo.db.getAllRaw('VndStatementRate', {
        fields: ['name'],
        filters: { input: 'equityAtStart' } as Any,
      })
    ).length,
    0,
    'nothing stored'
  );
  t.end();
});

test('C3: the statement uses it, and its rates line says where it came from, in English and Vietnamese', async (t) => {
  await ok({
    fiscalYear: '2026-01-01',
    closingRate: '26000',
    averageRate: '25500',
  });
  const b01 = await read('get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2026-12-31',
    translation: { saved: true },
  });
  t.equal(
    b01.lines.find((l: Any) => l.code === '411a')?.amounts.current,
    '284800000.00',
    '411a: the worked-out start, no movement in 2026'
  );
  t.ok(
    b01.translation.rates.includes(
      'Equity at the start is worked out from the statement in VND for 2025-01-01 – 2025-12-31.'
    ),
    b01.translation.rates
  );
  t.ok(
    b01.translation.local.rates.includes(
      'Vốn chủ sở hữu đầu năm được tính từ báo cáo bằng VND của năm 2025-01-01 – 2025-12-31.'
    ),
    b01.translation.local.rates
  );
  const b25 = await read('get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2025-12-31',
    translation: { saved: true },
  });
  t.equal(
    b25.lines.find((l: Any) => l.code === '411a')?.amounts.current,
    '284800000.00',
    '2025’s end is 2026’s start'
  );
  t.end();
});

test('C3: a change to 2024’s rate follows through to 2026', async (t) => {
  await ok({
    fiscalYear: '2024-01-01',
    spotRates: [{ date: '2024-03-01', rate: '23600' }],
  });
  t.equal(equityOf(await rates('2026-01-01'))?.value, '285800000');
  t.end();
});

test('C3 Q1, Q2: the owner’s saved figure wins, the worked-out one beside it, and the chain goes on from it', async (t) => {
  await ok({
    fiscalYear: '2025-01-01',
    equityAtStart: [{ account: '41111', amount: '240000000' }],
  });
  const y25 = equityOf(await rates('2025-01-01'));
  t.deepEqual(
    [y25?.value, y25?.workedOut, y25?.fromStatement],
    ['240000000', '236000000', undefined],
    'saved, 2024’s end beside it'
  );
  t.equal(
    equityOf(await rates('2026-01-01'))?.value,
    '289800000',
    '2026 from 2025’s statement, which starts from the saved figure'
  );
  t.end();
});

test('C3: a year whose rates aren’t complete stops the chain, and is named', async (t) => {
  await ok({ fiscalYear: '2025-01-01', averageRate: null });
  let y26 = await rates('2026-01-01');
  let m = y26.missing.find((x: Any) => x.input === 'equityAtStart');
  t.equal(
    m?.words,
    "41111's VND at 2026-01-01 (not worked out from a statement: the rates for 2025-01-01 – 2025-12-31 aren't complete)"
  );
  t.deepEqual([m?.chainStops, y26.chainStops], [Y25, Y25]);
  t.notOk(equityOf(y26), 'nothing worked out');
  // 2025 complete again but for its equity, 2024 short of a rate: 2024 named.
  await ok({
    fiscalYear: '2025-01-01',
    averageRate: '24800',
    equityAtStart: [{ account: '41111', amount: null }],
  });
  await ok({
    fiscalYear: '2024-01-01',
    spotRates: [{ date: '2024-03-01', rate: null }],
  });
  y26 = await rates('2026-01-01');
  m = y26.missing.find((x: Any) => x.input === 'equityAtStart');
  t.deepEqual(
    [m?.chainStops, y26.chainStops],
    [Y24, Y24],
    'the year it stopped at'
  );
  t.end();
});

test('C3: at most CHAIN_YEARS back', async (t) => {
  await ok({
    fiscalYear: '2024-01-01',
    spotRates: [{ date: '2024-03-01', rate: '23600' }],
  });
  const fy = await fiscalYearOf(fyo, '2026-01-01');
  const near = await savedYearInput(fyo, fy);
  t.ok(
    near.used.some((u) => u.fromStatement),
    'worked out from the start'
  );
  const far = await savedYearInput(fyo, fy, CHAIN_YEARS);
  t.deepEqual(
    [far.used.some((u) => u.fromStatement), far.chainStops],
    [false, null],
    'past the cap: nothing worked out, nothing named'
  );
  t.end();
});

test('verifier v39 S4: the worked-out figure is whole đồng, rounded half away from zero', async (t) => {
  await post([
    await je('2025-09-01', 'VON-25B', [
      { account: '1111', debit: '1.50' },
      { account: '41111', credit: '1.50' },
    ]),
  ]);
  await ok({
    fiscalYear: '2025-01-01',
    spotRates: [{ date: '2025-09-01', rate: '24901' }],
  });
  t.equal(
    equityOf(await rates('2026-01-01'))?.value,
    '285837352',
    '236,000,000 + 2,000 × 24,900 + 1.50 × 24,901 = 285,837,351.5 → 285,837,352'
  );
  t.end();
});

test('teardown: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
