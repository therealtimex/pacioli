/**
 * Issue 261, parts B and C: a line on the other side's tax, on an order, a
 * quote, a bill or a sale; the packs' own templates and a company's own, which
 * no one refused. Refused at the save, the request, the approval and in a
 * batch; whatever was right stays allowed, and nothing from before the update
 * is left without a way out: each one is run to its end. Synthetic companies.
 */
import type { Fyo } from 'fyo';
import * as wrongSide from 'models/baseModels/Tax/wrongSide';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setPurchaseOrderApprovalAbove } from '../selfApproval';

const APPROVER_TOKEN = 'test-approver-token-wrong-side-261';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const opened: Fyo[] = [];

interface Company {
  fyo: Fyo;
  location: string;
  write: (tool: string, input: Record<string, unknown>) => Promise<Any>;
  /** The answer, or the refusal as { refused, message, details }. */
  attempt: (tool: string, input: Record<string, unknown>) => Promise<Any>;
}

async function company(country: string): Promise<Company> {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  opened.push(fyo);
  const options = await resolveSetupWizardOptions(fyo, {
    country,
    companyName: `Synthetic 261 ${country}`,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const write: Company['write'] = async (tool, input) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `wrong-side-261-${++seq}`,
        agentId: 'wrong-side-agent',
        reason: 'issue 261 test',
        ...input,
      })
    ).result as Any;
  const attempt: Company['attempt'] = async (tool, input) => {
    try {
      return await write(tool, input);
    } catch (err) {
      if (!(err instanceof AgentToolError)) throw err;
      return { refused: err.code, message: err.message, details: err.details };
    }
  };
  await write('create_party', { name: 'Supplier A', role: 'Supplier' });
  await write('create_party', { name: 'Customer A', role: 'Customer' });
  return {
    fyo,
    location: fyo.singles.InventorySettings!.defaultLocation as string,
    write,
    attempt,
  };
}

async function item(c: Company, name: string, tax: string | null) {
  const leaf = async (rootType: string) =>
    (
      (await c.fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup: false },
      })) as { name: string }[]
    )[0].name;
  await c.write('create_item', {
    name,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await leaf('Income'),
    expenseAccount: await leaf('Expense'),
    tax,
    trackItem: false,
  });
}

async function post(c: Company, schemaName: string, name: string) {
  const req = await c.write('request_approval', { schemaName, name });
  await decideApproval(
    c.fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  await c.write('submit_document', { schemaName, name });
}

type Row = [account: string, rate: number, paymentAccount?: string];
const template = async (c: Company, name: string, rows: Row[]) => {
  await c.fyo.doc
    .getNewDoc('Tax', {
      name,
      details: rows.map(([account, rate, payment_account]) => ({
        account,
        rate,
        ...(payment_account ? { payment_account } : {}),
      })),
    })
    .sync();
  return name;
};
const account = async (c: Company, accountNumber: string) =>
  (
    (await c.fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber },
    })) as { name: string }[]
  )[0].name;

/** Before the update: nothing refused such a tax. */
async function asBefore<T>(call: () => Promise<T>): Promise<T> {
  const { wrongSideOf, wrongSidesOf, assertTaxSides } = wrongSide;
  Object.assign(wrongSide, {
    wrongSideOf: () => Promise.resolve(null),
    wrongSidesOf: () => Promise.resolve([]),
    assertTaxSides: () => Promise.resolve(),
  });
  try {
    return await call();
  } finally {
    Object.assign(wrongSide, { wrongSideOf, wrongSidesOf, assertTaxSides });
  }
}

const line = (name: string, tax: string | null, quantity = 1) => ({
  item: name,
  quantity,
  rate: '1000000',
  tax,
});
const bill = (tax: string | null, more = {}) => ({
  party: 'Supplier A',
  date: '2026-12-10',
  items: [line('Thing', tax)],
  ...more,
});
const sale = (tax: string | null, more = {}) => ({
  ...bill(tax, more),
  party: 'Customer A',
});
const decide = (c: Company, id: string, decision = 'approve') =>
  decideApproval(
    c.fyo,
    id,
    {
      decision,
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    } as Any,
    APPROVER_TOKEN
  );
