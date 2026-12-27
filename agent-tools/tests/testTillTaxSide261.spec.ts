/**
 * Issue 261: a till's sale on a tax for purchases, rung up before Pacioli
 * refused it. The customer has paid and left, so the way out is run to the end
 * and the drawer must tie: discard it, correct the item, ring it up again with
 * the same day and payments. In a session closed for approval, or approved, it
 * can't be rung up in the same one: the count is over, and the next is short.
 *
 * An approved batch that stops at such a sale is ended by lapse.ts's rule as
 * it stands (as for held returns, issue 179). Synthetic company, Vietnam.
 */
import type { DocValueMap } from 'fyo/core/types';
import { ValidationError } from 'fyo/utils/errors';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import * as wrongSide from 'models/baseModels/Tax/wrongSide';
import { companyTodaySync } from 'models/companyTimeZone';
import { setPeriodLock } from 'models/closing/periodLock';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate, storedCalendarDate } from 'utils/dates';
import { makeCredential, revokeCredential } from '../../server/credentials';
import { lapseOf } from '../approvalEvents';
import { postUiBatch } from '../approverPost';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { madeOnPurpose } from './refusedOnPurpose';
import { approvalsPostingGate } from '../postingGate';
import { tillSessionView, tillSessionsView } from '../till/tillViews';
import {
  closeSession,
  discardSale,
  priceSale,
  recordReturn,
  recordSale,
  tillError,
} from '../till/tillWrites';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-till-side-261-0001';
const SI = 'SalesInvoice';
const OWN = 'Own 10 on 1331';
const OWN8 = 'Own 8 on 1331';
let seq = 0;
const key = (what: string) => `ts261-${what}-${++seq}-abcdefgh`;

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const raw = async (schema: string, options: Any) =>
  (await fyo.db.getAllRaw(schema, options)) as Any[];
const leaf = async (filters: Record<string, unknown>) =>
  (
    await raw('Account', {
      fields: ['name'],
      filters: { ...filters, isGroup: false },
      orderBy: 'name',
      order: 'asc',
    })
  ).map((r) => r.name as string);
const numbered = async (accountNumber: string) =>
  (await raw('Account', { fields: ['name'], filters: { accountNumber } }))[0]
    .name as string;
const tool = async (name: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, name, {
      idempotencyKey: key(name),
      agentId: 'ts261-agent',
      reason: 'issue 261 test',
      ...input,
    })
  ).result as Any;
const tool0 = async (name: string, input: Any) =>
  (await invokeAgentTool(fyo, name, input)).result as Any;
/** Issue 365: a named approver's sign-in, while they are the one deciding. */
let named: string | undefined;
const decide = (batch: string, decision = 'approve') =>
  decideBatch(
    fyo,
    batch,
    {
      decision,
      approverId: named ? 'Ann Synthetic' : 'human-1',
      approverKind: 'human',
      reason: 'checked',
    } as Any,
    String(process.env.PACIOLI_APPROVER_TOKEN),
    named
  );
const refusal = async (call: () => Promise<unknown>) => {
  try {
    await call();
    return null;
  } catch (e) {
    return tillError(e) as Any;
  }
};
const setTax = async (tax: string) =>
  (await fyo.doc.getDoc('Item', 'Cup')).setAndSync('tax', tax);

/** The drawer, in đồng. */
let cash = 1000000;
const open = async () =>
  (
    await openTillSession(fyo, {
      cashier: 'Dee',
      openingCount: [{ denomination: 1000, count: cash / 1000 }],
    })
  ).session;
interface Sale {
  item?: string;
  cash?: number;
  bank?: number;
  points?: number;
  coupon?: string;
  soldAt?: string;
}
/** Two of the item at 100,000 each. */
const ring = async (session: string, s: Sale) => {
  const { sale } = (await recordSale(fyo, session, {
    idempotencyKey: key('sale'),
    draftedBy: 'Dee',
    customer: 'Member',
    lines: [{ item: s.item ?? 'Cup', quantity: 2 }],
    ...(s.points ? { redeemLoyaltyPoints: s.points } : {}),
    ...(s.coupon ? { coupon: s.coupon } : {}),
    ...(s.soldAt ? { soldAt: s.soldAt } : {}),
    payments: [
      ...(s.cash ? [{ method: 'Cash', amount: String(s.cash) }] : []),
      ...(s.bank ? [{ method: 'Bank', amount: String(s.bank) }] : []),
    ],
  })) as Any;
  return sale.invoice as string;
};
/** As one rung up before the update, on the company's own purchase tax. */
const old = async (session: string, s: Sale, tax = OWN) => {
  const name = await ring(session, s);
  for (const r of await raw('SalesInvoiceItem', {
    fields: ['name'],
    filters: { parent: name },
  }))
    await fyo.db.update('SalesInvoiceItem', { name: r.name, tax } as Any);
  fyo.doc.removeFromCache(SI, name);
  return name;
};
const discard = (session: string, invoice: string, actor?: Any) =>
  refusal(() =>
    discardSale(
      fyo,
      session,
      invoice,
      {
        idempotencyKey: key('discard'),
        discardedBy: 'Owner',
        reason: 'on a purchase tax',
      },
      actor
    )
  );
