/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 427: supplementary returns where a later return was recorded first, so
 * that its [22] came from the books. What that changes is known by the filed
 * returns themselves: how [43] changed. And papers that are cancelled at any
 * step. What nobody can tell is named by its papers, never by a sum of 0.
 * By hand, in thousands. BOOKS and SEED: more of them, and others.
 */
import test from 'tape';
import { Any, closeAll } from './vatCompany287';
import { begin, Month } from './vatPart427';
import { at } from './vatReturnMoment';

const BOOKS = Number(process.env.BOOKS || 4);
const SEED = Number(process.env.SEED || 1);
const MONTHS = ['2026-08', '2026-09', '2026-10'];
const DAY = '2026-12-28T05:00:00.000Z';
type Sale = [vat: number, isOn: boolean];
interface Book {
  w: string;
  /** Bills, sales on 33311, and those below it. */
  m: [bills: number, main: number, sales: Sale[]][];
  /** Recorded first, by the older version. */
  first?: number[];
  /** The supplementary returns, in this order. */
  order?: number[];
  /** Not answered beside the first records. */
  isSilent?: boolean;
  /** [step, month, sale]: cancelled before that step (0: before the answers). */
  gone?: [number, number, number][];
}
const up = (x: number) => Math.max(x, 0);
const sum = (all: number[]) => all.reduce((n, x) => n + x, 0);
const round = (x: number) => Math.round(x * 1000) / 1000;
const near = (a: number, b: number) => Math.abs(a - b) < 0.01;

/** What is wrong at each step, and how often an amount or a notice was seen. */
async function live(book: Book) {
  const { m, first = [0, 2], order = [0, 1, 2], isSilent } = book;
  const off = new Set<string>();
  const lacks = m.map(([, , s]) =>
    round(sum(s.filter((x) => !x[1]).map((x) => x[0])))
  );
  const filed: { in22: number; v40: number; v43: number }[] = [];
  const right: { v40: number; v43: number }[] = [];
  m.forEach(([bills, main, s], i) => {
    const in22 = i ? filed[i - 1].v43 : 0;
    const on = sum(s.filter((x) => x[1]).map((x) => x[0]));
    const net = main + on - bills - in22;
    filed.push({ in22, v40: round(up(net)), v43: round(up(-net)) });
    const all = net + lacks[i];
    right.push({ v40: round(up(all)), v43: round(up(-all)) });
  });
  const months = m.map(
    ([bills, main, s]): Month => [bills, main, s.map((x) => x[0])]
  );
  const c = await begin(
    'old',
    Object.fromEntries(months.map((x, i) => [MONTHS[i], x]))
  );
  c.isIn = (month: string, k: number, of: string) =>
    of === `SalesInvoice/${String(c.sales[month][k]?.name)}`;
  const put = (i: number) => {
    const { v40, v43, in22 } = filed[i];
    return c.record(MONTHS[i], [v40, v43], { in22 });
  };
  for (const i of first) await put(i);
  await c.update();
  for (const i of MONTHS.keys()) if (!first.includes(i)) await put(i);

  const bad: string[] = [];
  const seen = { amounts: 0, notices: 0, cancelled: 0, again: 0 };
  const done = new Set<number>();
  /** Entered again after it was cancelled. */
  const again: number[] = [];
  const drop = async (step: number) => {
    for (const [at, i, k] of book.gone ?? []) {
      if (at !== step || !m[i][2][k] || off.has(`${i} ${k}`)) continue;
      off.add(`${i} ${k}`);
      await c.cancel(MONTHS[i], k);
      const x = m[i][2][k];
      if (x[0] > 0 && (i + k + step) % 3) {
        const tax = (i + k) % 2 ? 'Dưới' : 'Chính';
        await c.late(`${MONTHS[i]}-20`, x[0], tax);
        seen.again++;
        again[i] = round((again[i] ?? 0) + x[0]);
      }
      // What the return lacks now: a filed one has it too much.
      if (!done.has(i)) lacks[i] = round(lacks[i] - x[0]);
      else late[i] = round((late[i] ?? 0) - x[0]);
    }
  };
  const late: number[] = [];
  const judge = async (when: string) => {
    const told = (await c.unclear()).split(', ');
    for (const [i, of] of MONTHS.entries()) {
      const z = (await c.named(of)) as Any;
      const its = told.filter((x: string) => x.startsWith(of.slice(5)));
      // Once it is corrected, only the credit goes on to a later return.
      const by = done.has(i)
        ? filed[i].v43 - right[i].v43 + (late[i] ?? 0)
        : lacks[i];
      if (m[i][2].some((_, k) => off.has(`${i} ${k}`))) {
        // One is cancelled: always named, never with an amount.
        seen.cancelled++;
        if (!its.some((x: string) => /^\d+ papers \d+ cancelled$/.test(x)))
          bad.push(`${when} ${of}: cancelled, not named`);
        if (await c.all(of)) bad.push(`${when} ${of}: cancelled, an amount`);
      } else if (its.length || (z && 'asks' in z)) seen.notices++;
      else if (near(await c.all(of), by)) seen.amounts++;
      else bad.push(`${when} ${of}: ${await c.all(of)}, right ${round(by)}`);
    }
  };
  const answer = async (i: number, missing: string) => {
    const its = await c.listed(MONTHS[i]);
    if (its.some((x: Any) => x.in22 && !x.on.length && !x.none))
      await c.say22(MONTHS[i], 'filed');
    if (its.some((x: Any) => !x.in22))
      await c.say(
        m[i][2].map((x, k) =>
          its.some((y: Any) => y.of && c.isIn(MONTHS[i], k, y.of))
            ? x[1]
              ? 'own'
              : missing
            : null
        ),
        MONTHS[i],
        MONTHS[i]
      );
  };
  await drop(0);
  if (!isSilent) {
    for (const i of MONTHS.keys()) await answer(i, 'none');
    await judge('answered');
  }
  let step = 0;
  for (const i of order) {
    await drop(++step);
    if (near(lacks[i], 0)) continue;
    const [bills, main, s] = m[i];
    const net =
      main +
      (again[i] ?? 0) +
      sum(s.filter((_, k) => !off.has(`${i} ${k}`)).map((x) => x[0])) -
      bills -
      filed[i].in22;
    right[i] = { v40: round(up(net)), v43: round(up(-net)) };
    await c.record(MONTHS[i], [right[i].v40, right[i].v43], {
      kind: 'supplementary',
    });
    done.add(i);
    await judge(`recorded ${MONTHS[i]},`);
    await answer(i, 'supplementary');
    await judge(`said ${MONTHS[i]},`);
  }
  const { notices } = seen;
  await judge('at the end');
  return { bad, seen, isOpen: seen.notices > notices };
}

