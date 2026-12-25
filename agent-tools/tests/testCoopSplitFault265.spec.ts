/**
 * Task co1 (issue 265): a cooperative's split of its income follows Decree
 * 113/2024 Art. 20(2) (Decree 440/2026 Art. 24(2) from 01/02/2027).
 *
 * Finance-architect's example, in millions of đồng: inputs bought outside
 * for 80 are sold to a member for 100; other sales are 100 and cost 50; the
 * income is 70. The decree takes only directly related costs off the income
 * from members: 100 − 80 = 20, and 50 from others, whether the inputs are
 * posted straight to expense or go through stock. Pacioli said 70 and 0, or
 * 35 and 35, before.
 *
 * The figures, the draft, its approval (alone and in a batch) and the
 * page's approval read carry the preview's note. Display only: nothing
 * posted or signed changes.
 *
 * Synthetic companies and parties only (rule 9).
 */
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import {
  resolveSetupWizardOptions,
  NewCompanyOptions,
  openCompanyFyo,
} from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import {
  recordCooperativeMember,
  setCooperativeCharter,
  withdrawCooperativeMember,
} from '../cooperative';
import {
  CooperativeSplitRequest,
  saveCooperativeSplit,
} from '../cooperativeSplit';
import {
  distributionCandidates,
  nameDistributionEntry,
  withdrawDistributionEntry,
} from '../distributionEntry';
import { incomeDistributionPage } from '../incomeDistributionPage';
import { invokeAgentTool } from '../invoke';
import { handleApprovalsRequest } from '../approverHttp';
import {
  DISTRIBUTION_NOT_SEPARABLE_NOTE,
  DISTRIBUTION_SPLIT_NOTE,
  distributionStaleness,
} from 'models/cooperative/distribution';
import { setPeriodLock } from 'models/closing/periodLock';
import { memberRows } from 'models/cooperative/cooperative';
import {
  CooperativePurpose,
  LINE_PURPOSE,
  postedLines,
} from 'models/cooperative/linePurposes';
import { countedMarks } from 'models/cooperative/memberTransaction';
import { approvalsPostingGate } from '../postingGate';
import {
  draftIncomeDistributionTool,
  getIncomeDistributionTool,
} from '../tools/incomeDistribution';
import { firstOfEach } from './triedTwice360';

const twice = firstOfEach();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-coop-split-265';
const MEMBER = 'Thành viên A (synthetic)';
const BUYER = 'Khách X (synthetic)';
const SUPPLIER = 'Nhà cung cấp S (synthetic)';
const INPUTS = 'Phân bón (synthetic)';
const OTHER = 'Gạo (synthetic)';
const FUND = 'Quỹ đầu tư phát triển';
const M = 1_000_000;
const opened: Fyo[] = [];

async function cooperative(
  stock: boolean,
  organizationType = 'cooperative',
  file = ':memory:',
  /** Each member's written agreement, recorded with their admission. */
  agreed = true
) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `HTX Tách Thu Nhập ${opened.length} (synthetic)`,
    bankName: 'NH Mẫu',
    country: 'Vietnam',
    organizationType,
    fiscalYearStart: '2026-01-01',
  } as NewCompanyOptions);
  await setupInstance(file, options, fyo);
  opened.push(fyo);
  const owner = {
    approverId: 'Chủ nhiệm HTX Mẫu (synthetic)',
    approverKind: 'human' as const,
    reason: 'Đại hội thành viên (synthetic)',
  };
  /** What the owner says so the year can be split. */
  const say = (request: CooperativeSplitRequest) =>
    twice.run(fyo, Object.keys(request)[0], () =>
      saveCooperativeSplit(fyo, request, owner)
    );
  const agree = (party: string) =>
    say({ memberAgreement: { party, began: '2026-01-01' } });
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[];
  const acc = (code: string) =>
    String(accounts.find((a) => a.accountNumber === code)?.name);
  for (const name of [MEMBER, BUYER, SUPPLIER])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, {
        name,
        role: 'Both',
        defaultAccount: acc(name === SUPPLIER ? '331' : '131'),
      })
      .sync();
  if (organizationType === 'cooperative') {
    await setCooperativeCharter(fyo, {
      date: '2026-01-01',
      kind: 'cooperative',
      // The law's lowest: 5% of each side to an indivisible fund.
      funds: [
        {
          name: FUND,
          fromMembersPercent: '5',
          fromOthersPercent: '5',
          indivisible: true,
        },
      ],
      useSharePercent: '100',
      externalBasis: 'use',
      useMeasure: 'sales',
      ...owner,
    } as Any);
    await recordCooperativeMember(fyo, {
      action: 'admit',
      party: MEMBER,
      date: '2026-01-01',
      kind: 'official',
      ...owner,
    } as Any);
    if (agreed) await agree(MEMBER);
  }
  for (const name of [INPUTS, OTHER])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        for: 'Both',
        itemType: 'Product',
        unit: 'Unit',
        trackItem: stock,
        incomeAccount: acc('5111'),
        // A stock item's bill clears the goods received (3389), its default.
        ...(stock ? {} : { expenseAccount: acc('632') }),
      })
      .sync();

  let seq = 0;
  const call = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    call(tool, {
      idempotencyKey: `split-${opened.length}-${++seq}`,
      agentId: 'coop-agent',
      reason: 'issue 265 example',
      ...input,
    });
  /** Approved, then posted: nothing posts without an approval. */
  const post = async (schemaName: string, name: string) => {
    const asked = await write('request_approval', { schemaName, name });
    await decideApproval(
      fyo,
      asked.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
    await write('submit_document', { schemaName, name });
  };
  /** An invoice typed in: a bill posts to the item's expense account. */
  const invoice = async (
    schemaName: 'SalesInvoice' | 'PurchaseInvoice',
    party: string,
    item: string,
    amount: number,
    /** What its line was for: a bill's cost has no side without it. */
    purpose?: CooperativePurpose,
    date = '2026-05-10',
    /** Off its line, in percent. */
    off = 0
  ) => {
    const doc = fyo.doc.getNewDoc(schemaName, {
      party,
      account: acc(schemaName === 'SalesInvoice' ? '131' : '331'),
      date: parseCalendarDate(date),
      items: [
        {
          item,
          rate: fyo.pesa(amount),
          quantity: 1,
          ...(purpose ? { [LINE_PURPOSE]: purpose } : {}),
          ...(off ? { itemDiscountPercent: off } : {}),
        },
      ],
    } as DocValueMap);
    await doc.runFormulas();
    await doc.sync();
    await post(schemaName, String(doc.name));
  };
  /** Goods received or shipped, then the invoice made from that. */
  const throughStock = async (
    side: 'buy' | 'sell',
    party: string,
    item: string,
    amount: number
  ) => {
    const buy = side === 'buy';
    const moved = await write(
      buy ? 'create_draft_purchase_receipt' : 'create_draft_shipment',
      {
        party,
        date: buy ? '2026-05-01' : '2026-05-10',
        items: [
          {
            item,
            quantity: 1,
            rate: String(amount),
            location: fyo.singles.InventorySettings!.defaultLocation,
          },
        ],
      }
    );
    await post(buy ? 'PurchaseReceipt' : 'Shipment', moved.name);
    const made = await write(
      buy ? 'draft_invoice_from_receipt' : 'draft_invoice_from_shipment',
      { [buy ? 'receipt' : 'shipment']: moved.name }
    );
    await post(
      buy ? 'PurchaseInvoice' : 'SalesInvoice',
      made.draft?.name ?? made.name
    );
  };
  return { fyo, call, write, post, invoice, throughStock, acc, say, agree };
}

const split = (d: Any) => ({
  income: Number(d.incomeAfterTax) / M,
  fromMembers: Number(d.fromMembers) / M,
  fromOthers: Number(d.fromOthers) / M,
});

