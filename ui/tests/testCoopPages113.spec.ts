import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import { COOP } from '../gallery/sample/cooperative';
import { allNodes, mountPage, settle, textOf } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  accountParts,
  charterForm,
  charterIssues,
  charterOk,
  charterWrite,
  coopCheckName,
  coopCheckWords,
  coopStatusOf,
  arrangeCoopChecks,
  coopBadge,
  filterMembers,
  MEMBERS_FILTER_FROM,
  CHANGES_SHOWN,
  UNMARKED_SHOWN,
  isCoopCheck,
  isCooperative,
  latestMemberDay,
  memberChangeWords,
  memberKindKey,
  memberTransactionKey,
  percentShown,
} from '../src/lib/cooperative';
import type { CoopCheck } from '../src/lib/cooperative';
import { sourceKey } from '../src/lib/assets';
import { documentView } from '../src/lib/view';
import type { CooperativeSettings, CoopCharterView } from '../src/lib/api';

/**
 * task k113 (issue 113 C7 part 1), on synthetic data only: a cooperative's
 * owner pages, their pure parts.
 * 1. The checks stored with an approval request put into en, vi and pl
 *    from their figures; an unknown one left to the server's words.
 * 2. The charter form: prefilled from the rules in force, checked before
 *    sending, written in the server's form.
 * 3. The members: kinds, each member's latest change, the change lines.
 * 4. The invoice's mark on the approval page; the "Came from" values; the
 *    purchases ratio only for a purchasing cooperative.
 * 5. Every new key in every language, with the same {placeholders}.
 */

const tr =
  (lang: Lang) => (key: string, params?: Record<string, string | number>) =>
    translate(lang, key, params);
const num = (v: unknown) => String(v);
const shown = {
  amt: (v: string) => `₫ ${v}`,
  day: (iso: string) => iso,
  pct: (p: string) => percentShown(p, num),
  whole: (n: number) => `${n}%`,
};

test('1. checks: put into words from their figures, in each language', (t) => {
  const above: CoopCheck = {
    check: 'memberCap',
    status: 'listed',
    words: 'server words',
    source: 'Law on Cooperatives 2023, Art. 74.1',
    details: { party: 'A', named: 1, percent: '34.52%', limitPercent: 30 },
  };
  t.equal(
    coopCheckWords(above, tr('en'), shown),
    'A would hold 34.52% of the capital contributed, above the 30% one member may hold in a cooperative. The charter capital also counts capital committed and not yet paid, which Pacioli doesn’t know: check the share against it before approving.'
  );
  t.equal(
    coopCheckWords(above, tr('vi'), shown),
    'A sẽ nắm 34.52% vốn đã góp, vượt mức 30% một thành viên được góp trong hợp tác xã. Vốn điều lệ còn gồm cả vốn đã cam kết nhưng chưa góp, phần mà Pacioli không biết: hãy đối chiếu tỷ lệ này trước khi phê duyệt.'
  );
  t.ok(
    /w związku spółdzielni/.test(
      coopCheckWords(
        { ...above, details: { ...above.details, limitPercent: 40 } },
        tr('pl'),
        shown
      )!
    ),
    'a union: 40%, the union’s words'
  );
  t.equal(
    coopCheckWords({ ...above, status: 'clear' }, tr('en'), shown),
    'A would hold 34.52% of the capital contributed. One member may hold at most 30%.',
    'within: no ending'
  );
  t.equal(coopCheckName(above, tr('en')), 'Share of capital: A');
  t.equal(coopStatusOf(above), 'listed');
  t.equal(
    coopStatusOf({ ...above, status: 'odd' }),
    null,
    'unknown status: no badge'
  );

  const art90 = (receivable: string, payable: string): CoopCheck => ({
    check: 'art90',
    status: 'listed',
    words: '',
    details: { party: 'B', date: '2026-03-01', receivable, payable },
  });
  t.equal(
    coopCheckWords(art90('500000.00', '0.00'), tr('en'), shown),
    'Approve it only once the member has met their financial obligations to the cooperative. On 2026-03-01, B still owes the cooperative ₫ 500000.00 in unpaid invoices and other open items. Pacioli sees only those accounts, so ask your accountant about any other obligation, such as a loan.',
    'owes: said'
  );
  t.ok(
    /hợp tác xã còn nợ B ₫ 20000.00/.test(
      coopCheckWords(art90('0.00', '20000.00'), tr('vi'), shown)!
    ),
    'owed: only that side'
  );
  t.ok(
    /nothing is open between B and the cooperative/.test(
      coopCheckWords(art90('0.00', '0.00'), tr('en'), shown)!
    ),
    'nothing open'
  );

  const disposal: CoopCheck = {
    check: 'indivisibleDisposal',
    status: 'listed',
    words: '',
    details: {
      asset: 'TS-1',
      proceedsAccount: '1121 - Tiền',
      proceedsInFund: false,
    },
  };
  t.ok(
    coopCheckWords(disposal, tr('en'), shown)!.endsWith(
      'The proceeds go to the indivisible fund (Art. 84). This draft puts them in 1121 - Tiền, not in the fund.'
    )
  );
  t.ok(
    coopCheckWords(
      {
        ...disposal,
        details: { asset: 'TS-1', proceedsAccount: null, proceedsInFund: null },
      },
      tr('en'),
      shown
    )!.endsWith('(Art. 84).'),
    'a write-off: no proceeds sentence'
  );
  t.equal(coopCheckName(disposal, tr('vi')), 'Tài sản không chia TS-1');
  t.ok(
    /^Từ A sang B: chỉ phê duyệt nếu điều lệ/.test(
      coopCheckWords(
        {
          check: 'transferRule',
          status: 'listed',
          words: '',
          details: { from: 'A', to: 'B' },
        },
        tr('vi'),
        shown
      )!
    )
  );
  t.ok(
    /^Członkowie z inwestycją zagraniczną mogą mieć razem najwyżej 30%/.test(
      coopCheckWords(
        {
          check: 'foreignCap',
          status: 'notChecked',
          words: '',
          details: { limitPercent: 30 },
        },
        tr('pl'),
        shown
      )!
    )
  );
  t.equal(
    coopCheckWords({ ...above, details: {} }, tr('en'), shown),
    null,
    'a shape it doesn’t know: the server’s words'
  );
  t.equal(
    coopCheckWords(
      { check: 'newOne', status: 'listed', words: 'x' },
      tr('en'),
      shown
    ),
    null
  );
  t.ok(isCoopCheck(above) && isCoopCheck(disposal), 'cooperative checks');
  t.notOk(
    isCoopCheck({ check: 'wages', status: 'clear', words: '' }),
    '#101’s checks stay with DistributionChecks'
  );
  t.equal(
    percentShown('33.33%', (v) => String(v).replace('.', ',')),
    '33,33%'
  );
  t.end();
});

