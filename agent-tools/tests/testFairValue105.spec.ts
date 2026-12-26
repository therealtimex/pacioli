/**
 * Pacioli (#105 piece 105-3b, task f105; plan-105 §3; words
 * team/task/f105/words-105-3b.md): draft_fair_value_adjustment, a private
 * foundation's investments brought to the month's recorded value.
 *
 * - A rise drafts Dr 1490 / Cr 4950 dated the month's end; a fall Dr 4950 /
 *   Cr 1490; nothing reaches the ledger until it's approved and posted.
 * - Nothing to adjust, and a month not valued (whole, or one account), are
 *   answers that draft nothing.
 * - Refused, nothing saved: not a month end, a month not ended, not a
 *   foundation that day, one already waiting, a later month adjusted.
 * - Part IV: the excise tax's capital gain (4941, proceeds less cost) and
 *   net investment income are the same with the adjustments posted.
 * Synthetic companies and figures only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { toAgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-fair-value-105-0123456789';
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
};
const who = { agentId: 'fv-agent', reason: 'synthetic' };
const opened: Fyo[] = [];
let seq = 0;
let key = 0;
const NOTE = 'Posts nothing: request_approval, then submit_document.';
const UNREALIZED = 'on 4950 - Unrealized gains and losses on investments.';
const TAX =
  "The excise tax doesn't change: it counts a gain only when an investment is sold, as proceeds less cost (4941 - Realized gains and losses on investments).";

async function company(organizationType = 'private-foundation', year = '2026') {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Fair Value Sample ${++seq} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: `${year}-01-01`,
    fiscalYearEnd: `${year}-12-31`,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const approvals = (fyo: Fyo, body: Record<string, unknown>, extra = {}) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      query: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      body: { ...owner, ...body },
      ...extra,
    } as Any,
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const tools = (fyo: Fyo) => {
  const run = async (tool: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `f105-${tool}-${++key}`,
        ...who,
        ...input,
      })
    ).result as Any;
  const ask = async (name: string) =>
    (
      await run('request_approval', {
        schemaName: ModelNameEnum.JournalEntry,
        name,
      })
    ).approval.id as string;
  const approve = async (id: string) => {
    const out = await approvals(
      fyo,
      { decision: 'approve', reason: 'synthetic' },
      { id, action: 'decide' }
    );
    if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  };
  const submit = (name: string) =>
    run('submit_document', { schemaName: ModelNameEnum.JournalEntry, name });
  const post = async (name: string) => {
    await approve(await ask(name));
    return submit(name);
  };
  const value = async (account: string, asOf: string, fairValue: string) => {
    const out = await approvals(
      fyo,
      {
        investmentValuation: {
          account,
          asOf,
          fairValue,
          source: `Custodian statement ${asOf} (synthetic)`,
        },
        reason: 'custodian statement (synthetic)',
      },
      { action: 'settings' }
    );
    if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  };
  const adjust = (asOf: string) => run('draft_fair_value_adjustment', { asOf });
  return { run, ask, approve, submit, post, value, adjust };
};

async function names(fyo: Fyo) {
  const m = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) m.set(String(r.accountNumber), String(r.name));
  return m;
}

/** A posted entry, drafted and approved like any other. */
async function book(fyo: Fyo, date: string, rows: [string, number, number][]) {
  const n = await names(fyo);
  const { run, post } = tools(fyo);
  const drafted = await run('create_draft_journal_entry', {
    date,
    entryType: 'Journal Entry',
    lines: rows.map(([a, debit, credit]) => ({
      account: n.get(a),
      ...(debit ? { debit: String(debit) } : {}),
      ...(credit ? { credit: String(credit) } : {}),
    })),
  });
  await post(drafted.name);
  return drafted.name as string;
}

/** The entry's lines as "number debit credit", debits first. */
async function lines(fyo: Fyo, je: string) {
  const back = new Map([...(await names(fyo))].map(([k, v]) => [v, k]));
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['account', 'debit', 'credit'],
    filters: { parent: je },
  })) as Any[];
  return rows
    .map(
      (r) =>
        `${back.get(String(r.account))} ${
          fyo.pesa(String(r.debit ?? 0)).float
        } ${fyo.pesa(String(r.credit ?? 0)).float}`
    )
    .sort((a, b) => (a.endsWith(' 0') ? -1 : 1) - (b.endsWith(' 0') ? -1 : 1));
}

async function head(fyo: Fyo, je: string) {
  const [h] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['date', 'submitted'],
    filters: { name: je },
  })) as Any[];
  return {
    date:
      h.date instanceof Date
        ? h.date.toISOString().slice(0, 10)
        : String(h.date).slice(0, 10),
    submitted: !!h.submitted,
  };
}