const close = (session: string, expectedDifference = '0') =>
  closeSession(fyo, session, {
    idempotencyKey: key('close'),
    closingCount: [{ denomination: '1000', count: cash / 1000 }],
    cashOut: null,
    closedBy: 'Dee',
    expectedDifference,
  }) as Promise<Any>;
const view = async (session: string) =>
  (await tillSessionView(fyo, session)).session as Any;
const post = async (batch: string) =>
  ((await postUiBatch(fyo, batch, 'Dee')) as Any).result as Any;
/** Closed, approved and posted, the count as expected; and it ties. */
const finish = async (
  t: Test,
  session: string,
  difference: string,
  msg: string
) => {
  const { batch } = await close(session, difference);
  await decide(batch.id);
  const result = await post(batch.id);
  t.ok(result.complete, `${msg} ${JSON.stringify(result.stoppedAt ?? '')}`);
  const end = await view(session);
  t.deepEqual([end.status, end.tie.ties], ['posted', true], 'and it ties');
};
/** Before the update: nothing refused such a tax. */
const asBefore = async <T>(call: () => Promise<T>): Promise<T> => {
  const { wrongSideOf, wrongSidesOf } = wrongSide;
  Object.assign(wrongSide, {
    wrongSideOf: () => Promise.resolve(null),
    wrongSidesOf: () => Promise.resolve([]),
  });
  try {
    return await call();
  } finally {
    Object.assign(wrongSide, { wrongSideOf, wrongSidesOf });
  }
};
/** Closed and approved before the update. */
const approvedBefore = (session: string) =>
  asBefore(async () => {
    const { batch } = await close(session);
    await decide(batch.id);
    return batch.id as string;
  });
const cashier = { login: 'fay', fullName: 'Fay', till: null } as Any;

test('261 till: setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Sample Cafe (synthetic)',
      country: 'Vietnam',
      currency: 'VND',
      bankName: 'Sample Bank',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Vietnam - Hệ thống tài khoản TT133',
    } as Any,
    fyo
  );
  const own = (n: string) => !/discount|round|521|chiết khấu/i.test(n);
  const incomeAccount = (await leaf({ rootType: 'Income' })).find(own)!;
  const [, expenseAccount, discountAccount] = (
    await leaf({ rootType: 'Expense' })
  ).filter(own);
  await tool('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount,
    enablePricingRule: true,
    enableCouponCode: true,
  });
  for (const [name, rate] of [
    [OWN, 10],
    [OWN8, 8],
  ] as const)
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: [{ account: await numbered('1331'), rate }],
      } as DocValueMap)
      .sync();
  for (const name of ['Cup', 'Plate'])
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(100000),
        for: 'Both',
        itemType: 'Service',
        incomeAccount,
        tax: 'VAT-10-OUT',
      } as DocValueMap)
      .sync();
  // Only bought: no till sells it, so it is never named.
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Beans',
      for: 'Purchases',
      itemType: 'Service',
      incomeAccount,
      expenseAccount,
      tax: 'VAT-10-IN',
    } as DocValueMap)
    .sync();
  const bank = await fyo.doc.getDoc('PaymentMethod', 'Bank');
  if (!bank.account)
    await bank.setAndSync('account', (await leaf({ accountType: 'Bank' }))[0]);
  const program = fyo.doc.getNewDoc('LoyaltyProgram', {
    name: 'Club',
    isEnabled: true,
    fromDate: parseCalendarDate('2020-01-01'),
    toDate: parseCalendarDate('2099-12-31'),
    expiryDuration: 36500,
    conversionFactor: 1,
    expenseAccount,
  });
  await program.append('collectionRules', {
    tierName: 'Member',
    collectionFactor: 1,
    minimumTotalSpent: 0,
  });
  await program.sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Member',
      role: 'Customer',
      loyaltyProgram: 'Club',
      defaultAccount: (await leaf({ accountType: 'Receivable' }))[0],
    })
    .sync();
  const rule = await tool('create_pricing_rule', {
    title: 'Cup at 50,000 with a coupon',
    items: [{ item: 'Cup' }],
    discount: { kind: 'rate', value: '50000' },
    couponOnly: true,
  });
  await tool('create_coupon_code', {
    code: 'ONCE',
    name: 'Once',
    pricingRule: rule.name,
    validFrom: '2026-01-01',
    validTo: '2099-12-31',
    maximumUse: 1,
  });
  // Points to pay with.
  const earns = await open();
  await ring(earns, { item: 'Plate', cash: 220000 });
  cash += 220000;
  await finish(t, earns, '0', 'a sale that earns points');
});

