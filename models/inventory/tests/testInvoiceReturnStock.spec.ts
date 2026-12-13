/**
 * Pacioli (#61 part 2, lead core2-task r60): the goods return of a credit or
 * debit note (models/inventory/invoiceReturnStock.ts), latest source first,
 * one draft return per source, at #18's valuation; under FIFO and moving
 * average, each on its own Vietnam (TT133, VND) company.
 *
 * - 10 sold, shipped 6 then 4; a credit note returns 5: 4 against the
 *   second shipment, 1 against the first, each at its own shipment's cost.
 * - A second credit note (3): the second shipment has none left, so all 3
 *   against the first; the first note again: refused, returned already.
 * - A debit note (5 of 10 received 6 then 4): 4 back to the second receipt
 *   at its rate, 1 to the first at its.
 * - Invoiced, never shipped: refused in words; shipped 1 of 4, credited 3:
 *   1 drafted, 2 said in words.
 * - An order's invoice and shipment, made apart: the return is against the
 *   order's shipment, keeps the order line, and the order's progress shows
 *   it once posted.
 *
 * - Lead r62: a return made by hand is named (OTHER_RETURNS), and gives
 *   its invoice back what it returned, as in Frappe Books (a shipment's
 *   and, lead r65, a receipt's); one of a note's
 *   drafts removed, drafted again: only that part; a serial-numbered item:
 *   said in words.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { confirmOrder } from 'models/baseModels/Order/orderActions';
import {
  draftInvoiceFromOrder,
  draftStockTransferFromOrder,
} from 'models/baseModels/Order/orderDocuments';
import { orderProgress } from 'models/baseModels/Order/orderProgress';
import type { Order } from 'models/baseModels/Order/Order';
import { draftStockReturnForInvoiceReturn } from 'models/inventory/invoiceReturnStock';
import { stockValueTie } from 'models/inventory/stockReads';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const day = (d: string) => new Date(`2026-${d}T00:00:00`);
const ITEM = 'Hàng Trả Lại';
const BOUGHT = 'Hàng Mua Trả';
const SERVICE = 'Dịch Vụ Lắp';
const SERIAL = 'Máy Có Số';
const LOC = 'Kho Trả Hàng';
const who = { by: 'returns-test', reason: 'thử nghiệm' };

async function refusal(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return 'drafted';
  } catch (e) {
    return `${String((e as Any).code ?? '')} ${(e as Error).message}`;
  }
}

function books(fyo: Fyo) {
  const byNumber = async (n: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber: n },
      })) as Any[]
    )[0]?.name as string;
  const invoice = async (
    schemaName: string,
    party: string,
    date: string,
    lines: { item: string; quantity: number; rate: number }[]
  ) => {
    const doc = fyo.doc.getNewDoc(schemaName, {
      party,
      date: day(date),
      account: await byNumber(schemaName === 'SalesInvoice' ? '131' : '331'),
    });
    await doc.set('party', party);
    for (const l of lines) await doc.append('items', { ...l });
    await doc.sync();
    await doc.submit();
    return doc as Invoice;
  };
  const transfer = async (
    schemaName: string,
    party: string,
    date: string,
    quantity: number,
    rate: number,
    extra: Record<string, unknown> = {},
    item = ITEM
  ) => {
    const doc = fyo.doc.getNewDoc(schemaName, {
      party,
      date: day(date),
      ...extra,
    });
    await doc.append('items', { item, location: LOC, quantity, rate });
    await doc.sync();
    await doc.submit();
    return doc;
  };
  /** A credit / debit note returning `quantity` of the invoice's first line. */
  const note = async (inv: Invoice, date: string, quantity: number) => {
    const ret = (withReturnReason(await inv.getReturnDoc()))!;
    for (const [i, row] of (ret.items ?? []).entries()) {
      await row.set('quantity', i === 0 ? -quantity : 0);
    }
    ret.items = (ret.items ?? []).filter((r) => r.quantity);
    ret.date = day(date);
    await ret.runFormulas();
    await ret.sync();
    await ret.submit();
    return ret;
  };
  const post = async (schemaName: string, name: string) => {
    const doc = await fyo.doc.getDoc(schemaName, name, {
      skipDocumentCache: true,
    });
    await doc.submit();
    return doc;
  };
  /** The stock value a document moved (signed), from its entries. */
  const valueOf = async (name: string) =>
    (
      (await fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['value'],
        filters: { referenceName: name },
      })) as Any[]
    ).reduce((a, r) => a + Number(r.value), 0);
  /** What a note's lines have left to return (negative), and its header's. */
  const leftOf = async (schemaName: string, name: string) => [
    ...(
      (await fyo.db.getAllRaw(`${schemaName}Item`, {
        fields: ['stockNotTransferred'],
        filters: { parent: name },
      })) as Any[]
    ).map((r) => Number(r.stockNotTransferred)),
    Number(
      ((await fyo.db.get(schemaName, name, ['stockNotTransferred'])) as Any)
        .stockNotTransferred
    ),
  ];
  return { byNumber, invoice, transfer, note, post, valueOf, leftOf };
}

