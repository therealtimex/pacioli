/**
 * Issue 327: a till never looked at a coupon's limit, so a coupon with no
 * use left was sold with again, and the session couldn't be approved. Here
 * through the till's own routes: what counts as a use (posted invoices, and
 * every sale that waits at a till), what the till answers before payment,
 * the agent's drafts, and the way out of a session that is stuck. A made-up
 * Vietnamese company with two tills.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { couponUsesOf } from 'models/couponUses';
import test from 'tape';
import { aYearFromToday, getTestFyo, testToday } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { couponsShortOf } from '../till/couponUses';
import { handleTillRequest } from '../till/tillHttp';
import { handleViewRequest } from '../viewHttp';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-coupon-limit-327';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const CUSTOMER = 'Khách Mã';
const ITEM = 'Bánh Mã';
const OTHER = 'Trà Mã';
const FULL = 100000;
const LESS = 90000;
let seq = 0;

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: new Date().getFullYear() });

const key = () => `coupon-limit-327-${++seq}-abcdefgh`;
const tool = async (name: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, name, input)).result as Any;
const write = (name: string, input: Record<string, unknown>) =>
  tool(name, {
    idempotencyKey: key(),
    agentId: 'till-agent',
    reason: 'coupon limit test',
    ...input,
  });
async function refused(fn: () => Promise<unknown>): Promise<Any> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  return null;
}
const till = (parts: string[], body: Record<string, unknown>) =>
  handleTillRequest(
    { method: 'POST', parts, body, headers: auth },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
const approvals = (
  id: string,
  action: 'decide' | 'post',
  body: Record<string, unknown>
) =>
  handleApprovalsRequest(
    { method: 'POST', id, action, body, headers: auth },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

/* The tills, their drawers and the coupons. */

const drawer: Record<string, number> = { 'Front Till': 0, 'Back Till': 0 };
const tillOf: Record<string, string> = {};
const counted = (amount: number) =>
  amount ? [{ denomination: '10000', count: amount / 10000 }] : [];

async function open(name = 'Front Till') {
  const out = await till([], {
    idempotencyKey: key(),
    openedBy: 'Mai',
    openingCount: counted(drawer[name]),
    till: name,
  });
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  const session = out.payload.session.name as string;
  tillOf[session] = name;
  return session;
}

const cart = (code: string | null) => ({
  customer: CUSTOMER,
  lines: [{ item: ITEM, quantity: 1 }],
  ...(code ? { coupon: code } : {}),
});
const price = async (session: string, code: string) => {
  const out = await till([session, 'price'], cart(code));
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  return out.payload.priced;
};
/** Sends a sale at a price; `paid` goes in the drawer when it is taken. */
async function send(session: string, code: string | null, paid: number) {
  const out = await till([session, 'sales'], {
    ...cart(code),
    idempotencyKey: key(),
    draftedBy: 'Mai',
    payments: [{ method: 'Cash', amount: String(paid) }],
    expectedGrandTotal: String(paid),
  });
  if (out.status === 200) drawer[tillOf[session]] += paid;
  return out;
}
async function sell(session: string, code: string | null, paid = LESS) {
  const out = await send(session, code, paid);
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  return out.payload.sale.invoice as string;
}

async function coupon(code: string, maximumUse: number) {
  await write('create_coupon_code', {
    code,
    name: code,
    pricingRule: rule,
    validFrom: '2026-01-01',
    validTo: aYearFromToday(),
    maximumUse,
  });
}
const limit = (code: string, maximumUse: number) =>
  write('update_coupon_code', { code, maximumUse });
const usedOf = async (code: string) =>
  Number(await fyo.getValue('CouponCode', code, 'used'));
let rule = '';

async function close(session: string) {
  const out = await till([session, 'close'], {
    idempotencyKey: key(),
    closingCount: counted(drawer[tillOf[session]]),
    closedBy: 'Mai',
  });
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  return out.payload.batch.id as string;
}
const decide = (batch: string, decision: 'approve' | 'reject' = 'approve') =>
  approvals(batch, 'decide', {
    decision,
    approverId: 'Mai',
    approverKind: 'human',
    reason: 'counted',
  });
const post = async (batch: string) =>
  (await approvals(batch, 'post', { postedBy: 'Mai' })).payload.result as Any;
