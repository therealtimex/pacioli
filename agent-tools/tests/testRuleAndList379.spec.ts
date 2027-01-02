/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 379: goods came in at two prices; then bills, debit notes, goods
 * returns and sales in any order, from a fixed seed. After each document,
 * "received, not yet billed" is the goods kept without a bill, and what Month
 * end names as waiting: nothing on the account that nobody names. And what a
 * debit note is for waits for goods at its own price, not for others that no
 * bill was for. Synthetic (shared rule 9).
 */
import { waitingNotes } from 'models/inventory/waitingNotes';
import type { WaitingNote } from 'models/inventory/waitingNotes';
import test from 'tape';
import { company, METHODS } from './linePrices358';
import type { Country } from './linePrices358';

type Any = any;
const PRICES = [100, 80];
const RUNS = 9;
const near = (a: number, b: number) => Math.abs(a - b) < 0.09;

/** The papers' own sums, by price: 0 at 100, 1 at 80. */
class Papers {
  /** Here, with no bill for them. */
  kept: number[];
  /** Went back, and no bill was for them. */
  free = [0, 0];
  /** Went back after their bill, with no debit note yet. */
  back = [0, 0];
  /** On a debit note, and not back yet. */
  waits = [0, 0];
  /** Units left at each price, as the documents say it. */
  units: number[];
  /** What the goods left are worth more than by the returns' own prices. */
  moved = 0;

  constructor(came: number[]) {
    this.kept = [...came];
    this.units = [...came];
  }

  /** Those that a bill was for, and a debit note, at different prices. */
  private meet() {
    for (const p of [0, 1]) {
      const o = 1 - p;
      const n = Math.min(this.waits[p], this.back[o]);
      this.waits[p] -= n;
      this.back[o] -= n;
      this.units[p] -= n;
      this.units[o] += n;
      this.moved += n * (PRICES[o] - PRICES[p]);
    }
  }

  bill(p: number, n: number) {
    const gone = Math.max(0, n - this.kept[p]);
    this.kept[p] -= n - gone;
    this.free[p] -= gone;
    this.back[p] += gone;
    this.meet();
  }

  note(p: number, n: number) {
    const own = Math.min(n, this.back[p]);
    this.back[p] -= own;
    const others = Math.min(n - own, this.free[p]);
    this.free[p] -= others;
    this.kept[p] += others;
    this.waits[p] += n - own - others;
    this.meet();
  }

  goBack(p: number, n: number) {
    this.units[p] -= n;
    const own = Math.min(n, this.waits[p]);
    this.waits[p] -= own;
    const without = Math.min(n - own, this.kept[p]);
    this.kept[p] -= without;
    this.free[p] += without;
    this.back[p] += n - own - without;
    this.meet();
  }

  private worth(units: number[]) {
    return units.reduce((a, n, p) => a + n * PRICES[p], 0);
  }
  get open() {
    return this.worth(this.kept);
  }
  get account() {
    return this.open + this.worth(this.waits) - this.worth(this.back);
  }
}

/**
 * What waits for certain, and what the list asks about: as many went back at
 * the note's price, and may be its goods.
 */
const named = (list: WaitingNote[]) => {
  const out = { sure: 0, asked: 0 };
  for (const x of list) {
    const all = x.goods.reduce((s, g) => s + g.units, 0);
    const same = x.others.reduce((s, o) => s + (o.isSame ? o.units : 0), 0);
    const asked = (x.amount.float * same) / all;
    out.sure += x.amount.float - asked;
    out.asked += asked;
  }
  return out;
};

