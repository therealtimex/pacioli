/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 361, head 3: the record has the documents themselves too. A company
 * with one of each kind, posted by Pacioli's own code; what another program
 * does is done in a copy of the file. Synthetic (rule 9).
 */
import DatabaseCore from 'backend/database/core';
import { checkLedgerNow, LedgerFinding } from 'backend/database/ledgerCheck';
import {
  DOCUMENT_TABLES,
  LedgerRecord,
  LEDGER_LINK,
  LEDGER_TABLES,
  LINES_OF,
} from 'backend/database/ledgerRecord';
import BetterSQLite3, { Database } from 'better-sqlite3';
import type { Doc } from 'fyo/model/doc';
import test from 'tape';
import { leaveOut } from 'tests/harness/ledgerRecords';
import { Any, closeAll } from './vatCompany287';
import { day, Goods, goods } from './vatGoods287';

let g: Goods;
let core: DatabaseCore | null = null;
let db: Database;
/** One posted document of each kind, by its table; and drafts. */
const posted: Record<string, string> = {};
const drafts: Record<string, string> = {};
const DAY = '2026-03-02';

const act = (what: 'start' | 'again' | 'documents' | 'off') =>
  g.fyo.db.ledgerAct(what, JSON.stringify({ what }));
/** Starts it anew, as a version before v0.4.70 did or as this one does. */
function startOver(documents = true) {
  const own = core!;
  leaveOut(own);
  db.exec(`drop table if exists temp.${LEDGER_LINK}`);
  db.exec(`drop table if exists main.${LEDGER_LINK}`);
  own.ledgerRecord = LedgerRecord.start(db, 'main', 'first', documents);
}

/** The findings in a copy of the file after another program was at it. */
function after(sql: string | ((copy: Database) => void)): LedgerFinding[] {
  const copy = new BetterSQLite3(db.serialize());
  try {
    copy.pragma('foreign_keys = off');
    if (typeof sql === 'string') copy.exec(sql);
    else sql(copy);
    return checkLedgerNow(copy).findings;
  } finally {
    copy.close();
  }
}
const now = () => checkLedgerNow(db).findings;
const inWords = (f: LedgerFinding) =>
  'row' in f
    ? `${f.what} ${f.table} of ${String(f.name)} ${f.date}${
        'now' in f ? ` now ${f.now!}` : ''
      }`
    : f.what;
const rowOf = (table: string, name: string) => {
  const isLine = (db.pragma(`table_info(${table})`) as Any[]).some(
    (c) => c.name === 'parent'
  );
  return db
    .prepare(
      `select name from ${table} where ${isLine ? 'parent' : 'name'} = ?`
    )
    .pluck()
    .get(name) as string;
};
/** Another row like this one, under another name. */
const twin = (table: string, row: string, change: Record<string, string>) => {
  const columns = (db.pragma(`table_info(${table})`) as Any[]).map(
    (c) => `"${c.name as string}"`
  );
  return `insert into ${table} (${columns.join()}) select ${columns
    .map((c) => {
      const to = change[c.slice(1, -1)];
      return to ? `'${to}'` : c;
    })
    .join()} from ${table} where name = '${row}'`;
};

