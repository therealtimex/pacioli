/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 491: a goods return also changes the value of what was made from its
 * goods. It isn't cancelled alone once some of that went out: the steps are
 * said, and followed with the agent's tools and approvals they give the books
 * of a company that never had the return. What can't be cancelled first is
 * named with what it would have cost, and doesn't stop the cancel.
 */
import test from 'tape';
import { setPeriodLock } from 'models/closing/periodLock';
import { withReturnReason } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { closeAll, TOKEN } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

type Any = any;
/** Entering needs no approval here; a cancel has the real check. */
const GATE: typeof approvalsPostingGate = {
  ...approvalsPostingGate,
  check: async (request, fyo) =>
    request.action === 'cancel'
      ? approvalsPostingGate.check(request, fyo)
      : { allow: true, ref: 'entered' },
};
const BACK = 'PurchaseReceipt';
const TWO = [
  [4, 90000],
  [5, 50000],
];
const ONE = [[9, 70000]];
const apart = () => new Promise((done) => setTimeout(done, 3));
/**
 * By letter, what is entered: `m` material, `a` made from it, `z` made from
 * that; `2` after a location is the second one.
 */
type Step = [id: string, what: string, day: number, ...rest: Any[]];

async function shop(method: Any, kind: Any, lines: number[][], steps: Step[]) {
  const g = (await goods(method, kind, GATE)) as Any;
  const { fyo } = g;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const at = [g.location, 'Kho 2'];
  const items: Record<string, string> = {
    m: await g.item(),
    a: await g.item(),
    z: await g.item(),
  };
  const docs: Record<string, Any> = {};
  const on = (n: number) => day(`2026-11-${String(n).padStart(2, '0')}`);
  const move = (n: number, movementType: string, rows: Any[]) =>
    g.post('StockMovement', { date: on(n), movementType }, rows);
  const out = (item: string, quantity: number, from = 0) => ({
    ...{ item: items[item], fromLocation: at[from], quantity, rate: 1 },
  });
  const make = (n: number, of: string, used: number, made: number) =>
    move(n, 'Manufacture', [
      out(of, used),
      {
        ...{ item: items[of === 'm' ? 'a' : 'z'], toLocation: at[0] },
        ...{ quantity: made, rate: 90000 },
      },
    ]);
  const ways: Record<string, (n: number, ...x: Any[]) => Promise<Any>> = {
    came: (n) =>
      g.post(
        BACK,
        { party: 'NCC', date: on(n) },
        lines.map(([quantity, rate, item = 0]) => ({
          ...{ item: items[item ? 'a' : 'm'], quantity, rate, location: at[0] },
        }))
      ),
    make,
    back: (n, quantity: number, rate: number, more: Any[] = []) =>
      g.post(
        BACK,
        { party: 'NCC', date: on(n), returnAgainst: docs.R.name },
        [[quantity, rate, 'm'], ...more].map(([q, price, item]) => ({
          ...{ item: items[item], quantity: -q, rate: price, location: at[0] },
        }))
      ),
    sale: (n, item: string, quantity: number, from = 0, more: Any[] = []) =>
      g.post(
        'Shipment',
        { party: 'KH', date: on(n) },
        [[item, quantity], ...more].map(([what, units]) => ({
          ...{ item: items[what], location: at[from] },
          ...{ quantity: units, rate: 900000 },
        }))
      ),
    use: (n, item: string, quantity: number) =>
      move(n, 'MaterialIssue', [
        { ...out(item, quantity), account: g.acc('6422') },
      ]),
    move: (n, item: string, quantity: number) =>
      move(n, 'MaterialTransfer', [
        { ...out(item, quantity), toLocation: at[1] },
      ]),
    invoice: async (n, of: string) => {
      const invoice = await docs[of].getInvoice();
      await invoice.set('date', on(n));
      await invoice.sync();
      await invoice.submit();
      return invoice;
    },
    /** A bill of what is still there, with `percent` off on its lines. */
    bill: (n, percent: number) =>
      g.billOf(docs.R, `2026-11-${String(n).padStart(2, '0')}`, {
        [items.m]: percent
          ? { setItemDiscountAmount: false, itemDiscountPercent: percent }
          : {},
      }),
    pay: async (n, of: string) => {
      const payment = await docs[of].getPayment();
      await payment.set('date', on(n));
      await payment.set('account', g.acc('1111'));
      await payment.set('paymentAccount', g.acc('331'));
      await payment.sync();
      await payment.submit();
      return payment;
    },
    /** The books are closed up to that day. */
    close: async (n) => {
      await setPeriodLock(fyo, {
        ...{ lockDate: `2026-11-${String(n).padStart(2, '0')}` },
        ...{ reason: 'done', approverId: 'chu', approverKind: 'human' },
      });
      return { name: 'closed' };
    },
    customer: async (n, of: string) => {
      const back = withReturnReason(await docs[of].getReturnDoc()) as Any;
      await back.set('date', on(n));
      await back.sync();
      await back.submit();
      return back;
    },
  };
  const enter = async ([id, what, n, ...rest]: Step) => {
    docs[id] = await ways[what](n, ...rest);
    await apart();
  };
  for (const s of steps) await enter(s);
  const idOf = (name: string) =>
    Object.keys(docs).find((k) => docs[k].name === name) ?? name;
  let asked = 0;
  const call = async (tool: string, input: Any) =>
    (
      (await invokeAgentTool(fyo, tool, {
        ...{ agentId: 'agent', reason: 'nhập nhầm' },
        ...{ idempotencyKey: `issue-491-${++asked}`, ...input },
      })) as Any
    ).result;
  /** As an agent does it: asked for, approved, cancelled. */
  const cancel = async (
    id: string,
    /** What is entered after it was asked for, or approved. */
    since: { asked?: () => Promise<void>; approved?: () => Promise<void> } = {}
  ): Promise<Any> => {
    const { schemaName, name } = docs[id];
    try {
      const { approval } = await call('request_approval', {
        ...{ schemaName, name, action: 'cancel' },
      });
      await since.asked?.();
      const { keepsCost = [] } = (
        (await invokeAgentTool(fyo, 'get_approval', {
          id: approval.id,
        })) as Any
      ).result;
      await decideApproval(
        fyo,
        approval.id,
        {
          ...{ decision: 'approve', approverId: 'Chủ', approverKind: 'human' },
          reason: 'đã xem',
        },
        TOKEN
      );
      await since.approved?.();
      await call('cancel_document', { schemaName, name });
      await apart();
      return { keepsCost, words: '', first: [] };
    } catch (e) {
      const { message: words, details } = e as Any;
      const rows = (details?.cancelFirst ?? details?.inTheWay ?? []) as Any[];
      const first = rows.map((d) => idOf(d.name));
      const checks = rows.map((d) => String(d.checkFirst ?? ''));
      return { words, first, checks, keepsCost: [] };
    }
  };
  const books = async () => {
    const all: Record<string, number> = {};
    const add = (key: string, n: unknown) => {
      all[key] = (all[key] ?? 0) + Number(n);
    };
    for (const e of (await fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['item', 'location', 'quantity', 'value'],
    })) as Any[]) {
      const key = `${Object.keys(items).find((k) => items[k] === e.item)}${
        at.indexOf(e.location) + 1
      }`;
      add(`${key} units`, e.quantity);
      add(key, e.value);
    }
    for (const e of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { reverted: false },
    })) as Any[])
      add(String(e.account).split(' ')[0], Number(e.debit) - Number(e.credit));
    return Object.fromEntries(
      Object.entries(all)
        .map(([k, v]) => [k, Math.round(v)] as [string, number])
        .filter(([, v]) => v)
        .sort()
    );
  };
  const costOf = async (id: string) =>
    (
      (await fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['value'],
        filters: { referenceName: docs[id].name },
      })) as Any[]
    ).reduce((a, r) => a - Number(r.value), 0);
  /** What Month end says of stock that is off after a cancel. */
  const yearEnd = async () =>
    (
      (
        (await invokeAgentTool(fyo, 'get_period_close_check', {
          ...{ fromDate: '2026-12-01', toDate: '2026-12-31' },
        })) as Any
      ).result.offAfterCancel?.lines as Any[] | undefined
    )?.map((l) => String(l.en)) ?? null;
  return { cancel, enter, books, costOf, yearEnd, docs, items };
}

