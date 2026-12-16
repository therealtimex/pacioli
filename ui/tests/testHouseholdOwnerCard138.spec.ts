/**
 * issue 138 (task vn9 piece 2; Product/UX vn9 ask 1): the owner's money
 * card, on synthetic samples, the server mocked:
 * - on the page it sits just before the returns and names its year, not
 *   the period bar's (S2-1, S3-1);
 * - an answer is sent once, the row keeps its place with Undo, and focus
 *   goes to the next unanswered row, never its button (S3-2);
 * - the number unanswered, each place a correction can be (S3-3);
 * - sales in their own group with their own figure (S3-4);
 * - the description opens the entry, for a viewer too, who can't answer
 *   (S3-5);
 * - ten rows first (Q3); a failed save is said on its row (S4-3).
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import type { OwnerMoneyCard } from '../src/lib/householdOwner';
import { HOUSEHOLD_S2A } from '../gallery/sample/household';
import { TAX_CARD_CROSSING } from '../gallery/sample/householdTax';
import { RETURNS_NEXT, RETURNS_QTT } from '../gallery/sample/householdReturns';
import {
  asking,
  CASH_ROW,
  FAMILY_ROW,
  OWNER_ANSWERED,
  OWNER_ASKING,
  OWNER_MANY,
  OWNER_NONE,
  SALE_ROW,
  SCHOOL_ROW,
} from '../gallery/sample/householdOwner';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const PAGE = path.resolve(__dirname, '../src/pages/Household.vue');
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

let shared: typeof import('../src/lib/session') | null = null;
function signIn(as: 'owner' | 'approver' | 'viewer', lang: Lang = 'en') {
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
  shared.signIn(
    'synthetic-key',
    'Lan Mẫu',
    as === 'viewer' ? 'viewer' : 'approver',
    null,
    (as === 'owner' ? 'owner' : as) as Any
  );
  Object.assign(shared.session, {
    lang,
    company: { id: 'sample-hkd', name: 'Tạp Hóa Mẫu', currency: 'VND' },
  });
}

/** The page, the server holding `card`; each answer goes through `server`. */
async function open(
  first: OwnerMoneyCard,
  server: (body: Any) => OwnerMoneyCard | Error = () => first,
  returns: Any = RETURNS_NEXT
) {
  let card: OwnerMoneyCard = first;
  let readFails = false;
  const sent: Any[] = [];
  const focused: string[] = [];
  const page = await mountPage(PAGE, {
    route: '/household?from=2027-01-01&to=2027-12-31',
    mocks: {
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/focusHeading': {
        ...focusHeading,
        focusAfterIfStill: async (sel: string) => {
          focused.push(sel);
          return true;
        },
      },
      'lib/useApi': {
        api: {
          view: async () => {
            if (readFails)
              throw new ApiError(503, 'UNAVAILABLE', 'Busy (synthetic).');
            return {
              household: {
                ...HOUSEHOLD_S2A,
                taxCard: TAX_CARD_CROSSING,
                returns,
                ownerMoney: card,
              },
            };
          },
          householdOwnerAnswer: async (_t: string, body: Any) => {
            sent.push(body);
            const out = server(body);
            if (out instanceof Error) throw out;
            card = out;
            return { ownerAnswer: { changed: true } };
          },
        },
        token: () => 'synthetic-key',
        handleError: (e: unknown) =>
          e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
      },
    },
  });
  const drain = async () => {
    for (let i = 0; i < 10; i++) await settle(2);
  };
  await drain();
  const row = (name: string) =>
    allNodes(page.root).find(
      (n) =>
        n.props['data-test'] === 'household-owner-row' &&
        n.props['data-entry'] === name
    );
  const press = async (name: string, what: string, answer?: string) => {
    const b = allNodes(row(name)!).find(
      (n) =>
        n.tag === 'button' &&
        n.props['data-test'] === what &&
        (!answer || n.props['data-answer'] === answer)
    );
    if (!b) throw new Error(`no ${what} on ${name}`);
    (b.props.onClick as () => void)();
    await drain();
  };
  return {
    page,
    sent,
    focused,
    row,
    press,
    drain,
    failReads: (x: boolean) => {
      readFails = x;
    },
    rows: () =>
      page.byTest('household-owner-row').map((n) => n.props['data-entry']),
  };
}

const by = { by: 'Lan Mẫu', at: null };

