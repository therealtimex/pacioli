/**
 * Issue 276: what comes in from a file on books kept in USD takes a đồng
 * rate as the bank prints it (vndRate): bills from a CSV import, and drafts
 * made from the lines of a đồng bank statement. All data is made up.
 */
import { decideApproval } from 'agent-tools/approvals';
import { decideBatch } from 'agent-tools/batches';
import { invokeAgentTool } from 'agent-tools/invoke';
import { approvalsPostingGate } from 'agent-tools/postingGate';
import { accountName, setupVnTestFyo } from 'agent-tools/tests/vnFixture';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'sample-276-imports-approver-token';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'USD' });
let seq = 0;
let bank = '';
let usdBank = '';

const write = async (name: string, args: Any): Promise<Any> =>
  (
    await invokeAgentTool(fyo, name, {
      idempotencyKey: `dong-imports-${++seq}`,
      agentId: 'a',
      reason: 'issue 276',
      ...args,
    })
  ).result;
const refused = async (name: string, args: Any): Promise<Any> => {
  try {
    await write(name, args);
  } catch (error) {
    return error;
  }
  throw new Error(`${name}: expected a refusal`);
};
const count = async (schemaName: string) =>
  (await fyo.db.getAllRaw(schemaName, { fields: ['name'] })).length;

test('set up', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const account = async (name: string, number: string, currency: string) =>
    (
      await write('create_account', {
        name,
        parentAccount: accountName('1121'),
        isGroup: false,
        accountNumber: number,
        currency,
      })
    ).account.name as string;
  bank = await account('Bank VND', '1121-09', 'VND');
  usdBank = accountName('1121-02');
  await write('create_item', {
    name: 'X',
    for: 'Both',
    itemType: 'Service',
    rate: '1',
    tax: null,
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('64227'),
  });
  for (const [name, currency] of [
    ['NCC', 'VND'],
    ['US Co', 'USD'],
    ['EU Co', 'EUR'],
  ])
    await write('create_party', { name, role: 'Supplier', currency });
  t.end();
});

/* CSV import */

const older = () => [
  { field: 'invoice', column: 'No' },
  { field: 'party', column: 'Supplier' },
  { field: 'date', column: 'Date' },
  { field: 'payableAccount', constant: accountName('331') },
  { field: 'exchangeRate', column: 'Rate' },
  { field: 'item', column: 'Item' },
  { field: 'quantity', column: 'Qty' },
  { field: 'rate', column: 'Price' },
  { field: 'tax', constant: '' },
];
const OLDER = 'No,Supplier,Date,Rate,Item,Qty,Price';
const NEWER = 'No,Supplier,Date,Rate,VND rate,Item,Qty,Price';
const csv = (mapping: string, ...rows: string[]) => ({
  mapping,
  content: rows.join('\n'),
});
/** Each draft's currency and its amount in USD. */
async function amounts(drafts: { name: string }[]) {
  const out: [string, number][] = [];
  for (const { name } of drafts) {
    const doc = (await fyo.doc.getDoc('PurchaseInvoice', name)) as Any;
    out.push([doc.currency, doc.baseGrandTotal.float]);
  }
  return out;
}
const issuesOf = (error: Any) =>
  ((error.details?.rows ?? []) as Any[]).map((r) => [
    r.line,
    r.issues.map((i: Any) => i.message).join(' | '),
  ]);

test('CSV: a mapping saved before, without the column', async (t) => {
  await write('set_csv_mapping', {
    name: 'Older bills',
    documentType: 'PurchaseInvoice',
    fields: older(),
  });
  const out = await write(
    'import_csv',
    csv(
      'Older bills',
      OLDER,
      'O-1,US Co,2026-08-05,,X,1,100',
      'O-2,EU Co,2026-08-05,1.0837,X,1,100'
    )
  );
  t.deepEqual(
    await amounts(out.drafts),
    [
      ['USD', 100],
      ['EUR', 108.37],
    ],
    'USD and EUR bills as before'
  );

  const before = await count('PurchaseInvoice');
  const e = await refused(
    'import_csv',
    csv('Older bills', OLDER, 'O-3,NCC,2026-08-05,,X,1,254000000')
  );
  const [[line, words]] = issuesOf(e);
  t.equal(line, 2);
  t.ok(/vndRate: Party "NCC" is in VND.*give vndRate/.test(words), words);
  t.equal(await count('PurchaseInvoice'), before, 'nothing made');
  t.end();
});

