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
  OLD_BOOKS_CAUSES,
  OLD_BOOKS_PERIOD,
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
  t.deepEqual(
    allNodes(page.one('old-books-differences')!)
      .filter((n) => n.tag === 'th')
      .map(flat)
      .slice(-3),
    ['Old books', 'Pacioli', 'Pacioli less old books'],
    'which way round the difference is'
  );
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

test('309: a period, a row for each figure that differs', async (t) => {
  const page = await section(oldBooksOf(OLD_BOOKS_PERIOD, OLD_BOOKS_MATCHES));
  t.ok(
    page
      .text('old-books-result')
      .includes('don’t match the file CDSPS 01-2027.csv from'),
    page.text('old-books-result')
  );
  const [one, two] = all(page, 'old-books-record').map(flat);
  t.notOk(one.includes('Opening balances on'), 'its days, not an opening');
  t.ok(two.includes('Opening balances on'));
  const table = page.one('old-books-differences')!;
  t.deepEqual(
    cells(table),
    [
      [
        '1111 - Tiền Việt Nam',
        'Credit',
        '32,500,000',
        '20,500,000',
        '−12,000,000',
      ],
      ['Closing', '33,200,000 Dr', '45,200,000 Dr', '12,000,000 Dr'],
      [
        '6422 - Chi phí quản lý doanh nghiệp',
        'Debit',
        '12,000,000',
        'not there',
        '−12,000,000',
      ],
      ['Closing', '12,000,000 Dr', 'not there', '12,000,000 Cr'],
      [
        '131 - Phải thu của khách hàng Its balances agree. Debit and credit are both 3,000,000 higher in the old books',
        'Debit',
        '88,000,000',
        '85,000,000',
        '−3,000,000',
      ],
      ['Credit', '61,000,000', '58,000,000', '−3,000,000'],
    ],
    'an account once, with its figures in their order'
  );
  t.deepEqual(
    allNodes(table)
      .filter((n) => n.tag === 'tbody')
      .map((b) => allNodes(b).filter((n) => n.tag === 'tr').length),
    [2, 2, 2],
    'a group for each account'
  );
  const notes = page.text('old-books-notes');
  t.ok(page.text('old-books-drafts').includes('in it: JV-1004, JV-1009'));
  t.ok(notes.includes('131, closing: the old books have 500,000,000 debit'));
  t.notOk(notes.includes('All opening and closing'), 'they don’t');
  t.ok(page.text('old-books-file').includes('Movements: debit 412,000,000'));
  page.unmount();

  const agrees = await section(
    oldBooksOf({
      ...OLD_BOOKS_PERIOD,
      balancesAgree: true,
      draftDocuments: { count: 25, names: ['JV-1004'] },
      differences: [
        {
          ...OLD_BOOKS_PERIOD.differences[2],
          figures: {
            ...OLD_BOOKS_PERIOD.differences[2].figures,
            closing: {
              old: '5000000.40',
              pacioli: '5000000.00',
              difference: '-0.40',
              ofItRounding: '-0.40',
              unexplained: '0.00',
            },
          },
          sameOnBothSides: '3000000.00',
        },
      ],
    })
  );
  const say = agrees.text('old-books-notes');
  t.ok(say.includes('All opening and closing balances agree'), say);
  t.ok(agrees.text('old-books-drafts').includes('JV-1004. And 24 more'));
  t.ok(
    agrees.text('old-books-both-by').includes('3,000,000 higher in Pacioli')
  );
  t.deepEqual(
    cells(agrees.one('old-books-differences')!).map((r) => r.at(-4)),
    ['Debit', 'Credit', 'Closing Rounding only']
  );
  agrees.unmount();
  const joined = await section(
    oldBooksOf({
      ...OLD_BOOKS_PERIOD,
      closedOnlyInOldBooks: true,
      movedTwice: [{ from: '4212', to: '4211', amount: '-500.00' }],
      lastYearsResultMoved: '-500.00',
      comparedTogether: [
        {
          codes: ['4211', '4212'],
          movedByImport: [{ from: '4212', to: '4211', amount: '-500.00' }],
          movedByOldBooks: [{ from: '4212', to: '4211', amount: '-500.00' }],
          apartAtEnd: [{ from: '4212', to: '4211', amount: '-90.00' }],
        },
        {
          codes: ['4118', '441'],
          movedByImport: [{ from: '441', to: '4118', amount: null }],
          movedByOldBooks: [],
          apartAtEnd: [],
        },
      ],
      differences: [
        {
          ...OLD_BOOKS_PERIOD.differences[0],
          code: '4211',
          name: '4211 - LNST',
          comparedWith: ['4212'],
        },
      ],
    })
  );
  const why = joined.text('old-books-notes');
  for (const words of [
    '4212 and 4211 are compared together: at the start, 500 Cr of 4212 was put on 4211.',
    'the old books moved 500 from 4212 to 4211 themselves',
    '441 and 4118 are compared together: at the start, 441 was changed to 4118.',
    'Last year’s result, 500 Cr, was moved',
    'At the end, 90 Cr is on 4211 in Pacioli and on 4212 in the old books.',
  ])
    t.ok(why.includes(words), words);
  t.equal(joined.text('old-books-with'), 'Together with 4212');
  t.ok(joined.text('old-books-closed-there').includes('closed revenue'));
  t.ok(
    joined
      .text('old-books-moved-twice')
      .includes('already put 500 Cr of 4212 on 4211.')
  );
  t.ok(joined.text('old-books-not-proven').includes('two mistakes'));
  t.ok(joined.text('old-books-not-proven').includes('entry of the period'));
  joined.unmount();
  const match = await section(
    oldBooksOf({
      ...OLD_BOOKS_PERIOD,
      outcome: 'MATCHES',
      balancesAgree: true,
      differences: [],
      bothSides: [],
      draftDocuments: { count: 0, names: [] },
    })
  );
  t.notOk(match.one('old-books-notes'), 'nothing to add to a match');
  t.notOk(match.one('old-books-drafts'));
  t.notOk(match.one('old-books-closed-there'));
  t.notOk(match.one('old-books-moved-twice'));
  match.unmount();
  t.end();
});

