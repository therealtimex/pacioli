/**
 * Pacioli (#101 part 1, tools r152): S corporations' shareholders and
 * share-days (team/tools-dev/plan-101-scorp.md, with the lead's decisions).
 *
 * - The engine (models/sCorp/shareholding.ts): the issue's example (75 and
 *   25 shares all year, 80,000 of ordinary income: 60,000 and 20,000), a
 *   mid-year sale split by days (the seller holds on the day of the sale),
 *   exact sums by largest remainder, a loss, a leap year, a sale on the
 *   year's last day, days without shareholders refused.
 * - The owner's write (POST /api/approvals/settings `shareholding`): issue,
 *   transfer, correction, recorded; refusals in words with nothing changed.
 * - get_shareholders: shares on a day; over a year share-days and percent,
 *   no amounts (plan decision 3); only an S corporation, throughout.
 * - The pack: "S corporation" at setup on the Standard chart, nothing new
 *   in a fresh company; Shareholder Distributions made on first use.
 * Synthetic companies and parties only (rule 9). Run at HCM and LA.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { companyToday } from 'models/companyTimeZone';
import {
  offeredOrganizationTypes,
  organizationTypeOn,
} from 'models/organizationType';
import {
  allocateByShareDays,
  ShareAllocationError,
  shareDaysOver,
  ShareholdingRow,
} from 'models/sCorp/shareholding';
import {
  ensureSCorpAccounts,
  SCorpAccountError,
  SHAREHOLDER_DISTRIBUTIONS,
} from 'models/sCorp/accounts';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-scorp-101-0123456789abcdef';
const auth = () => ({ authorization: `Bearer ${APPROVER_TOKEN}` });
const opened: Fyo[] = [];

const A = 'Shareholder A (synthetic)';
const B = 'Shareholder B (synthetic)';
const C = 'Shareholder C (synthetic)';

let seq = 0;
const row = (
  party: string,
  shares: number,
  effectiveFrom: string
): ShareholdingRow => ({
  seq: ++seq,
  party,
  shares,
  effectiveFrom,
  kind: 'issued',
  changeDate: effectiveFrom,
  approverId: 'x',
  reason: 'x',
  actionId: null,
});

/* ------------------------------------------------------------------ */
/* The engine                                                          */
/* ------------------------------------------------------------------ */

test('the issue’s example: 75 and 25 shares all year, 80,000 ordinary income → 60,000 and 20,000', (t) => {
  const rows = [row(A, 75, '2026-01-01'), row(B, 25, '2026-01-01')];
  const over = shareDaysOver(rows, '2026-01-01', '2026-12-31');
  t.deepEqual(
    [
      over.days,
      over.shareholders.map((s) => [s.party, s.shareDays, s.percent]),
      [...allocateByShareDays(rows, '2026-01-01', '2026-12-31', 8_000_000)],
    ],
    [
      365,
      [
        [A, 75 * 365, '75.0000'],
        [B, 25 * 365, '25.0000'],
      ],
      [
        [A, 6_000_000],
        [B, 2_000_000],
      ],
    ],
    '365 days; 75% and 25%; 60,000.00 and 20,000.00 (cents)'
  );
  t.end();
});