const rules: CoopCharterView = {
  effectiveFrom: '2026-01-01',
  kind: 'cooperative',
  kindLabel: 'Cooperative',
  funds: [
    {
      name: 'Quỹ đầu tư phát triển',
      fromMembersPercent: '20%',
      fromOthersPercent: '12.5%',
      indivisible: true,
      account: '418-01 - Quỹ',
    },
  ],
  useSharePercent: '60%',
  externalBasis: 'capital',
  externalBasisLabel: 'by capital',
  useMeasure: 'purchases',
  useMeasureLabel: 'Purchases from members',
  useMeasureItemGroup: null,
  useMeasureAccount: null,
  minInternalPercent: null,
  decidedBy: 'Chủ nhiệm (synthetic)',
};

test('2. the charter form', (t) => {
  const f = charterForm(rules, '2026-07-01');
  t.deepEqual(
    [
      f.date,
      f.kind,
      f.useShare,
      f.minInternal,
      f.funds[0].fromOthers,
      f.funds[0].indivisible,
    ],
    ['2026-07-01', 'cooperative', '60', '', '12.5', true],
    'prefilled from the rules in force'
  );
  t.ok(charterOk(charterIssues(f)), 'as it stands: fine');
  t.deepEqual(
    charterWrite({ ...f, minInternal: '50,5' }),
    {
      date: '2026-07-01',
      kind: 'cooperative',
      funds: [
        {
          name: 'Quỹ đầu tư phát triển',
          fromMembersPercent: '20',
          fromOthersPercent: '12.5',
          indivisible: true,
        },
      ],
      useSharePercent: '60',
      externalBasis: 'capital',
      useMeasure: 'purchases',
      minInternalPercent: '50.5',
    },
    'the server’s form; a comma read as the decimal point'
  );
  t.equal(charterWrite(f).minInternalPercent, null, 'empty: none');
  const bad = charterIssues({
    ...f,
    date: '',
    funds: [
      { name: 'Quỹ', fromMembers: '101', fromOthers: '5', indivisible: false },
      { name: ' quỹ ', fromMembers: '5', fromOthers: 'x', indivisible: false },
      { name: '', fromMembers: '5', fromOthers: '5', indivisible: false },
    ],
    useShare: '',
    minInternal: '1.234',
  });
  t.deepEqual(
    [
      bad.date,
      bad.funds.map((x) => [x.name, x.members, x.others]),
      bad.useShare,
      bad.minInternal,
    ],
    [
      true,
      [
        [null, true, false],
        ['twice', false, true],
        ['missing', false, false],
      ],
      true,
      true,
    ],
    'each issue where it is'
  );
  t.notOk(charterOk(bad));
  const first = charterForm(null, '');
  t.deepEqual(
    [first.funds.length, first.funds[0].indivisible, first.useShare],
    [1, true, ''],
    'no rules yet: one indivisible fund to name'
  );
  t.end();
});

