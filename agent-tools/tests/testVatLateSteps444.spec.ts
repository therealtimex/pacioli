/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 444, step by step: a first VAT return that was wrong, what is entered
 * late, what November files of it, and what happens then. In thousands: above
 * zero more to pay. August has 280 to pay.
 */
import test from 'tape';
import { closeAll } from './vatCompany287';
import { begin } from './vatPart427';
import { at } from './vatReturnMoment';
import { ELSE } from '../vat/filedAnswers';
import { vatFiledPage } from '../vat/setVatFiled';

type Any = any;
const NOW = '2026-12-28T05:00:00.000Z';
const thousand = (x: unknown) => Math.round(Number(x ?? 0)) / 1000;
const dong = (x: number) => String(Math.max(x, 0) * 1000);

/**
 * What is done, what is named with an amount then (or in the open question of a
 * [37] without an answer: 0), and, where papers are named, the difference left
 * for the month; null: named, but a figure without an answer stands in its way.
 * - `late 40`: a sale, below zero a bill; `supp 250`: a supplementary return;
 * - `nov 40`: November with this in [37], below zero in [38];
 * - `say 0 40`: the owner says that it is for paper 0, 40 of it, or with
 *   `else 40` that it is for something else;
 * - `cancel 0`, `half 0`, `again 0`: that paper is cancelled, or half of it
 *   credited, or it is cancelled and entered again just the same.
 * Every row is tried once more the other way round: the sale is a bill then,
 * the first return had as much too much, and [37] is [38].
 */