test('CSV: a file with some bills in dong and some not', async (t) => {
  await write('set_csv_mapping', {
    name: 'Bills',
    documentType: 'PurchaseInvoice',
    fields: [...older(), { field: 'vndRate', column: 'VND rate' }],
  });
  const out = await write(
    'import_csv',
    csv(
      'Bills',
      NEWER,
      'N-1,NCC,2026-08-05,,25400,X,1,254000000',
      'N-2,US Co,2026-08-05,,,X,1,100',
      'N-3,EU Co,2026-08-05,1.0837,,X,1,100',
      'N-4,NCC,2026-08-06,,"25,432.5",X,1,254325000'
    )
  );
  t.deepEqual(await amounts(out.drafts), [
    ['VND', 10000],
    ['USD', 100],
    ['EUR', 108.37],
    ['VND', 10000],
  ]);
  t.end();
});

test('CSV: exchangeRate on a dong bill, vndRate on another', async (t) => {
  const before = await count('PurchaseInvoice');
  const e = await refused(
    'import_csv',
    csv(
      'Bills',
      NEWER,
      'R-1,NCC,2026-08-05,0.000039,,X,1,254000000',
      'R-2,EU Co,2026-08-05,,25400,X,1,100',
      'R-3,NCC,2026-08-05,,25400,X,1,254000000'
    )
  );
  const rows = issuesOf(e);
  t.deepEqual(
    rows.map(([line]) => line),
    [2, 3],
    'the two wrong lines are named'
  );
  t.ok(
    /exchangeRate: .*give vndRate.*leave exchangeRate out/.test(rows[0][1]),
    rows[0][1]
  );
  t.ok(/vndRate: is only for a document in VND/.test(rows[1][1]), rows[1][1]);
  t.equal(await count('PurchaseInvoice'), before, 'nothing made');
  t.end();
});

/* Bank lines */

const importLines = async (account: string, rows: string[]) => {
  const out = await write('import_bank_statement', {
    account,
    content: ['Date,Amount,Text', ...rows].join('\n'),
    mapping: { date: 'Date', amount: 'Amount', description: 'Text' },
  });
  const listed = await invokeAgentTool(fyo, 'list_unreconciled_bank_lines', {
    statement: out.statement,
  });
  return (listed.result as Any).lines.map((l: Any) => l.name) as string[];
};
const TOOL = 'create_draft_from_bank_line';
const approve = async (
  schemaName: string,
  name: string,
  action: 'submit' | 'cancel'
) => {
  const r = await write('request_approval', { schemaName, name, action });
  await decideApproval(
    fyo,
    r.approval.id,
    {
      decision: 'approve',
      approverId: 'o',
      approverKind: 'human',
      reason: 'issue 276',
    },
    TOKEN
  );
};
const cancelEntry = async (name: string) => {
  await approve('JournalEntry', name, 'cancel');
  await write('cancel_document', { schemaName: 'JournalEntry', name });
};

