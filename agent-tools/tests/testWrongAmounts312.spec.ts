/**
 * Goods whose bill's VAT is in the wrong place in the books, as the pages say
 * it: each names what is wrong in its own period, and a line ends once the
 * books are right. The histories are ones this version still posts so.
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import { householdIncomeSettlement } from '../householdIncomeTax';
import { wrongAmountList } from '../wrongAmounts';
import type { WrongAmountList } from '../wrongAmounts';
import { Any, closeAll, make, status } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';
import { noteOn3389 } from './wrongAmountBooks357';

const YEARS = ['2026-12-31', '2027-12-31', '2028-12-31'];
const LANGS = ['en', 'vi', 'pl'] as const;
const states = (l: WrongAmountList | null) =>
  l?.lines.map((x) => x.state) ?? [];

async function received(method: Any) {
  const g = (await goods(method, 'household')) as Any;
  const item = (await g.item()) as string;
  const receipt = await g.receive(
    [{ item, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  const lists = async (options = {}) => {
    const out: (WrongAmountList | null)[] = [];
    for (const d of YEARS) out.push(await wrongAmountList(g.fyo, d, options));
    return out;
  };
  return { g, item, receipt, lists };
}

/**
 * 4 of 10 went back before the bill's day, entered after it; 6 are sold. The
 * debit note's VAT stayed on 3389.
 */
async function sentBack(method: Any) {
  const x = await received(method);
  const bill = await x.g.billOf(x.receipt, '2026-12-14', { [x.item]: {} });
  await x.g.sendBack(x.receipt, x.item, '2026-12-06', 4);
  await x.g.ship(x.item, '2026-12-20', 6);
  await noteOn3389(x.g, bill, '2026-12-21', { [x.item]: 4 });
  return x;
}

async function entry(g: Any, date: string, amount: number, userRemark: string) {
  const d = g.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: day(date),
    userRemark,
  }) as Doc;
  await d.append('accounts', {
    account: g.acc('3389'),
    debit: g.fyo.pesa(amount),
    credit: g.fyo.pesa(0),
  });
  await d.append('accounts', {
    account: g.acc('632'),
    debit: g.fyo.pesa(0),
    credit: g.fyo.pesa(amount),
  });
  await d.sync();
  await d.submit();
  return d;
}

// Issue 364: at average cost nothing is wrong there: what the bill put on the
// goods sent back is on the others until the debit note takes it.
test('wrong amounts, average cost: sent back, and the debit note is to come', async (t) => {
  const { g, item, receipt } = await received('MovingAverage');
  const bill = await g.billOf(receipt, '2026-12-14', { [item]: {} });
  await g.sendBack(receipt, item, '2026-12-06', 4);
  await g.ship(item, '2026-12-20', 6);
  t.equal(
    await wrongAmountList(g.fyo, YEARS[0]),
    null,
    'no entry is asked for'
  );
  await g.noteOf(bill, '2026-12-21', { [item]: 4 });
  t.equal(await wrongAmountList(g.fyo, YEARS[0]), null);
  const its = await g.balances('3389', '156', '632');
  t.deepEqual(its, { '3389': 0, '156': 0, '632': 660000 }, 'by itself');
});

// First in, first out: the others have their own VAT only.
for (const method of ['FIFO'] as const) {
  test(`wrong amounts, ${method}: goods sent back before the bill's day`, async (t) => {
    const { g, receipt, lists } = await sentBack(method);
    const [y26, y27] = await lists();
    t.deepEqual(states(y26), ['open']);
    const [line] = y26!.lines;
    t.deepEqual(line.receipts, [receipt.name]);
    t.deepEqual(
      line.cost.map((c) => [c.account, Number(c.amount)]),
      [[g.acc('632'), 40000]]
    );
    t.deepEqual(
      line.open.map((o) => [o.receipt, Number(o.amount)]),
      [[receipt.name, -40000]]
    );
    t.equal(line.stock.length, 0);
    for (const l of LANGS) t.notOk(/[{}]/.test(line.words[l]), `filled, ${l}`);
    t.ok(/40,000 đồng too little on its debit side/.test(line.words.en));
    t.ok(/return for 2026 is filed/.test(y26!.advice!.en));

    t.deepEqual(y27!.lines[0].cost, [], "2027's costs are right");
    t.equal(y27!.lines[0].open.length, 1, '3389 is still wrong');
    t.notOk(/is filed/.test(y27!.advice!.en), 'no return is changed by it');
    t.deepEqual(
      (await lists({ costOnly: true })).map((l) => l?.count ?? 0),
      [1, 0, 0],
      "03/TNDN: only the year whose costs aren't right"
    );
  });

  test(`wrong amounts, ${method}: the accountant's entry`, async (t) => {
    const { g, receipt, lists } = await sentBack(method);
    const all = async () => (await lists()).map(states);

    const first = await entry(g, '2026-12-30', 40000, `for ${receipt.name}`);
    t.deepEqual(await all(), [['corrected'], [], []]);
    const [y26] = await lists();
    t.equal(y26!.count, 0, 'nothing left to do');
    t.equal(y26!.advice, null);
    t.deepEqual(y26!.lines[0].entries, [
      { name: first.name, date: '2026-12-30' },
    ]);
    await first.cancel();
    t.deepEqual(await all(), [['open'], ['open'], ['open']], 'cancelled');

    const next = await entry(g, '2027-01-15', 40000, `(${receipt.name})`);
    t.deepEqual(await all(), [['correctedLater'], ['correctsEarlier'], []]);
    const [here, corrects] = await lists();
    t.ok(/stays wrong here/.test(here!.lines[0].words.en));
    t.deepEqual(
      corrects!.lines[0].cost.map((c) => Number(c.amount)),
      [-40000],
      '2027 has it the other way round'
    );
    await next.cancel();
    const late = await entry(g, '2027-01-15', 40000, 'no number');
    const [possible] = await lists();
    t.ok(/dated after this period/.test(possible!.lines[0].words.en));
    await late.cancel();

    const bare = await entry(g, '2026-12-30', 40000, `not ${receipt.name}9`);
    const [open] = await lists();
    t.deepEqual(states(open), ['open'], 'without the number: still named');
    t.deepEqual(
      open!.lines[0].possible.map((p) => p.name),
      [bare.name]
    );
    await bare.cancel();
    await entry(g, '2026-12-30', 39000, `for ${receipt.name}`);
    const [other] = await lists();
    t.deepEqual(states(other), ['open'], 'another amount');
    t.deepEqual(other!.lines[0].possible, []);
  });
}

