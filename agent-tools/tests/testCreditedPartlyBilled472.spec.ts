/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 472: an order that is only partly invoiced, and one that was changed.
 * The page's number is followed until it says nothing more, and it has to end
 * at what is due by hand: ordered, less what was credited, less what is there.
 * Made-up companies.
 */
import test from 'tape';
import { creditedLines } from 'models/inventory/creditedLines';
import { creditedUnits } from 'models/inventory/creditedUnits';
import { creditedBeforeSentNote, creditedField } from '../creditedBeforeSent';
import { company, nameOf, SIDES } from './credited472';
import { closeAll } from './vatCompany287';

type Any = any;
interface Life {
  /** Of 10 ordered. */
  billed: number;
  /** In order: units credited, or what the order is changed to. */
  then: ({ note: number } | { order: number })[];
  /** Moved before that; what is credited of them goes back. */
  moved?: number;
  /** The next draft's units, and what the page says belongs on it. */
  draft: number;
  rest: number | null;
  /** The order was changed to this before the bill. */
  early?: number;
  /** The rest of the order is billed after the note, the credited ones too. */
  isAgain?: boolean;
  /** Lowered before the note: said too. */
  lowered?: number;
}
const LIVES: Record<string, Life> = {
  'some moved and came back': {
    ...{ billed: 7, moved: 4, then: [{ note: 2 }], draft: 8, rest: 6 },
  },
  'the same, the order changed as advised': {
    ...{ billed: 7, moved: 4, then: [{ note: 2 }, { order: 8 }] },
    ...{ draft: 6, rest: null },
  },
  'nothing moved': { billed: 7, then: [{ note: 2 }], draft: 10, rest: 8 },
  'nothing moved, the order changed': {
    ...{ billed: 7, then: [{ note: 2 }, { order: 8 }], draft: 8, rest: null },
  },
  'changed to what was billed first': {
    ...{ billed: 6, then: [{ note: 4 }, { order: 6 }], draft: 6, rest: null },
  },
  'changed to less than was billed first': {
    ...{ billed: 9, then: [{ note: 4 }, { order: 6 }], draft: 6, rest: null },
  },
  'changed for a part of them': {
    ...{ billed: 7, then: [{ note: 4 }, { order: 8 }], draft: 8, rest: 6 },
  },
  'a second note after the change': {
    ...{ billed: 7, then: [{ note: 2 }, { order: 8 }, { note: 1 }] },
    ...{ draft: 8, rest: 7 },
  },
  'changed before the note': {
    ...{ billed: 7, then: [{ order: 8 }, { note: 2 }] },
    ...{ draft: 8, rest: 6, lowered: 2 },
  },
  // One of the two, or of the four: none of the numbers has to be right.
  'changed before the note, by less': {
    ...{ billed: 7, then: [{ order: 9 }, { note: 2 }] },
    ...{ draft: 9, rest: 7, lowered: 1 },
  },
  'changed before the note, by much less': {
    ...{ billed: 7, then: [{ order: 9 }, { note: 4 }] },
    ...{ draft: 9, rest: 5, lowered: 1 },
  },
  'more ordered after the note': {
    ...{ billed: 7, then: [{ note: 2 }, { order: 12 }], draft: 12, rest: 10 },
  },
  'changed before the bill': {
    ...{ early: 8, billed: 7, then: [{ note: 2 }], draft: 8, rest: 6 },
  },
  'billed again': {
    ...{
      billed: 10,
      then: [{ note: 2 }],
      isAgain: true,
      draft: 10,
      rest: null,
    },
  },
  'all billed': { billed: 10, then: [{ note: 4 }], draft: 10, rest: 6 },
};

