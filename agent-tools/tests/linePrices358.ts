/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 358, for its specs: a company in any country, a goods receipt with the
 * same goods at several prices, and what happens to them. Synthetic (shared
 * rule 9).
 */
import type { Doc } from 'fyo/model/doc';
import { AverageRests } from 'models/inventory/averageRest';
import { PriceStory } from 'models/inventory/linePrices';
import setupInstance from 'setup/setupInstance';
import {
  getTestFyo,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
export const COUNTRIES = {
  'United States': ['USD', 'Standard Chart of Accounts'],
  Singapore: ['SGD', 'Singapore - Chart of Accounts'],
  Poland: ['PLN', 'Standard Chart of Accounts'],
  Vietnam: ['VND', VN_CHART],
} as const;
export type Country = keyof typeof COUNTRIES;
export const METHODS = ['FIFO', 'MovingAverage'] as const;
export type Method = typeof METHODS[number];
/** Units, price, and the receipt's cost centre. */
export type Line = [number, number, string?];

/** Posted without issue 404's entry for the difference to the average cost. */
export async function withoutRest<T>(post: () => Promise<T>): Promise<T> {
  const { of } = AverageRests;
  AverageRests.of = () => Promise.resolve(null);
  try {
    return await post();
  } finally {
    AverageRests.of = of;
  }
}

/** As a version before issue 358 posted it. */
export async function asBefore<T>(post: () => Promise<T>): Promise<T> {
  const story = PriceStory as Any;
  const { of } = story;
  story.of = () => Promise.resolve(null);
  try {
    return await withoutRest(post);
  } finally {
    story.of = of;
  }
}

export async function company(country: Country, method: Method) {
  const fyo = getTestFyo() as Any;
  const [currency, chartOfAccounts] = COUNTRIES[country];
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country,
      currency,
      chartOfAccounts,
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
    fyo
  );
  await fyo.doc.getNewDoc('Location', { name: 'Yard' }).sync();
  const settings = await fyo.doc.getDoc('InventorySettings');
  await settings.setAndSync('valuationMethod', method);
  const account = async (filters: Record<string, unknown>) =>
    (
      await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })
    )[0].name as string;
  const incomeAccount = await account({ rootType: 'Income' });
  const payable = await account({ accountType: 'Payable' });
  const {
    stockReceivedButNotBilled: open,
    stockInHand,
    costOfGoodsSold,
  } = fyo.singles.InventorySettings;
  const item = { name: 'X', for: 'Both', trackItem: true, incomeAccount };
  await fyo.doc.getNewDoc('Item', item).sync();
  for (const [name, role] of [
    ['Sup', 'Supplier'],
    ['Cus', 'Customer'],
  ])
    await fyo.doc.getNewDoc('Party', { name, role }).sync();

  let n = 0;
  const post = async (
    schema: string,
    head: object,
    rows: object[],
    submit = true
  ) => {
    const date = new Date(`2026-03-${String(++n).padStart(2, '0')}T00:00:00`);
    const doc = fyo.doc.getNewDoc(schema, { date, ...head });
    for (const r of rows) await doc.append('items', { item: 'X', ...r });
    await doc.sync();
    if (submit) await doc.submit();
    return doc as Doc;
  };
  const inYard = (lines: Line[], sign = 1) =>
    lines.map(([units, rate, costCenter]) => ({
      location: 'Yard',
      quantity: sign * units,
      rate,
      ...(costCenter ? { costCenter } : {}),
    }));
  let receipt: Doc;
  const used = (lines: Line[]) => lines.filter(([units]) => units);
  return {
    fyo,
    receive: async (lines: Line[]) => {
      receipt = await post('PurchaseReceipt', { party: 'Sup' }, inYard(lines));
      return receipt;
    },
    /** Units with the price on the return's own line. */
    send: (lines: Line[]) =>
      post(
        'PurchaseReceipt',
        { party: 'Sup', returnAgainst: receipt.name },
        inYard(used(lines), -1)
      ),
    sell: (units: number) =>
      post('Shipment', { party: 'Cus' }, inYard([[units, 200000]])),
    back: (sale: Doc, units: number) =>
      post('Shipment', { party: 'Cus', returnAgainst: sale.name }, [
        { location: 'Yard', quantity: -units, rate: 200000 },
      ]),
    bill: (lines: Line[], submit = true) =>
      post(
        'PurchaseInvoice',
        { party: 'Sup', account: payable, backReference: receipt.name },
        used(lines).map(([quantity, rate]) => ({
          account: open,
          quantity,
          rate,
        })),
        submit
      ),
    /** A debit note for these units of the bill's lines. */
    credit: async (bill: Doc, units: number[], costCenter?: string) => {
      const note = withReturnReason(await (bill as Any).getReturnDoc());
      const date = new Date(`2026-03-${String(++n).padStart(2, '0')}T00:00:00`);
      await note.set('date', date);
      // A line that is credited already isn't on a new note.
      const open = [...note.items];
      const billed = (bill.get('items') as Any[]).map((l) => l.rate.float);
      for (const [i, rate] of billed.entries()) {
        const at = open.findIndex((l: Any) => l.rate.float === rate);
        const [l] = at < 0 ? [] : open.splice(at, 1);
        if (l && units[i]) await l.set('quantity', -units[i]);
        if (l && units[i] && costCenter) await l.set('costCenter', costCenter);
        if (l && !units[i]) await note.remove('items', note.items.indexOf(l));
      }
      await note.sync();
      await note.submit();
      return note as Doc;
    },
    /** What is in stock, on cost of sales, and received but not billed. */
    now: async () => {
      const sum = new Map<string, number>();
      for (const r of await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
      }))
        sum.set(
          r.account,
          (sum.get(r.account) ?? 0) + Number(r.debit) - Number(r.credit)
        );
      return [stockInHand, costOfGoodsSold, open].map(
        (a) => Math.round((sum.get(a as string) ?? 0) * 100) / 100
      );
    },
    close: () => fyo.close() as Promise<void>,
  };
}
