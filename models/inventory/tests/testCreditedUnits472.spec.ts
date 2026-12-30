/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 472: how many units of a draft shipment or goods receipt were credited
 * or debited and may not have to move. Each row is worked out by hand from the
 * papers. Made-up companies.
 */
import { company, nameOf } from 'agent-tools/tests/credited472';
import { closeAll } from 'agent-tools/tests/vatCompany287';
import { askedOf } from 'models/inventory/creditedUnits';
import test from 'tape';

test('issue 472: the count', (t) => {
  // invoiced, credited, out, draft: asked
  for (const [invoiced, credited, out, draft, asked] of [
    [10, 0, 0, 10, 0],
    [10, 4, 0, 10, 4],
    [10, 4, 0, 6, 0],
    [10, 4, 0, 7, 1],
    [10, 4, 6, 4, 4],
    [10, 4, 6, 3, 3],
    [10, 10, 0, 10, 10],
    [10, 10, 6, 4, 4],
    [10, 1, 0, 10, 1],
    [10, 4, 10, 5, 4],
    [10.3, 0.1, 0, 10.3, 0.1],
  ])
    t.equal(
      askedOf({ invoiced, credited, out, draft }),
      asked,
      `${invoiced} invoiced, ${credited} credited, ${out} out, ${draft} on the draft`
    );
  t.end();
});

for (const side of ['sale', 'bill'] as const) {
  test(`issue 472: credited units on a draft from the invoice, a ${side}`, async (t) => {
    const c = await company(side);

    const none = await c.invoice(10);
    const early = await c.draft({ invoice: none }, 8);
    t.deepEqual(await c.asked(early), [], 'nothing credited');
    const open = await c.note(none, 4, false);
    t.deepEqual(await c.asked(early), [], `${open} is only a draft`);

    const i = await c.invoice(10);
    const before = await c.draft({ invoice: i }, 5);
    const n = await c.note(i, 4);
    t.deepEqual(
      await c.asked(before),
      [[10, 4, 4, n]],
      'a draft made before the note'
    );
    const n2 = await c.note(i, 1);
    t.deepEqual(
      await c.asked(before),
      [[10, 5, 5, n, n2].flat()],
      'two notes are added up'
    );
    await c.cancel(n2);
    t.deepEqual(
      await c.asked(before),
      [[10, 4, 4, n]],
      'a cancelled note counts no more'
    );

    const part = await c.invoice(10);
    await c.move({ invoice: part }, 4, 6);
    const pn = await c.note(part, 4);
    const rest = await c.draft({ invoice: part }, 8);
    t.deepEqual(await c.asked(rest), [[4, 4, 4, pn]], '6 moved, 4 noted');
    await c.back(pn);
    t.deepEqual(
      await c.asked(rest),
      [],
      'the 4 came back for the note: 2 kept and 4 more are the 6 owed'
    );

    const all = await c.invoice(10);
    await c.move({ invoice: all }, 4, 6);
    const an = await c.note(all, 10);
    await c.back(an);
    t.deepEqual(
      await c.asked(await c.draft({ invoice: all }, 8)),
      [[4, 4, 10, an]],
      'all noted, and the 6 are back: none of the other 4 is owed'
    );

    const six = await c.invoice(10);
    await c.note(six, 4);
    t.deepEqual(
      await c.asked(await c.draft({ invoice: six }, 8, 6)),
      [],
      'a draft set to the 6 that are left'
    );

    const later = await c.setTo(await c.goodsFirst(6), [[10]]);
    const ln = await c.note(later, 4);
    t.deepEqual(
      await c.asked(await c.draft({ invoice: later }, 8)),
      [[4, 4, 4, ln]],
      'made from 6 that had moved, and 4 more on it'
    );
    t.end();
  });

  test(`issue 472: credited units on a draft from the order, a ${side}`, async (t) => {
    const c = await company(side);

    const o = await c.order(10);
    const i = await c.invoiceOrder(o);
    const n = await c.note(i, 4);
    const whole = await c.draft({ order: o }, 8);
    t.deepEqual(await c.asked(whole), [[10, 4, 4, n]], 'nothing moved yet');
    const again = await c.invoiceOrder(o);
    t.ok(again, 'the 4 are invoiced anew from the order');
    t.deepEqual(await c.asked(whole), [], 'then nothing is asked');

    const p = await c.order(10);
    const pi = await c.invoiceOrder(p);
    await c.move({ order: p }, 4, 6);
    const pn = await c.note(pi, 4);
    t.deepEqual(
      await c.asked(await c.draft({ order: p }, 8)),
      [[4, 4, 4, pn]],
      '6 moved from the order'
    );

    const f = await c.order(10);
    const fi = await c.invoiceOrder(f);
    const moved = await c.move({ order: f }, 4, 6);
    const fn = await c.note(fi, 4);
    const whole10 = await c.answer({ invoice: fi }, 8);
    t.deepEqual(
      await c.asked(nameOf(whole10)),
      [[10, 4, 4, fn]],
      '6 moved from the order, then drafted from the invoice: all 10 again'
    );
    t.ok(
      JSON.stringify(whole10).includes(moved),
      'and the answer names what moved from the order'
    );
    await c.setDraft(nameOf(whole10), 8, 4);
    t.deepEqual(
      await c.asked(nameOf(whole10)),
      [[4, 4, 4, fn]],
      'set to the 4 that the order has left: they are the credited ones'
    );
    t.end();
  });

  test(`issue 472: two invoices on one order, a ${side}`, async (t) => {
    const c = await company(side);

    const o = await c.order(10);
    const line = await c.orderLine(o);
    await c.setTo(await c.draftOfOrder(o), [[5, line]]);
    const second = await c.setTo(await c.draftOfOrder(o), [[5, line]]);
    const n = await c.note(second, 1);
    const five = await c.draft({ invoice: second }, 8);
    t.deepEqual(await c.asked(five), [[5, 1, 1, n]], 'by its own invoice');
    await c.setDraft(five, 8, 4);
    t.deepEqual(await c.asked(five), [], 'the 4 left of it');
    await c.discard(five);
    await c.move({ order: o }, 7, 5);
    const rest = await c.draft({ invoice: second }, 8, 4);
    t.deepEqual(await c.asked(rest), [], '5 of the order moved: 9 are owed');

    const x = await c.order(10);
    const xn = await c.note(await c.invoiceOrder(x), 1);
    const more = await c.draft({ order: x }, 8, 9);
    t.deepEqual(await c.asked(more), [], 'the 9 left of the order');
    await c.setDraft(more, 8, 9, 3);
    t.deepEqual(
      await c.asked(more),
      [[12, 1, 1, xn]],
      '3 more on a line of their own are of the order too'
    );
    t.end();
  });
}

test('close', async (t) => {
  await closeAll();
  t.end();
});
