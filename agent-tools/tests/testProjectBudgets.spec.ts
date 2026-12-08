/**
 * #93 event budgets: budget lines by project (and cost centre), the
 * variance by project, and projects compared across years.
 *
 * Lead's decisions (team/task/93/brief.md): a project's budget and actual
 * are for the whole project, whatever the dates (an event's costs often
 * start the year before); per account: each project's budget, actual,
 * actual as % of budget and the change in actual from the previous project.
 *
 * The issue's synthetic example: Festival 2024 food budget 8,000, actual
 * 7,200 (90%); Festival 2025 budget 8,500, actual 8,640 (101.6%), +20% on
 * 2024. Festival 2025's budget and costs start in fiscal year 2024.
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { handleViewRequest, ViewRoute } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-project-budgets-0123';
const fyo = getTestFyo();
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `project-budgets-${tool}-${++seq}`,
    agentId: 'project-budget-agent',
    reason: 'project budgets test',
    ...input,
  });
const refused = async (fn: () => Promise<unknown>): Promise<AgentToolError> => {
  try {
    await fn();
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error('not refused');
};
const view = async (route: string, query: Record<string, string> = {}) =>
  (await handleViewRequest(
    {
      method: 'GET',
      route: route as ViewRoute,
      params: {},
      query,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };

/** A journal entry posted straight through the core (no gate in tests). */
async function postJE(
  f: Fyo,
  date: string,
  rows: [string, number, number, Record<string, string>?][]
) {
  const je = f.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO(date),
  });
  for (const [account, debit, credit, dims] of rows)
    await je.append('accounts', {
      account,
      debit: f.pesa(debit),
      credit: f.pesa(credit),
      ...(dims ?? {}),
    });
  await je.sync();
  await je.submit();
  return je.name!;
}

const a: Record<string, string> = {};
const F23 = 'Festival 2023';
const F24 = 'Festival 2024';
const F25 = 'Festival 2025';

test('setup: a US company (fiscal year Jan–Dec), three festival projects, two years of entries', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Festival Society',
    fiscalYearStart: '2024-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup', 'accountType'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  const leaf = (rootType: string) =>
    accounts.filter(
      (x) => x.rootType === rootType && !Number(x.isGroup) && !x.accountType
    );
  a.food = leaf('Expense')[0].name;
  a.venue = leaf('Expense')[1].name;
  a.tickets = leaf('Income')[0].name;
  a.cash = accounts.find(
    (x) => x.accountType === 'Cash' && !Number(x.isGroup)
  ).name;
  a.bank = accounts.find(
    (x) => x.rootType === 'Asset' && !Number(x.isGroup) && x.name !== a.cash
  ).name;
  for (const p of [F23, F24, F25]) await write('create_project', { name: p });
  await write('create_cost_center', { name: 'Events', isGroup: true });
  await write('create_cost_center', { name: 'Main stage', parent: 'Events' });

  // Festival 2024: food 7,200 and tickets 18,000, in June 2024.
  await postJE(fyo, '2024-06-15', [
    [a.food, 7200, 0, { project: F24, costCenter: 'Main stage' }],
    [a.cash, 0, 7200],
  ]);
  await postJE(fyo, '2024-06-16', [
    [a.cash, 18000, 0],
    [a.tickets, 0, 18000, { project: F24 }],
  ]);
  // Festival 2025: a food deposit of 1,000 on the last day of fiscal
  // 2024, the rest (7,640) on the first day of 2025; tickets 25,000.
  await postJE(fyo, '2024-12-31', [
    [a.food, 1000, 0, { project: F25 }],
    [a.cash, 0, 1000],
  ]);
  await postJE(fyo, '2025-01-01', [
    [a.food, 7640, 0, { project: F25 }],
    [a.cash, 0, 7640],
  ]);
  await postJE(fyo, '2025-06-20', [
    [a.cash, 25000, 0],
    [a.tickets, 0, 25000, { project: F25 }],
  ]);
  // Not a festival's: food 500 in 2025 with no project.
  await postJE(fyo, '2025-03-03', [
    [a.food, 500, 0],
    [a.cash, 0, 500],
  ]);
  t.pass('ready');
});

