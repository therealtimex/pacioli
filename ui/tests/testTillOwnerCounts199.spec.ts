/**
 * Task lp1 (issue 199): what the pages say when an approver counts a cashier's
 * till session, or asks for it again: before they count it, before they ask,
 * and on the batch they may not approve. A cashier can ask again for their own
 * once it was rejected, and only then. Synthetic data; en, vi and pl.
 */
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { ownDraftNote } from '../src/lib/ownDraft';
import { session as signedIn } from '../src/lib/session';
import { mountPage, settle, textOf } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const line = (m: Any, id: string) =>
  m.byTest(id).length
    ? textOf(m.byTest(id)[0]).replace(/\s+/g, ' ').trim()
    : '';

const SESSION = {
  name: 'TILL-0007',
  till: 'Main',
  cashier: 'Fay',
  cashierLogin: 'CSH-00000001',
  currency: 'USD',
  openedAt: '2026-12-01T08:00:00.000Z',
  closedAt: null,
  closedBy: null,
  closedByLogin: null,
  status: 'open',
  batch: null,
  expected: [],
  closingCount: [],
  sales: [],
};
const mount = (file: string, session: Any, second: boolean | null) =>
  mountPage(path.join(pages, file), {
    props: file === 'TillSession.vue' ? { name: session.name } : {},
    route: `/till/close?session=${session.name}`,
    mocks: {
      'lib/useApi': {
        token: () => 'synthetic',
        handleError: String,
        api: {
          view: (_: string, route: string) =>
            Promise.resolve(
              route === 'tills'
                ? {
                    tills: [
                      {
                        name: 'Main',
                        currency: 'USD',
                        denominations: ['100'],
                        cashOutAccounts: [],
                      },
                    ],
                  }
                : { session }
            ),
          approvalSettings: () =>
            second === null
              ? Promise.reject(new Error('unreachable'))
              : Promise.resolve({
                  settings: { requireSecondApprover: second },
                }),
          getBatchItems: () =>
            Promise.resolve({
              batch: {
                id: 'APB-0009',
                status: 'rejected',
                effectiveStatus: 'rejected',
                ...(session.batchView ?? {}),
              },
            }),
        },
      },
    },
  } as Any);

for (const [who, cashierLogin, second, key] of [
  ['approver', 'CSH-00000001', true, 'till.close.ownerCountsSecond'],
  ['approver', 'CSH-00000001', false, 'till.close.ownerCountsSelf'],
  ['approver', 'CSH-00000001', null, 'till.close.ownerCountsUnknown'],
  ['approver', null, true, ''],
  ['cashier', 'CSH-00000001', true, ''],
] as const)
  test(`issue 199: the closing page, ${who}, ${
    cashierLogin ? "a cashier's" : 'an owner-run'
  } session, second approver ${String(second)}`, async (t) => {
    signedIn.role = who;
    signedIn.name = 'Owner';
    const m = await mount(
      'TillClose.vue',
      { ...SESSION, cashierLogin },
      second
    );
    await settle(20);
    const said = line(m, 'till-close-owner-counts').replace(/\s+/g, ' ');
    t.ok(m.byTest('till-close-form').length, 'the count is on the page');
    t.equal(
      textOf(m.root).includes(translate('en', 'till.ownerRun')),
      who === 'approver' && !key,
      'the approver-key notice only where this one is not'
    );
    if (!key) t.equal(said, '', 'nothing to say');
    else
      for (const k of ['till.close.ownerCounts', key])
        t.ok(said.includes(translate('en', k, { cashier: 'Fay' })), said);
    m.unmount?.();
    signedIn.role = 'approver';
  });

