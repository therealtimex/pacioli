/**
 * Pacioli (#100 P1, core r115; plan-100-partnership.md, the lead's L-1..L-5;
 * words: team/core-dev/words-p1.md with Product/UX's notes in
 * PRODUCTUX-words-p1.md): a US partnership's partners and accounts.
 *
 * - The type is offered at setup (no "not available yet"), for the US only.
 * - The owner records every partner from a day; the shares add up to 100%
 *   (profit and losses); a change before the latest is refused; the latest
 *   is withdrawn; the accounts are made with the first change.
 * - A journal row on Partners' Capital, Drawings or a guaranteed payment
 *   names a partner: Capital and Drawings anyone who has been one by that
 *   day (a partner who left is paid out after), guaranteed payments a
 *   partner of that day.
 * - Into or out of a partnership is refused once anything is posted.
 * - get_partners reads it all, with each partner's book balances.
 * Synthetic companies and parties only (rule 9). Run at HCM and LA.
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
  GUARANTEED_PAYMENTS,
  GUARANTEED_SERVICES,
  PARTNERS_CAPITAL,
  PARTNERS_DRAWINGS,
} from 'models/partnership/accounts';
import { loadClassification } from 'models/statements/classification';
import { handleApprovalsRequest } from '../approverHttp';
import { toAgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { SPLIT_METHOD_NOTE as SPLIT_METHOD_NOTE_MODELS } from 'models/partnership/partners';
import { setPartnerShares, withdrawPartnerShares } from '../partners';
import {
  organizationTypeRequestWords,
  setOrganizationType,
} from '../organizationType';
import { organizationTypeOn } from 'models/organizationType';
import { companyToday } from 'models/companyTimeZone';
import { CLOSING_ENTRY_TYPE } from 'models/closing/yearEnd';
import { validateJournalParties } from 'models/baseModels/JournalEntry/journalParty';
import { firstOfEach } from './triedTwice360';

const twice = firstOfEach();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-partners-100';
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const A = 'Partner A (synthetic)';
const B = 'Partner B (synthetic)';
const C = 'Partner C (synthetic)';
const D = 'Partner D (synthetic)';
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'the partnership agreement (synthetic)',
};
const opened: Fyo[] = [];

async function company(
  organizationType: string,
  country = 'United States'
): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Partners Sample ${organizationType} (synthetic)`,
    bankName: 'Synthetic Bank',
    country,
    organizationType,
    fiscalYearStart: '2025-01-01',
    fiscalYearEnd: '2025-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  // Any role: a partner is any party (the shareholder's rule, S4-2).
  for (const [name, role] of [
    [A, 'Customer'],
    [B, 'Supplier'],
    [C, 'Both'],
    [D, 'Both'],
  ])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();
  opened.push(fyo);
  return fyo;
}

async function refusal(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    const tool = toAgentToolError(e);
    return {
      code: (e as Any).code ?? tool.code,
      reason: (e as Any).reason ?? (tool.details as Any)?.reason ?? null,
      message: String((e as Error).message),
    };
  }
}

const table = (
  ...rows: [string, string, string?, string?][]
): {
  party: string;
  profitPercent: string;
  lossPercent?: string;
  partnerType: string;
}[] =>
  rows.map(([party, profitPercent, partnerType = 'general', lossPercent]) => ({
    party,
    profitPercent,
    partnerType,
    ...(lossPercent ? { lossPercent } : {}),
  }));

const record = (fyo: Fyo, date: string, partners: Any[]) =>
  setPartnerShares(fyo, { date, partners, ...owner });

async function bankOf(fyo: Fyo): Promise<string> {
  const [bank] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  return bank.name;
}

/** Dr `account` (party) / Cr the bank, or the other way for capital in. */
async function entry(
  fyo: Fyo,
  day: string,
  account: string,
  party: string | undefined,
  amount = 1000,
  credit = false,
  submit = true
) {
  const line = {
    account,
    [credit ? 'credit' : 'debit']: fyo.pesa(amount),
    ...(party ? { party } : {}),
  };
  const bank = {
    account: await bankOf(fyo),
    [credit ? 'debit' : 'credit']: fyo.pesa(amount),
  };
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts: [line, bank],
  } as DocValueMap);
  await je.sync();
  if (submit) await je.submit();
  return je;
}

