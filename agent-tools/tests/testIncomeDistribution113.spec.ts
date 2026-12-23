/**
 * Pacioli (#113 C4, task i113; plan team/task/i113/plan.md): a cooperative's
 * year's income distribution.
 *
 * - The plan's worked example, pinned: 100,000,000 after tax, 60,000,000
 *   from members and 40,000,000 from others; two funds (the indivisible
 *   first); by use 70% and by capital (capital-days) 30%; others' income by
 *   capital; the members' amounts and the funds add up exactly.
 * - The draft: Dr 4211 / Cr each fund / Cr payable to members per member;
 *   dated after the year; C3's refusal doesn't fire on it.
 * - At posting: DISTRIBUTION_STALE when the books changed after the draft;
 *   a current one posts; a second is refused.
 * - Edges: a loss (DISTRIBUTION_LOSS), no marked invoices (all external, by
 *   the charter's basis, here by use), an associate gets no use share, a
 *   member who left keeps their capital-days, 7 members add up exactly,
 *   not a cooperative.
 * Synthetic companies and parties only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { parseCalendarDate } from 'utils/dates';
import { charterChanges } from 'models/cooperative/cooperative';
import {
  capitalDaysByMember,
  fractionPercent,
} from 'models/cooperative/distribution';
import { decideApproval, newestFirst } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { recordCooperativeMember, setCooperativeCharter } from '../cooperative';
import { saveCooperativeSplit } from '../cooperativeSplit';
import { handleViewRequest } from '../viewHttp';
import { companyToday } from 'models/companyTimeZone';
import { handleApprovalsRequest, shownStatusOf } from '../approverHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-distribution-113';
const A = 'Thành viên A (synthetic)';
const B = 'Thành viên B (synthetic)';
const C = 'Thành viên C (synthetic)';
const X = 'Khách X (synthetic)';
const S = 'Nhà cung cấp S (synthetic)';
const ITEM = 'Phân bón (synthetic)';
const FUND = 'Quỹ đầu tư phát triển';
const RESERVE = 'Quỹ dự phòng';
const owner = {
  approverId: 'Chủ nhiệm HTX Mẫu (synthetic)',
  approverKind: 'human' as const,
  reason: 'Đại hội thành viên (synthetic)',
};
const opened: Fyo[] = [];

async function company(organizationType = 'cooperative', extra: string[] = []) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `HTX Phân Phối ${opened.length} (synthetic)`,
    bankName: 'NH Mẫu',
    country: 'Vietnam',
    organizationType,
    fiscalYearStart: '2026-01-01',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const name of [A, B, C, X, S, ...extra])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  opened.push(fyo);
  return fyo;
}

async function codes(fyo: Fyo) {
  const code = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) code.set(String(r.accountNumber), String(r.name));
  return (c: string) => code.get(c)!;
}

function harness(fyo: Fyo, prefix: string) {
  let seq = 0;
  const who = { agentId: 'coop-agent', reason: 'distribution test' };
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `${prefix}-${tool}-${++seq}`,
      ...who,
      ...input,
    });
  const refused = async (
    tool: string,
    input: Record<string, unknown>,
    asWrite = true
  ) => {
    try {
      await (asWrite ? write(tool, input) : read(tool, input));
    } catch (err) {
      return err as AgentToolError;
    }
    throw new Error(`${tool} was not refused`);
  };
  const approve = async (schemaName: string, name: string) => {
    const req = await write('request_approval', { schemaName, name });
    await decideApproval(
      fyo,
      req.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
  };
  const post = async (schemaName: string, name: string) => {
    await approve(schemaName, name);
    return write('submit_document', { schemaName, name });
  };
  const je = async (date: string, lines: Any[]) => {
    const d = await write('create_draft_journal_entry', { date, lines });
    await post('JournalEntry', d.name);
    return d.name as string;
  };
  return { read, write, refused, approve, post, je };
}

async function invoice(
  fyo: Fyo,
  h: ReturnType<typeof harness>,
  kind: 'sales' | 'purchase',
  party: string,
  day: string,
  rate: number
) {
  const sales = kind === 'sales';
  const acc = await codes(fyo);
  if (!(await fyo.db.exists(ModelNameEnum.Item, ITEM)))
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name: ITEM,
        for: 'Both',
        itemType: 'Product',
        incomeAccount: acc('5111'),
        expenseAccount: acc('6422'),
      })
      .sync();
  const doc = fyo.doc.getNewDoc(
    sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
    {
      party,
      account: acc(sales ? '131' : '331'),
      date: parseCalendarDate(day),
      items: [{ item: ITEM, rate: fyo.pesa(rate), quantity: 1 }],
    } as DocValueMap
  );
  await doc.runFormulas();
  await doc.sync();
  await h.post(doc.schemaName, String(doc.name));
  return doc;
}

async function charter(
  fyo: Fyo,
  over: Record<string, unknown> = {}
): Promise<void> {
  await setCooperativeCharter(fyo, {
    date: '2026-01-01',
    kind: 'cooperative',
    funds: [
      { name: RESERVE, fromMembersPercent: '5', fromOthersPercent: '5' },
      {
        name: FUND,
        fromMembersPercent: '20',
        fromOthersPercent: '10',
        indivisible: true,
      },
    ],
    useSharePercent: '70',
    externalBasis: 'capital',
    useMeasure: 'sales',
    ...owner,
    ...over,
  } as Any);
}

/** An official member's written agreement is from the day they join. */
async function member(
  fyo: Fyo,
  action: string,
  party: string,
  date: string,
  kind?: string
) {
  const recorded = await recordCooperativeMember(fyo, {
    action,
    party,
    date,
    ...(kind ? { kind } : {}),
    ...owner,
  } as Any);
  if (action === 'admit' && kind === 'official')
    await saveCooperativeSplit(
      fyo,
      { memberAgreement: { party, began: date } },
      owner
    );
  return recorded;
}

