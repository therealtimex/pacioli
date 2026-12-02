/**
 * Spike 03 / WP1.5 (core-verify r1, R3 and R4):
 *
 * - R3: an existing company imports its first statement while a cheque
 *   written before it is still outstanding. The cheque can be reconciled to
 *   its line, and the reconciliation lists the books/bank difference before
 *   the first line, so `difference` is 0 whenever books and bank agree.
 * - R4: a Payment or JournalEntry that a bank line clears cannot be
 *   cancelled; unreconciling the line first is recorded, and the line can
 *   then be reconciled to the replacement.
 *
 * Company: opening 1000 (05-20), cheque −200 (05-27), June receipts. The
 * statement covers 06-03..06-25: opening 1000, closing 937.50.
 *
 * #57 (lead r37): in 2025, so every date here is before today under any
 * pinned clock (the earliest pinned run is 20 June 2026). A document
 * cancelled "after the statement date" is cancelled today, so the
 * statement must end before it.
 */
import { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { Payment } from 'models/baseModels/Payment/Payment';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import {
  BankLine,
  createDraftFromBankLine,
  getBankLine,
  getBankReconciliation,
  importBankStatementCsv,
  listUnreconciledBankLines,
  reconcileBankLine,
  suggestMatches,
  unreconcileBankLine,
} from '../bankStatement';

const fyo = getTestFyo();
let bank = '';
let expense = '';
let equity = '';
let statement = '';
const docs: Record<string, string> = {};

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

async function paid(
  schemaName: ModelNameEnum.SalesInvoice | ModelNameEnum.PurchaseInvoice,
  party: string,
  rate: number,
  day: string,
  reference: string
) {
  const isSales = schemaName === ModelNameEnum.SalesInvoice;
  const inv = fyo.doc.getNewDoc(schemaName, {
    party,
    account: isSales ? 'Debtors' : 'Creditors',
    date: parseCalendarDate(day),
    items: [{ item: 'Widget', rate: fyo.pesa(rate), quantity: 1 }],
  }) as Invoice;
  await inv.runFormulas();
  await inv.sync();
  await inv.submit();

  const pay = (await inv.getPayment()) as Payment;
  await pay.set('date', parseCalendarDate(day));
  await pay.set('paymentMethod', 'Bank');
  await pay.set(isSales ? 'paymentAccount' : 'account', bank);
  await pay.set('referenceId', reference);
  await pay.set('clearanceDate', day);
  await pay.sync();
  await pay.submit();
  return pay.name!;
}

async function line(match: (l: BankLine) => boolean) {
  const lines = await listUnreconciledBankLines(fyo, { account: bank });
  return lines.find(match)!;
}

async function clearanceDate(payment: string) {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: ['clearanceDate'],
    filters: { name: payment },
  })) as { clearanceDate?: string | null }[];
  return row?.clearanceDate ?? null;
}

/** The bank's balance at `date` from live ledger rows, as the trial balance. */
async function liveBalance(date: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date', 'debit', 'credit', 'reverted'],
    filters: { account: bank },
  })) as { date: string; debit: string; credit: string; reverted: number }[];
  return rows
    .filter((r) => !r.reverted && String(r.date).slice(0, 10) <= date)
    .reduce((a, r) => a.add(r.debit ?? 0).sub(r.credit ?? 0), fyo.pesa(0));
}

