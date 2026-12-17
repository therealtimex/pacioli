/**
 * Task vn11 (issue 111; Product/UX vn11 ask 2; lead's OK): the Related
 * parties page, the owner's form and the CIT return's line, the server
 * mocked, synthetic data only (shared rule 9).
 * - the page: each party's relationship in full, its dates, who last
 *   changed it; one that ended is last, with its badge (S4-3);
 * - the form: 12 checkboxes under four headings (S3-1, ask 12), closed
 *   behind "Change these" (S3-2), an older "(đ) or (e)" with nothing ticked
 *   (S4-5); one is stored as the main one, which the owner never sees;
 * - the years whose CIT return starts or stops showing the cap, before
 *   Save, both ways (S3-3); "Remove this mark" apart, asked again (S2-1);
 * - a name nobody has: one press adds it and saves (S4-4);
 * - the dates in the app's own field, a half-typed one refused;
 * - the CIT return: one line in the cap's place, the link the owner's only.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import {
  citReturnBack,
  ended,
  listed,
  markLink,
  NOT_RELATED,
  picksOf,
  picksProblem,
  relatedBody,
  relatedRefusal,
  RELATION_GROUPS,
  yearsChanged,
} from '../src/lib/relatedParties';
import type { RelatedParties } from '../src/lib/relatedParties';
import { LANGUAGES } from '../src/locales';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/RelatedParties.vue');
const SHEET = path.join(src, 'components/CitReturnSheet.vue');
const TOKEN = 'synthetic-owner-key-vn11b';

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
type Who = 'owner' | 'approver' | 'viewer';
function as(who: Who, lang: Lang = 'en') {
  const s = ses();
  if (who === 'viewer') s.signIn(TOKEN, 'Sample Viewer', 'viewer', null, null);
  else
    s.signIn(
      TOKEN,
      'Sample Owner',
      'approver',
      null,
      who === 'owner' ? 'owner' : 'APC-0001'
    );
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-vn', name: 'Sample VN (sample)', currency: 'VND' },
    companyView: {
      companyName: 'Sample VN (sample)',
      currency: 'VND',
      country: 'Vietnam',
    },
  });
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const inLang =
  (lang: Lang) =>
  (key: string, vars: Record<string, string> = {}) =>
    words(lang)[key].replace(/\{(\w+)\}/g, (_m, k: string) => vars[k]);
const w = inLang('en');
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

const LETTERS = ['a', 'b', 'c', 'd', 'dd', 'e', 'g', 'h', 'i', 'k', 'l', 'm'];
const PARENT = 'Gamma Holdings (sample)';
const LENDER = 'Delta Finance (sample)';
const OLDER = 'Epsilon Trading (sample)';
const NEW = 'Zeta Capital (sample)';
const year = (y: string, related: string[]) => ({
  year: y,
  from: `${y}-01-01`,
  to: `${y}-12-31`,
  related,
});
const VIEW: RelatedParties = {
  parties: [
    {
      party: LENDER,
      relationship: 'd',
      since: '2025-03-01',
      until: '2025-06-30',
      lastChange: null,
    },
    {
      party: PARENT,
      relationship: 'a',
      since: '2026-01-01',
      until: null,
      lastChange: { on: '2026-12-15', by: 'Sample Owner', reason: 'register' },
    },
    {
      party: OLDER,
      relationship: 'de',
      since: '2026-02-01',
      until: null,
      lastChange: { on: '2026-12-14', by: 'Sample Owner', reason: null },
    },
  ],
  relationships: LETTERS,
  citYears: [
    year('2024', []),
    year('2025', [LENDER]),
    year('2026', [PARENT, OLDER]),
  ],
};

let posts: Any[] = [];
let reads = 0;
let view: () => unknown = () => ({ relatedParties: VIEW });
let answer: () => unknown = () => ({});
const did = (party: string, added = false) => ({
  settings: {},
  changed: true,
  actionId: 'APA-0412',
  relatedPartyRequest: {
    party,
    added,
    changed: true,
    actionId: 'APA-0412',
    after: NOT_RELATED,
  },
});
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
      view: async (_token: string, name: string) => {
        if (name !== 'related-parties') throw new Error(name);
        reads++;
        const out = view();
        if (out instanceof Error) throw out;
        return out;
      },
      partyNames: async () => ({
        settings: {},
        parties: { names: [], truncated: false },
      }),
    },
    token: () => TOKEN,
    handleError,
  },
});

let focused: string[] = [];
/** Record each focus by id; returns what puts the document back. */
function watchFocus() {
  const doc = (globalThis as Any).document;
  const was = doc.getElementById;
  doc.getElementById = (id: string) => ({ focus: () => focused.push(id) });
  return () => (doc.getElementById = was);
}
async function page(who: Who = 'owner', query = '', lang: Lang = 'en') {
  as(who, lang);
  posts = [];
  reads = 0;
  focused = [];
  return mountPage(PAGE, { mocks: mocks(), route: `/related-parties${query}` });
}
type Page = Awaited<ReturnType<typeof page>>;
const fire = async (p: Page, id: string, event: string, e: unknown) => {
  const h = p.one(id)?.props[event];
  if (typeof h !== 'function') throw new Error(`no ${event} on ${id}`);
  await (h as (e: unknown) => unknown)(e);
  await settle(8);
};
const pick = (p: Page, id: string) =>
  fire(p, id, 'onChange', { target: { checked: true } });
