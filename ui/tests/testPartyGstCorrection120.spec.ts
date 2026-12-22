/**
 * Issue 120, task gn1: the owner's page to correct, or remove, a
 * Singapore customer's wrong GST registration number, the server mocked,
 * on synthetic data only (shared rule 9). Product/UX's sketch:
 * team/task/gn1/PRODUCTUX-1.md.
 * 1. one read for the party; the number on record; no consequences until
 *    a choice; the number field only for Correct;
 * 2. Correct: "What this does" follows the choice; the kept sales, ten
 *    newest then Show all, their marks as words; the way to fix one; the
 *    line above Confirm;
 * 3. Remove: its own lines, the F5's flag as an attention with its count;
 * 4. a zero count is left out (Product/UX point 2);
 * 5. Confirm with something missing: each error at its field, nothing sent;
 * 6. the owner's call as the server takes it, then the done box: the
 *    number now, the kept sales and the next step (point 4);
 * 7. Remove sends null; done says there is no number now;
 * 8. the number moved meanwhile: read again, said at the number line,
 *    everything typed kept (point 3);
 * 9. the same number: at the number field, in the page's words;
 * 10. no number on record: a note, no form;
 * 11. over 200: the rest said;
 * 12. the owner's only; the route maps ?party=; the words in en, vi, pl.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import {
  PG_LONG,
  PG_MANY,
  PG_MOVED,
  PG_NONE,
  PG_QUIET,
  pgSaved,
} from '../gallery/sample/partyGstCorrection';
import { ApiError } from '../src/lib/api';
import type { Lang } from '../src/lib/i18n';
import {
  gstKept,
  gstRefusal,
  gstRouteProps,
} from '../src/lib/partyGstCorrection';
import type { PartyGstCorrectionView } from '../src/lib/partyGstCorrection';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const FORM = path.join(src, 'components/PartyGstCorrectionForm.vue');
const TOKEN = 'synthetic-owner-key';
const PARTY = 'Marina Bay Provisions (sample)';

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
function asOwner(lang: Lang = 'en') {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-sg', name: 'Sample SG (sample)', currency: 'SGD' },
    companyView: {
      companyName: 'Sample SG',
      currency: 'SGD',
      country: 'Singapore',
      organizationType: null,
    },
  });
}
const words = (lang: Lang): Record<string, string> =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const en = () => words('en');
const fill = (s: string, p: Record<string, string | number>) =>
  Object.entries(p).reduce(
    (out, [k, v]) => out.split(`{${k}}`).join(String(v)),
    s
  );
const flat = (n: TestNode | null) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

let reads: Record<string, unknown>[] = [];
let posts: Any[] = [];
/** Each read answers the next view (the last one again after that). */
function mocks(
  views: (PartyGstCorrectionView | Error)[],
  save: (body: Any) => unknown = () => ({ settings: {}, changed: true })
) {
  let n = 0;
  const api = {
    view: async (_token: string, name: string, query: Any = {}) => {
      if (name !== 'party-gst-correction') throw new Error(name);
      reads.push(query);
      const v = views[Math.min(n++, views.length - 1)];
      if (v instanceof Error) throw v;
      return { partyGstCorrection: v };
    },
    setApprovalSettings: async (_token: string, body: Any) => {
      posts.push(body);
      const out = save(body);
      if (out instanceof Error) throw out;
      return out;
    },
  };
  return { 'lib/useApi': { api, token: () => TOKEN, handleError } };
}
type Page = Awaited<ReturnType<typeof mountPage>>;
async function open(
  views: (PartyGstCorrectionView | Error)[],
  save?: (body: Any) => unknown
) {
  reads = [];
  posts = [];
  gstKept.clear();
  return mountPage(FORM, {
    props: { party: PARTY },
    mocks: mocks(views, save),
  });
}
const byId = (p: Page, id: string) =>
  allNodes(p.root).find((n) => n.props.id === id) ?? null;
