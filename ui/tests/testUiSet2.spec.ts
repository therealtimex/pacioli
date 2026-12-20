/**
 * task set2 (issue 130): the CIT return's choices are saved. On synthetic
 * data, with the API mocked:
 * 1. the page's logic: the form is the saved choices with the address's
 *    laid over them; each field's tag; what the owner's save sends; what a
 *    named approver's or a viewer's Show puts in the address;
 * 2. the owner: the saved choices fill the form after leaving and coming
 *    back, tagged Saved, and the view is asked only the year; a change is
 *    tagged until applied; "Save and show" saves once, puts only the year
 *    in the address and reads again;
 * 3. a link's choices: said above the form, tagged, read; "Use the saved
 *    choices" drops them;
 * 4. a named approver: "Show", the note that only the owner saves, and
 *    what differs goes in the address, with no save;
 * 5. a saved account the view refuses: marked at its list by its code;
 *    "Leave out" saves the list without it;
 * 6. the words, in en, vi and pl.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import type {
  CitReturnInputs,
  SavedCitReturnChoices,
} from '../src/lib/citReturn';
import {
  citLinkKeys,
  citReturnFormOf,
  citReturnQuery,
  citViewOnlyQuery,
} from '../src/lib/citReturn';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const TOKEN = 'synthetic-owner-key-set2';
const YEAR = String(new Date().getFullYear());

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
    g.window.localStorage ??= store;
    g.window.sessionStorage ??= store;
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
/** Signed in as the owner, or as a named approver (APC-…). */
function signIn(lang: Lang = 'en', credential = 'owner') {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, credential);
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Co (sample)',
      currency: 'VND',
      timeZone: 'UTC',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Co (sample)',
      currency: 'VND',
      country: 'Vietnam',
      fiscalYearStart: `${YEAR}-01-01`,
      fiscalYearEnd: `${YEAR}-12-31`,
    },
  });
  return s.session;
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? e.message : String(e);

const CHART = {
  chart: {
    count: 4,
    accounts: [
      { name: 'Chi phí', accountNumber: '6', level: 0, isGroup: true },
      { name: 'Chi phí bằng tiền khác', accountNumber: '6428', level: 1 },
      { name: 'Chi phí khác', accountNumber: '811', level: 1, isGroup: true },
      { name: 'Tiền phạt', accountNumber: '811-01', level: 2 },
    ],
  },
  history: null,
};
const one = <V>(value: V) => ({
  value,
  name: '1',
  actionId: 'APA-0001',
  savedOn: '2026-12-01',
});
const NONE: SavedCitReturnChoices = {
  nonDeductibleAccounts: null,
  interestAccounts: null,
  interestIncomeAccounts: null,
  rate: null,
  priorYearInQ1: null,
};

/** The page's server: the chart, the saved choices, the return, the save. */
function server(
  saved: SavedCitReturnChoices,
  refuse: (q: Any) => Error | null = () => null
) {
  const calls: Any[] = [];
  const sent: Any[] = [];
  /** A save held open until released (to look at the page mid-save). */
  let gate: Promise<void> | null = null;
  const api = {
    view: async (_tk: string, name: string, q: Any) => {
      calls.push([name, { ...q }]);
      if (name === 'accounts') return CHART;
      if (name === 'cit-return-choices')
        return {
          citReturnChoices: JSON.parse(JSON.stringify(saved)),
          cooperativeRevenueMethodAttested: false,
        };
      const e = refuse(q);
      if (e) throw e;
      const s = await import('../gallery/sample/citReturn');
      return { citReturn: s.CIT_RETURN_PAYABLE };
    },
    setApprovalSettings: async (_tk: string, body: Any) => {
      sent.push(body);
      if (gate) await gate;
      const c = body.citReturnChoices ?? {};
      for (const k of Object.keys(c)) {
        if (k === 'year') continue;
        const v = c[k];
        (saved as Any)[k] =
          v === null || (Array.isArray(v) && !v.length) ? null : one(v);
      }
      return {
        settings: {},
        changed: true,
        actionId: 'APA-0002',
        citReturnChoicesRequest: {
          year: c.year,
          changed: true,
          actionId: 'APA-0002',
          words: 'Saved.',
        },
      };
    },
  };
  return {
    calls,
    sent,
    holdSave: () => {
      let release = () => {};
      gate = new Promise<void>((done) => (release = done));
      return () => {
        gate = null;
        release();
      };
    },
    reads: () => calls.filter((c) => c[0] === 'cit-return').map((c) => c[1]),
    mocks: {
      'lib/focusHeading': { ...focusHeading },
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': { api, token: () => TOKEN, handleError },
    },
  };
}
const ticked = (root: { byTest: (id: string) => TestNode[] }, id: string) =>
  root
    .byTest(id)
    .filter((b) => allNodes(b).find((n) => n.tag === 'input')?.props.checked)
    .map((b) => b.props['data-code']);
