/**
 * Pacioli (#54 item 1, lead core2-task r30): a submit (and a cancel) is all
 * or nothing. Doc.submit stores `submitted`, then posts; a refusal while
 * posting left the document stored as submitted with no ledger rows
 * (testForeignCurrency's PAY-1001). Each kind is pinned: a Payment and the
 * invoices refused for a foreign account, a journal entry whose ledger
 * write fails part-way, and a cancel whose reversal fails part-way.
 * Synthetic VND company (TT133); names and figures made up (rule 9).
 */
import { accountName, setupVnTestFyo } from 'agent-tools/tests/vnFixture';
import type { Doc } from 'fyo/model/doc';
import { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const refused = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    return `${String((e as Any).code ?? '')} ${(e as Error).message}`;
  }
  return 'not refused';
};
/** What is stored: the flags, and the ledger rows (live and reverted). */
const stored = async (schema: string, name: string) => {
  const [row] = (await fyo.db.getAllRaw(schema, {
    fields: ['submitted', 'cancelled'],
    filters: { name },
  })) as Any[];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['reverted'],
    filters: { referenceType: schema, referenceName: name },
  })) as Any[];
  return {
    submitted: !!Number(row.submitted),
    cancelled: !!Number(row.cancelled),
    rows: rows.length,
    reverted: rows.filter((r) => Number(r.reverted)).length,
  };
};
/** Runs `fn` with LedgerPosting[method] writing, then failing. */
const failingAfterWrite = async (
  method: '_sync' | '_syncReverse',
  fn: () => Promise<unknown>
) => {
  const proto = LedgerPosting.prototype as Any;
  const original = proto[method];
  proto[method] = async function (this: unknown, ...args: unknown[]) {
    await original.apply(this, args);
    throw new Error('simulated: the disk failed after the ledger rows');
  };
  try {
    return await refused(fn);
  } finally {
    proto[method] = original;
  }
};

let usdBank = '';
let usdReceivable = '';
test('masters: a customer, a VND service, two USD accounts', async () => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Khách Toàn Vẹn',
      role: 'Both',
      defaultAccount: accountName('131'),
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Dịch vụ Toàn Vẹn',
      rate: fyo.pesa(100000),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: accountName('5113-05'),
      expenseAccount: accountName('64227'),
    })
    .sync();
  for (const [name, parent, accountType] of [
    ['1122-09 - Ngân hàng thử (USD)', '1122', 'Bank'],
    ['131-09 - Phải thu thử (USD)', '131', 'Receivable'],
  ]) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Account, {
        name,
        parentAccount: accountName(parent),
        rootType: 'Asset',
        accountType,
        isGroup: false,
        currency: 'USD',
      })
      .sync();
  }
  usdBank = '1122-09 - Ngân hàng thử (USD)';
  usdReceivable = '131-09 - Phải thu thử (USD)';
});

test('a Payment refused for a foreign account stays a draft, and can be fixed and posted', async (t) => {
  const pay = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: 'Khách Toàn Vẹn',
    paymentType: 'Receive',
    date: '2026-05-02',
    account: accountName('131'),
    paymentAccount: usdBank,
    amount: fyo.pesa(1000000),
    paymentMethod: 'Bank',
    referenceId: 'TT-AON-1',
    clearanceDate: '2026-05-02',
  }) as Doc;
  await pay.sync();
  t.match(
    await refused(() => pay.submit()),
    /^FOREIGN_ACCOUNT_NEEDS_JOURNAL /,
    'refused: FOREIGN_ACCOUNT_NEEDS_JOURNAL'
  );
  t.deepEqual(
    await stored(ModelNameEnum.Payment, pay.name!),
    { submitted: false, cancelled: false, rows: 0, reverted: 0 },
    'stored: a draft, no ledger rows'
  );
  t.equal(pay.submitted, false, 'this instance says draft too');
  await pay.set('paymentAccount', accountName('1121-02'));
  await pay.sync();
  await pay.submit();
  t.deepEqual(
    await stored(ModelNameEnum.Payment, pay.name!),
    { submitted: true, cancelled: false, rows: 2, reverted: 0 },
    'fixed on the same instance (no stale `modified`), then posted'
  );
});

