import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import type { CompanyCopyView, CompanyFileView } from '../src/lib/companyCopy';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { mountPage, settle, textOf } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * Issue 376 (Product/UX): what a copy of a company file shows. The API is
 * mocked, names and keys are made up:
 * 1. The band: which copy, what can be done in it, and who is sent to decide.
 * 2. The printed line, and the names of the files that are saved.
 * 3. Settings, "This company file": marking, the new keys, taking the mark
 *    off, and a file that doesn't fit its place.
 * 4. The shell asks which file it is, before and after the sign-in.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const KEY = 'synthetic-owner-key';
const src = path.resolve(__dirname, '../src');

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
const memory = new Map<string, string>();
function ses() {
  if (!shared) {
    before = globalsNow();
    const g = globalThis as Any;
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
    if (!g.window)
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    const store = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, String(v)),
      removeItem: (k: string) => void memory.delete(k),
    };
    for (const k of ['localStorage', 'sessionStorage'])
      if (!g.window[k]) g.window[k] = store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
function signIn(lang: Lang = 'en', copy: CompanyCopyView | null = null) {
  const s = ses();
  s.signOut();
  s.signIn(KEY, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample', name: 'Sample Co', timeZone: 'UTC' },
    companyCopy: copy,
  });
  return s.session;
}
const said = (page: Any, id: string): string | null => {
  const n = page.one(id);
  return n ? textOf(n).replace(/\s+/g, ' ').trim() : null;
};
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Any;

const COPY: CompanyCopyView = {
  id: '7bd2',
  name: 'Test copy',
  documents: 'read',
};
const UNMARKED: CompanyCopyView = {
  id: null,
  name: null,
  documents: 'read',
  undecided: 'booksInCopyPlace',
  before: { id: '7bd2', name: 'Test copy' },
};

/* ------------------------------------------------------------- the band */

async function band(copy: CompanyCopyView | null, lang: Lang = 'en') {
  signIn(lang, copy);
  return mountPage(path.join(src, 'components/CopyBand.vue'), {
    route: '/reports',
  });
}

test('376 band: which copy, and what can be done in it, in three languages', async (t) => {
  const want: Record<string, [string, string, string]> = {
    en: [
      'COPY 7bd2 · Test copy · Not your books',
      'Read only.',
      'Try documents here. E-invoices never send.',
    ],
    vi: [
      'BẢN SAO 7bd2 · Test copy · Không phải sổ kế toán của bạn',
      'Chỉ đọc.',
      'Có thể thử chứng từ ở đây. Hóa đơn điện tử không bao giờ được gửi đi.',
    ],
    pl: [
      'KOPIA 7bd2 · Test copy · To nie są Twoje księgi',
      'Tylko do odczytu.',
      'Tu można próbować dokumentów. E-faktury nigdy nie są wysyłane.',
    ],
  };
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const page = await band(COPY, lang);
    t.equal(said(page, 'copy-band-line'), want[lang][0]);
    t.equal(said(page, 'copy-band-mode'), want[lang][1]);
    t.ok(
      said(page, 'copy-band')!.startsWith(
        `${want[lang][0]} · ${want[lang][1]}`
      ),
      `${lang}: which copy, apart from what can be done in it`
    );
    t.notOk(page.one('copy-band-open'), `${lang}: nothing to decide`);
    ses().session.companyCopy = { ...COPY, documents: 'try' };
    await settle(3);
    t.equal(said(page, 'copy-band-mode'), want[lang][2]);
    ses().session.companyCopy = null;
    await settle(3);
    t.notOk(page.one('copy-band'), `${lang}: the books have none`);
    page.unmount();
  }
});