const settings = async (fyo: Fyo, method: 'GET' | 'POST', body: Any = {}) =>
  (await handleApprovalsRequest(
    {
      method,
      action: 'settings',
      query: {},
      body: method === 'POST' ? { ...body, ...owner } : {},
      headers: auth,
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };

let p: Fyo;

test('the type: a US company is set up as a partnership, on the Standard chart; no partner accounts before partners', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  p = await company('partnership');
  const stored = (await p.db.getSingleValues({
    fieldname: 'organizationType',
    parent: 'AccountingSettings',
  })) as { value: unknown }[];
  t.equal(stored[0]?.value, 'partnership', 'stored as a partnership');
  t.ok(
    await p.db.exists(ModelNameEnum.Account, 'Capital Stock'),
    'the Standard chart'
  );
  t.notOk(
    await p.db.exists(ModelNameEnum.Account, PARTNERS_CAPITAL),
    'no partners’ accounts at setup (made with the first partners)'
  );
  const vn = await refusal(
    company('partnership', 'Vietnam') as Promise<unknown>
  );
  t.ok(
    vn !== null,
    `a Vietnamese company can’t be a partnership (a US type): ${vn?.message}`
  );
  t.end();
});

test('the owner records the partners: the shares add up to 100%, each refusal in words; the accounts are made with the first change', async (t) => {
  const cases: [string, Any[], string, RegExp][] = [
    [
      'not 100%',
      table([A, '50'], [B, '40']),
      'PARTNER_SHARES_NOT_100',
      /^From 2025-01-01 the partners' shares of profit add up to 90%, not 100% \(Partner A \(synthetic\) 50%, Partner B \(synthetic\) 40%\)\. Record every partner's share from that day, adding up to 100%\. Nothing was changed\.$/,
    ],
    [
      'losses not 100%',
      table([A, '60', 'general', '50'], [B, '40']),
      'PARTNER_SHARES_NOT_100',
      // r115b (Product/UX as-built S3-2): 10% short isn't rounding, so no
      // rounding line.
      /shares of losses add up to 90%, not 100% \(Partner A \(synthetic\) 50%, Partner B \(synthetic\) 40%\)\. Record every partner's share from that day, adding up to 100%\. Nothing was changed\.$/,
    ],
    [
      'thirds at 33.33 each (rounding)',
      table([A, '33.33'], [B, '33.33'], [C, '33.33']),
      'PARTNER_SHARES_NOT_100',
      /add up to 99\.99%, not 100% .* With two decimals, round one share up, such as 33\.34%, 33\.33% and 33\.33%\. Nothing was changed\.$/,
    ],
    [
      'three decimals',
      table([A, '33.333'], [B, '66.667']),
      'PARTNER_SHARE_INVALID',
      /^A partner's share is a percentage from 0 to 100, with at most two decimals \(such as 33\.33\)\. Nothing was changed\.$/,
    ],
    [
      'over 100',
      table([A, '101'], [B, '0']),
      'PARTNER_SHARE_INVALID',
      /a percentage from 0 to 100/,
    ],
    [
      'an unknown party',
      table([A, '60'], ['Nobody (synthetic)', '40']),
      'NOT_FOUND',
      /"Nobody \(synthetic\)" is not a party in this company\. A new partner is added as a party by your agent: ask it to add them \(with this exact name\), then record the shares again\. Nothing was changed\./,
    ],
    [
      'a type',
      table([A, '60', 'silent'], [B, '40']),
      'PARTNER_TYPE_INVALID',
      /A partner is general, limited or an LLC member/,
    ],
    [
      'named twice',
      table([A, '60'], [A, '40']),
      'PARTNER_NAMED_TWICE',
      /is named twice in this change/,
    ],
  ];
  for (const [what, partners, reason, words] of cases) {
    const r = await refusal(record(p, '2025-01-01', partners));
    t.equal(r?.reason ?? r?.code, reason, `${what}: ${reason}`);
    t.ok(words.test(String(r?.message)), `${what}: the words (${r?.message})`);
  }
  t.notOk(
    await p.db.exists(ModelNameEnum.Account, PARTNERS_CAPITAL),
    'refused: no accounts made'
  );
  t.equal(
    (await p.db.getAllRaw('PartnerShare', { fields: ['name'] })).length,
    0,
    'refused: no rows'
  );

  const first = (await record(
    p,
    '2025-01-01',
    table([A, '60'], [B, '40'])
  )) as Any;
  t.equal(first.changed, true, 'recorded');
  t.ok(
    String(first.words).startsWith(
      'Recorded. From 2025-01-01: Partner A (synthetic) (general) 60% of profit and losses, Partner B (synthetic) (general) 40% of profit and losses.'
    ),
    `the words (${first.words})`
  );
  t.ok(
    String(first.words).includes(
      `Made the accounts ${PARTNERS_CAPITAL}, ${PARTNERS_DRAWINGS}, ${GUARANTEED_PAYMENTS}, ${GUARANTEED_SERVICES}, ${GUARANTEED_CAPITAL}.`
    ),
    'the five accounts made, and named'
  );
  const kinds: unknown[] = [];
  for (const name of [
    PARTNERS_CAPITAL,
    PARTNERS_DRAWINGS,
    GUARANTEED_PAYMENTS,
    GUARANTEED_SERVICES,
    GUARANTEED_CAPITAL,
  ]) {
    const [row] = (await p.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['rootType', 'isGroup', 'parentAccount'],
      filters: { name },
    })) as Any[];
    kinds.push([row.rootType, Boolean(row.isGroup), row.parentAccount]);
  }
  t.deepEqual(
    kinds,
    [
      ['Equity', false, 'Equity'],
      ['Equity', false, 'Equity'],
      ['Expense', true, 'Indirect Expenses'],
      ['Expense', false, GUARANTEED_PAYMENTS],
      ['Expense', false, GUARANTEED_PAYMENTS],
    ],
    'capital and drawings beside Capital Stock; guaranteed payments a group under Indirect Expenses'
  );
  const classes = (await loadClassification(p)).accounts;
  t.deepEqual(
    [PARTNERS_CAPITAL, PARTNERS_DRAWINGS].map((a) => {
      const e = (classes.get(a) as Any)?.equity;
      return e ? [e.component, e.movement] : null;
    }),
    [
      ['capital', 'contributions'],
      ['capital', 'distributions'],
    ],
    'the equity statement: both in capital; drawings are distributions (#49’s draws)'
  );

  const again = (await record(
    p,
    '2025-03-01',
    table([B, '40'], [A, '60'])
  )) as Any;
  t.deepEqual(
    [again.changed, again.actionId],
    [false, null],
    'the same table again (any order): nothing changed'
  );
  t.end();
});

