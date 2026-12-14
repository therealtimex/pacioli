/**
 * Pacioli (#100 P2, core2 r144; contract team/core-dev-2/contract-100-p2.md
 * §6, words team/core-dev-2/words-p2.md with Product/UX's OK): a
 * partnership's year-end close into each partner's capital, by days.
 * Synthetic companies only.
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
  GUARANTEED_SERVICES,
  PARTNERS_CAPITAL,
  PARTNERS_DRAWINGS,
} from 'models/partnership/accounts';
import { SPLIT_METHOD_NOTE } from 'models/partnership/partners';
import {
  draftClosingEntries,
  planYearEndClosing,
} from 'models/closing/yearEnd';
import { partnershipSplit } from 'models/closing/partnershipClose';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { toAgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { setPartnerShares, withdrawPartnerShares } from '../partners';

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

async function company(
  organizationType = 'partnership',
  year = '2025'
): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Partnership Close Sample ${++seq} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: `${year}-01-01`,
    fiscalYearEnd: `${year}-12-31`,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const name of [A, B, C])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  opened.push(fyo);
  return fyo;
}

async function refusal(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    const tool = toAgentToolError(e);
    const d = (tool.details ?? {}) as Any;
    return {
      code: tool.code,
      reason: d.reason ?? d.closingCode ?? null,
      message: String((e as Error).message),
    };
  }
}

type Row = [string, number, number, string?];

async function bankOf(fyo: Fyo): Promise<string> {
  const [bank] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  return bank.name;
}

/** A posted journal entry; 'Bank' is the company's bank account. */
async function post(fyo: Fyo, day: string, rows: Row[], submit = true) {
  const bank = await bankOf(fyo);
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts: rows.map(([account, debit, credit, party]) => ({
      account: account === 'Bank' ? bank : account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
      ...(party ? { party } : {}),
    })),
  } as DocValueMap);
  await je.sync();
  if (submit) await je.submit();
  return je;
}

const shares = (fyo: Fyo, date: string, rows: [string, string, string?][]) =>
  setPartnerShares(fyo, {
    date,
    partners: rows.map(([party, profitPercent, lossPercent]) => ({
      party,
      profitPercent,
      partnerType: 'general',
      ...(lossPercent ? { lossPercent } : {}),
    })),
    ...owner,
  } as Any);

const plan = (fyo: Fyo, toDate = '2025-12-31', more: Any = {}) =>
  planYearEndClosing(fyo, { toDate, ...more });

async function draft(fyo: Fyo, toDate = '2025-12-31') {
  const p = await plan(fyo, toDate);
  const [name] = await draftClosingEntries(fyo, p);
  return { p, doc: await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name) };
}

const view = (p: Any) =>
  p.partners.partners.map((x: Any) => [
    x.party,
    x.percent,
    x.amount.round(2),
    x.drawings.round(2),
    x.capitalChange.round(2),
  ]);

const rowsOf = (doc: Any) =>
  (doc.accounts as Any[])
    .filter((r) => [PARTNERS_CAPITAL, PARTNERS_DRAWINGS].includes(r.account))
    .map((r) => [
      r.account,
      r.party ?? null,
      r.debit.round(2),
      r.credit.round(2),
    ]);

/** Per party, credit − debit on Partners' Capital (live rows). */
async function capitalBy(fyo: Fyo): Promise<Record<string, string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['party', 'debit', 'credit'],
    filters: { account: PARTNERS_CAPITAL, reverted: false } as never,
  })) as Any[];
  const out: Record<string, Any> = {};
  for (const r of rows)
    out[r.party] = (out[r.party] ?? fyo.pesa(0))
      .add(fyo.pesa(String(r.credit)))
      .sub(fyo.pesa(String(r.debit)));
  return Object.fromEntries(
    Object.entries(out)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => [k, v.round(2)])
  );
}

