/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 485: a goods return of billed goods can be entered again only for a
 * debit note. Whoever asks for a cancel, of the debit note, the bill, the
 * receipt or a production, reads that check before any step, and has it on the
 * steps as data. Made-up shops.
 */
import { creditFirst } from 'models/inventory/creditFirst';
import type { PostingGate } from 'models/posting/gate';
import test from 'tape';
import { goodsBackNote } from '../goodsBackNote';
import { cancelBackNote } from '../enteredAgain';
import { approvalsPostingGate } from '../postingGate';
import { closeAll } from './vatCompany287';
import { day, goods } from './vatGoods287';

type Any = any;
const [RECEIPT, BILL] = ['PurchaseReceipt', 'PurchaseInvoice'];
const CHECK = 'Before cancelling anything, check which units on';
const apart = () => new Promise((done) => setTimeout(done, 3));

async function shop(
  kind: 'tt133' | 'household',
  lines: number[][],
  method: 'FIFO' | 'MovingAverage' = 'FIFO'
) {
  let asks = false;
  const gate: PostingGate = {
    id: approvalsPostingGate.id,
    check: (request, fyo) =>
      asks
        ? approvalsPostingGate.check(request, fyo)
        : Promise.resolve({ allow: true, ref: 'made up' }),
  };
  const g: Any = await goods(method, kind, gate);
  const { fyo, location } = g;
  const [item, made] = [await g.item(), await g.item()];
  const receipt = await g.receive(
    lines.map(([quantity, rate]) => ({ item, quantity, rate })),
    '2026-11-01'
  );
  await apart();
  const then = async (doc: Promise<Any>) => {
    const { name } = await doc;
    await apart();
    return name as string;
  };
  const draftBill = async (on = '2026-11-01') =>
    (
      await g.write('draft_invoice_from_receipt', {
        ...{ receipt: receipt.name, date: on },
      })
    ).name as string;
  const postBill = async (name: string) => {
    await (await fyo.doc.getDoc(BILL, name)).submit();
    await apart();
    return name;
  };
  const bill = async (on?: string) => postBill(await draftBill(on));
  /** A goods return as the agent drafts it, for goods that weren't billed. */
  const backByTool = async (on: string, line: number, quantity: number) => {
    const { name } = await g.write('draft_stock_return', {
      against: { schemaName: RECEIPT, name: receipt.name },
      lines: [{ line: receipt.items[line - 1].name, quantity }],
      date: on,
    });
    await (await fyo.doc.getDoc(RECEIPT, name)).submit();
    await apart();
    return name as string;
  };
  /** A debit note for `quantity` of line `line` of the bill. */
  const note = async (
    of: string,
    on: string,
    line: number,
    quantity: number
  ) => {
    const { name } = await g.write('create_draft_credit_note', {
      ...{ invoiceType: BILL, invoice: of, date: on },
      returnReason: 'made up',
      lines: [{ line, item, quantity: String(quantity) }],
    });
    await (await fyo.doc.getDoc(BILL, name)).submit();
    await apart();
    return name as string;
  };
  const goodsFor = async (name: string, on: string) => {
    const { drafts } = await g.write('draft_stock_return_for_note', {
      ...{ invoiceType: BILL, note: name, date: on },
    });
    await (await fyo.doc.getDoc(RECEIPT, drafts[0].name)).submit();
    await apart();
    return drafts[0].name as string;
  };
  const back = (on: string, quantity: number, rate: number) =>
    then(g.sendBack(receipt, item, on, quantity, rate));
  const sale = (on: string, quantity: number, of = item) =>
    then(g.ship(of, on, quantity));
  const make = (on: string, quantity: number) =>
    then(
      g.post('StockMovement', { movementType: 'Manufacture', date: day(on) }, [
        { item, fromLocation: location, quantity, rate: 1 },
        { item: made, toLocation: location, quantity: 1, rate: 300000 },
      ])
    );
  /** What the agent gets when it asks for the cancel. */
  const refusal = async (schemaName: string, name: string): Promise<Any> => {
    asks = true;
    try {
      await g.write('request_approval', { schemaName, name, action: 'cancel' });
      return { message: 'not refused', details: {} };
    } catch (error) {
      return error;
    } finally {
      asks = false;
    }
  };
  return {
    ...{ fyo, made, receipt: receipt.name as string },
    ...{ bill, draftBill, postBill, note, goodsFor, back, sale, make },
    backByTool,
    refusal,
  };
}

