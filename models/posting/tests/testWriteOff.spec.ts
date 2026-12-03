/**
 * Spike 05 / WP1.2: a payment's write-off comes off the cash side, so the
 * party's account moves by the full amount; files posted the upstream way are
 * repaired through runLedgerMigration, after a backup, with an AuditRecord per
 * row, idempotently, and refused if the books would not balance. The pre-fix
 * fixture is made by upstream's own applyWriteOffPosting (kept below as it
 * was). Synthetic company and figures (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { Party } from 'models/baseModels/Party/Party';
import { Payment } from 'models/baseModels/Payment/Payment';
import { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { exemptBooksRule } from 'tests/booksSound';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { runLedgerMigration } from '../ledgerGuard';
import {
  planWriteOffRepair,
  repairWriteOffPostings,
  WRITE_OFF_REPAIR,
} from '../writeOffRepair';

const fyo = getTestFyo();
// #54: unsound on purpose (lead r30 B).
exemptBooksRule(
  fyo,
  'R4',
  'two legacy write-offs left unrepaired on purpose (an edited shape, the 950/1,000 one): the spec asserts Debtors 971 against 800'
);
const CUSTOMER = 'Khach Le';
const SUPPLIER = 'NCC Mau';
let bank = '';
let writeOff = '';
type Row = Record<string, unknown>;

/**
 * Upstream's validateTotalReferenceAmount, in short: references up to
 * amount + write-off (core-verify s05 r1 R1).
 */
function upstreamValidateTotalReferenceAmount(this: Payment) {
  const references = ((this.for ?? []) as { amount?: Money }[]).reduce(
    (a, r) => a.add(r.amount ?? 0),
    fyo.pesa(0)
  );
  if (
    !(this.amount as Money).add((this.writeoff as Money) ?? 0).gte(references)
  ) {
    throw new Error('upstream: references beyond amount + write-off');
  }
}

/** Upstream Frappe Books' applyWriteOffPosting, unchanged (the old way). */
async function upstreamApplyWriteOffPosting(
  this: Payment,
  posting: LedgerPosting
) {
  const writeoff = this.writeoff as Money;
  if (writeoff.isZero()) {
    return posting;
  }

  const account = this.account as string;
  const paymentAccount = this.paymentAccount as string;
  const writeOffAccount = this.fyo.singles.AccountingSettings!
    .writeOffAccount as string;

  if (this.paymentType === 'Pay') {
    await posting.credit(paymentAccount, writeoff);
    await posting.debit(writeOffAccount, writeoff);
  } else {
    await posting.debit(account, writeoff);
    await posting.credit(writeOffAccount, writeoff);
  }
}

async function invoice(
  schemaName: string,
  party: string,
  rate: number,
  day: string
) {
  const inv = fyo.doc.getNewDoc(schemaName, {
    party,
    date: parseCalendarDate(day),
    items: [{ item: 'Widget', rate: fyo.pesa(rate), quantity: 1 }],
  } as DocValueMap) as Invoice;
  await inv.runFormulas();
  await inv.sync();
  await inv.submit();
  return inv;
}

/** Pays the whole invoice with `writeoff` of it written off. */
async function settle(inv: Invoice, writeoff: number, day: string) {
  const pay = (await inv.getPayment()) as Payment;
  await pay.set('date', parseCalendarDate(day));
  await pay.set('paymentMethod', 'Cash');
  await pay.set(
    inv.schemaName === ModelNameEnum.SalesInvoice
      ? 'paymentAccount'
      : 'account',
    bank
  );
  await pay.set('writeoff', fyo.pesa(writeoff));
  await pay.sync();
  await pay.submit();
  return pay;
}

/** Live rows of a document: "account side amount". */
async function rows(name: string, live = true) {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit', 'reverted', 'reverts'],
      filters: { referenceName: name },
    })) as Row[]
  )
    .filter((r) => !live || !r.reverted)
    .map((r) => {
      const d = fyo.pesa(r.debit as string);
      return `${String(r.account)} ${d.isZero() ? 'Cr' : 'Dr'} ${(d.isZero()
        ? fyo.pesa(r.credit as string)
        : d
      ).round(0)}${r.reverts ? ' (reversal)' : ''}`;
    })
    .sort();
}

