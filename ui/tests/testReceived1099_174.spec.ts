/**
 * issue 174 (task us6; Product/UX us6 ask 1): the 1099 forms received on the
 * Schedule C page, the server mocked, synthetic summaries only (shared
 * rule 9).
 * - lib: the stored amount, the draft (S3-2: Change fills "12500.00", not
 *   the screen's), the body for an add, a change (only what differs, by
 *   value), a removal; the checks; the refusals by field;
 * - the section: one row per saved form, the form's name whole (S3-1),
 *   "Recorded by the agent"; the totals; Add after the list (S4); the
 *   empty state; a viewer reads, "Only the owner changes these.";
 * - the owner: Add → POST; Change in the row's place, in vi, a note-only
 *   change; nothing changed sends nothing; a refusal at its field; Remove
 *   asks in a dialog, then POSTs and focuses the notice (S3-3);
 * - above line 1 (S3-4): the section says so and links to the statement;
 * - the sheet: the figures, the statement (the quote and draft in English,
 *   S4), Copy says "Copied." or that it failed and selects the draft
 *   (S3-5).
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import type { Received1099 } from '../src/lib/scheduleC';
import {
  SCHEDULE_C_CONSULTANT,
  SCHEDULE_C_SHOP,
  SCHEDULE_C_SHOP_OVER,
} from '../gallery/sample/scheduleC';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const SECTION = path.join(src, 'components/Received1099Section.vue');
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
function as(who: 'owner' | 'viewer', lang: Lang = 'en') {
  const s = ses();
  if (who === 'owner')
    s.signIn(OWNER_TOKEN, 'Sample Owner', 'approver', null, 'owner');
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
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
const usd = async (v: string) =>
  (await import('../src/lib/format')).amt(v, 'USD');

const NONE: Received1099 = SCHEDULE_C_CONSULTANT.received1099;
const SAVED: Received1099 = SCHEDULE_C_SHOP.received1099;
const OVER: Received1099 = SCHEDULE_C_SHOP_OVER.received1099;

let posts: Any[] = [];
let answer: () => unknown = () => ({});
function mocks() {
  const api = {
    setApprovalSettings: async (_token: string, body: Any) => {
      posts.push(body);
      const out = answer();
      if (out instanceof Error) throw out;
      return out;
    },
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
  };
}
const saved = (actionId = 'APA-0311') => ({
  settings: { requireSecondApprover: false },
  changed: true,
  actionId,
  received1099Request: {
    taxYear: '2026',
    changed: true,
    entries: [],
    actionId,
    words: '',
  },
});

let focused: string[] = [];
function watchFocus() {
  const doc = (globalThis as Any).document;
  const was = doc.getElementById;
  // The Dialog's own #app (made inert while it's open) stays the page's.
  doc.getElementById = (id: string) =>
    id === 'app'
      ? was.call(doc, id)
      : { focus: () => focused.push(id), scrollIntoView() {} };
  return () => (doc.getElementById = was);
}

let emitted: string[] = [];
async function section(
  received: Received1099,
  o: { owner?: boolean; lang?: Lang } = {}
) {
  as(o.owner === false ? 'viewer' : 'owner', o.lang);
  emitted = [];
  posts = [];
  return mountPage(SECTION, {
    props: {
      year: '2026',
      received,
      currency: 'USD',
      owner: o.owner ?? true,
      onSaved: () => emitted.push('saved'),
    },
    mocks: mocks(),
    route: '/schedule-c?year=2026',
  });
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
async function pick(page: { one(id: string): TestNode | null }, id: string) {
  const r = page.one(id);
  if (!r || typeof r.props.onChange !== 'function')
    throw new Error(`no radio ${id}`);
  (r.props.onChange as (e: unknown) => void)({ target: { checked: true } });
  await settle(2);
}
async function submit(page: { one(id: string): TestNode | null }) {
  await (page.one('sc-rcv-form')!.props.onSubmit as (e: unknown) => unknown)({
    preventDefault() {},
  });
  await settle(6);
}
const valueOf = (root: TestNode, id: string) =>
  allNodes(root).find((n) => n.tag === 'input' && n.props.id === id)?.props
    .value;
const index = (root: TestNode, test: string) =>
  allNodes(root).findIndex((n) => n.props['data-test'] === test);

test('issue 174 1: lib: the stored amount, the draft, the body, the checks, the refusals', async (t) => {
  const l = await import('../src/lib/scheduleC');
  t.deepEqual(
    ['5,000', '5000.5', '0012.30', '0', '0.00', '-5', '1.234', '12.500,00'].map(
      l.receivedAmount
    ),
    ['5000.00', '5000.50', '12.30', null, null, null, null, null],
    'as the server keeps it; nothing above 0 or not an amount: null'
  );
  const nec = SAVED.forms[0];
  const k = SAVED.forms[1];
  t.deepEqual(
    l.receivedDraft(k),
    {
      form: '1099-K',
      payer: k.payer,
      amount: '30000.00',
      note: 'includes $310 refunded in March',
    },
    'S3-2: Change fills the stored amount'
  );
  const add = l.received1099Body(
    '2026',
    { form: '1099-K', payer: ' App Market ', amount: '2,400.5', note: ' ' },
    null
  );
  t.deepEqual(add, {
    year: '2026',
    add: [{ form: '1099-K', payer: 'App Market', amount: '2400.50' }],
  });
  t.equal(
    l.received1099Body(
      '2026',
      { ...l.receivedDraft(nec), amount: '5000' },
      nec
    ),
    null,
    '"5000" and "5000.00" are the same: nothing changed'
  );
  t.deepEqual(
    l.received1099Body('2026', { ...l.receivedDraft(k), note: '' }, k),
    { year: '2026', change: [{ entry: 'R1099-0002', note: null }] },
    'only what differs; an emptied note clears it'
  );
  t.deepEqual(l.received1099Body('2026', null, k), {
    year: '2026',
    remove: ['R1099-0002'],
  });
  t.deepEqual(
    [
      l.receivedIssues({ form: '1099-NEC', payer: ' ', amount: 'x', note: '' }),
      l.receivedIssues({
        form: '1099-NEC',
        payer: 'p'.repeat(201),
        amount: '1',
        note: 'n'.repeat(301),
      }),
      l.receivedIssues(l.receivedDraft(k)),
    ],
    [
      { payer: 'needPayer', amount: 'badAmount' },
      { payer: 'payerLong', note: 'noteLong' },
      {},
    ]
  );
  t.deepEqual(
    [
      l.received1099Refusal('RECEIVED_1099_PAYER_LONG'),
      l.received1099Refusal('RECEIVED_1099_BAD_AMOUNT'),
      l.received1099Refusal('RECEIVED_1099_TOO_MANY'),
      l.received1099Refusal('SOMETHING_ELSE'),
    ],
    [
      { field: 'payer', key: 'scheduleC.rcv.payerLong' },
      { field: 'amount', key: 'scheduleC.badAmount' },
      { field: null, key: 'scheduleC.rcv.tooMany' },
      null,
    ]
  );
  t.end();
});

test('issue 174 2: the list: one row per form, the form whole, the agent marked, the totals, Add after', async (t) => {
  const page = await section(SAVED);
  const rows = page.byTest('sc-rcv-row');
  t.deepEqual(
    rows.map((r: TestNode) => [r.props['data-entry'], r.props['data-form']]),
    [
      ['R1099-0001', '1099-NEC'],
      ['R1099-0002', '1099-K'],
    ]
  );
  const formCell = allNodes(rows[0]).find(
    (n) => n.tag === 'span' && flat(n) === '1099-NEC'
  );
  t.ok(
    String(formCell?.props.class).includes('whitespace-nowrap'),
    'S3-1: "1099-NEC" stays whole'
  );
  t.deepEqual(
    rows.map((r: TestNode) =>
      Boolean(
        allNodes(r).find((n) => n.props['data-test'] === 'sc-rcv-by-agent')
      )
    ),
    [false, true],
    'the agent’s form is marked'
  );
  t.equal(flat(page.byTest('sc-rcv-by-agent')[0]), w('scheduleC.rcv.byAgent'));
  t.deepEqual(
    page
      .byTest('sc-rcv-note-cell')
      .map((c: TestNode) => [flat(c), String(c.props.class ?? '')]),
    [
      ['—', 'cell-none'],
      ['includes $310 refunded in March', ''],
    ],
    'S4: no note: a dash in the table, left out of a card (cell-none)'
  );
  t.equal(
    flat(page.one('sc-rcv-totals')),
    w('scheduleC.received1099Total', {
      nec: await usd('5000.00'),
      k: await usd('30000.00'),
      total: await usd('35000.00'),
      line1: await usd('50000.00'),
    })
  );
  t.notOk(page.one('sc-rcv-over'), 'below line 1: no line');
  t.ok(
    index(page.root, 'sc-rcv-add') > index(page.root, 'sc-rcv-table'),
    'S4: Add after the list'
  );
  t.deepEqual(
    page.byTest('sc-rcv-change').map((b: TestNode) => b.props['aria-label']),
    [
      w('scheduleC.rcv.changeName', {
        form: '1099-NEC',
        payer: 'Harbor Design LLC (sample)',
      }),
      w('scheduleC.rcv.changeName', {
        form: '1099-K',
        payer: 'Example Pay Inc. (sample)',
      }),
    ],
    'Change names the form and the payer'
  );
  page.unmount();

  const empty = await section(NONE);
  t.equal(
    flat(empty.one('sc-rcv-empty')),
    w('scheduleC.rcv.empty', { year: '2026' })
  );
  t.ok(empty.one('sc-rcv-add') && !empty.one('sc-rcv-table'));
  empty.unmount();

  const viewer = await section(SAVED, { owner: false });
  t.deepEqual(
    [
      viewer.byTest('sc-rcv-row').length,
      viewer.one('sc-rcv-add'),
      viewer.one('sc-rcv-change'),
      viewer.one('sc-rcv-remove'),
      flat(viewer.one('sc-rcv-not-owner')),
    ],
    [2, null, null, null, w('scheduleC.rcv.ownerOnly')],
    'a viewer: the list and the owner line, no buttons'
  );
  viewer.unmount();
  t.end();
});

test('issue 174 3: Add: the form where the button was, one POST, the notice takes focus', async (t) => {
  const undo = watchFocus();
  focused = [];
  try {
    const page = await section(SAVED);
    await page.click('sc-rcv-add');
    t.ok(
      page.one('sc-rcv-form') && !page.one('sc-rcv-add'),
      'the form in Add’s place'
    );
    t.equal(focused.at(-1), 'sc-rcv-form-1099-NEC', 'focus on the form');
    await submit(page);
    t.equal(posts.length, 0, 'nothing sent with no payer and no amount');
    t.ok(
      flat(page.root).includes(w('scheduleC.rcv.needPayer')) &&
        flat(page.root).includes(w('scheduleC.badAmount')),
      'said at the fields'
    );
    t.equal(focused.at(-1), 'sc-rcv-payer');
    await pick(page, 'sc-rcv-form-1099-K');
    await type(page.root, 'sc-rcv-payer', 'App Market (synthetic)');
    await type(page.root, 'sc-rcv-amount', '2,400.5');
    answer = () => saved('APA-0311');
    await submit(page);
    t.deepEqual(posts[0].received1099, {
      year: '2026',
      add: [
        { form: '1099-K', payer: 'App Market (synthetic)', amount: '2400.50' },
      ],
    });
    t.deepEqual(Object.keys(posts[0]).sort(), [
      'approverId',
      'approverKind',
      'reason',
      'received1099',
    ]);
    t.equal(posts[0].reason, w('scheduleC.rcv.reason', { year: '2026' }));
    t.deepEqual(
      [
        flat(page.one('sc-rcv-notice')),
        focused.at(-1),
        emitted,
        page.one('sc-rcv-form'),
      ],
      [
        w('scheduleC.rcv.saved', { id: 'APA-0311' }),
        'sc-rcv-notice',
        ['saved'],
        null,
      ]
    );
    page.unmount();
  } finally {
    undo();
  }
  t.end();
});

test('issue 174 4: Change in the row’s place, in vi: the stored amount, a note-only change; nothing changed sends nothing; a refusal at its field', async (t) => {
  const undo = watchFocus();
  focused = [];
  try {
    const page = await section(SAVED, { lang: 'vi' });
    await page.click('sc-rcv-change');
    t.ok(page.one('sc-rcv-edit-cell'), 'the form in the row’s place');
    t.equal(page.byTest('sc-rcv-row').length, 1, 'the other row stays');
    t.equal(
      valueOf(page.root, 'sc-rcv-amount'),
      '5000.00',
      'S3-2: the stored amount, not "5.000,00"'
    );
    await submit(page);
    t.deepEqual(
      [posts.length, flat(page.one('sc-rcv-notice')), focused.at(-1)],
      [0, w('scheduleC.rcv.unchanged', {}, 'vi'), 'sc-rcv-notice'],
      'nothing changed: nothing sent, said'
    );
    await page.click('sc-rcv-change');
    await type(page.root, 'sc-rcv-note', 'hai hóa đơn');
    answer = () => saved('APA-0312');
    await submit(page);
    t.deepEqual(posts[0].received1099, {
      year: '2026',
      change: [{ entry: 'R1099-0001', note: 'hai hóa đơn' }],
    });
    // The server's refusal at its field.
    await page.click('sc-rcv-change');
    await type(page.root, 'sc-rcv-amount', '9');
    answer = () =>
      new ApiError(422, 'VALIDATION_ERROR', 'x', {
        reason: 'RECEIVED_1099_BAD_AMOUNT',
      });
    await submit(page);
    t.ok(flat(page.root).includes(w('scheduleC.badAmount', {}, 'vi')));
    t.equal(focused.at(-1), 'sc-rcv-amount');
    // Cancel: back to the row's Change.
    await (page.one('sc-rcv-cancel')!.props.onClick as () => unknown)();
    await settle(4);
    t.deepEqual(
      [page.one('sc-rcv-form'), focused.at(-1)],
      [null, 'sc-rcv-change-R1099-0001']
    );
    page.unmount();
  } finally {
    undo();
  }
  t.end();
});

test('issue 174 5: Remove asks in a dialog; Remove POSTs and the notice takes focus (S3-3)', async (t) => {
  const undo = watchFocus();
  focused = [];
  try {
    const page = await section(SAVED);
    await page.clickWhere(
      'aria-label',
      w('scheduleC.rcv.removeName', {
        form: '1099-K',
        payer: 'Example Pay Inc. (sample)',
      })
    );
    const dialog = page.one('sc-rcv-remove-dialog');
    t.ok(dialog, 'the dialog');
    t.ok(
      flat(dialog).includes(
        w('scheduleC.rcv.removeTitle', {
          form: '1099-K',
          payer: 'Example Pay Inc. (sample)',
        })
      ) && flat(dialog).includes(w('scheduleC.rcv.removeWhat')),
      'its question'
    );
    t.equal(posts.length, 0, 'nothing sent yet');
    answer = () => saved('APA-0313');
    await page.click('sc-rcv-remove-send');
    await settle(4);
    t.deepEqual(posts[0].received1099, {
      year: '2026',
      remove: ['R1099-0002'],
    });
    t.deepEqual(
      [flat(page.one('sc-rcv-notice')), focused.at(-1)],
      [w('scheduleC.rcv.saved', { id: 'APA-0313' }), 'sc-rcv-notice']
    );
    page.unmount();
  } finally {
    undo();
  }
  t.end();
});

test('issue 174 5b: a form removed meanwhile (verifier v1 S2): the form or question closes, the words, the list read again', async (t) => {
  const undo = watchFocus();
  focused = [];
  try {
    const gone = () =>
      new ApiError(422, 'VALIDATION_ERROR', 'x', {
        reason: 'RECEIVED_1099_NO_ENTRY',
      });
    const page = await section(SAVED);
    await page.clickWhere(
      'aria-label',
      w('scheduleC.rcv.removeName', {
        form: '1099-K',
        payer: 'Example Pay Inc. (sample)',
      })
    );
    answer = gone;
    await page.click('sc-rcv-remove-send');
    await settle(4);
    t.deepEqual(
      [
        page.one('sc-rcv-remove-dialog'),
        page.one('sc-rcv-remove-error'),
        flat(page.one('sc-rcv-notice')),
        emitted,
        focused.at(-1),
      ],
      [null, null, w('scheduleC.rcv.gone'), ['saved'], 'sc-rcv-notice'],
      'Remove: the question closes, said, and the page reads the list again'
    );

    emitted = [];
    await page.click('sc-rcv-change');
    await type(page.root, 'sc-rcv-note', 'one more (synthetic)');
    await submit(page);
    t.deepEqual(
      [
        page.one('sc-rcv-form'),
        flat(page.one('sc-rcv-notice')),
        emitted,
        focused.at(-1),
      ],
      [null, w('scheduleC.rcv.gone'), ['saved'], 'sc-rcv-notice'],
      'Change: the form closes, said, and the page reads the list again'
    );
    page.unmount();
  } finally {
    undo();
  }
  t.end();
});

test('issue 174 5c (Product/UX ask 2 S3-1, S4-4): a refusal of no field is said inside the open form and takes focus; a field refusal is tied to its field', async (t) => {
  const undo = watchFocus();
  focused = [];
  try {
    const page = await section(SAVED);
    await page.click('sc-rcv-add');
    await submit(page);
    const input = (id: string) =>
      allNodes(page.root).find((n) => n.tag === 'input' && n.props.id === id);
    t.deepEqual(
      [
        input('sc-rcv-payer')?.props['aria-describedby'],
        input('sc-rcv-amount')?.props['aria-describedby'],
        input('sc-rcv-note')?.props['aria-describedby'],
        allNodes(page.root)
          .filter((n) => n.props['data-test'] === 'field-error')
          .map((n) => n.props.id),
      ],
      [
        'sc-rcv-payer-error',
        'sc-rcv-amount-error',
        undefined,
        ['sc-rcv-payer-error', 'sc-rcv-amount-error'],
      ],
      'S4-4: each refused field names its words (aria-describedby)'
    );
    await type(page.root, 'sc-rcv-payer', 'One Too Many (synthetic)');
    await type(page.root, 'sc-rcv-amount', '10');
    answer = () =>
      new ApiError(422, 'VALIDATION_ERROR', 'x', {
        reason: 'RECEIVED_1099_TOO_MANY',
      });
    await submit(page);
    t.deepEqual(
      [
        Boolean(page.one('sc-rcv-form')),
        flat(page.one('sc-rcv-form-error')),
        focused.at(-1),
        emitted,
      ],
      [true, w('scheduleC.rcv.tooMany'), 'sc-rcv-form-error', []],
      'too many: the form stays, the words inside it, focus on them'
    );
    t.ok(
      allNodes(page.one('sc-rcv-form')!).some(
        (n) => n.props['data-test'] === 'sc-rcv-form-error'
      ),
      'inside the form, not above the section'
    );
    page.unmount();
  } finally {
    undo();
  }
  t.end();
});

test('issue 174 6: above line 1: the section says so, and links to the statement when one is needed (S3-4)', async (t) => {
  const page = await section(OVER);
  t.equal(
    flat(page.one('sc-rcv-over')).replace(
      ` ${w('scheduleC.rcv.toStatement')}`,
      ''
    ),
    w('scheduleC.rcv.over', { amount: await usd('32500.00') })
  );
  const focusedEls: string[] = [];
  const doc = (globalThis as Any).document;
  const was = doc.getElementById;
  doc.getElementById = (id: string) => ({
    focus: () => focusedEls.push(id),
    scrollIntoView() {},
  });
  await page.click('sc-rcv-to-statement');
  doc.getElementById = was;
  t.deepEqual(
    focusedEls,
    ['schedule-c-statement'],
    'the link focuses the statement'
  );
  page.unmount();
  const noStatement = await section({ ...OVER, statement: null });
  t.ok(
    noStatement.one('sc-rcv-over') && !noStatement.one('sc-rcv-to-statement'),
    'above line 1 without a 1099-NEC above it: the line, no link'
  );
  noStatement.unmount();
  t.end();
});

test('issue 174 7: the sheet: the figures, the statement in English, Copy says what happened (S3-5)', async (t) => {
  as('owner', 'vi');
  const sheet = await mountPage(SHEET, {
    props: { sc: SCHEDULE_C_SHOP_OVER },
    mocks: mocks(),
  });
  t.deepEqual(
    [
      flat(sheet.one('schedule-c-1099-nec')),
      flat(sheet.one('schedule-c-1099-line1')),
      flat(sheet.one('schedule-c-1099-difference')),
      flat(sheet.one('schedule-c-1099-refunds')),
    ],
    [
      await usd('52500.00'),
      await usd('50000.00'),
      await usd('32500.00'),
      await usd('1000.00'),
    ]
  );
  t.equal(
    flat(sheet.one('schedule-c-statement-quote')),
    `“${OVER.statement!.instruction}”`
  );
  t.deepEqual(
    [
      sheet.one('schedule-c-statement-quote')!.props.lang,
      sheet.one('schedule-c-draft')!.props.lang,
    ],
    ['en', 'en'],
    'S4: the quote and the draft read as English in vi'
  );
  t.ok(sheet.one('schedule-c-1099-k-note'), 'the 1099-K note');
  t.ok(
    String(sheet.one('schedule-c-draft')!.props.class).includes('sc-rcv-draft'),
    'the draft wraps (sc-rcv-draft: pre-wrap)'
  );

  // Node's own navigator has no clipboard: one for this test, taken back.
  const nav = (globalThis as Any).navigator;
  const had = Object.getOwnPropertyDescriptor(nav, 'clipboard');
  const clip = { writeText: async (_s: string) => {} };
  Object.defineProperty(nav, 'clipboard', { configurable: true, value: clip });
  const copiedText: string[] = [];
  clip.writeText = async (s: string) => {
    copiedText.push(s);
  };
  await sheet.click('schedule-c-copy');
  await settle(4);
  t.deepEqual(
    [copiedText, flat(sheet.one('schedule-c-copied'))],
    [[OVER.statement!.draft], w('scheduleC.rcv.copied', {}, 'vi')],
    'Copy: the draft only, and "Copied." said'
  );
  clip.writeText = async () => {
    throw new Error('synthetic: no clipboard');
  };
  const g = globalThis as Any;
  const wasSel = g.window.getSelection;
  const wasRange = g.document.createRange;
  const selected: unknown[] = [];
  g.window.getSelection = () => ({
    removeAllRanges() {},
    addRange: (r: unknown) => selected.push(r),
  });
  g.document.createRange = () => ({ selectNodeContents() {} });
  const wasById = g.document.getElementById;
  g.document.getElementById = (id: string) =>
    id === 'schedule-c-draft' ? {} : wasById.call(g.document, id);
  await sheet.click('schedule-c-copy');
  await settle(4);
  g.document.getElementById = wasById;
  g.window.getSelection = wasSel;
  g.document.createRange = wasRange;
  if (had) Object.defineProperty(nav, 'clipboard', had);
  else delete nav.clipboard;
  t.deepEqual(
    [flat(sheet.one('schedule-c-copied')), selected.length],
    [w('scheduleC.rcv.copyFailed', {}, 'vi'), 1],
    'refused: said, and the draft selected'
  );
  sheet.unmount();

  as('owner', 'en');
  const plain = await mountPage(SHEET, {
    props: { sc: SCHEDULE_C_SHOP },
    mocks: mocks(),
  });
  t.notOk(
    plain.one('schedule-c-statement'),
    'no 1099-NEC above line 1: no statement'
  );
  t.notOk(plain.one('schedule-c-1099-k-note'), 'below line 1: no 1099-K note');
  t.equal(plain.one('schedule-c-statement-quote'), null);
  plain.unmount();
  t.end();
});

test('issue 174: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
