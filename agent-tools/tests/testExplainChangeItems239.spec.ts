/**
 * Issue 239 round 3: explain_change by item reads each invoice line at the
 * amount the invoice posted for it (spec 05, 4.5 "Items"), so the items add
 * up to the ledger exactly, with nothing left in `notFromItemLines`:
 * - a Vietnamese line discount before tax reduces the line it is on;
 * - a foreign invoice's rows are each rounded to the đồng as posted;
 * - a return (credit note) counts negative, in quantity and amount;
 * - a cancelled invoice counts in neither.
 *
 * Company C (Vietnam, VND, TT133), synthetic, built at the model level (the
 * tools take no line discount): October against November.
 *
 * | Item | October | November |
 * |---|---|---|
 * | X | 10 × 100,000 − 10% = 900,000; 4 × 100,000 − 10% = 360,000: Q 14, A 1,260,000 | 12 × 100,000 − 10% = 1,080,000; 3 × USD 33.33 × 25,431.5 = 2,542,895.685 → 2,542,896; the return of October's 4: −360,000: Q 11, A 3,262,896 |
 * | Y | 5 × 200,000: Q 5, A 1,000,000 | USD 10.01 × 25,431.5 = 254,569.315 → 254,569: Q 1; 100 × 1,000 cancelled: none |
 *
 * X: volume (11 − 14) × 1,260,000 ÷ 14 = −270,000, price 2,272,896.
 * Y: volume (1 − 5) × 1,000,000 ÷ 5 = −800,000, price 54,569.
 */
import { DatabaseManager } from 'backend/database/manager';
import type { DocValueMap } from 'fyo/core/types';
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  getTestFyo,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SI = ModelNameEnum.SalesInvoice;
const BUYER = 'C Buyer (synthetic)';
const EXPORT = 'C Export (synthetic)';
const NOV = { fromDate: '2026-11-01', toDate: '2026-11-30' };

const fyo: Fyo = getTestFyo();
let receivable = '';

/** The knex instance under fyo.db (as testOwnGoods218 does). */
async function knexOf(): Promise<Any> {
  const proto = DatabaseManager.prototype as Any;
  const call = proto.call;
  let manager: Any;
  proto.call = function (this: Any, ...args: Any[]) {
    manager = this;
    return (call as Any).apply(this, args);
  };
  try {
    await fyo.db.exists('Party', 'none');
  } finally {
    proto.call = call;
  }
  return manager.db.knex;
}

async function sale(
  party: string,
  date: string,
  lines: [string, number, number, number][],
  more: Record<string, unknown> = {}
): Promise<Invoice> {
  const doc = fyo.doc.getNewDoc(SI, {
    party,
    account: receivable,
    date: parseCalendarDate(date),
    ...more,
    items: lines.map(([item, quantity, rate, percent]) => ({
      item,
      quantity,
      rate: fyo.pesa(rate),
      ...(percent ? { itemDiscountPercent: percent } : {}),
    })),
  } as DocValueMap) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

test('setup: company C (Vietnam, VND), discounted, foreign, returned and cancelled sales', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Cà phê C (synthetic)',
      country: 'Vietnam',
      currency: 'VND',
      bankName: 'Sample Bank',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Vietnam - Hệ thống tài khoản TT133',
    } as Any,
    fyo
  );
  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    ).map((r) => r.name);
  const income = (await leaf({ rootType: 'Income' })).find((n) =>
    n.startsWith('5111')
  )!;
  receivable = (await leaf({ accountType: 'Receivable' })).find((n) =>
    n.startsWith('131')
  )!;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: BUYER, role: 'Customer' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: EXPORT,
      role: 'Customer',
      currency: 'USD',
    })
    .sync();
  for (const name of ['X', 'Y'])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        for: 'Sales',
        itemType: 'Service',
        incomeAccount: income,
      })
      .sync();
  await (
    await fyo.doc.getDoc(ModelNameEnum.AccountingSettings)
  ).setAndSync('enableDiscounting', true);

  await sale(BUYER, '2026-10-10', [
    ['X', 10, 100_000, 10],
    ['Y', 5, 200_000, 0],
  ]);
  const returned = await sale(BUYER, '2026-10-20', [['X', 4, 100_000, 10]]);
  await sale(BUYER, '2026-11-10', [['X', 12, 100_000, 10]]);
  await sale(
    EXPORT,
    '2026-11-12',
    [
      ['X', 3, 33.33, 0],
      ['Y', 1, 10.01, 0],
    ],
    { exchangeRate: 25431.5 }
  );
  const note = withReturnReason(await returned.getReturnDoc())!;
  note.date = parseCalendarDate('2026-11-15');
  await note.runFormulas();
  await note.sync();
  await note.submit();
  const cancelled = await sale(BUYER, '2026-11-20', [['Y', 100, 1_000, 0]]);
  await cancelled.cancel();
  t.pass('posted');
  t.end();
});