const batchOf = async (id: string) =>
  (await tool('get_batch_approval', { id, checkCurrent: true })) as Any;
const sessionOf = async (name: string) =>
  (
    (await handleViewRequest(
      {
        method: 'GET',
        route: 'till-session' as Any,
        params: { name },
        query: {},
        headers: auth,
      },
      { getFyo: () => fyo }
    )) as Any
  ).payload.session;
/** Closed, approved and posted, its drawer tied. */
async function finish(session: string) {
  const batch = await close(session);
  const d = await decide(batch);
  if (d.status !== 200) throw new Error(JSON.stringify(d.payload));
  return ended(session, await post(batch));
}
async function ended(session: string, out: Any) {
  const s = await sessionOf(session);
  return [out?.complete, s.status, s.tie?.ties];
}
const DONE = [true, 'posted', true];

/* The agent's own sale with a coupon. */

const draft = (code: string) =>
  write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date: testToday(),
    items: [{ item: ITEM, quantity: 1, rate: String(FULL), tax: null }],
    coupons: [code],
  });
const nameOf = (out: Any): string => out.name ?? out.invoice?.name;
async function agentPosts(
  name: string,
  action: 'submit' | 'cancel' = 'submit'
) {
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name,
    action,
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  await write(action === 'submit' ? 'submit_document' : 'cancel_document', {
    schemaName: 'SalesInvoice',
    name,
  });
}

const env = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};

test('327: setup: two tills, an item at 100,000, 90,000 with a coupon', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const name of [ITEM, OTHER])
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(FULL),
        for: 'Both',
        itemType: 'Service',
        trackItem: false,
        incomeAccount: accountName('5111'),
      })
      .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  await fyo.doc.getNewDoc('Location', { name: 'Quầy chính' }).sync();
  for (const name of Object.keys(drawer))
    await fyo.doc
      .getNewDoc('POSProfile', { name, inventory: 'Quầy chính' })
      .sync();
  await write('update_accounting_settings', {
    enablePricingRule: true,
    enableCouponCode: true,
  });
  rule = (
    await write('create_pricing_rule', {
      title: 'Bánh Mã at 90,000 with a coupon',
      items: [{ item: ITEM }],
      discount: { kind: 'rate', value: String(LESS) },
      couponOnly: true,
    })
  ).name;
  t.ok(rule, 'a rule for coupons only');
});

test('327: used up by a posted sale: the next session doesn’t apply it', async (t) => {
  await coupon('ONCE', 1);
  const one = await open();
  t.equal((await price(one, 'ONCE')).coupon.applied, true, 'its first use');
  const first = await send(one, 'ONCE', LESS);
  t.deepEqual(
    [first.status, first.payload.sale?.coupon],
    [200, undefined],
    'sold with it: nothing to say'
  );
  t.deepEqual(await finish(one), DONE, 'sold, approved and posted');
  t.equal(await usedOf('ONCE'), 1, 'one use of one');

  const two = await open();
  const p = await price(two, 'ONCE');
  t.deepEqual(
    [p.grandTotal, p.coupon],
    [
      '100000.00',
      {
        code: 'ONCE',
        applied: false,
        message: 'it allows 1 use; 1 has been used. The price is without it.',
        limit: { limit: 1, used: 1, held: 0 },
      },
    ],
    'priced without it, and why, before the customer pays'
  );
  const old = await send(two, 'ONCE', LESS);
  t.deepEqual(
    [old.status, old.payload.code],
    [409, 'PRICE_CHANGED'],
    'sent with the coupon’s price: refused, nothing recorded'
  );
  t.ok(
    old.payload.error.endsWith(
      'Nothing was recorded. Coupon ONCE was not applied: it allows 1 use; 1 has been used. The price is without it.'
    ),
    `and says why: ${old.payload.error}`
  );
  const full = await send(two, 'ONCE', FULL);
  t.deepEqual(
    full.payload.sale?.coupon,
    { code: 'ONCE', applied: false, limit: { limit: 1, used: 1, held: 0 } },
    'sent at the full price: recorded, and the answer says it was not applied'
  );
  const sale = full.payload.sale.invoice as string;
  const doc = (await fyo.doc.getDoc('SalesInvoice', sale)) as Any;
  t.deepEqual(
    [doc.grandTotal.float, (doc.coupons ?? []).length],
    [FULL, 0],
    'sold at the full price, with no coupon on it'
  );
  t.deepEqual(await finish(two), DONE, 'and this session posts too');
  t.equal(await usedOf('ONCE'), 1, 'still one use');
});

