/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403: VAT on imports that a return moved in [37] or [38], and that a
 * supplementary return for the import's own month then changes as well. The
 * [22] that goes on has it from the later return, so it is named once at most:
 * twice only where the supplementary one had tax to pay, which was paid too.
 * With and without customs papers. Amounts in million đồng.
 */
import test from 'tape';
import { company, MONTHLY } from './carCompany381';
import { importOf, KINDS, named } from './importTwice403';
import { Any, closeAll } from './vatCompany287';
import { fileSaid as file } from './vatFiled403';

type Figures = Record<string, number>;

const start = async (t: test.Test) => {
  const c = await company(MONTHLY);
  let record = 0;
  const save = async (period: string, f: Figures, more: Any = {}) => {
    const r = await file(c, period, f, more);
    record += 1;
    t.equal(r.status, 200, `${period} recorded`);
    return record;
  };
  const again = (period: string, f: Figures, was: number, on: string) =>
    save(period, f, { kind: 'supplementary', record: was, filedOn: on });
  return { c, save, again };
};

for (const kind of KINDS) {
  test(`403 twice, ${kind}: [37], then the supplementary return`, async (t) => {
    const { c, save, again } = await start(t);
    const its = await importOf(c, kind, 1, '2026-07-10');
    const july = await save('2026-07', { '40': 0, '43': 10, '24a': 10 });
    await its.cancel();
    t.equal((await named(c, '2026-08')).all, -10, 'asked once');
    await save('2026-08', { '37': 10, '40': 0, '43': 0, '24a': 0 });
    t.equal((await named(c, '2026-09')).words, '');
    const unsaid = await file(
      c,
      '2026-07',
      { '40': 0, '43': 0 },
      { kind: 'supplementary', record: july, filedOn: '2026-09-25' }
    );
    t.equal(unsaid.status, 400, 'the last record had [24a]: it is asked for');
    t.match(unsaid.payload.error, /24a/);
    await again('2026-07', { '40': 0, '43': 0, '24a': 0 }, july, '2026-09-25');
    t.equal((await named(c, '2026-09')).words, '', 'and not once more');
    await save('2026-09', { '40': 0, '43': 0, '24a': 0 });
    t.equal((await named(c, '2026-10')).words, '', 'nor in the month after');
    await closeAll();
    t.end();
  });

  test(`403 twice, ${kind}: a part in [37]`, async (t) => {
    const { c, save, again } = await start(t);
    const its = await importOf(c, kind, 1, '2026-07-10');
    const july = await save('2026-07', { '40': 0, '43': 10, '24a': 10 });
    await its.cancel();
    await save('2026-08', { '37': 6, '40': 0, '43': 4, '24a': 0 });
    t.match(
      (await named(c, '2026-09')).words,
      /before you file the other 4000000\.00\./
    );
    await again('2026-07', { '40': 0, '43': 0, '24a': 0 }, july, '2026-09-25');
    t.equal((await named(c, '2026-09')).all, -4, 'the rest, once');
    await save('2026-09', { '37': 4, '40': 0, '43': 0, '24a': 0 });
    t.equal((await named(c, '2026-10')).words, '');
    await closeAll();
    t.end();
  });

  test(`403 twice, ${kind}: [37], then tax paid with the supplementary return`, async (t) => {
    const { c, save, again } = await start(t);
    await c.sell(50, '2026-07-05');
    const its = await importOf(c, kind, 1, '2026-07-10');
    const july = await save('2026-07', { '40': 40, '43': 0, '24a': 10 });
    await its.cancel();
    await save('2026-08', { '37': 10, '40': 10, '43': 0, '24a': 0 });
    await again('2026-07', { '40': 50, '43': 0, '24a': 0 }, july, '2026-09-25');
    const sept = await named(c, '2026-09');
    t.equal(sept.all, 10, 'paid twice: back in [38]');
    t.match(sept.words, /10000000\.00 for 2026-07 was given back twice/);
    await save('2026-09', { '38': 10, '40': 0, '43': 10, '24a': 0 });
    t.equal((await named(c, '2026-10')).words, '');
    await closeAll();
    t.end();
  });

  test(`403 twice, ${kind}: a late bill on the same supplementary return`, async (t) => {
    const { c, save, again } = await start(t);
    const its = await importOf(c, kind, 1, '2026-07-10');
    const july = await save('2026-07', { '40': 0, '43': 10, '24a': 10 });
    await its.cancel();
    await save('2026-08', { '37': 10, '40': 0, '43': 0, '24a': 0 });
    await c.buy([[100, 1, '6422']], '2026-07-20');
    t.equal((await named(c, '2026-09')).all, 10, 'the bill, for [38]');
    await again('2026-07', { '40': 0, '43': 10, '24a': 0 }, july, '2026-09-25');
    t.equal((await named(c, '2026-09')).all, 10, 'still the bill');
    await closeAll();
    t.end();
  });

  test(`403 twice, ${kind}: [38], then the supplementary return`, async (t) => {
    const { c, save, again } = await start(t);
    await importOf(c, kind, 1, '2026-07-10');
    const july = await save('2026-07', { '40': 0, '43': 0, '24a': 0 });
    t.equal((await named(c, '2026-08')).all, 10);
    await save('2026-08', { '38': 10, '40': 0, '43': 10, '24a': 0 });
    t.equal((await named(c, '2026-09')).words, '');
    await again(
      '2026-07',
      { '40': 0, '43': 10, '24a': 10 },
      july,
      '2026-09-25'
    );
    t.equal((await named(c, '2026-09')).words, '', 'no two sentences');
    await closeAll();
    t.end();
  });

  test(`403 twice, ${kind}: [38], then less tax with the supplementary return`, async (t) => {
    const { c, save, again } = await start(t);
    await c.sell(50, '2026-07-05');
    await importOf(c, kind, 1, '2026-07-10');
    const july = await save('2026-07', { '40': 50, '43': 0, '24a': 0 });
    await save('2026-08', { '38': 10, '40': 0, '43': 10, '24a': 0 });
    await again(
      '2026-07',
      { '40': 40, '43': 0, '24a': 10 },
      july,
      '2026-09-25'
    );
    const sept = await named(c, '2026-09');
    t.equal(sept.all, -10, 'deducted twice');
    t.match(sept.words, /10000000\.00 for 2026-07 was deducted twice/);
    await closeAll();
    t.end();
  });

  test(`403 twice, ${kind}: the return that had it in [38], filed again without`, async (t) => {
    const { c, save, again } = await start(t);
    const its = await importOf(c, kind, 1, '2026-07-10');
    await save('2026-07', { '40': 0, '43': 0, '24a': 0 });
    const august = await save('2026-08', {
      '38': 10,
      '40': 0,
      '43': 10,
      '24a': 0,
    });
    await its.cancel();
    t.equal((await named(c, '2026-09')).all, -10);
    await save('2026-09', { '37': 10, '40': 0, '43': 0, '24a': 0 });
    t.equal((await named(c, '2026-10')).words, '');
    await again(
      '2026-08',
      { '40': 0, '43': 0, '24a': 0 },
      august,
      '2026-10-25'
    );
    t.equal((await named(c, '2026-10')).words, '', 'September had it back');
    await save('2026-10', { '40': 0, '43': 0, '24a': 0 });
    t.equal((await named(c, '2026-11')).words, '', 'nor in the month after');
    await closeAll();
    t.end();
  });

  test(`403 twice, ${kind}: the supplementary return first`, async (t) => {
    const { c, save, again } = await start(t);
    const its = await importOf(c, kind, 1, '2026-07-10');
    const july = await save('2026-07', { '40': 0, '43': 10, '24a': 10 });
    await its.cancel();
    await again('2026-07', { '40': 0, '43': 0, '24a': 0 }, july, '2026-08-25');
    t.equal((await named(c, '2026-08')).all, -10);
    await save('2026-08', { '37': 10, '40': 0, '43': 0, '24a': 0 });
    t.equal((await named(c, '2026-09')).words, '');
    await closeAll();
    t.end();
  });

  test(`403 twice, ${kind}: two supplementary returns, one before [37]`, async (t) => {
    const { c, save, again } = await start(t);
    const its = await importOf(c, kind, 1, '2026-07-10');
    const july = await save('2026-07', { '40': 0, '43': 0, '24a': 0 });
    const with10 = { '40': 0, '43': 10, '24a': 10 };
    const next = await again('2026-07', with10, july, '2026-08-25');
    t.equal((await named(c, '2026-08')).all, 10);
    await save('2026-08', { '38': 10, '40': 0, '43': 10, '24a': 0 });
    await its.cancel();
    t.equal((await named(c, '2026-09')).all, -10);
    await save('2026-09', { '37': 10, '40': 0, '43': 0, '24a': 0 });
    t.equal((await named(c, '2026-10')).words, '');
    await again('2026-07', { '40': 0, '43': 0, '24a': 0 }, next, '2026-10-25');
    t.equal((await named(c, '2026-10')).all, 0, 'nothing is left');
    await closeAll();
    t.end();
  });

  test(`403 twice, ${kind}: two months, and one [37] for one of them`, async (t) => {
    const { c, save, again } = await start(t);
    const one = await importOf(c, kind, 1, '2026-07-10');
    const two = await importOf(c, kind, 2, '2026-08-10');
    const july = await save('2026-07', { '40': 0, '43': 10, '24a': 10 });
    const august = await save('2026-08', { '40': 0, '43': 20, '24a': 10 });
    await two.cancel();
    await save('2026-09', { '37': 10, '40': 0, '43': 10, '24a': 0 });
    await one.cancel();
    t.equal((await named(c, '2026-10')).all, -10);
    const none = { '40': 0, '43': 0, '24a': 0 };
    await again('2026-07', none, july, '2026-10-25');
    t.equal((await named(c, '2026-10')).all, -10, 'the other one, still');
    await again('2026-08', { ...none, '43': 10 }, august, '2026-10-25');
    t.equal((await named(c, '2026-10')).all, -10, 'and once');
    await save('2026-10', { '37': 10, ...none });
    t.equal((await named(c, '2026-11')).all, 0);
    await closeAll();
    t.end();
  });
}

test('close', async (t) => {
  await closeAll();
  t.end();
});