function tick(page: Any, code: string, on: boolean) {
  const box = allNodes(
    page
      .byTest('cit-return-account')
      .find((b: TestNode) => b.props['data-code'] === code)!
  ).find((n) => n.tag === 'input')!;
  for (const h of [box.props.onChange].flat())
    if (typeof h === 'function')
      (h as (e: unknown) => void)({ target: { checked: on } });
}
function fill(n: TestNode | null | undefined, value: string) {
  const h = n?.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}
/** The Input's v-model, as typing sends it. */
function type(n: TestNode | null | undefined, value: string) {
  const h = n?.props['onUpdate:modelValue'];
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f(value);
  fill(n, value);
}

/* 1. The page's logic ------------------------------------------------ */

test('set2 1: the form is the saved choices with the link laid over; tags; what is saved; a viewer’s address', async (t) => {
  const c = await import('../src/lib/citReturn');
  const saved: SavedCitReturnChoices = {
    ...NONE,
    nonDeductibleAccounts: one(['811-01']),
    rate: one('17'),
  };
  const form = c.citReturnFormOf('2026', saved, {});
  t.deepEqual(
    [form.rate, form.nonDeductibleAccounts, form.priorYearInQ1],
    ['17', ['811-01'], ''],
    'saved: the rate and the accounts'
  );
  const q = { year: '2026', rate: '15', interestAccounts: '' };
  t.deepEqual(
    c.citLinkKeys(q),
    ['interestAccounts', 'rate'],
    'the link names the rate, and a list even when empty'
  );
  t.deepEqual(
    c.citLinkKeys({ year: '2026', rate: '' }),
    ['rate'],
    'an empty rate: named (the general 20% over a saved rate; verifier v1 S3-1)'
  );
  const linked = c.citReturnFormOf('2026', saved, q);
  t.deepEqual(
    [linked.rate, linked.nonDeductibleAccounts],
    ['15', ['811-01']],
    'the link’s rate over the saved one; the saved accounts kept'
  );
  t.deepEqual(
    c.citReturnQuery(c.citReturnInputsOf(q), c.citLinkKeys(q)),
    { query: { year: '2026', rate: '15', interestAccounts: '' } },
    'the view is asked what the link names, an empty list as "none"'
  );
  const tag = (f: CitReturnInputs, k: Any, link: Any[] = []) =>
    c.citChoiceTag(k, f, form, saved, link);
  t.deepEqual(
    [
      tag(form, 'rate'),
      tag(form, 'nonDeductibleAccounts'),
      tag(form, 'priorYearInQ1'),
      tag({ ...form, rate: '17.0' }, 'rate'),
      tag({ ...form, rate: '15' }, 'rate'),
      tag(form, 'rate', ['rate']),
      tag(
        { ...form, nonDeductibleAccounts: ['811-01', '811-01'] },
        'nonDeductibleAccounts'
      ),
    ],
    ['saved', 'saved', null, 'saved', 'edited', 'link', 'saved'],
    'saved; nothing to say; 17.0 is 17; changed; from the link; a code twice is once'
  );
  t.equal(c.citChoicesToSave(form, saved), null, 'nothing differs: no save');
  t.deepEqual(
    c.citChoicesToSave(
      {
        ...form,
        rate: '',
        nonDeductibleAccounts: [],
        interestAccounts: ['635-07'],
        priorYearInQ1: '5.000.000',
      },
      saved
    ),
    {
      year: '2026',
      nonDeductibleAccounts: [],
      interestAccounts: ['635-07'],
      rate: null,
      priorYearInQ1: '5000000',
    },
    'only what differs: a list cleared [], a rate cleared null, an amount in whole đồng'
  );
  t.deepEqual(
    c.citViewOnlyQuery(
      {
        ...form,
        rate: '',
        nonDeductibleAccounts: [],
        interestAccounts: ['635-07'],
      },
      saved
    ),
    {
      year: '2026',
      nonDeductibleAccounts: '',
      interestAccounts: '635-07',
      rate: '',
    },
    'a viewer’s Show: what differs, in the address (a rate cleared is empty: the general 20%, unstated)'
  );
  t.deepEqual(
    c.citSaveFieldProblem(
      new ApiError(404, 'NOT_FOUND', 'x', {
        field: 'citReturnChoices.nonDeductibleAccounts[0]',
      }),
      form
    ),
    {
      field: 'nonDeductibleAccounts',
      key: 'citReturn.problem.accountMissing',
      code: '811-01',
    },
    'a save refused at a code: its list and its code'
  );
  t.end();
});

