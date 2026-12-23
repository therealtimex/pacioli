/**
 * Pacioli (#21, lead core2-task r11, part A): the till session core.
 *
 * - Open: a group cash account refused naming POSSettings.cashAccount; the
 *   default is a non-group Cash account; the opening count against the
 *   cash account's balance; a second open session refused; audit records.
 * - Session drafts carry the session id; after the closing count a new
 *   draft can't join it, an existing one still saves.
 * - Expected per method: opening + payments in − refunds out.
 * - Discard: a same-session sale's drafts are deleted, and recorded.
 * - Pending reads: stock available, a coupon's uses, loyalty redeemable.
 *
 * All names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import {
  pendingSessionRedemptions,
  redeemableLoyaltyPoints,
  validateCouponCode,
} from 'models/helpers';
import { AppliedCouponCodes } from 'models/baseModels/AppliedCouponCodes/AppliedCouponCodes';
import { SalesInvoice } from 'models/baseModels/SalesInvoice/SalesInvoice';
import { stockBalance } from 'models/inventory/stockReads';
import { postingContent } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import {
  discardTillSale,
  expectedPerMethod,
  openTillSession,
  recordClosingCount,
  sessionDocuments,
  tillDenominations,
  TillSessionStatus,
  unpostedSessionWords,
} from '../tillSessionCore';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function refusal(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    return `${String((e as Any).code ?? '')} ${String((e as Error).message)}`;
  }
  return '';
}

const day = (d: string) => new Date(`${d}T00:00:00`);
// Rows written below the documents need their meta fields.
const meta = () => ({
  created: new Date().toISOString(),
  createdBy: 'test',
  modified: new Date().toISOString(),
  modifiedBy: 'test',
});

{
  const fyo: Fyo = getTestFyo();
  const ITEM = 'Till Mug';
  const PLACE = 'Front Store';
  const CUSTOMER = 'Walk-in Kim';
  const s: Record<string, string> = {};

  async function sale(
    session: string,
    quantity: number,
    extra: Record<string, unknown> = {}
  ) {
    const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: CUSTOMER,
      date: day('2026-05-04'),
      isPOS: true,
      tillSession: session,
      ...extra,
    });
    await inv.append('items', { item: ITEM, quantity, rate: fyo.pesa(12) });
    await inv.sync();
    const shp = fyo.doc.getNewDoc(ModelNameEnum.Shipment, {
      party: CUSTOMER,
      date: day('2026-05-04'),
      backReference: inv.name,
      tillSession: session,
    });
    await shp.append('items', {
      item: ITEM,
      location: PLACE,
      quantity,
      rate: fyo.pesa(12),
    });
    await shp.sync();
    const pay = await payment(session, 'Receive', inv.grandTotal as Any, inv);
    return { inv, shp, pay };
  }

  async function payment(
    session: string,
    type: 'Receive' | 'Pay',
    amount: Any,
    inv?: Doc
  ) {
    const pay = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
      party: CUSTOMER,
      date: day('2026-05-04'),
      paymentType: type,
      paymentMethod: 'Cash',
      tillSession: session,
      ...(type === 'Receive'
        ? { account: 'Debtors', paymentAccount: 'Cash' }
        : { account: 'Cash', paymentAccount: 'Debtors' }),
      amount,
    });
    if (inv) {
      await pay.append('for', {
        referenceType: ModelNameEnum.SalesInvoice,
        referenceName: inv.name,
        amount,
      });
    }
    await pay.sync();
    return pay;
  }

  test('US: setup, a stocked item with 10 in the store, a customer', async (t) => {
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Till Test Shop',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await fyo.doc.getNewDoc(ModelNameEnum.Location, { name: PLACE }).sync();
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name: ITEM,
        rate: fyo.pesa(12),
        for: 'Both',
        trackItem: true,
        incomeAccount: (
          (await fyo.db.getAllRaw(ModelNameEnum.Account, {
            fields: ['name'],
            filters: { rootType: 'Income', isGroup: false },
          })) as { name: string }[]
        )[0].name,
      })
      .sync();
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, {
        name: CUSTOMER,
        role: 'Both',
        defaultAccount: 'Debtors',
      })
      .sync();
    const pr = fyo.doc.getNewDoc(ModelNameEnum.PurchaseReceipt, {
      party: CUSTOMER,
      date: day('2026-05-01'),
    });
    await pr.append('items', {
      item: ITEM,
      location: PLACE,
      quantity: 10,
      rate: fyo.pesa(5),
    });
    await pr.sync();
    await pr.submit();
    // A sale posted before the session (returned in it).
    const old = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: CUSTOMER,
      date: day('2026-05-02'),
    });
    await old.append('items', { item: ITEM, quantity: 2, rate: fyo.pesa(12) });
    await old.sync();
    await old.submit();
    s.old = old.name!;
    // Paid in cash then: Cash's balance is 24.
    const paid = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
      party: CUSTOMER,
      date: day('2026-05-02'),
      paymentType: 'Receive',
      paymentMethod: 'Cash',
      account: 'Debtors',
      paymentAccount: 'Cash',
      amount: fyo.pesa(24),
    });
    await paid.append('for', {
      referenceType: ModelNameEnum.SalesInvoice,
      referenceName: old.name,
      amount: fyo.pesa(24),
    });
    await paid.sync();
    await paid.submit();
    // POSSettings' form requires fields a test doesn't use: written below it.
    await fyo.db.update(ModelNameEnum.POSSettings, {
      inventory: PLACE,
    });
    await fyo.singles.POSSettings!.load();
    t.equal(
      fyo.singles.POSSettings!.cashAccount,
      'Cash',
      'at setup the till cash account is "Cash", a non-group Cash account'
    );
    t.ok(
      !!(await fyo.getValue(ModelNameEnum.Account, 'Cash In Hand', 'isGroup')),
      '"Cash In Hand" (Frappe Books\' old default) is a group'
    );
  });

  test("denominations: the built-in set for the currency, or the till's own", async (t) => {
    const builtIn = await tillDenominations(fyo);
    t.deepEqual(
      [builtIn.currency, builtIn.denominations.slice(0, 3)],
      ['USD', ['100', '50', '20']],
      `USD's built-in set, largest first (${builtIn.denominations.join(', ')})`
    );
    const till = fyo.doc.getNewDoc(ModelNameEnum.POSProfile, {
      name: 'Till Two',
      inventory: PLACE,
    });
    await till.append('denominations', { denomination: fyo.pesa(5) });
    await till.append('denominations', { denomination: fyo.pesa(50) });
    await till.sync();
    t.deepEqual(
      (await tillDenominations(fyo, 'Till Two')).denominations,
      ['50.00', '5.00'],
      "Till Two's own set, largest first"
    );
  });

  test('open: a group cash account is refused naming the setting; the default is a non-group Cash account', async (t) => {
    const setCash = async (cashAccount: string) => {
      await fyo.db.update(ModelNameEnum.POSSettings, {
        cashAccount,
      });
      await fyo.singles.POSSettings!.load();
    };
    // Frappe Books' default, stored by a company made before (a group).
    await setCash('Cash In Hand');
    const group = await refusal(() =>
      openTillSession(fyo, {
        cashier: 'Kim',
        openingCount: [{ denomination: 10, count: 5 }],
      })
    );
    t.ok(
      /^CASH_ACCOUNT_IS_GROUP POSSettings\.cashAccount is Cash In Hand, a group account/.test(
        group
      ),
      `refused: ${group}`
    );
    await setCash('Cash');
    const opened = await openTillSession(fyo, {
      cashier: 'Kim',
      openingCount: [
        { denomination: 20, count: 2 },
        { denomination: 5, count: 2 },
      ],
      at: new Date('2026-05-04T08:00:00Z'),
    });
    s.one = opened.session;
    t.deepEqual(
      [
        opened.session,
        opened.cashAccount,
        opened.openingTotal.float,
        opened.ledgerAtOpen.float,
        opened.expectedAtOpen,
        opened.difference,
      ],
      ['TILL-0001', 'Cash', 50, 24, null, null],
      "TILL-0001 on Cash: 50 counted, the ledger 24 (information); #73: the till's first session, so no difference is claimed"
    );
    t.equal(
      opened.message,
      "The till's first session: there is no earlier closing count to compare the opening count ($ 50.00) with.",
      'said in words'
    );
    const audit = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
      fields: ['kind', 'targetName'],
      filters: { kind: 'TillSessionOpened' },
    })) as Any[];
    t.deepEqual(
      audit.map((a) => a.targetName),
      ['TILL-0001'],
      'an AuditRecord at open'
    );
  });

  test('a second open session on the same till is refused', async (t) => {
    const again = await refusal(() =>
      openTillSession(fyo, {
        cashier: 'Lee',
        openingCount: [],
      })
    );
    t.equal(
      again,
      'TILL_SESSION_OPEN The till already has session TILL-0001 (still open); it must post before another opens.',
      'refused, the status in words'
    );
  });

  test('#73 (lead r88): the opening refusal words each unposted status, never the raw one', async (t) => {
    const want: [TillSessionStatus, string][] = [
      ['open', 'still open'],
      ['closingRequested', 'waiting for approval'],
      ['approved', 'approved, not posted yet'],
      ['rejected', 'its closing was rejected; close it again'],
    ];
    const got: [string, string][] = [];
    for (const [status] of want) {
      await fyo.db.update(ModelNameEnum.TillSession, {
        name: 'TILL-0001',
        status,
      });
      got.push([
        status,
        await refusal(() =>
          openTillSession(fyo, { cashier: 'Lee', openingCount: [] })
        ),
      ]);
    }
    await fyo.db.update(ModelNameEnum.TillSession, {
      name: 'TILL-0001',
      status: 'open',
    });
    t.deepEqual(
      got,
      want.map(([status, words]) => [
        status,
        `TILL_SESSION_OPEN The till already has session TILL-0001 (${words}); it must post before another opens.`,
      ]),
      'open, closingRequested, approved, rejected: each in words'
    );
    t.ok(
      got.every(([status, text]) => !text.includes(`(${status})`)),
      'no raw status in the text'
    );
    t.equal(
      unpostedSessionWords('unknown' as TillSessionStatus),
      'not posted yet',
      'a status with no words still never shows itself'
    );
  });

  test("sales: drafts carry the session id; stock available counts the session's pending shipments", async (t) => {
    const a = await sale(s.one, 3);
    const b = await sale(s.one, 2);
    s.saleA = a.inv.name!;
    s.saleB = b.inv.name!;
    s.payB = b.pay.name!;
    s.shpB = b.shp.name!;
    const docs = await sessionDocuments(fyo, s.one);
    t.equal(docs.length, 6, 'two sales: invoice, shipment, payment each');
    const posted = await stockBalance(fyo, {
      asOf: '2026-05-31',
      item: ITEM,
      location: PLACE,
    });
    const available = await stockBalance(fyo, {
      asOf: '2026-05-31',
      item: ITEM,
      location: PLACE,
      pendingSession: s.one,
    });
    t.deepEqual(
      [posted.rows[0].quantity, available.rows[0].quantity],
      [10, 5],
      'posted 10; available to the till 10 − 3 − 2 = 5'
    );
  });

  test('expected per method: opening + payments in − refunds out', async (t) => {
    // A return of an earlier posted sale, and its refund, in the session.
    const old = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, s.old);
    const ret = (withReturnReason(await (old as Any).getReturnDoc())) as Doc;
    await ret.set('date', day('2026-05-04'));
    await ret.set('tillSession', s.one);
    await (ret.items as Doc[])[0].set('quantity', -1);
    await ret.sync();
    const refund = await payment(s.one, 'Pay', fyo.pesa(12), ret);
    t.equal(refund.paymentType, 'Pay', 'the refund is a payment out');
    const rows = await expectedPerMethod(fyo, s.one);
    t.deepEqual(
      rows.map((r) => [
        r.method,
        r.type,
        r.opening.float,
        r.taken.float,
        r.refunded.float,
        r.expected.float,
      ]),
      [['Cash', 'Cash', 50, 60, 12, 98]],
      'Cash: 50 + 36 + 24 − 12 = 98'
    );
  });

  test('discard: a same-session sale is deleted with its drafts, and recorded', async (t) => {
    const out = await discardTillSale(fyo, {
      session: s.one,
      invoice: s.saleB,
      by: 'Kim',
      reason: 'customer changed their mind',
    });
    t.deepEqual(
      out.discarded.map((d) => d.name).sort(),
      [s.payB, s.saleB, s.shpB].sort(),
      'its payment, shipment and invoice'
    );
    t.notOk(
      await fyo.db.exists(ModelNameEnum.SalesInvoice, s.saleB),
      'the invoice is gone'
    );
    const audit = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
      fields: ['name', 'before', 'note'],
      filters: { kind: 'TillSaleDiscarded' },
    })) as Any[];
    t.equal(audit.length, 1, 'an AuditRecord');
    const seriesEvents = await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
      fields: ['after'],
      filters: { kind: 'NumberSeriesDiscarded' },
    });
    t.deepEqual(
      seriesEvents
        .map((r: Any) => {
          const e = JSON.parse(r.after);
          return [e.name, e.by, e.reason];
        })
        .sort(),
      [s.payB, s.saleB, s.shpB]
        .map((name) => [name, 'Kim', 'customer changed their mind'])
        .sort(),
      '#81: every discarded till draft keeps who and why'
    );
    t.ok(
      JSON.parse(audit[0].before).some((d: Any) => d.name === s.saleB) &&
        /changed their mind/.test(audit[0].note),
      'naming what was discarded and why'
    );
    const rows = await expectedPerMethod(fyo, s.one);
    t.equal(rows[0].expected.float, 74, 'expected cash: 50 + 36 − 12 = 74');
  });

  test("a payment for two sales: discarding one is refused, naming the other; a cancelled payment isn't expected; a draft in an approval isn't discarded (verifier-2 r35 item 3, notes 2–3)", async (t) => {
    const expectedCash = async () =>
      (await expectedPerMethod(fyo, s.one))[0].expected.float;
    const e0 = await expectedCash();
    const inv = async () => {
      const d = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
        party: CUSTOMER,
        date: day('2026-05-04'),
        isPOS: true,
        tillSession: s.one,
      });
      await d.append('items', { item: ITEM, quantity: 1, rate: fyo.pesa(12) });
      await d.sync();
      return d;
    };
    const a = await inv();
    const b = await inv();
    const shared = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
      party: CUSTOMER,
      date: day('2026-05-04'),
      paymentType: 'Receive',
      paymentMethod: 'Cash',
      account: 'Debtors',
      paymentAccount: 'Cash',
      amount: fyo.pesa(24),
      tillSession: s.one,
    });
    for (const x of [a, b]) {
      await shared.append('for', {
        referenceType: ModelNameEnum.SalesInvoice,
        referenceName: x.name,
        amount: fyo.pesa(12),
      });
    }
    await shared.sync();
    t.equal(
      await expectedCash(),
      e0 + 24,
      `expected cash with the basket: ${e0 + 24}`
    );
    const refused = await refusal(() =>
      discardTillSale(fyo, { session: s.one, invoice: a.name!, by: 'Kim' })
    );
    t.ok(
      refused.startsWith('PAYMENT_SHARED') &&
        refused.includes(`its payment ${shared.name} also pays ${b.name}`),
      `refused: ${refused}`
    );
    t.deepEqual(
      [
        await expectedCash(),
        await fyo.db.exists(ModelNameEnum.Payment, shared.name!),
        await fyo.db.exists(ModelNameEnum.SalesInvoice, a.name!),
      ],
      [e0 + 24, true, true],
      'nothing discarded; expected cash unchanged'
    );
    // A cancelled payment of the session (as a posted one cancelled later).
    await fyo.db.update(ModelNameEnum.Payment, {
      name: shared.name!,
      cancelled: true,
    } as Any);
    t.equal(await expectedCash(), e0, 'a cancelled payment is not expected');
    await fyo.db.update(ModelNameEnum.Payment, {
      name: shared.name!,
      cancelled: false,
    } as Any);
    // A draft held by an approval that can still post it isn't discarded
    // (b, once the shared payment is gone).
    await (
      await fyo.doc.getDoc(ModelNameEnum.Payment, shared.name!, {
        skipDocumentCache: true,
      })
    ).delete();
    await fyo.db.insert('AgentApproval', {
      ...meta(),
      name: 'APR-9001',
      referenceType: ModelNameEnum.SalesInvoice,
      referenceName: b.name,
      action: 'submit',
      status: 'pending',
      contentHash: 'x',
      snapshot: '{}',
      requestedBy: 'agent',
      requestReason: 'test',
    } as Any);
    const held = await refusal(() =>
      discardTillSale(fyo, { session: s.one, invoice: b.name!, by: 'Kim' })
    );
    t.ok(
      held.startsWith('IN_APPROVAL') && held.includes('approval APR-9001'),
      `in an approval: ${held}`
    );
    await fyo.db.delete('AgentApproval', 'APR-9001');
    // Out of the way of the closing figures below.
    for (const d of [a, b]) {
      await (
        await fyo.doc.getDoc(d.schemaName, d.name!, { skipDocumentCache: true })
      ).delete();
    }
    t.equal(await expectedCash(), e0, 'back as before');
  });

  test("cash tendered (lead r13 item 2): stored on the session's cash payment, the change computed, neither in the content nor posted; refused below the amount, outside a till, on a refund and on a non-cash method", async (t) => {
    const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: CUSTOMER,
      date: day('2026-05-04'),
      isPOS: true,
      tillSession: s.one,
    });
    await inv.append('items', { item: ITEM, quantity: 1, rate: fyo.pesa(12) });
    await inv.sync();
    const cash = (
      over: Record<string, unknown> = {},
      tendered: number | null = 20
    ) => {
      const pay = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
        party: CUSTOMER,
        date: day('2026-05-04'),
        paymentType: 'Receive',
        paymentMethod: 'Cash',
        account: 'Debtors',
        paymentAccount: 'Cash',
        amount: fyo.pesa(12),
        tillSession: s.one,
        ...(tendered === null ? {} : { cashTendered: fyo.pesa(tendered) }),
        ...over,
      });
      return pay;
    };
    const withRow = async (pay: Doc) => {
      await pay.append('for', {
        referenceType: ModelNameEnum.SalesInvoice,
        referenceName: inv.name,
        amount: fyo.pesa(12),
      });
      return pay;
    };

    const pay = await withRow(cash());
    await pay.sync();
    const stored = await fyo.doc.getDoc(ModelNameEnum.Payment, pay.name!, {
      skipDocumentCache: true,
    });
    t.deepEqual(
      [(stored.cashTendered as Any).float, (stored.cashChange as Any)?.float],
      [20, 8],
      'stored: 20.00 tendered for 12.00; the change, 8.00, computed on load'
    );
    t.deepEqual(
      Object.keys(postingContent(stored)).filter((k) => /cash/i.test(k)),
      [],
      'neither is in the posting content'
    );
    const plain = await withRow(cash({}, null));
    t.deepEqual(
      { ...postingContent(stored), name: null },
      { ...postingContent(plain), name: null },
      'so the content (and its hash) is what it is without it'
    );
    const lines = (await (stored as Any).getPosting()).entries as Any[];
    t.deepEqual(
      lines
        .filter((l) => l.account === 'Cash')
        .map((l) => [l.debit.float, l.credit.float]),
      [[12, 0]],
      'it posts the 12.00 kept, not the 20.00 handed over'
    );
    const raw = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
      fields: ['cashTendered'],
      filters: { name: pay.name! },
    })) as Any[];
    t.equal(Number(raw[0].cashTendered), 20, 'the column holds 20');

    const short = await refusal(async () =>
      (await withRow(cash({}, 10))).sync()
    );
    t.ok(
      /cash tendered, .*10\.00, is less than the payment's .*12\.00/.test(
        short
      ),
      `below the amount: ${short}`
    );
    const exact = await withRow(cash({}, 12));
    await exact.sync();
    t.equal(
      (exact.cashChange as Any).float,
      0,
      'exactly the amount: no change'
    );
    await exact.delete();
    const outside = await refusal(async () =>
      (await withRow(cash({ tillSession: null }))).sync()
    );
    t.ok(
      outside.includes("till session's cash payment only"),
      `outside a till: ${outside}`
    );
    const card = await refusal(async () =>
      (
        await withRow(
          cash({
            paymentMethod: 'Bank',
            clearanceDate: day('2026-05-04'),
            referenceId: 'CARD-1',
          })
        )
      ).sync()
    );
    t.ok(card.includes('Bank is not cash'), `not cash: ${card}`);
    // The session's return (the expected-per-method test) and a refund of it.
    const ret = (
      (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
        fields: ['name', 'returnAgainst'],
        filters: { tillSession: s.one },
      })) as { name: string; returnAgainst: string | null }[]
    ).find((r) => r.returnAgainst)!;
    const refundPay = cash({
      paymentType: 'Pay',
      account: 'Cash',
      paymentAccount: 'Debtors',
    });
    await refundPay.append('for', {
      referenceType: ModelNameEnum.SalesInvoice,
      referenceName: ret.name,
      amount: fyo.pesa(12),
    });
    const refund = await refusal(() => refundPay.sync());
    t.ok(refund.includes('a refund has no cash tendered'), `refund: ${refund}`);
    await pay.delete();
    await inv.delete();
  });

  test('due dates (lead r14, #45): a till sale has none, even with a default; one set on it is refused', async (t) => {
    const settings = fyo.singles.AccountingSettings!;
    await settings.setAndSync({ salesPaymentTermDays: 30 });
    const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: CUSTOMER,
      date: day('2026-05-04'),
      isPOS: true,
      tillSession: s.one,
    });
    await inv.append('items', { item: ITEM, quantity: 1, rate: fyo.pesa(12) });
    await inv.sync();
    t.equal(
      inv.dueDate ?? null,
      null,
      'a till sale with a 30-day default: no due date'
    );
    const outside = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: CUSTOMER,
      date: day('2026-05-04'),
    });
    await outside.append('items', {
      item: ITEM,
      quantity: 1,
      rate: fyo.pesa(12),
    });
    await outside.sync();
    t.ok(outside.dueDate, 'the same sale outside the till: due by the default');
    await inv.set('dueDate', day('2026-06-03'));
    const refused = await refusal(() => inv.sync());
    t.ok(refused.includes('A till sale has no due date'), refused);
    await outside.delete();
    await fyo.db.delete('AccountingSettings', 'salesPaymentTermDays');
    await settings.load();
    const fresh = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, inv.name!, {
      skipDocumentCache: true,
    });
    await fresh.delete();
  });

  test('closing count: expected and the difference; a new draft then belongs to the next session', async (t) => {
    const closing = await recordClosingCount(fyo, {
      session: s.one,
      closingCount: [
        { denomination: 20, count: 3 },
        { denomination: 10, count: 1 },
        { denomination: 1, count: 3 },
      ],
      by: 'Kim',
    });
    t.deepEqual(
      [
        closing.closingTotal.float,
        closing.expectedCash.float,
        closing.difference.float,
      ],
      [73, 74, -1],
      'counted 73, expected 74: 1 short'
    );
    const late = await refusal(() => sale(s.one, 1));
    t.ok(
      /^TILL_SESSION_CLOSED Till session TILL-0001 has been counted for closing/.test(
        late
      ),
      `a sale drafted now: ${late}`
    );
    const a = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, s.saleA);
    await a.set('terms', 'Thank you');
    await a.sync();
    t.pass('an existing draft of the session still saves');
    const counted = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
      fields: ['after'],
      filters: { kind: 'TillSessionCounted' },
    })) as Any[];
    t.equal(
      JSON.parse(counted[0].after).difference,
      fyo.pesa(-1).store,
      'an AuditRecord with the difference'
    );
    const discard = await refusal(() =>
      discardTillSale(fyo, { session: s.one, invoice: s.saleA, by: 'Kim' })
    );
    t.ok(/^TILL_SESSION_LOCKED/.test(discard), `no discard now: ${discard}`);
  });

  test("a saved draft can't be moved into or out of a counted session (verifier-2 r35 item 2)", async (t) => {
    const expectedCash = async () =>
      (await expectedPerMethod(fyo, s.one))[0].expected.float;
    const e0 = await expectedCash();
    const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: CUSTOMER,
      date: day('2026-05-04'),
    });
    await inv.append('items', { item: ITEM, quantity: 1, rate: fyo.pesa(12) });
    await inv.sync();
    const pay = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
      party: CUSTOMER,
      date: day('2026-05-04'),
      paymentType: 'Receive',
      paymentMethod: 'Cash',
      account: 'Debtors',
      paymentAccount: 'Cash',
      amount: fyo.pesa(12),
    });
    await pay.append('for', {
      referenceType: ModelNameEnum.SalesInvoice,
      referenceName: inv.name,
      amount: fyo.pesa(12),
    });
    await pay.sync();
    for (const d of [inv, pay]) {
      const moved = await refusal(async () => {
        await d.set('tillSession', s.one);
        await d.sync();
      });
      t.ok(
        /^TILL_SESSION_CLOSED Till session TILL-0001 has been counted for closing/.test(
          moved
        ),
        `${d.schemaName} saved without a session, moved in: ${moved}`
      );
    }
    t.equal(await expectedCash(), e0, `expected cash unchanged: ${e0}`);
    const a = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, s.saleA, {
      skipDocumentCache: true,
    });
    const out = await refusal(async () => {
      await a.set('tillSession', null);
      await a.sync();
    });
    t.ok(
      /^TILL_SESSION_CLOSED .* belongs to till session TILL-0001, which has been counted for closing/.test(
        out
      ),
      `a session draft taken out: ${out}`
    );
  });

  test('a coupon at its limit is refused on a second pending draft of the session', async (t) => {
    await fyo.db.insert(ModelNameEnum.PricingRule, {
      ...meta(),
      name: 'PRLE-TILL',
      title: 'Till offer',
      numberSeries: 'PRLE-',
      discountType: 'Price Discount',
      priority: '1',
      roundingMethod: 'Round',
      isCouponCodeBased: true,
    } as Any);
    await fyo.db.insert(ModelNameEnum.CouponCode, {
      ...meta(),
      name: 'TILLONCE',
      couponName: 'till once',
      isEnabled: true,
      pricingRule: 'PRLE-TILL',
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      maximumUse: 1,
      used: 0,
    } as Any);
    const two = await openTillSession(fyo, {
      till: null,
      cashier: 'Kim',
      openingCount: [],
    }).catch((e) => e as Error);
    t.ok(
      two instanceof Error && /TILL-0001/.test(two.message),
      'TILL-0001 has not posted, so a new session waits (part B posts it)'
    );
    // One pending sale of TILL-0001 uses the code (a row put in place).
    await fyo.db.insert(ModelNameEnum.AppliedCouponCodes, {
      name: 'tillonce-row',
      parent: s.saleA,
      parentSchemaName: ModelNameEnum.SalesInvoice,
      parentFieldname: 'coupons',
      coupons: 'TILLONCE',
      idx: 0,
    } as Any);
    const second = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: CUSTOMER,
      tillSession: s.one,
    }) as SalesInvoice;
    const row = (await second.append('coupons', {})) as unknown;
    const refused = await refusal(() =>
      validateCouponCode(
        (second.coupons as AppliedCouponCodes[])[0] ?? (row as Any),
        'TILLONCE',
        second
      )
    );
    t.ok(
      refused.includes(
        "Coupon TILLONCE can be used 1 times: 0 posted and 1 in sales waiting at a till."
      ),
      `refused: ${refused}`
    );
    const outside = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: CUSTOMER,
    }) as SalesInvoice;
    await outside.append('coupons', {});
    const other = await refusal(() =>
      validateCouponCode(
        (outside.coupons as AppliedCouponCodes[])[0],
        'TILLONCE',
        outside
      )
    );
    // Issue 327: the customer at the till has paid with it.
    t.ok(
      other.includes('1 in sales waiting at a till'),
      `the pending use counts outside its session too: ${other}`
    );
  });

  test('cleanup US', async () => {
    await fyo.close();
  });
}

{
  const fyo: Fyo = getTestFyo();
  const s: Record<string, string> = {};

  test('VN: setup, loyalty: Khách Thân earns 2,000 points', async (t) => {
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Cửa hàng Quầy Thử',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    const acc = async (n: string) =>
      (
        (await fyo.db.getAllRaw(ModelNameEnum.Account, {
          fields: ['name'],
          filters: { accountNumber: n },
        })) as { name: string }[]
      )[0].name;
    s.cash = await acc('1111');
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name: 'Bánh Quầy',
        rate: fyo.pesa(40000),
        for: 'Both',
        incomeAccount: await acc('5111'),
      })
      .sync();
    const lp = fyo.doc.getNewDoc(ModelNameEnum.LoyaltyProgram, {
      name: 'Điểm Quầy',
      isEnabled: true,
      fromDate: day('2026-01-01'),
      toDate: day('2026-12-31'),
      conversionFactor: 1,
      expenseAccount: await acc('6421'),
    });
    await lp.append('collectionRules', {
      tierName: 'Bạc',
      collectionFactor: 0.05,
      minimumTotalSpent: 1,
    });
    await lp.sync();
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, {
        name: 'Khách Thân',
        role: 'Customer',
        defaultAccount: await acc('131'),
      })
      .sync();
    const party = await fyo.doc.getDoc(ModelNameEnum.Party, 'Khách Thân');
    await party.setAndSync('loyaltyProgram', 'Điểm Quầy');
    const earn = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: 'Khách Thân',
      date: day('2026-05-02'),
    });
    await earn.append('items', {
      item: 'Bánh Quầy',
      quantity: 1,
      rate: fyo.pesa(40000),
    });
    await earn.sync();
    await earn.submit();
    t.equal(
      await redeemableLoyaltyPoints(fyo, 'Khách Thân', '2026-05-04'),
      2000,
      '2,000 points redeemable'
    );
  });

  test('VN: open on 1111 by default (111 is a group); a first session states no difference (#73)', async (t) => {
    const opened = await openTillSession(fyo, {
      cashier: 'Lan',
      openingCount: [{ denomination: 500000, count: 1 }],
    });
    s.one = opened.session;
    t.deepEqual(
      [opened.cashAccount, opened.ledgerAtOpen.float, opened.difference],
      [s.cash, 0, null],
      "1111; #73: the till's first session, so no difference is claimed (its balance 0, information)"
    );
  });

  test('VN: loyalty at its balance is refused on a second pending draft of the session', async (t) => {
    const draft = async (points: number, session?: string) => {
      const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
        party: 'Khách Thân',
        date: day('2026-05-04'),
        ...(session ? { tillSession: session, isPOS: true } : {}),
      });
      await inv.append('items', {
        item: 'Bánh Quầy',
        quantity: 1,
        rate: fyo.pesa(40000),
      });
      await inv.set('redeemLoyaltyPoints', true);
      await inv.set('loyaltyPoints', points);
      await inv.sync();
      return inv;
    };
    const first = await draft(1500, s.one);
    t.deepEqual(
      (await pendingSessionRedemptions(fyo, 'Khách Thân', s.one)).map((r) => [
        r.invoice,
        r.points,
      ]),
      [[first.name, 1500]],
      'the first redemption is pending in the session'
    );
    t.equal(
      await redeemableLoyaltyPoints(fyo, 'Khách Thân', '2026-05-04', {
        pendingSession: s.one,
      }),
      500,
      'redeemable at the till: 2,000 − 1,500 pending = 500'
    );
    const second = await refusal(() => draft(1000, s.one));
    t.ok(
      /Khách Thân only has 500 points/.test(second),
      `1,000 more refused: ${second}`
    );
    const outside = await refusal(() => draft(1000));
    t.equal(
      outside,
      '',
      'outside the session the pending redemption does not count'
    );
  });

  test('cleanup VN', async () => {
    await fyo.close();
  });
}
