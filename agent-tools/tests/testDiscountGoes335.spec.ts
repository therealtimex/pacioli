/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 335: a supplier's bill with a discount before tax can't be made again
 * as it was, where that discount can't be entered yet: on a line, and outside
 * Vietnam on the whole bill (issue 253). The agent is told at the request, in
 * get_approval and in a refusal, the owner on the approval; nothing is refused
 * for it. The bills here are made with the core. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import {
  hasDiscountBeforeTax,
  losesDiscount,
} from 'models/inventory/billDiscount';
import { LaterDocumentsError } from 'models/inventory/stockWorth';
import { ModelNameEnum } from 'models/types';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { decideApproval, documentHash } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { Goods, goods, METHODS } from './vatGoods287';

const PI = 'PurchaseInvoice';
const words = (bill: string) =>
  `${bill} has a discount before tax. Pacioli can't enter that discount again yet, so this bill can't be made again as it was, only at the price after the discount. Ask the Human whether their accountant agrees before you go on. If every later document can be made again, cancel its goods receipt too, if it has one, and record it at that price. If a later sale has to stay, leave the receipt, and the accountant puts the stock right.`;
const AS_IT_SHOULD = 'make it again as it should be';
const fresh = async (g: Goods, schemaName: string, name: string) =>
  (await g.fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  })) as Any;
