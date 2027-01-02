/**
 * Issue 390: which VAT an entry took off 33311, by what was due. By hand
 * first, then random books: [22] never gets too high by it.
 */
import test from 'tape';
import { taxParts, TaxMove } from '../contractorTaxPaid';

const month = (date: string) => `${date.slice(0, 7)}-01`;
const quarter = (date: string) => {
  const first = Math.floor((Number(date.slice(5, 7)) - 1) / 3) * 3 + 1;
  return `${date.slice(0, 4)}-${String(first).padStart(2, '0')}-01`;
};
type Short = [kind: TaxMove['kind'], date: string, amount: number];
const movesOf = (rows: Short[]): TaxMove[] =>
  rows.map(([kind, date, amount], i) => ({
    kind,
    date: `2026-${date}`,
    amount: BigInt(amount),
    ...(/named/.test(kind) ? { name: `JV-${i}` } : {}),
  }));
/** What counts otherwise than the entry says: below zero, as own VAT. */
const decided = (rows: Short[], start = month) => {
  const { theirs, own } = taxParts(movesOf(rows), start);
  return [
    ...theirs.map((p) => [p.name, Number(p.amount)]),
    ...own.map((p) => [p.name, -Number(p.amount)]),
  ];
};

test('390: which tax a payment that names nobody paid', (t) => {
  t.deepEqual(
    decided([
      ['own', '07-05', -710],
      ['withheld', '07-20', 320],
      ['unnamed', '08-10', 320],
    ]),
    [['JV-2', 320]],
    'nothing own was due: the contractor’s'
  );
  t.deepEqual(
    decided([
      ['own', '07-05', 500],
      ['withheld', '07-20', 320],
      ['unnamed', '08-20', 500],
      ['own', '08-25', -700],
    ]),
    [],
    'the company’s own VAT of July, in August'
  );
  t.deepEqual(
    decided([
      ['own', '07-05', 500],
      ['withheld', '07-20', 320],
      ['unnamed', '08-20', 820],
    ]),
    [['JV-2', 320]],
    'both in one entry'
  );
  t.deepEqual(
    decided([
      ['own', '07-05', 500],
      ['own', '08-05', -600],
      ['withheld', '08-20', 320],
      ['unnamed', '09-20', 500],
    ]),
    [],
    'July’s, paid late: August’s credit doesn’t pay it'
  );
  t.deepEqual(
    decided([
      ['own', '07-05', -710],
      ['unnamed', '07-19', 320],
      ['withheld', '07-20', 320],
    ]),
    [['JV-1', 320]],
    'dated before the entry that withheld it'
  );
  t.deepEqual(
    decided([
      ['own', '07-05', -710],
      ['withheld', '07-20', 320],
      ['unnamed', '08-10', 400],
      ['withheld', '08-20', 50],
      ['withheld', '08-21', 100],
    ]),
    [['JV-2', 400]],
    'never more than was paid'
  );
  t.deepEqual(
    decided([
      ['withheld', '07-20', 320],
      ['named', '07-28', 320],
      ['unnamed', '08-10', 200],
    ]),
    [],
    'nothing of theirs is open: the company’s own, paid too much'
  );
  t.deepEqual(
    decided([
      ['named', '07-20', 30],
      ['withheld', '07-28', 100],
      ['unnamed', '08-10', 200],
    ]),
    [['JV-2', 70]],
    'a payment that named them counts, also one before'
  );
  t.deepEqual(
    decided([
      ['own', '07-05', 500],
      ['withheld', '07-10', 320],
      ['unnamed', '07-20', 320],
    ]),
    [['JV-2', 320]],
    'July’s own VAT isn’t due in July'
  );
  t.deepEqual(
    decided([
      ['own', '07-05', 500],
      ['withheld', '07-20', 320],
      ['named', '08-15', 820],
      ['own', '08-20', -700],
      ['withheld', '08-25', 40],
      ['unnamed', '09-10', 40],
    ]),
    [
      ['JV-5', 40],
      ['JV-2', -500],
    ],
    'one slip for both, and named: July’s own VAT is paid by it'
  );
  t.deepEqual(
    decided([
      ['own', '07-05', 500],
      ['withheld', '07-20', 320],
      ['named', '08-15', 320],
      ['unnamed', '10-20', 500],
    ]),
    [],
    'two months late, still the company’s own'
  );
  const quarterly: Short[] = [
    ['own', '07-05', 500],
    ['withheld', '08-01', 320],
    ['unnamed', '08-10', 320],
    ['own', '09-05', -600],
  ];
  t.deepEqual(decided(quarterly), [], 'by month, July’s was due');
  t.deepEqual(decided(quarterly, quarter), [['JV-2', 320]], 'by quarter, not');
  t.end();
});

