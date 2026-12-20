/**
 * #181 at the till: a sale with a discount on its lines, returned a unit at a
 * time. The return that completes it takes what's left of each amount, so it
 * can carry a discount of an đồng or two on the whole return, too small to
 * move its VAT. v0.4.19 to v0.4.23 read such a return as from before #122
 * once it posted: the đồng went to the discount account (711 here), where the
 * session's approval showed it on the sales account.
 *
 * A Vietnam company (TT133). Names and figures are made up (shared rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { Money } from 'pesa';
import test, { Test } from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { postUiBatch } from '../approverPost';
import { decideBatch, getBatchItems } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { closeSession, recordReturn, recordSale } from '../till/tillWrites';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-till-return-posting-181';
const SI = 'SalesInvoice';
const CUP = 'Cốc chịu thuế';
const TEA = 'Trà không chịu thuế';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const key = (what: string) => `trp181-${what}-${++seq}-abcdefgh`;
const net = (rows: { account: string; debit: unknown; credit: unknown }[]) => {
  const by = new Map<string, Money>();
  for (const { account, debit, credit } of rows)
    by.set(
      account,
      (by.get(account) ?? fyo.pesa(0))
        .add(fyo.pesa(String(debit ?? 0)))
        .sub(fyo.pesa(String(credit ?? 0)))
    );
  return Object.fromEntries(
    [...by]
      .filter(([, m]) => !m.isZero())
      .map(([account, m]) => [account, m.float] as const)
      .sort(([a], [b]) => (a < b ? -1 : 1))
  );
};
const ledger = async (names: string[]) =>
  net(
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: ['in', names] },
    })) as Any[]
  );

const open = async () =>
  (
    await openTillSession(fyo, {
      cashier: 'Dee',
      openingCount: [{ denomination: 1000, count: 20000 }],
    })
  ).session;

/** Closes the session, approved by a person, and posts it. Returns what the
 * approval showed for `invoice`. */
const finish = async (
  t: Test,
  session: string,
  invoice: string,
  cash: number
) => {
  const { batch } = (await closeSession(fyo, session, {
    idempotencyKey: key('close'),
    closingCount: [{ denomination: '1', count: 20000000 + cash }],
    cashOut: null,
    closedBy: 'Dee',
    expectedDifference: '0',
  })) as Any;
  const item = (await getBatchItems(fyo, batch.id as string)).find(
    (i) => i.schemaName === SI && i.name === invoice
  );
  await decideBatch(
    fyo,
    batch.id as string,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
  const { result } = (await postUiBatch(fyo, batch.id, 'Dee')) as Any;
  t.ok(
    result.complete,
    `${invoice} posts ${JSON.stringify(result.stoppedAt ?? '')}`
  );
  return net((item?.posting ?? []) as Any[]);
};

test('setup: a company that gives discounts, at the till', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await invokeAgentTool(fyo, 'update_accounting_settings', {
    idempotencyKey: key('settings'),
    agentId: 'trp181-agent',
    reason: 'trp181 test',
    enableDiscounting: true,
    discountAccount: accountName('711'),
  });
  for (const [name, tax] of [
    [CUP, 'VAT-10-OUT'],
    [TEA, 'VAT-KCT-OUT'],
  ])
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(100000),
        for: 'Both',
        itemType: 'Service',
        incomeAccount: accountName('5113-05'),
        tax,
      } as DocValueMap)
      .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Khách Thử',
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  t.equal(
    fyo.singles.AccountingSettings!.discountAccount,
    accountName('711'),
    'the discount account is 711'
  );
});

/** Lines (item, rate, % off), units sold, the sale's total, and the discount
 * its last return carries. */
const SALES: [[string, number, number][], number, number, number][] = [
  [[[CUP, 721167, 5]], 3, 2260859, 1],
  [
    [
      [CUP, 848989, 5],
      [TEA, 442389, 5],
    ],
    3,
    3922390,
    2,
  ],
  [[[CUP, 107507, 33]], 2, 158465, 1],
];
for (const [lines, units, total, carried] of SALES) {
  const what = lines.map(([, rate, off]) => `${rate} less ${off}%`).join(', ');
  test(`${units} of ${what}, returned one at a time: each return posts as its session's approval showed`, async (t) => {
    const first = await open();
    const { sale } = (await recordSale(fyo, first, {
      idempotencyKey: key('sale'),
      draftedBy: 'Dee',
      customer: 'Khách Thử',
      lines: lines.map(([item, rate, discountPercent]) => ({
        item,
        rate: String(rate),
        quantity: units,
        discountPercent,
      })),
      payments: [{ method: 'Cash', amount: String(total) }],
    })) as Any;
    const names = [sale.invoice as string];
    await finish(t, first, names[0], total);

    for (let i = 1; i <= units; i++) {
      const session = await open();
      const { sale: back } = (await recordReturn(fyo, session, {
        idempotencyKey: key('return'),
        draftedBy: 'Dee',
        returnAgainst: names[0],
        lines: lines.map(([item]) => ({ item, quantity: 1 })),
        refundMethod: 'Cash',
      })) as Any;
      const name = back.invoice as string;
      const showed = await finish(
        t,
        session,
        name,
        -Number(back.payments[0].amount)
      );
      names.push(name);
      t.deepEqual(await ledger([name]), showed, `return ${i}: as approved`);
      t.notOk(accountName('711') in showed, `return ${i}: nothing on 711`);
      if (i < units) continue;
      fyo.doc.removeFromCache(SI, name);
      const doc = (await fyo.doc.getDoc(SI, name)) as Invoice;
      t.deepEqual(
        [Math.abs(doc.discountAmount!.float), await doc.taxBaseWay()],
        [0, 'spread'],
        `the last return posts as approved; #222 now clears the former ${carried} đồng residual`
      );
    }
    // Left on 131: the invoice and its returns only, not their payments.
    t.deepEqual(await ledger(names), {}, 'and nothing is left of the sale');
  });
}

closeTestFyo(fyo, __filename);

test('cleanup: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
