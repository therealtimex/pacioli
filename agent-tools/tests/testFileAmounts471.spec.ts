/**
 * Issue 471, files: 500.000 is asked about before an import, unless the file
 * itself shows what its dot means. All names and figures are made up.
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parseAmount as parseBankFileAmount } from 'models/bank/csv';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { parseBankAmount } from '../imports/bankLayouts';
import {
  CSV_FIELDS,
  CsvDocumentType,
  amountCells,
  constantIssues,
  otherSign,
  parseAmount,
  readAmount,
} from '../imports/csvImport';
import {
  DecimalSign,
  FileCell,
  rateIssues,
  readInTwoWays,
  twoWayCells,
} from '../imports/fileAmounts';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { AGENT_TOOLS } from '../registry';
import { importCsvTool } from '../tools/csvImport';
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
    ['a dollar in yen', ['155.250'], 'rate', 0, []],
    ['commas for thousands', ['500,000'], 'money', 0, []],
    ['commas, shown', ['12,500', '1,234,500'], 'number', 0, []],
    ['commas, by the dot', ['12,500', '1.5'], 'number', 0, []],
    ['commas in dollars', ['12,500', '1500'], 'money', 2, []],
    ['dinars, commas shown', ['12,500', '1,250.500'], 'money', 3, []],
    ['dinars, by the dot', ['12,500', '1850.250'], 'money', 3, []],
    ['rates, commas shown', ['1,085', '1,250.50'], 'rate', 2, []],
    ['đồng for a dollar, comma', ['25,432'], 'dong', 2, []],
    ['three in full', ['1234.560', '500.000'], 'money', 2, []],
    // Asked.
    ['nothing shows it', ['500.000', '12'], 'money', 0, ['500.000']],
    ['dollars', ['1.234'], 'money', 2, ['1.234']],
    ['signs', ['-500.000'], 'money', 0, ['-500.000']],
    ['brackets', ['(500.000)'], 'money', 0, ['(500.000)']],
    ['its currency', ['VND 500.000'], 'money', 0, ['VND 500.000']],
    ['kilos', ['1.500'], 'number', 2, ['1.500']],
    ['kilos, comma', ['12,500'], 'number', 2, ['12,500']],
    ['a rate in đồng', ['25.432'], 'dong', 0, ['25.432']],
    ['đồng for a dollar', ['25.432', '25432.5'], 'dong', 2, ['25.432']],
    ['one typed', ['12.5', '1234.567', '500.000'], 'money', 2, ['500.000']],
    ['small ones', ['0.125', '2.5', '500.000'], 'money', 0, ['500.000']],
    ['typed in two ways', ['500.000', '1500000'], 'money', 0, ['500.000']],
    ['the same, dollars', ['500.000', '1500000'], 'money', 2, ['500.000']],
    ['đồng, no zeros', ['12.345', '1500000'], 'money', 0, ['12.345']],
    ['no needless zeros', ['500.000', '12.5'], 'money', 0, ['500.000']],
    ['dots for thousands', ['12.345', '1.500.000'], 'money', 0, ['12.345']],
    ['a comma decimal', ['12.345', '1.234,50'], 'money', 2, ['12.345']],
    ['dinars, dots', ['12.345', '1.500.000'], 'money', 3, ['12.345']],
    ['dinars, comma', ['12,500', '850,000'], 'money', 3, ['12,500', '850,000']],
    ['and plain', ['12,500', '1500'], 'money', 3, ['12,500']],
    ['francs for a euro', ['655,957'], 'rate', 0, ['655,957']],
    ['yen in đồng', ['25,432', '165,432'], 'dong', 0, ['165,432']],
    ['a rate, comma', ['1,085'], 'rate', 2, ['1,085']],
    ['beside a sheet’s', ['1,085', '1.0855'], 'rate', 2, ['1,085']],
    ['a sheet, one typed', ['1234.567', '500.000'], 'money', 2, ['500.000']],
    ['both', ['0.500', '500.000', '1.500.000'], 'money', 0, ['500.000']],
  ];
  for (const [label, texts, of, decimals, asked] of rows)
    t.deepEqual(open(texts, of, decimals), asked, label);
  const two = (price: string[], amount: string[], of: FileCell['of']) =>
    twoWayCells(
      [
        ...price.map((text, i) => ({ line: i, column: 'price', text, of })),
        ...amount.map((text, i) => ({
          line: i,
          column: 'amount',
          text,
          of: 'money' as const,
        })),
      ],
      2
    ).map((c) => c.text);
  const shown = ['500.000', '31417.000'];
  t.deepEqual(two(shown, ['1234.50'], 'money'), [], 'two decimals beside it');
  t.deepEqual(two(['500.000'], ['31417.000'], 'money'), [], 'another column');
  for (const amount of ['12.50', '1500', '31417.000'])
    t.deepEqual(two(['25.432'], [amount], 'dong'), ['25.432'], `and ${amount}`);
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

test('the sign of the amounts doesn’t make another rate', (t) => {
  const rate = (
    sign: DecimalSign,
    texts: string[],
    of: FileCell['of'] = 'rate'
  ) =>
    rateIssues(
      texts.map((text, i) => ({ line: i + 2, column: 'rate', text, of })),
      sign
    ).map((x) => x.message);
  for (const [sign, text, of, says] of [
    [
      ',',
      '1.085',
      'rate',
      'is 1085, which is hardly ever right in these books. Nothing was imported or recorded. If it is 1.085, have it written as 1,085 in the file; if it is 1085, without the dot',
    ],
    [
      '.',
      '1,085',
      'rate',
      'is 1085, which is hardly ever right in these books. Nothing was imported or recorded. If it is 1.085, have it written as 1.085 in the file; if it is 1085, without the comma',
    ],
    [
      '.',
      '25.432',
      'dong',
      'is 25.432, which is hardly ever right in these books. Nothing was imported or recorded. If it is 25.432, have it written as 25.4320 in the file; if it is 25432, without the dot',
    ],
    [
      ',',
      '25,432',
      'dong',
      'is 25.432, which is hardly ever right in these books. Nothing was imported or recorded. If it is 25.432, have it written as 25,4320 in the file; if it is 25432, without the comma',
    ],
  ] as [DecimalSign, string, FileCell['of'], string][]) {
    const [message] = rate(sign, [text], of);
    t.equal(
      message,
      `line 2, rate: with "${sign}" as the decimal sign the exchange rate "${text}" ${says}`
    );
    // What it says to write is taken.
    for (const way of says.match(/(?<=written as )\S+|(?<=if it is )\d+/g)!)
      t.deepEqual(rate(sign, [way], of), [], way);
  }
  for (const text of ['1,085', '1085', '1.5', '1.085,25'])
    t.deepEqual(rate(',', [text]), [], text);
  for (const text of ['1.085', '1085', '1.5', '1,085.25'])
    t.deepEqual(rate('.', [text]), [], text);
  t.deepEqual(rate('.', ['1,085', '1,250.50']), [], 'the rates show it');
  t.deepEqual(rate(',', ['25.432'], 'dong'), [], 'đồng');
  t.deepEqual(rate('.', ['25,432'], 'dong'), [], 'đồng, comma');
  t.deepEqual(rate('.', ['165.432'], 'dong'), [], 'yen in đồng');
  t.equal(rate('.', ['165,432'], 'dong').length, 1, 'yen, comma');
  t.deepEqual(rate(',', ['1.085'], 'money'), [], 'an amount');
  const many = rate('.', Array.from({ length: 7 }, () => '1,085') as string[]);
  t.deepEqual([many.length, many[5]], [6, 'and 2 more like these']);
  t.end();
});

/** Readers whose files are asked about: as they read without an answer, and with one. */
const READERS: Record<
  string,
  (v: string, sign?: DecimalSign) => string | null
