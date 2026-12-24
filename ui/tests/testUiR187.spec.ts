import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as agentAccess from '../src/lib/agentAccess';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { refusalText } from '../src/lib/ownDraft';
import {
  vatSideOwnerWords,
  vatSideRefusalWords,
  vatSideSentence,
} from '../src/lib/vatSide';
import { approvalApproveBlockers, approvalRow } from '../src/lib/view';
import type { Approval } from '../src/lib/view';
import { wrongSideOf } from '../../models/baseModels/Tax/wrongSide';
import { mountPage, settle } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * ui r187 (core2 r183's page part; Product/UX words-core2-r183 and
 * words-vatws), on synthetic data only, with the API mocked: an older
 * Vietnamese draft on the other side's VAT template.
 * 1. The words, from line, template and side, in en/vi/pl; en as the
 *    core's sentence (pinned); KCT/KKKNT name no account; the way out for a
 *    waiting request and for one approved before core2 r183.
 * 2. Approve withheld while pending (blockers), not once approved; the list
 *    row flagged "Wrong VAT template".
 * 3. Approving refused (VAT_TEMPLATE_WRONG_SIDE): the same words, never the
 *    server's English; another refusal as before.
 * 4. The approval's page: the words in an alert, Approve off, no
 *    "Approving posts …"; approved: the approved way out.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const T = (lang: Lang) => (k: string, p?: Any) => translate(lang, k, p);
const MARK = { line: 2, tax: 'VAT-10-IN', takes: 'VAT-10-OUT' };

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
    name: 'Lan Sample',
    cashier: null,
    lang,
    companyView: null,
    company: {
      id: 'sample',
      name: 'Sample Trading (sample)',
      currency: 'VND',
      timeZone: 'Asia/Ho_Chi_Minh',
    },
  });
  Object.assign(shared.session.decider, {
    kind: 'human',
    humanName: 'Lan Sample',
  });
  return shared;
}