const refused = async (call: () => Promise<unknown>) => {
  try {
    await call();
    return null;
  } catch (err) {
    if (!(err instanceof AgentToolError)) throw err;
    return err as Any;
  }
};
const approval = async (c: Company, id: string) => {
  const { payload } = (await handleApprovalsRequest(
    {
      method: 'GET',
      id,
      query: {},
      body: undefined,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => c.fyo }
  )) as Any;
  return payload.approval ?? payload;
};
/** The VAT account rows of a posted document: debit less credit. */
const vat = async (c: Company, name: string) => {
  const out: Record<string, number> = {};
  for (const r of (await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name },
  })) as Any[]) {
    const number = /^(1331|33311|33312)/.exec(r.account)?.[1];
    if (number)
      out[number] =
        (out[number] ?? 0) + Number(r.debit ?? 0) - Number(r.credit ?? 0);
  }
  return out;
};

let tokenBefore: string | undefined;
let vn: Company;
const OWN_OUT = 'Own 10 on 33311';
const OWN_IN = 'Own 10 on 1331';
const RETURNED = /If this is a customer's own invoice for goods they returned/;

test('261 B, C: setup, Vietnam', async (t) => {
  tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  vn = await company('Vietnam');
  await item(vn, 'Thing', 'VAT-10-OUT');
  await item(vn, 'Other', 'VAT-10-IN');
  await template(vn, OWN_OUT, [[await account(vn, '33311'), 10]]);
  await template(vn, OWN_IN, [[await account(vn, '1331'), 10]]);
  await template(vn, 'Own 7', [[await account(vn, '33311'), 7]]);
  await template(vn, 'Reverse', [
    [await account(vn, '1331'), 10],
    [await account(vn, '33311'), -10],
  ]);
  // The sales row first, and VAT owed only: neither is a tax for sales.
  await template(vn, 'Reverse 2', [
    [await account(vn, '33311'), -10],
    [await account(vn, '1331'), 10],
  ]);
  await template(vn, 'Owed', [[await account(vn, '33311'), -10]]);
  // Not 33312: refused since issue 403.
  await template(vn, 'Duty', [[await account(vn, '3333'), 10]]);
  await template(vn, 'Held', [
    [await account(vn, '1388'), 10, await account(vn, '1331')],
  ]);
  await template(vn, 'Zero', [[await account(vn, '33311'), 0]]);
  t.pass('a shop with templates of its own');
});

test('261 B: an order and a quote refuse the other side at the save', async (t) => {
  for (const [tool, input, takes, words] of [
    [
      'create_draft_purchase_order',
      bill('VAT-10-OUT'),
      'VAT-10-IN',
      "Line 1's tax, VAT-10-OUT, is for sales, and this is a purchase order. Use VAT-10-IN. Nothing was saved.",
    ],
    [
      'create_draft_purchase_order',
      bill(OWN_OUT),
      'VAT-10-IN',
      `Line 1's tax, ${OWN_OUT}, is for sales, and this is a purchase order. Use VAT-10-IN. Nothing was saved.`,
    ],
    [
      'create_draft_sales_order',
      sale(OWN_IN),
      'VAT-10-OUT',
      `Line 1's tax, ${OWN_IN}, is for purchases, and this is a sales order. Use VAT-10-OUT. Nothing was saved.`,
    ],
    [
      'create_draft_quote',
      sale('VAT-8-IN'),
      'VAT-8-OUT',
      "Line 1's tax, VAT-8-IN, is for purchases, and this is a quote. Use VAT-8-OUT. Nothing was saved.",
    ],
  ] as const) {
    const r = await vn.attempt(tool, input as Any);
    t.equal(r.message, words, `${tool}: ${String(r.message)}`);
    t.deepEqual(
      [r.details?.field, r.details?.coreCode, r.details?.takes],
      ['items[0].tax', 'VAT_TEMPLATE_WRONG_SIDE', takes],
      'on the line, with what to use'
    );
  }
  for (const [tool, input] of [
    ['create_draft_purchase_order', bill('VAT-10-IN')],
    ['create_draft_purchase_order', bill('Reverse')],
    ['create_draft_purchase_order', bill('Duty')],
    ['create_draft_sales_order', sale(OWN_OUT)],
    ['create_draft_quote', sale('VAT-10-OUT')],
  ] as const) {
    const r = await vn.attempt(tool, input as Any);
    t.ok(r.name, `${tool} on ${String(input.items[0].tax)}: saved`);
  }
});

