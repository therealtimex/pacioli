/**
 * The statutory form engine (#32) on synthetic forms that use every source
 * kind, on a synthetic US company:
 *
 * - accounts: a closing balance net; debit and credit balances by party (a
 *   customer who owes, one who paid in advance); a period movement with a
 *   sign; gross debit and credit movements; an opening balance;
 * - formulas over other lines; a statement figure (the P&L, the cash flow,
 *   the balance sheet); a line left empty with its reason;
 * - columns: current, opening and comparative (a position form), current
 *   and comparative (a period form); a period with no data;
 * - coverage: an account no line takes is flagged, and left out with its
 *   balance;
 * - validation of broken definitions.
 *
 * All names and figures are made up (shared rule 9).
 */
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import type { FormDefinition } from 'regional/forms/types';
import { evaluateForm } from '../forms/engine';
import {
  accountLineages,
  parseFormula,
  termTakes,
  validateDefinition,
} from '../forms/validate';
import { invokeAgentTool } from '../invoke';
import { AgentCallStore } from '../store';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
const ctx = () => ({ fyo, store: new AgentCallStore(fyo) });
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;

const L = (en: string) => ({ local: en, en });

const POSITION: FormDefinition = {
  id: 'SYN-POS',
  country: 'United States',
  name: L('Synthetic position form'),
  basis: 'test',
  status: 'preview',
  kind: 'position',
  columns: ['current', 'opening', 'comparative'],
  columnLabels: {
    current: L('Now'),
    opening: L('Year start'),
    comparative: L('A year ago'),
  },
  csvHeaders: { label: 'Line', code: 'Code', note: 'Note' },
  coverage: { rootTypes: ['Asset'] },
  appliesTo: {},
  lines: [
    {
      code: 'C1',
      label: L('Cash'),
      source: {
        kind: 'accounts',
        terms: [{ accounts: ['Cash'], measure: 'balance', side: 'net' }],
      },
    },
    {
      code: 'R1',
      label: L('Customers who owe'),
      source: {
        kind: 'accounts',
        terms: [
          {
            accounts: ['Debtors'],
            measure: 'balance',
            side: 'debit',
            byParty: true,
          },
        ],
      },
    },
    {
      code: 'TA',
      label: L('Mapped assets'),
      top: true,
      source: { kind: 'formula', expression: 'C1 + R1' },
    },
    {
      code: 'P1',
      label: L('Customer advances'),
      source: {
        kind: 'accounts',
        terms: [
          {
            accounts: ['Debtors'],
            measure: 'balance',
            side: 'credit',
            byParty: true,
          },
        ],
      },
    },
    {
      code: 'E1',
      label: L('Capital'),
      source: {
        kind: 'accounts',
        terms: [
          {
            accounts: ['Capital Stock'],
            measure: 'balance',
            side: 'net',
            sign: -1,
          },
        ],
      },
    },
    {
      code: 'E2',
      label: L('Profit this year'),
      source: {
        kind: 'statement',
        statement: 'balanceSheet',
        path: 'equity.profitForPeriod',
      },
    },
    {
      code: 'E3',
      label: L('Profit brought forward'),
      source: {
        kind: 'statement',
        statement: 'balanceSheet',
        path: 'equity.profitBroughtForward',
      },
    },
    {
      code: 'TL',
      label: L('Sources'),
      top: true,
      source: { kind: 'formula', expression: 'P1 + E1 + E2 + E3' },
    },
  ],
};