test('a dong bank line, at the rate the bank prints', async (t) => {
  const [line, fee] = await importLines(bank, [
    '2026-08-10,25400000127,capital',
    '2026-08-11,-254000,fee',
  ]);
  const entry = {
    line,
    type: 'JournalEntry',
    account: accountName('4111'),
  };
  const before = await count('JournalEntry');
  for (const [label, rates, bankCode, words] of [
    ['no rate', {}, 'BANK_EXCHANGE_RATE_REQUIRED', /^vndRate: .*give vndRate/],
    [
      'exchangeRate',
      { exchangeRate: '0.000039' },
      'BANK_EXCHANGE_RATE_NOT_ALLOWED',
      /^exchangeRate: Bank line .* is in VND: give vndRate/,
    ],
  ] as const) {
    const e = await refused(TOOL, { ...entry, ...rates });
    t.equal(e.details?.bankCode, bankCode, label);
    t.ok(words.test(e.message), e.message);
  }
  const payment = await refused(TOOL, {
    line,
    type: 'Payment',
    party: 'US Co',
    vndRate: '25400',
  });
  t.ok(/applies only to type JournalEntry/.test(payment.message), 'a payment');
  t.equal(await count('JournalEntry'), before, 'refusals make nothing');

  const made = await write(TOOL, { ...entry, vndRate: '25400' });
  t.deepEqual(
    made.draft.accounts.map((a: Any) => [a.debit, a.credit]),
    [
      ['1000000.01', '0.00'],
      ['0.00', '1000000.01'],
    ],
    '25,400,000,127 / 25,400 = 1,000,000.005, to the cent'
  );
  const again = await write(TOOL, entry);
  t.deepEqual(
    [again.created, again.draft.name],
    [false, made.draft.name],
    'asked again: its draft, no rate needed'
  );

  const post = async (name: string) => {
    const r = await write('request_batch_approval', {
      documents: [{ schemaName: 'JournalEntry', name }],
    });
    await decideBatch(
      fyo,
      r.batch.id,
      {
        decision: 'approve',
        approverId: 'o',
        approverKind: 'human',
        reason: 'issue 276',
      },
      TOKEN
    );
    return (await write('submit_batch', { batchId: r.batch.id })).posted;
  };
  t.equal(await post(made.draft.name), 1, 'it posts');
  const done = await write('reconcile_bank_line', {
    line,
    journalEntry: made.draft.name,
  });
  t.equal(done.line.status, 'Reconciled');

  const paid = await write(TOOL, {
    line: fee,
    type: 'JournalEntry',
    account: accountName('64227'),
    vndRate: '25400',
  });
  t.equal(await post(paid.draft.name), 1, 'money out posts too');

  // Posted, then cancelled: the line is as good as new, and takes the
  // bank's rate again.
  await cancelEntry(paid.draft.name);
  const cost = {
    line: fee,
    type: 'JournalEntry',
    account: accountName('64227'),
  };
  for (const [label, rates, bankCode] of [
    ['no rate', {}, 'BANK_EXCHANGE_RATE_REQUIRED'],
    [
      'exchangeRate',
      { exchangeRate: '0.000039' },
      'BANK_EXCHANGE_RATE_NOT_ALLOWED',
    ],
  ] as const) {
    const e = await refused(TOOL, { ...cost, ...rates });
    t.equal(e.details?.bankCode, bankCode, `after a cancel, ${label}`);
    t.ok(/give vndRate/.test(e.message), e.message);
  }
  const redone = await write(TOOL, { ...cost, vndRate: '25400' });
  t.ok(redone.created, 'a new draft');
  t.notEqual(redone.draft.name, paid.draft.name);
  t.deepEqual(
    redone.draft.accounts.map((a: Any) => [a.debit, a.credit]).sort(),
    [
      ['0.00', '10.00'],
      ['10.00', '0.00'],
    ],
    '254,000 / 25,400'
  );
  t.equal(await post(redone.draft.name), 1, 'and it posts');
  t.end();
});

test('a line whose entry was cancelled can take a payment instead', async (t) => {
  const [line] = await importLines(usdBank, ['2026-08-13,-75,parts']);
  const entry = await write(TOOL, {
    line,
    type: 'JournalEntry',
    account: accountName('64227'),
  });
  const payment = { line, type: 'Payment', party: 'US Co' };
  const e = await refused(TOOL, payment);
  t.equal(
    e.details?.bankCode,
    'BANK_LINE_ALREADY_DRAFTED',
    'refused while the entry stands'
  );
  await approve('JournalEntry', entry.draft.name, 'submit');
  await write('submit_document', {
    schemaName: 'JournalEntry',
    name: entry.draft.name,
  });
  t.equal(
    (await refused(TOOL, payment)).details?.bankCode,
    'BANK_LINE_ALREADY_DRAFTED',
    'and once it is posted'
  );
  await cancelEntry(entry.draft.name);
  const made = await write(TOOL, payment);
  t.deepEqual([made.created, made.line.status], [true, 'Drafted']);
  t.end();
});

test('a line in the company currency takes neither rate', async (t) => {
  const [line] = await importLines(usdBank, ['2026-08-12,50,interest']);
  const entry = { line, type: 'JournalEntry', account: accountName('5111') };
  for (const rates of [{ vndRate: '25400' }, { exchangeRate: '1' }]) {
    const e = await refused(TOOL, { ...entry, ...rates });
    t.equal(
      e.details?.bankCode,
      'BANK_EXCHANGE_RATE_NOT_ALLOWED',
      Object.keys(rates)[0]
    );
  }
  const made = await write(TOOL, entry);
  t.equal(made.draft.accounts[0].debit, '50.00');
  t.end();
});

closeTestFyo(fyo, __filename);
