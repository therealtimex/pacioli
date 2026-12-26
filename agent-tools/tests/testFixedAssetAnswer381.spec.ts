/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 381 (v0.4.64's check, finding BL): registering an asset answers with
 * the register as at today, not with its whole life as scheduled. Synthetic.
 */
import test from 'tape';
import { companyToday } from 'models/companyTimeZone';
import { addDays } from 'regional/vnTaxDeadlines';
import { Any, closeAll, make } from './vatCompany287';

test('issue 381: a new asset, as the register has it today', async (t) => {
  const c = await make('tt133');
  const today = await companyToday(c.fyo);
  const register = async (code: string, inServiceDate: string) => {
    const answer = (await c.write('create_fixed_asset', {
      code,
      name: 'Máy',
      inServiceDate,
      cost: '120000000',
      usefulLifeMonths: 60,
      assetAccount: c.acc('2111'),
      accumulatedDepreciationAccount: c.acc('2141'),
      depreciationExpenseAccount: c.acc('6422'),
    })) as Any;
    const view = await c.read('get_fixed_asset_register', { asOf: today });
    const { asOf, ...line } = answer;
    t.equal(asOf, today);
    t.deepEqual(
      line,
      view.assets.find((a: Any) => a.asset === code),
      'the same as the register says today'
    );
    return line;
  };
  // In use for 90 days: between two and four months of 2,000,000 each.
  const used = await register('TSCD-1', addDays(today, -90));
  const scheduled = Number(used.scheduledToDate);
  t.ok(scheduled >= 4_000_000 && scheduled <= 8_000_000, `${scheduled}`);
  t.equal(used.status, 'In service');
  t.equal(Number(used.netBookValue), 120_000_000, 'nothing is booked yet');

  const later = await register('TSCD-2', addDays(today, 40));
  t.equal(Number(later.scheduledToDate), 0);
  t.equal(later.status, 'Not in service', 'it isn’t in use yet');
});

test('issue 381: closes', async (t) => {
  await closeAll();
  t.pass('closed');
});