test('376 band: a file that doesn’t fit its place; only the owner is sent to Settings', async (t) => {
  const open = words('en')['copy.band.open'] as string;
  const page = await band({ ...COPY, undecided: 'copyInBooksPlace' });
  t.ok(said(page, 'copy-band-open')!.startsWith(open), 'first');
  t.ok(said(page, 'copy-band-line')!.startsWith('COPY 7bd2'), 'then which');
  t.ok(page.one('copy-band-decide'), 'the owner: the way to Settings');
  ses().session.role = 'viewer';
  ses().session.credential = 'APC-0001';
  await settle(3);
  t.notOk(page.one('copy-band-decide'), 'a viewer: to read only');
  ses().session.companyCopy = UNMARKED;
  await settle(3);
  t.ok(said(page, 'copy-band-open')!.startsWith(open));
  t.notOk(page.one('copy-band-line'), 'not said twice');
  t.ok(!/· *Read only/.test(said(page, 'copy-band')!), 'no dot first');
  ses().session.companyCopy = { ...UNMARKED, undecided: 'placeUnreadable' };
  await settle(3);
  t.notOk(page.one('copy-band-open'), 'what can’t be read: no choice');
  t.equal(said(page, 'copy-band-line'), words('en')['copy.band.unsure']);
  t.equal(said(page, 'copy-band-mode'), 'Read only.');
  page.unmount();
});

