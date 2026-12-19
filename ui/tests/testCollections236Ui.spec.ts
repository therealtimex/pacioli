/**
 * Issue 236 round 3: the Collections page and a customer's page, against
 * the views' answers (agent-tools viewHttp.ts collections and
 * collections-party; their figures are pinned in
 * agent-tools/tests/testPaymentBehaviour236.spec.ts).
 *
 * Product/UX's answer to the sketch: the tool's order; one sentence per
 * item; the phone and email as tel: and mailto: links, or "no phone or
 * email recorded" (S3-1); As of, Due within and Show all in the address,
 * carried to the customer's page and back (S3-2); the invoice and "How
 * they pay" the item's only links, the totals over the whole list at its
 * top (S4s); Overdue one link away; set apart folded; nothing to chase.
 */
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import { mountPage, settle, textOf, waitFor } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';
import * as focusHeading from '../src/lib/focusHeading';

const LIST = path.resolve(__dirname, '../src/pages/Collections.vue');
const PARTY = path.resolve(__dirname, '../src/pages/CollectionsParty.vue');
const OVERDUE = path.resolve(__dirname, '../src/pages/Overdue.vue');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

let session: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function signIn(lang: 'en' | 'vi' | 'pl', role = 'owner') {
  if (!session) {
    before = globalsNow();
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    session =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = session.session.lang;
  }
  Object.assign(session.session, {
    role,
    name: 'Lan Sample',
    cashier: null,
    lang,
    companyView: null,
    company: { id: 'sample', name: 'Sample Roasters', currency: 'VND' },
  });
}

const delay = (days: number, basis: string, n: number) => ({
  days,
  basis,
  n,
});
const item = (x: Record<string, unknown>) => ({
  date: '2026-11-01',
  noDueDate: undefined,
  laterThanUsual: false,
  expected: null,
  ...x,
});
/** The view's answer as get_chase_list gives it for company 1 (6.2). */
const CHASE = {
  asOf: '2027-01-11',
  currency: 'VND',
  horizon: { days: 7, fromDate: '2027-01-11', toDate: '2027-01-17' },
  list: [
    item({
      party: 'Khách B',
      invoice: 'SINV-1007',
      dueDate: '2026-12-20',
      daysOverdue: 22,
      outstanding: '70000000.00',
      delay: delay(0, 'customer', 3),
      laterThanUsual: true,
      group: 'A',
    }),
    item({
      party: 'Khách A',
      invoice: 'SINV-1004',
      dueDate: '2026-12-31',
      daysOverdue: 11,
      outstanding: '150000000.00',
      delay: delay(19, 'customer', 3),
      expected: '2027-01-19',
      group: 'B',
    }),
    item({
      party: 'Khách C',
      invoice: 'SINV-1009',
      dueDate: '2027-01-15',
      daysOverdue: 0,
      outstanding: '45000000.00',
      delay: delay(15, 'company', 9),
      expected: '2027-01-30',
      group: 'C',
      foreign: { currency: 'USD', amount: '1800.00' },
    }),
  ],
  more: 1,
  groups: {
    A: { count: 2, outstanding: '95000000.00' },
    B: { count: 1, outstanding: '150000000.00' },
    C: { count: 1, outstanding: '45000000.00' },
  },
  apart: {
    beingRecorded: {
      count: 1,
      total: '30000000.00',
      items: [
        {
          ...item({
            party: 'Khách E',
            invoice: 'SINV-1015',
            dueDate: '2027-01-02',
            daysOverdue: 9,
            outstanding: '30000000.00',
            delay: delay(0, 'none', 0),
            group: 'A',
          }),
          by: [{ schemaName: 'Payment', name: 'PAY-1003' }],
        },
      ],
    },
    useCreditFirst: { count: 0, total: '0.00', items: [] },
  },
  stretch: {
    warnings: [
      {
        party: 'Khách E',
        status: 'warn',
        recent: { paidLateDays: '24.5', n: 2 },
        prior: { paidLateDays: '4.0', n: 3 },
        difference: '20.5',
        open: '60000000.00',
        overdue: '35000000.00',
      },
    ],
    notEnoughHistory: [],
  },
  company: {
    paidLateDays: '15.0',
    n: 9,
    delayUsed: delay(15, 'company', 9),
  },
  defaults: { lookbackDays: 365 },
};
const CONTACTS = {
  'Khách B': { phone: '+84 28 3822 1234', email: null },
  'Khách A': { phone: '0903 111 222', email: 'ketoan@khach-a.example' },
  'Khách C': { phone: null, email: null },
  'Khách E': { phone: null, email: 'e@khach-e.example' },
};
const PARTY_VIEW = {
  behaviour: {
    asOf: '2027-01-11',
    currency: 'VND',
    window: { fromDate: '2026-01-12', toDate: '2027-01-11' },
    company: { delayUsed: delay(15, 'company', 9) },
    customers: [
      {
        party: 'Khách A',
        paidLateDays: '19.0',
        n: 3,
        onTimeShare: { percent: '0.0' },
        latestEvent: '2026-12-01',
        settledWithoutCash: { invoices: 1, amount: '5000000.00' },
        delayUsed: delay(19, 'customer', 3),
        stretch: {
          recent: { paidLateDays: '19.0', n: 1 },
          prior: { paidLateDays: '19.0', n: 2 },
          difference: null,
          status: 'notEnoughHistory',
        },
        open: {
          total: '240000000.00',
          overdue: '150000000.00',
          invoices: [],
        },
        creditOnAccount: '0.00',
      },
    ],
    events: [
      {
        date: '2026-07-20',
        invoice: 'SINV-1001',
        schemaName: 'Payment',
        document: 'PAY-1001',
        dueDate: '2026-07-01',
        days: 19,
        amount: '100000000.00',
        weight: '100000000.00',
      },
    ],
    defaults: { lookbackDays: 365 },
  },
  contact: { phone: '0903 111 222', email: null },
};

