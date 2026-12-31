/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 454: the first return for a month was off for a reason that isn't in
 * Pacioli. A later page names what changed since, and says apart what is
 * missing from that and what is left to put right with both. In thousands; above zero is
 * too much VAT filed. By the books 280 is to pay, or 320 is the credit.
 */
import test from 'tape';
import { vatFiledPage } from '../vat/setVatFiled';
import { Any, closeAll } from './vatCompany287';
import { begin } from './vatPart427';
import { at } from './vatReturnMoment';

const NOW = '2026-12-28T05:00:00.000Z';
const thousand = (x: unknown) => Math.round(Number(x ?? 0)) / 1000;
const up = (x: number) => Math.max(x, 0);

interface Row {
  first: number;
  /** The further return; undefined: there was none. */
  last?: number;
  /** Entered after the last return: a sale, or below zero a bill. */
  since?: number;
  isCredit?: boolean;
  /** By hand: what no amount has; undefined: nothing is said. */
  missing?: number;
}
const ROWS: Row[] = [
  // Both off the same way: the smaller of the two is missing.
  { first: 30, last: 35, missing: 30 },
  { first: 30, last: 30, missing: 30 },
  { first: 30, last: 25, missing: 25 },
  { first: -30, last: -35, missing: -30 },
  { first: -30, last: -30, missing: -30 },
  { first: -30, last: -25, missing: -25 },
  { first: 30, last: 35, since: 50, missing: 30 },
  { first: 30, last: 35, since: -50, missing: 30 },
  { first: 30, last: 25, since: 50, missing: 25 },
  { first: 30, last: 30, since: 30, missing: 30 },
  { first: -30, last: -35, since: 50, missing: -30 },
  { first: -30, last: -35, since: -50, missing: -30 },
  { first: 30, last: 35, isCredit: true, missing: 30 },
  { first: -30, last: -35, isCredit: true, missing: -30 },
  // Nearer to the books, but not there: the page itself says 10 for August.
  { first: -30, last: -10, isCredit: true, missing: -10 },
  { first: 30, last: 10, isCredit: true, missing: 10 },
  { first: 30, last: 10, since: 50, isCredit: true, missing: 10 },
  { first: 30, since: 50, isCredit: true, missing: 30 },
  // Never corrected: only beside something else.
  { first: 30 },
  { first: -30 },
  { first: 30, since: 50, missing: 30 },
  { first: 30, since: -50, missing: 30 },
  { first: -30, since: 50, missing: -30 },
  // One of them right, or off in opposite directions: all of it is named.
  { first: 0, last: 35 },
  { first: 0, last: 35, since: 50 },
  { first: 30, last: 0 },
  { first: 30, last: 0, since: 50 },
  { first: 30, last: -5 },
  { first: 30, last: -35 },
  { first: -30, last: 5 },
];
const nameOf = ({ first, last, since, isCredit }: Row) =>
  [
    `first ${first}`,
    last === undefined ? 'never corrected' : `then ${last}`,
    ...(since ? [`entered since ${since}`] : []),
    ...(isCredit ? ['a credit'] : []),
  ].join(', ');

