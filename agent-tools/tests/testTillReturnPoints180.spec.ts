/**
 * Task lp1 (Refs #180): the till refuses a return of a sale that redeemed
 * loyalty points, before anything is written or paid. Since #201 part 2 it
 * takes them, on the figures it showed first (testTillPointsReturn201): one
 * sent without them is refused here, before anything is written or paid.
 *
 * The bug: the core can't post such a return and its total is wrong, but the
 * till paid the refund from that total: 218.18 for a sale paid 210.00
 * (Vietnam: 220,000 for 210,000). The submit refused it only later.
 *
 * Synthetic companies, per country: whole and part, each refund method, a
 * sale partly and wholly in points; the return source says it when the sale
 * is picked; a sale with no points used is returned as before.
 */
import type { DocValueMap } from 'fyo/core/types';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { handleApprovalsRequest } from '../approverHttp';
import { postUiBatch } from '../approverPost';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { tillReturnSourceView } from '../till/tillViews';
import {
  closeSession,
  recordReturn,
  recordSale,
  tillError,
} from '../till/tillWrites';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-till-points-180-0001';
const SI = 'SalesInvoice';
let seq = 0;
const key = (what: string) => `tp180-${what}-${++seq}-abcdefgh`;

const COUNTRIES = [
  {
    country: 'United States',
    currency: 'USD',
    chart: 'Standard Chart of Accounts',
    k: 1,
  },
  {
    country: 'Vietnam',
    currency: 'VND',
    chart: 'Vietnam - Hệ thống tài khoản TT133',
    k: 1000,
  },
];

/** 2 × 100 each (Vietnam: × 1,000). Taxed at 10%, or not. */
const SALES = {
  'partly in points': { item: 'Taxed Cup', points: 10, due: 210 },
  'partly in points, a line at 10% off': {
    item: 'Taxed Cup',
    points: 10,
    due: 188,
    percent: 10,
  },
  'wholly in points': { item: 'Plain Cup', points: 200, due: 0 },
} as Record<
  string,
  { item: string; points: number; due: number; percent?: number }
>;

