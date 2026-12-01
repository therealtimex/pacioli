/**
 * Pacioli (#54): the books-sound rules (tests/booksSound.ts) hold on a sound
 * company and each one fires on its own kind of damage, written as raw rows
 * and removed again. Synthetic test company (India chart).
 */
import {
  LedgerMigrationWriter,
  runLedgerMigration,
} from 'models/posting/ledgerGuard';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import {
  assertBooksSound,
  booksProblems,
  BooksRule,
  clearBooksExemptions,
  exemptBooksRule,
} from './booksSound';
import { closeTestFyo, getTestFyo, setupTestFyo } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const leaf = async (filters: Record<string, unknown>) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { isGroup: false, ...filters },
      limit: 1,
    })) as Any[]
  )[0].name as string;
const rules = async () => (await booksProblems(fyo)).map((p) => p.rule);
// Damage is written the one way the ledger guard allows: an audited ledger
// migration.
let n = 0;
const migrate = (fn: (w: LedgerMigrationWriter) => Promise<void>) =>
  runLedgerMigration(
    fyo,
    {
      name: 'books-sound-self-test',
      reason: 'damage for the rule check',
      by: 'testBooksSound',
    },
    fn
  );
const meta = {
  createdBy: 'testBooksSound',
  modifiedBy: 'testBooksSound',
  created: '2026-01-15T00:00:00.000Z',
  modified: '2026-01-15T00:00:00.000Z',
};
const row = async (fields: Record<string, unknown>) => {
  const name = `ZZ-BOOKS-${++n}`;
  await migrate(async (w) => {
    await w.insert({
      name,
      date: '2026-01-15',
      debit: 0,
      credit: 0,
      reverted: false,
      ...meta,
      ...fields,
    } as Any);
  });
  return name;
};
const drop = async (schema: string, names: string[]) => {
  if (schema === ModelNameEnum.AccountingLedgerEntry) {
    await migrate(async (w) => {
      for (const name of names) {
        await w.delete(name);
      }
    });
    return;
  }
  for (const name of names) {
    await fyo.db.delete(schema, name);
  }
};

let receivable = '';
let income = '';
test('a sound company: a posted invoice, a part payment, an advance; no problem', async (t) => {
  receivable = await leaf({ accountType: 'Receivable' });
  income = await leaf({ rootType: 'Income' });
  await fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Books Customer',
      role: 'Customer',
      defaultAccount: receivable,
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Books Service',
      rate: fyo.pesa(100),
      for: 'Sales',
      incomeAccount: income,
      itemType: 'Service',
    })
    .sync();
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Books Customer',
    account: receivable,
    date: '2026-01-10',
  });
  await inv.append('items', {
    item: 'Books Service',
    quantity: 2,
    rate: fyo.pesa(100),
  });
  await inv.sync();
  await inv.submit();
  const pay = (await (inv as Any).getPayment()) as Any;
  await pay.set('amount', fyo.pesa(50));
  // (Doc.set on a table appends: set the allocation row it already has.)
  await pay.for[0].set('amount', fyo.pesa(50));
  await pay.sync();
  await pay.submit();
  // An advance: received, allocated to nothing.
  const cash = await leaf({ accountType: 'Cash' });
  const advance = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: 'Books Customer',
    paymentType: 'Receive',
    account: receivable,
    paymentAccount: cash,
    amount: fyo.pesa(30),
    date: '2026-01-12',
  });
  await advance.sync();
  await advance.submit();
  t.deepEqual(await rules(), [], 'no problem');
});

test('R1: a voucher whose live rows do not balance', async (t) => {
  const a = await row({
    account: income,
    credit: 10,
    referenceType: 'JournalEntry',
    referenceName: 'JV-ZZ1',
  });
  t.deepEqual(await rules(), ['R1'], 'R1 only');
  await drop(ModelNameEnum.AccountingLedgerEntry, [a]);
});

test('R2: a reverted row with no reversal, and a reversal that does not mirror', async (t) => {
  const a = await row({
    account: income,
    credit: 5,
    reverted: true,
    referenceType: 'JournalEntry',
    referenceName: 'JV-ZZ2',
  });
  t.deepEqual(await rules(), ['R2'], 'no reversal: R2');
  const b = await row({
    account: income,
    debit: 4,
    reverted: true,
    reverts: a,
    referenceType: 'JournalEntry',
    referenceName: 'JV-ZZ2',
  });
  t.deepEqual(await rules(), ['R2'], 'amounts not swapped: R2');
  // `reverts` is a foreign key: the reversal goes first.
  await drop(ModelNameEnum.AccountingLedgerEntry, [b, a]);
});

test('R3: ledger rows on a draft invoice', async (t) => {
  const draft = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Books Customer',
    account: receivable,
    date: '2026-01-11',
  });
  await draft.append('items', {
    item: 'Books Service',
    quantity: 1,
    rate: fyo.pesa(100),
  });
  await draft.sync();
  const a = await row({
    account: income,
    debit: 1,
    referenceType: 'SalesInvoice',
    referenceName: draft.name,
  });
  const b = await row({
    account: income,
    credit: 1,
    referenceType: 'SalesInvoice',
    referenceName: draft.name,
  });
  t.deepEqual(await rules(), ['R3'], 'R3 only');
  await drop(ModelNameEnum.AccountingLedgerEntry, [a, b]);
  await draft.delete();
});