test('261 B: a line with no tax: the right side is suggested', async (t) => {
  const { items } = bill(null);
  for (const [tool, party, name, takes] of [
    ['create_draft_purchase_order', 'Supplier A', 'Thing', 'VAT-10-IN'],
    ['create_draft_sales_order', 'Customer A', 'Other', 'VAT-10-OUT'],
  ]) {
    const r = await vn.attempt(tool, {
      ...bill(null),
      party,
      items: [{ ...items[0], item: name }],
    });
    t.ok(
      String(r.message).includes(`pass tax: "${takes}"`),
      `${tool}: ${String(r.message)}`
    );
  }
});

test('261 B: an amendment, by the lines it sets', async (t) => {
  const order = await vn.write(
    'create_draft_purchase_order',
    bill('VAT-10-IN')
  );
  await vn.write('confirm_order', { order: order.name });
  const [first] = order.items ?? order.lines;
  const amend = (lines: Any[]) =>
    vn.attempt('amend_order', { order: order.name, lines });
  const set = await amend([
    { orderItem: first.orderItem ?? first.name, tax: 'VAT-10-OUT' },
  ]);
  t.ok(
    /VAT-10-OUT, is for sales.*Nothing was saved/.test(set.message),
    String(set.message)
  );
  const added = await amend([{ item: 'Thing', quantity: 1, rate: '5000' }]);
  t.ok(
    /No tax was given for the line, so it took Thing's\. Nothing was saved/.test(
      added.message
    ),
    `a new line with no tax says whose it is: ${String(added.message)}`
  );
  const given = await amend([
    { item: 'Thing', quantity: 1, rate: '5000', tax: 'VAT-10-IN' },
  ]);
  t.notOk(given.refused, `with its tax, it is added ${given.message ?? ''}`);
});

test('261 B: an old order is never stuck', async (t) => {
  const make = () =>
    asBefore(() => vn.write('create_draft_purchase_order', bill(OWN_OUT)));
  const draft = await make();
  const r = await vn.attempt('confirm_order', { order: draft.name });
  t.ok(/is for sales/.test(r.message), `a draft isn't confirmed: ${r.message}`);
  await vn.write('update_draft_order', { name: draft.name, ...bill(OWN_IN) });
  await vn.write('confirm_order', { order: draft.name });
  t.pass('corrected, it is');

  const open = await make();
  await asBefore(() => vn.write('confirm_order', { order: open.name }));
  const [first] = open.items ?? open.lines;
  const more = await vn.attempt('amend_order', {
    order: open.name,
    lines: [{ orderItem: first.orderItem ?? first.name, quantity: 3 }],
  });
  t.notOk(more.refused, `another change is allowed ${more.message ?? ''}`);
  const made = await vn.write('draft_invoice_from_order', {
    order: open.name,
    date: '2026-12-10',
  });
  t.equal(
    made.taxChosen?.[0]?.tax,
    'VAT-10-IN',
    'its bill is on the right tax'
  );
  await vn.write('discard_draft', {
    schemaName: 'PurchaseInvoice',
    name: made.draft.name,
  });
  await vn.write('close_order', { order: open.name });
  const gone = await make();
  await asBefore(() => vn.write('confirm_order', { order: gone.name }));
  await vn.write('cancel_order', { order: gone.name });
  t.pass('one is closed, one cancelled');
});

