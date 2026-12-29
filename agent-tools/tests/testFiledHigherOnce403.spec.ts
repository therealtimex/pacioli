/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403 (Vietnam): [37] or [38] was filed higher than what Pacioli had
 * named. The next return names it once, with the period, and says nothing of
 * what to do with it: only the owner knows what it was for. The form asks when
 * it is typed. No figure changes. Million đồng; synthetic (shared rule 9).
 */
import test from 'tape';
import {
  closeAll as closeDollars,
  company as dollarCompany,
} from './taxCalendar393Kit';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { company, MONTHLY } from './carCompany381';
import { Company, file } from './vatFiled403';
import { invokeAgentTool } from '../invoke';
import { checkNamed } from './namedAgrees455';
import { vatFiledPage } from '../vat/setVatFiled';

const of = (credit: number) => ({
  '40': Math.max(-credit, 0),
  '43': Math.max(credit, 0),
});
const bill = (c: Company, vat: number, date: string) =>
  c.buy([[vat * 10, 1, '6422']], date);
const saver =
  (t: test.Test, c: Company) =>
  async (period: string, f: Any, more: Any = {}) => {
    const r = await file(c, period, f, more);
    if (r.status !== 200)
      t.fail(`${period}: ${JSON.stringify(r).slice(0, 300)}`);
  };
/** The notice's lines, its words, and the return's figures. */
async function read(c: Company, period: string) {
  const { issue, line } = await c.read(period);
  const its = issue('FILED_HIGHER');
  return {
    higher: ((its?.higher ?? []) as Any[]).map((x) => [
      its.period,
      x.line,
      Number(x.amount) / 1e6,
    ]),
    text: String(its?.message ?? ''),
    later: String(issue('FILED_LATER')?.message ?? ''),
    figures: ['22', '37', '38', '40', '43'].map(line),
  };
}

for (const line of ['37', '38'] as const)
  test(`403: a [${line}] higher than named is named once`, async (t) => {
    for (const [named, filed, higher] of [
      [0, 3, 3],
      [7, 10, 3],
      [7, 7, 0],
      [7, 4, 0],
    ]) {
      const c = await company(MONTHLY);
      const save = saver(t, c);
      await bill(c, 100, '2026-07-03');
      await save('2026-07', of(100));
      if (named)
        await (line === '37'
          ? c.sell(named, '2026-07-20')
          : bill(c, named, '2026-07-20'));
      const page = (await vatFiledPage(c.fyo, '2026-08')) as Any;
      t.equal(Number(page.now.most[line]) / 1e6, named, 'what the form has');
      const credit = 100 + (line === '38' ? filed : -filed);
      await save('2026-08', { [line]: filed, ...of(credit) });
      const name = `${named} named, ${filed} filed`;
      const all = higher ? [['2026-08', line, higher]] : [];
      const sep = await read(c, '2026-09');
      t.deepEqual(sep.higher, all, name);
      t.deepEqual(sep.figures, [credit, 0, 0, 0, credit], 'no figure has it');
      const form = (await vatFiledPage(c.fyo, '2026-09')) as Any;
      t.equal(
        form.now.asks[line],
        // Not said what it was for: a sale stays named, a bill waits.
        named && named !== filed && line === '37' ? `${named}000000.00` : null,
        name
      );
      t.deepEqual((await read(c, '2026-08')).higher, [], 'not on its own');
      if (higher)
        t.match(
          sep.text,
          line === '37'
            ? /it can be right\..*you may have paid too much\. Don’t change/
            : /it can be right\..*accountant soon: that return may have been too low/
        );
      // With no record for September, October names nothing it could be for.
      t.deepEqual(
        (await read(c, '2026-10')).higher,
        filed === named ? [] : [['2026-08', line, filed]],
        'all of it, until the next one'
      );
      await save('2026-09', {
        [line]: Math.max(named - filed, 0),
        ...of(credit),
      });
      t.deepEqual((await read(c, '2026-10')).higher, [], 'then no more');
      await closeAll();
    }
    t.end();
  });

test('403: a [37] or [38] that is asked about isn’t named twice', async (t) => {
  const c = await company(MONTHLY);
  const save = saver(t, c);
  await bill(c, 100, '2026-07-03');
  await save('2026-07', of(100));
  await save('2026-08', { '37': 4, '38': 3, ...of(99) });
  t.deepEqual((await read(c, '2026-09')).higher, [
    ['2026-08', '37', 4],
    ['2026-08', '38', 3],
  ]);
  await bill(c, 3, '2026-07-20');
  const sep = await read(c, '2026-09');
  t.match(
    sep.later,
    /\[38\] of the return for 2026-08 has 3000000\.00, and you haven’t said/
  );
  t.deepEqual(sep.higher, [['2026-08', '37', 4]], 'the other line still is');
  await closeAll();
  t.end();
});

