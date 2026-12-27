/**
 * Task lp1 (Refs issue 228): Sell, once a till is named while the company's
 * one till (no name) still holds a session. The tills view lists that till
 * last (agent-tools tillsView). Where Sell lands with no ?till (verdict v26
 * S3, the lead's rule): the first named till with an open session; else
 * the unnamed till if its session is open; else the first till, as master.
 * `?till=` (empty: the unnamed till's own value) opens it. While its
 * session waits for approval, Sell shows the wait there and never offers
 * to open it. Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import { session } from '../src/lib/session';
import { tillToShow } from '../src/lib/till';
import * as focusHeading from '../src/lib/focusHeading';
import { mountPage, textOf, waitFor } from './sfc';

const page = path.resolve(__dirname, '../src/pages/Till.vue');
const tillRow = {
  location: null,
  customer: null,
  cashAccount: 'Cash',
  currency: 'USD',
  denominations: ['10'],
  methods: [],
  canChangeRate: false,
  canEditDiscount: false,
  weightBarcode: null,
  cashBalance: '0.00',
  cashOutAccounts: [],
  waitingSession: null,
  lastClose: null,
};
type Row = { name: string | null; openSession: string | null } & Record<
  string,
  unknown
>;
/** Back Till's session is TILL-0002, the unnamed till's TILL-0001. */
const BACK_OPEN: Row = { name: 'Back Till', openSession: 'TILL-0002' };
const BACK_SHUT: Row = { name: 'Back Till', openSession: null };
const MAIN_OPEN: Row = { name: null, openSession: 'TILL-0001' };
const MAIN_WAITING: Row = {
  name: null,
  openSession: null,
  waitingSession: { name: 'TILL-0001', status: 'closingRequested' },
};
type Node = Parameters<typeof textOf>[0];

async function sell(rows: Row[], route = '/till') {
  const mounted = await mountPage(page, {
    route,
    mocks: {
      'lib/focusHeading': { ...focusHeading },
      'lib/useApi': {
        token: () => 'synthetic-token',
        handleError: String,
        api: {
          view: async (_tk: string, r: string) => {
            if (r === 'tills')
              return { tills: rows.map((x) => ({ ...tillRow, ...x })) };
            if (r === 'till-items') return { items: [] };
            return {
              session: {
                name: decodeURIComponent(r.split('/')[1] ?? ''),
                status: 'open',
                cashier: 'Sample cashier',
                cashierLogin: 'sample-login',
                openedAt: '2026-12-18T03:00:00Z',
                currency: 'USD',
                sales: [],
              },
            };
          },
        },
      },
    },
  });
  await waitFor(
    () =>
      mounted.byTest('till-session-line').length > 0 ||
      mounted.byTest('till-wait').length > 0 ||
      mounted.byTest('till-open').length > 0
  );
  const line = mounted.one('till-session-line');
  const pick = mounted.one('till-pick');
  const shown = {
    session: line ? /TILL-\d+/.exec(textOf(line as Node))?.[0] ?? '' : '',
    wait: mounted.byTest('till-wait').length > 0,
    says: mounted.one('till-wait')
      ? textOf(mounted.one('till-wait') as Node)
      : '',
    toBatch: mounted.byTest('till-wait-batch').length > 0,
    toSession: mounted.byTest('till-wait-session').length > 0,
    retry: mounted.byTest('till-wait-retry').length > 0,
    open: mounted.byTest('till-open').length > 0,
    pick: pick ? textOf(pick as Node) : '',
  };
  mounted.unmount?.();
  return shown;
}

