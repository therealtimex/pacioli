/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 444: the first VAT return was wrong for a reason that isn't in the
 * books, and the supplementary one may lack what was entered late. Whether it
 * does can't be told, so no amount is named that can be too small: the sales
 * and bills are named. In thousands; August has 280 to pay.
 */
import test from 'tape';
import { closeAll } from './vatCompany287';
import { begin } from './vatPart427';
import { at } from './vatReturnMoment';
import { vatFiledPage } from '../vat/setVatFiled';

type Any = any;
const NOW = '2026-12-28T05:00:00.000Z';
const thousand = (x: unknown) => Math.round(Number(x ?? 0)) / 1000;

interface Row {
  w: string;
  /** The first return: more or less than the books. */
  off: number;
  /** Entered late: a sale's VAT, or below zero a bill's. */
  late: number[];
  /** What the supplementary return has beyond 280. */
  then: number;
  /** Named after it: more to pay, or below zero less; `asks`: the papers. */
  says: number | 'asks';
}
const ROWS: Row[] = [
  {
    w: '30 too little, a sale of 40',
    off: -30,
    late: [40],
    then: 0,
    says: 'asks',
  },
  {
    w: '50 too little, a sale of 30',
    off: -50,
    late: [30],
    then: 0,
    says: 'asks',
  },
  {
    w: '40 too little, a sale of 40',
    off: -40,
    late: [40],
    then: 0,
    says: 'asks',
  },
  {
    w: '30 too much, a bill of 40',
    off: 30,
    late: [-40],
    then: 0,
    says: 'asks',
  },
  {
    w: '50 too much, a bill of 30',
    off: 50,
    late: [-30],
    then: 0,
    says: 'asks',
  },
  // Plain ones keep their figure.
  { w: '30 too much, a sale of 40', off: 30, late: [40], then: 0, says: 40 },
  {
    w: '30 too little, a bill of 40',
    off: -30,
    late: [-40],
    then: 0,
    says: -40,
  },
  { w: 'right at first, a sale of 40', off: 0, late: [40], then: 0, says: 40 },
  {
    w: 'right at first, a bill of 40',
    off: 0,
    late: [-40],
    then: 0,
    says: -40,
  },
  {
    w: 'a sale of 40, and it is on it',
    off: -30,
    late: [40],
    then: 40,
    says: 0,
  },
  {
    w: 'still 30 too little, nothing late',
    off: -30,
    late: [],
    then: -30,
    says: 0,
  },
  {
    w: 'a rounding of 0.4 stays, a sale of 40',
    off: -0.4,
    late: [40],
    then: -0.4,
    says: 40,
  },
  // The mistake is still there: the papers fit nothing else.
  {
    w: '7 too much, still, a bill of 50 left out',
    off: 7,
    late: [-50],
    then: 7,
    says: -50,
  },
  {
    w: '7 too little, still, a sale of 50 left out',
    off: -7,
    late: [50],
    then: -7,
    says: 50,
  },
  {
    w: '7 too little, still, a sale of 50 on it',
    off: -7,
    late: [50],
    then: 43,
    says: 0,
  },
  {
    w: '30 too little, two sales, one on it',
    off: -30,
    late: [40, 25],
    then: 25,
    says: 'asks',
  },
  {
    w: '30 too little, a sale of 40 and a bill of 15 left out',
    off: -30,
    late: [40, -15],
    then: 0,
    says: 'asks',
  },
];

const MONTHS = {
  '2026-08': [130, 410, []],
  '2026-09': [100, 200, []],
  '2026-10': [100, 200, []],
} as Any;

async function told(c: Any, by: string, month = '2026-08') {
  const tool = by === 'calendar' ? 'get_tax_calendar' : 'get_vat_return';
  const args =
    by === 'calendar'
      ? { asOf: '2026-12-28', horizon: '13weeks' }
      : { period: by };
  const { issues } = await at<Any>(NOW, () => c.read(tool, args));
  const of = (code: string) =>
    issues
      .find((x: Any) => x.code === code)
      ?.periods?.find((x: Any) => x.period === month);
  const amount = of('FILED_LATER');
  return {
    amount: thousand(amount?.against) - thousand(amount?.favour),
    maybe: of('SALES_VAT_MAYBE_NOT_FILED'),
    higher: issues.find((x: Any) => x.code === 'FILED_HIGHER'),
    words: issues.map((x: Any) => String(x.message)).join(' '),
  };
}

