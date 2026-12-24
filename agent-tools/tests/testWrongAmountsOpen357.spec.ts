/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 357: stock and "goods received, not yet invoiced" (3389) that are both
 * wrong. Month end gives both steps and names the other account, and goods
 * that went out and in with 3389 as the other account count too: one amount
 * is named for 3389, the one the ledger is off by. Synthetic (shared rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import test from 'tape';
import {
  correctedBy,
  entriesOnOpenGoods,
} from 'models/inventory/wrongAmountsCorrected';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import { wrongAmountList } from '../wrongAmounts';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

const [Y26, Y27] = ['2026-12-31', '2027-12-31'];
const AFTER = {
  en: /make a journal entry between the same cost account and 3389, after the stock/,
  vi: /lập một bút toán giữa chính tài khoản chi phí đó và 3389, sau khi sửa hàng tồn kho/,
  pl: /zrób zapis między tym samym kontem kosztów a 3389, po korekcie zapasu/,
};
const ALONE = {
  en: /between the cost account named above \(632 if none is named\) and 3389/,
  vi: /giữa tài khoản chi phí nêu trên \(632 nếu không nêu tài khoản nào\) và 3389/,
  pl: /między kontem kosztów podanym wyżej \(632, jeśli żadnego nie podano\) a 3389/,
};
const OTHER = {
  en: /The other account is the cost account named above, or 632 if none is named/,
  vi: /Tài khoản đối ứng là tài khoản chi phí nêu trên, hoặc 632/,
  pl: /Konto przeciwstawne to konto kosztów podane wyżej albo 632/,
};
const LANGS = ['en', 'vi', 'pl'] as const;

/**
 * 10 at 100,000 and VAT in the cost, billed on 14 December; 4 sent back.
 * `sold` on 632, `used` on 6422, before the bill. `inside`: another's company.
 */
async function books(method: Any, sold = 0, used = 0, inside?: Any) {
  const g = inside ?? ((await goods(method, 'household')) as Any);
  const a = (await g.item()) as string;
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  await g.billOf(r, '2026-12-14', { [a]: {} });
  if (sold) await g.ship(a, '2026-12-05', sold);
  if (used) await g.issue(a, '2026-12-05', used);
  await g.sendBack(r, a, '2026-12-06', 4);
  const list = (d = Y26) => wrongAmountList(g.fyo, d);
  const mine = async (d = Y26) =>
    (await list(d))!.lines.find((l) => l.receipts.includes(r.name))!;
  const outAndIn = async (code: string, date = Y26) => {
    const [s] = (await mine()).stock;
    for (const [movementType, place, value] of [
      ['MaterialIssue', 'fromLocation', s.booked],
      ['MaterialReceipt', 'toLocation', s.right],
    ])
      await g.post('StockMovement', { movementType, date: day(date) }, [
        {
          item: a,
          [place]: g.location,
          quantity: s.units,
          rate: Number(value) / s.units,
          account: g.acc(code),
        },
      ]);
  };
  /** `cost`: the account, or what each one gets. */
  const entry = async (
    amount: number,
    date = Y26,
    cost: string | Record<string, number> = '632',
    remark = `for ${r.name as string}`
  ) => {
    const d = g.fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: day(date),
      userRemark: remark,
    }) as Any;
    for (const [code, n] of [
      ['3389', amount],
      ...(typeof cost === 'string'
        ? ([[cost, -amount]] as const)
        : Object.entries(cost)),
    ] as const)
      await d.append('accounts', {
        account: g.acc(code),
        debit: g.fyo.pesa(Math.max(n, 0)),
        credit: g.fyo.pesa(Math.max(-n, 0)),
      });
    await d.sync();
    await d.submit();
    return d as Any;
  };
  /** What 3389 has in the books, less what the 4 sent back are worth. */
  const off = async () =>
    (
      (await g.fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['debit', 'credit'],
        filters: { account: g.acc('3389') },
      })) as Any[]
    ).reduce((n, x) => n + Number(x.debit) - Number(x.credit), 0) - 440000;
  return { g, a, r, list, mine, outAndIn, entry, off };
}
const open = (l: Any) => l.lines[0].open.map((o: Any) => Number(o.amount));

