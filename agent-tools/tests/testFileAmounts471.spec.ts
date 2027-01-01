/**
 * Issue 471, files: 500.000 is asked about before an import, unless the file
 * itself shows what its dot means. All names and figures are made up.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { parseBankAmount } from '../imports/bankLayouts';
import { parseAmount } from '../imports/csvImport';
import { FileCell, twoWayCells } from '../imports/fileAmounts';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

test('the rule: what a file shows by itself isn’t asked', (t) => {
  const open = (texts: string[], of: FileCell['of'], decimals: number) =>
    twoWayCells(
      texts.map((text, i) => ({ line: i + 2, column: 'x', text, of })),
      decimals
    ).map((c) => c.text);
  const rows: [string, string[], FileCell['of'], number, string[]][] = [
    // Right files, silent.
    ['plain', ['500000', '12'], 'money', 0, []],
    ['two decimals', ['1234.50', '500.00'], 'money', 2, []],
    ['three everywhere', ['500.000', '31417.000'], 'money', 0, []],
    ['three, below one', ['12.500', '0.500'], 'money', 0, []],
    ['a spreadsheet', ['909.091', '31415.3', '12'], 'money', 0, []],
    ['a spreadsheet, dollars', ['3.459', '1500'], 'money', 2, []],
    ['a spreadsheet, kilos', ['1.234', '1500'], 'number', 0, []],
    ['spaces for thousands', ['3.459', '1 500 000'], 'money', 2, []],
    ['dinars', ['12.345', '500.000'], 'money', 3, []],
    ['a rate in dollars', ['1.085'], 'rate', 2, []],
    ['commas for thousands', ['500,000'], 'money', 0, []],
    ['commas, shown', ['12,500', '1,234,500'], 'number', 0, []],
    ['commas, by the dot', ['12,500', '1.5'], 'number', 0, []],
    // Asked.
    ['nothing shows it', ['500.000', '12'], 'money', 0, ['500.000']],
    ['dollars', ['1.234'], 'money', 2, ['1.234']],
    ['signs', ['-500.000'], 'money', 0, ['-500.000']],
    ['brackets', ['(500.000)'], 'money', 0, ['(500.000)']],
    ['its currency', ['VND 500.000'], 'money', 0, ['VND 500.000']],
    ['kilos', ['1.500'], 'number', 2, ['1.500']],
    ['kilos, comma', ['12,500'], 'number', 2, ['12,500']],
    ['a rate in đồng', ['25.432'], 'rate', 0, ['25.432']],
    ['typed in two ways', ['500.000', '1500000'], 'money', 0, ['500.000']],
    ['the same, dollars', ['500.000', '1500000'], 'money', 2, ['500.000']],
    ['đồng, no zeros', ['12.345', '1500000'], 'money', 0, ['12.345']],
    ['no needless zeros', ['500.000', '12.5'], 'money', 0, ['500.000']],
    ['dots for thousands', ['12.345', '1.500.000'], 'money', 0, ['12.345']],
    ['a comma decimal', ['12.345', '1.234,50'], 'money', 2, ['12.345']],
    ['dinars, dots', ['12.345', '1.500.000'], 'money', 3, ['12.345']],
    ['both', ['0.500', '500.000', '1.500.000'], 'money', 0, ['500.000']],
  ];
  for (const [label, texts, of, decimals, asked] of rows)
    t.deepEqual(open(texts, of, decimals), asked, label);
  const mixed: FileCell[] = [
    { line: 2, column: 'price', text: '500.000', of: 'money' },
    { line: 2, column: 'kilos', text: '0.500', of: 'number' },
  ];
  t.equal(twoWayCells(mixed, 0).length, 1, 'kilos don’t speak for prices');
  t.deepEqual(
    twoWayCells(mixed, 0, (c) => c.column !== 'price'),
    [],
    'nor is a cell asked that the import doesn’t take'
  );
  t.end();
});

test('0.500 isn’t thousands', (t) => {
  t.equal(parseAmount('0.500', ','), null);
  t.equal(parseAmount('0,500', '.'), null);
  t.equal(parseAmount('500.000', ','), '500000');
  for (const v of ['31417.000', '0.500', '0,500'])
    t.equal(parseBankAmount(v, 0), null, v);
  t.equal(parseBankAmount('500.000', 0), '500000');
  t.equal(parseBankAmount('31417.000', 3), '31417.000', 'dinars');
  t.end();
});

setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
let n = 0;
const key = () => `file471-${++n}-abcdef`;
const run = async (tool: string, input: Any, k = key()): Promise<Any> =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k,
      agentId: 'importer',
      reason: 'issue 471',
      ...input,
    })
  ).result;
async function refused(tool: string, input: Any, k = key()) {
  try {
    await run(tool, input, k);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${tool}: expected a refusal`);
}
const count = async (s: string) =>
  (await fyo.db.getAllRaw(s, { fields: ['name'] })).length;
const LIST = fs.readFileSync(
  path.join(__dirname, 'fixtures', 'vat-purchase-list-synthetic.csv'),
  'utf8'
);

interface Way {
  tool: string;
  table: string;
  /** The input with one amount as the file writes it. */
  file(amount: string, no: number): Any;
  /** What is saved of it. */
  saved(r: Any): Promise<number>;
  answer?(input: Any, sign: string): Any;
}
const first = async (schema: string, name: string, field: string) =>
  Number(
    (
      (await fyo.db.getAllRaw(schema, {
        fields: [field],
        filters: { name },
      })) as Any[]
    )[0][field]
  );