const untick = (p: Page, id: string) =>
  fire(p, id, 'onChange', { target: { checked: false } });
const type = (p: Page, id: string, value: string) =>
  fire(p, id, 'onInput', { target: { value } });
const submit = (p: Page) =>
  fire(p, 'related-form', 'onSubmit', { preventDefault() {} });
const boxes = (p: Page) =>
  allNodes(p.one('related-choices')!).filter(
    (n: TestNode) => n.props.type === 'checkbox'
  );
const order = (p: Page) =>
  allNodes(p.root)
    .map((n: TestNode) => String(n.props['data-test'] ?? ''))
    .filter((x) => x.startsWith('related-row-'))
    .map((x) => x.slice('related-row-'.length));

test('vn11 related 1: each party with its relationship, dates and last change; one that ended is last', async (t) => {
  const p = await page();
  t.deepEqual(order(p), [PARENT, OLDER, LENDER], 'ended last (S4-3)');
  t.equal(p.text(`related-rel-of-${PARENT}`), w('related.rel.a'));
  t.equal(
    p.text(`related-rel-of-${OLDER}`),
    w('related.rel.de'),
    'says to choose which'
  );
  t.equal(
    p.text(`related-dates-${PARENT}`),
    w('related.dates.since', { since: '2026-01-01' })
  );
  t.equal(
    p.text(`related-dates-${LENDER}`),
    w('related.dates.both', { since: '2025-03-01', until: '2025-06-30' })
  );
  t.ok(
    p
      .text(`related-row-${LENDER}`)
      .includes(w('related.ended', { until: '2025-06-30' }))
  );
  t.equal(
    p.text(`related-changed-${PARENT}`),
    w('fctTerms.changedWhy', {
      date: '2026-12-15',
      who: 'Sample Owner',
      why: 'register',
    })
  );
  t.equal(
    p.text(`related-changed-${OLDER}`),
    w('fctTerms.changed', { date: '2026-12-14', who: 'Sample Owner' }),
    'no reason given: none shown'
  );
  t.equal(p.one('related-owner-only'), null);
  p.unmount();
});

test('vn11 related 2: an approver reads and changes nothing, even from the link; none marked says only that', async (t) => {
  let p = await page('approver', '?mark=1&from=cit-return&year=2026');
  t.ok(p.one(`related-row-${PARENT}`));
  for (const id of [`related-change-${PARENT}`, 'related-mark', 'related-form'])
    t.equal(p.one(id), null, id);
  t.equal(p.text('related-owner-only'), w('related.ownerOnly'));
  p.unmount();
  view = () => ({ relatedParties: { ...VIEW, parties: [] } });
  p = await page();
  t.equal(p.text('related-none'), w('related.none'));
  p.unmount();
  view = () => new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'not Vietnam');
  p = await page();
  t.equal(p.text('related-refused'), w('related.notVietnam'));
  t.equal(p.one('related-mark'), null);
  p.unmount();
  view = () => ({ relatedParties: VIEW });
});

