/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 454: what a filed VAT return was off by from the start, on the pages of
 * later returns too: where a later one took its [22] from the books, and where
 * the owner said what is on it of the VAT below 33311. In thousands. The truth
 * is worked out apart: the books' VAT, and the credit that went on, less what
 * was filed.
 */
import test from 'tape';
import { Any, closeAll } from './vatCompany287';
import { begin, H, Month } from './vatPart427';
import { at } from './vatReturnMoment';

const BETWEEN = '2026-11-25T04:00:00.000Z';
const NOW = '2026-12-28T05:00:00.000Z';
const up = (x: number) => Math.max(x, 0);
const thousand = (x: unknown) => Math.round(Number(x ?? 0)) / 1000;
const net = (x: number): [number, number] => [up(x), up(-x)];

async function shop(august: Month, kind: 'old' | 'new' = 'old') {
  const months = { '2026-08': august, '2026-09': H(), '2026-10': H() };
  const c = (await begin(kind, months)) as Any;
  const file = (month: string, owed: number, more?: Any) =>
    c.record(month, net(owed), more) as Promise<void>;
  /** A sale for August with this VAT, or a bill. */
  const enter = (vat: number, when: string) =>
    at<Any>(when, () =>
      vat > 0
        ? c.sale('2026-08-20', vat / 100, 'Chính')
        : c.bill('2026-08-20', -vat / 100)
    );
  /** Too much filed above zero, too little below: all that a page says of it. */
  const said = async (page: string) => {
    const { issues } = await at<Any>(NOW, () =>
      c.read('get_vat_return', { period: page })
    );
    const x = issues
      .find((i: Any) => i.code === 'FILED_LATER')
      ?.periods.find((y: Any) => y.period === '2026-08');
    return {
      all: thousand(
        Number(x?.favour ?? 0) -
          Number(x?.against ?? 0) +
          Number(x?.notNamed?.difference ?? 0)
      ),
      left: x?.notNamed?.left === undefined ? null : thousand(x.notNamed.left),
      differs: String(
        issues.find((i: Any) => i.code === 'FILED_DIFFERS')?.message ?? ''
      ),
    };
  };
  return { ...c, file, enter, said } as Any;
}

// Filed for August; entered between the two records, and is it on it; the
// change by a supplementary return; entered since.
type Case = [Month, number, number, boolean, number, number];
const OWES: Month = [130, 410, []];
const CREDIT: Month = [510, 410, []];
const CASES: Case[] = [
  [OWES, 245, 0, true, 5, 0],
  [OWES, 245, 0, true, 0, 50],
  // The supplementary return makes it worse, or is the only one that is off.
  [OWES, 245, 0, true, -5, 50],
  [OWES, 280, 0, true, 5, 0],
  // Only the credit is another one: nothing but the sale is missing.
  [CREDIT, -120, 0, true, 0, 50],
  [CREDIT, -80, 0, true, 0, 50],
  // A credit in the books, filed as tax to pay, and the other way round.
  [[430, 410, []], 20, 0, true, 0, 50],
  [[430, 450, []], -20, 0, true, 0, 50],
  // A sale, or a bill, entered between the two.
  [OWES, 295, 50, true, -5, 50],
  [CREDIT, -120, 50, false, 0, 50],
  [[430, 450, []], -20, -30, false, -5, 50],
];
for (const [august, filed, between, isOn, change, since] of CASES) {
  const books = august[1] - august[0];
  const name = `books ${books}, filed ${filed}, between ${between}${
    isOn ? '' : ' left out'
  }, then ${change}, since ${since}`;
  test(`issue 454: recorded after a return with [22] from the books: ${name}`, async (t) => {
    const c = await shop(august);
    const credit = up(-books);
    await c.file('2026-09', 100 - credit);
    if (between) await c.enter(between, BETWEEN);
    const first = filed + (isOn ? between : 0);
    await c.file('2026-08', first);
    await c.file('2026-10', 100);
    await c.update();
    if (change)
      await c.file('2026-08', first + change, { kind: 'supplementary' });
    if (since) await c.enter(since, NOW);
    const missing = books + between + since + credit - up(first + change);
    const { all, left } = await c.said('2026-11');
    t.equal(all, -missing, 'all of the tax that is missing');
    t.ok(left === null || left === -missing, 'and what is left says the same');
    t.end();
  });
}