test('a mid-year sale: A sells 25 to C on 2026-06-30; A holds 75 through that day, C from 2026-07-01', (t) => {
  // The write records a transfer on D as held from D+1 (both sides).
  const rows = [
    row(A, 75, '2026-01-01'),
    row(B, 25, '2026-01-01'),
    row(A, 50, '2026-07-01'),
    row(C, 25, '2026-07-01'),
  ];
  const over = shareDaysOver(rows, '2026-01-01', '2026-12-31');
  const box1 = allocateByShareDays(rows, '2026-01-01', '2026-12-31', 8_000_000);
  t.deepEqual(
    [
      over.stretches,
      over.shareholders.map((s) => [
        s.party,
        s.shareDays,
        `${s.fraction.numerator}/${s.fraction.denominator}`,
        s.percent,
      ]),
      [...box1],
      [...box1.values()].reduce((x, v) => x + v, 0),
    ],
    [
      [
        {
          fromDate: '2026-01-01',
          toDate: '2026-06-30',
          days: 181,
          totalShares: 100,
        },
        {
          fromDate: '2026-07-01',
          toDate: '2026-12-31',
          days: 184,
          totalShares: 100,
        },
      ],
      [
        // (181 × 75 + 184 × 50) / (365 × 100) = 22775/36500 = 911/1460
        [A, 181 * 75 + 184 * 50, '911/1460', '62.3973'],
        [B, 365 * 25, '1/4', '25.0000'],
        // 184 × 25 / 36500 = 46/365
        [C, 184 * 25, '46/365', '12.6027'],
      ],
      [
        // 49,917.808… + 20,000 + 10,082.191…: the cent left goes to A
        // (the larger remainder, .808 against .191).
        [A, 4_991_781],
        [B, 2_000_000],
        [C, 1_008_219],
      ],
      8_000_000,
    ],
    'split by days (181 and 184); A 49,917.81, B 20,000.00, C 10,082.19: exactly 80,000.00; percent adds to 100.0000'
  );
  t.end();
});

test('exact sums: three equal holders, a loss, a leap year, a sale on the year’s last day', (t) => {
  const three = [
    row(A, 1, '2026-01-01'),
    row(B, 1, '2026-01-01'),
    row(C, 1, '2026-01-01'),
  ];
  const leap = [row(A, 2, '2028-01-01'), row(B, 1, '2028-01-01')];
  // A sells all to B on 2026-12-31: held from 2027-01-01.
  const lastDay = [
    row(A, 60, '2026-01-01'),
    row(B, 40, '2026-01-01'),
    row(A, 0, '2027-01-01'),
    row(B, 100, '2027-01-01'),
  ];
  t.deepEqual(
    [
      [...allocateByShareDays(three, '2026-01-01', '2026-12-31', 100)],
      [...allocateByShareDays(three, '2026-01-01', '2026-12-31', -100)],
      shareDaysOver(three, '2026-01-01', '2026-12-31').shareholders.map(
        (s) => s.percent
      ),
      shareDaysOver(leap, '2028-01-01', '2028-12-31').days,
      [...allocateByShareDays(leap, '2028-01-01', '2028-12-31', 366_00)],
      [...allocateByShareDays(lastDay, '2026-01-01', '2026-12-31', 1_000_00)],
    ],
    [
      [
        [A, 34],
        [B, 33],
        [C, 33],
      ],
      [
        [A, -34],
        [B, -33],
        [C, -33],
      ],
      ['33.3334', '33.3333', '33.3333'],
      366,
      [
        [A, 244_00],
        [B, 122_00],
      ],
      [
        [A, 60_000],
        [B, 40_000],
      ],
    ],
    '1 cent to the first by name on a tie; a loss the same, negative; 2028 has 366 days; a sale on 12-31 leaves the year unchanged'
  );
  t.end();
});

