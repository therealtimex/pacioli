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
  holdingsOn,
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
import { firstOfEach } from './triedTwice360';

const twice = firstOfEach();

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
  name: String(seq),
  party,
  shares,
  effectiveFrom,
  kind: 'issued',
  changeDate: effectiveFrom,
  approverId: 'x',
  reason: 'x',
  actionId: null,
  withdrawn: false,
  withdrawnBy: null,
  withdrawnReason: null,
  withdrawActionId: null,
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
      // tools r173: the days themselves (Product/UX words-r163b Q2).
      err?.message,
      none?.code,
    ],
    [
      59,
      // A's part of the year's items: 306/365 (the rest went to no one).
      [[A, '83.8356']],
      true,
      'DAYS_WITHOUT_SHARES',
      "From 2026-01-01 to 2026-02-28 (59 days), no shareholder held shares, so those days' part would go to no one. The owner records the shareholders for those days on the Shareholders page, under Lists.",
      'NO_SHAREHOLDERS',
    ],
    'January and February (59 days) without shares: listed; allocation refused so no day’s part goes to no one'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* The company: setup, the owner's write, get_shareholders             */
/* ------------------------------------------------------------------ */

test('the same day twice: the later recorded row wins, whichever count is larger (verifier-2 r152 S3-1)', (t) => {
  const down = [row(A, 10, '2026-02-01'), row(A, 7, '2026-02-01')];
  const up = [row(B, 7, '2026-02-01'), row(B, 10, '2026-02-01')];
  t.deepEqual(
    [
      holdingsOn(down, '2026-02-01').get(A),
      holdingsOn(up, '2026-02-01').get(B),
      holdingsOn(down, '2026-01-31').get(A),
      shareDaysOver(down, '2026-02-01', '2026-02-28').shareholders[0]
        ?.shareDays,
    ],
    [7, 10, undefined, 28 * 7],
    'on 02-01 the later row (7, then 10) is the count'
  );
  t.end();
});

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
  // A correction the same day as the issue it puts right (S3-1): the
  // later recorded row is the count (15 → 14).
  const sameDay = await settings(fyo, {
    shareholding: {
      kind: 'correction',
      date: '2026-06-01',
      party: A,
      shares: 14,
    },
  });
  const onSameDay = (await read(fyo, { asOf: '2026-06-01' })).shareholders;
  const history = (await read(fyo, { asOf: '2026-12-31' })).history;
  const words = (r: Any) => String(r.payload.error ?? '');
  t.deepEqual(
    [
      got,
      [early.status, early.payload.details?.reason],
      // r152b (S2-2): the refusal names the later change and says to
      // withdraw it first.
      words(early),
      history.map((h: Any) => [h.party, h.shares, h.effectiveFrom]),
      [sameDay.status, onSameDay.map((x: Any) => [x.party, x.shares])],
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
      `${A} already has a change that counts after 2026-04-01: the correction of ${A} to 12 shares from 2026-05-01. Rows are never rewritten: withdraw it (withdrawShareholding), record the change of 2026-04-01, then record it again. Nothing was changed.`,
      [
        [A, 10, '2026-01-01'],
        [A, 12, '2026-05-01'],
        [A, 15, '2026-06-01'],
        [A, 14, '2026-06-01'],
      ],
      [200, [[A, 14]]],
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
      [w.status, w.payload.details?.reason, w.payload.error],
      [
        w.payload.details?.organizationType,
        w.payload.details?.sCorporationFrom,
      ],
      [r?.code, r?.reason, /organization type "s-corp"/.test(r?.message ?? '')],
    ],
    [
      [
        422,
        'NOT_AN_S_CORP',
        'On 2026-01-01 this company was a C corporation; shareholders are recorded for an S corporation only, from the day it is one. Nothing was changed.',
      ],
      ['c-corp', null],
      ['BUSINESS_RULE_VIOLATION', 'SHAREHOLDERS_NOT_AN_S_CORP', true],
    ],
    'a C corporation: the write (the type in words, r152b S3; the id in details) and get_shareholders are refused'
  );
  t.end();
});

