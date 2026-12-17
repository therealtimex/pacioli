/**
 * #116 round 116-1 (tools r142): the micro-enterprise pack (Circular
 * 58/2026). Plan: team/tools-dev/plan-116-micro.md §3, row 116-1.
 *
 * - **The pack** (regional/vnMicro.ts): the regime by fiscal year (a year
 *   starting 2026-06-30 is on TT132, one starting 2026-07-01 on TT58;
 *   Q-116-2); the four groups and their books; Decree 80's criteria as a
 *   note, never a refusal (10 people in, 11 out; "không quá"); Decree 141's
 *   CIT note; the %-of-revenue rates; the two preview maps (Q-116-6,
 *   Q-116-7), whose TT133 accounts are leaves of the chart.
 * - **The type `micro`** on TT133's chart, hidden; the chart still reads
 *   as tt133.
 * - **The dated type:** a change into or out of micro takes effect at the
 *   next fiscal year's start, or this one's when nothing is posted in it
 *   (posted last year, or posted and cancelled, doesn't count); while it
 *   waits only taking it back is accepted.
 * - **The tax group, dated to any day** (a mid-year change), refused for a
 *   company that is not micro on that day; agents can't set it.
 *
 * Dates are the company's own (its today, its fiscal year), so the pins
 * hold on any day the suite runs. Synthetic companies only.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { AgentToolError } from 'agent-tools/errors';
import { invokeAgentTool } from 'agent-tools/invoke';
import { AGENT_TOOLS } from 'agent-tools/registry';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import { companyToday } from 'models/companyTimeZone';
import { toCalendarDate } from 'utils/dates';
import * as pack from 'regional/vnMicro';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const APPROVER_TOKEN = 'test-approver-token-micro116-0123456789';
const AGENT_TOKEN = 'test-agent-token-micro116-0123456789abcd';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;

const VN_CHART = 'Vietnam - Hệ thống tài khoản TT133';

const opened: Fyo[] = [];

async function company(
  organizationType = 'micro',
  /** tools r147: a fiscal year's first day (default 1 January). */
  fiscalYearStart?: string
): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Vi Mô Test Co',
    bankName: 'Test Bank',
    country: 'Vietnam',
    organizationType,
    ...(fiscalYearStart
      ? {
          fiscalYearStart,
          fiscalYearEnd: `${Number(fiscalYearStart.slice(0, 4)) + 1}-06-30`,
        }
      : {}),
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const settings = (fyo: Fyo, body: unknown, token = APPROVER_TOKEN) =>
  handleApprovalsRequest(
    {
      method: body === undefined ? 'GET' : 'POST',
      action: 'settings',
      query: {},
      body,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Json }>;

const who = (reason: string) => ({
  approverId: 'Lan Tran',
  approverKind: 'human',
  reason,
});

const setType = (fyo: Fyo, organizationType: string, token?: string) =>
  settings(fyo, { organizationType, ...who(`to ${organizationType}`) }, token);

const setGroup = (
  fyo: Fyo,
  vat: string,
  cit: string,
  effectiveFrom: string,
  token?: string
) =>
  settings(
    fyo,
    {
      microTaxGroup: { vat, cit, effectiveFrom },
      ...who(`group ${vat}/${cit}`),
    },
    token
  );

async function actions(fyo: Fyo): Promise<Json[]> {
  const out = (await handleApprovalsRequest(
    {
      method: 'GET',
      action: 'actions',
      query: {},
      body: undefined,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { payload: Json };
  return out.payload.actions ?? [];
}

const addDays = (date: string, days: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

const nextYear = (date: string) =>
  `${Number(date.slice(0, 4)) + 1}${date.slice(4)}`;

/** The company's today and its fiscal year's start (by the year's month-day). */
/** tools r147: the July fiscal year that holds today (Vietnam's zone). */
const JULY = (() => {
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const y = Number(today.slice(0, 4));
  return today >= `${y}-07-01` ? `${y}-07-01` : `${y - 1}-07-01`;
})();

async function days(fyo: Fyo) {
  const today = await companyToday(fyo);
  const value = await fyo.getValue('AccountingSettings', 'fiscalYearStart');
  const monthDay = toCalendarDate(value as Date | string)!.slice(5);
  const sameYear = `${today.slice(0, 4)}-${monthDay}`;
  const yearStart =
    sameYear <= today
      ? sameYear
      : `${Number(today.slice(0, 4)) - 1}-${monthDay}`;
  return { today, yearStart, nextYearStart: nextYear(yearStart) };
}

async function accountOf(fyo: Fyo, code: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountNumber: code },
  })) as { name: string }[];
  return rows[0].name;
}

/** A posted (or posted and cancelled) journal entry on `date`. */
async function journal(
  fyo: Fyo,
  date: string,
  cancel = false,
  entryType = 'Journal Entry'
) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType,
    date,
    userRemark: 'micro 116 test',
    accounts: [
      {
        account: await accountOf(fyo, '6422'),
        debit: fyo.pesa(100000),
        credit: fyo.pesa(0),
      },
      {
        account: await accountOf(fyo, '1111'),
        debit: fyo.pesa(0),
        credit: fyo.pesa(100000),
      },
    ],
  });
  await je.sync();
  await je.submit();
  if (cancel) await je.cancel();
}

