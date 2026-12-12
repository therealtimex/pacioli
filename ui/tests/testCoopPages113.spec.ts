import test from 'tape';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  charterForm,
  charterIssues,
  charterOk,
  charterWrite,
  coopCheckName,
  coopCheckWords,
  coopStatusOf,
  costRatio,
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
  t.equal(coopCheckName(above, tr('en')), 'A’s share of capital');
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
  t.equal(latestMemberDay(c, 'A'), '2026-06-30');
  t.equal(latestMemberDay(c, 'C'), null);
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
  const costs = { internal: '40000000.00', total: '50000000.00' };
  t.equal(costRatio(costs, 'purchases'), 8000, 'a purchasing cooperative');
  t.equal(costRatio(costs, 'sales'), null, 'measured by sales: none');
  t.equal(
    costRatio({ internal: '0', total: '0.00' }, 'purchases'),
    null,
    'no purchases'
  );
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
