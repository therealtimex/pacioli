/**
 * Issue 261, part A: the invoice drafted from a receipt or a shipment takes
 * the tax agreed on its order's line, not the item's, and says so when the
 * two differ. It took the item's without a word: an order at 8% for an item
 * at 10% was billed at 10%. The end of Vietnam's 8% stays issue 258's rule.
 * Synthetic companies.
 */
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-order-tax-261';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;

interface Company {
  fyo: Fyo;
  location: string;
  write: (tool: string, input: Record<string, unknown>) => Promise<Any>;
  /** The answer, or the refusal as { refused, message, details }. */
  attempt: (tool: string, input: Record<string, unknown>) => Promise<Any>;
}

async function company(country: string): Promise<Company> {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    country,
    companyName: `Synthetic 261 ${country}`,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const write: Company['write'] = async (tool, input) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `order-tax-261-${++seq}`,
        agentId: 'order-tax-agent',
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
  const [income] = (await c.fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Income', isGroup: false },
  })) as { name: string }[];
  await c.write('create_item', {
    name,
    for: 'Both',
    itemType: 'Product',
    incomeAccount: income.name,
    tax,
    trackItem: true,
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

interface Deal {
  /** Each line's item and the tax agreed on the order. */
  lines: [string, string | null][];
  moved?: string;
  billed?: string;
  lineTaxes?: { line: number; tax: string | null }[];
}

/** Goods moved on an order, `moved`, and the invoice drafted from them. */
async function deal(c: Company, side: 'bill' | 'sale', d: Deal) {
  const bill = side === 'bill';
  const { lines, moved = '2026-12-10', billed = moved, lineTaxes } = d;
  const order = await c.write(
    bill ? 'create_draft_purchase_order' : 'create_draft_sales_order',
    {
      party: bill ? 'Supplier A' : 'Customer A',
      date: '2026-12-01',
      items: lines.map(([name, tax]) => ({
        item: name,
        quantity: 5,
        rate: '100000',
        tax,
      })),
    }
  );
  await c.write('confirm_order', { order: order.name });
  const { draft } = await c.write(
    bill ? 'draft_receipt_from_order' : 'draft_shipment_from_order',
    { order: order.name, location: c.location, date: moved }
  );
  await post(c, bill ? 'PurchaseReceipt' : 'Shipment', draft.name as string);
  const made = await c.attempt(
    bill ? 'draft_invoice_from_receipt' : 'draft_invoice_from_shipment',
    {
      [bill ? 'receipt' : 'shipment']: draft.name,
      date: billed,
      ...(lineTaxes ? { lineTaxes } : {}),
    }
  );
  return { made, order: order.name as string, moved: draft.name as string };
}

/** The lines' taxes and what is said of them; or why it was refused. */
const got = (r: Any) =>
  r.refused
    ? (r.details?.lines ?? []).map((l: Any) => l.reason)
    : [
        r.items.map((l: Any) => l.tax),
        (r.taxChosen ?? []).map((x: Any) => x.from),
      ];

let tokenBefore: string | undefined;
let vn: Company;

test('261 A: setup, Vietnam', async (t) => {
  tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  vn = await company('Vietnam');
  for (const [name, tax] of [
    ['Buy 10', 'VAT-10-IN'],
    ['Buy 8', 'VAT-8-IN'],
    ['Sell 10', 'VAT-10-OUT'],
    ['Sell 8', 'VAT-8-OUT'],
    ['No tax', null],
  ] as const)
    await item(vn, name, tax);
  const stock = await vn.write('create_draft_purchase_receipt', {
    party: 'Supplier A',
    date: '2026-11-30',
    items: ['Buy 10', 'Sell 10', 'Sell 8', 'No tax'].map((name) => ({
      item: name,
      quantity: 500,
      location: vn.location,
      rate: '100000',
    })),
  });
  await post(vn, 'PurchaseReceipt', stock.name as string);
  t.ok(vn.location, 'a shop, with goods to sell');
});

test("261 A: a bill takes the order's tax, line by line", async (t) => {
  const { made, order } = await deal(vn, 'bill', {
    lines: [
      ['Buy 10', 'VAT-8-IN'],
      ['Buy 8', 'VAT-8-IN'],
      ['No tax', 'VAT-10-IN'],
    ],
  });
  t.deepEqual(
    got(made),
    [
      ['VAT-8-IN', 'VAT-8-IN', 'VAT-10-IN'],
      ['orderDiffers', 'orderOnly'],
    ],
    'the order decides; the line where both agree has no word'
  );
  t.deepEqual(
    made.taxChosen?.map((x: Any) => x.note),
    [
      `Line 1, Buy 10: VAT-8-IN, as on order ${order}. The item's tax is VAT-10-IN. Check it against the supplier's invoice.`,
      `Line 3, No tax: VAT-10-IN, as on order ${order}. The item has no tax. Check it against the supplier's invoice.`,
    ],
    'both taxes named, and what to check'
  );
  t.equal(
    Number(made.grandTotal),
    1_500_000 + 40_000 + 40_000 + 50_000,
    'the VAT is the one agreed'
  );
});

test('261 A: a tax stated from the invoice wins, and is no choice', async (t) => {
  const { made } = await deal(vn, 'bill', {
    lines: [['Buy 10', 'VAT-8-IN']],
    lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
  });
  t.deepEqual(got(made), [['VAT-10-IN'], []], 'as stated, nothing said');
});

test('261 A: an order line without a tax', async (t) => {
  // The tools refuse it over an item's default: an order from before.
  const { made, order, moved } = await deal(vn, 'bill', {
    lines: [
      ['No tax', null],
      ['Buy 10', 'VAT-10-IN'],
    ],
  });
  t.deepEqual(got(made), [[null, 'VAT-10-IN'], []], 'neither has one: none');
  const [line] = (await vn.fyo.db.getAllRaw('PurchaseOrderItem', {
    fields: ['name'],
    filters: { parent: order, item: 'Buy 10' },
  })) as { name: string }[];
  await vn.fyo.db.update('PurchaseOrderItem', { name: line.name, tax: '' });
  await vn.write('discard_draft', {
    schemaName: 'PurchaseInvoice',
    name: made.name,
  });
  const again = await vn.attempt('draft_invoice_from_receipt', {
    receipt: moved,
  });
  t.deepEqual(
    got(again),
    [[null, 'VAT-10-IN'], ['itemOrderNone']],
    "the item's, and said"
  );
  t.equal(
    again.taxChosen?.[0]?.note,
    `Line 2, Buy 10: VAT-10-IN, the item's tax. Order ${order} has no tax on this line. Check it against the supplier's invoice.`,
    'not as if it were settled'
  );
});

test('261 A: a bill dated after the 8% ended', async (t) => {
  const december = await deal(vn, 'bill', {
    lines: [['Buy 10', 'VAT-8-IN']],
    billed: '2027-01-05',
  });
  t.deepEqual(
    got(december.made),
    [['VAT-8-IN'], ['orderDiffers']],
    "goods received in December: the order's 8%, as the supplier's invoice"
  );
  t.ok(december.made.vatCut, "with issue 258's warning");
  const { made, order } = await deal(vn, 'bill', {
    lines: [['Buy 10', 'VAT-8-IN']],
    moved: '2027-01-04',
    billed: '2027-01-05',
  });
  t.deepEqual(
    got(made),
    [['VAT-10-IN'], ['itemCutEnded']],
    "received in January: the item's 10%"
  );
  t.equal(
    made.taxChosen?.[0]?.note,
    `Line 1, Buy 10: VAT-10-IN, the item's tax. Order ${order} says VAT-8-IN, but the goods were received on 2027-01-04, after the 8% rate ended on 2026-12-31. If the supplier's invoice shows 8%, call again with lineTaxes.`,
    "why not the order's 8%"
  );
  const late = { moved: '2027-01-04', billed: '2027-01-05' };
  const stated = await deal(vn, 'bill', {
    lines: [['Buy 10', 'VAT-8-IN']],
    ...late,
    lineTaxes: [{ line: 1, tax: 'VAT-8-IN' }],
  });
  t.deepEqual(got(stated.made), [['VAT-8-IN'], []], '8% on the paper: used');
  const both = await deal(vn, 'bill', {
    lines: [['Buy 8', 'VAT-8-IN']],
    ...late,
  });
  t.deepEqual(got(both.made), [['VAT-8-IN'], []], 'the item on 8% too: kept');
  t.ok(both.made.vatCut, 'with the warning');
  const none = await deal(vn, 'bill', {
    lines: [['No tax', 'VAT-8-IN']],
    ...late,
  });
  t.deepEqual(
    got(none.made),
    ['CUT_DATE_UNKNOWN'],
    'no tax to fall back on: asked for, never a bill without VAT'
  );
});

test('261 A: the bill from the order has the tax of the one from its receipts', async (t) => {
  /** An order at 8%, its goods received on `days`, 5 units each. */
  const received = async (days: string[]) => {
    const order = await vn.write('create_draft_purchase_order', {
      party: 'Supplier A',
      date: '2026-12-01',
      items: [
        { item: 'Buy 10', quantity: 10, rate: '100000', tax: 'VAT-8-IN' },
      ],
    });
    await vn.write('confirm_order', { order: order.name });
    const orderItem = order.lines[0].orderItem as string;
    const receipts: string[] = [];
    for (const date of days) {
      const { draft } = await vn.write('draft_receipt_from_order', {
        order: order.name,
        location: vn.location,
        date,
        lines: [{ orderItem, quantity: 5 }],
      });
      await post(vn, 'PurchaseReceipt', draft.name as string);
      receipts.push(draft.name as string);
    }
    return { order: order.name as string, orderItem, receipts };
  };
  /** The tax and the reason on a bill made from the order. */
  const fromOrder = async (
    o: { order: string; orderItem: string },
    quantity: number
  ) => {
    const r = await vn.attempt('draft_invoice_from_order', {
      order: o.order,
      date: '2027-01-05',
      lines: [{ orderItem: o.orderItem, quantity }],
    });
    if (r.refused) return { on: [r.message], note: '', name: '', cut: null };
    const [row] = (await vn.fyo.db.getAllRaw('PurchaseInvoiceItem', {
      fields: ['tax'],
      filters: { parent: r.draft.name },
    })) as { tax: string }[];
    return {
      on: [row.tax, ...(r.taxChosen ?? []).map((x: Any) => x.from)],
      note: r.taxChosen?.[0]?.note as string,
      name: r.draft.name as string,
      cut: r.vatCut,
    };
  };
  const fromReceipt = async (receipt: string) => {
    const r = await vn.attempt('draft_invoice_from_receipt', {
      receipt,
      date: '2027-01-05',
    });
    return got(r)[0];
  };

  const december = await received(['2026-12-30']);
  const early = await fromOrder(december, 5);
  t.deepEqual(early.on, ['VAT-8-IN'], 'December goods: 8%, nothing chosen');
  t.ok(early.cut, "with issue 258's warning");
  const again = await received(['2026-12-30']);
  t.deepEqual(
    await fromReceipt(again.receipts[0]),
    ['VAT-8-IN'],
    'and from the receipt'
  );

  const january = await received(['2027-01-04']);
  const late = await fromOrder(january, 5);
  t.deepEqual(late.on, ['VAT-10-IN', 'itemCutEnded'], 'January goods: 10%');
  const { approval } = await vn.write('request_approval', {
    schemaName: 'PurchaseInvoice',
    name: late.name,
  });
  t.equal(
    approval.taxChosen?.[0]?.note,
    late.note,
    'and the approver reads it'
  );

  const apart = await received(['2026-12-30', '2027-01-04']);
  t.deepEqual(
    [
      await fromReceipt(apart.receipts[1]),
      await fromReceipt(apart.receipts[0]),
    ],
    [['VAT-10-IN'], ['VAT-8-IN']],
    'both sides of 31 December, a bill each: each by its own receipt'
  );
  const together = await received(['2026-12-30', '2027-01-04']);
  const first = await fromOrder(together, 5);
  const rest = await fromOrder(together, 5);
  t.deepEqual(
    [first.on, rest.on],
    [['VAT-8-IN'], ['VAT-10-IN', 'itemCutEnded']],
    'made from the order in parts: the same'
  );
  const whole = await fromOrder(
    await received(['2026-12-30', '2027-01-04']),
    10
  );
  t.deepEqual(whole.on, ['VAT-10-IN', 'itemCutEnded'], 'on one line: 10%');
  t.ok(
    whole.note.includes(
      '5 of 10 were received by 2026-12-31: bill those apart, at VAT-8-IN.'
    ),
    whole.note
  );

  // December's goods sent back before the bill, and sent again in January:
  // the receipt that counts is January's.
  const back = await received(['2026-12-30']);
  const came = (await vn.fyo.doc.getDoc(
    'PurchaseReceipt',
    back.receipts[0]
  )) as Any;
  const sentBack = (await came.getReturnDoc()) as Any;
  await sentBack.set('date', new Date('2026-12-31T00:00:00.000Z'));
  await sentBack.sync();
  await post(vn, 'PurchaseReceipt', sentBack.name as string);
  const { draft: sentAgain } = await vn.write('draft_receipt_from_order', {
    order: back.order,
    location: vn.location,
    date: '2027-01-04',
    lines: [{ orderItem: back.orderItem, quantity: 5 }],
  });
  await post(vn, 'PurchaseReceipt', sentAgain.name as string);
  t.deepEqual(
    (await fromOrder(back, 5)).on,
    ['VAT-10-IN', 'itemCutEnded'],
    'sent back and received again in January: 10%'
  );
  const waiting = await fromOrder(await received([]), 5);
  t.deepEqual(
    waiting.on,
    ['VAT-8-IN'],
    "not received yet: the order's, as before"
  );
  t.ok(waiting.cut, 'with the warning');
});

test("261 A: a sale over the year's end goes by its shipment", async (t) => {
  const kept = await deal(vn, 'sale', {
    lines: [['Sell 10', 'VAT-8-OUT']],
    moved: '2026-12-29',
    billed: '2027-01-05',
  });
  t.deepEqual(
    got(kept.made),
    [['VAT-8-OUT'], ['orderDiffers']],
    'shipped 29/12, order at 8%, invoiced 05/01: 8%'
  );
  t.equal(
    kept.made.taxChosen?.[0]?.note,
    `Line 1, Sell 10: VAT-8-OUT, as on order ${kept.order}. The item's tax is VAT-10-OUT. Check that it is the right rate for these goods.`,
    'said'
  );
  t.equal(
    kept.made.vatCutShipped,
    undefined,
    "and issue 258 doesn't ask whether it was at 8%"
  );
  const { approval } = await vn.write('request_approval', {
    schemaName: 'SalesInvoice',
    name: kept.made.name,
  });
  t.deepEqual(
    [
      approval.taxChosen?.map((x: Any) => x.tax),
      (approval.vatCut?.lines ?? []).filter((l: Any) => l.ended),
    ],
    [['VAT-8-OUT'], []],
    'nor does the approval say both that 8% is right and that it ended'
  );
  const late = await deal(vn, 'sale', {
    lines: [['Sell 10', 'VAT-8-OUT']],
    moved: '2027-01-04',
    billed: '2027-01-05',
  });
  t.deepEqual(
    [got(late.made), late.made.vatCutShipped],
    [[['VAT-10-OUT'], ['itemCutEnded']], undefined],
    "shipped 04/01: the item's 10%"
  );
  t.ok(
    /the 8% rate ended on 2026-12-31, and the day that counts is 2027-01-04\. Check that it is the right rate for these goods\.$/.test(
      String(late.made.taxChosen?.[0]?.note)
    ),
    late.made.taxChosen?.[0]?.note
  );
  const raised = await deal(vn, 'sale', {
    lines: [['Sell 8', 'VAT-10-OUT']],
    moved: '2027-01-04',
    billed: '2027-01-05',
  });
  t.deepEqual(
    got(raised.made),
    [['VAT-10-OUT'], ['orderDiffers']],
    'the order at 10%, the item still at 8%: 10%, not refused'
  );
});

test("261 A: an order's tax for the other side", async (t) => {
  // Such an order is no longer saved: one from before.
  const from = async (name: string, tax: string) => {
    const { made, order, moved } = await deal(vn, 'bill', {
      lines: [[name, 'VAT-10-IN']],
    });
    await vn.write('discard_draft', {
      schemaName: 'PurchaseInvoice',
      name: made.name,
    });
    const [line] = (await vn.fyo.db.getAllRaw('PurchaseOrderItem', {
      fields: ['name'],
      filters: { parent: order },
    })) as { name: string }[];
    await vn.fyo.db.update('PurchaseOrderItem', { name: line.name, tax });
    return vn.attempt('draft_invoice_from_receipt', {
      receipt: moved,
    });
  };
  t.deepEqual(
    got(await from('Buy 10', 'VAT-8-OUT')),
    [['VAT-8-IN'], ['orderCounterpart']],
    'its match for purchases, at the rate agreed'
  );
  t.deepEqual(
    got(await from('Buy 10', 'VAT-10-OUT')),
    [['VAT-10-IN'], []],
    "the match is the item's own: nothing to say"
  );
  t.deepEqual(
    got(await from('Buy 10', 'VAT-5-OUT')),
    [['VAT-10-IN'], ['itemOrderOther']],
    "none fits: the item's, and said"
  );
  t.deepEqual(
    got(await from('No tax', 'VAT-5-OUT')),
    ['KIND_OF_DEAL'],
    'no tax on the item either: asked for'
  );
});

test("261 A: a company's own template on the order", async (t) => {
  const account = async (accountNumber: string) =>
    (
      (await vn.fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber },
      })) as { name: string }[]
    )[0].name;
  await vn.write('create_tax_template', {
    name: 'Own buy 8',
    details: [{ account: await account('1331'), rate: '8' }],
  });
  await vn.write('create_tax_template', {
    name: 'Own held 10',
    details: [
      {
        account: await account('1388'),
        rate: '10',
        paymentAccount: await account('1331'),
      },
    ],
  });
  for (const [name, tax, from] of [
    ['Buy 10', 'Own buy 8', 'orderDiffers'],
    ['Buy 10', 'Own held 10', 'orderDiffers'],
    ['Sell 10', 'Own buy 8', 'order'],
  ])
    t.deepEqual(
      got((await deal(vn, 'bill', { lines: [[name, tax]] })).made),
      [[tax], [from]],
      `${name}, the order on ${tax}: the order's`
    );
});

