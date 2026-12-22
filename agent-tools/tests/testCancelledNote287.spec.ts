/**
 * Issue 287 (task wo1): a cancelled credit or debit note no longer blocks the
 * cancel of its invoice. With both cancelled, the VAT return, the ledger, the
 * party's balance and the stock are as if neither had been recorded, whatever
 * order the note and the stock behind it are cancelled in.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { withReturnReason } from 'tests/helpers';
import { Any, closeAll } from './vatCompany287';
import { day, Goods, goods, VAT } from './vatGoods287';

const fresh = (g: Goods, d: Doc) => g.doc(d.schemaName, d.name!);
const cancel = async (g: Goods, d: Doc) => (await fresh(g, d)).cancel();
const blocked = async (g: Goods, d: Doc) => {
  try {
    await cancel(g, d);
    return false;
  } catch {
    return true;
  }
};
/** Everything both sides can leave behind. */
const books = async (g: Goods, item: string) => {
  const ret = await g
    .read('get_vat_return', { period: '2026-08' })
    .catch(() => null);
  const lists = await Promise.all(
    ['sales', 'purchase'].map((kind) =>
      g.read('get_vat_invoice_list', {
        kind,
        fromDate: '2026-08-01',
        toDate: '2026-08-31',
      })
    )
  );
  const parties = await Promise.all(
    ['NCC', 'KH'].map((p) => g.fyo.getValue('Party', p, 'outstandingAmount'))
  );
  return {
    form: ret?.indicators.map((i: Any) => [i.id, i.value]) ?? null,
    lists: lists.map((l) => [l.total, l.rows.length]),
    parties: parties.map((p) => Number((p as Any)?.float ?? p ?? 0)),
    ledger: await g.balances('1', '3', '5', '6', '1331', '3331', '3389', '632'),
    stock: await g.worth(item),
  };
};
const noteOf = async (g: Goods, invoice: Doc, date: string, n: number) => {
  const note = withReturnReason(
    (await ((await fresh(g, invoice)) as Invoice).getReturnDoc()) as Invoice
  );
  await note.set('date', day(date));
  for (const l of note.items as Doc[]) await l.set('quantity', -n);
  await note.sync();
  return note;
};
const sale = async (g: Goods, shipment: Doc, date: string) => {
  const s = (await ((await fresh(g, shipment)) as Any).getInvoice()) as Doc;
  await s.set('date', day(date));
  for (const l of s.items as Doc[]) await l.set('tax', 'VAT-10-OUT');
  await s.sync();
  await s.submit();
  return s;
};
const shipBack = async (g: Goods, shipment: Doc, date: string, n: number) => {
  const back = (await (
    (await fresh(g, shipment)) as Any
  ).getReturnDoc()) as Doc;
  withReturnReason(back as Invoice);
  await back.set('date', day(date));
  for (const l of back.items as Doc[]) await l.set('quantity', -n);
  await back.sync();
  await back.submit();
  return back;
};

for (const taxGroup of [2, 3])
  for (const side of ['purchase', 'sales'] as const)
    for (const order of ['the note first', 'the stock first'] as const)
      test(`group ${taxGroup}, ${side}: cancelled, ${order}`, async (t) => {
        const g = await goods('FIFO', taxGroup);
        const a = await g.item();
        const receipt = await g.receive(
          [{ item: a, quantity: 10, rate: 100000 }],
          '2026-08-01'
        );
        const moved =
          side === 'purchase' ? receipt : await g.ship(a, '2026-08-02', 6);
        const never = await books(g, a);
        const invoice =
          side === 'purchase'
            ? await g.billOf(receipt, '2026-08-03', { [a]: { tax: VAT } })
            : await sale(g, moved, '2026-08-03');
        const invoiced = await books(g, a);
        t.notDeepEqual(invoiced, never, 'the invoice shows');
        const back =
          side === 'purchase'
            ? await g.sendBack(receipt, a, '2026-08-04', 3)
            : await shipBack(g, moved, '2026-08-04', 3);

        const draft = await noteOf(g, invoice, '2026-08-05', 3);
        t.ok(await blocked(g, invoice), 'a draft note still blocks it');
        await draft.submit();
        t.ok(await blocked(g, invoice), 'so does a posted one');

        // VAT in the cost was put where the return says the goods went.
        const noteFirst = taxGroup === 2 && side === 'purchase';
        if (noteFirst) {
          t.ok(await blocked(g, back), 'the note goes before the return');
          await g.ties(t, 'nothing was cancelled');
        }
        for (const d of noteFirst || order === 'the note first'
          ? [draft, back]
          : [back, draft])
          await cancel(g, d);
        t.deepEqual(
          await books(g, a),
          invoiced,
          'with the note cancelled, the invoice as before'
        );
        await cancel(g, invoice);
        t.deepEqual(await books(g, a), never, 'as if neither was recorded');
        await g.ties(t, 'at the end');
        await cancel(g, moved);
        t.ok(
          (await fresh(g, moved)).cancelled,
          'and the stock behind it cancels too'
        );
      });

test('close', closeAll);