async function ledgerOn(fyo: Fyo, number: string) {
  const n = await names(fyo);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { account: n.get(number)!, reverted: false },
  })) as Any[];
  return rows.reduce(
    (x, r) =>
      x +
      fyo.pesa(String(r.debit ?? 0)).float -
      fyo.pesa(String(r.credit ?? 0)).float,
    0
  );
}

async function refusal(p: Promise<unknown>): Promise<[string, string] | null> {
  try {
    await p;
    return null;
  } catch (e) {
    const x = toAgentToolError(e);
    return [String(x.details?.reason ?? x.code), x.message];
  }
}

const count = async (fyo: Fyo) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name'],
    })) as Any[]
  ).length;

async function remark(fyo: Fyo, je: string) {
  const [h] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['userRemark'],
    filters: { name: je },
  })) as Any[];
  return String(h.userRemark ?? '');
}

async function custodian(fyo: Fyo, number: string, name: string) {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: `${number} - ${name} (synthetic)`,
      accountNumber: number,
      parentAccount: '1400 - Investments',
      rootType: 'Asset',
      isGroup: false,
    })
    .sync();
  return `${number} - ${name} (synthetic)`;
}

test('a rise drafts Dr 1490 / Cr 4950 at the month end, posted only through approval; then nothing to adjust', async (t) => {
  const fyo = await company();
  const { run, ask, approve, submit, value, adjust } = tools(fyo);
  const n = await names(fyo);
  await book(fyo, '2026-01-05', [
    ['1410', 400000, 0],
    ['1010', 0, 400000],
  ]);
  await value(n.get('1410')!, '2026-01-31', '412000');
  const a = await adjust('2026-01-31');
  t.equal(a.journalEntry, a.name, 'drafted: journalEntry names it');
  t.deepEqual(
    await lines(fyo, a.name),
    ['1490 12000 0', '4950 0 12000'],
    'Dr 1490 12,000 / Cr 4950 12,000'
  );
  t.deepEqual(
    await head(fyo, a.name),
    { date: '2026-01-31', submitted: false },
    "dated the month's end, a draft"
  );
  t.equal(
    a.words,
    `Drafted: the fair value adjustment for 2026-01-31 (${
      a.name
    }). The value recorded for that day is 412,000.00 and the books hold the investments at cost, 400,000.00, so 12,000.00 goes to ${n.get(
      '1490'
    )} as an unrealized gain, ${UNREALIZED} ${TAX}`,
    'the drafted words, 1490 at 0: "at cost"'
  );
  t.equal(a.note, NOTE, 'the note, on a drafted answer');
  t.equal(
    await remark(fyo, a.name),
    'Fair value adjustment for 2026-01-31: the investments brought to the value recorded, 412,000.00.',
    "the entry's own remark"
  );
  t.deepEqual(
    {
      recorded: a.adjustment.recorded,
      books: a.adjustment.books,
      atCost: a.adjustment.atCost,
      adjusted: a.adjustment.adjusted,
      difference: a.adjustment.difference,
    },
    {
      recorded: '412000.00',
      books: '400000.00',
      atCost: '400000.00',
      adjusted: '0.00',
      difference: '12000.00',
    },
    'adjustment figures'
  );
  t.equal(
    await ledgerOn(fyo, '1490'),
    0,
    'nothing in the ledger before approval'
  );

  t.deepEqual(
    await refusal(adjust('2026-01-31')),
    [
      'FAIR_VALUE_ADJUSTMENT_WAITING',
      `A fair value adjustment for 2026-01-31 is already drafted (${a.name}) and isn't posted. Ask for its approval, or discard it, before drafting another. Nothing was saved.`,
    ],
    'a second while one is drafted is refused'
  );
  const id = await ask(a.name);
  t.deepEqual(
    await refusal(adjust('2026-01-31')),
    [
      'FAIR_VALUE_ADJUSTMENT_WAITING',
      `A fair value adjustment for 2026-01-31 (${a.name}) is waiting for approval (${id}). Draft another once it's posted. Nothing was saved.`,
    ],
    'waiting for approval'
  );
  await approve(id);
  t.deepEqual(
    await refusal(adjust('2026-01-31')),
    [
      'FAIR_VALUE_ADJUSTMENT_WAITING',
      `A fair value adjustment for 2026-01-31 (${a.name}) is approved (${id}) but not posted. Submit it before drafting another. Nothing was saved.`,
    ],
    'approved, not posted'
  );
  t.equal(await ledgerOn(fyo, '1490'), 0, 'still nothing in the ledger');

  // Issue 383: a later rejection takes the approval back, so nothing here
  // says "submit it" any more.
  const other = await run('create_draft_journal_entry', {
    date: '2026-01-31',
    entryType: 'Journal Entry',
    lines: [
      { account: n.get('1490'), debit: '1' },
      { account: n.get('4950'), credit: '1' },
    ],
  });
  await new Promise((done) => setTimeout(done, 5));
  const { batch } = await run('request_batch_approval', {
    documents: [a.name, other.name].map((name) => ({
      schemaName: ModelNameEnum.JournalEntry,
      name,
    })),
  });
  await decideBatch(
    fyo,
    batch.id,
    {
      decision: 'reject',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'synthetic',
    },
    APPROVER_TOKEN
  );
  t.deepEqual(
    await refusal(adjust('2026-01-31')),
    [
      'FAIR_VALUE_ADJUSTMENT_WAITING',
      `A fair value adjustment for 2026-01-31 is already drafted (${a.name}) and isn't posted. Ask for its approval, or discard it, before drafting another. Nothing was saved.`,
    ],
    'approved, and rejected later'
  );
  await run('discard_draft', {
    schemaName: ModelNameEnum.JournalEntry,
    name: other.name,
  });
  await approve(await ask(a.name));
  await submit(a.name);
  t.equal(await ledgerOn(fyo, '1490'), 12000, '1490 holds 12,000 once posted');
  t.equal(await ledgerOn(fyo, '4950'), -12000, '4950 credited 12,000');

  const before = await count(fyo);
  const again = await adjust('2026-01-31');
  t.equal(again.journalEntry, null, 'nothing drafted: journalEntry null');
  t.equal(
    again.words,
    'Nothing to adjust for January 2026: the books already hold the investments at 412,000.00, the value recorded for 2026-01-31. Nothing was drafted.',
    'nothing to adjust, in words'
  );
  t.equal(again.note, undefined, 'no note on an answer that drafts nothing');
  t.equal(await count(fyo), before, 'no entry made');
  t.end();
});