const START: Step[] = [
  ['R', 'came', 1],
  ['P', 'make', 3, 'm', 4, 4],
];
const B: Step = ['B', 'back', 5, 2, 90000];
const without = (steps: Step[], ...ids: string[]) =>
  steps.filter(([id]) => !ids.includes(id));

const AGAIN =
  'If the goods actually went back and no other record covers that return, re-enter the corrected goods return once';

/** Followed as named, and entered again. */
async function follow(
  t: test.Test,
  label: string,
  [method, kind, lines]: [Any, Any, number[][]],
  steps: Step[],
  first: string,
  of = 'B',
  /** It did happen, but not as entered: this is entered in its place. */
  corrected?: Step
) {
  const c = await shop(method, kind, lines, steps);
  const was = await c.cancel(of);
  t.equal(was.first.join(' '), first, `${label}: the steps`);
  for (const id of [...was.first, of]) {
    const { words, keepsCost } = await c.cancel(id);
    t.equal(words, '', `${label}: ${id} goes`);
    t.deepEqual(keepsCost, [], `${label}: nothing keeps its cost`);
  }
  const again = steps.filter(([id]) => was.first.includes(id));
  const names = again.map(([id]) => String(c.docs[id].name));
  t.ok(
    was.words.includes(
      names.length > 1 ? `in this order — ${names.join(', ')} —` : names[0]
    ),
    `${label}: ${was.words}`
  );
  if (corrected) await c.enter(corrected);
  for (const s of again) await c.enter(s);
  const never = await shop(method, kind, lines, [
    ...without(steps, of, ...was.first),
    ...(corrected ? [corrected] : []),
    ...steps.filter(([id]) => was.first.includes(id) && id !== of),
  ]);
  t.deepEqual(await c.books(), await never.books(), `${label}: as if never`);
  await closeAll();
  return was.words as string;
}