for (const method of METHODS) {
  test(`357, ${method}: both steps, with the other account`, async (t) => {
    const x = await books(method);
    const before = (await x.list())!;
    t.deepEqual(open(before), [await x.off()]);
    for (const l of LANGS) {
      t.match(before.advice![l], OTHER[l], `${l}: the other account`);
      t.match(before.advice![l], AFTER[l], `${l}: then 3389`);
      t.notOk(ALONE[l].test(before.advice![l]));
      t.notOk(/only when all/.test(before.advice![l]), 'one receipt');
      t.equal(
        before.steps.filter((s) => AFTER[l].test(s[l])).length,
        1,
        `${l}: a paragraph of its own`
      );
    }
    await x.outAndIn('632');
    const half = (await x.list())!;
    t.deepEqual([half.lines[0].stock, open(half)], [[], [-40000]]);
    for (const l of LANGS) {
      t.match(half.advice![l], ALONE[l], `${l}: 3389 alone`);
      t.notOk(OTHER[l].test(half.advice![l]), 'the stock is right');
    }
    await x.entry(40000);
    t.equal((await x.list())?.count ?? 0, 0, 'nothing is left to do');
    t.equal(await x.off(), 0, 'nor in the books');
  });

  test(`357, ${method}: goods out and in with 3389`, async (t) => {
    const x = await books(method);
    await x.outAndIn('3389');
    t.equal(await x.off(), 0);
    t.equal(await x.list(), null, 'all is right: the line ends');
    t.equal(await x.list(Y27), null);

    const y = await books(method, 3);
    await y.outAndIn('3389');
    const left = (await y.list())!;
    t.deepEqual(open(left), [await y.off()], 'one amount: the ledger’s');
    t.deepEqual(open(left), [30000]);
    t.deepEqual(
      left.lines[0].cost.map((c) => [c.account, Number(c.amount)]),
      [[y.g.acc('632'), -30000]],
      '3389 is no cost'
    );
    t.match(left.advice!.en, ALONE.en);
    await y.entry(-30000);
    t.equal((await y.list())?.count ?? 0, 0, 'then the entry ends it');
    t.equal(await y.off(), 0);
  });
}

test('357: the next year put 3389 right, or left another amount', async (t) => {
  for (const sold of [0, 3]) {
    const x = await books('FIFO', sold);
    await x.outAndIn('3389', '2027-01-15');
    const [y26, y27] = [(await x.list())!, await x.list(Y27)];
    t.deepEqual(open(y26), [-40000], 'December: as it was then');
    t.notOk(
      /3389, make|and 3389/.test(y26.advice!.en),
      'no entry for an amount that isn’t open today'
    );
    if (!sold) t.equal(y27, null);
    else {
      t.deepEqual(open(y27), [await x.off()]);
      t.match(y27!.advice!.en, ALONE.en, 'the year with today’s amount');
    }
  }
});

test('357: the stock and 3389 both put right in January', async (t) => {
  const x = await books('FIFO');
  await x.outAndIn('632', '2027-01-15');
  await x.entry(40000, '2027-01-15');
  t.equal((await x.list(Y27))?.count ?? 0, 0);
  const y26 = (await x.list())!;
  t.deepEqual(open(y26), [-40000], 'December: as it was then');
  t.notOk(/and 3389/.test(y26.advice!.en), 'but no second entry');
});

const EARLIER = {
  en: /in an earlier year\. Cost account: 6422/,
  vi: /trong năm trước\. Tài khoản chi phí: 6422/,
  pl: /we wcześniejszym roku\. Konto kosztów: 6422/,
};
const NOT_TODAY = {
  en: /3389 isn't off by this amount today, so make no entry for it here/,
  vi: /Hiện 3389 không còn lệch số tiền này nên không lập bút toán/,
  pl: /Dziś 3389 nie różni się już o tę kwotę, więc nie rób tu dla niej/,
};
const JAN = '2027-01-15';

