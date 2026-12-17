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
for (const [what, session, second, keys] of [
  ['the cashier closed it', closed, true, ['asksAgain', 'asksAgainCashier']],
  ['the cashier closed it', closed, false, ['asksAgain']],
  // The same person: still said, since the cashier is recorded too.
  ['the owner counted it', counted, true, ['counted', 'countedSecond']],
  ['the owner counted it', counted, false, ['counted']],
] as const)
  test(`issue 199: asking again, ${what}, second approver ${String(
    second
  )}`, async (t) => {
    signedIn.role = 'approver';
    signedIn.name = 'Owner';
    const m = await mount('TillSession.vue', session, second);
    await settle(20);
    t.equal(
      line(m, 'till-session-asks-again'),
      keys
        .map((k) =>
          translate('en', `till.session.${k}`, {
            name: session.closedBy,
            cashier: 'Fay',
          })
        )
        .join(' '),
      'what the page says'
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
    const m = await mount('TillSession.vue', { ...closed, status }, true);
    await settle(20);
    t.deepEqual(
      [
        m.byTest('till-session-request-again').length,
        m.byTest('till-session-asks-again').length,
      ],
      [offered, 0],
      'the button once rejected; one person, so nothing more to say'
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

for (const listed of [false, true])
  test(`issue 199: a named approver on the batch, the cashiers ${
    listed ? 'listed' : 'not theirs to list'
  }`, async (t) => {
    signedIn.role = 'approver';
    signedIn.name = 'Ana';
    signedIn.token = `synthetic-${String(listed)}`;
    const id = listed ? 'CSH-00000003' : 'CSH-00000002';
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
        },
      },
    };
    const m = await mountPage(path.join(pages, 'BatchDetail.vue'), {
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
    t.equal(
      line(m, 'drafted-by'),
      `Counted and closed by Owner, for cashier ${listed ? 'Fay Tran' : 'Fay'}`,
      'whose session it was'
    );
    t.notOk(
      textOf(m.root).includes(translate('en', 'cashiers.someone')),
      'nowhere on the page is it just a cashier'
    );
    m.unmount?.();
    signedIn.token = '';
  });

test('issue 199: every sentence in the three languages, its names filled', (t) => {
  const names = { name: 'N1', cashier: 'C1', counted: 'K1', second: 'S1' };
  for (const key of [
    'own.note.cashiersSecond',
    'own.note.cashiersSelf',
    'own.note.cashiersWayOut',
    'own.note.countedWayOut',
    'own.countedForCashier',
    'own.countedForCashierAsked',
    'till.session.asksAgainCashier',
    'till.session.counted',
    'till.session.countedSecond',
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
