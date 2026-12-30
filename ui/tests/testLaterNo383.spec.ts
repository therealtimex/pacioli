/**
 * Issue 383: a later no takes back an earlier yes. What the approver reads of
 * it: on a draft rejected before, on an approval that no longer counts, and
 * on a batch that holds either. Names are made up.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { translate, translateCount } from '../src/lib/i18n';
import { shownStatus } from '../src/lib/statusShown';
import type { Batch, RejectedBeforeView } from '../src/lib/view';
import { mountPage, textOf } from './sfc';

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
const {
  batchRejectedAbove,
  cancelNotApprovable,
  changedRows,
  changedShort,
  overruledWords,
  rejectedTitle,
  rejectedBeforeAbove,
  rowsLeftOut,
} = require('../src/lib/rejectedBefore') as typeof import('../src/lib/rejectedBefore');
const { postingWords } =
  require('../src/lib/review') as typeof import('../src/lib/review');
const { documentTypeName } =
  require('../src/lib/docTypes') as typeof import('../src/lib/docTypes');
const { approvalRow, batchRow, postingNotice } =
  require('../src/lib/view') as typeof import('../src/lib/view');
/* eslint-enable @typescript-eslint/no-var-requires */

type Last = RejectedBeforeView['last'][number];
const row = (more: Partial<Last> = {}): Last => ({
  id: 'APR-1001',
  at: '2026-12-11T10:00:00.000Z',
  by: 'Mai Sample',
  byKind: 'human',
  reason: 'Wrong date.',
  asked: 'The March delivery.',
  changed: {},
  ...more,
});
const before = (last: Last): RejectedBeforeView => ({
  count: 1,
  askAgainFrom: null,
  last: [last],
});
const item = (rate: string) => ({
  item: 'Beans',
  account: 'Sales',
  quantity: '10',
  rate,
  tax: null,
});
const posts = (account: string, debit: string, credit: string) => ({
  account,
  party: null,
  debit,
  credit,
});
const CHANGED: Last['changed'] = {
  date: { was: '2026-12-01', now: '2026-12-10' },
  party: { was: null, now: 'Corner Cafe' },
  items: { was: [item('9')], now: [] },
  posting: {
    was: [posts('Debtors', '90', '0')],
    now: Array.from({ length: 7 }, (_, n) => posts(`A${n}`, '0', '95.5')),
  },
};
const read = (file: string) =>
  fs.readFileSync(path.resolve(__dirname, '../src', file), 'utf8');

test('383: what changed since, in a sentence and line by line', (t) => {
  const { t: en } = words('en');
  t.equal(
    rejectedBeforeAbove(before(row({ changed: CHANGED })), 'Put right.', {
      t: en,
      tn: words('en').tn,
    }),
    '1 time, on 2026-12-11 by Mai Sample: “Wrong date”. The agent now writes: “Put right”. Changed since then: date, customer or supplier, lines, amounts on accounts.'
  );
  t.match(changedShort({}, en), /have stayed the same/);
  t.match(changedShort(null, en), /can’t be shown/);
  t.deepEqual(changedRows(CHANGED, en), [
    { what: 'Date', was: ['2026-12-01'], now: ['2026-12-10'] },
    { what: 'Customer or supplier', was: ['none'], now: ['Corner Cafe'] },
    { what: 'Lines', was: ['Beans, 10 × 9, Sales'], now: ['none'] },
    {
      what: 'Amounts on accounts',
      was: ['Debtors, 90.00 Dr'],
      now: [...[0, 1, 2, 3, 4].map((n) => `A${n}, 95.50 Cr`), 'and 2 more'],
    },
  ]);
  t.deepEqual(changedRows({}, en), []);
  t.deepEqual(changedRows(null, en), []);
  for (const lang of LANGS)
    for (const text of [
      ...changedRows(CHANGED, words(lang).t).flatMap((r) => [
        r.what,
        ...r.was,
        ...r.now,
      ]),
      changedShort(CHANGED, words(lang).t),
      changedShort({}, words(lang).t),
      changedShort(null, words(lang).t),
    ])
      t.notOk(/[{}]|rejectedBefore\./.test(text), `${lang}: ${text}`);
  t.end();
});