test('2b. an account as its code and its name (Product/UX k113 v2 S4)', (t) => {
  t.deepEqual(accountParts('418-01 - Quỹ đầu tư phát triển'), {
    code: '418-01',
    name: 'Quỹ đầu tư phát triển',
  });
  t.deepEqual(accountParts('Quỹ khác'), { code: '', name: 'Quỹ khác' });
  t.deepEqual(accountParts(null), { code: '', name: '' });
  t.end();
});

test('3. the members', (t) => {
  const c = {
    members: {
      changes: [
        {
          change: 'c3',
          party: 'A',
          kind: 'left',
          effectiveFrom: '2026-06-30',
          decidedBy: 'x',
          withdrawable: true,
        },
        {
          change: 'c2',
          party: 'B',
          kind: 'associate-capital',
          effectiveFrom: '2026-02-01',
          decidedBy: 'x',
          withdrawable: true,
        },
        {
          change: 'c1',
          party: 'A',
          kind: 'official',
          effectiveFrom: '2026-01-01',
          decidedBy: 'x',
          withdrawable: false,
        },
      ],
    },
  } as unknown as CooperativeSettings;
  t.equal(latestMemberDay(c.members, 'A'), '2026-06-30');
  t.equal(latestMemberDay(c.members, 'C'), null);
  t.deepEqual(
    c.members.changes.map((x) => memberChangeWords(x, tr('vi'), (d) => d)),
    [
      'A: ra khỏi hợp tác xã ngày 2026-06-30',
      'B: Thành viên liên kết góp vốn từ 2026-02-01',
      'A: Thành viên chính thức từ 2026-01-01',
    ]
  );
  t.equal(memberKindKey('associate'), 'coop.memberKind.associate');
  t.equal(memberKindKey('odd'), null);
  t.ok(isCooperative({ organizationType: 'cooperative' } as never));
  t.notOk(isCooperative({ organizationType: 'tt133' } as never));
  t.end();
});

test('4. the invoice’s mark, the sources, the purchases ratio', (t) => {
  const v = documentView(
    {
      schemaName: 'SalesInvoice',
      party: 'A',
      date: '2026-02-10',
      memberTransaction: 'internal',
    } as never,
    'VND'
  );
  t.deepEqual(
    v.fields.find(([k]) => k === 'field.memberTransaction'),
    ['field.memberTransaction', 'internal'],
    'the approval page shows the mark'
  );
  t.equal(
    translate('vi', memberTransactionKey('internal')!),
    'thành viên (nội bộ)'
  );
  t.equal(memberTransactionKey(''), null);
  t.equal(sourceKey('state-land'), 'coop.source.stateLand');
  t.equal(sourceKey(null), null);
  t.equal(sourceKey('unknown'), null);
  t.deepEqual(
    [UNMARKED_SHOWN, CHANGES_SHOWN, MEMBERS_FILTER_FROM],
    [20, 12, 21],
    'Product/UX: 20 unmarked, 12 changes, a filter over 20 members'
  );
  t.end();
});