/** A sales invoice's approval, pending, with line 2 on VAT-10-IN. */
function approval(o: Record<string, unknown> = {}): Any {
  return {
    id: 'APR-0701',
    kind: 'single',
    schemaName: 'SalesInvoice',
    name: 'SINV-0701',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    current: true,
    snapshotValid: true,
    contentHash: 'e'.repeat(64),
    currentContentHash: 'e'.repeat(64),
    documentStatus: 'Draft',
    requestedBy: 'sample-agent',
    requestReason: 'Coffee for a sample customer',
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
      name: 'SINV-0701',
      date: '2026-12-01',
      party: 'Sample Café',
      currency: 'VND',
      grandTotal: '2160000',
      account: '131',
      items: [
        {
          item: 'Coffee (sample)',
          quantity: 1,
          rate: '1000000',
          amount: '1000000',
          tax: 'VAT-10-OUT',
        },
        {
          item: 'Tea (sample)',
          quantity: 1,
          rate: '1000000',
          amount: '1000000',
          tax: 'VAT-10-IN',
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
      total: { amount: '2160000', currency: 'VND' },
      parties: { first: 'Sample Café', more: 0 },
      dateRange: { from: '2026-12-01', to: '2026-12-01' },
    },
    vatWrongSide: {
      ...MARK,
      sentence: 'server English (never shown)',
      ownerSentence: 'server English (never shown)',
    },
    ...o,
  };
}

async function mount(row: () => Any, lang: Lang) {
  useSession(lang);
  const decided: Any[] = [];
  const api = {
    getApproval: async () => ({ approval: row() }),
    approvalSettings: async () => ({
      settings: {
        requireSecondApprover: false,
        purchaseOrderApprovalAbove: null,
      },
    }),
    view: async () => ({ rows: [], actions: [] }),
    decide: async (_tk: string, _id: string, body: Any) => {
      decided.push(body);
      return { replayed: false };
    },
    waitingCount: async () => 0,
  };
  const page = await mountPage(path.join(pages, 'ApprovalDetail.vue'), {
    route: '/a/APR-0701',
    props: { id: 'APR-0701' },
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
  return { page, decided };
}

test('ui r187 1: the words from line, template and side; en as the core’s sentence; no account for KCT/KKKNT; the two ways out', async (t) => {
  const core = async (isSales: boolean, tax: string) =>
    (await wrongSideOf({
      schemaName: isSales ? 'SalesInvoice' : 'PurchaseInvoice',
      fyo: {
        singles: { SystemSettings: { countryCode: 'vn' } },
        db: { getAllRaw: async () => [] },
      },
      // Line 1 on its own side, line 2 on the other.
      items: [{ tax: isSales ? 'VAT-10-OUT' : 'VAT-10-IN' }, { tax }],
    } as Any))!;
  for (const [isSales, tax] of [
    [true, 'VAT-10-IN'],
    [true, 'VAT-KCT-IN'],
    [false, 'VAT-8-OUT'],
    [false, 'VAT-KKKNT-OUT'],
  ] as const) {
    const c = await core(isSales, tax);
    const schema = isSales ? 'SalesInvoice' : 'PurchaseInvoice';
    t.equal(
      vatSideSentence(c, schema, T('en')).replace(/’/g, "'"),
      c.sentence,
      `en: ${schema} on ${tax}: the core’s sentence`
    );
  }
  for (const lang of LANGS) {
    const tt = T(lang);
    t.equal(
      vatSideSentence(MARK, 'SalesInvoice', tt),
      tt('vatSide.sales', MARK),
      `${lang}: a sale on a purchase template`
    );
    t.ok(
      vatSideSentence(MARK, 'SalesInvoice', tt).includes('1331'),
      `${lang}: names input VAT 1331`
    );
    for (const [schema, key] of [
      ['PurchaseOrder', 'vatSide.purchaseOrder'],
      ['SalesOrder', 'vatSide.salesOrder'],
    ]) {
      const order = { ...MARK, kind: 'order' as const };
      t.equal(
        vatSideSentence(order, schema, tt),
        tt(key, MARK),
        `${lang}: a ${schema} is worded as one (issue 261)`
      );
    }
    const kct = { line: 1, tax: 'VAT-KCT-IN', takes: 'VAT-KCT-OUT' };
    t.equal(
      vatSideSentence(kct, 'SalesInvoice', tt),
      tt('vatSide.salesNoVat', kct),
      `${lang}: KCT names no account`
    );
    const buy = { line: 3, tax: 'VAT-5-OUT', takes: 'VAT-5-IN' };
    t.equal(
      vatSideSentence(buy, 'PurchaseInvoice', tt),
      tt('vatSide.purchase', buy),
      `${lang}: a purchase on a sales template`
    );
    t.ok(
      vatSideSentence(buy, 'PurchaseInvoice', tt).includes('33311'),
      `${lang}: names output VAT 33311`
    );
    t.equal(
      vatSideOwnerWords(MARK, 'SalesInvoice', 'pending', tt),
      `${tt('vatSide.sales', MARK)} ${tt('vatSide.wayOut', MARK)}`,
      `${lang}: waiting: reject, and the agent drafts it again`
    );
    t.equal(
      vatSideOwnerWords(MARK, 'SalesInvoice', 'approved', tt),
      `${tt('vatSide.sales', MARK)} ${tt('vatSide.wayOutApproved', MARK)}`,
      `${lang}: approved before core2 r183: it can’t post`
    );
    t.notEqual(
      tt('vatSide.wayOut', MARK),
      'vatSide.wayOut',
      `${lang}: the key has words`
    );
  }
});

test('ui r187 2: Approve withheld while pending, not once approved; the list row flagged', (t) => {
  t.ok(
    approvalApproveBlockers(approval() as Approval).includes(
      'block.vatWrongSide'
    ),
    'pending: Approve not offered'
  );
  t.notOk(
    approvalApproveBlockers(
      approval({ status: 'approved', effectiveStatus: 'approved' }) as Approval
    ).includes('block.vatWrongSide'),
    'approved: nothing to withhold'
  );
  t.notOk(
    approvalApproveBlockers(
      approval({ vatWrongSide: undefined }) as Approval
    ).includes('block.vatWrongSide'),
    'without the mark: offered'
  );
  t.ok(
    approvalRow(approval() as Approval).flags.includes('flag.vatWrongSide'),
    'the list row: flagged'
  );
  t.notOk(
    approvalRow(
      approval({ vatWrongSide: undefined }) as Approval
    ).flags.includes('flag.vatWrongSide'),
    'without the mark: no flag'
  );
  for (const lang of LANGS)
    t.notEqual(
      T(lang)('flag.vatWrongSide'),
      'flag.vatWrongSide',
      `${lang}: the flag has words`
    );
  t.end();
});

test('ui r187 3: approving refused: the same words, never the server’s English; another refusal as before', (t) => {
  const refused = new ApiError(
    422,
    'BUSINESS_RULE_VIOLATION',
    'id: server English',
    {
      reason: 'VAT_TEMPLATE_WRONG_SIDE',
      coreCode: 'VAT_TEMPLATE_WRONG_SIDE',
      schemaName: 'SalesInvoice',
      name: 'SINV-0701',
      ...MARK,
    }
  );
  for (const lang of LANGS) {
    const tt = T(lang);
    const want = vatSideOwnerWords(MARK, 'SalesInvoice', 'pending', tt);
    t.equal(
      vatSideRefusalWords(refused, tt),
      want,
      `${lang}: the page’s words`
    );
    t.equal(
      refusalText(refused, 'decide.refused', tt, { sentence: true }),
      want,
      `${lang}: the decide panel says them`
    );
  }
  const other = new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'other', {
    reason: 'SOMETHING_ELSE',
    schemaName: 'SalesInvoice',
    ...MARK,
  });
  t.equal(
    vatSideRefusalWords(other, T('en')),
    null,
    'another reason: not ours'
  );
  const partial = new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', {
    reason: 'VAT_TEMPLATE_WRONG_SIDE',
  });
  t.equal(
    vatSideRefusalWords(partial, T('en')),
    null,
    'without line and templates: as it comes'
  );
  t.end();
});

