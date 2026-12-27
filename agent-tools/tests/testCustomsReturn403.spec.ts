/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403 (Vietnam): the VAT return of a company that enters its customs
 * papers: the VAT is in [24] by its slip, the goods in [23] by the
 * declaration, [22] has only what a return had, and nothing is asked. Million
 * đồng; synthetic (shared rule 9).
 */
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { company, MONTHLY } from './carCompany381';
import { book, declare, slip } from './customsPapers403';
import { Any, closeAll } from './vatCompany287';
import type { Company } from './vatFiled403';

// A day on which August's and September's returns can still be filed on time.
pinClock('2026-09-10T03:00:00Z');

const lines = async (c: Company, period: string, input: Any = {}) => {
  const { ret, line } = await c.read(period, input);
  return {
    of: Object.fromEntries(
      ['22', '23', '24', '25', '40', '43'].map((id) => [id, line(id)])
    ),
    ret,
    codes: ret.issues.map((i: Any) => i.code) as string[],
  };
};
/** The supplier's bill, without VAT, and what customs asks for. */
const cleared = async (c: Company, n: number, day: string) => {
  const bill = await c.buy([[300, 1, '1561', '']], day);
  const entry = await c.entry(day, [
    ['1331', 33],
    ['33312', -33],
  ]);
  const declaration = await declare(c, n, day, [
    { value: 300, duty: 30, vat: 33, of: [bill, 0, 300] },
  ]);
  return { bill, entry, declaration };
};
const pays = (c: Company, day: string, vat: number) =>
  c.entry(day, [
    ['33312', vat],
    ['1121', -vat],
  ]);

test('403: the example of the issue: 17 to pay, not 50', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-08-20');
  const { entry, declaration } = await cleared(c, 1, '2026-08-05');
  const paid = await pays(c, '2026-08-06', 33);
  t.equal((await lines(c, '2026-08')).of['40'], 50, 'before its papers');

  await book(c, declaration, entry);
  await slip(c, declaration, 'S1', '2026-08-06', 33, paid);
  const aug = await lines(c, '2026-08');
  t.deepEqual(aug.of, { 22: 0, 23: 330, 24: 33, 25: 33, 40: 17, 43: 0 });
  t.notOk(aug.codes.includes('IMPORT_VAT_NOT_ON_RETURN'), String(aug.codes));
  t.notOk(aug.codes.includes('LEDGER_DIFFERS'), 'and it ties to the ledger');
  await closeAll();
  t.end();
});

test('403: cleared in August, paid in September', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-08-20');
  await c.sell(40, '2026-09-20');
  const { entry, declaration } = await cleared(c, 1, '2026-08-28');
  await book(c, declaration, entry);
  const aug = await lines(c, '2026-08');
  t.deepEqual(aug.of, { 22: 0, 23: 0, 24: 0, 25: 0, 40: 50, 43: 0 });
  t.equal(aug.ret.ledger.inputVat.importsApart, '33000000.00');
  t.notOk(aug.codes.includes('LEDGER_DIFFERS'));

  const waits = aug.ret.issues.find(
    (i: Any) => i.code === 'IMPORT_WAITS_FOR_SLIP'
  );
  t.deepEqual(
    [waits?.amount, waits?.declarations],
    ['33000000.00', [declaration.declarationNo]]
  );

  const paid = await pays(c, '2026-09-05', 33);
  await slip(c, declaration, 'S1', '2026-09-05', 33, paid);
  t.deepEqual((await lines(c, '2026-08')).of, aug.of, 'August stays');
  const sep = await lines(c, '2026-09');
  t.deepEqual(sep.of, { 22: 0, 23: 330, 24: 33, 25: 33, 40: 7, 43: 0 });
  t.notOk(sep.codes.includes('LEDGER_DIFFERS'));
  t.notOk(
    sep.codes.some((x) => x.startsWith('IMPORT_VAT')),
    String(sep.codes)
  );
  await closeAll();
  t.end();
});

test('403: a line of a bill, and a slip that is cancelled', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(90, '2026-08-20');
  // Two lines, and only the first one was cleared.
  const bill = await c.buy(
    [
      [300, 1, '1561', ''],
      [70, 1, '1561', ''],
    ],
    '2026-08-05'
  );
  const entry = await c.entry('2026-08-05', [
    ['1331', 33],
    ['33312', -33],
  ]);
  const d = await declare(c, 1, '2026-08-05', [
    { value: 300, duty: 30, vat: 33, of: [bill, 0, 300] },
  ]);
  await book(c, d, entry);
  const paid = await pays(c, '2026-08-10', 33);
  const made = await slip(c, d, 'S1', '2026-08-10', 33, paid);
  let aug = await lines(c, '2026-08');
  t.deepEqual([aug.of['23'], aug.of['24']], [400, 33], '330 declared, and 70');

  await made.cancel();
  aug = await lines(c, '2026-08');
  t.deepEqual([aug.of['23'], aug.of['24']], [70, 0]);
  t.ok(aug.codes.includes('IMPORT_WAITS_FOR_SLIP'));

  // The slip stands, and the entry that paid it doesn't: not paid.
  await slip(c, d, 'S1', '2026-08-10', 33, paid);
  t.equal((await lines(c, '2026-08')).of['24'], 33);
  await paid.cancel();
  aug = await lines(c, '2026-08');
  t.deepEqual([aug.of['23'], aug.of['24']], [70, 0]);
  t.ok(aug.codes.includes('IMPORT_WAITS_FOR_SLIP'));
  await closeAll();
  t.end();
});

test('403: a slip’s payment pays no import without papers', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(90, '2026-08-20');
  // The older one has no papers, and customs isn't paid for it.
  await c.entry('2026-08-01', [
    ['1331', 10],
    ['33312', -10],
  ]);
  const { entry, declaration } = await cleared(c, 1, '2026-08-05');
  await book(c, declaration, entry);
  const paid = await pays(c, '2026-08-10', 33);
  await slip(c, declaration, 'S1', '2026-08-10', 33, paid);
  const aug = await lines(c, '2026-08');
  const asked = aug.ret.issues.find(
    (i: Any) => i.code === 'IMPORT_VAT_NOT_ON_RETURN'
  );
  t.deepEqual([asked?.amount, asked?.unpaid], ['0.00', '10000000.00']);
  await closeAll();
  t.end();
});

test('403: a declared import beside one without papers', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(90, '2026-08-20');
  const { entry, declaration } = await cleared(c, 1, '2026-08-05');
  await book(c, declaration, entry);
  // Not declared, and one payment for both.
  const other = await c.entry('2026-08-07', [
    ['1331', 10],
    ['33312', -10],
  ]);
  const paid = await pays(c, '2026-08-10', 43);
  await slip(c, declaration, 'S1', '2026-08-10', 33, paid);
  const aug = await lines(c, '2026-08');
  t.equal(aug.of['24'], 33);
  const asked = aug.ret.issues.find(
    (i: Any) => i.code === 'IMPORT_VAT_NOT_ON_RETURN'
  );
  t.deepEqual(
    [asked?.amount, asked?.entries],
    ['10000000.00', [other.name]],
    'only the other one is named'
  );
  await closeAll();
  t.end();
});
