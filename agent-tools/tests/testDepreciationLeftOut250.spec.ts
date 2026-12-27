/**
 * Issue 250: the assets a month's depreciation draft leaves out, beside the
 * draft and its approval. Live and not signed: nothing is refused, and no
 * approval goes stale. Quiet for an asset not in use yet, disposed of, fully
 * depreciated or booked elsewhere. Synthetic Vietnamese company
 * (fa3Company.ts); names and figures are made up (shared rule 9).
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { withDepreciationLeftOut } from '../depreciationLeftOut';
import { setFixedAssetWarningsFaultForTests } from '../fixedAssetDraftWarnings';
import { approvalsPostingGate } from '../postingGate';
import { Any, byHand, fa3Company } from './fa3Company';

const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
const JE = 'JournalEntry';
/** [asset, kind, amount, entries it names]. */
const said = (view: Any) =>
  (view?.assets ?? []).map((a: Any) => [
    a.asset,
    a.kind,
    a.amount,
    a.disposal ? [a.disposal.entry] : a.entries ?? [],
  ]);

async function company(t: test.Test, prefix: string) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  t.teardown(() => fyo.close());
  const c = await fa3Company(fyo, prefix);
  /** Another asset of 60,000,000 over 60 months: 1,000,000 a month. */
  const add = (code: string, more: Any = {}) =>
    c.write('create_fixed_asset', {
      code,
      name: `Tài sản mẫu ${code}`,
      inServiceDate: '2026-03-01',
      cost: '60000000',
      usefulLifeMonths: 60,
      assetAccount: '2111',
      accumulatedDepreciationAccount: '2141',
      depreciationExpenseAccount: '6422',
      ...more,
    });
  const month = async (m: string) =>
    (await c.depreciation(m)).journalEntry.name as string;
  const dispose = async (asset: string, date: string) =>
    (
      await c.write('create_draft_asset_disposal', {
        asset,
        date,
        gainAccount: '711',
        lossAccount: '811',
      })
    ).journalEntry.name as string;
  const left = async (name: string) =>
    said(
      (await withDepreciationLeftOut(fyo, { schemaName: JE, name }))
        .depreciationLeftOut
    );
  const batch = async (names: string[]) =>
    c.write('request_batch_approval', {
      documents: names.map((name) => ({ schemaName: JE, name })),
    });
  return { ...c, fyo, add, month, dispose, left, batch };
}

test('an asset registered after the draft: on every page, never signed, and drafting again adds only it', async (t) => {
  const c = await company(t, 'left-a');
  const march = await c.month('2026-03');
  const asked = await c.requestFull(march);
  const id = asked.approval.id as string;
  t.notOk(
    'depreciationLeftOut' in asked.approval,
    'nothing left out: no key at all'
  );
  const hash = (await c.approvalPage(id)).contentHash as string;
  t.ok(hash, 'signed over a hash');

  await c.add('TS-B');
  const want = [['TS-B', 'missing', '1000000.00', []]];
  const page = await c.approvalPage(id);
  t.deepEqual(said(page.depreciationLeftOut), want, 'the approval page');
  t.deepEqual(
    [
      page.depreciationLeftOut.month,
      page.depreciationLeftOut.date,
      page.depreciationLeftOut.count,
    ],
    ['2026-03', '2026-03-31', 1],
    'the month, its last day, how many'
  );
  t.ok(
    /leaves out 1 asset .*Tell the Human.*isn't on purpose, draft 2026-03 again/.test(
      page.depreciationLeftOut.note
    ),
    'what is wrong and what to do, for the agent'
  );
  const got = await c.read('get_approval', { id });
  t.deepEqual(
    said((got.approval ?? got).depreciationLeftOut),
    want,
    'get_approval'
  );
  const again = await c.requestFull(march);
  t.deepEqual(said(again.approval.depreciationLeftOut), want, 'asked again');
  t.equal(again.approval.id, id, 'the same approval: it did not go stale');
  t.equal(again.approval.contentHash, hash, 'not in the hash');
  t.notOk(
    JSON.stringify([page.snapshot, page.posting]).includes('TS-B'),
    'nor in what is signed'
  );
  t.deepEqual(
    said((await c.documentPage(march)).document.depreciationLeftOut),
    want,
    "the draft's page"
  );

  // The way out it names: the draft stays, the new one has only what missed.
  const second = await c.depreciation('2026-03');
  t.deepEqual(
    second.lines.map((l: Any) => l.asset),
    ['TS-B'],
    'drafted again: only TS-B'
  );
  t.deepEqual(await c.left(march), [], 'then the first is quiet');
  t.deepEqual(await c.left(second.journalEntry.name), [], 'and the second');

  const done = await c.decidePage(id);
  t.equal(done.approval.status, 'approved', 'it can be approved');
  await c.write('submit_document', { schemaName: JE, name: march });
  t.deepEqual(await c.left(march), [], 'posted: nothing');
});

