/**
 * Foreign-currency journal entries (Spike 04 r3): create_draft_journal_entry
 * with foreignDebit / foreignCredit / exchangeRate, create_draft_revaluation,
 * the exchange accounts in update_accounting_settings, and the FX recipes in
 * JOURNAL_RECIPES.md. Each entry is approved and posted before the next is
 * drafted: a line that takes from a foreign balance is posted at the book
 * rate of the ledger as it stands. All data is made up (shared rule 9).
 */
import {
  createSubAccount,
  getAccountByCode,
} from 'models/baseModels/Account/accountCode';
import {
  ForeignCurrencyError,
  getForeignBalance,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError, toAgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';
import { approvedEarlier } from './approvedEarlier';

const APPROVER_TOKEN = 'test-approver-token-fx-0123456789ab';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = { agentId: 'books-agent', reason: 'fx recipes test' };
let seq = 0;
const k = (label: string) => `fx-${label}-${++seq}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Line = Record<string, unknown> & { account: string };

const nameOf = async (code: string) =>
  (await getAccountByCode(fyo, code))!.name;

async function run(tool: string, args: Record<string, unknown>): Promise<Any> {
  return (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k(tool),
      ...who,
      ...args,
    })
  ).result;
}

async function refused(
  tool: string,
  args: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await run(tool, args);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`expected ${tool} to be refused`);
}

const je = (date: string, ref: string, lines: Line[]) =>
  run('create_draft_journal_entry', {
    date,
    referenceNumber: ref,
    userRemark: ref,
    lines,
  });

async function post(name: string) {
  const req = (await run('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name }],
  })) as { batch: { id: string } };
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = (await run('submit_batch', { batchId: req.batch.id })) as {
    posted: number;
  };
  if (out.posted !== 1) throw new Error(`${name} not posted`);
}

async function net(code: string, to = '2026-12-31') {
  const tb = (
    await invokeAgentTool(fyo, 'get_trial_balance', {
      fromDate: '2026-01-01',
      toDate: to,
    })
  ).result as Any;
  const name = await nameOf(code);
  const row = tb.accounts.find((a: { account: string }) => a.account === name);
  return row ? Number(row.closingDebit) - Number(row.closingCredit) : 0;
}

async function foreign(code: string, date = '2026-12-31') {
  const b = await getForeignBalance(fyo, await nameOf(code), date);
  return [b.foreign.float, b.base.float];
}

test('setup: USD and EUR accounts, exchange sub-accounts', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const [parent, code, name, currency] of [
    ['1122', '1122-01', 'Ngân hàng A (USD)', 'USD'],
    ['1122', '1122-02', 'Ngân hàng A (EUR)', 'EUR'],
    ['515', '515-08', 'Lãi chênh lệch tỷ giá (thử nghiệm)', null],
    ['635', '635-08', 'Lỗ chênh lệch tỷ giá (thử nghiệm)', null],
  ] as const) {
    await createSubAccount(fyo, { parent, code, name, currency });
  }
  t.equal(
    (await getAccountByCode(fyo, '1122-01'))!.currency,
    'USD',
    'a USD account'
  );
});

test('update_accounting_settings: the exchange accounts', async (t) => {
  const none = await refused('update_accounting_settings', {});
  t.equal(none.code, 'VALIDATION_ERROR', 'at least one setting');
  const group = await refused('update_accounting_settings', {
    exchangeGainAccount: '515',
  });
  t.ok(/is a group/.test(group.message), '515 is a group now: refused');
  for (const [field, code, re] of [
    [
      'exchangeGainAccount',
      '1111',
      /root type Asset; exchangeGainAccount must be Income/,
    ],
    [
      'exchangeLossAccount',
      '515-08',
      /root type Income; exchangeLossAccount must be Expense/,
    ],
    ['exchangeRevaluationAccount', '1121-02', /must be Equity or Liability/],
    ['exchangeRevaluationAccount', '635-08', /root type Expense/],
    [
      'exchangeRevaluationAccount',
      '331',
      /is a payable account; exchangeRevaluationAccount must not be a party account/,
    ],
  ] as const) {
    const e = await refused('update_accounting_settings', { [field]: code });
    t.ok(
      e.code === 'VALIDATION_ERROR' && re.test(e.message),
      `${field} ${code} refused`
    );
  }
  const usd = await refused('update_accounting_settings', {
    exchangeRevaluationAccount: '4131',
    exchangeGainAccount: '1122-01',
  });
  t.ok(
    /root type Asset/.test(usd.message),
    'a bank account is no gain account'
  );
  await createSubAccount(fyo, {
    parent: '515',
    code: '515-09',
    name: 'Thu nhập USD (thử nghiệm)',
    currency: 'USD',
  });
  const inUsd = await refused('update_accounting_settings', {
    exchangeGainAccount: '515-09',
  });
  t.ok(
    /is in USD; exchangeGainAccount must be in VND/.test(inUsd.message),
    'a foreign-currency income account refused'
  );

  const out = await run('update_accounting_settings', {
    exchangeGainAccount: '515-08',
    exchangeLossAccount: '635-08',
  });
  // The fixture's 515-05 made 515 a group, and the setting moved to 515-05
  // with it (core2 r10 item 2).
  t.equal(
    out.before.exchangeGainAccount,
    await nameOf('515-05'),
    'before: 515-05, which took over from 515'
  );
  t.deepEqual(
    [
      out.after.exchangeGainAccount,
      out.after.exchangeLossAccount,
      out.after.exchangeRevaluationAccount,
    ],
    [await nameOf('515-08'), await nameOf('635-08'), await nameOf('4131')],
    'after: 515-08 / 635-08, 4131 unchanged'
  );
  t.equal(
    out.after.enablePartialPayment,
    out.before.enablePartialPayment,
    'the other setting is unchanged'
  );
});

test('create_draft_journal_entry: foreign-currency refusals', async (t) => {
  const bad = (lines: Line[]) =>
    refused('create_draft_journal_entry', { date: '2026-03-01', lines });
  const cases: [string, Line[], RegExp][] = [
    [
      'a USD account with only a VND amount',
      [
        { account: '1122-01', debit: '25123000' },
        { account: '131', credit: '25123000' },
      ],
      /give foreignDebit or foreignCredit/,
    ],
    [
      'no rate and no VND amount: Pacioli never picks a rate',
      [
        { account: '1122-01', foreignDebit: '1000' },
        { account: '131', credit: '25123000' },
      ],
      /exchangeRate: .*never picks a rate/,
    ],
    [
      'a foreign amount on a VND account',
      [
        { account: '1121-02', foreignDebit: '1000', exchangeRate: '25123' },
        { account: '131', credit: '25123000' },
      ],
      /company currency: no foreign amount/,
    ],
    [
      'the USD and VND amounts on opposite sides',
      [
        { account: '1122-01', foreignDebit: '1000', credit: '25123000' },
        { account: '131', debit: '25123000' },
      ],
      /same side/,
    ],
    [
      'a VND amount that is not foreign × rate',
      [
        {
          account: '1122-01',
          foreignDebit: '1000',
          exchangeRate: '25123',
          debit: '24000000',
        },
        { account: '131', credit: '24000000' },
      ],
      /1000 USD × 25123 = 25123000/,
    ],
    [
      'more than 2 USD decimals',
      [
        { account: '1122-01', foreignDebit: '10.0050', exchangeRate: '25123' },
        { account: '131', credit: '250125' },
      ],
      /USD's 2 decimals/,
    ],
    [
      'unbalanced at the transaction rate',
      [
        { account: '1122-01', foreignDebit: '1000', exchangeRate: '25123' },
        { account: '131', credit: '25122000' },
      ],
      /differ by 1000/,
    ],
    [
      'fxAdjustment with a foreign amount',
      [
        {
          account: '1122-01',
          fxAdjustment: true,
          foreignDebit: '1',
          debit: '1000',
        },
        { account: '131', credit: '1000' },
      ],
      /fxAdjustment line has no foreign amount/,
    ],
  ];
  for (const [label, lines, re] of cases) {
    const e = await bad(lines);
    t.ok(e.code === 'VALIDATION_ERROR' && re.test(e.message), label);
  }
  t.equal(await fyo.db.count('JournalEntry'), 0, 'nothing created');

  // Core's refusals keep their code in details.fxCode.
  const needs = toAgentToolError(
    new ForeignCurrencyError('FOREIGN_ACCOUNT_NEEDS_JOURNAL', 'x')
  );
  t.deepEqual(
    [needs.code, needs.details?.fxCode],
    ['BUSINESS_RULE_VIOLATION', 'FOREIGN_ACCOUNT_NEEDS_JOURNAL']
  );
  const rate = toAgentToolError(
    new ForeignCurrencyError('EXCHANGE_RATE_REQUIRED', 'x')
  );
  t.deepEqual(
    [rate.code, rate.details?.fxCode],
    ['VALIDATION_ERROR', 'EXCHANGE_RATE_REQUIRED']
  );
});

test('recipes: USD receipts, conversion, EUR fee, revaluation', async (t) => {
  // R1. USD receipts from a customer, at the rate on the bank advice.
  const r1 = await je('2026-03-10', 'BC-USD-01', [
    { account: '1122-01', foreignDebit: '1000', exchangeRate: '25123' },
    { account: '131', credit: '25123000' },
  ]);
  const usdLine = r1.accounts.find(
    (a: Line) => a.account === r1.accounts[0].account
  );
  t.deepEqual(
    [usdLine.currency, usdLine.foreignDebit, usdLine.exchangeRate],
    ['USD', 1000, 25123],
    'the draft line keeps the USD amount and rate'
  );
  await post(r1.name);
  // The VND amount with the USD amount, no rate (rate = VND ÷ USD).
  const r1b = await je('2026-03-20', 'BC-USD-02', [
    { account: '1122-01', foreignDebit: '500', debit: '12800000' },
    { account: '131', credit: '12800000' },
  ]);
  await post(r1b.name);
  t.deepEqual(await foreign('1122-01', '2026-03-31'), [1500, 37923000]);

  // R2. Sell 600 USD at the bank's buying rate: the USD leave at the book
  // rate (37923000 / 1500 = 25282), the difference is a gain on 515-08.
  const r2 = await je('2026-04-15', 'BN-FX-01', [
    { account: '1121-02', debit: '15240000' },
    { account: '1122-01', foreignCredit: '600', exchangeRate: '25400' },
  ]);
  const diff = r2.accounts.find((a: Any) => a.isExchangeDifference);
  t.deepEqual(
    [diff?.account, diff?.credit, r2.exchangeDifference],
    [await nameOf('515-08'), '70800.00', '70800.00'],
    'gain line on 515-08'
  );
  await post(r2.name);
  t.deepEqual(await foreign('1122-01', '2026-04-30'), [900, 22753800]);

  // R3. A bank fee charged in EUR, with VAT, at the rate on the advice.
  const r3a = await je('2026-05-05', 'BC-EUR-01', [
    { account: '1122-02', foreignDebit: '300', exchangeRate: '27000' },
    { account: '131', credit: '8100000' },
  ]);
  await post(r3a.name);
  const r3 = await je('2026-05-31', 'BN-EUR-FEE', [
    { account: '64227', debit: '268000' },
    { account: '1331', debit: '26800' },
    { account: '1122-02', foreignCredit: '11', exchangeRate: '26800' },
  ]);
  const loss = r3.accounts.find((a: Any) => a.isExchangeDifference);
  t.deepEqual(
    [loss?.account, loss?.debit],
    [await nameOf('635-08'), '2200.00'],
    'the EUR leave at 27000: a loss of 2200 on 635-08'
  );
  await post(r3.name);
  t.deepEqual(await foreign('1122-02', '2026-05-31'), [289, 7803000]);

  // R4. Year-end revaluation: rates from the caller, every currency needed.
  const noEur = await refused('create_draft_revaluation', {
    date: '2026-12-31',
    rates: [{ currency: 'USD', rate: '25500' }],
  });
  t.deepEqual(
    [noEur.code, noEur.details?.fxCode],
    ['VALIDATION_ERROR', 'EXCHANGE_RATE_REQUIRED'],
    'a missing rate is refused'
  );
  const twice = await refused('create_draft_revaluation', {
    date: '2026-12-31',
    rates: [
      { currency: 'USD', rate: '25500' },
      { currency: 'usd', rate: '25600' },
    ],
  });
  t.ok(/given twice/.test(twice.message), 'one rate per currency');

  const args = {
    idempotencyKey: 'fx-reval-2026',
    ...who,
    date: '2026-12-31',
    rates: [
      { currency: 'USD', rate: '25500' },
      { currency: 'EUR', rate: '26500' },
    ],
  };
  const reval = (await invokeAgentTool(fyo, 'create_draft_revaluation', args))
    .result as Any;
  t.deepEqual(
    reval.lines.map((l: Any) => [l.currency, l.revalued, l.difference]),
    [
      ['USD', '22950000', '196200'],
      ['EUR', '7658500', '-144500'],
    ],
    'round(foreign × closing rate) − book value'
  );
  t.equal(reval.net, '51700', 'a net gain');
  t.equal(reval.journalEntry.status, 'Draft');
  t.deepEqual(reval.drafts, [
    { schemaName: 'JournalEntry', name: reval.journalEntry.name },
  ]);
  const replay = await invokeAgentTool(fyo, 'create_draft_revaluation', args);
  t.equal(replay.idempotency?.replayed, true, 'the same key replays');
  t.equal(
    (replay.result as Any).journalEntry.name,
    reval.journalEntry.name,
    'the same draft'
  );
  await post(reval.journalEntry.name);

  t.deepEqual(await foreign('1122-01'), [900, 22950000], 'USD restated');
  t.deepEqual(await foreign('1122-02'), [289, 7658500], 'EUR restated');
  t.equal(await net('4131'), 0, '4131 ends at 0');
  t.equal(await net('515-08'), -(70800 + 51700), 'gains on 515-08');
  t.equal(await net('635-08'), 2200, 'loss on 635-08');

  const again = await run('create_draft_revaluation', {
    date: '2026-12-31',
    rates: args.rates,
  });
  t.equal(again.journalEntry, null, 'nothing left to revalue');
  t.deepEqual(
    again.lines.map((l: Any) => l.difference),
    ['0', '0']
  );
});

test('create_draft_revaluation: a draft the books moved past is refused as stale (lead s04 r4 item 8)', async (t) => {
  const rates = [
    { currency: 'USD', rate: '25600' },
    { currency: 'EUR', rate: '26500' },
  ];
  const stale = await run('create_draft_revaluation', {
    date: '2026-12-31',
    rates,
  });
  t.ok(stale.journalEntry, 'a draft at the new USD rate');
  // The books move: 100 USD more on the revaluation date.
  const moved = await je('2026-12-31', 'BC-USD-03', [
    { account: '1122-01', foreignDebit: '100', exchangeRate: '25500' },
    { account: '131', credit: '2550000' },
  ]);
  await post(moved.name);

  const req = (await run('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: stale.journalEntry.name }],
  })) as { batch: { id: string } };
  const approve = () =>
    decideBatch(
      fyo,
      req.batch.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
  try {
    await approve();
    t.fail('approved though stale');
  } catch (e) {
    t.equal((e as Any).details?.reason, 'REVALUATION_STALE', 'not approved');
  }
  await approvedEarlier(approve);
  const out = await run('submit_batch', { batchId: req.batch.id });
  t.deepEqual(
    [
      out.posted,
      out.stoppedAt?.name,
      out.stoppedAt?.code,
      out.stoppedAt?.details?.fxCode,
      out.stoppedAt?.details?.coreCode,
    ],
    [
      0,
      stale.journalEntry.name,
      'BUSINESS_RULE_VIOLATION',
      'REVALUATION_STALE',
      'REVALUATION_STALE',
    ],
    'refused as stale at submit, with its code'
  );
  t.ok(
    /no longer matches the books/.test(out.stoppedAt?.error),
    out.stoppedAt?.error
  );
  const raw = (
    await fyo.db.getAllRaw('JournalEntry', {
      fields: ['submitted'],
      filters: { name: stale.journalEntry.name },
    })
  )[0];
  t.notOk(raw.submitted, 'the stale draft stays a draft');

  // Drafted again, as the tool's description says, it posts.
  const fresh = await run('create_draft_revaluation', {
    date: '2026-12-31',
    rates,
  });
  t.notEqual(fresh.journalEntry.name, stale.journalEntry.name, 'a new draft');
  await post(fresh.journalEntry.name);
  t.deepEqual(
    await foreign('1122-01'),
    [1000, 25600000],
    'USD restated at 25600'
  );
  t.equal(await net('4131'), 0, '4131 ends at 0');
});

closeTestFyo(fyo, __filename);