test('setup: opening balance, a cheque before the statement, June receipts', async (t) => {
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
    fields: ['name', 'accountType', 'rootType', 'isGroup'],
  })) as Record<string, unknown>[];
  const leaf = (f: (a: Record<string, unknown>) => boolean) =>
    accounts.find((a) => !a.isGroup && f(a))!.name as string;
  bank = leaf((a) => a.accountType === 'Bank');
  expense = leaf((a) => a.rootType === 'Expense');
  equity = leaf((a) => a.rootType === 'Equity');

  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Widget',
      rate: fyo.pesa(1),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Acme', role: 'Customer' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Supplier', role: 'Supplier' })
    .sync();

  const opening = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Opening Entry',
    date: parseCalendarDate('2025-05-20'),
    accounts: [
      { account: bank, debit: fyo.pesa(1000), credit: fyo.pesa(0) },
      { account: equity, debit: fyo.pesa(0), credit: fyo.pesa(1000) },
    ],
  });
  await opening.sync();
  await opening.submit();
  docs.opening = opening.name!;

  docs.cheque = await paid(
    ModelNameEnum.PurchaseInvoice,
    'Supplier',
    200,
    '2025-05-27',
    'CHQ-77'
  );
  docs.a1 = await paid(
    ModelNameEnum.SalesInvoice,
    'Acme',
    110,
    '2025-06-03',
    'A1'
  );
  docs.late = await paid(
    ModelNameEnum.SalesInvoice,
    'Acme',
    300,
    '2025-06-20',
    'A2'
  );

  const result = await importBankStatementCsv(fyo, {
    account: bank,
    content: [
      'Date,Amount,Description,Ref',
      '2025-06-03,110.00,ACME,A1',
      '2025-06-04,-200.00,CHEQUE 77,CHQ-77',
      '2025-06-15,-12.50,FEE,',
      '2025-06-25,40.00,UNKNOWN,',
    ].join('\n'),
    mapping: {
      date: 'Date',
      amount: 'Amount',
      description: 'Description',
      reference: 'Ref',
    },
    source: 'first.csv',
    openingBalance: '1000.00',
    closingBalance: '937.50',
  });
  statement = result.statement!;
  t.equal(result.created.length, 4, 'four lines');

  const a1 = await line((l) => l.reference === 'A1');
  await reconcileBankLine(fyo, a1.name, {
    payment: docs.a1,
    by: 'agent:test',
    reason: 'match',
  });
});

test('R3: before the cheque is reconciled, the opening difference explains a non-zero difference', async (t) => {
  const rec = await getBankReconciliation(fyo, statement);
  t.equal(
    rec.ledgerBalance.round(2),
    '1210.00',
    'ledger 1000 − 200 + 110 + 300'
  );
  t.deepEqual(
    rec.unreconciledLines.map((l) => `${l.date} ${l.amount.round(2)}`),
    ['2025-06-04 -200.00', '2025-06-15 -12.50', '2025-06-25 40.00'],
    'cheque, fee and deposit lines unreconciled'
  );
  t.deepEqual(
    rec.unclearedDocuments.map((d) => `${d.name} ${d.amount.round(2)}`),
    [`${docs.late} 300.00`],
    'the 06-20 receipt is not on the statement'
  );
  const opening = rec.openingDifference!;
  t.deepEqual(
    [
      opening.date,
      opening.ledgerBefore.round(2),
      opening.statementOpening.round(2),
      opening.clearedSince.round(2),
      opening.amount.round(2),
    ],
    ['2025-06-03', '800.00', '1000.00', '0.00', '-200.00'],
    'books 800 before the first line, bank 1000: −200'
  );
  t.deepEqual(
    opening.candidates.map((d) => `${d.name} ${d.amount.round(2)}`),
    [`${docs.opening} 1000.00`, `${docs.cheque} -200.00`],
    'the likely items before the first line are listed'
  );
  t.equal(
    rec.difference!.round(2),
    '-200.00',
    'not agreed yet: difference = the opening difference (verifier r2 R5)'
  );
});

test('R3: a cheque written before the statement is reconciled to its line', async (t) => {
  const cheque = await line((l) => l.reference === 'CHQ-77');
  t.deepEqual(
    (await suggestMatches(fyo, cheque.name)).map((c) => c.name),
    [],
    'not suggested: 8 days apart, outside the 3-day window'
  );
  const result = await reconcileBankLine(fyo, cheque.name, {
    payment: docs.cheque,
    by: 'agent:test',
    reason: 'cheque 77, written 05-27, cleared 06-04',
  });
  t.equal(result.changed, true, 'reconciled');
  t.equal(result.clearedOn, '2025-06-04', "cleared on the line's date");
  t.equal(
    await clearanceDate(docs.cheque),
    '2025-05-27',
    "the cheque's own clearance date is not written to"
  );

  const fee = await line((l) => l.amount.eq(-12.5));
  await rejects(
    t,
    reconcileBankLine(fyo, fee.name, {
      payment: docs.late,
      by: 'agent:test',
      reason: 'x',
    }),
    /does not match/,
    'another amount: refused'
  );

  const rec = await getBankReconciliation(fyo, statement);
  t.deepEqual(
    [
      rec.openingDifference!.clearedSince.round(2),
      rec.openingDifference!.amount.round(2),
    ],
    ['-200.00', '0.00'],
    'the cheque is cleared since: no opening difference left'
  );
  t.deepEqual(
    rec.openingDifference!.candidates.map((d) => d.name),
    [docs.opening],
    'the opening entry is the only uncleared item before the first line'
  );
  t.equal(rec.difference!.round(2), '0.00', 'difference 0');
});