/** Ledger balance (debit − credit) of an account, optionally for a party. */
async function balance(account: string, party?: string) {
  const all = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { account, reverted: false, ...(party ? { party } : {}) },
  })) as Row[];
  return all
    .reduce(
      (a, r) => a.add(r.debit as string).sub(r.credit as string),
      fyo.pesa(0)
    )
    .round(0);
}

async function outstanding(schemaName: string, name: string) {
  return (
    (await fyo.getValue(schemaName, name, 'outstandingAmount')) as Money
  ).round(0);
}

async function partyOutstanding(party: string) {
  const doc = (await fyo.doc.getDoc(ModelNameEnum.Party, party, {
    skipDocumentCache: true,
  })) as Party;
  return (doc.outstandingAmount as Money).round(0);
}

async function refused(
  t: Test,
  run: () => Promise<unknown>,
  pattern: RegExp | string,
  msg: string
) {
  try {
    await run();
    t.fail(`${msg}: not refused`);
  } catch (error) {
    const e = error as { code?: string; message?: string };
    if (typeof pattern === 'string') {
      t.equal(e.code, pattern, `${msg}: ${pattern}`);
    } else {
      t.match(String(e.message), pattern, msg);
    }
  }
}

async function ledgerSnapshot() {
  return JSON.stringify(
    await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['name', 'account', 'debit', 'credit', 'reverted'],
      orderBy: 'name',
      order: 'asc',
    })
  );
}

test('setup: a company with a write-off account', async (t) => {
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
  writeOff = fyo.singles.AccountingSettings!.writeOffAccount as string;
  const [cash] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Cash', isGroup: false },
  })) as Row[];
  bank = cash.name as string;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Widget',
      rate: fyo.pesa(100),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: CUSTOMER, role: 'Customer' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: SUPPLIER, role: 'Supplier' })
    .sync();
  t.ok(writeOff && bank, `write-off ${writeOff}, cash ${bank}`);
});

test('a receipt with a write-off clears the receivable', async (t) => {
  const inv = await invoice(
    ModelNameEnum.SalesInvoice,
    CUSTOMER,
    1000,
    '2026-03-02'
  );
  const pay = await settle(inv, 50, '2026-03-05');
  t.deepEqual(
    await rows(pay.name!),
    [
      `Debtors Cr 1000`,
      `${bank} Cr 50`,
      `${bank} Dr 1000`,
      `${writeOff} Dr 50`,
    ].sort(),
    'Dr cash 950 (1000 − 50), Dr write-off 50, Cr Debtors 1000'
  );
  t.deepEqual(
    [
      await outstanding(ModelNameEnum.SalesInvoice, inv.name!),
      await balance('Debtors', CUSTOMER),
      await partyOutstanding(CUSTOMER),
      await balance(bank),
      await balance(writeOff),
    ],
    ['0', '0', '0', '950', '50'],
    'invoice outstanding 0 = the party on Debtors 0; cash 950; expense 50'
  );
});

test('a payment out with a write-off clears the payable', async (t) => {
  const inv = await invoice(
    ModelNameEnum.PurchaseInvoice,
    SUPPLIER,
    400,
    '2026-03-03'
  );
  const pay = await settle(inv, 20, '2026-03-06');
  t.deepEqual(
    await rows(pay.name!),
    [
      `${bank} Cr 400`,
      `${bank} Dr 20`,
      `${writeOff} Cr 20`,
      `Creditors Dr 400`,
    ].sort(),
    'Dr Creditors 400, Cr cash 380 (400 − 20), Cr write-off 20'
  );
  t.deepEqual(
    [
      await outstanding(ModelNameEnum.PurchaseInvoice, inv.name!),
      await balance('Creditors', SUPPLIER),
      await partyOutstanding(SUPPLIER),
      await balance(bank),
    ],
    ['0', '0', '0', '570'],
    'invoice outstanding 0 = the party on Creditors 0; cash 950 − 380'
  );
});

