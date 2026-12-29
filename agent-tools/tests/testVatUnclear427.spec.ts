/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 427: returns of before the update, with a month between that isn't
 * recorded, or recorded out of order. Only a record whose filed [22] is known
 * tells an amount; elsewhere the VAT and its month are named, nothing more.
 * By hand, in thousands: rows 31 to 41 and a to k of the table.
 */
import test from 'tape';
import { handleApprovalsRequest } from '../approverHttp';
import { nextActionId, recordApproverAction } from '../selfApproval';
import { ANSWER_VAT_FILED } from '../vat/filedAnswers';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { begin, Filed, H, Month } from './vatPart427';
import { at } from './vatReturnMoment';

const [AUG, SEP, OCT, NOV] = ['2026-08', '2026-09', '2026-10', '2026-11'];
type Books = Record<string, Month>;
type Row = {
  row: string;
  months: Books;
  /** Recorded by the older version, in this order. */
  old: [string, Filed][];
  /** Named without an amount on November's return, and in the calendar. */
  says: string;
  /** What is to pay, and for [37], by month. */
  pay?: Record<string, number[]>;
  /** What the owner then says of October's sales, and what is left. */
  then?: [string[], string];
};
const R31: Books = {
  [AUG]: [130, 410, [90]],
  [SEP]: [100, 250, []],
  [OCT]: [220, 410, [40, 50]],
};
const R33: Books = {
  [AUG]: [130, 410, [90]],
  [SEP]: [100, 250, []],
  [OCT]: [180, 490, []],
};
const R36: Books = {
  [SEP]: [730, 410, [40, 50]],
  [OCT]: [205, 150, []],
};
const ROWS: Row[] = [
  {
    row: '31',
    months: R31,
    old: [
      [AUG, [370, 0]],
      [OCT, [280, 0]],
    ],
    says: '10 90 unclear',
    then: [['own', 'own'], ''],
  },
  {
    row: '32',
    months: R31,
    old: [
      [AUG, [370, 0]],
      [OCT, [230, 0]],
    ],
    says: '10 90 unclear',
    then: [['own', 'none'], '10 50 said'],
  },
  {
    row: '33',
    months: R33,
    old: [
      [AUG, [280, 0]],
      [OCT, [310, 0]],
    ],
    says: '',
    pay: { [AUG]: [90, 0, 0, 0] },
  },
  {
    row: '34',
    months: {
      [AUG]: [360, 100, [11]],
      [SEP]: [240, 10, []],
      [OCT]: [380, 80, []],
    },
    old: [
      [AUG, [0, 260]],
      [OCT, [0, 790]],
    ],
    says: '',
    pay: { [AUG]: [0, 11, 0, 0] },
  },
  {
    row: '35',
    months: R33,
    old: [
      [AUG, [280, 0]],
      [SEP, [150, 0]],
      [OCT, [310, 0]],
    ],
    says: '',
    pay: { [AUG]: [90, 0, 0, 0] },
  },
  ...([285, 335, 375] as const).map((v43, i) => ({
    row: `3${6 + i}`,
    months: R36,
    old: [[OCT, [0, v43]]] as [string, Filed][],
    says: '09 90 unrecorded',
  })),
  {
    row: '39',
    months: { ...R36, [OCT]: [205, 150, [60]] },
    old: [[OCT, [0, 375]]],
    says: '09 90 unrecorded, 10 60 unclear',
    then: [['none'], '09 90 unrecorded, 10 60 said'],
  },
];
const never = /nothing recorded here says why|record needs correcting/;

for (const { row, months, old, says, pay = {}, then } of ROWS)
  test(`row ${row}`, async (t) => {
    const c = await begin('old', months);
    for (const [m, figures] of old) await c.record(m, figures);
    await c.update();
    t.equal(await c.unclear(), says, 'November’s return');
    t.equal(await c.unclear('2026-12'), says, 'December’s');
    t.equal(await c.unclear('calendar'), says, 'the calendar');
    for (const m of [AUG, SEP, OCT]) {
      t.deepEqual(await c.named(m), pay[m] ?? null, `${m}: the amount`);
      t.equal(await c.line(m), pay[m]?.[0] || null, `${m}: the line`);
    }
    t.doesNotMatch(await c.words(OCT, 'FILED_DIFFERS'), never, 'not mistyped');
    if (then) {
      await c.say(then[0]);
      t.equal(await c.unclear(), then[1], 'after the answers');
      t.deepEqual(await c.named(OCT), null, 'and still no amount');
    }
  });

