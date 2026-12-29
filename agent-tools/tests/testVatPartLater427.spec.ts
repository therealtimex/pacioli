/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 427: two old months, and what happens after a return with a part of
 * the VAT below 33311 was recorded. By hand, in thousands; the verifier's rows
 * 15 to 23 and a to i.
 */
import test from 'tape';
import { Any, closeAll } from './vatCompany287';
import { A, asks, begin, C, Month, Named } from './vatPart427';

const only = new RegExp(process.env.ROWS ?? '.');
const row = (name: string, run: (t: test.Test) => Promise<void>) => {
  if (!only.test(name)) return;
  test(name, async (t) => {
    await run(t);
    t.end();
  });
};
const PART = asks(90, 40, 2);

// [22] of October was from the books, without September's: with that month not
// recorded nobody can tell which sales October's return had. September's has
// what was filed of its own 90; then October's [22] was that [43].
const OCT: Month = [205, 150, [60]];
const TWO: [string, number, number, Named, Named][] = [
  ['15 all of both', 225, 230, null, null],
  ['16 only September’s', 285, 230, null, [0, 60, 0, 0]],
  ['17 only October’s', 315, 320, [0, 90, 0, 0], null],
  ['18 one of September’s, and October’s', 275, 280, PART, null],
];
for (const [name, v43, before43, september, october] of TWO)
  row(name, async (t) => {
    const c = await begin('old', { '2026-09': A(40, 50), '2026-10': OCT });
    await c.record('2026-10', [0, v43]);
    await c.update();
    const both = '09 90 unrecorded, 10 60 unclear';
    t.equal(await c.unclear(), both, 'both are named, without an amount');
    t.equal(await c.named(), null, 'October');
    t.equal(await c.named('2026-09'), null, 'September');
    t.deepEqual(
      (await c.listed()).map((x: Any) => x.period),
      ['2026-10'],
      'no question about another month’s sales'
    );
    await c.record('2026-09', [0, before43]);
    if (before43 !== 320) await c.say22('2026-10', 'filed');
    t.equal(await c.unclear(), '', 'then both can be told');
    t.deepEqual(await c.named(), october, 'October then');
    t.deepEqual(await c.named('2026-09'), september, 'September then');
  });

row('two months of the same amount: which one was it?', async (t) => {
  const c = await begin('old', { '2026-09': A(60), '2026-10': OCT });
  await c.record('2026-10', [0, 315]);
  await c.update();
  t.equal(await c.unclear(), '09 60 unrecorded, 10 60 unclear');
  t.equal(await c.named(), null);
});

/** One was cancelled after the return: only named, with no amount. */
async function onlyNamed(t: test.Test, c: Any) {
  t.equal(await c.named(), null, 'no amount');
  for (const by of ['2026-11', 'calendar'])
    t.equal(await c.unclear(by), '10 papers 2 cancelled', by);
}

for (const kind of ['old', 'new'] as const) {
  row(`${kind} i: two records, each with a part`, async (t) => {
    const c = await begin(kind, {
      ...{ '2026-09': A(40, 50), '2026-10': [205, 150, [25, 35]] as Month },
    });
    await c.record('2026-09', [0, 280]);
    await c.record('2026-10', [0, 310], { in22: 280 });
    await c.update();
    t.deepEqual(await c.named('2026-09'), PART);
    t.deepEqual(await c.named(), asks(60, 25, 2));
    await c.say(['own', 'none'], '2026-09', '2026-09');
    t.deepEqual(await c.named('2026-09'), [0, 50, 0, 0]);
    t.deepEqual(await c.named(), asks(60, 25, 2), 'October as before');
  });

  row(`${kind} 19: in [37] of November, after the answer`, async (t) => {
    const c = await begin(kind, { '2026-10': A(40, 50) });
    await c.record('2026-10', [0, 280]);
    await c.update();
    await c.say(['own', 'none']);
    await c.record('2026-11', [0, 615, 50]);
    t.equal(await c.named('2026-10', '2026-12'), null);
  });

  row(`${kind} 17: in [37] of November, without an answer`, async (t) => {
    const c = await begin(kind, { '2026-10': A(40, 50) });
    await c.record('2026-10', [0, 280]);
    await c.update();
    await c.record('2026-11', [0, 615, 50]);
    t.equal(await c.named('2026-10', '2026-12'), null, 'that is the rest');
    t.equal(await c.line(), null, 'the calendar neither');
    await c.answer37('2026-11', 50);
    t.deepEqual(
      await c.named('2026-10', '2026-12'),
      PART,
      'f: it was for something else'
    );
  });

  row(`${kind} 20: the missing one is cancelled`, async (t) => {
    const c = await begin(kind, { '2026-10': C(40, 50) });
    await c.record('2026-10', [320, 0]);
    await c.update();
    await c.cancel('2026-10', 1);
    await onlyNamed(t, c);
    await c.say(['own', 'none']);
    await onlyNamed(t, c);
  });

  row(`${kind} d: said to be missing, then cancelled`, async (t) => {
    const c = await begin(kind, { '2026-10': C(40, 50) });
    await c.record('2026-10', [320, 0]);
    await c.update();
    await c.say(['own', 'none']);
    await c.cancel('2026-10', 1);
    await onlyNamed(t, c);
  });

  row(`${kind} 21: the one on it is cancelled`, async (t) => {
    const c = await begin(kind, { '2026-10': C(40, 50) });
    await c.record('2026-10', [320, 0]);
    await c.update();
    await c.cancel('2026-10', 0);
    await onlyNamed(t, c);
    await c.say(['own', 'none']);
    await onlyNamed(t, c);
  });

  row(`${kind} e: all on it, then one is cancelled`, async (t) => {
    const c = await begin(kind, { '2026-10': C(40, 50) });
    await c.record('2026-10', [370, 0]);
    await c.update();
    await c.say(['own', 'own']);
    await c.cancel('2026-10', 1);
    await onlyNamed(t, c);
  });

  row(`${kind} 22: one more is entered late`, async (t) => {
    const c = await begin(kind, { '2026-10': C(40, 50) });
    await c.record('2026-10', [320, 0]);
    await c.update();
    await c.late('2026-10-08', 45);
    t.deepEqual(await c.named(), PART);
    t.deepEqual(await c.sums(), [0, 45], 'the late one by its name');
    await c.say(['own', 'none']);
    t.deepEqual(await c.named(), [50, 0, 0, 0]);
    t.deepEqual(await c.sums(), [0, 95]);
  });

  row(`${kind} 23 and c: a supplementary return has a part`, async (t) => {
    const c = await begin(kind, { '2026-10': C(40, 50) });
    await c.record('2026-10', [280, 0]);
    await c.update();
    t.deepEqual(await c.named(), [90, 0, 0, 0]);
    await c.say(['none', 'none']);
    await c.record('2026-10', [320, 0], { kind: 'supplementary' });
    t.deepEqual(await c.named(), PART, 'the answer was for the first one');
    await c.say(['supplementary', 'none']);
    t.deepEqual(await c.named(), [50, 0, 0, 0]);
    await c.record('2026-10', [360, 0], { kind: 'supplementary' });
    t.deepEqual(await c.named(), asks(90, 80, 2), 'asked again');
  });

  row(`${kind} a, b: filed or corrected after the answer`, async (t) => {
    for (const more of [{ kind: 'supplementary' }, { kind: 'corrected' }]) {
      const c = await begin(kind, { '2026-10': C(40, 50) });
      await c.record('2026-10', [320, 0]);
      await c.update();
      await c.say(['own', 'none']);
      t.deepEqual(await c.named(), [50, 0, 0, 0]);
      await c.record('2026-10', [370, 0], more);
      t.equal(await c.named(), null, `nothing more after a ${more.kind}`);
      t.equal(await c.line(), null, 'nor in the calendar');
    }
  });
}

