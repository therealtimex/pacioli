/**
 * Issue 425: several bills of one supplier's invoice round more often than the
 * invoice does. A right last bill isn't refused for that, and one more unit
 * that isn't on the invoice is. Synthetic figures; the random ones have a seed.
 */
import test from 'tape';
import {
  SCALE,
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
} from '../decimal';
import { roundingRoom } from '../roundingRoom';
import { closeAll, make } from './vatCompany287';

type Any = any;
const PI = 'PurchaseInvoice';
const NUMBER = { invoiceSeries: '1C26TAA', invoiceNumber: '123' };
const ONE = 10n ** BigInt(SCALE);
const U = (x: string | number) => parseUnits(String(x))!;

/** Bills of `[quantity, rate]` each, from its own receipt; the last answer. */
async function enter(
  deliveries: [number, string][],
  paper: string,
  { usd = false, off = '' } = {}
) {
  const c = (await make('tt133', {
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  })) as Any;
  const party = usd ? 'Abroad' : 'NCC';
  if (usd)
    await c.fyo.doc
      .getNewDoc('Party', {
        ...{ name: party, role: 'Supplier', currency: 'USD' },
        defaultAccount: c.acc('331'),
      })
      .sync();
  if (off)
    await c.fyo.singles.AccountingSettings.setAndSync({
      ...{ enableDiscounting: true, discountAccount: c.acc('711') },
    });
  const at = usd ? { exchangeRate: '25000' } : {};
  let last: Any;
  for (const [i, [quantity, rate]] of deliveries.entries()) {
    const date = `2026-08-${String((i % 28) + 1).padStart(2, '0')}`;
    const inBooks = usd ? String(Number(rate) * 25000) : rate;
    const r = await c.write('create_draft_purchase_receipt', {
      ...{ party, date },
      items: [{ item: 'Hàng', quantity, rate: inBooks, location: c.location }],
    });
    await c.post('PurchaseReceipt', r.name);
    const bill = await c.write('draft_invoice_from_receipt', {
      ...{ receipt: r.name, date: '2026-08-31', ...at },
      lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
    });
    last = await c
      .write('update_draft_invoice', {
        ...{
          schemaName: PI,
          name: bill.name,
          party,
          date: '2026-08-31',
          ...at,
        },
        items: [{ item: 'Hàng', quantity, rate, tax: 'VAT-10-IN' }],
        ...(off ? { discountPercent: off } : {}),
        ...{ ...NUMBER, invoiceDate: '2026-08-31' },
        ...(i ? { partOfInvoice: true, partOfInvoiceTotal: paper } : {}),
      })
      .catch((e: Any) => ({ refused: String(e.message), at: i + 1 }));
    if (last.refused) break;
  }
  await closeAll();
  return last;
}
const times = (n: number, q: number, rate: string) =>
  Array.from({ length: n }, () => [q, rate] as [number, string]);

test('issue 425: right bills whose VAT is rounded up each time', async (t) => {
  for (const [what, deliveries, paper, more, together] of [
    ['12 at 10 005', times(12, 1, '10005'), '132066', {}, '132072.00'],
    [
      '31 at 12.35 USD',
      times(31, 1, '12.35'),
      '421.14',
      { usd: true },
      '421.29',
    ],
    ['10 with 5% off', times(10, 1, '10030'), '104814', { off: '5' }, ''],
  ] as [string, [number, string][], string, Any, string][]) {
    const its = await enter(deliveries, paper, more);
    t.notOk(its.refused, `${what}: entered ${its.refused ?? ''}`);
    if (together) t.equal(its.partOfInvoice?.together, together, what);
    t.equal(its.invoiceStillMisses, undefined, `${what}: nothing is missing`);
  }
  const less = await enter(times(20, 1, '10004'), '220088');
  t.equal(less.partOfInvoice?.together, '220080.00');
  t.equal(less.invoiceStillMisses, undefined, 'rounded down: nor missing');
  t.end();
});

