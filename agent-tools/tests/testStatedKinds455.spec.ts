/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 455: a stated [37] or [38] in other kinds of companies: quarters, a
 * refund or VAT paid at customs in the period, books in dollars. The page and
 * the calendar move by exactly what is stated, and the ledger still ties.
 */
import test from 'tape';
import { invokeAgentTool } from '../invoke';
import { company, M } from './carCompany381';
import { Any, closeAll } from './vatCompany287';
import { save } from './vatFiled403';
import { at } from './vatReturnMoment';

const NOW = '2027-01-08T05:00:00.000Z';
const filing = (months: number) => ({
  taxFilingFrequency: { stretches: [{ from: '2026-07', months }] },
});

/** Books in dollars have đồng to pay, so nothing is compared there. */
const holds = (tie: Any) => tie.ties ?? tie.compared === false;

/** By kind: months in a period, more of the setup, and what else is booked. */
const KINDS: [string, number, Any, (c: Any) => Promise<void>][] = [
  ['months', 1, {}, async () => {}],
  ['quarters', 3, {}, async () => {}],
  ['the last month', 1, { last: true }, async () => {}],
  [
    'a refund in November',
    1,
    {},
    (c) =>
      c.entry('2026-11-20', [
        ['1121', 2],
        ['1331', -2],
      ]),
  ],
  [
    'VAT at customs in November',
    1,
    {},
    (c) =>
      c.entry('2026-11-20', [
        ['1331', 2],
        ['1121', -2],
        ['33312', -2],
        ['33312', 2],
      ]),
  ],
  ['books in dollars', 1, { currency: 'USD' }, async () => {}],
];

for (const [kind, months, setup, more] of KINDS)
  for (const credit of [true, false]) {
    const w = `${kind}, ${credit ? 'a credit' : 'tax to pay'}`;
    test(`stated lines: ${w}`, async (t) => {
      const c = (await company(filing(months), 'tt133', {
        ...(setup.currency ? setup : {}),
      })) as Any;
      const { fyo } = c;
      const invoke = async (tool: string, input: Any) =>
        (await invokeAgentTool(fyo, tool, input)).result as Any;
      const inDong = setup.currency
        ? { currency: 'VND', exchangeRate: 0.00004 }
        : {};
      if (setup.currency)
        for (const name of ['KH', 'NCC'])
          await (await c.doc('Party', name)).setAndSync({ currency: 'VND' });
      const trade = async (type: string, date: string, vat: number) => {
        const isSale = type === 'SalesInvoice';
        const doc = fyo.doc.getNewDoc(type, {
          ...{ party: isSale ? 'KH' : 'NCC', ...inDong },
          account: c.acc(isSale ? '131' : '331'),
          date: new Date(`${date}T03:00:00Z`),
          items: [
            {
              ...{ item: 'Dịch vụ', quantity: 1 },
              rate: fyo.pesa(vat * 10 * M),
              tax: isSale ? 'VAT-10-OUT' : 'VAT-10-IN',
              account: c.acc(isSale ? '5113' : '6422'),
            },
          ],
        });
        await doc.sync();
        await doc.submit();
      };
      const nov = credit ? [9, 3] : [3, 9];
      for (const [m, bought, sold] of [
        ['2026-10', 5, 1],
        ['2026-11', ...(setup.last ? [2, 3] : nov)],
        ['2026-12', ...(setup.last ? nov : [2, 8])],
      ] as [string, number, number][]) {
        await trade('PurchaseInvoice', `${m}-05`, bought);
        await trade('SalesInvoice', `${m}-06`, sold);
      }
      await more(c);
      const period =
        months === 3 ? '2026-Q4' : setup.last ? '2026-12' : '2026-11';
      const next = period === '2026-11' ? '2026-12' : null;
      const look = () =>
        at<Any>(NOW, async () => {
          const net = async (p: string | null) => {
            if (!p) return 0;
            const page = await c.read(p);
            return Math.round((page.line('40') - page.line('43')) * 1000);
          };
          const cal = await invoke('get_tax_calendar', {
            ...{ asOf: '2027-01-08', horizon: '13weeks' },
          });
          const row = (p: string | null) =>
            [...cal.obligations, ...cal.credits].find(
              (x: Any) => x.id === `vn-vat-${p}`
            );
          return {
            ...{ page: await net(period), nextPage: await net(next) },
            ...{ row: row(period), nextRow: row(next) },
            tie: cal.ties.find((x: Any) => x.queue === 'vn-vat'),
          };
        });
      const dongOf = (row: Any) =>
        Math.round(Number(row?.vnd ?? row?.amount ?? 0) / 1000);
      const first = await look();
      if (process.env.SHOW) t.comment(JSON.stringify(first));
      t.ok(holds(first.tie), `${w}: ties at first, ${first.tie.difference}`);
      for (const [d, u] of [
        [400, 0],
        [0, 700],
        [30000, 100],
      ]) {
        const what = `${w}: [37] ${d}, [38] ${u}`;
        const lines = { '37': `${d}000`, '38': `${u}000` };
        const saved = await at<Any>(NOW, () =>
          save(c, undefined, { vatLines: { period, lines } })
        );
        t.equal(saved.status, 200, `${what}: saved`);
        const now = await look();
        if (process.env.SHOW)
          t.comment(JSON.stringify([now.page, now.row, now.nextRow, now.tie]));
        t.equal(now.page, first.page + d - u, `${what}: the page`);
        t.equal(
          dongOf(now.row),
          dongOf(first.row) + d - u,
          `${what}: the calendar`
        );
        t.equal(now.nextPage, first.nextPage, `${what}: the next page`);
        t.ok(holds(now.tie), `${what}: ties, ${now.tie.difference}`);
      }
      t.end();
    });
  }

test('close', async (t) => {
  await closeAll();
  t.end();
});