test('set_budget: lines carry a project and a cost centre', async (t) => {
  const b24 = await write('set_budget', {
    name: 'Events 2024',
    fromDate: '2024-01-01',
    toDate: '2024-12-31',
    lines: [
      {
        account: a.food,
        period: '2024-06',
        amount: '8000',
        project: F24,
        costCenter: 'Main stage',
      },
      { account: a.tickets, period: '2024-06', amount: '20000', project: F24 },
      // Festival 2025's budget starts in fiscal 2024.
      { account: a.food, period: '2024-12', amount: '2000', project: F25 },
    ],
  });
  const f24 = b24.budget.lines.find(
    (l: Any) => l.project === F24 && l.account === a.food
  );
  t.equal(f24?.costCenter, 'Main stage', 'the line keeps its cost centre');
  t.equal(f24?.project, F24, 'and its project');
  await write('set_budget', {
    name: 'Events 2025',
    fromDate: '2025-01-01',
    toDate: '2025-12-31',
    lines: [
      { account: a.food, period: '2025-06', amount: '6500', project: F25 },
      { account: a.food, period: '2025-06', amount: '300' },
    ],
  });
  t.pass('the same account and month with and without a project');
});

test('get_budget_variance: by project, by cost centre (a group takes its descendants), unchanged without', async (t) => {
  const row = (v: Any, account: string) =>
    v.rows.find((r: Any) => r.account === account && !r.isGroup);
  const all = await read('get_budget_variance', { budget: 'Events 2025' });
  t.equal(
    row(all, a.food).total.budget,
    '6800.00',
    'no filter: every line of the account (6,500 + 300)'
  );
  t.equal(
    row(all, a.food).total.actual,
    '8140.00',
    'no filter: every row (7,640 + 500)'
  );
  const f25 = await read('get_budget_variance', {
    budget: 'Events 2025',
    project: F25,
  });
  t.equal(row(f25, a.food).total.budget, '6500.00', 'Festival 2025 lines');
  t.equal(row(f25, a.food).total.actual, '7640.00', 'Festival 2025 rows');
  const none = await read('get_budget_variance', {
    budget: 'Events 2025',
    project: null,
  });
  t.equal(row(none, a.food).total.budget, '300.00', 'null: unassigned lines');
  t.equal(row(none, a.food).total.actual, '500.00', 'null: unassigned rows');
  const events = await read('get_budget_variance', {
    budget: 'Events 2024',
    costCenter: 'Events',
  });
  t.equal(
    row(events, a.food).total.budget,
    '8000.00',
    'the group centre takes its child'
  );
  t.equal(row(events, a.food).total.actual, '7200.00');
});

test('get_project_comparison: the issue example, whole projects across fiscal years', async (t) => {
  const c = await read('get_project_comparison', {
    projects: [F23, F24, F25],
  });
  t.deepEqual(c.projects, [F23, F24, F25], 'in the order given');
  const food = c.expense.accounts.find((r: Any) => r.account === a.food);
  const [p23, p24, p25] = food.projects;
  t.deepEqual(
    [p23.budget, p23.actual, p23.percentOfBudget, p23.change],
    [null, '0.00', null, null],
    'a project with no rows: 0 and no budget, not an error'
  );
  t.deepEqual(
    [p24.budget, p24.actual, p24.percentOfBudget],
    ['8000.00', '7200.00', '90.0'],
    'Festival 2024: 8,000 / 7,200 = 90%'
  );
  t.deepEqual(
    [p25.budget, p25.actual, p25.percentOfBudget],
    ['8500.00', '8640.00', '101.6'],
    'Festival 2025: lines and rows in both fiscal years count (2,000 + 6,500; 1,000 + 7,640)'
  );
  t.deepEqual(
    p25.change,
    { amount: '1440.00', percent: '20.0' },
    '+1,440, +20% on 2024'
  );
  const tickets = c.income.accounts.find((r: Any) => r.account === a.tickets);
  t.deepEqual(
    [tickets.projects[2].budget, tickets.projects[2].actual],
    [null, '25000.00'],
    'an account with no budget shows the actual and no budget'
  );
  t.deepEqual(
    c.net.projects.map((p: Any) => p.actual),
    ['0.00', '10800.00', '16360.00'],
    'net = income − expense'
  );
  const csv = await read('get_project_comparison', {
    projects: [F24, F25],
    format: 'csv',
  });
  t.ok(/^section,account,/.test(csv.csv), 'csv header');
  const v = await view('project-comparison', {
    projects: [F23, F24, F25].join(','),
  });
  t.equal(v.status, 200, 'the view answers');
  t.deepEqual(v.payload.expense, c.expense, 'the view gives the tool figures');
});