test('setup', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

test('a mark counts as with a member only if the party was an official member on the invoice’s date', async (t) => {
  const SECOND = 'Thành viên B (synthetic)';
  const who = {
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'Đại hội thành viên (synthetic)',
  };
  /** A and B each buy for 100 on 10 May; B also sells the cooperative 40. */
  const year = async (then: Record<string, unknown> | null) => {
    const { fyo, call, invoice, acc, agree } = await cooperative(false);
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, {
        name: SECOND,
        role: 'Both',
        defaultAccount: acc('131'),
      })
      .sync();
    await recordCooperativeMember(fyo, {
      action: 'admit',
      party: SECOND,
      date: '2026-01-01',
      kind: 'official',
      ...who,
    } as Any);
    await agree(SECOND);
    await invoice('SalesInvoice', MEMBER, INPUTS, 100 * M);
    await invoice('SalesInvoice', SECOND, INPUTS, 100 * M);
    // Its side is what it was for, whoever sold it to the cooperative.
    await invoice('PurchaseInvoice', SECOND, OTHER, 40 * M, 'member-goods');
    // Recorded after the invoices were posted, so their marks stay.
    if (then)
      await recordCooperativeMember(fyo, {
        party: SECOND,
        ...then,
        ...who,
      } as Any);
    const d = await call('get_income_distribution', { fiscalYear: '2026' });
    const of = (party: string) =>
      d.members.find((m: Any) => m.party === party) ?? {};
    return {
      ...split(d),
      a: Number(of(MEMBER).total) / M,
      b: Number(of(SECOND).total) / M,
      bUse: Number(of(SECOND).use) / M,
      said: d.fallbacks.filter((f: Any) => f.code === 'NOT_MEMBER_THAT_DAY'),
      noSales: d.fallbacks.some((f: Any) => f.code === 'NO_MEMBER_SALES'),
      noted: d.notes.filter((n: string) => /official member/.test(n)).length,
      notCounted: d.notCounted.map((n: Any) => ({
        party: n.party,
        invoices: n.invoices.map((i: Any) => [i.schemaName, i.date, i.amount]),
        membership: n.membership,
      })),
    };
  };
  const counted = {
    income: 160,
    fromMembers: 160,
    fromOthers: 0,
    a: 76,
    b: 76,
    bUse: 100,
    said: [],
    noSales: false,
    noted: 0,
    notCounted: [],
  };
  const notCounted = {
    income: 160,
    fromMembers: 60,
    fromOthers: 100,
    a: 152,
    b: 0,
    bUse: 0,
    said: [{ code: 'NOT_MEMBER_THAT_DAY', amount: '100000000' }],
    noSales: false,
    noted: 1,
  };
  /** Who, which invoices, and what the register says: the owner judges. */
  const named = (membership: Any[]) => [
    {
      party: SECOND,
      invoices: [['SalesInvoice', '2026-05-10', '100000000']],
      membership,
    },
  ];
  const [member, lastDay, left, associate] = await Promise.all([
    year(null),
    year({ action: 'leave', date: '2026-05-10' }),
    year({ action: 'leave', date: '2026-05-01' }),
    year({ action: 'change', date: '2026-05-01', kind: 'associate-capital' }),
  ]);
  t.deepEqual(member, counted, 'a member all year: counted');
  t.deepEqual(lastDay, counted, 'left on the day of the invoice: counted');
  const admitted = { kind: 'official', from: '2026-01-01' };
  t.deepEqual(
    left,
    {
      ...notCounted,
      notCounted: named([admitted, { kind: 'left', from: '2026-05-01' }]),
    },
    'left before the invoice: with others'
  );
  t.deepEqual(
    associate,
    {
      ...notCounted,
      notCounted: named([
        admitted,
        { kind: 'associate-capital', from: '2026-05-01' },
      ]),
    },
    'an associate by then: with others'
  );
  t.end();
});

test('an approved distribution refused only for who was a member says that, not that the books moved', async (t) => {
  const { fyo, call, write, invoice, acc, agree } = await cooperative(false);
  const SECOND = 'Thành viên B (synthetic)';
  const who = {
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'Đại hội thành viên (synthetic)',
  };
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: SECOND,
      role: 'Both',
      defaultAccount: acc('131'),
    })
    .sync();
  const admit = (date: string) =>
    recordCooperativeMember(fyo, {
      action: 'admit',
      party: SECOND,
      date,
      kind: 'official',
      ...who,
    } as Any);
  const first = await admit('2026-01-01');
  await agree(SECOND);
  await invoice('SalesInvoice', MEMBER, INPUTS, 100 * M);
  await invoice('SalesInvoice', SECOND, INPUTS, 100 * M);
  const drafted = await write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  const name = String(drafted.name ?? drafted.draft?.name);
  const asked = await write('request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  await decideApproval(
    fyo,
    asked.approval.id,
    { decision: 'approve', ...who },
    APPROVER_TOKEN
  );
  const stale = async () => {
    const doc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name);
    return distributionStaleness(doc, '2026');
  };
  t.equal(await stale(), null, 'approved, and matches');

  // The register is put right with too late a joining date.
  await withdrawCooperativeMember(fyo, {
    change: first.actionId!,
    ...who,
  } as Any);
  await admit('2026-05-20');
  const d = await call('get_income_distribution', { fiscalYear: '2026' });
  t.deepEqual(
    d.notCounted.map((n: Any) => n.membership),
    [[{ kind: 'official', from: '2026-05-20' }]],
    'the joining date shows, so the owner can see it is too late'
  );
  t.deepEqual((await stale())?.fact, { what: 'membership', parties: [SECOND] });
  try {
    await write('submit_document', { schemaName: 'JournalEntry', name });
    t.fail('posted');
  } catch (e) {
    const message = String((e as Error).message);
    t.ok(
      /weren't official members on the invoices' dates/.test(message),
      message
    );
    t.ok(message.includes(SECOND), 'names who');
    t.notOk(/income after tax is now/.test(message), 'not the books');
  }

  // Once the books really move, the ordinary reason comes back.
  await invoice('SalesInvoice', MEMBER, INPUTS, 10 * M);
  t.equal((await stale())?.fact.what, 'income');
  t.end();
});

test('a return counts on the side of the invoice it returns, whenever the member left', async (t) => {
  const SECOND = 'Thành viên B (synthetic)';
  const who = {
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'Đại hội thành viên (synthetic)',
  };
  /** A and B each buy for 100 in May; B returns it all. */
  const books = async () => {
    const co = await cooperative(false);
    const { fyo, call, write, post, invoice, acc, agree } = co;
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, {
        name: SECOND,
        role: 'Both',
        defaultAccount: acc('131'),
      })
      .sync();
    await recordCooperativeMember(fyo, {
      action: 'admit',
      party: SECOND,
      date: '2026-01-01',
      kind: 'official',
      ...who,
    } as Any);
    await agree(SECOND);
    await invoice('SalesInvoice', MEMBER, INPUTS, 100 * M);
    await invoice('SalesInvoice', SECOND, INPUTS, 100 * M);
    const [sold] = (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['name'],
      filters: { party: SECOND },
    })) as { name: string }[];
    return {
      ...co,
      sold: sold.name,
      leave: (date = '2026-06-01') =>
        recordCooperativeMember(fyo, {
          action: 'leave',
          party: SECOND,
          date,
          ...who,
        } as Any),
      giveBack: async (date: string) => {
        const note = await write('create_draft_credit_note', {
          invoiceType: 'SalesInvoice',
          invoice: sold.name,
          returnReason: 'Trả hàng (synthetic)',
          date,
        });
        const name = String(note.name ?? note.draft?.name);
        const doc = await fyo.doc.getDoc('SalesInvoice', name);
        const mark = String(doc.memberTransaction);
        await post('SalesInvoice', name);
        return { name, mark };
      },
      figures: async () => {
        const d = await call('get_income_distribution', { fiscalYear: '2026' });
        const b = await call('get_member_business', {
          fromDate: '2026-01-01',
          toDate: '2026-12-31',
        });
        const use = (party: string) =>
          Number(d.members.find((m: Any) => m.party === party)?.use ?? 0) / M;
        return {
          // Sales alone here, so the members' side is what they come to.
          withMembers: Number(d.basis.beforeTax.members) / M,
          all: Number(d.basis.revenue) / M,
          a: use(MEMBER),
          b: use(SECOND),
          leftOut: d.notCounted.length,
          // The Business with members page says the same.
          page: Number(b.revenue.internal) / M,
          others: Number(b.revenue.external) / M,
          unmarked: Number(b.revenue.unmarked) / M,
        };
      },
    };
  };
  const right = {
    withMembers: 100,
    all: 100,
    a: 100,
    b: 0,
    leftOut: 0,
    page: 100,
    others: 0,
    unmarked: 0,
  };

  const late = await books();
  t.equal((await late.giveBack('2026-06-10')).mark, 'internal');
  t.deepEqual(await late.figures(), right, 'before the leaving is recorded');
  await late.leave();
  t.deepEqual(await late.figures(), right, 'and after it is');

  const first = await books();
  await first.leave();
  const back = await first.giveBack('2026-06-10');
  t.equal(
    back.mark,
    'internal',
    'left first: drafted, with its original’s mark'
  );
  t.deepEqual(await first.figures(), right, 'and counted the same');
  // One posted before this rule, marked With others as it was told to.
  await first.fyo.db.update('SalesInvoice', {
    name: back.name,
    memberTransaction: 'external',
  });
  t.deepEqual(await first.figures(), right, 'an older return too');

  const unmarked = await books();
  await unmarked.fyo.db.update('SalesInvoice', {
    name: unmarked.sold,
    memberTransaction: null,
  });
  t.equal(
    (await unmarked.giveBack('2026-06-10')).mark,
    'external',
    'an original with no mark: its return is with others too'
  );
  t.deepEqual(await unmarked.figures(), right, 'nothing comes off the members');
  const listed = await unmarked.call('get_member_business', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    listed.unmarkedInvoices.map((i: Any) => i.name),
    [unmarked.sold],
    'the sale with no mark is listed, its return isn’t'
  );

  // The leaving is dated before the sale itself: the sale was never with a
  // member, and its credit note isn't either, but it can be drafted.
  const never = await books();
  await never.leave('2026-05-01');
  const undone = await never.giveBack('2026-06-10');
  t.equal(undone.mark, 'external', 'drafted and posted, with others');
  const without = { ...right, leftOut: 1 };
  t.deepEqual(await never.figures(), without, 'and both sides are right');

  // Rejoined before the return, which is marked as with a member: the reason
  // is still who was a member when it was sold.
  await recordCooperativeMember(never.fyo, {
    action: 'admit',
    party: SECOND,
    date: '2026-06-02',
    kind: 'official',
    ...who,
  } as Any);
  await never.fyo.db.update('SalesInvoice', {
    name: undone.name,
    memberTransaction: 'internal',
  });
  const counts = (
    await countedMarks(never.fyo, 'SalesInvoice', await memberRows(never.fyo))
  ).get(undone.name);
  t.deepEqual(
    [counts?.mark, counts?.notMember, counts?.followsOriginal],
    ['external', true, false]
  );

  // Approved as with a member, then the register changes: what was signed
  // stays, the note still posts, and it counts on its original's side.
  const signed = await books();
  const note = await signed.write('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice: signed.sold,
    returnReason: 'Trả hàng (synthetic)',
    date: '2026-06-10',
  });
  const credit = {
    schemaName: 'SalesInvoice',
    name: String(note.name ?? note.draft?.name),
  };
  const asked = await signed.write('request_approval', credit);
  await decideApproval(
    signed.fyo,
    asked.approval.id,
    { decision: 'approve', ...who },
    APPROVER_TOKEN
  );
  // Two drafts saved again after that: the note keeps its mark; an ordinary
  // invoice marked as with this party is refused, as before.
  const sale = signed.fyo.doc.getNewDoc('SalesInvoice', {
    party: SECOND,
    account: signed.acc('131'),
    date: parseCalendarDate('2026-05-20'),
    items: [{ item: INPUTS, rate: signed.fyo.pesa(M), quantity: 1 }],
  } as DocValueMap);
  await sale.runFormulas();
  await sale.sync();
  t.equal(sale.memberTransaction, 'internal');
  await signed.leave('2026-05-01');
  const saved = async (name: string) => {
    const doc = await signed.fyo.doc.getDoc('SalesInvoice', name);
    return doc.sync().then(
      () => String(doc.memberTransaction),
      (e: Any) => String(e.code ?? e.more?.code)
    );
  };
  t.equal(await saved(credit.name), 'internal', 'the note: saved as it was');
  t.equal(await saved(String(sale.name)), 'MEMBER_TRANSACTION_NOT_MEMBER');
  await signed.write('submit_document', credit);
  const posted = await signed.fyo.doc.getDoc('SalesInvoice', credit.name);
  t.ok(posted.submitted, 'it posts');
  t.equal(posted.memberTransaction, 'internal', 'as it was approved');
  t.deepEqual(await signed.figures(), without);

  // On the purchase side too: a debit note for a bill from a former member.
  const bought = await books();
  await bought.invoice('PurchaseInvoice', SECOND, INPUTS, 40 * M);
  const [bill] = (await bought.fyo.db.getAllRaw('PurchaseInvoice', {
    fields: ['name', 'memberTransaction'],
  })) as Any[];
  t.equal(bill.memberTransaction, 'internal');
  await bought.leave('2026-05-01');
  const debit = await bought.write('create_draft_credit_note', {
    invoiceType: 'PurchaseInvoice',
    invoice: bill.name,
    returnReason: 'Trả hàng (synthetic)',
    date: '2026-06-10',
  });
  const debitName = String(debit.name ?? debit.draft?.name);
  await bought.post('PurchaseInvoice', debitName);
  t.equal(
    (await bought.fyo.doc.getDoc('PurchaseInvoice', debitName))
      .memberTransaction,
    'external',
    'a debit note is drafted and posted with others'
  );

  // Returned the next year: it lowers that year's members' side.
  const next = await books();
  await next.leave();
  await next.giveBack('2027-02-10');
  const of = async (year: string) =>
    Number(
      (
        await next.call('get_member_business', {
          fromDate: `${year}-01-01`,
          toDate: `${year}-12-31`,
        })
      ).revenue.internal
    ) / M;
  t.deepEqual([await of('2026'), await of('2027')], [200, -100]);
  t.end();
});

