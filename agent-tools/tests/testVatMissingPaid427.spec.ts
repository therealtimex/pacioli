/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 427: for which debt the tax calendar takes a payment, where a filed
 * return is without VAT on accounts below 33311. Nobody has filed that, so a
 * payment is for it last. By hand, in thousands; the verifier's rows 24 to 30.
 */
import test from 'tape';
import { parseCalendarDate } from 'utils/dates';
import { company } from './below33311Company427';
import { Any, closeAll } from './vatCompany287';
import { vatFiledPage } from '../vat/setVatFiled';
import { file } from './vatFiled403';
import { at, belowAt, unpaidAt } from './vatReturnMoment';

type Paid = [day: string, amount: number][];
const noon = (day: string) => `${day}T05:00:00.000Z`;
const OCT: [number, number, number] = [130, 410, 90];
const NOV: [number, number, number] = [120, 505, 0];
type Month = [bills: number, main: number, below: number];

/** What is open on a day, by the calendar's line. */
async function open(
  months: Record<string, Month>,
  /** [40] and [43] as filed. */
  filed: Record<string, [number, number]>,
  paid: Paid,
  asOf: string
) {
  const c = (await company()) as Any;
  const { fyo } = c;
  await at('2026-07-02T05:00:00.000Z', async () => {
    for (const [m, [bills, main, below]] of Object.entries(months)) {
      if (`${m}-05` > asOf) continue;
      if (bills) await c.bill(`${m}-05`, bills / 100);
      if (main) await c.sale(`${m}-06`, main / 100, 'Chính');
      if (below) await c.sale(`${m}-07`, below / 100, 'Dưới');
    }
  });
  await c.update();
  await belowAt(fyo, '2026-11-26T03:00:00.000Z');
  await unpaidAt(fyo, '2026-08-01T03:00:00.000Z');
  for (const [day, amount] of paid.filter(([d]) => d <= asOf))
    await at(noon(day), async () => {
      const zero = fyo.pesa(0);
      const entry = fyo.doc.getNewDoc('JournalEntry', {
        entryType: 'Journal Entry',
        date: parseCalendarDate(day),
        accounts: [
          ...[{ account: c.acc('33311'), debit: fyo.pesa(amount * 1000) }],
          ...[{ account: c.acc('1121'), credit: fyo.pesa(amount * 1000) }],
        ].map((x) => ({ debit: zero, credit: zero, ...x })),
      });
      await entry.sync();
      await entry.submit();
    });
  await at(noon(asOf), async () => {
    for (const [m, [v40, v43]] of Object.entries(filed)) {
      // As the page: it asks for [22] where no record gives it; all are 0 here.
      const { now } = (await vatFiledPage(fyo, m)) as Any;
      const net = Number(now.net);
      const by22 = {
        carriedForwardIn: '0',
        shown: {
          '40': String(Math.max(net, 0)),
          '43': String(Math.max(-net, 0)),
        },
      };
      const lines = { '40': v40 / 1000, '43': v43 / 1000, '37': 0, '38': 0 };
      const out = (await file(c, m, lines, now.asks22 ? by22 : {})) as Any;
      if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
    }
  });
  const { obligations } = await at(noon(asOf), () =>
    c.read('get_tax_calendar', { asOf, horizon: '13weeks' })
  );
  return Object.fromEntries(
    obligations
      .filter((o: Any) => /^vn-vat-20/.test(o.id) && !o.soFar)
      .map((o: Any) => [
        o.id.replace('vn-vat-', '').replace('supplementary', 'missing'),
        o.unpaid === null || o.amount === null ? null : Number(o.unpaid) / 1000,
      ])
  );
}

const WITHOUT = { '2026-10': [280, 0] as [number, number] };
const TWO = { '2026-10': OCT, '2026-11': NOV };
const DAY = '2026-12-28';
const FIRST: Paid = [['2026-11-20', 280]];

