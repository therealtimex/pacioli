/**
 * Task n99 (#172 follow-ups; Product/UX n99 ask 1; lead's OK): the Forms
 * 1099 page and the owner's form, the server mocked, synthetic data only
 * (shared rule 9).
 * - the page: the year, the preview, "Need a 1099" and "Below the
 *   threshold" as cards under 52 rem of content (S2-1), the TIN as its
 *   last four or "No TIN on file", the thresholds, the suppliers paid but
 *   not marked with Mark beside each; Print and CSV; the empty, no-table
 *   and not-US states;
 * - the owner: Change in its own column, named for the supplier; a named
 *   approver: no column, no Mark, the owner line;
 * - the form: Yes/No (No hides form, box and TIN), the form's boxes, the
 *   TIN a masked text input, not a password field (S2-2), autocomplete
 *   off; Save POSTs only what changed; a save rereads keeping the page,
 *   the notice at the top with focus (S3-1, S3-2); the TIN is never kept
 *   after Save, a refusal or Cancel (lead's Q1);
 * - lib: the body, the checks, the refusals.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  NOT_MARKED,
  payee1099Body,
  payeeRefusal,
  picksOf,
  picksProblem,
  thresholdRows,
  totalsRefusalKey,
} from '../src/lib/form1099';
import type { Form1099Totals, PayeeNow } from '../src/lib/form1099';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/Form1099.vue');
const FORM = path.join(src, 'components/Payee1099Form.vue');
const OWNER_TOKEN = 'synthetic-owner-key-n99';
const TIN = '912-34-5678';
const TIN_DIGITS = '912345678';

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
function as(who: 'owner' | 'approver', lang: Lang = 'en') {
  const s = ses();
  if (who === 'owner')
    s.signIn(OWNER_TOKEN, 'Sample Owner', 'approver', null, 'owner');
  else
    s.signIn(
      'synthetic-apc-n99',
      'Sample Bookkeeper',
      'approver',
      null,
      'apc-1'
    );
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-us', name: 'Sample US (sample)', currency: 'USD' },
    companyView: {
      companyName: 'Sample US',
      currency: 'USD',
      country: 'United States',
      organizationType: 'sole-proprietor',
    },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const w = (
  key: string,
  vars: Record<string, string | number> = {},
  lang: Lang = 'en'
) => words(lang)[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k]));
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

const payee = (o: Partial<Any>) => ({
  form: 'NEC',
  box: '1a',
  boxLabel: 'Nonemployee compensation',
  tinLast4: '6789',
  missingTin: false,
  threshold: '2000.00',
  total: '2400.00',
  payments: 3,
  refunds: '0.00',
  documents: [],
  ...o,
});
const TOTALS: Form1099Totals = {
  year: 2026,
  currency: 'USD',
  thresholds: {
    'MISC-10': { amount: '600.00', source: 'IRS' },
    'NEC-1a': { amount: '2000.00', source: 'IRS' },
  },
  reportable: [
    payee({ party: 'Ada Contractor (sample)' }),
    payee({
      party: 'Bo Counsel (sample)',
      form: 'MISC',
      box: '10',
      boxLabel: 'Gross proceeds paid to an attorney',
      tinLast4: null,
      missingTin: true,
      threshold: '600.00',
      total: '900.00',
      payments: 1,
    }),
  ],
  belowThreshold: [
    payee({
      party: 'Cy Designer (sample)',
      total: '-50.00',
      refunds: '50.00',
      payments: 0,
    }),
  ],
  nonPayeesPaid: ['Cleaner Co (sample)', 'Refunder Co (sample)'],
  nonPayeeTotals: [
    { party: 'Cleaner Co (sample)', total: '1450.00' },
    { party: 'Refunder Co (sample)', total: '-50.00' },
  ],
  warnings: [
    { code: 'TIN_MISSING', party: 'Bo Counsel (sample)', message: '' },
    { code: 'NEGATIVE_TOTAL', party: 'Cy Designer (sample)', message: '' },
  ],
  note: '',
} as Any;

let posts: Any[] = [];
let reads: Any[] = [];
let view: () => unknown = () => ({ form1099: TOTALS });
let answer: () => unknown = () => ({});
function mocks() {
  const api = {
    setApprovalSettings: async (_token: string, body: Any) => {
      posts.push(body);
      const out = answer();
      if (out instanceof Error) throw out;
      return out;
    },
    view: async (_token: string, name: string, query: Any) => {
      reads.push([name, query]);
      const out = view();
      if (out instanceof Error) throw out;
      return out;
    },
    partyNames: async () => ({
      settings: {},
      parties: { names: [], truncated: false },
    }),
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
  };
}
const savedAnswer = (party: string, after: Any) => ({
  settings: {},
  changed: true,
  actionId: 'APA-0410',
  payee1099Request: { party, changed: true, actionId: 'APA-0410', after },
});

let focused: string[] = [];
function watchFocus() {
  const doc = (globalThis as Any).document;
  const was = doc.getElementById;
  doc.getElementById = (id: string) => ({ focus: () => focused.push(id) });
  return () => (doc.getElementById = was);
}

async function page(who: 'owner' | 'approver' = 'owner', lang: Lang = 'en') {
  as(who, lang);
  posts = [];
  reads = [];
  return mountPage(PAGE, { mocks: mocks(), route: '/form-1099?year=2026' });
}
async function pick(p: { one(id: string): TestNode | null }, id: string) {
  const r = p.one(id);
  if (!r || typeof r.props.onChange !== 'function')
    throw new Error(`no radio ${id}`);
  (r.props.onChange as (e: unknown) => void)({ target: { checked: true } });
  await settle(2);
}
const inputOf = (root: TestNode, test: string) =>
  allNodes(root).find(
    (n) => n.tag === 'input' && n.props['data-test'] === test
  );
async function type(root: TestNode, test: string, value: string) {
  const input = inputOf(root, test);
  if (!input || typeof input.props.onInput !== 'function')
    throw new Error(`no input ${test}`);
  (input.props.onInput as (e: unknown) => void)({ target: { value } });
  await settle(2);
}
async function submit(p: { one(id: string): TestNode | null }) {
  await (p.one('p1099-form')!.props.onSubmit as (e: unknown) => unknown)({
    preventDefault() {},
  });
  await settle(8);
}
/** Every attribute value and text in the page: where a TIN could hide. */
const everything = (root: TestNode) =>
  allNodes(root)
    .map(
      (n) =>
        `${JSON.stringify(n.props, (_k, v) =>
          typeof v === 'function' ? undefined : v
        )} ${textOf(n)}`
    )
    .join('\n');