/** A posted journal entry on `date`: debit `dr`, credit `cr`, by code. */
async function entry(
  fyo: Fyo,
  date: string,
  entryType: string,
  dr: string,
  cr: string,
  amount: number
): Promise<string> {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType,
    date,
    userRemark: 'micro 116 test',
    accounts: [
      {
        account: await accountOf(fyo, dr),
        debit: fyo.pesa(amount),
        credit: fyo.pesa(0),
      },
      {
        account: await accountOf(fyo, cr),
        debit: fyo.pesa(0),
        credit: fyo.pesa(amount),
      },
    ],
  });
  await je.sync();
  await je.submit();
  return je.name as string;
}

const model = () => import('models/organizationType');
const micro = () => import('agent-tools/micro');

/* ------------------------------------------------------------------ */
/* 1. The pack                                                         */
/* ------------------------------------------------------------------ */

test('1a. the regime by fiscal year: 2026-06-30 starts a TT132 year, 2026-07-01 a TT58 one (Q-116-2 said)', (t) => {
  for (const [start, regime] of [
    ['2025-07-01', 'TT132'],
    ['2026-01-01', 'TT132'],
    ['2026-06-30', 'TT132'],
    ['2026-07-01', 'TT58'],
    ['2026-07-02', 'TT58'],
    ['2027-01-01', 'TT58'],
  ]) {
    t.equal(pack.microRegimeOf(start).regime, regime, `${start}: ${regime}`);
  }
  const tt132 = pack.microRegimeOf('2026-06-30');
  t.equal(tt132.books, false, 'TT132: Pacioli has no TT132 books');
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.ok(
      tt132.note[lang].includes('Q-116-2'),
      `TT132 note names Q-116-2 (${lang})`
    );
  t.ok(
    pack.microRegimeOf('2026-07-01').basis.includes('Art. 12(1)'),
    'TT58 cites its Art. 12(1)'
  );
  t.end();
});

test('1b. the four groups: methods → books; B01/B02-DNSN for groups 2 and 4 only, 90 days', (t) => {
  const B = pack.MICRO_BOOK_IDS;
  const want: [string, string, number, string[]][] = [
    ['revenuePercent', 'revenuePercent', 1, [B.S1]],
    ['revenuePercent', 'taxableIncome', 2, [B.S2a, B.S2b, B.S2c, B.S2d]],
    ['deduction', 'revenuePercent', 3, [B.S3a, B.S3b]],
    ['deduction', 'taxableIncome', 4, [B.S2b, B.S2c, B.S2d, B.S3b]],
  ];
  for (const [vat, cit, group, books] of want) {
    const g = pack.microGroupOf(
      vat as pack.MicroVatMethod,
      cit as pack.MicroCitMethod
    );
    t.equal(g.group, group, `${vat} × ${cit}: group ${group}`);
    t.deepEqual(g.books, books, `group ${group}: its books`);
    t.equal(
      g.statements?.dueDays ?? null,
      group === 2 || group === 4 ? 90 : null,
      `group ${group}: statements ${
        group === 2 || group === 4 ? 'within 90 days' : 'none'
      }`
    );
  }
  t.deepEqual(
    [...pack.MICRO_OPTIONAL_BOOKS],
    [B.S4a, B.S4b, B.S4c, B.S4d],
    'S4a–S4d optional for every group'
  );
  t.end();
});