const PERIOD: FormDefinition = {
  id: 'SYN-PER',
  country: 'United States',
  name: L('Synthetic period form'),
  basis: 'test',
  status: 'reviewed',
  kind: 'period',
  columns: ['current', 'comparative'],
  columnLabels: { current: L('This year'), comparative: L('Last year') },
  excludeClosingEntries: true,
  csvHeaders: { label: 'Line', code: 'Code', note: 'Note' },
  coverage: { rootTypes: ['Income', 'Expense'] },
  appliesTo: {},
  lines: [
    {
      code: 'S1',
      label: L('Gross sales'),
      source: {
        kind: 'accounts',
        terms: [
          { accounts: ['Sales'], measure: 'creditMovement', side: 'net' },
        ],
      },
    },
    {
      code: 'S2',
      label: L('Allowances'),
      source: {
        kind: 'accounts',
        terms: [{ accounts: ['Sales'], measure: 'debitMovement', side: 'net' }],
      },
    },
    {
      code: 'S3',
      label: L('Net sales'),
      source: { kind: 'formula', expression: 'S1 - S2' },
    },
    {
      code: 'K1',
      label: L('Cost of sales'),
      source: {
        kind: 'accounts',
        terms: [
          {
            accounts: ['Cost of Goods Sold'],
            measure: 'movement',
            side: 'net',
          },
        ],
      },
    },
    {
      code: 'G',
      label: L('Gross profit'),
      top: true,
      source: { kind: 'formula', expression: 'S3 - K1' },
    },
    {
      code: 'NS',
      label: L('Net sales, by sign'),
      memo: true,
      source: {
        kind: 'accounts',
        terms: [
          { accounts: ['Sales'], measure: 'movement', side: 'net', sign: -1 },
        ],
      },
    },
    {
      code: 'OC',
      label: L('Cash at the start'),
      memo: true,
      source: {
        kind: 'accounts',
        terms: [{ accounts: ['Cash'], measure: 'openingBalance', side: 'net' }],
      },
    },
    {
      code: 'NP',
      label: L('Net profit (P&L)'),
      memo: true,
      source: {
        kind: 'statement',
        statement: 'profitAndLoss',
        path: 'netProfit.total',
      },
    },
    {
      code: 'CF',
      label: L('Net profit (cash flow)'),
      memo: true,
      source: {
        kind: 'statement',
        statement: 'cashFlow',
        path: 'operating.netProfit.total',
      },
    },
    {
      code: 'EQ',
      label: L('Profit (changes in equity)'),
      memo: true,
      source: {
        kind: 'statement',
        statement: 'changesInEquity',
        path: 'rows[row=profit].total',
      },
    },
    {
      code: 'X',
      label: L('Not available'),
      memo: true,
      source: { kind: 'none', reason: 'the chart has no account for it' },
    },
  ],
};

async function post(doc: Any) {
  await doc.sync();
  await doc.submit();
  return doc.name as string;
}
const je = (date: string, lines: [string, number, number, string?][]) =>
  post(
    fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType: 'Journal Entry',
      date,
      accounts: lines.map(([account, debit, credit, party]) => ({
        account,
        debit: fyo.pesa(debit),
        credit: fyo.pesa(credit),
        ...(party ? { party } : {}),
      })),
    })
  );

test('setup: a US company with two years of activity', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Form Engine Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const name of ['Alpha Customer', 'Beta Customer']) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, { name, role: 'Customer' })
      .sync();
  }
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Suspense Clearing',
      parentAccount: 'Current Assets',
      rootType: 'Asset',
      isGroup: false,
    })
    .sync();
  await je('2025-06-10', [
    ['Cash', 500, 0],
    ['Sales', 0, 500],
  ]);
  await je('2026-01-05', [
    ['Cash', 10000, 0],
    ['Capital Stock', 0, 10000],
  ]);
  await je('2026-03-10', [
    ['Debtors', 1000, 0, 'Alpha Customer'],
    ['Sales', 0, 1000],
  ]);
  await je('2026-04-01', [
    ['Cash', 300, 0],
    ['Debtors', 0, 300, 'Beta Customer'],
  ]);
  await je('2026-05-15', [
    ['Sales', 100, 0],
    ['Debtors', 0, 100, 'Alpha Customer'],
  ]);
  await je('2026-06-20', [
    ['Cost of Goods Sold', 400, 0],
    ['Cash', 0, 400],
  ]);
  await je('2026-07-01', [
    ['Suspense Clearing', 50, 0],
    ['Cash', 0, 50],
  ]);
  t.pass('posted');
});