test('n99 1: the page: preview, the two tables, TIN as last four or missing, thresholds, unmarked with Mark; Print and CSV', async (t) => {
  const p = await page();
  t.deepEqual(
    reads[0],
    ['1099-totals', { year: '2026' }],
    'the year from the address'
  );
  t.equal(p.text('f1099-preview'), w('form1099.preview'));
  t.ok(p.one('f1099-print'), 'Print');
  t.equal(
    p.text('f1099-need').startsWith(w('form1099.need', { year: '2026' })),
    true,
    'Need a 1099 for 2026'
  );
  const table = p.one('f1099-need-table')!;
  t.ok(
    String(table.props.class).includes('tbl-cards-content'),
    'S2-1: cards while the content is under 52 rem'
  );
  t.notOk(
    String(table.props.class).includes('tbl-cards-wide'),
    'not tbl-cards-wide'
  );
  t.equal(
    p.text('f1099-tin-Ada Contractor (sample)'),
    w('form1099.tinEnding', { last4: '6789' })
  );
  t.equal(p.text('f1099-tin-Bo Counsel (sample)'), w('form1099.tinMissing'));
  t.ok(
    p.text('f1099-row-Bo Counsel (sample)').includes(
      w('form1099.formBox', {
        form: 'MISC',
        box: '10',
        label: 'Gross proceeds paid to an attorney',
      })
    ),
    'form and box in words'
  );
  t.ok(
    p.text('f1099-row-Ada Contractor (sample)').includes('2,400.00'),
    'the total, formatted'
  );
  t.equal(
    p.text('f1099-negative'),
    w('form1099.negative', { year: '2026' }),
    'a negative total said in its row'
  );
  t.deepEqual(
    p.byTest('f1099-thresholds')[0] &&
      allNodes(p.one('f1099-thresholds')!)
        .filter((n) => n.tag === 'li')
        .map(flat),
    [
      w('form1099.thresholdLine', {
        formBox: w('form1099.formBox', {
          form: 'NEC',
          box: '1a',
          label: 'Nonemployee compensation',
        }),
        amount: '2,000.00',
      }),
      w('form1099.thresholdLine', {
        formBox: w('form1099.formBox', {
          form: 'MISC',
          box: '10',
          label: 'Gross proceeds paid to an attorney',
        }),
        amount: '600.00',
      }),
    ],
    'the thresholds in form order'
  );
  t.equal(
    p.text('f1099-unmarked-paid-Cleaner Co (sample)'),
    w('form1099.paid', { amount: '1,450.00' }),
    'usu1: what an unmarked supplier was paid, beside its name'
  );
  t.deepEqual(
    [
      p.text('f1099-unmarked-negative-Refunder Co (sample)'),
      p.one('f1099-unmarked-negative-Cleaner Co (sample)'),
    ],
    [w('form1099.negative', { year: '2026' }), null],
    'verifier usu1 S4: refunds above what was paid are said, as in the tables'
  );
  const unmarked = allNodes(p.one('f1099-unmarked-Cleaner Co (sample)')!).find(
    (n) => String(n.props.class).includes('f1099-name')
  );
  t.deepEqual(
    ['w-full', 'sm:w-auto'].map((c) =>
      String(unmarked?.props.class).split(' ').includes(c)
    ),
    [true, true],
    'Product/UX usu1 S3-1: below 640 the name has its own line, so Mark stays in one place'
  );
  const widths = (id: string) =>
    allNodes(p.one(id)!)
      .filter((n) => n.tag === 'th')
      .map((n) => /f1099-w-\w+/.exec(String(n.props.class))?.[0] ?? null);
  t.deepEqual(
    [widths('f1099-need-table'), widths('f1099-below-table')],
    Array(2).fill([
      'f1099-w-name',
      'f1099-w-name',
      'f1099-w-tin',
      'f1099-w-count',
      'f1099-w-refunds',
      'f1099-w-total',
      'f1099-w-action',
    ]),
    'usu1: both tables take the same column widths, every column its own'
  );
  const mark = p.one('f1099-mark-Cleaner Co (sample)')!;
  t.equal(
    mark.props['aria-label'],
    w('form1099.markFor', { party: 'Cleaner Co (sample)' }),
    'S4-a: Mark named for the supplier'
  );
  t.ok(
    p.before('f1099-need', 'f1099-unmarked') &&
      p.before('f1099-unmarked', 'f1099-other'),
    'unmarked after the tables; Mark a supplier last'
  );
  const change = p.one('f1099-change-Ada Contractor (sample)')!;
  t.equal(
    change.props['aria-label'],
    w('form1099.changeFor', { party: 'Ada Contractor (sample)' }),
    'Q2: Change named for the supplier'
  );
  t.ok(
    String(
      allNodes(table).find(
        (n) =>
          n.tag === 'th' && String(n.props.class).includes('f1099-no-print')
      )?.props.class
    ).includes('f1099-no-print'),
    'the Change column: dropped in print'
  );
  t.equal(p.text('f1099-owner-only'), '', 'no owner line for the owner');
  p.unmount();
});