test('261 till: an item on a purchase tax is refused before payment', async (t) => {
  const session = await open();
  await setTax(OWN);
  const before = (await raw(SI, { fields: ['name'] })).length;
  const named = async () => {
    const { tillItemsOnPurchaseTax } = (
      await invokeAgentTool(fyo, 'get_company_context', {})
    ).result as Any;
    return tillItemsOnPurchaseTax?.map((i: Any) => [i.item, i.tax, i.takes]);
  };
  t.deepEqual(
    await named(),
    [['Cup', OWN, 'VAT-10-OUT']],
    'the agent hears of it before a customer does'
  );
  const lines = [{ item: 'Cup' }, { item: 'Plate' }];
  for (const [what, call] of [
    [
      'the price',
      () => priceSale(fyo, session, { customer: 'Member', lines } as Any),
    ],
    ['the sale', () => ring(session, { cash: 220000 })],
  ] as const) {
    const r = await refusal(call);
    t.deepEqual(
      [r?.code, r?.details.items],
      ['TILL_ITEM_TAX_SIDE', [{ item: 'Cup', tax: OWN, takes: 'VAT-10-OUT' }]],
      `${what}: names the item, its tax and what to set`
    );
    t.ok(
      /can't be sold yet.*Set Cup's tax to VAT-10-OUT, not Own 10 on 1331.*without it.*Nothing was recorded/.test(
        String(r?.message)
      ),
      String(r?.message)
    );
  }
  t.equal(
    (await raw(SI, { fields: ['name'] })).length,
    before,
    'nothing was recorded'
  );
  await ring(session, { item: 'Plate', cash: 220000 });
  cash += 220000;
  await finish(t, session, '0', 'the rest of the ticket is sold');
  await setTax('VAT-10-OUT');
  t.equal(await named(), undefined, 'corrected: nothing is named');
});

test('261 till: in an open session, rung up again as it was', async (t) => {
  for (const [what, s] of [
    ['in cash', { cash: 220000 }],
    ['cash and card', { cash: 100000, bank: 120000 }],
    ['points and cash', { points: 20000, cash: 200000 }],
    ['a coupon for one use', { coupon: 'ONCE', cash: 110000 }],
  ] as [string, Sale][]) {
    const session = await open();
    const bad = await old(session, s);
    const good = await ring(session, { item: 'Plate', cash: 220000 });
    cash += (s.cash ?? 0) + 220000;
    const r = await refusal(() => close(session));
    t.deepEqual(
      [r?.code, r?.details.invoice, r?.details.step],
      ['SESSION_HOLDS_TAX_SALE', bad, 'discard'],
      `${what}: the close is refused, and names it`
    );
    t.ok(
      /Set Cup's tax to VAT-10-OUT.*ring it up again here with the same lines and payments, and its own day: soldAt \d{4}/.test(
        String(r?.message)
      ),
      String(r?.message)
    );
    const [held] = (await view(session)).heldTaxSales;
    t.deepEqual(
      [held.invoice, held.canDiscard, held.waiting, held.endsApproval],
      [bad, true, [good], undefined],
      'the page says so too, and what waits with it'
    );
    t.equal(await discard(session, bad, cashier), null, 'the cashier may');
    const again = await ring(session, s);
    await finish(t, session, '0', `${what}: the drawer ties, and it posts`);
    const vat = await raw('AccountingLedgerEntry', {
      fields: ['account', 'credit'],
      filters: { referenceName: again },
    });
    t.ok(
      vat.some((x) => /33311/.test(x.account) && Number(x.credit) > 0),
      'its VAT is on 33311'
    );
  }
});

/** The till was counted: the sale is rung up again in the next session. */
const nextSession = async (t: Test, taken: number) => {
  const session = await open();
  await ring(session, { cash: taken });
  await finish(t, session, (-taken).toFixed(2), 'the next is short by it');
};

test('261 till: closed, its batch waiting', async (t) => {
  const session = await open();
  const bad = await old(session, { cash: 220000 });
  await ring(session, { item: 'Plate', cash: 220000 });
  cash += 440000;
  const { batch } = await asBefore(() => close(session));
  const r = await refusal(() => decide(batch.id));
  t.ok(
    /Reject it, and set Cup's tax to VAT-10-OUT.*discard this sale at the till/.test(
      String(r?.message)
    ),
    `not approved: ${String(r?.message)}`
  );
  t.equal((await view(session)).heldTaxSales[0].step, 'reject', 'the step');
  t.equal((await discard(session, bad))?.code, 'SESSION_LOCKED', 'waiting');
  await decide(batch.id, 'reject');
  const told = await refusal(() => close(session));
  t.ok(
    /discard \S+, then close again.*next session.*over by 220000.*short by it/.test(
      String(told?.message)
    ),
    String(told?.message)
  );
  t.equal(await discard(session, bad), null, 'rejected: discarded');
  await finish(t, session, '220000.00', 'over by what it took in');
  await nextSession(t, 220000);
});

