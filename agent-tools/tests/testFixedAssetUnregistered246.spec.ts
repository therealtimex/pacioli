/**
 * Task fa4 (#246 round 4): a fixed asset or accumulated depreciation
 * account with a balance and no registered asset on it. The register
 * (get_fixed_asset_register, GET /api/view/fixed-assets) and the S09-DNN
 * check give one answer for it. All names and figures are made up (shared
 * rule 9).
 *
 * - V: a Vietnamese company (TT133, VND). An empty register over 2111 and
 *   2141 with balances; then one asset registered and 2113 not (partly
 *   registered); investment property (217/2147) is in neither answer; an
 *   account brought to zero is in neither; an asset whose opening is later
 *   than the date read.
 * - W: the words where cases combine (the lead's ruling 1 and 2): assets
 *   that come in at later openings, a balance on the wrong side, both on one
 *   account; and the opening check and the match candidates, whose answers
 *   don't change. Also an account that is compared while another of its
 *   assets is still to come (the lead's rulings 4 and 5).
 * - H: a balance on the wrong side with no asset; then the company as a
 *   household business (S09 is refused): 01/BK-HTK's register check
 *   names its accounts in en, vi and pl; the year's PIT settlement, which
 *   reads only the list's stock, is as before.
 * - C: a Canadian company (the verifier's S2-1): its accumulated depreciation
 *   accounts inherit the type Fixed Asset, so a credit there may be right;
 *   and a registered asset with a later opening says which kind it is.
 * - E: the rest of the definition: an asset disposed of, groups, disabled
 *   accounts, 2147 with an asset on it, two openings on one date, a lapsed
 *   match; the words in pl; and a failure of the new read, which refuses no
 *   write.
 * - T: a TT99 company, against S21-DN's check.
 * - O: books that start with an Opening Entry, read as at the day before;
 *   get_micro_status's opening assets leave 2147 out by the same rule.
 * - I: 2147 with an asset whose opening is still to come: in neither answer
 *   until that opening, then compared.
 * - J: depreciation a later asset can't explain: it brings none in, or it
 *   isn't in use yet at the date read.
 * - S: a US company on the Standard chart (no S09): the register alone; an
 *   account numbered 2147 there is an account like any other.
 */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { decideFixedAssetMatch } from '../fixedAssetMatches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { openingStanding } from '../tools/microOpening';

const APPROVER_TOKEN = 'test-approver-token-fa4-unregistered-246';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function company(
  fyo: Fyo,
  prefix: string,
  vietnam: boolean,
  country = vietnam ? 'Vietnam' : 'United States',
  chart = VN_CHART
) {
  let seq = 0;
  const who = { agentId: 'fa4-agent', reason: 'unregistered accounts test' };
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, { idempotencyKey: `${prefix}-key-${++seq}`, ...who, ...input });
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country,
      companyName: `Synthetic ${prefix}`,
      fiscalYearStart: '2026-01-01',
      ...(vietnam ? { currency: 'VND', chartOfAccounts: chart } : {}),
    }),
    fyo
  );
  const code = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  if (vietnam) {
    const bank = await createSubAccount(fyo, {
      parent: '1121',
      code: '1121-07',
      name: `NH thử ${prefix}`,
    });
    code.set('1121-07', bank.name);
  }
  const acc = (c: string) => code.get(c) ?? c;
  /** Posts a journal entry of [account, signed amount] lines. */
  const je = async (
    date: string,
    lines: [string, number][],
    extra: Any = {}
  ) => {
    const d = await write('create_draft_journal_entry', {
      date,
      lines: lines.map(([account, v]) => ({
        account,
        [v > 0 ? 'debit' : 'credit']: String(Math.abs(v)),
      })),
      ...extra,
    });
    await post(d.name);
    return d.name as string;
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
    await write('submit_document', { schemaName: 'JournalEntry', name });
  };
  const register = (asOf: string) => read('get_fixed_asset_register', { asOf });
  /** S09-DNN's register check, the year to `toDate` (TT99: S21-DN's). */
  const s09 = async (toDate: string, book = 'VN-S09-DNN') =>
    (
      await read('get_accounting_book', {
        book,
        fromDate: `${toDate.slice(0, 4)}-01-01`,
        toDate,
      })
    ).checks.find((x: Any) => x.id === 'register-equals-ledger');
  const refused = async (tool: string, input: Record<string, unknown>) => {
    try {
      await write(tool, input);
    } catch (err) {
      return err as Any;
    }
    throw new Error(`${tool} was not refused`);
  };
  /** An asset on 2111/2141 brought in part-way at `openingDate`. */
  const opened = (
    code_: string,
    cost: string,
    openingDate: string,
    openingAccumulatedDepreciation: string
  ) => ({
    code: code_,
    name: `Máy thử ${code_}`,
    inServiceDate: '2025-01-01',
    cost,
    usefulLifeMonths: 60,
    assetAccount: '2111',
    accumulatedDepreciationAccount: '2141',
    depreciationExpenseAccount: '6422',
    openingDate,
    openingAccumulatedDepreciation,
    remainingLifeMonths: 45,
  });
  return {
    read,
    write,
    refused,
    opened,
    je,
    post,
    acc,
    code,
    register,
    s09,
  };
}

/** The register's unregistered accounts; [] when it serves none. */
const unregistered = (reg: Any): Any[] => reg.ledger.unregisteredAccounts ?? [];

/**
 * One answer: S09's accounts beyond the register's own two lists are the
 * register's unregistered accounts, with the same state, difference and words.
 */
function sameAsS09(t: Any, reg: Any, check: Any, what: string) {
  const own = new Set(
    [
      ...reg.ledger.assetAccounts,
      ...reg.ledger.accumulatedDepreciationAccounts,
    ].map((r: Any) => r.account)
  );
  t.deepEqual(
    unregistered(reg).map((r) => [
      r.account,
      r.kind,
      r.state,
      r.difference,
      r.words.en,
      r.words.vi,
    ]),
    check.reconciliation
      .filter((r: Any) => !own.has(r.account))
      .map((r: Any) => [
        r.account,
        r.kind,
        r.state,
        r.difference,
        r.words.en,
        r.words.local,
      ]),
    `${what}: the register names the accounts S09 names, in the same words`
  );
  t.equal(reg.ledger.ties, check.ties, `${what}: one tie`);
}

