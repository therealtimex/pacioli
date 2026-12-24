/**
 * Issue 359, part 5: a whole till session under the approval rules. Its batch
 * can't be split, so one person has to be in every rule that applies to any
 * of its documents: here one rule for the money paid back, another for a sale.
 *
 * And the ways out: an approved session that the rules no longer accept, or
 * whose decision an older Pacioli stripped of the rules' version, is asked
 * for again. Otherwise it could neither post nor be asked for.
 *
 * All names and figures are made up (shared rule 9).
 */
import type { Test } from 'tape';
import { describeBatch, getBatch } from '../batches';
import { postUiBatch } from '../approverPost';
import {
  closeSession,
  openSession,
  recordReturn,
  recordSale,
} from '../till/tillWrites';
import type { Company } from './rulesCompany359';
import { refusal, rule, told, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SALE = { schemaName: 'SalesInvoice', action: 'submit' };
const REFUND = {
  schemaName: 'Payment',
  action: 'submit',
  paymentType: 'pay',
};
let seq = 0;
const key = () => ({ idempotencyKey: `till-rules-359-${++seq}-abcdefgh` });

/**
 * A session with one sale of so many hundreds; and, with `given`, 100 of that
 * earlier sale given back. `cash`: the hundreds in the drawer before it.
 */
async function session(
  c: Company,
  hundreds: number,
  cash: number,
  given?: string
) {
  const { fyo } = c;
  const opened = (await openSession(fyo, {
    ...key(),
    till: 'Main till',
    openedBy: 'Dee',
    openingCount: [{ denomination: '100', count: cash }],
  })) as Any;
  const id = String(opened.session.name ?? opened.session.id ?? opened.session);
  const { sale } = (await recordSale(fyo, id, {
    ...key(),
    draftedBy: 'Dee',
    customer: 'Buyer',
    lines: [{ item: 'Service', quantity: hundreds }],
    payments: [{ method: 'Cash', amount: String(hundreds * 100) }],
  })) as Any;
  if (given)
    await recordReturn(fyo, id, {
      ...key(),
      draftedBy: 'Dee',
      returnAgainst: given,
      lines: [{ item: 'Service', quantity: 1 }],
      refundMethod: 'Cash',
    });
  const close = async () =>
    (
      (await closeSession(fyo, id, {
        ...key(),
        closingCount: [
          { denomination: '100', count: cash + hundreds - (given ? 1 : 0) },
        ],
        cashOut: null,
        closedBy: 'Dee',
        expectedDifference: '0',
      })) as Any
    ).batch.id as string;
  return { sale: sale.invoice as string, close };
}

const view = async (c: Company, batch: string) =>
  (await describeBatch(c.fyo, (await getBatch(c.fyo, batch))!, {
    checkCurrent: true,
  })) as Any;
const complete = async (t: Test, c: Company, batch: string) => {
  const { result } = (await postUiBatch(c.fyo, batch, 'Dee')) as Any;
  t.ok(result.complete, `posted ${JSON.stringify(result.stoppedAt ?? '')}`);
};

withCompany('359: a till session under two rules', async (t, c) => {
  await c.fyo.doc
    .getDoc('Item', 'Service')
    .then((item) => item.setAndSync('rate', c.fyo.pesa(100)));
  const [{ name: location }] = (await c.fyo.db.getAllRaw('Location', {
    fields: ['name'],
  })) as { name: string }[];
  await c.tool('set_till_settings', {
    till: 'Main till',
    customer: 'Buyer',
    location,
  });
  const before = await session(c, 4, 1);
  const plain = await before.close();
  await c.decideAll(plain);
  await complete(t, c, plain);

  const refund = (who: string) => rule([who], null, REFUND);
  const big = (who: string) => rule([who], '500', SALE);
  await c.rules(refund(c.lan), big(c.minh));
  const { close } = await session(c, 6, 5, before.sale);
  const nobody = await refusal(close);
  t.deepEqual(
    [nobody.code, nobody.details?.reason],
    ['BUSINESS_RULE_VIOLATION', 'NOBODY_CAN_APPROVE_ALL'],
    `nobody is in both lists: ${String(nobody.message)}`
  );

  await c.rules(refund(c.lan), rule([c.lan, c.minh], '500', SALE));
  const first = await close();
  t.deepEqual((await view(c, first)).whoCanApprove, [
    { id: c.lan, name: 'Lan' },
  ]);
  t.equal(await told(() => c.decideAll(first, c.minh)), 'RULE_NOT_MET');
  t.equal(
    await told(() => c.decideAll(first)),
    'RULE_NOT_MET',
    'nor the owner'
  );
  await c.decideAll(first, c.lan);
  t.equal(await told(close), 'CONFLICT TILL_BATCH_APPROVED', 'it can post');

  // The rules change before it is posted.
  await c.rules(refund(c.minh), big(c.minh));
  const refused = (await postUiBatch(c.fyo, first, 'Dee')) as Any;
  t.equal(refused.result.complete, false, 'not by Lan any more');
  t.match((await view(c, first)).rulesNotMet, /Request a new approval/);
  const second = await close();
  t.notEqual(second, first, 'so the session is asked for again');
  await c.decideAll(second, c.minh);

  // An older Pacioli drops the columns.
  await c
    .knex('AgentApprovalBatch')
    .update({ rulesVersion: null, rulesHash: null });
  t.equal((await view(c, second)).effectiveStatus, 'unverifiable');
  const e = await refusal(() => postUiBatch(c.fyo, second, 'Dee'));
  t.equal(e.code, 'APPROVAL_INVALID');
  t.match(e.message, /requests till session .* batch again/);
  const third = await close();
  t.notEqual(third, second);
  await c.decideAll(third, c.minh);
  await complete(t, c, third);
  t.equal((await view(c, third)).effectiveStatus, 'posted');
});