test('terms by group: an account under a group, at any depth; excludeAccounts', (t) => {
  const lineages = accountLineages([
    { name: 'Root', parentAccount: null },
    { name: 'Bank Accounts', parentAccount: 'Root' },
    { name: 'My Bank', parentAccount: 'Bank Accounts' },
    { name: 'My Bank Sub', parentAccount: 'My Bank' },
    { name: 'Other', parentAccount: 'Root' },
  ]);
  const acct = (name: string) => ({
    name,
    accountNumber: null,
    rootType: 'Asset',
    isGroup: false,
    lineage: lineages.get(name),
  });
  const term = {
    groups: ['Bank Accounts'],
    measure: 'balance' as const,
    side: 'net' as const,
  };
  t.deepEqual(
    ['Bank Accounts', 'My Bank', 'My Bank Sub', 'Other'].map((n) =>
      termTakes(term, acct(n))
    ),
    [true, true, true, false],
    'the group itself and everything under it, nothing else'
  );
  t.deepEqual(
    ['My Bank', 'My Bank Sub', 'Other'].map((n) =>
      termTakes(
        { ...term, groups: ['Root'], excludeAccounts: ['My Bank'] },
        acct(n)
      )
    ),
    [false, false, true],
    'excludeAccounts leaves out an account and what is under it'
  );
  t.deepEqual(
    lineages.get('My Bank Sub'),
    ['My Bank Sub', 'My Bank', 'Bank Accounts', 'Root'],
    'the lineage'
  );
  t.end();
});

test('formulas parse; broken definitions are refused with the reason', (t) => {
  t.deepEqual(parseFormula('110 + 120 - 124'), [
    { code: '110', sign: 1 },
    { code: '120', sign: 1 },
    { code: '124', sign: -1 },
  ]);
  t.throws(() => parseFormula('110 +'), /ends without a line code/);
  t.throws(() => parseFormula('110 * 2'), /expected \+ or -/);
  t.deepEqual(validateDefinition(POSITION), [], 'the position form is valid');
  t.deepEqual(validateDefinition(PERIOD), [], 'the period form is valid');

  const broken: FormDefinition = {
    ...PERIOD,
    lines: [
      {
        code: 'A',
        label: L('a'),
        top: true,
        source: { kind: 'formula', expression: 'B + Z' },
      },
      {
        code: 'B',
        label: L('b'),
        source: { kind: 'formula', expression: 'A' },
      },
      {
        code: 'B',
        label: L('b again'),
        memo: true,
        source: { kind: 'none', reason: 'x' },
      },
      {
        code: 'C',
        label: L('c'),
        source: {
          kind: 'accounts',
          terms: [
            { accounts: ['Sales'], measure: 'debitMovement', side: 'debit' },
          ],
        },
      },
      {
        code: 'D',
        label: L('d'),
        memo: true,
        source: {
          kind: 'accounts',
          terms: [{ measure: 'movement', side: 'net' }],
        },
      },
    ],
  };
  broken.checks = [
    { id: 'k1', label: L('k1'), lines: ['A', 'Z'] },
    { id: 'k1', label: L('k1 again'), lines: ['A', 'A'] },
  ];
  const problems = validateDefinition(broken).map(
    (p) => `${p.code ?? ''}: ${p.problem}`
  );
  for (const expected of [
    'B: the code is used twice',
    'A: the formula refers to line Z, which the form does not have',
    'C: debitMovement is gross: its side is net',
    'D: a term chooses no account (prefixes, accounts, groups or rootTypes)',
    'C: no formula refers to it, and it is not a top total or a memo line',
    ': check "k1" refers to line Z, which the form does not have',
    ': check "k1" is declared twice',
    ': check "k1" must name two different lines',
  ]) {
    t.ok(problems.includes(expected), expected);
  }
  t.ok(
    problems.some((p) => p.includes('the formulas go round: A → B → A')),
    'a cycle: A → B → A'
  );
  const wrongKind = validateDefinition({
    ...POSITION,
    lines: [
      {
        code: 'M',
        label: L('m'),
        top: true,
        source: {
          kind: 'accounts',
          terms: [{ accounts: ['Cash'], measure: 'movement', side: 'net' }],
        },
      },
    ],
  });
  t.ok(
    wrongKind.some((p) => p.problem.includes('a position form takes balances')),
    'a position form takes balances only'
  );
  // #108 (r121, verifier-2 r120 S3): a cash flow term with both lists.
  const bothLists = validateDefinition({
    ...PERIOD,
    lines: [
      {
        code: 'CF',
        label: L('cf'),
        top: true,
        source: {
          kind: 'cashFlow',
          terms: [{ from: 'investing', lines: ['a'], excludeLines: ['b'] }],
        },
      },
    ],
  }).map((p) => `${p.code ?? ''}: ${p.problem}`);
  t.ok(
    bothLists.includes(
      'CF: a cash flow term takes lines or excludeLines, not both'
    ),
    'a cash flow term takes lines or excludeLines, not both'
  );
  // #108 (r121): a movement table's columns and terms.
  const movementTerm = (extra = {}) => ({
    kind: 'accounts' as const,
    terms: [
      {
        prefixes: ['211'],
        measure: 'byColumn' as const,
        side: 'net' as const,
        ...extra,
      },
    ],
  });
  const MOVE: FormDefinition = {
    ...PERIOD,
    columns: ['periodOpening', 'increase', 'decrease', 'periodClosing'],
    columnLabels: {
      periodOpening: L('Opening'),
      increase: L('Increases'),
      decrease: L('Decreases'),
      periodClosing: L('Closing'),
    },
    lines: [
      { code: 'M', label: L('m'), top: true, source: movementTerm() },
      {
        code: 'N',
        label: L('n'),
        top: true,
        onlyColumns: ['periodOpening', 'periodClosing'],
        source: { kind: 'formula', expression: 'M' },
      },
    ],
    checks: [],
  };
  t.deepEqual(validateDefinition(MOVE), [], 'a movement table is valid');
  const moveProblems = validateDefinition({
    ...MOVE,
    columns: ['periodOpening', 'increase', 'current'],
    lines: [
      {
        code: 'M',
        label: L('m'),
        top: true,
        onlyColumns: ['comparative'],
        source: {
          kind: 'accounts',
          terms: [
            { prefixes: ['211'], measure: 'movement', side: 'net' },
            {
              prefixes: ['211'],
              measure: 'byColumn',
              side: 'debit',
              nature: 'credit',
            },
          ],
        },
      },
    ],
  }).map((p) => `${p.code ?? ''}: ${p.problem}`);
  for (const expected of [
    ': column "current" does not fit a period form',
    ': the movement table has no periodClosing column',
    'M: onlyColumns names "comparative", which the form does not have',
    "M: a movement table's terms are byColumn; movement would read the same figure in every column",
    'M: byColumn is for a movement table (periodOpening, increase, decrease, periodClosing), with side net',
  ]) {
    t.ok(moveProblems.includes(expected), expected);
  }
  t.ok(
    validateDefinition({
      ...PERIOD,
      lines: [
        {
          code: 'P',
          label: L('p'),
          top: true,
          source: {
            kind: 'accounts',
            terms: [
              {
                prefixes: ['4'],
                measure: 'movement',
                side: 'net',
                nature: 'credit',
              },
            ],
          },
        },
      ],
    }).some(
      (p) => p.problem === 'nature and groupNet go with measure byColumn'
    ),
    'nature and groupNet go with measure byColumn only'
  );
  t.ok(
    validateDefinition({
      ...PERIOD,
      lines: [{ code: 'Q', label: L('q'), top: true, source: movementTerm() }],
    }).some((p) => p.problem.startsWith('byColumn is for a movement table')),
    'byColumn outside a movement table: refused'
  );
  t.end();
});