test('261 B: an old quote', async (t) => {
  const quote = await asBefore(() =>
    vn.write('create_draft_quote', sale(OWN_IN))
  );
  const convert = () =>
    vn.attempt('convert_quote_to_order', {
      quote: quote.name,
      date: '2026-12-11',
    });
  const r = await convert();
  t.ok(
    /is for purchases, and this is a sales order.*correct the quote with update_draft_quote/i.test(
      r.message
    ),
    `its order: ${r.message}`
  );
  const invoice = await vn.write('convert_quote_to_invoice', {
    quote: quote.name,
    date: '2026-12-11',
    lineTaxes: [{ line: 1, tax: 'VAT-10-OUT' }],
  });
  t.equal(
    invoice.items?.[0]?.tax ?? invoice.invoice?.items[0].tax,
    'VAT-10-OUT',
    'its invoice, the tax stated'
  );
  await vn.write('update_draft_quote', {
    name: quote.name,
    ...sale('VAT-10-OUT'),
  });
  t.notOk((await convert()).refused, 'corrected, its order is made');
});

test('261 B: a purchase order waiting for its sign-off', async (t) => {
  await setPurchaseOrderApprovalAbove(vn.fyo, {
    value: '100',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'sign-off above 100',
  });
  const ask = (name: string) =>
    vn.attempt('request_approval', {
      schemaName: 'PurchaseOrder',
      name,
      action: 'confirm',
    });
  const order = await asBefore(() =>
    vn.write('create_draft_purchase_order', bill('VAT-10-OUT'))
  );
  const r = await ask(order.name);
  t.ok(
    /purchase order. Use VAT-10-IN.*No approval was requested/.test(r.message),
    `not asked for: ${r.message}`
  );
  const waiting = await asBefore(() => ask(order.name));
  const id = waiting.approval.id as string;
  const mark = (await approval(vn, id)).vatWrongSide;
  t.deepEqual(
    [mark?.kind, mark?.side, mark?.takes],
    ['order', 'purchase', 'VAT-10-IN'],
    'one that waits opens, and says it is a purchase'
  );
  const no = await refused(() => decide(vn, id));
  t.ok(
    /Reject it, and your agent drafts it again with VAT-10-IN/.test(
      no?.message
    ),
    `not approved: ${String(no?.message)}`
  );
  await decide(vn, id, 'reject');
  await vn.write('update_draft_order', {
    name: order.name,
    ...bill('VAT-10-IN'),
  });
  const again = await ask(order.name);
  await decide(vn, again.approval.id);
  await vn.write('confirm_order', { order: order.name });
  t.pass('rejected, corrected, asked for again, approved and confirmed');
});

test('261 C: a bill or a sale on an own template of the other side', async (t) => {
  const b = await vn.attempt('create_draft_purchase_invoice', bill(OWN_OUT));
  const on33311 = await account(vn, '33311');
  t.ok(
    String(b.message).startsWith(
      `Line 1's tax, ${OWN_OUT}, posts to ${on33311}, the VAT on sales. The VAT return would then leave this VAT out of [24]. Use VAT-10-IN.`
    ) && RETURNED.test(b.message),
    `a bill: ${String(b.message)}`
  );
  const s = await vn.attempt('create_draft_sales_invoice', sale(OWN_IN));
  t.ok(
    /the VAT on purchases\. The VAT return would then leave this sale out\. Use VAT-10-OUT\./.test(
      s.message
    ) && !RETURNED.test(s.message),
    `a sale: ${String(s.message)}`
  );
  const seven = await vn.attempt(
    'create_draft_purchase_invoice',
    bill('Own 7')
  );
  t.ok(
    /Use one of VAT-0-IN, .*VAT-10-IN/.test(seven.message) &&
      !/Own|Held|Import/.test(String(seven.details?.fits)),
    `no such rate: Pacioli's own to choose from: ${String(seven.message)}`
  );
  for (const tax of [
    'Reverse',
    'Reverse 2',
    'Owed',
    'Duty',
    'Held',
    'Zero',
    OWN_IN,
    'VAT-10-IN',
  ]) {
    const ok = await vn.attempt('create_draft_purchase_invoice', bill(tax));
    t.ok(ok.name, `a bill on ${tax}: saved ${ok.message ?? ''}`);
    await post(vn, 'PurchaseInvoice', ok.name);
  }
  const own = await vn.write('create_draft_sales_invoice', sale(OWN_OUT));
  await post(vn, 'SalesInvoice', own.name);
  t.deepEqual(await vat(vn, own.name), { 33311: -100000 }, 'a sale on 33311');
});