test('a batch names each month that leaves one out, until it is decided', async (t) => {
  const c = await company(t, 'left-b');
  const march = await c.month('2026-03');
  const april = await c.month('2026-04');
  await c.add('TS-B', { inServiceDate: '2026-04-01' });
  const other = await c.draft('2026-04-30', byHand('5', 'TS-W'));
  const { batch } = await c.batch([april, march, other]);
  const read = await c.read('get_batch_approval', { id: batch.id });
  for (const [who, b] of [
    ['request_batch_approval', batch],
    ['get_batch_approval', read],
  ] as const)
    t.deepEqual(
      b.depreciationsLeftOut?.map((d: Any) => d.name),
      [april],
      who
    );
  const page = await c.batchPage(batch.id);
  t.deepEqual(
    page.depreciationsLeftOut?.map((d: Any) => [
      d.name,
      said(d.depreciationLeftOut),
    ]),
    [[april, [['TS-B', 'missing', '1000000.00', []]]]],
    'April only: in March it was not in use yet, and the third is no month’s depreciation'
  );
  // In the draft, though for less than is due now: not left out. What
  // changed is said by the fixed asset warnings (testFixedAssetBasis246c).
  await c.setAsset('TS-W', { cost: '240000000' });
  t.deepEqual(
    (await c.left(april)).map((a: Any) => a[0]),
    ['TS-B'],
    'an asset in the draft is not named'
  );
  await c.setAsset('TS-W', { cost: '120000000' });
  await c.decidePage(batch.id, 'reject');
  t.notOk(
    'depreciationsLeftOut' in (await c.batchPage(batch.id)),
    'decided: nothing'
  );
});

test('quiet where leaving it out is right', async (t) => {
  const c = await company(t, 'left-q');
  const march = await c.month('2026-03');
  await c.post(march);
  await c.add('TS-NEW', { inServiceDate: '2026-06-01' });
  await c.add('TS-DONE', { usefulLifeMonths: 1 });
  await c.post(await c.month('2026-03'));
  await c.add('TS-SOLD');
  await c.post(await c.dispose('TS-SOLD', '2026-03-31'));
  const april = await c.month('2026-04');
  t.deepEqual(
    await c.left(april),
    [],
    'not in use yet, fully depreciated, disposed of: April is quiet'
  );
  // The condition is real: moved into use, the first one is named.
  await c.setAsset('TS-NEW', { inServiceDate: '2026-04-01' });
  t.deepEqual(await c.left(april), [['TS-NEW', 'missing', '1000000.00', []]]);
});

test('a drafted disposal, a later entry and a later posted disposal each say so', async (t) => {
  const c = await company(t, 'left-k');
  const march = await c.month('2026-03');
  // Its disposal is only a draft, dated in the month.
  await c.add('TS-D');
  const disposal = await c.dispose('TS-D', '2026-03-20');
  // Later entries hold March: 2,000,000 on 30 April.
  await c.add('TS-L');
  const later = await c.je('2026-04-30', byHand('2000000', 'TS-L'));
  const nextYear = await c.draft('2027-01-31', byHand('1000', 'TS-L'));
  // Disposed of in May, posted; its March was then cancelled.
  await c.add('TS-S');
  const hand = await c.je('2026-03-31', byHand('3000000', 'TS-S'));
  const sold = await c.dispose('TS-S', '2026-05-31');
  await c.post(sold);
  await c.cancel(hand);
  const got = (await c.left(march)) as Any[];
  t.deepEqual(
    got.map((a) => [a[0], a[1], a[3]]).sort(),
    [
      ['TS-D', 'disposalDrafted', [disposal]],
      ['TS-L', 'heldLater', [later, nextYear]],
      ['TS-S', 'soldLater', [sold]],
    ],
    'each with the entry to look at'
  );
  let refused: Any;
  try {
    await c.depreciation('2026-03');
  } catch (e) {
    refused = (e as Any).details;
  }
  t.equal(
    refused?.assetCode,
    'DEPRECIATION_BEFORE_DISPOSAL',
    'as the note says: the month can’t be drafted again'
  );
  const { depreciationLeftOut } = await withDepreciationLeftOut(c.fyo, {
    schemaName: JE,
    name: march,
  });
  t.notOk(
    depreciationLeftOut?.assets.some((a) => a.nextYear),
    'one of the entries is in the same year'
  );
  t.ok(
    /can't be drafted again for any asset: an accountant cancels/.test(
      depreciationLeftOut?.note ?? ''
    )
  );
  const { batch } = await c.batch([march, disposal]);
  t.deepEqual(
    (await c.batchPage(batch.id)).depreciationsLeftOut
      ?.flatMap((d: Any) => said(d.depreciationLeftOut).map((a: Any) => a[0]))
      .sort(),
    ['TS-L', 'TS-S'],
    'the disposal is decided in the same batch: TS-D is not left out'
  );
});

