/**
 * Pacioli (#21, lead core2-task r11 part B, acceptance): a till session
 * end to end through the core functions, Vietnam (VND, short, with a cash
 * out) and United States (USD, over, with a cash out):
 *
 * open with a float difference → sales (a pricing rule, a coupon, a
 * loyalty redemption, stocked items) → a discarded same-session sale → a
 * return of an earlier posted sale → the closing count and the closing
 * entry → the batch requested (batch-3: the till header signed) with its
 * till section from the snapshots → refusals → approved by a Human → posted
 * in order → the tie equal.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { redeemableLoyaltyPoints } from 'models/helpers';
import { tillSessionTie } from 'models/inventory/Point of Sale/tillSection';
import {
  discardTillSale,
  draftTillClosingEntry,
  openTillSession,
  openingOf,
  recordClosingCount,
  tillBatchSettles,
} from 'models/inventory/Point of Sale/tillSessionCore';
import Observable from 'fyo/utils/observable';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { postUiBatch } from '../approverPost';
import {
  batchSignatureValid,
  decideBatch,
  describeBatch,
  getBatch,
  getBatchItems,
  requestBatchApproval,
  requestTillSessionBatch as requestOrClose,
} from '../batches';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { toCalendarDate } from 'utils/dates';
import { withDbTransaction } from 'models/dbTransaction';
import { approvalsPostingGate } from '../postingGate';
import { approvedEarlier } from './approvedEarlier';
import { accountName, setupVnTestFyo } from './vnFixture';

/** A session with documents: its batch (lead r12: an empty one closes). */
async function requestTillSessionBatch(
  ...args: Parameters<typeof requestOrClose>
) {
  const out = await requestOrClose(...args);
  if (!out.batch) {
    throw new Error(`Till session ${args[1].session} closed with no batch`);
  }
  return out;
}

const APPROVER_TOKEN = 'test-approver-token-till-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const day = (d: string) => new Date(`${d}T00:00:00`);

async function codeOf(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    const x = e as Any;
    return `${String(x.code ?? '')}${
      x.details?.reason ? `/${String(x.details.reason)}` : ''
    } ${String(x.message)}`;
  }
  return '';
}

function tools(fyo: Fyo) {
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `till-${tool}-${++seq}`,
      agentId: 'till-agent',
      reason: 'till test',
      ...input,
    });
  /** Posts drafts through an agent batch (the books before the session). */
  const post = async (docs: Doc[]) => {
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
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
    const out = await write('submit_batch', { batchId: req.batch.id });
    if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
    return out;
  };
  return { read, write, post };
}

/** A sales invoice made directly (stocked items: the tools don't take them). */
async function sale(
  fyo: Fyo,
  party: string,
  date: string,
  item: string,
  quantity: number,
  rate: number,
  session?: string
) {
  const inv = fyo.doc.getNewDoc('SalesInvoice', {
    party,
    date: day(date),
    ...(session ? { tillSession: session, isPOS: true } : {}),
  });
  await inv.append('items', { item, quantity, rate: fyo.pesa(rate) });
  await inv.sync();
  return inv;
}

async function attach(doc: Doc, session: string) {
  await doc.set('tillSession', session);
  if (doc.schemaName === 'SalesInvoice') await doc.set('isPOS', true);
  await doc.sync();
  return doc;
}

async function shipmentFor(
  fyo: Fyo,
  inv: Doc,
  item: string,
  location: string,
  quantity: number,
  rate: number,
  session?: string
) {
  const shp = fyo.doc.getNewDoc('Shipment', {
    party: inv.party as string,
    date: inv.date as Date,
    backReference: inv.name,
    ...(session ? { tillSession: session } : {}),
  });
  await shp.append('items', {
    item,
    location,
    quantity,
    rate: fyo.pesa(rate),
  });
  await shp.sync();
  return shp;
}

async function paymentFor(
  fyo: Fyo,
  inv: Doc,
  input: {
    type: 'Receive' | 'Pay';
    method: string;
    cash: string;
    party: string;
    amount: number;
    session?: string;
  }
) {
  const pay = fyo.doc.getNewDoc('Payment', {
    party: input.party,
    date: inv.date as Date,
    paymentType: input.type,
    paymentMethod: input.method,
    ...(input.type === 'Receive'
      ? { account: inv.account as string, paymentAccount: input.cash }
      : { account: input.cash, paymentAccount: inv.account as string }),
    amount: fyo.pesa(input.amount),
    ...(input.session ? { tillSession: input.session } : {}),
    // A card or transfer names its reference and clearance date.
    ...(input.method === 'Cash'
      ? {}
      : { referenceId: `CARD-${++seq}`, clearanceDate: inv.date as Date }),
  });
  await pay.append('for', {
    referenceType: 'SalesInvoice',
    referenceName: inv.name,
    amount: fyo.pesa(input.amount),
  });
  await pay.sync();
  return pay;
}

