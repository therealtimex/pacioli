/**
 * Issue 273: returns of points sales at random, in every order of events: each
 * posts what was approved, none is stuck, and together they give back exactly
 * the sale's money, points and worth. Seeded: the same sales every run.
 */
import { getApproval } from '../approvals';
import { getBatchItems } from '../batches';
import { books, gate, signed, why } from './pointsBooks';
import { closingTest as test, seeded } from './returnsWithin';
import type { Any } from './returnsWithin';

const WAYS = [
  'one by one',
  'one batch',
  'all approved first',
  'first cancelled before the rest post',
  'first cancelled after the second posted',
  'the second drafted after the first, then the first cancelled',
  'the first cancelled under an approved batch',
  'desk and till',
] as const;
const ROUNDS = Number(process.env.PT1_ROUNDS ?? 3);

for (const country of ['United States', 'Vietnam', 'India'])
  test(`issue 273: ${country}, returns at random`, async (t) => {
    const b = await books(country);
    const g = gate(b);
    const r = seeded(Number(process.env.PT1_SEED ?? 273));
    const { k } = b;
    const wrong: string[] = [];
    const count = { sales: 0, posted: 0, askedAgain: 0, moved: 0 };
    const [cash] = (await b.fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, accountType: 'Cash' },
    })) as Any[];
    const session = b.fyo.doc.getNewDoc('TillSession', {
      cashier: 'Mai',
      status: 'open',
      cashAccount: cash.name,
      openedAt: new Date(),
    });
    await session.sync();
    const load = async (name: string) => {
      b.fyo.doc.removeFromCache('SalesInvoice', name);
      return (await b.fyo.doc.getDoc('SalesInvoice', name)) as Any;
    };

    for (let n = 0; n < ROUNDS * WAYS.length; n++) {
      const way = WAYS[n % WAYS.length];
      const items = r.of([['A'], ['A'], ['A', 'B']]).map((item) =>
        b.line(r.int(3, 5), {
          item,
          rate: b.fyo.pesa(
            country === 'Vietnam' ? r.int(550, 90000) : r.int(55, 9000) / 100
          ),
          tax: r.of(['T10', 'T5', null]),
        })
      ) as Any[];
      const extra = r.int(0, 3)
        ? {}
        : { discountPercent: r.of([3, 10]), discountAfterTax: !r.int(0, 1) };
      const party = await b.customer(20000 * k);
      const open = await b.draftSale(party, 0, items, {
        ...extra,
        redeemLoyaltyPoints: false,
      });
      const whole = Math.floor(open.grandTotal.float / k);
      const points = Math.max(
        1,
        Math.min(whole, 2900, r.of([r.int(1, 12), Math.ceil(whole / 2), whole]))
      );
      const label = `${country}, ${way}, #${n}: ${points} points`;
      const unsold = await why(async () => {
        await open.set('redeemLoyaltyPoints', true);
        await open.set('loyaltyPoints', points);
        await open.sync();
        await open.submit();
      });
      if (unsold) continue; // Fewer goods than a point is worth.
      const sale = open;
      count.sales++;
      // Some of the points left are spent before anything comes back.
      if (!r.int(0, 2)) await b.sell(party, 50, [b.line(1)]);

      const left = items.map((i) => i.quantity as number);
      const back = async (take: number[], till = false) => {
        const ret = await b.draft(sale, take);
        if (till) {
          await ret.set('tillSession', session.name);
          await ret.sync();
        }
        take.forEach((q, i) => (left[i] -= q));
        const name = ret.name as string;
        b.fyo.doc.removeFromCache('SalesInvoice', name);
        return { name, take, till, was: (await g.figures(name)).of };
      };
      type Back = Awaited<ReturnType<typeof back>>;
      const one = () => left.map((_, i) => (i ? r.int(0, 1) : 1));
      const approved = async (name: string) => {
        const id = await g.ask(name);
        await g.decide(id);
        return signed((await getApproval(b.fyo, id))!.snapshot);
      };
      const check = async (d: Back, was: number[]) => {
        const { posted, of } = await g.figures(d.name);
        if (!posted) return false;
        count.posted++;
        if (String(of) !== String(d.was)) count.moved++;
        if (String(of) !== String(was))
          wrong.push(`${label}: ${d.name} posted ${of}, approved ${was}`);
        return true;
      };
      /** Asked for now, approved and posted: this always works. */
      const through = async (d: Back) => {
        if (d.till) return void (await (await load(d.name)).submit());
        const no = await why(async () => {
          const was = await approved(d.name);
          await g.post(d.name);
          await check(d, was);
        });
        if (no) wrong.push(`${label}: ${d.name} is stuck: ${no.slice(0, 200)}`);
      };
      /** Approved before: posts exactly that, or is refused as out of date. */
      const held = async (d: Back, was: number[]) => {
        const no = await why(() => g.post(d.name));
        if (await check(d, was)) return;
        if (
          !no.includes(`another return of ${sale.name} changed`) &&
          !no.includes(`other returns of ${sale.name} changed`)
        )
          wrong.push(`${label}: ${d.name}: ${no.slice(0, 200)}`);
        count.askedAgain++;
        await through(d);
      };
      const cancel = async (d: Back) => {
        await (await load(d.name)).cancel();
        d.take.forEach((q, i) => (left[i] += q));
      };
      const batch = async (of: Back[]) => {
        const id = await g.askBatch(of.map((d) => d.name));
        await g.decideBatch(id);
        const were = (await getBatchItems(b.fyo, id)).map((i) =>
          signed(i.snapshot)
        );
        return { id, were };
      };

      const first = await back(one());
      if (
        way === 'the second drafted after the first, then the first cancelled'
      ) {
        await through(first);
        const second = await back([...left]);
        const was = await approved(second.name);
        await cancel(first);
        await held(second, was);
      } else {
        // A desk return waits for one the till has paid back: it posts before
        // that one is rung up, or after it posts.
        const till = way === 'desk and till';
        const before = till && !!r.int(0, 1);
        if (before) await through(first);
        const second = await back(one(), till);
        const third = await back(r.int(0, 1) ? one() : [...left]);
        const all = [first, second, third];
        if (way === 'one by one') for (const d of all) await through(d);
        else if (till)
          for (const d of before ? [second, third] : [second, third, first])
            await through(d);
        else if (way === 'one batch') {
          const { id, were } = await batch(all);
          const { result } = await g.postBatch(id);
          if (result.stoppedAt)
            wrong.push(`${label}: stopped: ${result.stoppedAt.error}`);
          for (const [i, d] of all.entries()) await check(d, were[i]);
        } else if (way === 'the first cancelled under an approved batch') {
          await through(first);
          const { id, were } = await batch([second, third]);
          await cancel(first);
          await why(() => g.postBatch(id));
          for (const [i, d] of [second, third].entries())
            if (!(await check(d, were[i]))) {
              count.askedAgain++;
              await through(d);
            }
        } else if (way === 'all approved first') {
          const were = [];
          for (const d of all) were.push(await approved(d.name));
          for (const [i, d] of all.entries()) await held(d, were[i]);
        } else {
          await through(first);
          const later = way.startsWith('first cancelled after');
          if (later) await through(second);
          const rest = later ? [third] : [second, third];
          const were = [];
          for (const d of rest) were.push(await approved(d.name));
          await cancel(first);
          for (const [i, d] of rest.entries()) await held(d, were[i]);
        }
      }
      if (left.some((q) => q > 0)) await through(await back([...left]));

      const rows = (await b.fyo.db.getAllRaw('SalesInvoice', {
        fields: ['name', 'cancelled'],
        filters: { returnAgainst: sale.name, submitted: true },
      })) as Any[];
      const total = [0, 0, 0];
      for (const { name } of rows.filter((x) => !x.cancelled)) {
        const { of } = await g.figures(name);
        of.forEach((x: number, i: number) => (total[i] += x));
        if (of[0] > 0 || of[1] < 0 || of[2] < 0)
          wrong.push(`${label}: ${name} takes from the customer: ${of}`);
      }
      const want = [
        -sale.grandTotal.float,
        points,
        Number(sale.postedLoyaltyValue),
      ];
      if (total.some((x, i) => Math.abs(x - want[i]) > 0.001))
        wrong.push(`${label}: together ${total}, the sale ${want}`);
      const off = [
        ...(await b.ledger([sale.name, ...rows.map((x) => x.name)])),
      ].filter(([, net]) => net);
      if (off.length) wrong.push(`${label}: left on ${JSON.stringify(off)}`);
    }
    t.deepEqual(wrong, [], 'nothing wrong');
    t.ok(
      count.sales >= ROUNDS * WAYS.length * 0.8 && count.moved > 0,
      `and it met the case: ${JSON.stringify(count)}`
    );
    await b.fyo.close();
    t.end();
  });
