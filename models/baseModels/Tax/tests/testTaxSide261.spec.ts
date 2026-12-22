/**
 * Issue 261: which side a tax template is for (Tax/taxSide.ts). The packs'
 * own say it in their name; a company's own by the accounts it posts to, in
 * Vietnam and Singapore. Whatever can't be told is not known, and then
 * nothing is refused. Synthetic companies.
 */
import type { Fyo } from 'fyo';
import { counterpartOf } from 'models/baseModels/Tax/counterpartTax';
import { taxSideOf } from 'models/baseModels/Tax/taxSide';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';

type Row = [account: string, rate: number, paymentAccount?: string];

function check(
  country: string,
  run: (t: test.Test, fyo: Fyo) => Promise<void>
) {
  test(`261: a tax's side, ${country}`, async (t) => {
    const fyo = getTestFyo();
    try {
      const options = await resolveSetupWizardOptions(fyo, {
        country,
        companyName: `Synthetic ${country}`,
        fiscalYearStart: '2026-01-01',
      });
      await setupInstance(':memory:', options, fyo);
      await run(t, fyo);
    } finally {
      await fyo.close();
    }
  });
}

async function template(fyo: Fyo, name: string, rows: Row[]) {
  await fyo.doc
    .getNewDoc('Tax', {
      name,
      details: rows.map(([account, rate, payment_account]) => ({
        account,
        rate,
        ...(payment_account ? { payment_account } : {}),
      })),
    })
    .sync();
  return name;
}

check('Vietnam', async (t, fyo) => {
  const numbered = new Map(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountNumber'],
      })) as { name: string; accountNumber?: string }[]
    ).map((a) => [a.accountNumber, a.name])
  );
  const of = (number: string) => {
    const name = numbered.get(number);
    if (!name) throw new Error(`no account ${number}`);
    return name;
  };
  const [parent] = (await fyo.db.getAllRaw('Account', {
    fields: ['parentAccount', 'rootType'],
    filters: { name: of('33311') },
  })) as { parentAccount: string; rootType: string }[];
  const bare = 'VAT to pay, no number';
  await fyo.doc
    .getNewDoc('Account', { name: bare, isGroup: false, ...parent })
    .sync();

  for (const [what, rows, want] of [
    ['on 33311', [[of('33311'), 10]], 'sales'],
    ['on 1331', [[of('1331'), 10]], 'purchase'],
    ['on 1332, fixed assets', [[of('1332'), 10]], 'purchase'],
    ['held on 1388, then 1331', [[of('1388'), 10, of('1331')]], 'purchase'],
    ['held on 3388, then 33311', [[of('3388'), 10, of('33311')]], 'sales'],
    [
      'a reverse charge, both sides',
      [
        [of('1331'), 10],
        [of('33311'), -10],
      ],
      null,
    ],
    ['below zero on 33311, a tax withheld', [[of('33311'), -5]], null],
    ['0% on 33311, which posts nothing', [[of('33311'), 0]], null],
    ['on 33312, the VAT on imports', [[of('33312'), 10]], null],
    ['on an account beside 33311', [[bare, 10]], null],
  ] as [string, Row[], string | null][])
    t.equal(
      await taxSideOf(fyo, await template(fyo, `Own ${what}`, rows)),
      want,
      `${what}: ${want ?? 'not known'}`
    );
  t.equal(await taxSideOf(fyo, 'VAT-0-OUT'), 'sales', "the pack's: its name");
  t.equal(await taxSideOf(fyo, 'No such tax'), null, 'none: not known');

  // Own 10% templates for purchases stand beside VAT-10-IN now.
  const on = { side: 'purchase', date: '2026-07-01' } as const;
  t.deepEqual(
    await counterpartOf(fyo, 'VAT-10-OUT', on),
    { tax: 'VAT-10-IN' },
    "a company's own is never a second match for the pack's"
  );
  t.deepEqual(
    await counterpartOf(fyo, 'Own on 33311', on),
    { tax: 'VAT-10-IN' },
    "an own template of the other side: the pack's at its rate"
  );
  await template(fyo, 'Own 7 on 33311', [[of('33311'), 7]]);
  t.deepEqual(
    await counterpartOf(fyo, 'Own 7 on 33311', on),
    {
      reason: 'NONE_FITS',
      why: "none of Pacioli's own has the same rate",
    },
    'no such rate: said so, not that it depends on the deal'
  );
  await template(fyo, 'Own 8 on 33311', [[of('33311'), 8]]);
  const late = await counterpartOf(fyo, 'Own 8 on 33311', {
    ...on,
    date: '2027-01-05',
  });
  t.equal(
    'reason' in late && late.reason,
    'CUT_DATE_UNKNOWN',
    'an own 8% ends with the cut too'
  );
});

check('Singapore', async (t, fyo) => {
  t.equal(
    await taxSideOf(fyo, await template(fyo, 'Own out', [['GST-Output', 9]])),
    'sales',
    'on GST-Output'
  );
  t.equal(
    await taxSideOf(fyo, await template(fyo, 'Own in', [['GST-Input', 9]])),
    'purchase',
    'on GST-Input'
  );
  t.equal(
    await taxSideOf(
      fyo,
      await template(fyo, 'Own reverse', [
        ['GST-Input', 9],
        ['GST-Output', -9],
      ])
    ),
    null,
    'both: not known'
  );
});

check('India', async (t, fyo) => {
  t.equal(await taxSideOf(fyo, 'GST-18'), null, 'one template, both sides');
});