test('sales marked With members, all to a former member: the reason is given, not that none is marked', async (t) => {
  const { fyo, call, invoice, acc } = await cooperative(false);
  const SECOND = 'Thành viên B (synthetic)';
  const who = {
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'Đại hội thành viên (synthetic)',
  };
  // Use by purchases, so A's bill gives the year someone to distribute to.
  await setCooperativeCharter(fyo, {
    date: '2026-02-01',
    kind: 'cooperative',
    funds: [
      {
        name: FUND,
        fromMembersPercent: '5',
        fromOthersPercent: '5',
        indivisible: true,
      },
    ],
    useSharePercent: '100',
    externalBasis: 'use',
    useMeasure: 'purchases',
    ...who,
  } as Any);
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: SECOND,
      role: 'Both',
      defaultAccount: acc('131'),
    })
    .sync();
  const member = (input: Record<string, unknown>) =>
    recordCooperativeMember(fyo, { party: SECOND, ...input, ...who } as Any);
  await member({ action: 'admit', date: '2026-01-01', kind: 'official' });
  await invoice('SalesInvoice', SECOND, INPUTS, 100 * M);
  await invoice('PurchaseInvoice', MEMBER, OTHER, 40 * M, 'others');
  await member({ action: 'leave', date: '2026-05-01' });
  const d = await call('get_income_distribution', { fiscalYear: '2026' });
  const codes = d.fallbacks.map((f: Any) => f.code);
  t.ok(codes.includes('NOT_MEMBER_THAT_DAY'), codes.join(', '));
  t.notOk(codes.includes('NO_MEMBER_SALES'), 'one is marked');
  t.deepEqual(
    (
      await call('get_member_business', {
        fromDate: '2026-01-01',
        toDate: '2026-12-31',
      })
    ).notMembers,
    [SECOND],
    'the Business with members page names them too'
  );
  t.end();
});

test('the owner names the accountant’s entry: the year is done, and no other is drafted or posted', async (t) => {
  const { fyo, call, write, post, invoice, acc } = await cooperative(false);
  const who = {
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'Kế toán đã chia (synthetic)',
  };
  await invoice('SalesInvoice', MEMBER, INPUTS, 100 * M);
  const pacioli = await write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  const draft = String(pacioli.name ?? pacioli.draft?.name);
  const entry = async (date: string, debit: string, credit: string) => {
    const made = await write('create_draft_journal_entry', {
      date,
      entryType: 'Journal Entry',
      userRemark: 'Kế toán (synthetic)',
      lines: [
        { account: acc(debit), debit: String(90 * M) },
        { account: acc(credit), credit: String(90 * M) },
      ],
    });
    const name = String(made.name ?? made.draft?.name);
    await post('JournalEntry', name);
    return name;
  };
  const accountants = await entry('2027-02-01', '4211', '3388');
  const other = await entry('2027-02-02', '1111', '3388');
  const early = await entry('2026-12-31', '4211', '3388');
  const funds = await entry('2027-02-01', '4211', '3532');
  const loss = await entry('2027-02-01', '4211', '911');
  const into = await entry('2027-02-01', '1111', '4211');
  const muchLater = await entry('2028-02-01', '4211', '3532');
  const page = () => incomeDistributionPage(fyo, '2026');
  t.deepEqual(
    (await page()).candidates,
    [
      {
        entry: accountants,
        date: '2027-02-01',
        amount: `${90 * M}.00`,
        to: ['3388'],
        late: false,
      },
      {
        entry: funds,
        date: '2027-02-01',
        amount: `${90 * M}.00`,
        to: ['3532'],
        late: false,
      },
      {
        entry: muchLater,
        date: '2028-02-01',
        amount: `${90 * M}.00`,
        to: ['3532'],
        late: true,
      },
    ],
    'after the year and out of 421, with where it went; a loss from 911 isn’t'
  );
  const refused = async (work: Promise<unknown>) =>
    work.then(
      () => 'accepted',
      (e: Any) => String(e.details?.reason ?? e.code)
    );
  const name = (fiscalYear: string, e: string) =>
    nameDistributionEntry(fyo, { fiscalYear, entry: e, ...who });
  for (const [e, why] of [
    [other, 'DISTRIBUTION_ENTRY_UNFIT'],
    [early, 'DISTRIBUTION_ENTRY_UNFIT'],
    [draft, 'DISTRIBUTION_ENTRY_UNFIT'],
    [loss, 'DISTRIBUTION_ENTRY_UNFIT'],
    [into, 'DISTRIBUTION_ENTRY_UNFIT'],
    ['JV-nowhere', 'NOT_FOUND'],
  ])
    t.equal(await refused(name('2026', e)), why, `${e}: ${why}`);

  const before = await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['name', 'account', 'debit', 'credit', 'reverted'],
  });
  const named = await name('2026', accountants);
  t.ok(named.changed && named.actionId, named.words);
  t.equal((await name('2026', accountants)).changed, false, 'said twice: once');
  t.equal(
    await refused(name('2025', accountants)),
    'DISTRIBUTION_ENTRY_OTHER_YEAR',
    'one entry, one year'
  );
  t.deepEqual(
    await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['name', 'account', 'debit', 'credit', 'reverted'],
    }),
    before,
    'nothing posted'
  );
  t.deepEqual(
    (await call('get_income_distribution', { fiscalYear: '2026' })).posted,
    [accountants],
    'the agent is told the year is done, and by which entry'
  );
  const p = await page();
  t.deepEqual(p.candidates, [], 'none offered once the year is done');
  t.deepEqual(
    p.entries.find((e) => e.name === accountants),
    {
      name: accountants,
      date: '2027-02-01',
      status: 'posted',
      approval: null,
      stale: null,
      named: { change: named.actionId, by: 'human-1', reason: who.reason },
    },
    'the page shows it as the year’s'
  );
  t.deepEqual(
    p.entries.find((e) => e.name === draft)?.stale?.fact,
    { what: 'posted', entries: [accountants] },
    'Pacioli’s own draft can’t post any more'
  );
  const cancelled = async (name: string) => {
    const doc = { schemaName: 'JournalEntry', name };
    const asked = await write('request_approval', { ...doc, action: 'cancel' });
    await decideApproval(
      fyo,
      asked.approval.id,
      { decision: 'approve', ...who },
      APPROVER_TOKEN
    );
    await write('cancel_document', doc);
  };
  const again = () =>
    refused(
      write('draft_income_distribution', {
        fiscalYear: '2026',
        date: '2027-03-01',
      })
    );
  t.equal(await again(), 'DISTRIBUTION_POSTED', 'no second draft');

  // A year posted in several entries: the funds' one cancelled, the
  // members' one named and standing.
  await cancelled(funds);
  t.equal(await again(), 'DISTRIBUTION_POSTED', 'the year stays closed');

  // Cancelled: the statement lapses by itself, read each time.
  await cancelled(accountants);
  t.equal(
    (await page()).entries.some((e) => e.name === accountants),
    false,
    'cancelled: no longer the year’s'
  );
  t.equal(await again(), 'accepted', 'and the year can be drafted again');

  // Withdrawn: the same, with the entry left posted.
  const next = await entry('2027-02-03', '4211', '3388');
  const second = await name('2026', next);
  t.equal(await again(), 'DISTRIBUTION_POSTED');
  const back = await twice.run(fyo, 'withdrawDistributionEntry', () =>
    withdrawDistributionEntry(fyo, { change: second.actionId!, ...who })
  );
  t.ok(back.changed, back.words);
  t.equal(await again(), 'accepted', 'withdrawn: open again');
  t.equal(
    await refused(
      withdrawDistributionEntry(fyo, { change: second.actionId!, ...who })
    ),
    'NOT_FOUND',
    'withdrawn once'
  );
  t.end();
});