test('issue 228: where Sell lands (tillToShow), the lead’s rule', (t) => {
  const SIDE_OPEN: Row = { name: 'Side Till', openSession: 'TILL-0003' };
  const cases: [
    string,
    Row[],
    string | undefined,
    string | null | undefined
  ][] = [
    [
      'both open: the named till',
      [BACK_OPEN, MAIN_OPEN],
      undefined,
      'Back Till',
    ],
    [
      'named shut, unnamed open: the unnamed till',
      [BACK_SHUT, MAIN_OPEN],
      undefined,
      null,
    ],
    [
      'unnamed only waiting: the named till',
      [BACK_SHUT, MAIN_WAITING],
      undefined,
      'Back Till',
    ],
    ['?till= (empty): the unnamed till', [BACK_OPEN, MAIN_OPEN], '', null],
    ['?till=Back Till', [BACK_OPEN, MAIN_OPEN], 'Back Till', 'Back Till'],
    [
      '?till= while the unnamed till is not listed: as no ?till',
      [BACK_OPEN],
      '',
      'Back Till',
    ],
    [
      'no named till: the unnamed one',
      [{ name: null, openSession: null }],
      undefined,
      null,
    ],
    [
      'two named, the second open: that one',
      [BACK_SHUT, SIDE_OPEN],
      undefined,
      'Side Till',
    ],
    ['no till at all', [], undefined, undefined],
  ];
  for (const [label, rows, asked, want] of cases)
    t.equal(tillToShow(rows, asked), want, label);
  t.end();
});

test('issue 228: Sell lands on the named till first, reaches the unnamed one', async (t) => {
  const before = { ...session };
  // The page listens for keys on window (Till.vue): a stand-in, put back.
  const g = globalThis as unknown as { window: unknown };
  const windowBefore = g.window;
  g.window = { addEventListener() {}, removeEventListener() {} };
  Object.assign(session, {
    role: 'cashier',
    name: 'Sample cashier',
    cashier: { id: 'sample-login', fullName: 'Sample cashier' },
    lang: 'en',
    companyView: null,
  });
  const main = translate('en', 'till.mainTill');
  try {
    const both = await sell([BACK_OPEN, MAIN_OPEN]);
    t.ok(
      both.session === 'TILL-0002' &&
        !both.open &&
        both.pick.indexOf('Back Till') >= 0 &&
        both.pick.indexOf('Back Till') < both.pick.indexOf(main),
      `both open: Back Till's session; the picker lists Back Till, then ${main} (${JSON.stringify(
        both
      )})`
    );
    const mainOnly = await sell([BACK_SHUT, MAIN_OPEN]);
    t.deepEqual(
      [mainOnly.session, mainOnly.open],
      ['TILL-0001', false],
      'Back Till not open, the unnamed till open: its session'
    );
    const waiting = await sell([BACK_OPEN, MAIN_WAITING]);
    t.deepEqual(
      [waiting.session, waiting.wait],
      ['TILL-0002', false],
      'the unnamed till only waiting: Back Till, selling'
    );
    const asked = await sell([BACK_OPEN, MAIN_OPEN], '/till?till=');
    t.deepEqual(
      [asked.session, asked.open],
      ['TILL-0001', false],
      '?till= (its own value): the unnamed till’s session'
    );
    const askedWaiting = await sell([BACK_OPEN, MAIN_WAITING], '/till?till=');
    t.deepEqual(
      [askedWaiting.wait, askedWaiting.open],
      [true, false],
      '?till= while it waits: the wait, no open form'
    );
  } finally {
    Object.assign(session, before);
    g.window = windowBefore;
  }
});

test('issue 408: a closing that can’t post is asked for again, not posted', async (t) => {
  const before = { ...session };
  const g = globalThis as unknown as { window: unknown };
  const windowBefore = g.window;
  g.window = { addEventListener() {}, removeEventListener() {} };
  Object.assign(session, {
    role: 'approver',
    name: 'Sample owner',
    cashier: null,
    lang: 'en',
    companyView: null,
  });
  const approved = (more = {}): Row => ({
    name: null,
    openSession: null,
    waitingSession: {
      name: 'TILL-0001',
      status: 'approved',
      batch: 'APB-0001',
      ...more,
    },
  });
  try {
    const can = await sell([approved()]);
    t.deepEqual(
      [can.toBatch, can.toSession, can.retry],
      [true, false, true],
      'it can post'
    );
    const again = await sell([approved({ needsRequest: true })]);
    t.deepEqual(
      [again.toBatch, again.toSession, again.retry],
      [false, true, false],
      'the session’s page is the only step'
    );
    t.ok(
      again.says.includes(
        'The closing of session TILL-0001 can’t post as it is. Ask for approval again on the session’s page.'
      ),
      again.says
    );
    t.notOk(/Post the closing/.test(again.says), 'and doesn’t offer it');
  } finally {
    Object.assign(session, before);
    g.window = windowBefore;
  }
});
