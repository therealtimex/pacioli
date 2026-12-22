/**
 * Invariant 14 (Spike 03, bank), in-process half. Owner: verifier.
 *
 * Builds a NEW file-backed USD company (the path must not exist) with the
 * models of the worktree under review, imports a CSV statement and checks,
 * reading the file back with node:sqlite:
 *   - re-importing (same order, other order) creates nothing; import posts nothing;
 *   - reconcile leaves the payment unchanged (lead decision, core-task r3:
 *     the line is the record, cleared on its date); same line + same payment
 *     again changes nothing; a line clears at most one document and a
 *     document is cleared by at most one line; caller required;
 *   - drafts from unmatched lines (JE, Payment) are unsubmitted and post nothing;
 *   - getBankReconciliation equals the identity rebuilt from
 *     AccountingLedgerEntry, and difference is 0 when books and bank agree —
 *     including a cheque written before the first statement line that the
 *     bank clears inside the statement more than MATCH_WINDOW_DAYS later;
 *   - a cleared payment entered by mistake: either the cancel is refused and
 *     the line can be released (unreconcileBankLine), or the cancel releases
 *     it; then the line clears the replacement and difference is 0;
 *   - a books error before the first line (a 500 receipt the bank never had)
 *     makes difference non-zero.
 *
 * Run from the root of the worktree under review:
 * (./scripts/runner.sh does not work here: from a path outside the worktree,
 * importHelpers needs a tslib this directory does not have)
 *   IS_TEST=true TS_NODE_TRANSPILE_ONLY=true TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","importHelpers":false}' \
 *     node -r ts-node/register -r tsconfig-paths/register <path>/bank-inprocess.ts /abs/new.books.db
 * Exit 0 = all passed, 1 = a check failed.
 */
import { ModelNameEnum } from 'models/types';
import { Payment } from 'models/baseModels/Payment/Payment';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import {
  createDraftFromBankLine,
  getBankReconciliation,
  importBankStatementCsv,
  listUnreconciledBankLines,
  reconcileBankLine,
} from 'models/bank/bankStatement';
// eslint-disable-next-line
const { DatabaseSync } = require('node:sqlite');