test('vn11 related 3: mark one: the 12 under four headings, never "đ or e"; (d) explains itself once chosen; the years named; the save', async (t) => {
  const p = await page();
  const back = watchFocus();
  await p.click('related-mark');
  t.deepEqual(
    boxes(p).map((n) =>
      String(n.props['data-test']).slice('related-rel-'.length)
    ),
    RELATION_GROUPS.flatMap(([, l]) => [...l]),
    'all 12, in the groups’ order'
  );
  t.equal(boxes(p).length, 12);
  t.equal(boxes(p).filter((n) => n.props.checked).length, 0, 'none chosen');
  t.equal(p.one('related-remove-part'), null, 'nothing to remove yet');
  t.equal(p.one('related-d-help'), null);
  await type(p, 'related-party', NEW);
  await pick(p, 'related-rel-d');
  t.equal(p.text('related-d-help'), w('related.rel.dHelp'));
  t.equal(
    p.one('related-rel-d')!.props['aria-describedby'],
    p.one('related-d-help')!.props.id
  );
  await untick(p, 'related-rel-d');
  t.equal(p.one('related-d-help'), null);
  // Ticked in any order, saved in the decree's.
  await pick(p, 'related-rel-k');
  await pick(p, 'related-rel-dd');
  // No dates: every year. 2025 and 2026 have one already.
  t.equal(
    p.text('related-years-shows'),
    w('related.years.shows', { years: '2024' })
  );
  t.equal(p.one('related-years-hides'), null);
  await type(p, 'related-since', '2026-03-01');
  t.equal(p.one('related-years'), null, '2026 shows it already');
  answer = () => did(NEW);
  await submit(p);
  t.equal(posts.length, 1);
  t.deepEqual(posts[0].relatedParty, {
    party: NEW,
    relationship: 'dd',
    also: ['k'],
    since: '2026-03-01',
  });
  t.equal(posts[0].reason, 'No reason given.');
  t.equal(reads, 2, 'read again');
  t.ok(
    p
      .text('related-notice')
      .includes(w('related.saved.marked', { party: NEW, id: 'APA-0412' }))
  );
  t.ok(
    allNodes(p.one('related-notice')!).some(
      (n: TestNode) =>
        /whitespace-nowrap/.test(String(n.props.class ?? '')) &&
        textOf(n) === 'APA-0412'
    ),
    'the number stays on one line (ask 2b S4)'
  );
  t.equal(focused[focused.length - 1], 'rel-notice');
  back();
  p.unmount();
});

test('vn11 related 4: change one: the list closed behind "Change these" (S3-2); an older "đ or e" has nothing chosen (S4-5)', async (t) => {
  const p = await page();
  const back = watchFocus();
  await p.click(`related-change-${PARENT}`);
  t.ok(p.text('related-current').includes(w('related.rel.a')));
  t.equal(p.one('related-choices'), null);
  await p.click('related-another');
  t.equal(boxes(p).length, 12);
  t.equal(focused[focused.length - 1], 'rel-form-rel-a', 'on the current one');
  await p.click('related-cancel');
  t.equal(p.one('related-form'), null);
  t.match(focused[focused.length - 1], /^rel-change-/);

  await p.click(`related-change-${OLDER}`);
  t.equal(boxes(p).filter((n) => n.props.checked).length, 0);
  await submit(p);
  t.equal(posts.length, 0);
  t.equal(p.text('related-relationship-issue'), w('related.r.relationship'));
  await pick(p, 'related-rel-e');
  answer = () => did(OLDER);
  await submit(p);
  t.deepEqual(posts[0].relatedParty, { party: OLDER, relationship: 'e' });
  back();
  p.unmount();
});