test('261 till: approved before the update', async (t) => {
  const session = await open();
  const good = await ring(session, { item: 'Plate', cash: 220000 });
  const bad = await old(session, { cash: 220000 });
  cash += 440000;
  const batch = await approvedBefore(session);
  const row = async () =>
    JSON.stringify(
      await raw('AgentApprovalBatch', {
        fields: ['*'],
        filters: { name: batch },
      })
    );
  const signed = await row();
  t.equal((await view(session)).heldTaxSales[0].step, 'post', 'post it first');
  const early = await discard(session, bad);
  t.ok(
    early?.code === 'SESSION_LOCKED' &&
      /hasn't been refused at \S+ yet.*a sale whose tax, Own 10 on 1331, is for purchases/.test(
        String(early.message)
      ),
    `not refused yet: ${String(early?.message)}`
  );

  // Refused for something else: once that is put right it would post on.
  const { validateVietnamTaxes } = Invoice.prototype;
  Invoice.prototype.validateVietnamTaxes = async function (this: Invoice) {
    if (this.name === bad) throw new ValidationError('synthetic refusal');
    return await validateVietnamTaxes.call(this);
  };
  const first = await post(batch).finally(() => {
    Invoice.prototype.validateVietnamTaxes = validateVietnamTaxes;
  });
  t.equal(first.stoppedAt?.name, bad, 'stopped there for another reason');
  t.equal(
    (await discard(session, bad))?.code,
    'SESSION_LOCKED',
    'refused, but not for its tax: still locked'
  );

  const stopped = await post(batch);
  t.equal(stopped.stoppedAt?.name, bad, 'the batch stops at it');
  t.ok(
    /The owner discards this sale on the session's page, which ends its approval/.test(
      String(stopped.stoppedAt?.error)
    ),
    String(stopped.stoppedAt?.error)
  );
  const [held] = (await view(session)).heldTaxSales;
  t.deepEqual(
    [held.step, held.canDiscard, held.endsApproval],
    ['discard', true, true],
    'said before: it ends the approval'
  );
  t.equal((await discard(session, good))?.code, 'SESSION_LOCKED', 'a good one');
  const fay = await discard(session, bad, cashier);
  t.ok(
    /only the owner, or their agent/.test(String(fay?.message)),
    `not for a cashier: ${String(fay?.message)}`
  );
  t.notOk(await lapseOf(fyo, batch), 'nothing ended yet');
  t.equal(await discard(session, bad), null, 'the owner discards it');
  const lapse = await lapseOf(fyo, batch);
  t.equal(lapse?.name, bad, "the batch's history says so");
  t.equal(await row(), signed, 'its status, approver and signature stand');
  t.ok(await refusal(() => post(batch)), 'it posts nothing more');
  await finish(t, session, '220000.00', 'closed and approved again');
  await nextSession(t, 220000);
});

test('261 till: two such sales in one approved batch', async (t) => {
  const session = await open();
  const one = await old(session, { cash: 220000 });
  const two = await old(session, { cash: 220000 });
  cash += 440000;
  const batch = await approvedBefore(session);
  await post(batch);
  const steps = async () =>
    ((await view(session)).heldTaxSales ?? []).map((h: Any) => [
      h.invoice,
      h.step,
      h.first ?? null,
    ]);
  t.deepEqual(
    await steps(),
    [
      [one, 'discard', null],
      [two, 'after', one],
    ],
    'one after the other'
  );
  t.equal((await discard(session, two))?.code, 'SESSION_LOCKED', 'not first');
  t.equal(await discard(session, one), null, 'the first');
  t.equal(await discard(session, two), null, 'then the second');
  await finish(t, session, '440000.00', 'the count alone is left');
  await nextSession(t, 440000 / 2);
  await nextSession(t, 440000 / 2);
});

test('261 till: approved with a key replaced since: locked, as for other drafts', async (t) => {
  const session = await open();
  const bad = await old(session, { cash: 220000 });
  cash += 220000;
  const batch = await approvedBefore(session);
  process.env.PACIOLI_APPROVER_TOKEN = `${TOKEN}-new`;
  t.equal(
    (await view(session)).heldTaxSales[0].step,
    'keyReplaced',
    'the page says no step is left'
  );
  const { sessions } = await tillSessionsView(fyo, {});
  const listed = sessions.find((s) => s.name === session) as Any;
  t.deepEqual(
    [listed.status, 'needsRequest' in listed],
    ['approved', false],
    'nor does the list say to ask again'
  );
  const r = await discard(session, bad);
  t.ok(
    r?.code === 'SESSION_LOCKED' && /can't be finished yet/.test(r.message),
    String(r?.message)
  );
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await post(batch);
  t.equal(await discard(session, bad), null, 'with the key back, the way out');
  await finish(t, session, '220000.00', 'and it ends');
  await nextSession(t, 220000);
});