async function type(p: Page, id: string, value: string) {
  const input = byId(p, id);
  if (!input || typeof input.props.onInput !== 'function')
    throw new Error(`no field #${id}`);
  (input.props.onInput as (e: unknown) => void)({ target: { value } });
  await settle(2);
}
async function change(n: TestNode | null) {
  if (!n || typeof n.props.onChange !== 'function')
    throw new Error('no change handler');
  (n.props.onChange as (e: unknown) => void)({ target: { checked: true } });
  await settle(2);
}
async function submit(p: Page) {
  await (p.one('pgc-form')!.props.onSubmit as (e: unknown) => unknown)({
    preventDefault() {},
  });
  for (let i = 0; i < 6; i++) await settle(2);
}
const errors = (p: Page) =>
  p.byTest('field-error').map((n) => String(n.props['data-field']));
async function correct(p: Page, number = 'm2-1234568-l') {
  await change(p.one('pgc-choice-correct'));
  await type(p, 'pgc-number', number);
  await type(p, 'pgc-reason', 'Checked the customer’s GST registration');
}
const changes = (p: Page) => p.byTest('pgc-change').map(flat);

test('gn1 1: one read; the number on record; nothing more until a choice', async (t) => {
  asOwner();
  const p = await open([PG_MANY]);
  try {
    t.deepEqual(reads, [{ party: PARTY }], 'one read, for the party');
    t.equal(
      p.text('pgc-now'),
      fill(en()['partyGst.now'], { number: 'M2-1234567-K' }),
      'the number on record, as it is stored'
    );
    t.deepEqual(
      allNodes(p.one('pgc-now')!)
        .filter((n) => /whitespace-nowrap/.test(String(n.props.class ?? '')))
        .map((n) => textOf(n)),
      ['M2-1234567-K'],
      'on one line, its hyphens the typed ones, so a copy is the number (issue 169)'
    );
    t.equal(p.text('pgc-lead'), en()['partyGst.lead'], 'the lead line');
    t.notOk(p.one('pgc-effects'), 'no consequences before a choice');
    t.equal(byId(p, 'pgc-number'), null, 'no number field yet');
    t.notOk(p.one('pgc-summary'), 'no line above Confirm yet');
    t.equal(
      p.text('pgc-confirm'),
      en()['partyGst.confirm'],
      'Confirm, neutral until a choice (PUX-2 S4-1)'
    );
  } finally {
    p.unmount();
  }
});

test('gn1 2: Correct: what this does, the kept sales (ten, then Show all), the line above Confirm', async (t) => {
  asOwner();
  const p = await open([PG_MANY]);
  try {
    await correct(p);
    t.deepEqual(
      changes(p),
      [
        en()['partyGst.change.new'],
        fill(en()['partyGst.change.drafts'], { count: 2 }),
        fill(en()['partyGst.change.reprint'], { count: 1 }),
        fill(en()['partyGst.change.purchases'], { count: 2 }),
      ],
      'the lines that change'
    );
    t.notOk(p.one('pgc-f5'), 'no F5 flag for a correction');
    t.ok(
      p.text('pgc-keeps').includes(
        fill(en()['partyGst.keepsLine'], {
          number: 'M2-1234567-K',
          count: 12,
        })
      ),
      'the sales that keep the number'
    );
    t.deepEqual(
      p.byTest('pgc-sale-link').map(flat),
      PG_MANY.issuedWithNumber.slice(0, 10).map((d) => d.name),
      'ten, newest first'
    );
    t.deepEqual(
      [
        p.byTest('pgc-sale-mark').map(flat),
        p.byTest('pgc-sale-file').map(flat),
      ],
      [[en()['docType.SalesInvoice.return']], [en()['partyGst.mark.prepared']]],
      'marks in words: the credit note, the prepared file'
    );
    t.ok(
      p.byTest('pgc-sale-total').map(flat).includes('2,450.00 USD'),
      'a foreign total with its code'
    );
    await p.click('pgc-show-all');
    t.equal(p.byTest('pgc-sale').length, 12, 'Show all: twelve');
    t.notOk(p.one('pgc-show-all'), 'Show all gone');
    t.equal(p.text('pgc-fix-one'), en()['partyGst.fixOne'], 'the way out');
    t.equal(p.text('pgc-confirm'), en()['partyGst.confirmCorrect']);
    t.equal(
      p.text('pgc-summary'),
      fill(en()['partyGst.summary.correct'], {
        from: 'M2-1234567-K',
        to: 'M2-1234568-L',
      }),
      'the line above Confirm: uppercased, its hyphens as typed'
    );
  } finally {
    p.unmount();
  }
});

