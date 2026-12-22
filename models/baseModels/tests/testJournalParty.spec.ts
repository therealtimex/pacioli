/**
 * Spike 04 r2, lead decision 1: a party on journal-entry lines on
 * receivable and payable accounts. Synthetic company and figures (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import type { Party } from 'models/baseModels/Party/Party';
import { ModelNameEnum } from 'models/types';
import { postingContent } from 'models/posting/postingContent';
import test, { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
const AR = '131 - Phải thu của khách hàng';
const AP = '331 - Phải trả cho người bán';
const SALES = '5113 - Doanh thu cung cấp dịch vụ';
const ADMIN = '6422 - Chi phí quản lý doanh nghiệp';
const CAPITAL = '4111 - Vốn góp của chủ sở hữu';

type Row = Record<string, unknown>;

function journal(day: string, accounts: Row[]) {
  return fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts,
  } as DocValueMap);
}

async function post(day: string, accounts: Row[]) {
  const je = journal(day, accounts);
  await je.sync();
  await je.submit();
  return je;
}

async function rows(name: string) {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'party', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as Row[]
  )
    .map(
      (r) =>
        `${String(r.account).split(' - ')[0]} ${String(r.party || '-')} ${fyo
          .pesa(r.debit as string)
          .sub(r.credit as string)
          .round(0)}`
    )
    .sort();
}

async function outstanding(party: string) {
  const doc = await fyo.doc.getDoc(ModelNameEnum.Party, party, {
    skipDocumentCache: true,
  });
  return (doc.outstandingAmount as { round(n: number): string }).round(0);
}

async function refused(t: Test, accounts: Row[], code: string, msg: string) {
  const je = journal('2026-02-01', accounts);
  try {
    await je.sync();
    t.fail(`${msg}: saved`);
  } catch (error) {
    t.equal((error as { code?: string }).code, code, `${msg}: ${code}`);
  }
}

test('setup: VN company, a customer, a supplier, one that is both', async (t) => {
  await setupVietnam(fyo);
  for (const [name, role] of [
    ['Khách hàng A', 'Customer'],
    ['Khách hàng B', 'Customer'],
    ['Nhà cung cấp C', 'Supplier'],
    ['Đối tác D', 'Both'],
  ]) {
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();
  }

  t.ok(await fyo.db.exists(ModelNameEnum.Party, 'Đối tác D'));
});

test('opening balances by party post to the ledger row and count as outstanding', async (t) => {
  const je = await post('2026-01-01', [
    { account: AR, party: 'Khách hàng A', debit: fyo.pesa(10000000) },
    { account: AR, party: 'Khách hàng B', debit: fyo.pesa(3000000) },
    { account: AR, party: 'Khách hàng A', debit: fyo.pesa(500000) },
    { account: AP, party: 'Nhà cung cấp C', credit: fyo.pesa(4000000) },
    { account: CAPITAL, credit: fyo.pesa(9500000) },
  ]);
  t.deepEqual(
    await rows(je.name!),
    [
      '131 Khách hàng A 10500000',
      '131 Khách hàng B 3000000',
      '331 Nhà cung cấp C -4000000',
      '4111 - -9500000',
    ],
    'one 131 row per party; the party is on the row'
  );
  t.equal(await outstanding('Khách hàng A'), '10500000', 'A owes 10,500,000');
  t.equal(await outstanding('Khách hàng B'), '3000000', 'B owes 3,000,000');
  t.equal(
    await outstanding('Nhà cung cấp C'),
    '4000000',
    'C is owed 4,000,000'
  );
});

test('a party that is both: receivable less payable', async (t) => {
  await post('2026-01-05', [
    { account: AR, party: 'Đối tác D', debit: fyo.pesa(2000000) },
    { account: SALES, credit: fyo.pesa(2000000) },
  ]);
  const je = await post('2026-01-06', [
    { account: ADMIN, debit: fyo.pesa(700000) },
    { account: AP, party: 'Đối tác D', credit: fyo.pesa(700000) },
  ]);
  t.equal(await outstanding('Đối tác D'), '1300000', '2,000,000 − 700,000');

  await je.cancel();
  t.equal(
    await outstanding('Đối tác D'),
    '2000000',
    'cancelling the payable entry restores 2,000,000'
  );
});

test('a party adds to its invoices', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Dịch vụ',
      rate: fyo.pesa(1000000),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: SALES,
      expenseAccount: ADMIN,
    })
    .sync();
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Khách hàng B',
    account: AR,
    date: parseCalendarDate('2026-01-10'),
    items: [{ item: 'Dịch vụ', rate: fyo.pesa(1000000), quantity: 1 }],
  } as DocValueMap);
  await inv.sync();
  await inv.submit();
  t.equal(
    await outstanding('Khách hàng B'),
    '4000000',
    'B: 3,000,000 opening + 1,000,000 invoice'
  );

  // B pays 1,000,000 against the opening balance, by journal.
  await post('2026-01-20', [
    { account: '1111 - Tiền Việt Nam', debit: fyo.pesa(1000000) },
    { account: AR, party: 'Khách hàng B', credit: fyo.pesa(1000000) },
  ]);
  t.equal(await outstanding('Khách hàng B'), '3000000', 'B: 3,000,000 left');
});

// core-verify s04r2 R2: an ordinary payment settles a journal-entry balance
// (a payment cannot reference a journal entry), so the party's unallocated
// payments count too, and outstanding equals the party's ledger balance.
const CASH = '1111 - Tiền Việt Nam';

async function partyBalance(party: string, account: string) {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit'],
      filters: { party, account, reverted: false },
    })) as Row[]
  )
    .reduce(
      (a, r) => a.add(r.debit as string).sub(r.credit as string),
      fyo.pesa(0)
    )
    .round(0);
}

async function pay(
  party: string,
  type: 'Receive' | 'Pay',
  amount: number,
  invoice?: { schema: ModelNameEnum; name: string }
) {
  const receive = type === 'Receive';
  const payment = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party,
    paymentType: type,
    date: parseCalendarDate('2026-02-10'),
    account: receive ? AR : CASH,
    paymentAccount: receive ? CASH : AP,
    paymentMethod: 'Cash',
    amount: fyo.pesa(amount),
    ...(invoice
      ? {
          for: [
            {
              referenceType: invoice.schema,
              referenceName: invoice.name,
              amount: fyo.pesa(amount),
            },
          ],
        }
      : {}),
  } as DocValueMap);
  await payment.sync();
  await payment.submit();
  return payment;
}

test('R2: a payment settles a journal-entry balance', async (t) => {
  for (const [name, role] of [
    ['Khách hàng E', 'Customer'],
    ['Nhà cung cấp F', 'Supplier'],
  ]) {
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();
  }

  await post('2026-02-01', [
    { account: AR, party: 'Khách hàng E', debit: fyo.pesa(250000) },
    { account: SALES, credit: fyo.pesa(250000) },
  ]);
  t.deepEqual(
    [await outstanding('Khách hàng E'), await partyBalance('Khách hàng E', AR)],
    ['250000', '250000'],
    'E: a 250,000 journal receivable'
  );

  const receipt = await pay('Khách hàng E', 'Receive', 250000);
  t.deepEqual(
    [await outstanding('Khách hàng E'), await partyBalance('Khách hàng E', AR)],
    ['0', '0'],
    'an unallocated receipt of 250,000 settles it: outstanding 0, 131 0'
  );

  // An invoice paid against itself is counted once.
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Khách hàng E',
    account: AR,
    date: parseCalendarDate('2026-02-05'),
    items: [{ item: 'Dịch vụ', rate: fyo.pesa(100000), quantity: 1 }],
  } as DocValueMap);
  await inv.sync();
  await inv.submit();
  t.equal(
    await outstanding('Khách hàng E'),
    '100000',
    'E: an invoice of 100,000'
  );
  await pay('Khách hàng E', 'Receive', 100000, {
    schema: ModelNameEnum.SalesInvoice,
    name: inv.name!,
  });
  t.deepEqual(
    [await outstanding('Khách hàng E'), await partyBalance('Khách hàng E', AR)],
    ['0', '0'],
    'paid against the invoice: counted once'
  );

  await receipt.cancel();
  t.deepEqual(
    [await outstanding('Khách hàng E'), await partyBalance('Khách hàng E', AR)],
    ['250000', '250000'],
    'the receipt cancelled: 250,000 again'
  );

  // A supplier: a journal payable of 400,000, 150,000 paid on account.
  await post('2026-02-01', [
    { account: ADMIN, debit: fyo.pesa(400000) },
    { account: AP, party: 'Nhà cung cấp F', credit: fyo.pesa(400000) },
  ]);
  await pay('Nhà cung cấp F', 'Pay', 150000);
  t.deepEqual(
    [
      await outstanding('Nhà cung cấp F'),
      await partyBalance('Nhà cung cấp F', AP),
    ],
    ['250000', '-250000'],
    'F: 250,000 still owed (331 credit 250,000)'
  );
});

// core-verify s04r2 round 2: before issue 271 the type followed the party's
// role, so an older file can hold a payment on account with a type that does
// not match its direction (a payment to a Both party's 331 drafted from a
// bank line was a Receive with account 1121 and paymentAccount 331). The
// party account is found by its side of the posting, not by the type.
async function onAccount(
  party: string,
  type: 'Receive' | 'Pay',
  account: string,
  paymentAccount: string,
  amount: number
) {
  const payment = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party,
    paymentType: type,
    date: parseCalendarDate('2026-02-12'),
    account,
    paymentAccount,
    paymentMethod: 'Cash',
    amount: fyo.pesa(amount),
  } as DocValueMap);
  await payment.sync();
  await payment.submit();
  // As an older file stored it, and its party's outstanding read again.
  await fyo.db.update(ModelNameEnum.Payment, {
    name: payment.name as string,
    paymentType: type,
  });
  await payment.load();
  const doc = (await fyo.doc.getDoc(ModelNameEnum.Party, party)) as Party;
  await doc.updateOutstandingAmount();
  return payment;
}

/**
 * Outstanding as the ledger gives it, by upstream's rule
 * (Party.combineOutstanding): a Supplier's payable; otherwise receivable
 * less payable.
 */
