/**
 * Pacioli (#100 P3, tools r163; words-r163 with Product/UX's OK, their
 * S2-1/S2-2 rules and S3s in team/tools-dev/PRODUCTUX-words-r163.md):
 * get_form_1065_summary, a partnership's Form 1065 and each partner's K-1
 * figures. Synthetic companies only.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { parseCalendarDate } from 'utils/dates';
import {
  GUARANTEED_CAPITAL,
  GUARANTEED_SERVICES,
  PARTNERS_CAPITAL,
  PARTNERS_DRAWINGS,
} from 'models/partnership/accounts';
import {
  draftClosingEntries,
  planYearEndClosing,
} from 'models/closing/yearEnd';
import { toAgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { VIEWER_VIEWS } from '../approverHttp';
import { runInCompany } from '../companyContext';
import { makeCredential } from 'server/credentials';
import { handleViewRequest, VIEW_ROUTES } from '../viewHttp';
import { setPartnerShares } from '../partners';
import { setPartnershipAllocation } from '../partnershipAllocation';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const A = 'Partner A (synthetic)';
const B = 'Partner B (synthetic)';
const C = 'Partner C (synthetic)';
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'the partnership agreement (synthetic)',
};
const opened: Fyo[] = [];
let seq = 0;
let fyo: Fyo;

async function company(organizationType = 'partnership') {
  fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Partnership 1065 Sample ${++seq} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2025-01-01',
    fiscalYearEnd: '2025-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const name of [A, B, C])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  opened.push(fyo);
  return fyo;
}

async function own(name: string, parentAccount: string) {
  const parent = await fyo.doc.getDoc('Account', parentAccount);
  await fyo.doc
    .getNewDoc('Account', {
      name,
      parentAccount,
      rootType: parent.rootType as string,
      isGroup: false,
    })
    .sync();
}

type Row = [string, number, number, string?];

/** A posted journal entry; 'Bank' is the company's bank account. */
async function post(day: string, rows: Row[]) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts: rows.map(([account, debit, credit, party]) => ({
      account: account === 'Bank' ? 'Synthetic Bank' : account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
      ...(party ? { party } : {}),
    })),
  } as DocValueMap);
  await je.sync();
  await je.submit();
  return je.name as string;
}

/** [party, profit %, type, loss %?] from `date`. */
const shares = (date: string, rows: [string, string, string, string?][]) =>
  setPartnerShares(fyo, {
    date,
    partners: rows.map(([party, profitPercent, partnerType, lossPercent]) => ({
      party,
      profitPercent,
      partnerType,
      ...(lossPercent ? { lossPercent } : {}),
    })),
    ...owner,
  } as Any);

/** #123: the partners' written selection of proration for 2025, recorded. */
const prorate = (selectedOn = '2026-02-10') =>
  setPartnershipAllocation(fyo, {
    taxYear: '2025',
    method: 'proration',
    selectedOn,
    why: "partners' consent of 2026-02-10, in the minute book (synthetic)",
    ...owner,
  });

const summary = async (taxYear = '2025') =>
  ((await invokeAgentTool(fyo, 'get_form_1065_summary', { taxYear })) as Any)
    .result as Any;

async function refusal(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    const tool = toAgentToolError(e);
    return {
      code: tool.code,
      message: String((e as Error).message),
      details: (tool.details ?? {}) as Any,
    };
  }
}

const kOf = (r: Any, line: string) =>
  r.scheduleK.find((l: Any) => l.line === line)?.amount;
const p1Of = (r: Any, line: string) =>
  r.page1.find((l: Any) => l.line === line)?.amount;
const m2Of = (r: Any, line: string) =>
  r.scheduleM2.lines.find((l: Any) => l.line === line)?.amount;
const cardOf = (r: Any, party: string) =>
  r.k1.find((c: Any) => c.partner === party);
const boxOf = (r: Any, party: string, box: string) =>
  cardOf(r, party)?.boxes.find((b: Any) => b.box === box)?.amount ?? '0.00';
const itemsOf = (r: Any, item: string) =>
  r.forThePreparer.filter((x: Any) => x.item === item);
const checkOf = (r: Any, check: string) =>
  r.checks.find((c: Any) => c.check === check);

/** The issue's example: A general 60%, B limited 40%, line 23 50,000. */
async function example(more: { interest?: boolean } = {}) {
  await company();
  await shares('2025-01-01', [
    [A, '60', 'general'],
    [B, '40', 'limited'],
  ]);
  await post('2025-01-02', [
    ['Bank', 20000, 0],
    [PARTNERS_CAPITAL, 0, 10000, A],
    [PARTNERS_CAPITAL, 0, 10000, B],
  ]);
  await post('2025-03-31', [
    ['Bank', 120000, 0],
    ['Sales', 0, 120000],
  ]);
  await post('2025-06-30', [
    [GUARANTEED_SERVICES, 20000, 0, A],
    ['Bank', 0, 20000],
  ]);
  await post('2025-09-30', [
    ['Office Rent', 50000, 0],
    ['Bank', 0, 50000],
  ]);
  await post('2025-12-15', [
    [PARTNERS_DRAWINGS, 25000, 0, A],
    ['Bank', 0, 25000],
  ]);
  if (more.interest) {
    await own('Interest Income', 'Indirect Income');
    await own('Charitable Contributions', 'Indirect Expenses');
    await post('2025-11-01', [
      ['Bank', 1000, 0],
      ['Interest Income', 0, 1000],
    ]);
    await post('2025-11-02', [
      ['Charitable Contributions', 500, 0],
      ['Bank', 0, 500],
    ]);
  }
}