test('the issue’s example: 60/40 all year, a guaranteed payment, drawings; the close names each partner', async (t) => {
  const f = await company();
  await shares(f, '2025-01-01', [
    [A, '60'],
    [B, '40'],
  ]);
  await post(f, '2025-01-02', [
    [PARTNERS_CAPITAL, 0, 10000, A],
    ['Bank', 10000, 0],
  ]);
  await post(f, '2025-03-01', [
    ['Bank', 70000, 0],
    ['Sales', 0, 70000],
  ]);
  await post(f, '2025-06-30', [
    [GUARANTEED_SERVICES, 20000, 0, A],
    ['Bank', 0, 20000],
  ]);
  await post(f, '2025-09-30', [
    [PARTNERS_DRAWINGS, 25000, 0, A],
    ['Bank', 0, 25000],
  ]);
  const { p, doc } = await draft(f);
  t.equal(
    p.retainedEarningsAccount,
    PARTNERS_CAPITAL,
    'into Partners’ Capital'
  );
  t.deepEqual(
    view(p),
    [
      [A, '60.0000', '30000.00', '25000.00', '5000.00'],
      [B, '40.0000', '20000.00', '0.00', '20000.00'],
    ],
    'A 30,000 less drawings 25,000; B 20,000'
  );
  t.deepEqual(
    rowsOf(doc),
    [
      [PARTNERS_CAPITAL, A, '0.00', '30000.00'],
      [PARTNERS_DRAWINGS, A, '0.00', '25000.00'],
      [PARTNERS_CAPITAL, A, '25000.00', '0.00'],
      [PARTNERS_CAPITAL, B, '0.00', '20000.00'],
    ],
    'share rows and drawings closed to their own capital'
  );
  t.deepEqual(
    p.partners!.partners.map((x) => x.words),
    [
      `${A}, general: 60% of profit all year: 30,000.00 of the year's profit of 50,000.00. Their drawings of 25,000.00 close to their capital. Their capital goes up by 5,000.00: their share, less their drawings.`,
      `${B}, general: 40% of profit all year: 20,000.00 of the year's profit of 50,000.00. No drawings this year. Their capital goes up by 20,000.00: their share.`,
    ],
    'words-p2 §1 (folded in): no percent of the year when no share changed'
  );
  t.equal(
    doc.userRemark,
    `Closing the income and expense accounts for 2025-01-01..2025-12-31 into Partners' Capital, each partner by their share of profit over the days: ${A} 30,000.00, ${B} 20,000.00. Each partner's drawings close to their own capital: ${A} 25,000.00.`,
    'the remark the approver reads'
  );
  t.equal(
    p.partners!.method,
    SPLIT_METHOD_NOTE,
    'P1’s method sentence, one text'
  );
  const pl = async () =>
    (
      await invokeAgentTool(f, 'get_profit_and_loss', {
        fromDate: '2025-01-01',
        toDate: '2025-12-31',
        periodicity: 'none',
      })
    ).result as Any;
  const plBefore = await pl();
  const before = await capitalBy(f);
  await doc.submit();
  t.deepEqual(
    [(await pl()).netProfit, await pl()],
    [plBefore.netProfit, plBefore],
    'the P&L reads the same after the close (it is recognised as one)'
  );
  t.deepEqual(
    [before, await capitalBy(f)],
    [{ [A]: '10000.00' }, { [A]: '15000.00', [B]: '20000.00' }],
    'each partner’s capital = before + capitalChange'
  );
  const drawings = (await f.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { account: PARTNERS_DRAWINGS, reverted: false } as never,
  })) as Any[];
  t.equal(
    drawings
      .reduce(
        (s: Any, r: Any) =>
          s.add(f.pesa(String(r.debit))).sub(f.pesa(String(r.credit))),
        f.pesa(0)
      )
      .round(2),
    '0.00',
    'Drawings closed'
  );
  t.ok(
    (await closingEntryNamesForStatements(f)).has(doc.name as string),
    'recognised as a close by the statements'
  );
  t.end();
});

