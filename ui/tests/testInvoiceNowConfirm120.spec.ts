/**
 * Issue 120 (task inf0, piece 2 "lic"): the owner's page to confirm the
 * UEN on a party's older invoices, the server mocked, on synthetic data
 * only (shared rule 9):
 * 1. one read for the party; both sides, sub-headed; ten rows then Show
 *    all; every row ticked; a credit note marked; a foreign total with
 *    its code; the party's name and sides;
 * 2. Confirm with nothing chosen: each error at its field, nothing sent;
 *    a business with no number; nothing ticked;
 * 3. a business, its UEN and a reason: the line above Confirm, then the
 *    owner's settings call as the server takes it (party, number, the
 *    ticked documents only, the owner act's reason);
 * 4. the done state: what was stored, the confirmed documents, what is
 *    left ticked for the next press; nothing left: Back to the F5;
 * 5. S2-1: a document confirmed meanwhile: the list read again, the gone
 *    named, the entries kept, nothing claimed saved;
 * 6. a number refused by the server: at the number field;
 * 7. more than 200: the oldest 200 listed, the rest said;
 * 8. empty: nothing left to confirm, Back;
 * 9. the entries kept across leaving and coming back (S3-3);
 * 10. the page is the owner's only; its route maps ?party=; the words in
 *    en, vi and pl.
 * gstn (task gstn piece 2): the customer's GST number in the business
 *    branch, only with sales listed; the line above Confirm and the done
 *    words name it, on all or on the sales among them; sent trimmed and
 *    uppercased, and only with a sale ticked; a refusal at its field.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  OI_BOTH,
  OI_EMPTY,
  OI_MANY,
  OI_SUPPLIER,
} from '../gallery/sample/invoiceNowConfirm';
import {
  confirmKept,
  confirmRouteProps,
  doneWords,
  gstToSend,
  summaryWords,
} from '../src/lib/invoiceNowConfirm';
import type { OlderIdentityView } from '../src/lib/invoiceNowConfirm';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const FORM = path.join(src, 'components/InvoiceNowConfirmForm.vue');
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
  views: (OlderIdentityView | Error)[],
  save: (body: Any) => unknown = () => ({
    settings: {},
    changed: true,
    actionId: 'APA-0120',
  })
) {
  let n = 0;
  const api = {
    view: async (_token: string, name: string, query: Any = {}) => {
      if (name !== 'invoicenow-older-identity') throw new Error(name);
      reads.push(query);
      const v = views[Math.min(n++, views.length - 1)];
      if (v instanceof Error) throw v;
      return { olderIdentity: v };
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
  views: (OlderIdentityView | Error)[],
  save?: (body: Any) => unknown,
  party = 'Marina Bay Provisions (sample)',
  keep = false
) {
  reads = [];
  posts = [];
  if (!keep) confirmKept.clear();
  return mountPage(FORM, { props: { party }, mocks: mocks(views, save) });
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
async function change(n: TestNode | null, checked?: boolean) {
  if (!n || typeof n.props.onChange !== 'function')
    throw new Error('no change handler');
  (n.props.onChange as (e: unknown) => void)({ target: { checked } });
  await settle(2);
}
async function submit(p: Page) {
  await (p.one('inc-form')!.props.onSubmit as (e: unknown) => unknown)({
    preventDefault() {},
  });
  for (let i = 0; i < 6; i++) await settle(2);
}
const errors = (p: Page) =>
  p.byTest('field-error').map((n) => String(n.props['data-field']));
async function business(p: Page, number = '202612345A') {
  await change(p.one('inc-choice-business'));
  await type(p, 'inc-number', number);
  await type(p, 'inc-reason', 'Checked against the original invoices');
}

test('lic 1: one read for the party; both sides; ten rows then Show all; all ticked', async (t) => {
  asOwner();
  const p = await open([OI_BOTH]);
  try {
    t.deepEqual(
      reads,
      [{ party: 'Marina Bay Provisions (sample)' }],
      'one read, for the party'
    );
    t.equal(p.text('inc-party'), OI_BOTH.party.name, 'the party’s name');
    t.equal(
      p.text('inc-sides'),
      en()['invoiceNowConfirm.sides.both'],
      'both sides'
    );
    t.equal(
      p.text('inc-lead'),
      en()['invoiceNowConfirm.lead'],
      'the lead line'
    );
    t.ok(
      p.one('inc-side-sales') && p.one('inc-side-purchase'),
      'sub-headed by side'
    );
    t.equal(
      p.text('inc-side-sales'),
      fill(en()['invoiceNowConfirm.sales'], { count: 9 }),
      'sales: their count'
    );
    t.equal(p.byTest('inc-doc').length, 10, 'ten rows first');
    t.equal(
      p.text('inc-show-all'),
      fill(en()['gstF5.invoiceNowData.showAll'], { count: 13 }),
      'Show all 13'
    );
    await p.click('inc-show-all');
    t.equal(p.byTest('inc-doc').length, 13, 'all thirteen');
    t.notOk(p.one('inc-show-all'), 'Show all gone');
    t.ok(
      p.byTest('inc-doc-tick').every((n) => n.props.checked === true),
      'every row ticked'
    );
    t.equal(
      p
        .text('inc-documents')
        .startsWith(fill(en()['invoiceNowConfirm.documents'], { count: 13 })),
      true,
      'the legend counts what is ticked'
    );
    t.deepEqual(
      p.byTest('inc-doc-mark').map(flat),
      [en()['docType.SalesInvoice.return']],
      'the credit note marked'
    );
    t.ok(
      p.byTest('inc-doc-total').map(flat).includes('2,450.00 USD'),
      'a foreign total with its code'
    );
    t.ok(
      p.byTest('inc-doc-total').map(flat).includes('1,200.00'),
      'the company’s own without'
    );
    t.equal(
      p.text('inc-party-now'),
      fill(en()['invoiceNowConfirm.partyNowUen'], { value: '202612345A' }),
      'what is on the party now, said, never filled in'
    );
    t.equal(
      byId(p, 'inc-number'),
      null,
      'no number field until a business is chosen'
    );
    t.notOk(p.one('inc-summary'), 'no line above Confirm yet');
    t.ok(
      p.one('inc-individual-sales') && p.one('inc-individual-purchases'),
      'the individual help for each side'
    );
  } finally {
    p.unmount();
  }
});

test('lic 2: Confirm with nothing chosen: each error at its field; nothing sent', async (t) => {
  asOwner();
  const p = await open([OI_BOTH]);
  try {
    await submit(p);
    t.deepEqual(
      errors(p),
      ['incChoice', 'incReason'],
      'the choice and the reason'
    );
    t.equal(posts.length, 0, 'nothing sent');
    await change(p.one('inc-choice-business'));
    await submit(p);
    t.deepEqual(
      errors(p),
      ['incNumber', 'incReason'],
      'a business: its number now, the choice done'
    );
    t.equal(
      p.one('inc-number')!.props['aria-invalid'],
      true,
      'the number marked'
    );
    t.equal(posts.length, 0, 'still nothing sent');
    await p.click('inc-show-all');
    for (const box of p.byTest('inc-doc-tick')) await change(box, false);
    await submit(p);
    t.ok(
      errors(p).includes('incDocuments'),
      'nothing ticked: said at the documents'
    );
    t.equal(
      p
        .text('inc-documents')
        .startsWith(fill(en()['invoiceNowConfirm.documents'], { count: 0 })),
      true,
      'the legend: 0'
    );
    t.equal(posts.length, 0, 'never sent');
  } finally {
    p.unmount();
  }
});

test('lic 2b: one thing missing at a time: nothing sent; no line above Confirm without a number', async (t) => {
  asOwner();
  const p = await open([OI_BOTH]);
  try {
    await change(p.one('inc-choice-business'));
    t.notOk(p.one('inc-summary'), 'a business, no number: no line yet');
    await type(p, 'inc-number', '202612345A');
    await submit(p);
    t.deepEqual(
      errors(p),
      ['incReason'],
      'only the reason missing: said there'
    );
    t.equal(posts.length, 0, 'nothing sent without a reason');
    await type(p, 'inc-reason', 'Checked against the original invoices');
    await p.click('inc-show-all');
    for (const box of p.byTest('inc-doc-tick')) await change(box, false);
    t.notOk(p.one('inc-summary'), 'nothing ticked: no line');
    await submit(p);
    t.deepEqual(
      errors(p),
      ['incDocuments'],
      'only the ticks missing: said there'
    );
    t.equal(posts.length, 0, 'nothing sent with nothing ticked');
  } finally {
    p.unmount();
  }
});

test('lic 3: a business, its UEN, a reason: the line above Confirm, then the owner’s call', async (t) => {
  asOwner();
  const p = await open([OI_BOTH, OI_EMPTY], () => ({
    settings: {},
    changed: true,
    actionId: 'APA-0120',
    invoiceNowLegacyIdentityRequest: {
      changed: true,
      actionId: 'APA-0120',
      confirmed: [],
      identity: { legalRegistrationNumber: '202612345A', isIndividual: false },
    },
  }));
  try {
    await business(p, '  202612345A ');
    t.equal(
      p.text('inc-summary'),
      fill(en()['invoiceNowConfirm.summary.business'], {
        number: '202612345A',
        count: 13,
      }),
      'what will be stored, and final'
    );
    t.equal(
      p.one('inc-confirm')!.props['aria-describedby'],
      'inc-summary',
      'the line describes Confirm'
    );
    // Untick the credit note.
    await p.click('inc-show-all');
    const credit = OI_BOTH.documents.findIndex((d) => d.isReturn);
    await change(byId(p, `inc-doc-${credit}`), false);
    t.equal(
      p.text('inc-summary'),
      fill(en()['invoiceNowConfirm.summary.business'], {
        number: '202612345A',
        count: 12,
      }),
      'twelve now'
    );
    await submit(p);
    t.equal(posts.length, 1, 'one call');
    const body = posts[0];
    t.deepEqual(
      body.invoiceNowLegacyIdentity,
      {
        party: 'Marina Bay Provisions (sample)',
        legalRegistrationNumber: '202612345A',
        isIndividual: false,
        documents: OI_BOTH.documents
          .filter((d) => !d.isReturn)
          .map((d) => ({ schemaName: d.schemaName, name: d.name })),
      },
      'the party, the trimmed number, the ticked documents only'
    );
    t.equal(body.reason, 'Checked against the original invoices', 'the reason');
    t.equal(body.approverKind, 'human', 'the owner, as a person');
  } finally {
    p.unmount();
  }
});

test('lic 4: done: what was stored, the documents, what is left; nothing left: Back', async (t) => {
  asOwner();
  // Left: the four purchases the owner unticked, and one sale past the
  // first batch that shows up now (a sale with the purchase's name too).
  const late = {
    ...OI_BOTH.documents[0],
    name: OI_BOTH.documents.find((d) => d.side === 'purchase')!.name,
    date: '2026-11-30',
  };
  const left: OlderIdentityView = {
    ...OI_BOTH,
    documents: [
      late,
      ...OI_BOTH.documents.filter((d) => d.side === 'purchase'),
    ],
    documentsToList: 5,
  };
  const p = await open([OI_BOTH, left]);
  try {
    await p.click('inc-show-all');
    for (const [i, d] of OI_BOTH.documents.entries())
      if (d.side === 'purchase') await change(byId(p, `inc-doc-${i}`), false);
    await business(p);
    await submit(p);
    t.equal(
      p.text('inc-done'),
      en()['invoiceNowConfirm.done.heading'],
      'Confirmed'
    );
    t.equal(p.one('inc-done-notice')!.props.role, 'status', 'announced');
    t.equal(
      p.text('inc-done-body'),
      fill(en()['invoiceNowConfirm.done.business'], {
        number: '202612345A',
        count: 9,
      }),
      'what was stored, on how many'
    );
    t.equal(p.byTest('inc-done-item').length, 9, 'the nine named');
    t.equal(
      p.text('inc-remaining'),
      fill(en()['invoiceNowConfirm.done.remaining'], { count: 5 }),
      'five still need it'
    );
    t.equal(p.byTest('inc-doc').length, 5, 'the five, listed');
    t.deepEqual(
      p.byTest('inc-doc-tick').map((n) => n.props.checked),
      [true, false, false, false, false],
      'verifier v2 S3-1: the purchases left out stay unticked (never armed with the number just declined for them); the new sale, of the same name, ticked'
    );
    t.equal(
      p.text('inc-summary'),
      fill(en()['invoiceNowConfirm.summary.businessOne'], {
        number: '202612345A',
      }),
      'one ready for the next press'
    );
    t.equal(
      byId(p, 'inc-number')?.props.value,
      '202612345A',
      'the number kept'
    );
    t.notOk(p.one('inc-lead'), 'the lead said once');
    t.equal(reads.length, 2, 'read again after saving');
  } finally {
    p.unmount();
  }
  const q = await open(
    [OI_SUPPLIER, OI_EMPTY],
    undefined,
    'Tanjong Packaging (sample)'
  );
  try {
    await change(q.one('inc-choice-individual'));
    await type(q, 'inc-reason', 'Sole proprietor, no UEN on the invoices');
    t.equal(
      q.text('inc-summary'),
      fill(en()['invoiceNowConfirm.summary.individual'], { count: 3 }),
      'an individual: no number'
    );
    await submit(q);
    t.deepEqual(
      [
        posts[0].invoiceNowLegacyIdentity.legalRegistrationNumber,
        posts[0].invoiceNowLegacyIdentity.isIndividual,
      ],
      [null, true],
      'sent as an individual, no number'
    );
    t.equal(
      q.text('inc-done-body'),
      fill(en()['invoiceNowConfirm.done.individual'], { count: 3 }),
      'stored as an individual’s'
    );
    t.equal(
      q.text('inc-back'),
      en()['invoiceNowConfirm.backToF5'],
      'Back to the GST F5 return'
    );
    t.notOk(q.one('inc-form'), 'no form left');
    t.notOk(q.one('inc-empty'), 'not the empty state');
    await q.click('inc-back');
    t.equal(q.route().name, 'gst-f5-return', 'to the F5');
  } finally {
    q.unmount();
  }
});

test('lic 5 (S2-1): confirmed meanwhile: read again, the gone named, entries kept', async (t) => {
  asOwner();
  const less: OlderIdentityView = {
    ...OI_BOTH,
    // A purchase of the same name as a sale that went (S4-4): matched by
    // schema and name, the sale is still named gone.
    documents: [
      ...OI_BOTH.documents.slice(2),
      {
        ...OI_BOTH.documents[OI_BOTH.documents.length - 1],
        name: 'SINV-1001',
      },
    ],
    documentsToList: 12,
  };
  const refusal = new ApiError(
    422,
    'BUSINESS_RULE_VIOLATION',
    'invoiceNowLegacyIdentity.documents: SINV-1001: choose a posted invoice of this party without a legal identity or prepared file.',
    { field: 'invoiceNowLegacyIdentity.documents' }
  );
  const p = await open([OI_BOTH, less], () => refusal);
  try {
    await business(p);
    await submit(p);
    t.equal(reads.length, 2, 'the list read again');
    t.equal(
      p.text('inc-dropped'),
      fill(en()['invoiceNowConfirm.dropped'], {
        numbers: 'SINV-1001, SINV-1002',
      }),
      'the two gone, named; nothing saved'
    );
    t.equal(p.one('inc-dropped')!.props.role, 'alert', 'announced');
    t.notOk(p.one('inc-done'), 'nothing claimed done');
    t.equal(
      byId(p, 'inc-number')?.props.value,
      '202612345A',
      'the number kept'
    );
    t.equal(
      byId(p, 'inc-reason')?.props.value,
      'Checked against the original invoices',
      'the reason kept'
    );
    t.equal(
      p.text('inc-summary'),
      fill(en()['invoiceNowConfirm.summary.business'], {
        number: '202612345A',
        count: 12,
      }),
      'the rest, ready to confirm again'
    );
    t.notOk(p.one('inc-error'), 'no raw refusal shown');
  } finally {
    p.unmount();
  }
});

test('lic 6: a number the server refuses: at the number; other refusals in an alert', async (t) => {
  asOwner();
  const p = await open(
    [OI_BOTH],
    () =>
      new ApiError(
        400,
        'VALIDATION_ERROR',
        'invoiceNowLegacyIdentity.legalRegistrationNumber: too long',
        {
          field: 'invoiceNowLegacyIdentity.legalRegistrationNumber',
        }
      )
  );
  try {
    await business(p);
    await submit(p);
    t.deepEqual(errors(p), ['incNumber'], 'at the number');
    t.equal(
      flat(p.byTest('field-error')[0]),
      en()['invoiceNowConfirm.error.number'],
      'in the page’s words'
    );
  } finally {
    p.unmount();
  }
  const q = await open(
    [OI_BOTH],
    () =>
      new ApiError(
        422,
        'BUSINESS_RULE_VIOLATION',
        'company: Older InvoiceNow identities can be confirmed only for Singapore.',
        {
          field: 'company',
        }
      )
  );
  try {
    await business(q);
    await submit(q);
    t.ok(
      q.text('inc-error').includes('only for Singapore'),
      'the refusal, shown'
    );
    t.notOk(q.one('inc-done'), 'nothing done');
  } finally {
    q.unmount();
  }
});

test('lic 7 (S2-2): more than 200: the oldest 200 listed and ticked, the rest said', async (t) => {
  asOwner();
  const p = await open([OI_MANY]);
  try {
    t.equal(
      p.text('inc-more'),
      fill(en()['invoiceNowConfirm.more'], { count: 37 }),
      '37 after these'
    );
    await change(p.one('inc-choice-individual'));
    await type(p, 'inc-reason', 'Private customers');
    t.equal(
      p.text('inc-summary'),
      fill(en()['invoiceNowConfirm.summary.individual'], { count: 200 }),
      'never more than 200'
    );
    t.equal(
      p.text('inc-party-now'),
      fill(en()['invoiceNowConfirm.partyNow'], {
        value: en()['invoiceNowConfirm.partyNowIndividual'],
      }),
      'an individual on the party now'
    );
    t.notOk(p.one('inc-side-sales'), 'one side: no sub-heads');
  } finally {
    p.unmount();
  }
});

test('lic 8: nothing left: said, with Back; a failed read: the error', async (t) => {
  asOwner();
  const p = await open([OI_EMPTY], undefined, 'Tanjong Packaging (sample)');
  try {
    t.equal(
      flat(p.one('inc-empty')).startsWith(
        fill(en()['invoiceNowConfirm.empty'], { party: OI_EMPTY.party.name })
      ),
      true,
      'nothing left, by name'
    );
    t.ok(p.one('inc-back'), 'Back');
    t.notOk(p.one('inc-form'), 'no form');
  } finally {
    p.unmount();
  }
  const q = await open([
    new ApiError(404, 'NOT_FOUND', 'party: Choose an existing party.', {
      field: 'party',
    }),
  ]);
  try {
    t.ok(
      flat(q.root).includes('Choose an existing party.'),
      'the refusal, shown'
    );
    t.notOk(q.one('inc-form'), 'no form');
  } finally {
    q.unmount();
  }
});

test('lic 9 (S3-3): leaving and coming back keeps the entries', async (t) => {
  asOwner();
  const p = await open([OI_BOTH]);
  await business(p, 'T26LL0001A');
  await change(byId(p, 'inc-doc-0'), false);
  p.unmount();
  const q = await open([OI_BOTH], undefined, undefined, true);
  try {
    t.equal(byId(q, 'inc-number')?.props.value, 'T26LL0001A', 'the number');
    t.equal(
      byId(q, 'inc-reason')?.props.value,
      'Checked against the original invoices',
      'the reason'
    );
    t.equal(byId(q, 'inc-doc-0')?.props.checked, false, 'the untick');
    t.equal(
      q.text('inc-summary'),
      fill(en()['invoiceNowConfirm.summary.business'], {
        number: 'T26LL0001A',
        count: 12,
      }),
      'twelve'
    );
  } finally {
    q.unmount();
  }
  const other = await open(
    [OI_SUPPLIER],
    undefined,
    'Tanjong Packaging (sample)',
    true
  );
  try {
    t.equal(byId(other, 'inc-number'), null, 'another party starts empty');
  } finally {
    other.unmount();
  }
});

test('lic 10: the owner’s only; the route maps ?party=; the words in en, vi and pl', async (t) => {
  asOwner();
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const cred =
    require('../src/lib/credentials') as typeof import('../src/lib/credentials');
  t.ok(cred.OWNER_PAGES.has('invoicenow-confirm'), 'an owner page');
  t.notOk(cred.VIEWER_PAGES.has('invoicenow-confirm'), 'not a viewer’s');
  t.equal(
    cred.redirectFor('approver', true, 'invoicenow-confirm'),
    'home',
    'a named approver: home'
  );
  t.equal(
    cred.redirectFor('viewer', false, 'invoicenow-confirm'),
    cred.VIEWER_HOME,
    'a viewer: their home'
  );
  const router = fs.readFileSync(path.join(src, 'router.ts'), 'utf8');
  t.ok(
    /path: '\/invoicenow\/confirm',\s*name: 'invoicenow-confirm',\s*component: InvoiceNowConfirm,\s*props: confirmRouteProps,/.test(
      router
    ),
    'the path the lane links to, its props from the query'
  );
  t.deepEqual(
    confirmRouteProps({ query: { party: 'P 1' } }),
    { party: 'P 1' },
    '?party= → the party'
  );
  t.deepEqual(confirmRouteProps({ query: {} }), { party: '' }, 'none: empty');
  t.deepEqual(
    confirmRouteProps({ query: { party: ['a', 'b'] } }),
    { party: '' },
    'twice: none'
  );
  const keys = Object.keys(en()).filter((k) =>
    k.startsWith('invoiceNowConfirm.')
  );
  t.ok(keys.length >= 30, `${keys.length} keys`);
  for (const lang of ['vi', 'pl'] as const) {
    const w = words(lang);
    t.deepEqual(
      keys.filter((k) => !w[k]),
      [],
      `${lang}: every key`
    );
    t.deepEqual(
      keys.filter((k) => w[k] === en()[k] && !/^(UEN|Confirm)$/.test(w[k])),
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
  const p = await open([OI_BOTH]);
  try {
    t.equal(
      p.text('inc-lead'),
      words('vi')['invoiceNowConfirm.lead'],
      'vi: the page in Vietnamese'
    );
  } finally {
    p.unmount();
  }
});

test('lic 11 (PUX as-built S2-2): the header link steps back to the F5 period the owner came from', async (t) => {
  asOwner();
  reads = [];
  posts = [];
  confirmKept.clear();
  const F5 = '/gst-f5-return?from=2026-04-01&to=2026-06-30';
  const p = await mountPage(FORM, {
    props: { party: 'Marina Bay Provisions (sample)' },
    route: F5,
    mocks: mocks([OI_BOTH]),
  });
  try {
    // What the browser's history holds after the F5 pushed this page (a
    // memory history keeps no state of its own).
    (p.router.options.history as unknown as { state: unknown }).state = {
      back: F5,
    };
    await p.push(
      '/invoicenow/confirm?party=Marina%20Bay%20Provisions%20(sample)'
    );
    const link = p.one('page-back');
    t.ok(
      String(link?.props.href).endsWith(F5),
      `the link is the F5's own address, its period with it: ${String(
        link?.props.href
      )}`
    );
    await (link!.props.onClick as (e: unknown) => unknown)({
      preventDefault() {},
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      button: 0,
    });
    for (let i = 0; i < 6; i++) await settle(2);
    t.equal(
      p.route().fullPath,
      F5,
      'a step back to the same period, not a bare F5'
    );
  } finally {
    (p.router.options.history as unknown as { state: unknown }).state = {};
    p.unmount();
  }
  const q = await open([OI_BOTH]);
  try {
    t.ok(
      String(q.one('page-back')?.props.href).endsWith('/gst-f5-return'),
      'opened from elsewhere: the F5 itself'
    );
  } finally {
    q.unmount();
  }
});

test('lic 12 (PUX as-built S2-1, S3-1..3, S4-1, S4-2): rows, labels, focus, the refusal line, error links', async (t) => {
  asOwner();
  const vue = fs.readFileSync(FORM, 'utf8');
  t.notOk(
    /class="[^"]*(-\[|min-h-11)/.test(vue),
    'no Tailwind class this build lacks (arbitrary values, min-h-11): the row is plain CSS'
  );
  t.ok(
    /grid-template-columns: minmax\(0, 1fr\) auto minmax\(6\.5rem, auto\)/.test(
      vue
    ),
    'wide rows: number, date and total in their columns'
  );
  const focused: string[] = [];
  const doc = (globalThis as Any).document;
  const p = await open([OI_BOTH]);
  const was = doc.getElementById;
  doc.getElementById = (id: string) => ({
    focus: () => void focused.push(id),
  });
  try {
    const tick = p.byTest('inc-doc-tick')[0];
    const id = String(tick.props.id);
    t.deepEqual(
      [
        p.byTest('inc-doc-date')[0].parent?.tag,
        p.byTest('inc-doc-date')[0].parent?.props.for,
      ],
      ['label', id],
      'S3-1: the date (and the total beside it) label the tick'
    );
    t.deepEqual(
      [
        p.byTest('inc-doc-total')[0].tag,
        p.byTest('inc-doc-total')[0].props.for,
      ],
      ['label', id],
      'the wide total too'
    );
    t.equal(
      tick.props['aria-label'],
      OI_BOTH.documents[0].name,
      'the tick named by its number'
    );
    await p.click('inc-show-all');
    t.deepEqual(
      focused,
      ['inc-doc-10'],
      'S3-2: Show all → the first row it showed'
    );
    t.equal(p.one('inc-show-all'), null, 'Show all gone');
    focused.length = 0;
    await submit(p);
    t.equal(
      byId(p, 'inc-reason')?.props['aria-describedby'],
      'inc-reason-error',
      'S4-2: the reason described by its error'
    );
    t.equal(
      byId(p, 'inc-reason-error')?.props['data-field'],
      'incReason',
      'which is there'
    );
    t.equal(
      p.one('inc-choice')?.props['aria-describedby'],
      'inc-choice-error',
      'the choice too'
    );
    await change(p.one('inc-choice-business'));
    await submit(p);
    t.equal(
      byId(p, 'inc-number')?.props['aria-describedby'],
      'inc-number-hint inc-number-error',
      'the number: its hint and its error'
    );
  } finally {
    doc.getElementById = was;
    p.unmount();
  }
  // S3-3: the refused press drawn as a warning; S4-1: the page's words when nothing dropped.
  const refusal = new ApiError(
    422,
    'BUSINESS_RULE_VIOLATION',
    'invoiceNowLegacyIdentity.documents: SINV-1001: choose a posted invoice of this party without a legal identity or prepared file.',
    { field: 'invoiceNowLegacyIdentity.documents' }
  );
  const q = await open(
    [
      OI_BOTH,
      {
        ...OI_BOTH,
        documents: OI_BOTH.documents.slice(1),
        documentsToList: 12,
      },
    ],
    () => refusal
  );
  try {
    await business(q);
    await submit(q);
    t.equal(
      q.one('inc-dropped')?.props['data-tone'],
      'warn',
      'S3-3: a warning, not a plain line'
    );
  } finally {
    q.unmount();
  }
  const r = await open([OI_BOTH, OI_BOTH], () => refusal);
  try {
    await business(r);
    await submit(r);
    t.equal(
      r.text('inc-error'),
      en()['invoiceNowConfirm.error.notSaved'],
      'S4-1: nothing dropped: the page’s own words, not the server’s'
    );
    t.notOk(
      r.text('inc-error').includes('BUSINESS_RULE_VIOLATION'),
      'no code shown'
    );
  } finally {
    r.unmount();
  }
});

test('lic 13 (verifier v3 S4-1): Show all focuses the first new row as drawn, sales above purchases', async (t) => {
  asOwner();
  const day = (n: number) => `2026-03-${String(n).padStart(2, '0')}`;
  const doc = (side: 'sales' | 'purchase', n: number) => ({
    schemaName:
      side === 'sales'
        ? ('SalesInvoice' as const)
        : ('PurchaseInvoice' as const),
    name: `${side === 'sales' ? 'SINV' : 'PINV'}-${n}`,
    side,
    isReturn: false,
    date: day(n),
    total: '100.00',
    currency: 'SGD',
  });
  // The server's order: oldest first across both sides. The first ten are
  // six sales and four purchases; then a purchase (day 11), then a sale
  // (day 12), which the page draws above every purchase.
  const dated: OlderIdentityView = {
    ...OI_BOTH,
    documents: [
      ...[1, 2, 3, 4, 5, 6].map((n) => doc('sales', n)),
      ...[7, 8, 9, 10, 11].map((n) => doc('purchase', n)),
      doc('sales', 12),
    ],
    documentsToList: 12,
  };
  const focused: string[] = [];
  const g = (globalThis as Any).document;
  const p = await open([dated]);
  const was = g.getElementById;
  g.getElementById = (id: string) => ({ focus: () => void focused.push(id) });
  try {
    await p.click('inc-show-all');
    t.deepEqual(
      focused,
      ['inc-doc-11'],
      'SINV-12, drawn first of the two new rows'
    );
    t.deepEqual(
      p.byTest('inc-doc-link').map(flat).slice(5, 8),
      ['SINV-6', 'SINV-12', 'PINV-7'],
      'SINV-12 drawn under the sales, above the purchases'
    );
  } finally {
    g.getElementById = was;
    p.unmount();
  }
});

test('gstn 1: the GST field: in the business branch, only with sales listed', async (t) => {
  asOwner();
  const p = await open([OI_BOTH]);
  try {
    t.equal(byId(p, 'inc-gst'), null, 'nothing chosen: no GST field');
    await change(p.one('inc-choice-individual'));
    t.equal(byId(p, 'inc-gst'), null, 'an individual: no GST field');
    await change(p.one('inc-choice-business'));
    t.ok(byId(p, 'inc-gst'), 'a business with sales listed: the field');
    t.equal(
      p.text('inc-gst-hint'),
      en()['invoiceNowConfirm.gstNumberHint'],
      'its hint'
    );
    t.equal(
      p.text('inc-gst-now'),
      fill(en()['invoiceNowConfirm.partyNowGst'], { value: 'M21234567K' }),
      'the party’s GST number now, said as what it is (PUX S3-2)'
    );
    t.equal(
      String(
        byId(p, 'inc-gst')!.props.modelValue ??
          byId(p, 'inc-gst')!.props.value ??
          ''
      ),
      '',
      'never filled in from the party'
    );
    t.equal(
      byId(p, 'inc-gst')!.props['aria-describedby'],
      'inc-gst-hint inc-gst-now',
      'the hint and the party’s number describe it'
    );
    t.equal(
      String(byId(p, 'inc-gst')!.props.maxlength),
      '20',
      'at most 20 characters, the server’s limit (PUX S4-4)'
    );
  } finally {
    p.unmount();
  }
  const q = await open([OI_SUPPLIER], undefined, OI_SUPPLIER.party.id);
  try {
    await change(q.one('inc-choice-business'));
    t.equal(byId(q, 'inc-gst'), null, 'only purchases listed: no GST field');
  } finally {
    q.unmount();
  }
});

test('gstn 2: typed with both sides ticked: the line names the sales; sent uppercased; the done words', async (t) => {
  asOwner();
  const both = { ...OI_BOTH, documents: [], documentsToList: 0 };
  const p = await open([OI_BOTH, both], () => ({
    settings: {},
    changed: true,
    actionId: 'APA-0120',
    invoiceNowLegacyIdentityRequest: {
      changed: true,
      actionId: 'APA-0120',
      actionIds: ['APA-0120', 'APA-0121'],
      confirmed: [],
      identity: { legalRegistrationNumber: '202612345A', isIndividual: false },
      gstRegistrationNumber: 'M21234567K',
    },
  }));
  try {
    await business(p);
    await type(p, 'inc-gst', ' m21234567k ');
    t.equal(
      p.text('inc-summary'),
      fill(en()['invoiceNowConfirm.summary.businessGstSome'], {
        number: '202612345A',
        count: 13,
        gst: 'M21234567K',
        sales: 9,
      }),
      'the UEN on all 13, the GST number on the 9 sales, as stored'
    );
    await submit(p);
    t.equal(posts.length, 1, 'one call');
    t.equal(
      posts[0].invoiceNowLegacyIdentity.gstRegistrationNumber,
      'M21234567K',
      'sent trimmed and uppercased'
    );
    t.equal(
      p.text('inc-done-body'),
      fill(en()['invoiceNowConfirm.done.businessGstSome'], {
        number: '202612345A',
        count: 13,
        gst: 'M21234567K',
        sales: 9,
      }),
      'done: the UEN on all, the GST number on the sales'
    );
  } finally {
    p.unmount();
  }
});

test('gstn 3: only sales ticked: the GST number on all; only purchases: not sent, not said', async (t) => {
  asOwner();
  const p = await open([OI_BOTH]);
  try {
    await business(p);
    await type(p, 'inc-gst', 'M21234567K');
    await p.click('inc-show-all');
    const purchases = OI_BOTH.documents
      .map((d, i) => (d.side === 'purchase' ? i : -1))
      .filter((i) => i >= 0);
    for (const i of purchases) await change(byId(p, `inc-doc-${i}`), false);
    t.equal(
      p.text('inc-summary'),
      fill(en()['invoiceNowConfirm.summary.businessGst'], {
        number: '202612345A',
        count: 9,
        gst: 'M21234567K',
      }),
      'nine sales: both numbers on all of them'
    );
    for (const i of purchases) await change(byId(p, `inc-doc-${i}`), true);
    for (const [i, d] of OI_BOTH.documents.entries())
      if (d.side === 'sales') await change(byId(p, `inc-doc-${i}`), false);
    t.equal(
      p.text('inc-summary'),
      `${fill(en()['invoiceNowConfirm.summary.business'], {
        number: '202612345A',
        count: 4,
      })} ${en()['invoiceNowConfirm.summary.gstNoSales']}`,
      // Sweep 12-19 (gstn FU 10): and that the typed GST number isn't stored.
      'four purchases: the UEN only, and the GST number not stored this time'
    );
    await submit(p);
    t.equal(posts.length, 1, 'one call');
    t.notOk(
      'gstRegistrationNumber' in posts[0].invoiceNowLegacyIdentity,
      'no GST number sent without a sale'
    );
  } finally {
    p.unmount();
  }
});

test('gstn 4: a GST number the server refuses: at its field, in the page’s words', async (t) => {
  asOwner();
  const p = await open(
    [OI_BOTH],
    () =>
      new ApiError(
        400,
        'VALIDATION_ERROR',
        'invoiceNowLegacyIdentity.gstRegistrationNumber: must be at most 20 characters',
        { field: 'invoiceNowLegacyIdentity.gstRegistrationNumber' }
      )
  );
  try {
    await business(p);
    await type(p, 'inc-gst', 'M21234567K');
    await submit(p);
    t.deepEqual(errors(p), ['incGst'], 'at the GST number');
    t.equal(
      flat(p.byTest('field-error')[0]),
      en()['invoiceNowConfirm.error.gst'],
      'in the page’s words'
    );
    t.equal(byId(p, 'inc-gst')!.props['aria-invalid'], true, 'marked');
    t.equal(
      byId(p, 'inc-gst')!.props['aria-describedby'],
      'inc-gst-hint inc-gst-error inc-gst-now',
      'the error right after the hint, before the party’s number (PUX S4-2)'
    );
    t.notOk(p.one('inc-done'), 'nothing done');
    await type(p, 'inc-gst', 'M21234567X');
    t.deepEqual(errors(p), [], 'retyped: the refusal goes (PUX S4-3)');
    t.equal(byId(p, 'inc-gst')!.props['aria-invalid'], false, 'unmarked');
  } finally {
    p.unmount();
  }
});

test('gstn 6 (PUX S3-1): a hyphenated number reads whole where shown, and is sent as typed', async (t) => {
  asOwner();
  const p = await open([{ ...OI_BOTH, gstNumber: 'M2-1234567-K' }]);
  try {
    await business(p, '2026-12345A');
    await type(p, 'inc-gst', 'm2-1234567-k');
    t.equal(
      p.text('inc-summary'),
      fill(en()['invoiceNowConfirm.summary.businessGstSome'], {
        number: '2026-12345A',
        count: 13,
        gst: 'M2-1234567-K',
        sales: 9,
      }),
      'the line above Confirm: both numbers as typed'
    );
    const whole = (id: string) =>
      allNodes(p.one(id)!)
        .filter((n) => /whitespace-nowrap/.test(String(n.props.class ?? '')))
        .map((n) => textOf(n));
    t.deepEqual(
      whole('inc-summary').sort(),
      ['2026-12345A', 'M2-1234567-K'],
      'each on one line, its hyphens the typed ones, so a copy is the number (issue 169)'
    );
    t.equal(
      p.text('inc-gst-now'),
      fill(en()['invoiceNowConfirm.partyNowGst'], {
        value: 'M2-1234567-K',
      }),
      'the party’s number too'
    );
    t.deepEqual(whole('inc-gst-now'), ['M2-1234567-K'], 'whole there too');
    await submit(p);
    t.equal(
      posts[0].invoiceNowLegacyIdentity.gstRegistrationNumber,
      'M2-1234567-K',
      'sent with plain hyphens'
    );
    t.equal(
      posts[0].invoiceNowLegacyIdentity.legalRegistrationNumber,
      '2026-12345A',
      'the UEN too'
    );
  } finally {
    p.unmount();
  }
});

test('sweep 12-19 (inf0 FU 7): the number takes no more than the server does (100)', (t) => {
  const form = fs.readFileSync(
    path.join(__dirname, '../src/components/InvoiceNowConfirmForm.vue'),
    'utf8'
  );
  const server = fs.readFileSync(
    path.join(__dirname, '../../agent-tools/approverHttp.ts'),
    'utf8'
  );
  t.match(
    server,
    /legalRegistrationNumber: s\.nullable\(s\.string\(\{ min: 1, max: 100 \}\)\)/,
    'the settings route takes up to 100'
  );
  t.match(
    form,
    /id="inc-number"\s+v-model="entries\.number"\s+autocomplete="off"\s+maxlength="100"/,
    'and the field up to 100, so the server never refuses its length'
  );
  t.end();
});

test('gstn 5: the words: what is sent, each variant, in en, vi and pl', (t) => {
  const sale = { side: 'sales' as const };
  const buy = { side: 'purchase' as const };
  t.equal(gstToSend('business', ' m2 ', [sale, buy]), 'M2', 'trimmed, upper');
  t.equal(gstToSend('business', 'M2', [buy]), null, 'no sale ticked: none');
  t.equal(gstToSend('individual', 'M2', [sale]), null, 'an individual: none');
  t.equal(gstToSend('business', '  ', [sale]), null, 'empty: none');
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const w = words(lang);
    const tr = (k: string, p: Record<string, string | number> = {}) =>
      fill(w[k], p);
    const id = { legalRegistrationNumber: 'U1', isIndividual: false };
    t.equal(
      summaryWords(tr, 'business', 'U1', 1, 'G1', 1),
      fill(w['invoiceNowConfirm.summary.businessGstOne'], {
        number: 'U1',
        gst: 'G1',
      }),
      `${lang}: one sale`
    );
    // Sweep 12-19 (gstn FU 10, Product/UX S4-1): a typed GST number with
    // only purchases ticked: the line says it isn't stored this time.
    t.equal(
      summaryWords(tr, 'business', 'U1', 2, null, 0, 'G1'),
      `${fill(w['invoiceNowConfirm.summary.business'], {
        number: 'U1',
        count: 2,
      })} ${w['invoiceNowConfirm.summary.gstNoSales']}`,
      `${lang}: purchases only, a GST number typed`
    );
    t.equal(
      summaryWords(tr, 'business', 'U1', 2, null, 0, ''),
      fill(w['invoiceNowConfirm.summary.business'], { number: 'U1', count: 2 }),
      `${lang}: purchases only, none typed: no clause`
    );
    t.equal(
      doneWords(tr, id, 3, 'G1', 3),
      fill(w['invoiceNowConfirm.done.businessGst'], {
        number: 'U1',
        gst: 'G1',
        count: 3,
      }),
      `${lang}: done on all`
    );
    t.equal(
      doneWords(tr, id, 1, 'G1', 1),
      fill(w['invoiceNowConfirm.done.businessGstOne'], {
        number: 'U1',
        gst: 'G1',
      }),
      `${lang}: done on one`
    );
    t.equal(
      doneWords(tr, id, 3, null, 0),
      fill(w['invoiceNowConfirm.done.business'], { number: 'U1', count: 3 }),
      `${lang}: no GST number: the words as before`
    );
    for (const k of [
      'summary.businessGst',
      'summary.businessGstOne',
      'summary.businessGstSome',
      'done.businessGst',
      'done.businessGstOne',
      'done.businessGstSome',
    ]) {
      const v = w[`invoiceNowConfirm.${k}`];
      t.ok(
        v.includes('{gst}') &&
          v.includes('{number}') &&
          (!k.endsWith('Some') || v.includes('{sales}')) &&
          (k.endsWith('One') || v.includes('{count}')),
        `${lang}: ${k} has its placeholders`
      );
    }
    for (const k of [
      'gstNumber',
      'gstNumberHint',
      'error.gst',
      'partyNowUen',
      'partyNowGst',
    ])
      t.ok(
        w[`invoiceNowConfirm.${k}`] &&
          (lang === 'en' ||
            w[`invoiceNowConfirm.${k}`] !== en()[`invoiceNowConfirm.${k}`]),
        `${lang}: ${k} in its own words`
      );
  }
  t.end();
});

const classes = (n: TestNode | null | undefined) =>
  String(n?.props.class ?? '').split(/\s+/);
/**
 * An element's inline style declarations whose property matches `key`, as
 * "style <property>: <value>" (as in testInvoiceNowReadinessUi120): a
 * static style="…" or a bound :style string, or a bound :style object
 * (kebab or camel keys); an empty value sets nothing.
 */
