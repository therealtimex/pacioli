/**
 * Issue 435: random companies whose credit is worked out from their sales and
 * bills alone, period by period, beside what the return shows. BOOKS and SEED
 * make more of them.
 */
import test from 'tape';
import { MONTHLY } from './carCompany381';
import { Any, closeAll } from './vatCompany287';
import { at, unpaidAt } from './vatReturnMoment';
import { Rows, start } from './vatUnpaid435';

const BOOKS = Number(process.env.BOOKS ?? 8);
const SEED = Number(process.env.SEED ?? 1);
const MONTHS = ['07', '08', '09', '10', '11', '12'].map((m) => `2026-${m}`);
const HABITS: Record<string, Rows> = {
  hand: [
    ['1121', 70],
    ['33311', -70],
  ],
  tooMuch: [
    ['33311', 130],
    ['1121', -130],
  ],
  setOff: [
    ['33311', 90],
    ['1331', -90],
  ],
  refund: [
    ['1121', 110],
    ['1331', -110],
  ],
  cost: [
    ['6422', 60],
    ['1331', -60],
  ],
  handBill: [
    ['1331', 80],
    ['1121', -80],
  ],
  owed: [
    ['4111', 200],
    ['33311', -200],
  ],
  credit: [
    ['1331', 300],
    ['4111', -300],
  ],
};
/** After these the lists alone don't say what was filed. */
const OPEN = ['hand', 'tooMuch', 'cost', 'credit', 'owed'];

const randomOf = (seed: number) => () => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return seed / 2147483648;
};

type Move = { date: string; amount: number };
const before = (moves: Move[], day: string) =>
  moves.filter((m) => m.date < day).reduce((n, m) => n + m.amount, 0);

