import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as agentAccess from '../src/lib/agentAccess';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * Issue 120 SG9a part 2 (the approval page, display only), on synthetic
 * data, the API mocked: a Singapore sale whose SRCA-S lines come to
 * S$10,000 or less (the view's `customerAccountingNotOverThreshold`).
 * - ApprovalDetail shows an attention Notice in the review's documents
 *   card, beside the lines: the title, the fact with the value in the
 *   reader's number format with its currency, as the title writes the
 *   limit (Product/UX S4-2: S$8,000.00, 8.000,00 SGD, 8000,00 SGD), and for those who approve the owner's step;
 *   Approve stays.
 * - A viewer reads the title and the fact only.
 * - Without the mark, no Notice.
 * - The words in en, vi and pl, as the brief gives them.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const fill = (s: string, p: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (m, k: string) => (k in p ? p[k] : m));

const WORDS = {
  title: {
    en: 'Customer accounting at S$10,000 or less',
    vi: 'Bên mua kê khai với giá trị không quá 10.000 SGD',
    pl: 'Rozliczenie przez nabywcę przy kwocie do 10 000 SGD',
  },
  fact: {
    // Sweep 4b (the lead's L25): IRAS's §9.3.3 option in full, as the agent's words.
    en: 'The SRCA-S lines come to S${value} before GST. At this value customer accounting applies only when the supplier applies it to that customer regardless of value under IRAS’s option, with a written agreement jointly notified to the Comptroller and the yearly conditions met; otherwise these goods are standard-rated (SR).',
    vi: 'Các dòng SRCA-S có tổng {value} SGD trước GST. Với giá trị này, chỉ dùng cơ chế bên mua kê khai khi bên bán chọn áp dụng cho khách hàng đó bất kể giá trị theo phương án IRAS cho phép, có thỏa thuận bằng văn bản được hai bên cùng thông báo cho Comptroller of GST của IRAS và đáp ứng các điều kiện hằng năm; nếu không, hàng hóa này chịu thuế suất tiêu chuẩn (SR).',
    pl: 'Wiersze SRCA-S wynoszą {value} SGD przed GST. Przy tej kwocie rozliczenie przez nabywcę stosuje się tylko wtedy, gdy sprzedawca obejmuje nim tego klienta bez względu na wartość w ramach opcji IRAS, na podstawie pisemnej umowy, którą strony wspólnie zgłosiły Comptrollerowi GST w IRAS, i przy spełnieniu corocznych warunków; w przeciwnym razie te towary podlegają stawce podstawowej (SR).',
  },
  step: {
    en: 'If there’s no such agreement, ask your accountant before you approve.',
    vi: 'Nếu không có thỏa thuận như vậy, hãy hỏi kế toán trước khi phê duyệt.',
    // Sweep 5 (the 4b verifier's S4-5): "umowy", as factOption says.
    pl: 'Jeśli nie ma takiej umowy, zapytaj księgowego przed zatwierdzeniem.',
  },
};
/** 8000.00 in each language's number format. */
const VALUE = { en: '8,000.00', vi: '8.000,00', pl: '8000,00' };

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function useSession(lang: Lang, role: 'approver' | 'viewer') {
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
    role,
    name: role === 'viewer' ? 'Sample Viewer' : 'Sample Owner',
    cashier: null,
    lang,
    companyView: null,
    company: {
      id: 'sample-sg',
      name: 'Sample SG (synthetic)',
      currency: 'SGD',
      timeZone: 'Asia/Singapore',
    },
  });
  Object.assign(shared.session.decider, {
    kind: 'human',
    humanName: 'Sample Owner',
  });
  return shared;
}

