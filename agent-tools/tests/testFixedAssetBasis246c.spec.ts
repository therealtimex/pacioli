/**
 * Task fa3 (#246 round 3, lead's amendments D and E):
 * DEPRECIATION_BASIS_CHANGED and its coexistence with
 * UNLINKED_DEPRECIATION, read on the approval of a pending depreciation
 * draft (April 2026, TS-W: 2,000,000 a month from 1 March). Synthetic
 * company (fa3Company.ts); every name and figure is made up (rule 9).
 *
 * - D1 an independent entry naming no asset plus a lapse: both warnings,
 *   the entry listed but never claimed booked a second time.
 * - D2 a partial match: the remainder, with exact partial facts.
 * - E1 a linked entry posted after drafting; E2 another open draft; E3
 *   due exactly 0; E4 due below 0 (booked or drafted beyond schedule).
 * - E5 schedule facts moved: cost, residual value, useful life,
 *   in-service date, opening, accumulated account.
 * - E6 shape boundaries: a manual entry of type Depreciation Entry on the
 *   15th, the same at month end, a reversal, a Journal Entry type.
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { approvalsPostingGate } from '../postingGate';
import { Any, byHand, fa3Company } from './fa3Company';

const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
const agentTokenBefore = process.env.PACIOLI_AGENT_TOOL_TOKEN;

const basisOf = (a: Any) =>
  (a.fixedAssetWarnings ?? []).find(
    (w: Any) => w.code === 'DEPRECIATION_BASIS_CHANGED'
  );
const unlinkedOf = (a: Any) =>
  (a.fixedAssetWarnings ?? []).find(
    (w: Any) => w.code === 'UNLINKED_DEPRECIATION'
  );
const facts = (b: Any) =>
  b && [b.drafted, b.schedule, b.bookedOrDrafted, b.due, b.reason];

/**
 * A fresh company with March posted naming TS-W (2,000,000) and April
 * drafted (2,000,000) and requested. `before` runs before April is drafted.
 */
async function april(
  prefix: string,
  before?: (c: Awaited<ReturnType<typeof fa3Company>>) => Promise<void>,
  march = true
) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const c = await fa3Company(fyo, prefix);
  if (march) await c.post((await c.depreciation('2026-03')).journalEntry.name);
  if (before) await before(c);
  const d = await c.depreciation('2026-04');
  const approval = await c.request(d.journalEntry.name);
  return { fyo, c, d, draft: d.journalEntry.name as string, approval };
}

test('D1: an independent entry naming no asset, then a lapse', async (t) => {
  let matched = '';
  let other = '';
  // March booked by hand naming no asset and matched to TS-W by the
  // owner; another entry naming no asset on 10 April stays unmatched.
  const s = await april(
    'fa3d1',
    async (c) => {
      matched = await c.je('2026-03-31', byHand('2000000'));
      await c.match('2026-03-31', matched, 'TS-W');
      other = await c.je('2026-04-10', byHand('700000'));
    },
    false
  );
  t.deepEqual(
    [
      s.d.lines.map((l: Any) => l.amount),
      s.d.fixedAssetWarnings.map((w: Any) => [w.code, w.entries.length]),
    ],
    [['2000000.00'], [['UNLINKED_DEPRECIATION', 1]]],
    'drafted while the match counted: April only; the other entry warned'
  );
  const before = await s.c.approvalPage(s.approval);
  t.deepEqual(
    [basisOf(before), unlinkedOf(before)?.secondTime],
    [undefined, true],
    'before the lapse: the second-time claim holds'
  );
  await s.c.cancel(matched);
  const a = await s.c.approvalPage(s.approval);
  const b = basisOf(a);
  const u = unlinkedOf(a);
  t.deepEqual(
    facts(b),
    ['2000000.00', '4000000.00', '0.00', '4000000.00', null],
    'the basis: March no longer counts, the schedule needs 4,000,000'
  );
  t.deepEqual(
    [u?.entries.map((e: Any) => e.name), u?.secondTime, b?.unnamedAlso],
    [[other], false, true],
    'the independent entry still listed; no second-time claim; the basis says so'
  );
  t.ok(
    !/books it a second time/.test(u.words.en) &&
      /can't tell/.test(u.words.en) &&
      /Entries naming no asset are on/.test(b.words.en) &&
      /booked or drafted/.test(b.words.en),
    'the words: listed only, and the basis names the remaining entries'
  );
  await s.fyo.close();
});

