/**
 * Pacioli (#113 C1, core r139; plan-113 row C1, the lead's L-1 and L-5;
 * words: team/core-dev/words-c1.md with Product/UX's notes): a Vietnamese
 * cooperative, a preview on TT133's chart.
 *
 * - The type is offered at setup as "Cooperative (preview)"; TT133's chart;
 *   nothing of the cooperative's is made at setup.
 * - The owner records the charter's rules from a day: the Law's floors
 *   (Art. 84, Art. 86) and the funds' 100% are refused in words; one change
 *   a day; the latest withdrawn. Each fund's account is made beside 418.
 * - The owner admits members, changes their kind, records leaving and
 *   withdraws a member's latest change. The members' accounts are made
 *   beside 4111 and 3388 with the first member, even when 4111 has
 *   postings (it is never made a group).
 * - A row on members' capital names a member who holds capital that day.
 * Synthetic companies and parties only (rule 9). Run at HCM, LA and UTC.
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
  offeredOrganizationTypes,
  organizationTypeDef,
} from 'models/organizationType';
import { loadClassification } from 'models/statements/classification';
import {
  charterChanges,
  charterOn,
  COOPERATIVE_PREVIEW_NOTE,
  NO_MEMBERS_NOTE,
} from 'models/cooperative/cooperative';
import { memberBusiness } from 'models/cooperative/memberTransaction';
import { handleApprovalsRequest } from '../approverHttp';
import { toAgentToolError } from '../errors';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  contentHashOf,
  postingContent,
  postingContentHash,
} from 'models/posting/postingContent';
import {
  cooperativeView,
  recordCooperativeMember,
  setCooperativeCharter,
  withdrawCooperativeCharter,
  withdrawCooperativeMember,
} from '../cooperative';
import { firstOfEach } from './triedTwice360';

const twice = firstOfEach();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-cooperative-113';
/** postingContentHash of the unmarked invoice below, at master 3ceaeff9. */
const UNMARKED_HASH_AT_MASTER =
  'ccc4a11d56270ac3839890f32d19f118d06a5f8b9019d5b4c71e737bd5df4615';
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const A = 'Thành viên A (synthetic)';
const B = 'Thành viên B (synthetic)';
const C = 'Thành viên C (synthetic)';
const D = 'Thành viên D (synthetic)';
const owner = {
  approverId: 'Chủ nhiệm HTX Mẫu (synthetic)',
  approverKind: 'human' as const,
  reason: 'Đại hội thành viên (synthetic)',
};
const opened: Fyo[] = [];

async function company(
  organizationType: string,
  country = 'Vietnam',
  gated = false
): Promise<Fyo> {
  const fyo = gated
    ? getTestFyo({ postingGate: approvalsPostingGate })
    : getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `HTX Mẫu ${organizationType} (synthetic)`,
    bankName: 'NH Mẫu',
    country,
    organizationType,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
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
      reason: (e as Any).reason ?? (tool.details as Any)?.reason ?? null,
      message: String((e as Error).message),
    };
  }
}

const FUNDS = [
  {
    name: 'Quỹ đầu tư phát triển',
    fromMembersPercent: '20',
    fromOthersPercent: '10',
    indivisible: true,
  },
  {
    name: 'Quỹ dự phòng tài chính',
    fromMembersPercent: '5',
    fromOthersPercent: '5',
  },
];

const rules = (over: Any = {}) => ({
  kind: 'cooperative',
  funds: FUNDS,
  useSharePercent: '60',
  externalBasis: 'capital',
  useMeasure: 'sales',
  minInternalPercent: '50',
  ...over,
});

const charter = (fyo: Fyo, date: string, over: Any = {}) =>
  setCooperativeCharter(fyo, { date, ...rules(over), ...owner });

const member = (
  fyo: Fyo,
  action: 'admit' | 'change' | 'leave',
  party: string,
  date: string,
  kind?: string
) =>
  recordCooperativeMember(fyo, {
    action,
    party,
    date,
    ...(kind ? { kind } : {}),
    ...owner,
  });

const byCode = async (fyo: Fyo, code: string) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name', 'parentAccount', 'isGroup', 'rootType'],
      filters: { accountNumber: code },
    })) as Any[]
  )[0] ?? null;

async function bankOf(fyo: Fyo): Promise<string> {
  const [bank] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  return bank.name;
}

/** Cr `account` (party) / Dr the bank: capital paid in. */
async function capitalIn(
  fyo: Fyo,
  day: string,
  account: string,
  party?: string
) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts: [
      { account, credit: fyo.pesa(1000000), ...(party ? { party } : {}) },
      { account: await bankOf(fyo), debit: fyo.pesa(1000000) },
    ],
  } as DocValueMap);
  await je.sync();
  await je.submit();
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

let co: Fyo;

test('the type: offered in Vietnam as a preview, on TT133’s chart; nothing of the cooperative’s at setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const def = organizationTypeDef('cooperative');
  t.deepEqual(
    [def?.label, def?.chart, def?.issue, def?.sharesChart, def?.hiddenChart],
    ['Cooperative (preview)', 'vn', null, true, undefined],
    'a preview on TT133’s chart, shared and not hidden'
  );
  t.ok(
    offeredOrganizationTypes('vn').some(
      (x: Any) => x.value === 'cooperative' && !x.issue
    ),
    'offered at setup'
  );
  co = await company('cooperative');
  const stored = (await co.db.getSingleValues({
    fieldname: 'organizationType',
    parent: 'AccountingSettings',
  })) as { value: unknown }[];
  t.equal(stored[0]?.value, 'cooperative', 'stored as a cooperative');
  t.ok(await byCode(co, '4111'), 'TT133’s chart');
  for (const code of ['4111-01', '3388-01', '418-01'])
    t.notOk(await byCode(co, code), `no ${code} at setup`);
  const got = await settings(co, 'GET');
  t.equal(got.status, 200);
  t.deepEqual(
    [
      got.payload.settings.cooperative.notes,
      got.payload.settings.cooperative.charter,
      got.payload.settings.cooperative.members.members,
    ],
    [
      { preview: COOPERATIVE_PREVIEW_NOTE, noMembers: NO_MEMBERS_NOTE },
      { inForce: null, changes: [] },
      [],
    ],
    'GET settings: the preview note, no charter, no members (the empty card’s line)'
  );
  t.end();
});