test('491: goods made went out since: the steps, followed', async (t) => {
  const after: [string, Step[], string][] = [
    ['used', [['O', 'use', 7, 'a', 1]], 'O'],
    ['sold', [['O', 'sale', 7, 'a', 1]], 'O'],
    ['moved', [['O', 'move', 7, 'a', 1]], 'O'],
    ['made into others', [['O', 'make', 7, 'a', 1, 1]], 'O'],
    [
      'moved, then sold there',
      [
        ['O', 'move', 7, 'a', 2],
        ['S', 'sale', 8, 'a', 1, 1],
      ],
      'S O',
    ],
    [
      'made into others, then those sold',
      [
        ['O', 'make', 7, 'a', 2, 2],
        ['S', 'sale', 8, 'z', 1],
      ],
      'S O',
    ],
  ];
  for (const method of METHODS)
    for (const kind of ['tt133', 'household'])
      for (const [what, late, first] of after) {
        const words = await follow(
          t,
          `${method}, ${kind}, ${what}`,
          [method, kind, TWO],
          [...START, B, ...late],
          first
        );
        t.ok(words.includes(AGAIN), 'the corrected return, once');
      }
  t.end();
});

test('491: with other documents around it', async (t) => {
  const sale: Step = ['O', 'sale', 7, 'a', 1];
  const before: Step = ['O', 'sale', 4, 'a', 2];
  // By method, where at average cost a later return counted on the first.
  const cases: [string, Step[], string, string?][] = [
    ['a bill since', [...START, B, ['I', 'invoice', 6, 'R'], sale], 'O'],
    ['a bill after all', [...START, B, sale, ['I', 'invoice', 8, 'R']], 'O'],
    [
      'sold before, back from the customer since',
      [...START, before, B, ['X', 'customer', 8, 'O']],
      'X',
    ],
    [
      'and sold again',
      [
        ...[...START, before, B, ['X', 'customer', 8, 'O'] as Step],
        ['S', 'sale', 9, 'a', 3],
      ],
      'S X',
    ],
    [
      'the return in two parts',
      [
        ...[...START, ['B', 'back', 5, 1, 90000] as Step],
        ...[['C', 'back', 5, 1, 90000] as Step, ['O', 'sale', 7, 'a', 2]],
      ] as Step[],
      'O C',
    ],
    [
      'a later return, then the sale',
      [...START, B, ['C', 'back', 6, 1, 50000], sale],
      'O',
      'O C',
    ],
  ];
  for (const method of METHODS)
    for (const [what, steps, first, average = first] of cases)
      await follow(
        t,
        `${method}, ${what}`,
        [method, 'household', TWO],
        steps,
        method === 'FIFO' ? first : average
      );
  t.end();
});