// The refusal let go of it, as in v0.4.64, whatever key came after.
for (const by of ['the owner', 'a named approver', 'one revoked since'])
  for (const when of ['refused', 'refused, and the first one discarded'])
    test(`261 till: approved by ${by}, ${when}, and then the key replaced: it ends`, async (t) => {
      const who: Any = {
        approverId: 'Owner',
        approverKind: 'human',
        reason: 'made up',
      };
      let id = '';
      if (by !== 'the owner') {
        const { credential } = await makeCredential(
          fyo,
          { kind: 'approver', fullName: 'Ann Synthetic' },
          who
        );
        named = id = credential.id;
      }
      const session = await open();
      const one = await old(session, { cash: 220000 });
      const two = await old(session, { cash: 220000 });
      cash += 440000;
      const batch = await approvedBefore(session);
      named = undefined;
      await post(batch);
      const early = when !== 'refused';
      if (early) t.equal(await discard(session, one), null, 'the first');
      process.env.PACIOLI_APPROVER_TOKEN = `${TOKEN}-new`;
      if (by.startsWith('one')) await revokeCredential(fyo, id, who);
      const steps = async () =>
        ((await view(session)).heldTaxSales ?? []).map((h: Any) => [
          h.invoice,
          h.step,
          h.first ?? h.leavesLocked ?? null,
        ]);
      if (!early) {
        t.deepEqual(
          await steps(),
          [
            [one, 'discard', null],
            [two, 'after', one],
          ],
          'the page says so'
        );
        t.match(
          String((await discard(session, two))?.message),
          /comes first/,
          'not the second one first'
        );
        t.equal(await discard(session, one), null, 'the first');
      }
      t.deepEqual(await steps(), [[two, 'discard', null]], 'then the second');
      t.equal(await discard(session, two), null, 'discarded');
      await finish(t, session, '440000.00', 'the count alone is left');
      process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
      if (by === 'a named approver') await revokeCredential(fyo, id, who);
      await nextSession(t, 220000);
      await nextSession(t, 220000);
    });

// Never refused under the key that approved it: no refusal made on purpose
// under the new key lets go of it.
for (const by of ['the owner', 'a named approver'])
  test(`261 till: approved by ${by}, the key replaced, and then posting tried: locked`, async (t) => {
    const who: Any = {
      approverId: 'Owner',
      approverKind: 'human',
      reason: 'made up',
    };
    if (by !== 'the owner')
      named = (
        await makeCredential(
          fyo,
          { kind: 'approver', fullName: 'Ann Synthetic' },
          who
        )
      ).credential.id;
    const id = named;
    const session = await open();
    const bad = await old(session, { cash: 220000 });
    cash += 220000;
    const batch = await approvedBefore(session);
    named = undefined;
    await madeOnPurpose(t, {
      fyo,
      name: bad,
      batch,
      newKey: `${TOKEN}-new`,
      discard: () => discard(session, bad),
      post: () => postUiBatch(fyo, batch, 'Dee'),
    });
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    // A named approver's lapse was written down (365): only revoking helps.
    if (id) await revokeCredential(fyo, id, who);
    else await post(batch);
    t.equal(await discard(session, bad), null, 'the old key: it goes');
    await finish(t, session, '220000.00', 'and it ends');
    await nextSession(t, 220000);
  });