test('390: what a payment that names them gives back', (t) => {
  const first: Short[] = [
    ['own', '07-05', 500],
    ['withheld', '07-10', 320],
    ['unnamed', '07-15', 100],
  ];
  t.deepEqual(decided(first), [['JV-2', 100]], 'July’s own isn’t due yet');
  t.deepEqual(
    decided([...first, ['named', '07-20', 320]]),
    [],
    'the contractor is paid by name: that was own VAT, paid early'
  );
  t.deepEqual(
    decided([...first, ['named', '07-20', 250]]),
    [['JV-2', 70]],
    'only what is more than they were owed'
  );
  t.deepEqual(
    decided([...first, ['named', '08-20', 820]]),
    [['JV-3', -400]],
    'then the own VAT that is still due'
  );
  // No more than own VAT can take: beyond, the tax was paid twice.
  const twice: Short[] = [
    ['withheld', '07-10', 320],
    ['unnamed', '07-12', 320],
    ['named', '07-20', 320],
  ];
  for (const [due, back] of [
    [0, 0],
    [200, 200],
    [500, 320],
  ])
    t.deepEqual(
      decided([['own', '07-25', due], ...twice]),
      back < 320 ? [['JV-2', 320 - back]] : [],
      `paid twice, ${due} own due in that July`
    );
  t.deepEqual(
    decided([
      ...twice,
      ['own', '08-05', 500],
      ['unnamed', '09-20', 500],
      ['named', '09-21', 90],
    ]),
    [['JV-1', 320]],
    'nor what is due for a later month'
  );
  t.deepEqual(
    decided([
      ['withheld', '07-10', 320],
      ['unnamed', '07-12', 320],
      ['own', '08-05', 500],
      ['named', '08-20', 320],
    ]),
    [['JV-1', 320]],
    'also when it is paid by name in that later month'
  );
  t.deepEqual(
    decided([
      ['own', '07-05', 9],
      ['own', '08-05', 91],
      ['withheld', '08-10', 100],
      ['unnamed', '08-11', 40],
      ['unnamed', '08-12', 60],
      ['named', '08-20', 60],
    ]),
    [
      ['JV-3', 31],
      ['JV-4', 9],
    ],
    'from the latest back'
  );
  t.deepEqual(
    decided([
      ['own', '07-05', -9],
      ['unnamed', '07-06', 40],
      ['unnamed', '07-07', 60],
      ['withheld', '07-10', 60],
    ]),
    [['JV-2', 60]],
    'and taken from the latest back'
  );
  t.deepEqual(
    decided([
      ['own', '07-05', 500],
      ['withheld', '08-05', 320],
      ['settled', '08-06', 200],
      ['unnamed', '08-20', 500],
    ]),
    [],
    'set off by VAT that no return deducts: the return asks for it still'
  );
  t.deepEqual(
    decided([
      ...first,
      ['named', '07-20', 320],
      ['withheld', '08-05', 50],
      ['unnamed', '08-20', 450],
    ]),
    [['JV-5', 50]],
    'what was given back is no more the contractor’s'
  );
  t.end();
});

test('390: own VAT set off by VAT no return deducts, and paid as well', (t) => {
  const twice = (paid: Short[], day = '2026-10-01') =>
    Number(
      taxParts(
        movesOf([['own', '07-05', 500], ['settled', '07-31', 200], ...paid]),
        month
      ).paidTwice(day)
    );
  t.equal(twice([]), 0, 'not paid: only set off');
  t.equal(twice([['unnamed', '08-20', 300]]), 0, 'the rest paid');
  t.equal(twice([['unnamed', '08-20', 400]]), 100, 'a part of it twice');
  t.equal(twice([['unnamed', '08-20', 500]]), 200, 'all of it twice');
  t.equal(twice([['named', '08-20', 500]]), 200, 'also by one that names them');
  t.equal(
    twice([['unnamed', '08-20', 900]]),
    200,
    'never more than was set off: the rest is paid too much'
  );
  t.equal(
    twice([['unnamed', '08-20', 500]], '2026-08-01'),
    0,
    'not before it is paid'
  );
  t.end();
});