test('checks: a declared tie is reported per column, with its difference', async (t) => {
  const def: FormDefinition = {
    ...POSITION,
    checks: [{ id: 'ta-tl', label: L('TA = TL'), lines: ['TA', 'TL'] }],
  };
  const out = await evaluateForm(ctx(), def, { asOf: '2026-12-31' });
  const amount = (code: string, col: string) =>
    Number(out.lines.find((l: Any) => l.code === code)!.amounts[col]);
  t.equal(out.checks.length, 1, 'one check');
  const check = out.checks[0];
  t.deepEqual(check.lines, ['TA', 'TL'], 'its lines');
  t.deepEqual(
    check.byColumn.map((c: Any) => c.column),
    out.columns.map((c: Any) => c.key),
    'one result per column'
  );
  for (const c of check.byColumn) {
    const diff = amount('TA', c.column) - amount('TL', c.column);
    t.equal(Number(c.difference), diff, `${c.column}: difference TA − TL`);
    t.equal(c.ties, diff === 0, `${c.column}: ties when it is 0`);
  }
  t.equal(
    check.ties,
    check.byColumn.every((c: Any) => c.ties),
    'ties: every column'
  );
  t.equal(
    check.difference,
    check.byColumn.find((c: Any) => c.column === 'current')?.difference,
    'difference: the current column'
  );
  const none = await evaluateForm(ctx(), POSITION, { asOf: '2026-12-31' });
  t.deepEqual(none.checks, [], 'a form without checks reports none');
});

