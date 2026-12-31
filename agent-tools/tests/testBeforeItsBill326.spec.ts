/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 326: a stock draft dated before a supplier's bill that was entered
 * earlier says what of the bill stays in the wrong place, and the way out is
 * tried to its end. The judge is a second set of the same documents, entered
 * in the order of their days. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { setPeriodLock } from 'models/closing/periodLock';
import { companyTodaySync } from 'models/companyTimeZone';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import { toCalendarDate } from 'utils/dates';
import { handleApprovalsRequest } from '../approverHttp';
import { handleTillRequest } from '../till/tillHttp';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { day, Goods, goods, METHODS } from './vatGoods287';

const RECEIVED = '2026-12-01';
const BILLED = '2026-12-14';
const LATE = '2026-12-06';

const receive = async (g: Goods, item: string, quantity = 10) =>
  await g.receive([{ item, quantity, rate: 100000 }], RECEIVED);
const saleDraft = async (g: Goods, item: string, date: string, n: number) =>
  await g.write('create_draft_shipment', {
    party: 'KH',
    date,
    items: [{ item, location: g.location, quantity: n, rate: '150000' }],
  });
const http = async (g: Goods, id: string) =>
  (
    (await handleApprovalsRequest(
      {
        method: 'GET',
        id,
        headers: { authorization: `Bearer ${TOKEN}` },
        query: { items: '1', snapshots: '1' },
      } as Any,
      { getFyo: () => g.fyo }
    )) as Any
  ).payload;
const brief = (rows: Any[] | undefined) =>
  (rows ?? []).map((b) => [
    b.bill,
    b.amount === null ? null : Number(b.amount),
    b.accounts.map((a: Any) => [
      String(a.account).slice(0, 3),
      Number(a.amount),
    ]),
    b.why ?? (b.again ? 'again' : b.waits ? 'waits' : 'back'),
  ]);

