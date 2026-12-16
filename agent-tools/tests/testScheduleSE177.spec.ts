/**
 * Task us3 (#177, preview): Schedule SE (Form 1040) from a US sole
 * proprietor's books for a year to date, and Form 1040-ES's payment dates.
 *
 * - The figures, worked by hand from the 2026 form: under $400, under the
 *   wage base, at it and over it; the $400 stop to the cent.
 * - A loss and an exact zero: words, and no figure but line 31.
 * - To date: an entry the day after `asOf` is left out; line 31 is the
 *   Schedule C summary's own.
 * - The payment dates: the rule gives the dates the form prints, and moves
 *   a date past a weekend and a legal holiday.
 * - The view: the owner, a named approver and a viewer read it; the agent
 *   key is refused there and reads through its tool. It writes nothing.
 *
 * Synthetic companies only. Each test gives its own `now`, so the run's
 * clock doesn't matter; the tool and the view are read with `asOf`.
 */
import { resolveSetupWizardOptions } from 'server/core';
import { makeCredential } from 'server/credentials';
import setupInstance from 'setup/setupInstance';
import type { Fyo } from 'fyo';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { usPayrollYear } from 'models/payroll/us/rates';
import { ModelNameEnum } from 'models/types';
import { SCHEDULE_C_YEARS } from 'regional/forms/usScheduleC';
import {
  estimatedTaxDates,
  nextBusinessDay,
  SCHEDULE_SE_LEAVES_OUT,
  SCHEDULE_SE_PREVIEW_NOTE,
  SCHEDULE_SE_YEARS,
  scheduleSeFigures,
} from 'regional/forms/usScheduleSE';
import { VIEWER_VIEWS } from '../approverHttp';
import { runInCompany } from '../companyContext';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { scheduleSePreview } from '../tools/usScheduleSE';
import { handleViewRequest, VIEW_ROUTES } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const Y = SCHEDULE_SE_YEARS[0];
/** 16:00 UTC on a day: the same day in every US zone and in UTC. */
const at = (day: string) => new Date(`${day}T16:00:00.000Z`);
const DEC = at('2026-12-15');

const fyo = getTestFyo();
const loss = getTestFyo();
const corp = getTestFyo();

async function company(f: Fyo, companyName: string, type?: string) {
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(f, {
      country: 'United States',
      companyName,
      fiscalYearStart: '2026-01-01',
      ...(type ? { organizationType: type } : {}),
    } as Any),
    f
  );
}
async function post(f: Fyo, date: string, rows: [string, number, number][]) {
  const je = f.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(`${date}T00:00:00`),
  });
  for (const [account, debit, credit] of rows)
    await je.append('accounts', {
      account,
      debit: f.pesa(debit),
      credit: f.pesa(credit),
    } as Any);
  await je.sync();
  await je.submit();
}
const sale = (f: Fyo, date: string, amount: number) =>
  post(f, date, [
    ['Cash', amount, 0],
    ['Service', 0, amount],
  ]);
async function refusal(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    const err = e as AgentToolError;
    const d = err.details as Any;
    return [err.code, d?.reason ?? d?.field, err.message];
  }
}
const figures = (r: Any) => [
  r.outcome,
  r.line31,
  r.netEarnings,
  r.socialSecurity,
  r.medicare,
  r.selfEmploymentTax,
  r.deductibleHalf,
];