test('327: a waiting sale holds a use, in the same session and at another till', async (t) => {
  await coupon('THRICE', 3);
  const front = await open();
  const back = await open('Back Till');
  await sell(front, 'THRICE');
  t.deepEqual(await finish(front), DONE, 'one posted');
  const again = await open();
  await sell(again, 'THRICE');
  t.equal(
    (await price(again, 'THRICE')).coupon.applied,
    true,
    'one posted and one waiting of three: the third is free'
  );
  const gone = await sell(back, 'THRICE');
  for (const [where, s] of [
    ['the same till', again],
    ['the other till', back],
  ] as const) {
    const p = await price(s, 'THRICE');
    t.deepEqual(
      [p.grandTotal, p.coupon.applied, p.coupon.limit, p.coupon.message],
      [
        '100000.00',
        false,
        { limit: 3, used: 1, held: 2 },
        'it allows 3 uses; 1 has been used, and 2 are held by sales waiting at a till. The price is without it.',
      ],
      `three of three: not applied at ${where}`
    );
  }
  const d = await till([back, 'sales', gone, 'discard'], {
    idempotencyKey: key(),
    discardedBy: 'Mai',
    reason: 'rung up by mistake',
  });
  drawer['Back Till'] -= LESS;
  t.equal(d.status, 200, 'the other till’s sale is discarded');
  t.equal(
    (await price(again, 'THRICE')).coupon.applied,
    true,
    'and its use is free again'
  );
  await sell(again, 'THRICE');
  t.deepEqual(
    await finish(again),
    DONE,
    'a session with the last two uses posts in one go'
  );
  t.equal(await usedOf('THRICE'), 3, 'three uses of three');
  await sell(back, null, FULL);
  t.deepEqual(await finish(back), DONE, 'the other till posts');
});

test('327: no limit; a limit raised between two sales; two sales at one moment', async (t) => {
  await coupon('ALWAYS', 0);
  await coupon('RAISED', 1);
  await coupon('RACE', 1);
  const front = await open();
  const back = await open('Back Till');
  await sell(front, 'ALWAYS');
  await sell(front, 'ALWAYS');
  t.equal(
    (await price(front, 'ALWAYS')).coupon.applied,
    true,
    'a limit of 0 is none'
  );
  t.deepEqual(
    await couponUsesOf(fyo, 'ALWAYS'),
    { code: 'ALWAYS', limit: 0, used: 0, waiting: [] },
    'and nobody waits for a use of it'
  );
  await sell(front, 'RAISED');
  t.equal((await price(front, 'RAISED')).coupon.applied, false, 'one of one');
  await limit('RAISED', 2);
  await sell(front, 'RAISED');
  t.pass('raised to 2: sold again');
  const both = await Promise.all([
    send(front, 'RACE', LESS),
    send(back, 'RACE', LESS),
  ]);
  t.deepEqual(
    both.map((r) => r.status).sort(),
    [200, 409],
    'two tills at one moment, one use: one sale is taken'
  );
  if (both[1].status !== 200) await sell(back, null, FULL);
  // Priced at both with one use left, then sold at both: as the page sends
  // it, and as a caller that names no total.
  await coupon('SHOWN', 1);
  t.deepEqual(
    [
      (await price(front, 'SHOWN')).coupon.applied,
      (await price(back, 'SHOWN')).coupon.applied,
    ],
    [true, true],
    'shown with the coupon at both tills'
  );
  await sell(front, 'SHOWN');
  const rows = async () =>
    ((await fyo.db.getAllRaw('SalesInvoice', { fields: ['name'] })) as Any[])
      .length;
  const had = await rows();
  const late = await send(back, 'SHOWN', LESS);
  const bare = await till([back, 'sales'], {
    ...cart('SHOWN'),
    idempotencyKey: key(),
    draftedBy: 'Mai',
    payments: [{ method: 'Cash', amount: String(LESS) }],
  });
  const why = {
    code: 'SHOWN',
    applied: false,
    limit: { limit: 1, used: 0, held: 1 },
  };
  t.deepEqual(
    [late, bare].map((r) => [r.payload.code, r.payload.details?.coupon]),
    [
      ['PRICE_CHANGED', why],
      ['PAYMENT_MISMATCH', why],
    ],
    'the second is refused, with the coupon as the reason'
  );
  t.ok(
    [late, bare].every((r) =>
      r.payload.error.endsWith(
        'Coupon SHOWN was not applied: it allows 1 use; 1 is held by a sale waiting at a till. The price is without it.'
      )
    ),
    'in its words'
  );
  t.equal(await rows(), had, 'and nothing was written');
  t.deepEqual(await finish(front), DONE, 'the front till posts');
  t.deepEqual(await finish(back), DONE, 'and the back till');
  t.deepEqual(
    [await usedOf('ALWAYS'), await usedOf('RAISED'), await usedOf('RACE')],
    [2, 2, 1],
    'every use counted once'
  );
});