const WAYS: Record<string, Way> = {
  'item prices': {
    tool: 'import_csv',
    table: 'Item',
    file: (a, no) => ({
      mapping: 'prices',
      content: `name;price\nLamp ${no};${a}\n`,
    }),
    saved: (r) => first('Item', r.documents[0].name as string, 'rate'),
  },
  invoices: {
    tool: 'import_csv',
    table: 'SalesInvoice',
    file: (a, no) => ({
      mapping: 'sales',
      content: `no;who;day;what;count;price\nS${no};Buyer;2026-03-02;Hour;1;${a}\n`,
    }),
    saved: (r) =>
      first('SalesInvoice', r.documents[0].name as string, 'netTotal'),
  },
  'bank lines': {
    tool: 'import_bank_statement',
    table: 'BankStatementLine',
    file: (a, no) => ({
      account: 'Bank T',
      content: `day;in;text\n2026-03-02;${a};Paid ${no}\n`,
      mapping: {
        date: 'day',
        amount: 'in',
        description: 'text',
        delimiter: ';',
      },
    }),
    saved: (r) =>
      first('BankStatementLine', r.createdLines[0] as string, 'amount'),
    answer: (i, sign) => ({
      ...i,
      mapping: { ...i.mapping, decimalSeparator: sign },
    }),
  },
  journal: {
    tool: 'import_journal',
    table: 'JournalEntry',
    file: (a, no) => ({
      layout: 'nkc',
      content: [
        ['64227', '1111', a, ''],
        ['1111', '64227', '', a],
      ]
        .map(
          ([x, y, dr, cr], i) =>
            `2026-01-05,PC${no},2026-01-05,,Paper,v,1,${i},${x},${y},${dr},${cr}`
        )
        .join('\n'),
    }),
    saved: async (r) =>
      Number(
        (
          (await fyo.db.getAllRaw('JournalEntryAccount', {
            fields: ['debit'],
            filters: { parent: r.drafts[0].name ?? r.drafts[0] },
          })) as Any[]
        )
          .map((x) => Number(x.debit))
          .sort((x, y) => y - x)[0]
      ),
  },
  'VAT list': {
    tool: 'import_purchase_invoices',
    table: 'PurchaseInvoice',
    file: (a, no) => ({
      layout: 'vat-list',
      account: '64227',
      // One invoice of the sample list, with other figures.
      content: LIST.split('\n')
        .filter((l) => !/^\d+,/.test(l) || l.startsWith('1,1,'))
        .join('\n')
        .replace('0001234', `000${5000 + no}`)
        .replace(
          ',31417,0.1,3142,',
          `,${a},0.1,${a === '500.000' ? '50.000' : '70000'},`
        ),
    }),
    saved: (r) =>
      first('PurchaseInvoice', r.drafts[0].name as string, 'netTotal'),
  },
};
const answerOf = (w: Way, input: Any, sign: string) =>
  w.answer ? w.answer(input, sign) : { ...input, decimalSeparator: sign };

