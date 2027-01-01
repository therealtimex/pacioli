/** Issue 434: which typed bills may belong to which goods receipts. */
import test from 'tape';
import { PairPaper, PairPrices, pairsOf } from '../typedPairs';

type Given = [name: string, day: string, units: number, price: number];
const paper = ([name, day, units]: Given): PairPaper => ({
  ...{ name, day, party: 'S' },
  units: new Map([['A', units]]),
});
const pricesOf = (price: Map<string, number>): PairPrices => ({
  of: (name) => price.get(name)!,
  isSame: (r, b) => r === b,
});
const pair = (came: Given[], billed: Given[]) => {
  const price = new Map([...came, ...billed].map((x) => [x[0], x[3]]));
  return Object.fromEntries(
    pairsOf(came.map(paper), billed.map(paper), pricesOf(price))
  );
};

test('pairs by units, the same price first, then the oldest', (t) => {
  const came: Given[] = [
    ['R1', '2026-06-01', 8, 80],
    ['R2', '2026-06-05', 8, 90],
  ];
  t.deepEqual(pair(came, [['B1', '2026-06-10', 8, 90]]), { R2: 'B1' });
  t.deepEqual(pair(came, [['B1', '2026-06-10', 8, 95]]), { R1: 'B1' });
  t.deepEqual(pair(came, [['B1', '2026-06-10', 5, 80]]), {}, 'other units');
  t.deepEqual(
    pair(came, [
      ['B1', '2026-06-10', 8, 95],
      ['B2', '2026-06-11', 8, 80],
    ]),
    { R1: 'B2', R2: 'B1' },
    'a later bill at its price, in the same month'
  );
  t.end();
});

test('a pair stays once its month has ended', (t) => {
  const came: Given[] = [['R1', '2026-06-01', 8, 80]];
  const billed: Given[] = [['B1', '2026-06-10', 8, 90]];
  t.deepEqual(pair(came, billed), { R1: 'B1' });
  const later: Given[] = [...came, ['R2', '2026-07-02', 8, 90]];
  t.deepEqual(pair(later, billed), { R1: 'B1' }, 'R2 came in July');
  t.deepEqual(
    pair(later, [...billed, ['B2', '2026-07-09', 8, 90]]),
    { R1: 'B1', R2: 'B2' },
    'and has its own bill'
  );
  const soon: Given[] = [...came, ['R2', '2026-06-30', 8, 90]];
  t.deepEqual(pair(soon, billed), { R2: 'B1' }, 'R2 came in June');
  t.end();
});

test('right pairs that came crossed are put right, and no others', (t) => {
  const r1: Given = ['R1', '2026-01-20', 8, 80];
  const b2: Given = ['B2', '2026-01-28', 8, 90];
  const r2: Given = ['R2', '2026-02-03', 8, 90];
  const b1: Given = ['B1', '2026-02-05', 8, 80];
  t.deepEqual(pair([r1], [b2]), { R1: 'B2' }, 'January');
  t.deepEqual(pair([r1, r2], [b2]), { R1: 'B2' }, 'only the goods came');
  t.deepEqual(pair([r1, r2], [b2, b1]), { R1: 'B1', R2: 'B2' }, 'both');
  t.deepEqual(
    pair([r1, r2], [b2, ['B1', '2026-02-05', 8, 85]]),
    { R1: 'B2', R2: 'B1' },
    'an open chain stays'
  );
  t.deepEqual(
    pair([r1, ['R2', '2026-02-03', 5, 90]], [b2, ['B1', '2026-02-05', 5, 80]]),
    { R1: 'B2', R2: 'B1' },
    'other units'
  );
  t.deepEqual(
    pair(
      [r1, r2, ['R3', '2026-03-02', 8, 70]],
      [b2, ['B3', '2026-02-10', 8, 70], ['B1', '2026-03-09', 8, 80]]
    ),
    { R1: 'B1', R2: 'B2', R3: 'B3' },
    'three in a ring'
  );
  t.end();
});

test('a pair that an entry names by then is not exchanged', (t) => {
  const price = new Map(
    Object.entries({ R1: 80, R2: 90, B1: 80, B2: 90 }) as [string, number][]
  );
  const found = (named: string) =>
    Object.fromEntries(
      pairsOf(
        [
          { ...paper(['R1', '2026-01-20', 8, 80]), named },
          paper(['R2', '2026-02-03', 8, 90]),
        ],
        [
          paper(['B2', '2026-01-28', 8, 90]),
          paper(['B1', '2026-02-05', 8, 80]),
        ],
        pricesOf(price)
      )
    );
  const crossed = { R1: 'B2', R2: 'B1' };
  t.deepEqual(found('2026-01'), crossed);
  t.deepEqual(found('2026-02'), crossed, 'in the same month');
  t.deepEqual(found('2026-03'), { R1: 'B1', R2: 'B2' }, 'after it');
  t.end();
});

test('each month with the units it had', (t) => {
  const july = (x: PairPaper): PairPaper => ({
    ...x,
    later: [['2026-07', new Map([['A', 5]])]],
  });
  const price = new Map([
    ...([
      ['R1', 80],
      ['R2', 90],
      ['B1', 90],
    ] as [string, number][]),
  ]);
  const found = pairsOf(
    [
      july(paper(['R1', '2026-06-01', 8, 80])),
      paper(['R2', '2026-06-05', 5, 90]),
    ],
    [july(paper(['B1', '2026-06-10', 8, 90]))],
    pricesOf(price)
  );
  t.deepEqual(Object.fromEntries(found), { R1: 'B1' }, 'three went back');
  t.end();
});

test('a thousand papers that fit nothing', (t) => {
  const many = (name: string, more: number) =>
    [...Array(1000).keys()].map((i) => {
      const day = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
      return paper([`${name}${i}`, day, i + more, 80]);
    });
  const from = Date.now();
  t.equal(
    pairsOf(many('R', 1), many('B', 5001), {
      ...{ of: () => 0, isSame: () => true },
    }).size,
    0
  );
  const took = Date.now() - from;
  t.ok(took < 1500, `${took} ms`);
  t.end();
});

test('a thousand bills, each some prices ahead of its goods', (t) => {
  const of = (name: string, ahead: number): Given[] =>
    [...Array(1000).keys()].map((i) => {
      const at = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
      return [`${name}${i}`, at, 8, Math.floor(i / 5) + ahead];
    });
  const [came, billed] = [of('R', 0), of('B', 5)];
  const price = new Map([...came, ...billed].map((x) => [x[0], x[3]]));
  let compared = 0;
  const from = Date.now();
  const found = pairsOf(came.map(paper), billed.map(paper), {
    of: (name) => price.get(name)!,
    isSame: (r, b) => {
      compared++;
      return r === b;
    },
  });
  const took = Date.now() - from;
  t.equal(found.size, 1000);
  t.equal(new Set(found.values()).size, 1000, 'no bill twice');
  t.ok(took < 1500, `${took} ms, ${compared} compared`);
  t.end();
});

test('one bill for all that came, and no other sum', (t) => {
  const came: Given[] = [
    ['R1', '2026-06-01', 5, 80],
    ['R2', '2026-06-05', 3, 80],
  ];
  const bill: Given = ['B1', '2026-06-10', 8, 90];
  t.deepEqual(pair(came, [bill]), { R1: 'B1', R2: 'B1' });
  t.deepEqual(pair([...came, ['R3', '2026-06-07', 2, 80]], [bill]), {});
  t.deepEqual(pair(came, [bill, ['B2', '2026-06-11', 9, 90]]), {});
  t.end();
});
