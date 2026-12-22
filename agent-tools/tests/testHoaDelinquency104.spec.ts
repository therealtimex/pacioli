/**
 * #104 P4 (task d104; team/core-dev/plan-104.md §P4; words W7 and W8 in
 * team/core-dev/words-104.md, Product/UX's OK in PRODUCTUX-words-104.md):
 * an association's delinquent units and late fees, on a synthetic
 * association ("Linden Park Owners Association", made up; shared rule 9).
 *
 * The books, as at 2026-04-20 (assessments 300.00 a month, billed on the
 * 1st, due in 15 days, January to April, five units):
 * - Unit 101, Robin Hale: January paid 01-10, 200 of February paid 03-01;
 *   a pool key (not an assessment) 40.00 dated 04-15, due 04-30.
 * - Unit 102, Sam Ortiz: nothing paid.
 * - Unit 103: Kim Doyle to 02-28, then Lee Marsh (sold): nothing paid.
 * - Unit 104, Pat Quinn: one payment (02-05) settles January and 260 of
 *   February on 104, and January and February on 105.
 * - Unit 105, Pat Quinn: March credited in full (03-05), April paid 04-12.
 * - A pool key to Robin Hale naming no unit, 50.00.
 *
 * The rule: 25.00, or 10% of what is overdue if more, 15 days after the
 * due date, at least 50.00 overdue, item "Late fee" (4200).
 */
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Fyo } from 'fyo';
import { setPeriodLock } from 'models/closing/periodLock';
import { unitLedger } from 'models/hoa/unitLedger';
import HoaSettingsSchema from 'schemas/app/hoa/HoaSettings.json';
import SalesInvoiceSchema from 'schemas/app/SalesInvoice.json';
import {
  NewCompanyOptions,
  openCompanyFyo,
  resolveSetupWizardOptions,
} from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { moneyToString } from '../money';
import { approvalsPostingGate } from '../postingGate';
import {
  delinquentWords,
  grouped,
  LATE_FEE_NOTE,
  lateFeeCents,
  lateFeeRuleWords,
  percentOfCents,
  toCents,
  unitStatement,
} from '../tools/hoaDelinquency';
import { statementCsv } from '../tools/partyStatement';
import { withdrawUnitOwner } from '../tools/hoaUnits';

const APPROVER_TOKEN = 'test-approver-token-hoa-delinq-104-0123456789';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `delinq-${tool}-${++seq}`,
    agentId: 'late-fee-agent',
    reason: 'the association month',
    ...input,
  });