async function ledgerOutstanding(party: string) {
  const rec = fyo.pesa(await partyBalance(party, AR));
  const pay = fyo.pesa(await partyBalance(party, AP)).neg();
  const role = await fyo.getValue(ModelNameEnum.Party, party, 'role');
  return (role === 'Supplier' ? pay : rec.sub(pay)).round(0);
}

test('R2 round 2: payments on account found by posting side, not type', async (t) => {
  for (const [name, role] of [
    ['Đối tác G', 'Both'],
    ['Khách hàng H', 'Customer'],
    ['Nhà cung cấp I', 'Supplier'],
  ]) {
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();
  }

  // The verifier's case, as stored: a Receive debiting 331 by 200,000.
  const both = await onAccount('Đối tác G', 'Receive', CASH, AP, 200000);
  t.deepEqual(
    [
      both.paymentType,
      await partyBalance('Đối tác G', AP),
      await outstanding('Đối tác G'),
    ],
    ['Receive', '200000', '200000'],
    'Both: a Receive with 331 debited 200,000 gives outstanding +200,000'
  );

  // A refund to a customer on account (131 debited) and a refund received
  // from a supplier (331 credited), whatever type they are stored with.
  for (const [party, type, account, paymentAccount] of [
    ['Khách hàng H', 'Pay', CASH, AR],
    ['Khách hàng H', 'Receive', CASH, AR],
    ['Nhà cung cấp I', 'Receive', AP, CASH],
    ['Nhà cung cấp I', 'Pay', AP, CASH],
    ['Đối tác G', 'Pay', AR, CASH],
  ] as const) {
    const p = await onAccount(party, type, account, paymentAccount, 50000);
    t.equal(
      await outstanding(party),
      await ledgerOutstanding(party),
      `${party}: ${p.paymentType as string} Dr ${
        paymentAccount.split(' ')[0]
      } ` +
        `Cr ${account.split(' ')[0]}: outstanding = ledger (` +
        `${await outstanding(party)})`
    );
  }
});