test('days without shareholders: listed by share-days, refused by the allocation', (t) => {
  const late = [row(A, 10, '2026-03-01')];
  const over = shareDaysOver(late, '2026-01-01', '2026-12-31');
  let err: Any = null;
  try {
    allocateByShareDays(late, '2026-01-01', '2026-12-31', 1000);
  } catch (e) {
    err = e;
  }
  let none: Any = null;
  try {
    allocateByShareDays([], '2026-01-01', '2026-12-31', 1000);
  } catch (e) {
    none = e;
  }
  t.deepEqual(
    [
      over.daysWithoutShares,
      over.shareholders.map((s) => [s.party, s.percent]),
      err instanceof ShareAllocationError,
      err?.code,
      /59 day\(s\)/.test(err?.message ?? ''),
      none?.code,
    ],
    [
      59,
      // A's part of the year's items: 306/365 (the rest went to no one).
      [[A, '83.8356']],
      true,
      'DAYS_WITHOUT_SHARES',
      true,
      'NO_SHAREHOLDERS',
    ],
    'January and February (59 days) without shares: listed; allocation refused so no day’s part goes to no one'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* The company: setup, the owner's write, get_shareholders             */
/* ------------------------------------------------------------------ */

test('setup: the approver token', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

async function company(organizationType: string): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `S Corp Sample ${organizationType} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const name of [A, B, C])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  opened.push(fyo);
  return fyo;
}

const settings = (fyo: Fyo, body: Any) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        ...body,
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'shareholders (synthetic)',
      },
      headers: auth(),
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const read = async (fyo: Fyo, args: Any) =>
  (await invokeAgentTool(fyo, 'get_shareholders', args)).result as Any;
const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    const x = e as Any;
    return {
      code: x.code,
      reason: x.details?.reason ?? null,
      message: String(x.message),
    };
  }
};

test('the pack: "S corporation" offered at setup on the Standard chart; nothing new in a fresh company', async (t) => {
  const offered = offeredOrganizationTypes('us').find(
    (x) => x.value === 's-corp'
  );
  const fyo = await company('s-corp');
  const cc = await company('c-corp');
  const accounts = async (f: Fyo) =>
    (
      (await f.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
      })) as Any[]
    )
      .map((r) => r.name)
      .sort();
  t.deepEqual(
    [
      offered?.available,
      offered?.issue,
      offered?.chartOfAccounts,
      await organizationTypeOn(fyo, '2026-01-01'),
      await accounts(fyo),
      (await accounts(fyo)).includes(SHAREHOLDER_DISTRIBUTIONS),
    ],
    [
      true,
      null,
      offeredOrganizationTypes('us').find((x) => x.value === 'c-corp')
        ?.chartOfAccounts,
      's-corp',
      await accounts(cc),
      false,
    ],
    'available, no issue, the C corporation’s chart; an S corporation starts with the same accounts, no Shareholder Distributions yet'
  );
  t.end();
});

test('the owner records shareholders: issue, transfer (held from the next day), correction; get_shareholders reads them', async (t) => {
  const fyo = await company('s-corp');
  const issueA = await settings(fyo, {
    shareholding: { kind: 'issued', date: '2026-01-01', party: A, shares: 75 },
  });
  const issueB = await settings(fyo, {
    shareholding: { kind: 'issued', date: '2026-01-01', party: B, shares: 25 },
  });
  const sale = await settings(fyo, {
    shareholding: {
      kind: 'transferred',
      date: '2026-06-30',
      from: A,
      to: C,
      shares: 25,
    },
  });
  t.deepEqual(
    [
      [
        issueA.status,
        issueA.payload.changed,
        /^APA-/.test(issueA.payload.actionId),
      ],
      issueB.status,
      [sale.status, sale.payload.changed],
      sale.payload.settings.shareholding.history.map((h: Any) => [
        h.party,
        h.shares,
        h.effectiveFrom,
        h.kind,
        h.changeDate,
      ]),
    ],
    [
      [200, true, true],
      200,
      [200, true],
      [
        [A, 75, '2026-01-01', 'issued', '2026-01-01'],
        [B, 25, '2026-01-01', 'issued', '2026-01-01'],
        [A, 50, '2026-07-01', 'transferred', '2026-06-30'],
        [C, 25, '2026-07-01', 'transferred', '2026-06-30'],
      ],
    ],
    'recorded with an approver action each; the sale on 06-30 held from 07-01 on both sides'
  );

  const on = async (asOf: string) =>
    (await read(fyo, { asOf })).shareholders.map((x: Any) => [
      x.party,
      x.shares,
      x.percent,
    ]);
  const year = await read(fyo, { asOf: '2026-12-31', fiscalYear: '2026' });
  t.deepEqual(
    [
      await on('2026-06-30'),
      await on('2026-07-01'),
      year.year.shareholders.map((x: Any) => [x.party, x.shareDays, x.percent]),
      [year.year.days, year.year.daysWithoutShares],
      JSON.stringify(year).match(/"(amount|box1|ordinaryIncome|allocated)"/g),
      /a shareholder for the day of the disposition/.test(year.rule.text) &&
        /i1120s/.test(year.rule.source),
      /Pacioli files nothing/.test(year.note),
    ],
    [
      [
        [A, 75, '75.0000'],
        [B, 25, '25.0000'],
      ],
      [
        [A, 50, '50.0000'],
        [B, 25, '25.0000'],
        [C, 25, '25.0000'],
      ],
      [
        [A, 181 * 75 + 184 * 50, '62.3973'],
        [B, 365 * 25, '25.0000'],
        [C, 184 * 25, '12.6027'],
      ],
      [365, 0],
      null,
      true,
      true,
    ],
    'the seller holds on the day of the sale; the year by share-days; no amounts anywhere (plan decision 3)'
  );

  // A correction to the count already held changes nothing; a real one
  // records a row.
  const same = await settings(fyo, {
    shareholding: {
      kind: 'correction',
      date: '2026-12-01',
      party: B,
      shares: 25,
    },
  });
  const fix = await settings(fyo, {
    shareholding: {
      kind: 'correction',
      date: '2026-12-01',
      party: B,
      shares: 30,
    },
  });
  t.deepEqual(
    [
      [same.status, same.payload.changed, same.payload.actionId],
      [fix.status, fix.payload.changed],
      (await read(fyo, { asOf: '2026-12-01' })).totalShares,
    ],
    [[200, false, null], [200, true], 105],
    'a correction to the same count: unchanged, nothing recorded; to 30: recorded (105 shares in all)'
  );
  t.end();
});

test('refused in words, nothing changed', async (t) => {
  const fyo = await company('s-corp');
  await settings(fyo, {
    shareholding: { kind: 'issued', date: '2026-01-01', party: A, shares: 10 },
  });
  const tries = [
    { kind: 'transferred', date: '2026-03-01', from: A, to: B, shares: 11 },
    {
      kind: 'issued',
      date: '2026-01-01',
      party: 'Nobody (synthetic)',
      shares: 5,
    },
    { kind: 'transferred', date: '2026-03-01', from: A, to: A, shares: 1 },
    { kind: 'issued', date: '2026-01-01', party: A, shares: 0 },
    { kind: 'dividend', date: '2026-01-01', party: A, shares: 1 },
  ];
  const got: Any[] = [];
  for (const shareholding of tries) {
    const r = await settings(fyo, { shareholding });
    got.push([r.status, r.payload.code, r.payload.details?.reason ?? null]);
  }
  // Out of order: a change for A from 2026-05-01 recorded, then one from
  // 2026-04-01.
  await settings(fyo, {
    shareholding: {
      kind: 'correction',
      date: '2026-05-01',
      party: A,
      shares: 12,
    },
  });
  const early = await settings(fyo, {
    shareholding: { kind: 'issued', date: '2026-04-01', party: A, shares: 1 },
  });
  // An issue adds to what the party holds (12 + 3), never replaces it.
  await settings(fyo, {
    shareholding: { kind: 'issued', date: '2026-06-01', party: A, shares: 3 },
  });
  const history = (await read(fyo, { asOf: '2026-12-31' })).history;
  const words = (r: Any) => String(r.payload.error ?? '');
  t.deepEqual(
    [
      got,
      [early.status, early.payload.details?.reason],
      /record changes in date order/.test(words(early)) &&
        /Nothing was changed\.$/.test(words(early)),
      history.map((h: Any) => [h.party, h.shares, h.effectiveFrom]),
    ],
    [
      [
        [422, 'BUSINESS_RULE_VIOLATION', 'SHARES_NOT_HELD'],
        [404, 'NOT_FOUND', null],
        [400, 'VALIDATION_ERROR', null],
        [400, 'VALIDATION_ERROR', null],
        [400, 'VALIDATION_ERROR', null],
      ].map((x) => x),
      [422, 'SHAREHOLDING_OUT_OF_ORDER'],
      true,
      [
        [A, 10, '2026-01-01'],
        [A, 12, '2026-05-01'],
        [A, 15, '2026-06-01'],
      ],
    ],
    'more than held, an unknown party, a transfer to oneself, 0 issued, an unknown kind, a change before a later one: refused; only the good rows stand, an issue adding to the holding'
  );

  // A C corporation: no shareholders written or read.
  const cc = await company('c-corp');
  const w = await settings(cc, {
    shareholding: { kind: 'issued', date: '2026-01-01', party: A, shares: 10 },
  });
  const r = await refusal(read(cc, { asOf: '2026-06-30' }));
  t.deepEqual(
    [
      [w.status, w.payload.details?.reason],
      [r?.code, r?.reason, /organization type "s-corp"/.test(r?.message ?? '')],
    ],
    [
      [422, 'NOT_AN_S_CORP'],
      ['BUSINESS_RULE_VIOLATION', 'SHAREHOLDERS_NOT_AN_S_CORP', true],
    ],
    'a C corporation: the write and get_shareholders are refused'
  );
  t.end();
});

test('a C corporation that elects S status: the type changes on the same chart; a year that isn’t S throughout is refused for share-days', async (t) => {
  const fyo = await company('c-corp');
  const change = await settings(fyo, { organizationType: 's-corp' });
  const today = await companyToday(fyo);
  const typeToday = await organizationTypeOn(fyo, today);
  const fy = today.slice(0, 4);
  const r =
    today > `${fy}-01-01`
      ? await refusal(read(fyo, { asOf: today, fiscalYear: fy }))
      : null;
  t.deepEqual(
    [
      change.status,
      typeToday,
      // Refused whenever the election falls after the year's first day
      // (it does, except on a 1 January run).
      today > `${fy}-01-01`
        ? [r?.reason, /throughout/.test(r?.message ?? '')]
        : r,
    ],
    [
      200,
      's-corp',
      today > `${fy}-01-01` ? ['SHAREHOLDERS_NOT_AN_S_CORP', true] : null,
    ],
    'the election is a dated type change (no chart change); the year it falls in has two short tax years: refused for share-days'
  );
  t.end();
});

test('Shareholder Distributions: made on first use beside Capital Stock, used again; a closed or wrong-kind one refused', async (t) => {
  const fyo = await company('s-corp');
  const first = await ensureSCorpAccounts(fyo);
  const again = await ensureSCorpAccounts(fyo);
  const acc = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name', 'parentAccount', 'rootType', 'isGroup', 'accountType'],
      filters: { name: SHAREHOLDER_DISTRIBUTIONS },
    })) as Any[]
  )[0];
  const capital = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['parentAccount'],
      filters: { name: 'Capital Stock' },
    })) as Any[]
  )[0];
  t.deepEqual(
    [
      first.distributions,
      again.distributions,
      [acc.parentAccount, acc.rootType, !!acc.isGroup, acc.accountType],
    ],
    [
      { name: SHAREHOLDER_DISTRIBUTIONS, created: true },
      { name: SHAREHOLDER_DISTRIBUTIONS, created: false },
      [capital.parentAccount, 'Equity', false, 'Equity'],
    ],
    'an Equity leaf beside Capital Stock, once'
  );

  await fyo.db.update(ModelNameEnum.Account, {
    name: SHAREHOLDER_DISTRIBUTIONS,
    disabled: true,
  });
  const closed = await refusal(ensureSCorpAccounts(fyo));
  const other = await company('s-corp');
  await other.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: SHAREHOLDER_DISTRIBUTIONS,
      parentAccount: 'Indirect Expenses',
      rootType: 'Expense',
      isGroup: false,
    })
    .sync();
  let wrong: Any = null;
  try {
    await ensureSCorpAccounts(other);
  } catch (e) {
    wrong = e;
  }
  t.deepEqual(
    [
      closed?.code,
      wrong instanceof SCorpAccountError,
      wrong?.code,
      /never an expense/.test(wrong?.message ?? ''),
    ],
    ['ACCOUNT_CLOSED', true, 'NOT_AN_EQUITY_ACCOUNT', true],
    'closed: refused; an expense account by that name: refused (distributions are equity)'
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