test('376 band: it stays in view, and what else is held at the top makes room', async (t) => {
  const page = await band(COPY);
  const set: [string, string][] = [];
  const g = globalThis as Any;
  const had = Object.getOwnPropertyDescriptor(g.document, 'documentElement');
  Object.defineProperty(g.document, 'documentElement', {
    configurable: true,
    value: {
      style: { setProperty: (k: string, v: string) => set.push([k, v]) },
    },
  });
  try {
    page.unmount();
    t.deepEqual(set, [['--copy-band', '0px']], 'no room kept without it');
  } finally {
    if (had) Object.defineProperty(g.document, 'documentElement', had);
    else delete g.document.documentElement;
  }
  const css = (f: string) => fs.readFileSync(path.join(src, f), 'utf8');
  t.ok(
    /\.copy-band \{\s+position: sticky;\s+top: 0;/.test(
      css('components/CopyBand.vue')
    )
  );
  for (const f of ['ReviewLayout', 'AppShell']) {
    const tops = css(`components/${f}.vue`).match(
      /position: sticky;\s+top: [^;]+;/g
    )!;
    t.deepEqual(
      tops.filter((x) => !x.includes('--copy-band')).length,
      f === 'AppShell' ? 1 : 0,
      `${f}: only the sidebar, which stands beside it`
    );
  }
  t.end();
});

/* ------------------------------------------------- printed, and saved */

test('376 print: the line in the margin of every page; without margins, across it', async (t) => {
  const c = await import('../src/lib/companyCopy');
  const rules = c.printRules('COPY 7bd2 · A "b" } \\ </style>\n');
  t.ok(
    rules.includes(
      'content: "COPY 7bd2 \\b7  A \\22 b\\22  \\7d  \\5c  \\3c \\2f style\\3e \\a "'
    ),
    'no name ends the text it is in'
  );
  t.ok(
    /@page copy-stamped \{ @top-center \{ content: none; \} \}/.test(rules),
    'a PDF that is printed has its line already'
  );
  t.notOk(c.marginBoxes(), 'this one has no margins to write in');
  const page = await band(COPY);
  t.equal(
    said(page, 'copy-watermark'),
    'COPY 7bd2 · Test copy · Not your books',
    'so it goes across the page'
  );
  page.unmount();
  const g = globalThis as Any;
  const had = [g.CSSStyleSheet, g.document?.adoptedStyleSheets];
  const made: string[] = [];
  g.CSSStyleSheet = class {
    cssRules: { cssText: string }[] = [];
    replaceSync(text: string) {
      made.push(text);
      this.cssRules = [{ cssText: text.trim() }];
    }
  };
  g.document.adoptedStyleSheets = [];
  try {
    const again = await band(COPY);
    t.notOk(again.one('copy-watermark'), 'with margins: no watermark');
    t.equal(g.document.adoptedStyleSheets.length, 1, 'one sheet');
    t.ok(made[made.length - 1].includes('COPY 7bd2'));
    ses().session.companyCopy = null;
    await settle(3);
    t.equal(made[made.length - 1], '', 'gone with the mark');
    again.unmount();
  } finally {
    [g.CSSStyleSheet, g.document.adoptedStyleSheets] = had;
  }
});

test('376 files: a name says which copy, once; a file somebody attached keeps its own', async (t) => {
  const g = globalThis as Any;
  signIn('en', COPY);
  const names: string[] = [];
  const had = [g.document, g.URL.createObjectURL, g.URL.revokeObjectURL];
  g.document = {
    createElement: () => ({
      set download(v: string) {
        names.push(v);
      },
      click() {},
      remove() {},
    }),
    body: { append() {} },
  };
  g.URL.createObjectURL = () => 'blob:sample';
  g.URL.revokeObjectURL = () => undefined;
  try {
    const d = await import('../src/lib/download');
    d.downloadText('a,b', 'trial-balance.csv');
    d.downloadBytes(new Uint8Array(1), 'COPY-7bd2-SINV-1001.pdf');
    d.downloadBytes(new Uint8Array(1), 'bill.pdf', 'application/pdf', true);
    ses().session.companyCopy = UNMARKED;
    d.downloadText('a,b', 'trial-balance.csv');
    ses().session.companyCopy = null;
    d.downloadText('a,b', 'trial-balance.csv');
  } finally {
    [g.document, g.URL.createObjectURL, g.URL.revokeObjectURL] = had;
  }
  t.deepEqual(names, [
    'COPY-7bd2-trial-balance.csv',
    'COPY-7bd2-SINV-1001.pdf',
    'bill.pdf',
    'trial-balance.csv',
    'trial-balance.csv',
  ]);
  const all = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => {
      const at = path.join(dir, f.name);
      return f.isDirectory() ? all(at) : [at];
    });
  const others = all(src).filter(
    (f) =>
      /\.(vue|ts)$/.test(f) &&
      !f.endsWith(path.join('lib', 'download.ts')) &&
      /\.download\s*=|\sdownload=|:download=/.test(fs.readFileSync(f, 'utf8'))
  );
  t.deepEqual(others, [], 'and no page saves a file another way');
  const buttons = all(src).filter(
    (f) =>
      f.endsWith('.vue') &&
      /download(Text|Bytes)\(/.test(fs.readFileSync(f, 'utf8'))
  );
  t.deepEqual(
    buttons
      .filter((f) => !/<(CopyTag|CsvButton)\b/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.basename(f))
      .sort(),
    ['AnswerFiles.vue', 'SourceFiles.vue', 'SourceViewer.vue'],
    'the copy is named beside each button; not for what somebody attached'
  );
});

/* ------------------------------------------------------- the Settings */

const BOOKS: CompanyFileView = {
  companyCopy: null,
  mark: null,
  passkeys: false,
  booksNeedNewKeys: false,
  wasCopy: null,
  leaves: null,
};
const MARKED: CompanyFileView = {
  companyCopy: COPY,
  mark: {
    id: '7bd2',
    name: 'Test copy',
    reason: 'a trial',
    by: 'Sample Owner',
    at: '2026-12-24T08:05:00.000Z',
    documents: 'read',
  },
  passkeys: false,
  booksNeedNewKeys: false,
  wasCopy: null,
  leaves: {
    posted: 3,
    lastDate: '2026-12-23',
    onTheirWay: 2,
    einvoicing: true,
  },
};
const WAITS: CompanyFileView = {
  ...MARKED,
  companyCopy: { ...COPY, waitsFor: 'keys' },
  mark: { ...MARKED.mark!, documents: 'try' },
};

async function group(
  view: CompanyFileView,
  answers: Record<string, unknown> = {},
  lang: Lang = 'en'
) {
  signIn(lang, view.companyCopy);
  const focus: string[] = [];
  const calls: Any[][] = [];
  const recorded: number[] = [];
  const answer =
    (name: string) =>
    async (...args: Any[]) => {
      calls.push([name, ...args]);
      const a = answers[name === 'act' ? args[1] : name];
      if (a instanceof Error) throw a;
      return a;
    };
  const page: Any = await mountPage(
    path.join(src, 'components/CompanyFileGroup.vue'),
    {
      route: '/settings',
      props: { onRecorded: () => recorded.push(calls.length) },
      mocks: {
        'lib/focusHeading': {
          ...focusHeading,
          focusAfter: async (sel: string) => {
            focus.push(sel);
            return true;
          },
        },
        'lib/useApi': {
          api: {
            companyFile: async () => view,
            companyFileAct: answer('act'),
            newCopyKeys: answer('newCopyKeys'),
          },
          token: () => ses().session.token,
          handleError: (e: Error) => `unworded: ${e.message}`,
        },
      },
    }
  );
  await settle(6);
  const click = async (id: string) => {
    for (const f of [page.one(id)!.props.onClick].flat())
      if (typeof f === 'function') await f({ preventDefault() {} });
    await settle(6);
  };
  const type = async (id: string, value: string) => {
    const { props } = page.one(id)!;
    for (const k of ['onUpdate:modelValue', 'onInput'])
      for (const f of [props[k]].flat())
        if (typeof f === 'function')
          await f(k === 'onInput' ? { target: { value } } : value);
    await settle(3);
  };
  return { page, focus, calls, recorded, click, type };
}

const WAS: NonNullable<CompanyFileView['wasCopy']> = {
  until: '2026-12-24T08:05:00.000Z',
  count: 62,
  documents: [
    ['SINV-1042', true, false],
    ['PAY-1017', false, true],
    ['JV-1008', true, true],
    ...Array.from({ length: 59 }, (_, i) => [`SINV-${i + 1}`, true, false]),
  ].map(([name, posted, cancelled]) => ({
    schemaName: 'JournalEntry',
    name,
    date: '2026-12-20',
    posted,
    cancelled,
  })) as never,
  onHome: true,
};

test('376: what was posted while the books were a copy, in Settings and on Home', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const w = words(lang);
    const g = await group({ ...BOOKS, wasCopy: WAS }, {}, lang);
    const list = said(g.page, 'company-file-was-copy')!;
    const line = (key: string, name: string) =>
      w[key]
        .replace('{name}', name)
        .replace('{date}', lang === 'pl' ? '20.12.2026' : '2026-12-20');
    for (const x of [
      w['copy.was.text'].replace('{count}', '62'),
      line('copy.was.posted', 'SINV-1042'),
      line('copy.was.cancelled', 'PAY-1017'),
      line('copy.was.both', 'JV-1008'),
      w['copy.was.all'].replace('{count}', '62'),
      w['copy.was.pages'],
    ])
      t.ok(list.includes(x), `${lang}: ${x}`);
    t.ok(list.includes('SINV-7') && !list.includes('SINV-8'), 'ten at first');
    await g.click('company-file-was-all');
    const all = said(g.page, 'company-file-was-copy')!;
    t.equal(all.match(/(SINV|PAY|JV)-/g)?.length, 62, 'then all of them');
    t.ok(all.includes('SINV-59'), 'the last too');
    t.deepEqual(g.focus.slice(-1), ['#was-copy-10'], 'from the first new one');
    t.notOk(g.page.one('company-file-was-all'), 'and the button is gone');
    g.page.unmount();

    const home = async (wasCopy: CompanyFileView['wasCopy'] | Error) => {
      signIn(lang);
      const page: Any = await mountPage(
        path.join(src, 'components/PostedAsCopyNotice.vue'),
        {
          route: '/',
          mocks: {
            'lib/useApi': {
              api: {
                companyFile: async () => {
                  if (wasCopy instanceof Error) throw wasCopy;
                  return { ...BOOKS, wasCopy };
                },
              },
              token: () => ses().session.token,
            },
          },
        }
      );
      await settle(6);
      const text = said(page, 'posted-as-copy');
      page.unmount();
      return text;
    };
    const text = await home(WAS);
    t.ok(
      text?.includes(w['copy.was.text'].replace('{count}', '62')),
      `${lang}: Home`
    );
    t.ok(text?.includes(w['copy.was.open']), 'and where they are');
    t.equal(await home({ ...WAS, onHome: false }), null, 'not for ever');
    t.equal(await home(null), null, 'nor where nothing was posted');
    t.equal(await home(new Error('down')), null, 'nor when it can’t be read');
  }
  const g = await group(BOOKS);
  t.notOk(g.page.one('company-file-was-copy'), 'never a copy: not a word');
  g.page.unmount();
});