test('365 till: approved by a named approver: a replaced key locks it, revoked or not', async (t) => {
  const who: Any = {
    approverId: 'Owner',
    approverKind: 'human',
    reason: 'made up',
  };
  const ann = async () =>
    (
      await makeCredential(
        fyo,
        { kind: 'approver', fullName: 'Ann Synthetic' },
        who
      )
    ).credential.id;
  const held = async (session: string) =>
    (await view(session)).heldTaxSales[0] as Any;
  // Approved, then the owner's key replaced: as when the owner approved it.
  named = await ann();
  const session = await open();
  const bad = await old(session, { cash: 220000 });
  cash += 220000;
  const batch = await approvedBefore(session);
  process.env.PACIOLI_APPROVER_TOKEN = `${TOKEN}-new`;
  const locked = async (what: string) => {
    const { step, canDiscard } = await held(session);
    t.deepEqual([step, canDiscard], ['keyReplaced', false], what);
    const r = await discard(session, bad);
    t.equal(r?.code, 'SESSION_LOCKED', `${what}: not discarded`);
    t.match(String(r?.message), /can't be finished yet/, 'the words say so');
    t.doesNotMatch(String(r?.message), /revok/i, 'and name no revoking');
    const c = await refusal(() => close(session));
    t.match(String(c?.message), /can't be finished yet/, 'the close too');
  };
  await locked('the key replaced');
  t.match(
    String((await refusal(() => postUiBatch(fyo, batch, 'Dee')))?.message),
    /which the owner's key hasn't signed/,
    'it posts nothing'
  );
  await locked('and once that is written down');

  // Revoked: no way out either, while today's key can't check the approval.
  await revokeCredential(fyo, named, who);
  await locked('and the approver revoked');
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  t.deepEqual(
    [(await held(session)).step, (await held(session)).canDiscard],
    ['discard', true],
    'the old key back: the page says what to do'
  );
  t.equal(await discard(session, bad), null, 'discarded');
  named = undefined;
  await finish(t, session, '220000.00', 'asked for again, it ends');
  await nextSession(t, 220000);
});

test('365 till: the same where nobody tried to post it, and with the key not replaced', async (t) => {
  const who: Any = {
    approverId: 'Owner',
    approverKind: 'human',
    reason: 'made up',
  };
  for (const replaced of [true, false]) {
    const made = await makeCredential(
      fyo,
      { kind: 'approver', fullName: `Ann Synthetic ${++seq}` },
      who
    );
    named = made.credential.id;
    const session = await open();
    const bad = await old(session, { cash: 220000 });
    cash += 220000;
    await approvedBefore(session);
    const step = async () =>
      ((await view(session)).heldTaxSales[0] as Any).step as string;
    if (replaced) process.env.PACIOLI_APPROVER_TOKEN = `${TOKEN}-new`;
    await revokeCredential(fyo, named, who);
    t.equal(
      await step(),
      replaced ? 'keyReplaced' : 'discard',
      `revoked, the key ${replaced ? '' : 'not '}replaced`
    );
    if (replaced) {
      const r = await discard(session, bad);
      t.equal(r?.code, 'SESSION_LOCKED', 'not discarded');
      t.doesNotMatch(String(r?.message), /revok/i, 'and names no revoking');
      process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
      t.equal(await step(), 'discard', 'the old key back');
    }
    t.equal(await discard(session, bad), null, 'discarded');
    named = undefined;
    await finish(t, session, '220000.00', 'asked for again, it ends');
    await nextSession(t, 220000);
  }
});

// Issue 408: as v0.4.64 did; from v0.4.65 to v0.4.68 it could be discarded.
test('365 till: approved by a sign-in not signed: held until it is revoked, and then nothing is left', async (t) => {
  const who: Any = {
    approverId: 'Owner',
    approverKind: 'human',
    reason: 'made up',
  };
  const made = await makeCredential(
    fyo,
    { kind: 'approver', fullName: 'Ann Synthetic' },
    who
  );
  named = made.credential.id;
  const session = await open();
  const bad = await old(session, { bank: 220000 });
  const batch = await approvedBefore(session);
  const id = made.credential.id;
  const signed = (await fyo.db.get('ApproverCredential', id, [
    'keyId',
    'signature',
  ])) as Any;
  const setRow = (to: Any) =>
    fyo.db.update('ApproverCredential', { name: id, ...to } as Any);
  await setRow({ keyId: null, signature: null });
  named = undefined;
  const page = async () => {
    const [held] = (await view(session)).heldTaxSales as Any[];
    return [held.step, held.signIn, held.canDiscard];
  };
  const stays = async (what: string) => {
    t.deepEqual(await page(), ['signIn', 'Ann Synthetic', false], what);
    const no = await discard(session, bad);
    t.equal(no?.code, 'SESSION_LOCKED', 'not discarded');
    t.match(
      String(no?.message),
      /key hadn't signed it when that was checked.*The owner revokes that/,
      'and why, and what to do'
    );
  };
  await stays('the page names the sign-in');
  t.ok(await refusal(() => postUiBatch(fyo, batch, 'Dee')), 'posts nothing');
  await stays('and once that is written down');
  // Put right since: the lapse stands, and the words are still true.
  await setRow({ keyId: signed.keyId, signature: signed.signature });
  await stays('and signed again since');
  await revokeCredential(fyo, id, who);
  t.deepEqual(await page(), ['discard', undefined, true], 'revoked');
  t.equal(await discard(session, bad), null, 'discarded');
  t.ok(await lapseOf(fyo, batch), 'which writes the lapse down');
  // Without that record it reads the same, from the sign-in itself.
  for (const { name } of await raw('AgentApprovalEvent', {
    fields: ['name'],
    filters: { approval: batch, kind: 'lapsed' },
  }))
    await fyo.db.delete('AgentApprovalEvent', name);
  t.notOk(await lapseOf(fyo, batch), 'the record is gone');
  t.ok((await view(session)).nothingLeft, 'the page: nothing left to post');
  const end = await close(session);
  t.notOk(end.batch, 'no approval is asked for');
  t.ok(end.closed, 'it just ends');
});

test('261 till: counted: its own day and rate, and what the two counts post', async (t) => {
  const DAY = '2026-11-30';
  const soldAt = `${DAY}T21:40`;
  const paid = 216000;
  const books = async () => {
    const sum = new Map<string, number>();
    for (const r of await raw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { reverted: false },
    }))
      sum.set(
        r.account,
        (sum.get(r.account) ?? 0) + Number(r.debit) - Number(r.credit)
      );
    return sum;
  };
  const start = await books();
  const moved = async () =>
    Object.fromEntries(
      [...(await books())]
        .map(([a, v]) => [a.split(' ')[0], v - (start.get(a) ?? 0)] as const)
        .filter(([, v]) => v)
        .sort(([a], [b]) => (a < b ? -1 : 1))
    );
  const daysOf = async (invoice: string) => {
    const pays = await raw('PaymentFor', {
      fields: ['parent'],
      filters: { referenceName: invoice },
    });
    const rows = [
      ...(await raw(SI, { fields: ['date'], filters: { name: invoice } })),
      ...(await raw('Payment', {
        fields: ['date'],
        filters: { name: ['in', pays.map((r) => r.parent)] },
      })),
    ];
    return rows.map((r) => storedCalendarDate(r.date));
  };

  await setTax('VAT-8-OUT');
  const session = await open();
  const bad = await old(session, { cash: paid, soldAt }, OWN8);
  const good = await ring(session, { item: 'Plate', bank: 220000 });
  cash += paid;
  await post(await approvedBefore(session));
  const [held] = (await view(session)).heldTaxSales;
  t.deepEqual(
    [held.soldOn, held.takes, Object.values(held.clears).map(String)],
    [DAY, 'VAT-8-OUT', [await numbered('3381'), await numbered('1381')]],
    "the sale's day, the tax of that day, and the entry that clears the counts"
  );
  const told = await refusal(() => close(session));
  t.ok(
    /next session.*its own day: soldAt 2026-11-30\. This count is then over by 216000\.00.*Once both have posted, clear them with an entry for 216000\.00: debit 3381 .*, credit 1381 /.test(
      String(told?.message)
    ),
    String(told?.message)
  );
  t.deepEqual(told?.details.waiting, [good], 'the refusal names what waits');
  t.notOk((await view(session)).countedTaxSales, 'nothing discarded yet');
  const gone = (await discardSale(fyo, session, bad, {
    idempotencyKey: key('discard'),
    discardedBy: 'Owner',
    reason: 'on a purchase tax',
  })) as Any;
  t.ok(/soldAt 2026-11-30/.test(gone.sale.message), 'the answer says it too');
  await finish(t, session, `${paid}.00`, 'over by its cash');
  t.deepEqual(
    (await view(session)).countedTaxSales.map((c: Any) => [
      c.invoice,
      c.soldOn,
      c.paid[0].amount,
    ]),
    [[bad, DAY, `${paid}.00`]],
    'posted: the page still says why it was over'
  );

  const next = await open();
  const again = await ring(next, { cash: paid, soldAt });
  t.deepEqual(await daysOf(again), [DAY, DAY], 'its day, and its payment');
  await finish(t, next, `-${paid}.00`, 'the next is short by it');
  const sold = { '1111': paid, '5111': -400000, '33311': -36000 };
  const [bank] = await leaf({ accountType: 'Bank' });
  const all = { ...sold, [bank.split(' ')[0]]: 220000 };
  t.deepEqual(
    await moved(),
    { ...all, '1381': paid, '3381': -paid },
    'the two differences are left on two accounts'
  );
  const entry = await tool('create_draft_journal_entry', {
    date: companyTodaySync(fyo),
    lines: [
      { account: held.clears.debit, debit: String(paid) },
      { account: held.clears.credit, credit: String(paid) },
    ],
  });
  const asked = await tool('request_approval', {
    schemaName: 'JournalEntry',
    name: entry.name,
  });
  await decideApproval(
    fyo,
    asked.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    } as Any,
    TOKEN
  );
  await tool('submit_document', {
    schemaName: 'JournalEntry',
    name: entry.name,
  });
  t.deepEqual(await moved(), all, 'the entry clears both: the sales alone');

  // The month was closed meanwhile.
  const lock = (lockDate: string | null) =>
    setPeriodLock(fyo, {
      lockDate,
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'issue 261 test',
      reopen: !lockDate,
    });
  await lock(DAY);
  const late = await open();
  await ring(late, { cash: paid, soldAt });
  cash += paid;
  const shut = await refusal(() => close(late));
  t.ok(
    shut?.code === 'PERIOD_LOCKED' &&
      /books are closed up to 2026-11-30.*An approver can reopen the period/.test(
        String(shut.message)
      ),
    `its month closed since: ${String(shut?.message)}`
  );
  t.equal((await view(late)).status, 'open', 'nothing was counted');
  await lock(null);
  await finish(t, late, '0', 'reopened: it posts on its day');
  await setTax('VAT-10-OUT');
});