test('n99 2: a named approver reads: no Change column, no Mark, the owner line', async (t) => {
  const p = await page('approver');
  t.equal(p.byTest('f1099-change-Ada Contractor (sample)').length, 0);
  t.equal(
    allNodes(p.one('f1099-need-table')!).filter((n) => n.tag === 'th').length,
    6,
    'no empty column'
  );
  t.equal(p.byTest('f1099-mark-Cleaner Co (sample)').length, 0);
  t.equal(p.one('f1099-other'), null);
  t.equal(p.text('f1099-owner-only'), w('form1099.ownerOnly'));
  p.unmount();
});

test('n99 3: states: nothing at all, a year without the table, not a US company', async (t) => {
  view = () => ({
    form1099: {
      ...TOTALS,
      reportable: [],
      belowThreshold: [],
      nonPayeesPaid: [],
      nonPayeeTotals: [],
      warnings: [],
      thresholds: {},
    },
  });
  let p = await page();
  t.equal(p.text('f1099-empty'), w('form1099.empty', { year: '2026' }));
  t.equal(p.one('f1099-print'), null, 'no Print when there is nothing');
  t.ok(p.one('f1099-other'), 'the owner can still mark a supplier');
  p.unmount();

  view = () =>
    new ApiError(400, 'VALIDATION_ERROR', 'thresholds: no IRS table for 2025', {
      field: 'thresholds',
    });
  p = await page();
  t.equal(
    p.text('f1099-refused'),
    w('form1099.noTable', { year: '2026' }),
    'the note, not an error'
  );
  p.unmount();

  view = () =>
    new ApiError(
      422,
      'BUSINESS_RULE_VIOLATION',
      '1099 payees and totals are for US companies',
      { field: 'year' }
    );
  p = await page();
  t.equal(p.text('f1099-refused'), w('form1099.notUs'));
  t.equal(p.one('f1099-other'), null, 'nothing to mark outside the US');
  p.unmount();
  view = () => ({ form1099: TOTALS });
});

