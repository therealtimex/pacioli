/**
 * Spike 06 core-task r3: a Drafted bank line is released when its draft is
 * discarded (releaseDraftedBankLine + withDbTransaction). Synthetic company,
 * accounts and figures (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import test, { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';
import {
  createDraftFromBankLine,
  getBankLine,
  importBankLines,
  listUnreconciledBankLines,
  reconcileBankLine,
  releaseDraftedBankLine,
  suggestMatches,
} from '../bankStatement';

const fyo = getTestFyo();
const AR = '131 - Phải thu của khách hàng';
const CAPITAL = '4111 - Vốn góp của chủ sở hữu';
const ADMIN = '6422 - Chi phí quản lý doanh nghiệp';
const CUSTOMER = 'Khách hàng Mẫu V';
let VND = '';
let USD = '';
const L: Record<string, string> = {};
const U: Record<string, string> = {};

type Row = Record<string, unknown>;

async function post(day: string, accounts: Row[]) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts,
  } as DocValueMap);
  await je.sync();
  await je.submit();
  return je.name!;
}

async function exists(schemaName: string, name: string) {
  return await fyo.db.exists(schemaName, name);
}

/** What release may change, and what it must not. */
async function snapshot() {
  const count = (s: string) => fyo.db.count(s);
  return JSON.stringify({
    ledger: await count(ModelNameEnum.AccountingLedgerEntry),
    audit: await count(ModelNameEnum.AuditRecord),
    statements: await fyo.db.getAllRaw(ModelNameEnum.BankStatement, {
      fields: ['*'],
    }),
  });
}

async function refused(
  t: Test,
  fn: () => Promise<unknown>,
  code: string,
  msg: string
) {
  try {
    await fn();
    t.fail(`${msg}: not refused`);
  } catch (error) {
    t.equal((error as { code?: string }).code, code, `${msg}: ${code}`);
  }
}

async function discard(
  lineName: string,
  schemaName: 'Payment' | 'JournalEntry',
  name: string
) {
  return await withDbTransaction(fyo, async () => {
    const result = await releaseDraftedBankLine(fyo, lineName, {
      expectedDocument: { schemaName, name },
    });
    await (await fyo.doc.getDoc(schemaName, name)).delete();
    return result;
  });
}

test('setup: VND and USD bank accounts, a customer, two statements', async (t) => {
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
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: CUSTOMER, role: 'Customer' })
    .sync();
  await post('2026-07-01', [
    { account: USD, foreignDebit: 1000, exchangeRate: 25000 },
    { account: CAPITAL, credit: fyo.pesa(25000000) },
  ]);

  const vnd = await importBankLines(fyo, {
    account: VND,
    lines: [
      ['2026-08-01', '1000000.00', 'KH chuyen khoan', 'R-1'],
      ['2026-08-02', '-200000.00', 'Phi dich vu', 'R-2'],
      ['2026-08-03', '500000.00', 'Thu khac', 'R-3'],
      ['2026-08-04', '-300000.00', 'Chi khac', 'R-4'],
      ['2026-08-05', '-400000.00', 'Chi khac 2', 'R-5'],
      ['2026-08-06', '-600000.00', 'Chi khac 3', 'R-6'],
      ['2026-08-07', '-700000.00', 'Chi khac 4', 'R-7'],
    ].map(([date, amount, description, reference], i) => ({
      row: i + 1,
      date,
      amount,
      description,
      reference,
    })),
    source: 'synthetic-vnd-august.csv',
  });
  vnd.created.forEach((name, i) => (L[i + 1] = name));
  const usd = await importBankLines(fyo, {
    account: USD,
    currency: 'USD',
    lines: [
      {
        row: 1,
        date: '2026-08-10',
        amount: '-12.50',
        description: 'Bank fee',
        reference: 'U-1',
      },
    ],
    source: 'synthetic-usd-august.csv',
  });
  U[1] = usd.created[0];
  t.equal(vnd.created.length, 7, '7 VND lines');
  t.ok(U[1], 'a USD line');
});

test('a Drafted line refuses the delete of its draft, so it must be released', async (t) => {
  const draft = await createDraftFromBankLine(fyo, L[4], {
    type: 'JournalEntry',
    account: ADMIN,
  });
  t.equal((await getBankLine(fyo, L[4])).status, 'Drafted');
  try {
    await (await fyo.doc.getDoc(draft.schemaName, draft.name)).delete();
    t.fail('the draft was deleted under its line');
  } catch {
    t.pass('delete refused while the line names the draft');
  }
  t.ok(await exists(draft.schemaName, draft.name), 'the draft is still there');
  t.equal((await getBankLine(fyo, L[4])).journalEntry, draft.name);
});

