/**
 * issue 235 round 4 (task vn12; Product/UX r4): how often VAT or GST is
 * filed, the card under the return, the server mocked, synthetic data only
 * (rule 9).
 * - the starts offered follow how often (S3-2): Vietnam's calendar
 *   quarters, Singapore's periods lined up with the year end, a change
 *   only where a period of the line before ends;
 * - the page opens on the saved frequency's last ended period (S3-1);
 * - the sentence marks the stretch in force now, never a later one (S3-3);
 * - the owner's form: how often first; a start that no longer fits is
 *   cleared and Save says why; the whole answer is sent; others only read.
 */
import test from 'tape';
import path from 'path';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import {
  lastEndedPeriod,
  periodDays,
  startsFor,
  stretchState,
  vatPeriodKey,
  type TaxFiling,
} from '../src/lib/taxFiling';
import { LANGUAGES } from '../src/locales';
import { forgetCompiled, mountPage, settle } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const CARD = path.resolve(__dirname, '../src/components/TaxFilingCard.vue');
const TOKEN = 'synthetic-owner-key-vn12-r4';

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function ses() {
  if (!shared) {
    before = globalsNow();
    const g = globalThis as Any;
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
    if (!('window' in g))
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
function as(owner: boolean, lang: Lang = 'en') {
  const s = ses();
  s.signIn(
    TOKEN,
    'Sample Owner',
    'approver',
    null,
    owner ? 'owner' : 'APC-0001'
  );
  Object.assign(s.session, { lang });
}
const w = (key: string, vars: Record<string, string> = {}) =>
  (LANGUAGES.find((l) => l.code === 'en')!.messages as Record<string, string>)[
    key
  ].replace(/\{(\w+)\}/g, (_m, k: string) => vars[k]);

let posts: Any[] = [];
let answer: () => unknown = () => ({});
const mocks = () => ({
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    api: {
      setApprovalSettings: async (_token: string, body: Any) => {
        posts.push(body);
        const out = answer();
        if (out instanceof Error) throw out;
        return out;
      },
    },
    token: () => TOKEN,
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
});
const VN: TaxFiling = {
  choice: 'vatFrequency',
  stretches: [],
  savedOn: null,
  actionId: null,
  fyEndMonth: null,
  today: '2027-01-12',
};
async function card(value: TaxFiling, owner = true) {
  as(owner);
  return mountPage(CARD, { mocks: mocks(), props: { value, owner } });
}

test('the starts offered follow how often (S3-2)', (t) => {
  const vq = startsFor('vatFrequency', 3, null, '2027-01-12');
  t.deepEqual(
    [vq[0], vq[1], vq[vq.length - 1]],
    ['2020-01', '2020-04', '2028-01'],
    'Vietnam: calendar quarters, 2020 to twelve months ahead'
  );
  t.ok(
    startsFor('vatFrequency', 1, null, '2027-01-12').includes('2026-08'),
    'monthly: any month'
  );
  const sg = startsFor('gstPeriod', 3, 3, '2027-01-12');
  t.deepEqual(
    sg.slice(0, 4),
    ['2020-01', '2020-04', '2020-07', '2020-10'],
    'a March year end: periods from April, July, October, January'
  );
  t.deepEqual(
    startsFor('gstPeriod', 6, 8, '2027-01-12').slice(0, 2),
    ['2020-03', '2020-09'],
    'an August year end, six months: September and March'
  );
  t.deepEqual(startsFor('gstPeriod', 3, null, '2027-01-12'), [], 'no year end');
  t.deepEqual(
    startsFor('vatFrequency', 1, null, '2027-01-12', {
      from: '2026-07',
      months: 3,
    }).slice(0, 3),
    ['2026-10', '2027-01', '2027-04'],
    'after a quarterly line: where one of its quarters ends'
  );
  t.end();
});

test('the page opens on the last ended period (S3-1); the line in force (S3-3)', (t) => {
  const two = [
    { from: '2026-07', months: 3 as const },
    { from: '2027-01', months: 1 as const },
  ];
  t.deepEqual(
    lastEndedPeriod(two, '2027-01-12'),
    { from: '2026-10', to: '2026-12', months: 3 },
    'in January, monthly from January: the last quarter'
  );
  t.equal(vatPeriodKey(lastEndedPeriod(two, '2027-01-12')!), '2026-Q4');
  t.equal(vatPeriodKey(lastEndedPeriod(two, '2027-02-03')!), '2027-01');
  t.equal(
    lastEndedPeriod([{ from: '2026-07', months: 3 }], '2026-08-10'),
    null,
    'the first quarter not ended: none (the page’s own default)'
  );
  t.deepEqual(
    periodDays(lastEndedPeriod([{ from: '2026-03', months: 6 }], '2027-01-12')!),
    { from: '2026-03-01', to: '2026-08-31' },
    'six months, as days'
  );
  t.deepEqual(
    [0, 1].map((i) => stretchState(two, i, '2026-12-31')),
    ['now', 'later'],
    'a change saved ahead is not in force yet'
  );
  t.deepEqual(
    [0, 1].map((i) => stretchState(two, i, '2027-01-12')),
    ['ended', 'now']
  );
  t.end();
});

test('the card: not saved; others only read', async (t) => {
  let p = await card(VN, false);
  t.equal(p.text('tax-filing-now'), w('taxFiling.noneVat'));
  t.equal(p.one('tax-filing-change'), null, 'the owner’s only');
  p.unmount();
  p = await card({
    ...VN,
    stretches: [
      { from: '2026-07', months: 3 },
      { from: '2027-04', months: 1 },
    ],
  });
  t.ok(p.one('tax-filing-line-now'), 'quarterly: in force now');
  t.ok(p.one('tax-filing-line-later'), 'monthly from April: later');
  t.ok(p.text('tax-filing-line-later').includes(w('taxFiling.later')));
  t.ok(p.one('tax-filing-change'));
  p.unmount();
  t.end();
});

test('the owner’s form: how often first, a start that no longer fits is cleared, the whole answer sent', async (t) => {
  const p = await card({ ...VN, stretches: [{ from: '2026-07', months: 3 }] });
  const fire = async (id: string, event: string, e: unknown) => {
    await (p.one(id)!.props[event] as Any)(e);
    await settle(8);
  };
  const submit = () =>
    fire('tax-filing-form', 'onSubmit', { preventDefault() {} });
  posts = [];
  await p.click('tax-filing-change');
  await p.click('tax-filing-add');
  await submit();
  t.equal(posts.length, 0, 'a line with nothing chosen: not sent');
  t.ok(p.text('tax-filing-issue').includes(w('taxFiling.r.often')));
  await fire('tax-filing-often-1', 'onChange', { target: { value: '1' } });
  await fire('tax-filing-from-1', 'onChange', { target: { value: '2026-08' } });
  await submit();
  t.equal(posts.length, 0, 'August is inside the quarter: cleared, not sent');
  t.ok(p.text('tax-filing-issue').includes(w('taxFiling.r.start')));
  await fire('tax-filing-from-1', 'onChange', { target: { value: '2027-01' } });
  answer = () => ({
    taxFilingFrequencyRequest: {
      changed: true,
      actionId: 'APA-235',
      words: 'x',
    },
  });
  await submit();
  t.deepEqual(posts.map((b) => b.taxFilingFrequency), [
    {
      stretches: [
        { from: '2026-07', months: 3 },
        { from: '2027-01', months: 1 },
      ],
    },
  ]);
  t.ok(p.text('tax-filing-notice').includes('APA-235'));

  answer = () =>
    new ApiError(400, 'VALIDATION_ERROR', 'no', {
      field: 'taxFilingFrequency.stretches[0].from',
    });
  await p.click('tax-filing-change');
  await submit();
  t.ok(p.one('tax-filing-issue'), 'the server’s refusal at its line');
  answer = () => new ApiError(500, 'INTERNAL', 'x');
  await submit();
  t.ok(p.one('tax-filing-error'));
  t.ok(p.one('tax-filing-form'), 'the form stays');
  p.unmount();
  t.end();
});

test('teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
