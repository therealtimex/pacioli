/**
 * Task vn10 (#108, #110): what was paid for a supplier's assets, and when
 * (forms/assetPayments.ts), on made-up histories of one supplier:
 * - a day's figures are the same whatever is entered for later days, but for
 *   a building contractor's advance;
 * - once everything is settled in cash, line 21 over all periods is what the
 *   assets cost, less those given back, whatever the guesses on the way.
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { assetPayments } from '../forms/assetPayments';
import type { AssetPayment, SupplierEvent } from '../forms/assetPayments';

const fyo = getTestFyo();
const m = (v: number) => fyo.pesa(v);
const zero = m(0);

/** The same numbers on each run: a failing history can be run again. */
const random = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const day = (n: number) =>
  new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10);

interface Debt {
  name: string;
  onSite: boolean;
  left: number;
  assets: number;
  goods: number;
  returned: boolean;
}
/** A supplier's bills, payments, links, credit notes and money back. */
function history(seed: number, contractor: boolean) {
  const next = random(seed);
  const pick = (n: number) => Math.floor(next() * n);
  const events: SupplierEvent[] = [];
  const debts: Debt[] = [];
  let [n, date, loose, owedBack] = [0, 0, 0, 0];
  const base = (referenceType: string) => {
    date += pick(3) * 20;
    return {
      ...{ referenceType, referenceName: `E${++n}`, date: day(date) },
      party: 'S',
    };
  };
  const payment = (
    amount: number,
    links: [Debt, number][],
    set = 0
  ): SupplierEvent => ({
    ...base('JournalEntry'),
    kind: 'payment',
    payable: '331',
    amount: m(amount),
    shown: m(amount),
    unclear: zero,
    set: m(set),
    links: links.map(([d, v]) => ({ invoice: d.name, amount: m(v) })),
    opening: false,
  });
  const receipt = (amount: number) =>
    events.push({
      ...base('JournalEntry'),
      kind: 'receipt',
      payable: '331',
      amount: m(amount),
      linked: false,
    });
  for (let k = 0; k < 12; k++) {
    const open = debts.filter((d) => d.left);
    const d = open[pick(open.length)];
    const what = pick(6);
    if (what < 2) {
      const assets = pick(3) ? 10 * (1 + pick(9)) : 0;
      const goods = assets && pick(2) ? 0 : 7 * (1 + pick(5));
      const onSite = contractor && assets > 0;
      const e = base('PurchaseInvoice');
      const name = e.referenceName;
      debts.push({
        ...{ name, onSite, assets, goods },
        ...{ left: assets + goods, returned: false },
      });
      events.push({
        ...e,
        kind: 'bill',
        invoice: name,
        payable: '331',
        total: m(assets + goods),
        assets: new Map(assets ? [['asset', m(assets)]] : []),
        foreign: false,
        onSite,
      });
    } else if (what === 2) {
      const v = 5 * (1 + pick(8));
      loose += v;
      events.push(payment(v, []));
    } else if (what === 3 && d) {
      const v = pick(2) ? d.left : 1 + pick(d.left);
      d.left -= v;
      events.push(payment(v, [[d, v]]));
    } else if (what === 4 && d && loose) {
      const v = Math.min(loose, d.left);
      loose -= v;
      d.left -= v;
      events.push(payment(0, [[d, v]], v));
    } else if (what === 5 && d && !pick(2) && !d.returned) {
      const total = d.assets + d.goods;
      const back = total - d.left;
      owedBack += back;
      d.left = 0;
      d.returned = true;
      events.push({
        ...base('PurchaseInvoice'),
        kind: 'note',
        payable: '331',
        of: d.name,
        total: m(total),
        assets: new Map(d.assets ? [['asset', m(d.assets)]] : []),
      });
      if (back && pick(2)) {
        receipt(back);
        owedBack -= back;
      }
    }
  }
  // All of it settled: advances set or given back, the rest paid.
  for (const d of debts.filter((x) => x.left)) {
    const set = Math.min(loose, d.left);
    loose -= set;
    events.push(payment(d.left - set, [[d, d.left]], set));
    d.left = 0;
  }
  if (loose + owedBack) receipt(loose + owedBack);
  const cost = debts
    .filter((d) => !d.returned)
    .reduce((a, d) => a + d.assets, 0);
  return { events, cost };
}

const on21 = (l: AssetPayment[]) => l.reduce((a, p) => a + p.amount.float, 0);

/**
 * 60 histories, and seven of the first 400 that gave a wrong total while
 * money back for returned goods was taken off an unrelated advance.
 */
const SEEDS = [
  ...Array.from({ length: 60 }, (_, k) => k + 1).filter((k) => k !== 57),
  ...[57, 172, 195, 224, 329, 332, 337],
];