test('491: material used since keeps its cost, and is named', async (t) => {
  const steps: Step[] = [
    ...[...START, B, ['U', 'use', 6, 'm', 2] as Step],
    ['O', 'sale', 7, 'a', 1],
  ];
  const c = await shop('MovingAverage', 'tt133', TWO, steps);
  const was = await c.cancel('B');
  t.equal(was.first.join(' '), 'O', 'only what was made from it is a step');
  t.equal((await c.cancel('O')).words, '', 'it goes');
  const { words, keepsCost } = await c.cancel('B');
  t.equal(words, '', 'then the return');
  await c.enter(steps[4]);
  const never = await shop('MovingAverage', 'tt133', TWO, without(steps, 'B'));
  const off = (await never.books())['6422'] - (await c.books())['6422'];
  t.ok(off > 0, 'the cost is off');
  t.deepEqual(
    keepsCost.map((k: Any) => [
      ...[k.name, Math.round(Number(k.costWithout) - Number(k.cost))],
    ]),
    [[c.docs.U.name, off]],
    'by what the approval page says'
  );
  await closeAll();
  t.end();
});

test('491: a return that was entered wrong, or twice', async (t) => {
  const sale: Step = ['O', 'sale', 7, 'a', 1];
  const twice: Step = ['C', 'back', 6, 2, 90000];
  for (const method of METHODS) {
    const at = [method, 'tt133', TWO] as [Any, Any, number[][]];
    const label = `${method}, one unit too many`;
    const one: Step = ['B1', 'back', 5, 1, 90000];
    await follow(t, label, at, [...START, B, sale], 'O', 'B', one);
    const both = [...START, B, twice, sale];
    await follow(t, `${method}, entered twice`, at, both, 'O', 'C');
  }
  t.end();
});

test('491: billed, the corrected return needs the credit first', async (t) => {
  const sale: Step = ['O', 'sale', 7, 'a', 1];
  const bill = (on: number): Step => ['I', 'invoice', on, 'R'];
  const cases: [string, Step[], boolean][] = [
    ['billed before', [START[0], bill(1), START[1], B, sale], true],
    ['billed since, for all 9 units', [...START, B, bill(6), sale], true],
    ['not billed', [...START, B, sale], false],
    // With another goods return among the steps.
    [
      'billed, a later return too',
      [
        ...([START[0], bill(1), START[1], B] as Step[]),
        ...[['C', 'back', 6, 1, 50000] as Step, sale],
      ],
      true,
    ],
  ];
  for (const method of METHODS)
    for (const [what, steps, isAsked] of cases) {
      const c = await shop(method, 'tt133', TWO, steps);
      if (what.includes('all 9')) {
        const units = c.docs.I.items.map((i: Any) => Number(i.quantity));
        t.equal(units[0] + units[1], 9, 'those sent back too');
      }
      const { words, checks } = await c.cancel('B');
      const own = "if you'll need to record a corrected return";
      const check = words.indexOf(own);
      t.equal(checks[0].includes(own), isAsked, 'as data, on the first step');
      t.notOk(checks.slice(1).join(''), 'and on no other');
      const cancel = words.search(/(, |first )cancel /);
      t.ok(cancel > 0, `${method}, ${what}: steps`);
      t.equal(check > 0 && check < cancel, isAsked, words);
      t.equal(check > 0, isAsked, 'only then');
      t.ok(words.indexOf(AGAIN) > cancel, 'the corrected return after them');
      t.ok(words.indexOf('Restore') > words.indexOf(AGAIN), 'then the others');
      await closeAll();
    }
  t.end();
});

test('491: billed, and only a later return in the way', async (t) => {
  const own = "if you'll need to record a corrected return";
  const bill: Step = ['I', 'invoice', 1, 'R'];
  const C: Step = ['C', 'back', 6, 1, 90000];
  for (const method of METHODS)
    for (const isBilled of [true, false]) {
      const what = `${method}, ${isBilled ? 'billed' : 'not billed'}`;
      const c = await shop(method, 'tt133', TWO, [
        ...[START[0], ...(isBilled ? [bill] : []), START[1], B, C],
      ]);
      const names = ['C', 'B'].map((id) => String(c.docs[id].name));
      const { first, words, checks } = await c.cancel('B');
      t.deepEqual(first, ['C'], `${what}: the later one only`);
      t.equal(words.split(own).length - 1, isBilled ? 1 : 0, words);
      t.equal(checks[0].includes(own), isBilled, 'as data');
      const ofLater = `check which units on ${names[0]} the supplier billed`;
      t.equal(words.includes(ofLater), isBilled, 'and of the later one');
      t.equal(checks[0].includes(ofLater), isBilled, 'as data, too');
      t.ok(words.includes(`First cancel goods return ${names[0]}, then`));
      // Followed: the later one goes, and then this one.
      for (const id of ['C', 'B'])
        t.equal((await c.cancel(id)).words, '', `${id} goes`);
      await closeAll();
      // Asked for while it could go, or approved, and the later one since.
      for (const when of ['asked', 'approved'] as const) {
        const d = await shop(method, 'tt133', TWO, [
          ...[START[0], ...(isBilled ? [bill] : []), START[1], B],
        ]);
        const late = await d.cancel('B', { [when]: () => d.enter(C) });
        t.equal(late.words.split(own).length - 1, isBilled ? 1 : 0, late.words);
        t.deepEqual(late.first, ['C'], `${when}: named`);
        t.equal(late.checks[0].includes(own), isBilled, 'with the check');
        await closeAll();
      }
    }
  t.end();
});