test('a position form: signs, sides by party, statement figures, three columns', async (t) => {
  const out = await evaluateForm(ctx(), POSITION, { asOf: '2026-12-31' });
  t.deepEqual(
    out.columns.map((c: Any) => [c.key, c.date]),
    [
      ['current', '2026-12-31'],
      ['opening', '2025-12-31'],
      ['comparative', '2025-12-31'],
    ],
    'now, the year start (the previous year end), a year ago'
  );
  const line = (code: string) =>
    out.lines.find((l) => l.code === code)!.amounts;
  t.deepEqual(
    line('C1'),
    { current: '10350.00', opening: '500.00', comparative: '500.00' },
    'cash: net balance'
  );
  t.deepEqual(
    line('R1'),
    { current: '900.00', opening: '0.00', comparative: '0.00' },
    'Alpha owes 900 (debit by party)'
  );
  t.deepEqual(
    line('P1'),
    { current: '300.00', opening: '0.00', comparative: '0.00' },
    'Beta paid 300 in advance (credit by party), not netted'
  );
  t.deepEqual(
    line('E1'),
    { current: '10000.00', opening: '0.00', comparative: '0.00' },
    'capital: credit, sign −1'
  );
  t.deepEqual(
    line('E2'),
    { current: '500.00', opening: '500.00', comparative: '500.00' },
    'profit this year (the balance sheet)'
  );
  t.deepEqual(
    line('E3'),
    { current: '500.00', opening: '0.00', comparative: '0.00' },
    'profit brought forward (the balance sheet)'
  );
  t.deepEqual(
    [line('TA').current, line('TL').current],
    ['11250.00', '11300.00'],
    'mapped assets 11,250 vs sources 11,300: the 50 on Suspense Clearing is left out'
  );
  const r1 = out.lines.find((l) => l.code === 'R1')!.trace[0];
  t.deepEqual(
    r1.terms[0].accounts.map((a: Any) => [a.account, a.party, a.amount]),
    [['Debtors', 'Alpha Customer', '900.00']],
    'the trace names the account and the party'
  );
  t.ok(
    out.coverage.unmapped.some((u: Any) => u.account === 'Suspense Clearing'),
    'coverage: Suspense Clearing maps to no line'
  );
  t.deepEqual(
    out.leftOut,
    [
      {
        account: 'Suspense Clearing',
        // #48: its label, else its name.
        label: 'Suspense Clearing',
        column: 'current',
        balance: '50.00',
      },
    ],
    'and it is left out with its balance'
  );
  t.ok(
    !out.coverage.oneSided.some((o: Any) => o.account === 'Debtors'),
    'Debtors is taken on both sides (R1 debit, P1 credit)'
  );
});