for (const m of METHODS) {
  test(`${m}: a late sale: the amount, everywhere it is read, and the way out`, async (t) => {
    const g = await goods(m, 'household');
    const a = await g.item();
    const r = await receive(g, a);
    const bill = await g.billOf(r, BILLED, { [a]: {} });
    const late = await saleDraft(g, a, LATE, 4);
    const row = [bill.name, 40000, [['632', 40000]], 'again'];
    t.deepEqual(brief(late.beforeItsBill), [row], 'on the draft');
    t.equal(
      late.beforeItsBill[0].words.en,
      `This document is dated 6 Dec 2026, before bill ${bill.name!} of 14 Dec 2026, which is already in the books. ` +
        "If you post it, 40,000 đồng of the bill's VAT stays on the goods left, and the stock is too high by that amount. " +
        `Account ${
          late.beforeItsBill[0].accounts[0].account as string
        } is too low by 40,000 đồng. ` +
        "You can post this document. Apart from this document, have any goods on this bill been sold or used since it was posted? If so, ask your accountant before cancelling it. If not, then have your agent cancel the bill and enter it again with the same date and VAT, the supplier's bill number and the file. If Pacioli names a later document to cancel first, follow its steps. Do this before you sell more of these goods. The bill gets a new number in Pacioli." +
        // Said from the year after the bill's.
        (companyTodaySync(g.fyo) > '2026-12-31'
          ? ' If a return for 2026 is filed already, ask your accountant first.'
          : '')
    );
    const { vi, pl } = late.beforeItsBill[0].words;
    t.ok(vi.includes('có ngày 06/12/2026, trước ngày 14/12/2026 của'), vi);
    t.ok(pl.includes('datę 06.12.2026,') && pl.includes('z 14.12.2026'), pl);
    for (const lang of ['en', 'vi', 'pl'])
      t.notOk(
        /[{}]/.test(late.beforeItsBill[0].words[lang]),
        `${lang}: filled`
      );

    const asked = await g.write('request_approval', {
      schemaName: 'Shipment',
      name: late.name,
    });
    const id = (asked.approval ?? asked).id as string;
    t.deepEqual(
      brief((asked.approval ?? asked).beforeItsBill),
      [row],
      'on the request'
    );
    const seen = (await http(g, id)).approval;
    t.deepEqual(brief(seen.beforeItsBill), [row], 'on its page');
    t.notOk(
      JSON.stringify(seen.snapshot).includes('beforeItsBill'),
      'not in what is signed'
    );

    // The advice, to its end.
    const sale = await g.fyo.doc.getDoc('Shipment', late.name as string);
    await sale.submit();
    t.deepEqual(
      await g.gl(r, bill, sale),
      { '1561': 700000, '632': 400000, '331': -1100000 },
      'posted: too low by what it said'
    );
    await (await g.doc('PurchaseInvoice', bill.name!)).cancel();
    const again = await g.billOf(r, BILLED, { [a]: {} });
    t.deepEqual(
      await g.gl(r, again, sale),
      { '1561': 660000, '632': 440000, '331': -1100000 },
      'the bill entered again puts it right'
    );
    await g.ties(t, 'at the end');
  });

  test(`${m}: none left, goods used, and a sale on the bill's day or later`, async (t) => {
    const g = await goods(m, 'household');
    const a = await g.item();
    const bill = await g.billOf(await receive(g, a), BILLED, { [a]: {} });
    for (const [on, n] of [
      [BILLED, 0],
      ['2026-12-20', 0],
      [LATE, 1],
    ] as const)
      t.equal(
        ((await saleDraft(g, a, on, 10)).beforeItsBill ?? []).length,
        n,
        on
      );
    const all = await saleDraft(g, a, LATE, 10);
    t.ok(
      all.beforeItsBill[0].words.en.includes(
        "100,000 đồng of the bill's VAT stays in stock with 0 units left"
      )
    );
    const used = await g.write('create_draft_stock_movement', {
      movementType: 'MaterialIssue',
      date: LATE,
      items: [{ item: a, fromLocation: g.location, quantity: 3 }],
    });
    t.equal(Number(used.beforeItsBill[0].amount), 30000, 'goods used');
    t.equal(used.beforeItsBill[0].bill, bill.name);
  });

  test(`${m}: a bill for some of the goods is for the last of them`, async (t) => {
    const g = await goods(m, 'household');
    const a = await g.item();
    const r = await receive(g, a);
    const bill = await g.billOf(r, BILLED, { [a]: { quantity: 4 } });
    for (const [n, amount] of [
      [2, null],
      [6, null],
      [8, 20000],
      [10, 40000],
    ] as const)
      t.deepEqual(
        brief((await saleDraft(g, a, LATE, n)).beforeItsBill),
        amount ? [[bill.name, amount, [['632', amount]], 'again']] : [],
        `${n} of 10`
      );
    // Sold after the bill: which units those were isn't known any more.
    await g.ship(a, '2026-12-20', 2);
    t.deepEqual(
      brief((await saleDraft(g, a, LATE, 6)).beforeItsBill),
      [[bill.name, null, [], 'again']],
      'no figure'
    );
  });

  test(`${m}: two late sales share a bill that doesn't divide, to the đồng`, async (t) => {
    const g = await goods(m, 'household');
    const a = await g.item();
    // 3 at 33,337 are 100,011, and their VAT 10,001.
    const r = await g.receive(
      [{ item: a, quantity: 3, rate: 33337 }],
      RECEIVED
    );
    const bill = await g.billOf(r, BILLED, { [a]: {} });
    const said: number[] = [];
    for (const n of [1, 2]) {
      const late = await saleDraft(g, a, LATE, n);
      said.push(Number(late.beforeItsBill[0].amount));
      await (await g.fyo.doc.getDoc('Shipment', late.name as string)).submit();
    }
    t.deepEqual(said, [3334, 6667], 'the two notes add up to the VAT');
    t.equal((await g.gl(r, bill))['1561'], 110012);
    t.equal(Math.round(await g.worth(a)), 10001, 'which is left on no goods');
  });

  test(`${m}: when the bill has to stay`, async (t) => {
    const g = await goods(m, 'household');
    const why = async (then: (bill: Any, a: string) => Promise<unknown>) => {
      const a = await g.item();
      const bill = await g.billOf(await receive(g, a), BILLED, { [a]: {} });
      await then(bill, a);
      return (await saleDraft(g, a, LATE, 4)).beforeItsBill[0] as Any;
    };
    const noted = await why((bill, a) =>
      g.noteOf(bill, '2026-12-16', { [a]: 2 })
    );
    t.equal(noted.why, 'NOTED');
    t.ok(
      noted.words.en.includes("Don't cancel the bill for it: it has a debit")
    );
    t.notOk(noted.words.en.includes('have your agent cancel'));
    const counted = await why(async (_, a) => {
      const sale = await g.ship(a, '2026-12-20', 2);
      const invoice = (await (sale as Any).getInvoice()) as Doc;
      await invoice.sync();
      await invoice.submit();
    });
    t.equal(counted.why, 'COUNTED');
    t.equal(Number(counted.amount), 40000);
    const paid = await why(async (bill) => {
      const payment = (bill as Any).getPayment() as Doc;
      await payment.set({
        date: new Date('2026-12-15T00:00:00'),
        account: g.acc('1111'),
        paymentAccount: g.acc('331'),
      });
      await payment.sync();
      await payment.submit();
    });
    t.equal(paid.why, 'PAID');
    t.ok(paid.words.en.includes('it has a payment ('));
  });

  test(`${m}: a batch says it once for each bill`, async (t) => {
    const g = await goods(m, 'household');
    const a = await g.item();
    const bill = await g.billOf(await receive(g, a), BILLED, { [a]: {} });
    const sales: Any[] = [];
    for (const n of [4, 3]) sales.push(await saleDraft(g, a, LATE, n));
    const batchOf = async (documents: Any[]) => {
      const { batch } = await g.write('request_batch_approval', {
        documents: documents.map(({ schemaName, name }) => ({
          schemaName,
          name,
        })),
      });
      return (await http(g, batch.id)).batch;
    };
    const of = (d: Any) => ({ schemaName: 'Shipment', name: d.name });
    const two = await batchOf(sales.map(of));
    t.deepEqual(
      brief(two.beforeItsBill),
      [[bill.name, 70000, [['632', 70000]], 'again']],
      'one line, the two together'
    );
    t.deepEqual(two.beforeItsBill[0].documents, sales.map(of));
    const { words } = two.beforeItsBill[0];
    t.ok(words.en.startsWith('2 documents of this batch are'));
    for (const [lang, asked] of [
      [
        'en',
        /Apart from these documents, .* sold or used .* If so, ask your accountant .* If not, then have your agent cancel/,
      ],
      [
        'vi',
        /Ngoài các chứng từ này, .* đã bán hoặc sử dụng .* Nếu có, hãy hỏi kế toán .* Nếu chưa, sau đó hãy .* hủy hóa đơn/,
      ],
      [
        'pl',
        /Czy poza tymi dokumentami .* sprzedano lub zużyto .* zapytaj księgowego\. Jeśli nie, poproś potem .* anulował/,
      ],
    ] as [string, RegExp][])
      t.match(words[lang], asked, `${lang}: asked for several (issue 483)`);

    // A sale after the bill in the same batch will count it, and stay.
    const b = await g.item();
    await g.billOf(await receive(g, b), BILLED, { [b]: {} });
    const [after, before] = [
      await saleDraft(g, b, '2026-12-20', 2),
      await saleDraft(g, b, LATE, 4),
    ];
    const mixed = await batchOf([after, before].map(of));
    t.equal(mixed.beforeItsBill[0].why, 'COUNTED');
    t.ok(mixed.beforeItsBill[0].words.en.includes(after.name));
  });

  test(`${m}: a later draft of the batch takes the goods left`, async (t) => {
    const g = await goods(m, 'household');
    const on20 = '2026-12-20';
    for (const [name, drafts, said] of [
      [
        'the other 6 are sold after',
        [
          [LATE, 4],
          [on20, 6],
        ],
        [],
      ],
      [
        '3 of them',
        [
          [LATE, 4],
          [on20, 3],
        ],
        [null],
      ],
      [
        'the 6 first',
        [
          [on20, 6],
          [LATE, 4],
        ],
        [40000],
      ],
      [
        'late, after, late',
        [
          [LATE, 4],
          [on20, 3],
          [LATE, 3],
        ],
        [null],
      ],
      [
        'used instead',
        [
          [LATE, 4],
          [on20, 'used'],
        ],
        [null],
      ],
      [
        'in the next year',
        [
          [LATE, 4],
          ['2027-01-05', 6],
        ],
        [null],
      ],
    ] as [string, [string, number | 'used'][], (number | null)[]][]) {
      const a = await g.item();
      const r = await receive(g, a);
      const bill = await g.billOf(r, BILLED, { [a]: {} });
      const documents: Any[] = [];
      for (const [date, n] of drafts) {
        const d =
          n === 'used'
            ? await g.write('create_draft_stock_movement', {
                movementType: 'MaterialIssue',
                date,
                items: [
                  {
                    item: a,
                    fromLocation: g.location,
                    quantity: 6,
                    account: g.acc('6422'),
                  },
                ],
              })
            : await saleDraft(g, a, date, n);
        documents.push({ schemaName: d.schemaName, name: d.name });
      }
      const { batch } = await g.write('request_batch_approval', { documents });
      const seen = (await http(g, batch.id)).batch.beforeItsBill ?? [];
      t.deepEqual(
        seen.map((b: Any) => (b.amount === null ? null : Number(b.amount))),
        said,
        name
      );
      const posted: Doc[] = [];
      for (const d of documents) {
        const doc = await g.fyo.doc.getDoc(d.schemaName, d.name, {
          skipDocumentCache: true,
        });
        await doc.submit();
        posted.push(doc);
      }
      const x = await g.gl(r, bill, ...posted);
      // What stays wrong when all are sold: nothing, or what the note says.
      if (name.includes('6'))
        t.equal(1100000 - (x['632'] ?? 0), said[0] ?? 0, `${name}: posted`);
    }
  });

  test(`${m}: moved late, and the rest sold after in the same batch`, async (t) => {
    const g = await goods(m, 'household');
    const a = await g.item();
    const r = await receive(g, a);
    const bill = await g.billOf(r, BILLED, { [a]: {} });
    const move = await g.write('create_draft_stock_movement', {
      movementType: 'MaterialTransfer',
      date: LATE,
      items: [
        {
          item: a,
          fromLocation: g.location,
          toLocation: 'Kho 2',
          quantity: 2,
        },
      ],
    });
    const sale = await saleDraft(g, a, '2026-12-20', 8);
    const { batch } = await g.write('request_batch_approval', {
      documents: [
        { schemaName: 'StockMovement', name: move.name },
        { schemaName: 'Shipment', name: sale.name },
      ],
    });
    const seen = (await http(g, batch.id)).batch.beforeItsBill ?? [];
    t.deepEqual(
      seen.map((b: Any) => [b.bill, b.amount]),
      [[bill.name, null]],
      'none is left here, and still it says so'
    );
    for (const [schemaName, name] of [
      ['StockMovement', move.name],
      ['Shipment', sale.name],
    ])
      await (await g.fyo.doc.getDoc(schemaName, name as string)).submit();
    t.equal(await g.worth(a, 'Kho 2'), 200000, 'moved without their VAT');
  });

  test(`${m}: brought back since, on a day before the bill's`, async (t) => {
    const g = await goods(m, 'household');
    for (const [name, back, late, n, said] of [
      ['a late sale before them', '2026-12-12', '2026-12-08', 2, null],
      ['a late sale after them', '2026-12-12', '2026-12-10', 5, null],
      ["back after the bill's day", '2026-12-22', '2026-12-08', 2, 20000],
    ] as const) {
      const a = await g.item();
      const r = await receive(g, a);
      const sold = await g.ship(a, '2026-12-07', 5);
      const bill = await g.billOf(r, BILLED, { [a]: {} });
      await g.post(
        'Shipment',
        { party: 'KH', date: day(back), returnAgainst: sold.name },
        [{ item: a, location: g.location, quantity: -3, rate: 150000 }]
      );
      const d = await saleDraft(g, a, late, n);
      t.deepEqual(
        (d.beforeItsBill ?? []).map((b: Any) => [
          b.bill,
          b.amount === null ? null : Number(b.amount),
        ]),
        [[bill.name, said]],
        name
      );
    }
  });

  test(`${m}: the batch's last sale isn't the last by its day`, async (t) => {
    const g = await goods(m, 'household');
    // First what is posted already, then what the batch enters first itself.
    for (const [name, posted, sales, said] of [
      [
        'a posted sale after it',
        ['2026-12-25', 1],
        [
          [LATE, 4],
          ['2026-12-20', 5],
        ],
        [null],
      ],
      [
        'a posted sale before it',
        ['2026-12-25', 1],
        [
          [LATE, 4],
          ['2026-12-27', 5],
        ],
        [],
      ],
      [
        "the batch's first sale after it",
        null,
        [
          ['2026-12-25', 1],
          [LATE, 4],
          ['2026-12-20', 5],
        ],
        [null],
      ],
    ] as [string, [string, number] | null, [string, number][], null[]][]) {
      const a = await g.item();
      const r = await receive(g, a);
      if (posted) await g.ship(a, ...posted);
      await g.billOf(r, BILLED, { [a]: {} });
      const documents: Any[] = [];
      for (const [date, n] of sales) {
        const d = await saleDraft(g, a, date, n);
        documents.push({ schemaName: 'Shipment', name: d.name });
      }
      const { batch } = await g.write('request_batch_approval', { documents });
      const seen = (await http(g, batch.id)).batch.beforeItsBill ?? [];
      const of = (passed: boolean) =>
        seen
          .filter((b: Any) => Boolean(b.passed) === passed)
          .map((b: Any) => b.amount);
      t.deepEqual(of(false), said, name);
      // Issue 333: the sale of the 20th stands before one the bill counted.
      const passed = m === 'MovingAverage' && name === 'a posted sale after it';
      t.equal(of(true).length, passed ? 1 : 0, `${name}: passed`);
    }
  });

  test(`${m}: a bill for 6 of the 10 takes none of the first 4`, async (t) => {
    const g = await goods(m, 'household');
    const billed = async (quantity: number) => {
      const a = await g.item();
      const r = await receive(g, a);
      await g.billOf(r, BILLED, { [a]: { quantity } });
      return a;
    };
    const amounts = (rows: Any[] | undefined) =>
      (rows ?? []).map((b) => b.amount && Number(b.amount));
    // An earlier late sale took 3 of the 4.
    const a = await billed(6);
    t.deepEqual(amounts((await saleDraft(g, a, LATE, 3)).beforeItsBill), []);
    await g.ship(a, LATE, 3);
    t.deepEqual(
      amounts((await saleDraft(g, a, LATE, 3)).beforeItsBill),
      [20000],
      'after one that is posted'
    );
    // The same in one batch, and on two lines of one sale.
    const b = await billed(6);
    const documents: Any[] = [];
    for (const n of [3, 3]) {
      const { name } = await saleDraft(g, b, LATE, n);
      documents.push({ schemaName: 'Shipment', name });
    }
    const { batch } = await g.write('request_batch_approval', { documents });
    t.deepEqual(
      amounts((await http(g, batch.id)).batch.beforeItsBill),
      [20000],
      'in one batch'
    );
    const line = { location: g.location, rate: '150000' };
    const c = await billed(6);
    const two = await g.write('create_draft_shipment', {
      party: 'KH',
      date: LATE,
      items: [
        { ...line, item: c, quantity: 5 },
        { ...line, item: c, quantity: 2 },
      ],
    });
    t.deepEqual(amounts(two.beforeItsBill), [30000], 'on two lines');
  });

  test(`${m}: goods moved elsewhere, and a bill for a part of the receipt`, async (t) => {
    const g = await goods(m, 'household');
    for (const [name, quantity, first, said] of [
      ['moved after the bill', 9, false, null],
      ['moved before it', 9, true, null],
      ['a bill for them all', 10, false, 20000],
      ['a bill for them all, moved before it', 10, true, 20000],
    ] as const) {
      const a = await g.item();
      const r = await receive(g, a);
      if (first) await g.move(a, '2026-12-05', 1);
      const bill = await g.billOf(r, BILLED, { [a]: { quantity } });
      if (!first) await g.move(a, '2026-12-11', 1);
      const { beforeItsBill, name: draft } = await saleDraft(g, a, LATE, 2);
      t.deepEqual(
        (beforeItsBill ?? []).map((b: Any) => b.amount && Number(b.amount)),
        [said],
        name
      );
      if (said === null) continue;
      const sale = await g.fyo.doc.getDoc('Shipment', draft as string);
      await sale.submit();
      await (await g.doc('PurchaseInvoice', bill.name!)).cancel();
      const again = await g.billOf(r, BILLED, { [a]: { quantity } });
      t.equal(
        (await g.gl(again, sale))['632'],
        200000 + said,
        `${name}: entered again`
      );
    }
  });

  test(`${m}: a bill that waits earlier in the same batch`, async (t) => {
    const g = await goods(m, 'household');
    const a = await g.item();
    const r = await receive(g, a);
    const { name } = await draftInvoiceFromStockTransfer(g.fyo, {
      transferType: 'PurchaseReceipt',
      transfer: r.name!,
      date: BILLED,
    });
    const bill = { schemaName: 'PurchaseInvoice', name };
    const d = await g.fyo.doc.getDoc('PurchaseInvoice', name);
    for (const l of d.items as Doc[]) await l.set('tax', 'VAT-10-IN');
    await d.sync();
    const sale = await saleDraft(g, a, LATE, 4);
    t.notOk(sale.beforeItsBill, 'the bill is not in the books');
    const s = { schemaName: 'Shipment', name: sale.name };
    const ask = async (documents: Any[]) =>
      (
        await http(
          g,
          (
            await g.write('request_batch_approval', { documents })
          ).batch.id
        )
      ).batch;
    const wrong = await ask([bill, s]);
    t.deepEqual(brief(wrong.beforeItsBill), [[name, null, [], 'waits']]);
    t.deepEqual(wrong.beforeItsBill[0].documents, [s]);
    const right = await ask([s, bill]);
    t.notOk(right.beforeItsBill, 'the other way round there is nothing to say');
  });

  test(`${m}: noted goods that go back on a day before their bill`, async (t) => {
    const g = await goods(m, 'household');
    const a = await g.item();
    const bill = await g.billOf(await receive(g, a), BILLED, { [a]: {} });
    const note = await g.noteOf(bill, '2026-12-16', { [a]: 2 });
    const backOn = async (date: string) => {
      const { drafts } = await g.write('draft_stock_return_for_note', {
        invoiceType: 'PurchaseInvoice',
        note: note.name,
        date,
      });
      const read = await g.write('request_approval', {
        schemaName: 'PurchaseReceipt',
        name: drafts[0].name,
      });
      const rows = (read.approval ?? read).beforeItsBill as Any[] | undefined;
      // Out of the way: the note has one goods' return.
      const back = await g.fyo.doc.getDoc('PurchaseReceipt', drafts[0].name);
      await back.delete();
      return [rows, drafts[0].beforeItsBill] as Any[];
    };
    const [early, onDraft] = await backOn('2026-12-12');
    if (m === 'FIFO') {
      t.equal(early?.[0]?.goesBack, true);
      t.equal(onDraft?.[0]?.goesBack, true, 'on the draft, too');
      t.ok(early[0].words.en.startsWith('This return is dated 12 Dec 2026'));
      t.equal(early[0].amount, null);
    } else t.notOk(early, 'average cost: nothing goes wrong');
    const [later] = await backOn(BILLED);
    t.notOk(later, "on the bill's day: nothing to say");
  });
}

