/**
 * Pacioli (#113 C5, task m113; plan-113 row C5, the lead's L-4; words
 * team/task/m113/words-m113.md): a Vietnamese cooperative's agent tools.
 * - get_cooperative_charter, get_members (with capital) and
 *   get_member_business (dates filtered in the query, inclusive).
 * - draft_member_capital: contributed, returned and transferred, each ONE
 *   journal entry for approval; the caps of Art. 74 listed, never refused;
 *   Art. 90's open balances on a return; the transfer note.
 * - The invoice tools take and show memberTransaction, with the core's
 *   refusal's code and params.
 * Synthetic companies and parties only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { recordCooperativeMember, setCooperativeCharter } from '../cooperative';
import {
  CAP_REMARK_ENDING,
  shareHundredths,
  TRANSFER_NOTE,
} from '../tools/memberCapital';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-cooperative-tools-113';
const A = 'Xã viên A (synthetic)';
const B = 'Xã viên B (synthetic)';
const C = 'Xã viên C (synthetic)';
const D = 'Khách ngoài D (synthetic)';
const ITEM = 'Lúa giống (synthetic)';
const owner = {
  approverId: 'Chủ nhiệm HTX (synthetic)',
  approverKind: 'human' as const,
  reason: 'Đại hội (synthetic)',
};
const opened: Fyo[] = [];
const accounts = new Map<Fyo, Record<string, string>>();
let seq = 0;

async function company(organizationType: string): Promise<Fyo> {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `HTX Công cụ ${organizationType} ${++seq} (synthetic)`,
    bankName: 'NH Mẫu',
    country: 'Vietnam',
    organizationType,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  const typed = async (accountType: string) =>
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { isGroup: false, accountType },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    )[0].name;
  for (const name of [A, B, C, D])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  accounts.set(fyo, {
    receivableAccount: await typed('Receivable'),
    payableAccount: await typed('Payable'),
  });
  const leaf = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { isGroup: false, rootType },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    )[0].name;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: ITEM,
      for: 'Both',
      itemType: 'Product',
      incomeAccount: await leaf('Income'),
      expenseAccount: await leaf('Expense'),
    })
    .sync();
  opened.push(fyo);
  return fyo;
}

/** The invoice tools' account, given (the parties have no default). */
function withAccount(f: Fyo, name: string, input: Record<string, unknown>) {
  const a = accounts.get(f)!;
  if (name === 'create_draft_sales_invoice')
    return { receivableAccount: a.receivableAccount, ...input };
  if (name === 'create_draft_purchase_invoice')
    return { payableAccount: a.payableAccount, ...input };
  if (name === 'update_draft_invoice')
    return {
      account:
        input.schemaName === 'SalesInvoice'
          ? a.receivableAccount
          : a.payableAccount,
      ...input,
    };
  return input;
}

const tool = async (f: Fyo, name: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(f, name, {
      ...(name.startsWith('get_')
        ? {}
        : {
            idempotencyKey: `m113-key-${++seq}`,
            agentId: 'coop-agent',
            reason: 'm113 test',
          }),
      ...withAccount(f, name, input),
    })
  ).result as Any;

const refused = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => e as Any
  );

async function post(f: Fyo, schemaName: string, name: string) {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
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
  return tool(f, 'submit_document', { schemaName, name });
}

async function bankOf(fyo: Fyo): Promise<string> {
  const [bank] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  return bank.name;
}