test('gn1 3: Remove: its own lines; the F5’s flag with its count; Confirm says Remove', async (t) => {
  asOwner();
  const p = await open([PG_MANY]);
  try {
    await change(p.one('pgc-choice-remove'));
    t.equal(byId(p, 'pgc-number'), null, 'no number field');
    t.deepEqual(changes(p), [
      en()['partyGst.change.newRemove'],
      fill(en()['partyGst.change.drafts'], { count: 2 }),
      fill(en()['partyGst.change.reprintRemove'], { count: 1 }),
      fill(en()['partyGst.change.purchasesRemove'], { count: 2 }),
    ]);
    const f5 = p.one('pgc-f5');
    t.ok(f5, 'the F5’s flag');
    t.equal(f5?.props['data-level'], 'attention', 'an attention, not a stop');
    t.ok(
      flat(f5).startsWith(fill(en()['partyGst.f5.title'], { count: 3 })) &&
        flat(f5).endsWith(en()['partyGst.f5.body']),
      'with its count, then why and the way out'
    );
    t.equal(
      p.text('pgc-summary'),
      fill(en()['partyGst.summary.remove'], { from: 'M2-1234567-K' })
    );
    t.equal(p.text('pgc-confirm'), en()['partyGst.confirmRemove']);
    await change(p.one('pgc-choice-correct'));
    t.notOk(p.one('pgc-f5'), 'back to Correct: the flag goes');
  } finally {
    p.unmount();
  }
});

test('gn1 4: a zero count is left out; nothing kept: said, no list, no way out line', async (t) => {
  asOwner();
  const p = await open([PG_QUIET]);
  try {
    await change(p.one('pgc-choice-remove'));
    t.deepEqual(changes(p), [en()['partyGst.change.newRemove']], 'one line');
    t.notOk(p.one('pgc-f5'), 'no SRCA-S sales: no flag');
    t.equal(
      p.text('pgc-keeps-none'),
      fill(en()['partyGst.keepsNone'], { number: 'M91234567X' })
    );
    t.notOk(p.one('pgc-sales'), 'no list');
    t.notOk(p.one('pgc-fix-one'), 'no way-out line');
  } finally {
    p.unmount();
  }
});

test('gn1 5: something missing: each error at its field; nothing sent', async (t) => {
  asOwner();
  const p = await open([PG_MANY]);
  try {
    await submit(p);
    t.deepEqual(errors(p), ['pgcChoice', 'pgcReason'], 'choice and reason');
    await change(p.one('pgc-choice-correct'));
    await submit(p);
    t.deepEqual(errors(p), ['pgcNumber', 'pgcReason'], 'the number');
    t.equal(
      flat(p.byTest('field-error')[0]),
      en()['partyGst.error.empty'],
      'in the page’s words'
    );
    t.equal(posts.length, 0, 'nothing sent');
  } finally {
    p.unmount();
  }
});

