/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 379: a small, fixed part of the random orders that found its faults.
 * One receipt has the same goods at two prices. Bills, debit notes, their
 * goods, goods no bill was for, and sales come in a random order. After each
 * document 3389 and the stock are held against sums worked out here from the
 * documents alone. The seeds are fixed, so each run has the same orders: on
 * v0.4.71 six of them end in a refusal (9, 10, 24, 28, 30, 61) and one in a
 * wrong 3389 (74); an early repair of issue 379 had 61 and 74 wrong. Others:
 * SWEEP_SEEDS=1,2,3; what each one did: SWEEP_SAY=1.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import { ModelNameEnum } from 'models/types';
import { stockBalance } from 'models/inventory/stockReads';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

const { PurchaseReceipt: P, PurchaseInvoice: PI } = ModelNameEnum;
const SEEDS = (process.env.SWEEP_SEEDS ?? '1,9,10,24,28,30,61,74')
  .split(',')
  .map(Number);
const STEPS = 9;

/** One of the receipt's lines: units that came, were billed, went back unbilled. */
interface Line {
  row: string;
  price: number;
  came: number;
  billed: number;
  free: number;
}
interface Note {
  name: string;
  line: Line;
  units: number;
  isBack: boolean;
}

/** Numbers from 0 up to 1, the same for a seed on every computer. */
function randomOf(seed: number) {
  let x = seed * 104729 + 13;
  const next = () =>
    (x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff) / 2147483648;
  for (let i = 0; i < 5; i++) next();
  const int = (a: number, b: number) => a + Math.floor(next() * (b - a + 1));
  return {
    int,
    pick: <T>(all: T[]): T | undefined => all[int(0, all.length - 1)],
  };
}

