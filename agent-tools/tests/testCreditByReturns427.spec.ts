/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 427: [22] from an earlier record on, over returns that aren't recorded:
 * only while no correction is to come, and which return is asked for else.
 * Worked out by hand from form 01/GTGT; amounts in thousands. Synthetic.
 */
import test from 'tape';
import { company } from './below33311Company427';
import { vatFiledPage } from '../vat/setVatFiled';
import { file } from './vatFiled403';
import { Any, closeAll } from './vatCompany287';
import { at, belowAt, unpaidAt } from './vatReturnMoment';

type Month = [bills: number, main: number, below: number, note?: number];
/** By month: [40], [43], [37], [38] as filed. */
type Filed = Record<string, [number, number, number?, number?]>;
const thousand = (x: unknown) => (x === null ? null : Number(x) / 1000);
const KEY: Record<string, string> = {
  ...{ sep: '2026-09', oct: '2026-10', nov: '2026-11' },
  ...{ dec: '2026-12', jan: '2027-01' },
};
const AFTER: Record<string, Month> = {
  nov: [505, 120, 0],
  dec: [300, 180, 0],
};

/** [22] as filed, of a return whose one before isn't recorded. */
const IN_22 = 230_000;
const dong = (n: number) => String(Math.round(Math.max(n, 0)));

async function books(
  months: Record<string, Month>,
  filed: Filed,
  /** As filed, also where it isn't recorded: for its [22] where asked for. */
  all: Record<string, number[]> = {},
  into22: number[] = []
) {
  const c = (await company()) as Any;
  await at('2026-11-25T03:00:00.000Z', async () => {
    for (const [m, [bills, main, below, note]] of Object.entries({
      ...AFTER,
      ...months,
    })) {
      const day = (d: string) => `${KEY[m]}-${d}`;
      if (bills) await c.bill(day('05'), bills / 100);
      if (main) await c.sale(day('06'), main / 100, 'Chính');
      if (below) await c.sale(day('07'), below / 100, 'Dưới');
      if (note) await c.sale(day('08'), note / 100, 'Dưới');
    }
  });
  await c.update();
  await belowAt(c.fyo, '2026-11-26T03:00:00.000Z');
  // Issue 435's rule from the start: it has questions of its own else.
  await unpaidAt(c.fyo, '2026-08-01T03:00:00.000Z');
  const record = async (m: string, f: Filed[string], more = {}) => {
    const [v40, v43, v37 = 0, v38 = 0] = f.map((x) => (x ?? 0) / 1000);
    const lines = { '40': v40, '43': v43, '37': v37, '38': v38 };
    // As the page: it asks for [22] where nothing before is recorded.
    const { now } = (await vatFiledPage(c.fyo, KEY[m])) as Any;
    const by22 = { ...more } as Any;
    if (now.asks22) {
      const in22 = all[m] ? into22[NAMES.indexOf(m)] * 1000 : IN_22;
      const net = Number(now.net) - in22 + (v37 - v38) * 1e6;
      by22.carriedForwardIn = String(in22);
      by22.shown = { '40': dong(net), '43': dong(-net) };
    }
    const out = (await file(c, KEY[m], lines, by22)) as Any;
    if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  };
  await at('2027-01-25T03:00:00.000Z', async () => {
    for (const [m, f] of Object.entries(filed)) await record(m, f);
  });
  /** [22], or which return is asked for and how many more. */
  const into = async (m: string) => {
    const r = await c.read('get_vat_return', { period: KEY[m] });
    const v = r.indicators.find((i: Any) => i.id === '22').value;
    if (v !== null) return thousand(v);
    const { period, more } = r.notFilled.find((n: Any) => n.below33311);
    return more === undefined ? period : `${period} +${more}`;
  };
  const left = async (m: string, of = 'oct') => {
    const r = await c.read('get_vat_return', { period: KEY[m] });
    const its = r.issues
      .find((i: Any) => i.code === 'FILED_LATER')
      ?.periods.find((x: Any) => x.period === KEY[of])?.below33311;
    return its
      ? [its.toPay, its.in37, its.lessToPay ?? 0, its.in38 ?? 0].map(thousand)
      : null;
  };
  return { ...c, record, into, left };
}

const A: Month = [730, 410, 90];
const B: Month = [460, 410, 90];
const C: Month = [130, 410, 90];
/** More taken off by credit notes than sold. */
const H: Month = [100, 200, -150];
const SEP = { sep: A, oct: [205, 150, 60] as Month };