test('row 40: two records, each with its own answers', async (t) => {
  const c = await begin('old', {
    [AUG]: [730, 410, [40, 50]],
    [SEP]: [205, 150, [60]],
    [OCT]: [205, 150, [20]],
  });
  await c.record(OCT, [0, 330]);
  await c.record(SEP, [0, 275]);
  await c.update();
  // By hand: October showed 320 + 55 in [22], and September ended with 275.
  const [aug, which] = ['08 90 unrecorded', '10 [22] 375/275'];
  t.equal(await c.unclear(), `${aug}, 09 60 unclear, 10 20 unclear, ${which}`);
  t.deepEqual(
    (await c.listed(SEP)).map((x: Any) => x.period),
    [SEP],
    'only its own month’s sales are asked about'
  );
  await c.say(['own'], SEP, SEP);
  await c.say(['none'], OCT, OCT);
  t.equal(await c.unclear(), `${aug}, 10 20 said, ${which}`, 'both hold');
  await c.say22(OCT, 'filed');
  t.equal(await c.unclear(), aug, 'October is clear');
  t.deepEqual(await c.named(OCT), [0, 20, 0, 0], 'its 20, by hand');
  t.equal(await c.in22(NOV), 330, '[22] by the record just before');
});

test('row 41: the older version’s [22] was filed', async (t) => {
  const books = async (sep: number) => {
    const c = await begin('old', R36);
    await c.record(OCT, [0, 375]);
    await c.update();
    await c.record(SEP, [0, sep]);
    return c;
  };
  const c = await books(230);
  t.equal(await c.unclear(), '10 [22] 320/230', 'which one had it?');
  t.equal(await c.unclear('calendar'), '10 [22] 320/230');
  t.equal(await c.named(SEP), null, 'September had both');
  await c.say22(OCT, 'shown');
  t.equal(await c.unclear(), '10 [22] 320/230 wrong');
  t.match(
    await c.words(NOV, 'FILED_22_NOT_CARRIED'),
    /wrong by 90.*\[37\]/,
    'the amount, and where it goes'
  );
  t.doesNotMatch(await c.words(OCT, 'FILED_DIFFERS'), never);
  // By hand: 375 + 505 - 120 = 760, less the 90 in [37].
  await c.record(NOV, [0, 670, 90], { in22: 375 });
  t.equal(await c.unclear('2026-12'), '', 'ends with that [37]');
  t.equal(await c.unclear('calendar'), '');
  await c.undo(NOV);
  t.equal(await c.unclear(), '10 [22] 320/230 wrong', 'and is back without');
  await c.say22(OCT, 'filed');
  t.equal(await c.unclear(), '', 'said otherwise');

  const again = await books(230);
  await again.undo(OCT);
  await again.record(OCT, [0, 375], { in22: 230 });
  t.equal(await again.unclear(), '10 [22] 320/230 wrong', 'saved again');
  t.doesNotMatch(await again.words(OCT, 'FILED_DIFFERS'), never);

  const same = await books(320);
  t.equal(await same.unclear(), '', '38, September recorded: clear at once');
  t.deepEqual(await same.named(SEP), [0, 90, 0, 0], 'September’s 90');
  t.equal(await same.named(OCT), null);

  const typed = await begin('old', R36);
  await typed.record(OCT, [0, 375]);
  await typed.update();
  await typed.undo(OCT);
  await typed.record(OCT, [0, 375], { in22: 320 });
  t.equal(await typed.unclear(), '09 90 unrecorded', '320 typed as filed');
  await typed.record(SEP, [0, 230]);
  t.equal(await typed.unclear(), '10 [22] 320/230 wrong', 'and it wasn’t');
});