test('1c. Decree 80 criteria: 10 people in, 11 out; "không quá" (equal is within); a note, never a refusal', (t) => {
  const e = pack.microEligibility;
  const AIC = 'agricultureIndustryConstruction' as const;
  const TS = 'tradeServices' as const;
  const cases: [string, pack.MicroEligibilityInput, string][] = [
    [
      '10 people, revenue 3bn (AIC)',
      { sector: AIC, insuredHeadcount: 10, revenue: 3e9, capital: 5e9 },
      'meets',
    ],
    [
      '11 people',
      { sector: AIC, insuredHeadcount: 11, revenue: 1e9, capital: 1e9 },
      'doesNotMeet',
    ],
    [
      'revenue 3bn + 1, capital 3bn (or)',
      { sector: AIC, insuredHeadcount: 5, revenue: 3e9 + 1, capital: 3e9 },
      'meets',
    ],
    [
      'revenue and capital over 3bn',
      { sector: AIC, insuredHeadcount: 5, revenue: 3e9 + 1, capital: 3e9 + 1 },
      'doesNotMeet',
    ],
    [
      'trade: revenue 10bn',
      { sector: TS, insuredHeadcount: 10, revenue: 1e10, capital: 9e9 },
      'meets',
    ],
    [
      'trade: revenue 10bn + 1, capital 3bn + 1',
      { sector: TS, insuredHeadcount: 10, revenue: 1e10 + 1, capital: 3e9 + 1 },
      'doesNotMeet',
    ],
    [
      'no revenue yet: capital alone (Điều 9(2))',
      { sector: TS, insuredHeadcount: 2, revenue: null, capital: 3e9 },
      'meets',
    ],
    [
      'no revenue, capital 3bn + 1',
      { sector: TS, insuredHeadcount: 2, capital: 3e9 + 1 },
      'doesNotMeet',
    ],
    ['no sector', { insuredHeadcount: 2, revenue: 1e9 }, 'unknown'],
    ['no headcount', { sector: TS, revenue: 1e9 }, 'unknown'],
    [
      'a negative headcount',
      { sector: TS, insuredHeadcount: -1, revenue: 1e9 },
      'unknown',
    ],
    ['no figures', { sector: TS, insuredHeadcount: 2 }, 'unknown'],
    // tools r150 (agent r195): more than 10 people fails whatever else.
    [
      '11 people, no figures',
      { sector: TS, insuredHeadcount: 11 },
      'doesNotMeet',
    ],
    [
      '11 people, revenue and capital null',
      { sector: AIC, insuredHeadcount: 11, revenue: null, capital: null },
      'doesNotMeet',
    ],
    [
      '11 people, no sector',
      { insuredHeadcount: 11, revenue: 1e9 },
      'doesNotMeet',
    ],
    ['11 people, nothing else', { insuredHeadcount: 11 }, 'doesNotMeet'],
    ['10 people, no figures', { sector: TS, insuredHeadcount: 10 }, 'unknown'],
  ];
  for (const [label, input, verdict] of cases) {
    let out: pack.MicroEligibility | null = null;
    t.doesNotThrow(() => (out = e(input)), `${label}: never refused`);
    t.equal(out!.verdict, verdict, `${label}: ${verdict}`);
    for (const lang of ['en', 'vi', 'pl'] as const)
      t.ok(out!.note[lang].length > 20, `${label}: a note (${lang})`);
  }
  const out = e({ sector: AIC, insuredHeadcount: 11, revenue: 1e9 });
  t.ok(
    out.note.en.includes('Art. 4(2)'),
    'not meeting it: keeps TT58 to year end (Art. 4(2))'
  );
  const sized = e({ sector: TS, insuredHeadcount: 11 });
  const anySector = e({ insuredHeadcount: 11 });
  t.deepEqual(
    [
      sized.reasons,
      sized.note.en.includes('(Trade and services)'),
      anySector.reasons,
      anySector.note.en.includes('at most 10 insured people in any sector'),
      anySector.note.vi.includes('không quá 10 lao động'),
      anySector.note.pl.includes('najwyżej 10 osób'),
    ],
    [
      ['insured headcount 11 > 10, whatever the revenue and capital'],
      true,
      ['insured headcount 11 > 10, whatever the revenue and capital'],
      true,
      true,
      true,
    ],
    'tools r150: 11 people, figures or sector missing: why, and the sector’s words or every sector’s limit'
  );
  t.ok(out.basis.includes('Điều 5 khoản 1'), 'cites Decree 80 Điều 5.1');
  t.equal(out.source.kind, 'reproduction', 'marked a reproduction');
  t.ok(out.caveat.en.includes('Q-116-1'), 'the caveat names Q-116-1');
  t.end();
});

test('1d. the rates (VAT Law 48/2024 Art. 12(2)(b), Decree 320 Art. 12(4)), the CIT note, every source host allowed', (t) => {
  t.deepEqual(
    pack.MICRO_VAT_REVENUE_RATES.rows.map((r) => r.percent),
    ['1', '5', '3', '2'],
    'VAT: 1, 5, 3, 2 %'
  );
  t.deepEqual(
    pack.MICRO_CIT_REVENUE_RATES.rows.map((r) => r.percent),
    ['0.3', '1.2', '1.5', '4', '4', '0.5'],
    'CIT: 0.3, 1.2, 1.5, 4, 4, 0.5 %'
  );
  const cit = pack.MICRO_CIT_REVENUE_RATES;
  t.deepEqual(
    cit.rows.map((r) => [r.percent, r.article.en.slice(-3)]),
    [
      ['0.3', '(a)'],
      ['1.2', '(b)'],
      ['1.5', '(c)'],
      ['4', '(c)'],
      ['4', '(d)'],
      ['0.5', '(đ)'],
    ],
    'each rate with its point of Art. 12(4)'
  );
  t.ok(
    cit.rows.every((r) => !r.unconfirmed),
    'none unconfirmed: services’ 1.5% read in the Official Gazette (task vn12)'
  );
  t.ok(
    cit.checkedAgainst?.reading.en.includes('0,5%') &&
      cit.checkedAgainst.reading.vi.includes('0,5%') &&
      cit.checkedAgainst.reading.pl.includes('0,5%'),
    'the reading quotes the text, in en, vi and pl'
  );
  t.ok(
    pack.MICRO_CIT_REVENUE_RATES.appliesTo.en.includes('3 billion'),
    'CIT %: only up to 3 billion, costs undeterminable'
  );
  t.equal(
    pack.MICRO_CIT_EXEMPTION.maxRevenue,
    1_000_000_000,
    'Decree 141: ≤ 1 billion'
  );
  t.ok(
    pack.MICRO_CIT_EXEMPTION.note.en.includes('Q-116-5'),
    'the CIT note names Q-116-5'
  );
  const sources = [
    ...pack.MICRO_REGIMES.map((r) => r.source),
    pack.MICRO_CRITERIA_SOURCE.source,
    pack.MICRO_CIT_EXEMPTION.source,
    pack.MICRO_VAT_REVENUE_RATES.source,
    pack.MICRO_CIT_REVENUE_RATES.source,
    pack.TT132_TO_TT133_OPENING.source,
    cit.checkedAgainst!.source,
  ];
  for (const src of sources)
    t.ok(
      [
        'expertis.vn',
        'english.luatvietnam.vn',
        'congbaocdn.chinhphu.vn',
      ].includes(new URL(src.url).host) &&
        ['reproduction', 'translation', 'gazette'].includes(src.kind),
      `${src.text}: an allowed host (${new URL(src.url).host})`
    );
  t.end();
});