const ROWS: [
  string,
  Record<string, Month>,
  Filed,
  Record<string, number | string>,
  /** Named in January: to pay, [37]; too much to pay, [38]. */
  (number[] | null)?
][] = [
  ['A: nothing', { oct: A }, {}, { nov: '2026-10 +0', jan: '2026-10 +0' }],
  ['A: with', { oct: A }, { oct: [0, 230] }, { dec: 615, jan: 735 }, null],
  [
    'A: without',
    { oct: A },
    { oct: [0, 320] },
    { nov: 320, dec: '2026-11', jan: '2026-12' },
    [0, 90, 0, 0],
  ],
  [
    'A: without, [37] 90',
    { oct: A },
    { oct: [0, 320], nov: [0, 615, 90] },
    { dec: 615, jan: 735 },
    null,
  ],
  [
    'A: without, [37] 40',
    { oct: A },
    { oct: [0, 320], nov: [0, 665, 40] },
    { dec: 665, jan: '2026-12' },
  ],
  [
    'A: without, [37] 100',
    { oct: A },
    { oct: [0, 320], nov: [0, 605, 100] },
    { dec: 605, jan: '2026-12' },
  ],
  [
    'A: a part, [37] 50',
    { oct: A },
    { oct: [0, 280], nov: [0, 615, 50] },
    { dec: 615, jan: 735 },
  ],
  ['A: only November', { oct: A }, { nov: [0, 615] }, { jan: '2026-10 +0' }],
  [
    'B: without, [37] 50',
    { oct: B },
    { oct: [0, 50], nov: [0, 385, 50] },
    { dec: 385, jan: 505 },
    [40, 0, 0, 0],
  ],
  [
    'B: without, all of it in [37]',
    { oct: B },
    { oct: [0, 50], nov: [0, 345, 90] },
    { dec: 345, jan: '2026-12' },
  ],
  [
    'C: without, nothing for [37]',
    { oct: C },
    { oct: [280, 0], nov: [0, 385] },
    { dec: 385, jan: 505 },
    [90, 0, 0, 0],
  ],
  [
    // Of the same amount, but for something of before the mistake.
    'September’s [37] isn’t for October',
    SEP,
    { sep: [0, 170, 60], oct: [0, 225] },
    { nov: 225, dec: '2026-11', jan: '2026-12' },
  ],
  ['H: with', { oct: H }, { oct: [0, 50] }, { dec: 435, jan: 555 }, null],
  [
    'H: without',
    { oct: H },
    { oct: [100, 0] },
    { nov: 0, dec: '2026-11' },
    [0, 0, 100, 50],
  ],
  [
    'H: without, [38] 50',
    { oct: H },
    { oct: [100, 0], nov: [0, 435, 0, 50] },
    { dec: 435, jan: 555 },
    [0, 0, 100, 0],
  ],
  [
    'H: without, all of it in [38]',
    { oct: H },
    { oct: [100, 0], nov: [0, 535, 0, 150] },
    { dec: 535, jan: '2026-12' },
  ],
  [
    'two: nothing',
    SEP,
    {},
    { oct: '2026-09 +0', nov: '2026-09 +1', jan: '2026-09 +1' },
  ],
  ['two: September', SEP, { sep: [0, 230] }, { oct: 230, dec: '2026-10 +0' }],
  ['two: October', SEP, { oct: [0, 225] }, { nov: 225, dec: '2026-09 +0' }],
  ['two: both', SEP, { sep: [0, 230], oct: [0, 225] }, { dec: 610, jan: 730 }],
  [
    // October agrees with its own [22], and September's 90 are to come.
    'two: only October has it',
    SEP,
    { sep: [0, 320], oct: [0, 315] },
    { nov: 315, dec: '2026-11' },
  ],
  [
    'two: neither, in two parts',
    SEP,
    { sep: [0, 320], oct: [0, 375], nov: [0, 670, 90], dec: [0, 730, 60] },
    { jan: 730 },
  ],
];

for (const [what, months, filed, want, named] of ROWS)
  test(what, async (t) => {
    const c = await books(months, filed);
    for (const [m, w] of Object.entries(want))
      t.equal(await c.into(m), w, `[22] of ${KEY[m]}`);
    if (named !== undefined)
      t.deepEqual(await c.left('jan'), named, 'what is still to correct');
    t.end();
  });

test('a sale cancelled, or entered late, after the record', async (t) => {
  const c = await books({ oct: A }, { oct: [0, 230] });
  t.equal(await c.into('dec'), 615);
  await at('2027-01-26T03:00:00.000Z', () =>
    c.sale('2026-10-31', 0.45, 'Dưới')
  );
  t.equal(await c.into('dec'), '2026-11', 'late: [37] is to come');
  await at('2027-01-27T03:00:00.000Z', () => c.record('nov', [0, 570, 45]));
  t.deepEqual([await c.into('dec'), await c.into('jan')], [570, 690], 'there');
  t.end();
});

/**
 * Random companies: each return is filed by the form, the old ones with this
 * VAT or without it, and what was wrong goes into [37] or [38] of a later one,
 * or into none yet. Some are recorded. A [22] that is shown has to be the [43]
 * that was filed; none at all is no fault, and is counted.
 */
const BOOKS = Number(process.env.BOOKS ?? 6);
const SEED = Number(process.env.SEED ?? 1);
const NAMES = ['sep', 'oct', 'nov', 'dec', 'jan'];
const above = (n: number) => Math.max(n, 0);

function random(seed: number) {
  let x = seed;
  return () => {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
    return x / 2147483648;
  };
}