for (const contractor of [false, true])
  test(`what was paid for assets: ${SEEDS.length} histories${
    contractor ? ' of a building contractor' : ''
  }`, (t) => {
    const changed: string[] = [];
    const wrong: string[] = [];
    let corrections = 0;
    for (const seed of SEEDS) {
      const { events, cost } = history(seed, contractor);
      const { payments } = assetPayments(events, zero, 0);
      corrections += payments.filter((p) => p.rule === 'corrected').length;
      if (on21(payments) !== cost)
        wrong.push(`${seed}: ${on21(payments)}, not ${cost}`);
      for (const last of new Set(events.map((e) => e.date))) {
        const known = assetPayments(
          events.filter((e) => e.date <= last),
          zero,
          0
        ).payments;
        // The exception: a contractor's advance, with its later bill.
        const all = payments.filter(
          (p) =>
            p.at.date <= last &&
            !(contractor && p.rule === 'advance' && p.bill!.date > last)
        );
        const text = (l: AssetPayment[]) =>
          JSON.stringify(
            l.map((p) => [p.at, p.rule, p.account, p.amount.float, p.bill])
          );
        if (text(all) !== text(known)) changed.push(`${seed} at ${last}`);
      }
    }
    t.deepEqual(changed, [], 'no day is changed by what comes later');
    t.deepEqual(wrong, [], 'line 21 over all periods is what the assets cost');
    t.ok(corrections > 20, `wrong guesses were put right: ${corrections}`);
    t.end();
  });

test('a machine (70) turned into capital after an unlinked 30 was taken as paying for it', (t) => {
  const at = (referenceName: string, date: string) => ({
    ...{ referenceType: 'X', referenceName, date },
    ...{ party: 'S', payable: '331' },
  });
  const bill = (
    name: string,
    total: number,
    assets: number
  ): SupplierEvent => ({
    ...at(name, '2026-06-01'),
    kind: 'bill',
    invoice: name,
    total: m(total),
    assets: new Map(assets ? [['asset', m(assets)]] : []),
    foreign: false,
    onSite: false,
  });
  const paid = { kind: 'payment', unclear: zero, set: zero } as const;
  const { payments, named } = assetPayments(
    [
      bill('machine', 70, 70),
      bill('goods', 30, 0),
      {
        ...at('cash', '2026-07-01'),
        ...paid,
        amount: m(30),
        shown: m(30),
        links: [],
        opening: false,
      },
      {
        ...at('capital', '2027-02-01'),
        ...paid,
        amount: m(70),
        shown: zero,
        links: [{ invoice: 'machine', amount: m(70) }],
        opening: false,
      },
    ],
    zero,
    0
  );
  t.deepEqual(
    payments.map((p) => [p.at.referenceName, p.rule, p.amount.float]),
    [
      ['cash', 'assetPaid', 30],
      ['capital', 'corrected', -30],
    ],
    'the 30 was for the goods: off line 21 in 2027, and no cash for the machine'
  );
  t.deepEqual(
    named.map((n) => [n.at.referenceName, n.reason]),
    [
      ['cash', 'unlinkedPayment'],
      ['capital', 'correctedHere'],
    ],
    'both named'
  );
  t.end();
});

test('money back, before its credit note or of an advance already used', (t) => {
  const at = (referenceName: string, date: string) => ({
    ...{ referenceType: 'X', referenceName, date },
    ...{ party: 'S', payable: '331' },
  });
  const bill = (total: number): SupplierEvent => ({
    ...at('machine', '2026-06-01'),
    kind: 'bill',
    invoice: 'machine',
    total: m(total),
    assets: new Map([['asset', m(total)]]),
    foreign: false,
    onSite: false,
  });
  const paid = (
    name: string,
    date: string,
    amount: number,
    linked: boolean
  ): SupplierEvent => ({
    ...at(name, date),
    ...{ kind: 'payment', unclear: zero, set: zero, opening: false },
    amount: m(amount),
    shown: m(amount),
    links: linked ? [{ invoice: 'machine', amount: m(amount) }] : [],
  });
  const back = (date: string, amount: number): SupplierEvent => ({
    ...at('back', date),
    ...{ kind: 'receipt', linked: false },
    amount: m(amount),
  });
  const lines = (events: SupplierEvent[]) =>
    assetPayments(events, zero, 0).payments.map((p) => [
      p.at.referenceName,
      p.rule,
      p.amount.float,
    ]);
  t.deepEqual(
    lines([
      bill(14),
      paid('cash', '2026-07-01', 14, true),
      back('2026-12-20', 14),
      {
        ...at('note', '2027-01-10'),
        kind: 'note',
        of: 'machine',
        total: m(14),
        assets: new Map([['asset', m(14)]]),
      },
    ]),
    [
      ['cash', 'assetPaid', 14],
      ['note', 'refund', -14],
    ],
    "a machine's 14 back in 2026: off line 21 with the credit note of 2027"
  );
  t.deepEqual(
    lines([
      paid('advance', '2026-05-01', 20, false),
      bill(50),
      back('2027-02-01', 20),
      paid('cash', '2027-03-01', 50, true),
    ]),
    [
      ['machine', 'advance', 20],
      ['back', 'corrected', -20],
      ['cash', 'assetPaid', 50],
    ],
    'an advance given back: the machine is on line 21 once, 50 in all'
  );
  t.end();
});