const refusal = async (tool: string, input: Record<string, unknown>) => {
  try {
    await write(tool, input);
  } catch (e) {
    const err = e as AgentToolError;
    return {
      code: err.code,
      reason: (err.details as Any)?.reason,
      field: (err.details as Any)?.field,
      message: err.message,
    };
  }
  return null;
};
async function post(
  docs: { schemaName: string; name: string }[],
  reason?: string
) {
  const req = await write('request_batch_approval', {
    documents: docs,
    ...(reason ? { reason } : {}),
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
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== docs.length)
    throw new Error(`posted ${String(out.posted)}: ${JSON.stringify(out)}`);
  return req.batch;
}
const httpAuth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const settings = async (
  method: 'GET' | 'POST',
  body: Record<string, unknown> = {}
) =>
  (await handleApprovalsRequest(
    {
      method,
      action: 'settings',
      query: {},
      body:
        method === 'POST'
          ? {
              ...body,
              approverId: 'Owner (synthetic)',
              approverKind: 'human',
              reason: 'the late-fee rule (synthetic)',
            }
          : {},
      headers: httpAuth,
    } as Any,
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };

const byNumber = new Map<string, string>();
const acc = (n: string) => {
  const name = byNumber.get(n);
  if (!name) throw new Error(`no account ${n}`);
  return name;
};
/** The posted (or draft) invoice billing `unit` on `date`. */
const inv = new Map<string, string>();
const assessment = (unit: string, month: string) => {
  const n = inv.get(`${unit} ${month}`);
  if (!n) throw new Error(`no assessment ${unit} ${month}`);
  return n;
};

const RULE = {
  graceDays: 15,
  amount: '25.00',
  percent: '10',
  minimumOverdue: '50.00',
  item: 'Late fee',
};

test('setup: an association, five units, January to April assessed and partly paid', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Linden Park Owners Association',
    bankName: 'Operating checking',
    organizationType: 'hoa',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r.name);
  for (const name of [
    'Robin Hale',
    'Sam Ortiz',
    'Kim Doyle',
    'Lee Marsh',
    'Pat Quinn',
  ])
    await write('create_party', { name, role: 'Customer' });
  for (const [name, account] of [
    ['Regular assessment', '4110'],
    ['Late fee', '4200'],
    ['Pool key', '4300'],
  ])
    await write('create_item', {
      name,
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: acc(account),
      expenseAccount: acc('9100'),
      tax: null,
      rate: '1.00',
    });
  for (const [unit, party] of [
    ['Unit 101', 'Robin Hale'],
    ['Unit 102', 'Sam Ortiz'],
    ['Unit 103', 'Kim Doyle'],
    ['Unit 104', 'Pat Quinn'],
    ['Unit 105', 'Pat Quinn'],
  ])
    await write('create_property_unit', {
      name: unit,
      share: '20',
      area: '900',
      unitOwner: { party, fromDate: '2026-01-01' },
    });
  await write('record_unit_owner', {
    unit: 'Unit 103',
    party: 'Lee Marsh',
    fromDate: '2026-03-01',
  });
  await write('create_assessment_schedule', {
    name: 'Assessments 2026',
    item: 'Regular assessment',
    basis: 'equal',
    perUnit: '300',
    frequency: 'monthly',
    startDate: '2026-01-01',
    dueDays: 15,
  });
  const due = await write('draft_due_assessments', { asOf: '2026-04-01' });
  const pool = [
    await write('create_draft_sales_invoice', {
      party: 'Robin Hale',
      date: '2026-04-15',
      dueDate: '2026-04-30',
      propertyUnit: 'Unit 101',
      items: [{ item: 'Pool key', quantity: 1, rate: '40.00', tax: null }],
    }),
    await write('create_draft_sales_invoice', {
      party: 'Robin Hale',
      date: '2026-02-01',
      dueDate: '2026-02-01',
      items: [{ item: 'Pool key', quantity: 1, rate: '50.00', tax: null }],
    }),
  ];
  await post([
    ...due.documents,
    ...pool.map((p: Any) => ({ schemaName: 'SalesInvoice', name: p.name })),
  ]);
  for (const r of (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['name', 'propertyUnit', 'date'],
  })) as Any[])
    if (r.propertyUnit)
      inv.set(
        `${r.propertyUnit as string} ${new Date(r.date as string)
          .toISOString()
          .slice(5, 7)}`,
        r.name
      );
  t.equal(due.documents.length, 20, 'January to April, five units');

  // Task ac1 (#245): two payments below write a little off.
  await write('update_accounting_settings', {
    enablePartialPayment: true,
    writeOffAccount: acc('9100'),
  });
  const pay = async (
    unit: string,
    month: string,
    amount: string,
    date: string,
    writeoff?: string
  ) =>
    (
      await write('create_draft_payment', {
        invoiceType: 'SalesInvoice',
        invoice: assessment(unit, month),
        amount,
        date,
        cashAccount: acc('1021'),
        paymentMethod: 'Cash',
        ...(writeoff ? { writeoff } : {}),
      })
    ).payment.name as string;
  const payments = [
    await pay('Unit 101', '01', '300.00', '2026-01-10'),
    await pay('Unit 101', '02', '200.00', '2026-03-01'),
    await pay('Unit 105', '04', '300.00', '2026-04-12', '10.00'),
  ];
  // One payment for two units (Pat Quinn owns both).
  const both = fyo.doc.getNewDoc('Payment', {
    paymentType: 'Receive',
    party: 'Pat Quinn',
    date: '2026-02-05',
    account: acc('1110'),
    paymentAccount: acc('1021'),
    paymentMethod: 'Cash',
    amount: fyo.pesa('1160.00'),
    writeoff: fyo.pesa('60.00'),
    for: [
      ['Unit 104', '01', '300.00'],
      ['Unit 105', '01', '300.00'],
      ['Unit 105', '02', '300.00'],
      ['Unit 104', '02', '260.00'],
    ].map(([u, m, a]) => ({
      referenceType: 'SalesInvoice',
      referenceName: assessment(u, m),
      amount: fyo.pesa(a),
    })),
  });
  await both.sync();
  await post([
    ...payments.map((name) => ({ schemaName: 'Payment', name })),
    { schemaName: 'Payment', name: both.name! },
  ]);
  const note = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: assessment('Unit 105', '03'),
    date: '2026-03-05',
  });
  await post([{ schemaName: 'SalesInvoice', name: note.name }]);
  t.pass('set up');
});