> = {
  import_csv: (v, sign = '.') => parseAmount(v, sign),
  'journal, balances, VAT lists': readAmount,
  'bank file': (v, sign) => {
    try {
      return parseBankFileAmount(v, sign);
    } catch {
      return null;
    }
  },
};

test('every text that a reader takes in two ways is known to the rule', (t) => {
  const figures = `500.000 500,000 12.345 12,345 1.234 1,234 0.500 0,500
    1.500.000 1,500,000 1.500,000 1,500.000 31417.000 31417,000 500.00 500,00
    1'500,000 1'500.000 1500 1500.000 000.500 01.500 500.0000 1,500'000`.split(
    /\s+/
  );
  for (const space of [' ', '\u00a0', '\u202f'])
    for (const v of ['1 250,500', '1 250.500', '1 234 500,000', '1,500 000'])
      figures.push(v.replace(/ /g, space));
  const around = [
    ...['', '-', '+', '- ', '\u2212', 'VND ', 'USD -', '$', '-€ '].map((x) => [
      x,
      '',
    ]),
    ...['-', ' VND', 'đ', ' ₫', '$', ' €'].map((x) => ['', x]),
    ['(', ')'],
    ['-', ' VND'],
  ];
  for (const [name, read] of Object.entries(READERS)) {
    let both = 0;
    const unknown: string[] = [];
    for (const figure of figures)
      for (const [before, after] of around) {
        const text = before + figure + after;
        const now = read(text);
        if (now === null) continue;
        const values = [now, read(text, '.'), read(text, ',')].flatMap((v) =>
          v === null ? [] : [Number(v)]
        );
        if (new Set(values).size < 2) continue;
        both++;
        const sign = values[0] < 0 ? -1 : 1;
        const want = [Math.max, Math.min].map(
          (of) => sign * of(...values.map(Math.abs))
        );
        for (const [of, decimals] of [
          ['money', 0],
          ['money', 2],
          ['money', 3],
          ['number', 0],
          ['rate', 2],
          ['dong', 2],
        ] as [FileCell['of'], number][]) {
          const [cell] = readInTwoWays(
            [{ line: 2, column: 'x', text, of }],
            decimals
          );
          const has = cell && [cell.whole, cell.decimal].map(Number);
          if (String(has) !== String(want))
            unknown.push(`${of} ${text}: ${String(has)}, not ${String(want)}`);
        }
      }
    t.ok(both > 5, `${name}: ${both} texts`);
    t.deepEqual(unknown, [], `${name}: each is known`);
  }
  t.end();
});

