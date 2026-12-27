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
import { imported } from './customsPapers403';
import { Any, closeAll } from './vatCompany287';
import { Company, customs, file } from './vatFiled403';

const M = 1e6;
const KINDS = ['plain', 'declared'] as const;
type Kind = typeof KINDS[number];
type Figures = Record<string, number>;

/** An import whose VAT is paid on its day, and how its payment is undone. */
async function importOf(c: Company, kind: Kind, n: number, day: string) {
  if (kind === 'plain') return customs(c, day, 10);
  await imported(c, n, day, 10);
  const slips = (await c.fyo.db.getAllRaw('CustomsSlip', {
    fields: ['name', 'slipNo'],
  })) as Any[];
  const { name } = slips.find((s) => s.slipNo === `S${n}`);
  return c.fyo.doc.getDoc('CustomsSlip', name);
}

/** All that a month names: for [38] above zero, for [37] below. */
async function named(c: Company, period: string) {
  const { ret } = await c.read(period);
  let later = 0;
  let imports = 0;
  const words: string[] = [];
  for (const x of ret.issues as Any[]) {
    if (x.code === 'FILED_LATER')
      for (const its of x.periods as Any[])
        later += (Number(its.favour) - Number(its.against)) / M;
    else if (x.code === 'IMPORT_VAT_LEFT_OUT') imports += Number(x.amount) / M;
    else if (x.code === 'IMPORT_VAT_IN_22') {
      const more = /have (\d+\.\d\d) more of VAT/.exec(String(x.message));
      imports += (more ? -Number(more[1]) : Number(x.amount)) / M;
    } else continue;
    words.push(String(x.message));
  }
  return { later, imports, all: later + imports, words: words.join('\n') };
}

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
      /The other 4000000\.00 is on no/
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
