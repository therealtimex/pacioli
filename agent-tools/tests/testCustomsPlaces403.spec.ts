/**
 * Issue 403 (Vietnam): which return has the VAT of which customs slip, from
 * plain records: by the slip's month, by what the filed return's [24a] says,
 * and by the owner's answer where it doesn't tell. Million đồng.
 */
import test from 'tape';
import {
  bookedOf,
  Declaration,
  FiledImports,
  monthOf,
  Placed,
  placeSlips,
} from '../vat/customsRecords';
import { Customs, customsFigures } from '../vat/customs';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';

const m = (v: number) => parseUnits(v * 1e6) as Units;
const inM = (v: Units) => Number(formatUnits(v)) / 1e6;

const slips = (...all: [name: string, period: string, vat: number][]) =>
  all.map(([name, period, vat]) => ({ name, period, vat: m(vat) }));
const filed = (
  period: string,
  claimed: number | null,
  more: Partial<FiledImports> = {}
): FiledImports => ({
  period,
  claimed: claimed === null ? null : m(claimed),
  others: ZERO,
  ...more,
});
const short = (places: Map<string, Placed>) =>
  Object.fromEntries(
    [...places].map(([name, { place: p, had }]) => [
      name,
      ('on' in p
        ? p.on
        : 'asks' in p
        ? `asks ${p.asks}`
        : 'unsaid' in p
        ? `unsaid ${p.unsaid}`
        : p.none) + had.map((h) => `, ${inM(h.vat)} in ${h.in}`).join(''),
    ])
  );

test('403: a slip’s month is the later one of its day and the declaration’s', (t) => {
  t.equal(monthOf('2026-09-05', '2026-08-28'), '2026-09-05');
  t.equal(monthOf('2026-08-28', '2026-09-02'), '2026-09-02', 'paid before');
  t.end();
});

test('403: on which return a slip is', (t) => {
  const none = () => false;
  const past = (upTo: string) => (period: string) => period <= upTo;
  const is = (
    why: string,
    got: Map<string, Placed>,
    expected: Record<string, string>
  ) => t.deepEqual(short(got), expected, why);
  const two = slips(['A', '2026-08', 17], ['B', '2026-09', 33]);

  is('nothing recorded, nothing due', placeSlips(two, [], none), {
    A: '2026-08',
    B: '2026-09',
  });
  is(
    'August was due, and isn’t recorded',
    placeSlips(two, [], past('2026-08')),
    {
      A: 'due',
      B: '2026-09',
    }
  );
  is(
    'recorded with it, due or not',
    placeSlips(two, [filed('2026-08', 17)], past('2026-08')),
    { A: '2026-08', B: '2026-09' }
  );
  is(
    'recorded without it',
    placeSlips(two, [filed('2026-08', 0)], past('2026-08')),
    { A: 'left', B: '2026-09' }
  );
  is('a part of it', placeSlips(two, [filed('2026-08', 10)], none), {
    A: 'asks 2026-08',
    B: '2026-09',
  });
  // Cleared in August, on August's return, paid in September.
  is(
    'claimed too soon: September can’t tell, whatever it has',
    placeSlips(
      slips(['B', '2026-09', 33]),
      [filed('2026-08', 33), filed('2026-09', 0)],
      none
    ),
    { B: 'asks 2026-09' }
  );
  is(
    'imports without a declaration are in [24a] too',
    placeSlips(two, [filed('2026-08', 20, { others: m(3) })], none),
    { A: '2026-08', B: '2026-09' }
  );
  is(
    'a slip entered after its return was recorded, beside one it had',
    placeSlips(
      slips(['A', '2026-08', 17], ['C', '2026-08', 5]),
      [filed('2026-08', 17)],
      none
    ),
    { A: 'asks 2026-08', C: 'asks 2026-08' }
  );
  t.end();
});

test('403: a [38] of slips that were left out makes nothing later unsure', (t) => {
  const three = slips(
    ['A', '2026-08', 33],
    ['B', '2026-10', 7],
    ['C', '2026-11', 5]
  );
  const had = [
    filed('2026-08', 0),
    filed('2026-09', 0, { more: m(15) }),
    filed('2026-10', 7),
    filed('2026-11', 0),
  ];
  t.deepEqual(short(placeSlips(three, had, () => false)), {
    A: 'left, 15 in 2026-09',
    B: '2026-10',
    C: 'left',
  });
  t.end();
});

