/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403: beside a [22] from the books the VAT return names no amount of VAT
 * on imports, unless it is of the period's own imports alone. Else it asks for
 * [43] as filed, and names the amount then. Synthetic companies, amounts in
 * million đồng.
 */
import test from 'tape';
import { invokeAgentTool } from '../invoke';
import { company, MONTHLY } from './carCompany381';
import { Any, closeAll } from './vatCompany287';

const M = 1e6;
type Company = Awaited<ReturnType<typeof company>>;
/** `b` booked, `p` paid to customs; below zero: taken back, paid back. */
type Book = [string, 'b' | 'p' | 'cost' | 'opening', number];

async function books(c: Company, all: Book[]) {
  for (const [day, what, m] of all) {
    const date = `2026-${day}`;
    const [on, off] = {
      b: ['1331', '33312'],
      p: ['33312', '1121'],
      cost: ['6422', '33312'],
      opening: ['1331', '33312'],
    }[what];
    await c.entry(date, [
      [on, m],
      [off, -m],
    ]);
  }
}

const NAMED = ['amount', 'unpaid', 'in22'];

async function read(c: Company, period: string, more: Any = {}) {
  const r = (
    await invokeAgentTool(c.fyo, 'get_vat_return', { period, ...more })
  ).result as Any;
  const of = (code: string) => r.issues.find((i: Any) => i.code === code);
  const off = of('IMPORT_VAT_NOT_ON_RETURN');
  const in22 = of('IMPORT_VAT_IN_22');
  return {
    v22: Number(r.indicators.find((i: Any) => i.id === '22').value) / M,
    off,
    in22,
    named: off && 'amount' in off ? Number(off.amount) / M : null,
    asks: !!off?.asks43,
  };
}

/** Neither a field nor a sentence has an amount. */
function silent(t: test.Test, issue: Any, of: string) {
  if (!issue) return;
  t.notOk(
    NAMED.some((k) => k in issue),
    `${of}: no field with an amount`
  );
  t.ok(
    issue.say.every((x: Any) => !Object.keys(x.amounts).length) &&
      !/\d{4,}/.test(issue.message.replace(/33312/g, '')),
    `${of}: no sentence with one`
  );
}

const CASES: Record<
  string,
  {
    books: Book[];
    /** Named without [43]; 'ask': it asks; null: nothing to say. */
    none: number | 'ask' | null;
    /** And with [43] = 0. */
    given: number;
    /** More than that can be too much (VAT taken back, `doubt`). */
    doubt?: number;
    period?: string;
  }
> = {
  'S1 each paid in its month': {
    books: [
      ['09-10', 'b', 10],
      ['09-10', 'p', 10],
      ['10-06', 'b', 6],
      ['10-06', 'p', 6],
    ],
    none: 6,
    given: 6,
  },
  'S2 paid a month later': {
    books: [
      ['09-11', 'b', 5],
      ['10-05', 'p', 5],
    ],
    none: 'ask',
    given: 5,
  },
  'S3 one never paid; 3 of the next taken back and repaid': {
    books: [
      ['09-11', 'b', 5],
      ['10-06', 'b', 6],
      ['10-06', 'p', 6],
      ['10-12', 'b', -3],
      ['10-13', 'p', -3],
    ],
    none: 'ask',
    given: 3,
  },
  'S4 the same, the repayment not booked': {
    books: [
      ['09-11', 'b', 5],
      ['10-06', 'b', 6],
      ['10-06', 'p', 6],
      ['10-12', 'b', -3],
    ],
    none: 'ask',
    given: 6,
    doubt: 3,
  },
  'S3 with the money in before the entry': {
    books: [
      ['09-11', 'b', 5],
      ['10-06', 'b', 6],
      ['10-06', 'p', 6],
      ['10-12', 'p', -3],
      ['10-13', 'b', -3],
    ],
    none: 'ask',
    given: 3,
  },
  'S3, a part of it repaid': {
    books: [
      ['09-11', 'b', 5],
      ['10-06', 'b', 6],
      ['10-06', 'p', 6],
      ['10-12', 'b', -3],
      ['10-13', 'p', -1],
    ],
    none: 'ask',
    given: 5,
    doubt: 2,
  },
  'repaid a month before the entry, another one unpaid': {
    books: [
      ['09-05', 'b', 6],
      ['09-05', 'p', 6],
      ['09-10', 'b', 5],
      ['09-20', 'p', -3],
      ['10-06', 'b', 6],
      ['10-06', 'p', 6],
      ['10-12', 'b', -3],
    ],
    none: 'ask',
    given: 6,
  },
  'paid back, and not taken back yet': {
    books: [
      ['10-06', 'b', 6],
      ['10-06', 'p', 6],
      ['10-20', 'p', -2],
    ],
    none: 'ask',
    given: 4,
  },
  'taken back after the period': {
    books: [
      ['10-06', 'b', 6],
      ['10-06', 'p', 6],
      ['11-05', 'b', -2],
      ['11-06', 'p', -2],
    ],
    none: 6,
    given: 6,
  },
  'S5 taken back and repaid the month before': {
    books: [
      ['09-10', 'b', 10],
      ['09-10', 'p', 10],
      ['09-12', 'b', -4],
      ['09-13', 'p', -4],
      ['10-06', 'b', 6],
      ['10-06', 'p', 6],
    ],
    none: 6,
    given: 6,
  },
  'S6 taken back and repaid in the month': {
    books: [
      ['10-06', 'b', 6],
      ['10-06', 'p', 6],
      ['10-12', 'b', -2],
      ['10-13', 'p', -2],
    ],
    none: 'ask',
    given: 4,
  },
  'S7 one never paid, nothing taken back': {
    books: [
      ['09-11', 'b', 5],
      ['10-06', 'b', 6],
      ['10-06', 'p', 6],
    ],
    none: 'ask',
    given: 6,
  },
  'S8 an earlier one taken back and repaid': {
    books: [
      ['09-10', 'b', 10],
      ['09-10', 'p', 10],
      ['10-06', 'b', 6],
      ['10-06', 'p', 6],
      ['10-12', 'b', -4],
      ['10-13', 'p', -4],
    ],
    none: 'ask',
    given: 2,
  },
  'a cost’s VAT unpaid on 33312 the day before': {
    books: [
      ['09-10', 'cost', 4],
      ['10-06', 'b', 6],
      ['10-06', 'p', 6],
    ],
    none: 'ask',
    given: 2,
  },
  'paid ahead of the import': {
    books: [
      ['09-28', 'p', 6],
      ['10-06', 'b', 6],
    ],
    none: 'ask',
    given: 6,
  },
  'booked on the period’s first day': {
    books: [
      ['10-01', 'b', 6],
      ['10-06', 'p', 6],
    ],
    none: 6,
    given: 6,
  },
  'every import paid, 2 taken back and not repaid': {
    books: [
      ['10-06', 'b', 6],
      ['10-06', 'p', 6],
      ['10-12', 'b', -2],
    ],
    none: 'ask',
    given: 4,
  },
  'booked in the month and not paid yet': {
    books: [['10-06', 'b', 6]],
    none: 0,
    given: 0,
  },
};

