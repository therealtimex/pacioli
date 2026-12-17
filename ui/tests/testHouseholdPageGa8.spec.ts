/**
 * Task ga8 piece 3 (G3, issue 169; Product/UX ga8 ask 4): the Household
 * page on the Report template, on synthetic samples only (ui/gallery/
 * sample; shared rule 9), the server mocked:
 * - the title in PageHeader, back to Reports; the period bar, then the
 *   preview (an attention Notice), both outside StateBlock;
 * - a failed read: StateBlock's error in words, without the code, with
 *   Try again; the bar and the preview stay;
 * - NOT_HOUSEHOLD (4a): StateBlock's empty state with the sentence, no
 *   Try again;
 * - a failed quarter or return change (4b): said at that card, in place
 *   of its figures, with Try again; the rest of the page stays; Try again
 *   reads once more and, loaded, puts focus back on the quarter select;
 * - an empty book in its period (Q3): the sentence in the table's place,
 *   the heading and the PDF kept.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { HOUSEHOLD_S2A } from '../gallery/sample/household';
import {
  TAX_CARD_CROSSING,
  TAX_CARD_UNDER,
} from '../gallery/sample/householdTax';
import {
  RETURNS_CROSSING,
  RETURNS_NEXT,
} from '../gallery/sample/householdReturns';
import type { HouseholdView } from '../src/lib/household';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/Household.vue');
const OWNER_TOKEN = 'synthetic-owner-key';

let shared: typeof import('../src/lib/session') | null = null;
function ses() {
  if (!shared) {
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
  }
  return shared;
}
function asOwner(lang: Lang = 'en') {
  const s = ses();
  s.signIn(OWNER_TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample-hkd',
      name: 'Tạp Hóa Mẫu (sample)',
      currency: 'VND',
    },
    companyView: {
      companyName: 'Tạp Hóa Mẫu',
      currency: 'VND',
      country: 'Vietnam',
      organizationType: 'household',
    },
  });
}
const en = () =>
  LANGUAGES.find((l) => l.code === 'en')!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

let reads: Record<string, unknown>[] = [];
function mocks(answer: (q: Record<string, unknown>) => unknown) {
  const api = {
    view: async (_token: string, _name: string, query: Any = {}) => {
      reads.push(query);
      const out = answer(query);
      if (out instanceof Error) throw out;
      return out;
    },
    bookPdf: async () => ({ bytes: new Uint8Array(), fileName: 'x.pdf' }),
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
  };
}
const ROUTE = '/household?from=2026-10-01&to=2026-12-31';
const view = (q: Record<string, unknown>): { household: HouseholdView } => ({
  household: {
    ...HOUSEHOLD_S2A,
    taxCard: q.quarter === '2026-Q2' ? TAX_CARD_UNDER : TAX_CARD_CROSSING,
    returns: q.return === '2026-Q3' ? RETURNS_CROSSING : RETURNS_NEXT,
  },
});
const failure = () =>
  new ApiError(503, 'UNAVAILABLE', 'The books are busy (synthetic).');
async function drain() {
  for (let i = 0; i < 10; i++) await settle(2);
}
const stateOf = (root: TestNode) =>
  allNodes(root)
    .filter((n) => n.props.class === 'ui-state')
    .map((n) => String(n.props['data-state']));
function choose(n: TestNode | undefined, value: string) {
  const h = n?.props.onChange;
  if (typeof h !== 'function') throw new Error('no change handler');
  (h as (e: unknown) => void)({ target: { value } });
}

test('task ga8 piece 3: the Report template: PageHeader, the period bar, the preview, then StateBlock', async (t) => {
  asOwner();
  reads = [];
  const page = await mountPage(PAGE, { route: ROUTE, mocks: mocks(view) });
  try {
    await drain();
    const h1s = allNodes(page.root).filter((n) => n.tag === 'h1');
    t.deepEqual(
      h1s.map((n) => flat(n)),
      [en()['household.title']],
      'one h1: PageHeader’s title'
    );
    const back = allNodes(page.root).find(
      (n) => n.props['data-test'] === 'page-back'
    );
    // Task vn12 piece 7: the page is in the menu itself, no longer in Reports.
    t.equal(back, undefined, 'no link back: its section opens on it');
    t.ok(
      page.before('period', 'household-preview') &&
        page.before('household-preview', 'household-state'),
      'the period bar, the preview, then the read'
    );
    t.equal(
      page.one('household-preview')?.props['data-level'],
      'attention',
      'the preview: an attention Notice'
    );
    t.deepEqual(stateOf(page.root), ['ready'], 'ready');
    t.ok(page.one('household-sheet'), 'the books inside');
  } finally {
    page.unmount();
  }
  t.end();
});

test('task ga8 piece 3: a failed read: StateBlock’s error in words, no code, Try again reads once more; the bar and the preview stay', async (t) => {
  asOwner();
  reads = [];
  let fail = true;
  const page = await mountPage(PAGE, {
    route: ROUTE,
    mocks: mocks((q) => (fail ? failure() : view(q))),
  });
  try {
    await drain();
    t.deepEqual(stateOf(page.root), ['error'], 'failed');
    const block = page.one('household-state')!;
    t.ok(
      flat(block).includes('The books are busy (synthetic).') &&
        !flat(block).includes('UNAVAILABLE'),
      'what failed, in words, without the code'
    );
    t.ok(page.one('state-retry'), 'Try again');
    t.ok(
      page.one('period') && page.one('household-preview'),
      'the bar and the preview stay'
    );
    t.notOk(page.one('household-sheet'), 'no books');
    fail = false;
    await page.click('state-retry');
    await drain();
    t.equal(reads.length, 2, 'Try again: read once more');
    t.deepEqual(stateOf(page.root), ['ready'], 'loaded');
  } finally {
    page.unmount();
  }
  t.end();
});

test('task ga8 piece 3 (Product/UX ga8 ask 4, 4a): a period before the company was a household: the empty state with the sentence, no Try again', async (t) => {
  asOwner();
  reads = [];
  const page = await mountPage(PAGE, {
    route: ROUTE,
    mocks: mocks(
      () =>
        new ApiError(
          422,
          'BUSINESS_RULE_VIOLATION',
          'Not a household (synthetic).',
          {
            reason: 'NOT_HOUSEHOLD',
            organizationType: 'tt133',
            asOf: '2026-09-30',
          }
        )
    ),
  });
  try {
    await drain();
    t.deepEqual(stateOf(page.root), ['empty'], 'empty, not failed');
    t.equal(
      flat(page.one('household-not-household')),
      en()
        ['household.notHouseholdOn'].replace('{date}', '2026-09-30')
        .replace('{type}', en()['orgType.tt133']),
      'the sentence, in words'
    );
    t.notOk(page.one('state-retry'), 'no Try again');
    t.ok(page.one('period'), 'the way out: the period bar');
  } finally {
    page.unmount();
  }
  t.end();
});

test('task ga8 piece 3 (Product/UX ga8 ask 4, 4b): a failed quarter change is said at the tax card, in place of its figures; Try again loads it and focus goes back to the select', async (t) => {
  asOwner();
  reads = [];
  let failQuarter = true;
  const page = await mountPage(PAGE, {
    route: ROUTE,
    mocks: mocks((q) =>
      q.quarter === '2026-Q2' && failQuarter ? failure() : view(q)
    ),
  });
  const g = globalThis as Any;
  const doc = g.document;
  try {
    await drain();
    t.notOk(page.one('household-card-failed'), 'nothing failed yet');
    choose(page.one('household-tax-quarter')!, '2026-Q2');
    await drain();
    t.deepEqual(stateOf(page.root), ['ready'], 'the page stays');
    const tax = page.one('household-tax-card')!;
    const failed = allNodes(tax).find(
      (n) => n.props['data-test'] === 'household-card-failed'
    );
    t.ok(
      failed &&
        flat(failed).includes('The books are busy (synthetic).') &&
        !flat(failed).includes('UNAVAILABLE'),
      'the error at the tax card, in words'
    );
    t.notOk(
      allNodes(tax).some((n) =>
        ['household-tax-table', 'household-tax-summary'].includes(
          String(n.props['data-test'])
        )
      ),
      'in place of its figures'
    );
    t.equal(
      flat(page.one('household-tax-heading')),
      en()['householdTax.title'].replace('{quarter}', 'Q2 2026'),
      'the heading says the quarter asked for'
    );
    t.equal(
      page.one('household-tax-quarter')?.props.value ??
        page.one('household-tax-quarter')?.props.modelValue,
      '2026-Q2',
      'and so does the select'
    );
    t.ok(page.one('household-returns-card'), 'the rest of the page stays');
    t.notOk(page.one('state-retry'), 'no page-level Try again');
    t.equal(
      page.byTest('household-card-failed').length,
      1,
      'only the card the owner changed'
    );

    // Try again: loaded, focus back on the quarter select (while focus
    // was on nothing, as the retry button went).
    const focused: string[] = [];
    g.document = {
      ...doc,
      activeElement: null,
      querySelector: (sel: string) =>
        sel === '#household-tax-quarter'
          ? {
              tagName: 'SELECT',
              focus: () => focused.push(sel),
              setAttribute: () => {},
              hasAttribute: () => true,
            }
          : null,
    };
    failQuarter = false;
    await page.click('household-card-retry');
    await drain();
    await new Promise((r) => setTimeout(r, 5));
    t.deepEqual(
      reads.map((r) => r.quarter ?? null),
      [null, '2026-Q2', '2026-Q2'],
      'Try again reads the quarter once more'
    );
    t.notOk(page.one('household-card-failed'), 'loaded: the error goes');
    t.equal(
      page.one('household-tax-card')?.props['data-quarter'],
      '2026-Q2',
      'the card on the quarter'
    );
    t.deepEqual(focused, ['#household-tax-quarter'], 'focus on the select');

    // A period change clears it: a new read of the whole page.
    failQuarter = true;
    choose(page.one('household-tax-quarter')!, '2026-Q4');
    await drain();
    choose(page.one('household-tax-quarter')!, '2026-Q2');
    await drain();
    t.equal(
      page.byTest('household-card-failed').length,
      1,
      'Q2 failed again: said at the card'
    );
    failQuarter = false;
    await page.push('/household?from=2026-07-01&to=2026-09-30&quarter=2026-Q2');
    await drain();
    t.deepEqual(
      [page.byTest('household-card-failed').length, stateOf(page.root)],
      [0, ['ready']],
      'a period change (the quarter kept): read anew, no card error carried over'
    );
  } finally {
    g.document = doc;
    page.unmount();
  }
  t.end();
});

test('task ga8 piece 3 (4b): a failed return change is said at the returns card, in place of the opened return; the list stays, the return asked for marked', async (t) => {
  asOwner();
  reads = [];
  let failReturn = true;
  const page = await mountPage(PAGE, {
    route: ROUTE,
    mocks: mocks((q) =>
      q.return === '2026-Q3' && failReturn ? failure() : view(q)
    ),
  });
  const g = globalThis as Any;
  const doc = g.document;
  // Product/UX ga8 ask 5: where the page scrolls and puts focus.
  const scrolled: unknown[] = [];
  const focused: string[] = [];
  const ERROR =
    '[data-test="household-returns-card"] [data-test="household-card-failed"]';
  const HEADING = '[data-test="household-returns-opened-heading"]';
  g.document = {
    ...doc,
    activeElement: null,
    querySelector: (sel: string) =>
      sel === ERROR
        ? { scrollIntoView: (o: unknown) => scrolled.push(o) }
        : sel === HEADING
        ? {
            tagName: 'H3',
            focus: () => focused.push(sel),
            setAttribute: () => {},
            hasAttribute: () => true,
          }
        : null,
  };
  try {
    await drain();
    await page.push(`${ROUTE}&return=2026-Q3`);
    await drain();
    t.deepEqual(
      scrolled,
      [{ block: 'nearest' }],
      'S3-2: the error scrolled into view, the least needed (on a phone it can sit below the screen)'
    );
    t.deepEqual(focused, [], 'focus left on the link the owner tapped');
    const card = page.one('household-returns-card')!;
    const has = (id: string) =>
      allNodes(card).some((n) => n.props['data-test'] === id);
    t.ok(has('household-card-failed'), 'the error at the returns card');
    t.notOk(has('household-returns-opened'), 'in place of the opened return');
    t.ok(has('household-returns-list'), 'the list stays');
    const current = allNodes(card).filter(
      (n) =>
        n.props['data-test'] === 'household-returns-open' &&
        n.props['aria-current'] === 'true'
    );
    t.equal(current.length, 1, 'one return marked');
    t.ok(
      String(current[0]?.props.href ?? '').includes('return=2026-Q3'),
      'the one asked for'
    );
    t.notOk(
      allNodes(page.one('household-tax-card')!).some(
        (n) => n.props['data-test'] === 'household-card-failed'
      ),
      'not the tax card'
    );

    // S3-1: Try again loads the return; focus on its heading, not the page.
    failReturn = false;
    await page.click('household-card-retry');
    await drain();
    await new Promise((r) => setTimeout(r, 5));
    t.ok(page.one('household-returns-opened'), 'loaded: the return is back');
    t.deepEqual(
      focused,
      [HEADING],
      'S3-1: focus on the opened return’s heading'
    );
    t.equal(scrolled.length, 1, 'no scroll for a return that loaded');
  } finally {
    g.document = doc;
    page.unmount();
  }
  t.end();
});

test('task ga8 piece 3 (Product/UX ga8 ask 4, Q3): an empty book says so in the table’s place; its heading and PDF stay', async (t) => {
  asOwner();
  reads = [];
  const empty = (q: Record<string, unknown>) => {
    const v = view(q).household;
    return {
      household: {
        ...v,
        book: {
          ...v.book,
          sections: v.book.sections.map((s) => ({
            ...s,
            rows: s.rows.filter((r) => r.kind !== 'entry'),
          })),
        },
      },
    };
  };
  const page = await mountPage(PAGE, { route: ROUTE, mocks: mocks(empty) });
  try {
    await drain();
    t.notOk(page.one('household-book-table'), 'no empty table');
    t.notOk(page.one('household-book-frame'), 'nor its frame');
    t.equal(
      flat(page.one('household-book-empty')),
      en()['household.bookEmpty'],
      'the sentence'
    );
    t.ok(page.one('household-book-heading'), 'the heading stays');
    t.ok(page.one('household-pdf'), 'and Download the book (PDF)');
  } finally {
    page.unmount();
  }
  forgetCompiled();
  t.end();
});