test('f, g: taken back and saved again', async (t) => {
  const again = async (row: Row, sep?: Filed, in22 = 0) => {
    const c = await begin('old', row.months);
    for (const [m, figures] of row.old) await c.record(m, figures);
    await c.update();
    if (sep) await c.record(SEP, sep);
    await c.undo(OCT);
    await c.record(OCT, row.old[row.old.length - 1][1], { in22 });
    return c;
  };
  const by = (row: string) => ROWS.find((x) => x.row === row) as Row;
  for (const sep of [[150, 0] as Filed, undefined]) {
    const how = sep ? 'September recorded' : 'September not recorded';
    const c31 = await again(by('31'), sep);
    t.equal(await c31.unclear(), '', `31, ${how}`);
    t.equal(await c31.named(OCT), null, 'nothing to pay');
    const c32 = await again(by('32'), sep);
    t.ok(((await c32.named(OCT)) as Any)?.asks, `32, ${how}: asks`);
    await c32.say(['own', 'none']);
    t.deepEqual(await c32.named(OCT), [50, 0, 0, 0], '50 to pay');
  }
});

test('a, b, e, h: what is entered or cancelled later', async (t) => {
  const one: Books = { [SEP]: [100, 250, []], [OCT]: [130, 410, [90]] };
  const a = await begin('old', one);
  await a.record(SEP, [150, 0]);
  await a.record(OCT, [370, 0]);
  await a.update();
  await a.late(`${OCT}-20`, 30);
  t.equal(await a.unclear(), '', 'a: a late sale of October');
  t.deepEqual(await a.sums(), [0, 30]);
  await a.late(`${AUG}-20`, 7);
  t.equal(await a.unclear(), '', 'b: one of August, before all of them');
  t.deepEqual(await a.sums(), [0, 30], 'October stays');

  const e = await begin('old', one);
  await e.record(SEP, [150, 0]);
  await e.record(OCT, [280, 0]);
  await e.update();
  t.deepEqual(await e.named(OCT), [90, 0, 0, 0]);
  await e.cancel(OCT, 0);
  t.equal(
    await e.unclear(),
    '10 papers 1 cancelled',
    'e: the only one is cancelled'
  );
  t.equal(await e.named(OCT), null);

  const h = await begin('old', { [OCT]: [200, 100, []] });
  await h.update();
  const was = await h.in22(NOV);
  t.equal(was, 100);
  await h.late(`${OCT}-20`, 30);
  t.equal(await h.in22(NOV), 70, 'h: October isn’t an old month by it');
  t.equal(await h.unclear(), '');
});

test('c, d, i, j', async (t) => {
  const c = await begin('old', R33);
  for (const [m, f] of ROWS.find((x) => x.row === '35')?.old ?? [])
    await c.record(m, f);
  await c.update();
  await c.record(OCT, [310, 0], { kind: 'corrected' });
  t.equal(await c.unclear(), '', 'd: a typing correction');
  await c.undo(AUG);
  t.equal(await c.unclear(), '08 90 unrecorded', 'c: only August');
  t.equal(await c.in22(NOV), 0, '[22] as filed');

  const i = await begin('old', R36);
  await i.record(OCT, [0, 375]);
  await i.update();
  t.equal(await i.in22(NOV), 375);
  t.equal(await i.in22('2026-12'), null, 'i: not over a month without one');

  const j = await begin('old', R31);
  await j.record(AUG, [370, 0]);
  await j.record(OCT, [230, 0]);
  await j.update();
  await j.say(['own', 'none']);
  t.equal(await j.unclear(), '10 50 said');
  await j.record(OCT, [280, 0], { kind: 'supplementary' });
  t.equal(await j.unclear(), '10 90 unclear', 'j: asked again');
  await j.say(['own', 'supplementary']);
  t.equal(await j.unclear(), '');
});

test('f: with a supplementary return, and with [37] of a later one', async (t) => {
  const old = ROWS.find((x) => x.row === '32') as Row;
  const c = await begin('old', old.months);
  for (const [m, figures] of old.old) await c.record(m, figures);
  await c.update();
  await c.undo(OCT);
  await c.record(OCT, [230, 0]);
  await c.say(['own', 'none']);
  t.deepEqual(await c.named(OCT), [50, 0, 0, 0]);
  await c.record(OCT, [280, 0], { kind: 'supplementary' });
  t.equal(await c.named(OCT), null, 'the supplementary return has the 50');

  const d = await begin('old', R33);
  for (const [m, f] of ROWS.find((x) => x.row === '35')?.old ?? [])
    await d.record(m, f);
  await d.update();
  await d.record(NOV, [0, 295], { in22: 0 });
  t.deepEqual(await d.named(AUG, '2026-12'), [90, 0, 0, 0]);
  await d.record(NOV, [0, 385], { kind: 'corrected' });
  t.deepEqual(await d.named(AUG, '2026-12'), [90, 0, 0, 0]);
});