test('issue 138: before the returns, in the returns’ year, whatever the period bar says', async (t) => {
  signIn('owner');
  const m = await open(OWNER_ASKING);
  t.ok(
    m.page.before('household-owner-card', 'household-returns-card'),
    'just before the returns'
  );
  t.ok(
    m.page.before('household-tax-card', 'household-owner-card'),
    'after the tax card'
  );
  t.equal(
    flat(m.page.one('household-owner-heading')),
    'The owner’s money in 2026',
    'the bar is on 2027: the card names 2026'
  );
  const groups = m.page.byTest('household-owner-group');
  t.deepEqual(
    groups.map((g) => g.props['data-side']),
    ['costs', 'revenue'],
    'costs and sales apart'
  );
  const lines = m.page.byTest('household-owner-effect').map(flat);
  t.ok(
    /for 2026 is/.test(lines[0]) && /If all 3 are/.test(lines[0]),
    'the costs’ line: the year and the number'
  );
  t.ok(/If this one is/.test(lines[1]), 'the sale’s own line');
  t.equal(
    flat(m.page.one('household-owner-unanswered')),
    'To answer: 4',
    'four to answer'
  );
  m.page.unmount();
  t.end();
});

test('issue 138: an answer is sent once, the row stays with Undo, focus goes to the next row', async (t) => {
  signIn('owner');
  const business = asking(
    [CASH_ROW, FAMILY_ROW],
    [SALE_ROW],
    [{ ...SCHOOL_ROW, side: 'costs', answer: { answer: 'business', ...by } }]
  );
  const m = await open(OWNER_ASKING, (b) =>
    b.answer === 'undone' ? OWNER_ASKING : business
  );
  const before = m.rows();
  await m.press('JV-1002', 'household-owner-answer', 'business');
  t.deepEqual(
    m.sent.map((b) => [b.schemaName, b.name, b.answer, b.approverId]),
    [['JournalEntry', 'JV-1002', 'business', 'Lan Mẫu']],
    'one answer, for that entry'
  );
  t.deepEqual(m.rows(), before, 'every row keeps its place');
  t.ok(
    /business’s \(Lan Mẫu\)/.test(flat(m.row('JV-1002'))),
    'with its answer'
  );
  t.equal(
    m.focused[m.focused.length - 1],
    '#household-owner-costs-JournalEntry_JV-1003',
    'focus: the next row itself'
  );
  t.equal(
    m.row('JV-1003')?.props.id,
    'household-owner-costs-JournalEntry_JV-1003'
  );
  t.equal(m.row('JV-1003')?.props.tabindex, '-1', 'which can take it');
  t.ok(
    /If all 2 are/.test(flat(m.page.byTest('household-owner-effect')[0])),
    'the tax line counts the two left'
  );
  t.equal(
    m.page.byTest('household-owner-answered').length,
    0,
    'not in Answered during this visit'
  );
  t.ok(
    /Answer saved/.test(flat(m.page.one('household-owner-status'))),
    'and announced'
  );
  await m.press('JV-1002', 'household-owner-undo');
  t.equal(m.sent[1].answer, 'undone', 'Undo takes it back');
  t.deepEqual(m.rows(), before, 'still in place');
  m.page.unmount();

  const again = await open(business);
  t.deepEqual(
    [
      again.rows(),
      again.page
        .byTest('household-owner-answered-row')
        .map((n) => n.props['data-entry']),
    ],
    [['JV-1001', 'JV-1003', 'JV-1004'], ['JV-1002']],
    'opened again: under Answered'
  );
  again.page.unmount();
  t.end();
});

test('issue 138: one entry asked about as a cost and as a sale: two rows, one answer', async (t) => {
  signIn('owner');
  const m = await open(asking([CASH_ROW, SCHOOL_ROW], [CASH_ROW]), () =>
    asking(
      [{ ...CASH_ROW, answer: { answer: 'owner', ...by } }, SCHOOL_ROW],
      [{ ...CASH_ROW, answer: { answer: 'owner', ...by } }]
    )
  );
  const ids = m.page.byTest('household-owner-row').map((n) => n.props.id);
  t.equal(new Set(ids).size, 3, 'each row its own id');
  const sale = m.page.byTest('household-owner-row')[2];
  const mine = allNodes(sale).find(
    (n) => n.tag === 'button' && n.props['data-answer'] === 'owner'
  );
  (mine!.props.onClick as () => void)();
  await m.drain();
  t.equal(m.sent.length, 1, 'answered once');
  t.equal(m.sent[0].approverKind, 'human', 'by a person');
  t.equal(
    m.focused[m.focused.length - 1],
    '#household-owner-costs-JournalEntry_JV-1002',
    'focus: the one still unanswered, not the same entry’s other row'
  );
  m.page.unmount();
  t.end();
});