test("tools r163 pin 1, the issue's example: A 30,000 + 20,000 guaranteed, 14A 50,000, 19A 25,000; B 20,000; item L adds to line 21", async (t) => {
  await example();
  const r = await summary();
  const plan = (await planYearEndClosing(fyo, { toDate: '2025-12-31' })) as Any;
  t.deepEqual(
    [cardOf(r, A).note, cardOf(r, B).note],
    [A, B].map(
      (x) => plan.partners.partners.find((y: Any) => y.party === x).words
    ),
    'r163b: box 1 equals the share, so the note is the close draft’s words alone'
  );
  t.deepEqual(
    [
      p1Of(r, '10'),
      p1Of(r, '22'),
      p1Of(r, '23'),
      kOf(r, '1'),
      kOf(r, '4a'),
      kOf(r, '4c'),
      kOf(r, '19a'),
      kOf(r, '14a'),
    ],
    [
      '20000.00',
      '70000.00',
      '50000.00',
      '50000.00',
      '20000.00',
      '20000.00',
      '25000.00',
      '50000.00',
    ],
    'page 1 and Schedule K'
  );
  t.deepEqual(
    [
      boxOf(r, A, '1'),
      boxOf(r, A, '4a'),
      boxOf(r, A, '4c'),
      boxOf(r, A, '19 A'),
      cardOf(r, A).selfEmployment.amount,
    ],
    ['30000.00', '20000.00', '20000.00', '25000.00', '50000.00'],
    "A's K-1"
  );
  t.deepEqual(
    [
      boxOf(r, B, '1'),
      cardOf(r, B).selfEmployment.amount,
      cardOf(r, B).itemG,
      cardOf(r, A).itemG,
    ],
    [
      '20000.00',
      '0.00',
      'Limited partner or other LLC member',
      'General partner or LLC member-manager',
    ],
    "B's K-1; item G"
  );
  t.equal(
    cardOf(r, B).selfEmployment.note,
    "A limited partner's self-employment earnings are their guaranteed payments for services only (Instructions for Form 1065 (2025), https://www.irs.gov/instructions/i1065, Line 14a, Limited partners).",
    'Product/UX Q1: one sentence and the citation'
  );
  const L = (p: string) => cardOf(r, p).itemL;
  t.deepEqual(
    [
      L(A).beginning,
      L(A).contributed,
      L(A).currentYear,
      L(A).withdrawals,
      L(A).ending,
      L(A).perBooks,
    ],
    ['0.00', '10000.00', '30000.00', '25000.00', '15000.00', '15000.00'],
    "A's item L: +5,000.00 on the year from the income less the distributions"
  );
  const line21 = r.scheduleL.lines.find((l: Any) => l.line === '21');
  t.deepEqual(
    [
      line21.end,
      (Number(L(A).ending) + Number(L(B).ending)).toFixed(2),
      checkOf(r, 'item-l-total'),
    ],
    ['45000.00', '45000.00', undefined],
    'the item L endings add up to line 21'
  );
  t.deepEqual(
    [
      r.analysis.line1,
      r.analysis.line2.generalPartners,
      r.analysis.line2.limitedPartners,
    ],
    ['70000.00', '50000.00', '20000.00'],
    'the Analysis: line 1 includes 4c; general and limited rows'
  );
  t.deepEqual(
    [
      r.scheduleM1.lines.find((l: Any) => l.line === '3').amount,
      r.scheduleM1.tie.ties,
      r.scheduleM2.tie.ties,
      m2Of(r, '9'),
    ],
    ['20000.00', true, true, '45000.00'],
    'M-1 line 3 the guaranteed payments, line 9 = the Analysis line 1; M-2 line 9 = L line 21'
  );
  t.deepEqual(
    [
      cardOf(r, A).itemJ.profit,
      cardOf(r, B).itemJ.loss,
      cardOf(r, A).itemJ.capital.beginning.percent,
      cardOf(r, A).itemJ.capital.end.percent,
    ],
    [
      { beginning: '60.00', end: '60.00' },
      { beginning: '40.00', end: '40.00' },
      null,
      '33.3333',
    ],
    "item J: shares; capital share the preparer's at a zero start, A's 15,000 of 45,000 at the end"
  );
  t.equal(
    cardOf(r, A).itemJ.capital.beginning.note,
    "Capital share: the preparer's (the books' capital is 0.00).",
    'Product/UX S4: capital zero'
  );
  t.end();
});

test('tools r163 pin 5 (Product/UX S2-2): interest 1,000 and a 500 contribution: box 1 30,000; item L current year 30,300 before and after the close', async (t) => {
  await example({ interest: true });
  const before = await summary();
  t.deepEqual(
    [
      boxOf(before, A, '1'),
      boxOf(before, A, '5'),
      boxOf(before, A, '13'),
      cardOf(before, A).itemL.currentYear,
      cardOf(before, A).itemL.currentYearNote !== null,
    ],
    ['30000.00', '600.00', '300.00', '30300.00', true],
    'before the close: 60% of 50,500.00, said'
  );
  const p = await planYearEndClosing(fyo, { toDate: '2025-12-31' });
  const drafted = (p as Any).partners.partners.find(
    (x: Any) => x.party === A
  ).words;
  const BOX1 =
    " Box 1 is their share of page 1 line 23, 30,000.00; the 30,300.00 here is their share of the books' net income, as item L uses.";
  t.equal(
    cardOf(before, A).note,
    drafted + BOX1,
    "Product/UX r163 S2: the note is the close draft's words, then the box 1 sentence"
  );
  t.ok(
    /30,300\.00 of the year's profit of 50,500\.00\. Their drawings of 25,000\.00 close to their capital\. Their capital goes up by 5,300\.00/.test(
      drafted
    ),
    drafted
  );
  const [name] = await draftClosingEntries(fyo, p);
  await (await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name)).submit();
  const after = await summary();
  t.deepEqual(
    [cardOf(after, A).note, cardOf(after, B).note],
    [cardOf(before, A).note, cardOf(before, B).note],
    'after the close: the same words, drawings named (Product/UX r163 S2)'
  );
  t.deepEqual(
    [
      boxOf(after, A, '1'),
      cardOf(after, A).itemL.currentYear,
      cardOf(after, A).itemL.ending,
      cardOf(after, A).itemL.perBooks,
      cardOf(after, A).itemL.currentYearNote,
    ],
    ['30000.00', '30300.00', '15300.00', '15300.00', null],
    'after the close: the same, and the books agree'
  );
  t.deepEqual(
    [after.scheduleM2.tie.ties, m2Of(after, '3'), m2Of(after, '7')],
    [true, '70500.00', '20000.00'],
    "M-2: line 3 the Analysis line 1; line 7 the books' net income less than it"
  );
  t.end();
});