test('403: a [37] took back more than is gone', (t) => {
  const none = () => false;
  const back = (more: number) => filed('2026-09', 0, { more: m(more) });
  const two = slips(['A', '2026-07', 7], ['B', '2026-08', 33]);
  const had = [filed('2026-07', 7), filed('2026-08', 33)];
  for (const [more, expected] of [
    [-10, { A: '2026-07', B: 'left, 23 in 2026-08' }],
    [-33, { A: '2026-07', B: 'left' }],
    [-35, { A: 'left, 5 in 2026-07', B: 'left' }],
  ] as const)
    t.deepEqual(
      short(placeSlips(two, [...had, back(more)], none)),
      expected,
      `${-more}: of the last one first`
    );
  // 53 filed, 33 of them known: it goes once the 20 are taken back.
  const more = [filed('2026-07', 7), filed('2026-08', 53)];
  for (const [last, B] of [
    [[], 'asks 2026-08'],
    [[back(-19)], 'asks 2026-08'],
    [[back(-20)], '2026-08'],
  ] as const)
    t.deepEqual(short(placeSlips(two, [...more, ...last], none)), {
      A: '2026-07',
      B,
    });
  t.deepEqual(
    short(placeSlips(two, [filed('2026-07', 7), filed('2026-08', 20)], none)),
    { A: '2026-07', B: 'asks 2026-08' },
    'less than its slips: asked'
  );
  t.end();
});

test('403: a return that is recorded again counts once', (t) => {
  const two = slips(['A', '2026-07', 7], ['B', '2026-08', 33]);
  t.deepEqual(
    short(
      placeSlips(
        two,
        [
          filed('2026-07', 0),
          filed('2026-08', 33),
          filed('2026-08', 40, { again: true }),
        ],
        () => false
      )
    ),
    { A: 'left', B: '2026-08' }
  );
  t.end();
});

test('403: a [22] from the books had a slip’s VAT', (t) => {
  const none = () => false;
  const at = (its: ReturnType<typeof slips>, had: FiledImports[]) =>
    short(placeSlips(its, had, none));
  const three = slips(
    ['A', '2026-07', 33],
    ['B', '2026-08', 10],
    ['C', '2026-10', 4]
  );
  const august = filed('2026-08', 0, { in22: new Set(['A', 'C']) });
  const both = { A: 'left, 33 in 2026-08', C: 'left, 4 in 2026-08' };
  t.deepEqual(at(three, [august]), { ...both, B: 'left' });
  t.deepEqual(
    at(three, [august, filed('2026-09', 0, { more: m(10) })]),
    { ...both, B: 'left, 10 in 2026-09' },
    'then [38] is of the other one'
  );
  t.deepEqual(
    at(three, [august, filed('2026-10', 0)]),
    { ...both, B: 'left' },
    'its own month’s return doesn’t have it again'
  );
  t.deepEqual(
    at(three, [
      filed('2026-07', 0, { more: m(33) }),
      { ...august, back: m(23) },
    ]),
    { ...both, B: 'asks 2026-08' },
    'what [38] had before can be of the others: that is asked'
  );
  t.deepEqual(
    at(three, [filed('2026-07', 33), august]),
    { A: '2026-07', B: 'left', C: both.C },
    'on its own return: a [22] can have that'
  );
  t.deepEqual(
    at(three, [filed('2026-07', 5), august]),
    { ...both, A: 'asks 2026-07, 33 in 2026-08', B: 'left' },
    'nothing is asked for then'
  );
  // Filed with just that much more VAT: its [22] was without them.
  const apart = (more: number, period = '2026-08') =>
    filed(period, 0, { in22: august.in22, apart: m(more) });
  t.deepEqual(
    at(three, [apart(37)]),
    { A: '2026-07', B: 'left', C: '2026-10' },
    'like any other slip'
  );
  t.deepEqual(
    at(three, [filed('2026-07', 0), apart(37), filed('2026-10', 4)]),
    { A: 'left', B: 'left', C: '2026-10' },
    'also with its own return recorded'
  );
  for (const other of [33, 36, 38, -37])
    t.deepEqual(
      at(three, [apart(other), filed('2026-10', 0)]),
      { A: 'asks 2026-08', C: 'left', B: 'left' },
      `${other} apart: asked, unless its own month’s record says it`
    );
  for (const [july, says] of [
    [33, '2026-07'],
    [0, 'left'],
    [5, 'asks 2026-07'],
    [null, 'unsaid 2026-07'],
  ] as const)
    t.equal(
      at(three, [filed('2026-07', july), apart(36)]).A,
      says,
      `July’s [24a] ${String(july)} decides`
    );
  t.deepEqual(
    at(three, [
      filed('2026-07', 0),
      apart(36),
      filed('2026-09', 0, { more: m(33) }),
    ]),
    { A: 'left, 33 in 2026-09', B: 'left', C: 'asks 2026-08' },
    'then [38] can have it'
  );
  // Less than 1,000 đồng is rounding.
  for (const by of [0.000001, -0.000999]) {
    t.deepEqual(
      at(three, [apart(by)]),
      { ...both, B: 'left' },
      `${by}: in [22]`
    );
    t.deepEqual(
      at(three, [apart(37 + by)]),
      { A: '2026-07', B: 'left', C: '2026-10' },
      `37 and ${by}: without them`
    );
  }
  t.equal(at(three, [apart(0.001)]).A, 'asks 2026-08', '1,000 đồng isn’t');
  t.deepEqual(
    at(three, [filed('2026-07', 33), apart(4)]),
    { A: '2026-07', B: 'left', C: '2026-10' },
    'one on its own return isn’t counted for it'
  );
  t.end();
});