test('a write-off beyond the amount, or references beyond it, is refused', async (t) => {
  const inv = await invoice(
    ModelNameEnum.SalesInvoice,
    CUSTOMER,
    300,
    '2026-03-04'
  );
  const pay = (await inv.getPayment()) as Payment;
  await pay.set('paymentMethod', 'Cash');
  await pay.set('paymentAccount', bank);
  await pay.set('writeoff', fyo.pesa(301));
  await refused(
    t,
    () => pay.sync(),
    /Write Off.*between 0 and/,
    'write-off 301 on 300'
  );

  const short = (await inv.getPayment()) as Payment;
  await short.set('paymentMethod', 'Cash');
  await short.set('paymentAccount', bank);
  await short.set('writeoff', fyo.pesa(10));
  // A save recomputes amount from the references (300); the rule itself:
  short.amount = fyo.pesa(290);
  await refused(
    t,
    () => Promise.resolve(short.validateTotalReferenceAmount()),
    /write-off .* included\)\s*is less than the total amount allocated/,
    'amount 290 (write-off 10 in it) for references of 300'
  );
  t.equal(
    await outstanding(ModelNameEnum.SalesInvoice, inv.name!),
    '300',
    'the invoice is untouched'
  );
});

const legacy: Record<string, string> = {};
let grossRows: string[] = [];

test('fixture: payments posted the upstream way', async (t) => {
  const fixed = Payment.prototype.applyWriteOffPosting;
  const fixedTotal = Payment.prototype.validateTotalReferenceAmount;
  Payment.prototype.applyWriteOffPosting =
    upstreamApplyWriteOffPosting as never;
  Payment.prototype.validateTotalReferenceAmount =
    upstreamValidateTotalReferenceAmount as never;
  try {
    const a = await invoice(
      ModelNameEnum.SalesInvoice,
      CUSTOMER,
      2000,
      '2026-04-01'
    );
    legacy.receipt = (await settle(a, 100, '2026-04-02')).name!;
    const b = await invoice(
      ModelNameEnum.PurchaseInvoice,
      SUPPLIER,
      600,
      '2026-04-01'
    );
    legacy.payout = (await settle(b, 30, '2026-04-02')).name!;
    const c = await invoice(
      ModelNameEnum.SalesInvoice,
      CUSTOMER,
      500,
      '2026-04-03'
    );
    const cancelled = await settle(c, 25, '2026-04-04');
    await cancelled.cancel();
    legacy.cancelled = cancelled.name!;
    const d = await invoice(
      ModelNameEnum.SalesInvoice,
      CUSTOMER,
      700,
      '2026-04-05'
    );
    legacy.edited = (await settle(d, 70, '2026-04-06')).name!;

    // Upstream allowed this: money 950 and a write-off 50 settling 1,000,
    // with amount 950 (the write-off on top of it).
    const e = await invoice(
      ModelNameEnum.SalesInvoice,
      CUSTOMER,
      1000,
      '2026-04-07'
    );
    const gross = (await e.getPayment()) as Payment;
    await gross.set('date', parseCalendarDate('2026-04-08'));
    await gross.set('paymentMethod', 'Cash');
    await gross.set('paymentAccount', bank);
    await gross.set('amount', fyo.pesa(950));
    await gross.set('writeoff', fyo.pesa(50));
    (gross.for as { amount: Money }[])[0].amount = fyo.pesa(1000);
    await gross.sync();
    await gross.submit();
    legacy.gross = gross.name!;
  } finally {
    Payment.prototype.applyWriteOffPosting = fixed;
    Payment.prototype.validateTotalReferenceAmount = fixedTotal;
  }

  t.deepEqual(
    [
      (
        (await fyo.getValue(
          ModelNameEnum.Payment,
          legacy.gross,
          'amount'
        )) as Money
      ).round(0),
      await rows(legacy.gross),
    ],
    [
      '950',
      [
        `${bank} Dr 950`,
        `Debtors Cr 950`,
        `Debtors Dr 50`,
        `${writeOff} Cr 50`,
      ].sort(),
    ],
    'upstream: amount 950, references 1,000, write-off on top'
  );
  grossRows = await rows(legacy.gross);

  t.deepEqual(
    await rows(legacy.receipt),
    [
      `${bank} Dr 2000`,
      `${writeOff} Cr 100`,
      `Debtors Cr 2000`,
      `Debtors Dr 100`,
    ].sort(),
    'upstream receipt: Dr Debtors 100, Cr write-off 100'
  );
  // Open for the customer: 300 (refused payments above) and 500 (the
  // cancelled payment's invoice).
  t.deepEqual(
    [await balance('Debtors', CUSTOMER), await partyOutstanding(CUSTOMER)],
    ['1070', '800'],
    'Debtors 1,070 against an outstanding 800: the write-offs (100, 70) and the 950/1,000 payment (100) sit on it (Spike 04 risk 5)'
  );

  // A payment whose rows were edited by hand is not the upstream shape.
  const edited = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name', 'account', 'debit', 'credit'],
    filters: { referenceName: legacy.edited },
  })) as Row[];
  await runLedgerMigration(
    fyo,
    { name: 'test-edit', reason: 'make an odd shape', by: 'test' },
    async (writer) => {
      for (const r of edited) {
        if (r.account === writeOff) {
          await writer.update({ name: r.name as string, credit: fyo.pesa(71) });
        }

        if (r.account === 'Debtors' && fyo.pesa(r.debit as string).eq(70)) {
          await writer.update({ name: r.name as string, debit: fyo.pesa(71) });
        }
      }
    }
  );
});

