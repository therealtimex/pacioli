/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 317 with issues 312, 323 and 324: goods go back to a supplier and
 * come back from a customer, and the refund of each note is tied to it
 * afterwards. The books are the same as with refunds that name their note,
 * and tying or untying changes no goods. Made up: 10 units at 100,000 whose
 * bill adds 10% VAT that can't be deducted, so 110,000 each.
 */
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import test from 'tape';
import { Any, closeAll } from './vatCompany287';
import { day, Goods, goods, METHODS } from './vatGoods287';

const fresh = (g: Goods, d: Doc) =>
  g.fyo.doc.getDoc(d.schemaName, d.name!, { skipDocumentCache: true });
const owes = async (g: Goods, d: Doc) => {
  const [row] = (await g.fyo.db.getAllRaw(d.schemaName, {
    fields: ['outstandingAmount'],
    filters: { name: d.name! },
  })) as Any[];
  return Number(row.outstandingAmount);
};

/** Money between cash and a party, of a document or (null) on account. */
async function money(
  g: Goods,
  out: boolean,
  party: 'KH' | 'NCC',
  amount: number,
  date: string,
  of: Doc | null
) {
  const own = g.acc(party === 'KH' ? '131' : '331');
  const cash = g.acc('1111');
  const doc = g.fyo.doc.getNewDoc('Payment', {
    party,
    date: day(date),
    paymentType: out ? 'Pay' : 'Receive',
    paymentMethod: 'Cash',
    account: out ? cash : own,
    paymentAccount: out ? own : cash,
    amount: g.fyo.pesa(amount),
  });
  if (of)
    await doc.append('for', {
      referenceType: of.schemaName,
      referenceName: of.name,
      amount: g.fyo.pesa(amount),
    });
  await doc.sync();
  await doc.submit();
  return doc;
}

async function tie(g: Goods, note: Doc, refund: Doc, date: string) {
  const sales = note.schemaName === 'SalesInvoice';
  const line = { account: note.account as string, party: note.party as string };
  const amount = refund.amount as Any;
  const doc = g.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: day(date),
  });
  await doc.append('accounts', {
    ...line,
    [sales ? 'credit' : 'debit']: amount,
  });
  await doc.append('accounts', {
    ...line,
    [sales ? 'debit' : 'credit']: amount,
    referenceType: note.schemaName,
    referenceName: note.name,
  });
  await doc.append('links', {
    linkedType: 'Payment',
    linkedName: refund.name,
  });
  await doc.sync();
  await doc.submit();
  return doc;
}

async function books(method: typeof METHODS[number], tied: boolean) {
  const g = await goods(method, 'household');
  const item = await g.item();
  const docs: Doc[] = [];
  const add = async <T extends Doc>(made: Promise<T>) => {
    const doc = await made;
    docs.push(doc);
    return doc;
  };

  const receipt = await add(
    g.receive([{ item, quantity: 10, rate: 100000 }], '2026-12-01')
  );
  const bill = await add(g.billOf(receipt, '2026-12-05', { [item]: {} }));
  await add(money(g, true, 'NCC', 1100000, '2026-12-06', bill));
  const sale = await add(g.ship(item, '2026-12-08', 4));
  const drafted = await draftInvoiceFromStockTransfer(g.fyo, {
    transferType: 'Shipment',
    transfer: sale.name!,
    date: '2026-12-08',
  });
  const invoice = (await g.fyo.doc.getDoc(
    'SalesInvoice',
    drafted.name
  )) as Invoice;
  await invoice.submit();
  docs.push(invoice);
  await add(money(g, false, 'KH', 600000, '2026-12-09', invoice));

  // Two units go back to the supplier, one comes back from the customer.
  const debit = await add(
    g.noteOf((await fresh(g, bill)) as Invoice, '2026-12-10', { [item]: 2 })
  );
  await add(g.sendBack(receipt, item, '2026-12-11', 2));
  const credit = await add(
    g.noteOf((await fresh(g, invoice)) as Invoice, '2026-12-12', { [item]: 1 })
  );
  await add(
    g.post(
      'Shipment',
      { party: 'KH', date: day('2026-12-12'), returnAgainst: sale.name },
      [{ item, location: g.location, quantity: -1, rate: 150000 }]
    )
  );
  const owed = [await owes(g, debit), await owes(g, credit)];

  const ties: Doc[] = [];
  for (const [note, amount] of [
    [debit, 220000],
    [credit, 150000],
  ] as [Doc, number][]) {
    const refund = await add(
      money(
        g,
        note === credit,
        note === credit ? 'KH' : 'NCC',
        amount,
        '2026-12-14',
        tied ? null : note
      )
    );
    if (tied) ties.push(await add(tie(g, note, refund, '2026-12-15')));
  }
  const left = async () => [await owes(g, debit), await owes(g, credit)];
  return { g, item, docs, owed, left, ties };
}

for (const method of METHODS)
  test(`${method}: goods back both ways, their refunds tied`, async (t) => {
    const named = await books(method, false);
    const tied = await books(method, true);
    const right: Record<string, number> = {
      '1111': -430000,
      '1561': 550000,
      '632': 330000,
    };
    for (const [how, b] of [
      ['named', named],
      ['tied', tied],
    ] as const) {
      t.deepEqual(b.owed, [-220000, -150000], `${how}: both notes owe back`);
      t.deepEqual(await b.left(), [0, 0], `${how}: and nothing after`);
      const gl = await b.g.gl(...b.docs);
      t.deepEqual(
        Object.fromEntries(Object.keys(right).map((k) => [k, gl[k]])),
        right,
        `${how}: the money, 5 units left at 110,000 and 3 sold`
      );
      t.deepEqual(
        [gl['131'], gl['331'], gl['3389']],
        [undefined, undefined, undefined],
        `${how}: nobody owes, no goods wait for a bill`
      );
      await b.g.ties(t, how);
    }
    t.deepEqual(
      await tied.g.gl(...tied.docs),
      await named.g.gl(...named.docs),
      'every account the same'
    );

    for (const doc of tied.ties) await (await fresh(tied.g, doc)).cancel();
    t.deepEqual(await tied.left(), [-220000, -150000], 'untied: owed again');
    t.equal(await tied.g.worth(tied.item), 550000, 'and the goods as before');
    const costs = [];
    for (const b of [named, tied]) {
      const sold = await b.g.ship(b.item, '2026-12-20', 1);
      costs.push((await b.g.gl(sold))['632']);
      await b.g.ties(t, 'after another sale');
    }
    t.deepEqual(costs, [110000, 110000], 'the next sale costs the same');
  });

test('close', closeAll);