test('the figures by hand, from the 2026 form’s lines', (t) => {
  const of = (line31: bigint) => {
    const f = scheduleSeFigures(Y, line31) as Any;
    return [
      f.outcome,
      f.netEarnings,
      f.socialSecurity,
      f.medicare,
      f.tax,
      f.deductibleHalf,
    ];
  };
  const none = [undefined, undefined, undefined, undefined];
  t.deepEqual(
    of(43300n),
    ['under-400', 39988n, ...none],
    '433.00 × 92.35% = 399.88, under $400: the form stops'
  );
  t.deepEqual(
    of(43312n),
    ['under-400', 39999n, ...none],
    '433.12: 399.99, still under'
  );
  t.deepEqual(
    of(43313n),
    ['tax', 40000n, 4960n, 1160n, 6120n, 3060n],
    '433.13: line 4c is entered as 400.00, not less than $400, so the tax applies'
  );
  t.deepEqual(
    of(43400n),
    ['tax', 40080n, 4970n, 1162n, 6132n, 3066n],
    '434.00, the instructions’ own whole-dollar floor'
  );
  t.deepEqual(
    of(9100000n),
    ['tax', 8403850n, 1042077n, 243712n, 1285789n, 642895n],
    '91,000.00, under the wage base'
  );
  t.deepEqual(
    [of(19978343n), (scheduleSeFigures(Y, 19978343n) as Any).overWageBase],
    [['tax', 18450000n, 2287800n, 535050n, 2822850n, 1411425n], false],
    '199,783.43: exactly the 184,500 base'
  );
  t.deepEqual(
    [of(25000000n), (scheduleSeFigures(Y, 25000000n) as Any).overWageBase],
    [['tax', 23087500n, 2287800n, 669538n, 2957338n, 1478669n], true],
    '250,000.00, over it: 12.4% stops at 184,500, 2.9% on all of it'
  );
  t.deepEqual(
    [scheduleSeFigures(Y, 0n), scheduleSeFigures(Y, -500000n)],
    [{ outcome: 'no-profit' }, { outcome: 'no-profit' }],
    'zero and a loss: nothing is worked out'
  );
  t.end();
});

test('the dated table: one year, the payroll table’s wage base, Schedule C’s years, the sources', (t) => {
  t.deepEqual(
    [
      SCHEDULE_SE_YEARS.map((y) => y.year),
      Y.wageBase,
      [Y.netEarningsRate, Y.socialSecurityRate, Y.medicareRate, Y.floor],
    ],
    [[2026], 18450000n, [9235n, 1240n, 290n, 40000n]],
    '2026: $184,500, 92.35%, 12.4%, 2.9%, $400'
  );
  for (const y of SCHEDULE_SE_YEARS) {
    t.equal(
      y.wageBase,
      BigInt(usPayrollYear(y.year).socialSecurityWageBase) * 100n,
      `${y.year}: the same wage base as payroll’s`
    );
    t.ok(
      SCHEDULE_C_YEARS.some((c) => c.year === y.year),
      `${y.year}: Schedule C has the year its line 31 comes from`
    );
  }
  t.ok(
    /90 FR 49047/.test(Y.wageBaseSource) &&
      /f1040sse\.pdf/.test(Y.form) &&
      /i1040sse/.test(Y.instructions) &&
      /f1040es\.pdf/.test(Y.estimatedTax.source),
    'SSA’s notice, the form, its instructions and Form 1040-ES are cited'
  );
  t.end();
});

test('Form 1040-ES’s dates: the rule gives the printed dates, and moves past weekends and holidays', (t) => {
  const on = (today: string) =>
    estimatedTaxDates(Y, today).map((d) => [d.payment, d.due, d.state]);
  t.deepEqual(
    estimatedTaxDates(Y, '2026-12-15').map((d) => d.due),
    Y.estimatedTax.payments.map((p) => p.printed),
    'the rule on each 15th gives what Form 1040-ES (2026) prints'
  );
  t.deepEqual(
    on('2026-12-15'),
    [
      [1, '2026-04-15', 'passed'],
      [2, '2026-06-15', 'passed'],
      [3, '2026-09-15', 'passed'],
      [4, '2027-01-15', 'next'],
    ],
    'in December the January payment is next'
  );
  t.deepEqual(
    [on('2026-06-15'), on('2026-06-16'), on('2027-01-16')].map((r) =>
      r.map((d) => d[2])
    ),
    [
      ['passed', 'next', 'later', 'later'],
      ['passed', 'passed', 'next', 'later'],
      ['passed', 'passed', 'passed', 'passed'],
    ],
    'due today is still next; the day after it has passed; after January none is next'
  );
  const holidays2023 = new Set(['2023-04-17', '2023-01-16']);
  t.deepEqual(
    [
      nextBusinessDay('2023-04-15', holidays2023),
      nextBusinessDay('2023-01-15', holidays2023),
      nextBusinessDay('2023-04-15', new Set()),
      nextBusinessDay('2025-06-15', new Set()),
    ],
    ['2023-04-18', '2023-01-17', '2023-04-17', '2025-06-16'],
    'a Saturday then Emancipation Day (observed): April 18, 2023; a Sunday then Martin Luther King, Jr. Day: January 17; a weekend alone: Monday'
  );
  const moved = estimatedTaxDates(
    {
      ...Y,
      estimatedTax: {
        ...Y.estimatedTax,
        payments: [
          { fifteenth: '2026-04-16', printed: '' },
          { fifteenth: '2027-01-16', printed: '' },
        ],
      },
    },
    '2026-01-01'
  ).map((d) => d.due);
  t.deepEqual(
    moved,
    ['2026-04-17', '2027-01-19'],
    'the table’s own holidays are read: the year’s (April 16, 2026) and the next January’s (Saturday January 16, 2027 to the Tuesday after the holiday)'
  );
  t.end();
});