/** A sale of August, or below zero a bill, by its VAT; its name. */
async function enter(c: Any, vat: number, day = '2026-08-20'): Promise<string> {
  const type = vat < 0 ? 'PurchaseInvoice' : 'SalesInvoice';
  const all = async () =>
    ((await c.fyo.db.getAllRaw(type, { fields: ['name'] })) as Any[]).map((x) =>
      String(x.name)
    );
  const before = await all();
  await at<Any>(NOW, () =>
    vat < 0 ? c.bill(day, -vat / 100) : c.sale(day, vat / 100, 'Chính')
  );
  const [name] = (await all()).filter((x) => !before.includes(x));
  return name;
}

for (const { w, off, late, then, says } of ROWS)
  test(w, async (t) => {
    const c = (await begin('old', MONTHS)) as Any;
    await c.record('2026-08', [280 + off, 0]);
    await c.record('2026-09', [100, 0]);
    await c.record('2026-10', [100, 0]);
    await c.update();
    const names: string[] = [];
    for (const vat of late) names.push(await enter(c, vat));
    await c.record('2026-08', [280 + then, 0], { kind: 'supplementary' });
    for (const by of ['2026-08', '2026-11', 'calendar']) {
      const { amount, maybe, words } = await told(c, by);
      if (by !== 'calendar')
        t.equal(amount, says === 'asks' ? 0 : says, `${by}: the amount`);
      t.equal(maybe?.why, says === 'asks' ? 'late' : undefined, `${by}: asks`);
      if (says !== 'asks') continue;
      t.deepEqual(
        [...maybe.documents].sort(),
        [...names].sort(),
        `${by}: names them`
      );
      t.ok(words.includes(names[0]), `${by}: in words`);
    }
    if (says !== 'asks') return;
    // The advice followed: it ends.
    const all = 280 + late.reduce((a, b) => a + b, 0);
    await c.record('2026-08', [all, 0], { kind: 'supplementary' });
    for (const by of ['2026-08', '2026-11', 'calendar']) {
      const { amount, maybe } = await told(c, by);
      t.equal(maybe, undefined, `${by}: it ends`);
      if (by !== 'calendar') t.equal(amount, 0, `${by}: nothing is left`);
    }
  });

// On credit [43] goes on: what the correction changed there keeps its amount.
test('a credit, 30 too little, and a sale of 40 left out', async (t) => {
  const c = (await begin('old', {
    ...MONTHS,
    '2026-08': [710, 410, []],
  })) as Any;
  await c.record('2026-08', [0, 330]);
  await c.record('2026-09', [0, 230]);
  await c.record('2026-10', [0, 130]);
  await c.update();
  await at<Any>(NOW, () => c.sale('2026-08-20', 0.4, 'Chính'));
  await c.record('2026-08', [0, 300], { kind: 'supplementary' });
  const { amount, maybe } = await told(c, '2026-11');
  t.equal(amount, 30, 'the credit of the first one was 30 too high');
  t.equal(maybe?.why, 'late', 'and the sale is named');
  // 300 filed, 260 in the books; the 30 have their own notice.
  t.equal(thousand(maybe?.left), 40, 'the return has 40 more credit');
  const { words } = await told(c, '2026-08');
  t.match(words, /has 40[.,]?000(\.00)? more credit than the books/);
});

test('by quarter', async (t) => {
  const c = (await begin('old', MONTHS, {
    taxFilingFrequency: { stretches: [{ from: '2026-07', months: 3 }] },
  })) as Any;
  await c.record('2026-Q3', [380 - 30, 0]);
  await c.update();
  await at<Any>(NOW, () => c.sale('2026-08-20', 0.4, 'Chính'));
  await c.record('2026-Q3', [380, 0], { kind: 'supplementary' });
  for (const by of ['2026-Q3', '2026-Q4', 'calendar'])
    t.equal((await told(c, by, '2026-Q3')).maybe?.why, 'late', by);
  t.equal((await told(c, '2026-Q4', '2026-Q3')).amount, 0, 'no amount');
});