test('261 C: an account with no number goes by the group above it', async (t) => {
  const child = 'VAT on vans';
  await vn.fyo.doc
    .getNewDoc('Account', {
      name: child,
      parentAccount: await account(vn, '133'),
      rootType: 'Asset',
      accountType: 'Tax',
      isGroup: false,
    })
    .sync();
  const tax = await template(vn, 'Own child', [[child, 10]]);
  const s = await vn.attempt('create_draft_sales_invoice', sale(tax));
  t.ok(
    String(s.message).startsWith(
      `Line 1's tax, ${tax}, posts to ${child}, the VAT on purchases.`
    ),
    String(s.message)
  );
});

test('261 C: a draft from before, asked for, waiting and approved', async (t) => {
  const make = async () =>
    (
      await asBefore(() =>
        vn.write('create_draft_purchase_invoice', bill(OWN_OUT))
      )
    ).name as string;
  const ask = (name: string) =>
    vn.attempt('request_approval', { schemaName: 'PurchaseInvoice', name });
  const askBatch = (name: string) =>
    vn.attempt('request_batch_approval', {
      documents: [{ schemaName: 'PurchaseInvoice', name }],
    });
  let name = await make();
  const r = await ask(name);
  t.ok(
    /Update the draft's line 1 to VAT-10-IN, then ask again\..*No approval was requested/.test(
      r.message
    ) && RETURNED.test(r.message),
    `not asked for: ${r.message}`
  );
  const inBatch = await askBatch(name);
  t.ok(/line 1 to VAT-10-IN/.test(inBatch.message), 'nor in a batch');

  const single = (await asBefore(() => ask(name))).approval.id as string;
  const mark = (await approval(vn, single)).vatWrongSide;
  t.deepEqual(
    [mark?.kind, mark?.takes, mark?.customerReturn],
    ['ownVat', 'VAT-10-IN', true],
    'one that waits opens, marked'
  );
  const no = await refused(() => decide(vn, single));
  t.equal(no?.details?.reason, 'VAT_TEMPLATE_WRONG_SIDE', 'not approved');
  await decide(vn, single, 'reject');
  t.pass('rejected');

  // A rejected draft isn't asked for again unchanged: the next one.
  name = await make();
  const batch = (await asBefore(() => askBatch(name))).batch.id as string;
  const decideIt = (decision: string) =>
    decideBatch(
      vn.fyo,
      batch,
      {
        decision,
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      } as Any,
      APPROVER_TOKEN
    );
  t.equal(
    (await refused(() => decideIt('approve')))?.details?.reason,
    'VAT_TEMPLATE_WRONG_SIDE',
    'a batch: not approved'
  );
  await decideIt('reject');

  name = await make();
  const asked = await asBefore(() => ask(name));
  t.notOk(asked.refused, `asked for again ${asked.message ?? ''}`);
  const approved = asked.approval.id as string;
  await asBefore(() => decide(vn, approved));
  const submit = () =>
    vn.attempt('submit_document', { schemaName: 'PurchaseInvoice', name });
  const stopped = await submit();
  t.ok(/the VAT on sales/.test(stopped.message), 'approved: it does not post');
  await vn.write('update_draft_invoice', {
    schemaName: 'PurchaseInvoice',
    name,
    ...bill('VAT-10-IN'),
  });
  t.ok((await submit()).refused, 'changed: not under the old approval');
  await post(vn, 'PurchaseInvoice', name);
  t.deepEqual(await vat(vn, name), { 1331: 100000 }, 'corrected and approved');
});