/** The check is there for `names` only: in the words first, and as data. */
function checked(t: test.Test, e: Any, names: string[], what: string) {
  const message = String(e.message);
  const at = message.indexOf(CHECK);
  t.ok(at >= 0, `${what}: said`);
  const its = message.slice(at, message.indexOf(' the supplier billed', at));
  for (const name of names) t.ok(its.includes(name), `${what}: ${name}`);
  const before = message.slice(0, at);
  t.notOk(/\bcancel (these|Purchase|Shipment|Stock|goods)/i.test(before));
  const steps = (e.details.cancelFirst ?? e.details.inTheWay ?? []) as Any[];
  t.deepEqual(
    steps.filter((s) => s.checkCredit).map((s) => s.name as string),
    names,
    `${what}: marked`
  );
  return steps;
}

const LINES = [
  [4, 80000],
  [3, 200000],
];

test('485: no credit, or a part: from the note and the receipt', async (t) => {
  for (const kind of ['tt133', 'household'] as const)
    for (const isPart of [false, true]) {
      const s = await shop(kind, LINES);
      const what = `${kind}, ${isPart ? 'a part' : 'none'}`;
      const bill = await s.bill();
      const note = await s.note(bill, '2026-11-02', 2, 2);
      const back = await s.back('2026-11-03', 2, 80000);
      // The supplier credited one of the two.
      const part = isPart ? await s.note(bill, '2026-11-04', 1, 1) : null;

      const own = await s.refusal(BILL, note);
      const its = checked(t, own, [back], `${what}, the note`);
      t.ok(its[0].checkFirst.startsWith(CHECK), 'as data, too');
      t.equal(own.message.split(CHECK).length, 2, 'said once');
      t.notOk(own.message.includes('First cancel'), 'one order only');

      const steps = checked(
        t,
        await s.refusal(RECEIPT, s.receipt),
        [back],
        `${what}, the receipt`
      );
      t.ok(steps[0].checkFirst.startsWith(CHECK), 'on the first step');
      t.ok(
        steps.slice(1).every((x) => !x.checkFirst),
        'and once'
      );
      const names = steps.map((x) => x.name as string);
      t.deepEqual(
        [...names].sort(),
        [bill, note, back, ...(part ? [part] : [])].sort(),
        'all of it'
      );

      // The bill names its debit notes only: theirs is the check.
      const { message } = await s.refusal(BILL, bill);
      t.ok(message.includes(note), 'the bill: its debit notes');
      t.notOk(message.includes(back), 'the bill: not the goods return');
      t.notOk(message.includes(CHECK), 'the bill: so no check yet');
    }
  await closeAll();
  t.end();
});

test('485: at average cost, from the note', async (t) => {
  const s = await shop('tt133', LINES, 'MovingAverage');
  const note = await s.note(await s.bill(), '2026-11-02', 2, 2);
  const back = await s.back('2026-11-03', 1, 80000);
  const e = await s.refusal(BILL, note);
  const steps = checked(t, e, [back], 'the note');
  t.ok(steps[0].checkFirst.startsWith(CHECK), 'as data, too');
  const { message } = e as { message: string };
  t.ok(message.indexOf(CHECK) < message.indexOf('First cancel'), 'before it');
  t.equal(message.split(CHECK).length, 2, 'once');
  await closeAll();
  t.end();
});

