/**
 * #21, the till's routes and views end to end (lead team-250d18e0), in
 * process through the HTTP handlers:
 * - Vietnam (VND): open; a sale with a pricing rule and stock; a sale with a
 *   coupon and loyalty points, paid by bank; a sale discarded; a return of
 *   an earlier posted sale with its refund; the closing previewed and
 *   closed 1,000 short with 500,000 out to the bank; the batch approved by
 *   a Human (the UI decision route) and posted (the UI post route); the
 *   session posted and the tie equal.
 * - The same key: a parallel replay records one sale; another body under it
 *   is refused (IDEMPOTENCY_CONFLICT).
 * - Refusals mapped: SESSION_OPEN, PRICE_CHANGED, PAYMENT_MISMATCH,
 *   DIFFERENCE_CHANGED, SESSION_NOT_FOUND.
 * - The wall: discard_draft and update_draft_invoice refuse a session
 *   document; the draft tools take no tillSession; agents read sessions.
 * - United States: a split-tender sale refused at the closing request
 *   (PAYMENT_REFUSED, until core-dev-2's r12), discarded; closed 2.00 over;
 *   approved, posted, the tie equal.
 * All names and figures are made up (rule 9).
 */
import { readFileSync } from 'fs';
import { Fyo } from 'fyo';
import Observable from 'fyo/utils/observable';
import { join } from 'path';
import { Doc } from 'fyo/model/doc';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { aYearFromToday, getTestFyo, testToday } from 'tests/helpers';
import { toCalendarDate } from 'utils/dates';
import { decideBatch } from '../batches';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleTillRequest } from '../till/tillHttp';
import { priceSale, TILL_CODES } from '../till/tillWrites';
import { handleViewRequest, ViewRoute } from '../viewHttp';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-till-routes-0001';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const day = (d: string) => new Date(`${d}T00:00:00`);
/**
 * #57 (lead r37): a day `n` days before today, as the core reads today (the
 * local calendar date). The till sells today, so its stock and earlier sales
 * are dated just before it, whatever today is (a fixed November date was in
 * the future under a pinned clock before November).
 */
const daysAgo = (n: number): string => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return toCalendarDate(d) as string;
};
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };

function harness(fyo: Fyo) {
  const read = async (tool: string, input: Record<string, unknown> = {}) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `till-routes-${tool}-${++seq}`,
      agentId: 'till-agent',
      reason: 'till routes test',
      ...input,
    });
  async function fails(tool: string, input: Record<string, unknown>) {
    try {
      await write(tool, input);
    } catch (err) {
      if (err instanceof AgentToolError) return err as Any;
      throw err;
    }
    throw new Error(`${tool} unexpectedly succeeded`);
  }
  const till = (parts: string[], body: Record<string, unknown>) =>
    handleTillRequest(
      { method: 'POST', parts, body, headers: auth },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const key = () => `till-key-${++seq}-abcdefgh`;
  const view = (
    route: ViewRoute,
    query: Record<string, string> = {},
    params: Record<string, string> = {}
  ) =>
    handleViewRequest(
      { method: 'GET', route, params, query, headers: auth },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const decide = (
    id: string,
    approverKind: 'human' | 'delegate',
    who: string,
    decision: 'approve' | 'reject' = 'approve'
  ) =>
    handleApprovalsRequest(
      {
        method: 'POST',
        id,
        action: 'decide',
        body: { decision, approverId: who, approverKind, reason: 'counted' },
        headers: auth,
      },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const postBatch = (id: string, who: string) =>
    handleApprovalsRequest(
      {
        method: 'POST',
        id,
        action: 'post',
        body: { postedBy: who },
        headers: auth,
      },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  /** Posts drafts through an agent batch (the books before the till). */
  const postAgent = async (docs: Doc[]) => {
    const req = await write('request_batch_approval', {
      documents: docs.map((d) => ({ schemaName: d.schemaName, name: d.name })),
    });
    await decideBatch(
      fyo,
      req.batch.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'ok',
      },
      APPROVER_TOKEN
    );
    const out = await write('submit_batch', { batchId: req.batch.id });
    if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
  };
  return { read, write, fails, till, key, view, decide, postBatch, postAgent };
}

/* ------------------------------------------------------------------ */
/* Vietnam                                                             */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  setupVnTestFyo(fyo, `${__filename}-VN`, { fiscalYear: 2026 });
  const h = harness(fyo);
  const n: Record<string, string> = {};
  const PLACE = 'Quầy Hai';
  const CUSTOMER = 'Khách Quầy';

  test('VN: masters; an earlier sale posted (for the return)', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    n.cash = accountName('1111');
    n.bank = accountName('1121-02');
    await fyo.doc.getNewDoc('Location', { name: PLACE }).sync();
    await fyo.db.update('POSSettings', { inventory: PLACE });
    await fyo.singles.POSSettings!.load();
    const bankMethod = await fyo.doc.getDoc('PaymentMethod', 'Bank');
    await bankMethod.setAndSync('account', n.bank);
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Trà Quầy',
        rate: fyo.pesa(30000),
        for: 'Both',
        trackItem: true,
        incomeAccount: accountName('5111'),
      })
      .sync();
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Bánh Quầy',
        rate: fyo.pesa(20000),
        for: 'Both',
        incomeAccount: accountName('5111'),
      })
      .sync();
    await h.write('update_accounting_settings', {
      enablePricingRule: true,
      enableCouponCode: true,
      enableDiscounting: true,
      discountAccount: accountName('6421'),
    });
    await h.write('create_pricing_rule', {
      title: 'Trà Quầy 10% off',
      items: [{ item: 'Trà Quầy' }],
      discount: { kind: 'percentage', value: '10' },
    });
    const coupon = await h.write('create_pricing_rule', {
      title: 'Bánh Quầy at 15,000 with a coupon',
      items: [{ item: 'Bánh Quầy' }],
      discount: { kind: 'rate', value: '15000' },
      couponOnly: true,
    });
    await h.write('create_coupon_code', {
      code: 'QUAY15',
      name: 'Quầy 15',
      pricingRule: coupon.name,
      validFrom: '2026-01-01',
      // #57: running today (a till sale is dated today), whatever today is.
      validTo: aYearFromToday(),
      maximumUse: 3,
    });
    const lp = fyo.doc.getNewDoc('LoyaltyProgram', {
      name: 'Điểm Quầy',
      isEnabled: true,
      fromDate: day('2026-01-01'),
      toDate: day(aYearFromToday()),
      conversionFactor: 1,
      expenseAccount: accountName('6421'),
    });
    await lp.append('collectionRules', {
      tierName: 'Bạc',
      collectionFactor: 0.05,
      minimumTotalSpent: 1,
    });
    await lp.sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: CUSTOMER,
        role: 'Customer',
        defaultAccount: accountName('131'),
      })
      .sync();
    await (
      await fyo.doc.getDoc('Party', CUSTOMER)
    ).setAndSync('loyaltyProgram', 'Điểm Quầy');
    const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: CUSTOMER,
      date: day(daysAgo(5)),
    });
    await pr.append('items', {
      item: 'Trà Quầy',
      location: PLACE,
      quantity: 10,
      rate: fyo.pesa(12000),
    });
    await pr.sync();
    await h.postAgent([pr]);
    const e = fyo.doc.getNewDoc('SalesInvoice', {
      party: CUSTOMER,
      date: day(daysAgo(4)),
    });
    await e.append('items', {
      item: 'Trà Quầy',
      quantity: 2,
      rate: fyo.pesa(30000),
    });
    await e.sync();
    const eShp = fyo.doc.getNewDoc('Shipment', {
      party: CUSTOMER,
      date: day(daysAgo(4)),
      backReference: e.name,
    });
    await eShp.append('items', {
      item: 'Trà Quầy',
      location: PLACE,
      quantity: 2,
      rate: fyo.pesa(30000),
    });
    await eShp.sync();
    const ePay = fyo.doc.getNewDoc('Payment', {
      party: CUSTOMER,
      date: day(daysAgo(4)),
      paymentType: 'Receive',
      paymentMethod: 'Cash',
      account: e.account as string,
      paymentAccount: n.cash,
      amount: fyo.pesa(54000),
    });
    await ePay.append('for', {
      referenceType: 'SalesInvoice',
      referenceName: e.name,
      amount: fyo.pesa(54000),
    });
    await ePay.sync();
    await h.postAgent([e, eShp, ePay]);
    n.earlier = e.name!;
    t.equal(
      (e.grandTotal as Any).float,
      54000,
      'the earlier sale: 2 × 30,000 less 10% = 54,000, paid in cash, posted'
    );
  });

  test('VN: the tills view; open (700,000 counted); a second open refused', async (t) => {
    const tills = await h.view('tills');
    const one = tills.payload.tills[0];
    t.deepEqual(
      [
        tills.status,
        one.name,
        one.cashAccount,
        one.location,
        one.openSession,
        one.methods.find((m: Any) => m.name === 'Bank')?.account,
      ],
      [200, null, n.cash, PLACE, null, n.bank],
      'one till (no POS profile: name null), cash 1111, its location, the bank method on 1121-02'
    );
    t.ok(
      one.denominations.length > 3,
      `denominations (${one.denominations.join(', ')})`
    );
    const opened = await h.till([], {
      idempotencyKey: h.key(),
      openedBy: 'Lan',
      openingCount: [
        { denomination: '500000', count: 1 },
        { denomination: '100000', count: 2 },
      ],
    });
    t.equal(opened.status, 200, `opened (${JSON.stringify(opened.payload)})`);
    n.session = opened.payload.session.name;
    t.deepEqual(
      [opened.payload.replayed, opened.payload.session.openingTotal],
      [false, '700000.00'],
      'the float: 700,000'
    );
    const again = await h.till([], {
      idempotencyKey: h.key(),
      openedBy: 'Lan',
      openingCount: [{ denomination: '100000', count: 1 }],
    });
    t.deepEqual(
      [again.status, again.payload.code],
      [409, 'SESSION_OPEN'],
      'a second session: 409 SESSION_OPEN'
    );
  });

  test('VN: sales: priced, then recorded; a parallel replay records one; another body is refused', async (t) => {
    const s = n.session;
    const priced = await h.till([s, 'price'], {
      customer: CUSTOMER,
      lines: [{ item: 'Trà Quầy', quantity: 3 }],
    });
    t.deepEqual(
      [
        priced.status,
        priced.payload.priced.grandTotal,
        priced.payload.priced.lines[0].rate,
      ],
      [200, '81000.00', '30000.00'],
      `priced: 3 × 30,000 less 10% = 81,000, nothing saved (${JSON.stringify(
        priced.payload.priced
      )})`
    );
    t.equal(
      (
        await fyo.db.getAllRaw('SalesInvoice', {
          fields: ['name'],
          filters: { tillSession: s },
        })
      ).length,
      0,
      'price saved nothing'
    );
    const body = {
      idempotencyKey: 'till-sale-s1-parallel',
      customer: CUSTOMER,
      draftedBy: 'Lan',
      lines: [{ item: 'Trà Quầy', quantity: 3 }],
      payments: [{ method: 'Cash', amount: '81000' }],
      cashTendered: '100000',
      expectedGrandTotal: '81000',
    };
    // Chromium resent a POST twice within ~15 ms: both at once.
    const [a, b] = await Promise.all([
      h.till([s, 'sales'], body),
      h.till([s, 'sales'], body),
    ]);
    t.deepEqual(
      [
        a.status,
        b.status,
        a.payload.sale.invoice === b.payload.sale.invoice,
        [a.payload.replayed, b.payload.replayed].sort(),
      ],
      [200, 200, true, [false, true]],
      'a parallel repeat: one recorded, the other replayed with the same answer'
    );
    n.s1 = a.payload.sale.invoice;
    n.s1Shipment = a.payload.sale.shipment;
    t.deepEqual(
      [
        a.payload.sale.change,
        a.payload.sale.receipt.grandTotal,
        a.payload.sale.receipt.change,
        a.payload.sale.receipt.pdf,
        Boolean(a.payload.sale.shipment),
      ],
      [
        '19000.00',
        '81000',
        '19000',
        `/api/view/till-receipt/${a.payload.sale.invoice}`,
        true,
      ],
      'change 19,000; the receipt (tools-dev model, VND minor unit) with the stored change, and its PDF link with no cashTendered (lead r64: the receipt reads the stored cash); a shipment for the stock line'
    );
    t.equal(
      (
        await fyo.db.getAllRaw('SalesInvoice', {
          fields: ['name'],
          filters: { tillSession: s },
        })
      ).length,
      1,
      'one invoice'
    );
    const items = await h.view('till-items', { search: 'quầy' });
    t.deepEqual(
      (items.payload.items as Any[]).map((x) => [
        x.item,
        x.stocked,
        x.available,
      ]),
      [
        ['Bánh Quầy', false, null],
        ['Trà Quầy', true, 5],
      ],
      'till-items: 10 received − 2 sold earlier − 3 in this session (not yet posted) = 5 available'
    );
    const other = await h.till([s, 'sales'], {
      ...body,
      lines: [{ item: 'Trà Quầy', quantity: 4 }],
    });
    t.deepEqual(
      [other.status, other.payload.code],
      [409, 'IDEMPOTENCY_CONFLICT'],
      'the same key, another body: 409 IDEMPOTENCY_CONFLICT'
    );

    const wrongTotal = await h.till([s, 'sales'], {
      idempotencyKey: h.key(),
      customer: CUSTOMER,
      draftedBy: 'Lan',
      lines: [{ item: 'Bánh Quầy', quantity: 1 }],
      payments: [{ method: 'Cash', amount: '19000' }],
      expectedGrandTotal: '19000',
    });
    t.deepEqual(
      [wrongTotal.status, wrongTotal.payload.code],
      [409, 'PRICE_CHANGED'],
      'the shown total differs: 409 PRICE_CHANGED'
    );
    const short = await h.till([s, 'sales'], {
      idempotencyKey: h.key(),
      customer: CUSTOMER,
      draftedBy: 'Lan',
      lines: [{ item: 'Bánh Quầy', quantity: 1 }],
      payments: [{ method: 'Cash', amount: '10000' }],
    });
    t.deepEqual(
      [short.status, short.payload.code],
      [400, 'PAYMENT_MISMATCH'],
      'payments short of the total: 400 PAYMENT_MISMATCH'
    );
    const before = (
      await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['name'],
        filters: { tillSession: s },
      })
    ).length;
    // An item that doesn't exist: the core named only the missing account.
    const ticket = (...names: string[]) => ({
      customer: CUSTOMER,
      lines: ['Bánh Quầy', ...names].map((item) => ({ item, quantity: 1 })),
    });
    for (const what of ['price', 'sales']) {
      const unknown = await h.till([s, what], {
        ...ticket('No such cake', 'No such tea', 'No such cake'),
        ...(what === 'sales'
          ? {
              idempotencyKey: h.key(),
              draftedBy: 'Lan',
              payments: [{ method: 'Cash', amount: '20000' }],
            }
          : {}),
      });
      t.deepEqual(
        [unknown.status, unknown.payload.code, unknown.payload.details?.items],
        [400, 'ITEM_UNKNOWN', ['No such cake', 'No such tea']],
        `${what}: 400 ITEM_UNKNOWN, each name once, not the item that exists`
      );
      t.equal(
        unknown.payload.error,
        'There are no items named "No such cake" and "No such tea". Check the spelling: they must be exactly as in the item list. Add one with create_item only if the owner says that it is new, with the account and tax they give. Nothing was recorded.',
        `${what}: the words`
      );
    }
    t.equal(
      (await h.till([s, 'price'], ticket('No such cake'))).payload.error,
      'There is no item named "No such cake". Check the spelling: it must be exactly as in the item list. Add it with create_item only if the owner says that it is new, with the account and tax they give. Nothing was recorded.',
      'one name'
    );
    const asked = await priceSale(fyo, s, ticket('No such cake'), {
      login: 'fay',
      fullName: 'Fay',
      till: null,
    } as Any).then(
      () => null,
      (e: Error) => e.message
    );
    t.equal(
      asked,
      'There is no item named "No such cake". Check the exact name, or ask the owner to add it. Nothing was recorded.',
      'a cashier is told to ask the owner'
    );
    const noCash = await h.till([s, 'sales'], {
      idempotencyKey: h.key(),
      customer: CUSTOMER,
      draftedBy: 'Lan',
      lines: [{ item: 'Bánh Quầy', quantity: 1 }],
      payments: [{ method: 'Bank', amount: '20000' }],
      cashTendered: '50000',
    });
    const tooLittle = await h.till([s, 'sales'], {
      idempotencyKey: h.key(),
      customer: CUSTOMER,
      draftedBy: 'Lan',
      lines: [{ item: 'Bánh Quầy', quantity: 1 }],
      payments: [{ method: 'Cash', amount: '20000' }],
      cashTendered: '10000',
    });
    t.deepEqual(
      [
        noCash.status,
        noCash.payload.details?.field,
        tooLittle.status,
        tooLittle.payload.details?.field,
        (
          await fyo.db.getAllRaw('SalesInvoice', {
            fields: ['name'],
            filters: { tillSession: s },
          })
        ).length,
      ],
      [400, 'cashTendered', 400, 'cashTendered', before],
      'cashTendered with no cash payment, or less than the cash paid: 400, nothing recorded'
    );

    const s2 = await h.till([s, 'sales'], {
      idempotencyKey: h.key(),
      customer: CUSTOMER,
      draftedBy: 'Lan',
      lines: [{ item: 'Bánh Quầy', quantity: 1 }],
      coupon: 'QUAY15',
      redeemLoyaltyPoints: 1000,
      payments: [{ method: 'Bank', amount: '14000' }],
      expectedGrandTotal: '14000',
    });
    t.deepEqual(
      [
        s2.status,
        s2.payload.sale?.receipt?.grandTotal,
        s2.payload.sale?.shipment,
      ],
      [200, '14000', null],
      `a coupon (15,000) and 1,000 points: 14,000 by bank, no shipment (${JSON.stringify(
        s2.payload
      ).slice(0, 300)})`
    );
    const s3 = await h.till([s, 'sales'], {
      idempotencyKey: h.key(),
      customer: CUSTOMER,
      draftedBy: 'Lan',
      lines: [{ item: 'Trà Quầy', quantity: 1 }],
      payments: [{ method: 'Cash', amount: '27000' }],
    });
    n.s3 = s3.payload.sale.invoice;
    const discarded = await h.till([s, 'sales', n.s3, 'discard'], {
      idempotencyKey: h.key(),
      discardedBy: 'Lan',
      reason: 'rung up twice',
    });
    t.deepEqual(
      [discarded.status, discarded.payload.sale.discarded.by],
      [200, 'Lan'],
      'a sale discarded, with who and why'
    );
  });

  test('VN: a return of the earlier posted sale, refunded in cash', async (t) => {
    const src = await h.view('till-return-source', {
      session: n.session,
      invoice: n.earlier,
    });
    t.deepEqual(
      [
        src.payload.source.posted,
        src.payload.source.sameSession,
        src.payload.source.lines[0].returnable,
      ],
      [true, false, 2],
      'the return source: posted, another session, 2 returnable'
    );
    const ret = await h.till([n.session, 'returns'], {
      idempotencyKey: h.key(),
      draftedBy: 'Lan',
      returnAgainst: n.earlier,
      lines: [{ item: 'Trà Quầy', quantity: 1 }],
      refundMethod: 'Cash',
    });
    t.deepEqual(
      [
        ret.status,
        ret.payload.sale?.receipt?.grandTotal,
        ret.payload.sale?.payments?.[0]?.amount,
        Boolean(ret.payload.sale?.shipment),
      ],
      [200, '-27000', '27000.00', true],
      `the return −27,000, refunded 27,000, the goods back (${JSON.stringify(
        ret.payload
      ).slice(0, 300)})`
    );
    t.equal(
      ret.payload.sale.creditedToAccount,
      '0.00',
      'all of it refunded (the sale was paid)'
    );
    const unposted = await h.till([n.session, 'returns'], {
      idempotencyKey: h.key(),
      draftedBy: 'Lan',
      returnAgainst: n.s1,
      lines: [{ item: 'Trà Quầy', quantity: 1 }],
      refundMethod: 'Cash',
    });
    t.deepEqual(
      [unposted.status, unposted.payload.code],
      [409, 'RETURN_SOURCE_NOT_POSTED'],
      "a return of this session's unposted sale: 409 RETURN_SOURCE_NOT_POSTED (discard it instead)"
    );
  });

  test('VN: the session view; agents read it; the wall', async (t) => {
    const v = await h.view('till-session', {}, { name: n.session });
    const sales = v.payload.session.sales as Any[];
    t.deepEqual(
      [
        v.status,
        sales.filter((x) => !x.discarded && !x.isReturn).length,
        sales.filter((x) => x.isReturn).length,
        sales.filter((x) => x.discarded).map((x) => x.discarded.reason),
        v.payload.session.expected.find((r: Any) => r.type === 'Cash').expected,
      ],
      [200, 2, 1, ['rung up twice'], '754000.00'],
      'two sales, one return, one discarded; expected cash 700,000 + 81,000 − 27,000'
    );
    const listed = await h.read('list_till_sessions', {});
    t.deepEqual(
      [
        listed.sessions[0].name,
        listed.sessions[0].status,
        listed.sessions[0].sales,
      ],
      [n.session, 'open', 2],
      'list_till_sessions (an agent, read-only)'
    );
    const wall = await h.fails('discard_draft', {
      schemaName: 'SalesInvoice',
      name: n.s1,
    });
    t.deepEqual(
      [wall.code, wall.details.reason, wall.details.tillSession],
      ['CONFLICT', 'TILL_SESSION_DOCUMENTS', n.session],
      'discard_draft refuses a session document'
    );
    const upd = await h.fails('update_draft_invoice', {
      schemaName: 'SalesInvoice',
      name: n.s1,
      party: CUSTOMER,
      date: testToday(),
      items: [{ item: 'Bánh Quầy', quantity: 1, rate: '20000', tax: null }],
    });
    t.equal(
      upd.details.reason,
      'TILL_SESSION_DOCUMENTS',
      'update_draft_invoice refuses it'
    );
    const shp = await h.fails('update_draft_stock_document', {
      schemaName: 'Shipment',
      name: n.s1Shipment,
      party: CUSTOMER,
      date: testToday(),
      items: [{ item: 'Trà Quầy', quantity: 1, location: PLACE }],
    });
    t.deepEqual(
      [shp.details.reason, shp.details.draftCode],
      ['TILL_SESSION_DOCUMENTS', 'DRAFT_IN_TILL_SESSION'],
      'update_draft_stock_document refuses its shipment'
    );
    const draft = await h.fails('create_draft_sales_invoice', {
      party: CUSTOMER,
      date: testToday(),
      tillSession: n.session,
      items: [{ item: 'Bánh Quầy', quantity: 1, rate: '20000', tax: null }],
    });
    t.ok(
      draft.code === 'VALIDATION_ERROR' &&
        /tillSession: unknown field/.test(draft.message),
      `the draft tools take no tillSession (${draft.message})`
    );
  });

  test('VN: close previewed, a changed difference refused, closed 1,000 short with 500,000 out; approved by a Human; posted; the tie', async (t) => {
    const count = [
      { denomination: '500000', count: 1 },
      { denomination: '100000', count: 2 },
      { denomination: '50000', count: 1 },
      { denomination: '1000', count: 3 },
    ];
    const cashOut = { account: n.bank, amount: '500000' };
    const preview = await h.till([n.session, 'close-preview'], {
      closingCount: count,
      cashOut,
    });
    t.deepEqual(
      [
        preview.status,
        preview.payload.preview?.difference,
        preview.payload.preview?.closingTotal,
      ],
      [200, '-1000.00', '753000.00'],
      `previewed: 753,000 counted, 1,000 short (${JSON.stringify(
        preview.payload
      ).slice(0, 300)})`
    );
    t.notOk(
      'sgUncoded' in preview.payload.preview,
      'no Singapore items-with-no-GST-code field outside Singapore (#120 SG6b-1)'
    );
    t.equal(
      (await h.view('till-session', {}, { name: n.session })).payload.session
        .status,
      'open',
      'the preview saved nothing'
    );
    const changed = await h.till([n.session, 'close'], {
      idempotencyKey: h.key(),
      closingCount: count,
      cashOut,
      closedBy: 'Lan',
      expectedDifference: '-2000',
    });
    t.deepEqual(
      [changed.status, changed.payload.code],
      [409, 'DIFFERENCE_CHANGED'],
      'a changed difference: 409, nothing recorded'
    );
    t.equal(
      (await h.view('till-session', {}, { name: n.session })).payload.session
        .status,
      'open',
      'still open (one transaction)'
    );
    const closed = await h.till([n.session, 'close'], {
      idempotencyKey: h.key(),
      closingCount: count,
      cashOut,
      closedBy: 'Lan',
      expectedDifference: '-1000',
    });
    t.equal(
      closed.status,
      200,
      `closed (${JSON.stringify(closed.payload).slice(0, 300)})`
    );
    const batch = closed.payload.batch.id;
    // A restart between the close and the approval: nothing cached.
    fyo.doc.docs = new Observable();
    const delegate = await h.decide(batch, 'delegate', 'delegate-1');
    t.equal(delegate.status, 403, 'a Delegate may not decide a till batch');
    const human = await h.decide(batch, 'human', 'Lan');
    t.equal(
      human.status,
      200,
      'after a restart: approved by a Human (self-approved, recorded)'
    );
    const posted = await h.postBatch(batch, 'Lan');
    t.equal(
      posted.status,
      200,
      `posted through the UI post route (${JSON.stringify(posted.payload).slice(
        0,
        200
      )})`
    );
    const v = await h.view('till-session', {}, { name: n.session });
    t.deepEqual(
      [
        v.payload.session.status,
        v.payload.session.tie?.ties,
        v.payload.session.difference,
      ],
      ['posted', true, '-1000.00'],
      'the session posted; the tie equal; the section as approved'
    );
    const late = await h.till([n.session, 'sales'], {
      idempotencyKey: h.key(),
      customer: CUSTOMER,
      draftedBy: 'Lan',
      lines: [{ item: 'Bánh Quầy', quantity: 1 }],
      payments: [{ method: 'Cash', amount: '20000' }],
    });
    t.deepEqual(
      [late.status, late.payload.code],
      [409, 'SESSION_NOT_OPEN'],
      `a sale on a posted session: 409 SESSION_NOT_OPEN (${late.payload.error})`
    );
  });

  test('VN: an unknown session', async (t) => {
    const r = await h.till(['TILL-9999', 'sales'], {
      idempotencyKey: h.key(),
      customer: CUSTOMER,
      draftedBy: 'Lan',
      lines: [{ item: 'Bánh Quầy', quantity: 1 }],
      payments: [{ method: 'Cash', amount: '20000' }],
    });
    t.deepEqual(
      [r.status, r.payload.code],
      [404, 'SESSION_NOT_FOUND'],
      '404 SESSION_NOT_FOUND'
    );
  });

  test('VN (verifier-2 r58): partly paid sales returned in parts refund only what was paid; no more than sold', async (t) => {
    // Two earlier sales, posted with partial payments on, then off again:
    // P1 4 × 20,000 = 80,000 paid 40,000; P2 4 × 20,000 = 80,000 paid 60,000.
    await fyo.singles.AccountingSettings!.setAndSync({
      enablePartialPayment: true,
    });
    const posted: Record<string, string> = {};
    for (const [label, paid] of [
      ['p1', 40000],
      ['p2', 60000],
    ] as [string, number][]) {
      const inv = fyo.doc.getNewDoc('SalesInvoice', {
        party: CUSTOMER,
        date: day(daysAgo(3)),
      });
      await inv.append('items', {
        item: 'Bánh Quầy',
        quantity: 4,
        rate: fyo.pesa(20000),
      });
      await inv.sync();
      const pay = fyo.doc.getNewDoc('Payment', {
        party: CUSTOMER,
        date: day(daysAgo(3)),
        paymentType: 'Receive',
        paymentMethod: 'Cash',
        account: inv.account as string,
        paymentAccount: n.cash,
        amount: fyo.pesa(paid),
      });
      await pay.append('for', {
        referenceType: 'SalesInvoice',
        referenceName: inv.name,
        amount: fyo.pesa(paid),
      });
      await pay.sync();
      await h.postAgent([inv, pay]);
      posted[label] = inv.name!;
    }
    await fyo.singles.AccountingSettings!.setAndSync({
      enablePartialPayment: false,
    });
    const opened = await h.till([], {
      idempotencyKey: h.key(),
      openedBy: 'Lan',
      openingCount: [{ denomination: '10000', count: 3 }],
    });
    const s2 = opened.payload.session.name;
    const back = (invoice: string, quantity: number) =>
      h.till([s2, 'returns'], {
        idempotencyKey: h.key(),
        draftedBy: 'Lan',
        returnAgainst: invoice,
        lines: [{ item: 'Bánh Quầy', quantity }],
        refundMethod: 'Cash',
      });
    const shape = (r: Any) => [
      r.status,
      (r.payload.sale?.payments ?? []).map((p: Any) => p.amount),
      r.payload.sale?.creditedToAccount,
    ];
    t.deepEqual(
      shape(await back(posted.p1, 2)),
      [200, [], '40000.00'],
      'P1, 2 back: it still owed 40,000, so all credited, nothing refunded'
    );
    t.deepEqual(
      shape(await back(posted.p1, 1)),
      [200, ['20000.00'], '0.00'],
      'P1, 1 more: nothing owed now, 20,000 refunded'
    );
    t.deepEqual(
      shape(await back(posted.p1, 1)),
      [200, ['20000.00'], '0.00'],
      'P1, the last: 20,000 refunded (40,000 in all = what was paid)'
    );
    const over = await back(posted.p1, 1);
    t.deepEqual(
      [over.status, over.payload.code, over.payload.details?.returnable],
      [409, 'RETURN_EXCEEDS_SOLD', 0],
      'P1, one more: nothing left to return, refused'
    );
    const p2 = await back(posted.p2, 2);
    t.deepEqual(
      shape(p2),
      [200, ['20000.00'], '20000.00'],
      'P2 (owes 20,000), 2 back (40,000): 20,000 credited, 20,000 refunded (as the core applies it at posting)'
    );
    // Was a KNOWN DEFECT (team/agent-dev/core-till-return-projection.md),
    // fixed by core-dev-2 r12: the request projects a draft return as
    // posting applies it. A refund changed outside the routes to 40,000 is
    // refused naming the 20,000 left; put back to 20,000 it requests.
    const refund = await fyo.doc.getDoc(
      'Payment',
      p2.payload.sale.payments[0].name
    );
    const setRefund = async (amount: number) => {
      await refund.set('amount', fyo.pesa(amount));
      await (refund.for as Any[])[0].set('amount', fyo.pesa(amount));
      await refund.sync();
    };
    await setRefund(40000);
    const refused = await h.till([s2, 'close-preview'], {
      closingCount: [],
      cashOut: null,
    });
    t.deepEqual(
      [
        refused.status,
        refused.payload.code,
        /20[.,]000/.test(String(refused.payload.error)),
      ],
      [409, 'PAYMENT_REFUSED', true],
      `a 40,000 refund refused at request, naming the 20,000 left (${String(
        refused.payload.error
      ).slice(0, 200)})`
    );
    await setRefund(20000);
    const preview = await h.till([s2, 'close-preview'], {
      closingCount: [],
      cashOut: null,
    });
    t.deepEqual(
      [
        preview.payload.preview?.expected?.[0]?.expected,
        preview.payload.preview?.warnings?.length,
      ],
      ['-30000.00', 1],
      `expected cash 30,000 − 60,000 refunded: a warning, not just a surplus (${preview.payload.preview?.warnings?.[0]})`
    );
    const closed = await h.till([s2, 'close'], {
      idempotencyKey: h.key(),
      closingCount: [],
      cashOut: null,
      closedBy: 'Lan',
    });
    t.equal(
      closed.status,
      200,
      `the core accepts the refunds at request (${JSON.stringify(
        closed.payload
      ).slice(0, 300)})`
    );
    t.equal(
      (await h.decide(closed.payload.batch.id, 'human', 'Lan')).status,
      200,
      'approved'
    );
    const p = await h.postBatch(closed.payload.batch.id, 'Lan');
    t.equal(
      p.status,
      200,
      `posted (${JSON.stringify(p.payload).slice(0, 300)})`
    );
    const v = await h.view('till-session', {}, { name: s2 });
    t.deepEqual(
      [v.payload.session.status, v.payload.session.tie?.ties],
      ['posted', true],
      'posted; the tie equal'
    );
    const owed = async (inv: string) =>
      ((await fyo.getValue('SalesInvoice', inv, 'outstandingAmount')) as Any)
        .float;
    t.deepEqual(
      [await owed(posted.p1), await owed(posted.p2)],
      [0, 0],
      'both owe nothing: P1 40,000 credited + 40,000 refunded (what was paid); P2 20,000 credited + 20,000 refunded'
    );
  });

  test('VN: a till write without a token is 401', async (t) => {
    const r = await handleTillRequest(
      {
        method: 'POST',
        parts: [],
        body: { idempotencyKey: h.key(), openedBy: 'X', openingCount: [] },
        headers: {},
      },
      { getFyo: () => fyo }
    );
    t.equal(r.status, 401, '401');
  });

  test('cleanup VN', async () => {
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* United States                                                       */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo);
  const n: Record<string, string> = {};

  test('US: setup; open (150.00); a cash sale and a split-tender sale', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Corner Till Two Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    const income = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType: 'Income', isGroup: false },
      })) as Any[]
    )[0].name;
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Corner Tea',
        rate: fyo.pesa(4.5),
        for: 'Both',
        incomeAccount: income,
      })
      .sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Walk-in Bo',
        role: 'Customer',
        defaultAccount: 'Debtors',
      })
      .sync();
    const bankAcc = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountType: 'Bank', isGroup: false },
      })) as Any[]
    )[0].name;
    n.bank = bankAcc;
    const bankMethod = await fyo.doc.getDoc('PaymentMethod', 'Bank');
    await bankMethod.setAndSync('account', bankAcc);
    // An earlier sale on account (unpaid), posted: its return refunds nothing.
    const onAccount = fyo.doc.getNewDoc('SalesInvoice', {
      party: 'Walk-in Bo',
      date: day(daysAgo(4)),
    });
    await onAccount.append('items', {
      item: 'Corner Tea',
      quantity: 2,
      rate: fyo.pesa(4.5),
    });
    await onAccount.sync();
    await h.postAgent([onAccount]);
    n.onAccount = onAccount.name!;
    // Another, 2 × 4.50 = 9.00, half paid (4.50): a return of both refunds 4.50.
    const half = fyo.doc.getNewDoc('SalesInvoice', {
      party: 'Walk-in Bo',
      date: day(daysAgo(3)),
    });
    await half.append('items', {
      item: 'Corner Tea',
      quantity: 2,
      rate: fyo.pesa(4.5),
    });
    await half.sync();
    const halfPay = fyo.doc.getNewDoc('Payment', {
      party: 'Walk-in Bo',
      date: day(daysAgo(3)),
      paymentType: 'Receive',
      paymentMethod: 'Cash',
      account: half.account as string,
      paymentAccount: 'Cash',
      amount: fyo.pesa(4.5),
    });
    await halfPay.append('for', {
      referenceType: 'SalesInvoice',
      referenceName: half.name,
      amount: fyo.pesa(4.5),
    });
    await halfPay.sync();
    await fyo.singles.AccountingSettings!.setAndSync({
      enablePartialPayment: true,
    });
    await h.postAgent([half, halfPay]);
    await fyo.singles.AccountingSettings!.setAndSync({
      enablePartialPayment: false,
    });
    n.half = half.name!;
    const opened = await h.till([], {
      idempotencyKey: h.key(),
      openedBy: 'Bo',
      openingCount: [
        { denomination: '50', count: 2 },
        { denomination: '10', count: 5 },
      ],
    });
    n.session = opened.payload.session.name;
    const cash = await h.till([n.session, 'sales'], {
      idempotencyKey: h.key(),
      customer: 'Walk-in Bo',
      draftedBy: 'Bo',
      lines: [{ item: 'Corner Tea', quantity: 2 }],
      payments: [{ method: 'Cash', amount: '9.00' }],
      expectedGrandTotal: '9.00',
    });
    const split = await h.till([n.session, 'sales'], {
      idempotencyKey: h.key(),
      customer: 'Walk-in Bo',
      draftedBy: 'Bo',
      lines: [{ item: 'Corner Tea', quantity: 4 }],
      payments: [
        { method: 'Cash', amount: '10.00' },
        { method: 'Bank', amount: '8.00' },
      ],
      expectedGrandTotal: '18.00',
    });
    n.split = split.payload.sale?.invoice;
    const ret = await h.till([n.session, 'returns'], {
      idempotencyKey: h.key(),
      draftedBy: 'Bo',
      returnAgainst: n.onAccount,
      lines: [{ item: 'Corner Tea', quantity: 1 }],
      refundMethod: 'Cash',
    });
    t.deepEqual(
      [
        ret.status,
        ret.payload.sale?.payments,
        ret.payload.sale?.creditedToAccount,
      ],
      [200, [], '4.50'],
      `a return of an unpaid sale: no cash back, 4.50 off what Bo owes (${JSON.stringify(
        ret.payload
      ).slice(0, 200)})`
    );
    const halfRet = await h.till([n.session, 'returns'], {
      idempotencyKey: h.key(),
      draftedBy: 'Bo',
      returnAgainst: n.half,
      lines: [{ item: 'Corner Tea', quantity: 2 }],
      refundMethod: 'Bank',
    });
    t.deepEqual(
      [
        halfRet.status,
        (halfRet.payload.sale?.payments ?? []).map((p: Any) => [
          p.method,
          p.amount,
        ]),
        halfRet.payload.sale?.creditedToAccount,
      ],
      [200, [['Bank', '4.50']], '4.50'],
      `a return of a half-paid sale: 4.50 back by bank, 4.50 off what Bo owes (${JSON.stringify(
        halfRet.payload
      ).slice(0, 200)})`
    );
    t.deepEqual(
      [cash.status, split.status, split.payload.sale?.payments?.length],
      [200, 200, 2],
      `a cash sale; a split-tender sale with two payments (${JSON.stringify(
        split.payload
      ).slice(0, 200)})`
    );
  });

  // The cache a fresh process starts with (a restart): nothing loaded.
  const restart = () => {
    fyo.doc.docs = new Observable();
  };

  test('US: the split tender requested (core-dev-2 r12); closed 2.00 over; rejected, re-requested; a restart; approved by a Human; posted; settled; the tie', async (t) => {
    // Expected cash: 150.00 + 9.00 + 10.00 (the split's cash) = 169.00;
    // counted 171.00: 2.00 over.
    const count = [
      { denomination: '50', count: 3 },
      { denomination: '10', count: 2 },
      { denomination: '1', count: 1 },
    ];
    const closed = await h.till([n.session, 'close'], {
      idempotencyKey: h.key(),
      closingCount: count,
      cashOut: null,
      closedBy: 'Bo',
      expectedDifference: '2.00',
    });
    t.equal(
      closed.status,
      200,
      `the split (cash 10.00 + bank 8.00) requested with partial payments off; closed 2.00 over (${JSON.stringify(
        closed.payload
      ).slice(0, 300)})`
    );
    const first = closed.payload.batch.id;
    t.equal(
      (await h.decide(first, 'human', 'Bo', 'reject')).status,
      200,
      'the first request rejected'
    );
    const again = await h.till([n.session, 'close'], {
      idempotencyKey: h.key(),
      closingCount: count,
      cashOut: null,
      closedBy: 'Bo',
      expectedDifference: '2.00',
    });
    t.ok(
      again.status === 200 && again.payload.batch.id !== first,
      `re-requested with the same count: a new batch (${JSON.stringify(
        again.payload
      ).slice(0, 200)})`
    );
    const batch = again.payload.batch.id;
    restart();
    t.equal(
      (await h.decide(batch, 'human', 'Bo')).status,
      200,
      'after a restart: approved by a Human'
    );
    const posted = await h.postBatch(batch, 'Bo');
    t.equal(
      posted.status,
      200,
      `posted (${JSON.stringify(posted.payload).slice(0, 200)})`
    );
    t.equal(
      (
        (await fyo.getValue(
          'SalesInvoice',
          n.split,
          'outstandingAmount'
        )) as Any
      ).float,
      0,
      'the split sale settled by its two payments'
    );
    const v = await h.view('till-session', {}, { name: n.session });
    t.deepEqual(
      [
        v.payload.session.status,
        v.payload.session.tie?.ties,
        v.payload.session.difference,
      ],
      ['posted', true, '2.00'],
      'posted; the tie equal; 2.00 over'
    );
  });

  test('US: a second session: a payment changed outside the routes refused (PAYMENT_REFUSED); counted even; rejected; another count refused (COUNT_RECORDED); requested again; posted', async (t) => {
    const opened = await h.till([], {
      idempotencyKey: h.key(),
      openedBy: 'Bo',
      openingCount: [{ denomination: '50', count: 3 }],
    });
    t.equal(opened.status, 200, 'a second session (the first posted)');
    n.second = opened.payload.session.name;
    const sale = await h.till([n.second, 'sales'], {
      idempotencyKey: h.key(),
      customer: 'Walk-in Bo',
      draftedBy: 'Bo',
      lines: [{ item: 'Corner Tea', quantity: 2 }],
      payments: [{ method: 'Cash', amount: '9.00' }],
    });
    t.equal(sale.status, 200, 'a cash sale (9.00)');
    const count = [
      { denomination: '50', count: 3 },
      { denomination: '1', count: 9 },
    ];
    // The payment changed outside the routes (not something a page can do).
    const setPaid = async (amount: number) => {
      const pay = await fyo.doc.getDoc(
        'Payment',
        sale.payload.sale.payments[0].name
      );
      await pay.set('amount', fyo.pesa(amount));
      await (pay.for as Any[])[0].set('amount', fyo.pesa(amount));
      await pay.sync();
    };
    await setPaid(8);
    const short = await h.till([n.second, 'close'], {
      idempotencyKey: h.key(),
      closingCount: count,
      cashOut: null,
      closedBy: 'Bo',
    });
    t.deepEqual(
      [short.status, short.payload.code],
      [409, 'PAYMENT_REFUSED'],
      `a sale paid 8.00 of 9.00 with partial payments off: refused at the request (${String(
        short.payload.error
      ).slice(0, 160)})`
    );
    t.equal(
      (await h.view('till-session', {}, { name: n.second })).payload.session
        .status,
      'open',
      'nothing recorded'
    );
    await setPaid(9);
    const closed = await h.till([n.second, 'close'], {
      idempotencyKey: h.key(),
      closingCount: count,
      cashOut: null,
      closedBy: 'Bo',
      expectedDifference: '0',
    });
    t.deepEqual(
      [closed.status, closed.payload.closingEntry],
      [200, null],
      `counted even: no closing entry (${JSON.stringify(closed.payload).slice(
        0,
        300
      )})`
    );
    t.equal(
      (await h.decide(closed.payload.batch.id, 'human', 'Bo', 'reject')).status,
      200,
      'rejected'
    );
    const recount = await h.till([n.second, 'close'], {
      idempotencyKey: h.key(),
      closingCount: [{ denomination: '50', count: 3 }],
      cashOut: null,
      closedBy: 'Bo',
    });
    t.deepEqual(
      [recount.status, recount.payload.code],
      [409, 'COUNT_RECORDED'],
      'a re-request with another count: 409 COUNT_RECORDED (the count stands)'
    );
    const again = await h.till([n.second, 'close'], {
      idempotencyKey: h.key(),
      closingCount: count,
      cashOut: null,
      closedBy: 'Bo',
      expectedDifference: '0',
    });
    t.ok(
      again.status === 200 &&
        again.payload.batch.id !== closed.payload.batch.id,
      'the same count: requested again'
    );
    t.equal(
      (await h.decide(again.payload.batch.id, 'human', 'Bo')).status,
      200,
      'approved'
    );
    t.equal(
      (await h.postBatch(again.payload.batch.id, 'Bo')).status,
      200,
      'posted'
    );
  });

  test('US: an empty session (nothing sold, counted even) closes with nothing to post; then it refuses more; the next opens', async (t) => {
    const opened = await h.till([], {
      idempotencyKey: h.key(),
      openedBy: 'Bo',
      openingCount: [{ denomination: '50', count: 3 }],
    });
    const s3 = opened.payload.session.name;
    const preview = await h.till([s3, 'close-preview'], {
      closingCount: [{ denomination: '50', count: 3 }],
      cashOut: null,
    });
    t.deepEqual(
      [
        preview.status,
        preview.payload.preview?.closingTotal,
        preview.payload.preview?.difference,
        preview.payload.preview?.section,
      ],
      [200, '150.00', '0.00', null],
      'the preview: counted 150.00, difference 0.00, no batch section (verifier-2 r61 note 1)'
    );
    const wrong = await h.till([s3, 'close'], {
      idempotencyKey: h.key(),
      closingCount: [{ denomination: '50', count: 3 }],
      cashOut: null,
      closedBy: 'Bo',
      expectedDifference: '5.00',
    });
    t.deepEqual(
      [
        wrong.status,
        wrong.payload.code,
        (await h.view('till-session', {}, { name: s3 })).payload.session.status,
      ],
      [409, 'DIFFERENCE_CHANGED', 'open'],
      'an empty close still checks expectedDifference: 5.00 previewed, 0.00 now: refused, still open (verifier-2 r61)'
    );
    const closed = await h.till([s3, 'close'], {
      idempotencyKey: h.key(),
      closingCount: [{ denomination: '50', count: 3 }],
      cashOut: null,
      closedBy: 'Bo',
      expectedDifference: '0',
    });
    t.deepEqual(
      [
        closed.status,
        closed.payload.batch,
        closed.payload.session?.status,
        closed.payload.closed?.closingTotal,
        Boolean(closed.payload.closed?.auditRecord),
      ],
      [200, null, 'closed', '150.00', true],
      `closed, nothing to approve or post (${JSON.stringify(
        closed.payload.closed
      )})`
    );
    const v = await h.view('till-session', {}, { name: s3 });
    t.deepEqual(
      [
        v.payload.session.status,
        v.payload.session.tie?.ties,
        v.payload.session.batch,
      ],
      ['closed', true, null],
      'the view: closed, the tie equal, no batch'
    );
    const again = await h.till([s3, 'close'], {
      idempotencyKey: h.key(),
      closingCount: [{ denomination: '50', count: 3 }],
      cashOut: null,
      closedBy: 'Bo',
    });
    t.deepEqual(
      [again.status, again.payload.code],
      [409, 'SESSION_POSTED'],
      `closing it again: 409 SESSION_POSTED (${again.payload.error})`
    );
    const sale = await h.till([s3, 'sales'], {
      idempotencyKey: h.key(),
      customer: 'Walk-in Bo',
      draftedBy: 'Bo',
      lines: [{ item: 'Corner Tea', quantity: 1 }],
      payments: [{ method: 'Cash', amount: '4.50' }],
    });
    t.deepEqual(
      [sale.status, sale.payload.code],
      [409, 'SESSION_NOT_OPEN'],
      'a sale on it: 409 SESSION_NOT_OPEN'
    );
    const next = await h.till([], {
      idempotencyKey: h.key(),
      openedBy: 'Bo',
      openingCount: [{ denomination: '50', count: 3 }],
    });
    t.equal(next.status, 200, 'the till opens its next session');
  });

  // Was a KNOWN DEFECT (team/agent-dev/core-till-link-cycle.md), fixed by
  // core-dev-2 r12 (TillSession.closingEntry is Data). The cap stays as the
  // bound: a new Link cycle fails here instead of running out of memory.
  test('a session with a closing entry loads from an empty cache (at most 200 reads)', async (t) => {
    const loads = async (schemaName: string, name: string) => {
      restart();
      const get = fyo.db.get.bind(fyo.db);
      let calls = 0;
      (fyo.db as Any).get = async (...a: Any[]) => {
        if (++calls > 200)
          throw new Error(`db.get called ${calls} times: ${a[0]} ${a[1]}`);
        return get(...(a as [Any, Any]));
      };
      try {
        await fyo.doc.getDoc(schemaName, name);
        return `loaded in ${calls}`;
      } catch (e) {
        return (e as Error).message;
      } finally {
        (fyo.db as Any).get = get;
      }
    };
    const entry = (await h.view('till-session', {}, { name: n.session }))
      .payload.session.closingEntry as string;
    t.ok(entry, `the first session's closing entry: ${entry}`);
    for (const [schemaName, name] of [
      ['TillSession', n.session],
      ['JournalEntry', entry],
      ['SalesInvoice', n.split],
    ]) {
      const out = await loads(schemaName, name);
      t.ok(/^loaded in \d+$/.test(out), `${schemaName} ${name}: ${out}`);
    }
  });

  test('cleanup US', async () => {
    await fyo.close();
  });
}

test('every core till code is mapped to a page code', (t) => {
  const core = readFileSync(
    join(
      __dirname,
      '..',
      '..',
      'models',
      'inventory',
      'Point of Sale',
      'tillSessionCore.ts'
    ),
    'utf8'
  );
  const codes = [
    ...new Set(
      [...core.matchAll(/TillSessionError\(\s*'([A-Z_]+)'/g)].map((x) => x[1])
    ),
  ];
  t.ok(codes.length >= 17, `${codes.length} core codes`);
  t.deepEqual(
    codes.filter((c) => !TILL_CODES[c]),
    [],
    'none unmapped'
  );
  t.end();
});