/** An order with `orderTax` set as before the update, billed by both routes. */
const bothWays = async (
  side: 'bill' | 'sale',
  name: string,
  orderTax: string | null,
  dates: Pick<Deal, 'moved' | 'billed'> = {}
) => {
  const right = side === 'bill' ? 'VAT-10-IN' : 'VAT-10-OUT';
  const schema = side === 'bill' ? 'Purchase' : 'Sales';
  const d = await deal(vn, side, { lines: [[name, right]], ...dates });
  // Taken back, so that the order can be billed again.
  const drop = (invoice: string) =>
    vn.write('discard_draft', {
      schemaName: `${schema}Invoice`,
      name: invoice,
    });
  await drop(d.made.name as string);
  const [line] = (await vn.fyo.db.getAllRaw(`${schema}OrderItem`, {
    fields: ['name'],
    filters: { parent: d.order },
  })) as { name: string }[];
  await vn.fyo.db.update(`${schema}OrderItem`, {
    name: line.name,
    tax: orderTax,
  });
  const date = dates.billed ?? '2026-12-10';
  const goods = await vn.attempt(
    side === 'bill'
      ? 'draft_invoice_from_receipt'
      : 'draft_invoice_from_shipment',
    { [side === 'bill' ? 'receipt' : 'shipment']: d.moved, date }
  );
  if (goods.name) await drop(goods.name as string);
  const made = await vn.attempt('draft_invoice_from_order', {
    order: d.order,
    date,
  });
  if (made.refused) return { goods: got(goods), order: got(made) };
  const rows = (await vn.fyo.db.getAllRaw(`${schema}InvoiceItem`, {
    fields: ['tax'],
    filters: { parent: made.draft.name },
  })) as { tax: string }[];
  await drop(made.draft.name as string);
  return {
    goods: got(goods),
    order: [
      rows.map((r) => r.tax),
      (made.taxChosen ?? []).map((x: Any) => x.from),
    ],
  };
};