test('outside withDbTransaction: refused, nothing changed', async (t) => {
  const line = await getBankLine(fyo, L[4]);
  await refused(
    t,
    () =>
      releaseDraftedBankLine(fyo, L[4], {
        expectedDocument: {
          schemaName: 'JournalEntry',
          name: line.journalEntry!,
        },
      }),
    'BANK_RELEASE_NEEDS_TRANSACTION',
    'no transaction'
  );
  t.equal((await getBankLine(fyo, L[4])).status, 'Drafted', 'still Drafted');
});

test('release then delete (Payment): Unreconciled, matchable and draftable again', async (t) => {
  const draft = await createDraftFromBankLine(fyo, L[1], {
    type: 'Payment',
    party: CUSTOMER,
  });
  t.equal(draft.schemaName, 'Payment');
  const before = await snapshot();

  const result = await discard(L[1], 'Payment', draft.name);
  t.deepEqual(
    result,
    {
      line: L[1],
      schemaName: 'Payment',
      name: draft.name,
      status: 'Unreconciled',
    },
    'result'
  );
  const line = await getBankLine(fyo, L[1]);
  t.deepEqual(
    [line.status, line.payment, line.journalEntry],
    ['Unreconciled', null, null],
    'the line is Unreconciled with no link'
  );
  t.notOk(await exists('Payment', draft.name), 'the draft is deleted');
  t.equal(await snapshot(), before, 'no ledger, statement or audit write');
  t.ok(
    (await listUnreconciledBankLines(fyo, { account: VND })).some(
      (l) => l.name === L[1]
    ),
    'listed as unreconciled'
  );

  // Booked the right way now: a posted receipt on the bank account.
  const je = await post('2026-08-01', [
    { account: VND, debit: fyo.pesa(1000000) },
    { account: AR, party: CUSTOMER, credit: fyo.pesa(1000000) },
  ]);
  t.ok(
    (await suggestMatches(fyo, L[1])).some((m) => m.name === je),
    'suggestMatches offers the line its new document'
  );
  await reconcileBankLine(fyo, L[1], {
    journalEntry: je,
    by: 'test',
    reason: 'booked as a journal entry',
  });
  t.equal((await getBankLine(fyo, L[1])).status, 'Reconciled', 'reconciled');
});

test('release then delete (JournalEntry), then draft again', async (t) => {
  const draft = await createDraftFromBankLine(fyo, L[2], {
    type: 'JournalEntry',
    account: CAPITAL,
  });
  await discard(L[2], 'JournalEntry', draft.name);
  t.equal((await getBankLine(fyo, L[2])).status, 'Unreconciled');
  t.notOk(await exists('JournalEntry', draft.name), 'deleted');

  const again = await createDraftFromBankLine(fyo, L[2], {
    type: 'JournalEntry',
    account: ADMIN,
  });
  t.equal(again.created, true, 'a new draft for the line');
  t.notEqual(again.name, draft.name);
  t.equal((await getBankLine(fyo, L[2])).journalEntry, again.name);
});

test('refused: Reconciled, Unreconciled, a mismatched link, a submitted draft', async (t) => {
  const inTx = (
    line: string,
    schemaName: 'Payment' | 'JournalEntry',
    name: string
  ) =>
    withDbTransaction(fyo, () =>
      releaseDraftedBankLine(fyo, line, {
        expectedDocument: { schemaName, name },
      })
    );

  // L1 is Reconciled (previous test).
  const before = await snapshot();
  const reconciled = await getBankLine(fyo, L[1]);
  await refused(
    t,
    () => inTx(L[1], 'JournalEntry', reconciled.journalEntry!),
    'BANK_LINE_RECONCILED',
    'a reconciled line'
  );
  t.equal((await getBankLine(fyo, L[1])).status, 'Reconciled', 'unchanged');

  // L3 is Unreconciled.
  await refused(
    t,
    () => inTx(L[3], 'JournalEntry', 'JV-9999'),
    'BANK_LINE_NOT_DRAFTED',
    'an unreconciled line'
  );

  // L4 is drafted as a journal entry.
  const l4 = await getBankLine(fyo, L[4]);
  await refused(
    t,
    () => inTx(L[4], 'JournalEntry', 'JV-9999'),
    'BANK_LINE_DRAFT_MISMATCH',
    'another document'
  );
  await refused(
    t,
    () => inTx(L[4], 'Payment', l4.journalEntry!),
    'BANK_LINE_DRAFT_MISMATCH',
    'the right name, the wrong schema'
  );
  t.equal(
    (await getBankLine(fyo, L[4])).journalEntry,
    l4.journalEntry,
    'still drafted as before'
  );

  // L5 drafted, then its draft submitted.
  const d5 = await createDraftFromBankLine(fyo, L[5], {
    type: 'JournalEntry',
    account: ADMIN,
  });
  await (
    await fyo.doc.getDoc('JournalEntry', d5.name, { skipDocumentCache: true })
  ).submit();
  const midway = await snapshot();
  await refused(
    t,
    () => inTx(L[5], 'JournalEntry', d5.name),
    'BANK_DRAFT_SUBMITTED',
    'a submitted draft'
  );
  t.equal((await getBankLine(fyo, L[5])).status, 'Drafted', 'unchanged');
  t.equal(await snapshot(), midway, 'refusals write nothing');
  t.notEqual(before, midway, '(the submit itself posted)');

  await refused(
    t,
    () =>
      withDbTransaction(fyo, () =>
        releaseDraftedBankLine(fyo, L[4], {
          expectedDocument: undefined as never,
        })
      ),
    'BANK_TARGET_REQUIRED',
    'no expectedDocument'
  );
});

