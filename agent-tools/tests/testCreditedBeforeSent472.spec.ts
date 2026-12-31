/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 472: what the agent, the approval page and a batch say of units on a
 * draft shipment or goods receipt that a credit or debit note took off.
 * Made-up companies.
 */
import test from 'tape';
import { approvalRead } from '../approvalRead';
import { getApproval } from '../approvals';
import { company, day, nameOf, SIDES } from './credited472';
import { closeAll } from './vatCompany287';

type Any = any;
const LANGS = ['en', 'vi', 'pl'] as const;

for (const side of ['sale', 'bill'] as const) {
  const { transfer: schemaName } = SIDES[side];

  test(`issue 472: said to the agent and on the page, a ${side}`, async (t) => {
    const c = await company(side);
    const fyo = c.c.fyo as Any;
    const page = async (id: string) =>
      (await approvalRead(fyo, (await getApproval(fyo, id))!)) as Any;
    const request = (name: string) =>
      c.c.write('request_approval', { schemaName, name });

    const plain = await c.answer({ invoice: await c.invoice(10) }, 8);
    t.notOk('creditedUnits' in plain, 'nothing credited: nothing said');
    const quiet = await request(nameOf(plain));
    t.notOk('creditedUnits' in quiet.approval);
    t.notOk((await page(quiet.approval.id)).creditedBeforeSent);

    const i = await c.invoice(10);
    const n = await c.note(i, 4);
    const made = await c.answer({ invoice: i }, 8);
    const name = nameOf(made);
    const said = made.creditedUnits;
    t.deepEqual(said.goods, [
      { item: 'Hàng', units: 10, credited: 4, notes: [n], unitsIfForGoods: 6 },
    ]);
    t.ok(
      said.ask.includes(
        `4 Hàng were ${side === 'sale' ? 'credited' : 'debited'} (${n}).`
      )
    );
    t.notOk(said.ask.includes('order'), 'no order: nothing said of one');

    const asked = await request(name);
    t.deepEqual(asked.approval.creditedUnits, said, 'and at the request');
    const view = (await page(asked.approval.id)).creditedBeforeSent;
    t.equal(view.of, schemaName);
    const [g] = view.goods;
    for (const [l, order] of [
      ['en', /order/],
      ['vi', /đơn hàng/i],
      ['pl', /zamówieni/i],
    ] as const)
      t.notOk(order.test(g.words[l]), `${l}: no order, nothing said of one`);
    t.deepEqual(
      [g.item, g.units, g.credited, g.rest, g.notes],
      ['Hàng', 10, 4, 6, [n]]
    );
    for (const l of LANGS) {
      t.notOk(
        /[{}]|undefined/.test(`${String(g.words[l])} ${String(g.fact[l])}`),
        `${l} is filled`
      );
      t.ok(g.words[l].startsWith(g.fact[l]), `${l}: what is certain first`);
      for (const x of [n, '4', '6', '10'])
        t.ok(g.words[l].includes(x), `${l} has ${x}`);
    }

    // Changed as it says: silent, and the page of the new request too.
    const six = await c.setDraft(name, 8, 6);
    t.notOk('creditedUnits' in six, 'set to 6: nothing is asked');
    const seven = await c.setDraft(name, 8, 7);
    t.equal(seven.creditedUnits.goods[0].unitsIfForGoods, 6);
    await c.setDraft(name, 8, 6);
    const again = await request(name);
    t.notOk((await page(again.approval.id)).creditedBeforeSent);
    await c.c.post(schemaName, name);
    t.notOk(
      (await page(again.approval.id)).creditedBeforeSent,
      'a posted one says nothing'
    );
    const cancel = await c.c.write('request_approval', {
      schemaName,
      name,
      action: 'cancel',
    });
    t.notOk('creditedUnits' in cancel.approval, 'nor does its cancel');
    t.end();
  });

  test(`issue 472: all sent all the same, then cancelled, a ${side}`, async (t) => {
    const c = await company(side);
    const fyo = c.c.fyo as Any;
    const i = await c.invoice(10);
    await c.note(i, 4);
    const made = await c.answer({ invoice: i }, 8);
    t.ok(made.creditedUnits, 'asked on the draft');
    const name = nameOf(made);
    const posted = await c.c.post(schemaName, name);
    t.ok(posted.creditedUnits, 'and at its request');
    const { approval } = await c.c.write('request_approval', {
      schemaName,
      name,
      action: 'cancel',
    });
    t.notOk('creditedUnits' in approval, 'its cancel asks nothing');
    for (const id of [posted.id, approval.id])
      t.notOk(
        ((await approvalRead(fyo, (await getApproval(fyo, id))!)) as Any)
          .creditedBeforeSent,
        'nor does the page of either'
      );
    t.end();
  });

  test(`issue 472: a note posted while the request is open, a ${side}`, async (t) => {
    const c = await company(side);
    const fyo = c.c.fyo as Any;
    const i = await c.invoice(10);
    const name = await c.draft({ invoice: i }, 8);
    const { approval } = await c.c.write('request_approval', {
      schemaName,
      name,
    });
    const now = async () =>
      (await approvalRead(fyo, (await getApproval(fyo, approval.id))!)) as Any;
    const before = await now();
    t.notOk(before.creditedBeforeSent);
    const n = await c.note(i, 10);
    const after = await now();
    const [g] = after.creditedBeforeSent.goods;
    t.deepEqual([g.rest, g.notes], [0, [n]], 'the open request says it');
    t.match(g.words.en, /none belong on this .* changed or discarded\./);
    t.equal(after.status, 'pending');
    t.equal(
      after.contentHash,
      before.contentHash,
      'what is signed is the same'
    );
    t.end();
  });

  test(`issue 472: from the order, a ${side}`, async (t) => {
    const c = await company(side);
    const o = await c.order(10);
    const n = await c.note(await c.invoiceOrder(o), 4);
    const made = await c.answer({ order: o }, 8);
    t.deepEqual(
      made.creditedUnits.goods.map((g: Any) => [g.unitsIfForGoods, g.notes]),
      [[6, [n]]]
    );
    t.match(made.creditedUnits.ask, /have the order amended or closed/);
    const { approval } = await c.c.write('request_approval', {
      schemaName,
      name: nameOf(made),
    });
    const fyo = c.c.fyo as Any;
    const view = (await approvalRead(
      fyo,
      (await getApproval(fyo, approval.id))!
    )) as Any;
    const [{ words, fact }] = view.creditedBeforeSent.goods;
    t.match(words.en, /The order still has them/);
    t.match(words.vi, /Đơn hàng vẫn còn/);
    t.match(words.pl, /Zamówienie nadal/);
    t.notOk(fact.en.includes('order'));

    // The advice, to its end: the order amended, the draft set to 6.
    await c.setDraft(nameOf(made), 8, 6);
    await c.c.post(schemaName, nameOf(made));
    const next = await c.answer({ order: o }, 9);
    t.deepEqual(
      next.creditedUnits.goods.map((g: Any) => [g.units, g.unitsIfForGoods]),
      [[4, 0]],
      'the order alone still offers the 4, and it is asked again'
    );
    t.end();
  });
}