function stubApi(chase: unknown = CHASE) {
  const calls: [string, Record<string, unknown>][] = [];
  const api = new Proxy(
    {},
    {
      get: (_t, name) => {
        if (name === 'then') return undefined;
        return (...args: unknown[]) => {
          const view = String(args[1]);
          const q = (args[2] ?? {}) as Record<string, unknown>;
          calls.push([view, q]);
          if (view === 'collections')
            return Promise.resolve({ collections: chase, contacts: CONTACTS });
          if (view === 'collections-party') return Promise.resolve(PARTY_VIEW);
          if (view === 'overdue')
            return Promise.resolve({
              overdue: {
                asOf: '2027-01-11',
                side: 'receivable',
                minDaysOverdue: 1,
                count: 0,
                parties: [],
              },
            });
          return Promise.reject(new Error(`unexpected view ${view}`));
        };
      },
    }
  );
  return { api, calls };
}
const mocks = (api: object) => ({
  'lib/useApi': {
    api,
    token: () => 'synthetic-token',
    handleError: (e: unknown) => String(e),
  },
  'lib/focusHeading': { ...focusHeading },
});
const hrefOf = (n: TestNode | null | undefined) =>
  decodeURIComponent(String(n?.props?.href ?? '').replace(/\+/g, ' '));