async function coop(kind = 'cooperative'): Promise<Fyo> {
  const f = await company('cooperative');
  await setCooperativeCharter(f, {
    date: '2026-01-01',
    kind,
    funds: [
      {
        name: 'Quỹ đầu tư phát triển',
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
  });
  for (const [party, k] of [
    [A, 'official'],
    [B, 'official'],
    [C, 'associate-capital'],
  ])
    await recordCooperativeMember(f, {
      action: 'admit',
      party,
      kind: k,
      date: '2026-01-01',
      ...owner,
    });
  return f;
}

const capital = (f: Fyo, input: Record<string, unknown>) =>
  tool(f, 'draft_member_capital', { date: '2026-03-01', ...input });

test('the reads: refused for another type; the charter, members with capital', async (t) => {
  const llc = await company('tt133');
  for (const name of ['get_cooperative_charter', 'get_members'])
    t.equal(
      (await refused(tool(llc, name, { asOf: '2026-03-01' })))?.details?.reason,
      'NOT_A_COOPERATIVE',
      `${name}: not a cooperative`
    );
  t.equal(
    (
      await refused(
        tool(llc, 'get_member_business', {
          fromDate: '2026-01-01',
          toDate: '2026-12-31',
        })
      )
    )?.details?.reason,
    'NOT_A_COOPERATIVE'
  );

  const f = await coop();
  const ch = await tool(f, 'get_cooperative_charter', { asOf: '2026-03-01' });
  t.equal(ch.inForce.useSharePercent, '60%');
  t.equal(ch.inForce.funds[0].indivisible, true);
  t.equal(ch.changes.length, 1);
  t.ok(/preview/.test(ch.note));
  t.equal(
    (await tool(f, 'get_cooperative_charter', { asOf: '2025-12-31' })).inForce,
    null,
    'none before its day'
  );

  const bank = await bankOf(f);
  for (const [party, amount] of [
    [A, '6000000'],
    [B, '3000000'],
    [C, '1000000'],
  ]) {
    const d = await capital(f, {
      kind: 'contributed',
      party,
      amount,
      bankAccount: bank,
    });
    await post(f, 'JournalEntry', d.name);
  }
  const m = await tool(f, 'get_members', { asOf: '2026-03-01' });
  t.deepEqual(
    m.members.map((x: Any) => [x.party, x.kind, x.capital, x.capitalPercent]),
    [
      [A, 'official', '6000000.00', '60%'],
      [B, 'official', '3000000.00', '30%'],
      [C, 'associate-capital', '1000000.00', '10%'],
    ].sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    'each member’s capital and share'
  );
  t.equal(m.capitalContributed, '10000000.00');
  t.equal(m.currency, 'VND');
  t.ok(m.accounts.membersCapital, 'the account');
  const before = await tool(f, 'get_members', { asOf: '2026-02-28' });
  t.ok(
    before.members.every((x: Any) => x.capital === '0.00'),
    'nothing held before the entries'
  );
});

test('draft_member_capital: contributed, with the caps listed and nothing posted', async (t) => {
  const f = await coop();
  const bank = await bankOf(f);
  const d = await capital(f, {
    kind: 'contributed',
    party: A,
    amount: '4000000',
    bankAccount: bank,
  });
  t.equal(d.submitted, false, 'a draft');
  t.equal(
    d.userRemark,
    // Task lr1: a Vietnamese company's remark is in vi.
    `Thành viên ${A} góp vốn. ${A} sẽ nắm 100% vốn đã góp, vượt mức 30% mà một thành viên được nắm trong hợp tác xã (Luật Hợp tác xã 2023, Điều 74). Vốn điều lệ còn tính cả vốn đã cam kết góp nhưng chưa góp, mà Pacioli không biết: hãy đối chiếu tỷ lệ với số đó trước khi duyệt.`,
    'the remark carries the cap above (Product/UX S2-1)'
  );
  // Task en1: the English copy, for an approver reading the page in en.
  t.equal(
    d.remarkEn,
    `Capital contributed by ${A}. ${A} would hold 100% of the capital contributed, above the 30% one member may hold in a cooperative (Law on Cooperatives 2023, Art. 74). ${CAP_REMARK_ENDING}`,
    'en1: the copy carries the same cap, in en'
  );
  const acc = d.memberCapital.account;
  t.deepEqual(
    d.accounts.map((l: Any) => [l.account, l.debit, l.credit, l.party ?? null]),
    [
      [bank, '4000000.00', '0.00', null],
      [acc, '0.00', '4000000.00', A],
    ],
    'Dr the bank / Cr members’ capital naming the member'
  );
  t.ok(
    /^Drafted: Capital contributed by .*, .*4\.000\.000.* on 2026-03-01\. Nothing posts until it is approved\.$/.test(
      d.words
    ),
    d.words
  );
  const [mine, assoc, foreign] = d.checks;
  t.deepEqual(
    [mine.check, mine.status, mine.details.percent, mine.details.limitPercent],
    ['memberCap', 'listed', '100%', 30],
    'the only capital: above 30%, listed'
  );
  t.ok(/not a refusal/.test(mine.words) && /Art\. 74/.test(mine.words));
  t.deepEqual([assoc.check, assoc.status], ['associatesCap', 'clear']);
  t.deepEqual([foreign.check, foreign.status], ['foreignCap', 'notChecked']);
  t.equal(
    (
      (await f.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['name'],
        filters: { referenceName: d.name },
      })) as unknown[]
    ).length,
    0,
    'nothing posted'
  );
  await post(f, 'JournalEntry', d.name);

  // B's contribution: B holds 3/7 ≈ 42.86%, listed; the clear words when within.
  const b = await capital(f, {
    kind: 'contributed',
    party: B,
    amount: '3000000',
    bankAccount: bank,
  });
  t.equal(b.checks[0].details.percent, '42.86%');
  t.deepEqual(
    b.checks
      .filter((x: Any) => x.check === 'memberCap')
      .map((x: Any) => [x.details.party, x.details.named, x.status]),
    [
      [B, 1, 'listed'],
      [A, 0, 'listed'],
    ],
    'A, not named, is above too: listed (Product/UX S3-2)'
  );
  await post(f, 'JournalEntry', b.name);
  const c = await capital(f, {
    kind: 'contributed',
    party: C,
    amount: '1000000',
    bankAccount: bank,
  });
  t.deepEqual(
    [c.checks[0].status, c.checks[0].words],
    [
      'clear',
      `${C} would hold 12.5% of the capital contributed. One member may hold at most 30% (Law on Cooperatives 2023, Art. 74).`,
    ],
    'within: said, clear'
  );
  t.equal(
    c.checks.find((x: Any) => x.check === 'associatesCap').words,
    'Associate members with capital would hold 12.5% together. Together they may hold at most 30% (Art. 74).'
  );

  // Refusals before drafting.
  const r = await refused(
    capital(f, { kind: 'contributed', party: A, amount: '1' })
  );
  t.equal(r?.details?.issues?.[0]?.field, 'bankAccount', 'a bank is needed');
  const r2 = await refused(
    capital(f, {
      kind: 'contributed',
      party: A,
      amount: '1',
      bankAccount: acc,
    })
  );
  t.ok(/not an enabled Bank or Cash/.test(r2?.message), r2?.message);
  const r3 = await refused(
    capital(f, {
      kind: 'contributed',
      party: D,
      amount: '1000',
      bankAccount: bank,
    })
  );
  t.equal(r3?.details?.reason, 'MEMBER_CAPITAL_PARTY', 'the core’s rule');
  t.ok(/must name a member who holds capital/.test(r3?.message), r3?.message);
});

