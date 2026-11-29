/**
 * Pacioli (#36, lead core2-task r5; verifier-2 r13): a child row saved or
 * deleted on its own, not through its parent's save, is refused when the
 * parent is stored as submitted or cancelled (fyo/model/doc.ts
 * _assertParentNotPosted). Before, `getNewDoc(child, { parent }).sync()`
 * added a line to a posted invoice or journal entry, or a source file,
 * past every guard in the parent's validate.
 *
 * The core's own paths still work: a parent's save writes its children
 * through the database layer (a payment updating a posted invoice's
 * outstanding, a cancel), and a draft's rows change freely.
 */
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { Doc } from 'fyo/model/doc';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

async function refused(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (e) {
    return String((e as Error)?.message ?? e);
  }
  return 'accepted';
}

// A fresh object each time: append() fills parent and name into the
// object it is given.
const file = () => ({
  sha256: 'a'.repeat(64),
  fileName: 'scan.pdf',
  mediaType: 'application/pdf',
  bytes: 1234,
});
let sinv: Doc;
let je: Doc;

test('setup: a posted invoice and a posted journal entry', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, { name: 'Guard Pen', rate: 100, for: 'Both' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Guard Customer', role: 'Customer' })
    .sync();
  sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    account: 'Debtors',
    date: new Date(),
  });
  await sinv.set('party', 'Guard Customer');
  await sinv.append('items', { item: 'Guard Pen', rate: 100, quantity: 2 });
  await sinv.append('sourceFiles', file());
  await sinv.sync();
  await sinv.submit();

  je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(),
  });
  await je.append('accounts', { account: 'Cash', debit: fyo.pesa(50) });
  await je.append('accounts', { account: 'Sales', credit: fyo.pesa(50) });
  await je.sync();
  await je.submit();
  t.ok(sinv.submitted && je.submitted, 'both posted');
});

test('a posted parent: a child row saved on its own is refused', async (t) => {
  const item = await refused(() =>
    fyo.doc
      .getNewDoc(ModelNameEnum.SalesInvoiceItem, {
        parent: sinv.name,
        parentSchemaName: ModelNameEnum.SalesInvoice,
        parentFieldname: 'items',
        item: 'Guard Pen',
        rate: 999,
        quantity: 1,
      })
      .sync()
  );
  t.ok(
    /cannot be saved on its own.*SalesInvoice .* is submitted/.test(item),
    `SalesInvoiceItem: ${item.slice(0, 90)}`
  );
  const noSchema = await refused(() =>
    fyo.doc
      .getNewDoc(ModelNameEnum.SalesInvoiceItem, {
        parent: sinv.name,
        item: 'Guard Pen',
        rate: 999,
        quantity: 1,
      })
      .sync()
  );
  t.ok(/cannot be saved on its own/.test(noSchema), 'also without parentSchemaName (found from the schemas)');
  const line = await refused(() =>
    fyo.doc
      .getNewDoc(ModelNameEnum.JournalEntryAccount, {
        parent: je.name,
        parentSchemaName: ModelNameEnum.JournalEntry,
        parentFieldname: 'accounts',
        account: 'Cash',
        debit: fyo.pesa(1),
      })
      .sync()
  );
  t.ok(/cannot be saved on its own.*JournalEntry/.test(line), `JournalEntryAccount: ${line.slice(0, 90)}`);
  const source = await refused(() =>
    fyo.doc
      .getNewDoc(ModelNameEnum.SourceFileLink, {
        parent: sinv.name,
        ...file(),
        sha256: 'b'.repeat(64),
        fileName: 'extra.pdf',
      })
      .sync()
  );
  t.ok(/cannot be saved on its own/.test(source), `SourceFileLink: ${source.slice(0, 90)}`);

  const items = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoiceItem, {
    fields: ['name'],
    filters: { parent: sinv.name! },
  })) as { name: string }[];
  const lines = await fyo.db.count(ModelNameEnum.JournalEntryAccount, {
    filters: { parent: je.name! },
  });
  const files = await fyo.db.count(ModelNameEnum.SourceFileLink, {
    filters: { parent: sinv.name! },
  });
  t.deepEqual([items.length, lines, files], [1, 2, 1], 'nothing was added');

  // A child doc's own delete() does nothing (upstream canDelete is false
  // for child schemas); the guard covers it too, should that change.
  const row = await fyo.doc.getDoc(ModelNameEnum.SalesInvoiceItem, items[0].name);
  await row.delete();
  t.ok(
    await fyo.db.exists(ModelNameEnum.SalesInvoiceItem, items[0].name),
    "a posted invoice's row deleted on its own: still there"
  );
});

test("the core's own paths still work", async (t) => {
  const pay = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: 'Guard Customer',
    paymentType: 'Receive',
    date: new Date(),
    account: 'Debtors',
    paymentAccount: 'Cash',
    paymentMethod: 'Cash',
    amount: fyo.pesa(200),
  });
  await pay.append('for', {
    referenceType: ModelNameEnum.SalesInvoice,
    referenceName: sinv.name,
    amount: fyo.pesa(200),
  });
  await pay.sync();
  await pay.submit();
  const outstanding = (await fyo.getValue(
    ModelNameEnum.SalesInvoice,
    sinv.name!,
    'outstandingAmount'
  )) as { isZero(): boolean };
  t.ok(outstanding.isZero(), 'a payment updates the posted invoice (outstanding 0)');

  await je.cancel();
  t.equal(
    await fyo.getValue(ModelNameEnum.JournalEntry, je.name!, 'cancelled'),
    true,
    'a posted journal entry is cancelled'
  );

  const draft = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    account: 'Debtors',
    date: new Date(),
  });
  await draft.set('party', 'Guard Customer');
  await draft.append('items', { item: 'Guard Pen', rate: 100, quantity: 1 });
  await draft.sync();
  const own = await refused(() =>
    fyo.doc
      .getNewDoc(ModelNameEnum.SourceFileLink, {
        parent: draft.name,
        parentSchemaName: ModelNameEnum.SalesInvoice,
        parentFieldname: 'sourceFiles',
        ...file(),
      })
      .sync()
  );
  t.equal(own, 'accepted', "a draft's child row may still be saved on its own");
});

closeTestFyo(fyo, __filename);