test('issue 454: nothing entered since, and no further return: only its own page says it', async (t) => {
  const c = await shop(OWES);
  await c.file('2026-09', 100);
  await c.file('2026-08', 245);
  await c.file('2026-10', 100);
  await c.update();
  t.equal((await c.said('2026-11')).all, 0, 'not the later one');
  t.match((await c.said('2026-08')).differs, /35000\.00 less VAT/, 'its own');
  t.end();
});

const ONLY =
  /For ([\d.]+) of this, no tax is missing and none was paid too much/;
const SAME =
  /differs from the books by ([\d.]+) too\. If its \[22\] was ([\d.]+)/;
// Filed for August; what September's record is off by; a sale between the two;
// what of the difference is in the credit, and the [43] that it can be from.
type Credit = [Month, number, number, number, number | null, number?];
const CREDITS: Credit[] = [
  [OWES, 245, 0, 0, null],
  [CREDIT, -120, 0, 0, 20],
  [CREDIT, -80, 0, 0, 20],
  [[430, 410, []], 20, 0, 0, 20],
  [[430, 450, []], -20, 0, 0, 20],
  // September began with it: one difference, also beside one in the tax.
  [CREDIT, -120, -20, 0, 20, 120],
  [CREDIT, -80, 20, 0, 20, 80],
  [[430, 450, []], -20, -20, 0, 20, 20],
  // It is off by something else, or something was entered: nothing is said.
  [CREDIT, -120, -7, 0, null],
  [CREDIT, -120, 20, 0, null],
  [CREDIT, -120, 0, 50, null],
];
for (const [august, filed, off, between, part, from] of CREDITS) {
  const books = august[1] - august[0];
  test(`issue 454: in the credit only: books ${books}, filed ${filed}, the later return off by ${off}, between ${between}`, async (t) => {
    const c = await shop(august);
    await c.file('2026-09', 100 - up(-books) + off);
    if (between) await c.enter(between, BETWEEN);
    await c.file('2026-08', filed);
    await c.update();
    const { differs } = await c.said('2026-08');
    const only = ONLY.exec(differs);
    const same = SAME.exec(differs);
    t.equal(only ? thousand(only[1]) : null, from ? null : part, 'by itself');
    t.equal(same ? thousand(same[1]) : null, from ? part : null, 'the same');
    if (from) t.equal(thousand(same?.[2]), from, 'the credit it can be from');
    t.end();
  });
}

test('issue 454: recorded in the usual order: nothing of a credit is settled', async (t) => {
  const c = await shop(CREDIT);
  await c.file('2026-08', -120);
  await c.file('2026-09', -20);
  await c.update();
  const { differs } = await c.said('2026-08');
  t.ok(differs, 'it differs');
  t.notOk(ONLY.test(differs) || SAME.test(differs), 'no word on the credit');
  t.end();
});

test('issue 454: the owner gave the next return another [22] than the filed [43]: only what was entered is named', async (t) => {
  for (const [given, all] of [
    ['100000', -50],
    ['120000', -70],
  ] as [string, number][]) {
    const c = await shop(CREDIT);
    const owed = 100 - Number(given) / 1000;
    const dong = (x: number) => String(up(x) * 1000);
    await c.file('2026-09', owed, {
      carriedForwardIn: given,
      shown: { '40': dong(owed), '43': dong(-owed) },
    });
    await c.file('2026-08', -120);
    await c.file('2026-10', owed < 0 ? 80 : 100);
    await c.update();
    await c.enter(50, NOW);
    t.equal((await c.said('2026-11')).all, all, `[22] ${given}`);
  }
  t.end();
});