test('every amount and quantity of a mapped file is looked at', (t) => {
  let fields = 0;
  for (const documentType of Object.keys(CSV_FIELDS) as CsvDocumentType[])
    for (const [field, { type }] of Object.entries(CSV_FIELDS[documentType])) {
      const cells = amountCells(
        {
          name: 'm',
          documentType,
          delimiter: ',',
          dateFormat: 'YYYY-MM-DD',
          decimalSeparator: '.',
          fields: [{ field, column: 'x' }],
        },
        [{ line: 2, cells: { x: '500.000' } }] as Any,
        'VND'
      );
      const isAmount = type === 'money' || type === 'quantity';
      if (isAmount) fields++;
      t.equal(cells.length, isAmount ? 1 : 0, `${documentType}.${field}`);
    }
  t.equal(fields, 9, 'amounts and quantities');
  t.end();
});

/** What a call may send as a whole file: a text of 100,000 characters or more. */
function bigTexts(schema: Any, at = ''): string[] {
  if (!schema || typeof schema !== 'object') return [];
  if (schema.type === 'string' && (schema.maxLength ?? 0) >= 100_000)
    return [at];
  return Object.entries(schema).flatMap(([k, v]) => bigTexts(v, `${at}/${k}`));
}

test('every tool that takes a file asks, or stands here with its reason', (t) => {
  const notAsked: Record<string, string> = {
    import_payroll_run:
      'asked about by typedAmounts.ts, as its sheet is private',
    import_chart_from_trial_balance: 'makes accounts, and keeps no amounts',
    compare_old_trial_balance: 'imports nothing: a known limit',
    // Photos and papers, kept as they are and not read.
    attach_source: 'kept',
    create_draft_expense_claim: 'kept',
    record_question_reply: 'kept',
  };
  const files = Object.values(AGENT_TOOLS).filter(
    (tool) => bigTexts((tool.input as Any).schema()).length
  );
  const silent = files.filter((tool) => !(tool as Any).askFirst);
  t.deepEqual(
    silent.map((tool) => tool.name).sort(),
    Object.keys(notAsked).sort(),
    'not asked'
  );
  t.deepEqual(
    files
      .filter((tool) => (tool as Any).askFirst)
      .map((tool) => tool.name)
      .sort(),
    [
      'import_bank_statement',
      'import_csv',
      'import_journal',
      'import_opening_balances',
      'import_purchase_invoices',
      'import_sales_invoices',
    ]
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
            `2026-01-05,PC${no},2026-01-05,,Paper,v,1,${i},${x},${y},"${dr}","${cr}"`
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
          `,"${a}",0.1,${
            {
              '500.000': '50.000',
              '500,000': '50000',
              '1.500.000': '150000',
              '1,500,000': '150000',
              '12,500.50': '1250',
            }[a] ?? '70000'
          },`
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
        for (const part of [
          '"500.000" is 500000 or 500',
          'line ',
          'ask',
          'typed as text',
          'a key of its own',
        ])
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

  // What the answer would change besides, without a refusal.
  const also = 'With "," these would change too';
  const sheet = async (...cells: string[]) => {
    const e = await refused('import_csv', {
      mapping: 'sales',
      content: lines(cells.map((c, i) => `F${i};Buyer;2026-03-03;Hour;${c}`)),
    });
    return e.message;
  };
  const kilos = await sheet('1.234;500.000', '1500;9');
  t.ok(kilos.includes('line 2, price: "500.000" is 500000 or 500. With'));
  t.ok(
    kilos.includes(
      `${also}, though they aren't in doubt by themselves: line 2, count: "1.234" would be 1234, not 1.234. Nothing`
    ),
    kilos
  );
  t.notOk((await sheet('1;500.000', '1500;9')).includes(also), 'none');
  const comma = await sheet('12,500;500,000');
  t.ok(comma.includes('count: "12,500" is 12500 or 12.5'), comma);
  t.ok(comma.includes('price: "500,000" would be 500, not 500000'), comma);
  const dated = await sheet(
    ...Array.from({ length: 7 }, () => '1.234;500.000'),
    '1500;9'
  );
  t.equal(dated.split('and 2 more like these').length, 3, 'five of each');
});

const itemMapping = (name: string, delimiter: string) =>
  run('set_csv_mapping', {
    name,
    documentType: 'Item',
    delimiter,
    fields: [
      { field: 'name', column: 'name' },
      { field: 'rate', column: 'price' },
      { field: 'for', constant: 'Both' },
      { field: 'itemType', constant: 'Service' },
      { field: 'tax', constant: '' },
      { field: 'incomeAccount', constant: accountName('5113-05') },
      { field: 'expenseAccount', constant: accountName('64227') },
    ],
  });

/** A workbook with these files, not compressed. */
function workbook(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt32LE(Buffer.byteLength(text), 20);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    const part = Buffer.concat([local, Buffer.from(name + text)]);
    parts.push(part);
    list.push(entry, Buffer.from(name));
    at += part.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...list, end]);
}