type Step = [does: string, amount: number | null, left?: number | null];
const CORR: Step = ['supp 280', 0, 40];
const SAME: Step = ['supp 250', 40];
const LATE: Step = ['late 40', 40];
/** The sale is in November by name, then the mistake is corrected. */
const IN_NOV: Step[] = [LATE, SAME, ['nov 40', 0]];
/** The same, but corrected first, and said by the owner. */
const SAID: Step[] = [LATE, CORR, ['nov 40', 0], ['say 0 40', 0]];
/** By the rows of the table (team/task/pt1/444/TABLE.md); 280 is right. */
const ROWS: Record<string, { off?: number; steps: Step[] }> = {
  '2: then cancelled': { steps: [LATE, CORR, ['cancel 0', 0, 0]] },
  '3: again the same': { steps: [LATE, CORR, ['again 0', 0, 40]] },
  '4: cancelled, another of 25': {
    steps: [LATE, CORR, ['cancel 0', 0, 0], ['late 25', 0, 25]],
  },
  '5: cancelled, another of 40': {
    steps: [LATE, CORR, ['cancel 0', 0, 0], ['late 40', 0, 40]],
  },
  '6: another of 40, then the first cancelled': {
    steps: [LATE, CORR, ['late 40', 40, 80], ['cancel 0', 0, 40]],
  },
  '7: half credited, a new one of 20': {
    steps: [LATE, CORR, ['half 0', 0, 20], ['late 20', 0, 40]],
  },
  '8: a new one of 20': { steps: [LATE, CORR, ['late 20', 20, 60]] },
  '8, in November, and again': {
    steps: [
      ...[LATE, CORR, ['late 20', 20, 60] as Step],
      ...([
        ['nov 20', 0, 40],
        ['again 1', 0, 40],
      ] as Step[]),
    ],
  },
  '8, in November, and cancelled': {
    steps: [
      ...[LATE, CORR, ['late 20', 20, 60] as Step],
      ...([
        ['nov 20', 0, 40],
        ['cancel 1', 0, 20],
      ] as Step[]),
    ],
  },
  '9: cancelled before the correction': {
    steps: [LATE, ['cancel 0', 0], ['supp 280', 0]],
  },
  '10: half credited before it': {
    steps: [LATE, ['half 0', 20], ['supp 280', 0, 20]],
  },
  '12: in November, then cancelled': { steps: [...SAID, ['cancel 0', 0, -40]] },
  '13: then half credited': { steps: [...SAID, ['half 0', 0, -20]] },
  '14: then again the same': { steps: [...SAID, ['again 0', 0]] },
  '16: then a new one of 20': { steps: [...SAID, ['late 20', 20]] },
  '17, 19: in November, corrected, then cancelled': {
    steps: [...IN_NOV, ['supp 280', 0], ['cancel 0', 0, -40]],
  },
  '18: again before the correction': {
    steps: [...IN_NOV, ['again 0', 0], ['supp 280', 0]],
  },
  '20, 21: cancelled before the correction': {
    steps: [...IN_NOV, ['cancel 0', -40], ['supp 280', -40]],
  },
  '22: half credited before the correction': {
    steps: [...IN_NOV, ['half 0', -20], ['supp 280', 0, -20]],
  },
  '23: half credited, then in November': {
    // 20 is the sale less its note: that is asked, not taken. Until then the
    // amount to pay is said, and one to deduct waits.
    steps: [LATE, SAME, ['half 0', 20], ['nov 20', null], ['supp 280', 0]],
  },
  '24: another one in its place, in November': {
    steps: [
      ...[LATE, SAME],
      ['cancel 0', 0],
      ...[LATE, ['nov 40', 0] as Step],
      ['supp 280', 0],
    ],
  },
  '25: a sale and a bill, net in [37]': {
    steps: [
      LATE,
      ['late -15', 25],
      ['supp 250', 25],
      ['nov 25', 0],
      ['supp 280', 0],
    ],
  },
  '26: two sales in one [37], one of them again': {
    steps: [
      LATE,
      ['late 25', 65],
      ['supp 250', 65],
      ['nov 65', 0],
      ['again 0', 0],
      ['supp 280', 0],
    ],
  },
  '27: in November, corrected, then a new one of 20': {
    steps: [...IN_NOV, ['supp 280', 0], ['late 20', 20]],
  },
  '28: a bill before the correction': {
    steps: [...IN_NOV, ['late -15', -15], ['supp 280', 0, -15]],
  },
  '29: another one, and it is on the correction': {
    steps: [...IN_NOV, LATE, ['supp 320', 0]],
  },
  '29: another one, and it is not': { steps: [...IN_NOV, LATE, CORR] },
  '30: two sales, one of them on it': {
    steps: [LATE, ['late 25', 65], ['supp 305', 0, 40]],
  },
  '30: the other one': {
    steps: [LATE, ['late 25', 65], ['supp 320', 0, 25]],
  },
  '31: in November without a second return': {
    steps: [LATE, ['nov 40', 0], ['supp 280', 0]],
  },
  '32: again before the correction': {
    steps: [LATE, ['nov 40', 0], ['again 0', 0], ['supp 280', 0]],
  },
  '33: cancelled before the correction': {
    steps: [LATE, ['nov 40', 0], ['cancel 0', -40], ['supp 280', -40]],
  },
  '34: half credited before the correction': {
    steps: [LATE, ['nov 40', 0], ['half 0', -20], ['supp 280', 0, -20]],
  },
  // Not "exactly what was named": the figure left is no answer.
  '35, 37: 40 in November, and nobody says for what': {
    steps: [LATE, CORR, ['nov 40', 0], ['else 40', 0, 40], ['say 0 40', 0]],
  },
  '36: 15 in November': {
    steps: [LATE, CORR, ['nov 15', 0, null], ['say 0 15', 0, 25]],
  },
  '41, 43: the last return agrees': {
    steps: [LATE, ['supp 320', 0], ['late 40', 40], ['cancel 0', 0]],
  },
  // 40 less for the first, 40 more for the other: each has its amount.
  '8: a new sale and a new bill that even out': {
    steps: [LATE, CORR, ['late 20', 20, 60], ['late -20', 0, 40]],
  },
  'the other way: a bill, and the mistake is still there': {
    steps: [
      ['late -20', -20],
      ['supp 250', -20],
      ['late 40', 20],
    ],
  },
  'a mistake that is no paper: corrected in part': {
    off: -7,
    steps: [
      LATE,
      ['late 25', 65],
      ['supp 273', 65],
      ['nov 65', 0],
      ['supp 280', 0],
      ['late 20', 20],
      ['cancel 1', 0, -5],
    ],
  },
};
const MONTHS = {
  '2026-08': [130, 410, []],
  '2026-09': [100, 200, []],
  '2026-10': [100, 200, []],
} as Any;
/** The first return for August, this much off, and those after it. */
async function start(off: number, later = ['2026-09', '2026-10']) {
  const c = (await begin('old', MONTHS)) as Any;
  await c.record('2026-08', [280 + off, 0]);
  for (const month of later) await c.record(month, [100, 0]);
  await c.update();
  return c;
}
interface Paper {
  type: string;
  name: string;
}

