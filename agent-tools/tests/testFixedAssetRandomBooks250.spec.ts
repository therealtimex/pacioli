/**
 * Task fa5 (#250): months drafted, posted, discarded, cancelled, matched and
 * asked again in any order, with entries and reversals by hand and disposals.
 *
 * After every draft the tool makes, against arithmetic of this file's own
 * (never depreciationDue):
 * - each asset gets exactly what every month end from the month on leaves
 *   room for, or is named (`coveredLater`, `disposalDrafts`), or the month is
 *   refused for a posted disposal;
 * - no month end is above the schedule because of the draft;
 * - the draft's own approval has nothing to say about its basis.
 * Drafting the months in date order afterwards ends exactly on the schedule,
 * or where more was booked already, exactly there.
 *
 * Seeds 250001–250006, 45 steps each; FA5_SEEDS="1,2" runs others.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { withFixedAssetWarnings } from '../fixedAssetDraftWarnings';
import { approvalsPostingGate } from '../postingGate';
import { Any, byHand, fa3Company } from './fa3Company';

const SEEDS = (
  process.env.FA5_SEEDS ?? '250001,250002,250003,250004,250005,250006'
)
  .split(',')
  .map(Number);
const STEPS = 45;
const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;

const MONTHS = ['03', '04', '05', '06', '07', '08'].map((m) => `2026-${m}`);
const lastDay = (month: string) =>
  new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
const endOf = (month: string) => `${month}-${lastDay(month)}`;
const ENDS = MONTHS.map(endOf);

/** Each asset: depreciable, life, opening, in service on a month's 1st. */
const ASSETS = {
  // 2,000,000 a month (the shared company's own).
  'TS-W': { rest: 120000000, life: 60, opening: 0, from: 3 },
  // Brought in at 28 February; the rest over 58 months.
  'R-OPEN': { rest: 58000000, life: 58, opening: 2000000, from: 3 },
  // Fully depreciated in July, short of its residual value.
  'R-SHORT': { rest: 9000000, life: 5, opening: 0, from: 3 },
} as const;
type Asset = keyof typeof ASSETS;
const CODES = Object.keys(ASSETS) as Asset[];

/** The schedule to a date, worked out here: days in use, straight line. */
function schedule(asset: Asset, date: string): number {
  const a = ASSETS[asset];
  const month = +date.slice(5, 7);
  const elapsed =
    month - a.from + +date.slice(8, 10) / lastDay(date.slice(0, 7));
  return (
    a.opening +
    Math.round((a.rest * Math.min(Math.max(elapsed, 0), a.life)) / a.life)
  );
}