test('what can’t be named: another year’s distribution, a closing entry, a year already done, no cooperative', async (t) => {
  const { fyo, write, post, invoice, acc } = await cooperative(false);
  const who = {
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'Kế toán đã chia (synthetic)',
  };
  const why = (work: Promise<unknown>) =>
    work.then(
      () => 'accepted',
      (e: Any) => String(e.details?.reason ?? e.code)
    );
  const entry = async () => {
    const made = await write('create_draft_journal_entry', {
      date: '2027-02-01',
      entryType: 'Journal Entry',
      userRemark: 'Kế toán (synthetic)',
      lines: [
        { account: acc('4211'), debit: String(90 * M) },
        { account: acc('3388'), credit: String(90 * M) },
      ],
    });
    const name = String(made.name ?? made.draft?.name);
    await post('JournalEntry', name);
    return name;
  };
  const accountants = await entry();
  const closing = await entry();
  await fyo.db.update('JournalEntry', {
    name: closing,
    entryType: 'Closing Entry',
  });
  fyo.doc.removeFromCache('JournalEntry', closing);
  await invoice('SalesInvoice', MEMBER, INPUTS, 100 * M);
  const made = await write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  const own = String(made.name ?? made.draft?.name);
  await post('JournalEntry', own);
  t.deepEqual(
    (await distributionCandidates(fyo, '2025-12-31')).map((c) => c.entry),
    [accountants],
    'for another year: neither Pacioli’s own of 2026 nor the closing entry'
  );
  t.equal(
    await why(
      nameDistributionEntry(fyo, {
        fiscalYear: '2026',
        entry: accountants,
        ...who,
      })
    ),
    'DISTRIBUTION_POSTED',
    'Pacioli’s own is posted: the year is done'
  );
  const firm = await cooperative(false, 'tt133');
  t.equal(
    await why(
      nameDistributionEntry(firm.fyo, {
        fiscalYear: '2026',
        entry: 'JV-1001',
        ...who,
      })
    ),
    'NOT_A_COOPERATIVE'
  );
  t.end();
});

test('only the owner names it: a Delegate is refused on the settings route', async (t) => {
  const { fyo } = await cooperative(false);
  for (const body of [
    { distributionEntry: { fiscalYear: '2026', entry: 'JV-1' } },
    { withdrawDistributionEntry: { change: 'x' } },
    // Nor does one say what the split goes by.
    {
      cooperativePurposes: [
        {
          documentType: 'JournalEntry',
          document: 'JV-1',
          line: 'x',
          purpose: 'fund',
        },
      ],
    },
    {
      withdrawCooperativePurpose: {
        documentType: 'JournalEntry',
        document: 'JV-1',
        line: 'x',
      },
    },
    { memberAgreement: { party: MEMBER, began: '2027-01-01' } },
    { withdrawMemberAgreement: { change: 'x' } },
    { cooperativeYear: { fiscalYear: '2026', kind: 'not-separable' } },
    { withdrawCooperativeYear: { fiscalYear: '2026', kind: 'tax' } },
  ]) {
    const r = (await handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: {
          ...body,
          approverId: 'delegate-1',
          approverKind: 'delegate',
          reason: 'x',
        },
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    )) as Any;
    t.equal(r.payload.code, 'OWNER_ONLY', Object.keys(body)[0]);
  }
  t.end();
});

test('an older file, without the table: every row as it was, an open approval still posts, and it opens again', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-co1-'));
  const file = path.join(dir, 'older.books.db');
  const { fyo, write, invoice } = await cooperative(false, undefined, file);
  await invoice('SalesInvoice', MEMBER, INPUTS, 100 * M);
  const drafted = await write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  const name = String(drafted.name ?? drafted.draft?.name);
  const asked = await write('request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  await decideApproval(
    fyo,
    asked.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  opened.splice(opened.indexOf(fyo), 1);
  await fyo.close();

  const TABLE = 'CooperativeYearStatement';
  const raw = <T>(work: (db: BetterSQLite3.Database) => T): T => {
    const db = new BetterSQLite3(file);
    try {
      return work(db);
    } finally {
      db.close();
    }
  };
  const names = (db: BetterSQLite3.Database) =>
    (
      db.prepare("select name from sqlite_master where type='table'").all() as {
        name: string;
      }[]
    ).map((x) => x.name);
  /** Every stored row of the books and their approvals, as text. */
  const books = () =>
    raw((db) =>
      names(db)
        .filter((n) => n !== TABLE)
        .filter((n) =>
          /Ledger|Journal|Invoice|Approv|Cooperative|^Party$|^Account$/.test(n)
        )
        .sort()
        .map((n) => [
          n,
          JSON.stringify(db.prepare(`select * from "${n}"`).all()),
        ])
    );
  raw((db) => db.exec(`DROP TABLE "${TABLE}"`));
  t.notOk(raw(names).includes(TABLE), 'saved without the table');
  const before = books();
  t.ok(
    before.some(([n, rows]) => n === 'AccountingLedgerEntry' && rows !== '[]'),
    'with posted rows'
  );

  const once = await openCompanyFyo(file);
  t.deepEqual(
    await once.db.getAllRaw(TABLE, { fields: ['name'] }),
    [],
    'the table is there on open, empty'
  );
  await once.close();
  t.deepEqual(books(), before, 'every stored row byte for byte as before');

  const again = await openCompanyFyo(file);
  opened.push(again);
  t.deepEqual(books(), before, 'and after it is opened again');
  await invokeAgentTool(again, 'submit_document', {
    idempotencyKey: 'co1-older-file',
    agentId: 'coop-agent',
    reason: 'approved before the update',
    schemaName: 'JournalEntry',
    name,
  });
  const doc = await again.doc.getDoc(ModelNameEnum.JournalEntry, name);
  t.ok(doc.submitted, 'the approval from before still posts it');
  t.end();
});

test('a file from before the marks and the agreements: what was signed still posts, the old split says so, and the owner goes on from there', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-co1-'));
  const file = path.join(dir, 'step2.books.db');
  const old = await cooperative(false, undefined, file);
  const { fyo, write, invoice } = old;
  const approver = {
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'checked',
  };
  await invoice('SalesInvoice', MEMBER, INPUTS, 100 * M);
  const [distribution, entry] = [
    await write('draft_income_distribution', {
      fiscalYear: '2026',
      date: '2027-01-15',
    }),
    await write('create_draft_journal_entry', {
      date: '2027-01-20',
      lines: [
        { account: old.acc('6422'), debit: '1000000' },
        { account: old.acc('1121'), credit: '1000000' },
      ],
    }),
  ].map((d) => String(d.name ?? d.draft?.name));
  const bill = String(
    (
      await write('create_draft_purchase_invoice', {
        party: SUPPLIER,
        date: '2027-01-20',
        items: [{ item: OTHER, quantity: 1, rate: '2000000', tax: null }],
      })
    ).name
  );
  const waiting = [
    { schemaName: JE, name: distribution },
    { schemaName: JE, name: entry },
    { schemaName: 'PurchaseInvoice', name: bill },
  ];
  for (const doc of waiting) {
    const asked = await write('request_approval', doc);
    await decideApproval(
      fyo,
      asked.approval.id,
      { decision: 'approve', ...approver },
      APPROVER_TOKEN
    );
  }
  opened.splice(opened.indexOf(fyo), 1);
  await fyo.close();

  // As step 2 saved it: no such tables, no such columns.
  const LINES = [
    'SalesInvoiceItem',
    'PurchaseInvoiceItem',
    'JournalEntryAccount',
  ];
  const db = new BetterSQLite3(file);
  for (const table of ['CooperativeMark', 'CooperativeAgreement'])
    db.exec(`DROP TABLE "${table}"`);
  for (const [table, column] of [
    ...LINES.map((n) => [n, LINE_PURPOSE]),
    ['CooperativeYearStatement', 'value'],
    ['CooperativeYearStatement', 'withdrawnAt'],
  ])
    db.exec(`ALTER TABLE "${table}" DROP COLUMN "${column}"`);
  const rowsOf = (b: BetterSQLite3.Database) =>
    [...LINES, 'AccountingLedgerEntry', 'AgentApproval', 'JournalEntry'].map(
      (n) =>
        (b.prepare(`select * from "${n}" order by name`).all() as Any[]).map(
          ({ [LINE_PURPOSE]: _added, ...row }) => row
        )
    );
  const before = rowsOf(db);
  db.close();
  t.ok(
    before.every((rows) => rows.length),
    'rows in each'
  );

  const now = await openCompanyFyo(file);
  opened.push(now);
  const check = new BetterSQLite3(file);
  t.deepEqual(rowsOf(check), before, 'opened: every row as it was');
  t.deepEqual(
    LINES.map((n) =>
      check.prepare(`select count("${LINE_PURPOSE}") as n from "${n}"`).get()
    ),
    LINES.map(() => ({ n: 0 })),
    'and no line is given a purpose'
  );
  check.close();

  let seq = 0;
  const again = async (tool: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(now, tool, {
        idempotencyKey: `co1-step2-file-${++seq}`,
        agentId: 'coop-agent',
        reason: 'approved before the update',
        ...input,
      })
    ).result as Any;
  for (const doc of waiting.slice(1)) {
    await again('submit_document', doc);
    t.ok(
      (await now.doc.getDoc(doc.schemaName, doc.name)).submitted,
      `${doc.schemaName}: its approval from before still posts it`
    );
  }
  const tried = (await again('submit_document', waiting[0]).then(
    () => null,
    (e) => e
  )) as Any;
  t.ok(
    /was corrected since/.test(String(tried?.message)),
    `the old distribution doesn’t post: ${String(tried?.message)}`
  );
  await again('discard_draft', waiting[0]);

  const owner = { ...approver, reason: 'Đã kiểm tra (synthetic)' };
  await saveCooperativeSplit(
    now,
    { memberAgreement: { party: MEMBER, began: '2026-01-01' } },
    owner
  );
  const d = (
    await invokeAgentTool(now, 'get_income_distribution', {
      fiscalYear: '2026',
    })
  ).result as Any;
  t.deepEqual(
    split(d),
    { income: 100, fromMembers: 100, fromOthers: 0 },
    'the agreement recorded: the year is split'
  );
  t.end();
});

