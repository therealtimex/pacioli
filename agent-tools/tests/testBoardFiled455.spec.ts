/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 455: the board's month reads the tax calendar as of the month's last
 * day, and is written in the month after, when the return is filed. A return
 * that is recorded owes what was filed there too, and it says so: also in the
 * owner's brief and the cash forecast for a day before the filing. Made-up
 * companies, amounts in million đồng: 40 to pay by the books.
 */
import test from 'tape';
import { invokeAgentTool } from '../invoke';
import { closeAll } from './vatCompany287';
import { company, MONTHLY } from './carCompany381';
import { Company, file, pay, save } from './vatFiled403';
import { at } from './vatReturnMoment';

type Any = any;
const M = 1e6;
const DEC = '2026-12';
const EVE = '2026-12-31';
const ON = '2027-01-15';
const now = <T>(act: () => Promise<T>) =>
  at<T>('2027-01-19T05:00:00.000Z', act);

const stated = async (c: Company, v37: number, v38: number) => {
  const of = (v: number) => (v ? String(v * M) : null);
  const x = await now<Any>(() =>
    save(c, undefined, {
      vatLines: { period: DEC, lines: { '37': of(v37), '38': of(v38) } },
    })
  );
  if (x.status !== 200) throw new Error(JSON.stringify(x.payload));
};
const filed = async (c: Company, f: Record<string, number>, more: Any = {}) => {
  const x = await now(() => file(c, DEC, f, { filedOn: ON, ...more }));
  if (x.status !== 200) throw new Error(JSON.stringify(x.payload));
};

const ROWS: {
  name: string;
  /** To pay in the end, and whether by a record. */
  pays: number;
  by: boolean;
  act: (c: Company) => Promise<void>;
}[] = [
  { name: 'nothing recorded', pays: 40, by: false, act: async () => undefined },
  {
    name: 'only recorded, never stated',
    ...{ pays: 65, by: true },
    act: (c) => filed(c, { '37': 25, '38': 0, '40': 65, '43': 0 }),
  },
  {
    name: 'stated, and filed with another line too',
    ...{ pays: 30, by: true },
    act: async (c) => {
      await stated(c, 0, 15);
      await filed(c, { '37': 5, '38': 15, '40': 30, '43': 0 });
    },
  },
  {
    name: 'stated and filed, and the record corrected',
    ...{ pays: 55, by: true },
    act: async (c) => {
      await stated(c, 25, 15);
      await filed(c, { '37': 25, '38': 15, '40': 50, '43': 0 });
      await filed(
        c,
        { '37': 30, '38': 15, '40': 55, '43': 0 },
        { kind: 'corrected', record: 1 }
      );
    },
  },
  {
    name: 'filed, and then a late sale',
    ...{ pays: 50, by: true },
    act: async (c) => {
      await filed(c, { '37': 10, '38': 0, '40': 50, '43': 0 });
      await now(() => c.sell(7, '2026-12-20'));
    },
  },
  {
    name: 'the record taken back: as stated again',
    ...{ pays: 65, by: false },
    act: async (c) => {
      await stated(c, 25, 0);
      await filed(c, { '37': 30, '38': 0, '40': 70, '43': 0 });
      const x = await now(() =>
        save(c, { period: DEC, kind: 'undone', record: 1 })
      );
      if (x.status !== 200) throw new Error(JSON.stringify(x.payload));
    },
  },
  {
    name: 'filed with a credit: nothing to pay',
    ...{ pays: 0, by: true },
    act: (c) => filed(c, { '37': 0, '38': 45, '40': 0, '43': 5 }),
  },
];

for (const { name, pays, by, act } of ROWS)
  test(`the board, the brief and the forecast: ${name}`, async (t) => {
    const c = await company(MONTHLY);
    await now(() => c.sell(40, '2026-12-05'));
    await act(c);
    const read = async (tool: string, input: object) =>
      JSON.stringify(
        await now<Any>(
          async () => (await invokeAgentTool(c.fyo, tool, input)).result
        )
      );
    const rows = (s: string) => [
      ...new Set(
        [...s.matchAll(/"(VAT for Dec 2026: [^"]*)"/g)].map((x) => x[1])
      ),
    ];
    const wanted = pays
      ? [
          `VAT for Dec 2026: ${(pays * M).toLocaleString(
            'en-US'
          )}, due Wed 20 Jan 2027${
            by ? ' (by the return filed on 15 Jan 2027)' : ''
          }`,
        ]
      : [];
    const board = await read('get_board_summary', { month: DEC });
    t.deepEqual(rows(board), wanted, 'the board');
    t.equal(
      board.includes('(theo tờ khai nộp ngày 15/01/2027)'),
      by && pays > 0,
      'vi'
    );
    for (const asOf of [EVE, '2027-01-14', ON, '2027-01-19']) {
      t.deepEqual(
        rows(await read('get_owner_brief', { asOf })),
        wanted,
        `the brief as of ${asOf}`
      );
      const cash = await read('get_cash_forecast', {
        ...{ asOf, horizon: '13weeks', tax: true },
      });
      const line = `VAT ${DEC}`;
      t.equal(cash.includes(line), pays > 0, `the forecast as of ${asOf}`);
      if (pays) t.ok(cash.includes(`${pays * M}.00"`), 'with its amount');
    }
    t.end();
  });

