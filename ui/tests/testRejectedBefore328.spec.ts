/**
 * Issue 328: a cancel that was rejected before and asked for again. The
 * person reads that above the decision, in one sentence and in three
 * languages, and the whole list on the page. Names are made up.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { translate, translateCount } from '../src/lib/i18n';
import { shownStatus } from '../src/lib/statusShown';
import type { RejectedBeforeView } from '../src/lib/view';
import { allNodes, mountPage, settle, textOf } from './sfc';

type Params = Record<string, string | number>;
const LANGS = ['en', 'vi', 'pl'] as const;
const words = (lang: typeof LANGS[number]) => ({
  t: (key: string, p?: Params) => translate(lang, key, p),
  tn: (key: string, n: number, p?: Params) => translateCount(lang, key, n, p),
});

/** The session needs a browser's language, so its users load after this. */
function signIn() {
  if (typeof navigator === 'undefined')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en' },
    });
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { session } =
    require('../src/lib/session') as typeof import('../src/lib/session');
  Object.assign(session, {
    role: 'approver',
    name: 'Lan Sample',
    cashier: null,
    lang: 'en',
    companyView: null,
    company: { id: 'sample', name: 'Sample Roasters', currency: 'USD' },
  });
}
signIn();
/* eslint-disable @typescript-eslint/no-var-requires */
const { rejectedBeforeAbove, overruledWords, quoted } =
  require('../src/lib/rejectedBefore') as typeof import('../src/lib/rejectedBefore');
const { session } =
  require('../src/lib/session') as typeof import('../src/lib/session');
const { refusalText } =
  require('../src/lib/ownDraft') as typeof import('../src/lib/ownDraft');
const { approvalRow, postingNotice } =
  require('../src/lib/view') as typeof import('../src/lib/view');
/* eslint-enable @typescript-eslint/no-var-requires */

const row = (n: number, more = {}): RejectedBeforeView['last'][number] => ({
  id: `APR-100${n}`,
  at: `2026-12-${10 + n}T10:00:00.000Z`,
  by: 'Mai Sample',
  byKind: 'human',
  reason: `No, for reason ${n}.`,
  asked: `Because of ${n}.`,
  ...more,
});
const of = (
  last: RejectedBeforeView['last'],
  more = {}
): RejectedBeforeView => ({
  count: last.length,
  askAgainFrom: null,
  last,
  ...more,
});

test('328: the sentence: how often, when, by whom, why, and what is new', (t) => {
  const en = words('en');
  t.equal(
    rejectedBeforeAbove(of([row(1)]), 'It is new.', en),
    '1 time, on 2026-12-11 by Mai Sample: “No, for reason 1”. The agent now writes: “It is new”.'
  );
  t.equal(
    rejectedBeforeAbove(of([row(2), row(1)]), 'It is new.', en),
    '2 times, last on 2026-12-12 by Mai Sample: “No, for reason 2”. The agent now writes: “It is new”.'
  );
  for (const lang of LANGS)
    for (const count of [1, 2, 5, 22])
      for (const last of [
        row(2),
        row(2, { by: 'pacioli-lead', byKind: 'delegate' }),
        row(2, { by: null, byKind: null, at: null }),
      ]) {
        const text = rejectedBeforeAbove(
          of([last], { count }),
          'It is new.',
          words(lang)
        );
        t.notOk(
          /[{}]|rejectedBefore\./.test(text),
          `${lang} ${count}: ${text}`
        );
        t.ok(text.includes('No, for reason 2') && text.includes('It is new'));
        t.ok(!last.by || text.includes(last.by));
      }
  t.ok(
    rejectedBeforeAbove(
      of([row(1, { by: 'pacioli-lead', byKind: 'delegate' })]),
      'x',
      en
    ).includes('by the Delegate pacioli-lead')
  );
  t.end();
});

test('328: a long reason is shortened in the sentence only', (t) => {
  t.equal(quoted('  two\n lines '), 'two lines');
  t.equal(quoted('Not yet. '), 'Not yet', 'the sentence has its own stop');
  t.equal(quoted('wait...'), 'wait...');
  t.equal(quoted('x'.repeat(160)), 'x'.repeat(160), 'as long as it may be');
  t.equal(quoted('x'.repeat(161)), `${'x'.repeat(160)}…`);
  t.equal(quoted('đ'.repeat(161)), `${'đ'.repeat(160)}…`);
  t.end();
});