test('a later draft can be discarded, a posted entry not; in the next year both years are wrong', async (t) => {
  const c = await company(t, 'left-y');
  const december = await c.month('2026-12');
  await c.add('TS-Y');
  const view = async () =>
    (await withDepreciationLeftOut(c.fyo, { schemaName: JE, name: december }))
      .depreciationLeftOut;
  const january = await c.month('2027-01');
  const drafted = await view();
  t.deepEqual(
    drafted?.assets.map((a) => [a.kind, a.amount, a.entries, a.nextYear]),
    [['draftedLater', '10000000.00', [january], true]],
    'ten months of 2026 in a January draft'
  );
  t.ok(
    /discard that draft, draft 2026-12 again.*next fiscal year/.test(
      drafted?.note ?? ''
    ),
    drafted?.note
  );
  await c.write('discard_draft', { schemaName: JE, name: january });
  t.deepEqual(
    said(await view()),
    [['TS-Y', 'missing', '10000000.00', []]],
    'as the words say: discarded, it can be drafted'
  );
  const again = await c.month('2026-12');
  t.equal(await view(), undefined, 'and then nothing is left out');
  await c.write('discard_draft', { schemaName: JE, name: again });
  await c.je('2027-01-31', byHand('5000000', 'TS-Y'));
  await c.draft('2027-02-28', byHand('7000000', 'TS-Y'));
  t.deepEqual(
    (await view())?.assets.map((a) => [a.kind, a.nextYear]),
    [['heldLater', true]],
    'one is posted: the accountant'
  );
});

test('a month written by hand, a cancel, a rejection, and books it can’t read', async (t) => {
  const c = await company(t, 'left-h');
  await c.add('TS-B');
  const byAgent = await c.write('create_draft_journal_entry', {
    date: '2026-03-31',
    entryType: 'Depreciation Entry',
    lines: byHand('2000000', 'TS-W'),
  });
  const want = [['TS-B', 'missing', '1000000.00', []]];
  t.deepEqual(said(byAgent.depreciationLeftOut), want, 'the draft’s answer');
  const one = { schemaName: JE, name: byAgent.name as string };
  for (const more of [{ action: 'cancel' }, { status: 'rejected' }])
    t.deepEqual(
      await withDepreciationLeftOut(c.fyo, { ...one, ...more }),
      {},
      JSON.stringify(more)
    );
  for (const [date, entryType] of [
    ['2026-03-30', 'Depreciation Entry'],
    ['2026-03-31', 'Journal Entry'],
  ]) {
    const d = await c.write('create_draft_journal_entry', {
      date,
      entryType,
      lines: byHand('1', 'TS-W'),
    });
    t.notOk('depreciationLeftOut' in d, `${date} ${entryType}: nothing`);
  }
  setFixedAssetWarningsFaultForTests((where) => {
    if (where === 'draft') throw new Error('unreadable');
  });
  try {
    t.deepEqual(await withDepreciationLeftOut(c.fyo, one), {}, 'no guess');
    const page = await c.approvalPage(await c.request(one.name));
    t.ok(page.fixedAssetWarningsUnavailable, 'and the page says so');
  } finally {
    setFixedAssetWarningsFaultForTests(null);
  }
});

test('restore the token', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
