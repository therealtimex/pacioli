/**
 * Pacioli (task k113, issue 113 C7 part 1): what a cooperative's owner pages
 * read from the server.
 * - The settings view's members carry capital and share (m113 FU 1).
 * - GET /api/view/member-business answers get_member_business.
 * - GET /api/view/coop-members answers get_members (Product/UX S2-1).
 * - GET /api/view/fixed-assets carries the book of indivisible assets for a
 *   cooperative, and nothing new for another company.
 * - An approval request stores a cooperative's checks with it (display only):
 *   Art. 74's caps for members' capital, Art. 90 on a return, the transfer
 *   rule, and an indivisible asset's disposal (c113 FU 5); none for another
 *   entry or company.
 * Synthetic companies and parties only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { INDIVISIBLE_DISPOSAL_CHECK } from 'models/cooperative/indivisible';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  cooperativeView,
  recordCooperativeMember,
  setCooperativeCharter,
} from '../cooperative';
import { coopChecksOfEntry } from '../coopChecks';
import { handleViewRequest } from '../viewHttp';
import { TRANSFER_NOTE } from '../tools/memberCapital';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-coop-pages-113-0123456789';
const A = 'Thành viên A (synthetic)';
const B = 'Thành viên B (synthetic)';
const C = 'Thành viên C (synthetic)';
const D = 'Khách D (synthetic)';
const owner = {
  approverId: 'Chủ nhiệm HTX (synthetic)',
  approverKind: 'human' as const,
  reason: 'Đại hội (synthetic)',
};
const FUND = 'Quỹ đầu tư phát triển (synthetic)';
const opened: Fyo[] = [];
let seq = 0;

async function company(organizationType: string) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `HTX Trang ${organizationType} ${++seq} (synthetic)`,
    bankName: 'NH Mẫu',
    country: 'Vietnam',
    organizationType,
    fiscalYearStart: '2026-01-01',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const name of [A, B, C, D])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  opened.push(fyo);
  const code = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) code.set(String(r.accountNumber), String(r.name));
  return { fyo, code };
}

function harness(fyo: Fyo) {
  const who = { agentId: 'coop-agent', reason: 'k113 test' };
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `k113-${tool}-${++seq}`,
      ...who,
      ...input,
    });
  const request = async (name: string) =>
    (await write('request_approval', { schemaName: 'JournalEntry', name }))
      .approval;
  const post = async (name: string) => {
    const approval = await request(name);
    await decideApproval(
      fyo,
      approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
    await write('submit_document', { schemaName: 'JournalEntry', name });
    return approval;
  };
  const je = async (date: string, lines: Any[]) => {
    const d = await write('create_draft_journal_entry', { date, lines });
    await post(d.name);
    return d.name as string;
  };
  const view = async (route: string, query: Record<string, string>) =>
    (await handleViewRequest(
      {
        method: 'GET',
        route: route as Any,
        params: {},
        query,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    )) as { status: number; payload: Any };
  return { read, write, request, post, je, view };
}

async function coop() {
  const c = await company('cooperative');
  await setCooperativeCharter(c.fyo, {
    date: '2026-01-01',
    kind: 'cooperative',
    funds: [
      {
        name: FUND,
        fromMembersPercent: '20',
        fromOthersPercent: '10',
        indivisible: true,
      },
    ],
    useSharePercent: '60',
    externalBasis: 'capital',
    useMeasure: 'sales',
    minInternalPercent: '50',
    ...owner,
  } as Any);
  for (const [party, kind] of [
    [A, 'official'],
    [B, 'official'],
    [C, 'associate-capital'],
  ])
    await recordCooperativeMember(c.fyo, {
      action: 'admit',
      party,
      kind,
      date: '2026-01-01',
      ...owner,
    } as Any);
  return c;
}

test('setup', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  t.end();
});

test('settings: each member’s capital and share; the left member’s too', async (t) => {
  const { fyo, code } = await coop();
  const h = harness(fyo);
  const bank = code.get('1121')!;
  for (const [party, amount] of [
    [A, '6000000'],
    [B, '3000000'],
    [C, '1000000'],
  ]) {
    const d = await h.write('draft_member_capital', {
      kind: 'contributed',
      party,
      amount,
      date: '2026-02-01',
      bankAccount: bank,
    });
    await h.post(d.name);
  }
  await recordCooperativeMember(fyo, {
    action: 'leave',
    party: C,
    date: '2026-03-31',
    ...owner,
  } as Any);
  const v = await cooperativeView(fyo, '2026-04-01');
  t.deepEqual(
    v.members.members.map((m) => [m.party, m.capital, m.capitalPercent]),
    [
      [A, '6000000.00', '60%'],
      [B, '3000000.00', '30%'],
    ],
    'members: capital and share of all capital contributed'
  );
  t.deepEqual(
    v.members.left.map((m) => [
      m.party,
      m.lastDay,
      m.capital,
      m.capitalPercent,
    ]),
    [[C, '2026-03-31', '1000000.00', '10%']],
    'a member who left still holds capital'
  );
  t.equal(v.members.capitalContributed, '10000000.00');
  const before = await cooperativeView(fyo, '2026-01-15');
  t.ok(
    before.members.members.every(
      (m) => m.capital === '0.00' && m.capitalPercent === '0%'
    ),
    'nothing held before the entries: 0%, never a division by zero'
  );
  t.equal(before.members.capitalContributed, '0.00');
});

test('GET /api/view/coop-members: get_members on the day (Product/UX S2-1); refused for another type', async (t) => {
  const { fyo } = await coop();
  const h = harness(fyo);
  const r = await h.view('coop-members', { asOf: '2026-02-01' });
  t.equal(r.status, 200, JSON.stringify(r.payload).slice(0, 300));
  t.deepEqual(
    r.payload.coopMembers,
    await h.read('get_members', { asOf: '2026-02-01' }),
    'as get_members answers'
  );
  t.ok(
    r.payload.coopMembers.members.some(
      (m: Any) => m.party === A && m.kind === 'official'
    ),
    'the members on the day'
  );
  const today = await h.view('coop-members', {});
  t.equal(today.status, 200, 'no day: the company’s today');
  t.equal((await h.view('coop-members', { asOf: 'soon' })).status, 400);
  const other = await company('tt133');
  const o = await harness(other.fyo).view('coop-members', {});
  t.notEqual(o.status, 200);
  t.ok(
    JSON.stringify(o.payload).includes('NOT_A_COOPERATIVE'),
    JSON.stringify(o.payload).slice(0, 300)
  );
});

test('GET /api/view/member-business: the tool’s answer; refused for another type', async (t) => {
  const { fyo } = await coop();
  const h = harness(fyo);
  const r = await h.view('member-business', {
    from: '2026-01-01',
    to: '2026-12-31',
  });
  t.equal(r.status, 200, JSON.stringify(r.payload).slice(0, 300));
  const mb = r.payload.memberBusiness;
  t.deepEqual(
    mb,
    await h.read('get_member_business', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    }),
    'as get_member_business answers'
  );
  t.equal(mb.currency, 'VND');
  t.equal(mb.minInternalRatio, 5000, "the charter's lowest");
  t.equal(mb.internalRatio, null, 'no revenue yet: no ratio');

  const back = await h.view('member-business', {
    from: '2026-12-31',
    to: '2026-01-01',
  });
  t.equal(back.status, 400, 'to before from');

  const other = await company('tt133');
  const o = await harness(other.fyo).view('member-business', {
    from: '2026-01-01',
    to: '2026-12-31',
  });
  t.notEqual(o.status, 200);
  t.ok(
    JSON.stringify(o.payload).includes('NOT_A_COOPERATIVE'),
    JSON.stringify(o.payload).slice(0, 300)
  );
});

test('approval: a member capital draft’s checks are stored with the request', async (t) => {
  const { fyo, code } = await coop();
  const h = harness(fyo);
  const bank = code.get('1121')!;
  const draft = async (input: Record<string, unknown>) =>
    (
      await h.write('draft_member_capital', {
        date: '2026-02-01',
        ...input,
      })
    ).name as string;

  // A contributes 6,000,000 and B 4,000,000: A above 30%.
  const a = await draft({
    kind: 'contributed',
    party: A,
    amount: '6000000',
    bankAccount: bank,
  });
  const ap = await h.post(a);
  const capA = ap.distributionChecks.find((c: Any) => c.check === 'memberCap');
  t.deepEqual(
    [
      capA.status,
      capA.details.party,
      capA.details.percent,
      capA.details.limitPercent,
    ],
    ['listed', A, '100%', 30],
    'the only capital: above the cap, listed'
  );
  t.ok(
    ap.distributionChecks.some(
      (c: Any) => c.check === 'foreignCap' && c.status === 'notChecked'
    ),
    'foreign investment: not checked'
  );
  const b = await draft({
    kind: 'contributed',
    party: B,
    amount: '4000000',
    bankAccount: bank,
  });
  const bp = await h.post(b);
  t.deepEqual(
    bp.distributionChecks
      .filter((c: Any) => c.check === 'memberCap')
      .map((c: Any) => [
        c.details.party,
        c.status,
        c.details.percent,
        c.details.named,
      ]),
    [
      [B, 'listed', '40%', 1],
      [A, 'listed', '60%', 0],
    ],
    'each member named, and any other member above'
  );
  t.notOk(
    bp.distributionChecks.some((c: Any) => c.check === 'art90'),
    'a contribution: no Art. 90'
  );

  // B owes the cooperative 500,000 on its receivable account (synthetic).
  await h.je('2026-02-10', [
    { account: code.get('131')!, debit: '500000', party: B },
    { account: code.get('5111')!, credit: '500000' },
  ]);

  const ret = await draft({
    kind: 'returned',
    party: B,
    amount: '1000000',
    bankAccount: bank,
    date: '2026-03-01',
  });
  const rp = await h.request(ret);
  const art90 = rp.distributionChecks.find((c: Any) => c.check === 'art90');
  t.deepEqual(
    rp.distributionChecks
      .filter((c: Any) => c.check === 'memberCap')
      .map((c: Any) => c.details.party),
    [A],
    'a return: no cap line for the member returning (Product/UX S4), the others’ kept'
  );
  t.deepEqual(
    [
      art90.status,
      art90.details.party,
      art90.details.date,
      art90.details.receivable,
      art90.details.payable,
    ],
    ['listed', B, '2026-03-01', '500000.00', '0.00'],
    'a return: Art. 90 with what the member still owes'
  );
  const retA = await draft({
    kind: 'returned',
    party: A,
    amount: '1000000',
    bankAccount: bank,
    date: '2026-03-01',
  });
  const ra = (await h.request(retA)).distributionChecks.find(
    (c: Any) => c.check === 'art90'
  );
  t.deepEqual(
    [ra.status, ra.details.receivable],
    ['clear', '0.00'],
    'nothing open: clear'
  );

  const tr = await draft({
    kind: 'transferred',
    party: A,
    toParty: B,
    amount: '1000000',
    date: '2026-03-01',
  });
  const tp = await h.request(tr);
  const rule = tp.distributionChecks.find(
    (c: Any) => c.check === 'transferRule'
  );
  t.deepEqual(
    [rule.status, rule.words, rule.details.from, rule.details.to],
    ['listed', TRANSFER_NOTE, A, B],
    'a transfer: the charter must allow it'
  );
  t.notOk(
    tp.distributionChecks.some((c: Any) => c.check === 'art90'),
    'a transfer: no Art. 90'
  );

  // An entry that doesn't touch members' capital: no checks.
  const plain = await h.write('create_draft_journal_entry', {
    date: '2026-03-01',
    lines: [
      { account: code.get('6422')!, debit: '100000' },
      { account: bank, credit: '100000' },
    ],
  });
  t.equal(
    (await h.request(plain.name)).distributionChecks,
    undefined,
    'an ordinary entry: none'
  );
});

test('approval: an indivisible asset’s disposal check is stored with the request', async (t) => {
  const { fyo, code } = await coop();
  const h = harness(fyo);
  const acc = (c: string) => code.get(c)!;
  await h.je('2026-02-01', [
    { account: acc('2111'), debit: '240000000' },
    { account: acc('1121'), credit: '240000000' },
  ]);
  const asset = (c: string, extra: Record<string, unknown> = {}) => ({
    code: c,
    name: `Tài sản ${c} (synthetic)`,
    inServiceDate: '2026-02-01',
    cost: '120000000',
    usefulLifeMonths: 60,
    assetAccount: '2111',
    accumulatedDepreciationAccount: '2141',
    depreciationExpenseAccount: '6422',
    ...extra,
  });
  await h.write(
    'create_fixed_asset',
    asset('TS-1', { indivisible: true, fundingSource: 'gift' })
  );
  await h.write('create_fixed_asset', asset('TS-2'));

  // The view: the book for a cooperative.
  const fa = (await h.view('fixed-assets', { asOf: '2026-02-28' })).payload;
  t.equal(fa.indivisibleBook.total.count, 1, 'the book: one indivisible asset');
  t.deepEqual(
    fa.indivisibleBook.groups.map((g: Any) => [g.fundingSource, g.assets]),
    [['gift', ['TS-1']]]
  );
  t.deepEqual(
    fa.indivisibleBook.funds.map((f: Any) => f.fund),
    [FUND],
    "the charter's indivisible fund"
  );
  t.ok(fa.fixedAssets.assets.length === 2, 'the register as before');

  const d1 = await h.write('create_draft_asset_disposal', {
    asset: 'TS-1',
    date: '2026-02-28',
    proceeds: '100000000',
    proceedsAccount: '1121',
    gainAccount: '711',
    lossAccount: '811',
  });
  const c1 = (await h.request(d1.drafts[0].name)).distributionChecks;
  t.equal(c1.length, 1);
  t.deepEqual(
    [
      c1[0].check,
      c1[0].status,
      c1[0].details.asset,
      c1[0].details.proceedsAccount,
      c1[0].details.proceedsInFund,
    ],
    ['indivisibleDisposal', 'listed', 'TS-1', acc('1121'), false],
    'the disposal: the General Meeting, and the proceeds not in the fund'
  );
  t.ok(c1[0].words.startsWith(INDIVISIBLE_DISPOSAL_CHECK), c1[0].words);

  const d2 = await h.write('create_draft_asset_disposal', {
    asset: 'TS-2',
    date: '2026-02-28',
    proceeds: '0',
    gainAccount: '711',
    lossAccount: '811',
  });
  t.equal(
    (await h.request(d2.drafts[0].name)).distributionChecks,
    undefined,
    'a divisible asset: none'
  );

  // Another company: no book, no checks.
  const other = await company('tt133');
  const oh = harness(other.fyo);
  const ofa = (await oh.view('fixed-assets', { asOf: '2026-02-28' })).payload;
  t.equal(ofa.indivisibleBook, undefined, 'another type: no book');
  t.equal(
    await coopChecksOfEntry(other.fyo, {
      date: '2026-02-28',
      accounts: [
        { account: other.code.get('2111'), credit: '1', fixedAsset: 'X' },
      ],
    }),
    null,
    'another type: no checks'
  );
});

test('teardown', async (t) => {
  for (const f of opened) await f.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
