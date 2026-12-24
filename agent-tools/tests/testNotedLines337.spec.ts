/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issues 337 and 348 together, first in, first out: goods on one line or two,
 * sent back to the supplier before the bill, billed at once or in two, with a
 * debit note between, whose goods go back too. After every step the stock's
 * value is what 1561 has; at the end nothing is on 3389, and the goods sold
 * cost what goods of this receipt can. Synthetic (shared rule 9). It runs one
 * sequence in 6; SWEEP=k/n runs others: each n-th one, from the k-th.
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

const FIFO = METHODS.find((m) => m === 'FIFO')!;
interface Line {
  quantity: number;
  vat?: 8 | 10;
}
const LINES: [string, Line[]][] = [
  ['one line', [{ quantity: 12, vat: 10 }]],
  ['one without VAT', [{ quantity: 6, vat: 10 }, { quantity: 6 }]],
  [
    '10% and 8%',
    [
      { quantity: 6, vat: 10 },
      { quantity: 6, vat: 8 },
    ],
  ],
];
interface Sequence {
  name: string;
  lines: Line[];
  sold: number;
  /** Sold before the first bill, or after it. */
  early: boolean;
  /** Back to the supplier before the first bill, and whether it has them. */
  sent: number;
  billsSent: boolean;
  bills: number;
  /** Of the first bill, on a debit note; they go back then. */
  noted: number;
  /** The line that debit notes are for. */
  on: number;
}
const ALL: Sequence[] = [];
for (const [name, lines] of LINES)
  for (const sold of [0, 3])
    for (const early of sold ? [true, false] : [true])
      for (const sent of [0, 2])
        for (const billsSent of sent ? [true, false] : [false])
          for (const bills of [1, 2])
            for (const noted of [0, 2])
              for (const on of lines.length > 1 && (noted || billsSent)
                ? [0, 1]
                : [0])
                ALL.push({
                  ...{ name, lines, sold, early },
                  ...{ sent, billsSent, bills, noted, on },
                });
// With goods sent back and a note between, a second bill for all that came in
// is for more than is left: it is refused, and says so.
const isRefused = (s: Sequence) => s.billsSent && s.bills > 1 && s.noted > 0;
const [mod, every] = (process.env.SWEEP ?? '0/6').split('/').map(Number);

test('goods sent back, noted goods, one line and two', async (t) => {
  const off: string[] = [];
  const refused: string[] = [];
  const mine = ALL.filter((_, i) => i % every === mod);
  let g = (await goods(FIFO, 'household')) as Any;
  for (const [i, s] of mine.entries()) {
    // A new company now and then: a short stock ledger is read fast.
    if (i && i % 12 === 0) g = (await goods(FIFO, 'household')) as Any;
    const { lines, ...rest } = s;
    const label = JSON.stringify(rest).replace(/["{}]/g, '');
    const a = (await g.item()) as string;
    const now = async () => {
      const b = await g.balances('632', '1561', '3389');
      return ['632', '1561', '3389'].map((k) => (b[k] ?? 0) as number);
    };
    const start = await now();
    let n = 0;
    const next = () => `2026-12-${String(++n).padStart(2, '0')}`;
    const step = async (what: string, done: Promise<unknown>) => {
      const out = await done;
      const has = (await now())[1] - start[1];
      const worth = (await g.worth(a)) as number;
      if (Math.abs(has - worth) >= 1)
        off.push(`${label}, ${what}: 1561 ${has}, stock ${worth}`);
      return out as Doc;
    };
    const receipt = await step(
      'in',
      g.receive(
        lines.map((l) => ({ item: a, quantity: l.quantity, rate: 100000 })),
        next()
      )
    );
    const bill = (units: number[]) =>
      step(
        'a bill',
        g.post(
          'PurchaseInvoice',
          {
            party: 'NCC',
            date: day(next()),
            account: g.acc('331'),
            backReference: receipt.name,
          },
          lines.flatMap(({ vat }, k) =>
            units[k]
              ? [
                  {
                    item: a,
                    account: g.acc('3389'),
                    rate: 100000,
                    quantity: units[k],
                    ...(vat ? { tax: `VAT-${vat}-IN` } : {}),
                  },
                ]
              : []
          )
        )
      ) as Promise<Invoice>;
    const credit = async (of: Invoice, units: number) => {
      const note = (await of.getReturnDoc()) as Any;
      await note.set('date', day(next()));
      await note.set('returnReason', 'Trả lại hàng');
      for (let k = note.items.length - 1; k >= 0; k--)
        if (k !== s.on) await note.remove('items', k);
      await note.items[0].set('quantity', -units);
      await note.sync();
      await note.submit();
    };
    let left = 12;
    const send = (units: number) => {
      left -= units;
      return step('goods back', g.sendBack(receipt, a, next(), units));
    };
    if (s.early && s.sold) await step('a sale', g.ship(a, next(), s.sold));
    if (s.sent) await send(s.sent);
    // The goods sent back are of the first line.
    const open = lines.map(
      (l, k) => l.quantity - (k || s.billsSent ? 0 : s.sent)
    );
    const first =
      s.bills === 1 ? open : open.map(() => (lines.length > 1 ? 3 : 5));
    try {
      const one = await bill(first);
      if (!s.early) await step('a sale', g.ship(a, next(), s.sold));
      if (s.noted) {
        await step('the note', credit(one, s.noted));
        await send(s.noted);
      }
      if (s.bills > 1) {
        const last = await bill(open.map((u, k) => u - first[k]));
        if (s.sent && s.billsSent)
          await step('the note after', credit(last, s.sent));
      } else if (s.sent && s.billsSent)
        await step('the note after', credit(one, s.sent));
    } catch (e) {
      const why = (e as Error).message;
      if (isRefused(s) && /left that no bill is for/.test(why))
        refused.push(label);
      else off.push(`${label}: ${why}`);
      continue;
    }
    const cost = async (units: number, what: string) => {
      const [sold, , owed] = (await now()).map((x, k) => x - start[k]);
      if (Math.abs(owed) >= 1) off.push(`${label}, ${what}: 3389 ${owed}`);
      const [least, most] = [100000 * units, 110000 * units];
      if (sold > most + 1 || sold < least - 1)
        off.push(`${label}, ${what}: ${units} sold at ${sold}`);
    };
    await cost(s.sold, 'all billed');
    left -= s.sold;
    await step('the last sale', g.ship(a, next(), left));
    await cost(s.sold + left, 'all sold');
    const [, end] = await now();
    if (Math.abs(end - start[1]) >= 1)
      off.push(`${label}: none left, 1561 ${end - start[1]}`);
  }
  t.deepEqual(off, [], `${mine.length} run, ${off.length} off`);
  t.equal(refused.length, mine.filter(isRefused).length, refused.join('\n'));
});

test('close', closeAll);