test('the charter: the Law’s floors and 100% refused in words; one change a day; the funds’ accounts beside 418', async (t) => {
  const cases: [string, Any, string, string][] = [
    [
      'use below 51%',
      { useSharePercent: '50.5' },
      'CHARTER_USE_SHARE_LOW',
      'At least 51% of income from members, after the funds, is paid out by use (Law on Cooperatives 2023, Art. 86). 50.5% is below that. Nothing was saved.',
    ],
    [
      'indivisible below 5% for a cooperative',
      {
        funds: [{ ...FUNDS[0], fromOthersPercent: '4.99' }, FUNDS[1]],
      },
      'CHARTER_INDIVISIBLE_LOW',
      'The indivisible funds take at least 5% of income from others for a cooperative (Law on Cooperatives 2023, Art. 84). 4.99% is below that. Nothing was saved.',
    ],
    [
      'indivisible below 10% for a union',
      { kind: 'union', funds: [{ ...FUNDS[0], fromOthersPercent: '9' }] },
      'CHARTER_INDIVISIBLE_LOW',
      'The indivisible funds take at least 10% of income from others for a union of cooperatives (Law on Cooperatives 2023, Art. 84). 9% is below that. Nothing was saved.',
    ],
    [
      'no indivisible fund',
      { funds: [FUNDS[1]] },
      'CHARTER_INDIVISIBLE_LOW',
      'The indivisible funds take at least 5% of income from others for a cooperative (Law on Cooperatives 2023, Art. 84). 0% is below that. Nothing was saved.',
    ],
    [
      'funds over 100% from members',
      {
        funds: [
          { ...FUNDS[0], fromMembersPercent: '60' },
          { ...FUNDS[1], fromMembersPercent: '40.01' },
        ],
      },
      'CHARTER_FUNDS_OVER',
      'The funds take 100.01% of income from members; together they can take at most 100%. Nothing was saved.',
    ],
    [
      'funds over 100% from others',
      {
        funds: [
          { ...FUNDS[0], fromOthersPercent: '90' },
          { ...FUNDS[1], fromOthersPercent: '11' },
        ],
      },
      'CHARTER_FUNDS_OVER',
      'The funds take 101% of income from others; together they can take at most 100%. Nothing was saved.',
    ],
    [
      'a fund named twice',
      { funds: [FUNDS[0], FUNDS[0]] },
      'CHARTER_FUND_TWICE',
      'The fund Quỹ đầu tư phát triển is named twice: give each fund once. Nothing was saved.',
    ],
    [
      'a share with three decimals',
      { useSharePercent: '60.125' },
      'CHARTER_PERCENT_INVALID',
      'A share is a percentage from 0 to 100, with at most two decimals (such as 5 or 12.5). Nothing was saved.',
    ],
  ];
  for (const [what, over, reason, words] of cases) {
    const r = await refusal(charter(co, '2026-01-01', over));
    t.deepEqual([r?.reason, r?.message], [reason, words], what);
  }
  t.notOk(await byCode(co, '418-01'), 'a refusal makes no account');
  t.equal(
    (await co.db.getAllRaw(ModelNameEnum.CooperativeCharter, {})).length,
    0,
    'nor a row'
  );

  const first = await charter(co, '2026-01-01');
  t.equal(
    first.words,
    'Recorded. From 2026-01-01: Kind, Funds, Share paid out by use, Income from others is paid out, Use is measured by and Lowest share of business with members, decided by Chủ nhiệm HTX Mẫu (synthetic). Made the account 418-01 - Quỹ đầu tư phát triển for the fund Quỹ đầu tư phát triển. Made the account 418-02 - Quỹ dự phòng tài chính for the fund Quỹ dự phòng tài chính.',
    'the change line, then the accounts made'
  );
  const f1 = await byCode(co, '418-01');
  const a418 = await byCode(co, '418');
  t.deepEqual(
    [f1?.parentAccount, f1?.rootType, a418?.isGroup],
    [a418?.parentAccount, 'Equity', 0],
    '418-01 sits beside 418, which stays a leaf'
  );
  t.deepEqual(
    first.charter?.funds.map((f) => [
      f.name,
      f.fromMembersPercent,
      f.fromOthersPercent,
      f.indivisible,
      f.account,
    ]),
    [
      [
        'Quỹ đầu tư phát triển',
        '20%',
        '10%',
        true,
        '418-01 - Quỹ đầu tư phát triển',
      ],
      [
        'Quỹ dự phòng tài chính',
        '5%',
        '5%',
        false,
        '418-02 - Quỹ dự phòng tài chính',
      ],
    ],
    'each fund with its account'
  );

  const same = await charter(co, '2026-07-01');
  t.deepEqual(
    [same.changed, same.actionId, same.words],
    [
      false,
      null,
      "Nothing changed: the charter's rules from 2026-01-01 are the same.",
    ],
    'the same rules again: nothing recorded'
  );
  const second = await charter(co, '2026-07-01', { useSharePercent: '70' });
  t.equal(
    second.words,
    'Recorded. From 2026-07-01: Share paid out by use, decided by Chủ nhiệm HTX Mẫu (synthetic).',
    'a later change names only what changed; no account made again'
  );
  t.notOk(await byCode(co, '418-03'), 'no third fund account');

  const takenLatest = await refusal(
    charter(co, '2026-07-01', { useSharePercent: '80' })
  );
  t.deepEqual(
    [takenLatest?.reason, takenLatest?.message],
    [
      'CHARTER_DATE_TAKEN',
      'The charter already has rules taking effect from 2026-07-01. Give a different date, or withdraw that change first. Nothing was saved.',
    ],
    'the latest day taken: withdrawing it is offered'
  );
  const takenEarlier = await refusal(
    charter(co, '2026-01-01', { useSharePercent: '80' })
  );
  t.equal(
    takenEarlier?.message,
    'The charter already has rules taking effect from 2026-01-01. Give a different date. Nothing was saved.',
    'an earlier day taken: no withdrawal offered (only the latest can be; Product/UX S4)'
  );

  const notLatest = await refusal(
    withdrawCooperativeCharter(co, { change: first.actionId!, ...owner })
  );
  t.equal(
    notLatest?.reason,
    'CHARTER_NOT_LATEST',
    'only the latest is withdrawn'
  );
  const w = await twice.run(co, 'withdrawCooperativeCharter', () =>
    withdrawCooperativeCharter(co, { change: second.actionId!, ...owner })
  );
  t.equal(
    w.words,
    'The change from 2026-07-01 was withdrawn; the rules from 2026-01-01 apply.',
    'the withdrawn line'
  );
  const again = await withdrawCooperativeCharter(co, {
    change: second.actionId!,
    ...owner,
  });
  t.deepEqual(
    [again.changed, again.actionId],
    [false, null],
    'withdrawn twice: nothing'
  );
  const view = (await settings(co, 'GET')).payload.settings.cooperative.charter;
  t.deepEqual(
    [
      view.inForce.effectiveFrom,
      view.inForce.useSharePercent,
      view.changes.length,
      view.changes[0].withdrawable,
    ],
    ['2026-01-01', '60%', 1, true],
    'GET: the rules from 2026-01-01 in force again'
  );
  t.end();
});