test('issue 138: the last answer: no mark, focus on the question', async (t) => {
  signIn('owner');
  const m = await open(asking([CASH_ROW]), () =>
    asking([{ ...CASH_ROW, answer: { answer: 'owner', ...by } }])
  );
  await m.press('JV-1001', 'household-owner-answer', 'owner');
  t.equal(m.page.byTest('household-owner-unanswered').length, 0, 'no mark');
  t.equal(m.focused[m.focused.length - 1], '#household-owner-ask');
  t.ok(
    /until the agent corrects it/.test(flat(m.row('JV-1001'))),
    'the row says what happens next'
  );
  m.page.unmount();
  t.end();
});

test('issue 138: where a correction stands: with its request, and no Undo under it', async (t) => {
  signIn('owner');
  const m = await open(OWNER_ANSWERED);
  const undo = (name: string) =>
    allNodes(m.row(name)!).some(
      (n) => n.props['data-test'] === 'household-owner-undo'
    );
  t.deepEqual(
    ['JV-1001', 'JV-1002', 'JV-1005'].map(undo),
    [true, false, false],
    'Undo only while the agent hasn’t asked'
  );
  t.ok(/waiting for approval/.test(flat(m.row('JV-1002'))));
  t.ok(/correction is approved/.test(flat(m.row('JV-1005'))));
  m.page.unmount();
  t.end();
});

test('issue 138: a failed save: on its row, both buttons kept; a failed reread: said, Try again', async (t) => {
  signIn('owner');
  const m = await open(
    OWNER_ASKING,
    () => new ApiError(503, 'UNAVAILABLE', 'Busy (synthetic).')
  );
  await m.press('JV-1001', 'household-owner-answer', 'owner');
  t.ok(
    /wasn’t saved. Busy \(synthetic\)/.test(flat(m.row('JV-1001'))) &&
      !/UNAVAILABLE/.test(flat(m.row('JV-1001'))),
    'said on the row, in words'
  );
  t.equal(
    allNodes(m.row('JV-1001')!).filter(
      (n) =>
        n.tag === 'button' && n.props['data-test'] === 'household-owner-answer'
    ).length,
    2,
    'both buttons still there'
  );
  t.equal(m.page.byTest('household-owner-row-error').length, 1, 'on it alone');
  t.equal(
    m.focused[m.focused.length - 1],
    '#household-owner-costs-JournalEntry_JV-1001 button[data-answer="owner"]',
    'focus: back on the button pressed'
  );
  m.page.unmount();

  const r = await open(OWNER_ASKING);
  r.failReads(true);
  await r.press('JV-1001', 'household-owner-answer', 'owner');
  t.equal(r.page.byTest('household-card-failed').length, 1, 'said once');
  t.ok(
    /It’s saved, but .*Try again/.test(flat(r.row('JV-1001'))),
    'on the row just answered, with Try again'
  );
  t.ok(
    /Answered: the owner’s money \(Lan Mẫu\)/.test(flat(r.row('JV-1001'))) &&
      !allNodes(r.row('JV-1001')!).some(
        (n) => n.props['data-test'] === 'household-owner-answer'
      ),
    'which shows its answer, and isn’t asked again'
  );
  t.equal(
    flat(r.page.one('household-owner-unanswered')),
    'To answer: 3',
    'one less to answer'
  );
  t.equal(
    r.page.byTest('household-owner-effect').length,
    0,
    'no figure that may be old'
  );
  r.failReads(false);
  await r.page.click('household-card-retry');
  await r.drain();
  t.equal(r.page.byTest('household-card-failed').length, 0, 'read again');
  r.page.unmount();
  t.end();
});

test('issue 138: ten rows first, then all', async (t) => {
  signIn('owner');
  const m = await open(OWNER_MANY);
  t.equal(m.rows().length, 10, 'ten');
  t.equal(flat(m.page.one('household-owner-all')), 'Show all (12)');
  await m.page.click('household-owner-all');
  await m.drain();
  t.equal(m.rows().length, 12, 'all twelve');
  t.equal(
    m.focused[m.focused.length - 1],
    `#household-owner-costs-JournalEntry_${String(m.rows()[10])}`,
    'focus: the eleventh row'
  );
  m.page.unmount();
  t.end();
});

test('issue 138: the card opens with a failed reread already showing', async (t) => {
  signIn('owner');
  const page = await mountPage(
    path.resolve(__dirname, '../src/components/HouseholdOwnerCard.vue'),
    {
      route: '/household',
      props: { card: OWNER_ASKING, canAnswer: true, failed: 'Busy.' },
    }
  );
  await settle(2);
  t.equal(page.byTest('household-owner-row').length, 4, 'every row');
  t.equal(page.byTest('household-card-failed').length, 1, 'the error, once');
  page.unmount();
  t.end();
});