test('changes in date order; a partner who leaves; the latest withdrawn first; thirds round one up', async (t) => {
  const july = (await record(
    p,
    '2025-07-01',
    table([A, '50'], [B, '50'])
  )) as Any;
  t.equal(july.changed, true, '50/50 from 2025-07-01');
  const october = (await record(p, '2025-10-01', table([A, '100']))) as Any;
  t.deepEqual(
    october.left,
    [{ party: B, lastDay: '2025-09-30' }],
    'B left: last day 2025-09-30'
  );
  t.ok(
    String(october.words).includes(
      `${B} left on 2025-09-30: no share from 2025-10-01. Their capital stays on Partners' Capital until it's paid out; a payout names them.`
    ),
    `the words (${october.words})`
  );
  const before = await refusal(
    record(p, '2025-08-01', table([A, '70'], [B, '30']))
  );
  t.equal(
    before?.reason,
    'PARTNER_SHARES_OUT_OF_ORDER',
    'before the latest: refused'
  );
  t.ok(
    /A change is already recorded after it: From 2025-10-01: .* Rows are never rewritten: withdraw it, record the change of 2025-08-01, then record it again\. Nothing was changed\./.test(
      String(before?.message)
    ),
    `the words (${before?.message})`
  );
  const sameDay = await refusal(
    record(p, '2025-10-01', table([A, '90'], [B, '10']))
  );
  t.equal(
    sameDay?.reason,
    'PARTNER_SHARES_OUT_OF_ORDER',
    'the same day as the latest: refused too'
  );

  const notLatest = await refusal(
    withdrawPartnerShares(p, { change: july.actionId, ...owner })
  );
  t.equal(
    notLatest?.reason,
    'PARTNER_SHARES_NOT_LATEST',
    'an earlier change: refused'
  );
  t.ok(
    String(notLatest?.message).startsWith(
      'Changes are withdrawn latest first: the change from 2025-10-01 came after the change from 2025-07-01. Withdraw that first.'
    ),
    `the words (${notLatest?.message})`
  );
  const out = (await twice.run(p, 'withdrawPartnerShares', () =>
    withdrawPartnerShares(p, { change: october.actionId, ...owner })
  )) as Any;
  t.equal(out.changed, true, 'the latest withdrawn');
  const rows = (await p.db.getAllRaw('PartnerShare', {
    fields: ['party', 'withdrawn'],
    filters: { actionId: october.actionId },
  })) as Any[];
  t.deepEqual(
    rows.map((r) => Boolean(r.withdrawn)),
    [true],
    'its row stays, marked withdrawn'
  );
  const thirds = (await record(
    p,
    '2025-11-01',
    table([A, '33.34'], [B, '33.33'], [C, '33.33', 'limited'])
  )) as Any;
  t.deepEqual(
    thirds.partners.map((x: Any) => [x.party, x.profitPercent, x.partnerType]),
    [
      [A, '33.34%', 'general'],
      [B, '33.33%', 'general'],
      [C, '33.33%', 'limited'],
    ],
    'thirds: 33.34, 33.33, 33.33 (C limited)'
  );
  t.end();
});