for (const row of ROWS)
  test(`454 first return off: ${nameOf(row)}`, async (t) => {
    const { first, last, since = 0, isCredit, missing } = row;
    const base = isCredit ? -320 : 280;
    const c = (await begin('old', {
      '2026-08': [isCredit ? 730 : 130, 410, []],
      '2026-09': [100, 200, []],
      '2026-10': [100, 200, []],
    })) as Any;
    const file = (month: string, net: number, more?: Any) =>
      c.record(month, [up(net), up(-net)], more);
    await file('2026-08', base + first);
    const september = 100 - up(-(base + first));
    await file('2026-09', september);
    await file('2026-10', 100 - up(-september));
    await c.update();
    if (last !== undefined)
      await file('2026-08', base + last, { kind: 'supplementary' });
    if (since)
      await at<Any>(NOW, () =>
        since < 0
          ? c.bill('2026-08-10', -since / 100)
          : c.sale('2026-08-10', since / 100, 'Chính')
      );
    const off = last ?? first;
    for (const page of ['2026-11', '2026-08']) {
      const { issues } = await at<Any>(NOW, () =>
        c.read('get_vat_return', { period: page })
      );
      const its = issues.find((x: Any) => x.code === 'FILED_LATER');
      const month = its?.periods.find((x: Any) => x.period === '2026-08');
      const words = String(its?.message ?? '');
      const named = month
        ? thousand(month.favour) - thousand(month.against)
        : 0;
      // By hand: what the last return adds itself, and what was entered.
      const own = last === undefined ? 0 : last - (missing ?? 0);
      const opens = [
        [/Entered after the return for/, !!since && !own],
        [/from what was entered since and from the supple/, !!since && !!own],
        [/is further from the books than the/, !since && !!own && !!missing],
        [/doesn’t agree with the books\. To put/, !since && !!own && !missing],
      ] as const;
      for (const [says, does] of opens)
        t.equal(
          says.test(words),
          does,
          `${page}: ${does ? '' : 'not '}${says}`
        );
      if (missing === undefined) {
        t.notOk(month?.notNamed, `${page}: nothing is said to be missing`);
        t.doesNotMatch(words, /for a reason it doesn’t know/, 'nor in words');
        // All of it is named, unless it was never corrected.
        if (last !== undefined)
          t.equal(named, off - since, `${page}: the whole is named`);
        continue;
      }
      t.equal(
        thousand(month?.notNamed?.difference),
        missing,
        `${page}: what is missing`
      );
      // [22] went on with the first [43]. So what a further one changed there
      // is for [37] or [38], and no total is said for the period.
      const isMoved = !!isCredit && last !== undefined;
      const left = isMoved ? undefined : off - since;
      t.equal(
        month?.notNamed?.left === undefined
          ? undefined
          : thousand(month.notNamed.left),
        left,
        'what is left of it'
      );
      t.equal(
        named,
        isMoved ? own + first - last - since : off - since - missing,
        'the amounts beside it'
      );
      const size = `${Math.abs(missing)}000.00`;
      const way = missing > 0 ? 'more' : 'less';
      if (named || since || isCredit) {
        t.match(
          words,
          new RegExp(
            `(already had|showed) ${size} ${way} VAT than (Pacioli|the books showed then)`
          ),
          'said beside the amounts'
        );
        // Issue 444: first of all, if an amount named goes the other way.
        const isFirst =
          left !== undefined &&
          ((thousand(month?.favour) > 0 && left <= 0) ||
            (thousand(month?.against) > 0 && left >= 0));
        t.equal(
          /^(Today’s books show|The total VAT declared)/.test(words),
          isFirst,
          `${page}: the total ${isFirst ? '' : 'isn’t '}first`
        );
        if (left === undefined || isFirst)
          t.doesNotMatch(words, /Counting it/, 'no total after the amounts');
        if (isFirst)
          t.match(
            words,
            left
              ? new RegExp(
                  `^Today’s books show ${Math.abs(left)}000.00 ${
                    left > 0 ? 'less' : 'more'
                  } VAT payable for 2026-08 than you declared\\.`
                )
              : /^The total VAT declared for 2026-08 matches today’s books/,
            'with what it comes to'
          );
        else if (left !== undefined)
          t.match(
            words,
            left
              ? new RegExp(
                  `Counting it, ${Math.abs(left)}000.00 ${
                    left > 0 ? 'less' : 'more'
                  } VAT is to pay for 2026-08 than was filed`
                )
              : /Counting it, nothing is left to put right for 2026-08/,
            'and what it comes to'
          );
      } else {
        t.match(
          words,
          new RegExp(
            `filed last for 2026-08 has ${size} ${way} VAT than Pacioli`
          ),
          'said by itself'
        );
        t.doesNotMatch(words, /Counting it/, 'with nothing to add to it');
      }
      t.equal(
        /interest runs for each day\.$/.test(words),
        (left ?? missing) < 0,
        'soon only if tax is missing'
      );
    }
  });