test('328: the page: above the decision, for who decides, with the list', (t) => {
  const page = fs.readFileSync(
    path.resolve(__dirname, '../src/pages/ApprovalDetail.vue'),
    'utf8'
  );
  const at = page.indexOf('rejectedBeforeAbove(\n');
  t.ok(at > page.indexOf('#aside') && at < page.indexOf('<DecidePanel'));
  const box = page.slice(page.lastIndexOf('<NoticeAbove', at), at);
  t.ok(
    box.includes('!approval.decision && !reader && approval.rejectedBefore')
  );
  t.ok(page.includes('target="rejected-before-heading"'));
  // Issue 389: with the document's kind and number.
  const call = page.slice(at, page.indexOf('/>', at));
  t.ok(call.includes('documentName(approval)'));
  const list = page.indexOf('<RejectedBefore\n');
  t.ok(
    list > 0 && list < page.indexOf('data-test="review-documents"'),
    'the list, above the documents, also to a viewer'
  );
  t.ok(page.includes(':rejected-by-person="!!approval.needsPerson"'));
  t.ok(page.includes('isHeldByRules(approval) || !!approval.overruled'));
  t.end();
});

const LIST = path.join(__dirname, '../src/components/RejectedBefore.vue');
const listed = async (rejected: RejectedBeforeView) => {
  signIn();
  return mountPage(LIST, { props: { rejected } });
};

test('328: the list: each whole, how many are older, how long it waits', async (t) => {
  const long = `${'why '.repeat(100)}end`;
  const page = await listed(
    of([row(7, { reason: long }), row(6), row(5), row(4), row(3)], { count: 7 })
  );
  t.equal(page.byTest('rejected-before-row').length, 5);
  const text = page.text('rejected-before');
  for (const part of [long, 'APR-1007', 'Because of 7.', 'Mai Sample'])
    t.ok(text.includes(part), part.slice(0, 20));
  t.equal(
    page.text('rejected-before-older'),
    '2 older rejections aren’t shown here.'
  );
  t.equal(page.byTest('rejected-before-wait').length, 0);
  page.unmount();

  for (const [from, shown] of [
    ['2020-01-01T00:00:00.000Z', 0],
    ['2099-01-01T00:00:00.000Z', 1],
  ] as const) {
    const p = await listed(of([row(1)], { askAgainFrom: from }));
    t.equal(p.byTest('rejected-before-wait').length, shown, from);
    t.equal(p.byTest('rejected-before-older').length, 0, 'none is older');
    p.unmount();
  }
  const bare = await listed(of([row(1, { by: null, byKind: null, at: null })]));
  t.ok(
    /an unknown date\s*someone whose name isn’t recorded/.test(
      bare.text('rejected-before-row')
    )
  );
  bare.unmount();
});

const PANEL = path.join(__dirname, '../src/components/DecidePanel.vue');
test('328: a Delegate is not offered to approve it, and reads why', async (t) => {
  for (const [rejectedByPerson, offered] of [
    [true, 0],
    [false, 1],
  ] as const) {
    signIn();
    const page = await mountPage(PANEL, {
      props: {
        id: 'APR-0007',
        status: 'pending',
        blockers: [],
        cancel: true,
        rejectedByPerson,
        confirm: { kind: 'single', schemaName: 'Payment', name: 'PAY-0007' },
        quickReasons: ['decide.quick.checked'],
      },
      mocks: {
        'lib/useApi': {
          api: {},
          token: () => 'made-up',
          handleError: String,
        },
      },
    });
    t.equal(page.byTest('approve').length, 1, 'a person may');
    t.equal(page.byTest('approve-person-only').length, 0);
    session.decider.kind = 'delegate';
    await settle(4);
    t.equal(page.byTest('approve').length, offered);
    t.equal(page.byTest('quick-reason').length, offered);
    t.equal(page.byTest('reject').length, 1, 'rejecting is always offered');
    t.equal(
      page.byTest('approve-person-only').length
        ? page.text('approve-person-only')
        : '',
      rejectedByPerson
        ? 'A person rejected this cancellation before, so a Delegate can’t approve it. Decide as yourself.'
        : ''
    );
    page.unmount();
    session.decider.kind = 'human';
  }
});

test('328: a refused approval says why, in each language', (t) => {
  const refused = (reason: string, laterThanNow?: true, documents?: unknown) =>
    new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'the server’s words', {
      ...{ reason, laterThanNow, documents },
      rejected: 'APR-1009',
    });
  for (const lang of LANGS) {
    const { t: tt } = words(lang);
    const say = (reason: string, later?: true) =>
      refusalText(refused(reason, later), 'decide.refused', tt, {
        sentence: true,
      });
    t.equal(say('CANCEL_NEEDS_PERSON'), tt('rejectedBefore.personOnly'));
    t.equal(
      say('REJECTED_LATER', true),
      tt('rejectedBefore.clock', { id: 'APR-1009' })
    );
    for (const [schemaName, key] of [
      ['SalesInvoice', 'rejectedBefore.draft.clock'],
      ['PurchaseOrder', 'rejectedBefore.order.clock'],
    ])
      t.equal(
        refusalText(
          refused('REJECTED_LATER', true, [{ schemaName, name: 'X-1001' }]),
          'decide.refused',
          tt,
          { sentence: true }
        ),
        tt(key, { id: 'APR-1009' }),
        `${schemaName}: made again, where a cancel waits`
      );
    t.equal(
      say('REJECTED_LATER'),
      tt('rejectedBefore.notLast', { id: 'APR-1009' }),
      'the clock only where it is the reason'
    );
    t.ok(say('REJECTED_LATER').includes('APR-1009'), lang);
    t.ok(say('SOMETHING_ELSE').includes('the server’s words'), 'as before');
  }
  t.end();
});