test('the journal rule: rows on the partners’ accounts name a partner; a partner who left is paid out; guaranteed payments go to a partner of the day', async (t) => {
  // Partners now: A, B (from 2025-01-01, 50/50 from 07-01) and C from
  // 2025-11-01. B leaves from 2025-12-01 (last day 2025-11-30).
  await record(p, '2025-12-01', table([A, '50'], [C, '50', 'limited']));

  const ok = async (what: string, run: () => Promise<unknown>) => {
    const r = await refusal(run());
    t.equal(r, null, `${what}: posts${r ? ` (${r.message})` : ''}`);
  };
  await ok('A’s capital in on 2025-01-01', () =>
    entry(p, '2025-01-01', PARTNERS_CAPITAL, A, 50000, true)
  );
  await ok('A draws on 2025-06-30', () =>
    entry(p, '2025-06-30', PARTNERS_DRAWINGS, A, 25000)
  );
  await ok('a guaranteed payment for services to A', () =>
    entry(p, '2025-06-30', GUARANTEED_SERVICES, A, 20000)
  );
  await ok('B paid out on 2025-12-15, after leaving (Capital)', () =>
    entry(p, '2025-12-15', PARTNERS_CAPITAL, B, 3000)
  );
  await ok('B paid out on 2026-02-01, an instalment (Drawings)', () =>
    entry(p, '2026-02-01', PARTNERS_DRAWINGS, B, 3000)
  );
  // r115b (core-verify r78 S3-1, its W5/W6): a change is in force on its
  // own day: C's guaranteed payment on their first day posts; B's on the
  // day after their last day is refused (below).
  await ok('a guaranteed payment to C on their first day, 2025-11-01', () =>
    entry(p, '2025-11-01', GUARANTEED_SERVICES, C, 500)
  );
  await ok('B paid out on their last day, 2025-11-30 (Drawings)', () =>
    entry(p, '2025-11-30', PARTNERS_DRAWINGS, B, 500)
  );

  const refused: [string, () => Promise<unknown>, string, RegExp][] = [
    [
      'no partner on Drawings',
      () => entry(p, '2025-06-30', PARTNERS_DRAWINGS, undefined),
      'PARTNER_NOT_NAMED',
      /row 1 \(Partners' Drawings\): this row is on Partners' Drawings, so it needs the partner it belongs to\. Choose the partner on the row\./,
    ],
    [
      'no partner on a guaranteed payment',
      () => entry(p, '2025-06-30', GUARANTEED_CAPITAL, undefined),
      'PARTNER_NOT_NAMED',
      /this row is on a guaranteed-payments account, so it needs the partner/,
    ],
    [
      'C before their first day',
      () => entry(p, '2025-10-20', PARTNERS_CAPITAL, C, 1000, true),
      'NOT_A_PARTNER',
      /this row is on Partners' Capital, and Partner C \(synthetic\) isn't a partner by 2025-10-20 \(their first day is 2025-11-01\)\. Name a partner, or have the owner record Partner C \(synthetic\)'s share from that day first\./,
    ],
    [
      'D, never a partner',
      () => entry(p, '2025-12-15', PARTNERS_DRAWINGS, D),
      'NOT_A_PARTNER',
      /isn't a partner by 2025-12-15 \(no share is recorded for them\)/,
    ],
    [
      'a guaranteed payment to B after leaving',
      () => entry(p, '2025-12-15', GUARANTEED_SERVICES, B),
      'NOT_A_PARTNER_ON_DAY',
      // r115b (Product/UX as-built S3-1): never "record B's share
      // again" (B would share profit after leaving, P2's split by it).
      / row 1 \(Guaranteed Payments for Services\): Partner B \(synthetic\) left on 2025-11-30, so a guaranteed payment can't go to them\. A payment to a partner who has left, for their interest, goes on Partners' Capital or Partners' Drawings, naming them; your US preparer treats it under section 736\.$/,
    ],
    [
      'a guaranteed payment to B the day after their last day',
      () => entry(p, '2025-12-01', GUARANTEED_SERVICES, B),
      'NOT_A_PARTNER_ON_DAY',
      /Partner B \(synthetic\) left on 2025-11-30, so a guaranteed payment can't go to them\./,
    ],
    [
      'a guaranteed payment to C before their first day',
      () => entry(p, '2025-10-20', GUARANTEED_SERVICES, C),
      'NOT_A_PARTNER_ON_DAY',
      /a guaranteed payment goes to a partner of that day, and Partner C \(synthetic\) isn't one on 2025-10-20 \(partners that day: Partner A \(synthetic\), Partner B \(synthetic\)\)\. Name a partner of that day, or have the owner record Partner C \(synthetic\)'s share from that day first\./,
    ],
  ];
  for (const [what, run, reason, words] of refused) {
    const r = await refusal(run());
    t.equal(r?.reason, reason, `${what}: ${reason}`);
    t.ok(words.test(String(r?.message)), `${what}: the words (${r?.message})`);
  }
  t.end();
});

test('no partners recorded yet: a row on Partners’ Capital is refused, with its own code', async (t) => {
  const q = await company('partnership');
  // The accounts exist (the owner's first change made them elsewhere; here
  // made directly) but no partners are recorded.
  const { ensurePartnershipAccounts } = await import(
    'models/partnership/accounts'
  );
  await ensurePartnershipAccounts(q);
  const r = await refusal(
    entry(q, '2025-03-01', PARTNERS_CAPITAL, A, 1000, true)
  );
  t.equal(r?.reason, 'PARTNERS_NOT_RECORDED', 'PARTNERS_NOT_RECORDED');
  t.ok(
    /this row is on Partners' Capital, but no partners are recorded by 2025-03-01\. The owner records them first\./.test(
      String(r?.message)
    ),
    `the words (${r?.message})`
  );
  t.end();
});