test('D2: a partial match: the remainder, exact', async (t) => {
  let entry = '';
  const s = await april('fa3d2', async (c) => {
    entry = await c.je('2026-04-08', byHand('3000000'));
    await c.match('2026-04-30', entry, 'TS-W', '1000000');
  });
  const a = await s.c.approvalPage(s.approval);
  const u = unlinkedOf(a);
  t.deepEqual(
    u?.entries,
    [
      {
        schemaName: 'JournalEntry',
        name: entry,
        date: '2026-04-08',
        amount: '2000000.00',
        posted: true,
        inBatch: false,
        partial: { unnamed: '3000000.00', matched: '1000000.00' },
      },
    ],
    'what remains (2,000,000), with the entry’s unnamed and matched amounts'
  );
  t.deepEqual(
    [u?.amount, basisOf(a)],
    [s.d.fixedAssetWarnings[0].amount, undefined],
    "the same remainder as the drafting rule's; the basis holds"
  );
  await s.fyo.close();
});

test('E1: a linked entry posted after drafting', async (t) => {
  const s = await april('fa3e1');
  t.equal(basisOf(await s.c.approvalPage(s.approval)), undefined, 'none yet');
  await s.c.je('2026-04-15', byHand('500000', 'TS-W'));
  const b = basisOf(await s.c.approvalPage(s.approval));
  t.deepEqual(
    facts(b),
    ['2000000.00', '4000000.00', '2500000.00', '1500000.00', null],
    'booked outside the draft 2,500,000: due 1,500,000'
  );
  t.ok(
    /needs 1,500,000 to 2026-04-30/.test(b.words.en) &&
      /booked or drafted/.test(b.words.en) &&
      /reject the request, have this draft discarded, then draft the month again/.test(
        b.words.en
      ),
    'the words: the figures, booked or drafted, the way out'
  );
  await s.fyo.close();
});

test('E2: another open draft naming the asset counts as drafted', async (t) => {
  const s = await april('fa3e2');
  await s.c.draft('2026-04-15', byHand('500000', 'TS-W'));
  t.deepEqual(
    facts(basisOf(await s.c.approvalPage(s.approval))),
    ['2000000.00', '4000000.00', '2500000.00', '1500000.00', null],
    'an unposted draft too ("booked or drafted")'
  );
  await s.fyo.close();
});

test('E3 and E4: due exactly 0, and below 0', async (t) => {
  const s = await april('fa3e3');
  const extra = await s.c.je('2026-04-15', byHand('2000000', 'TS-W'));
  const zero = basisOf(await s.c.approvalPage(s.approval));
  t.deepEqual(
    facts(zero),
    ['2000000.00', '4000000.00', '4000000.00', '0.00', null],
    'due 0'
  );
  t.ok(
    /needs nothing more/.test(zero.words.en) && !/needs 0/.test(zero.words.en),
    'worded as nothing more, never "needs 0"'
  );
  await s.c.cancel(extra);
  await s.c.je('2026-04-16', byHand('2600000', 'TS-W'));
  const below = basisOf(await s.c.approvalPage(s.approval));
  t.deepEqual(
    facts(below),
    ['2000000.00', '4000000.00', '4600000.00', '-600000.00', null],
    'due −600,000: exact, negative'
  );
  t.ok(
    /600,000 more than the 4,000,000/.test(below.words.en) &&
      /needs nothing more/.test(below.words.en) &&
      !/needs -/.test(below.words.en),
    'worded as beyond the schedule, never a negative need'
  );
  await s.fyo.close();
});