test('327: the coupon’s other conditions, and an unknown code, as before', async (t) => {
  await coupon('DATED', 5);
  const s = await open();
  const doc = (await fyo.doc.getDoc('CouponCode', 'DATED')) as Doc;
  const plain = 'not applied (its rule, dates or amount)';
  const not = async (what: string) => {
    const p = await price(s, 'DATED');
    t.deepEqual(
      [p.grandTotal, p.coupon],
      ['100000.00', { code: 'DATED', applied: false, message: plain }],
      `${what}: not applied, and no use is spoken of`
    );
  };
  t.equal((await price(s, 'DATED')).coupon.applied, true, 'as it is: applied');
  await doc.setAndSync({ isEnabled: false });
  await not('switched off');
  await doc.setAndSync({ isEnabled: true });
  await doc.setAndSync({ maxAmount: fyo.pesa(9000000) });
  await doc.setAndSync({ minAmount: fyo.pesa(5000000) });
  await not('below its smallest amount');
  await doc.setAndSync({ minAmount: fyo.pesa(0) });
  await doc.setAndSync({ maxAmount: fyo.pesa(50000) });
  await not('above its largest amount');
  await doc.setAndSync({ maxAmount: fyo.pesa(0) });
  // Two days off: this computer's day can be the one before the company's.
  const at = (days: number) => {
    const d = new Date(`${testToday()}T00:00:00`);
    d.setDate(d.getDate() + days);
    return d;
  };
  await doc.setAndSync({ validTo: at(-2) });
  await not('ended two days ago');
  await doc.setAndSync({ validTo: at(300) });
  await doc.setAndSync({ validFrom: at(2) });
  await not('starts in two days');
  await doc.setAndSync({ validFrom: at(-300) });
  const other = await till([s, 'price'], {
    ...cart('DATED'),
    lines: [{ item: OTHER, quantity: 1 }],
  });
  t.deepEqual(
    [other.payload.priced?.coupon?.applied, other.payload.priced?.coupon],
    [false, { code: 'DATED', applied: false, message: plain }],
    'for another item: not applied'
  );
  t.equal((await price(s, 'DATED')).coupon.applied, true, 'and back: applied');
  const none = await till([s, 'price'], cart('NOSUCH'));
  t.notEqual(none.status, 200, `an unknown code: ${none.payload.code}`);
  await sell(s, null, FULL);
  t.deepEqual(await finish(s), DONE, 'the session posts');
});

test('327: the core’s own check counts the same way', async (t) => {
  await coupon('FIELD', 0);
  await coupon('FIELD1', 1);
  const s = await open();
  const byField = async (code: string) => {
    const inv = fyo.doc.getNewDoc('SalesInvoice', {
      party: CUSTOMER,
      date: new Date(`${testToday()}T00:00:00`),
    }) as Any;
    await inv.append('items', {});
    await inv.items[0].set('item', ITEM);
    await inv.append('coupons', {});
    try {
      await inv.coupons[0].set('coupons', code);
      return 'taken';
    } catch (e) {
      return String((e as Error).message);
    }
  };
  t.equal(await byField('FIELD'), 'taken', 'no limit: taken, not “used up”');
  t.equal(await byField('FIELD1'), 'taken', 'one use, free: taken');
  const sale = await sell(s, 'FIELD1');
  t.equal(
    await byField('FIELD1'),
    'Coupon FIELD1 can be used 1 times: 0 posted and 1 in sales waiting at a till.',
    'held by a sale at a till: refused, also outside its session'
  );
  await fyo.db.update('SalesInvoice', { name: sale, returnAgainst: sale });
  t.equal(await byField('FIELD1'), 'taken', 'a return holds no use');
  await fyo.db.update('SalesInvoice', { name: sale, returnAgainst: null });
  t.deepEqual(await finish(s), DONE, 'the session posts');
  t.equal(
    await byField('FIELD1'),
    'Coupon code has been used maximum number of times',
    'posted: used up'
  );
});

