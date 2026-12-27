/**
 * Issue 408, words: a till session's page names the one reason for which its
 * batch is asked for again, as the batch says it; the list of sessions doesn't
 * call such a session approved; and a named approver's lapse names the key
 * change that Pacioli recorded. Synthetic data; en, vi and pl.
 */
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { session as signedIn } from '../src/lib/session';
import { whyAgain } from '../src/lib/till';
import { mountPage, settle, textOf } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const src = path.resolve(__dirname, '../src');
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const flat = (n: Any) => textOf(n).replace(/\s+/g, ' ').trim();
const SESSION = {
  name: 'TILL-0007',
  till: 'Main',
  cashier: 'Fay',
  cashierLogin: null,
  currency: 'USD',
  openedAt: '2026-12-01T08:00:00.000Z',
  closedAt: '2026-12-01T18:00:00.000Z',
  closedBy: 'Owner',
  closedByLogin: null,
  status: 'approved',
  batch: 'APB-0009',
  expected: [],
  closingCount: [],
  sales: [],
};
const APPROVED = { status: 'approved', effectiveStatus: 'approved' };
const lapsed = (code: string, more = {}) => ({
  ...APPROVED,
  effectiveStatus: 'lapsed',
  lapsed: {
    at: null,
    code,
    by: null,
    message: 'in English',
    discarded: { schemaName: 'SalesInvoice', name: 'SINV-1' },
    ...more,
  },
});
const UNVERIFIED = 'APPROVER_SIGN_IN_UNVERIFIED';
const AT = '2026-12-02T09:30:00.000Z';
/** [the session's status, its batch, the reason's key]. */
const CASES: [string, Any, string | null][] = [
  ['approved', { ...APPROVED, effectiveStatus: 'unverifiable' }, 'key'],
  ['approved', lapsed(UNVERIFIED, { keyReplacedAt: AT }), 'signInKey'],
  ['approved', lapsed(UNVERIFIED), 'signIn'],
  ['approved', lapsed('APPROVER_REVOKED'), 'revoked'],
  ['approved', lapsed('BUSINESS_RULE_VIOLATION'), 'discarded'],
  ['approved', lapsed('APPROVER_KEY_REPLACED'), 'discarded'],
  ['approved', { ...APPROVED, effectiveStatus: 'stale' }, 'changed'],
  [
    'approved',
    { ...APPROVED, effectiveStatus: 'partly-posted', notCurrent: [{}] },
    'changed',
  ],
  [
    'closingRequested',
    { status: 'pending', effectiveStatus: 'stale' },
    'changed',
  ],
  ['approved', { ...APPROVED, rulesNotMet: 'words' }, 'rules'],
  ['rejected', { status: 'rejected', effectiveStatus: 'rejected' }, 'rejected'],
  ['approved', null, null],
];
const mount = (file: string, answer: Any, batch: Any = null, props = {}) =>
  mountPage(path.join(src, file), {
    props,
    route: '/till/sessions',
    mocks: {
      'lib/useApi': {
        token: () => 'synthetic',
        handleError: String,
        api: {
          view: () => Promise.resolve(answer),
          approvalSettings: () =>
            Promise.resolve({ settings: { requireSecondApprover: true } }),
          getBatchItems: () =>
            batch
              ? Promise.resolve({ batch: { id: 'APB-0009', ...batch } })
              : Promise.reject(new Error('unreachable')),
        },
      },
    },
  } as Any);
const as = (lang: Lang) => {
  signedIn.lang = lang;
  signedIn.role = 'approver';
  signedIn.name = 'Owner';
};