async function enter(c: Any, vat: number, day: string): Promise<Paper> {
  const type = vat < 0 ? 'PurchaseInvoice' : 'SalesInvoice';
  const all = async () =>
    ((await c.fyo.db.getAllRaw(type, { fields: ['name'] })) as Any[]).map((x) =>
      String(x.name)
    );
  const before = await all();
  await at<Any>(NOW, () =>
    vat < 0 ? c.bill(day, -vat / 100) : c.sale(day, vat / 100, 'Chính')
  );
  return { type, name: (await all()).filter((x) => !before.includes(x))[0] };
}
/** November's own is 385 of credit. */
async function november(c: Any, in37: number, in38: number, kind?: string) {
  const net = -385 + in37 - in38;
  const shown = { '40': dong(net), '43': dong(-net) };
  const lines = { '37': dong(in37), '38': dong(in38) };
  await c.record('2026-11', [Math.max(net, 0), Math.max(-net, 0), in37], {
    figures: { ...shown, ...lines },
    shown,
    ...(kind ? { kind } : {}),
  });
}
/** What was entered before the last return has one name together. */
const REST = 'rest/2026-08';
/** That the figure is for nothing of this. */
const ELSE_OF = (sign: number): Paper => ({
  type: sign < 0 ? 'PurchaseInvoice' : 'SalesInvoice',
  name: '',
});
async function say(c: Any, { type, name }: Paper, vat: number) {
  const page = (await at(NOW, () => vatFiledPage(c.fyo, '2026-11'))) as Any;
  const [line, way] =
    type === 'PurchaseInvoice' ? ['38', 'favour'] : ['37', 'against'];
  const part = name
    ? { of: name === REST ? name : `${type}/${name}`, period: '2026-08', way }
    : { of: ELSE, period: '', way };
  await c.answer({
    ...{ period: '2026-11', record: page.record.record },
    answers: { [line]: [{ ...part, vat: dong(vat) }] },
  });
}
const change = (c: Any, { type, name }: Paper, how: string) =>
  at<Any>(NOW, async () => {
    const doc = await c.fyo.doc.getDoc(type, name);
    if (how === 'cancel') return doc.cancel();
    const back = await doc.getReturnDoc();
    await back.set('returnReason', 'Returned');
    await back.set('date', new Date('2026-08-25T05:00:00.000Z'));
    for (const row of back.items) await row.set('quantity', row.quantity / 2);
    await back.sync();
    await back.submit();
  });
async function told(c: Any, by: string) {
  const { issues } = await at<Any>(NOW, () =>
    c.read('get_vat_return', { period: by })
  );
  const of = (code: string) =>
    issues
      .find((x: Any) => x.code === code)
      ?.periods?.find((x: Any) => x.period === '2026-08');
  const later = of('FILED_LATER');
  const maybe = of('SALES_VAT_MAYBE_NOT_FILED');
  return {
    amount: thousand(later?.against) - thousand(later?.favour),
    items: (later?.items ?? []) as Any[],
    why: maybe?.why as string | undefined,
    left: maybe?.left === undefined ? undefined : thousand(maybe.left),
  };
}

for (const [w, { off = -30, steps }] of Object.entries(ROWS))
  for (const sign of [1, -1])
    test(`${w}${sign < 0 ? ', the other way round' : ''}`, async (t) => {
      const c = await start(sign * off);
      const papers: (Paper & { vat: number; day: string })[] = [];
      const late = async (vat: number, day: string) => {
        papers.push({ ...(await enter(c, vat, day)), vat, day });
      };
      let isFiled = false;
      for (const [step, amount, left] of steps) {
        const [does, a = 0, b = 0] = step
          .split(' ')
          .map((x, i) => (i ? Number(x) : x)) as [string, number, number];
        const x = papers[a];
        if (does === 'late')
          await late(sign * a, `2026-08-${10 + papers.length}`);
        else if (does === 'supp')
          await c.record('2026-08', [280 + sign * (a - 280), 0], {
            kind: 'supplementary',
          });
        else if (does === 'nov')
          await november(c, Math.max(sign * a, 0), Math.max(-sign * a, 0));
        else if (does === 'say') await say(c, x, b);
        else if (does === 'else') await say(c, ELSE_OF(sign), a);
        else if (does === 'again') {
          await change(c, x, 'cancel');
          papers[a] = { ...x, ...(await enter(c, x.vat, x.day)) };
        } else await change(c, x, does);
        isFiled ||= does === 'nov';
        for (const by of ['2026-08', isFiled ? '2026-12' : '2026-11']) {
          const its = await told(c, by);
          const at = `${step}, ${by}`;
          if (amount !== null)
            t.equal(its.amount, sign * amount + 0, `${at}: the amount`);
          t.equal(its.why, left === undefined ? undefined : 'late', at);
          const now = its.left === undefined ? null : its.left;
          if (left !== undefined)
            t.equal(now, left ? sign * left : left && 0, `${at}: what is left`);
        }
      }
    });

