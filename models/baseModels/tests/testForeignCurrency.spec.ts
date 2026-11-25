/**
 * Spike 04 / WP1.3: foreign-currency bank accounts (USD, EUR) on a VND
 * company. Figures are made up (rule 9).
 *
 * USD account 1122-01, EUR account 1122-02, VND account 1121-01.
 */
import type { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import {
  getForeignBalance,
  revalueForeignCurrencyAccounts,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import {
  canonicalJSON,
  postingContent,
  postingContentHash,
} from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import test, { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
let USD = '';
let EUR = '';
let VND = '';
const CAPITAL = '4111 - Vốn góp của chủ sở hữu';
const SALES = '5113 - Doanh thu cung cấp dịch vụ';
const ADMIN = '6422 - Chi phí quản lý doanh nghiệp';
const GAIN = '515 - Doanh thu hoạt động tài chính';
const LOSS = '635 - Chi phí tài chính';
const REVAL =
  '4131 - Chênh lệch tỷ giá do đánh giá lại các khoản mục tiền tệ có gốc ngoại tệ';

type Row = Record<string, unknown>;

async function entry(day: string, accounts: Row[], submit = true) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts,
  } as DocValueMap);
  await je.sync();
  if (submit) {
    await je.submit();
  }

  return je;
}

async function posted(name: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'account',
      'debit',
      'credit',
      'currency',
      'foreignDebit',
      'foreignCredit',
    ],
    filters: { referenceName: name, reverted: false },
  })) as Row[];
  return rows
    .map((r) =>
      [
        String(r.account).split(' - ')[0],
        fyo
          .pesa(r.debit as string)
          .sub(r.credit as string)
          .round(0),
        r.currency
          ? `${String(r.currency)} ${
              Number(r.foreignDebit ?? 0) - Number(r.foreignCredit ?? 0)
            }`
          : '',
      ].join(' ')
    )
    .sort();
}

async function balance(account: string, date = '2027-12-31') {
  const b = await getForeignBalance(fyo, account, date);
  return [b.foreign.round(2), b.base.round(0)];
}

async function code(
  t: Test,
  run: () => Promise<unknown>,
  expected: string,
  msg: string
) {
  try {
    await run();
    t.fail(`${msg}: not refused`);
  } catch (error) {
    t.equal((error as { code?: string }).code, expected, `${msg}: ${expected}`);
  }
}

test('setup: VND company, USD and EUR bank accounts', async (t) => {
  await setupVietnam(fyo);
  VND = (
    await createSubAccount(fyo, {
      parent: '1121',
      code: '1121-01',
      name: 'Ngân hàng A - VND',
    })
  ).name;
  USD = (
    await createSubAccount(fyo, {
      parent: '1122',
      code: '1122-01',
      name: 'Ngân hàng A - USD',
      currency: 'USD',
    })
  ).name;
  EUR = (
    await createSubAccount(fyo, {
      parent: '1122',
      code: '1122-02',
      name: 'Ngân hàng A - EUR',
      currency: 'EUR',
    })
  ).name;
  t.ok(USD && EUR && VND, `${USD}, ${EUR}, ${VND}`);
});

test('opening balances: VND and foreign amount given, rate implied', async (t) => {
  const je = await entry('2026-01-01', [
    { account: USD, foreignDebit: 100, debit: fyo.pesa(2500000) },
    { account: EUR, foreignDebit: 50, exchangeRate: 27000 },
    { account: CAPITAL, credit: fyo.pesa(3850000) },
  ]);
  t.deepEqual(
    await posted(je.name!),
    ['1122-01 2500000 USD 100', '1122-02 1350000 EUR 50', '4111 -3850000 '],
    'USD 100 = 2,500,000; EUR 50 at 27,000 = 1,350,000'
  );
});

test('a USD receipt posts at its transaction rate', async (t) => {
  const je = await entry('2026-01-10', [
    { account: USD, foreignDebit: 200, exchangeRate: 25300 },
    { account: SALES, credit: fyo.pesa(5060000) },
  ]);
  t.deepEqual(
    await posted(je.name!),
    ['1122-01 5060000 USD 200', '5113 -5060000 '],
    '200 × 25,300'
  );
  t.deepEqual(
    await balance(USD),
    ['300.00', '7560000'],
    'USD 300, book 7,560,000 (25,200)'
  );
});