test("a sale at the till: on its session's approval, not to the seller", async (t) => {
  const g = await goods('FIFO', 'household');
  // The company's day, not the computer's: the sale is dated by it.
  const on = (days: number) => {
    const d = new Date(`${companyTodaySync(g.fyo)}T12:00:00`);
    d.setDate(d.getDate() + days);
    return toCalendarDate(d) as string;
  };
  const a = await g.item();
  const r = await g.receive([{ item: a, quantity: 10, rate: 100000 }], on(-3));
  await g.fyo.db.update('POSSettings', { inventory: g.location });
  await g.fyo.singles.POSSettings!.load();
  let seq = 0;
  const till = async (parts: string[], body: Any) => {
    const out = (await handleTillRequest(
      {
        method: 'POST',
        parts,
        body: { idempotencyKey: `till-326-${++seq}-abcdefgh`, ...body },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => g.fyo }
    )) as Any;
    if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
    return out.payload;
  };
  const count = [{ denomination: '500000', count: 1 }];
  const { session } = await till([], { openedBy: 'Mai', openingCount: count });
  const price = String((await g.fyo.getValue('Item', a, 'rate')) as Any);
  // The bill is dated tomorrow, and entered while the till is open.
  const bill = await g.billOf(r, on(1), { [a]: {} });
  const sale = await till([session.name, 'sales'], {
    customer: 'KH',
    draftedBy: 'Mai',
    lines: [{ item: a, quantity: 5 }],
    payments: [{ method: 'Cash', amount: String(Number(price) * 5) }],
    expectedGrandTotal: String(Number(price) * 5),
  });
  t.notOk(JSON.stringify(sale).includes('beforeItsBill'), 'not to the seller');
  const closed = await till([session.name, 'close'], {
    closedBy: 'Mai',
    closingCount: [
      { denomination: '500000', count: 1 + (Number(price) * 5) / 500000 },
    ],
  });
  const { batch } = await http(g, closed.batch.id);
  t.deepEqual(brief(batch.beforeItsBill), [
    [bill.name, 50000, [['632', 50000]], 'again'],
  ]);
  t.equal(batch.beforeItsBill[0].documents.length, 1);
});

test('on a closed day: no note, as it can be posted on another day only', async (t) => {
  const g = await goods('FIFO', 'household');
  const a = await g.item();
  await g.billOf(await receive(g, a), BILLED, { [a]: {} });
  await setPeriodLock(g.fyo, {
    lockDate: '2026-12-05',
    approverId: 'Chủ',
    approverKind: 'human',
    reason: 'a test of the note',
  });
  t.ok((await saleDraft(g, a, LATE, 4)).beforeItsBill, 'the day before: open');
  await setPeriodLock(g.fyo, {
    lockDate: LATE,
    approverId: 'Chủ',
    approverKind: 'human',
    reason: 'a test of the note',
  });
  t.notOk((await saleDraft(g, a, LATE, 4)).beforeItsBill, 'closed');
});

test('a bill that changed nothing in stock: no note', async (t) => {
  const g = await goods('FIFO', 'household');
  const a = await g.item();
  await g.billOf(await receive(g, a), BILLED, { [a]: { tax: null } });
  t.notOk((await saleDraft(g, a, LATE, 4)).beforeItsBill);
});

test('close', closeAll);
