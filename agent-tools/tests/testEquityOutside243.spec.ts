/**
 * Issue 243, piece 2 (team/task/vn11/243/PLAN.md, the lead's OK): a company
 * set up before piece 1 keeps its chart, and is told.
 * - list_account_type_mismatches lists `equityOutsideEquity`: accounts that
 *   are equity by name (or under a group so named) kept under another
 *   root, each with its balance and the way out, a journal entry to an
 *   equity account; one at 0 can be disabled, and a disabled one at 0 is
 *   left out. A name that also says loan is a real liability.
 * - get_period_close_check gives the same, with a balance at toDate, as a
 *   reminder: `ready` is unchanged.
 * - India set up before has no Equity group to move to: the words say so.
 * - New companies (Singapore, India, Guatemala) list none.
 * Nothing here moves or changes an account. All names and figures are
 * made up (shared rule 9).
 */
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { je, read } from './companyL241';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const BANK = 'Sample Bank 243b';

async function company(country: string) {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Sample Equity Told Co',
    bankName: BANK,
    country,
    fiscalYearStart: country === 'India' ? '2026-04-01' : '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, fyo);
  return fyo;
}

/** Singapore as set up before: Liabilities > Capital Account. */
async function singaporeBefore() {
  const fyo = await company('Singapore');
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Capital Account',
      parentAccount: 'Liabilities',
      isGroup: true,
      rootType: 'Liability',
    })
    .sync();
  for (const name of [
    'Shareholder Funds',
    'Share Capital Loan (director)',
    'Founder A',
  ])
    await fyo.doc
      .getNewDoc('Account', {
        name,
        parentAccount: 'Capital Account',
        isGroup: false,
        rootType: 'Liability',
      })
      .sync();
  await fyo.db.update('Account', {
    name: 'Reserves and Surplus',
    parentAccount: 'Capital Account',
    rootType: 'Liability',
  });
  return fyo;
}

const mismatches = async (fyo: Fyo) =>
  (await read(fyo, 'list_account_type_mismatches', {})).equityOutsideEquity;
const closeCheck = (fyo: Fyo, fromDate: string, toDate: string) =>
  read(fyo, 'get_period_close_check', { fromDate, toDate });

test('Singapore set up before: listed with balances and the way out; the close check reminds, ready unchanged', async (t) => {
  const fyo = await singaporeBefore();
  try {
    await je(fyo, '2026-02-02', [
      [BANK, '250000', 0],
      ['Shareholder Funds', 0, '250000'],
    ]);
    const m = await mismatches(fyo);
    t.deepEqual(
      [
        m.count,
        m.equityGroup,
        m.accounts.map((a: Any) => [a.account, a.rootType, a.balance]),
      ],
      [
        3,
        true,
        [
          ['Founder A', 'Liability', '0.00'],
          ['Reserves and Surplus', 'Liability', '0.00'],
          ['Shareholder Funds', 'Liability', '250000.00'],
        ],
      ],
      'by name, or by its group (Founder A); not the director’s loan under the same group'
    );
    t.deepEqual(
      m.accounts.slice(1).map((a: Any) => a.sentence),
      [
        'Reserves and Surplus is equity by its name but kept under Liabilities, so what is posted to it would count as debt, not equity. Post capital and reserves to an equity account; this one can be disabled.',
        'Shareholder Funds is equity by its name but kept under Liabilities, so its balance counts as debt, not equity. A journal entry from it to an equity account moves it; then it can be disabled.',
      ],
      'the way out'
    );
    const c = await closeCheck(fyo, '2026-01-01', '2026-03-31');
    t.deepEqual(
      [
        c.ready,
        c.equityOutsideEquity?.count,
        c.equityOutsideEquity?.accounts.map((a: Any) => a.account),
      ],
      [true, 1, ['Shareholder Funds']],
      'only the one with a balance; ready as before'
    );
    t.notOk(
      (await closeCheck(fyo, '2026-01-01', '2026-01-31')).equityOutsideEquity,
      'nothing before the capital came in'
    );

    // The accountant moves it by a journal entry, then disables both.
    await je(fyo, '2026-03-01', [
      ['Shareholder Funds', '250000', 0],
      ['Share Capital', 0, '250000'],
    ]);
    t.notOk(
      (await closeCheck(fyo, '2026-01-01', '2026-03-31')).equityOutsideEquity,
      'moved by 2026-03-31: no reminder'
    );
    t.equal(
      (await closeCheck(fyo, '2026-01-01', '2026-02-28')).equityOutsideEquity
        ?.count,
      1,
      'still one at 2026-02-28, before the move'
    );
    t.deepEqual(
      (await mismatches(fyo)).accounts.map((a: Any) => [a.account, a.balance]),
      [
        ['Founder A', '0.00'],
        ['Reserves and Surplus', '0.00'],
        ['Shareholder Funds', '0.00'],
      ],
      'at 0, not yet disabled: still listed'
    );
    for (const name of [
      'Shareholder Funds',
      'Reserves and Surplus',
      'Founder A',
    ])
      await fyo.db.update('Account', { name, disabled: true });
    t.equal((await mismatches(fyo)).count, 0, 'disabled at 0: none');
    const bs = await read(fyo, 'get_balance_sheet', { date: '2026-03-31' });
    t.deepEqual(
      [bs.totalLiability, bs.totalEquity],
      ['0.00', '250000.00'],
      'the capital is equity now, the posted entries untouched'
    );
  } finally {
    await fyo.close();
  }
});

