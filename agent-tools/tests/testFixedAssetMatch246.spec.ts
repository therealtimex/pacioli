/**
 * Task fa2 (#246 round 2): a person's match of a posted entry naming no
 * asset to fixed assets, on synthetic Vietnamese companies (TT133, VND).
 * All names and figures are made up (shared rule 9).
 *
 * - A: one asset. A hand-booked March is proposed (exact) and counts
 *   nowhere until a person confirms; confirmed, it counts in booked,
 *   accumulated, the register, S09 and the next draft; taken back, the
 *   account is unreconciled again; cancelled, the match lapses; the row is
 *   insert-only; every input refusal.
 * - B: three assets on 2141: split, ambiguous, duplicate month with and
 *   without the acknowledgement, a reversal and an over-reversal, the
 *   draft-pending race both ways, the cap.
 * - C: openings: a mixed opening matched to the asset really live then
 *   (reconciled) and the same match when the opening held it
 *   (contradicted: never green); the Opening Entry that starts the books
 *   isn't matchable.
 * - E (core reading 1): a pending disposal draft with no catch-up line
 *   refuses a match, a reversal and a take-back (B1); a take-back after a
 *   posted disposal (S3-1) or below a matched reversal (S3-2) is refused.
 * - D: lapses: changed content, an asset's account or opening moved, an
 *   entry after a posted disposal; a valid pre-disposal match through a
 *   drafted disposal; an asset disposed before is ineligible; a
 *   hand-booked disposal isn't matchable.
 */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { assetLapse } from 'models/fixedAssets/matches';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { decideFixedAssetMatch } from '../fixedAssetMatches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setPeriodLock } from 'models/closing/periodLock';
import { DatabaseManager } from 'backend/database/manager';

/** The knex instance under fyo.db (as testOwnGoods218 does). */
async function knexOf(fyo: Fyo): Promise<Any> {
  const proto = DatabaseManager.prototype as Any;
  const call = proto.call;
  let manager: Any;
  proto.call = function (this: Any, ...args: Any[]) {
    manager = this;
    return (call as Any).apply(this, args);
  };
  try {
    await fyo.db.exists('Party', 'none');
  } finally {
    proto.call = call;
  }
  return manager.db.knex;
}

const APPROVER_TOKEN = 'test-approver-token-fa2-match-246-0123';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const OWNER = { approverId: 'Lan Chủ', approverKind: 'human' as const, credential: 'owner' };
const NOTE = 'bảng tính khấu hao 2026, dòng 14';

async function company(fyo: Fyo, prefix: string) {
  let seq = 0;
  const who = { agentId: 'fa2-agent', reason: 'fixed asset match test' };
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, { idempotencyKey: `${prefix}-key-${++seq}`, ...who, ...input });
  const approve = async (name: string, action?: 'cancel') => {
    const req = await write('request_approval', {
      schemaName: 'JournalEntry',
      name,
      ...(action ? { action } : {}),
    });
    await decideApproval(
      fyo,
      req.approval.id,
      { decision: 'approve', approverId: 'human-1', approverKind: 'human', reason: 'checked' },
      APPROVER_TOKEN
    );
  };
  const post = async (name: string) => {
    await approve(name);
    return write('submit_document', { schemaName: 'JournalEntry', name });
  };
  const cancel = async (name: string) => {
    await approve(name, 'cancel');
    return write('cancel_document', { schemaName: 'JournalEntry', name });
  };
  const je = async (date: string, lines: Any[], extra: Any = {}) => {
    const d = await write('create_draft_journal_entry', { date, lines, ...extra });
    await post(d.name);
    return d.name as string;
  };
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: `Công ty Thử ${prefix}`,
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    }),
    fyo
  );
  const code = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', { fields: ['name', 'accountNumber'] })) as Any[])
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  const bank = await createSubAccount(fyo, { parent: '1121', code: '1121-07', name: `NH thử ${prefix}` });
  code.set('1121-07', bank.name);
  const acc = (c: string) => code.get(c)!;
  const register = (asOf: string) => read('get_fixed_asset_register', { asOf });
  const accRow = async (asOf: string, account = '2141') =>
    (await register(asOf)).ledger.accumulatedDepreciationAccounts.find((r: Any) => r.account === acc(account));
  const line = async (asOf: string, asset: string) =>
    (await register(asOf)).assets.find((l: Any) => l.asset === asset);
  const candidates = async (asOf: string, account = '2141') =>
    (await read('get_fixed_asset_match_candidates', { asOf })).accounts.find(
      (a: Any) => a.account === acc(account)
    );
  const entryOf = async (asOf: string, entry: string, account = '2141') =>
    (await candidates(asOf, account))?.entries.find((e: Any) => e.entry === entry);
  /** Match as a person would: read the entry, send back what was read. */
  const match = async (
    asOf: string,
    entry: string,
    allocations: { asset: string; amount: string }[],
    more: Any = {}
  ) => {
    const e = await entryOf(asOf, entry, more.accountCode ?? '2141');
    if (!e) throw new Error(`${entry} is not listed`);
    return decideFixedAssetMatch(fyo, {
      ...OWNER,
      answer: 'matched',
      entry,
      account: acc(more.accountCode ?? '2141'),
      fingerprint: e.content.fingerprint,
      entryAmount: e.remaining,
      allocations,
      note: NOTE,
      ...more.input,
    });
  };
  /** The entry's last match on an account, as a person read it (task fa6). */
  const lastMatch = async (entry: string, account = acc('2141')) =>
    (
      (await fyo.db.getAllRaw('FixedAssetMatch', {
        fields: ['name'],
        filters: { entry, account, action: 'matched' },
        orderBy: 'name',
        order: 'desc',
      })) as Any[]
    )[0]?.name as string;
  const unmatch = async (entry: string, more: Any = {}) =>
    decideFixedAssetMatch(fyo, {
      ...OWNER,
      answer: 'unmatched',
      entry,
      account: acc('2141'),
      match: await lastMatch(entry, more.account),
      note: 'khớp nhầm tài sản, hủy đối chiếu',
      ...more,
    });
  const refused = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (err) {
      if (err instanceof AgentToolError) return err as Any;
      throw err;
    }
    throw new Error('not refused');
  };
  const rows = async () =>
    ((await fyo.db.getAllRaw('FixedAssetMatch', { fields: ['name'] })) as Any[]).length;
  /** Every row a decision could write: the matches and the approver actions. */
  const written = async () => [
    await rows(),
    ((await fyo.db.getAllRaw('ApproverAction', { fields: ['name'] })) as Any[]).length,
  ];
  return {
    read, write, approve, post, cancel, je, acc, register, accRow, line, candidates, entryOf,
    match, unmatch, lastMatch, refused, rows, written,
  };
}

const dep = (amount: string, reverse = false) => [
  { account: '6422', [reverse ? 'credit' : 'debit']: amount },
  { account: '2141', [reverse ? 'debit' : 'credit']: amount },
];

const asset = (code: string, more: Any = {}) => ({
  code,
  name: `Máy ${code}`,
  inServiceDate: '2026-03-01',
  cost: '120000000',
  usefulLifeMonths: 60,
  assetAccount: '2111',
  accumulatedDepreciationAccount: '2141',
  depreciationExpenseAccount: '6422',
  ...more,
});