/** The owner's basis for management costs: here, by revenue. */
const byRevenue = (fyo: Fyo, withMembers: string, all: string) =>
  saveCooperativeSplit(
    fyo,
    {
      cooperativeYear: {
        fiscalYear: '2026',
        kind: 'management-basis',
        basis: {
          numerator: withMembers,
          denominator: all,
          words: 'theo doanh thu (synthetic)',
        },
      },
    },
    owner
  );

/** The plan's example: A, B, C; 600M with members, 400M with others; 900M costs. */
async function example() {
  const fyo = await company();
  const h = harness(fyo, `ex${opened.length}`);
  await charter(fyo);
  await member(fyo, 'admit', A, '2026-01-01', 'official');
  await member(fyo, 'admit', C, '2026-01-01', 'associate-capital');
  await member(fyo, 'admit', B, '2026-07-01', 'official');
  await member(fyo, 'leave', C, '2026-04-01');
  const acc = await codes(fyo);
  const capital = acc('4111-01');
  const bank = acc('1121');
  const contribute = (party: string, day: string, amount: string) =>
    h.je(day, [
      { account: bank, debit: amount },
      { account: capital, credit: amount, party },
    ]);
  await contribute(A, '2026-01-01', '100000000');
  await contribute(C, '2026-01-01', '30000000');
  await h.je('2026-04-01', [
    { account: capital, debit: '30000000', party: C },
    { account: bank, credit: '30000000' },
  ]);
  await contribute(B, '2026-07-01', '50000000');
  await invoice(fyo, h, 'sales', A, '2026-03-10', 400000000);
  await invoice(fyo, h, 'sales', B, '2026-08-10', 200000000);
  await invoice(fyo, h, 'sales', X, '2026-09-10', 400000000);
  await h.je('2026-12-20', [
    { account: acc('6422'), debit: '900000000' },
    { account: bank, credit: '900000000' },
  ]);
  await byRevenue(fyo, '600', '1000');
  return { fyo, h, acc };
}

test('setup', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

test('C4: the plan’s worked example, exact to the đồng', async (t) => {
  const { fyo, h } = await example();
  const d = await h.read('get_income_distribution', { fiscalYear: '2026' });
  t.equal(d.incomeAfterTax, '100000000', 'income after tax');
  t.equal(d.fromMembers, '60000000', 'from members: 600M − 900M × 60%');
  t.equal(d.fromOthers, '40000000', 'from others: 400M − 900M × 40%');
  t.deepEqual(
    d.funds.map((f: Any) => [f.name, f.fromMembers, f.fromOthers, f.amount]),
    [
      [FUND, '12000000', '4000000', '16000000'],
      [RESERVE, '3000000', '2000000', '5000000'],
    ],
    'the indivisible fund first, each its share of each side'
  );
  t.equal(d.fromMembersLeft, '45000000');
  t.equal(d.fromMembersByUse, '31500000', 'by use 70%');
  t.equal(d.fromMembersByCapital, '13500000', 'by capital 30%');
  t.equal(d.fromOthersByCapital, '34000000', 'others’ rest by capital');
  t.equal(d.totalUse, '600000000');
  t.equal(d.totalCapitalDays, '48400000000', '100M×365 + 50M×184 + 30M×90');
  const by = new Map(d.members.map((m: Any) => [m.party, m]));
  const pick = (p: string) => {
    const m = by.get(p) as Any;
    return [m.memberKind, m.use, m.capitalDays, m.byUse, m.byCapital, m.total];
  };
  t.deepEqual(
    pick(A),
    [
      'official',
      '400000000',
      '36500000000',
      '21000000',
      '35821281',
      '56821281',
    ],
    'A: 10,180,785 + 25,640,496 by capital'
  );
  t.deepEqual(
    pick(B),
    ['official', '200000000', '9200000000', '10500000', '9028926', '19528926'],
    'B: one đồng each side by largest remainder'
  );
  t.deepEqual(
    pick(C),
    ['left', '0', '2700000000', '0', '2649793', '2649793'],
    'C: an associate who left keeps their capital-days and gets no use share'
  );
  const sum =
    d.funds.reduce((s: bigint, f: Any) => s + BigInt(f.amount), 0n) +
    d.members.reduce((s: bigint, m: Any) => s + BigInt(m.total), 0n);
  t.equal(sum, 100000000n, 'the funds and members add up exactly');
  t.deepEqual(
    (by.get(A) as Any).useFraction,
    { numerator: '2', denominator: '3' },
    'exact fractions'
  );
  t.ok(
    d.words[0].startsWith("Distributing 2026's income after tax: ") &&
      d.words[0].endsWith(' (preview).'),
    d.words[0]
  );
  t.ok(d.words.includes('Capital-days are capital held × days held.'));
  const aWords = (by.get(A) as Any).words as string;
  t.ok(
    aWords.startsWith(`${A}: by use `) &&
      aWords.includes(
        '(36,500,000,000 of 48,400,000,000 capital-days, 75.4132%)'
      ) &&
      aWords.includes('66.6667%'),
    aWords
  );
  t.ok(
    !d.words.join(' ').includes('đồng'),
    'the app’s money format, no literal đồng'
  );
  t.ok(
    d.words[d.words.length - 1].startsWith(
      "The funds and members' shares add up to "
    )
  );
  t.ok(d.notes[0].includes('A preview until a Vietnamese accountant'));
  t.end();
});

test('C4: the draft, stale at posting, then posted once', async (t) => {
  const { fyo, h, acc } = await example();
  const early = await h.refused('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2026-12-31',
  });
  t.equal(early.details?.reason, 'DISTRIBUTION_DATE', early.message);

  const draft = await h.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  const je = await fyo.doc.getDoc('JournalEntry', draft.name);
  t.equal(je.referenceNumber, 'Income distribution 2026');
  t.ok(
    typeof je.remarkEn === 'string' &&
      je.remarkEn.includes('100,000,000') &&
      !je.remarkEn.includes('100.000.000'),
    `the English copy has the income in English number form: ${je.remarkEn}`
  );
  const funds = (await charterChanges(fyo))[0].funds;
  const fundAcc = (n: string) => funds.find((f) => f.name === n)!.account;
  const rows = (je.accounts as Any[]).map((r) => [
    r.account,
    r.party ?? null,
    r.debit.float,
    r.credit.float,
  ]);
  const payable = acc('3388-01');
  t.deepEqual(
    rows,
    [
      [acc('4211'), null, 100000000, 0],
      [fundAcc(FUND), null, 0, 16000000],
      [fundAcc(RESERVE), null, 0, 5000000],
      [payable, A, 0, 56821281],
      [payable, B, 0, 19528926],
      [payable, C, 0, 2649793],
    ],
    'Dr 4211 / Cr funds / Cr payable to members, one row per member'
  );
  t.ok(
    draft.notes.some((n: string) => n.includes('year start for 2027-01-01')),
    'the year start not posted is listed'
  );

  // Approved while current (task g113: a stale one's approve is refused at
  // the decision); then the books change: one more sale to A.
  await h.approve('JournalEntry', draft.name);
  await invoice(fyo, h, 'sales', A, '2026-12-28', 10000000);
  const moved = await h.refused(
    'get_income_distribution',
    { fiscalYear: '2026' },
    false
  );
  t.deepEqual(
    (moved.details?.pending as Any[]).map((p) => [p.why, p.amount]),
    [['basis-moved', '-900000000']],
    'the basis was stated on the books before that sale'
  );
  await byRevenue(fyo, '610', '1010');
  const stale = await h.refused('submit_document', {
    schemaName: 'JournalEntry',
    name: draft.name,
  });
  t.equal(stale.details?.reason, 'DISTRIBUTION_STALE');
  t.ok(
    /^The members' shares have changed since this draft: the year's income after tax is now ₫ 110\.000\.000,00, not ₫ 100\.000\.000,00\. Discard it, then draft it again\.$/.test(
      stale.message
    ),
    stale.message
  );
  t.notOk(
    (await fyo.doc.getDoc('JournalEntry', draft.name)).submitted,
    'still a draft'
  );
  await h.write('discard_draft', {
    schemaName: 'JournalEntry',
    name: draft.name,
  });

  // The year is closed (511/642 to 911, 911 to 4212): the closing
  // entries are left out, so the income after tax stays 110,000,000.
  const closing = await h.write('create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  const closingNames = ((closing.drafts ?? closing.entries ?? []) as Any[]).map(
    (e) => String(e.name ?? e)
  );
  t.ok(closingNames.length >= 1, `closing drafts: ${closingNames.join(', ')}`);
  for (const name of closingNames) await h.post('JournalEntry', name);
  t.equal(
    (await h.read('get_income_distribution', { fiscalYear: '2026' }))
      .incomeAfterTax,
    '110000000',
    'closing entries left out'
  );

  const again = await h.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  await h.post('JournalEntry', again.name);
  const posted = await fyo.doc.getDoc('JournalEntry', again.name);
  t.ok(posted.submitted, 'a current distribution posts');
  const owed = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['party', 'credit'],
    filters: { account: payable, reverted: false },
  })) as Any[];
  t.deepEqual(
    owed
      .map((r) => [r.party, Number(r.credit)])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    [
      [A, 62641144],
      [B, 21315707],
      [C, 2899584],
    ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    'each member’s amount payable to them, at the year as it is now'
  );
  const second = await h.refused('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-20',
  });
  t.equal(second.details?.reason, 'DISTRIBUTION_POSTED', second.message);
  t.end();
});