test('tools r163 pin 2: a change on 2025-07-01 (60/40 to 50/50), proration recorded (#123): box 1 by days, as the close splits it', async (t) => {
  await company();
  await shares('2025-01-01', [
    [A, '60', 'general'],
    [B, '40', 'general'],
  ]);
  await shares('2025-07-01', [
    [A, '50', 'general'],
    [B, '50', 'general'],
  ]);
  await post('2025-03-31', [
    ['Bank', 36500, 0],
    ['Sales', 0, 36500],
  ]);
  const interim = await summary();
  t.deepEqual(
    [boxOf(interim, A, '1'), boxOf(interim, B, '1')],
    ['21900.00', '14600.00'],
    '#123: with nothing recorded, an interim closing: all earned while 60/40'
  );
  await prorate();
  const r = await summary();
  t.equal(r.allocation.status, 'prorated', '#123: proration as recorded');
  const p = await planYearEndClosing(fyo, { toDate: '2025-12-31' });
  const close = (p as Any).partners.partners.map((x: Any) => [
    x.party,
    x.amount.round(2),
  ]);
  t.deepEqual(
    [
      [A, boxOf(r, A, '1')],
      [B, boxOf(r, B, '1')],
    ],
    close,
    'the same as the close'
  );
  t.deepEqual(
    [boxOf(r, A, '1'), boxOf(r, B, '1')],
    ['20060.00', '16440.00'],
    '181 days at 60% and 184 at 50%'
  );
  t.ok(
    itemsOf(r, 'varying-interests').length === 1,
    "the method is the preparer's"
  );
  t.end();
});

test('tools r163 pin 3, the documented proration case (#123): C joins on 2025-04-01, proration recorded: their days only, with a card', async (t) => {
  await company();
  await shares('2025-01-01', [
    [A, '50', 'general'],
    [B, '50', 'general'],
  ]);
  await shares('2025-04-01', [
    [A, '40', 'general'],
    [B, '40', 'general'],
    [C, '20', 'general'],
  ]);
  await post('2025-05-31', [
    ['Bank', 36500, 0],
    ['Sales', 0, 36500],
  ]);
  await prorate();
  const r = await summary();
  t.deepEqual(
    [boxOf(r, C, '1'), cardOf(r, C).itemJ.profit],
    ['5500.00', { beginning: '20.00', end: '20.00' }],
    "275 days at 20%; item J from C's first day (verifier-2 r163 S2-1, words-r163: the partner's first and last days)"
  );
  t.end();
});

test('tools r163c, verifier-2 r163 S2-1 (their V1): C (limited) leaves on 2025-07-01, paid out: item J ends at C’s last share, not 0', async (t) => {
  await company();
  await shares('2025-01-01', [
    [A, '50', 'general'],
    [B, '30', 'general'],
    [C, '20', 'limited'],
  ]);
  await post('2025-01-02', [
    ['Bank', 30000, 0],
    [PARTNERS_CAPITAL, 0, 15000, A],
    [PARTNERS_CAPITAL, 0, 9000, B],
    [PARTNERS_CAPITAL, 0, 6000, C],
  ]);
  await post('2025-03-31', [
    ['Bank', 100000, 0],
    ['Sales', 0, 100000],
  ]);
  await shares('2025-07-01', [
    [A, '60', 'general'],
    [B, '40', 'general'],
  ]);
  await post('2025-07-01', [
    [PARTNERS_CAPITAL, 6000, 0, C],
    ['Bank', 0, 6000],
  ]);
  // Next year's change, recorded before the return: not 2025's end.
  await shares('2026-01-01', [
    [A, '70', 'general'],
    [B, '30', 'general'],
  ]);
  // #123: the day figures below are proration's, recorded for 2025.
  await prorate();
  const r = await summary();
  t.deepEqual(
    [A, B, C].map((p) => [
      boxOf(r, p, '1'),
      cardOf(r, p).itemJ.profit,
      cardOf(r, p).itemJ.loss,
    ]),
    [
      [
        '55041.10',
        { beginning: '50.00', end: '60.00' },
        { beginning: '50.00', end: '60.00' },
      ],
      [
        '35041.09',
        { beginning: '30.00', end: '40.00' },
        { beginning: '30.00', end: '40.00' },
      ],
      [
        '9917.81',
        { beginning: '20.00', end: '20.00' },
        { beginning: '20.00', end: '20.00' },
      ],
    ],
    "box 1 by days; item J: A and B at the year's start and end, C at their own first and last days"
  );
  t.deepEqual(
    [kOf(r, '19a'), boxOf(r, C, '19 A')],
    ['6000.00', '6000.00'],
    "C's payout is their cash distribution"
  );
  t.end();
});

