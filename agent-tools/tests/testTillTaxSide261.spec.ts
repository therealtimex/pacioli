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
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { lapseOf } from '../approvalEvents';
import { postUiBatch } from '../approverPost';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { tillSessionView } from '../till/tillViews';
import {
  closeSession,
  discardSale,
  priceSale,
  recordSale,
  tillError,
} from '../till/tillWrites';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-till-side-261-0001';
const SI = 'SalesInvoice';
const OWN = 'Own 10 on 1331';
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
const tool = async (name: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, name, {
      idempotencyKey: key(name),
      agentId: 'ts261-agent',
      reason: 'issue 261 test',
      ...input,
    })
  ).result as Any;
const decide = (batch: string, decision = 'approve') =>
  decideBatch(
    fyo,
    batch,
    {
      decision,
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    } as Any,
    String(process.env.PACIOLI_APPROVER_TOKEN)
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
const old = async (session: string, s: Sale) => {
  const name = await ring(session, s);
  for (const r of await raw('SalesInvoiceItem', {
    fields: ['name'],
    filters: { parent: name },
  }))
    await fyo.db.update('SalesInvoiceItem', { name: r.name, tax: OWN } as Any);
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
  const numbered = async (accountNumber: string) =>
    (await raw('Account', { fields: ['name'], filters: { accountNumber } }))[0]
      .name as string;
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
  await fyo.doc
    .getNewDoc('Tax', {
      name: OWN,
      details: [{ account: await numbered('1331'), rate: 10 }],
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
      /Set Cup's tax to VAT-10-OUT.*ring it up again here with the same lines, day and payments/.test(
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

test('261 till: cleanup', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
  t.pass('closed');
});