test('set up', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = 'synthetic-token-471-files-0123456789';
  await run('create_party', { name: 'Buyer', role: 'Both' });
  const accounts = {
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
  };
  const sort = { for: 'Both', itemType: 'Service' };
  await run('create_item', { name: 'Hour', ...sort, ...accounts, tax: null });
  const constants = (o: Record<string, string>) =>
    Object.entries(o).map(([field, constant]) => ({ field, constant }));
  await run('set_csv_mapping', {
    name: 'prices',
    documentType: 'Item',
    delimiter: ';',
    fields: [
      { field: 'name', column: 'name' },
      { field: 'rate', column: 'price' },
      ...constants({ ...sort, ...accounts, tax: '' }),
    ],
  });
  await run('set_csv_mapping', {
    name: 'sales',
    documentType: 'SalesInvoice',
    delimiter: ';',
    fields: [
      { field: 'invoice', column: 'no' },
      { field: 'party', column: 'who' },
      { field: 'date', column: 'day' },
      { field: 'item', column: 'what' },
      { field: 'quantity', column: 'count' },
      { field: 'rate', column: 'price' },
      ...constants({ tax: '', receivableAccount: accountName('131') }),
    ],
  });
  await run('create_account', {
    name: 'Bank T',
    parentAccount: accountName('1121'),
    isGroup: false,
    accountNumber: '1121-77',
    currency: 'VND',
  });
  t.end();
});

let no = 0;
for (const [label, w] of Object.entries(WAYS))
  test(`${label}: asked, answered with the same key, and silent`, async (t) => {
    for (const [sign, amount] of [
      [',', 500000],
      ['.', 500],
    ] as const) {
      const input = w.file('500.000', ++no);
      const before = await count(w.table);
      const calls = await count('AgentToolCall');
      const k = key();
      for (const dryRun of [true, false]) {
        const e = await refused(w.tool, { ...input, dryRun }, k);
        t.equal(e.code, 'VALIDATION_ERROR');
        for (const part of ['"500.000" is 500000 or 500', 'line ', 'ask'])
          t.ok(e.message.includes(part), `${label}: says ${part}`);
      }
      t.equal(await count(w.table), before, 'nothing made');
      t.equal(await count('AgentToolCall'), calls, 'nor recorded');

      const dry = await run(w.tool, {
        ...answerOf(w, input, sign),
        dryRun: true,
      });
      const read = (dry.amountsRead as Any[]).find(
        (x) => !['count', 'vat'].includes(x.column as string)
      );
      t.equal(read.examples[0].written, '500.000');
      t.equal(Number(read.examples[0].read), amount, 'the preview shows it');
      t.equal(Number(read.largest), amount);
      if (dry.lines) t.equal(Number(dry.lines[0].amount), amount, 'its line');
      t.equal(await count(w.table), before, 'a preview makes nothing');

      const done = await run(w.tool, answerOf(w, input, sign), k);
      t.equal(await w.saved(done), amount, `${label}: "${sign}", ${amount}`);
      t.deepEqual(done.amountsRead, dry.amountsRead, 'and so does the result');
      const again = await run(w.tool, answerOf(w, input, sign), k);
      t.deepEqual(again, done, 'the same call again is answered');
      t.equal(await count(w.table), before + 1, 'and made once');
    }
    const plain = await run(w.tool, w.file('700000', ++no));
    t.equal(await w.saved(plain), 700000, 'plain digits aren’t asked about');
  });