/** #123: the issue's case: A and B 50/50, C buys 20 points from 2025-04-01. */
async function issue123() {
  await company();
  await shares('2025-01-01', [
    [A, '50', 'general'],
    [B, '50', 'general'],
  ]);
  await shares('2025-04-01', [
    [A, '40', 'general'],
    [B, '40', 'general'],
    [C, '20', 'general'],
  ]);
  await post('2025-05-31', [
    ['Bank', 36500, 0],
    ['Sales', 0, 36500],
  ]);
}

test("#123, the issue's case with no selection: an interim closing, 14,600 / 14,600 / 7,300", async (t) => {
  await issue123();
  const r = await summary();
  t.deepEqual(
    [A, B, C].map((p) => boxOf(r, p, '1')),
    ['14600.00', '14600.00', '7300.00'],
    'all of line 23 earned from 2025-04-01, at 40/40/20'
  );
  t.deepEqual(
    [r.allocation.method, r.allocation.recorded, r.allocation.status],
    ['interim-closing', false, 'split'],
    'the default, nothing recorded'
  );
  t.deepEqual(
    r.allocation.parts.map((p: Any) => [
      p.fromDate,
      p.toDate,
      p.line23,
      p.shares.map((x: Any) => `${x.party} ${x.percent}`),
      p.box1.map((x: Any) => x.amount),
      p.roundingAdjustment,
    ]),
    [
      [
        '2025-01-01',
        '2025-03-31',
        '0.00',
        [`${A} 50.00`, `${B} 50.00`],
        ['0.00', '0.00'],
        null,
      ],
      [
        '2025-04-01',
        '2025-12-31',
        '36500.00',
        [`${A} 40.00`, `${B} 40.00`, `${C} 20.00`],
        ['14600.00', '14600.00', '7300.00'],
        null,
      ],
    ],
    'two parts, cut where the change starts'
  );
  const [note] = itemsOf(r, 'varying-interests');
  t.equal(
    note?.note,
    `Shares changed in 2025. Box 1 and the other shared items follow an interim closing of the books, the default under 26 CFR §1.706-4 when no proration is recorded for the year. The year is split at each change (a change recorded from 2025-04-01 counts as made at the end of 2025-03-31), and each part's results go by the shares in that part: 2025-01-01 to 2025-03-31, line 23 0.00 (${A} 50%, ${B} 50%); 2025-04-01 to 2025-12-31, line 23 36,500.00 (${A} 40%, ${B} 40%, ${C} 20%). For the preparer: whether the partners may reallocate items under §1.706-4(b), and whether the safe harbor for a partnership whose capital isn't a material income-producing factor applies. Either can change these figures. If the partners agreed in writing to prorate by days, the owner records it, with its date, in Settings, "Splitting a year when shares change".`,
    'the preview names the method, the parts, and what waits for the preparer'
  );
  t.ok(
    /part by part \(an interim closing of the books\)/.test(
      itemsOf(r, 'special-allocations')[0].note
    ),
    'the shared items say how'
  );
  t.equal(checkOf(r, 'box1-total'), undefined, 'box 1 adds up to line 23');
  t.ok(
    /Box 1 is their share of page 1 line 23, 7,300\.00/.test(cardOf(r, C).note),
    "C's note: box 1 by the interim closing, item L by the close's days"
  );
  t.end();
});

test('#123: income in both parts (60/40, then 50/50 from 2025-07-01), interest too', async (t) => {
  await company();
  await own('Interest Income', 'Indirect Income');
  await shares('2025-01-01', [
    [A, '60', 'general'],
    [B, '40', 'general'],
  ]);
  await shares('2025-07-01', [
    [A, '50', 'general'],
    [B, '50', 'general'],
  ]);
  await post('2025-02-01', [
    ['Bank', 1000, 0],
    ['Interest Income', 0, 1000],
  ]);
  await post('2025-03-31', [
    ['Bank', 36500, 0],
    ['Sales', 0, 36500],
  ]);
  // 2025-06-30 is the last day of the first part.
  await post('2025-06-30', [
    ['Office Rent', 1500, 0],
    ['Bank', 0, 1500],
  ]);
  await post('2025-09-30', [
    ['Bank', 10000, 0],
    ['Sales', 0, 10000],
  ]);
  await post('2025-10-15', [
    ['Office Rent', 4000, 0],
    ['Bank', 0, 4000],
  ]);
  await post('2025-11-01', [
    ['Bank', 601, 0],
    ['Interest Income', 0, 601],
  ]);
  const r = await summary();
  t.equal(p1Of(r, '23'), '41000.00', 'line 23: 35,000 + 6,000');
  t.deepEqual(
    r.allocation.parts.map((p: Any) => [
      p.line23,
      p.box1.map((x: Any) => x.amount),
    ]),
    [
      ['35000.00', ['21000.00', '14000.00']],
      ['6000.00', ['3000.00', '3000.00']],
    ],
    'each part by its own shares'
  );
  t.deepEqual(
    [boxOf(r, A, '1'), boxOf(r, B, '1')],
    ['24000.00', '17000.00'],
    'A 21,000 + 3,000; B 14,000 + 3,000'
  );
  t.deepEqual(
    [kOf(r, '5'), boxOf(r, A, '5'), boxOf(r, B, '5')],
    ['1601.00', '900.50', '700.50'],
    'interest by part: 600 + 300.50 and 400 + 300.50'
  );
  await prorate();
  const p = await summary();
  t.deepEqual(
    [boxOf(p, A, '1'), boxOf(p, B, '1'), p.allocation.parts],
    ['22533.15', '18466.85', []],
    'proration recorded: by days, 41,000 × (181 × 60% + 184 × 50%) ÷ 365 for A'
  );
  t.end();
});

