/**
 * Issue 319: who pays VAT or income tax as a percentage of revenue on a day,
 * by the owner's answers; an answer that is missing isn't a no. Synthetic.
 */
import test from 'tape';
import { taxOnRevenueOn } from '../taxOnRevenue';
import { closeAll, group, make } from './vatCompany287';

const method = (value: string, effectiveFrom: string) => ({
  vatMethod: { method: value, effectiveFrom },
});
const no = { vat: false, income: false, unknown: [] };

test('a company: by the VAT method in force that day', async (t) => {
  const c = await make('tt133');
  t.deepEqual(
    await taxOnRevenueOn(c.fyo, '2026-08-05'),
    { vat: null, income: false, unknown: ['vatMethod'] },
    'nobody has said it'
  );
  await c.set(method('deduction', '2026-03-01'));
  t.deepEqual(
    (await taxOnRevenueOn(c.fyo, '2026-02-28')).unknown,
    ['vatMethod'],
    'an answer from a later day doesn’t count'
  );
  t.deepEqual(await taxOnRevenueOn(c.fyo, '2026-03-01'), no);
  await c.set(method('direct', '2026-07-01'));
  t.deepEqual(await taxOnRevenueOn(c.fyo, '2026-06-30'), no, 'until then');
  t.deepEqual(await taxOnRevenueOn(c.fyo, '2026-07-01'), {
    vat: true,
    income: false,
    unknown: [],
  });
});

test('a micro-enterprise: by its tax group', async (t) => {
  const none = await make('micro');
  t.deepEqual(await taxOnRevenueOn(none.fyo, '2026-08-05'), {
    vat: null,
    income: null,
    unknown: ['microTaxGroup'],
  });
  for (const [n, vat, income] of [
    [1, true, true],
    [2, true, false],
    [3, false, true],
    [4, false, false],
  ] as const) {
    const c = await make('micro', group(n));
    t.deepEqual(
      await taxOnRevenueOn(c.fyo, '2026-08-05'),
      { vat, income, unknown: [] },
      `group ${n}`
    );
  }
});

test('a household business and a landlord: VAT always', async (t) => {
  for (const type of ['household', 'landlord']) {
    const c = await make(type);
    t.deepEqual(
      await taxOnRevenueOn(c.fyo, '2026-08-05'),
      { vat: true, income: null, unknown: [] },
      type
    );
  }
});

test('a cooperative: both answers, the second by year', async (t) => {
  const c = await make('cooperative');
  t.deepEqual((await taxOnRevenueOn(c.fyo, '2026-08-05')).unknown, [
    'vatMethod',
    'cooperativeChoice',
  ]);
  await c.set(method('deduction', '2026-01-01'));
  for (const eligible of [true, false, null]) {
    await c.set({
      cooperativeRevenueChoice: {
        year: 2026,
        eligible,
        lines: [],
        interest: [],
      },
    });
    t.deepEqual(
      await taxOnRevenueOn(c.fyo, '2026-08-05'),
      {
        vat: false,
        income: eligible,
        unknown: eligible === null ? ['cooperativeChoice'] : [],
      },
      String(eligible)
    );
  }
  t.deepEqual(
    (await taxOnRevenueOn(c.fyo, '2027-01-05')).unknown,
    ['cooperativeChoice'],
    'another year asks again'
  );
});

test('outside Vietnam: nothing', async (t) => {
  const c = await make(null);
  c.fyo.singles.SystemSettings!.countryCode = 'us';
  t.deepEqual(await taxOnRevenueOn(c.fyo, '2026-08-05'), no);
});

test('close', closeAll);