test('a converted sheet: what ends in 0 was typed as text', async (t) => {
  const text = (v: string) => `<c t="inlineStr"><is><t>${v}</t></is></c>`;
  const row = (name: string, price: string) =>
    `<row>${text(name)}${price}</row>`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-471-'));
  const file = path.join(dir, 'prices.xlsx');
  fs.writeFileSync(
    file,
    workbook({
      'xl/workbook.xml': '<workbook><sheet name="A" r:id="r1"/></workbook>',
      'xl/_rels/workbook.xml.rels':
        '<Relationship Id="r1" Target="sheet1.xml"/>',
      'xl/sheet1.xml': [
        row('name', text('price')),
        row('Number, whole', '<c><v>500000.000</v></c>'),
        row('Number', '<c><v>12.5</v></c>'),
        row('Typed', text('500.000')),
      ].join(''),
    })
  );
  const content = execFileSync(
    'node',
    [path.join(__dirname, '..', 'xlsx-csv.mjs'), file],
    { encoding: 'utf8' }
  );
  fs.rmSync(dir, { recursive: true });
  t.ok(/,500000\r?\n/.test(content), content);
  await itemMapping('sheet', ',');
  const e = await refused('import_csv', { mapping: 'sheet', content });
  t.ok(e.message.includes('line 4, price: "500.000" is 500000 or 500'));
  t.notOk(e.message.includes('line 3'), 'only the typed one');
  t.ok(e.message.includes('was typed as text'), e.message);
});

const settings = () => fyo.singles.SystemSettings as Any;
/** As in books in another currency. */
async function inBooksIn<T>(currency: string, work: () => Promise<T>) {
  const was = settings().currency;
  settings().currency = currency;
  try {
    return await work();
  } finally {
    settings().currency = was;
  }
}
const rates = (column: string) =>
  run('set_csv_mapping', {
    name: 'rates',
    documentType: 'SalesInvoice',
    delimiter: ';',
    fields: [
      { field: 'party', column: 'who' },
      { field: 'date', column: 'day' },
      { field: 'item', column: 'what' },
      { field: 'quantity', constant: '1' },
      { field: 'tax', constant: '' },
      { field: 'rate', column: 'price' },
      { field: column, column: 'fx' },
      { field: 'receivableAccount', constant: accountName('131') },
    ],
  });