test('376: a document says that it was posted while the books were a copy', async (t) => {
  const file = path.join(
    __dirname,
    'fixtures/view/document-SalesInvoice-SINV-1001.json'
  );
  for (const [how, title] of [
    [{ posted: true, cancelled: false }, 'copy.here.posted'],
    [{ posted: false, cancelled: true }, 'copy.here.cancelled'],
    [{ posted: true, cancelled: true }, 'copy.here.both'],
    [null, null],
  ] as const) {
    signIn();
    const view = JSON.parse(fs.readFileSync(file, 'utf8')) as Any;
    if (how) view.document.inCopy = { until: WAS.until, ...how };
    const page: Any = await mountPage(
      path.join(src, 'pages/DocumentPage.vue'),
      {
        route: '/doc/SalesInvoice/SINV-1001',
        props: { schemaName: 'SalesInvoice', name: 'SINV-1001' },
        mocks: {
          'lib/useApi': {
            api: { view: async () => view },
            token: () => ses().session.token,
            handleError: (e: Error) => `unworded: ${e.message}`,
          },
        },
      }
    );
    await settle(12);
    const text = said(page, 'document-in-copy');
    if (title)
      t.ok(
        text?.startsWith(words('en')[title].split('{at}')[0]),
        `${title}: ${text!}`
      );
    else {
      t.ok(textOf(page.root).includes('SINV-1001'), 'the page is there');
      t.equal(text, null, 'not a word on any other');
    }
    page.unmount();
  }
});