test('NOT_A_COOPERATIVE: another Vietnamese type, and a US company, in words with a step', async (t) => {
  const vn = await company('tt133');
  const r = await refusal(charter(vn, '2026-01-01'));
  t.deepEqual(
    [r?.reason, r?.message],
    [
      'NOT_A_COOPERATIVE',
      "HTX Mẫu tt133 (synthetic) isn't set up as a cooperative, so it has no charter or members. To keep a cooperative's books, change its organization type to Cooperative in Settings.",
    ],
    'Vietnam: change the type'
  );
  const m = await refusal(member(vn, 'admit', A, '2026-01-01', 'official'));
  t.equal(m?.reason, 'NOT_A_COOPERATIVE', 'members too');
  t.notOk(
    (await settings(vn, 'GET')).payload.settings.cooperative,
    'no cooperative card for another type'
  );
  const us = await company('c-corp', 'United States');
  const u = await refusal(charter(us, '2026-01-01'));
  t.equal(
    u?.message,
    "HTX Mẫu c-corp (synthetic) isn't set up as a cooperative, so it has no charter or members. Pacioli keeps a cooperative's books only for a company in Vietnam: to keep them, set up a new company in Vietnam with Cooperative as its type.",
    'the US: how to start one'
  );
  t.end();
});

test('members: admitted, kinds changed, leaving recorded, the latest withdrawn; accounts with the first member', async (t) => {
  const first = await member(co, 'admit', A, '2026-01-01', 'official');
  t.equal(
    first.words,
    "Recorded. Thành viên A (synthetic): official member since 2026-01-01. Made the account 4111-01 - Vốn góp của thành viên for members' capital. Made the account 3388-01 - Phải trả thành viên for amounts payable to members.",
    'the card line, then the accounts made'
  );
  const cap = await byCode(co, '4111-01');
  const pay = await byCode(co, '3388-01');
  const [a4111, a3388] = [await byCode(co, '4111'), await byCode(co, '3388')];
  t.deepEqual(
    [
      cap?.parentAccount,
      cap?.rootType,
      a4111?.isGroup,
      pay?.parentAccount,
      pay?.rootType,
      a3388?.isGroup,
    ],
    [a4111?.parentAccount, 'Equity', 0, a3388?.parentAccount, 'Liability', 0],
    'beside 4111 and 3388, which stay leaves'
  );
  const cls = await loadClassification(co);
  const line = (name: string) => {
    const c: Any = cls.accounts.get(name);
    return [c?.equity?.component, c?.equity?.movement, c?.cashFlow?.line];
  };
  t.deepEqual(
    line(cap.name),
    line(a4111.name),
    '4111-01 reads as 4111 in the statements (by number)'
  );
  const second = await member(co, 'admit', B, '2026-02-01', 'associate');
  t.notOk(second.words.includes('Made the account'), 'made once');

  const cases: [string, Promise<unknown>, string, string][] = [
    [
      'admitted twice',
      member(co, 'admit', A, '2026-03-01', 'official'),
      'MEMBER_ALREADY',
      'Thành viên A (synthetic) is already a member: official member since 2026-01-01. To change their kind, use Change kind. Nothing was saved.',
    ],
    [
      'a change not later',
      member(co, 'change', B, '2026-02-01', 'associate-capital'),
      'MEMBER_DATES_ORDER',
      "Thành viên B (synthetic)'s latest change is from 2026-02-01; a new one must be later. To correct the latest, withdraw it first. Nothing was saved.",
    ],
    [
      'a change for a non-member',
      member(co, 'change', C, '2026-03-01', 'official'),
      'MEMBER_NOT_ADMITTED',
      "Thành viên C (synthetic) isn't a member, so there's nothing to change. Admit them first. Nothing was saved.",
    ],
    [
      'leaving for a non-member',
      member(co, 'leave', C, '2026-03-01'),
      'MEMBER_NOT_ADMITTED',
      "Thành viên C (synthetic) isn't a member, so there's nothing to record leaving. Admit them first. Nothing was saved.",
    ],
  ];
  for (const [what, p, reason, words] of cases) {
    const r = await refusal(p);
    t.deepEqual([r?.reason, r?.message], [reason, words], what);
  }
  const unknown = await refusal(
    member(co, 'admit', 'Nobody (synthetic)', '2026-03-01', 'official')
  );
  t.ok(
    /is not a party in this company/.test(unknown?.message ?? ''),
    'an unknown party'
  );

  const same = await member(co, 'change', B, '2026-03-01', 'associate');
  t.deepEqual(
    [same.changed, same.actionId],
    [false, null],
    'the same kind: nothing'
  );
  const changed = await member(
    co,
    'change',
    B,
    '2026-03-01',
    'associate-capital'
  );
  t.equal(
    changed.words,
    'Recorded. Thành viên B (synthetic): associate member with capital since 2026-03-01.',
    'a change of kind is a new row from its day'
  );
  const left = await member(co, 'leave', B, '2026-06-30');
  t.equal(
    left.words,
    'Recorded. Thành viên B (synthetic): left on 2026-06-30.'
  );
  await member(co, 'admit', C, '2026-04-01', 'official');
  const view = (await settings(co, 'GET')).payload.settings.cooperative.members;
  t.deepEqual(
    view.members.map((m: Any) => m.words),
    [
      'Thành viên A (synthetic): official member since 2026-01-01',
      'Thành viên C (synthetic): official member since 2026-04-01',
    ],
    'the members today'
  );
  t.deepEqual(
    view.left.map((m: Any) => m.words),
    ['Thành viên B (synthetic): left on 2026-06-30'],
    'who left'
  );
  const b = view.changes.filter((c: Any) => c.party === B);
  t.deepEqual(
    b.map((c: Any) => [c.kind, c.effectiveFrom, c.withdrawable]),
    [
      ['left', '2026-06-30', true],
      ['associate-capital', '2026-03-01', false],
      ['associate', '2026-02-01', false],
    ],
    'B’s changes, latest first; only the latest withdrawable'
  );
  const notLatest = await refusal(
    withdrawCooperativeMember(co, { change: changed.actionId!, ...owner })
  );
  t.deepEqual(
    [notLatest?.reason, notLatest?.message],
    [
      'MEMBER_CHANGE_NOT_LATEST',
      "Only Thành viên B (synthetic)'s latest change can be withdrawn: the change from 2026-06-30 came after the one from 2026-03-01. Withdraw that first. Nothing was saved.",
    ],
    'a member’s latest first'
  );
  const w = await twice.run(co, 'withdrawCooperativeMember', () =>
    withdrawCooperativeMember(co, { change: left.actionId!, ...owner })
  );
  t.equal(
    w.words,
    "Withdrew Thành viên B (synthetic)'s change from 2026-06-30 (leaving). The row stays in the history, marked withdrawn.",
    'the leaving withdrawn'
  );
  const again = await member(co, 'leave', B, '2026-06-30');
  t.ok(again.changed, 'and recorded again');
  t.end();
});