test('a fall drafts Dr 4950 / Cr 1490; the book figure split; a later month adjusted refuses an earlier one; Part IV is unchanged', async (t) => {
  const fyo = await company();
  const { post, value, adjust } = tools(fyo);
  const n = await names(fyo);
  await book(fyo, '2026-01-05', [
    ['1410', 400000, 0],
    ['1010', 0, 400000],
  ]);
  await book(fyo, '2026-02-10', [
    ['1410', 2000, 0],
    ['4911', 0, 2000],
  ]);
  const excise = async () => {
    const x = (
      await invokeAgentTool(fyo, 'get_form_990pf_excise_tax', {
        fiscalYear: '2026',
      })
    ).result as Any;
    return {
      investmentIncome: x.investmentIncome,
      capitalGain: x.capitalGain,
      investmentExpenses: x.investmentExpenses,
      netInvestmentIncome: x.netInvestmentIncome,
      tax: x.tax,
      unmapped: x.unmapped,
    };
  };

  const unadjusted = await excise();
  await value(n.get('1410')!, '2026-01-31', '420000');
  await post((await adjust('2026-01-31')).name); // +20,000
  await value(n.get('1410')!, '2026-02-28', '410000');
  const feb = await adjust('2026-02-28');
  t.deepEqual(
    await lines(fyo, feb.name),
    ['4950 12000 0', '1490 0 12000'],
    'books 422,000 (402,000 at cost + 20,000), value 410,000: Dr 4950 / Cr 1490 12,000'
  );
  t.equal(
    feb.words,
    `Drafted: the fair value adjustment for 2026-02-28 (${
      feb.name
    }). The value recorded for that day is 410,000.00 and the books hold the investments at 422,000.00 (402,000.00 at cost and 20,000.00 from earlier adjustments), so 12,000.00 comes off ${n.get(
      '1490'
    )} as an unrealized loss, ${UNREALIZED} ${TAX}`,
    'the fall, in words, 1490 above 0: split'
  );
  t.equal(feb.adjustment.difference, '-12000.00', 'difference below 0');
  await post(feb.name);

  t.deepEqual(
    await refusal(adjust('2026-01-31')),
    [
      'FAIR_VALUE_LATER_ADJUSTED',
      `The investments were already adjusted to the value recorded for 2026-02-28 (${feb.name}). Adjusting an earlier month now would put 2026-02-28 off that value. Adjust 2026-02-28 or a later month instead. Nothing was saved.`,
    ],
    'an earlier month after a later one is refused'
  );

  // Sell half at cost 201,000 for 215,000: a gain of 14,000, proceeds less
  // cost, whatever 1490 holds.
  const pre = await excise();
  t.deepEqual(pre, unadjusted, 'Part IV: the same after January and February');
  await book(fyo, '2026-03-12', [
    ['1010', 215000, 0],
    ['1410', 0, 201000],
    ['4941', 0, 14000],
  ]);
  const withSale = await excise();
  t.equal(
    withSale.capitalGain.counted,
    '14000.00',
    'capital gain is proceeds less cost'
  );
  await value(n.get('1410')!, '2026-03-31', '200000');
  const mar = await adjust('2026-03-31');
  // Books: 201,000 at cost + 8,000 adjusted = 209,000; value 200,000.
  t.deepEqual(
    await lines(fyo, mar.name),
    ['4950 9000 0', '1490 0 9000'],
    'March: Dr 4950 / Cr 1490 9,000'
  );
  await post(mar.name);
  t.deepEqual(
    await excise(),
    withSale,
    'Part IV and the tax: the same with the adjustments posted'
  );
  t.notDeepEqual(pre, withSale, '(the sale itself does change it)');
  t.equal(await ledgerOn(fyo, '4941'), -14000, '4941 untouched by adjustments');

  // 1490 is now -1,000: April's words say "less".
  await value(n.get('1410')!, '2026-04-30', '210000');
  const apr = await adjust('2026-04-30');
  t.equal(
    apr.words,
    `Drafted: the fair value adjustment for 2026-04-30 (${
      apr.name
    }). The value recorded for that day is 210,000.00 and the books hold the investments at 200,000.00 (201,000.00 at cost, less 1,000.00 from earlier adjustments), so 10,000.00 goes to ${n.get(
      '1490'
    )} as an unrealized gain, ${UNREALIZED} ${TAX}`,
    'the rise, in words, 1490 below 0: "less"'
  );
  t.end();
});