/** With a later [38], or below zero [37], and what the owner says of it. */
interface Later {
  name: string;
  first: number;
  last?: number;
  /** In August before that later return: a bill, or a sale. */
  late?: number;
  on: number;
  /** For what was named, in thousands; the rest was for something else. */
  isFor: number;
  after?: number;
  /** By hand. */
  missing?: number;
  left?: number;
  others?: number;
}
const LATER: Later[] = [
  {
    ...{ name: 'the 5 of the further return', first: 30, last: 35 },
    ...{ on: 5, isFor: 5, missing: 30, left: 30 },
  },
  {
    ...{ name: 'the same, and then a sale', first: 30, last: 35 },
    ...{ on: 5, isFor: 5, after: 50, missing: 30, left: -20 },
  },
  {
    ...{ name: '5 for something else', first: 30, last: 35 },
    ...{ on: 5, isFor: 0, missing: 30, left: 35, others: 5 },
  },
  {
    ...{ name: '35, of which 30 for something else', first: 30, last: 35 },
    ...{ on: 35, isFor: 5, missing: 30, left: 30, others: 30 },
  },
  {
    ...{ name: '5 of 30 too little for something else', first: -30, last: -30 },
    ...{ on: -5, isFor: 0, missing: -30, left: -30, others: 5 },
  },
  {
    ...{ name: 'all 30 for something else', first: -30, last: -30 },
    ...{ on: -30, isFor: 0, missing: -30, left: -30, others: 30 },
  },
  {
    ...{ name: 'a late bill, and nothing since', first: 30 },
    ...{ late: -50, on: 50, isFor: 50 },
  },
  {
    ...{ name: 'a late bill, then a sale', first: 30 },
    ...{ late: -50, on: 50, isFor: 50, after: 20, missing: 30, left: 10 },
  },
  {
    ...{ name: 'a late sale, then a bill', first: -30 },
    ...{ late: 50, on: -50, isFor: 50, after: -20, missing: -30, left: -10 },
  },
];
for (const row of LATER)
  test(`454 first return off, later [37] or [38]: ${row.name}`, async (t) => {
    const { first, last, late, on, isFor, after, missing, left, others } = row;
    const c = (await begin('old', {
      '2026-08': [130, 410, []],
      '2026-09': [100, 200, []],
      '2026-10': [100, 200, []],
    })) as Any;
    await c.record('2026-08', [280 + first, 0]);
    await c.record('2026-09', [100, 0]);
    await c.record('2026-10', [100, 0]);
    await c.update();
    if (last !== undefined)
      await c.record('2026-08', [280 + last, 0], { kind: 'supplementary' });
    const enter = (x: number) =>
      at<Any>(NOW, () =>
        x < 0
          ? c.bill('2026-08-10', -x / 100)
          : c.sale('2026-08-10', x / 100, 'Chính')
      );
    if (late) await enter(late);
    const v40 = String((100 - on) * 1000);
    await c.record('2026-10', [100 - on, 0], {
      kind: 'supplementary',
      figures: {
        ...{ '40': v40, '43': '0' },
        ...{ '37': String(up(-on) * 1000), '38': String(up(on) * 1000) },
      },
      shown: { '40': v40, '43': '0' },
    });
    const page = (await at<Any>(NOW, () =>
      vatFiledPage(c.fyo, '2026-10')
    )) as Any;
    const [way, line] = on > 0 ? ['favour', '38'] : ['against', '37'];
    const [its] = page.now.canBe.filter((x: Any) => !x.beside && x.way === way);
    const rest = Math.abs(on) - isFor;
    await c.answer({
      period: '2026-10',
      record: page.record.record,
      answers: {
        [line]: [
          ...(isFor
            ? [
                {
                  ...{ of: its.of, period: its.period, way },
                  vat: String(isFor * 1000),
                },
              ]
            : []),
          ...(rest
            ? [{ of: 'else', period: '', way, vat: String(rest * 1000) }]
            : []),
        ],
      },
    });
    if (after) await enter(after);
    const { issues } = await at<Any>(NOW, () =>
      c.read('get_vat_return', { period: '2026-11' })
    );
    const said = issues.find((x: Any) => x.code === 'FILED_LATER');
    const month = said?.periods.find((x: Any) => x.period === '2026-08');
    if (missing === undefined) {
      t.notOk(month, 'nothing since, so nothing on later pages');
      return;
    }
    t.equal(thousand(month?.notNamed?.difference), missing, 'missing');
    t.equal(thousand(month?.notNamed?.left), left, 'left');
    t.deepEqual(
      (month?.notNamed?.others ?? []).map((x: Any) => [
        ...[x.period, x.line, thousand(x.amount)],
      ]),
      others ? [['2026-10', line, others]] : [],
      'what was for something else can be this'
    );
    if (after) {
      // A later return has a part of it: then no opening adds up but the old.
      t.match(
        said.message,
        /(^| late entry or cancellation\. )Entered after the return for 2026-08 was/
      );
      t.doesNotMatch(said.message, /from what was entered since and/);
    }
    t.equal(
      /that much is done: don’t file it a second time/.test(said.message),
      !!others,
      'and that is asked'
    );
    t.equal(
      /Compare the return filed last/.test(said.message),
      (others ?? 0) < Math.abs(left ?? 0),
      'the rest is still to be compared'
    );
    t.equal(
      /interest runs for each day/.test(said.message),
      (left ?? 0) < 0,
      'and soon where tax is missing'
    );
  });

