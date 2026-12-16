/**
 * issue 172 (task us2; Product/UX PRODUCTUX-1): Schedule C's header answers
 * on the Schedule C page, the server mocked, synthetic summaries only
 * (shared rule 9).
 * - the card's read state: F, inventory, I and J in words, "Not set" until
 *   stated; line I from the marked suppliers, no link (S2-1), its way out
 *   naming the agent (S3-1); J only asked when I is yes;
 * - the button row after the answers (S4-2): Set / Change for the owner,
 *   "Only the owner states these." for anyone else;
 * - the owner's form: one option per line, "Not set" last (S4-3), J only
 *   when asked; Change focuses the first group's checked radio (S4-4); the
 *   body POSTed has only what changed; Other needs words; a refusal at its
 *   field; Cancel back to Change; nothing changed sends nothing;
 * - the page: the card above the 1099-received form, which has its own
 *   heading (S4-1); a save rereads and keeps the card;
 * - the sheet: the answers in print only (Q4);
 * - lib: the body for each change.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { headerPicks, scheduleCChoicesBody } from '../src/lib/scheduleC';
import type { ScheduleCHeader } from '../src/lib/scheduleC';
import {
  SCHEDULE_C_CONSULTANT,
  SCHEDULE_C_SHOP,
} from '../gallery/sample/scheduleC';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const CARD = path.join(src, 'components/ScheduleCChoicesCard.vue');
const PAGE = path.join(src, 'pages/ScheduleC.vue');
const SHEET = path.join(src, 'components/ScheduleCSheet.vue');
const OWNER_TOKEN = 'synthetic-owner-key';
const VIEWER_TOKEN = 'synthetic-viewer-key';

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
function as(who: 'owner' | 'viewer' | 'approver', lang: Lang = 'en') {
  const s = ses();
  if (who === 'owner')
    s.signIn(OWNER_TOKEN, 'Sample Owner', 'approver', null, 'owner');
  else if (who === 'approver')
    s.signIn(VIEWER_TOKEN, 'Sample Bookkeeper', 'approver', null, 'apc-1');
  else s.signIn(VIEWER_TOKEN, 'Sample Viewer', 'viewer', null, 'v1');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-us', name: 'Sample US (sample)', currency: 'USD' },
    companyView: {
      companyName: 'Sample US',
      currency: 'USD',
      country: 'United States',
      organizationType: 'sole-proprietor',
    },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const w = (
  key: string,
  vars: Record<string, string | number> = {},
  lang: Lang = 'en'
) => words(lang)[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k]));
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
/** Line I's answer, without its link to the Forms 1099 page (task n99). */
const lineI = (page: { one(id: string): TestNode | null }) => {
  const all = flat(page.one('sc-hdr-i'));
  const link = flat(page.one('sc-hdr-i-link'));
  return link && all.endsWith(link) ? all.slice(0, -link.length).trim() : all;
};
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
const day = async (d: string) => (await import('../src/lib/format')).day(d);

const NOTHING: ScheduleCHeader = SCHEDULE_C_CONSULTANT.header;
const STATED: ScheduleCHeader = SCHEDULE_C_SHOP.header;

/** What the card POSTed, and what the server answers next. */
let posts: Any[] = [];
let answer: () => unknown = () => ({});
let reads = 0;
function mocks(view?: () => unknown) {
  const api = {
    setApprovalSettings: async (_token: string, body: Any) => {
      posts.push(body);
      const out = answer();
      if (out instanceof Error) throw out;
      return out;
    },
    view: async () => {
      reads++;
      return view ? view() : {};
    },
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
  };
}
const saved = (actionId = 'APA-0302') => ({
  settings: { requireSecondApprover: false },
  changed: true,
  actionId,
  scheduleCChoicesRequest: {
    taxYear: '2026',
    changed: true,
    actionId,
    words: '',
  },
});

let focused: string[] = [];
function watchFocus() {
  const doc = (globalThis as Any).document;
  const was = doc.getElementById;
  doc.getElementById = (id: string) => ({ focus: () => focused.push(id) });
  return () => (doc.getElementById = was);
}