test('a members’ capital row names a member who holds capital that day (Product/UX S4 ways out)', async (t) => {
  const cap = (await byCode(co, '4111-01')).name;
  const words = (party: string, day: string, why: string, way: string) =>
    `${'X'}: A members' capital row must name a member who holds capital on ${day}. ${party} isn't one: ${why}. ${way} Nothing was saved.`;
  const msg = async (day: string, party?: string) => {
    const r = await refusal(capitalIn(co, day, cap, party));
    return (
      r && {
        reason: r.reason,
        message: r.message.replace(/^.*? row \d+ \([^)]*\): /, 'X: '),
      }
    );
  };
  t.equal(await msg('2026-01-15', A), null, 'an official member');
  t.equal(await msg('2026-03-15', B), null, 'an associate member with capital');
  t.equal(
    await msg('2026-06-30', B),
    null,
    'on their leaving day: their capital is settled then'
  );
  t.deepEqual(
    await msg('2026-07-01', B),
    {
      reason: 'MEMBER_CAPITAL_PARTY',
      message: `X: ${B} left the cooperative on 2026-06-30, so no new members' capital can be recorded for them on 2026-07-01. After leaving, their capital can only be returned: what they held on 2026-06-30, less what has been returned since. If they have rejoined, record that on the Members page, under Lists, from 2026-07-01 or earlier first. Nothing was saved.`,
    },
    'new capital after leaving (task r113 W1)'
  );
  t.deepEqual(
    await msg('2026-02-15', B),
    {
      reason: 'MEMBER_CAPITAL_PARTY',
      message: words(
        B,
        '2026-02-15',
        'an associate member without capital',
        `Change ${B}'s kind to associate member with capital, from 2026-02-15 or earlier, first.`
      ),
    },
    'an associate member without capital: Change kind'
  );
  t.deepEqual(
    await msg('2026-03-15', C),
    {
      reason: 'MEMBER_CAPITAL_PARTY',
      message: words(
        C,
        '2026-03-15',
        'not a member',
        `Record ${C} as an official member, or an associate member with capital, from 2026-03-15 or earlier on the Members page, under Lists, first.`
      ),
    },
    'before being admitted'
  );
  t.deepEqual(
    await msg('2026-03-15', D),
    {
      reason: 'MEMBER_CAPITAL_PARTY',
      message: words(
        D,
        '2026-03-15',
        'not a member',
        `Record ${D} as an official member, or an associate member with capital, from 2026-03-15 or earlier on the Members page, under Lists, first.`
      ),
    },
    'never a member'
  );
  const none = await msg('2026-03-15');
  t.equal(
    none?.message,
    "X: A members' capital row must name a member who holds capital on 2026-03-15. Choose the member on the row. Nothing was saved.",
    'no party'
  );
  const a4111 = (await byCode(co, '4111')).name;
  t.equal(
    await refusal(capitalIn(co, '2026-03-15', a4111)),
    null,
    '4111 itself keeps the usual rule (no party needed)'
  );
  t.end();
});

test("core r141 (r111 S3-1): the register never changes under posted members' capital rows", async (t) => {
  // Posted so far: A 2026-01-15; B 2026-03-15 and 2026-06-30 (B left on
  // 2026-06-30). A is official since 2026-01-01, C since 2026-04-01.
  const aRow = (
    (await co.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['referenceName'],
      filters: { party: A, account: (await byCode(co, '4111-01')).name },
    })) as { referenceName: string }[]
  )[0].referenceName;
  const leave = await refusal(member(co, 'leave', A, '2026-01-10'));
  t.deepEqual(
    [leave?.reason, leave?.message],
    [
      'MEMBER_CHANGE_UNDER_CAPITAL',
      `Posted members' capital rows name ${A} on 2026-01-15 (${aRow}). Recording 2026-01-10 as their last day would leave them naming someone who didn't hold capital on their dates. Give a date on or after 2026-01-15, or, if those entries were wrong, ask your agent to reverse them first. Nothing was saved.`,
    ],
    'a last day before a posted row (words-c1f G1)'
  );
  const toAssociate = await refusal(
    member(co, 'change', A, '2026-01-15', 'associate')
  );
  t.ok(
    /^Posted members' capital rows name .*\. Changing their kind to associate member without capital from 2026-01-15 would leave them .*\. Give a date after 2026-01-15, or, if those entries were wrong, ask your agent to reverse them first\. Nothing was saved\.$/.test(
      toAssociate?.message ?? ''
    ),
    `a change of kind on a posted row's day: ${toAssociate?.message}`
  );
  const cIn = await capitalIn(
    co,
    '2026-04-15',
    (
      await byCode(co, '4111-01')
    ).name,
    C
  );
  const cAdmit = (
    (await settings(co, 'GET')).payload.settings.cooperative.members
      .changes as Any[]
  ).find((c) => c.party === C).change;
  const wd = await refusal(
    withdrawCooperativeMember(co, { change: cAdmit, ...owner })
  );
  t.deepEqual(
    [wd?.reason, wd?.message],
    [
      'MEMBER_CHANGE_UNDER_CAPITAL',
      `Posted members' capital rows name ${C} on 2026-04-15 (${cIn.name}). Withdrawing their change from 2026-04-01 would leave them naming someone who didn't hold capital on their dates. If that change was wrong, ask your agent to reverse those entries first; then withdraw it, record the right change, and have the entries drafted again. Nothing was saved.`,
    ],
    'withdrawing an admission the rows depend on'
  );
  await cIn.cancel();
  const after = await withdrawCooperativeMember(co, {
    change: cAdmit,
    ...owner,
  });
  t.ok(
    after.changed,
    'once the entry is reversed (cancelled), the withdrawal goes ahead'
  );
  const ok = await member(co, 'change', A, '2026-01-16', 'associate-capital');
  t.ok(ok.changed, 'a kind that holds capital is never refused');
  // words-c1f Q1: changing to associate without capital while holding some
  // is not refused (the Law's question), but says so, and so does the card.
  const toAssoc = await member(co, 'change', A, '2026-01-17', 'associate');
  t.equal(
    toAssoc.words,
    `Recorded. ${A}: associate member without capital since 2026-01-17. ${A} holds 1000000.00 of members' capital on 2026-01-17. Whether it must be returned first is a question for your accountant.`,
    "Change kind's confirmation names the capital still held"
  );
  const card = (await cooperativeView(co, '2026-01-18')).members.members;
  t.deepEqual(
    card.map((m) => [m.party, m.capitalNote]),
    [
      [
        A,
        `${A} still holds 1000000.00 of members' capital, though an associate member without capital since 2026-01-17.`,
      ],
    ],
    'the card says so while the balance is not 0 (members with capital, or none held, get null)'
  );
  const leaveOk = await member(co, 'leave', A, '2026-01-20');
  t.ok(leaveOk.changed, 'a last day on or after the rows is fine');
  // Q1's edges on D: an associate without capital who later pays capital
  // in, then has it all paid back.
  await member(co, 'admit', D, '2026-02-01', 'associate');
  await member(co, 'change', D, '2026-03-01', 'official');
  const cap = (await byCode(co, '4111-01')).name;
  await capitalIn(co, '2026-03-05', cap, D);
  const noteOf = async (day: string) =>
    (await cooperativeView(co, day)).members.members.find((m) => m.party === D)
      ?.capitalNote;
  t.deepEqual(
    [await noteOf('2026-02-15'), await noteOf('2026-03-07')],
    [null, null],
    'no note before the capital was paid in, nor while D holds capital as an official member'
  );
  const out = co.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate('2026-03-06'),
    accounts: [
      { account: cap, debit: co.pesa(1000000), party: D },
      { account: await bankOf(co), credit: co.pesa(1000000) },
    ],
  } as DocValueMap);
  await out.sync();
  await out.submit();
  const dAssoc = await member(co, 'change', D, '2026-03-10', 'associate');
  t.deepEqual(
    [dAssoc.words, await noteOf('2026-03-12')],
    [
      `Recorded. ${D}: associate member without capital since 2026-03-10.`,
      null,
    ],
    'capital paid back in full (the debit counts): no note on the change, none on the card'
  );
  t.end();
});