test('a period form: gross movements, signs, formulas, statements, comparatives', async (t) => {
  const out = await evaluateForm(ctx(), PERIOD, {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    out.columns.map((c: Any) => [c.key, c.fromDate, c.toDate]),
    [
      ['current', '2026-01-01', '2026-12-31'],
      ['comparative', '2025-01-01', '2025-12-31'],
    ],
    'this year and the same dates a year earlier'
  );
  const line = (code: string) =>
    out.lines.find((l) => l.code === code)!.amounts;
  t.deepEqual(
    line('S1'),
    { current: '1000.00', comparative: '500.00' },
    'gross credits on Sales'
  );
  t.deepEqual(
    line('S2'),
    { current: '100.00', comparative: '0.00' },
    'gross debits on Sales'
  );
  t.deepEqual(
    line('S3'),
    { current: '900.00', comparative: '500.00' },
    'S1 − S2'
  );
  t.deepEqual(
    line('NS'),
    line('S3'),
    'the net movement with sign −1 is the same'
  );
  t.deepEqual(
    line('G'),
    { current: '500.00', comparative: '500.00' },
    'S3 − K1'
  );
  t.deepEqual(
    line('NP'),
    line('G'),
    'the P&L net profit (statement) = the form'
  );
  t.deepEqual(
    line('CF'),
    line('G'),
    "the cash flow's net profit (statement) = the form"
  );
  t.deepEqual(
    line('EQ'),
    line('G'),
    "the changes in equity's profit row (statement, [row=profit]) = the form"
  );
  t.deepEqual(
    line('OC'),
    { current: '500.00', comparative: '0.00' },
    'cash at the start of each period'
  );
  t.deepEqual(
    line('X'),
    { current: '0.00', comparative: '0.00' },
    'a line left empty'
  );
  t.equal(
    out.lines.find((l) => l.code === 'X')!.trace[0].none,
    'the chart has no account for it',
    'with its reason'
  );
});

test('task vn10: onlyWithBalance leaves a line out when it is zero in every column, unrounded', async (t) => {
  const cash = POSITION.lines.find((l) => l.code === 'C1')!;
  const ZERO = {
    kind: 'accounts' as const,
    terms: [
      { accounts: ['Land'], measure: 'balance' as const, side: 'net' as const },
    ],
  };
  const withLine = (account: string): FormDefinition => ({
    ...POSITION,
    lines: [
      cash,
      {
        code: 'W',
        label: L('Shown with a balance'),
        onlyWithBalance: true,
        source: {
          kind: 'accounts',
          terms: [{ accounts: [account], measure: 'balance', side: 'net' }],
        },
      },
      {
        code: 'T',
        label: L('Total'),
        top: true,
        source: { kind: 'formula', expression: 'C1 + W' },
      },
      { ...cash, code: 'K', checkOnly: true },
      { ...cash, code: 'Z', checkOnly: true, source: ZERO },
    ],
    checks: [
      { id: 'line', label: L('W = 0'), lines: ['W', 'Z'] },
      { id: 'total', label: L('T = C1'), lines: ['T', 'K'] },
    ],
  });
  t.deepEqual(validateDefinition(withLine('Stock In Hand')), [], 'valid');
  const codes = (out: Any) => out.lines.map((l: Any) => l.code);
  const read = (account: string, asOf: string) =>
    evaluateForm(ctx(), withLine(account), { asOf });

  const none = await read('Stock In Hand', '2026-12-31');
  t.deepEqual(
    codes(none),
    ['C1', 'T', 'K', 'Z'],
    'zero in all three: left out'
  );
  t.deepEqual(
    none.checks.map((c) => c.ties),
    [true, true],
    'a total and a check still read it'
  );

  const sus = await read('Suspense Clearing', '2026-12-31');
  t.deepEqual(codes(sus), ['C1', 'W', 'T', 'K', 'Z'], '50 now: shown');
  t.deepEqual(
    sus.checks.map((c) => [c.ties, c.difference]),
    [
      [false, '50.00'],
      [false, '50.00'],
    ],
    'and in its own check, the total and its check'
  );

  // Zero now, with a balance in an earlier column only.
  await je('2027-02-01', [
    ['Cash', 50, 0],
    ['Suspense Clearing', 0, 50],
  ]);
  const later = await read('Suspense Clearing', '2027-12-31');
  t.deepEqual(
    later.lines.find((l) => l.code === 'W')?.amounts,
    { current: '0.00', opening: '50.00', comparative: '50.00' },
    'zero now, 50 before: shown'
  );

  // Less than a cent isn't zero.
  await je('2027-03-01', [
    ['Stock In Hand', 0.004, 0],
    ['Cash', 0, 0.004],
  ]);
  const tiny = await read('Stock In Hand', '2027-12-31');
  t.equal(
    tiny.lines.find((l) => l.code === 'W')?.amounts.current,
    '0.004',
    'a fraction of a cent: shown'
  );
  t.end();
});

test('a period with no data: every figure is zero', async (t) => {
  const out = await evaluateForm(ctx(), PERIOD, {
    fromDate: '2024-01-01',
    toDate: '2024-12-31',
  });
  t.ok(
    out.lines.every((l) => Object.values(l.amounts).every((v) => v === '0.00')),
    '2024 and 2023: all 0.00'
  );
});

test('the tools: listed, evaluated, refused', async (t) => {
  const list = await read('list_statutory_forms', {});
  t.deepEqual(
    list.forms.map((f: Any) => [f.id, f.applies, f.status]),
    [
      ['VN-B01a-DNN', false, 'preview'],
      // #108 (r121): B01b-DNN.
      ['VN-B01b-DNN', false, 'preview'],
      ['VN-B02-DNN', false, 'preview'],
      // #108: B03-DNN and F01-DNN; (r121) B09-DNN's outline and tables.
      ['VN-B03-DNN', false, 'preview'],
      ['VN-B09-DNN', false, 'preview'],
      ['VN-B09-DNN-V01', false, 'preview'],
      ['VN-B09-DNN-V02', false, 'preview'],
      ['VN-B09-DNN-V03', false, 'preview'],
      ['VN-B09-DNN-V04', false, 'preview'],
      ['VN-B09-DNN-V05', false, 'preview'],
      ['VN-B09-DNN-V06', false, 'preview'],
      ['VN-B09-DNN-V07', false, 'preview'],
      ['VN-B09-DNN-V08', false, 'preview'],
      ['VN-B09-DNN-V09', false, 'preview'],
      ['VN-B09-DNN-V10', false, 'preview'],
      ['VN-B09-DNN-V11', false, 'preview'],
      ['VN-B09-DNN-V12', false, 'preview'],
      ['VN-B09-DNN-V13', false, 'preview'],
      ['VN-B09-DNN-VI', false, 'preview'],
      // #110 part 2 (core2 r123): Circular 99's statements.
      ['VN-B01-DN', false, 'preview'],
      ['VN-B02-DN', false, 'preview'],
      ['VN-B03-DN', false, 'preview'],
      ['VN-B09-DN', false, 'preview'],
      ['VN-B09-DN-V01', false, 'preview'],
      ['VN-B09-DN-V02', false, 'preview'],
      ['VN-B09-DN-V03', false, 'preview'],
      ['VN-B09-DN-V04', false, 'preview'],
      ['VN-B09-DN-V07', false, 'preview'],
      ['VN-B09-DN-V09', false, 'preview'],
      ['VN-B09-DN-V12', false, 'preview'],
      ['VN-B09-DN-V12B', false, 'preview'],
      ['VN-B09-DN-V14', false, 'preview'],
      ['VN-B09-DN-V16', false, 'preview'],
      ['VN-B09-DN-V17', false, 'preview'],
      ['VN-B09-DN-V18', false, 'preview'],
      ['VN-B09-DN-V19', false, 'preview'],
      ['VN-B09-DN-V23', false, 'preview'],
      ['VN-B09-DN-V25', false, 'preview'],
      ['VN-B09-DN-V27', false, 'preview'],
      ['VN-B09-DN-V29', false, 'preview'],
      ['VN-B09-DN-VII', false, 'preview'],
      // core2 r135 (#110): Circular 99's interim statements.
      ['VN-B01a-DN', false, 'preview'],
      ['VN-B02a-DN', false, 'preview'],
      ['VN-B03a-DN', false, 'preview'],
      ['VN-B01b-DN', false, 'preview'],
      ['VN-B02b-DN', false, 'preview'],
      ['VN-B03b-DN', false, 'preview'],
      ['VN-B09a-DN', false, 'preview'],
      // #116 (116-4): TT58's statements, for a micro company only.
      ['VN-B01-DNSN', false, 'preview'],
      ['VN-B02-DNSN', false, 'preview'],
      ['VN-F01-DNN', false, 'preview'],
      ['IN-SCH3-BS', false, 'preview'],
      ['IN-SCH3-PL', false, 'preview'],
      ['IN-GSTR-3B', false, 'preview'],
      // #94: the US nonprofit chart's Part VIII, not the Standard chart's.
      ['US-990-PVIII', false, 'preview'],
    ],
    "Vietnam's, India's and the US nonprofit forms are listed, and do not apply to a US company on the Standard chart"
  );
  const refused = async (input: Record<string, unknown>) => {
    try {
      await read('get_statutory_form', input);
      return 'accepted';
    } catch (e) {
      return `${(e as Any).code} ${(e as Any).details?.field}`;
    }
  };
  t.equal(
    await refused({ form: 'XX-1', asOf: '2026-12-31' }),
    'NOT_FOUND form'
  );
  t.equal(await refused({ form: 'VN-B01a-DNN' }), 'VALIDATION_ERROR asOf');
  t.equal(
    await refused({
      form: 'VN-B01a-DNN',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    }),
    'VALIDATION_ERROR fromDate'
  );
  t.equal(
    await refused({ form: 'VN-B02-DNN', asOf: '2026-12-31' }),
    'VALIDATION_ERROR asOf'
  );
  t.equal(
    await refused({
      form: 'VN-B02-DNN',
      fromDate: '2025-01-01',
      toDate: '2026-12-31',
    }),
    'VALIDATION_ERROR toDate'
  );
});

closeTestFyo(fyo, __filename);