test('issue 329: the note when 4211 has the wrong amount, or an uncertain one', async (t) => {
  const { h } = await example();
  const close = await h.write('create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  for (const e of close.entries as Any[])
    if (e.purpose === 'yearStart')
      await h.write('discard_draft', {
        schemaName: 'JournalEntry',
        name: e.journalEntry.name,
      });
    else await h.post('JournalEntry', e.journalEntry.name);
  const hand = async (date: string, amount: string) => {
    const { name } = await h.write('create_draft_journal_entry', {
      date,
      userRemark: 'synthetic, by hand',
      lines: [
        { account: '4212', debit: amount },
        { account: '4211', credit: amount },
      ],
    });
    await h.post('JournalEntry', name);
    return name as string;
  };
  const note = async () =>
    (
      (
        await h.write('draft_income_distribution', {
          fiscalYear: '2026',
          date: '2027-02-15',
        })
      ).notes as string[]
    ).find((n) => n.includes('year start for 2027-01-01'));

  const part = await hand('2027-01-01', '20000000');
  const wrong = await note();
  t.ok(
    wrong?.includes(
      "moved 20000000.00, not last year's result, 100000000.00"
    ) && wrong.includes(part),
    `wrong: ${wrong}`
  );
  const later = await hand('2027-01-10', '30000000');
  const unsure = await note();
  t.ok(
    unsure?.includes("isn't certain") &&
      unsure.includes(later) &&
      unsure.includes('ask the accountant first'),
    `uncertain: ${unsure}`
  );
  const start = await h.write('create_draft_closing_entries', {
    toDate: '2026-12-31',
    yearStartOnly: true,
    notYearStart: [later],
  });
  await h.post('JournalEntry', start.drafts[0].name);
  t.equal(await note(), undefined, 'the right amount moved: no note');
});

test('C4: a member’s share changing after the draft is stale too', async (t) => {
  const { fyo, h, acc } = await example();
  const draft = await h.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  await h.approve('JournalEntry', draft.name);
  // B puts in more capital in the year (backdated): the capital split moves.
  await h.je('2026-10-01', [
    { account: acc('1121'), debit: '20000000' },
    { account: acc('4111-01'), credit: '20000000', party: B },
  ]);
  const stale = await h.refused('submit_document', {
    schemaName: 'JournalEntry',
    name: draft.name,
  });
  t.equal(stale.details?.reason, 'DISTRIBUTION_STALE');
  t.ok(
    stale.message.includes(`${A}'s share is now `),
    `names the member: ${stale.message}`
  );
  t.end();
});

test('C4: two drafts of one year: the second is refused at posting', async (t) => {
  const { h } = await example();
  const one = await h.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  const two = await h.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-16',
  });
  await h.approve('JournalEntry', two.name);
  await h.post('JournalEntry', one.name);
  const r = await h.refused('submit_document', {
    schemaName: 'JournalEntry',
    name: two.name,
  });
  t.equal(r.details?.reason, 'DISTRIBUTION_STALE');
  t.equal(
    r.message,
    `2026's distribution is already posted (${one.name}), so this draft can't post as well. Discard it.`
  );
  t.equal(r.details?.kind, 'posted');
  t.end();
});