test('327: an agent’s draft can’t take a use that a till sale holds', async (t) => {
  await coupon('DESK', 1);
  const early = nameOf(await draft('DESK'));
  t.ok(early, 'a draft before the till sale is made');
  const s = await open();
  t.equal(
    (await price(s, 'DESK')).coupon.applied,
    true,
    'it holds no use: nobody has paid on it'
  );
  const sale = await sell(s, 'DESK');
  const e = await refused(() => draft('DESK'));
  t.deepEqual(
    [e?.code, e?.details?.reason, e?.details?.field, e?.details?.waiting],
    [
      'BUSINESS_RULE_VIOLATION',
      'COUPON_HELD_BY_TILL',
      'coupons[0]',
      [{ name: sale, session: s }],
    ],
    'after it: refused, naming the sale and its session'
  );
  t.equal(
    e?.message,
    `coupons[0]: coupon DESK has no use left: its 1 use is held by ${sale}, waiting at a till (session ${s}). Draft the sale without the coupon, or tell the owner: raise its limit with update_coupon_code only when they ask for it. Nothing was saved.`,
    'in words the agent can act on'
  );
  const count = async () =>
    ((await fyo.db.getAllRaw('SalesInvoice', { fields: ['name'] })) as Any[])
      .length;
  const before = await count();
  await refused(() => draft('DESK'));
  t.equal(await count(), before, 'and nothing was saved');
  const u = await refused(() =>
    write('update_draft_invoice', {
      schemaName: 'SalesInvoice',
      name: early,
      party: CUSTOMER,
      date: testToday(),
      items: [{ item: ITEM, quantity: 2, rate: String(FULL), tax: null }],
      coupons: ['DESK'],
    })
  );
  t.equal(u?.details?.reason, 'COUPON_HELD_BY_TILL', 'the same at an update');
  const quote = nameOf(
    await write('create_draft_quote', {
      party: CUSTOMER,
      date: testToday(),
      items: [{ item: ITEM, quantity: 1, rate: String(FULL), tax: null }],
    })
  );
  const q = await refused(() =>
    write('convert_quote_to_invoice', {
      quote,
      date: testToday(),
      coupons: ['DESK'],
    })
  );
  t.equal(q?.details?.reason, 'COUPON_HELD_BY_TILL', 'and from a quote');
  await limit('DESK', 2);
  const other = nameOf(await draft('DESK'));
  t.ok(other, 'with the limit raised it is drafted');
  await agentPosts(other);
  t.equal(await usedOf('DESK'), 1, 'posted: one use');
  await agentPosts(other, 'cancel');
  t.equal(await usedOf('DESK'), 0, 'cancelled: it gives its use back');
  t.deepEqual(await finish(s), DONE, 'and the till’s session posts');
});

test('327: the agent’s sale posts first: the waiting session, raised and approved', async (t) => {
  await coupon('FIRST', 1);
  const early = nameOf(await draft('FIRST'));
  const s = await open();
  const sale = await sell(s, 'FIRST');
  await agentPosts(early);
  const batch = await close(s);
  const words = `Coupon FIRST allows 1 use. It has been used 1 time, and this batch has 1 more sale with it (${sale}). Tell the owner. Raise its limit to 2 with update_coupon_code only when they ask for it; then the batch can be approved. If it was rejected already, someone chooses 'Ask for approval again' on the session's page.`;
  t.deepEqual(
    (await batchOf(batch)).couponsShort,
    [
      {
        code: 'FIRST',
        limit: 1,
        used: 1,
        sales: [sale],
        elsewhere: 0,
        raiseTo: 2,
        message: words,
      },
    ],
    'the agent reads how many are missing, and that the owner decides'
  );
  const d = await decide(batch);
  t.deepEqual(
    [d.status, d.payload.code, d.payload.error],
    [
      409,
      'APPROVAL_STALE',
      `Approval batch ${batch} can't be approved. ${words} Nothing was approved.`,
    ],
    'approving says the same'
  );
  t.deepEqual(
    d.payload.details?.couponsShort?.map((c: Any) => [c.code, c.raiseTo]),
    [['FIRST', 2]],
    'with the facts for the page'
  );
  await limit('FIRST', 2);
  t.equal(
    (await batchOf(batch)).couponsShort,
    undefined,
    'raised: nothing is missing'
  );
  t.equal((await decide(batch)).status, 200, 'the same batch is approved');
  t.deepEqual(await ended(s, await post(batch)), DONE, 'posted, and it ties');
});