const OCT: Book['m'][number] = [390, 1120, []];
const ROWS: Book[] = [
  {
    w: 'a sale and its credit note a month later on their returns, another sale forgotten',
    m: [
      [240, 110, [[40, true]]],
      [
        170,
        70,
        [
          [-40, true],
          [60, false],
        ],
      ],
      OCT,
    ],
  },
  {
    w: 'a credit note forgotten in August: less to pay later',
    m: [
      [
        240,
        110,
        [
          [-20, false],
          [40, true],
        ],
      ],
      [170, 70, [[-40, true]]],
      OCT,
    ],
  },
  {
    w: 'a sale forgotten in August and one in September',
    m: [
      [
        240,
        110,
        [
          [20, false],
          [40, true],
        ],
      ],
      [
        170,
        70,
        [
          [40, false],
          [-40, true],
        ],
      ],
      OCT,
    ],
  },
];
for (const row of ROWS)
  for (const isSilent of [false, true])
    test(`${row.w}${isSilent ? ', said only afterwards' : ''}`, async (t) => {
      const { bad, isOpen } = await live({ ...row, isSilent });
      t.deepEqual(bad, [], 'each amount by hand, or a notice');
      if (!isSilent) t.notOk(isOpen, 'nothing is left to ask');
    });

test('known at once where the later [22] was the filed [43]', async (t) => {
  const c = await begin('old', {
    [MONTHS[0]]: [240, 110, [40]],
    [MONTHS[1]]: [170, 70, [-40, 60]],
    [MONTHS[2]]: [390, 1120, []],
  });
  await c.record(MONTHS[0], [0, 90]);
  await c.record(MONTHS[2], [500, 0]);
  await c.update();
  await c.record(MONTHS[1], [0, 230], { in22: 90 });
  await at(DAY, () => c.bill('2026-09-20', 0.3));
  await c.record(MONTHS[1], [0, 200], { kind: 'supplementary' });
  t.equal(await c.all(MONTHS[1]), 30, 'by hand: 230 less 200, for [37]');
  t.equal(
    await c.unclear(),
    '09 papers 0 bills',
    'the bill, while it is asked'
  );
  await c.say(['own', 'supplementary'], MONTHS[1], MONTHS[1]);
  t.equal(await c.all(MONTHS[1]), 30, 'and once the owner has said it');
  t.equal(await c.unclear(), '', 'then the bill is known to be on it');
});

