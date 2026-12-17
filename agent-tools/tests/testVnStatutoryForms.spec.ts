/**
 * Vietnam's B01a-DNN and B02-DNN (#27) on the form engine (#32), on a
 * synthetic TT133 company: a prior-year sale and capital, then a year with
 * sales (and a return), a customer who paid in advance, purchases and a
 * supplier paid in advance, payroll, a fixed asset and its depreciation,
 * prepaid expenses allocated, a USD bank account, financial income and
 * expense, other income and expense, and income tax.
 *
 * - B01a: 200 = 500 at every tested date (the previous year end, mid-year,
 *   the year end, and after the year is closed);
 * - B02: 60 = get_profit_and_loss's net profit, 50 = profit before tax;
 * - profit after tax flows into 417: its movement over the year = B02's 60,
 *   before and after the closing entries;
 * - each line equals its accounts in get_trial_balance_tt133 (both-sided
 *   accounts split by party add back to the account's balance);
 * - the TT133 accounts no line takes are listed;
 * - the comparison columns are the prior period's figures;
 * - the forms say "preview"; the CSV's layout and line codes are pinned.
 *
 * All names and figures are made up (shared rule 9).
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-vnforms-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `vnforms-${tool}-${++seq}`,
    agentId: 'forms-agent',
    reason: 'statutory forms test',
    ...input,
  });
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

const form = (id: string, args: Record<string, unknown>) =>
  read('get_statutory_form', { form: id, ...args });
const amounts = (out: Any, code: string) =>
  out.lines.find((l: Any) => l.code === code).amounts;
const n = (v: string) => Number(v);

test('setup: a TT133 company, a prior year and a year', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const [name, role] of [
    ['KH Mẫu A', 'Customer'],
    ['KH Mẫu B', 'Customer'],
    ['NCC Mẫu C', 'Supplier'],
    ['NCC Mẫu D', 'Supplier'],
  ]) {
    await write('create_party', { name, role });
  }
  await createSubAccount(fyo, {
    parent: '1122',
    code: '1122-07',
    name: 'Ngân hàng D (USD)',
    currency: 'USD',
  });
  await write('update_accounting_settings', {
    exchangeGainAccount: '515-05',
    exchangeLossAccount: '635-05',
  });

  // 2025: capital and one sale (the prior year's profit, not closed).
  await post([
    await je('2025-12-15', 'VON-2025', [
      { account: '1111', debit: '500000000' },
      { account: '4111', credit: '500000000' },
    ]),
    await je('2025-12-20', 'BH-2025', [
      { account: '1111', debit: '20000000' },
      { account: '5111', credit: '20000000' },
    ]),
    await je('2025-12-22', 'CP-2025', [
      { account: '6421', debit: '3000000' },
      { account: '1111', credit: '3000000' },
    ]),
  ]);

  // 2026.
  const year = [
    [
      '2026-01-10',
      'TSCD',
      [
        { account: '2111', debit: '120000000' },
        { account: '1121-02', credit: '120000000' },
      ],
    ],
    [
      '2026-01-12',
      'CPTT',
      [
        { account: '242-05', debit: '12000000' },
        { account: '1111', credit: '12000000' },
      ],
    ],
    [
      '2026-02-05',
      'BH-A',
      [
        { account: '131', party: 'KH Mẫu A', debit: '110000000' },
        { account: '5111', credit: '100000000' },
        { account: '33311', credit: '10000000' },
      ],
    ],
    [
      '2026-02-20',
      'TRA-LAI',
      [
        { account: '5111', debit: '5000000' },
        { account: '33311', debit: '500000' },
        { account: '131', party: 'KH Mẫu A', credit: '5500000' },
      ],
    ],
    [
      '2026-03-01',
      'KH-B-UNG',
      [
        { account: '1111', debit: '15000000' },
        { account: '131', party: 'KH Mẫu B', credit: '15000000' },
      ],
    ],
    [
      '2026-03-10',
      'MH-C',
      [
        { account: '1561', debit: '60000000' },
        { account: '1331', debit: '6000000' },
        { account: '331', party: 'NCC Mẫu C', credit: '66000000' },
      ],
    ],
    [
      '2026-03-15',
      'NCC-D-UNG',
      [
        { account: '331', party: 'NCC Mẫu D', debit: '8000000' },
        { account: '1111', credit: '8000000' },
      ],
    ],
    [
      '2026-04-30',
      'GV',
      [
        { account: '632', debit: '50000000' },
        { account: '1561', credit: '50000000' },
      ],
    ],
    [
      '2026-05-31',
      'LUONG',
      [
        { account: '6421', debit: '30000000' },
        { account: '3341', credit: '30000000' },
      ],
    ],
    [
      '2026-06-05',
      'TRA-LUONG',
      [
        { account: '3341', debit: '25000000' },
        { account: '1111', credit: '25000000' },
      ],
    ],
    [
      '2026-07-01',
      'USD-VE',
      [
        { account: '1122-07', foreignDebit: '1000', exchangeRate: '25000' },
        { account: '3388-05', credit: '25000000' },
      ],
    ],
    [
      '2026-08-10',
      'LAI-TG',
      [
        { account: '1111', debit: '1000000' },
        { account: '515-05', credit: '1000000' },
      ],
    ],
    [
      '2026-08-20',
      'PHI-TC',
      [
        { account: '635-05', debit: '300000' },
        { account: '1111', credit: '300000' },
      ],
    ],
    [
      '2026-09-10',
      'TN-KHAC',
      [
        { account: '1111', debit: '800000' },
        { account: '711', credit: '800000' },
      ],
    ],
    [
      '2026-09-20',
      'CP-KHAC',
      [
        { account: '811', debit: '200000' },
        { account: '1111', credit: '200000' },
      ],
    ],
    [
      '2026-12-31',
      'KH-TSCD',
      [
        { account: '64224', debit: '10000000' },
        { account: '2141', credit: '10000000' },
      ],
    ],
    [
      '2026-12-31',
      'PB-CPTT',
      [
        { account: '642290', debit: '6000000' },
        { account: '242-05', credit: '6000000' },
      ],
    ],
    [
      '2026-12-31',
      'THUE-TNDN',
      [
        { account: '821', debit: '2000000' },
        { account: '3334', credit: '2000000' },
      ],
    ],
  ] as [string, string, Any[]][];
  const names = [];
  for (const [date, ref, lines] of year) names.push(await je(date, ref, lines));
  await post(names);
  t.pass(`posted ${names.length} entries`);
});

test('the forms are listed for this company, as previews', async (t) => {
  const list = await read('list_statutory_forms', {});
  t.deepEqual(
    list.forms.map((f: Any) => [f.id, f.applies, f.status]),
    [
      ['VN-B01a-DNN', true, 'preview'],
      // #108 (r121)
      ['VN-B01b-DNN', true, 'preview'],
      ['VN-B02-DNN', true, 'preview'],
      // #108
      ['VN-B03-DNN', true, 'preview'],
      ['VN-B09-DNN', true, 'preview'],
      ['VN-B09-DNN-V01', true, 'preview'],
      ['VN-B09-DNN-V02', true, 'preview'],
      ['VN-B09-DNN-V03', true, 'preview'],
      ['VN-B09-DNN-V04', true, 'preview'],
      ['VN-B09-DNN-V05', true, 'preview'],
      ['VN-B09-DNN-V06', true, 'preview'],
      ['VN-B09-DNN-V07', true, 'preview'],
      ['VN-B09-DNN-V08', true, 'preview'],
      ['VN-B09-DNN-V09', true, 'preview'],
      ['VN-B09-DNN-V10', true, 'preview'],
      ['VN-B09-DNN-V11', true, 'preview'],
      ['VN-B09-DNN-V12', true, 'preview'],
      ['VN-B09-DNN-V13', true, 'preview'],
      ['VN-B09-DNN-VI', true, 'preview'],
      // #110 part 2 (core2 r123): Circular 99's, not for a TT133 company.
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
      ['VN-F01-DNN', true, 'preview'],
      ['IN-SCH3-BS', false, 'preview'],
      ['IN-SCH3-PL', false, 'preview'],
      ['IN-GSTR-3B', false, 'preview'],
      ['US-990-PVIII', false, 'preview'],
    ],
    "Vietnam's TT133 forms apply to a TT133 company, all previews; Circular 99's, India's and the US nonprofit form (#94) do not"
  );
  t.deepEqual(
    list.forms.map((f: Any) => [f.id, f.checks.map((c: Any) => c.lines)]),
    [
      ['VN-B01a-DNN', [['200', '500']]],
      ['VN-B01b-DNN', [['300', '600']]],
      ['VN-B02-DNN', []],
      [
        'VN-B03-DNN',
        [
          ['50', 'K50'],
          ['70', 'K110'],
          // core2 r124: 60 = B01's opening 110.
          ['60', 'K60'],
        ],
      ],
      // #108 (r121): B09-DNN's tables tie to their accounts and B02-DNN.
      ['VN-B09-DNN', []],
      ['VN-B09-DNN-V01', [['1T', 'K11']]],
      [
        'VN-B09-DNN-V02',
        [
          ['2b', 'K128'],
          ['2c', 'K229'],
        ],
      ],
      ['VN-B09-DNN-V03', []],
      ['VN-B09-DNN-V04', [['4T', 'K15']]],
      [
        'VN-B09-DNN-V05',
        [
          ['KNG', 'K211'],
          ['KHM', 'K214'],
        ],
      ],
      ['VN-B09-DNN-V06', []],
      ['VN-B09-DNN-V07', [['7T', 'K241']]],
      ['VN-B09-DNN-V08', []],
      ['VN-B09-DNN-V09', []],
      ['VN-B09-DNN-V10', [['10T', 'K333']]],
      ['VN-B09-DNN-V11', [['11T', 'K341']]],
      ['VN-B09-DNN-V12', [['12T', 'K352']]],
      ['VN-B09-DNN-V13', []],
      [
        'VN-B09-DNN-VI',
        [
          ['1', 'K01'],
          ['6', 'K24'],
        ],
      ],
      // #110 part 2: B01-DN 280 = 440; B03-DN 50 = #28, 70 = B01-DN 110.
      ['VN-B01-DN', [['280', '440']]],
      ['VN-B02-DN', []],
      [
        'VN-B03-DN',
        [
          ['50', 'K50'],
          ['70', 'K110'],
          // core2 r124: 60 = B01's opening 110.
          ['60', 'K60'],
        ],
      ],
      // core2 r125: B09-DN, its outline and tables.
      ['VN-B09-DN', []],
      ['VN-B09-DN-V01', [['1T', 'K110']]],
      [
        'VN-B09-DN-V02',
        [
          ['2bT', 'K128'],
          ['2cT', 'K22'],
        ],
      ],
      ['VN-B09-DN-V03', []],
      [
        'VN-B09-DN-V04',
        [
          ['4T', 'K135'],
          ['5T', 'K137'],
        ],
      ],
      [
        'VN-B09-DN-V07',
        [
          ['7T', 'K15'],
          ['8bT', 'K241'],
        ],
      ],
      [
        'VN-B09-DN-V09',
        [
          ['KNG', 'KTK'],
          ['KHM', 'K214'],
        ],
      ],
      ['VN-B09-DN-V12', [['12T', 'K215']]],
      ['VN-B09-DN-V12B', [['12.6', 'K21512']]],
      [
        'VN-B09-DN-V14',
        [
          ['14T', 'K161'],
          ['15T', 'K165'],
        ],
      ],
      ['VN-B09-DN-V16', [['KV', 'K341']]],
      ['VN-B09-DN-V17', []],
      [
        'VN-B09-DN-V18',
        [
          ['18', 'K313'],
          ['20T', 'K316'],
          ['21aT', 'K320'],
          ['22T', 'K319'],
        ],
      ],
      ['VN-B09-DN-V19', [['19aT', 'K333']]],
      [
        'VN-B09-DN-V23',
        [
          ['K23', 'K343'],
          ['K23V', 'K321'],
          ['26aT', 'K272'],
          ['26bT', 'K342'],
        ],
      ],
      ['VN-B09-DN-V25', [['25T', 'K352']]],
      ['VN-B09-DN-V27', []],
      ['VN-B09-DN-V29', [['29b', 'K417']]],
      ['VN-B09-DN-VII', [['1a', 'K01']]],
      // core2 r135 (#110): the interim statements, with B01-DN's and
      // B03-DN's checks.
      ['VN-B01a-DN', [['280', '440']]],
      ['VN-B02a-DN', []],
      [
        'VN-B03a-DN',
        [
          ['50', 'K50'],
          ['70', 'K110'],
          ['60', 'K60'],
        ],
      ],
      // core2 r136: the condensed set keeps the full forms' checks.
      ['VN-B01b-DN', [['280', '440']]],
      ['VN-B02b-DN', []],
      [
        'VN-B03b-DN',
        [
          ['50', 'K50'],
          ['70', 'K110'],
          ['60', 'K60'],
        ],
      ],
      ['VN-B09a-DN', []],
      // #116 (116-4): TT58's statements, for a micro company only.
      ['VN-B01-DNSN', [['200', '500']]],
      ['VN-B02-DNSN', []],
      // F01-DNN's checks compare columns of its total (TC).
      [
        'VN-F01-DNN',
        [
          ['TC', 'TC'],
          ['TC', 'TC'],
          ['TC', 'TC'],
        ],
      ],
      ['IN-SCH3-BS', [['I.T', 'II.T']]],
      ['IN-SCH3-PL', [['XV', 'PL']]],
      ['IN-GSTR-3B', []],
      ['US-990-PVIII', []],
    ],
    'the list says which ties each form checks'
  );
});

test('a close made with journal entries through 911 leaves B02 unchanged', async (t) => {
  const before = await form('VN-B02-DNN', {
    fromDate: '2025-01-01',
    toDate: '2025-12-31',
  });
  // 2025 closed by hand, as TT133 books (and imported ones) do: ordinary
  // journal entries, not typed "Closing Entry".
  await post([
    await je('2025-12-31', 'KC-DT', [
      { account: '5111', debit: '20000000' },
      { account: '911', credit: '20000000' },
    ]),
    await je('2025-12-31', 'KC-CP', [
      { account: '911', debit: '3000000' },
      { account: '6421', credit: '3000000' },
    ]),
    await je('2025-12-31', 'KC-LN', [
      { account: '911', debit: '17000000' },
      { account: '4212', credit: '17000000' },
    ]),
  ]);
  const after = await form('VN-B02-DNN', {
    fromDate: '2025-01-01',
    toDate: '2025-12-31',
  });
  t.deepEqual(
    after.lines.map((l: Any) => l.amounts),
    before.lines.map((l: Any) => l.amounts),
    'B02 for 2025: unchanged, line by line'
  );
  t.deepEqual(
    [
      amounts(after, '01').current,
      amounts(after, '02').current,
      amounts(after, '24').current,
      amounts(after, '60').current,
    ],
    ['20000000.00', '0.00', '3000000.00', '17000000.00'],
    'revenue 20M, no deduction (the transfer to 911 is not one), costs 3M, profit 17M'
  );
  // Lead r6 item 2: with #49's one close rule, the P&L leaves out the same
  // hand-made close, so it agrees with B02 (before #49 it read 0 here).
  const pl = await read('get_profit_and_loss', {
    fromDate: '2025-01-01',
    toDate: '2025-12-31',
  });
  t.equal(
    pl.netProfit.total,
    amounts(after, '60').current,
    "after a hand-made 911 close, B02's 60 = get_profit_and_loss's net profit (17M)"
  );
  const tb = async (closingAccounts?: string[]) => {
    const out = await read('get_trial_balance', {
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
      excludeClosingEntries: true,
      ...(closingAccounts ? { closingAccounts } : {}),
    });
    return (
      (out.accounts as Any[]).find((a) => a.accountNumber === '5111')?.debit ??
      '0.00'
    );
  };
  // #49 (merged with the content round): the trial balance's
  // excludeClosingEntries uses the statements' close rule, which takes
  // these month-end entries through 911 as closes already; closingAccounts
  // is for a close dated within a month (the last test below).
  t.deepEqual(
    [await tb(), await tb(['911'])],
    ['0.00', '0.00'],
    "5111's debits: none, the month-end close through 911 left out with or without closingAccounts"
  );
  // verifier-2 s08 r7 note 1: closingAccounts is never ignored silently.
  const refused = async (input: Record<string, unknown>) => {
    try {
      await read('get_trial_balance', {
        fromDate: '2025-01-01',
        toDate: '2025-12-31',
        ...input,
      });
      return 'accepted';
    } catch (e) {
      return `${String((e as Any).code)} ${String((e as Any).details?.field)}`;
    }
  };
  t.deepEqual(
    [
      await refused({ closingAccounts: ['911'] }),
      await refused({ excludeClosingEntries: true, closingAccounts: ['9111'] }),
      await refused({
        excludeClosingEntries: true,
        closingAccounts: ['911', 'Không có tài khoản này'],
      }),
    ],
    [
      'VALIDATION_ERROR closingAccounts',
      'VALIDATION_ERROR closingAccounts[0]',
      'VALIDATION_ERROR closingAccounts[1]',
    ],
    'closingAccounts without excludeClosingEntries, or matching no account (9111, a wrong name): refused, naming the field'
  );
  const b01 = await form('VN-B01a-DNN', { asOf: '2025-12-31' });
  t.equal(
    amounts(b01, '417').current,
    '17000000.00',
    'B01a 417 at 2025-12-31: 4212 now holds the 17M'
  );
  t.equal(
    amounts(b01, '200').current,
    amounts(b01, '500').current,
    '200 = 500'
  );
});

test('B01a: 200 = 500 at every date; each line ties to the TT133 trial balance', async (t) => {
  for (const asOf of ['2025-12-31', '2026-06-30', '2026-12-31']) {
    const out = await form('VN-B01a-DNN', { asOf });
    t.equal(out.form.status, 'preview', `${asOf}: a preview`);
    t.equal(
      amounts(out, '200').current,
      amounts(out, '500').current,
      `${asOf}: 200 = 500 (${amounts(out, '200').current})`
    );
    t.deepEqual(out.leftOut, [], `${asOf}: no account with a balance left out`);
    t.deepEqual(
      out.checks.map((c: Any) => [
        c.id,
        c.lines,
        c.ties,
        c.byColumn.map((x: Any) => [x.column, x.ties]),
      ]),
      [
        [
          'assets-equal-sources',
          ['200', '500'],
          true,
          [
            ['current', true],
            ['opening', true],
          ],
        ],
      ],
      `${asOf}: the form's own check, 200 = 500, ties in both columns`
    );

    const tb = await read('get_trial_balance_tt133', {
      fromDate: '2025-01-01',
      toDate: asOf,
    });
    const bal = (code: string) => {
      const r = (tb.rows as Any[]).find((x) => x.accountNumber === code);
      return r ? n(r.closingDebit) - n(r.closingCredit) : 0;
    };
    const c = (code: string) => n(amounts(out, code).current);
    t.deepEqual(
      [c('110'), c('141'), c('151'), c('152'), c('181'), c('411')],
      [
        bal('111') + bal('112'),
        bal('156'),
        bal('211'),
        bal('214'),
        bal('133'),
        -bal('4111'),
      ],
      `${asOf}: 110, 141, 151, 152, 181, 411 = their accounts`
    );
    t.equal(
      c('131') - c('312'),
      bal('131'),
      `${asOf}: 131 − 312 = 131's balance (split by customer)`
    );
    t.equal(
      c('132') - c('311'),
      bal('331'),
      `${asOf}: 132 − 311 = 331's balance (split by supplier)`
    );
    t.equal(
      c('182') - bal('242') - c('313'),
      bal('333'),
      `${asOf}: 333 split between 182 and 313`
    );
    t.equal(c('314') + bal('334'), 0, `${asOf}: 314 = 334's credit balance`);
  }
  const end = await form('VN-B01a-DNN', { asOf: '2026-12-31' });
  t.deepEqual(
    [
      amounts(end, '131').current,
      amounts(end, '312').current,
      amounts(end, '132').current,
      amounts(end, '311').current,
    ],
    ['104500000.00', '15000000.00', '8000000.00', '66000000.00'],
    'A owes 104.5M (131); B paid 15M in advance (312); D was paid 8M in advance (132); C is owed 66M (311)'
  );
  const trace = end.lines.find((l: Any) => l.code === '312').trace[0].terms[0]
    .accounts;
  t.deepEqual(
    trace.map((a: Any) => [a.accountNumber, a.party, a.amount]),
    [['131', 'KH Mẫu B', '15000000.00']],
    "312's trace names the account and the customer"
  );
});

test('B02: 60 = the P&L, 50 = profit before tax; 417 takes the profit', async (t) => {
  const b02 = await form('VN-B02-DNN', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  const pl = await read('get_profit_and_loss', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    periodicity: 'yearly',
  });
  const v = (code: string) => amounts(b02, code).current;
  t.deepEqual(
    [
      v('01'),
      v('02'),
      v('10'),
      v('11'),
      v('20'),
      v('21'),
      v('22'),
      v('24'),
      v('30'),
      v('31'),
      v('32'),
      v('40'),
      v('50'),
      v('51'),
      v('60'),
    ],
    [
      '100000000.00',
      '5000000.00',
      '95000000.00',
      '50000000.00',
      '45000000.00',
      '1000000.00',
      '300000.00',
      '46000000.00',
      '-300000.00',
      '800000.00',
      '200000.00',
      '600000.00',
      '300000.00',
      '2000000.00',
      '-1700000.00',
    ],
    'every line: revenue 100M less a 5M return, COGS 50M, financial ±, costs 46M, other ±, tax 2M'
  );
  t.equal(
    v('60'),
    pl.netProfit.total,
    `60 = get_profit_and_loss (${pl.netProfit.total})`
  );
  t.equal(
    n(v('50')),
    n(v('60')) + n(v('51')),
    '50 = profit before tax = 60 + 51'
  );
  t.equal(
    b02.lines.find((l: Any) => l.code === '23').source.kind,
    'none',
    '23 (interest) is left empty, with the reason'
  );

  const b01 = await form('VN-B01a-DNN', { asOf: '2026-12-31' });
  t.equal(
    n(amounts(b01, '417').current) - n(amounts(b01, '417').opening),
    n(v('60')),
    '417 moved over the year by B02 60'
  );
});

test('the comparison columns are the prior period', async (t) => {
  const b01 = await form('VN-B01a-DNN', { asOf: '2026-12-31' });
  const prior = await form('VN-B01a-DNN', { asOf: '2025-12-31' });
  t.deepEqual(
    b01.lines.map((l: Any) => l.amounts.opening),
    prior.lines.map((l: Any) => l.amounts.current),
    'B01a Số đầu năm = B01a at 2025-12-31, line by line'
  );
  const b02 = await form('VN-B02-DNN', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  const last = await form('VN-B02-DNN', {
    fromDate: '2025-01-01',
    toDate: '2025-12-31',
  });
  t.deepEqual(
    b02.lines.map((l: Any) => l.amounts.comparative),
    last.lines.map((l: Any) => l.amounts.current),
    'B02 Năm trước = B02 for 2025, line by line'
  );
  t.equal(amounts(last, '01').current, '20000000.00', '2025: the one sale');
});

test('coverage: the TT133 accounts no line takes', async (t) => {
  const b01 = await form('VN-B01a-DNN', { asOf: '2026-12-31' });
  const b02 = await form('VN-B02-DNN', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    b01.coverage.unmapped.map((u: Any) => u.accountNumber).sort(),
    [],
    'B01a: every TT133 account maps to a line'
  );
  t.deepEqual(b01.coverage.overlapping, [], 'B01a: no account counted twice');
  t.deepEqual(
    b02.coverage.unmapped.map((u: Any) => u.accountNumber).sort(),
    ['611', '631'],
    'B02: 611 and 631 (periodic inventory) map to no line: TT133 transfers them, it does not report them'
  );
});

test('after the year is closed: B02 unchanged, 417 the same, 200 = 500', async (t) => {
  const beforeB02 = await form('VN-B02-DNN', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  const beforeB01 = await form('VN-B01a-DNN', { asOf: '2026-12-31' });
  const close = await write('create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  await post(close.drafts.map((d: Any) => d.name));
  const afterB02 = await form('VN-B02-DNN', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  const afterB01 = await form('VN-B01a-DNN', { asOf: '2026-12-31' });
  t.deepEqual(
    afterB02.lines.map((l: Any) => l.amounts),
    beforeB02.lines.map((l: Any) => l.amounts),
    'B02 leaves the closing entries out: unchanged'
  );
  t.deepEqual(
    afterB01.lines.map((l: Any) => l.amounts),
    beforeB01.lines.map((l: Any) => l.amounts),
    'B01a unchanged: the profit moved from the income and expense accounts into 4212, both in 417'
  );
  t.equal(
    amounts(afterB01, '200').current,
    amounts(afterB01, '500').current,
    '200 = 500'
  );
  const trace = afterB01.lines.find((l: Any) => l.code === '417').trace[0]
    .terms[0].accounts;
  t.ok(
    trace.some((a: Any) => a.accountNumber === '4212'),
    '417 now reads 4212'
  );
});

test('CSV: the form in its layout, Vietnamese headers, the line codes pinned', async (t) => {
  const csv = await form('VN-B01a-DNN', { asOf: '2026-12-31', format: 'csv' });
  const lines = (csv.csv as string).trimEnd().split('\n');
  t.equal(
    lines[0],
    '"Báo cáo tình hình tài chính (Mẫu số B01a-DNN) (BẢN XEM TRƯỚC, CẦN KẾ TOÁN RÀ SOÁT / PREVIEW, NEEDS LOCAL REVIEW)"',
    'the title says preview'
  );
  t.equal(
    lines[1],
    'Số cuối năm: 2026-12-31; Số đầu năm: 2025-12-31; VND',
    'the dates and currency'
  );
  t.equal(
    lines[2],
    'CHỈ TIÊU,Mã số,Thuyết minh,Số cuối năm,Số đầu năm',
    'the header'
  );
  t.deepEqual(
    lines.slice(3).map((l) => l.match(/,(\d{3}),/)?.[1] ?? l.split(',')[1]),
    [
      '110',
      '120',
      '121',
      '122',
      '123',
      '124',
      '130',
      '131',
      '132',
      '133',
      '134',
      '135',
      '136',
      '140',
      '141',
      '142',
      '150',
      '151',
      '152',
      '160',
      '161',
      '162',
      '170',
      '180',
      '181',
      '182',
      '200',
      '300',
      '311',
      '312',
      '313',
      '314',
      '315',
      '316',
      '317',
      '318',
      '319',
      '320',
      '400',
      '411',
      '412',
      '413',
      '414',
      '415',
      '416',
      '417',
      '500',
    ],
    'B01a: the line codes in order'
  );
  const b02 = await form('VN-B02-DNN', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    format: 'csv',
  });
  const b02Lines = (b02.csv as string).trimEnd().split('\n');
  t.equal(
    b02Lines[2],
    'CHỈ TIÊU,Mã số,Thuyết minh,Năm nay,Năm trước',
    'B02 header'
  );
  t.deepEqual(
    b02Lines.slice(3).map((l) => l.match(/,(\d{2}),/)?.[1]),
    [
      '01',
      '02',
      '10',
      '11',
      '20',
      '21',
      '22',
      '23',
      '24',
      '30',
      '31',
      '32',
      '40',
      '50',
      '51',
      '60',
    ],
    'B02: the line codes in order'
  );
  t.ok(
    b02Lines.find((l) => /,23,/.test(l))!.endsWith(',,'),
    'line 23 is printed empty'
  );
});

test('closingAccounts: a close through 911 dated within a month (#49 r9)', async (t) => {
  // Not on a month's last day, so the close rule does not take it; only
  // closingAccounts leaves it out.
  await post([
    await je('2027-02-03', 'BH-2027', [
      { account: '131', debit: '1000000' },
      { account: '5111', credit: '1000000' },
    ]),
    await je('2027-02-14', 'KC-GIUA-THANG', [
      { account: '5111', debit: '1000000' },
      { account: '911', credit: '1000000' },
    ]),
  ]);
  const tb = async (closingAccounts?: string[]) => {
    const out = await read('get_trial_balance', {
      fromDate: '2027-01-01',
      toDate: '2027-12-31',
      excludeClosingEntries: true,
      ...(closingAccounts ? { closingAccounts } : {}),
    });
    return (
      (out.accounts as Any[]).find((a) => a.accountNumber === '5111')?.debit ??
      '0.00'
    );
  };
  t.deepEqual(
    [await tb(), await tb(['911'])],
    ['1000000.00', '0.00'],
    "5111's debits: 1M counted (a mid-month entry is not a close by the rule); none with closingAccounts ['911']"
  );
});

closeTestFyo(fyo, __filename);