test('261 C: posted before the update: paid, returned and cancelled', async (t) => {
  const posted = async () => {
    const { name } = await asBefore(async () => {
      const b = await vn.write('create_draft_purchase_invoice', bill(OWN_OUT));
      await post(vn, 'PurchaseInvoice', b.name);
      return b;
    });
    return name as string;
  };
  const cancel = async (schemaName: string, name: string) => {
    const req = await vn.write('request_approval', {
      schemaName,
      name,
      action: 'cancel',
    });
    await decide(vn, req.approval.id);
    await vn.write('cancel_document', { schemaName, name });
  };
  const returned = await posted();
  const note = await vn.attempt('create_draft_credit_note', {
    invoiceType: 'PurchaseInvoice',
    invoice: returned,
    date: '2026-12-12',
    returnReason: 'broken',
  });
  t.notOk(note.refused, `a debit note mirrors it ${note.message ?? ''}`);
  await post(vn, 'PurchaseInvoice', note.name);
  t.deepEqual(await vat(vn, note.name), { 33311: -100000 }, 'on its account');
  const other = await vn.fyo.doc.getDoc('PurchaseInvoice', await posted());
  const wrong = (await (other as Any).getReturnDoc()) as Any;
  await wrong.items[0].set('tax', 'VAT-10-OUT');
  const err = await wrong.sync().catch((e: Error) => e);
  t.ok(
    /VAT-10-OUT, the sales template/.test(String(err?.message)),
    'but on no other tax of that side'
  );

  const paid = await posted();
  const [bank] = (await vn.fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Cash', isGroup: false },
  })) as { name: string }[];
  const pay = await vn.attempt('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: paid,
    date: '2026-12-12',
    amount: '1100000',
    paymentMethod: 'Cash',
    cashAccount: bank.name,
  });
  const payment = pay.payment?.name ?? pay.name;
  t.ok(payment, `paid ${pay.message ?? ''}`);
  if (payment) {
    await post(vn, 'Payment', payment);
    await cancel('Payment', payment);
  }
  await cancel('PurchaseInvoice', paid);
  t.deepEqual(await vat(vn, paid), { 33311: 0 }, 'cancelled: nothing is left');
});

test("261 C: a customer's own invoice for a return: the credit note", async (t) => {
  const sold = await vn.write('create_draft_sales_invoice', {
    ...sale('VAT-10-OUT'),
    items: [{ ...line('Thing', 'VAT-10-OUT', 10), rate: '100000' }],
  });
  await post(vn, 'SalesInvoice', sold.name);
  const note = await vn.write('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice: sold.name,
    date: '2026-12-12',
    returnReason: 'the customer returned goods, on their own invoice',
    lines: [{ item: 'Thing', quantity: 2 }],
  });
  await post(vn, 'SalesInvoice', note.name);
  t.deepEqual(
    await vat(vn, note.name),
    { 33311: 20000 },
    'lowers the VAT owed'
  );
});