test('setup: a consultant with a year to date', async (t) => {
  await company(fyo, 'Consultant SE Synthetic', 'sole-proprietor');
  await sale(fyo, '2026-02-10', 433);
  await sale(fyo, '2026-04-01', 90567);
  await sale(fyo, '2026-12-16', 159000);
  t.end();
});

test('to date: line 31 up to asOf, and the three cases from the books', async (t) => {
  const under = await scheduleSePreview(
    { fyo },
    { year: '2026', asOf: '2026-03-31' },
    DEC
  );
  t.deepEqual(
    figures(under),
    ['under-400', '433.00', '399.88', null, null, null, null],
    'to March 31: 433.00; net earnings and no tax figure'
  );
  t.ok(
    /under \$400\.00/.test(under.summary) &&
      /there is no self-employment tax from this business so far/.test(
        under.summary
      ),
    'and says so in words'
  );
  const mid = await scheduleSePreview({ fyo }, { year: '2026' }, DEC);
  t.deepEqual(
    [mid.fromDate, mid.asOf, figures(mid)],
    [
      '2026-01-01',
      '2026-12-15',
      [
        'tax',
        '91000.00',
        '84038.50',
        '10420.77',
        '2437.12',
        '12857.89',
        '6428.95',
      ],
    ],
    'asOf left out: today (December 15); the sale of the 16th isn’t in it'
  );
  t.ok(
    /for this business alone: \$12,857\.89/.test(mid.summary),
    'the tax, for this business alone'
  );
  const over = await scheduleSePreview(
    { fyo },
    { year: '2026', asOf: '2026-12-16' },
    DEC
  );
  t.deepEqual(
    [figures(over), over.notes.some((n) => /stops at \$184,500\.00/.test(n))],
    [
      [
        'tax',
        '250000.00',
        '230875.00',
        '22878.00',
        '6695.38',
        '29573.38',
        '14786.69',
      ],
      true,
    ],
    'with the 16th: 250,000, over the wage base, said in a note'
  );
  t.notOk(
    mid.notes.some((n) => /stops at/.test(n)),
    'under the base: no such note'
  );
  const ended = await scheduleSePreview(
    { fyo },
    { year: '2026' },
    at('2027-03-01')
  );
  const c = (
    await invokeAgentTool(fyo, 'get_schedule_c_summary', { year: '2026' })
  ).result as Any;
  t.deepEqual(
    [ended.asOf, ended.line31, c.tie.line31, c.toDate],
    ['2026-12-31', '250000.00', '250000.00', '2026-12-31'],
    'the year ended: December 31, and Schedule C’s own line 31; the summary still reads the whole year'
  );
  t.end();
});

test('the dates’ state is by today, not by asOf', async (t) => {
  const r = await scheduleSePreview(
    { fyo },
    { year: '2026', asOf: '2026-03-31' },
    DEC
  );
  t.deepEqual(
    [r.asOf, r.estimatedTax.today, r.estimatedTax.dates.map((d) => d.state)],
    ['2026-03-31', '2026-12-15', ['passed', 'passed', 'passed', 'next']],
    'figures to March 31, read on December 15: three dates have passed'
  );
  t.ok(
    /the \$400 test is on the total/.test(
      r.leavesOut.find((x) => x.item === 'other-businesses')?.note ?? ''
    ),
    'other businesses: the $400 test is on the total of them'
  );
  t.end();
});