test('6. Product/UX Q6: the checks’ badges, their order, the fold', (t) => {
  const ck = (check: string, status: string, party = ''): CoopCheck => ({
    check,
    status,
    words: '',
    details: { party },
  });
  t.deepEqual(
    [
      coopBadge(ck('memberCap', 'listed')),
      coopBadge(ck('art90', 'listed')),
      coopBadge(ck('foreignCap', 'notChecked')),
      coopBadge(ck('associatesCap', 'clear')),
      coopBadge(ck('art90', 'clear')),
      coopBadge(ck('memberCap', 'odd')),
    ],
    ['above', 'listed', 'notChecked', 'within', 'clear', null],
    'a cap above is Above; another listed check, Check this; a cap within, Within'
  );
  const few = arrangeCoopChecks([
    ck('memberCap', 'clear', 'W1'),
    ck('foreignCap', 'notChecked'),
    ck('art90', 'listed', 'R'),
    ck('memberCap', 'listed', 'A'),
    ck('newOne', 'listed'),
  ]);
  t.deepEqual(
    few.shown.map((c) => `${c.check}:${c.status}`),
    [
      'memberCap:listed',
      'art90:listed',
      'newOne:listed',
      'foreignCap:notChecked',
      'memberCap:clear',
    ],
    'Above first; then Check this in the server’s order (an unknown one too); Not checked; Within last (Product/UX k113 v2 S4)'
  );
  t.deepEqual(few.folded, [], 'one within line: nothing folded');
  const many = arrangeCoopChecks([
    ...['W1', 'W2', 'W3', 'W4'].map((p) => ck('memberCap', 'clear', p)),
    ck('art90', 'listed', 'R'),
  ]);
  t.deepEqual(
    [many.shown.map((c) => c.check), many.folded.map((c) => c.details?.party)],
    [['art90'], ['W1', 'W2', 'W3', 'W4']],
    'four within lines: folded, in order'
  );
  t.equal(
    arrangeCoopChecks(
      ['W1', 'W2', 'W3'].map((p) => ck('memberCap', 'clear', p))
    ).folded.length,
    0,
    'three: not folded'
  );
  t.end();
});

test('7. Product/UX S2-1: finding a member, marks and case aside', (t) => {
  const list = [
    { party: 'Nguyễn Văn An' },
    { party: 'Đặng Thị Bình' },
    { party: 'Trần Văn Cường' },
  ];
  t.deepEqual(
    filterMembers(list, 'nguyen').map((m) => m.party),
    ['Nguyễn Văn An']
  );
  t.deepEqual(
    filterMembers(list, 'dang').map((m) => m.party),
    ['Đặng Thị Bình'],
    'đ found by d'
  );
  t.deepEqual(
    filterMembers(list, ' VĂN ').map((m) => m.party),
    ['Nguyễn Văn An', 'Trần Văn Cường']
  );
  t.deepEqual(
    filterMembers(list, 'đặng').map((m) => m.party),
    ['Đặng Thị Bình'],
    'a small đ typed too'
  );
  t.equal(filterMembers(list, '').length, 3, 'nothing typed: all');
  t.deepEqual(filterMembers(list, 'zz'), []);
  t.end();
});

test('5. every new key in every language, the same placeholders', (t) => {
  const en = LANGUAGES.find((l) => l.code === 'en')!.messages as Record<
    string,
    string
  >;
  const keys = Object.keys(en).filter(
    (k) =>
      k.startsWith('coop.') ||
      k.startsWith('mb.') ||
      k.startsWith('assets.book.') ||
      [
        'assets.indivisible',
        'assets.cameFrom',
        'field.memberTransaction',
        'nav.memberBusiness',
        'setup.coopNote',
      ].includes(k)
  );
  t.ok(keys.length > 150, `${keys.length} keys`);
  const ph = (s: string) =>
    [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const l of LANGUAGES) {
    const m = l.messages as Record<string, string>;
    const wrong = keys.filter(
      (k) => typeof m[k] !== 'string' || ph(m[k]).join() !== ph(en[k]).join()
    );
    t.deepEqual(wrong, [], `${l.code}: all there`);
    if (l.code !== 'en')
      t.ok(
        keys.filter((k) => m[k] === en[k]).length <= 2,
        `${l.code}: translated`
      );
  }
  t.ok(
    keys.every((k) => !/\.(other|one|few|many|zero|two)$/.test(k)),
    'no key ends like a plural category'
  );
  t.equal(translate('en', 'orgType.cooperative'), 'Cooperative (preview)');
  t.end();
});

/* ---- the pages, mounted (API mocked, synthetic data) ---- */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const components = path.resolve(__dirname, '../src/components');
const TOKEN = 'synthetic-owner-key';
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
function signIn(lang: Lang, owner = true) {
  const s = ses();
  if (owner) s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  else s.signIn(TOKEN, 'Sample Viewer', 'viewer', null, 'viewer');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample-coop',
      name: 'HTX Mẫu (synthetic)',
      currency: 'VND',
      timeZone: 'Asia/Ho_Chi_Minh',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'HTX Mẫu (synthetic)',
      currency: 'VND',
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: 'cooperative',
    },
  });
}
const handleError = (e: unknown) =>
  e instanceof Error ? e.message : String(e);