test('a C corporation: rows on the partner accounts need no partner (the rule is a partnership’s only; core-verify r78 S3-2)', async (t) => {
  const c = await company('c-corp');
  const { ensurePartnershipAccounts } = await import(
    'models/partnership/accounts'
  );
  await ensurePartnershipAccounts(c);
  for (const [account, credit] of [
    [PARTNERS_CAPITAL, true],
    [PARTNERS_DRAWINGS, false],
    [GUARANTEED_SERVICES, false],
  ] as [string, boolean][]) {
    const r = await refusal(
      entry(c, '2025-03-01', account, undefined, 100, credit)
    );
    t.equal(
      r,
      null,
      `${account}, no party: posts${r ? ` (${r.message})` : ''}`
    );
  }
  t.end();
});

test('L-3: into or out of a partnership only while nothing is posted ("a new company"); a company with nothing posted changes', async (t) => {
  const out = await refusal(
    setOrganizationType(p, { value: 'c-corp', ...owner })
  );
  t.equal(out?.reason, 'NEW_COMPANY_FOR_PARTNERSHIP', 'out of it: refused');
  t.ok(
    String(out?.message).startsWith(
      'For tax, a partnership is a separate business: it files its own return (Form 1065), usually under its own EIN. The business that takes its place (C corporation) is a new one, and this company has posted entries, so it stays a partnership. Set up a new company for the new business'
    ),
    `the words (${out?.message})`
  );
  // r115b (Product/UX as-built S3-3): an S corporation is refused before
  // the election's day is asked for (no question that leads nowhere).
  const toS = await refusal(
    setOrganizationType(p, { value: 's-corp', ...owner })
  );
  t.equal(
    toS?.reason,
    'NEW_COMPANY_FOR_PARTNERSHIP',
    'to an S corporation: refused first, not S_ELECTION_FROM_NEEDED'
  );
  t.ok(
    String(toS?.message).includes(
      'takes its place (S corporation) is a new one'
    ),
    `the words (${toS?.message})`
  );
  // r115b (S4-3): the type's name mid-sentence in lower case.
  const toSole = await refusal(
    setOrganizationType(p, { value: 'sole-proprietor', ...owner })
  );
  t.ok(
    String(toSole?.message).includes(
      'takes its place (sole proprietor or single-member LLC) is a new one'
    ),
    `a sole proprietor, lower case (${toSole?.message})`
  );
  const same = (await setOrganizationType(p, {
    value: 'partnership',
    ...owner,
  })) as Any;
  t.equal(
    same.changed,
    false,
    'a partnership asking for partnership: nothing changed'
  );
  const c = await company('c-corp');
  await entry(c, '2025-02-01', 'Capital Stock', undefined, 1000, true);
  const into = await refusal(
    setOrganizationType(c, { value: 'partnership', ...owner })
  );
  t.equal(into?.reason, 'NEW_COMPANY_FOR_PARTNERSHIP', 'into it: refused');
  t.ok(
    /This company has posted entries, so it can't become one\. Set up a new company as a partnership and begin its books on the day the partnership starts; this company's books stay as they are for its own returns\. Nothing was changed\./.test(
      String(into?.message)
    ),
    `the words (${into?.message})`
  );
  const fresh = await company('c-corp');
  const changed = (await setOrganizationType(fresh, {
    value: 'partnership',
    ...owner,
  })) as Any;
  t.equal(
    changed.changed,
    true,
    'nothing posted: a C corporation becomes a partnership'
  );
  // r115b (core-verify r78 S3-3, the lead's (a)): from the books' start,
  // so the whole of the books is the partnership's.
  t.equal(
    changed.effectiveFrom,
    '2025-01-01',
    'from the books’ start (2025-01-01), not today'
  );
  t.equal(
    (await organizationTypeRequestWords(fresh, changed)).words,
    "Changed to a partnership or multi-member LLC from 2025-01-01, the day this company's books begin: nothing is posted yet, so all of its books are the partnership's. The owner records the partners from 2025-01-01, the partnership's first day.",
    'the words'
  );
  t.equal(
    await organizationTypeOn(fresh, '2025-01-02'),
    'partnership',
    'a partnership on 2025-01-02'
  );
  const early = (await record(
    fresh,
    '2025-01-01',
    table([A, '50'], [B, '50'])
  )) as Any;
  t.equal(early.changed, true, 'partners recorded from 2025-01-01');
  const backdated = await refusal(
    entry(fresh, '2025-01-02', PARTNERS_CAPITAL, undefined, 1000, true)
  );
  t.equal(
    backdated?.reason,
    'PARTNER_NOT_NAMED',
    'a back-dated row on Partners’ Capital needs its partner'
  );
  const named = await refusal(
    entry(fresh, '2025-01-02', PARTNERS_CAPITAL, A, 1000, true)
  );
  t.equal(named, null, 'and posts naming one');
  // Never before a change already in force: the history stays in date
  // order (a sole proprietor today, then a partnership: from today).
  const twice = await company('c-corp');
  const sole = (await setOrganizationType(twice, {
    value: 'sole-proprietor',
    ...owner,
  })) as Any;
  const then = (await setOrganizationType(twice, {
    value: 'partnership',
    ...owner,
  })) as Any;
  t.deepEqual(
    [then.changed, then.effectiveFrom],
    [true, sole.effectiveFrom],
    `after a change in force: from its day (${sole.effectiveFrom}), not before it`
  );
  t.equal(
    (await organizationTypeRequestWords(twice, then)).words,
    `Changed to a partnership or multi-member LLC from ${sole.effectiveFrom}: nothing is posted yet. The owner records the partners from ${sole.effectiveFrom}, the partnership's first day.`,
    'not the books’ start: the words don’t say it is'
  );
  const notYet = await refusal(
    record(c, '2025-03-01', table([A, '60'], [B, '40']))
  );
  t.equal(
    notYet?.reason,
    'NOT_A_PARTNERSHIP',
    'partners for a C corporation: refused'
  );
  t.ok(
    /^On 2025-03-01 this company is a C corporation; partners are recorded for a partnership only\. A company becomes a partnership while nothing is posted in it \(its type, in Settings\)\. Nothing was changed\.$/.test(
      String(notYet?.message)
    ),
    `the words (${notYet?.message})`
  );
  t.end();
});