test('376 Settings: the books are marked as a copy, with a name and a reason', async (t) => {
  const g = await group(BOOKS, { mark: WAITS });
  t.ok(g.page.one('company-file-is-books'));
  await g.click('company-file-mark');
  const does = said(g.page, 'company-file-does')!;
  const need = /COPY_NEED = '([\d.]+)'/.exec(
    fs.readFileSync(
      path.resolve(__dirname, '../../agent-tools/needVersion.ts'),
      'utf8'
    )
  )![1];
  for (const lang of ['en', 'vi', 'pl'] as Lang[])
    t.ok(
      words(lang)['copy.does.version'].includes(`v${need} `),
      `${lang}: which Pacioli opens it`
    );
  t.ok(does.includes(`v${need} `), does);
  await g.click('company-file-send');
  t.deepEqual(g.calls, [], 'nothing is sent without a name');
  t.deepEqual(g.focus, ['#company-file-name'], 'the focus goes there');
  await g.type('company-file-name', ' Test copy ');
  await g.click('company-file-send');
  t.deepEqual(g.focus.slice(1), ['#company-file-reason'], 'nor a reason');
  await g.type('company-file-reason', 'a trial');
  await g.type('company-file-try', 'try');
  await g.click('company-file-send');
  t.deepEqual(
    g.calls.map(([, , act, body]) => [act, body]),
    [
      [
        'mark',
        {
          approverId: 'Sample Owner',
          approverKind: 'human',
          reason: 'a trial',
          name: 'Test copy',
          documents: 'try',
        },
      ],
    ]
  );
  t.deepEqual(
    ses().session.companyCopy,
    WAITS.companyCopy,
    'the band has it at once'
  );
  t.equal(g.page.one('company-file-waits')!.props['data-for'], 'keys');
  t.deepEqual(g.recorded, [1], 'the page reads its log again');
  g.page.unmount();
});