const styleOf = (x: TestNode, key: RegExp): string[] => {
  const s = x.props.style;
  const pairs: [string, string][] =
    typeof s === 'string'
      ? s
          .split(';')
          .map((d) => d.trim())
          .filter((d) => d)
          .map((d) => {
            const at = d.indexOf(':');
            return at < 0
              ? [d, '']
              : [d.slice(0, at).trim(), d.slice(at + 1).trim()];
          })
      : s && typeof s === 'object'
      ? Object.entries(s as Record<string, unknown>)
          .filter(([, v]) => v != null && v !== '')
          .map(([k, v]) => [k, String(v)])
      : [];
  return pairs.filter(([k]) => key.test(k)).map(([k, v]) => `style ${k}: ${v}`);
};
/**
 * Issue 120 (as in testInvoiceNowReadinessUi120): what would keep an
 * element from wrapping: a nowrap class (whitespace- or text-), truncate
 * (nowrap too), a whitespace-pre* class, or an inline white-space,
 * text-wrap or text-wrap-mode style. Issue 120 (L43, the L42 verifier's
 * V01): also what would split its words anywhere, `break-all` or an
 * inline word-break: break-all.
 */
const wrapStops = (x: TestNode): string[] => [
  ...classes(x).filter((c) =>
    /nowrap|(^|[:!])(truncate$|whitespace-pre|break-all$)/.test(c)
  ),
  ...styleOf(x, /^(white-?space|text-?wrap(-?mode)?)$/i),
  ...styleOf(x, /^word-?break$/i).filter((d) => /:\s*break-all$/i.test(d)),
];
/**
 * Issue 120 (L43, the L42 verifier's V13 and V14): a width class that
 * keeps an element as wide as its longest word or its whole text.
 */