test('1e. S2b cost kinds by posting (preview, Q-116-6)', (t) => {
  t.equal(pack.MICRO_COST_KIND_MAP.status, 'preview');
  t.equal(pack.MICRO_COST_KIND_MAP.question, 'Q-116-6');
  for (const [expense, counter, kind] of [
    ['632', '1561', 'a'],
    ['6421', '152', 'a'],
    ['6422', '3341', 'b'],
    ['6421', '3383', 'b'],
    ['6422', '2141', 'c'],
    ['6422', '331', 'd'],
    ['6421', '1121', 'd'],
    ['635', '1121', 'đ'],
    ['811', '1111', 'e'],
    ['6422', '3388', 'e'],
    ['154', '152', null],
    ['8211', '3334', null],
  ] as [string, string, string | null][]) {
    t.equal(
      pack.microCostKindOf(expense, counter),
      kind,
      `${expense} against ${counter}: ${kind ?? 'not a cost S2b reads'}`
    );
  }
  t.end();
});

test('1f. the TT132 opening map (preview, Q-116-7): every TT132 account of Art. 11(1), onto TT133 leaves', async (t) => {
  const map = pack.TT132_TO_TT133_OPENING;
  t.equal(map.status, 'preview');
  t.equal(map.question, 'Q-116-7');
  t.deepEqual(
    map.rows.map((r) => r.tt132),
    [
      '1111',
      '1112',
      '1311',
      '1318',
      '3311',
      '3312',
      '3318',
      '1313',
      '33131',
      '1521',
      '1524',
      '1526',
      '211',
      '33134',
      '33138',
      '4111',
      '4118',
    ],
    "Art. 11(1)'s accounts, in its order"
  );
  t.deepEqual(
    map.rows.find((r) => r.tt132 === '4118')?.tt133,
    ['4211'],
    '4118 (LNST chưa phân phối) → 4211 at a year’s start'
  );
  const fyo = await company();
  for (const row of map.rows)
    for (const code of row.tt133) {
      const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'isGroup'],
        filters: { accountNumber: code },
      })) as { isGroup: number | boolean }[];
      t.ok(
        rows.length === 1 && !rows[0].isGroup,
        `${row.tt132} → ${code}: a leaf of the TT133 chart`
      );
    }
});

/* ------------------------------------------------------------------ */
/* 2. The type micro                                                    */
/* ------------------------------------------------------------------ */

test('2a. micro is set up on TT133’s chart, hidden; the chart still reads as tt133', async (t) => {
  const m = await model();
  const def = m.organizationTypeDef('micro')!;
  t.equal(def.chart, 'vn', 'micro: the TT133 chart');
  t.equal(def.issue, null, 'no issue left to bring it');
  t.equal(def.hiddenChart, true, 'hidden');
  t.equal(
    m.typeOfChart('vn', VN_CHART),
    'tt133',
    'the TT133 chart reads as tt133'
  );
  const options = await resolveSetupWizardOptions(getTestFyo(), {
    country: 'Vietnam',
    organizationType: 'micro',
  } as NewCompanyOptions);
  t.equal(options.chartOfAccounts, VN_CHART, 'setup: the TT133 chart');
  const fyo = await company();
  const got = await settings(fyo, undefined);
  t.equal(got.payload.settings.organizationType, 'micro', 'GET: micro');
  t.equal(
    got.payload.settings.organizationTypes.find(
      (x: Json) => x.value === 'micro'
    )?.available,
    true,
    'offered as available'
  );
});

test('2b. a company with no change recorded reads its stored type on every day; nothing waits (core-dev S4)', async (t) => {
  const m = await model();
  const fyo = await company('tt133');
  const { today, yearStart, nextYearStart } = await days(fyo);
  t.deepEqual(await m.organizationTypeHistory(fyo), [], 'no change rows');
  for (const day of [addDays(yearStart, -400), today, nextYearStart])
    t.equal(await m.organizationTypeOn(fyo, day), 'tt133', `${day}: tt133`);
  const got = await settings(fyo, undefined);
  t.equal(got.payload.settings.organizationType, 'tt133');
  t.notOk('organizationTypeChange' in got.payload.settings, 'nothing waits');
  t.notOk('microTaxGroup' in got.payload.settings, 'no micro group');
});

/* ------------------------------------------------------------------ */
/* 3. The dated type                                                    */
/* ------------------------------------------------------------------ */