let reads: Record<string, unknown>[] = [];
function viewMocks(answer: (name: string) => unknown) {
  reads = [];
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': {
      api: {
        view: async (_t: string, name: string, q: Any = {}) => {
          reads.push({ name, ...q });
          const out = answer(name);
          if (out instanceof Error) throw out;
          return out;
        },
      },
      token: () => TOKEN,
      handleError,
    },
  };
}
const member = (i: number) => ({
  ...COOP.members.members[i % 2],
  party: `Thành viên mẫu ${String(i + 1).padStart(2, '0')}`,
});
const REGISTER = {
  ...COOP.members,
  asOf: COOP.asOf,
  currency: 'VND',
  accounts: COOP.accounts,
  notes: COOP.notes,
};
const MANY = {
  ...REGISTER,
  members: Array.from({ length: 24 }, (_, i) => member(i)),
  changes: Array.from({ length: 15 }, (_, i) => ({
    ...COOP.members.changes[2],
    change: `AA-${100 + i}`,
    party: member(i).party,
  })),
};

test('8b. the foot when a member who left still holds capital: the rows, what they hold, capital contributed; no capital shows "—" (Product/UX k113 v2 S3-1, S4)', async (t) => {
  signIn('en');
  const held = {
    ...REGISTER,
    members: [
      { ...COOP.members.members[0] },
      { ...COOP.members.members[1], capital: '0.00', capitalPercent: '0%' },
    ],
    left: [{ ...COOP.members.left[0], capital: '20000000.00' }],
  };
  const page = await mountPage(path.join(pages, 'CoopMembers.vue'), {
    route: '/members',
    mocks: viewMocks(() => ({ coopMembers: held })),
  });
  try {
    t.deepEqual(
      [
        textOf(page.one('coop-members-rows-total')!).trim(),
        textOf(page.one('coop-members-left-total')!).trim(),
        textOf(page.one('coop-members-total')!).trim(),
      ],
      ['30,000,000', '20,000,000', '50,000,000'],
      '30,000,000 in the rows + 20,000,000 held by members who left'
    );
    t.ok(
      /Still held by members who left:\s*20,000,000/.test(
        textOf(page.one('coop-members-left-total-narrow')!)
      ),
      'the narrow cards say it too'
    );
    const rows = page.byTest('coop-member-row').map((r) => textOf(r));
    t.ok(rows[1].includes('—') && !rows[1].includes('0%'), rows[1]);
  } finally {
    page.unmount();
  }
});

test('8c. a register that adds up: one foot line', async (t) => {
  signIn('en');
  const page = await mountPage(path.join(pages, 'CoopMembers.vue'), {
    route: '/members',
    mocks: viewMocks(() => ({ coopMembers: REGISTER })),
  });
  try {
    t.equal(page.byTest('coop-members-rows-total').length, 0);
    t.equal(page.byTest('coop-members-left-total').length, 0);
    t.equal(textOf(page.one('coop-members-total')!).trim(), '50,000,000');
  } finally {
    page.unmount();
  }
});