const out = process.argv[2];
const fyo = getTestFyo();
let pass = 0;
let fail = 0;
const ok = (c: boolean, m: string) => {
  c ? pass++ : fail++;
  console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`);
};
async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'OK';
  } catch (e) {
    return String((e as { code?: string }).code ?? (e as Error).message);
  }
}
const MAP = { date: 'Date', amount: 'Amount', description: 'Description', reference: 'Ref' };

let bank = '';
/** Invoice for `rate`, paid `amount` (default: in full) through the bank. */
async function paid(party: string, rate: number, day: string, ref: string, amount?: number) {
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party, account: 'Debtors', date: parseCalendarDate(day),
    items: [{ item: 'Widget', rate: fyo.pesa(rate), quantity: 1 }],
  }) as Invoice;
  await inv.runFormulas(); await inv.sync(); await inv.submit();
  const pay = (await inv.getPayment()) as Payment;
  await pay.set('date', parseCalendarDate(day));
  await pay.set('paymentMethod', 'Bank');
  await pay.set('paymentAccount', bank);
  await pay.set('referenceId', ref);
  await pay.set('referenceDate', parseCalendarDate(day));
  await pay.set('clearanceDate', parseCalendarDate(day));
  if (amount !== undefined) {
    await pay.set('amount', fyo.pesa(amount));
    await (pay.for as unknown as { set: (f: string, v: unknown) => Promise<void> }[])[0].set('amount', fyo.pesa(amount));
  }
  await pay.sync(); await pay.submit();
  return pay.name!;
}
async function supplierPay(party: string, amount: number, day: string, ref: string) {
  const pay = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party, paymentType: 'Pay', date: parseCalendarDate(day), account: bank,
    paymentAccount: 'Creditors', paymentMethod: 'Bank', amount: fyo.pesa(amount), referenceId: ref, referenceDate: parseCalendarDate(day), clearanceDate: parseCalendarDate(day),
  }) as Payment;
  await pay.sync(); await pay.submit();
  return pay.name!;
}

const raw = () => new DatabaseSync(out, { readOnly: true });
function counts() {
  const db = raw();
  const r = Object.fromEntries(
    ['AccountingLedgerEntry', 'BankStatement', 'BankStatementLine', 'Payment', 'JournalEntry'].map((t) => [
      t, (db.prepare(`select count(*) c from ${t}`).get() as { c: number }).c,
    ])
  );
  db.close();
  return JSON.stringify(r);
}
/** cents as BigInt from a stored decimal string */
const cents = (s: unknown) => {
  const [i, f = ''] = String(s ?? '0').split('.');
  const neg = i.startsWith('-');
  const v = BigInt(i.replace('-', '') || '0') * 100n + BigInt((f + '00').slice(0, 2));
  return neg ? -v : v;
};
const fmt = (c: bigint) => `${c < 0n ? '-' : ''}${(c < 0n ? -c : c) / 100n}.${String((c < 0n ? -c : c) % 100n).padStart(2, '0')}`;

/** Independent identity from the db: ledger(<=to) vs closing - unreconciled + uncleared. */
function identity(statement: string) {
  const db = raw();
  const st = db.prepare('select * from BankStatement where name=?').get(statement) as Record<string, unknown>;
  const to = String(st.toDate).slice(0, 10);
  const acct = st.account;
  // live rows only (as the trial balance): a cancelled document is out of the books
  const ale = db.prepare('select date, debit, credit, referenceType, referenceName from AccountingLedgerEntry where account=? and reverted=0').all(acct) as Record<string, unknown>[];
  let ledger = 0n;
  const docs = new Map<string, { amt: bigint; date: string }>();
  for (const r of ale) {
    const d = String(r.date).slice(0, 10);
    if (d > to) continue;
    const net = cents(r.debit) - cents(r.credit);
    ledger += net;
    const k = `${r.referenceType}:${r.referenceName}`;
    const e = docs.get(k) ?? { amt: 0n, date: d };
    e.amt += net; e.date = e.date < d ? e.date : d;
    docs.set(k, e);
  }
  const lines = (db.prepare('select * from BankStatementLine where account=?').all(acct) as Record<string, unknown>[])
    .filter((l) => String(l.date).slice(0, 10) <= to);
  const first = lines.map((l) => String(l.date).slice(0, 10)).sort()[0];
  const cleared = new Set(lines.filter((l) => l.status === 'Reconciled').map((l) => (l.payment ? `Payment:${l.payment}` : `JournalEntry:${l.journalEntry}`)));
  const unrec = lines.filter((l) => l.status !== 'Reconciled').reduce((a, l) => a + cents(l.amount), 0n);
  const unclearedAll = [...docs].filter(([k, d]) => !cleared.has(k) && d.amt !== 0n);
  const uncleared = unclearedAll.filter(([, d]) => d.date >= first).reduce((a, [, d]) => a + d.amt, 0n);
  const closing = cents(st.closingBalance);
  db.close();
  return { ledger, closing, unrec, uncleared, diff: ledger - (closing - unrec + uncleared), first, preFirstUncleared: unclearedAll.filter(([, d]) => d.date < first).map(([k, d]) => `${k}@${d.date} ${fmt(d.amt)}`) };
}

async function main() {
  await setupInstance(out, { ...getTestSetupWizardOptions(), country: 'United States', currency: 'USD', chartOfAccounts: 'Standard Chart of Accounts', bankName: 'First Bank' }, fyo);
  const accts = (await fyo.db.getAllRaw(ModelNameEnum.Account, { fields: ['name', 'accountType', 'rootType', 'isGroup'] })) as Record<string, unknown>[];
  bank = accts.find((a) => a.accountType === 'Bank' && !a.isGroup)!.name as string;
  const expense = accts.find((a) => a.rootType === 'Expense' && !a.isGroup)!.name as string;
  await fyo.doc.getNewDoc(ModelNameEnum.Item, { name: 'Widget', rate: fyo.pesa(100), unit: 'Unit', for: 'Both' }).sync();
  for (const name of ['A', 'B', 'C', 'S']) await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  await (await fyo.doc.getDoc(ModelNameEnum.AccountingSettings)).setAndSync('enablePartialPayment', true);

  // Books: opening capital 1000 on 05-20 (agreed with the bank), a cheque
  // to S written 05-27 that the bank clears 06-04 (8 days later), and June
  // receipts. Two identical 50.00 receipts on 06-10.
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry', date: parseCalendarDate('2026-05-20'),
    accounts: [{ account: bank, debit: fyo.pesa(1000), credit: fyo.pesa(0) }, { account: 'Capital Stock', debit: fyo.pesa(0), credit: fyo.pesa(1000) }],
  });
  await je.sync(); await je.submit();
  const cheque = await supplierPay('S', 200, '2026-05-27', 'CHQ-77');
  const pa = await paid('A', 110, '2026-06-02', 'A1');
  const pb1 = await paid('B', 50, '2026-06-10', 'B1');
  // Partly paid (120 invoice, 50 paid, 70 left): upstream refuses to cancel a payment
  // larger than its invoice's current outstanding (F2), which would hide R4.
  const pb2 = await paid('B', 120, '2026-06-10', 'B2', 50);
  const pc = await paid('C', 300, '2026-06-20', 'C1'); // not on the statement (uncleared)

  // Statement 06-01..06-30: opening 1000 (the bank has not cleared the
  // cheque yet), lines: 06-03 +110 A1; 06-04 -200 CHQ-77; 06-10 +50 twice;
  // 06-15 -12.50 bank fee (no document); 06-25 +40 unknown receipt.
  // closing = 1000 + 110 - 200 + 100 - 12.5 + 40 = 1037.50
  const csv = [
    'Date,Amount,Description,Ref',
    '2026-06-03,110.00,Receipt A,A1',
    '2026-06-04,-200.00,Cheque 77,CHQ-77',
    '2026-06-10,50.00,Receipt B,',
    '2026-06-10,50.00,Receipt B,',
    '2026-06-15,-12.50,Monthly fee,',
    '2026-06-25,40.00,Unknown receipt,',
  ].join('\n');
  const before = counts();
  const imp = await importBankStatementCsv(fyo, { account: bank, content: csv, mapping: MAP, openingBalance: '1000', closingBalance: '1037.50', source: 'verifier' });
  ok(imp.created.length === 6 && imp.duplicates.length === 0, `import creates 6 lines (two identical 50.00 lines kept apart): created ${imp.created.length}`);
  ok(counts() !== before && JSON.parse(counts()).AccountingLedgerEntry === JSON.parse(before).AccountingLedgerEntry, 'import posts nothing to the ledger');
  const afterImport = counts();
  const again = await importBankStatementCsv(fyo, { account: bank, content: csv, mapping: MAP, openingBalance: '1000', closingBalance: '1037.50' });
  ok(again.statement === null && again.created.length === 0 && again.duplicates.length === 6 && counts() === afterImport, `re-import creates nothing: ${JSON.stringify({ statement: again.statement, created: again.created.length, dup: again.duplicates.length })}, counts ${counts() === afterImport ? 'same' : 'CHANGED'}`);
  const reordered = await importBankStatementCsv(fyo, { account: bank, content: [csv.split('\n')[0], ...csv.split('\n').slice(1).reverse()].join('\n'), mapping: MAP });
  ok(reordered.created.length === 0 && counts() === afterImport, `re-import in a different row order creates nothing: created ${reordered.created.length}`);

  const lines = await listUnreconciledBankLines(fyo, { account: bank });
  const L = (lines as { name: string; amount: { float: number }; date: string; reference: string }[]);
  const lineOf = (amt: number, i = 0) => L.filter((l) => l.amount.float === amt)[i].name;
  const lA = lineOf(110), lChq = lineOf(-200), lB1 = lineOf(50, 0), lB2 = lineOf(50, 1), lFee = lineOf(-12.5), lUnk = lineOf(40);

  // Lead decision (core-task r3, 1): reconciliation never writes to the
  // approved, submitted document; the line (its date) is the record.
  const payRow = () => {
    const db = raw();
    const r = JSON.stringify(db.prepare('select * from Payment where name=?').get(pa));
    db.close();
    return r;
  };
  const payBefore = payRow();
  const r1 = (await reconcileBankLine(fyo, lA, { payment: pa, by: 'verifier', reason: 'A1' })) as unknown as { changed: boolean; clearedOn?: string };
  const lineA = (await fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, { fields: ['status', 'payment', 'date'], filters: { name: lA } }))[0] as Record<string, unknown>;
  ok(r1.changed && payRow() === payBefore && lineA.status === 'Reconciled' && lineA.payment === pa && r1.clearedOn === '2026-06-03', `reconcile leaves the payment row unchanged; the line records it, cleared on the line date: payment ${payRow() === payBefore ? 'unchanged' : 'CHANGED'}, line ${lineA.status} -> ${lineA.payment}, clearedOn ${r1.clearedOn}`);
  const c0 = counts();
  const r1b = await reconcileBankLine(fyo, lA, { payment: pa, by: 'verifier', reason: 'again' });
  ok(!r1b.changed && counts() === c0, 'reconciling the same line to the same payment again changes nothing');
  ok((await code(reconcileBankLine(fyo, lA, { payment: pb1, by: 'v', reason: 'x' }))) === 'BANK_LINE_ALREADY_RECONCILED', 'a reconciled line cannot clear a second document');
  await reconcileBankLine(fyo, lB1, { payment: pb1, by: 'v', reason: 'B' });
  ok((await code(reconcileBankLine(fyo, lB2, { payment: pb1, by: 'v', reason: 'x' }))) === 'BANK_DOCUMENT_ALREADY_RECONCILED', 'a cleared payment cannot be cleared by a second (identical) line');
  ok((await code(reconcileBankLine(fyo, lUnk, { payment: pc, by: 'v', reason: 'x' }))) === 'BANK_NO_MATCH', 'a line cannot clear a payment of another amount/date');
  ok((await code(reconcileBankLine(fyo, lB2, { payment: pb2, by: '', reason: 'x' }))) === 'BANK_CALLER_REQUIRED', 'reconcile without caller refused');
  await reconcileBankLine(fyo, lB2, { payment: pb2, by: 'v', reason: 'B2' });

  // Draft from the fee line: a JE draft, nothing posted.
  const c1 = counts();
  const d1 = await createDraftFromBankLine(fyo, lFee, { type: 'JournalEntry', account: expense });
  const d1b = await createDraftFromBankLine(fyo, lFee, { type: 'JournalEntry', account: expense });
  const jeRow = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, { fields: ['submitted'], filters: { name: d1.name } }))[0] as Record<string, unknown>;
  ok(d1.created && !d1b.created && d1b.name === d1.name && !jeRow.submitted && JSON.parse(counts()).AccountingLedgerEntry === JSON.parse(c1).AccountingLedgerEntry, `draft JE from the fee line: unsubmitted, idempotent, ledger rows unchanged (${d1.name})`);
  const d2 = await createDraftFromBankLine(fyo, lUnk, { type: 'Payment', party: 'C', account: 'Debtors' });
  ok(JSON.parse(counts()).AccountingLedgerEntry === JSON.parse(c1).AccountingLedgerEntry, `draft payment from the unknown receipt posts nothing (${d2.name})`);
  // Submitting drafts without approval is refused: gate-inprocess.ts (13).

  // The cheque: written 05-27, cleared 06-04 (8 days > window).
  const chq = await code(reconcileBankLine(fyo, lChq, { payment: cheque, by: 'v', reason: 'cheque clears' }));
  console.log(`      cheque CHQ-77 (05-27) to line 06-04: ${chq}`);

  const st = (await fyo.db.getAllRaw(ModelNameEnum.BankStatement, { fields: ['name'] }))[0].name as string;
  const rep = await getBankReconciliation(fyo, st);
  const id = identity(st);
  console.log(`      core:  ledger ${rep.ledgerBalance.round(2)} closing ${rep.statementBalance?.round(2)} unreconciled [${rep.unreconciledLines.map((l) => `${l.date} ${l.amount.round(2)}`).join(', ')}] uncleared [${rep.unclearedDocuments.map((d) => `${d.name}@${d.date} ${d.amount.round(2)}`).join(', ')}] difference ${rep.difference?.round(2)}`);
  console.log(`      mine:  ledger ${fmt(id.ledger)} closing ${fmt(id.closing)} unreconciled ${fmt(id.unrec)} uncleared ${fmt(id.uncleared)} difference ${fmt(id.diff)}; pre-first-line uncleared: ${id.preFirstUncleared.join(', ') || 'none'}`);
  ok(fmt(id.diff) === rep.difference?.round(2) && fmt(id.ledger) === rep.ledgerBalance.round(2), 'getBankReconciliation agrees with the identity rebuilt from AccountingLedgerEntry');
  ok(id.diff === 0n, `with every item accounted for, difference is 0 (books and bank agree: real-world difference is 0): ${fmt(id.diff)}`);

  // Cancel a reconciled payment. Either the cancel is refused and the line
  // can be released (unreconcileBankLine, Spike 03 r2), or the cancel
  // releases the line; never a line Reconciled to a cancelled document.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const bankModel = require('models/bank/bankStatement');
  const lineRow = async (nm: string) => (await fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, { fields: ['status', 'payment'], filters: { name: nm } }))[0] as Record<string, unknown>;
  const pdoc = await fyo.doc.getDoc(ModelNameEnum.Payment, pb2);
  let cancel = await code(pdoc.cancel());
  console.log(`      cancel reconciled ${pb2}: ${cancel}; its line is now ${(await lineRow(lB2)).status} -> ${(await lineRow(lB2)).payment}`);
  if (cancel !== 'OK' && typeof bankModel.unreconcileBankLine === 'function') {
    const u = await code(bankModel.unreconcileBankLine(fyo, lB2, { by: 'verifier', reason: 'payment entered twice' }));
    const pc = (await fyo.db.getAllRaw(ModelNameEnum.Payment, { fields: ['clearanceDate'], filters: { name: pb2 } }))[0] as Record<string, unknown>;
    const l = await lineRow(lB2);
    ok(u === 'OK' && l.status === 'Unreconciled' && !l.payment, `unreconcileBankLine releases the line: ${u}, line ${l.status} -> ${l.payment ?? '-'}, ${pb2}.clearanceDate ${pc.clearanceDate ?? 'null'}`);
    const p2 = await fyo.doc.getDoc(ModelNameEnum.Payment, pb2, { skipDocumentCache: true } as never);
    cancel = await code(p2.cancel());
    console.log(`      cancel after unreconcile: ${cancel}`);
  }
  if (cancel === 'OK') {
    const repl = await paid('B', 50, '2026-06-10', 'B2-again');
    const rr = await code(reconcileBankLine(fyo, lB2, { payment: repl, by: 'v', reason: 'replacement' }));
    ok(rr === 'OK', `after cancelling a cleared payment, its bank line can be reconciled to the replacement: ${rr}`);
    const rep2 = await getBankReconciliation(fyo, st);
    const id2 = identity(st);
    ok(id2.diff === 0n && rep2.difference?.isZero() === true, `after the replacement, difference is 0: core ${rep2.difference?.round(2)}, mine ${fmt(id2.diff)}`);
    const unclr2 = rep2.unclearedDocuments.map((d) => `${d.name} ${d.amount.round(2)}`);
    ok(fmt(id2.ledger) === rep2.ledgerBalance.round(2) && !rep2.unclearedDocuments.some((d) => d.name === pb2), `after cancelling ${pb2}, the reconciliation leaves it out: core ledger ${rep2.ledgerBalance.round(2)} vs live rows ${fmt(id2.ledger)}; core uncleared [${unclr2.join(', ')}]`);
  } else {
    ok(false, `a cleared payment entered by mistake can be cancelled somehow (cancel: ${cancel}; no unreconcile available)`);
  }

  // A books error before the statement: a bank receipt of 500 booked on
  // 05-25 that the bank never had (its opening balance 1000 says so). The
  // books and the bank now disagree by 500; the reconciliation must not say 0.
  const bogus = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry', date: parseCalendarDate('2026-05-25'),
    accounts: [{ account: bank, debit: fyo.pesa(500), credit: fyo.pesa(0) }, { account: 'Capital Stock', debit: fyo.pesa(0), credit: fyo.pesa(500) }],
  });
  await bogus.sync(); await bogus.submit();
  const rep3 = await getBankReconciliation(fyo, st);
  const id3 = identity(st);
  const od = (rep3 as unknown as { openingDifference?: { amount: { round: (n: number) => string }; candidates: { name: string }[] } | null }).openingDifference;
  console.log(`      books error ${bogus.name} +500 on 05-25: core difference ${rep3.difference?.round(2)}, openingDifference ${od ? `${od.amount.round(2)} (candidates ${od.candidates.map((c) => c.name).join(', ')})` : 'n/a'}; mine ${fmt(id3.diff)}`);
  ok(rep3.difference?.isZero() === false, `a 500 books error before the first line makes difference non-zero (it is ${rep3.difference?.round(2)})`);

  await fyo.close();
  console.log(`\n${fail ? 'FAILED' : 'ALL PASSED'}: ${pass}/${pass + fail}`);
  process.exitCode = fail ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