for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`issue 236 r3: Collections in ${lang}: the order, one sentence each, how to reach them`, async (t) => {
    signIn(lang);
    const tr = (k: string, p: Record<string, string> = {}) =>
      translate(lang, k, p);
    const { api, calls } = stubApi();
    const m = await mountPage(LIST, {
      route: '/collections?asOf=2027-01-11&within=10',
      mocks: mocks(api),
    });
    try {
      await waitFor(() => m.byTest('collections-item').length === 3);
      t.deepEqual(
        calls[0],
        ['collections', { asOf: '2027-01-11', horizonDays: '10' }],
        'As of and Due within from the address; the limit is the view’s'
      );
      const items = m.byTest('collections-item');
      t.deepEqual(
        items.map((n) => [n.props['data-party'], n.props['data-group']]),
        [
          ['Khách B', 'A'],
          ['Khách A', 'B'],
          ['Khách C', 'C'],
        ],
        'the tool’s order, each with its group'
      );
      t.ok(
        flat(items[0]).includes(tr('collections.group.A')),
        'the group in words on its badge'
      );
      t.deepEqual(
        m.byTest('collections-invoice').map((n) => hrefOf(n)),
        [
          '/doc/SalesInvoice/SINV-1007',
          '/doc/SalesInvoice/SINV-1004',
          '/doc/SalesInvoice/SINV-1009',
        ],
        'the invoice is the item’s link to it'
      );
      const why = m.byTest('collections-why').map((n) => flat(n));
      t.ok(
        why[1].includes(tr('collections.expect', { date: '' }).split(' ')[0]) &&
          !why[0].includes(
            tr('collections.expect', { date: '' }).split(' ')[0]
          ),
        'an expected date for the one within its usual delay, none for later than usual'
      );
      t.ok(
        why[2].includes(
          translate(lang, 'collections.usual.company', { delay: '' })
            .split('{')[0]
            .slice(0, 12)
        ),
        "C on the company's usual delay"
      );
      t.equal(
        m.byTest('collections-foreign').length,
        1,
        'the foreign invoice says its own amount too'
      );

      // S3-1: how to reach them.
      t.deepEqual(
        m.byTest('collections-phone').map((n) => n.props.href),
        ['tel:+84 28 3822 1234', 'tel:0903 111 222'],
        'phones as tel: links'
      );
      t.deepEqual(
        m.byTest('collections-email').map((n) => n.props.href),
        ['mailto:ketoan@khach-a.example'],
        'the email as a mailto: link'
      );
      t.equal(
        m.text('collections-no-contact'),
        tr('collections.noContact'),
        'no phone or email: said so'
      );

      // S4: the totals count the whole list, at its top.
      t.ok(m.before('collections-totals', 'collections-item'), 'totals first');
      t.ok(
        m.text('collections-totals').includes(tr('collections.totals')),
        'the totals say they are the whole list'
      );
      t.ok(
        flat(m.root).includes(
          tr('collections.callThisWeek', { shown: '3', count: '4' })
        ),
        '3 of 4'
      );

      // "How they pay" keeps the list's state.
      t.deepEqual(
        m
          .byTest('collections-how')
          .map((n) => hrefOf(n).replace(/^.*#?\/collections/, '/collections')),
        [
          '/collections/Khách B?asOf=2027-01-11&within=10',
          '/collections/Khách A?asOf=2027-01-11&within=10',
          '/collections/Khách C?asOf=2027-01-11&within=10',
        ],
        'each customer’s page carries As of and Due within'
      );
      t.equal(
        m.byTest('collections-how').length +
          m.byTest('collections-invoice').length,
        6,
        'two links an item, no row of buttons'
      );

      // Overdue one link away; the stretch notice; set apart folded.
      t.ok(
        hrefOf(m.one('collections-overdue')).endsWith(
          '/overdue?asOf=2027-01-11'
        ),
        'Everything overdue, at the same date'
      );
      t.ok(
        m.text('collections-stretch').includes('Khách E'),
        'the stretch warning names the customer'
      );
      const apart = m.one('collections-apart')!;
      t.equal(apart.tag, 'details', 'set apart is a fold');
      t.notOk(apart.props.open, 'folded at first');
      t.ok(
        m.text('collections-apart-recorded').includes('PAY-1003'),
        'with the draft payment that sets it apart'
      );

      // Show all: in the address, the limit 20 asked.
      await m.click('collections-show-all');
      await waitFor(() => m.route().query.all === '1');
      await waitFor(() => calls.length === 2);
      t.deepEqual(
        calls[1],
        ['collections', { asOf: '2027-01-11', horizonDays: '10', limit: '20' }],
        'Show all asks for up to 20 and keeps the rest of the address'
      );
    } finally {
      m.unmount();
    }
  });
}