test('vn11 related 5: "Related until" keeps the year’s cap; "Remove this mark" asks again, names the year, then clears it (S2-1)', async (t) => {
  const p = await page();
  const back = watchFocus();
  await p.click(`related-change-${LENDER}`);
  t.equal(p.one('related-years'), null);
  const untilError = () => {
    const n = allNodes(p.root).find(
      (x: TestNode) => x.props.id === 'rel-form-until-error'
    );
    return n ? textOf(n).trim() : '';
  };
  t.ok(p.text('related-remove-part').includes(w('related.remove.help')));
  await type(p, 'related-until', '2024-12-31');
  t.equal(untilError(), '', 'said on Save only');
  await submit(p);
  t.equal(untilError(), w('related.r.until'));
  await type(p, 'related-until', '2025-01-31');
  await submit(p);
  t.equal(posts.length, 0, 'still before the start');
  await type(p, 'related-until', '2025-09-30');
  t.equal(p.one('related-years'), null, 'ended in 2025: 2025 keeps its cap');

  await p.click('related-remove');
  t.equal(focused[focused.length - 1], 'rel-form-remove-title');
  t.equal(
    p.text('related-remove-title'),
    w('related.remove.ask', { party: LENDER })
  );
  t.ok(p.text('related-form').includes(w('related.remove.ended')));
  t.equal(
    p.text('related-years-hides'),
    w('related.years.hides', { years: '2025' })
  );
  t.ok(p.text('related-years').includes(w('related.years.filed')));
  t.equal(p.one('related-save'), null);
  t.equal(posts.length, 0, 'nothing sent yet');
  await submit(p);
  t.equal(posts.length, 0, 'Enter in the reason removes nothing');
  await p.click('related-remove-no');
  t.equal(p.one('related-years'), null);
  t.ok(p.one('related-save'));
  await p.click('related-remove');
  answer = () => did(LENDER);
  await p.click('related-remove-yes');
  t.deepEqual(posts[0].relatedParty, { party: LENDER, relationship: null });
  t.ok(
    p
      .text('related-notice')
      .includes(w('related.saved.removed', { party: LENDER, id: 'APA-0412' }))
  );
  back();
  p.unmount();
});

test('vn11 related 6: a name nobody has: one press adds it and saves (S4-4, ask 2b S3-1); one nearly the same is named', async (t) => {
  const none = () =>
    new ApiError(404, 'NOT_FOUND', 'x', { field: 'relatedParty.party' });
  const p = await page();
  const back = watchFocus();
  await p.click('related-mark');
  await submit(p);
  t.equal(p.text('related-party-issue'), w('related.r.party'));
  t.equal(p.one('related-add'), null, 'no name, nothing to add');
  await type(p, 'related-party', NEW);
  await pick(p, 'related-rel-a');
  answer = none;
  await submit(p);
  t.equal(posts[0].relatedParty.addParty, undefined, 'not asked for yet');
  t.equal(
    p.text('related-party-issue'),
    w('related.r.noParty', { party: NEW })
  );
  t.equal(p.text('related-add'), w('related.f.add', { party: NEW }));
  t.match(w('related.f.add', { party: NEW }), /and save$/, 'it says it saves');

  answer = () =>
    new ApiError(409, 'CONFLICT', 'x', {
      field: 'relatedParty.party',
      existing: { name: 'ZETA CAPITAL (sample)' },
    });
  await p.click('related-add');
  t.equal(posts[1].relatedParty.addParty, true);
  t.equal(
    p.text('related-party-issue'),
    w('related.r.similar', { other: 'ZETA CAPITAL (sample)' })
  );
  t.equal(p.one('related-add'), null, 'no adding a second one');

  // An open lead has the name: it isn't in the list, so not "pick it".
  answer = none;
  await submit(p);
  answer = () =>
    new ApiError(409, 'CONFLICT', 'x', {
      field: 'relatedParty.party',
      existing: { schemaName: 'Lead', name: NEW, status: 'Open' },
    });
  await p.click('related-add');
  t.equal(
    p.text('related-party-issue'),
    w('related.r.lead', { other: NEW }),
    'the way out for a lead (verifier v3)'
  );
  posts.splice(2);

  // The save fails: the next Save still adds it, for this name only.
  answer = none;
  await submit(p);
  t.equal(posts[2].relatedParty.addParty, undefined, 'asked for again');
  answer = () => new ApiError(500, 'INTERNAL', 'down');
  await p.click('related-add');
  t.equal(p.text('related-error'), 'INTERNAL: down');
  t.equal(p.text('related-adding'), w('related.f.adding', { party: NEW }));
  t.equal(focused[focused.length - 1], 'rel-form-save');
  await type(p, 'related-party', `${NEW} B`);
  t.equal(p.one('related-adding'), null, 'another name: asked again');
  await type(p, 'related-party', NEW);
  answer = none;
  await submit(p);
  t.equal(posts[4].relatedParty.addParty, undefined);

  answer = () => did(NEW, true);
  await p.click('related-add');
  t.deepEqual(posts[5].relatedParty, {
    party: NEW,
    relationship: 'a',
    addParty: true,
  });
  t.equal(posts.length, 6, 'one press, one save');
  t.ok(
    p
      .text('related-notice')
      .includes(w('related.saved.added', { party: NEW, id: 'APA-0412' }))
  );
  back();
  p.unmount();
});