// Issue 444, rule 5: August's own page says what a later return has of it. Its
// first return was right; the further one is without the paper.
for (const sign of [1, -1])
  test(`the page of August itself, ${
    sign > 0 ? '[37]' : '[38]'
  }`, async (t) => {
    const c = await start(0);
    const line = sign > 0 ? '[37]' : '[38]';
    const says = async () => {
      const { issues } = await at<Any>(NOW, () =>
        c.read('get_vat_return', { period: '2026-08' })
      );
      const its = issues.find((x: Any) => x.code === 'FILED_DIFFERS');
      return String(its?.message ?? '');
    };
    const has = (x: number) =>
      `${x}000.00 of it is in ${line} of the return for 2026-11.`;
    const less = sign > 0 ? 'less' : 'more';
    const own = await enter(c, 40 * sign, '2026-08-20');
    const paper = { ...own, name: REST };
    await c.record('2026-08', [280, 0], { kind: 'supplementary' });
    const alone = await says();
    t.ok(alone.includes(`So 40000.00 ${less} VAT was filed`), 'the difference');
    t.notOk(alone.includes(line), 'and no later return has any of it');
    await november(c, sign > 0 ? 15 : 0, sign > 0 ? 0 : 15);
    const open = await says();
    t.ok(open.includes(`has 15000.00 in ${line}, and nobody`), 'open: asked');
    t.notOk(open.includes('That leaves'), 'open: no figure is left');
    await say(c, paper, 15);
    const part = await says();
    t.ok(part.includes(has(15)), 'a part of it is there');
    t.ok(part.includes(`That leaves 25000.00 ${less} than`), 'and the rest');
    await november(c, sign > 0 ? 40 : 0, sign > 0 ? 0 : 40, 'corrected');
    await say(c, paper, 40);
    const all = await says();
    t.ok(all.includes(has(40)), 'all of it is there');
    t.ok(all.includes('Nothing of it is left to correct.'), 'and said so');
    t.notOk(all.includes('mistyped'), 'nothing to act on');
    // Cancelled now, that [37] is too much: other notices say so.
    await change(c, own, 'cancel');
    const gone = await says();
    t.ok(gone.includes(has(40)), 'cancelled: it is still there');
    t.notOk(gone.includes('Nothing of it is left'), 'but no more all right');
  });

// What November has for a paper that came after August's return isn't of that
// return's difference: also when the paper is gone, or entered again.
for (const sign of [1, -1])
  for (const how of ['cancel', 'half', 'again'] as const)
    for (const off of [7, 30, 40])
      test(`August itself, ${off} ${
        sign > 0 ? 'too low' : 'too high'
      }, a later paper: ${how}`, async (t) => {
        const c = await start(-off * sign);
        const says = async () => {
          const { issues } = await at<Any>(NOW, () =>
            c.read('get_vat_return', { period: '2026-08' })
          );
          const its = issues.find((x: Any) => x.code === 'FILED_DIFFERS');
          return String(its?.message ?? '');
        };
        const less = sign > 0 ? 'less' : 'more';
        const own = await enter(c, 40 * sign, '2026-08-20');
        await november(c, sign > 0 ? 40 : 0, sign > 0 ? 0 : 40);
        const before = await says();
        t.ok(
          before.includes(`So ${off}000.00 ${less} VAT was filed`),
          'so much'
        );
        t.notOk(
          /2026-11|left to correct/.test(before),
          'none of it in November'
        );
        await change(c, own, how === 'half' ? how : 'cancel');
        if (how === 'again') await enter(c, 40 * sign, '2026-08-20');
        t.equal(await says(), before, 'nor after that');
      });