test('R3: a document dated more than 3 days after the line is refused', async (t) => {
  const deposit = await line((l) => l.amount.eq(40));
  const later = await paid(
    ModelNameEnum.SalesInvoice,
    'Acme',
    40,
    '2025-06-29',
    'L'
  );
  await rejects(
    t,
    reconcileBankLine(fyo, deposit.name, {
      payment: later,
      by: 'agent:test',
      reason: 'x',
    }),
    /no later than 3 days after/,
    'refused'
  );
  const doc = await fyo.doc.getDoc(ModelNameEnum.Payment, later);
  await doc.cancel();
});

test('R4: a cleared payment cannot be cancelled until its line is unreconciled', async (t) => {
  const a1Line = (
    await fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, {
      fields: ['name'],
      filters: { reference: 'A1' },
    })
  )[0].name as string;
  const payment = await fyo.doc.getDoc(ModelNameEnum.Payment, docs.a1);
  await rejects(
    t,
    payment.cancel(),
    /is cleared by bank line .* Unreconcile the line first/,
    'cancel refused: BANK_DOCUMENT_RECONCILED'
  );
  const reread = await fyo.doc.getDoc(ModelNameEnum.Payment, docs.a1, {
    skipDocumentCache: true,
  });
  t.equal(!!reread.cancelled, false, 'the payment is not cancelled');

  await rejects(
    t,
    unreconcileBankLine(fyo, a1Line, { by: '', reason: 'x' }),
    /needs who unreconciles/,
    'caller required'
  );
  const result = await unreconcileBankLine(fyo, a1Line, {
    by: 'agent:test',
    reason: 'A1 was paid by a different transfer; payment to be replaced',
  });
  t.deepEqual(
    [result.changed, result.schemaName, result.name],
    [true, 'Payment', docs.a1],
    'unreconciled'
  );
  const lineNow = await getBankLine(fyo, a1Line);
  t.deepEqual(
    [lineNow.status, lineNow.payment, lineNow.journalEntry],
    ['Unreconciled', null, null],
    'the line is Unreconciled, with no link'
  );
  t.equal(
    await clearanceDate(docs.a1),
    '2025-06-03',
    'the payment is not written to'
  );

  const [record] = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['kind', 'referenceName', 'targetName', 'before', 'after', 'note'],
    filters: { name: result.auditRecord! },
  })) as Record<string, string>[];
  const before = JSON.parse(record.before) as Record<string, unknown>;
  t.deepEqual(
    [
      record.kind,
      record.referenceName,
      record.targetName,
      before.payment,
      before.reconciledBy,
      before.reconcileReason,
      before.clearedOn,
    ],
    [
      'BankLineUnreconciled',
      docs.a1,
      a1Line,
      docs.a1,
      'agent:test',
      'match',
      '2025-06-03',
    ],
    'the audit record keeps what was undone'
  );
  t.match(record.note, /agent:test: A1 was paid/, 'and who undid it, why');

  const again = await unreconcileBankLine(fyo, a1Line, {
    by: 'agent:test',
    reason: 'retry',
  });
  t.equal(again.changed, false, 'again: no change');

  // The payment loaded above: a freshly loaded, fully applied payment fails
  // upstream's amount validation on cancel (verifier r1 §6.4, for lead).
  await payment.cancel();
  t.equal(!!payment.cancelled, true, 'now the payment can be cancelled');

  const replacement = await paid(
    ModelNameEnum.SalesInvoice,
    'Acme',
    110,
    '2025-06-03',
    'A1'
  );
  const reconciled = await reconcileBankLine(fyo, a1Line, {
    payment: replacement,
    by: 'agent:test',
    reason: 'replacement payment',
  });
  t.equal(
    reconciled.changed,
    true,
    'the line is reconciled to the replacement'
  );

  const rec = await getBankReconciliation(fyo, statement);
  // The cancel (today) is after the statement (06-25), and its reversal is
  // dated today. Like the trial balance, the reconciliation counts live
  // rows only: the cancelled payment is neither in the balance nor an
  // uncleared item (lead core-task r4, item 1).
  t.deepEqual(
    rec.unclearedDocuments.map((d) => d.name),
    [docs.late],
    'the cancelled payment is not an uncleared item'
  );
  t.equal(
    rec.ledgerBalance.round(2),
    (await liveBalance('2025-06-25')).round(2),
    `the ledger balance is the trial balance at 06-25 (${rec.ledgerBalance.round(
      2
    )})`
  );
  t.equal(
    rec.ledgerBalance.round(2),
    '1210.00',
    'which is 1210.00 (1000 − 200 + 110 + 300)'
  );
  t.equal(rec.difference!.round(2), '0.00', 'difference 0');
});