test('3a. tt133 → micro with nothing posted this fiscal year: from this year’s start (posted last year doesn’t count)', async (t) => {
  const m = await model();
  const fyo = await company('tt133');
  const { today, yearStart } = await days(fyo);
  await journal(fyo, addDays(yearStart, -1));
  const out = await setType(fyo, 'micro');
  t.equal(out.status, 200, `accepted: ${out.status}`);
  t.equal(out.payload.changed, true);
  t.equal(out.payload.settings.organizationType, 'micro', 'micro today');
  t.notOk('organizationTypeChange' in out.payload.settings, 'nothing waits');
  t.equal(
    await m.organizationTypeOn(fyo, yearStart),
    'micro',
    `micro from ${yearStart}`
  );
  t.equal(
    await m.organizationTypeOn(fyo, addDays(yearStart, -1)),
    'tt133',
    'tt133 the day before'
  );
  t.equal(await m.organizationTypeOn(fyo, today), 'micro');
  const acts = await actions(fyo);
  const act = acts.find((a: Json) => a.action === 'set_organization_type');
  t.equal(act?.detail?.effectiveFrom, yearStart, 'recorded with its day');
});

test('3b. posted and cancelled this year counts as nothing posted', async (t) => {
  const m = await model();
  const fyo = await company('tt133');
  const { today, yearStart } = await days(fyo);
  await journal(fyo, today, true);
  const out = await setType(fyo, 'micro');
  t.equal(out.payload.settings.organizationType, 'micro', 'micro today');
  t.equal(
    await m.organizationTypeOn(fyo, yearStart),
    'micro',
    'from the year’s start'
  );
});

test('3c. tt133 → micro with something posted this year waits for the next fiscal year; only taking it back is accepted meanwhile', async (t) => {
  const m = await model();
  const fyo = await company('tt133');
  const { today, nextYearStart } = await days(fyo);
  await journal(fyo, today);
  const out = await setType(fyo, 'micro');
  t.equal(out.status, 200);
  t.equal(out.payload.changed, true, 'changed (the change is set)');
  t.equal(out.payload.settings.organizationType, 'tt133', 'still tt133 today');
  t.deepEqual(
    out.payload.settings.organizationTypeChange,
    { value: 'micro', effectiveFrom: nextYearStart },
    `waiting: micro from ${nextYearStart}`
  );
  t.equal(
    await m.organizationTypeOn(fyo, nextYearStart),
    'micro',
    'micro on that day'
  );
  t.equal(
    await m.organizationTypeOn(fyo, addDays(nextYearStart, -1)),
    'tt133',
    'tt133 the day before'
  );
  const read = ((await invokeAgentTool(fyo, 'get_company_context', {})) as Json)
    .result;
  t.equal(read.organizationType, 'tt133', 'agents read tt133 today');

  const again = await setType(fyo, 'micro');
  t.equal(again.payload.changed, false, 'micro again: nothing new');

  const other = await setType(fyo, 'tt99');
  t.equal(other.status, 422, `another change refused: ${other.status}`);
  t.equal(
    other.payload.details?.reason,
    'CHANGE_PENDING',
    'reason CHANGE_PENDING'
  );
  t.ok(
    String(other.payload.error).includes(nextYearStart) &&
      String(other.payload.error).includes('Nothing was changed'),
    'names the day; nothing changed'
  );

  const back = await setType(fyo, 'tt133');
  t.equal(back.payload.changed, true, 'taken back');
  t.notOk(
    'organizationTypeChange' in back.payload.settings,
    'nothing waits now'
  );
  t.equal(
    await m.organizationTypeOn(fyo, nextYearStart),
    'tt133',
    'tt133 next year too'
  );
});

test('3e. the year’s own opening entry and its year start (4212 → 4211) are not the year’s activity; an ordinary entry on that day is (core-dev S3-1)', async (t) => {
  const m = await model();
  const opened = await company('tt133');
  const { yearStart, nextYearStart } = await days(opened);
  await journal(opened, yearStart, false, 'Opening Entry');
  // A company that starts mid-year opens its balances on its first day.
  await journal(opened, addDays(yearStart, 10), false, 'Opening Entry');
  const out = await setType(opened, 'micro');
  t.equal(
    out.payload.settings.organizationType,
    'micro',
    'an Opening Entry only: micro today'
  );
  t.equal(
    await m.organizationTypeOn(opened, yearStart),
    'micro',
    `from ${yearStart}`
  );

  // Vietnam's year start (core r100): last year's profit left on 4212 moves
  // to 4211 on this year's first day. It is the year's start, not activity
  // (verifier-2 r101 S4 1, r100's yearStartEntryNames).
  const { yearStartEntryNames } = await import('models/closing/yearEnd');
  const closed = await company('tt133');
  await entry(
    closed,
    addDays(yearStart, -20),
    'Journal Entry',
    '1111',
    '4212',
    500000
  );
  const ys = await entry(
    closed,
    yearStart,
    'Closing Entry',
    '4212',
    '4211',
    500000
  );
  t.deepEqual(
    await yearStartEntryNames(closed, { date: yearStart }),
    [ys],
    'the year start is posted on the year’s first day'
  );
  const fromStart = await setType(closed, 'micro');
  t.deepEqual(
    [
      fromStart.payload.settings.organizationType,
      'organizationTypeChange' in fromStart.payload.settings,
      await m.organizationTypeOn(closed, yearStart),
    ],
    ['micro', false, 'micro'],
    'a year start only: micro from this year’s start, nothing waits'
  );

  const active = await company('tt133');
  await journal(active, yearStart);
  const waits = await setType(active, 'micro');
  t.deepEqual(
    waits.payload.settings.organizationTypeChange,
    { value: 'micro', effectiveFrom: nextYearStart },
    'an ordinary entry on the same day: waits for the next year'
  );
});

