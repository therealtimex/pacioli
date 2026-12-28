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
    session: line ? (/TILL-\d+/.exec(textOf(line as Node))?.[0] ?? '') : '',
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
    string | null | undefined,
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

/**
 * Customer check of v0.4.76, CL: a cashier made anew signs in. Her closed
 * session waits on Main till; another cashier's is open on Quầy 2 (the
 * tills view names whose: openSessionBy). She lands on Main till and reads
 * that hers waits for the owner, not "opened by another cashier".
 */
const HERS_WAITING: Row = {
  name: 'Main till',
  openSession: null,
  waitingSession: { name: 'TILL-0001', status: 'closingRequested' },
};
const HIS_OPEN: Row = {
  name: 'Quầy 2',
  openSession: 'TILL-0002',
  openSessionBy: 'cashier',
};

test('CL: a cashier lands on their own till, not on another’s session', async (t) => {
  const by = (name: string, openSessionBy: string): Row => ({
    name,
    openSession: `TILL-${name}`,
    openSessionBy,
  });
  const cases: [string, Row[], string | undefined, string | null][] = [
    [
      'hers waits, his open: hers',
      [HERS_WAITING, HIS_OPEN],
      undefined,
      'Main till',
    ],
    [
      'his open listed first: still hers',
      [{ ...HIS_OPEN, name: 'A' }, HERS_WAITING],
      undefined,
      'Main till',
    ],
    [
      'her own open: that one',
      [by('A', 'cashier'), by('B', 'you')],
      undefined,
      'B',
    ],
    [
      'her own after her earlier sign-in’s: her own (verifier S3)',
      [by('A', 'yourself'), by('B', 'you')],
      undefined,
      'B',
    ],
    [
      'her own unnamed till after her earlier one’s: her own',
      [by('A', 'yourself'), { ...by('x', 'you'), name: null }],
      undefined,
      null,
    ],
    [
      'her earlier sign-in’s: that one',
      [by('A', 'owner'), by('B', 'yourself')],
      undefined,
      'B',
    ],
    [
      'a free till beside the owner’s: the free one',
      [by('A', 'owner'), { name: 'B', openSession: null }],
      undefined,
      'B',
    ],
    [
      'only others’: as before, the first open',
      [by('A', 'cashier'), by('B', 'owner')],
      undefined,
      'A',
    ],
    [
      'asked: that one, whoever’s',
      [HERS_WAITING, HIS_OPEN],
      'Quầy 2',
      'Quầy 2',
    ],
    [
      'the approver (no openSessionBy): as before',
      [HERS_WAITING, { ...HIS_OPEN, openSessionBy: undefined }],
      undefined,
      'Quầy 2',
    ],
  ];
  for (const [label, rows, asked, want] of cases)
    t.equal(tillToShow(rows, asked), want, label);

  const before = { ...session };
  const g = globalThis as unknown as { window: unknown };
  const windowBefore = g.window;
  g.window = { addEventListener() {}, removeEventListener() {} };
  Object.assign(session, {
    role: 'cashier',
    name: 'Thu Sample',
    cashier: { id: 'sample-login-new', fullName: 'Thu Sample' },
    lang: 'en',
    companyView: null,
  });
  try {
    const shown = await sell([HERS_WAITING, HIS_OPEN]);
    t.ok(
      shown.wait &&
        shown.says.includes('TILL-0001') &&
        shown.says.includes('waits for the owner') &&
        !shown.session &&
        !shown.open,
      `her page: TILL-0001 waits for the owner (${JSON.stringify(shown)})`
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
