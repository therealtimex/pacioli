/**
 * Issue 243, piece 3 (lead LEAD-OK Q3; names 2026-12-19): the owner adds an
 * Equity group to an Indian or Guatemalan company set up before its chart
 * had one (POST /api/approvals/settings `addEquityGroup: true`).
 * - It only adds: the root and its accounts, recorded as
 *   `add_equity_group`; nothing moved, retyped or posted.
 * - The owner as a Human only: a Delegate is refused; a chart with an Equity
 *   group, or one it doesn't know, is refused, nothing changed.
 * - Before it, the mismatch list says what it would add; after it, the way
 *   out is the journal entry.
 * - India's Schedule III reads Equity Share Capital as share capital: I.1
 *   is the same before the moving entry and after.
 * All names and figures are made up (shared rule 9).
 */
import type { Fyo } from 'fyo';
import { companyTodaySync } from 'models/companyTimeZone';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { handleViewRequest } from '../viewHttp';
import { APPROVER_ACTION } from '../selfApproval';
import { je, read } from './companyL241';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-243-equity-group-0123';
process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
const BANK = 'Sample Bank 243g';
const INDIA = ['Equity Share Capital', 'Other Equity'];
const GUATEMALA = [
  'Capital Social',
  'Utilidades Retenidas (patrimonio)',
  'Resultados del Ejercicio (patrimonio)',
];

async function company(country: string) {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Sample Equity Group Co',
    bankName: BANK,
    country,
    fiscalYearStart: country === 'India' ? '2026-04-01' : '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, fyo);
  return fyo;
}

/** India as set up before: Capital Account under Liabilities. */
async function indiaBefore() {
  const fyo = await company('India');
  await fyo.db.update('Account', {
    name: 'Capital Account',
    parentAccount: 'Source of Funds (Liabilities)',
    rootType: 'Liability',
  });
  for (const name of ['Shareholders Funds', 'Reserves and Surplus'])
    await fyo.db.update('Account', { name, rootType: 'Liability' });
  return fyo;
}

/** Guatemala as set up before: Patrimonio typed Asset. */
async function guatemalaBefore() {
  const fyo = await company('Guatemala');
  for (const name of [
    'Patrimonio - 3',
    'Capital',
    'Resultados del Ejercicio',
    'Utilidades Retenidas',
  ])
    await fyo.db.update('Account', { name, rootType: 'Asset' });
  return fyo;
}

const settings = async (
  fyo: Fyo,
  body: Any,
  approverKind: 'human' | 'delegate' = 'human'
) =>
  (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      headers: { authorization: `Bearer ${TOKEN}` },
      body: {
        ...body,
        approverId: 'Owner A',
        approverKind,
        reason: 'the chart needs an Equity group',
      },
    } as Any,
    { getFyo: () => fyo } as Any
  )) as Any;

const accounts = async (fyo: Fyo, names: string[]) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'parentAccount', 'rootType', 'isGroup'],
      filters: { name: ['in', names] },
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  ).map((r) => [r.name, r.parentAccount ?? null, r.rootType, !!r.isGroup]);
const count = async (fyo: Fyo, schema: string) => fyo.db.count(schema);
const mismatches = async (fyo: Fyo) =>
  (await read(fyo, 'list_account_type_mismatches', {})).equityOutsideEquity;

/** I.1.a, I.1.b, I.T, II.T and the check at the year's end. */
async function scheduleIII(fyo: Fyo) {
  const bs = await read(fyo, 'get_statutory_form', {
    form: 'IN-SCH3-BS',
    asOf: '2027-03-31',
  });
  const cur = (code: string) =>
    Number(bs.lines.find((l: Any) => l.code === code).amounts.current);
  return [
    ['I.1.a', 'I.1.b', 'I.T', 'II.T'].map(cur),
    bs.checks.map((c: Any) => c.ties),
  ];
}