test('258: rejected for the date on the invoice, which was corrected', (t) => {
  const [was, now] = ['2027-01-04', '2026-12-28'];
  const { t: en } = words('en');
  const said = (c: Parameters<typeof changedShort>[0]) => changedShort(c, en);
  t.equal(
    said({ invoiceDate: { was, now } }),
    'Changed since then: date on the invoice.'
  );
  t.deepEqual(changedRows({ invoiceDate: { was, now } }, en), [
    { what: 'Date on the invoice', was: [was], now: [now] },
  ]);
  t.deepEqual(changedRows({ invoiceDate: { was, now: null } }, en)[0].now, [
    'none',
  ]);
  const added = { invoiceDate: { was: null, now } };
  const shows = `The rejected request showed no date on the invoice; this one shows ${now}.`;
  t.equal(said(added), shows, 'it may have been there: not “changed”');
  t.deepEqual(changedRows(added, en), [], 'said in the sentence');
  t.equal(
    said({ ...added, date: { was, now } }),
    `Changed since then: date. ${shows}`
  );
  for (const lang of LANGS)
    for (const c of [added, { invoiceDate: { was, now } }])
      t.notOk(
        /[{}]|rejectedBefore\./.test(
          changedShort(c, words(lang).t) +
            changedRows(c, words(lang).t)
              .map((r) => r.what)
              .join()
        ),
        lang
      );
  t.end();
});

test('457: rejected for the batch of the goods, which was corrected', (t) => {
  const of = (batch: string, quantity: string | null = '2') => ({
    ...{ item: 'Synthetic tea', batch, quantity },
  });
  const { t: en } = words('en');
  const moved = { batches: { was: [of('L1')], now: [of('L2')] } };
  t.equal(changedShort(moved, en), 'Changed since then: batch of the goods.');
  t.deepEqual(changedRows(moved, en), [
    {
      what: 'Batch of the goods',
      was: ['Synthetic tea, 2, Batch: L1'],
      now: ['Synthetic tea, 2, Batch: L2'],
    },
  ]);
  const less = { batches: { was: [of('L1', null)], now: [] } };
  t.deepEqual(changedRows(less, en)[0], {
    ...{ what: 'Batch of the goods', was: ['Synthetic tea, Batch: L1'] },
    now: ['none'],
  });
  const many = ['1', '2', '3', '4', '5', '6', '7'].map((n) => of(`L${n}`));
  const added = (now: typeof many) => ({
    batches: { was: [], now, notNamed: true as const },
  });
  const names = (list: string) =>
    `The rejected request didn’t show a batch of the goods; this one shows ${list}.`;
  t.equal(changedShort(added([of('L2'), of('L2')]), en), names('L2'));
  t.equal(
    changedShort(added(many.slice(0, 5)), en),
    names('L1, L2, L3, L4, L5')
  );
  t.equal(
    changedShort({ ...added(many), date: { was: 'a', now: 'b' } }, en),
    `Changed since then: date. ${names('L1, L2, L3, L4, L5 and 2 more')}`
  );
  t.deepEqual(changedRows(added(many), en), [], 'said in the sentence');
  for (const lang of LANGS)
    for (const c of [moved, added(many)])
      t.notOk(
        /[{}]|rejectedBefore\./.test(
          changedShort(c, words(lang).t) +
            changedRows(c, words(lang).t)
              .map((r) => r.what)
              .join()
        ),
        lang
      );
  t.end();
});

