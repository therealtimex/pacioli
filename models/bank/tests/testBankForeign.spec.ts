/**
 * Spike 05 / WP1.1: bank statements for foreign-currency accounts. Lines are
 * kept in the account's currency, matched on the foreign amount the document
 * posted (same sign), drafted as journal entries at a rate the caller gives,
 * and reconciled in the account's currency with the ledger's VND beside it.
 * Company-currency statements are unchanged. Synthetic company and figures
 * (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { revalueForeignCurrencyAccounts } from 'models/baseModels/JournalEntry/foreignCurrency';
import { canonicalJSON } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { createHash } from 'crypto';
import test, { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';
import {
  createDraftFromBankLine,
  getBankLine,
  getBankReconciliation,
  importBankLines,
  listUnreconciledBankLines,
  reconcileBankLine,
  suggestMatches,
} from '../bankStatement';

const fyo = getTestFyo();
const AR = '131 - Phải thu của khách hàng';
const CAPITAL = '4111 - Vốn góp của chủ sở hữu';
const ADMIN = '6422 - Chi phí quản lý doanh nghiệp';
const CUSTOMER = 'Khách hàng Mẫu USD';
let VND = '';
let USD = '';
let EUR = '';
let statement = '';
let receiptJe = '';
const L: Record<string, string> = {};

type Row = Record<string, unknown>;

async function post(day: string, accounts: Row[], ref = '') {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    referenceNumber: ref || undefined,
    accounts,
  } as DocValueMap);
  await je.sync();
  await je.submit();
  return je.name!;
}

async function submit(name: string) {
  const je = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name, {
    skipDocumentCache: true,
  });
  await je.submit();
}

/** Live ledger rows of a document: "code side amount [foreign]". */
async function posted(name: string) {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit', 'foreignDebit', 'foreignCredit'],
      filters: { referenceName: name, reverted: false },
    })) as Row[]
  )
    .map((r) => {
      const net = fyo.pesa(r.debit as string).sub(r.credit as string);
      const f = Number(r.foreignDebit || 0) - Number(r.foreignCredit || 0);
      return `${String(r.account).split(' - ')[0]} ${net.round(0)}${
        f ? ` [${f}]` : ''
      }`;
    })
    .sort();
}

async function refused(
  t: Test,
  run: () => Promise<unknown>,
  code: string,
  msg: string
) {
  try {
    await run();
    t.fail(`${msg}: not refused`);
  } catch (error) {
    t.equal(
      (error as { code?: string }).code,
      code,
      `${msg}: ${code} (${String((error as Error).message).slice(0, 120)})`
    );
  }
}

const usdLines = [
  // Booked earlier as a journal entry; matched, not drafted.
  {
    row: 1,
    date: '2026-07-03',
    amount: '500.00',
    description: 'TT tu KH',
    reference: 'TT-01',
  },
  {
    row: 2,
    date: '2026-07-05',
    amount: '-12.50',
    description: 'Phi chuyen tien',
    reference: 'FEE-01',
  },
  {
    row: 3,
    date: '2026-07-10',
    amount: '200',
    description: 'KH chuyen tien',
    reference: 'TT-02',
  },
  {
    row: 4,
    date: '2026-07-15',
    amount: '-300.00',
    description: 'Ban ngoai te',
    reference: 'FX-01',
  },
];

test('setup: VND, USD and EUR bank accounts; USD 1,000 at 25,000', async (t) => {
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
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: CUSTOMER, role: 'Customer' })
    .sync();
  await post('2026-07-01', [
    { account: USD, foreignDebit: 1000, exchangeRate: 25000 },
    { account: CAPITAL, credit: fyo.pesa(25000000) },
  ]);
  // The receipt of line 1, booked before the statement came.
  receiptJe = await post(
    '2026-07-03',
    [
      { account: USD, foreignDebit: 500, exchangeRate: 25300 },
      { account: AR, party: CUSTOMER, credit: fyo.pesa(12650000) },
    ],
    'TT-01'
  );
  t.deepEqual(
    await posted(receiptJe),
    ['1122-01 12650000 [500]', '131 -12650000'],
    'receipt JE: USD 500 at 25,300'
  );
});