test('the figures: cents half up, the larger of the amount and the percent', (t) => {
  t.deepEqual(
    [
      toCents('750.005'),
      toCents('750.004999'),
      toCents('-1.005'),
      percentOfCents('300.00', '10'),
      percentOfCents('100.05', '2.5'),
      percentOfCents('0.01', '50'),
      grouped('4250'),
      grouped('-1234567.5'),
    ],
    [75001n, 75000n, -101n, 3000n, 250n, 1n, '4,250.00', '-1,234,567.50'],
    'toCents, percentOfCents (100.05 × 2.5% = 2.50125 → 2.50), grouped'
  );
  const rule = { ...RULE, minimumOverdue: null };
  t.deepEqual(
    [
      lateFeeCents(rule, '100.00'),
      lateFeeCents(rule, '250.00'),
      lateFeeCents(rule, '300.00'),
      lateFeeCents({ ...rule, amount: null }, '100.00'),
      lateFeeCents({ ...rule, percent: null }, '300.00'),
    ],
    [2500n, 2500n, 3000n, 1000n, 2500n],
    'flat 25.00 until 10% is more; either alone'
  );
  t.end();
});

test("W8: the rule's words and the note", (t) => {
  t.equal(
    lateFeeRuleWords({
      graceDays: 15,
      amount: '25.00',
      percent: '10',
      minimumOverdue: null,
      item: 'Late fee',
    }),
    'Late fee: 25.00, or 10% of the overdue assessment if more, charged once per assessment unpaid 15 days after its due date',
    "W8's words, as agreed"
  );
  t.deepEqual(
    [
      lateFeeRuleWords({
        graceDays: 1,
        amount: '1250.00',
        percent: null,
        minimumOverdue: '50.00',
        item: 'Late fee',
      }),
      lateFeeRuleWords({
        graceDays: 0,
        amount: null,
        percent: '1.5',
        minimumOverdue: null,
        item: 'Late fee',
      }),
    ],
    [
      'Late fee: 1,250.00, charged once per assessment unpaid 1 day after its due date, when at least 50.00 of it is overdue',
      'Late fee: 1.5% of the overdue assessment, charged once per assessment unpaid after its due date',
    ],
    'only the parts set'
  );
  t.equal(
    LATE_FEE_NOTE,
    "This is your association's own rule. Your governing documents and your state's law may limit late fees; check them before you set it.",
    "W8's note"
  );
  t.end();
});

test('W7: a row', (t) => {
  t.deepEqual(
    [
      delinquentWords({
        unit: 'Unit 101',
        unitOwners: ['Avery Lane'],
        overdue: '750.00',
        oldestOverdue: '2026-02-01',
        lastPaid: '2026-01-15',
      }),
      delinquentWords({
        unit: 'Unit 103',
        unitOwners: ['Kim Doyle', 'Lee Marsh'],
        overdue: '1200.00',
        oldestOverdue: '2026-01-01',
        lastPaid: null,
      }),
    ],
    [
      'Unit 101 · Avery Lane · 750.00 overdue, oldest 2026-02-01 · last paid 2026-01-15',
      'Unit 103 · Kim Doyle and Lee Marsh · 1,200.00 overdue, oldest 2026-01-01 · no payment yet',
    ],
    "W7's row, as agreed; both owners after a sale"
  );
  t.end();
});