test('opening balances: asked and answered', async (t) => {
  const file = (a: string, period = '') =>
    `1111,Cash,,,"${period}",,"${a}",\n4111,Capital,,,,"${period}",,"${a}"\n`;
  const input = { date: '2026-01-01', content: file('500.000') };
  const tool = 'import_opening_balances';
  const k = key();
  const e = await refused(tool, input, k);
  t.ok(e.message.includes('"500.000" is 500000 or 500'), e.message);
  const other = { ...input, content: file('700000', '500.000'), dryRun: true };
  t.equal((await run(tool, other)).debitTotal, '700000.00', 'not its column');
  const out = await run(tool, { ...input, decimalSeparator: ',' }, k);
  t.equal(out.debitTotal, '500000.00');
  t.equal(out.amountsRead[0].sum, '500000');
});

test('what was chosen or shown isn’t asked again', async (t) => {
  await run('set_csv_mapping', {
    name: 'sales, comma',
    documentType: 'SalesInvoice',
    delimiter: ';',
    decimalSeparator: ',',
    fields: [
      { field: 'party', column: 'who' },
      { field: 'date', column: 'day' },
      { field: 'item', column: 'what' },
      { field: 'quantity', column: 'count' },
      { field: 'rate', column: 'price' },
      { field: 'tax', constant: '' },
      { field: 'receivableAccount', constant: accountName('131') },
    ],
  });
  const lines = (rows: string[]) =>
    ['no;who;day;what;count;price', ...rows].join('\n');
  const chosen = await run('import_csv', {
    mapping: 'sales, comma',
    content: lines(['C1;Buyer;2026-03-03;Hour;1;500.000']),
  });
  t.equal(
    await first('SalesInvoice', chosen.documents[0].name as string, 'netTotal'),
    500000,
    'a saved comma is a choice'
  );
  const shown = await run('import_csv', {
    mapping: 'sales',
    content: lines([
      'D1;Buyer;2026-03-03;Hour;1;500.000',
      'D2;Buyer;2026-03-03;Hour;1;31417.000',
    ]),
  });
  t.equal(
    await first('SalesInvoice', shown.documents[0].name as string, 'netTotal'),
    500,
    'three decimals in every cell'
  );
  const many = await refused('import_csv', {
    mapping: 'sales',
    content: lines(
      Array.from({ length: 7 }, (_, i) => `E${i};Buyer;2026-03-03;Hour;1.500;9`)
    ),
  });
  t.ok(many.message.includes('and 2 more like these'), many.message);
  t.ok(many.message.includes('"1.500" is 1500 or 1.5'));
});

test('a bank account in dinars, and a file that was imported before', async (t) => {
  await run('create_account', {
    name: 'Bank KWD',
    parentAccount: accountName('1122'),
    isGroup: false,
    accountNumber: '1122-78',
    currency: 'KWD',
  });
  const w = WAYS['bank lines'];
  const dinars = { ...w.file('12.345', ++no), account: 'Bank KWD' };
  const out = await run(w.tool, { ...dinars, dryRun: true });
  t.equal(Number(out.lines[0].amount), 12.345, 'by the account’s currency');

  const two = await run(w.tool, {
    account: 'Bank T',
    content:
      'day;in;out;text\n2026-03-04;1.500.000;;A\n2026-03-04;;500.000;B\n2026-03-04;250.000;;C\n',
    mapping: {
      date: 'day',
      moneyIn: 'in',
      moneyOut: 'out',
      description: 'text',
      delimiter: ';',
      decimalSeparator: ',',
    },
    dryRun: true,
  });
  t.deepEqual(
    (two.amountsRead as Any[]).map((x) =>
      [x.column, x.cells, x.sum, x.smallest, x.largest].join(' ')
    ),
    ['moneyIn 2 1750000 250000 1500000', 'moneyOut 1 500000 500000 500000'],
    'money in and money out apart'
  );

  const j = WAYS.journal;
  const input = j.file('12.500', ++no);
  const before = await count(j.table);
  await run(j.tool, answerOf(j, input, '.'));
  await refused(j.tool, input);
  const again = await run(j.tool, answerOf(j, input, '.'));
  t.deepEqual([again.created, again.existing], [0, 1], 'found again');
  t.equal(await count(j.table), before + 1);
});

closeTestFyo(fyo, __filename);