test('core r141 (r111 S4-1): the Law’s floors at their edges; a charter is in force on its own day', async (t) => {
  const fyo = await company('cooperative');
  const at = (date: string, over: Any) => refusal(charter(fyo, date, over));
  t.deepEqual(
    [
      await at('2026-01-01', { useSharePercent: '51' }),
      (await at('2026-01-02', { useSharePercent: '50.99' }))?.reason,
    ],
    [null, 'CHARTER_USE_SHARE_LOW'],
    '51% by use is accepted; 50.99% is not'
  );
  t.deepEqual(
    [
      await at('2026-01-03', {
        funds: [{ ...FUNDS[0], fromOthersPercent: '5' }],
      }),
      await at('2026-01-04', {
        kind: 'union',
        funds: [{ ...FUNDS[0], fromOthersPercent: '10' }],
      }),
      (
        await at('2026-01-05', {
          kind: 'union',
          funds: [{ ...FUNDS[0], fromOthersPercent: '9.99' }],
        })
      )?.reason,
    ],
    [null, null, 'CHARTER_INDIVISIBLE_LOW'],
    'indivisible at 5% (a cooperative) and 10% (a union) is accepted; 9.99% for a union is not'
  );
  t.equal(
    await at('2026-01-06', {
      funds: [
        { ...FUNDS[0], fromMembersPercent: '60', fromOthersPercent: '60' },
        { ...FUNDS[1], fromMembersPercent: '40', fromOthersPercent: '40' },
      ],
    }),
    null,
    'funds taking exactly 100% are accepted'
  );
  const changes = await charterChanges(fyo);
  t.deepEqual(
    [
      charterOn(changes, '2026-01-06')?.effectiveFrom,
      charterOn(changes, '2026-01-05')?.effectiveFrom,
    ],
    ['2026-01-06', '2026-01-04'],
    'a charter is in force on its own day'
  );
  t.end();
});

test('a 4111 with postings: the members’ account is still made beside it; 4111 stays a leaf', async (t) => {
  const fyo = await company('cooperative');
  const a4111 = (await byCode(fyo, '4111')).name;
  await capitalIn(fyo, '2026-01-02', a4111);
  const r = await member(fyo, 'admit', A, '2026-01-05', 'official');
  t.ok(r.changed, 'admitted');
  t.deepEqual(
    [
      (await byCode(fyo, '4111'))?.isGroup,
      (await byCode(fyo, '4111-01'))?.parentAccount,
    ],
    [0, (await byCode(fyo, '4111'))?.parentAccount],
    'beside, not under'
  );
  t.end();
});

test('over HTTP: the owner’s settings POST records the charter and a member, with actions; GET shows them', async (t) => {
  const fyo = await company('cooperative');
  const post = await settings(fyo, 'POST', {
    cooperativeCharter: { date: '2026-01-01', ...rules() },
    cooperativeMember: {
      action: 'admit',
      party: A,
      kind: 'official',
      date: '2026-01-01',
    },
  });
  t.equal(post.status, 200, JSON.stringify(post.payload).slice(0, 300));
  t.deepEqual(
    [
      post.payload.changed,
      post.payload.actionIds.length,
      post.payload.actionId === post.payload.cooperativeCharterRequest.actionId,
      post.payload.cooperativeMemberRequest.party,
    ],
    [true, 2, true, A],
    'both recorded, the charter first'
  );
  const actions = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['action', 'approverId'],
  })) as Any[];
  t.deepEqual(
    actions
      .map((a) => a.action)
      .filter((a) => /cooperative/.test(a))
      .sort(),
    ['record_cooperative_member', 'set_cooperative_charter'],
    'as approver actions'
  );
  t.equal(
    post.payload.settings.cooperative.members.members[0].party,
    A,
    'the answer’s settings show the member'
  );
  const bad = await settings(fyo, 'POST', {
    cooperativeCharter: {
      date: '2026-02-01',
      ...rules({ useSharePercent: '40' }),
    },
  });
  t.deepEqual(
    [bad.status, bad.payload.code, bad.payload.details?.reason],
    [422, 'BUSINESS_RULE_VIOLATION', 'CHARTER_USE_SHARE_LOW'],
    'a refusal is a 422 with its reason'
  );
  const wd = await settings(fyo, 'POST', {
    withdrawCooperativeMember: {
      change: post.payload.cooperativeMemberRequest.actionId,
    },
    withdrawCooperativeCharter: {
      change: post.payload.cooperativeCharterRequest.actionId,
    },
  });
  t.deepEqual(
    [
      wd.status,
      wd.payload.withdrawCooperativeCharterRequest.changed,
      wd.payload.withdrawCooperativeMemberRequest.changed,
      wd.payload.settings.cooperative.charter.inForce,
      wd.payload.settings.cooperative.members.members,
    ],
    [200, true, true, null, []],
    'both withdrawn'
  );
  t.end();
});