test('vn11 related 6b: the dates are YYYY-MM-DD in every browser; one half typed is refused, never saved as none (ask 2b S3-2)', async (t) => {
  const p = await page();
  const back = watchFocus();
  await p.click(`related-change-${PARENT}`);
  for (const id of ['related-since', 'related-until'])
    t.equal(p.one(id)!.props.type, 'text', `${id}: the app's own field`);
  t.equal(p.one('related-since')!.props.value, '2026-01-01');
  for (const bad of ['2026-0', '02/01/2026', '2026-02-30']) {
    await type(p, 'related-since', bad);
    t.equal(p.one('related-years'), null, 'no year said from half a date');
    await submit(p);
    t.equal(posts.length, 0, `${bad}: nothing sent`);
    t.equal(focused[focused.length - 1], 'rel-form-since');
    t.ok(p.one('related-since')!.props['aria-invalid'], 'said at the field');
  }
  // Put right: what it was before is no change; empty is one.
  await type(p, 'related-since', '2026-01-01');
  t.notOk(p.one('related-since')!.props['aria-invalid']);
  await type(p, 'related-since', '');
  await type(p, 'related-until', '2026-1');
  await p.click('related-remove');
  await p.click('related-remove-no');
  answer = () => did(PARENT);
  await submit(p);
  t.deepEqual(posts[0].relatedParty, { party: PARENT, since: null });
  back();
  p.unmount();
});

test('vn11 related 7: a typed name already marked shows what it has; nothing changed sends nothing; a failed save stays', async (t) => {
  const p = await page();
  await p.click('related-mark');
  await type(p, 'related-party', PARENT);
  t.ok(p.text('related-current').includes(w('related.rel.a')));
  t.ok(p.one('related-remove-part'));
  await submit(p);
  t.equal(posts.length, 0);
  t.ok(p.text('related-notice').includes(w('fctTerms.saved.nothing')));
  await p.click(`related-change-${PARENT}`);
  await type(p, 'related-since', '');
  await type(p, 'related-why', 'annex 1');
  answer = () => new ApiError(500, 'INTERNAL', 'down');
  await submit(p);
  t.equal(posts[0].reason, 'annex 1');
  t.deepEqual(posts[0].relatedParty, { party: PARENT, since: null });
  t.equal(p.text('related-error'), 'INTERNAL: down');
  t.ok(p.one('related-form'), 'still open');
  answer = () => did(PARENT);
  view = () => new ApiError(500, 'INTERNAL', 'down');
  await submit(p);
  t.ok(p.one('related-stale'), 'saved, but the list is from before');
  t.ok(p.one('related-notice'));
  view = () => ({ relatedParties: VIEW });
  await p.click('related-again');
  t.equal(p.one('related-stale'), null);
  p.unmount();
});

test('vn11 related 8: from the CIT return: the form is open, and the way back is in the saved line', async (t) => {
  let p = await page('owner', '?mark=1&from=cit-return&year=2024');
  t.ok(p.one('related-party'), 'open on the name');
  await type(p, 'related-party', NEW);
  await pick(p, 'related-rel-m');
  answer = () => did(NEW);
  await submit(p);
  t.deepEqual(
    p.route().query,
    { from: 'cit-return', year: '2024' },
    'the address no longer opens the form; the way back stays'
  );
  t.ok(p.text('related-notice-back').includes(w('related.backToCit')));
  t.match(
    p.text('related-notice'),
    /APA-0412\. Back/,
    'a space before the link'
  );
  t.equal(p.one('related-form'), null);
  p.unmount();
  view = () => new ApiError(0, 'NETWORK', 'offline');
  p = await page('owner', '?mark=1&from=cit-return&year=2024');
  t.equal(p.one('related-form'), null);
  t.equal(p.one(`related-row-${PARENT}`), null);
  p.unmount();
  view = () => ({ relatedParties: VIEW });
});