test('491: a bill among the steps: what to ask before any of them', async (t) => {
  const lines = [
    [5, 50000],
    [3, 120000],
  ];
  for (const method of METHODS)
    for (const kind of ['tt133', 'household']) {
      const c = await shop(method, kind, lines, [
        ['R', 'came', 1],
        ['P', 'make', 3, 'm', 2, 4],
        ['B', 'back', 4, 2, 120000],
        ['C', 'back', 5, 1, 50000],
        ['I', 'bill', 6, 10],
        ['O', 'sale', 7, 'a', 1],
      ]);
      const [O, I, C] = ['O', 'I', 'C'].map((id) => String(c.docs[id].name));
      const { first, words } = await c.cancel('B');
      t.equal(first.join(' '), 'O I C', `${method}, ${kind}: the steps`);
      const before = words.slice(0, words.indexOf(`cancel ${O}`));
      for (const said of [
        'Is one of the bills or debit notes named here on a VAT return',
        `${I} has a discount before tax`,
        'If no workable method has been agreed, cancel nothing.',
      ])
        t.equal(before.split(said).length, 2, `once, and first: ${said}`);
      t.ok(
        words.includes(
          `in this order — ${C}, ${I}, ${O}. Keep the original dates and links. Restore the other documents with their original details. For ${I}, use only the method your accountant agreed to`
        ),
        `it isn't promised as it was: ${words}`
      );
      for (const id of [...first, 'B'])
        t.equal((await c.cancel(id)).words, '', `${id} goes`);
      await closeAll();
    }
  t.end();
});

test('491: and where the bill alone is in the way', async (t) => {
  for (const method of METHODS) {
    const c = await shop(method, 'tt133', ONE, [
      ['R', 'came', 1],
      ['B', 'back', 4, 2, 70000],
      ['I', 'bill', 6, 10],
    ]);
    const bill = String(c.docs.I.name);
    const { first, words } = await c.cancel('B');
    t.equal(first.join(' '), 'I', `${method}: the bill goes first`);
    const step = words.indexOf(`first cancel PurchaseInvoice ${bill}`);
    t.ok(step > 0, words);
    const before = words.slice(0, step);
    for (const said of [
      `${bill} has a discount before tax`,
      'If no workable method has been agreed, cancel nothing.',
    ]) {
      t.ok(before.includes(said), `before it: ${said}`);
      t.equal(words.split(said).length, 2, 'once');
    }
    t.match(words.slice(step), /use only the method your accountant/);
    for (const id of ['I', 'B'])
      t.equal((await c.cancel(id)).words, '', `${id} goes`);
    await closeAll();
  }
  t.end();
});

test('491: in a closed period nothing is to be cancelled first', async (t) => {
  const close: Step = ['X', 'close', 8];
  const cases: [string, string, Step[], Step][] = [
    ['a goods return', 'B', [...START, B], ['O', 'sale', 9, 'a', 1]],
    ['a goods receipt', 'R', [START[0]], ['O', 'sale', 9, 'm', 1]],
  ];
  for (const method of METHODS)
    for (const [what, of, steps, sale] of cases)
      for (const when of ['before', 'asked', 'approved']) {
        const isBefore = when === 'before';
        const c = await shop(method, 'tt133', TWO, [
          ...steps,
          ...(isBefore ? [close, sale] : []),
        ]);
        const since = async () => {
          await c.enter(close);
          await c.enter(sale);
        };
        const { words, first } = await c.cancel(
          of,
          isBefore ? {} : { [when]: since }
        );
        const label = `${method}, ${what}, closed ${when}`;
        t.match(words, /books are closed up to 2026-11-08/, label);
        t.deepEqual(first, [], `${label}: no steps`);
        t.notOk(/first cancel/i.test(words), `${label}: nor in words`);
        await closeAll();
      }
  t.end();
});