test('#123: a loss in one part and a profit in the other: each part by its own shares', async (t) => {
  await company();
  await shares('2025-01-01', [
    [A, '60', 'general', '50'],
    [B, '40', 'general', '50'],
  ]);
  await shares('2025-07-01', [
    [A, '70', 'general', '70'],
    [B, '30', 'general', '30'],
  ]);
  await post('2025-03-31', [
    ['Office Rent', 10000, 0],
    ['Bank', 0, 10000],
  ]);
  await post('2025-08-31', [
    ['Bank', 30000, 0],
    ['Sales', 0, 30000],
  ]);
  const r = await summary();
  t.deepEqual(
    r.allocation.parts.map((p: Any) => [
      p.basis,
      p.line23,
      p.box1.map((x: Any) => x.amount),
    ]),
    [
      ['loss', '-10000.00', ['-5000.00', '-5000.00']],
      ['profit', '30000.00', ['21000.00', '9000.00']],
    ],
    'the first part by the loss shares (50/50), the second by the profit shares (70/30)'
  );
  t.deepEqual(
    [p1Of(r, '23'), boxOf(r, A, '1'), boxOf(r, B, '1')],
    ['20000.00', '16000.00', '4000.00']
  );
  t.ok(
    itemsOf(r, 'varying-interests')[0].note.includes(
      `2025-01-01 to 2025-06-30, line 23 −10,000.00 (by loss shares: ${A} 50%, ${B} 50%); 2025-07-01 to 2025-12-31, line 23 30,000.00 (${A} 70%, ${B} 30%).`
    ),
    'the note says which shares each part went by'
  );
  t.end();
});

test('#123: a change that keeps every share (only a type changes) leaves the year one part', async (t) => {
  await company();
  await shares('2025-01-01', [
    [A, '60', 'general'],
    [B, '40', 'general'],
  ]);
  await shares('2025-07-01', [
    [A, '60', 'general'],
    [B, '40', 'limited'],
  ]);
  await post('2025-03-31', [
    ['Bank', 1001, 0],
    ['Sales', 0, 1001],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      r.allocation.status,
      r.allocation.parts,
      itemsOf(r, 'varying-interests').length,
      boxOf(r, A, '1'),
      boxOf(r, B, '1'),
    ],
    ['one-part', [], 0, '600.60', '400.40'],
    'no change of shares: nothing to split, no note'
  );
  t.end();
});

test('#123: the meals limit rounds once a year: the cent goes to the last part, said, and box 1 still adds up', async (t) => {
  await company();
  await own('Business Meals', 'Indirect Expenses');
  await shares('2025-01-01', [
    [A, '60', 'general'],
    [B, '40', 'general'],
  ]);
  await shares('2025-07-01', [
    [A, '50', 'general'],
    [B, '50', 'general'],
  ]);
  await post('2025-03-31', [
    ['Bank', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  await post('2025-03-31', [
    ['Business Meals', 1.01, 0],
    ['Bank', 0, 1.01],
  ]);
  await post('2025-09-30', [
    ['Business Meals', 1.01, 0],
    ['Bank', 0, 1.01],
  ]);
  const r = await summary();
  t.deepEqual(
    r.allocation.parts.map((p: Any) => [
      p.line23,
      p.basis,
      p.roundingAdjustment,
      p.box1.map((x: Any) => x.amount),
    ]),
    [
      ['999.49', 'profit', null, ['599.69', '399.80']],
      ['-0.50', 'loss', '0.01', ['-0.25', '-0.25']],
    ],
    "each part's meals at 50% is 0.51; the year's 2.02 is 1.01: the cent to the last part"
  );
  t.deepEqual(
    [
      p1Of(r, '23'),
      boxOf(r, A, '1'),
      boxOf(r, B, '1'),
      checkOf(r, 'box1-total'),
    ],
    ['998.99', '599.44', '399.55', undefined],
    'box 1 adds up to line 23'
  );
  t.ok(
    itemsOf(r, 'varying-interests')[0].note.includes(
      'line 23 −0.50 (by loss shares: ' +
        A +
        ' 50%, ' +
        B +
        " 50%), with 0.01 from rounding the year's meals once"
    ),
    'said'
  );
  t.end();
});

test('#123: an opening entry with balances only (no income or expense) leaves the split as it is', async (t) => {
  await issue123();
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Opening Entry',
    date: parseCalendarDate('2025-01-01'),
    accounts: [
      { account: 'Synthetic Bank', debit: fyo.pesa(5000), credit: fyo.pesa(0) },
      {
        account: PARTNERS_CAPITAL,
        debit: fyo.pesa(0),
        credit: fyo.pesa(5000),
        party: A,
      },
    ],
  } as DocValueMap);
  await je.sync();
  await je.submit();
  const r = await summary();
  t.deepEqual(
    [r.allocation.status, r.allocation.openingEntries, boxOf(r, C, '1')],
    ['split', [], '7300.00']
  );
  t.end();
});

test('#123: an opening entry with income dated before the first change covers only the first part: split as usual', async (t) => {
  await issue123();
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Opening Entry',
    date: parseCalendarDate('2025-03-15'),
    accounts: [
      { account: 'Synthetic Bank', debit: fyo.pesa(1000), credit: fyo.pesa(0) },
      { account: 'Sales', debit: fyo.pesa(0), credit: fyo.pesa(1000) },
    ],
  } as DocValueMap);
  await je.sync();
  await je.submit();
  const r = await summary();
  t.deepEqual(
    [
      r.allocation.status,
      r.allocation.openingEntries,
      r.allocation.parts.map((p: Any) => p.line23),
      [A, B, C].map((p) => boxOf(r, p, '1')),
    ],
    ['split', [], ['1000.00', '36500.00'], ['15100.00', '15100.00', '7300.00']],
    'the 1,000 is the first part’s (50/50); the rest as before'
  );
  t.end();
});

