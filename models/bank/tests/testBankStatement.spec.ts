/**
 * Spike 03 / WP1.5: bank statement import (CSV), matching, reconciliation and
 * drafts from unmatched lines. USD company; the bank account is the one the
 * setup wizard creates.
 */
import { ModelNameEnum } from 'models/types';
import { Payment } from 'models/baseModels/Payment/Payment';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { postingContentHash } from 'models/posting/postingContent';
import {
  createDraftFromBankLine,
  getBankLine,
  getBankReconciliation,
  importBankStatementCsv,
  listUnreconciledBankLines,
  reconcileBankLine,
  suggestMatches,
} from '../bankStatement';
import { parseBankCsv, parseCsv } from '../csv';

const fyo = getTestFyo();
let bank = '';
let otherBank = '';
let expense = '';
const payments: Record<string, string> = {};

async function paidInvoice(
  party: string,
  rate: number,
  day: string,
  reference: string,
  account = bank
) {
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party,
    account: 'Debtors',
    date: parseCalendarDate(day),
    items: [{ item: 'Widget', rate: fyo.pesa(rate), quantity: 1 }],
  }) as Invoice;
  await inv.runFormulas();
  await inv.sync();
  await inv.submit();

  const pay = (await inv.getPayment()) as Payment;
  await pay.set('date', parseCalendarDate(day));
  await pay.set('paymentMethod', 'Bank');
  await pay.set('paymentAccount', account);
  await pay.set('referenceId', reference);
  await pay.set('clearanceDate', day);
  await pay.sync();
  await pay.submit();
  return pay.name!;
}

// Pacioli (#54): every row, reverted ones included, on purpose: "nothing
// posted" must also hold for a post followed by its reversal.
async function ledgerCount() {
  return (
    await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['name'],
    })
  ).length;
}

async function rejects(
  t: Test,
  promise: Promise<unknown>,
  pattern: RegExp,
  msg: string
) {
  try {
    await promise;
    t.fail(`${msg}: did not throw`);
  } catch (error) {
    t.match(String((error as Error)?.message), pattern, msg);
  }
}

const MAPPING = {
  date: 'Date',
  amount: 'Amount',
  description: 'Description',
  reference: 'Ref',
};

test('setup', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'United States',
      currency: 'USD',
      chartOfAccounts: 'Standard Chart of Accounts',
      bankName: 'First Bank',
    },
    fyo
  );
  const accounts = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountType', 'rootType', 'isGroup', 'parentAccount'],
  })) as Record<string, unknown>[];
  bank = accounts.find((a) => a.accountType === 'Bank' && !a.isGroup)!
    .name as string;
  expense = accounts.find((a) => a.rootType === 'Expense' && !a.isGroup)!
    .name as string;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Second Bank',
      rootType: 'Asset',
      parentAccount: accounts.find((a) => a.name === bank)!
        .parentAccount as string,
      accountType: 'Bank',
      isGroup: false,
    })
    .sync();
  otherBank = 'Second Bank';
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Widget',
      rate: fyo.pesa(100),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  for (const name of ['Acme', 'Beta', 'Gamma']) {
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  }

  payments.acme = await paidInvoice('Acme', 110, '2026-06-15', 'INV-ACME');
  payments.beta = await paidInvoice('Beta', 250, '2026-06-10', 'INV-BETA');
  payments.betaTwin = await paidInvoice('Beta', 250, '2026-06-11', 'TWIN');
  payments.gamma = await paidInvoice('Gamma', 75, '2026-06-12', 'G', otherBank);
  t.ok(bank && expense, `bank ${bank}, expense ${expense}`);
});