test('USD → VND at a better rate: the book value leaves, the gain goes to 515', async (t) => {
  const je = await entry('2026-01-20', [
    { account: VND, debit: fyo.pesa(3810000) },
    { account: USD, foreignCredit: 150, exchangeRate: 25400 },
  ]);
  t.deepEqual(
    await posted(je.name!),
    ['1121-01 3810000 ', '1122-01 -3780000 USD -150', '515 -30000 '],
    'credit 150 at book 25,200 = 3,780,000; gain 30,000'
  );
  t.equal(
    String(je.exchangeDifference),
    String(fyo.pesa(30000)),
    'exchangeDifference 30,000'
  );
  t.equal(
    (je.accounts as Doc[]).filter((r) => r.isExchangeDifference).length,
    1,
    'one generated line'
  );
  t.deepEqual(
    await balance(USD),
    ['150.00', '3780000'],
    'USD 150 left at 25,200'
  );
});

test('USD → VND at a worse rate: the loss goes to 635', async (t) => {
  const je = await entry('2026-02-05', [
    { account: VND, debit: fyo.pesa(1250000) },
    { account: USD, foreignCredit: 50, exchangeRate: 25000 },
  ]);
  t.deepEqual(
    await posted(je.name!),
    ['1121-01 1250000 ', '1122-01 -1260000 USD -50', '635 10000 '],
    'credit 50 at book 25,200 = 1,260,000; loss 10,000'
  );
  t.deepEqual(
    await balance(USD),
    ['100.00', '2520000'],
    'USD 100 left at 25,200'
  );
});

test('a EUR bank fee: the expense at the transaction rate, the EUR at book', async (t) => {
  const je = await entry('2026-01-25', [
    { account: ADMIN, debit: fyo.pesa(55000) },
    { account: EUR, foreignCredit: 2, exchangeRate: 27500 },
  ]);
  t.deepEqual(
    await posted(je.name!),
    ['1122-02 -54000 EUR -2', '515 -1000 ', '6422 55000 '],
    'fee 2 EUR at 27,500 = 55,000; EUR leaves at 27,000; gain 1,000'
  );
  t.deepEqual(await balance(EUR), ['48.00', '1296000'], 'EUR 48 at 27,000');

  // Cancelling reverses the foreign amounts too.
  await je.cancel();
  t.deepEqual(
    await balance(EUR),
    ['50.00', '1350000'],
    'after cancel: EUR 50 again'
  );
  const reversal = (await fyo.db.getAllRaw(
    ModelNameEnum.AccountingLedgerEntry,
    {
      fields: ['foreignDebit', 'foreignCredit', 'currency', 'reverts'],
      filters: { referenceName: je.name!, account: EUR },
    }
  )) as Row[];
  t.deepEqual(
    reversal
      .filter((r) => r.reverts)
      .map((r) => [
        r.currency,
        Number(r.foreignDebit ?? 0),
        Number(r.foreignCredit ?? 0),
      ]),
    [['EUR', 2, 0]],
    'the reversal row carries EUR 2 on the other side'
  );
  await entry('2026-01-25', [
    { account: ADMIN, debit: fyo.pesa(55000) },
    { account: EUR, foreignCredit: 2, exchangeRate: 27500 },
  ]);
});

test('no residue: three takes of 1 from USD 3 at a fractional book rate', async (t) => {
  const ODD = (
    await createSubAccount(fyo, {
      parent: '1122',
      code: '1122-09',
      name: 'Ngân hàng B - USD',
      currency: 'USD',
    })
  ).name;
  await entry('2026-03-01', [
    { account: ODD, foreignDebit: 3, debit: fyo.pesa(76000) },
    { account: CAPITAL, credit: fyo.pesa(76000) },
  ]);
  const takes: string[] = [];
  for (const day of ['2026-03-02', '2026-03-03', '2026-03-04']) {
    const je = await entry(day, [
      { account: VND, debit: fyo.pesa(25400) },
      { account: ODD, foreignCredit: 1, exchangeRate: 25400 },
    ]);
    takes.push((await posted(je.name!)).find((r) => r.startsWith('1122-09'))!);
  }
  t.deepEqual(
    takes,
    ['1122-09 -25333 USD -1', '1122-09 -25334 USD -1', '1122-09 -25333 USD -1'],
    '25,333 + 25,334 + 25,333 = 76,000'
  );
  t.deepEqual(await balance(ODD), ['0.00', '0'], 'USD 0 and VND exactly 0');
});