test('361 documents: a company with one of each', async (t) => {
  const { connect } = DatabaseCore.prototype;
  DatabaseCore.prototype.connect = async function (this: DatabaseCore) {
    core = this;
    await connect.call(this);
  };
  try {
    g = await goods('FIFO', 'tt133');
  } finally {
    DatabaseCore.prototype.connect = connect;
  }
  const { fyo, acc } = g as Any;
  const item = await g.item();
  const lines = [{ item, quantity: 10, rate: 100000 }];
  const came = await g.receive(lines, DAY);
  const bill = await g.billOf(came, DAY, { [item]: {} });
  const went = await g.ship(item, DAY, 2);
  const moved = await g.move(item, DAY, 1);
  const sale = (await g.post(
    'SalesInvoice',
    { party: 'KH', date: day(DAY), account: acc('131') },
    [
      {
        item,
        quantity: 1,
        rate: 150000,
        account: acc('5111'),
        tax: 'VAT-10-OUT',
      },
    ]
  )) as Any;
  const payment = (await sale.getPayment()) as Doc;
  await payment.setMultiple({ date: day(DAY), paymentAccount: acc('1111') });
  await payment.sync();
  await payment.submit();
  const entry = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: day(DAY),
  }) as Doc;
  for (const [account, side] of [
    ['6422', 'debit'],
    ['1111', 'credit'],
  ])
    await entry.append('accounts', {
      account: acc(account),
      [side]: fyo.pesa(5000),
    });
  await entry.append('links', {
    linkedType: 'SalesInvoice',
    linkedName: sale.name,
  });
  await entry.sync();
  await entry.submit();
  Object.assign(posted, {
    SalesInvoice: sale.name,
    SalesInvoiceItem: sale.name,
    PurchaseInvoice: bill.name,
    PurchaseInvoiceItem: bill.name,
    TaxSummary: sale.name,
    Payment: payment.name,
    PaymentFor: payment.name,
    JournalEntry: entry.name,
    JournalEntryAccount: entry.name,
    JournalEntryLink: entry.name,
    Shipment: went.name,
    ShipmentItem: went.name,
    PurchaseReceipt: came.name,
    PurchaseReceiptItem: came.name,
    StockMovement: moved.name,
    StockMovementItem: moved.name,
  });
  for (const schemaName of ['SalesInvoice', 'SalesQuote']) {
    const draft = fyo.doc.getNewDoc(schemaName, {
      party: 'KH',
      date: day(DAY),
      account: acc('131'),
    }) as Doc;
    await draft.append('items', {
      item,
      quantity: 1,
      rate: 90000,
      account: acc('5111'),
      tax: 'VAT-10-OUT',
    });
    await draft.sync();
    drafts[schemaName] = draft.name!;
  }
  db = core!.connection!;
  startOver();
  for (const table of DOCUMENT_TABLES)
    t.ok(posted[table] && rowOf(table, posted[table]), table);
  t.ok(rowOf('TaxSummary', drafts.SalesQuote), 'a quote has tax rows too');
  t.deepEqual(now(), []);
});

test('361 documents: the lines of each, as the schemas have them', (t) => {
  const has: Record<string, string[]> = {};
  for (const [line, documents] of Object.entries(LINES_OF))
    for (const d of documents!) (has[d] ??= []).push(line);
  // Not in the record: no return or statement takes a figure from them.
  const others = ['AppliedCouponCodes', 'PricingRuleDetail', 'SourceFileLink'];
  const documents = DOCUMENT_TABLES.filter((table) => !LINES_OF[table]);
  for (const table of documents) {
    const targets = g.fyo.schemaMap[table]!.fields.flatMap((f) =>
      f.fieldtype === 'Table' ? [f.target] : []
    );
    t.deepEqual(
      targets.filter((x) => !others.includes(x)).sort(),
      [...has[table]].sort(),
      table
    );
  }
  t.equal(documents.length + Object.keys(LINES_OF).length, 16);
  t.end();
});

/** A column of each that another program would change. */
const FIGURE: Record<string, string> = {
  SalesInvoice: 'outstandingAmount',
  SalesInvoiceItem: 'rate',
  PurchaseInvoice: 'grandTotal',
  PurchaseInvoiceItem: 'quantity',
  TaxSummary: 'amount',
  Payment: 'amount',
  PaymentFor: 'amount',
  JournalEntry: 'userRemark',
  JournalEntryAccount: 'debit',
  JournalEntryLink: 'linkedName',
  Shipment: 'party',
  ShipmentItem: 'quantity',
  PurchaseReceipt: 'grandTotal',
  PurchaseReceiptItem: 'rate',
  StockMovement: 'movementType',
  StockMovementItem: 'quantity',
};