test('India set up before: told what the owner can add; the owner adds it, nothing else changes', async (t) => {
  const fyo = await indiaBefore();
  try {
    await je(fyo, '2026-05-04', [
      [BANK, '1200', 0],
      ['Shareholders Funds', 0, '1000'],
      ['Reserves and Surplus', 0, '200'],
    ]);
    let m = await mismatches(fyo);
    t.deepEqual(
      [m.equityGroup, m.addEquityGroup],
      [false, { root: 'Equity', accounts: INDIA }],
      'what the owner’s step would add'
    );
    t.equal(
      m.accounts.find((a: Any) => a.account === 'Shareholders Funds').sentence,
      'Shareholders Funds is equity by its name but kept under Liabilities, so its balance counts as debt, not equity. The chart has no Equity group to move it to yet: the owner can add one on the Balance Sheet (Equity, with Equity Share Capital, Other Equity), which moves nothing.'
    );
    const before = await scheduleIII(fyo);
    t.deepEqual(
      before,
      [[1000, 200, 1200, 1200], [true]],
      'Schedule III before'
    );
    const ledger = await count(fyo, 'AccountingLedgerEntry');

    const refused = await settings(fyo, { addEquityGroup: true }, 'delegate');
    t.deepEqual(
      [refused.status, refused.payload.error?.code ?? refused.payload.code],
      [403, 'OWNER_ONLY'],
      'a Delegate is refused'
    );
    t.deepEqual(await accounts(fyo, ['Equity', ...INDIA]), [], 'nothing added');
    t.equal(
      (await settings(fyo, { addEquityGroup: false })).status,
      400,
      'false alone asks for something to change'
    );
    t.equal(
      (await settings(fyo, {})).status,
      400,
      'an ordinary empty settings POST also asks for something to change'
    );
    t.deepEqual(await accounts(fyo, ['Equity', ...INDIA]), [], 'neither empty POST changed the chart');

    const r = await settings(fyo, { addEquityGroup: true });
    t.equal(r.status, 200);
    t.deepEqual(
      [
        r.payload.changed,
        r.payload.addEquityGroupRequest.root,
        r.payload.addEquityGroupRequest.accounts,
        r.payload.addEquityGroupRequest.words,
      ],
      [
        true,
        'Equity',
        INDIA,
        'Added the Equity group Equity with Equity Share Capital, Other Equity. Nothing was moved: a journal entry from each capital or reserve account kept under another group to one of these moves its balance; then the old account can be disabled.',
      ]
    );
    t.deepEqual(await accounts(fyo, ['Equity', ...INDIA]), [
      ['Equity', null, 'Equity', true],
      ['Equity Share Capital', 'Equity', 'Equity', false],
      ['Other Equity', 'Equity', 'Equity', false],
    ]);
    const action = (
      (await fyo.db.getAllRaw(APPROVER_ACTION, {
        fields: ['name', 'action', 'approverId', 'approverKind'],
        filters: { name: r.payload.actionId },
      })) as Any[]
    )[0];
    t.deepEqual(
      [action.action, action.approverId, action.approverKind],
      ['add_equity_group', 'Owner A', 'human'],
      'recorded'
    );
    t.equal(
      await count(fyo, 'AccountingLedgerEntry'),
      ledger,
      'nothing posted'
    );
    t.deepEqual(
      await accounts(fyo, ['Capital Account', 'Shareholders Funds']),
      [
        ['Capital Account', 'Source of Funds (Liabilities)', 'Liability', true],
        ['Shareholders Funds', 'Capital Account', 'Liability', false],
      ],
      'the old accounts stay where they were'
    );
    t.deepEqual(
      await scheduleIII(fyo),
      before,
      'Schedule III unchanged by adding'
    );

    m = await mismatches(fyo);
    t.deepEqual([m.equityGroup, m.addEquityGroup], [true, undefined]);
    t.ok(
      m.accounts
        .find((a: Any) => a.account === 'Shareholders Funds')
        .sentence.endsWith(
          'A journal entry from it to an equity account moves it; then it can be disabled.'
        ),
      'the way out is the journal entry now'
    );

    // The accountant's entry moves both balances.
    await je(fyo, '2026-06-01', [
      ['Shareholders Funds', '1000', 0],
      ['Reserves and Surplus', '200', 0],
      ['Equity Share Capital', 0, '1000'],
      ['Other Equity', 0, '200'],
    ]);
    t.deepEqual(
      await scheduleIII(fyo),
      before,
      'Schedule III the same after the move: share capital 1,000, reserves 200'
    );

    const again = await settings(fyo, { addEquityGroup: true });
    t.deepEqual(
      [
        again.status,
        again.payload.error?.details?.reason ?? again.payload.details?.reason,
      ],
      [422, 'NOTHING_TO_ADD'],
      'asked again: refused'
    );
  } finally {
    await fyo.close();
  }
});

test('Guatemala set up before: the owner adds Patrimonio Neto and its accounts', async (t) => {
  const fyo = await guatemalaBefore();
  try {
    t.deepEqual((await mismatches(fyo)).addEquityGroup, {
      root: 'Patrimonio Neto',
      accounts: GUATEMALA,
    });
    const r = await settings(fyo, { addEquityGroup: true });
    t.equal(r.status, 200);
    t.deepEqual(await accounts(fyo, ['Patrimonio Neto', ...GUATEMALA]), [
      ['Capital Social', 'Patrimonio Neto', 'Equity', false],
      ['Patrimonio Neto', null, 'Equity', true],
      [
        'Resultados del Ejercicio (patrimonio)',
        'Patrimonio Neto',
        'Equity',
        false,
      ],
      ['Utilidades Retenidas (patrimonio)', 'Patrimonio Neto', 'Equity', false],
    ]);
    t.deepEqual(
      await accounts(fyo, ['Patrimonio - 3']),
      [['Patrimonio - 3', null, 'Asset', true]],
      'the old root is as it was'
    );
  } finally {
    await fyo.close();
  }
});

const bsView = async (fyo: Fyo, date: string) =>
  (
    (await handleViewRequest(
      {
        method: 'GET',
        route: 'balance-sheet' as Any,
        query: { date },
        params: {},
        headers: { authorization: `Bearer ${TOKEN}` },
      },
      { getFyo: () => fyo }
    )) as Any
  ).payload.balanceSheet;