test('457: rejected for what it was made from, or a remittance', (t) => {
  const { t: en } = words('en');
  const madeFrom = { was: 'PREC-1', now: 'PREC-2' };
  t.equal(
    changedShort({ madeFrom }, en),
    'Changed since then: source document.'
  );
  t.deepEqual(changedRows({ madeFrom }, en), [
    { what: 'Source document', was: ['PREC-1'], now: ['PREC-2'] },
  ]);
  t.deepEqual(
    changedRows({ madeFrom: { was: 'PREC-1', now: null } }, en)[0].now,
    ['none']
  );
  const fromNew = { madeFrom: { was: null, now: 'PREC-2' } };
  t.equal(
    changedShort(fromNew, en),
    'The rejected request didn’t show what it was made from; this one shows PREC-2.'
  );
  t.deepEqual(changedRows(fromNew, en), [], 'said in the sentence');
  const said = (year: string, noticeDate: string | null) => ({
    ...{ year, noticeDate },
  });
  const moved = {
    remittance: { was: said('2024', null), now: said('2025', '2026-11-02') },
  };
  t.equal(changedShort(moved, en), 'Changed since then: profit remittance.');
  t.deepEqual(changedRows(moved, en), [
    {
      what: 'Profit remittance',
      was: ['Profit from year: 2024'],
      now: ['Profit from year: 2025', 'Tax office notified on: 2026-11-02'],
    },
  ]);
  const gone = { remittance: { was: said('2024', null), now: null } };
  t.deepEqual(changedRows(gone, en)[0].now, ['none']);
  const yearNew = { remittance: { was: null, now: said('2025', null) } };
  t.equal(
    changedShort(yearNew, en),
    'The rejected request didn’t show the year of the profit; this one shows 2025.'
  );
  t.deepEqual(changedRows(yearNew, en), []);
  for (const lang of LANGS)
    for (const c of [{ madeFrom }, fromNew, moved, gone, yearNew])
      t.notOk(
        /[{}]|rejectedBefore\.|field\./.test(
          changedShort(c, words(lang).t) +
            changedRows(c, words(lang).t)
              .flatMap((r) => [r.what, ...r.was, ...r.now])
              .join()
        ),
        lang
      );
  t.end();
});

test('383: an approval that no longer counts: words, badge, next step', async (t) => {
  for (const lang of LANGS)
    for (const why of ['REJECTED_LATER', 'NEEDS_PERSON'] as const) {
      const of = { by: 'APB-1009', why };
      const text = overruledWords(of, words(lang).t, null, true);
      t.notOk(/[{}]|rejectedBefore\./.test(text), text);
      t.ok(text.includes('APB-1009'));
      t.notEqual(text, overruledWords(of, words(lang).t, null), 'its own');
    }
  const r = { status: 'approved', effectiveStatus: 'approved' };
  t.equal(shownStatus({ ...r, wontPost: true }), 'wontPost');
  t.equal(shownStatus({ ...r, wontPost: 'use' }), 'wontUse');
  t.equal(shownStatus({ ...r, wontPost: 2 }), 'someWontPost');
  t.equal(
    shownStatus({ ...r, wontPost: true, askedAgainAs: 'APR-2' }),
    'askedAgain'
  );
  t.equal(
    shownStatus({ ...r, effectiveStatus: 'posted', wontPost: true }),
    'posted'
  );
  const a = (action: string) => {
    const got = approvalRow({
      ...r,
      id: 'APR-1',
      action,
      schemaName: 'SalesInvoice',
      name: 'SINV-1',
      snapshot: {},
      overruled: { by: 'APR-2', why: 'REJECTED_LATER' },
    } as never);
    return [got.overruled, got.wontPost];
  };
  t.deepEqual(a('submit'), [undefined, true]);
  t.deepEqual(a('confirm'), [undefined, 'use']);
  for (const [wontPost, says] of [
    [true, 'Approved · won’t post'],
    ['use', 'Approved · can’t be used'],
    [2, 'Approved · 2 won’t post'],
  ] as const) {
    const badge = await mount('StatusBadge', { ...r, wontPost });
    t.equal(textOf(badge.root).trim(), says);
    badge.unmount();
  }
  t.deepEqual(a('cancel'), [true, undefined]);
  t.end();
});

const batch = (more: object) =>
  ({
    id: 'APB-1',
    kind: 'batch',
    action: 'submit',
    status: 'approved',
    effectiveStatus: 'approved',
    integrity: { ok: true },
    documents: 5,
    posted: 0,
    summary: { bySchema: {}, totals: {}, unbalanced: [], partial: [] },
    decision: { decision: 'approve' },
    ...more,
  } as unknown as Batch);