/* 2. The owner ------------------------------------------------------- */

test('set2 2: the owner: saved choices after leaving and coming back; a change tagged; Save and show saves once', async (t) => {
  signIn('en');
  const saved: SavedCitReturnChoices = {
    ...NONE,
    nonDeductibleAccounts: one(['811-01']),
    rate: one('17'),
  };
  const srv = server(saved);
  const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026',
    mocks: srv.mocks,
  });
  try {
    await settle(10);
    t.deepEqual(
      ticked(page, 'cit-return-account'),
      ['811-01'],
      'its account ticked'
    );
    t.equal(page.one('cit-return-rate')?.props.value, '17', 'its rate');
    t.deepEqual(
      [
        flat(page.one('cit-return-tag-rate')),
        flat(page.one('cit-return-tag-nonDeductibleAccounts')),
        page.one('cit-return-tag-priorYearInQ1'),
      ],
      ['Saved', 'Saved', null],
      'tagged Saved; nothing on a choice never saved'
    );
    // Product/UX set2 S3-1/S4-1: a tag is its own line, the field's
    // description, not part of its label.
    t.deepEqual(
      [
        page.one('cit-return-tag-rate')?.props.id,
        page.one('cit-return-rate')?.props['aria-describedby'],
        page.one('cit-return-accounts')?.props['aria-describedby'],
        page.one('cit-return-priorYearInQ1')?.props['aria-describedby'],
      ],
      [
        'cit-return-tag-rate',
        'cit-return-rate-help cit-return-tag-rate',
        'cit-return-accounts-help cit-return-tag-nonDeductibleAccounts',
        'cit-return-priorYearInQ1-help',
      ],
      'each tag describes its field; none where there is no tag'
    );
    t.deepEqual(
      srv.reads(),
      [{ year: '2026' }],
      'the view is asked only the year'
    );
    t.equal(flat(page.one('cit-return-show')), 'Save and show the return');
    t.notOk(page.one('cit-return-not-owner'), 'no "only the owner" note');
    t.notOk(page.one('cit-return-from-link'), 'no link note');

    type(page.one('cit-return-rate'), '15');
    tick(page, '6428', true);
    await settle(2);
    t.equal(
      flat(page.one('cit-return-tag-rate')),
      'Changed, not saved yet',
      'changed: tagged until applied'
    );
    // Product/UX set2 S3-2: while saving the button stays focusable
    // (aria-disabled, never disabled) and a second press is ignored.
    const release = srv.holdSave();
    const press = page.one('cit-return-show')!.props.onClick as () => unknown;
    void press();
    await settle(2);
    t.deepEqual(
      [
        !!page.one('cit-return-show')?.props.disabled,
        page.one('cit-return-show')?.props['aria-disabled'],
      ],
      [false, 'true'],
      'mid-save: aria-disabled, not disabled (focus stays on it)'
    );
    void press();
    await settle(2);
    release();
    await settle(10);
    t.equal(srv.sent.length, 1, 'one save (a press mid-save ignored)');
    t.equal(
      page.one('cit-return-show')?.props['aria-disabled'],
      undefined,
      'saved: aria-disabled gone'
    );
    t.deepEqual(
      srv.sent[0],
      {
        citReturnChoices: {
          year: '2026',
          nonDeductibleAccounts: ['811-01', '6428'],
          rate: '15',
        },
        approverId: 'Sample Owner',
        approverKind: 'human',
        reason: 'Saved on the CIT return page',
      },
      'only what changed, as the owner'
    );
    t.deepEqual(
      page.router.currentRoute.value.query,
      { year: '2026' },
      'only the year in the address'
    );
    t.deepEqual(srv.reads().length, 2, 'read again');
    t.equal(
      flat(page.one('cit-return-saved')),
      'Saved. The return, its print and its CSV use these choices until you change them.'
    );
    t.equal(flat(page.one('cit-return-tag-rate')), 'Saved', 'now saved');
    await page.click('cit-return-show');
    await settle(6);
    t.equal(srv.sent.length, 1, 'nothing differs: no second save');
  } finally {
    page.unmount();
  }
  // Leaving and coming back: a fresh page reads what was saved.
  const again = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026',
    mocks: server(saved).mocks,
  });
  try {
    await settle(10);
    t.deepEqual(
      [
        ticked(again, 'cit-return-account').sort(),
        again.one('cit-return-rate')?.props.value,
      ],
      [['6428', '811-01'], '15'],
      'back on the page: the saved choices'
    );
  } finally {
    again.unmount();
  }
  t.end();
});