test('#123: unresolved: an opening entry in the year carries income, so the parts are unknown', async (t) => {
  await issue123();
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Opening Entry',
    date: parseCalendarDate('2025-06-30'),
    accounts: [
      {
        account: 'Synthetic Bank',
        debit: fyo.pesa(20000),
        credit: fyo.pesa(0),
      },
      { account: 'Sales', debit: fyo.pesa(0), credit: fyo.pesa(20000) },
    ],
  } as DocValueMap);
  await je.sync();
  await je.submit();
  const r = await summary();
  t.deepEqual(
    [r.allocation.status, r.allocation.openingEntries],
    ['unresolved', [{ entry: je.name, date: '2025-06-30' }]],
    'flagged, with the entry'
  );
  t.deepEqual(
    [A, B, C].map(
      (p) => cardOf(r, p).boxes.find((b: Any) => b.box === '1').amount
    ),
    [null, null, null],
    'box 1 left to the preparer, not guessed'
  );
  t.deepEqual(
    [
      kOf(r, '1'),
      kOf(r, '14a'),
      r.analysis.line2.generalPartners,
      cardOf(r, A).selfEmployment.amount,
    ],
    ['56500.00', null, null, null],
    "Schedule K line 1 is still line 23; what depends on box 1 is the preparer's"
  );
  t.deepEqual(
    [checkOf(r, 'allocation-unresolved')?.amount, checkOf(r, 'box1-total')],
    ['56500.00', undefined],
    'one check, naming the entry'
  );
  t.ok(
    new RegExp(
      `opening entry ${je.name} on 2025-06-30 carries income or expense`
    ).test(itemsOf(r, 'varying-interests')[0].note),
    itemsOf(r, 'varying-interests')[0].note
  );
  await prorate();
  const p = await summary();
  t.deepEqual(
    [p.allocation.status, [A, B, C].map((x) => boxOf(p, x, '1'))],
    ['prorated', ['23993.15', '23993.15', '8513.70']],
    'with proration recorded, by days again (C: 56,500 × 20% × 275 ÷ 365)'
  );
  t.end();
});

test('tools r163 pin 4: a loss year goes by the loss shares', async (t) => {
  await company();
  await shares('2025-01-01', [
    [A, '60', 'general', '50'],
    [B, '40', 'general', '50'],
  ]);
  await post('2025-03-31', [
    ['Bank', 10000, 0],
    ['Sales', 0, 10000],
  ]);
  await post('2025-04-30', [
    ['Office Rent', 30000, 0],
    ['Bank', 0, 30000],
  ]);
  const r = await summary();
  t.deepEqual(
    [p1Of(r, '23'), boxOf(r, A, '1'), boxOf(r, B, '1')],
    ['-20000.00', '-10000.00', '-10000.00']
  );
  t.end();
});

test('tools r163, Product/UX S2-1 pins: cash or property by the other side', async (t) => {
  await company();
  await shares('2025-01-01', [
    [A, '50', 'general'],
    [B, '50', 'general'],
  ]);
  await own('Business Credit Card', 'Loans (Liabilities)');
  await own('Due to Partners', 'Accounts Payable');
  await own('Due from Partner A', 'Loans and Advances (Assets)');
  await post('2025-01-02', [
    ['Bank', 10000, 0],
    [PARTNERS_CAPITAL, 0, 10000, A],
  ]);
  await post('2025-01-03', [
    ['Office Equipments', 2000, 0],
    [PARTNERS_CAPITAL, 0, 2000, B],
  ]);
  await post('2025-02-01', [
    ['Due from Partner A', 250, 0, A],
    ['Bank', 0, 250],
  ]);
  // 1. a card drawing and a debt set off: cash.
  await post('2025-03-01', [
    [PARTNERS_DRAWINGS, 300, 0, A],
    ['Business Credit Card', 0, 300],
  ]);
  await post('2025-03-02', [
    [PARTNERS_DRAWINGS, 250, 0, A],
    ['Due from Partner A', 0, 250, A],
  ]);
  // 2. through a payable, paid from the bank: cash.
  await post('2025-04-01', [
    [PARTNERS_DRAWINGS, 400, 0, A],
    ['Due to Partners', 0, 400, A],
  ]);
  await post('2025-04-20', [
    ['Due to Partners', 400, 0, A],
    ['Bank', 0, 400],
  ]);
  // 3. through a payable, still owed at the year's end: listed.
  const owed = await post('2025-12-01', [
    [PARTNERS_DRAWINGS, 500, 0, B],
    ['Due to Partners', 0, 500, B],
  ]);
  // 4. equipment: property. 5. mixed: split by weight.
  const equip = await post('2025-06-01', [
    [PARTNERS_DRAWINGS, 700, 0, B],
    ['Office Equipments', 0, 700],
  ]);
  const mixed = await post('2025-07-01', [
    [PARTNERS_DRAWINGS, 1500, 0, B],
    ['Bank', 0, 1000],
    ['Office Equipments', 0, 500],
  ]);
  // 6. a partnership expense a partner paid: a cash contribution.
  await post('2025-08-01', [
    ['Office Rent', 200, 0],
    [PARTNERS_CAPITAL, 0, 200, A],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      kOf(r, '19a'),
      kOf(r, '19b'),
      boxOf(r, A, '19 A'),
      boxOf(r, A, '19 C'),
      boxOf(r, B, '19 A'),
      boxOf(r, B, '19 C'),
    ],
    ['1950.00', '1200.00', '950.00', '0.00', '1000.00', '1200.00'],
    'A: card 300 + set off 250 + payable paid 400 in cash; B: 1,000 cash, 700 + 500 property; B owed 500 not distributed'
  );
  t.deepEqual(
    [m2Of(r, '2a'), m2Of(r, '2b'), m2Of(r, '6a'), m2Of(r, '6b')],
    ['10200.00', '2000.00', '1950.00', '1200.00'],
    'M-2 by the same rule; the partner-paid rent is a cash contribution'
  );
  t.deepEqual(
    itemsOf(r, 'drawings-still-owed').map((x: Any) => x.note),
    [
      "500.00 on Due to Partners for Partner B (synthetic) is still owed at the year's end: not distributed yet.",
    ],
    `the open payable (${owed}) is listed`
  );
  t.deepEqual(
    itemsOf(r, 'property-distribution')
      .map((x: Any) => x.note)
      .sort(),
    [
      `700.00 left the partnership as property, not cash (${equip} on 2025-06-01, Partner B (synthetic)). Line 19b and Schedule M-2 line 6b take the property's tax basis: the preparer's.`,
      `500.00 left the partnership as property, not cash (${mixed} on 2025-07-01, Partner B (synthetic)). Line 19b and Schedule M-2 line 6b take the property's tax basis: the preparer's.`,
    ].sort(),
    'the property note only on property'
  );
  t.ok(
    r.scheduleM2.tie.ties,
    'M-2 line 9 = L line 21 (the owed 500 on line 7)'
  );
  t.end();
});