test('3d. micro → tt133 is the regime choice too: with something posted, it waits for the next fiscal year', async (t) => {
  const fyo = await company('micro');
  const { today, nextYearStart } = await days(fyo);
  await journal(fyo, today);
  const out = await setType(fyo, 'tt133');
  t.equal(out.payload.settings.organizationType, 'micro', 'micro until then');
  t.deepEqual(out.payload.settings.organizationTypeChange, {
    value: 'tt133',
    effectiveFrom: nextYearStart,
  });
});

/* ------------------------------------------------------------------ */
/* 4. The tax group                                                     */
/* ------------------------------------------------------------------ */

test('4a. the group changes mid-year on its own day; the books switch with it; history kept', async (t) => {
  const { microTaxGroupOn } = await micro();
  // tools r147: a group applies only in a Circular 58 year (one starting on
  // or after 2026-07-01): a July year that holds today.
  const fyo = await company('micro', JULY);
  const { yearStart } = await days(fyo);
  const mid = addDays(yearStart, 160);
  const first = await setGroup(
    fyo,
    'revenuePercent',
    'revenuePercent',
    yearStart
  );
  t.equal(first.status, 200, `group 1 set: ${first.status}`);
  const second = await setGroup(fyo, 'deduction', 'taxableIncome', mid);
  t.equal(second.payload.changed, true, 'group 4 set mid-year');
  const before = await microTaxGroupOn(fyo, addDays(mid, -1));
  const after = await microTaxGroupOn(fyo, mid);
  t.equal(before.group?.group, 1, 'group 1 the day before');
  t.deepEqual(before.group?.books, [pack.MICRO_BOOK_IDS.S1], "group 1's book");
  t.equal(after.group?.group, 4, `group 4 from ${mid}`);
  t.deepEqual(
    after.group?.books,
    [
      pack.MICRO_BOOK_IDS.S2b,
      pack.MICRO_BOOK_IDS.S2c,
      pack.MICRO_BOOK_IDS.S2d,
      pack.MICRO_BOOK_IDS.S3b,
    ],
    "group 4's books"
  );
  t.equal(after.history.length, 2, 'two rows: none overwritten');
  const same = await setGroup(fyo, 'deduction', 'taxableIncome', mid);
  t.equal(
    same.payload.changed,
    false,
    'the same group from the same day: nothing new'
  );
  const acts = (await actions(fyo)).filter(
    (a: Json) => a.action === 'set_micro_tax_group'
  );
  t.equal(acts.length, 2, 'each change recorded');
  const got = await settings(fyo, undefined);
  t.ok(got.payload.settings.microTaxGroup, 'GET: the micro tax group');
  t.equal(
    got.payload.settings.microTaxGroup.groups.length,
    4,
    'the four groups offered'
  );
  t.ok(
    ['TT132', 'TT58'].includes(
      got.payload.settings.microTaxGroup.regime.regime
    ),
    'with the regime of the fiscal year'
  );
});

test('4b. a company that is not micro on the day is refused the group; nothing changes', async (t) => {
  const fyo = await company('tt133');
  const { today } = await days(fyo);
  const out = await setGroup(fyo, 'revenuePercent', 'revenuePercent', today);
  t.equal(out.status, 422, `refused: ${out.status}`);
  t.equal(out.payload.code, 'BUSINESS_RULE_VIOLATION');
  t.equal(out.payload.details?.reason, 'NOT_MICRO', 'reason NOT_MICRO');
  t.ok(String(out.payload.error).includes('Nothing was changed'));
  t.equal(
    (await fyo.db.getAllRaw('MicroTaxGroup', { fields: ['name'] })).length,
    0,
    'no row'
  );
  const got = await settings(fyo, undefined);
  t.notOk(
    'microTaxGroup' in got.payload.settings,
    'GET: no micro group for tt133'
  );
});

test('4c. becoming micro next fiscal year: the group may be set from that day, not today', async (t) => {
  const fyo = await company('tt133');
  const { today, nextYearStart } = await days(fyo);
  await journal(fyo, today);
  await setType(fyo, 'micro');
  const now = await setGroup(fyo, 'revenuePercent', 'taxableIncome', today);
  t.equal(now.payload.details?.reason, 'NOT_MICRO', 'today: not micro yet');
  const then = await setGroup(
    fyo,
    'revenuePercent',
    'taxableIncome',
    nextYearStart
  );
  t.equal(then.status, 200, `from ${nextYearStart}: accepted`);
  const got = await settings(fyo, undefined);
  t.equal(
    got.payload.settings.microTaxGroup?.asOf,
    nextYearStart,
    'GET shows the group of that day'
  );
  t.equal(got.payload.settings.microTaxGroup?.group, 2, 'group 2');
});