test('261 A: an order on the wrong side, its item already on the right tax', async (t) => {
  const [on33311] = (await vn.fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountNumber: '33311' },
  })) as { name: string }[];
  await vn.write('create_tax_template', {
    name: 'Own sell 10',
    details: [{ account: on33311.name, rate: '10' }],
  });
  for (const [side, name, tax, right] of [
    ['bill', 'Buy 10', 'VAT-10-OUT', 'VAT-10-IN'],
    ['bill', 'Buy 8', 'VAT-8-OUT', 'VAT-8-IN'],
    ['bill', 'Buy 10', 'Own sell 10', 'VAT-10-IN'],
    ['sale', 'Sell 10', 'VAT-10-IN', 'VAT-10-OUT'],
  ] as const)
    t.deepEqual(
      await bothWays(side, name, tax),
      { goods: [[right], []], order: [[right], ['orderCounterpart']] },
      `${side}, order on ${tax}: the item's ${right} by both routes, said where the line changes`
    );
});

test('261 A: a reverse charge or import VAT on the order', async (t) => {
  const named = async (accountNumber: string) =>
    (
      (await vn.fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber },
      })) as { name: string }[]
    )[0].name;
  for (const [name, rows] of [
    [
      'Reverse',
      [
        ['1331', 10],
        ['33311', -10],
      ],
    ],
    // Not 33312: refused since issue 403.
    ['Duty', [['3333', 10]]],
  ] as [string, [string, number][]][]) {
    const details = [];
    for (const [number, rate] of rows)
      details.push({ account: await named(number), rate });
    await vn.fyo.doc.getNewDoc('Tax', { name, details }).sync();
    t.deepEqual(
      await bothWays('bill', 'Sell 10', name),
      { goods: ['ORDER_SIDE_UNKNOWN'], order: [[name], []] },
      `${name}: the bill from the order keeps what was agreed for the line`
    );
  }
});