test('today is the company’s, in its own time zone', async (t) => {
  // 05:00 UTC on April 16: still April 15 in Los Angeles, the 16th in UTC.
  const now = new Date('2026-04-16T05:00:00.000Z');
  const first = async () => {
    const r = await scheduleSePreview({ fyo }, { year: '2026' }, now);
    return [r.asOf, r.estimatedTax.today, r.estimatedTax.dates[0].state];
  };
  const was = (fyo.singles.SystemSettings?.timeZone ?? null) as string | null;
  try {
    await fyo.singles.SystemSettings!.setAndSync(
      'timeZone',
      'America/Los_Angeles'
    );
    t.deepEqual(
      await first(),
      ['2026-04-15', '2026-04-15', 'next'],
      'Los Angeles: the first payment is due today, not passed'
    );
    await fyo.singles.SystemSettings!.setAndSync('timeZone', 'Etc/UTC');
    t.deepEqual(
      await first(),
      ['2026-04-16', '2026-04-16', 'passed'],
      'UTC: it was due yesterday'
    );
  } finally {
    await fyo.singles.SystemSettings!.setAndSync('timeZone', was);
  }
  t.end();
});

test('a preview: the note, what it leaves out, the dates, the sources; nothing else is worked out', async (t) => {
  const r = await scheduleSePreview({ fyo }, { year: '2026' }, DEC);
  t.deepEqual(
    [
      r.status,
      r.statusNote,
      r.complete,
      r.unplaced,
      r.currency,
      r.leavesOut.map((x) => x.item),
      r.leavesOut.length === SCHEDULE_SE_LEAVES_OUT.length,
      r.estimatedTax.today,
      r.estimatedTax.dates.map((d) => [d.due, d.state]),
    ],
    [
      'preview',
      SCHEDULE_SE_PREVIEW_NOTE,
      true,
      null,
      'USD',
      [
        'wages',
        'other-businesses',
        'spouse',
        'additional-medicare',
        'church',
        'optional-methods',
        'line-31',
        'not-subject',
      ],
      true,
      '2026-12-15',
      [
        ['2026-04-15', 'passed'],
        ['2026-06-15', 'passed'],
        ['2026-09-15', 'passed'],
        ['2027-01-15', 'next'],
      ],
    ],
    'the preview note, every item left out, the dates by today'
  );
  t.deepEqual(
    r.rates,
    {
      netEarnings: '92.35%',
      socialSecurity: '12.4%',
      medicare: '2.9%',
      floor: '400.00',
      wageBase: '184500.00',
    },
    'the year’s rates, as printed'
  );
  t.ok(
    /no income tax, safe harbour or amount to pay/.test(r.estimatedTax.note),
    'dates only'
  );
  const c = (
    await invokeAgentTool(fyo, 'get_schedule_c_summary', { year: '2026' })
  ).result as Any;
  const item = c.forThePreparer.find(
    (x: Any) => x.item === 'self-employment-tax'
  );
  t.ok(
    /The Schedule C page shows a preview of it/.test(item.note) &&
      !/doesn’t compute it/.test(item.note),
    'the Schedule C summary’s self-employment item names the preview'
  );
  t.end();
});

test('a loss, and exactly zero: no self-employment tax, and no other figure', async (t) => {
  await company(loss, 'Loss SE Synthetic', 'sole-proprietor');
  await post(loss, '2026-03-01', [
    ['Office Rent', 5000, 0],
    ['Cash', 0, 5000],
  ]);
  await sale(loss, '2026-06-01', 5000);
  for (const [asOf, line31] of [
    ['2026-05-31', '-5000.00'],
    ['2026-06-30', '0.00'],
  ]) {
    const r = await scheduleSePreview(
      { fyo: loss },
      { year: '2026', asOf },
      DEC
    );
    t.deepEqual(
      figures(r),
      ['no-profit', line31, null, null, null, null, null],
      `${line31}: every other figure null`
    );
    t.ok(
      /^No profit from .* so there is no self-employment tax from this business\.$/.test(
        r.summary
      ),
      'in words'
    );
  }
  t.end();
});