/** The example's four invoices, each bill with what it was for. */
async function example(c: Awaited<ReturnType<typeof cooperative>>) {
  await c.invoice('PurchaseInvoice', SUPPLIER, INPUTS, 80 * M, 'member-goods');
  await c.invoice('PurchaseInvoice', SUPPLIER, OTHER, 50 * M, 'others');
  await c.invoice('SalesInvoice', MEMBER, INPUTS, 100 * M);
  await c.invoice('SalesInvoice', BUYER, OTHER, 100 * M);
}
const BASIS = {
  revenue: '200000000',
  sharedCosts: '0',
  incomeTax: '0',
  beforeTax: { members: '20000000', others: '50000000', fund: '0' },
  afterTax: { members: '20000000', others: '50000000', fund: '0' },
  notSeparable: false,
};

test('inputs posted straight to expense: 20 and 50, as the decree has it', async (t) => {
  const c = await cooperative(false);
  await example(c);
  const d = await c.call('get_income_distribution', { fiscalYear: '2026' });
  t.deepEqual(split(d), { income: 70, fromMembers: 20, fromOthers: 50 });
  t.deepEqual(d.basis, BASIS);
  t.end();
});

test('what isn’t known yet: no figures and no draft, and each amount is named', async (t) => {
  const c = await cooperative(false, undefined, undefined, false);
  await c.invoice('PurchaseInvoice', SUPPLIER, INPUTS, 80 * M);
  await c.invoice('SalesInvoice', MEMBER, INPUTS, 100 * M);
  await c.invoice('SalesInvoice', BUYER, OTHER, 100 * M);
  for (const work of [
    c.call('get_income_distribution', { fiscalYear: '2026' }),
    c.write('draft_income_distribution', {
      fiscalYear: '2026',
      date: '2027-01-15',
    }),
  ]) {
    const e = (await work.then(
      () => null,
      (x) => x
    )) as Any;
    t.equal(e?.details?.reason, 'DISTRIBUTION_NOT_KNOWN');
    t.deepEqual(
      e?.details?.pending
        .map((p: Any) => [p.why, p.amount, p.documentType, p.party])
        .sort(),
      [
        ['agreement', '100000000', 'SalesInvoice', MEMBER],
        ['mark', '-80000000', 'PurchaseInvoice', ''],
      ],
      'why, how much and where'
    );
    t.ok(
      e?.details?.pending.every((p: Any) => p.line && p.document),
      'with the line to mark'
    );
  }
  t.end();
});

/** The fund's shares differ by side, so the two splits pay out differently. */
async function unlikeShares(
  fyo: Fyo,
  useMeasure: 'sales' | 'purchases' = 'sales'
) {
  await setCooperativeCharter(fyo, {
    date: '2026-02-01',
    kind: 'cooperative',
    funds: [
      {
        name: FUND,
        fromMembersPercent: '20',
        fromOthersPercent: '5',
        indivisible: true,
      },
    ],
    useSharePercent: '100',
    externalBasis: 'use',
    useMeasure,
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'Đại hội thành viên (synthetic)',
  } as Any);
}

test('use by purchases: an old draft is known again, though its use counted bills outside an agreement', async (t) => {
  const c = await cooperative(false);
  const { fyo, acc, invoice, say } = c;
  const SECOND = 'Thành viên B (synthetic)';
  await unlikeShares(fyo, 'purchases');
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: SECOND,
      role: 'Both',
      defaultAccount: acc('131'),
    })
    .sync();
  await recordCooperativeMember(fyo, {
    action: 'admit',
    party: SECOND,
    date: '2026-01-01',
    kind: 'official',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'Đại hội thành viên (synthetic)',
  } as Any);
  await example(c);
  await invoice('PurchaseInvoice', MEMBER, OTHER, 10 * M, 'others');
  // 30 charged, and 40 before its discount, as the old split counted use.
  await fyo.singles.AccountingSettings!.setAndSync({
    enableDiscounting: true,
    discountAccount: acc('811'),
  });
  await invoice(
    'PurchaseInvoice',
    SECOND,
    OTHER,
    40 * M,
    'others',
    '2026-03-10',
    25
  );
  await say({ memberAgreement: { party: SECOND, began: '2026-04-01' } });
  const right = await c.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  const [retained, fund, member] = (right.lines ?? right.accounts).map(
    (l: Any) => l.account
  );
  const staleness = async (fundGets: number, by: [string, number][]) => {
    const made = await c.write('create_draft_journal_entry', {
      date: '2027-01-15',
      referenceNumber: 'Income distribution 2026',
      lines: [
        { account: retained, debit: String(30 * M) },
        { account: fund, credit: String(fundGets * M) },
        ...by.map(([party, gets]) => ({
          account: member,
          credit: String(gets * M),
          party,
        })),
      ],
    });
    return distributionStaleness(
      await fyo.doc.getDoc(ModelNameEnum.JournalEntry, String(made.name)),
      '2026'
    );
  };
  t.equal(
    await staleness(4.5, [[MEMBER, 25.5]]),
    null,
    '20 and 10; the bill before the agreement isn’t use'
  );
  t.deepEqual(
    (
      await staleness(6, [
        [MEMBER, 4.8],
        [SECOND, 19.2],
      ])
    )?.fact,
    { what: 'split' },
    'the old split: 30 and 0, and both members’ bills as use, 10 to 40'
  );
  t.end();
});

test('a draft made under the old split: refused because Pacioli’s split was corrected, not because the books moved', async (t) => {
  const c = await cooperative(false);
  await unlikeShares(c.fyo);
  await example(c);
  const right = await c.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  const [retained, fund, member] = (right.lines ?? right.accounts).map(
    (l: Any) => l.account
  );
  const entry = async (fundGets: number, memberGets: number) => {
    const made = await c.write('create_draft_journal_entry', {
      date: '2027-01-15',
      referenceNumber: 'Income distribution 2026',
      lines: [
        { account: retained, debit: String(70 * M) },
        { account: fund, credit: String(fundGets * M) },
        { account: member, credit: String(memberGets * M), party: MEMBER },
      ],
    });
    return distributionStaleness(
      await c.fyo.doc.getDoc(ModelNameEnum.JournalEntry, String(made.name)),
      '2026'
    );
  };
  t.equal(await entry(6.5, 63.5), null, '20% of 20 and 5% of 50: right');
  const old = await entry(14, 56);
  t.deepEqual(old?.fact, { what: 'split' }, '20% of 70: the old split');
  t.ok(/was corrected/.test(String(old?.why)), old?.why);
  t.equal((await entry(10, 60))?.fact.what, 'fund', 'neither: what differs');

  await c.invoice('PurchaseInvoice', SUPPLIER, OTHER, 5 * M);
  t.equal(
    (await entry(14, 56))?.fact.what,
    'refused',
    'the books moved too, and that bill has no side'
  );
  t.end();
});