/** Ten received, and their bill, with `line` on its one line. */
async function billed(g: Goods, line: Any, tax: string | null = null) {
  const item = await g.item();
  const receipt = await g.receive(
    [{ item, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  const bill = await g.billOf(receipt, '2026-12-08', {
    [item]: { tax, ...line },
  });
  return { item, receipt, bill };
}
const ask = async (g: Goods, name: string) => {
  const out = await g.write('request_approval', {
    schemaName: PI,
    name,
    action: 'cancel',
  });
  return out.approval;
};
const page = async (g: Goods, id: string) =>
  (
    (await handleApprovalsRequest(
      {
        method: 'GET',
        id,
        headers: { authorization: `Bearer ${TOKEN}` },
        query: { items: '1', snapshots: '1' },
      } as Any,
      { getFyo: () => g.fyo }
    )) as Any
  ).payload.approval;
const refusal = async (doc: Doc) => {
  try {
    await doc.cancel();
  } catch (e) {
    if (e instanceof LaterDocumentsError) return e;
    throw e;
  }
  return null;
};

test('told at the request, in get_approval and on the page; not signed', async (t) => {
  const g = await goods('FIFO');
  const { bill } = await billed(g, { itemDiscountPercent: 10 });
  const name = bill.name!;
  const hash = documentHash(await fresh(g, PI, name));
  const asked = await ask(g, name);
  const said = { bill: name, note: words(name) };
  t.deepEqual(asked.discountGoes, said, 'the request');
  const read = () => g.read('get_approval', { id: asked.id });
  t.deepEqual((await read()).discountGoes, said, 'get_approval');
  const shown = await page(g, asked.id);
  t.deepEqual(shown.discountGoes, said, 'the page');
  t.notOk(JSON.stringify(shown.snapshot).includes('discountGoes'));
  t.equal(documentHash(await fresh(g, PI, name)), hash, 'nothing changed');

  // Told, not refused: it is approved and cancelled as any other.
  const decided = (await handleApprovalsRequest(
    {
      method: 'POST',
      id: asked.id,
      action: 'decide',
      query: {},
      headers: { authorization: `Bearer ${TOKEN}` },
      body: {
        decision: 'approve',
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'ok',
      },
    } as Any,
    { getFyo: () => g.fyo }
  )) as Any;
  t.equal(decided.payload.approval.status, 'approved');
  t.deepEqual(decided.payload.approval.discountGoes, said, 'its answer');
  t.deepEqual((await read()).discountGoes, said, 'approved, not cancelled yet');
  await (await fresh(g, PI, name)).cancel();
  t.ok((await fresh(g, PI, name)).cancelled, 'cancelled');
  t.notOk((await read()).discountGoes, 'nothing once it is cancelled');
});

test('nothing on a request that was rejected', async (t) => {
  const g = await goods('FIFO');
  const { bill } = await billed(g, { itemDiscountPercent: 10 });
  const asked = await ask(g, bill.name!);
  await decideApproval(
    g.fyo,
    asked.id,
    {
      decision: 'reject',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'no',
    },
    TOKEN
  );
  t.notOk((await g.read('get_approval', { id: asked.id })).discountGoes);
});

test('which bills: a discount before tax, on a line or on the whole bill', async (t) => {
  const g = await goods('FIFO');
  const { bill: plain } = await billed(g, {});
  t.notOk((await ask(g, plain.name!)).discountGoes, 'no discount: nothing');
  const { bill: amount } = await billed(g, {
    setItemDiscountAmount: true,
    itemDiscountAmount: g.fyo.pesa(5000),
  });
  t.ok((await ask(g, amount.name!)).discountGoes, 'an amount on a line');

  const make = async (head: Any, line: Any = {}) => {
    const doc = g.fyo.doc.getNewDoc(PI, {
      party: 'NCC',
      date: new Date('2026-12-08T00:00:00'),
      account: g.acc('331'),
    });
    await doc.append('items', {
      item: 'Dịch vụ',
      quantity: 1,
      rate: g.fyo.pesa(1000000),
      account: g.acc('6422'),
      ...line,
    });
    await doc.setMultiple(head);
    await doc.sync();
    t.notOk(hasDiscountBeforeTax(doc), 'a draft: nothing');
    await doc.submit();
    return doc;
  };
  // A service has no receipt: the words say "if it has one".
  const whole = await make({ discountPercent: 10 });
  t.notOk(
    (await ask(g, whole.name!)).discountGoes,
    'on the whole bill: the tools enter it again in Vietnam (issue 253)'
  );
  const lineToo = await make(
    { discountPercent: 10 },
    { itemDiscountPercent: 5 }
  );
  t.equal(
    (await ask(g, lineToo.name!)).discountGoes?.note,
    words(lineToo.name!),
    'on the whole bill and on a line'
  );
  const after = await make({ discountPercent: 10, discountAfterTax: true });
  t.ok((await fresh(g, PI, after.name!)).discountAfterTax);
  t.notOk((await ask(g, after.name!)).discountGoes, 'after tax: not meant');
  // Read from the bill, not from the setting of today.
  await (g.fyo.singles.AccountingSettings as Doc).setAndSync(
    'enableDiscounting',
    false
  );
  t.ok((await ask(g, amount.name!)).discountGoes, 'discounts switched off');
});

test('nothing for its debit note, or for another document', async (t) => {
  const g = await goods('FIFO');
  const { item, bill } = await billed(g, { itemDiscountPercent: 10 });
  const note = await g.noteOf(bill, '2026-12-09', { [item]: 2 });
  t.notOk((await ask(g, note.name!)).discountGoes, 'the debit note');
  const sale = await g.ship(item, '2026-12-10', 1);
  const asked = await g.write('request_approval', {
    schemaName: 'Shipment',
    name: sale.name!,
    action: 'cancel',
  });
  t.notOk(asked.approval.discountGoes, 'a shipment');
});

for (const m of METHODS)
  test(`${m}: in the refusal, in place of "${AS_IT_SHOULD}"`, async (t) => {
    // The goods were used after the bill put its part on them.
    for (const [line, tax] of [
      [{ itemDiscountPercent: 10 }, null],
      [{}, 'VAT-10-IN'],
    ] as const) {
      const g = await goods(m);
      const { item, bill } = await billed(g, line, tax);
      const used = await g.issue(item, '2026-12-10', 4);
      const e = await refusal(await fresh(g, PI, bill.name!));
      t.deepEqual(
        e?.cancelFirst.map((d) => d.referenceName),
        [used.name],
        `${JSON.stringify(line)}: refused, with its step`
      );
      const discounted = !tax;
      t.equal(e!.message.includes(words(bill.name!)), discounted);
      t.equal(e!.message.includes(AS_IT_SHOULD), !discounted, e!.message);
      t.notOk(/ {2}|\.\./.test(e!.message), 'no double space or full stop');
    }
  });

test('a bill to cancel first for another document is named too', async (t) => {
  const g = await goods('FIFO');
  const item = await g.item();
  const r = await g.receive(
    [{ item, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  const used = await g.issue(item, '2026-12-02', 4);
  const bill = await g.billOf(r, '2026-12-08', {
    [item]: { tax: null, itemDiscountPercent: 10 },
  });
  const e = await refusal(await fresh(g, 'StockMovement', used.name!));
  t.deepEqual(
    [e?.reason, e?.cancelFirst.map((d) => d.referenceName)],
    ['BILL_STANDS', [bill.name]]
  );
  t.ok(e!.message.includes(words(bill.name!)), e!.message);
  t.ok(e!.message.includes(AS_IT_SHOULD), 'the document itself has none');
});

const plain = getTestFyo();
setupTestFyo(plain, __filename);
test('in every country', async (t) => {
  await plain.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Maker', role: 'Supplier' })
    .sync();
  await plain.doc
    .getNewDoc(ModelNameEnum.Item, { name: 'Paper', rate: 100, for: 'Both' })
    .sync();
  const [expense] = (await plain.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Expense', isGroup: false },
  })) as { name: string }[];
  const settings = plain.singles.AccountingSettings as Doc;
  await settings.setAndSync({
    enableDiscounting: true,
    discountAccount: expense.name,
  });
  const party = await plain.doc.getDoc(ModelNameEnum.Party, 'Maker');
  const bill = plain.doc.getNewDoc(ModelNameEnum.PurchaseInvoice, {
    party: party.name,
    account: 'Creditors',
    date: new Date(),
  });
  await bill.append('items', { item: 'Paper', quantity: 2, rate: 100 });
  await bill.set('discountPercent', 10);
  await bill.sync();
  await bill.submit();
  t.ok(hasDiscountBeforeTax(bill));
  t.ok(await losesDiscount(bill), 'outside Vietnam also on the whole bill');
  await bill.cancel();
  t.notOk(hasDiscountBeforeTax(bill), 'not once it is cancelled');
});
closeTestFyo(plain, __filename);

test('close', closeAll);
