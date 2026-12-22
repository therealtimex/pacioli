/**
 * Issue 279 (task wo1): the line under a VAT book for what an older copy may
 * show. Only for what was posted before this company's file was updated, by
 * the mark in its PatchRun. Synthetic companies (rule 9).
 */
import test from 'tape';
import { VAT_MOVES_NOT_PAID } from '../books/correctedTax';
import { invokeAgentTool } from '../invoke';
import type { Any, Co } from './heldVatCompany';
import {
  closeAll,
  company,
  FROM,
  TO,
  under,
  updatedNow,
} from './heldVatCompany';

const at = { way: 'new' as const, date: '2026-08-03', net: 100000, off: 0 };
const lines = async (c: Co, id: string, from = FROM, to = TO) =>
  under(await c.book(id, from, to));

test('a refund posted before the update has the line, one after it hasn’t', async (t) => {
  for (const [id, group, kind] of [
    ['VN-S1-DNSN', ['revenuePercent', 'revenuePercent'], 'payable'],
    ['VN-S2a-DNSN', ['revenuePercent', 'taxableIncome'], 'paid'],
    ['VN-S3b-DNSN', ['deduction', 'taxableIncome'], 'paid'],
  ] as [string, [string, string], string][]) {
    const c = await company('micro', FROM, TO, group);
    const first = await c.pay({ ...at, held: true });
    const second = await c.pay({ ...at, net: 60000, held: true });
    await c.refund({ of: first, date: '2026-08-10' });
    t.deepEqual(await lines(c, id), [], `${id}: a new company, no line`);
    // The file is updated between the two refunds, whenever that is: a
    // company that updates late is judged by its own day.
    await updatedNow(c.fyo);
    await c.refund({ of: second, date: '2026-08-11' });
    t.deepEqual(
      await lines(c, id),
      [[kind, '10000.00']],
      `${id}: the first only`
    );
    t.deepEqual(
      await lines(c, id, FROM, '2026-08-09'),
      [],
      `${id}: a period without it, no line`
    );
    await updatedNow(c.fyo);
    t.deepEqual(
      await lines(c, id),
      [[kind, '16000.00']],
      `${id}: updated after both`
    );
  }
});

test('the line says the day in the company’s zone, in words, in the CSV too', async (t) => {
  const c = await company('micro', FROM, TO, ['deduction', 'taxableIncome']);
  const p = await c.pay({ ...at, held: true });
  await c.refund({ of: p, date: '2026-08-10' });
  // 20:00 UTC on 31 December is 1 January in Vietnam.
  await updatedNow(c.fyo, new Date('2030-12-31T20:00:00.000Z'));
  const [line] = (await c.book('VN-S3b-DNSN', FROM, TO)).sections[0]
    .correctedTax as Any[];
  t.equal(line.updatedOn, '2031-01-01', 'the day in Vietnam');
  t.equal(
    line.words.en,
    "Corrected: before Pacioli was updated for this company on 2031-01-01, this book showed the period's VAT and the VAT paid 10000.00 higher. The closing amount is the same. Keep any copy you signed. If that year's statements were already filed, ask your accountant to correct and explain it in the books of the year you found it."
  );
  const { csv } = (
    await invokeAgentTool(c.fyo, 'get_accounting_book', {
      book: 'VN-S3b-DNSN',
      fromDate: FROM,
      toDate: TO,
      format: 'csv',
    })
  ).result as Any;
  t.ok(csv.includes(line.words.local), 'the CSV, in Vietnamese');
  t.ok(csv.includes('Corrected: before Pacioli was updated'), 'and English');

  await c.fyo.db.delete('PatchRun', VAT_MOVES_NOT_PAID);
  t.deepEqual(
    await lines(c, 'VN-S3b-DNSN'),
    [],
    'no mark in the file: nothing is claimed'
  );
});

test('teardown', closeAll);