test('376 Settings: new keys, shown once; the page goes on with the new one', async (t) => {
  const g = await group(WAITS, {
    newCopyKeys: {
      ...WAITS,
      companyCopy: { ...COPY, documents: 'try' },
      approverToken: 'synthetic-owner-key-2',
      agentToken: 'synthetic-agent-key-2',
    },
  });
  await g.click('company-file-new-keys');
  await g.type('company-file-reason', 'keys of its own');
  await g.click('company-file-send');
  const s = ses().session;
  t.equal(g.calls[0][1], KEY, 'asked with the old one');
  t.equal(s.token, 'synthetic-owner-key-2', 'signed in with the new one');
  t.ok(
    [...memory.values()].some((v) => v.includes('synthetic-owner-key-2')) &&
      ![...memory.values()].some((v) => v.includes(`"${KEY}"`)),
    'after a reload too'
  );
  t.ok(s.company, 'nothing is loaded again, so the keys stay on the page');
  for (const [k, v] of [
    ['approverToken', 'synthetic-owner-key-2'],
    ['agentToken', 'synthetic-agent-key-2'],
  ])
    t.ok(
      Object.values(g.page.one(`company-file-${k}`)!.props).includes(v),
      `${k} is shown`
    );
  t.notOk(g.page.one('company-file-rules'), 'one step after the other');
  await g.click('company-file-keys-saved');
  t.notOk(g.page.one('company-file-keys'), 'and gone');
  t.ok(g.page.one('company-file-rules'), 'next: the approval rules');
  g.page.unmount();
});

test('376 Settings: the books’ new keys, where a copy knows the old ones', async (t) => {
  for (const [name, view] of [
    ['a copy', { ...MARKED, booksNeedNewKeys: true }],
    [
      'an unmarked file where a copy was',
      { ...BOOKS, companyCopy: UNMARKED, booksNeedNewKeys: true },
    ],
  ] as [string, CompanyFileView][]) {
    const g = await group(view, {
      books: {
        ...BOOKS,
        approverToken: 'synthetic-owner-key-3',
        agentToken: 'synthetic-agent-key-3',
      },
    });
    await g.click('company-file-books');
    const does = said(g.page, 'company-file-does')!;
    for (const k of [
      'copy.does.booksKeys',
      'copy.does.signIns',
      'copy.does.askPeople',
      'copy.does.once',
    ])
      t.ok(does.includes(words('en')[k]), `${name}: said before: ${k}`);
    await g.type('company-file-reason', 'this is it');
    await g.click('company-file-send');
    t.equal(ses().session.token, 'synthetic-owner-key-3', 'goes on with it');
    t.ok(g.page.one('company-file-is-books'));
    for (const k of ['approverToken', 'agentToken'])
      t.ok(
        Object.values(g.page.one(`company-file-${k}`)!.props).some((v) =>
          /^synthetic-\w+-key-3$/.test(String(v))
        ),
        `${k} is shown`
      );
    t.ok(
      said(g.page, 'company-file-keys')!.includes(
        words('en')['copy.keys.books']
      )
    );
    t.notOk(
      said(g.page, 'company-file-keys')!.includes('again from the list'),
      'the owner’s key isn’t shown again'
    );
    await g.click('company-file-keys-saved');
    t.notOk(g.page.one('company-file-keys'), 'and gone');
    t.ok(g.page.one('company-file-rules'), 'next: the approval rules');
    g.page.unmount();
  }
  const g = await group(MARKED, { books: BOOKS });
  await g.click('company-file-books');
  t.notOk(
    said(g.page, 'company-file-does')!.includes(words('en')['copy.does.once']),
    'none are made, and none promised'
  );
  await g.type('company-file-reason', 'this is it');
  await g.click('company-file-send');
  t.notOk(g.page.one('company-file-keys'));
  t.equal(ses().session.token, KEY, 'still the same key');
  g.page.unmount();
});