// #113 C2 (core2 r186): business with members kept apart.
async function coopInvoice(
  fyo: Fyo,
  kind: 'sales' | 'purchase',
  party: string,
  day: string,
  rate: number,
  mark?: string,
  extra: Record<string, unknown> = {}
) {
  const sales = kind === 'sales';
  const leaf = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { isGroup: false, rootType },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    )[0].name;
  if (!(await fyo.db.exists(ModelNameEnum.Item, 'Phân bón (synthetic)')))
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name: 'Phân bón (synthetic)',
        for: 'Both',
        itemType: 'Product',
        incomeAccount: await leaf('Income'),
        expenseAccount: await leaf('Expense'),
      })
      .sync();
  const doc = fyo.doc.getNewDoc(
    sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
    {
      party,
      account: (
        (await fyo.db.getAllRaw(ModelNameEnum.Account, {
          fields: ['name'],
          filters: {
            isGroup: false,
            accountType: sales ? 'Receivable' : 'Payable',
          },
          orderBy: 'name',
          order: 'asc',
        })) as { name: string }[]
      )[0].name,
      date: parseCalendarDate(day),
      ...(mark ? { memberTransaction: mark } : {}),
      ...extra,
      items: [
        {
          item: 'Phân bón (synthetic)',
          rate: fyo.pesa(rate),
          quantity: 1,
          tax: sales ? 'VAT-10-OUT' : 'VAT-10-IN',
        },
      ],
    } as DocValueMap
  );
  await doc.runFormulas();
  await doc.sync();
  return doc;
}

test('C2: an invoice is marked from the party’s membership on its date; internal only for an official member (W4)', async (t) => {
  const c2 = await company('cooperative');
  await charter(c2, '2026-01-01');
  await member(c2, 'admit', A, '2026-01-01', 'official');
  await member(c2, 'admit', C, '2026-01-01', 'associate');

  const a = await coopInvoice(c2, 'sales', A, '2026-06-01', 1000000);
  t.equal(a.memberTransaction, 'internal', 'an official member: internal');
  await a.submit();
  const b = await coopInvoice(c2, 'sales', B, '2026-06-02', 3000000);
  t.equal(b.memberTransaction, 'external', 'not a member: external');
  await b.submit();
  const own = await coopInvoice(
    c2,
    'sales',
    A,
    '2026-06-03',
    500000,
    'external'
  );
  t.equal(
    own.memberTransaction,
    'external',
    'an official member’s may be external'
  );
  await own.submit();
  const buy = await coopInvoice(c2, 'purchase', A, '2026-06-04', 200000);
  t.equal(buy.memberTransaction, 'internal', 'a purchase from a member too');
  await buy.submit();

  const r = await refusal(
    coopInvoice(c2, 'sales', C, '2026-06-05', 100000, 'internal')
  );
  t.equal(
    r?.message,
    "Only business with an official member under the cooperative's agreement is business with members (Art. 4). Thành viên C (synthetic) is an associate member on 2026-06-05, so this invoice is with others. Mark it With others, or record Thành viên C (synthetic) as an official member from 2026-06-05 first. Nothing was saved."
  );
  const r2 = await refusal(
    coopInvoice(c2, 'sales', B, '2026-06-05', 100000, 'internal')
  );
  t.ok(/is not a member on 2026-06-05/.test(String(r2?.message)), r2?.message);

  // A leaves on 06-30: a draft dated after is external; the posted one is
  // never recomputed.
  await member(c2, 'leave', A, '2026-06-30');
  const after = await coopInvoice(c2, 'sales', A, '2026-07-01', 100000);
  t.equal(after.memberTransaction, 'external', 'after leaving: external');
  const last = await coopInvoice(c2, 'sales', A, '2026-06-30', 100000);
  t.equal(last.memberTransaction, 'internal', 'the leaving day is a member’s');
  await last.submit(); // on the period's last day: counted
  t.equal(
    (await c2.doc.getDoc(ModelNameEnum.SalesInvoice, a.name!))
      .memberTransaction,
    'internal',
    'the posted one stays'
  );

  // An invoice from before the mark (none stored): counted as external.
  const old = await coopInvoice(c2, 'sales', B, '2026-06-06', 400000);
  await old.submit();
  await c2.db.update(ModelNameEnum.SalesInvoice, {
    name: old.name!,
    memberTransaction: null,
  } as Any);

  const mb = await memberBusiness(c2, '2026-01-01', '2026-06-30');
  t.deepEqual(
    [
      mb.revenue,
      mb.costs.internal,
      mb.internalRatio,
      mb.minInternalRatio,
      mb.below,
    ],
    [
      {
        internal: '1100000.00',
        external: '3900000.00',
        unmarked: '400000.00',
        total: '5000000.00',
      },
      '200000.00',
      2200,
      5000,
      true,
    ],
    'revenue before VAT; the unmarked one counts as external'
  );
  t.deepEqual(mb.unmarkedInvoices, [
    // task k113 (Product/UX S3-3): its party, day and amount before tax.
    {
      schemaName: 'SalesInvoice',
      name: old.name,
      party: B,
      date: '2026-06-06',
      netTotal: '400000.00',
    },
  ]);
  t.deepEqual(mb.words, [
    "Business with members: 1,100,000 of 5,000,000 revenue, 22%, below the charter's 50%.",
    "Invoices from before the mark count as business with others, as the law has it when the two aren't kept apart (Art. 85).",
  ]);
});

