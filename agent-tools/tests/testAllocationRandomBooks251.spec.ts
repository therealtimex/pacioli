/**
 * Task al1 (#251): allocations drafted, posted, discarded, cancelled and
 * asked again in any order, with entries by hand naming a schedule.
 *
 * After every draft, against arithmetic of this file's own (never
 * allocationDue): each schedule gets exactly what every month end from the
 * month on leaves room for, or is named (`coveredLater`), and no month end
 * is above the schedule because of the draft.
 *
 * At the end the months are drafted in date order: each schedule has
 * exactly its total (or stays above it, by a reversal by hand that was taken
 * back after a month had made up for it). Then every entry that isn't one month's own part is
 * taken back and the months are drafted again: each month has exactly its
 * own part.
 *
 * Seeds 251001–251006, 45 steps each; AL1_SEEDS="1,2" runs others.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { approvalsPostingGate } from '../postingGate';
import { allocationCompany } from './allocationCompany';
import { Any } from './fa3Company';

const SEEDS = (
  process.env.AL1_SEEDS ?? '251001,251002,251003,251004,251005,251006'
)
  .split(',')
  .map(Number);
const STEPS = 45;
const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;

const MONTHS = ['03', '04', '05', '06', '07', '08', '09'].map(
  (m) => `2026-${m}`
);
const lastDay = (month: string) =>
  new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
const endOf = (month: string) => `${month}-${lastDay(month)}`;

/** total, months, first month; PB-A and PB-B share 242. */
const SCHEDULES = {
  'DT-C': { total: 7000000, months: 6, from: 4, deferred: true },
  'PB-A': { total: 10000003, months: 7, from: 3, deferred: false },
  'PB-B': { total: 2000000, months: 3, from: 4, deferred: false },
} as const;
type Code = keyof typeof SCHEDULES;
const CODES = Object.keys(SCHEDULES) as Code[];