// Entered between the two returns, and the further one has the same tax again,
// or some of it. In thousands: the first by the books of 280, then what was
// entered (below zero a bill), the further one, and what came after that.
const BETWEEN: [number, number, number, number][] = [
  [310, 25, 310, 0],
  [310, 20, 310, 0],
  [310, 50, 310, 0],
  [310, 30, 310, 0],
  [235, -20, 235, 0],
  [250, -50, 250, 0],
  [310, 25, 310, 15],
  [235, -20, 235, -10],
  [310, 25, 335, 0],
  [250, -20, 230, 0],
  [310, 25, 340, 0],
];
for (const [first, between, last, after] of BETWEEN)
  test(`454 first return off: ${first}, ${between}, ${last}, ${after}`, async (t) => {
    const c = (await begin('old', {
      '2026-08': [130, 410, []],
      '2026-09': [100, 200, []],
      '2026-10': [100, 200, []],
    })) as Any;
    await c.record('2026-08', [first, 0]);
    await c.record('2026-09', [100, 0]);
    await c.record('2026-10', [100, 0]);
    await c.update();
    const enter = (x: number) =>
      at<Any>(NOW, () =>
        x < 0
          ? c.bill('2026-08-10', -x / 100)
          : c.sale('2026-08-10', x / 100, 'Chính')
      );
    await enter(between);
    await c.record('2026-08', [last, 0], { kind: 'supplementary' });
    if (after) await enter(after);
    const { issues } = await at<Any>(NOW, () =>
      c.read('get_vat_return', { period: '2026-11' })
    );
    const month = issues
      .find((x: Any) => x.code === 'FILED_LATER')
      ?.periods.find((x: Any) => x.period === '2026-08');
    const named = month ? thousand(month.favour) - thousand(month.against) : 0;
    // By the books today, whatever each return was compared with.
    const left = last - (280 + between + after);
    if (first === 310 && last === 340) {
      // Nobody can tell what this one has: the other notice has the month.
      const its = issues.find(
        (x: Any) => x.code === 'SALES_VAT_MAYBE_NOT_FILED'
      );
      t.match(its?.message, /35000\.00/, 'with its difference by the books');
      t.notOk(month, 'and no amount stands beside it');
      return;
    }
    if (Math.abs(between) >= 30) {
      t.equal(named, left, 'all that is left is named');
      t.notOk(month?.notNamed, 'so nothing is missing');
      return;
    }
    t.ok(month?.notNamed, 'the first mistake is still there, and said');
    t.equal(thousand(month?.notNamed?.left), left, 'what is left in all');
    t.equal(named + thousand(month?.notNamed?.difference), left, 'adds up');
    t.equal(
      thousand(month?.notNamed?.difference),
      first - 280,
      'all of the first mistake'
    );
  });

test('454 first return off: a later [38] that can be this', async (t) => {
  const c = (await begin('old', {
    '2026-08': [130, 410, []],
    '2026-09': [100, 200, []],
    '2026-10': [100, 200, []],
  })) as Any;
  await c.record('2026-08', [310, 0]);
  await c.record('2026-09', [100, 0]);
  await c.record('2026-10', [100, 0]);
  await c.update();
  await c.record('2026-08', [315, 0], { kind: 'supplementary' });
  const missing = async () => {
    const { issues } = await at<Any>(NOW, () =>
      c.read('get_vat_return', { period: '2026-11' })
    );
    return issues
      .find((x: Any) => x.code === 'FILED_LATER')
      ?.periods.find((x: Any) => x.period === '2026-08')?.notNamed;
  };
  t.ok(await missing(), 'the control: before it, it is missing');
  await c.record('2026-10', [65, 0], {
    kind: 'supplementary',
    figures: { '40': '65000', '43': '0', '37': '0', '38': '35000' },
    shown: { '40': '65000', '43': '0' },
  });
  t.notOk(await missing(), 'it isn’t offered a second time');
});