test('403: where Pacioli couldn’t have named it, and rounding', async (t) => {
  const c = await company(MONTHLY);
  const save = saver(t, c);
  await bill(c, 100, '2026-07-03');
  const first = (await vatFiledPage(c.fyo, '2026-07')) as Any;
  t.equal(first.now.most, undefined, 'the first record: nothing is known yet');
  await save('2026-07', { '38': 5, ...of(105) });
  t.deepEqual((await read(c, '2026-08')).higher, []);
  await save('2026-08', { '38': 0.000999, ...of(105) });
  t.deepEqual((await read(c, '2026-09')).higher, [], '999 đồng');
  await save('2026-09', { '38': 0.001, ...of(105) });
  t.deepEqual((await read(c, '2026-10')).higher, [['2026-09', '38', 0.001]]);
  await closeAll();
  t.end();
});

test('403: a car’s part of [37] was named', async (t) => {
  for (const more of [0, 5]) {
    const c = await company(MONTHLY);
    const save = saver(t, c);
    await bill(c, 1, '2026-07-03');
    await save('2026-07', of(1));
    const car = await c.buy([[2000]]);
    await save('2026-08', of(201));
    await c.answer(car, [2000]);
    await c.send({ bill: car.name, period: '2026-08', enteredIn: '2026-09' });
    const page = (await vatFiledPage(c.fyo, '2026-09')) as Any;
    t.equal(page.now.most['37'], '40000000.00');
    await save('2026-09', { '37': 40 + more, ...of(161 - more) });
    t.deepEqual(
      (await read(c, '2026-10')).higher,
      more ? [['2026-09', '37', 5]] : []
    );
  }
  await closeAll();
  t.end();
});

test('403: only a part of it is asked about', async (t) => {
  for (const line of ['37', '38'] as const) {
    const c = await company(MONTHLY);
    const save = saver(t, c);
    const late = (vat: number) =>
      line === '38' ? bill(c, vat, '2026-07-20') : c.sell(vat, '2026-07-20');
    await bill(c, 100, '2026-07-03');
    await save('2026-07', of(100));
    await save('2026-08', { [line]: 5, ...of(line === '38' ? 105 : 95) });
    await late(2);
    const sep = await read(c, '2026-09');
    t.deepEqual(sep.higher, [['2026-08', line, 3]], 'the rest of it');
    t.match(
      sep.text,
      /^\[3[78]\] .* beside what is asked about above\. If that/
    );
    await late(3.0005);
    t.deepEqual((await read(c, '2026-09')).higher, [], 'then all of it');
  }
  await closeAll();
  t.end();
});

test('403: a part of it is asked about for two months', async (t) => {
  const c = await company(MONTHLY);
  const save = saver(t, c);
  await bill(c, 100, '2026-07-03');
  await save('2026-07', of(100));
  await save('2026-08', of(100));
  await save('2026-09', { '38': 5, ...of(105) });
  await bill(c, 2, '2026-07-20');
  await bill(c, 2, '2026-08-20');
  t.deepEqual((await read(c, '2026-10')).higher, [['2026-09', '38', 1]]);
  await closeAll();
  t.end();
});