test('refusals: unknown project, a group centre, a project on a balance sheet account', async (t) => {
  const unknown = await refused(() =>
    read('get_project_comparison', { projects: ['Festival 1999'] })
  );
  t.equal(unknown.code, 'NOT_FOUND');
  const group = await refused(() =>
    write('set_budget', {
      name: 'Bad centre',
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
      lines: [
        {
          account: a.food,
          period: '2025-01',
          amount: '1',
          costCenter: 'Events',
        },
      ],
    })
  );
  t.equal(group.code, 'VALIDATION_ERROR', 'a group cost centre is refused');
  const bs = await refused(() =>
    write('set_budget', {
      name: 'Bad account',
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
      lines: [
        { account: a.bank, period: '2025-01', amount: '1', project: F25 },
      ],
    })
  );
  t.equal(bs.code, 'VALIDATION_ERROR', 'a project on a balance sheet account');
});

test('two budgets of overlapping years naming a project: refused until `budgets` says which', async (t) => {
  await write('set_budget', {
    name: 'Events 2025 revised',
    fromDate: '2025-01-01',
    toDate: '2025-12-31',
    lines: [
      { account: a.food, period: '2025-06', amount: '7000', project: F25 },
    ],
  });
  const e = await refused(() =>
    read('get_project_comparison', { projects: [F24, F25] })
  );
  t.equal(e.code, 'CONFLICT', 'CONFLICT');
  t.equal(e.details?.field, 'budgets', 'on budgets');
  t.deepEqual(
    e.details?.budgets,
    ['Events 2025', 'Events 2025 revised'],
    'naming the two budgets'
  );
  t.ok(
    /in Events 2025 and Events 2025 revised, both for 2025/.test(e.message),
    `in words: ${e.message}`
  );
  t.deepEqual(
    e.details?.overlaps,
    [
      {
        projects: [F25],
        budgets: [
          { name: 'Events 2025', fromDate: '2025-01-01', toDate: '2025-12-31' },
          {
            name: 'Events 2025 revised',
            fromDate: '2025-01-01',
            toDate: '2025-12-31',
          },
        ],
      },
    ],
    'v2 (S2-1): every overlap, for the page to offer a choice of one in each'
  );
  const both = await refused(() =>
    read('get_project_comparison', {
      projects: [F24, F25],
      budgets: ['Events 2025', 'Events 2025 revised'],
    })
  );
  t.deepEqual(
    [both.code, both.details?.field],
    ['CONFLICT', 'budgets'],
    'v2 (S2-1): choosing both overlapping budgets is refused as the default is (no double count)'
  );
  // v2 (S2-1): `budgets` chooses only between budgets that overlap; the

  // rest (Events 2024: Festival 2024's budget and 2025's deposit) count.

  const c = await read('get_project_comparison', {
    projects: [F24, F25],
    budgets: ['events 2025 REVISED'],
  });
  t.deepEqual(
    c.budgets,
    ['Events 2024', 'Events 2025 revised'],
    'the budgets counted: the chosen one and every budget that overlaps none'
  );
  t.equal(
    c.expense.accounts.find((r: Any) => r.account === a.food).projects[0]
      .budget,
    '8000.00',
    'Festival 2024 keeps its budget (Events 2024)'
  );
  t.deepEqual(
    c.overlaps,
    [
      {
        projects: [F25],
        budgets: [
          { name: 'Events 2025', fromDate: '2025-01-01', toDate: '2025-12-31' },
          {
            name: 'Events 2025 revised',
            fromDate: '2025-01-01',
            toDate: '2025-12-31',
          },
        ],
        counted: 'Events 2025 revised',
      },
    ],
    'the answer says which of the overlap was counted'
  );
  const food = c.expense.accounts.find((r: Any) => r.account === a.food);
  t.equal(
    food.projects[1].budget,
    '9000.00',
    'Festival 2025: 2,000 (2024) + 7,000 (revised)'
  );
  t.equal(food.projects[1].percentOfBudget, '96.0');
  const csv = await read('get_project_comparison', {
    projects: [F24, F25],
    budgets: ['Events 2025 revised'],
    format: 'csv',
  });
  const lines = csv.csv.trim().split('\n');
  t.equal(
    lines[0],
    'section,account,accountNumber,kind,project,budget,actual,percentOfBudget,changeAmount,changePercent,budgets'
  );
  t.ok(
    lines.some((l: string) =>
      l.endsWith(`,account,${F25},9000.00,8640.00,96.0,1440.00,20.0,`)
    ),
    'the food row for Festival 2025 (no budgets cell on an account row)'
  );
  t.ok(
    lines.some(
      (l: string) =>
        l.startsWith(`expense,Total expense,,total,${F25},`) &&
        l.endsWith(',Events 2024 (2024) + Events 2025 revised (2025)')
    ),
    'v2 (lead, S4): the total row is named and names the budgets summed for the project, with their year'
  );
  t.ok(
    lines.some(
      (l: string) =>
        l.startsWith(`net,Net,,net,${F25},`) &&
        l.endsWith(',Events 2024 (2024) + Events 2025 revised (2025)')
    ),
    'the net row, too'
  );
  t.ok(
    lines.some(
      (l: string) =>
        l.startsWith(`net,Net,,net,${F24},`) &&
        l.endsWith(',Events 2024 (2024)')
    ),
    "Festival 2024's own budgets"
  );
  t.deepEqual(
    c.budgetsByProject,
    [
      {
        project: F24,
        budgets: [
          { name: 'Events 2024', fromDate: '2024-01-01', toDate: '2024-12-31' },
        ],
      },
      {
        project: F25,
        budgets: [
          { name: 'Events 2024', fromDate: '2024-01-01', toDate: '2024-12-31' },
          {
            name: 'Events 2025 revised',
            fromDate: '2025-01-01',
            toDate: '2025-12-31',
          },
        ],
      },
    ],
    'v2 (lead): the JSON names, per project, the budgets summed'
  );
  const v = await view('project-comparison', {
    projects: JSON.stringify([F24, F25]),
    budgets: 'Events 2025 revised',
  });
  t.equal(v.status, 200, 'the view takes a JSON array too');
  t.deepEqual(v.payload.net, c.net, 'and gives the same figures');
  t.deepEqual(
    v.payload.budgetsByProject,
    c.budgetsByProject,
    'and the same budgets'
  );
});