for (const method of METHODS)
  test(`357, ${method}: used on 6422 in December, corrected in January`, async (t) => {
    for (const [code, amount] of [
      ['6422', 40000],
      ['3389', -30000],
      ['632', 40000],
    ] as const) {
      const x = await books(method, 0, 3);
      const [y26, y27] = [await x.mine(), await x.mine(Y27)];
      t.deepEqual([y26.cost.length, y27.cost.length], [1, 0]);
      for (const l of LANGS) {
        t.match(y27.words[l], EARLIER[l], `${l}: January names December’s`);
        t.notOk(EARLIER[l].test(y26.words[l]), `${l}: December has its own`);
      }
      await x.outAndIn(code, JAN);
      const left = await x.mine(Y27);
      t.deepEqual(left.stock, []);
      t.deepEqual(
        left.open.map((o) => Number(o.amount)),
        [-amount]
      );
      // By January's own cost there, or as the earlier year's.
      const words = left.words.en;
      const [own, at] = [words.indexOf('6422'), words.indexOf('(3389)')];
      t.ok(own > 0 && own < at, `after ${code}: 6422 is named above`);
      t.equal(EARLIER.en.test(words), code !== '6422');
      await x.entry(amount, JAN, '6422');
      if (code === '632') {
        // Step 1 was on the wrong account: both are said, not asked again.
        const l = await x.mine(Y27);
        t.deepEqual(
          l.cost.map((c) => [c.account, Number(c.amount)]),
          [[x.g.acc('632'), 70000]]
        );
        t.match(l.words.en, EARLIER.en);
      } else {
        t.equal((await x.list(Y27))?.count ?? 0, 0, `${code}: the line ends`);
        t.equal(await x.off(), 0, 'and 3389 is right');
      }
    }
  });

/** 3389 can be right with the line still there: then not a second time. */
const NOT_AGAIN = {
  en: /when that one entry gives each .* If 3389 is corrected already with another split, the line stays: don't make the entry again\./,
  vi: /khi một bút toán đó ghi đúng .* Nếu 3389 đã được sửa rồi nhưng phân bổ khác, .* dòng này vẫn còn: đừng lập lại bút toán\./,
  pl: /gdy ten jeden zapis .* Jeśli 3389 jest już skorygowane, ale w innym podziale, pozycja pozostaje: nie rób tego zapisu ponownie\./,
};

test('two cost accounts: both named, shared in one entry', async (t) => {
  const x = await books('FIFO', 1, 2);
  const [y26, y27] = [(await x.list())!, (await x.list(Y27))!];
  t.equal(y26.lines[0].cost.length, 2, 'December: its own two');
  t.match(y27.lines[0].words.en, /Cost account: (6422.*, 632|632.*, 6422)/);
  for (const l of [y26, y27]) {
    t.match(l.advice!.en, /shares the amount between them in that one entry/);
    t.match(l.advice!.vi, /phân bổ số tiền giữa hai tài khoản đó ngay trong/);
    t.match(l.advice!.pl, /rozdziela kwotę między nie w tym jednym zapisie/);
    for (const lang of LANGS) t.match(l.advice![lang], NOT_AGAIN[lang], lang);
  }
});