async function start(side: keyof typeof SIDES, life: Life) {
  const c = (await company(side)) as Any;
  const s = SIDES[side];
  const order = await c.order(10);
  const orderItem = await c.orderLine(order);
  const change = (quantity: number) =>
    c.c.write('amend_order', {
      ...{ order, reason: 'agreed' },
      lines: [{ orderItem, quantity }],
    });
  if (life.early) await change(life.early);
  const invoice = await c.draftOfOrder(order);
  const doc = await c.c.fyo.doc.getDoc(s.invoice, invoice);
  await doc.items[0].set('quantity', life.billed);
  await doc.sync();
  await c.c.post(s.invoice, invoice);
  if (life.moved) await c.move({ order }, 4, life.moved);
  for (const x of life.then)
    if ('note' in x) {
      const note = await c.note(invoice, x.note);
      if (life.moved) await c.back(note);
    } else await change(x.order);
  if (life.isAgain) await c.invoiceOrder(order);
  const name = nameOf(await c.answer({ order }, 8));
  return { c, order, draft: await c.c.fyo.doc.getDoc(s.transfer, name) };
}

for (const side of ['sale', 'bill'] as const)
  for (const [what, life] of Object.entries(LIVES))
    test(`issue 472: ${what}, a ${side}`, async (t) => {
      const { draft } = (await start(side, life)) as Any;
      t.equal(draft.items[0].quantity, life.draft, 'what the order offers');
      const said = (await creditedField(draft)) as Any;
      const [g] = said.creditedUnits?.goods ?? [];
      t.equal(g?.unitsIfForGoods ?? null, life.rest);
      const note = /reduced by (\d+)/.exec(said.creditedUnits?.ask ?? '');
      t.equal(Number(note?.[1] ?? 0), life.lowered ?? 0);
      const { ask = '' } = said.creditedUnits ?? {};
      const page = (await creditedBeforeSentNote(draft))?.goods[0].words.en;
      if (life.lowered) {
        const isAll = life.lowered >= Number(g.credited);
        t.equal(ask.includes("leave the draft's Hàng and the order"), isAll);
        t.equal(ask.includes('fewer than were'), !isAll);
        t.ok(
          ask.indexOf('Ask this first') < ask.indexOf('was the note for goods'),
          'before the others, as its answer stands against theirs'
        );
        t.ok(page!.includes(`already been reduced by ${life.lowered}.`));
        t.notOk(/reject|The order still has them/.test(page!), 'no advice');
        t.notOk(page!.includes(String(life.rest)), 'nor a number');
      } else {
        t.notOk(ask.includes('Ask this first'));
        t.notOk(/already been reduced/.test(page ?? ''));
        if (life.rest)
          t.ok(page!.includes(`${life.rest} belong on this`), 'its number');
      }
      if (life.rest !== null) {
        await draft.items[0].set('quantity', life.rest);
        await draft.sync();
        t.deepEqual(await creditedUnits(draft), [], 'followed: silent');
      }
      await closeAll();
      t.end();
    });

test('issue 472: two prices, one of them partly billed', async (t) => {
  const c = (await company('sale')) as Any;
  const order = nameOf(
    await c.c.write('create_draft_sales_order', {
      ...{ party: 'KH', date: '2026-08-02' },
      items: [
        { item: 'Hàng', quantity: 6, rate: '20000', tax: null },
        {
          item: 'Hàng',
          quantity: 4,
          rate: '30000',
          tax: null,
          costCenter: 'Miền Nam',
        },
      ],
    })
  );
  await c.c.write('confirm_order', { order, reason: 'agreed' });
  const invoice = await c.draftOfOrder(order);
  const doc = await c.c.fyo.doc.getDoc('SalesInvoice', invoice);
  await doc.items[0].set('quantity', 4);
  await doc.sync();
  await c.c.post('SalesInvoice', invoice);
  await c.note(invoice, 2, true, 1);
  const name = nameOf(await c.answer({ order }, 8));
  const draft = await c.c.fyo.doc.getDoc('Shipment', name);
  const lines = async () => {
    const [u] = await creditedUnits(draft);
    if (!u) return null;
    return [
      u.asked,
      (await creditedLines(draft, u)).lines.map((l) => l.credited),
    ];
  };
  t.deepEqual(await lines(), [2, [2, 0]]);
  await draft.items[0].set('quantity', 5);
  await draft.sync();
  t.deepEqual(await lines(), [1, [1, 0]], 'one off already: one is left');
  await draft.items[0].set('quantity', 4);
  await draft.sync();
  t.equal(await lines(), null);
  await closeAll();
  t.end();
});
