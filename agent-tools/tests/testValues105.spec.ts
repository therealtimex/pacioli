/**
 * Pacioli (#105 piece 105-3a, tools-dev; plan-105 §3, Product/UX B2 and
 * words-105-3a): a private foundation's investment values at month ends.
 *
 * - The approver records a value (POST /api/approvals/settings
 *   `investmentValuation`), recorded as an approver action; there is no
 *   agent tool that writes one.
 * - A correction is a later row and wins; the same value again changes
 *   nothing.
 * - Refused in words, nothing saved: not an investment account, 1490, a
 *   group, not a month's last day, a month not ended, no source, below 0,
 *   not a foundation that day.
 * - get_investment_values: each month's accounts, what's missing (a whole
 *   month, or one account that held investments), income by the custodian
 *   account its entry touches, and income tied to none.
 * Synthetic companies only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { companyToday } from 'models/companyTimeZone';
import { monthEndOf } from 'models/foundation/valuations';
import { organizationTypeHistory } from 'models/organizationType';
import { handleApprovalsRequest } from '../approverHttp';
import { handleViewRequest } from '../viewHttp';
import { invokeAgentTool } from '../invoke';
import { listWords } from '../tools/investmentValues';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-values-105-0123456789abcdef';
const opened: Fyo[] = [];

test('setup: the approver token', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  t.end();
});

async function company(organizationType: string): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Values Sample ${organizationType} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

async function post(
  fyo: Fyo,
  date: string,
  rows: [string, number, number][],
  entryType = 'Journal Entry'
) {
  const names = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) names.set(String(r.accountNumber), String(r.name));
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType,
    date: new Date(`${date}T00:00:00`),
  });
  for (const [n, debit, credit] of rows)
    await je.append('accounts', {
      account: names.get(n),
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    } as Any);
  await je.sync();
  await je.submit();
  return je.name!;
}

const record = (fyo: Fyo, investmentValuation: Record<string, unknown>) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        investmentValuation,
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'custodian statement (synthetic)',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const values = async (fyo: Fyo, fiscalYear: string) =>
  (await invokeAgentTool(fyo, 'get_investment_values', { fiscalYear }))
    .result as Any;

test('the approver records a month’s value; a correction wins; the same again changes nothing; no agent tool writes one', async (t) => {
  const fyo = await company('private-foundation');
  for (const [name, accountNumber] of [
    ['1420 - Custodian B (synthetic)', '1420'],
    ['1430 - Custodian C (synthetic)', '1430'],
  ])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Account, {
        name,
        accountNumber,
        parentAccount: '1400 - Investments',
        rootType: 'Asset',
        isGroup: false,
      })
      .sync();
  // 1430: bought and sold within July. Sweep 12-12 (r185 Q1): "held" is
  // the balance at the month end, so it held nothing in July either.
  await post(fyo, '2026-07-02', [
    ['1430', 5000, 0],
    ['1010', 0, 5000],
  ]);
  await post(fyo, '2026-07-20', [
    ['1010', 5000, 0],
    ['1430', 0, 5000],
  ]);
  await post(fyo, '2026-01-05', [
    ['1410', 400000, 0],
    ['1010', 0, 400000],
  ]);
  await post(fyo, '2026-02-10', [
    ['1420', 100000, 0],
    ['1010', 0, 100000],
  ]);
  await post(fyo, '2026-03-10', [
    ['1410', 1200, 0],
    ['4911', 0, 1200],
  ]);
  // r185 S4-1: the year before's dividend stays out of 2026's income.
  await post(fyo, '2025-12-15', [
    ['1410', 999, 0],
    ['4911', 0, 999],
  ]);
  const may = await post(fyo, '2026-05-10', [
    ['1010', 300, 0],
    ['4911', 0, 300],
  ]);
  await post(fyo, '2026-06-10', [
    ['1420', 2500, 0],
    ['4941', 0, 2500],
  ]);
  const jan = await record(fyo, {
    account: '1410',
    asOf: '2026-01-31',
    fairValue: '412000.00',
    source: 'Custodian A statement, January 2026',
  });
  const again = await record(fyo, {
    account: '1410 - Investments at cost',
    asOf: '2026-01-31',
    fairValue: '412000',
    source: 'Custodian A statement, January 2026',
  });
  const fixed = await record(fyo, {
    account: '1410',
    asOf: '2026-01-31',
    fairValue: '412500.00',
    source: 'Custodian A statement, January 2026, corrected',
  });
  await record(fyo, {
    account: '1410',
    asOf: '2026-02-28',
    fairValue: '410000.00',
    source: 'Custodian A statement, February 2026',
  });
  // 1430 held nothing at any month end; a value for July is still taken.
  await record(fyo, {
    account: '1430',
    asOf: '2026-07-31',
    fairValue: '0.00',
    source: 'Custodian C statement, July 2026',
  });
  let agentTool = '';
  try {
    await invokeAgentTool(fyo, 'set_investment_valuation', {});
  } catch (e) {
    agentTool = (e as { code?: string }).code ?? 'refused';
  }
  const v = await values(fyo, '2026');
  const today = await companyToday(fyo);
  const byMonth = (m: string) => v.months.find((x: Any) => x.asOf === m);
  const actions = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['name', 'action'],
    filters: { action: 'set_investment_valuation' },
  })) as Any[];
  const actionIds = actions.map((a) => String(a.name));
  const janId = String(jan.payload.investmentValuationRequest?.actionId);
  const fixedId = String(fixed.payload.investmentValuationRequest?.actionId);
  const noBalance =
    ' 1430 - Custodian C (synthetic) had no balance in the books that month, so it needs none.';
  const view = await handleViewRequest(
    {
      method: 'GET',
      route: 'investment-values',
      query: { fiscalYear: '2026' },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => fyo } as Any
  );
  // #104 P5b: a value-only POST says so at the top too (it said false).
  t.deepEqual(
    [
      [jan.payload.changed, jan.payload.actionId, jan.payload.actionIds],
      [again.payload.changed, again.payload.actionId, again.payload.actionIds],
    ],
    [
      [
        true,
        jan.payload.investmentValuationRequest?.actionId,
        [jan.payload.investmentValuationRequest?.actionId],
      ],
      [false, null, []],
    ],
    'the settings answer: changed and actionId at the top'
  );
  t.deepEqual(
    [
      [jan.status, jan.payload.investmentValuationRequest?.words],
      [
        jan.payload.investmentValuationRequest?.actionId,
        fixed.payload.investmentValuationRequest?.actionId,
      ].every((id) => actionIds.includes(id)),
      [
        again.status,
        again.payload.investmentValuationRequest?.changed,
        again.payload.investmentValuationRequest?.words,
      ],
      [fixed.status, fixed.payload.investmentValuationRequest?.words],
      actions.length,
      agentTool !== '',
      v.accounts,
      [
        byMonth('2026-01-31').valued,
        byMonth('2026-01-31').total,
        byMonth('2026-01-31').words,
      ],
      [
        byMonth('2026-02-28').valued,
        byMonth('2026-02-28').missing,
        byMonth('2026-02-28').words,
      ],
      [byMonth('2026-03-31').valued, byMonth('2026-03-31').words],
      [
        byMonth('2026-07-31').missing,
        byMonth('2026-08-31').missing,
        byMonth('2026-07-31').accounts.map((a: Any) => a.held),
      ],
      v.incomeByAccount,
      v.notTied.map((x: Any) => x.words),
      [view.status, (view.payload as Any).investmentValues?.months?.[0]?.total],
    ],
    [
      [
        200,
        `Recorded for 2026-01-31: 1410 - Investments at cost, 412,000.00, from 'Custodian A statement, January 2026'. Recorded as ${janId}.`,
      ],
      true,
      [
        200,
        false,
        'Nothing changed: 1410 - Investments at cost is already 412,000.00 for 2026-01-31.',
      ],
      [
        200,
        `Recorded again for 2026-01-31: 1410 - Investments at cost is now 412,500.00 (it was 412,000.00), from 'Custodian A statement, January 2026, corrected'. Recorded as ${fixedId}.`,
      ],
      4,
      true,
      [
        '1410 - Investments at cost',
        '1420 - Custodian B (synthetic)',
        '1430 - Custodian C (synthetic)',
      ],
      [
        true,
        '412500.00',
        'January 2026: every investment account has a value (1 account, 412,500.00).' +
          noBalance,
      ],
      [
        false,
        ['1420 - Custodian B (synthetic)'],
        'February 2026: no value recorded for 1420 - Custodian B (synthetic), which held investments that month. The minimum distribution needs every account’s value for every month.'.replace(
          '’',
          "'"
        ) + noBalance,
      ],
      [
        false,
        "No value recorded for March 2026. The minimum distribution needs every month's value." +
          noBalance,
      ],
      [
        ['1410 - Investments at cost', '1420 - Custodian B (synthetic)'],
        ['1410 - Investments at cost', '1420 - Custodian B (synthetic)'],
        [true, true, false],
      ],
      [
        {
          account: '1410 - Investments at cost',
          dividendsAndInterest: '1200.00',
          realizedGains: '0.00',
        },
        {
          account: '1420 - Custodian B (synthetic)',
          dividendsAndInterest: '0.00',
          realizedGains: '2500.00',
        },
      ],
      [
        `Dividends and interest of 300.00 on 2026-05-10 (${may}) aren't tied to an investment account, so the income by investment account leaves them out. Ask your agent to correct ${may} with the custodian account they came into, or ask your accountant.`,
      ],
      [200, '412500.00'],
    ],
    'January: the correction wins (412,500.00); February: 1420 held investments, no value; March: none at all; income by custodian account, 300.00 tied to none'
  );
  // r185 S2-1: the year's close (income to net assets) isn't income, tied
  // or not: the read is the same after it.
  await post(
    fyo,
    '2026-12-31',
    [
      ['4911', 1500, 0],
      ['4941', 2500, 0],
      ['3100', 0, 4000],
    ],
    'Closing Entry'
  );
  const closed = await values(fyo, '2026');
  t.deepEqual(
    [closed.notTied, closed.incomeByAccount, closed.months],
    [v.notTied, v.incomeByAccount, v.months],
    'the close changes nothing: no negative income, nothing to correct'
  );
  t.deepEqual(
    v.months.filter((m: Any) => m.asOf > today).map((m: Any) => m.asOf),
    [],
    'no month that hasn’t ended yet (today ' + today + ')'
  );
  t.end();
});

test('refused in the owner’s words, nothing saved', async (t) => {
  const fyo = await company('private-foundation');
  const charity = await company('nonprofit');
  // A nonprofit's chart has no 1400; synthetic accounts reach the type check.
  for (const [name, accountNumber, parentAccount, isGroup] of [
    ['1400 - Investments', '1400', null, true],
    ['1410 - Investments at cost', '1410', '1400 - Investments', false],
  ] as const) {
    const parent =
      parentAccount ??
      (
        (await charity.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { rootType: 'Asset', parentAccount: null as Any },
        })) as Any[]
      )[0].name;
    await charity.doc
      .getNewDoc(ModelNameEnum.Account, {
        name,
        accountNumber,
        parentAccount: parent,
        rootType: 'Asset',
        isGroup,
      })
      .sync();
  }
  const today = await companyToday(fyo);
  const thisEnd = monthEndOf(today);
  const ok = {
    asOf: '2026-01-31',
    fairValue: '100.00',
    source: 'Statement (synthetic)',
  };
  const said = async (f: Fyo, body: Record<string, unknown>) => {
    const r = await record(f, body);
    return [r.status, r.payload.error, r.payload.details?.field];
  };
  const results = [
    await said(fyo, { ...ok, account: '1010' }),
    await said(fyo, { ...ok, account: '1490' }),
    await said(fyo, { ...ok, account: '1400' }),
    await said(fyo, { ...ok, account: '1410', asOf: '2026-01-15' }),
    await said(fyo, { ...ok, account: '1410', source: '  ' }),
    await said(fyo, { ...ok, account: '1410', fairValue: '-5' }),
    await said(charity, { ...ok, account: '1410' }),
  ];
  // A month not ended: this month's end, unless today is it.
  const notEnded =
    thisEnd > today
      ? await said(fyo, { ...ok, account: '1410', asOf: thisEnd })
      : null;
  const rows = (await fyo.db.getAllRaw('InvestmentValuation', {
    fields: ['name'],
  })) as Any[];
  t.deepEqual(
    [results, rows.length],
    [
      [
        [
          400,
          "investmentValuation.account: 1010 - Cash on hand isn't an investment account. Values are recorded for the accounts under 1400 - Investments. Nothing was saved.",
          'investmentValuation.account',
        ],
        [
          400,
          'investmentValuation.account: 1490 - Investments: fair value adjustment holds the difference between cost and value, so it takes no value of its own. Record the value on the investment account, for example 1410 - Investments at cost. Nothing was saved.',
          'investmentValuation.account',
        ],
        [
          400,
          'investmentValuation.account: 1400 - Investments is a group; record a value for each account under it. Nothing was saved.',
          'investmentValuation.account',
        ],
        [
          400,
          "investmentValuation.asOf: A value is recorded for a month's last day: 2026-01-31, not 2026-01-15. Nothing was saved.",
          'investmentValuation.asOf',
        ],
        [
          400,
          "investmentValuation.source: Say where the value comes from, for example 'Custodian A statement, January 2026'. Nothing was saved.",
          'investmentValuation.source',
        ],
        [
          400,
          "investmentValuation.fairValue: A value can't be below 0.00. Nothing was saved.",
          'investmentValuation.fairValue',
        ],
        [
          422,
          'On 2026-01-31 this company is a nonprofit, not a private foundation, so no investment value is recorded for that day. Nothing was saved.',
          'investmentValuation.asOf',
        ],
      ],
      0,
    ],
    'each refusal names the way out; nothing saved'
  );
  // Product/UX words-105-3a S4: a nonprofit whose change into a private
  // foundation is recorded from the next fiscal year: the refusal says when.
  const later = await company('nonprofit');
  const change = await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        organizationType: 'private-foundation',
        organizationTypeFrom: 'nextFiscalYear',
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'becomes a private foundation (synthetic)',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => later }
  );
  const from = (await organizationTypeHistory(later)).find(
    (h) => h.toType === 'private-foundation'
  )?.effectiveFrom;
  const laterSaid = await record(later, { ...ok, account: '1410' });
  t.deepEqual(
    [
      change.status,
      from! > '2026-01-31',
      laterSaid.status,
      laterSaid.payload.error,
      laterSaid.payload.details?.foundationFrom,
    ],
    [
      200,
      true,
      422,
      `On 2026-01-31 this company is a nonprofit, not a private foundation, so no investment value is recorded for that day. It's a private foundation from ${from}. Nothing was saved.`,
      from,
    ],
    'a known foundation start is said'
  );
  if (notEnded)
    t.deepEqual(
      notEnded.slice(0, 2),
      [
        400,
        `investmentValuation.asOf: ${
          [
            'January',
            'February',
            'March',
            'April',
            'May',
            'June',
            'July',
            'August',
            'September',
            'October',
            'November',
            'December',
          ][Number(thisEnd.slice(5, 7)) - 1]
        } ${thisEnd.slice(
          0,
          4
        )} hasn't ended yet, so its value can't be recorded. Record it on or after ${thisEnd}. Nothing was saved.`,
      ],
      'this month, not ended'
    );
  t.end();
});

test('sweep 12-12: a month with nothing held; an entry on two investment accounts; a day before the books start', async (t) => {
  const fyo = await company('private-foundation');
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: '1420 - Custodian B (synthetic)',
      accountNumber: '1420',
      parentAccount: '1400 - Investments',
      rootType: 'Asset',
      isGroup: false,
    })
    .sync();
  await post(fyo, '2026-02-10', [
    ['1410', 1000, 0],
    ['1420', 1000, 0],
    ['1010', 0, 2000],
  ]);
  // One dividend entry booked into both custodian accounts.
  const both = await post(fyo, '2026-03-15', [
    ['1410', 250, 0],
    ['1420', 250, 0],
    ['4911', 0, 500],
  ]);
  const v = await values(fyo, '2026');
  const before = await record(fyo, {
    account: '1410',
    asOf: '2025-12-31',
    fairValue: '0.00',
    source: 'Custodian A statement, December 2025',
  });
  t.deepEqual(
    [
      v.months[0].words,
      v.months[0].accounts.map((a: Any) => a.held),
      v.notTied.map((x: Any) => [x.investmentAccounts, x.words]),
      v.incomeByAccount,
      [before.status, before.payload.error, before.payload.details?.field],
    ],
    [
      'January 2026: no investment account held anything, so no value is needed.',
      [false, false],
      [
        [
          ['1410 - Investments at cost', '1420 - Custodian B (synthetic)'],
          `Dividends and interest of 500.00 on 2026-03-15 (${both}) touch two investment accounts, 1410 - Investments at cost and 1420 - Custodian B (synthetic), so the income by investment account leaves the entry out; the totals still count it. Ask your agent to split ${both} into one entry per investment account.`,
        ],
      ],
      [],
      [
        400,
        "investmentValuation.asOf: 2025-12-31 is before this company's books start (the fiscal year from 2026-01-01), so no value is needed for it. Record values from 2026-01-31 on. Nothing was saved.",
        'investmentValuation.asOf',
      ],
    ],
    'Product/UX words-sweep-1212 #2, #3 and #5; verifier-2 r185 S4-2, S4-3, Q2'
  );
  t.end();
});

test('a list of accounts in words', (t) => {
  t.deepEqual(
    [listWords(['X']), listWords(['X', 'Y']), listWords(['X', 'Y', 'Z'])],
    ['X', 'X and Y', 'X, Y and Z']
  );
  t.end();
});

test('close', async (t) => {
  for (const f of opened) await f.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