test('R4: a cleared journal entry cannot be cancelled either; a cancelled draft is replaced', async (t) => {
  const fee = await line((l) => l.amount.eq(-12.5));
  const draft = await createDraftFromBankLine(fyo, fee.name, {
    type: 'JournalEntry',
    account: expense,
  });
  const je = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, draft.name);
  await je.submit();
  await reconcileBankLine(fyo, fee.name, {
    journalEntry: draft.name,
    by: 'agent:test',
    reason: 'bank fee',
  });
  await rejects(
    t,
    je.cancel(),
    /is cleared by bank line/,
    'cancel of a cleared journal entry refused'
  );

  const deposit = await line((l) => l.amount.eq(40));
  const first = await createDraftFromBankLine(fyo, deposit.name, {
    type: 'Payment',
    party: 'Acme',
  });
  const pay = (await fyo.doc.getDoc(ModelNameEnum.Payment, first.name)) as Doc;
  await pay.submit();
  await pay.cancel();
  const second = await createDraftFromBankLine(fyo, deposit.name, {
    type: 'Payment',
    party: 'Acme',
  });
  t.equal(second.created, true, 'a new draft');
  t.notEqual(second.name, first.name, 'not the cancelled one');
  const lineNow = await getBankLine(fyo, deposit.name);
  t.deepEqual(
    [lineNow.status, lineNow.payment],
    ['Drafted', second.name],
    'the line points at the new draft'
  );
});

test('a draft payment for money out to a customer (a refund) credits the bank and is matched', async (t) => {
  const result = await importBankStatementCsv(fyo, {
    account: bank,
    content: 'Date,Amount,Description,Ref\n2025-07-02,-30.00,REFUND ACME,R1',
    mapping: {
      date: 'Date',
      amount: 'Amount',
      description: 'Description',
      reference: 'Ref',
    },
    source: 'july.csv',
  });
  const refund = result.created[0];
  const draft = await createDraftFromBankLine(fyo, refund, {
    type: 'Payment',
    party: 'Acme',
  });
  const pay = await fyo.doc.getDoc(ModelNameEnum.Payment, draft.name);
  // Its paymentType is not asserted: upstream's paymentType formula (no
  // dependsOn) sets Receive on a customer payment with no invoice reference
  // whatever is set (notes.md, finding 10). What it posts is checked below,
  // and matching goes by what it posts.
  t.equal(pay.account, bank, 'paid from the bank account');
  await pay.submit();
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { referenceName: draft.name, account: bank },
  })) as { debit: string; credit: string }[];
  t.deepEqual(
    rows.map((r) => fyo.pesa(r.credit).sub(r.debit).round(2)),
    ['30.00'],
    'the bank is credited 30'
  );
  const reconciled = await reconcileBankLine(fyo, refund, {
    payment: draft.name,
    by: 'agent:test',
    reason: 'own draft',
  });
  t.equal(reconciled.changed, true, 'and the line is reconciled to it');
});