test('R4: a receivable movement no document accounts for', async (t) => {
  const a = await row({
    account: receivable,
    party: 'Books Customer',
    debit: 7,
    referenceType: 'JournalEntry',
    referenceName: 'JV-ZZ4',
  });
  const b = await row({
    account: income,
    credit: 7,
    referenceType: 'JournalEntry',
    referenceName: 'JV-ZZ4',
  });
  const found = await booksProblems(fyo);
  t.deepEqual(
    found.map((p) => p.rule),
    ['R4'],
    'R4 only'
  );
  t.ok(
    found[0]?.detail.includes('Books Customer'),
    `names the party: ${found[0]?.detail}`
  );
  await drop(ModelNameEnum.AccountingLedgerEntry, [a, b]);
});

test('R5: stock ledger value with no stock account movement', async (t) => {
  await fyo.db.insert(ModelNameEnum.StockLedgerEntry, {
    name: 'ZZ-SLE-1',
    date: '2026-01-15',
    item: 'Books Service',
    rate: 3,
    quantity: 1,
    value: 3,
    referenceType: 'StockMovement',
    referenceName: 'SMOV-ZZ5',
    ...meta,
  });
  t.deepEqual(await rules(), ['R5'], 'R5 only');
  await drop(ModelNameEnum.StockLedgerEntry, ['ZZ-SLE-1']);
});

test('R5 only with a stock ledger (lead r30 C): a journal to stock alone is periodic inventory', async (t) => {
  const stock = await leaf({ accountType: 'Stock' });
  const a = await row({
    account: stock,
    debit: 7,
    referenceType: 'JournalEntry',
    referenceName: 'JV-ZZ7',
  });
  const b = await row({
    account: income,
    credit: 7,
    referenceType: 'JournalEntry',
    referenceName: 'JV-ZZ7',
  });
  t.deepEqual(
    await rules(),
    [],
    'no stock ledger: a journal to the stock account is not R5'
  );
  await fyo.db.insert(ModelNameEnum.StockLedgerEntry, {
    name: 'ZZ-SLE-7',
    date: '2026-01-15',
    item: 'Books Service',
    rate: 0,
    quantity: 1,
    value: 0,
    referenceType: 'StockMovement',
    referenceName: 'SMOV-ZZ7',
    ...meta,
  });
  t.deepEqual(
    await rules(),
    ['R5'],
    'with a stock ledger, the same journal straight to stock is caught'
  );
  await drop(ModelNameEnum.StockLedgerEntry, ['ZZ-SLE-7']);
  await drop(ModelNameEnum.AccountingLedgerEntry, [a, b]);
});

test('exemptions: an exempt rule is not reported; a stale one is; BOOKS_SOUND=on throws', async (t) => {
  const before = process.env.BOOKS_SOUND;
  process.env.BOOKS_SOUND = 'on';
  try {
    const a = await row({
      account: income,
      credit: 10,
      referenceType: 'JournalEntry',
      referenceName: 'JV-ZZ6',
    });
    let thrown = '';
    try {
      await assertBooksSound(fyo, 'self');
    } catch (e) {
      thrown = (e as Error).message;
    }
    t.ok(thrown.includes('R1'), `on: thrown (${thrown})`);
    exemptBooksRule(fyo, 'R1' as BooksRule, 'self-test: an unbalanced voucher');
    t.deepEqual(
      await assertBooksSound(fyo, 'self'),
      [],
      'R1 exempt: nothing reported'
    );
    await drop(ModelNameEnum.AccountingLedgerEntry, [a]);
    let stale = '';
    try {
      await assertBooksSound(fyo, 'self');
    } catch (e) {
      stale = (e as Error).message;
    }
    t.ok(stale.includes('stale exemption: R1'), `stale: ${stale}`);
  } finally {
    clearBooksExemptions(fyo);
    // Unset, not the string "undefined" (process.env stores strings), or
    // every later spec in this tape process would run with it.
    if (before === undefined) delete process.env.BOOKS_SOUND;
    else process.env.BOOKS_SOUND = before;
  }
  t.deepEqual(await rules(), [], 'sound again');
});

const envAtStart = process.env.BOOKS_SOUND;
test('the mode: left as found, and a stray value fails safe (lead r35, the hook on)', async (t) => {
  t.equal(
    process.env.BOOKS_SOUND,
    envAtStart,
    'the earlier test left BOOKS_SOUND as it found it (not the string "undefined")'
  );
  const before = process.env.BOOKS_SOUND;
  process.env.BOOKS_SOUND = 'repot';
  const a = await row({
    account: income,
    credit: 3,
    referenceType: 'JournalEntry',
    referenceName: 'JV-ZZ9',
  });
  let thrown = '';
  try {
    await assertBooksSound(fyo, 'self');
  } catch (e) {
    thrown = (e as Error).message;
  } finally {
    if (before === undefined) delete process.env.BOOKS_SOUND;
    else process.env.BOOKS_SOUND = before;
  }
  await drop(ModelNameEnum.AccountingLedgerEntry, [a]);
  t.ok(
    thrown.includes('R1'),
    `a mistyped mode ("repot") fails the close: ${thrown}`
  );
});

closeTestFyo(fyo, __filename);