test('random companies: never a wrong one', async (t) => {
  const count = { shown: 0, right: 0, asked: 0, made: 0 };
  for (let seed = SEED; seed < SEED + BOOKS; seed++) {
    const next = random(seed * 7919);
    for (let i = 0; i < 5; i++) next();
    const ten = (most: number) => Math.floor((next() * most) / 10) * 10;
    const months: Record<string, Month> = {};
    const filed: Filed = {};
    const all: Record<string, number[]> = {};
    /** For [37], or below zero for [38]: found since the update. */
    let open = 0;
    let credit = 0;
    const before: number[] = [];
    const story: string[] = [];
    for (const [i, m] of NAMES.entries()) {
      const isOld = i < 2;
      const below =
        i < 3 && next() < 0.7 ? ten(200) * (next() < 0.2 ? -1 : 1) : 0;
      months[m] = [ten(900), ten(700), below];
      const [bills, main] = months[m];
      const isWith = !isOld || next() < 0.5;
      before.push(credit);
      const correct = !isOld && next() < 0.4 ? open : 0;
      const net = main + (isWith ? below : 0) - bills - credit + correct;
      open -= correct;
      // By how much this return's credit is another one than with this VAT.
      if (!isWith)
        open += above(-net) - above(-(main + below - bills - credit));
      all[m] = [above(net), above(-net), above(correct), above(-correct)];
      if (m !== 'jan' && next() < 0.6) filed[m] = all[m] as Filed[string];
      story.push(
        `${m} ${months[m].join('/')} ${isWith ? 'with' : 'without'} ${String(
          all[m]
        )}${filed[m] ? ' recorded' : ''}`
      );
      credit = above(-net);
    }
    const c = await books(months, filed, all, before);
    const wrong: string[] = [];
    for (const [i, m] of NAMES.entries()) {
      const v = await c.into(m);
      if (typeof v === 'string') count.asked++;
      else {
        count.shown++;
        const isBefore = i > 0 && filed[NAMES[i - 1]];
        if (i > 0 && !isBefore) count.made++;
        // What an unrecorded return was corrected by, nobody can know: but
        // then a correction was to come, and there is no figure.
        if (v === before[i]) count.right++;
        else wrong.push(`${m}: ${v}, filed ${before[i]}`);
      }
    }
    t.deepEqual(wrong, [], `seed ${seed}: ${story.join('; ')}`);
  }
  t.comment(JSON.stringify(count));
  t.ok(count.made > 0, 'some went on over a return that isn’t recorded');
  t.end();
});

/** What November's return says of October's, and of its own [22]. */
const said = async (months: Record<string, Month>, filed: Filed) => {
  const c = await books(months, filed);
  const r = await c.read('get_vat_return', { period: KEY.nov });
  const of = (code: string) =>
    r.issues.find((i: Any) => i.code === code)?.message ?? '';
  const { obligations } = await c.read('get_tax_calendar', {
    asOf: '2027-01-25',
    horizon: '13weeks',
  });
  const own = obligations.find((o: Any) => o.id === 'vn-vat-2026-10');
  return {
    later: of('FILED_LATER') as string,
    in22: of('FILED_22_NOT_BOOKS') as string,
    ask: (own?.ask ?? []).join(' ') as string,
  };
};

test('the words: for whom an amount is, and never off [22] as well', async (t) => {
  const a = await said({ oct: A }, { oct: [0, 320] });
  t.match(a.later, /correct the record\. If not, its credit was 90000\.00/);
  t.match(a.in22, /\[22\] stays as it is.*Don’t take this VAT off \[22\]/);
  t.match(a.in22, /\[37\] of the return for the period.*once only/);
  t.doesNotMatch(a.in22, /too high/);

  const b = await said({ oct: B }, { oct: [0, 50] });
  t.match(
    b.later,
    /If not, it was too low: 40000\.00.*\. Its credit was 50000\.00/
  );

  const h = await said({ oct: H }, { oct: [100, 0] });
  t.match(h.later, /without credit notes on.*with them it has 150000\.00/);
  t.match(h.later, /If not, 100000\.00 too much was.*set off or refunded/);
  t.match(h.later, /set off or refunded\. Its credit was 50000\.00/);

  // A sale of 90 and a note of 150: no document has the 60.
  const less = await said({ oct: [100, 200, 90, -150] }, { oct: [100, 0] });
  t.match(
    less.later,
    /without sales and credit notes on.*it has 60000\.00 less/
  );
  t.match(less.later, /If not, 60000\.00 too much was declared/);
  const more = await said({ oct: [100, 200, 150, -90] }, { oct: [100, 0] });
  t.match(more.later, /without 60000\.00 of VAT on sales, after credit notes,/);
  t.match(more.later, /If not, it was too low: 60000\.00/);

  const open = await said({ oct: C }, {});
  t.match(open.ask, /VAT 2026-10 as Pacioli makes.*filed otherwise/);
  const known = await said({ oct: C }, { oct: [370, 0] });
  t.doesNotMatch(known.ask, /as Pacioli makes/, 'recorded');
  t.end();
});

test('close', closeAll);