test('a numbered account keeps its number in its name; the rule reads the chart name without it', async (t) => {
  // Verifier S4 (v44): "Capital - 3101" is "Capital" with its number.
  const fyo = await company('Singapore');
  try {
    await fyo.doc
      .getNewDoc('Account', {
        name: 'Capital - 3101',
        accountNumber: '3101',
        parentAccount: 'Liabilities',
        isGroup: false,
        rootType: 'Liability',
      })
      .sync();
    t.deepEqual(
      (await mismatches(fyo)).accounts.map((a: Any) => [
        a.account,
        a.accountNumber,
      ]),
      [['Capital - 3101', '3101']]
    );
  } finally {
    await fyo.close();
  }
});

test('India set up before: no Equity group to move to, and the words say so and name the owner’s step (piece 3)', async (t) => {
  const fyo = await company('India');
  try {
    await fyo.db.update('Account', {
      name: 'Capital Account',
      parentAccount: 'Source of Funds (Liabilities)',
      rootType: 'Liability',
    });
    for (const name of ['Shareholders Funds', 'Reserves and Surplus'])
      await fyo.db.update('Account', { name, rootType: 'Liability' });
    await je(fyo, '2026-05-04', [
      [BANK, '1000000', 0],
      ['Shareholders Funds', 0, '1000000'],
    ]);
    const m = await mismatches(fyo);
    t.deepEqual(
      [m.equityGroup, m.accounts.map((a: Any) => [a.account, a.balance])],
      [
        false,
        [
          ['Reserves and Surplus', '0.00'],
          ['Shareholders Funds', '1000000.00'],
        ],
      ]
    );
    t.equal(
      m.accounts[1].sentence,
      'Shareholders Funds is equity by its name but kept under Liabilities, so its balance counts as debt, not equity. The chart has no Equity group to move it to yet: the owner can add one on the Balance Sheet (Equity, with Equity Share Capital, Other Equity), which moves nothing.'
    );
    t.ok(
      m.accounts[0].sentence.endsWith(
        'The chart has no Equity group to move it to yet: the owner can add one on the Balance Sheet (Equity, with Equity Share Capital, Other Equity), which moves nothing.'
      ),
      'and at 0'
    );
  } finally {
    await fyo.close();
  }
});

for (const country of ['Singapore', 'India', 'Guatemala'])
  test(`${country}, a new company: none listed`, async (t) => {
    const fyo = await company(country);
    try {
      const m = await mismatches(fyo);
      t.deepEqual([m.count, m.equityGroup], [0, true]);
    } finally {
      await fyo.close();
    }
  });