test('a C corporation that elects S status: from a fiscal year’s start the owner chooses (IRC §1362(b)), on the same chart (r152b S2-1)', async (t) => {
  // Each election on its own synthetic company. The company's year runs
  // with the calendar; the day the test runs decides "this" year.
  const cc = await company('c-corp');
  const today = await companyToday(cc);
  const thisStart = `${today.slice(0, 4)}-01-01`;
  const nextStart = `${Number(today.slice(0, 4)) + 1}-01-01`;
  const dayBefore = `${Number(today.slice(0, 4)) - 1}-12-31`;

  // Asked with no day, or a day on a change that isn't into S.
  const none = await settings(cc, { organizationType: 's-corp' });
  const notHere = await settings(cc, {
    organizationType: 'c-corp',
    organizationTypeFrom: 'thisFiscalYear',
  });

  // This fiscal year's start: S from then (the day before stays C), and
  // the year is S throughout, so its share-days are read.
  const now = await settings(cc, {
    organizationType: 's-corp',
    organizationTypeFrom: 'thisFiscalYear',
  });
  const issued = await settings(cc, {
    shareholding: { kind: 'issued', date: thisStart, party: A, shares: 100 },
  });
  const year = await read(cc, {
    asOf: today,
    fiscalYear: today.slice(0, 4),
  });

  // The next fiscal year's start: held; C today; shareholders from then.
  const later = await company('c-corp');
  const held = await settings(later, {
    organizationType: 's-corp',
    organizationTypeFrom: 'nextFiscalYear',
  });
  const early = await settings(later, {
    shareholding: { kind: 'issued', date: today, party: A, shares: 10 },
  });
  const fromNext = await settings(later, {
    shareholding: { kind: 'issued', date: nextStart, party: A, shares: 10 },
  });

  t.deepEqual(
    [
      [
        none.status,
        none.payload.details?.reason,
        none.payload.details?.choices,
      ],
      /§1362\(b\)/.test(String(none.payload.error)),
      [notHere.status, notHere.payload.details?.reason],
      [now.status, now.payload.organizationTypeRequest?.effectiveFrom],
      [
        await organizationTypeOn(cc, dayBefore),
        await organizationTypeOn(cc, thisStart),
        await organizationTypeOn(cc, today),
      ],
      /IRC §1362\(b\)/.test(now.payload.organizationTypeRequest?.words) &&
        /A late election for this year is recorded the same way/.test(
          now.payload.organizationTypeRequest?.words
        ),
      [issued.status, year.year.shareholders[0]?.percent],
      [
        held.status,
        held.payload.organizationTypeRequest?.held,
        held.payload.settings.organizationTypeChange,
        await organizationTypeOn(later, today),
      ],
      [
        early.status,
        early.payload.error,
        early.payload.details?.sCorporationFrom,
      ],
      fromNext.status,
    ],
    [
      [
        400,
        'S_ELECTION_FROM_NEEDED',
        { thisFiscalYear: thisStart, nextFiscalYear: nextStart },
      ],
      true,
      [400, 'S_ELECTION_FROM_NOT_HERE'],
      [200, thisStart],
      ['c-corp', 's-corp', 's-corp'],
      true,
      [200, '100.0000'],
      [200, true, { value: 's-corp', effectiveFrom: nextStart }, 'c-corp'],
      [
        422,
        `On ${today} this company is a C corporation; it is an S corporation from ${nextStart}. Record shareholders from ${nextStart} or a later day. Nothing was changed.`,
        nextStart,
      ],
      200,
    ],
    'no day: refused with both starts; this year: S from its first day, the year readable; next year: held, shareholders from its start, the refusal in words'
  );

  // A type change already inside this year: an election can't go back
  // over it (skipped on a run on the year's first day).
  if (today > thisStart) {
    const moved = await company('c-corp');
    const sole = await settings(moved, { organizationType: 'sole-proprietor' });
    const back = await settings(moved, {
      organizationType: 's-corp',
      organizationTypeFrom: 'thisFiscalYear',
    });
    t.deepEqual(
      [sole.status, back.status, back.payload.details?.reason],
      [200, 422, 'TYPE_CHANGED_THIS_YEAR'],
      'a change inside this year already: an election from its start refused'
    );
  }
  t.end();
});