test('issue 138: Undo under Answered: the row is back in the list, with focus', async (t) => {
  signIn('owner');
  const was = { ...SCHOOL_ROW, answer: { answer: 'business' as const, ...by } };
  const eleven = OWNER_MANY.toCheck.costs.documents;
  const m = await open(asking(eleven, [], [{ ...was, side: 'costs' }]), () =>
    asking([SCHOOL_ROW, ...eleven])
  );
  const undo = allNodes(m.page.one('household-owner-answered')!).find(
    (n) => n.tag === 'button' && n.props['data-test'] === 'household-owner-undo'
  );
  m.failReads(true);
  (undo!.props.onClick as () => void)();
  await m.drain();
  t.equal(m.page.byTest('household-owner-answered').length, 0, 'not there');
  t.ok(m.row('JV-1002'), 'in the list, even past the tenth row and unread');
  t.equal(
    m.focused[m.focused.length - 1],
    '#household-owner-costs-JournalEntry_JV-1002',
    'focus on it'
  );
  m.failReads(false);
  await m.page.click('household-card-retry');
  await m.drain();
  t.ok(m.row('JV-1002'), 'and after the page is read again');
  t.equal(m.page.byTest('household-card-failed').length, 0);
  m.page.unmount();
  t.end();
});

test('issue 138: the settlement’s note: first and attention while one is unanswered, then a note', async (t) => {
  signIn('owner');
  const note = {
    key: 'ownerToCheck',
    words: { en: 'Entries to check.', vi: 'Cần kiểm tra.', pl: 'Sprawdź.' },
  };
  const returns = {
    ...RETURNS_QTT,
    settlement: {
      ...RETURNS_QTT.settlement!,
      notes: [...RETURNS_QTT.settlement!.notes, note],
    },
  };
  for (const [card, level] of [
    [OWNER_ASKING, 'attention'],
    [OWNER_ANSWERED, 'note'],
  ] as const) {
    const m = await open(card, undefined, returns);
    const all = m.page.byTest('household-returns-note');
    const mine = all.filter((n) => n.props['data-key'] === 'ownerToCheck');
    t.equal(mine.length, 1, `${level}: once`);
    t.equal(mine[0].props['data-level'], level, level);
    t.equal(all[0] === mine[0], level === 'attention', 'first only then');
    const order = allNodes(m.page.root);
    const table = order.find(
      (n) => n.props['data-test'] === 'household-returns-qtt'
    )!;
    t.equal(
      order.indexOf(mine[0]) < order.indexOf(table),
      level === 'attention',
      'above the figures only then'
    );
    t.equal(
      m.page.byTest('household-returns-owner-money').length >= 1,
      true,
      'with its link'
    );
    m.page.unmount();
  }
  t.end();
});

for (const lang of LANGS)
  test(`issue 138 (${lang}): who reads it: the owner, a named approver, a viewer`, async (t) => {
    const T = (k: string, p?: Any) => translate(lang, k, p);
    const buttons = (m: Awaited<ReturnType<typeof open>>) =>
      m.page.byTest('household-owner-answer').filter((n) => n.tag === 'button');
    signIn('owner', lang);
    let m = await open(OWNER_ASKING);
    t.equal(flat(buttons(m)[0]), T('ownerMoney.mine'), 'the owner: mine');
    t.ok(
      String(buttons(m)[0].props['aria-label']).includes('Chủ hộ rút tiền'),
      'the button’s name says which entry'
    );
    t.deepEqual(
      [...new Set(buttons(m).map((n) => n.props['data-variant']))].length,
      1,
      'both buttons alike'
    );
    m.page.unmount();

    signIn('approver', lang);
    m = await open(OWNER_ASKING);
    t.equal(
      flat(buttons(m)[0]),
      T('ownerMoney.owners'),
      'a named approver: the owner’s'
    );
    m.page.unmount();

    signIn('viewer', lang);
    m = await open(OWNER_ASKING);
    t.equal(buttons(m).length, 0, 'a viewer: no buttons');
    t.equal(m.rows().length, 4, 'but every question');
    t.ok(
      m.page.byTest('household-owner-entry').length >= 4,
      'each opens its entry'
    );
    m.page.unmount();

    m = await open(OWNER_NONE);
    t.equal(
      flat(m.page.one('household-owner-none')),
      T('ownerMoney.none', { year: 2026 }),
      'nothing recorded: said'
    );
    t.notOk(m.page.one('household-owner-ask'), 'and nothing asked');
    m.page.unmount();
    t.end();
  });

test('issue 138: cleanup', (t) => {
  forgetCompiled();
  t.end();
});