test('403: what filed returns have beyond the rest is of slips left out', (t) => {
  const none = () => false;
  const A = slips(['A', '2026-08', 33]);
  const aug = filed('2026-08', 0);
  /** What a return has in [38], or in [37]; and in [24a], which has nothing. */
  const more = (period: string, vat: number, claimed = 0, others = 0) =>
    filed(period, claimed, {
      [vat < 0 ? 'back' : 'more']: m(Math.abs(vat)),
      others: m(others),
    });
  const early = slips(['A', '2026-08', 10], ['B', '2026-09', 33]);
  const [sep, oct] = ['2026-09', '2026-10'];
  for (const [why, its, had, expected] of [
    ['whole', A, [aug, more(sep, 33)], 'left, 33 in 2026-09'],
    ['a part', A, [aug, more(sep, 15)], 'left, 15 in 2026-09'],
    [
      'and the rest',
      A,
      [aug, more(sep, 15), more(oct, 18)],
      'left, 15 in 2026-09, 18 in 2026-10',
    ],
    ['more than it', A, [aug, more(sep, 40)], 'left, 33 in 2026-09'],
    [
      'just one of them',
      slips(['A', '2026-08', 13], ['B', '2026-08', 20]),
      [aug, more(sep, 20)],
      'left|left, 20 in 2026-09',
    ],
    [
      'just one of them, and taken back',
      slips(['A', '2026-08', 13], ['B', '2026-08', 20]),
      [aug, more(sep, 33), more(oct, -13)],
      'left, 13 in 2026-09, -13 in 2026-10|left, 20 in 2026-09',
    ],
    [
      '5 too much, and [37] of the same return takes it back',
      early,
      [filed('2026-08', 15), more(sep, -5)],
      '2026-08|left',
    ],
    [
      'the same, and then in [38]',
      early,
      [filed('2026-08', 15), more(sep, -5), more(oct, 33)],
      '2026-08|left, 33 in 2026-10',
    ],
    [
      '5 too much, taken back a return later',
      early,
      [filed('2026-08', 15), filed(sep, 0), more(oct, -5)],
      '2026-08|left',
    ],
    [
      'the same, and then in [38]: a return later',
      early,
      [filed('2026-08', 15), filed(sep, 0), more(oct, -5), more('2026-11', 33)],
      '2026-08|left, 33 in 2026-11',
    ],
    [
      'taken back, and more in [38] than was left out: its own is clear',
      early,
      [filed('2026-08', 15), { ...more(sep, -5, 33), more: m(7) }],
      '2026-08|2026-09',
    ],
    [
      'the same after a [38] that is explained',
      slips(['A', '2026-08', 10], ['B', oct, 33]),
      [aug, more(sep, 5), more(oct, 9, 33)],
      'left, 5 in 2026-09, 5 in 2026-10|2026-10',
    ],
    [
      'not taken back',
      early,
      [filed('2026-08', 15), filed(sep, 0)],
      'asks 2026-08|asks 2026-09',
    ],
    [
      'taken back in part',
      early,
      [filed('2026-08', 15), filed(sep, 0), more(oct, -4)],
      'asks 2026-08|asks 2026-09',
    ],
    [
      'too early, and moved',
      slips(['A', sep, 33]),
      [filed('2026-08', 33), more(sep, -33, 33)],
      sep,
    ],
    [
      'taken back in [37]',
      A,
      [aug, more(sep, 33), more(oct, -33)],
      'left, 33 in 2026-09, -33 in 2026-10',
    ],
    ['in [24a] of the next', A, [aug, filed(sep, 33)], 'left, 33 in 2026-09'],
    [
      'beside an import without papers that waits too',
      A,
      [filed('2026-08', 0, { others: m(10) }), more(sep, 33)],
      'left, 23 in 2026-09',
    ],
    ['a return before it', A, [more('2026-07', 0), aug], 'left'],
    [
      'the oldest first',
      slips(['A', '2026-08', 33], ['B', '2026-08', 5]),
      [aug, more(sep, 35)],
      'left, 33 in 2026-09|left, 2 in 2026-09',
    ],
    [
      'with its own in [24a]',
      slips(['A', '2026-08', 33], ['B', '2026-09', 5]),
      [aug, filed(sep, 38)],
      'left, 33 in 2026-09|2026-09',
    ],
    [
      'and with more than both',
      slips(['A', '2026-08', 33], ['B', '2026-09', 5]),
      [aug, filed(sep, 40)],
      'left, 33 in 2026-09|asks 2026-09',
    ],
    [
      '[24a] isn’t in the record',
      A,
      [filed('2026-08', null)],
      'unsaid 2026-08',
    ],
    [
      'nor covered by [38] then',
      A,
      [filed('2026-08', null), more(sep, 33)],
      'unsaid 2026-08',
    ],
  ] as const)
    t.equal(
      Object.values(short(placeSlips([...its], [...had], none))).join('|'),
      expected,
      `${why}: ${expected}`
    );
  t.end();
});