/** Cancelled after the return: named with its papers, never an amount. */
const CANCELLED: [string, 'old' | 'late', Sale[], number[]][] = [
  ['a sale that was on it', 'old', [[40, true]], [0]],
  ['a credit note that was on it', 'old', [[-40, true]], [0]],
  ['a sale that was on it', 'late', [[40, true]], [0]],
  ['a credit note that was on it', 'late', [[-40, true]], [0]],
  [
    'a note that was on it, and a forgotten sale',
    'old',
    [
      [-40, true],
      [60, false],
    ],
    [0, 1],
  ],
];
for (const [w, how, sales, gone] of CANCELLED)
  test(`cancelled later, recorded ${how}: ${w}`, async (t) => {
    const c = await begin('old', {
      [MONTHS[1]]: [170, 70, sales.map((x) => x[0])],
      [MONTHS[2]]: [390, 1120, []],
    });
    const on = sum(sales.filter((x) => x[1]).map((x) => x[0]));
    if (how === 'old') await c.record(MONTHS[1], [0, 100 - on]);
    await c.update();
    if (how === 'late') await c.record(MONTHS[1], [0, 100 - on]);
    const say = () =>
      c.say(
        sales.map((x) => (x[1] ? 'own' : 'none')),
        MONTHS[1],
        MONTHS[1]
      );
    if (sales.length > 1) await say();
    for (const k of gone) await c.cancel(MONTHS[1], k);
    for (const by of ['2026-11', '2026-12', 'calendar'])
      t.equal(await c.unclear(by), `09 papers ${sales.length} cancelled`, by);
    t.equal(await c.all(MONTHS[1]), 0, 'no amount');
    const words = await c.words('2026-11', 'SALES_VAT_MAYBE_NOT_FILED');
    t.match(
      words,
      /This notice stays, .* nothing is left to do about these papers\. But if another sale or credit note of this period is cancelled or entered later, compare again/
    );
    for (const by of [MONTHS[1], '2026-11']) {
      const all = await c.words(by, '');
      t.doesNotMatch(
        all,
        /[Tt]ake the record|save it again/,
        `${by}: no advice`
      );
    }
  });

for (const how of ['old', 'late'])
  test(`cancelled beside a sale and a bill entered late, recorded ${how}`, async (t) => {
    const c = await begin('old', {
      [MONTHS[1]]: [170, 70, [40, -10]],
      [MONTHS[2]]: [390, 1120, []],
    });
    if (how === 'old') await c.record(MONTHS[1], [0, 70]);
    await c.update();
    if (how === 'late') await c.record(MONTHS[1], [0, 70]);
    await at(DAY, () => c.bill('2026-09-20', 0.5));
    await c.late('2026-09-25', 30);
    t.equal(await c.all(MONTHS[1]), -20, 'the late sale and the late bill');
    for (const k of [0, 1]) {
      await c.cancel(MONTHS[1], k);
      t.equal(await c.all(MONTHS[1]), -50, 'the late bill alone');
      t.equal(await c.unclear(), '09 papers 3 cancelled', 'the sale is named');
    }
  });