test('k: row 34, and the 11 is in a later [37]', async (t) => {
  const { months, old } = ROWS.find((x) => x.row === '34') as Row;
  const c = await begin('old', months);
  for (const [m, figures] of old) await c.record(m, figures);
  await c.update();
  // By hand: 790 + 505 - 120 = 1,175, less the 11.
  await c.record(NOV, [0, 1164, 11], { in22: 790 });
  t.equal(await c.named(AUG, '2026-12'), null, 'the amount ends');
  t.equal(await c.unclear('2026-12'), '');
  await c.answer37(NOV, 11);
  t.deepEqual(await c.named(AUG, '2026-12'), [0, 11, 0, 0], 'not for this');
});

test('Q6: such VAT before July 2026', async (t) => {
  const c = await begin('old', { '2026-06': [130, 410, [90]], [OCT]: H() });
  await c.update();
  const june = '06 90 before';
  t.equal(await c.unclear(OCT), june, 'the last one over at the update');
  t.equal(await c.unclear(NOV), june, 'and the next');
  t.equal(await c.unclear('calendar'), june);
  t.equal(await c.unclear(SEP), '', 'not on one that was filed long ago');
  t.match(
    await c.words(NOV, 'SALES_VAT_MAYBE_NOT_FILED'),
    /Up to 2026-06 the books have 90 .*keeps only \[43\]/
  );
  const old = await begin('old', { '2026-06': [130, 410, [90]], [OCT]: H() });
  await old.record(OCT, [100, 0]);
  await old.update();
  t.equal(await old.unclear(OCT), '', 'filed before the update');
  t.equal(await old.unclear(NOV), june);

  await c.record(OCT, [100, 0]);
  t.equal(await c.unclear(NOV), '', 'recorded: said once');
  t.equal(await c.unclear('calendar'), '');
});

/** Row 41: [22] of October is asked about, 320 or 230. */
const asked22 = async () => {
  const c = await begin('old', R36);
  await c.record(OCT, [0, 375]);
  await c.update();
  await c.record(SEP, [0, 230]);
  return c;
};
const WHICH = '10 [22] 320/230';

/** September [43] 230 where Pacioli showed 320; October filed by `had`. */
const wrong22 = async (
  main: number,
  v: Filed,
  { sep = [40, 50], as230 = [0, 230] as Filed, oct = [] as number[] } = {}
) => {
  const c = await begin('old', {
    [SEP]: [730, 410, sep],
    [OCT]: [205, main, oct],
  });
  await c.record(OCT, v);
  await c.update();
  await c.record(SEP, as230);
  return c;
};
const further = { kind: 'supplementary' };
const mistyped = /nothing recorded here says why/;

test('a wrong [22] in a month with tax to pay', async (t) => {
  // By hand: 900 - 205 - 230 = 465, and 375 was filed with 320 in [22].
  for (const isFirst of [true, false]) {
    const c = await wrong22(900, [375, 0]);
    const why = isFirst ? 'answer first' : 'return first';
    if (!isFirst) await c.record(OCT, [465, 0], further);
    await c.say22(OCT, 'shown');
    if (isFirst) {
      const its = await c.words(NOV, 'FILED_22_NOT_CARRIED');
      t.match(its, /90 more is to pay for 2026-10\. .*supplementary/);
      t.match(its, /not into \[37\]/);
      t.doesNotMatch(its, /goes into/);
      t.equal(await c.net(OCT), 465, 'the page has the right [22]');
      await c.record(OCT, [465, 0], further);
    }
    t.equal(await c.unclear(), '', `${why}: ends`);
    t.equal(await c.unclear('calendar'), '', why);
    t.equal(await c.named(OCT), null, `${why}: no [38]`);
    t.doesNotMatch(await c.words(OCT, 'FILED_DIFFERS'), mistyped, why);
    await c.undo(OCT);
    t.equal(await c.unclear(), '10 [22] 320/230 wrong', `${why}: taken back`);
  }
});