test('split the old way: a draft, a request, an approval and a posted entry each say so', async (t) => {
  const c = await cooperative(false);
  const { fyo, call, write, say } = c;
  await unlikeShares(fyo);
  // Both bills with others: 100 and -30, so 70 and 0 are paid out, just as
  // the old split had it. Then the owner says what the inputs were for.
  await c.invoice('PurchaseInvoice', SUPPLIER, INPUTS, 80 * M, 'others');
  await c.invoice('PurchaseInvoice', SUPPLIER, OTHER, 50 * M, 'others');
  await c.invoice('SalesInvoice', MEMBER, INPUTS, 100 * M);
  await c.invoice('SalesInvoice', BUYER, OTHER, 100 * M);
  const draft = () =>
    write('draft_income_distribution', {
      fiscalYear: '2026',
      date: '2027-01-15',
    });
  const ask = async (name: string) =>
    (await write('request_approval', { schemaName: JE, name })).approval;
  const approve = {
    decision: 'approve' as const,
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'checked',
  };
  const [plain, asked, approved] = [
    await draft(),
    await draft(),
    await draft(),
  ];
  const pending = await ask(asked.name);
  const done = await ask(approved.name);
  await decideApproval(fyo, done.id, approve, APPROVER_TOKEN);
  const { batch } = await write('request_batch_approval', {
    documents: [{ schemaName: JE, name: plain.name }],
  });
  t.deepEqual(
    [pending.distributionSplit, batch.distributionSplits[0].outOfDate],
    [SAID, undefined],
    'while right: the note, and nothing out of date'
  );

  const [bill] = (await fyo.db.getAllRaw('PurchaseInvoice', {
    fields: ['name'],
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  const [line] = await postedLines(fyo, 'PurchaseInvoice', bill.name);
  const inputs = {
    documentType: 'PurchaseInvoice',
    document: bill.name,
    line: line.line,
  };
  await say({ cooperativePurposes: [{ ...inputs, purpose: 'member-goods' }] });
  const entries = async () =>
    new Map<string, Any>(
      (await incomeDistributionPage(fyo, '2026')).entries.map((e) => [
        e.name,
        e,
      ])
    );
  const seen = await entries();
  for (const d of [plain, asked, approved])
    t.deepEqual(seen.get(d.name).stale?.fact, { what: 'split' }, 'the page');
  for (const id of [pending.id, done.id]) {
    const a = await call('get_approval', { id });
    t.equal(a.effectiveStatus, 'stale', `${a.status}: reads stale`);
    t.ok(a.distributionSplit.outOfDate, 'marked out of date');
    t.ok(
      /posting it would be refused: .*was corrected since\.$/.test(
        a.distributionSplit.note
      ),
      a.distributionSplit.note
    );
    t.notOk(
      a.distributionSplit.note.includes(DISTRIBUTION_SPLIT_NOTE),
      'not under the new note'
    );
  }
  const shown = await call('get_batch_approval', { id: batch.id });
  t.ok(shown.distributionSplits[0].outOfDate, 'in a batch too');
  const why = (work: Promise<unknown>) =>
    work.then(
      () => 'allowed',
      (e) => String((e as Error).message)
    );
  t.ok(
    /was corrected since/.test(
      await why(decideApproval(fyo, pending.id, approve, APPROVER_TOKEN))
    ),
    'approving is refused, with the reason'
  );
  t.ok(
    /was corrected since/.test(
      await why(
        write('submit_document', { schemaName: JE, name: approved.name })
      )
    ),
    'posting the approved one is refused, with the reason'
  );

  // Posted by an older Pacioli: the same rows, with the year's reference.
  const [retained, fund, member] = (approved.lines ?? approved.accounts).map(
    (l: Any) => l.account
  );
  const old = await write('create_draft_journal_entry', {
    date: '2027-01-15',
    lines: [
      { account: retained, debit: String(70 * M) },
      { account: fund, credit: String(14 * M) },
      { account: member, credit: String(56 * M), party: MEMBER },
    ],
  });
  await c.post(JE, old.name);
  await fyo.db.update(JE, {
    name: old.name,
    referenceNumber: 'Income distribution 2026',
  });
  const posted = (await entries()).get(old.name);
  t.deepEqual(
    [posted.status, posted.stale?.fact, posted.differences],
    [
      'posted',
      { what: 'split' },
      [
        { kind: 'fund', name: FUND, was: '14000000', now: '6500000' },
        { kind: 'member', name: MEMBER, was: '56000000', now: '63500000' },
      ],
    ],
    'posted: it stays, and the page says by how much for each'
  );

  // The year stops being known: the posted one still doesn't pass as right.
  await say({ withdrawCooperativePurpose: inputs });
  const bare = (await fyo.db.getAllRaw('CooperativeAgreement', {
    fields: ['actionId'],
    filters: { withdrawn: false },
  })) as { actionId: string }[];
  await say({ withdrawMemberAgreement: { change: bare[0].actionId } });
  const unknown = (await entries()).get(old.name);
  t.deepEqual(
    [unknown.stale?.fact.code, unknown.differences],
    ['DISTRIBUTION_SPLIT_CORRECTED', []],
    'the same books, not split yet'
  );
  await c.invoice('PurchaseInvoice', SUPPLIER, OTHER, 5 * M);
  t.equal(
    (await entries()).get(old.name).stale?.fact.code,
    'DISTRIBUTION_NOT_KNOWN',
    'the books moved too: nobody can say it matches'
  );
  t.end();
});

test('inputs through stock: 20 and 50 too, with nothing to mark', async (t) => {
  const { call, throughStock } = await cooperative(true);
  await throughStock('buy', SUPPLIER, INPUTS, 80 * M);
  await throughStock('buy', SUPPLIER, OTHER, 50 * M);
  await throughStock('sell', MEMBER, INPUTS, 100 * M);
  await throughStock('sell', BUYER, OTHER, 100 * M);
  const d = await call('get_income_distribution', { fiscalYear: '2026' });
  t.deepEqual(split(d), { income: 70, fromMembers: 20, fromOthers: 50 });
  t.deepEqual(d.basis, BASIS, 'each cost with the sale of its goods');
  t.end();
});

test('income of the indivisible fund goes to it whole (issue 267)', async (t) => {
  const c = await cooperative(false);
  const { fyo, call, write, post, say, acc } = c;
  await example(c);
  const shares = async () => {
    const d = await call('get_income_distribution', { fiscalYear: '2026' });
    return {
      income: Number(d.incomeAfterTax) / M,
      fund: Number(d.funds[0].amount) / M,
      members: Number(d.members[0].total) / M,
      fundAccount: String(d.funds[0].account),
    };
  };
  const before = await shares();
  const { fundAccount } = before;
  t.deepEqual(before, { income: 70, fund: 3.5, members: 66.5, fundAccount });
  const receive = async (account: string) => {
    const entry = await write('create_draft_journal_entry', {
      date: '2026-06-10',
      lines: [
        { account: acc('1121'), debit: String(10 * M) },
        { account, credit: String(10 * M) },
      ],
    });
    await post('JournalEntry', entry.name);
    return String(entry.name);
  };
  const whole = (n: number) => ({
    income: 70 + 10 * n,
    fund: 3.5 + 10 * n,
    members: 66.5,
    fundAccount,
  });
  const gift = await receive(acc('711'));
  await say({
    cooperativeYear: {
      fiscalYear: '2026',
      kind: 'cost-list',
      items: [{ account: acc('711'), entry: gift, side: 'fund' }],
    },
  });
  t.deepEqual(await shares(), whole(1), 'a gift, on 711: none to members');
  const interest = await receive(acc('515'));
  t.deepEqual(
    await shares(),
    { ...whole(1), income: 90, fund: 14, members: 76 },
    'interest nobody marked: from others'
  );
  const [, line] = await postedLines(fyo, 'JournalEntry', interest);
  await say({
    cooperativePurposes: [
      {
        documentType: 'JournalEntry',
        document: interest,
        line: line.line,
        purpose: 'fund',
      },
    ],
  });
  t.deepEqual(await shares(), whole(2), 'marked as on the fund’s money');
  const posted = await shares();
  await receive(fundAccount);
  t.deepEqual(await shares(), posted, 'posted to the fund itself: not shared');
  t.end();
});

/** The expense example with the year's distribution drafted. */
async function drafted() {
  const c = await cooperative(false);
  await example(c);
  const draft = await c.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  return { ...c, draft };
}
const JE = 'JournalEntry';
const SAID = { fiscalYear: '2026', note: DISTRIBUTION_SPLIT_NOTE };

/** The approver's page: GET /api/approvals or /api/approvals/batches?id. */
async function pageRead(fyo: Fyo, query: Record<string, string>) {
  const r = (await handleApprovalsRequest(
    {
      method: 'GET',
      query,
      body: undefined,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => fyo }
  )) as Any;
  return r.payload;
}

test('265: the note names the rule, both decrees, what can be wrong and who checks', (t) => {
  for (const said of [
    "Don't approve this distribution",
    'tax office',
    'accountant has checked the split',
    'costs directly related to business with members',
    'Decree 113/2024 Art. 20',
    'from 2027-02-01, Decree 440/2026 Art. 24',
    'The rules leave these points open',
    // VN-Q25, Q26, Q30, Q31 and Q33, in words.
    '(1) Whether management costs',
    "(2) Whether members' produce",
    '(3) Whether a loss on one side',
    '(4) How much income tax each side bears',
    '(5) How much income is exempt from tax',
    'the year is done',
  ])
    t.ok(DISTRIBUTION_SPLIT_NOTE.includes(said), said);
  t.notOk(/VN-Q\d/.test(DISTRIBUTION_SPLIT_NOTE), 'in words, not by number');
  const all = DISTRIBUTION_NOT_SEPARABLE_NOTE;
  t.ok(
    /can't be separated/.test(all) &&
      all.includes('(1) How much income tax each side bears') &&
      all.includes('(2) How much income is exempt from tax') &&
      !all.includes('(3)') &&
      !/management costs|members' produce/.test(all),
    'a year that can’t be separated: only what still matters'
  );
  t.end();
});

test('265: the figures, the draft and its approval say not to approve before an accountant has checked', async (t) => {
  const { fyo, call, write, draft } = await drafted();
  const read = await call('get_income_distribution', { fiscalYear: '2026' });
  t.ok(
    read.notes[0].startsWith(DISTRIBUTION_SPLIT_NOTE),
    'get_income_distribution: first among its notes'
  );
  t.ok(
    draft.notes[0].startsWith(DISTRIBUTION_SPLIT_NOTE),
    'draft_income_distribution: first among its notes'
  );
  const asked = await write('request_approval', {
    schemaName: JE,
    name: draft.name,
  });
  t.deepEqual(asked.approval.distributionSplit, SAID, 'request_approval');
  const { id, contentHash } = asked.approval;
  const got = await call('get_approval', { id });
  t.deepEqual(got.distributionSplit, SAID, 'get_approval');
  t.deepEqual(
    [got.current, got.currentContentHash, got.effectiveStatus],
    [true, contentHash, 'pending'],
    'nothing signed changed: still current and pending'
  );
  t.notOk(
    JSON.stringify(got.snapshot).includes('113/2024'),
    'not in what is signed'
  );
  const listed = (await pageRead(fyo, {})).approvals.find(
    (a: Any) => a.id === id
  );
  t.deepEqual(listed.distributionSplit, SAID, 'the approver’s read');

  // A warning, never a stop: it can still be approved, says so until it is
  // posted, and then no longer.
  await decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'the accountant checked it',
    },
    APPROVER_TOKEN
  );
  t.deepEqual(
    (await call('get_approval', { id })).distributionSplit,
    SAID,
    'approved, not posted: still said'
  );
  // Why its words say to leave it unposted: nothing withdraws an approval.
  try {
    await write('discard_draft', { schemaName: JE, name: draft.name });
    t.fail('an approved draft was discarded');
  } catch (e) {
    t.equal(
      (e as Any).details?.draftCode,
      'DRAFT_IN_APPROVAL',
      'approved: it can’t be discarded'
    );
  }
  await write('submit_document', { schemaName: JE, name: draft.name });
  t.equal(
    (await call('get_approval', { id })).distributionSplit,
    undefined,
    'posted: not said'
  );
  t.end();
});

test('265: a batch names its distribution, and only that one', async (t) => {
  const { fyo, call, write, draft, acc } = await drafted();
  const plain = await write('create_draft_journal_entry', {
    date: '2027-01-15',
    referenceNumber: 'Income distribution',
    lines: [
      { account: acc('6422'), debit: '1000000' },
      { account: acc('1121'), credit: '1000000' },
    ],
  });
  const asked = await write('request_batch_approval', {
    documents: [plain.name, draft.name].map((name) => ({
      schemaName: JE,
      name,
    })),
  });
  const want = [{ schemaName: JE, name: draft.name, ...SAID }];
  t.deepEqual(asked.batch.distributionSplits, want, 'request_batch_approval');
  const id = asked.batch.id;
  t.deepEqual(
    (await call('get_batch_approval', { id })).distributionSplits,
    want,
    'get_batch_approval'
  );
  const alone = await write('request_approval', {
    schemaName: JE,
    name: plain.name,
  });
  t.equal(
    alone.approval.distributionSplit,
    undefined,
    'an entry that distributes no year: nothing'
  );
  const other = await write('request_batch_approval', {
    documents: [{ schemaName: JE, name: plain.name }],
  });
  t.notOk('distributionSplits' in other.batch, 'a batch without one: nothing');

  // Posted through this batch while two other requests for it are open.
  const own = await write('request_approval', {
    schemaName: JE,
    name: draft.name,
  });
  t.deepEqual(own.approval.distributionSplit, SAID, 'its own request: said');
  const second = await write('request_batch_approval', {
    documents: [{ schemaName: JE, name: draft.name }],
  });
  t.deepEqual(second.batch.distributionSplits, want, 'a second batch: said');
  await decideBatch(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'the accountant checked it',
    },
    APPROVER_TOKEN
  );
  await write('submit_batch', { batchId: id });
  const left = await call('get_approval', { id: own.approval.id });
  t.deepEqual(
    [left.status, left.distributionSplit],
    ['pending', undefined],
    'posted through the first batch: its own request says nothing'
  );
  const later = await call('get_batch_approval', { id: second.batch.id });
  t.deepEqual(
    [later.status, later.distributionSplits],
    ['pending', undefined],
    'nor does the second batch, still waiting'
  );
  t.end();
});