test('8. the Members page: the owner’s register, the foot, Show all, the form under its row', async (t) => {
  signIn('en');
  const page = await mountPage(path.join(pages, 'CoopMembers.vue'), {
    route: '/members',
    mocks: viewMocks(() => ({ coopMembers: MANY })),
  });
  try {
    t.deepEqual(reads, [{ name: 'coop-members' }], 'one read, the register');
    t.equal(page.byTest('coop-member-row').length, 24);
    t.equal(page.byTest('coop-members-filter').length, 1, '24: the filter');
    const foot = textOf(
      page.one('coop-members-table')!.children.find((c) => c.tag === 'tfoot')!
    );
    t.ok(
      /^The members above\s*600,000,000\s*Capital contributed on 2026-07-01\s*50,000,000/.test(
        foot
      ),
      `the foot adds up its rows, then capital contributed (Product/UX k113 v2 S3-1): ${foot}`
    );
    t.equal(page.byTest('coop-members-change').length, 12, 'the latest 12');
    const more = page.one('coop-members-show-all')!;
    t.deepEqual(
      [more.props['aria-expanded'], textOf(more).trim()],
      [false, 'Show all changes (15)']
    );
    await page.click('coop-members-show-all');
    t.equal(page.byTest('coop-members-change').length, 15, 'then all');
    t.equal(page.one('coop-members-show-all')!.props['aria-expanded'], true);
    t.equal(page.byTest('coop-members-charter-link').length, 1, 'the charter');
    t.equal(
      page.one('coop-member-change')!.props['aria-label'],
      'Change Thành viên mẫu 01’s kind',
      'the button says whose'
    );
    await page.click('coop-member-change');
    t.equal(page.byTest('coop-member-form').length, 1, 'one form at a time');
    const form = page.one('coop-member-form')!;
    t.equal(form.props['data-action'], 'change');
    const trs = allNodes(page.one('coop-members-table')!).filter(
      (n) => n.tag === 'tr'
    );
    const at = trs.findIndex(
      (n) => n.props['data-party'] === 'Thành viên mẫu 01'
    );
    t.ok(
      at > 0 && allNodes(trs[at + 1]).includes(form),
      'right under the member’s row'
    );
    await page.click('coop-member-cancel');
    t.equal(page.byTest('coop-member-form').length, 0, 'Cancel closes it');
    await page.click('coop-members-admit');
    t.equal(
      page.one('coop-member-form')!.props['data-action'],
      'admit',
      'Admit opens above the table'
    );
    t.ok(page.before('coop-member-form', 'coop-members-table'));
  } finally {
    page.unmount();
  }
  t.end();
});

test('8b. the Members page: a viewer reads the facts only; two members, no filter; not a cooperative in words', async (t) => {
  signIn('vi', false);
  const page = await mountPage(path.join(pages, 'CoopMembers.vue'), {
    route: '/members',
    mocks: viewMocks(() => ({ coopMembers: REGISTER })),
  });
  try {
    t.deepEqual(
      [
        page.byTest('coop-member-row').length,
        page.byTest('coop-members-filter').length,
        page.byTest('coop-members-admit').length,
        page.byTest('coop-member-change').length,
        page.byTest('coop-members-withdraw').length,
        page.byTest('coop-members-charter-link').length,
        page.byTest('coop-member-left').length,
      ],
      [2, 0, 0, 0, 0, 0, 1],
      'rows and who left; no buttons, no charter link'
    );
    t.ok(
      textOf(page.one('coop-members')!).includes(
        translate('vi', 'coop.members.viewerWhat')
      ),
      'the viewer’s line'
    );
  } finally {
    page.unmount();
  }
  signIn('en');
  const err = new ApiError(
    422,
    'BUSINESS_RULE_VIOLATION',
    'Only for a cooperative.',
    { reason: 'NOT_A_COOPERATIVE' }
  );
  const not = await mountPage(path.join(pages, 'CoopMembers.vue'), {
    route: '/members',
    mocks: viewMocks(() => err),
  });
  try {
    t.equal(
      not.text('coop-members-not-coop'),
      translate('en', 'coop.members.notCoop')
    );
  } finally {
    not.unmount();
  }
  t.end();
});

const MB = (n: number, over: Record<string, unknown> = {}) => ({
  memberBusiness: {
    from: '2026-01-01',
    to: '2026-12-31',
    revenue: {
      internal: '40000000.00',
      external: '10000000.00',
      unmarked: '2000000.00',
      total: '50000000.00',
    },
    costs: {
      internal: '30000000.00',
      external: '5000000.00',
      unmarked: '0.00',
      total: '35000000.00',
    },
    ratioSide: 'revenue',
    internalRatio: 8000,
    minInternalRatio: 5000,
    below: false,
    unmarkedInvoices: Array.from({ length: n }, (_, i) => ({
      schemaName: 'SalesInvoice',
      name: `SINV-${1000 + i}`,
      party: `Khách mẫu ${i + 1} (synthetic)`,
      date: '2026-03-05',
      netTotal: '1500000.00',
    })),
    words: [],
    currency: 'VND',
    note: '',
    ...over,
  },
});