/** A Singapore sale's approval, pending, its SRCA-S lines 8,000. */
function approval(o: Record<string, unknown> = {}): Any {
  return {
    id: 'APR-0901',
    kind: 'single',
    schemaName: 'SalesInvoice',
    name: 'SINV-0901',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    current: true,
    snapshotValid: true,
    contentHash: 'c'.repeat(64),
    currentContentHash: 'c'.repeat(64),
    documentStatus: 'Draft',
    requestedBy: 'sample-agent',
    requestReason: 'Phones for a sample retailer',
    requestedAt: '2026-12-01T02:00:00.000Z',
    draftedBy: null,
    selfApproved: false,
    decision: null,
    posted: null,
    lapsed: null,
    submitRefusals: [],
    imbalance: null,
    snapshot: {
      schemaName: 'SalesInvoice',
      name: 'SINV-0901',
      date: '2026-12-01',
      party: 'Sample Phone Retail Pte. Ltd.',
      currency: 'SGD',
      grandTotal: '8000.00',
      account: 'Debtors',
      items: [
        {
          item: 'Sample Phone (synthetic)',
          quantity: 10,
          rate: '800.00',
          amount: '8000.00',
          tax: 'SRCA-S',
        },
      ],
    },
    posting: null,
    postingChecked: false,
    postsDifferently: null,
    overview: {
      kind: 'invoice',
      documents: 1,
      postedCount: 0,
      byType: [],
      total: { amount: '8000.00', currency: 'SGD' },
      parties: { first: 'Sample Phone Retail Pte. Ltd.', more: 0 },
      dateRange: { from: '2026-12-01', to: '2026-12-01' },
    },
    customerAccountingNotOverThreshold: { value: '8000.00' },
    ...o,
  };
}

async function mount(row: Any, lang: Lang, role: 'approver' | 'viewer') {
  useSession(lang, role);
  const api = {
    getApproval: async () => ({ approval: row }),
    approvalSettings: async () => ({
      settings: {
        requireSecondApprover: false,
        purchaseOrderApprovalAbove: null,
      },
    }),
    view: async () => ({ rows: [], actions: [] }),
    decide: async () => ({ replayed: false }),
    waitingCount: async () => 0,
  };
  const page = await mountPage(path.join(pages, 'ApprovalDetail.vue'), {
    route: '/a/APR-0901',
    props: { id: 'APR-0901' },
    mocks: {
      'lib/useApi': {
        api,
        token: () => 'synthetic-token',
        handleError: (e: unknown) =>
          e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
      },
      'lib/build': { checkBuild: async () => false },
      'lib/download': { ...download },
      'lib/focusHeading': { ...focusHeading },
      'lib/agentAccess': { ...agentAccess },
    },
  });
  await settle(8);
  return page;
}

test('issue 120 SG9a part 2: the words in en, vi and pl, as the brief gives them', (t) => {
  for (const lang of LANGS)
    t.deepEqual(
      [
        words(lang)['review.caNotOverThreshold.title'],
        words(lang)['review.caNotOverThreshold.factOption'],
        words(lang)['review.caNotOverThreshold.step'],
      ],
      [WORDS.title[lang], WORDS.fact[lang], WORDS.step[lang]],
      `${lang}: title, fact, the owner's step`
    );
  t.end();
});

test('issue 120 SG9a part 2: the owner’s review: an attention Notice beside the lines, title, fact and step; Approve stays', async (t) => {
  for (const lang of LANGS) {
    const page = await mount(approval(), lang, 'approver');
    try {
      const notice = page.one('ca-not-over-threshold');
      t.deepEqual(
        [
          notice?.props['data-level'],
          flat(
            allNodes(notice!).find((n) =>
              String(n.props.class ?? '').includes('ui-notice-title')
            )
          ),
          page.text('ca-not-over-threshold-fact'),
          page.text('ca-not-over-threshold-step'),
        ],
        [
          'attention',
          WORDS.title[lang],
          fill(WORDS.fact[lang], { value: VALUE[lang] }),
          WORDS.step[lang],
        ],
        `${lang}: attention, the title, the fact with ${VALUE[lang]}, the step`
      );
      t.ok(
        allNodes(page.one('review-documents')!).includes(notice!) &&
          page.before('doc-number', 'ca-not-over-threshold'),
        `${lang}: in the documents card, after the document’s row, beside its lines`
      );
      t.equal(
        page.one('approve')?.props.disabled,
        false,
        `${lang}: Approve stays`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('issue 120 SG9a part 2: a viewer reads the title and the fact only; without the mark, no Notice', async (t) => {
  for (const lang of LANGS) {
    const viewer = await mount(approval(), lang, 'viewer');
    try {
      t.deepEqual(
        [
          !!viewer.one('ca-not-over-threshold'),
          viewer.text('ca-not-over-threshold-fact'),
          viewer.one('ca-not-over-threshold-step'),
        ],
        [true, fill(WORDS.fact[lang], { value: VALUE[lang] }), null],
        `${lang}: the viewer variant, no step`
      );
    } finally {
      viewer.unmount();
    }
  }
  const none = await mount(
    approval({ customerAccountingNotOverThreshold: undefined }),
    'en',
    'approver'
  );
  try {
    t.equal(none.one('ca-not-over-threshold'), null, 'no mark: no Notice');
  } finally {
    none.unmount();
  }
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