test('309: the entries that differ, from the old journal', async (t) => {
  const plain = await section(oldBooksOf(OLD_BOOKS_PERIOD));
  t.ok(plain.text('old-books-give-journal').includes('the old journal'));
  t.notOk(plain.one('old-books-causes'));
  plain.unmount();
  const page = await section(oldBooksOf(OLD_BOOKS_CAUSES));
  t.notOk(page.one('old-books-give-journal'));
  t.notOk(
    page.text('old-books-result').includes('doesn’t know the cause'),
    'the entries are below'
  );
  t.deepEqual(
    cells(page.one('old-books-found')!),
    [
      [
        'PC-014, 2027-01-14 Still a draft in Pacioli Tiền thuê văn phòng tháng 1',
        '1111',
        '9,000,000 Cr',
        'not there',
      ],
      ['6422', '9,000,000 Dr', 'not there'],
      [
        'PC-016, 2027-01-16 Posted on 1121; the old journal has 1111 Văn phòng phẩm',
        '1111',
        '700,000 Cr',
        'not there',
      ],
      ['1121', 'not there', '700,000 Cr'],
      ['6422', '700,000 Dr', '700,000 Dr'],
      [
        'PINV-1003, 2027-01-20 Posted in Pacioli; not matched with any voucher of the old journal',
        '331',
        'not there',
        '550,000 Cr',
      ],
      ['6422', 'not there', '550,000 Dr'],
    ],
    'what each book has'
  );
  const rest = page.text('old-books-rest');
  t.ok(rest.includes('1111, Credit: the journal has 2,300,000 less.'), rest);
  t.notOk(rest.includes('331,'), 'explained in full');
  t.ok(rest.includes('the cause isn’t known'));
  t.ok(page.text('old-books-same-figures').includes('such as invoices: 4.'));
  t.notOk(page.one('old-books-not-this-file'), 'most are known');
  t.ok(page.text('old-books-skipped').includes('may be missing'));
  t.ok(page.text('old-books-skipped').includes('PC-015'));
  t.ok(page.text('old-books-journal-rows').includes('41'));
  t.ok(page.text('old-books-journal-file').includes('NKC 01-2027.csv'));
  page.unmount();

  const causes = OLD_BOOKS_CAUSES.causes!;
  const [draft, moved] = causes.found;
  const say = async (x: typeof draft) => {
    const p = await section(
      oldBooksOf({ ...OLD_BOOKS_CAUSES, causes: { ...causes, found: [x] } })
    );
    const words = p.text('old-books-found');
    p.unmount();
    return words;
  };
  const voucher = { ...draft.voucher!, no: '' };
  for (const [x, words] of [
    [{ ...draft, voucher }, 'Rows 27, 28, 2027-01-14'],
    [
      { ...draft, voucher: { ...voucher, state: 'cancelled' as const } },
      'Cancelled in Pacioli',
    ],
    [
      { ...draft, voucher: { ...voucher, state: 'gone' as const } },
      'draft was deleted',
    ],
    [
      { ...draft, voucher: { ...voucher, state: 'notImported' as const } },
      'Not matched with any posted entry in Pacioli',
    ],
    [
      {
        ...draft,
        voucher: { ...voucher, state: 'notImported' as const },
        nothingLikeIt: true,
      },
      'No entry or draft of this period in Pacioli has its number or amount',
    ],
    [
      {
        ...moved,
        kind: 'otherAmount' as const,
        lines: [
          {
            code: '1561',
            old: { debit: '0.00', credit: '22000000.00' },
            pacioli: { debit: '0.00', credit: '20000000.00' },
          },
        ],
      },
      'The amount differs. In Pacioli this is JV-1006',
    ],
    [
      {
        ...moved,
        kind: 'otherAmount' as const,
        lines: [
          {
            code: '1561',
            old: { debit: '0.00', credit: '22000000.00' },
            pacioli: { debit: '22000000.00', credit: '0.00' },
          },
        ],
      },
      'Posted with other amounts or sides',
    ],
    [
      {
        ...moved,
        kind: 'otherPeriod' as const,
        entry: { ...moved.entry!, date: '2027-02-02' },
      },
      'Posted on 2027-02-02 in Pacioli, outside',
    ],
    [{ ...moved, kind: 'otherAmount' as const }, 'with other amounts or sides'],
    [
      {
        ...moved,
        kind: 'fromOtherPeriod' as const,
        voucher: { ...moved.voucher!, date: '2026-12-30' },
      },
      'PC-016, 2027-01-16 In the old journal on 2026-12-30, outside',
    ],
    [
      {
        ...moved,
        kind: 'otherDay' as const,
        entry: { ...moved.entry!, date: '2027-01-18' },
      },
      'PC-016, 2027-01-16 Only the day differs: posted on 2027-01-18 in Pacioli',
    ],
    [
      { ...causes.found[2], inOldBalance: true },
      'not matched with any voucher of the old journal. The old trial balance seems to have it too',
    ],
    [{ ...draft, kind: 'sameChange' as const }, 'Pacioli already has it'],
    [
      { ...causes.found[2], kind: 'sameChange' as const },
      'old books already have it',
    ],
  ] as [typeof draft, string][]) {
    const said = await say(x);
    t.ok(said.includes(words), said);
  }
  const whole = await section(
    oldBooksOf({
      ...OLD_BOOKS_CAUSES,
      causes: {
        ...causes,
        found: [],
        accounts: [causes.accounts[1]],
        ofOtherDays: 0,
        recognised: 0,
        sameFigures: 0,
        unreadableRows: [],
        skippedNumbers: null,
      },
    })
  );
  t.ok(whole.text('old-books-causes').includes('nothing else'));
  t.notOk(whole.one('old-books-to-causes'), 'and nothing to go to');
  t.ok(whole.text('old-books-rest').includes('None.'));
  t.ok(whole.text('old-books-not-this-file').includes('not the same file'));
  t.notOk(
    whole.text('old-books-result').includes('that differ are below'),
    'none is below'
  );
  t.notOk(whole.one('old-books-found'));
  t.notOk(whole.one('old-books-same-figures'));
  t.notOk(whole.one('old-books-skipped'));
  t.notOk(whole.one('old-books-journal-rows'));
  whole.unmount();
  t.end();
});

