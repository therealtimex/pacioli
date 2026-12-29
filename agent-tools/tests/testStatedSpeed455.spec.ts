/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 455: in a company that records no filed return, all months stay open.
 * A stated amount must not make the page or the tax calendar work out each of
 * them again and again.
 */
import test from 'tape';
import { getVatReturnTool } from '../tools/vatReturn';
import { closeAll } from './vatCompany287';
import { save } from './vatFiled403';
import { begin } from './vatPart427';
import { at } from './vatReturnMoment';

type Any = any;
const NOW = '2027-09-08T05:00:00.000Z';
const MONTHS = Array.from({ length: 13 }, (_, i) =>
  new Date(Date.UTC(2026, 7 + i, 1)).toISOString().slice(0, 7)
);

test('stated lines: each open return is worked out once', async (t) => {
  const c = (await begin('new', { '2026-08': [100, 90, []] })) as Any;
  await at<Any>(NOW, async () => {
    for (const m of MONTHS.slice(1)) {
      await c.bill(`${m}-05`, 1);
      await c.sale(`${m}-06`, 1.2, 'Chính');
    }
  });
  const tool = getVatReturnTool as Any;
  const run = tool.run;
  let runs = 0;
  tool.run = (...args: Any[]) => {
    runs++;
    return run.apply(tool, args);
  };
  const count = async () => {
    const out: number[] = [];
    for (const read of [
      () => c.read('get_vat_return', { period: MONTHS[12] }),
      () =>
        c.read('get_tax_calendar', {
          asOf: NOW.slice(0, 10),
          horizon: '13weeks',
        }),
    ]) {
      runs = 0;
      await at<Any>(NOW, read);
      out.push(runs);
    }
    return out;
  };
  try {
    const [first, before] = await count();
    t.comment(`nothing stated: ${first} and ${before}`);
    for (const stated of [1, 12]) {
      for (const period of MONTHS.slice(1, 1 + stated)) {
        const { status } = await at<Any>(NOW, () =>
          save(c, undefined, { vatLines: { period, lines: { '37': '30000' } } })
        );
        t.equal(status, 200);
      }
      const [page, calendar] = await count();
      // Each open return once more, and one for [22] of the first.
      const more = MONTHS.length + 1;
      t.ok(page <= first + more, `${stated} stated: the page, ${page}`);
      t.ok(calendar <= before + more, `${stated} stated: ${calendar}`);
    }
  } finally {
    tool.run = run;
  }
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