test('C2: a foreign-currency invoice counts in the company’s currency; a cancelled one doesn’t count; the mark follows a changed party (verifier-2 r186)', async (t) => {
  const c2 = await company('cooperative');
  await charter(c2, '2026-01-01');
  await member(c2, 'admit', A, '2026-01-01', 'official');
  await member(c2, 'admit', D, '2026-01-01', 'official');
  const usd = 'Khách USD (synthetic)';
  await c2.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: usd,
      role: 'Customer',
      currency: 'USD',
      defaultAccount: (
        (await c2.db.getAllRaw(ModelNameEnum.Account, {
          fields: ['name'],
          filters: { isGroup: false, accountType: 'Receivable' },
          orderBy: 'name',
          order: 'asc',
        })) as { name: string }[]
      )[0].name,
    } as DocValueMap)
    .sync();
  await member(c2, 'admit', usd, '2026-01-01', 'official');

  // S2-1: 100 USD at 25,000 is 2,500,000 of internal revenue, not 100.
  const a = await coopInvoice(c2, 'sales', A, '2026-06-01', 1000000);
  await a.submit();
  const b = await coopInvoice(c2, 'sales', B, '2026-06-02', 1000000);
  await b.submit();
  const f = await coopInvoice(c2, 'sales', usd, '2026-06-03', 100, undefined, {
    currency: 'USD',
    exchangeRate: 25000,
  });
  t.equal(f.memberTransaction, 'internal', 'an official member in USD');
  await f.submit();
  t.equal((f.netTotal as Any).float, 100, 'netTotal is in USD');

  // S4-1: a cancelled internal invoice isn't counted.
  const x = await coopInvoice(c2, 'sales', D, '2026-06-04', 7000000);
  await x.submit();
  await x.cancel();

  const mb = await memberBusiness(c2, '2026-01-01', '2026-12-31');
  t.deepEqual(
    [mb.revenue.internal, mb.revenue.external, mb.internalRatio, mb.below],
    ['3500000.00', '1000000.00', 7778, false],
    'internal 1,000,000 + 2,500,000 of 4,500,000: 77.78%'
  );
  t.equal(
    mb.words[0],
    "Business with members: 3,500,000 of 4,500,000 revenue, 77.78%. The charter's lowest is 50%."
  );

  // S3-1: Pacioli marked a draft internal for A; its party becomes B (not a
  // member) without the mark: the mark follows, external, no refusal.
  const d = await coopInvoice(c2, 'sales', A, '2026-06-10', 100000);
  t.equal(d.memberTransaction, 'internal');
  const account = d.account;
  const toParty = async (p: string) => {
    await d.set('party', p);
    await d.set('account', account as string); // the synthetic parties carry none
  };
  await toParty(B);
  await d.sync();
  t.equal(d.memberTransaction, 'external', 'the mark follows the new party');
  t.equal(
    (await c2.doc.getDoc(ModelNameEnum.SalesInvoice, d.name!))
      .memberTransaction,
    'external',
    'stored'
  );
  // ...and back to an official member: internal again.
  await toParty(D);
  await d.sync();
  t.equal(d.memberTransaction, 'internal', 'and back');
  // An owner's external sent with the change stays.
  await toParty(A);
  await d.set('memberTransaction', 'external');
  await d.sync();
  t.equal(d.memberTransaction, 'external', 'a mark sent with the change stays');
  // The owner's external for official A stays through a date change inside
  // A's membership, and through a change to official member D (verdict v1).
  await d.set('date', parseCalendarDate('2026-06-11'));
  await d.sync();
  t.equal(d.memberTransaction, 'external', 'owner’s external: date change');
  await toParty(D);
  await d.sync();
  t.equal(d.memberTransaction, 'external', 'owner’s external: to D');
  await toParty(A);
  await d.set('date', parseCalendarDate('2026-06-10'));
  await d.sync();
  // A new date with the mark unchanged: set again for that day (A left).
  await member(c2, 'leave', A, '2026-06-30');
  await d.set('memberTransaction', 'internal');
  await d.sync();
  await d.set('date', parseCalendarDate('2026-07-01'));
  await d.sync();
  t.equal(d.memberTransaction, 'external', 'after A left: external');
  // Internal sent for a non-member is still refused.
  await d.set('memberTransaction', 'internal');
  const r = await refusal(d.sync());
  t.ok(/is not a member on 2026-07-01/.test(String(r?.message)), r?.message);
});

test('C2: another type’s invoice isn’t marked', async (t) => {
  const vn = await company('tt133');
  const inv = await coopInvoice(vn, 'sales', A, '2026-06-01', 100000);
  t.notOk(inv.memberTransaction, 'left empty');
});

// task c113 item 3 (shape 7): the mark is in the approved content, only
// when set.
test('the mark is signed by the approval; an unmarked invoice hashes as before', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  let seq = 0;
  const tool = async (f: Fyo, name: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(f, name, {
        idempotencyKey: `c113-mark-${++seq}`,
        agentId: 'coop-agent',
        reason: 'mark test',
        ...input,
      })
    ).result as Any;
  const approve = async (f: Fyo, schemaName: string, name: string) => {
    const req = await tool(f, 'request_approval', { schemaName, name });
    await decideApproval(
      f,
      req.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
    return req;
  };

  // Not a cooperative: no mark, no key; the hash is master's (3ceaeff9,
  // before shape 7), byte for byte.
  const llc = await company('tt133', 'Vietnam', true);
  const plain = await coopInvoice(llc, 'sales', A, '2026-06-01', 1000000);
  t.notOk('memberTransaction' in postingContent(plain), 'no key');
  t.equal(
    postingContentHash(plain),
    UNMARKED_HASH_AT_MASTER,
    'the hash an unmarked invoice had before shape 7'
  );

  const c = await company('cooperative', 'Vietnam', true);
  await charter(c, '2026-01-01');
  await member(c, 'admit', A, '2026-01-01', 'official');
  const inv = await coopInvoice(c, 'sales', A, '2026-06-01', 1000000);
  t.equal(postingContent(inv).memberTransaction, 'internal', 'signed');
  const req = await approve(c, 'SalesInvoice', inv.name!);
  t.equal(
    req.approval.snapshot.memberTransaction,
    'internal',
    'in the snapshot'
  );
  t.equal(
    contentHashOf(postingContent(inv)),
    postingContentHash(inv),
    'one hash'
  );
  // The mark changed after approval: refused at posting.
  await (
    await c.doc.getDoc(ModelNameEnum.SalesInvoice, inv.name!)
  ).setAndSync('memberTransaction', 'external');
  const r = await tool(c, 'submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  }).then(
    () => null,
    (e) => e as Any
  );
  t.equal(
    r?.code,
    'APPROVAL_STALE',
    `refused at posting: ${String(r?.message).slice(0, 120)}`
  );
  t.equal(
    (await c.doc.getDoc(ModelNameEnum.SalesInvoice, inv.name!)).submitted,
    false,
    'not posted'
  );
  // Approved again as it is now: it posts, with its mark.
  await approve(c, 'SalesInvoice', inv.name!);
  await tool(c, 'submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  const posted = await c.doc.getDoc(ModelNameEnum.SalesInvoice, inv.name!);
  t.deepEqual(
    [posted.submitted, posted.memberTransaction],
    [true, 'external'],
    'posted as approved'
  );
});

/** Dr `account` (party) / Cr the bank: capital paid back. */
async function capitalOut(
  fyo: Fyo,
  day: string,
  account: string,
  party: string,
  amounts: number[],
  submit = true
) {
  const total = amounts.reduce((a, b) => a + b, 0);
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts: [
      ...amounts.map((a) => ({ account, debit: fyo.pesa(a), party })),
      { account: await bankOf(fyo), credit: fyo.pesa(total) },
    ],
  } as DocValueMap);
  await je.sync();
  if (submit) await je.submit();
  return je;
}