const V = getTestFyo({ postingGate: approvalsPostingGate });
const O = getTestFyo({ postingGate: approvalsPostingGate });
const I = getTestFyo({ postingGate: approvalsPostingGate });
const J = getTestFyo({ postingGate: approvalsPostingGate });
const S = getTestFyo({ postingGate: approvalsPostingGate });
const W = getTestFyo({ postingGate: approvalsPostingGate });
const H = getTestFyo({ postingGate: approvalsPostingGate });
const C = getTestFyo({ postingGate: approvalsPostingGate });
const E = getTestFyo({ postingGate: approvalsPostingGate });
const T = getTestFyo({ postingGate: approvalsPostingGate });
let v: Awaited<ReturnType<typeof company>>;

test('V: the empty register before anything is on its accounts ties, as S09 does', async (t) => {
  v = await company(V, 'fa4v', true);
  await v.je('2026-01-02', [
    ['1121-07', 500000000],
    ['4111', -500000000],
  ]);
  await v.je('2026-02-10', [
    ['217', 50000000],
    ['1121-07', -50000000],
  ]);
  // Its depreciation is on a sub-account of 2147, renamed without its code.
  const sub = await createSubAccount(V, {
    parent: '2147',
    code: '2147-01',
    name: 'Hao mòn nhà cho thuê thử',
  });
  await v.write('rename_account', {
    account: sub.name,
    newName: 'Khấu hao nhà cho thuê (thử)',
  });
  // And another with no number of its own: its parent's says what it is.
  // The tool refuses one; an account made another way can lack it.
  await V.doc
    .getNewDoc('Account', {
      name: 'Hao mòn nhà cho thuê không mã (thử)',
      parentAccount: v.acc('2147'),
      rootType: 'Asset',
      isGroup: false,
    })
    .sync();
  await v.je('2026-02-28', [
    ['632', 1000000],
    ['Khấu hao nhà cho thuê (thử)', -600000],
    ['Hao mòn nhà cho thuê không mã (thử)', -400000],
  ]);
  const reg = await v.register('2026-02-28');
  const check = await v.s09('2026-02-28');
  t.deepEqual(
    [reg.assets.length, reg.ledger.ties, check.ties, check.reconciliation],
    [0, true, true, []],
    'investment property (217, and 2147’s sub-accounts, one renamed and one with no number) is in neither answer'
  );
  t.deepEqual(unregistered(reg), [], 'no unregistered account');
});

test('V: accounts with a balance and no registered asset: the register does not tie, as S09 does not', async (t) => {
  await v.je('2026-03-01', [
    ['2111', 120000000],
    ['1121-07', -120000000],
  ]);
  await v.je('2026-03-31', [
    ['6422', 2000000],
    ['2141', -2000000],
  ]);
  const reg = await v.register('2026-03-31');
  const check = await v.s09('2026-03-31');
  t.deepEqual(
    [
      check.ties,
      check.reconciliation.map((r: Any) => [r.account, r.state, r.difference]),
    ],
    [
      false,
      [
        [v.acc('2111'), 'unreconciled', '120000000.00'],
        [v.acc('2141'), 'unreconciled', '2000000.00'],
      ],
    ],
    'S09 names both accounts (as before)'
  );
  t.equal(reg.assets.length, 0, 'the register is empty');
  t.equal(reg.ledger.ties, false, 'an empty register over them does not tie');
  const row = (account: string, kind: string, amount: string) => ({
    account: v.acc(account),
    kind,
    ledger: amount,
    register: '0.00',
    state: 'unreconciled',
    difference: amount,
    reason: 'NO_REGISTERED_ASSET',
    registeredFrom: null,
    registeredAssets: [],
    unlinked: [],
    unlinkedTotal: '0.00',
    mixed: null,
    matched: [],
    matchedTotal: '0.00',
    lapsed: [],
  });
  t.deepEqual(
    unregistered(reg).map(({ words, ...r }) => (words ? r : null)),
    [
      row('2111', 'asset', '120000000.00'),
      row('2141', 'accumulated', '2000000.00'),
    ],
    'the register lists both, whole'
  );
  sameAsS09(t, reg, check, 'empty register');
});

test('V: partly registered: the register does not tie while 2113 has no registered asset', async (t) => {
  await v.write('create_fixed_asset', {
    code: 'TS-V',
    name: 'Máy thử V',
    inServiceDate: '2026-03-01',
    cost: '120000000',
    usefulLifeMonths: 60,
    assetAccount: '2111',
    accumulatedDepreciationAccount: '2141',
    depreciationExpenseAccount: '6422',
    openingDate: '2026-03-31',
    openingAccumulatedDepreciation: '2000000',
    remainingLifeMonths: 59,
  });
  const whole = await v.register('2026-03-31');
  t.deepEqual(
    [whole.ledger.ties, (await v.s09('2026-03-31')).ties],
    [true, true],
    'every account registered: both tie'
  );
  await v.je('2026-04-10', [
    ['2113', 30000000],
    ['1121-07', -30000000],
  ]);
  const reg = await v.register('2026-04-10');
  const check = await v.s09('2026-04-10');
  t.deepEqual(
    [check.ties, check.differences],
    [false, [`${v.acc('2113')}: register 0.00, ledger 30000000.00`]],
    'S09 names 2113 only (as before)'
  );
  t.equal(reg.ledger.ties, false, 'the register does not tie either');
  sameAsS09(t, reg, check, 'partly registered');
});

