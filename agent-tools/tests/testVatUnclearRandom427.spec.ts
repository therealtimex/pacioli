/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 427: random books with returns of before the update. The owner filed
 * each return with some of the sales below 33311, and with [43] of the return
 * before in [22], or with the [22] that Pacioli showed; not every return is
 * recorded, and some only after the update. Each answer is the truth. Then
 * what a return lacks is named to the dong, or its VAT is named with its
 * month and no amount, and nothing is ever wrong or silent.
 * BOOKS, SEED and STEP: more of them, and others.
 */
import test from 'tape';
import { Any, closeAll } from './vatCompany287';
import { begin, Month } from './vatPart427';

const BOOKS = Number(process.env.BOOKS || 6);
const SEED = Number(process.env.SEED || 1);
const STEP = Number(process.env.STEP || 1);
const MONTHS = ['2026-08', '2026-09', '2026-10'];

const random = (seed: number) => {
  let x = (seed * 2654435761 + 12345) >>> 0;
  const next = () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 4294967296;
  };
  for (let i = 0; i < 9; i++) next();
  return next;
};
const up = (n: number) => Math.max(n, 0);
const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
const round = (n: number) => Math.round(n * 1000) / 1000;
const total = (all: { vat: number }[]) => all.reduce((n, x) => n + x.vat, 0);

const count = {
  ...{ books: 0, amounts: 0, asked: 0, unclear: 0, said: 0 },
  ...{ unrecorded: 0, asked22: 0, wrong22: 0, notes: 0, corrected: 0, gaps: 0 },
};