test('bank CSV: a mapped header must identify exactly one column', (t) => {
  const csv =
    'Date,Amount, amount ,Text,AMOUNT, text\n2026-01-10,100,-100,A,10,B';
  const mapping = { date: 'date', amount: ' AmOuNt ' };
  t.throws(
    () => parseBankCsv(csv, mapping),
    /"AmOuNt".*column 2 \(index 1\), column 3 \(index 2\), column 5 \(index 4\).*cột 3 \(chỉ số 2\)/i,
    'all matching column numbers are listed before a sign can be guessed'
  );
  t.throws(
    () => parseBankCsv(csv, { ...mapping, amount: 2, description: 'Text' }),
    /"Text".*column 4 \(index 3\), column 6 \(index 5\)/i,
    'a duplicated description can also change line identity'
  );
  t.throws(
    () =>
      parseBankCsv('D,d,in,out\n2026-01-10,2026-01-11,1,', {
        date: 'd',
        moneyIn: 'in',
        moneyOut: 'out',
      }),
    /"d".*column 1 \(index 0\), column 2 \(index 1\)/i,
    'ambiguous dates are refused on split layouts'
  );
  t.equal(
    parseBankCsv(csv, { ...mapping, amount: 2 })[0].amount,
    '-100',
    'an explicit zero-based index chooses the intended amount'
  );
  const [line] = parseBankCsv('D,A,note,NOTE\n2026-01-10,10,A,B', {
    date: 'D',
    amount: 'A',
  });
  t.equal(line.amount, '10', 'unused duplicate headers stay valid');
  t.equal(
    parseBankCsv('2026-01-10,10,10', {
      date: 0,
      amount: 1,
      hasHeader: false,
    })[0].amount,
    '10',
    'headerless input uses indexes'
  );
  t.end();
});

test('csv: quotes, CRLF, BOM, delimiters, formats', (t) => {
  t.deepEqual(
    parseCsv('﻿a,"b, ""c""",d\r\n1,2,3\n'),
    [
      ['a', 'b, "c"', 'd'],
      ['1', '2', '3'],
    ],
    'RFC 4180'
  );
  const lines = parseBankCsv(
    'Datum;Betrag;Text\n15.06.2026;1.234,50;Salary\n16.06.2026;(12,00);Fee\n',
    {
      date: 'datum',
      amount: 'Betrag',
      description: 'Text',
      delimiter: ';',
      dateFormat: 'DD.MM.YYYY',
      decimalSeparator: ',',
    }
  );
  t.deepEqual(
    lines.map((l) => `${l.date} ${l.amount} ${l.description}`),
    ['2026-06-15 1234.50 Salary', '2026-06-16 -12.00 Fee'],
    'decimal comma, thousands, parentheses'
  );
  const split = parseBankCsv('d,in,out\n06/15/2026,10.00,\n06/16/2026,,4.5\n', {
    date: 0,
    moneyIn: 'in',
    moneyOut: 'out',
    dateFormat: 'MM/DD/YYYY',
  });
  t.deepEqual(
    split.map((l) => l.amount),
    ['10.00', '-4.5'],
    'money in / out columns'
  );

  t.throws(
    () =>
      parseBankCsv('Date,Amount\n2026-02-30,1\nx,2\n2026-06-01,0\n', {
        date: 'Date',
        amount: 'Amount',
      }),
    /3 invalid row\(s\); nothing was imported\. row 2: .*does not exist; row 3: .*; row 4: the amount is 0/,
    'every bad row is listed'
  );
  t.end();
});

test('bank CSV: both money columns must be readable', (t) => {
  const mapping = { date: 'd', moneyIn: 'in', moneyOut: 'out', delimiter: ';' };
  const csv = (cells: string[]) =>
    ['d;in;out', ...cells.map((v) => '2026-01-10;' + v)].join('\n');
  for (const invalid of ['100;oops', 'oops;100', '100;--0', '--0;100']) {
    t.throws(
      () => parseBankCsv(csv(['1;', invalid]), mapping),
      /row 3: amount "(oops|--0)" is not a number/,
      invalid
    );
  }
  t.throws(
    () =>
      parseBankCsv(csv(['1;', '100;oops', ';2', '--0;100', '2;3']), mapping),
    /3 invalid row.*row 3: .*oops.*row 5: .*--0.*row 6: both money/,
    'a damaged amount on either side refuses the entire file'
  );
  t.deepEqual(
    parseBankCsv(
      csv(['100;-', '-;100', '0;12', '12;0.00', ';-5', '(5);']),
      mapping
    ).map((line) => line.amount),
    ['100', '-100', '-12', '12', '-5', '5'],
    'placeholders and the unsigned money-in and money-out convention'
  );
  t.throws(
    () => parseBankCsv(csv(['-;0']), mapping),
    /row 2: the amount is 0/,
    'two placeholders still cannot create a line'
  );
  t.end();
});

