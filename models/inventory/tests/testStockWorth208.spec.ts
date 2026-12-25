/**
 * Issue 208. Posted costs never change, so cancelling a receipt whose goods
 * went out, or dating an outflow back, can leave goods worth less than
 * nothing. Such a document is refused, with what to do. And value left with
 * no goods goes to the next lot, so the lots and the stock add up.
 *
 * All names and figures are made up (shared rule 9).
 */
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { postedInvoicesFrom } from '../stockLinkChecks';
import {
  draftInvoiceFromStockTransfer,
  draftStockTransferFromInvoice,
} from '../stockLinks';
import { firstBelowZero } from '../stockWorth';
import { MovementTypeEnum, ValuationMethod } from '../types';
import {
  assertOutflowsPostable,
  costsNothingOf,
  itemsOnceBelowZero,
  stockLots,
  valuedEntries,
} from '../valuation';
import { getItem, getStockMovement, getStockTransfer } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const BAY = 'Bay A';
const PARTY = 'Corvale Parts';
const { MaterialIssue, MaterialReceipt } = MovementTypeEnum;
const day = (n: number) => new Date(2026, 2, n, 12);

for (const method of [ValuationMethod.FIFO, ValuationMethod.MovingAverage]) {
  const fyo = getTestFyo();
  setupTestFyo(fyo, `${__filename} ${method}`);

  const said = (doing: Promise<unknown>) =>
    doing.then(
      () => 'done',
      (e) => (e as Error).message
    );
  const item = async (name: string) => {
    await fyo.doc.getNewDoc('Item', getItem(name, 10)).sync();
    return name;
  };
  const move = async (
    type: MovementTypeEnum,
    on: number,
    name: string,
    quantity: number,
    rate = 10
  ) => {
    const side = type === MaterialIssue ? 'from' : 'to';
    const doc = await getStockMovement(
      type,
      day(on),
      [{ item: name, [side]: BAY, quantity, rate }],
      fyo
    );
    await doc.sync();
    return doc as Any;
  };
  const posted = async (...args: Parameters<typeof move>) => {
    const doc = await move(...args);
    await doc.submit();
    return doc;
  };
  const transfer = async (
    schema: ModelNameEnum.Shipment | ModelNameEnum.PurchaseReceipt,
    on: number,
    name: string,
    quantity: number,
    rate = 10
  ) => {
    const doc = (await getStockTransfer(
      schema,
      PARTY,
      day(on),
      [{ item: name, location: BAY, quantity, rate }],
      fyo
    )) as Any;
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const cancel = async (doc: Any) =>
    said(((await fyo.doc.getDoc(doc.schemaName, doc.name)) as Any).cancel());
  /** [units, value] of an item, from its entries. */
  const worth = async (name: string) => {
    const last = (await valuedEntries(fyo))
      .filter((e) => e.item === name)
      .at(-1);
    return [last?.balanceQuantity ?? 0, last?.balanceValue.float ?? 0];
  };
  /**
   * 5 at 10 each, 12 at 1 each, then 10 go out. Their cost counts on the
   * first 5, so without those the 2 left are worth less than 0.
   */
  const history = async (
    name: string,
    out: (n: string) => Promise<Any>
  ): Promise<{ first: Any; outflow: Any }> => {
    await item(name);
    const first = await posted(MaterialReceipt, 1, name, 5, 10);
    await posted(MaterialReceipt, 2, name, 12, 1);
    return { first, outflow: await out(name) };
  };
  const issue10 = (n: string) => posted(MaterialIssue, 3, n, 10);
  const ship10 = (n: string) => transfer(ModelNameEnum.Shipment, 3, n, 10);

  test(`${method}: setup`, async (t) => {
    const settings = (await fyo.doc.getDoc('InventorySettings')) as Any;
    await settings.setAndSync('valuationMethod', method);
    await fyo.doc.getNewDoc('Location', { name: BAY }).sync();
    await fyo.doc.getNewDoc('Party', { name: PARTY, role: 'Both' }).sync();
    t.end();
  });

  test(`${method}: cancelling a receipt whose goods went out is refused, and the way out works`, async (t) => {
    const { first, outflow } = await history('Flour', issue10);
    const before = await worth('Flour');
    const words = await cancel(first);
    t.ok(
      words.startsWith(
        `Cancelling StockMovement ${first.name} would leave 2 of Flour in ${BAY} worth `
      ) && words.includes('on 2026-03-03, less than nothing. Nothing was'),
      words
    );
    t.ok(
      words.endsWith(
        `First cancel StockMovement ${outflow.name}. Then cancel this one, and post that one again.`
      ),
      'it names what to cancel first'
    );
    t.deepEqual(await worth('Flour'), before, 'nothing changed');
    t.equal(await cancel(outflow), 'done', 'the later issue is cancelled');
    t.equal(await cancel(first), 'done', 'then the receipt');
    await issue10('Flour');
    t.deepEqual(await worth('Flour'), [2, 2], 'and the issue posted again');
    t.end();
  });

  test(`${method}: a later outflow that can't be done again sends you to the accountant, and says why`, async (t) => {
    const accountant =
      'Pacioli found no steps that make this cancel work. Ask your accountant before you cancel or change anything.';
    const returned = await history('Salt', ship10);
    const back = (await returned.outflow.getReturnDoc()) as Any;
    await back.set('date', day(4));
    await back.items[0].set('quantity', -1);
    await back.sync();
    await back.submit();
    const one = await cancel(returned.first);
    t.ok(
      one.includes(
        `goods of Shipment ${returned.outflow.name} were returned`
      ) &&
        one.includes("and that can't be done again: ") &&
        one.endsWith(accountant) &&
        !one.includes('First cancel'),
      one
    );

    const till = await history('Yeast', ship10);
    await fyo.db.insert(ModelNameEnum.TillSession, {
      name: 'TILL-0001',
      cashier: 'cashier-1',
      status: 'open',
      cashAccount: 'Cash',
      openedAt: day(3),
      created: day(3),
      createdBy: 'test',
      modified: day(3),
      modifiedBy: 'test',
    });
    await fyo.db.update(ModelNameEnum.Shipment, {
      name: till.outflow.name,
      tillSession: 'TILL-0001',
    });
    fyo.doc.removeFromCache(ModelNameEnum.Shipment, till.outflow.name);
    const two = await cancel(till.first);
    t.ok(
      two.includes(`Shipment ${till.outflow.name} is a sale at the till`) &&
        two.includes("and that can't be done again: ") &&
        two.endsWith(accountant),
      two
    );
    t.end();
  });

  for (const noted of [false, true])
    test(`${method}: a later shipment made from an invoice${
      noted ? ' with a credit note' : ''
    }: cancelled, and made again from it`, async (t) => {
      const name = await item(noted ? 'Peas' : 'Beans');
      const first = await posted(MaterialReceipt, 1, name, 5, 10);
      await posted(MaterialReceipt, 2, name, 12, 1);
      const invoice = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
        party: PARTY,
        account: 'Debtors',
        date: day(3),
      }) as Any;
      await invoice.append('items', { item: name, quantity: 10, rate: 20 });
      await invoice.sync();
      await invoice.submit();
      const ship = async () => {
        const made = await draftStockTransferFromInvoice(fyo, {
          invoiceType: 'SalesInvoice',
          invoice: invoice.name,
          date: '2026-03-03',
          location: BAY,
        });
        const doc = (await fyo.doc.getDoc('Shipment', made.name)) as Any;
        await doc.submit();
        return doc;
      };
      const shipment = await ship();
      if (noted) {
        const note = (await invoice.getReturnDoc()) as Any;
        await note.set({ date: day(4), returnReason: 'Price too high' });
        await note.items[0].set('quantity', -4);
        await note.sync();
        await note.submit();
      }
      const words = await cancel(first);
      t.ok(
        words.endsWith(
          `First cancel Shipment ${String(
            shipment.name
          )}. Then cancel this one, and post that one again, from its invoice ${String(
            invoice.name
          )}.`
        ),
        words
      );
      // To its end.
      t.equal(await cancel(shipment), 'done', 'the shipment cancels');
      t.equal(await cancel(first), 'done', 'then the receipt');
      const again = await ship();
      t.equal(again.items[0].quantity, 10, 'all of it shipped again');
      t.deepEqual(await worth(name), [2, 2], '2 left, at 1 each');
      t.end();
    });

  for (const noted of [false, true])
    test(`${method}: a later shipment an invoice was made from${
      noted ? ', with a credit note' : ''
    }: the accountant's`, async (t) => {
      const name = await item(noted ? 'Chard' : 'Kale');
      const first = await posted(MaterialReceipt, 1, name, 5, 10);
      await posted(MaterialReceipt, 2, name, 12, 1);
      const party = (await fyo.doc.getDoc('Party', PARTY)) as Any;
      await party.setAndSync('defaultAccount', 'Debtors');
      const shipment = await transfer(ModelNameEnum.Shipment, 3, name, 10, 20);
      const made = await draftInvoiceFromStockTransfer(fyo, {
        transferType: 'Shipment',
        transfer: shipment.name,
      });
      const invoice = (await fyo.doc.getDoc('SalesInvoice', made.name)) as Any;
      await invoice.submit();
      if (noted) {
        const note = (await invoice.getReturnDoc()) as Any;
        await note.set({ date: day(4), returnReason: 'Price too high' });
        await note.sync();
        await note.submit();
      }
      const words = await cancel(first);
      t.ok(
        words.includes(
          `Shipment ${String(shipment.name)} was invoiced (${String(
            invoice.name
          )}`
        ) && words.includes('Pacioli found no steps'),
        words
      );
      const names = await postedInvoicesFrom(fyo, shipment);
      t.ok(
        names.includes(invoice.name),
        `the cancel's own test: ${names.join(', ')}`
      );
      t.end();
    });

  test(`${method}: a customer's return is never refused`, async (t) => {
    await item('Oats');
    await posted(MaterialReceipt, 1, 'Oats', 10, 10);
    const sale = await transfer(ModelNameEnum.Shipment, 2, 'Oats', 4);
    const back = (await sale.getReturnDoc()) as Any;
    await back.set('date', day(3));
    await back.sync();
    t.equal(await said(back.submit()), 'done', 'it posts');
    t.deepEqual(await worth('Oats'), [10, 100], 'the goods are back');
    t.end();
  });

  test(`${method}: the tolerance is one minor unit for each entry from the document on`, (t) => {
    const entry = (n: number, quantity: number, value: string): Any => ({
      name: String(n),
      date: `2026-03-0${n}`,
      item: 'Rice',
      location: BAY,
      batch: '',
      quantity,
      value: fyo.pesa(value),
      referenceType: 'StockMovement',
      referenceName: `M-${n}`,
    });
    const at = (second: string) =>
      firstBelowZero(
        fyo,
        { schemaName: 'StockMovement', name: 'M-1' },
        [
          entry(1, 0.3, '1.00'),
          entry(2, 0.6, '1.00'),
          entry(3, -0.3, second),
          entry(4, -0.1, '0.00'),
        ],
        '2026-03-01',
        2
      );
    // By the third entry: the document's own and two later ones.
    t.equal(at('-1.03'), null, '3 cents under after 3 entries: allowed');
    t.equal(at('-1.04')?.date, '2026-03-03', '4 cents under: refused there');
    t.end();
  });

  if (method === ValuationMethod.MovingAverage) {
    test('MovingAverage: an issue dated back is refused when the goods left would be worth less than nothing', async (t) => {
      await item('Barley');
      await posted(MaterialReceipt, 1, 'Barley', 10, 10);
      await posted(MaterialReceipt, 5, 'Barley', 10, 1);
      const later = await posted(MaterialIssue, 10, 'Barley', 15);
      t.deepEqual(await worth('Barley'), [5, 27.5], '5 left at the average');
      const back = await move(MaterialIssue, 2, 'Barley', 4);
      const words = await said(back.submit());
      t.ok(
        words.startsWith('Posting StockMovement ') &&
          words.includes('would leave 1 of Barley') &&
          words.endsWith(
            `First cancel StockMovement ${later.name}. Then post this one, and post that one again.`
          ),
        words
      );
      t.deepEqual(await worth('Barley'), [5, 27.5], 'nothing was posted');

      // When the later one can't be done again: what to do instead.
      await item('Quinoa');
      await posted(MaterialReceipt, 1, 'Quinoa', 10, 10);
      await posted(MaterialReceipt, 5, 'Quinoa', 10, 1);
      const sold = await transfer(ModelNameEnum.Shipment, 10, 'Quinoa', 15);
      const goesBack = (await sold.getReturnDoc()) as Any;
      await goesBack.set('date', day(11));
      await goesBack.items[0].set('quantity', -1);
      await goesBack.sync();
      await goesBack.submit();
      const stuck = await said(
        (await move(MaterialIssue, 2, 'Quinoa', 4)).submit()
      );
      t.ok(
        stuck.endsWith(
          `that can't be done again: goods of Shipment ${sold.name} were returned. Leave this one as a draft. Ask your accountant how to put it right.`
        ),
        stuck
      );

      const sale = (await getStockTransfer(
        ModelNameEnum.Shipment,
        PARTY,
        day(2),
        [{ item: 'Barley', location: BAY, quantity: 4, rate: 10 }],
        fyo
      )) as Any;
      t.ok(
        (await said(assertOutflowsPostable(sale))).includes(
          'less than nothing'
        ),
        'a shipment of the same goods is refused too'
      );
      sale.tillSession = 'TILL-0001';
      t.equal(
        await said(assertOutflowsPostable(sale)),
        'done',
        'a sale at the till never is'
      );
      t.end();
    });

    test('MovingAverage: value left when the last unit goes is in the next lot', async (t) => {
      await item('Maize');
      await posted(MaterialReceipt, 1, 'Maize', 10, 1);
      await posted(MaterialReceipt, 5, 'Maize', 10, 10);
      await posted(MaterialIssue, 10, 'Maize', 15);
      // 5 at 5.50 are left; on day 2 they cost 1 each.
      await posted(MaterialIssue, 2, 'Maize', 5);
      t.deepEqual(await worth('Maize'), [0, 22.5], '22.50 with no goods');
      await posted(MaterialReceipt, 11, 'Maize', 5, 2);
      t.deepEqual(await worth('Maize'), [5, 32.5], 'the stock has it');
      const lots = (await stockLots(fyo)).find((l) =>
        l.key.startsWith('Maize\u0000')
      )!;
      t.deepEqual(
        [lots.lots.map((l) => [l.quantity, l.value.float]), lots.waiting.float],
        [[[5, 32.5]], 0],
        'and so does the lot'
      );
      await posted(MaterialIssue, 12, 'Maize', 5);
      t.deepEqual(await worth('Maize'), [0, 0], 'all out: nothing is left');
      t.end();
    });
  }

  test(`${method}: less than nothing left behind, more than the next goods are worth: every sale posts`, async (t) => {
    const name = await item('Farro');
    const row = (n: number, quantity: number, value: number) =>
      fyo.db.insert(ModelNameEnum.StockLedgerEntry, {
        name: `LOW-${n}`,
        date: day(n),
        item: name,
        location: BAY,
        quantity,
        rate: fyo.pesa(value / quantity),
        value: fyo.pesa(value),
        referenceType: 'StockMovement',
        referenceName: `LOW-${n}`,
        created: day(n),
        createdBy: 'test',
        modified: day(n),
        modifiedBy: 'test',
      });
    // As an older version left it: no goods, and -23.93.
    await row(1, 10, 100);
    await row(2, -10, -123.93);
    const docs: Any[] = [];
    const step = async (
      type: MovementTypeEnum,
      on: number,
      quantity: number,
      cost: number,
      left: [number, number],
      waits: number
    ) => {
      docs.push(await posted(type, on, name, quantity, 10));
      const own = (await valuedEntries(fyo)).filter((e) => e.item === name);
      t.equal(own[own.length - 1].value.float, cost, `${quantity}: ${cost}`);
      t.deepEqual(await worth(name), left, `${left.join(' worth ')}`);
      const lots = (await stockLots(fyo)).find((l) => l.key.startsWith(name))!;
      t.equal(lots.waiting.float, waits, `${waits} waits`);
      t.ok(
        lots.lots.every((l) => !l.value.isNegative()) &&
          lots.lots
            .reduce((a, l) => a.add(l.value), lots.waiting)
            .sub(lots.value)
            .isZero(),
        'no lot below 0; with what waits, the lots are the stock'
      );
    };
    await step(MaterialReceipt, 3, 2, 20, [2, -3.93], -3.93);
    await step(MaterialIssue, 4, 1, 0, [1, -3.93], -3.93);
    await step(MaterialIssue, 5, 1, 0, [0, -3.93], -3.93);
    await step(MaterialReceipt, 6, 10, 100, [10, 96.07], 0);
    await step(MaterialIssue, 7, 4, -38.43, [6, 57.64], 0);
    await step(MaterialIssue, 8, 6, -57.64, [0, 0], 0);
    for (const doc of docs.reverse()) await cancel(doc);
    for (const n of [1, 2])
      await fyo.db.delete(ModelNameEnum.StockLedgerEntry, `LOW-${n}`);
    t.end();
  });

  test(`${method}: goods an older version left worth less than nothing: no lot is below 0`, async (t) => {
    const name = await item('Teff');
    // 2 in for 20, then 1 out at 70: the one left was worth -50.
    const rows = [
      [2, 20],
      [-1, -70],
    ];
    for (const [i, [quantity, value]] of rows.entries())
      await fyo.db.insert(ModelNameEnum.StockLedgerEntry, {
        name: `TEFF-${i}`,
        date: day(1 + i),
        item: name,
        location: BAY,
        quantity,
        rate: fyo.pesa(value / quantity),
        value: fyo.pesa(value),
        referenceType: 'StockMovement',
        referenceName: `TEFF-${i}`,
        created: day(1 + i),
        createdBy: 'test',
        modified: day(1 + i),
        modifiedBy: 'test',
      });
    const lots = async () => {
      const s = (await stockLots(fyo)).find((l) => l.key.startsWith(name))!;
      return [s.lots.map((l) => [l.quantity, l.value.float]), s.waiting.float];
    };
    t.deepEqual(await lots(), [[[1, 0]], -50], 'the one left at 0; -50 waits');
    const receipt = await posted(MaterialReceipt, 3, name, 10, 10);
    t.deepEqual(
      await lots(),
      [
        [
          [1, 0],
          [10, 50],
        ],
        0,
      ],
      'the 10 that came in have it'
    );
    const draft = await move(MaterialIssue, 4, name, 1);
    const why = async (doc: Any) =>
      (await costsNothingOf(doc)).map((r) => [r.quantity, r.reason, r.worth]);
    const fifo = method === ValuationMethod.FIFO;
    const madeUp = fifo ? [[1, 'MADE_UP', null]] : [];
    t.deepEqual(await why(draft), madeUp, 'why its cost is 0, on the draft');
    await draft.submit();
    const issue = draft;
    t.deepEqual(await why(issue), madeUp, 'and once posted');
    const own = (await valuedEntries(fyo)).filter((e) => e.item === name);
    t.equal(
      own[own.length - 1].value.float,
      method === ValuationMethod.FIFO ? 0 : -4.55,
      'one out: by FIFO the old one, at 0'
    );
    await cancel(issue);
    await cancel(receipt);
    for (const i of [0, 1])
      await fyo.db.delete(ModelNameEnum.StockLedgerEntry, `TEFF-${i}`);
    t.end();
  });

  if (method === ValuationMethod.FIFO) {
    test('FIFO: a return to the supplier that takes out more than the goods there cost is refused, also when none are left', async (t) => {
      await item('Lentils');
      await fyo.doc.getNewDoc('Location', { name: 'Bay B' }).sync();
      const receipt = (await getStockTransfer(
        ModelNameEnum.PurchaseReceipt,
        PARTY,
        day(1),
        [
          { item: 'Lentils', location: BAY, quantity: 2, rate: 5 },
          { item: 'Lentils', location: 'Bay B', quantity: 2, rate: 5 },
        ],
        fyo
      )) as Any;
      await receipt.sync();
      await receipt.submit();
      // They go back at 5 each: 10 from Bay A, where the goods cost only 2.
      await fyo.db.insert(ModelNameEnum.StockLedgerEntry, {
        name: 'LENTILS-1',
        date: day(1),
        item: 'Lentils',
        location: BAY,
        quantity: 0,
        rate: fyo.pesa(0),
        value: fyo.pesa(-8),
        referenceType: 'StockMovement',
        referenceName: 'LENTILS-1',
        created: day(1),
        createdBy: 'test',
        modified: day(1),
        modifiedBy: 'test',
      });
      const back = (await receipt.getReturnDoc()) as Any;
      await back.set('date', day(2));
      await back.sync();
      const words = await said(back.submit());
      t.ok(
        words.includes(`would leave no Lentils in ${BAY}, but a value of `) &&
          words.includes('The goods there cost less'),
        words
      );
      await fyo.db.delete(ModelNameEnum.StockLedgerEntry, 'LENTILS-1');
      t.end();
    });

    test('FIFO: goods that came in after value was left behind: what they cost by hand', async (t) => {
      // As an older version stored them: 10 in at 100, and 10 out that left a
      // rest. Quantity and value of each entry, then what goes out now.
      const cases: [string, [number, number][], number[], number[]][] = [
        // 10.00 left: the lot of 50 has 60, so 4 cost 24 (20 before).
        [
          'Rye',
          [
            [10, 100],
            [-10, -90],
            [10, 50],
          ],
          [4, 6],
          [-24, -36],
        ],
        // 5.00 too much went out: the lot has 45, so 4 cost 18 (20 before).
        [
          'Spelt',
          [
            [10, 100],
            [-10, -105],
            [10, 50],
          ],
          [4, 6],
          [-18, -27],
        ],
        // The first lot has it: 35, then the second's own 50 (25 and 60).
        [
          'Millet',
          [
            [10, 100],
            [-10, -90],
            [5, 25],
            [5, 50],
          ],
          [5, 5],
          [-35, -50],
        ],
      ];
      for (const [name, stored, outs, costs] of cases) {
        await item(name);
        const names = stored.map((_, i) => `OLD-${name}-${i}`);
        for (const [i, [quantity, value]] of stored.entries())
          await fyo.db.insert(ModelNameEnum.StockLedgerEntry, {
            name: names[i],
            date: day(1 + i),
            item: name,
            location: BAY,
            quantity,
            rate: fyo.pesa(value / quantity),
            value: fyo.pesa(value),
            referenceType: 'StockMovement',
            referenceName: names[i],
            created: day(1 + i),
            createdBy: 'test',
            modified: day(1 + i),
            modifiedBy: 'test',
          });
        const issues: Any[] = [];
        for (const q of outs)
          issues.push(await posted(MaterialIssue, 10, name, q));
        const entries = (await valuedEntries(fyo)).filter(
          (e) => e.item === name
        );
        t.deepEqual(
          entries.slice(stored.length).map((e) => e.value.float),
          costs,
          `${name}: ${costs.join(' and ')}`
        );
        t.deepEqual(await worth(name), [0, 0], 'all out, nothing left');
        // The stored rows have no ledger entries: taken out again, so the
        // books of this test stay sound.
        for (const doc of issues.reverse()) await cancel(doc);
        for (const n of names)
          await fyo.db.delete(ModelNameEnum.StockLedgerEntry, n);
      }
      t.end();
    });
  }

  test(`${method}: the items once worth less than nothing, also where only a lot of them was`, async (t) => {
    await item('Sorghum');
    await posted(MaterialReceipt, 1, 'Sorghum', 5, 10);
    await posted(MaterialIssue, 2, 'Sorghum', 5);
    await item('Buckwheat');
    // The second lot came in below 0 in an older version; the stock never was.
    const names = ['OLD-Buckwheat-0', 'OLD-Buckwheat-1'];
    for (const [i, value] of [100, -60].entries())
      await fyo.db.insert(ModelNameEnum.StockLedgerEntry, {
        name: names[i],
        date: day(1 + i),
        item: 'Buckwheat',
        location: BAY,
        quantity: 5,
        rate: fyo.pesa(value / 5),
        value: fyo.pesa(value),
        referenceType: 'StockMovement',
        referenceName: names[i],
        created: day(1 + i),
        createdBy: 'test',
        modified: day(1 + i),
        modifiedBy: 'test',
      });
    const once = await itemsOnceBelowZero(fyo);
    t.ok(once.has('Buckwheat'), 'a lot of it was');
    t.notOk(once.has('Sorghum'), 'never below 0');
    const first = await posted(MaterialIssue, 10, 'Buckwheat', 5);
    const second = await move(MaterialIssue, 10, 'Buckwheat', 5);
    t.deepEqual(
      (await costsNothingOf(second)).map((r) => [r.reason, r.quantity]),
      method === ValuationMethod.FIFO ? [['MADE_UP', 5]] : [],
      'and that is who can have the note'
    );
    await cancel(first);
    // 100 in for 100, which made up for the -50 left: 50 for 100 of them.
    await item('Amaranth');
    await posted(MaterialReceipt, 1, 'Amaranth', 5, 10);
    const out = await posted(MaterialIssue, 2, 'Amaranth', 5);
    const [entry] = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: ['name', 'value'],
      filters: { referenceType: 'StockMovement', referenceName: out.name },
    })) as { name: string; value: string }[];
    const worthOf = (value: string | number) =>
      fyo.db.update(ModelNameEnum.StockLedgerEntry, {
        name: entry.name,
        value: fyo.pesa(value).store,
      });
    await worthOf(-100);
    await posted(MaterialReceipt, 3, 'Amaranth', 100, 1);
    const pinch = await move(MaterialIssue, 10, 'Amaranth', 0.005);
    t.deepEqual(
      await costsNothingOf(pinch),
      [],
      'a cost that only rounds to 0 is no such case'
    );
    // The first lot all gone to what was below 0, and the stock worth more.
    await worthOf(-150);
    await posted(MaterialReceipt, 4, 'Amaranth', 100, 1);
    t.deepEqual(
      (
        await costsNothingOf(await move(MaterialIssue, 10, 'Amaranth', 0.005))
      ).map((r) => r.reason),
      method === ValuationMethod.FIFO ? ['MADE_UP'] : [],
      'by moving average, not while the stock is worth more than 0'
    );
    await worthOf(entry.value);
    for (const n of names)
      await fyo.db.delete(ModelNameEnum.StockLedgerEntry, n);
    t.end();
  });

  // 208 S4-3 (verifier's mutant): two lines of one item at one place are
  // said once, with both quantities.
  test(`${method}: two lines of one item are one row of the note`, async (t) => {
    await item('Fonio');
    await posted(MaterialReceipt, 1, 'Fonio', 5, 10);
    const out = await posted(MaterialIssue, 2, 'Fonio', 5);
    const [entry] = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: ['name', 'value'],
      filters: { referenceType: 'StockMovement', referenceName: out.name },
    })) as { name: string; value: string }[];
    // As an older version left it: no goods, and -50.
    await fyo.db.update(ModelNameEnum.StockLedgerEntry, {
      name: entry.name,
      value: fyo.pesa(-100).store,
    });
    await posted(MaterialReceipt, 3, 'Fonio', 2, 10);
    const two = await getStockMovement(
      MaterialIssue,
      day(4),
      [
        { item: 'Fonio', from: BAY, quantity: 1, rate: 10 },
        { item: 'Fonio', from: BAY, quantity: 1, rate: 10 },
      ] as Any,
      fyo
    );
    await two.sync();
    const rows = await costsNothingOf(two as Any);
    t.deepEqual(
      rows.map((r) => [
        r.item,
        r.location,
        r.quantity,
        r.reason,
        r.worth?.float,
      ]),
      [['Fonio', BAY, 2, 'BELOW_ZERO', -30]],
      'one row, of 2, with what the stock is worth'
    );
    await fyo.db.update(ModelNameEnum.StockLedgerEntry, entry);
    t.end();
  });

  closeTestFyo(fyo, `${__filename} ${method}`);
}