const fxFile = (rows: string[], who = 'Buyer') =>
  [
    'who;day;what;price;fx',
    ...rows.map((x) => `${who};2026-03-02;Hour;${x}`),
  ].join('\n');
const askRates = async (currency: string, rows: string[], sign?: DecimalSign) =>
  (
    await inBooksIn(currency, () =>
      importCsvTool.askFirst!({ fyo } as Any, {
        mapping: 'rates',
        content: fxFile(rows),
        decimalSeparator: sign,
      })
    )
  ).map((x) => x.message);

test('exchange rates: asked, and refused where the sign makes another', async (t) => {
  for (const [column, currency, rows, sign, says] of [
    ['exchangeRate', 'USD', ['1.234,50;1.085'], ',', '"1.085" is 1085'],
    ['exchangeRate', 'USD', ['1.234,50;1.085'], '.', null],
    ['exchangeRate', 'VND', ['1.234,50;25.432'], ',', null],
    // 1,085 was 1085, a thousand times the invoice.
    ...['EUR', 'USD', 'KWD'].flatMap((c) => [
      ['exchangeRate', c, ['1500;1,085'], , '"1,085" is 1085 or 1.085'],
      ['exchangeRate', c, ['1500;1,085'], ',', null],
      ['exchangeRate', c, ['1500;1,085', '9;1.0855'], , '"1,085" is 1085 or'],
      ['exchangeRate', c, ['12.50;1,085'], '.', '"1,085" is 1085, which is'],
    ]),
    // A dollar in rupiah is right as it is, and in đồng.
    ['exchangeRate', 'IDR', ['12.50;16,250'], '.', null],
    ['exchangeRate', 'IDR', ['12.50;16,250'], , null],
    ['exchangeRate', 'IDR', ['1500;16.250'], , '"16.250" is 16250 or 16.25'],
    // Books without decimals: a euro in francs, a dollar in yen and in pesos.
    [
      'exchangeRate',
      'XOF',
      ['1500;655,957'],
      ,
      '"655,957" is 655957 or 655.957',
    ],
    ['exchangeRate', 'XOF', ['1500;655,957'], ',', null],
    [
      'exchangeRate',
      'JPY',
      ['1,500;155,250'],
      '.',
      '"155,250" is 155250, which',
    ],
    ['exchangeRate', 'JPY', ['1,500;155.250'], , null],
    ['exchangeRate', 'CLP', ['1500;1.085'], , '"1.085" is 1085 or 1.085'],
    // 25.432 was a thousandth of a dollar.
    ['exchangeRate', 'VND', ['9;24554.5', '9;25.432'], , '"25.432" is 25432'],
    ['exchangeRate', 'VND', ['12.50;25.432'], '.', '"25.432" is 25.432, which'],
    ['vndRate', 'USD', ['12.50;25.432'], , '"25.432" is 25432 or 25.432'],
    ['vndRate', 'USD', ['12.50;25.432'], ',', null],
    ['vndRate', 'USD', ['12.50;25.432'], '.', '"25.432" is 25.432, which is'],
    ['vndRate', 'USD', ['1.234,50;25,432'], ',', '"25,432" is 25.432, which'],
  ] as [string, string, string[], DecimalSign?, (string | null)?][]) {
    await rates(column);
    const issues = await askRates(currency, rows, sign);
    const label = `${column} in ${currency}, ${rows.join(' ')}, ${String(
      sign
    )}`;
    if (!says) t.deepEqual(issues, [], `${label}: silent`);
    else {
      t.equal(issues.length, 1, label);
      t.ok(issues[0]?.includes(says), `${label}: ${issues[0]}`);
      t.ok(
        sign || issues[0]?.includes('exchange rate that it would make'),
        'the question says what becomes of a rate'
      );
    }
  }
  t.notOk(
    (
      await refused('import_csv', WAYS['item prices'].file('500.000', ++no))
    ).message.includes('exchange rate'),
    'nothing of rates where there are none'
  );
});