test('issue 236 r3: each item’s sentence, in English, word for word', async (t) => {
  signIn('en');
  const { api } = stubApi();
  const m = await mountPage(LIST, { route: '/collections', mocks: mocks(api) });
  try {
    await waitFor(() => m.byTest('collections-why').length === 3);
    t.deepEqual(
      m.byTest('collections-why').map((n) => flat(n)),
      [
        '22 days overdue. Usually pays on time (3 invoices).',
        '11 days overdue. Usually pays 19 days late (3 invoices). Expected around 2027-01-19.',
        'Due 2027-01-15. Too few invoices of their own; customers here usually pay 15 days late. Expected around 2027-01-30.',
      ],
      'later than usual: no date; overdue: its expected date; due soon on the company’s delay'
    );
  } finally {
    m.unmount();
  }
});

test('issue 236 r3: nothing to chase: said so; a refused Due within at its field', async (t) => {
  signIn('en');
  const empty = {
    ...CHASE,
    list: [],
    more: 0,
    groups: {
      A: { count: 0, outstanding: '0.00' },
      B: { count: 0, outstanding: '0.00' },
      C: { count: 0, outstanding: '0.00' },
    },
    apart: {
      beingRecorded: { count: 0, total: '0.00', items: [] },
      useCreditFirst: { count: 0, total: '0.00', items: [] },
    },
    stretch: { warnings: [], notEnoughHistory: [] },
    company: { paidLateDays: null, n: 0, delayUsed: delay(0, 'none', 0) },
  };
  const { api } = stubApi(empty);
  const m = await mountPage(LIST, { route: '/collections', mocks: mocks(api) });
  try {
    await waitFor(() => !!m.one('collections-none'));
    t.equal(
      m.text('collections-none'),
      translate('en', 'collections.none'),
      'Nothing to chase this week.'
    );
    t.equal(m.byTest('collections-totals').length, 0, 'no totals of nothing');
  } finally {
    m.unmount();
  }
});

test('issue 236 r3: a customer’s page: back with the list’s state, the figures, the events, how to reach them', async (t) => {
  signIn('en');
  const { api, calls } = stubApi();
  const m = await mountPage(PARTY, {
    route: '/collections/Kh%C3%A1ch%20A?asOf=2027-01-11&within=10&all=1',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('collections-event').length === 1);
    t.deepEqual(
      calls[0],
      ['collections-party', { asOf: '2027-01-11', party: 'Khách A' }],
      'the customer and the date from the address'
    );
    t.ok(
      hrefOf(m.one('page-back')).endsWith(
        '/collections?asOf=2027-01-11&within=10&all=1'
      ),
      'back to Collections with the list’s state'
    );
    t.ok(
      m
        .text('collections-party-says')
        .startsWith('On average 19 days after the due date (3 invoices)'),
      m.text('collections-party-says')
    );
    t.equal(
      m.text('collections-party-delay'),
      translate('en', 'collections.usual.customer.other', {
        delay: '19 days late',
        count: '3',
      }),
      'the delay used and its basis'
    );
    t.deepEqual(
      m.byTest('collections-phone').map((n) => n.props.href),
      ['tel:0903 111 222'],
      'the phone as a tel: link'
    );
    t.ok(
      hrefOf(m.one('collections-statement')).includes(
        '/statement?party=Khách A'
      ),
      'the statement, one link'
    );
    t.ok(
      m
        .text('collections-party-without-cash')
        .startsWith('1 invoice settled without cash'),
      'what was settled without cash, apart'
    );
    t.equal(
      m.one('collections-party-table')?.props.class,
      'tbl tbl-cards-wide',
      'a table from 640 px, labelled cards under it'
    );
  } finally {
    m.unmount();
  }
});

