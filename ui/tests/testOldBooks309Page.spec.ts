/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 309: the section "Compare with old books" of the Trial balance page
 * (OldBooksSection), the server mocked, on the gallery's made-up samples.
 */
import path from 'path';
import test from 'tape';
import {
  OLD_BOOKS_DIFFERS,
  OLD_BOOKS_MATCHES,
  OLD_BOOKS_ROUNDED,
  oldBooksOf,
} from '../gallery/sample/oldBooks';
import { ApiError } from '../src/lib/api';
import type { Lang } from '../src/lib/i18n';
import type { OldBooks, OldBooksComparison } from '../src/lib/oldBooks';
import { LANGUAGES } from '../src/locales';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

const src = path.resolve(__dirname, '../src');
const SECTION = path.join(src, 'components/OldBooksSection.vue');
let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function ses() {
  if (!shared) {
    before = globalsNow();
    const g = globalThis as any;
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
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
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

let reads: any[] = [];
let sent: any[] = [];
let books: OldBooks | Error;
let again: () => string;
async function section(
  answer: OldBooks | Error,
  o: { lang?: Lang; role?: 'approver' | 'viewer' } = {}
) {
  const s = ses();
  s.signIn('synthetic', 'Chủ Mẫu', o.role ?? 'approver', null, 'owner');
  Object.assign(s.session, {
    lang: o.lang ?? 'en',
    company: { id: 'mau', name: 'Mẫu (synthetic)', currency: 'VND' },
  });
  reads = [];
  sent = [];
  books = answer;
  again = () => 'OBC-none';
  return mountPage(SECTION, {
    route: '/tb',
    mocks: {
      'lib/useApi': {
        api: {
          view: async (_t: string, name: string, query: any = {}) => {
            reads.push([name, query]);
            if (books instanceof Error) throw books;
            const all = books as OldBooks & { full?: OldBooksComparison[] };
            const one = all.full?.find(
              (c) => c.comparison === query.comparison
            );
            return { oldBooks: one ? { ...all, comparison: one } : all };
          },
          oldBooksAgain: async (_t: string, body: any) => {
            sent.push(body);
            return { comparison: again() };
          },
        },
        token: () => 'synthetic',
        handleError: (e: unknown) => String((e as Error).message),
      },
    },
  });
}
const all = (p: { root: TestNode }, id: string) =>
  allNodes(p.root).filter((n) => n.props['data-test'] === id);
async function click(n: TestNode) {
  await (n.props.onClick as (e: unknown) => unknown)({});
  await settle(6);
}
const cells = (n: TestNode) =>
  allNodes(n)
    .filter((x) => x.tag === 'tr')
    .slice(1)
    .map((r) =>
      r.children.filter((c) => /^t[hd]$/.test(String(c.tag))).map(flat)
    );

test('309: a match says what it doesn’t show', async (t) => {
  const page = await section(oldBooksOf(OLD_BOOKS_MATCHES));
  t.deepEqual(reads, [['old-books', {}]], 'one read, the newest');
  const said = page.text('old-books-result');
  t.ok(
    said.includes(
      'The accounts match the file CDSPS 2026.csv for the opening balances on'
    ),
    said
  );
  t.equal(
    allNodes(page.one('old-books-not-proven')!).filter((n) => n.tag === 'li')
      .length,
    7,
    'beside the result'
  );
  const file = page.text('old-books-file');
  t.ok(file.includes('debit 1,250,000,000, credit 1,250,000,000'), file);
  t.ok(file.includes('Given by Books agent'));
  t.ok(file.includes(OLD_BOOKS_MATCHES.file.sha256));
  for (const none of ['stale', 'problems', 'differences', 'rounded', 'notes'])
    t.notOk(page.one(`old-books-${none}`), `no ${none}`);
  page.unmount();
  t.end();
});

test('309: differences, what is wrong in the file, and out of date', async (t) => {
  const page = await section(oldBooksOf(OLD_BOOKS_DIFFERS, OLD_BOOKS_MATCHES));
  t.deepEqual(cells(page.one('old-books-differences')!), [
    ['242 - Chi phí trả trước', 'not there', '30,000,000 Dr', '30,000,000 Dr'],
    [
      '1111 - Tiền Việt Nam Account 111 as a whole agrees',
      '45,700,000 Dr',
      '45,000,000 Dr',
      '700,000 Cr',
    ],
  ]);
  const problems = page.text('old-books-problems');
  t.ok(problems.includes('30,000,000 more credit than debit'), problems);
  t.ok(problems.includes('Row 14, account 1388'));
  t.ok(
    page
      .text('old-books-stale')
      .includes('something was posted, accounts were changed')
  );
  const notes = page.text('old-books-notes');
  t.ok(notes.includes('300,000,000 Cr of 441 is on 4118'), notes);
  t.ok(notes.includes('5111, 6422'), 'the old year isn’t closed');
  t.ok(notes.includes('middle of a financial year'));
  page.unmount();

  const rounded = await section(oldBooksOf(OLD_BOOKS_ROUNDED));
  t.ok(rounded.one('old-books-rounded'));
  const say = rounded.text('old-books-notes');
  t.ok(say.includes('500,000,000 debit and 200,000,000 credit'), say);
  t.ok(say.includes('the USD balance wasn’t compared'));
  t.ok(say.includes('86,000,000 Cr, was moved from 4212 to 4211'));
  rounded.unmount();
  t.end();
});

test('309: Compare again belongs to its own record', async (t) => {
  const old = { ...OLD_BOOKS_DIFFERS, comparison: 'OBC-old' };
  const page = await section(oldBooksOf(OLD_BOOKS_MATCHES, old));
  const buttons = all(page, 'old-books-again');
  t.equal(buttons.length, 2);
  const fresh = { ...OLD_BOOKS_MATCHES, comparison: 'OBC-new' };
  again = () => {
    books = Object.assign(oldBooksOf(fresh, OLD_BOOKS_MATCHES, old), {
      full: [fresh],
    });
    return 'OBC-new';
  };
  await click(buttons[1]);
  t.deepEqual(sent, [
    { comparison: 'OBC-old', approverId: 'Chủ Mẫu', approverKind: 'human' },
  ]);
  t.deepEqual(reads.at(-1), ['old-books', { comparison: 'OBC-new' }]);
  t.equal(all(page, 'old-books-record').length, 3, 'one more, none replaced');
  t.equal(
    page.text('old-books-said'),
    'Compared again: The accounts match',
    'and it is announced'
  );

  again = () => {
    throw new ApiError(409, 'CONFLICT', 'x', { reason: 'FILE_MISSING' });
  };
  await click(all(page, 'old-books-again')[0]);
  t.ok(
    page.text('old-books-failed').includes('Ask your agent to give it again'),
    'in words, not a code'
  );
  t.equal(all(page, 'old-books-record').length, 3, 'the results stay');
  page.unmount();
  t.end();
});

test('309: a viewer, no comparison, a failure', async (t) => {
  const viewer = await section(oldBooksOf(OLD_BOOKS_MATCHES), {
    role: 'viewer',
  });
  t.ok(viewer.one('old-books-result'), 'a viewer reads it');
  t.notOk(viewer.one('old-books-again'), 'and compares nothing');
  viewer.unmount();
  const none = await section({ comparison: null, comparisons: [] });
  t.ok(flat(none.root).includes('Moved from other software?'));
  none.unmount();
  const failed = await section(new ApiError(500, 'INTERNAL_ERROR', 'no'));
  t.ok(flat(failed.root).includes('Compare with old books'));
  t.notOk(flat(failed.root).includes('Moved from'), 'never "none"');
  failed.unmount();
  const many = await section(
    oldBooksOf(
      OLD_BOOKS_MATCHES,
      ...[1, 2, 3, 4].map((n) => ({
        ...OLD_BOOKS_MATCHES,
        comparison: `OBC-${n}`,
      }))
    )
  );
  t.equal(all(many, 'old-books-record').length, 3);
  await click(many.one('old-books-all')!);
  t.equal(all(many, 'old-books-record').length, 5, 'all of them');
  many.unmount();
  t.end();
});

test('309: in each language, with all it needs', async (t) => {
  const other = { ...OLD_BOOKS_DIFFERS, changedSince: ['other' as const] };
  for (const { code } of LANGUAGES) {
    const page = await section(
      oldBooksOf(OLD_BOOKS_DIFFERS, OLD_BOOKS_ROUNDED, other),
      { lang: code }
    );
    const text = flat(page.root);
    t.notOk(/oldBooks\.|\{\w+\}/.test(text), `${code}: no key, no gap`);
    page.unmount();
  }
  t.end();
});

test('close', (t) => {
  t.ok(forgetCompiled() > 0);
  takeBack(t, before, shared);
});