test('bank CSV: a dash or fullwidth minus reads as a minus (task w1212)', (t) => {
  const one = { date: 'date', amount: 'amount', delimiter: ';' };
  const oneCsv = (amounts: string[]) =>
    ['date;amount', ...amounts.map((a) => '2026-06-15;' + a)].join('\n');
  const dashed = [
    '\u201242',
    '\u201342',
    '\u201442',
    '\uFF0D42',
    'USD \u201342',
    '42\u2013',
  ];
  t.deepEqual(
    parseBankCsv(oneCsv(dashed), one).map((line) => line.amount),
    dashed.map(() => '-42'),
    'figure, en and em dash and fullwidth minus: a withdrawal'
  );
  t.throws(
    () => parseBankCsv(oneCsv(['\u2013\u201342']), one),
    /row 2: amount/,
    'two dashes are still refused'
  );
  const split = { date: 'd', moneyIn: 'in', moneyOut: 'out', delimiter: ';' };
  const splitCsv = (cells: string[]) =>
    ['d;in;out', ...cells.map((v) => '2026-01-10;' + v)].join('\n');
  t.deepEqual(
    parseBankCsv(
      splitCsv([';\u201342', '\u2014;7', '7;\u2014', '\u2013;\uFF0D3']),
      split
    ).map((line) => line.amount),
    ['-42', '-7', '7', '-3'],
    'money out "–42" goes out; a lone dash is a placeholder, as "-"'
  );
  t.end();
});

test('bank CSV: a currency prefix never hides the sign', (t) => {
  const mapping = { date: 'date', amount: 'amount', delimiter: ';' };
  const csv = (amounts: string[]) =>
    ['date;amount', ...amounts.map((a) => '2026-06-15;' + a)].join('\n');
  for (const amount of [
    '(42)',
    '-42-',
    '$-42',
    '-$42',
    'USD −42',
    '(USD 42)',
    '$42-',
    '−42',
  ]) {
    t.equal(parseBankCsv(csv([amount]), mapping)[0].amount, '-42', amount);
  }
  t.deepEqual(
    parseBankCsv(csv(['€ -1.234,50', '€+2,00', '3,00']), {
      ...mapping,
      decimalSeparator: ',',
      invertSign: true,
    }).map((line) => line.amount),
    ['1234.50', '-2.00', '-3.00'],
    'invertSign is applied once after reading the sign'
  );
  t.throws(
    () => parseBankCsv(csv(['10', '+42-', '(-42)', '$--42', '+$-42']), mapping),
    /4 invalid row\(s\); nothing was imported.*row 3: .*row 4: .*row 5: .*row 6:/,
    'conflicting or repeated signs refuse the whole file'
  );
  t.end();
});

test('bank CSV: validate thousands groups before removing them', (t) => {
  for (const decimalSeparator of ['.', ','] as const) {
    const d = decimalSeparator;
    const g = d === '.' ? ',' : '.';
    const read = (values: string[]) =>
      parseBankCsv(
        ['d;a', ...values.map((value) => '2026-01-10;' + value)].join('\n'),
        { date: 'd', amount: 'a', decimalSeparator, delimiter: ';' }
      );
    for (const value of [
      '42' + g + '50',
      '1' + g + '23' + g + '456',
      '1234' + g + '567',
      '1' + d + '23' + g + '456',
      '4' + g + g + '200',
      '12 34',
      "12'34",
      '1' + d + '0 50',
      '1' + d + "2'345",
    ]) {
      t.throws(
        () => read(['1', value]),
        (e: Error) =>
          e.message.includes('row 3:') &&
          e.message.includes('decimal separator "' + d + '"') &&
          e.message.includes(value),
        'reject ' + value + ' with decimal ' + d
      );
    }
    t.deepEqual(
      read([
        '1234567' + d + '00',
        '1' + g + '234' + g + '567' + d + '00',
        'USD −1\u202f234' + d + '50',
        "(1'234" + d + '00)',
        '+ 12 345',
        '42' + d + '500',
      ]).map((line) => line.amount),
      ['1234567.00', '1234567.00', '-1234.50', '-1234.00', '12345', '42.500'],
      'plain, grouped, signed and three-place decimals with ' + d
    );
  }
  t.end();
});

