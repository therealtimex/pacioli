/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 470: a company with its books in dollars, whose return for August is
 * recorded, and a VND rate that changes after that. Synthetic (shared rule 9).
 */
import type test from 'tape';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { vatFiledPage } from '../vat/setVatFiled';
import { company as dollarCompany } from './taxCalendar393Kit';
import { TOKEN } from './vatCompany287';
import { file, fileSaid } from './vatFiled403';
import { at } from './vatReturnMoment';

type Any = any;
export const M = 1e6;
/** When the return is recorded, a rate changes, something else, and today. */
export const [FILED, CHANGED, THEN, TODAY] = [22, 25, 26, 28].map(
  (d) => `2026-09-${d}T03:00:00.000Z`
);
export const [OCTOBER, LATER] = ['2026-10-21', '2026-11-02'].map(
  (d) => `${d}T03:00:00.000Z`
);
export const nameOf = (x: Any) => String(x?.name ?? x);
export const typeOf = (sale: boolean) =>
  sale ? 'SalesInvoice' : 'PurchaseInvoice';
let n = 0;

/** August: VAT of $100 on a sale, $40 on a bill, at 25,000; then filed. */
export async function filed(t: test.Test) {
  const c = (await dollarCompany('USD')) as Any;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  for (const [name, role, account] of [
    ['Khách Mỹ', 'Customer', '131'],
    ['NCC Mỹ', 'Supplier', '331'],
  ])
    await c.add('Party', {
      ...{ name, role, currency: 'USD' },
      defaultAccount: c.acc(account),
    });
  const dollars = async (sale: boolean, date: string, vat: number) =>
    nameOf(
      await c.add(
        typeOf(sale),
        {
          party: sale ? 'Khách Mỹ' : 'NCC Mỹ',
          account: c.acc(sale ? '131' : '331'),
          date: dateFromISO(date),
          ...{ currency: 'USD', exchangeRate: 1 },
          items: [
            {
              ...{ item: 'Tư vấn', quantity: 1, rate: c.fyo.pesa(vat * 10) },
              tax: sale ? 'VAT-10-OUT' : 'VAT-10-IN',
              account: c.acc(sale ? '5113' : '6422'),
            },
          ],
        },
        true
      )
    );
  const rate = async (sale: boolean, name: string, value: string) =>
    (
      await invokeAgentTool(c.fyo, 'set_vnd_rates', {
        idempotencyKey: `t470-rate-${++n}`,
        ...{ agentId: 'agent', reason: 'the e-invoice' },
        rates: [
          {
            ...{ referenceType: typeOf(sale), referenceName: name },
            ...{ rate: value, source: 'Sample e-invoice' },
          },
        ],
      })
    ).result as Any;
  const ok = (x: Any) => t.equal(x.status, 200, String(x.payload.error ?? ''));
  const sale = await dollars(true, '2026-08-05', 100);
  const bill = await dollars(false, '2026-08-06', 40);
  await at(FILED, async () => {
    await rate(true, sale, '25000');
    await rate(false, bill, '25000');
    ok(await fileSaid(c, '2026-08', { '40': 1.5, '43': 0 }));
  });
  /** What a month's page says: the changed documents, and the late amount. */
  const says = (period: string, day = TODAY) =>
    at(day, async () => {
      const { issues } = (
        await invokeAgentTool(c.fyo, 'get_vat_return', { period })
      ).result as Any;
      const of = (code: string) => issues.find((i: Any) => i.code === code);
      const x = of('VND_RATE_CHANGED');
      const late = of('FILED_LATER')?.periods[0];
      return {
        changed: (x?.changed ?? []).map((d: Any) => [
          ...[d.referenceName, Number(d.was), Number(d.rate)],
          ...[Number(d.vatOnSales), Number(d.vatToDeduct)],
        ]),
        periods: x?.periods ?? [],
        message: String(x?.message ?? ''),
        late: late && [
          Number(late.against) - Number(late.favour),
          Number(late.other),
        ],
      };
    });
  return { c, sale, bill, dollars, rate, ok, says };
}

