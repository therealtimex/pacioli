/**
 * #22 CSV import, part A: parties and items, on a synthetic US company.
 *
 * Done when (#22): a generic CSV import tool with a mapping, a dry run and
 * idempotency, tested on parties, items and invoices (sales and purchase
 * drafts, grouped by the source's invoice number).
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
import { setPeriodLock } from 'models/closing/periodLock';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { approvalsPostingGate } from '../postingGate';
import { invokeAgentTool } from '../invoke';
import { csvMappingHistory, rowIssues } from '../tools/csvImport';
import { PlaceOfSupplyError } from 'models/regionalModels/in/placeOfSupply';
import { handleApprovalsRequest } from '../approverHttp';
import { handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-csvimport-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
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

test('import_csv: a wider row stops the whole file in preview and import', async (t) => {
  const before = await count('Party');
  const content = [
    'Customer Name,E-mail,Tax No',
    'Test First,,',
    'Test Second,,1,234',
  ].join('\n');
  for (const dryRun of [true, false]) {
    const err = await refusal('import_csv', {
      mapping: partyMapping.name,
      content,
      dryRun,
    });
    t.equal(err.code, 'VALIDATION_ERROR');
    t.equal(err.details?.field, 'content');
    t.ok(/row 3.*expected 3.*found 4.*quote/i.test(err.message), err.message);
  }
  t.equal(await count('Party'), before);
});

test('import_csv: the same rows under another mapping are existing; a column twice; a line break in a name', async (t) => {
  // verifier-2 r18: the identity is the row's content, not the mapping.
  await write('set_csv_mapping', {
    name: 'Second export of customers',
    documentType: 'Party',
    fields: [
      { field: 'name', column: 'Client' },
      { field: 'role', constant: 'Customer' },
      { field: 'email', column: 'Mail' },
      { field: 'taxId', column: 'VAT' },
    ],
  });
  const before = await count('Party');
  const other = await write('import_csv', {
    mapping: 'Second export of customers',
    content: PARTIES.replace('Customer Name,E-mail,Tax No', 'Client,Mail,VAT'),
  });
  t.deepEqual(
    [other.totals.existing, other.totals.created],
    [3, 0],
    'another mapping over the same rows: existing'
  );
  t.equal(await count('Party'), before, 'no new party');

  // r18 note 1: a mapped column twice (letter case ignored) is refused.
  const twice = await refusal('import_csv', {
    mapping: partyMapping.name,
    content:
      'Customer Name,E-mail,e-mail,Tax No\nGolf Test Ltd,a@x.example,b@x.example,',
  });
  t.ok(
    /columns 2 and 3 both read as "e-mail"/.test(twice.message),
    'a column the mapping reads, twice: refused'
  );
  // r18 note 2: a line break in a name (a quoted cell) is refused.
  const broken = await refusal('import_csv', {
    mapping: partyMapping.name,
    content: 'Customer Name,E-mail,Tax No\n"Hotel\nTest Ltd",,',
  });
  t.ok(
    /line 2, name \(column "Customer Name"\): has a line break or control character/.test(
      (broken.details?.rows as Any[])[0].issues[0].message
    ),
    'a name with a line break: refused'
  );
  t.equal(await count('Party'), before, 'nothing kept');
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
    [itemMapping.name, partyMapping.name, 'Second export of customers'].sort()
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

const salesMapping = {
  name: 'Old system sales',
  documentType: 'SalesInvoice',
  dateFormat: 'MM/DD/YYYY',
  fields: [
    { field: 'invoice', column: 'Inv No' },
    { field: 'party', column: 'Customer' },
    { field: 'date', column: 'Date' },
    { field: 'item', column: 'Article' },
    { field: 'quantity', column: 'Qty' },
    { field: 'rate', column: 'Price' },
    { field: 'tax', column: 'Tax' },
  ],
};
const SALES = [
  'Inv No,Customer,Date,Article,Qty,Price,Tax',
  'A-1,Acme Test Stores,02/15/2026,Test Widget,2,100.00,',
  'A-1,Acme Test Stores,02/15/2026,Test Service Hour,3,85.00,',
  'A-2,Coastal Test Traders,02/20/2026,Test Widget,1,"1,250.00",',
].join('\n');

test('import_csv: sales invoices, rows grouped by invoice number, as drafts', async (t) => {
  await write('set_csv_mapping', salesMapping);
  const before = await count('SalesInvoice');
  const dry = await write('import_csv', {
    mapping: salesMapping.name,
    content: SALES,
    dryRun: true,
  });
  t.equal(dry.totals.wouldCreate, 2, 'dry run: two invoices');
  t.deepEqual(dry.rows[0].lines, [2, 3], 'A-1 from lines 2 and 3');
  t.equal(await count('SalesInvoice'), before, 'the dry run made none');

  const out = await write('import_csv', {
    mapping: salesMapping.name,
    content: SALES,
  });
  t.equal(out.totals.created, 2);
  t.equal(out.drafts.length, 2, 'two drafts, for one batch');
  const inv = (name: string) =>
    fyo.db.getAllRaw('SalesInvoice', {
      fields: ['party', 'date', 'grandTotal', 'submitted'],
      filters: { name },
    }) as Promise<Any[]>;
  const [a1] = await inv(out.drafts[0].name);
  const [a2] = await inv(out.drafts[1].name);
  t.deepEqual(
    [a1.party, Number(a1.grandTotal), Number(a1.submitted)],
    ['Acme Test Stores', 2 * 100 + 3 * 85, 0],
    'A-1: two lines, 455.00, a draft'
  );
  t.deepEqual(
    [a2.party, Number(a2.grandTotal)],
    ['Coastal Test Traders', 1250],
    'A-2: "1,250.00" read as 1250'
  );
  const lines = await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['item', 'quantity'],
    filters: { parent: out.drafts[0].name },
  });
  t.equal(lines.length, 2, 'A-1 has its two lines');

  const again = await write('import_csv', {
    mapping: salesMapping.name,
    content: SALES,
  });
  t.deepEqual(
    [again.totals.existing, again.totals.created],
    [2, 0],
    'the same file again: nothing'
  );

  // Every draft posts through an approved batch.
  const req = await write('request_batch_approval', {
    documents: out.drafts,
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
  const posted = await write('submit_batch', { batchId: req.batch.id });
  t.equal(posted.posted, 2, 'posted through the approved batch');

  // Lead tools-task r12: a posted invoice's number, with other content.
  const correctedA1 = SALES.replace(',2,100.00,', ',5,100.00,');
  const afterPost = await refusal('import_csv', {
    mapping: salesMapping.name,
    content: correctedA1,
  });
  const p = (afterPost.details?.rows as Any[])[0];
  t.ok(
    /A-1 was imported as SINV-\d+ \(mapping "Old system sales"\), now posted, with other content; correct it with a credit note, or give this invoice another number/.test(
      p.issues[0].message
    ),
    'posted: correct it with a credit note (not discard)'
  );
  t.equal(p.document.name, out.drafts[0].name);

  // verifier-2 r21: a cancelled invoice's number, with other content: no
  // credit note, no discard; another number. (The state is set directly:
  // the wording is what is pinned.)
  await fyo.db.update('SalesInvoice', {
    name: out.drafts[1].name,
    cancelled: 1,
  });
  const afterCancel = await refusal('import_csv', {
    mapping: salesMapping.name,
    content: SALES.replace('"1,250.00"', '"1,300.00"'),
  });
  const c = (afterCancel.details?.rows as Any[]).find((r) => r.line === 4);
  t.ok(
    /A-2 was imported as SINV-\d+ \(mapping "Old system sales"\), now cancelled, with other content; give this invoice another number$/.test(
      c.issues[0].message
    ),
    'cancelled: give it another number (not a credit note, not discard)'
  );
  await fyo.db.update('SalesInvoice', {
    name: out.drafts[1].name,
    cancelled: 0,
  });
});

test('import_csv: invoices refused by line (header differs, unknown party and item, closed period)', async (t) => {
  const before = await count('SalesInvoice');
  const content = [
    'Inv No,Customer,Date,Article,Qty,Price,Tax',
    'B-1,Acme Test Stores,02/25/2026,Test Widget,1,100.00,',
    'B-1,Acme Test Stores,02/26/2026,Test Widget,1,100.00,',
    'B-2,No Such Customer,02/25/2026,Test Widget,1,100.00,',
    'B-3,Acme Test Stores,02/25/2026,No Such Item,1,100.00,',
    'B-4,Acme Test Stores,02/25/2026,Test Widget,0,100.00,',
    'B-5,Acme Test Stores,02/25/2026,Test Widget,1,100.00,',
  ].join('\n');
  const e = await refusal('import_csv', {
    mapping: salesMapping.name,
    content,
  });
  const rows = e.details?.rows as Any[];
  const msg = (line: number) =>
    (rows.find((r) => r.line === line)?.issues ?? [])
      .map((i: Any) => i.message)
      .join(' | ');
  t.ok(
    /line 3, date: differs from line 2/.test(msg(2)),
    'B-1: its date differs between lines'
  );
  t.ok(
    /line 4, party: Party "No Such Customer" does not exist/.test(msg(4)),
    "B-2: an unknown customer, by line (the draft tool's refusal)"
  );
  t.ok(
    /line 5, items\[0\]\.item: Item "No Such Item" does not exist/.test(msg(5)),
    'B-3: an unknown item, by line'
  );
  t.ok(/line 6, quantity .*above 0/.test(msg(6)), 'B-4: a quantity of 0');
  t.notOk(
    rows.some((r) => r.line === 7),
    'B-5 is fine'
  );
  t.equal(await count('SalesInvoice'), before, 'nothing kept');

  await setPeriodLock(fyo, {
    lockDate: '2026-02-28',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'February closed for the test',
  });
  const closed = await refusal('import_csv', {
    mapping: salesMapping.name,
    content: [content.split('\n')[0], content.split('\n')[6]].join('\n'),
  });
  const r = (closed.details?.rows as Any[])[0];
  t.deepEqual(
    [r.line, r.issues[0].code, /closed period/.test(r.issues[0].message)],
    [2, 'PERIOD_LOCKED', true],
    'an invoice dated in a closed period: refused'
  );
  // verifier-2 r19 note: the lock date itself is closed (the core's rule).
  const onLock = await refusal('import_csv', {
    mapping: salesMapping.name,
    content: [
      content.split('\n')[0],
      'B-6,Acme Test Stores,02/28/2026,Test Widget,1,100.00,',
    ].join('\n'),
  });
  t.equal(
    (onLock.details?.rows as Any[])[0].issues[0].code,
    'PERIOD_LOCKED',
    'an invoice dated on the lock date: refused'
  );
  t.equal(await count('SalesInvoice'), before, 'nothing kept');
});

test('import_csv: one source number, one draft: corrected refused, reordered existing', async (t) => {
  // verifier-2 r19: V-1 imported, then a corrected re-export, then V-1 with
  // its rows in the other order.
  await setPeriodLock(fyo, {
    lockDate: null,
    reopen: true,
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'reopening February for the next tests',
  });
  const head = 'Inv No,Customer,Date,Article,Qty,Price,Tax';
  const w = 'V-1,Acme Test Stores,03/05/2026,Test Widget,2,100.00,';
  const s = 'V-1,Acme Test Stores,03/05/2026,Test Service Hour,1,85.00,';
  const before = await count('SalesInvoice');
  const first = await write('import_csv', {
    mapping: salesMapping.name,
    content: [head, w, s].join('\n'),
  });
  t.equal(first.totals.created, 1);
  const v1 = first.drafts[0].name as string;

  const corrected = await refusal('import_csv', {
    mapping: salesMapping.name,
    content: [head, w.replace(',2,', ',3,'), s].join('\n'),
  });
  const r = (corrected.details?.rows as Any[])[0];
  t.deepEqual(
    [r.lines, r.issues[0].code, r.document?.name],
    [[2, 3], 'CONFLICT', v1],
    'the same number with other content: refused, naming the draft'
  );
  t.ok(
    new RegExp(
      `V-1 was imported as ${v1} \\(mapping "Old system sales"\\) with other content; discard that draft first`
    ).test(r.issues[0].message),
    'saying why'
  );
  const reordered = await write('import_csv', {
    mapping: salesMapping.name,
    content: [head, s, w].join('\n'),
  });
  t.deepEqual(
    [
      reordered.totals.existing,
      reordered.totals.created,
      reordered.rows[0].document.name,
    ],
    [1, 0, v1],
    'the same invoice, its rows in the other order: existing'
  );
  t.equal(await count('SalesInvoice'), before + 1, 'one draft for V-1');

  // Discarding the draft lets the corrected one in.
  await write('discard_draft', { schemaName: 'SalesInvoice', name: v1 });
  const again = await write('import_csv', {
    mapping: salesMapping.name,
    content: [head, w.replace(',2,', ',3,'), s].join('\n'),
  });
  t.equal(
    again.totals.created,
    1,
    'after the discard, the corrected V-1 is made'
  );
  await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name: again.drafts[0].name,
  });
});

test('import_csv: two invoices alike but for their numbers are two invoices', async (t) => {
  await setPeriodLock(fyo, {
    lockDate: null,
    reopen: true,
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'reopening February for the next test',
  });
  const out = await write('import_csv', {
    mapping: salesMapping.name,
    content: [
      'Inv No,Customer,Date,Article,Qty,Price,Tax',
      'C-1,Acme Test Stores,03/02/2026,Test Widget,1,100.00,',
      'C-2,Acme Test Stores,03/02/2026,Test Widget,1,100.00,',
    ].join('\n'),
  });
  t.deepEqual(
    [out.totals.created, out.totals.repeated],
    [2, 0],
    "the source number is part of an invoice's identity"
  );
});

test('import_csv: the source number per document type; the source in the views, outside the hash', async (t) => {
  // verifier-2 r20: a supplier's bill numbered like an earlier sale (A-1,
  // posted above) is its own number.
  await write('set_csv_mapping', {
    name: 'Numbered bills',
    documentType: 'PurchaseInvoice',
    fields: [
      { field: 'invoice', column: 'No' },
      { field: 'party', constant: 'Test Supplier Co' },
      { field: 'date', column: 'Date' },
      { field: 'item', column: 'Item' },
      { field: 'quantity', column: 'Qty' },
      { field: 'rate', column: 'Rate' },
      { field: 'tax', constant: '' },
    ],
  });
  await write('create_party', {
    name: 'Test Supplier Co',
    role: 'Supplier',
  }).catch(() => null);
  const bill = await write('import_csv', {
    mapping: 'Numbered bills',
    content: 'No,Date,Item,Qty,Rate\nA-1,2026-03-10,Test Widget,1,40.00',
  });
  t.equal(bill.totals.created, 1, 'a bill A-1 next to the sale A-1');
  const billName = bill.drafts[0].name as string;

  // The source, read-only, in the document view and the batch item.
  const view = (await handleViewRequest(
    {
      method: 'GET',
      route: 'document',
      params: { schemaName: 'PurchaseInvoice', name: billName },
      query: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  const src = view.payload.document.importSource;
  t.notOk(
    'source' in view.payload.document,
    'not `source` (lead r12: it sits next to `sources`)'
  );
  t.deepEqual(
    [src.mapping, src.number, typeof src.importedAt],
    ['Numbered bills', 'A-1', 'string'],
    'document view: importSource { mapping, number, importedAt }'
  );
  const req = await write('request_batch_approval', {
    documents: [{ schemaName: 'PurchaseInvoice', name: billName }],
  });
  const batch = (await handleApprovalsRequest(
    {
      method: 'GET',
      id: req.batch.id,
      query: { items: '1' },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  t.deepEqual(
    batch.payload.batch.items[0].importSource,
    src,
    'the batch item carries the same importSource'
  );
  // Outside the signed content: the snapshot has no source, the request
  // stays current.
  const single = await write('request_approval', {
    schemaName: 'PurchaseInvoice',
    name: billName,
  });
  const approval = await read('get_approval', { id: single.approval.id });
  t.equal(approval.current, true, 'the approval is current');
  t.notOk(
    JSON.stringify(approval.snapshot).includes('Numbered bills'),
    'the signed snapshot holds no import source'
  );
  t.equal(
    approval.contentHash,
    approval.currentContentHash,
    "the content hash is the document's own"
  );
});

test('import_csv: decomposed (NFD) names compose (NFC): a new party stored composed, an existing one matched', async (t) => {
  // Lead tools-task r14: Unikey's "Unicode tổ hợp" types names decomposed.
  const composed = 'Công ty Khách Thử Tổ Hợp';
  const decomposed = composed.normalize('NFD');
  t.notEqual(decomposed, composed, 'the test name is decomposable');
  const parties = await count('Party');
  const made = await write('import_csv', {
    mapping: partyMapping.name,
    content: `Customer Name,E-mail,Tax No\n${decomposed},,`,
  });
  t.equal(made.totals.created, 1);
  t.ok(await fyo.db.exists('Party', composed), 'stored composed');
  t.notOk(await fyo.db.exists('Party', decomposed), 'never decomposed');
  const again = await write('import_csv', {
    mapping: partyMapping.name,
    content: `Customer Name,E-mail,Tax No\n${composed},,`,
  });
  t.deepEqual(
    [again.totals.existing, again.totals.created],
    [1, 0],
    'the composed spelling is the same row'
  );
  t.equal(await count('Party'), parties + 1, 'one party, not two');

  // An invoice whose customer is typed decomposed matches the party.
  const inv = await write('import_csv', {
    mapping: salesMapping.name,
    content: [
      'Inv No,Customer,Date,Article,Qty,Price,Tax',
      `N-1,${decomposed},03/12/2026,Test Widget,1,100.00,`,
    ].join('\n'),
  });
  t.equal(inv.totals.created, 1, 'the invoice is made');
  const [row] = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['party'],
    filters: { name: inv.drafts[0].name },
  })) as Any[];
  t.equal(row.party, composed, 'for the composed party');
  t.equal(await count('Party'), parties + 1, 'no look-alike party made');
});

test('import_csv: a mapping saved with a decomposed column name matches the composed header', async (t) => {
  // verifier-2 r25 note 1 (lead tools-task r18): readCsv composes the
  // header's cells, so only colKey's own NFC lets a mapping whose column
  // names were typed decomposed find them.
  const column = 'Tên khách'.normalize('NFD');
  t.notEqual(column, column.normalize('NFC'), 'the column name is decomposed');
  await write('set_csv_mapping', {
    name: 'Khách hàng tổ hợp',
    documentType: 'Party',
    fields: [
      { field: 'name', column },
      { field: 'role', constant: 'Customer' },
    ],
  });
  const out = await write('import_csv', {
    mapping: 'Khách hàng tổ hợp',
    content: `${'Tên khách'.normalize('NFC')}\nCông ty Cột Tổ Hợp`,
  });
  t.equal(
    out.totals.created,
    1,
    'the composed header found: the row is imported'
  );
  t.ok(await fyo.db.exists('Party', 'Công ty Cột Tổ Hợp'));
});

test('import_csv: a purchase bill, each row its own invoice when no number is mapped', async (t) => {
  // Made in the test above.
  t.ok(await fyo.db.exists('Party', 'Test Supplier Co'));
  await write('set_csv_mapping', {
    name: 'Supplier bills',
    documentType: 'PurchaseInvoice',
    delimiter: ';',
    decimalSeparator: ',',
    dateFormat: 'DD.MM.YYYY',
    fields: [
      { field: 'party', constant: 'Test Supplier Co' },
      { field: 'date', column: 'Datum' },
      { field: 'item', column: 'Artikel' },
      { field: 'quantity', column: 'Menge' },
      { field: 'rate', column: 'Preis' },
      { field: 'tax', constant: '' },
    ],
  });
  const out = await write('import_csv', {
    mapping: 'Supplier bills',
    content: [
      'Datum;Artikel;Menge;Preis',
      '05.03.2026;Test Widget;2;40,50',
      '06.03.2026;Test Widget;1;41,00',
    ].join('\n'),
  });
  t.equal(out.totals.created, 2, 'two bills, one per row');
  const bills = (await fyo.db.getAllRaw('PurchaseInvoice', {
    fields: ['party', 'grandTotal'],
    filters: { name: ['in', out.drafts.map((d: Any) => d.name)] },
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  t.deepEqual(
    bills.map((b) => Number(b.grandTotal)),
    [81, 41],
    '2 × 40,50 and 1 × 41,00'
  );
});

test('import_csv: a core refusal in a row keeps its code (PLACE_OF_SUPPLY_LOCKED, lead r22)', async (t) => {
  // #24: the core refuses moving an Indian party's state while posted
  // invoices without an address snapshot read it. A CSV Party row never
  // changes an address: it only creates a party, and the mapping has no
  // address field.
  for (const field of ['address', 'state', 'addressLine1']) {
    const e = await refusal('set_csv_mapping', {
      name: `With ${field}`,
      documentType: 'Party',
      fields: [
        { field: 'name', column: 'Name' },
        { field, column: 'Where' },
      ],
    });
    t.ok(
      e.code === 'VALIDATION_ERROR' && fieldsOf(e).includes('fields[1].field'),
      `a Party mapping cannot write "${field}" (${e.message})`
    );
  }
  // Any core refusal a row's tool throws reaches the row's result with the
  // core's code (rowIssues), the import refusing that row, not aborting.
  const core = new PlaceOfSupplyError(
    'Cannot move Csv Synthetic Party from Karnataka to Tamil Nadu: 1 posted invoice or note (1 sales, 0 purchase) reads its address; create a new party for the new state.',
    { sales: 1, purchase: 0 }
  );
  t.deepEqual(
    rowIssues(core, 7, 'Party'),
    [
      {
        field: '',
        message: `line 7, Party: ${core.message}`,
        code: 'BUSINESS_RULE_VIOLATION',
        coreCode: 'PLACE_OF_SUPPLY_LOCKED',
      },
    ],
    "the row's issue: the line, the core's message unchanged, BUSINESS_RULE_VIOLATION and coreCode"
  );
});

closeTestFyo(fyo, __filename);