test('a wrong [22]: from a credit to tax, and what isn’t for it', async (t) => {
  // By hand: 475 - 205 - 320 = -50, right 40: 40 to pay, 50 less credit.
  const c = await wrong22(475, [0, 50]);
  await c.say22(OCT, 'shown');
  const its = await c.words(NOV, 'FILED_22_NOT_CARRIED');
  t.match(
    its,
    /, 40 more is to pay for 2026-10.*other 50 goes into \[37\].* This notice ends/
  );
  await c.record(OCT, [40, 0], further);
  t.equal(await c.unclear(), '');
  t.deepEqual(await c.named(OCT), { favour: 0, against: 50 }, 'the credit');
  t.doesNotMatch(await c.words(OCT, 'FILED_DIFFERS'), mistyped);

  const first = await wrong22(475, [0, 50]);
  await first.say22(OCT, 'shown');
  // [37] has the 50: 50 + 505 - 120 = 435, less 50.
  await first.record(NOV, [0, 385, 50], { in22: 50 });
  const left = await first.words('2026-12', 'FILED_22_NOT_CARRIED');
  t.match(left, /, 40 more is to pay for 2026-10/);
  t.doesNotMatch(left, /The other/, 'only the tax is left');
  await first.record(OCT, [40, 0], further);
  t.equal(await first.unclear('2026-12'), '');
  t.equal(await first.named(OCT, '2026-12'), null, 'nothing twice');

  // A sale found late, on a return that leaves [22] as it was.
  const other = await wrong22(900, [375, 0]);
  await other.say22(OCT, 'shown');
  await other.late('2026-10-20', 30, 'Chính');
  await other.record(OCT, [405, 0], further);
  t.equal(await other.unclear(), '10 [22] 320/230 wrong', 'still wrong');
});

test('missing VAT below 33311 that a later [22] from the books was without', async (t) => {
  // October was filed with 320 in [22], and September first without its 90.
  const c = await wrong22(150, [0, 375], { sep: [90], as230: [0, 320] });
  t.deepEqual(await c.named(SEP), [0, 90, 0, 0]);
  await c.record(SEP, [0, 230], further);
  for (const by of [NOV, '2026-12'])
    t.equal(await c.all(SEP, by), 90, `${by}: still for [37]`);
  t.equal(await c.unclear(), '');
  // By hand: 375 + 505 - 120 = 760, less the 90 in [37].
  await c.record(NOV, [0, 670, 90], { in22: 375 });
  t.equal(await c.all(SEP, '2026-12'), 0, 'and only once');
});

test('a credit note on a supplementary return, before a wrong [22]', async (t) => {
  // September [43] 71 without its credit note of 11; October had 90 in [22].
  const c = await begin('old', {
    [SEP]: [240, 150, [-11, 19]],
    [OCT]: [130, 420, []],
  });
  await c.record(OCT, [200, 0]);
  await c.update();
  await c.record(SEP, [0, 71]);
  await c.say22(OCT, 'shown');
  await c.say(['none', 'own'], SEP, SEP);
  t.equal(await c.all(SEP), -11);
  await c.record(SEP, [0, 82], further);
  await c.say(['own', 'own'], SEP, SEP);
  t.equal(await c.all(SEP), -11, 'for [38]');
  t.equal(await c.unclear(), '10 [22] 90/71 wrong');
});

test('two corrections on one supplementary return', async (t) => {
  // By hand: 900 + 20 - 205 - 230 = 485, and 375 was filed.
  const c = await wrong22(900, [375, 0], { oct: [20] });
  await c.say22(OCT, 'shown');
  t.deepEqual(await c.named(OCT), [20, 0, 0, 0]);
  t.match(await c.words(NOV, 'FILED_22_NOT_CARRIED'), /90 more is to pay/);
  await c.record(OCT, [485, 0], further);
  t.equal(await c.unclear(), '');
  t.equal(await c.named(OCT), null);
  t.equal(await c.line(OCT), null);
  t.doesNotMatch(await c.words(OCT, 'FILED_DIFFERS'), mistyped);
});