test('V: read before the asset’s opening date, both give one answer', async (t) => {
  const reg = await v.register('2026-03-30');
  const check = await v.s09('2026-03-30');
  t.deepEqual(
    [reg.assets.length, check.ties, check.differences],
    [0, false, [`${v.acc('2111')}: register 0.00, ledger 120000000.00`]],
    'not in the register yet: S09 names 2111'
  );
  sameAsS09(t, reg, check, 'before the opening');
});

/** Company W, opened by the first of its tests. */
let companyW: Any;

test('W: registered assets that come in at later openings: named, and never "no registered asset"', async (t) => {
  const w = (companyW = await company(W, 'fa4w', true));
  // A credit on 2111 before anything was bought (made up), then the purchase.
  await w.je('2026-01-03', [
    ['1121-07', 10000000],
    ['2111', -10000000],
  ]);
  await w.je('2026-01-05', [
    ['2111', 190000000],
    ['2113', 30000000],
    ['4111', -220000000],
  ]);
  await w.je('2026-01-31', [
    ['6422', 45000000],
    ['2141', -45000000],
  ]);
  // The opening check reads the register: refused in the same words, with
  // 2113 unregistered.
  const e = await w.refused(
    'create_fixed_asset',
    w.opened('TS-0', '180000001', '2026-03-31', '30000000')
  );
  t.deepEqual(
    [e.details?.assetCode, e.message],
    [
      'OPENING_NOT_IN_LEDGER',
      `TS-0: as at 2026-03-31, ${w.acc(
        '2111'
      )} holds 180000000, less than the register would hold with this asset's cost (180000001). Bring in only what the ledger already has; nothing is posted for an opening.`,
    ],
    'the opening check: as before'
  );
  await w.write(
    'create_fixed_asset',
    w.opened('TS-2', '60000000', '2026-04-30', '15000000')
  );
  await w.write(
    'create_fixed_asset',
    w.opened('TS-1', '120000000', '2026-03-31', '30000000')
  );

  const feb = await w.register('2026-02-28');
  const febS09 = await w.s09('2026-02-28');
  sameAsS09(t, feb, febS09, 'two later openings');
  t.deepEqual(
    unregistered(feb).map((r) => [
      r.account,
      r.reason,
      r.registeredFrom,
      r.registeredAssets,
    ]),
    [
      [w.acc('2111'), 'OPENING_LATER', '2026-03-31', ['TS-1', 'TS-2']],
      [w.acc('2113'), 'NO_REGISTERED_ASSET', null, []],
      [w.acc('2141'), 'OPENING_LATER', '2026-03-31', ['TS-1', 'TS-2']],
    ],
    'the earliest opening first; 2113 has no asset at all'
  );
  const words = (check: Any, account: string) =>
    check.reconciliation.find((r: Any) => r.account === w.acc(account)).words;
  t.equal(
    words(febS09, '2111').en,
    `${w.acc(
      '2111'
    )} has a balance (180,000,000). TS-1 is already registered on it and comes into the register at its opening on 2026-03-31, and 1 more registered asset at its own opening. Don't register them again. If the account holds other assets too, register those.`,
    'B: names the earliest, counts the rest, promises no tie'
  );
  t.equal(
    words(febS09, '2111').local,
    `${w.acc(
      '2111'
    )} có số dư (180.000.000). TS-1 đã được đăng ký trên tài khoản này và vào sổ tài sản cố định từ ngày số dư đầu kỳ 31/03/2026, cùng 1 tài sản đã đăng ký khác vào sổ theo ngày số dư đầu kỳ riêng. Đừng đăng ký lại các tài sản này. Nếu tài khoản còn giữ tài sản khác, hãy đăng ký các tài sản đó.`,
    'B, vi'
  );
  t.deepEqual(
    (await w.read('get_fixed_asset_match_candidates', { asOf: '2026-02-28' }))
      .accounts,
    [],
    'the match candidates: none, as before'
  );

  // From TS-1's opening the register uses both accounts; 2113 is left.
  const march = await w.register('2026-03-31');
  t.deepEqual(
    [
      march.ledger.assetAccounts.map((r: Any) => [r.account, r.difference]),
      unregistered(march).map((r) => r.account),
    ],
    [[[w.acc('2111'), '60000000.00']], [w.acc('2113')]],
    'at TS-1’s opening: 2111 is compared as before (TS-2 is still to come)'
  );
  sameAsS09(t, march, await w.s09('2026-03-31'), 'one of two in');

  // Both at once: the wrong side, and assets that come in later.
  const jan = await w.register('2026-01-03');
  const janS09 = await w.s09('2026-01-03');
  sameAsS09(t, jan, janS09, 'wrong side and later openings');
  t.deepEqual(
    unregistered(jan).map((r) => [
      r.account,
      r.reason,
      r.difference,
      r.registeredFrom,
    ]),
    [[w.acc('2111'), 'WRONG_SIDE', '-10000000.00', '2026-03-31']],
    'C with B: the reason is the side; the later opening is still given'
  );
  t.equal(
    words(janS09, '2111').en,
    `${w.acc(
      '2111'
    )} has a credit balance (10,000,000), the wrong side for an asset account. TS-1 is already registered on it and comes into the register at its opening on 2026-03-31, and 1 more registered asset at its own opening. Check the entries posted to this account.`,
    'C with B: never "no registered asset"'
  );
});