test('265: the way out: rejected, then the accountant’s amounts as an ordinary journal entry post', async (t) => {
  const { fyo, call, write, post, draft } = await drafted();
  const asked = await write('request_approval', {
    schemaName: JE,
    name: draft.name,
  });
  await decideApproval(
    fyo,
    asked.approval.id,
    {
      decision: 'reject',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'the split is wrong',
    },
    APPROVER_TOKEN
  );
  t.equal(
    (await call('get_approval', { id: asked.approval.id })).distributionSplit,
    undefined,
    'rejected: no longer said'
  );
  const both = await write('request_batch_approval', {
    documents: [{ schemaName: JE, name: draft.name }],
  });
  t.ok(both.batch.distributionSplits, 'asked again in a batch: said');
  await decideBatch(
    fyo,
    both.batch.id,
    {
      decision: 'reject',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'the split is wrong',
    },
    APPROVER_TOKEN
  );
  t.equal(
    (await call('get_batch_approval', { id: both.batch.id }))
      .distributionSplits,
    undefined,
    'the batch rejected: no longer said'
  );
  await write('discard_draft', { schemaName: JE, name: draft.name });
  // The accountant's split, on the accounts the draft used.
  const byAccount = draft.lines ?? draft.accounts;
  t.equal(byAccount.length, 3, '4211, the fund, the member');
  const [retained, fund, member] = byAccount.map((l: Any) => l.account);
  const own = await write('create_draft_journal_entry', {
    date: '2027-01-15',
    userRemark: 'The accountant’s split of 2026 (synthetic)',
    lines: [
      { account: retained, debit: '70000000' },
      { account: fund, credit: '3500000' },
      { account: member, credit: '66500000', party: MEMBER },
    ],
  });
  const again = await write('request_approval', {
    schemaName: JE,
    name: own.name,
  });
  t.equal(again.approval.distributionSplit, undefined, 'nothing to say');
  await post(JE, own.name);
  const [row] = (await fyo.db.getAllRaw(JE, {
    fields: ['submitted'],
    filters: { name: own.name },
  })) as Any[];
  t.ok(row.submitted, 'posted');

  // KNOWN FAULT, for round 2: a year's distribution is found by its
  // reference alone, so Pacioli doesn't know this year is done, and drafts
  // it a second time. Until then the tool and the page say not to ask.
  const second = await write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  t.ok(second.name, 'KNOWN FAULT: the same year is drafted again');
  t.ok(
    draftIncomeDistributionTool.description.includes(
      "Once that entry is posted, don't draft this year's distribution again"
    ),
    'the tool says not to'
  );
  t.ok(
    getIncomeDistributionTool.description.includes("don't draft it again"),
    'so does the one that reads it'
  );
  void call;
  t.end();
});

test('265: the same reference in a company that is no cooperative: nothing', async (t) => {
  const { fyo, write, acc } = await cooperative(false, 'tt133');
  const entry = await write('create_draft_journal_entry', {
    date: '2027-01-15',
    referenceNumber: 'Income distribution 2026',
    lines: [
      { account: acc('6422'), debit: '1000000' },
      { account: acc('1121'), credit: '1000000' },
    ],
  });
  const asked = await write('request_approval', {
    schemaName: JE,
    name: entry.name,
  });
  t.equal(asked.approval.distributionSplit, undefined);
  void fyo;
  t.end();
});

/** Approved while right; `decided` by the owner, on its own or in a batch. */
async function approvedDistribution(inBatch: boolean) {
  const c = await cooperative(false);
  const who = {
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'Khóa sổ tháng một (synthetic)',
  };
  const month = () =>
    c.call('get_period_close_check', {
      fromDate: '2027-01-01',
      toDate: '2027-01-31',
    });
  const refused = (work: Promise<unknown>): Promise<Any> =>
    work.then(
      () => null,
      (e) => e
    );
  await c.invoice('SalesInvoice', MEMBER, INPUTS, 100 * M);
  const draft = await c.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  const old = { schemaName: JE, name: String(draft.name) };
  let approvalId: string;
  if (inBatch) {
    const asked = await c.write('request_batch_approval', { documents: [old] });
    approvalId = asked.batch.id;
    await decideBatch(
      c.fyo,
      approvalId,
      { decision: 'approve', ...who },
      APPROVER_TOKEN
    );
  } else {
    const asked = await c.write('request_approval', old);
    approvalId = asked.approval.id;
    await decideApproval(
      c.fyo,
      approvalId,
      { decision: 'approve', ...who },
      APPROVER_TOKEN
    );
  }
  return { ...c, who, month, refused, old, approvalId };
}

test('265: an approved distribution posting would refuse: month end names it and why; the month still locks; tried, refused, then discarded', async (t) => {
  const { fyo, call, write, post, invoice, who, month, refused, old, ...a } =
    await approvedDistribution(false);
  const right = await month();
  t.equal(right.ready, false, 'approved and not posted: not ready');
  t.notOk(
    'distributionsNotPosting' in right,
    'still right: not listed, for trying to post it would post it'
  );

  await invoice('SalesInvoice', BUYER, OTHER, 50 * M);
  const early = await refused(write('discard_draft', old));
  t.equal(
    early?.details?.draftCode,
    'DRAFT_IN_APPROVAL',
    'not before it is tried'
  );
  const named = await month();
  t.equal(named.ready, false, 'month end stays not ready');
  t.deepEqual(
    named.distributionsNotPosting.map((d: Any) => [
      d.approvalId,
      d.name,
      d.date,
      d.stale.kind,
      d.stale.fact.what,
    ]),
    [[a.approvalId, old.name, '2027-01-15', 'changed', 'income']],
    'named, with why'
  );

  const lock = await setPeriodLock(fyo, { lockDate: '2027-01-31', ...who });
  t.equal(lock.after, '2027-01-31', 'the month can be closed all the same');

  const fresh = await write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-02-05',
  });
  t.equal(
    (await month()).distributionsNotPosting[0].stale.replacedBy?.entry,
    fresh.name,
    'the newer draft that takes its place is named'
  );
  await post(JE, fresh.name);
  t.deepEqual(
    (await call('get_income_distribution', { fiscalYear: '2026' })).posted,
    [fresh.name],
    'only the new one counts as distributed'
  );
  t.equal(
    (await month()).distributionsNotPosting[0].stale.kind,
    'posted',
    'the old one is still named, now because the year is done'
  );

  const tried = await refused(write('submit_document', old));
  t.equal(tried?.details?.reason, 'DISTRIBUTION_STALE');
  t.ok(/ Discard it\.$/.test(tried.message), tried.message);
  await write('discard_draft', old);
  const after = await month();
  t.equal(after.ready, true, 'discarded: ready');
  t.notOk('distributionsNotPosting' in after, 'and nothing to name');
  t.end();
});