test('the repair: needs a backup; refused if the books would not balance', async (t) => {
  const plan = await planWriteOffRepair(fyo);
  t.deepEqual(
    [
      plan.repaired.map((r) => [r.name, r.cancelled]),
      plan.changes.length,
      plan.notRepaired.map((r) => r.name),
    ],
    [
      [
        [legacy.receipt, false],
        [legacy.payout, false],
        [legacy.cancelled, true],
      ].sort(),
      8,
      [legacy.edited, legacy.gross],
    ],
    'plan: three payments (8 rows; the cancelled one with its reversals); the edited one left'
  );

  const before = await ledgerSnapshot();
  await refused(
    t,
    () =>
      repairWriteOffPostings(fyo, {
        by: 'test',
        reason: 'r',
        backupPath: null,
      }),
    'WRITE_OFF_REPAIR_BACKUP_REQUIRED',
    'no backup'
  );

  // A stray row elsewhere: the books do not balance, so the repair refuses.
  let stray = '';
  await runLedgerMigration(
    fyo,
    { name: 'test-stray', reason: 'unbalance the books', by: 'test' },
    async (writer) => {
      const out = await writer.insert({
        account: bank,
        date: new Date('2026-04-30T00:00:00.000Z'),
        referenceType: 'JournalEntry',
        referenceName: 'STRAY',
        debit: fyo.pesa(1),
        credit: fyo.pesa(0),
        reverted: false,
        created: new Date(),
        modified: new Date(),
        createdBy: 'test',
        modifiedBy: 'test',
      });
      stray = out.name as string;
    }
  );
  await refused(
    t,
    () =>
      repairWriteOffPostings(fyo, {
        by: 'test',
        reason: 'r',
        backupPath: '/backups/synthetic.books.db',
      }),
    'WRITE_OFF_REPAIR_UNBALANCED',
    'unbalanced books'
  );
  await runLedgerMigration(
    fyo,
    { name: 'test-stray', reason: 'remove it', by: 'test' },
    async (writer) => {
      await writer.delete(stray);
    }
  );
  t.equal(await ledgerSnapshot(), before, 'nothing was changed by either');
});