test('n99 4: Mark: Yes, MISC box 10 and a TIN; one POST; the page reread with keep; the notice at the top with focus; the TIN gone', async (t) => {
  const p = await page();
  const undo = watchFocus();
  focused = [];
  await p.click('f1099-mark-Cleaner Co (sample)');
  t.ok(p.one('p1099-form'), 'the form, inline under the supplier');
  t.deepEqual(
    focused.slice(-1),
    ['f1099-form-needs-yes'],
    'focus on the checked Needs a 1099 radio'
  );
  const tin = inputOf(p.root, 'p1099-tin')!;
  t.deepEqual(
    [
      tin.props.type,
      tin.props.autocomplete,
      tin.props.inputmode,
      tin.props.spellcheck,
      tin.props.autocapitalize,
      String(tin.props.class).includes('p1099-tin'),
    ],
    ['text', 'off', 'numeric', 'false', 'off', true],
    'S2-2: a masked text input, not a password field; autocomplete off'
  );
  t.equal(p.text('p1099-tin-help'), w('form1099.f.tinNone'));
  await pick(p, 'p1099-form-MISC');
  t.deepEqual(
    p.byTest('p1099-boxes').length &&
      allNodes(p.one('p1099-boxes')!)
        .filter((n) => n.tag === 'input')
        .map((n) => n.props.value),
    ['1', '2', '3', '6', '10'],
    "only MISC's boxes"
  );
  await pick(p, 'p1099-box-10');
  await type(p.root, 'p1099-tin', TIN);
  answer = () =>
    savedAnswer('Cleaner Co (sample)', {
      is1099Payee: true,
      form1099: 'MISC',
      box1099: '10',
      tinLast4: '5678',
    });
  const readsBefore = reads.length;
  await submit(p);
  t.deepEqual(
    posts.map((b) => b.payee1099),
    [
      {
        party: 'Cleaner Co (sample)',
        is1099Payee: true,
        form: 'MISC',
        box: '10',
        tin: TIN_DIGITS,
      },
    ],
    'one POST, the TIN as 9 digits'
  );
  t.deepEqual(
    [posts[0].approverKind, posts[0].approverId],
    ['human', 'Sample Owner'],
    'the owner act'
  );
  t.equal(reads.length, readsBefore + 1, 'read again');
  t.ok(p.one('f1099-sheet'), 'S3-2: the page kept (no skeleton)');
  t.equal(p.one('p1099-form'), null, 'the form closed');
  t.equal(
    p.text('f1099-notice'),
    w('form1099.saved.marked', {
      party: 'Cleaner Co (sample)',
      formBox: w('form1099.formBox', {
        form: 'MISC',
        box: '10',
        label: 'Gross proceeds paid to an attorney',
      }),
    })
  );
  t.ok(
    p.before('f1099-notice', 'f1099-need'),
    'S3-1: the notice at the top of the result'
  );
  t.deepEqual(focused.slice(-1), ['f1099-notice'], 'focus on it');
  for (const v of [TIN, TIN_DIGITS])
    t.notOk(
      everything(p.root).includes(v),
      `lead: the TIN (${v}) isn't kept in the page`
    );
  undo();
  p.unmount();
});