for (const isFirst of [true, false])
  test(`a wrong [22] stays named when a sale is cancelled ${
    isFirst ? 'after' : 'before'
  } the answer`, async (t) => {
    const c = await begin('old', {
      [MONTHS[0]]: [240, 110, [40]],
      [MONTHS[1]]: [170, 70, [20]],
      [MONTHS[2]]: [390, 1120, []],
    });
    // Pacioli showed 130 in [22], and that was filed.
    await c.record(MONTHS[1], [0, 210]);
    await c.record(MONTHS[2], [520, 0]);
    await c.update();
    await c.record(MONTHS[0], [0, 90], { in22: 0 });
    if (isFirst) await c.say22(MONTHS[1], 'shown');
    await c.cancel(MONTHS[1], 0);
    if (!isFirst) await c.say22(MONTHS[1], 'shown');
    const both = '09 papers 1 cancelled, 09 [22] 130/90 wrong';
    for (const by of ['2026-11', '2026-12', 'calendar'])
      t.equal(await c.unclear(by), both, by);
    const words = await c.words('2026-11', 'FILED_22_NOT_CARRIED');
    t.match(
      words,
      /wrong by 40\b.* can’t tell how much of this changes the tax/
    );
    t.doesNotMatch(words, /[{}]|[Tt]ake the record/);
    // [43] of 190 is right without the sale and with 90 in [22].
    await c.record(MONTHS[1], [0, 190], { kind: 'supplementary' });
    t.equal(await c.unclear(), both, 'nobody can tell what it corrected');
  });

// The usual way to correct a sale. Nobody can tell whether it is the same one.
for (const isNext of [true, false])
  for (const [w, v43, tax] of [
    ['that was on the return', 90, 'Dưới'],
    ['that was on it, now on 33311 itself', 90, 'Chính'],
    ['that was forgotten', 110, 'Dưới'],
  ] as const)
    test(`a sale ${w}, cancelled and entered again, the next month ${
      isNext ? '' : 'not '
    }recorded`, async (t) => {
      const c = await begin('old', {
        [MONTHS[0]]: [210, 100, [20]],
        [MONTHS[1]]: [370, 80, []],
        [MONTHS[2]]: [370, 80, []],
      });
      await c.record(MONTHS[0], [0, v43]);
      if (isNext) await c.record(MONTHS[1], [0, v43 + 290]);
      await c.record(MONTHS[2], [0, v43 + 580]);
      await c.update();
      await c.cancel(MONTHS[0], 0);
      const again = await c.late('2026-08-07', 20, tax);
      for (const by of [MONTHS[0], '2026-11', '2026-12']) {
        t.equal(await c.all(MONTHS[0], by), 0, `${by}: no amount`);
        const all = await c.words(by, '');
        t.doesNotMatch(all, /(more|less) VAT to pay/, `${by}: nor in words`);
        t.ok(all.includes(String(again.name)), `${by}: it is named`);
      }
      t.equal(await c.unclear('calendar'), '08 papers 2 cancelled');
    });

// All is settled, and then a forgotten sale is entered: the notice, which names
// only ten papers, has to name this one.
for (const tax of ['Dưới', 'Chính'] as const)
  test(`a forgotten sale joins a long, settled notice, ${tax}`, async (t) => {
    const c = await begin('old', {
      [MONTHS[0]]: [210, 100, Array(12).fill(5)],
      [MONTHS[1]]: [370, 80, []],
      [MONTHS[2]]: [370, 80, []],
    });
    await c.record(MONTHS[0], [0, 50]);
    await c.record(MONTHS[1], [0, 340]);
    await c.record(MONTHS[2], [0, 630]);
    await c.update();
    for (let k = 0; k < 11; k++) await c.cancel(MONTHS[0], k);
    for (let k = 0; k < 10; k++) await c.late('2026-08-08', 5);
    const before = await c.words('2026-11', '');
    const forgotten = await c.late('2026-08-09', 20, tax);
    t.notOk(before.includes(String(forgotten.name)), 'not there before');
    for (const by of [MONTHS[0], '2026-11', '2026-12']) {
      const all = await c.words(by, '');
      t.ok(all.includes(String(forgotten.name)), `${by}: it is named`);
      t.match(all, /, \+13\./, `${by}: with a list that is cut`);
      t.match(all, /cancelled or entered later, compare again/, by);
      t.equal(await c.all(MONTHS[0], by), 0, `${by}: no amount`);
    }
  });