test('C4: funds never share an account (C1 refuses a name twice)', async (t) => {
  // Each fund's account is made from its name (ensureFundAccount), so the
  // stale check's per-account fund amounts rely on this refusal.
  const fyo = await company();
  const SAME = 'Quỹ chung (synthetic)';
  try {
    await charter(fyo, {
      funds: [
        { name: SAME, fromMembersPercent: '5', fromOthersPercent: '5' },
        { name: SAME, fromMembersPercent: '10', fromOthersPercent: '10' },
      ],
    });
    t.fail('the charter took one fund name twice');
  } catch (e) {
    t.ok(/is named twice/.test((e as Error).message), (e as Error).message);
  }
  t.end();
});

test('C4: a loss distributes nothing (DISTRIBUTION_LOSS)', async (t) => {
  const fyo = await company();
  const h = harness(fyo, 'loss');
  await charter(fyo);
  await member(fyo, 'admit', A, '2026-01-01', 'official');
  const acc = await codes(fyo);
  await invoice(fyo, h, 'sales', A, '2026-03-10', 1000000);
  // Drafted (and approved) while the year still had income; the costs
  // come in after.
  const draft = await h.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  await h.approve('JournalEntry', draft.name);
  await h.je('2026-12-20', [
    { account: acc('6422'), debit: '3500000' },
    { account: acc('1121'), credit: '3500000' },
  ]);
  const r = await h.refused(
    'get_income_distribution',
    { fiscalYear: '2026' },
    false
  );
  t.equal(r.details?.reason, 'DISTRIBUTION_LOSS');
  t.ok(
    /^2026 ends in a loss of ₫ 2\.500\.000,00, so there is nothing to distribute\. The loss is carried forward \(Art\. 89\)\.$/.test(
      r.message
    ),
    r.message
  );
  t.ok(!r.message.includes('đồng'), 'no literal đồng');

  // The draft from before the costs can't post, and doesn't say to draft again.
  const stale = await h.refused('submit_document', {
    schemaName: 'JournalEntry',
    name: draft.name,
  });
  t.equal(stale.details?.reason, 'DISTRIBUTION_STALE');
  t.equal(stale.details?.kind, 'refused');
  t.equal(
    stale.message,
    "This draft can't post: 2026 ends in a loss of ₫ 2.500.000,00, so there is nothing to distribute. The loss is carried forward (Art. 89). Discard it."
  );
  t.end();
});

test('C4: use limited to the charter’s item group', async (t) => {
  const fyo = await company();
  const h = harness(fyo, 'group');
  for (const name of ['Phân bón nhóm (synthetic)', 'Khác (synthetic)'])
    await fyo.doc.getNewDoc(ModelNameEnum.ItemGroup, { name }).sync();
  await charter(fyo, { useMeasureItemGroup: 'Phân bón nhóm (synthetic)' });
  await member(fyo, 'admit', A, '2026-01-01', 'official');
  await member(fyo, 'admit', B, '2026-01-01', 'official');
  const acc = await codes(fyo);
  await h.je('2026-01-01', [
    { account: acc('1121'), debit: '10000000' },
    { account: acc('4111-01'), credit: '10000000', party: A },
  ]);
  for (const [name, group] of [
    ['Phân bón X (synthetic)', 'Phân bón nhóm (synthetic)'],
    ['Lúa giống (synthetic)', 'Khác (synthetic)'],
  ])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        for: 'Both',
        itemType: 'Product',
        itemGroup: group,
        incomeAccount: acc('5111'),
        expenseAccount: acc('6422'),
      })
      .sync();
  const sell = async (party: string, lines: [string, number][]) => {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party,
      account: acc('131'),
      date: parseCalendarDate('2026-05-01'),
      items: lines.map(([item, rate]) => ({
        item,
        rate: fyo.pesa(rate),
        quantity: 1,
      })),
    } as DocValueMap);
    await doc.runFormulas();
    await doc.sync();
    await h.post(doc.schemaName, String(doc.name));
  };
  await sell(A, [
    ['Phân bón X (synthetic)', 1000000],
    ['Lúa giống (synthetic)', 9000000],
  ]);
  await sell(B, [['Phân bón X (synthetic)', 3000000]]);
  const d = await h.read('get_income_distribution', { fiscalYear: '2026' });
  const use = new Map((d.members as Any[]).map((m) => [m.party, m.use]));
  t.equal(use.get(A), '1000000', 'only the group’s lines count');
  t.equal(use.get(B), '3000000');
  t.equal(d.totalUse, '4000000');
  t.end();
});