test('403: an amount without [43] only for the period’s own', async (t) => {
  for (const [name, x] of Object.entries(CASES)) {
    const c = await company(MONTHLY);
    await books(c, x.books);
    await c.sell(100, '2026-10-21');
    const none = await read(c, '2026-10');
    const given = await read(c, '2026-10', { carriedForwardIn: '0' });
    t.equal(none.asks ? 'ask' : none.named, x.none, `${name}: without [43]`);
    t.equal(given.named, x.given, `${name}: with [43]`);
    t.notOk(given.asks, `${name}: which isn’t asked for then`);
    if (none.asks) {
      silent(t, none.off, name);
      t.match(
        none.off.message,
        /also when it is 0 \(it is 0 if you have never/
      );
      t.match(none.off.message, /Don’t file this return before that\.$/);
      t.ok(none.off.entries.length, `${name}: its entries are named`);
    }
    // What is in [22] is never told by an amount, nor is [38].
    silent(t, none.in22, `${name}, [22]`);
    t.notOk(/\[38\]/.test(none.in22?.message ?? ''), `${name}: nor [38]`);
    const doubt =
      /(\d+)\.00 of VAT on imports was taken back.*take it off/.exec(
        given.off.message
      );
    t.equal(
      doubt ? Number(doubt[1]) / M : undefined,
      x.doubt,
      `${name}: what was taken off an unpaid one`
    );
    await closeAll();
  }
  t.end();
});

test('403: taken back with nothing to add, another import unpaid', async (t) => {
  const c = await company(MONTHLY);
  await books(c, [
    ['09-10', 'b', 10],
    ['09-10', 'p', 10],
    ['09-11', 'b', 5],
    ['10-12', 'b', -1],
  ]);
  for (const more of [{}, { carriedForwardIn: '0' }]) {
    const { off } = await read(c, '2026-10', more);
    t.match(
      off?.message ?? '',
      /^1000000\.00 of VAT on imports was taken back .* ask your accountant whether it has to come off \[24\]/
    );
    t.notOk(off?.asks43, 'no amount that hangs on [43]');
    t.equal(off?.entries.length, 1, 'the entry that took it back');
  }
  await books(c, [['10-13', 'p', -1]]);
  t.match(
    (await read(c, '2026-10', { carriedForwardIn: '0' })).off.message,
    /^1000000\.00 of VAT paid at customs .* hasn’t been taken off since, have your accountant take it off/,
    'repaid: the other sentence, alone'
  );
  await closeAll();
  t.end();
});

test('403: more taken back than what was unpaid', async (t) => {
  const c = await company(MONTHLY);
  await books(c, [
    ['09-10', 'b', 10],
    ['09-10', 'p', 10],
    ['09-11', 'b', 5],
    ['10-12', 'b', -8],
  ]);
  const { off } = await read(c, '2026-10', { carriedForwardIn: '0' });
  t.match(
    off.message,
    /^3000000\.00 of VAT paid at customs .* 5000000\.00 of VAT on imports was taken back .* off an import that customs isn’t paid for/
  );
  await closeAll();
  t.end();
});

test('403: [22] with VAT that is paid, and some that isn’t', async (t) => {
  const c = await company(MONTHLY);
  await books(c, [
    ['09-10', 'b', 10],
    ['09-10', 'p', 10],
    ['09-11', 'b', 5],
  ]);
  const { in22 } = await read(c, '2026-10');
  t.match(
    in22.message,
    /^\[22\] has VAT paid at customs/,
    'the paid one counts'
  );
  await closeAll();
  t.end();
});

test('403: [22] with such VAT, and nothing in the period', async (t) => {
  const c = await company(MONTHLY);
  await books(c, [
    ['09-10', 'b', 10],
    ['09-10', 'p', 10],
  ]);
  let r = await read(c, '2026-10');
  t.equal(r.off, undefined, 'nothing of this period');
  t.equal(r.v22, 10, '[22] stays the books’');
  t.ok(r.in22.asks43);
  t.match(
    r.in22.message,
    /^\[22\] has VAT paid at customs.*Give your agent \[43\].*that is the right \[22\]\.$/
  );
  silent(t, r.in22, '[22]');
  r = await read(c, '2026-10', { carriedForwardIn: '0' });
  t.match(r.in22.message, /10000000\.00 at most, in \[38\]/, '[38] with [43]');
  t.equal(r.in22.amount, '10000000.00');
  // Both notices: [43] is asked for once.
  await books(c, [['10-06', 'b', -4]]);
  r = await read(c, '2026-10');
  t.ok(r.asks && r.in22);
  t.doesNotMatch(r.in22.message, /\[43\]/);
  await closeAll();
  t.end();
});

test('403: [22] is 0, as the tax was paid as shown', async (t) => {
  for (const [paid, asks] of [
    [40, true],
    [10, false],
  ] as [number, boolean][]) {
    const c = await company(MONTHLY);
    await c.sell(40, '2026-07-05');
    await books(c, [
      ['07-10', 'b', 30],
      ['07-10', 'p', 30],
    ]);
    await c.entry('2026-08-15', [
      ['33311', paid],
      ['1121', -paid],
    ]);
    await c.sell(50, '2026-08-20');
    await c.entry('2026-09-15', [
      ['33311', 50],
      ['1121', -50],
    ]);
    await c.sell(20, '2026-09-20');
    for (const period of ['2026-08', '2026-09']) {
      const none = await read(c, period);
      t.equal(none.v22, 0, `${paid}, ${period}: [22]`);
      t.equal(!!none.in22?.asks43, asks, `${paid}, ${period}: asks for [43]`);
      silent(t, none.in22, `${paid}, ${period}`);
      const given = await read(c, period, { carriedForwardIn: '0' });
      t.equal(
        given.in22?.amount,
        asks ? '30000000.00' : undefined,
        `${paid}, ${period}: and with it, for [38]`
      );
    }
    await closeAll();
  }
  t.end();
});

/** A small generator: the same books for the same seed. */
function random(seed: number) {
  let x = seed;
  return (n: number) => {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((x / 2147483648) * n);
  };
}

test('403: what is named without [43] is what [43] gives', async (t) => {
  let named = 0;
  let asked = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const of = random(seed * 7919);
    const quarterly = seed % 4 === 0;
    const c = await company(
      quarterly
        ? {
            taxFilingFrequency: { stretches: [{ from: '2026-07', months: 3 }] },
          }
        : MONTHLY
    );
    if (seed % 6 === 0)
      await c.entry('2026-07-01', [
        ['1331', 3],
        ['33312', -3],
      ]);
    for (const month of ['07', '08', '09', '10', '11']) {
      if (of(3)) await c.sell(5 + of(60), `2026-${month}-20`);
      if (!of(4)) continue;
      const m = 2 + of(30);
      const day = (d: number) => `${month}-${String(d).padStart(2, '0')}`;
      const next = String(Number(month) + 1).padStart(2, '0');
      const all: Book[] = [[day(5), 'b', m]];
      const paid = of(6);
      if (paid > 1) all.push([day(6), 'p', m]);
      else if (paid === 1 && month !== '11') all.push([`${next}-06`, 'p', m]);
      if (!of(4)) {
        const less = 1 + of(m - 1);
        all.push([day(12), 'b', -less]);
        if (of(2)) all.push([day(14), 'p', -less]);
      }
      await books(c, all);
    }
    for (const period of quarterly
      ? ['2026-Q3', '2026-Q4']
      : ['2026-08', '2026-09', '2026-10', '2026-11']) {
      const none = await read(c, period);
      const given = await read(c, period, { carriedForwardIn: '0' });
      if (none.asks) asked++;
      else if (none.named !== null || given.named) {
        named++;
        if (none.named !== given.named)
          t.fail(`${seed} ${period}: ${none.named}, with [43] ${given.named}`);
      }
    }
    await closeAll();
  }
  t.ok(named > 15, `${named} amounts named without [43], each as with it`);
  t.ok(asked > 15, `${asked} times it asks`);
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