test('361 documents: one change in each table is named by its document', (t) => {
  for (const table of DOCUMENT_TABLES) {
    const name = posted[table];
    const row = rowOf(table, name);
    const own = row === name;
    const changes: [string, string, string][] = [
      [
        'changed',
        `update ${table} set ${FIGURE[table]} = '7.123' where name = '${row}'`,
        name,
      ],
      ['missing', `delete from ${table} where name = '${row}'`, name],
      ['added', twin(table, row, { name: 'ZZ-1' }), own ? 'ZZ-1' : name],
    ];
    for (const [what, sql, of] of changes)
      t.deepEqual(
        after(sql).map(inWords),
        [`${what} ${table} of ${of} ${DAY}`],
        `${table}: ${what}`
      );
    for (const c of ['modified', 'modifiedBy'])
      if (
        (db.pragma(`table_info(${table})`) as Any[]).some((x) => x.name === c)
      )
        t.deepEqual(
          after(`update ${table} set ${c} = 'x'`),
          [],
          `${table} ${c}`
        );
  }
  t.deepEqual(
    after(`update JournalEntry set attachment = '{"name":"x"}'`),
    [],
    'a file that hangs on a document isn’t compared'
  );
  t.end();
});

test('361 documents: another date, with the lines of that document', (t) => {
  const name = posted.SalesInvoice;
  const moved = `update SalesInvoice set date = '${day(
    '2026-01-31'
  ).toISOString()}' where name = '${name}'`;
  t.deepEqual(after(moved).map(inWords), [
    `changed SalesInvoice of ${name} ${DAY} now 2026-01-31`,
  ]);
  const line = `update SalesInvoiceItem set rate = '1' where parent = '${name}'`;
  t.deepEqual(after(`${moved}; ${line}`).map(inWords).sort(), [
    `changed SalesInvoice of ${name} ${DAY} now 2026-01-31`,
    `changed SalesInvoiceItem of ${name} ${DAY} now 2026-01-31`,
  ]);
  for (const no of ["''", "'soon'"])
    t.equal(
      inWords(
        after(`update SalesInvoice set date = ${no} where name = '${name}'`)[0]
      ),
      `changed SalesInvoice of ${name} ${DAY} now ${
        no === "'soon'" ? 'soon' : ''
      }`
    );
  t.deepEqual(
    after(
      `delete from SalesInvoice where name = '${name}'; delete from SalesInvoiceItem where parent = '${name}'`
    )
      .map(inWords)
      .sort(),
    [
      `missing SalesInvoice of ${name} ${DAY}`,
      `missing SalesInvoiceItem of ${name} ${DAY}`,
    ],
    'all of it is gone: the day that Pacioli wrote'
  );
  t.end();
});