test('W: a compared account with an asset still to come: named, and never "register the missing asset" alone', async (t) => {
  const w = companyW;
  const words = async (asOf: string, number: string) => {
    const reg = await w.register(asOf);
    const name = w.acc(number);
    const row = [
      ...reg.ledger.assetAccounts,
      ...reg.ledger.accumulatedDepreciationAccounts,
    ].find((r: Any) => r.account === name);
    const s09 = (await w.s09(asOf)).reconciliation.find(
      (r: Any) => r.account === name
    );
    t.deepEqual(
      [s09.words.en, s09.words.local],
      [row.words.en, row.words.vi],
      `${number} at ${asOf}: S09 has the same words`
    );
    return row;
  };
  const en =
    ' TS-2 is already registered on this account and comes into the register at its opening on 2026-04-30';
  const vi =
    ' TS-2 đã được đăng ký trên tài khoản này và vào sổ tài sản cố định từ ngày số dư đầu kỳ 30/04/2026';
  const may = {
    en: `${en}, so it may explain some or all of this difference. Don't register it again.`,
    vi: `${vi}, nên có thể giải thích một phần hoặc toàn bộ chênh lệch này. Đừng đăng ký lại tài sản này.`,
  };
  const only = {
    en: `${en}. Don't register it again.`,
    vi: `${vi}. Đừng đăng ký lại tài sản này.`,
  };
  const check = (row: Any, difference: string, state: string, tail: Any) =>
    t.deepEqual(
      [
        row.difference,
        row.state,
        row.words.en.endsWith(tail.en),
        row.words.vi.endsWith(tail.vi),
      ],
      [difference, state, true, true],
      `${row.account}, difference ${difference}: ${tail.en}`
    );
  // The ledger is above the register: the later asset may explain it.
  check(await words('2026-03-31', '2111'), '60000000.00', 'unreconciled', may);
  check(await words('2026-03-31', '2141'), '15000000.00', 'contradicted', may);
  // Nothing for it to explain: below the register, and no difference.
  await w.je('2026-04-05', [
    ['1121-07', 80000000],
    ['2111', -80000000],
  ]);
  await w.je('2026-04-05', [
    ['2141', 15000000],
    ['6422', -15000000],
  ]);
  check(
    await words('2026-04-15', '2111'),
    '-20000000.00',
    'unreconciled',
    only
  );
  check(await words('2026-04-15', '2141'), '0.00', 'indeterminate', only);
  // No later opening: fa1's words, to the letter.
  const may5 = await words('2026-05-05', '2111');
  t.equal(
    may5.words.en,
    `${w.acc(
      '2111'
    )}: the ledger holds 100,000,000, the register 180,000,000 as at 2026-05-05 (difference -80,000,000). Either an asset on this account isn't registered, or a registered asset's cost differs from what was booked for it. Register the missing asset (with an opening if its depreciation so far is already booked), or check each asset's cost against its purchase.`,
    'every asset is in: the words as before'
  );
});

test('H: a balance on the other side with no asset at all, on both kinds of account', async (t) => {
  const h = await company(H, 'fa4h', true);
  await h.je('2025-03-01', [
    ['1121-07', 5000000],
    ['2112', -5000000],
  ]);
  await h.je('2025-03-02', [
    ['2142', 1000000],
    ['1121-07', -1000000],
  ]);
  const reg = await h.register('2025-03-31');
  const check = await h.s09('2025-03-31');
  sameAsS09(t, reg, check, 'wrong side');
  t.deepEqual(
    check.reconciliation.map((r: Any) => [r.account, r.words.en]),
    [
      [
        h.acc('2112'),
        `${h.acc(
          '2112'
        )} has a credit balance (5,000,000) and no registered asset on it. If it holds accumulated depreciation, register the assets with this account as their accumulated depreciation account. Otherwise, check the entries posted to it.`,
      ],
      [
        h.acc('2142'),
        `${h.acc(
          '2142'
        )} has a debit balance (1,000,000), the wrong side for an accumulated depreciation account, and no registered asset on it. Check the entries posted to this account.`,
      ],
    ],
    'a credit on an asset-type account may be depreciation, so it isn’t called wrong; a debit on an accumulated one is'
  );
});

test('H: a household’s opening list names the accounts; the PIT settlement is as before', async (t) => {
  await H.singles.AccountingSettings!.setAndSync(
    'organizationType',
    'household'
  );
  const read = async (tool: string, input: Any) =>
    (await invokeAgentTool(H, tool, input)).result as Any;
  const list = await read('get_household_opening_list', { asOf: '2025-12-31' });
  const check = list.checks.find((c: Any) => c.id === 'register-equals-ledger');
  const names = (await H.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
    filters: { accountNumber: ['in', ['2112', '2142']] } as never,
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  t.deepEqual(
    [check.ties, check.list, check.ledger],
    // 2112: −5,000,000; 2142's debit balance adds 1,000,000.
    [false, '0.00', '-4000000.00'],
    'does not tie, and the ledger’s total counts them'
  );
  t.deepEqual(
    (check.unregisteredAccounts ?? []).map((r: Any) => [
      r.account,
      r.kind,
      r.ledger,
      r.reason,
      Object.keys(r.words).sort(),
      (['en', 'vi', 'pl'] as const).every((l) =>
        String(r.words[l]).startsWith(r.account)
      ),
    ]),
    [
      [
        names[0].name,
        'asset',
        '-5000000.00',
        'CREDIT_BALANCE',
        ['en', 'pl', 'vi'],
        true,
      ],
      [
        names[1].name,
        'accumulated',
        '-1000000.00',
        'WRONG_SIDE',
        ['en', 'pl', 'vi'],
        true,
      ],
    ],
    'each account, with its words in en, vi and pl'
  );
  t.deepEqual(
    list.sections.map((x: Any) => x.rows),
    [[], []],
    'the list’s own rows: as before'
  );
  const status = (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        householdTaxStatus: {
          status: 'taxableIncome',
          effectiveFrom: '2026-01-01',
        },
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'synthetic household, PIT on taxable income',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => H }
  )) as Any;
  t.equal(status.status, 200, 'PIT on taxable income from 2026');
  const pit = await read('get_household_income_settlement', { year: 2026 });
  t.deepEqual(
    pit.checks.find((c: Any) => c.id === 'openingList'),
    { id: 'openingList', ties: true, items: [], differences: [] },
    'the PIT settlement reads the list’s stock only: as before'
  );
});