/** The first return 30 too much, then a bill of 40 that may be missing. */
async function billLate(vats = [-40]) {
  const c = (await begin('old', MONTHS)) as Any;
  await c.record('2026-08', [310, 0]);
  await c.record('2026-09', [100, 0]);
  await c.record('2026-10', [100, 0]);
  await c.update();
  const [bill] = await enterAll(c, vats);
  await c.record('2026-08', [280, 0], { kind: 'supplementary' });
  return { c, bill };
}
const enterAll = async (c: Any, vats: number[]) => {
  const names: string[] = [];
  for (const [k, vat] of vats.entries())
    names.push(await enter(c, vat, `2026-08-2${k}`));
  return names;
};
const lastBill = async (c: Any) =>
  ((await c.fyo.db.getAllRaw('PurchaseInvoice', { fields: ['name'] })) as Any[])
    .map((x) => String(x.name))
    .sort()
    .pop() as string;
/** A credit or debit note on it, on all of it or a part. */
const credit = (c: Any, type: string, name: string, part = 1) =>
  at<Any>(NOW, async () => {
    const doc = await c.fyo.doc.getDoc(type, name);
    const back = await doc.getReturnDoc();
    await back.set('returnReason', 'Returned');
    await back.set('date', new Date('2026-08-21T05:00:00.000Z'));
    for (const row of back.items)
      await row.set('quantity', row.quantity * part);
    await back.sync();
    await back.submit();
    return String(back.name);
  });
const on38 = (vat: number) => {
  const credit = String((385 + vat) * 1000);
  const figures = { '40': '0', '43': credit, '37': '0' };
  return {
    figures: { ...figures, '38': String(vat * 1000) },
    shown: { '40': '0', '43': credit },
  };
};
/** November with just what Pacioli named for August in [37] or [38]. */
const asNamed = (vat: number) => {
  const size = String(Math.abs(vat) * 1000);
  const net = -385 + vat;
  const lines = { '40': '0', '43': String(-net * 1000) };
  const [in37, in38] = vat > 0 ? [size, '0'] : ['0', size];
  return { figures: { ...lines, '37': in37, '38': in38 }, shown: lines };
};
/** What the owner says November's [38] was for. */
async function said(c: Any, of: string, period: string, vat = 40) {
  const page = (await at(NOW, () => vatFiledPage(c.fyo, '2026-11'))) as Any;
  const part = { of, period, way: 'favour', vat: String(vat * 1000) };
  return {
    ...{ period: '2026-11', record: page.record.record },
    answers: { '38': [part] },
  };
}
const cancel = (c: Any, type: string, name: string) =>
  at(NOW, async () => {
    const doc = await c.fyo.doc.getDoc(type, name);
    await doc.cancel();
  });

test('a later return has the bill in [38]: no more named', async (t) => {
  const { c, bill } = await billLate();
  t.equal((await told(c, '2026-12')).maybe?.why, 'late');
  await c.record('2026-11', [0, 0], on38(40));
  const asked = await told(c, '2026-12');
  t.equal(asked.maybe, undefined, 'it can be there: that is asked instead');
  t.equal(asked.amount, 0, 'and no rest of it is named');
  // Said to be for something else: then the bill can still be missing.
  await c.answer(await said(c, 'else', ''));
  const other = await told(c, '2026-12');
  t.equal(other.maybe?.why, 'late', 'for something else: named again');
  t.equal(other.amount, 0, 'without an amount');
  // The bill by its name, with all of its VAT.
  await c.answer(await said(c, `PurchaseInvoice/${bill}`, '2026-08'));
  for (const by of ['2026-08', '2026-12', 'calendar']) {
    const { amount, maybe, higher } = await told(c, by);
    t.equal(maybe, undefined, `${by}: said to be there`);
    if (by === 'calendar') continue;
    t.equal(amount, 0, `${by}: nothing is left`);
    t.equal(higher, undefined, `${by}: nor is that [38] too high`);
  }
  // Cancelled after that, its VAT was deducted for nothing.
  await cancel(c, 'PurchaseInvoice', bill);
  const gone = await told(c, '2026-12');
  t.equal(gone.amount, 0, 'cancelled: no amount for a paper');
  t.equal(thousand(gone.maybe?.left), 40, 'the month has 40 more to pay');
});