// Beside a cancelled sale, a supplementary return that left out a late bill.
for (const [w, isCredit] of [
  ['with a credit', true],
  ['with tax to pay', false],
] as const)
  test(`cancelled, and a late bill and sale are not on the supplementary return, ${w}`, async (t) => {
    const c = await begin('old', {
      [MONTHS[0]]: isCredit ? [210, 100, [20]] : [130, 410, [20]],
      [MONTHS[1]]: isCredit ? [370, 80, []] : [80, 180, []],
      [MONTHS[2]]: isCredit ? [370, 80, []] : [80, 180, []],
    });
    await c.record(MONTHS[0], isCredit ? [0, 90] : [300, 0]);
    await c.record(MONTHS[1], isCredit ? [0, 380] : [100, 0]);
    await c.record(MONTHS[2], isCredit ? [0, 670] : [100, 0]);
    await c.update();
    await c.cancel(MONTHS[0], 0);
    const bills = async () =>
      (await c.fyo.db.getAllRaw('PurchaseInvoice', { fields: ['name'] })).map(
        (x: Any) => String(x.name)
      ) as string[];
    const had = await bills();
    await at(DAY, () => c.bill('2026-08-20', 0.5));
    const late = (await bills()).find((x) => !had.includes(x)) ?? '';
    const sale = String((await c.late('2026-08-21', 30, 'Chính')).name);
    t.ok(late, 'the bill has a name');
    t.equal(await c.all(MONTHS[0]), -50, 'the late bill, before');
    const calendar = async () => {
      const asOf = '2026-12-28';
      const { issues } = await at<Any>(DAY, () =>
        c.read('get_tax_calendar', { asOf, horizon: '13weeks' })
      );
      return JSON.stringify(issues);
    };
    for (const page of ['2026-11', '2026-12'])
      t.doesNotMatch(
        await c.words(page, 'SALES_VAT_MAYBE_NOT_FILED'),
        /Bills or debit notes/,
        `${page}: it has its amount, so it isn't named here`
      );
    await c.record(MONTHS[0], isCredit ? [0, 110] : [280, 0], {
      kind: 'supplementary',
    });
    const code = 'SALES_VAT_MAYBE_NOT_FILED';
    for (const [page, all] of [
      [MONTHS[0], await c.words(MONTHS[0], code)],
      ['2026-11', await c.words('2026-11', code)],
      ['2026-12', await c.words('2026-12', code)],
      ['calendar', await calendar()],
    ]) {
      t.ok(all.includes(late), `${page}: the bill is named`);
      t.ok(all.includes(sale), `${page}: the late sale is named`);
      t.match(all, /with the totals of the list of purchases/, page);
      t.doesNotMatch(all, /Do that first/, `${page}: nothing ends this one`);
    }
    t.equal(await c.all(MONTHS[0]), 0, 'without an amount');
    await at(DAY, () => c.bill('2026-08-22', 0.7));
    t.equal(await c.all(MONTHS[0]), -70, 'one entered after it keeps its own');
    await c.record(MONTHS[0], isCredit ? [0, 200] : [190, 0], {
      kind: 'supplementary',
    });
    const last = String((await c.late('2026-08-23', 10, 'Chính')).name);
    t.ok((await c.words('2026-11', code)).includes(last), 'a sale after it');
  });