test('the Balance Sheet view: equityOutside on its date, the balance as the sheet shows it, moved since on an older sheet', async (t) => {
  const india = await indiaBefore();
  const gt = await guatemalaBefore();
  try {
    t.notOk(
      (await bsView(india, '2026-05-31')).equityOutside,
      'no balance yet: nothing'
    );
    await je(india, '2026-05-04', [
      [BANK, '1000', 0],
      ['Shareholders Funds', 0, '1000'],
    ]);
    const may = await bsView(india, '2026-05-31');
    t.deepEqual(may.equityOutside, {
      equityGroup: false,
      addEquityGroup: { root: 'Equity', accounts: INDIA },
      accounts: [
        {
          account: 'Shareholders Funds',
          rootType: 'Liability',
          parentAccount: 'Capital Account',
          balance: '1000.00',
          balanceToday: '1000.00',
          movedSince: false,
        },
      ],
    });
    await settings(india, { addEquityGroup: true });
    await je(india, '2026-06-01', [
      ['Shareholders Funds', '1000', 0],
      ['Equity Share Capital', 0, '1000'],
    ]);
    t.deepEqual(
      (await bsView(india, '2026-05-31')).equityOutside.accounts.map(
        (a: Any) => [a.balance, a.balanceToday, a.movedSince]
      ),
      [['1000.00', '0.00', true]],
      'May’s sheet: moved since'
    );
    t.notOk(
      (await bsView(india, '2026-06-30')).equityOutside,
      'June’s sheet: nothing outside'
    );
    t.notOk(
      (
        (await handleViewRequest(
          {
            method: 'GET',
            route: 'balance-sheet' as Any,
            query: { date: '2026-05-31', format: 'csv' },
            params: {},
            headers: { authorization: `Bearer ${TOKEN}` },
          },
          { getFyo: () => india }
        )) as Any
      ).payload.balanceSheet.equityOutside,
      'not in the CSV'
    );
    await je(gt, '2026-02-02', [
      [BANK, '250000', 0],
      ['Capital', 0, '250000'],
    ]);
    t.deepEqual(
      (await bsView(gt, '2026-02-28')).equityOutside.accounts.map((a: Any) => [
        a.account,
        a.rootType,
        a.balance,
      ]),
      [['Capital', 'Asset', '-250000.00']],
      'under Assets: a credit shown as the sheet shows it, negative'
    );
  } finally {
    await india.close();
    await gt.close();
  }
});

test('the Balance Sheet does not say a future-dated transfer has already moved the balance', async (t) => {
  const india = await indiaBefore();
  try {
    const today = companyTodaySync(india);
    const later = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86400000)
      .toISOString()
      .slice(0, 10);
    await je(india, today, [
      [BANK, '1000', 0],
      ['Shareholders Funds', 0, '1000'],
    ]);
    await settings(india, { addEquityGroup: true });
    await je(india, later, [
      ['Shareholders Funds', '1000', 0],
      ['Equity Share Capital', 0, '1000'],
    ]);
    const shown = (await bsView(india, today)).equityOutside.accounts[0];
    t.deepEqual(
      [shown.balance, shown.balanceToday, shown.movedSince],
      ['1000.00', '1000.00', false],
      'the balance remains today until the future entry date'
    );
  } finally {
    await india.close();
  }
});

test('refused, nothing changed: a chart with an Equity group, one it does not know, a name taken', async (t) => {
  const reason = (r: Any) => [
    r.status,
    r.payload.error?.details?.reason ?? r.payload.details?.reason,
  ];
  const sg = await company('Singapore');
  const india = await company('India');
  const odd = await company('Singapore');
  const taken = await indiaBefore();
  try {
    t.deepEqual(reason(await settings(sg, { addEquityGroup: true })), [
      422,
      'NOTHING_TO_ADD',
    ]);
    t.deepEqual(
      reason(await settings(india, { addEquityGroup: true })),
      [422, 'NOTHING_TO_ADD'],
      'India set up since'
    );
    t.notOk((await mismatches(sg)).addEquityGroup, 'nothing offered');
    // A chart this step doesn't know, with no Equity group.
    for (const r of (await odd.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType: 'Equity' },
    })) as { name: string }[])
      await odd.db.update('Account', { name: r.name, rootType: 'Liability' });
    t.deepEqual(reason(await settings(odd, { addEquityGroup: true })), [
      422,
      'UNKNOWN_CHART',
    ]);
    t.notOk((await mismatches(odd)).addEquityGroup, 'nothing offered');
    // India before, with one of the names taken by the company's own account.
    await taken.doc
      .getNewDoc('Account', {
        name: 'Other Equity',
        parentAccount: 'Source of Funds (Liabilities)',
        rootType: 'Liability',
        isGroup: false,
      })
      .sync();
    const r = await settings(taken, { addEquityGroup: true });
    t.deepEqual(reason(r), [422, 'UNKNOWN_CHART']);
    t.ok(
      JSON.stringify(r.payload).includes(
        'an account already has one of the names it would add'
      ),
      'and says why'
    );
    t.deepEqual(await accounts(taken, ['Equity', 'Equity Share Capital']), []);
  } finally {
    for (const f of [sg, india, odd, taken]) await f.close();
  }
});