test('a part of the bill in [38]: the rest is still asked', async (t) => {
  const { c, bill } = await billLate();
  await c.record('2026-11', [0, 0], on38(15));
  await c.answer(await said(c, `PurchaseInvoice/${bill}`, '2026-08', 15));
  const { amount, maybe } = await told(c, '2026-12');
  t.equal(maybe?.why, 'late');
  t.equal(amount, 0);
});

/** The same papers, cancelled or credited once the return was corrected. */
for (const [w, late, off] of [
  ['sale', 40, -30],
  ['bill', -40, 30],
] as const)
  for (const how of ['cancelled', 'credited'])
    test(`the ${w} that is named is ${how}`, async (t) => {
      const c = (await begin('old', MONTHS)) as Any;
      await c.record('2026-08', [280 + off, 0]);
      await c.record('2026-09', [100, 0]);
      await c.record('2026-10', [100, 0]);
      await c.update();
      const type = late > 0 ? 'SalesInvoice' : 'PurchaseInvoice';
      const name = await enter(c, late);
      await c.record('2026-08', [280, 0], { kind: 'supplementary' });
      let note = '';
      if (how === 'cancelled') await cancel(c, type, name);
      else note = await credit(c, type, name);
      // Another one that comes later can be the same again: named as well.
      const plain = async (when: string) => {
        for (const by of ['2026-08', '2026-11', 'calendar']) {
          const { amount, maybe } = await told(c, by);
          t.equal(maybe?.why, 'late', `${when}, ${by}: still named`);
          t.ok(maybe?.documents.includes(name), `${when}, ${by}: it`);
          if (note) t.ok(maybe?.documents.includes(note), `${by}: its note`);
          if (by !== 'calendar') t.equal(amount, 0, `${when}, ${by}`);
        }
      };
      await plain('then');
      const more = await enter(c, 25, '2026-08-22');
      await plain('and a sale of 25');
      const { maybe } = await told(c, '2026-11');
      t.ok(maybe?.documents.includes(more), 'the new one too');
    });

test('the sale that is named is entered again', async (t) => {
  const c = (await begin('old', MONTHS)) as Any;
  await c.record('2026-08', [250, 0]);
  await c.record('2026-09', [100, 0]);
  await c.record('2026-10', [100, 0]);
  await c.update();
  const old = await enter(c, 40);
  await c.record('2026-08', [280, 0], { kind: 'supplementary' });
  await cancel(c, 'SalesInvoice', old);
  const again = await enter(c, 25);
  for (const by of ['2026-08', '2026-11', 'calendar']) {
    const { amount, maybe } = await told(c, by);
    t.ok(maybe?.documents.includes(again), `${by}: by its new name`);
    if (by !== 'calendar') t.equal(amount, 0, `${by}: no amount`);
  }
});

// Entered again with less VAT, or credited in part: 30 is all of it now.
for (const how of ['entered again at 30', 'with a debit note of 10'])
  test(`the bill of 40, ${how}, and 30 in [38]`, async (t) => {
    const { c, bill } = await billLate();
    let name = bill;
    if (how.startsWith('entered')) {
      await cancel(c, 'PurchaseInvoice', bill);
      name = await enter(c, -30);
    } else await credit(c, 'PurchaseInvoice', bill, 0.25);
    t.equal((await told(c, '2026-12')).maybe?.why, 'late', 'first it is named');
    const { words } = await told(c, '2026-08');
    t.notOk(
      words.includes('with the same VAT'),
      'and nothing says it is known'
    );
    await c.record('2026-11', [0, 0], on38(30));
    const open = await told(c, '2026-12');
    t.equal(open.maybe, undefined, 'the question about [38] comes instead');
    t.match(String(open.higher?.message), /Say on the VAT return page what/);
    await c.answer(await said(c, `PurchaseInvoice/${name}`, '2026-08', 30));
    for (const by of ['2026-08', '2026-12', 'calendar']) {
      const { amount, maybe, higher } = await told(c, by);
      // Whether the return has the bill of 40 still isn't known.
      t.equal(maybe?.why, 'late', `${by}: the papers`);
      t.equal(Number(maybe?.left), 0, `${by}: and the tax adds up`);
      const its = (await told(c, by)).words;
      t.ok(its.includes('If they all fit, there is nothing to file'), by);
      t.notOk(
        its.includes('This notice ends when a further'),
        `${by}: no more`
      );
      if (by === 'calendar') continue;
      t.equal(amount, 0, `${by}: nothing is left`);
      t.equal(higher, undefined, `${by}: nothing is too high`);
    }
  });