test('draft_member_capital: a union’s 40%; another type; no members yet', async (t) => {
  const u = await coop('union');
  const d = await capital(u, {
    kind: 'contributed',
    party: A,
    amount: '1000',
    bankAccount: await bankOf(u),
  });
  t.equal(d.checks[0].details.limitPercent, 40);
  t.ok(/union of cooperatives/.test(d.checks[0].words), d.checks[0].words);

  const llc = await company('tt133');
  t.equal(
    (
      await refused(
        capital(llc, {
          kind: 'contributed',
          party: A,
          amount: '1000',
          bankAccount: await bankOf(llc),
        })
      )
    )?.details?.reason,
    'NOT_A_COOPERATIVE'
  );
  const empty = await company('cooperative');
  t.equal(
    (
      await refused(
        capital(empty, {
          kind: 'contributed',
          party: A,
          amount: '1000',
          bankAccount: await bankOf(empty),
        })
      )
    )?.details?.reason,
    'MEMBERS_NOT_RECORDED'
  );
});

test('draft_member_capital: returned, with Art. 90 and the member’s open balances; never beyond what they hold', async (t) => {
  const f = await coop();
  const bank = await bankOf(f);
  await post(
    f,
    'JournalEntry',
    (
      await capital(f, {
        kind: 'contributed',
        party: A,
        amount: '5000000',
        bankAccount: bank,
        date: '2026-02-01',
      })
    ).name
  );
  const over = await refused(
    capital(f, {
      kind: 'returned',
      party: A,
      amount: '5000001',
      bankAccount: bank,
    })
  );
  t.deepEqual(
    [over?.details?.reason, over?.details?.held],
    ['MEMBER_CAPITAL_NOT_HELD', '5000000.00']
  );
  t.ok(
    /can't be returned to them\. Nothing was drafted\.$/.test(over?.message),
    over?.message
  );
  t.equal(
    (
      await refused(
        capital(f, {
          kind: 'returned',
          party: A,
          amount: '1',
          bankAccount: bank,
          date: '2026-01-31',
        })
      )
    )?.details?.reason,
    'MEMBER_CAPITAL_NOT_HELD',
    'held by the day: nothing before the contribution'
  );

  const clean = await capital(f, {
    kind: 'returned',
    party: A,
    amount: '2000000',
    bankAccount: bank,
  });
  t.deepEqual(
    clean.accounts.map((l: Any) => [l.debit, l.credit, l.party ?? null]),
    [
      ['2000000.00', '0.00', A],
      ['0.00', '2000000.00', null],
    ]
  );
  t.ok(
    clean.userRemark.startsWith(
      `Hoàn trả vốn góp cho ${A}. Chỉ duyệt khi thành viên đã hoàn thành nghĩa vụ tài chính với hợp tác xã (Luật Hợp tác xã 2023, Điều 90). ${A} sẽ nắm 100%`
    ),
    `the remark carries Art. 90's condition (S2-2): ${clean.userRemark}`
  );
  t.ok(
    clean.userRemark.endsWith(
      'Vốn điều lệ còn tính cả vốn đã cam kết góp nhưng chưa góp, mà Pacioli không biết: hãy đối chiếu tỷ lệ với số đó trước khi duyệt.'
    ),
    'and the cap above'
  );
  t.equal(
    clean.notes[0].words,
    `Capital is returned to a member only after they have met their financial obligations to the cooperative (Law on Cooperatives 2023, Art. 90). On 2026-03-01, nothing is open between ${A} and the cooperative on its receivable and payable accounts. Pacioli sees only those accounts, so ask your accountant about any other obligation, such as a loan.`
  );
  const all = await capital(f, {
    kind: 'returned',
    party: A,
    amount: '5000000',
    bankAccount: bank,
  });
  t.equal(all.memberCapital.amount, '5000000', 'all that is held: drafted');

  // A owes on a sales invoice; the cooperative owes A on a purchase.
  for (const [name, rate] of [
    ['create_draft_sales_invoice', '1100000'],
    ['create_draft_purchase_invoice', '300000'],
  ]) {
    const inv = await tool(f, name, {
      party: A,
      date: '2026-02-10',
      items: [{ item: ITEM, quantity: 1, rate, tax: null }],
    });
    await post(
      f,
      inv.schemaName ??
        (name.includes('sales') ? 'SalesInvoice' : 'PurchaseInvoice'),
      inv.name
    );
  }
  const owed = await capital(f, {
    kind: 'returned',
    party: A,
    amount: '1000000',
    bankAccount: bank,
  });
  t.deepEqual(owed.notes[0].details.open, {
    receivable: '1100000.00',
    payable: '300000.00',
  });
  t.ok(
    owed.notes[0].words.includes(
      `On 2026-03-01, ${A} owes the cooperative ₫ 1.100.000,00 in unpaid invoices and other open items, and the cooperative owes ${A} ₫ 300.000,00. Pacioli sees only those accounts`
    ),
    owed.notes[0].words
  );
  t.ok(
    /\(Luật Hợp tác xã 2023, Điều 90\)\. Đến ngày 01\/03\/2026, thành viên vẫn còn nợ hợp tác xã 1\.100\.000 trên các hóa đơn chưa thanh toán và các khoản chưa tất toán khác\./.test(
      owed.userRemark
    ),
    `the remark says what is still owed: ${owed.userRemark}`
  );
  // Task en1 (lead Q1 A): the copy's amount and date are in en form, as the
  // page's table, never the app's vi form (₫ 1.100.000,00, 01/03/2026).
  t.ok(
    owed.remarkEn.includes(
      'On 2026-03-01 they still owe it 1,100,000 in unpaid invoices and other open items.'
    ),
    `en1: the copy says what is owed in en form: ${owed.remarkEn}`
  );
  t.notOk(/₫|\.000/.test(owed.remarkEn), 'no vi figures in the copy');
  const mine = await capital(f, {
    kind: 'returned',
    party: A,
    amount: '1000',
    bankAccount: bank,
    userRemark: 'Trả vốn theo nghị quyết (synthetic)',
  });
  t.ok(
    mine.userRemark.startsWith(
      'Trả vốn theo nghị quyết (synthetic). Chỉ duyệt khi thành viên'
    ),
    'the agent’s remark keeps the condition'
  );
  t.ok(
    mine.remarkEn.startsWith(
      'Trả vốn theo nghị quyết (synthetic). Approve it only once they have met'
    ),
    'en1: the copy keeps the agent’s words as written, then the condition in en'
  );
  const early = await capital(f, {
    kind: 'returned',
    party: A,
    amount: '1000',
    bankAccount: bank,
    date: '2026-02-09',
  });
  t.deepEqual(
    early.notes[0].details.open,
    { receivable: '0.00', payable: '0.00' },
    'on the day: the invoices come later'
  );
});