test('a supplementary return, and the first one paid', async (t) => {
  const c = await company(MONTHLY);
  await now(() => c.sell(50, '2026-12-05'));
  await filed(c, { '40': 45, '43': 0 });
  await now(() => pay(c, '2027-01-18', 45));
  const march = <T>(act: () => Promise<T>) =>
    at<T>('2027-03-12T05:00:00.000Z', act);
  const more = { kind: 'supplementary', record: 1, filedOn: '2027-03-10' };
  const x = await march(() => file(c, DEC, { '40': 50, '43': 0 }, more));
  t.equal(x.status, 200, String(x.payload.error ?? ''));
  const read = async (tool: string, input: object) =>
    JSON.stringify(
      await march<Any>(
        async () => (await invokeAgentTool(c.fyo, tool, input)).result
      )
    );
  const by = '(by the supplementary return filed on 10 Mar 2027)';
  const board = await read('get_board_summary', { month: DEC });
  t.ok(
    board.includes(`VAT for Dec 2026: 50,000,000, due Wed 20 Jan 2027 ${by}`),
    'nothing was paid yet on the month’s last day'
  );
  t.ok(board.includes('(theo tờ khai bổ sung nộp ngày 10/03/2027)'), 'vi');
  t.ok(
    (await read('get_owner_brief', { asOf: '2027-02-01' })).includes(
      `VAT for Dec 2026: 5,000,000, overdue since Wed 20 Jan 2027 ${by}`
    ),
    'between the two: what is missing'
  );
  await closeAll();
  t.end();
});

test('the table has [40b] and [42] of the record too', async (t) => {
  for (const [sold, bought, f] of [
    [40, 0, { '37': 25, '38': 0, '40b': 10, '40': 55, '43': 0 }],
    [40, 0, { '37': 0, '38': 0, '40b': 10, '40': 30, '43': 0 }],
    [0, 35, { '37': 0, '38': 0, '42': 10, '40': 0, '43': 25 }],
  ] as [number, number, Record<string, number>][]) {
    const c = await company(MONTHLY);
    await now(async () => {
      if (sold) await c.sell(sold, '2026-12-05');
      if (bought) await c.buy([[bought * 10, 1, '6422']], '2026-12-05');
    });
    await filed(c, f);
    const ask = async (more: object = {}) => {
      const { result } = await now<Any>(() =>
        invokeAgentTool(c.fyo, 'get_vat_return', { period: DEC, ...more })
      );
      return (id: string) =>
        (result as Any).indicators.find((x: Any) => x.id === id);
    };
    const its = await ask();
    for (const [id, v] of Object.entries(f))
      t.equal(Number(its(id).value) / M, v, `[${id}] as filed`);
    const own = f['42'] ? '42' : '40b';
    t.equal(its(own).source, 'recorded');
    if (own === '40b') {
      const asked = await ask({ investmentOffset: String(5 * M) });
      t.equal(Number(asked('40b').value) / M, 5, 'a figure in the question');
      t.equal(asked('40b').source, 'stated');
    }
    // The books have less than was taken off: never below zero.
    if (f['42']) {
      await now(() => c.sell(30, '2026-12-20'));
      t.equal(Number((await ask())('43').value), 0);
    }
    const got = await now<Any>(() =>
      invokeAgentTool(c.fyo, 'get_tax_calendar', {
        ...{ asOf: '2027-01-19', horizon: '13weeks' },
      })
    );
    const { obligations, credits, ties } = got.result as Any;
    const row = [...obligations, ...credits].find(
      (x: Any) => x.id === `vn-vat-${DEC}`
    );
    t.equal(Number(row.amount) / M, f['40'] - f['43'], 'the calendar');
    t.ok(
      ties.every((x: Any) => x.ties),
      'ties'
    );
  }
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