test('one bill is in [38], the other one is cancelled', async (t) => {
  const { c, bill } = await billLate([-40, -20]);
  const other = await lastBill(c);
  await cancel(c, 'PurchaseInvoice', other);
  await c.record('2026-11', [0, 0], on38(40));
  await c.answer(await said(c, `PurchaseInvoice/${bill}`, '2026-08'));
  const { amount, maybe } = await told(c, '2026-12');
  t.equal(maybe?.why, 'late', 'the return can still have the other one');
  t.equal(amount, 0);
});

/**
 * A supplementary return still has the mistake, so what is late has an amount.
 * November has just that, and counts without a question. Then the mistake is
 * corrected: nothing is left, and nothing is too high.
 */
interface Chain {
  w: string;
  off: number;
  late: number[];
  /** Of these, what the first supplementary return had already. */
  had?: number;
  /** Then, once the mistake is corrected. */
  after?: 'cancelled' | 'credited' | 'cancelled first';
  /** The difference that is left at the end, where papers are named. */
  left?: number;
}
const CHAINS: Chain[] = [
  ...[7, 30, 50].flatMap((x) => [
    { w: `${x} too little, a sale of 40`, off: -x, late: [40] },
    { w: `${x} too much, a bill of 40`, off: x, late: [-40] },
  ]),
  { w: 'a sale of 40 and a bill of 15', off: -30, late: [40, -15] },
  { w: 'a bill of 40 and a sale of 15', off: 30, late: [-40, 15] },
  { w: 'two sales, one on it', off: -30, late: [40, 25], had: 25 },
  { w: 'two the same, one on it', off: -30, late: [40, 40], had: 40 },
  // Either can be the one that was on it: no amount, and both are named.
  {
    w: 'two the same, one cancelled',
    ...{ off: -30, late: [40, 40], had: 40, after: 'cancelled' as const },
    left: -40,
  },
  ...(['cancelled', 'credited', 'cancelled first'] as const).flatMap(
    (after) => [
      { w: `a sale, ${after}`, off: -30, late: [40], after, left: -40 },
      { w: `a bill, ${after}`, off: 30, late: [-40], after, left: 40 },
    ]
  ),
  {
    w: 'a sale of 40, cancelled, and a bill of 15',
    ...{ off: -30, late: [40, -15], after: 'cancelled' as const, left: -40 },
  },
];
for (const { w, off, late, had = 0, after, left } of CHAINS)
  test(`filed as named, then corrected: ${w}`, async (t) => {
    const c = (await begin('old', MONTHS)) as Any;
    await c.record('2026-08', [280 + off, 0]);
    await c.record('2026-09', [100, 0]);
    await c.record('2026-10', [100, 0]);
    await c.update();
    const names = await enterAll(c, late);
    await c.record('2026-08', [280 + off + had, 0], { kind: 'supplementary' });
    const named = late.reduce((a, b) => a + b, 0) - had;
    t.equal((await told(c, '2026-08')).amount, named, 'it is named');
    await c.record('2026-11', [0, Math.max(named, 0)], asNamed(named));
    t.equal((await told(c, '2026-12')).amount, 0, 'filed: nothing is left');
    const type = late[0] > 0 ? 'SalesInvoice' : 'PurchaseInvoice';
    if (after === 'cancelled first') await cancel(c, type, names[0]);
    await c.record('2026-08', [280 + had, 0], { kind: 'supplementary' });
    if (after === 'cancelled') await cancel(c, type, names[0]);
    if (after === 'credited') await credit(c, type, names[0]);
    for (const by of ['2026-08', '2026-12', 'calendar']) {
      const { amount, maybe } = await told(c, by);
      // Cancelled first, the last return agrees with the books of then.
      const isPlain = after === 'cancelled first';
      const named = isPlain ? undefined : left;
      t.equal(maybe?.why, named ? 'late' : undefined, `${by}: asks`);
      t.equal(maybe && thousand(maybe.left), named, `${by}: what is left`);
      if (by !== 'calendar')
        t.equal(amount, isPlain ? left : 0, `${by}: the amount`);
    }
  });