test('the owner withdraws the latest change, latest first, and records an earlier one (r152b S2-2; Product/UX’s two cases)', async (t) => {
  const fyo = await company('s-corp');
  const changes = async () =>
    (await settings(fyo, { timeZone: 'America/Los_Angeles' })).payload.settings
      .shareholding.changes as Any[];
  // Case 1: a count typed wrong (90 for 95), noticed after a transfer.
  await settings(fyo, {
    shareholding: { kind: 'issued', date: '2026-03-10', party: A, shares: 90 },
  });
  const sale = await settings(fyo, {
    shareholding: {
      kind: 'transferred',
      date: '2026-03-15',
      from: A,
      to: B,
      shares: 10,
    },
  });
  const fix = await settings(fyo, {
    shareholding: {
      kind: 'correction',
      date: '2026-03-10',
      party: A,
      shares: 95,
    },
  });
  const list = await changes();
  const issueId = list.find((c) => c.kind === 'issued').change;
  const tooEarly = await settings(fyo, {
    withdrawShareholding: { change: issueId },
  });
  const out = await twice.run(fyo, 'withdrawShareholding', () =>
    settings(fyo, { withdrawShareholding: { change: sale.payload.actionId } })
  );
  // Withdrawn: the sale no longer counts (A holds the 90 again).
  const between = (await read(fyo, { asOf: '2026-03-16' })).shareholders.map(
    (x: Any) => [x.party, x.shares]
  );
  const again = await settings(fyo, {
    withdrawShareholding: { change: sale.payload.actionId },
  });
  const unknown = await settings(fyo, {
    withdrawShareholding: { change: 'APA-9999' },
  });
  const fixed = await settings(fyo, {
    shareholding: {
      kind: 'correction',
      date: '2026-03-10',
      party: A,
      shares: 95,
    },
  });
  const resold = await settings(fyo, {
    shareholding: {
      kind: 'transferred',
      date: '2026-03-15',
      from: A,
      to: B,
      shares: 10,
    },
  });
  const action = (
    (await fyo.db.getAllRaw('ApproverAction', {
      fields: ['action', 'approverId', 'reason', 'detail'],
      filters: { name: out.payload.actionId },
    })) as Any[]
  )[0];
  const history = (await read(fyo, { asOf: '2026-12-31' })).history as Any[];
  t.deepEqual(
    [
      [
        fix.status,
        fix.payload.details?.reason,
        fix.payload.details?.withdrawFirst,
      ],
      /the transfer on 2026-03-15 from .* \(it counts from 2026-03-16\)/.test(
        fix.payload.error
      ),
      list.map((c: Any) => [c.kind, c.withdrawable]),
      [tooEarly.status, tooEarly.payload.details?.reason],
      [
        out.status,
        out.payload.changed,
        out.payload.withdrawShareholdingRequest?.words,
      ],
      between,
      [again.status, again.payload.changed],
      [unknown.status, unknown.payload.code],
      [fixed.status, resold.status, resold.payload.shareholdingRequest?.words],
      [action.action, action.approverId, JSON.parse(action.detail).kind],
      history.map((h: Any) => [
        h.party,
        h.shares,
        h.effectiveFrom,
        h.withdrawn ?? false,
      ]),
      (await read(fyo, { asOf: '2026-03-16' })).shareholders.map((x: Any) => [
        x.party,
        x.shares,
      ]),
    ],
    [
      [422, 'SHAREHOLDING_OUT_OF_ORDER', [sale.payload.actionId]],
      true,
      [
        ['transferred', true],
        ['issued', false],
      ],
      [422, 'SHAREHOLDING_NOT_LATEST'],
      [
        200,
        true,
        `Withdrew the transfer on 2026-03-15 from ${A} to ${B} (it counts from 2026-03-16). The rows stay in the history, marked withdrawn.`,
      ],
      [[A, 90]],
      [200, false],
      [404, 'NOT_FOUND'],
      [
        200,
        200,
        `Recorded a transfer of 10 shares from ${A} to ${B} on 2026-03-15, which counts from 2026-03-16: the seller holds the shares on the day of the sale. From 2026-03-16 ${A} holds 85 and ${B} 10.`,
      ],
      ['withdraw_shareholding', 'Owner (synthetic)', 'transferred'],
      [
        [A, 90, '2026-03-10', false],
        [A, 95, '2026-03-10', false],
        [A, 80, '2026-03-16', true],
        [B, 10, '2026-03-16', true],
        [A, 85, '2026-03-16', false],
        [B, 10, '2026-03-16', false],
      ],
      [
        [A, 85],
        [B, 10],
      ],
    ],
    'case 1: the correction refused naming the transfer; withdrawn latest first (recorded, rows kept); then corrected and sold again'
  );

  // Case 2: an issue remembered late, with an unrelated later change for
  // another party that doesn't block the withdrawal.
  const two = await company('s-corp');
  const on = (body: Any) => settings(two, { shareholding: body });
  await on({ kind: 'issued', date: '2026-01-01', party: A, shares: 100 });
  const t2 = await on({
    kind: 'transferred',
    date: '2026-06-30',
    from: A,
    to: B,
    shares: 25,
  });
  await on({ kind: 'issued', date: '2026-09-01', party: C, shares: 10 });
  const late = await on({
    kind: 'issued',
    date: '2026-03-01',
    party: A,
    shares: 20,
  });
  const w2 = await settings(two, {
    withdrawShareholding: { change: t2.payload.actionId },
  });
  const ok = await on({
    kind: 'issued',
    date: '2026-03-01',
    party: A,
    shares: 20,
  });
  const re = await on({
    kind: 'transferred',
    date: '2026-06-30',
    from: A,
    to: B,
    shares: 25,
  });
  const year = await read(two, { asOf: '2026-12-31', fiscalYear: '2026' });
  t.deepEqual(
    [
      [late.status, late.payload.details?.reason],
      [w2.status, ok.status, re.status],
      year.year.shareholders.map((x: Any) => [x.party, x.shareDays]),
    ],
    [
      [422, 'SHAREHOLDING_OUT_OF_ORDER'],
      [200, 200, 200],
      [
        [A, 59 * 100 + 122 * 120 + 184 * 95],
        [B, 184 * 25],
        [C, 122 * 10],
      ],
    ],
    'case 2: the late issue refused, the transfer withdrawn (C’s later issue doesn’t block it), then both in date order: share-days follow'
  );
  t.end();
});