/* 3. A link ------------------------------------------------------------ */

test('set2 3: a link’s choices: said, tagged, read; "Use the saved choices" drops them', async (t) => {
  signIn('en');
  const srv = server({ ...NONE, rate: one('17') });
  const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026&rate=15&nonDeductibleAccounts=811-01',
    mocks: srv.mocks,
  });
  try {
    await settle(10);
    t.equal(
      // Task ga4: a note now, its button after a space.
      flat(page.one('cit-return-from-link'))
        .replace(flat(page.one('cit-return-use-saved')), '')
        .trim(),
      'This view uses choices from the link: the non-deductible accounts, the rate. The saved choices haven’t changed.'
    );
    t.deepEqual(
      [
        flat(page.one('cit-return-tag-rate')),
        flat(page.one('cit-return-tag-nonDeductibleAccounts')),
      ],
      ['From the link (not saved)', 'From the link (not saved)']
    );
    t.deepEqual(
      srv.reads(),
      [{ year: '2026', rate: '15', nonDeductibleAccounts: '811-01' }],
      'the view reads the link’s'
    );
    // Product/UX set2 S3-2: focus goes to the first field the link set.
    const g = globalThis as unknown as { document?: Record<string, unknown> };
    const was = g.document;
    const asked: string[] = [];
    g.document = {
      ...(was ?? {}),
      querySelector: (sel: string) => {
        asked.push(sel);
        return null;
      },
    };
    try {
      await page.click('cit-return-use-saved');
      await settle(10);
    } finally {
      g.document = was;
    }
    t.ok(
      asked.includes(
        '[data-test=cit-return-form] [data-field=nonDeductibleAccounts] input'
      ),
      `focus: the link's first field (${JSON.stringify(asked)})`
    );
    t.deepEqual(page.router.currentRoute.value.query, { year: '2026' });
    t.equal(page.one('cit-return-rate')?.props.value, '17', 'the saved rate');
    t.notOk(page.one('cit-return-from-link'), 'the note gone');
    t.equal(srv.sent.length, 0, 'nothing saved');
  } finally {
    page.unmount();
  }
  t.end();
});

/* 4. A named approver ------------------------------------------------- */