/** $10 of VAT on a sale and on a cost, each entry at 25,000 by its own line. */
export const entriesOf = async (c: Any, month: string) => [
  nameOf(
    await c.entry(`${month}-15`, [
      ['1121-09', 110, 2750000],
      ['5113', -100],
      ['33311', -10],
    ])
  ),
  nameOf(
    await c.entry(`${month}-16`, [
      ['6422', 100],
      ['1331', 10],
      ['1121-09', -110, 2750000],
    ])
  ),
];
export const entryRate = (c: Any, name: string, value: string) =>
  invokeAgentTool(c.fyo, 'set_vnd_rates', {
    idempotencyKey: `t470-rate-${++n}`,
    ...{ agentId: 'agent', reason: 'the e-invoice' },
    rates: [
      {
        ...{ referenceType: 'JournalEntry', referenceName: name },
        ...{ rate: value, source: 'Sample e-invoice' },
      },
    ],
  });

/** August is filed with an entry in its books, whose rate changes after that. */
export async function entryFiled(
  t: test.Test,
  lines: [string, number, number?][] | 'sale' | 'cost'
) {
  const its = await filed(t);
  const { c, ok, says } = its;
  const entry = await at(CHANGED, async () => {
    if (lines === 'sale' || lines === 'cost')
      return (await entriesOf(c, '2026-08'))[lines === 'sale' ? 0 : 1];
    const name = nameOf(await c.entry('2026-08-17', lines));
    await entryRate(c, name, '25000');
    return name;
  });
  const of = `rate/JournalEntry/${entry}`;
  const record = async (
    day: string,
    period: string,
    said: number | null,
    kind?: string,
    more: Any = {}
  ) =>
    at(`${day}T03:00:00.000Z`, async () => {
      const page = (await vatFiledPage(c.fyo, period)) as Any;
      const vat = said ?? 0;
      const [line, way] = vat > 0 ? ['37', 'against'] : ['38', 'favour'];
      const part = {
        ...{ of, period: '2026-08', way },
        vat: String(Math.abs(vat)),
      };
      const figures = {
        ...(vat ? { [line]: Math.abs(vat) / M } : { '37': 0 }),
        ...{ '40': Math.max(vat, 0) / M, '43': Math.max(-vat, 0) / M },
        // Asked for where the books have VAT paid at customs.
        ...(typeof lines === 'string' ? {} : { '24a': 0 }),
      };
      ok(
        await file(c, period, figures, {
          answers: vat ? { [line]: [part] } : {},
          ...(kind ? { kind, record: page.record.record } : {}),
          ...(kind === 'supplementary' ? { filedOn: day } : {}),
          ...more,
        })
      );
    });
  await at(CHANGED, async () => {
    const page = (await vatFiledPage(c.fyo, '2026-08')) as Any;
    const more = { kind: 'resent', record: page.record.record };
    ok(await fileSaid(c, '2026-08', { '24a': 0, '40': 1.5, '43': 0 }, more));
  });
  const rateOn = (day: string, value: string) =>
    at(`${day}T03:00:00.000Z`, () => entryRate(c, entry, value));
  await rateOn('2026-09-28', '27000');
  const cancelOn = (day: string) =>
    at(`${day}T03:00:00.000Z`, async () => {
      const doc = await c.fyo.doc.getDoc('JournalEntry', entry);
      await doc.cancel();
    });
  const listed = (day: string, period: string) =>
    at(day, async () => {
      const { now } = (await vatFiledPage(c.fyo, period)) as Any;
      return now.canBe
        .filter((x: Any) => x.of === of)
        .map((x: Any) => [x.way, Number(x.most), Number(x.left), !!x.asks]);
    });
  return { ...its, says, entry, of, record, rateOn, cancelOn, listed };
}
export type EntryFiled = Awaited<ReturnType<typeof entryFiled>>;
export const DECEMBER = '2026-12-10T03:00:00.000Z';