// 74ded1b8's V1 and V2: no difference stands above, so none is spoken of.
test('the tax adds up, beside an amount below 33311 and another [22]', async (t) => {
  const month = async (c: Any, last: number) => {
    await enter(c, 40);
    const gone = await enter(c, 25);
    await c.record('2026-08', [last, 0], { kind: 'supplementary' });
    await c.say([last === 340 ? 'none' : 'own'], '2026-08', '2026-08');
    await cancel(c, 'SalesInvoice', gone);
  };
  const below = (await begin('old', {
    ...MONTHS,
    '2026-08': [130, 410, [20]],
  })) as Any;
  await below.record('2026-08', [250, 0]);
  await below.record('2026-09', [100, 0]);
  await below.record('2026-10', [100, 0]);
  await below.update();
  await month(below, 340);
  const other22 = (await begin('old', {
    '2026-07': [730, 410, [40]],
    '2026-08': [130, 900, [20]],
  } as Any)) as Any;
  await other22.record('2026-08', [420, 0]);
  await other22.update();
  await other22.record('2026-07', [0, 280]);
  await other22.say22('2026-08', 'shown');
  await month(other22, 510);
  for (const [c, says] of [
    [
      below,
      /33311 is named with its own amount as well\. The VAT to pay by the books has that amount already/,
    ],
    [
      other22,
      /different figure in \[22\][^.]*, and only without that is the VAT to pay the same/,
    ],
  ] as const) {
    const { maybe, words } = await told(c, '2026-11');
    t.equal(Number(maybe?.left), 0, 'the control: it adds up');
    t.match(words, says);
    t.notOk(words.includes('difference above'), 'there is none above');
  }
});

/**
 * The supplementary return has the late document, and puts just as much of the
 * first mistake right: the figures are those of one without it. So the amount
 * of the document goes the other way, and the total has to come first.
 */