let emitted: string[] = [];
async function card(
  header: ScheduleCHeader,
  o: { owner?: boolean; lang?: Lang; who?: 'approver' } = {}
) {
  as(o.who ?? (o.owner === false ? 'viewer' : 'owner'), o.lang);
  emitted = [];
  return mountPage(CARD, {
    props: {
      year: '2026',
      header,
      owner: o.owner ?? true,
      onSaved: () => emitted.push('saved'),
    },
    mocks: mocks(),
    route: '/schedule-c?year=2026',
  });
}
/** Pick a radio by its data-test. */
async function pick(page: { one(id: string): TestNode | null }, id: string) {
  const r = page.one(id);
  if (!r || typeof r.props.onChange !== 'function')
    throw new Error(`no radio ${id}`);
  (r.props.onChange as (e: unknown) => void)({ target: { checked: true } });
  await settle(2);
}
async function type(root: TestNode, id: string, value: string) {
  const input = allNodes(root).find(
    (n) => n.tag === 'input' && n.props.id === id
  );
  if (!input || typeof input.props.onInput !== 'function')
    throw new Error(`no input #${id}`);
  (input.props.onInput as (e: unknown) => void)({ target: { value } });
  await settle(2);
}
async function submit(page: { one(id: string): TestNode | null }) {
  await (page.one('sc-hdr-form')!.props.onSubmit as (e: unknown) => unknown)({
    preventDefault() {},
  });
  await settle(6);
}
const index = (root: TestNode, test: string) =>
  allNodes(root).findIndex((n) => n.props['data-test'] === test);

test('issue 172 1: nothing stated: each row says "Not set"; line I names the agent; J not asked; Set', async (t) => {
  const page = await card(NOTHING);
  t.deepEqual(
    [
      flat(page.one('sc-hdr-f')),
      flat(page.one('sc-hdr-inv')),
      lineI(page),
      flat(page.one('sc-hdr-j')),
      flat(page.one('sc-hdr-open')),
      page.one('sc-hdr-not-owner'),
    ],
    [
      w('scheduleC.hdr.notSetLine'),
      w('scheduleC.hdr.notSetLine'),
      w('scheduleC.hdr.iNoneMarked'),
      w('scheduleC.hdr.jNotAsked'),
      w('scheduleC.hdr.set'),
      null,
    ]
  );
  t.match(
    w('scheduleC.hdr.iNoneMarked'),
    /mark them on the Forms 1099 page, or ask your agent to/,
    "S3-1, task n99: the way out names the owner's page and the agent"
  );
  const link = page.one('sc-hdr-i-link');
  t.deepEqual(
    [flat(link), link?.props.href],
    [w('scheduleC.hdr.iLink', { year: '2026' }), '/form-1099?year=2026'],
    'task n99 (us2 S2-1): line I links to the Forms 1099 page for the year'
  );
  t.ok(
    index(page.root, 'sc-hdr-open') > index(page.root, 'sc-hdr-list'),
    'S4-2: the button row after the answers'
  );
  page.unmount();

  // Verifier v2 follow-up 2: suppliers marked, none paid enough: iNo's
  // words, not the none-marked way out.
  const marked = await card({
    ...NOTHING,
    lineI: { ...NOTHING.lineI, markedPayees: 1 },
  });
  t.equal(
    lineI(marked),
    w('scheduleC.hdr.iNo'),
    'marked but none paid enough: "No", no way out'
  );
  marked.unmount();
});