row('g: recorded after one on it was cancelled', async (t) => {
  const c = await begin('new', { '2026-10': C(40, 50) });
  await c.cancel('2026-10', 1);
  await c.record('2026-10', [370, 0]);
  t.deepEqual(await c.named(), asks(40, 90, 1));
  await c.say(['own']);
  t.equal(await c.named(), null);
  t.match(await c.differs(), /So 50 more VAT was filed .* nothing recorded/);
});

row('all on 33311, mistyped: no question', async (t) => {
  const c = await begin('new', { '2026-10': [130, 500, []] });
  await c.record('2026-10', [300, 0]);
  t.equal(await c.named(), null);
  t.deepEqual(await c.listed(), []);
});

row('VAT that waits below 33311 for 33311 itself: no old month', async (t) => {
  for (const [tax, isGone, asked] of [
    ['Chờ', false, null],
    ['Chờ', true, null],
    ['Dưới', false, '2026-10'],
    ['Dưới', true, '2026-10'],
  ] as const) {
    const c = await begin('old', { '2026-10': C() });
    const sale = await c.late('2026-10-08', 30, tax);
    if (isGone) await sale.cancel();
    await c.update();
    t.equal(await c.asked(), asked, `${tax}${isGone ? ', cancelled' : ''}`);
  }
});

row('a period that was over after the update: as all on 33311', async (t) => {
  const c = await begin('new', { '2026-10': C() });
  await c.record('2026-10', [280, 0]);
  await c.late('2026-11-10', 30);
  await c.record('2026-11', [0, 385]);
  t.equal(await c.named('2026-11', '2026-12'), null);
});

row('the words: no amount before the answer, and never twice', async (t) => {
  const c = await begin('old', { '2026-10': A(40, 50) });
  await c.record('2026-10', [0, 280]);
  await c.update();
  const before = await c.words('2026-11', 'FILED_LATER');
  t.match(before, /by 40 without, and by 50 with, the 90 of VAT on sales/);
  t.match(before, /don’t enter there what the return should have had/);
  t.doesNotMatch(before, /is to pay|too high|too low|\[37\]|no answer/);
  await c.say(['own']);
  t.match(await c.words('2026-11', 'FILED_LATER'), /So far 1 of 2 have no/);
  await c.say(['own', 'none']);
  const after = await c.words('2026-11', 'FILED_LATER');
  t.match(
    after,
    /As you said, .* is without 50 of .*33311-01\. Its credit was/
  );
  t.doesNotMatch(after, /If not|correct the record/);
  t.match(
    await c.words('2026-11', 'FILED_22_NOT_BOOKS'),
    /\[22\] stays as it is.*Don’t take this VAT off \[22\].*once only/
  );

  const pay = await begin('new', { '2026-10': C(40, 50) });
  await pay.record('2026-10', [320, 0]);
  await pay.say(['own', 'none']);
  t.match(
    await pay.words('2026-11', 'FILED_LATER'),
    /33311-01\. It was too low: 50 more is to pay/
  );

  // Recorded before the update, and none of it: the same warning.
  const none = await begin('old', { '2026-10': A(90) });
  await none.record('2026-10', [0, 320]);
  await none.update();
  t.match(
    await none.words('2026-11', 'FILED_22_NOT_BOOKS'),
    /\[22\] stays as it is/
  );
  await none.record('2026-11', [0, 705]);
  t.match(
    await none.words('2026-12', 'FILED_22_NOT_BOOKS'),
    /\[22\] stays as it is.*once only/,
    'also a month later'
  );
});

test('close', closeAll);