test('set2 4: a named approver: Show, the note, the address; no save', async (t) => {
  signIn('en', 'APC-0003');
  const srv = server({ ...NONE, nonDeductibleAccounts: one(['811-01']) });
  const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026',
    mocks: srv.mocks,
  });
  try {
    await settle(10);
    t.equal(flat(page.one('cit-return-show')), 'Show the return');
    t.equal(
      flat(page.one('cit-return-not-owner')),
      'Only the owner saves these choices. Your changes apply to this view only.'
    );
    tick(page, '811-01', false);
    await settle(2);
    await page.click('cit-return-show');
    await settle(10);
    t.equal(srv.sent.length, 0, 'no save');
    t.deepEqual(
      page.router.currentRoute.value.query,
      { year: '2026', nonDeductibleAccounts: '' },
      'none for this view, in the address'
    );
    t.deepEqual(
      srv.reads().at(-1),
      { year: '2026', nonDeductibleAccounts: '' },
      'read with none'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

/* 5. A saved account refused ------------------------------------------ */

test('set2 5: a saved account the view refuses: at its list by its code; Leave out saves without it', async (t) => {
  signIn('en');
  const saved: SavedCitReturnChoices = {
    ...NONE,
    nonDeductibleAccounts: one(['811-01', '9999']),
  };
  const srv = server(saved, () =>
    saved.nonDeductibleAccounts?.value.includes('9999')
      ? new ApiError(
          404,
          'NOT_FOUND',
          'nonDeductibleAccounts[1]: no account 9999',
          {
            field: 'nonDeductibleAccounts[1]',
          }
        )
      : null
  );
  const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026',
    mocks: srv.mocks,
  });
  try {
    await settle(10);
    t.ok(
      flat(page.one('cit-return-accounts-problem')).includes('9999'),
      flat(page.one('cit-return-accounts-problem'))
    );
    await page.click('cit-return-leave-out');
    await settle(10);
    t.deepEqual(
      srv.sent.map((b) => b.citReturnChoices),
      [{ year: '2026', nonDeductibleAccounts: ['811-01'] }],
      'saved without it'
    );
    t.notOk(page.one('cit-return-accounts-problem'), 'the refusal gone');
    t.ok(page.one('cit-return-sheet'), 'the return shown');
  } finally {
    page.unmount();
  }
  t.end();
});

/* 6. Words ------------------------------------------------------------ */

const KEYS = [
  'citReturn.saveAndShow',
  'citReturn.choices.tagSaved',
  'citReturn.choices.tagLink',
  'citReturn.choices.tagEdited',
  'citReturn.choices.fromLink',
  'citReturn.choices.useSaved',
  'citReturn.choices.notOwner',
  'citReturn.choices.saveFailed',
  'citReturn.choices.saved',
  'citReturn.choices.reason',
  'citReturn.choices.name.nonDeductibleAccounts',
  'citReturn.choices.name.interestAccounts',
  'citReturn.choices.name.interestIncomeAccounts',
  'citReturn.choices.name.rate',
  'citReturn.choices.name.priorYearInQ1',
];
test('set2 6: the words in en, vi and pl: each key, the same placeholders, not English in vi or pl', (t) => {
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const k of KEYS) {
    const en = words('en')[k];
    t.ok(en, `en ${k}`);
    for (const lang of ['vi', 'pl'] as Lang[]) {
      const w = words(lang)[k];
      t.ok(w && w !== en, `${lang} ${k}: its own words`);
      t.equal(holes(w ?? ''), holes(en ?? ''), `${lang} ${k}: placeholders`);
    }
  }
  t.end();
});

test('set2 7: a viewer empties a saved rate: the address and the view say "the general 20%", not a stated 20 (verifier v1 S3-1)', (t) => {
  const savedRate: SavedCitReturnChoices = {
    nonDeductibleAccounts: null,
    interestAccounts: null,
    interestIncomeAccounts: null,
    rate: { value: '17', name: '1', actionId: 'APA-1', savedOn: '2026-12-12' },
    priorYearInQ1: null,
  };
  const form = citReturnFormOf('2026', savedRate, { year: '2026' });
  t.equal(form.rate, '17', 'the form: the saved rate');
  const address = citViewOnlyQuery({ ...form, rate: '' }, savedRate);
  t.deepEqual(address, { year: '2026', rate: '' }, 'the address: rate empty');
  t.deepEqual(
    citLinkKeys(address),
    ['rate'],
    'an empty rate is a link’s choice'
  );
  const again = citReturnFormOf('2026', savedRate, address);
  t.equal(again.rate, '', 'back from the address: empty, over the saved 17');
  const q = citReturnQuery(again, citLinkKeys(address));
  t.deepEqual(
    'query' in q ? q.query : q,
    { year: '2026', rate: '' },
    'the view is sent rate= (the general 20%)'
  );
  const plain = citReturnQuery(
    citReturnFormOf('2026', savedRate, { year: '2026' })
  );
  t.deepEqual(
    'query' in plain ? plain.query : plain,
    { year: '2026', rate: '17' },
    'with no link: the saved rate as before'
  );
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back', (t) =>
  takeBack(t, before, shared));