test('issue 236 r3: Overdue’s customers link to Collections; its suppliers don’t', async (t) => {
  signIn('en');
  const { api } = stubApi();
  const m = await mountPage(OVERDUE, {
    route: '/overdue?asOf=2027-01-11',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => !!m.one('overdue-collections'));
    t.equal(
      m.text('overdue-collections'),
      'Who to call first: Collections',
      'one line under the note'
    );
    await m.push('/overdue?asOf=2027-01-11&side=payable');
    await settle();
    t.equal(m.byTest('overdue-collections').length, 0, 'not for suppliers');
  } finally {
    m.unmount();
  }
});

test('issue 236 r3 (REVISE v46 S2-1, S4-2): a viewer sees no contact line and no Statement link', async (t) => {
  signIn('en', 'viewer');
  // The view gives a viewer no contacts (agent-tools PB236's viewer test).
  const viewerApi = new Proxy(
    {},
    {
      get: (_t, name) => {
        if (name === 'then') return undefined;
        return (...args: unknown[]) => {
          const view = String(args[1]);
          if (view === 'collections')
            return Promise.resolve({ collections: CHASE, contacts: {} });
          if (view === 'collections-party')
            return Promise.resolve({ ...PARTY_VIEW, contact: null });
          return Promise.resolve({
            overdue: {
              asOf: '2027-01-11',
              side: 'receivable',
              minDaysOverdue: 1,
              count: 1,
              parties: [
                {
                  party: 'Khách A',
                  total: '150000000.00',
                  items: [
                    {
                      schemaName: 'SalesInvoice',
                      name: 'SINV-1004',
                      date: '2026-12-01',
                      dueDate: '2026-12-31',
                      daysOverdue: 11,
                      outstanding: '150000000.00',
                    },
                  ],
                },
              ],
            },
          });
        };
      },
    }
  );
  const list = await mountPage(LIST, {
    route: '/collections',
    mocks: mocks(viewerApi),
  });
  try {
    await waitFor(() => list.byTest('collections-item').length === 3);
    t.deepEqual(
      [
        list.byTest('collections-phone').length,
        list.byTest('collections-email').length,
        list.byTest('collections-no-contact').length,
        list.byTest('collections-how').length,
      ],
      [0, 0, 0, 3],
      'no phone, no email, no "none recorded"; How they pay stays'
    );
  } finally {
    list.unmount();
  }
  const party = await mountPage(PARTY, {
    route: '/collections/Kh%C3%A1ch%20A?asOf=2027-01-11',
    mocks: mocks(viewerApi),
  });
  try {
    await waitFor(() => party.byTest('collections-event').length === 1);
    t.deepEqual(
      [
        party.byTest('collections-contact').length,
        party.byTest('collections-statement').length,
      ],
      [0, 0],
      "a customer's page: no contact line, no Statement link"
    );
  } finally {
    party.unmount();
  }
  const overdue = await mountPage(OVERDUE, {
    route: '/overdue?asOf=2027-01-11',
    mocks: mocks(viewerApi),
  });
  try {
    await waitFor(() => overdue.byTest('overdue-party').length === 1);
    t.deepEqual(
      [
        overdue.byTest('overdue-statement').length,
        flat(overdue.byTest('overdue-party')[0]).includes('Khách A'),
      ],
      [0, true],
      'Overdue: the name, not a link to a statement the viewer may not open'
    );
  } finally {
    overdue.unmount();
  }
  signIn('en');
});

// The last test: signed out, the language and the globals as before.
test('issue 236 r3: signed out, the globals as before', (t) => {
  takeBack(t, before, session);
});