test('n99 5: Change: nothing changed sends nothing; No sends the mark alone and hides form, box and TIN; remove the TIN on file', async (t) => {
  const p = await page();
  const undo = watchFocus();
  await p.click('f1099-change-Ada Contractor (sample)');
  t.equal(
    p.text('p1099-tin-help'),
    `${w('form1099.f.tinOnFile', { last4: '6789' })} ${w(
      'form1099.f.tinKeep'
    )}`,
    'only the last four'
  );
  t.equal(
    inputOf(p.root, 'p1099-tin')!.props.value,
    '',
    'never filled from the server'
  );
  await submit(p);
  t.deepEqual(posts, [], 'nothing changed: nothing sent');
  t.equal(p.text('f1099-notice'), w('form1099.f.nothing'));

  await p.click('f1099-change-Ada Contractor (sample)');
  await pick(p, 'p1099-needs-no');
  t.deepEqual(
    [p.one('p1099-forms'), p.one('p1099-boxes'), p.one('p1099-tin-field')],
    [null, null, null],
    'Q3: No hides them'
  );
  await pick(p, 'p1099-needs-yes');
  t.deepEqual(
    [
      p.one('p1099-form-NEC')?.props.checked,
      p.one('p1099-box-1a')?.props.checked,
      p.text('p1099-tin-help').includes('6789'),
    ],
    [true, true, true],
    'Yes again: as they were'
  );
  await pick(p, 'p1099-needs-no');
  answer = () =>
    savedAnswer('Ada Contractor (sample)', {
      is1099Payee: false,
      form1099: 'NEC',
      box1099: '1a',
      tinLast4: '6789',
    });
  await submit(p);
  t.deepEqual(
    posts.pop().payee1099,
    { party: 'Ada Contractor (sample)', is1099Payee: false },
    'the mark alone'
  );
  t.equal(
    p.text('f1099-notice'),
    w('form1099.saved.unmarked', { party: 'Ada Contractor (sample)' })
  );

  await p.click('f1099-change-Ada Contractor (sample)');
  const remove = allNodes(p.root).find(
    (n) => n.props['data-test'] === 'p1099-tin-remove'
  )!;
  (remove.props['onUpdate:modelValue'] as (v: boolean) => void)?.(true);
  if (typeof remove.props.onChange === 'function')
    (remove.props.onChange as (e: unknown) => void)({
      target: { checked: true },
    });
  await settle(2);
  answer = () =>
    savedAnswer('Ada Contractor (sample)', {
      is1099Payee: true,
      form1099: 'NEC',
      box1099: '1a',
      tinLast4: null,
    });
  await submit(p);
  t.deepEqual(
    posts.pop().payee1099,
    { party: 'Ada Contractor (sample)', is1099Payee: true, tin: null },
    'remove: tin null'
  );
  undo();
  p.unmount();
});

test('n99 6: refusals at their field; the TIN cleared after a refusal and after Cancel; Esc and Cancel back to the opener', async (t) => {
  const p = await page();
  const undo = watchFocus();
  focused = [];
  await p.click('f1099-change-Ada Contractor (sample)');
  await type(p.root, 'p1099-tin', '12345');
  await submit(p);
  t.deepEqual(
    [posts.length, p.text('p1099-tin-issue')],
    [0, w('form1099.r.tin')],
    'checked before sending'
  );
  t.deepEqual(focused.slice(-1), ['f1099-form-tin'], 'focus on the field');
  t.equal(
    inputOf(p.root, 'p1099-tin')!.props.value,
    '12345',
    'a refused shape stays for correcting'
  );

  await type(p.root, 'p1099-tin', TIN);
  answer = () =>
    new ApiError(400, 'VALIDATION_ERROR', 'tin: a TIN is 9 digits', {
      field: 'tin',
    });
  await submit(p);
  t.equal(
    p.text('p1099-tin-issue'),
    w('form1099.r.tin'),
    "the server's refusal at its field"
  );
  t.equal(
    inputOf(p.root, 'p1099-tin')!.props.value,
    '',
    'the sent TIN is not kept'
  );

  answer = () =>
    new ApiError(500, 'EXECUTION_ERROR', 'not saved', {
      field: 'party',
      reason: 'PAYEE_1099_NOT_SAVED',
    });
  await type(p.root, 'p1099-tin', TIN);
  await submit(p);
  t.equal(
    p.text('p1099-party-issue'),
    w('form1099.r.notSaved'),
    'a failed save in fixed words'
  );
  for (const v of [TIN, TIN_DIGITS])
    t.notOk(
      everything(p.root).includes(v),
      `not kept after a failed save (${v})`
    );

  await type(p.root, 'p1099-tin', TIN);
  await p.click('p1099-cancel');
  t.equal(p.one('p1099-form'), null, 'Cancel closes it');
  t.deepEqual(
    focused.slice(-1),
    [
      `f1099-row-${encodeURIComponent('Ada Contractor (sample)').replace(
        /%/g,
        '_'
      )}`,
    ],
    'focus back on Change'
  );
  for (const v of [TIN, TIN_DIGITS])
    t.notOk(everything(p.root).includes(v), `not kept after Cancel (${v})`);

  await p.click('f1099-change-Ada Contractor (sample)');
  await (p.one('p1099-form')!.props.onKeydown as (e: unknown) => unknown)?.({
    key: 'Escape',
    preventDefault() {},
  });
  await settle(4);
  t.equal(p.one('p1099-form'), null, 'Esc closes it');

  answer = () =>
    new ApiError(
      400,
      'VALIDATION_ERROR',
      'is1099Payee: a 1099 payee is a supplier',
      { field: 'is1099Payee' }
    );
  await p.click('f1099-mark-Cleaner Co (sample)');
  await submit(p);
  t.equal(
    p.text('p1099-party-issue'),
    w('form1099.r.notSupplier', { party: 'Cleaner Co (sample)' }),
    'not a supplier, in words'
  );
  undo();
  p.unmount();
});

