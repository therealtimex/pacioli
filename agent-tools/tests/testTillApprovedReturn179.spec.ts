/**
 * Task lp1 (Refs #179, #180): a till session approved before the update, with
 * a return of a sale that redeemed points in it. The return can't post, so the
 * session could never end and the till never open again.
 *
 * The way out is lapse.ts's discard rule as it stands: the batch is posted, it
 * stops at the return (recorded), the return is discarded, the batch lapses
 * whole, and what is left needs a new batch and a new approval. Synthetic
 * companies, US and Vietnam.
 */
import type { DocValueMap } from 'fyo/core/types';
import { ValidationError } from 'fyo/utils/errors';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import * as returnLimit from 'models/baseModels/Invoice/returnLimit';
import { postingContent } from 'models/posting/postingContent';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import * as wrongSide from 'models/baseModels/Tax/wrongSide';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { postUiBatch, requestFromUi } from '../approverPost';
import { decideApproval, keyIdFor, requestApproval } from '../approvals';
import { decideBatch, describeBatch, getBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { madeOnPurpose } from './refusedOnPurpose';
import { approvalsPostingGate } from '../postingGate';
import { makeCredential, revokeCredential } from '../../server/credentials';
import { NO_PASSKEY_COLUMNS } from '../passkeyDecision';
import { ownerBrowser } from './ownerBrowser414';
import { knexOf } from './dbFailures';
import { approvedEarlier } from './approvedEarlier';
import { runAsApprover } from '../selfApproval';
import { lapseOf } from '../approvalEvents';
import { tillSessionView } from '../till/tillViews';
import { discardCovers } from '../lapse';
import {
  closeSession,
  discardSale,
  previewClose,
  recordReturn,
  recordSale,
  tillError,
} from '../till/tillWrites';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-till-points-179-0001';
const SI = 'SalesInvoice';
/** Outside the till: drafted before issue 201. */
const OLD_DRAFT = /drafted before returns could give loyalty points back/;
let seq = 0;
const key = (what: string) => `tp179-${what}-${++seq}-abcdefgh`;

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
        agentId: 'tp179-agent',
        reason: 'tp179 test',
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
  /** Issue 365: a named approver's sign-in, while they are the one deciding. */
  let named: { id: string; fullName: string; device?: string } | null = null;
  const decide = (batch: string) =>
    decideBatch(
      fyo,
      batch,
      {
        decision: 'approve',
        approverId: named?.fullName ?? 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN,
      named?.id,
      NO_PASSKEY_COLUMNS,
      named?.device ?? null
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
        openingCount: [
          { denomination: c.k / 100, count: Math.round(cash * 100) },
        ],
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
  const body = (expectedDifference = '0') => ({
    idempotencyKey: key('close'),
    closingCount: [
      { denomination: String(c.k), count: Math.floor(cash + 1e-6) },
      {
        denomination: String(c.k / 100),
        count: Math.round((cash - Math.floor(cash + 1e-6)) * 100),
      },
    ],
    cashOut: null,
    closedBy: 'Dee',
    expectedDifference,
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

  /**
   * Saved before returns gave points back (issue 201): with the figures such
   * a return had, and no value for its points.
   */
  const savedBefore = async <T>(save: () => Promise<T>): Promise<T> => {
    const own = Object.getOwnPropertyDescriptor(
      Invoice.prototype,
      'isOldPointsReturn'
    )!;
    Object.defineProperty(Invoice.prototype, 'isOldPointsReturn', {
      configurable: true,
      get(this: Invoice) {
        return !!this.isReturn && !!this.redeemLoyaltyPoints;
      },
    });
    try {
      return await save();
    } finally {
      Object.defineProperty(Invoice.prototype, 'isOldPointsReturn', own);
    }
  };
  /** As before the update: the till took such a return and paid it back. */
  const oldReturn = async (
    session: string,
    source: string,
    refundMethod = 'Cash'
  ) => {
    const orig = (await fyo.doc.getDoc(SI, source)) as Any;
    const value = orig.redeemLoyaltyPoints;
    let reads = 0;
    Object.defineProperty(orig, 'redeemLoyaltyPoints', {
      configurable: true,
      get: () => (reads++ === 0 ? false : value),
      set() {},
    });
    // Such a return comes to money the customer owes, and the till paid it
    // out all the same. It refuses that since issue 192.
    const { sync } = Invoice.prototype;
    Invoice.prototype.sync = async function (this: Invoice) {
      const doc = await sync.call(this);
      if (this.isReturn) (this.grandTotal as Any).isPositive = () => false;
      return doc;
    };
    try {
      const { sale } = (await savedBefore(() =>
        recordReturn(fyo, session, {
          idempotencyKey: key('return'),
          draftedBy: 'Dee',
          returnAgainst: source,
          lines: [{ item: 'Taxed Cup', quantity: 2 }],
          refundMethod,
        })
      )) as Any;
      const paid = Number(sale.payments[0].amount) / c.k;
      if (refundMethod === 'Cash') cash -= paid;
      return { name: sale.invoice as string, paid };
    } finally {
      Invoice.prototype.sync = sync;
      Object.defineProperty(orig, 'redeemLoyaltyPoints', {
        configurable: true,
        writable: true,
        value,
      });
    }
  };
  /** Requested and approved before the update, when nothing refused it. */
  const asBefore = async <T>(call: () => Promise<T>): Promise<T> => {
    const own = Invoice.prototype.redeemedReturnRefusal;
    Invoice.prototype.redeemedReturnRefusal = () => null;
    // The limit on what returns give back left such a return out (issue 192).
    const { returnOverLimit, overpaidBy } = returnLimit;
    const none = () => Promise.resolve(null);
    Object.assign(returnLimit, { returnOverLimit: none, overpaidBy: none });
    try {
      return await approvedEarlier(call);
    } finally {
      Object.assign(returnLimit, { returnOverLimit, overpaidBy });
      Invoice.prototype.redeemedReturnRefusal = own;
    }
  };
  const discard = (session: string, invoice: string, actor?: Any) =>
    refusal(() =>
      discardSale(
        fyo,
        session,
        invoice,
        {
          idempotencyKey: key('discard'),
          discardedBy: 'Owner',
          reason: 'cannot post',
        },
        actor
      )
    );
  const status = async (session: string) =>
    (
      await raw('TillSession', {
        fields: ['status'],
        filters: { name: session },
      })
    )[0].status as string;
  /** The session page's held returns: can each be discarded now? */
  const shown = async (session: string) =>
    (
      ((await tillSessionView(fyo, session)).session as Any)
        .heldPointsReturns ?? []
    ).map((h: Any) => h.canDiscard as boolean);
  const batchRow = async (name: string) =>
    JSON.stringify(
      await raw('AgentApprovalBatch', { fields: ['*'], filters: { name } })
    );
  const posted = async (name: string) =>
    Number(
      (await raw(SI, { fields: ['submitted'], filters: { name } }))[0]
        ?.submitted ?? 0
    );
  const actor = { login: 'fay', fullName: 'Fay', till: null } as Any;

  test(`${c.country}: an approved session holding such a return ends, under a new approval`, async (t) => {
    const first = await open();
    const source = await ring(first, SALES['partly in points']);
    const plain = await ring(first, { item: 'Plain Cup', points: 0, due: 200 });
    await finish(t, first, 'the sale with points posts');

    const session = await open();
    const before = await ring(session, {
      item: 'Taxed Cup',
      points: 0,
      due: 220,
    });
    const ret = await oldReturn(session, source);
    // An ordinary return, which posts after the one that can't.
    const { sale: other } = (await recordReturn(fyo, session, {
      idempotencyKey: key('return'),
      draftedBy: 'Dee',
      returnAgainst: plain,
      lines: [{ item: 'Plain Cup', quantity: 1 }],
      refundMethod: 'Cash',
    })) as Any;
    cash -= 100;
    const left = other.invoice as string;
    t.ok(ret.paid > 210, `paid back ${ret.paid} of 210`);
    const held = await refusal(() => closeSession(fyo, session, body()));
    t.deepEqual(
      [held?.code, held?.details?.paidBack, held?.details?.tooMuch],
      [
        'SESSION_HOLDS_POINTS_RETURN',
        (ret.paid * c.k).toFixed(2),
        ((ret.paid - 210) * c.k).toFixed(2),
      ],
      String(held?.message)
    );
    const old = await asBefore(async () => {
      const batch = await close(session);
      await decide(batch);
      return batch;
    });
    t.equal(await status(session), 'approved', 'approved before the update');
    const decision = await batchRow(old);
    t.deepEqual(await shown(session), [false], 'its page: no discard yet');

    // Not tried yet: locked, with the way out.
    const untried = await discard(session, ret.name);
    t.equal(untried?.code, 'SESSION_LOCKED', 'not posted yet: still locked');
    t.ok(
      /Post the batch: it stops at/.test(String(untried?.message)),
      String(untried?.message)
    );

    const { result } = (await postUiBatch(fyo, old, 'Dee')) as Any;
    t.deepEqual(
      [result.complete, result.stoppedAt?.name],
      [false, ret.name],
      'posting stops at the return'
    );
    t.deepEqual(
      [await posted(before), await posted(left)],
      [1, 0],
      'the sale posted; the ordinary return is left'
    );

    t.deepEqual(await shown(session), [true], 'its page: the discard now');

    // Nobody but the owner's side, and nothing but the return.
    t.equal(
      (await discard(session, ret.name, actor))?.code,
      'SESSION_LOCKED',
      "a cashier's sign-in can't end the owner's approval"
    );
    t.equal(
      (await discard(session, left))?.code,
      'SESSION_LOCKED',
      'an ordinary return of it stays locked'
    );
    t.notOk(await lapseOf(fyo, old), 'and nothing lapsed by those');

    // Only the lapsed batch lets go: another one holding the refund doesn't,
    // and then nothing lapses either (one transaction).
    const [refund] = await raw('PaymentFor', {
      fields: ['parent'],
      filters: { referenceName: ret.name },
    });
    const [inBatch] = await raw('AgentApprovalBatchItem', {
      fields: ['*'],
      filters: { batch: old, referenceName: refund.parent },
    });
    const [whole] = await raw('AgentApprovalBatch', {
      fields: ['*'],
      filters: { name: old },
    });
    await fyo.db.insert('AgentApprovalBatch', {
      ...whole,
      name: 'APB-9001',
      status: 'pending',
    });
    await fyo.db.insert('AgentApprovalBatchItem', {
      ...inBatch,
      name: 'APB-9001-1',
      batch: 'APB-9001',
    });
    t.equal(
      (await discard(session, ret.name))?.code,
      'IN_APPROVAL',
      'its refund is in another batch: not discarded'
    );
    t.notOk(await lapseOf(fyo, old), 'and nothing lapsed');
    await fyo.db.delete('AgentApprovalBatchItem', 'APB-9001-1');
    await fyo.db.delete('AgentApprovalBatch', 'APB-9001');

    t.equal(await discard(session, ret.name), null, 'the return is discarded');
    t.ok(await lapseOf(fyo, old), 'its batch lapsed');
    t.equal(await batchRow(old), decision, 'the decision is as it was');
    t.deepEqual(
      [
        (await raw(SI, { fields: ['name'], filters: { name: ret.name } }))
          .length,
        (
          await raw('PaymentFor', {
            fields: ['name'],
            filters: { referenceName: ret.name },
          })
        ).length,
      ],
      [0, 0],
      'with its refund'
    );

    // Nothing of the lapsed batch posts, together or singly.
    const again = await postUiBatch(fyo, old, 'Dee').then(
      (r: Any) => r.result.complete as boolean,
      () => false
    );
    t.deepEqual(
      [again, await posted(left)],
      [false, 0],
      'the lapsed batch posts nothing'
    );
    const single = await refusal(() =>
      tool('submit_document', { schemaName: SI, name: left })
    );
    t.deepEqual(
      [Boolean(single), await posted(left)],
      [true, 0],
      `nor does the return that is left, singly: ${String(single?.code)}`
    );

    // The rest: a new batch, short by the refund, and its own approval.
    const short = (-ret.paid * c.k).toFixed(2);
    const next = ((await closeSession(fyo, session, body(short))) as Any).batch
      .id as string;
    t.notEqual(next, old, 'a new batch');
    const seen = (await describeBatch(
      fyo,
      (await getBatch(fyo, next))!
    )) as Any;
    t.deepEqual(
      [
        seen.summary.till.pointsReturns,
        Number(seen.summary.till.difference).toFixed(2),
      ],
      [
        [
          {
            invoice: ret.name,
            returnAgainst: source,
            paidBack: (ret.paid * c.k).toFixed(2),
            tooMuch: ((ret.paid - 210) * c.k).toFixed(2),
            inCash: (ret.paid * c.k).toFixed(2),
          },
        ],
        short,
      ],
      'the approver reads why it is short, and by how much too much was paid'
    );
    const was = (await describeBatch(fyo, (await getBatch(fyo, old))!)) as Any;
    t.deepEqual(
      was.summary.till.pointsReturns.map((r: Any) => [
        r.invoice,
        r.stillCounted,
      ]),
      [[ret.name, true]],
      "the old batch's figures still count it, and say so"
    );
    const items = (
      await raw('AgentApprovalBatchItem', {
        fields: ['referenceName'],
        filters: { batch: next },
      })
    ).map((r) => r.referenceName as string);
    t.deepEqual(
      [items.includes(left), items.includes(before), items.includes(ret.name)],
      [true, false, false],
      'with what is left, not what posted, nor the return'
    );
    const unapproved = await postUiBatch(fyo, next, 'Dee').then(
      (r: Any) => r.result.complete as boolean,
      () => false
    );
    t.deepEqual(
      [unapproved, await posted(left)],
      [false, 0],
      'not approved: nothing posts'
    );
    await decide(next);
    await posts(t, next, 'approved, it posts');
    t.equal(await status(session), 'posted', 'the session ends');
    t.deepEqual(
      [await posted(before), await posted(left)],
      [1, 1],
      'all of it posted'
    );

    const rows = await raw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit', 'referenceName'],
    });
    t.equal(
      rows.filter((r) => r.referenceName === ret.name).length,
      0,
      'the return has no ledger row'
    );
    const cashAccount = (
      await raw('TillSession', {
        fields: ['cashAccount'],
        filters: { name: session },
      })
    )[0].cashAccount as string;
    const balance = rows
      .filter((r) => r.account === cashAccount)
      .reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0);
    // The drawer's opening 100 was never posted.
    t.equal(
      (balance / c.k + 100).toFixed(2),
      cash.toFixed(2),
      'cash in the books is the cash counted'
    );
    const onward = await open();
    t.equal(await status(onward), 'open', 'the till opens again');
    const sale = await ring(onward, { item: 'Plain Cup', points: 0, due: 200 });
    t.equal(
      (await discardCovers(fyo, SI, sale)).lapsing.length,
      0,
      'and sells'
    );
    await finish(t, onward, 'and that session posts');
  });

  test(`${c.country}: a session counted before the update`, async (t) => {
    const first = await open();
    const source = await ring(first, SALES['partly in points']);
    await finish(t, first, 'the sale posts');
    const session = await open();
    const ret = await oldReturn(session, source);
    // Asked for before the update: it can't be approved, only rejected.
    const waiting = await asBefore(() => close(session));
    const approve = await refusal(() => decide(waiting));
    t.ok(
      OLD_DRAFT.test(String(approve?.message)) &&
        /reject the batch/.test(String(approve?.message)),
      `a waiting batch can't be approved: ${String(approve?.message)}`
    );
    t.equal(await status(session), 'closingRequested', 'and still waits');
    t.deepEqual(await shown(session), [false], 'its page: no discard yet');
    t.equal(
      (await discard(session, ret.name))?.code,
      'SESSION_LOCKED',
      'a counted session: locked until its batch is rejected'
    );
    const again = await refusal(() => closeSession(fyo, session, body()));
    t.ok(
      /Reject the session's batch/.test(String(again?.message)),
      'closing it again says to reject the batch'
    );
    await decideBatch(
      fyo,
      waiting,
      {
        decision: 'reject',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'holds a return that cannot post',
      },
      TOKEN
    );
    t.deepEqual(await shown(session), [true], 'rejected: the discard');
    t.equal(await discard(session, ret.name), null, 'discarded');
    t.deepEqual(await shown(session), [], 'nothing held any more');
    const next = (
      (await closeSession(
        fyo,
        session,
        body((-ret.paid * c.k).toFixed(2))
      )) as Any
    ).batch.id as string;
    await decide(next);
    await posts(t, next, 'and it posts under a new approval');
  });

  test(`${c.country}: paid back by bank or in cash: who can ask again, and the shortage`, async (t) => {
    const bank = await fyo.doc.getDoc('PaymentMethod', 'Bank');
    if (!bank.account)
      await bank.setAndSync(
        'account',
        (
          await leaf({ accountType: 'Bank' })
        )[0]
      );
    const first = await open();
    const sources = {
      Bank: await ring(first, SALES['partly in points']),
      Cash: await ring(first, SALES['partly in points']),
    };
    await finish(t, first, 'the sales post');
    for (const method of ['Bank', 'Cash'] as const) {
      const session = await open();
      await ring(session, { item: 'Plain Cup', points: 0, due: 200 });
      const ret = await oldReturn(session, sources[method], method);
      const waiting = await asBefore(() => close(session));
      await decideBatch(
        fyo,
        waiting,
        {
          decision: 'reject',
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'holds a return that cannot post',
        },
        TOKEN
      );
      const asks = async () =>
        ((await tillSessionView(fyo, session)).session as Any).asksAgain;
      // Both, with an exact count (Bank) too: the Human's decision, 12-17.
      const named = 'Dee';
      t.equal(await asks(), named, `${method}: who must ask, said before`);
      t.equal(await discard(session, ret.name), null, 'discarded');
      t.equal(await asks(), named, 'the same after');
      const short = method === 'Cash' ? (-ret.paid * c.k).toFixed(2) : '0';
      await closeSession(fyo, session, { ...body(short), closedBy: 'Owner' });
      const [{ batch }] = await raw('TillSession', {
        fields: ['batch'],
        filters: { name: session },
      });
      t.equal(
        (await getBatch(fyo, batch as string))!.till?.alsoMadeBy,
        'Owner',
        `${method}: another person asked`
      );
      await decide(batch as string);
      await posts(t, batch as string, 'and it posts');
    }
  });

  const view = async (session: string) =>
    (await tillSessionView(fyo, session)).session as Any;
  const audits = async (session: string, kind: string) =>
    (
      await raw('AuditRecord', {
        fields: ['note', 'before'],
        filters: { targetType: 'TillSession', targetName: session, kind },
      })
    ).map((r) => ({
      note: JSON.parse(String(r.note)),
      before: JSON.parse(String(r.before ?? 'null')),
    })) as Any[];
  const reject = (batch: string) =>
    decideBatch(
      fyo,
      batch,
      {
        decision: 'reject',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'holds a return that cannot post',
      },
      TOKEN
    );
  const approvedBefore = (session: string) =>
    asBefore(async () => {
      const b = await close(session);
      await decide(b);
      return b;
    });
  const ledger = async () =>
    JSON.stringify(
      await raw('AccountingLedgerEntry', {
        fields: ['*'],
        orderBy: 'name',
        order: 'asc',
      })
    );

  test(`${c.country}: two such returns in one approved session`, async (t) => {
    const first = await open();
    const sources = [
      await ring(first, SALES['partly in points']),
      await ring(first, SALES['partly in points']),
    ];
    await finish(t, first, 'the sales post');
    const session = await open();
    const one = await oldReturn(session, sources[0]);
    const two = await oldReturn(session, sources[1]);
    const old = await approvedBefore(session);
    const steps = async () =>
      ((await view(session)).heldPointsReturns ?? []).map((h: Any) => [
        h.invoice,
        h.step,
        h.first ?? null,
        Boolean(h.endsApproval),
      ]);
    t.deepEqual(
      await steps(),
      [
        [one.name, 'post', null, false],
        [two.name, 'after', one.name, false],
      ],
      'approved: the batch stops at the first'
    );
    // Its content changed after the approval (no route does that to a till's
    // draft): no refusal of it is recorded, so it stays locked.
    const changed = await fyo.doc.getDoc(SI, one.name, {
      skipDocumentCache: true,
    });
    const { date } = changed;
    await changed.setAndSync('date', parseCalendarDate('2026-12-01'));
    t.equal(
      (await discard(session, one.name))?.code,
      'SESSION_LOCKED',
      'changed and not refused: still locked'
    );
    await changed.setAndSync('date', date as Date);
    const { result } = (await postUiBatch(fyo, old, 'Dee')) as Any;
    t.equal(result.stoppedAt?.name, one.name, 'and it does');
    t.deepEqual(
      await steps(),
      [
        [one.name, 'discard', null, true],
        [two.name, 'after', one.name, false],
      ],
      'the first is discarded first'
    );
    const early = await discard(session, two.name);
    t.deepEqual(
      [
        early?.code,
        String(early?.message).includes(`${one.name}, in the same`),
      ],
      ['SESSION_LOCKED', true],
      String(early?.message)
    );
    t.equal((await view(session)).asksAgain, 'Dee', 'who closed it');
    t.equal(await discard(session, one.name), null, 'the first is discarded');
    t.deepEqual(
      await steps(),
      [[two.name, 'discard', null, false]],
      'now the second, whose approval has ended already'
    );
    const closing = await refusal(() => closeSession(fyo, session, body()));
    t.ok(
      /Discard \S+, then close\./.test(String(closing?.message)),
      `the close says the same: ${String(closing?.message)}`
    );
    t.equal(
      (await discard(session, two.name, actor))?.code,
      'SESSION_LOCKED',
      'not for a cashier'
    );
    t.equal(await discard(session, two.name), null, 'the second is discarded');
    const before = await ledger();
    t.ok(
      await refusal(() => postUiBatch(fyo, old, 'Dee')),
      'the batch is over'
    );
    t.equal(await ledger(), before, 'the lapsed batch posts nothing');
    t.equal((await view(session)).asksAgain, 'Dee', 'the same after');
    const short = (-(one.paid + two.paid) * c.k).toFixed(2);
    const next = (
      (await closeSession(fyo, session, {
        ...body(short),
        closedBy: 'Sam',
      })) as Any
    ).batch.id as string;
    const unapproved = await refusal(() => postUiBatch(fyo, next, 'Dee'));
    t.ok(unapproved, 'the new batch needs its own approval');
    await decide(next);
    await posts(t, next, 'approved, it posts');
    const end = await view(session);
    t.deepEqual([end.status, end.tie.ties], ['posted', true], 'and it ties');
  });

  // Issue 261: a sale on a purchase tax ends an approval the same way.
  if (c.country === 'Vietnam')
    test('Vietnam: such a return and a sale on a purchase tax in one approved session', async (t) => {
      const [{ name: account }] = await raw('Account', {
        fields: ['name'],
        filters: { accountNumber: '1331' },
      });
      const tax = 'Own 10 on 1331';
      await fyo.doc
        .getNewDoc('Tax', {
          name: tax,
          details: [{ account, rate: 10 }],
        } as DocValueMap)
        .sync();
      const { wrongSideOf, wrongSidesOf } = wrongSide;
      for (const saleFirst of [false, true]) {
        const first = await open();
        const source = await ring(first, SALES['partly in points']);
        await finish(t, first, 'the sale with points posts');
        const session = await open();
        const sale = async () => {
          const name = await ring(session, {
            item: 'Taxed Cup',
            points: 0,
            due: 220,
          });
          const [row] = await raw('SalesInvoiceItem', {
            fields: ['name'],
            filters: { parent: name },
          });
          await fyo.db.update('SalesInvoiceItem', { name: row.name, tax });
          fyo.doc.removeFromCache(SI, name);
          return { name, paid: -220 };
        };
        // The batch posts sales before returns, whichever was rung up first.
        const early = saleFirst ? await sale() : null;
        const two = await oldReturn(session, source);
        const one = early ?? (await sale());
        const good = await ring(session, SALES['partly in points']);
        Object.assign(wrongSide, {
          wrongSideOf: () => Promise.resolve(null),
          wrongSidesOf: () => Promise.resolve([]),
        });
        const old = await approvedBefore(session).finally(() =>
          Object.assign(wrongSide, { wrongSideOf, wrongSidesOf })
        );
        const steps = async () => {
          const s = await view(session);
          return Object.fromEntries(
            [...(s.heldPointsReturns ?? []), ...(s.heldTaxSales ?? [])].map(
              (h: Any) => [h.invoice, h.first ? `after ${h.first}` : h.step]
            )
          );
        };
        const after = `after ${one.name}`;
        t.deepEqual(
          await steps(),
          { [one.name]: 'post', [two.name]: after },
          `${
            saleFirst ? 'the sale' : 'the return'
          } rung up first: the sale is refused first`
        );
        for (const { name } of [one, two])
          t.equal(
            (await discard(session, name))?.code,
            'SESSION_LOCKED',
            'nothing is refused yet: both are locked'
          );
        const { result } = (await postUiBatch(fyo, old, 'Dee')) as Any;
        t.equal(result.stoppedAt?.name, one.name, 'it stops there');
        t.deepEqual(
          await steps(),
          { [one.name]: 'discard', [two.name]: after },
          'then that one is discarded'
        );
        t.equal(
          (await discard(session, two.name))?.code,
          'SESSION_LOCKED',
          'not the other before it'
        );
        const was = await batchRow(old);
        t.equal(await discard(session, one.name), null, 'the first');
        t.deepEqual(await steps(), { [two.name]: 'discard' }, 'the second now');
        t.equal(
          (await discard(session, two.name, actor))?.code,
          'SESSION_LOCKED',
          'not for a cashier'
        );
        t.equal(await discard(session, two.name), null, 'the second');
        t.equal(await batchRow(old), was, 'the approval as it was signed');
        t.ok(await refusal(() => postUiBatch(fyo, old, 'Dee')), 'it is over');
        t.equal(await posted(good), 0, 'the good sale waits');
        const next = (
          (await closeSession(
            fyo,
            session,
            body((-(one.paid + two.paid) * c.k).toFixed(2))
          )) as Any
        ).batch.id as string;
        await decide(next);
        await posts(t, next, 'approved again, the rest posts');
        t.equal(await posted(good), 1, 'the good sale with it');
        t.ok((await view(session)).tie.ties, 'and it ties');
      }
    });

  for (const [label, state, sale] of [
    ['approved, with a sale that posts', 'approved', true],
    ['approved, only the return', 'approved', false],
    ['rejected, only the return', 'rejected', false],
  ] as const)
    test(`${c.country}: paid back by bank, nothing left to post: ${label}`, async (t) => {
      const first = await open();
      const source = await ring(first, SALES['partly in points']);
      await finish(t, first, 'the sale posts');
      const session = await open();
      if (sale) await ring(session, { item: 'Plain Cup', points: 0, due: 200 });
      const ret = await oldReturn(session, source, 'Bank');
      const amount = (ret.paid * c.k).toFixed(2);
      const row = {
        invoice: ret.name,
        returnAgainst: source,
        method: 'Bank',
        amount,
      };
      let old: string;
      if (state === 'approved') {
        old = await approvedBefore(session);
        await postUiBatch(fyo, old, 'Dee');
      } else {
        old = await asBefore(() => close(session));
        await reject(old);
      }
      t.notOk((await view(session)).nothingLeft, 'not while it holds one');
      const out = (await discardSale(fyo, session, ret.name, {
        idempotencyKey: key('discard'),
        discardedBy: 'Owner',
        reason: 'cannot post',
      })) as Any;
      t.deepEqual(out.sale.outsideBooks, [row], 'the discard says it left');
      t.ok(
        /by Bank .*if the books don't have it yet, record it/.test(
          String(out.sale.message)
        ),
        String(out.sale.message)
      );
      let now = await view(session);
      t.deepEqual(
        [now.nothingLeft, now.outsideBooks, now.asksAgain],
        [true, [row], undefined],
        'nothing is left, what left the bank is said, and no one is named'
      );
      // Not closed this way with cash taken out: that needs an approval.
      const [account] = await leaf({ rootType: 'Equity' });
      const taken = (
        (await previewClose(fyo, session, {
          ...body(),
          cashOut: { account, amount: String(c.k) },
        })) as Any
      ).preview;
      t.ok(taken.section?.cashOut, 'cash taken out still goes to a batch');
      const before = await ledger();
      const done = (await closeSession(fyo, session, {
        ...body(),
        closedBy: 'Sam',
      })) as Any;
      t.deepEqual(
        [done.batch, done.session.status, done.preview.outsideBooks],
        [null, 'closed', [row]],
        String(done.closed?.message)
      );
      t.ok(
        /nothing is left .*by Bank .*if the books don't have it yet, record it/.test(
          String(done.closed.message)
        ),
        'the close says so too'
      );
      t.equal(await ledger(), before, 'nothing posts');
      now = await view(session);
      t.deepEqual(
        [now.status, now.outsideBooks, now.tie.ties, Number(now.difference)],
        ['closed', [row], true, 0],
        'it stays on the page, and what had posted ties'
      );
      t.deepEqual(
        now.section.pointsReturns.map((r: Any) => [
          r.stillCounted ?? false,
          Number(r.inCash),
        ]),
        [[false, 0]],
        'the figures no longer count the return, and no cash is short'
      );
      t.equal(
        now.tie.rows.length > 0,
        true,
        'what posted is compared with the ledger'
      );
      const [gone] = await audits(session, 'TillSaleDiscarded');
      t.deepEqual(
        gone.note.pointsReturn.outsideDrawer,
        [{ method: 'Bank', amount }],
        "the discard's record"
      );
      const [end] = await audits(session, 'TillSessionClosed');
      t.deepEqual(
        [end.before.status, end.note.outsideBooks, end.note.by],
        [state, [row], 'Sam'],
        "the close's record"
      );
      t.ok(
        String(end.note.message).startsWith(
          `Nothing left to post after batch ${old}`
        ),
        String(end.note.message)
      );
      await refusal(() => postUiBatch(fyo, old, 'Dee'));
      t.equal(
        await status(session),
        'closed',
        'the old batch cannot reopen it'
      );
      await finish(t, await openWithSale(), 'the till opens and sells again');
    });
  const openWithSale = async () => {
    const session = await open();
    await ring(session, { item: 'Plain Cup', points: 0, due: 200 });
    return session;
  };

  for (const rejected of [true, false])
    test(`${c.country}: a card sale discarded ${
      rejected ? 'after a rejection' : 'while open'
    }, then closed without a batch: the close lists it`, async (t) => {
      const session = await open();
      const { sale } = (await recordSale(fyo, session, {
        idempotencyKey: key('sale'),
        draftedBy: 'Dee',
        customer: 'Member',
        lines: [{ item: 'Plain Cup', quantity: 2 }],
        payments: [{ method: 'Bank', amount: String(200 * c.k) }],
      } as Any)) as Any;
      if (rejected) await reject(await close(session));
      t.equal(await discard(session, sale.invoice), null, 'discarded');
      const done = (await closeSession(fyo, session, body())) as Any;
      t.notOk(done.batch, 'closed without a batch');
      t.equal((await view(session)).status, 'closed', 'closed');
      const [end] = await audits(session, 'TillSessionClosed');
      t.deepEqual(
        (end.note.discarded ?? []).map((d: Any) => [
          d.documents
            .filter((x: Any) => x.schemaName === SI)
            .map((x: Any) => [x.name, Number(x.grandTotal)]),
          d.documents
            .filter((x: Any) => x.schemaName === 'Payment')
            .map((x: Any) => Number(x.amount)),
          !!d.by && !!d.reason && !!d.auditRecord,
        ]),
        [[[[sale.invoice, 200 * c.k]], [200 * c.k], true]],
        "the close's record names the sale, its money, who and why"
      );
    });

  for (const sale of [true, false])
    test(`${c.country}: paid back by bank, discarded while open, ${
      sale ? 'with' : 'without'
    } a sale`, async (t) => {
      const first = await open();
      const source = await ring(first, SALES['partly in points']);
      await finish(t, first, 'the sale posts');
      const session = sale ? await openWithSale() : await open();
      const ret = await oldReturn(session, source, 'Bank');
      const row = {
        invoice: ret.name,
        returnAgainst: source,
        method: 'Bank',
        amount: (ret.paid * c.k).toFixed(2),
      };
      t.equal(await discard(session, ret.name), null, 'discarded');
      t.deepEqual((await view(session)).outsideBooks, [row], 'said while open');
      const done = (await closeSession(fyo, session, body())) as Any;
      t.deepEqual(done.preview.outsideBooks, [row], 'the close says it');
      const [count] = await audits(session, 'TillSessionCounted');
      t.deepEqual(count.note.outsideBooks, [row], "the count's record too");
      if (sale) {
        const seen = (await describeBatch(
          fyo,
          (await getBatch(fyo, done.batch.id))!
        )) as Any;
        t.deepEqual(
          seen.summary.till.pointsReturns[0].outsideDrawer,
          [{ method: 'Bank', amount: row.amount }],
          'and the approver reads it'
        );
        await decide(done.batch.id);
        await posts(t, done.batch.id, 'it posts');
      }
      const end = await view(session);
      t.deepEqual(
        [end.status, end.outsideBooks],
        [sale ? 'posted' : 'closed', [row]],
        'it stays on the page'
      );
    });

  test(`${c.country}: an approved session names who closed it once it was tried`, async (t) => {
    const first = await open();
    const sources = [
      await ring(first, SALES['partly in points']),
      await ring(first, SALES['partly in points']),
      await ring(first, { item: 'Plain Cup', points: 0, due: 200 }),
    ];
    await finish(t, first, 'the sales post');
    for (const later of [false, true]) {
      const session = await open();
      const ret = await oldReturn(session, sources[later ? 1 : 0]);
      if (later) {
        // After the held one in the batch's order, so it is still unposted.
        const { sale } = (await recordReturn(fyo, session, {
          idempotencyKey: key('return'),
          draftedBy: 'Dee',
          returnAgainst: sources[2],
          lines: [{ item: 'Plain Cup', quantity: 1 }],
          refundMethod: 'Cash',
        })) as Any;
        cash -= Number(sale.payments[0].amount) / c.k;
      }
      const old = await approvedBefore(session);
      t.equal((await view(session)).asksAgain, undefined, 'not before the try');
      await postUiBatch(fyo, old, 'Dee');
      // Also when only the difference is left: the Human's decision, 12-17.
      const named = 'Dee';
      const what = later ? 'another draft is left' : 'nothing else is left';
      t.equal((await view(session)).asksAgain, named, `${what}: stopped`);
      t.equal(await discard(session, ret.name), null, 'discarded');
      t.equal((await view(session)).asksAgain, named, `${what}: after`);
      const short = (-ret.paid * c.k).toFixed(2);
      await closeSession(fyo, session, { ...body(short), closedBy: 'Sam' });
      const next = (await view(session)).batch as string;
      t.deepEqual(
        await getBatch(fyo, next).then((b) => [
          b!.draftedBy,
          b!.till?.alsoMadeBy,
        ]),
        ['Dee', 'Sam'],
        'Sam asked'
      );
      await decide(next);
      await posts(t, next, 'and it posts');
    }
  });

  /** Approved, never tried, then the approver key replaced: run under it. */
  const underNewKey = async (
    run: (x: {
      session: string;
      sale: string;
      ret: { name: string; paid: number };
      old: string;
    }) => Promise<void>
  ) => {
    const first = await open();
    const source = await ring(first, SALES['partly in points']);
    const batch = await close(first);
    await decide(batch);
    await postUiBatch(fyo, batch, 'Dee');
    const session = await open();
    const sale = await ring(session, {
      item: 'Plain Cup',
      points: 0,
      due: 200,
    });
    const ret = await oldReturn(session, source);
    const old = await approvedBefore(session);
    process.env.PACIOLI_APPROVER_TOKEN = `${TOKEN}-new`;
    try {
      await run({ session, sale, ret, old });
    } finally {
      process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    }
  };
  const decideNow = (batch: string) =>
    decideBatch(
      fyo,
      batch,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      String(process.env.PACIOLI_APPROVER_TOKEN)
    );

  test(`${c.country}: approved by a named approver, then the key replaced (issue 365)`, async (t) => {
    const made = await makeCredential(
      fyo,
      { kind: 'approver', fullName: 'Ann Synthetic' },
      { approverId: 'Owner', approverKind: 'human', reason: 'synthetic' }
    );
    named = { id: made.credential.id, fullName: 'Ann Synthetic' };
    try {
      await underNewKey(async ({ session, sale, ret, old }) => {
        named = null;
        t.notOk(await lapseOf(fyo, old), 'nobody wrote it down yet');
        const way = (await view(session)).heldPointsReturns[0];
        t.deepEqual(
          [way.step, way.canDiscard, way.endsApproval, way.keyReplaced],
          ['discard', true, true, true],
          "as when the owner's key approved it"
        );
        const [was] = await raw('AgentApprovalBatch', {
          fields: ['keyId', 'itemCount'],
          filters: { name: old },
        });
        for (const [what, changed] of [
          ['it names no key', { keyId: null }],
          ['changed since', { itemCount: Number(was.itemCount) + 1 }],
        ] as [string, Any][]) {
          const put = async (values: Any) => {
            await fyo.db.update('AgentApprovalBatch', { name: old, ...values });
            fyo.doc.removeFromCache('AgentApprovalBatch', old);
          };
          await put(changed);
          t.equal(
            (await discard(session, ret.name))?.code,
            'SESSION_LOCKED',
            `${what}: locked, as when the owner's key approved it`
          );
          await put(was);
        }
        t.equal(await discard(session, ret.name), null, 'discarded');
        t.equal(
          (await lapseOf(fyo, old))?.code,
          'APPROVER_KEY_REPLACED',
          'now it is written down'
        );
        process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
        const r = await refusal(() => postUiBatch(fyo, old, 'Dee'));
        t.match(String(r?.message), /lapsed/, 'the old key back: no posting');
        process.env.PACIOLI_APPROVER_TOKEN = `${TOKEN}-new`;
        // What the return paid out is missing in the drawer now.
        const short = (-ret.paid * c.k).toFixed(2);
        const { batch } = (await closeSession(
          fyo,
          session,
          body(short)
        )) as Any;
        const next = batch.id as string;
        t.notEqual(next, old, 'the session is asked for again');
        await decideNow(next);
        await postUiBatch(fyo, next, 'Dee');
        const [{ submitted }] = await raw(SI, {
          fields: ['submitted'],
          filters: { name: sale },
        });
        t.ok(submitted, 'and the sale posts');
      });
    } finally {
      named = null;
    }
  });

  const whoever = {
    approverId: 'Owner',
    approverKind: 'human' as const,
    reason: 'synthetic',
  };
  /** Issue 414: or a browser signed in with a password, which the owner ends. */
  const byBrowser = async () => {
    const { id: device, end, drop } = await ownerBrowser(fyo, TOKEN);
    named = { id: 'owner', fullName: 'human-1', device };
    return { end, drop };
  };
  const byPerson = async (fullName: string) => {
    const made = await makeCredential(
      fyo,
      { kind: 'approver', fullName },
      whoever
    );
    const { id } = made.credential;
    named = { id, fullName };
    return {
      end: () => revokeCredential(fyo, id, whoever),
      // Before issue 365 a sign-in had no signature.
      drop: async () => {
        const knex = (await knexOf(fyo)) as Any;
        const its = () => knex('ApproverCredential').where({ name: id });
        const [{ keyId, signature }] = await its();
        const put = (values: Any) => its().update(values);
        await put({ keyId: null, signature: null });
        return async () => void (await put({ keyId, signature }));
      },
    };
  };
  for (const [ended, by] of [
    ['that approver revoked', () => byPerson('Bea Synthetic')],
    ['that browser ended (issue 414)', byBrowser],
  ] as [string, () => Promise<{ end: () => Promise<unknown> }>][])
    test(`${c.country}: the key replaced, then ${ended}: such a return can still go (issue 192)`, async (t) => {
      const { end } = await by();
      try {
        await underNewKey(async ({ session, sale, ret, old }) => {
          named = null;
          await end();
          const way = (await view(session)).heldPointsReturns[0];
          t.deepEqual(
            [way.step, way.canDiscard],
            ['discard', true],
            'as before'
          );
          t.equal(
            (await discard(session, sale))?.code,
            'SESSION_LOCKED',
            'any other draft stays locked'
          );
          t.equal(await discard(session, ret.name), null, 'discarded');
          const { batch } = (await closeSession(
            fyo,
            session,
            body((-ret.paid * c.k).toFixed(2))
          )) as Any;
          t.notEqual(batch.id, old, 'the session is asked for again');
          await decideNow(batch.id);
          await postUiBatch(fyo, batch.id, 'Dee');
          t.equal(await posted(sale), 1, 'and the sale posts');
        });
      } finally {
        named = null;
      }
    });

  // Issue 414 (the lead's condition): one row for each way it can go, and the
  // browser never more open than the named approver's sign-in beside it.
  if (c.country === 'Vietnam')
    test('Vietnam: a points return, approved in a browser: as by a named approver (issue 414)', async (t) => {
      type Step = 'end' | 'replace' | 'drop';
      for (const [steps, goes] of [
        [[], false],
        [['end'], true],
        [['end', 'replace'], true],
        [['replace', 'end'], true],
        [['drop'], false],
        [['drop', 'end'], true],
        // The Human's decision of 2026-12-16: another key lets such a return go.
        [['replace'], true],
        [['drop', 'replace'], true],
        [['drop', 'end', 'replace'], true],
        [['drop', 'replace', 'end'], true],
      ] as [Step[], boolean][]) {
        const seen: Record<string, boolean> = {};
        for (const who of ['a person', 'a browser']) {
          const what = `${who}: ${steps.join(', ') || 'nothing happened'}`;
          const first = await open();
          const source = await ring(first, SALES['partly in points']);
          await finish(t, first, 'the sale posts');
          const session = await open();
          const ret = await oldReturn(session, source);
          const by =
            who === 'a browser'
              ? await byBrowser()
              : await byPerson(`Di ${key('name')}`);
          await approvedBefore(session).finally(() => {
            named = null;
          });
          let undo = async () => {};
          try {
            for (const step of steps)
              if (step === 'end') await by.end();
              else if (step === 'drop') undo = await by.drop();
              else process.env.PACIOLI_APPROVER_TOKEN = `${TOKEN}-new`;
            const { canDiscard } = (await view(session)).heldPointsReturns[0];
            const no = await discard(session, ret.name);
            t.equal(!no, canDiscard, `${what}: the page says the same`);
            seen[who] = !no;
          } finally {
            process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
          }
          // All put right again and ended, so that the till is free.
          if (!seen[who]) {
            await undo();
            if (!steps.includes('end')) await by.end();
            t.equal(await discard(session, ret.name), null, 'then it goes');
          }
          const short = (-ret.paid * c.k).toFixed(2);
          t.equal(
            await refusal(() => closeSession(fyo, session, body(short))),
            null,
            `${what}: and the session closes`
          );
          const [{ status }] = await raw('TillSession', {
            fields: ['status'],
            filters: { name: session },
          });
          if (status === 'closingRequested') {
            const next = (await view(session)).batch as string;
            await decide(next);
            await posts(t, next, 'approved again, it posts');
          }
        }
        t.deepEqual(
          seen,
          { 'a person': goes, 'a browser': goes },
          steps.join(', ') || 'nothing happened'
        );
      }
    });

  // Issue 192: the points return goes, by the Human's decision of 2026-12-16,
  // and opens nothing else that today's key would hold. Whoever approved it.
  if (c.country === 'Vietnam')
    test('Vietnam: the key replaced: discarding such a return opens no other draft (issue 192)', async (t) => {
      const tax = 'Own 10 on 1331';
      const { wrongSideOf, wrongSidesOf } = wrongSide;
      const model = Invoice.prototype as Any;
      const { getReturnTakes, getReturnDoc } = model;
      /** As before issues 192 and 261: neither draft was refused. */
      const earlier = async <T>(work: () => Promise<T>): Promise<T> => {
        Object.assign(wrongSide, {
          wrongSideOf: () => Promise.resolve(null),
          wrongSidesOf: () => Promise.resolve([]),
        });
        model.getReturnTakes = async () => [[]];
        model.getReturnDoc = async function () {
          const doc = await getReturnDoc.call(this);
          for (const item of doc.items)
            await item.set('itemDiscountPercent', 0);
          return doc;
        };
        try {
          return await work();
        } finally {
          Object.assign(wrongSide, { wrongSideOf, wrongSidesOf });
          Object.assign(model, { getReturnTakes, getReturnDoc });
        }
      };
      const owner = {
        approverId: 'Owner',
        approverKind: 'human' as const,
        reason: 'synthetic',
      };
      for (const other of ['sale on a purchase tax', 'return of too much'])
        for (const by of [
          'the owner',
          'a named approver',
          'one revoked',
          'one whose sign-in is not signed',
          'one revoked before',
          'a browser',
          'a browser, ended',
          'a browser, ended before',
          'a browser, dropped and ended',
        ]) {
          const what = `${other}, approved by ${by}`;
          const first = await open();
          const source = await ring(first, SALES['partly in points']);
          const cheap = await ring(first, {
            item: 'Taxed Cup',
            points: 0,
            due: 198,
            percent: 10,
          });
          await finish(t, first, 'the sales post');
          const session = await open();
          const ret = await oldReturn(session, source);
          let bad: string;
          let badPaid: number;
          if (other.startsWith('sale')) {
            bad = await ring(session, {
              item: 'Taxed Cup',
              points: 0,
              due: 220,
            });
            badPaid = 220;
            const [row] = await raw('SalesInvoiceItem', {
              fields: ['name'],
              filters: { parent: bad },
            });
            await fyo.db.update('SalesInvoiceItem', { name: row.name, tax });
            fyo.doc.removeFromCache(SI, bad);
          } else {
            const { sale } = (await earlier(() =>
              recordReturn(fyo, session, {
                idempotencyKey: key('return'),
                draftedBy: 'Dee',
                returnAgainst: cheap,
                lines: [{ item: 'Taxed Cup', quantity: 1 }],
                refundMethod: 'Cash',
              })
            )) as Any;
            bad = sale.invoice as string;
            badPaid = -110;
            cash -= 110;
          }
          let id = '';
          const browser = by.startsWith('a browser') ? await byBrowser() : null;
          if (!browser && by !== 'the owner') {
            const fullName = `Cy ${key('name')}`;
            const made = await makeCredential(
              fyo,
              { kind: 'approver', fullName },
              owner
            );
            id = made.credential.id;
            named = { id, fullName };
          }
          await earlier(() => approvedBefore(session)).finally(() => {
            named = null;
          });
          const steps = async () => {
            const v = await view(session);
            return Object.fromEntries(
              [...(v.heldPointsReturns ?? []), ...(v.heldTaxSales ?? [])].map(
                (h: Any) => [h.invoice, h.leavesLocked ?? h.step]
              )
            );
          };
          // Issue 408: the key isn't replaced, but hasn't signed that sign-in.
          // Then nothing goes, the points return neither, until the owner
          // revokes it; the session can't be asked for again with them.
          const unsigned = by.endsWith('not signed');
          if (unsigned) {
            const knex = (await knexOf(fyo)) as Any;
            await knex('ApproverCredential')
              .where({ name: id })
              .update({ keyId: null, signature: null });
            if (other.startsWith('return')) {
              const batch = (await view(session)).batch as string;
              const no = await refusal(() => postUiBatch(fyo, batch, 'Dee'));
              t.equal(no?.code, 'APPROVAL_REQUIRED', 'tried: nothing posts');
            }
            t.deepEqual(
              await steps(),
              { [ret.name]: 'signIn', [bad]: 'signIn' },
              `${what}: the page names the sign-in`
            );
            const closing = await refusal(() =>
              closeSession(fyo, session, body())
            );
            t.match(
              String(closing?.message),
              /revokes that sign-in in Settings; nothing else .* either\. Then discard/,
              "it can't be asked for again; the close says what to do"
            );
            for (const name of [ret.name, bad]) {
              const no = await discard(session, name);
              t.equal(no?.code, 'SESSION_LOCKED', 'held');
              t.match(
                String(no?.message),
                /Cy .*'s sign-in\. The owner's key hadn't signed it/
              );
              t.doesNotMatch(String(no?.message), /Post the batch|key in use/);
            }
            await revokeCredential(fyo, id, owner);
            t.deepEqual(
              await steps(),
              { [ret.name]: 'discard', [bad]: 'discard' },
              'revoked: both can go'
            );
            t.equal(await discard(session, ret.name), null, 'the return goes');
          } else
            try {
              if (by === 'one revoked before')
                await revokeCredential(fyo, id, owner);
              if (by.endsWith('ended before')) await browser?.end();
              if (by.includes('dropped')) await browser?.drop();
              process.env.PACIOLI_APPROVER_TOKEN = `${TOKEN}-new`;
              if (by === 'one revoked') await revokeCredential(fyo, id, owner);
              if (by.endsWith('ended')) await browser?.end();
              t.deepEqual(
                await steps(),
                { [ret.name]: bad, [bad]: 'keyReplaced' },
                `${what}: the page says before that it opens nothing else`
              );
              const told = await refusal(() =>
                closeSession(fyo, session, body())
              );
              t.match(
                String(told?.message),
                /can't be finished yet/,
                'the close too'
              );
              t.equal(
                await discard(session, ret.name),
                null,
                'the return goes'
              );
              for (const after of ['after it', 'and again']) {
                t.deepEqual(await steps(), { [bad]: 'keyReplaced' }, after);
                const no = await discard(session, bad);
                t.equal(no?.code, 'SESSION_LOCKED', 'the other stays');
                t.match(
                  String(no?.message),
                  /can't be finished yet/,
                  'in words'
                );
                t.doesNotMatch(String(no?.message), /revok/i, 'without a way');
              }
            } finally {
              process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
            }
          t.deepEqual(await steps(), { [bad]: 'discard' }, 'the old key');
          t.equal(await discard(session, bad), null, 'then it goes');
          const short = (-(ret.paid - badPaid) * c.k).toFixed(2);
          const closed = await refusal(() =>
            closeSession(fyo, session, body(short))
          );
          t.equal(closed, null, `${what}: and the session closes`);
          const [{ status: end }] = await raw('TillSession', {
            fields: ['status'],
            filters: { name: session },
          });
          t.notEqual(end, 'approved', 'the old approval is over');
          if (end === 'closingRequested') {
            const next = (await view(session)).batch as string;
            await decide(next);
            await posts(t, next, 'approved again, it posts');
          }
        }
    });

  // Posting stopped at one before the key was replaced: that let go of it, and
  // of the one after it, as in v0.4.64.
  if (c.country === 'Vietnam')
    test('Vietnam: refused, and then the key replaced: the session ends (issue 192)', async (t) => {
      const model = Invoice.prototype as Any;
      const { getReturnTakes, getReturnDoc } = model;
      const earlier = async <T>(work: () => Promise<T>): Promise<T> => {
        model.getReturnTakes = async () => [[]];
        model.getReturnDoc = async function () {
          const doc = await getReturnDoc.call(this);
          for (const item of doc.items)
            await item.set('itemDiscountPercent', 0);
          return doc;
        };
        try {
          return await work();
        } finally {
          Object.assign(model, { getReturnTakes, getReturnDoc });
        }
      };
      const owner = {
        approverId: 'Owner',
        approverKind: 'human' as const,
        reason: 'synthetic',
      };
      for (const by of [
        'the owner',
        'a named approver',
        'one revoked',
        'one, and tried under the new key first',
      ])
        for (const before of [false, true]) {
          const tried = by.startsWith('one, and tried');
          if (tried && before) continue;
          const what = `by ${by}, ${
            before ? 'a points return first' : 'alone'
          }`;
          const first = await open();
          const source = await ring(first, SALES['partly in points']);
          const cheap = await ring(first, {
            item: 'Taxed Cup',
            points: 0,
            due: 198,
            percent: 10,
          });
          await finish(t, first, 'the sales post');
          const session = await open();
          const ret = before ? await oldReturn(session, source) : null;
          const { sale } = (await earlier(() =>
            recordReturn(fyo, session, {
              idempotencyKey: key('return'),
              draftedBy: 'Dee',
              returnAgainst: cheap,
              lines: [{ item: 'Taxed Cup', quantity: 1 }],
              refundMethod: 'Cash',
            })
          )) as Any;
          const bad = sale.invoice as string;
          cash -= 110;
          let id = '';
          if (by !== 'the owner') {
            const fullName = `Cy ${key('name')}`;
            const made = await makeCredential(
              fyo,
              { kind: 'approver', fullName },
              owner
            );
            id = made.credential.id;
            named = { id, fullName };
          }
          const batch = await earlier(() => approvedBefore(session)).finally(
            () => {
              named = null;
            }
          );
          // Tried under a new key first: that lets go of nothing.
          if (tried || (!ret && by === 'the owner')) {
            await madeOnPurpose(t, {
              fyo,
              name: bad,
              batch,
              newKey: `${TOKEN}-new`,
              discard: () => discard(session, bad),
              post: () => postUiBatch(fyo, batch, 'Dee'),
            });
            process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
          }
          // Tried, a named approver's lapse is written down (365).
          if (tried) await revokeCredential(fyo, id, owner);
          else await postUiBatch(fyo, batch, 'Dee');
          const steps = async () => {
            const v = await view(session);
            return (v.heldPointsReturns ?? []).map((h: Any) => [
              h.invoice,
              h.step,
              h.first ?? h.leavesLocked ?? null,
            ]);
          };
          if (!tried) process.env.PACIOLI_APPROVER_TOKEN = `${TOKEN}-new`;
          try {
            if (by === 'one revoked') await revokeCredential(fyo, id, owner);
            t.deepEqual(
              await steps(),
              ret
                ? [
                    [ret.name, 'discard', null],
                    [bad, 'after', ret.name],
                  ]
                : [[bad, 'discard', null]],
              `${what}: the page says so`
            );
            if (ret)
              t.equal(await discard(session, ret.name), null, 'the first');
            t.deepEqual(await steps(), [[bad, 'discard', null]], 'then it');
            t.equal(await discard(session, bad), null, 'discarded');
          } finally {
            process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
          }
          const short = (-((ret?.paid ?? 0) + 110) * c.k).toFixed(2);
          t.equal(
            await refusal(() => closeSession(fyo, session, body(short))),
            null,
            `${what}: and the session closes`
          );
          const [{ status: end }] = await raw('TillSession', {
            fields: ['status'],
            filters: { name: session },
          });
          t.notEqual(end, 'approved', 'the old approval is over');
          if (end === 'closingRequested') {
            const next = (await view(session)).batch as string;
            await decide(next);
            await posts(t, next, 'approved again, it posts');
          }
        }
    });

  test(`${c.country}: the approver key replaced: the return ends that approval`, async (t) => {
    await underNewKey(async ({ session, sale, ret, old }) => {
      const way = (await view(session)).heldPointsReturns[0];
      t.deepEqual(
        [way.step, way.canDiscard, way.endsApproval, way.keyReplaced],
        ['discard', true, true, true],
        'the page says it ends the approval, and why'
      );
      const told = await refusal(() => closeSession(fyo, session, body()));
      t.ok(
        /replaced since.*ends it, for good.*new approval/.test(
          String(told?.message)
        ),
        `the close says the same: ${String(told?.message)}`
      );
      t.equal(
        (await discard(session, sale))?.code,
        'SESSION_LOCKED',
        'any other draft stays locked'
      );
      t.equal(
        (
          await refusal(() =>
            discardSale(
              fyo,
              session,
              ret.name,
              { idempotencyKey: key('discard'), reason: 'mine' },
              { login: 'CSH-0001', fullName: 'Fay' } as Any
            )
          )
        )?.code,
        'SESSION_LOCKED',
        "not for a cashier's sign-in"
      );
      t.notOk(await lapseOf(fyo, old), 'nothing ended yet');
      const inBatch = async () =>
        (
          (await describeBatch(fyo, (await getBatch(fyo, old))!)).summary as Any
        ).till.heldReturns?.map((h: Any) => h.invoice);
      t.deepEqual(await inBatch(), [ret.name], 'the batch names it');

      t.equal(await discard(session, ret.name), null, 'discarded');
      const lapse = await lapseOf(fyo, old);
      t.equal(lapse?.code, 'APPROVER_KEY_REPLACED', 'the batch records why');
      t.ok(/key was replaced/.test(String(lapse?.message)), 'in words');
      t.equal(await inBatch(), undefined, 'and then no more');

      const alone = await refusal(() =>
        runAsApprover(async () => (await fyo.doc.getDoc(SI, sale)).submit())
      );
      t.ok(
        /lapsed when .* after the approver key was replaced \(APPROVER_KEY_REPLACED\)/.test(
          String(alone?.message)
        ),
        `the sale on its own: ${String(alone?.message)}`
      );

      const ledger = async () =>
        JSON.stringify(
          await raw('AccountingLedgerEntry', {
            fields: ['name'],
            orderBy: 'name',
            order: 'asc',
          })
        );
      const before = await ledger();
      for (const token of [`${TOKEN}-new`, TOKEN]) {
        process.env.PACIOLI_APPROVER_TOKEN = token;
        const r = await refusal(() => postUiBatch(fyo, old, 'Dee'));
        t.ok(
          /lapsed when .* after the approver key was replaced/.test(
            String(r?.message)
          ),
          String(r?.message)
        );
      }
      t.equal(await ledger(), before, 'the old key back: it posts nothing');
      t.equal(
        (
          await fyo.db.getAllRaw(SI, {
            fields: ['submitted'],
            filters: { name: sale },
          })
        )[0].submitted,
        0,
        'the sale waits'
      );

      process.env.PACIOLI_APPROVER_TOKEN = `${TOKEN}-new`;
      await closeSession(fyo, session, body((-ret.paid * c.k).toFixed(2)));
      const next = (await view(session)).batch as string;
      t.ok(
        await refusal(() => postUiBatch(fyo, next, 'Dee')),
        'not approved yet: nothing posts'
      );
      t.equal(await ledger(), before, 'not without a new approval');
      await decideNow(next);
      await posts(t, next, 'approved again, it posts');
    });
  });

  test(`${c.country}: a lapsed batch holds neither a sale nor its closing entry`, async (t) => {
    const first = await open();
    const source = await ring(first, SALES['partly in points']);
    await finish(t, first, 'the sale posts');
    const session = await open();
    const sale = await ring(session, {
      item: 'Plain Cup',
      points: 0,
      due: 200,
    });
    const ret = await oldReturn(session, source);
    cash -= 5;
    const entries = async (batch: string) =>
      (
        await raw('AgentApprovalBatchItem', {
          fields: ['referenceName'],
          filters: { batch, referenceType: 'JournalEntry' },
        })
      ).map((r: Any) => String(r.referenceName));
    const old = await asBefore(async () => {
      await closeSession(fyo, session, body((-5 * c.k).toFixed(2)));
      const b = (await view(session)).batch as string;
      await decide(b);
      return b;
    });
    const [entry] = await entries(old);
    t.ok(entry, 'approved with a closing entry');
    process.env.PACIOLI_APPROVER_TOKEN = `${TOKEN}-new`;
    try {
      t.equal(await discard(session, ret.name), null, 'the approval ends');
      const short = ((-ret.paid - 5) * c.k).toFixed(2);
      await closeSession(fyo, session, body(short));
      const next = (await view(session)).batch as string;
      t.notOk(await fyo.db.exists('JournalEntry', entry), 'its entry is gone');
      t.notEqual((await entries(next))[0], entry, 'drafted again');
      await decideBatch(
        fyo,
        next,
        {
          decision: 'reject',
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'the sale was a mistake',
        },
        String(process.env.PACIOLI_APPROVER_TOKEN)
      );
      t.equal(await discard(session, sale), null, 'the sale can go');
      await closeSession(
        fyo,
        session,
        body(((-ret.paid - 5 + 200) * c.k).toFixed(2))
      );
      const last = (await view(session)).batch as string;
      await decideNow(last);
      t.ok(await refusal(() => postUiBatch(fyo, old, 'Dee')), 'never the old');
      await posts(t, last, 'and the session ends');
    } finally {
      process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    }
  });

  test(`${c.country}: two such returns: once it has lapsed, the batch names neither`, async (t) => {
    const first = await open();
    const sources = [
      await ring(first, SALES['partly in points']),
      await ring(first, SALES['partly in points']),
    ];
    await finish(t, first, 'the sales post');
    const session = await open();
    const one = await oldReturn(session, sources[0]);
    const two = await oldReturn(session, sources[1]);
    const old = await approvedBefore(session);
    const named = async () =>
      (
        (await describeBatch(fyo, (await getBatch(fyo, old))!)).summary as Any
      ).till.heldReturns?.map((h: Any) => h.invoice);
    t.deepEqual(await named(), [one.name, two.name], 'both, while it stands');
    process.env.PACIOLI_APPROVER_TOKEN = `${TOKEN}-new`;
    try {
      t.equal(await discard(session, one.name), null, 'the first goes');
      t.ok(await fyo.db.exists(SI, two.name), 'the second is still there');
      t.equal(await named(), undefined, 'the batch has lapsed: it names none');
      t.equal(await discard(session, two.name), null, 'then the second');
      const short = ((-one.paid - two.paid) * c.k).toFixed(2);
      await closeSession(fyo, session, body(short));
      const next = (await view(session)).batch as string;
      await decideNow(next);
      await posts(t, next, 'and the session ends');
    } finally {
      process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    }
  });

  test(`${c.country}: an approved batch that was refused, not lapsed, still holds a sale`, async (t) => {
    const session = await open();
    const sale = await ring(session, {
      item: 'Plain Cup',
      points: 0,
      due: 200,
    });
    const old = await close(session);
    await decide(old);
    const own = Invoice.prototype.beforeSubmit;
    Invoice.prototype.beforeSubmit = async function (this: Invoice) {
      if (this.name === sale) throw new ValidationError('synthetic refusal');
      return await own.call(this);
    };
    const { result } = (await postUiBatch(fyo, old, 'Dee').finally(() => {
      Invoice.prototype.beforeSubmit = own;
    })) as Any;
    t.equal(result.stoppedAt?.name, sale, 'its refusal is recorded');
    process.env.PACIOLI_APPROVER_TOKEN = `${TOKEN}-new`;
    try {
      const ask = async () => {
        await closeSession(fyo, session, body());
        return (await view(session)).batch as string;
      };
      const next = await ask();
      await decideBatch(
        fyo,
        next,
        {
          decision: 'reject',
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'look again',
        },
        `${TOKEN}-new`
      );
      t.notOk(await lapseOf(fyo, old), 'no discard ended the old one');
      t.equal(
        (await discard(session, sale))?.code,
        'IN_APPROVAL',
        'a refusal alone frees nothing'
      );
      const last = await ask();
      await decideNow(last);
      await posts(t, last, 'asking again ends the session');
    } finally {
      process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    }
  });

  test(`${c.country}: a discard that fails halfway ends nothing`, async (t) => {
    await underNewKey(async ({ session, ret, old }) => {
      const own = Invoice.prototype.delete;
      Invoice.prototype.delete = async function (this: Invoice) {
        if (this.name === ret.name) throw new ValidationError('synthetic');
        return await own.call(this);
      };
      const failed = await discard(session, ret.name).finally(() => {
        Invoice.prototype.delete = own;
      });
      t.ok(failed, `refused: ${String(failed?.code)}`);
      t.notOk(await lapseOf(fyo, old), 'the approval did not end alone');
      t.ok(await fyo.db.exists(SI, ret.name), 'the return is still there');
      t.equal(await status(session), 'approved', 'the session as it was');
      t.ok(await refusal(() => postUiBatch(fyo, old, 'Dee')), 'posts nothing');
      t.equal(await discard(session, ret.name), null, 'then it goes');
      await closeSession(fyo, session, body((-ret.paid * c.k).toFixed(2)));
      const next = (await view(session)).batch as string;
      await decideNow(next);
      await posts(t, next, 'and the session ends');
    });
  });

  test(`${c.country}: the key replaced after part of it posted`, async (t) => {
    const first = await open();
    const source = await ring(first, SALES['partly in points']);
    await finish(t, first, 'the sale posts');
    const session = await open();
    const sale = await ring(session, {
      item: 'Plain Cup',
      points: 0,
      due: 200,
    });
    const ret = await oldReturn(session, source);
    const old = await approvedBefore(session);
    // Stopped before the refusal is recorded: at the return itself.
    const own = Invoice.prototype.beforeSubmit;
    Invoice.prototype.beforeSubmit = async function (this: Invoice) {
      if (this.name === ret.name) throw new Error('the server stopped');
      return await own.call(this);
    };
    await refusal(() => postUiBatch(fyo, old, 'Dee')).finally(() => {
      Invoice.prototype.beforeSubmit = own;
    });
    const posted = async () =>
      (await raw(SI, { fields: ['submitted'], filters: { name: sale } }))[0]
        .submitted;
    t.ok(await posted(), 'the sale posted under the old key');
    process.env.PACIOLI_APPROVER_TOKEN = `${TOKEN}-new`;
    try {
      t.equal(await discard(session, ret.name), null, 'discarded');
      t.equal(
        (await lapseOf(fyo, old))?.code,
        'APPROVER_KEY_REPLACED',
        'for that reason'
      );
      t.ok(await posted(), 'what posted stays');
      await closeSession(fyo, session, body((-ret.paid * c.k).toFixed(2)));
      const next = (await view(session)).batch as string;
      await decideNow(next);
      await posts(t, next, 'the rest, approved again, and the session ties');
    } finally {
      process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    }
  });

  test(`${c.country}: an approval that names no key, or was changed, stays locked`, async (t) => {
    await underNewKey(async ({ session, ret, old }) => {
      const [was] = await raw('AgentApprovalBatch', {
        fields: ['keyId', 'itemCount'],
        filters: { name: old },
      });
      const put = async (values: Any) => {
        await fyo.db.update('AgentApprovalBatch', { name: old, ...values });
        fyo.doc.removeFromCache('AgentApprovalBatch', old);
      };
      const locked = async (what: string) => {
        t.equal(
          (await discard(session, ret.name))?.code,
          'SESSION_LOCKED',
          `${what}: locked`
        );
        t.notOk((await view(session)).heldPointsReturns[0].canDiscard, what);
        t.notOk(await lapseOf(fyo, old), `${what}: nothing ended`);
      };
      await put({ keyId: null });
      await locked('it names no key');
      await put({ keyId: keyIdFor(`${TOKEN}-new`) });
      await locked("today's key, and the signature fails");
      await put({ keyId: was.keyId, itemCount: Number(was.itemCount) + 1 });
      await locked('changed since');
      await put({ itemCount: was.itemCount });
      delete process.env.PACIOLI_APPROVER_TOKEN;
      await locked('no approver key set up');
      process.env.PACIOLI_APPROVER_TOKEN = `${TOKEN}-new`;
      t.equal(await discard(session, ret.name), null, 'as it was: it goes');
      await closeSession(fyo, session, body((-ret.paid * c.k).toFixed(2)));
      const next = (await view(session)).batch as string;
      await decideNow(next);
      await posts(t, next, 'and the session ends');
    });
  });

  test(`${c.country}: a return left from a lapsed batch can be discarded`, async (t) => {
    const first = await open();
    const source = await ring(first, SALES['partly in points']);
    const plain = await ring(first, { item: 'Plain Cup', points: 0, due: 200 });
    await finish(t, first, 'the sales post');
    const session = await open();
    const ret = await oldReturn(session, source);
    const { sale } = (await recordReturn(fyo, session, {
      idempotencyKey: key('return'),
      draftedBy: 'Dee',
      returnAgainst: plain,
      lines: [{ item: 'Plain Cup', quantity: 1 }],
      refundMethod: 'Cash',
    })) as Any;
    cash -= 100;
    const old = await approvedBefore(session);
    await postUiBatch(fyo, old, 'Dee');
    t.equal(await discard(session, ret.name), null, 'the first has lapsed');
    await closeSession(fyo, session, body((-ret.paid * c.k).toFixed(2)));
    const next = (await view(session)).batch as string;
    const held = await discard(session, sale.invoice);
    t.ok(held, `not while the new one waits: ${String(held?.code)}`);
    await reject(next);
    t.equal(await discard(session, sale.invoice), null, 'rejected: it can go');
    await closeSession(
      fyo,
      session,
      body(((-ret.paid - 100) * c.k).toFixed(2))
    );
    const last = (await view(session)).batch as string;
    await decide(last);
    await posts(t, last, 'and the session ends');
  });

  test(`${c.country}: an approved session refused for another reason stays locked`, async (t) => {
    const first = await open();
    const source = await ring(first, SALES['partly in points']);
    await finish(t, first, 'the sale posts');
    const session = await open();
    const sale = await ring(session, {
      item: 'Plain Cup',
      points: 0,
      due: 200,
    });
    const ret = await oldReturn(session, source);
    const batch = await asBefore(async () => {
      const b = await close(session);
      await decide(b);
      return b;
    });
    // The posting stops at the ordinary sale, before it reaches the return.
    const own = Invoice.prototype.beforeSubmit;
    Invoice.prototype.beforeSubmit = async function (this: Invoice) {
      if (this.name === sale) throw new ValidationError('synthetic refusal');
      return await own.call(this);
    };
    const { result } = (await postUiBatch(fyo, batch, 'Dee').finally(() => {
      Invoice.prototype.beforeSubmit = own;
    })) as Any;
    t.equal(result.stoppedAt?.name, sale, 'stopped at the sale');
    for (const [what, name] of [
      ['the sale', sale],
      ['the return, not reached yet', ret.name],
    ])
      t.equal(
        (await discard(session, name))?.code,
        'SESSION_LOCKED',
        `${what}: still locked`
      );
    t.notOk(await lapseOf(fyo, batch), 'nothing lapsed');
    t.equal(await status(session), 'approved', 'still approved');
  });

  test(`${c.country}: a return drafted outside the till: no request, no approval`, async (t) => {
    await fyo.doc
      // The same receivable account as the member's.
      .getNewDoc('Party', {
        name: 'No Program',
        role: 'Customer',
        defaultAccount: (await fyo.getValue(
          'Party',
          'Member',
          'defaultAccount'
        )) as string,
      } as DocValueMap)
      .sync();
    const invoice = async (party: string, points: number) => {
      const doc = fyo.doc.getNewDoc(SI, {
        party,
        date: new Date(),
        items: [
          {
            item: 'Taxed Cup',
            quantity: 2,
            rate: fyo.pesa(100 * c.k),
            tax: 'T10',
          },
        ],
        ...(points
          ? { redeemLoyaltyPoints: true, loyaltyPoints: points * c.k }
          : {}),
      } as Any);
      await doc.sync();
      const name = doc.name as string;
      const { batch } = await tool('request_batch_approval', {
        documents: [{ schemaName: SI, name }],
      });
      await decide(batch.id);
      await tool('submit_batch', { batchId: batch.id });
      t.equal(await posted(name), 1, `${party}, ${points} points: posted`);
      const ret = await savedBefore(async () => {
        const made = (await (
          (await fyo.doc.getDoc(SI, name, {
            skipDocumentCache: true,
          })) as Invoice
        ).getReturnDoc())!;
        await made.set('returnReason', 'Sent back (synthetic)');
        await made.sync();
        return made;
      });
      return ret.name as string;
    };
    const decideOne = (
      id: string,
      decision: 'approve' | 'reject'
    ): Promise<unknown> =>
      decideApproval(
        fyo,
        id,
        {
          decision,
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'checked',
        } as Any,
        TOKEN
      );
    const counts = async () =>
      [
        (await raw('AgentApproval', { fields: ['name'] })).length,
        (await raw('AgentApprovalBatch', { fields: ['name'] })).length,
      ].join();

    const name = await invoice('Member', 10);
    t.notOk(
      'returnedPointsValue' in
        postingContent(
          await fyo.doc.getDoc(SI, name, { skipDocumentCache: true })
        ),
      'what it signs is as before the update'
    );
    const one = { schemaName: SI, name };
    const person = { draftedBy: 'Owner', reason: 'asked on the page' };
    const asks: [string, () => Promise<unknown>][] = [
      [
        'an agent, single',
        () => tool('request_approval', { ...one, action: 'submit' }),
      ],
      [
        'an agent, batch',
        () => tool('request_batch_approval', { documents: [one] }),
      ],
      [
        'the owner, single',
        () => requestFromUi(fyo, { ...person, ...one } as Any),
      ],
      [
        'the owner, batch',
        () => requestFromUi(fyo, { ...person, documents: [one] } as Any),
      ],
    ];
    const before = await counts();
    for (const [who, ask] of asks) {
      const r = await refusal(ask);
      t.ok(OLD_DRAFT.test(String(r?.message)), `${who}: ${String(r?.message)}`);
    }
    t.equal(await counts(), before, 'nothing was requested');
    const submit = await refusal(() => tool('submit_document', one));
    t.ok(submit, `nor submitted: ${String(submit?.message)}`);

    // Waiting since before the update.
    const { record } = (await asBefore(() =>
      requestApproval(fyo, {
        ...one,
        action: 'submit',
        agentId: 'tp179-agent',
        reason: 'before the update',
        key: key('request'),
      } as Any)
    )) as Any;
    const approve = await refusal(() => decideOne(record.id, 'approve'));
    t.ok(
      OLD_DRAFT.test(String(approve?.message)) &&
        /reject it/.test(String(approve?.message)),
      `a waiting approval can't be approved: ${String(approve?.message)}`
    );
    t.equal(
      await refusal(() => decideOne(record.id, 'reject')),
      null,
      'it can be rejected'
    );

    for (const party of ['Member', 'No Program']) {
      const fine = await invoice(party, 0);
      const r = (await tool('request_approval', {
        schemaName: SI,
        name: fine,
        action: 'submit',
      })) as Any;
      const id = (r.approval?.id ?? r.id ?? r.approvalId) as string;
      await decideOne(id, 'approve');
      await tool('submit_document', { schemaName: SI, name: fine });
      t.equal(
        await posted(fine),
        1,
        `${party}, no points used: returned as before`
      );
    }
  });

  closeTestFyo(fyo, `${__filename}-${c.country}`);
}

test('cleanup: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