test('361 documents: a draft isn’t in the books yet', (t) => {
  const draft = drafts.SalesInvoice;
  const name = posted.SalesInvoice;
  const line = rowOf('SalesInvoiceItem', draft);
  const quote = drafts.SalesQuote;
  const none: Record<string, string> = {
    changed: `update SalesInvoice set terms = 'x' where name = '${draft}'`,
    'its line changed': `update SalesInvoiceItem set rate = '1' where name = '${line}'`,
    'its tax changed': `update TaxSummary set amount = '1' where parent = '${draft}'`,
    'taken out': `delete from SalesInvoice where name = '${draft}'; delete from SalesInvoiceItem where parent = '${draft}'; delete from TaxSummary where parent = '${draft}'`,
    made: `${twin('SalesInvoice', draft, { name: 'ZZ-2' })}; ${twin(
      'SalesInvoiceItem',
      line,
      { name: 'zz', parent: 'ZZ-2' }
    )}`,
    'a line with a made-up kind of document': twin('SalesInvoiceItem', line, {
      name: 'zz',
      parentSchemaName: 'Foo',
    }),
    'its line names no document': `update SalesInvoiceItem set parent = 'NOBODY', parentSchemaName = 'x' where name = '${line}'`,
    'a quote’s tax': `update TaxSummary set amount = '1' where parent = '${quote}'`,
  };
  for (const [what, sql] of Object.entries(none))
    t.deepEqual(after(sql).map(inWords), [], what);
  const named: Record<string, [string, string[]]> = {
    'posted by another program': [
      `update SalesInvoice set submitted = 1 where name = '${draft}'`,
      [`changed SalesInvoice of ${draft} ${DAY}`],
    ],
    'the same, with a line': [
      `update SalesInvoice set submitted = 1 where name = '${draft}'; update SalesInvoiceItem set rate = '1' where name = '${line}'`,
      [
        `changed SalesInvoice of ${draft} ${DAY}`,
        `changed SalesInvoiceItem of ${draft} ${DAY}`,
      ],
    ],
    'made a draft': [
      `update SalesInvoice set submitted = 0 where name = '${name}'`,
      [`changed SalesInvoice of ${name} ${DAY}`],
    ],
    'made a draft and emptied': [
      `update SalesInvoice set submitted = 0 where name = '${name}'; delete from SalesInvoiceItem where parent = '${name}'`,
      [
        `changed SalesInvoice of ${name} ${DAY}`,
        `missing SalesInvoiceItem of ${name} ${DAY}`,
      ],
    ],
    'a draft’s line moved to a posted one': [
      `update SalesInvoiceItem set parent = '${name}' where name = '${line}'`,
      [`added SalesInvoiceItem of ${name} ${DAY}`],
    ],
    // Pacioli reads a line by its parent alone, whatever kind it names.
    'a tax row added to a posted one, as if of a quote': [
      twin('TaxSummary', rowOf('TaxSummary', quote), {
        name: 'zz',
        parent: name,
      }),
      [`added TaxSummary of ${name} ${DAY}`],
    ],
    'the same to a payment, as if of an order': [
      twin('TaxSummary', rowOf('TaxSummary', quote), {
        name: 'zz',
        parent: posted.Payment,
        parentSchemaName: 'SalesOrder',
      }),
      [`added TaxSummary of ${posted.Payment} ${DAY}`],
    ],
    'a line added to a posted one, of a made-up kind': [
      twin('SalesInvoiceItem', line, {
        name: 'zz',
        parent: name,
        parentSchemaName: 'Foo',
      }),
      [`added SalesInvoiceItem of ${name} ${DAY}`],
    ],
    'a quote’s tax row given to a posted one, by its parent only': [
      `update TaxSummary set parent = '${name}' where parent = '${quote}'`,
      [`added TaxSummary of ${name} ${DAY}`],
    ],
    'a link added to a posted entry, of a made-up kind': [
      twin(
        'JournalEntryLink',
        rowOf('JournalEntryLink', posted.JournalEntryLink),
        { name: 'zz', parentSchemaName: 'Foo' }
      ),
      [`added JournalEntryLink of ${posted.JournalEntryLink} ${DAY}`],
    ],
    'a posted entry’s link that names no document any more': [
      `update JournalEntryLink set parent = 'NOBODY' where parent = '${posted.JournalEntryLink}'`,
      [`changed JournalEntryLink of ${posted.JournalEntryLink} ${DAY}`],
    ],
    'a posted one’s line of another kind': [
      `update SalesInvoiceItem set parentSchemaName = 'SalesQuote' where parent = '${name}'`,
      [`changed SalesInvoiceItem of ${name} ${DAY}`],
    ],
    'a posted one’s line moved to a draft': [
      `update SalesInvoiceItem set parent = '${draft}' where parent = '${name}'`,
      [`changed SalesInvoiceItem of ${name} ${DAY}`],
    ],
    'an invoice’s tax row given to a quote': [
      `update TaxSummary set parentSchemaName = 'SalesQuote', parent = '${quote}' where parent = '${name}'`,
      [`changed TaxSummary of ${name} ${DAY}`],
    ],
    'a posted one’s line that names no document any more': [
      `update SalesInvoiceItem set parent = 'NOBODY', parentSchemaName = 'x' where parent = '${name}'`,
      [`changed SalesInvoiceItem of ${name} ${DAY}`],
    ],
  };
  for (const [what, [sql, words]] of Object.entries(named))
    t.deepEqual(
      after(sql)
        .map(inWords)
        .map((w) => w.replace(/ now $/, ''))
        .sort(),
      words,
      what
    );
  t.end();
});