test('n99 7: Mark a supplier: the name typed; an empty name refused before sending; vi words', async (t) => {
  const p = await page('owner', 'vi');
  await p.click('f1099-other');
  t.equal(p.text('f1099-preview'), w('form1099.preview', {}, 'vi'));
  t.ok(p.one('p1099-party'), 'the supplier field');
  await submit(p);
  t.deepEqual(
    [posts.length, p.text('p1099-party-issue')],
    [0, w('form1099.r.party', {}, 'vi')]
  );
  await type(p.root, 'p1099-party', 'Dee Landlord (sample)');
  await pick(p, 'p1099-form-MISC');
  await pick(p, 'p1099-box-1');
  answer = () =>
    savedAnswer('Dee Landlord (sample)', {
      is1099Payee: true,
      form1099: 'MISC',
      box1099: '1',
      tinLast4: null,
    });
  await submit(p);
  t.deepEqual(posts.pop().payee1099, {
    party: 'Dee Landlord (sample)',
    is1099Payee: true,
    form: 'MISC',
    box: '1',
  });
  p.unmount();
});

test('n99 8: the form alone: the TIN is emptied on Cancel', async (t) => {
  as('owner');
  let cancelled = 0;
  const f = await mountPage(FORM, {
    props: {
      now: {
        party: 'Ada Contractor (sample)',
        is1099Payee: true,
        form: 'NEC',
        box: '1a',
        tinLast4: null,
      } as PayeeNow,
      idBase: 'x',
      onCancel: () => cancelled++,
    },
    mocks: mocks(),
  });
  await type(f.root, 'p1099-tin', TIN);
  t.equal(inputOf(f.root, 'p1099-tin')!.props.value, TIN, 'typed');
  await f.click('p1099-cancel');
  t.deepEqual(
    [cancelled, inputOf(f.root, 'p1099-tin')!.props.value],
    [1, ''],
    'emptied, then cancel'
  );
  f.unmount();
});