/* ================================================================== */
/* A: one asset                                                        */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof company>>;
  let march = '';

  test('A: setup; March booked by hand naming no asset', async () => {
    c = await company(fyo, 'fa2a');
    await c.je('2026-01-02', [{ account: '1121-07', debit: '500000000' }, { account: '4111', credit: '500000000' }]);
    await c.je('2026-03-01', [{ account: '2111', debit: '120000000' }, { account: '1121-07', credit: '120000000' }]);
    await c.write('create_fixed_asset', asset('TS-A'));
    march = await c.je('2026-03-31', dep('2000000'), { userRemark: 'Khấu hao tháng 3' });
  });

  test('A: no match rows: the register reads as before, with empty match fields', async (t) => {
    const r = await c.accRow('2026-03-31');
    t.deepEqual(
      [r.state, r.ledger, r.register, r.unlinked.map((e: Any) => [e.name, e.amount])],
      ['unreconciled', '2000000.00', '0.00', [[march, '2000000.00']]],
      'unreconciled, the March entry listed (fa1)'
    );
    t.deepEqual([r.matched, r.matchedTotal, r.lapsed], [[], '0.00', []], 'additive fields empty');
    const l = await c.line('2026-03-31', 'TS-A');
    t.deepEqual(
      [l.accumulatedDepreciation, l.accumulatedBy, l.matches, l.lapsedMatches],
      ['0.00', { opening: '0.00', linked: '0.00', matched: '0.00' }, [], []],
      'the line: nothing matched'
    );
  });

  test('A: the candidate is proposed (exact); the proposal alone changes nothing', async (t) => {
    const e = await c.entryOf('2026-03-31', march);
    t.deepEqual(
      [e.fit, e.proposal, e.matchable, e.kind, e.remaining],
      ['exact', [{ asset: 'TS-A', amount: '2000000.00' }], true, 'depreciation', '2000000.00'],
      "TS-A's March schedule fits exactly"
    );
    t.deepEqual(
      e.content.lines.map((l: Any) => [l.account, l.debit, l.credit]),
      [[c.acc('6422'), '2000000.00', '0.00'], [c.acc('2141'), '0.00', '2000000.00']],
      'the lines as posted'
    );
    t.equal(e.content.userRemark, 'Khấu hao tháng 3', 'with its remark');
    t.equal(e.eligible[0].scheduleMonth, '2000000.00', 'its schedule for March');
    const r = await c.accRow('2026-03-31');
    t.deepEqual([r.state, r.register, await c.rows()], ['unreconciled', '0.00', 0], 'still unreconciled, nothing stored');
    const d = await c.write('create_draft_depreciation', { month: '2026-03' });
    t.deepEqual(
      [d.lines.map((l: Any) => [l.asset, l.amount]), d.fixedAssetWarnings?.map((w: Any) => w.code)],
      [[['TS-A', '2000000.00']], ['UNLINKED_DEPRECIATION']],
      'the March draft still books it again and warns (unconfirmed)'
    );
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: d.journalEntry.name });
  });

  test('A: confirmed by a person, it counts everywhere', async (t) => {
    const out: Any = await c.match('2026-03-31', march, [{ asset: 'TS-A', amount: '2000000' }]);
    t.deepEqual(
      [out.match.action, out.match.allocations, out.match.entryAmount, out.match.decidedBy, out.match.credential, out.match.inClosedPeriod],
      ['matched', [{ asset: 'TS-A', amount: '2000000.00' }], '2000000.00', 'Lan Chủ', 'owner', false],
      'recorded: exact money strings, in the owner key’s name'
    );
    t.deepEqual(out.consequence.assets, [{ asset: 'TS-A', amount: '2000000.00', bookedBefore: '0.00', bookedAfter: '2000000.00' }], 'the consequence');
    const r = await c.accRow('2026-03-31');
    t.deepEqual(
      [r.state, r.register, r.unlinked, r.matchedTotal, r.matched.map((m: Any) => [m.entry, m.amount])],
      ['reconciled', '2000000.00', [], '2000000.00', [[march, '2000000.00']]],
      'reconciled: the register holds it, owner-matched'
    );
    const l = await c.line('2026-03-31', 'TS-A');
    t.deepEqual(
      [l.accumulatedDepreciation, l.accumulatedBy, l.matches.map((m: Any) => [m.entry, m.amount])],
      ['2000000.00', { opening: '0.00', linked: '0.00', matched: '2000000.00' }, [[march, '2000000.00']]],
      'the line: 2,000,000 owner-matched'
    );
    t.deepEqual(await c.accRow('2026-03-30').then((x: Any) => [x.register, x.matched]), ['0.00', []], 'not before its date');
    const book = await c.read('get_accounting_book', { book: 'VN-S09-DNN', fromDate: '2026-01-01', toDate: '2026-03-31' });
    const check = book.checks.find((x: Any) => x.id === 'register-equals-ledger');
    t.deepEqual(
      [check.ties, check.differences, check.reconciliation.find((x: Any) => x.account === c.acc('2141')).matchedTotal],
      [true, [], '2000000.00'],
      'S09 ties, the match shown'
    );
    const d = await c.write('create_draft_depreciation', { month: '2026-03' });
    t.deepEqual([d.journalEntry, d.fixedAssetWarnings], [null, undefined], 'March is not drafted again, no warning');
    const april = await c.write('create_draft_depreciation', { month: '2026-04' });
    t.deepEqual(
      [april.lines.map((x: Any) => [x.asset, x.amount, x.bookedBefore]), april.fixedAssetWarnings],
      [[['TS-A', '2000000.00', '2000000.00']], undefined],
      'April: only April, no warning'
    );
    const back = await c.refused(c.unmatch(march));
    t.deepEqual([back.code, back.details.reason, back.details.drafts], ['BUSINESS_RULE_VIOLATION', 'DEPRECIATION_DRAFT_PENDING', [april.journalEntry.name]], 'no take back while the April draft is pending');
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: april.journalEntry.name });
  });

  test('A: the row is insert-only', async (t) => {
    const [row] = (await fyo.db.getAllRaw('FixedAssetMatch', { fields: ['name'] })) as Any[];
    const doc = await fyo.doc.getDoc('FixedAssetMatch', row.name);
    for (const op of [
      () => doc.setAndSync({ note: 'đổi ghi chú xem sao' }),
      () => doc.delete(),
    ]) {
      try {
        await op();
        t.fail('written');
      } catch (e) {
        t.equal((e as Any).code, 'CONTROL_RECORD_IMMUTABLE', 'refused');
      }
    }
  });

  test('A: a matched entry is no longer listed as naming no asset', async (t) => {
    t.equal(await c.entryOf('2026-03-31', march), undefined, 'not listed');
  });

  test('A: taken back, the account is unreconciled again; history kept', async (t) => {
    const out: Any = await c.unmatch(march);
    t.deepEqual([out.match.action, out.lapsed], ['unmatched', false], 'taken back');
    const r = await c.accRow('2026-03-31');
    t.deepEqual([r.state, r.register, r.unlinked.map((x: Any) => x.name), r.matched], ['unreconciled', '0.00', [march], []], 'unreconciled');
    const cands = await c.candidates('2026-03-31');
    t.deepEqual(cands.history.map((h: Any) => h.action), ['matched', 'unmatched'], 'both decisions kept');
    const none = await c.refused(c.unmatch(march));
    t.equal(none.details.reason, 'NOTHING_TO_UNDO', 'nothing to take back now');
  });

  test('A: input refusals', async (t) => {
    const before = await c.rows();
    const e = await c.entryOf('2026-03-31', march);
    const base = { ...OWNER, answer: 'matched' as const, entry: march, account: c.acc('2141'), fingerprint: e.content.fingerprint, entryAmount: e.remaining, note: NOTE };
    const cases: [string, Any, string][] = [
      ['a Delegate', { approverKind: 'delegate', allocations: [{ asset: 'TS-A', amount: '2000000' }] }, 'NEEDS_PERSON'],
      ['a short note', { note: 'ok', allocations: [{ asset: 'TS-A', amount: '2000000' }] }, 'NOTE_TOO_SHORT'],
      ['a stale fingerprint', { fingerprint: 'f'.repeat(64), allocations: [{ asset: 'TS-A', amount: '2000000' }] }, 'ENTRY_CHANGED'],
      ['a different amount read', { entryAmount: '1999999', allocations: [{ asset: 'TS-A', amount: '1999999' }] }, 'ENTRY_CHANGED'],
      ['a fraction of a đồng', { allocations: [{ asset: 'TS-A', amount: '1999999.5' }] }, 'NOT_EXACT_MONEY'],
      ['zero', { allocations: [{ asset: 'TS-A', amount: '0' }] }, 'ZERO_AMOUNT'],
      ['the same asset twice', { allocations: [{ asset: 'TS-A', amount: '1000000' }, { asset: 'TS-A', amount: '1000000' }] }, 'DUPLICATE_ASSET'],
      ['a debit amount on a credit entry', { allocations: [{ asset: 'TS-A', amount: '-2000000' }] }, 'MIXED_SIGNS'],
      ['more than it holds', { allocations: [{ asset: 'TS-A', amount: '2000001' }] }, 'OVER_REMAINING'],
      ['no such asset', { allocations: [{ asset: 'TS-ZZ', amount: '2000000' }] }, 'NOT_FOUND'],
      ['an unknown acknowledgement', { acknowledge: ['WHATEVER'], allocations: [{ asset: 'TS-A', amount: '2000000' }] }, 'UNKNOWN_ACKNOWLEDGEMENT'],
      ['no allocation', { allocations: [] }, 'REQUIRED'],
    ];
    for (const [what, more, reason] of cases) {
      const err = await c.refused(decideFixedAssetMatch(fyo, { ...base, ...more }));
      t.equal(err.details.reason, reason, `${what}: ${reason}`);
    }
    t.equal(await c.rows(), before, 'nothing recorded');
  });

  test('A: cancelled after a match: the match lapses, counts nothing, listed until taken back', async (t) => {
    await c.match('2026-03-31', march, [{ asset: 'TS-A', amount: '2000000' }]);
    await c.cancel(march);
    const r = await c.accRow('2026-03-31');
    t.deepEqual(
      [r.state, r.ledger, r.register, r.matched, r.lapsed.map((l: Any) => [l.entry, l.reason, l.assets])],
      ['reconciled', '0.00', '0.00', [], [[march, 'cancelled', ['TS-A']]]],
      'gone from the ledger and the register alike; the lapsed match listed'
    );
    t.match(r.lapsed[0].words.en, /no longer counts: .* was cancelled/, 'with words');
    const l = await c.line('2026-03-31', 'TS-A');
    t.deepEqual([l.accumulatedBy.matched, l.lapsedMatches.map((m: Any) => m.reason)], ['0.00', ['cancelled']], 'the line lists it too');
    const d = await c.write('create_draft_depreciation', { month: '2026-03' });
    t.deepEqual(d.lines.map((x: Any) => [x.asset, x.amount]), [['TS-A', '2000000.00']], 'March is due again (the entry is gone)');
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: d.journalEntry.name });
    const out: Any = await c.unmatch(march);
    t.equal(out.lapsed, true, 'a lapsed match is taken back');
    t.deepEqual((await c.accRow('2026-03-31')).lapsed, [], 'no longer listed');
    const cands = await c.candidates('2026-03-31');
    t.deepEqual(cands.history.map((h: Any) => h.action), ['matched', 'unmatched', 'matched', 'unmatched'], 'history kept');
  });

  test('A: closed period: recorded and shown', async (t) => {
    const april = await c.je('2026-04-30', dep('2000000'));
    await setPeriodLock(fyo, { lockDate: '2026-04-30', approverId: 'Lan Chủ', approverKind: 'human', reason: 'khóa sổ tháng 4' });
    const out: Any = await c.match('2026-04-30', april, [{ asset: 'TS-A', amount: '2000000' }]);
    t.deepEqual([out.match.inClosedPeriod, out.consequence.inClosedPeriod], [true, true], 'inClosedPeriod true');
    const r = await c.accRow('2026-04-30');
    t.deepEqual(r.matched.map((m: Any) => [m.entry, m.inClosedPeriod]), [[april, true]], 'shown on the match');
    const actions = (await fyo.db.getAllRaw('ApproverAction', { fields: ['action', 'detail'], filters: { action: 'match_fixed_asset_entry' }, orderBy: 'name', order: 'asc' })) as Any[];
    t.equal(JSON.parse(actions[actions.length - 1].detail).inClosedPeriod, true, 'and in the audit detail');
  });

  test('A: close', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* B: three assets on 2141                                             */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof company>>;
  let march = '';
  let april = '';

  test('B: setup; TS-A and TS-B 2,000,000 a month, TS-C 1,000,000', async () => {
    c = await company(fyo, 'fa2b');
    await c.je('2026-01-02', [{ account: '1121-07', debit: '900000000' }, { account: '4111', credit: '900000000' }]);
    await c.je('2026-03-01', [{ account: '2111', debit: '300000000' }, { account: '1121-07', credit: '300000000' }]);
    await c.write('create_fixed_asset', asset('TS-A'));
    await c.write('create_fixed_asset', asset('TS-B'));
    await c.write('create_fixed_asset', asset('TS-C', { cost: '60000000' }));
    march = await c.je('2026-03-31', dep('5000000'));
  });

  test('B: one March entry for all three: split; a partial match leaves the rest', async (t) => {
    const e = await c.entryOf('2026-03-31', march);
    t.deepEqual(
      [e.fit, e.proposal],
      ['split', [{ asset: 'TS-A', amount: '2000000.00' }, { asset: 'TS-B', amount: '2000000.00' }, { asset: 'TS-C', amount: '1000000.00' }]],
      'split by each schedule'
    );
    await c.match('2026-03-31', march, [{ asset: 'TS-A', amount: '2000000' }, { asset: 'TS-B', amount: '2000000' }]);
    const r = await c.accRow('2026-03-31');
    t.deepEqual(
      [r.state, r.unlinked.map((x: Any) => [x.name, x.amount]), r.matchedTotal],
      ['unreconciled', [[march, '1000000.00']], '4000000.00'],
      'the 1,000,000 not matched stays naming no asset'
    );
    const again = await c.entryOf('2026-03-31', march);
    t.deepEqual([again.matchable, again.notMatchable], [false, 'MATCH_EXISTS'], 'listed, not matchable while matched');
    const exists = await c.refused(decideFixedAssetMatch(fyo, {
      ...OWNER, answer: 'matched', entry: march, account: c.acc('2141'), fingerprint: again.content.fingerprint,
      entryAmount: '5000000', allocations: [{ asset: 'TS-C', amount: '1000000' }], note: NOTE,
    }));
    t.equal(exists.details.reason, 'MATCH_EXISTS', 'a second match: take the first back');
    await c.unmatch(march);
    await c.match('2026-03-31', march, [{ asset: 'TS-A', amount: '2000000' }, { asset: 'TS-B', amount: '2000000' }, { asset: 'TS-C', amount: '1000000' }]);
    const after = await c.accRow('2026-03-31');
    t.deepEqual([after.state, after.unlinked], ['reconciled', []], 'the whole split: reconciled');
    const reg = await c.register('2026-03-31');
    t.deepEqual(
      reg.assets.map((l: Any) => [l.asset, l.accumulatedBy.matched]),
      [['TS-A', '2000000.00'], ['TS-B', '2000000.00'], ['TS-C', '1000000.00']],
      'each asset its part'
    );
  });

  test('B: April for one of two equal machines: ambiguous, nothing proposed or counted', async (t) => {
    april = await c.je('2026-04-30', dep('2000000'));
    const e = await c.entryOf('2026-04-30', april);
    t.deepEqual([e.fit, e.proposal, e.fitting], ['ambiguous', null, ['TS-A', 'TS-B']], 'two assets fit');
    const r = await c.accRow('2026-04-30');
    t.deepEqual([r.state, r.unlinked.map((x: Any) => x.name)], ['unreconciled', [april]], 'nothing counted');
    const d = await c.write('create_draft_depreciation', { month: '2026-04' });
    t.deepEqual(
      d.fixedAssetWarnings.map((w: Any) => [w.asset, w.entries.map((x: Any) => x.name)]),
      [['TS-A', [april]], ['TS-B', [april]], ['TS-C', [april]]],
      'the April draft warns for each asset (unconfirmed, ambiguous)'
    );
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: d.journalEntry.name });
    await c.match('2026-04-30', april, [{ asset: 'TS-A', amount: '2000000' }]);
    t.equal((await c.line('2026-04-30', 'TS-A')).accumulatedBy.matched, '4000000.00', 'the person chose TS-A');
  });

  test('B: a second April entry for TS-A: refused without the acknowledgement, recorded with it', async (t) => {
    const catchUp = await c.je('2026-04-30', dep('2000000'), { userRemark: 'Khấu hao bổ sung' });
    const e = await c.entryOf('2026-04-30', catchUp);
    const a = e.eligible.find((x: Any) => x.asset === 'TS-A');
    t.deepEqual(
      [e.fit, e.proposal, a.duplicate.entries.map((x: Any) => [x.entry, x.amount, x.matched])],
      ['exact', [{ asset: 'TS-B', amount: '2000000.00' }], [[april, '2000000.00', true]]],
      'TS-A is a duplicate (never proposed); TS-B fits'
    );
    const before = await c.rows();
    const dup = await c.refused(c.match('2026-04-30', catchUp, [{ asset: 'TS-A', amount: '2000000' }]));
    t.deepEqual(
      [dup.details.reason, dup.details.entries.map((x: Any) => x.entry), await c.rows()],
      ['DUPLICATE_PERIOD', [april], before],
      'DUPLICATE_PERIOD, nothing recorded'
    );
    const ok: Any = await c.match('2026-04-30', catchUp, [{ asset: 'TS-A', amount: '2000000' }], { input: { acknowledge: ['DUPLICATE_PERIOD'] } });
    t.deepEqual(ok.match.acknowledged, ['DUPLICATE_PERIOD'], 'recorded with the acknowledgement');
    const [action] = (await fyo.db.getAllRaw('ApproverAction', { fields: ['detail'], filters: { name: ok.match.actionId } })) as Any[];
    t.deepEqual(JSON.parse(action.detail).acknowledged, ['DUPLICATE_PERIOD'], 'and in the audit detail');
    t.equal((await c.line('2026-04-30', 'TS-A')).accumulatedBy.matched, '6000000.00', 'the catch-up counts');
  });

  test('B: a reversal: matched by its absolute amount; an over-reversal refused', async (t) => {
    const rev = await c.je('2026-05-15', dep('1000000', true));
    const e = await c.entryOf('2026-05-31', rev);
    t.deepEqual(
      [e.kind, e.remaining, e.fit, e.proposal],
      ['reversal', '-1000000.00', 'reversal', [{ asset: 'TS-C', amount: '-1000000.00' }]],
      "TS-C's March 1,000,000 is the only entry of that size"
    );
    await c.match('2026-05-31', rev, [{ asset: 'TS-C', amount: '-1000000' }]);
    const l = await c.line('2026-05-31', 'TS-C');
    t.deepEqual([l.accumulatedDepreciation, l.accumulatedBy.matched], ['0.00', '0.00'], "TS-C's booked and accumulated reduced to 0");
    const more = await c.je('2026-05-20', dep('500000', true));
    const over = await c.refused(c.match('2026-05-31', more, [{ asset: 'TS-C', amount: '-500000' }]));
    t.equal(over.details.reason, 'OVER_DEPRECIATED', 'below 0 after its start: refused');
  });

  test('B: the draft-pending race, both ways', async (t) => {
    const june = await c.je('2026-06-30', dep('2000000'));
    const d = await c.write('create_draft_depreciation', { month: '2026-06' });
    const pending = await c.refused(c.match('2026-06-30', june, [{ asset: 'TS-B', amount: '2000000' }]));
    t.deepEqual([pending.details.reason, pending.details.drafts], ['DEPRECIATION_DRAFT_PENDING', [d.journalEntry.name]], 'a draft pending refuses');
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: d.journalEntry.name });
    await c.match('2026-06-30', june, [{ asset: 'TS-B', amount: '2000000' }]);
    const d2 = await c.write('create_draft_depreciation', { month: '2026-06' });
    const b = d2.lines.find((x: Any) => x.asset === 'TS-B');
    t.deepEqual([b.bookedBefore, b.amount], ['4000000.00', '4000000.00'], 'a draft after the match counts it: TS-B has March and June matched, 8,000,000 due by June, 4,000,000 drafted');
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: d2.journalEntry.name });
  });

  test('B: the cap', async (t) => {
    const big = await c.je('2026-06-30', dep('60000001'));
    const over = await c.refused(c.match('2026-06-30', big, [{ asset: 'TS-C', amount: '60000001' }]));
    t.equal(over.details.reason, 'OVER_DEPRECIATED', 'one đồng more than cost less residual: refused');
  });

  test('B: close', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* C: openings                                                         */
/* ================================================================== */
async function openingCompany(fyo: Fyo, prefix: string, openingAccumulated: string) {
  const c = await company(fyo, prefix);
  await c.je('2026-01-02', [{ account: '1121-07', debit: '900000000' }, { account: '4111', credit: '900000000' }]);
  await c.je('2026-01-03', [{ account: '2111', debit: '240000000' }, { account: '1121-07', credit: '240000000' }]);
  // TS-A's history, booked by hand before it was registered.
  await c.je('2026-03-31', dep('10000000'));
  // Mid-April, naming no asset: TS-A's history or TS-B's first month?
  const mid = await c.je('2026-04-15', dep('2000000'));
  await c.write('create_fixed_asset', asset('TS-B', { inServiceDate: '2026-04-01' }));
  await c.write('create_fixed_asset', asset('TS-A', {
    inServiceDate: '2025-11-01', openingDate: '2026-04-30', openingAccumulatedDepreciation: openingAccumulated, remainingLifeMonths: 55,
  }));
  return { c, mid };
}

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  test('C1: the mid-April entry is TS-B’s (TS-A’s opening holds 10,000,000): matched, reconciled', async (t) => {
    const { c, mid } = await openingCompany(fyo, 'fa2c1', '10000000');
    const before = await c.accRow('2026-04-30');
    t.deepEqual([before.state, before.mixed.entries.map((x: Any) => x.name)], ['contradicted', [mid]], 'before: mixed (fa1)');
    t.match(before.words.en, /One entry names no asset \(.*\): it may be the history/, 'one entry: said as one (task fa6)');
    t.match(before.words.vi, /Một bút toán không ghi tên tài sản nào \(/, 'and in Vietnamese');
    const e = await c.entryOf('2026-04-30', mid);
    t.deepEqual(
      [e.mixed, e.ineligible, e.eligible.map((x: Any) => x.asset), e.fit],
      [true, [{ asset: 'TS-A', reason: 'BEFORE_OPENING' }], ['TS-B'], 'exact'],
      "TS-A's opening covers it: only TS-B is offered"
    );
    const refusedA = await c.refused(c.match('2026-04-30', mid, [{ asset: 'TS-A', amount: '2000000' }]));
    t.equal(refusedA.details.reason, 'BEFORE_OPENING', 'never TS-A');
    await c.match('2026-04-30', mid, [{ asset: 'TS-B', amount: '2000000' }]);
    const after = await c.accRow('2026-04-30');
    t.deepEqual([after.state, after.mixed, after.ledger, after.register], ['reconciled', null, '12000000.00', '12000000.00'], 'reconciled');
    await fyo.close();
  });
}

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  test('C2: the same match when TS-A’s opening already holds it: contradicted, never green', async (t) => {
    const { c, mid } = await openingCompany(fyo, 'fa2c2', '12000000');
    const before = await c.accRow('2026-04-30');
    t.deepEqual([before.state, before.difference], ['indeterminate', '0.00'], 'before: indeterminate (fa1)');
    await c.match('2026-04-30', mid, [{ asset: 'TS-B', amount: '2000000' }]);
    const after = await c.accRow('2026-04-30');
    t.deepEqual([after.state, after.difference, after.mixed], ['contradicted', '-2000000.00', null], 'a wrong match: contradicted');
    t.equal((await c.register('2026-04-30')).ledger.ties, false, 'no tie');
    await c.unmatch(mid);
    await c.je('2026-04-15', dep('500000'));
    const two = (await c.accRow('2026-04-30')).words;
    t.match(two.en, /Entries dated 2026-04-15 name no asset \(.*\): they may be/, 'two entries on one date: the date once (task fa6)');
    t.match(two.vi, /Các bút toán ngày 15\/04\/2026 không ghi tên tài sản nào \(/, 'and in Vietnamese');
    await fyo.close();
  });
}

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  test('C3: the Opening Entry that starts the books is not matchable', async (t) => {
    const c = await company(fyo, 'fa2c3');
    const opening = await c.je('2026-01-01', [
      { account: '2111', debit: '120000000' }, { account: '1121-07', debit: '500000000' },
      { account: '2141', credit: '6000000' }, { account: '4111', credit: '614000000' },
    ], { entryType: 'Opening Entry' });
    await c.write('create_fixed_asset', asset('TS-N', { inServiceDate: '2026-01-01' }));
    const e = await c.entryOf('2026-01-31', opening);
    t.deepEqual([e.matchable, e.notMatchable, e.proposal], [false, 'OPENING_ENTRY', null], 'listed, not matchable');
    const err = await c.refused(decideFixedAssetMatch(fyo, {
      ...OWNER, answer: 'matched', entry: opening, account: c.acc('2141'), fingerprint: e.content.fingerprint,
      entryAmount: e.remaining, allocations: [{ asset: 'TS-N', amount: '6000000' }], note: NOTE,
    }));
    t.deepEqual([err.details.reason, err.details.notMatchable], ['NOT_MATCHABLE', 'OPENING_ENTRY'], 'refused');
    await fyo.close();
  });
}