test('4e. a change into micro taken back leaves its group rows applying to no day (core-dev S3-2)', async (t) => {
  const { microTaxGroupOn } = await micro();
  const fyo = await company('tt133');
  const { today, nextYearStart } = await days(fyo);
  await journal(fyo, today);
  await setType(fyo, 'micro');
  const set = await setGroup(fyo, 'deduction', 'taxableIncome', nextYearStart);
  t.equal(set.status, 200, 'the group set for next year');
  t.equal(
    (await microTaxGroupOn(fyo, nextYearStart)).group?.group,
    4,
    'group 4 while micro waits'
  );
  const back = await setType(fyo, 'tt133');
  t.equal(back.payload.changed, true, 'the change taken back');
  const after = await microTaxGroupOn(fyo, nextYearStart);
  t.equal(after.group, null, 'no group on a day the company is not micro');
  t.equal(after.history.length, 1, 'the row stays in the history');
  t.notOk('microTaxGroup' in back.payload.settings, 'settings: no micro group');
});

test('4f. a group set in an undone micro stretch doesn’t carry into the next one; GET asks for a group (verifier-2 r101 S3 2, steps 2 → 3 → 4)', async (t) => {
  const { microTaxGroupOn } = await micro();
  const { typeStretchStartOn } = await model();
  // tools r147: a July year, Circular 58's, so a group may apply today.
  const fyo = await company('tt133', JULY);
  const { today, yearStart, nextYearStart } = await days(fyo);
  // Step 1: nothing posted → micro from this year's start.
  const m1 = await setType(fyo, 'micro');
  t.equal(m1.payload.settings.organizationType, 'micro', 'step 1: micro now');
  const fresh = m1.payload.settings.microTaxGroup;
  t.deepEqual(
    [fresh.group, fresh.stretchFrom, typeof fresh.missing?.vi],
    [null, yearStart, 'string'],
    'no group yet: GET asks for one, for the stretch from this year’s start'
  );
  // tools r144 (verifier-2 r102 S4 2): a first stretch had no group before.
  t.deepEqual(
    [
      fresh.missing.en.includes('carry over'),
      fresh.missing.vi.includes('không được chuyển sang'),
      fresh.missing.pl.includes('nie przechodzi'),
    ],
    [false, false, false],
    'a first stretch: no "doesn’t carry over" (en, vi, pl)'
  );
  // Step 2: a group from today.
  const g1 = await setGroup(fyo, 'revenuePercent', 'revenuePercent', today);
  t.equal(g1.status, 200, 'step 2: group 1 from today');
  t.equal(g1.payload.settings.microTaxGroup.group, 1, 'group 1 in force');
  t.notOk('missing' in g1.payload.settings.microTaxGroup, 'nothing asked');
  // Step 3: nothing posted → back to tt133 from this year's start.
  const back = await setType(fyo, 'tt133');
  t.equal(back.payload.settings.organizationType, 'tt133', 'step 3: tt133');
  // Step 4: something posted this year → micro waits for the next year.
  await journal(fyo, today);
  const waits = await setType(fyo, 'micro');
  t.deepEqual(
    waits.payload.settings.organizationTypeChange,
    { value: 'micro', effectiveFrom: nextYearStart },
    'step 4: micro waits for the next fiscal year'
  );
  const shown = waits.payload.settings.microTaxGroup;
  t.deepEqual(
    [
      shown.asOf,
      shown.stretchFrom,
      shown.group,
      shown.vat,
      shown.effectiveFrom,
      shown.books,
      shown.history.length,
    ],
    [nextYearStart, nextYearStart, null, null, null, [], 1],
    'the next stretch: step 2’s group isn’t shown (kept in the history)'
  );
  t.ok(
    shown.missing.en.includes(nextYearStart) &&
      shown.missing.vi.includes(nextYearStart) &&
      shown.missing.pl.includes(nextYearStart),
    'GET asks for a group from that day, in en, vi and pl'
  );
  t.deepEqual(
    [
      shown.missing.en.includes('doesn’t carry over'),
      shown.missing.vi.includes('không được chuyển sang'),
      shown.missing.pl.includes('nie przechodzi dalej'),
    ],
    [true, true, true],
    'after step 2’s group: "doesn’t carry over" (en, vi, pl; tools r144)'
  );
  t.equal(
    await typeStretchStartOn(fyo, nextYearStart),
    nextYearStart,
    'the stretch starts at the next fiscal year'
  );
  t.equal(
    (await microTaxGroupOn(fyo, nextYearStart)).group,
    null,
    'no group in force on its first day'
  );
  // The owner sets one for the new stretch.
  const g4 = await setGroup(fyo, 'deduction', 'taxableIncome', nextYearStart);
  t.equal(g4.payload.settings.microTaxGroup.group, 4, 'group 4 from then');
  t.notOk('missing' in g4.payload.settings.microTaxGroup, 'nothing asked');
});

test('4g. micro since set-up: one stretch, every group row counts', async (t) => {
  const { typeStretchStartOn } = await model();
  // tools r147: a July year (Circular 58's), where a group may apply.
  const fyo = await company('micro', JULY);
  const { today, yearStart } = await days(fyo);
  await setGroup(fyo, 'revenuePercent', 'revenuePercent', yearStart);
  const got = await settings(fyo, undefined);
  t.deepEqual(
    [
      await typeStretchStartOn(fyo, today),
      got.payload.settings.microTaxGroup.stretchFrom,
      got.payload.settings.microTaxGroup.group,
    ],
    [null, null, 1],
    'no change recorded: no stretch start; the group set at the year’s start is in force'
  );
});