test('import: lines and balances kept in USD', async (t) => {
  await refused(
    t,
    () =>
      importBankLines(fyo, {
        account: USD,
        currency: 'EUR',
        lines: usdLines,
      }),
    'BANK_CURRENCY_MISMATCH',
    'a EUR statement for the USD account'
  );

  const result = await importBankLines(fyo, {
    account: USD,
    currency: 'USD',
    lines: usdLines,
    source: 'synthetic-usd-july.csv',
    openingBalance: '1000.00',
    closingBalance: '1387.50',
  });
  t.equal(result.created.length, 4, '4 lines created');
  statement = result.statement!;
  const [st] = (await fyo.db.getAllRaw(ModelNameEnum.BankStatement, {
    fields: [
      'currency',
      'foreignOpeningBalance',
      'foreignClosingBalance',
      'openingBalance',
      'closingBalance',
    ],
    filters: { name: statement },
  })) as Row[];
  t.deepEqual(
    [
      st.currency,
      st.foreignOpeningBalance,
      st.foreignClosingBalance,
      fyo.pesa(st.openingBalance as string).round(0),
      fyo.pesa(st.closingBalance as string).round(0),
    ],
    ['USD', 1000, 1387.5, '0', '0'],
    'statement: USD balances; no VND balances'
  );

  const lines = await listUnreconciledBankLines(fyo, { statement });
  for (const [i, line] of lines.entries()) {
    L[i + 1] = line.name;
  }
  t.deepEqual(
    lines.map((l) => [
      l.date,
      l.currency,
      l.foreignAmount?.round(2),
      l.amount.round(0),
    ]),
    [
      ['2026-07-03', 'USD', '500.00', '0'],
      ['2026-07-05', 'USD', '-12.50', '0'],
      ['2026-07-10', 'USD', '200.00', '0'],
      ['2026-07-15', 'USD', '-300.00', '0'],
    ],
    'lines: USD amounts, signed; amount 0 (VND known only when booked)'
  );

  const again = await importBankLines(fyo, {
    account: USD,
    lines: usdLines,
    openingBalance: '1000.00',
    closingBalance: '1387.50',
  });
  t.deepEqual(
    [again.created.length, again.duplicates.length, again.statement],
    [0, 4, null],
    're-import: nothing created ("200" and "200.00" are the same line)'
  );
  await refused(
    t,
    () =>
      importBankLines(fyo, {
        account: USD,
        lines: usdLines,
        openingBalance: '1000.00',
        closingBalance: '1387.00',
      }),
    'BANK_STATEMENT_CONFLICT',
    're-import with another closing balance'
  );
});

test('matching: on the USD amount, same sign; reconcile to the earlier JE', async (t) => {
  const candidates = await suggestMatches(fyo, L[1]);
  t.deepEqual(
    candidates.map((c) => [
      c.name,
      c.foreignAmount?.round(2),
      c.amount.round(0),
    ]),
    [[receiptJe, '500.00', '12650000']],
    'line 1 (+USD 500): the receipt JE'
  );
  t.deepEqual(
    (await suggestMatches(fyo, L[2])).map((c) => c.name),
    [],
    'line 2 (−USD 12.50): nothing'
  );
  const done = await reconcileBankLine(fyo, L[1], {
    journalEntry: receiptJe,
    by: 'test-agent',
    reason: 'TT-01 booked from the bank advice',
  });
  t.equal(done.changed, true, 'reconciled');
  t.equal((await getBankLine(fyo, L[1])).status, 'Reconciled', 'status');
});