test('list_delinquent_units: only units with something overdue, over 90 first', async (t) => {
  const out = await read('list_delinquent_units', { asOf: '2026-04-20' });
  t.equal(out.title, 'Delinquent units', "W7's title");
  t.deepEqual(
    out.units.map((u: Any) => [
      u.unit,
      u.unitOwners,
      u.unitOwnerNow,
      u.buckets,
      u.onAccount,
      u.overdue,
      u.total,
      u.oldestOverdue,
      u.lastPaid,
      u.lateFeesCharged,
    ]),
    [
      [
        'Unit 102',
        ['Sam Ortiz'],
        'Sam Ortiz',
        {
          notDue: '0.00',
          '1-30': '300.00',
          '31-60': '300.00',
          '61-90': '300.00',
          over90: '300.00',
        },
        '0.00',
        '1200.00',
        '1200.00',
        '2026-01-01',
        null,
        '0.00',
      ],
      [
        'Unit 103',
        ['Kim Doyle', 'Lee Marsh'],
        'Lee Marsh',
        {
          notDue: '0.00',
          '1-30': '300.00',
          '31-60': '300.00',
          '61-90': '300.00',
          over90: '300.00',
        },
        '0.00',
        '1200.00',
        '1200.00',
        '2026-01-01',
        null,
        '0.00',
      ],
      [
        'Unit 101',
        ['Robin Hale'],
        'Robin Hale',
        {
          notDue: '40.00',
          '1-30': '300.00',
          '31-60': '300.00',
          '61-90': '100.00',
          over90: '0.00',
        },
        '0.00',
        '700.00',
        '740.00',
        '2026-02-01',
        '2026-03-01',
        '0.00',
      ],
      [
        'Unit 104',
        ['Pat Quinn'],
        'Pat Quinn',
        {
          notDue: '0.00',
          '1-30': '300.00',
          '31-60': '300.00',
          '61-90': '40.00',
          over90: '0.00',
        },
        '0.00',
        '640.00',
        '640.00',
        '2026-02-01',
        '2026-02-05',
        '0.00',
      ],
    ],
    'Unit 105 (paid and credited) is not listed; 102 and 103 tie on every bucket, so by name; the pool key not due is the rest of 101'
  );
  t.equal(
    out.units[2].words,
    'Unit 101 · Robin Hale · 700.00 overdue, oldest 2026-02-01 · last paid 2026-03-01',
    "W7's row"
  );
  t.deepEqual(
    [
      out.totals,
      out.allUnitsTotal,
      out.count,
      out.lateFeeRule,
      out.lateFeeNote,
    ],
    [
      {
        buckets: {
          notDue: '40.00',
          '1-30': '1200.00',
          '31-60': '1200.00',
          '61-90': '740.00',
          over90: '600.00',
        },
        onAccount: '0.00',
        overdue: '3740.00',
        total: '3780.00',
      },
      '3780.00',
      4,
      null,
      LATE_FEE_NOTE,
    ],
    'the totals; no rule yet'
  );
  const early = await read('list_delinquent_units', { asOf: '2026-01-16' });
  t.deepEqual(
    [early.count, early.allUnitsTotal],
    [0, '1200.00'],
    "on January's due date nothing is overdue yet: nothing listed (the total is the not-due rest)"
  );
});

test("the tie: each unit's total is its ledger's outstanding; all units' total ties to 1110 (§P3a.3)", async (t) => {
  const out = await read('list_delinquent_units', { asOf: '2026-12-31' });
  const all = ['Unit 101', 'Unit 102', 'Unit 103', 'Unit 104', 'Unit 105'];
  const ledgers = await Promise.all(all.map((u) => unitLedger(fyo, u)));
  const listedTotal = (u: string) =>
    out.units.find((x: Any) => x.unit === u)?.total ?? '0.00';
  t.deepEqual(
    all.map(listedTotal),
    ledgers.map((l) => moneyToString(l.outstanding)),
    "each unit's total = models/hoa/unitLedger's outstanding"
  );
  const ledger = await read('get_unit_ledger', { unit: 'Unit 101' });
  const tie = ledger.tie[0];
  t.deepEqual(
    [
      out.allUnitsTotal,
      tie.unitsOutstanding,
      tie.noUnitOutstanding,
      tie.unappliedReceipts,
      tie.balance,
      tie.ties,
    ],
    ['3780.00', '3780.00', '50.00', '0.00', '3830.00', true],
    "all units' total = the tie's units' outstanding; + 50.00 naming no unit = 1110's 3,830.00"
  );
});