test('the approval hash covers the book rate: it changes if the balance changes first', async (t) => {
  const draft = await entry(
    '2026-04-01',
    [
      { account: VND, debit: fyo.pesa(1275000) },
      { account: USD, foreignCredit: 50, exchangeRate: 25500 },
    ],
    false
  );
  const before = postingContentHash(draft);
  const atBook = (draft.accounts as Doc[]).find(
    (r) => r.account === USD
  )!.credit;
  // Another receipt, dated earlier, changes the book rate.
  await entry('2026-03-15', [
    { account: USD, foreignDebit: 100, exchangeRate: 26000 },
    { account: SALES, credit: fyo.pesa(2600000) },
  ]);
  await draft.sync();
  const after = postingContentHash(draft);
  const atNewBook = (draft.accounts as Doc[]).find(
    (r) => r.account === USD
  )!.credit;
  t.notEqual(
    String(atNewBook),
    String(atBook),
    `book value ${String(atBook)} → ${String(atNewBook)}`
  );
  t.notEqual(
    after,
    before,
    'so the content hash changes (an approval of the old draft no longer matches)'
  );
  await draft.submit();
  t.deepEqual(
    await balance(USD, '2026-04-01'),
    ['150.00', '3840000'],
    'posted at the new book rate, 25,600'
  );
});

test('refused: lines without a foreign amount, foreign amounts on a VND account, other documents', async (t) => {
  await code(
    t,
    () =>
      entry('2026-05-01', [
        { account: USD, debit: fyo.pesa(1000) },
        { account: SALES, credit: fyo.pesa(1000) },
      ]),
    'FOREIGN_AMOUNT_REQUIRED',
    'a USD line with no foreign amount'
  );
  await code(
    t,
    () =>
      entry('2026-05-01', [
        { account: VND, debit: fyo.pesa(1000), foreignDebit: 1 },
        { account: SALES, credit: fyo.pesa(1000) },
      ]),
    'FOREIGN_AMOUNT_ON_COMPANY_ACCOUNT',
    'a foreign amount on the VND account'
  );
  await code(
    t,
    () =>
      entry(
        '2026-05-01',
        [
          { account: USD, foreignDebit: 1, exchangeRate: 25000 },
          { account: SALES, credit: fyo.pesa(25000) },
        ].map((r, i) => (i === 0 ? { ...r, fxAdjustment: true } : r))
      ),
    'FOREIGN_AMOUNT_ON_ADJUSTMENT',
    'a VND-only adjustment with a foreign amount'
  );

  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Khách hàng A', role: 'Customer' })
    .sync();
  const payment = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: 'Khách hàng A',
    paymentType: 'Receive',
    date: parseCalendarDate('2026-05-02'),
    account: '131 - Phải thu của khách hàng',
    paymentAccount: USD,
    amount: fyo.pesa(1000000),
    paymentMethod: 'Bank',
    referenceId: 'TT-1',
    clearanceDate: '2026-05-02',
  });
  await payment.sync();
  const ledgerBefore = (
    await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['name'],
    })
  ).length;
  await code(
    t,
    () => payment.submit(),
    'FOREIGN_ACCOUNT_NEEDS_JOURNAL',
    'a Payment into the USD account'
  );
  t.equal(
    (
      await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['name'],
      })
    ).length,
    ledgerBefore,
    'nothing posted'
  );

  const account = await fyo.doc.getDoc(ModelNameEnum.Account, USD);
  await account.set('currency', 'EUR');
  try {
    await account.sync();
    t.fail('currency changed');
  } catch (error) {
    t.match(
      String(error),
      /cannot change: it has ledger entries/,
      "an account's currency cannot change once posted"
    );
  }
  fyo.doc.removeFromCache(ModelNameEnum.Account, USD);
});