test('403: the entry has to have the VAT of all that name it', (t) => {
  const d = (name: string, vat: number, entry: string | null) =>
    ({ name, vat: m(vat), entry } as Declaration);
  const has = (input: number) =>
    new Map([['JV-1', { date: '2026-08-05', input: m(input) }]]);
  const both = [d('1', 10, 'JV-1'), d('2', 5, 'JV-1'), d('3', 1, null)];
  t.deepEqual([...bookedOf(both, has(15))], ['1', '2']);
  t.deepEqual([...bookedOf(both, has(20))], ['1', '2'], 'more stands there');
  t.deepEqual([...bookedOf(both, has(14))], [], 'short: each of them waits');
  t.deepEqual([...bookedOf(both, new Map())], [], 'cancelled, or gone');
  t.end();
});

const onOf = (x: Customs, period: string) =>
  x.on(`${period}-01`, `${period}-31`);
const month = (day: string) => day.slice(0, 7);
/** Cleared on a day, with its value, duty and VAT, its entry and its slips. */
const cleared = (
  name: string,
  date: string,
  [value, duty, vat]: number[],
  entry: string | null,
  paid: [day: string, vat: number][] = []
): Declaration => ({
  ...{ name, number: name, date, party: 'NCC', vat: m(vat), entry },
  goods: [
    {
      ...{ value: m(value), duty: m(duty), otherTaxes: null, vat: m(vat) },
      ...{ bill: null, billLine: null, billShare: ZERO },
    },
  ],
  slips: paid.map(([day, v], k) => ({
    ...{ name: `${name}-${k}`, slipNo: String(k), paidBy: 'JV-P' },
    paper: `${name}-${k}`,
    ...{ day: monthOf(day, date), vat: m(v) },
  })),
});