test('draft_member_capital: transferred, one entry with no cash, and the note', async (t) => {
  const f = await coop();
  const bank = await bankOf(f);
  await post(
    f,
    'JournalEntry',
    (
      await capital(f, {
        kind: 'contributed',
        party: A,
        amount: '2000000',
        bankAccount: bank,
      })
    ).name
  );
  const d = await capital(f, {
    kind: 'transferred',
    party: A,
    toParty: C,
    amount: '500000',
  });
  const acc = d.memberCapital.account;
  t.equal(d.entryType, 'Journal Entry');
  t.deepEqual(
    d.accounts.map((l: Any) => [l.account, l.debit, l.credit, l.party]),
    [
      [acc, '500000.00', '0.00', A],
      [acc, '0.00', '500000.00', C],
    ],
    'from A’s capital to C’s'
  );
  t.ok(
    d.userRemark.startsWith(
      `Chuyển vốn góp từ ${A} sang ${C}. Chỉ duyệt nếu điều lệ cho phép thành viên chuyển nhượng vốn góp cho nhau. ${A} sẽ nắm 75%`
    ),
    d.userRemark
  );
  t.equal(d.notes[0].words, TRANSFER_NOTE);
  t.deepEqual(
    d.checks
      .filter((c: Any) => c.check === 'memberCap')
      .map((c: Any) => [c.details.party, c.details.percent]),
    [
      [A, '75%'],
      [C, '25%'],
    ],
    'both members’ shares after it'
  );
  t.equal(
    d.checks.find((c: Any) => c.check === 'associatesCap').details.percent,
    '25%',
    'C is an associate with capital'
  );
  await post(f, 'JournalEntry', d.name);
  const m = await tool(f, 'get_members', { asOf: '2026-03-01' });
  t.deepEqual(
    m.members
      .filter((x: Any) => x.party !== B)
      .map((x: Any) => x.capital)
      .sort(),
    ['1500000.00', '500000.00'],
    'posted: moved'
  );

  for (const [input, field, re] of [
    [{ toParty: A }, 'toParty', /named on both sides/],
    [{ toParty: C, bankAccount: bank }, 'bankAccount', /moves no cash/],
    [{}, 'toParty', /receiving/],
  ] as const) {
    const r = await refused(
      capital(f, { kind: 'transferred', party: A, amount: '1', ...input })
    );
    t.equal(
      r?.details?.field ?? r?.details?.issues?.[0]?.field,
      field,
      `${field}: ${r?.message}`
    );
    t.ok(
      re.test(r?.message ?? '') ||
        re.test(r?.details?.issues?.[0]?.message ?? ''),
      r?.message
    );
  }
  t.equal(
    (
      await refused(
        capital(f, {
          kind: 'transferred',
          party: A,
          toParty: D,
          amount: '1',
        })
      )
    )?.details?.reason,
    'MEMBER_CAPITAL_PARTY',
    'to a non-member: the core’s rule'
  );
});