for (const method of METHODS)
  for (const company of ['household', 'tt133'] as const)
    test(`goods back in a random order: ${method}, ${company}`, async (t) => {
      const g = (await goods(method, company)) as Any;
      const { fyo } = g;
      // What a bill puts on a unit beside its price: VAT, or a discount.
      const factor = company === 'household' ? 1.1 : 0.9;
      const line = company === 'household' ? {} : { itemDiscountPercent: 10 };
      const open = async () => Number((await g.balances('3389'))['3389'] ?? 0);
      const submit = async (schemaName: string, name: string) =>
        (
          await fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true })
        ).submit();

      for (const seed of SEEDS) {
        const { int, pick } = randomOf(seed);
        const item: string = await g.item();
        const before = await open();
        const prices = pick([
          [100000, 120000],
          [120000, 100000],
          [100000, 90000],
        ])!;
        const lines: Line[] = prices.map((price) => {
          return { row: '', price, came: int(1, 3), billed: 0, free: 0 };
        });
        const receipt = await g.receive(
          lines.map((l) => ({ item, quantity: l.came, rate: l.price })),
          '2026-11-01'
        );
        const rows = (await fyo.doc.getDoc(P, receipt.name)).items as Any[];
        rows.forEach((r, i) => (lines[i].row = r.name));
        const bills: {
          name: string;
          index: number;
          line: Line;
          left: number;
        }[] = [];
        const notes: Note[] = [];
        let stock = lines.reduce((a, l) => a + l.came, 0);
        let on = '2026-11-01';
        const said = [
          lines.map((l) => `${l.came} at ${l.price}`).join(' and ') + ' in',
        ];

        const backOf = (l: Line) =>
          l.free +
          notes
            .filter((n) => n.line === l && n.isBack)
            .reduce((a, n) => a + n.units, 0);
        const notedOf = (l: Line) =>
          notes.filter((n) => n.line === l).reduce((a, n) => a + n.units, 0);
        /** Units still here at each price: the first that came are sold first. */
        const here = () => {
          let sold = lines.reduce((a, l) => a + l.came - backOf(l), 0) - stock;
          return lines.map((l) => {
            const left = l.came - backOf(l);
            const its = Math.min(sold, left);
            sold -= its;
            return left - its;
          });
        };
        /** 3389 by hand, with no note waiting: units no bill is for, at their price. */
        const wanted = () =>
          -lines.reduce(
            (a, l) =>
              a + l.price * (l.came - backOf(l) - (l.billed - notedOf(l))),
            0
          );
        const faults: string[] = [];
        const check = async () => {
          const is = Math.round((await open()) - before);
          if (notes.every((n) => n.isBack) && Math.abs(is - wanted()) > 2)
            faults.push(
              `${said.length}: 3389 is ${is}, not ${Math.round(wanted())}`
            );
          const { rows: all } = await stockBalance(fyo, { asOf: on });
          const its = all.filter((r) => r.item === item);
          const units = its.reduce((a, r) => a + r.quantity, 0);
          const value = its.reduce((a, r) => a + r.value.float, 0);
          if (units !== stock)
            faults.push(`${said.length}: ${units} units, not ${stock}`);
          // No unit is worth less or more than any was bought for.
          const each = prices.flatMap((p) => [p, p * factor]);
          const [low, high] = [Math.min(...each), Math.max(...each)];
          if (value < units * low - 2 || value > units * high + 2)
            faults.push(
              `${said.length}: ${units} units are worth ${Math.round(value)}`
            );
        };
        const step = async (what: string, enter: () => Promise<void>) => {
          said.push(what);
          const n = said.length + 1;
          on = `2026-11-${String(n).padStart(2, '0')}`;
          try {
            await enter();
          } catch (e) {
            faults.push(
              `${said.length}: refused: ${(e as Error).message.slice(0, 200)}`
            );
          }
          await check();
        };

        const enterBill = (units: number[]) =>
          step(`bill for ${units.join(' and ')}`, async () => {
            const of = lines
              .map((l, i) => ({ l, units: units[i] }))
              .filter((x) => x.units);
            const doc = await g.post(
              PI,
              {
                party: 'NCC',
                date: day(on),
                account: g.acc('331'),
                backReference: receipt.name,
              },
              of.map((x) => ({
                item,
                account: g.acc('3389'),
                quantity: x.units,
                rate: x.l.price,
                tax: VAT,
                ...line,
              }))
            );
            of.forEach((x, index) => {
              x.l.billed += x.units;
              bills.push({ name: doc.name, index, line: x.l, left: x.units });
            });
          });
        const goodsOf = (note: Note) =>
          step(`goods of the note for ${note.units}`, async () => {
            const { drafts } = await g.write('draft_stock_return_for_note', {
              invoiceType: PI,
              note: note.name,
              date: on,
            });
            for (const d of drafts) await submit(P, d.name);
            note.isBack = true;
            stock -= note.units;
          });

        for (let i = 0; i < STEPS; i++) {
          const what = pick(['bill', 'note', 'note', 'free', 'goods', 'sale']);
          if (what === 'bill') {
            const units = lines.map((l) => int(0, l.came - l.free - l.billed));
            if (units.some((n) => n)) await enterBill(units);
          } else if (what === 'note') {
            // Only for goods that are here, and that no other note is for.
            const free = (l: Line) =>
              here()[lines.indexOf(l)] - (notedOf(l) - (backOf(l) - l.free));
            const bill = pick(bills.filter((b) => b.left && free(b.line) > 0));
            if (!bill) continue;
            const units = int(1, Math.min(bill.left, free(bill.line)));
            await step(`note for ${units} at ${bill.line.price}`, async () => {
              const { name } = await g.write('create_draft_credit_note', {
                invoiceType: PI,
                invoice: bill.name,
                date: on,
                returnReason: 'trả lại',
                lines: [{ item, line: bill.index + 1, quantity: units }],
              });
              await submit(PI, name);
              bill.left -= units;
              notes.push({ name, line: bill.line, units, isBack: false });
            });
          } else if (what === 'free') {
            const of = pick(lines.filter((l) => l.came > l.free + l.billed));
            const units = of && int(1, of.came - of.free - of.billed);
            if (!of || !units || units > stock) continue;
            await step(`${units} at ${of.price} back, not billed`, async () => {
              const r = await g.write('draft_stock_return', {
                against: { schemaName: P, name: receipt.name },
                lines: [{ line: of.row, quantity: units }],
                date: on,
              });
              await submit(P, r.name);
              of.free += units;
              stock -= units;
            });
          } else if (what === 'goods') {
            const note = pick(
              notes.filter((n) => !n.isBack && n.units <= stock)
            );
            if (note) await goodsOf(note);
          } else if (stock > 1)
            await step('1 sold', async () => {
              await g.ship(item, on, 1);
              stock -= 1;
            });
        }
        // To its end: all goods back that can go, the rest billed and sold.
        for (const note of notes)
          if (!note.isBack && note.units <= stock) await goodsOf(note);
        const rest = lines.map((l) => l.came - l.free - l.billed);
        if (rest.some((n) => n)) await enterBill(rest);
        if (stock)
          await step(`${stock} sold`, async () => {
            await g.ship(item, on, stock);
            stock = 0;
          });
        if (process.env.SWEEP_SAY)
          console.log(
            '@@W',
            method,
            company,
            seed,
            '|',
            said.join(', '),
            '|',
            faults.join('; ') || 'right',
            '|',
            faults.some((f) => f.startsWith(`${said.length}:`))
              ? 'END OFF'
              : 'end right'
          );
        t.deepEqual(faults, [], `seed ${seed}: ${said.join(', ')}`);
      }
      t.end();
    });

test('close', closeAll);