/** The schedule to a month's end, worked out here. */
function toEnd(code: Code, month: string): number {
  const s = SCHEDULES[code];
  const k = Math.max(0, +month.slice(5, 7) - s.from + 1);
  return k >= s.months ? s.total : Math.round(s.total / s.months) * k;
}
const ownPart = (code: Code, i: number) =>
  toEnd(code, MONTHS[i]) - (i ? toEnd(code, MONTHS[i - 1]) : 0);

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
    // A step that throws must not leave the company open: the run would hang.
    t.teardown(() => fyo.close());
    const c = await allocationCompany(fyo, `al1r${seed}`);
    const next = rng(seed);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)];
    for (const code of CODES) {
      const s = SCHEDULES[code];
      await c.schedule(
        code,
        String(s.total),
        s.months,
        { startMonth: `2026-0${s.from}` },
        s.deferred
      );
    }

    /** The books as this file reads them. */
    const books = async () => {
      const rows = (await c
        .knex('JournalEntryAccount as l')
        .join('JournalEntry as e', 'e.name', 'l.parent')
        .whereNotNull('l.allocationSchedule')
        .select(
          'e.name as name',
          'e.date as date',
          'e.submitted as submitted',
          'e.cancelled as cancelled',
          'l.account as account',
          'l.debit as debit',
          'l.credit as credit',
          'l.allocationSchedule as code'
        )) as Any[];
      const live = rows.filter((r) => !r.cancelled);
      const booked = live
        .filter((r) => [c.acc('6422'), c.acc('5113')].includes(r.account))
        .map((r) => ({
          code: r.code as Code,
          entry: r.name as string,
          posted: Boolean(r.submitted),
          month: String(r.date).slice(0, 7),
          amount:
            (Number(r.debit ?? 0) - Number(r.credit ?? 0)) *
            (r.account === c.acc('5113') ? -1 : 1),
        }));
      const names = (posted: boolean) => [
        ...new Set(
          booked.filter((b) => b.posted === posted).map((b) => b.entry)
        ),
      ];
      const upTo = (code: Code, month: string) =>
        booked.reduce(
          (sum, b) =>
            b.code === code && b.month <= month ? sum + b.amount : sum,
          0
        );
      return {
        booked,
        drafts: names(false),
        posted: names(true),
        /** Schedule less booked at a month's end (below 0: above it). */
        room: (code: Code, month: string) =>
          toEnd(code, month) - upTo(code, month),
      };
    };

    const seen = { drafted: 0, partly: 0, covered: 0, nothing: 0 };
    /** Draft a month and check the answer against the books before it. */
    const draftMonth = async (month: string) => {
      const what = `seed ${seed}, ${month}`;
      const from = MONTHS.slice(MONTHS.indexOf(month));
      const was = await books();
      const lines: Record<string, number> = {};
      const covered: string[] = [];
      const above: [string, number][] = [];
      for (const code of CODES) {
        // More booked than the whole total: named by that, whatever is due.
        const all = was.booked.filter((b) => b.code === code);
        const over =
          all.reduce((sum, b) => sum + b.amount, 0) - SCHEDULES[code].total;
        if (over > 0) {
          above.push([code, over]);
          continue;
        }
        const due = was.room(code, month);
        if (due <= 0) continue;
        const missing = Math.min(...from.map((m) => was.room(code, m)));
        if (missing > 0) lines[code] = missing;
        else covered.push(code);
      }
      const out = await c.allocate(month);
      t.deepEqual(
        [
          Object.fromEntries(
            out.lines.map((l: Any) => [l.schedule, Number(l.amount)])
          ),
          (out.coveredLater ?? []).map((x: Any) => x.schedule),
          (out.aboveTotal ?? []).map((x: Any) => [x.schedule, Number(x.above)]),
          Boolean(out.journalEntry),
        ],
        [lines, covered, above, Object.keys(lines).length > 0],
        `${what}: drafted and named as the books say`
      );
      const now = await books();
      t.deepEqual(
        Object.keys(lines).flatMap((code) =>
          from.filter((m) => now.room(code as Code, m) < 0)
        ),
        [],
        `${what}: no month end above the schedule because of it`
      );
      seen.drafted += out.lines.length;
      seen.partly += out.lines.filter((l: Any) => l.words).length;
      seen.covered += covered.length;
      if (!out.journalEntry) seen.nothing++;
    };
    /**
     * Reversals taken back, per schedule. A month drafted since made up for
     * the reversal, so undoing it leaves that much booked twice by hand: the
     * only way to be above the total here.
     */
    const undone: Record<Code, number> = { 'DT-C': 0, 'PB-A': 0, 'PB-B': 0 };
    /** Take an entry back: a draft is discarded, a posted one cancelled. */
    const takeBack = async (entry: string, posted: boolean) => {
      for (const b of (await books()).booked)
        if (b.entry === entry && b.amount < 0) undone[b.code] -= b.amount;
      return posted ? c.cancel(entry) : c.discard(entry);
    };

    for (let i = 0; i < STEPS; i++) {
      const roll = next();
      const now = await books();
      if (roll < 0.45) await draftMonth(pick(MONTHS));
      else if (roll < 0.6) {
        if (now.drafts.length) await c.post(pick(now.drafts));
      } else if (roll < 0.75) {
        if (now.drafts.length) await takeBack(pick(now.drafts), false);
      } else if (roll < 0.88) {
        if (now.posted.length) await takeBack(pick(now.posted), true);
      } else {
        // By hand, on a day in a month, never beyond what the schedule
        // leaves at its end: more than that is pinned on its own.
        const code = pick(['PB-A', 'PB-B'] as const);
        const month = pick(MONTHS);
        const room = Math.min(...MONTHS.map((m) => now.room(code, m)), 500000);
        const amount = next() < 0.3 ? -200000 : Math.max(room, 0);
        const day = 1 + Math.floor(next() * lastDay(month));
        if (amount)
          await c.byHandOn(
            code,
            `${month}-${String(day).padStart(2, '0')}`,
            amount,
            next() < 0.5
          );
      }
    }

    const last = MONTHS[MONTHS.length - 1];
    const before = await books();
    const above = CODES.map((code) => Math.min(0, before.room(code, last)));
    t.ok(
      CODES.every((code, i) => -above[i] <= undone[code]),
      `seed ${seed}: above the total only by reversals taken back ` +
        JSON.stringify({ above, undone })
    );
    for (const m of MONTHS) await draftMonth(m);
    const end = await books();
    t.deepEqual(
      CODES.map((code) => end.room(code, last)),
      above,
      `seed ${seed}: each schedule has exactly its total, or stays above it`
    );

    // An entry that isn't its month's own part for every schedule on it.
    const odd = new Map<string, boolean>();
    for (const code of CODES)
      MONTHS.forEach((m, i) => {
        const own = end.booked.filter((b) => b.code === code && b.month === m);
        if (own.length > 1 || (own[0]?.amount ?? 0) !== ownPart(code, i))
          for (const b of own) odd.set(b.entry, b.posted);
      });
    for (const [entry, posted] of odd) await takeBack(entry, posted);
    for (const m of MONTHS) await draftMonth(m);
    const own = await books();
    t.deepEqual(
      CODES.map((code) =>
        MONTHS.map((m) =>
          own.booked
            .filter((b) => b.code === code && b.month === m)
            .reduce((sum, b) => sum + b.amount, 0)
        )
      ),
      CODES.map((code) => MONTHS.map((_, i) => ownPart(code, i))),
      `seed ${seed}: each month has its own part (${odd.size} taken back)`
    );
    for (const [k, v] of Object.entries(seen)) totals[k] = (totals[k] ?? 0) + v;
    t.pass(`seed ${seed}: ${JSON.stringify(seen)}`);
  });

if (!process.env.AL1_SEEDS)
  test('the seeds reach every kind of answer', (t) => {
    for (const k of ['drafted', 'partly', 'covered', 'nothing'])
      t.ok(totals[k] > 0, `${k}: ${totals[k]} times`);
    t.end();
  });

test('restore the token', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
