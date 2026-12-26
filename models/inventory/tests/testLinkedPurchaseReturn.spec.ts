/**
 * Pacioli (lead core2-task r10 item 1): a purchase return linked to its
 * receipt reverses it at that receipt's rate, out of that receipt's lot
 * (FIFO), or recomputing the average from what's left (moving average). A
 * return of more than the lot has left is refused, naming the receipt and
 * what's left. Posted returns keep what they stored.
 *
 * FIFO (Vietnam, 3389): Hàng Ba received 10 @ 100,000 (R1), 5 @ 50,000
 * (R2), 4 @ 20,000 (R3), 2 @ 30,000 (R4), as in r9's probe.
 * Moving average (US): 10 @ 100 (A), 10 @ 200 (B).
 *
 * All names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { Money } from 'pesa';
import { postingContentHash } from 'models/posting/postingContent';
import { receivedNotBilled } from 'models/inventory/receivedNotBilled';
import { StockTransfer } from 'models/inventory/StockTransfer';
import { stockBalance, stockValueTie } from 'models/inventory/stockReads';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';

const day = (d: string) => new Date(`${d}T00:00:00`);
const ITEM = 'Hàng Ba';
const PLACE = 'Kho Ba';

async function accountNamed(fyo: Fyo, number: string) {
  return (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: number },
    })) as { name: string }[]
  )[0].name;
}

async function receipt(
  fyo: Fyo,
  date: string,
  quantity: number,
  rate: number,
  party: string
) {
  const pr = fyo.doc.getNewDoc('PurchaseReceipt', { party, date: day(date) });
  await pr.append('items', { item: ITEM, location: PLACE, quantity, rate });
  await pr.sync();
  await pr.submit();
  return pr as StockTransfer;
}

async function returnOf(
  fyo: Fyo,
  r: StockTransfer,
  date: string,
  quantity: number
) {
  const ret = (await r.getReturnDoc()) as StockTransfer;
  await ret.set('date', day(date));
  await (ret.items as Doc[])[0].set('quantity', -quantity);
  await ret.sync();
  await ret.submit();
  return ret;
}

async function refusal(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    return String((e as Error).message);
  }
  return '';
}

async function issue(fyo: Fyo, date: string, quantity: number) {
  const mi = fyo.doc.getNewDoc('StockMovement', {
    movementType: 'MaterialIssue',
    date: day(date),
  });
  await mi.append('items', {
    item: ITEM,
    fromLocation: PLACE,
    quantity,
    rate: fyo.pesa(1),
  });
  await mi.sync();
  await mi.submit();
  return mi;
}

const entries = async (fyo: Fyo, name: string) =>
  (
    (await fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['quantity', 'value', 'lot'],
      filters: { referenceName: name },
    })) as { quantity: number; value: string; lot: string | null }[]
  ).map((e) => [Number(e.quantity), Number(e.value), e.lot ?? null]);

const ledger = async (fyo: Fyo, name: string) =>
  (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as { account: string; debit: string; credit: string }[]
  )
    .map((e) => [e.account.split(' ')[0], Number(e.debit), Number(e.credit)])
    .sort();

{
  const fyo = getTestFyo();
  const n: Record<string, StockTransfer> = {};

  test('FIFO: setup, Vietnam, four receipts', async (t) => {
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Trả Hàng',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await fyo.doc
      .getNewDoc('Item', {
        name: ITEM,
        rate: 100000,
        for: 'Both',
        trackItem: true,
        incomeAccount: await accountNamed(fyo, '5111'),
      })
      .sync();
    await fyo.doc.getNewDoc('Location', { name: PLACE }).sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'NCC Trả',
        role: 'Supplier',
        defaultAccount: await accountNamed(fyo, '331'),
      })
      .sync();
    n.r1 = await receipt(fyo, '2026-03-03', 10, 100000, 'NCC Trả');
    n.r2 = await receipt(fyo, '2026-03-05', 5, 50000, 'NCC Trả');
    n.r3 = await receipt(fyo, '2026-03-08', 4, 20000, 'NCC Trả');
    n.r4 = await receipt(fyo, '2026-03-22', 2, 30000, 'NCC Trả');
    t.equal(fyo.singles.InventorySettings?.valuationMethod, 'FIFO', 'FIFO');
  });

  test("r9's probe: one unit of the 30,000 receipt goes out at 30,000, from its lot; 3389 for it is 30,000 (the unit kept)", async (t) => {
    const ret = await returnOf(fyo, n.r4, '2026-03-25', 1);
    t.deepEqual(
      await entries(fyo, ret.name!),
      [[-1, -30000, n.r4.name!]],
      'the entry: −1, −30,000, its lot the receipt'
    );
    t.deepEqual(
      await ledger(fyo, ret.name!),
      [
        ['1561', 0, 30000],
        ['3389', 30000, 0],
      ],
      'Nợ 3389 / Có 1561 30,000 (was 100,000, the head of the queue)'
    );
    const r = await receivedNotBilled(fyo, '2026-03-31');
    const row = r.receipts.find((x) => x.receipt === n.r4.name);
    t.deepEqual(
      [row?.received.float, row?.billed.float, row?.open.float, r.ties],
      [30000, 0, 30000, true],
      'receivedNotBilled: received 60,000 − 30,000, open 30,000 (was −40,000)'
    );
    n.ret1 = ret;
  });

  test('the other unit back too: the receipt is 0 on 3389 and not listed', async (t) => {
    await returnOf(fyo, n.r4, '2026-03-26', 1);
    const r = await receivedNotBilled(fyo, '2026-03-31');
    t.notOk(
      r.receipts.some((x) => x.receipt === n.r4.name),
      'R4 not listed (open 0)'
    );
    t.ok(r.ties, 'ties');
    t.ok(
      /has 0 of Hàng Ba left to return \(1 returned\)/.test(
        await refusal(() => returnOf(fyo, n.r4, '2026-03-27', 1))
      ),
      'a third unit: refused, the lot has 0 left'
    );
  });

  test("the head of the queue is untouched: an issue of 1 costs R1's 100,000", async (t) => {
    const mi = await issue(fyo, '2026-03-28', 1);
    t.deepEqual(await entries(fyo, mi.name!), [[-1, -100000, null]], '100,000');
  });

  test('a lot partly issued: refused beyond what it has left, allowed within', async (t) => {
    // 9 of R1, 5 of R2 and 2 of R3 left after this issue of 16.
    await issue(fyo, '2026-03-29', 16);
    const over = await refusal(() => returnOf(fyo, n.r3, '2026-03-30', 3));
    t.ok(
      over.includes(
        `${n.r3.name!} has 2 of Hàng Ba left to return (3 returned)`
      ),
      `3 refused: ${over}`
    );
    const ret = await returnOf(fyo, n.r3, '2026-03-30', 2);
    t.deepEqual(
      await entries(fyo, ret.name!),
      [[-2, -40000, n.r3.name!]],
      '2 at 20,000'
    );
    const tie = await stockValueTie(fyo, '2026-03-31');
    t.deepEqual(
      [tie.ties, tie.stockValue.float],
      [true, 0],
      'nothing left; the tie holds'
    );
  });

  test("a posted return keeps what it stored: its hash and amount don't move with later postings", async (t) => {
    const ret = (await fyo.doc.getDoc(
      'PurchaseReceipt',
      n.ret1.name!
    )) as StockTransfer;
    const before = [
      postingContentHash(ret),
      (await ret.getPostingAmount()).float,
    ];
    await receipt(fyo, '2026-04-02', 3, 70000, 'NCC Trả');
    await issue(fyo, '2026-04-03', 1);
    fyo.doc.removeFromCache('PurchaseReceipt', n.ret1.name!);
    const again = (await fyo.doc.getDoc(
      'PurchaseReceipt',
      n.ret1.name!
    )) as StockTransfer;
    t.deepEqual(
      [postingContentHash(again), (await again.getPostingAmount()).float],
      before,
      `the same (${String(before[1])})`
    );
  });

  test('a receipt with one item at two rates: a return goes out at the price of its line (issue 358)', async (t) => {
    // Before, at the receipt's average for the item, 20,000: that left 10,000
    // on goods received, not yet invoiced, for good.
    const MIX = 'Hàng Hai Giá';
    await fyo.doc
      .getNewDoc('Item', {
        name: MIX,
        rate: 10000,
        for: 'Both',
        trackItem: true,
        incomeAccount: await accountNamed(fyo, '5111'),
      })
      .sync();
    const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC Trả',
      date: day('2026-04-10'),
    });
    await pr.append('items', {
      item: MIX,
      location: PLACE,
      quantity: 2,
      rate: 10000,
    });
    await pr.append('items', {
      item: MIX,
      location: PLACE,
      quantity: 2,
      rate: 30000,
    });
    await pr.sync();
    await pr.submit();
    const back = async (d: string) => {
      const ret = (await (pr as StockTransfer).getReturnDoc()) as StockTransfer;
      await ret.set('date', day(d));
      const items = ret.items as Doc[];
      for (let i = items.length - 1; i > 0; i--) {
        await ret.remove('items', i);
      }
      await (ret.items as Doc[])[0].set('quantity', -1);
      await ret.sync();
      await ret.submit();
      return [
        ((ret.items as Doc[])[0].rate as Money).float,
        ...(await entries(fyo, ret.name!))[0],
      ];
    };
    t.deepEqual(
      await back('2026-04-11'),
      [10000, -1, -10000, pr.name!],
      '1 back at 10,000'
    );
    t.deepEqual(
      await back('2026-04-12'),
      [10000, -1, -10000, pr.name!],
      'another at 10,000'
    );
    const rest = (await (pr as StockTransfer).getReturnDoc()) as StockTransfer;
    t.deepEqual(
      (rest.items ?? []).map((l) => [l.rate?.float, l.quantity]),
      [
        [10000, 0],
        [30000, -2],
      ],
      'the next draft has the two at 30,000'
    );
    const tie = await stockValueTie(fyo, '2026-04-30');
    t.ok(tie.ties, 'the tie holds');
  });

  test("a back-dated purchase return gets an issue's forward check (lead r11 decision 3)", async (t) => {
    // Hàng Lùi: 2 received 04-20 and issued 04-22; a return of them dated
    // 04-21 would leave 04-22's issue short. Before, Kho Ba went to −2.
    const LUI = 'Hàng Lùi';
    await fyo.doc
      .getNewDoc('Item', {
        name: LUI,
        rate: 40000,
        for: 'Both',
        trackItem: true,
        incomeAccount: await accountNamed(fyo, '5111'),
      })
      .sync();
    const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC Trả',
      date: day('2026-04-20'),
    });
    await pr.append('items', {
      item: LUI,
      location: PLACE,
      quantity: 2,
      rate: 40000,
    });
    await pr.sync();
    await pr.submit();
    const mi = fyo.doc.getNewDoc('StockMovement', {
      movementType: 'MaterialIssue',
      date: day('2026-04-22'),
    });
    await mi.append('items', {
      item: LUI,
      fromLocation: PLACE,
      quantity: 2,
      rate: fyo.pesa(1),
    });
    await mi.sync();
    await mi.submit();
    const over = await refusal(() =>
      returnOf(fyo, pr as StockTransfer, '2026-04-21', 2)
    );
    t.ok(
      /Insufficient Quantity[\s\S]*Taking 2 of Hàng Lùi from Kho Ba on .*StockMovement .* short by 2/.test(
        over
      ),
      `refused, naming the item, the date and the later entry: ${over}`
    );
    const left = (
      (await fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['quantity'],
        filters: { item: LUI },
      })) as { quantity: number }[]
    ).reduce((a, r) => a + Number(r.quantity), 0);
    t.equal(left, 0, 'Hàng Lùi stays at 0, never −2');
  });

  test('customer returns go back into the lots their shipment took, so the receipts can go back whole (lead r12 item 2)', async (t) => {
    const LO = 'Hàng Lô Khách';
    await fyo.doc
      .getNewDoc('Item', {
        name: LO,
        rate: 300000,
        for: 'Both',
        trackItem: true,
        incomeAccount: await accountNamed(fyo, '5111'),
      })
      .sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Khách Lô',
        role: 'Customer',
        defaultAccount: await accountNamed(fyo, '131'),
      })
      .sync();
    const doc = async (
      schemaName: string,
      date: string,
      quantity: number,
      rate: number
    ) => {
      const d = fyo.doc.getNewDoc(schemaName, {
        party: schemaName === 'Shipment' ? 'Khách Lô' : 'NCC Trả',
        date: day(date),
      });
      await d.append('items', { item: LO, location: PLACE, quantity, rate });
      await d.sync();
      await d.submit();
      return d as StockTransfer;
    };
    const back = async (src: StockTransfer, date: string, q: number) => {
      const ret = (await src.getReturnDoc()) as StockTransfer;
      await ret.set('date', day(date));
      await (ret.items as Doc[])[0].set('quantity', -q);
      await ret.sync();
      await ret.submit();
      return ret;
    };
    const lotsOf = async (name: string) =>
      (
        (await fyo.db.getAllRaw('StockLedgerEntry', {
          fields: ['lots'],
          filters: { referenceName: name },
        })) as { lots: string | null }[]
      ).map((r) =>
        (
          JSON.parse(r.lots ?? '[]') as { source: string; quantity: number }[]
        ).map((l) => [l.source.split(':')[1], l.quantity])
      );
    const r1 = await doc('PurchaseReceipt', '2026-05-01', 4, 100000);
    const r2 = await doc('PurchaseReceipt', '2026-05-02', 4, 200000);
    const shp = await doc('Shipment', '2026-05-03', 6, 300000);
    t.deepEqual(
      await lotsOf(shp.name!),
      [
        [
          [r1.name, 4],
          [r2.name, 2],
        ],
      ],
      'the shipment records the lots it took: 4 of R1, 2 of R2'
    );
    t.deepEqual(
      await entries(fyo, shp.name!),
      [[-6, -800000, null]],
      'its cost as before: 400,000 + 400,000'
    );
    const hashes = [postingContentHash(shp)];
    const ret1 = await back(shp, '2026-05-04', 3);
    t.deepEqual(
      [await entries(fyo, ret1.name!), await lotsOf(ret1.name!)],
      [
        [[3, 400000, null]],
        [
          [
            [r2.name, 2],
            [r1.name, 1],
          ],
        ],
      ],
      "3 back at the shipment's cost (400,000), undoing its last takes: 2 of R2, then 1 of R1"
    );
    hashes.push(postingContentHash(ret1));
    const ret2 = await back(shp, '2026-05-05', 3);
    t.deepEqual(
      await lotsOf(ret2.name!),
      [[[r1.name, 3]]],
      "3 more: what is left of the shipment's lots, 3 of R1"
    );
    const pr1 = await back(r1, '2026-05-06', 4);
    const pr2 = await back(r2, '2026-05-07', 4);
    t.deepEqual(
      [await entries(fyo, pr1.name!), await entries(fyo, pr2.name!)],
      [[[-4, -400000, r1.name]], [[-4, -800000, r2.name]]],
      'both receipts go back whole, each at its rate'
    );
    const left = (
      await stockBalance(fyo, { asOf: '2026-05-31', item: LO })
    ).rows.reduce((a, r) => a + r.quantity, 0);
    const tie = await stockValueTie(fyo, '2026-05-31');
    t.deepEqual([left, tie.ties], [0, true], 'nothing left; the tie holds');
    for (const [i, d] of [shp, ret1].entries()) {
      const again = await fyo.doc.getDoc(d.schemaName, d.name!, {
        skipDocumentCache: true,
      });
      t.equal(
        postingContentHash(again),
        hashes[i],
        `${d.name}: its posting content hash is unchanged`
      );
    }
  });

  test('a shipment posted before lots were recorded: its return puts nothing back, and the refusal says why', async (t) => {
    const OLD = 'Hàng Cũ';
    await fyo.doc
      .getNewDoc('Item', {
        name: OLD,
        rate: 50000,
        for: 'Both',
        trackItem: true,
        incomeAccount: await accountNamed(fyo, '5111'),
      })
      .sync();
    const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC Trả',
      date: day('2026-06-01'),
    });
    await pr.append('items', {
      item: OLD,
      location: PLACE,
      quantity: 2,
      rate: 50000,
    });
    await pr.sync();
    await pr.submit();
    const shp = fyo.doc.getNewDoc('Shipment', {
      party: 'Khách Lô',
      date: day('2026-06-02'),
    });
    await shp.append('items', {
      item: OLD,
      location: PLACE,
      quantity: 2,
      rate: 90000,
    });
    await shp.sync();
    await shp.submit();
    const before = postingContentHash(shp);
    // As stored before r12: no lots on its entry.
    for (const e of (await fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['name'],
      filters: { referenceName: shp.name! },
    })) as { name: string }[]) {
      await fyo.db.update('StockLedgerEntry', {
        name: e.name,
        lots: null,
      } as Record<string, unknown> as never);
    }
    const ret = (await (shp as StockTransfer).getReturnDoc()) as StockTransfer;
    await ret.set('date', day('2026-06-03'));
    await ret.sync();
    await ret.submit();
    const refused = await refusal(() =>
      returnOf(fyo, pr as StockTransfer, '2026-06-04', 2)
    );
    const again = await fyo.doc.getDoc('Shipment', shp.name!, {
      skipDocumentCache: true,
    });
    t.equal(
      postingContentHash(again),
      before,
      "the posted shipment's hash is unchanged with or without lots (they are not in its content)"
    );
    t.ok(
      refused.includes(
        '2 that customers returned are in stock, but they came back against a shipment posted before its lots were recorded'
      ),
      `refused, saying why: ${refused}`
    );
  });

  test('cleanup FIFO', async () => {
    await fyo.close();
  });
}

{
  const fyo = getTestFyo();
  const n: Record<string, StockTransfer> = {};

  test('moving average: setup, US, two receipts (10 @ 100, 10 @ 200)', async (t) => {
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Average Returns Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await fyo.singles.InventorySettings!.setAndSync({
      valuationMethod: 'MovingAverage',
    });
    await fyo.doc
      .getNewDoc('Item', {
        name: ITEM,
        rate: 100,
        for: 'Both',
        trackItem: true,
      })
      .sync();
    await fyo.doc.getNewDoc('Location', { name: PLACE }).sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Average Supplier',
        role: 'Supplier',
        defaultAccount: 'Creditors',
      })
      .sync();
    n.a = await receipt(fyo, '2026-03-02', 10, 100, 'Average Supplier');
    n.b = await receipt(fyo, '2026-03-03', 10, 200, 'Average Supplier');
    t.equal(
      fyo.singles.InventorySettings?.valuationMethod,
      'MovingAverage',
      'moving average'
    );
  });

  test("5 of A back at A's 100 (not the 150 average); the rest averages 2,500 / 15", async (t) => {
    const ret = await returnOf(fyo, n.a, '2026-03-04', 5);
    t.deepEqual(
      await entries(fyo, ret.name!),
      [[-5, -500, n.a.name!]],
      '500, not 750'
    );
    const mi = await issue(fyo, '2026-03-05', 3);
    t.deepEqual(
      await entries(fyo, mi.name!),
      [[-3, -500, null]],
      '3 of 15 at 2,500: 500'
    );
    const tie = await stockValueTie(fyo, '2026-03-31');
    t.deepEqual(
      [tie.ties, tie.stockValue.float],
      [true, 2000],
      'the tie: 2,000'
    );
  });

  test("moving average, ERPNext's check (lead r11 decision 2): up to the receipt's quantity less its returns, and what's in stock", async (t) => {
    // 12 in stock (10 + 10 − 5 returned − 3 issued); A has 5 left to return.
    const six = await refusal(() => returnOf(fyo, n.a, '2026-03-06', 6));
    t.ok(
      six.includes(
        `${n.a
          .name!} has 5 of Hàng Ba left to return (6 returned): 10 received, 5 returned already.`
      ),
      `6 of A refused: ${six}`
    );
    // An issue of 10 leaves 2. FIFO would have drained A's units by now;
    // under moving average a return of A is still allowed, at A's 100.
    await issue(fyo, '2026-03-07', 10);
    const ret = await returnOf(fyo, n.a, '2026-03-08', 1);
    t.deepEqual(
      (await entries(fyo, ret.name!)).sort(
        (x, y) => Number(x[0]) - Number(y[0])
      ),
      // Issue 404: the unit left stays at 200, the dearest price, not 233.33.
      [
        [-1, -100, n.a.name!],
        [0, -33.33, null],
      ],
      "1 of A, after issues beyond B's quantity: allowed, at A's 100"
    );
    const stock = await refusal(() => returnOf(fyo, n.a, '2026-03-09', 2));
    t.ok(
      /Insufficient Quantity/.test(stock) && /Hàng Ba/.test(stock),
      `2 more with 1 in stock: refused by the stock check: ${stock}`
    );
    const tie = await stockValueTie(fyo, '2026-03-31');
    t.ok(tie.ties, 'the tie holds');
  });

  test("moving average: a return worth more at its receipt's rate than the stock on hand lowers the cost of what was issued (issue 404; refused before: verifier-2 r35 item 1)", async (t) => {
    // Hàng Đắt: A 10 @ 1,000, B 10 @ 10; 18 issued at the 505 average
    // (9,090), 2 left worth 1,010. Returning 2 of A at 1,000 would take
    // 2,000: stock −990 at zero quantity, and the next issue breaks the tie.
    // The 18 issued cost 10,100 − 2,000 = 8,100, so 990 comes off them.
    const DAT = 'Hàng Đắt';
    await fyo.doc
      .getNewDoc('Item', { name: DAT, rate: 10, for: 'Both', trackItem: true })
      .sync();
    const inn = async (date: string, q: number, rate: number) => {
      const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
        party: 'Average Supplier',
        date: day(date),
      });
      await pr.append('items', {
        item: DAT,
        location: PLACE,
        quantity: q,
        rate,
      });
      await pr.sync();
      await pr.submit();
      return pr as StockTransfer;
    };
    const out = async (date: string, q: number) => {
      const mi = fyo.doc.getNewDoc('StockMovement', {
        movementType: 'MaterialIssue',
        date: day(date),
      });
      await mi.append('items', {
        item: DAT,
        fromLocation: PLACE,
        quantity: q,
        rate: fyo.pesa(1),
      });
      await mi.sync();
      await mi.submit();
      return mi;
    };
    const a = await inn('2026-04-01', 10, 1000);
    await inn('2026-04-02', 10, 10);
    const first = await out('2026-04-03', 18);
    t.deepEqual(
      await entries(fyo, first.name!),
      [[-18, -9090, null]],
      '18 at the 505 average: 9,090; 2 left worth 1,010'
    );
    const back = await returnOf(fyo, a, '2026-04-04', 2);
    t.deepEqual(
      (await entries(fyo, back.name!)).sort(
        (x, y) => Number(x[0]) - Number(y[0])
      ),
      [
        [-2, -2000, a.name!],
        [0, 990, null],
      ],
      'at its price, and 990 less for what was issued'
    );
    await inn('2026-04-05', 1, 10);
    const next = await out('2026-04-06', 1);
    t.deepEqual(
      await entries(fyo, next.name!),
      [[-1, -10, null]],
      'the next receipt and issue: at its own 10, nothing is left of before'
    );
    const tie = await stockValueTie(fyo, '2026-04-30');
    t.ok(tie.ties, 'the tie holds');
  });

  test('cleanup moving average', async () => {
    await fyo.close();
  });
}
