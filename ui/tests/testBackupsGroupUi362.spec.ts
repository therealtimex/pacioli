import path from 'path';
import test from 'tape';
import type { BackupsView } from '../../agent-tools/viewTypes';
import { ApiError } from '../src/lib/api';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { mountPage, settle, textOf } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * Issue 362 (Product/UX, point 5): Settings' Backups group, the API mocked,
 * made-up figures only:
 * 1. Two figures and when they were checked, in en, vi and pl.
 * 2. It couldn't be checked (an error, or a folder that can't be read): said,
 *    with Try again and no figure. Tried again, the figures come and the
 *    focus goes to the row's name; failed again, it stays on the button.
 * 3. Nothing to restore or remove.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'synthetic-owner-key';
const VIEW: BackupsView = {
  checkedAt: '2026-12-24T08:05:00.000Z',
  folder: '/sample/books/backups',
  room: {
    automatic: { files: 1234, bytes: 38.5 * 1024 * 1024 },
    ofCopies: { files: 0, bytes: 0 },
    other: { files: 2, bytes: 512 },
  },
};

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
    if (!g.window)
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    const memory = new Map<string, string>();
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
async function mounted(lang: Lang, answers: (BackupsView | Error)[]) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample', name: 'Sample Co', timeZone: 'UTC' },
  });
  const focus: string[] = [];
  const asked: string[] = [];
  const page = await mountPage(
    path.resolve(__dirname, '../src/components/BackupsGroup.vue'),
    {
      route: '/settings',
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
            view: async (_t: string, route: string) => {
              asked.push(route);
              const a = answers.shift()!;
              if (a instanceof Error) throw a;
              return { backups: a };
            },
          },
          token: () => TOKEN,
        },
      },
    }
  );
  await settle(6);
  return { page, focus, asked };
}
const said = (page: Any, id: string) => {
  const n = page.one(id);
  return n ? textOf(n).replace(/\s+/g, ' ').trim() : null;
};
async function click(page: Any, id: string) {
  for (const f of [page.one(id)!.props.onClick].flat())
    if (typeof f === 'function') await f({ preventDefault() {} });
  await settle(6);
}

test('issue 362: the two figures and when, in three languages', async (t) => {
  const want: Record<string, string[]> = {
    en: [
      'Automatic copies: 1,234 · 38.5 MB',
      'Other files Pacioli does not remove: 2 · 512 bytes',
    ],
    vi: [
      'Bản sao tự động: 1.234 · 38,5 MB',
      'Tệp khác mà Pacioli không xóa: 2 · 512 byte',
    ],
    pl: [
      'Kopie automatyczne: 1234 · 38,5 MB',
      'Inne pliki, których Pacioli nie usuwa: 2 · 512 bajtów',
    ],
  };
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const { page, asked } = await mounted(lang, [VIEW]);
    const plain = (s: string | null) =>
      (s ?? '').replace(/[\u00a0\u202f ]/g, '');
    t.deepEqual(asked, ['backups'], `${lang}: read once`);
    t.equal(
      plain(said(page, 'backups-automatic')),
      plain(want[lang][0]),
      want[lang][0]
    );
    t.equal(
      plain(said(page, 'backups-other')),
      plain(want[lang][1]),
      want[lang][1]
    );
    t.ok(said(page, 'backups-checked')?.includes('08:05'), `${lang}: when`);
    t.ok(
      said(page, 'backups-folder')?.includes('/sample/books/backups'),
      `${lang}: where (issue 373)`
    );
    const m = LANGUAGES.find((l) => l.code === lang)!.messages as Any;
    t.ok(
      m['settings.backups.help'].includes('“manual-”') ||
        m['settings.backups.help'].includes('„manual-”'),
      `${lang}: how to name a copy that stays`
    );
    for (const id of [
      'backups-failed',
      'backups-again',
      'setting-change',
      'setting-open',
    ])
      t.notOk(page.one(id), `${lang}: no ${id}`);
    page.unmount();
  }
});

test('issue 362: it couldn’t be checked: said, no figure, Try again', async (t) => {
  const m = LANGUAGES.find((l) => l.code === 'en')!.messages as Any;
  const { page, focus } = await mounted('en', [
    new ApiError(0, 'NETWORK', 'offline'),
    { checkedAt: VIEW.checkedAt, folder: VIEW.folder, room: null },
    VIEW,
  ]);
  const failed = (when: string) => {
    t.equal(said(page, 'backups-failed'), m['settings.backups.failed'], when);
    t.notOk(page.one('backups-automatic'), `${when}: no figure`);
    t.notOk(page.one('backups-checked'), `${when}: no time`);
  };
  failed('offline');
  t.notOk(page.one('backups-folder'), 'offline: no folder to name');
  await click(page, 'backups-again');
  failed('the folder can’t be read');
  t.ok(page.one('backups-folder'), 'and the page says which');
  t.deepEqual(focus, ['#set-backups-again'], 'the focus stays on the button');
  await click(page, 'backups-again');
  t.ok(said(page, 'backups-automatic')?.includes('1,234'), 'the figures');
  t.notOk(page.one('backups-again'), 'and no button');
  t.equal(focus[1], '#backups-label', 'the focus is on the row’s name');
  page.unmount();
});

test('cleanup', (t) => {
  takeBack(t, before, shared);
});