test('C: accumulated depreciation on an account typed Fixed Asset is never called wrong', async (t) => {
  const c = await company(C, 'fa4c', false, 'Canada');
  const names = (
    (await C.db.getAllRaw('Account', {
      fields: ['name', 'accountType'],
      filters: { isGroup: false } as never,
    })) as Any[]
  ).filter((a) => a.accountType === 'Fixed Asset');
  const find = (re: RegExp) => names.find((a) => re.test(a.name))!.name;
  const building = find(/^\s*Bâtiment$/);
  const depreciation = find(/^\s*Amortissement accumulé - bâtiment$/);
  const leaf = async (rootType: string) =>
    (
      (await C.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup: false, accountType: '' } as never,
        orderBy: 'name',
        order: 'asc',
      })) as Any[]
    )[0].name as string;
  const equity = await leaf('Equity');
  const expense = await leaf('Expense');
  await c.je('2026-01-10', [
    [building, 12000],
    [equity, -12000],
  ]);
  await c.je('2026-02-28', [
    [expense, 100],
    [depreciation, -100],
  ]);
  const feb = await c.register('2026-02-28');
  const row = (reg: Any, account: string) =>
    unregistered(reg).find((r) => r.account === account);
  t.deepEqual(
    [feb.ledger.ties, row(feb, building)?.reason, row(feb, depreciation)],
    [
      false,
      'NO_REGISTERED_ASSET',
      {
        account: depreciation,
        kind: 'asset',
        ledger: '-100.00',
        register: '0.00',
        state: 'unreconciled',
        difference: '-100.00',
        reason: 'CREDIT_BALANCE',
        registeredFrom: null,
        registeredAssets: [],
        unlinked: [],
        unlinkedTotal: '0.00',
        mixed: null,
        words: {
          en: `${depreciation} has a credit balance (100) and no registered asset on it. If it holds accumulated depreciation, register the assets with this account as their accumulated depreciation account. Otherwise, check the entries posted to it.`,
          vi: `${depreciation} có số dư bên Có (100) và chưa có tài sản nào được đăng ký trên tài khoản này. Nếu đây là tài khoản hao mòn, hãy đăng ký các tài sản với tài khoản này là tài khoản hao mòn của chúng. Nếu không, hãy kiểm tra các bút toán đã ghi vào tài khoản.`,
          pl: `${depreciation} ma saldo po stronie Ma (100) i żadnego zarejestrowanego środka trwałego. Jeśli to konto umorzenia, zarejestruj środki, podając je jako ich konto umorzenia. W przeciwnym razie sprawdź zapisy na tym koncie.`,
        },
        matched: [],
        matchedTotal: '0.00',
        lapsed: [],
      },
    ],
    'case 1: right books, nothing registered'
  );
  // The words' way out: register it with that account.
  await c.write('create_fixed_asset', {
    code: 'BLD-1',
    name: 'Synthetic building',
    inServiceDate: '2026-01-10',
    cost: '12000',
    usefulLifeMonths: 240,
    assetAccount: building,
    accumulatedDepreciationAccount: depreciation,
    depreciationExpenseAccount: expense,
    openingDate: '2026-03-31',
    openingAccumulatedDepreciation: '100',
    remainingLifeMonths: 238,
  });
  t.equal(
    (await c.register('2026-03-31')).ledger.ties,
    true,
    'from its opening, both accounts tie'
  );
  const before = row(await c.register('2026-02-28'), depreciation);
  t.deepEqual(
    [before?.kind, before?.ledger, before?.reason, before?.registeredFrom],
    ['accumulated', '100.00', 'OPENING_LATER', '2026-03-31'],
    'case 2: before it, the registration says it is accumulated depreciation'
  );

  // A later asset that uses the building's account as the other kind (a
  // mistake) can't explain that its ledger balance is 50 too high.
  const store = find(/^\s*Entrepôt$/);
  await c.je('2026-04-10', [
    [building, 50],
    [equity, -50],
  ]);
  await c.je('2026-04-25', [
    [building, -12200],
    [store, 1000],
    [equity, 11200],
  ]);
  await c.write('create_fixed_asset', {
    code: 'BLD-2',
    name: 'Synthetic store',
    inServiceDate: '2026-01-10',
    cost: '1000',
    usefulLifeMonths: 240,
    assetAccount: store,
    accumulatedDepreciationAccount: building,
    depreciationExpenseAccount: expense,
    openingDate: '2026-04-30',
    openingAccumulatedDepreciation: '100',
    remainingLifeMonths: 238,
  });
  const april = (await c.register('2026-04-15')).ledger.assetAccounts.find(
    (r: Any) => r.account === building
  );
  t.deepEqual(
    [
      april.difference,
      april.words.en.endsWith(
        " BLD-2 is already registered on this account and comes into the register at its opening on 2026-04-30. Don't register it again."
      ),
      april.words.vi.endsWith(
        ' BLD-2 đã được đăng ký trên tài khoản này và vào sổ tài sản cố định từ ngày số dư đầu kỳ 30/04/2026. Đừng đăng ký lại tài sản này.'
      ),
    ],
    ['50.00', true, true],
    'the other kind: named, but not as a cause of the difference'
  );
});

/** Company E, opened by the first of its tests. */
let companyE: Any;