test("261 A: the item group's tax counts as the item's", async (t) => {
  await vn.fyo.doc
    .getNewDoc('ItemGroup', { name: 'Grouped', tax: 'VAT-10-IN' })
    .sync();
  await item(vn, 'By group', null);
  const doc = await vn.fyo.doc.getDoc('Item', 'By group');
  await doc.setAndSync('itemGroup', 'Grouped');
  t.deepEqual(
    (await bothWays('bill', 'By group', null)).order,
    [['VAT-10-IN'], ['itemOrderNone']],
    'an order line with no tax'
  );
});

test("261 A: a sale from an order with no tax goes by its shipment's day", async (t) => {
  await item(vn, 'Shop 8', 'VAT-8-IN');
  const stock = await vn.write('create_draft_purchase_receipt', {
    party: 'Supplier A',
    date: '2026-11-30',
    items: [
      { item: 'Shop 8', quantity: 50, location: vn.location, rate: '100000' },
    ],
  });
  await post(vn, 'PurchaseReceipt', stock.name as string);
  t.deepEqual(
    await bothWays('sale', 'Shop 8', null, {
      moved: '2026-12-29',
      billed: '2027-01-05',
    }),
    {
      goods: [['VAT-8-OUT'], ['counterpart']],
      order: [['VAT-8-OUT'], ['counterpart']],
    },
    'shipped in December, invoiced in January: 8% by both routes'
  );
});