test('C4: no marked invoices: all from others, by the charter’s basis (use)', async (t) => {
  const fyo = await company();
  const h = harness(fyo, 'ext');
  await charter(fyo, { externalBasis: 'use' });
  await member(fyo, 'admit', A, '2026-01-01', 'official');
  await member(fyo, 'admit', B, '2026-01-01', 'official');
  const acc = await codes(fyo);
  await h.je('2026-01-01', [
    { account: acc('1121'), debit: '10000000' },
    { account: acc('4111-01'), credit: '10000000', party: A },
  ]);
  await invoice(fyo, h, 'sales', X, '2026-03-10', 7000000);
  const d = await h.read('get_income_distribution', { fiscalYear: '2026' });
  t.equal(d.fromMembers, '0');
  t.equal(d.fromOthers, '7000000');
  t.ok(
    d.notes.some((n: string) => n.includes('No sales are marked')),
    'said'
  );
  // 10% + 5% funds; nobody used: the use basis falls back to capital.
  t.equal(d.fromOthersLeft, '5950000');
  t.equal(d.fromOthersByCapital, '5950000', 'no use: by capital, listed');
  t.ok(d.notes.some((n: string) => n.includes('no member has any this year')));
  t.equal((d.members as Any[]).find((m) => m.party === A).total, '5950000');
  // task d113 (Product/UX S3-5): the same, as codes for the page.
  t.deepEqual(
    d.fallbacks,
    [{ code: 'NO_MEMBER_SALES' }, { code: 'OTHERS_BY_CAPITAL' }],
    'fallbacks as codes'
  );
  t.end();
});

test('C4: seven members with remainders add up exactly; capital-days by day', async (t) => {
  const seven = [1, 2, 3, 4, 5, 6, 7].map((i) => `Thành viên ${i} (synthetic)`);
  const fyo = await company('cooperative', seven);
  const h = harness(fyo, 'seven');
  await charter(fyo);
  for (const [i, p] of seven.entries())
    await member(fyo, 'admit', p, `2026-0${1 + (i % 6)}-0${1 + i}`, 'official');
  const acc = await codes(fyo);
  for (const [i, p] of seven.entries()) {
    const day = `2026-0${1 + (i % 6)}-0${1 + i}`;
    await h.je(day, [
      { account: acc('1121'), debit: String(1000003 * (i + 1)) },
      { account: acc('4111-01'), credit: String(1000003 * (i + 1)), party: p },
    ]);
    await invoice(fyo, h, 'sales', p, '2026-09-01', 333333 * (i + 2));
  }
  await invoice(fyo, h, 'sales', X, '2026-09-02', 1234567);
  const d = await h.read('get_income_distribution', { fiscalYear: '2026' });
  const sum =
    d.funds.reduce((s: bigint, f: Any) => s + BigInt(f.amount), 0n) +
    d.members.reduce((s: bigint, m: Any) => s + BigInt(m.total), 0n);
  t.equal(sum, BigInt(d.incomeAfterTax), `exact: ${d.incomeAfterTax}`);
  t.equal(d.members.length, 7);
  t.ok(
    d.members.every(
      (m: Any) => BigInt(m.byUse) > 0n && BigInt(m.byCapital) > 0n
    ),
    'each has both parts'
  );

  // capitalDaysByMember: a row on the day counts that day.
  const cd = await capitalDaysByMember(
    fyo,
    acc('4111-01'),
    '2026-01-01',
    '2026-12-31',
    0
  );
  t.equal(cd.by.get(seven[0]), 1000003n * 365n, 'from 01-01: 365 days');
  t.equal(fractionPercent({ n: 1n, d: 3n }), '33.3333%');
  t.equal(fractionPercent({ n: 1n, d: 2n }), '50%');
  t.end();
});

test('C4: not a cooperative', async (t) => {
  const fyo = await company('tt133');
  const h = harness(fyo, 'notcoop');
  const r = await h.refused(
    'get_income_distribution',
    { fiscalYear: '2026' },
    false
  );
  t.equal(r.details?.reason, 'NOT_A_COOPERATIVE', r.message);
  t.end();
});

const decision = (d: 'approve' | 'reject') => ({
  decision: d,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
});

/** task g113: an approve refused at the decision, its error. */
async function approveRefused(fyo: Fyo, id: string): Promise<AgentToolError> {
  try {
    await decideApproval(fyo, id, decision('approve'), APPROVER_TOKEN);
  } catch (e) {
    return e as AgentToolError;
  }
  throw new Error(`approving ${id} was recorded`);
}