test('the owner’s surface: GET and POST /api/approvals/settings; get_partners for the agent, with each partner’s book balances', async (t) => {
  const got = await settings(p, 'GET');
  t.equal(got.status, 200, 'GET 200');
  const view = got.payload.settings.partners;
  t.ok(view, 'partners in the settings read');
  t.ok(
    String(view.notes.accounts).startsWith(
      "All partners share one Partners' Capital account and one Partners' Drawings account. Each row names its partner, so the ledger by partner shows each partner's own balance (book figures)."
    ),
    'the shared accounts said (L-1, Product/UX S3-1)'
  );
  t.ok(
    /what the partnership pays a partner for work or for the use of their capital, whatever the profit/.test(
      view.notes.guaranteedPayments
    ),
    'guaranteed payments said (Product/UX Q2)'
  );
  t.equal(
    view.notes.split,
    "When the shares change during a year, Pacioli's year-end close splits the books' result by days. The Form 1065 preview splits the year at each change instead (an interim closing of the books, the default under the section 706 regulations), unless the owner records that the partners selected proration by days in writing for that year. Your US preparer checks which the return uses.",
    'the split said: the close by days, the Form 1065 preview an interim closing unless proration is recorded (#123; Product/UX words-p2 S3-4, shared with P2)'
  );
  t.equal(
    view.notes.split,
    SPLIT_METHOD_NOTE_MODELS,
    'one text: the close (P2) reads the same constant from models/'
  );
  // core r123 (words-r123, Product/UX OK): each change carries its partners
  // as "Partners today" has them, and who it ended, so the card words it.
  const g = 'general';
  const row = (party: string, partnerType: string, pct: string) => ({
    party,
    partnerType,
    profitPercent: pct,
    lossPercent: pct,
  });
  t.deepEqual(
    view.changes.map((c: Any) => [c.effectiveFrom, c.partners, c.left]),
    [
      [
        '2025-12-01',
        [row(A, g, '50%'), row(C, 'limited', '50%')],
        [{ party: B, lastDay: '2025-11-30' }],
      ],
      [
        '2025-11-01',
        [row(A, g, '33.34%'), row(B, g, '33.33%'), row(C, 'limited', '33.33%')],
        [],
      ],
      ['2025-07-01', [row(A, g, '50%'), row(B, g, '50%')], []],
      ['2025-01-01', [row(A, g, '60%'), row(B, g, '40%')], []],
    ],
    'each change: its partners and who it ended (core r123)'
  );
  t.equal(view.changes[0].withdrawable, true, 'the latest is withdrawable');
  t.ok(
    view.changes.slice(1).every((c: Any) => c.withdrawable === false),
    'no other'
  );

  const post = await settings(p, 'POST', {
    partnerShares: {
      date: '2026-01-01',
      partners: [
        { party: A, profitPercent: '60', partnerType: 'general' },
        {
          party: C,
          profitPercent: '40',
          lossPercent: '30',
          partnerType: 'limited',
        },
      ],
    },
  });
  t.deepEqual(
    [
      post.status,
      JSON.stringify(post.payload).includes('PARTNER_SHARES_NOT_100'),
    ],
    [422, true],
    'losses at 90%: 422, PARTNER_SHARES_NOT_100'
  );
  const posted = await settings(p, 'POST', {
    partnerShares: {
      date: '2026-01-01',
      partners: [
        { party: A, profitPercent: '60', partnerType: 'general' },
        { party: C, profitPercent: '40', partnerType: 'limited' },
      ],
    },
  });
  t.equal(posted.status, 200, 'POST 200');
  t.equal(posted.payload.partnerSharesRequest.changed, true, 'recorded');
  t.ok(posted.payload.actionId, 'an approver action recorded');

  const read = (await invokeAgentTool(p, 'get_partners', {
    asOf: '2026-02-15',
  })) as Any;
  const result = read.result ?? read;
  t.deepEqual(
    result.partners.map((x: Any) => [x.party, x.profitPercent, x.since]),
    [
      [A, '60%', '2025-01-01'],
      [C, '40%', '2025-11-01'],
    ],
    'the partners on 2026-02-15, each since their first day in a run'
  );
  t.deepEqual(
    result.left.map((x: Any) => [x.party, x.lastDay]),
    [[B, '2025-11-30']],
    'B left, last day 2025-11-30'
  );
  t.equal(
    result.balancesOn,
    '2026-02-15',
    'the balances say their day (r115b, Product/UX S4-2)'
  );
  const bal = Object.fromEntries(
    result.balances.map((b: Any) => [b.party, [b.capital, b.drawings]])
  );
  t.deepEqual(
    [bal[A], bal[B]],
    [
      ['50000.00', '25000.00'],
      ['-3000.00', '3500.00'],
    ],
    'book balances by partner: A in 50,000 and drew 25,000; B paid out 3,000 (capital) + 500 on their last day + 3,000 (drawings)'
  );

  const c = await company('c-corp');
  const notOne = await refusal(
    invokeAgentTool(c, 'get_partners', {}) as Promise<unknown>
  );
  t.equal(
    notOne?.reason,
    'PARTNERS_NOT_A_PARTNERSHIP',
    'a C corporation: PARTNERS_NOT_A_PARTNERSHIP'
  );
  t.end();
});

