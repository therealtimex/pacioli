/**
 * Issue 427: a filed return can have a part of the VAT on sales on accounts
 * below 33311. An amount is said only where the record tells it exactly; else
 * each sale is asked about, and the owner's answer gives the amount. Worked out
 * by hand from form 01/GTGT, in thousands; the verifier's rows 1 to 23.
 */
import test from 'tape';
import { closeAll } from './vatCompany287';
import { A, asks, B, begin, C, Filed, H, Month, Named } from './vatPart427';

/** [to pay, 37, too much to pay, 38] */
const ROWS: [
  name: string,
  october: Month,
  filed: Filed,
  before: Named,
  answers: string[],
  after: Named
][] = [
  // Known from the record; the owner's word still goes first.
  ['all on it', C(90), [370, 0], null, ['none'], [90, 0, 0, 0]],
  ['none, tax', C(90), [280, 0], [90, 0, 0, 0], ['own'], null],
  ['none, credit', A(90), [0, 320], [0, 90, 0, 0], ['own'], null],
  ['none, both', B(90), [0, 50], [40, 50, 0, 0], ['own'], null],
  [
    '13 none of two notes',
    H(-100, -50),
    [100, 0],
    [0, 0, 100, 50],
    ['none', 'none'],
    [0, 0, 100, 50],
  ],
  // A part of it: only the owner knows.
  [
    '1 the 40',
    C(40, 50),
    [320, 0],
    asks(90, 40, 2),
    ['own', 'none'],
    [50, 0, 0, 0],
  ],
  [
    '2 the 50',
    C(40, 50),
    [330, 0],
    asks(90, 50, 2),
    ['none', 'own'],
    [40, 0, 0, 0],
  ],
  [
    '3 the 40, credit',
    A(40, 50),
    [0, 280],
    asks(90, 40, 2),
    ['own', 'none'],
    [0, 50, 0, 0],
  ],
  [
    '4 the 40, both',
    B(40, 50),
    [0, 10],
    asks(90, 40, 2),
    ['own', 'none'],
    [40, 10, 0, 0],
  ],
  [
    '5 all, a bill of 15 left out',
    C(90),
    [385, 0],
    asks(90, 105, 1),
    ['own'],
    null,
  ],
  [
    '6 none, a bill of 15 left out',
    C(90),
    [295, 0],
    asks(90, 15, 1),
    ['none'],
    [90, 0, 0, 0],
  ],
  [
    '7 none, 15 more deducted',
    C(90),
    [265, 0],
    asks(90, -15, 1),
    ['none'],
    [90, 0, 0, 0],
  ],
  [
    '8 all, 40 more deducted',
    C(40, 50),
    [330, 0],
    asks(90, 50, 2),
    ['own', 'own'],
    null,
  ],
  [
    '10 only the sale',
    C(90, -60),
    [370, 0],
    asks(30, 90, 2),
    ['own', 'none'],
    [0, 0, 60, 0],
  ],
  [
    '11 only the note',
    C(90, -60),
    [220, 0],
    asks(30, -60, 2),
    ['none', 'own'],
    [90, 0, 0, 0],
  ],
  [
    '12 only the sale of 90 and -90',
    C(90, -90),
    [370, 0],
    asks(0, 90, 2),
    ['own', 'none'],
    [0, 0, 90, 0],
  ],
  [
    '13 the note of 100',
    H(-100, -50),
    [0, 0],
    asks(-150, -100, 2),
    ['own', 'none'],
    [0, 0, 0, 50],
  ],
  [
    '14 the note of 50',
    H(-100, -50),
    [50, 0],
    asks(-150, -50, 2),
    ['none', 'own'],
    [0, 0, 50, 50],
  ],
];

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const only = new RegExp(process.env.ROWS ?? '.');
for (const kind of ['old', 'new'] as const) {
  for (const [name, october, filed, before, answers, after] of ROWS)
    if (only.test(`${kind} ${name}`))
      test(`${kind}: ${name}`, async (t) => {
        const c = await begin(kind, { '2026-10': october });
        await c.record('2026-10', filed);
        await c.update();
        const lineOf = (x: Named) =>
          x === null ? null : Array.isArray(x) ? x[0] || null : 'asks';
        for (const by of ['2026-11', '2026-10'])
          t.deepEqual(await c.named('2026-10', by), before, `${by} says`);
        t.equal(await c.line(), lineOf(before), 'the calendar');
        if (answers.length > 1) {
          await c.say(answers.slice(0, 1));
          const part = before && 'asks' in before;
          t.deepEqual(
            await c.named(),
            part ? { ...before, open: answers.length - 1 } : before,
            'one answer isn’t enough'
          );
        }
        await c.say(answers);
        for (const by of ['2026-11', '2026-10'])
          t.deepEqual(await c.named('2026-10', by), after, `${by} then`);
        t.equal(await c.line(), lineOf(after), 'the calendar then');
        t.end();
      });

  if (only.test(`${kind} rounding`))
    test(`${kind}: each rounded by itself is all of it`, async (t) => {
      for (const [below, v40] of [
        [[90.00045], 370],
        [[90.00045], 370.001],
        [[3.0005, 3.0005, 3.0005], 289.003],
      ] as [number[], number][]) {
        const c = await begin(kind, { '2026-10': C(...below) });
        await c.record('2026-10', [v40, 0]);
        await c.update();
        t.equal(await c.named(), null, String(v40));
      }
      t.end();
    });
}