test('361 documents: what Pacioli itself does is no finding', async (t) => {
  const { fyo } = g;
  const get = (schemaName: string, name: string) =>
    fyo.doc.getDoc(schemaName, name, {
      skipDocumentCache: true,
    }) as Promise<Any>;
  const draft = await get('SalesInvoice', drafts.SalesInvoice);
  await draft.set('terms', 'thirty days');
  await draft.items[0].set('quantity', 2);
  await draft.sync();
  t.deepEqual(now(), [], 'a draft changed');
  const quiet = (sql: string) => {
    const triggers = db
      .prepare(
        "select name, sql from temp.sqlite_master where type = 'trigger' and name like 'pacioli_l%'"
      )
      .all() as { name: string; sql: string }[];
    for (const x of triggers) db.exec(`drop trigger temp.${x.name}`);
    db.exec(sql);
    for (const x of triggers)
      db.exec(x.sql.replace(/^create trigger/i, 'create temp trigger'));
  };
  /** Two more like it, which another program changes a line of. */
  const other = async () => {
    const more = (await draft.duplicate()) as Doc;
    await more.sync();
    quiet(
      `update SalesInvoiceItem set description = 'x' where parent = '${more.name!}'`
    );
    return more.name!;
  };
  const gone = await other();
  await (await get('SalesInvoice', gone)).delete();
  t.deepEqual(now(), [], 'one is deleted by Pacioli, with its lines');
  // Saved and posted in one: its lines are written in that link too.
  const atOnce = await other();
  const { items } = (await fyo.db.get('SalesInvoice', atOnce)) as Any;
  items[0].description = 'y';
  await fyo.db.update('SalesInvoice', { name: atOnce, submitted: true, items });
  t.deepEqual(
    now().map((f) => [inWords(f), 'before' in f && !!f.before]),
    [[`changed SalesInvoiceItem of ${atOnce} ${DAY}`, true]],
    'one is posted with its lines: they are named'
  );
  await act('again');
  // It has no ledger rows, so it doesn't stay posted.
  await fyo.db.update('SalesInvoice', { name: atOnce, submitted: false });
  t.deepEqual(now(), []);

  // A line that hides behind a quote, until Pacioli writes that document.
  const sale = posted.SalesInvoice;
  const lines = ((await fyo.db.get('SalesInvoice', sale)) as Any).items;
  quiet(
    twin('SalesInvoiceItem', lines[0].name, {
      name: 'zz',
      parentSchemaName: 'SalesQuote',
    })
  );
  t.equal(now().length, 1);
  await fyo.db.update('SalesInvoice', { name: sale, items: lines });
  t.deepEqual(
    now().map((f) => [inWords(f), 'before' in f && !!f.before]),
    [[`added SalesInvoiceItem of ${sale} ${DAY}`, true]],
    'is named also after Pacioli took it out'
  );
  await act('again');

  // Another program changes the draft, and Pacioli posts it then.
  quiet(
    `update SalesInvoice set terms = 'x' where name = '${drafts.SalesInvoice}'; update SalesInvoiceItem set description = 'x' where parent = '${drafts.SalesInvoice}'`
  );
  t.deepEqual(now(), [], 'a draft changed outside');
  const again = await get('SalesInvoice', drafts.SalesInvoice);
  await again.submit();
  t.deepEqual(
    now().map(inWords).sort(),
    ['SalesInvoice', 'SalesInvoiceItem'].map(
      (table) => `changed ${table} of ${drafts.SalesInvoice} ${DAY}`
    ),
    'named once it is posted: it is in the books with that change'
  );
  await act('again');
  t.deepEqual(now(), []);
  quiet(
    `update SalesInvoice set terms = 'y' where name = '${drafts.SalesInvoice}'`
  );
  t.equal(now().length, 1, 'a posted one changed outside');
  const paid = (await again.getPayment()) as Any;
  await paid.setMultiple({
    date: day(DAY),
    paymentAccount: (g as Any).acc('1111'),
  });
  await paid.sync();
  await paid.submit();
  t.deepEqual(
    now().map((f) => [inWords(f), 'before' in f && !!f.before]),
    [[`changed SalesInvoice of ${drafts.SalesInvoice} ${DAY}`, true]],
    'is still named after Pacioli wrote it'
  );
  await act('again');
  t.deepEqual(now(), [], 'until the owner accepts it');
  await paid.cancel();
  await (await get('SalesInvoice', drafts.SalesInvoice)).cancel();
  await (await get('SalesQuote', drafts.SalesQuote)).delete();
  await (await get('Party', 'KH')).rename('KH đổi tên');
  await (await get('JournalEntry', posted.JournalEntry)).cancel();
  t.deepEqual(now(), [], 'cancelled, deleted, and a customer renamed');
});

