/**
 * #22 CSV import, part A: parties and items, on a synthetic US company.
 *
 * Done when (#22): a generic CSV import tool with a mapping, a dry run and
 * idempotency, tested on parties, items (here) and invoices (part B).
 * Lead tools-task r11: a named saved mapping with transforms; a dry run with
 * the drafts, each row's refusals and the totals; idempotency by content;
 * masters made through their own tools; refusals naming the row; the
 * request-time / hashed-log rule for personal data; a view of past imports.
 *
 * All names and figures are made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { csvMappingHistory } from '../tools/csvImport';
import { handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-csvimport-0123456789';
const fyo = getTestFyo();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>, key?: string) =>
  read(tool, {
    idempotencyKey: key ?? `csv-${tool}-${++seq}`,
    agentId: 'csv-agent',
    reason: 'csv import test',
    ...input,
  });
async function refusal(
  tool: string,
  input: Record<string, unknown>,
  key?: string
): Promise<AgentToolError> {
  try {
    await write(tool, input, key);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${tool}: expected a refusal`);
}
const fieldsOf = (e: AgentToolError) =>
  ((e.details?.issues as Any[]) ?? [{ field: e.details?.field }]).map(
    (i) => i.field
  );
const count = async (schema: string) =>
  (await fyo.db.getAllRaw(schema, { fields: ['name'] })).length;

const acc: Record<string, string> = {};

test('setup: a synthetic US company', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'CSV Import Test Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const leaf = async (rootType: string, isGroup: boolean) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup },
      })) as Any[]
    )[0].name as string;
  acc.income = await leaf('Income', false);
  acc.expense = await leaf('Expense', false);
  acc.incomeGroup = await leaf('Income', true);
  t.ok(acc.income && acc.expense && acc.incomeGroup, 'accounts found');
});

const partyMapping = {
  name: 'Old system customers',
  documentType: 'Party',
  fields: [
    { field: 'name', column: 'Customer Name' },
    { field: 'role', constant: 'Customer' },
    { field: 'email', column: 'E-mail' },
    { field: 'taxId', column: 'Tax No' },
  ],
};

test('set_csv_mapping: saved, audited, idempotent by content; refusals', async (t) => {
  const out = await write('set_csv_mapping', partyMapping);
  t.equal(out.changed, true);
  t.equal(out.mapping.documentType, 'Party');
  t.equal(out.mapping.delimiter, ',', 'defaults filled');
  const again = await write('set_csv_mapping', partyMapping);
  t.equal(again.changed, false, 'the same mapping again: unchanged');
  t.deepEqual(
    (await csvMappingHistory(fyo, partyMapping.name)).map((h) => h.kind),
    ['CsvMappingAdded']
  );
  const got = await read('get_csv_mappings', {});
  t.ok(
    got.fields.Item.some((f: Any) => f.field === 'incomeAccount' && f.required),
    "each type's fields are listed"
  );

  const bad: [string, Record<string, unknown>, string][] = [
    [
      'an unknown field',
      {
        ...partyMapping,
        name: 'x',
        fields: [...partyMapping.fields, { field: 'shoeSize', column: 'S' }],
      },
      'fields[4].field',
    ],
    [
      'a required field missing',
      { ...partyMapping, name: 'x', fields: partyMapping.fields.slice(1) },
      'fields',
    ],
    [
      'a column and a constant',
      {
        ...partyMapping,
        name: 'x',
        fields: [
          { field: 'name', column: 'N', constant: 'A' },
          ...partyMapping.fields.slice(1),
        ],
      },
      'fields[0]',
    ],
    [
      'a constant not among the values',
      {
        ...partyMapping,
        name: 'x',
        fields: [
          partyMapping.fields[0],
          { field: 'role', constant: 'Vendor' },
          ...partyMapping.fields.slice(2),
        ],
      },
      'fields[1].constant',
    ],
    [
      'a field twice',
      {
        ...partyMapping,
        name: 'x',
        fields: [...partyMapping.fields, { field: 'email', column: 'Mail 2' }],
      },
      'fields[4].field',
    ],
  ];
  for (const [label, input, field] of bad) {
    const e = await refusal('set_csv_mapping', input);
    t.deepEqual(fieldsOf(e).slice(0, 1), [field], label);
  }
  t.notOk(await fyo.db.exists('CsvImportMapping', 'x'), 'nothing saved');
});

const PARTIES = [
  'Customer Name,E-mail,Tax No,Notes',
  'Acme Test Stores,ap@acme.example,TX-1001,Synthetic note kept nowhere',
  'Brightside Test Co,,TX-1002,',
  'Coastal Test Traders,billing@coastal.example,,another synthetic note',
].join('\n');

test('import_csv: parties made through create_party; unread columns kept nowhere', async (t) => {
  const before = await count('Party');
  const out = await write('import_csv', {
    mapping: partyMapping.name,
    content: PARTIES,
  });
  t.deepEqual(
    out.totals,
    {
      rows: 3,
      created: 3,
      wouldCreate: 0,
      existing: 0,
      repeated: 0,
      refused: 0,
    },
    'three parties created'
  );
  t.deepEqual(out.unreadColumns, ['Notes'], 'the unread column named');
  t.equal((await count('Party')) - before, 3);
  const acme = (await fyo.db.getAllRaw('Party', {
    fields: ['name', 'role', 'email', 'taxId'],
    filters: { name: 'Acme Test Stores' },
  })) as Any[];
  t.deepEqual(
    [acme[0].role, acme[0].email, acme[0].taxId],
    ['Customer', 'ap@acme.example', 'TX-1001'],
    'mapped and the constant role'
  );
  const dump = JSON.stringify(
    await Promise.all(
      ['AgentToolCall', 'AgentImportRecord', 'Party', 'AuditRecord'].map((s) =>
        fyo.db.getAllRaw(s, { fields: ['*'] } as Any)
      )
    )
  );
  t.notOk(dump.includes('Synthetic note'), 'the unread column is in no table');
  const logged = (
    (await fyo.db.getAllRaw('AgentToolCall', {
      fields: ['request'],
      filters: { tool: 'import_csv' },
    })) as Any[]
  ).map((r) => JSON.parse(r.request));
  t.ok(
    logged.every((r) => /^[0-9a-f]{64}$/.test(r.content.sha256)),
    'the log keeps the file as its hash'
  );
});

test('import_csv: the same rows again create nothing; the same key with other content is refused', async (t) => {
  const before = await count('Party');
  const lines = PARTIES.split('\n');
  const reordered = [lines[0], lines[3], lines[1], `  ${lines[2]}  `].join(
    '\n'
  );
  const out = await write('import_csv', {
    mapping: partyMapping.name,
    content: reordered,
  });
  t.equal(out.totals.existing, 3, 'three existing');
  t.equal(out.totals.created, 0, 'none created');
  t.equal(await count('Party'), before, 'no new party');

  await write(
    'import_csv',
    { mapping: partyMapping.name, content: `${lines[0]}\nDelta Test Ltd,,,` },
    'csv-same-key'
  );
  const e = await refusal(
    'import_csv',
    { mapping: partyMapping.name, content: `${lines[0]}\nEcho Test Ltd,,,` },
    'csv-same-key'
  );
  t.equal(e.code, 'IDEMPOTENCY_KEY_REUSED', 'the same key with other content');
});

test('import_csv: all or nothing; refusals by line; a repeated row', async (t) => {
  const before = await count('Party');
  const content = [
    'Customer Name,E-mail,Tax No',
    'Foxtrot Test Ltd,,',
    'Acme Test Stores,,TX-9999', // a different row, a name that exists
    ',,TX-1',
    'Foxtrot Test Ltd,,',
  ].join('\n');
  const e = await refusal('import_csv', {
    mapping: partyMapping.name,
    content,
  });
  t.equal(e.code, 'VALIDATION_ERROR');
  const rows = e.details?.rows as Any[];
  t.deepEqual(
    rows.map((r) => r.line),
    [3, 4],
    'lines 3 and 4 refused'
  );
  t.ok(
    /line 3, name: .*already exists/.test(rows[0].issues[0].message),
    'the name taken, by line'
  );
  t.equal(rows[0].issues[0].code, 'CONFLICT', "create_party's own refusal");
  t.ok(
    /line 4, name \(column "Customer Name"\): is empty/.test(
      rows[1].issues[0].message
    ),
    'an empty name'
  );
  t.equal(await count('Party'), before, 'nothing kept (Foxtrot rolled back)');

  const dry = await write('import_csv', {
    mapping: partyMapping.name,
    content,
    dryRun: true,
  });
  t.deepEqual(
    [
      dry.dryRun,
      dry.totals.wouldCreate,
      dry.totals.refused,
      dry.totals.repeated,
    ],
    [true, 1, 2, 1],
    'a dry run: what would be made, the refusals, the repeat'
  );
  t.equal(await count('Party'), before, 'the dry run kept nothing');
});

const itemMapping = {
  name: 'Price list import',
  documentType: 'Item',
  decimalSeparator: ',',
  fields: [
    { field: 'name', column: 'Article' },
    { field: 'for', constant: 'Both' },
    { field: 'itemType', column: 'Kind' },
    { field: 'incomeAccount', column: 'Revenue account' },
    { field: 'expenseAccount', column: 'Cost account' },
    { field: 'tax', column: 'Tax' },
    { field: 'rate', column: 'Price' },
    { field: 'trackItem', column: 'Stocked' },
  ],
};

test('import_csv: items with a decimal comma, an empty tax, yes/no', async (t) => {
  await write('set_csv_mapping', itemMapping);
  const content = [
    'Article;Kind;Revenue account;Cost account;Tax;Price;Stocked',
    `Test Widget;product;${acc.income};${acc.expense};;1.234,50;no`,
    `Test Service Hour;Service;${acc.income};${acc.expense};;85,00;`,
  ].join('\n');
  const semicolon = await refusal('import_csv', {
    mapping: itemMapping.name,
    content,
  });
  t.ok(
    /header lacks/.test(semicolon.message),
    'a "," mapping does not read a ";" file'
  );
  await write('set_csv_mapping', { ...itemMapping, delimiter: ';' });
  const dry = await write('import_csv', {
    mapping: itemMapping.name,
    content,
    dryRun: true,
  });
  t.equal(dry.totals.wouldCreate, 2, 'dry run: two items would be made');
  t.notOk(await fyo.db.exists('Item', 'Test Widget'), 'and none is');
  const out = await write('import_csv', { mapping: itemMapping.name, content });
  t.equal(out.totals.created, 2);
  const widget = (await fyo.db.getAllRaw('Item', {
    fields: ['rate', 'itemType', 'tax', 'trackItem', 'incomeAccount'],
    filters: { name: 'Test Widget' },
  })) as Any[];
  t.deepEqual(
    [
      Number(widget[0].rate),
      widget[0].itemType,
      widget[0].tax || null,
      Number(widget[0].trackItem),
    ],
    [1234.5, 'Product', null, 0],
    '1.234,50 → 1234.5; "product" → Product; empty tax → none; no → false'
  );
});

test('import_csv: items refused by line (accounts, numbers)', async (t) => {
  const before = await count('Item');
  const content = [
    'Article;Kind;Revenue account;Cost account;Tax;Price;Stocked',
    `Test Gadget;Product;No Such Account;${acc.expense};;10;no`,
    `Test Gizmo;Product;${acc.incomeGroup};${acc.expense};;10;no`,
    `Test Doohickey;Product;${acc.income};${acc.expense};;12,34,5;no`,
    `Test Thing;Product;${acc.income};${acc.expense};;10;maybe`,
  ].join('\n');
  const e = await refusal('import_csv', { mapping: itemMapping.name, content });
  const rows = e.details?.rows as Any[];
  const msg = (line: number) =>
    rows
      .find((r) => r.line === line)
      .issues.map((i: Any) => i.message)
      .join(' | ');
  t.ok(
    /line 2, incomeAccount: .*does not exist/.test(msg(2)),
    'an unknown account, by line'
  );
  t.ok(/line 3, incomeAccount: .*non-group/.test(msg(3)), 'a group account');
  t.ok(
    /line 4, rate \(column "Price"\): is not an amount/.test(msg(4)),
    'a number that does not parse'
  );
  t.ok(
    /line 5, trackItem .*yes or no/.test(msg(5)),
    'a yes/no that is neither'
  );
  t.notOk(msg(4).includes('12,34,5'), 'the refusal does not repeat the cell');
  t.equal(await count('Item'), before, 'nothing kept');
});

test('GET /api/view/csv-imports: the mappings and past imports', async (t) => {
  const view = (query: Record<string, string> = {}) =>
    handleViewRequest(
      {
        method: 'GET',
        route: 'csv-imports',
        params: {},
        query,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const all = await view();
  t.equal(all.status, 200);
  t.deepEqual(
    all.payload.mappings.map((m: Any) => m.name).sort(),
    [itemMapping.name, partyMapping.name].sort()
  );
  const parties = all.payload.imports.filter(
    (i: Any) => i.mapping === partyMapping.name && !i.dryRun
  );
  t.ok(parties.length >= 2, 'the party imports');
  const first = parties[parties.length - 1];
  t.equal(first.totals.created, 3);
  t.equal(first.documents.length, 3, 'the documents made');
  t.ok(/^[0-9a-f]{64}$/.test(first.file.sha256), 'the file, as its hash');
  const one = await view({ mapping: itemMapping.name });
  t.ok(
    one.payload.imports.every((i: Any) => i.mapping === itemMapping.name),
    'filtered by mapping'
  );
  t.deepEqual(
    one.payload.history.map((h: Any) => h.kind),
    ['CsvMappingAdded', 'CsvMappingChanged'],
    "the mapping's history"
  );
});

closeTestFyo(fyo, __filename);
