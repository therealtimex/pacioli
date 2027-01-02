/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 485: a later bill can be among the steps before a debit note's cancel.
 * Whether a VAT return is filed, and a discount that can't be entered again,
 * are asked before the first step; the bill isn't promised as it was, and
 * isn't called a debit note. Synthetic (shared rule 9).
 */
import test from 'tape';
import { ModelNameEnum } from 'models/types';
import { SwapsSinceError } from 'models/inventory/standsFirst';
import { wholeOrder } from '../creditCheck';
import { invokeAgentTool } from '../invoke';
import { Any, closeAll } from './vatCompany287';
import { goods, METHODS } from './vatGoods287';

/** By letter: a bill of so many units, a debit note of one, or goods back. */
type Step =
  | [id: string, what: 'bill', units: number, percent: number]
  | [id: string, what: 'note', units: number, of: string]
  | [id: string, what: 'back', units: number];

async function shop(method: Any, steps: Step[]) {
  const g = (await goods(method, 'tt133')) as Any;
  const item = (await g.item()) as string;
  const receipt = await g.receive(
    [{ item, quantity: 8, rate: 100000 }],
    '2026-11-01'
  );
  const docs: Record<string, Any> = {};
  for (const [i, [id, what, units, more]] of steps.entries()) {
    const on = `2026-11-0${i + 2}`;
    docs[id] =
      what === 'bill'
        ? await g.billOf(receipt, on, {
            [item]: {
              quantity: units,
              ...(more
                ? { setItemDiscountAmount: false, itemDiscountPercent: more }
                : {}),
            },
          })
        : what === 'note'
        ? await g.noteOf(docs[more as string], on, { [item]: units })
        : await g.sendBack(receipt, item, on, units, 100000);
    await new Promise((done) => setTimeout(done, 3));
  }
  const nameOf = (id: string) => String(docs[id].name);
  const ask = async (id: string) => {
    try {
      await invokeAgentTool(g.fyo, 'request_approval', {
        ...{ agentId: 'agent', reason: 'nhập nhầm', action: 'cancel' },
        ...{ idempotencyKey: `issue-485-${id}` },
        ...{ schemaName: docs[id].schemaName, name: nameOf(id) },
      } as Any);
      return { words: '', first: '' };
    } catch (e) {
      const { message: words, details } = e as Any;
      const first = ((details?.inTheWay ?? []) as Any[]).map(
        (d) => Object.keys(docs).find((k) => nameOf(k) === d.name) ?? d.name
      );
      return { words: String(words), first: first.join(' ') };
    }
  };
  return { fyo: g.fyo, acc: g.acc, docs, nameOf, ask };
}

const FILED = 'Is one of the bills or debit notes named here on a VAT return';
const NOTE: Step = ['N', 'note', 2, 'I'];
const K: Step = ['K', 'note', 1, 'J'];
const J = (percent: number): Step => ['J', 'bill', 2, percent];

test('485: a later bill among the steps of a debit note', async (t) => {
  const cases: [string, Step[], string, string, number][] = [
    ['its note too', [['I', 'bill', 4, 10], NOTE, J(10), K], 'K J', 'J K', 10],
    ['no discount', [['I', 'bill', 4, 0], NOTE, J(0), K], 'K J', 'J K', 0],
    [
      'goods back before it',
      [['I', 'bill', 4, 10], NOTE, ['B', 'back', 2], J(10)],
      ...(['J B', 'B J', 10] as const),
    ],
    // The later note counts on the first one: issue 488 refuses it itself.
    [
      'a note that counts on it',
      [['I', 'bill', 8, 0], ['N', 'note', 4, 'I'], ['B', 'back', 1], J(10), K],
      ...(['K J', 'J K', 10] as const),
    ],
  ];
  for (const method of METHODS)
    for (const [what, steps, first, again, percent] of cases) {
      const label = `${method}, ${what}`;
      const s = await shop(method, steps);
      const asked = await s.ask('N');
      const { words } = asked;
      t.equal(asked.first, first, `${label}: the steps`);
      const names = (ids: string) => ids.split(' ').map(s.nameOf).join(', ');
      const step = words.indexOf(`cancel ${names(first)} first`);
      t.ok(step > 0, `${label}: ${words}`);
      const before = words.slice(0, step);
      t.equal(before.split(FILED).length, 2, 'the VAT return is asked about');
      const bill = s.nameOf('J');
      for (const said of [
        `${bill} has a discount before tax`,
        'If no workable method has been agreed, cancel nothing.',
      ])
        t.equal(before.includes(said), !!percent, said);
      t.ok(
        words.includes(
          percent
            ? `e-enter only ${names(
                again
              )}, in that order. Keep the original dates and links. Restore the other documents with their original details. For ${bill}, use only the method your accountant agreed to`
            : `e-enter only ${names(
                again
              )}, in that order, each with its original date, details and links.`
        ),
        'what is entered again'
      );
      t.equal(/original details\. For/.test(words), !!percent, 'no promise');
      t.notOk(words.includes('against the same bill'), 'the bill is none');
      const counted = /amounts for ([^.]+)\./.exec(words)?.[1];
      if (counted) t.equal(counted, s.nameOf('K'), 'only the note counted');
      await closeAll();
    }
  t.end();
});