for (const method of METHODS) {
  test(`wrong amounts, ${method}: a sale before the bill's day, stock left`, async (t) => {
    const { g, item, receipt, lists } = await received(method);
    await g.billOf(receipt, '2026-12-14', { [item]: {} });
    await g.ship(item, '2026-12-06', 4);
    const [y26] = await lists();
    t.deepEqual(
      y26!.lines[0].stock.map((s) => [
        s.units,
        Number(s.booked),
        Number(s.right),
      ]),
      [[6, 700000, 660000]]
    );
    t.deepEqual(
      y26!.lines[0].cost.map((c) => Number(c.amount)),
      [-40000]
    );
    t.ok(/go out and in again/.test(y26!.advice!.en));

    const move = (movementType: string, value: number) =>
      g.post('StockMovement', { movementType, date: day('2027-01-15') }, [
        {
          item,
          ...(movementType === 'MaterialIssue'
            ? { fromLocation: g.location }
            : { toLocation: g.location }),
          quantity: 6,
          rate: value / 6,
          account: g.acc('632'),
        },
      ]);
    await move('MaterialIssue', 700000);
    await move('MaterialReceipt', 660000);
    const after = await lists();
    t.deepEqual(after.map(states), [['open'], ['correctsEarlier'], []]);
    t.equal(after[1]!.count, 0);
    t.ok(/stock is right again today/.test(after[0]!.lines[0].words.en));
    t.notOk(
      /go out and in again/.test(after[0]!.advice!.en),
      "the stock isn't corrected a second time"
    );
    t.ok(/other way round/.test(after[1]!.lines[0].words.en));
  });

  test(`wrong amounts, ${method}: a cancelled bill, and its new one`, async (t) => {
    const { g, item, receipt } = await received(method);
    const fresh = (schema: string, name: string) =>
      g.fyo.doc.getDoc(schema, name, {
        skipDocumentCache: true,
      }) as Promise<Any>;
    const bill = await g.billOf(receipt, '2026-12-05', { [item]: {} });
    const sale = await g.ship(item, '2026-12-10', 4);
    const invoice = (await draftInvoiceFromStockTransfer(g.fyo, {
      transferType: 'Shipment',
      transfer: sale.name,
      date: '2026-12-10',
    } as Any)) as Any;
    await (await fresh('SalesInvoice', invoice.name)).submit();
    t.equal(await wrongAmountList(g.fyo, YEARS[0]), null, 'right books');

    await (await fresh('PurchaseInvoice', bill.name)).cancel();
    const gone = await wrongAmountList(g.fyo, YEARS[0]);
    t.deepEqual(states(gone), ['cancelled']);
    t.deepEqual(gone!.lines[0].documents, [bill.name]);
    t.deepEqual(
      gone!.lines[0].cost.map((c) => Number(c.amount)),
      [40000]
    );

    t.ok(/enter it again from PREC-/.test(gone!.lines[0].words.en));

    const again = async (rate: number) =>
      g.billOf(
        await fresh('PurchaseReceipt', receipt.name),
        '2026-12-05',
        rate === 100000
          ? { [item]: {} }
          : { [item]: { rate: g.fyo.pesa(rate) } }
      );
    const dearer = await again(105000);
    const price = await wrongAmountList(g.fyo, YEARS[0]);
    t.deepEqual(states(price), ['price']);
    t.ok(/155,000 đồng is open/.test(price!.lines[0].words.en));
    await (await fresh('PurchaseInvoice', dearer.name)).cancel();
    await again(100000);
    t.equal(await wrongAmountList(g.fyo, YEARS[0]), null, 'at the same price');

    // Entered again only in January: December stays wrong, the stock is right.
    const [last] = (await g.fyo.db.getAllRaw('PurchaseInvoice', {
      fields: ['name'],
      filters: { submitted: true, cancelled: false },
    })) as Any[];
    await (await fresh('PurchaseInvoice', last.name)).cancel();
    const lines = async () =>
      (await wrongAmountList(g.fyo, YEARS[0]))!.lines.map((l) => [
        l.state,
        /The stock is right again today/.test(l.words.en),
      ]);
    t.deepEqual(await lines(), [['cancelled', false]]);
    await g.billOf(await fresh('PurchaseReceipt', receipt.name), '2027-01-05', {
      [item]: {},
    });
    t.deepEqual(await lines(), [['cancelled', true]], 'again in January');
  });
}