test('261 till: posted before the update: named by the return, and mended at the till', async (t) => {
  const period = companyTodaySync(fyo).slice(0, 7);
  const named = async () =>
    (await tool0('get_vat_return', { period })).issues
      .filter((i: Any) => i.code === 'SALES_ON_PURCHASE_VAT')
      .map((i: Any) => [i.documents, i.till, i.message]);
  t.deepEqual(await named(), [], 'none before');
  const session = await open();
  const bad = await old(session, { cash: 220000 });
  cash += 220000;
  await asBefore(() => finish(t, session, '0', 'posted before the update'));
  const [[documents, till, message]] = await named();
  t.deepEqual([documents, till], [[bad], true], 'named, as a till sale');
  t.ok(
    /can't be cancelled.*return it at the till and ring it up again/.test(
      message
    ),
    message
  );
  const next = await open();
  await recordReturn(fyo, next, {
    idempotencyKey: key('return'),
    draftedBy: 'Dee',
    returnAgainst: bad,
    lines: [{ item: 'Cup', quantity: 2 }],
    refundMethod: 'Cash',
  });
  await ring(next, { cash: 220000 });
  await finish(t, next, '0', 'returned and rung up again: the drawer ties');
  t.deepEqual(await named(), [], 'and the return has nothing left to name');
});