test('issue 172 2: stated: the answers in words, carried and saved-on lines; Change; a viewer reads the owner line', async (t) => {
  const page = await card(STATED);
  /** The answer, then its second line (a block span of its own). */
  const parts = (id: string) => {
    const more = page.one(`${id}-more`);
    const all = flat(page.one(id));
    const second = flat(more);
    return [all.slice(0, all.length - second.length), second];
  };
  t.deepEqual(
    [
      parts('sc-hdr-f'),
      parts('sc-hdr-inv'),
      lineI(page),
      parts('sc-hdr-j'),
      flat(page.one('sc-hdr-open')),
    ],
    [
      [w('scheduleC.hdr.cash'), w('scheduleC.hdr.statedFor', { year: '2026' })],
      [
        w('scheduleC.hdr.invInventory'),
        w('scheduleC.hdr.statedFor', { year: '2026' }),
      ],
      w('scheduleC.hdr.iYes', { n: 2 }),
      [
        w('scheduleC.hdr.yes'),
        w('scheduleC.hdr.savedOn', { date: await day('2026-12-15') }),
      ],
      w('scheduleC.hdr.change'),
    ]
  );
  t.ok(
    String(page.one('sc-hdr-f-more')?.props.class).includes('text-text-muted'),
    'the carried line muted'
  );
  page.unmount();

  const viewer = await card(STATED, { owner: false });
  t.deepEqual(
    [viewer.one('sc-hdr-open'), flat(viewer.one('sc-hdr-not-owner'))],
    [null, w('scheduleC.hdr.ownerOnly')],
    'S4-2: no Change; the owner line in its place'
  );
  t.ok(
    index(viewer.root, 'sc-hdr-not-owner') > index(viewer.root, 'sc-hdr-list'),
    'after the answers'
  );
  viewer.unmount();

  // Task n99 (Product/UX n99 S3-3): the way out and the link fit the
  // reader: a named approver asks the owner; a viewer has no link.
  const approver = await card(NOTHING, { owner: false, who: 'approver' });
  t.deepEqual(
    [lineI(approver), !!approver.one('sc-hdr-i-link')],
    [w('scheduleC.hdr.iNoneMarkedApprover'), true],
    'a named approver: ask the owner; the link (they read the page)'
  );
  approver.unmount();
  const viewerNone = await card(NOTHING, { owner: false });
  t.deepEqual(
    [lineI(viewerNone), viewerNone.one('sc-hdr-i-link')],
    [w('scheduleC.hdr.iNoneMarkedViewer'), null],
    "a viewer: the owner or the agent marks them; no link (not a viewer's page)"
  );
  viewerNone.unmount();

  const vi = await card(NOTHING, { lang: 'vi' });
  t.equal(
    lineI(vi),
    w('scheduleC.hdr.iNoneMarked', {}, 'vi'),
    'vi: its own words'
  );
  vi.unmount();
});

test('issue 172 3: the owner changes: focus on the checked radio; one option per line; only what changed is POSTed', async (t) => {
  focused = [];
  const back = watchFocus();
  posts = [];
  answer = () => saved();
  const page = await card(STATED);
  await page.click('sc-hdr-open');
  await settle(2);
  const group = (id: string) =>
    allNodes(page.one(id)!)
      .filter((n) => n.tag === 'input')
      .map((n) => n.props['data-test']);
  t.deepEqual(
    [
      focused.at(-1),
      group('sc-hdr-form-f'),
      group('sc-hdr-form-inv'),
      group('sc-hdr-form-j'),
    ],
    [
      'sc-hdr-f-cash',
      ['sc-hdr-f-cash', 'sc-hdr-f-accrual', 'sc-hdr-f-other', 'sc-hdr-f-none'],
      [
        'sc-hdr-inv-inventory',
        'sc-hdr-inv-supplies',
        'sc-hdr-inv-books',
        'sc-hdr-inv-none',
      ],
      ['sc-hdr-j-yes', 'sc-hdr-j-no', 'sc-hdr-j-none'],
    ],
    'S4-4: the checked radio; S4-3: one label per option, Not set last; J asked'
  );
  t.ok(
    allNodes(page.one('sc-hdr-form-inv')!)
      .filter((n) => n.tag === 'label')
      .every((n) => String(n.props.class).split(' ').includes('radio')),
    'each option its own label (a line)'
  );
  await pick(page, 'sc-hdr-f-accrual');
  await pick(page, 'sc-hdr-inv-books');
  await submit(page);
  t.deepEqual(
    posts.map((p) => p.scheduleCChoices),
    [{ year: '2026', accountingMethod: 'accrual', inventory471c: 'books' }],
    'F and inventory only; J unchanged is not sent'
  );
  t.deepEqual(
    [posts[0].approverId, posts[0].approverKind],
    ['Sample Owner', 'human']
  );
  t.deepEqual(
    [
      flat(page.one('sc-hdr-notice')),
      emitted,
      focused.at(-1),
      page.one('sc-hdr-form'),
    ],
    [
      w('scheduleC.hdr.saved', { id: 'APA-0302' }),
      ['saved'],
      'sc-hdr-notice',
      null,
    ],
    'saved: the notice takes focus; the page rereads'
  );
  back();
  page.unmount();
});