const closed = {
  ...SESSION,
  closedAt: '2026-12-01T18:00:00.000Z',
  closedBy: 'Fay',
  closedByLogin: 'CSH-00000001',
  status: 'rejected',
  batch: 'APB-0009',
  asksAgain: 'Fay',
};
const counted = {
  ...closed,
  closedBy: 'Owner',
  closedByLogin: null,
  asksAgain: 'Owner',
};
const PENDING = { status: 'closingRequested' };
const STALE = { status: 'pending', effectiveStatus: 'stale' };
const STUCK = {
  status: 'approved',
  effectiveStatus: 'approved',
  needsSecondApprover: true,
  decision: { decision: 'approve', approverId: 'Owner' },
};
/** What is said to whoever is signed in: who, who can't then, the way out. */
for (const [what, who, session, second, recorded, cant, ways] of [
  ['rejected', 'Owner', closed, true, 'asksAgain', 'cantYou', 'wayCashier'],
  [
    'changed while it waits',
    'Owner',
    { ...closed, ...PENDING, batchView: STALE },
    true,
    'asksAgain',
    'cantYou',
    'wayRejectFirst',
  ],
  [
    'approved, and a second approver required since',
    'Owner',
    { ...closed, status: 'approved', batchView: STUCK },
    true,
    'asksAgain',
    'cantYou',
    'wayStuck',
  ],
  [
    'approved and changed since',
    'Owner',
    {
      ...closed,
      status: 'approved',
      batchView: {
        ...STUCK,
        effectiveStatus: 'stale',
        needsSecondApprover: false,
      },
    },
    true,
    'asksAgain',
    'cantYou',
    'wayAskThenReject',
  ],
  ['rejected', 'Owner', closed, false, 'asksAgain', '', ''],
  ['rejected', 'Owner', counted, true, 'counted', 'cantYou', 'wayNone'],
  ['rejected', 'Owner', counted, false, 'counted', '', ''],
  // Another approver than the one who counted: it would lock both out.
  ['rejected', 'Ana', counted, true, 'counted', 'cantBoth', 'wayEither'],
  [
    'changed while it waits',
    'Ana',
    { ...counted, ...PENDING, batchView: STALE },
    true,
    'counted',
    'cantBoth',
    'wayCounter',
  ],
  ['rejected', 'Ana', counted, false, 'counted', '', ''],
] as [string, string, Any, boolean, string, string, string][])
  test(`issue 199: ${who} may ask again, ${
    session.closedByLogin ? 'the cashier closed it' : 'the owner counted it'
  }, ${what}, second approver ${String(second)}`, async (t) => {
    signedIn.role = 'approver';
    signedIn.name = who;
    const m = await mount('TillSession.vue', session, second);
    await settle(20);
    const say = (k: string) =>
      translate('en', `till.session.${k}`, {
        name: session.closedBy,
        cashier: 'Fay',
      });
    const stuck = session.batchView === STUCK;
    const last =
      !stuck && ways && ways !== 'wayNone' ? ` ${say('wayLast')}` : '';
    t.deepEqual(
      [
        line(m, 'till-session-asks-again').startsWith(say(recorded)),
        line(m, 'till-session-asks-cant'),
        line(m, 'till-session-asks-ways'),
        m.byTest('till-session-request-again').length,
      ],
      [true, cant && say(cant), ways && say(ways) + last, 1],
      'what the page says, above the button'
    );
    t.equal(
      line(m, 'till-session-again').includes(say('someoneAsks')),
      cant === 'cantBoth',
      'not told to ask where asking locks both out'
    );
    t.equal(
      line(m, 'till-session-second-alone'),
      stuck
        ? translate('en', 'till.session.secondNowAlone', {
            cashier: 'Fay',
            rest: translate('en', 'batch.secondNowOff'),
          })
        : '',
      'with one approver: the way that asking again would close'
    );
    if (stuck)
      t.ok(
        line(m, 'till-session-again').startsWith(
          translate('en', 'till.session.secondNow', { name: 'Owner' })
        ),
        'and why it can’t post'
      );
    m.unmount?.();
  });

for (const [status, offered] of [
  ['rejected', 1],
  ['closingRequested', 0],
  ['approved', 0],
  ['posted', 0],
] as const)
  test(`issue 199: a cashier's own session, ${status}`, async (t) => {
    signedIn.role = 'cashier';
    signedIn.name = 'Fay';
    const m = await mount(
      'TillSession.vue',
      { ...closed, status, ...(offered ? { rejectedBy: 'Owner' } : {}) },
      true
    );
    await settle(20);
    t.deepEqual(
      [
        m.byTest('till-session-request-again').length,
        m.byTest('till-session-asks-again').length,
      ],
      [offered, 0],
      'the button once rejected; one person, so nothing more to say'
    );
    if (offered)
      t.ok(
        line(m, 'till-session-again').startsWith(
          translate('en', 'till.session.rejectedBy', { name: 'Owner' })
        ),
        'who rejected it, and to ask them why'
      );
    m.unmount?.();
    signedIn.role = 'approver';
  });