for (const method of METHODS)
  test(`two cost accounts, ${method}: the line ends with one entry that is right for each`, async (t) => {
    const RIGHT = { 632: 10000, 6422: 20000 };
    for (const [what, date, cost, remark, state] of [
      ['shared rightly', Y26, RIGHT, undefined, 'corrected'],
      ['in January', JAN, RIGHT, undefined, 'correctedLater'],
      [
        'the wrong way round',
        Y26,
        { 632: 20000, 6422: 10000 },
        undefined,
        'open',
      ],
      ['all on one', Y26, { 632: 30000 }, undefined, 'open'],
      ['without the number', Y26, RIGHT, 'a correction', 'possible'],
      [
        'with an account that isn’t named',
        Y26,
        { 632: 10000, 6422: 10000, 6421: 10000 },
        undefined,
        'open',
      ],
    ] as const) {
      const x = await books(method, 1, 2);
      await x.outAndIn('3389');
      const before = await x.mine();
      t.deepEqual(
        before.cost.map((c) => [c.account, Number(c.amount)]).sort(),
        [
          [x.g.acc('632'), -10000],
          [x.g.acc('6422'), -20000],
        ].sort(),
        `${what}: what each is off by`
      );
      await x.entry(-30000, date, cost, remark);
      t.equal(await x.off(), 0, `${what}: 3389 is right`);
      const l = await x.mine();
      const isIt = state === 'corrected' || state === 'correctedLater';
      t.deepEqual(
        [l.state, l.entries.length, l.possible.length],
        [
          isIt ? state : 'open',
          isIt || state === 'open' ? 1 : 0,
          state === 'possible' ? 1 : 0,
        ],
        what
      );
      const now = (await x.list())!;
      t.equal(now.count, state === 'corrected' ? 0 : 1, what);
      if (l.state === 'open')
        for (const lang of LANGS)
          t.match(now.advice![lang], NOT_AGAIN[lang], `${what}: ${lang}`);
      if (date !== JAN) continue;
      const next = (await x.list(Y27))!;
      t.deepEqual(
        [
          next.count,
          next.lines[0].state,
          next.lines[0].cost.map((c) => [c.account, Number(c.amount)]).sort(),
        ],
        [
          0,
          'correctsEarlier',
          [
            [x.g.acc('632'), 10000],
            [x.g.acc('6422'), 20000],
          ].sort(),
        ],
        'January’s year says what the entry did to each'
      );
      t.match(next.lines[0].words.en, /632.* is 10,000.* too high/);
      t.match(next.lines[0].words.en, /6422.* is 20,000.* too high/);
    }
  });

const OFF = {
  en: /Entries that name PREC-\d+ move 3389: .* Counting them, 3389 is off by [\d,]+ .*may be in twice .* Make no further entry on 3389 for this receipt before that\./,
  vi: /Các bút toán có ghi PREC-\d+ làm thay đổi 3389: .* 3389 đang lệch [\d.]+ .* đừng lập thêm bút toán trên 3389 cho phiếu nhập này\./,
  pl: /Zapisy, które podają PREC-\d+, zmieniają 3389: .* różni się od prawidłowej kwoty o [\d\s]+.* nie rób kolejnych zapisów na 3389 dla tego przyjęcia\./,
};
/** 1 sold on 632 and 2 used on 6422, or 3 used on 6422 alone. */
const TWO = { 632: 10000, 6422: 20000 };
const ONE = { 6422: 30000 };
const less = (x: Record<string, number>) =>
  Object.fromEntries(Object.entries(x).map(([k, n]) => [k, -n]));