test("get_unit_ledger: the unit's statement and #45's CSV", async (t) => {
  const out = await read('get_unit_ledger', {
    unit: 'Unit 104',
    fromDate: '2026-02-01',
    toDate: '2026-04-20',
    format: 'csv',
  });
  const st = out.statement;
  t.deepEqual(
    [
      st.party,
      st.opening,
      st.lines.map((l: Any) => [l.date, l.kind, l.amount, l.balance]),
      st.closing,
      st.ageing.buckets,
      st.ageing.total,
      st.ageing.difference,
    ],
    [
      'Unit 104',
      '300.00',
      [
        ['2026-02-01', 'Invoice', '300.00', '600.00'],
        // Only the part of Pat Quinn's payment that settles Unit 104.
        ['2026-02-05', 'Receive', '-560.00', '40.00'],
        ['2026-03-01', 'Invoice', '300.00', '340.00'],
        ['2026-04-01', 'Invoice', '300.00', '640.00'],
      ],
      '640.00',
      {
        notDue: '0.00',
        '1-30': '300.00',
        '31-60': '300.00',
        '61-90': '40.00',
        over90: '0.00',
      },
      '640.00',
      '0.00',
    ],
    "opening (January), the invoices, the unit's part of a two-unit payment; the ageing adds up"
  );
  t.equal(
    out.csv,
    statementCsv(
      await unitStatement(fyo, 'Unit 104', '2026-02-01', '2026-04-20')
    ),
    "#45's statementCsv, reused"
  );
  t.deepEqual(
    out.csv.split('\n').slice(0, 2),
    [
      'date,kind,document,against,amount,balance,currency,documentAmount',
      '2026-02-01,Opening balance,,,,300.00,,',
    ],
    "#45's CSV header and opening line"
  );
  const credited = await read('get_unit_ledger', {
    unit: 'Unit 105',
    toDate: '2026-04-20',
  });
  t.deepEqual(
    [
      credited.statement.fromDate,
      credited.statement.lines.map((l: Any) => [l.kind, l.amount]),
      credited.statement.closing,
      credited.csv,
    ],
    [
      '2026-01-01',
      [
        ['Invoice', '300.00'],
        ['Invoice', '300.00'],
        ['Receive', '-600.00'],
        ['Invoice', '300.00'],
        ['Credit note', '-300.00'],
        ['Invoice', '300.00'],
        ['Receive', '-300.00'],
      ],
      '0.00',
      undefined,
    ],
    'from the first invoice by default; the credit note; json gives no csv'
  );
  t.deepEqual(
    credited.statement.lines
      .filter((l: Any) => l.kind === 'Receive')
      .map((l: Any) => l.payment),
    [
      undefined,
      {
        paymentType: 'Receive',
        moved: '290.00',
        writtenOff: '10.00',
        settled: '300.00',
      },
    ],
    'ac1 (#245): a payment’s three figures only where the unit has all of it'
  );
  const { csv } = await read('get_unit_ledger', {
    unit: 'Unit 105',
    format: 'csv',
  });
  t.deepEqual(
    csv
      .split('\n')
      .map((l: string) => l.split(','))
      .filter((c: string[]) => /^(Receive|Difference closed)$/.test(c[1]))
      // From the end: "against" can name two invoices, with a comma.
      .map((c: string[]) => [c[1], c[c.length - 4]]),
    [
      ['Receive', '-600.00'],
      ['Receive', '-290.00'],
      ['Difference closed', '-10.00'],
    ],
    'rcp1 (#262): the CSV says the money where the unit has the whole payment'
  );
  const plain = await read('get_unit_ledger', { unit: 'Unit 104' });
  t.equal(
    plain.statement,
    undefined,
    'without dates or format, the answer is as before'
  );
});

test('the rule: the owner sets it (an approver action); refusals save nothing', async (t) => {
  const none = await refusal('draft_late_fees', { asOf: '2026-04-20' });
  t.deepEqual(
    [none?.code, none?.reason, none?.message],
    [
      'BUSINESS_RULE_VIOLATION',
      'LATE_FEE_RULE_NONE',
      'The association has no late-fee rule yet. The owner sets it in Settings, Association. Nothing was drafted.',
    ],
    'no rule: nothing drafted'
  );
  const wrong = await settings('POST', {
    lateFeeRule: { ...RULE, item: 'Pool key' },
  });
  const neither = await settings('POST', {
    lateFeeRule: { graceDays: 15, item: 'Late fee' },
  });
  t.deepEqual(
    [
      wrong.status,
      wrong.payload.details?.reason,
      neither.status,
      (await settings('GET')).payload.settings.association.lateFeeRule,
    ],
    [422, 'LATE_FEE_ITEM_NOT_4200', 400, null],
    'an item not on 4200, and neither amount nor percent, are refused; nothing saved'
  );
  const set = await settings('POST', { lateFeeRule: RULE });
  const again = await settings('POST', { lateFeeRule: RULE });
  const got = (await settings('GET')).payload.settings.association;
  t.deepEqual(
    [
      set.status,
      set.payload.lateFeeRuleRequest.changed,
      set.payload.actionIds?.includes(set.payload.lateFeeRuleRequest.actionId),
      again.payload.lateFeeRuleRequest,
      got.lateFeeRule,
      got.lateFeeNote,
    ],
    [
      200,
      true,
      true,
      { changed: false, actionId: null },
      {
        ...RULE,
        words:
          'Late fee: 25.00, or 10% of the overdue assessment if more, charged once per assessment unpaid 15 days after its due date, when at least 50.00 of it is overdue',
      },
      LATE_FEE_NOTE,
    ],
    "the owner's rule, recorded once; the same again changes nothing"
  );
  const apa = set.payload.lateFeeRuleRequest.actionId;
  t.deepEqual(
    [set.payload.changed, set.payload.actionId, set.payload.actionIds],
    [true, apa, [apa]],
    'usu1: the top level says changed and names the action'
  );
  t.equal(again.payload.changed, false, 'usu1: and the same again says not');
  const action = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['action', 'approverId', 'detail'],
    filters: { name: set.payload.lateFeeRuleRequest.actionId },
  })) as Any[];
  t.deepEqual(
    [
      action[0].action,
      action[0].approverId,
      JSON.parse(action[0].detail).before,
    ],
    ['set_late_fee_rule', 'Owner (synthetic)', null],
    'set_late_fee_rule, with before and after'
  );
});

