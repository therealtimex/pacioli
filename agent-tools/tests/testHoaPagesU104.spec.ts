/**
 * task u104 (#104 P6): what an association's last pages read, on a
 * synthetic association ("Aspen Row Owners Association", made up; shared
 * rule 9).
 *
 * - GET /api/view/assessment-schedules?asOf mirrors list_assessment_schedules;
 * - GET /api/view/delinquent-units?asOf mirrors list_delinquent_units (d104's
 *   follow-up), a viewer (the board) reads both;
 * - GET /api/approvals/settings `association.lateFeeItems`: only the items
 *   that post to 4200 Late fees and fines (or under it), for Settings' select;
 * - a sales invoice's `lateFeeFor` is hidden on the form while empty (d104 S4).
 *
 * The books: two units, 200.00 a month billed on the 1st and due in 10 days,
 * January to March drafted; January and February posted, March left waiting
 * for approval. Unit 1 paid January on 01-08; Unit 2 paid nothing.
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest, VIEWER_VIEWS } from '../approverHttp';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';
import { check, coverage, shapeOfExport } from './typeShape';

const APPROVER_TOKEN = 'test-approver-token-hoa-pages-u104-0123456789';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  JSON.parse(
    JSON.stringify((await invokeAgentTool(fyo, tool, input)).result)
  ) as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `u104-${tool}-${++seq}`,
    agentId: 'pages-agent',
    reason: 'the association month',
    ...input,
  });
async function post(docs: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents: docs });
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
  await write('submit_batch', { batchId: req.batch.id });
}
const httpAuth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const view = async (f: Fyo, route: string, query: Record<string, string>) =>
  (await handleViewRequest(
    { method: 'GET', route, query, params: {}, headers: httpAuth } as Any,
    { getFyo: () => f }
  )) as { status: number; payload: Any };
const settings = async (f: Fyo) =>
  (await handleApprovalsRequest(
    {
      method: 'GET',
      action: 'settings',
      query: {},
      body: {},
      headers: httpAuth,
    } as Any,
    { getFyo: () => f }
  )) as { status: number; payload: Any };
const shapeErrors = (value: unknown, type: string) => {
  const errs: string[] = [];
  check(
    JSON.parse(JSON.stringify(value)),
    shapeOfExport('agent-tools/viewTypes.ts', type),
    type,
    errs,
    coverage()
  );
  return errs;
};

const byNumber = new Map<string, string>();
const acc = (n: string) => {
  const name = byNumber.get(n);
  if (!name) throw new Error(`no account ${n}`);
  return name;
};

test('setup: an association, two units, January to March drafted', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Aspen Row Owners Association',
    bankName: 'Operating checking',
    organizationType: 'hoa',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r.name);
  for (const name of ['Jo Reyes', 'Max Ito'])
    await write('create_party', { name, role: 'Customer' });
  for (const [name, account, purpose] of [
    ['Monthly dues', '4110', 'Sales'],
    ['Late fee', '4200', 'Sales'],
    ['Late charge', '4200', 'Both'],
    ['Gate fob', '4300', 'Sales'],
    ['Paper', '4200', 'Purchases'],
  ])
    await write('create_item', {
      name,
      for: purpose,
      itemType: 'Service',
      incomeAccount: acc(account),
      expenseAccount: acc('9100'),
      tax: null,
      rate: '1.00',
    });
  for (const [unit, party] of [
    ['Unit 1', 'Jo Reyes'],
    ['Unit 2', 'Max Ito'],
  ])
    await write('create_property_unit', {
      name: unit,
      share: '50',
      area: '800',
      unitOwner: { party, fromDate: '2026-01-01' },
    });
  await write('create_assessment_schedule', {
    name: 'Dues 2026',
    item: 'Monthly dues',
    basis: 'equal',
    perUnit: '200',
    frequency: 'monthly',
    startDate: '2026-01-01',
    dueDays: 10,
  });
  const due = await write('draft_due_assessments', { asOf: '2026-03-01' });
  t.equal(due.documents.length, 6, 'three months, two units');
  const names = (
    (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['name', 'date', 'propertyUnit'],
      orderBy: 'date',
      order: 'asc',
    })) as Any[]
  ).map((r) => ({
    name: String(r.name),
    month: new Date(r.date as string).toISOString().slice(5, 7),
    unit: String(r.propertyUnit),
  }));
  await post(
    names
      .filter((n) => n.month !== '03')
      .map((n) => ({ schemaName: 'SalesInvoice', name: n.name }))
  );
  const jan1 = names.find((n) => n.month === '01' && n.unit === 'Unit 1')!;
  await write('update_accounting_settings', { enablePartialPayment: true });
  const pay = await write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: jan1.name,
    amount: '200.00',
    date: '2026-01-08',
    cashAccount: acc('1021'),
    paymentMethod: 'Cash',
  });
  await post([{ schemaName: 'Payment', name: pay.payment.name }]);
  t.pass('set up');
});

test('GET /api/view/assessment-schedules: list_assessment_schedules, as typed', async (t) => {
  const out = await view(fyo, 'assessment-schedules', { asOf: '2026-03-20' });
  t.deepEqual(
    [
      out.status,
      shapeErrors(out.payload.assessmentSchedules, 'AssessmentSchedulesAnswer'),
    ],
    [200, []],
    'matches its view type'
  );
  t.deepEqual(
    JSON.parse(JSON.stringify(out.payload.assessmentSchedules)),
    await read('list_assessment_schedules', { asOf: '2026-03-20' }),
    "the tool's answer"
  );
  const runs = out.payload.assessmentSchedules.schedules[0].runs as Any[];
  t.deepEqual(
    ['01', '02', '03'].map((m) =>
      runs
        .filter((r) => r.period.slice(5, 7) === m)
        .map((r) => r.status)
        .sort()
    ),
    [
      ['posted', 'posted'],
      ['posted', 'posted'],
      ['draft', 'draft'],
    ],
    'what the page counts: posted, and waiting for approval (draft)'
  );
  const bad = await view(fyo, 'assessment-schedules', { asOf: '2026-13-01' });
  t.equal(bad.status, 400, 'a bad date is refused');
});

test('GET /api/view/delinquent-units: list_delinquent_units, as typed', async (t) => {
  const out = await view(fyo, 'delinquent-units', { asOf: '2026-03-20' });
  t.deepEqual(
    [
      out.status,
      shapeErrors(out.payload.delinquentUnits, 'DelinquentUnitsAnswer'),
    ],
    [200, []],
    'matches its view type'
  );
  t.deepEqual(
    JSON.parse(JSON.stringify(out.payload.delinquentUnits)),
    await read('list_delinquent_units', { asOf: '2026-03-20' }),
    "the tool's answer"
  );
  t.deepEqual(
    (out.payload.delinquentUnits.units as Any[]).map((u) => [
      u.unit,
      u.overdue,
      u.lastPaid,
    ]),
    [
      ['Unit 2', '400.00', null],
      ['Unit 1', '200.00', '2026-01-08'],
    ],
    'Unit 2 first (the older debt), Unit 1 paid January'
  );
  t.equal(
    out.payload.delinquentUnits.lateFeeRule,
    null,
    'no rule yet: the page says so'
  );
  const dflt = await view(fyo, 'delinquent-units', {});
  t.equal(dflt.status, 200, 'asOf defaults to today');
  t.deepEqual(
    ['assessment-schedules', 'delinquent-units'].map((r) =>
      VIEWER_VIEWS.has(r)
    ),
    [true, true],
    'a viewer sign-in (the board) reads them'
  );
});

test('settings: association.lateFeeItems lists only the items that post to 4200', async (t) => {
  const out = await settings(fyo);
  t.deepEqual(
    [out.status, out.payload.settings.association.lateFeeItems],
    [200, ['Late charge', 'Late fee']],
    'a sales item on 4200 (or for both); not 4110, 4300 or a purchase item'
  );
});

test("a sales invoice's lateFeeFor: hidden on the form while empty", async (t) => {
  const doc = fyo.doc.getNewDoc('SalesInvoice', { party: 'Jo Reyes' });
  const hidden = (doc as Any).hidden.lateFeeFor as () => boolean;
  const empty = hidden();
  await doc.set('lateFeeFor', 'SINV-1001');
  t.deepEqual([empty, hidden()], [true, false], 'hidden; shown once set');
});

test('a company on another chart: both views are refused', async (t) => {
  const other = getTestFyo();
  const options = await resolveSetupWizardOptions(other, {
    country: 'United States',
    companyName: 'Plain Co (synthetic)',
    bankName: 'Bank',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, other);
  const a = await view(other, 'delinquent-units', { asOf: '2026-03-20' });
  const s = await settings(other);
  t.deepEqual(
    [a.status, a.payload.details?.reason, s.payload.settings.association],
    [422, 'NOT_AN_ASSOCIATION', undefined],
    'NOT_AN_ASSOCIATION; no association settings'
  );
  await other.close();
});

test('cleanup: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