for (const { w, off, late, then, first, isAfter } of [
  { w: 'a bill of 20', off: -30, late: -20, then: -30, first: true },
  { w: 'a sale of 20', off: 30, late: 20, then: 30, first: true },
  { w: 'a sale of 40', off: 50, late: 40, then: 50, first: true },
  { w: 'a bill of 40', off: -50, late: -40, then: -50, first: true },
  // The control: the document goes the same way as the total.
  { w: 'the same way', off: -30, late: 20, then: -30, first: false },
  // 9097690a's: what the last return still has isn't what the first was off
  // by. The document comes after both returns.
  {
    w: 'a bill of 5, partly corrected',
    off: -50,
    late: -5,
    then: -10,
    first: true,
    isAfter: true,
  },
  {
    w: 'a sale of 20, partly corrected',
    off: 30,
    late: 20,
    then: 25,
    first: true,
    isAfter: true,
  },
] as {
  w: string;
  off: number;
  late: number;
  then: number;
  first: boolean;
  isAfter?: boolean;
}[])
  for (const byQuarter of [false, true])
    test(`total first: ${w}${byQuarter ? ', by quarter' : ''}`, async (t) => {
      const c = (await (byQuarter
        ? begin('old', MONTHS, {
            taxFilingFrequency: { stretches: [{ from: '2026-07', months: 3 }] },
          } as Any)
        : begin('old', MONTHS))) as Any;
      const [period, base] = byQuarter ? ['2026-Q3', 380] : ['2026-08', 280];
      await c.record(period, [base + off, 0]);
      if (!byQuarter)
        for (const p of ['2026-09', '2026-10']) await c.record(p, [100, 0]);
      await c.update();
      if (!isAfter) await enter(c, late);
      await c.record(period, [base + then, 0], { kind: 'supplementary' });
      if (isAfter) await enter(c, late);
      // By hand: the books, less what was filed last.
      const more = base + late - (base + then);
      const later = byQuarter ? '2026-Q4' : '2026-11';
      for (const by of [period, later, 'calendar']) {
        const tool = by === 'calendar' ? 'get_tax_calendar' : 'get_vat_return';
        const args =
          by === 'calendar'
            ? { asOf: '2026-12-28', horizon: '13weeks' }
            : { period: by };
        const answer = await at<Any>(NOW, () => c.read(tool, args));
        const words = JSON.stringify(answer);
        const total = more
          ? `Today’s books show ${Math.abs(more)}000.00 ${
              more > 0 ? 'more' : 'less'
            } VAT payable for ${period} than you declared.`
          : `The total VAT declared for ${period} matches today’s books.`;
        const has = words.indexOf(total);
        const part = words.indexOf(`Entered after the return for ${period}`);
        t.ok(part > 0, `${by}: the document’s amount is there`);
        t.equal(has > 0 && has < part, first, `${by}: the total before it`);
        t.equal(/Counting it/.test(words), !first, `${by}: and only once`);
        t.equal(/Not in the amounts here/.test(words), !first, `${by}: beside`);
        // The return may have the document: then some of it is put right.
        t.equal(/the one filed last still has that/.test(words), !first, by);
        t.equal(
          /may already have corrected part of that difference/.test(words),
          first,
          by
        );
        const [, had] =
          words.match(
            /first return for \S+ already had at least (\d+)000\.00/
          ) ?? [];
        t.equal(!!had, first, `${by}: what the first return was off by`);
        if (had)
          t.ok(Number(had) <= Math.abs(off), `${by}: no more than it was`);
        t.equal(
          words.includes(`with the returns you filed for ${period}. Show your`),
          first,
          `${by}: of which period`
        );
        if (by === 'calendar') continue;
        const its = answer.issues.find((x: Any) => x.code === 'FILED_LATER');
        const month = its.periods.find((x: Any) => x.period === period);
        t.equal(thousand(month.notNamed.left), -more, `${by}: the figure`);
        t.equal(
          thousand(month.against) - thousand(month.favour),
          late,
          `${by}: no amount changes`
        );
        const start = [
          /^Today’s books show/,
          /^Theo sổ sách hôm nay, tổng số/,
          /^Według ksiąg na dziś/,
        ];
        const { say } = its;
        ['en', 'vi', 'pl'].forEach((l, k) =>
          t.equal(start[k].test(say[0].words[l]), first, `${by}: ${l}`)
        );
      }
      await closeAll();
      t.end();
    });

test('total first, and the owner said what the return is without', async (t) => {
  const c = (await begin('old', {
    ...MONTHS,
    '2026-08': [130, 410, [20]],
  })) as Any;
  await c.record('2026-08', [330, 0]);
  for (const p of ['2026-09', '2026-10']) await c.record(p, [100, 0]);
  await c.update();
  await c.say(['none'], '2026-08', '2026-08');
  const { words } = await told(c, '2026-08');
  // By hand: 300 by the books, and 330 filed.
  t.match(words, /Today’s books show 30000\.00 less VAT payable for 2026-08/);
  t.match(words, /on a supplementary return/, 'what is missing is to be filed');
  t.doesNotMatch(words, /by itself/, 'and nothing forbids it');
  t.doesNotMatch(words, /may already reflect/, 'as it isn’t on that return');
  await closeAll();
  t.end();
});

test('the document makes up for all of the mistake: nothing is said', async (t) => {
  const c = (await begin('old', MONTHS)) as Any;
  await c.record('2026-08', [310, 0]);
  for (const p of ['2026-09', '2026-10']) await c.record(p, [100, 0]);
  await c.update();
  await enter(c, 30);
  await c.record('2026-08', [310, 0], { kind: 'supplementary' });
  for (const by of ['2026-08', '2026-11']) {
    const { amount, words } = await told(c, by);
    t.equal(amount, 0, `${by}: no amount`);
    t.doesNotMatch(words, /Today’s books|today’s books|Entered after/, by);
  }
  await closeAll();
  t.end();
});

test('close', closeAll);