/* ================================================================== */
/* D: lapses and disposals                                             */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof company>>;
  let knex: Any;

  test('D: setup', async () => {
    c = await company(fyo, 'fa2d');
    knex = await knexOf(fyo);
    await c.je('2026-01-02', [{ account: '1121-07', debit: '900000000' }, { account: '4111', credit: '900000000' }]);
    await c.je('2026-03-01', [{ account: '2111', debit: '480000000' }, { account: '1121-07', credit: '480000000' }]);
    for (const code of ['TS-P', 'TS-Q', 'TS-R', 'TS-S']) await c.write('create_fixed_asset', asset(code));
  });

  test('D: changed content lapses; reading it again, it can be matched again', async (t) => {
    const e1 = await c.je('2026-03-31', dep('2000000'), { userRemark: 'tháng 3 máy P' });
    await c.match('2026-03-31', e1, [{ asset: 'TS-P', amount: '2000000' }]);
    await knex('JournalEntry').where({ name: e1 }).update({ userRemark: 'sửa lén sau khi ghi sổ' });
    const r = await c.accRow('2026-03-31');
    t.deepEqual(r.lapsed.map((x: Any) => [x.entry, x.reason]), [[e1, 'changed']], 'lapsed: changed');
    t.ok(r.unlinked.some((x: Any) => x.name === e1), 'naming no asset again');
    t.equal((await c.line('2026-03-31', 'TS-P')).accumulatedBy.matched, '0.00', 'counts nothing');
    const e = await c.entryOf('2026-03-31', e1);
    t.equal(e.notMatchable, 'MATCH_LAPSED', 'take it back first');
    await c.unmatch(e1);
    await c.match('2026-03-31', e1, [{ asset: 'TS-P', amount: '2000000' }]);
    t.equal((await c.line('2026-03-31', 'TS-P')).accumulatedBy.matched, '2000000.00', 'matched again as it reads now');
  });

  test("D: an asset's account or opening moved: the match lapses", async (t) => {
    const e2 = await c.je('2026-03-31', dep('2000000'));
    await c.match('2026-03-31', e2, [{ asset: 'TS-Q', amount: '2000000' }]);
    await knex('FixedAsset').where({ name: 'TS-Q' }).update({ accumulatedDepreciationAccount: c.acc('2142') });
    let r = await c.accRow('2026-03-31');
    t.deepEqual(r.lapsed.filter((x: Any) => x.entry === e2).map((x: Any) => [x.reason, x.reasonAsset]), [['notOnAccount', 'TS-Q']], 'notOnAccount');
    await knex('FixedAsset').where({ name: 'TS-Q' }).update({
      accumulatedDepreciationAccount: c.acc('2141'), openingDate: '2026-03-31', openingAccumulatedDepreciation: '2000000', remainingLifeMonths: 59,
    });
    r = await c.accRow('2026-03-31');
    t.deepEqual(r.lapsed.filter((x: Any) => x.entry === e2).map((x: Any) => x.reason), ['beforeOpening'], 'beforeOpening: never counted twice');
    t.match(r.lapsed.find((x: Any) => x.entry === e2).words.vi, /số dư đầu kỳ của TS-Q/, 'vi words');
  });

  test('D: a valid match before a drafted disposal stays valid and nets to zero', async (t) => {
    const e3 = await c.je('2026-03-31', dep('2000000'));
    await c.match('2026-03-31', e3, [{ asset: 'TS-R', amount: '2000000' }]);
    const d = await c.write('create_draft_asset_disposal', { asset: 'TS-R', date: '2026-04-30', gainAccount: '711', lossAccount: '811' });
    t.deepEqual([d.depreciationToDate, d.accumulatedDepreciation], ['2000000.00', '4000000.00'], 'the catch-up is April only (March is matched)');
    await c.post(d.journalEntry.name);
    const l = await c.line('2026-04-30', 'TS-R');
    t.deepEqual(
      [l.status, l.accumulatedDepreciation, l.accumulatedBy, l.lapsedMatches],
      ['Disposed', '0.00', { opening: '0.00', linked: '-2000000.00', matched: '2000000.00' }, []],
      'disposed; the match still counts; accumulated nets to 0'
    );
    const e4 = await c.je('2026-05-31', dep('2000000'));
    const e = await c.entryOf('2026-05-31', e4);
    t.deepEqual(e.ineligible.find((x: Any) => x.asset === 'TS-R'), { asset: 'TS-R', reason: 'ASSET_DISPOSED' }, 'disposed before: ineligible');
  });

  test('D: an entry dated after a posted disposal: the match lapses', async (t) => {
    const e5 = await c.je('2026-06-30', dep('2000000'));
    await c.match('2026-06-30', e5, [{ asset: 'TS-S', amount: '2000000' }]);
    const refused = await c.refused(c.write('create_draft_asset_disposal', { asset: 'TS-S', date: '2026-05-31', gainAccount: '711', lossAccount: '811' }));
    t.equal(refused.details.assetCode, 'DEPRECIATION_AFTER_DISPOSAL', 'the disposal tool refuses while a later match counts');
    // A disposal booked outside the tool (as an import would): posted, dated before the match.
    const doc = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: new Date('2026-05-31T00:00:00.000Z'),
      accounts: [
        { account: c.acc('2141'), debit: fyo.pesa(0), credit: fyo.pesa(0), fixedAsset: 'TS-S' },
        { account: c.acc('811'), debit: fyo.pesa(120000000), credit: fyo.pesa(0) },
        { account: c.acc('2111'), debit: fyo.pesa(0), credit: fyo.pesa(120000000), fixedAsset: 'TS-S' },
      ].filter((x) => !x.debit.isZero() || !x.credit.isZero()),
    } as Any);
    await doc.sync();
    await c.post(doc.name!);
    const r = await c.accRow('2026-06-30');
    t.deepEqual(r.lapsed.filter((x: Any) => x.entry === e5).map((x: Any) => [x.reason, x.reasonAsset]), [['afterDisposal', 'TS-S']], 'afterDisposal');
  });

  test('D: a hand-booked disposal naming no asset is not matchable', async (t) => {
    const hb = await c.je('2026-07-31', [
      { account: '2141', debit: '6000000' }, { account: '811', debit: '114000000' }, { account: '2111', credit: '120000000' },
    ]);
    const e = await c.entryOf('2026-07-31', hb);
    t.deepEqual([e.kind, e.matchable, e.notMatchable], ['reversal', false, 'HAND_BOOKED_DISPOSAL'], 'listed, not matchable');
  });

  test('D: close', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* E: core reading 1 (B1, S3-1, S3-2): drafts and disposals            */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof company>>;
  let unnamed = '';
  let disposalDraft = '';
  const dispose = (asset: string) =>
    c.write('create_draft_asset_disposal', { asset, date: '2026-04-30', gainAccount: '711', lossAccount: '811' });

  test('E: setup; TS-Z has March and April booked by 31 March naming it; 2,000,000 on 30 April names no asset', async () => {
    c = await company(fyo, 'fa2e');
    await c.je('2026-01-02', [{ account: '1121-07', debit: '900000000' }, { account: '4111', credit: '900000000' }]);
    await c.je('2026-03-01', [{ account: '2111', debit: '360000000' }, { account: '1121-07', credit: '360000000' }]);
    for (const code of ['TS-Z', 'TS-Y', 'TS-X']) await c.write('create_fixed_asset', asset(code));
    await c.je('2026-03-31', [
      { account: '6422', debit: '4000000', fixedAsset: 'TS-Z' },
      { account: '2141', credit: '4000000', fixedAsset: 'TS-Z' },
    ]);
    unnamed = await c.je('2026-04-30', dep('2000000'));
  });

  test('E (B1): a disposal draft with no catch-up line is pending: a match and a reversal are refused', async (t) => {
    const d = await dispose('TS-Z');
    disposalDraft = d.journalEntry.name;
    t.deepEqual([d.depreciationToDate, d.accumulatedDepreciation], ['0.00', '4000000.00'], 'no catch-up: the draft names TS-Z on 2111 and 2141 only');
    const e = await c.entryOf('2026-04-30', unnamed);
    t.deepEqual(e.ineligible.find((x: Any) => x.asset === 'TS-Z'), { asset: 'TS-Z', reason: 'ASSET_DRAFT_PENDING' }, 'listed as ineligible: ASSET_DRAFT_PENDING');
    const before = await c.rows();
    const err = await c.refused(c.match('2026-04-30', unnamed, [{ asset: 'TS-Z', amount: '2000000' }]));
    t.deepEqual([err.details.reason, err.details.drafts], ['ASSET_DRAFT_PENDING', [disposalDraft]], 'a match: ASSET_DRAFT_PENDING, naming the disposal draft');
    t.match(err.message, /draft not posted .*Post or discard it first/, 'in words');
    const rev = await c.je('2026-04-30', dep('1000000', true));
    const err2 = await c.refused(c.match('2026-04-30', rev, [{ asset: 'TS-Z', amount: '-1000000' }]));
    t.equal(err2.details.reason, 'ASSET_DRAFT_PENDING', 'a reversal: refused the same way');
    t.equal(await c.rows(), before, 'nothing recorded');
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: disposalDraft });
  });

  test('E (B1): discarded, the match goes through; a new disposal draft counts it; a take-back waits for that draft', async (t) => {
    await c.match('2026-04-30', unnamed, [{ asset: 'TS-Z', amount: '2000000' }]);
    const d = await dispose('TS-Z');
    t.deepEqual([d.depreciationToDate, d.accumulatedDepreciation], ['0.00', '6000000.00'], 'the new disposal removes 6,000,000: 4,000,000 named and 2,000,000 matched');
    const err = await c.refused(c.unmatch(unnamed));
    t.deepEqual([err.details.reason, err.details.drafts], ['ASSET_DRAFT_PENDING', [d.journalEntry.name]], 'the take-back: ASSET_DRAFT_PENDING');
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: d.journalEntry.name });
    const back: Any = await c.unmatch(unnamed);
    t.equal(back.match.action, 'unmatched', 'with the draft discarded, taken back');
  });

  test('E (S3-1): after a posted disposal (on the entry’s own date) the take-back is refused; with the disposal cancelled, it goes through', async (t) => {
    const april = await c.je('2026-04-30', dep('2000000'));
    await c.match('2026-04-30', april, [{ asset: 'TS-Y', amount: '2000000' }]);
    const d = await dispose('TS-Y');
    t.equal(d.depreciationToDate, '2000000.00', 'the disposal on 30 April catches up March only (April is matched)');
    await c.post(d.journalEntry.name);
    t.deepEqual((await c.accRow('2026-04-30')).lapsed, [], 'the match is still valid on the disposal date');
    const err = await c.refused(c.unmatch(april));
    t.deepEqual([err.details.reason, err.details.asset], ['ASSET_DISPOSED', 'TS-Y'], 'ASSET_DISPOSED');
    t.match(err.message, /Cancel the disposal first/, 'in words');
    const l = await c.line('2026-04-30', 'TS-Y');
    t.deepEqual([l.status, l.accumulatedDepreciation], ['Disposed', '0.00'], 'the disposed asset still nets to 0');
    await c.cancel(d.journalEntry.name);
    const back: Any = await c.unmatch(april);
    t.equal(back.match.action, 'unmatched', 'the disposal cancelled: taken back');
  });

  test('E (S3-2): a take-back that would leave less than a matched reversal takes off is refused; the reversal first', async (t) => {
    const march = await c.je('2026-03-31', dep('2000000'));
    await c.match('2026-03-31', march, [{ asset: 'TS-X', amount: '2000000' }]);
    const rev = await c.je('2026-04-15', dep('1000000', true));
    await c.match('2026-04-30', rev, [{ asset: 'TS-X', amount: '-1000000' }]);
    const err = await c.refused(c.unmatch(march));
    t.deepEqual([err.details.reason, err.details.asset], ['OVER_DEPRECIATED', 'TS-X'], 'OVER_DEPRECIATED');
    t.match(err.message, /Take back the reversal first/, 'in words');
    await c.unmatch(rev);
    const back: Any = await c.unmatch(march);
    t.equal(back.match.action, 'unmatched', 'the reversal taken back first: then this one');
    t.deepEqual((await c.line('2026-04-30', 'TS-X')).accumulatedBy.matched, '0.00', 'nothing matched to TS-X');
  });

  test('E: close', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* F (fa2b v2, the verifier's v1 S2): a lapsed match on an account no  */
/* asset uses any more is still served, and can be taken back         */
/* ================================================================== */
for (const how of ['notOnAccount', 'assetRemoved'] as const) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof company>>;
  let entry = '';
  const read = (input: Any = {}) =>
    c.read('get_fixed_asset_match_candidates', { asOf: '2026-03-31', ...input });

  test(`F ${how}: the sole asset on 2141 matched, then ${how === 'notOnAccount' ? 'moved to 2142' : 'removed'}`, async (t) => {
    c = await company(fyo, `fa2b-${how}`);
    await c.je('2026-01-02', [{ account: '1121-07', debit: '500000000' }, { account: '4111', credit: '500000000' }]);
    await c.je('2026-03-01', [{ account: '2111', debit: '120000000' }, { account: '1121-07', credit: '120000000' }]);
    await c.write('create_fixed_asset', asset('TS-SOLO'));
    entry = await c.je('2026-03-31', dep('2000000'), { userRemark: 'Khấu hao tháng 3 (synthetic)' });
    await c.match('2026-03-31', entry, [{ asset: 'TS-SOLO', amount: '2000000' }]);
    t.deepEqual((await c.candidates('2026-03-31')).matched.map((m: Any) => m.entry), [entry], 'a valid match on 2141');
    const doc = await fyo.doc.getDoc('FixedAsset', 'TS-SOLO');
    if (how === 'notOnAccount') await doc.setAndSync({ accumulatedDepreciationAccount: c.acc('2142') });
    else await doc.delete();
    const reg = await c.register('2026-03-31');
    t.notOk(
      reg.ledger.accumulatedDepreciationAccounts.some((r: Any) => r.account === c.acc('2141')),
      'the register as at the date no longer lists 2141 (its tie: fa4, not this round)'
    );
  });

  test(`F ${how}: the verifier's probe, fixed: 2141 is served for its lapsed match, with its account and history`, async (t) => {
    const v = await read();
    const a = v.accounts.find((x: Any) => x.account === c.acc('2141'));
    t.ok(a, '2141 is served');
    t.deepEqual(
      [a.inRegister, a.state, a.entries, a.matched],
      [false, null, [], []],
      'not in the register: no tie state, no entries, no valid match'
    );
    t.deepEqual(
      a.lapsed.map((l: Any) => [l.entry, l.account, l.reason, l.reasonAsset, l.assets]),
      [[entry, c.acc('2141'), how, 'TS-SOLO', ['TS-SOLO']]],
      `the lapsed match names 2141 and the reason ${how}`
    );
    t.deepEqual(a.history.map((h: Any) => [h.entry, h.account, h.action]), [[entry, c.acc('2141'), 'matched']], 'its history');
    t.equal(v.accounts.indexOf(a), v.accounts.length - 1, 'after the register’s accounts');
    t.ok(v.accounts.slice(0, -1).every((x: Any) => x.inRegister === true && x.state !== null), 'the register’s accounts: inRegister, with a state');
    t.ok(v.accounts.some((x: Any) => x.lapsed.some((l: Any) => l.entry === entry)), 'the lapsed match is in the read');
    const byAccount = await read({ account: c.acc('2141') });
    t.deepEqual(byAccount.accounts.map((x: Any) => x.account), [c.acc('2141')], 'an account filter for 2141 serves it');
    if (how === 'notOnAccount') {
      const line = await c.line('2026-03-31', 'TS-SOLO');
      t.deepEqual(
        line.lapsedMatches.map((l: Any) => [l.entry, l.account]),
        [[entry, c.acc('2141')]],
        'the register line’s lapsed match names 2141, not the asset’s account now (2142)'
      );
      t.equal(line.accounts.accumulated, c.acc('2142'), 'the asset is on 2142 now');
      const byAsset = await read({ asset: 'TS-SOLO' });
      t.deepEqual(byAsset.accounts.map((x: Any) => x.account), [c.acc('2142')], 'an asset filter keeps its meaning: the asset’s account now');
    }
  });

  test(`F ${how}: Take back on 2141 goes through; then 2141 is no longer served`, async (t) => {
    const before = await c.rows();
    const other = await c.refused(c.unmatch(entry, { match: 'another-match' }));
    t.deepEqual(
      [other.details.reason, other.details.standing.lapsed, other.details.standing.allocations.map((a: Any) => a.asset)],
      ['MATCH_CHANGED', true, ['TS-SOLO']],
      'another id is refused here too, naming the lapsed match that stands (task fa6)'
    );
    t.equal(await c.rows(), before, 'nothing written');
    const back: Any = await c.unmatch(entry);
    t.deepEqual([back.match.action, back.match.account, back.match.entry], ['unmatched', c.acc('2141'), entry], 'taken back on 2141');
    t.equal(await c.rows(), before + 1, 'one row added (insert-only)');
    const v = await read();
    t.notOk(v.accounts.some((x: Any) => x.account === c.acc('2141')), 'no lapsed match left: 2141 not served');
    t.notOk(v.accounts.some((x: Any) => x.lapsed.length), 'nothing lapsed anywhere');
    const err = await c.refused(c.unmatch(entry));
    t.equal(err.details.reason, 'NOTHING_TO_UNDO', 'a second take-back: NOTHING_TO_UNDO');
  });

  test(`F ${how}: close`, async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* G (task fa6): a take back names its match                           */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof company>>;
  let march = '';
  let april = '';
  /** Refused, and neither a match row nor an approver action written. */
  const nothing = async (t: Any, p: () => Promise<unknown>, what: string) => {
    const before = await c.written();
    const err = await c.refused(p());
    t.deepEqual(await c.written(), before, `${what}: nothing written`);
    return err;
  };

  test('G: setup; March 3,000,000 and April 2,000,000 name no asset', async () => {
    c = await company(fyo, 'fa6g');
    await c.je('2026-01-02', [{ account: '1121-07', debit: '900000000' }, { account: '4111', credit: '900000000' }]);
    await c.je('2026-03-01', [{ account: '2111', debit: '360000000' }, { account: '1121-07', credit: '360000000' }]);
    for (const code of ['TS-G', 'TS-H', 'TS-K']) await c.write('create_fixed_asset', asset(code));
    march = await c.je('2026-03-31', dep('3000000'));
    april = await c.je('2026-04-30', dep('2000000'));
  });

  test('G: no id, or an empty one: MATCH_REQUIRED, before anything is looked up', async (t) => {
    for (const match of [undefined, '']) {
      const err = await nothing(t, () => c.unmatch(march, { match }), `match ${String(match)}`);
      t.deepEqual([err.code, err.details], ['VALIDATION_ERROR', { field: 'match', reason: 'MATCH_REQUIRED' }], 'MATCH_REQUIRED');
      t.match(err.message, /copy your note, reload the page/, 'says what to do on an old page');
    }
  });

  test('G: never matched: NOTHING_TO_UNDO, nobody named', async (t) => {
    const err = await nothing(t, () => c.unmatch(march, { match: 'x' }), 'never matched');
    t.deepEqual(err.details, { field: 'match', reason: 'NOTHING_TO_UNDO' }, 'no takenBackBy');
  });

  test('G: a partial match of several assets: another id is refused, its own is taken back, with what that did', async (t) => {
    const parts = [{ asset: 'TS-G', amount: '1500000' }, { asset: 'TS-H', amount: '1000000' }];
    await c.match('2026-03-31', march, parts);
    const a = await c.lastMatch(march);
    await c.unmatch(march);
    await c.match('2026-03-31', march, parts);
    const b = await c.lastMatch(march);
    t.notEqual(b, a, 'the same allocations again are another match');
    const err = await nothing(t, () => c.unmatch(march, { match: a }), 'the first id');
    t.deepEqual(
      [err.code, err.details.reason, err.details.standing.id, err.details.standing.allocations],
      ['CONFLICT', 'MATCH_CHANGED', b, [{ asset: 'TS-G', amount: '1500000.00' }, { asset: 'TS-H', amount: '1000000.00' }]],
      'MATCH_CHANGED, with every asset of the one that stands'
    );
    const out: Any = await c.unmatch(march, { match: b });
    t.deepEqual(
      [out.takesBack, out.lapsed, out.consequence.assets],
      [b, false, [
        { asset: 'TS-G', amount: '1500000.00', bookedBefore: '1500000.00', bookedAfter: '0.00' },
        { asset: 'TS-H', amount: '1000000.00', bookedBefore: '1000000.00', bookedAfter: '0.00' },
      ]],
      'the answer says what went down'
    );
  });

  test("G: another entry's match, or the same entry's on another account: refused, saying nothing about it", async (t) => {
    await c.match('2026-04-30', april, [{ asset: 'TS-K', amount: '2000000' }]);
    const other = await c.lastMatch(april);
    const none = await nothing(t, () => c.unmatch(march, { match: other }), "April's id on March");
    t.deepEqual([none.details, /TS-K|taken back|already/.test(none.message)], [{ field: 'match', reason: 'NOTHING_TO_UNDO' }, false], 'nothing stands on March; April not mentioned');
    const account = await nothing(t, () => c.unmatch(april, { match: other, account: c.acc('2142') }), 'on another account');
    t.equal(account.details.reason, 'NOTHING_TO_UNDO', 'nothing stands there');
    await c.match('2026-03-31', march, [{ asset: 'TS-G', amount: '1000000' }]);
    const err = await nothing(t, () => c.unmatch(march, { match: other }), "April's id, March matched");
    t.deepEqual([err.details.reason, err.details.standing.allocations.map((x: Any) => x.asset), /TS-K/.test(err.message)], ['MATCH_CHANGED', ['TS-G'], false], "March's own match only");
  });

  test('G: the id is read before the rules about assets and drafts', async (t) => {
    const d = await c.write('create_draft_asset_disposal', { asset: 'TS-K', date: '2026-05-31', gainAccount: '711', lossAccount: '811' });
    const stale = await nothing(t, () => c.unmatch(april, { match: 'stale' }), 'a stale id');
    t.equal(stale.details.reason, 'MATCH_CHANGED', 'the stale id first');
    const own = await nothing(t, () => c.unmatch(april), 'its own id');
    t.deepEqual(
      [own.details.reason, own.details.drafts],
      ['DEPRECIATION_DRAFT_PENDING', [d.journalEntry.name]],
      'its own id: the draft refuses (it catches up March too)'
    );
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: d.journalEntry.name });
  });

  test('G: read as lapsed, counting again when taken back: accepted, and the answer says the depreciation went down', async (t) => {
    const match = await c.lastMatch(april);
    const move = async (account: string) =>
      (await fyo.doc.getDoc('FixedAsset', 'TS-K')).setAndSync({ accumulatedDepreciationAccount: c.acc(account) });
    await move('2142');
    t.deepEqual((await c.accRow('2026-04-30')).lapsed.map((l: Any) => l.id), [match], 'read as lapsed');
    await move('2141');
    const out: Any = await c.unmatch(april, { match });
    t.deepEqual([out.lapsed, out.consequence.assets.map((x: Any) => [x.asset, x.bookedBefore, x.bookedAfter])], [false, [['TS-K', '2000000.00', '0.00']]], 'it counted; it went down');
    await c.match('2026-04-30', april, [{ asset: 'TS-K', amount: '2000000' }]);
    const again = await c.lastMatch(april);
    await move('2142');
    const lapsed: Any = await c.unmatch(april, { match: again });
    t.deepEqual([lapsed.lapsed, lapsed.consequence.assets], [true, []], 'read as counting, lapsed since: accepted, nothing went down');
  });

  test('G: close', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* D-unit: the lapse rules                                             */
/* ================================================================== */
test('assetLapse: each reason', (t) => {
  const a = { name: 'X', inServiceDate: '2026-03-01', openingDate: null, assetAccount: '2111', accumulatedDepreciationAccount: '2141' };
  t.equal(assetLapse(undefined, '2141', '2026-03-31', undefined), 'assetRemoved');
  t.equal(assetLapse(a, '2142', '2026-03-31', undefined), 'notOnAccount');
  t.equal(assetLapse({ ...a, openingDate: '2026-03-31' }, '2141', '2026-03-31', undefined), 'beforeOpening');
  t.equal(assetLapse({ ...a, openingDate: '2026-03-30' }, '2141', '2026-03-31', undefined), null);
  t.equal(assetLapse(a, '2141', '2026-02-28', undefined), 'beforeInService');
  t.equal(assetLapse(a, '2141', '2026-05-31', '2026-04-30'), 'afterDisposal');
  t.equal(assetLapse(a, '2141', '2026-04-30', '2026-04-30'), null, 'on the disposal date: valid');
  t.end();
});