test('491: nor a payment of a bill in a closed period', async (t) => {
  const c = await shop('FIFO', 'tt133', ONE, [
    ['R', 'came', 1],
    ['I', 'bill', 6, 0],
    ['Y', 'pay', 10, 'I'],
    ['X', 'close', 8],
  ]);
  const { words } = await c.cancel('I');
  t.match(words, /books are closed up to 2026-11-08/, 'the period');
  t.notOk(words.includes(String(c.docs.Y.name)), 'not the payment');
  await closeAll();
  t.end();
});

test('491: one sale of the material and of goods made from it', async (t) => {
  const four = [
    [4, 90000],
    [4, 50000],
  ];
  const steps: Step[] = [
    ['R', 'came', 1],
    ['P', 'make', 3, 'm', 2, 2],
    ['B', 'back', 5, 2, 90000],
    ['O', 'sale', 7, 'a', 1, 0, [['m', 3]]],
    ['X', 'invoice', 8, 'O'],
  ];
  const c = await shop('MovingAverage', 'tt133', four, steps);
  const never = await shop('MovingAverage', 'tt133', four, without(steps, 'B'));
  const cost = Math.round(await c.costOf('O'));
  const right = Math.round(await never.costOf('O'));
  t.deepEqual([cost, right], [253334, 280000], 'by the books');
  const { words, keepsCost } = await c.cancel('B');
  t.equal(words, '', 'it goes');
  t.deepEqual(
    keepsCost.map((k: Any) => [
      k.name,
      Math.round(Number(k.cost)),
      Math.round(Number(k.costWithout)),
    ]),
    [[c.docs.O.name, cost, right]],
    'named once, with both costs'
  );
  await closeAll();
  t.end();
});

test('491: what is right today is still cancelled', async (t) => {
  const sale: Step = ['O', 'sale', 7, 'a', 1];
  const cases: [string, number[][], Step[]][] = [
    ['one price', ONE, [...START, ['B', 'back', 5, 2, 70000], sale]],
    ['nothing went out', TWO, [...START, B]],
    ['went out before', TWO, [...START, ['O', 'sale', 4, 'a', 1], B]],
  ];
  for (const method of METHODS)
    for (const [what, lines, steps] of cases) {
      const c = await shop(method, 'tt133', lines, steps);
      const { words, keepsCost } = await c.cancel('B');
      t.equal(words, '', `${method}, ${what}: it goes`);
      t.deepEqual(keepsCost, [], 'nothing keeps its cost');
      const never = await shop(method, 'tt133', lines, without(steps, 'B'));
      t.deepEqual(await c.books(), await never.books(), 'as if never');
      await closeAll();
    }
  t.end();
});

test('491: a sale that stays is named with what it would have cost', async (t) => {
  for (const method of METHODS)
    for (const what of ['invoice', 'customer']) {
      const steps: Step[] = [
        ...START,
        B,
        ['O', 'sale', 7, 'a', 1],
        ['X', what, 8, 'O'],
      ];
      const c = await shop(method, 'tt133', TWO, steps);
      const cost = await c.costOf('O');
      const { words, keepsCost } = await c.cancel('B');
      t.equal(words, '', `${method}, ${what}: it isn't refused`);
      const never = await shop(method, 'tt133', TWO, without(steps, 'B'));
      const right = await never.costOf('O');
      t.notEqual(Math.round(cost), Math.round(right), 'the cost is off');
      const [one] = keepsCost;
      t.deepEqual(
        [keepsCost.length, one?.name, one?.why, Number(one?.cost)],
        [1, c.docs.O.name, 'GOODS_WENT_OUT', Math.round(cost)],
        'the sale, and its cost'
      );
      t.equal(Number(one?.costWithout), Math.round(right), 'what it would be');
      await closeAll();
    }
  t.end();
});