test('261 C: a recurring bill refused for its tax stays due, drafted once', async (t) => {
  const { party, items } = bill(OWN_OUT);
  const body = (tax: string) => ({ party, items: [{ ...items[0], tax }] });
  const name = 'Monthly bill';
  const make = () =>
    vn.attempt('create_recurring_template', {
      name,
      documentType: 'PurchaseInvoice',
      body: body(OWN_OUT),
      frequency: 'monthly',
      dayOfMonth: 5,
      startDate: '2026-11-05',
    });
  const now = await make();
  t.ok(
    now.refused && !/stays due/.test(now.message),
    `a new one is refused: ${now.message}`
  );
  await asBefore(make);
  const run = () => vn.write('draft_due_recurring', { asOf: '2026-12-10' });
  const first = await run();
  t.deepEqual(
    [first.drafted, first.skipped?.map((x: Any) => [x.period, x.code])],
    [
      [],
      [
        ['2026-11-05', 'VAT_TEMPLATE_WRONG_SIDE'],
        ['2026-12-05', 'VAT_TEMPLATE_WRONG_SIDE'],
      ],
    ],
    'both months refused'
  );
  t.ok(
    /stays due until it is drafted: change the tax of line 1 to VAT-10-IN with update_recurring_template/.test(
      first.skipped?.[0]?.message
    ),
    String(first.skipped?.[0]?.message)
  );
  await vn.write('update_recurring_template', {
    name,
    body: body('VAT-10-IN'),
  });
  const second = await run();
  t.deepEqual(
    second.drafted.map((x: Any) => x.period),
    ['2026-11-05', '2026-12-05'],
    'the template corrected: both are drafted'
  );
  t.deepEqual((await run()).drafted, [], 'and only once');
});

test('261 B, C: Singapore', async (t) => {
  const sg = await company('Singapore');
  await item(sg, 'Thing', null);
  await template(sg, 'Own out', [['GST-Output', 9]]);
  await template(sg, 'Own customer accounting', [
    ['GST-Input', 9],
    ['GST-Output', -9],
  ]);
  const own = await sg.attempt(
    'create_draft_purchase_invoice',
    bill('Own out')
  );
  t.ok(
    /posts to GST-Output, the GST on sales\. The GST return would then be wrong\. Use one of .*NR/.test(
      own.message
    ) && !RETURNED.test(own.message),
    `an own template: ${own.message}`
  );
  const code = await sg.attempt('create_draft_purchase_order', bill('ZR'));
  t.ok(
    /ZR, is for sales, and this is a purchase order/.test(code.message),
    `an order on a code: ${code.message}`
  );
  const both = await sg.attempt(
    'create_draft_purchase_invoice',
    bill('Own customer accounting')
  );
  t.ok(both.name, `both sides: saved ${both.message ?? ''}`);
  // The request and the approval read the codes too, not only the save.
  await sg.fyo.db.update('PurchaseInvoiceItem', {
    name: ((await sg.fyo.doc.getDoc('PurchaseInvoice', both.name)) as Any)
      .items[0].name,
    tax: 'ZR',
  } as Any);
  sg.fyo.doc.removeFromCache('PurchaseInvoice', both.name);
  const asked = await sg.attempt('request_approval', {
    schemaName: 'PurchaseInvoice',
    name: both.name,
  });
  t.ok(
    /ZR, is a code for sales\. On a purchase, use one of/.test(asked.message),
    `an old draft on a code: ${asked.message}`
  );
  const old = await asBefore(async () => {
    const b = await sg.write('create_draft_purchase_invoice', bill('Own out'));
    await post(sg, 'PurchaseInvoice', b.name);
    return b.name as string;
  });
  const note = await sg.attempt('create_draft_credit_note', {
    invoiceType: 'PurchaseInvoice',
    invoice: old,
    date: '2026-12-12',
    returnReason: 'broken',
  });
  t.notOk(note.refused, `a note mirrors its bill ${note.message ?? ''}`);
});

test('261 B, C: a country whose templates have no side', async (t) => {
  const uk = await company('United Kingdom');
  await item(uk, 'Thing', null);
  await uk.write('create_account', {
    name: 'VAT Control',
    parentAccount: 'Duties and Taxes',
    isGroup: false,
  });
  await template(uk, 'Own UK', [['VAT Control', 20]]);
  for (const [tool, input] of [
    ['create_draft_purchase_invoice', bill('Own UK')],
    ['create_draft_sales_invoice', sale('Own UK')],
    ['create_draft_purchase_order', bill('Own UK')],
  ] as const) {
    const r = await uk.attempt(tool, input as Any);
    t.ok(r.name, `${tool}: as before ${r.message ?? ''}`);
  }
});

test('261 B, C: cleanup', async (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  for (const fyo of opened) await fyo.close();
  t.pass('closed');
});