test('v2 (R2): set_budget finds a project and a cost centre whatever the letter case, and stores their names', async (t) => {
  const out = await write('set_budget', {
    name: 'Case 2026',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    lines: [
      {
        account: a.food,
        period: '2026-02',
        amount: '10',
        project: '  festival 2025 ',
        costCenter: 'MAIN STAGE',
      },
    ],
  });
  t.deepEqual(
    [out.budget.lines[0].project, out.budget.lines[0].costCenter],
    [F25, 'Main stage'],
    'stored as the project and centre are named'
  );
  const c = await read('get_project_comparison', {
    projects: [F25],
    budgets: ['Events 2025'],
  });
  t.equal(
    c.expense.accounts.find((r: Any) => r.account === a.food).projects[0]
      .budget,
    '8510.00',
    'and the comparison counts the line (2,000 + 6,500 + 10: Events 2024 and Case 2026 overlap nothing, so they count)'
  );
});

test("v4 (verifier R1): the overlap choice is per project; another project's lines in the unchosen budget still count", async (t) => {
  const FAIR = 'Fair 2027';
  const GALA = 'Gala 2027';
  for (const p of [FAIR, GALA]) await write('create_project', { name: p });
  const plan = (name: string, year: string, lines: Any[]) =>
    write('set_budget', {
      name,
      fromDate: `${year}-01-01`,
      toDate: `${year}-12-31`,
      lines,
    });
  // The verifier's case: Plan 2027 holds the fair's food and the gala's
  // venue; its revision holds the fair's food only.
  await plan('Plan 2027', '2027', [
    { account: a.food, period: '2027-05', amount: '8500', project: FAIR },
    { account: a.venue, period: '2027-05', amount: '4000', project: GALA },
  ]);
  await plan('Plan 2027 revised', '2027', [
    { account: a.food, period: '2027-05', amount: '9000', project: FAIR },
  ]);
  const row = (c: Any, account: string, i: number) =>
    c.expense.accounts.find((r: Any) => r.account === account)?.projects[i]
      ?.budget ?? null;
  const names = (c: Any) =>
    c.budgetsByProject.map((x: Any) => [
      x.project,
      x.budgets.map((b: Any) => b.name),
    ]);
  const alone = await read('get_project_comparison', { projects: [GALA] });
  const pair = await read('get_project_comparison', {
    projects: [FAIR, GALA],
    budgets: ['Plan 2027 revised'],
  });
  t.deepEqual(
    [
      row(alone, a.venue, 0),
      names(alone),
      row(pair, a.venue, 1),
      row(pair, a.food, 0),
      names(pair),
      pair.overlaps.map((o: Any) => [o.projects, o.counted]),
    ],
    [
      '4000.00',
      [[GALA, ['Plan 2027']]],
      '4000.00',
      '9000.00',
      [
        [FAIR, ['Plan 2027 revised']],
        [GALA, ['Plan 2027']],
      ],
      [[[FAIR], 'Plan 2027 revised']],
    ],
    "the gala keeps its 4,000 in Plan 2027 whether or not the fair is listed; the fair counts its revision only; the overlap is the fair's alone"
  );
  const none = await refused(() =>
    read('get_project_comparison', { projects: [FAIR, GALA] })
  );
  t.deepEqual(
    [
      none.code,
      none.details?.project,
      (none.details as Any)?.overlaps?.map((o: Any) => o.projects),
    ],
    ['CONFLICT', FAIR, [[FAIR]]],
    'without a choice: refused for the fair only'
  );

  // The chain, all 2028: A names the fair, B the fair and the gala, C the
  // gala. The fair's overlap is A/B, the gala's B/C.
  await plan('A 2028', '2028', [
    { account: a.food, period: '2028-05', amount: '100', project: FAIR },
  ]);
  await plan('B 2028', '2028', [
    { account: a.food, period: '2028-05', amount: '200', project: FAIR },
    { account: a.venue, period: '2028-05', amount: '300', project: GALA },
  ]);
  await plan('C 2028', '2028', [
    { account: a.venue, period: '2028-05', amount: '400', project: GALA },
  ]);
  const b = await read('get_project_comparison', {
    projects: [FAIR, GALA],
    budgets: ['Plan 2027 revised', 'B 2028'],
  });
  t.deepEqual(
    [
      row(b, a.food, 0),
      row(b, a.venue, 1),
      names(b),
      b.overlaps.map((o: Any) => [
        o.projects,
        o.budgets.map((x: Any) => x.name),
        o.counted,
      ]),
    ],
    [
      '9200.00',
      '4300.00',
      [
        [FAIR, ['B 2028', 'Plan 2027 revised']],
        [GALA, ['B 2028', 'Plan 2027']],
      ],
      [
        [[FAIR], ['A 2028', 'B 2028'], 'B 2028'],
        [[FAIR], ['Plan 2027', 'Plan 2027 revised'], 'Plan 2027 revised'],
        [[GALA], ['B 2028', 'C 2028'], 'B 2028'],
      ],
    ],
    'the chain: choosing B alone settles both overlaps (fair 9,000 + 200; gala 4,000 + 300)'
  );
  const onlyA = await refused(() =>
    read('get_project_comparison', {
      projects: [FAIR, GALA],
      budgets: ['Plan 2027 revised', 'A 2028'],
    })
  );
  t.deepEqual(
    [onlyA.code, onlyA.details?.project, onlyA.details?.budgets],
    ['CONFLICT', GALA, ['B 2028', 'C 2028']],
    'the chain: choosing A alone is refused for the gala (B and C)'
  );
  t.ok(
    /project "Gala 2027" has lines in B 2028 and C 2028, both for 2028/.test(
      onlyA.message
    ),
    `in words: ${onlyA.message}`
  );
  const ac = await read('get_project_comparison', {
    projects: [FAIR, GALA],
    budgets: ['Plan 2027 revised', 'A 2028', 'C 2028'],
  });
  t.deepEqual(
    [row(ac, a.food, 0), row(ac, a.venue, 1)],
    ['9100.00', '4400.00'],
    'A for the fair and C for the gala: B counts for neither'
  );
});