test('491: of two goods returns, the later one goes with its own steps', async (t) => {
  const two: Step[] = [
    ...START,
    B,
    ['O', 'sale', 6, 'a', 1],
    ['C', 'back', 7, 1, 50000],
    ['S', 'sale', 8, 'a', 1],
  ];
  // At average cost the later return counted on the first one's, too.
  for (const [method, first] of [
    ['FIFO', 'S O'],
    ['MovingAverage', 'S C O'],
  ])
    for (const kind of ['tt133', 'household'])
      await follow(
        t,
        `${method}, ${kind}, two returns`,
        [method, kind, TWO],
        two,
        first
      );
  t.end();
});

test('491: a goods return as a step has its own steps before it', async (t) => {
  const steps: Step[] = [...START, B, ['O', 'sale', 7, 'a', 1]];
  for (const method of METHODS)
    for (const of of ['P', 'R']) {
      const c = await shop(method, 'tt133', TWO, steps);
      const { first, words } = await c.cancel(of);
      t.ok(words, `${method}: ${of} doesn't go alone`);
      const at = (id: string) => first.indexOf(id);
      if (at('B') >= 0)
        t.ok(at('O') >= 0 && at('O') < at('B'), 'the sale first');
      for (const id of first)
        t.equal((await c.cancel(id)).words, '', `${method}, ${of}: ${id} goes`);
      if (first.length)
        t.equal((await c.cancel(of)).words, '', `${method}: ${of} goes then`);
      await closeAll();
    }
  t.end();
});

test('491: Month end names what a cancelled return left on goods made', async (t) => {
  // Invoiced, so the sale stays, and the return is cancelled all the same.
  const sold: Step[] = [
    ['O', 'sale', 7, 'a', 1],
    ['X', 'invoice', 8, 'O'],
  ];
  for (const method of METHODS) {
    const c = await shop(method, 'tt133', TWO, [...START, B, ...sold]);
    t.equal(await c.yearEnd(), null, `${method}: nothing while it stands`);
    t.equal((await c.cancel('B')).words, '', 'it goes');
    const never = await shop(method, 'tt133', TWO, [...START, ...sold]);
    const off = (await c.books()).a1 - (await never.books()).a1;
    t.ok(off > 0, 'the stock is worth too much');
    const lines = (await c.yearEnd()) as string[];
    t.equal(lines.length, 1, 'one line');
    t.ok(lines[0].startsWith(`${c.items.a}: `), 'of the goods made');
    t.ok(lines[0].includes(String(c.docs.B.name)), 'the return');
    const amount = /about ([\d,.]+)/.exec(lines[0])?.[1].replace(/\D/g, '');
    t.ok(Math.abs(Number(amount) - off) <= 2, `${off}: ${lines[0]}`);
    await closeAll();
    // Made into others before the goods went back: those are named.
    const row: Step[] = [
      ...[...START, ['Q', 'make', 4, 'a', 4, 4] as Step, B],
      ...[['O', 'sale', 7, 'z', 1] as Step, sold[1]],
    ];
    const d = await shop(method, 'tt133', TWO, row);
    t.equal((await d.cancel('B')).words, '', 'made on: it goes');
    const named = ((await d.yearEnd()) ?? []) as string[];
    t.ok(
      named.some((l) => l.startsWith(`${d.items.z}: `)),
      `what was made last: ${named.join(' ')}`
    );
    await closeAll();
    // One price: nothing is off, and nothing is said.
    const same = await shop(method, 'tt133', ONE, [
      ...[...START, ['B', 'back', 5, 2, 70000] as Step, ...sold],
    ]);
    t.equal((await same.cancel('B')).words, '', 'one price: it goes');
    t.equal(await same.yearEnd(), null, 'nothing is said');
    await closeAll();
  }
  t.end();
});

test('491: Month end blames only what can have done it', async (t) => {
  // Two productions at other prices; the sale between them is cancelled, and
  // the one after them stays with a wrong cost.
  const rest = (from: number): Step[] => [
    ['S', 'sale', from, 'a', 2],
    ['Q', 'make', from + 1, 'm', 1, 4],
    ['O', 'sale', from + 2, 'a', 1],
    ['X', 'invoice', from + 2, 'O'],
  ];
  const cases: [string, Step[], string][] = [
    ['made after the return', [START[0], B, ['P', 'make', 6, 'm', 4, 4]], 'B'],
    ['not a return', [...START, ['U', 'use', 4, 'm', 1]], 'U'],
  ];
  for (const [what, steps, other] of cases) {
    const all = [...steps, ...rest(7)];
    const c = await shop('MovingAverage', 'tt133', TWO, all);
    for (const id of ['S', other])
      t.equal((await c.cancel(id)).words, '', `${what}: ${id} goes`);
    const lines = (await c.yearEnd()) ?? [];
    const its = lines.find((l) => l.startsWith(`${c.items.a}: `)) ?? '';
    t.ok(its.includes(String(c.docs.S.name)), `${what}: ${lines.join(' ')}`);
    t.notOk(its.includes(String(c.docs[other].name)), 'the other is not named');
    await closeAll();
  }
  t.end();
});