for (const method of METHODS)
  test(`wrong amounts, ${method}: a cancelled bill of goods beside others`, async (t) => {
    const { g, item, receipt } = await received(method);
    const other = await g.receive(
      [{ item, quantity: 10, rate: 130000 }],
      '2026-12-03'
    );
    const bill = await g.billOf(receipt, '2026-12-05', { [item]: {} });
    const right = await g.billOf(other, '2026-12-05', { [item]: {} });
    const sale = await g.ship(item, '2026-12-10', 4);
    const invoice = (await draftInvoiceFromStockTransfer(g.fyo, {
      transferType: 'Shipment',
      transfer: sale.name,
      date: '2026-12-10',
    } as Any)) as Any;
    const fresh = (schema: string, name: string) =>
      g.fyo.doc.getDoc(schema, name, {
        skipDocumentCache: true,
      }) as Promise<Any>;
    await (await fresh('SalesInvoice', invoice.name)).submit();
    await (await fresh('PurchaseInvoice', bill.name)).cancel();
    const before = await g.fyo.db.getAllRaw('PurchaseInvoice', {});
    const list = await wrongAmountList(g.fyo, YEARS[0]);
    t.deepEqual(states(list), ['cancelled']);
    t.deepEqual(list!.lines[0].documents, [bill.name], 'the cancelled one');
    const { words } = list!.lines[0];
    for (const l of LANGS) t.notOk(words[l].includes(right.name), l);
    t.ok(/Don't have the bill entered again/.test(words.en));
    t.deepEqual(
      await g.fyo.db.getAllRaw('PurchaseInvoice', {}),
      before,
      'asking leaves no draft'
    );
  });

test('wrong amounts: month end and a household settlement name them', async (t) => {
  const { g } = await sentBack(METHODS[0]);
  const check = await g.read('get_period_close_check', {
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(states(check.wrongAmounts), ['open']);
  const settlement = (await householdIncomeSettlement(g.fyo, 2026)) as Any;
  t.ok(
    (settlement.notes as Any[]).some((n) => n.key === 'wrongAmounts'),
    'its note'
  );
  const note = (settlement.notes as Any[]).find(
    (n) => n.key === 'wrongAmounts'
  );
  t.ok(/takes the costs as they are in the books/.test(note.words.en));
  const { lines, advice, steps } = settlement.wrongAmounts;
  t.deepEqual(states(settlement.wrongAmounts), ['open'], 'and for the page');
  t.ok(note.words.en.includes(lines[0].words.en));
  t.equal(steps.map((x: Any) => x.en).join(' '), advice.en, 'by subject');
});

test('wrong amounts: sold out, and the bill entered again by the agent', async (t) => {
  const c = (await make('household', status('taxableIncome'))) as Any;
  const row = { item: 'Hàng', quantity: 4, location: c.location };
  const receipt = await c.write('create_draft_purchase_receipt', {
    party: 'NCC',
    date: '2026-12-02',
    items: [{ ...row, rate: '100000' }],
  });
  await c.post('PurchaseReceipt', receipt.name);
  const enter = async () => {
    const bill = await c.write('draft_invoice_from_receipt', {
      receipt: receipt.name,
      date: '2026-12-14',
      invoiceSeries: '1C26TAA',
      invoiceNumber: '123',
      lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
    });
    await c.post('PurchaseInvoice', bill.name);
    return bill.name as string;
  };
  const bill = await enter();
  const sale = await c.write('create_draft_shipment', {
    party: 'KH',
    date: '2026-12-06',
    items: [{ ...row, rate: '150000' }],
  });
  await c.post('Shipment', sale.name);
  t.deepEqual(await c.balances('632', '1561'), { 632: 400000, 1561: 40000 });
  const { advice } = (await wrongAmountList(c.fyo, '2026-12-31'))!;
  t.ok(
    /bill dated after the goods left\. Is it paid, or .*sold or used on or after its date\? If neither, .*cancel it and enter it again/.test(
      advice!.en
    )
  );
  await c.post('PurchaseInvoice', bill, 'cancel');
  await enter();
  t.deepEqual(await c.balances('632', '1561'), { 632: 440000, 1561: 0 });
  t.equal(await wrongAmountList(c.fyo, '2026-12-31'), null);
});

test('close', closeAll);