test('261 A: Singapore, an order on a code the company cannot use', async (t) => {
  const sg = await company('Singapore');
  try {
    await item(sg, 'Paper', 'NR');
    const { made } = await deal(sg, 'bill', { lines: [['Paper', 'TX']] });
    t.deepEqual(
      got(made),
      [['NR'], ['itemOrderNoGst']],
      "no GST registration: the item's, said, not refused at save"
    );
    await sg.fyo.singles.AccountingSettings!.setAndSync(
      'gstRegistrationNumber',
      'M90312345A'
    );
    const registered = await deal(sg, 'bill', { lines: [['Paper', 'TX']] });
    t.deepEqual(
      got(registered.made),
      [['TX'], ['orderDiffers']],
      "registered: the order's"
    );
  } finally {
    await sg.fyo.close();
  }
});

test('261 A: a country whose templates have no side', async (t) => {
  const uk = await company('United Kingdom');
  try {
    // One account for both sides, as many UK companies have it.
    const vat = 'VAT Control';
    await uk.write('create_account', {
      name: vat,
      parentAccount: 'Duties and Taxes',
      isGroup: false,
    });
    for (const [name, rate] of [
      ['VAT 20', '20'],
      ['VAT 5', '5'],
    ])
      await uk.write('create_tax_template', {
        name,
        details: [{ account: vat, rate }],
      });
    await item(uk, 'Heater', 'VAT 20');
    const { made } = await deal(uk, 'bill', { lines: [['Heater', 'VAT 5']] });
    t.deepEqual(
      got(made),
      [['VAT 5'], ['orderDiffers']],
      "the order's 5%, not the item's 20%"
    );
    const sale = await deal(uk, 'sale', { lines: [['Heater', 'VAT 5']] });
    t.deepEqual(got(sale.made), [['VAT 5'], ['orderDiffers']], 'a sale too');
  } finally {
    await uk.fyo.close();
  }
});

test('261 A: cleanup', async (t) => {
  await vn.fyo.close();
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