test('rollback: a failed delete leaves the line Drafted and the draft in place', async (t) => {
  const draft = await createDraftFromBankLine(fyo, L[6], {
    type: 'JournalEntry',
    account: ADMIN,
  });
  // Prime the cache with the Drafted line, as a caller would.
  await fyo.doc.getDoc(ModelNameEnum.BankStatementLine, L[6]);

  // The release runs, then the delete fails.
  try {
    await withDbTransaction(fyo, async () => {
      await releaseDraftedBankLine(fyo, L[6], {
        expectedDocument: { schemaName: 'JournalEntry', name: draft.name },
      });
      t.equal(
        (await getBankLine(fyo, L[6])).status,
        'Unreconciled',
        'inside: released'
      );
      throw new Error('delete failed');
    });
    t.fail('no error');
  } catch (error) {
    t.equal((error as Error).message, 'delete failed', 'the error is rethrown');
  }
  let line = await getBankLine(fyo, L[6]);
  t.deepEqual(
    [line.status, line.journalEntry],
    ['Drafted', draft.name],
    'rolled back: Drafted, still linked'
  );
  const cached = await fyo.doc.getDoc(ModelNameEnum.BankStatementLine, L[6]);
  t.equal(
    cached.status,
    'Drafted',
    'the doc cache does not serve the rolled-back value'
  );

  // The release and the delete both ran, then something after them failed:
  // both are undone together.
  try {
    await withDbTransaction(fyo, async () => {
      await releaseDraftedBankLine(fyo, L[6], {
        expectedDocument: { schemaName: 'JournalEntry', name: draft.name },
      });
      await (await fyo.doc.getDoc('JournalEntry', draft.name)).delete();
      t.notOk(await exists('JournalEntry', draft.name), 'inside: deleted');
      throw new Error('a later step failed');
    });
  } catch {
    // expected
  }
  line = await getBankLine(fyo, L[6]);
  t.deepEqual(
    [line.status, line.journalEntry],
    ['Drafted', draft.name],
    'rolled back: the line is Drafted'
  );
  t.ok(await exists('JournalEntry', draft.name), 'and the draft is back');

  // And it still releases afterwards.
  await discard(L[6], 'JournalEntry', draft.name);
  t.equal((await getBankLine(fyo, L[6])).status, 'Unreconciled', 'released');
});

test('a foreign-currency line', async (t) => {
  const draft = await createDraftFromBankLine(fyo, U[1], {
    type: 'JournalEntry',
    account: ADMIN,
    exchangeRate: '25100',
  });
  t.equal((await getBankLine(fyo, U[1])).status, 'Drafted');
  const before = await snapshot();
  await discard(U[1], 'JournalEntry', draft.name);
  const line = await getBankLine(fyo, U[1]);
  t.deepEqual(
    [line.status, line.journalEntry, line.currency, line.foreignAmount?.float],
    ['Unreconciled', null, 'USD', -12.5],
    'Unreconciled, still USD −12.50'
  );
  t.notOk(await exists('JournalEntry', draft.name), 'deleted');
  t.equal(await snapshot(), before, 'no ledger, statement or audit write');

  const je = await post('2026-08-10', [
    { account: ADMIN, debit: fyo.pesa(313750) },
    { account: USD, foreignCredit: 12.5, exchangeRate: 25100 },
  ]);
  t.ok(
    (await suggestMatches(fyo, U[1])).some((m) => m.name === je),
    'matched on the USD amount again'
  );
});

test('withDbTransaction: an inner rollback keeps the outer writes', async (t) => {
  await withDbTransaction(fyo, async () => {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, { name: 'Outer', role: 'Customer' })
      .sync();
    try {
      await withDbTransaction(fyo, async () => {
        await fyo.doc
          .getNewDoc(ModelNameEnum.Party, { name: 'Inner', role: 'Customer' })
          .sync();
        throw new Error('inner fails');
      });
    } catch {
      // expected
    }
  });
  t.deepEqual(
    [await exists('Party', 'Outer'), await exists('Party', 'Inner')],
    [true, false],
    'outer committed, inner rolled back'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