test('import: lines created once; identical lines kept; re-import creates nothing', async (t) => {
  const csv = [
    'Date,Amount,Description,Ref',
    '2026-06-16,110.00,ACME PAYMENT,INV-ACME',
    '2026-06-12,250.00,BETA,',
    '2026-06-13,250.00,BETA,',
    '2026-06-20,-45.00,Card  STATIONERY,',
    '2026-06-20,-45.00,Card STATIONERY,',
    '2026-06-21,300.00,Unknown deposit,DEP-1',
  ].join('\n');
  const first = await importBankStatementCsv(fyo, {
    account: bank,
    content: csv,
    mapping: MAPPING,
    source: 'june.csv',
    openingBalance: 0,
    closingBalance: '820.00',
  });
  t.equal(
    first.created.length,
    6,
    'six lines (two identical card lines both kept)'
  );
  t.ok(first.statement, `statement ${first.statement!}`);

  const again = await importBankStatementCsv(fyo, {
    account: bank,
    content: csv,
    mapping: MAPPING,
  });
  t.equal(again.statement, null, 're-import: no statement');
  t.equal(again.created.length, 0, 're-import: no line');
  t.equal(again.duplicates.length, 6, 're-import: six duplicates');

  const overlap = await importBankStatementCsv(fyo, {
    account: bank,
    content: `${csv}\n2026-06-22,-5.00,Fee,`,
    mapping: MAPPING,
  });
  t.equal(overlap.created.length, 1, 'overlapping import: only the new line');
  t.equal(
    (
      await fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, {
        fields: ['name'],
      })
    ).length,
    7,
    'seven lines in all'
  );

  await rejects(
    t,
    importBankStatementCsv(fyo, {
      account: 'Debtors',
      content: csv,
      mapping: MAPPING,
    }),
    /not a Bank or Cash/,
    'only a bank or cash account'
  );
});

test('matching: same bank account, same amount, within 3 days', async (t) => {
  const lines = await listUnreconciledBankLines(fyo, { account: bank });
  const acme = lines.find((l) => l.reference === 'INV-ACME')!;
  const matches = await suggestMatches(fyo, acme.name);
  t.deepEqual(
    matches.map(
      (m) =>
        `${m.schemaName} ${m.name} ${m.dayDistance}d ref=${String(
          m.referenceMatches
        )}`
    ),
    [`Payment ${payments.acme} 1d ref=true`],
    'the Acme payment (1 day earlier, same reference)'
  );

  const beta = lines.find((l) => l.date === '2026-06-12')!;
  t.deepEqual(
    (await suggestMatches(fyo, beta.name)).map(
      (m) => `${m.name} ${m.dayDistance}d`
    ),
    [`${payments.betaTwin} 1d`, `${payments.beta} 2d`],
    'two candidates, nearest first'
  );

  const card = lines.find((l) => l.amount.eq(-45))!;
  t.equal(
    (await suggestMatches(fyo, card.name)).length,
    0,
    'no payment for the card line'
  );
  t.equal(
    (
      await suggestMatches(
        fyo,
        lines.find((l) => l.reference === 'DEP-1')!.name
      )
    ).length,
    0,
    'no match for an unknown deposit'
  );
});

test('reconcile: the line records it; the payment is not written to; once per line and per payment; idempotent', async (t) => {
  const lines = await listUnreconciledBankLines(fyo, { account: bank });
  const acme = lines.find((l) => l.reference === 'INV-ACME')!;
  const before = await ledgerCount();
  const rawPayment = async () =>
    JSON.stringify(
      await fyo.db.getAllRaw(ModelNameEnum.Payment, {
        fields: ['*'],
        filters: { name: payments.acme },
      })
    );
  const payBefore = await rawPayment();
  const hashBefore = postingContentHash(
    await fyo.doc.getDoc(ModelNameEnum.Payment, payments.acme, {
      skipDocumentCache: true,
    })
  );

  const result = await reconcileBankLine(fyo, acme.name, {
    payment: payments.acme,
    by: 'agent:test',
    reason: 'amount, date and reference match',
  });
  t.equal(result.changed, true, 'reconciled');
  t.equal(result.clearedOn, '2026-06-16', "cleared on the line's date");
  t.equal(
    await rawPayment(),
    payBefore,
    'the payment row is unchanged (clearance date included)'
  );
  t.equal(
    postingContentHash(
      await fyo.doc.getDoc(ModelNameEnum.Payment, payments.acme, {
        skipDocumentCache: true,
      })
    ),
    hashBefore,
    'its posting content hash (what was approved) is unchanged'
  );
  t.equal(await ledgerCount(), before, 'nothing posted');
  const line = await getBankLine(fyo, acme.name);
  t.equal(line.status, 'Reconciled', 'line reconciled');

  const again = await reconcileBankLine(fyo, acme.name, {
    payment: payments.acme,
    by: 'agent:test',
    reason: 'retry',
  });
  t.equal(again.changed, false, 'again: no change');

  const beta = lines.filter((l) => l.amount.eq(250));
  await reconcileBankLine(fyo, beta[0].name, {
    payment: payments.beta,
    by: 'agent:test',
    reason: 'match',
  });
  await rejects(
    t,
    reconcileBankLine(fyo, beta[1].name, {
      payment: payments.beta,
      by: 'agent:test',
      reason: 'match',
    }),
    /already cleared by bank line/,
    'a payment is cleared by at most one line'
  );
  await rejects(
    t,
    reconcileBankLine(fyo, beta[0].name, {
      payment: payments.betaTwin,
      by: 'agent:test',
      reason: 'match',
    }),
    /already reconciled/,
    'a line clears at most one payment'
  );
  await reconcileBankLine(fyo, beta[1].name, {
    payment: payments.betaTwin,
    by: 'agent:test',
    reason: 'match',
  });

  const card = lines.find((l) => l.amount.eq(-45))!;
  await rejects(
    t,
    reconcileBankLine(fyo, card.name, {
      payment: payments.gamma,
      by: 'agent:test',
      reason: 'x',
    }),
    /does not match/,
    'another account and amount: refused'
  );
  await rejects(
    t,
    reconcileBankLine(fyo, card.name, {
      payment: payments.gamma,
      by: '',
      reason: 'x',
    }),
    /needs who reconciles/,
    'caller required'
  );
});