test('import: a retry after a partial import finishes the file', async (t) => {
  const input = {
    account: bank,
    content: [
      'Date,Amount,Description,Ref',
      '2025-08-03,10.00,AUG ONE,',
      '2025-08-04,20.00,AUG TWO,',
      '2025-08-05,30.00,AUG THREE,',
    ].join('\n'),
    mapping: {
      date: 'Date',
      amount: 'Amount',
      description: 'Description',
      reference: 'Ref',
    },
    source: 'august.csv',
    openingBalance: '0',
    closingBalance: '60.00',
  };

  // The third line's insert fails (disk full, crash, …).
  const insert = fyo.db.insert.bind(fyo.db);
  let lines = 0;
  fyo.db.insert = (async (schemaName: string, fieldValueMap: never) => {
    if (
      schemaName === (ModelNameEnum.BankStatementLine as string) &&
      ++lines === 3
    ) {
      throw new Error('simulated failure');
    }
    return await insert(schemaName, fieldValueMap);
  }) as typeof fyo.db.insert;
  await rejects(
    t,
    importBankStatementCsv(fyo, input),
    /simulated failure/,
    'the first import fails part-way'
  );
  fyo.db.insert = insert;

  const count = async () =>
    (
      await fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, {
        fields: ['name'],
        filters: { description: ['like', 'AUG %'] },
      })
    ).length;
  t.equal(await count(), 2, 'two of three lines were written');

  const retry = await importBankStatementCsv(fyo, input);
  t.equal(retry.created.length, 1, 'the retry writes the missing line');
  t.equal(retry.duplicates.length, 2, 'and skips the two already in');
  t.ok(retry.statement, `into the same statement ${String(retry.statement)}`);
  t.equal(await count(), 3, 'all three lines are in');
  const statement = await fyo.doc.getDoc(
    ModelNameEnum.BankStatement,
    retry.statement!,
    { skipDocumentCache: true }
  );
  t.equal(statement.lineCount, 3, 'the statement counts three lines');

  const again = await importBankStatementCsv(fyo, input);
  t.deepEqual(
    [again.statement, again.created.length],
    [null, 0],
    'a third run creates nothing'
  );

  // The same lines with other balances: refused, nothing written.
  fyo.db.insert = (async (schemaName: string, fieldValueMap: never) => {
    if (schemaName === (ModelNameEnum.BankStatementLine as string)) {
      throw new Error('simulated failure');
    }
    return await insert(schemaName, fieldValueMap);
  }) as typeof fyo.db.insert;
  const other = {
    ...input,
    content: input.content + '\n2025-08-06,5.00,AUG FOUR,',
    closingBalance: '65.00',
  };
  await rejects(
    t,
    importBankStatementCsv(fyo, other),
    /simulated failure/,
    'a second file fails before any line'
  );
  fyo.db.insert = insert;
  await rejects(
    t,
    importBankStatementCsv(fyo, { ...other, closingBalance: '99.00' }),
    /imported earlier with other balances/,
    'its retry with other balances is refused (BANK_STATEMENT_CONFLICT)'
  );
  const finished = await importBankStatementCsv(fyo, other);
  t.equal(finished.created.length, 1, 'its retry as given finishes it');
});

test('R5: a books error before the first line is not reconciled away', async (t) => {
  // A 500 bank receipt booked on 05-25 that the bank never had.
  const error = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate('2025-05-25'),
    accounts: [
      { account: bank, debit: fyo.pesa(500), credit: fyo.pesa(0) },
      { account: equity, debit: fyo.pesa(0), credit: fyo.pesa(500) },
    ],
  });
  await error.sync();
  await error.submit();

  const rec = await getBankReconciliation(fyo, statement);
  t.equal(rec.difference!.round(2), '500.00', 'difference 500: not agreed');
  t.equal(
    rec.openingDifference!.amount.round(2),
    '500.00',
    'explained as an opening difference'
  );
  t.ok(
    rec.openingDifference!.candidates.some((d) => d.name === error.name),
    'with the entry among the candidates'
  );
});

