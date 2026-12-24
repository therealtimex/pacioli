/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 357 (finding M): "Earlier versions of Pacioli counted these sales
 * wrongly" is only for sales posted before the file was updated, not for one
 * of the same month posted since. Synthetic TT133 company.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { M, sameRateSetup, sell } from './sameRateSales299';
import { splitAt, updatedAt } from './vatReturnMoment';
import { setupVnTestFyo } from './vnFixture';

type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, subAccounts: false });

const issue = async (period: string, code: string) =>
  (
    (await invokeAgentTool(fyo, 'get_vat_return', { period })) as Any
  ).result.issues.find((i: Any) => i.code === code);
const told = async (period: string) => {
  const i = await issue(period, 'SALES_BESIDE_CHARGE');
  return (
    i && [
      i.documents,
      ...[i.netBefore, i.vatBefore, i.net, i.vat].map((v) => Number(v) / M),
    ]
  );
};
const doubtful = async (period: string) =>
  !!(await issue(period, 'EARLIER_PERIOD_CHANGED'));
const sale = (date: string) =>
  sell(fyo, date, ['VAT-10-OUT', 10], ['Charge10', 20]);
const later = () => new Promise((r) => setTimeout(r, 20));

test('357: only the sales posted before the update', async (t) => {
  await sameRateSetup(fyo);
  await updatedAt(fyo, '2000-01-15T05:00:00.000Z');
  const old = await sale('2026-09-05');
  await later();
  const moment = new Date().toISOString();
  await later();
  await sale('2026-07-06');
  await sale('2026-09-06');

  await splitAt(fyo, moment);
  t.equal(await told('2026-07'), undefined, 'July: none from before');
  t.notOk(await doubtful('2026-08'), 'so [22] of August isn’t doubtful');
  t.deepEqual(
    await told('2026-09'),
    [[old.name], 10.666667, -1, 10, 1],
    'September: the first alone, with its own figures'
  );
  t.ok(await doubtful('2026-10'), 'and [22] of October is');

  await splitAt(fyo);
  t.equal((await told('2026-09'))![0].length, 2, 'updated after both: both');
  t.ok(await doubtful('2026-08'));
});

closeTestFyo(fyo, __filename);