for (const side of ['sale', 'bill'] as const)
  test(`issue 474: from the order, credited ones back already, a ${side}`, async (t) => {
    const { transfer: schemaName } = SIDES[side];
    const c = await company(side);
    const fyo = c.c.fyo as Any;
    const start = async (ordered: number, credited: number) => {
      const order = await c.order(ordered);
      const invoice = await c.invoiceOrder(order);
      const first = await c.move({ order }, 4, 4);
      return { order, invoice, first, n: await c.note(invoice, credited) };
    };
    const seen = async (order: string) => {
      const made = await c.answer({ order }, 8);
      const { approval } = await c.c.write('request_approval', {
        schemaName,
        name: nameOf(made),
      });
      const { creditedBeforeSent } = (await approvalRead(
        fyo,
        (await getApproval(fyo, approval.id))!
      )) as Any;
      const [{ words, returns }] = creditedBeforeSent.goods;
      t.notOk(/ is right too/.test(words.en), 'not that all is right');
      t.notOk(/\d is right/.test(words.en), 'nor that any number is');
      t.match(words.en, /only reduced the price.* check how many units/);
      t.notOk(/Then the draft is right/.test(made.creditedUnits.ask));
      t.match(made.creditedUnits.ask, /Then ask how many units /);
      t.ok(words.en.indexOf('already returned') < words.en.indexOf('fewer'));
      for (const l of ['en', 'vi', 'pl']) t.notOk(/[{}]/.test(words[l]), l);
      const [g] = made.creditedUnits.goods;
      t.deepEqual(returns, g.returns, 'the page links them');
      return { words, g, ask: made.creditedUnits.ask as string };
    };

    // Seven ordered and invoiced, four moved, two of those credited and back:
    // the order offers five, and three are to come if they aren't replaced.
    const a = await start(7, 2);
    await c.back(a.n);
    const same = await seen(a.order);
    t.deepEqual([same.g.units, same.g.credited, same.g.back], [5, 2, 2]);
    t.equal(same.g.returns.length, 1);
    t.match(
      same.ask,
      /set the draft to 3, and have the order amended or closed/
    );
    t.ok(same.ask.indexOf('back already') < same.ask.indexOf('was that for'));
    t.match(
      same.ask,
      /2 Hàng (went|came) back already \(.+\): if .* set the draft to 3/
    );
    t.match(same.words.en, /already returned 2 .* changed from 5 to 3\./);
    t.match(same.words.vi, /đã trả lại .*2 .* từ 5 thành 3\./);
    t.match(same.words.pl, /wynosi 2 .* z 5 na 3\./);

    // Another one credited, that never moved: two of the three came back.
    const b = await start(7, 2);
    await c.back(b.n);
    await c.note(b.invoice, 1);
    const fewer = await seen(b.order);
    t.deepEqual([fewer.g.units, fewer.g.unitsIfForGoods], [5, 2]);
    // One credited, and two came back.
    const d = await start(7, 1);
    const own = await (
      (await c.c.doc(schemaName, d.first)) as Any
    ).getReturnDoc();
    await own.set('date', new Date(`${day(7)}T00:00:00`));
    await own.items[0].set('quantity', -2);
    await own.sync();
    await c.c.post(schemaName, own.name as string);
    const more = await seen(d.order);
    t.deepEqual([more.g.units, more.g.unitsIfForGoods], [5, 4]);
    for (const x of [fewer, more]) {
      t.match(
        x.words.en,
        /already returned 2 .*Check which returns the notes cover/
      );
      t.match(x.words.vi, /hãy kiểm tra các chứng từ ghi giảm/);
      t.match(x.words.pl, /sprawdź, których zwrotów dotyczą korekty/);
      t.notOk(/changed from/.test(x.words.en), 'no number of its own');
      t.match(x.ask, /back already \(.+\): ask which returns the notes cover/);
    }

    // All four moved, two credited and back: none are left to come.
    const e = await start(4, 2);
    await c.back(e.n);
    const none = await seen(e.order);
    t.deepEqual([none.g.units, none.g.unitsIfForGoods], [2, 0]);
    t.match(
      none.words.en,
      /already returned 2 .*none belong on this .*discarded\./
    );
    t.notOk(/to 0\./.test(none.words.en), 'not changed to 0');
    t.match(none.ask, /or discard it when nothing is left/);
    t.end();
  });

for (const side of ['sale', 'bill'] as const)
  test(`issue 472: in a batch, a ${side}`, async (t) => {
    const { transfer: schemaName } = SIDES[side];
    const c = await company(side);
    const first = await c.invoice(10);
    const other = await c.invoice(5);
    const n = await c.note(first, 4);
    const documents = [];
    for (const invoice of [first, other])
      documents.push({ schemaName, name: await c.draft({ invoice }, 8) });
    const { batch } = await c.c.write('request_batch_approval', {
      documents,
    });
    t.deepEqual(
      batch.creditedBeforeSents.map((x: Any) => [
        x.schemaName,
        x.name,
        x.of,
        x.goods.map((g: Any) => [g.credited, g.rest, g.notes]),
      ]),
      [[schemaName, documents[0].name, schemaName, [[4, 6, [n]]]]],
      'by the document that it is on, and only that one'
    );
    t.end();
  });

test('close', async (t) => {
  t.ok(day(1));
  await closeAll();
  t.end();
});