test('a typed rate in a sheet: corrected, and the invoice is right', async (t) => {
  await rates('exchangeRate');
  await run('create_party', { name: 'Abroad', role: 'Both', currency: 'USD' });
  const before = await count('SalesInvoice');
  const k = key();
  const input = (typed: string) => ({
    mapping: 'rates',
    content: fxFile(['150;24554.5', `151;${typed}`], 'Abroad'),
  });
  const e = await refused('import_csv', input('25.432'), k);
  t.ok(e.message.includes('line 3, fx: "25.432" is 25432 or 25.432'));
  const wrong = { ...input('25.432'), decimalSeparator: '.' };
  t.ok((await refused('import_csv', wrong, k)).message.includes('line 3, fx'));
  t.equal(await count('SalesInvoice'), before, 'nothing made');
  const done = await run('import_csv', input('25432'), k);
  const rate = await first(
    'SalesInvoice',
    done.documents[1].name as string,
    'exchangeRate'
  );
  t.equal(rate, 25432);
});

test('dinars with a comma: asked, answered with the same key', async (t) => {
  const bank = WAYS['bank lines'];
  await run('create_account', {
    name: 'Bank TND',
    parentAccount: accountName('1122'),
    isGroup: false,
    accountNumber: '1122-79',
    currency: 'TND',
  });
  for (const [written, small, large] of [
    ['12,500', 12.5, 12500],
    ['850,000', 850, 850000],
  ] as const)
    for (const [sign, value] of [
      [',', small],
      ['.', large],
    ] as const) {
      const says = `"${written}" is ${large} or ${small}`;
      const k = key();
      const line = { ...bank.file(written, ++no), account: 'Bank TND' };
      t.ok((await refused(bank.tool, line, k)).message.includes(says), says);
      const lines = await run(bank.tool, answerOf(bank, line, sign), k);
      t.equal(
        await first(
          'BankStatementLine',
          lines.createdLines[0] as string,
          'foreignAmount'
        ),
        value,
        `bank line, "${sign}"`
      );
      await inBooksIn('TND', async () => {
        const prices = WAYS['item prices'];
        const input = prices.file(written, ++no);
        const key2 = key();
        t.ok(
          (await refused(prices.tool, input, key2)).message.includes(says),
          says
        );
        const made = await run(
          prices.tool,
          answerOf(prices, input, sign),
          key2
        );
        t.equal(await prices.saved(made), value, `price, "${sign}"`);
        const [issue] = await importCsvTool.askFirst!({ fyo } as Any, {
          ...WAYS.invoices.file(written, ++no),
        });
        t.ok(issue?.message.includes(says), 'invoices');
      });
    }
  const shown = {
    ...bank.file('12,500', ++no),
    account: 'Bank TND',
    dryRun: true,
  };
  shown.content += '2026-03-02;1,250.500;Shown\n';
  t.equal(Number((await run(bank.tool, shown)).lines[0].amount), 12500);
});

test('a space for thousands and a comma for decimals', async (t) => {
  for (const space of [' ', '\u00a0', '\u202f']) {
    const w = WAYS['bank lines'];
    const input = w.file(`1${space}250,500`, ++no);
    const before = await count(w.table);
    const k = key();
    const e = await refused(w.tool, input, k);
    t.ok(e.message.includes('change the decimal separator'), e.message);
    t.equal(await count(w.table), before, 'nothing made');
    const dry = { ...answerOf(w, input, ','), dryRun: true };
    t.equal(Number((await run(w.tool, dry)).lines[0].amount), 1250.5);
  }
  t.throws(() => parseBankFileAmount('1 250.500', ','), /decimal separator/);
  t.equal(parseBankFileAmount('1 250.500', '.'), '1250.500');
  t.equal(
    parseBankFileAmount('1\u00a0234 500.25', '.'),
    '1234500.25',
    'spaces'
  );
  t.end();
});