test('265: the same, approved in a batch: named by the batch, refused with “Discard it”, then discarded', async (t) => {
  const { write, invoice, month, refused, old, approvalId } =
    await approvedDistribution(true);
  t.notOk('distributionsNotPosting' in (await month()), 'still right');
  await invoice('SalesInvoice', BUYER, OTHER, 50 * M);
  t.deepEqual(
    (await month()).distributionsNotPosting.map((d: Any) => [
      d.approvalId,
      d.name,
    ]),
    [[approvalId, old.name]]
  );
  const tried = await refused(write('submit_document', old));
  t.ok(
    / Discard it, then draft it again\.$/.test(tried?.message),
    tried?.message
  );
  await write('discard_draft', old);
  t.equal((await month()).ready, true, 'ready after the discard');
  t.end();
});

/** What a refused call names: its first issue's field and code, or null. */
const issueOf = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (e: Any) => {
      const [i] = e.details?.issues ?? [];
      return i ? [i.field, i.code] : [e.code];
    }
  );

test('a draft’s line says what it is for: given, shown, changed, and refused where it can’t be', async (t) => {
  const { fyo, write, call, acc } = await cooperative(false);
  const own = async (schemaName: string, name: string) =>
    (await postedLines(fyo, schemaName, name)).map((l) => l.own);
  const line = (purpose?: string, item = INPUTS) => ({
    item,
    quantity: 1,
    rate: '1000000',
    tax: null,
    ...(purpose ? { cooperativePurpose: purpose } : {}),
  });
  const bill = { party: SUPPLIER, date: '2026-05-10' };
  const made = await write('create_draft_purchase_invoice', {
    ...bill,
    items: [line('member-goods'), line(undefined, OTHER)],
  });
  const name = String(made.name ?? made.draft?.name);
  t.deepEqual(await own('PurchaseInvoice', name), ['member-goods', null]);
  const asked = await write('request_approval', {
    schemaName: 'PurchaseInvoice',
    name,
  });
  const { snapshot } = await call('get_approval', { id: asked.approval.id });
  t.equal(
    snapshot.items[0].cooperativePurpose,
    'member-goods',
    'the approver sees it on the line'
  );
  t.notOk(
    'cooperativePurpose' in snapshot.items[1],
    'and nothing on the other'
  );
  const changed = await write('update_draft_invoice', {
    schemaName: 'PurchaseInvoice',
    name,
    ...bill,
    items: [line('others'), line(undefined, OTHER)],
  });
  t.deepEqual(await own('PurchaseInvoice', name), ['others', null]);
  t.ok(changed.approvalsInvalidated.length, 'the approval no longer holds');
  const twice = (await write('create_draft_purchase_invoice', {
    ...bill,
    items: [line('member-goods'), line('others')],
  }).then(
    () => null,
    (e) => e
  )) as Any;
  t.ok(
    /its own cost centre or project/.test(
      String(twice?.details?.issues?.[0]?.message)
    ),
    'one item for two purposes: refused with the way to do it'
  );

  // In a batch, too, the purpose is part of what is approved.
  const { batch } = await write('request_batch_approval', {
    documents: [{ schemaName: 'PurchaseInvoice', name }],
  });
  await write('update_draft_invoice', {
    schemaName: 'PurchaseInvoice',
    name,
    ...bill,
    items: [line('member-goods'), line(undefined, OTHER)],
  });
  t.equal(
    (await call('get_batch_approval', { id: batch.id, checkCurrent: true }))
      .effectiveStatus,
    'stale',
    'a purpose changed since: the batch is stale'
  );

  const sale = (party: string, purpose: string) =>
    write('create_draft_sales_invoice', {
      party,
      date: '2026-05-10',
      items: [line(purpose)],
    });
  const field = 'items[0].cooperativePurpose';
  for (const purpose of ['member-goods', 'member-produce', 'member-loan'])
    t.deepEqual(
      await issueOf(sale(BUYER, purpose)),
      [field, 'PURPOSE_NOT_MEMBER'],
      `${purpose}: not to someone who isn’t a member`
    );
  t.equal(await issueOf(sale(BUYER, 'member-brokering')), null, 'a fee can');
  t.equal(await issueOf(sale(MEMBER, 'member-goods')), null, 'to a member');

  const entry = (cash?: string, cost?: string) =>
    write('create_draft_journal_entry', {
      date: '2026-05-10',
      lines: [
        {
          account: acc('6422'),
          debit: '1000000',
          ...(cost ? { cooperativePurpose: cost } : {}),
        },
        {
          account: acc('1121'),
          credit: '1000000',
          ...(cash ? { cooperativePurpose: cash } : {}),
        },
      ],
    });
  t.deepEqual(await issueOf(entry('others')), [
    'lines[1].cooperativePurpose',
    'PURPOSE_NOT_SPLIT',
  ]);
  const je = await entry(undefined, 'others');
  t.deepEqual(await own(JE, String(je.name)), ['others', null]);

  const company = await cooperative(false, 'tt133');
  t.deepEqual(
    await issueOf(
      company.write('create_draft_purchase_invoice', {
        ...bill,
        items: [line('others')],
      })
    ),
    [field, 'NOT_A_COOPERATIVE']
  );
  t.end();
});

test('the approver of a sale to a member sees the agreement it counts under, or that there is none', async (t) => {
  const { fyo, write, call, say } = await cooperative(
    false,
    undefined,
    undefined,
    false
  );
  const draft = async (party: string, date = '2026-05-10') => {
    const made = await write('create_draft_sales_invoice', {
      party,
      date,
      items: [{ item: INPUTS, quantity: 1, rate: '1000000', tax: null }],
    });
    return String(made.name ?? made.draft?.name);
  };
  const [first, later, buyers] = [
    await draft(MEMBER),
    await draft(MEMBER, '2026-07-10'),
    await draft(BUYER),
  ];
  const documents = [first, later, buyers].map((name) => ({
    schemaName: 'SalesInvoice',
    name,
  }));
  const ask = async (name: string) =>
    (await write('request_approval', { schemaName: 'SalesInvoice', name }))
      .approval.id;
  const ids = [await ask(first), await ask(later), await ask(buyers)];
  const { batch } = await write('request_batch_approval', { documents });
  const shown = async () => ({
    single: await Promise.all(
      ids.map(
        async (id) => (await call('get_approval', { id })).memberAgreement
      )
    ),
    batch: (
      (await call('get_batch_approval', { id: batch.id }))
        .memberAgreementsMissing ?? []
    ).map((m: Any) => m.name),
  });
  const none = (date: string) => ({ party: MEMBER, date, agreement: null });
  t.deepEqual(await shown(), {
    single: [none('2026-05-10'), none('2026-07-10'), undefined],
    batch: [first, later],
  });
  await say({
    memberAgreement: {
      party: MEMBER,
      began: '2026-05-01',
      ended: '2026-05-31',
    },
  });
  t.deepEqual(
    await shown(),
    {
      single: [
        {
          party: MEMBER,
          date: '2026-05-10',
          agreement: { began: '2026-05-01', ended: '2026-05-31' },
        },
        none('2026-07-10'),
        undefined,
      ],
      batch: [later],
    },
    'recorded since: each by its own day, and the sale to others has none'
  );
  t.equal(
    (await call('get_approval', { id: ids[0] })).effectiveStatus,
    'pending',
    'nothing signed changes'
  );
  await decideApproval(
    fyo,
    ids[1],
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  await write('submit_document', { schemaName: 'SalesInvoice', name: later });
  t.pass('none covers it: it is said, not refused');

  // For members, but paid by someone who isn't one: no agreement to look for.
  const fee = await write('create_draft_sales_invoice', {
    party: BUYER,
    date: '2026-05-10',
    items: [
      {
        item: INPUTS,
        quantity: 1,
        rate: '1000000',
        tax: null,
        cooperativePurpose: 'member-brokering',
      },
    ],
  });
  const asked = await ask(String(fee.name ?? fee.draft?.name));
  t.equal(
    (await call('get_approval', { id: asked })).memberAgreement,
    undefined,
    'a brokering fee from a buyer: the buyer needs no agreement'
  );

  // A credit note in a batch says which sale it goes by, and that sale's day.
  const back = (await (
    (await fyo.doc.getDoc('SalesInvoice', later)) as Any
  ).getReturnDoc()) as Any;
  await back.set('returnReason', 'Trả hàng (synthetic)');
  await back.set('date', parseCalendarDate('2026-08-10'));
  await back.sync();
  const { batch: returns } = await write('request_batch_approval', {
    documents: [{ schemaName: 'SalesInvoice', name: String(back.name) }],
  });
  t.deepEqual(
    (await call('get_batch_approval', { id: returns.id }))
      .memberAgreementsMissing,
    [
      {
        schemaName: 'SalesInvoice',
        name: String(back.name),
        party: MEMBER,
        date: '2026-07-10',
        original: later,
      },
    ]
  );
  t.end();
});

test('360: each can be confirmed with a passkey', (t) => {
  twice.all(t, ['withdrawDistributionEntry']);
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