const LEFT = {
  count: 2,
  documents: [
    { schemaName: 'SalesInvoice', name: 'S-2', why: 'overruled', by: 'APR-9' },
    { schemaName: 'Payment', name: 'P-4', why: 'waitsFor', on: 'S-2' },
  ],
};

test('383: a batch: what is left out isn’t waited for', (t) => {
  t.deepEqual(postingNotice(batch({ leftOut: LEFT })), {
    key: 'posting.next',
    posted: 0,
    documents: 3,
  });
  t.equal(postingNotice(batch({ leftOut: LEFT, posted: 3 })), null, 'done');
  const none = batch({ leftOut: { ...LEFT, nothingPosts: true } });
  t.equal(postingNotice(none), null, 'nothing is to come');
  t.equal(batchRow(none).wontPost, true);
  t.equal(batchRow(batch({ leftOut: LEFT })).wontPost, 2);
  const next = {
    batch: true,
    posted: 0,
    documents: 3,
    effectiveStatus: 'approved',
  };
  t.equal(
    postingWords(words('en').t, { ...next, others: true }),
    'Your agent posts the others next'
  );
  t.equal(postingWords(words('en').t, next), 'Your agent posts it next');
  const rejectedBefore = { count: 1, documents: [] };
  t.deepEqual(batchRow(batch({ status: 'pending', rejectedBefore })).flags, [
    'flag.rejectedBefore',
  ]);
  t.end();
});

test('383: a batch: its table says what won’t post', (t) => {
  const says = (more: Record<string, unknown>, lang: typeof LANGS[number]) =>
    rowsLeftOut(
      { ...LEFT, ...more } as unknown as NonNullable<Batch['leftOut']>,
      words(lang).t
    );
  t.equal(
    says({}, 'en'),
    'This table still includes S-2, P-4, which won’t be posted. Only the documents without the “Won’t post” mark can be.'
  );
  t.match(says({ count: 4 }, 'en'), /S-2, P-4 and 2 more, which/);
  t.equal(
    says({ nothingPosts: true }, 'en'),
    'What isn’t posted yet from this table won’t be posted.'
  );
  for (const lang of LANGS) {
    const mark = words(lang).t('rejectedBefore.wontPost');
    t.ok(says({}, lang).includes(mark), `${lang} names the mark: ${mark}`);
    const covered = words(lang).t('rejectedBefore.covered');
    t.ok(covered.includes(mark), `${lang}, above the documents too`);
  }
  const page = fs.readFileSync(
    path.join(__dirname, '../src/pages/BatchDetail.vue'),
    'utf8'
  );
  t.match(
    page,
    /v-if="item\.wontPost"\s+variant="warning"\s+data-test="item-wont-post"/,
    'its row is marked'
  );
  t.match(page, /batch\.leftOut\s+\? 'rejectedBefore\.covered'\s+: atTill/);
  t.match(
    page,
    /batch\.leftOut \? 'rejectedBefore\.rows' : 'review\.posts'[\s\S]{0,300}v-if="batch\.leftOut"[\s\S]{0,120}rowsLeftOut\(batch\.leftOut, t\)/
  );
  t.end();
});

const mount = (name: string, props: Record<string, unknown>) => {
  signIn();
  return mountPage(path.join(__dirname, `../src/components/${name}.vue`), {
    props,
  });
};