test('draft_late_fees: once per overdue assessment, the owner on the day, one batch', async (t) => {
  // Unit 104 sold to Lee Marsh from 04-10: Pat Quinn's March isn't Lee's.
  await write('record_unit_owner', {
    unit: 'Unit 104',
    party: 'Lee Marsh',
    fromDate: '2026-04-10',
  });
  const first = await write('draft_late_fees', { asOf: '2026-04-20' });
  t.deepEqual(
    first.drafted.map((d: Any) => [
      d.unit,
      d.lateFeeFor,
      d.unitOwner,
      d.overdue,
      d.amount,
    ]),
    [
      [
        'Unit 101',
        assessment('Unit 101', '02'),
        'Robin Hale',
        '100.00',
        '25.00',
      ],
      [
        'Unit 101',
        assessment('Unit 101', '03'),
        'Robin Hale',
        '300.00',
        '30.00',
      ],
      [
        'Unit 102',
        assessment('Unit 102', '01'),
        'Sam Ortiz',
        '300.00',
        '30.00',
      ],
      [
        'Unit 102',
        assessment('Unit 102', '02'),
        'Sam Ortiz',
        '300.00',
        '30.00',
      ],
      [
        'Unit 102',
        assessment('Unit 102', '03'),
        'Sam Ortiz',
        '300.00',
        '30.00',
      ],
      [
        'Unit 103',
        assessment('Unit 103', '03'),
        'Lee Marsh',
        '300.00',
        '30.00',
      ],
    ],
    'past due + 15 days (not April); 25.00 flat on 100.00, 10% on 300.00; not 104 February (40.00 < 50.00), not the pool key, not 105'
  );
  t.deepEqual(
    first.skipped.map((x: Any) => [x.unit, x.lateFeeFor, x.code]),
    [
      ['Unit 103', assessment('Unit 103', '01'), 'UNIT_OWNER_CHANGED'],
      ['Unit 103', assessment('Unit 103', '02'), 'UNIT_OWNER_CHANGED'],
      ['Unit 104', assessment('Unit 104', '03'), 'UNIT_OWNER_CHANGED'],
    ],
    'a fee bills the owner on its date: Kim Doyle and Pat Quinn no longer own theirs, and nobody else is billed'
  );
  t.equal(
    first.skipped[0].message,
    `${assessment(
      'Unit 103',
      '01'
    )} billed Kim Doyle for Unit 103, whose owner on 2026-04-20 is Lee Marsh. No late fee was drafted: a late fee bills the owner on its date.`,
    'the skip says why'
  );
  t.deepEqual(
    [first.batchReason, first.total, first.lateFeeNote, first.documents.length],
    ['Late fees on 6 overdue assessments, 175.00', '175.00', LATE_FEE_NOTE, 6],
    "W8's batch card"
  );

  // The owner withdraws the sale (core r140): Pat Quinn owns 104 again.
  await withdrawUnitOwner(fyo, {
    unit: 'Unit 104',
    agentId: 'human:Owner',
    reason: 'recorded in error (synthetic)',
    key: 'withdraw-104-delinq',
  });
  const second = await write('draft_late_fees', { asOf: '2026-04-20' });
  t.deepEqual(
    [
      second.drafted.map((d: Any) => [d.unit, d.unitOwner, d.amount]),
      second.alreadyDrafted.map((d: Any) => d.lateFeeFor).sort(),
      second.batchReason,
    ],
    [
      [['Unit 104', 'Pat Quinn', '30.00']],
      first.drafted.map((d: Any) => d.lateFeeFor).sort(),
      'Late fees on 1 overdue assessment, 30.00',
    ],
    'never twice: the earlier drafts are named, not drafted again; 104 March now bills Pat Quinn'
  );

  const fee = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: [
      'party',
      'propertyUnit',
      'lateFeeFor',
      'date',
      'dueDate',
      'submitted',
      'grandTotal',
    ],
    filters: { name: first.drafted[0].name },
  })) as Any[];
  const day = (v: unknown) => new Date(v as string).toISOString().slice(0, 10);
  t.deepEqual(
    [
      fee[0].party,
      fee[0].propertyUnit,
      fee[0].lateFeeFor,
      day(fee[0].date),
      day(fee[0].dueDate),
      Number(fee[0].submitted),
    ],
    [
      'Robin Hale',
      'Unit 101',
      assessment('Unit 101', '02'),
      '2026-04-20',
      '2026-05-05',
      0,
    ],
    "a draft dated asOf, due after the assessment's own 15 days, linked by lateFeeFor; nothing posts"
  );

  const docs = [...first.documents, ...second.documents];
  await post(docs, first.batchReason);
  const ledger = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: first.drafted[0].name, reverted: false },
  })) as Any[];
  const sum = (k: 'debit' | 'credit', a: string) =>
    ledger
      .filter((r) => r.account === acc(a))
      .reduce((s, r) => s.add(fyo.pesa(String(r[k] ?? 0))), fyo.pesa(0));
  t.deepEqual(
    [
      moneyToString(sum('debit', '1110')),
      moneyToString(sum('credit', '4200')),
      ledger.length,
    ],
    ['25.00', '25.00', 2],
    'posted through the batch: Dr 1110 / Cr 4200, balanced'
  );
  // Kill-tests (mutants): a unit invoice that isn't an assessment, a
  // draft credit note on a fee (it copies lateFeeFor and isn't a fee),
  // and the grace boundary.
  const key = await write('create_draft_sales_invoice', {
    party: 'Robin Hale',
    date: '2026-03-01',
    dueDate: '2026-03-01',
    propertyUnit: 'Unit 101',
    items: [{ item: 'Pool key', quantity: 1, rate: '80.00', tax: null }],
  });
  await post([{ schemaName: 'SalesInvoice', name: key.name }]);
  const feeNote = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: first.drafted[0].name,
    date: '2026-05-01',
  });
  const onGrace = await write('draft_late_fees', { asOf: '2026-05-01' });
  t.deepEqual(
    [onGrace.drafted, onGrace.alreadyDrafted],
    [[], []],
    "on April's due date + 15 days, nothing yet; a credit note on a fee isn't a fee; a pool key on a unit isn't an assessment"
  );
  await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name: feeNote.name,
  });
  const before = await read('list_delinquent_units', { asOf: '2026-04-19' });
  t.deepEqual(
    before.units.map((u: Any) => u.lateFeesCharged),
    ['0.00', '0.00', '0.00', '0.00'],
    'fees dated 04-20 are not charged as at 04-19'
  );
  const third = await write('draft_late_fees', { asOf: '2026-05-31' });
  t.deepEqual(
    [
      third.drafted.map((d: Any) => [d.unit, d.lateFeeFor]),
      third.alreadyDrafted,
    ],
    [
      [
        ['Unit 101', assessment('Unit 101', '04')],
        ['Unit 102', assessment('Unit 102', '04')],
        ['Unit 103', assessment('Unit 103', '04')],
        ['Unit 104', assessment('Unit 104', '04')],
      ],
      [],
    ],
    "a month later: April's assessments only; no fee on a fee, none twice (plan Q6)"
  );
  for (const d of third.documents)
    await write('discard_draft', { schemaName: 'SalesInvoice', name: d.name });

  const listed = await read('list_delinquent_units', { asOf: '2026-04-20' });
  t.deepEqual(
    listed.units.map((u: Any) => [u.unit, u.lateFeesCharged]),
    [
      ['Unit 102', '90.00'],
      ['Unit 103', '30.00'],
      ['Unit 101', '55.00'],
      ['Unit 104', '30.00'],
    ],
    'the late fees charged, per unit'
  );
});

