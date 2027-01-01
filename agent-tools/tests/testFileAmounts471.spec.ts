/**
 * Issue 471, files: 500.000 is asked about before an import, unless the file
 * itself shows what its dot means. All names and figures are made up.
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { parseBankAmount } from '../imports/bankLayouts';
import { otherSign, parseAmount } from '../imports/csvImport';
import { FileCell, commaRateIssues, twoWayCells } from '../imports/fileAmounts';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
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

test('the answer "," doesn’t make 1085 of a rate of 1.085', (t) => {
  const rate = (text: string, decimals: number, of: FileCell['of'] = 'rate') =>
    commaRateIssues([{ line: 2, column: 'rate', text, of }], decimals);
  const [issue] = rate('1.085', 2);
  t.ok(issue.message.includes('line 2, rate: '), issue.message);
  t.ok(issue.message.includes('"1.085" is 1085'));
  for (const text of ['1,085', '1085', '1.5', '1.085,25'])
    t.deepEqual(rate(text, 2), [], text);
  t.deepEqual(rate('25.432', 0), [], 'đồng');
  t.deepEqual(rate('1.085', 2, 'money'), [], 'an amount');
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

test('a comma for the amounts doesn’t reach the rates', async (t) => {
  const settings = fyo.singles.SystemSettings as Any;
  const { currency } = settings;
  const ask = (input: Any) =>
    importCsvTool.askFirst!({ fyo } as Any, { mapping: 'rates', ...input });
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
      ],
    });
  const content =
    'who;day;what;price;fx\nBuyer;2026-03-02;Hour;1.234,50;1.085\n';
  const dong = content.replace('1.234,50', '12.50').replace('1.085', '25.432');
  await rates('exchangeRate');
  const inDong = await ask({ content, decimalSeparator: ',' });
  settings.currency = 'USD';
  try {
    const [issue, ...more] = await ask({ content, decimalSeparator: ',' });
    t.ok(issue.message.includes('line 2, fx: '), issue.message);
    t.equal(more.length, 0);
    t.deepEqual(await ask({ content, decimalSeparator: '.' }), []);
    await rates('vndRate');
    const [asked] = await ask({ content: dong });
    t.ok(asked.message.includes('"25.432" is 25432 or 25.432'), asked.message);
    t.deepEqual(await ask({ content: dong, decimalSeparator: ',' }), []);
  } finally {
    settings.currency = currency;
  }
  t.deepEqual(inDong, [], 'in books in đồng it is a thousand');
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
      ['a 12.5', 'b 1234.567', 'b 500.000', 'a 500.000'],
      ['a 500.000'],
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
        ),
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