test('issue 172 4: Other needs words; Not set clears; nothing changed sends nothing; a refusal at its field; Cancel', async (t) => {
  focused = [];
  const back = watchFocus();
  posts = [];
  answer = () => saved('APA-0303');
  const page = await card(NOTHING);
  await page.click('sc-hdr-open');
  await settle(2);
  t.equal(
    focused.at(-1),
    'sc-hdr-f-none',
    'nothing stated: Not set is checked'
  );
  t.equal(page.one('sc-hdr-form-j'), null, 'J not asked (I is no)');
  await pick(page, 'sc-hdr-f-other');
  await submit(page);
  t.deepEqual(
    [flat(page.one('sc-hdr-other-issue')), posts.length, focused.at(-1)],
    [w('scheduleC.hdr.otherNeeded'), 0, 'sc-hdr-other'],
    'Other with no words: said at the field, nothing sent'
  );
  await type(page.root, 'sc-hdr-other', ' hybrid ');
  await submit(page);
  t.deepEqual(
    posts.map((p) => p.scheduleCChoices),
    [
      {
        year: '2026',
        accountingMethod: 'other',
        accountingMethodOther: 'hybrid',
      },
    ]
  );
  page.unmount();

  posts = [];
  const same = await card(STATED);
  await same.click('sc-hdr-open');
  await settle(2);
  await submit(same);
  t.deepEqual(
    [posts.length, flat(same.one('sc-hdr-notice'))],
    [0, w('scheduleC.hdr.unchanged')],
    'nothing changed: nothing sent, said'
  );
  await same.click('sc-hdr-open');
  await settle(2);
  await pick(same, 'sc-hdr-f-none');
  await pick(same, 'sc-hdr-j-none');
  await submit(same);
  t.deepEqual(
    posts.map((p) => p.scheduleCChoices),
    [{ year: '2026', accountingMethod: null, filed1099: null }],
    'Not set clears (null)'
  );
  same.unmount();

  posts = [];
  answer = () =>
    new ApiError(422, 'VALIDATION_ERROR', 'x', {
      reason: 'SCHEDULE_C_CHOICES_OTHER_WORDS',
    });
  const refused = await card(NOTHING);
  await refused.click('sc-hdr-open');
  await settle(2);
  await pick(refused, 'sc-hdr-f-other');
  await type(refused.root, 'sc-hdr-other', 'hybrid');
  await submit(refused);
  t.deepEqual(
    [
      flat(refused.one('sc-hdr-other-issue')),
      focused.at(-1),
      !!refused.one('sc-hdr-form'),
    ],
    [w('scheduleC.hdr.otherNeeded'), 'sc-hdr-other', true],
    "the server's refusal at its field, the form kept"
  );
  await refused.click('sc-hdr-cancel');
  await settle(2);
  t.deepEqual(
    [refused.one('sc-hdr-form'), focused.at(-1)],
    [null, 'sc-hdr-open'],
    'Cancel: back to Set'
  );
  refused.unmount();
  back();
});