test('a month not valued, or the books not caught up, drafts nothing, in words', async (t) => {
  const fyo = await company();
  const { run, value, adjust } = tools(fyo);
  const b = await custodian(fyo, '1420', 'Custodian B');
  const c = await custodian(fyo, '1430', 'Custodian C');
  const d = await custodian(fyo, '1440', 'Custodian D');
  const n = await names(fyo);
  const a = n.get('1410')!;
  await book(fyo, '2026-01-05', [
    ['1410', 300000, 0],
    ['1420', 100000, 0],
    ['1430', 50000, 0],
    ['1010', 0, 450000],
  ]);
  const before = await count(fyo);
  const none = await adjust('2026-03-31');
  t.equal(none.journalEntry, null, 'whole month: nothing drafted');
  t.equal(
    none.words,
    `No value recorded for March 2026, so there's nothing to adjust to. The owner records the values for 2026-03-31 first, from the custodians' statements: ${a}, ${b} and ${c} held investments that month. Nothing was drafted.`,
    'whole month, in words, naming the accounts'
  );
  await value(a, '2026-03-31', '310000');
  await value(c, '2026-03-31', '50000');
  const one = await adjust('2026-03-31');
  t.deepEqual(one.adjustment.missing, [b], 'missing names it');
  t.equal(
    one.words,
    `March 2026: no value recorded for ${b}, which held investments that month, so the month can't be adjusted yet. The owner records its value for 2026-03-31 first. Nothing was drafted.`,
    'one account, in words'
  );
  // Two missing.
  await value(a, '2026-02-28', '300000');
  const feb = await adjust('2026-02-28');
  t.equal(
    feb.words,
    `February 2026: no value recorded for ${b} and ${c}, which each held investments that month, so the month can't be adjusted yet. The owner records their values for 2026-02-28 first. Nothing was drafted.`,
    'two accounts, in words'
  );

  // A value for an account with no balance that day.
  await value(b, '2026-03-31', '100000');
  await value(d, '2026-03-31', '25000');
  const noBal = await adjust('2026-03-31');
  t.deepEqual(noBal.adjustment.noBalance, [d], 'noBalance names it');
  t.equal(
    noBal.words,
    `March 2026: ${d} has 25,000.00 recorded for 2026-03-31 but no balance in the books that day, so adjusting now would count all of it as a gain. Post its purchase first, or, if the statement shows nothing held, the owner records 0.00 for it. Nothing was drafted.`,
    'a value with no balance, in words'
  );
  await value(d, '2026-03-31', '0');

  // An entry on an investment account not posted yet.
  const draft = await run('create_draft_journal_entry', {
    date: '2026-03-28',
    entryType: 'Journal Entry',
    lines: [
      { account: a, debit: '1000' },
      { account: n.get('4911'), credit: '1000' },
    ],
  });
  const unposted = await adjust('2026-03-31');
  t.deepEqual(unposted.adjustment.unposted, [draft.name], 'unposted names it');
  t.equal(
    unposted.words,
    `${draft.name}, dated 2026-03-28, touches ${a} and isn't posted yet, so the books may not match the custodian's statement for 2026-03-31. Post it, or discard it, first. Nothing was drafted.`,
    'an unposted entry, in words'
  );
  const after = await run('create_draft_journal_entry', {
    date: '2026-04-02',
    entryType: 'Journal Entry',
    lines: [
      { account: b, debit: '500' },
      { account: n.get('4911'), credit: '500' },
    ],
  });
  t.deepEqual(
    (await adjust('2026-03-31')).adjustment.unposted,
    [draft.name],
    'a draft dated after asOf is not counted'
  );
  // verdict-v1 S4-1: a hand-made draft on 1490 alone (no 4950) counts too.
  const only1490 = await run('create_draft_journal_entry', {
    date: '2026-03-20',
    entryType: 'Journal Entry',
    lines: [
      { account: n.get('1490'), debit: '700' },
      { account: n.get('1010'), credit: '700' },
    ],
  });
  t.deepEqual(
    (await adjust('2026-03-31')).adjustment.unposted,
    [only1490.name, draft.name],
    'a draft on 1490 alone is unposted too'
  );
  t.equal(
    await count(fyo),
    before + 3,
    'no adjustment entry made (only the three drafts)'
  );
  t.ok(after.name, '(the later draft)');
  t.end();
});

