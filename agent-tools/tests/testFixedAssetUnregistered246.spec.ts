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
 * - O: books that start with an Opening Entry, read as at the day before;
 *   get_micro_status's opening assets leave 2147 out by the same rule.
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
  country = vietnam ? 'Vietnam' : 'United States'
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
      ...(vietnam ? { currency: 'VND', chartOfAccounts: VN_CHART } : {}),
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
    const req = await write('request_approval', {
      schemaName: 'JournalEntry',
      name: d.name,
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
    await write('submit_document', {
      schemaName: 'JournalEntry',
      name: d.name,
    });
    return d.name as string;
  };
  const register = (asOf: string) => read('get_fixed_asset_register', { asOf });
  /** S09-DNN's register check, the year to `toDate`. */
  const s09 = async (toDate: string) =>
    (
      await read('get_accounting_book', {
        book: 'VN-S09-DNN',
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
  return { read, write, refused, opened, je, acc, code, register, s09 };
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
const S = getTestFyo({ postingGate: approvalsPostingGate });
const W = getTestFyo({ postingGate: approvalsPostingGate });
const H = getTestFyo({ postingGate: approvalsPostingGate });
const C = getTestFyo({ postingGate: approvalsPostingGate });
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
  await v.je('2026-02-28', [
    ['632', 1000000],
    ['Khấu hao nhà cho thuê (thử)', -1000000],
  ]);
  const reg = await v.register('2026-02-28');
  const check = await v.s09('2026-02-28');
  t.deepEqual(
    [reg.assets.length, reg.ledger.ties, check.ties, check.reconciliation],
    [0, true, true, []],
    'investment property (217, and a renamed sub-account of 2147) is in neither answer'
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
  for (const fyo of [V, O, S, W, H, C]) await fyo.close();
  t.end();
});