test('a constant of a mapping is asked about', async (t) => {
  const mapping = (field: string, constant: string, sign?: DecimalSign) => ({
    name: 'constants',
    documentType: 'SalesInvoice',
    delimiter: ';',
    decimalSeparator: sign,
    fields: [
      { field: 'party', column: 'who' },
      { field: 'date', column: 'day' },
      { field: 'item', column: 'what' },
      { field: 'quantity', constant: '1' },
      { field: 'tax', constant: '' },
      ...[{ field, constant }].filter((x) => x.field !== 'quantity'),
    ].map((x) => (x.field === field ? { field, constant } : x)),
  });
  const k = key();
  const e = await refused(
    'set_csv_mapping',
    mapping('exchangeRate', '25.432'),
    k
  );
  t.ok(
    e.message.includes(
      '"25.432" for exchangeRate can mean 25432 or 25.432, and isn\'t guessed: it goes into every document. Send "25432", or "25.4320" if 25.432 is meant.'
    ),
    e.message
  );
  const set = await run('set_csv_mapping', mapping('exchangeRate', '25432'), k);
  t.ok(set.changed, 'the same key');

  // One that an older version saved.
  const filters = { name: 'constants' };
  const [{ definition }] = (await fyo.db.getAllRaw('CsvImportMapping', {
    fields: ['definition'],
    filters,
  })) as { definition: string }[];
  const save = (text: string) =>
    fyo.db.update('CsvImportMapping', { ...filters, definition: text });
  const before = await count('SalesInvoice');
  await save(definition.replace('"25432"', '"25.432"'));
  const input = {
    mapping: 'constants',
    content: 'who;day;what\nAbroad;2026-03-02;Hour\n',
  };
  const key3 = key();
  for (const decimalSeparator of [undefined, '.', ','] as const) {
    const old = await refused(
      'import_csv',
      { ...input, decimalSeparator },
      key3
    );
    t.ok(
      old.message.includes(
        'In the saved mapping "constants", "25.432" for exchangeRate can mean 25432 or 25.432'
      ) && old.message.includes('again with set_csv_mapping first'),
      old.message
    );
  }
  t.equal(await count('SalesInvoice'), before, 'nothing made');
  await save(definition);
  t.deepEqual(
    await importCsvTool.askFirst!({ fyo } as Any, input),
    [],
    'saved again, it is taken'
  );
  for (const [field, text, sign, currency, decimals, send] of [
    ['rate', '500.000', '.', 'VND', 0, ['500000', '500']],
    ['rate', '-1.234', '.', 'USD', 2, ['-1234', '-1.2340']],
    ['rate', '12,500', ',', 'VND', 0, ['12500', '12,5']],
    ['quantity', '1,234', ',', 'VND', 0, ['1234', '1,2340']],
    ['exchangeRate', '1,085', '.', 'EUR', 2, ['1085', '1.0850']],
    ['exchangeRate', '1.085', ',', 'EUR', 2, ['1085', '1,0850']],
    ['exchangeRate', '16.250', '.', 'IDR', 2, ['16250', '16.25']],
    ['vndRate', '25.432', '.', 'USD', 2, ['25432', '25.4320']],
    ['rate', '12,500', '.', 'TND', 3, ['12500', '12.5']],
    ['exchangeRate', '1.085', '.', 'EUR', 2, null],
    ['exchangeRate', '155.250', '.', 'JPY', 0, null],
    ['exchangeRate', '1,085', ',', 'EUR', 2, null],
    ['rate', '12.345', '.', 'KWD', 3, null],
    ['rate', '500000', '.', 'VND', 0, null],
    ['rate', '1.500.000', ',', 'VND', 0, null],
    ['invoice', '500.000', '.', 'VND', 0, null],
  ] as [string, string, DecimalSign, string, number, string[] | null][]) {
    const issues = constantIssues(
      { ...mapping(field, text, sign), dateFormat: 'YYYY-MM-DD' } as Any,
      currency,
      decimals
    );
    const label = `${field} ${text}, "${sign}", ${currency}`;
    t.deepEqual(
      issues
        .flatMap((x) => [...x.message.matchAll(/(?<=(?:Send|or) )"(.*?)"/g)])
        .map((x) => x[1]),
      send ?? [],
      label
    );
    // What it says to send is taken, with that value.
    for (const way of send ?? [])
      t.deepEqual(
        constantIssues(
          { ...mapping(field, way, sign), dateFormat: 'YYYY-MM-DD' } as Any,
          currency,
          decimals
        ),
        [],
        `${way} is taken`
      );
    if (send)
      t.equal(
        Number(parseAmount(send[0], sign)) / Number(parseAmount(send[1], sign)),
        1000,
        'a thousand times'
      );
  }
});