async function company(fyo: Fyo, method: string) {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: `Công ty TNHH Trả Hàng ${method}`,
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const settings = await fyo.doc.getDoc('InventorySettings');
  await settings.set('valuationMethod', method);
  await settings.sync();
  await fyo.doc.getNewDoc('Location', { name: LOC }).sync();
  await (
    await fyo.doc.getDoc('InventorySettings')
  ).setAndSync('defaultLocation', LOC);
  const { byNumber } = books(fyo);
  await fyo.doc
    .getNewDoc('Party', {
      name: 'NCC Trả Hàng',
      role: 'Supplier',
      defaultAccount: await byNumber('331'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'KH Trả Hàng',
      role: 'Customer',
      defaultAccount: await byNumber('131'),
    })
    .sync();
  for (const name of [ITEM, BOUGHT]) {
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: 200000,
        for: 'Both',
        trackItem: true,
        incomeAccount: await byNumber('5111'),
      })
      .sync();
  }
  await fyo.doc
    .getNewDoc('Item', {
      name: SERIAL,
      rate: 900000,
      for: 'Both',
      trackItem: true,
      hasSerialNumber: true,
      incomeAccount: await byNumber('5111'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: SERVICE,
      rate: 50000,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: await byNumber('5113'),
    })
    .sync();
}