test('drafts from unmatched lines: not posted until submitted, then reconciled', async (t) => {
  const lines = await listUnreconciledBankLines(fyo, { account: bank });
  const card = lines.find((l) => l.amount.eq(-45))!;
  const deposit = lines.find((l) => l.reference === 'DEP-1')!;
  const before = await ledgerCount();

  const je = await createDraftFromBankLine(fyo, card.name, {
    type: 'JournalEntry',
    account: expense,
  });
  t.equal(je.created, true, 'draft journal entry');
  const jeAgain = await createDraftFromBankLine(fyo, card.name, {
    type: 'JournalEntry',
    account: expense,
  });
  t.deepEqual([jeAgain.name, jeAgain.created], [je.name, false], 'idempotent');

  const pay = await createDraftFromBankLine(fyo, deposit.name, {
    type: 'Payment',
    party: 'Gamma',
    // A customer and a supplier: which one is given (issue 271).
    account: 'Debtors',
  });
  t.equal(pay.created, true, 'draft payment');
  t.equal(await ledgerCount(), before, 'drafts post nothing');
  t.equal(
    (await getBankLine(fyo, card.name)).status,
    'Drafted',
    'line marked Drafted'
  );
  t.equal(
    (await listUnreconciledBankLines(fyo, { account: bank })).some(
      (l) => l.name === card.name
    ),
    true,
    'a drafted line is still unreconciled'
  );

  const jeDoc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, je.name);
  t.equal(!!jeDoc.submitted, false, 'journal entry is a draft');
  await jeDoc.submit();
  const payDoc = await fyo.doc.getDoc(ModelNameEnum.Payment, pay.name);
  t.equal(payDoc.paymentType, 'Receive', 'money in → Receive');
  await payDoc.submit();

  await reconcileBankLine(fyo, card.name, {
    journalEntry: je.name,
    by: 'agent:test',
    reason: 'own draft',
  });
  await reconcileBankLine(fyo, deposit.name, {
    payment: pay.name,
    by: 'agent:test',
    reason: 'own draft',
  });
  t.equal(
    (await getBankLine(fyo, card.name)).status,
    'Reconciled',
    'card line reconciled to its entry'
  );
  t.equal(
    (await getBankLine(fyo, deposit.name)).status,
    'Reconciled',
    'deposit reconciled to its payment'
  );
});

test('reconciliation: ledger = statement − unreconciled lines + uncleared documents', async (t) => {
  const [statement] = (await fyo.db.getAllRaw(ModelNameEnum.BankStatement, {
    fields: ['name'],
    filters: { source: 'june.csv' },
  })) as { name: string }[];
  const rec = await getBankReconciliation(fyo, statement.name);
  t.equal(rec.date, '2026-06-21', 'at the statement date');
  t.deepEqual(
    rec.unreconciledLines.map((l) => `${l.date} ${l.amount.round(2)}`),
    ['2026-06-20 -45.00'],
    'one card line left (the second identical one)'
  );
  t.deepEqual(rec.unclearedDocuments, [], 'every posted bank movement cleared');
  t.equal(
    rec.ledgerBalance.round(2),
    '865.00',
    'ledger 110 + 250 + 250 − 45 + 300'
  );
  t.equal(rec.difference!.round(2), '0.00', 'difference 0');
});

test('cleanup', async () => {
  await fyo.close();
});
