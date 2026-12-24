/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 293, part 2: what an answer about a purchase bill leaves alone: every
 * figure of the returns, the ledger, a period's digest, an approval that is
 * waiting, the bill itself. A locked period takes one, and a company file
 * from before the table opens and takes one. Synthetic companies.
 */
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { openCompanyFyo } from '../../server/core';
import { handleApprovalsRequest } from '../approverHttp';
import { answerPurchasePayment } from '../answerPurchasePayment';
import { decideApproval } from '../approvals';
import { deduction, kit } from './notByBankKit';
import { Any, closeAll, Company, make, PI, TOKEN } from './vatCompany287';

pinClock('2026-12-31T09:00:00+07:00');
const TABLE = 'PurchasePaymentAnswer';
const owner = {
  approverId: 'Chủ Thử',
  approverKind: 'human' as const,
  credential: 'owner',
};
const papers = 'Hợp đồng 12/2026, điều 4';
const JE = 'JournalEntry';

/** A posted bill, and a payment from 3388, which says neither. */
async function asked(c: Company) {
  await c.write('update_accounting_settings', { enablePartialPayment: true });
  const k = kit(c);
  const party = await k.supplier();
  const name = await k.draft(party, 5e6, '2026-08-05', {
    dueDate: '2026-09-10',
  });
  await c.post(PI, name);
  const entry = (
    await c.write('create_draft_journal_entry', {
      date: '2026-08-20',
      lines: [
        {
          account: c.acc('331'),
          party,
          debit: '3300000',
          against: { schemaName: PI, name },
        },
        { account: c.acc('3388'), credit: '3300000' },
      ],
    })
  ).name as string;
  await c.post(JE, entry);
  return { k, name, entry };
}
/** Of a view: everything but the lists the answers are for. */
const figures = (v: Any): string =>
  JSON.stringify(v, (key, value) =>
    /^(notByBank|notByBankYearBefore|answered)$/.test(key) ? undefined : value
  );
const table = async (c: Company, name: string) =>
  JSON.stringify(await c.fyo.db.getAllRaw(name, { fields: ['*'] as Any }));

test('293: an answer changes no figure and no approval', async (t) => {
  const c = await make(null, deduction);
  const { k, name, entry } = await asked(c);
  const rest = await k.pays(name, 2200000, '2026-08-25', '1121');
  const waiting = await c.write('request_approval', {
    schemaName: 'Payment',
    name: rest,
  });
  const all = async () => ({
    vat: figures(await c.read('get_vat_return', { period: '2026-08' })),
    later: figures(await c.read('get_vat_return', { period: '2026-09' })),
    cit: figures(await c.read('get_cit_return', { year: 2026 })),
    period: (
      await c.read('get_control_findings', {
        fromDate: '2026-08-01',
        toDate: '2026-08-31',
      })
    ).digest,
    ledger: await table(c, 'AccountingLedgerEntry'),
    bill: await table(c, PI),
    payment: await table(c, 'Payment'),
    entry: await table(c, JE),
    approvals: await table(c, 'AgentApproval'),
  });
  const before = await all();
  t.ok(before.period, 'the period has a digest');
  const listed = async () => {
    const v = (await c.read('get_vat_return', { period: '2026-08' })).notByBank;
    return [v.toCheck.map((r: Any) => r.reason), v.answered?.length ?? 0];
  };
  t.same(await listed(), [['otherAccount'], 0]);
  await answerPurchasePayment(c.fyo, {
    ...owner,
    about: 'payment',
    answer: 'setOffGoods',
    bills: [{ invoice: name, day: '2026-08-05' }],
    payment: { schemaName: JE, name: entry },
    day: '2026-08-25',
    papers,
  });
  await answerPurchasePayment(c.fyo, {
    ...owner,
    about: 'dueDate',
    answer: 'agreed',
    bills: [{ invoice: name, day: '2026-08-05', dueDate: '2026-10-10' }],
    inWriting: true,
    papers,
  });
  t.same(await listed(), [[], 2], 'the next reading has them');
  const after = await all();
  for (const key of Object.keys(before) as (keyof typeof before)[])
    t.equal(after[key], before[key], `${key}: the same`);
  await decideApproval(
    c.fyo,
    waiting.approval.id,
    { decision: 'approve', ...owner, reason: 'ok' } as Any,
    TOKEN
  );
  await c.write('submit_document', { schemaName: 'Payment', name: rest });
  t.ok(
    (await c.doc('Payment', rest)).submitted,
    'the approval asked for before the answers still counts'
  );
  t.end();
});