test('the invoice tools take and show memberTransaction; the core’s refusal with its code and params', async (t) => {
  const f = await coop();
  const line = [{ item: ITEM, quantity: 1, rate: '1000000', tax: null }];
  const a = await tool(f, 'create_draft_sales_invoice', {
    party: A,
    date: '2026-03-02',
    items: line,
  });
  t.deepEqual(
    [a.memberTransaction, a.memberTransactionLabel],
    ['internal', 'With a member (internal)'],
    'omitted: set from membership, shown'
  );
  const ext = await tool(f, 'create_draft_sales_invoice', {
    party: A,
    date: '2026-03-02',
    items: line,
    memberTransaction: 'external',
  });
  t.deepEqual(
    [ext.memberTransaction, ext.memberTransactionLabel],
    ['external', 'With others (external)'],
    'an official member’s may be external'
  );
  const r = await refused(
    tool(f, 'create_draft_purchase_invoice', {
      party: C,
      date: '2026-03-02',
      items: line,
      memberTransaction: 'internal',
    })
  );
  t.deepEqual(
    [r?.code, r?.details?.reason, r?.details?.field, r?.details?.params],
    [
      'BUSINESS_RULE_VIOLATION',
      'MEMBER_TRANSACTION_NOT_MEMBER',
      'memberTransaction',
      { party: C, date: '2026-03-02', memberKind: 'associate-capital' },
    ],
    'an associate: refused with code and params'
  );
  t.ok(/Mark it With others, or record/.test(r?.message), r?.message);
  t.equal(
    (
      (await f.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
        fields: ['name'],
      })) as unknown[]
    ).length,
    0,
    'nothing saved'
  );

  const up = await tool(f, 'update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: a.name,
    party: A,
    date: '2026-03-02',
    items: line,
    memberTransaction: 'external',
  });
  t.equal(up.memberTransaction, 'external', 'update sets it');
  const moved = await tool(f, 'update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: a.name,
    party: D,
    date: '2026-03-02',
    items: line,
  });
  t.equal(moved.memberTransaction, 'external', 'omitted: kept or followed');
  const bad = await refused(
    tool(f, 'update_draft_invoice', {
      schemaName: 'SalesInvoice',
      name: a.name,
      party: D,
      date: '2026-03-02',
      items: line,
      memberTransaction: 'internal',
    })
  );
  t.deepEqual(
    [bad?.details?.reason, bad?.details?.params?.memberKind],
    ['MEMBER_TRANSACTION_NOT_MEMBER', null],
    'not a member'
  );

  const llc = await company('tt133');
  const n = await refused(
    tool(llc, 'create_draft_sales_invoice', {
      party: A,
      date: '2026-03-02',
      items: line,
      memberTransaction: 'external',
    })
  );
  t.deepEqual(
    [n?.details?.issues?.[0]?.field, n?.details?.issues?.[0]?.code],
    ['memberTransaction', 'NOT_A_COOPERATIVE'],
    'another type: refused with its code'
  );
  const plain = await tool(llc, 'create_draft_sales_invoice', {
    party: A,
    date: '2026-03-02',
    items: line,
  });
  t.notOk('memberTransaction' in plain, 'another type: not shown');
});