test('376 Settings: with passkeys a copy can only be read', async (t) => {
  const g = await group({ ...BOOKS, passkeys: true });
  await g.click('company-file-mark');
  t.ok(g.page.one('company-file-read'));
  t.notOk(g.page.one('company-file-try'), 'not offered');
  t.equal(
    said(g.page, 'company-file-try-help'),
    words('en')['copy.waits.passkeys'],
    'and why'
  );
  g.page.unmount();
  const marked = await group({ ...MARKED, passkeys: true });
  t.ok(marked.page.one('company-file-books'));
  t.notOk(marked.page.one('company-file-new-keys'), 'nor new keys');
  t.notOk(marked.page.one('company-file-keys-by-hand'));
  marked.page.unmount();
  for (const view of [MARKED, { ...BOOKS, companyCopy: UNMARKED }]) {
    const known = await group({
      ...view,
      passkeys: true,
      booksNeedNewKeys: true,
    });
    t.notOk(known.page.one('company-file-books'), 'not with a copy’s keys');
    t.equal(
      said(known.page, 'company-file-keys-by-hand'),
      words('en')['copy.refused.copyKeys'],
      'and what to do'
    );
    known.page.unmount();
  }
});

test('376 Settings: taking the mark off says first what is left', async (t) => {
  const g = await group(MARKED, { books: BOOKS });
  await g.click('company-file-books');
  const does = said(g.page, 'company-file-does')!;
  for (const x of ['3', '2026-12-23', '(2)', 'E-invoicing goes off'])
    t.ok(does.includes(x), x);
  await g.type('company-file-reason', 'this is it');
  await g.click('company-file-send');
  t.deepEqual(
    [g.calls[0][2], g.calls[0][3].name],
    ['books', undefined],
    'only the reason goes with it'
  );
  t.equal(ses().session.companyCopy, null, 'no band');
  t.ok(g.page.one('company-file-is-books'));
  g.page.unmount();
});

test('376 Settings: older books where a copy was: what is on its way is held', async (t) => {
  const says = async (leaves: CompanyFileView['leaves']) => {
    const g = await group({ ...BOOKS, companyCopy: UNMARKED, leaves });
    await g.click('company-file-books');
    const does = said(g.page, 'company-file-does')!;
    g.page.unmount();
    return does;
  };
  const none = { posted: 0, lastDate: null, onTheirWay: 0, einvoicing: false };
  const w = words('en');
  const held = w['copy.does.heldHere'].replace('{count}', '2');
  const all = await says({ ...none, onTheirWay: 2, einvoicing: true });
  t.ok(all.includes(w['copy.does.einvoicingOff']), 'e-invoicing goes off');
  t.ok(all.includes(held), held);
  const nothing = await says(none);
  for (const does of [all, nothing])
    t.notOk(
      does.includes(w['copy.does.nothingPosted']),
      'nothing about a copy that it never was'
    );
  t.notOk(/invoic/i.test(nothing), 'nor of e-invoices where there are none');
});

test('376 Settings: a file that doesn’t fit its place', async (t) => {
  for (const [name, view] of [
    [
      'a copy where the books were',
      { ...MARKED, companyCopy: { ...COPY, undecided: 'copyInBooksPlace' } },
    ],
    ['an unmarked file where a copy was', { ...BOOKS, companyCopy: UNMARKED }],
  ] as [string, CompanyFileView][]) {
    const g = await group(view, { keep: MARKED });
    const text = said(g.page, 'company-file-undecided')!;
    t.ok(text.includes('Test copy') && text.includes('7bd2'), `${name}: which`);
    t.notOk(/recommend|should/i.test(said(g.page, 'company-file')!), name);
    t.ok(g.page.one('company-file-books'), `${name}: the one answer`);
    await g.click('company-file-keep');
    await g.type('company-file-reason', 'a copy');
    await g.click('company-file-send');
    t.equal(g.calls[0][2], 'keep', `${name}: the other`);
    t.ok(g.page.one('company-file-marked'), `${name}: decided`);
    g.page.unmount();
  }
  for (const undecided of ['placeUnreadable', 'markUnreadable'] as const) {
    const g = await group({
      ...BOOKS,
      companyCopy: { ...UNMARKED, undecided },
    });
    t.ok(said(g.page, 'company-file-undecided')!.includes('System admin'));
    for (const b of ['keep', 'books', 'mark', 'change', 'new-keys'])
      t.notOk(g.page.one(`company-file-${b}`), `${undecided}: no ${b}`);
    g.page.unmount();
  }
});