test('any party may be a shareholder: a Supplier-only or Customer-only party (r152b S4-2)', async (t) => {
  const fyo = await company('s-corp');
  const S = 'Shareholder Supplier-role (synthetic)';
  const K = 'Shareholder Customer-role (synthetic)';
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: S, role: 'Supplier' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: K, role: 'Customer' })
    .sync();
  const a = await settings(fyo, {
    shareholding: { kind: 'issued', date: '2026-01-01', party: S, shares: 1 },
  });
  const b = await settings(fyo, {
    shareholding: { kind: 'issued', date: '2026-01-01', party: K, shares: 1 },
  });
  t.deepEqual([a.status, b.status], [200, 200], 'the role is not read');
  t.end();
});

test('r152 follow-ups (tools r153): a buyer’s later change blocks the withdrawal; out of S and back in next year; the words', async (t) => {
  // verifier-2 r152b S3-1 (X1): A→B, then B→C; A→B isn't B's latest.
  const fyo = await company('s-corp');
  const on = (body: Any) => settings(fyo, { shareholding: body });
  await on({ kind: 'issued', date: '2026-01-01', party: A, shares: 100 });
  const ab = await on({
    kind: 'transferred',
    date: '2026-03-01',
    from: A,
    to: B,
    shares: 60,
  });
  const bc = await on({
    kind: 'transferred',
    date: '2026-05-01',
    from: B,
    to: C,
    shares: 50,
  });
  const first = await settings(fyo, {
    withdrawShareholding: { change: ab.payload.actionId },
  });

  // verifier-2 r152b S3-1 (X3): out of S today, back in from the next
  // fiscal year: held, not blocked by today's change.
  const out = await company('s-corp');
  const today = await companyToday(out);
  const next = `${Number(today.slice(0, 4)) + 1}-01-01`;
  const toC = await settings(out, { organizationType: 'c-corp' });
  const back = await settings(out, {
    organizationType: 's-corp',
    organizationTypeFrom: 'nextFiscalYear',
  });
  // Product/UX r152b S4-2: get_shareholders on today's C corporation names
  // the held election and the year to ask for.
  const read1 = await refusal(read(out, { asOf: today }));
  const readErr = await (async () => {
    try {
      await read(out, { asOf: today });
      return null;
    } catch (e) {
      return (e as Any).details;
    }
  })();
  // verifier-2 r152 S4-2: a fiscal year before the books begin.
  const before = await refusal(
    read(fyo, { asOf: '2026-06-30', fiscalYear: '2025' })
  );

  t.deepEqual(
    [
      [
        first.status,
        first.payload.details?.reason,
        first.payload.details?.withdrawFirst,
      ],
      [toC.status, back.status, back.payload.organizationTypeRequest?.held],
      // Product/UX r152b S4-1: the late-election sentence fits this year's
      // choice only.
      /late election/i.test(back.payload.organizationTypeRequest?.words),
      [read1?.reason, readErr?.sCorporationFrom],
      new RegExp(
        `It becomes an S corporation on ${next}; ask from that day \\(fiscalYear ${next.slice(
          0,
          4
        )}`
      ).test(read1?.message ?? ''),
      [
        before?.reason ?? before?.code,
        /before this company's books begin, on 2026-01-01/.test(
          before?.message ?? ''
        ),
      ],
    ],
    [
      [422, 'SHAREHOLDING_NOT_LATEST', [bc.payload.actionId]],
      [200, 200, true],
      false,
      ['SHAREHOLDERS_NOT_AN_S_CORP', next],
      true,
      ['SHAREHOLDERS_BEFORE_THE_BOOKS', true],
    ],
    'X1: the buyer’s later sale blocks it; X3: back in from next year, held; the held election named; a year before the books refused'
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

test('360: it can be confirmed with a passkey', (t) => {
  twice.all(t, ['withdrawShareholding']);
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