test('E5: schedule facts moved after drafting', async (t) => {
  const s = await april('fa3e5');
  const read = async () => basisOf(await s.c.approvalPage(s.approval));
  t.equal(await read(), undefined, 'nothing moved: no basis warning');
  const reset = {
    cost: '120000000',
    residualValue: '0',
    usefulLifeMonths: 60,
    inServiceDate: '2026-03-01',
  };
  await s.c.setAsset('TS-W', { cost: '60000000' });
  t.deepEqual(
    facts(await read()),
    ['2000000.00', '2000000.00', '2000000.00', '0.00', null],
    'cost halved: the schedule to April is 2,000,000, all booked'
  );
  await s.c.setAsset('TS-W', { ...reset, residualValue: '12000000' });
  t.deepEqual(
    facts(await read()),
    ['2000000.00', '3600000.00', '2000000.00', '1600000.00', null],
    'a residual value: 1,800,000 a month'
  );
  await s.c.setAsset('TS-W', { ...reset, usefulLifeMonths: 120 });
  t.deepEqual(
    facts(await read()),
    ['2000000.00', '2000000.00', '2000000.00', '0.00', null],
    'a longer life: 1,000,000 a month'
  );
  await s.c.setAsset('TS-W', { ...reset, inServiceDate: '2026-05-01' });
  const late = await read();
  t.deepEqual(
    [facts(late), late.inServiceDate],
    [['2000000.00', '0.00', '0.00', '0.00', 'notInService'], '2026-05-01'],
    'put in use later: the drafting would skip it'
  );
  t.ok(/put in use on 2026-05-01/.test(late.words.en), 'said so');
  await s.c.setAsset('TS-W', { ...reset, openingDate: '2026-04-30' });
  const opened = await read();
  t.deepEqual(
    [facts(opened), opened.openingDate],
    [['2000000.00', '0.00', '0.00', '0.00', 'openingCovers'], '2026-04-30'],
    'an opening as at 30 April covers it'
  );
  await s.c.setAsset('TS-W', {
    ...reset,
    openingDate: null,
    accumulatedDepreciationAccount: s.c.acc('2142'),
  });
  const moved = await s.c.approvalPage(s.approval);
  t.deepEqual(
    [basisOf(moved), unlinkedOf(moved)],
    [undefined, undefined],
    'its accumulated account moved: the draft no longer pairs, no schedule conclusion'
  );
  await s.fyo.close();
});

test('E6: shape boundaries', async (t) => {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const c = await fa3Company(fyo, 'fa3e6');
  const unnamed = await c.je('2026-03-10', byHand('100000'));
  const shaped = (date: string, amount: string, entryType: string) =>
    c.draft(date, byHand(amount, 'TS-W'), { entryType });
  // The draft page reads a draft with no request, so each can be
  // discarded before the next (one open draft naming TS-W at a time).
  const read = async (name: string) =>
    (await c.documentPage(name)).document.fixedAssetWarnings ?? [];
  const mid = await shaped('2026-03-15', '123456', 'Depreciation Entry');
  t.deepEqual(
    (await read(mid)).map((w: Any) => [w.code, w.secondTime]),
    [['UNLINKED_DEPRECIATION', true]],
    'Depreciation Entry on the 15th: no schedule conclusion; the drafting rule'
  );
  await c.write('discard_draft', { schemaName: 'JournalEntry', name: mid });
  const end = await shaped('2026-03-31', '123456', 'Depreciation Entry');
  t.deepEqual(
    (await read(end)).map((w: Any) => [w.code, w.due ?? w.secondTime]),
    [
      ['DEPRECIATION_BASIS_CHANGED', '2000000.00'],
      ['UNLINKED_DEPRECIATION', false],
    ],
    'the same at month end is system-shaped: 123,456 against 2,000,000 due'
  );
  await c.write('discard_draft', { schemaName: 'JournalEntry', name: end });
  const journal = await shaped('2026-03-31', '123456', 'Journal Entry');
  t.deepEqual(
    (await read(journal)).map((w: Any) => w.code),
    ['UNLINKED_DEPRECIATION'],
    'type Journal Entry: no schedule conclusion'
  );
  await c.write('discard_draft', { schemaName: 'JournalEntry', name: journal });
  // Something to un-book first.
  await c.je('2026-03-31', byHand('100000', 'TS-W'));
  const reversal = await c.draft(
    '2026-03-31',
    [
      { account: '2141', debit: '50000', fixedAsset: 'TS-W' },
      { account: '6422', credit: '50000', fixedAsset: 'TS-W' },
    ],
    { entryType: 'Depreciation Entry' }
  );
  t.deepEqual(
    (await c.read('get_approval', { id: await c.request(reversal) }))
      .fixedAssetWarnings,
    undefined,
    'a reversal: nothing (it un-books)'
  );
  void unnamed;
  await fyo.close();
});

test('restore the tokens', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  if (agentTokenBefore === undefined)
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  else process.env.PACIOLI_AGENT_TOOL_TOKEN = agentTokenBefore;
  t.end();
});