test('get_member_business: the period inclusive, filtered by date', async (t) => {
  const f = await coop();
  const line = (rate: string) => [{ item: ITEM, quantity: 1, rate, tax: null }];
  for (const [party, date, rate] of [
    [A, '2026-03-31', '1000000'], // the day before: out
    [A, '2026-04-01', '2000000'], // the first day: in
    [D, '2026-04-15', '6000000'],
    [B, '2026-06-30', '2000000'], // the last day: in
    [B, '2026-07-01', '9000000'], // the day after: out
  ]) {
    const inv = await tool(f, 'create_draft_sales_invoice', {
      party,
      date,
      items: line(rate),
    });
    await post(f, 'SalesInvoice', inv.name);
  }
  const mb = await tool(f, 'get_member_business', {
    fromDate: '2026-04-01',
    toDate: '2026-06-30',
  });
  t.deepEqual(
    [mb.revenue.internal, mb.revenue.external, mb.internalRatio, mb.below],
    ['4000000.00', '6000000.00', 4000, true]
  );
  t.equal(mb.currency, 'VND');
  t.equal(
    mb.words[0],
    "Business with members: 4,000,000 of 10,000,000 revenue, 40%, below the charter's 50%."
  );
  t.equal(
    (
      await refused(
        tool(f, 'get_member_business', {
          fromDate: '2026-06-30',
          toDate: '2026-04-01',
        })
      )
    )?.details?.issues?.[0]?.field ?? 'toDate',
    'toDate'
  );
});

test('the caps at their edge: exactly 30% is within; just above never prints as 30%; no associates, no line', async (t) => {
  const f = await company('cooperative');
  for (const party of [A, B])
    await recordCooperativeMember(f, {
      action: 'admit',
      party,
      kind: 'official',
      date: '2026-01-01',
      ...owner,
    });
  const bank = await bankOf(f);
  await post(
    f,
    'JournalEntry',
    (
      await capital(f, {
        kind: 'contributed',
        party: A,
        amount: '7000000',
        bankAccount: bank,
      })
    ).name
  );
  const b = await capital(f, {
    kind: 'contributed',
    party: B,
    amount: '3000000',
    bankAccount: bank,
  });
  t.deepEqual(
    [b.checks[0].status, b.checks[0].details.percent],
    ['clear', '30%'],
    'exactly 30%: within'
  );
  t.notOk(
    b.checks.some((c: Any) => c.check === 'associatesCap'),
    'no associates with capital: no line'
  );
  const just = await capital(f, {
    kind: 'contributed',
    party: B,
    amount: '3000001',
    bankAccount: bank,
  });
  t.deepEqual(
    [just.checks[0].status, just.checks[0].details.percent],
    ['listed', '30.01%'],
    'just above: rounded up, away from the cap'
  );
  t.end();
});