test('485: two goods returns, one of them for a debit note', async (t) => {
  const s = await shop('tt133', LINES);
  const bill = await s.bill();
  const note = await s.note(bill, '2026-11-02', 2, 2);
  const credited = await s.goodsFor(note, '2026-11-02');
  const back = await s.back('2026-11-03', 1, 80000);
  const steps = checked(
    t,
    await s.refusal(RECEIPT, s.receipt),
    [back],
    'the receipt'
  );
  t.ok(steps.some((x) => x.name === credited && !x.checkCredit));
  t.notOk(steps[0].checkFirst.includes(credited), 'the note is its credit');
  const refs = [credited, back].map((name) => ({ schemaName: RECEIPT, name }));
  t.deepEqual((await creditFirst(s.fyo, refs))?.names, [back]);
  await closeAll();
  t.end();
});

test('485: from a note, with a credited and an uncredited return since', async (t) => {
  for (const isLast of [true, false]) {
    const s = await shop('tt133', LINES);
    const bill = await s.bill();
    const asked = await s.note(bill, '2026-11-02', 2, 1);
    const others = async (on: string) =>
      s.goodsFor(await s.note(bill, on, 2, 1), on);
    const first = isLast ? await others('2026-11-03') : '';
    const back = await s.back('2026-11-04', 1, 80000);
    const credited = first || (await others('2026-11-05'));
    const e = await s.refusal(BILL, asked);
    const steps = checked(t, e, [back], 'the note');
    t.deepEqual(
      steps.map((x) => x.name as string),
      isLast ? [back, credited] : [credited, back],
      'both, the latest first'
    );
    t.ok(steps[0].checkFirst.startsWith(CHECK), 'before the first of them');
    t.notOk(e.message.includes('First cancel'), 'no second order');
    const [a, b] = steps.map((x) => String(e.message).lastIndexOf(x.name));
    t.ok(a > 0 && a < b, 'the same order in the words');
  }
  await closeAll();
  t.end();
});

test('485: from a production, with and without a bill', async (t) => {
  for (const isBilled of [true, false]) {
    const s = await shop('tt133', [
      [5, 120000],
      [6, 200000],
    ]);
    if (isBilled) await s.bill();
    const made = await s.make('2026-11-02', 4);
    const sold = await s.sale('2026-11-03', 1, s.made);
    const back = await s.back('2026-11-04', 5, 120000);
    const e = await s.refusal('StockMovement', made);
    const names = (e.details.cancelFirst as Any[]).map((x) => x.name as string);
    t.deepEqual(names, [back, sold], 'the steps');
    if (isBilled) checked(t, e, [back], 'a production');
    else t.notOk(JSON.stringify(e.details).includes('checkCredit'), 'no bill');
    if (!isBilled) t.notOk(e.message.includes(CHECK), 'nothing to credit');
  }
  await closeAll();
  t.end();
});

test('485: no step is named after "Cancel nothing"', async (t) => {
  const s = await shop('tt133', LINES);
  const note = await s.note(await s.bill(), '2026-11-02', 2, 2);
  await s.goodsFor(note, '2026-11-02');
  await s.back('2026-11-03', 1, 80000);
  await s.sale('2026-11-04', 1);
  const e = await s.refusal(BILL, note);
  t.match(e.message, /Cancel nothing\. Ask your accountant/);
  t.notOk(/first cancel/i.test(e.message), 'no step after it');
  t.notOk(e.details.inTheWay || e.details.cancelFirst, 'nor as data');
  await closeAll();
  t.end();
});

test('485: goods that went back before the bill', async (t) => {
  // Two cases: the bill leaves them out, or was drafted before and has them.
  for (const isCounted of [false, true]) {
    const s = await shop('tt133', LINES);
    const drafted = isCounted ? await s.draftBill() : null;
    const back = await s.back('2026-11-01', 1, 80000);
    const bill = drafted ? await s.postBill(drafted) : await s.bill();
    const ask = [{ schemaName: RECEIPT, name: back }];
    t.deepEqual(
      (await creditFirst(s.fyo, ask))?.names ?? [],
      isCounted ? [back] : [],
      isCounted ? 'the bill has them' : 'the bill leaves them out'
    );
    // Cancelled too, the bill comes after the goods return again.
    t.equal(
      await creditFirst(s.fyo, [{ schemaName: BILL, name: bill }, ...ask]),
      null,
      'with the bill'
    );
  }
  await closeAll();
  t.end();
});

