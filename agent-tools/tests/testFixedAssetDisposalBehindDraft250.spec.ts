/**
 * Task al1 (#250, fa5's follow-up 8, the verifier's pin E2): an earlier
 * disposal DRAFT in front of the posted disposal must not hide it. The month
 * is still refused, naming the posted one. A reading of only the first later
 * disposal would draft 2,000,000 for an asset already disposed of.
 *
 * Synthetic (shared rule 9): fa3Company's TS-W, 2,000,000 a month.
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { approvalsPostingGate } from '../postingGate';
import { Any, byHand, fa3Company } from './fa3Company';

const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;

test('a posted disposal behind an earlier disposal draft still refuses the month', async (t) => {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  t.teardown(() => fyo.close());
  const c = await fa3Company(fyo, 'al1-e2');
  const dispose = async (date: string) =>
    (
      await c.write('create_draft_asset_disposal', {
        asset: 'TS-W',
        date,
        gainAccount: '711',
        lossAccount: '811',
      })
    ).journalEntry.name as string;
  // 6,000,000 by 31 March: neither disposal needs a catch-up line, so both
  // can be drafted.
  const hand = await c.je('2026-03-31', byHand('6000000', 'TS-W'));
  await dispose('2026-04-15');
  const posted = await dispose('2026-05-31');
  await c.post(posted);
  await c.cancel(hand);
  let out: Any;
  try {
    out = await c.depreciation('2026-03');
  } catch (e) {
    out = (e as Any).details;
  }
  t.deepEqual(
    [out.assetCode, out.assets?.[0]?.asset, out.assets?.[0]?.disposal?.entry],
    ['DEPRECIATION_BEFORE_DISPOSAL', 'TS-W', posted],
    'refused, naming the posted disposal'
  );
});

test('restore the token', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