// A bill that was on the first return and is cancelled before the
// supplementary one is named; one entered after the last has its amount only.
for (const [w, isSaleGone, isBillGone, isAfter, open, said] of [
  ['cancelled between, sales asked', false, true, false, 0, 50],
  ['cancelled between, beside a cancelled sale', true, true, false, 0, null],
  ['after the last, beside a cancelled sale', true, false, true, -60, null],
  ['both, beside a cancelled sale', true, true, true, -60, null],
] as const)
  test(`a bill ${w}`, async (t) => {
    const sales = isSaleGone ? [20, 40] : [20];
    const c = await begin('old', {
      [MONTHS[0]]: [80, 410, sales],
      [MONTHS[1]]: [100, 200, []],
      [MONTHS[2]]: [100, 200, []],
    });
    const bills = async () =>
      (await c.fyo.db.getAllRaw('PurchaseInvoice', { fields: ['name'] })).map(
        (x: Any) => String(x.name)
      ) as string[];
    const had = await bills();
    await at('2026-11-25T03:00:00.000Z', () => c.bill('2026-08-09', 0.5));
    const gone = (await bills()).find((x) => !had.includes(x)) ?? '';
    t.ok(gone, 'the bill has a name');
    await c.record(MONTHS[0], [280 + sum(sales), 0]);
    await c.record(MONTHS[1], [100, 0]);
    await c.record(MONTHS[2], [100, 0]);
    await c.update();
    if (isSaleGone) await c.cancel(MONTHS[0], 1);
    else await c.say(['own'], MONTHS[0], MONTHS[0]);
    if (isBillGone)
      await at(DAY, async () => {
        await (await c.fyo.doc.getDoc('PurchaseInvoice', gone)).cancel();
      });
    // It still has the bill that is cancelled.
    await c.record(MONTHS[0], [300, 0], { kind: 'supplementary' });
    if (isAfter) await at(DAY, () => c.bill('2026-08-21', 0.6));
    const named = async (by: string) => {
      const { issues } = await at<Any>(DAY, () =>
        c.read('get_vat_return', { period: by })
      );
      return issues
        .find((x: Any) => x.code === 'SALES_VAT_MAYBE_NOT_FILED')
        ?.periods.find((x: Any) => x.period === MONTHS[0])?.bills;
    };
    for (const by of ['2026-11', '2026-12']) {
      t.equal(await c.all(MONTHS[0], by), open, `${by}: the amount`);
      const its = isBillGone ? [gone] : [];
      t.deepEqual((await named(by)) ?? [], its, `${by}: by name`);
    }
    if (said === null) return;
    await c.say(['own'], MONTHS[0], MONTHS[0]);
    t.equal(await c.all(MONTHS[0]), said, 'once the owner has said it');
    t.deepEqual((await named('2026-11')) ?? [], [], 'then by its amount');
  });

// A late bill stays named once the owner has said the sales beside the
// supplementary return, though that answer holds beside the first one no more.
for (const [w, months, first, further, left] of [
  // [43] 90 with the note; right with the sale of 20 and the bill of 50: 120.
  ['left out, a credit', [210, 100, [20, -20]], [0, 130], [0, 110], -30],
  ['on it, a credit', [210, 100, [20, -20]], [0, 130], [0, 160], -30],
  ['left out, to pay', [130, 410, [20, -20]], [260, 0], [280, 0], -50],
  ['on it, to pay', [130, 410, [20, -20]], [260, 0], [230, 0], 0],
  // A figure 7 too high on both: a typing mistake, as before the bill came.
  ['left out, 7 mistyped', [130, 410, [20, -20]], [267, 0], [287, 0], -50],
] as [string, Month, number[], number[], number][])
  test(`a forgotten sale and a late bill, ${w}`, async (t) => {
    const isCredit = !first[0];
    const next: Month = isCredit ? [370, 80, []] : [80, 180, []];
    const c = await begin('old', {
      [MONTHS[0]]: months,
      [MONTHS[1]]: next,
      [MONTHS[2]]: next,
    });
    await c.record(MONTHS[0], first);
    await c.record(MONTHS[1], isCredit ? [0, 420] : [100, 0]);
    await c.record(MONTHS[2], isCredit ? [0, 710] : [100, 0]);
    await c.update();
    await c.say(['none', 'own'], MONTHS[0], MONTHS[0]);
    await at(DAY, () => c.bill('2026-08-20', 0.5));
    t.equal(await c.all(MONTHS[0]), -30, 'before: 20 more and 50 less');
    await c.record(MONTHS[0], further, { kind: 'supplementary' });
    const isAsked = w.startsWith('left out');
    const isNamed = async (by: string) =>
      /Bills or debit notes for 2026-08/.test(
        await c.words(by, 'SALES_VAT_MAYBE_NOT_FILED')
      );
    t.equal(await isNamed('2026-11'), isAsked, 'by name while it is asked');
    await c.say(['supplementary', 'own'], MONTHS[0], MONTHS[0]);
    for (const by of ['2026-11', '2026-12']) {
      t.equal(await c.all(MONTHS[0], by), left, `${by}: by hand`);
      t.notOk(await isNamed(by), `${by}: it has its amount, so no name`);
    }
  });