test("tools r163: an LLC member: both figures, never none; 14a the preparer's", async (t) => {
  await company();
  await shares('2025-01-01', [
    [A, '50', 'llc-member'],
    [B, '50', 'llc-member'],
  ]);
  await post('2025-03-31', [
    ['Bank', 10000, 0],
    ['Sales', 0, 10000],
  ]);
  await post('2025-04-01', [
    [GUARANTEED_CAPITAL, 1000, 0, A],
    ['Bank', 0, 1000],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      cardOf(r, A).selfEmployment,
      cardOf(r, A).itemG,
      kOf(r, '14a'),
      kOf(r, '4b'),
      r.analysis.line2.llcMembers,
    ],
    [
      {
        amount: null,
        asGeneral: '5500.00',
        asLimited: '0.00',
        note: 'The preparer decides whether this member is treated as a general or a limited partner (section 1402(a)(13)): as a general partner 5,500.00; as a limited partner 0.00.',
      },
      "the preparer's (member-manager or other member)",
      null,
      '1000.00',
      '10000.00',
    ]
  );
  t.end();
});

test('tools r163: Capital Stock with a balance is listed; a guaranteed payment with no partner is refused by the journal (S3-2 is a guard)', async (t) => {
  await company();
  await shares('2025-01-01', [
    [A, '50', 'general'],
    [B, '50', 'general'],
  ]);
  await post('2025-01-02', [
    ['Bank', 100, 0],
    ['Capital Stock', 0, 100],
  ]);
  const r = await summary();
  t.equal(
    checkOf(r, 'capital-stock-or-dividends')?.note,
    "Capital Stock has a balance of 100.00: a partnership has no capital stock or dividends. It's listed on Schedule L line 21; the preparer moves it."
  );
  const refused = await refusal(
    post('2025-03-01', [
      [GUARANTEED_SERVICES, 100, 0],
      ['Bank', 0, 100],
    ])
  );
  t.ok(
    /needs the partner it belongs to/.test(String(refused?.message)),
    'P1 refuses a guaranteed payment naming no partner'
  );
  t.end();
});

test('tools r163 refusals: not a partnership (Product/UX S3-1); 2026 (S4)', async (t) => {
  await company('s-corp');
  const notP = await refusal(summary());
  t.deepEqual(
    [
      notP?.message,
      notP?.details.reason,
      notP?.details.form,
      notP?.details.organizationType,
    ],
    [
      'Form 1065 is for a US partnership on every day of the tax year. On 2025-01-01 this company was an S corporation: its return is Form 1120-S. If that type is wrong, the owner changes it in Settings.',
      'FORM_1065_NOT_A_PARTNERSHIP',
      'Form 1120-S',
      's-corp',
    ]
  );
  await company();
  const y2026 = await refusal(summary('2026'));
  t.ok(
    String(y2026?.message).includes(
      "The IRS hasn't published the 2026 Form 1065 yet; Pacioli adds it when it does. Choose 2025."
    ),
    String(y2026?.message)
  );
  const none = await refusal(summary());
  t.ok(
    String(none?.message).includes(
      'No partners are recorded for the year to 2025-12-31. The owner records each partner and their share on the Partners page, under Lists.'
    ),
    String(none?.message)
  );
  t.end();
});