test('8d. admitting a name that isn’t a party yet: said at Member, in the page’s language, nothing saved; each Withdraw says whose (Product/UX k113 v2 S2-1, S3-2)', async (t) => {
  for (const lang of ['vi', 'pl'] as Lang[]) {
    signIn(lang);
    const sent: unknown[] = [];
    const mocks = viewMocks(() => ({ coopMembers: MANY }));
    (mocks['lib/useApi'].api as Any).setApprovalSettings = async (
      _t: string,
      body: unknown
    ) => {
      sent.push(body);
      throw new ApiError(
        404,
        'NOT_FOUND',
        'cooperativeMember.party: "Người Mới (synthetic)" is not a party in this company. Nothing was saved.',
        { field: 'cooperativeMember.party' }
      );
    };
    const page = await mountPage(path.join(pages, 'CoopMembers.vue'), {
      route: '/members',
      mocks,
    });
    try {
      const names = page
        .byTest('coop-members-withdraw')
        .map((b) => String(b.props['aria-label']));
      t.ok(
        names.length > 1 &&
          new Set(names).size === names.length &&
          names.every((n) => /Thành viên mẫu \d\d/.test(n)),
        `${lang}: each Withdraw names its member and day: ${names[0]}`
      );
      t.equal(
        textOf(page.one('coop-members-withdraw')!).trim(),
        translate(lang, 'coop.members.withdraw')
      );
      await page.click('coop-members-admit');
      t.ok(
        textOf(page.one('coop-member-form')!).includes(
          translate(lang, 'coop.members.partyHelp')
        ),
        `${lang}: where names come from, before Save`
      );
      const box = page.one('coop-member-party')!;
      for (const key of ['onInput', 'onUpdate:modelValue']) {
        const h = box.props[key];
        for (const f of Array.isArray(h) ? h : [h])
          if (typeof f === 'function')
            (f as (x: unknown) => unknown)(
              key === 'onInput'
                ? { target: { value: 'Người Mới (synthetic)' } }
                : 'Người Mới (synthetic)'
            );
      }
      const reason = page.where('id', 'coop-member-reason')[0];
      for (const key of ['onInput', 'onUpdate:modelValue']) {
        const h = reason?.props[key];
        for (const f of Array.isArray(h) ? h : [h])
          if (typeof f === 'function')
            (f as (x: unknown) => unknown)(
              key === 'onInput'
                ? { target: { value: 'synthetic' } }
                : 'synthetic'
            );
      }
      await settle();
      await (
        page.one('coop-member-form')!.props.onSubmit as (e: unknown) => unknown
      )({ preventDefault() {} });
      await settle();
      t.equal(sent.length, 1, `${lang}: sent once`);
      t.equal(
        page.text('coop-member-party-error').trim(),
        translate(lang, 'coop.members.partyUnknown', {
          party: 'Người Mới (synthetic)',
        }),
        `${lang}: at Member, in the page’s words, no code`
      );
      t.equal(page.one('coop-member-party')!.props['aria-invalid'], true);
      t.equal(page.byTest('coop-member-error').length, 0, 'not at the top');
      t.notOk(
        textOf(page.one('coop-member-form')!).includes('NOT_FOUND'),
        'no code shown'
      );
    } finally {
      page.unmount();
    }
  }
  signIn('en');
  t.end();
});

test('9. Business with members: one ratio, the table turned, 20 unmarked then all', async (t) => {
  signIn('en');
  const page = await mountPage(path.join(pages, 'MemberBusiness.vue'), {
    route: '/member-business',
    mocks: viewMocks(() => MB(25)),
  });
  try {
    // Task ck1 (Refs #152): the fiscal year (Jan–Dec here) that holds the
    // page's own today (lib/format today(), the company's zone), not a
    // fixed 2026. Loaded here, as ses() loads the session: after the
    // browser globals are set up, never at the spec's load.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const format =
      require('../src/lib/format') as typeof import('../src/lib/format');
    const y = format.today().slice(0, 4);
    t.deepEqual(
      reads,
      [{ name: 'member-business', from: `${y}-01-01`, to: `${y}-12-31` }],
      'the financial year by default'
    );
    const table = page.one('member-business-table')!;
    t.deepEqual(
      page.where('data-row', 'internal').length +
        page.where('data-row', 'external').length +
        page.where('data-row', 'unmarked').length +
        page.where('data-row', 'total').length,
      4,
      'four rows'
    );
    const head = allNodes(table).filter(
      (n) => n.tag === 'th' && n.props.scope === 'col'
    );
    t.deepEqual(
      head.map((n) => textOf(n).trim()),
      ['Invoices', 'Sales (revenue)', 'Purchases (costs)'],
      'two money columns'
    );
    t.equal(
      page.text('member-business-ratio-value'),
      '80% of revenue was with members'
    );
    t.equal(page.byTest('member-business-cost-ratio').length, 0, 'one ratio');
    t.equal(page.byTest('member-business-unmarked-link').length, 20);
    t.equal(
      textOf(page.byTest('member-business-unmarked-line')[0])
        .replace(/\s+/g, ' ')
        .trim(),
      'SINV-1000 · Khách mẫu 1 (synthetic) · 2026-03-05 · 1,500,000',
      'number · party · date · amount before tax (Product/UX k113 v2 S3-3)'
    );
    t.equal(
      page.text('member-business-unmarked-act'),
      translate('en', 'mb.unmarkedAct'),
      'who acts, and what a posted invoice can’t do'
    );
    await page.click('member-business-unmarked-all');
    t.equal(page.byTest('member-business-unmarked-link').length, 25);
    t.equal(page.byTest('member-business-unmarked-all').length, 0);
  } finally {
    page.unmount();
  }
  t.end();
});