test('a Closing Entry: a guaranteed-payments line may name a partner who left during the year (it is no payment; P2 closes guaranteed payments per partner), never someone not yet a partner (core r115c)', async (t) => {
  t.equal(CLOSING_ENTRY_TYPE, 'Closing Entry', 'the entry type the rule reads');
  const g = await company('partnership');
  await record(g, '2025-01-01', table([A, '40'], [B, '40'], [C, '20']));
  await record(g, '2025-07-01', table([A, '50'], [B, '50']));
  await entry(g, '2025-03-15', GUARANTEED_SERVICES, C, 2000);
  const closing = (party: string, entryType = CLOSING_ENTRY_TYPE) =>
    g.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType,
      date: parseCalendarDate('2025-12-31'),
      accounts: [
        { account: GUARANTEED_SERVICES, credit: g.pesa(2000), party },
        { account: PARTNERS_CAPITAL, debit: g.pesa(2000), party: A },
      ],
    } as DocValueMap);
  const left = await refusal(validateJournalParties(closing(C)));
  t.equal(
    left,
    null,
    `C, who left on 2025-06-30, on the 12-31 closing line: passes${
      left ? ` (${left.message})` : ''
    }`
  );
  const never = await refusal(validateJournalParties(closing(D)));
  t.equal(never?.reason, 'NOT_A_PARTNER', 'D, never a partner: refused');
  const paid = await refusal(
    validateJournalParties(closing(C, 'Journal Entry'))
  );
  t.equal(
    paid?.reason,
    'NOT_A_PARTNER_ON_DAY',
    'the same line in a journal entry (a payment): refused'
  );
  t.end();
});