test('a sales and a purchase invoice refused for a foreign account stay drafts', async (t) => {
  for (const schema of [
    ModelNameEnum.SalesInvoice,
    ModelNameEnum.PurchaseInvoice,
  ]) {
    const inv = fyo.doc.getNewDoc(schema, {
      party: 'Khách Toàn Vẹn',
      date: '2026-05-03',
      account: usdReceivable,
    }) as Doc;
    await (inv as Any).append('items', {
      item: 'Dịch vụ Toàn Vẹn',
      quantity: 1,
    });
    await inv.sync();
    t.match(
      await refused(() => inv.submit()),
      /^FOREIGN_ACCOUNT_NEEDS_JOURNAL /,
      `${schema}: refused`
    );
    t.deepEqual(
      await stored(schema, inv.name!),
      { submitted: false, cancelled: false, rows: 0, reverted: 0 },
      `${schema}: a draft, no ledger rows`
    );
  }
});

let je = '';
test('a journal entry whose ledger write fails part-way: nothing stored', async (t) => {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-05-04',
  }) as Any;
  await doc.append('accounts', {
    account: accountName('64227'),
    debit: fyo.pesa(500000),
  });
  await doc.append('accounts', {
    account: accountName('1111'),
    credit: fyo.pesa(500000),
  });
  await doc.sync();
  je = doc.name;
  t.match(
    await failingAfterWrite('_sync', () => doc.submit()),
    /simulated: the disk failed/,
    'the failure surfaces'
  );
  t.deepEqual(
    await stored(ModelNameEnum.JournalEntry, je),
    { submitted: false, cancelled: false, rows: 0, reverted: 0 },
    'a draft, and the rows written before the failure are gone'
  );
  await doc.submit();
  t.deepEqual(
    await stored(ModelNameEnum.JournalEntry, je),
    { submitted: true, cancelled: false, rows: 2, reverted: 0 },
    'submitted again: posted once'
  );
});

test('a cancel whose reversal fails part-way: still submitted, rows untouched', async (t) => {
  const doc = (await fyo.doc.getDoc(ModelNameEnum.JournalEntry, je, {
    skipDocumentCache: true,
  })) as Doc;
  t.match(
    await failingAfterWrite('_syncReverse', () => doc.cancel()),
    /simulated: the disk failed/,
    'the failure surfaces'
  );
  t.deepEqual(
    await stored(ModelNameEnum.JournalEntry, je),
    { submitted: true, cancelled: false, rows: 2, reverted: 0 },
    'not cancelled; no reversal rows; nothing marked reverted'
  );
  t.equal(doc.cancelled, false, 'this instance says not cancelled');
  await doc.cancel();
  t.deepEqual(
    await stored(ModelNameEnum.JournalEntry, je),
    { submitted: true, cancelled: true, rows: 4, reverted: 4 },
    'cancelled again: reversed once'
  );
});

test('after a refused submit, a settings document held from before is still the one in use', async (t) => {
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  const pay = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: 'Khách Toàn Vẹn',
    paymentType: 'Receive',
    date: '2026-05-06',
    account: accountName('131'),
    paymentAccount: usdBank,
    amount: fyo.pesa(1000),
    paymentMethod: 'Bank',
    referenceId: 'TT-AON-2',
    clearanceDate: '2026-05-06',
  }) as Doc;
  await pay.sync();
  t.match(
    await refused(() => pay.submit()),
    /^FOREIGN_ACCOUNT_NEEDS_JOURNAL /,
    'refused (rolled back)'
  );
  t.equal(
    await fyo.doc.getDoc(ModelNameEnum.AccountingSettings),
    settings,
    'getDoc returns the same settings instance'
  );
  t.equal(fyo.singles.AccountingSettings, settings, 'and fyo.singles holds it');
  const before = !!settings.enablePartialPayment;
  await settings.setAndSync('enablePartialPayment', !before);
  t.equal(
    !!fyo.singles.AccountingSettings!.enablePartialPayment,
    !before,
    'a change through it is what the rest of the app reads'
  );
  await settings.setAndSync('enablePartialPayment', before);
});

test('cleanup', async () => {
  await fyo.close();
});