test('issue 199: whose own batch it is, and who made it', async (t) => {
  const note = (over: Any) =>
    ownDraftNote({
      draftedBy: 'cashier:CSH-00000001',
      alsoMadeBy: 'Ana',
      countedBy: 'Owner',
      cashiers: true,
      approverKind: 'human',
      approverId: 'Owner',
      requireSecondApprover: true,
      ...over,
    });
  t.deepEqual(
    [
      note({}),
      note({ approverId: 'ana' }),
      note({ requireSecondApprover: false }),
      note({ approverId: 'Third' }),
    ],
    [
      'own.note.cashiersSecond',
      'own.note.cashiersSecond',
      'own.note.cashiersSelf',
      null,
    ],
    'the counter and the asker, nobody else'
  );
  for (const [alsoMadeBy, said] of [
    ['Owner', 'Counted and closed by Owner, for cashier Fay'],
    [
      'Ana',
      'Counted and closed by Owner, for cashier Fay; asked for again by Ana',
    ],
  ]) {
    const m = await mountPage(
      path.resolve(__dirname, '../src/components/DecisionRecord.vue'),
      {
        props: {
          decision: {
            decision: 'approve',
            approverId: 'Third',
            approverKind: 'human',
            decidedAt: '2026-12-01T19:00:00.000Z',
            reason: 'checked',
            signatureValid: true,
          },
          effectiveStatus: 'approved',
          draftedBy: 'Fay',
          alsoMadeBy,
          countedBy: 'Owner',
        },
        mocks: { 'lib/useApi': { token: () => '', api: {} } },
      } as Any
    );
    await settle(2);
    t.equal(line(m, 'decision-drafted-by'), said, `asked by ${alsoMadeBy}`);
    m.unmount?.();
  }
});

/** The batch's page, for a named approver; the cashiers listed or not. */
async function batchPage(id: string, listed: boolean, over: Any = {}) {
  const batch = {
    id: 'APB-0009',
    kind: 'batch',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    batchHash: 'x',
    integrity: { ok: true },
    documents: 0,
    posted: 0,
    decision: null,
    items: [],
    requestedBy: `till:cashier:${id}`,
    draftedBy: `cashier:${id}`,
    alsoMadeBy: 'Owner',
    countedBy: 'Owner',
    requestReason: 'Till session',
    requestedAt: '2026-12-01T18:00:00.000Z',
    ...over,
    summary: {
      count: 0,
      byType: {},
      dateRange: { from: '2026-12-01', to: '2026-12-01' },
      totals: [],
      accounts: [],
      partial: [],
      till: {
        session: 'TILL-0007',
        till: 'Main',
        cashier: 'Fay',
        openedAt: '2026-12-01T08:00:00.000Z',
        closedAt: '2026-12-01T18:00:00.000Z',
        currency: 'USD',
        sales: { count: 0, total: '0' },
        returns: { count: 0, total: '0' },
        discounts: '0',
        taxes: '0',
        loyaltyRedeemed: { points: 0, amount: '0' },
        byMethod: [],
        openingCount: [],
        openingTotal: '0',
        expectedCash: '0',
        closingCount: [],
        closingTotal: '0',
        difference: '0',
        overShort: null,
        cashOut: null,
        ...(over.heldReturns ? { heldReturns: over.heldReturns } : {}),
      },
    },
  };
  const page = await mountPage(path.join(pages, 'BatchDetail.vue'), {
    props: { id: batch.id },
    route: `/a/${batch.id}`,
    mocks: {
      'lib/useApi': {
        token: () => 'synthetic',
        handleError: String,
        api: {
          getBatch: async () => ({ batch }),
          getBatchItems: async () => ({ batch }),
          approvalSettings: async () => ({
            settings: { requireSecondApprover: true },
          }),
          view: async () => ({ rows: [], actions: [] }),
          cashiers: () =>
            listed
              ? Promise.resolve({ cashiers: [{ id, fullName: 'Fay Tran' }] })
              : Promise.reject(new Error('the owner only')),
          waitingCount: async () => 0,
        },
      },
      'lib/build': { checkBuild: async () => false },
    },
  } as Any);
  await settle(20);
  return page;
}

for (const listed of [false, true])
  test(`issue 199: a named approver on the batch, the cashiers ${
    listed ? 'listed' : 'not theirs to list'
  }`, async (t) => {
    signedIn.role = 'approver';
    signedIn.name = 'Ana';
    signedIn.token = `synthetic-${String(listed)}`;
    const id = listed ? 'CSH-00000003' : 'CSH-00000002';
    const m = await batchPage(id, listed);
    t.equal(
      line(m, 'drafted-by'),
      `Counted and closed by Owner, for cashier ${listed ? 'Fay Tran' : 'Fay'}`,
      'whose session it was'
    );
    t.notOk(
      textOf(m.root).includes(translate('en', 'cashiers.someone')),
      'nowhere on the page is it just a cashier'
    );
    t.ok(
      textOf(m.root).includes('Requested at ') &&
        !textOf(m.root).includes('Requested by'),
      'not said to be requested by the cashier'
    );
    m.unmount?.();
    signedIn.token = '';
  });