test('an account on no Schedule C line: the summary itself says not final, and concludes nothing', async (t) => {
  const own = async (name: string, parentAccount: string) => {
    const parent = await loss.doc.getDoc('Account', parentAccount);
    await loss.doc
      .getNewDoc('Account', {
        name,
        parentAccount,
        rootType: parent.rootType as string,
        isGroup: false,
      })
      .sync();
  };
  const read = (asOf: string) =>
    scheduleSePreview({ fyo: loss }, { year: '2026', asOf }, DEC);
  // Income on no line (verifier v1): the business really made money.
  await own('Widgets', 'Direct Income');
  await post(loss, '2026-07-01', [
    ['Cash', 60000, 0],
    ['Widgets', 0, 60000],
  ]);
  const none = await read('2026-07-31');
  t.deepEqual(
    [none.outcome, none.line31, none.complete, none.unplaced],
    ['no-profit', '0.00', false, { accounts: 1, amount: '-60000.00' }],
    'line 31 is zero without the 60,000.00 of income'
  );
  t.equal(
    none.summary,
    'Not final: 1 account is on no Schedule C line yet. Without it, this business shows no profit from 2026-01-01 to 2026-07-31; placing it can change whether there is self-employment tax.',
    'no profit: not final, and no "there is no self-employment tax"'
  );
  // task usu1: Schedule C's notes say what leaving it out does to line 31.
  const notes = async () => {
    const c = (
      await invokeAgentTool(loss, 'get_schedule_c_summary', { year: '2026' })
    ).result as Any;
    return [
      c.tie.unplaced.amount,
      c.lines.find((l: Any) => l.line === '31').note.split('. ')[0],
      c.tie.note.split(';')[0],
    ];
  };
  t.deepEqual(
    await notes(),
    [
      '-60000.00',
      'Not final: 1 account on no line (unmapped) is left out of line 31 until it is placed, which makes it 60,000.00 lower',
      'Not final: line 31 leaves out 1 account on no line (unmapped), which makes it 60,000.00 lower',
    ],
    'income left out: lower, no bare minus'
  );
  await sale(loss, '2026-08-01', 300);
  const under = await read('2026-08-31');
  t.equal(
    under.summary,
    'Not final: 1 account is on no Schedule C line yet. Without it, net earnings from 2026-01-01 to 2026-08-31 are $277.05, under $400.00; placing it can change whether there is self-employment tax.',
    'under $400: the same'
  );
  await own('Gizmo Costs', 'Indirect Expenses');
  await sale(loss, '2026-09-01', 90700);
  await post(loss, '2026-09-02', [
    ['Gizmo Costs', 700, 0],
    ['Cash', 0, 700],
  ]);
  const tax = await read('2026-09-30');
  t.deepEqual(
    [tax.outcome, tax.line31, tax.summary],
    [
      'tax',
      '91000.00',
      "Not final: 2 accounts are on no Schedule C line yet. Without them, self-employment tax on this business's profit from 2026-01-01 to 2026-09-30, for this business alone, is $12,857.89.",
    ],
    'a tax figure: not final either; two accounts'
  );
  for (const r of [none, under, tax])
    t.ok(
      /^Not final: .* left out of line 31 until/.test(r.notes[0]) &&
        !/there is no self-employment tax/.test(JSON.stringify(r)),
      `${r.outcome}: the first note says so too, and nothing concludes there is no tax`
    );
  t.end();
});