test('usu1: Show: the dots lift only while it is on; off again after a save, a refusal, Cancel and No', async (t) => {
  const p = await page();
  const undo = watchFocus();
  const masked = () =>
    String(inputOf(p.root, 'p1099-tin')!.props.class).includes('p1099-tin');
  const button = () => p.one('p1099-tin-show')!;
  const state = () => [
    masked(),
    flat(button()),
    button().props['aria-label'],
    inputOf(p.root, 'p1099-tin')!.props.type,
    inputOf(p.root, 'p1099-tin')!.props.autocomplete,
  ];
  const HIDDEN = [
    true,
    w('form1099.f.tinShow'),
    w('form1099.f.tinShowLabel'),
    'text',
    'off',
  ];
  const SHOWN = [
    false,
    w('form1099.f.tinHide'),
    w('form1099.f.tinHideLabel'),
    'text',
    'off',
  ];
  await p.click('f1099-change-Ada Contractor (sample)');
  t.equal(button().props.type, 'button', 'never submits the form');
  await type(p.root, 'p1099-tin', TIN);
  t.deepEqual(state(), HIDDEN, 'dots at first');
  await p.click('p1099-tin-show');
  t.deepEqual(state(), SHOWN, 'Show: the digits');
  t.equal(inputOf(p.root, 'p1099-tin')!.props.value, TIN, 'the text kept');
  await p.click('p1099-tin-show');
  t.deepEqual(state(), HIDDEN, 'Hide: dots again');
  t.equal(posts.length, 0, 'nothing sent');

  await p.click('p1099-tin-show');
  await pick(p, 'p1099-needs-no');
  await pick(p, 'p1099-needs-yes');
  t.deepEqual(state(), HIDDEN, 'No, then Yes: dots');

  await p.click('p1099-tin-show');
  answer = () =>
    new ApiError(400, 'VALIDATION_ERROR', 'tin: a TIN is 9 digits', {
      field: 'tin',
    });
  await submit(p);
  t.deepEqual(
    [state(), inputOf(p.root, 'p1099-tin')!.props.value],
    [HIDDEN, ''],
    'sent and refused: emptied, and dots for the next one'
  );

  await p.click('p1099-tin-show');
  await type(p.root, 'p1099-tin', TIN);
  await p.click('p1099-cancel');
  await p.click('f1099-change-Ada Contractor (sample)');
  t.deepEqual(state(), HIDDEN, 'after Cancel: dots');

  await p.click('p1099-tin-show');
  await type(p.root, 'p1099-tin', TIN);
  answer = () =>
    savedAnswer('Ada Contractor (sample)', {
      is1099Payee: true,
      form1099: 'NEC',
      box1099: '1a',
      tinLast4: '5678',
    });
  await submit(p);
  t.equal(posts.pop().payee1099.tin, TIN_DIGITS, 'sent as 9 digits');
  for (const v of [TIN, TIN_DIGITS])
    t.notOk(everything(p.root).includes(v), `not kept after Save (${v})`);
  undo();
  p.unmount();
});

test('usu1: the form alone: Show is off after Cancel there too', async (t) => {
  as('owner');
  const f = await mountPage(FORM, {
    props: {
      now: {
        party: 'Ada Contractor (sample)',
        is1099Payee: true,
        form: 'NEC',
        box: '1a',
        tinLast4: null,
      } as PayeeNow,
      idBase: 'x',
    },
    mocks: mocks(),
  });
  await type(f.root, 'p1099-tin', TIN);
  await f.click('p1099-tin-show');
  await f.click('p1099-cancel');
  t.ok(
    String(inputOf(f.root, 'p1099-tin')!.props.class).includes('p1099-tin'),
    'the same form, still mounted: dots'
  );
  f.unmount();
});