// Issue 427 beside it: what else has an amount is in the difference, or isn't.
test('VAT below 33311, and another [22], beside the difference', async (t) => {
  const says = async (c: Any) => {
    const { issues } = await at<Any>(NOW, () =>
      c.read('get_vat_return', { period: '2026-08' })
    );
    const by = (code: string) => issues.find((x: Any) => x.code === code);
    const message = String(by('SALES_VAT_MAYBE_NOT_FILED')?.message ?? '');
    return { message, amount: by('FILED_LATER')?.periods?.[0]?.against };
  };
  const IN_IT = 'It is already counted in the difference above.';
  const NOT22 = 'That isn’t in the difference above.';
  const c = (await begin('old', {
    '2026-08': [130, 410, [20]],
    '2026-09': [100, 200, []],
    '2026-10': [100, 200, []],
  })) as Any;
  for (const [m, x] of [
    ['2026-08', 250],
    ['2026-09', 100],
    ['2026-10', 100],
  ] as const)
    await c.record(m, [x, 0]);
  await c.update();
  await enter(c, 40, '2026-08-20');
  await c.record('2026-08', [280, 0], { kind: 'supplementary' });
  await c.say(['none'], '2026-08', '2026-08');
  const below = await says(c);
  t.ok(
    below.message.includes('60000.00 less VAT to pay than the books'),
    'all'
  );
  t.equal(Number(below.amount), 20000, 'of that, these 20 have their own');
  t.ok(below.message.includes(IN_IT), 'and are said to be in it');
  t.notOk(below.message.includes(NOT22), 'its [22] is right');

  // November has these 20, so only the 40 are left.
  await november(c, 20, 0);
  const page = (await at(NOW, () => vatFiledPage(c.fyo, '2026-11'))) as Any;
  const of = { of: 'below33311/2026-08', period: '2026-08', way: 'against' };
  await c.answer({
    ...{ period: '2026-11', record: page.record.record },
    answers: { '37': [{ ...of, vat: dong(20) }] },
  });
  t.equal((await told(c, '2026-08')).left, 40, 'they are in November');

  const d = (await begin('old', {
    '2026-07': [730, 410, [40]],
    '2026-08': [130, 900, [20]],
  })) as Any;
  await d.record('2026-08', [420, 0]);
  await d.update();
  await d.record('2026-07', [0, 280]);
  await d.say22('2026-08', 'shown');
  await enter(d, 40, '2026-08-20');
  await d.record('2026-08', [470, 0], { kind: 'supplementary' });
  await d.say(['own'], '2026-08', '2026-08');
  const other = await says(d);
  t.ok(other.message.includes('40000.00 less VAT to pay'), 'without its [22]');
  t.ok(other.message.includes(NOT22), 'which is said');
  t.notOk(other.message.includes(IN_IT), 'and nothing else has an amount');
});

// [22] from the books settles credit, and August has none: it had tax to pay.
// So its sale is still on no return (issue 454).
test('a later [22] came from the books', async (t) => {
  const c = await start(-30, []);
  await enter(c, 40, '2026-08-20');
  await c.record('2026-08', [280, 0], { kind: 'supplementary' });
  t.equal((await told(c, '2026-08')).why, 'late', 'named before it');
  await c.record('2026-10', [200, 0]);
  for (const by of ['2026-08', '2026-11'])
    t.equal((await told(c, by)).why, 'late', `${by}: and after it`);
});