const widthStops = (x: TestNode): string[] =>
  classes(x).filter((c) => /(^|[:!])(min-w-max|w-max|max-w-min)$/.test(c));

test('lic 14 (issue 120 L42): a credit note’s mark is an inline-block no wider than the line, after a plain space outside it, last in its line, still labelling its tick: it moves whole under its number when it fits a line and wraps among its own words only when wider; nothing from the row down to it keeps it from wrapping; en, vi and pl', async (t) => {
  const fake = (props: Record<string, unknown>): TestNode => ({
    kind: 'element',
    tag: 'span',
    text: '',
    props,
    children: [],
    parent: null,
  });
  t.deepEqual(
    [
      { class: 'link whitespace-nowrap' },
      { class: 'text-nowrap sm:truncate' },
      { class: 'md:whitespace-pre-line' },
      { style: 'color: red; white-space: nowrap' },
      { style: 'text-wrap-mode:nowrap' },
      { style: { whiteSpace: 'nowrap' } },
      { style: { textWrap: 'nowrap' } },
      { style: { 'text-wrap-mode': 'nowrap' } },
      { style: { textWrap: '', whiteSpace: null } },
      { class: 'inline-block max-w-full' },
      { class: 'break-all' },
      { class: 'sm:break-all' },
      { style: 'word-break: break-all' },
      { style: { wordBreak: 'break-all' } },
      { style: { 'word-break': 'break-all' } },
      { class: 'break-words', style: { wordBreak: 'normal' } },
    ].map((props) => wrapStops(fake(props))),
    [
      ['whitespace-nowrap'],
      ['text-nowrap', 'sm:truncate'],
      ['md:whitespace-pre-line'],
      ['style white-space: nowrap'],
      ['style text-wrap-mode: nowrap'],
      ['style whiteSpace: nowrap'],
      ['style textWrap: nowrap'],
      ['style text-wrap-mode: nowrap'],
      [],
      [],
      ['break-all'],
      ['sm:break-all'],
      ['style word-break: break-all'],
      ['style wordBreak: break-all'],
      ['style word-break: break-all'],
      [],
    ],
    'the check refuses nowrap, truncate and whitespace-pre* classes and inline white-space, text-wrap and text-wrap-mode styles (string, camel or kebab), and (L43) break-all by class or word-break style; the mark’s own classes, break-words and word-break: normal pass'
  );
  t.deepEqual(
    [
      { class: 'min-w-max' },
      { class: 'sm:w-max' },
      { class: 'max-w-min' },
      { class: 'inline-block max-w-full min-w-0 w-full' },
    ].map((props) => widthStops(fake(props))),
    [['min-w-max'], ['sm:w-max'], ['max-w-min'], []],
    'the width check (L43) refuses min-w-max, w-max and max-w-min; the mark’s own classes and other widths pass it'
  );
  // L43 (the L42 verifier's V12 and V31): the component's own style block
  // sets nothing that would keep a line from wrapping or split its words:
  // no white-space, text-wrap*, word-break, or a min-width of max-content,
  // min-content or fit-content (its min-width: 0 is what lets it shrink).
  // Issue 120 (sweep 3, W50): every style block is read, not only the
  // first: a second block could set the same.
  const css = [
    ...fs
      .readFileSync(FORM, 'utf8')
      .matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g),
  ]
    .map((m) => m[1])
    .join('\n');
  t.deepEqual(
    [
      /\.inc-doc-cols\s*\{/.test(css),
      css.match(
        /\b(white-space|text-wrap[\w-]*|word-break)\s*:[^;}]*|\bmin-width\s*:\s*(max-content|min-content|fit-content)\b/gi
      ),
    ],
    [true, null],
    'the style blocks (read: one has .inc-doc-cols) set no white-space, text-wrap*, word-break or min-width: max-content, min-content or fit-content'
  );
  const label = (x: TestNode) =>
    String(x.props['data-test'] ?? (classes(x)[0] || x.tag));
  const hex = (s: string) =>
    s
      ? `U+${s
          .codePointAt(s.length - 1)!
          .toString(16)
          .toUpperCase()
          .padStart(4, '0')}`
      : '';
  const row = (r: TestNode) => {
    const under = (n: TestNode, test: string) =>
      allNodes(n).filter((x) => x.props['data-test'] === test);
    const marks = under(r, 'inc-doc-mark');
    const m = marks[0];
    const line = allNodes(r).find((x) => x.tag === 'p')!;
    // The <p>'s nodes in order: those before the mark and those after it
    // (the mark's own nodes left out).
    const inMark = new Set(allNodes(m));
    const list = allNodes(line);
    const at = list.indexOf(m);
    const before = list
      .slice(0, Math.max(at, 0))
      .filter((x) => x.kind === 'text')
      .map((x) => x.text)
      .join('');
    const after = list
      .slice(at < 0 ? list.length : at)
      .filter((x) => !inMark.has(x))
      .filter((x) => x.kind !== 'text' || x.text !== '')
      .map((x) => (x.kind === 'text' ? JSON.stringify(x.text) : label(x)));
    // From the row down to the mark, and inside it: white-space and
    // text-wrap are inherited.
    const up: TestNode[] = [];
    for (let x = m.parent; x; x = x.parent) {
      up.unshift(x);
      if (x === r) break;
    }
    const path = [...up, ...allNodes(m)].filter((x) => x.kind === 'element');
    const link = under(r, 'inc-doc-link')[0];
    return [
      flat(link ?? null),
      // L43 (the L42 verifier's V24): the number is kept whole.
      classes(link).includes('whitespace-nowrap'),
      marks.length,
      path.map(label),
      path.flatMap((x) => wrapStops(x).map((s) => `${label(x)}: ${s}`)),
      // L43 (V13, V14): nothing on the path as wide as its text.
      path.flatMap((x) => widthStops(x).map((s) => `${label(x)}: ${s}`)),
      // L43 (V07, V08, V13, V14, V23): the mark's classes exactly these,
      // and no inline display or width style.
      classes(m)
        .filter((c) => c)
        .sort(),
      styleOf(
        m,
        /^(display|(min-|max-)?width|(min-|max-)?inline-size|minWidth|maxWidth|(min|max)?InlineSize)$/i
      ),
      textOf(m),
      before,
      hex(before),
      textOf(line).includes('\u00a0'),
      after,
      m.tag,
      m.props.for,
      m.props.for === under(r, 'inc-doc-tick')[0]?.props.id,
      // Issue 120 (sweep 3, V20): the mark is read out, not hidden from a
      // screen reader.
      m.props['aria-hidden'] ?? null,
    ];
  };
  const seen: Any[] = [];
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    asOwner(lang);
    // A credit note on a sale (OI_BOTH) and on a purchase (OI_SUPPLIER).
    for (const view of [OI_BOTH, OI_SUPPLIER]) {
      const p = await open([view], undefined, view.party.name);
      try {
        seen.push(
          p
            .byTest('inc-doc')
            .filter((r) =>
              allNodes(r).some((x) => x.props['data-test'] === 'inc-doc-mark')
            )
            .map(row)
        );
      } finally {
        p.unmount();
      }
    }
  }
  asOwner();
  const PATH = ['inc-doc', 'inc-doc-cols', 'p', 'inc-doc-mark'];
  const marked = (name: string, w: string, id: string) => [
    name,
    true,
    1,
    PATH,
    [],
    [],
    ['inline-block', 'max-w-full'],
    [],
    w,
    `${name} `,
    'U+0020',
    false,
    [],
    'label',
    id,
    true,
    null,
  ];
  t.deepEqual(
    seen,
    (['en', 'vi', 'pl'] as Lang[]).flatMap((lang) => [
      [
        marked(
          'SRET-1001',
          words(lang)['docType.SalesInvoice.return'],
          'inc-doc-4'
        ),
      ],
      [
        marked(
          'PRET-2001',
          words(lang)['docType.PurchaseInvoice.return'],
          'inc-doc-1'
        ),
      ],
    ]),
    'each note’s mark, and only a note’s: one per row, a label right in the row’s <p>, after its number kept whole (whitespace-nowrap); nothing from the row down to it or inside it nowrap, truncate, whitespace-pre*, break-all or an inline white-space, text-wrap or word-break: break-all style, nor min-w-max, w-max or max-w-min; the mark’s classes exactly inline-block and max-w-full, with no inline display or width style, its words with no space inside; right before it, after the number, a plain space (U+0020, not U+00A0); nothing after it in the <p>; its for the row’s tick’s id; no aria-hidden on it'
  );
});

test('cleanup: signed out; the globals this spec added taken back', (t) =>
  takeBack(t, before, shared));