test('drafts: a journal entry at the caller’s rate; no rate, no draft', async (t) => {
  await refused(
    t,
    () =>
      createDraftFromBankLine(fyo, L[2], {
        type: 'JournalEntry',
        account: ADMIN,
      }),
    'BANK_EXCHANGE_RATE_REQUIRED',
    'no rate'
  );
  await refused(
    t,
    () =>
      createDraftFromBankLine(fyo, L[2], {
        type: 'JournalEntry',
        account: ADMIN,
        exchangeRate: '25,350',
      }),
    'BANK_EXCHANGE_RATE_INVALID',
    'a rate with a thousands separator'
  );
  await refused(
    t,
    () =>
      createDraftFromBankLine(fyo, L[2], {
        type: 'Payment',
        party: CUSTOMER,
      }),
    'BANK_FOREIGN_LINE_NEEDS_JOURNAL',
    'a payment'
  );
  await refused(
    t,
    () =>
      createDraftFromBankLine(fyo, L[2], {
        type: 'JournalEntry',
        account: EUR,
        exchangeRate: '25350',
      }),
    'BANK_COUNTER_ACCOUNT_FOREIGN',
    'the other side a EUR account'
  );
  t.equal(
    (await getBankLine(fyo, L[2])).status,
    'Unreconciled',
    'nothing drafted'
  );

  // Line 2, −USD 12.50 at 25,350. The book rate is
  // (25,000,000 + 12,650,000) / 1,500 = 25,100, so the bank is credited
  // 313,750; the fee is 316,875 at the rate; the 3,125 between is a gain.
  const fee = await createDraftFromBankLine(fyo, L[2], {
    type: 'JournalEntry',
    account: ADMIN,
    exchangeRate: '25350',
  });
  t.equal(fee.schemaName, 'JournalEntry', 'a journal entry');
  const draft = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, fee.name, {
    skipDocumentCache: true,
  });
  t.deepEqual(
    ((draft.accounts ?? []) as Row[]).map((a) => [
      String(a.account).split(' - ')[0],
      a.foreignCredit ?? 0,
      a.exchangeRate ?? 0,
    ]),
    [
      ['1122-01', 12.5, 25350],
      ['6422', 0, 0],
      ['515', 0, 0],
    ],
    'draft: USD 12.50 credited at the given rate; exchange difference generated'
  );
  t.deepEqual(await posted(fee.name), [], 'nothing posted by the draft');
  t.deepEqual(
    await createDraftFromBankLine(fyo, L[2], {
      type: 'JournalEntry',
      account: ADMIN,
      exchangeRate: '25350',
    }),
    { ...fee, created: false },
    'asking again returns the same draft'
  );
  await submit(fee.name);
  t.deepEqual(
    await posted(fee.name),
    ['1122-01 -313750 [-12.5]', '515 -3125', '6422 316875'],
    'posted: bank at the book rate, fee at the rate, gain to 515'
  );
  await reconcileBankLine(fyo, L[2], {
    journalEntry: fee.name,
    by: 'test-agent',
    reason: 'fee',
  });

  // Line 3, +USD 200 from the customer at 25,400, against 131 with the party.
  const receipt = await createDraftFromBankLine(fyo, L[3], {
    type: 'JournalEntry',
    account: AR,
    party: CUSTOMER,
    exchangeRate: 25400,
  });
  await submit(receipt.name);
  t.deepEqual(
    await posted(receipt.name),
    ['1122-01 5080000 [200]', '131 -5080000'],
    'receipt: USD 200 at 25,400'
  );
  const [arRow] = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['party'],
    filters: { referenceName: receipt.name, account: AR },
  })) as Row[];
  t.equal(arRow.party, CUSTOMER, 'the party is on the 131 row');
  await reconcileBankLine(fyo, L[3], {
    journalEntry: receipt.name,
    by: 'test-agent',
    reason: 'TT-02',
  });

  // Line 4, −USD 300 sold for VND at 25,200. Balance before: USD 1,687.50
  // and 42,416,250, so 300 leaves at round(42,416,250 × 300 / 1,687.5) =
  // 7,540,667; the VND received is 7,560,000; the gain is 19,333.
  const sale = await createDraftFromBankLine(fyo, L[4], {
    type: 'JournalEntry',
    account: VND,
    exchangeRate: '25200',
  });
  await submit(sale.name);
  t.deepEqual(
    await posted(sale.name),
    ['1121-01 7560000', '1122-01 -7540667 [-300]', '515 -19333'],
    'sale of USD 300: bank at the book rate, VND at the rate, gain'
  );
  await reconcileBankLine(fyo, L[4], {
    journalEntry: sale.name,
    by: 'test-agent',
    reason: 'FX-01',
  });
});

test('reconciliation: in USD, with the VND ledger balance', async (t) => {
  const rec = await getBankReconciliation(fyo, statement);
  t.deepEqual(
    [
      rec.currency,
      rec.foreign,
      rec.ledgerBalance.round(2),
      rec.statementBalance?.round(2),
      rec.difference?.round(2),
      rec.baseLedgerBalance.round(0),
      rec.unreconciledLines.length,
      rec.unclearedDocuments.length,
    ],
    ['USD', true, '1387.50', '1387.50', '0.00', '34875583', 0, 0],
    'USD 1,387.50 = the statement; VND 34,875,583; nothing open'
  );
  t.deepEqual(
    [
      rec.openingDifference?.ledgerBefore.round(2),
      rec.openingDifference?.statementOpening.round(2),
      rec.openingDifference?.amount.round(2),
    ],
    ['1000.00', '1000.00', '0.00'],
    'opening: USD 1,000 in the books and on the statement'
  );

  // A revaluation moves VND only: the USD reconciliation is unchanged, and
  // no line is offered it.
  const reval = await revalueForeignCurrencyAccounts(fyo, {
    date: '2026-07-15',
    rates: { USD: '26000' },
    accounts: [USD],
  });
  await submit(reval.journalEntry!);
  const after = await getBankReconciliation(fyo, statement);
  t.deepEqual(
    [
      after.ledgerBalance.round(2),
      after.difference?.round(2),
      after.baseLedgerBalance.round(0),
      after.unclearedDocuments.length,
    ],
    ['1387.50', '0.00', '36075000', 0],
    'after revaluation at 26,000: USD unchanged, VND 1,387.50 × 26,000'
  );
});