for (const c of COUNTRIES) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const raw = async (schema: string, options: Any) =>
    (await fyo.db.getAllRaw(schema, options)) as Any[];
  const leaf = async (filters: Record<string, unknown>) =>
    (
      await raw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })
    ).map((r) => r.name as string);
  const tool = async (name: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, name, {
        idempotencyKey: key(name),
        agentId: 'tp180-agent',
        reason: 'tp180 test',
        ...input,
      })
    ).result as Any;
  /** What a return would write: invoices, payments, goods, audit, ledger. */
  const written = async () =>
    JSON.stringify(
      await Promise.all(
        [SI, 'Payment', 'Shipment', 'AccountingLedgerEntry'].map((schema) =>
          raw(schema, { fields: ['*'], orderBy: 'name', order: 'asc' })
        )
      )
    );
  const decide = (batch: string) =>
    decideBatch(
      fyo,
      batch,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
  const refusal = async (call: () => Promise<unknown>) => {
    try {
      await call();
      return null;
    } catch (e) {
      return tillError(e) as Any;
    }
  };

  let cash = 100;
  const open = async () =>
    (
      await openTillSession(fyo, {
        cashier: 'Dee',
        openingCount: [{ denomination: c.k, count: cash }],
      })
    ).session;
  const ring = async (
    session: string,
    s: { item: string; points: number; due: number; percent?: number }
  ) => {
    const { sale } = (await recordSale(fyo, session, {
      idempotencyKey: key('sale'),
      draftedBy: 'Dee',
      customer: 'Member',
      lines: [
        {
          item: s.item,
          quantity: 2,
          ...(s.percent ? { discountPercent: s.percent } : {}),
        },
      ],
      ...(s.points ? { redeemLoyaltyPoints: s.points * c.k } : {}),
      payments: s.due ? [{ method: 'Cash', amount: String(s.due * c.k) }] : [],
    })) as Any;
    cash += s.due;
    return sale.invoice as string;
  };
  const body = () => ({
    idempotencyKey: key('close'),
    closingCount: [{ denomination: String(c.k), count: cash }],
    cashOut: null,
    closedBy: 'Dee',
    expectedDifference: '0',
  });
  const close = async (session: string) =>
    ((await closeSession(fyo, session, body())) as Any).batch.id as string;
  const posts = async (t: Test, batch: string, msg: string) => {
    const { result } = (await postUiBatch(fyo, batch, 'Dee')) as Any;
    t.ok(result.complete, `${msg} ${JSON.stringify(result.stoppedAt ?? '')}`);
  };
  /** Approved and posted, with the count as expected. */
  const finish = async (t: Test, session: string, msg: string) => {
    const batch = await close(session);
    await decide(batch);
    await posts(t, batch, msg);
  };
  test(`${c.country}: setup; each sale with the point value unchanged`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    await setupInstance(
      ':memory:',
      {
        ...getTestSetupWizardOptions(),
        companyName: 'Sample Cafe (synthetic)',
        country: c.country,
        currency: c.currency,
        bankName: 'Sample Bank',
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
        chartOfAccounts: c.chart,
      } as Any,
      fyo
    );
    const own = (n: string) => !/discount|round|521|chiết khấu/i.test(n);
    const incomeAccount = (await leaf({ rootType: 'Income' })).find(own)!;
    const [, expenseAccount, discountAccount] = (
      await leaf({ rootType: 'Expense' })
    ).filter(own);
    const [{ name: parentAccount }] = await raw('Account', {
      fields: ['name'],
      filters: { rootType: 'Liability', isGroup: true },
      orderBy: 'name',
      order: 'asc',
    });
    await fyo.doc
      .getNewDoc('Account', {
        name: 'Output Tax (synthetic)',
        parentAccount,
        rootType: 'Liability',
        accountType: 'Tax',
        isGroup: false,
      } as DocValueMap)
      .sync();
    await tool('update_accounting_settings', {
      enableDiscounting: true,
      discountAccount,
    });
    await fyo.doc
      .getNewDoc('Tax', {
        name: 'T10',
        details: [{ account: 'Output Tax (synthetic)', rate: 10 }],
      } as DocValueMap)
      .sync();
    for (const [name, tax] of [
      ['Taxed Cup', 'T10'],
      ['Plain Cup', ''],
    ])
      await fyo.doc
        .getNewDoc('Item', {
          name,
          rate: fyo.pesa(100 * c.k),
          for: 'Both',
          itemType: 'Service',
          incomeAccount,
          ...(tax ? { tax } : {}),
        } as DocValueMap)
        .sync();
    const program = fyo.doc.getNewDoc('LoyaltyProgram', {
      name: 'Club',
      isEnabled: true,
      fromDate: parseCalendarDate('2020-01-01'),
      toDate: parseCalendarDate('2099-12-31'),
      expiryDuration: 36500,
      conversionFactor: 1,
      expenseAccount,
    });
    await program.append('collectionRules', {
      tierName: 'Member',
      collectionFactor: 1,
      minimumTotalSpent: 0,
    });
    await program.sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Member',
        role: 'Customer',
        loyaltyProgram: 'Club',
        defaultAccount: (await leaf({ accountType: 'Receivable' }))[0],
      })
      .sync();
    const earns = fyo.doc.getNewDoc(SI, {
      party: 'Member',
      date: parseCalendarDate('2026-01-05'),
      items: [{ item: 'Plain Cup', quantity: 500, rate: fyo.pesa(100 * c.k) }],
    } as DocValueMap);
    await earns.sync();
    const { batch } = await tool('request_batch_approval', {
      documents: [{ schemaName: SI, name: earns.name }],
    });
    await decide(batch.id);
    await tool('submit_batch', { batchId: batch.id });
  });

  for (const what of ['partly in points', 'wholly in points'])
    test(`${c.country}: a return of a sale ${what} sent without the figures it was shown: refused before anything is written or paid (#201 part 2)`, async (t) => {
      const s = SALES[what];
      const first = await open();
      const name = await ring(first, s);
      const source = async (session: string) =>
        (await tillReturnSourceView(fyo, { session, invoice: name })).source;
      t.equal(
        ((await source(first)) as Any).pointsSale,
        true,
        'said when the sale is picked, posted or not'
      );
      await finish(t, first, 'the sale posts');

      const session = await open();
      t.deepEqual(
        [
          (await source(session)).posted,
          ((await source(session)) as Any).pointsSale,
        ],
        [true, true],
        'and once posted'
      );
      const before = await written();
      for (const quantity of [2, 1])
        for (const refundMethod of ['Cash', 'Bank', undefined]) {
          const r = await refusal(() =>
            recordReturn(fyo, session, {
              idempotencyKey: key('return'),
              draftedBy: 'Dee',
              returnAgainst: name,
              lines: [{ item: s.item, quantity }],
              ...(refundMethod ? { refundMethod } : {}),
            })
          );
          t.deepEqual(
            [r?.code, r?.status],
            ['RETURN_PREVIEW_NEEDED', 409],
            `${quantity} of 2, ${String(refundMethod)}: ${String(r?.message)}`
          );
        }
      t.deepEqual(await written(), before, 'no return, payment or receipt');
      const { batch } = (await closeSession(fyo, session, body())) as Any;
      const [{ status }] = await raw('TillSession', {
        fields: ['status'],
        filters: { name: session },
      });
      t.deepEqual(
        [batch, status],
        [null, 'closed'],
        'its session has nothing to approve, and the drawer is as counted'
      );
    });

  test(`${c.country}: a sale of a customer with points who used none is returned as before`, async (t) => {
    const first = await open();
    const name = await ring(first, { item: 'Taxed Cup', points: 0, due: 220 });
    await finish(t, first, 'the sale posts');
    const session = await open();
    const { source } = await tillReturnSourceView(fyo, {
      session,
      invoice: name,
    });
    t.notOk(
      'redeemedPoints' in source || 'pointsSale' in source,
      'nothing said when it is picked'
    );
    const { sale } = (await recordReturn(fyo, session, {
      idempotencyKey: key('return'),
      draftedBy: 'Dee',
      returnAgainst: name,
      lines: [{ item: 'Taxed Cup', quantity: 2 }],
      refundMethod: 'Cash',
    })) as Any;
    t.equal(Number(sale.payments[0].amount) / c.k, 220, 'what was paid');
    cash -= 220;
    await finish(t, session, 'and its session posts');
  });

  test(`${c.country}: a customer with points below zero still buys and returns (issue 214)`, async (t) => {
    const points = async () =>
      Number(await fyo.getValue('Party', 'Member', 'loyaltyPoints'));
    // The sale that earned what the sales above used.
    const [{ name: earned }] = await raw(SI, {
      filters: { party: 'Member' },
      orderBy: 'created',
      order: 'asc',
      limit: 1,
    });
    const { approval } = await tool('request_approval', {
      schemaName: SI,
      name: earned,
      action: 'cancel',
    });
    await decideApproval(
      fyo,
      approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
    await tool('cancel_document', { schemaName: SI, name: earned });
    const was = await points();
    t.ok(was < 0, `${was} points`);
    const first = await open();
    const name = await ring(first, { item: 'Taxed Cup', points: 0, due: 220 });
    await finish(t, first, 'a till sale without points: its session posts');
    t.equal(await points(), was + 220 * c.k, 'and it earns');
    const session = await open();
    await recordReturn(fyo, session, {
      idempotencyKey: key('return'),
      draftedBy: 'Dee',
      returnAgainst: name,
      lines: [{ item: 'Taxed Cup', quantity: 2 }],
      refundMethod: 'Cash',
    });
    cash -= 220;
    await finish(t, session, 'and so does its return’s');
    t.equal(await points(), was, 'which takes them back');
  });

  test(`${c.country}: a till session's batch judges its sale and return in posting order (issue 197)`, async (t) => {
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Saver',
        role: 'Customer',
        loyaltyProgram: 'Club',
        defaultAccount: (await leaf({ accountType: 'Receivable' }))[0],
      })
      .sync();
    const sale = async (session: string, points: number, due: number) => {
      const { sale } = (await recordSale(fyo, session, {
        idempotencyKey: key('sale'),
        draftedBy: 'Dee',
        customer: 'Saver',
        lines: [{ item: 'Plain Cup', quantity: 2 }],
        ...(points ? { redeemLoyaltyPoints: points * c.k } : {}),
        payments: [{ method: 'Cash', amount: String(due * c.k) }],
      })) as Any;
      cash += due;
      return sale.invoice as string;
    };
    const first = await open();
    const earned = await sale(first, 0, 200);
    await finish(t, first, 'it earns 200 points: its session posts');
    const session = await open();
    const uses = await sale(session, 90, 110);
    const { sale: back } = (await recordReturn(fyo, session, {
      idempotencyKey: key('return'),
      draftedBy: 'Dee',
      returnAgainst: earned,
      lines: [{ item: 'Plain Cup', quantity: 2 }],
      refundMethod: 'Cash',
    })) as Any;
    cash -= 200;
    const batch = await close(session);
    const page = (await handleApprovalsRequest(
      {
        method: 'GET',
        id: batch,
        query: { items: '1', snapshots: '1' },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    )) as Any;
    t.deepEqual(
      (page.payload.batch.items as Any[])
        .filter((i) => i.pointsSpent)
        .map((i) => [
          i.name,
          i.pointsSpent.usedOn.map((u: Any) => [u.sale, u.points]),
        ]),
      [[back.invoice, [[uses, 90 * c.k]]]],
      'the return is named for the 90 its session’s sale used before it'
    );
    await decide(batch);
    await posts(t, batch, 'warned, never refused: it posts');
  });

  closeTestFyo(fyo, `${__filename}-${c.country}`);
}

test('cleanup: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