test('refused, nothing saved: not a month end, not ended, before the books, not a foundation, a closed year', async (t) => {
  const fyo = await company();
  const { adjust } = tools(fyo);
  const before = await count(fyo);
  t.deepEqual(
    await refusal(adjust('2026-03-15')),
    [
      'FAIR_VALUE_NOT_MONTH_END',
      "An adjustment is made for a month's last day: 2026-03-31, not 2026-03-15. Nothing was saved.",
    ],
    'not a month end'
  );
  t.deepEqual(
    await refusal(adjust('2099-01-31')),
    [
      'FAIR_VALUE_MONTH_NOT_ENDED',
      "January 2099 hasn't ended yet, so it can't be adjusted. Adjust it on or after 2099-01-31. Nothing was saved.",
    ],
    'a month not ended'
  );
  t.deepEqual(
    await refusal(adjust('2025-06-30')),
    [
      'FAIR_VALUE_BEFORE_BOOKS',
      "2025-06-30 is before this company's books start (the fiscal year from 2026-01-01), so there's nothing to adjust. Nothing was saved.",
    ],
    'before the books start'
  );
  t.equal(await count(fyo), before, 'nothing saved');

  const charity = await company('nonprofit');
  t.deepEqual(
    await refusal(tools(charity).adjust('2026-01-31')),
    [
      'FAIR_VALUE_NOT_A_FOUNDATION',
      "On 2026-01-31 this company is a nonprofit, not a private foundation, so its investments aren't adjusted to fair value here. Nothing was saved.",
    ],
    'not a foundation that day'
  );
  t.end();
});

test('a closed year is refused', async (t) => {
  const fyo = await company('private-foundation', '2025');
  const { run, value, adjust } = tools(fyo);
  const n = await names(fyo);
  await book(fyo, '2025-03-01', [
    ['1410', 1000, 0],
    ['4911', 0, 1000],
  ]);
  await value(n.get('1410')!, '2025-06-30', '1200');
  const closing = await run('create_draft_closing_entries', {
    toDate: '2025-12-31',
  });
  const drafts: string[] = (closing.drafts ?? closing.entries ?? []).map(
    (d: Any) => String(d.name ?? d)
  );
  t.ok(drafts.length, `closing drafted: ${JSON.stringify(drafts)}`);
  for (const d of drafts) await tools(fyo).post(d);
  const r = await refusal(adjust('2025-06-30'));
  t.deepEqual(
    r,
    [
      'FAIR_VALUE_YEAR_CLOSED',
      `2025 is closed (its closing entry ${drafts[0]} is posted), so 2025-06-30 can't be adjusted now. Nothing was saved.`,
    ],
    'a closed year'
  );
  t.end();
});

test('cleanup', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