test('the approved content names the assessment a fee is for', async (t) => {
  const { postingContent } = await import('models/posting/postingContent');
  const fees = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['name', 'lateFeeFor'],
    filters: { submitted: true },
  })) as Any[];
  const fee = fees.find((r) => r.lateFeeFor);
  const plain = fees.find((r) => !r.lateFeeFor);
  const c = (n: string) =>
    fyo.doc.getDoc('SalesInvoice', n).then((d) => postingContent(d) as Any);
  t.deepEqual(
    [(await c(fee.name)).lateFeeFor, 'lateFeeFor' in (await c(plain.name))],
    [fee.lateFeeFor, false],
    'a fee carries lateFeeFor; an invoice without one hashes as before'
  );
});

test('PERIOD_LOCKED: no fee dated in the closed period', async (t) => {
  await setPeriodLock(fyo, {
    lockDate: '2026-04-30',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'April closed',
  });
  const out = await refusal('draft_late_fees', { asOf: '2026-04-25' });
  t.deepEqual(
    [out?.code, out?.reason, out?.field],
    ['BUSINESS_RULE_VIOLATION', 'PERIOD_LOCKED', 'asOf'],
    'refused first, nothing drafted'
  );
  const cleared = await settings('POST', { lateFeeRule: null });
  t.deepEqual(
    [
      cleared.payload.lateFeeRuleRequest.changed,
      (await settings('GET')).payload.settings.association.lateFeeRule,
    ],
    [true, null],
    'null clears the rule'
  );
});