/* ------------------------------------------------------------------ */
/* Vietnam: short 1,000, cash out 500,000                              */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  setupVnTestFyo(fyo, `${__filename}-VN`, { fiscalYear: 2026 });
  const { write, post } = tools(fyo);
  const n: Record<string, string> = {};
  const PLACE = 'Quầy Một';
  const CUSTOMER = 'Khách Lẻ';

  test('VN: masters, a pricing rule, a coupon, loyalty; an earlier sale posted', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    n.cash = accountName('1111');
    n.bank = accountName('1121-02');
    await fyo.doc.getNewDoc('Location', { name: PLACE }).sync();
    await fyo.db.update('POSSettings', { inventory: PLACE });
    await fyo.singles.POSSettings!.load();
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Trà Thử',
        rate: fyo.pesa(30000),
        for: 'Both',
        trackItem: true,
        incomeAccount: accountName('5111'),
      })
      .sync();
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Bánh Thử',
        rate: fyo.pesa(20000),
        for: 'Both',
        incomeAccount: accountName('5111'),
      })
      .sync();
    await write('update_accounting_settings', {
      enablePricingRule: true,
      enableCouponCode: true,
      enableDiscounting: true,
      discountAccount: accountName('6421'),
    });
    await write('create_pricing_rule', {
      title: 'Trà 10% off',
      items: [{ item: 'Trà Thử' }],
      discount: { kind: 'percentage', value: '10' },
    });
    const coupon = await write('create_pricing_rule', {
      title: 'Bánh at 15,000 with a coupon',
      items: [{ item: 'Bánh Thử' }],
      discount: { kind: 'rate', value: '15000' },
      couponOnly: true,
    });
    await write('create_coupon_code', {
      code: 'BANH15',
      name: 'Bánh 15',
      pricingRule: coupon.name,
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      maximumUse: 1,
    });
    const lp = fyo.doc.getNewDoc('LoyaltyProgram', {
      name: 'Điểm Lẻ',
      isEnabled: true,
      fromDate: day('2026-01-01'),
      toDate: day('2026-12-31'),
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
    const party = await fyo.doc.getDoc('Party', CUSTOMER);
    await party.setAndSync('loyaltyProgram', 'Điểm Lẻ');

    // 10 in stock, then an earlier sale of 2 (10% off), shipped and paid.
    const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: CUSTOMER,
      date: day('2026-11-01'),
    });
    await pr.append('items', {
      item: 'Trà Thử',
      location: PLACE,
      quantity: 10,
      rate: fyo.pesa(12000),
    });
    await pr.sync();
    await post([pr]);
    const e = await sale(fyo, CUSTOMER, '2026-11-02', 'Trà Thử', 2, 30000);
    const eShp = await shipmentFor(fyo, e, 'Trà Thử', PLACE, 2, 30000);
    await post([e, eShp]);
    const ePay = await paymentFor(fyo, e, {
      type: 'Receive',
      method: 'Cash',
      cash: n.cash,
      party: CUSTOMER,
      amount: 54000,
    });
    await post([ePay]);
    n.earlier = e.name!;
    n.earlierShipment = eShp.name!;
    t.deepEqual(
      [
        (e.grandTotal as Any).float,
        await redeemableLoyaltyPoints(fyo, CUSTOMER, '2026-11-30'),
      ],
      [54000, 2700],
      'the earlier sale: 2 × 30,000 less 10% = 54,000, paid in cash; 2,700 points earned'
    );
  });

  test('VN: open on 1111 with 700,000 counted (its balance 54,000); a first session states no difference (#73)', async (t) => {
    const opened = await openTillSession(fyo, {
      cashier: 'Lan',
      openingCount: [
        { denomination: 500000, count: 1 },
        { denomination: 100000, count: 2 },
      ],
      at: new Date('2026-11-30T01:00:00Z'),
    });
    n.session = opened.session;
    t.deepEqual(
      [
        opened.cashAccount,
        opened.ledgerAtOpen.float,
        opened.expectedAtOpen,
        opened.difference,
      ],
      [n.cash, 54000, null, null],
      "#73: the till's first session: no earlier closing count, so no difference is claimed; the ledger's 54,000 is information"
    );
  });

  test('VN: sales with a pricing rule, a coupon and loyalty; one discarded; a return of the earlier sale', async (t) => {
    const s = n.session;
    // S1: 3 Trà at 10% off (81,000), shipped, cash.
    const s1 = await sale(fyo, CUSTOMER, '2026-11-30', 'Trà Thử', 3, 30000, s);
    await shipmentFor(fyo, s1, 'Trà Thử', PLACE, 3, 30000, s);
    await paymentFor(fyo, s1, {
      type: 'Receive',
      method: 'Cash',
      cash: n.cash,
      party: CUSTOMER,
      amount: 81000,
      session: s,
    });
    // S2: a Bánh with the coupon (15,000) and 1,000 points (14,000), bank.
    const s2 = await fyo.doc.getDoc(
      'SalesInvoice',
      (
        await write('create_draft_sales_invoice', {
          party: CUSTOMER,
          date: '2026-11-30',
          items: [{ item: 'Bánh Thử', quantity: 1, rate: '20000', tax: null }],
          coupons: ['BANH15'],
          redeemLoyaltyPoints: 1000,
        })
      ).name
    );
    await attach(s2, s);
    await paymentFor(fyo, s2, {
      type: 'Receive',
      method: 'Bank',
      cash: n.bank,
      party: CUSTOMER,
      amount: 14000,
      session: s,
    });
    // S3: drafted, then discarded.
    const s3 = await sale(fyo, CUSTOMER, '2026-11-30', 'Trà Thử', 1, 30000, s);
    const discarded = await discardTillSale(fyo, {
      session: s,
      invoice: s3.name!,
      by: 'Lan',
      reason: 'rung up twice',
    });
    // R: 1 of the earlier sale back (27,000), its shipment back, refunded.
    const e = await fyo.doc.getDoc('SalesInvoice', n.earlier);
    const ret = (withReturnReason(await (e as Any).getReturnDoc())) as Doc;
    await ret.set('date', day('2026-11-30'));
    await (ret.items as Doc[])[0].set('quantity', -1);
    await attach(ret, s);
    const eShp = await fyo.doc.getDoc('Shipment', n.earlierShipment);
    const shpBack = (withReturnReason(await (eShp as Any).getReturnDoc())) as Doc;
    await shpBack.set('date', day('2026-11-30'));
    await (shpBack.items as Doc[])[0].set('quantity', -1);
    await attach(shpBack, s);
    await paymentFor(fyo, ret, {
      type: 'Pay',
      method: 'Cash',
      cash: n.cash,
      party: CUSTOMER,
      amount: 27000,
      session: s,
    });
    t.deepEqual(
      [
        (s1.grandTotal as Any).float,
        (s2.grandTotal as Any).float,
        (ret.grandTotal as Any).float,
        discarded.discarded.length,
      ],
      [81000, 14000, -27000, 1],
      'S1 81,000 (rule), S2 14,000 (coupon + 1,000 points), the return −27,000; S3 discarded'
    );
  });

  test('VN: the closing count (1,000 short), the closing entry with 500,000 out to the bank', async (t) => {
    const closing = await recordClosingCount(fyo, {
      session: n.session,
      closingCount: [
        { denomination: 500000, count: 1 },
        { denomination: 100000, count: 2 },
        { denomination: 50000, count: 1 },
        { denomination: 1000, count: 3 },
      ],
      by: 'Lan',
      at: new Date('2026-11-30T10:00:00Z'),
    });
    t.deepEqual(
      [
        closing.expectedCash.float,
        closing.closingTotal.float,
        closing.difference.float,
      ],
      [754000, 753000, -1000],
      'expected 700,000 + 81,000 − 27,000 = 754,000; counted 753,000; 1,000 short'
    );
    const entry = await draftTillClosingEntry(fyo, {
      session: n.session,
      cashOut: { account: n.bank, amount: 500000 },
      by: 'Lan',
    });
    n.closing = entry.entry!;
    const je = await fyo.doc.getDoc('JournalEntry', entry.entry!);
    t.deepEqual(
      (je.accounts as Doc[]).map((l) => [
        String(l.account).split(' ')[0],
        (l.debit as Any).float,
        (l.credit as Any).float,
      ]),
      [
        ['1381', 1000, 0],
        ['1111', 0, 1000],
        ['1121-02', 500000, 0],
        ['1111', 0, 500000],
      ],
      'Nợ 1381 / Có 1111 1,000 (short); Nợ 1121-02 / Có 1111 500,000 (cash out)'
    );
    // Task en1 (lead Q1 A): the remark stays in vi, and its English copy
    // writes the amounts in en form, as the page's table (never ₫ 1.000,00).
    t.ok(/1\.000/.test(String(je.userRemark)), `vi: ${String(je.userRemark)}`);
    t.equal(
      je.remarkEn,
      `Till session ${n.session} closing; short 1,000; cash out 500,000 to ${n.bank}`,
      'en1: the copy, amounts in en form'
    );
  });

  test('VN: the batch: every session draft in posting order, the till section from the snapshots', async (t) => {
    const out = await requestTillSessionBatch(fyo, {
      session: n.session,
      draftedBy: 'Lan',
      key: 'till-vn-request',
    });
    n.batch = out.batch.id;
    t.deepEqual(
      out.items.map((i) => i.schemaName),
      [
        'SalesInvoice',
        'SalesInvoice',
        'Shipment',
        'Payment',
        'Payment',
        'SalesInvoice',
        'Shipment',
        'Payment',
        'JournalEntry',
      ],
      'sales, their shipment, payments, the return, its shipment, the refund, the closing entry'
    );
    const shown = await describeBatch(fyo, out.batch);
    const till = (shown.summary as Any).till;
    t.deepEqual(
      [
        till.sales,
        till.returns,
        till.discounts,
        till.loyaltyRedeemed,
        till.expectedCash,
        till.closingTotal,
        till.difference,
        till.overShort,
        till.cashOut,
      ],
      [
        { count: 2, total: '95000' },
        { count: 1, total: '27000' },
        '6000',
        { points: 1000, amount: '1000' },
        '754000',
        '753000',
        '-1000',
        { account: accountName('1381'), amount: '-1000' },
        { account: n.bank, amount: '500000' },
      ],
      'the till section: 2 sales 95,000, 1 return 27,000, discounts 9,000 − 3,000, 1,000 points, expected 754,000, counted 753,000, short 1,000 on 1381, 500,000 out'
    );
    t.deepEqual(
      till.byMethod.map((m: Any) => [m.method, m.type, m.taken, m.refunded]),
      [
        ['Bank', 'Bank', '14000', '0'],
        ['Cash', 'Cash', '81000', '27000'],
      ],
      'per method'
    );
    const session = await fyo.doc.getDoc('TillSession', n.session, {
      skipDocumentCache: true,
    });
    t.deepEqual(
      [session.status, session.batch],
      ['closingRequested', n.batch],
      'the session names its batch'
    );
  });

  test('VN: refusals: a missing or foreign document, a wrong count, a Delegate, an agent submit_batch', async (t) => {
    const batch = (await getBatch(fyo, n.batch))!;
    const items = await getBatchItems(fyo, n.batch);
    const docs = items.map((i) => ({
      schemaName: i.schemaName as Any,
      name: i.name,
    }));
    const missing = await codeOf(() =>
      requestBatchApproval(fyo, {
        documents: docs.slice(1),
        agentId: 'x',
        reason: 'x',
        key: 'till-missing',
        draftedBy: 'Lan',
        till: batch.till,
      })
    );
    t.ok(
      /^VALIDATION_ERROR\/TILL_SESSION_DOCUMENTS .* of till session TILL-0001 is missing/.test(
        missing
      ),
      `a session document left out: ${missing}`
    );
    const je = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: day('2026-11-30'),
    });
    await je.append('accounts', { account: n.cash, debit: fyo.pesa(10) });
    await je.append('accounts', {
      account: accountName('711'),
      credit: fyo.pesa(10),
    });
    await je.sync();
    const foreign = await codeOf(() =>
      requestBatchApproval(fyo, {
        documents: [...docs, { schemaName: 'JournalEntry', name: je.name! }],
        agentId: 'x',
        reason: 'x',
        key: 'till-foreign',
        draftedBy: 'Lan',
        till: batch.till,
      })
    );
    t.ok(
      /^VALIDATION_ERROR\/TILL_SESSION_DOCUMENTS .* is not a document of till session TILL-0001/.test(
        foreign
      ),
      `another document in it: ${foreign}`
    );
    const inSession = await codeOf(() =>
      write('request_batch_approval', {
        documents: [docs[0]],
      })
    );
    t.ok(
      /belongs to till session TILL-0001; it is requested with that session's batch/.test(
        inSession
      ),
      `an agent can't batch a session document on its own: ${inSession}`
    );
    const wrong = await codeOf(() =>
      requestBatchApproval(fyo, {
        documents: docs,
        agentId: 'x',
        reason: 'x',
        key: 'till-wrong',
        draftedBy: 'Lan',
        till: {
          ...batch.till!,
          closingCount: [{ denomination: '754000', count: 1 }],
        },
      })
    );
    t.ok(
      /^VALIDATION_ERROR\/TILL_OVER_SHORT_MISMATCH .*over\/short \(-1000\) is not the closing count − expected cash/.test(
        wrong
      ),
      `a count that doesn't match the closing entry: ${wrong}`
    );
    const delegate = await codeOf(() =>
      decideBatch(
        fyo,
        n.batch,
        {
          decision: 'approve',
          approverId: 'delegate-1',
          approverKind: 'delegate',
          reason: 'checked',
        },
        APPROVER_TOKEN
      )
    );
    t.ok(
      /^FORBIDDEN\/TILL_HUMAN_ONLY .*only a Human decides a till session/.test(
        delegate
      ),
      `a Delegate refused: ${delegate}`
    );
    await decideBatch(
      fyo,
      n.batch,
      {
        decision: 'approve',
        approverId: 'Lan',
        approverKind: 'human',
        reason: 'counted and checked',
      },
      APPROVER_TOKEN
    );
    const agent = await write('submit_batch', { batchId: n.batch }).then(
      (r: Any) => JSON.stringify(r),
      (e: Any) => `${String(e.code)} ${String(e.message)}`
    );
    t.ok(
      !/"posted":[1-9]/.test(agent),
      `an agent's submit_batch posts nothing of it: ${agent.slice(0, 160)}`
    );
  });

  test('VN: approved by Lan (a Human, self-approved), posted in order; the session posted; the tie equal', async (t) => {
    const batch = (await getBatch(fyo, n.batch))!;
    t.deepEqual(
      [
        batch.status,
        batch.selfApproved,
        batchSignatureValid(APPROVER_TOKEN, batch),
      ],
      ['approved', true, true],
      'approved, self-approved, batch-3 signature valid'
    );
    const out = await postUiBatch(fyo, n.batch, 'Lan');
    t.deepEqual(
      [out.result.posted, out.result.complete],
      [9, true],
      'all nine posted, in order'
    );
    const session = await fyo.doc.getDoc('TillSession', n.session, {
      skipDocumentCache: true,
    });
    t.equal(session.status, 'posted', 'the session is posted');
    const tie = await tillSessionTie(fyo, n.session);
    t.ok(
      tie.ties,
      `the tie: ${tie.rows
        .map(
          (r) =>
            `${r.key}${r.account ? ` ${r.account}` : ''} ${r.approved}/${
              r.ledger
            }`
        )
        .join('; ')}`
    );
    t.deepEqual(
      tie.rows.map((r) => r.key),
      [
        'sales',
        'returns',
        'method',
        'method',
        'cashAccount',
        'overShort',
        'cashOut',
        'loyalty',
        'loyaltyPoints',
      ],
      'rows: sales, returns, each method, the cash account, over/short, cash out; and the points redeemed, in money and in points (issue 201)'
    );
    // A till header edited outside Pacioli no longer verifies.
    await fyo.db.update('AgentApprovalBatch', {
      name: n.batch,
      till: JSON.stringify({
        ...batch.till!,
        closingCount: [{ denomination: '753000', count: 2 }],
      }),
    } as Any);
    t.notOk(
      batchSignatureValid(APPROVER_TOKEN, (await getBatch(fyo, n.batch))!),
      'an edited till header: the batch-3 signature fails'
    );
  });

  test('cleanup VN', async () => {
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* United States: over 2.00, cash out 100.00                           */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const n: Record<string, string> = {};

  test('US: setup; a Cash Over/Short account made for the till', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Corner Till Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Corner Coffee',
        rate: fyo.pesa(4.5),
        for: 'Both',
        incomeAccount: (
          (await fyo.db.getAllRaw('Account', {
            fields: ['name'],
            filters: { rootType: 'Income', isGroup: false },
          })) as Any[]
        )[0].name,
      })
      .sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Walk-in Ada',
        role: 'Customer',
        defaultAccount: 'Debtors',
      })
      .sync();
    t.deepEqual(
      [
        fyo.singles.POSSettings!.cashAccount,
        fyo.singles.POSSettings!.cashSurplusAccount,
        fyo.singles.POSSettings!.cashShortageAccount,
      ],
      ['Cash', 'Cash Over/Short', 'Cash Over/Short'],
      'at setup: Cash, and one Cash Over/Short for both'
    );
  });

  test('US: open (float 150.00; a first session, no difference), two sales in cash, counted 2.00 over; an empty setting refused', async (t) => {
    const opened = await openTillSession(fyo, {
      cashier: 'Ada',
      openingCount: [
        { denomination: 50, count: 2 },
        { denomination: 10, count: 5 },
      ],
    });
    n.session = opened.session;
    t.deepEqual(
      [opened.expectedAtOpen, opened.difference, opened.ledgerAtOpen.float],
      [null, null, 0],
      "#73: the till's first session: no difference claimed (the ledger 0.00, information)"
    );
    for (const q of [2, 4]) {
      const inv = fyo.doc.getNewDoc('SalesInvoice', {
        party: 'Walk-in Ada',
        date: new Date(),
        tillSession: n.session,
        isPOS: true,
      });
      await inv.append('items', {
        item: 'Corner Coffee',
        quantity: q,
        rate: fyo.pesa(4.5),
      });
      await inv.sync();
      await paymentFor(fyo, inv, {
        type: 'Receive',
        method: 'Cash',
        cash: 'Cash',
        party: 'Walk-in Ada',
        amount: 4.5 * q,
        session: n.session,
      });
    }
    await recordClosingCount(fyo, {
      session: n.session,
      closingCount: [
        { denomination: 50, count: 2 },
        { denomination: 10, count: 7 },
        { denomination: 1, count: 9 },
      ],
      by: 'Ada',
    });
    const surplus = fyo.singles.POSSettings!.cashSurplusAccount as string;
    await fyo.db.delete('POSSettings', 'cashSurplusAccount');
    await fyo.singles.POSSettings!.load();
    const empty = await codeOf(() =>
      draftTillClosingEntry(fyo, { session: n.session, by: 'Ada' })
    );
    t.ok(
      /^OVER_SHORT_ACCOUNT_MISSING .*2\.00 over, and POSSettings\.cashSurplusAccount is empty/.test(
        empty
      ),
      `refused: ${empty}`
    );
    await fyo.db.update('POSSettings', { cashSurplusAccount: surplus });
    await fyo.singles.POSSettings!.load();
    const entry = await draftTillClosingEntry(fyo, {
      session: n.session,
      cashOut: {
        account: (
          (await fyo.db.getAllRaw('Account', {
            fields: ['name'],
            filters: { accountType: 'Bank', isGroup: false },
          })) as Any[]
        )[0].name,
        amount: 100,
      },
      by: 'Ada',
    });
    t.deepEqual(
      [entry.difference.float, entry.overShort?.account],
      [2, 'Cash Over/Short'],
      'expected 150 + 9 + 18 = 177.00, counted 179.00: 2.00 over, to Cash Over/Short'
    );
  });

  test('US: requested, approved by Ada, posted; the tie equal', async (t) => {
    const out = await requestTillSessionBatch(fyo, {
      session: n.session,
      draftedBy: 'Ada',
      key: 'till-us-request',
    });
    const till = ((await describeBatch(fyo, out.batch)).summary as Any).till;
    t.deepEqual(
      [till.expectedCash, till.closingTotal, till.difference, till.overShort],
      [
        '177.00',
        '179.00',
        '2.00',
        { account: 'Cash Over/Short', amount: '2.00' },
      ],
      'the section: 2.00 over'
    );
    await decideBatch(
      fyo,
      out.batch.id,
      {
        decision: 'approve',
        approverId: 'Ada',
        approverKind: 'human',
        reason: 'counted',
      },
      APPROVER_TOKEN
    );
    const posted = await postUiBatch(fyo, out.batch.id, 'Ada');
    t.ok(posted.result.complete, `posted ${posted.result.posted}`);
    const tie = await tillSessionTie(fyo, n.session);
    t.ok(
      tie.ties,
      `the tie: ${tie.rows
        .map((r) => `${r.key} ${r.approved}/${r.ledger}`)
        .join('; ')}`
    );
  });

  test('cleanup US', async () => {
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* Lead r11 C1–C4 and the close route's transaction (VN)               */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  setupVnTestFyo(fyo, `${__filename}-C`, { fiscalYear: 2026 });
  const { write, post } = tools(fyo);
  const n: Record<string, string> = {};
  const PLACE = 'Quầy Hai';
  const CUSTOMER = 'Khách Hai';
  const human = (id: string, decision: 'approve' | 'reject' = 'approve') =>
    decideBatch(
      fyo,
      id,
      {
        decision,
        approverId: 'Minh',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
  /** A sale of `q` cups with its shipment and cash payment. */
  const sell = async (q: number) => {
    const inv = await sale(
      fyo,
      CUSTOMER,
      '2026-11-30',
      'Cà Phê Thử',
      q,
      20000,
      n.session
    );
    await shipmentFor(fyo, inv, 'Cà Phê Thử', PLACE, q, 20000, n.session);
    await paymentFor(fyo, inv, {
      type: 'Receive',
      method: 'Cash',
      cash: n.cash,
      party: CUSTOMER,
      amount: 20000 * q,
      session: n.session,
    });
    return inv;
  };
  const receipt = async (date: string, q: number, rate: number) => {
    const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: CUSTOMER,
      date: day(date),
    });
    await pr.append('items', {
      item: 'Cà Phê Thử',
      location: PLACE,
      quantity: q,
      rate: fyo.pesa(rate),
    });
    await pr.sync();
    await post([pr]);
  };

  test('C: setup, 10 cups at 8,000; a session with two sales', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    n.cash = accountName('1111');
    await fyo.doc.getNewDoc('Location', { name: PLACE }).sync();
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Cà Phê Thử',
        rate: fyo.pesa(20000),
        for: 'Both',
        trackItem: true,
        incomeAccount: accountName('5111'),
      })
      .sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: CUSTOMER,
        role: 'Customer',
        defaultAccount: accountName('131'),
      })
      .sync();
    await receipt('2026-11-20', 10, 8000);
    n.session = (
      await openTillSession(fyo, {
        cashier: 'Minh',
        openingCount: [{ denomination: 100000, count: 1 }],
      })
    ).session;
    n.s1 = (await sell(2)).name!;
    n.s2 = (await sell(3)).name!;
    t.pass(`${n.session}: ${n.s1}, ${n.s2}`);
  });

  test('C1: a session document gets no single approval, and posts only with its batch', async (t) => {
    const single = await write('request_approval', {
      schemaName: 'SalesInvoice',
      name: n.s1,
    }).then(
      () => 'requested',
      (e: Any) =>
        `${String(e.code)}/${String(e.details?.reason)} ${String(e.message)}`
    );
    t.ok(
      single.startsWith('VALIDATION_ERROR/TILL_SESSION_DOCUMENTS') &&
        single.includes(`belongs to till session ${n.session}`),
      `request_approval refused: ${single}`
    );
    // An approval granted the old way (before the session took the draft):
    // approved by a Delegate, then the draft joined the session.
    const old = await sale(fyo, CUSTOMER, '2026-11-30', 'Cà Phê Thử', 1, 20000);
    const req = await write('request_approval', {
      schemaName: 'SalesInvoice',
      name: old.name,
    });
    await decideApproval(
      fyo,
      req.approval.id,
      {
        decision: 'approve',
        approverId: 'delegate-1',
        approverKind: 'delegate',
        reason: 'old way',
      },
      APPROVER_TOKEN
    );
    await old.set('tillSession', n.session);
    await old.sync();
    const posted = await write('submit_document', {
      schemaName: 'SalesInvoice',
      name: old.name,
    }).then(
      () => 'posted',
      (e: Any) =>
        `${String(e.code)}/${String(e.details?.reason)} ${String(e.message)}`
    );
    t.ok(
      /TILL_SESSION_DOCUMENTS/.test(posted) &&
        posted.includes(`till session ${n.session}`),
      `the old approval doesn't post it: ${posted}`
    );
    const none = await write('submit_document', {
      schemaName: 'SalesInvoice',
      name: n.s1,
    }).then(
      () => 'posted',
      (e: Any) => `${String(e.code)} ${String(e.message)}`
    );
    t.ok(
      none.includes(`belongs to till session ${n.session}`) &&
        !/Call request_approval/.test(none),
      `submit_document names the session, not request_approval: ${none}`
    );
    // The till's discard refuses it while the old approval holds it
    // (verifier-2 r35 note 3); the test removes it directly.
    const held = await codeOf(() =>
      discardTillSale(fyo, {
        session: n.session,
        invoice: old.name!,
        by: 'Minh',
      })
    );
    t.ok(/^IN_APPROVAL .*approval APR-/.test(held), `the discard: ${held}`);
    await (
      await fyo.doc.getDoc('SalesInvoice', old.name!, {
        skipDocumentCache: true,
      })
    ).delete();
  });

  test('the close route in one transaction: a refused request leaves the session as it was', async (t) => {
    const before = await fyo.doc.getDoc('TillSession', n.session, {
      skipDocumentCache: true,
    });
    const refused = await codeOf(() =>
      withDbTransaction(fyo, async () => {
        // 10,000 over: the closing entry has an over/short line.
        await recordClosingCount(fyo, {
          session: n.session,
          closingCount: [
            { denomination: 100000, count: 2 },
            { denomination: 10000, count: 1 },
          ],
          by: 'Minh',
        });
        const entry = await draftTillClosingEntry(fyo, {
          session: n.session,
          by: 'Minh',
        });
        // The entry made wrong before the request (as a mismatch would be).
        const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
          fields: ['name', 'debit', 'credit'],
          filters: { parent: entry.entry! },
        })) as Any[];
        for (const r of rows) {
          await fyo.db.update('JournalEntryAccount', {
            name: r.name,
            debit: Number(r.debit) ? fyo.pesa(1) : fyo.pesa(0),
            credit: Number(r.credit) ? fyo.pesa(1) : fyo.pesa(0),
          } as Any);
        }
        fyo.doc.removeFromCache('JournalEntry', entry.entry!);
        await requestTillSessionBatch(fyo, {
          session: n.session,
          draftedBy: 'Minh',
          key: 'till-c-tx',
        });
      })
    );
    t.ok(/TILL_OVER_SHORT_MISMATCH/.test(refused), `refused: ${refused}`);
    const after = await fyo.doc.getDoc('TillSession', n.session, {
      skipDocumentCache: true,
    });
    const counted = (await fyo.db.getAllRaw('AuditRecord', {
      fields: ['name'],
      filters: { kind: 'TillSessionCounted', targetName: n.session },
    })) as Any[];
    t.deepEqual(
      [
        after.status,
        after.closedAt ?? null,
        after.closingEntry ?? null,
        (after.closingCount as Any[]).length,
        counted.length,
        before.status,
      ],
      ['open', null, null, 0, 0, 'open'],
      'still open: no count, no closing entry, no audit record (nothing committed on its own)'
    );
  });

  test('C2: re-requested after a change, the earlier pending batch is superseded; deciding it is refused and moves nothing', async (t) => {
    await recordClosingCount(fyo, {
      session: n.session,
      closingCount: [{ denomination: 100000, count: 2 }],
      by: 'Minh',
    });
    await draftTillClosingEntry(fyo, { session: n.session, by: 'Minh' });
    const a = await requestTillSessionBatch(fyo, {
      session: n.session,
      draftedBy: 'Minh',
      key: 'till-c-a',
    });
    // A back-dated receipt moves the shipments' FIFO cost: A goes stale.
    await receipt('2026-11-10', 5, 6000);
    const b = await requestTillSessionBatch(fyo, {
      session: n.session,
      draftedBy: 'Minh',
      key: 'till-c-b',
    });
    t.notEqual(b.batch.id, a.batch.id, 'a new batch');
    const late = await codeOf(() => human(a.batch.id, 'reject'));
    t.ok(
      late.includes(`superseded by ${b.batch.id}`),
      `the earlier batch can't be decided: ${late}`
    );
    const shownA = await describeBatch(fyo, (await getBatch(fyo, a.batch.id))!);
    const session = await fyo.doc.getDoc('TillSession', n.session, {
      skipDocumentCache: true,
    });
    t.deepEqual(
      [shownA.effectiveStatus, session.status, session.batch],
      ['superseded', 'closingRequested', b.batch.id],
      'listed superseded; the session follows its current batch'
    );
    n.batch = b.batch.id;
  });

  test('C3: approved, partly posted, then stuck: requested again (its unposted drafts), posted; the tie equal', async (t) => {
    await human(n.batch);
    const part = await postUiBatch(fyo, n.batch, 'Minh', 2);
    t.equal(part.result.posted, 2, 'two of the batch posted (the invoices)');
    // A back-dated receipt again: the unposted shipments go stale.
    // (dated before the lots they took from, so FIFO takes it first).
    await receipt('2026-11-05', 5, 5000);
    const stuck = await postUiBatch(fyo, n.batch, 'Minh');
    t.equal(stuck.result.posted, 0, 'the rest no longer posts');
    const again = await requestTillSessionBatch(fyo, {
      session: n.session,
      draftedBy: 'Minh',
      key: 'till-c-c',
    });
    t.deepEqual(
      [
        again.items.map((i) => i.schemaName),
        (await getBatch(fyo, again.batch.id))!.till!.postedUnder,
      ],
      [['Shipment', 'Shipment', 'Payment', 'Payment'], [n.batch]],
      'the unposted drafts only (the count is even: no closing entry); the header names the batch that posted the invoices'
    );
    const till = ((await describeBatch(fyo, again.batch)).summary as Any).till;
    t.deepEqual(
      [till.sales, till.expectedCash, till.difference],
      [{ count: 2, total: '100000' }, '200000', '0'],
      'the section covers the whole session (the invoices posted under the first batch)'
    );
    await human(again.batch.id);
    const done = await postUiBatch(fyo, again.batch.id, 'Minh');
    t.ok(done.result.complete, 'posted');
    const session = await fyo.doc.getDoc('TillSession', n.session, {
      skipDocumentCache: true,
    });
    t.equal(session.status, 'posted', 'the session is posted');
    const tie = await tillSessionTie(fyo, n.session);
    t.ok(
      tie.ties,
      `the tie, the session as a whole: ${tie.rows
        .map((r) => `${r.key} ${r.approved}/${r.ledger}`)
        .join('; ')}`
    );
    const posted = await codeOf(() =>
      requestTillSessionBatch(fyo, {
        session: n.session,
        draftedBy: 'Minh',
        key: 'till-c-d',
      })
    );
    t.ok(/is posted \(batch/.test(posted), `C4: says the state: ${posted}`);
    // n1: a posted session document isn't cancelled on its own either.
    const [pay] = (await fyo.db.getAllRaw('Payment', {
      fields: ['name'],
      filters: { tillSession: n.session, submitted: true },
    })) as Any[];
    const cancel = await write('cancel_document', {
      schemaName: 'Payment',
      name: pay.name,
    }).then(
      () => 'cancelled',
      (e: Any) =>
        `${String(e.code)}/${String(e.details?.reason)} ${String(e.message)}`
    );
    t.ok(
      /TILL_SESSION_DOCUMENTS/.test(cancel) &&
        cancel.includes(`till session ${n.session}`) &&
        !/request_approval/.test(cancel),
      `cancel_document refused, naming the session: ${cancel}`
    );
  });

  test('cleanup C', async () => {
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* verifier-2 r36: a payment refused at request; a stuck session whose  */
/* fix changes expected cash is finished (US)                           */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const n: Record<string, string> = {};
  const human = (id: string) =>
    decideBatch(
      fyo,
      id,
      {
        decision: 'approve',
        approverId: 'Bea',
        approverKind: 'human',
        reason: 'counted',
      },
      APPROVER_TOKEN
    );
  const bankAccount = async () =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountType: 'Bank', isGroup: false },
      })) as Any[]
    )[0].name as string;

  test('D: a kiosk: 100.00 float; sale A 9.00 cash, sale B 18.00 by bank; counted 108.00 (1.00 short)', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Kiosk Test Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Kiosk Tea',
        rate: fyo.pesa(3),
        for: 'Both',
        incomeAccount: (
          (await fyo.db.getAllRaw('Account', {
            fields: ['name'],
            filters: { rootType: 'Income', isGroup: false },
          })) as Any[]
        )[0].name,
      })
      .sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Walk-in Bea',
        role: 'Customer',
        defaultAccount: 'Debtors',
      })
      .sync();
    n.bank = await bankAccount();
    n.session = (
      await openTillSession(fyo, {
        cashier: 'Bea',
        openingCount: [{ denomination: 100, count: 1 }],
      })
    ).session;
    const today = toCalendarDate(new Date())!;
    const a = await sale(
      fyo,
      'Walk-in Bea',
      today,
      'Kiosk Tea',
      3,
      3,
      n.session
    );
    n.a = a.name!;
    n.payA = (
      await paymentFor(fyo, a, {
        type: 'Receive',
        method: 'Cash',
        cash: 'Cash',
        party: 'Walk-in Bea',
        amount: 9,
        session: n.session,
      })
    ).name!;
    const b = await sale(
      fyo,
      'Walk-in Bea',
      today,
      'Kiosk Tea',
      6,
      3,
      n.session
    );
    n.payB = (
      await paymentFor(fyo, b, {
        type: 'Receive',
        method: 'Bank',
        cash: n.bank,
        party: 'Walk-in Bea',
        amount: 18,
        session: n.session,
      })
    ).name!;
    await recordClosingCount(fyo, {
      session: n.session,
      closingCount: [
        { denomination: 100, count: 1 },
        { denomination: 1, count: 8 },
      ],
      by: 'Bea',
    });
    const entry = await draftTillClosingEntry(fyo, {
      session: n.session,
      by: 'Bea',
    });
    t.equal(
      entry.difference.float,
      -1,
      'expected cash 109.00, counted 108.00: 1.00 short'
    );
  });

  test('D: a sale changed to 12.00 with its 9.00 payment is refused at request, naming both; the payment raised (expected cash moves), the closing entry is drafted again and the request accepted', async (t) => {
    const oldEntry = String(await fyo.getValue('TillSession', n.session, 'closingEntry'));
    const oldDate = toCalendarDate(await fyo.getValue('JournalEntry', oldEntry, 'date') as Date)!;
    const a = await fyo.doc.getDoc('SalesInvoice', n.a, {
      skipDocumentCache: true,
    });
    await (a.items as Doc[])[0].set('quantity', 4);
    await a.sync();
    const refused = await codeOf(() =>
      requestTillSessionBatch(fyo, {
        session: n.session,
        draftedBy: 'Bea',
        key: 'kiosk-1',
      })
    );
    t.ok(
      /^VALIDATION_ERROR\/TILL_PAYMENT_REFUSED /.test(refused) &&
        refused.includes(
          `${n.a} is paid $ 9.00 of $ 12.00 by ${n.payA} ($ 3.00 short), and partial payments are off`
        ),
      `refused at request: ${refused}`
    );
    const pay = await fyo.doc.getDoc('Payment', n.payA, {
      skipDocumentCache: true,
    });
    await pay.set('amount', fyo.pesa(12));
    await (pay.for as Doc[])[0].set('amount', fyo.pesa(12));
    await pay.sync();
    const stale = await codeOf(() =>
      requestTillSessionBatch(fyo, {
        session: n.session,
        draftedBy: 'Bea',
        key: 'kiosk-2',
      })
    );
    t.ok(
      /TILL_OVER_SHORT_MISMATCH/.test(stale),
      `the old closing entry no longer matches: ${stale.split('.')[0]}`
    );
    const remove = fyo.db.delete.bind(fyo.db);
    fyo.db.delete = async (schemaName, name) => {
      if (schemaName === 'JournalEntry' && name === oldEntry) throw new Error('test: closing delete refused');
      return remove(schemaName, name);
    };
    try {
      const failed = await codeOf(() => draftTillClosingEntry(fyo, { session: n.session, by: 'Bea' }));
      t.ok(failed.includes('closing delete refused'));
    } finally {
      fyo.db.delete = remove;
    }
    t.equal(await fyo.getValue('TillSession', n.session, 'closingEntry'), oldEntry, '#81: a failed redraft keeps the session link');
    t.equal(await fyo.db.count('AuditRecord', { filters: { kind: 'NumberSeriesDiscarded', targetName: oldEntry } }), 0, '#81: a failed closing delete rolls back its series event');
    const entry = await draftTillClosingEntry(fyo, {
      session: n.session,
      by: 'Bea',
    });
    t.notOk(await fyo.db.exists('JournalEntry', oldEntry), '#81: the previous closing draft is deleted');
    const events = await fyo.db.getAllRaw('AuditRecord', {
      fields: ['source', 'referenceName'],
      filters: { kind: 'NumberSeriesDiscarded', targetType: 'JournalEntry', targetName: oldEntry },
    });
    t.equal(events.length, 1, '#81: one series event for the redrafted closing');
    t.deepEqual([events[0].source, events[0].referenceName], ['till_closing_redraft', n.session]);
    const history = await tools(fyo).read('get_number_series_history', {
      schemaName: 'JournalEntry', prefix: 'JV-', from: oldDate, to: oldDate,
    });
    const gone = history.numbers.find((r: Any) => r.name === oldEntry);
    t.deepEqual([gone.status, gone.discarded.by, gone.discarded.reason], ['discarded', 'Bea', 'the closing entry was drafted again']);
    t.equal(
      entry.difference.float,
      -4,
      'drafted again: expected 112.00, counted 108.00: 4.00 short'
    );
    const req = await requestTillSessionBatch(fyo, {
      session: n.session,
      draftedBy: 'Bea',
      key: 'kiosk-3',
    });
    n.batch = req.batch.id;
    t.pass(`requested: ${n.batch}`);
  });

  test('D: approved; the invoices post; a payment fixed from bank to cash (expected cash moves) leaves it stuck; the closing entry drafted again while approved; requested again, posted, the tie equal', async (t) => {
    await human(n.batch);
    const part = await postUiBatch(fyo, n.batch, 'Bea', 2);
    t.equal(part.result.posted, 2, 'the two invoices posted');
    // B was paid in cash after all: its payment fixed (rows unchanged).
    const pay = await fyo.doc.getDoc('Payment', n.payB, {
      skipDocumentCache: true,
    });
    await pay.set('paymentMethod', 'Cash');
    await pay.set('paymentAccount', 'Cash');
    await pay.sync();
    const stuck = await postUiBatch(fyo, n.batch, 'Bea');
    t.deepEqual(
      [stuck.result.posted, stuck.result.stoppedAt?.name],
      [1, n.payB],
      "A's payment (unchanged) posts; the batch stops at B's"
    );
    const mismatch = await codeOf(() =>
      requestTillSessionBatch(fyo, {
        session: n.session,
        draftedBy: 'Bea',
        key: 'kiosk-4',
      })
    );
    t.ok(
      /TILL_OVER_SHORT_MISMATCH/.test(mismatch),
      `the old closing entry no longer matches (130.00 expected): ${
        mismatch.split('.')[0]
      }`
    );
    const entry = await draftTillClosingEntry(fyo, {
      session: n.session,
      by: 'Bea',
    });
    t.equal(
      entry.difference.float,
      -22,
      'drafted again while approved: expected 130.00, counted 108.00: 22.00 short'
    );
    const again = await requestTillSessionBatch(fyo, {
      session: n.session,
      draftedBy: 'Bea',
      key: 'kiosk-5',
    });
    t.deepEqual(
      [
        again.items.map((i) => i.schemaName),
        (await getBatch(fyo, again.batch.id))!.till!.postedUnder,
      ],
      [['Payment', 'JournalEntry'], [n.batch]],
      "B's payment and the new closing entry, the earlier batch named"
    );
    await human(again.batch.id);
    const done = await postUiBatch(fyo, again.batch.id, 'Bea');
    t.ok(done.result.complete, 'posted');
    const session = await fyo.doc.getDoc('TillSession', n.session, {
      skipDocumentCache: true,
    });
    t.equal(
      session.status,
      'posted',
      'the session is posted; the till can open again'
    );
    const tie = await tillSessionTie(fyo, n.session);
    t.ok(
      tie.ties,
      `the tie: ${tie.rows
        .map((r) => `${r.key} ${r.approved}/${r.ledger}`)
        .join('; ')}`
    );
    const next = await openTillSession(fyo, {
      cashier: 'Bea',
      openingCount: [],
    });
    t.equal(next.session, 'TILL-0002', 'the next session opens');
  });

  test("D: a sale's second payment is judged against what the first leaves (verifier-2 r37, P4): 8.00 + 8.00 on 12.00 refused", async (t) => {
    // Partial payments on, so only the carry-over can refuse it.
    await fyo.db.update('AccountingSettings', {
      enablePartialPayment: true,
    } as Any);
    await fyo.singles.AccountingSettings!.load();
    const session = 'TILL-0002';
    const today = toCalendarDate(new Date())!;
    const c = await sale(fyo, 'Walk-in Bea', today, 'Kiosk Tea', 4, 3, session);
    const pays: string[] = [];
    for (const method of ['Cash', 'Cash']) {
      pays.push(
        (
          await paymentFor(fyo, c, {
            type: 'Receive',
            method,
            cash: 'Cash',
            party: 'Walk-in Bea',
            amount: 8,
            session,
          })
        ).name!
      );
    }
    await recordClosingCount(fyo, {
      session,
      closingCount: [{ denomination: 1, count: 16 }],
      by: 'Bea',
    });
    await draftTillClosingEntry(fyo, { session, by: 'Bea' });
    const refused = await codeOf(() =>
      requestTillSessionBatch(fyo, {
        session,
        draftedBy: 'Bea',
        key: 'kiosk-p4',
      })
    );
    t.ok(
      /TILL_PAYMENT_REFUSED/.test(refused) &&
        refused.includes(
          `${pays[1]}: its rows against ${c.name} come to $ 8.00, more than the $ 4.00 outstanding when it posts`
        ) &&
        !refused.includes(`${pays[0]}:`),
      `the second payment, against what the first leaves: ${refused}`
    );
  });

  test('cleanup D', async () => {
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* Lead r12 (agent-dev's till findings): the closing entry loads from   */
/* an empty cache; an empty session closes (US)                         */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const n: Record<string, string> = {};
  const human = (id: string) =>
    decideBatch(
      fyo,
      id,
      {
        decision: 'approve',
        approverId: 'Eli',
        approverKind: 'human',
        reason: 'counted',
      },
      APPROVER_TOKEN
    );
  const count = (total: number) => [{ denomination: 1, count: total }];
  /** Loads with fyo.db.get capped (a link cycle throws, not runs out of heap). */
  const loadCold = async (schemaName: string, name: string) => {
    fyo.doc.docs = new Observable();
    const get = fyo.db.get.bind(fyo.db);
    let calls = 0;
    (fyo.db as Any).get = async (...a: Any[]) => {
      if (++calls > 200) {
        throw new Error(`db.get called ${calls} times: ${a[0]} ${a[1]}`);
      }
      return get(...(a as [Any, Any]));
    };
    try {
      const doc = await fyo.doc.getDoc(schemaName, name);
      return { doc, calls, error: '' };
    } catch (e) {
      return { doc: null, calls, error: (e as Error).message };
    } finally {
      (fyo.db as Any).get = get;
    }
  };
  const rows = async (schemaName: string, filters: Record<string, Any>) =>
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      filters,
    })) as Any[];

  test('E: a session with a sale counted 1.00 over: its closing entry drafted', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Cycle Till Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Cycle Tea',
        rate: fyo.pesa(9),
        for: 'Both',
        incomeAccount: (
          (await fyo.db.getAllRaw('Account', {
            fields: ['name'],
            filters: { rootType: 'Income', isGroup: false },
          })) as Any[]
        )[0].name,
      })
      .sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Walk-in Eli',
        role: 'Customer',
        defaultAccount: 'Debtors',
      })
      .sync();
    n.cash = fyo.singles.POSSettings!.cashAccount as string;
    const first = await openTillSession(fyo, {
      cashier: 'Eli',
      openingCount: count(10),
    });
    n.session = first.session;
    const [firstStored] = (await fyo.db.getAllRaw('TillSession', {
      fields: ['expectedFrom', 'expectedAtOpen', 'openingDifference'],
      filters: { name: n.session },
    })) as Any[];
    const firstRead = openingOf(fyo, firstStored);
    t.deepEqual(
      [
        first.expectedAtOpen,
        first.lastClose,
        first.difference,
        firstStored.expectedFrom ?? null,
        firstRead.expectedAtOpen,
        firstRead.openingDifference,
        first.message,
      ],
      [
        null,
        null,
        null,
        null,
        null,
        null,
        "The till's first session: there is no earlier closing count to compare the opening count ($ 10.00) with.",
      ],
      "#73: the till's first session: expectedAtOpen and the difference null; stored with no expectedFrom, read back null (openingOf)"
    );
    const inv = await sale(
      fyo,
      'Walk-in Eli',
      toCalendarDate(new Date())!,
      'Cycle Tea',
      1,
      9,
      n.session
    );
    n.inv = inv.name!;
    n.pay = (
      await paymentFor(fyo, inv, {
        type: 'Receive',
        method: 'Cash',
        cash: n.cash,
        party: 'Walk-in Eli',
        amount: 9,
        session: n.session,
      })
    ).name!;
    await recordClosingCount(fyo, {
      session: n.session,
      closingCount: count(20),
      by: 'Eli',
    });
    const entry = await draftTillClosingEntry(fyo, {
      session: n.session,
      by: 'Eli',
    });
    n.entry = entry.entry!;
    t.ok(
      n.entry && entry.difference.float === 1,
      `expected 19.00, counted 20.00: 1.00 over, entry ${n.entry}`
    );
    t.equal(
      fyo.getField('TillSession', 'closingEntry')?.fieldtype,
      'Data',
      'TillSession.closingEntry is a Data field (the entry links the session)'
    );
  });

  test("E: from an empty cache (agent-dev's probe) the session, its closing entry and its sale load, with few reads", async (t) => {
    for (const [schemaName, name] of [
      ['TillSession', n.session],
      ['JournalEntry', n.entry],
      ['SalesInvoice', n.inv],
      ['Payment', n.pay],
    ]) {
      const cold = await loadCold(schemaName, name);
      t.ok(
        cold.doc?.name === name && cold.calls < 50,
        `${schemaName} ${name}: loaded with ${cold.calls} db.get${
          cold.error ? ` (${cold.error})` : ''
        }`
      );
    }
    const s = await loadCold('TillSession', n.session);
    t.equal(
      s.doc?.closingEntry,
      n.entry,
      'the session holds its closing entry by name'
    );
  });

  test('E: the close route after a refused call rolls back (the cache emptied): requested, approved, posted; the tie equal', async (t) => {
    const refused = await codeOf(() =>
      withDbTransaction(fyo, () =>
        recordClosingCount(fyo, {
          session: n.session,
          closingCount: count(21),
          by: 'Eli',
        })
      )
    );
    t.ok(
      /TILL_SESSION_LOCKED/.test(refused),
      `a second count refused and rolled back: ${refused}`
    );
    const out = await withDbTransaction(fyo, async () => {
      const entry = await draftTillClosingEntry(fyo, {
        session: n.session,
        by: 'Eli',
      });
      const req = await requestTillSessionBatch(fyo, {
        session: n.session,
        draftedBy: 'Eli',
        key: 'cycle-1',
      });
      return { entry, req };
    });
    n.entry = out.entry.entry!;
    t.deepEqual(
      out.req.items.map((i) => i.schemaName),
      ['SalesInvoice', 'Payment', 'JournalEntry'],
      `the closing entry drafted again (${n.entry}) and the batch requested`
    );
    await human(out.req.batch.id);
    fyo.doc.docs = new Observable();
    const posted = await postUiBatch(fyo, out.req.batch.id, 'Eli');
    t.deepEqual(
      [posted.result.posted, posted.result.complete],
      [3, true],
      'posted from an empty cache'
    );
    const tie = await tillSessionTie(fyo, n.session);
    t.ok(
      tie.ties,
      `the tie: ${tie.rows
        .map((r) => `${r.key} ${r.approved}/${r.ledger}`)
        .join('; ')}`
    );
  });

  test("E: closingEntry is refused unless it is the session's own journal entry", async (t) => {
    const other = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: new Date(),
    });
    await other.append('accounts', { account: n.cash, debit: fyo.pesa(1) });
    await other.append('accounts', {
      account: fyo.singles.POSSettings!.cashSurplusAccount as string,
      credit: fyo.pesa(1),
    });
    await other.sync();
    const session = await fyo.doc.getDoc('TillSession', n.session, {
      skipDocumentCache: true,
    });
    for (const [value, why] of [
      [other.name!, 'belongs to no till session'],
      ['JV-NONE', 'is not a journal entry'],
    ]) {
      const refused = await codeOf(() =>
        session.setAndSync({ closingEntry: value })
      );
      t.ok(
        refused.includes(`closing entry ${value} ${why}`),
        `${value}: ${refused}`
      );
    }
    const stored = await fyo.db.getAllRaw('TillSession', {
      fields: ['closingEntry'],
      filters: { name: n.session },
    });
    t.equal(stored[0].closingEntry, n.entry, 'the stored value unchanged');
  });

  test('E: no sales, counted even: closed with nothing to approve and nothing posted; recorded; the tie equal; the next session opens', async (t) => {
    const batches = (await rows('AgentApprovalBatch', {})).length;
    const ledger = (await rows('AccountingLedgerEntry', {})).length;
    const session = (
      await openTillSession(fyo, { cashier: 'Eli', openingCount: count(10) })
    ).session;
    await recordClosingCount(fyo, {
      session,
      closingCount: count(10),
      by: 'Eli',
    });
    const entry = await draftTillClosingEntry(fyo, { session, by: 'Eli' });
    t.equal(entry.entry, null, 'no closing entry (the count is even)');
    const out = await requestOrClose(fyo, {
      session,
      draftedBy: 'Eli',
      key: 'empty-1',
    });
    t.deepEqual(
      [out.batch, out.closed?.session, out.closed?.closedBy],
      [null, session, 'Eli'],
      'closed, no batch'
    );
    const [stored] = await fyo.db.getAllRaw('TillSession', {
      fields: ['status', 'batch'],
      filters: { name: session },
    });
    t.deepEqual(
      [stored.status, stored.batch ?? null],
      ['closed', null],
      'status closed'
    );
    const [audit] = (await fyo.db.getAllRaw('AuditRecord', {
      fields: ['name', 'kind', 'note'],
      filters: { targetName: session, kind: 'TillSessionClosed' },
    })) as Any[];
    t.ok(
      audit?.name === out.closed?.auditRecord &&
        JSON.parse(String(audit.note)).by === 'Eli',
      `recorded: ${String(audit?.name)}`
    );
    t.deepEqual(
      [
        (await rows('AgentApprovalBatch', {})).length,
        (await rows('AccountingLedgerEntry', {})).length,
      ],
      [batches, ledger],
      'no batch requested, nothing posted'
    );
    const tie = await tillSessionTie(fyo, session);
    t.deepEqual([tie.ties, tie.rows.length], [true, 0], 'the tie: equal');
    const again = await codeOf(() =>
      requestOrClose(fyo, { session, draftedBy: 'Eli', key: 'empty-2' })
    );
    t.ok(
      /TILL_SESSION_POSTED .*closed with nothing to post/.test(again),
      `requested again: ${again}`
    );
    const redraft = await codeOf(() =>
      draftTillClosingEntry(fyo, { session, by: 'Eli' })
    );
    t.ok(/TILL_SESSION_POSTED/.test(redraft), `redrafted: ${redraft}`);
    const next = await openTillSession(fyo, {
      cashier: 'Eli',
      openingCount: count(10),
    });
    n.next = next.session;
    t.ok(n.next && n.next !== session, `the next session opens: ${n.next}`);
    t.deepEqual(
      [
        next.lastClose?.session,
        next.lastClose?.closingTotal.float,
        next.lastClose?.cashOut.float,
        next.expectedAtOpen?.float,
        next.difference?.float,
        next.message,
      ],
      [
        session,
        10,
        0,
        10,
        0,
        `The opening count equals the last closing count ($ 10.00, session ${session}).`,
      ],
      '#73: after a session closed with nothing to post, the next is measured against its closing count'
    );
  });

  test('E: no sales, counted short: the batch holds only the closing entry, a Human approves, it posts; the tie equal', async (t) => {
    await recordClosingCount(fyo, {
      session: n.next,
      closingCount: count(9),
      by: 'Eli',
    });
    const entry = await draftTillClosingEntry(fyo, {
      session: n.next,
      by: 'Eli',
    });
    const req = await requestTillSessionBatch(fyo, {
      session: n.next,
      draftedBy: 'Eli',
      key: 'empty-3',
    });
    t.deepEqual(
      req.items.map((i) => `${i.schemaName} ${i.name}`),
      [`JournalEntry ${entry.entry!}`],
      '1.00 short: the closing entry alone'
    );
    await human(req.batch.id);
    const posted = await postUiBatch(fyo, req.batch.id, 'Eli');
    t.ok(posted.result.complete, 'posted');
    const tie = await tillSessionTie(fyo, n.next);
    t.ok(
      tie.ties,
      `the tie: ${tie.rows
        .map((r) => `${r.key} ${r.approved}/${r.ledger}`)
        .join('; ')}`
    );
  });

  test('E: no sales, counted even with cash taken out: the closing entry alone, posted', async (t) => {
    const opened = await openTillSession(fyo, {
      cashier: 'Eli',
      openingCount: count(9),
    });
    const session = opened.session;
    t.deepEqual(
      [
        opened.lastClose?.session,
        opened.lastClose?.cashOut.float,
        opened.expectedAtOpen?.float,
        opened.difference?.float,
      ],
      [n.next, 0, 9, 0],
      "#73: after a session counted 1.00 short, the next is measured against its count (9.00): the short isn't cash taken out"
    );
    n.out = session;
    await recordClosingCount(fyo, {
      session,
      closingCount: count(9),
      by: 'Eli',
    });
    const bank = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountType: 'Bank', isGroup: false },
      })) as Any[]
    )[0].name as string;
    const entry = await draftTillClosingEntry(fyo, {
      session,
      by: 'Eli',
      cashOut: { account: bank, amount: 5 },
    });
    const req = await requestTillSessionBatch(fyo, {
      session,
      draftedBy: 'Eli',
      key: 'empty-4',
    });
    t.deepEqual(
      req.items.map((i) => `${i.schemaName} ${i.name}`),
      [`JournalEntry ${entry.entry!}`],
      '5.00 out to the bank: the closing entry alone'
    );
    await human(req.batch.id);
    t.ok(
      (await postUiBatch(fyo, req.batch.id, 'Eli')).result.complete,
      'posted'
    );
    t.ok((await tillSessionTie(fyo, session)).ties, 'the tie: equal');
  });

  test('E (#73): the next opens against 9.00 − 5.00 taken out = 4.00: counted 6.00, 2.00 more, said in words, stored and recorded; the ledger is information', async (t) => {
    const opened = await openTillSession(fyo, {
      cashier: 'Eli',
      openingCount: count(6),
    });
    n.s6 = opened.session;
    t.deepEqual(
      [
        opened.lastClose?.session,
        opened.lastClose?.closingTotal.float,
        opened.lastClose?.cashOut.float,
        opened.expectedAtOpen?.float,
        opened.difference?.float,
        opened.message,
      ],
      [
        n.out,
        9,
        5,
        4,
        2,
        `The opening count ($ 6.00) is $ 2.00 more than the last closing count less the cash taken out ($ 9.00 − $ 5.00 = $ 4.00, session ${n.out}).`,
      ],
      'measured against the cash the last session left in the till'
    );
    const [stored] = (await fyo.db.getAllRaw('TillSession', {
      fields: [
        'expectedFrom',
        'expectedAtOpen',
        'openingDifference',
        'ledgerAtOpen',
      ],
      filters: { name: n.s6 },
    })) as Any[];
    const read = openingOf(fyo, stored);
    t.deepEqual(
      [
        stored.expectedFrom,
        read.expectedAtOpen?.float,
        read.openingDifference?.float,
        Number(stored.ledgerAtOpen),
      ],
      [n.out, 4, 2, opened.ledgerAtOpen.float],
      'TillSession: expectedFrom the last session, expectedAtOpen 4.00, openingDifference 2.00; ledgerAtOpen kept'
    );
    const [audit] = (await fyo.db.getAllRaw('AuditRecord', {
      fields: ['after'],
      filters: { targetName: n.s6, kind: 'TillSessionOpened' },
    })) as Any[];
    const after = JSON.parse(String(audit.after));
    const num = (v: unknown) => (v == null ? v : Number(v));
    t.deepEqual(
      [
        num(after.expectedAtOpen),
        after.lastClose.session,
        num(after.lastClose.closingTotal),
        num(after.lastClose.cashOut),
        num(after.difference),
      ],
      [4, n.out, 9, 5, 2],
      'the AuditRecord at open: expectedAtOpen, the last close and the difference'
    );
  });

  test('E (#73): counted 1.00 short with 3.00 taken out, posted: the header signed as before; the next is measured against 5.00 − 3.00 = 2.00', async (t) => {
    await recordClosingCount(fyo, {
      session: n.s6,
      closingCount: count(5),
      by: 'Eli',
    });
    const bank = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountType: 'Bank', isGroup: false },
      })) as Any[]
    )[0].name as string;
    n.bank = bank;
    const entry = await draftTillClosingEntry(fyo, {
      session: n.s6,
      by: 'Eli',
      cashOut: { account: bank, amount: 3 },
    });
    t.deepEqual(
      [entry.difference.float, entry.cashOut?.amount.float],
      [-1, 3],
      '1.00 short, 3.00 out: the entry credits the cash account 4.00'
    );
    const req = await requestTillSessionBatch(fyo, {
      session: n.s6,
      draftedBy: 'Eli',
      key: 'opening-73-1',
    });
    await human(req.batch.id);
    t.ok(
      (await postUiBatch(fyo, req.batch.id, 'Eli')).result.complete,
      'posted'
    );
    const batch = (await getBatch(fyo, req.batch.id))!;
    t.deepEqual(
      Object.keys(batch.till ?? {}).sort(),
      [
        'cashAccount',
        'cashShortageAccount',
        'cashSurplusAccount',
        'cashier',
        'closedAt',
        'closingCount',
        'closingEntry',
        'currency',
        'openedAt',
        'openingCount',
        'postedUnder',
        'session',
        'till',
      ],
      'the signed till header (batch-3) is unchanged: it holds neither expectedAtOpen nor the opening difference'
    );
    t.ok(
      batchSignatureValid(APPROVER_TOKEN, batch),
      'the batch signature is valid'
    );
    const next = await openTillSession(fyo, {
      cashier: 'Eli',
      openingCount: count(2),
    });
    n.s7 = next.session;
    t.deepEqual(
      [
        next.lastClose?.closingTotal.float,
        next.lastClose?.cashOut.float,
        next.expectedAtOpen?.float,
        next.difference?.float,
      ],
      [5, 3, 2, 0],
      'cash out = the 4.00 credited to the cash account less the 1.00 short'
    );
    t.ok(
      batchSignatureValid(APPROVER_TOKEN, (await getBatch(fyo, req.batch.id))!),
      'opening the next session leaves the batch signature valid'
    );
    const [s6] = (await fyo.db.getAllRaw('TillSession', {
      fields: ['status', 'expectedFrom', 'expectedAtOpen', 'openingDifference'],
      filters: { name: n.s6 },
    })) as Any[];
    const s6read = openingOf(fyo, s6);
    t.deepEqual(
      [
        s6.status,
        s6.expectedFrom,
        s6read.expectedAtOpen?.float,
        s6read.openingDifference?.float,
      ],
      ['posted', n.out, 4, 2],
      "the opening's figures survive the session's later saves (counted, closing entry, posted)"
    );
  });

  test("E (#73): another till on the same cash account, and cash moved outside the till, don't show as this till's opening difference", async (t) => {
    // The open session s7 closes even (2.00) and closes with nothing to post.
    await recordClosingCount(fyo, {
      session: n.s7,
      closingCount: count(2),
      by: 'Eli',
    });
    const closed = await requestOrClose(fyo, {
      session: n.s7,
      draftedBy: 'Eli',
      key: 'opening-73-2',
    });
    t.equal(closed.closed?.session, n.s7, 'closed with nothing to post');
    await fyo.doc
      .getNewDoc('POSProfile', { name: 'Back Till', inventory: 'Stores' })
      .sync();
    const back = await openTillSession(fyo, {
      till: 'Back Till',
      cashier: 'Bo',
      openingCount: [],
    });
    t.deepEqual(
      [back.expectedAtOpen, back.difference],
      [null, null],
      "Back Till's first session: no difference claimed"
    );
    const inv = await sale(
      fyo,
      'Walk-in Eli',
      toCalendarDate(new Date())!,
      'Cycle Tea',
      1,
      9,
      back.session
    );
    await paymentFor(fyo, inv, {
      type: 'Receive',
      method: 'Cash',
      cash: n.cash,
      party: 'Walk-in Eli',
      amount: 9,
      session: back.session,
    });
    await recordClosingCount(fyo, {
      session: back.session,
      closingCount: count(9),
      by: 'Bo',
    });
    const req = await requestTillSessionBatch(fyo, {
      session: back.session,
      draftedBy: 'Bo',
      key: 'opening-73-3',
    });
    await human(req.batch.id);
    t.ok(
      (await postUiBatch(fyo, req.batch.id, 'Bo')).result.complete,
      "Back Till's 9.00 sale posted to the shared cash account"
    );
    // 4.00 moved from the cash account to the bank outside any till.
    const je = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: day(toCalendarDate(new Date())!),
    });
    await je.append('accounts', { account: n.bank, debit: fyo.pesa(4) });
    await je.append('accounts', { account: n.cash, credit: fyo.pesa(4) });
    await je.sync();
    await tools(fyo).post([je]);

    const front = await openTillSession(fyo, {
      cashier: 'Eli',
      openingCount: count(2),
    });
    t.deepEqual(
      [
        front.lastClose?.session,
        front.expectedAtOpen?.float,
        front.difference?.float,
        front.message,
      ],
      [
        n.s7,
        2,
        0,
        `The opening count equals the last closing count ($ 2.00, session ${n.s7}).`,
      ],
      "the company's till: measured against its own last close (2.00), not Back Till's"
    );
    t.notOk(
      front.ledgerAtOpen.eq(front.expectedAtOpen!),
      `the ledger (${front.ledgerAtOpen.float}) differs (Back Till's 9.00 in, 4.00 out to the bank); before #73 that was the opening difference`
    );
    const back2 = await openTillSession(fyo, {
      till: 'Back Till',
      cashier: 'Bo',
      openingCount: count(9),
    });
    t.deepEqual(
      [
        back2.lastClose?.session,
        back2.expectedAtOpen?.float,
        back2.difference?.float,
      ],
      [back.session, 9, 0],
      'Back Till: measured against its own last close (9.00)'
    );
  });

  test('cleanup E', async () => {
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* Lead r12 (agent-dev's finding 3): a draft return's outstanding in   */
/* the request's projection, as posting applies it (VN)                */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  setupVnTestFyo(fyo, `${__filename}-ret`, { fiscalYear: 2026 });
  const { write, post } = tools(fyo);
  const n: Record<string, string> = {};
  const ITEM = 'Trả Trà';
  const CUSTOMER = 'Khách Trả';
  const human = (id: string) =>
    decideBatch(
      fyo,
      id,
      {
        decision: 'approve',
        approverId: 'Mai',
        approverKind: 'human',
        reason: 'counted',
      },
      APPROVER_TOKEN
    );
  const notes = (total: number) => [
    { denomination: 10000, count: total / 10000 },
  ];
  const outstanding = async (name: string) =>
    Number(
      (
        (await fyo.db.getAllRaw('SalesInvoice', {
          fields: ['outstandingAmount'],
          filters: { name },
        })) as Any[]
      )[0].outstandingAmount as number | string
    );
  /** An earlier sale of 4 × 20,000 = 80,000, 60,000 of it paid, posted. */
  const partlyPaid = async () => {
    await fyo.singles.AccountingSettings!.setAndSync(
      'enablePartialPayment',
      true
    );
    const inv = await sale(fyo, CUSTOMER, '2026-11-20', ITEM, 4, 20000);
    await post([inv]);
    const pay = await paymentFor(fyo, inv, {
      type: 'Receive',
      method: 'Cash',
      cash: n.cash,
      party: CUSTOMER,
      amount: 60000,
    });
    await post([pay]);
    await fyo.singles.AccountingSettings!.setAndSync(
      'enablePartialPayment',
      false
    );
    return inv.name!;
  };
  /** A till return of `quantity` units of `invoice`, attached to `session`. */
  const returnOf = async (
    invoice: string,
    quantity: number,
    session: string
  ) => {
    const inv = await fyo.doc.getDoc('SalesInvoice', invoice);
    const ret = (withReturnReason(await (inv as Any).getReturnDoc())) as Doc;
    await ret.set('date', day(toCalendarDate(new Date())!));
    await (ret.items as Doc[])[0].set('quantity', -quantity);
    return attach(ret, session);
  };
  const refund = (ret: Doc, amount: number, session: string) =>
    paymentFor(fyo, ret, {
      type: 'Pay',
      method: 'Cash',
      cash: n.cash,
      party: CUSTOMER,
      amount,
      session,
    });

  test('F: masters; P2 (80,000) and P3 (80,000), each 60,000 paid, posted; partial payments off', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    n.cash = fyo.singles.POSSettings!.cashAccount as string;
    await fyo.doc
      .getNewDoc('Item', {
        name: ITEM,
        rate: fyo.pesa(20000),
        for: 'Both',
        incomeAccount: accountName('5111'),
      })
      .sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: CUSTOMER,
        role: 'Customer',
        defaultAccount: accountName('131'),
      })
      .sync();
    n.p2 = await partlyPaid();
    n.p3 = await partlyPaid();
    t.deepEqual(
      [await outstanding(n.p2), await outstanding(n.p3)],
      [20000, 20000],
      'each still owes 20,000'
    );
    t.notOk(
      fyo.singles.AccountingSettings!.enablePartialPayment,
      'partial payments are off'
    );
  });

  test('F: 2 of P2 returned (40,000): a 40,000 refund is refused at request, naming the 20,000 it will owe; 20,000 is requested, posted, the tie equal', async (t) => {
    n.s1 = (
      await openTillSession(fyo, {
        cashier: 'Mai',
        openingCount: notes(100000),
      })
    ).session;
    const ret = await returnOf(n.p2, 2, n.s1);
    t.equal(
      (ret.outstandingAmount as Any).float,
      40000,
      "the draft return's stored outstanding: 40,000 (the draft formula)"
    );
    const pay = await refund(ret, 40000, n.s1);
    // The cashier paid out 20,000 (the till's rule): 80,000 counted.
    await recordClosingCount(fyo, {
      session: n.s1,
      closingCount: notes(80000),
      by: 'Mai',
    });
    await draftTillClosingEntry(fyo, { session: n.s1, by: 'Mai' });
    const refused = await codeOf(() =>
      requestTillSessionBatch(fyo, {
        session: n.s1,
        draftedBy: 'Mai',
        key: 'ret-1',
      })
    );
    const fmt = (v: number) => fyo.format(fyo.pesa(v), 'Currency');
    t.ok(
      /TILL_PAYMENT_REFUSED/.test(refused) &&
        refused.includes(
          `${pay.name!}: its rows against ${ret.name!} come to ${fmt(
            40000
          )}, more than the ${fmt(20000)} outstanding when it posts`
        ),
      `40,000 refused: ${refused}`
    );
    // Corrected to what was paid out (verifier-2 r39 note 1: the save-time
    // partial rule no longer refuses a session payment); the closing entry
    // drafted again (even).
    const paid = await fyo.doc.getDoc('Payment', pay.name!, {
      skipDocumentCache: true,
    });
    await paid.set('amount', fyo.pesa(20000));
    await (paid.for as Doc[])[0].set('amount', fyo.pesa(20000));
    await paid.sync();
    const entry = await draftTillClosingEntry(fyo, {
      session: n.s1,
      by: 'Mai',
    });
    t.equal(entry.entry, null, 'expected 80,000, counted 80,000: even');
    const req = await requestTillSessionBatch(fyo, {
      session: n.s1,
      draftedBy: 'Mai',
      key: 'ret-2',
    });
    t.deepEqual(
      req.items.map((i) => i.name),
      [ret.name, paid.name],
      'the return, then its refund'
    );
    await human(req.batch.id);
    const out = await postUiBatch(fyo, req.batch.id, 'Mai');
    t.deepEqual([out.result.posted, out.result.complete], [2, true], 'posted');
    t.deepEqual(
      [await outstanding(n.p2), await outstanding(ret.name!)],
      [0, 0],
      'P2 settled by 20,000 of the return; the rest refunded'
    );
    const tie = await tillSessionTie(fyo, n.s1);
    t.ok(
      tie.ties,
      `the tie: ${tie.rows
        .map((r) => `${r.key} ${r.approved}/${r.ledger}`)
        .join('; ')}`
    );
  });

  test('F: two partial returns of P3 in one session, in order: 1 (20,000) settles what P3 owes, 2 (40,000) are refunded whole; a refund of the first is refused', async (t) => {
    n.s2 = (
      await openTillSession(fyo, {
        cashier: 'Mai',
        openingCount: notes(80000),
      })
    ).session;
    const a = await returnOf(n.p3, 1, n.s2);
    const b = await returnOf(n.p3, 2, n.s2);
    const wrong = await refund(a, 20000, n.s2);
    const right = await refund(b, 40000, n.s2);
    // Paid out 40,000: 40,000 counted.
    await recordClosingCount(fyo, {
      session: n.s2,
      closingCount: notes(40000),
      by: 'Mai',
    });
    await draftTillClosingEntry(fyo, { session: n.s2, by: 'Mai' });
    const refused = await codeOf(() =>
      requestTillSessionBatch(fyo, {
        session: n.s2,
        draftedBy: 'Mai',
        key: 'ret-3',
      })
    );
    const fmt = (v: number) => fyo.format(fyo.pesa(v), 'Currency');
    t.ok(
      refused.includes(
        `${wrong.name!}: its rows against ${a.name!} come to ${fmt(
          20000
        )}, more than the ${fmt(0)} outstanding when it posts`
      ) && !refused.includes(`${right.name!}:`),
      `the first return's refund refused (P3 takes all of it), the second's not: ${refused}`
    );
    await wrong.delete();
    const entry = await draftTillClosingEntry(fyo, {
      session: n.s2,
      by: 'Mai',
    });
    t.equal(entry.entry, null, 'expected 40,000, counted 40,000: even');
    const req = await requestTillSessionBatch(fyo, {
      session: n.s2,
      draftedBy: 'Mai',
      key: 'ret-4',
    });
    await human(req.batch.id);
    const out = await postUiBatch(fyo, req.batch.id, 'Mai');
    t.deepEqual(
      [out.result.posted, out.result.complete],
      [3, true],
      'the two returns and the refund posted'
    );
    t.deepEqual(
      [
        await outstanding(n.p3),
        await outstanding(a.name!),
        await outstanding(b.name!),
      ],
      [0, 0, 0],
      'P3 settled by the first; the second refunded'
    );
    t.ok((await tillSessionTie(fyo, n.s2)).ties, 'the tie: equal');
  });

  test('F: an ordinary batch (no till) with a draft return and its refund: nothing is projected at request; it posts as posting applies the return', async (t) => {
    const p4 = await partlyPaid();
    const inv = await fyo.doc.getDoc('SalesInvoice', p4);
    const ret = (withReturnReason(await (inv as Any).getReturnDoc())) as Doc;
    await ret.set('date', day('2026-11-21'));
    await (ret.items as Doc[])[0].set('quantity', -2);
    await ret.sync();
    const pay = await paymentFor(fyo, ret, {
      type: 'Pay',
      method: 'Cash',
      cash: n.cash,
      party: CUSTOMER,
      amount: 20000,
    });
    const req = await write('request_batch_approval', {
      documents: [
        { schemaName: 'SalesInvoice', name: ret.name },
        { schemaName: 'Payment', name: pay.name },
      ],
    });
    await human(req.batch.id);
    const out = await write('submit_batch', { batchId: req.batch.id });
    t.deepEqual(
      [
        out.posted,
        out.complete,
        await outstanding(p4),
        await outstanding(ret.name!),
      ],
      [2, true, 0, 0],
      'the return and its 20,000 refund posted; both settled'
    );
  });

  test('cleanup F', async () => {
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* Lead r12 item 1: split tender at a till (VN and US)                 */
/* ------------------------------------------------------------------ */
for (const country of ['Vietnam', 'United States'] as const) {
  const vn = country === 'Vietnam';
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  if (vn) setupVnTestFyo(fyo, `${__filename}-split`, { fiscalYear: 2026 });
  const n: Record<string, string> = {};
  // VN: 30,000 = 10,000 cash + 20,000 card; US: 12.00 = 5.00 + 7.00.
  const [price, cashPart, cardPart, shortCard] = vn
    ? [30000, 10000, 20000, 19000]
    : [12, 5, 7, 6];
  const ITEM = 'Split Tea';
  const CUSTOMER = 'Split Walk-in';
  const human = (id: string) =>
    decideBatch(
      fyo,
      id,
      {
        decision: 'approve',
        approverId: 'Sam',
        approverKind: 'human',
        reason: 'counted',
      },
      APPROVER_TOKEN
    );
  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
      })) as Any[]
    )[0].name as string;
  const tender = async (session: string, cash: number, card: number) => {
    const today = toCalendarDate(new Date())!;
    const inv = await sale(fyo, CUSTOMER, today, ITEM, 1, price, session);
    const pays: string[] = [];
    for (const [method, amount, account] of [
      ['Cash', cash, n.cash],
      ['Bank', card, n.bank],
    ] as [string, number, string][]) {
      pays.push(
        (
          await paymentFor(fyo, inv, {
            type: 'Receive',
            method,
            cash: account,
            party: CUSTOMER,
            amount,
            session,
          })
        ).name!
      );
    }
    return { inv, pays };
  };

  test(`${country}: split tender: masters; partial payments off`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    if (!vn) {
      const options = await resolveSetupWizardOptions(fyo, {
        country: 'United States',
        companyName: 'Split Till Co',
        fiscalYearStart: '2026-01-01',
      });
      await setupInstance(':memory:', options, fyo);
    }
    n.cash = fyo.singles.POSSettings!.cashAccount as string;
    n.bank = vn ? accountName('1121-02') : await leaf({ accountType: 'Bank' });
    await fyo.doc
      .getNewDoc('Item', {
        name: ITEM,
        rate: fyo.pesa(price),
        for: 'Both',
        incomeAccount: vn
          ? accountName('5111')
          : await leaf({ rootType: 'Income' }),
      })
      .sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: CUSTOMER,
        role: 'Customer',
        defaultAccount: vn ? accountName('131') : 'Debtors',
      })
      .sync();
    t.notOk(
      fyo.singles.AccountingSettings!.enablePartialPayment,
      'partial payments are off'
    );
  });

  test(`${country}: a non-till batch with a partial payment: refused when approved; one approved before issue 259, when it posts`, async (t) => {
    const { write } = tools(fyo);
    const today = toCalendarDate(new Date())!;
    const inv = await sale(fyo, CUSTOMER, today, ITEM, 1, price);
    const pay = await paymentFor(fyo, inv, {
      type: 'Receive',
      method: 'Cash',
      cash: n.cash,
      party: CUSTOMER,
      amount: cashPart,
    });
    const req = await write('request_batch_approval', {
      documents: [
        { schemaName: 'SalesInvoice', name: inv.name },
        { schemaName: 'Payment', name: pay.name },
      ],
    });
    const refused = await human(req.batch.id).then(
      () => '',
      (error: unknown) => String(error)
    );
    t.match(
      refused,
      /can't be approved: .*partial payments are off/,
      'approving says why it would not post'
    );
    await approvedEarlier(() => human(req.batch.id));
    const out = await write('submit_batch', { batchId: req.batch.id });
    t.ok(
      out.posted === 1 &&
        /partial payments are off/.test(String(out.stoppedAt?.error)),
      `the invoice posts, the partial payment doesn't: ${String(
        out.stoppedAt?.error
      )}`
    );
  });

  test(`${country}: cash + card settling the sale: requested, approved, posted; the tie equal`, async (t) => {
    n.session = (
      await openTillSession(fyo, { cashier: 'Sam', openingCount: [] })
    ).session;
    const { inv, pays } = await tender(n.session, cashPart, cardPart);
    await recordClosingCount(fyo, {
      session: n.session,
      closingCount: [{ denomination: cashPart, count: 1 }],
      by: 'Sam',
    });
    await draftTillClosingEntry(fyo, { session: n.session, by: 'Sam' });
    const req = await requestTillSessionBatch(fyo, {
      session: n.session,
      draftedBy: 'Sam',
      key: `split-${country}-1`,
    });
    await human(req.batch.id);
    // agent-dev's nit: the batch's other payments are matched by the
    // invoice's schema and name.
    const settles = (invoiceType: string) =>
      tillBatchSettles(fyo, {
        payment: pays[0],
        session: n.session,
        invoiceType,
        invoice: inv.name!,
        amount: fyo.pesa(cashPart),
        outstanding: fyo.pesa(price),
      });
    t.deepEqual(
      [await settles('SalesInvoice'), await settles('PurchaseInvoice')],
      [true, false],
      'the split settles the sales invoice; not a purchase invoice of that name'
    );
    const out = await postUiBatch(fyo, req.batch.id, 'Sam');
    t.deepEqual(
      [out.result.posted, out.result.complete],
      [3, true],
      'the invoice and both payments posted'
    );
    const posted = await fyo.doc.getDoc('SalesInvoice', inv.name!, {
      skipDocumentCache: true,
    });
    t.equal(
      (posted.outstandingAmount as Any).float,
      0,
      `${inv.name} settled by ${pays.join(' + ')}`
    );
    const tie = await tillSessionTie(fyo, n.session);
    t.ok(
      tie.ties,
      `the tie: ${tie.rows
        .map((r) => `${r.key} ${r.approved}/${r.ledger}`)
        .join('; ')}`
    );
  });

  test(`${country}: three-way split (cash + card + transfer): each later part settles what the posted ones left (verifier-2 r39)`, async (t) => {
    const session = (
      await openTillSession(fyo, { cashier: 'Sam', openingCount: [] })
    ).session;
    const today = toCalendarDate(new Date())!;
    const inv = await sale(fyo, CUSTOMER, today, ITEM, 1, price, session);
    const parts: [string, number][] = vn
      ? [
          ['Cash', 10000],
          ['Bank', 12000],
          ['Transfer', 8000],
        ]
      : [
          ['Cash', 3],
          ['Bank', 4],
          ['Transfer', 5],
        ];
    const pays: string[] = [];
    for (const [method, amount] of parts) {
      pays.push(
        (
          await paymentFor(fyo, inv, {
            type: 'Receive',
            method,
            cash: method === 'Cash' ? n.cash : n.bank,
            party: CUSTOMER,
            amount,
            session,
          })
        ).name!
      );
    }
    await recordClosingCount(fyo, {
      session,
      closingCount: [{ denomination: parts[0][1], count: 1 }],
      by: 'Sam',
    });
    await draftTillClosingEntry(fyo, { session, by: 'Sam' });
    const req = await requestTillSessionBatch(fyo, {
      session,
      draftedBy: 'Sam',
      key: `split-${country}-3`,
    });
    await human(req.batch.id);
    const out = await postUiBatch(fyo, req.batch.id, 'Sam');
    t.deepEqual(
      [out.result.posted, out.result.complete],
      [4, true],
      `the invoice and ${pays.join(' + ')} posted`
    );
    const posted = await fyo.doc.getDoc('SalesInvoice', inv.name!, {
      skipDocumentCache: true,
    });
    t.equal((posted.outstandingAmount as Any).float, 0, `${inv.name} settled`);
    t.ok((await tillSessionTie(fyo, session)).ties, 'the tie: equal');
  });

  test(`${country}: #87 (verifier-2 r117): approved, then the approver key replaced: unverifiable, refused; the session's batch requested again posts`, async (t) => {
    const session = (
      await openTillSession(fyo, { cashier: 'Sam', openingCount: [] })
    ).session;
    await tender(session, cashPart, cardPart);
    await recordClosingCount(fyo, {
      session,
      closingCount: [{ denomination: cashPart, count: 1 }],
      by: 'Sam',
    });
    await draftTillClosingEntry(fyo, { session, by: 'Sam' });
    const first = await requestTillSessionBatch(fyo, {
      session,
      draftedBy: 'Sam',
      key: `split-${country}-87a`,
    });
    await human(first.batch.id);
    // A made-up replacement key (rule 9: synthetic).
    const REPLACED = 'test-approver-token-till-replaced-987654';
    process.env.PACIOLI_APPROVER_TOKEN = REPLACED;
    try {
      const shown = await describeBatch(
        fyo,
        (await getBatch(fyo, first.batch.id))!,
        { checkCurrent: true }
      );
      t.deepEqual(
        [
          shown.effectiveStatus,
          (shown.decision as Any)?.signatureCheck,
          shown.notCurrent,
        ],
        ['unverifiable', 'earlierKey', []],
        'approved under the earlier key: unverifiable, every item current'
      );
      const refused = await codeOf(() =>
        postUiBatch(fyo, first.batch.id, 'Sam')
      );
      t.ok(
        /^APPROVAL_INVALID/.test(refused) &&
          refused.includes(
            `requests till session ${session}'s batch again (closing)`
          ),
        `posting it: refused, saying to request it again: ${refused}`
      );
      const again = await requestTillSessionBatch(fyo, {
        session,
        draftedBy: 'Sam',
        closedBy: 'Lan Owner',
        key: `split-${country}-87b`,
      });
      t.notEqual(
        again.batch.id,
        first.batch.id,
        'requested again: a new batch (not CONFLICT TILL_BATCH_APPROVED)'
      );
      // #87 S3 (lead r173): the till batch's "asked again".
      const view = async (id: string) =>
        describeBatch(fyo, (await getBatch(fyo, id))!, {
          checkCurrent: false,
        });
      const g = (await view(again.batch.id)).askedAgain;
      t.deepEqual(
        g && { ...g, at: g.at === again.batch.requestedAt },
        {
          by: 'Lan Owner',
          at: true,
          draftedBy: 'Sam',
          earlier: {
            id: first.batch.id,
            status: 'approved',
            signatureCheck: 'earlierKey',
          },
        },
        "the new batch: asked again by Lan, for Sam's draft, after the batch approved with an earlier key"
      );
      t.equal(
        (await view(first.batch.id)).askedAgain,
        null,
        'the first batch: not asked again (it links forward: supersededBy)'
      );
      await decideBatch(
        fyo,
        again.batch.id,
        {
          decision: 'approve',
          approverId: 'Sam',
          approverKind: 'human',
          reason: 'counted',
        },
        REPLACED
      );
      const out = await postUiBatch(fyo, again.batch.id, 'Sam');
      t.deepEqual(
        [out.result.posted, out.result.complete],
        [3, true],
        "approved with today's key, the session's documents post (the invoice and both payments; counted even, no closing entry)"
      );
      t.ok((await tillSessionTie(fyo, session)).ties, 'the tie: equal');
    } finally {
      process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    }
  });

  test(`${country}: core r126 (verifier r97 S4-1): a till batch whose payment changed after the request: approving it is refused, and the cashier requests the session's batch again; restored, it approves and posts`, async (t) => {
    const session = (
      await openTillSession(fyo, { cashier: 'Sam', openingCount: [] })
    ).session;
    await tender(session, cashPart, cardPart);
    await recordClosingCount(fyo, {
      session,
      closingCount: [{ denomination: cashPart, count: 1 }],
      by: 'Sam',
    });
    await draftTillClosingEntry(fyo, { session, by: 'Sam' });
    const req = await requestTillSessionBatch(fyo, {
      session,
      draftedBy: 'Sam',
      key: `split-${country}-r126`,
    });
    const items = await getBatchItems(fyo, req.batch.id);
    const pay = items.find((i) => i.schemaName === 'Payment')!;
    const doc = await fyo.doc.getDoc('Payment', pay.name, {
      skipDocumentCache: true,
    });
    const was = doc.referenceId as string | null;
    await doc.set('referenceId', 'EDITED-AFTER-REQUEST (synthetic)');
    await doc.sync();
    const refused = await codeOf(() => human(req.batch.id));
    t.ok(
      /^APPROVAL_STALE /.test(refused) &&
        refused.includes(`Payment ${pay.name}: changed`) &&
        refused.endsWith(
          `Nothing was approved; the cashier requests till session ${session}'s batch again (closing).`
        ),
      `refused, the till's own way out: ${refused}`
    );
    t.equal(
      (await getBatch(fyo, req.batch.id))?.status,
      'pending',
      'nothing approved'
    );
    // Restored, so the session posts and the next test can open one.
    await doc.set('referenceId', was);
    await doc.sync();
    await human(req.batch.id);
    const out = await postUiBatch(fyo, req.batch.id, 'Sam');
    t.equal(out.result.complete, true, 'restored: approved and posted');
  });

  test(`${country}: cash + card short of the sale is refused at request, naming the shortfall and the setting`, async (t) => {
    const session = (
      await openTillSession(fyo, { cashier: 'Sam', openingCount: [] })
    ).session;
    const { inv, pays } = await tender(session, cashPart, shortCard);
    await recordClosingCount(fyo, {
      session,
      closingCount: [{ denomination: cashPart, count: 1 }],
      by: 'Sam',
    });
    await draftTillClosingEntry(fyo, { session, by: 'Sam' });
    const refused = await codeOf(() =>
      requestTillSessionBatch(fyo, {
        session,
        draftedBy: 'Sam',
        key: `split-${country}-2`,
      })
    );
    const fmt = (v: number) => fyo.format(fyo.pesa(v), 'Currency');
    t.ok(
      /TILL_PAYMENT_REFUSED/.test(refused) &&
        refused.includes(
          `${inv.name} is paid ${fmt(cashPart + shortCard)} of ${fmt(
            price
          )} by ${pays.join(' + ')} (${fmt(
            price - cashPart - shortCard
          )} short), and partial payments are off (Accounting Settings: Enable Partial Payment)`
        ),
      `refused: ${refused}`
    );
  });

  test(`cleanup split ${country}`, async () => {
    await fyo.close();
  });
}