test('gn1 6: Correct: the owner’s call, then the done box with the next step', async (t) => {
  asOwner();
  const kept = PG_MANY.issuedWithNumber.map((d) => d.name);
  const p = await open([PG_MANY], () =>
    pgSaved('M2-1234567-K', 'M2-1234568-L', kept)
  );
  try {
    await correct(p);
    await submit(p);
    t.equal(posts.length, 1, 'one call');
    t.deepEqual(
      posts[0].partyGstRegistrationCorrection,
      { party: PARTY, from: 'M2-1234567-K', to: 'M2-1234568-L' },
      'from as read, to trimmed and uppercased'
    );
    t.equal(posts[0].reason, 'Checked the customer’s GST registration');
    t.equal(posts[0].approverKind, 'human', 'the owner act');
    t.notOk(p.one('pgc-form'), 'the form gone');
    t.equal(p.text('pgc-done'), en()['partyGst.done.headingCorrect']);
    t.notOk(p.one('pgc-now'), 'the old "now" line gone (PUX-2 S3-1)');
    t.equal(
      p.text('pgc-done-now'),
      fill(en()['partyGst.done.now'], { number: 'M2-1234568-L' })
    );
    t.equal(
      p.text('pgc-done-kept'),
      fill(en()['partyGst.done.kept'], {
        number: 'M2-1234567-K',
        count: 12,
      }),
      'the sales that keep the old number'
    );
    t.equal(p.text('pgc-done-next'), en()['partyGst.done.next'], 'next step');
    t.equal(
      p.text('pgc-back'),
      fill(en()['partyGst.done.back'], { page: en()['statement.title'] }),
      'back to the party’s statement (opened fresh)'
    );
    t.notOk(p.one('pgc-done-shape'), 'no shape warning');
  } finally {
    p.unmount();
  }
});

test('gn1 7: Remove sends null; done: no number now; a shape warning in the page’s words', async (t) => {
  asOwner();
  const p = await open([PG_MANY], () =>
    pgSaved('M2-1234567-K', null, ['SINV-1042'])
  );
  try {
    await change(p.one('pgc-choice-remove'));
    await type(p, 'pgc-reason', 'Never GST-registered (sample)');
    await submit(p);
    t.equal(posts[0].partyGstRegistrationCorrection.to, null, 'to: null');
    t.equal(p.text('pgc-done'), en()['partyGst.done.headingRemove']);
    t.notOk(p.one('pgc-now'), 'no old "now" line above the box');
    t.equal(
      p.text('pgc-done-now'),
      fill(en()['partyGst.done.nowNone'], { party: PARTY })
    );
  } finally {
    p.unmount();
  }
  const q = await open([PG_MANY], () =>
    pgSaved('M2-1234567-K', 'ABC', [], true)
  );
  try {
    await correct(q, 'abc');
    await submit(q);
    t.equal(q.text('pgc-done-shape'), en()['partyGst.done.shape']);
    t.notOk(q.one('pgc-done-kept'), 'nothing kept: no kept line');
    t.notOk(q.one('pgc-done-next'), 'and no next step');
  } finally {
    q.unmount();
  }
});

test('gn1 8: the number moved meanwhile: read again, said, everything typed kept', async (t) => {
  asOwner();
  const p = await open(
    [PG_MANY, PG_MOVED],
    () =>
      new ApiError(
        422,
        'BUSINESS_RULE_VIOLATION',
        'from: the number on record is now M2-7654321-A.',
        { field: 'from', reason: 'PARTY_GST_NUMBER_MOVED' }
      )
  );
  try {
    await correct(p);
    await submit(p);
    t.equal(reads.length, 2, 'read again');
    t.equal(
      p.text('pgc-now'),
      fill(en()['partyGst.now'], { number: 'M2-7654321-A' }),
      'the number now'
    );
    t.equal(p.text('pgc-moved'), en()['partyGst.moved'], 'said at the number');
    t.equal(byId(p, 'pgc-number')?.props.value, 'm2-1234568-l', 'number kept');
    t.equal(
      byId(p, 'pgc-reason')?.props.value,
      'Checked the customer’s GST registration',
      'reason kept'
    );
    t.deepEqual(errors(p), [], 'no field errors');
    t.equal(
      p.text('pgc-summary'),
      fill(en()['partyGst.summary.correct'], {
        from: 'M2-7654321-A',
        to: 'M2-1234568-L',
      }),
      'the line above Confirm from the number now'
    );
  } finally {
    p.unmount();
  }
});