test('328: approved but overruled: no "the agent cancels it next"', (t) => {
  const r = {
    decision: { decision: 'approve' },
    posted: 0,
    documents: 1,
    effectiveStatus: 'approved',
  };
  t.ok(postingNotice(r), 'the next step of any other');
  const said = new Set<string>();
  for (const why of ['REJECTED_LATER', 'NEEDS_PERSON'] as const) {
    t.equal(postingNotice({ ...r, overruled: { by: 'APR-1009', why } }), null);
    for (const lang of LANGS) {
      const o = { by: 'APR-1009', why };
      const text = overruledWords(o, words(lang).t, null);
      const short = overruledWords(o, words(lang).t, 'APR-1010');
      t.equal(
        overruledWords(o, words(lang).t, o.by),
        text,
        'the rejection itself is no newer request that waits'
      );
      t.ok(
        text.startsWith(`${short} `) && short.includes('APR-1009'),
        'once it was asked for again, not told to ask again'
      );
      t.notOk(/[{}]|rejectedBefore\./.test(text), text);
      t.ok(text.includes('APR-1009'), text);
      t.equal(
        /Delegate|người được ủy quyền|pełnomocnik/i.test(text),
        why === 'NEEDS_PERSON',
        `${lang} ${why}`
      );
      said.add(text);
    }
  }
  t.equal(said.size, 6, 'each its own');
  t.end();
});

test('328: approved but overruled: the badge doesn’t say approved alone', async (t) => {
  const r = { status: 'approved', effectiveStatus: 'approved' };
  t.equal(shownStatus({ ...r, overruled: true }), 'overruled');
  t.equal(shownStatus({ ...r, overruled: false }), 'approved');
  t.equal(
    shownStatus({ ...r, effectiveStatus: 'posted', overruled: true }),
    'posted'
  );
  t.equal(
    shownStatus({ ...r, overruled: true, askedAgainAs: 'APR-2' }),
    'askedAgain'
  );
  const row = approvalRow({
    ...r,
    id: 'APR-1',
    action: 'cancel',
    schemaName: 'Payment',
    name: 'PAY-1',
    snapshot: { content: {} },
    overruled: { by: 'APR-2', why: 'REJECTED_LATER' },
  } as never);
  t.equal(shownStatus(row), 'overruled', 'in the inbox too');
  signIn();
  const badge = await mountPage(
    path.join(__dirname, '../src/components/StatusBadge.vue'),
    { props: { ...r, overruled: true } }
  );
  t.equal(textOf(badge.root).trim(), 'Approved · cancellation blocked');
  t.equal(
    allNodes(badge.root).find((n) => n.props['data-variant'])?.props[
      'data-variant'
    ],
    'warning'
  );
  badge.unmount();
  const page = fs.readFileSync(
    path.resolve(__dirname, '../src/pages/ApprovalDetail.vue'),
    'utf8'
  );
  t.ok(
    page.includes(
      `:overruled="!!approval.overruled && approval.action === 'cancel'"`
    )
  );
  t.ok(
    /<Notice\s+v-if="approval\.overruled && !approval\.withdrawn"\s+level="attention"\s+data-test="cancel-overruled"\s*>\{\{\s+overruledWords\(\s+approval\.overruled,\s+t,\s+newerRequest,\s+approval\.action !== 'cancel'\s+\)\s+\}\}/.test(
      page
    ),
    'and the page says why'
  );
  const list = fs.readFileSync(
    path.resolve(__dirname, '../src/pages/ApprovalList.vue'),
    'utf8'
  );
  t.ok(list.includes(':overruled="r.overruled"'));
  t.ok(
    /f === 'flag\.rejectedBefore'\s*\? 'text-status-warn-fg'/.test(list),
    'the flag is no fault: amber'
  );
});

test('328: the inbox says it while the request waits', (t) => {
  const a = (more: object) =>
    approvalRow({
      id: 'APR-1',
      action: 'cancel',
      schemaName: 'Payment',
      name: 'PAY-1',
      status: 'pending',
      effectiveStatus: 'pending',
      snapshot: { content: {} },
      ...more,
    } as never).flags;
  const rejectedBefore = of([row(1)]);
  t.deepEqual(a({ rejectedBefore }), ['flag.rejectedBefore']);
  t.deepEqual(a({}), []);
  t.deepEqual(a({ rejectedBefore, status: 'approved' }), []);
  t.deepEqual(
    LANGS.map((lang) => translate(lang, 'flag.rejectedBefore')),
    ['Rejected before', 'Đã từng bị từ chối', 'Wcześniej odrzucone']
  );
  t.end();
});