test('saved again: a wrong [22] and a part of the sales', async (t) => {
  const months: Books = {
    [SEP]: [730, 410, [40, 50]],
    [OCT]: [205, 150, [15, 25, 60]],
  };
  // By hand: 150 + 15 + 60 - 205 - 320 = -300.
  const c = await begin('old', months);
  await c.record(OCT, [0, 300]);
  await c.update();
  await c.record(SEP, [0, 230]);
  await c.undo(OCT);
  await c.record(OCT, [0, 300]);
  await c.say(['own', 'none', 'own'], OCT, OCT);
  t.equal(await c.unclear(), '10 [22] 320/230 wrong');
  t.deepEqual(await c.named(OCT), [0, 25, 0, 0]);
  t.doesNotMatch(await c.words(OCT, 'FILED_DIFFERS'), mistyped);
});

test('saved again with [22] as typed: nothing is said of it', async (t) => {
  // By hand: 350 was shown, 310 filed; 40 - 20 + 40 - 200 - 310 = -450.
  const c = await begin('old', {
    [AUG]: [300, 0, []],
    [SEP]: [60, 10, [40]],
    [OCT]: [200, 40, [-20, 40, 40]],
  });
  await c.record(AUG, [0, 300]);
  await c.record(OCT, [0, 450]);
  await c.update();
  await c.undo(OCT);
  await c.record(OCT, [0, 450], { in22: 310 });
  t.equal(await c.unclear(), '09 40 unrecorded', 'before the answers');
  await c.say(['own', 'own', 'none'], OCT, OCT);
  t.equal(await c.unclear(), '09 40 unrecorded', 'as large as the sale');
  t.deepEqual(await c.named(OCT), [0, 40, 0, 0]);
});

test('a [22] that was too low, in a month with tax', async (t) => {
  // September is found to have 500 in [43]: 900 - 205 - 500 = 195.
  const c = await wrong22(900, [375, 0], { as230: [0, 500] });
  t.equal(await c.unclear(), '10 [22] 320/500');
  await c.say22(OCT, 'shown');
  const its = await c.words(NOV, 'FILED_22_NOT_CARRIED');
  t.match(its, /180 less is to pay for 2026-10.*not into \[38\]/);
  t.doesNotMatch(its, /interest/);
  await c.record(OCT, [195, 0], further);
  t.equal(await c.unclear(), '');
  t.equal(await c.named(OCT), null, 'no [37]');
});

test('a wrong [22] beside sales of the same VAT', async (t) => {
  const c = await wrong22(900, [375, 0], { oct: [90] });
  await c.say22(OCT, 'shown');
  t.deepEqual(await c.named(OCT), [90, 0, 0, 0], 'the sale isn’t on it');
  await c.record(OCT, [465, 0], further);
  t.equal(
    await c.unclear(),
    '10 90 unclear, 10 [22] 320/230 wrong',
    'the 90 can be either'
  );
  await c.say(['none'], OCT, OCT);
  t.equal(await c.unclear(), '', 'it was for [22]');
  t.deepEqual(await c.named(OCT), [90, 0, 0, 0], 'so the sale is missing');
  await c.say(['own'], OCT, OCT);
  t.equal(await c.unclear(), '10 [22] 320/230 wrong', 'it was the sale');
  t.equal(await c.named(OCT), null);
});

test('the answer on [22]: only the owner gives it', async (t) => {
  const c = await asked22();
  const its = (await c.listed(OCT)).find((x: Any) => x.in22);
  const { of, period, way } = its;
  const send = (approverKind: string, token = TOKEN) =>
    at('2026-12-28T05:00:00.000Z', () =>
      handleApprovalsRequest(
        {
          ...{ method: 'POST', action: 'settings', query: {} },
          body: {
            vatAnswered: { period, places: [{ of, period, way, at: 'none' }] },
            ...{ approverId: 'Ai', approverKind, reason: 'test' },
          },
          headers: { authorization: `Bearer ${token}` },
        } as Any,
        { getFyo: () => c.fyo } as Any
      )
    ) as Promise<Any>;
  const { status, payload } = await send('delegate');
  t.notEqual(status, 200);
  t.match(JSON.stringify(payload), /OWNER_ONLY/, 'no Delegate');
  t.equal((await send('human', 'an-agent-token')).status, 401, 'no agent');
  t.equal(await c.unclear(), WHICH, 'nothing was saved');
  t.equal((await send('human')).status, 200);
  t.equal(await c.unclear(), `${WHICH} wrong`);
});