test('a document cancelled after the statement date drops out of the reconciliation', async (t) => {
  // R5 left a 500 receipt on 05-25, before the first line, that the bank
  // never had. Cancelling it today (after 06-25) posts its reversal today.
  const [je] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name'],
    filters: { date: '2025-05-25', submitted: true, cancelled: false },
  })) as { name: string }[];
  const before = await getBankReconciliation(fyo, statement);
  t.equal(before.difference!.round(2), '500.00', 'before: difference 500');

  const doc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, je.name);
  await doc.cancel();
  const reversals = (await fyo.db.getAllRaw(
    ModelNameEnum.AccountingLedgerEntry,
    {
      fields: ['date', 'debit', 'credit', 'reverted'],
      filters: { referenceName: je.name, account: bank },
    }
  )) as { date: string; reverted: number }[];
  t.deepEqual(
    reversals
      .map((r) => [
        String(r.date).slice(0, 10) > '2025-06-25' ? 'after 06-25' : r.date,
        r.reverted,
      ])
      .sort(),
    [
      ['2025-05-25T00:00:00.000Z', 1],
      ['after 06-25', 1],
    ],
    'its row and the reversal are both reverted; the reversal is dated after 06-25'
  );

  const rec = await getBankReconciliation(fyo, statement);
  t.equal(
    rec.ledgerBalance.round(2),
    (await liveBalance('2025-06-25')).round(2),
    'the ledger balance is the trial balance at 06-25'
  );
  t.equal(
    rec.ledgerBalance.round(2),
    before.ledgerBalance.sub(500).round(2),
    'the 500 is gone from the balance'
  );
  t.equal(
    rec.openingDifference!.amount.round(2),
    '0.00',
    'opening difference 0'
  );
  t.notOk(
    [...rec.openingDifference!.candidates, ...rec.unclearedDocuments].some(
      (d) => d.name === je.name
    ),
    'the cancelled entry is listed nowhere'
  );
  t.equal(
    rec.difference!.round(2),
    '0.00',
    'difference 0: books and bank agree'
  );
});

test('import: re-importing a fully imported statement with other balances is refused', async (t) => {
  const input = {
    account: bank,
    content: [
      'Date,Amount,Description,Ref',
      '2025-09-01,10.00,SEP ONE,',
      '2025-09-02,-4.00,SEP TWO,',
    ].join('\n'),
    mapping: {
      date: 'Date',
      amount: 'Amount',
      description: 'Description',
      reference: 'Ref',
    },
    source: 'september.csv',
    openingBalance: '100.00',
    closingBalance: '106.00',
  };
  const first = await importBankStatementCsv(fyo, input);
  t.equal(first.created.length, 2, 'imported');
  const stored = async () =>
    (await fyo.db.getAllRaw(ModelNameEnum.BankStatement, {
      fields: ['openingBalance', 'closingBalance'],
      filters: { name: first.statement! },
    })) as Record<string, unknown>[];
  const was = await stored();

  await rejects(
    t,
    importBankStatementCsv(fyo, { ...input, closingBalance: '107.00' }),
    /imported earlier with other balances \(opening 100\.00, closing 106\.00\)/,
    'another closing balance: BANK_STATEMENT_CONFLICT'
  );
  await rejects(
    t,
    importBankStatementCsv(fyo, { ...input, openingBalance: '0' }),
    /imported earlier with other balances/,
    'another opening balance: BANK_STATEMENT_CONFLICT'
  );
  try {
    await importBankStatementCsv(fyo, { ...input, closingBalance: '107.00' });
  } catch (error) {
    t.equal(
      (error as { code?: string }).code,
      'BANK_STATEMENT_CONFLICT',
      'the error code'
    );
  }
  t.deepEqual(await stored(), was, 'the stored balances are unchanged');

  const same = await importBankStatementCsv(fyo, input);
  t.deepEqual(
    [same.statement, same.created.length, same.duplicates.length],
    [null, 0, 2],
    'the same balances: nothing to do, as before'
  );
  const none = await importBankStatementCsv(fyo, {
    ...input,
    openingBalance: undefined,
    closingBalance: undefined,
  });
  t.equal(
    none.duplicates.length,
    2,
    'no balances given: nothing to compare, nothing to do'
  );

  // Stored without balances: balances given later would be dropped.
  const bare = { ...input, content: input.content.replace(/SEP/g, 'OCT') };
  delete (bare as Partial<typeof bare>).openingBalance;
  delete (bare as Partial<typeof bare>).closingBalance;
  await importBankStatementCsv(fyo, bare);
  await rejects(
    t,
    importBankStatementCsv(fyo, { ...bare, closingBalance: '6.00' }),
    /none recorded/,
    'balances for a statement stored without any: refused'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