test('309: an opening that differs already', async (t) => {
  const [first, ...others] = OLD_BOOKS_CAUSES.differences;
  const of = async (opening: typeof first.figures.opening) => {
    const page = await section(
      oldBooksOf({
        ...OLD_BOOKS_CAUSES,
        differences: [
          { ...first, figures: { ...first.figures, opening } },
          ...others.map((l) => ({
            ...l,
            figures: { ...l.figures, opening: null },
          })),
        ],
      })
    );
    const words = page.one('old-books-opens-apart')
      ? page.text('old-books-opens-apart')
      : '';
    page.unmount();
    return words;
  };
  t.equal(await of(null), '');
  const figure = first.figures.closing ?? first.figures.debit!;
  t.ok((await of(figure)).includes('Compare the earlier period first'));
  t.equal(
    await of({
      old: '5000.40',
      pacioli: '5000.00',
      difference: '-0.40',
      ofItRounding: '-0.40',
      unexplained: '0.00',
    }),
    '',
    'an import’s rounding has no cause to look for'
  );
  t.end();
});

test('309: long lists can be opened', async (t) => {
  const { causes } = OLD_BOOKS_CAUSES;
  const times = <T>(n: number, x: T, of: (i: number) => Partial<T>): T[] =>
    Array.from({ length: n }, (_, i) => ({ ...x, ...of(i) }));
  const page = await section(
    oldBooksOf({
      ...OLD_BOOKS_CAUSES,
      fileProblems: times(
        101,
        { kind: 'twice' as const, code: '1', rows: [1, 2] },
        (i) => ({ code: `7${i}` })
      ),
      differences: times(103, OLD_BOOKS_CAUSES.differences[0], (i) => ({
        code: `9${i}`,
      })),
      causes: {
        ...causes!,
        found: times(150, causes!.found[0], () => ({})),
        more: 40,
        accounts: times(102, causes!.accounts[0], (i) => ({ code: `8${i}` })),
      },
    })
  );
  const count = (id: string, tag: string) =>
    allNodes(page.one(id)!).filter((n) => n.tag === tag).length;
  for (const [button, id, tag, n, first] of [
    ['problems', 'old-books-problems', 'li', 101, 100],
    ['differences', 'old-books-differences', 'tbody', 103, 100],
    // Product/UX: what they don't explain comes after them.
    ['found', 'old-books-found', 'tbody', 150, 5],
    ['rests', 'old-books-rest', 'li', 102, 100],
  ] as [string, string, string, number, number][]) {
    const more = `old-books-more-${button}`;
    t.equal(count(id, tag), first, `${button}: the first ${first}`);
    t.ok(page.text(more).includes(String(n)), page.text(more));
    await click(page.one(more)!);
    t.equal(count(id, tag), n, 'and then all of them');
    await click(page.one(more)!);
    t.equal(count(id, tag), first, 'or the first again');
  }
  const left = page.text('old-books-not-kept');
  t.ok(left.includes('150 largest') && left.includes('40 more differ'), left);
  t.ok(
    left.includes('the old trial balance of a shorter period'),
    'and how to see those'
  );

  // From the opening words to them, past the accounts.
  const jump = page.one('old-books-to-causes')!;
  t.equal(flat(jump), 'Go to the entries that differ (190)');
  const did: string[] = [];
  const heading = {
    scrollIntoView: () => did.push('there'),
    focus: () => did.push('focus'),
    hasAttribute: () => false,
    setAttribute: (name: string, value: string) => did.push(name + value),
  };
  const had = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      querySelector: (at: string) =>
        at === '#old-books-causes-title' ? heading : null,
    },
  });
  try {
    await click(jump);
    await new Promise((r) => setTimeout(r, 5));
  } finally {
    if (had) Object.defineProperty(globalThis, 'document', had);
    else delete (globalThis as { document?: unknown }).document;
  }
  t.deepEqual(did, ['there', 'tabindex-1', 'focus'], 'and the focus with it');
  page.unmount();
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