test('by item, each line as posted: the items add up to the ledger (C)', async (t) => {
  const b = (
    await invokeAgentTool(fyo, 'explain_change', {
      subject: 'totalIncome',
      ...NOV,
      dimension: 'item',
    })
  ).result as Any;
  t.deepEqual(
    [b.current, b.base, b.change],
    ['3517465.00', '2260000.00', '1257465.00'],
    "the ledger: November's 3,517,465 against October's 2,260,000"
  );
  t.deepEqual(
    b.drivers.map((d: Any) => [
      d.key,
      d.current,
      d.base,
      d.change,
      d.quantity,
      d.priceVolume.volume,
      d.priceVolume.price,
    ]),
    [
      [
        'X',
        '3262896.00',
        '1260000.00',
        '2002896.00',
        { current: '11', base: '14' },
        '-270000.00',
        '2272896.00',
      ],
      [
        'Y',
        '254569.00',
        '1000000.00',
        '-745431.00',
        { current: '1', base: '5' },
        '-800000.00',
        '54569.00',
      ],
    ],
    'X: the discounted lines (900,000; 360,000; 1,080,000), the USD line rounded to 2,542,896, the return −360,000 and −4; Y: 254,569, the cancelled sale left out'
  );
  t.deepEqual(
    [b.items.notFromItemLines, b.ties.drivers],
    ['0.00', true],
    'nothing left over: each line read at the amount it posted'
  );
  t.end();
});

test('v52 S4-1: a line cannot lose its item, so every line counts as an item (C)', async (t) => {
  // Round 3's DONE said a line with no item falls in notFromItemLines; the
  // database never holds one: the column is NOT NULL and a foreign key to
  // Item, so '' is refused as NULL is. items.ts still skips one.
  const doc = await sale(BUYER, '2026-11-25', [['X', 2, 50_000, 0]]);
  const row = (doc.items ?? [])[0];
  const knex = await knexOf();
  const refused = async (item: string | null) => {
    try {
      await knex(`${SI}Item`).where({ name: row.name }).update({ item });
      return 'stored';
    } catch (e) {
      return String((e as Error).message).replace(/^.* - /, '');
    }
  };
  t.deepEqual(
    [await refused(null), await refused('')],
    [
      'NOT NULL constraint failed: SalesInvoiceItem.item',
      'FOREIGN KEY constraint failed',
    ],
    'no line without an item: NULL and an empty name are both refused'
  );
  const b = (
    await invokeAgentTool(fyo, 'explain_change', {
      subject: 'totalIncome',
      ...NOV,
      dimension: 'item',
    })
  ).result as Any;
  t.deepEqual(
    [
      b.change,
      b.drivers.map((d: Any) => [d.key, d.current]),
      b.items.notFromItemLines,
      b.ties.drivers,
    ],
    [
      '1357465.00',
      [
        ['X', '3362896.00'],
        ['Y', '254569.00'],
      ],
      '0.00',
      true,
    ],
    "the line stays X's 100,000; nothing is left over; the keys tie"
  );
  t.end();
});

test('cleanup', async () => {
  await fyo.close();
});