for (const lang of ['en', 'vi', 'pl'] as Lang[])
  test(`vn11 related 9 (${lang}): the CIT return: one line in the cap's place; the link is the owner's, and leaves the print`, async (t) => {
    const s = await import('../gallery/sample/citReturn');
    const sheet = async (who: Who, ret: Any) => {
      as(who, lang);
      return mountPage(SHEET, {
        mocks: mocks(),
        route: '/cit-return',
        props: { ret },
      });
    };
    for (const who of ['owner', 'approver', 'viewer'] as Who[]) {
      const p = await sheet(who, s.CIT_RETURN_PAYABLE);
      t.ok(
        p
          .text('cit-return-cap-none')
          .includes(inLang(lang)('citReturn.cap.none')),
        who
      );
      const link = p.one('cit-return-mark-related');
      t.equal(Boolean(link), who === 'owner', `${who}: the link`);
      if (link) t.match(String(link.props.class), /cit-return-no-print/);
      p.unmount();
    }
    const p = await sheet('owner', {
      ...s.CIT_RETURN_PAYABLE,
      interestCap: s.INTEREST_CAP_OVER,
    });
    t.equal(p.one('cit-return-cap-none'), null, 'the cap itself instead');
    t.ok(
      textOf(p.one('cit-return-cap-except')!).includes(
        inLang(lang)('citReturn.cap.help')
      )
    );
    p.unmount();
  });

test('vn11 related 10: the lib: years both ways, only what changed, refusals, the link and back', (t) => {
  const years = VIEW.citYears;
  const a = { relationship: 'a', since: null, until: null };
  t.deepEqual(yearsChanged(years, NEW, a), { shows: ['2024'], hides: [] });
  t.deepEqual(yearsChanged(years, LENDER, NOT_RELATED), {
    shows: [],
    hides: ['2025'],
  });
  t.deepEqual(
    yearsChanged(years, PARENT, NOT_RELATED),
    { shows: [], hides: [] },
    'another party keeps 2026'
  );
  t.deepEqual(
    yearsChanged(years, LENDER, {
      ...a,
      since: '2024-12-31',
      until: '2024-12-31',
    }),
    { shows: ['2024'], hides: ['2025'] },
    'the last day counts'
  );
  t.deepEqual(
    yearsChanged(years, LENDER, { ...a, since: '2025-12-31', until: null }),
    { shows: [], hides: [] }
  );
  const end = { ...a, until: '2026-12-16' };
  t.notOk(ended(end, '2026-12-16'), 'still related on its last day');
  t.ok(ended(end, '2026-12-17'));
  t.equal(listed(VIEW.parties, '2025-01-01')[0].party, LENDER);
  const p = picksOf(PARENT, a);
  t.equal(relatedBody(a, p), null);
  t.equal(relatedBody(a, p, true), null);
  t.equal(picksProblem(p), null);
  t.equal(
    picksProblem({ ...p, since: '2026-01-01', until: '2026-01-01' }),
    null
  );
  t.equal(relatedRefusal(new ApiError(500, 'INTERNAL', 'x')), null);
  t.deepEqual(citReturnBack(markLink('2026').query), {
    path: '/cit-return',
    query: { year: '2026' },
  });
  t.equal(citReturnBack({ from: 'https://example.com' }), null);
  t.deepEqual(citReturnBack({ from: 'cit-return', year: 'x' })?.query, {});
  t.end();
});

