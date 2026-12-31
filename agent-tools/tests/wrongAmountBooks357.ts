/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/** Books with goods sent back before their bill (issues 357 and 366). Synthetic. */
import { knexOf } from './dbFailures';
import { wrongAmountList } from '../wrongAmounts';
import { Any } from './vatCompany287';
import { day, goods } from './vatGoods287';

export const [Y26, Y27] = ['2026-12-31', '2027-12-31'];

/**
 * A debit note whose VAT or discount stayed on 3389, not taken off the goods.
 * This version posts none so: moved by hand, for books that are wrong with
 * every paper in. Without the note, only that is missing (issue 379).
 */
export async function noteOn3389(
  g: Any,
  bill: Any,
  date: string,
  quantities: Record<string, number>
) {
  const note = await g.noteOf(bill, date, quantities);
  const knex = await knexOf(g.fyo);
  const its = { referenceName: note.name, referenceType: 'PurchaseInvoice' };
  const ledger = () => knex('AccountingLedgerEntry').where(its);
  const rows = (await ledger()) as Any[];
  const main = rows.find((x) => x.account === g.acc('3389'))!;
  // All but what is owed to the supplier.
  const moved = rows.filter((x) => x !== main && x.account !== g.acc('331'));
  const sum = [main, ...moved].reduce(
    (n: number, x) => n + Number(x.debit) - Number(x.credit),
    0
  );
  await ledger()
    .where({ name: main.name })
    .update({
      debit: String(Math.max(sum, 0)),
      credit: String(Math.max(-sum, 0)),
    });
  for (const x of moved) await ledger().where({ name: x.name }).del();
  await knex('StockLedgerEntry').where(its).del();
  return note;
}

/**
 * 10 at 100,000 and VAT in the cost, billed on 14 December; `back` sent back.
 * `sold` on 632, `used` on 6422, before the bill. `inside`: another's company.
 * `isCheaper`: at 1,000,000 less 10% on the bill, so 3389 is off the other way.
 */
export async function books(
  method: Any,
  sold = 0,
  used = 0,
  inside?: Any,
  back = 4,
  isCheaper = false
) {
  const rate = isCheaper ? 1000000 : 100000;
  const g = inside ?? ((await goods(method, 'household')) as Any);
  const a = (await g.item()) as string;
  const r = await g.receive([{ item: a, quantity: 10, rate }], '2026-12-01');
  // At average cost the debit note that is to come puts all right, so Month end
  // says nothing yet (issue 364). It can't follow goods that were moved.
  if (method === 'MovingAverage')
    for (const [fromLocation, toLocation] of [
      [g.location, 'Kho 2'],
      ['Kho 2', g.location],
    ])
      await g.post(
        'StockMovement',
        { movementType: 'MaterialTransfer', date: day('2026-12-02') },
        [{ item: a, fromLocation, toLocation, quantity: 1, rate }]
      );
  const terms = isCheaper ? { itemDiscountPercent: 10 } : {};
  const bill = await g.billOf(r, '2026-12-14', { [a]: terms });
  if (sold) await g.ship(a, '2026-12-05', sold);
  if (used) await g.issue(a, '2026-12-05', used);
  if (back) {
    await g.sendBack(r, a, '2026-12-06', back);
    await noteOn3389(g, bill, '2026-12-15', { [a]: back });
  }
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
  /** `amount` on 3389 (0: without it); `cost`: the account, or each one's. */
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
    });
    for (const [code, n] of [
      ...(amount ? ([['3389', amount]] as const) : []),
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
    return d;
  };
  /** What 3389 has in the books. */
  const off = async () =>
    (
      (await g.fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['debit', 'credit'],
        filters: { account: g.acc('3389') },
      })) as Any[]
    ).reduce((n: number, x) => n + Number(x.debit) - Number(x.credit), 0);
  return { g, a, r, list, mine, outAndIn, entry, off };
}