test('a mid-year change: 60/40 then 50/50 from 07-01 (181 and 184 days); a partner who leaves; one who joins', async (t) => {
  const f = await company();
  await shares(f, '2025-01-01', [
    [A, '60'],
    [B, '40'],
  ]);
  await shares(f, '2025-07-01', [
    [A, '50'],
    [B, '50'],
  ]);
  await post(f, '2025-03-01', [
    ['Bank', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  const { p } = await draft(f);
  t.deepEqual(
    view(p),
    [
      [A, '54.9589', '27479.45', '0.00', '27479.45'],
      [B, '45.0411', '22520.55', '0.00', '22520.55'],
    ],
    'A 27,479.45 (54.9589%), B 22,520.55: they add up to 50,000.00'
  );
  t.equal(
    p.partners!.partners[0].words,
    `${A}, general: 60% of profit from 2025-01-01 to 2025-06-30 (181 days) and 50% from 2025-07-01 to 2025-12-31 (184 days); 54.9589% of the year: 27,479.45 of the year's profit of 50,000.00. No drawings this year. Their capital goes up by 27,479.45: their share.`,
    'the stretches with their dates and days, and the percent of the year'
  );
  t.deepEqual(
    p.partners!.partners[0].stretches,
    [
      { fromDate: '2025-01-01', toDate: '2025-06-30', days: 181, share: 6000 },
      { fromDate: '2025-07-01', toDate: '2025-12-31', days: 184, share: 5000 },
    ],
    'stretches in hundredths'
  );

  // A partner who leaves: C 20% to 06-30, named on the 12-31 close.
  const g = await company();
  await shares(g, '2025-01-01', [
    [A, '40'],
    [B, '40'],
    [C, '20'],
  ]);
  await shares(g, '2025-07-01', [
    [A, '50'],
    [B, '50'],
  ]);
  await post(g, '2025-03-01', [
    ['Bank', 36500, 0],
    ['Sales', 0, 36500],
  ]);
  const left = await draft(g);
  const c = left.p.partners!.partners.find((x) => x.party === C)!;
  t.deepEqual(
    [c.percent, c.amount.round(2), c.words.split(':').slice(0, 2).join(':')],
    [
      '9.9178',
      '3620.00',
      `${C}, general: 20% of profit from 2025-01-01 to 2025-06-30 (181 days), then none; 9.9178% of the year`,
    ],
    'C’s days count; "then none"'
  );
  await left.doc.submit();
  t.equal(
    (await capitalBy(g))[C],
    '3620.00',
    'the close names C on 12-31 and posts (P1’s journal rule passes a partner who left)'
  );

  // core-dev's r115c probe: a partner who leaves mid-year after a
  // guaranteed payment; the per-partner guaranteed line names C on 12-31
  // and posts (before r115c: NOT_A_PARTNER_ON_DAY).
  const gp = await company();
  await shares(gp, '2025-01-01', [
    [A, '40'],
    [B, '40'],
    [C, '20'],
  ]);
  await shares(gp, '2025-07-01', [
    [A, '50'],
    [B, '50'],
  ]);
  await post(gp, '2025-03-01', [
    ['Bank', 36500, 0],
    ['Sales', 0, 36500],
  ]);
  await post(gp, '2025-03-15', [
    [GUARANTEED_SERVICES, 1000, 0, C],
    ['Bank', 0, 1000],
  ]);
  const gpClose = await draft(gp);
  t.deepEqual(
    (gpClose.doc.accounts as Any[])
      .filter((r) => r.account === GUARANTEED_SERVICES)
      .map((r) => [r.party ?? null, r.debit.round(2), r.credit.round(2)]),
    [[C, '0.00', '1000.00']],
    'the guaranteed payments close names C, who left on 06-30'
  );
  t.deepEqual(
    [await refusal(gpClose.doc.submit()), (await capitalBy(gp))[C]],
    [null, '3520.82'],
    'and posts: C’s capital 3,520.82 (20% for 181 of 365 days of 35,500.00)'
  );

  // A partner who joins on 04-01 (Product/UX’s case).
  const h = await company();
  await shares(h, '2025-01-01', [
    [A, '50'],
    [B, '50'],
  ]);
  await shares(h, '2025-04-01', [
    [A, '40'],
    [B, '40'],
    [C, '20'],
  ]);
  await post(h, '2025-03-01', [
    ['Bank', 36500, 0],
    ['Sales', 0, 36500],
  ]);
  const joined = (await plan(h)).partners!.partners.find((x) => x.party === C)!;
  t.equal(
    joined.words,
    `${C}, general: 20% of profit from 2025-04-01 to 2025-12-31 (275 days), a partner from 2025-04-01; 15.0685% of the year: 5,500.00 of the year's profit of 36,500.00. No drawings this year. Their capital goes up by 5,500.00: their share.`,
    'a partner from 2025-04-01'
  );

  // A change that leaves A at 50%: A's share reads as all year.
  const k = await company();
  await shares(k, '2025-01-01', [
    [A, '50'],
    [B, '50'],
  ]);
  await shares(k, '2025-07-01', [
    [A, '50'],
    [B, '30'],
    [C, '20'],
  ]);
  await post(k, '2025-03-01', [
    ['Bank', 36500, 0],
    ['Sales', 0, 36500],
  ]);
  const kept = (await plan(k)).partners!.partners.find((x) => x.party === A)!;
  t.deepEqual(
    [kept.stretches.length, kept.words.split(':')[1]],
    [1, ' 50% of profit all year'],
    'a share unchanged by a change is one stretch, all year'
  );
  t.end();
});

test('a loss by the loss shares; three equal partners to the cent; a leap year; a zero result', async (t) => {
  const f = await company();
  await shares(f, '2025-01-01', [
    [A, '60', '50'],
    [B, '40', '50'],
  ]);
  await post(f, '2025-03-01', [
    ['Office Rent', 10000, 0],
    ['Bank', 0, 10000],
  ]);
  const { p, doc } = await draft(f);
  t.deepEqual(
    [p.partners!.basis, view(p), rowsOf(doc)],
    [
      'loss',
      [
        [A, '50.0000', '-5000.00', '0.00', '-5000.00'],
        [B, '50.0000', '-5000.00', '0.00', '-5000.00'],
      ],
      [
        [PARTNERS_CAPITAL, A, '5000.00', '0.00'],
        [PARTNERS_CAPITAL, B, '5000.00', '0.00'],
      ],
    ],
    'a loss of 10,000 goes 50/50 by the loss shares, as debits'
  );
  t.equal(
    p.partners!.partners[0].words,
    `${A}, general: 50% of losses all year: 5,000.00 of the year's loss of 10,000.00. No drawings this year. Their capital goes down by 5,000.00: their share of the loss.`,
    'no sign where the word says the direction'
  );
  t.ok(
    String(doc.userRemark).includes('their share of the loss over the days'),
    'the remark says the loss'
  );

  const e = await company();
  await shares(e, '2025-01-01', [
    [A, '33.34'],
    [B, '33.33'],
    [C, '33.33'],
  ]);
  await post(e, '2025-03-01', [
    ['Bank', 1000.01, 0],
    ['Sales', 0, 1000.01],
  ]);
  const thirds = await plan(e);
  t.deepEqual(
    view(thirds).map((x: Any) => [x[0], x[1], x[2]]),
    [
      [A, '33.3400', '333.41'],
      [B, '33.3300', '333.30'],
      [C, '33.3300', '333.30'],
    ],
    'exact cents by largest remainder, adding up to 1,000.01'
  );
  t.ok(
    thirds.partners!.notes.some((n) => n.startsWith('Each share is exact')),
    'the cents sentence'
  );

  const l = await company('partnership', '2028');
  await shares(l, '2028-01-01', [
    [A, '60'],
    [B, '40'],
  ]);
  await shares(l, '2028-07-01', [
    [A, '50'],
    [B, '50'],
  ]);
  await post(l, '2028-03-01', [
    ['Bank', 36600, 0],
    ['Sales', 0, 36600],
  ]);
  const leap = await plan(l, '2028-12-31');
  t.deepEqual(
    [
      leap.partners!.days,
      leap.partners!.partners[0].stretches.map((s) => s.days),
      view(leap).map((x: Any) => [x[1], x[2]]),
    ],
    [
      366,
      [182, 184],
      [
        ['54.9727', '20120.00'],
        ['45.0273', '16480.00'],
      ],
    ],
    'a leap year: 366 days (182 + 184)'
  );

  const z = await company();
  await shares(z, '2025-01-01', [
    [A, '60'],
    [B, '40'],
  ]);
  await post(z, '2025-03-01', [
    ['Bank', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  await post(z, '2025-04-01', [
    ['Office Rent', 1000, 0],
    ['Bank', 0, 1000],
  ]);
  await post(z, '2025-05-01', [
    [PARTNERS_DRAWINGS, 500, 0, B],
    ['Bank', 0, 500],
  ]);
  const zero = await draft(z);
  t.deepEqual(
    [
      zero.p.partners!.basis,
      rowsOf(zero.doc),
      zero.p.partners!.notes[0],
      zero.p.partners!.partners[1].words,
    ],
    [
      'profit',
      [
        [PARTNERS_DRAWINGS, B, '0.00', '500.00'],
        [PARTNERS_CAPITAL, B, '500.00', '0.00'],
      ],
      "The year's result is zero, so no share is closed; each partner's drawings close to their own capital.",
      `${B}, general: no share, as the year's result is zero. Their drawings of 500.00 close to their capital. Their capital goes down by 500.00: their drawings.`,
    ],
    'a zero result: the profit basis (verifier-2 r144 S4-2); drawings close, no share rows'
  );
  await zero.doc.submit();
  t.end();
});

test('refusals: no partners, partners recorded late, another target; Retained Earnings listed', async (t) => {
  const f = await company();
  await post(f, '2025-01-02', [
    ['Bank', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  const missing = await refusal(plan(f));
  t.deepEqual(
    missing,
    {
      code: 'BUSINESS_RULE_VIOLATION',
      reason: 'CLOSING_PARTNERS_MISSING',
      message:
        "This partnership has no partners recorded for the year to 2025-12-31, so the year's result has no one to go to. The owner records the partners and their shares first. Nothing was drafted.",
    },
    'CLOSING_PARTNERS_MISSING'
  );
  await shares(f, '2025-03-01', [
    [A, '60'],
    [B, '40'],
  ]);
  t.deepEqual(
    await refusal(plan(f)),
    {
      code: 'BUSINESS_RULE_VIOLATION',
      reason: 'CLOSING_PARTNERS_LATE',
      message:
        'The books have income or expense from 2025-01-02, but partners are recorded only from 2025-03-01, so what came before has no one to share it. The owner records them from 2025-01-02 or earlier: on the Partners page, under Lists, withdraw the changes, latest first, then record them again from the earlier day. Nothing was drafted.',
    },
    'CLOSING_PARTNERS_LATE, with the way out (core r121b, Product/UX r121 S3)'
  );
  t.deepEqual(
    await refusal(
      plan(f, '2025-12-31', { retainedEarningsAccount: 'Retained Earnings' })
    ),
    {
      code: 'VALIDATION_ERROR',
      reason: 'CLOSING_PARTNERSHIP_TARGET',
      message:
        "A partnership's year closes into each partner's capital on Partners' Capital, not into \"Retained Earnings\". Leave the account out. Nothing was drafted.",
    },
    'CLOSING_PARTNERSHIP_TARGET'
  );

  // A first year starting with the partners' first day is fine; Retained
  // Earnings is listed, never moved.
  const g = await company();
  await shares(g, '2025-03-01', [
    [A, '60'],
    [B, '40'],
  ]);
  await post(g, '2025-03-02', [
    ['Bank', 1000, 0],
    ['Retained Earnings', 0, 1000],
  ]);
  await post(g, '2025-03-05', [
    ['Bank', 3650, 0],
    ['Sales', 0, 3650],
  ]);
  const { p, doc } = await draft(g);
  t.deepEqual(
    [
      p.partners!.fromDate,
      p.partners!.days,
      p.partners!.partners[0].words,
      p.partners!.notes.filter((n) => n.startsWith('Retained')),
      (doc.accounts as Any[]).some((r) => r.account === 'Retained Earnings'),
    ],
    [
      '2025-03-01',
      306,
      `${A}, general: 60% of profit from 2025-03-01 to 2025-12-31 (306 days): 2,190.00 of the year's profit of 3,650.00. No drawings this year. Their capital goes up by 2,190.00: their share.`,
      [
        'Retained Earnings holds 1,000.00. A partnership has no retained earnings, so the close leaves it there: your US preparer decides where it belongs.',
      ],
      false,
    ],
    'split from the partners’ first day; Retained Earnings listed only'
  );
  t.end();
});

test('the closing rule: a party only on Partners’ Capital or Drawings of a partnership', async (t) => {
  const f = await company();
  await shares(f, '2025-01-01', [[A, '100']]);
  await post(f, '2025-03-01', [
    ['Bank', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  const closing = (fyo: Fyo, rows: Row[]) =>
    fyo.doc
      .getNewDoc(ModelNameEnum.JournalEntry, {
        entryType: 'Closing Entry',
        date: parseCalendarDate('2025-12-31'),
        accounts: rows.map(([account, debit, credit, party]) => ({
          account,
          debit: fyo.pesa(debit),
          credit: fyo.pesa(credit),
          ...(party ? { party } : {}),
        })),
      } as DocValueMap)
      .sync();
  // P1's journal rule runs first (C-2): a party on an income line is
  // refused there already.
  const onSales = await refusal(
    closing(f, [
      ['Sales', 1000, 0, A],
      [PARTNERS_CAPITAL, 0, 1000, A],
    ])
  );
  t.ok(
    onSales?.message.includes('a party is allowed only on'),
    'a party on an income line: refused (the journal rule)'
  );
  // Where the journal rule allows a party (an untyped liability), the
  // closing rule refuses it.
  await f.doc
    .getNewDoc('Account', {
      name: 'Owner Advances (synthetic)',
      rootType: 'Liability',
      parentAccount: 'Current Liabilities',
      isGroup: false,
    })
    .sync();
  t.deepEqual(
    await refusal(
      closing(f, [
        ['Sales', 1000, 0],
        ['Owner Advances (synthetic)', 0, 1000, A],
      ])
    ),
    {
      code: 'VALIDATION_ERROR',
      reason: 'CLOSING_ENTRY_INVALID',
      message:
        "A closing entry moves amounts only between income and expense accounts and an equity or liability account (the summary account, retained earnings). A closing line names a partner only on a partnership's partner accounts (Partners' Capital, Partners' Drawings and the guaranteed payments); Owner Advances (synthetic) is not one of them.",
    },
    'a party on an untyped liability: refused by the closing rule'
  );
  t.equal(
    (
      await refusal(
        closing(f, [
          ['Sales', 1000, 0],
          ['Retained Earnings', 0, 1000],
        ])
      )
    )?.message,
    "A partnership's closing entry moves amounts only between income and expense accounts and Partners' Capital or Partners' Drawings, each row naming its partner; Retained Earnings is not one of them.",
    'a partnership’s close into Retained Earnings: refused'
  );

  const corp = await company('c-corp');
  const parent = (await corp.doc.getDoc('Account', 'Retained Earnings'))
    .parentAccount as string;
  await corp.doc
    .getNewDoc('Account', {
      name: PARTNERS_CAPITAL,
      rootType: 'Equity',
      parentAccount: parent,
      isGroup: false,
    })
    .sync();
  await post(corp, '2025-03-01', [
    ['Bank', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  t.ok(
    (
      await refusal(
        closing(corp, [
          ['Sales', 1000, 0],
          [PARTNERS_CAPITAL, 0, 1000, A],
        ])
      )
    )?.message.includes('a party is allowed only on'),
    'Partners’ Capital with a party in a C corporation: refused (the journal rule)'
  );
  t.end();
});

test('at posting: CLOSING_PARTNER_SPLIT_STALE when the shares, the year or drawings changed; not for entries that leave the split as it was', async (t) => {
  const setup = async () => {
    const f = await company();
    await shares(f, '2025-01-01', [
      [A, '60'],
      [B, '40'],
    ]);
    await post(f, '2025-03-01', [
      ['Bank', 50000, 0],
      ['Sales', 0, 50000],
    ]);
    await post(f, '2025-04-01', [
      ['Office Rent', 1000, 0],
      ['Bank', 0, 1000],
    ]);
    await post(f, '2025-05-01', [
      [PARTNERS_DRAWINGS, 25000, 0, A],
      ['Bank', 0, 25000],
    ]);
    return { f, ...(await draft(f)) };
  };
  const stale = (doc: Any) => refusal(doc.submit());
  const tail =
    ' Discard this draft and draft the close again: it then uses the shares and entries as they are now, and goes for approval. Nothing was posted.';

  const s = await setup();
  await shares(s.f, '2025-10-01', [
    [A, '50'],
    [B, '50'],
  ]);
  t.deepEqual(
    await stale(s.doc),
    {
      code: 'BUSINESS_RULE_VIOLATION',
      reason: 'CLOSING_PARTNER_SPLIT_STALE',
      message: `This year-end close can't be posted: since it was drafted, the partners' shares for the year have changed (${A}'s share is now 28,164.93, not 29,400.00).${tail}`,
    },
    'a share changed after the draft'
  );

  const e = await setup();
  await post(e.f, '2025-11-01', [
    ['Bank', 1200, 0],
    ['Sales', 0, 1200],
  ]);
  t.equal(
    (await stale(e.doc))?.message,
    `This year-end close can't be posted: since it was drafted, the year's entries have changed (the year's profit is now 50,200.00, not 49,000.00).${tail}`,
    'a late row in the year'
  );

  const d = await setup();
  await post(d.f, '2025-11-02', [
    [PARTNERS_DRAWINGS, 1000, 0, A],
    ['Bank', 0, 1000],
  ]);
  t.equal(
    (await stale(d.doc))?.message,
    `This year-end close can't be posted: since it was drafted, ${A}'s drawings for the year have changed (26,000.00, not 25,000.00).${tail}`,
    'drawings changed'
  );

  const two = await setup();
  await shares(two.f, '2025-10-01', [
    [A, '50'],
    [B, '50'],
  ]);
  await post(two.f, '2025-11-01', [
    ['Bank', 1200, 0],
    ['Sales', 0, 1200],
  ]);
  t.equal(
    (await stale(two.doc))?.message,
    `This year-end close can't be posted: since it was drafted, the partners' shares for the year and the year's entries have changed (${A}'s share is now 28,854.68, not 29,400.00).${tail}`,
    'two kinds named, the first one’s figures'
  );

  // core r124 (Product/UX's answer on r124): entries changed and the split
  // the same is still refused: posting it would leave Office Rent −400.00
  // and Utility Expenses +400.00 open in the closed year (CLOSING_ENTRY_STALE,
  // after the partnership's own checks). Their earlier "it posts" looked
  // only at the shares.
  const same = await setup();
  await post(same.f, '2025-11-03', [
    ['Office Rent', 0, 400],
    ['Utility Expenses', 400, 0],
  ]);
  const reclassified = await stale(same.doc);
  t.deepEqual(
    [reclassified?.code, reclassified?.reason, reclassified?.message],
    [
      'BUSINESS_RULE_VIOLATION',
      'CLOSING_ENTRY_STALE',
      "This year-end close can't be posted: since it was drafted, entries in the year 2025-01-01 – 2025-12-31 were posted or cancelled, and the year's figures for Office Rent and Utility Expenses aren't what the close moves. Discard this draft and draft the close again: it then closes the accounts as they are now, and goes for approval. Nothing was posted.",
    ],
    'a reclassification: the split is unchanged, but two accounts would stay open, so it is refused (core r124)'
  );
  t.end();
});

test('a hand-made close by accounts (an ordinary entry, party rows, several partners) is recognised', async (t) => {
  const f = await company();
  await shares(f, '2025-01-01', [
    [A, '60'],
    [B, '40'],
  ]);
  await post(f, '2025-03-01', [
    ['Bank', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  const hand = await post(f, '2025-12-31', [
    ['Sales', 1000, 0],
    [PARTNERS_CAPITAL, 0, 600, A],
    [PARTNERS_CAPITAL, 0, 400, B],
  ]);
  t.ok(
    (await closingEntryNamesForStatements(f)).has(hand.name as string),
    'recognised by its accounts (#49’s capital shape)'
  );
  t.end();
});

test('C-1: no partners’ change inside a closed year (PARTNERS_YEAR_CLOSED); the close tool returns the split', async (t) => {
  const f = await company();
  await shares(f, '2025-01-01', [
    [A, '60'],
    [B, '40'],
  ]);
  await post(f, '2025-03-01', [
    ['Bank', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  const out = (
    await invokeAgentTool(f, 'create_draft_closing_entries', {
      idempotencyKey: 'partnership-close-100-1',
      agentId: 'close-agent',
      reason: 'synthetic',
      toDate: '2025-12-31',
    })
  ).result as Any;
  t.deepEqual(
    out.partners.partners.map((x: Any) => [x.party, x.amount, x.capitalChange]),
    [
      [A, '600.00', '600.00'],
      [B, '400.00', '400.00'],
    ],
    'create_draft_closing_entries returns the split, amounts as strings'
  );
  const doc = await f.doc.getDoc(
    ModelNameEnum.JournalEntry,
    out.drafts[0].name
  );
  await doc.submit();

  const closed = await refusal(
    shares(f, '2025-06-01', [
      [A, '50'],
      [B, '50'],
    ])
  );
  t.deepEqual(
    closed,
    {
      code: 'BUSINESS_RULE_VIOLATION',
      reason: 'PARTNERS_YEAR_CLOSED',
      message:
        "The year to 2025-12-31 is closed, and its close split the result by the partners' shares then. Cancel that close first (an approver), record the change, then close again. Nothing was changed.",
    },
    'a change dated inside the closed year: refused'
  );
  const later = await shares(f, '2026-01-01', [
    [A, '50'],
    [B, '50'],
  ]);
  t.ok(later.changed, 'a change after the closed year is recorded');
  t.deepEqual(
    await refusal(
      withdrawPartnerShares(f, { change: later.actionId as string, ...owner })
    ),
    null,
    'and can be withdrawn'
  );
  const first = (
    (await f.db.getAllRaw('PartnerShare', {
      fields: ['actionId', 'withdrawn'],
    })) as Any[]
  ).find((r) => !r.withdrawn).actionId as string;
  t.equal(
    (await refusal(withdrawPartnerShares(f, { change: first, ...owner })))
      ?.message,
    "The year to 2025-12-31 is closed, and its close split the result by the partners' shares then. Cancel that close first (an approver), withdraw the change, then close again. Nothing was changed.",
    'withdrawing a change inside the closed year: refused'
  );
  t.end();
});

test('r144b (Product/UX’s r144 S4s): three stretches read with commas and a final "and"; two closed years, the latest first, "first" once', async (t) => {
  const f = await company();
  await shares(f, '2025-01-01', [
    [A, '60'],
    [B, '40'],
  ]);
  await shares(f, '2025-05-01', [
    [A, '50'],
    [B, '50'],
  ]);
  await shares(f, '2025-09-01', [
    [A, '40'],
    [B, '60'],
  ]);
  await post(f, '2025-03-01', [
    ['Bank', 36500, 0],
    ['Sales', 0, 36500],
  ]);
  const { p } = await draft(f);
  t.equal(
    p.partners!.partners[0].words.split(' of the year:')[0],
    `${A}, general: 60% of profit from 2025-01-01 to 2025-04-30 (120 days), 50% from 2025-05-01 to 2025-08-31 (123 days) and 40% from 2025-09-01 to 2025-12-31 (122 days); ${
      p.partners!.partners[0].percent
    }%`,
    'commas, a final "and", then "; " before the year’s percent'
  );

  const g = await company();
  await shares(g, '2025-01-01', [
    [A, '60'],
    [B, '40'],
  ]);
  await post(g, '2025-03-01', [
    ['Bank', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  await (await draft(g)).doc.submit();
  await post(g, '2026-03-01', [
    ['Bank', 2000, 0],
    ['Sales', 0, 2000],
  ]);
  await (await draft(g, '2026-12-31')).doc.submit();
  t.equal(
    (
      await refusal(
        shares(g, '2025-04-01', [
          [A, '50'],
          [B, '50'],
        ])
      )
    )?.message,
    "The years to 2025-12-31 and 2026-12-31 are closed, and their closes split the result by the partners' shares then. Cancel those closes, the latest first (an approver), record the change, then close again. Nothing was changed.",
    'several closes: the latest first, and "first" said once'
  );
  t.end();
});

test('r144c (core-verify r80 S4-1): a guaranteed-payments closing line closes exactly that partner’s year there; (verifier-2 r144 S4-1) a remainder tie goes by name', async (t) => {
  const setup = async () => {
    const f = await company();
    await shares(f, '2025-01-01', [
      [A, '60'],
      [B, '40'],
    ]);
    await post(f, '2025-03-01', [
      ['Bank', 70000, 0],
      ['Sales', 0, 70000],
    ]);
    await post(f, '2025-06-30', [
      [GUARANTEED_SERVICES, 20000, 0, A],
      ['Bank', 0, 20000],
    ]);
    return (await draft(f)).doc as Any;
  };
  const gp = (doc: Any) =>
    (doc.accounts as Any[]).find((r) => r.account === GUARANTEED_SERVICES);
  const head = `This year-end close can't be posted: on ${GUARANTEED_SERVICES}, ${A}'s year comes to 20,000.00, so the close credits 20,000.00 there; this one`;
  const tail =
    ' Discard this draft and draft the close again. Nothing was posted.';
  const tried = async (
    change: (doc: Any) => void,
    balance: number
  ): Promise<Any> => {
    const doc = await setup();
    change(doc);
    if (balance)
      doc.append('accounts', {
        account: 'Office Rent',
        debit: doc.fyo.pesa(0),
        credit: doc.fyo.pesa(balance),
      });
    await doc.sync();
    return refusal(doc.submit());
  };
  t.deepEqual(
    await tried((doc) => {
      gp(doc).credit = doc.fyo.pesa(15000);
    }, 5000),
    {
      code: 'BUSINESS_RULE_VIOLATION',
      reason: 'CLOSING_PARTNERS_GUARANTEED_LINE',
      message: `${head} credits 15,000.00.${tail}`,
    },
    'less than the year: refused'
  );
  t.equal(
    (
      await tried((doc) => {
        gp(doc).credit = doc.fyo.pesa(0);
        gp(doc).debit = doc.fyo.pesa(20000);
      }, 40000)
    )?.message,
    `${head} debits 20,000.00.${tail}`,
    'the wrong way: refused'
  );
  t.equal(
    (
      await tried((doc) => {
        gp(doc).party = B;
      }, 0)
    )?.message,
    `${head} has no line for them.${tail}`,
    'another partner named: refused, A first'
  );
  t.equal(await refusal((await setup()).submit()), null, 'as drafted: posts');

  // verifier-2's leaver in a loss year: A and B tie on the remainder; the
  // cent goes to A by name.
  const g = await company();
  await shares(g, '2025-01-01', [
    [A, '40'],
    [B, '40'],
    [C, '20'],
  ]);
  await shares(g, '2025-07-01', [
    [A, '50'],
    [B, '50'],
  ]);
  await post(g, '2025-02-01', [
    ['Office Rent', 10000, 0],
    ['Bank', 0, 10000],
  ]);
  await post(g, '2025-03-15', [
    [GUARANTEED_SERVICES, 6000, 0, C],
    ['Bank', 0, 6000],
  ]);
  await post(g, '2025-04-01', [
    [PARTNERS_DRAWINGS, 500, 0, C],
    ['Bank', 0, 500],
  ]);
  const loss = await draft(g);
  t.deepEqual(
    [loss.p.partners!.basis, view(loss.p).map((x: Any) => x.slice(0, 3))],
    [
      'loss',
      [
        [A, '45.0411', '-7206.58'],
        [B, '45.0411', '-7206.57'],
        [C, '9.9178', '-1586.85'],
      ],
    ],
    'a loss of 16,000.00 to the cent; the A/B tie’s cent to A'
  );
  t.equal(await refusal(loss.doc.submit()), null, 'and posts');
  t.end();
});

test.onFinish(async () => {
  for (const f of opened) await f.close();
});

test('r154 (tools-dev, for the K-1 notes): after the close, partnershipSplit leaving out the posted close reads as the draft did', async (t) => {
  const f = await company();
  await shares(f, '2025-01-01', [
    [A, '60'],
    [B, '40'],
  ]);
  await post(f, '2025-03-01', [
    ['Bank', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  await post(f, '2025-05-01', [
    [PARTNERS_DRAWINGS, 200, 0, A],
    ['Bank', 0, 200],
  ]);
  const out = (
    await invokeAgentTool(f, 'create_draft_closing_entries', {
      idempotencyKey: 'partnership-close-100-r154',
      agentId: 'close-agent',
      reason: 'synthetic',
      toDate: '2025-12-31',
    })
  ).result as Any;
  const drafted = out.partners.partners.map((x: Any) => [
    x.party,
    x.drawings,
    x.words,
  ]);
  const name = out.drafts[0].name as string;
  await (await f.doc.getDoc(ModelNameEnum.JournalEntry, name)).submit();
  const after = async (excludeReferences?: string[]) =>
    (
      await partnershipSplit(f, {
        yearFrom: '2025-01-01',
        toDate: '2025-12-31',
        profit: 100000n,
        plAccounts: ['Sales'],
        ...(excludeReferences ? { excludeReferences } : {}),
      })
    ).partners.map((x) => [
      x.party,
      (Number(x.drawings) / 100).toFixed(2),
      x.words,
    ]);
  t.equal(drafted[0][1], '200.00', 'the draft reads A’s drawings');
  t.deepEqual(
    await after([name]),
    drafted,
    'leaving out the posted close: the same drawings and words as the draft'
  );
  t.notDeepEqual(
    await after(),
    drafted,
    'reading it in: drawings closed to 0, so the words differ (why the option)'
  );
  t.end();
});
