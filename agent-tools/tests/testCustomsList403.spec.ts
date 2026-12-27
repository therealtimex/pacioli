/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403 (Vietnam): the purchase list with declared imports adds up to [23]
 * and [24] of the return. Million đồng; synthetic (shared rule 9).
 */
import test from 'tape';
import { parseCsv } from 'models/bank/csv';
import { pinClock } from 'tests/pinClock';
import { invokeAgentTool } from '../invoke';
import { parseVatList } from '../imports/vatInvoices';
import { company, MONTHLY } from './carCompany381';
import { book, declare, slip } from './customsPapers403';
import { Any, closeAll } from './vatCompany287';
import type { Company } from './vatFiled403';

pinClock('2026-10-05T03:00:00Z');

const LAST: Record<string, string> = {
  '2026-08': '31',
  '2026-09': '30',
};
const listed = async (c: Company, period: string, more: Any = {}) =>
  (
    await invokeAgentTool(c.fyo, 'get_vat_invoice_list', {
      kind: 'purchase',
      fromDate: `${period}-01`,
      toDate: `${period}-${LAST[period]}`,
      ...more,
    })
  ).result as Any;
const same = async (t: Any, c: Company, period: string, why: string) => {
  const list = await listed(c, period);
  const { line } = await c.read(period);
  const total = list.imports?.total ?? list.total;
  t.deepEqual(
    [Number(total.net) / 1e6, Number(total.vat) / 1e6],
    [line('23'), line('24')],
    `${why}, ${period}: [23] and [24]`
  );
  return list;
};

test('403: the purchase list with imports is [23] and [24]', async (t) => {
  const c = await company(MONTHLY);
  await c.buy([[100, 1]], '2026-08-03');
  t.notOk((await same(t, c, '2026-08', 'no import')).imports, 'as before');

  // On one bill: 300 of goods declared, cleared in August, paid in September.
  const bill = await c.buy([[300, 1, '1561', '']], '2026-08-28');
  const entry = await c.entry('2026-08-28', [
    ['1331', 33],
    ['33312', -33],
  ]);
  const d = await declare(c, 1, '2026-08-28', [
    { value: 300, duty: 30, vat: 33, of: [bill, 0, 300] },
  ]);
  t.notOk(
    (await same(t, c, '2026-08', 'not booked')).imports,
    'its bill counts'
  );
  await book(c, d, entry);
  const paid = await c.entry('2026-09-05', [
    ['33312', 33],
    ['1121', -33],
  ]);
  await slip(c, d, 'S1', '2026-09-05', 33, paid);
  // And one without VAT at import, such as a free line.
  const free = await declare(c, 2, '2026-09-10', [{ value: 20, vat: 0 }]);

  const aug = await same(t, c, '2026-08', 'the slip is September’s');
  t.deepEqual([aug.imports.rows, aug.imports.onBills], [[], '300000000.00']);
  const sep = await same(t, c, '2026-09', 'by its slip');
  t.deepEqual(
    sep.imports.rows.map((r: Any) => [
      r.declaration,
      r.slip,
      r.day,
      r.period,
      Number(r.net) / 1e6,
      Number(r.vat) / 1e6,
    ])[0],
    [d.declarationNo, 'S1', '2026-09-05', '2026-09', 330, 33]
  );
  t.equal(free.docstatus ?? 1, 1);

  // The list's own rows stay bills, and as a file it comes back as bills only.
  t.equal(sep.rows.length, 0);
  const { csv } = await listed(c, '2026-09', { format: 'csv' });
  t.match(csv, /Tờ khai hải quan 107000000001 .*330000000\.00/);
  const augCsv = (await listed(c, '2026-08', { format: 'csv' })).csv as string;
  t.match(augCsv, /-300000000\.00/, 'what the bill has is taken off');
  for (const [text, bills] of [
    [csv as string, 0],
    [augCsv, 2],
  ] as const) {
    const back = parseVatList(parseCsv(text), 'purchase');
    // The bills have no number here, so each is named; no import line is.
    t.deepEqual([back.invoices.length, back.badRows.length], [0, bills]);
  }
  await closeAll();
  t.end();
});

test('403: month end names what is on no return', async (t) => {
  const c = await company(MONTHLY);
  const open = async (toDate: string) => {
    const { result } = await invokeAgentTool(c.fyo, 'get_period_close_check', {
      fromDate: `${toDate.slice(0, 7)}-01`,
      toDate,
    });
    const r = result as Any;
    return {
      of: r.importsOpen?.map((i: Any) => [
        i.code,
        Number(i.amount) / 1e6,
        i.declarations,
      ]),
      ready: r.ready,
      words: r.importsOpen?.map((i: Any) => i.message).join(' '),
    };
  };
  t.equal((await open('2026-08-31')).of, undefined, 'no import: nothing');
  const d = await declare(c, 1, '2026-08-28', [{ value: 330, vat: 33 }]);
  const no = d.declarationNo;
  const before = await open('2026-08-31');
  t.deepEqual(before.of, [['IMPORT_WAITS_FOR_ENTRY', 33, [no]]]);
  t.equal((await open('2026-07-31')).of, undefined, 'not of a month before');

  const entry = await c.entry('2026-08-28', [
    ['1331', 33],
    ['33312', -33],
  ]);
  await book(c, d, entry);
  const waits = await open('2026-08-31');
  t.deepEqual(waits.of, [['IMPORT_WAITS_FOR_SLIP', 33, [no]]]);
  t.doesNotMatch(waits.words, /this return/, 'nobody looks at a return here');
  t.equal(waits.ready, true, 'a reminder only');

  const paid = await c.entry('2026-09-05', [
    ['33312', 33],
    ['1121', -33],
  ]);
  await slip(c, d, 'S1', '2026-09-05', 33, paid);
  t.equal((await open('2026-09-30')).of, undefined, 'on September’s return');
  await closeAll();
  t.end();
});