test('293: a locked period takes an answer', async (t) => {
  const c = await make(null, deduction);
  const { name, entry } = await asked(c);
  const locked = (await handleApprovalsRequest(
    {
      method: 'POST',
      id: 'period-lock',
      query: {},
      body: {
        lockDate: '2026-11-30',
        approverId: 'Chủ Thử',
        approverKind: 'human',
        reason: 'closed',
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    } as Any,
    { getFyo: () => c.fyo } as Any
  )) as Any;
  t.equal(locked.status, 200, JSON.stringify(locked.payload).slice(0, 200));
  const r = await answerPurchasePayment(c.fyo, {
    ...owner,
    about: 'payment',
    answer: 'bank',
    bills: [{ invoice: name, day: '2026-08-05' }],
    payment: { schemaName: JE, name: entry },
  });
  t.ok(r.changed, 'it posts nothing, so the lock has nothing to refuse');
  t.end();
});

test('293: a hundred bills of one supplier at once', async (t) => {
  const c = await make(null, deduction, false);
  const k = kit(c);
  const party = await k.supplier();
  const bills: { invoice: string; day: string; dueDate: string }[] = [];
  for (let n = 0; n < 100; n++) {
    const day = `2026-08-${String((n % 28) + 1).padStart(2, '0')}`;
    const name = await k.bill(party, 5e6, day);
    const due = new Date(Date.parse(`${day}T00:00:00Z`) + 30 * 864e5);
    bills.push({
      invoice: name,
      day,
      dueDate: due.toISOString().slice(0, 10),
    });
  }
  const give = (some: typeof bills) =>
    answerPurchasePayment(c.fyo, {
      ...owner,
      about: 'dueDate',
      answer: 'agreed',
      bills: some,
      daysAfter: 30,
      inWriting: true,
      papers: 'x'.repeat(2000),
    });
  const r = await give(bills);
  const action = (await c.fyo.db.get('ApproverAction', r.actionId!)) as Any;
  t.equal(
    JSON.parse(action.detail).bills.length,
    100,
    'the action’s record names each, whole'
  );
  t.equal(await c.fyo.db.count(TABLE), 100, 'and each has its row');
  const more = [...bills, { ...bills[0], invoice: 'PINV-one-more' }];
  try {
    await give(more);
    t.fail('101');
  } catch (e: Any) {
    t.ok(/100/.test(e.message), `101 are refused: ${e.message}`);
  }
  t.end();
});

test('293: a file from before the table opens, and takes an answer', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'answers-293-'));
  const file = path.join(dir, 'before.db');
  const made = await openCompanyFyo(file, {
    companyName: 'Mẫu Cũ (synthetic)',
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as Any);
  await made.close();
  const raw = new BetterSQLite3(file);
  raw.exec(`DROP TABLE "${TABLE}"`);
  raw.close();
  const fyo = await openCompanyFyo(file);
  t.same(
    await fyo.db.getAllRaw(TABLE, { fields: ['name'] }),
    [],
    'there on open, empty'
  );
  await fyo.doc
    .getNewDoc(TABLE, {
      name: 'PINV-1-0001',
      invoice: 'PINV-1',
      invoicePosted: '2026-12-31T02:00:00.000Z',
      about: 'dueDate',
      answer: 'noneAgreed',
      ...owner,
      actionId: 'x',
    })
    .sync();
  t.equal(await fyo.db.count(TABLE), 1, 'and it records');
  await fyo.close();
  t.end();
});

test('close', async () => await closeAll());