test('refused: a party on another account, a role that does not fit', async (t) => {
  await refused(
    t,
    [
      { account: AR, debit: fyo.pesa(100) },
      { account: SALES, party: 'Khách hàng A', credit: fyo.pesa(100) },
    ],
    'JOURNAL_PARTY_NOT_ALLOWED',
    'a party on 5113'
  );
  await refused(
    t,
    [
      { account: AR, party: 'Nhà cung cấp C', debit: fyo.pesa(100) },
      { account: SALES, credit: fyo.pesa(100) },
    ],
    'PARTY_ROLE_MISMATCH',
    'a supplier on 131'
  );
  await refused(
    t,
    [
      { account: ADMIN, debit: fyo.pesa(100) },
      { account: AP, party: 'Khách hàng A', credit: fyo.pesa(100) },
    ],
    'PARTY_ROLE_MISMATCH',
    'a customer on 331'
  );
});

test('core-verify s04r2 note 3: messages number rows from 1', async (t) => {
  const je = journal('2026-02-01', [
    { account: CASH, party: 'Khách hàng A', debit: fyo.pesa(1000) },
    { account: CAPITAL, credit: fyo.pesa(1000) },
  ]);
  try {
    await je.sync();
    t.fail('saved');
  } catch (error) {
    t.ok(
      String((error as Error).message).includes('row 1 (1111'),
      `the first line is row 1: ${String((error as Error).message).slice(
        0,
        80
      )}`
    );
  }
});

test('the party is in the approval content only when set', async (t) => {
  const plain = journal('2026-02-02', [
    { account: AR, debit: fyo.pesa(100) },
    { account: SALES, credit: fyo.pesa(100) },
  ]);
  await plain.runFormulas();
  t.deepEqual(
    Object.keys((postingContent(plain).accounts as Row[])[0]).sort(),
    ['account', 'credit', 'debit'],
    'a line without a party: as before'
  );

  const withParty = journal('2026-02-02', [
    { account: AR, party: 'Khách hàng A', debit: fyo.pesa(100) },
    { account: SALES, credit: fyo.pesa(100) },
  ]);
  await withParty.runFormulas();
  const lines = postingContent(withParty).accounts as Row[];
  t.equal(lines[0].party, 'Khách hàng A', 'the party is hashed');
  t.notOk('party' in lines[1], 'not on the line without one');
  t.ok((withParty.accounts as Doc[]).length === 2);
});

test('cleanup', async () => {
  await fyo.close();
});