/** Each entry: [on 3389, on the other accounts, its day, its text]. */
type Made = [number, Record<string, number>, string?, string?];
const ON_632: Made = [-30000, { 632: 30000 }];
const BACK: Made = [30000, { 632: -30000 }];
const RIGHT: Made = [-30000, TWO];
type State = 'corrected' | 'correctedLater' | 'open' | 'off' | 'none';
/** [what, one or two accounts, entries, 3389 off, December, its next year]. */
const HISTORIES: [string, Any, Made[], number, State, State][] = [
  ['one, shared rightly', TWO, [RIGHT], 0, 'corrected', 'none'],
  [
    'two, one for each account',
    TWO,
    [
      [-10000, { 632: 10000 }],
      [-20000, { 6422: 20000 }],
    ],
    0,
    'corrected',
    'none',
  ],
  ['all on 632', TWO, [ON_632], 0, 'open', 'open'],
  ['all on 632, then a right one', TWO, [ON_632, RIGHT], -30000, 'off', 'off'],
  [
    'all on 632, then a right one in January',
    TWO,
    [ON_632, [-30000, TWO, JAN]],
    -30000,
    'off',
    'off',
  ],
  ['a right one twice', TWO, [RIGHT, RIGHT], -30000, 'off', 'off'],
  [
    'a right one twice, one account',
    ONE,
    [
      [-30000, ONE],
      [-30000, ONE],
    ],
    -30000,
    'off',
    'off',
  ],
  [
    'the same, the second in January',
    ONE,
    [
      [-30000, ONE],
      [-30000, ONE, JAN],
    ],
    -30000,
    'corrected',
    'off',
  ],
  [
    'one for each account, then a right one',
    TWO,
    [[-10000, { 632: 10000 }], [-20000, { 6422: 20000 }], RIGHT],
    -30000,
    'off',
    'off',
  ],
  [
    'all on 632, taken back, then a right one',
    TWO,
    [ON_632, BACK, RIGHT],
    0,
    'corrected',
    'none',
  ],
  [
    'the same, the last in January',
    TWO,
    [ON_632, BACK, [-30000, TWO, JAN]],
    0,
    'correctedLater',
    'corrected',
  ],
  [
    'the same, taken back without the number',
    TWO,
    [ON_632, [30000, { 632: -30000 }, Y26, 'back'], RIGHT],
    0,
    'off',
    'off',
  ],
  [
    'one account, taken back: as before',
    ONE,
    [
      [-30000, ONE],
      [30000, less(ONE)],
    ],
    30000,
    'open',
    'open',
  ],
  [
    'taken back on the wrong account',
    TWO,
    [ON_632, [30000, { 6422: -30000 }], RIGHT],
    0,
    'open',
    'open',
  ],
  [
    'a right one, and 5,000 for something else',
    TWO,
    [RIGHT, [-5000, { 1111: 5000 }]],
    -5000,
    'off',
    'off',
  ],
  ['20,000 for 30,000', ONE, [[-20000, { 6422: 20000 }]], 10000, 'off', 'off'],
  // Pacioli can't tell it from an entry for another receipt.
  [
    'a right one twice, the second without the number',
    ONE,
    [
      [-30000, ONE],
      [-30000, ONE, Y26, 'x'],
    ],
    -30000,
    'corrected',
    'none',
  ],
];

for (const method of METHODS)
  for (const [what, cost, made, off, y26, y27] of HISTORIES)
    test(`entries together, ${method}: ${what}`, async (t) => {
      const x = await books(method, cost === TWO ? 1 : 0, cost === TWO ? 2 : 3);
      await x.outAndIn('3389');
      const all: string[] = [];
      for (const [amount, on, date, remark] of made)
        all.push((await x.entry(amount, date, on, remark)).name);
      t.equal(await x.off(), off, 'what 3389 is off by');
      const its = made.flatMap((m, i) => (m[3] ? [] : [all[i]]));
      for (const [day, state] of [
        [Y26, y26],
        [Y27, y27],
      ] as const) {
        const list = await x.list(day);
        const isDone = state === 'corrected' || state === 'none';
        t.equal(list?.count ?? 0, isDone ? 0 : 1, `${day}: counted`);
        const l = list?.lines[0];
        if (state === 'none') {
          t.notOk(l, `${day}: no line`);
          continue;
        }
        if (day === Y26 || state !== 'corrected')
          t.equal(l!.state, state === 'off' ? 'open' : state, day);
        if (state === 'off') {
          t.deepEqual(
            l!.entries.map((e) => e.name),
            its,
            'named by day'
          );
          t.deepEqual([l!.cost, l!.open], [[], []], 'not the line’s amounts');
          for (const lang of LANGS) {
            t.match(l!.words[lang], OFF[lang], lang);
            t.doesNotMatch(list!.advice![lang], ALONE[lang], `${lang}: none`);
          }
        } else {
          t.doesNotMatch(l!.words.en, OFF.en, day);
          if (state === 'open')
            for (const lang of LANGS)
              t.match(list!.advice![lang], NOT_AGAIN[lang], `${day}: ${lang}`);
        }
      }
      if (y26 !== 'off') return;
      const [n] = (await x.list())!.lines[0].words.en.match(/[\d,]+ đồng/)!;
      t.match((await x.list())!.advice!.en, /If a return for 2026 is filed/);
      const sum = its.reduce((k, e) => k + made[all.indexOf(e)][0], 30000);
      t.equal(Number(n.replace(/\D/g, '')), Math.abs(sum), 'the amount');
    });

