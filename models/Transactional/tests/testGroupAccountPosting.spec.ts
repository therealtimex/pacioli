/**
 * Pacioli (lead core2-task r9 item 1): nothing posts into a group account,
 * for every posting document (LedgerPosting.post()); the refusal names the
 * account and where the document took it from. A reversal of an entry
 * already on a group still works, and entriesOnGroupAccounts lists such
 * entries (read-only). Posting content and its hash are unchanged.
 *
 * All names are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import {
  entriesOnGroupAccounts,
  groupAccountReferences,
  GroupAccountError,
} from 'models/Transactional/groupAccounts';
import { postingContentHash } from 'models/posting/postingContent';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

let fyo: Fyo;

const ledgerRows = async (name: string) =>
  (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit', 'reverted'],
    filters: { referenceName: name },
  })) as Any[];

async function journal(
  _label: string,
  lines: { account: string; debit?: number; credit?: number }[]
) {
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: '2026-03-10',
    userRemark: 'group account test',
  });
  for (const l of lines) {
    await je.append('accounts', {
      account: l.account,
      debit: fyo.pesa(l.debit ?? 0),
      credit: fyo.pesa(l.credit ?? 0),
    });
  }
  await je.sync();
  return je;
}

async function refusal(doc: Doc) {
  try {
    await doc.submit();
  } catch (e) {
    return e as Error;
  }
  return null;
}

test('setup: a US company', async (t) => {
  fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Grouse Group Co',
    fiscalYearStart: '2026-01-01',
  } as never);
  await setupInstance(':memory:', options, fyo);
  t.ok(await fyo.db.exists('Account', 'Cash'), 'Cash');
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Grouse Float',
      parentAccount: 'Bank Accounts',
      rootType: 'Asset',
      isGroup: false,
    })
    .sync();
});

test('a journal line on a group: refused, naming the account and the line; nothing posted', async (t) => {
  // "Bank Accounts" is a group in the standard chart.
  const group = (await fyo.db.get('Account', 'Bank Accounts', [
    'isGroup',
  ])) as Any;
  t.ok(group?.isGroup, '"Bank Accounts" is a group');
  const je = await journal('JV-GRP-1', [
    { account: 'Cash', debit: 100 },
    { account: 'Bank Accounts', credit: 100 },
  ]);
  const err = await refusal(je);
  t.ok(err instanceof GroupAccountError, 'a GroupAccountError');
  t.ok(
    (err?.message ?? '').startsWith(
      `JournalEntry ${je.name!} posts to a group account: Bank Accounts (Account Entries row 2 (Account)).`
    ),
    `names the account and the line: ${err?.message ?? ''}`
  );
  t.deepEqual((err as GroupAccountError)?.accounts, ['Bank Accounts']);
  t.deepEqual(await ledgerRows(je.name!), [], 'no ledger entry');
  t.equal(
    Boolean(
      (await fyo.db.get('JournalEntry', je.name!, ['submitted'])).submitted
    ),
    false,
    'still a draft'
  );
});

test('a group from a setting (stock in hand made a group): refused, naming the setting as the source', async (t) => {
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Grouse Widget',
      unit: 'Unit',
      trackItem: true,
      rate: fyo.pesa(10),
    })
    .sync();
  await fyo.doc.getNewDoc('Location', { name: 'Grouse Shed' }).sync();
  // As an import after setup that made the account a group (no open since).
  await fyo.db.update('Account', { name: 'Stock In Hand', isGroup: true });
  const mr = fyo.doc.getNewDoc('StockMovement', {
    movementType: 'MaterialReceipt',
    date: '2026-03-11',
  });
  await mr.append('items', {
    item: 'Grouse Widget',
    toLocation: 'Grouse Shed',
    quantity: 2,
    rate: fyo.pesa(10),
  });
  await mr.sync();
  const err = await refusal(mr);
  t.ok(
    (err?.message ?? '').startsWith(
      `StockMovement ${mr.name!} posts to a group account: Stock In Hand (not on a line: from a setting`
    ),
    `names the account and the setting: ${err?.message ?? ''}`
  );
  t.deepEqual(await ledgerRows(mr.name!), [], 'no ledger entry');
  t.equal(
    await fyo.db.count('StockLedgerEntry', {
      filters: { referenceName: mr.name! },
    }),
    0,
    'no stock ledger entry'
  );
  t.equal(
    Boolean(
      ((await fyo.db.get('StockMovement', mr.name!, ['submitted'])) as Any)
        .submitted
    ),
    false,
    'still a draft'
  );
  await fyo.db.update('Account', { name: 'Stock In Hand', isGroup: false });
});

test('every posting document: an invoice line, a payment field, a receipt and a shipment: refused before anything is written', async (t) => {
  await fyo.doc
    .getNewDoc('Party', { name: 'Grouse Buyer', role: 'Customer' })
    .sync();
  await fyo.doc
    .getNewDoc('Party', { name: 'Grouse Seller', role: 'Supplier' })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Grouse Service',
      rate: fyo.pesa(50),
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
    })
    .sync();
  const groups = ['Direct Income', 'Direct Expenses', 'Bank Accounts'];
  for (const g of groups) {
    t.ok(
      ((await fyo.db.get('Account', g, ['isGroup'])) as Any)?.isGroup,
      `${g} is a group`
    );
  }

  const cases: [string, () => Promise<Doc>, string][] = [
    [
      'SalesInvoice',
      async () => {
        const d = fyo.doc.getNewDoc('SalesInvoice', {
          party: 'Grouse Buyer',
          date: '2026-03-12',
        });
        await d.append('items', { item: 'Grouse Service', quantity: 1 });
        await d.sync();
        (d.items as Doc[])[0].account = 'Direct Income';
        await d.sync();
        return d;
      },
      'Direct Income (Items row 1 (Account))',
    ],
    [
      'PurchaseInvoice',
      async () => {
        const d = fyo.doc.getNewDoc('PurchaseInvoice', {
          party: 'Grouse Seller',
          date: '2026-03-12',
        });
        await d.append('items', { item: 'Grouse Service', quantity: 1 });
        await d.sync();
        (d.items as Doc[])[0].account = 'Direct Expenses';
        await d.sync();
        return d;
      },
      'Direct Expenses (Items row 1 (Account))',
    ],
    [
      'Payment',
      async () => {
        const d = fyo.doc.getNewDoc('Payment', {
          party: 'Grouse Buyer',
          paymentType: 'Receive',
          date: '2026-03-12',
          account: 'Debtors',
          paymentAccount: 'Bank Accounts',
          amount: fyo.pesa(30),
        });
        await d.sync();
        return d;
      },
      'Bank Accounts (field ',
    ],
  ];
  for (const [schema, make, where] of cases) {
    let doc: Doc | null = null;
    let message = '';
    try {
      doc = await make();
      await doc.submit();
    } catch (e) {
      message = String((e as Error).message);
    }
    t.ok(
      doc &&
        message.startsWith(
          `${schema} ${doc.name!} posts to a group account: ${where}`
        ),
      `${schema}: ${message}`
    );
    if (doc?.name) {
      t.deepEqual(await ledgerRows(doc.name), [], `${schema}: no ledger entry`);
      t.equal(
        Boolean(
          ((await fyo.db.get(schema, doc.name, ['submitted'])) as Any).submitted
        ),
        false,
        `${schema}: still a draft`
      );
    }
  }

  // Stock in hand a group after stock is in: the receipt and the shipment.
  const pr = fyo.doc.getNewDoc('StockMovement', {
    movementType: 'MaterialReceipt',
    date: '2026-03-12',
  });
  await pr.append('items', {
    item: 'Grouse Widget',
    toLocation: 'Grouse Shed',
    quantity: 5,
    rate: fyo.pesa(10),
  });
  await pr.sync();
  await pr.submit();
  await fyo.db.update('Account', { name: 'Stock In Hand', isGroup: true });
  for (const schema of ['PurchaseReceipt', 'Shipment']) {
    const d = fyo.doc.getNewDoc(schema, {
      party: schema === 'Shipment' ? 'Grouse Buyer' : 'Grouse Seller',
      date: '2026-03-13',
    });
    await d.append('items', {
      item: 'Grouse Widget',
      location: 'Grouse Shed',
      quantity: 1,
      rate: fyo.pesa(10),
    });
    let message = '';
    try {
      await d.sync();
      await d.submit();
    } catch (e) {
      message = String((e as Error).message);
    }
    t.ok(
      message.startsWith(
        `${schema} ${d.name!} posts to a group account: Stock In Hand (not on a line`
      ),
      `${schema}: ${message}`
    );
    t.deepEqual(await ledgerRows(d.name!), [], `${schema}: no ledger entry`);
    t.equal(
      Boolean(
        ((await fyo.db.get(schema, d.name!, ['submitted'])) as Any).submitted
      ),
      false,
      `${schema}: still a draft`
    );
  }
  await fyo.db.update('Account', { name: 'Stock In Hand', isGroup: false });
});

test('an entry already on a group (a leaf made a group since): listed, and its cancel is not refused', async (t) => {
  const je = await journal('JV-GRP-2', [
    { account: 'Cash', debit: 40 },
    { account: 'Grouse Float', credit: 40 },
  ]);
  await je.submit();
  t.deepEqual(await entriesOnGroupAccounts(fyo), [], 'none listed before');
  await fyo.db.update('Account', { name: 'Grouse Float', isGroup: true });
  const listed = await entriesOnGroupAccounts(fyo);
  t.deepEqual(
    listed.map((e) => [
      e.account,
      e.referenceType,
      e.referenceName,
      fyo.pesa(e.debit).float,
      fyo.pesa(e.credit).float,
    ]),
    [['Grouse Float', 'JournalEntry', je.name!, 0, 40]],
    'listed: the document, the account, its amounts'
  );
  const accountsBefore = await fyo.db.count('Account');
  let error = '';
  try {
    await (await fyo.doc.getDoc('JournalEntry', je.name!)).cancel();
  } catch (e) {
    error = String((e as Error).message);
  }
  t.equal(error, '', 'the cancel posts its reversal');
  t.deepEqual(await entriesOnGroupAccounts(fyo), [], 'none listed after');
  t.equal(
    await fyo.db.count('Account'),
    accountsBefore,
    'nothing changed by the list'
  );
  await fyo.db.update('Account', { name: 'Grouse Float', isGroup: false });
});

test('posting content and its hash are unchanged by the check', async (t) => {
  const je = await journal('JV-GRP-3', [
    { account: 'Cash', debit: 25 },
    { account: 'Grouse Float', credit: 25 },
  ]);
  // The same hash with the posting code of e5ebb1a5 (before the check).
  t.equal(
    postingContentHash(je),
    '3a4afdd5960d84341d0ee510610bb4962a639f9c521797f770c55411b24172ce',
    'the hash, as at e5ebb1a5'
  );
  await je.submit();
  t.equal(
    (await ledgerRows(je.name!)).filter((r) => !r.reverted).length,
    2,
    'posts'
  );
});

test('a cash payment defaults to a cash account that is not a group (Frappe Books took "Cash In Hand")', async (t) => {
  const p = fyo.doc.getNewDoc('Payment', {
    party: 'Grouse Buyer',
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    date: '2026-03-14',
  });
  await p.set('amount', fyo.pesa(12));
  await p.sync();
  t.equal(p.paymentAccount, 'Cash', 'Cash, the leaf');
  await p.submit();
  t.deepEqual(
    (await ledgerRows(p.name!)).map((r) => r.account).sort(),
    ['Cash', 'Debtors'],
    'posts Dr Cash / Cr Debtors'
  );
});

test('settings and masters naming a group are listed (read-only)', async (t) => {
  t.deepEqual(await groupAccountReferences(fyo), [], 'none in a new company');
  await fyo.db.update('Account', { name: 'Sales', isGroup: true });
  await fyo.db.update('Account', { name: 'Stock In Hand', isGroup: true });
  const refs = (await groupAccountReferences(fyo)).map((r) => [
    r.schemaName,
    r.name,
    r.fieldname,
    r.account,
  ]);
  t.deepEqual(
    refs.filter(([s]) => s === 'InventorySettings' || s === 'Item'),
    [
      [
        'InventorySettings',
        'InventorySettings',
        'stockInHand',
        'Stock In Hand',
      ],
      ['Item', 'Grouse Service', 'incomeAccount', 'Sales'],
      ['Item', 'Grouse Widget', 'incomeAccount', 'Sales'],
    ],
    `listed: ${JSON.stringify(refs)}`
  );
  await fyo.db.update('Account', { name: 'Sales', isGroup: false });
  await fyo.db.update('Account', { name: 'Stock In Hand', isGroup: false });
  t.deepEqual(
    await groupAccountReferences(fyo),
    [],
    'none once they are leaves'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