test('an unreconciled USD line and an uncleared JE show in USD', async (t) => {
  const extra = await importBankLines(fyo, {
    account: USD,
    lines: [
      {
        row: 1,
        date: '2026-07-20',
        amount: '-40',
        description: 'Chi',
        reference: 'X-1',
      },
    ],
    openingBalance: '1387.50',
    closingBalance: '1347.50',
  });
  const uncleared = await post('2026-07-21', [
    { account: USD, foreignCredit: 25, exchangeRate: 26000 },
    { account: ADMIN, debit: fyo.pesa(650000) },
  ]);
  const rec = await getBankReconciliation(fyo, extra.statement!);
  t.deepEqual(
    [
      rec.unreconciledLines.map((l) => l.amount.round(2)),
      rec.unclearedDocuments.map((d) => [d.name, d.amount.round(2)]),
      rec.ledgerBalance.round(2),
      rec.statementBalance?.round(2),
      rec.difference?.round(2),
    ],
    [['-40.00'], [], '1387.50', '1347.50', '0.00'],
    'to 07-20: the line is open; the JE of 07-21 is after the date'
  );
  t.ok(uncleared, 'a later JE');
});

test('EUR: the sign matters; rounding to the minor unit; no balances', async (t) => {
  const plus = await post('2026-07-18', [
    { account: EUR, foreignDebit: 100, exchangeRate: 27000 },
    { account: CAPITAL, credit: fyo.pesa(2700000) },
  ]);
  const minus = await post('2026-07-21', [
    { account: EUR, foreignCredit: 100, exchangeRate: 27500 },
    { account: VND, debit: fyo.pesa(2750000) },
  ]);
  const result = await importBankLines(fyo, {
    account: EUR,
    lines: [
      {
        row: 1,
        date: '2026-07-20',
        amount: '-100',
        description: 'Ban EUR',
        reference: '',
      },
      {
        row: 2,
        date: '2026-07-22',
        amount: '5.555',
        description: 'Lai',
        reference: '',
      },
    ],
  });
  const [out, interest] = result.created;
  t.equal(
    (await getBankLine(fyo, interest)).foreignAmount?.round(2),
    '5.56',
    'EUR 5.555 is kept as 5.56'
  );
  t.deepEqual(
    (await suggestMatches(fyo, out)).map((c) => c.name),
    [minus],
    `−EUR 100: the −100 JE, not the +100 one (${plus})`
  );
  const rec = await getBankReconciliation(fyo, result.statement!);
  t.deepEqual(
    [rec.currency, rec.statementBalance, rec.difference],
    ['EUR', null, null],
    'no balances given: no difference'
  );
});

test('company-currency lines: unchanged hash; no rate on a draft', async (t) => {
  const line = {
    row: 1,
    date: '2026-07-25',
    amount: '-150000',
    description: 'Phi  dich vu',
    reference: 'V-1',
  };
  const result = await importBankLines(fyo, { account: VND, lines: [line] });
  const stored = await getBankLine(fyo, result.created[0]);
  const hash = createHash('sha256')
    .update(
      canonicalJSON({
        account: VND,
        date: '2026-07-25',
        amount: '-150000',
        description: 'Phi dich vu',
        reference: 'V-1',
        occurrence: 1,
      })
    )
    .digest('hex');
  t.deepEqual(
    [stored.currency, stored.foreignAmount, stored.amount.round(0)],
    [null, null, '-150000'],
    'a VND line: no currency or foreign amount'
  );
  t.equal(
    stored.name,
    `BSL-${hash.slice(0, 20)}`,
    'its name comes from the Spike 03 hash shape'
  );
  await refused(
    t,
    () =>
      createDraftFromBankLine(fyo, stored.name, {
        type: 'JournalEntry',
        account: ADMIN,
        exchangeRate: '25000',
      }),
    'BANK_EXCHANGE_RATE_NOT_ALLOWED',
    'a rate on a VND line'
  );
  const draft = await createDraftFromBankLine(fyo, stored.name, {
    type: 'JournalEntry',
    account: ADMIN,
  });
  await submit(draft.name);
  t.deepEqual(
    await posted(draft.name),
    ['1121-01 -150000', '6422 150000'],
    'a VND draft as before'
  );
  const rec = await getBankReconciliation(fyo, result.statement!);
  t.deepEqual(
    [rec.currency, rec.foreign, rec.baseLedgerBalance.eq(rec.ledgerBalance)],
    ['VND', false, true],
    'VND reconciliation: currency VND, base = ledger'
  );
});

test('the ledger balances', async (t) => {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { reverted: false },
  })) as Row[];
  const net = rows.reduce(
    (a, r) => a.add(r.debit as string).sub(r.credit as string),
    fyo.pesa(0)
  );
  t.ok(net.isZero(), 'debits = credits');
});

test('cleanup', async () => {
  await fyo.close();
});