/**
 * Some of the sales on the return, and now and then another figure on it that
 * the books don't have. Before the owner's answer an amount may only be the
 * whole of this VAT; after it, what the form alone gives.
 */
if (only.test('random'))
  test('random: never a guess, and right after the answer', async (t) => {
    let seed = Number(process.env.SEED ?? 427);
    const roll = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const wrong: string[] = [];
    const count = { asked: 0, known: 0, named: 0 };
    const up = (x: number) => Math.max(x, 0);
    for (let i = 0; i < Number(process.env.BOOKS ?? 6); i++) {
      const bills = [100, 460, 730][roll(3)];
      const below = Array.from(
        { length: 1 + roll(3) },
        () => (roll(4) ? 1 : -1) * 10 * (1 + roll(12))
      );
      const on = below.map(() => roll(2) === 0);
      const other = roll(3) ? 0 : 5 * (roll(9) - 4);
      const sum = (all: number[]) => all.reduce((n, x) => n + x, 0);
      const net = 410 - bills + sum(below.filter((_, k) => on[k])) + other;
      const kind = roll(2) ? 'old' : 'new';
      const story = JSON.stringify({ kind, bills, below, on, other });
      const c = await begin(kind, { '2026-10': [bills, 410, below] });
      await c.record('2026-10', [up(net), up(-net)]);
      await c.update();
      const amounts = (more: number): Named => {
        if (!more) return null;
        const tax = up(net + more) - up(net);
        return more > 0
          ? [tax, more - tax, 0, 0]
          : [0, 0, -tax, -more + tax].map((x) => x || 0);
      };
      const before = await c.named();
      const all = sum(below);
      const d = net - 410 + bills;
      if (before && 'asks' in before) {
        count.asked++;
        if (d === all || d === 0) wrong.push(`asked: ${story}`);
      } else {
        count.known++;
        const want = d === all ? null : amounts(all);
        if ((d !== all && d !== 0) || !same(before, want))
          wrong.push(`${JSON.stringify(before)} before: ${story}`);
      }
      await c.say(on.map((x) => (x ? 'own' : 'none')));
      const after = await c.named();
      const missing = sum(below.filter((_, k) => !on[k]));
      if (missing) count.named++;
      if (!same(after, amounts(missing)))
        wrong.push(`${JSON.stringify(after)} after: ${story}`);
    }
    t.deepEqual(wrong, []);
    t.comment(JSON.stringify(count));
    t.end();
  });

test('close', closeAll);
