/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 472: a shipment or goods receipt drafted from an invoice asks first
 * how many of the credited units are not to move. Made-up companies.
 */
import test from 'tape';
import { approvalRead } from '../approvalRead';
import { getApproval } from '../approvals';
import { company, day, nameOf, SIDES } from './credited472';
import { closeAll } from './vatCompany287';

type Any = any;

for (const side of ['sale', 'bill'] as const) {
  const { transfer, invoice: invoiceType, move, create, party } = SIDES[side];
  const start = async () => {
    const c = await company(side);
    const count = async () => (await c.c.fyo.db.getAllRaw(transfer)).length;
    const call = (invoice: string, more: Any = {}) =>
      c.c.write(move, { invoice, date: day(8), ...more });
    const refused = async (invoice: string, more: Any = {}) => {
      const before = await count();
      try {
        await call(invoice, more);
      } catch (e) {
        return {
          ...{ code: (e as Any).code, message: (e as Any).message },
          ...(e as Any).details,
          drafted: (await count()) - before,
        };
      }
      return { code: 'NOT REFUSED' };
    };
    const lines = async (name: string) =>
      ((await c.c.doc(transfer, name)).items as Any[]).map((l) => [
        l.item,
        l.quantity,
        l.transferQuantity,
      ]);
    return { ...c, call, refused, lines };
  };
  const ans = (units: Any, item = 'Hàng') => ({
    creditedNotSent: [{ item, units }],
  });

  test(`issue 472: asked before it is drafted, a ${side}`, async (t) => {
    const c = await start();
    const plain = await c.call(await c.invoice(10));
    t.deepEqual(await c.lines(nameOf(plain)), [['Hàng', 10, 10]]);
    t.notOk('leftOff' in plain, 'nothing credited: as before');

    const i = await c.invoice(10);
    const n = await c.note(i, 4);
    const no = await c.refused(i);
    t.deepEqual(
      [no.code, no.linkCode, no.field, no.drafted],
      ['VALIDATION_ERROR', 'ASK_IF_CREDITED', 'creditedNotSent', 0]
    );
    t.deepEqual(no.unclear, [
      {
        ...{ item: 'Hàng', credited: 4, notSentYet: 10 },
        ...{ atLeast: 0, atMost: 4, notes: [n] },
      },
    ]);
    for (const x of [
      n,
      'Ask the Human',
      'to 4',
      'a new idempotencyKey',
      'creditedNotSent: [{ item',
    ])
      t.ok(no.message.includes(x), x);

    for (const [more, linkCode] of [
      [ans(5), 'ASK_IF_CREDITED'],
      [ans(4.000001), 'ASK_IF_CREDITED'],
      [ans(4, 'Dịch vụ'), 'NOT_ON_IT'],
      [{ creditedNotSent: [] }, 'ASK_IF_CREDITED'],
      [
        {
          creditedNotSent: [
            ...ans(1).creditedNotSent,
            ...ans(2).creditedNotSent,
          ],
        },
        'NOT_ON_IT',
      ],
    ] as const) {
      const r = await c.refused(i, more);
      t.deepEqual([r.linkCode, r.drafted], [linkCode, 0], JSON.stringify(more));
      t.equal(r.unclear.length, 1, 'with what is asked');
    }
    const less = await c.refused(i, ans(-1));
    t.deepEqual([less.code, less.drafted], ['VALIDATION_ERROR', 0], 'below 0');

    const key = { idempotencyKey: `credited-not-sent-${side}` };
    const made = await c.call(i, { ...key, ...ans(4) });
    const name = nameOf(made);
    t.deepEqual(await c.lines(name), [['Hàng', 6, 6]], '6, and saved so');
    t.deepEqual(made.leftOff, [{ item: 'Hàng', units: 4, line: 1 }]);
    t.notOk('creditedUnits' in made, 'nothing is left to ask');
    const again = await c.call(i, { ...key, ...ans(4) });
    t.equal(nameOf(again), name, 'called twice: the one draft');
    const { creditedUnits } = await c.c.post(transfer, name);
    t.notOk(creditedUnits, 'nor at the request');

    // The four are still not sent: asked again, and all of them stay off.
    const last = await c.refused(i, ans(4));
    t.deepEqual(
      [last.code, last.linkCode, last.drafted],
      ['BUSINESS_RULE_VIOLATION', 'NOTHING_TO_TRANSFER', 0]
    );
    t.match(last.message, /nothing is left to (send|receive) then/);
    const sent = await c.call(i, ans(0));
    t.deepEqual(await c.lines(nameOf(sent)), [['Hàng', 4, 4]], 'or all move');
    t.end();
  });

  test(`issue 472: every number between, a ${side}`, async (t) => {
    const c = await start();
    for (const [units, left] of [
      [0, 10],
      [1, 9],
      ['2.5', 7.5],
      [4, 6],
    ] as const) {
      const i = await c.invoice(10);
      await c.note(i, 4);
      const made = await c.call(i, ans(units));
      t.deepEqual(await c.lines(nameOf(made)), [['Hàng', left, left]]);
      t.equal('leftOff' in made, units !== 0, `${units}: said`);
      const rest = made.creditedUnits?.goods[0];
      t.equal(
        rest ? rest.units - rest.unitsIfForGoods : 0,
        4 - Number(units),
        'the approver still sees the others'
      );
    }
    t.end();
  });

  test(`issue 472: one number for each item, a ${side}`, async (t) => {
    const c = await start();
    await c.c.write('create_item', {
      name: 'Ghế',
      ...{ for: 'Both', trackItem: true },
      ...{ itemType: 'Product', tax: null },
      incomeAccount: c.c.acc('5111'),
    });
    const line = (item: string, quantity: number) => ({
      ...{ item, quantity, rate: '20000', tax: null },
    });
    const i = nameOf(
      await c.c.write(create, {
        ...{ party, date: day(3) },
        items: [line('Hàng', 10), line('Ghế', 3)],
      })
    );
    await c.c.post(invoiceType, i);
    const n = nameOf(
      await c.c.write('create_draft_credit_note', {
        ...{ invoiceType, invoice: i, date: day(6), returnReason: 'fewer' },
        lines: [
          { item: 'Hàng', quantity: 4 },
          { item: 'Ghế', quantity: 3 },
        ],
      })
    );
    await c.c.post(invoiceType, n);
    const no = await c.refused(i, ans(2));
    t.deepEqual(
      no.unclear.map((u: Any) => [u.item, u.atMost]),
      [
        ['Hàng', 4],
        ['Ghế', 3],
      ],
      'half an answer is none'
    );
    t.ok(no.message.includes('3 Ghế') && !no.message.includes('4 Hàng'));
    t.equal(no.drafted, 0);
    const made = await c.call(i, {
      creditedNotSent: [
        { item: 'Ghế', units: 3 },
        { item: 'Hàng', units: 1 },
      ],
    });
    t.deepEqual(await c.lines(nameOf(made)), [['Hàng', 9, 9]]);
    t.deepEqual(made.leftOff, [
      { item: 'Hàng', units: 1, line: 1 },
      { item: 'Ghế', units: 3, line: 2 },
    ]);
    const open = await c.refused(i, ans(1));
    t.equal(open.code, 'CONFLICT', 'an open draft comes first, as before');
    t.end();
  });

  test(`issue 472: nothing asked, nothing answered, a ${side}`, async (t) => {
    const c = await start();
    const i = await c.invoice(10);
    const r = await c.refused(i, ans(1));
    t.deepEqual([r.linkCode, r.unclear, r.drafted], ['NOT_ON_IT', [], 0]);
    t.match(r.message, /leave the field out/);
    // 0 is an answer here, and nowhere else.
    try {
      await c.setDraft(nameOf(await c.call(i)), 8, 0);
      t.fail('a line of nothing');
    } catch (e) {
      t.match(String((e as Any).message), /greater than zero/);
    }
    t.end();
  });
}