test('390: random books, [22] is never too high by it', (t) => {
  let seed = 390;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((seed / 2147483648) * n);
  };
  const seen = {
    all: 0,
    higher: 0,
    right: 0,
    theirs: 0,
    own: 0,
    later: 0,
    last: 0,
  };
  const wrong: string[] = [];
  const kinds = ['own', 'own', 'withheld', 'named', 'unnamed'] as const;
  for (let run = 0; run < 6000 && wrong.length < 3; run++) {
    const start = run % 2 ? quarter : month;
    const two = (n: number) => String(n).padStart(2, '0');
    const moves = movesOf(
      Array.from({ length: 3 + random(10) }, (): Short => {
        const kind = kinds[random(kinds.length)];
        return [
          kind,
          `${two(1 + random(9))}-${two(1 + random(28))}`,
          1 + random(40) - (kind === 'own' ? 20 : 0),
        ];
      })
    );
    const total = (rows: { amount: bigint }[]) =>
      rows.reduce((n, r) => n + Number(r.amount), 0);
    const of = (kind: TaxMove['kind']) =>
      total(moves.filter((m) => m.kind === kind));
    const parts = taxParts(moves, start);
    // The credit that the last return carries forward, whatever was paid.
    const nets = new Map<string, number>();
    for (const m of moves)
      if (m.kind === 'own') {
        const key = start(m.date);
        nets.set(key, (nets.get(key) ?? 0) + Number(m.amount));
      }
    let credit = 0;
    for (const key of [...nets.keys()].sort())
      credit = Math.max(0, credit - nets.get(key)!);
    // 1331 less 33311 on 1 October, and with the contractors' VAT put back.
    const books = of('named') + of('unnamed') - of('own') - of('withheld');
    const theirs =
      of('withheld') - of('named') + total(parts.own) - total(parts.theirs);
    const today = Math.max(0, books);
    const now = Math.max(0, books + theirs);
    const amounts = new Map(moves.map((m) => [m.name, m.amount]));
    if (
      now > Math.max(credit, today) ||
      [...parts.theirs, ...parts.own].some(
        (p) => p.amount <= BigInt(0) || p.amount > amounts.get(p.name)!
      )
    )
      wrong.push(
        JSON.stringify({ moves, credit, today, now, parts }, (_, v: unknown) =>
          typeof v === 'bigint' ? Number(v) : v
        )
      );
    // By one that names them, own VAT is never paid beyond what is due.
    const last = moves
      .filter((m) => m.kind === 'named')
      .sort((x, y) => x.date.localeCompare(y.date))
      .pop();
    if (last) {
      const due = [...nets.keys()]
        .filter((key) => key <= last.date)
        .sort()
        .reduce(
          ({ sum, left }, key) => {
            const net = nets.get(key)! - left;
            return { sum: sum + Math.max(0, net), left: Math.max(0, -net) };
          },
          { sum: 0, left: 0 }
        ).sum;
      const [before, after] = [false, true].map((with_) => {
        const some = moves.filter(
          (m) =>
            m.kind === 'own' ||
            (m === last
              ? with_
              : m.date < last.date ||
                (m.date === last.date && m.kind !== 'unnamed'))
        );
        const p = taxParts(some, start);
        const paid =
          total(some.filter((m) => m.kind === 'unnamed')) -
          total(p.theirs) +
          total(p.own);
        return Math.max(0, paid - due);
      });
      if (after > before) wrong.push(`paid beyond: ${run}`);
      seen.last++;
    }
    // What is entered later only takes more to the contractors, but for a
    // payment that names them: it gives back what was a guess.
    const cut = '2026-07-01';
    const until = (p: { theirs: { date: string; amount: bigint }[] }) =>
      total(p.theirs.filter((x) => x.date < cut));
    const short = taxParts(
      moves.filter((m) => m.date < cut),
      start
    );
    const ownParts = (p: typeof parts) =>
      total(p.own.filter((x) => x.date < cut));
    const named = moves.some((m) => m.kind === 'named' && m.date >= cut);
    if (
      (!named && until(parts) < until(short)) ||
      ownParts(parts) !== ownParts(short)
    )
      wrong.push(`later: ${run}`);
    if (until(parts) > until(short)) seen.later++;
    seen.all++;
    if (now > today) seen.higher++;
    if (now === credit) seen.right++;
    if (parts.theirs.length) seen.theirs++;
    if (parts.own.length) seen.own++;
  }
  t.deepEqual(wrong, [], 'above neither the credit carried nor today’s figure');
  t.equal(seen.all, 6000, 'all of them');
  t.ok(
    seen.higher > 600 &&
      seen.theirs > 600 &&
      seen.own > 200 &&
      seen.later > 200,
    `each happens: ${JSON.stringify(seen)}`
  );
  t.end();
});