test('gn1 9: the same number: at the number field, in the page’s words; others in an alert', async (t) => {
  asOwner();
  const p = await open(
    [PG_MANY],
    () =>
      new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'to: already on record.', {
        field: 'to',
        reason: 'PARTY_GST_NUMBER_SAME',
      })
  );
  try {
    await correct(p, 'm2-1234567-k');
    await submit(p);
    t.deepEqual(errors(p), ['pgcNumber']);
    t.equal(flat(p.byTest('field-error')[0]), en()['partyGst.error.same']);
    t.notOk(p.one('pgc-error'), 'no alert');
  } finally {
    p.unmount();
  }
  const q = await open(
    [PG_MANY],
    () => new ApiError(403, 'OWNER_ONLY', 'Only the owner …')
  );
  try {
    await correct(q);
    await submit(q);
    t.equal(q.text('pgc-error'), 'OWNER_ONLY: Only the owner …', 'an alert');
  } finally {
    q.unmount();
  }
  t.deepEqual(
    [
      gstRefusal(
        new ApiError(400, 'VALIDATION_ERROR', 'x', {
          field: 'partyGstRegistrationCorrection.to',
        })
      ),
      gstRefusal(
        new ApiError(422, 'B', 'x', { reason: 'PARTY_HAS_NO_GST_NUMBER' })
      ),
      gstRefusal(new Error('x')),
    ],
    ['number', 'none', 'other']
  );
});

test('gn1 10: no number on record: a note, no form; over 200: the rest said', async (t) => {
  asOwner();
  const p = await open([PG_NONE]);
  try {
    t.equal(p.text('pgc-now'), en()['partyGst.nowNone']);
    t.equal(p.text('pgc-none'), en()['partyGst.noneNote']);
    t.notOk(p.one('pgc-form'), 'no form');
  } finally {
    p.unmount();
  }
  const q = await open([PG_LONG]);
  try {
    await change(q.one('pgc-choice-correct'));
    await q.click('pgc-show-all');
    t.equal(q.byTest('pgc-sale').length, 200, 'two hundred listed');
    t.equal(
      q.text('pgc-not-listed'),
      fill(en()['partyGst.notListed'], { count: 200 }),
      'the rest said'
    );
  } finally {
    q.unmount();
  }
});

test('gn1 11: the owner’s only; the route maps ?party=; the words in en, vi and pl', async (t) => {
  asOwner();
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const cred =
    require('../src/lib/credentials') as typeof import('../src/lib/credentials');
  t.ok(cred.OWNER_PAGES.has('party-gst'), 'an owner page');
  t.notOk(cred.VIEWER_PAGES.has('party-gst'), 'not a viewer’s');
  t.equal(cred.redirectFor('approver', true, 'party-gst'), 'home');
  t.equal(cred.redirectFor('viewer', false, 'party-gst'), cred.VIEWER_HOME);
  const router = fs.readFileSync(path.join(src, 'router.ts'), 'utf8');
  t.ok(
    /path: '\/party-gst',\s*name: 'party-gst',\s*component: PartyGstCorrection,\s*props: gstRouteProps,/.test(
      router
    ),
    'the path the agent links to, its props from the query'
  );
  t.deepEqual(gstRouteProps({ query: { party: 'P 1' } }), { party: 'P 1' });
  t.deepEqual(gstRouteProps({ query: {} }), { party: '' });
  t.deepEqual(gstRouteProps({ query: { party: ['a', 'b'] } }), { party: '' });
  const keys = Object.keys(en()).filter((k) => k.startsWith('partyGst.'));
  t.equal(keys.length, 45, `${keys.length} keys`);
  for (const lang of ['vi', 'pl'] as const) {
    const w = words(lang);
    t.deepEqual(
      keys.filter((k) => !w[k]),
      [],
      `${lang}: every key`
    );
    t.deepEqual(
      keys.filter((k) => w[k] === en()[k]),
      [],
      `${lang}: translated`
    );
    t.deepEqual(
      keys.filter((k) => {
        const need = (en()[k].match(/\{\w+\}/g) ?? []).sort().join();
        return (w[k].match(/\{\w+\}/g) ?? []).sort().join() !== need;
      }),
      [],
      `${lang}: the same placeholders`
    );
  }
  asOwner('vi');
  const p = await open([PG_MANY]);
  try {
    t.equal(p.text('pgc-lead'), words('vi')['partyGst.lead'], 'vi: the page');
  } finally {
    p.unmount();
  }
  asOwner();
});

test('cleanup: signed out; the globals this spec added taken back', (t) =>
  takeBack(t, before, shared));