test('issue 172 5: the page: the card above the 1099-received form, which has its heading; a save rereads, the card kept', async (t) => {
  as('owner');
  reads = 0;
  posts = [];
  answer = () => saved('APA-0304');
  const page = await mountPage(PAGE, {
    route: '/schedule-c?year=2026',
    mocks: mocks(() => ({ scheduleC: SCHEDULE_C_SHOP })),
  });
  await settle(10);
  t.ok(page.one('sc-hdr'), 'the card');
  t.ok(
    index(page.root, 'sc-hdr') < index(page.root, 'schedule-c-1099-form'),
    'S4-1: above the received form'
  );
  t.equal(
    flat(page.one('schedule-c-1099-title')),
    w('scheduleC.received1099Title'),
    'the received form has its own heading'
  );
  t.equal(
    page.one('schedule-c-1099-form')?.props['aria-labelledby'],
    'schedule-c-1099-title'
  );
  const was = reads;
  await page.click('sc-hdr-open');
  await settle(2);
  await pick(page, 'sc-hdr-j-no');
  await submit(page);
  await settle(10);
  t.deepEqual(
    [reads > was, !!page.one('sc-hdr'), flat(page.one('sc-hdr-notice'))],
    [true, true, w('scheduleC.hdr.saved', { id: 'APA-0304' })],
    'read again; the card and its notice still shown'
  );
  page.unmount();
});

test('issue 172 6: the sheet: the answers in print only', async (t) => {
  as('owner');
  const sheet = await mountPage(SHEET, {
    props: { sc: SCHEDULE_C_SHOP },
    mocks: mocks(),
    route: '/schedule-c?year=2026',
  });
  const block = sheet.one('schedule-c-header-answers');
  t.ok(
    String(block?.props.class).split(' ').includes('schedule-c-print-only'),
    'print only (Q4)'
  );
  t.deepEqual(
    allNodes(block!)
      .filter((n) => n.tag === 'dt')
      .map((n) => flat(n)),
    [
      'scheduleC.hdr.f',
      'scheduleC.hdr.inv',
      'scheduleC.hdr.i',
      'scheduleC.hdr.j',
    ].map((k) => w(k))
  );
  t.match(flat(block), new RegExp(w('scheduleC.hdr.cash')));
  // PRODUCTUX-2 S3-1: each answer and its second line are their own lines.
  t.deepEqual(
    allNodes(block!)
      .filter((n) => n.props['data-test'] === 'schedule-c-header-more')
      .map((n) => [flat(n), String(n.props.class)]),
    [
      [w('scheduleC.hdr.statedFor', { year: '2026' }), 'block'],
      [w('scheduleC.hdr.statedFor', { year: '2026' }), 'block'],
      [w('scheduleC.hdr.savedOn', { date: await day('2026-12-15') }), 'block'],
    ],
    'the second lines on their own lines'
  );
  sheet.unmount();
});

test('issue 172 7: lib: the body has only what changed; J only when asked; Other with its words', (t) => {
  const was = headerPicks(STATED);
  t.equal(scheduleCChoicesBody('2026', was, was, true), null, 'nothing');
  t.deepEqual(
    scheduleCChoicesBody('2026', was, { ...was, filed: 'no' }, false),
    null,
    'J not asked: not sent'
  );
  t.deepEqual(
    scheduleCChoicesBody('2026', was, { ...was, filed: 'no' }, true),
    { year: '2026', filed1099: 'no' }
  );
  t.deepEqual(
    scheduleCChoicesBody(
      '2026',
      was,
      { ...was, method: 'other', other: ' hybrid ' },
      true
    ),
    { year: '2026', accountingMethod: 'other', accountingMethodOther: 'hybrid' }
  );
  const other = { ...was, method: 'other' as const, other: 'hybrid' };
  t.deepEqual(
    scheduleCChoicesBody(
      '2026',
      other,
      { ...other, other: 'hybrid, cash for expenses' },
      true
    ),
    {
      year: '2026',
      accountingMethod: 'other',
      accountingMethodOther: 'hybrid, cash for expenses',
    },
    'the words alone are a change'
  );
  t.deepEqual(
    scheduleCChoicesBody('2026', was, { ...was, inventory: '' }, true),
    { year: '2026', inventory471c: null },
    'Not set clears'
  );
  t.end();
});

test('issue 172: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