test('4d. agents cannot set it: the agent token, no token, the agent tool; no agent tool sets it', async (t) => {
  const fyo = await company('micro');
  const { today } = await days(fyo);
  t.equal(
    (await setGroup(fyo, 'deduction', 'taxableIncome', today, AGENT_TOKEN))
      .status,
    403,
    'agent token: 403'
  );
  t.equal(
    (await setGroup(fyo, 'deduction', 'taxableIncome', today, '')).status,
    401,
    'no token: 401'
  );
  let code = '';
  try {
    await invokeAgentTool(fyo, 'update_accounting_settings', {
      idempotencyKey: 'micro-agent-1',
      agentId: 'agent',
      reason: 'try',
      microTaxGroup: {
        vat: 'deduction',
        cit: 'taxableIncome',
        effectiveFrom: today,
      },
    });
  } catch (e) {
    code = e instanceof AgentToolError ? e.code : String(e);
  }
  t.equal(
    code,
    'VALIDATION_ERROR',
    'update_accounting_settings refuses microTaxGroup'
  );
  // agent r193 (116-5): get_micro_status reads the group; no write tool
  // names it, and the one read is a read.
  t.deepEqual(
    [
      Object.values(AGENT_TOOLS)
        .filter((x) => x.kind === 'write' && /micro|tax_group/i.test(x.name))
        .map((x) => x.name),
      Object.keys(AGENT_TOOLS).filter((n) => /micro|tax_group/i.test(n)),
      AGENT_TOOLS.get_micro_status?.kind,
      AGENT_TOOLS.get_micro_untaken_entries?.kind,
      AGENT_TOOLS.get_micro_revenue_tax?.kind,
    ],
    [
      [],
      [
        'get_micro_status',
        'get_micro_untaken_entries',
        'get_micro_revenue_tax',
      ],
      'read',
      'read',
      'read',
    ],
    'no agent tool sets it: no write tool; get_micro_status (116-5), get_micro_untaken_entries and get_micro_revenue_tax (task vn12) are reads'
  );
  t.equal(
    (await fyo.db.getAllRaw('MicroTaxGroup', { fields: ['name'] })).length,
    0,
    'no row'
  );
});

test('4h. a held change says so: held from the next year’s start, asked again already set, the agent’s context, taken back (tools r144)', async (t) => {
  const fyo = await company('tt133');
  const { today, yearStart, nextYearStart } = await days(fyo);
  await journal(fyo, today);
  const held = await setType(fyo, 'micro');
  const r = held.payload.organizationTypeRequest;
  t.deepEqual(
    [r.value, r.changed, r.held, r.takenBack, r.effectiveFrom, r.now],
    ['micro', true, true, false, nextYearStart, 'tt133'],
    'held: micro from the next year’s start; tt133 until then'
  );
  t.ok(
    r.words.startsWith(
      `Set to change to Micro-enterprise (Circular 58/2026) from ${nextYearStart}`
    ) && r.words.includes('stays Small or medium enterprise'),
    `the words say held and from which day: ${r.words}`
  );
  t.equal(held.payload.settings.organizationType, 'tt133', 'the type today');
  const again = await setType(fyo, 'micro');
  const a = again.payload.organizationTypeRequest;
  t.deepEqual(
    [again.payload.changed, a.changed, a.held, a.effectiveFrom, a.now],
    [false, false, true, nextYearStart, 'tt133'],
    'asked again: nothing changed, still held for that day'
  );
  t.ok(
    a.words.startsWith('Nothing changed: the type is already set to change') &&
      a.words.includes(nextYearStart),
    `already set for that day: ${a.words}`
  );
  const ctx = (await invokeAgentTool(fyo, 'get_company_context', {}))
    .result as Json;
  t.deepEqual(
    [ctx.organizationType, ctx.organizationTypeChange],
    ['tt133', { value: 'micro', effectiveFrom: nextYearStart }],
    'get_company_context: the type today and the change held'
  );
  const back = await setType(fyo, 'tt133');
  const b = back.payload.organizationTypeRequest;
  t.deepEqual(
    [b.changed, b.held, b.takenBack, b.effectiveFrom, b.now],
    [true, false, true, nextYearStart, 'tt133'],
    'taken back'
  );
  t.ok(b.words.startsWith('The change waiting for'), b.words);
  const ctx2 = (await invokeAgentTool(fyo, 'get_company_context', {}))
    .result as Json;
  t.notOk('organizationTypeChange' in ctx2, 'nothing held after');
  // Nothing posted: micro at once, from this year's start, not held.
  const fresh = await company('tt133');
  const now = await setType(fresh, 'micro');
  const n = now.payload.organizationTypeRequest;
  t.deepEqual(
    [n.changed, n.held, n.effectiveFrom, n.now],
    [true, false, (await days(fresh)).yearStart, 'micro'],
    'nothing posted: micro now, not held'
  );
  t.equal(yearStart, (await days(fresh)).yearStart, 'same fiscal year');
  const none = await setType(fresh, 'micro');
  t.deepEqual(
    [none.payload.organizationTypeRequest.held, none.payload.changed],
    [false, false],
    'already micro: nothing changed, nothing held'
  );
  t.notOk(
    'organizationTypeRequest' in
      (await settings(fresh, { requireSecondApprover: false, ...who('x') }))
        .payload,
    'no type asked: no organizationTypeRequest'
  );
});

test('cleanup', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
