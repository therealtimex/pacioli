/**
 * Issue 456: worked out in floating point, nothing can come out as 3.6e-15. The
 * money type can't read a number that is written with an exponent, so these go
 * to it as text. Synthetic (shared rule 9).
 */
import test from 'tape';
import { quantityText } from 'models/inventory/quantities';
import type { StockTransfer } from 'models/inventory/StockTransfer';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { decideApproval } from '../approvals';
import { cancelBackNote } from '../enteredAgain';
import { invokeAgentTool } from '../invoke';
import { company, METHODS } from './linePrices358';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const RECEIPT = 'PurchaseReceipt';
const TOKEN = 'made-up-token-456';
process.env.PACIOLI_APPROVER_TOKEN = TOKEN;

/** The issue's steps: `lines` are the units left, by the receipt's line. */
for (const method of METHODS)
  for (const lines of [
    [1, 3],
    [2, 2],
  ])
    test(`456 ${method}, in dollars: the last ${lines.join(
      ' and '
    )} go back`, async (t) => {
      const c = await company('United States', method);
      const { fyo } = c;
      let n = 0;
      const tool = async (name: string, input: object) =>
        (
          await invokeAgentTool(fyo, name, {
            idempotencyKey: `issue-456-${++n}`,
            ...{ agentId: 'agent-1', reason: 'test', ...input },
          })
        ).result as Any;
      const receipt = await c.receive([
        [3, 10.1],
        [3, 10.35],
      ]);
      const first = await c.send([[1, 10.1]]);
      const page = async () =>
        cancelBackNote(await fyo.doc.getDoc(RECEIPT, first.name));
      if (lines[0] === 1) {
        await (await fyo.doc.getDoc(RECEIPT, first.name)).cancel();
        await c.sell(2);
      } else {
        await c.sell(2);
        t.ok(await page(), 'the page of the cancel can be read');
        await (await fyo.doc.getDoc(RECEIPT, first.name)).cancel();
      }

      const drafted = await tool('draft_stock_return', {
        against: { schemaName: RECEIPT, name: receipt.name },
        lines: lines.map((quantity, i) => ({
          line: String((receipt.get('items') as Any[])[i].name),
          quantity,
        })),
        date: '2026-03-20',
      });
      const name = (drafted.name ?? drafted.draft?.name) as string;
      const of = { schemaName: RECEIPT, name };
      const { approval } = await tool('request_approval', of);
      const human = { approverId: 'human-1', approverKind: 'human' as const };
      const yes = { decision: 'approve' as const, reason: 'ok', ...human };
      await decideApproval(fyo, approval.id, yes, TOKEN);
      const posted = await fyo.doc.getDoc(RECEIPT, name);
      await posted.submit();
      t.ok(posted.submitted, 'drafted, approved and posted');
      const rows = (await fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['quantity', 'value'],
      })) as { quantity: number; value: string }[];
      const sum = (of: (r: typeof rows[0]) => number) =>
        Math.abs(Math.round(rows.reduce((a, r) => a + of(r), 0) * 1e6));
      const left = [sum((r) => Number(r.quantity)), sum((r) => +r.value)];
      t.deepEqual(left, [0, 0], 'no goods left, and no value');
      await c.close();
      t.end();
    });

test('one of two million units has its share of the discount', async (t) => {
  const c = await company('United States', 'FIFO');
  const { fyo } = c;
  const [{ name: discountAccount }] = await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Expense', isGroup: false },
  });
  await (
    await fyo.doc.getDoc('AccountingSettings')
  ).setAndSync({ enableDiscounting: true, discountAccount });
  await c.receive([[1, 0.1]]);
  const bill = (await c.bill([[2000000, 0.1]], false)) as Invoice;
  await bill.items![0].set('setItemDiscountAmount', true);
  await bill.items![0].set('itemDiscountAmount', fyo.pesa(0.01));
  await bill.sync();
  const back = fyo.doc.getNewDoc('PurchaseReceipt', { party: 'Sup' });
  const row = { item: 'X', location: 'Yard', quantity: 1, rate: 0.1 };
  await back.append('items', row);
  const its = await (back as StockTransfer).discountAsPosted(bill);
  t.equal(its.round(2), '0.01', '20,000 on 2,000,000 units');
  await c.close();
  t.end();
});

test('as text a number is worth the same', async (t) => {
  const { fyo, close } = await company('United States', 'FIFO');
  const whole = fyo.pesa(123456789.01);
  for (const n of [
    0,
    1,
    0.1 + 0.2,
    1 / 3,
    1 - 0.9,
    2 / 3e5,
    -10.35,
    1e12 / 7,
  ]) {
    t.equal(fyo.pesa(quantityText(n)).store, fyo.pesa(n).store, String(n));
    const share = whole.mul(quantityText(n));
    t.equal(share.store, whole.mul(n).store, `a share of ${n}`);
  }
  t.ok(fyo.pesa(quantityText(10.35 * 2 - 20.7 + 3.6e-15)).isZero(), 'nothing');
  t.throws(() => fyo.pesa(3.6e-15), 'which a number as such could not say');
  await close();
  t.end();
});