// The sales below 33311, what the owner says of each, and what was filed too
// much at first, then in all, and entered since.
type Said = ['old' | 'new', number[], string[], number, number | null, number];
const SAID: Said[] = [
  ['old', [20], ['own'], 30, 35, 0],
  ['old', [20], ['own'], 30, null, 50],
  ['old', [20], ['own'], -30, null, 50],
  ['old', [20], ['none'], 30, null, 50],
  ['new', [20], ['own'], 30, 35, 50],
  ['old', [20, 15], ['own', 'none'], 30, null, 50],
];
for (const [kind, below, places, first, last, since] of SAID)
  test(`issue 454: VAT below 33311, ${kind}, ${below.join(
    '+'
  )} said ${places.join('+')}: ${first}, ${
    last ?? '-'
  }, ${since}`, async (t) => {
    const c = await shop([130, 410, below], kind);
    const books = 280 + below.reduce((n, x) => n + x, 0);
    await c.file('2026-08', books + first);
    await c.file('2026-09', 100);
    await c.file('2026-10', 100);
    await c.update();
    if (last !== null)
      await c.file('2026-08', books + last, { kind: 'supplementary' });
    if (since) await c.enter(since, NOW);
    await c.say(places, '2026-08', '2026-08');
    const right = (last ?? first) - since;
    for (const page of ['2026-08', '2026-11'])
      t.equal((await c.said(page)).all, right, `all of it on ${page}`);
    t.end();
  });

test('issue 454: VAT below 33311, and the later return took another credit from the books: only the sale is missing', async (t) => {
  for (const filed of [-120, -80]) {
    const c = await shop([510, 410, [20]]);
    await c.file('2026-09', 0);
    await c.file('2026-08', filed);
    await c.file('2026-10', 100);
    await c.update();
    await c.say(['none'], '2026-08', '2026-08');
    for (const page of ['2026-08', '2026-11'])
      t.equal((await c.said(page)).all, -20, `[43] ${-filed}, on ${page}`);
  }
  t.end();
});

test('issue 454: a return between the two began with this [43]: its credit isn’t called settled', async (t) => {
  for (const filed of [-150, -50]) {
    const c = (await begin('old', {
      '2026-08': CREDIT,
      '2026-09': [100, 400, []],
      '2026-10': H(),
    })) as Any;
    const file = (month: string, owed: number) => c.record(month, net(owed));
    await file('2026-10', 100);
    await file('2026-08', filed);
    await file('2026-09', 300 + filed);
    await c.update();
    const { issues } = await at<Any>(NOW, () =>
      c.read('get_vat_return', { period: '2026-08' })
    );
    const differs = issues.find((i: Any) => i.code === 'FILED_DIFFERS');
    t.ok(differs, 'it differs');
    t.notOk(ONLY.test(differs.message), 'some of it is missing in tax');
  }
  t.end();
});

test('issue 454: the next return began with the [43] of a supplementary one recorded before it', async (t) => {
  const c = await shop([510, 270, []]);
  await c.file('2026-08', -540);
  await c.file('2026-08', -550, { kind: 'supplementary' });
  await c.file('2026-09', -450, {
    carriedForwardIn: '550000',
    shown: { '40': '0', '43': '450000' },
  });
  await c.file('2026-10', -350);
  await c.update();
  const { all, left } = await c.said('2026-11');
  t.equal(all, -310, 'all of the credit that was too high');
  t.equal(left, -310, 'and none of it went on as less');
  t.end();
});

test('issue 454: the later return took another credit from the books than this one shows: no amount is made up', async (t) => {
  const c = (await begin('old', {
    '2026-08': [130, 60, []],
    '2026-09': [100, 150, []],
    '2026-10': H(),
  })) as Any;
  const file = (month: string, owed: number, more?: Any) =>
    c.record(month, net(owed), more);
  // October takes 20 from the books. Then a sale of 70 for August.
  await file('2026-10', 80);
  await file('2026-08', -50);
  await at(BETWEEN, () => c.sale('2026-08-20', 0.7, 'Chính'));
  await file('2026-09', 300);
  await c.update();
  await file('2026-09', 260, { kind: 'supplementary' });
  const { issues } = await at<Any>(NOW, () =>
    c.read('get_vat_return', { period: '2026-11' })
  );
  const x = issues
    .find((i: Any) => i.code === 'FILED_LATER')
    ?.periods.find((y: Any) => y.period === '2026-09');
  t.notOk(x?.notNamed, 'nothing is said of what was off from the start');
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