const SETS: [Country, typeof METHODS[number], number][] = [
  ['Vietnam', 'FIFO', 1],
  ['Vietnam', 'MovingAverage', 2],
  ['United States', 'MovingAverage', 3],
  ['Singapore', 'FIFO', 4],
];
for (const [country, method, seed] of SETS)
  test(`379: the account and the list, ${country}, ${method}`, async (t) => {
    let x = seed * 7919 + 17;
    const rnd = () =>
      (x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
    const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    let checked = 0;
    let held = 0;
    let refused = 0;
    let ranged = 0;
    for (let run = 0; run < RUNS; run++) {
      const c: Any = await company(country, method);
      const came = [int(2, 6), int(2, 6)];
      await c.receive(came.map((n, p) => [n, PRICES[p]]));
      const papers = new Papers(came);
      const bills: { bill: Any; p: number; left: number }[] = [];
      const sent = [0, 0];
      const billed = [0, 0];
      const story = [`in ${came.join(', ')}`];
      let here = came[0] + came[1];
      let noted = 0;
      let isAgain = false;
      for (let i = 0; i < 9; i++) {
        const [what, p] = [rnd(), int(0, 1)];
        if (what < 0.3) {
          const n = int(0, papers.kept[p] + papers.free[p]);
          const rest = came[0] + came[1] - billed[0] - billed[1] - n;
          const gone = [...papers.free, ...papers.back].reduce((a, b) => a + b);
          // The last bill leaves out what went back: another rule.
          if (!n || rest === gone) continue;
          // Vietnam, beside a debit note: no more than is here without a bill,
          // whatever its price (billedAgain.ts). The rest is refused.
          const open = rest + n + noted - sent[0] - sent[1];
          if (country === 'Vietnam' && noted && n > open) {
            const said = await c.bill([[n, PRICES[p]]]).then(
              () => 'posted',
              (e: Error) => e.message
            );
            refused++;
            if (!said.includes(`has ${Math.max(0, open)} left`))
              t.fail(`${said}: ${story.join('; ')}; bill ${n} at ${PRICES[p]}`);
            continue;
          }
          const bill = await c.bill([[n, PRICES[p]]]);
          bills.push({ bill, p, left: n });
          // For the credited goods again, or for others? The papers can't say.
          isAgain ||= noted > 0;
          billed[p] += n;
          papers.bill(p, n);
          story.push(`bill ${n} at ${PRICES[p]}`);
        } else if (what < 0.55) {
          const its = bills.find((b) => b.left);
          if (!its) continue;
          const n = int(1, its.left);
          await c.credit(its.bill, [n]);
          its.left -= n;
          noted += n;
          papers.note(its.p, n);
          story.push(`note ${n} at ${PRICES[its.p]}`);
        } else if (what < 0.85) {
          const n = Math.min(here, came[p] - sent[p], int(1, 3));
          if (!n) continue;
          await c.send([[n, PRICES[p]]]);
          sent[p] += n;
          here -= n;
          papers.goBack(p, n);
          story.push(`back ${n} at ${PRICES[p]}`);
        } else if (here > 1) {
          const n = int(1, here - 1);
          await c.sell(n);
          here -= n;
          story.push(`sell ${n}`);
        }
        // More at a price are gone than came in at it: nothing tells whose.
        if (papers.units.some((n) => n < 0)) break;
        const [stock, cost, account] = await c.now();
        const list = await waitingNotes(c.fyo, '2026-12-31');
        const { sure, asked } = named(list.notes);
        const said =
          papers.open +
          sure -
          list.backs.reduce((a, b) => a + b.amount.float, 0);
        // Then it can be any of those asked about too; else none of them.
        const isNamed =
          near(-account, said) ||
          (isAgain && -account > said && -account < said + asked + 0.09);
        if (isNamed && !near(-account, said)) ranged++;
        const worth =
          came.reduce((a, n, k) => a + (n - sent[k]) * PRICES[k], 0) +
          papers.moved;
        checked++;
        if (papers.waits.some(Boolean) && papers.free.some(Boolean)) held++;
        if (
          near(-account, papers.account) &&
          isNamed &&
          near(stock + cost, worth)
        )
          continue;
        const of = `account ${-account}, papers ${
          papers.account
        }, list ${said} and ${asked} asked, goods ${
          stock + cost
        }, papers ${worth}`;
        t.fail(`${of}: ${story.join('; ')}`);
        break;
      }
      await c.close();
    }
    t.ok(checked > 25, `${checked} documents checked`);
    t.comment(
      `${refused} bills for more than is here refused; ${ranged} times some of what the list asks about waits`
    );
    t.ok(held > 0, `${held} times a note waited beside others gone back`);
  });