test('485: a receipt that was made from its bill', async (t) => {
  const g: Any = await goods('FIFO', 'tt133');
  const { fyo, location } = g;
  const item = await g.item();
  const bill = fyo.doc.getNewDoc(BILL, {
    party: 'NCC',
    date: day('2026-11-01'),
    account: g.acc('331'),
  }) as Any;
  await bill.append('items', {
    ...{ item, quantity: 5, rate: 80000 },
    account: g.acc('3389'),
  });
  await bill.sync();
  await bill.submit();
  const receipt = await bill.getStockTransfer();
  await receipt.set('date', day('2026-11-02'));
  for (const line of receipt.items) await line.set('location', location);
  await receipt.sync();
  await receipt.submit();
  await apart();
  const { name } = await g.sendBack(receipt, item, '2026-11-03', 1, 80000);
  const from = await fyo.getValue(RECEIPT, receipt.name, 'backReference');
  t.equal(from, bill.name, 'its bill');
  t.deepEqual(
    (await creditFirst(fyo, [{ schemaName: RECEIPT, name }]))?.names,
    [name],
    'billed'
  );
  await closeAll();
  t.end();
});

test('485: goods that the bill left out can go back on its day', async (t) => {
  const s = await shop('tt133', LINES);
  const back = await s.back('2026-11-01', 1, 80000);
  await s.sale('2026-11-02', 1);
  await s.bill('2026-11-03');
  const doc = await s.fyo.doc.getDoc(RECEIPT, back);
  const said = (await cancelBackNote(doc))?.words.en ?? '';
  t.notOk(said.includes('the supplier billed'), 'not billed');
  t.match(said, /can be entered again with the date 3 Nov 2026/, "the bill's");
  await doc.cancel();
  t.ok(await s.backByTool('2026-11-03', 1, 1), 'and the agent can do so');
  await closeAll();
  t.end();
});

test('485: the page of a goods return says it, too', async (t) => {
  const says = async (s: Any, name: string) => {
    const doc = await s.fyo.doc.getDoc(RECEIPT, name);
    return (await cancelBackNote(doc)) as Any;
  };
  const s = await shop('tt133', LINES);
  // It went back before the bill: the bill doesn't have it.
  const early = await s.back('2026-11-01', 1, 80000);
  const note = await s.note(await s.bill(), '2026-11-02', 2, 1);
  const credited = await s.goodsFor(note, '2026-11-02');
  const back = await s.back('2026-11-03', 1, 80000);
  const at = {
    en: 'Check which units on this return the supplier billed',
    vi: 'nhà cung cấp đã lập hóa đơn cho phần hàng nào',
    pl: 'które sztuki z tego zwrotu dostawca ujął na fakturze',
  };
  const note0 = await says(s, back);
  for (const lang of ['en', 'vi', 'pl'] as const) {
    t.ok(note0.words[lang].includes(at[lang]), `${lang}: on the page`);
    t.ok(note0.above[lang].includes(at[lang]), `${lang}: beside the buttons`);
  }
  for (const name of [early, credited])
    t.notOk((await says(s, name)).words.en.includes(at.en), 'not for this one');
  const posted = await s.fyo.doc.getDoc(RECEIPT, back);
  t.notOk(
    JSON.stringify(await goodsBackNote(posted)).includes(at.en),
    'only beside its cancel'
  );
  // Others went out since: with no debit note there's no day to enter it again.
  await s.sale('2026-11-04', 1);
  const later = await says(s, back);
  t.ok(later.words.en.includes('left the stock after it'), 'what went out');
  t.ok(later.words.en.includes(at.en), 'the credit, still');
  t.notOk(later.words.en.includes('can be entered again with'), 'no day');
  await closeAll();
  t.end();
});