test('E: the rest of the definition', async (t) => {
  const e = (companyE = await company(E, 'fa4e', true));
  for (const [parent, code_] of [
    ['2112', '2112-01'],
    ['2112', '2112-02'],
    ['2142', '2142-01'],
    ['2142', '2142-02'],
  ])
    e.code.set(
      code_,
      (
        await createSubAccount(E, {
          parent,
          code: code_,
          name: `Tài khoản thử ${code_}`,
        })
      ).name
    );
  await e.je('2026-01-03', [
    ['1121-07', 1000000],
    ['2111', -1000000],
  ]);
  await e.je('2026-01-05', [
    ['2111', 101000000],
    ['2112-01', 40000000],
    ['2112-02', 7000000],
    ['2113', 30000000],
    ['4111', -178000000],
  ]);
  await e.je('2026-01-31', [
    ['6422', 17000000],
    ['2141', -10000000],
    ['2142-01', -2000000],
    ['2147', -5000000],
  ]);
  const unmatched = await e.je('2026-02-28', [
    ['6422', 3000000],
    ['2142-02', -3000000],
  ]);
  const asset = (extra: Any) => ({
    inServiceDate: '2026-01-05',
    usefulLifeMonths: 60,
    depreciationExpenseAccount: '6422',
    ...extra,
  });
  // Sold for nothing on 2026-02-10; 5,000,000 more on its account after.
  await e.write(
    'create_fixed_asset',
    asset({
      code: 'S-1',
      name: 'Phần mềm thử',
      cost: '30000000',
      assetAccount: '2113',
      accumulatedDepreciationAccount: '2143',
    })
  );
  const sale = await e.write('create_draft_asset_disposal', {
    asset: 'S-1',
    date: '2026-02-10',
    proceeds: '0',
    gainAccount: '711',
    lossAccount: '811',
  });
  await e.post(sale.drafts[0].name);
  await e.je('2026-02-20', [
    ['2113', 5000000],
    ['4111', -5000000],
  ]);
  await e.write(
    'create_fixed_asset',
    asset({
      code: 'P-1',
      name: 'Máy thuê thử',
      cost: '40000000',
      assetAccount: '2112-01',
      accumulatedDepreciationAccount: '2142-02',
    })
  );
  // Two on one opening date, the later name first; one alone on 2142-01.
  for (const [code_, cost] of [
    ['TS-B', '40000000'],
    ['TS-A', '50000000'],
  ])
    await e.write(
      'create_fixed_asset',
      e.opened(code_, cost, '2026-03-31', '1000000')
    );
  await e.write('create_fixed_asset', {
    ...e.opened('TS-C', '4000000', '2026-04-30', '2000000'),
    assetAccount: '2113',
    accumulatedDepreciationAccount: '2142-01',
  });

  const feb = await e.register('2026-02-28');
  sameAsS09(t, feb, await e.s09('2026-02-28'), 'E');
  t.deepEqual(
    unregistered(feb).map((r) => [r.account, r.reason, r.registeredAssets]),
    [
      [e.acc('2111'), 'OPENING_LATER', ['TS-A', 'TS-B']],
      [e.acc('2112-02'), 'NO_REGISTERED_ASSET', []],
      [e.acc('2141'), 'OPENING_LATER', ['TS-A', 'TS-B']],
      [e.acc('2142-01'), 'OPENING_LATER', ['TS-C']],
    ],
    'two openings on one date go by name; 2147 is left out'
  );
  t.deepEqual(
    feb.ledger.assetAccounts
      .filter((r: Any) => r.account === e.acc('2113'))
      .map((r: Any) => [r.difference, r.state]),
    [['5000000.00', 'unreconciled']],
    'an asset disposed of still has its account compared'
  );
  const one = unregistered(feb).find((r) => r.account === e.acc('2142-01'));
  t.deepEqual(
    one.words,
    {
      en: `${e.acc(
        '2142-01'
      )} has a balance (2,000,000). TS-C is already registered on it and comes into the register at its opening on 2026-04-30. Don't register it again. If the account holds other assets too, register those.`,
      vi: `${e.acc(
        '2142-01'
      )} có số dư (2.000.000). TS-C đã được đăng ký trên tài khoản này và vào sổ tài sản cố định từ ngày số dư đầu kỳ 30/04/2026. Đừng đăng ký lại tài sản này. Nếu tài khoản còn giữ tài sản khác, hãy đăng ký các tài sản đó.`,
      pl: `${e.acc(
        '2142-01'
      )} ma saldo (2 000 000). Środek TS-C jest już zarejestrowany na tym koncie i wchodzi do ewidencji z bilansem otwarcia 30.04.2026. Nie rejestruj go ponownie. Jeśli konto obejmuje też inne środki, zarejestruj je.`,
    },
    'B, one asset'
  );

  // An account that lost its asset: its match lapsed, and 2147, which the
  // asset now names, is compared.
  const listed = (
    await e.read('get_fixed_asset_match_candidates', { asOf: '2026-02-28' })
  ).accounts.find((a: Any) => a.account === e.acc('2142-02')).entries[0];
  await decideFixedAssetMatch(E, {
    approverId: 'human-1',
    approverKind: 'human',
    credential: 'owner',
    answer: 'matched',
    entry: unmatched,
    account: e.acc('2142-02'),
    fingerprint: listed.content.fingerprint,
    entryAmount: listed.remaining,
    allocations: [{ asset: 'P-1', amount: listed.remaining }],
    note: 'synthetic: checked against the machine’s schedule',
  } as Any);
  await E.db.update('FixedAsset', {
    name: 'P-1',
    accumulatedDepreciationAccount: e.acc('2147'),
  });
  const moved = await e.register('2026-02-28');
  sameAsS09(t, moved, await e.s09('2026-02-28'), 'E, an asset moved');
  t.deepEqual(
    unregistered(moved)
      .filter((r) => r.account === e.acc('2142-02'))
      .map((r) => [
        r.reason,
        r.ledger,
        r.matched,
        r.lapsed.map((x: Any) => [x.entry, x.reason]),
      ]),
    [['NO_REGISTERED_ASSET', '3000000.00', [], [[unmatched, 'notOnAccount']]]],
    'its lapsed match is listed'
  );
  t.ok(
    moved.ledger.accumulatedDepreciationAccounts.some(
      (r: Any) => r.account === e.acc('2147')
    ),
    '2147 with an asset on it is compared'
  );
});