test('issue 425: a small part that is not on the invoice', async (t) => {
  const small = await enter([...times(12, 1, '10005'), [1, '100']], '132066');
  t.equal(small.at, 13, 'one more of 110 đồng: refused');
  t.match(small.refused, /rounding on these bills can make only \d/);
  t.match(small.refused, /tell the Human both totals/, 'what to do then');
  // 9 × 0.5 and 1 for the invoice: 5.5. Shown rounded down, below the 6.
  const near = await enter(times(9, 1, '10005'), '99048');
  t.equal(near.at, 9, '6 more where rounding makes 5.5: refused');
  t.match(near.refused, /That is 6\.00 more, and .* only 5\.00 of it\./);
  t.match(near.refused, /all as on the invoice, and the totals still differ\?/);
  const usd = await enter([...times(12, 1, '12.35'), [1, '0.50']], '163.02', {
    usd: true,
  });
  t.equal(usd.at, 13, 'one more of 0.55 dollars: refused');
  t.end();
});

test('issue 425: a debit note on one of the bills is named', async (t) => {
  const c = (await make('tt133', {
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  })) as Any;
  const date = '2026-08-05';
  const billOf = async (quantity: number, more: Any) => {
    const r = await c.write('create_draft_purchase_receipt', {
      ...{ party: 'NCC', date },
      items: [{ item: 'Hàng', quantity, rate: '100000', location: c.location }],
    });
    await c.post('PurchaseReceipt', r.name);
    return c.write('draft_invoice_from_receipt', {
      ...{ receipt: r.name, date, ...NUMBER, ...more },
      lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
    });
  };
  // The invoice has 4 units; its first bill got 3, one too many.
  const first = await billOf(3, { invoiceDate: date });
  await c.post(PI, first.name);
  const second = () =>
    billOf(2, { partOfInvoice: true, partOfInvoiceTotal: '440000' }).then(
      () => 'entered',
      (e: Any) => String(e.message)
    );
  const note = await c.write('create_draft_credit_note', {
    ...{ invoiceType: PI, invoice: first.name, date, returnReason: 'x' },
    lines: [{ item: 'Hàng', quantity: 1 }],
  });
  const before = await second();
  t.match(before, /That is 110000\.00 more/, 'refused');
  t.notOk(
    before.includes('subtracting debit notes'),
    'a draft note is not named'
  );
  await c.post(PI, note.name);
  const why = await second();
  t.match(why, /That is 110000\.00 more/, 'still refused');
  t.ok(
    why.includes(`(${String(note.name)} on ${String(first.name)}, 110000.00)`),
    why
  );
  t.match(why, /Ask how the accountant wants .* Don't cancel/, 'who decides');
  // Else the agent lowers this right bill to 1 unit, and that is accepted.
  t.match(why, /lower this bill's units, to make it fit\. Does this bill have/);
  await c.post(PI, note.name, 'cancel');
  t.notOk(
    (await second()).includes('subtracting debit notes'),
    'nor a cancelled one'
  );
  await closeAll();
  t.end();
});

test('issue 425: a line that is rounded up has more VAT too', (t) => {
  // By hand: 1 each of four goods is 40 010 and 4 001 of VAT, 44 011 a bill.
  // 40 such bills are 1 760 440; their invoice is 1 600 320 and 160 032.
  const line = (rate: string) => ({
    ...{ item: rate, quantity: ONE, rate: U(rate) },
    ...{ taxRates: ['10'], isDiscounted: false },
  });
  const lines = ['10000.5', '10001.5', '10002.5', '10003.5'].map(line);
  const bills = Array.from({ length: 40 }, () => ({
    ...{ lines, isDiscounted: false },
  }));
  const room = roundingRoom(bills, 0);
  t.ok(room >= U(1760440 - 1760352), `88 by rounding, ${formatUnits(room)}`);
  t.equal(formatUnits(room), '93.40', '160 × 0.55, and 5.40 for the invoice');
  t.end();
});

test('issue 425: random invoices over 2 to 40 bills', (t) => {
  let seed = 425;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  type Line = { item: string; quantity: bigint; rate: bigint; tax: number };
  for (const [currency, d, least] of [
    ['VND', 0, '5'],
    ['USD', 2, '0.05'],
  ] as [string, number, string][]) {
    const cut = (u: bigint) => {
      const unit = 10n ** BigInt(SCALE - d);
      return (u / unit) * unit;
    };
    const half = (u: bigint) => roundHalfAwayFromZero(u, d);
    const total = (lines: Line[], off: number, round: typeof cut) => {
      const amounts = lines.map((l) => round((l.quantity * l.rate) / ONE));
      const net = amounts.reduce((a, b) => a + b, 0n);
      const taxed = new Map<number, bigint>();
      for (const [i, { tax }] of lines.entries())
        taxed.set(
          tax,
          (taxed.get(tax) ?? 0n) +
            (amounts[i] * BigInt(100 - off) * BigInt(tax)) / 10000n
        );
      const vat = [...taxed.values()].reduce((a, x) => a + round(x), 0n);
      return net - round((net * BigInt(off)) / 100n) + vat;
    };
    const joined = (lines: Line[]) => {
      const all = new Map<string, Line>();
      for (const l of lines) {
        const had = all.get(l.item);
        const quantity = l.quantity + (had?.quantity ?? 0n);
        all.set(l.item, { ...l, quantity });
      }
      return [...all.values()];
    };
    const count = { papers: 0, refused: 0, before: 0, extra: 0, dearest: 0n };
    for (let k = 0; k < 1500; k++) {
      const isEqual = k % 2 === 0;
      const goods = Array.from({ length: isEqual ? 1 : int(1, 4) }, (_, i) => ({
        item: `Hàng ${i}`,
        tax: [5, 8, 10][int(0, 2)],
        rate: U((int(d ? 1 : 1000, 99999) / (d ? 100 : 1)).toFixed(d)),
      }));
      const off = rnd() < 0.3 ? int(1, 15) : 0;
      const same = int(1, 20);
      const bills = Array.from({ length: int(2, 40) }, () =>
        goods
          .filter((_, i) => !i || rnd() < 0.6)
          .map((g) => ({
            ...g,
            quantity: U(isEqual ? same : (int(1, 3000) / 100).toFixed(2)),
          }))
      );
      const roomOf = (its: Line[][]) => {
        const room = roundingRoom(
          its.map((lines) => ({
            isDiscounted: !!off,
            lines: lines.map((l) => ({
              ...{ ...l, taxRates: [String(l.tax)], isDiscounted: false },
            })),
          })),
          d
        );
        return room > U(least) ? room : U(least);
      };
      const sum = bills.reduce((a, b) => a + total(b, off, half), 0n);
      const room = roomOf(bills);
      const all = bills.flat();
      // Rounded once, cut off, or each delivery a line of its own.
      const papers = [
        total(joined(all), off, half),
        total(joined(all), off, cut),
        total(all, off, half),
      ];
      for (const paper of papers) {
        count.papers++;
        if (sum - paper > U(least)) count.before++;
        if (sum - paper > room) count.refused++;
      }
      const one = [{ ...goods[0], quantity: ONE }];
      const extra = total(one, off, half);
      if (sum + extra <= papers[0] + roomOf([...bills, one])) {
        count.extra++;
        if (extra > count.dearest) count.dearest = extra;
      }
    }
    t.equal(count.refused, 0, `${currency}: ${count.papers} papers, none`);
    t.ok(count.before > 100, `${count.before} of them were refused before`);
    t.ok(
      count.dearest <= U(d ? '1' : '0'),
      `one unit too many: ${count.extra} times, ${formatUnits(count.dearest)}`
    );
  }
  t.end();
});