test('383: a batch: what the page says of both', async (t) => {
  for (const [more, says] of [
    [{}, /The others can still be posted/],
    [{ nothingPosts: true }, /Nothing more of this batch will be posted/],
  ] as const) {
    const page = await mount('TakenBackNotice', {
      batch: batch({ leftOut: { ...LEFT, count: 4, ...more } }),
    });
    const text = page.text('batch-taken-back');
    t.match(text, says);
    t.match(text, /4 documents of this batch won’t be posted/);
    t.match(text, /S-2\s*:\s*Rejected too, and that counts\. See\s*APR-9/);
    t.match(text, /P-4\s*:\s*It waits for S-2/);
    t.match(text, /and 2 more/);
    page.unmount();
  }
  const held = await mount('TakenBackNotice', {
    batch: batch({
      leftOut: {
        count: 1,
        documents: [
          { ...LEFT.documents[0], schemaName: 'JournalEntry', name: 'JV-2' },
        ],
        nothingPosts: true,
        alsoHeld: { entry: 'JV-2', count: 1 },
      },
    }),
  });
  t.match(
    held.text('batch-taken-back'),
    /2 documents of this batch won’t be posted/,
    'AV: counted with those that only the entry holds'
  );
  t.match(
    held.text('batch-also-held'),
    /1 other document stays out only because of JV-2.*The owner decides/s
  );
  held.unmount();
  const rejected = {
    count: 3,
    documents: [{ ...row(), schemaName: 'SalesInvoice', name: 'S-2' }],
  };
  const list = await mount('RejectedInBatch', { rejected });
  const text = list.text('rejected-in-batch');
  for (const part of ['S-2', 'Wrong date.', 'APR-1001', 'stayed the same'])
    t.ok(text.includes(part), part);
  t.match(
    text,
    /Earlier rejections concern 2 more documents of this batch, not shown here/
  );
  list.unmount();
  for (const lang of LANGS) {
    const above = batchRejectedAbove(rejected, words(lang));
    t.ok(above.includes('S-2') && above.includes('Wrong date'), above);
    t.notOk(/[{}]|rejectedBefore\./.test(above));
  }
  const page = read('pages/BatchDetail.vue');
  t.ok(page.includes(':rejected-by-person="!!batch.needsPerson"'));
  t.ok(page.includes('target="rejected-in-batch-heading"'));
  t.end();
});

test('383: a draft’s own list says what changed', async (t) => {
  const page = await mount('RejectedBefore', {
    rejected: before(row({ changed: CHANGED })),
    draft: true,
  });
  const text = page.text('rejected-before');
  t.match(text, /This document was rejected before/);
  t.match(text, /Changed since then: date/);
  t.match(text, /Date\s*Before\s*2026-12-01\s*Now\s*2026-12-10/);
  t.equal(page.byTest('changed-since-row').length, 4);
  page.unmount();
  t.end();
});

test('383: discarded and made again', async (t) => {
  const last = row({ as: 'S-1' });
  for (const lang of LANGS) {
    const w = words(lang);
    const over = { by: 'APR-9', why: 'NEEDS_PERSON' as const, as: 'S-1' };
    for (const text of [
      rejectedBeforeAbove(before(last), 'Again.', w),
      batchRejectedAbove(
        {
          count: 1,
          documents: [{ ...last, schemaName: 'SalesInvoice', name: 'S-2' }],
        },
        w
      ),
      overruledWords(over, w.t, 'APR-10', true),
      cancelNotApprovable({ reason: 'NEEDS_PERSON', overruledBy: over }, w.t) ??
        '',
    ]) {
      t.ok(text.includes('S-1'), text);
      t.notOk(/[{}]|rejectedBefore\./.test(text));
    }
  }
  const says = /The document rejected then was S-1/;
  const alone = await mount('RejectedBefore', {
    rejected: before(last),
    draft: true,
  });
  t.match(alone.text('rejected-before'), says);
  t.match(alone.text('rejected-before'), /A document like this one was/);
  alone.unmount();
  const inBatch = await mount('RejectedInBatch', {
    rejected: {
      count: 1,
      documents: [{ ...last, schemaName: 'SalesInvoice', name: 'S-2' }],
    },
  });
  t.match(inBatch.text('rejected-in-batch'), says);
  inBatch.unmount();
  const [first] = LEFT.documents;
  const left = await mount('TakenBackNotice', {
    batch: batch({
      leftOut: { count: 1, documents: [{ ...first, as: 'S-1' }] },
    }),
  });
  t.match(
    left.text('batch-taken-back'),
    /S-2\s*:\s*A person rejected S-1, a document like it, so a person must approve it\. See\s*APR-9/
  );
  left.unmount();
  t.end();
});

