/**
 * Issue 408, words: an approval given with a named approver's sign-in lapses
 * when the owner's key is replaced. Pacioli recorded the replacement, so the
 * lapse names it; otherwise nobody can tell why, and it says that. And the
 * list of till sessions says which approved one has to be asked for again, by
 * the rule with which it is asked. Synthetic.
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { makeCashier } from '../../server/cashiers';
import { revokeCredential } from '../../server/credentials';
import { postUiBatch } from '../approverPost';
import { noteApproverKey } from '../approverKeyLog';
import { describeBatch, getBatch } from '../batches';
import { listTillSessionsTool } from '../tools/till';
import { closeSession, openSession, recordSale } from '../till/tillWrites';
import { tillSessionsView, tillsView } from '../till/tillViews';
import { Company, TOKEN, refusal, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const NEW = `${TOKEN}-new`;
const CANT = /Whether that sign-in was changed can't be told/;
const NAMED =
  /Pacioli recorded on (\S+) that the approver key was replaced, and no sign-in from before that counts any more\. If the owner knows Lan, they make them a new sign-in/;
const row = ({ knex }: Company, id: string) =>
  knex('ApproverCredential').where({ name: id });
const use = (key: string) => {
  process.env.PACIOLI_APPROVER_TOKEN = key;
};

withCompany('408: the lapse names the recorded key change', async (t, c) => {
  const { fyo, knex, lan } = c;
  const lapsedOf = async (id: string) => (await c.view(id)).lapsed as Any;
  await noteApproverKey(fyo, TOKEN);
  const names = [
    await c.sale(100),
    await c.sale(200),
    await c.sale(300),
    await c.sale(400),
  ];
  const one = await c.ask(names[0]);
  await c.decide(one, lan);
  const tried = await c.ask(names[1]);
  await c.decide(tried, lan);
  const batch = (await c.askAll(names[2])).id as string;
  await c.decideAll(batch, lan);
  const other = await c.ask(names[3]);
  await c.decide(other, lan);
  t.equal(await lapsedOf(one), null, 'it can post');

  use(NEW);
  t.match((await lapsedOf(one)).message, CANT, 'nothing recorded yet');
  t.notOk('keyReplacedAt' in (await lapsedOf(one)));
  // The lapse is written down here, before Pacioli recorded the change.
  t.match((await refusal(() => c.post(names[1]))).message, CANT);
  t.ok(await noteApproverKey(fyo, NEW), 'recorded, as at a start');
  const [act] = await knex('ApproverAction').where({
    action: 'approver_key_replaced',
  });
  const at = new Date(act.created).toISOString();

  for (const id of [one, tried]) {
    const lapsed = await lapsedOf(id);
    t.equal(lapsed.code, 'APPROVER_SIGN_IN_UNVERIFIED', 'the same lapse');
    t.equal(lapsed.keyReplacedAt, at, 'with when');
    t.equal(NAMED.exec(lapsed.message)?.[1], at, lapsed.message);
    t.doesNotMatch(lapsed.message, CANT);
  }
  const all = (await describeBatch(fyo, (await getBatch(fyo, batch))!)) as Any;
  t.equal(all.effectiveStatus, 'lapsed');
  t.equal(all.lapsed.keyReplacedAt, at, 'a batch too');
  // What the key's replacement doesn't explain isn't put down to it.
  const [good] = await row(c, lan);
  for (const [what, change] of [
    ['no signature', { signature: null }],
    ['no key named', { keyId: null }],
    ['a key that nobody replaced', { keyId: 'another' }],
  ] as [string, Any][]) {
    await row(c, lan).update(change);
    t.match((await lapsedOf(one)).message, CANT, what);
    await row(c, lan).update(good);
  }
  // The old key is in use again: it is its own row that was changed.
  use(TOKEN);
  await row(c, lan).update({ fullName: 'Somebody' });
  t.match((await lapsedOf(one)).message, CANT, "today's key, a changed row");
  await row(c, lan).update(good);
  t.equal(await lapsedOf(one), null, 'put right again: it can post');
  use(NEW);
  for (const run of [
    () => c.post(names[0]),
    () => c.post(names[1]),
    () => c.tool('submit_batch', { batchId: batch }),
  ]) {
    const e = await refusal(run);
    t.equal(e.code, 'APPROVAL_REQUIRED', 'it still posts nothing');
    t.match(e.message, NAMED, 'and the refusal names it');
  }
  await revokeCredential(fyo, lan, c.who);
  const revoked = await lapsedOf(other);
  t.equal(revoked.code, 'APPROVER_REVOKED', 'revoked: that is what it says');
  t.notOk('keyReplacedAt' in revoked);
  use(TOKEN);
});

withCompany('408: the list of till sessions', async (t, c) => {
  const { fyo, lan } = c;
  const service = await fyo.doc.getDoc('Item', 'Service');
  await service.setAndSync('rate', fyo.pesa(100));
  const [{ name: location }] = (await fyo.db.getAllRaw('Location', {
    fields: ['name'],
  })) as { name: string }[];
  await c.tool('set_till_settings', {
    till: 'Main till',
    customer: 'Buyer',
    location,
  });
  let seq = 0;
  const key = () => ({ idempotencyKey: `till-words-408-${++seq}-abcdefgh` });
  const sold = async (cash: number, by: string) => {
    const { session } = (await openSession(fyo, {
      ...key(),
      till: 'Main till',
      openedBy: 'Dee',
      openingCount: [{ denomination: '100', count: cash }],
    })) as Any;
    const id = String(session.name ?? session.id ?? session);
    await recordSale(fyo, id, {
      ...key(),
      draftedBy: 'Dee',
      customer: 'Buyer',
      lines: [{ item: 'Service', quantity: 2 }],
      payments: [{ method: 'Cash', amount: '200' }],
    });
    const close = async () =>
      (
        (await closeSession(fyo, id, {
          ...key(),
          closingCount: [{ denomination: '100', count: cash + 2 }],
          cashOut: null,
          closedBy: 'Dee',
          expectedDifference: '0',
        })) as Any
      ).batch.id as string;
    const batch = await close();
    await c.decideAll(batch, by);
    return { id, batch, close };
  };
  const list = async (query = {}) =>
    Object.fromEntries(
      (await tillSessionsView(fyo, query)).sessions.map((s: Any) => [
        s.name,
        [s.status, s.needsRequest ?? false],
      ])
    );
  const waits = async (forApprover = true) =>
    (await tillsView(fyo, forApprover)).tills[0].waitingSession;
  await noteApproverKey(fyo, TOKEN);
  const lans = await sold(1, lan);
  t.notOk('needsRequest' in (await waits())!, 'the till: it can post');
  t.deepEqual(await list(), { [lans.id]: ['approved', false] }, 'it can post');
  t.equal(
    (await refusal(lans.close)).details.reason,
    'TILL_BATCH_APPROVED',
    'and is not asked for again'
  );
  // Its approver's sign-in and the owner's own approval, each with the old key.
  use(NEW);
  await noteApproverKey(fyo, NEW);
  t.deepEqual(await list(), { [lans.id]: ['approved', true] }, 'lapsed');
  t.equal((await waits())?.needsRequest, true, 'the till says so as well');
  t.deepEqual(
    await waits(false),
    { name: lans.id, status: 'approved' },
    'a cashier’s: as their own list'
  );
  const mine = await lans.close();
  t.deepEqual(
    await list(),
    { [lans.id]: ['closingRequested', false] },
    'asked for again: it waits'
  );
  // While it waits, the till leads to the request, also when a sale changed.
  const [asSold] = await c.knex('SalesInvoiceItem');
  await c.knex('SalesInvoiceItem').update({ rate: '99.00000000000' });
  t.deepEqual(
    await waits(),
    { name: lans.id, status: 'closingRequested', batch: mine },
    'the till: not to be asked for again from here'
  );
  await c.knex('SalesInvoiceItem').update({ rate: asSold.rate });
  use(TOKEN);
  await c.decideAll(mine);
  t.deepEqual(await list(), { [lans.id]: ['approved', false] });
  // Its drafts are compared as well, and what can't be read stops nothing.
  const { knex } = c;
  const item = () => knex('AgentApprovalBatchItem').where({ batch: mine });
  const [first] = await item().orderBy('position');
  const lines = () => knex('SalesInvoiceItem');
  const [line] = await lines();
  await lines().update({ rate: '99.00000000000' });
  t.deepEqual(await list(), { [lans.id]: ['approved', true] }, 'a change');
  await lines().update({ rate: line.rate });
  await item().where({ name: first.name }).update({ referenceType: 'Nothing' });
  t.deepEqual(await list(), { [lans.id]: ['approved', false] }, 'unreadable');
  await item()
    .where({ name: first.name })
    .update({ referenceType: first.referenceType });
  t.deepEqual(await list(), { [lans.id]: ['approved', false] }, 'as it was');
  await knex.raw('PRAGMA foreign_keys = OFF');
  const till = () => knex('TillSession').where({ name: lans.id });
  await till().update({ batch: 'APB-0999' });
  t.deepEqual(await list(), { [lans.id]: ['approved', true] }, 'no batch');
  await till().update({ batch: mine });
  await knex.raw('PRAGMA foreign_keys = ON');
  use(NEW);
  t.deepEqual(
    await list(),
    { [lans.id]: ['approved', true] },
    "the owner's approval, with the key replaced since"
  );
  const read = (await listTillSessionsTool.run({ fyo } as Any, {})) as Any;
  t.equal(read.sessions[0].needsRequest, true, 'the agent as well');
  t.match(listTillSessionsTool.description, /needsRequest: true/);
  // A cashier's own list says what their session's page says to them.
  const { cashier } = await makeCashier(fyo, 'Fay (synthetic)', c.who);
  await till().update({ cashierLogin: cashier.id });
  t.deepEqual(await list({ cashierLogin: cashier.id }), {
    [lans.id]: ['approved', false],
  });
  await till().update({ cashierLogin: null });
  use(TOKEN);
  await postUiBatch(fyo, mine, 'Dee');
  t.deepEqual(await list(), { [lans.id]: ['posted', false] }, 'posted');
});