// How it ends, as the notice says: with an answer (the rows before), with the
// [22] of its month, which has no such sale, or with the missing return.
for (const [w, of] of [
  ['the [22] of its month is asked', MONTHS[1]],
  ["a return after it isn't recorded", MONTHS[0]],
] as const)
  test(`a late bill left out while ${w}`, async (t) => {
    const c = await begin('old', {
      [MONTHS[0]]: [210, 100, [20]],
      [MONTHS[1]]: [370, 80, []],
      [MONTHS[2]]: [370, 80, []],
    });
    const isGap = of === MONTHS[0];
    // [22] from the books, without the sale of 20: 110 and not 90.
    await c.record(of, isGap ? [0, 110] : [0, 400]);
    await c.record(MONTHS[2], [0, 690]);
    await c.update();
    if (isGap) await c.say(['none'], of, of);
    else await c.record(MONTHS[0], [0, 90]);
    await at(DAY, () => c.bill(`${of}-20`, 0.5));
    await c.record(of, isGap ? [0, 90] : [0, 380], { kind: 'supplementary' });
    if (isGap) await c.say(['supplementary'], of, of);
    const said = () => c.words('2026-11', 'SALES_VAT_MAYBE_NOT_FILED');
    const words = await said();
    t.match(words, new RegExp(`debit notes for ${of} were .*PINV-`), 'by name');
    t.match(words, /Do that first: then Pacioli can work out the amount/);
    if (isGap) await c.record(MONTHS[1], [0, 400], { in22: 110 });
    else await c.say22(of, 'shown');
    t.equal(await c.all(of), -30, '20 more and 50 less, by hand');
    t.equal(await said(), '', 'and the name is gone');
  });

// September isn't recorded, and October's [22] came from the books.
for (const [w, vat, v43] of [
  ['a forgotten sale', 20, 110],
  ['a sale that was on it', 20, 90],
  ['a forgotten credit note', -20, 110],
  ['a credit note that was on it', -20, 130],
] as const)
  test(`cancelled before a month without a record: ${w}`, async (t) => {
    const c = await begin('old', {
      [MONTHS[0]]: [210, 100, [vat]],
      [MONTHS[1]]: [370, 80, []],
      [MONTHS[2]]: [370, 80, []],
    });
    await c.record(MONTHS[0], [0, v43]);
    await c.record(MONTHS[2], [0, v43 + 580]);
    await c.update();
    await c.cancel(MONTHS[0], 0);
    for (const by of ['2026-11', '2026-12', MONTHS[0]])
      t.equal(await c.all(MONTHS[0], by), 0, `${by}: no amount`);
    t.equal(await c.unclear(), '08 papers 1 cancelled');
    await at(DAY, () => c.bill('2026-08-20', 0.5));
    t.equal(await c.all(MONTHS[0]), -50, 'a late bill keeps its amount');
  });

test('papers that come to nothing, or are cancelled, are named one by one', async (t) => {
  const c = await begin('old', {
    [MONTHS[0]]: [240, 110, [50, -50]],
    [MONTHS[1]]: [170, 70, [40, -40]],
    [MONTHS[2]]: [390, 1120, []],
  });
  // Its [22] isn't known, as August isn't recorded.
  await c.record(MONTHS[1], [0, 240]);
  await c.update();
  const both = '08 papers 2 unrecorded, 09 papers 2 unclear';
  for (const by of ['2026-11', 'calendar']) t.equal(await c.unclear(by), both);
  await c.say(['own', 'none'], MONTHS[1], MONTHS[1]);
  t.equal(
    await c.unclear(),
    '08 papers 2 unrecorded, 09 -40 said',
    'the credit note that is on no return'
  );
  await c.cancel(MONTHS[0], 0);
  await c.cancel(MONTHS[0], 1);
  await c.cancel(MONTHS[1], 1);
  t.equal(await c.unclear(), '08 papers 2 unrecorded, 09 papers 2 cancelled');
  await c.cancel(MONTHS[1], 0);
  t.equal(
    await c.unclear(),
    '08 papers 2 unrecorded, 09 papers 2 cancelled',
    'all cancelled'
  );
  const words = await c.words('2026-11', 'SALES_VAT_MAYBE_NOT_FILED');
  t.match(
    words,
    /credit notes for 2026-08 .*been cancelled since: SINV-\d+, SINV-/
  );
  t.match(words, /Then record the return for 2026-08/);
  t.doesNotMatch(words, /[{}]|undefined| 0(\.00)? of VAT/);
});