test('the answer on [22]: taken back like the others', async (t) => {
  const c = await asked22();
  const { of, period, way } = (await c.listed(OCT)).find((x: Any) => x.in22);
  for (const had of ['shown', 'filed'] as const) {
    await c.say22(OCT, had);
    t.notEqual(await c.unclear(), WHICH, `said: ${had}`);
    await c.answer({ period, places: [{ of, period, way, at: 'open' }] });
    t.equal(await c.unclear(), WHICH, 'taken back: asked again');
  }
  await c.say22(OCT, 'filed');
  await c.undo(OCT);
  await c.record(OCT, [0, 375], { in22: 320 });
  t.equal(await c.unclear(), `${WHICH} wrong`, 'not beside another record');
});

test('an answer of a kind that this version doesn’t know', async (t) => {
  const c = await asked22();
  const read = async () => [
    await c.unclear(),
    await c.unclear('calendar'),
    await c.in22(NOV),
    await c.named(SEP),
    await c.words(OCT, 'FILED_DIFFERS'),
    await c.listed(OCT),
  ];
  const before = await read();
  const its = (await c.listed(OCT)).find((x: Any) => x.in22);
  await at('2026-12-28T05:00:00.000Z', async () => {
    const place = {
      ...{ of: 'later/2026-10', period: OCT, way: its.way, vat: '90000' },
      ...{ at: 'none', beside: its.beside },
    };
    await recordApproverAction(
      c.fyo,
      {
        ...{ action: ANSWER_VAT_FILED, approverId: 'Chủ' },
        ...{ approverKind: 'human', reason: 'test' },
        detail: { answered: { period: OCT, places: [place], seen: [] } },
      },
      {
        ...{ id: await nextActionId(c.fyo), token: TOKEN },
        ...{ rulesVersion: null, rulesHash: null },
      }
    );
  });
  t.deepEqual(await read(), before, 'changes nothing');
});

test('quarters: the one before July 2026, and one that can’t tell', async (t) => {
  const c = await begin(
    'old',
    { '2026-06': [730, 410, [90]], [AUG]: [205, 150, [60]] },
    { taxFilingFrequency: { stretches: [{ from: '2026-07', months: 3 }] } }
  );
  await c.record('2026-Q3', [0, 285]);
  await c.update();
  const [before, q3] = ['Q2 90 before', 'Q3 60 unclear'];
  t.equal(await c.unclear('calendar'), `${before}, ${q3}`);
  t.equal(await c.unclear('2026-Q4'), `${before}, ${q3}`);
  t.equal(await c.unclear('2026-Q3'), q3, 'it is recorded');
  t.equal(await c.named('2026-Q3', '2026-Q4'), null, 'no amount');
  // By hand: 320 of credit before, or 230 with the 90. It was filed with 285:
  // 230 and 55, so with none of its own 60.
  await c.undo('2026-Q3');
  await c.record('2026-Q3', [0, 285], { in22: 230 });
  t.equal(await c.unclear('calendar'), '', 'recorded since the update');
  t.deepEqual(await c.named('2026-Q3', '2026-Q4'), [0, 60, 0, 0]);
});

test('the words: named, and no amount to pay', async (t) => {
  const { months, old } = ROWS.find((x) => x.row === '39') as Row;
  const c = await begin('old', months);
  for (const [m, figures] of old) await c.record(m, figures);
  await c.update();
  const its = await c.words(NOV, 'SALES_VAT_MAYBE_NOT_FILED');
  t.match(its, /have 90 of VAT on sales for 2026-09 .*33311-01/);
  t.match(its, /Then record the return for 2026-09 as you filed it/);
  t.match(its, /have 60 .* for 2026-10.*say of each sale/);
  t.match(its, /same day as on the return you filed/);
  t.doesNotMatch(its, /is to pay|\[37\]|\[38\]|\bissue\b/);
  const other = await begin('old', R36);
  await other.record(OCT, [0, 285]);
  await other.update();
  t.match(
    await other.words(OCT, 'FILED_DIFFERS'),
    /90 more VAT was filed .*this period or an earlier one/
  );
});
test('close', closeAll);