function rng(seed: number) {
  let x = seed >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let r = Math.imul(x ^ (x >>> 15), 1 | x);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Over all seeds run: how often each kind of answer came up. */
const totals: Record<string, number> = {};

for (const seed of SEEDS)
  test(`any order, seed ${seed}`, async (t) => {
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    const c = await fa3Company(fyo, `fa5r${seed}`);
    const next = rng(seed);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)];
    const machine = {
      name: 'Máy thử',
      assetAccount: '2111',
      accumulatedDepreciationAccount: '2141',
      depreciationExpenseAccount: '6422',
    };
    await c.write('create_fixed_asset', {
      ...machine,
      code: 'R-SHORT',
      inServiceDate: '2026-03-01',
      cost: '10000000',
      residualValue: '1000000',
      usefulLifeMonths: 5,
    });
    await c.je('2026-01-02', [
      { account: '2111', debit: '60000000' },
      { account: '1121-07', credit: '60000000' },
    ]);
    await c.je('2026-02-28', byHand('2000000'));
    await c.write('create_fixed_asset', {
      ...machine,
      code: 'R-OPEN',
      inServiceDate: '2026-01-01',
      cost: '60000000',
      usefulLifeMonths: 60,
      openingDate: '2026-02-28',
      openingAccumulatedDepreciation: '2000000',
      remainingLifeMonths: 58,
    });

    const matched = new Map<string, { asset: Asset; amount: number }>();
    /** The books as this file reads them. */
    const books = async () => {
      const rows = (await c
        .knex('JournalEntryAccount as l')
        .join('JournalEntry as e', 'e.name', 'l.parent')
        .select(
          'e.name as name',
          'e.date as date',
          'e.submitted as submitted',
          'e.cancelled as cancelled',
          'l.account as account',
          'l.debit as debit',
          'l.credit as credit',
          'l.fixedAsset as asset'
        )) as Any[];
      const live = rows.filter((r) => !r.cancelled);
      const day = (d: unknown) => String(d).slice(0, 10);
      const booked: { asset: Asset; date: string; amount: number }[] = live
        .filter((r) => r.asset && r.account === c.acc('6422'))
        .map((r) => ({
          asset: r.asset,
          date: day(r.date),
          amount: Number(r.debit ?? 0) - Number(r.credit ?? 0),
        }));
      for (const [name, m] of matched) {
        const e = live.find((r) => r.name === name);
        if (e) booked.push({ ...m, date: day(e.date) });
      }
      const disposals = live
        .filter(
          (r) => r.asset && r.account === c.acc('2111') && Number(r.credit) > 0
        )
        .map((r) => ({
          asset: r.asset as Asset,
          date: day(r.date),
          entry: r.name as string,
          posted: Boolean(r.submitted),
        }))
        .sort((x, y) => (x.date < y.date ? -1 : 1));
      const names = (posted: boolean) => [
        ...new Set(
          live
            .filter(
              (r) =>
                Boolean(r.submitted) === posted && day(r.date) > '2026-03-01'
            )
            .map((r) => r.name as string)
        ),
      ];
      const of = (asset: Asset, end: string) => {
        const d = disposals.find((x) => x.asset === asset);
        return (
          schedule(asset, d && d.date < end ? d.date : end) -
          booked.reduce<number>(
            (s, b) => (b.asset === asset && b.date <= end ? s + b.amount : s),
            ASSETS[asset].opening
          )
        );
      };
      return {
        disposals,
        drafts: names(false),
        posted: names(true),
        /** Schedule less booked at a month's end (below 0: above it). */
        room: of,
      };
    };

    const seen = {
      drafted: 0,
      partly: 0,
      covered: 0,
      disposal: 0,
      refused: 0,
      guard: 0,
    };
    /** Draft a month and check the answer against the books before it. */
    const draftMonth = async (month: string) => {
      const what = `seed ${seed}, ${month}`;
      const end = endOf(month);
      const from = ENDS.slice(MONTHS.indexOf(month));
      const was = await books();
      const want = { lines: {}, covered: [], disposal: [], refused: [] } as {
        lines: Record<string, number>;
        covered: string[];
        disposal: string[];
        refused: string[];
      };
      for (const a of CODES) {
        const own = was.disposals.filter((d) => d.asset === a);
        const by = own.filter((d) => d.date <= end);
        if (by.length) {
          if (!by.some((d) => d.posted)) want.disposal.push(a);
          continue;
        }
        const due = was.room(a, end);
        const missing = Math.min(...from.map((e) => was.room(a, e)));
        if (due <= 0) continue;
        if (missing <= 0) want.covered.push(a);
        else if (own.some((d) => d.posted)) want.refused.push(a);
        else want.lines[a] = missing;
      }
      let out: Any;
      try {
        out = await c.depreciation(month);
      } catch (err) {
        const details = (err as Any).details ?? {};
        if (details.assetCode !== 'DEPRECIATION_BEFORE_DISPOSAL') throw err;
        seen.refused++;
        t.deepEqual(
          details.assets.map((a: Any) => a.asset).sort(),
          want.refused.sort(),
          `${what}: refused for a posted disposal`
        );
        return details.assets.map((a: Any) => a.disposal.entry) as string[];
      }
      t.deepEqual(
        [
          want.refused,
          Object.fromEntries(
            out.lines.map((l: Any) => [l.asset, Number(l.amount)])
          ),
          (out.coveredLater ?? []).map((a: Any) => a.asset).sort(),
          (out.disposalDrafts ?? []).map((a: Any) => a.asset).sort(),
        ],
        [[], want.lines, want.covered.sort(), want.disposal.sort()],
        `${what}: drafted, named and left out as the books say`
      );
      const now = await books();
      t.deepEqual(
        out.lines.flatMap((l: Any) =>
          from
            .filter((e) => now.room(l.asset, e) < 0)
            .map((e) => [l.asset, e, now.room(l.asset, e)])
        ),
        [],
        `${what}: no month end above the schedule because of it`
      );
      seen.drafted += out.lines.length;
      seen.partly += out.lines.filter((l: Any) => l.words).length;
      seen.covered += want.covered.length;
      seen.disposal += want.disposal.length;
      if (out.journalEntry) {
        const read = (await withFixedAssetWarnings(fyo, {
          schemaName: 'JournalEntry',
          name: out.journalEntry.name,
        })) as Any;
        t.deepEqual(
          (read.fixedAssetWarnings ?? []).filter(
            (w: Any) => w.code === 'DEPRECIATION_BASIS_CHANGED'
          ),
          [],
          `${what}: its approval agrees`
        );
      }
      return [];
    };
    /** Today's guards may refuse a step; anything else is a failure. */
    const guarded = async (run: () => Promise<unknown>) => {
      try {
        await run();
      } catch (err) {
        if (!(err as Any).code || (err as Any).code === 'INTERNAL_ERROR')
          throw err;
        seen.guard++;
      }
    };
    const anyDay = () => {
      const m = pick(MONTHS);
      return next() < 0.5
        ? endOf(m)
        : `${m}-${String(1 + Math.floor(next() * lastDay(m))).padStart(
            2,
            '0'
          )}`;
    };
    const amount = () => String((1 + Math.floor(next() * 5)) * 200000);

    for (let i = 0; i < STEPS; i++) {
      const roll = next();
      const now = await books();
      if (roll < 0.4) await draftMonth(pick(MONTHS));
      else if (roll < 0.48) {
        if (now.drafts.length) await guarded(() => c.post(pick(now.drafts)));
      } else if (roll < 0.6) {
        if (now.drafts.length)
          await guarded(() =>
            c.write('discard_draft', {
              schemaName: 'JournalEntry',
              name: pick(now.drafts),
            })
          );
      } else if (roll < 0.72) {
        if (now.posted.length) await guarded(() => c.cancel(pick(now.posted)));
      } else if (roll < 0.78)
        await guarded(() => c.draft(anyDay(), byHand(amount(), pick(CODES))));
      else if (roll < 0.83) {
        const [asset, v] = [pick(CODES), amount()];
        await guarded(() =>
          c.je(anyDay(), [
            { account: '2141', debit: v, fixedAsset: asset },
            { account: '6422', credit: v, fixedAsset: asset },
          ])
        );
      } else if (roll < 0.87) {
        const [asset, v, on] = [pick(CODES), amount(), anyDay()];
        const e = await c.je(on, byHand(v));
        await guarded(async () => {
          await c.match(on, e, asset);
          matched.set(e, { asset, amount: Number(v) });
        });
      } else {
        // A disposal: half the time the waiting drafts are posted first, as
        // the guard asks. Then it is posted and an earlier entry cancelled,
        // or an entry is drafted later in its month.
        const [asset, m] = [pick(CODES), pick(MONTHS.slice(2))];
        if (next() < 0.5)
          for (const d of now.drafts) await guarded(() => c.post(d));
        await guarded(async () => {
          const disposal = (
            await c.write('create_draft_asset_disposal', {
              asset,
              date: `${m}-15`,
              gainAccount: '711',
              lossAccount: '811',
            })
          ).journalEntry.name as string;
          if (next() < 0.5) {
            await c.draft(endOf(m), byHand(amount(), asset));
            return;
          }
          await c.post(disposal);
          const earlier = (await books()).posted.filter((n) => n !== disposal);
          if (earlier.length) await c.cancel(pick(earlier));
        });
      }
    }

    // The months in date order: where a posted disposal is in the way, it is
    // cancelled, as the refusal says.
    const last = ENDS[ENDS.length - 1];
    for (const month of MONTHS)
      for (let tries = 0; ; tries++) {
        const cancel = await draftMonth(month);
        if (!cancel.length) break;
        if (tries > 5) throw new Error('still refused');
        for (const e of new Set(cancel)) await c.cancel(e);
      }
    const end = await books();
    const short = CODES.map((a) => [a, end.room(a, last)] as const).filter(
      ([, r]) => r > 0
    );
    t.deepEqual(short, [], `seed ${seed}: nothing is missing at the end`);
    for (const [k, n] of Object.entries(seen)) totals[k] = (totals[k] ?? 0) + n;
    t.pass(`seed ${seed}: ${JSON.stringify(seen)}`);
    await fyo.close();
  });

if (!process.env.FA5_SEEDS)
  test('the seeds reach every kind of answer', (t) => {
    for (const k of ['drafted', 'partly', 'covered', 'disposal', 'refused'])
      t.ok(totals[k] > 0, `${k}: ${totals[k]} times`);
    t.end();
  });

test('restore the token', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