test('refusals: another year, a day outside it, a year not started, a company that isn’t a sole proprietor', async (t) => {
  await company(corp, 'Corp SE Synthetic');
  const get = (f: Fyo, args: Any, now = DEC) =>
    refusal(scheduleSePreview({ fyo: f }, args, now));
  for (const year of ['2025', '2027']) {
    const r = await get(fyo, { year });
    t.deepEqual(
      [
        r?.slice(0, 2),
        new RegExp(`for 2026 only.*${year} isn't`).test(`${r?.[2]}`),
      ],
      [['VALIDATION_ERROR', 'year'], true],
      `${year}: refused in words`
    );
  }
  t.deepEqual(
    [
      (await get(fyo, { year: '2026', asOf: '2025-12-31' }))?.slice(0, 2),
      (await get(fyo, { year: '2026', asOf: '2027-01-01' }))?.slice(0, 2),
      (await get(fyo, { year: '2026' }, at('2025-12-30')))?.slice(0, 2),
      (await get(corp, { year: '2026' }))?.slice(0, 2),
      (await get(corp, { year: '2025' }))?.slice(0, 2),
    ],
    [
      ['VALIDATION_ERROR', 'asOf'],
      ['VALIDATION_ERROR', 'asOf'],
      ['VALIDATION_ERROR', 'year'],
      ['BUSINESS_RULE_VIOLATION', 'SCHEDULE_C_NOT_A_SOLE_PROPRIETOR'],
      ['BUSINESS_RULE_VIOLATION', 'SCHEDULE_C_NOT_A_SOLE_PROPRIETOR'],
    ],
    'a day outside the year; a year not started; a C corporation, told of its type before the year'
  );
  t.end();
});

test('GET /api/view/schedule-se-preview: the owner, a named approver and a viewer read it; the agent key only its tool; it writes nothing', async (t) => {
  const APPROVER = 'test-approver-token-schedule-se-177-0123456789ab';
  const AGENT = 'test-agent-token-schedule-se-177-0123456789abcd';
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  const query = { year: '2026', asOf: '2026-12-15' };
  const view = (token: string | null, q: Record<string, string> = query) =>
    handleViewRequest(
      {
        method: 'GET',
        route: 'schedule-se-preview',
        query: q,
        headers: token ? { authorization: `Bearer ${token}` } : {},
      } as Any,
      { getFyo: () => fyo } as Any
    ) as Promise<{ status?: number; payload: Any }>;
  const tables = [
    ModelNameEnum.AccountingLedgerEntry,
    ModelNameEnum.JournalEntry,
    'AuditRecord',
    'ApproverAction',
  ];
  const counts = async () => {
    const out: number[] = [];
    for (const x of tables)
      out.push(
        ((await fyo.db.getAllRaw(x, { fields: ['name'] })) as unknown[]).length
      );
    return out;
  };
  try {
    const people = await runInCompany(
      {
        id: 'main',
        fyo: () => fyo,
        approverToken: () => APPROVER,
        agentToken: () => AGENT,
      },
      async () => {
        const answers: Record<string, Any> = {};
        for (const kind of ['approver', 'viewer'] as const) {
          const made = await makeCredential(
            fyo,
            { kind, fullName: `${kind} (synthetic)` },
            {
              approverId: 'Owner (synthetic)',
              approverKind: 'human',
              reason: 'us3 test',
            }
          );
          answers[kind] = await view(made.token);
        }
        return answers;
      }
    );
    const before = await counts();
    const owner = await view(APPROVER);
    const agent = await view(AGENT);
    const none = await view(null);
    const bad = await view(APPROVER, { year: '26' });
    const tool = (await invokeAgentTool(fyo, 'get_schedule_se_preview', query))
      .result as Any;
    t.deepEqual(await counts(), before, 'the reads write nothing');
    t.deepEqual(
      [
        [owner.status ?? 200, owner.payload.scheduleSe.selfEmploymentTax],
        owner.payload.scheduleSe,
        [people.approver.status ?? 200, people.approver.payload],
        [people.viewer.status ?? 200, people.viewer.payload],
        [agent.status, agent.payload.code],
        none.status,
        [bad.status, bad.payload.details?.field],
      ],
      [
        [200, '12857.89'],
        tool,
        [200, owner.payload],
        [200, owner.payload],
        [403, 'FORBIDDEN'],
        401,
        [400, 'year'],
      ],
      'the same answer for each reader, the tool’s own; the agent key 403, no key 401'
    );
    t.deepEqual(
      [
        (VIEW_ROUTES as readonly string[]).includes('schedule-se-preview'),
        VIEWER_VIEWS.has('schedule-se-preview'),
      ],
      [true, true],
      'a view, on the viewer’s list'
    );
  } finally {
    delete process.env.PACIOLI_APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  }
  t.end();
});

closeTestFyo(corp, __filename);
closeTestFyo(loss, __filename);
closeTestFyo(fyo, __filename);