test('327: a session stuck by an older version, rejected already', async (t) => {
  // Two sales on one use: taken with a limit of 2, which is lowered since.
  await coupon('STUCK', 2);
  const s = await open();
  const back = await open('Back Till');
  const [a, b] = [await sell(s, 'STUCK'), await sell(s, 'STUCK')];
  await limit('STUCK', 3);
  await sell(back, 'STUCK');
  await limit('STUCK', 1);
  const batch = await close(s);
  const [short] = (await batchOf(batch)).couponsShort;
  t.deepEqual(
    [short.used, short.sales, short.elsewhere, short.raiseTo],
    [0, [a, b], 1, 3],
    'none posted, two here, one at the other till: a limit of 3 frees all'
  );
  t.deepEqual(
    await couponsShortOf(fyo, back),
    [],
    'the other till’s one sale still fits the limit: it isn’t stopped'
  );
  t.match(
    short.message,
    /^Coupon STUCK allows 1 use\. This batch has 2 sales with it \(SINV-\d+, SINV-\d+\)\. 1 sale with it is waiting in another till session\. Tell the owner\./,
    'each count by itself'
  );
  const d = await decide(batch);
  t.match(d.payload.error, /allows 1 use/, 'approving is refused with it');
  t.equal((await decide(batch, 'reject')).status, 200, 'the owner rejects it');
  await limit('STUCK', 3);
  const again = await close(s);
  t.equal((await decide(again)).status, 200, 'raised, asked again, approved');
  t.deepEqual(await ended(s, await post(again)), DONE, 'posted, and it ties');
  t.deepEqual(await finish(back), DONE, 'and the other till isn’t stuck next');
});

test('327: the use goes elsewhere after the approval: the post stops, and goes on', async (t) => {
  await coupon('LATE', 1);
  const early = nameOf(await draft('LATE'));
  const s = await open();
  const sale = await sell(s, 'LATE');
  const batch = await close(s);
  t.equal((await decide(batch)).status, 200, 'approved while its use is free');
  await agentPosts(early);
  const out = await post(batch);
  t.deepEqual(
    [out.complete, out.stoppedAt?.name, out.stoppedAt?.code],
    [false, sale, 'APPROVAL_STALE'],
    'the agent’s sale took it: the post stops there'
  );
  t.deepEqual(
    out.stoppedAt?.details?.couponsShort,
    [
      {
        code: 'LATE',
        limit: 1,
        used: 1,
        sales: [sale],
        elsewhere: 0,
        raiseTo: 2,
        approved: true,
      },
    ],
    'with the facts for the page'
  );
  t.match(
    out.stoppedAt?.error,
    /Raise its limit to 2 with update_coupon_code only when they ask for it; then someone posts the batch again, with 'Post it' on its page \(submit_batch refuses a till session's batch\)\.$/,
    'and the way out, which isn’t to update the sale'
  );
  t.match(
    (await batchOf(batch)).couponsShort?.[0]?.message,
    /then someone posts the batch again, with 'Post it' on its page \(submit_batch refuses a till session's batch\)\.$/,
    'the agent reads the same'
  );
  await limit('LATE', 2);
  const agent = await refused(() => write('submit_batch', { batchId: batch }));
  t.equal(agent?.code, 'FORBIDDEN', 'an agent can’t post it, as the words say');
  t.deepEqual(await ended(s, await post(batch)), DONE, 'raised: it posts');
});

test('327: cleanup', async () => {
  for (const [name, value] of [
    ['PACIOLI_APPROVER_TOKEN', env.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', env.agent],
  ] as const)
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  await fyo.close();
});