test('383: refusals in words', (t) => {
  for (const lang of LANGS) {
    const { t: tt } = words(lang);
    const said = (details: object) => cancelNotApprovable(details, tt) ?? '';
    const overruledBy = { by: 'APB-1009' };
    for (const [details, part] of [
      [{ reason: 'DRAFT_NEEDS_PERSON', documents: [{ name: 'S-2' }] }, 'S-2'],
      [
        {
          reason: 'JOURNAL_ENTRY_TAKEN_BACK',
          notPosted: [{ name: 'JV-3' }],
          overruledBy,
        },
        'JV-3',
      ],
      [{ reason: 'REJECTED_LATER', overruledBy }, 'APB-1009'],
      [{ reason: 'NEEDS_PERSON', overruledBy }, 'APB-1009'],
    ] as const) {
      t.ok(said(details).includes(part), said(details));
      t.notOk(/[{}]|rejectedBefore\./.test(said(details)));
    }
  }
  t.equal(cancelNotApprovable({}, words('en').t), null);
  t.end();
});

test('389: the cancel of what it undoes was rejected', (t) => {
  const undoes = { schemaName: 'SalesInvoice', name: 'S-1' };
  const one = row({ undoes });
  const before = (...last: Last[]) =>
    ({ count: last.length, askAgainFrom: null, last } as RejectedBeforeView);
  for (const lang of LANGS) {
    const w = words(lang);
    const title = rejectedTitle(before(one), true, w.t);
    t.equal(title, w.t('rejectedBefore.draft.titleUndoes', { name: 'S-1' }));
    t.equal(
      rejectedTitle(before(one, row()), true, w.t),
      w.t('rejectedBefore.draft.title'),
      `${lang}: itself too`
    );
    t.ok(
      rejectedBeforeAbove(before(one), 'Again', w).includes(
        w.t('rejectedBefore.draft.undoes', { name: 'S-1' })
      )
    );
    // Product/UX: above the decision, both documents by name.
    for (const kind of ['SalesInvoice', 'PurchaseInvoice', 'JournalEntry']) {
      const note = `${documentTypeName(w.t, kind, { isReturn: true })} S-2`;
      const named = rejectedBeforeAbove(before(one), 'Again', w, note);
      t.ok(named.includes(`. ${note} `), `${lang}: ${named}`);
      t.equal(named.split('S-1').length, 3, 'and what it takes back');
      t.notOk(/\{\w+\}/.test(named), 'nothing left to fill in');
    }
    const over = { by: 'APR-9', why: 'NEEDS_PERSON' as const, undoes };
    const says = overruledWords(over, w.t, null, true);
    t.ok(says.includes('S-1') && says.includes('APR-9'), says);
    t.equal(
      cancelNotApprovable({ reason: 'NEEDS_PERSON', overruledBy: over }, w.t),
      w.t('rejectedBefore.draft.overruledUndoes', { id: 'APR-9', name: 'S-1' })
    );
    const inBatch = batchRejectedAbove(
      {
        count: 2,
        documents: [{ ...one, schemaName: 'SalesInvoice', name: 'S-2' }],
      },
      w
    );
    t.ok(inBatch.startsWith('S-2 ') && inBatch.includes('S-1'), inBatch);
    t.ok(inBatch.endsWith(w.tn('rejectedBefore.batchMore', 1)));
    // One rejected itself comes first; of the other only the cancel of what
    // it takes back was. The sentence is true of both.
    const mixed = batchRejectedAbove(
      {
        count: 2,
        documents: [
          { ...row(), schemaName: 'SalesInvoice', name: 'S-3' },
          { ...one, schemaName: 'SalesInvoice', name: 'S-2' },
        ],
      },
      w
    );
    t.ok(mixed.includes('2') && mixed.includes('S-3'), mixed);
    if (lang === 'en')
      t.ok(mixed.startsWith('Earlier rejections concern 2 documents'), mixed);
  }
  t.end();
});
