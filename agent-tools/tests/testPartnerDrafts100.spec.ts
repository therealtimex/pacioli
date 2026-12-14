/**
 * Pacioli (#100 P4, agent r208 part 2; words team/agent-dev/words-r208-p4.md
 * with Product/UX's OK and S3-1..3): a partnership's three drafts:
 * draft_partner_contribution, draft_partner_distribution (the capital
 * check) and draft_guaranteed_payment, and the close tool's lead line.
 * Shares as Product/UX's partnership-2025 recipe: A/B 60/40 from
 * 2025-01-01, 50/50 from 07-01, C joins 11-01 (limited), B leaves from
 * 12-01. Synthetic companies only.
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
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import {
  GUARANTEED_PAYMENTS_NOTE,
  PARTNER_ACCOUNTS_NOTE,
  setPartnerShares,
} from '../partners';
import { approvalsPostingGate } from '../postingGate';
import { typeWords } from '../shareholding';
import { PARTNERS_CLOSE_LEAD } from '../tools/periodClose';
import { closedYearDraftWords } from '../tools/partnerDrafts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-partner-drafts-100';
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const A = 'Partner A (sample)';
const B = 'Partner B (sample)';
const C = 'Partner C (sample)';
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'the partnership agreement (synthetic)',
};
const opened: Fyo[] = [];
let seq = 0;
let prevToken: string | undefined;

async function company(organizationType = 'partnership'): Promise<Fyo> {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Partner Drafts ${organizationType} ${++seq} (synthetic)`,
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

async function bankOf(fyo: Fyo): Promise<string> {
  const [bank] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  return bank.name;
}

const write = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `partner-drafts-100-${++seq}`,
      agentId: 'partner-agent',
      reason: 'issue 100 test',
      ...input,
    })
  ).result as Any;

async function fails(fyo: Fyo, tool: string, input: Record<string, unknown>) {
  try {
    await write(fyo, tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}

async function refusedWrite(
  fyo: Fyo,
  tool: string,
  input: Record<string, unknown>
) {
  try {
    await write(fyo, tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}

async function approveAndSubmit(fyo: Fyo, name: string) {
  const req = await write(fyo, 'request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  const d = (await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.approval.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'checked (synthetic)',
      },
      headers: auth,
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  if (d.status !== 200) throw new Error(JSON.stringify(d.payload));
  return write(fyo, 'submit_document', { schemaName: 'JournalEntry', name });
}

const shares = (
  fyo: Fyo,
  date: string,
  rows: [string, string, string][]
): Promise<unknown> =>
  setPartnerShares(fyo, {
    date,
    partners: rows.map(([party, profitPercent, partnerType]) => ({
      party,
      profitPercent,
      partnerType,
    })),
    ...owner,
  } as Any);

const linesOf = async (fyo: Fyo, name: string) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
      fields: ['account', 'debit', 'credit', 'party', 'idx'],
      filters: { parent: name },
      orderBy: 'idx',
      order: 'asc',
    })) as Any[]
  ).map((l) => [
    l.account,
    Number(l.debit ?? 0),
    Number(l.credit ?? 0),
    l.party || null,
  ]);

const capital = (out: Any) =>
  (out.checks as Any[]).find((c) => c.check === 'capital');

let f: Fyo;
let bank = '';

test('setup: a US partnership, its 2025 shares as the partnership-2025 recipe', async (t) => {
  prevToken = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  f = await company();
  bank = await bankOf(f);
  await shares(f, '2025-01-01', [
    [A, '60', 'general'],
    [B, '40', 'general'],
  ]);
  await shares(f, '2025-07-01', [
    [A, '50', 'general'],
    [B, '50', 'general'],
  ]);
  await shares(f, '2025-11-01', [
    [A, '40', 'general'],
    [B, '40', 'general'],
    [C, '20', 'limited'],
  ]);
  await shares(f, '2025-12-01', [
    [A, '60', 'general'],
    [C, '40', 'limited'],
  ]);
  t.pass('four changes recorded');
});

test('draft_partner_contribution: Dr bank / Cr Partners’ Capital naming the partner; posts through approval', async (t) => {
  const out = await write(f, 'draft_partner_contribution', {
    party: A,
    amount: '50000',
    date: '2025-01-02',
    bankAccount: bank,
  });
  t.deepEqual(
    [
      out.submitted,
      await linesOf(f, out.name),
      out.contribution.account,
      out.words,
      out.notes,
    ],
    [
      false,
      [
        [bank, 50000, 0, null],
        [PARTNERS_CAPITAL, 0, 50000, A],
      ],
      PARTNERS_CAPITAL,
      `Drafted: a contribution of 50,000.00 from ${A} on 2025-01-02, to ${PARTNERS_CAPITAL}.`,
      [PARTNER_ACCOUNTS_NOTE],
    ],
    'a draft; the capital line names A; P1’s accounts note said once'
  );
  t.deepEqual(
    out.contribution.accountsCreated,
    [],
    'a partnership’s setup already made the partners’ accounts: none made here'
  );
  const posted = await approveAndSubmit(f, out.name);
  t.equal(
    posted.submitted,
    true,
    'posted through approval (the journal rule passes it)'
  );
  const b = await write(f, 'draft_partner_contribution', {
    party: B,
    amount: '20000',
    date: '2025-01-02',
    bankAccount: bank,
  });
  await approveAndSubmit(f, b.name);
});

test('draft_partner_distribution: the capital check counts posted entries dated on or before the day (the same day included)', async (t) => {
  // A put in 50,000.00 on 2025-01-02 (posted); a draw the same day.
  const same = await write(f, 'draft_partner_distribution', {
    party: A,
    amount: '5000',
    date: '2025-01-02',
    bankAccount: bank,
  });
  t.deepEqual(
    [await linesOf(f, same.name), capital(same).status, capital(same).details],
    [
      [
        [PARTNERS_DRAWINGS, 5000, 0, A],
        [bank, 0, 5000, null],
      ],
      'clear',
      {
        party: A,
        date: '2025-01-02',
        capital: '50000.00',
        drawings: '0.00',
        before: '50000.00',
        after: '45000.00',
        beyond: '0.00',
      },
    ],
    'same day: the posted contribution dated that day counts, whatever the order'
  );
  t.equal(
    capital(same).words,
    `${A}'s book capital before this one is 50,000.00; this one, 5,000.00, leaves 45,000.00.`,
    'clear, in words'
  );
  t.ok(
    same.notes.includes(
      "Partners needn't draw in proportion to their shares: a partnership has no one-class-of-stock rule, so there is no proportion check."
    ),
    'no proportion check, said once'
  );
  // A draft isn't counted until posted.
  const other = await write(f, 'draft_partner_distribution', {
    party: A,
    amount: '1',
    date: '2025-01-02',
    bankAccount: bank,
  });
  t.equal(
    capital(other).details.before,
    '50000.00',
    'the first draw is still a draft: not counted'
  );
  await approveAndSubmit(f, same.name);

  const clear = await write(f, 'draft_partner_distribution', {
    party: A,
    amount: '25000',
    date: '2025-06-30',
    bankAccount: bank,
  });
  t.equal(
    capital(clear).words,
    `${A}'s book capital before this one is 45,000.00 (capital 50,000.00 less drawings not yet closed of 5,000.00); this one, 25,000.00, leaves 20,000.00.`,
    'clear after a posted draw'
  );
  await approveAndSubmit(f, clear.name);

  const beyond = await write(f, 'draft_partner_distribution', {
    party: A,
    amount: '40000',
    date: '2025-07-01',
    bankAccount: bank,
  });
  t.deepEqual(
    [
      capital(beyond).status,
      capital(beyond).details.beyond,
      capital(beyond).words,
      capital(beyond).source,
    ],
    [
      'listed',
      '20000.00',
      `${A}'s book capital before this one is 20,000.00 (capital 50,000.00 less drawings not yet closed of 30,000.00); this one, 40,000.00, goes 20,000.00 beyond it. This year's share of profit is added only at the year's close, so a partner can draw against it. Cash beyond a partner's tax basis is a gain to them (IRC §731(a)): the preparer checks.`,
      'IRC §731(a); Form 1065 Schedule K-1 item L (book basis here; the K-1 uses the tax basis).',
    ],
    'beyond the book capital: listed, never refused (a draft is made)'
  );
  t.equal(beyond.submitted, false, 'drafted all the same');
});

test('C: not a partner before their first day; on it, 0.00 before', async (t) => {
  const early = await fails(f, 'draft_partner_distribution', {
    party: C,
    amount: '1000',
    date: '2025-10-20',
    bankAccount: bank,
  });
  t.deepEqual(
    [early.code, early.details.reason, early.message],
    [
      'BUSINESS_RULE_VIOLATION',
      'NOT_A_PARTNER',
      `${C} isn't a partner by 2025-10-20 (their first day is 2025-11-01). A distribution names a partner who has joined by its date. Nothing was drafted.`,
    ],
    'before C joins: refused before drafting'
  );
  const earlyIn = await fails(f, 'draft_partner_contribution', {
    party: C,
    amount: '1000',
    date: '2025-10-20',
    bankAccount: bank,
  });
  t.ok(
    earlyIn.message.includes('A contribution names a partner who has joined'),
    'a contribution says its own noun'
  );
  const first = await write(f, 'draft_partner_distribution', {
    party: C,
    amount: '1000',
    date: '2025-11-01',
    bankAccount: bank,
  });
  t.deepEqual(
    [
      capital(first).status,
      capital(first).details.before,
      capital(first).details.beyond,
    ],
    ['listed', '0.00', '1000.00'],
    'C’s first day, nothing put in: 0.00 before, 1,000.00 beyond'
  );
  t.ok(
    capital(first).words.startsWith(
      `${C}'s book capital before this one is 0.00; this one, 1,000.00, goes 1,000.00 beyond it.`
    ),
    'no drawings: no parenthesis'
  );
});

test('draft_guaranteed_payment: services (box 4a) and capital (box 4b); a partner on the day', async (t) => {
  const svc = await write(f, 'draft_guaranteed_payment', {
    party: A,
    amount: '20000',
    date: '2025-03-31',
    kind: 'services',
    bankAccount: bank,
  });
  t.deepEqual(
    [
      await linesOf(f, svc.name),
      svc.guaranteedPayment.k1Box,
      svc.words,
      svc.notes,
    ],
    [
      [
        [GUARANTEED_SERVICES, 20000, 0, A],
        [bank, 0, 20000, null],
      ],
      '4a',
      `Drafted: a guaranteed payment of 20,000.00 to ${A} on 2025-03-31, on ${GUARANTEED_SERVICES} (an expense; Schedule K-1 box 4a).`,
      [GUARANTEED_PAYMENTS_NOTE, PARTNER_ACCOUNTS_NOTE],
    ],
    'services: Dr Guaranteed Payments for Services (A) / Cr bank'
  );
  await approveAndSubmit(f, svc.name);
  const cap = await write(f, 'draft_guaranteed_payment', {
    party: B,
    amount: '1200',
    date: '2025-06-30',
    kind: 'capital',
    bankAccount: bank,
  });
  t.deepEqual(
    [
      (await linesOf(f, cap.name))[0],
      cap.guaranteedPayment.k1Box,
      cap.words.endsWith(
        `on ${GUARANTEED_CAPITAL} (an expense; Schedule K-1 box 4b).`
      ),
    ],
    [[GUARANTEED_CAPITAL, 1200, 0, B], '4b', true],
    'capital: Guaranteed Payments for Capital, box 4b'
  );
  const left = await fails(f, 'draft_guaranteed_payment', {
    party: B,
    amount: '500',
    date: '2025-12-15',
    kind: 'services',
    bankAccount: bank,
  });
  t.deepEqual(
    [left.details.reason, left.details.leftOn, left.message],
    [
      'NOT_A_PARTNER_ON_DAY',
      '2025-11-30',
      `${B} isn't a partner on 2025-12-15 (they left on 2025-11-30). A guaranteed payment is to a partner on its date. A payment for ${B}'s interest is a distribution (draft_partner_distribution). Nothing was drafted.`,
    ],
    'B, who left: refused, pointing to a distribution'
  );
  const notYet = await fails(f, 'draft_guaranteed_payment', {
    party: C,
    amount: '500',
    date: '2025-10-20',
    kind: 'services',
    bankAccount: bank,
  });
  t.deepEqual(
    [notYet.details.reason, notYet.message],
    [
      'NOT_A_PARTNER_ON_DAY',
      `${C} isn't a partner on 2025-10-20 (their first day is 2025-11-01). A guaranteed payment is to a partner on its date: partners that day are ${A}, ${B}. Nothing was drafted.`,
    ],
    'C before joining: refused, naming that day’s partners'
  );
  const bad = await fails(f, 'draft_guaranteed_payment', {
    party: A,
    amount: '500',
    date: '2025-03-31',
    kind: 'bonus',
    bankAccount: bank,
  });
  t.equal(bad.code, 'VALIDATION_ERROR', 'kind is services or capital');
});

test('a partner who has left: a distribution says section 736; a contribution reads as money back', async (t) => {
  const out = await write(f, 'draft_partner_distribution', {
    party: B,
    amount: '3000',
    date: '2025-12-10',
    bankAccount: bank,
  });
  t.deepEqual(
    [out.distribution.leftOn, out.notes[0]],
    [
      '2025-11-30',
      `${B} left on 2025-11-30. A payment to a partner who has left, for their interest, goes on Partners' Capital or Partners' Drawings, naming them; your US preparer treats it under section 736.`,
    ],
    'B’s distribution after leaving: drafted, with core r115b’s sentence'
  );
  await approveAndSubmit(f, out.name);
  const back = await write(f, 'draft_partner_contribution', {
    party: B,
    amount: '100',
    date: '2025-12-11',
    bankAccount: bank,
  });
  t.equal(
    back.notes[0],
    `${B} left on 2025-11-30: this is read as money back to the partnership. If ${B} is rejoining, the owner records their share from that day first.`,
    'not refused: money back'
  );
  const a = await write(f, 'draft_partner_distribution', {
    party: A,
    amount: '10',
    date: '2025-12-10',
    bankAccount: bank,
  });
  t.equal(a.distribution.leftOn, null, 'a partner still in: no left note');
});

test('refusals: an expense account as the bank, a zero amount, an unknown party', async (t) => {
  const expense = await fails(f, 'draft_partner_distribution', {
    party: A,
    amount: '10',
    date: '2025-03-01',
    bankAccount: GUARANTEED_SERVICES,
  });
  t.deepEqual(
    [expense.code, expense.details.issues?.[0]?.field ?? expense.details.field],
    ['VALIDATION_ERROR', 'bankAccount'],
    'an expense account: refused on bankAccount'
  );
  t.ok(
    expense.message.includes(
      'A contribution, distribution or guaranteed payment moves money, so it goes through a Bank or Cash account, such as '
    ),
    'in words'
  );
  const zero = await fails(f, 'draft_partner_contribution', {
    party: A,
    amount: '0',
    date: '2025-03-01',
    bankAccount: bank,
  });
  t.ok(zero.message.includes('must be above 0'), 'zero: must be above 0');
  const nobody = await fails(f, 'draft_partner_contribution', {
    party: 'Nobody (synthetic)',
    amount: '10',
    date: '2025-03-01',
    bankAccount: bank,
  });
  t.ok(
    nobody.message.includes('no party "Nobody (synthetic)"'),
    'no such party'
  );
});

test('not a partnership; no partners recorded', async (t) => {
  const s = await company('s-corp');
  const sBank = await bankOf(s);
  const dist = await fails(s, 'draft_partner_distribution', {
    party: A,
    amount: '10',
    date: '2025-03-01',
    bankAccount: sBank,
  });
  t.deepEqual(
    [dist.code, dist.details.reason, dist.message],
    [
      'BUSINESS_RULE_VIOLATION',
      'NOT_A_PARTNERSHIP',
      'Distributions to partners are for a partnership or multi-member LLC; on 2025-03-01 this company is an S corporation. For a shareholder’s distribution, use draft_shareholder_distribution. Nothing was drafted.',
    ],
    'an S corporation: the distribution names the S-corp tool'
  );
  const gp = await fails(s, 'draft_guaranteed_payment', {
    party: A,
    amount: '10',
    date: '2025-03-01',
    kind: 'services',
    bankAccount: sBank,
  });
  t.equal(
    gp.message,
    'Guaranteed payments are for a partnership or multi-member LLC; on 2025-03-01 this company is an S corporation. Nothing was drafted.',
    'each tool its own noun'
  );
  const empty = await company();
  const none = await fails(empty, 'draft_partner_contribution', {
    party: A,
    amount: '10',
    date: '2025-01-15',
    bankAccount: await bankOf(empty),
  });
  t.deepEqual(
    [none.details.reason, none.message],
    [
      'PARTNERS_NOT_RECORDED',
      'No partners are recorded by 2025-01-15: the owner records them on the Partners page, under Lists, first. Nothing was drafted.',
    ],
    'no partners recorded'
  );
});

test('agent r209 (verifier r159 S4): exactly used up reads clear; a foreign bank is refused', async (t) => {
  const put = await write(f, 'draft_partner_contribution', {
    party: C,
    amount: '1000',
    date: '2025-11-02',
    bankAccount: bank,
  });
  await approveAndSubmit(f, put.name);
  const all = await write(f, 'draft_partner_distribution', {
    party: C,
    amount: '1000',
    date: '2025-11-02',
    bankAccount: bank,
  });
  t.deepEqual(
    [
      capital(all).status,
      capital(all).details.after,
      capital(all).details.beyond,
      capital(all).words,
    ],
    [
      'clear',
      '0.00',
      '0.00',
      `${C}'s book capital before this one is 1,000.00; this one, 1,000.00, leaves 0.00.`,
    ],
    'R159e: exactly the capital: clear, leaves 0.00'
  );
  const parent = (await f.getValue('Account', bank, 'parentAccount')) as string;
  await f.doc
    .getNewDoc('Account', {
      name: 'Euro Bank (synthetic)',
      parentAccount: parent,
      rootType: 'Asset',
      accountType: 'Bank',
      currency: 'EUR',
      isGroup: false,
    } as DocValueMap)
    .sync();
  const eur = await fails(f, 'draft_partner_distribution', {
    party: A,
    amount: '10',
    date: '2025-11-02',
    bankAccount: 'Euro Bank (synthetic)',
  });
  const issue = (eur.details?.issues ?? [])[0];
  t.deepEqual(
    [eur.code, issue?.field, issue?.message],
    [
      'VALIDATION_ERROR',
      'bankAccount',
      `"Euro Bank (synthetic)" is in EUR; it is drafted in the company currency. Use a Bank or Cash account, such as ${bank}.`,
    ],
    'R159d: a foreign bank: refused on bankAccount, in words'
  );
});

test('agent r211 (Product/UX words-r120, core r120): a date before the closed year', (t) => {
  t.equal(
    closedYearDraftWords(`A distribution to ${A}`, '2024-06-01', [
      '2025-12-31',
    ]),
    `A distribution to ${A} is dated 2024-06-01, before the closed year to 2025-12-31, and it would change the partners' capital that year started with, so it can't be drafted. If its date is wrong, draft it with the right date. If it's right, an approver cancels the close first; then draft it, have it approved, close the year it falls in, and close the year to 2025-12-31 again. Nothing was drafted.`,
    'one year: Product/UX’s drafting-stage words'
  );
  t.equal(
    closedYearDraftWords(`A distribution to ${A}`, '2023-06-30', [
      '2024-12-31',
      '2025-12-31',
    ]),
    `A distribution to ${A} is dated 2023-06-30, before the closed years to 2024-12-31 and 2025-12-31, and it would change the partners' capital those years started with, so it can't be drafted. If its date is wrong, draft it with the right date. If it's right, an approver cancels those closes, the latest first; then draft it, have it approved, close the year it falls in, and close the years again, the earliest first. Nothing was drafted.`,
    'two years: the latest first, then the earliest first'
  );
  t.ok(
    closedYearDraftWords('X', '2025-01-01', ['2025-12-31']).includes(
      'in the year to 2025-12-31, which is closed'
    ) &&
      closedYearDraftWords('X', '2024-12-31', ['2025-12-31']).includes(
        'before the closed year'
      ),
    'the year’s first day is inside it; the day before is before it'
  );
  t.end();
});

test('agent r209b (verifier r160 S3-1): two closed years in words', (t) => {
  t.equal(
    closedYearDraftWords(`A distribution to ${A}`, '2025-12-20', [
      '2025-12-31',
      '2026-12-31',
    ]),
    `A distribution to ${A} is dated 2025-12-20, and the years to 2025-12-31 and 2026-12-31 are closed. Their closes moved each year's result and the partners' drawings into their capital by their shares, and it would change them afterwards, so it can't be drafted. If it belongs to that year, an approver cancels those closes, the latest first; then draft it, have it approved, and close the years again, the earliest first. If its date is wrong, draft it with the right date. Nothing was drafted.`,
    'two years: "the latest first;" once'
  );
  t.ok(
    closedYearDraftWords('X', '2024-12-20', [
      '2024-12-31',
      '2025-12-31',
      '2026-12-31',
    ]).includes(
      'the years to 2024-12-31, 2025-12-31 and 2026-12-31 are closed'
    ),
    'three years listed'
  );
  t.end();
});

test('agent r209 (verifier r159 S4): typeWords says "an S corporation"', (t) => {
  t.deepEqual(
    ['s-corp', 'c-corp', 'partnership', 'nonprofit', null].map(typeWords),
    [
      'an S corporation',
      'a C corporation',
      'a Partnership or multi-member LLC',
      'a Nonprofit',
      'of no organization type',
    ],
    'an before S; a before C and the others'
  );
  // verifier r160 S4-1: the other letters said with a vowel, in initials.
  t.deepEqual(
    ['LLC member', 'FCT payer', 'X corp', 'Fund', 'Hospital'].map(typeWords),
    ['an LLC member', 'an FCT payer', 'an X corp', 'a Fund', 'a Hospital'],
    'an before a lone F, L, X; a before a word'
  );
  t.end();
});

test('the close tool leads with the line; a draft dated in the closed year is refused before drafting (S3-3)', async (t) => {
  const sale = f.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate('2025-03-01'),
    accounts: [
      { account: bank, debit: f.pesa(90000), credit: f.pesa(0) },
      { account: 'Sales', debit: f.pesa(0), credit: f.pesa(90000) },
    ],
  } as DocValueMap);
  await sale.sync();
  await approveAndSubmit(f, sale.name!);
  const out = await write(f, 'create_draft_closing_entries', {
    toDate: '2025-12-31',
  });
  t.equal(out.partners.lead, PARTNERS_CLOSE_LEAD, 'said up front');
  t.equal(
    PARTNERS_CLOSE_LEAD,
    "The year's result goes to each partner's capital by their shares over the days, as below; the close is a draft for approval. If the year's entries, drawings or the partners' shares change before it posts, it can't post: it's discarded and drafted again.",
    'Product/UX S3-2 words'
  );
  t.ok(
    out.partners.partners.every((p: Any) => typeof p.words === 'string'),
    'P2’s partners carried as is'
  );
  // agent r209 (core r117; verifier r159 S3-2): drafts made before the
  // close posts. One not yet asked; one asked, still pending.
  const early = await write(f, 'draft_guaranteed_payment', {
    party: A,
    amount: '1000',
    date: '2025-12-05',
    kind: 'services',
    bankAccount: bank,
  });
  const asked = await write(f, 'draft_partner_distribution', {
    party: A,
    amount: '500',
    date: '2025-12-06',
    bankAccount: bank,
  });
  const askedReq = await write(f, 'request_approval', {
    schemaName: 'JournalEntry',
    name: asked.name,
  });
  await approveAndSubmit(f, out.drafts[0].name);
  const lateAsk = await refusedWrite(f, 'request_approval', {
    schemaName: 'JournalEntry',
    name: early.name,
  });
  t.deepEqual(
    [lateAsk.code, lateAsk.details.reason, lateAsk.details.closedYears],
    ['BUSINESS_RULE_VIOLATION', 'PARTNERS_YEAR_CLOSED', ['2025-12-31']],
    'a guaranteed payment drafted before the close: refused at request'
  );
  t.equal(
    lateAsk.message,
    `Journal Entry ${early.name} is dated 2025-12-05, in the year to 2025-12-31, which is closed. Its close moved the year's result and the partners' drawings into their capital by their shares, and this entry would change them afterwards, so it can't be posted. If it belongs to that year, an approver cancels the close, approves this entry, then closes the year again. If its date is wrong, date it correctly and ask for approval again. Nothing was requested.`,
    'relayed as core says it'
  );
  const lateApprove = (await handleApprovalsRequest(
    {
      method: 'POST',
      id: askedReq.approval.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'checked (synthetic)',
      },
      headers: auth,
    },
    { getFyo: () => f }
  )) as { status: number; payload: Any };
  t.deepEqual(
    [
      lateApprove.status >= 400,
      lateApprove.payload.details?.reason,
      String(lateApprove.payload.error ?? lateApprove.payload.message).endsWith(
        'Nothing was posted.'
      ),
      await f.getValue('JournalEntry', asked.name, 'submitted'),
    ],
    [true, 'PARTNERS_YEAR_CLOSED', true, false],
    'a distribution asked before the close: the owner’s approve is refused; nothing posted'
  );
  for (const [tool, more] of [
    ['draft_partner_distribution', {}],
    ['draft_partner_contribution', {}],
    ['draft_guaranteed_payment', { kind: 'services' }],
  ] as [string, Record<string, unknown>][]) {
    const closed = await fails(f, tool, {
      party: A,
      amount: '100',
      date: '2025-12-20',
      bankAccount: bank,
      ...more,
    });
    t.deepEqual(
      [closed.code, closed.details.reason, closed.details.closedYears],
      ['BUSINESS_RULE_VIOLATION', 'PARTNERS_YEAR_CLOSED', ['2025-12-31']],
      `${tool} dated in the closed year: refused before drafting`
    );
  }
  const closed = await fails(f, 'draft_partner_distribution', {
    party: A,
    amount: '100',
    date: '2025-12-20',
    bankAccount: bank,
  });
  t.equal(
    closed.message,
    "A distribution to Partner A (sample) is dated 2025-12-20, in the year to 2025-12-31, which is closed. Its close moved the year's result and the partners' drawings into their capital by their shares, and it would change them afterwards, so it can't be drafted. If it belongs to that year, an approver cancels the close first; then draft it, have it approved, and close the year again. If its date is wrong, draft it with the right date. Nothing was drafted.",
    'agent r209: core r117’s sentence, the drafting-stage ending (Product/UX on words-r209)'
  );
  const after = await write(f, 'draft_partner_distribution', {
    party: A,
    amount: '100',
    date: '2026-01-05',
    bankAccount: bank,
  });
  t.equal(after.submitted, false, 'after the closed year: drafted');
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  if (prevToken === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = prevToken;
  t.end();
});
