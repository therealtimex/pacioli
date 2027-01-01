/**
 * Task vn10 (#108, #110): what was paid for a supplier's assets, and when
 * (forms/assetPayments.ts), on made-up histories of one supplier:
 * - a day's figures are the same whatever is entered for later days, but for
 *   a building contractor's advance;
 * - once everything is settled in cash, line 21 over all periods is what the
 *   assets cost, less those given back, whatever the guesses on the way;
 * - up to any day, line 21 is never more than the supplier had been paid,
 *   less what came back (but for money back before its credit note, until
 *   the note says what it was for);
 * - cash put on line 21 at neither its payment nor its bill is named there.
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
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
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
/**
 * A supplier's bills, payments, links, credit notes and money back; `early`:
 * money also comes back before its credit note, and from advances.
 */
function history(seed: number, contractor: boolean, early = false) {
  const next = random(seed);
  const pick = (n: number) => Math.floor(next() * n);
  const events: SupplierEvent[] = [];
  const debts: Debt[] = [];
  /** Money back, from its day to its credit note's. */
  const waiting: { from: string; to: string; amount: number }[] = [];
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
      const first = early && back && pick(2);
      if (first) {
        receipt(back);
        owedBack -= back;
      }
      const note = base('PurchaseInvoice');
      if (first)
        waiting.push({
          from: events[events.length - 1].date,
          to: note.date,
          amount: back,
        });
      events.push({
        ...note,
        kind: 'note',
        payable: '331',
        of: d.name,
        total: m(total),
        assets: new Map(d.assets ? [['asset', m(d.assets)]] : []),
      });
      if (!first && back && pick(2)) {
        receipt(back);
        owedBack -= back;
      }
    } else if (early && what === 5 && !d && loose) {
      const v = 1 + pick(loose);
      loose -= v;
      receipt(v);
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
  return { events, cost, waiting };
}

const on21 = (l: AssetPayment[]) => l.reduce((a, p) => a + p.amount.float, 0);

/**
 * 60 histories; seven of the first 400 that gave a wrong total while money
 * back for returned goods was taken off an unrelated advance; and the others
 * of the first 4000 that did, with money back early, while an advance set
 * against one bill stayed on the bill it had been guessed to pay.
 */
const SEEDS = [
  ...Array.from({ length: 60 }, (_, k) => k + 1).filter((k) => k !== 57),
  ...[57, 172, 195, 224, 329, 332, 337],
  ...[445, 570, 789, 952, 3002],
];