test('491: what it would have cost goes by the lots it took', async (t) => {
  // The first sale took the first lot, and was cancelled after the second.
  const steps: Step[] = [
    ['R', 'came', 1],
    ['P', 'make', 2, 'm', 2, 2],
    ['Q', 'make', 3, 'm', 4, 2],
    B,
    ['S', 'sale', 7, 'a', 2],
    ['O', 'sale', 8, 'a', 1],
    ['X', 'invoice', 8, 'O'],
  ];
  const c = await shop('FIFO', 'tt133', TWO, steps);
  const never = await shop('FIFO', 'tt133', TWO, without(steps, 'B'));
  t.equal((await c.cancel('S')).words, '', 'the first sale goes');
  const { words, keepsCost } = await c.cancel('B');
  t.equal(words, '', 'the return too');
  const its = keepsCost.find((k: Any) => k.name === c.docs.O.name);
  const right = Math.round(await never.costOf('O'));
  t.notEqual(Math.round(await c.costOf('O')), right, 'its cost is off');
  t.equal(Number(its?.costWithout), right, 'by its own lot');
  await closeAll();
  t.end();
});

test('491: a later return with more steps than one list has', async (t) => {
  const sales = Array.from(
    { length: 12 },
    (_, i): Step => [`O${i}`, 'sale', 7, 'a', 1]
  );
  const c = await shop('MovingAverage', 'tt133', TWO, [
    ['R', 'came', 1],
    ['P', 'make', 3, 'm', 4, 60],
    B,
    ['C', 'back', 6, 1, 50000],
    ...sales,
  ]);
  const { words, first } = await c.cancel('B');
  t.ok(first.includes('C'), `the later return is named: ${words}`);
  t.notOk(/Cancel nothing\. Ask/.test(words), 'it can be done');
  const of = await c.cancel('C');
  t.ok(of.words, 'and that one names its own');
  t.equal(of.first.filter((id: string) => id[0] === 'O').length, 12, 'all 12');
  await closeAll();
  t.end();
});

test('491: with too many to cancel, they are named and it goes', async (t) => {
  const sales = Array.from(
    { length: 52 },
    (_, i): Step => [`O${i}`, 'sale', 7, 'a', 1]
  );
  const c = await shop('FIFO', 'tt133', TWO, [
    ['R', 'came', 1],
    ['P', 'make', 3, 'm', 4, 60],
    B,
    ...sales,
  ]);
  const { words, keepsCost } = await c.cancel('B');
  t.equal(words, '', "it isn't refused");
  t.ok(keepsCost.length > 0, 'the sales are named');
  t.ok(
    keepsCost.every((k: Any) => k.why === 'GOODS_WENT_OUT' && k.costWithout),
    'with what each would have cost'
  );
  await closeAll();
  t.end();
});

test('491: the goods sent back themselves are named, not refused', async (t) => {
  // Finished goods that were bought on the same receipt, and go back too.
  const both = [...TWO, [3, 120000, 1]];
  const more = [[1, 120000, 'a']];
  const cases: [string, number[][], Step[]][] = [
    [
      'moved before',
      TWO,
      [
        ['R', 'came', 1],
        ['V', 'move', 3, 'm', 4],
        B,
        ['O', 'sale', 7, 'm', 1, 1],
      ],
    ],
    [
      'made and sent back',
      both,
      [...START, ['B', 'back', 5, 2, 90000, more], ['O', 'sale', 7, 'a', 4]],
    ],
  ];
  for (const [what, lines, steps] of cases) {
    const c = await shop('FIFO', 'household', lines, steps);
    const { words, keepsCost } = await c.cancel('B');
    t.equal(words, '', `${what}: it goes`);
    t.deepEqual(
      keepsCost.map((k: Any) => [k.name, k.why]),
      [[c.docs.O.name, 'GOODS_WENT_OUT']],
      `${what}: the sale is named`
    );
    await closeAll();
  }
  t.end();
});
