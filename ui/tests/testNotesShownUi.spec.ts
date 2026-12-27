/**
 * Task small75: an approval is given on the notes that the page showed. The
 * page sends their mark with an approval; when the server says that they are
 * others by now it reads again, says which, and sends nothing until a new
 * press. Synthetic values only (rule 9).
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as agentAccess from '../src/lib/agentAccess';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import {
  documentsChanged,
  focusFirstNote,
  isNotesChanged,
  useNotesChanged,
} from '../src/lib/notesShown';
import { LANGUAGES } from '../src/locales';
import { mountedNodes, mountPage, settle, textOf, waitFor } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const plain = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ').trim();

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function useSession(lang: Lang) {
  if (!shared) {
    before = globalsNow();
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  Object.assign(shared.session, {
    role: 'approver',
    name: 'Sample Owner',
    cashier: null,
    lang,
    companyView: null,
    company: {
      id: 'sample-us',
      name: 'Sample US (synthetic)',
      currency: 'USD',
      timeZone: 'UTC',
    },
  });
  Object.assign(shared.session.decider, {
    kind: 'human',
    humanName: 'Sample Owner',
  });
}

const said = 'Invoice SINV-1009 has 5 Chair too.';
const twice = {
  of: 'SalesInvoice',
  count: 1,
  documents: [
    {
      name: 'SINV-1009',
      date: '2026-05-02',
      words: { en: said, vi: said, pl: said },
      fact: { en: said, vi: said, pl: said },
    },
  ],
};
const row = (o: Record<string, unknown> = {}): Any => ({
  id: 'APR-7501',
  kind: 'single',
  schemaName: 'SalesInvoice',
  name: 'SINV-1010',
  action: 'submit',
  status: 'pending',
  effectiveStatus: 'pending',
  current: true,
  snapshotValid: true,
  contentHash: 'f'.repeat(64),
  currentContentHash: 'f'.repeat(64),
  documentStatus: 'Draft',
  requestedBy: 'sample-agent',
  requestReason: 'Five chairs (synthetic)',
  requestedAt: '2026-05-01T02:00:00.000Z',
  draftedBy: null,
  selfApproved: false,
  decision: null,
  posted: null,
  lapsed: null,
  submitRefusals: [],
  imbalance: null,
  snapshot: {
    schemaName: 'SalesInvoice',
    name: 'SINV-1010',
    date: '2026-05-01',
    party: 'Sample Buyer',
    items: [],
    taxes: [],
  },
  posting: [],
  postingChecked: true,
  postsDifferently: null,
  notesShown: { own: '' },
  ...o,
});
const changed = (reason: string) =>
  new ApiError(409, 'CONFLICT', 'synthetic', { reason });

test('small75: which of the refusals it is, and which documents', (t) => {
  t.ok(isNotesChanged(changed('NOTES_CHANGED')));
  t.ok(isNotesChanged(changed('NOTES_NOT_SHOWN')));
  t.notOk(isNotesChanged(changed('ANSWERS_NOT_SHOWN')));
  t.notOk(isNotesChanged(new Error('NOTES_CHANGED')));
  const read = (...marks: [string, string][]) => ({
    notesShown: {
      own: 'x',
      documents: marks.map(([name, mark]) => ({
        schemaName: 'SalesInvoice',
        name,
        mark,
      })),
    },
  });
  t.deepEqual(
    documentsChanged(
      read(['A', '1'], ['B', '1'], ['C', '1']),
      read(['A', '1'], ['B', '2'], ['D', '1'])
    ),
    ['B', 'C', 'D'],
    'changed, gone and new'
  );
  t.deepEqual(documentsChanged(null, undefined), []);
  t.end();
});

async function approveOn(m: Awaited<ReturnType<typeof mountPage>>) {
  // The reason is typed on the page; the confirmation shows it.
  const box = m.byTest('reason')[0];
  for (const key of ['onInput', 'onUpdate:modelValue']) {
    const f = box?.props[key];
    for (const run of Array.isArray(f) ? f : [f])
      if (typeof run === 'function')
        (run as Any)(
          key === 'onInput' ? { target: { value: 'read' } } : 'read'
        );
  }
  await settle();
  await m.click('approve');
  await waitFor(() => m.byTest('confirm-send').length > 0);
  await m.click('confirm-send');
  await settle(10);
}

test('small75: the page sends its mark, and says what is new', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as const) {
    useSession(lang);
    const w = words(lang);
    const marks = [{ own: '' }, { own: '0123456789abcdef' }];
    const reads = [
      row({ notesShown: marks[0] }),
      row({ notesShown: marks[1], maybeTwice: twice }),
    ];
    let n = 0;
    const sent: Any[] = [];
    const m = await mountPage(path.join(pages, 'ApprovalDetail.vue'), {
      route: '/a/APR-7501',
      props: { id: 'APR-7501' },
      mocks: {
        'lib/useApi': {
          api: {
            listInbox: async () => ({ requests: [], waitingCount: 0 }),
            approvalSettings: async () => ({ settings: {} }),
            view: async () => ({ rows: [], actions: [] }),
            waitingCount: async () => 0,
            getApproval: async () => ({ approval: reads[Math.min(n++, 1)] }),
            decide: async (_t: string, _id: string, body: Any) => {
              sent.push(body);
              if (body.notesShown.own !== marks[1].own)
                throw changed('NOTES_CHANGED');
              return { replayed: false };
            },
          },
          token: () => 'synthetic-token',
          handleError: String,
        },
        'lib/build': { checkBuild: async () => false },
        'lib/download': { ...download },
        'lib/focusHeading': { ...focusHeading, focusAfter: async () => true },
        'lib/agentAccess': { ...agentAccess },
      },
    });
    const doc = globalThis.document as Any;
    const all = doc.querySelectorAll;
    doc.querySelectorAll = (sel: string) =>
      sel.includes('ui-notice-title')
        ? mountedNodes()
            .filter((x) => String(x.props.class).includes('ui-notice-title'))
            .map((x) => ({ textContent: textOf(x) }))
        : [];
    const approve = () => approveOn(m);
    try {
      await waitFor(() => m.byTest('approve').length > 0);
      t.notOk(m.one('notes-changed'), `${lang}: nothing to say at first`);
      await approve();
      t.deepEqual(sent[0].notesShown, marks[0], `${lang}: the mark it read`);
      t.ok(m.one('maybe-twice'), `${lang}: the new note is on the page`);
      const line = plain(m.text('notes-changed'));
      t.ok(line.includes(plain(w['notesChanged.stopped'])), `${lang}: said`);
      t.ok(
        line.includes(
          plain(
            w['notesChanged.came'].replace('{notes}', w['maybeTwice.title'])
          )
        ),
        `${lang}: and which: ${line}`
      );
      t.equal(sent.length, 1, `${lang}: nothing goes by itself`);
      await approve();
      t.deepEqual(sent[1]?.notesShown, marks[1], `${lang}: the mark of now`);
    } finally {
      doc.querySelectorAll = all;
      m.unmount();
    }
  }
  t.end();
});

test('small75: what is said of what changed', async (t) => {
  useSession('en');
  const doc = globalThis.document as Any;
  const all = doc?.querySelectorAll;
  if (!doc) (globalThis as Any).document = {};
  let titles: string[] = [];
  (globalThis.document as Any).querySelectorAll = () =>
    titles.map((textContent) => ({ textContent }));
  const read = (own: string, documents: Any[] = []) => ({
    notesShown: { own, documents },
  });
  try {
    let shown: Any = read('1');
    const { changed: said, take, say } = useNotesChanged(() => shown);
    const next = async (how: 'stopped' | 'seen', is: Any, now: string[]) => {
      const was = take();
      shown = is;
      const saying = say(was, how);
      titles = now;
      await saying;
      return said.value;
    };
    t.equal(await next('seen', read('1'), []), null, 'the same: nothing');
    t.equal(
      (await next('stopped', shown, []))?.how,
      'notRead',
      'not read again: never that it is up to date'
    );
    said.value = null;
    t.deepEqual(
      await next('seen', read('2'), ['A']),
      { how: 'seen', came: ['A'], gone: [], documents: [], inside: false },
      'a new one'
    );
    t.deepEqual(
      await next('seen', read('3'), ['A', 'B']),
      { how: 'seen', came: ['A', 'B'], gone: [], documents: [], inside: false },
      'and another before anybody read the first: both'
    );
    t.deepEqual(
      await next('stopped', read('4'), ['A', 'B']),
      { how: 'stopped', came: [], gone: [], documents: [], inside: true },
      'the same titles: it is inside one'
    );
    t.deepEqual(
      await next('stopped', read('5'), ['B']),
      { how: 'stopped', came: [], gone: ['A'], documents: [], inside: false },
      'one that went'
    );
    t.deepEqual(
      await next('stopped', read('5'), ['B']),
      { how: 'stopped', came: [], gone: [], documents: [], inside: false },
      'stopped, and as before by now: nothing is claimed'
    );
  } finally {
    if (doc) doc.querySelectorAll = all;
    else delete (globalThis as Any).document;
  }
  t.end();
});

test('small75: the page could not be read again', async (t) => {
  useSession('en');
  const w = words('en');
  let n = 0;
  const m = await mountPage(path.join(pages, 'ApprovalDetail.vue'), {
    route: '/a/APR-7501',
    props: { id: 'APR-7501' },
    mocks: {
      'lib/useApi': {
        api: {
          listInbox: async () => ({ requests: [], waitingCount: 0 }),
          approvalSettings: async () => ({ settings: {} }),
          view: async () => ({ rows: [], actions: [] }),
          waitingCount: async () => 0,
          getApproval: async () => {
            if (n++) throw new Error('network down (synthetic)');
            return { approval: row() };
          },
          decide: async () => {
            throw changed('NOTES_CHANGED');
          },
        },
        token: () => 'synthetic-token',
        handleError: String,
      },
      'lib/build': { checkBuild: async () => false },
      'lib/download': { ...download },
      'lib/focusHeading': { ...focusHeading, focusAfter: async () => true },
      'lib/agentAccess': { ...agentAccess },
    },
  });
  try {
    await waitFor(() => m.byTest('approve').length > 0);
    await approveOn(m);
    const line = plain(m.text('notes-changed'));
    t.ok(line.includes(plain(w['notesChanged.notRead'])), line);
    t.notOk(line.includes(plain(w['notesChanged.stopped'])));
  } finally {
    m.unmount();
  }
  t.end();
});

test('small75: approving one’s own draft: a finding is shown there, any other note on its page', async (t) => {
  useSession('en');
  const finding = {
    rule: 'UNSUPPORTED_MANUAL_JE',
    markers: [],
    fingerprint: 'a'.repeat(32),
    others: [],
    reason: { en: 'synthetic', vi: 'synthetic' },
  };
  const mark = (...fields: string[]) => ({ own: 'abc', fields });
  for (const [what, full, refused, toPage] of [
    ['no note', { notesShown: { own: '' } }, false, false],
    [
      'a finding',
      { notesShown: mark('controlFindings'), controlFindings: [finding] },
      false,
      false,
    ],
    [
      'a finding that didn’t come with the read',
      { notesShown: mark('controlFindings') },
      false,
      true,
    ],
    [
      'another note beside it',
      {
        notesShown: mark('controlFindings', 'maybeTwice'),
        controlFindings: [finding],
        maybeTwice: twice,
      },
      false,
      true,
    ],
    ['none, and one came', { notesShown: { own: '' } }, true, true],
  ] as [string, Any, boolean, boolean][]) {
    const sent: Any[] = [];
    const entry = row({ schemaName: 'JournalEntry', name: 'JV-7501', ...full });
    const m = await mountPage(
      path.join(pages, '../components/OwnDraftActions.vue'),
      {
        props: { schemaName: 'JournalEntry', name: 'JV-7501', summary: 'x' },
        mocks: {
          'lib/useApi': {
            api: {
              approvalSettings: async () => ({
                settings: { requireSecondApprover: false },
              }),
              requestApproval: async () => ({
                approval: row({ notesShown: full.notesShown }),
              }),
              getApproval: async () => ({ approval: entry }),
              decide: async (_t: string, _id: string, body: Any) => {
                sent.push(body);
                if (refused) throw changed('NOTES_CHANGED');
                return { replayed: false };
              },
              postApproval: async () => ({ approval: entry }),
            },
            token: () => 'synthetic-token',
            handleError: String,
          },
        },
      }
    );
    try {
      await waitFor(() => m.byTest('own-approve-post').length > 0);
      await m.click('own-approve-post');
      await waitFor(() => m.byTest('own-confirm-cancel').length > 0);
      if (!toPage || refused) {
        t.equal(
          m.byTest('control-findings').length +
            m.byTest('control-finding-other').length >
            0,
          Boolean(full.controlFindings),
          `${what}: shown in the confirmation`
        );
        const box = m.byTest('own-confirm-reason')[0];
        for (const key of ['onInput', 'onUpdate:modelValue']) {
          const f = box?.props[key];
          for (const run of Array.isArray(f) ? f : [f])
            if (typeof run === 'function')
              (run as Any)(
                key === 'onInput' ? { target: { value: 'mine' } } : 'mine'
              );
        }
        await settle();
        await m.click('own-confirm-send');
        await settle(10);
        t.deepEqual(
          sent.map((b) => b.notesShown),
          [full.notesShown],
          `${what}: sent with its mark`
        );
      }
      t.equal(
        [
          m.byTest('own-open-notes').length,
          m.byTest('own-read-first').length,
        ].join(),
        toPage ? '1,1' : '0,0',
        `${what}: ${toPage ? 'to its page' : 'approved here'}`
      );
      if (toPage) t.notOk(m.one('own-confirm-send'), `${what}: not here`);
    } finally {
      m.unmount();
    }
  }
  t.end();
});

test('small75: sent to a page to read its notes: at the first of them', async (t) => {
  const g = globalThis as Any;
  const saved = g.document;
  const at: string[] = [];
  const title = {
    closest: () => ({ scrollIntoView: () => at.push('scrolled') }),
    hasAttribute: () => false,
    setAttribute: () => undefined,
    focus: () => at.push('focused'),
  };
  const page = (jump: boolean, notice: boolean) => ({
    querySelector: (sel: string) =>
      sel.includes('notice-above-jump')
        ? jump
          ? { click: () => at.push('jumped') }
          : null
        : notice
        ? title
        : null,
  });
  try {
    for (const [jump, notice, went] of [
      [true, true, ['jumped']],
      [false, true, ['scrolled', 'focused']],
      [false, false, []],
    ] as [boolean, boolean, string[]][]) {
      at.length = 0;
      g.document = page(jump, notice);
      await focusFirstNote();
      t.deepEqual(at, went, `jump ${String(jump)}, notice ${String(notice)}`);
    }
  } finally {
    if (saved === undefined) delete g.document;
    else g.document = saved;
  }
  t.end();
});

test('small75: globals taken back', (t) => {
  takeBack(t, before, shared);
});