test('task r113: capital returned after leaving, up to what they held on their leaving day; new capital after leaving refused', async (t) => {
  const c = await company('cooperative');
  await charter(c, '2026-01-01');
  await member(c, 'admit', B, '2026-01-01', 'official');
  await member(c, 'admit', C, '2026-01-01', 'official');
  const cap = (await byCode(c, '4111-01')).name;
  await capitalIn(c, '2026-02-01', cap, B);
  await capitalIn(c, '2026-03-01', cap, B);
  await member(c, 'leave', B, '2026-06-30');
  await member(c, 'leave', C, '2026-03-01');
  const out = async (
    day: string,
    party: string,
    amounts: number[],
    submit = true
  ) => {
    const r = await refusal(capitalOut(c, day, cap, party, amounts, submit));
    return (
      r && {
        reason: r.reason,
        message: r.message.replace(/^.*? row \d+ \([^)]*\): /, 'X: '),
      }
    );
  };
  const over = (held: string, since: string, room: string, amount: string) =>
    `X: ${B} left the cooperative on 2026-06-30 holding ₫ ${held} of members' capital${
      since ? `; ₫ ${since} of it has been returned since` : ''
    }, so at most ₫ ${room} can still be returned. This entry returns ₫ ${amount}. Lower it to ₫ ${room} or less. Nothing was saved.`;

  t.deepEqual(
    await out('2026-07-15', B, [2000001]),
    {
      reason: 'MEMBER_CAPITAL_RETURN_OVER',
      message: over('2.000.000,00', '', '2.000.000,00', '2.000.001,00'),
    },
    'more than they held on leaving: refused at the draft'
  );
  const first = await capitalOut(c, '2026-07-15', cap, B, [1500000]);
  t.ok(first.submitted, 'a return dated after leaving posts');
  const draft = await capitalOut(c, '2026-08-01', cap, B, [500000], false);
  t.deepEqual(
    await out('2026-08-15', B, [600000]),
    {
      reason: 'MEMBER_CAPITAL_RETURN_OVER',
      message: over('2.000.000,00', '1.500.000,00', '500.000,00', '600.000,00'),
    },
    'what was returned since counts; a draft holds nothing back'
  );
  await draft.submit();
  t.deepEqual(
    await out('2026-07-01', B, [1]),
    {
      reason: 'MEMBER_CAPITAL_RETURN_OVER',
      message: `X: ${B} left the cooperative on 2026-06-30 and has no members' capital left to return: all ₫ 2.000.000,00 they held then has been returned. If a return was recorded twice, cancel one first. Nothing was saved.`,
    },
    'all returned: a return dated before the later ones is refused too'
  );
  t.deepEqual(
    await out('2026-04-01', C, [1]),
    {
      reason: 'MEMBER_CAPITAL_RETURN_OVER',
      message: `X: ${C} left the cooperative on 2026-03-01 and has no members' capital left to return: they held none then. Nothing was saved.`,
    },
    'left holding none'
  );

  // Cancelling the 1,500,000 return gives it back.
  await first.cancel();
  t.deepEqual(
    await out('2026-09-01', B, [800000, 800000]),
    {
      reason: 'MEMBER_CAPITAL_RETURN_OVER',
      message: over(
        '2.000.000,00',
        '500.000,00',
        '1.500.000,00',
        '1.600.000,00'
      ),
    },
    'a cancelled return is back; every row naming them on the entry counts'
  );
  t.equal(
    await out('2026-09-01', B, [700000, 800000]),
    null,
    'exactly what is left: posts'
  );
  t.deepEqual(
    (await out('2026-09-02', B, [1]))?.reason,
    'MEMBER_CAPITAL_RETURN_OVER',
    'and nothing after'
  );
  t.equal(
    (await refusal(capitalIn(c, '2026-09-02', cap, B)))?.reason,
    'MEMBER_CAPITAL_PARTY',
    'new capital after leaving stays refused'
  );
  t.equal(
    await out('2026-06-30', B, [1]),
    null,
    'on the leaving day: the rule as before (a member holding capital)'
  );
  t.equal(
    (await out('2026-09-03', B, [1]))?.message,
    `X: ${B} left the cooperative on 2026-06-30 and has no members' capital left to return: all ₫ 1.999.999,00 they held then has been returned. If a return was recorded twice, cancel one first. Nothing was saved.`,
    'a return on the leaving day comes off what they held then'
  );
});

test('task d113: a charter measuring use by purchases compares, and warns on, the costs side', async (t) => {
  const c2 = await company('cooperative');
  // Use measured by sales to 06-30, then by purchases (k113's rig A).
  await charter(c2, '2026-01-01');
  await charter(c2, '2026-07-01', {
    useMeasure: 'purchases',
    minInternalPercent: '60',
  });
  await member(c2, 'admit', A, '2026-01-01', 'official');
  await member(c2, 'admit', D, '2026-01-01', 'official');
  // Revenue: 1,000,000 with members of 3,000,000 (33.33%); costs: all
  // 2,000,000 with members.
  for (const [kind, party, rate] of [
    ['sales', A, 1000000],
    ['sales', B, 2000000],
    ['purchase', D, 1500000],
    ['purchase', A, 500000],
  ] as const) {
    const inv = await coopInvoice(c2, kind, party, '2026-03-02', rate);
    await inv.submit();
  }

  // On the purchases charter: the costs side, 100%, not below 60%.
  const p = await memberBusiness(c2, '2026-01-01', '2026-12-31');
  t.deepEqual(
    [p.ratioSide, p.internalRatio, p.minInternalRatio, p.below],
    ['costs', 10000, 6000, false],
    'purchases: costs 100% with members, no warning from revenue 33.33%'
  );
  t.equal(
    p.words[0],
    "Business with members: 2,000,000 of 2,000,000 costs, 100%. The charter's lowest is 60%."
  );

  // A period ending under the sales charter stays on revenue, and warns.
  const s = await memberBusiness(c2, '2026-01-01', '2026-06-30');
  t.deepEqual(
    [s.ratioSide, s.internalRatio, s.minInternalRatio, s.below],
    ['revenue', 3333, 5000, true],
    'sales: revenue 33.33%, below 50%'
  );
  t.equal(
    s.words[0],
    "Business with members: 1,000,000 of 3,000,000 revenue, 33.33%, below the charter's 50%."
  );

  // A purchasing charter below its lowest on costs warns on costs.
  const out = await coopInvoice(c2, 'purchase', B, '2026-08-03', 8000000);
  await out.submit();
  const b = await memberBusiness(c2, '2026-01-01', '2026-12-31');
  t.deepEqual(
    [b.ratioSide, b.internalRatio, b.below],
    ['costs', 2000, true],
    'costs 2,000,000 of 10,000,000: 20%, below 60%'
  );
  t.equal(
    b.words[0],
    "Business with members: 2,000,000 of 10,000,000 costs, 20%, below the charter's 60%."
  );

  // No costs in the period: nothing to measure on the purchases charter.
  const none = await memberBusiness(c2, '2026-09-01', '2026-12-31');
  t.deepEqual(
    [none.ratioSide, none.internalRatio, none.below, none.words],
    ['costs', null, false, []],
    'no costs: no ratio and no warning'
  );
});

test('360: each can be confirmed with a passkey', (t) => {
  twice.all(t, ['withdrawCooperativeCharter', 'withdrawCooperativeMember']);
  t.end();
});

test('teardown', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