test('311 till: rung up before price rules were on: it closes and posts', async (t) => {
  const settings = fyo.singles.AccountingSettings!;
  await settings.setAndSync('enablePricingRule', false);
  const session = await open();
  const sold = await ring(session, { item: 'Plate', cash: 220000 });
  cash += 220000;
  await settings.setAndSync('enablePricingRule', true);
  const { name } = await tool('create_pricing_rule', {
    title: 'Plate at 50,000',
    items: [{ item: 'Plate' }],
    discount: { kind: 'rate', value: '50000' },
  });
  await finish(t, session, '0', 'at the price that was paid');
  const total = async (invoice: string) =>
    Number(
      (await raw(SI, { fields: ['grandTotal'], filters: { name: invoice } }))[0]
        .grandTotal
    );
  t.equal(await total(sold), 220000, 'which its invoice keeps');
  const next = await open();
  const back = (await recordReturn(fyo, next, {
    idempotencyKey: key('return'),
    draftedBy: 'Dee',
    returnAgainst: sold,
    lines: [{ item: 'Plate', quantity: 2 }],
    refundMethod: 'Cash',
  })) as Any;
  cash -= 220000;
  t.equal(
    await total(back.sale.invoice),
    -220000,
    '314: returned at the price that was paid, not at the rule’s'
  );
  t.equal(
    await total(await ring(next, { item: 'Plate', cash: 110000 })),
    110000,
    'a new sale has the rule'
  );
  cash += 110000;
  await finish(t, next, '0', 'the drawer ties');
  await (
    await fyo.doc.getDoc('PricingRule', name)
  ).setAndSync('isEnabled', false);
});

test('314 till: a rule changed since the sale: part of it comes back', async (t) => {
  const { name } = await tool('create_pricing_rule', {
    title: 'A tenth off a Plate',
    items: [{ item: 'Plate' }],
    discount: { kind: 'percentage', value: '10' },
  });
  const first = await open();
  const sold = await ring(first, { item: 'Plate', cash: 198000 });
  cash += 198000;
  await finish(t, first, '0', 'two sold at 99,000');
  const rule = await fyo.doc.getDoc('PricingRule', name);
  await rule.setAndSync('discountPercentage', 50);
  const next = await open();
  const { sale } = (await recordReturn(fyo, next, {
    idempotencyKey: key('return'),
    draftedBy: 'Dee',
    returnAgainst: sold,
    lines: [{ item: 'Plate', quantity: 1 }],
    refundMethod: 'Cash',
  })) as Any;
  const [{ grandTotal }] = await raw(SI, {
    fields: ['grandTotal'],
    filters: { name: sale.invoice },
  });
  t.equal(Number(grandTotal), -99000, 'one back at 99,000');
  cash -= 99000;
  await finish(t, next, '0', 'the drawer ties');
  await rule.setAndSync('isEnabled', false);
});

test('261 till: cleanup', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
  t.pass('closed');
});
