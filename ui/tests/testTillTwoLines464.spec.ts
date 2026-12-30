/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 464: "Return of an earlier sale", the real page on the server's own
 * answers. A sale with one item on two lines (one at a discount) had one box
 * for both: 1 typed, 2 came back, twice the money was paid back. Now each line
 * has its own box, is named by its number and comes back at its own price, and
 * the goods and the refund are shown before anything is recorded. And goods by
 * weight come back in parts. A made-up shop.
 */
import { companyTodayDate } from 'models/companyTimeZone';
import path from 'path';
import test from 'tape';
import { accountName } from '../../agent-tools/tests/vnFixture';
import { CUSTOMER, shop, TOKEN } from '../../agent-tools/tests/tillPrices325';
import { tillReceiptModel } from '../../agent-tools/print/tillReceiptModel';
import { handleViewRequest } from '../../agent-tools/viewHttp';
import { ApiError } from '../src/lib/api';
import { session } from '../src/lib/session';
import { allNodes, mountPage, settle, textOf, waitFor } from './sfc';

type Any = any;
const c = shop(__filename);
const { fyo } = c;
const page = path.resolve(__dirname, '../src/pages/Till.vue');
const TILL = {
  name: null,
  location: null,
  customer: null,
  cashAccount: 'Cash',
  currency: 'VND',
  denominations: ['1000'],
  methods: [{ name: 'Cash', type: 'Cash', account: 'Cash' }],
  canChangeRate: false,
  canEditDiscount: false,
  weightBarcode: null,
  cashBalance: '0',
  cashOutAccounts: [],
  waitingSession: null,
  lastClose: null,
};
const view = async (route: string, query: Any): Promise<Any> => {
  const r = (await handleViewRequest(
    {
      method: 'GET',
      route: route as Any,
      params: {},
      query,
      headers: { authorization: `Bearer ${TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as Any;
  if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
  return r.payload;
};
const post = async (at: string, what: string, body: Any) => {
  const r = await c.till([at, what], body);
  if (r.status !== 200)
    throw new ApiError(
      r.status,
      r.payload.code,
      r.payload.error,
      r.payload.details
    );
  return r.payload;
};
const rows = async (schema: string, fields: string[], filters: Any = {}) =>
  (await fyo.db.getAllRaw(schema, {
    fields,
    filters,
    orderBy: 'name',
  })) as Any[];
const note = async (name: string) => {
  const lines = await rows(
    'SalesInvoiceItem',
    ['idx', 'quantity', 'itemDiscountPercent'],
    { parent: name }
  );
  const [doc] = await rows('SalesInvoice', ['name', 'grandTotal'], { name });
  return {
    total: Number(doc.grandTotal),
    lines: lines
      .sort((a, b) => a.idx - b.idx)
      .map((l) => [Number(l.quantity), Number(l.itemDiscountPercent ?? 0)]),
  };
};
const source = async (at: string, invoice: string) =>
  (await view('till-return-source', { session: at, invoice })).source
    .lines as Any[];
const left = async (at: string, invoice: string) =>
  (await source(at, invoice)).map((l) => l.returnable);
/** Units of the item in stock, and what 5111, 3331 and the cash hold. */
const books = async (item: string) => {
  const gl = await rows(
    'AccountingLedgerEntry',
    ['account', 'debit', 'credit'],
    {}
  );
  const of = (start: string) =>
    Math.round(
      gl
        .filter((r) => String(r.account).startsWith(start))
        .reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0)
    );
  const stock = await rows('StockLedgerEntry', ['quantity'], { item });
  return {
    income: of('511'),
    vat: of('3331'),
    cash: of('111'),
    stock: Number(stock.reduce((a, r) => a + Number(r.quantity), 0).toFixed(6)),
  };
};
const less = (a: Any, b: Any) =>
  Object.fromEntries(Object.keys(a).map((k) => [k, a[k] - b[k]]));
const finish = async (at: string) => {
  const batch = await c.close(at);
  await c.decide(batch);
  return (await c.post(batch)).complete as boolean;
};

/** Each line: units, and the percentage off it. Posted. */
async function sold(
  lines: [number, number?][],
  tax: string | null,
  open?: string
) {
  const item = await c.goods(50);
  const doc = await fyo.doc.getDoc('Item', item);
  if (tax) await doc.setAndSync('tax', tax);
  if (lines.some(([q]) => q % 1)) await doc.setAndSync('unit', 'Kg');
  const before = await books(item);
  const at = open ?? (await c.open());
  const invoice = await c.sell(at, [], {
    lines: lines.map(([quantity, discountPercent]) => ({
      item,
      quantity,
      ...(discountPercent ? { discountPercent } : {}),
    })),
  });
  await finish(at);
  return { item, invoice, before };
}

/** The till's page at `at`, with `invoice` looked up. */
async function screen(at: string, invoice: string) {
  const asked: Any[] = [];
  const recorded: Any[] = [];
  let made = '';
  const m = (await mountPage(page, {
    route: '/till',
    mocks: {
      'lib/useApi': {
        token: () => TOKEN,
        handleError: (e: Error) => e.message,
        api: {
          view: async (_tk: string, route: string, query: Any) =>
            route === 'tills'
              ? { tills: [{ ...TILL, openSession: at }] }
              : route === 'till-items'
              ? { items: [] }
              : route === 'till-return-source'
              ? await view(route, query)
              : {
                  session: {
                    name: at,
                    status: 'open',
                    cashier: 'Mai',
                    openedAt: new Date().toISOString(),
                    currency: 'VND',
                    sales: [],
                  },
                },
          till: {
            returnPreview: async (_tk: string, s: string, body: Any) => {
              asked.push(body.lines);
              return await post(s, 'return-preview', body);
            },
            returnSale: async (_tk: string, s: string, body: Any) => {
              const out = await post(s, 'returns', body);
              made = out.sale.invoice;
              c.drawer.add((await note(made)).total);
              recorded.push(body.lines);
              return out;
            },
          },
        },
      },
    },
  })) as Any;
  await waitFor(() => m.byTest('till-return').length > 0);
  const press = async (i: number) => {
    const forms = allNodes(m.byTest('till-return')[0]).filter(
      (n: Any) => n.tag === 'form'
    ) as Any[];
    forms[i].props.onSubmit({ preventDefault: () => undefined });
    await settle(12);
  };
  const input = m.where('id', 'till-return-invoice')[0];
  for (const h of [input.props['onUpdate:modelValue'], input.props.onInput])
    if (typeof h === 'function') h({ target: { value: invoice } });
  await press(0);
  const words = (id: string) =>
    m
      .byTest(id)
      .map((n: Any) => textOf(n).replace(/\s+/g, ' ').trim())
      .join(' | ');
  return {
    asked,
    recorded,
    made: () => made,
    words,
    labels: () =>
      m.byTest('till-return-qty').map((n: Any) => n.props['aria-label']),
    canSend: () => !m.byTest('till-return-send')[0].props.disabled,
    type: async (box: number, value: string) => {
      m.byTest('till-return-qty')[box].props['onUpdate:modelValue'](value);
      await settle(3);
    },
    check: () => press(1),
    record: async () => {
      await press(1);
      await waitFor(() => !!made);
      await settle(6);
    },
    close: () => m.unmount?.(),
  };
}
/** One return on the page, checked and recorded. */
async function back(at: string, invoice: string, typed: [number, string][]) {
  const s = await screen(at, invoice);
  for (const [box, value] of typed) await s.type(box, value);
  const can = s.canSend();
  if (can) {
    await s.check();
    await s.record();
  }
  s.close();
  return can ? s.made() : null;
}

test('setup', async (t) => {
  (globalThis as Any).window = {
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  Object.assign(session, {
    role: 'approver',
    name: 'Mai',
    lang: 'en',
    companyView: null,
  });
  await c.setup();
  await fyo.singles.POSSettings!.setAndSync({
    canEditDiscount: true,
    defaultAccount: accountName('131'),
  } as Any);
  t.end();
});

test('issue 464: 1 of the second line: only that comes back, at its own price, shown first; then the rest', async (t) => {
  const { item, invoice, before } = await sold([[1, 50], [3]], 'VAT-8-OUT');
  const at = await c.open();
  const s = await screen(at, invoice);
  t.equal(
    s.words('till-return-line-off'),
    '50% off',
    'the discounted line says so'
  );
  t.equal(s.words('till-return-line'), 'Line 1 | Line 2', 'and which it is');
  t.deepEqual(
    s.labels(),
    [1, 2].map((n) => `Quantity of ${item}, line ${n} to return`),
    'each box names its line'
  );
  await s.type(0, '2');
  t.notOk(s.canSend(), 'more than its own line has can’t be sent');
  await s.type(0, '');
  await s.type(1, '1');
  t.ok(s.canSend(), 'what the line has can');
  await s.check();
  const lines = [{ item, line: 2, quantity: '1' }];
  t.deepEqual(
    [s.asked, s.recorded],
    [[lines], []],
    'only line 2 is asked, and nothing recorded'
  );
  t.match(
    s.words('till-return-goods'),
    new RegExp(`^Comes back: 1 .*${item} \\(line 2\\)\\.$`),
    'the goods are named'
  );
  t.match(
    s.words('till-return-figures-text'),
    /^Pay back .*108[,.]000.* \(Cash\)\.$/,
    'and the refund'
  );
  await s.record();
  s.close();
  t.deepEqual(s.recorded, [lines], 'recorded as shown');
  t.deepEqual(
    await note(s.made()),
    { total: -108000, lines: [[-1, 0]] },
    '1 at 108,000'
  );
  t.deepEqual(await left(at, invoice), [1, 2], 'left on each line');
  t.ok(await finish(at), 'it posts');
  t.deepEqual(
    less(await books(item), before),
    { income: -250000, vat: -20000, cash: 270000, stock: -3 },
    'the books: 3 are sold'
  );

  // Posted: line 2's own rest, then the discounted one.
  const later = await c.open();
  const two = await back(later, invoice, [[1, '2']]);
  t.deepEqual((await note(two!)).total, -216000, "line 2's other two");
  const one = await back(later, invoice, [[0, '1']]);
  t.deepEqual(
    await note(one!),
    { total: -54000, lines: [[-1, 50]] },
    'the discounted one at 54,000'
  );
  t.deepEqual(await left(later, invoice), [0, 0], 'nothing is left');
  t.ok(await finish(later), 'it posts');
  t.deepEqual(
    less(await books(item), before),
    { income: 0, vat: 0, cash: 0, stock: 0 },
    'all came back: the books are as before the sale'
  );
  t.end();
});

test('issue 464: both lines in one return, and three lines of an item', async (t) => {
  const { item, invoice, before } = await sold(
    [[2, 50], [1], [2, 25]],
    'VAT-8-OUT'
  );
  const at = await c.open();
  const made = await back(at, invoice, [
    [0, '1'],
    [2, '2'],
  ]);
  t.deepEqual(
    await note(made!),
    {
      total: -(54000 + 162000),
      lines: [
        [-1, 50],
        [-2, 25],
      ],
    },
    'each at its price'
  );
  t.deepEqual(await left(at, invoice), [1, 1, 0], 'left on each');
  t.ok(await finish(at), 'it posts');
  t.deepEqual(
    less(await books(item), before),
    { income: -150000, vat: -12000, cash: 162000, stock: -2 },
    'the books: 2 are sold'
  );
  t.end();
});

test('issue 464: goods by weight come back in parts, on one line and on two', async (t) => {
  for (const [lines, parts] of [
    [[[0.3]], [[[0, '0.1']], [[0, '0.2']]]],
    [[[1.1]], [[[0, '0.4']], [[0, '0.1']], [[0, '0.6']]]],
    [
      [[0.36, 50], [0.24]],
      [[[1, '0.05']], [[0, '0.1']], [[1, '0.19']], [[0, '0.26']]],
    ],
  ] as [[number, number?][], [number, string][][]][]) {
    const { item, invoice, before } = await sold(lines, null);
    let at = await c.open();
    for (const [i, typed] of parts.entries()) {
      const made = await back(at, invoice, typed);
      t.ok(made, `${JSON.stringify(lines)}: ${JSON.stringify(typed)} back`);
      const rest = await left(at, invoice);
      t.ok(
        rest.every((q) => String(q).length <= 5),
        `what is left reads as a weight (${rest.join(', ')})`
      );
      // Once within a session, once over its posting.
      if (!i) {
        t.ok(await finish(at), 'it posts');
        at = await c.open();
      }
    }
    t.ok(await finish(at), 'all of them post');
    t.deepEqual(
      less(await books(item), before),
      { income: 0, vat: 0, cash: 0, stock: 0 },
      'the books are as before the sale'
    );
  }
  t.end();
});

test('issue 464: a page loaded before the update, a wrong line, too many of one line: refused, nothing recorded', async (t) => {
  const { item, invoice } = await sold([[1, 50], [3]], null);
  const at = await c.open();
  const before = (await rows('SalesInvoice', ['name'])).length;
  const send = (lines: Any[], what = 'returns') =>
    c.till([at, what], {
      idempotencyKey: c.key(),
      draftedBy: 'Mai',
      returnAgainst: invoice,
      lines,
      refundMethod: 'Cash',
    });
  const old = [
    { item, quantity: '1' },
    { item, quantity: '1' },
  ];
  for (const what of ['returns', 'return-preview']) {
    const r = await send(old, what);
    t.deepEqual(
      [r.status, r.payload.code, r.payload.details.lines],
      [409, 'RETURN_LINE_NEEDED', [1, 2]],
      `${what}: the old page's request`
    );
  }
  for (const [lines, code] of [
    [[{ item: 'Other', line: 1, quantity: 1 }], 'VALIDATION_ERROR'],
    [[{ item, line: 3, quantity: 1 }], 'RETURN_EXCEEDS_SOLD'],
    [[{ item, line: 0, quantity: 1 }], 'RETURN_EXCEEDS_SOLD'],
    [[{ item, line: 1, quantity: 2 }], 'RETURN_EXCEEDS_SOLD'],
    [
      [
        { item, line: 1, quantity: 1 },
        { item, line: 1, quantity: 1 },
      ],
      'RETURN_EXCEEDS_SOLD',
    ],
  ] as [Any[], string][]) {
    const r = await send(lines);
    t.equal(r.payload.code, code, `${JSON.stringify(lines)}: ${code}`);
  }
  t.equal(
    (await rows('SalesInvoice', ['name'])).length,
    before,
    'nothing was recorded'
  );
  const single = await sold([[2]], null, at);
  const next = await c.open();
  const r = await c.till([next, 'returns'], {
    idempotencyKey: c.key(),
    draftedBy: 'Mai',
    returnAgainst: single.invoice,
    lines: [{ item: single.item, quantity: 1 }],
    refundMethod: 'Cash',
  });
  t.deepEqual(
    [r.status, (await note(r.payload.sale.invoice)).lines],
    [200, [[-1, 0]]],
    'an item on one line needs no line number'
  );
  c.drawer.add((await note(r.payload.sale.invoice)).total);
  t.ok(await finish(next), 'the session posts');
  t.end();
});

test('issue 464: the last one is taken after the check: the recording is refused, scrolled to and focused', async (t) => {
  const { item, invoice } = await sold([[1, 50], [3]], null);
  const at = await c.open();
  const s = await screen(at, invoice);
  await s.type(0, '1');
  await s.check();
  const other = await post(at, 'returns', {
    idempotencyKey: c.key(),
    draftedBy: 'Mai',
    returnAgainst: invoice,
    lines: [{ item, line: 1, quantity: 1 }],
    refundMethod: 'Cash',
  });
  c.drawer.add((await note(other.sale.invoice)).total);
  const seen: string[] = [];
  const doc = (globalThis as Any).document;
  const find = doc.getElementById;
  doc.getElementById = (id: string) =>
    id === 'till-return-error'
      ? {
          focus: () => seen.push(`focus ${id}`),
          scrollIntoView: () => seen.push(`scroll ${id}`),
        }
      : null;
  await s.check();
  doc.getElementById = find;
  t.match(s.words('till-return-error'), /0 left to return on line 1/, 'said');
  t.deepEqual(
    [seen, s.recorded],
    [['scroll till-return-error', 'focus till-return-error'], []],
    'in view and focused; nothing recorded'
  );
  s.close();
  t.ok(await finish(at), 'the session posts');
  t.end();
});

/** A desk invoice with two batches of one item, sent as `sent`. */
async function twoBatches(item: string, sent: [string, number][]) {
  const inv = fyo.doc.getNewDoc('SalesInvoice', {
    party: CUSTOMER,
    account: accountName('131'),
    date: companyTodayDate(fyo),
  }) as Any;
  for (const [batch, quantity] of [
    ['B-1', 4],
    ['B-2', 5],
  ] as [string, number][]) {
    await inv.append('items', {});
    const row = inv.items.at(-1);
    await row.set('item', item);
    await row.set('batch', batch);
    await row.set('quantity', quantity);
  }
  await inv.sync();
  await c.approved('SalesInvoice', inv.name);
  const ship = fyo.doc.getNewDoc('Shipment', {
    party: CUSTOMER,
    date: companyTodayDate(fyo),
    backReference: inv.name,
  }) as Any;
  for (const [batch, quantity] of sent)
    await ship.append('items', {
      ...{ item, batch, quantity, location: 'Kho Giá' },
      rate: fyo.pesa(60000),
    });
  await ship.sync();
  await c.approved('Shipment', ship.name);
  return inv.name as string;
}

test('issue 464: goods in batches: each line, the check and the refund receipt name the batch that gets the goods', async (t) => {
  const item = 'Thuốc hai lô';
  await fyo.singles.InventorySettings!.setAndSync('enableBatches', true);
  await fyo.doc
    .getNewDoc('Item', {
      ...{ name: item, for: 'Both', trackItem: true, hasBatch: true },
      rate: fyo.pesa(100000),
      incomeAccount: accountName('5111'),
    })
    .sync();
  const come = fyo.doc.getNewDoc('StockMovement', {
    movementType: 'MaterialReceipt',
    date: companyTodayDate(fyo),
  }) as Any;
  for (const batch of ['B-1', 'B-2', 'B-3']) {
    await fyo.doc.getNewDoc('Batch', { name: batch, item } as Any).sync();
    await come.append('items', {
      ...{ item, batch, quantity: 50, toLocation: 'Kho Giá' },
      rate: fyo.pesa(60000),
    });
  }
  await come.sync();
  await c.approved('StockMovement', come.name);
  for (const [what, sent, shown] of [
    ['as the invoice says', ['B-1', 'B-2'], ['B-1', 'B-2']],
    ['B-3 was sent for B-2', ['B-1', 'B-3'], ['B-1', 'B-3']],
  ] as [string, string[], string[]][]) {
    const invoice = await twoBatches(item, [
      [sent[0], 4],
      [sent[1], 5],
    ]);
    const at = await c.open();
    const s = await screen(at, invoice);
    t.equal(
      s.words('till-return-line'),
      `Line 1 · Batch ${shown[0]} | Line 2 · Batch ${shown[1]}`,
      `${what}: each line`
    );
    t.equal(
      s.labels()[1],
      `Quantity of ${item}, line 2, batch ${shown[1]} to return`
    );
    await s.type(1, '2');
    await s.check();
    t.match(
      s.words('till-return-goods'),
      new RegExp(`^Comes back: 2 .*\\(line 2, batch ${shown[1]}\\)\\.$`),
      'the check'
    );
    await s.record();
    s.close();
    const [ship] = await rows('Shipment', ['name'], {
      backReference: s.made(),
    });
    t.deepEqual(
      (
        await rows('ShipmentItem', ['batch', 'quantity'], { parent: ship.name })
      ).map((r) => [r.batch, Number(r.quantity)]),
      [[shown[1], -2]],
      'and into that one the goods go'
    );
    const receipt = await tillReceiptModel(fyo, s.made());
    t.deepEqual(
      receipt.lines.map((l: Any) => l.batch),
      [shown[1]],
      'the refund receipt'
    );
    t.ok(await finish(at), 'it posts');
  }
  t.end();
});

test('close', async (t) => {
  await c.cleanup();
  t.end();
});