test('E: a failure of the new read refuses no write', async (t) => {
  const e = companyE;
  const read = E.db.getAllRaw;
  let hits = 0;
  E.db.getAllRaw = (async (schema: string, options: Any) => {
    const f = (options?.fields ?? []).join();
    if (
      schema === 'Account' &&
      f === 'name,accountNumber,parentAccount,accountType,isGroup'
    ) {
      hits++;
      throw new Error('synthetic: the chart could not be read');
    }
    return read.call(E.db, schema, options);
  }) as typeof read;
  try {
    const err = await e.register('2026-02-28').catch((x: unknown) => x);
    t.ok(err instanceof Error && hits === 1, 'the register itself fails');
    const made = await e.write(
      'create_fixed_asset',
      e.opened('TS-D', '5000000', '2026-03-31', '1000000')
    );
    t.equal(made.asset, 'TS-D', 'create_fixed_asset, with an opening');
    await e.read('get_fixed_asset_match_candidates', { asOf: '2026-02-28' });
    await e.read('get_indivisible_book', { asOf: '2026-02-28' });
    t.equal(hits, 1, 'none of them reads the unregistered accounts');
  } finally {
    E.db.getAllRaw = read;
  }
});

test('E: a disabled account counts, a group doesn’t; the words in pl', async (t) => {
  const e = companyE;
  const list = async (asOf: string) => {
    const l = await e.read('get_household_opening_list', { asOf });
    return Object.fromEntries(
      l.checks
        .find((c: Any) => c.id === 'register-equals-ledger')
        .unregisteredAccounts.map((r: Any) => [r.account, r.words.pl])
    );
  };
  await E.db.update('Account', { name: e.acc('2112-02'), disabled: true });
  t.ok(
    unregistered(await e.register('2026-02-28')).some(
      (r) => r.account === e.acc('2112-02')
    ),
    'disabled, still in the ledger'
  );
  await E.singles.AccountingSettings!.setAndSync(
    'organizationType',
    'household'
  );
  const feb = await list('2026-02-28');
  t.deepEqual(
    [
      feb[e.acc('2112-02')],
      feb[e.acc('2142-01')],
      feb[e.acc('2141')],
      (await list('2026-01-03'))[e.acc('2111')],
    ],
    [
      `${e.acc(
        '2112-02'
      )} ma saldo (7\u00a0000\u00a0000), a nie ma na nim żadnego zarejestrowanego środka trwałego: zarejestruj środki z tego konta (z bilansem otwarcia, jeśli ich dotychczasowe umorzenie jest już zaksięgowane).`,
      `${e.acc(
        '2142-01'
      )} ma saldo (2\u00a0000\u00a0000). Środek TS-C jest już zarejestrowany na tym koncie i wchodzi do ewidencji z bilansem otwarcia 30.04.2026. Nie rejestruj go ponownie. Jeśli konto obejmuje też inne środki, zarejestruj je.`,
      `${e.acc(
        '2141'
      )} ma saldo (10\u00a0000\u00a0000). Środek TS-A jest już zarejestrowany na tym koncie i wchodzi do ewidencji z bilansem otwarcia 31.03.2026; inne zarejestrowane środki na tym koncie (2) wejdą z własnym bilansem otwarcia. Nie rejestruj ich ponownie. Jeśli konto obejmuje też inne środki, zarejestruj je.`,
      `${e.acc(
        '2111'
      )} ma saldo po stronie Ma (1\u00a0000\u00a0000), niewłaściwej dla konta wartości początkowej. Środek TS-A jest już zarejestrowany na tym koncie i wchodzi do ewidencji z bilansem otwarcia 31.03.2026; inne zarejestrowane środki na tym koncie (2) wejdą z własnym bilansem otwarcia. Sprawdź zapisy na tym koncie.`,
    ],
    'pl: A, B with one and with several, and the wrong side'
  );
  await E.db.update('Account', { name: e.acc('2112-02'), isGroup: true });
  t.notOk(
    unregistered(await e.register('2026-02-28')).some(
      (r) => r.account === e.acc('2112-02')
    ),
    'a group is not listed'
  );
});

test('T: TT99, as S21-DN says', async (t) => {
  const c = await company(
    T,
    'fa4t',
    true,
    'Vietnam',
    'Vietnam - Hệ thống tài khoản TT99'
  );
  await c.je('2026-01-05', [
    ['211', 90000000],
    ['213', 20000000],
    ['2141', -6000000],
    ['2147', -4000000],
    ['4118', -100000000],
  ]);
  const reg = await c.register('2026-01-31');
  sameAsS09(t, reg, await c.s09('2026-01-31', 'VN-S21-DN'), 'TT99');
  t.deepEqual(
    unregistered(reg).map((r) => [r.account, r.ledger]),
    [
      [c.acc('211'), '90000000.00'],
      [c.acc('213'), '20000000.00'],
      [c.acc('2141'), '6000000.00'],
    ],
    '211, 213 and 2141; not 2147'
  );
});

test('O: books that start with an Opening Entry, as at the day before', async (t) => {
  const o = await company(O, 'fa4o', true);
  await o.je(
    '2026-01-01',
    [
      ['2111', 90000000],
      ['2141', -30000000],
      ['217', 50000000],
      ['2147', -5000000],
      ['4111', -105000000],
    ],
    { entryType: 'Opening Entry' }
  );
  const reg = await o.register('2025-12-31');
  const check = await o.s09('2025-12-31');
  t.deepEqual(
    [check.ties, check.differences],
    [
      false,
      [
        `${o.acc('2111')}: register 0.00, ledger 90000000.00`,
        `${o.acc('2141')}: register 0.00, ledger 30000000.00`,
      ],
    ],
    'S09 reads the opening as at the day before (as before)'
  );
  sameAsS09(t, reg, check, 'the day before the books start');
  t.deepEqual(
    (await openingStanding(O))?.assets.map((a) => [a.account, a.left]),
    [
      [o.acc('2111'), '90000000.00'],
      [o.acc('2141'), '30000000.00'],
    ],
    'get_micro_status’s opening assets: 2147 is out here too'
  );
  await o.write('create_fixed_asset', {
    ...o.opened('IP-1', '50000000', '2025-12-31', '5000000'),
    assetAccount: '217',
    accumulatedDepreciationAccount: '2147',
  });
  t.deepEqual(
    (await openingStanding(O))?.assets
      .filter((a) => a.account === o.acc('2147'))
      .map((a) => [a.left, a.agrees]),
    [['0.00', true]],
    '2147 with an asset on it is in, as in S09'
  );
});