/** One account whose old figure is whole, with both kinds of rounding. */
function samples() {
  const sides = (debit: string, credit: string) => ({ debit, credit });
  const figure = (unexplained: string) => ({
    old: '2000001.00',
    pacioli: '2000000.00',
    difference: '-1.00',
    ofItRounding: '-0.80',
    ofOldRounding: '-0.20',
    unexplained,
  });
  const line = {
    code: '6422',
    name: '6422 - Chi phí',
    figures: {
      opening: null,
      debit: figure('0.00'),
      credit: null,
      closing: null,
    },
    sameOnBothSides: null,
    agreesWithin: null,
    comparedWith: [],
  };
  const rounded = {
    code: '6422',
    explained: sides('0.00', '0.00'),
    rest: sides('-0.20', '0.00'),
    ofOldRounding: sides('-0.20', '0.00'),
  };
  const causes = {
    ...OLD_BOOKS_CAUSES.causes!,
    found: [],
    skippedNumbers: null,
    accounts: [rounded],
  };
  return { sides, figure, line, rounded, causes };
}
const roundedInBoth = (): OldBooksComparison => {
  const { line, causes } = samples();
  return {
    ...OLD_BOOKS_CAUSES,
    outcome: 'MATCHES_APART_FROM_ROUNDING',
    differences: [],
    rounded: [line],
    roundedBefore: { compareFrom: '2027-01-01' },
    causes,
  };
};