test('vn11 related 10b: several relationships: which is stored as the main one, and what is sent', (t) => {
  const was = { relationship: 'd', also: ['a', 'k'], since: null, until: null };
  const p = picksOf(PARENT, was);
  t.deepEqual([...p.letters].sort(), ['a', 'd', 'k'], 'all ticked alike');
  t.equal(relatedBody(was, p), null, 'nothing changed sends nothing');
  const send = (letters: string[]) => relatedBody(was, { ...p, letters });
  t.deepEqual(
    send(['d', 'a', 'k', 'b']),
    { party: PARENT, also: ['a', 'b', 'k'] },
    'the main one stays while it is ticked'
  );
  t.deepEqual(
    send(['k', 'a']),
    { party: PARENT, relationship: 'a', also: ['k'] },
    'unticked: the first in the decree’s order'
  );
  t.deepEqual(send(['d']), { party: PARENT, also: [] }, 'the others taken off');
  t.equal(
    picksProblem({ ...p, letters: [] })?.[0],
    'relationship',
    'none left is refused'
  );
  t.deepEqual(
    relatedRefusal(
      new ApiError(422, 'VALIDATION_ERROR', 'x', {
        field: 'relatedParty.also',
      })
    )?.[0],
    'relationship'
  );
  const plain = { relationship: 'a', since: null, until: null };
  t.equal(
    relatedBody(plain, picksOf(PARENT, plain)),
    null,
    'a server without `also`: the same'
  );
  t.end();
});

test('vn11 related 10c: a party shows every relationship; the link to the year; the name the year’s page points at', async (t) => {
  view = () => ({
    relatedParties: {
      ...VIEW,
      parties: VIEW.parties.map((x) =>
        x.party === PARENT ? { ...x, also: ['d', 'k'] } : x
      ),
    },
  });
  as('owner');
  const back = watchFocus();
  const p = await page('owner', `?party=${encodeURIComponent(PARENT)}`);
  await settle(8);
  const row = p.text(`related-row-${PARENT}`);
  for (const l of ['a', 'd', 'k']) t.ok(row.includes(w(`related.rel.${l}`)), l);
  t.match(focused.join(), /rel-name-Gamma/, 'focus on its name');
  t.ok(p.one('related-year-link'), 'the way to the year');
  p.unmount();
  back();
  view = () => ({ relatedParties: { ...VIEW, parties: [] } });
  const none = await page();
  t.equal(none.one('related-year-link'), null, 'none marked: no link');
  none.unmount();
  view = () => ({ relatedParties: VIEW });
  // A micro-enterprise's CIT return isn't read, nor is this year: no link to
  // a refusal (lead, 12-17).
  as('owner');
  Object.assign(ses().session.companyView as object, {
    organizationType: 'micro',
  });
  posts = [];
  const micro = await mountPage(PAGE, {
    mocks: mocks(),
    route: '/related-parties',
  });
  await settle(8);
  t.equal(micro.one('related-year-link'), null, 'micro: no link');
  t.equal(micro.text('related-year-not-read'), w('relYear.refused.micro'));
  micro.unmount();
  // By address only (the menu hides the page): said for its own type.
  for (const type of ['household', 'landlord']) {
    Object.assign(ses().session.companyView as object, {
      organizationType: type,
    });
    const q = await mountPage(PAGE, {
      mocks: mocks(),
      route: '/related-parties',
    });
    await settle(8);
    t.equal(q.text('related-year-not-read'), w(`cit.hiddenChart.${type}`));
    q.unmount();
  }
});

test('vn11 related 11: the words: every key in each language, the law cited, none read as a plural', (t) => {
  const keys = Object.keys(words('en')).filter((k) =>
    /^(related\.|citReturn\.cap\.(none|except)|nav\.(about\.)?relatedParties)/.test(
      k
    )
  );
  t.ok(keys.length > 60, `${keys.length} keys`);
  for (const lang of ['vi', 'pl'] as Lang[])
    t.deepEqual(
      keys.filter((k) => !words(lang)[k]),
      [],
      `${lang}: none missing`
    );
  t.deepEqual(
    keys.filter((k) => /\.(zero|one|two|few|many|other)$/.test(k)),
    []
  );
  for (const l of LETTERS)
    for (const lang of ['en', 'vi', 'pl'] as Lang[])
      t.match(words(lang)[`related.rel.${l}`], /^\(.{1,2}\) /, `${lang} ${l}`);
  t.end();
});

test('vn11 related: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