/** task d113: GET /api/view/income-distribution, as the page reads it. */
async function page(fyo: Fyo, query: Record<string, string> = {}) {
  const r = (await handleViewRequest(
    {
      method: 'GET',
      route: 'income-distribution' as Any,
      params: {},
      query,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
  return r.payload.incomeDistribution;
}

test('task d113: the page’s read: the figures, the draft, stale with its fact, then posted', async (t) => {
  const { fyo, h, acc } = await example();
  const p0 = await page(fyo, { year: '2026' });
  const { posted, ...d } = await h.read('get_income_distribution', {
    fiscalYear: '2026',
  });
  t.deepEqual(posted, [], 'the tool also says what is posted (issue 265)');
  t.deepEqual(p0.distribution, d, 'the figures, as the tool answers them');
  t.deepEqual(d.fallbacks, [], 'the worked example: no fallback');
  t.deepEqual(
    [p0.fiscalYear, p0.fromDate, p0.toDate, p0.refusal, p0.entries],
    ['2026', '2026-01-01', '2026-12-31', null, []],
    'not drafted yet'
  );
  t.equal(p0.currency, 'VND');
  t.deepEqual(
    p0.years.find((y: Any) => y.year === '2026'),
    { year: '2026', fromDate: '2026-01-01', toDate: '2026-12-31' },
    'each year with its dates'
  );
  t.equal(
    p0.inProgress,
    (await companyToday(fyo)) <= '2026-12-31',
    'in progress until the company’s today passes its end'
  );

  const draft = await h.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  const req = await h.write('request_approval', {
    schemaName: 'JournalEntry',
    name: draft.name,
  });
  const p1 = await page(fyo, { year: '2026' });
  t.deepEqual(
    p1.entries,
    [
      {
        name: draft.name,
        date: '2027-01-15',
        status: 'draft',
        approval: { id: req.approval.id, status: 'pending' },
        stale: null,
      },
    ],
    'the draft, current, waiting for approval'
  );
  const a1 = await h.read('get_approval', { id: req.approval.id });
  t.equal(a1.distributionStale, undefined, 'a current draft: no stale line');
  t.notEqual(a1.effectiveStatus, 'stale');

  // B puts in more capital in the year: the members' shares move.
  await h.je('2026-10-01', [
    { account: acc('1121'), debit: '20000000' },
    { account: acc('4111-01'), credit: '20000000', party: B },
  ]);
  const p2 = await page(fyo, { year: '2026' });
  const stale = p2.entries[0].stale;
  t.equal(stale?.kind, 'changed');
  t.deepEqual(
    [stale?.fact.what, stale?.fact.name],
    ['member', A],
    'the first member whose share moved'
  );
  t.ok(
    /^\d+$/.test(stale?.fact.now) && /^\d+$/.test(stale?.fact.was),
    `amounts as decimal strings: ${stale?.fact.now} / ${stale?.fact.was}`
  );
  t.notEqual(stale?.fact.now, stale?.fact.was);
  t.ok(stale?.why.startsWith(`${A}'s share is now `), stale?.why);

  // The Approvals page says so before posting (list and detail).
  const a2 = await h.read('get_approval', { id: req.approval.id });
  t.equal(a2.effectiveStatus, 'stale', 'the detail: stale');
  t.deepEqual(
    a2.distributionStale,
    { ...stale, fiscalYear: '2026' },
    'the detail: the same facts as the page'
  );
  const listed = (
    (
      await handleApprovalsRequest(
        {
          method: 'GET',
          query: {},
          body: undefined,
          headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
        } as Any,
        { getFyo: () => fyo }
      )
    ).payload as Any
  ).approvals.find((x: Any) => x.id === req.approval.id);
  t.deepEqual(
    [listed?.effectiveStatus, listed?.distributionStale?.fact],
    ['stale', stale.fact],
    'the Approvals list: stale too, with its fact'
  );
  t.equal(
    shownStatusOf(listed),
    'out-of-date',
    'its badge: out of date, not changed since request'
  );

  // task g113 (d113 FU 4): approving it is refused at the decision, with
  // the same why (posting would refuse DISTRIBUTION_STALE).
  const refused = await approveRefused(fyo, req.approval.id);
  t.equal(refused.code, 'APPROVAL_STALE');
  t.ok(refused.message.includes(stale.why), refused.message);

  // Product/UX d113-2 S3-1: no redraft yet: the way out is to draft again.
  const a3 = await h.read('get_approval', { id: req.approval.id });
  t.equal(a3.distributionStale?.replacedBy, undefined, 'no newer draft yet');

  // Redrafted while the old one is still there: the old approval names the
  // new draft and its approval, so nobody asks for a third.
  const again = await h.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-16',
  });
  const req2 = await h.write('request_approval', {
    schemaName: 'JournalEntry',
    name: again.name,
  });
  const a4 = await h.read('get_approval', { id: req.approval.id });
  t.deepEqual(
    a4.distributionStale?.replacedBy,
    { entry: again.name, approvalId: req2.approval.id },
    'the stale approval names the redraft and its approval'
  );
  t.equal(
    (await h.read('get_approval', { id: req2.approval.id })).distributionStale,
    undefined,
    'the redraft itself: current'
  );

  // The old one rejected and discarded, the new one posted.
  await decideApproval(
    fyo,
    req.approval.id,
    decision('reject'),
    APPROVER_TOKEN
  );
  await h.write('discard_draft', {
    schemaName: 'JournalEntry',
    name: draft.name,
  });
  await decideApproval(
    fyo,
    req2.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  await h.write('submit_document', {
    schemaName: 'JournalEntry',
    name: again.name,
  });
  const p3 = await page(fyo, { year: '2026' });
  t.deepEqual(
    p3.entries.map((e: Any) => [e.name, e.status, e.approval, e.stale]),
    [[again.name, 'posted', null, null]],
    'posted; the discarded draft is gone'
  );

  // The books move after posting: the posted entry says what changed.
  await h.je('2026-11-01', [
    { account: acc('1121'), debit: '10000000' },
    { account: acc('4111-01'), credit: '10000000', party: A },
  ]);
  const p4 = await page(fyo, { year: '2026' });
  t.equal(p4.entries[0].stale?.kind, 'changed', 'posted, books moved');
  t.equal(p4.entries[0].stale?.fact.what, 'member');
  t.end();
});

test('task d113: the page’s read: a loss, as a refusal with its loss; a draft from before it stale as refused', async (t) => {
  const fyo = await company();
  const h = harness(fyo, 'pgloss');
  await charter(fyo);
  await member(fyo, 'admit', A, '2026-01-01', 'official');
  const acc = await codes(fyo);
  await invoice(fyo, h, 'sales', A, '2026-03-10', 1000000);
  const draft = await h.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  await h.je('2026-12-20', [
    { account: acc('6422'), debit: '3500000' },
    { account: acc('1121'), credit: '3500000' },
  ]);
  const p = await page(fyo, { year: '2026' });
  t.equal(p.distribution, null);
  t.deepEqual(
    [p.refusal?.code, p.refusal?.loss],
    ['DISTRIBUTION_LOSS', '2500000'],
    'LOSS with its amount'
  );
  t.ok(!/Nothing was drafted/.test(p.refusal.message), p.refusal.message);
  t.deepEqual(
    p.entries[0].stale?.fact,
    { what: 'refused', code: 'DISTRIBUTION_LOSS', loss: '2500000' },
    'the draft: stale, the year now refuses'
  );
  t.equal(p.entries[0].name, draft.name);

  // No charter yet in another company: NO_CHARTER; the default year.
  const bare = await company();
  const q = await page(bare);
  t.equal(q.refusal?.code, 'DISTRIBUTION_NO_CHARTER');
  t.ok(/^\d{4}$/.test(q.fiscalYear), `default year ${q.fiscalYear}`);
  t.equal(q.years[0].year >= q.fiscalYear, true, 'latest first');

  // A year that isn't a year: refused as a field.
  const bad = (await handleViewRequest(
    {
      method: 'GET',
      route: 'income-distribution' as Any,
      params: {},
      query: { year: '26' },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as Any;
  t.equal(bad.status, 400, 'year=26 refused');
  t.end();
});

test('task g113: a stale distribution’s approve is refused at the decision; reject stays; the batch says so too', async (t) => {
  const { fyo, h, acc } = await example();
  const draft = await h.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  const req = await h.write('request_approval', {
    schemaName: 'JournalEntry',
    name: draft.name,
  });
  // An ordinary entry drafted beside it, for the batch.
  const other = await h.write('create_draft_journal_entry', {
    date: '2027-01-10',
    lines: [
      { account: acc('6422'), debit: '1000' },
      { account: acc('1121'), credit: '1000' },
    ],
  });
  // B puts in more capital in the year: the members' shares move.
  await h.je('2026-10-01', [
    { account: acc('1121'), debit: '20000000' },
    { account: acc('4111-01'), credit: '20000000', party: B },
  ]);
  const stale = (await page(fyo, { year: '2026' })).entries[0].stale;
  t.equal(stale?.kind, 'changed');

  // Fail-before: on master the approve is recorded; now it is refused.
  const r1 = await approveRefused(fyo, req.approval.id);
  t.equal(r1.code, 'APPROVAL_STALE', 'the close’s code');
  t.equal(
    r1.message,
    `Income distribution ${draft.name} can't be posted: the members' shares have changed since this draft: ${stale.why}. Nothing was approved. Once ${req.approval.id} is rejected, the agent discards ${draft.name} and drafts it again.`,
    'the way out names the redraft'
  );
  t.deepEqual(
    (r1.details as Any)?.distributionStale,
    { ...stale, fiscalYear: '2026' },
    'the facts, as the page’s'
  );
  t.equal(
    (await h.read('get_approval', { id: req.approval.id })).status,
    'pending',
    'nothing was decided'
  );

  // FU 3: in a batch, its not-current line carries distributionStale, and
  // approving the batch is refused too.
  const b = await h.write('request_batch_approval', {
    documents: [
      { schemaName: 'JournalEntry', name: other.name },
      { schemaName: 'JournalEntry', name: draft.name },
    ],
  });
  const shown = await h.read('get_batch_approval', {
    id: b.batch.id,
    checkCurrent: true,
  });
  t.equal(shown.effectiveStatus, 'stale', 'the batch reads stale');
  t.deepEqual(
    (shown.notCurrent ?? []).map((n: Any) => [
      n.name,
      n.status,
      n.distributionStale?.fact,
    ]),
    [[draft.name, 'distribution out of date', stale.fact]],
    'one line: the distribution, with its fact; the ordinary entry current'
  );
  let rb: Any = null;
  try {
    await decideBatch(fyo, b.batch.id, decision('approve'), APPROVER_TOKEN);
  } catch (e) {
    rb = e;
  }
  t.equal(rb?.code, 'APPROVAL_STALE', 'the batch’s approve refused');
  t.deepEqual(
    (rb?.details?.notCurrent ?? []).map((n: Any) => [
      n.name,
      n.distributionStale?.kind,
    ]),
    [[draft.name, 'changed']]
  );
  t.ok(
    rb?.message.includes(`(${stale.why})`) &&
      rb?.message.endsWith(
        `the agent discards ${draft.name}, drafts the year's distribution again and requests a new batch.`
      ),
    rb?.message
  );
  await decideBatch(fyo, b.batch.id, decision('reject'), APPROVER_TOKEN);

  // A newer draft that matches: the way out names it and its approval.
  const again = await h.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-16',
  });
  const req2 = await h.write('request_approval', {
    schemaName: 'JournalEntry',
    name: again.name,
  });
  const r2 = await approveRefused(fyo, req.approval.id);
  t.ok(
    r2.message.endsWith(
      `Once ${req.approval.id} is rejected, the agent discards ${draft.name}; draft ${again.name} already matches the books and takes its place (approval ${req2.approval.id}).`
    ),
    r2.message
  );

  // Rejecting it stays allowed; the page carries the rejected approval
  // (FU 6), the current draft its pending one.
  const rejected = await decideApproval(
    fyo,
    req.approval.id,
    decision('reject'),
    APPROVER_TOKEN
  );
  t.equal(rejected.record.status, 'rejected', 'reject recorded');
  const p = await page(fyo, { year: '2026' });
  t.deepEqual(
    p.entries.map((e: Any) => [e.name, e.approval]),
    [
      [draft.name, { id: req.approval.id, status: 'rejected' }],
      [again.name, { id: req2.approval.id, status: 'pending' }],
    ].sort((x: Any, y: Any) => x[0].localeCompare(y[0])),
    'each draft’s latest approval, a rejected one too'
  );

  // The current one approves as before.
  await decideApproval(
    fyo,
    req2.approval.id,
    decision('approve'),
    APPROVER_TOKEN
  );
  t.equal(
    (await h.read('get_approval', { id: req2.approval.id })).status,
    'approved',
    'a current distribution: approved as before'
  );
  t.end();
});

test('task g113: the decision’s words for a posted year and for a year that now refuses', async (t) => {
  const { fyo, h } = await example();
  const one = await h.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  const two = await h.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-16',
  });
  const req = await h.write('request_approval', {
    schemaName: 'JournalEntry',
    name: two.name,
  });
  await h.post('JournalEntry', one.name);
  const r = await approveRefused(fyo, req.approval.id);
  t.equal(r.code, 'APPROVAL_STALE');
  t.equal(
    r.message,
    `Income distribution ${two.name} can't be posted: 2026's distribution is already posted (${one.name}). Nothing was approved. Once ${req.approval.id} is rejected, the agent discards ${two.name}.`
  );

  const fyo2 = await company();
  const h2 = harness(fyo2, 'g113loss');
  await charter(fyo2);
  await member(fyo2, 'admit', A, '2026-01-01', 'official');
  const acc2 = await codes(fyo2);
  await invoice(fyo2, h2, 'sales', A, '2026-03-10', 1000000);
  const d = await h2.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  const q = await h2.write('request_approval', {
    schemaName: 'JournalEntry',
    name: d.name,
  });
  await h2.je('2026-12-20', [
    { account: acc2('6422'), debit: '3500000' },
    { account: acc2('1121'), credit: '3500000' },
  ]);
  const r2 = await approveRefused(fyo2, q.approval.id);
  t.equal(
    r2.message,
    `Income distribution ${d.name} can't be posted: 2026 ends in a loss of ₫ 2.500.000,00, so there is nothing to distribute. The loss is carried forward (Art. 89). Nothing was approved. Once ${q.approval.id} is rejected, the agent discards ${d.name}.`
  );
  t.equal((r2.details as Any)?.distributionStale?.kind, 'refused');
  t.end();
});

test('task g113 (k113 FU 2): the coop refusals carry the facts a page words them from', async (t) => {
  const fyo = await company();
  const why = async (run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (e) {
      return (e as AgentToolError).details as Any;
    }
    throw new Error('not refused');
  };
  const over = await why(() =>
    charter(fyo, {
      funds: [
        { name: RESERVE, fromMembersPercent: '60', fromOthersPercent: '5' },
        {
          name: FUND,
          fromMembersPercent: '50',
          fromOthersPercent: '10',
          indivisible: true,
        },
      ],
    })
  );
  t.deepEqual(
    [over.reason, over.side, over.percent],
    ['CHARTER_FUNDS_OVER', 'members', 11000]
  );
  const low = await why(() =>
    charter(fyo, {
      funds: [
        {
          name: FUND,
          fromMembersPercent: '20',
          fromOthersPercent: '4',
          indivisible: true,
        },
      ],
    })
  );
  t.deepEqual(
    [low.reason, low.coopKind, low.floor, low.percent],
    ['CHARTER_INDIVISIBLE_LOW', 'cooperative', 500, 400]
  );
  const use = await why(() => charter(fyo, { useSharePercent: '40' }));
  t.deepEqual(
    [use.reason, use.floor, use.percent],
    ['CHARTER_USE_SHARE_LOW', 5100, 4000]
  );
  const twice = await why(() =>
    charter(fyo, {
      funds: [
        { name: FUND, fromMembersPercent: '5', fromOthersPercent: '10' },
        { name: FUND, fromMembersPercent: '5', fromOthersPercent: '10' },
      ],
    })
  );
  t.deepEqual([twice.reason, twice.name], ['CHARTER_FUND_TWICE', FUND]);
  await charter(fyo);
  const taken = await why(() => charter(fyo, { useSharePercent: '80' }));
  t.deepEqual(
    [taken.reason, taken.date, taken.latest],
    ['CHARTER_DATE_TAKEN', '2026-01-01', true]
  );
  await member(fyo, 'admit', A, '2026-01-01', 'official');
  const already = await why(() =>
    member(fyo, 'admit', A, '2026-02-01', 'official')
  );
  t.deepEqual(
    [already.reason, already.party, already.memberKind, already.since],
    ['MEMBER_ALREADY', A, 'official', '2026-01-01']
  );
  const notIn = await why(() => member(fyo, 'leave', B, '2026-02-01'));
  t.deepEqual(
    [notIn.reason, notIn.party, notIn.action],
    ['MEMBER_NOT_ADMITTED', B, 'leave']
  );
  const order = await why(() =>
    member(fyo, 'change', A, '2025-12-01', 'associate-capital')
  );
  t.deepEqual(
    [order.reason, order.party, order.latest],
    ['MEMBER_DATES_ORDER', A, '2026-01-01']
  );
  // Capital posted for A on 2026-03-01: leaving before it is refused.
  const h = harness(fyo, 'g113coop');
  const acc = await codes(fyo);
  await h.je('2026-03-01', [
    { account: acc('1121'), debit: '1000000' },
    { account: acc('4111-01'), credit: '1000000', party: A },
  ]);
  const under = await why(() => member(fyo, 'leave', A, '2026-02-01'));
  t.deepEqual(
    [
      under.reason,
      under.party,
      under.first,
      under.last,
      under.action,
      under.date,
      under.entries?.length,
    ],
    [
      'MEMBER_CHANGE_UNDER_CAPITAL',
      A,
      '2026-03-01',
      '2026-03-01',
      'leave',
      '2026-02-01',
      1,
    ]
  );
  const notCoop = await company('tt133');
  const nc = await why(() =>
    member(notCoop, 'admit', A, '2026-02-01', 'official')
  );
  t.deepEqual(
    [nc.reason, nc.day, nc.vn],
    ['NOT_A_COOPERATIVE', '2026-02-01', true]
  );
  t.end();
});

test('task g113 (d113 FU 10): drafts newest first by creation, not by name as text', (t) => {
  const at = (ms: number) => new Date(Date.UTC(2027, 0, 1) + ms).toISOString();
  t.deepEqual(
    newestFirst([
      { name: 'JV-9999', created: at(0) },
      { name: 'JV-10000', created: at(1) },
    ]).map((r) => r.name),
    ['JV-10000', 'JV-9999'],
    'the later one first, though "JV-9999" > "JV-10000" as text'
  );
  t.deepEqual(
    newestFirst([
      { name: 'JV-10000', created: at(5) },
      { name: 'JV-9999', created: at(5) },
    ]).map((r) => r.name),
    ['JV-10000', 'JV-9999'],
    'the same millisecond: the later number first'
  );
  t.deepEqual(
    newestFirst([
      { name: 'JV-2', created: at(9) },
      { name: 'JV-3', created: at(1) },
    ]).map((r) => r.name),
    ['JV-2', 'JV-3'],
    'creation wins over the name'
  );
  t.end();
});

test('teardown', async (t) => {
  for (const f of opened) await f.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