const ROWS: [
  string,
  Record<string, Month>,
  Record<string, [number, number]>,
  Paid,
  string,
  Record<string, number | null>
][] = [
  [
    '24: all paid as filed',
    TWO,
    WITHOUT,
    [...FIRST, ['2026-12-20', 385]],
    DAY,
    { '2026-10': 0, '2026-10-missing': 90, '2026-11': 0 },
  ],
  [
    '25: the missing 90 paid as well',
    TWO,
    WITHOUT,
    [...FIRST, ['2026-12-12', 90], ['2026-12-20', 385]],
    DAY,
    { '2026-10': 0, '2026-10-missing': 0, '2026-11': 0 },
  ],
  [
    '25, before November is paid',
    TWO,
    WITHOUT,
    [...FIRST, ['2026-12-12', 90]],
    '2026-12-15',
    { '2026-10': 0, '2026-10-missing': 0, '2026-11': 385 },
  ],
  [
    '26: October half paid',
    TWO,
    WITHOUT,
    [
      ['2026-11-20', 140],
      ['2026-12-20', 385],
    ],
    DAY,
    { '2026-10': 0, '2026-10-missing': 90, '2026-11': 140 },
  ],
  [
    '27: ten more',
    TWO,
    WITHOUT,
    [...FIRST, ['2026-12-20', 395]],
    DAY,
    { '2026-10': 0, '2026-10-missing': 80, '2026-11': 0 },
  ],
  [
    '28: two such months',
    {
      '2026-08': [100, 200, 30],
      '2026-09': [100, 150, 0],
      ...TWO,
    },
    { '2026-08': [100, 0], '2026-09': [50, 0], ...WITHOUT },
    [['2026-09-20', 100], ['2026-10-20', 50], ...FIRST, ['2026-12-20', 385]],
    DAY,
    {
      ...{ '2026-08': 0, '2026-08-missing': 30, '2026-09': 0 },
      ...{ '2026-10': 0, '2026-10-missing': 90, '2026-11': 0 },
    },
  ],
  [
    '29: October not recorded, filed without',
    TWO,
    { '2026-11': [385, 0] },
    [...FIRST, ['2026-12-20', 385]],
    DAY,
    { '2026-10': 90, '2026-11': 0 },
  ],
  [
    'October not recorded, filed with it: paid in its month',
    TWO,
    {},
    [['2026-11-20', 370]],
    DAY,
    // November's [22] goes by October's record: asked for once, at the end.
    { '2026-10': 0 },
  ],
  [
    'October not recorded, 10 too much paid before November was over',
    TWO,
    { '2026-11': [385, 0] },
    [['2026-11-20', 380]],
    DAY,
    { '2026-10': 0, '2026-11': 375 },
  ],
  [
    'August not recorded, filed with it and paid late: all of it',
    {
      ...{ '2026-08': OCT, '2026-09': [100, 300, 0] },
      ...{ '2026-10': [100, 200, 0] },
    },
    { '2026-09': [200, 0], '2026-10': [100, 0] },
    [['2026-10-05', 370]],
    DAY,
    { '2026-08': 0, '2026-09': 200, '2026-10': 100 },
  ],
  [
    '30: September isn’t recorded',
    { '2026-09': [100, 200, 30], ...TWO },
    WITHOUT,
    [['2026-10-20', 130], ...FIRST],
    '2026-11-28',
    { '2026-09': 0, '2026-10': 0, '2026-10-missing': 90 },
  ],
  [
    'September has no amount: its payment isn’t the missing 90 of October',
    {
      ...{ '2026-08': [730, 410, 30], '2026-09': [100, 900, 0] },
      ...TWO,
    },
    WITHOUT,
    [['2026-11-02', 510], ...FIRST, ['2026-12-20', 385]],
    DAY,
    { '2026-10': 0, '2026-10-missing': 90, '2026-11': 0 },
  ],
  [
    'all on 33311: the oldest first, as ever',
    { '2026-10': [130, 500, 0], '2026-11': NOV },
    {},
    [
      ['2026-11-20', 280],
      ['2026-12-20', 385],
    ],
    DAY,
    { '2026-10': 0, '2026-11': 90 },
  ],
];

for (const [name, months, filed, paid, asOf, expected] of ROWS.filter(([x]) =>
  new RegExp(process.env.ROWS ?? '.').test(x)
))
  test(name, async (t) => {
    t.deepEqual(await open(months, filed, paid, asOf), expected, name);
    t.end();
  });

test('close', closeAll);
