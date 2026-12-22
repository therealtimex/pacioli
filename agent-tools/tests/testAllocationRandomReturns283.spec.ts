/**
 * Task al1 (#283): a bill's months drafted, posted, discarded and cancelled
 * in any order while parts of it are returned, on any day, and returns are
 * cancelled. After every step the answers are held against this file's own
 * arithmetic (month by month, never sourceReturns.ts).
 *
 * At the end what is booked too much is taken back and the months are drafted
 * in order: exactly what is left is booked, and the account ties.
 *
 * Seeds 283001–283004, 28 steps each; AL1_SEEDS="1,2" runs others.
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { approvalsPostingGate } from '../postingGate';
import { linesOf } from './allocationCompany';
import { Any } from './fa3Company';
import { M, returnsCompany } from './returnsCompany';

const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;

const SEEDS = (process.env.AL1_SEEDS ?? '283001,283002,283003,283004')
  .split(',')
  .map(Number);
const STEPS = 28;
const MONTHS = ['03', '04', '05', '06', '07', '08', '09'].map(
  (m) => `2026-${m}`
);

function rng(seed: number) {
  let x = seed >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let r = Math.imul(x ^ (x >>> 15), 1 | x);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

interface Back {
  name: string;
  date: string;
  amount: number;
}
interface Entry {
  name: string;
  month: string;
  amount: number;
  posted: boolean;
}

for (const seed of SEEDS)
  test(`returns in any order, seed ${seed}`, async (t) => {
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    t.teardown(() => fyo.close());
    const next = rng(seed);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)];
    const c = await returnsCompany(fyo, next() < 0.4);
    const quantity = 5 + Math.floor(next() * 8);
    const months = 3 + Math.floor(next() * 4);
    const total = quantity * M;
    const bill = await c.invoice('2026-03-02', quantity);
    await c.plan('A', bill, { months });
    let backs: Back[] = [];
    let entries: Entry[] = [];

    const gone = () => backs.reduce((a, b) => a + b.amount, 0);
    const left = () => total - gone();
    /** What the schedule has given by the end of each of MONTHS. */
    const given = (): number[] => {
      const each = MONTHS.map((_, i) =>
        i < months - 1
          ? Math.round(total / months)
          : i === months - 1
          ? total - Math.round(total / months) * (months - 1)
          : 0
      );
      let whole = total;
      for (const b of [...backs].sort((x, y) => (x.date < y.date ? -1 : 1))) {
        whole -= b.amount;
        const first = MONTHS.indexOf(b.date.slice(0, 7));
        if (first >= months) continue;
        let rest = each.slice(0, first).reduce((x, y) => x + y, 0);
        rest = Math.max(0, whole - rest);
        const one = Math.round(rest / (months - first));
        for (let i = first; i < months; i++) {
          each[i] = i === months - 1 ? rest : Math.min(one, rest);
          rest -= each[i];
        }
      }
      let sum = 0;
      return each.map((x) => {
        sum += x;
        return Math.min(sum, left());
      });
    };
    const posted = () =>
      entries.reduce((a, e) => (e.posted ? a + e.amount : a), 0);
    const upTo = (month: string) =>
      entries.reduce((a, e) => (e.month <= month ? a + e.amount : a), 0);

    const draft = async (month: string) => {
      const plan = given();
      const from = MONTHS.indexOf(month);
      const rooms = MONTHS.slice(from).map((m, i) => plan[from + i] - upTo(m));
      const stuck = posted() > left() || left() === 0;
      const want = stuck ? 0 : Math.max(0, Math.min(...rooms));
      const out = await c.allocate(month);
      t.deepEqual(
        linesOf(out),
        want ? [['A', want]] : [],
        `${month}: ${want} (left ${left()})`
      );
      if (from < months && backs.length)
        t.deepEqual(
          (out.returned ?? []).map((x: Any) => [x.state, Number(x.left)]),
          [
            [
              posted() > left()
                ? 'too-much-booked'
                : left() === 0
                ? 'nothing-left'
                : 'reduced',
              left(),
            ],
          ],
          `${month}: and it is named`
        );
      if (out.journalEntry)
        entries.push({
          name: out.journalEntry.name,
          month,
          amount: want,
          posted: false,
        });
    };
    const discard = async (e: Entry) => {
      await c.discard(e.name);
      entries = entries.filter((x) => x !== e);
    };
    const submit = async (e: Entry) => {
      const over = posted() + e.amount > left();
      let said = '';
      try {
        await c.post(e.name);
        e.posted = true;
      } catch (error) {
        said = (error as Error).message;
      }
      t.equal(
        Boolean(said),
        over,
        `${e.month} ${over ? 'refused' : 'posted'}: ${said.slice(0, 60)}`
      );
      if (said) await discard(e);
    };
    const cancel = async (e: Entry) => {
      await c.cancel(e.name);
      entries = entries.filter((x) => x !== e);
    };
    const ties = async (what: string) => {
      const v = await c.at('2026-12-31');
      t.deepEqual(
        [Number(v.schedules[0].remaining), v.ties],
        [Math.max(0, left() - posted()), posted() <= left()],
        `${what}: what remains, and whether it ties`
      );
    };

    for (let i = 0; i < STEPS; i++) {
      const dice = next();
      const drafts = entries.filter((e) => !e.posted);
      const done = entries.filter((e) => e.posted);
      const free = quantity - gone() / M;
      if (dice < 0.45) await draft(pick(MONTHS));
      else if (dice < 0.65 && drafts.length) await submit(pick(drafts));
      else if (dice < 0.72 && drafts.length) await discard(pick(drafts));
      else if (dice < 0.78 && done.length) await cancel(pick(done));
      else if (dice < 0.93 && free > 0) {
        const q =
          1 + Math.floor(next() * Math.min(free, next() < 0.2 ? 99 : 3));
        // Each on a day of its own, so that their order is certain.
        const day = String(3 + ((i * 5) % 24)).padStart(2, '0');
        const date = `${pick(MONTHS)}-${day}`;
        if (backs.some((b) => b.date === date)) continue;
        const name = await c.giveBack(bill, date, q);
        backs.push({ name, date, amount: q * M });
        await ties(`${q} returned on ${date}`);
      } else if (backs.length) {
        const b = pick(backs);
        await c.takeBack(b.name);
        backs = backs.filter((x) => x !== b);
        await ties(`the return of ${b.date} cancelled`);
      }
    }
    for (const e of [...entries]) await (e.posted ? cancel(e) : discard(e));
    for (const m of MONTHS) {
      await draft(m);
      for (const e of entries.filter((x) => !x.posted)) await submit(e);
    }
    t.equal(posted(), left(), 'in order: exactly what is left');
    await ties('at the end');
  });

test('restore the token', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