test('the repair: rows turned, audited, idempotent', async (t) => {
  const result = await repairWriteOffPostings(fyo, {
    by: 'test',
    reason: 'repair the upstream write-off posting',
    backupPath: '/backups/synthetic_before-writeoff-repair.books.db',
  });
  t.equal(result.repaired.length, 3, 'three payments repaired');
  t.deepEqual(
    await rows(legacy.receipt),
    [
      `${bank} Cr 100`,
      `${bank} Dr 2000`,
      `${writeOff} Dr 100`,
      `Debtors Cr 2000`,
    ].sort(),
    'receipt: now Cr cash 100, Dr write-off 100'
  );
  t.deepEqual(
    await rows(legacy.payout),
    [
      `${bank} Cr 600`,
      `${bank} Dr 30`,
      `${writeOff} Cr 30`,
      `Creditors Dr 600`,
    ].sort(),
    'payment out: now Dr cash 30, Cr write-off 30'
  );
  t.deepEqual(
    await rows(legacy.cancelled, false),
    [
      `${bank} Cr 25`,
      `${bank} Cr 500 (reversal)`,
      `${bank} Dr 25 (reversal)`,
      `${bank} Dr 500`,
      `${writeOff} Cr 25 (reversal)`,
      `${writeOff} Dr 25`,
      `Debtors Cr 500`,
      `Debtors Dr 500 (reversal)`,
    ].sort(),
    'cancelled: rows and their reversals turned alike'
  );
  t.deepEqual(
    [await balance('Debtors', CUSTOMER), await partyOutstanding(CUSTOMER)],
    ['971', '800'],
    'Debtors 971 against 800: only the edited payment (71) and the 950/1,000 one (100), both left as they were, still differ'
  );
  t.deepEqual(
    await rows(legacy.gross),
    grossRows,
    'the payment whose references exceed its amount: rows untouched'
  );
  t.equal(
    await balance('Creditors', SUPPLIER),
    '0',
    'Creditors 0 for the supplier'
  );

  const audit = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['kind', 'targetName', 'before', 'after', 'backupPath', 'note'],
    filters: { run: result.run! },
  })) as Row[];
  t.deepEqual(
    [
      audit.filter((a) => a.kind === 'LedgerEntryChanged').length,
      audit.filter((a) => a.kind === 'LedgerMigration').length,
      audit.find((a) => a.kind === 'RunCompleted')?.backupPath,
    ],
    [8, 1, '/backups/synthetic_before-writeoff-repair.books.db'],
    'one record per changed row (before and after), the run, and the backup'
  );
  t.match(
    String(audit.find((a) => a.kind === 'LedgerMigration')?.note),
    /backup: \/backups\/synthetic_before-writeoff-repair\.books\.db/,
    'the run names the backup'
  );

  const snapshot = await ledgerSnapshot();
  const again = await repairWriteOffPostings(fyo, {
    by: 'test',
    reason: 'again',
    backupPath: null,
  });
  t.deepEqual(
    [again.run, again.repaired.length, again.notRepaired.map((r) => r.name)],
    [null, 0, [legacy.edited, legacy.gross]],
    'a second run finds nothing (no backup needed) and writes nothing'
  );
  t.equal(await ledgerSnapshot(), snapshot, 'the ledger is unchanged');
  const runs = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['name'],
    filters: { source: WRITE_OFF_REPAIR, kind: 'RunCompleted' },
  })) as Row[];
  t.equal(runs.length, 1, 'one completed run');
});

test('the books balance', async (t) => {
  t.equal(
    await (async () => {
      // #54: every row, no `reverted` filter, on purpose: the company's
      // Dr = Cr holds with or without reversals.
      const all = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['debit', 'credit'],
      })) as Row[];
      return all
        .reduce(
          (a, r) => a.add(r.debit as string).sub(r.credit as string),
          fyo.pesa(0)
        )
        .round(2);
    })(),
    '0.00',
    'debits = credits'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