test('403: a supplementary return that is higher', async (t) => {
  for (const line of ['37', '38'] as const) {
    const sign = line === '38' ? 1 : -1;
    const c = await company(MONTHLY);
    const save = saver(t, c);
    await bill(c, 100, '2026-07-03');
    await save('2026-07', of(100));
    await save('2026-08', of(100));
    await save('2026-09', of(100));
    t.deepEqual((await read(c, '2026-10')).higher, []);
    await save(
      '2026-08',
      { [line]: 3, ...of(100 + 3 * sign) },
      { kind: 'supplementary', record: 2, filedOn: '2026-10-12' }
    );
    const oct = await read(c, '2026-10');
    t.match(oct.later, /The supplementary return for 2026-08 (raised|lowered)/);
    t.deepEqual(oct.higher, [['2026-08', line, 3]], 'though a later one is');
    t.match(
      oct.text,
      /same amount is in what the supplementary return changed/
    );
    t.ok(oct.text.endsWith(`into [${line}] of the return being made.`));
    t.doesNotMatch(oct.text, /Don’t change the return being made/);
    // On a return since: neither of the two is said any more.
    await save('2026-10', { [line]: 3, ...of(100 + 3 * sign) });
    const nov = await read(c, '2026-11');
    t.deepEqual([nov.later, nov.higher], ['', []]);

    // Higher from the first: what the supplementary one changed is another.
    const d = await company(MONTHLY);
    const again = saver(t, d);
    await bill(d, 100, '2026-07-03');
    await again('2026-07', of(100));
    await again('2026-08', { [line]: 3, ...of(100 + 3 * sign) });
    await again(
      '2026-08',
      { [line]: 3, ...of(100 + 8 * sign) },
      { kind: 'supplementary', record: 2, filedOn: '2026-10-12' }
    );
    const sep = await read(d, '2026-09');
    t.deepEqual(sep.higher, [['2026-08', line, 3]]);
    t.match(sep.text, /Don’t change the return being made for it by yourself/);

    // It is new, but by something else [43] went the other way, or less.
    for (const by of [-7, 2]) {
      const e = await company(MONTHLY);
      const third = saver(t, e);
      await bill(e, 100, '2026-07-03');
      await third('2026-07', of(100));
      await third('2026-08', of(100));
      await third(
        '2026-08',
        { [line]: 3, ...of(100 + by * sign) },
        { kind: 'supplementary', record: 2, filedOn: '2026-10-12' }
      );
      const other = await read(e, '2026-09');
      t.deepEqual(other.higher, [['2026-08', line, 3]]);
      t.match(other.text, /Don’t change the return being made for it/, `${by}`);
    }
  }
  await closeAll();
  t.end();
});

test('403: a part of it came with a supplementary return', async (t) => {
  for (const line of ['37', '38'] as const) {
    const sign = line === '38' ? 1 : -1;
    const run = async (first: number, then: number, sep: boolean) => {
      const c = await company(MONTHLY);
      const save = saver(t, c);
      const f = (n: number) => ({ [line]: n, ...of(100 + n * sign) });
      await bill(c, 100, '2026-07-03');
      await save('2026-07', of(100));
      await save('2026-08', f(first));
      if (sep) await save('2026-09', of(100 + first * sign));
      const more = { kind: 'supplementary', record: 2, filedOn: '2026-10-12' };
      await save('2026-08', f(then), more);
      return { c, save, at: await read(c, sep ? '2026-10' : '2026-09') };
    };
    for (const sep of [false, true]) {
      const { c, save, at } = await run(2, 5, sep);
      const name = `[${line}] 2, then 5, September ${sep ? 'too' : 'not yet'}`;
      t.deepEqual(at.higher, [['2026-08', line, 5]], name);
      t.match(at.later, /(raised|lowered) .*3000000\.00/);
      t.match(at.text, /3000000\.00 of it is in what the supplementary return/);
      t.match(at.text, /know what the 5000000\.00 was for, ask/);
      t.ok(at.text.endsWith(`into [${line}] of the return being made.`));
      t.doesNotMatch(at.text, /Don’t change/, 'not the opposite');
      if (!sep) continue;
      await save('2026-10', { [line]: 3, ...of(100 + 5 * sign) });
      t.deepEqual((await read(c, '2026-11')).higher, [], 'on a return since');
    }
    // Nothing new came with it, or only rounding: the usual words, once.
    for (const then of [2, 2.0009, 1]) {
      const { at } = await run(2, then, false);
      t.deepEqual(at.higher, [['2026-08', line, then]]);
      t.match(at.text, /Don’t change the return being made for it by yourself/);
      t.deepEqual((await run(2, then, true)).at.higher, [], `${then}: no more`);
      await closeAll();
    }
  }
  await closeAll();
  t.end();
});

test('403: books in another currency', async (t) => {
  const c = (await dollarCompany('USD')) as Any;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const save = saver(t, c);
  await c.invoice(false, '2026-07-05', 50e6);
  await save('2026-07', of(45));
  await c.invoice(false, '2026-08-05', 50e6);
  const page = (await vatFiledPage(c.fyo, '2026-08')) as Any;
  t.ok(page.now, 'the form is there');
  t.equal(page.now.most, undefined, 'and doesn’t ask');
  await save('2026-08', { '38': 3, ...of(93) });
  const { result } = await invokeAgentTool(c.fyo, 'get_vat_return', {
    period: '2026-09',
  });
  checkNamed(result);
  const codes = ((result as Any).issues as Any[]).map((x) => x.code);
  t.notOk(codes.includes('FILED_HIGHER'), codes.join(', '));
  await closeDollars();
  await closeAll();
  t.end();
});