test('percentOf: one decimal, half away from zero; null at 0', async (t) => {
  const { percentOf } = await import('../budgets/projects');
  const u = (x: string) => BigInt(x) * 10n ** 12n;
  t.equal(percentOf(u('7200'), u('8000')), '90.0');
  t.equal(percentOf(u('8640'), u('8500')), '101.6', '101.647…');
  t.equal(percentOf(u('1'), u('8')), '12.5', '12.5 exactly');
  t.equal(percentOf(u('1'), u('16')), '6.3', '6.25 → 6.3');
  t.equal(percentOf(-u('1'), u('16')), '-6.3', '−6.25 → −6.3');
  t.equal(percentOf(u('0'), u('5')), '0.0');
  t.equal(percentOf(u('5'), u('0')), null);
});

test('a project named by a budget line is in use: deleting it is refused in words', async (t) => {
  await write('create_project', { name: 'Festival 2022' });
  await write('set_budget', {
    name: 'Planning 2024',
    fromDate: '2024-01-01',
    toDate: '2024-12-31',
    lines: [
      {
        account: a.food,
        period: '2024-03',
        amount: '100',
        project: 'Festival 2022',
      },
    ],
  });
  const doc = await fyo.doc.getDoc('Project', 'Festival 2022');
  let message = '';
  try {
    await doc.delete();
  } catch (err) {
    message = (err as Error).message;
  }
  t.ok(/in use: Budget Planning 2024/.test(message), `refused: ${message}`);
  t.ok(await fyo.db.exists('Project', 'Festival 2022'), 'still there');
});

closeTestFyo(fyo, __filename);