test('309: in each language, with all it needs', async (t) => {
  const other = { ...OLD_BOOKS_DIFFERS, changedSince: ['other' as const] };
  for (const { code } of LANGUAGES) {
    const page = await section(
      oldBooksOf(OLD_BOOKS_DIFFERS, OLD_BOOKS_ROUNDED, other),
      { lang: code }
    );
    const month = await section(
      oldBooksOf({ ...OLD_BOOKS_PERIOD, balancesAgree: true }),
      { lang: code }
    );
    const rounded = await section(oldBooksOf(roundedInBoth()), { lang: code });
    for (const p of [page, month, rounded]) {
      const text = flat(p.root);
      t.notOk(/oldBooks\.|\{\w+\}/.test(text), `${code}: no key, no gap`);
      p.unmount();
    }
  }
  t.end();
});

test('309: whose rounding it is, and what is left', async (t) => {
  const { sides, figure, line, rounded, causes } = samples();
  const page = await section(oldBooksOf(roundedInBoth()));
  t.ok(
    page.text('old-books-result').includes('that of the old software, or both')
  );
  t.deepEqual(all(page, 'old-books-part').map(flat), [
    'Rounded by the import: −0.8',
    'Rounded by the old software: −0.2',
  ]);
  t.ok(
    page.text('old-books-notes').includes('To check, compare from '),
    'the way on'
  );
  const rest = page.text('old-books-rest');
  t.ok(rest.includes('Only rounding. The old trial balance'), rest);
  t.ok(rest.includes('6422, Debit: the journal has 0.2 less.'), rest);
  t.notOk(rest.includes('Export both again'), 'it would give the same');
  page.unmount();

  const mixed = await section(
    oldBooksOf({
      ...OLD_BOOKS_CAUSES,
      differences: [
        { ...line, figures: { ...line.figures, debit: figure('-500.00') } },
      ],
      rounded: [],
      causes: {
        ...causes,
        accounts: [
          rounded,
          {
            code: '1111',
            explained: sides('0.00', '0.00'),
            rest: sides('0.00', '7.00'),
          },
        ],
      },
    })
  );
  t.ok(
    mixed.text('old-books-differences').includes('The rest: −500'),
    'the rest beside them'
  );
  const both = mixed.text('old-books-rest');
  t.ok(both.includes('Only rounding') && both.includes('Export both again'));
  mixed.unmount();

  const { ofOldRounding: _, ...first } = figure('-0.20');
  const plain = await section(
    oldBooksOf({
      ...OLD_BOOKS_PERIOD,
      differences: [{ ...line, figures: { ...line.figures, debit: first } }],
    })
  );
  t.ok(
    plain.text('old-books-differences').includes('Rounded by the import: −0.8'),
    'the import’s part is named without a journal too'
  );
  plain.unmount();
});

test('close', (t) => {
  t.ok(forgetCompiled() > 0);
  takeBack(t, before, shared);
});