test('n99 8b: Product/UX ask 2: a typed year shows in the select; the TIN refusal under its field; print keeps the tables', async (t) => {
  as('owner');
  view = () =>
    new ApiError(400, 'VALIDATION_ERROR', 'thresholds: no table', {
      field: 'thresholds',
    });
  const p = await mountPage(PAGE, {
    mocks: mocks(),
    route: '/form-1099?year=2025',
  });
  const options = allNodes(p.one('f1099-year')!)
    .filter((n) => n.tag === 'option')
    .map((n) => n.props.value);
  t.ok(options.includes('2025'), 'S4-4: 2025 is an option');
  p.unmount();
  view = () => ({ form1099: TOTALS });

  const q = await page();
  await q.click('f1099-change-Ada Contractor (sample)');
  await type(q.root, 'p1099-tin', '12345');
  await submit(q);
  t.ok(
    q.before('p1099-tin-issue', 'p1099-tin-help'),
    'S4-2: the refusal straight under the field'
  );
  q.unmount();

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs') as typeof import('fs');
  const sfc = fs.readFileSync(PAGE, 'utf8');
  t.match(
    sfc,
    /body\.form-1099-printing \.shell-content \{\s*container-type: normal;/,
    'S3-1: in print the content container is off, so the payees print as tables'
  );
  const form = fs.readFileSync(FORM, 'utf8');
  t.notOk(/class="checkbox/.test(form), 'S3-2: no undefined checkbox class');
});

test('n99 9: lib: only what changed; checks; refusals; thresholds in form order', (t) => {
  const was: PayeeNow = {
    party: 'A',
    is1099Payee: true,
    form: 'NEC',
    box: '1a',
    tinLast4: '6789',
  };
  const now = picksOf(was);
  t.equal(payee1099Body(was, now), null, 'nothing changed');
  t.deepEqual(payee1099Body(was, { ...now, form: 'MISC', box: '3' }), {
    party: 'A',
    is1099Payee: true,
    form: 'MISC',
    box: '3',
  });
  t.deepEqual(payee1099Body(was, { ...now, tin: ' 912-34-5678 ' }), {
    party: 'A',
    is1099Payee: true,
    tin: TIN_DIGITS,
  });
  t.deepEqual(payee1099Body(was, { ...now, removeTin: true }), {
    party: 'A',
    is1099Payee: true,
    tin: null,
  });
  t.deepEqual(
    payee1099Body(was, { ...now, is1099Payee: false, tin: TIN }),
    { party: 'A', is1099Payee: false },
    'No: nothing else sent'
  );
  t.deepEqual(
    payee1099Body(NOT_MARKED('B'), {
      ...picksOf(NOT_MARKED('B')),
      form: 'NEC',
      box: '1a',
    }),
    { party: 'B', is1099Payee: true, form: 'NEC', box: '1a' }
  );
  t.deepEqual(picksOf(NOT_MARKED('B')).is1099Payee, true, 'opens on Yes');
  t.deepEqual(
    [
      picksProblem({ ...now, party: ' ' }),
      picksProblem({ ...now, form: null }),
      picksProblem({ ...now, form: 'MISC', box: '1a' }),
      picksProblem({ ...now, tin: '12345' }),
      picksProblem({ ...now, tin: '912 34 5678' }),
      picksProblem({ ...now, is1099Payee: false, form: null }),
    ],
    [
      ['party', 'form1099.r.party'],
      ['form', 'form1099.r.form'],
      ['box', 'form1099.r.box'],
      ['tin', 'form1099.r.tin'],
      null,
      null,
    ]
  );
  const e = (code: string, details: Any) =>
    new ApiError(400, code, 'x', details);
  t.deepEqual(
    [
      payeeRefusal(e('NOT_FOUND', { field: 'party' })),
      payeeRefusal(e('VALIDATION_ERROR', { field: 'is1099Payee' })),
      payeeRefusal(e('VALIDATION_ERROR', { field: 'tin' })),
      payeeRefusal(
        e('EXECUTION_ERROR', { field: 'party', reason: 'PAYEE_1099_NOT_SAVED' })
      ),
      payeeRefusal(e('BUSINESS_RULE_VIOLATION', { field: 'party' })),
      payeeRefusal(new Error('x')),
    ],
    [
      ['party', 'form1099.r.noParty'],
      ['party', 'form1099.r.notSupplier'],
      ['tin', 'form1099.r.tin'],
      ['party', 'form1099.r.notSaved'],
      ['party', 'form1099.notUs'],
      null,
    ]
  );
  t.deepEqual(
    [
      totalsRefusalKey(e('VALIDATION_ERROR', { field: 'thresholds' })),
      totalsRefusalKey(e('VALIDATION_ERROR', { field: 'year' })),
    ],
    ['form1099.noTable', null]
  );
  t.deepEqual(
    thresholdRows(TOTALS).map((r) => r.key),
    ['NEC-1a', 'MISC-10']
  );
  t.end();
});

test('n99 10: every new word in en, vi and pl; the keys never end in a plural category', (t) => {
  const keys = Object.keys(words('en')).filter(
    (k) =>
      k.startsWith('form1099.') ||
      k === 'nav.form1099' ||
      k === 'nav.about.form1099' ||
      k.startsWith('scheduleC.hdr.iNoneMarked') ||
      k === 'scheduleC.hdr.iLink'
  );
  t.ok(keys.length > 50, `${keys.length} keys`);
  for (const lang of ['vi', 'pl'] as Lang[])
    t.deepEqual(
      keys.filter((k) => !words(lang)[k]),
      [],
      `${lang}: none missing`
    );
  t.deepEqual(
    keys.filter((k) => /\.(zero|one|two|few|many|other)$/.test(k)),
    []
  );
  t.end();
});

test('n99: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