test('a partner who leaves and rejoins: the leaver’s words between, a guaranteed payment again after (core-verify r79 S3-1)', async (t) => {
  const g = await company('partnership');
  await record(g, '2025-01-01', table([A, '50'], [B, '50']));
  await record(g, '2025-04-01', table([A, '100']));
  await record(g, '2025-07-01', table([A, '50'], [B, '50']));
  const between = await refusal(
    entry(g, '2025-05-15', GUARANTEED_SERVICES, B, 100)
  );
  t.ok(
    / Partner B \(synthetic\) left on 2025-03-31, so a guaranteed payment can't go to them\./.test(
      String(between?.message)
    ),
    `between: the leaver's words (${between?.message})`
  );
  const back = await refusal(
    entry(g, '2025-07-15', GUARANTEED_SERVICES, B, 100)
  );
  t.equal(back, null, 'back from 2025-07-01: posts');
  t.end();
});

test('the rounding hint: at most 0.01 per partner, either way (core-verify r79 S4)', async (t) => {
  const g = await company('partnership');
  const words = async (partners: Any[]) =>
    String((await refusal(record(g, '2025-01-01', partners)))?.message);
  const under = await words(table([A, '49.99'], [B, '49.99']));
  t.ok(
    under.endsWith(
      'With two decimals, round one share up, such as 33.34%, 33.33% and 33.33%. Nothing was changed.'
    ),
    `0.02 short with two partners: round one up (${under})`
  );
  const past = await words(table([A, '49.99'], [B, '49.98']));
  t.ok(
    past.endsWith('adding up to 100%. Nothing was changed.'),
    `0.03 short with two: no hint (${past})`
  );
  const over = await words(table([A, '33.34'], [B, '33.34'], [C, '33.34']));
  t.ok(
    over.endsWith(
      'With two decimals, round only one share up, such as 33.34%, 33.33% and 33.33%. Nothing was changed.'
    ),
    `100.02%: round only one up (${over})`
  );
  t.end();
});

test('a fiscal year that starts after today: into a partnership from today, not held, no books’-start words (core-verify r79 S3-2)', async (t) => {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Partners Sample future year (synthetic)',
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType: 'c-corp',
    fiscalYearStart: '2099-01-01',
    fiscalYearEnd: '2099-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  const today = await companyToday(fyo);
  const r = (await setOrganizationType(fyo, {
    value: 'partnership',
    ...owner,
  })) as Any;
  t.deepEqual(
    [r.changed, r.effectiveFrom, r.held],
    [true, today, false],
    `from today (${today}), not held`
  );
  t.equal(
    (await organizationTypeRequestWords(fyo, r)).words,
    `Changed to a partnership or multi-member LLC from ${today}: nothing is posted yet. The owner records the partners from ${today}, the partnership's first day.`,
    'no books’-start words'
  );
  t.end();
});

test('360: it can be confirmed with a passkey', (t) => {
  twice.all(t, ['withdrawPartnerShares']);
  t.end();
});

test('teardown', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