test('I: 2147 with an asset whose opening is still to come', async (t) => {
  const i = await company(I, 'fa4i', true);
  await i.je(
    '2026-01-01',
    [
      ['217', 50000000],
      ['2147', -5000000],
      ['4111', -45000000],
    ],
    { entryType: 'Opening Entry' }
  );
  await i.write('create_fixed_asset', {
    ...i.opened('IP-2', '50000000', '2026-03-31', '5000000'),
    assetAccount: '217',
    accumulatedDepreciationAccount: '2147',
  });
  const before = await i.register('2026-03-30');
  const checkBefore = await i.s09('2026-03-30');
  t.deepEqual(
    [
      unregistered(before),
      before.ledger.accumulatedDepreciationAccounts,
      before.ledger.ties,
      checkBefore.differences,
      checkBefore.ties,
    ],
    [[], [], true, [], true],
    'before the opening: 2147 is in neither answer, and both tie'
  );
  const at = await i.register('2026-03-31');
  const checkAt = await i.s09('2026-03-31');
  t.deepEqual(
    [
      unregistered(at),
      at.ledger.accumulatedDepreciationAccounts.map((r: Any) => [
        r.account,
        r.register,
        r.ledger,
      ]),
      at.ledger.ties,
      checkAt.ties,
    ],
    [[], [[i.acc('2147'), '5000000.00', '5000000.00']], true, true],
    'at the opening: 2147 is compared'
  );
  t.deepEqual(
    (await openingStanding(I))?.assets
      .filter((a) => a.account === i.acc('2147'))
      .map((a) => [a.left, a.agrees]),
    [['0.00', true]],
    'get_micro_status’s opening assets have no date: 2147 is in from the start'
  );
});

test('J: a later asset explains depreciation only if it brings some in and was in use', async (t) => {
  const j = await company(J, 'fa4j', true);
  const asset = (code: string, accounts: [string, string], extra: Any) =>
    j.write('create_fixed_asset', {
      code,
      name: `Máy thử ${code}`,
      cost: '60000000',
      usefulLifeMonths: 60,
      assetAccount: accounts[0],
      accumulatedDepreciationAccount: accounts[1],
      depreciationExpenseAccount: '6422',
      ...extra,
    });
  await j.je('2026-01-05', [
    ['2111', 120000000],
    ['2113', 120000000],
    ['4111', -240000000],
  ]);
  await j.je('2026-02-28', [
    ['6422', 6000000],
    ['2141', -3000000],
    ['2143', -3000000],
  ]);
  await asset('TS-A', ['2111', '2141'], { inServiceDate: '2026-01-05' });
  await asset('TS-B', ['2113', '2143'], { inServiceDate: '2026-01-05' });
  // In use before the dates read below, with no depreciation to bring in.
  await asset('TS-C', ['2111', '2141'], {
    inServiceDate: '2026-03-01',
    openingDate: '2026-04-30',
    openingAccumulatedDepreciation: '0',
    remainingLifeMonths: 60,
  });
  // Depreciation to bring in, and in use only from 10 April.
  await asset('TS-D', ['2113', '2143'], {
    inServiceDate: '2026-04-10',
    openingDate: '2026-04-30',
    openingAccumulatedDepreciation: '1000000',
    remainingLifeMonths: 59,
  });
  const says = async (asOf: string, number: string) => {
    const { ledger } = await j.register(asOf);
    const r = [
      ...ledger.assetAccounts,
      ...ledger.accumulatedDepreciationAccounts,
    ].find((x: Any) => x.account === j.acc(number));
    return [
      r.difference,
      r.words.en.includes('may explain'),
      r.words.vi.includes('có thể giải thích'),
      r.words.en.endsWith("Don't register it again."),
    ];
  };
  t.deepEqual(
    await says('2026-04-09', '2141'),
    ['3000000.00', false, false, true],
    'TS-C brings no depreciation in: it explains none'
  );
  t.deepEqual(
    await says('2026-04-09', '2143'),
    ['3000000.00', false, false, true],
    'TS-D isn’t in use the day before: it explains none'
  );
  t.deepEqual(
    await says('2026-04-10', '2143'),
    ['3000000.00', true, true, true],
    'TS-D is in use from this day: it may explain some'
  );
  t.deepEqual(
    await says('2026-04-09', '2113'),
    ['60000000.00', true, true, true],
    'a cost may be booked before the asset is in use'
  );
});

test('S: the Standard chart: an unregistered asset, then one taken off again', async (t) => {
  const c = await company(S, 'fa4s', false);
  t.equal(
    (await c.register('2026-01-01')).ledger.ties,
    true,
    'nothing on any fixed asset account: ties'
  );
  await c.je('2026-02-01', [
    ['Office Equipments', 12000],
    ['Cash', -12000],
  ]);
  t.equal(
    (await c.register('2026-02-01')).ledger.ties,
    false,
    'Office Equipments has a balance and no registered asset'
  );
  await c.je('2026-02-15', [
    ['Cash', 12000],
    ['Office Equipments', -12000],
  ]);
  t.equal(
    (await c.register('2026-02-15')).ledger.ties,
    true,
    'back to zero, with entries on it: nothing to register, ties'
  );
  await c.write('create_account', {
    name: 'Synthetic press',
    parentAccount: 'Fixed Assets',
    accountNumber: '2147',
    accountType: 'Fixed Asset',
    isGroup: false,
  });
  await c.je('2026-03-01', [
    ['Synthetic press', 700],
    ['Cash', -700],
  ]);
  const reg = await c.register('2026-03-01');
  t.deepEqual(
    [reg.ledger.ties, unregistered(reg).map((r) => [r.account, r.ledger])],
    [false, [['Synthetic press', '700.00']]],
    '2147 means investment property in Vietnam only'
  );
});

test('close', async (t) => {
  for (const fyo of [V, O, I, J, S, W, H, C, E, T]) await fyo.close();
  t.end();
});