test('entries together: the one too many cancelled', async (t) => {
  const x = await books('FIFO', 1, 2);
  await x.outAndIn('3389');
  const wrong = await x.entry(-30000, Y26, { 632: 30000 });
  await x.entry(-30000, Y26, TWO);
  t.match((await x.mine()).words.en, OFF.en);
  await wrong.cancel();
  t.equal(await x.off(), 0);
  t.equal((await x.mine()).state, 'corrected');
});

test('entries together: what they did in January, by account', async (t) => {
  const x = await books('FIFO', 1, 2);
  await x.outAndIn('3389');
  await x.entry(-30000, Y26, { 632: 30000 });
  await x.entry(30000, JAN, { 632: -30000 });
  await x.entry(-30000, JAN, TWO);
  const l = (await x.list(Y27))!.lines[0];
  t.deepEqual(
    [l.state, l.entries.length, l.cost.map((c) => Number(c.amount)).sort()],
    ['correctsEarlier', 2, [-20000, 20000]],
    'one amount for each account'
  );
  const y26 = (await x.mine()).words.en;
  t.match(y26, /corrected after this period, by JV-\d+ \(..\/01\/2027\), JV/);
  t.doesNotMatch(y26, /31\/12\/2026\)/, 'not by the one of this period');
});

test('two lines with one bill: an entry is its receipt’s', async (t) => {
  const x = await books('FIFO', 0, 3);
  await x.outAndIn('3389');
  const [line] = await wrongAmounts(x.g.fyo, Y26);
  const other = { ...line, receipts: ['PREC-OTHER'] };
  const [bill] = line.documents;
  const read = async () => {
    const entries = await entriesOnOpenGoods(x.g.fyo, Y27);
    return [line, other].map((l) => {
      const by = correctedBy(x.g.fyo, l, entries, [line, other]);
      return [by.done, by.entries.map((e) => e.name), !!by.off];
    });
  };
  const b = await x.entry(-30000, Y26, ONE, `for PREC-OTHER, ${bill}`);
  t.deepEqual(
    await read(),
    [
      [false, [], false],
      [true, [b.name], false],
    ],
    'the other’s entry corrects only the other'
  );
  const a = await x.entry(-30000, Y26, ONE, `for ${line.receipts[0]}, ${bill}`);
  t.deepEqual(
    await read(),
    [
      [true, [a.name], false],
      [true, [b.name], false],
    ],
    'and isn’t one too many for the first'
  );
});

test('two lines with one bill, two entries that only name the bill', async (t) => {
  const x = await books('FIFO', 0, 3);
  await x.outAndIn('3389');
  const [line] = await wrongAmounts(x.g.fyo, Y26);
  const all = [line, { ...line, receipts: ['PREC-OTHER'] }];
  for (const _ of all)
    await x.entry(-30000, Y26, ONE, `for ${line.documents[0]}`);
  const entries = await entriesOnOpenGoods(x.g.fyo, Y27);
  for (const l of all) {
    const by = correctedBy(x.g.fyo, l, entries, all);
    t.deepEqual([by.done, by.entries.length], [true, 1], 'one for each');
  }
});

test('one line, two receipts: an entry for each', async (t) => {
  const x = await books('FIFO', 0, 3);
  await x.outAndIn('3389');
  const [line] = await wrongAmounts(x.g.fyo, Y26);
  const [open] = line.open;
  const both = {
    ...line,
    receipts: [open.receipt, 'PREC-OTHER'],
    open: [open, { ...open, receipt: 'PREC-OTHER' }],
    cost: line.cost.map((c) => ({ ...c, amount: c.amount.mul(2) })),
  };
  const read = async () => {
    const entries = await entriesOnOpenGoods(x.g.fyo, Y27);
    const by = correctedBy(x.g.fyo, both, entries, [both]);
    return [by.done, by.entries.length, by.off?.amount.float ?? null];
  };
  await x.entry(-30000, Y26, ONE);
  t.deepEqual(await read(), [false, 1, null], 'one isn’t in yet');
  const wrong = await x.entry(-20000, Y26, { 6422: 20000 }, 'for PREC-OTHER');
  t.deepEqual(await read(), [false, 2, 10000], 'and one is wrong');
  await wrong.cancel();
  await x.entry(-30000, Y26, ONE, 'for PREC-OTHER');
  t.deepEqual(await read(), [true, 2, null], 'both are in');
});