/** Seven invoiced, four moved, two of those credited: three are to come. */
for (const side of ['sale', 'bill'] as const) {
  const { transfer, move } = SIDES[side];
  test(`issue 474: credited units that came back already, a ${side}`, async (t) => {
    const c = await company(side);
    const i = await c.invoice(7);
    const first = await c.move({ invoice: i }, 4, 4);
    const n = await c.note(i, 2);
    const asked = async () => {
      try {
        await c.c.write(move, { invoice: i, date: day(8) });
      } catch (e) {
        return { ...(e as Any).details, message: (e as Any).message };
      }
      return {};
    };
    const drafted = async (units: number) => {
      const name = nameOf(
        await c.c.write(move, {
          ...{ invoice: i, date: day(8) },
          creditedNotSent: [{ item: 'Hàng', units }],
        })
      );
      const { items } = (await c.c.doc(transfer, name)) as Any;
      return { name, units: Number(items[0].quantity) };
    };
    const said = async (name: string) => {
      const { approval } = await c.c.write('request_approval', {
        ...{ schemaName: transfer, name },
      });
      const fyo = c.c.fyo as Any;
      const its = (await getApproval(fyo, approval.id))!;
      const page = (await approvalRead(fyo, its)) as Any;
      return { page: page.creditedBeforeSent.goods[0], ask: approval };
    };

    const returns = async () =>
      (
        (await c.c.fyo.db.getAllRaw(transfer, {
          fields: ['name', 'returnAgainst'],
          filters: { cancelled: false },
        })) as { name: string; returnAgainst?: string }[]
      ).filter((d) => d.returnAgainst);

    // Not back yet: three are drafted, and that is right.
    const before = await asked();
    t.notOk('back' in before.unclear[0], 'nothing came back');
    t.match(before.message, /still have to (go|come) back/);
    const right = await drafted(0);
    t.equal(right.units, 3);
    await c.discard(right.name);

    // Sent back from the note: the invoice doesn't offer them again.
    await c.back(n);
    const plain = await c.c.write(move, { invoice: i, date: day(8) });
    t.notOk('creditedUnits' in plain, 'nothing to ask');
    const its = (await c.c.doc(transfer, nameOf(plain))) as Any;
    t.equal(Number(its.items[0].quantity), 3);
    await c.discard(nameOf(plain));
    // One more credited, that never moved: asked, and not about those two.
    const more = await c.note(i, 1);
    const one = await asked();
    t.deepEqual([one.unclear[0].credited, one.unclear[0].atMost], [3, 1]);
    t.notOk('back' in one.unclear[0], 'those are not on offer again');
    t.notOk(/ back already/.test(one.message));
    await c.cancel(more);
    const [{ name: ofNote }] = await returns();
    await c.c.post(transfer, ofNote, 'cancel');

    // Sent back by the first paper's own return, as a file of Frappe Books can
    // have it: the invoice offers them again.
    const own = await ((await c.c.doc(transfer, first)) as Any).getReturnDoc();
    await own.set('date', new Date(`${day(7)}T00:00:00`));
    await own.items[0].set('quantity', -2);
    await own.sync();
    await c.c.post(transfer, own.name as string);
    const [ret] = await returns();
    const after = await asked();
    t.equal(after.linkCode, 'ASK_IF_CREDITED', JSON.stringify(after));
    t.deepEqual(
      [
        after.unclear[0].back,
        after.unclear[0].returns,
        after.unclear[0].atMost,
      ],
      [2, [ret.name], 2]
    );
    t.match(
      after.message,
      new RegExp(`2 (went|came) back already \\(${ret.name}\\): count those`)
    );
    t.match(
      after.message,
      /from 0 \(.*, or the ones that (went|came) back are (replaced|sent again)\)/
    );
    t.notOk(
      /all came|all the same/.test(after.message),
      'as they did, and went'
    );
    const three = await drafted(2);
    t.equal(three.units, 3, 'without the two');
    await c.discard(three.name);

    // All five all the same: the page says that three can be right.
    const five = await drafted(0);
    t.equal(five.units, 5);
    const { page, ask } = await said(five.name);
    t.match(page.words.en, /already returned 2 .* changed from 5 to 3\./);
    t.notOk(/Then 5 is right too/.test(page.words.en), 'no longer that');
    for (const lang of ['en', 'vi', 'pl'])
      t.notOk(/[{}]/.test(page.words[lang]), `${lang}: filled in`);
    t.match(
      ask.creditedUnits.ask,
      /back already \(.*\): if .* set the draft to 3/
    );
  });
}

test('close', async (t) => {
  await closeAll();
  t.end();
});
