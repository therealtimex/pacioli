/**
 * Task lp1 (Refs issues 179, 180): an owner gets out of a session that holds a
 * return of a points sale from its page alone. The real page, mounted, on the
 * server's own routes: counted (rejected first), and approved and refused at
 * posting. A cashier gets no button, and the route refuses them. Synthetic
 * companies, US and Vietnam.
 */
import type { DocValueMap } from 'fyo/core/types';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import * as returnLimit from 'models/baseModels/Invoice/returnLimit';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import setupInstance from 'setup/setupInstance';
import path from 'path';
import test, { Test } from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { postUiBatch } from 'agent-tools/approverPost';
import { decideBatch, describeBatch, getBatch } from 'agent-tools/batches';
import { invokeAgentTool } from 'agent-tools/invoke';
import { handleTillRequest } from 'agent-tools/till/tillHttp';
import { handleViewRequest } from 'agent-tools/viewHttp';
import { approvalsPostingGate } from 'agent-tools/postingGate';
import { approvedEarlier } from 'agent-tools/tests/approvedEarlier';
import {
  requiresSecondApprover,
  setRequireSecondApprover,
} from 'agent-tools/selfApproval';
import {
  closeSession,
  recordReturn,
  recordSale,
  tillError,
} from 'agent-tools/till/tillWrites';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import { session as signedIn } from '../src/lib/session';
import { mountPage, settle, textOf, waitFor } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-till-page-179-0001';
const SI = 'SalesInvoice';
let seq = 0;
const key = (what: string) => `up179-${what}-${++seq}-abcdefgh`;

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
        agentId: 'up179-agent',
        reason: 'up179 test',
        ...input,
      })
    ).result as Any;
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
   * Issue 201: the till takes such returns now. One saved before that has
   * upstream's figures a return had, and no value for its points.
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
  const status = async (session: string) =>
    (
      await raw('TillSession', {
        fields: ['status'],
        filters: { name: session },
      })
    )[0].status as string;

  /** The server can't be read for the moment. */
  let down = false;
  /** The page, its api answered by the server's handlers on this company. */
  const pageOf = async (session: string) => {
    const headers = { authorization: `Bearer ${TOKEN}` };
    const ok = (r: { status: number; payload: Any }) => {
      if (r.status !== 200)
        throw new ApiError(
          r.status,
          r.payload.code,
          r.payload.error,
          r.payload.details
        );
      return r.payload;
    };
    const till = (parts: string[], sent: Any) =>
      handleTillRequest({ method: 'POST', parts, body: sent, headers } as Any, {
        getFyo: () => fyo,
      }).then(ok as Any);
    return await mountPage(
      path.resolve(__dirname, '../src/pages/TillSession.vue'),
      {
        props: { name: session },
        route: `/till-sessions/${session}`,
        mocks: {
          'lib/useApi': {
            token: () => TOKEN,
            handleError: String,
            api: {
              view: (_: string, route: string, query = {}) => {
                if (down) return Promise.reject(new Error('unreachable'));
                const [view, name] = route.split('/');
                return handleViewRequest(
                  {
                    method: 'GET',
                    route:
                      view === 'till-sessions' && name ? 'till-session' : view,
                    params: name ? { name: decodeURIComponent(name) } : {},
                    query,
                    headers,
                  } as Any,
                  { getFyo: () => fyo }
                ).then(ok as Any);
              },
              approvalSettings: async () => ({
                settings: {
                  requireSecondApprover: await requiresSecondApprover(fyo),
                },
              }),
              getBatchItems: async (_: string, id: string) => ({
                batch: await describeBatch(fyo, (await getBatch(fyo, id))!),
              }),
              till: {
                discard: (_: string, sess: string, invoice: string, b: Any) =>
                  till([sess, 'sales', invoice, 'discard'], b),
                close: (_: string, sess: string, b: Any) =>
                  till([sess, 'close'], b),
              },
            },
          },
        },
      }
    );
  };
  /** The till's page, read from the server; what it sends is refused. */
  const tillPageOf = async () =>
    await mountPage(path.resolve(__dirname, '../src/pages/Till.vue'), {
      route: '/till',
      mocks: {
        'lib/useApi': {
          token: () => TOKEN,
          handleError: (e: Error) => e.message,
          api: {
            view: async (_: string, route: string, query = {}) => {
              const [view, name] = route.split('/');
              const out = (await handleViewRequest(
                {
                  method: 'GET',
                  route:
                    view === 'till-sessions' && name ? 'till-session' : view,
                  params: name ? { name: decodeURIComponent(name) } : {},
                  query,
                  headers: { authorization: `Bearer ${TOKEN}` },
                } as Any,
                { getFyo: () => fyo }
              )) as Any;
              if (out.status !== 200) throw new Error(out.payload.error);
              return out.payload;
            },
            till: {
              returnSale: async () => {
                throw new ApiError(409, 'RETURN_OVER_SALE', 'x', {
                  returnAgainst: 'SINV-1',
                  gives: '100',
                  most: '50',
                });
              },
            },
          },
        },
      },
    });
  /** The batch's page, on the batch as the server describes it. */
  const batchPageOf = async (id: string) => {
    const read = async () => ({
      batch: await describeBatch(fyo, (await getBatch(fyo, id))!, {
        checkCurrent: true,
      }),
    });
    return await mountPage(
      path.resolve(__dirname, '../src/pages/BatchDetail.vue'),
      {
        props: { id },
        route: `/a/${id}`,
        mocks: {
          'lib/useApi': {
            token: () => TOKEN,
            handleError: String,
            api: {
              getBatch: read,
              getBatchItems: read,
              approvalSettings: async () => ({
                settings: {
                  requireSecondApprover: await requiresSecondApprover(fyo),
                  purchaseOrderApprovalAbove: null,
                },
              }),
              view: async () => ({ rows: [], actions: [] }),
              cashiers: async () => ({ cashiers: [] }),
              listInbox: async () => ({
                count: 0,
                total: 0,
                waitingCount: 0,
                offset: 0,
                limit: 1,
                requests: [],
              }),
              waitingCount: async () => 0,
            },
          },
          'lib/build': { checkBuild: async () => false },
        },
      }
    );
  };
  type Page = Awaited<ReturnType<typeof pageOf>>;
  const click = async (page: Page, id: string) => {
    const on = page.byTest(id)[0]?.props.onClick as unknown;
    for (const h of Array.isArray(on) ? on : [on])
      if (typeof h === 'function') (h as (e: unknown) => unknown)({});
    await settle(3);
  };
  const step = (page: Page) => textOf(page.byTest('till-held-step')[0]).trim();
  const words = (k: string, invoice: string) =>
    translate('en', `till.held.${k}`, { invoice });

  /** The notice's discard, with a reason, and sent. */
  const discardOn = async (page: Page) => {
    await click(page, 'till-held-discard');
    const reason = page.byTest('till-held-reason')[0];
    for (const h of [reason.props['onUpdate:modelValue'], reason.props.onInput])
      if (typeof h === 'function')
        (h as (v: unknown) => unknown)(
          h === reason.props.onInput
            ? { target: { value: 'It cannot post' } }
            : 'It cannot post'
        );
    await settle(2);
    await click(page, 'till-held-send');
  };

  for (const state of ['counted', 'approved'])
    test(`${c.country}: a ${state} session, from its page alone`, async (t) => {
      signedIn.role = 'approver';
      // The person who closed it. Someone else is in issue 182.
      signedIn.name = 'Dee';
      const first = await open();
      const source = await ring(first, SALES['partly in points']);
      await finish(t, first, 'the sale posts');
      const session = await open();
      await ring(session, { item: 'Plain Cup', points: 0, due: 200 });
      const ret = await oldReturn(session, source);
      const old = await asBefore(async () => {
        const b = await close(session);
        if (state === 'approved') await decide(b);
        return b;
      });

      const early = await pageOf(session);
      await waitFor(() => early.byTest('till-held-return').length > 0);
      t.deepEqual(
        [
          step(early),
          early.byTest('till-held-discard').length,
          early.byTest('till-session-again').length,
        ],
        [words(state === 'counted' ? 'reject' : 'post', ret.name), 0, 0],
        `first: ${step(early)}`
      );
      const link = early.byTest('till-held-batch');
      t.deepEqual(
        [link.length, textOf(link[0]).includes(old)],
        [1, true],
        'with the way to the batch'
      );
      early.unmount?.();
      const onBatch = await batchPageOf(old);
      await waitFor(() => onBatch.byTest('batch-held-return').length > 0);
      const held = textOf(onBatch.byTest('batch-held-return')[0]);
      t.ok(
        [ret.name, source, session].every((x) => held.includes(x)),
        `and the batch's page names it, and the session: ${held}`
      );
      t.equal(onBatch.byTest('batch-held-session').length, 1, 'with the way');
      t.equal(
        textOf(onBatch.byTest('batch-held-step')[0]).trim(),
        words(state === 'counted' ? 'inBatchReject' : 'inBatchPost', ret.name),
        'and the next step, on this page'
      );
      onBatch.unmount?.();

      if (state === 'counted')
        await decideBatch(
          fyo,
          old,
          {
            decision: 'reject',
            approverId: 'human-1',
            approverKind: 'human',
            reason: 'holds a return that cannot post',
          },
          TOKEN
        );
      else {
        await postUiBatch(fyo, old, 'Owner');
        const stopped = await batchPageOf(old);
        await waitFor(() => stopped.byTest('batch-held-step').length > 0);
        t.equal(
          textOf(stopped.byTest('batch-held-step')[0]).trim(),
          words('inBatchSession', ret.name),
          'stopped at it: the session is next'
        );
        stopped.unmount?.();
      }

      // A cashier: told to ask, and the route refuses them.
      signedIn.role = 'cashier';
      const theirs = await pageOf(session);
      await waitFor(() => theirs.byTest('till-held-return').length > 0);
      t.deepEqual(
        [step(theirs), theirs.byTest('till-held-discard').length],
        [words('askOwner', ret.name), 0],
        'a cashier is told to ask the owner'
      );
      theirs.unmount?.();
      signedIn.role = 'approver';

      const page = await pageOf(session);
      await waitFor(() => page.byTest('till-held-discard').length > 0);
      t.equal(step(page), words('discardAsk', ret.name), step(page));
      await settle(20);
      t.equal(
        page.byTest('till-session-again').length,
        0,
        'not asked for again while it holds the return'
      );
      await discardOn(page);
      await waitFor(() => page.byTest('till-session-again').length > 0);
      t.deepEqual(
        [
          page.byTest('till-held-return').length,
          page.byTest('till-session-again').length,
        ],
        [0, 1],
        'discarded: the notice goes, and the closing can be asked for again'
      );
      // The figures are still the old batch's: said, not "equals what was
      // expected" beside "it is short".
      const before = page.byTest('till-section-points-return').map(textOf);
      t.deepEqual(
        [
          page.byTest('till-section-difference').length,
          before.length,
          /still count/.test(before[0] ?? '') && before[0].includes(ret.name),
        ],
        [0, 1, true],
        `the old figures say they are old: ${String(before[0])}`
      );
      // Someone else is told that both made it, also once the sale has posted
      // and only the difference is left (the Human's decision, 12-17).
      signedIn.name = 'Sam';
      const other = await pageOf(session);
      await waitFor(() => other.byTest('till-session-again').length > 0);
      t.deepEqual(
        [
          other.byTest('till-session-asks-again').length,
          other.byTest('till-session-request-again').length,
        ],
        [1, 1],
        'what another person is offered'
      );
      other.unmount?.();
      signedIn.name = 'Dee';
      await waitFor(() => page.byTest('till-session-request-again').length > 0);
      await click(page, 'till-session-request-again');
      await waitFor(() => page.byTest('till-session-asked').length > 0);
      t.deepEqual(
        page.byTest('till-session-ask-error').map((n) => textOf(n).trim()),
        [],
        'asking again is not refused'
      );
      t.equal(await status(session), 'closingRequested', 'asked for again');
      const line = textOf(page.byTest('till-section-points-return')[0]);
      for (const part of [ret.name, source])
        t.ok(line.includes(part), `the summary names ${part}: ${line}`);
      t.deepEqual(
        [
          /still count/.test(line),
          page.byTest('till-section-difference').length,
        ],
        [false, 1],
        'asked again: the new figures, and how the count stands'
      );
      t.ok(/cash is short by/.test(line), 'by how much the cash is short');
      page.unmount?.();

      const [{ batch }] = await raw('TillSession', {
        fields: ['batch'],
        filters: { name: session },
      });
      t.notEqual(batch, old, 'a new batch');
      await decide(batch as string);
      await posts(t, batch as string, 'approved, it posts');
      t.equal(await status(session), 'posted', 'and the session ends');
    });

  test(`${c.country}: paid back by bank, and nothing is left`, async (t) => {
    signedIn.role = 'approver';
    signedIn.name = 'Sam';
    const bank = await fyo.doc.getDoc('PaymentMethod', 'Bank');
    if (!bank.account)
      await bank.setAndSync(
        'account',
        (
          await leaf({ accountType: 'Bank' })
        )[0]
      );
    const first = await open();
    const source = await ring(first, SALES['partly in points']);
    await finish(t, first, 'the sale posts');
    const session = await open();
    const ret = await oldReturn(session, source, 'Bank');
    const old = await asBefore(async () => {
      const b = await close(session);
      await decide(b);
      return b;
    });
    await postUiBatch(fyo, old, 'Owner');
    const page = await pageOf(session);
    await waitFor(() => page.byTest('till-held-discard').length > 0);
    t.equal(
      page.byTest('till-session-asks-next').length,
      0,
      'Sam is not told that only Dee can go on'
    );
    await click(page, 'till-held-discard');
    const outside = textOf(page.byTest('till-held-outside')[0]);
    t.ok(/by Bank/.test(outside), `before it is discarded: ${outside}`);
    await discardOn(page);
    await waitFor(() => page.byTest('till-session-again').length > 0);
    const says = () => page.byTest('till-outside-books').map(textOf);
    t.deepEqual(
      [says().length, /by Bank/.test(says()[0] ?? '')],
      [1, true],
      `said once: ${String(says()[0])}`
    );
    const ask = textOf(page.byTest('till-session-again')[0]);
    for (const k of ['nothingLeft', 'finish'])
      t.ok(ask.includes(translate('en', `till.session.${k}`)), k);
    await click(page, 'till-session-request-again');
    await waitFor(() => page.byTest('till-session-closed-empty').length > 0);
    t.equal(await status(session), 'closed', 'finished');
    t.ok(
      /nothing was left/.test(
        textOf(page.byTest('till-session-closed-empty')[0])
      ),
      textOf(page.byTest('till-session-closed-empty')[0])
    );
    t.equal(says().length, 1, 'and it still says what left the bank');
    t.doesNotMatch(
      says()[0],
      /make the return again|Hand over/i,
      'a points return is not made again: its own words (issue 192)'
    );
    const figures = textOf(page.byTest('till-section-points-return')[0]);
    t.notOk(/short/.test(figures), `no cash is short: ${figures}`);
    page.unmount?.();
    t.notOk(
      (
        await raw('AccountingLedgerEntry', {
          fields: ['name'],
          filters: { referenceName: ret.name },
        })
      ).length,
      'the return never posted'
    );
  });

  test(`${c.country}: gave back too much, discarded: made again once, hand over nothing (issue 192)`, async (t) => {
    signedIn.role = 'approver';
    signedIn.name = 'Dee';
    const first = await open();
    const half = { item: 'Plain Cup', points: 0, due: 100, percent: 50 };
    const sales = [await ring(first, half), await ring(first, half)];
    await finish(t, first, 'the sales post');
    /** As v0.4.19 to v0.4.25: the line's discount lost, and no check. */
    const asOld = async <T>(call: () => Promise<T>): Promise<T> => {
      const model = Invoice.prototype as Any;
      const { getReturnTakes, getReturnDoc } = model;
      model.getReturnTakes = async () => [[]];
      model.getReturnDoc = async function () {
        const doc = await getReturnDoc.call(this);
        for (const item of doc.items) await item.set('itemDiscountPercent', 0);
        return doc;
      };
      try {
        return await call();
      } finally {
        Object.assign(model, { getReturnTakes, getReturnDoc });
      }
    };
    const session = await open();
    const back = async (source: string, refundMethod: string) => {
      const { sale } = (await recordReturn(fyo, session, {
        idempotencyKey: key('return'),
        draftedBy: 'Dee',
        returnAgainst: source,
        lines: [{ item: 'Plain Cup', quantity: 1 }],
        refundMethod,
      })) as Any;
      if (refundMethod === 'Cash')
        cash -= Number(sale.payments[0].amount) / c.k;
      return sale.invoice as string;
    };
    const right = await back(sales[0], 'Cash');
    const [inCash, byBank] = await asOld(async () => [
      await back(sales[1], 'Cash'),
      await back(sales[0], 'Bank'),
    ]);
    const old = await asOld(async () => {
      const b = await close(session);
      await decide(b);
      return b;
    });
    await postUiBatch(fyo, old, 'Owner');

    /** What the session's page says, opened in each language. */
    const said = async (state: string) => {
      for (const [lang, again, nothing] of [
        ['en', /If it hasn’t been made again yet/g, /Hand over nothing/g],
        ['vi', /Nếu chưa lập lại/g, /Đừng đưa thêm tiền/g],
        ['pl', /nie zrobiono ponownie/g, /Nic nie wypłacaj/g],
      ] as [typeof signedIn.lang, RegExp, RegExp][]) {
        const was = signedIn.lang;
        signedIn.lang = lang;
        const page = await pageOf(session);
        await waitFor(() => page.byTest('till-outside-books').length > 0);
        const notices = page.byTest('till-outside-books').map(textOf);
        const words = notices[0] ?? '';
        t.deepEqual(
          [
            notices.length,
            words.match(again)?.length,
            words.match(nothing)?.length,
          ],
          [1, 2, 2],
          `${state}, ${lang}: each step, once: ${words}`
        );
        t.deepEqual(
          [inCash, byBank, right].map((name) => words.includes(name)),
          [true, true, false],
          'the one in cash, the one by bank, and not the right one'
        );
        page.unmount?.();
        signedIn.lang = was;
      }
    };
    const page = await pageOf(session);
    for (const left of [1, 0]) {
      await waitFor(() => page.byTest('till-held-discard').length > 0);
      await click(page, 'till-held-discard');
      await discardOn(page);
      await waitFor(() => page.byTest('till-held-return').length === left);
    }
    await waitFor(() => page.byTest('till-session-again').length > 0);
    await said('it needs a new request');
    await click(page, 'till-session-request-again');
    await waitFor(() => page.byTest('till-session-asked').length > 0);
    page.unmount?.();
    await said('it awaits approval');
    const [{ batch }] = await raw('TillSession', {
      fields: ['batch'],
      filters: { name: session },
    });
    await decide(batch);
    await posts(t, batch, 'the rest posts');
    t.equal(await status(session), 'posted', 'the session has ended');
    await said('it is posted');

    // Made again, as the page says: it no longer asks for it.
    const later = await open();
    for (const [source, refundMethod] of [
      [sales[1], 'Cash'],
      [sales[0], 'Bank'],
    ])
      await recordReturn(fyo, later, {
        idempotencyKey: key('return'),
        draftedBy: 'Dee',
        returnAgainst: source,
        lines: [{ item: 'Plain Cup', quantity: 1 }],
        refundMethod,
      });
    const end = await pageOf(session);
    await waitFor(() => end.byTest('till-outside-books').length > 0);
    const rest = end.byTest('till-outside-books').map(textOf).join(' | ');
    t.doesNotMatch(rest, /again yet|Hand over/, `nothing to repeat: ${rest}`);
    t.deepEqual(
      [/paid back in cash/.test(rest), /paid back by Bank/.test(rest)],
      [false, true],
      'in cash nothing is left to do; by bank, what is left to record'
    );
    t.deepEqual(
      end.byTest('till-outside-again').map((n) => textOf(n).trim().length > 20),
      [true],
      'one line says by which the cash one was made again'
    );
    t.match(
      rest,
      /It was made again as SINV-\S+\. If the other/,
      'and by which'
    );
    end.unmount?.();

    // S3-1: the till's refusal is brought into view and focused.
    const doc = (globalThis as Any).document;
    const find = doc.getElementById;
    const bare = !('window' in globalThis);
    if (bare)
      (globalThis as Any).window = {
        ...globalThis,
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        matchMedia: () => ({ matches: false }),
      };
    const seen: string[] = [];
    doc.getElementById = (id: string) =>
      id === 'till-return-error' || id === 'till-return-lookup-error'
        ? {
            focus: () => seen.push(`focus ${id}`),
            scrollIntoView: () => seen.push(`scroll ${id}`),
          }
        : null;
    try {
      const at = await tillPageOf();
      await waitFor(() => at.byTest('till-return-invoice').length > 0);
      const type = (id: string, value: string) => {
        const { props } = at.byTest(id)[0];
        for (const h of [props['onUpdate:modelValue'], props.onInput])
          if (typeof h === 'function')
            (h as (v: unknown) => unknown)(
              h === props.onInput ? { target: { value } } : value
            );
        return settle(2);
      };
      /** The form that holds `id`, sent. */
      const send = (id: string) => {
        let n = at.byTest(id)[0] as Any;
        while (n && n.tag !== 'form') n = n.parent;
        (n.props.onSubmit as (e: unknown) => void)({
          preventDefault() {
            return undefined;
          },
        });
      };
      // Every return refusal (sweep 12-18): the lookup's too.
      await type('till-return-invoice', 'SINV-NO-SUCH-SALE');
      send('till-return-invoice');
      await waitFor(() => at.byTest('till-return-lookup-error').length > 0);
      await settle(3);
      t.deepEqual(
        seen.filter((s) => s.includes('till-return-lookup-error')),
        ['scroll till-return-lookup-error', 'focus till-return-lookup-error'],
        "a sale that can't be found: the refusal scrolled to and focused"
      );
      await type('till-return-invoice', sales[1]);
      send('till-return-invoice');
      await waitFor(() => at.byTest('till-return-qty').length > 0);
      await type('till-return-qty', '1');
      seen.length = 0;
      send('till-return-send');
      // Issue 464: every return is checked first, so it's refused there (the
      // refusal's focus: testTillReturnFocus201).
      await waitFor(() => at.byTest('till-return-check-error').length > 0);
      t.deepEqual(
        [
          at.byTest('till-return-check-error').length,
          at.byTest('till-return-figures').length,
        ],
        [1, 0],
        'a refused return: said at the check, with no figures to record'
      );
      at.unmount?.();
    } finally {
      doc.getElementById = find;
      if (bare) delete (globalThis as Any).window;
    }

    // Nothing was handed over again: the count is over by that return.
    const over = (await closeSession(
      fyo,
      later,
      body((50 * c.k).toFixed(2))
    )) as Any;
    await decide(over.batch.id);
    await posts(t, over.batch.id, 'made again, it posts: over by 50 in cash');
  });

  test(`${c.country}: discarded, and the page can't be read again (issue 182)`, async (t) => {
    signedIn.role = 'approver';
    signedIn.name = 'Dee';
    const first = await open();
    const source = await ring(first, SALES['partly in points']);
    await finish(t, first, 'the sale posts');
    const session = await open();
    const ret = await oldReturn(session, source);
    const page = await pageOf(session);
    await waitFor(() => page.byTest('till-held-discard').length > 0);
    down = true;
    await discardOn(page);
    await waitFor(() => page.byTest('till-held-discarded').length > 0);
    down = false;
    t.equal(
      textOf(page.byTest('till-held-discarded')[0]).trim(),
      translate('en', 'till.held.discarded', { invoice: ret.name }),
      'it says the return is gone'
    );
    t.notOk(await fyo.db.exists(SI, ret.name), 'and it is');
    page.unmount?.();

    // Counted short, with cash taken out: not "Finish the session".
    const safe = (await leaf({ accountType: 'Bank' }))[0];
    const sent = {
      ...body((-ret.paid * c.k).toFixed(2)),
      cashOut: { account: safe, amount: String(20 * c.k) },
    };
    const asked = ((await closeSession(fyo, session, sent)) as Any).batch
      .id as string;
    await decideBatch(
      fyo,
      asked,
      {
        decision: 'reject',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'look again',
      },
      TOKEN
    );
    const again = await pageOf(session);
    await waitFor(() => again.byTest('till-session-request-again').length > 0);
    t.equal(
      textOf(again.byTest('till-session-request-again')[0]).trim(),
      translate('en', 'till.session.requestAgain'),
      'asking again, not finishing'
    );
    await click(again, 'till-session-request-again');
    await waitFor(() => again.byTest('till-session-asked').length > 0);
    again.unmount?.();
    cash -= 20;
    const [{ batch }] = await raw('TillSession', {
      fields: ['batch'],
      filters: { name: session },
    });
    await decide(batch as string);
    await posts(t, batch as string, 'and it posts, the cash-out too');
  });

  test(`${c.country}: discarded already in another tab`, async (t) => {
    signedIn.role = 'approver';
    signedIn.name = 'Dee';
    const first = await open();
    const source = await ring(first, SALES['partly in points']);
    await finish(t, first, 'the sale posts');
    const session = await open();
    const ret = await oldReturn(session, source);
    const old = await asBefore(() => close(session));
    await decideBatch(
      fyo,
      old,
      {
        decision: 'reject',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'holds a return that cannot post',
      },
      TOKEN
    );
    const page = await pageOf(session);
    const tab = await pageOf(session);
    for (const p of [page, tab])
      await waitFor(() => p.byTest('till-held-discard').length > 0);
    await discardOn(tab);
    await waitFor(() => tab.byTest('till-session-again').length > 0);
    tab.unmount?.();
    await discardOn(page);
    await waitFor(() => page.byTest('till-session-again').length > 0);
    t.deepEqual(
      [
        page.byTest('till-held-return').length,
        page.byTest('till-held-error').length,
        page.byTest('till-session-request-again').length,
      ],
      [0, 0, 1],
      'the page reads it again and shows the next step'
    );
    page.unmount?.();
    const short = (-ret.paid * c.k).toFixed(2);
    const next = ((await closeSession(fyo, session, body(short))) as Any).batch
      .id as string;
    await decide(next);
    await posts(t, next, 'and it posts');
  });

  test(`${c.country}: two people ask: said before the button, and on the batch (issue 182)`, async (t) => {
    const second = (on: boolean) =>
      setRequireSecondApprover(fyo, {
        value: on,
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'the rule under test',
      });
    signedIn.role = 'approver';
    const session = await open();
    await ring(session, { item: 'Plain Cup', points: 0, due: 200 });
    cash -= 5;
    const first = (
      (await closeSession(fyo, session, body((-5 * c.k).toFixed(2)))) as Any
    ).batch.id as string;
    await decideBatch(
      fyo,
      first,
      {
        decision: 'reject',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'count it again',
      },
      TOKEN
    );
    for (const [name, told, on] of [
      [' dee ', false, true],
      ['Owner', true, true],
      ['Owner', true, false],
    ] as const) {
      await second(on);
      signedIn.name = name;
      const page = await pageOf(session);
      await waitFor(() => page.byTest('till-session-again').length > 0);
      await settle(5);
      const said = page.byTest('till-session-asks-again');
      t.deepEqual(
        [
          said.map((n) => textOf(n).trim()),
          page.byTest('till-session-request-again').length,
        ],
        [
          told
            ? [
                [
                  'till.session.asksAgain',
                  ...(on ? ['till.session.asksAgainSecond'] : []),
                ]
                  .map((k) => translate('en', k as Any, { name: 'Dee' }))
                  // Issue 199: two paragraphs, the outcome alone in bold.
                  .join(''),
              ]
            : [],
          1,
        ],
        told ? 'anyone else reads that both made it' : 'Dee just asks'
      );
      if (told && !on) {
        await click(page, 'till-session-request-again');
        await waitFor(() => page.byTest('till-session-asked').length > 0);
      }
      page.unmount?.();
    }
    const next = (
      await raw('TillSession', {
        fields: ['batch'],
        filters: { name: session },
      })
    )[0].batch as string;
    t.notEqual(next, first, 'Owner asked');

    // The batch's page: both named, and each told before they decide.
    for (const on of [true, false]) {
      await second(on);
      for (const [name, note] of [
        ['Dee', on ? 'second' : 'self'],
        ['Owner', on ? 'second' : 'self'],
        ['Third', null],
      ] as const) {
        signedIn.name = name;
        const page = await batchPageOf(next);
        await waitFor(() => page.byTest('drafted-by').length > 0);
        await settle(5);
        t.deepEqual(
          [
            textOf(page.byTest('drafted-by')[0]).trim(),
            page.byTest('own-note').map((n) => textOf(n).trim()),
            page.byTest('own-note-way-out').length,
            textOf(page.byTest('asked-again-by')[0]).includes(
              translate('en', 'own.twoMakers')
            ),
          ],
          [
            translate('en', 'own.draftedAtTillByTwo', {
              name: 'Dee',
              second: 'Owner',
            }),
            note
              ? [
                  translate('en', `own.note.${note}`, { name: 'Dee' }) +
                    (on
                      ? translate('en', 'own.note.twoWayOut', {
                          name: 'Dee',
                          second: 'Owner',
                        })
                      : ''),
                ]
              : [],
            note && on ? 1 : 0,
            true,
          ],
          `${name}, a second approver ${on ? 'required' : 'not required'}`
        );
        page.unmount?.();
      }
    }
    // Owner approves it, as the one of the two who did.
    await decideBatch(
      fyo,
      next,
      {
        decision: 'approve',
        approverId: 'Owner',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
    const done = await batchPageOf(next);
    await waitFor(() => done.byTest('decision-self-text').length > 0);
    t.ok(
      textOf(done.byTest('decision-self-text')[0]).includes('Owner'),
      'the record names who approved it'
    );
    done.unmount?.();
    await posts(t, next, 'and it posts');
  });

  closeTestFyo(fyo, `${__filename}-${c.country}`);
}

test('cleanup: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