for (const method of ['FIFO', 'MovingAverage']) {
  const fyo = getTestFyo();
  const B = books(fyo);
  const shown = method === 'FIFO' ? 'FIFO' : 'moving average';

  test(`${shown}: setup`, async () => {
    await company(fyo, method);
  });

  let inv = '';
  const ship: string[] = [];
  let cn1 = '';
  test(`${shown}: 10 sold, shipped 6 then 4; a credit note of 5: 4 against the second shipment, 1 against the first, each at its own cost`, async (t) => {
    // Two lots: 5 at 100,000, then 20 at 130,000.
    await B.transfer('PurchaseReceipt', 'NCC Trả Hàng', '03-01', 5, 100000);
    await B.transfer('PurchaseReceipt', 'NCC Trả Hàng', '03-02', 20, 130000);
    const sinv = await B.invoice('SalesInvoice', 'KH Trả Hàng', '03-05', [
      { item: ITEM, quantity: 10, rate: 200000 },
      { item: SERVICE, quantity: 1, rate: 50000 },
    ]);
    inv = sinv.name!;
    for (const [date, quantity] of [
      ['03-06', 6],
      ['03-07', 4],
    ] as const) {
      ship.push(
        (
          await B.transfer('Shipment', 'KH Trả Hàng', date, quantity, 200000, {
            backReference: inv,
          })
        ).name!
      );
    }
    const cost = [await B.valueOf(ship[0]), await B.valueOf(ship[1])];
    t.deepEqual(
      cost,
      method === 'FIFO' ? [-630000, -520000] : [-744000, -496000],
      `shipped at ${cost.join(' and ')}`
    );
    const credit = await B.note(sinv, '03-10', 5);
    cn1 = credit.name!;
    t.deepEqual(
      (credit.items ?? []).map((r) => [r.item, r.quantity]),
      [[ITEM, -5]],
      'the credit note returns 5'
    );

    const out = await draftStockReturnForInvoiceReturn(fyo, {
      invoiceType: 'SalesInvoice',
      creditNote: cn1,
    });
    t.deepEqual(
      out.drafts.map((d) => [
        d.schemaName,
        d.returnAgainst,
        d.date,
        d.lines.map((l) => [l.item, l.quantity, l.location]),
      ]),
      [
        ['Shipment', ship[1], '2026-03-10', [[ITEM, -4, LOC]]],
        ['Shipment', ship[0], '2026-03-10', [[ITEM, -1, LOC]]],
      ],
      "two draft returns, the latest shipment first (4, then 1), dated the credit note's day"
    );
    t.deepEqual(out.notReturned, [], 'nothing left unreturned');
    t.deepEqual(out.warnings, [], 'no other returns');
    for (const d of out.drafts) {
      const doc = await fyo.doc.getDoc('Shipment', d.name, {
        skipDocumentCache: true,
      });
      t.deepEqual(
        [doc.submitted, doc.backReference, doc.returnAgainst, doc.party],
        [false, cn1, d.returnAgainst, 'KH Trả Hàng'],
        `${d.name}: a draft, its backReference the credit note`
      );
    }
    t.deepEqual(
      await B.leftOf('SalesInvoice', cn1),
      [-5, -5],
      'the credit note has 5 to take back'
    );
    await B.post('Shipment', out.drafts[0].name);
    t.deepEqual(
      await B.leftOf('SalesInvoice', cn1),
      [-1, -1],
      'the first return posted: 1 left on the credit note'
    );
    await B.post('Shipment', out.drafts[1].name);
    t.deepEqual(
      await B.leftOf('SalesInvoice', cn1),
      [0, 0],
      'both posted: none left (Frappe Books ended at +1)'
    );
    const back = [
      await B.valueOf(out.drafts[0].name),
      await B.valueOf(out.drafts[1].name),
    ];
    // #18: a customer return comes back at its shipment's cost per unit
    // (FIFO: the first shipment's 630,000 / 6 = 105,000).
    t.deepEqual(
      back,
      method === 'FIFO' ? [520000, 105000] : [496000, 124000],
      `posted: back at ${back.join(' and ')}, each its own shipment's cost`
    );
    t.ok((await stockValueTie(fyo, '2026-12-31')).ties, 'the stock tie holds');
  });

  test(`${shown}: a second credit note (3): all against the first shipment; the first note again: returned already`, async (t) => {
    const sinv = (await fyo.doc.getDoc('SalesInvoice', inv)) as Invoice;
    const credit = await B.note(sinv, '03-12', 3);
    const out = await draftStockReturnForInvoiceReturn(fyo, {
      invoiceType: 'SalesInvoice',
      creditNote: credit.name!,
      date: '2026-03-13',
    });
    t.deepEqual(
      out.drafts.map((d) => [
        d.returnAgainst,
        d.date,
        d.lines.map((l) => l.quantity),
      ]),
      [[ship[0], '2026-03-13', [-3]]],
      'one return: 3 against the first shipment (the second has none left), on the date given'
    );
    t.deepEqual(
      out.warnings,
      [],
      "the first note's returns are a note's: no OTHER_RETURNS"
    );
    await B.post('Shipment', out.drafts[0].name);
    const back = await B.valueOf(out.drafts[0].name);
    t.equal(
      back,
      method === 'FIFO' ? 315000 : 372000,
      `back at ${back}: the first shipment's cost per unit`
    );
    const again = await refusal(() =>
      draftStockReturnForInvoiceReturn(fyo, {
        invoiceType: 'SalesInvoice',
        creditNote: cn1,
      })
    );
    t.ok(
      again.startsWith('ALREADY_RETURNED') && again.includes(cn1),
      `the first credit note again: refused (${again.slice(0, 100)})`
    );
    t.ok((await stockValueTie(fyo, '2026-12-31')).ties, 'the stock tie holds');
  });

  test(`${shown}: a debit note (5 of 10, received 6 then 4): 4 to the second receipt at its rate, 1 to the first at its`, async (t) => {
    const pinv = await B.invoice('PurchaseInvoice', 'NCC Trả Hàng', '04-01', [
      { item: BOUGHT, quantity: 10, rate: 100000 },
    ]);
    const r1 = await B.transfer(
      'PurchaseReceipt',
      'NCC Trả Hàng',
      '04-02',
      6,
      100000,
      { backReference: pinv.name },
      BOUGHT
    );
    const r2 = await B.transfer(
      'PurchaseReceipt',
      'NCC Trả Hàng',
      '04-03',
      4,
      110000,
      { backReference: pinv.name },
      BOUGHT
    );
    const debit = await B.note(pinv, '04-05', 5);
    const out = await draftStockReturnForInvoiceReturn(fyo, {
      invoiceType: 'PurchaseInvoice',
      creditNote: debit.name!,
    });
    t.deepEqual(
      out.drafts.map((d) => [
        d.schemaName,
        d.returnAgainst,
        d.lines.map((l) => l.quantity),
      ]),
      [
        ['PurchaseReceipt', r2.name, [-4]],
        ['PurchaseReceipt', r1.name, [-1]],
      ],
      'two purchase returns, the latest receipt first'
    );
    for (const d of out.drafts) await B.post('PurchaseReceipt', d.name);
    t.deepEqual(
      [
        await B.valueOf(out.drafts[0].name),
        await B.valueOf(out.drafts[1].name),
      ],
      [-440000, -100000],
      "posted: out at each receipt's rate (4 × 110,000, 1 × 100,000)"
    );
    t.ok((await stockValueTie(fyo, '2026-12-31')).ties, 'the stock tie holds');
  });

  test(`${shown}: a receipt's return drafted by hand re-opens its purchase invoice, as in Frappe Books; its cancel closes it (verifier-2 r71 note 1, lead r65)`, async (t) => {
    const pinv = await B.invoice('PurchaseInvoice', 'NCC Trả Hàng', '04-10', [
      { item: BOUGHT, quantity: 4, rate: 100000 },
    ]);
    const r = await B.transfer(
      'PurchaseReceipt',
      'NCC Trả Hàng',
      '04-11',
      4,
      100000,
      { backReference: pinv.name },
      BOUGHT
    );
    // What is left to receive, and the receipt getStockTransfer() would
    // make (the stock-link views read it).
    const left = async () => {
      const inv = (await fyo.doc.getDoc('PurchaseInvoice', pinv.name!, {
        skipDocumentCache: true,
      })) as Invoice;
      const transfer = await inv.getStockTransfer(false);
      return [
        (await B.leftOf('PurchaseInvoice', pinv.name!))[0],
        transfer
          ? (transfer.items ?? []).map((row) => [
              transfer.schemaName,
              row.item,
              row.quantity,
            ])
          : null,
      ];
    };
    t.deepEqual(
      await left(),
      [0, null],
      'received: nothing left to receive, no receipt to make'
    );
    const hand = (withReturnReason(await (r as Any).getReturnDoc())) as Any;
    await hand.set('date', day('04-12'));
    await hand.items[0].set('quantity', -1);
    await hand.sync();
    t.equal(hand.backReference, pinv.name, 'getReturnDoc carries the invoice');
    await hand.submit();
    t.deepEqual(
      await left(),
      [1, [['PurchaseReceipt', BOUGHT, 1]]],
      'the hand return of 1 posted: 1 left to receive, and getStockTransfer() a receipt for 1, as in Frappe Books'
    );
    await hand.cancel();
    t.deepEqual(
      await left(),
      [0, null],
      'the hand return cancelled: closed again, no receipt to make'
    );
  });

  test(`${shown}: invoiced and never shipped: refused in words; shipped 1 of 4 and credited 3: 1 drafted, 2 in words`, async (t) => {
    const never = await B.invoice('SalesInvoice', 'KH Trả Hàng', '05-01', [
      { item: ITEM, quantity: 3, rate: 200000 },
    ]);
    const c1 = await B.note(never, '05-02', 2);
    const r = await refusal(() =>
      draftStockReturnForInvoiceReturn(fyo, {
        invoiceType: 'SalesInvoice',
        creditNote: c1.name!,
      })
    );
    t.ok(
      r.startsWith('NOTHING_TO_RETURN') &&
        r.includes(`${never.name!} was invoiced and never shipped`) &&
        r.includes('the credit note alone is the answer'),
      `never shipped: refused (${r.slice(0, 120)})`
    );
    const partly = await B.invoice('SalesInvoice', 'KH Trả Hàng', '05-03', [
      { item: ITEM, quantity: 4, rate: 200000 },
    ]);
    const s = await B.transfer('Shipment', 'KH Trả Hàng', '05-04', 1, 200000, {
      backReference: partly.name,
    });
    const c2 = await B.note(partly, '05-05', 3);
    const out = await draftStockReturnForInvoiceReturn(fyo, {
      invoiceType: 'SalesInvoice',
      creditNote: c2.name!,
    });
    t.deepEqual(
      out.drafts.map((d) => [d.returnAgainst, d.lines.map((l) => l.quantity)]),
      [[s.name, [-1]]],
      'the 1 shipped is drafted back'
    );
    t.deepEqual(
      out.notReturned.map((n) => [n.item, n.quantity]),
      [[ITEM, 2]],
      'the other 2 are said'
    );
    // The line (the header is its lines' sum once a return moves them).
    const lineLeft = async () => (await B.leftOf('SalesInvoice', c2.name!))[0];
    const before = await lineLeft();
    const ret = await B.post('Shipment', out.drafts[0].name);
    const posted = await lineLeft();
    await ret.cancel();
    t.deepEqual(
      [before, posted, await lineLeft()],
      [-3, -2, -3],
      "the credit note's line: 3 to take back, 2 after its return, 3 again once the return is cancelled"
    );
    t.ok(
      out.notReturned[0]?.message.includes('have no more left to return') &&
        out.notReturned[0]?.message.includes('1 of the 3 go back'),
      `in words (${out.notReturned[0]?.message ?? ''})`
    );
    // Not a credit note at all.
    const plain = await refusal(() =>
      draftStockReturnForInvoiceReturn(fyo, {
        invoiceType: 'SalesInvoice',
        creditNote: partly.name!,
      })
    );
    t.ok(
      plain.startsWith('VALIDATION_ERROR') &&
        plain.includes("isn't a credit note"),
      `an invoice that returns nothing: refused (${plain.slice(0, 80)})`
    );
  });

  test(`${shown}: an order's shipment and invoice made apart: the return is against the order's shipment, keeps its line, and the order shows it`, async (t) => {
    const so = fyo.doc.getNewDoc('SalesOrder', {
      party: 'KH Trả Hàng',
      date: '2026-06-01',
    });
    await so.append('items', {
      item: ITEM,
      transferQuantity: 5,
      rate: fyo.pesa(200000),
    });
    await so.sync();
    const ref = { schemaName: 'SalesOrder', name: so.name! } as Any;
    await confirmOrder(fyo, { ...ref, ...who });
    const shp = await draftStockTransferFromOrder(fyo, {
      ...ref,
      date: '2026-06-02',
      location: LOC,
    });
    await B.post('Shipment', shp.name);
    const sinv = await draftInvoiceFromOrder(fyo, {
      ...ref,
      date: '2026-06-03',
    });
    const invDoc = (await B.post('SalesInvoice', sinv.name)) as Invoice;
    const credit = await B.note(invDoc, '06-04', 2);
    const out = await draftStockReturnForInvoiceReturn(fyo, {
      invoiceType: 'SalesInvoice',
      creditNote: credit.name!,
    });
    t.deepEqual(
      out.drafts.map((d) => [d.returnAgainst, d.lines.map((l) => l.quantity)]),
      [[shp.name, [-2]]],
      "2 against the order's shipment"
    );
    const row = (
      (await fyo.db.getAllRaw('ShipmentItem', {
        fields: ['orderItem'],
        filters: { parent: out.drafts[0].name },
      })) as Any[]
    )[0];
    t.equal(
      row?.orderItem,
      shp.lines[0].orderItem,
      'the return keeps the order line'
    );
    await B.post('Shipment', out.drafts[0].name);
    const order = (await fyo.doc.getDoc('SalesOrder', so.name!, {
      skipDocumentCache: true,
    })) as Order;
    const line = (await orderProgress(fyo, order))[0] as Any;
    t.deepEqual(
      [line.delivered, line.deliveryReturned],
      [3, 2],
      'the order: 3 delivered net, 2 returned'
    );
  });

  test(`${shown}: a return made by hand (verifier-2 r70 case c, lead r62): the invoice gets it back as in Frappe Books; the credit note's return drafted, with OTHER_RETURNS naming it`, async (t) => {
    const sinv = await B.invoice('SalesInvoice', 'KH Trả Hàng', '07-01', [
      { item: ITEM, quantity: 4, rate: 200000 },
    ]);
    const s = await B.transfer('Shipment', 'KH Trả Hàng', '07-02', 4, 200000, {
      backReference: sinv.name,
    });
    // core-dev core r48 / lead r63: what is left, and the shipment
    // getStockTransfer() would make (the stock-link views read it).
    const invLeft = async () => {
      const inv = (await fyo.doc.getDoc('SalesInvoice', sinv.name!, {
        skipDocumentCache: true,
      })) as Invoice;
      const transfer = await inv.getStockTransfer(false);
      return [
        (await B.leftOf('SalesInvoice', sinv.name!))[0],
        transfer
          ? (transfer.items ?? []).map((r) => [r.item, r.quantity])
          : null,
      ];
    };
    t.deepEqual(
      await invLeft(),
      [0, null],
      'shipped: nothing left to ship, no shipment to make'
    );
    const hand = (withReturnReason(await (s as Any).getReturnDoc())) as Any;
    await hand.set('date', day('07-03'));
    await hand.items[0].set('quantity', -2);
    await hand.sync();
    t.equal(hand.backReference, sinv.name, 'getReturnDoc carries the invoice');
    await hand.submit();
    t.deepEqual(
      await invLeft(),
      [2, [[ITEM, 2]]],
      'the hand return of 2 posted: the invoice has 2 to ship again and getStockTransfer() a shipment for 2, as in Frappe Books (not a note: untouched by r60)'
    );
    const credit = await B.note(sinv, '07-04', 2);
    const out = await draftStockReturnForInvoiceReturn(fyo, {
      invoiceType: 'SalesInvoice',
      creditNote: credit.name!,
    });
    t.deepEqual(
      out.drafts.map((d) => [d.returnAgainst, d.lines.map((l) => l.quantity)]),
      [[s.name, [-2]]],
      "the credit note's 2 drafted against the shipment (its other 2 are left)"
    );
    t.deepEqual(
      out.warnings.map((w) => [w.code, w.returns]),
      [
        [
          'OTHER_RETURNS',
          [
            {
              name: hand.name,
              returnAgainst: s.name,
              item: ITEM,
              batch: null,
              quantity: 2,
              posted: true,
            },
          ],
        ],
      ],
      'OTHER_RETURNS names the hand return and its 2'
    );
    t.ok(
      out.warnings[0]?.message.includes(`${String(hand.name)} takes back 2`) &&
        out.warnings[0]?.message.includes('remove one before approving'),
      `in words (${out.warnings[0]?.message ?? ''})`
    );
    await hand.cancel();
    t.deepEqual(
      await invLeft(),
      [0, null],
      'the hand return cancelled: closed again, no shipment to make'
    );
  });

  test(`${shown}: one of a note's drafts removed, drafted again: only that part (verifier-2 r70 case a)`, async (t) => {
    const sinv = await B.invoice('SalesInvoice', 'KH Trả Hàng', '08-01', [
      { item: ITEM, quantity: 4, rate: 200000 },
    ]);
    const s1 = await B.transfer('Shipment', 'KH Trả Hàng', '08-02', 2, 200000, {
      backReference: sinv.name,
    });
    const s2 = await B.transfer('Shipment', 'KH Trả Hàng', '08-03', 2, 200000, {
      backReference: sinv.name,
    });
    const credit = await B.note(sinv, '08-04', 3);
    const ask = () =>
      draftStockReturnForInvoiceReturn(fyo, {
        invoiceType: 'SalesInvoice',
        creditNote: credit.name!,
      });
    const first = await ask();
    t.deepEqual(
      first.drafts.map((d) => [
        d.returnAgainst,
        d.lines.map((l) => l.quantity),
      ]),
      [
        [s2.name, [-2]],
        [s1.name, [-1]],
      ],
      '2 against the second shipment, 1 against the first'
    );
    await (
      await fyo.doc.getDoc('Shipment', first.drafts[1].name, {
        skipDocumentCache: true,
      })
    ).delete();
    const again = await ask();
    t.deepEqual(
      again.drafts.map((d) => [
        d.returnAgainst,
        d.lines.map((l) => l.quantity),
      ]),
      [[s1.name, [-1]]],
      'the draft against the first removed: drafted again, only its 1'
    );
    const third = await refusal(ask);
    t.ok(
      third.startsWith('ALREADY_RETURNED') &&
        third.includes(`${first.drafts[0].name} (draft)`) &&
        third.includes(`${again.drafts[0].name} (draft)`),
      `a third time: refused, naming both drafts (${third.slice(0, 110)})`
    );
  });

  test(`${shown}: a serial-numbered item: said in words, nothing drafted (verifier-2 r70 case b)`, async (t) => {
    for (const n of ['MS-001', 'MS-002', 'MS-003']) {
      await fyo.doc.getNewDoc('SerialNumber', { name: n, item: SERIAL }).sync();
    }
    const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC Trả Hàng',
      date: day('09-01'),
    });
    await pr.append('items', {
      item: SERIAL,
      location: LOC,
      quantity: 3,
      rate: 600000,
      serialNumber: 'MS-001\nMS-002\nMS-003',
    });
    await pr.sync();
    await pr.submit();
    const sinv = await B.invoice('SalesInvoice', 'KH Trả Hàng', '09-02', [
      { item: SERIAL, quantity: 2, rate: 900000 },
    ]);
    const shp = fyo.doc.getNewDoc('Shipment', {
      party: 'KH Trả Hàng',
      date: day('09-03'),
      backReference: sinv.name,
    });
    await shp.append('items', {
      item: SERIAL,
      location: LOC,
      quantity: 2,
      rate: 900000,
      serialNumber: 'MS-001\nMS-002',
    });
    await shp.sync();
    await shp.submit();
    const credit = await B.note(sinv, '09-04', 2);
    const before = (await fyo.db.getAllRaw('Shipment', { fields: ['name'] }))
      .length;
    const r = await refusal(() =>
      draftStockReturnForInvoiceReturn(fyo, {
        invoiceType: 'SalesInvoice',
        creditNote: credit.name!,
      })
    );
    t.ok(
      r.startsWith('NOTHING_TO_RETURN') &&
        r.includes(
          `${SERIAL} has serial numbers: draft its return from its shipment by hand, naming them`
        ),
      `refused in words (${r.slice(0, 140)})`
    );
    t.equal(
      (await fyo.db.getAllRaw('Shipment', { fields: ['name'] })).length,
      before,
      'nothing drafted'
    );
  });

  closeTestFyo(fyo, `${__filename}-${method}`);
}