test('9b. task d113: a purchasing cooperative’s ratio is of its costs, in each language', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signIn(lang);
    for (const [over, key, test_] of [
      [
        { ratioSide: 'costs', internalRatio: 8571 },
        'mb.ratioCosts',
        'member-business-ratio-value',
      ],
      [
        { ratioSide: 'costs', internalRatio: null },
        'mb.noCosts',
        'member-business-no-revenue',
      ],
      [
        { ratioSide: 'revenue', internalRatio: null },
        'mb.noRevenue',
        'member-business-no-revenue',
      ],
    ] as const) {
      const page = await mountPage(path.join(pages, 'MemberBusiness.vue'), {
        route: '/member-business',
        mocks: viewMocks(() => MB(0, over)),
      });
      try {
        const text = page.text(test_);
        const want = translate(lang, key, {
          percent: lang === 'en' ? '85.71%' : '85,71%',
        });
        t.equal(text, want, `${lang}: ${key}`);
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('9b. (issue 265) invoices marked with members, counted with others: says whose and why', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signIn(lang);
    for (const parties of [['An (synthetic)', 'Bình (synthetic)'], []]) {
      const page = await mountPage(path.join(pages, 'MemberBusiness.vue'), {
        route: '/member-business',
        mocks: viewMocks(() => MB(0, { notMembers: parties })),
      });
      try {
        t.deepEqual(
          page
            .byTest('member-business-not-members')
            .map((n) => textOf(n).trim()),
          parties.length
            ? [
                translate(lang, 'mb.notMembers', {
                  parties: parties.join(', '),
                }),
              ]
            : [],
          `${lang}: ${parties.length} parties`
        );
      } finally {
        page.unmount();
      }
    }
  }
  signIn('en');
  t.end();
});

test('10. the checks: Above first, Within last, four within folded; the charter card’s members line', async (t) => {
  signIn('en');
  const ck = (check: string, status: string, party: string) => ({
    check,
    status,
    words: 'The tool’s words.',
    details: { party, named: 1, percent: '20%', limitPercent: 30 },
  });
  const block = await mountPage(path.join(components, 'CoopChecks.vue'), {
    props: {
      checks: [
        ...['A', 'B', 'C', 'D'].map((p) => ck('memberCap', 'clear', p)),
        ck('memberCap', 'listed', 'E'),
        ck('foreignCap', 'notChecked', ''),
      ],
      currency: 'VND',
    },
  });
  try {
    t.deepEqual(
      block.byTest('coop-check-status').map((b) => b.props['data-badge']),
      ['above', 'notChecked'],
      'Above, Not checked; the four within folded'
    );
    const fold = block.one('coop-checks-fold')!;
    t.deepEqual(
      [fold.props['aria-expanded'], textOf(fold).trim()],
      [false, 'Within the limits: 4']
    );
    await block.click('coop-checks-fold');
    t.deepEqual(
      block.byTest('coop-check-status').map((b) => b.props['data-badge']),
      ['above', 'notChecked', 'within', 'within', 'within', 'within']
    );
  } finally {
    block.unmount();
  }
  const card = await mountPage(path.join(components, 'CoopCharterCard.vue'), {
    props: { cooperative: COOP, owner: true },
  });
  try {
    const link = card.one('coop-charter-members-link')!;
    t.equal(link.props.href, '/members', 'to the Members page');
    t.ok(/^Members: 2 · capital contributed: /.test(textOf(link).trim()));
    t.equal(card.byTest('coop-members').length, 0, 'no register in Settings');
  } finally {
    card.unmount();
  }
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
