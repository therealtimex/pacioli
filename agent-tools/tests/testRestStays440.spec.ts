/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 440: goods went back to a supplier at average cost, and goods sold
 * before that come back too. What that goods return put on the cost of goods
 * sold can stay there: the approval and Month end give an estimate.
 * Bought 10 at 100 and 10 at 120, sold 15, 5 at 120 sent back: 50.
 */
import test from 'tape';
import { approvalRead } from '../approvalRead';
import { getApproval } from '../approvals';
import { describeBatch, getBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { Any, P, S, shop } from './averageRest404';
import { closeAll } from './vatCompany287';

async function trade(method = 'MovingAverage') {
  const c = await shop(method);
  const { fyo, g } = c;
  const item = await g.item();
  await c.came([[item, 10, 100]], '2026-11-01');
  const dear = await c.came([[item, 10, 120]], '2026-11-02');
  const sell = (quantity: number, date: string) =>
    c.came([[item, quantity, 200]], date, S) as Promise<string>;
  const sale = await sell(15, '2026-11-05');
  const send = async () =>
    (await c.back(dear, [{ item, quantity: 5 }], { date: '2026-11-10' })).name;
  const back = async (quantity: number, of = sale, date = '2026-11-20') =>
    (await c.back(of, [{ item, quantity }], { date }, S)).name as string;
  const post = (schemaName: string, name: string) => c.post(schemaName, name);
  const cancel = async (schemaName: string, name: string) =>
    (await fyo.doc.getDoc(schemaName, name)).cancel();
  const monthEnd = async (toDate = '2026-11-30') =>
    (
      await invokeAgentTool(fyo, 'get_period_close_check', {
        fromDate: '2026-11-01',
        toDate,
      })
    ).result as Any;
  const said = (x: Any) => x?.restStays?.lines.map((l: Any) => l.en);
  return { ...c, item, sale, sell, send, back, post, cancel, monthEnd, said };
}
/** Its name differs by the company; the amount is 50 thousand. */
const FIFTY =
  /: the cost of goods sold may be too low\. Estimated difference: .*50[.,]000.* \(PREC-/;

test('Month end names it until the goods are sold again', async (t) => {
  const c = await trade();
  const sent = await c.send();
  await c.post(P, sent);
  t.equal((await c.monthEnd()).restStays, undefined, 'nothing came back yet');
  const first = await c.back(15);
  await c.post(S, first);
  const seen = await c.monthEnd();
  t.equal(c.said(seen).length, 1);
  t.match(c.said(seen)[0], FIFTY);
  t.equal(
    (await c.monthEnd('2026-11-15')).restStays,
    undefined,
    'not in a period that ends before it'
  );
  const again = await c.sell(15, '2026-11-22');
  t.equal((await c.monthEnd()).restStays, undefined, 'it has evened out');
  await c.post(S, await c.back(15, again, '2026-11-25'));
  t.match(c.said(await c.monthEnd())[0], FIFTY, 'and is back with them');
  t.end();
});

test('silent where nothing can stay', async (t) => {
  const before = await trade();
  await before.post(S, await before.back(15, before.sale, '2026-11-07'));
  await before.post(P, await before.send());
  t.equal((await before.monthEnd()).restStays, undefined, 'back before it');

  const undone = await trade();
  const sent = await undone.send();
  await undone.post(P, sent);
  await undone.post(S, await undone.back(5));
  await undone.cancel(P, sent);
  t.equal((await undone.monthEnd()).restStays, undefined, 'it is cancelled');

  const fifo = await trade('FIFO');
  await fifo.post(P, await fifo.send());
  await fifo.post(S, await fifo.back(15));
  t.equal((await fifo.monthEnd()).restStays, undefined, 'first in, first out');
  t.end();
});

test('a sale cancelled: before it, and at Month end', async (t) => {
  const c = await trade();
  await c.post(P, await c.send());
  const { approval } = await c.g.write('request_approval', {
    schemaName: S,
    name: c.sale,
    action: 'cancel',
  });
  t.match(c.said(approval)[0], FIFTY, 'the agent has it with the request');
  const record = (await getApproval(c.fyo, approval.id))!;
  t.match(c.said(await approvalRead(c.fyo, record))[0], FIFTY, 'the page');
  await c.cancel(S, c.sale);
  t.match(c.said(await c.monthEnd())[0], FIFTY);
  t.end();
});

test('the approval of a customer’s return, alone and in a batch', async (t) => {
  const c = await trade();
  await c.post(P, await c.send());
  const name = await c.back(5);
  const { approval } = await c.g.write('request_approval', {
    schemaName: S,
    name,
  });
  const record = (await getApproval(c.fyo, approval.id))!;
  t.match(c.said(await approvalRead(c.fyo, record))[0], FIFTY);
  await c.post(S, name);
  t.equal(
    c.said(await approvalRead(c.fyo, record)),
    undefined,
    'posted: Month end says it from now on'
  );

  const b = await trade();
  const documents = [
    { schemaName: P, name: await b.send() },
    { schemaName: S, name: await b.back(15) },
  ];
  const { batch } = await b.g.write('request_batch_approval', { documents });
  const view = (await describeBatch(b.fyo, (await getBatch(b.fyo, batch.id))!, {
    items: true,
    checkCurrent: true,
    costsNothing: true,
  })) as Any;
  t.notOk(view.items[0].restStays, 'not at the goods return');
  t.match(b.said(view.items[1])[0], FIFTY, 'the batch’s goods return counts');
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.ok(P);
  t.end();
});
