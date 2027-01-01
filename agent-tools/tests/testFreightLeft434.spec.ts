/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 434: what Month end says is left on goods received, not yet invoiced,
 * of a bill that has freight as well: what is in the ledger there, without the
 * freight, which has an account of its own. Synthetic (shared rule 9).
 */
import test from 'tape';
import { ModelNameEnum } from 'models/types';
import { closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

type Any = any;
const FREIGHT = 'Vận chuyển';
const LISTS = ['otherPrices', 'typedBillsLeft', 'orderVatLeft'];
const { PurchaseReceipt, PurchaseInvoice } = ModelNameEnum;

for (const kind of ['tt133', 'household'] as const)
  test(`freight on a bill, at Month end: ${kind}`, async (t) => {
    const g: Any = await goods('MovingAverage', kind);
    const { fyo, post, location } = g;
    await fyo.doc
      .getNewDoc('Item', {
        ...{ name: FREIGHT, for: 'Purchases', itemType: 'Service' },
        ...{ unit: 'Unit', expenseAccount: g.acc('632') },
        incomeAccount: g.acc('5111'),
      })
      .sync();
    let n = 0;
    /** `more`: units billed that haven't come. */
    const left = async (
      from: 'receipt' | 'order' | 'typed',
      came: number,
      freight: number,
      more = 0
    ) => {
      const party = `Supplier ${++n}`;
      await fyo.doc
        .getNewDoc('Party', {
          ...{ name: party, role: 'Supplier', defaultAccount: g.acc('331') },
        })
        .sync();
      const item = await g.item();
      const lines = [
        { item, quantity: 8 + more, rate: 90000, account: g.acc('3389') },
        ...(freight
          ? [
              {
                ...{ item: FREIGHT, quantity: 1, rate: freight },
                account: g.acc('632'),
              },
            ]
          : []),
      ];
      let order = '';
      let ofOrder: Any[] = [];
      if (from === 'order') {
        ({ name: order } = await g.write('create_draft_purchase_order', {
          ...{ party, date: '2026-07-30' },
          items: lines.map((l) => ({
            ...{ item: l.item, quantity: l.quantity, tax: VAT },
            rate: String(l.rate),
          })),
        }));
        await g.write('confirm_order', { order });
        ofOrder = await fyo.db.getAllRaw('PurchaseOrderItem', {
          ...{ fields: ['name'], filters: { parent: order } },
          ...{ orderBy: 'idx', order: 'asc' },
        });
      }
      const line = (i: number) =>
        order ? { orderItem: ofOrder[i].name as string } : {};
      const head = { party, ...(order ? { order } : {}) };
      const receipt = await post(
        PurchaseReceipt,
        { ...head, date: day('2026-08-03') },
        [{ item, quantity: 8, rate: came, location, ...line(0) }]
      );
      const bill = await post(
        PurchaseInvoice,
        {
          ...{ ...head, date: day('2026-08-06'), account: g.acc('331') },
          ...(from === 'receipt' ? { backReference: receipt.name } : {}),
        },
        lines.map((l, i) => ({
          ...{ ...l, rate: fyo.pesa(l.rate), tax: VAT, ...line(i) },
        }))
      );
      const check = await g.read('get_period_close_check', {
        ...{ fromDate: '2026-08-01', toDate: '2026-08-31' },
      });
      const said = LISTS.flatMap((list) =>
        ((check[list]?.receipts ?? []) as Any[])
          .filter((x) => x.receipts.includes(receipt.name))
          .map((x) => Number(x.amount))
      );
      const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['debit', 'credit'],
        filters: {
          account: g.acc('3389'),
          referenceName: ['in', [receipt.name, bill.name]],
        },
      })) as Any[];
      const ledger = rows.reduce(
        (a, r) => a + Number(r.credit) - Number(r.debit),
        0
      );
      return { said, ledger };
    };
    // VAT is in the cost where it can't be deducted.
    const isInCost = kind === 'household';
    for (const from of ['receipt', 'order', 'typed'] as const)
      for (const came of [80000, 90000])
        for (const freight of [0, 50000, 500000]) {
          const { said, ledger } = await left(from, came, freight);
          const why = `${from}, came at ${came}, freight ${freight}`;
          const vat = isInCost && from !== 'receipt' ? 72000 : 0;
          const other = isInCost ? 152000 : 80000;
          const expected = came === 90000 ? vat : other;
          t.equal(ledger, expected ? -expected : 0, `${why}: the ledger`);
          t.deepEqual(said, expected ? [-expected] : [], why);
        }
    // Goods that are billed and still to come count as before.
    const { said } = await left('receipt', 80000, 50000, 2);
    t.deepEqual(said, [isInCost ? -152000 : -80000], 'two more are billed');
    await closeAll();
    t.end();
  });