test('corrected before a month that isn’t recorded: named, no amount', async (t) => {
  const c = await begin('old', {
    [MONTHS[0]]: [240, 110, [40]],
    [MONTHS[1]]: [170, 70, []],
    [MONTHS[2]]: [390, 1120, []],
  });
  await c.record(MONTHS[0], [0, 130]);
  await c.record(MONTHS[2], [500, 0]);
  await c.update();
  await c.record(MONTHS[0], [0, 90], { kind: 'supplementary' });
  t.equal(await c.unclear(), '08 papers 1 gap');
  t.equal(await c.all(MONTHS[0]), 0);
  const words = await c.words('2026-11', 'SALES_VAT_MAYBE_NOT_FILED');
  t.match(words, /Record the return for 2026-09 as you filed it/);
  await c.record(MONTHS[1], [0, 230], { in22: 130 });
  t.equal(await c.unclear(), '', 'once that one is recorded');
  t.equal(await c.all(MONTHS[0]), 40, 'by hand: 130 less 90, for [37]');
});

test('random books, recorded in any order', async (t) => {
  const total = {
    ...{ books: 0, amounts: 0, notices: 0, open: 0 },
    ...{ cancelled: 0, again: 0 },
  };
  for (let seed = SEED; seed < SEED + BOOKS; seed++) {
    let x = (seed * 2654435761 + 12345) >>> 0;
    const r = () => {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      return (x >>> 8) / 16777216;
    };
    for (let i = 0; i < 5; i++) r();
    let k = 0;
    const isTaxy = r() < 0.4;
    const m = MONTHS.map((_, i): Book['m'][number] => {
      const bills = 200 + Math.floor(r() * 25) * 10;
      const main = isTaxy && i ? bills + Math.floor(r() * 80) * 10 : r() * 100;
      const sales = Array.from(
        { length: Math.floor(r() * 4) },
        (): Sale => [
          (r() < 0.35 ? -1 : 1) * (11 + 7 * k++ + Math.floor(r() * 9) / 10),
          r() < 0.55,
        ]
      );
      return [bills, Math.round(main), sales];
    });
    // Each other book with a note that evens out a sale of the month before.
    const [sale] = m[0][2];
    if (seed % 2 && sale) m[1][2].push([-sale[0], sale[1]]);
    const orders = [[0, 2], [2], [2, 1], [1], [1, 2], [0, 1, 2]];
    const turns = [
      [0, 1, 2],
      [2, 1, 0],
      [1, 0, 2],
    ];
    const book: Book = {
      ...{ w: String(seed), m },
      first: orders[Math.floor(r() * orders.length)],
      order: turns[Math.floor(r() * turns.length)],
      isSilent: r() < 0.4,
      gone: [0, 1, 2]
        .slice(0, 1 + Math.floor(r() * 3))
        .map((): [number, number, number] => [
          Math.floor(r() * 4),
          Math.floor(r() * 3),
          Math.floor(r() * 4),
        ]),
    };
    const { bad, seen, isOpen } = await live(book);
    total.books++;
    total.amounts += seen.amounts;
    total.notices += seen.notices;
    total.cancelled += seen.cancelled;
    total.again += seen.again;
    if (isOpen) total.open++;
    t.deepEqual(bad, [], JSON.stringify(book));
    if (!book.isSilent) t.notOk(isOpen, `${seed}: nothing is left to ask`);
  }
  t.comment(JSON.stringify(total));
  t.ok(total.amounts > total.books, 'amounts were compared');
  t.ok(total.cancelled, 'and papers were cancelled');
});
test('close', closeAll);