test('376 Settings: a refusal is said in the page’s language', async (t) => {
  const c = await import('../src/lib/companyCopy');
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const g = await group(
      WAITS,
      {
        newCopyKeys: new ApiError(409, 'CONFLICT', 'by hand', {
          reason: 'keys_in_env',
        }),
      },
      lang
    );
    await g.click('company-file-new-keys');
    await g.type('company-file-reason', 'keys');
    await g.click('company-file-send');
    t.equal(
      said(g.page, 'company-file-error'),
      words(lang)['companies.refused.keysInEnv'],
      lang
    );
    t.equal(ses().session.token, KEY, `${lang}: still signed in`);
    t.deepEqual(g.recorded, [], `${lang}: nothing new in the log`);
    g.page.unmount();
    for (const k of [
      ...Object.values(c.COPY_REFUSALS),
      ...Object.values(c.COPY_ACT_REFUSALS),
    ])
      t.ok(words(lang)[k], `${lang}: ${k}`);
  }
  const core = fs.readFileSync(
    path.resolve(__dirname, '../../agent-tools/companyCopy.ts'),
    'utf8'
  );
  const errors = fs.readFileSync(
    path.resolve(__dirname, '../../agent-tools/errors.ts'),
    'utf8'
  );
  t.deepEqual(
    [...new Set(errors.match(/COMPANY_COPY_\w+/g))].sort(),
    Object.keys(c.COPY_REFUSALS).sort(),
    'every refusal of a copy has words'
  );
  for (const r of [
    'PASSKEYS',
    'COPY_KEYS',
    'MARKED',
    'NOT_MARKED',
    'DECIDED',
    'UNDECIDED',
  ])
    t.ok(core.includes(`'${r}'`) && r in c.COPY_ACT_REFUSALS, r);
});

/* ---------------------------------------------------------- the shell */

test('376 shell: the sign-in page asks health, a signed-in page its session', async (t) => {
  const s = ses();
  s.signOut();
  s.session.lang = 'en';
  const asked: string[] = [];
  let copy: CompanyCopyView | undefined = COPY;
  const page: Any = await mountPage(path.join(src, 'App.vue'), {
    route: '/signin',
    mocks: {
      'lib/useApi': {
        api: {
          health: async () => {
            asked.push('health');
            return { status: 'ok', companyCopy: copy };
          },
          session: async () => {
            asked.push('session');
            return {
              company: {
                id: 'sample',
                name: 'Sample Co',
                currency: 'USD',
                timeZone: 'UTC',
                companyCopy: copy,
              },
            };
          },
          companies: async () => ({ owner: true }),
          waitingCount: async () => 0,
          view: async () => ({ company: {} }),
        },
        token: () => KEY,
        handleError: (e: Error) => e.message,
      },
    },
  });
  await settle(8);
  t.deepEqual(asked, ['health'], 'nobody is signed in');
  t.equal(
    said(page, 'copy-band-line'),
    'COPY 7bd2 · Test copy · Not your books',
    'the sign-in page has the band'
  );
  t.notOk(page.one('copy-band-decide'));
  s.signIn(KEY, 'Sample Owner', 'approver', null, 'owner');
  await settle(12);
  t.ok(asked.includes('session'));
  t.ok(page.one('copy-band'), 'signed in too');
  copy = undefined;
  s.signOut();
  await settle(8);
  t.notOk(page.one('copy-band'), 'the books: none');
  page.unmount();
});

test('cleanup', (t) => {
  takeBack(t, before, shared);
});