test('ui r187 4: the approval’s page: the words, Approve off, no “Approving posts”; approved: its own way out', async (t) => {
  for (const lang of LANGS) {
    const tt = T(lang);
    for (const status of ['pending', 'approved']) {
      const row = () =>
        approval(
          status === 'approved'
            ? {
                status,
                effectiveStatus: status,
                decision: {
                  decision: 'approve',
                  approverId: 'Lan Sample',
                  approverKind: 'human',
                  reason: 'ok (sample)',
                  decidedAt: '2026-12-01T03:00:00.000Z',
                  signatureValid: true,
                },
              }
            : {}
        );
      const { page, decided } = await mount(row, lang);
      try {
        await settle(8);
        t.equal(
          page.text('vat-wrong-side'),
          vatSideOwnerWords(MARK, 'SalesInvoice', status, tt),
          `${lang}, ${status}: the words on the page`
        );
        t.notOk(
          page.text('vat-wrong-side').includes('server English'),
          `${lang}, ${status}: never the server’s`
        );
        t.equal(
          page.byTest('approving-posts').length,
          0,
          `${lang}, ${status}: no “Approving posts …”`
        );
        if (status === 'pending') {
          t.equal(
            page.one('approve')!.props.disabled,
            true,
            `${lang}: Approve off`
          );
          t.ok(
            // task os1: the reason is in the page's stop; the panel points
            // to it.
            page.byTest('approval-stop').length === 1 &&
              page
                .text('approval-stop')
                .includes(
                  vatSideOwnerWords(MARK, 'SalesInvoice', status, tt)
                ) &&
              page.text('blockers-above') ===
                `${tt('decide.blockedAbove')} ${tt('decide.blockedAboveLink')}`,
            `${lang}: said why`
          );
          t.equal(
            page.one('reject')?.props.disabled,
            false,
            `${lang}: Reject offered`
          );
        }
        if (status === 'approved') {
          // Product/UX r187 S3: the decision line agrees with the alert.
          const line = page.text('decision-status');
          t.ok(
            line.endsWith(` · ${tt('vatSide.cantPost')}`),
            `${lang}: “it can’t post as it stands” (${line})`
          );
          t.notOk(
            line.includes(tt('after.agentNext')),
            `${lang}: not “your agent posts it next”`
          );
        }
        t.equal(decided.length, 0, `${lang}, ${status}: nothing sent`);
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('ui r187 5: the decision line: an approved request that can’t post says so; one that can, as before', async (t) => {
  const { postingWords } = await import('../src/lib/review');
  const tt = T('en');
  const r = {
    batch: false,
    posted: 0,
    documents: 1,
    effectiveStatus: 'approved',
  };
  t.equal(postingWords(tt, r), tt('after.agentNext'), 'posts next');
  t.equal(
    postingWords(tt, { ...r, cantPost: true }),
    tt('vatSide.cantPost'),
    'can’t post as it stands'
  );
  t.equal(
    postingWords(tt, { ...r, cantPost: true, posted: 1 }),
    tt('after.postedOne'),
    'posted after all: Posted'
  );
  t.equal(
    postingWords(tt, { ...r, cantPost: true, effectiveStatus: 'stale' }),
    '',
    'stale: nothing, as before'
  );
  t.end();
});

test('issue 359: held back by the approval rules, the decision line doesn’t say the agent posts it next', async (t) => {
  const status = 'approved';
  const decision = {
    decision: 'approve',
    approverId: 'Lan Sample',
    approverKind: 'human',
    reason: 'ok (sample)',
    decidedAt: '2026-12-01T03:00:00.000Z',
    signatureValid: true,
  };
  const tt = T('en');
  for (const [held, words] of [
    [{}, 'after.agentNext'],
    [{ rulesNotMet: 'x' }, null],
    [{ rulesUnverified: 'x' }, null],
  ] as [object, string | null][]) {
    const row = () =>
      approval({
        status,
        effectiveStatus: status,
        decision,
        vatWrongSide: undefined,
        ...held,
      });
    const { page } = await mount(row, 'en');
    try {
      await settle(8);
      const line = page.text('decision-status');
      t.ok(
        words ? line.endsWith(` · ${tt(words)}`) : !line.includes('·'),
        line
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
