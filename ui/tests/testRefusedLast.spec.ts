/**
 * v0.4.100: an approved document that Pacioli then refused to cancel or to
 * post. The page says so beside "approved", with the last refusal's words.
 * Made-up names, the API mocked.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import * as agentAccess from '../src/lib/agentAccess';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import { translate } from '../src/lib/i18n';
import { refusedNow } from '../src/lib/refusals';
import { session } from '../src/lib/session';
import type { Batch } from '../src/lib/view';
import { mountPage, settle } from './sfc';

const src = path.resolve(__dirname, '../src');
const SAID = 'Cancel payment PAY-1001 first.';
const refused = (at: string, message: string) => ({
  at,
  schemaName: 'SalesInvoice',
  name: 'SINV-1001',
  code: 'BUSINESS_RULE_VIOLATION',
  message,
});
const TWICE = [
  refused('2026-06-06T04:00:00.000Z', 'An older one.'),
  refused('2026-06-07T04:00:00.000Z', SAID),
];

const approvalOf = (o: Record<string, unknown>) => ({
  id: 'APR-0100',
  kind: 'single',
  schemaName: 'SalesInvoice',
  name: 'SINV-1001',
  action: 'cancel',
  status: 'approved',
  effectiveStatus: 'approved',
  current: true,
  snapshotValid: true,
  contentHash: 'f'.repeat(64),
  currentContentHash: 'f'.repeat(64),
  documentStatus: 'Submitted',
  requestedBy: 'sample-agent',
  requestReason: 'Entered by mistake (sample)',
  requestedAt: '2026-06-06T02:00:00.000Z',
  draftedBy: null,
  selfApproved: false,
  decision: {
    decision: 'approve',
    approverId: 'Lan Sample',
    approverKind: 'human',
    selfApproved: false,
    reason: 'checked',
    decidedAt: '2026-06-06T03:00:00.000Z',
    keyId: 'k',
    signatureValid: true,
    approverCredential: 'owner',
    approverCredentialName: null,
    credentialRevokedAt: null,
  },
  posted: null,
  lapsed: null,
  imbalance: null,
  postsDifferently: null,
  submitRefusals: TWICE,
  snapshot: {
    schemaName: 'SalesInvoice',
    name: 'SINV-1001',
    date: '2026-06-04',
    items: [{ item: 'Tea', quantity: 1, rate: '900.00', amount: '900.00' }],
  },
  posting: [],
  postingChecked: true,
  overview: {
    kind: 'invoice',
    documents: 1,
    postedCount: 0,
    byType: [],
    total: null,
    parties: { first: null, more: 0 },
    dateRange: { from: '2026-06-04', to: '2026-06-04' },
  },
  ...o,
});

async function open(row: Record<string, unknown>) {
  Object.assign(session, { role: 'approver', name: 'Lan Sample', lang: 'en' });
  const api = {
    getApproval: () => Promise.resolve({ approval: approvalOf(row) }),
    approvalSettings: () =>
      Promise.resolve({ settings: { requireSecondApprover: false } }),
    view: () => Promise.resolve({ rows: [], actions: [] }),
    waitingCount: () => Promise.resolve(0),
  };
  const page = await mountPage(path.join(src, 'pages/ApprovalDetail.vue'), {
    route: '/a/APR-0100',
    props: { id: 'APR-0100' },
    mocks: {
      'lib/useApi': {
        api,
        token: () => 'synthetic-token',
        handleError: (e: unknown) => String(e),
      },
      'lib/build': { checkBuild: () => Promise.resolve(false) },
      'lib/download': { ...download },
      'lib/focusHeading': { ...focusHeading },
      'lib/agentAccess': { ...agentAccess },
    },
  });
  await settle(8);
  return page;
}

test('approved and refused since: what happened, and the last refusal', async (t) => {
  const was = { ...session };
  try {
    const page = await open({});
    const text = page.text('refused-last').replace(/\s+/g, ' ');
    t.ok(
      text.includes(
        'The approval still stands. Pacioli last refused to cancel this document at'
      ),
      text
    );
    t.ok(
      text.includes('Ask your agent what needs to happen before trying again.')
    );
    t.equal(page.text('refused-last-message').trim(), SAID, 'the last one');
    page.unmount();

    const draft = { action: 'submit', documentStatus: 'Draft' };
    const post = await open(draft);
    t.ok(
      post
        .text('refused-last')
        .includes('Pacioli last refused to post this document at')
    );
    post.unmount();

    const own = await open({ ...draft, draftedBy: 'ui' });
    t.notOk(
      own.text('refused-last').includes('Ask your agent'),
      'no agent posts what a person made on the page'
    );
    own.unmount();

    const at = '2026-06-08T04:00:00.000Z';
    for (const [why, more] of [
      ['never refused', { submitRefusals: [] }],
      [
        'cancelled since',
        { effectiveStatus: 'posted', posted: { at, by: 'sample-agent' } },
      ],
      ['out of date', { effectiveStatus: 'stale', current: false }],
      [
        'waiting',
        { status: 'pending', effectiveStatus: 'pending', decision: null },
      ],
    ] as const) {
      const none = await open(more);
      t.equal(none.byTest('refused-last').length, 0, why);
      none.unmount();
    }
  } finally {
    Object.assign(session, was);
  }
  t.end();
});

const batchOf = (o: Record<string, unknown>) => ({
  ...approvalOf({}),
  id: 'APB-0100',
  kind: 'batch',
  action: 'submit',
  batchHash: 'f'.repeat(64),
  integrity: { ok: true },
  effectiveStatus: 'partly-posted',
  documents: 5,
  posted: 2,
  postedElsewhere: 1,
  stillRefused: [TWICE[1]],
  items: [],
  summary: {
    documents: 5,
    bySchema: { SalesInvoice: 5 },
    dateRange: { from: '2026-06-04', to: '2026-06-04' },
    accounts: [],
    totals: { debit: '0.00', credit: '0.00' },
    balanced: true,
    unbalanced: [],
    partial: [],
  },
  ...o,
});

test('a batch: what is posted, what was refused, and gone once it posted', async (t) => {
  const said = (b: Record<string, unknown>) =>
    refusedNow(batchOf(b) as unknown as Batch, true).map((r) => r.name);
  t.deepEqual(said({}), ['SINV-1001'], 'half way');
  t.deepEqual(
    said({ effectiveStatus: 'approved', posted: 0 }),
    ['SINV-1001'],
    'nothing posted yet'
  );
  for (const [why, more] of [
    ['a later try posted it', { stillRefused: undefined }],
    ['all posted', { effectiveStatus: 'posted' }],
    ['lapsed', { effectiveStatus: 'lapsed' }],
    ['held by the rules', { rulesNotMet: 'NOT_MET' }],
    ['it waits for the owner', { waitsForOwner: { why: 'tap' } }],
    [
      'it was rejected since',
      { leftOut: { count: 1, documents: [{ name: 'SINV-1001' }] } },
    ],
  ] as const)
    t.deepEqual(said(more), [], why);

  const show = async (posted: number) => {
    const m = await mountPage(path.join(src, 'components/RefusedLast.vue'), {
      props: {
        refusals: [TWICE[1]],
        byAgent: true,
        batch: { posted, documents: 5 },
      },
    });
    const text = m.text('refused-last').replace(/\s+/g, ' ');
    m.unmount();
    return text;
  };
  const half = await show(3);
  t.ok(half.includes('Posted: 3 of 5 documents. Not posted: 2.'), half);
  t.ok(half.includes('SINV-1001: Pacioli last refused to post it at'));
  t.notOk(half.includes('Nothing in this batch'));
  const none = await show(0);
  t.ok(none.includes('Nothing in this batch is posted yet.'), none);

  // The page reads the batch again by itself and takes over only what it names.
  const page = fs.readFileSync(path.join(src, 'pages/BatchDetail.vue'), 'utf8');
  t.ok(page.includes('stillRefused: fresh.stillRefused'), 'and this is named');
  t.ok(page.includes('posted: batch.posted + (batch.postedElsewhere ?? 0)'));
  t.end();
});

test('approved and refused since: in three languages', (t) => {
  const KEYS: [string, string[]][] = [
    ['cancel', ['AT']],
    ['submit', ['AT']],
    ['next', []],
    ['stands', []],
    ['nonePosted', []],
    ['posted', ['P1', 'D2', 'L3']],
    ['document', ['DOC', 'AT']],
  ];
  for (const [key, holds] of KEYS) {
    const words = (['en', 'vi', 'pl'] as const).map((l) =>
      translate(l, `approval.refusedLast.${key}`, {
        at: 'AT',
        document: 'DOC',
        posted: 'P1',
        documents: 'D2',
        left: 'L3',
      })
    );
    t.equal(new Set(words).size, 3, words.join(' | '));
    t.ok(
      words.every((w) => holds.every((h) => w.includes(h))),
      key
    );
  }
  t.end();
});