for (const [who, over, key] of [
  ['Ana', { alsoMadeBy: 'Ana' }, 'own.note.bothWayOutAsked'],
  ['Owner', { alsoMadeBy: 'Ana' }, 'own.note.bothWayOutCounted'],
  ['Owner', {}, 'own.note.countedWayOut'],
  [
    'Ana',
    { alsoMadeBy: 'Ana', countedBy: undefined },
    'own.note.cashiersWayOut',
  ],
  ['Third', { alsoMadeBy: 'Ana' }, ''],
] as [string, Any, string][])
  test(`issue 199: the way out beside Approve, for ${who}: ${
    key || 'none needed'
  }`, async (t) => {
    signedIn.role = 'approver';
    signedIn.name = who;
    signedIn.token = 'synthetic-ways';
    const m = await batchPage('CSH-00000004', false, over);
    t.equal(
      line(m, 'own-note-way-out'),
      key &&
        translate('en', key, { name: 'Fay', counted: 'Owner', second: 'Ana' }) +
          (key === 'own.note.countedWayOut'
            ? ''
            : ` ${translate('en', 'till.session.wayLast')}`),
      'the easy way first'
    );
    m.unmount?.();
    signedIn.token = '';
  });

for (const held of [false, true])
  test(`issue 199: approved by a maker, then a second approver required${
    held ? ', with a return that can’t post' : ''
  }`, async (t) => {
    signedIn.role = 'approver';
    signedIn.name = 'Owner';
    signedIn.token = 'synthetic-stuck';
    const m = await batchPage('CSH-00000005', false, {
      ...STUCK,
      documents: 2,
      decision: {
        decision: 'approve',
        approverId: 'Owner',
        approverKind: 'human',
        decidedAt: '2026-12-01T19:00:00.000Z',
        reason: 'checked',
        selfApproved: true,
        signatureValid: true,
      },
      ...(held
        ? { heldReturns: [{ invoice: 'SINV-2', returnAgainst: 'SINV-1' }] }
        : {}),
    });
    t.ok(
      line(m, 'batch-second-now').startsWith(
        translate('en', 'batch.secondNow', { name: 'Owner' })
      ),
      'why it can’t post'
    );
    t.deepEqual(
      [
        line(m, 'batch-second-now-step'),
        m.byTest('batch-second-now-session').length,
        m.byTest('own-post-send').length,
      ],
      [
        translate('en', held ? 'batch.secondNowHeld' : 'batch.secondNowStep'),
        held ? 0 : 1,
        0,
      ],
      'one step, and no Post that would be refused'
    );
    t.equal(
      line(m, 'batch-second-now-alone'),
      held
        ? ''
        : translate('en', 'batch.secondNowAlone', {
            rest: translate('en', 'batch.secondNowOff'),
          }),
      'and the way with one approver, before asking again'
    );
    t.ok(
      textOf(m.root).includes(translate('en', 'status.unverifiable')),
      'the badge: a new request'
    );
    t.equal(m.byTest('caught-up').length, 0, 'not all caught up');
    m.unmount?.();
    signedIn.token = '';
  });

test('issue 199: every sentence in the three languages, its names filled', (t) => {
  const names = {
    name: 'N1',
    cashier: 'C1',
    counted: 'K1',
    second: 'S1',
    at: 'A1',
    rest: 'R1',
  };
  for (const key of [
    'own.note.cashiersSecond',
    'own.note.cashiersSelf',
    'own.note.cashiersWayOut',
    'own.note.countedWayOut',
    'own.countedForCashier',
    'own.countedForCashierAsked',
    'till.session.cantYou',
    'till.session.cantBoth',
    'till.session.wayEither',
    'till.session.wayCounter',
    'till.session.wayCashier',
    'till.session.wayRejectFirst',
    'till.session.wayAskThenReject',
    'till.session.wayLast',
    'till.session.wayNone',
    'till.session.rejectedBy',
    'till.session.secondNow',
    'till.session.needsNew',
    'till.session.someoneAsks',
    'till.session.askNow',
    'batch.secondNow',
    'batch.secondNowStep',
    'batch.secondNowHeld',
    'batch.secondNowAlone',
    'batch.secondNowOff',
    'till.session.secondNowAlone',
    'till.session.wayStuck',
    'batch.requestedAt',
    'own.refused.secondCashiers',
    'own.note.bothWayOutAsked',
    'own.note.bothWayOutCounted',
    'till.session.counted',
    'till.close.ownerCounts',
    'till.close.ownerCountsSecond',
    'till.close.ownerCountsSelf',
    'till.close.ownerCountsUnknown',
  ]) {
    const said = (['en', 'vi', 'pl'] as Lang[]).map((l) =>
      translate(l, key, names)
    );
    t.ok(
      new Set(said).size === 3 &&
        said.every((s) => s !== key && !/[{}]/.test(s)),
      key
    );
  }
  t.end();
});