test('361 documents: one from before v0.4.70, and the documents added', async (t) => {
  startOver(false);
  const history = () => LedgerRecord.history(db);
  const kinds = () => history().acts.map((a) => a.kind);
  const name = posted.PurchaseInvoice;
  const bill = `update PurchaseInvoice set terms = 'x' where name = '${name}'`;
  const row = `update AccountingLedgerEntry set debit = '7' where name = (select min(name) from AccountingLedgerEntry)`;
  t.deepEqual([kinds(), history().documents], [['start'], false]);
  t.deepEqual(after(bill), [], 'a document isn’t known');
  t.equal(after(row).length, 1, 'a ledger row is');
  t.notOk(core!.ledgerRecord!.holds('PurchaseInvoice'));
  await act('again');
  t.deepEqual(
    [kinds(), history().documents],
    [['start', 'accepted', 'start'], false]
  );
  core!.ledgerRecord!.checked('found this');
  await act('documents');
  t.deepEqual([kinds().slice(3), history().documents], [['documents'], true]);
  t.equal(history().checks.length, 1, 'what a check found stays');
  t.deepEqual(now(), []);
  t.deepEqual(after(bill).map(inWords), [
    `changed PurchaseInvoice of ${name} ${DAY}`,
  ]);
  t.equal(after(row).length, 1);
  await act('documents').then(
    () => t.fail('twice'),
    (e: Error) => t.match(e.message, /no record that lacks the documents/)
  );
  t.deepEqual(now(), [], 'and nothing is written by that');
  await act('again');
  t.ok(history().documents, 'accepted: with the documents');
  await act('off');
  t.deepEqual(after(bill), [], 'off');
  await act('start');
  t.ok(history().documents, 'turned on again: with them too');
  t.equal(after(bill).length, 1);
  t.equal(LEDGER_TABLES.length + DOCUMENT_TABLES.length, 18);

  startOver(false);
  db.exec('alter table AccountingLedgerEntry add column x text');
  await act('documents').then(
    () => t.fail('with another shape of the ledger'),
    (e: Error) => t.match(e.message, /changed the tables of the ledger/)
  );
  t.notOk(history().documents, 'that isn’t taken in unseen');
  // Not only this company's close: the list is shared by the specs of a run.
  await closeAll();
});