for (const [contractor, early] of [
  [false, false],
  [true, false],
  [false, true],
  [true, true],
])
  test(`what was paid for assets: ${SEEDS.length} histories${
    contractor ? ' of a building contractor' : ''
  }${early ? ', with money back early' : ''}`, (t) => {
    const changed: string[] = [];
    const wrong: string[] = [];
    const tooMuch: string[] = [];
    const silent: string[] = [];
    let corrections = 0;
    for (const seed of SEEDS) {
      const { events, cost, waiting } = history(seed, contractor, early);
      const { payments, named } = assetPayments(events, zero, 0);
      corrections += payments.filter((p) => p.rule === 'corrected').length;
      if (on21(payments) !== cost)
        wrong.push(`${seed}: ${on21(payments)}, not ${cost}`);
      for (const p of payments)
        if (
          p.bill &&
          p.at.date !== p.paidOn &&
          p.at.referenceName !== p.bill.referenceName &&
          !named.some(
            (n) =>
              n.reason === 'correctedHere' &&
              n.at.referenceName === p.at.referenceName
          )
        )
          silent.push(`${seed}: ${p.amount.float} at ${p.at.referenceName}`);
      for (const last of new Set(events.map((e) => e.date))) {
        const cash =
          events
            .filter((e) => e.date <= last)
            .reduce(
              (a, e) =>
                e.kind === 'payment'
                  ? a + e.amount.float
                  : e.kind === 'receipt'
                  ? a - e.amount.float
                  : a,
              0
            ) +
          waiting
            .filter((w) => w.from <= last && last < w.to)
            .reduce((a, w) => a + w.amount, 0);
        const line = on21(payments.filter((p) => p.at.date <= last));
        if (line > cash)
          tooMuch.push(`${seed} at ${last}: ${line}, paid ${cash}`);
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
    t.deepEqual(tooMuch, [], 'line 21 is never more than was paid by then');
    t.deepEqual(silent, [], 'cash moved to a later entry is named there');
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

test('an advance set against another bill than the one it was taken to pay', (t) => {
  const at = (referenceName: string, date: string) => ({
    ...{ referenceType: 'X', referenceName, date },
    ...{ party: 'S', payable: '331' },
  });
  const bill = (name: string, date: string, assets: number): SupplierEvent => ({
    ...at(name, date),
    ...{ kind: 'bill', invoice: name, total: m(30), foreign: false },
    assets: new Map(assets ? [['asset', m(assets)]] : []),
    onSite: false,
  });
  const run = (first: number, second: number) =>
    assetPayments(
      [
        bill('first', '2026-06-01', first),
        bill('second', '2026-07-01', second),
        {
          ...at('cash', '2026-08-01'),
          ...{ kind: 'payment', unclear: zero, set: zero, links: [] },
          amount: m(30),
          shown: m(30),
          opening: false,
        },
        {
          ...at('set', '2027-02-01'),
          ...{ kind: 'payment', amount: zero, shown: zero, unclear: zero },
          set: m(30),
          links: [{ invoice: 'second', amount: m(30) }],
          opening: false,
        },
      ],
      zero,
      0
    );
  const told = ({ payments, named }: ReturnType<typeof run>) => [
    payments.map((p) => [
      p.at.referenceName,
      p.rule,
      p.amount.float,
      p.bill?.referenceName ?? null,
    ]),
    named.map((n) => [n.at.referenceName, n.reason]),
  ];
  const guessed = ['cash', 'unlinkedPayment'];
  const corrected = ['set', 'correctedHere'];
  t.deepEqual(
    told(run(30, 0)),
    [
      [
        ['cash', 'assetPaid', 30, 'first'],
        ['set', 'corrected', -30, null],
      ],
      [guessed, corrected],
    ],
    'it was for goods: off line 21 in 2027, and named'
  );
  t.deepEqual(
    told(run(30, 30)),
    [
      [
        ['cash', 'assetPaid', 30, 'first'],
        ['set', 'corrected', -30, null],
        ['set', 'assetPaid', 30, 'second'],
      ],
      [guessed, corrected],
    ],
    'both machines: nothing changes on line 21'
  );
  t.end();
});

test('an advance set against a machine: taken before as for goods, or as given back', (t) => {
  const at = (referenceName: string, date: string) => ({
    ...{ referenceType: 'X', referenceName, date },
    ...{ party: 'S', payable: '331' },
  });
  const bill = (name: string, date: string, assets: number): SupplierEvent => ({
    ...at(name, date),
    ...{ kind: 'bill', invoice: name, total: m(30), foreign: false },
    assets: new Map(assets ? [['asset', m(assets)]] : []),
    onSite: false,
  });
  const paid = (name: string, date: string, to?: string): SupplierEvent => ({
    ...at(name, date),
    ...{ kind: 'payment', unclear: zero, set: zero, opening: false },
    amount: m(30),
    shown: m(30),
    links: to ? [{ invoice: to, amount: m(30) }] : [],
  });
  const set = (date: string, to: string): SupplierEvent => ({
    ...at('set', date),
    ...{ kind: 'payment', amount: zero, shown: zero, unclear: zero },
    set: m(30),
    links: [{ invoice: to, amount: m(30) }],
    opening: false,
  });
  const note = (date: string): SupplierEvent => ({
    ...at('note', date),
    ...{ kind: 'note', of: 'returned', total: m(30) },
    assets: new Map([['asset', m(30)]]),
  });
  const back: SupplierEvent = {
    ...at('back', '2026-08-01'),
    ...{ kind: 'receipt', amount: m(30), linked: false },
  };
  const told = (events: SupplierEvent[]) => {
    const { payments, named } = assetPayments(events, zero, 0);
    return [
      payments.map((p) => [p.at.referenceName, p.rule, p.amount.float]),
      named.map((n) => [n.at.referenceName, n.reason]),
    ];
  };
  t.deepEqual(
    told([
      bill('goods', '2026-06-01', 0),
      paid('cash', '2026-07-01'),
      bill('machine', '2027-01-01', 30),
      set('2027-02-01', 'machine'),
    ]),
    [[['set', 'advance', 30]], [['set', 'correctedHere']]],
    'for goods: the machine is on line 21 from here, and named'
  );
  // A machine paid for and returned; its money back while an advance is open.
  const start = [
    bill('returned', '2026-06-01', 30),
    paid('linked', '2026-06-15', 'returned'),
    paid('advance', '2026-07-01'),
    back,
  ];
  const names = (refundAt: string) => [
    ['set', 'correctedHere'],
    [refundAt, 'refund'],
  ];
  t.deepEqual(
    told([
      ...start,
      note('2026-08-15'),
      bill('machine', '2027-01-01', 30),
      set('2027-02-01', 'machine'),
    ]),
    [
      [
        ['linked', 'assetPaid', 30],
        ['set', 'advance', 30],
        ['set', 'refund', -30],
      ],
      names('set'),
    ],
    'as given back, after its credit note: both put right here'
  );
  t.deepEqual(
    told([
      ...start,
      bill('machine', '2027-01-01', 30),
      set('2027-02-01', 'machine'),
      note('2027-03-01'),
    ]),
    [
      [
        ['linked', 'assetPaid', 30],
        ['set', 'advance', 30],
        ['note', 'refund', -30],
      ],
      names('note'),
    ],
    'as given back, before its credit note: the money back with the note'
  );
  t.end();
});

test('a payment taken as for goods, then shown to be for an asset: named where it goes on line 21', (t) => {
  const at = (referenceName: string, date: string) => ({
    ...{ referenceType: 'X', referenceName, date },
    ...{ party: 'S', payable: '331' },
  });
  const paid = (name: string, date: string, to?: string): SupplierEvent => ({
    ...at(name, date),
    ...{ kind: 'payment', unclear: zero, set: zero, opening: false },
    amount: m(30),
    shown: m(30),
    links: to ? [{ invoice: to, amount: m(30) }] : [],
  });
  const told = (onSite: boolean, date: string) => {
    const bill = (name: string, on: string, assets: number): SupplierEvent => ({
      ...at(name, on),
      ...{ kind: 'bill', invoice: name, total: m(30), foreign: false },
      assets: new Map(assets ? [['asset', m(assets)]] : []),
      onSite: onSite && assets > 0,
    });
    const { payments, named } = assetPayments(
      [
        bill('goods', '2026-06-01', 0),
        paid('cash', '2026-08-01'),
        paid('linked', '2027-03-01', 'goods'),
        bill('asset', date, 30),
      ],
      zero,
      0
    );
    return [
      payments.map((p) => [p.at.referenceName, p.amount.float]),
      named.map((n) => [n.at.referenceName, n.reason, n.paidOn]),
    ];
  };
  const here = [[['linked', 30]], [['linked', 'correctedHere', '2026-08-01']]];
  const [before, after] = ['2027-02-01', '2027-04-01'];
  t.deepEqual(told(true, before), here, 'a contractor, billed before the link');
  t.deepEqual(told(true, after), here, 'a contractor, billed after it');
  t.deepEqual(told(false, before), here, 'a machine, billed before the link');
  t.deepEqual(
    told(false, after),
    [[['asset', 30]], [['asset', 'paidInAdvance', undefined]]],
    'a machine billed after it: on its bill, as any advance'
  );
  t.end();
});

test('money paid before the books, shown later to be for an asset', (t) => {
  const at = (referenceName: string, date: string) => ({
    ...{ referenceType: 'X', referenceName, date },
    ...{ party: 'S', payable: '331' },
  });
  const payment = (
    name: string,
    date: string,
    [cash, set]: [number, number],
    to?: string
  ): SupplierEvent => ({
    ...at(name, date),
    ...{ kind: 'payment', unclear: zero, opening: name === 'opening' },
    ...{ amount: m(cash), shown: m(cash), set: m(set) },
    links: to ? [{ invoice: to, amount: m(30) }] : [],
  });
  const linked = payment('later', '2027-03-01', [30, 0], 'goods');
  const set = payment('later', '2027-03-01', [0, 30], 'asset');
  const told = (onSite: boolean, date: string, later: SupplierEvent) => {
    const bill = (name: string, on: string, assets: number): SupplierEvent => ({
      ...at(name, on),
      ...{ kind: 'bill', invoice: name, total: m(30), foreign: false },
      assets: new Map(assets ? [['asset', m(assets)]] : []),
      onSite: onSite && assets > 0,
    });
    const { payments, named } = assetPayments(
      [
        payment('opening', '2026-01-01', [30, 0]),
        bill('goods', '2026-06-01', 0),
        bill('asset', date, 30),
        later,
      ],
      zero,
      0
    );
    return [
      payments.map((p) => [p.at.referenceName, p.amount.float]),
      named.map((n) => [n.at.referenceName, n.reason]),
    ];
  };
  const [before, after] = ['2027-02-01', '2027-04-01'];
  for (const [what, later] of [
    ['a link', linked],
    ['an advance set against it', set],
  ] as const)
    t.deepEqual(
      told(false, before, later),
      [[['later', 30]], [['later', 'correctedHere']]],
      `a machine, by ${what}: on line 21 there, and named`
    );
  for (const [what, date, later] of [
    ['billed before a link', before, linked],
    ['billed after it', after, linked],
    ['by an advance set against it', before, set],
  ] as const)
    t.deepEqual(
      told(true, date, later),
      [[], []],
      `a contractor, ${what}: paid before the books, so on no line 21`
    );
  t.end();
});

test('one entry that corrects two payments: named with the earlier one, none if before the books', (t) => {
  const at = (referenceName: string, date: string) => ({
    ...{ referenceType: 'X', referenceName, date },
    ...{ party: 'S', payable: '331' },
  });
  const payment = (
    name: string,
    date: string,
    amount: number,
    to?: string
  ): SupplierEvent => ({
    ...at(name, date),
    ...{ kind: 'payment', unclear: zero, set: zero },
    ...{ amount: m(amount), shown: m(amount), opening: name === 'opening' },
    links: to ? [{ invoice: to, amount: m(amount) }] : [],
  });
  const paidOn = (first: string) =>
    assetPayments(
      [
        payment(first, '2026-01-01', 30),
        {
          ...at('machine', '2026-06-01'),
          ...{ kind: 'bill', invoice: 'machine', total: m(60), foreign: false },
          assets: new Map([['asset', m(60)]]),
          onSite: false,
        },
        payment('cash', '2026-08-01', 30),
        payment('linked', '2026-09-01', 60, 'machine'),
      ],
      zero,
      0
    )
      .named.filter((n) => n.reason === 'correctedHere')
      .map((n) => [n.at.referenceName, n.paidOn]);
  t.deepEqual(paidOn('advance'), [['linked', '2026-01-01']], 'the earlier');
  t.deepEqual(paidOn('opening'), [['linked', undefined]], 'before the books');
  t.end();
});