test('year-end revaluation through 4131, then to 515 / 635', async (t) => {
  t.deepEqual(
    await balance(USD, '2026-12-31'),
    ['150.00', '3840000'],
    'USD 150, book 3,840,000 (25,600)'
  );
  t.deepEqual(
    await balance(EUR, '2026-12-31'),
    ['48.00', '1296000'],
    'EUR 48, book 1,296,000 (27,000)'
  );

  const result = await revalueForeignCurrencyAccounts(fyo, {
    date: '2026-12-31',
    rates: { USD: '25400', EUR: '27100' },
    accounts: ['1122-01', '1122-02'],
  });
  t.deepEqual(
    result.lines.map((l) => [
      l.account.split(' - ')[0],
      l.foreignBalance,
      l.bookBalance,
      l.revalued,
      l.difference,
    ]),
    [
      ['1122-01', '150.00', '3840000', '3810000', '-30000'],
      ['1122-02', '48.00', '1296000', '1300800', '4800'],
    ],
    'USD −30,000; EUR +4,800'
  );
  t.equal(result.net, '-25200', 'net loss 25,200');

  const je = await fyo.doc.getDoc(
    ModelNameEnum.JournalEntry,
    result.journalEntry!
  );
  t.equal(je.submitted, false, 'a draft, for approval');
  await je.submit();
  t.deepEqual(
    await posted(je.name!),
    // The ledger posting sums each account's debits and credits: 4131 is
    // Dr 30,000 (USD) and Cr 4,800 (EUR) + 25,200 (to 635). The VND-only
    // adjustment rows keep the account's currency with no foreign amount.
    [
      '1122-01 -30000 USD 0',
      '1122-02 4800 EUR 0',
      '4131 -30000 ',
      '4131 30000 ',
      '635 25200 ',
    ],
    'each account against 4131; the net moved from 4131 to 635'
  );
  const reval = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { account: REVAL, reverted: false },
  })) as Row[];
  t.equal(
    reval
      .reduce(
        (a, r) => a.add(r.debit as string).sub(r.credit as string),
        fyo.pesa(0)
      )
      .round(0),
    '0',
    '4131 is 0 afterwards'
  );
  t.deepEqual(
    await balance(USD, '2026-12-31'),
    ['150.00', '3810000'],
    'USD 150 now at 25,400'
  );
  t.deepEqual(
    await balance(EUR, '2026-12-31'),
    ['48.00', '1300800'],
    'EUR 48 now at 27,100'
  );
  t.ok(GAIN && LOSS, 'gain and loss accounts');
});

test('taking the whole balance after revaluation leaves exactly 0', async (t) => {
  const je = await entry('2027-01-10', [
    { account: VND, debit: fyo.pesa(3802500) },
    { account: USD, foreignCredit: 150, exchangeRate: 25350 },
  ]);
  t.deepEqual(
    await posted(je.name!),
    ['1121-01 3802500 ', '1122-01 -3810000 USD -150', '635 7500 '],
    'the whole book value leaves; loss 7,500'
  );
  t.deepEqual(await balance(USD), ['0.00', '0'], 'USD 0 and VND exactly 0');
});

test("r2 decision 5: a foreign line dated before the account's latest row is refused", async (t) => {
  // USD's latest row is 2027-01-10 (the full take above).
  await code(
    t,
    () =>
      entry('2026-12-20', [
        { account: USD, foreignDebit: 10, exchangeRate: 25500 },
        { account: SALES, credit: fyo.pesa(255000) },
      ]),
    'FOREIGN_LINE_BACKDATED',
    'a USD receipt dated 2026-12-20'
  );
  const sameDay = await entry('2027-01-10', [
    { account: USD, foreignDebit: 10, exchangeRate: 25500 },
    { account: SALES, credit: fyo.pesa(255000) },
  ]);
  t.ok(sameDay.submitted, 'the same day as the latest row is allowed');
  const adjustment = await entry('2026-12-31', [
    { account: USD, debit: fyo.pesa(1000), fxAdjustment: true },
    { account: REVAL, credit: fyo.pesa(1000) },
  ]);
  t.ok(
    adjustment.submitted,
    'a VND-only adjustment (revaluation) dated before is allowed'
  );
  await adjustment.cancel();
  t.ok(adjustment.cancelled, 'and cancelling an earlier entry is allowed');
  await sameDay.cancel();
});

test('a VND-only entry hashes as before (no foreign fields in its content)', async (t) => {
  const je = await entry(
    '2027-01-15',
    [
      { account: VND, debit: fyo.pesa(1000000) },
      { account: SALES, credit: fyo.pesa(1000000) },
    ],
    false
  );
  const content = postingContent(je);
  t.equal(
    canonicalJSON(content.accounts),
    canonicalJSON([
      { account: VND, debit: '1000000.00', credit: '0.00' },
      { account: SALES, debit: '0.00', credit: '1000000.00' },
    ]),
    'lines carry only account, debit and credit, as in Spike 03'
  );
  t.equal(
    (je.accounts as Doc[]).length,
    2,
    'no generated exchange-difference line'
  );
});

test('the ledger balances', async (t) => {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { reverted: false },
  })) as Row[];
  t.equal(
    rows
      .reduce(
        (a, r) => a.add(r.debit as string).sub(r.credit as string),
        fyo.pesa(0)
      )
      .round(2),
    '0.00',
    'debits = credits'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
