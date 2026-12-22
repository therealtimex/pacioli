/**
 * Pacioli (#113 C3, task c113): a cooperative's indivisible assets and its
 * indivisible fund (Law 17/2023 Art. 84, 87, 88; words W5 and task c113's
 * PRODUCTUX-1.md).
 *
 * - create_fixed_asset takes indivisible and fundingSource (a cooperative
 *   only); the register shows them.
 * - A journal entry debiting the indivisible fund, or crediting an
 *   indivisible asset on its row, while a row names a member (one who left
 *   too) is refused, INDIVISIBLE_TO_MEMBER; a non-member, a divisible
 *   asset and a fund that isn't indivisible pass.
 * - Disposing of an indivisible asset lists the General Meeting check, and
 *   where this draft puts the proceeds.
 * - get_indivisible_book: the assets by source, the total, the funds.
 * Synthetic companies and parties only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { recordCooperativeMember, setCooperativeCharter } from '../cooperative';
import { INDIVISIBLE_DISPOSAL_CHECK } from 'models/cooperative/indivisible';
import { charterChanges } from 'models/cooperative/cooperative';
import { indivisibleAccountWords } from 'models/cooperative/indivisibleBook';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-indivisible-113';
const A = 'Thành viên A (synthetic)';
const B = 'Khách B (synthetic)';
const L = 'Thành viên L (synthetic)';
const owner = {
  approverId: 'Chủ nhiệm HTX Mẫu (synthetic)',
  approverKind: 'human' as const,
  reason: 'Đại hội thành viên (synthetic)',
};
const opened: Fyo[] = [];

async function company(organizationType: string) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `HTX Không Chia ${organizationType} (synthetic)`,
    bankName: 'NH Mẫu',
    country: 'Vietnam',
    organizationType,
    fiscalYearStart: '2026-01-01',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const name of [A, B, L])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  opened.push(fyo);
  const code = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) code.set(String(r.accountNumber), String(r.name));
  return { fyo, code };
}

function harness(fyo: Fyo, prefix: string) {
  let seq = 0;
  const who = { agentId: 'coop-agent', reason: 'indivisible test' };
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `${prefix}-${tool}-${++seq}`,
      ...who,
      ...input,
    });
  const refused = async (tool: string, input: Record<string, unknown>) => {
    try {
      await write(tool, input);
    } catch (err) {
      return err as AgentToolError;
    }
    throw new Error(`${tool} was not refused`);
  };
  const post = async (name: string) => {
    const req = await write('request_approval', {
      schemaName: 'JournalEntry',
      name,
    });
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
    return write('submit_document', { schemaName: 'JournalEntry', name });
  };
  const je = async (date: string, lines: Any[]) => {
    const d = await write('create_draft_journal_entry', { date, lines });
    await post(d.name);
    return d.name as string;
  };
  return { read, write, refused, post, je };
}

const asset = (code: string, extra: Record<string, unknown> = {}) => ({
  code,
  name: `Tài sản ${code} (synthetic)`,
  inServiceDate: '2026-02-01',
  cost: '120000000',
  usefulLifeMonths: 60,
  assetAccount: '2111',
  accumulatedDepreciationAccount: '2141',
  depreciationExpenseAccount: '6422',
  ...extra,
});

const FUND = 'Quỹ đầu tư phát triển không chia';
const OTHER_FUND = 'Quỹ dự phòng tài chính';

test('setup', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

test('C3: a cooperative’s indivisible fund and assets never go to a member; the disposal check; the book', async (t) => {
  const { fyo, code } = await company('cooperative');
  const h = harness(fyo, 'coop');
  const acc = (c: string) => code.get(c)!;

  t.equal(
    (await h.read('get_indivisible_book', { asOf: '2026-01-31' })).words[1],
    'No indivisible assets yet. To add one, mark it Indivisible on the asset.',
    'before anything: the empty line'
  );

  await setCooperativeCharter(fyo, {
    date: '2026-01-01',
    kind: 'cooperative',
    funds: [
      {
        name: FUND,
        fromMembersPercent: '20',
        fromOthersPercent: '10',
        indivisible: true,
      },
      { name: OTHER_FUND, fromMembersPercent: '5', fromOthersPercent: '5' },
    ],
    useSharePercent: '60',
    externalBasis: 'capital',
    useMeasure: 'sales',
    minInternalPercent: '50',
    ...owner,
  } as Any);
  for (const [party, kind] of [
    [A, 'official'],
    [L, 'associate-capital'],
  ])
    await recordCooperativeMember(fyo, {
      action: 'admit',
      party,
      date: '2026-01-01',
      kind,
      ...owner,
    } as Any);
  await recordCooperativeMember(fyo, {
    action: 'leave',
    party: L,
    date: '2026-03-31',
    ...owner,
  } as Any);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) code.set(String(r.accountNumber), String(r.name));
  const funds = (await charterChanges(fyo))[0].funds;
  const fund = funds.find((f) => f.name === FUND)!.account;
  const otherFund = funds.find((f) => f.name === OTHER_FUND)!.account;
  const payable = acc('3388-01');
  t.ok(fund && payable, `the fund (${fund}) and payable to members`);

  // The fund gets 300,000,000 (from the year's income, synthetic).
  await h.je('2026-01-05', [
    { account: acc('4211'), debit: '300000000' },
    { account: fund, credit: '300000000' },
  ]);
  await h.je('2026-01-05', [
    { account: acc('4211'), debit: '10000000' },
    { account: otherFund, credit: '10000000' },
  ]);

  // Dividing the fund among members: refused, for a member and one who left.
  const divide = (party: string, date = '2026-04-10', account = fund) => ({
    date,
    lines: [
      { account, debit: '1000000' },
      { account: payable, credit: '1000000', party },
    ],
  });
  for (const [party, date, what] of [
    [A, '2026-04-10', 'an official member'],
    [L, '2026-04-10', 'a member who left'],
  ]) {
    const r = await h.refused(
      'create_draft_journal_entry',
      divide(party, date)
    );
    t.ok(
      String(r.message).endsWith(
        `: The indivisible fund and indivisible assets are never divided among members while the cooperative operates (Art. 87). This row pays ${party}, a member. Nothing was saved.`
      ),
      `${what}: ${r.message}`
    );
    t.ok(
      JSON.stringify(r).includes('INDIVISIBLE_TO_MEMBER'),
      `the code: ${JSON.stringify(r)}`
    );
  }
  t.ok(
    await h.write('create_draft_journal_entry', divide(B)),
    'a non-member: allowed'
  );
  t.ok(
    await h.write(
      'create_draft_journal_entry',
      divide(A, '2026-04-10', otherFund)
    ),
    'a fund that isn’t indivisible: allowed'
  );
  t.ok(
    await h.write('create_draft_journal_entry', divide(A, '2025-12-31')),
    'before A was admitted: allowed'
  );

  // The assets: bought, one indivisible (State support), one not, one with
  // no source.
  await h.je('2026-02-01', [
    { account: acc('2111'), debit: '360000000' },
    { account: acc('1121'), credit: '360000000' },
  ]);
  const refusedFlag = await h.refused(
    'create_fixed_asset',
    asset('TS-X', { fundingSource: 'gift' })
  );
  t.ok(/send indivisible: true/.test(refusedFlag.message), refusedFlag.message);
  const ts1 = await h.write(
    'create_fixed_asset',
    asset('TS-1', { indivisible: true, fundingSource: 'state-support' })
  );
  t.deepEqual(
    [ts1.indivisible, ts1.fundingSource],
    [true, 'state-support'],
    'the register shows them'
  );
  const ts2 = await h.write('create_fixed_asset', asset('TS-2'));
  t.equal(ts2.indivisible, undefined, 'a divisible asset: no key');
  await h.write('create_fixed_asset', asset('TS-3', { indivisible: true }));

  // Handing an indivisible asset to a member: refused; a divisible one
  // passes. (The journal tool takes no fixedAsset on a line; draftDisposal
  // and the app's form do, so the entry is built directly.)
  const handOver = async (a: string, party: string) => {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType: 'Journal Entry',
      date: parseCalendarDate('2026-04-15'),
      accounts: [
        { account: acc('2141'), debit: fyo.pesa(1), credit: fyo.pesa(0) },
        {
          account: payable,
          debit: fyo.pesa(119999999),
          credit: fyo.pesa(0),
          party,
        },
        {
          account: acc('2111'),
          debit: fyo.pesa(0),
          credit: fyo.pesa(120000000),
          fixedAsset: a,
        },
      ],
    } as Any);
    try {
      await doc.sync();
      return null;
    } catch (e) {
      return e as Error;
    }
  };
  const r2 = await handOver('TS-1', A);
  t.ok(
    /: The indivisible fund and indivisible assets are never divided among members while the cooperative operates \(Art\. 87\)\. This row pays Thành viên A \(synthetic\), a member\. Nothing was saved\.$/.test(
      String(r2?.message)
    ),
    String(r2?.message)
  );
  t.equal((r2 as Any)?.code, 'INDIVISIBLE_TO_MEMBER', 'the code');
  t.equal(await handOver('TS-1', B), null, 'to a non-member: allowed');
  t.equal(await handOver('TS-2', A), null, 'a divisible asset: allowed');

  // Task c113 item 4 (verdict v3 P4): through the journal tool, which
  // takes no fixedAsset, the asset's account credited to a member.
  const viaTool = (party: string, date = '2026-04-15') => ({
    date,
    lines: [
      { account: payable, debit: '120000000', party },
      { account: acc('2111'), credit: '120000000' },
    ],
  });
  const r4 = await h.refused('create_draft_journal_entry', viaTool(A));
  const d4 = (r4 as Any).details;
  t.equal(
    String(r4.message),
    `Row 2 credits ${acc(
      '2111'
    )}, which holds indivisible assets (TS-1 Tài sản TS-1 (synthetic), TS-3 Tài sản TS-3 (synthetic)), and this entry names ${A}, a member. Indivisible assets are never divided among members while the cooperative operates (Art. 87). To sell or liquidate one, draft that asset's disposal instead: the draft tells whoever approves it that the General Meeting must approve the sale first (Art. 88). If the row isn't for an indivisible asset, record the member's rows in a separate entry. Nothing was saved.`,
    'item 4: refused, pointing to the row and the disposal draft'
  );
  t.deepEqual(
    [r4.code, d4.coreCode, d4.field, d4.assets, d4.party],
    [
      'BUSINESS_RULE_VIOLATION',
      'INDIVISIBLE_ACCOUNT_TO_MEMBER',
      'lines[1]',
      ['TS-1', 'TS-3'],
      A,
    ],
    'the code, the row and the assets'
  );
  t.ok(
    /^create_draft_asset_disposal \{ asset \}.*separate create_draft_journal_entry$/.test(
      d4.next
    ),
    d4.next
  );
  t.ok(
    String(d4.words.vi).startsWith(
      `Dòng 2 ghi có ${acc(
        '2111'
      )}, tài khoản đang ghi nhận tài sản không chia (TS-1`
    ) && String(d4.words.vi).endsWith('Chưa có gì được lưu.'),
    d4.words.vi
  );
  t.ok(
    await h.write('create_draft_journal_entry', viaTool(B)),
    'item 4: a non-member: allowed'
  );
  t.ok(
    await h.write('create_draft_journal_entry', {
      date: '2026-04-15',
      lines: [
        { account: acc('2111'), debit: '5000000' },
        { account: payable, credit: '5000000', party: A },
      ],
    }),
    'item 4: the account debited (an asset bought from a member): allowed'
  );
  t.ok(
    await h.write('create_draft_journal_entry', viaTool(A, '2026-01-20')),
    'item 4: before the assets were in service: allowed'
  );

  // Task c113 item 5: the check is in createDraftJournalEntry, so
  // import_journal is covered: the member's voucher is refused and listed,
  // the non-member's imports.
  for (const [p, taxId] of [
    [A, '0100000113'],
    [B, '0100000114'],
  ]) {
    const party = await fyo.doc.getDoc(ModelNameEnum.Party, p);
    await party.setAndSync('taxId', taxId);
  }
  const nkc = [
    '2026-04-16,TS04-001,2026-04-16,0100000113,Giao tài sản (synthetic),v,1,1,131,2111,120000000,',
    '2026-04-16,TS04-001,2026-04-16,0100000113,Giao tài sản (synthetic),v,1,2,2111,131,,120000000',
    '2026-04-17,TS04-002,2026-04-17,0100000114,Bán cho khách (synthetic),v,1,3,131,2111,120000000,',
    '2026-04-17,TS04-002,2026-04-17,0100000114,Bán cho khách (synthetic),v,1,4,2111,131,,120000000',
  ].join('\n');
  const imported = await h.write('import_journal', {
    layout: 'nkc',
    content: nkc,
  });
  t.deepEqual(
    [
      imported.created,
      imported.refused.map((r: Any) => [r.voucherNo, r.reason, r.rows]),
    ],
    [1, [['TS04-001', 'INDIVISIBLE_ACCOUNT_TO_MEMBER', [1, 2]]]],
    'item 5: the member’s voucher refused and listed; the other imported'
  );
  t.ok(
    String(imported.refused[0].message).startsWith(
      `Row 2 credits ${acc('2111')}, which holds indivisible assets (TS-1`
    ),
    imported.refused[0].message
  );
  const dry = await h.write('import_journal', {
    layout: 'nkc',
    content: nkc.split('\n').slice(0, 2).join('\n'),
    dryRun: true,
  });
  t.deepEqual(
    dry.refused.map((r: Any) => r.reason),
    ['INDIVISIBLE_ACCOUNT_TO_MEMBER'],
    'item 5: a dry run lists it too'
  );

  // The book on 2026-03-31.
  const book = await h.read('get_indivisible_book', { asOf: '2026-03-31' });
  t.deepEqual(
    book.groups.map((g: Any) => [g.fundingSource, g.assets, g.cost]),
    [
      ['state-support', ['TS-1'], '120000000.00'],
      [null, ['TS-3'], '120000000.00'],
    ],
    'by source in Art. 88’s order, not filled in last; TS-2 left out'
  );
  t.deepEqual(
    [book.total.count, book.total.cost, book.funds],
    [
      2,
      '240000000.00',
      [{ fund: FUND, account: fund, balance: '300000000.00' }],
    ],
    'the total; only the indivisible fund'
  );
  t.equal(book.words.length, 6, book.words.join(' | '));
  t.ok(
    /^“Came from” not filled in: 1 asset, cost .*Fill it in on each asset\.$/.test(
      book.words[2]
    ),
    book.words[2]
  );
  t.ok(/^State support: 1 asset, cost /.test(book.words[1]), book.words[1]);
  t.equal(
    book.words[5],
    'Never divided among members while the cooperative operates (Law on Cooperatives 2023, Art. 87).'
  );

  // Task fa4 (#246): an account with a balance and no registered asset
  // changes the register's tie, never this book.
  await h.je('2026-03-31', [
    { account: '2113', debit: '30000000' },
    { account: '1121', credit: '30000000' },
  ]);
  const reg = await h.read('get_fixed_asset_register', { asOf: '2026-03-31' });
  t.ok(
    reg.ledger.unregisteredAccounts.some((r: Any) => r.account === acc('2113')),
    '2113 is unregistered'
  );
  t.deepEqual(
    await h.read('get_indivisible_book', { asOf: '2026-03-31' }),
    book,
    'the book: as before'
  );

  // Disposal: the check, with where this draft puts the proceeds.
  const d1 = await h.write('create_draft_asset_disposal', {
    asset: 'TS-1',
    date: '2026-02-28',
    proceeds: '100000000',
    proceedsAccount: '1121',
    gainAccount: '711',
    lossAccount: '811',
  });
  t.deepEqual(d1.checks, [
    `${INDIVISIBLE_DISPOSAL_CHECK} This draft puts them in ${acc(
      '1121'
    )}, not in the fund.`,
  ]);
  t.equal(
    d1.journalEntry.userRemark,
    'Thanh lý TS-1 (Tài sản TS-1 (synthetic))',
    'task lr1: a Vietnamese company’s disposal remark is in vi (core B3)'
  );
  const d2 = await h.write('create_draft_asset_disposal', {
    asset: 'TS-2',
    date: '2026-02-28',
    proceeds: '0',
    gainAccount: '711',
    lossAccount: '811',
  });
  t.equal(d2.checks, undefined, 'a divisible asset: no checks');
  const d3 = await h.write('create_draft_asset_disposal', {
    asset: 'TS-3',
    date: '2026-02-28',
    proceeds: '0',
    gainAccount: '711',
    lossAccount: '811',
  });
  t.deepEqual(
    d3.checks,
    [INDIVISIBLE_DISPOSAL_CHECK],
    'a write-off: no proceeds line'
  );

  // Item 4: once both indivisible assets on 2111 are disposed of, a member
  // named beside a credit to 2111 is no longer refused.
  await h.post(d1.drafts[0].name);
  await h.refused('create_draft_journal_entry', viaTool(A));
  await h.post(d3.drafts[0].name);
  t.ok(
    await h.write('create_draft_journal_entry', viaTool(A)),
    'item 4: after the disposals are posted: allowed'
  );
});

test('item 4: the words for one asset, and for more than three', (t) => {
  const one = indivisibleAccountWords(1, '2111 X', ['TS-1 Kho'], A);
  t.ok(
    one.en.startsWith(
      'Row 1 credits 2111 X, which holds an indivisible asset (TS-1 Kho), and'
    ),
    one.en
  );
  const five = indivisibleAccountWords(
    3,
    '2111 X',
    ['A1 a', 'A2 b', 'A3 c', 'A4 d', 'A5 e'],
    A
  );
  t.ok(
    five.en.includes(
      'which holds indivisible assets (A1 a, A2 b, A3 c and 2 more), and'
    ),
    five.en
  );
  t.ok(five.vi.includes('(A1 a, A2 b, A3 c và 2 tài sản khác)'), five.vi);
  t.end();
});

test('C3: another type keeps no indivisible assets', async (t) => {
  const { fyo } = await company('tt133');
  const h = harness(fyo, 'llc');
  const r = await h.refused(
    'create_fixed_asset',
    asset('TS-9', { indivisible: true })
  );
  t.ok(/isn't a cooperative on 2026-02-01/.test(r.message), r.message);
});

test('teardown', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