test('485: a later bill alone, named by an older refusal', async (t) => {
  for (const method of METHODS)
    for (const percent of [10, 0]) {
      const s = await shop(method, [
        ...[['I', 'bill', 4, percent] as Step, NOTE, J(percent)],
      ]);
      const { words, first } = await s.ask('N');
      const label = `${method}, ${percent}% off`;
      t.equal(first, 'J', `${label}: the bill goes first`);
      const before = words.slice(0, words.indexOf(`Cancel ${s.nameOf('J')}`));
      t.ok(before, words);
      t.equal(words.split(FILED).length, 2, `${label}: asked once`);
      t.ok(before.includes(FILED), `${label}: before the step`);
      for (const said of [
        `${s.nameOf('J')} has a discount before tax`,
        'If no workable method has been agreed, cancel nothing.',
      ])
        t.equal(before.includes(said), !!percent, `${label}: ${said}`);
      await closeAll();
    }
  t.end();
});

// Another refusal that names a bill, not one of billed-again units: it asks
// where the discount is lost, before it says what goes first.
test('485: a paid bill with a discount, that read a goods return', async (t) => {
  for (const method of METHODS) {
    const s = await shop(method, [['B', 'back', 2], J(10)]);
    const payment = await s.docs.J.getPayment();
    await payment.set('account', s.acc('1111'));
    await payment.set('paymentAccount', s.acc('331'));
    await payment.sync();
    await payment.submit();
    const { words } = await s.ask('B');
    const step = words.indexOf(`cancel ${String(payment.name)} first`);
    t.ok(step > 0, `${method}: ${words}`);
    for (const said of [
      FILED,
      `${s.nameOf('J')} has a discount before tax`,
      'If no workable method has been agreed, cancel nothing.',
    ]) {
      t.equal(words.split(said).length, 2, `${method}, once: ${said}`);
      t.ok(words.slice(0, step).includes(said), 'before the step');
    }
    await closeAll();
  }
  t.end();
});

test('485: where a return took the goods of another receipt', async (t) => {
  for (const isBilled of [true, false]) {
    const g = (await goods('MovingAverage', 'tt133')) as Any;
    const item = (await g.item()) as string;
    const [one, other] = [
      await g.receive([{ item, quantity: 4, rate: 90000 }], '2026-11-01'),
      await g.receive([{ item, quantity: 6, rate: 50000 }], '2026-11-02'),
    ];
    if (isBilled) await g.billOf(one, '2026-11-03', { [item]: {} });
    await g.ship(item, '2026-11-04', 6);
    const back = await g.sendBack(one, item, '2026-11-05', 2, 90000);
    const bill = await g.billOf(other, '2026-11-06', {
      [item]: { setItemDiscountAmount: false, itemDiscountPercent: 10 },
    });
    const later = await g.sendBack(other, item, '2026-11-07', 1, 50000);
    const { schemaName, name } = back;
    const { message: words, details } = (await invokeAgentTool(
      g.fyo,
      'request_approval',
      {
        ...{ agentId: 'agent', reason: 'nhập nhầm', action: 'cancel' },
        ...{ idempotencyKey: 'issue-485-other', schemaName, name },
      } as Any
    ).catch((e: Any) => e)) as Any;
    const first = details.inTheWay as Any[];
    t.deepEqual(
      first.map((d) => d.name),
      [later.name, bill.name],
      'the steps'
    );
    const before = String(words).slice(0, words.indexOf('First cancel'));
    const own = "if you'll need to record a corrected return";
    for (const said of [
      FILED,
      `${String(bill.name)} has a discount before tax`,
      'If no workable method has been agreed, cancel nothing.',
      `check which units on ${String(later.name)} the supplier billed`,
      ...(isBilled ? [own] : []),
    ])
      t.equal(before.split(said).length, 2, `once, and first: ${said}`);
    t.equal(before.includes(own), isBilled, 'its own credit, if billed');
    t.equal(String(first[0].checkFirst).includes(own), isBilled, 'as data');
    await closeAll();
  }
  t.end();
});

test('485: nor is it called a debit note after another refusal', async (t) => {
  const s = await shop(METHODS[0], [
    ...[['I', 'bill', 4, 10] as Step, NOTE],
    ...[['B', 'back', 2] as Step, J(10), K],
  ]);
  const item = {
    schemaName: ModelNameEnum.PurchaseInvoice,
    name: s.nameOf('N'),
  };
  const back = {
    schemaName: ModelNameEnum.PurchaseReceipt,
    name: s.nameOf('B'),
  };
  const error = (await wholeOrder(
    s.fyo,
    item,
    new SwapsSinceError(item.name, 'Why.', 'its own words', [back])
  )) as SwapsSinceError;
  const { message: words, first } = error;
  const names = ['K', 'J', 'B'].map(s.nameOf);
  t.deepEqual(
    first.map((d) => d.name),
    names,
    'all the steps'
  );
  const before = words.slice(0, words.indexOf(`cancel ${names.join(', ')}`));
  t.ok(before.startsWith('Why. '), before);
  t.ok(before.includes(FILED), 'the VAT return');
  t.ok(before.includes(`${names[1]} has a discount before tax`), 'discount');
  t.ok(words.includes(`For ${names[1]}, use only the method`), words);
  t.notOk(/Debit notes? \S*[^.]*still needed/.test(words), 'not as a note');
  await closeAll();
  t.end();
});