async function oneBook(seed: number) {
  const r = random(seed);
  const [taxy, backwards] = [r() < 0.35, r() < 0.2];
  let k = 0;
  const books = MONTHS.map((m) => {
    const bills = 100 + Math.floor(r() * 30) * 10;
    const main = taxy
      ? bills + 150 + Math.floor(r() * 20) * 10
      : Math.floor(r() * 12) * 10;
    const sales = Array.from({ length: Math.floor(r() * 3) }, () => ({
      // A credit note, in each fourth book.
      vat:
        (seed % 4 === 1 && r() < 0.45 ? -1 : 1) *
        (11 + 7 * k++ + Math.floor(r() * 5) / 10),
      isOn: r() < 0.5,
    }));
    return { m, bills, main, sales };
  });
  const isOld = MONTHS.map(() => r() < 0.6);
  if (!isOld.some(Boolean)) isOld[2] = true;
  const isLater = MONTHS.map((_, i) => !isOld[i] && r() < 0.4);
  // Seldom by chance: the [22] that was shown is wrong only over a gap.
  if (seed % 3 === 0) {
    [isOld[1], isLater[1]] = [false, true];
    [isOld[2], isLater[2]] = [true, false];
    if (!books[1].sales.length) books[1].sales.push({ vat: 77.7, isOn: true });
    books[1].main = Math.min(books[1].main, books[1].bills - 90);
  }
  const asShown = MONTHS.map(() => !backwards && r() < (seed % 3 ? 0.35 : 0.6));

  const c = await begin(
    'old',
    Object.fromEntries(
      books.map(({ m, bills, main, sales }) => [
        m,
        [bills, main, sales.map((x) => x.vat)] as Month,
      ])
    )
  );
  const filed: { in22: number; v40: number; v43: number }[] = [];
  const file = (i: number, in22: number) => {
    const { bills, main, sales } = books[i];
    const net = main + total(sales.filter((x) => x.isOn)) - bills - in22;
    filed[i] = { in22, v40: round(up(net)), v43: round(up(-net)) };
  };
  const put = (i: number) =>
    c.record(MONTHS[i], [filed[i].v40, filed[i].v43], { in22: filed[i].in22 });
  for (const i of MONTHS.keys()) {
    const right = i ? filed[i - 1].v43 : 0;
    const shown = asShown[i] && isOld[i] ? await c.in22(MONTHS[i]) : null;
    file(i, shown ?? right);
    if (isOld[i] && !backwards) await put(i);
  }
  if (backwards) for (const i of [2, 1, 0]) if (isOld[i]) await put(i);
  await c.update();
  for (const i of MONTHS.keys()) if (isLater[i]) await put(i);

  const has = MONTHS.map((_, i) => isOld[i] || isLater[i]);
  const story = `${seed}${backwards ? ' backwards' : ''}: ${books
    .map(({ m, bills, main, sales }, i) => {
      const how = isOld[i] ? 'old' : isLater[i] ? 'later' : '-';
      const its = sales.map((x) => `${x.vat}${x.isOn ? '' : '!'}`).join(' ');
      const { in22, v40, v43 } = filed[i];
      return `${m} ${how} ${bills}/${main} [${its}] ${in22}>${v40}/${v43}`;
    })
    .join('; ')}`;
  const bad: string[] = [];

  const judge = async (when: string, isAnswered: boolean) => {
    const told = await c.unclear();
    for (const [i, m] of MONTHS.entries()) {
      const { sales } = books[i];
      const lacks = round(total(sales.filter((x) => !x.isOn)));
      const its = told
        .split(', ')
        .filter((x: string) => x.startsWith(m.slice(5)));
      const vat = its.find((x: string) => !x.includes('[22]'));
      const is22 = its.find((x: string) => x.includes('[22]'));
      const say = (what: string) =>
        bad.push(`${when}, ${m}: ${what}, lacks ${lacks}; ${told}`);
      const z = (await c.named(m)) as Any;
      const amount = !z
        ? 0
        : Array.isArray(z)
        ? z[0] + z[1] - z[2] - z[3]
        : 'asks' in z
        ? null
        : z.against - z.favour;
      if (!has[i]) {
        const all = round(total(sales));
        const its = all || (sales.length ? `papers ${sales.length}` : '');
        if (its ? vat !== `${m.slice(5)} ${its} unrecorded` : !!vat)
          say(`not recorded: ${String(vat)}`);
        if (amount) say(`an amount for no record: ${amount}`);
        if (vat) count.unrecorded++;
        continue;
      }
      const words = await c.words(m, 'FILED_DIFFERS');
      if (/nothing recorded here says why/.test(words)) say('mistyped?');
      const gap = i && has[i - 1] ? filed[i].in22 - filed[i - 1].v43 : 0;
      const isEarlier = books.slice(0, i).some((x) => x.sales.length);
      const isWrong = !!is22?.endsWith('wrong');
      if (isWrong && near(gap, 0)) say(`[22] was right: ${String(is22)}`);
      if (isAnswered && is22 && !isWrong) say('[22] is still asked');
      if (isAnswered && !near(gap, 0) && isEarlier && !isWrong)
        say(`[22] wrong by ${gap}, and not said`);
      if (isWrong) count.wrong22++;
      if (vat) {
        if (amount) say(`an amount as well: ${amount}`);
        const size = Number(vat.split(' ')[1]);
        if (isAnswered ? !near(size, lacks) : size === 0) say(vat);
        if (size < 0) count.notes++;
        count[vat.endsWith('said') ? 'said' : 'unclear']++;
      } else if (amount === null) {
        if (isAnswered) say('it still asks');
        count.asked++;
      } else if (!near(amount, lacks)) {
        // Not before the owner has said which [22] it was.
        if (isAnswered || !is22 || amount) say(`named ${amount}`);
      } else {
        count.amounts++;
        if (amount < 0) count.notes++;
      }
    }
  };
  await judge('before', false);
  for (let again = 0; again < 3; again++)
    for (const [i, m] of MONTHS.entries()) {
      if (!has[i]) continue;
      const asked = (await c.listed(m)).find((x: Any) => x.in22);
      if (asked && !asked.on.length && !asked.none) {
        const [shown, right] = [asked.in22.shown, asked.in22.filed].map(
          (x) => Number(x) / 1000
        );
        count.asked22++;
        if (near(filed[i].in22, right)) await c.say22(m, 'filed');
        else if (near(filed[i].in22, shown)) await c.say22(m, 'shown');
        else bad.push(`${m}: [22] was neither ${shown} nor ${right}`);
      }
      const sales = await c.listed(m);
      if (sales.some((x: Any) => !x.in22))
        await c.say(
          books[i].sales.map((x) => (x.isOn ? 'own' : 'none')),
          m,
          m
        );
    }
  await judge('after', true);
  // Each wrong [22] corrected on a supplementary return for its month, and in
  // half of them the missing sales, or those alone: only what else is missing
  // is left, and what it takes off the credit.
  for (const [i, m] of MONTHS.entries()) {
    const gap =
      i && has[i] && has[i - 1] ? filed[i].in22 - filed[i - 1].v43 : 0;
    const its = `${m.slice(5)} [22]`;
    const is22 = (await c.unclear())
      .split(', ')
      .some((x: string) => x.startsWith(its));
    const missing = has[i] ? total(books[i].sales.filter((x) => !x.isOn)) : 0;
    const withSales = !near(missing, 0) && r() < 0.5;
    if (!is22 && !withSales) continue;
    const net =
      filed[i].v40 -
      filed[i].v43 +
      (is22 ? gap : 0) +
      (withSales ? missing : 0);
    const [v40, v43] = [round(up(net)), round(up(-net))];
    await c.record(m, [v40, v43], { kind: 'supplementary' });
    const { sales } = books[i];
    if ((await c.listed(m)).some((x: Any) => !x.in22))
      await c.say(
        sales.map((x) => (x.isOn || withSales ? 'own' : 'none')),
        m,
        m
      );
    const now = await c.unclear();
    const credit = filed[i].v43 - v43;
    const lacks = (withSales ? 0 : missing) + credit;
    const say = (what: string) => bad.push(`corrected, ${m}: ${what}; ${now}`);
    if (now.includes(its)) say('[22] is still named');
    if (
      /nothing recorded here says why/.test(await c.words(m, 'FILED_DIFFERS'))
    )
      say('mistyped?');
    const amount = await c.all(m);
    // A return between it and a later one isn't recorded: named, no amount.
    const isGap = now.includes(`${m.slice(5)} papers ${sales.length} gap`);
    if (isGap && (i || has[1] || !isOld[2])) say('no return is missing there');
    if (isGap ? amount : !near(amount, lacks))
      say(`named ${amount}, lacks ${round(lacks)}`);
    if (isGap) count.gaps++;
    count.corrected++;
  }
  count.books++;
  return { story, bad };
}

for (let i = 0, seed = SEED; i < BOOKS; i++, seed += STEP)
  test(`random ${seed}`, async (t) => {
    const { story, bad } = await oneBook(seed);
    t.deepEqual(bad, [], story);
  });
test('close', async (t) => {
  t.equal(count.books, BOOKS, JSON.stringify(count));
  await closeAll();
});