test('task r113: draft_member_capital returns capital after the member left, through approval, up to what they held on leaving', async (t) => {
  const f = await coop();
  const bank = await bankOf(f);
  await post(
    f,
    'JournalEntry',
    (
      await capital(f, {
        kind: 'contributed',
        party: B,
        amount: '3000000',
        bankAccount: bank,
        date: '2026-02-01',
      })
    ).name
  );
  await recordCooperativeMember(f, {
    action: 'leave',
    party: B,
    date: '2026-06-30',
    ...owner,
  });
  const ret = (amount: string, date: string) =>
    capital(f, { kind: 'returned', party: B, amount, bankAccount: bank, date });

  const over = await refused(ret('3000001', '2026-08-01'));
  t.deepEqual(
    [over?.details?.reason, over?.details?.field],
    ['MEMBER_CAPITAL_RETURN_OVER', 'party'],
    'more than held on leaving: the core’s refusal'
  );
  t.ok(
    over?.message?.includes(
      `${B} left the cooperative on 2026-06-30 holding ₫ 3.000.000,00 of members' capital, so at most ₫ 3.000.000,00 can still be returned. This entry returns ₫ 3.000.001,00. Lower it to ₫ 3.000.000,00 or less. Nothing was saved.`
    ),
    over?.message
  );

  const first = await ret('2000000', '2026-08-01');
  t.ok(
    first.userRemark.startsWith(
      `Hoàn trả vốn góp cho ${B}. Chỉ duyệt khi thành viên đã hoàn thành nghĩa vụ tài chính với hợp tác xã (Luật Hợp tác xã 2023, Điều 90).`
    ),
    `Art. 90 stays in the remark: ${first.userRemark}`
  );
  t.equal(first.notes[0].note, 'art90', 'and in the notes');
  const second = await ret('1500000', '2026-08-15');
  t.equal(
    second.memberCapital.amount,
    '1500000',
    'drafted: drafts hold nothing back'
  );

  const posted = await post(f, 'JournalEntry', first.name);
  t.ok(posted, 'the first posts through approval');
  t.equal(
    (await f.doc.getDoc(ModelNameEnum.JournalEntry, first.name)).submitted,
    true,
    'posted'
  );
  const late = await refused(post(f, 'JournalEntry', second.name));
  t.equal(
    late?.details?.reason,
    'MEMBER_CAPITAL_RETURN_OVER',
    `the second, too big now, is refused at posting: ${late?.message}`
  );
  t.ok(
    late?.message?.includes(
      '; ₫ 2.000.000,00 of it has been returned since, so at most ₫ 1.000.000,00 can still be returned.'
    ),
    'says what is left'
  );
  t.equal(
    (await f.doc.getDoc(ModelNameEnum.JournalEntry, second.name)).submitted,
    false,
    'not posted'
  );
  const contributed = await refused(
    capital(f, {
      kind: 'contributed',
      party: B,
      amount: '1',
      bankAccount: bank,
      date: '2026-08-01',
    })
  );
  t.equal(
    contributed?.details?.reason,
    'MEMBER_CAPITAL_PARTY',
    'new capital after leaving stays refused'
  );
});

test('shareHundredths rounds half up, exactly', (t) => {
  t.equal(shareHundredths(3000001n, 10000001n, 'up'), 3001);
  t.equal(shareHundredths(2999999n, 9999999n, 'down'), 2999);
  t.equal(shareHundredths(1n, 3n, 'down'), 3333);
  t.equal(shareHundredths(2n, 3n, 'up'), 6667);
  t.equal(shareHundredths(1n, 3n), 3333);
  t.equal(shareHundredths(2n, 3n), 6667);
  t.equal(shareHundredths(1n, 8n), 1250);
  t.equal(shareHundredths(0n, 0n), 0);
  t.end();
});

test('teardown', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