test('GET /api/view/form-1065-summary, as the Form 1120-S’s (tools r170, the lead’s ask, for ui r162): the owner reads it (JSON, CSV); the agent key 403; no key 401; refusals as the tool’s', async (t) => {
  const APPROVER = 'test-approver-token-form-1065-view-0123456789abcdef';
  const AGENT = 'test-agent-token-form-1065-view-0123456789abcdef';
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  const view = (
    f: Fyo,
    query: Record<string, string>,
    token: string | null = APPROVER
  ) =>
    handleViewRequest(
      {
        method: 'GET',
        route: 'form-1065-summary',
        query,
        headers: token ? { authorization: `Bearer ${token}` } : {},
      } as Any,
      { getFyo: () => f } as Any
    ) as Promise<{ status?: number; payload: Any }>;
  try {
    await example();
    const P = fyo;
    const json = await view(P, { taxYear: '2025' });
    const csv = await view(P, { taxYear: '2025', format: 'csv' });
    const tool = await summary();
    const toolCsv = (
      (await invokeAgentTool(P, 'get_form_1065_summary', {
        taxYear: '2025',
        format: 'csv',
      })) as Any
    ).result.csv as string;
    const agent = await view(P, { taxYear: '2025' }, AGENT);
    const none = await view(P, { taxYear: '2025' }, null);
    const bad = await view(P, { taxYear: '25' });
    // tools r171 (verifier-2 r170 S4-1): a viewer's own read, not only the
    // list: the same answer as the owner's.
    const asViewer = await runInCompany(
      {
        id: 'main',
        fyo: () => P,
        approverToken: () => APPROVER,
        agentToken: () => AGENT,
      },
      async () => {
        const made = await makeCredential(
          P,
          { kind: 'viewer', fullName: 'Viewer (synthetic)' },
          {
            approverId: 'Owner (synthetic)',
            approverKind: 'human',
            reason: 'r171 test',
          }
        );
        const res = await view(P, { taxYear: '2025' }, made.token);
        // tools r179 (verifier-2 r178 S4-1, #95): recorded as the viewer's
        // read, which the owner key's never is.
        const reads = (await P.db.getAllRaw('CredentialRead', {
          fields: ['credential', 'credentialKind', 'route'],
          filters: { route: 'form-1065-summary' },
        })) as Any[];
        return {
          ...res,
          reads: reads.map((r) => [
            r.credential === made.credential.id,
            r.credentialKind,
            r.route,
          ]),
        };
      }
    );
    await company('s-corp');
    const notP = await view(fyo, { taxYear: '2025' });
    await company();
    const noPartners = await view(fyo, { taxYear: '2025' });
    // tools r172 (Product/UX on core r121): partners recorded only from a
    // later day: core's words, with the way to record them earlier.
    await company();
    await shares('2026-01-01', [
      [A, '60', 'general'],
      [B, '40', 'limited'],
    ]);
    const laterPartners = await view(fyo, { taxYear: '2025' });
    // tools r174 (core r121b; Product/UX S3 on r121): income before the
    // partners' first day: core's way out, through the view as written.
    await company();
    await shares('2025-03-01', [
      [A, '60', 'general'],
      [B, '40', 'limited'],
    ]);
    await post('2025-01-15', [
      ['Bank', 1000, 0],
      ['Sales', 0, 1000],
    ]);
    const latePartners = await view(fyo, { taxYear: '2025' });
    t.deepEqual(
      [
        [json.status ?? 200, csv.status ?? 200],
        json.payload.form1065.page1,
        json.payload.form1065.scheduleK,
        json.payload.form1065.k1,
        String(csv.payload.form1065.csv).split('\n').slice(0, 2),
        [agent.status, agent.payload.code],
        none.status,
        [asViewer.status ?? 200, asViewer.payload],
        asViewer.reads,
        [bad.status, bad.payload.details?.field],
        [notP.status, notP.payload.details?.reason],
        [noPartners.status, noPartners.payload.code, noPartners.payload.error],
        [
          laterPartners.status,
          laterPartners.payload.code,
          laterPartners.payload.error,
          laterPartners.payload.details?.recordedFrom,
        ],
        [
          latePartners.status,
          latePartners.payload.code,
          latePartners.payload.error,
          latePartners.payload.details?.reason,
          latePartners.payload.details?.firstIncomeOrExpense,
          latePartners.payload.details?.partnersFrom,
        ],
        (VIEW_ROUTES as readonly string[]).includes('form-1065-summary'),
        VIEWER_VIEWS.has('form-1065-summary'),
      ],
      [
        [200, 200],
        tool.page1,
        tool.scheduleK,
        tool.k1,
        toolCsv.split('\n').slice(0, 2),
        [403, 'FORBIDDEN'],
        401,
        [200, json.payload],
        [[true, 'viewer', 'form-1065-summary']],
        [400, 'taxYear'],
        [422, 'FORM_1065_NOT_A_PARTNERSHIP'],
        [
          422,
          'BUSINESS_RULE_VIOLATION',
          // tools r171b (Product/UX on ui r162, S3-2): the owner records them.
          'No partners are recorded for the year to 2025-12-31. The owner records each partner and their share on the Partners page, under Lists.',
        ],
        [
          422,
          'BUSINESS_RULE_VIOLATION',
          "This partnership's partners are recorded from 2026-01-01, so the year to 2025-12-31 has no one for its result to go to. The owner records them from that year's start first: on the Partners page, under Lists, withdraw the changes, latest first, then record them again from the earlier day.",
          '2026-01-01',
        ],
        [
          422,
          'BUSINESS_RULE_VIOLATION',
          'The books have income or expense from 2025-01-15, but partners are recorded only from 2025-03-01, so what came before has no one to share it. The owner records them from 2025-01-15 or earlier: on the Partners page, under Lists, withdraw the changes, latest first, then record them again from the earlier day.',
          'CLOSING_PARTNERS_LATE',
          '2025-01-15',
          '2025-03-01',
        ],
        true,
        true,
      ],
      'the tool’s answer under form1065; refusals as the tool’s; a viewer reads it too'
    );
  } finally {
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    delete process.env.PACIOLI_APPROVER_TOKEN;
  }
  t.end();
});

test('teardown', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
