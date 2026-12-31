/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 468, the real pages on the server's own answers: the till says which
 * goods won't come into stock before the money is given back, and Month end
 * names the returns whose goods are still missing. A made-up shop.
 */
import { companyTodayDate } from 'models/companyTimeZone';
import path from 'path';
import test from 'tape';
import { accountName } from '../../agent-tools/tests/vnFixture';
import { CUSTOMER, shop, TOKEN } from '../../agent-tools/tests/tillPrices325';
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
const NOTICE = path.resolve(
  __dirname,
  '../src/components/ReturnsWithoutGoodsNotice.vue'
);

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

const come = async (item: string) => {
  const doc = fyo.doc.getNewDoc('StockMovement', {
    ...{ movementType: 'MaterialReceipt', date: companyTodayDate(fyo) },
  }) as Any;
  await doc.append('items', {
    ...{ item, quantity: 9, toLocation: 'Kho Giá', rate: fyo.pesa(60000) },
  });
  await doc.sync();
  await c.approved('StockMovement', doc.name);
};
/** A sale of nine from the desk, of which `sent` left. */
async function sale(sent: number) {
  const item = await c.goods(50);
  const inv = fyo.doc.getNewDoc('SalesInvoice', {
    ...{ party: CUSTOMER, account: accountName('131') },
    date: companyTodayDate(fyo),
  }) as Any;
  await inv.append('items', {});
  await inv.items[0].set('item', item);
  await inv.items[0].set('quantity', 9);
  await inv.sync();
  await c.approved('SalesInvoice', inv.name);
  const out = fyo.doc.getNewDoc('Shipment', {
    ...{ party: CUSTOMER, backReference: inv.name },
    date: companyTodayDate(fyo),
  }) as Any;
  await out.append('items', {
    ...{ item, quantity: sent, location: 'Kho Giá', rate: fyo.pesa(100000) },
  });
  await out.sync();
  await c.approved('Shipment', out.name);
  return { item, invoice: inv.name as string };
}

test('setup', async (t) => {
  (globalThis as Any).window = {
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  Object.assign(session, {
    ...{ role: 'approver', name: 'Mai', lang: 'en', companyView: null },
  });
  await c.setup();
  await come(await c.goods(1));
  t.end();
});

test('issue 468: the check says which goods won’t come into stock, and so does the record', async (t) => {
  const some = await sale(4);
  const at = await c.open();
  let s = await screen(at, some.invoice);
  await s.type(0, '9');
  await s.check();
  t.ok(
    s
      .words('till-return-not-back')
      .includes(`will not put 5 × ${some.item} back into stock`),
    s.words('till-return-not-back')
  );
  t.ok(/ask the owner/.test(s.words('till-return-not-back')), 'and what to do');
  t.equal(s.made(), '', 'before anything is recorded');
  await s.record();
  t.ok(
    s.words('till-done-not-back').includes(`5 × ${some.item}`),
    s.words('till-done-not-back')
  );
  t.notOk(
    s.words('till-done-line').includes(some.item),
    'a notice of its own, not in the green one'
  );
  s.close();
  const all = await sale(9);
  s = await screen(at, all.invoice);
  await s.type(0, '9');
  await s.check();
  t.equal(s.words('till-return-not-back'), '', 'nothing where all come back');
  t.ok(s.words('till-return-goods'), 'the goods are still told');
  s.close();
  t.end();
});

test('issue 468: Month end’s words, in each language', async (t) => {
  const list = {
    count: 1,
    returns: [
      {
        ...{ name: 'SINV-9', date: '2026-12-29', returnAgainst: 'SINV-4' },
        goods: [
          { item: 'Cốc', missing: 5 },
          { item: 'Máy', missing: 1, serial: true },
        ],
        entered: [{ name: 'SMOV-3', date: '2026-12-30' }],
      },
    ],
  };
  for (const lang of ['en', 'vi', 'pl']) {
    session.lang = lang as Any;
    const m = (await mountPage(NOTICE, { props: { list } })) as Any;
    const at = m.byTest('returns-without-goods')[0];
    const text = textOf(at).replace(/\s+/g, ' ');
    for (const x of ['SINV-9', 'SINV-4', '5 × Cốc', '1 × Máy', 'SMOV-3'])
      t.ok(text.includes(x), `${lang}: ${x}`);
    t.notOk(/[{}]|close\.noGoods/.test(text), text);
    const links = allNodes(at).filter((n: Any) => n.props?.href);
    t.equal(links.length, 3, 'each document is a link');
    m.unmount?.();
  }
  session.lang = 'en';
  t.end();
});

test('cleanup', async (t) => {
  await c.cleanup();
  t.end();
});