test('403: the figures of declared imports', (t) => {
  const figures = (
    all: Declaration[],
    entries: [name: string, date: string, input: number][],
    of: { filed?: FiledImports[]; due?: string } = {}
  ) =>
    customsFigures(
      all,
      new Map(entries.map(([n, date, v]) => [n, { date, input: m(v) }])),
      {
        periodOf: month,
        filed: of.filed ?? [],
        overdue: (p) => p <= (of.due ?? ''),
      }
    );

  // Cleared in August, paid on 5 September.
  const late = cleared('D1', '2026-08-28', [300, 30, 33], 'JV-1', [
    ['2026-09-05', 33],
  ]);
  const booked: [string, string, number][] = [['JV-1', '2026-08-28', 33]];
  let x = figures([late], booked);
  t.equal(onOf(x, '2026-08').vat, ZERO, 'August: not paid yet');
  t.equal(inM(onOf(x, '2026-09').vat), 33);
  t.equal(inM(onOf(x, '2026-09').value), 330, 'with the duty');
  t.equal(inM(x.carried('2026-09-01')), -33, 'the books have it already');
  t.equal(x.carried('2026-10-01'), ZERO, 'on September’s return by then');
  t.equal(inM(x.onBooks('2026-08-01', '2026-08-31').get('JV-1') as Units), 33);
  t.equal(x.waitForSlip.length, 0);

  x = figures([late], booked, { due: '2026-09' });
  t.equal(inM(x.carried('2026-10-01')), -33, 'September wasn’t recorded');
  t.equal(onOf(x, '2026-09').vat, ZERO);

  // Entered in the books a month after it was on a return.
  x = figures([late], [['JV-1', '2026-10-02', 33]]);
  t.equal(inM(x.carried('2026-10-01')), 33);
  t.equal(x.carried('2026-11-01'), ZERO);

  // In three parts, and one part still open: the value goes by the VAT.
  const parts = cleared('D2', '2026-08-10', [100, 0, 10], 'JV-1', [
    ['2026-08-10', 1 / 3],
    ['2026-09-10', 1 / 3],
    ['2026-10-10', 10 - 2 / 3],
  ]);
  x = figures([parts], [['JV-1', '2026-08-10', 10]]);
  t.equal(
    ['2026-08', '2026-09', '2026-10'].reduce(
      (n, p) => n + onOf(x, p).value,
      ZERO
    ),
    m(100),
    'nothing is lost by rounding'
  );
  const open = cleared('D3', '2026-08-10', [100, 0, 10], 'JV-1', [
    ['2026-08-10', 4],
  ]);
  x = figures([open], [['JV-1', '2026-08-10', 10]]);
  t.equal(inM(x.waitForSlip[0].unpaid), 6);
  t.equal(inM(onOf(x, '2026-08').value), 40);
  t.equal(inM(x.carried('2026-09-01')), -6);

  x = figures([open], []);
  t.deepEqual(x.waitForEntry, [open], 'no entry: on no return');
  t.equal(onOf(x, '2026-08').vat, ZERO);
  t.equal(x.carried('2026-09-01'), ZERO, 'nor in the books');

  t.equal(
    inM(x.carried('2026-09-01', '2026-08-05')),
    0,
    'no entry, and no slip up to that day'
  );
  x = figures([late], booked);
  t.equal(
    inM(x.carried('2026-10-01', '2026-09-04')),
    -33,
    'on the day before it was paid'
  );

  // Other taxes than duty are in the value too; without VAT there is no slip.
  const other = cleared('D5', '2026-08-10', [100, 10, 13], 'JV-1', [
    ['2026-08-10', 13],
  ]);
  other.goods[0].otherTaxes = m(20);
  const free = cleared('D6', '2026-08-12', [40, 5, 0], 'JV-2');
  x = figures(
    [other, free],
    [
      ['JV-1', '2026-08-10', 13],
      ['JV-2', '2026-08-12', 0],
    ]
  );
  t.equal(inM(onOf(x, '2026-08').value), 175);
  t.deepEqual(
    onOf(x, '2026-08').free.map((f) => [f.declaration.name, inM(f.value)]),
    [['D6', 45]]
  );

  // Left out in August, and in [38] of September: whole, a part, or not.
  const aug = cleared('D7', '2026-08-10', [330, 0, 33], 'JV-1', [
    ['2026-08-10', 33],
  ]);
  const in38 = (vat: number) =>
    figures([aug], [['JV-1', '2026-08-10', 33]], {
      filed: [filed('2026-08', 0), filed('2026-09', 0, { more: m(vat) })],
    });
  const of = (c: Customs) => [
    inM(c.slips[0].rest),
    inM(c.inFiled('2026-09')),
    inM(c.carried('2026-09-01')),
    inM(c.carried('2026-10-01')),
    onOf(c, '2026-09').vat,
  ];
  t.deepEqual(of(in38(33)), [0, 33, -33, 0, ZERO]);
  t.deepEqual(of(in38(15)), [18, 15, -33, -18, ZERO]);
  t.deepEqual(of(in38(0)), [33, 0, -33, -33, ZERO]);

  // Asked about for its [22]: [24a] there is of others.
  const in22 = { in22: new Set(['D7-0']), apart: m(5) };
  x = figures([aug], [['JV-1', '2026-08-10', 33]], {
    filed: [filed('2026-09', 7, in22)],
  });
  t.deepEqual(of(x), [33, 0, -33, -33, ZERO]);

  // By quarter before, by month since: Q2 is before July.
  const by = customsFigures(
    [cleared('D4', '2026-06-28', [10, 0, 1], 'JV-1', [['2026-06-28', 1]])],
    new Map([['JV-1', { date: '2026-06-28', input: m(1) }]]),
    {
      periodOf: (day) => (day < '2026-07' ? '2026-Q2' : month(day)),
      filed: [],
      overdue: () => false,
    }
  );
  t.equal(by.carried('2026-07-01'), ZERO);
  t.end();
});