test('a company on another chart has no delinquency', async (t) => {
  const other = getTestFyo();
  const options = await resolveSetupWizardOptions(other, {
    country: 'United States',
    companyName: 'Plain Co (synthetic)',
    bankName: 'Bank',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, other);
  try {
    await invokeAgentTool(other, 'list_delinquent_units', {
      asOf: '2026-04-20',
    });
    t.fail('refused');
  } catch (e) {
    t.equal(
      (e as AgentToolError).details?.reason,
      'NOT_AN_ASSOCIATION',
      'NOT_AN_ASSOCIATION'
    );
  }
  await other.close();
});

test('an association file made before P4 opens with lateFeeFor and the rule fields; no rule, nothing listed', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-d104-'));
  // Removed however the test ends (task w1212, d104's S4).
  t.teardown(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'before-p4.db');
  const P4 = [
    'lateFeeGraceDays',
    'lateFeeAmount',
    'lateFeePercent',
    'lateFeeMinimumOverdue',
    'lateFeeItem',
  ];
  const columns = (table: string) => {
    const db = new BetterSQLite3(file, { readonly: true });
    try {
      return (
        db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[]
      ).map((c) => c.name);
    } finally {
      db.close();
    }
  };
  const si = SalesInvoiceSchema as { fields: { fieldname: string }[] };
  const hs = HoaSettingsSchema as { fields: { fieldname: string }[] };
  const siFields = [...si.fields];
  const hsFields = [...hs.fields];
  si.fields = siFields.filter((f) => f.fieldname !== 'lateFeeFor');
  hs.fields = hsFields.filter((f) => !P4.includes(f.fieldname));
  let made: Fyo | null = null;
  try {
    made = await openCompanyFyo(file, {
      companyName: 'Birch Hollow Owners Association (synthetic)',
      bankName: 'Synthetic Bank',
      country: 'United States',
      organizationType: 'hoa',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as NewCompanyOptions);
    t.notOk(
      made.schemaMap.HoaSettings?.fields.some((f) => P4.includes(f.fieldname)),
      'made without P4’s rule fields'
    );
  } finally {
    await made?.close();
    si.fields = siFields;
    hs.fields = hsFields;
  }
  t.notOk(columns('SalesInvoice').includes('lateFeeFor'), 'nor its column');
  const reopened = await openCompanyFyo(file);
  let out: Any;
  try {
    out = (
      await invokeAgentTool(reopened, 'list_delinquent_units', {
        asOf: '2026-04-20',
      })
    ).result;
  } finally {
    await reopened.close();
  }
  t.deepEqual(
    [
      columns('SalesInvoice').includes('lateFeeFor'),
      out.count,
      out.lateFeeRule,
    ],
    [true, 0, null],
    'reopened: the column is added; no rule, nothing listed'
  );
});

test('cleanup: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
