/**
 * Vietcombank statement layout for import_bank_statement (Spike 04 /
 * WP2.6), on synthetic VND, USD and EUR statements. All data is made up
 * (shared rule 9).
 */
import fs from 'fs';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { parseCsv } from 'models/bank/csv';
import path from 'path';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { normalizeStatement, parseBankAmount } from '../imports/bankLayouts';
import { invokeAgentTool } from '../invoke';
import { accountName, setupVnTestFyo } from './vnFixture';

const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const read = (name: string) =>
  fs.readFileSync(path.join(__dirname, 'fixtures', 'vcb', name), 'utf8');
const VND = read('vcb-vnd-synthetic.csv');
const USD = read('vcb-usd-synthetic.csv');
const EUR = read('vcb-eur-synthetic.csv');
const DIGIBIZ = read('vcb-digibiz-synthetic.csv');
const who = { agentId: 'bank-agent', reason: 'statement import test' };
let seq = 0;
const k = (label: string) => `vcb-layout-${label}-${++seq}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function run(input: Record<string, unknown>): Promise<any> {
  return (
    await invokeAgentTool(fyo, 'import_bank_statement', {
      idempotencyKey: k('imp'),
      ...who,
      ...input,
    })
  ).result;
}
async function refusal(
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await run(input);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error('expected a refusal');
}

const accounts: Record<string, string> = {};
test('setup: USD and EUR bank sub-accounts', async (t) => {
  accounts.usd = (
    await createSubAccount(fyo, {
      parent: '1122',
      code: '1122-07',
      name: 'Ngân hàng C (USD)',
      currency: 'USD',
    })
  ).name;
  accounts.eur = (
    await createSubAccount(fyo, {
      parent: '1122',
      code: '1122-08',
      name: 'Ngân hàng C (EUR)',
      currency: 'EUR',
    })
  ).name;
  t.ok(accounts.usd && accounts.eur);
});

test('bank amounts: conflicting signs and misplaced separators refuse the row', (t) => {
  const bad = [
    '(-42)',
    '(+42)',
    '-(42)',
    '+(42)',
    '12,34.56',
    '12.34,56',
    '1,2.3,45',
    '1.234,56.78',
    '1,,234.50',
    '1,234.',
  ];
  for (const amount of bad) {
    t.equal(parseBankAmount(amount, 2), null, amount);
  }
  const result = normalizeStatement(
    'vcb',
    [
      ['Date', 'Amount', 'Description'],
      ['2026-01-10', '100', 'Good'],
      ...bad.map((amount) => ['2026-01-11', amount, 'Bad']),
    ],
    () => 2
  );
  if ('error' in result) {
    bad.forEach((amount, i) =>
      t.ok(
        result.error.includes(
          'row ' + String(i + 3) + ': amount "' + amount + '" is not a number'
        ),
        amount + ' is named with its row'
      )
    );
  } else {
    t.fail('the whole statement must be refused');
  }
  t.deepEqual(
    [
      '(42)',
      '+42',
      '-42',
      '1,234,567.00',
      '1.234.567,00',
      '(1.234,56)',
      '12,345.678901',
    ].map((v) => parseBankAmount(v, 2)),
    ['-42', '42', '-42', '1234567.00', '1234567.00', '-1234.56', '12345.678901']
  );
  t.equal(parseBankAmount('1,234', 3), '1.234', 'three-decimal currency');
  t.equal(parseBankAmount('1,234', 2), '1234', 'two-decimal currency');
  t.end();
});

test('bank amounts', (t) => {
  const cases: [string, number, string | null][] = [
    ['1,234,567', 0, '1234567'],
    ['1.234.567', 0, '1234567'],
    ['1,234', 0, '1234'],
    ['1,234', 2, '1234'],
    ['1,234.56', 2, '1234.56'],
    ['1.234,56', 2, '1234.56'],
    ['12.5', 2, '12.5'],
    ['31415.300000000003', 0, '31415.300000000003'],
    ['(2,345)', 0, '-2345'],
    ['-7.89', 2, '-7.89'],
    ['1,234 VND', 0, '1234'],
    ['', 0, ''],
    ['abc', 0, null],
    ['1,23,4', 0, null],
  ];
  t.deepEqual(
    cases.map(([text, d]) => parseBankAmount(text, d)),
    cases.map(([, , want]) => want),
    'thousands and decimal separators by currency'
  );
  t.end();
});

test('vcb layout: merged amount heading above debit and credit', (t) => {
  for (const [heading, debit, credit] of [
    ['Amount', 'Debit', 'Credit'],
    ['Số tiền', 'Ghi nợ', 'Ghi có'],
  ]) {
    const out = normalizeStatement(
      'vcb',
      [
        ['Statement'],
        ['Ngày giao dịch', heading, '', 'Reference'],
        ['', debit, credit, ''],
        ['01/09/2026', '1.234.567,00', '', 'A'],
        ['02/09/2026', '', '400,00', 'B'],
        ['Tổng', '1.234.567,00', '400,00'],
      ],
      () => 0
    );
    if ('error' in out) {
      t.fail(out.error);
      return t.end();
    }
    t.deepEqual(
      out.content.split('\n').slice(1),
      ['2026-09-01,,1234567.00,,A', '2026-09-02,400.00,,,B'],
      heading + ' keeps both transactions and their directions'
    );
    t.deepEqual(
      [out.headerRow, out.skippedRows],
      [2, [6]],
      'only totals skipped'
    );
  }

  const narrow = normalizeStatement(
    'vcb',
    [
      ['Date', 'Amount'],
      ['', 'Credit', 'Debit'],
      ['01/09/2026', '', '42'],
    ],
    () => 0
  );
  if ('error' in narrow) {
    t.fail(narrow.error);
    return t.end();
  }
  t.equal(narrow.content.split('\n')[1], '2026-09-01,,42,,', 'credit first');

  const signed = normalizeStatement(
    'vcb',
    [
      ['Date', 'Amount', 'Description', 'Reference'],
      ['01/09/2026', '-42', 'Debit', 'Credit'],
    ],
    () => 0
  );
  if ('error' in signed) {
    t.fail(signed.error);
    return t.end();
  }
  t.equal(signed.lines, 1, 'debit and credit in a transaction are data');
  t.end();
});

test('vcb layout: header, title block and footer', (t) => {
  const vnd = normalizeStatement('vcb', parseCsv(VND), () => 0);
  if ('error' in vnd) {
    t.fail(vnd.error);
    return t.end();
  }
  t.deepEqual(
    [vnd.headerRow, vnd.columns, vnd.lines],
    [
      8,
      {
        date: 1,
        balance: 5,
        debit: 3,
        credit: 4,
        reference: 2,
        description: 6,
      },
      3,
    ],
    'two-language header found; three transactions'
  );
  t.deepEqual(
    [vnd.currency, vnd.accountNumber, vnd.openingBalance, vnd.closingBalance],
    ['VND', '0123456789', '12345678', '13818359'],
    'currency, account and balances from the title block and footer'
  );
  t.deepEqual(vnd.skippedRows, [18, 19], 'totals and closing rows skipped');
  t.equal(
    vnd.content.split('\n')[1],
    '2026-07-02,,1234567,CK den NCC A thanh toan hoa don 1234,5213.20260702.091501',
    'date without time, money out'
  );

  const eur = normalizeStatement('vcb', parseCsv(EUR), () => 2);
  if ('error' in eur) {
    t.fail(eur.error);
    return t.end();
  }
  t.deepEqual(
    [eur.columns.amount, eur.currency, eur.lines],
    [2, 'EUR', 2],
    'one signed amount column'
  );
  t.ok(
    'error' in
      normalizeStatement(
        'vcb',
        [
          ['a', 'b'],
          ['1', '2'],
        ],
        () => 0
      ),
    'no header: an error'
  );
  t.end();
});

test('vcb layout: the VCB DigiBiz export (document number in the date cell)', async (t) => {
  const out = normalizeStatement('vcb', parseCsv(DIGIBIZ), () => 0);
  if ('error' in out) {
    t.fail(out.error);
    return t.end();
  }
  t.deepEqual(
    [out.columns, out.lines],
    [{ date: 1, balance: 5, debit: 3, credit: 4, description: 6 }, 3],
    'one bilingual header row; the transaction date, not the effective date'
  );
  t.deepEqual(
    [out.currency, out.accountNumber, out.openingBalance, out.closingBalance],
    ['VND', '0011223344556', '12345678', '13818359'],
    'balances written with their currency'
  );
  t.deepEqual(
    out.content.split('\n').slice(1),
    [
      '2026-07-02,,1234567,CK den NCC A thanh toan hoa don 1234,5213 - 1029384756',
      '2026-07-10,2718281,,KH B chuyen tien,5213 - 1029384757',
      '2026-07-31,,11033,GOI SME ONLINE,0001 - 1029384758',
    ],
    'the date from "date / document number", the document number as reference'
  );

  const read = await run({
    account: '1121-02',
    layout: 'vcb',
    content: DIGIBIZ,
    dryRun: true,
  });
  t.deepEqual(
    [read.currency, read.linesInFile, read.openingBalance, read.closingBalance],
    ['VND', 3, '12345678', '13818359'],
    'import_bank_statement reads it'
  );
  t.end();
});

test('import_bank_statement layout vcb: VND imports, re-import is duplicates', async (t) => {
  const account = accountName('1121-02');
  const out = await run({
    account,
    content: VND,
    layout: 'vcb',
    source: 'vcb-vnd-synthetic.csv',
  });
  t.equal(out.created, 3);
  t.deepEqual(
    [out.openingBalance, out.closingBalance, out.currency],
    ['12345678', '13818359', 'VND']
  );
  const statement = await fyo.doc.getDoc('BankStatement', out.statement);
  t.deepEqual(
    [
      (statement.openingBalance as { float: number }).float,
      (statement.closingBalance as { float: number }).float,
    ],
    [12345678, 13818359],
    'balances stored on the statement'
  );
  const lines = (
    await invokeAgentTool(fyo, 'list_unreconciled_bank_lines', { account })
  ).result;
  t.deepEqual(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (lines as any).lines.map((l: { amount: string }) => l.amount),
    ['-1234567.00', '2718281.00', '-11033.00'],
    'signed amounts'
  );
  const again = await run({ account, content: VND, layout: 'vcb' });
  t.deepEqual(
    [again.created, again.duplicates],
    [0, 3],
    'importing again creates nothing'
  );
});

test('import_bank_statement layout vcb: USD and EUR are read in their currency, and imported', async (t) => {
  const usd = await run({
    account: accounts.usd,
    content: USD,
    layout: 'vcb',
    dryRun: true,
  });
  t.deepEqual(
    usd.lines.map((l: { date: string; amount: string }) => [l.date, l.amount]),
    [
      ['2026-07-03', '2345.67'],
      ['2026-07-15', '-12.5'],
    ],
    'USD lines read in USD'
  );
  t.deepEqual(
    [usd.openingBalance, usd.closingBalance, usd.accountNumber],
    ['1500.25', '3833.42', '0987654321']
  );

  const eur = await run({
    account: accounts.eur,
    content: EUR,
    layout: 'vcb',
    dryRun: true,
  });
  t.deepEqual(
    eur.lines.map((l: { amount: string }) => l.amount),
    ['-7.89', '1234.56']
  );

  // Spike 05: a USD statement is imported in USD (core WP1.1).
  const imported = await run({
    account: accounts.usd,
    content: USD,
    layout: 'vcb',
  });
  t.deepEqual(
    [imported.currency, imported.created, imported.duplicates],
    ['USD', 2, 0],
    'a USD statement is imported, in USD'
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const listed: any = (
    await invokeAgentTool(fyo, 'list_unreconciled_bank_lines', {
      statement: imported.statement,
    })
  ).result;
  t.deepEqual(
    listed.lines.map((l: Record<string, string>) => [
      l.currency,
      l.amount,
      l.foreignAmount,
      l.direction,
    ]),
    [
      ['USD', '0.00', '2345.67', 'in'],
      ['USD', '0.00', '-12.50', 'out'],
    ],
    'its lines keep the USD amount; amount is 0'
  );
  t.deepEqual(listed.netByCurrency, { USD: '2333.17' }, 'net per currency');
  const again = await run({
    account: accounts.usd,
    content: USD,
    layout: 'vcb',
  });
  t.deepEqual(
    [again.created, again.duplicates, again.statement],
    [0, 2, null],
    're-import creates nothing'
  );

  const wrong = await refusal({
    account: accountName('1121-02'),
    content: USD,
    layout: 'vcb',
    dryRun: true,
  });
  t.deepEqual(
    [wrong.code, wrong.details?.bankCode, wrong.details?.field],
    ['VALIDATION_ERROR', 'BANK_CURRENCY_MISMATCH', 'account'],
    'currency checked against the account'
  );
  t.ok(/statement is in USD/.test(wrong.message), wrong.message);
  const stated = await refusal({
    account: accounts.usd,
    content: USD,
    layout: 'vcb',
    currency: 'EUR',
  });
  t.deepEqual(
    [stated.details?.bankCode, stated.details?.field],
    ['BANK_CURRENCY_MISMATCH', 'currency'],
    "a stated currency must be the statement's"
  );
});

test('import_bank_statement: mapping or layout', async (t) => {
  const both = await refusal({
    account: accountName('1121-02'),
    content: VND,
    layout: 'vcb',
    mapping: { date: 'Date', amount: 'Amount' },
  });
  t.equal(both.code, 'VALIDATION_ERROR');
  const neither = await refusal({
    account: accountName('1121-02'),
    content: VND,
  });
  t.ok(/give a mapping, or a layout/.test(neither.message), neither.message);
});

test('vcb layout: invalid transaction dates refuse the whole statement', async (t) => {
  const grid = [
    ['Date', 'Debit', 'Credit', 'Reference'],
    ['29/02/2024', '12', '', 'A'],
    ['31/02/2026', '42', '', 'B'],
    ['2026-13-01', '', '400', 'C'],
    ['30/02/2026 / REF-1', '5', '', ''],
    ['Tổng / Total', '59', '400'],
    ['Closing balance', '', '341'],
  ];
  t.deepEqual(
    normalizeStatement('vcb', grid, () => 0),
    {
      error:
        'vcb: 3 unreadable row(s): row 3: is not a date in DD/MM/YYYY; ' +
        'row 4: is not a date in YYYY-MM-DD; row 5: is not a date in DD/MM/YYYY',
    },
    'bad debit, credit and DigiBiz dates named, leap day and totals left alone'
  );
  const signed = [
    ['Date', 'Amount', 'Reference'],
    ['31/02/2026', '', ''],
    ['01/09/2026', '10', 'A'],
    ['31/04/2026', '-42', 'B'],
    ['Total', '-32'],
  ];
  const issue = 'row 4: is not a date in DD/MM/YYYY';
  t.deepEqual(
    normalizeStatement('vcb', signed, () => 0),
    { error: 'vcb: 1 unreadable row(s): ' + issue },
    'signed amounts checked, no transaction inferred from a blank amount'
  );
  for (const dryRun of [true, false]) {
    const error = await refusal({
      account: '1121-02',
      layout: 'vcb',
      content: signed.map((row) => row.join(',')).join('\n'),
      dryRun,
    });
    t.ok(error.message.includes(issue), error.message);
  }
});

test('import_bank_statement: the account by TT133 code, checked in dryRun too', async (t) => {
  const dry = await run({
    account: '1121-02',
    content: VND,
    layout: 'vcb',
    dryRun: true,
  });
  t.deepEqual(
    dry.lines.map((line: { row: number }) => line.row),
    [15, 16, 17],
    'preview uses the original lines after the multiline header'
  );
  t.deepEqual(
    [dry.account, dry.linesInFile],
    [accountName('1121-02'), 3],
    'dryRun by code'
  );
  const usd = await run({
    account: '1122-07',
    content: USD,
    layout: 'vcb',
    dryRun: true,
  });
  t.equal(usd.account, accounts.usd, 'a USD sub-account by code');
  const again = await run({ account: '1121-02', content: VND, layout: 'vcb' });
  t.deepEqual(
    [again.account, again.created, again.duplicates],
    [accountName('1121-02'), 0, 3],
    'the import by code finds the lines imported by name'
  );

  for (const [account, bankCode, label] of [
    ['1121-99', 'BANK_ACCOUNT_NOT_FOUND', 'unknown code'],
    ['Ngân hàng không có', 'BANK_ACCOUNT_NOT_FOUND', 'unknown name'],
    ['1121', 'BANK_ACCOUNT_INVALID', 'group'],
    ['5113', 'BANK_ACCOUNT_INVALID', 'not a bank or cash account'],
  ]) {
    for (const dryRun of [true, false]) {
      const e = await refusal({ account, content: VND, layout: 'vcb', dryRun });
      t.deepEqual(
        [e.code, e.details?.field, e.details?.bankCode],
        ['VALIDATION_ERROR', 'account', bankCode],
        `${label}${dryRun ? ', dryRun' : ''}: ${e.message}`
      );
    }
  }
});

// Spike 05 r3 (verifier note 3): accounts by TT133 code; unknown ones refused.
test('list_unreconciled_bank_lines and create_draft_from_bank_line take TT133 codes; unknown accounts are refused', async (t) => {
  const imported = await run({
    account: '1121-02',
    content:
      'Date,Amount,Description\n2026-08-03,-33017,Phi ma (mau)\n2026-08-04,-44019,Phi ma 2 (mau)\n',
    mapping: { date: 'Date', amount: 'Amount', description: 'Description' },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const list = async (args: Record<string, unknown>): Promise<any> =>
    (await invokeAgentTool(fyo, 'list_unreconciled_bank_lines', args)).result;
  const byName = await list({ account: accountName('1121-02') });
  const byCode = await list({ account: '1121-02' });
  t.ok(byCode.count >= 2, 'lines found by code');
  t.deepEqual(
    byCode.lines.map((l: { name: string }) => l.name),
    byName.lines.map((l: { name: string }) => l.name),
    'by code = by name'
  );

  const listRefused = async (args: Record<string, unknown>) => {
    try {
      await list(args);
    } catch (e) {
      if (e instanceof AgentToolError) return e;
      throw e;
    }
    throw new Error('expected a refusal');
  };
  for (const [label, args, code, bankCode] of [
    [
      'an unknown code',
      { account: '1121-99' },
      'VALIDATION_ERROR',
      'BANK_ACCOUNT_NOT_FOUND',
    ],
    [
      'a group',
      { account: '1121' },
      'VALIDATION_ERROR',
      'BANK_ACCOUNT_INVALID',
    ],
    [
      'not a bank account',
      { account: '64227' },
      'VALIDATION_ERROR',
      'BANK_ACCOUNT_INVALID',
    ],
    ['an unknown statement', { statement: 'BST-NOPE' }, 'NOT_FOUND', undefined],
  ] as const) {
    const e = await listRefused(args);
    t.deepEqual(
      [e.code, e.details?.bankCode],
      [code, bankCode],
      `list, ${label}: refused`
    );
  }

  const lines = (await list({ statement: imported.statement })).lines;
  const draft = async (line: string, account: string) =>
    invokeAgentTool(fyo, 'create_draft_from_bank_line', {
      idempotencyKey: k('draft'),
      ...who,
      line,
      type: 'JournalEntry',
      account,
    });
  for (const [label, account, bankCode] of [
    ['an unknown code', '6499', 'BANK_ACCOUNT_NOT_FOUND'],
    ['a group', '6422', 'BANK_ACCOUNT_INVALID'],
  ] as const) {
    try {
      await draft(lines[0].name, account);
      t.fail(`draft, ${label}: not refused`);
    } catch (e) {
      const err = e as AgentToolError;
      t.deepEqual(
        [err.code, err.details?.field, err.details?.bankCode],
        ['VALIDATION_ERROR', 'account', bankCode],
        `draft, ${label}: refused`
      );
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: any = (await draft(lines[0].name, '642290')).result;
  t.equal(out.created, true, 'drafted with the account given by code');
  t.ok(
    out.draft.accounts.some(
      (a: { account: string }) => a.account === accountName('642290')
    ),
    'on that account'
  );
});

// Spike 05 r4 (verifier r4 notes 2 and 3).
test('an ambiguous account code is BANK_ACCOUNT_AMBIGUOUS; account and statement must agree', async (t) => {
  const parent = (await fyo.getValue(
    'Account',
    accountName('1121-02'),
    'parentAccount'
  )) as string;
  // Two accounts whose names carry the same code, neither with a number.
  for (const name of [
    '1121-07 Ngân hàng E (mẫu)',
    '1121-07 - Ngân hàng F (mẫu)',
  ]) {
    await fyo.doc
      .getNewDoc('Account', {
        name,
        parentAccount: parent,
        rootType: 'Asset',
        accountType: 'Bank',
        isGroup: false,
      })
      .sync();
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const refusal = async (
    tool: string,
    args: Record<string, unknown>
  ): Promise<any> => {
    try {
      await invokeAgentTool(fyo, tool, args);
    } catch (e) {
      if (e instanceof AgentToolError) return e;
      throw e;
    }
    throw new Error(`${tool}: expected a refusal`);
  };
  const listed = await refusal('list_unreconciled_bank_lines', {
    account: '1121-07',
  });
  t.deepEqual(
    [listed.code, listed.details?.bankCode],
    ['VALIDATION_ERROR', 'BANK_ACCOUNT_AMBIGUOUS'],
    'list: an ambiguous code'
  );
  t.ok(/matches/.test(listed.message), listed.message);
  const imported = await refusal('import_bank_statement', {
    idempotencyKey: k('imp'),
    ...who,
    account: '1121-07',
    content: 'Date,Amount\n2026-08-05,1000\n',
    mapping: { date: 'Date', amount: 'Amount' },
  });
  t.equal(
    imported.details?.bankCode,
    'BANK_ACCOUNT_AMBIGUOUS',
    'import: the same'
  );

  type Lines = { lines: { name: string; statement: string }[] };
  const [line] = (
    (
      await invokeAgentTool(fyo, 'list_unreconciled_bank_lines', {
        account: '1121-02',
      })
    ).result as Lines
  ).lines;
  const drafted = await refusal('create_draft_from_bank_line', {
    idempotencyKey: k('draft'),
    ...who,
    line: line.name,
    type: 'JournalEntry',
    account: '1121-07',
  });
  t.deepEqual(
    [drafted.details?.field, drafted.details?.bankCode],
    ['account', 'BANK_ACCOUNT_AMBIGUOUS'],
    'draft: an ambiguous counter account'
  );

  // A statement on another account than the one asked for.
  const statements = (await fyo.db.getAllRaw('BankStatement', {
    fields: ['name', 'account'],
  })) as { name: string; account: string }[];
  const other = statements.find((x) => x.account !== accountName('1121-02'));
  const mine = statements.find((x) => x.account === accountName('1121-02'));
  t.ok(other && mine, 'statements on two accounts');
  const mismatch = await refusal('list_unreconciled_bank_lines', {
    account: '1121-02',
    statement: other!.name,
  });
  t.deepEqual(
    [mismatch.code, mismatch.details?.field],
    ['VALIDATION_ERROR', 'statement'],
    'account and statement disagree: refused on statement'
  );
  t.ok(
    mismatch.message.includes(other!.account) &&
      mismatch.message.includes(accountName('1121-02')),
    'naming both accounts'
  );
  const same = (
    await invokeAgentTool(fyo, 'list_unreconciled_bank_lines', {
      account: '1121-02',
      statement: mine!.name,
    })
  ).result as Lines;
  t.ok(
    same.lines.every((l) => l.statement === mine!.name),
    'both for the same account: that statement'
  );
});

closeTestFyo(fyo, __filename);