test('357: two goods, one put right in January', async (t) => {
  const a = await books('FIFO');
  const b = await books('FIFO', 0, 0, a.g);
  await a.outAndIn('3389', JAN);
  const [ofA, ofB] = [await a.mine(), await b.mine()];
  for (const l of LANGS) {
    t.match(ofA.words[l], NOT_TODAY[l], `${l}: no entry for this one`);
    t.notOk(NOT_TODAY[l].test(ofB.words[l]), `${l}: but for the other`);
  }
  t.match((await a.list())!.advice!.en, AFTER.en);
});

/** Two receipts, one billed with VAT, the other with it or a discount. */
async function two(method: Any, bills: DocValueMap[], back: [number, number]) {
  const g = (await goods(method, 'household')) as Any;
  const a = (await g.item()) as string;
  const made: Any[] = [];
  for (const [i, line] of bills.entries()) {
    const lines = [{ item: a, quantity: 10, rate: 100000 }];
    made.push(await g.receive(lines, `2026-12-0${i + 1}`));
    await g.billOf(made[i], '2026-12-14', { [a]: line });
  }
  for (const [i, r] of made.entries())
    await g.sendBack(r, a, `2026-12-0${i + 6}`, back[i]);
  const list = () => wrongAmountList(g.fyo, Y26);
  /** All of them go out and in with 3389, or 5 of them, in at 97,000. */
  const outAndIn = async (part = 0) => {
    const [s] = (await list())!.lines[0].stock;
    const quantity = part || s.units;
    for (const [movementType, place, rate] of [
      ['MaterialIssue', 'fromLocation', 100000],
      [
        'MaterialReceipt',
        'toLocation',
        part ? 97000 : Number(s.right) / s.units,
      ],
    ])
      await g.post('StockMovement', { movementType, date: day(Y26) }, [
        {
          item: a,
          [place]: g.location,
          quantity,
          rate,
          account: g.acc('3389'),
        },
      ]);
  };
  const by = async () =>
    Object.fromEntries(
      (await list())!.lines[0].open.map((o) => [
        made.findIndex((r) => r.name === o.receipt) + 1,
        Number(o.amount),
      ])
    );
  return { list, outAndIn, by };
}
const MANY = /The line changes only when all the entries are in/;
const DISCOUNT = { itemDiscountPercent: 20, setItemDiscountAmount: false };

for (const method of METHODS)
  test(`357, ${method}: two receipts, all out and in with 3389`, async (t) => {
    const both = await two(method, [{}, {}], [4, 3]);
    t.deepEqual(await both.by(), { 1: -40000, 2: -30000 });
    t.match((await both.list())!.advice!.en, MANY, 'more than one entry');
    await both.outAndIn();
    t.equal(await both.list(), null, 'both too low: the line ends');

    const each = await two(method, [DISCOUNT, {}], [1, 3]);
    t.deepEqual(await each.by(), { 1: 12000, 2: -30000 });
    await each.outAndIn();
    t.equal(await each.list(), null, 'one too high, one too low: it ends too');
  });

test('357: two receipts, only some out and in with 3389', async (t) => {
  for (const [what, method, bills, back, was, is] of [
    [
      'against the one that is off the other way',
      'MovingAverage',
      [{}, DISCOUNT],
      [4, 1],
      { 1: -40000, 2: 12000 },
      { 1: -31667, 2: 12000 },
    ],
    [
      'one after the other',
      'FIFO',
      [{}, {}],
      [4, 3],
      { 1: -40000, 2: -30000 },
      { 1: -5000 },
    ],
  ] as [string, string, DocValueMap[], [number, number], Any, Any][]) {
    const x = await two(method, bills, back);
    t.deepEqual(await x.by(), was);
    await x.outAndIn(5);
    t.deepEqual(await x.by(), is, what);
  }
});

test('close', async () => await closeAll());