test('a call that is done is answered, whatever the mapping is now', async (t) => {
  const w = WAYS['item prices'];
  // Read with commas, its second line is wider than the first.
  const { content } = w.file('900000', ++no);
  const input = { mapping: 'moves', content: content.replace(' ', ', ') };
  await itemMapping('moves', ';');
  const k = key();
  const done = await run(w.tool, input, k);
  await itemMapping('moves', ',');
  const calls = await count('AgentToolCall');
  t.ok(await refused(w.tool, input), 'a new call can’t read the file');
  t.equal(await count('AgentToolCall'), calls, 'which is found while asking');
  t.deepEqual(await run(w.tool, input, k), done, 'the same call is answered');
});

test('one answer is kept for a mark, three digits and a column', (t) => {
  const asked = (of: 'money' | 'number', texts: [string, string][]) =>
    twoWayCells(
      texts.map(([column, text], i) => ({ line: i + 2, column, text, of })),
      2
    ).map((c) => `${c.column} ${c.text}`);
  for (const [of, texts, open] of [
    // a shows two decimals as well, b three everywhere.
    [
      'money',
      ['a 12.5', 'b 1234.560', 'b 500.000', 'a 500.000'],
      ['a 500.000'],
    ],
    // Nothing ends in 0 in b: a sheet, where 500.000 was typed.
    [
      'money',
      ['a 12.5', 'b 1234.567', 'b 500.000', 'a 500.000'],
      ['a 500.000', 'b 500.000'],
    ],
    // A number cell never ends in 0, beside one written out in full.
    ['money', ['a 1500', 'a 12.345', 'a 12.500'], ['a 12.500']],
    ['number', ['a 1500', 'a 1.234', 'a 12,345'], ['a 12,345']],
  ] as ['money' | 'number', string[], string[]][])
    for (const list of [texts, [...texts].reverse()])
      t.deepEqual(
        asked(
          of,
          list.map((x) => x.split(' ') as [string, string])
        ).sort(),
        open,
        list.join(', ')
      );
  t.end();
});

test('a big file is looked through quickly', (t) => {
  // Each cell went through all the others: ten seconds and more.
  const column = (texts: string[]) =>
    Array.from({ length: 20000 }, (_, i) => ({
      line: i + 2,
      column: 'amount',
      text: texts[i] ?? '500.000',
      of: 'money' as const,
    }));
  for (const [texts, asked] of [
    [[], 20000],
    [['31417.000'], 0],
  ] as [string[], number][]) {
    const start = Date.now();
    t.equal(twoWayCells(column(texts), 2).length, asked);
    const took = Date.now() - start;
    t.ok(took < 2000, `${took} ms`);
  }
  t.end();
});

test('not a number without a sign: what each sign makes of it', async (t) => {
  for (const label of ['VAT list', 'journal']) {
    const w = WAYS[label];
    for (const [cell, says, sign, value] of [
      ['1.500.000', ' is 1500000 with decimalSeparator ","', ',', 1500000],
      [
        '500,000',
        ' is 500000 with decimalSeparator "." or 500 with ","',
        '.',
        500000,
      ],
      ['1,500,000', ' is 1500000 with decimalSeparator "."', '.', 1500000],
      ['12,500.50', ' is 12500.5 with decimalSeparator "."', '.', 12501],
    ] as const) {
      const input = w.file(cell, ++no);
      let said = '';
      try {
        said = JSON.stringify(await run(w.tool, input)).replace(/\\"/g, '"');
      } catch (e) {
        said = (e as Error).message;
      }
      t.ok(said.includes(`is not a number: "${cell}"${says}`), said);
      t.equal(said.includes(' or 500 with'), cell === '500,000');
      t.ok(said.includes('a new idempotencyKey'));
      const out = await run(w.tool, answerOf(w, input, sign));
      if (out.drafts.length)
        t.equal(await w.saved(out), value, `${label}: ${cell}, and it works`);
      else
        t.deepEqual(
          out.refused.map((x: Any) => [x.reason, x.net]),
          [['amount-fraction', '12500.5']],
          'read right, but a list in đồng has no decimals'
        );
    }
  }
  t.equal(otherSign(['', 'x']), '');
  t.ok(
    otherSign(['1500', '1.500.000']).startsWith(': "1.500.000" is 1500000'),
    'the cell that can’t be read, not the one before it'
  );
  t.equal(
    otherSign(['1.234,50'], '.').slice(0, 40),
    ' with "." for decimals: "1.234,50" is 12'
  );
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