// The verifier's faults: each of these stayed unseen.
const message = async (c: Any, by: string, code: string) => {
  const { issues } = await at<Any>(NOW, () =>
    c.read('get_vat_return', { period: by })
  );
  return String(issues.find((x: Any) => x.code === code)?.message ?? '');
};
for (const sign of [1, -1]) {
  const way = sign > 0 ? '' : ', the other way round';
  test(`two months in one later return${way}`, async (t) => {
    const c = await start(0);
    const of9 = await enter(c, 25 * sign, '2026-09-20');
    await enter(c, 40 * sign, '2026-08-20');
    await c.record('2026-08', [280, 0], { kind: 'supplementary' });
    await november(c, sign > 0 ? 65 : 0, sign > 0 ? 0 : 65);
    const page = (await at(NOW, () => vatFiledPage(c.fyo, '2026-11'))) as Any;
    const part = (of: string, period: string, vat: number) => ({
      ...{ of, period, vat: dong(vat) },
      way: sign > 0 ? 'against' : 'favour',
    });
    await c.answer({
      ...{ period: '2026-11', record: page.record.record },
      answers: {
        [sign > 0 ? '37' : '38']: [
          part(REST, '2026-08', 40),
          part(`${of9.type}/${of9.name}`, '2026-09', 25),
        ],
      },
    });
    const its = await message(c, '2026-08', 'FILED_DIFFERS');
    const line = sign > 0 ? '[37]' : '[38]';
    t.ok(
      its.includes(`40000.00 of it is in ${line} of the return for 2026-11.`),
      'only what is for August'
    );
  });

  test(`what has an amount beside it is said${way}`, async (t) => {
    const c = await start(-30 * sign);
    const says = () => message(c, '2026-11', 'SALES_VAT_MAYBE_NOT_FILED');
    const COUNTED = 'already counted in the difference above';
    await enter(c, 40 * sign, '2026-08-20');
    await c.record('2026-08', [280, 0], { kind: 'supplementary' });
    const alone = await says();
    t.ok(alone.includes('40000.00'), 'the difference');
    t.notOk(alone.includes(COUNTED), 'nothing beside it');
    await enter(c, 20 * sign, '2026-08-21');
    const both = await says();
    t.ok(both.includes('60000.00'), 'both are in it');
    t.ok(both.includes(COUNTED), 'and that is said');
  });
}

// What is withheld for a contractor goes by the payments: no figure is sure.
test('a contractor’s paper after the last return', async (t) => {
  const c = await start(-30);
  await enter(c, 40, '2026-08-20');
  await c.record('2026-08', [280, 0], { kind: 'supplementary' });
  t.equal((await told(c, '2026-11')).left, 40, 'a figure');
  const bill = await enter(c, -20, '2026-08-21');
  t.equal((await told(c, '2026-11')).left, 20, 'nor with a usual bill');
  const { party } = await c.fyo.doc.getDoc(bill.type, bill.name);
  const supplier = await c.fyo.doc.getDoc('Party', party);
  await supplier.setAndSync('foreignContractor', true);
  const its = await told(c, '2026-11');
  t.equal(its.why, 'late', 'named');
  t.equal(its.left, undefined, 'but no figure');
});

// The first return had 30 of credit too little, or too much, and September's
// [22] came from it. A later return with those 30 has them for that alone.
for (const sign of [1, -1])
  test(`a later ${sign > 0 ? '[37]' : '[38]'} is for [43]`, async (t) => {
    const c = (await begin('old', {
      '2026-08': [730, 410, []],
      '2026-09': [100, 200, []],
      '2026-10': [100, 200, []],
    })) as Any;
    const off = 30 * sign;
    await c.record('2026-08', [0, 320 + off]);
    await c.record('2026-09', [0, 220 + off]);
    await c.record('2026-10', [0, 120 + off]);
    await c.update();
    const says = (by: string) => message(c, by, 'SALES_VAT_MAYBE_NOT_FILED');
    await enter(c, 40 * sign, '2026-08-20');
    await c.record('2026-08', [0, 320], { kind: 'supplementary' });
    t.equal((await told(c, '2026-11')).left, 40 * sign, 'the paper is left');
    const shown = { '40': '0', '43': dong(385 + 120) };
    const lines = { '37': dong(off), '38': dong(-off) };
    await c.record('2026-11', [0, 385 + 120, Math.max(off, 0)], {
      ...{ in22: 120 + off, shown, figures: { ...shown, ...lines } },
    });
    const page = (await at(NOW, () => vatFiledPage(c.fyo, '2026-11'))) as Any;
    const way = sign > 0 ? 'against' : 'favour';
    const of = { of: 'supplementary/2026-08', period: '2026-08', way };
    await c.answer({
      ...{ period: '2026-11', record: page.record.record },
      answers: { [sign > 0 ? '37' : '38']: [{ ...of, vat: dong(30) }] },
    });
    for (const by of ['2026-08', '2026-12']) {
      t.equal((await told(c, by)).left, 40 * sign, `${by}: it still is`);
      const its = await says(by);
      const has = `has 40000.00 ${sign > 0 ? 'more' : 'less'} credit than`;
      t.ok(its.includes(has), 'so much');
      t.notOk(its.includes('later returns'), 'and none of it in a later one');
    }
  });

test('close', closeAll);