test('454 first return off: the tax calendar says it too', async (t) => {
  const c = (await begin('old', {
    '2026-08': [130, 410, []],
    '2026-09': [100, 200, []],
    '2026-10': [100, 200, []],
  })) as Any;
  await c.record('2026-08', [310, 0]);
  await c.record('2026-09', [100, 0]);
  await c.record('2026-10', [100, 0]);
  await c.update();
  await c.record('2026-08', [315, 0], { kind: 'supplementary' });
  await at<Any>(NOW, () => c.sale('2026-08-10', 0.5, 'Chính'));
  const calendar = await at<Any>(NOW, () =>
    c.read('get_tax_calendar', { asOf: '2026-12-28', horizon: '13weeks' })
  );
  // It stands in the month's own row, beside what is to pay.
  const words = JSON.stringify(calendar);
  t.match(words, /Today’s books show 15000\.00 more VAT payable for 2026-08/);
});

test('454 first return off: one [38] for two months', async (t) => {
  const c = (await begin('old', {
    '2026-08': [130, 410, []],
    '2026-09': [100, 200, []],
    '2026-10': [100, 200, []],
  })) as Any;
  await c.record('2026-08', [310, 0]);
  await c.record('2026-09', [130, 0]);
  await c.record('2026-10', [100, 0]);
  await c.update();
  const same = /The same amount can be for one of these periods only\.$/;
  const words = async () => {
    const { issues } = await at<Any>(NOW, () =>
      c.read('get_vat_return', { period: '2026-11' })
    );
    return String(issues.find((x: Any) => x.code === 'FILED_LATER')?.message);
  };
  await c.record('2026-08', [310, 0], { kind: 'supplementary' });
  await c.record('2026-10', [70, 0], {
    kind: 'supplementary',
    figures: { '40': '70000', '43': '0', '37': '0', '38': '30000' },
    shown: { '40': '70000', '43': '0' },
  });
  const page = (await at<Any>(NOW, () =>
    vatFiledPage(c.fyo, '2026-10')
  )) as Any;
  await c.answer({
    period: '2026-10',
    record: page.record.record,
    answers: {
      '38': [{ of: 'else', period: '', way: 'favour', vat: '30000' }],
    },
  });
  t.match(await words(), /that much is done/, 'the control: asked for August');
  t.doesNotMatch(await words(), same, 'one month: nothing to choose');
  await c.record('2026-09', [130, 0], { kind: 'supplementary' });
  t.match(await words(), same, 'two months');
});

test('454 first return off: a late sale on the further return or not', async (t) => {
  const rows: [string, number, number, boolean][] = [
    // Name, what the first and the further return are off by, by the books of
    // their day; whether November names an amount since the first.
    ['too high, without the sale', 30, -10, true],
    ['too low, without it, the mistake kept', -30, -70, true],
    ['too high, with it, still too high', 30, 30, false],
  ];
  for (const [name, first, last, isNamed] of rows) {
    const c = (await begin('old', {
      '2026-08': [130, 410, []],
      '2026-09': [100, 200, []],
      '2026-10': [100, 200, []],
    })) as Any;
    await c.record('2026-08', [280 + first, 0]);
    await c.record('2026-09', [100, 0]);
    await c.record('2026-10', [100, 0]);
    await c.update();
    await at<Any>(NOW, () => c.sale('2026-08-10', 0.4, 'Chính'));
    await c.record('2026-08', [320 + last, 0], { kind: 'supplementary' });
    const { issues } = await at<Any>(NOW, () =>
      c.read('get_vat_return', { period: '2026-11' })
    );
    const month = issues
      .find((x: Any) => x.code === 'FILED_LATER')
      ?.periods.find((x: Any) => x.period === '2026-08');
    const named = month ? thousand(month.favour) - thousand(month.against) : 0;
    t.equal(named !== 0, isNamed, `${name}: the sale`);
    if (month?.notNamed)
      t.equal(
        named + thousand(month.notNamed.difference),
        thousand(month.notNamed.left),
        `${name}: adds up`
      );
  }
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