for (const lang of LANGS)
  test(`408 page: one reason, the one that applies, ${lang}`, async (t) => {
    as(lang);
    const say = (k: string) => translate(lang, `till.session.${k}`);
    /** A sentence up to its first place. */
    const start = (k: string) => say(`why.${k}`).split('{')[0];
    for (const [status, batch, reason] of CASES) {
      const m = await mount(
        'pages/TillSession.vue',
        { session: { ...SESSION, status } },
        batch,
        { name: 'TILL-0007' }
      );
      await settle(20);
      const said = flat(m.byTest('till-session-again')[0]);
      const label = `${status}, ${String(batch?.effectiveStatus)}: ${said}`;
      if (!reason) t.ok(said.startsWith(say('againHelp')), label);
      else {
        t.ok(said.startsWith(start(reason)), label);
        t.ok(said.includes(` ${say('askNow')}`), 'then what asking does');
        t.notOk(said.includes(say('againHelp')), 'not all of them');
        t.notOk(/[{}]/.test(said), 'its places filled');
        if (reason === 'signInKey') t.ok(said.includes('2026'), 'with when');
      }
      const words = flat(m.byTest('till-session-status')[0]);
      if (status === 'approved')
        t.ok(words.includes(translate(lang, 'status.unverifiable')), words);
      m.unmount?.();
    }
    // Asking would lock both approvers out: the reason, and not told to ask.
    const m = await mount(
      'pages/TillSession.vue',
      {
        session: {
          ...SESSION,
          cashierLogin: 'CSH-00000001',
          asksAgain: 'Ana',
        },
      },
      { ...APPROVED, effectiveStatus: 'unverifiable' },
      { name: 'TILL-0007' }
    );
    await settle(20);
    const said = flat(m.byTest('till-session-again')[0]);
    t.ok(said.startsWith(`${say('why.key')} ${say('someoneAsks')}`), said);
    t.notOk(said.includes(say('askNow')), said);
    m.unmount?.();
    as('en');
  });

test('408 page: a second approver missing has its own words', (t) => {
  as('en');
  t.equal(
    whyAgain({ status: 'approved' }, {
      ...APPROVED,
      needsSecondApprover: true,
    } as Any),
    null
  );
  t.end();
});

for (const lang of LANGS)
  test(`408 list: not "Approved" when it is asked for again, ${lang}`, async (t) => {
    as(lang);
    const one = (name: string, status: string, more = {}) => ({
      ...SESSION,
      name,
      status,
      sales: 1,
      total: '200.00',
      ties: null,
      ...more,
    });
    const m = await mount('pages/TillSessions.vue', {
      sessions: [
        one('TILL-0003', 'approved', { needsRequest: true }),
        one('TILL-0002', 'approved'),
        one('TILL-0001', 'closingRequested'),
      ],
    });
    await settle(20);
    const rows = m.byTest('till-session-row').map(flat);
    const badge = (k: string) => translate(lang, k);
    t.ok(rows[0].includes(badge('status.unverifiable')), rows[0]);
    t.notOk(rows[0].includes(badge('till.status.approved')), 'not approved');
    t.ok(rows[1].includes(badge('till.status.approved')), rows[1]);
    t.notOk(rows[1].includes(badge('status.unverifiable')));
    t.ok(rows[2].includes(badge('till.status.closingRequested')), rows[2]);
    m.unmount?.();
    as('en');
  });

for (const lang of LANGS)
  test(`408 lapse: it names the recorded key change, ${lang}`, async (t) => {
    as(lang);
    const say = (k: string) => translate(lang, `lapsed.${k}`);
    for (const till of [null, 'TILL-0007'])
      for (const at of [AT, undefined]) {
        const m = await mount('components/LapsedNote.vue', {}, null, {
          batch: !!till,
          tillSession: till,
          lapsed: lapsed(UNVERIFIED, at ? { keyReplacedAt: at } : {}).lapsed,
        });
        const said = flat(m.byTest('lapsed-unverified')[0]);
        const named = said.includes(say('keyReplaced').split('{at}')[1]);
        t.equal(named, !!at, said);
        t.equal(said.includes(say('cantTell')), !at, 'or that nobody can tell');
        t.ok(said.startsWith(say('nothingPosted')));
        t.ok(said.includes(say(till ? 'unverifiedTill' : 'unverified')));
        t.equal(said.includes('2026'), !!at, 'the day has its year');
        m.unmount?.();
      }
    as('en');
  });