async function book(t: test.Test, seed: number, count: Record<string, number>) {
  const next = randomOf(seed * 7919);
  for (let i = 0; i < 5; i++) next();
  const chance = (p: number) => next() < p;
  const some = (max: number) => Math.ceil(next() * max) * 10;
  const quarterly = chance(0.25);
  const c = await start(
    quarterly
      ? {
          ...MONTHLY,
          taxFilingFrequency: { stretches: [{ from: '2026-07', months: 3 }] },
        }
      : MONTHLY
  );
  const periods = quarterly
    ? [
        { key: '2026-Q3', from: '2026-07-01', next: '2026-10-01' },
        { key: '2026-Q4', from: '2026-10-01', next: '2027-01-01' },
        { key: '2027-Q1', from: '2027-01-01', next: '2027-04-01' },
      ]
    : [...MONTHS, '2027-01', '2027-02'].map((key, i, all) => ({
        key,
        from: `${key}-01`,
        next: `${all[i + 1] ?? '2027-03'}-01`,
      }));
  // What the lists have, and what the books have on 1331 less 33311.
  const lists: Move[] = [];
  const books: Move[] = [];
  const story: string[] = [];
  for (const m of [...MONTHS, '2027-01'])
    for (const act of ['sale', 'bill'] as const) {
      if (chance(0.3)) continue;
      const amount = some(act === 'sale' ? 60 : 70);
      const date = `${m}-${act === 'sale' ? '06' : '07'}`;
      const doc = await c[act](date, amount);
      if (act === 'sale' && chance(0.06)) {
        await doc.cancel();
        story.push(`${date} sale ${amount} cancelled`);
        continue;
      }
      const move = { date, amount: act === 'sale' ? -amount : amount };
      lists.push(move);
      books.push(move);
      story.push(`${date} ${act} ${amount}`);
    }
  // By the form: each period's [22], and a refund that the one before asked for.
  const net = (p: typeof periods[0]) =>
    before(lists, p.next) - before(lists, p.from);
  const rolled = (asked?: { day: string; amount: number }) => {
    let credit = 0;
    return periods.map((p) => {
      const its = asked && p.from <= asked.day && asked.day < p.next;
      const in22 = credit - (its ? asked.amount : 0);
      credit = Math.max(in22 + net(p), 0);
      return in22;
    });
  };
  let right = rolled();
  let habit = chance(0.5)
    ? Object.keys(HABITS)[Math.floor(next() * Object.keys(HABITS).length)]
    : '';
  const opening = habit === 'owed' || habit === 'credit';
  const day = opening
    ? chance(0.5)
      ? '2026-06-30'
      : '2026-07-01'
    : `${MONTHS[1 + Math.floor(next() * 5)]}-15`;
  if (habit === 'refund') {
    right = rolled({ day, amount: 110 });
    // Nobody is paid back a credit that they didn't have.
    if (Math.min(...right) < 0) {
      right = rolled();
      habit = '';
    }
  }
  if (habit) {
    await c.entry(day, HABITS[habit]);
    const amount = HABITS[habit]
      .filter(([a]) => a === '1331' || a === '33311')
      .reduce((n, [, x]) => n + x, 0);
    books.push({ date: day, amount });
    story.push(`${day} ${habit}`);
  }
  // What is paid of each: in time, half, late or never.
  for (const [i, p] of periods.entries()) {
    const due = -right[i] - net(p);
    if (due <= 0 || p.next > '2027-01-31') continue;
    const how = Math.floor(next() * 4);
    if (how === 3) continue;
    const date = how === 2 ? '2027-01-25' : `${p.next.slice(0, 7)}-18`;
    const amount = how === 1 ? due / 2 : due;
    await c.pay(date, amount);
    books.push({ date, amount });
    story.push(`${date} pays ${amount} of ${p.key}`);
  }
  const updated = chance(0.4) ? `2027-0${chance(0.5) ? 1 : 2}-10` : null;
  if (updated) await unpaidAt(c.fyo, `${updated}T03:00:00.000Z`);
  const i = Math.floor(next() * (periods.length - 2));
  // Of a period before the books began only [43] can be recorded.
  const inIts = lists.some((m) => m.date < periods[i].next);
  const record = !habit && inIts && chance(0.3) ? { i, as: chance(0.6) } : null;
  if (record) {
    const { i, as } = record;
    const its = right[i] + net(periods[i]);
    const kept = Math.max(its, 0) + (as ? 0 : 50);
    await at('2027-04-20T03:00:00.000Z', () =>
      c.filed(periods[i].key, {
        '40': kept ? 0 : -its / 1000,
        '43': kept / 1000,
      })
    );
    let now = kept;
    for (let k = i + 1; k < periods.length; k++) {
      right[k] = now;
      now = Math.max(now + net(periods[k]), 0);
    }
    story.push(`recorded ${periods[i].key} [43] ${kept}`);
  }
  const said: string[] = [];
  const wrong: string[] = [];
  const add = (key: string) => (count[key] = (count[key] ?? 0) + 1);
  const inBooks = periods.map((p) => Math.max(before(books, p.from), 0));
  for (const [i, p] of periods.entries()) {
    const r = await c.read(p.key);
    const v = r.of('22');
    said.push(
      `${p.key} ${v} right ${right[i]} books ${inBooks[i]}${
        r.added ? ' added' : ''
      }${r.low ? ` low${r.low.by ? ' shown' : ''}` : ''}`
    );
    const isNext = record?.i === i - 1;
    // Low since the last period with tax to pay, and ended before the update.
    const since = right.slice(0, i + 1).lastIndexOf(0);
    const shownLow =
      !!updated &&
      periods.some(
        (q, k) =>
          k >= since &&
          k < i &&
          (!record || k > record.i) &&
          q.next <= updated &&
          right[k] > inBooks[k]
      );
    // Recorded as it should be: the whole credit, and nothing is said of it.
    const isRight = record?.i === i && record.as;
    if (isRight && r.added) wrong.push(`${p.key}: filed right, and named`);
    if (isRight && !r.low && v !== inBooks[i] && habit !== 'refund') {
      add('filed right');
      if (v !== right[i]) wrong.push(`${p.key}: filed right, not right`);
    } else if (r.added) {
      add('added');
      if (v !== right[i]) wrong.push(`${p.key}: added, not right`);
      if (shownLow) wrong.push(`${p.key}: added over a low one`);
    } else if (!isNext && v !== inBooks[i] && habit !== 'refund')
      wrong.push(`${p.key}: neither the books nor added`);
    else if (isNext && v !== right[i]) wrong.push(`${p.key}: not its [43]`);
    if (!r.added && r.low) add(r.low.by ? 'shown low' : 'only named');
    if (v < right[i] && !r.added && !r.low && !OPEN.includes(habit) && !record)
      wrong.push(`${p.key}: too low and not said`);
    if (v < right[i] && !habit && !record && !shownLow)
      wrong.push(`${p.key}: could be proved`);
    if (v > right[i] && !habit && !record) wrong.push(`${p.key}: too high`);
  }
  if (!habit && !record && !updated) {
    const { obligations } = await c.calendar('2027-02-05');
    for (const p of periods) {
      const row = obligations.find((o: Any) => o.id === `vn-vat-${p.key}`);
      if (!row || p.next > '2027-02-05') continue;
      add('calendar');
      const { of } = await c.read(p.key);
      if (Number(row.amount) / 1000 !== of('40'))
        wrong.push(`${p.key}: calendar ${row.amount}, return ${of('40')}`);
    }
  }
  add('books');
  t.deepEqual(
    wrong,
    [],
    wrong.length
      ? `seed ${seed} ${habit}\n${story.join('; ')}\n${said.join('; ')}`
      : `seed ${seed} ${habit}`
  );
}

test('random companies: [22] by their sales and bills', async (t) => {
  const count: Record<string, number> = {};
  for (let i = 0; i < BOOKS; i++) await book(t, SEED + i, count);
  t.comment(JSON.stringify(count));
  t.ok(count.added > 0, 'some had unpaid VAT in between');
  t.end();
});

test('close', closeAll);
