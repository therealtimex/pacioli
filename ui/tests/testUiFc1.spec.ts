/**
 * task fc1 (issue 128): Vietnam's foreign contractor choices, saved by the
 * owner on the VAT return page and the CIT quarters page. On synthetic
 * data, with the API mocked (shared rule 9: every name a stand-in):
 * 1. the logic: when each section shows and opens, what a save sends;
 * 2. the VAT page, owner: above the form, open while nothing is saved,
 *    the tag, the other supplier's box off until on, Save and show saves
 *    once and reads again, collapses, focus on the status;
 * 3. the VAT page: one line when settled, Change opens it; a viewer and a
 *    named approver read it only; hidden with nothing to choose;
 * 4. the sheet: "of which" under [23]/[24], the contractors' entries in the
 *    tie, the tie's link opens the section at the supplier, the omission
 *    note's words;
 * 5. a refusal: at the button, said with the supplier, focus on it;
 * 6. the CIT quarters page: the payments after the ledger check, in date
 *    order, saved; the issue's link and the address's #fct-payments land
 *    on the heading; left out of print; the CIT return links there;
 * 7. the words, in en, vi and pl.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as fctLib from '../src/lib/fctChoices';
import type { FctCandidate, VatFctPart } from '../src/lib/fctChoices';
import type { Lang } from '../src/lib/i18n';
import type { VatReturn } from '../src/lib/vatReturn';
import { amt, day } from '../src/lib/format';
import { LANGUAGES } from '../src/locales';
import {
  VAT_RETURN_OCTOBER,
  VAT_RETURN_USD_FCT,
} from '../gallery/sample/vatReturn';
import { CIT_USD_LEDGER, CIT_USD_QUARTERS } from '../gallery/sample/citVnd';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const VAT_PAGE = path.join(src, 'pages/VatReturn.vue');
const VAT_SHEET = path.join(src, 'components/VatReturnSheet.vue');
const CIT_PAGE = path.join(src, 'pages/CitQuarters.vue');
const CIT_RETURN_SHEET = path.join(src, 'components/CitReturnSheet.vue');
const TOKEN = 'synthetic-owner-key-fc1';
const MARKED = 'Mẫu nhà thầu A (sample)';
const OTHER = 'Mẫu nhà cung cấp B (sample)';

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
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
/** The owner, a named approver (APC-…) or a viewer. */
function signIn(
  lang: Lang = 'en',
  who: 'owner' | 'approver' | 'viewer' = 'owner'
) {
  const s = ses();
  if (who === 'viewer') s.signIn(TOKEN, 'Sample Viewer', 'viewer', null, null);
  else
    s.signIn(
      TOKEN,
      'Sample Owner',
      'approver',
      null,
      who === 'owner' ? 'owner' : 'APC-0001'
    );
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample-vn',
      name: 'Sample VN (sample)',
      currency: 'VND',
      timeZone: 'UTC',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample VN (sample)',
      currency: 'VND',
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
  });
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const en = () => words('en');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? e.message : String(e);
const fill = (w: string, v: Record<string, string>) =>
  w.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? `{${k}}`);
const inputOf = (n: TestNode | null | undefined) =>
  n ? allNodes(n).find((x) => x.tag === 'input') ?? null : null;
function check(n: TestNode | null | undefined, on: boolean) {
  const box = n?.tag === 'input' ? n : inputOf(n);
  if (!box) throw new Error('no checkbox');
  box.props.checked = on;
  (box as Any).checked = on;
  for (const key of ['onChange', 'onUpdate:modelValue']) {
    const h = box.props[key];
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function')
        key === 'onChange' ? f({ target: { checked: on } }) : f(on);
  }
  // v-model on a native checkbox listens on the element.
  const l = (box as Any).listeners?.change ?? [];
  for (const f of l) f({ target: box });
}

/* The synthetic VAT return, as the view answers for a saved list. */
function candidates(list: string[] | null): FctCandidate[] {
  const on = (list ?? []).length > 0;
  return [
    {
      party: OTHER,
      marked: false,
      terms: null,
      notDecided: ['VAT rate', 'CIT rate', 'contract price'],
      withheldInPeriod: true,
      inUse: on && (list ?? []).includes(OTHER),
    },
    {
      party: MARKED,
      marked: true,
      terms: {
        vatGroup: 'services',
        vatPercent: 5,
        citLine: 'services',
        citPercent: 5,
        priceIncludesTax: true,
        treatyCitReliefPercent: 0,
      },
      notDecided: [],
      withheldInPeriod: true,
      inUse: on,
    },
  ];
}
function vatReturn(list: string[] | null, base = VAT_RETURN_USD_FCT) {
  const on = (list ?? []).length > 0;
  const ret: VatReturn = {
    ...base,
    period: '2026-08',
    choices: {
      fctContractors:
        list === null
          ? { value: null, from: 'none' }
          : {
              value: list,
              from: 'saved',
              savedFor: '2026',
              savedOn: '2026-12-15',
              actionId: 'APA-0007',
            },
    },
    fctCandidates: candidates(list),
    indicators: base.indicators.map((i) =>
      on && ['23', '24'].includes(i.id)
        ? { ...i, ofWhichFct: i.id === '23' ? '1000000' : '50000' }
        : i
    ),
    notFilled: on
      ? base.notFilled
      : [
          {
            ids: ['23', '24'],
            why: 'Foreign contractor VAT is not included: no foreign contractors are chosen.',
          },
          ...base.notFilled,
        ],
    ledger: {
      ...base.ledger,
      ties: on,
      differences: on
        ? []
        : [
            {
              schemaName: 'JournalEntry',
              name: 'JV-FCT-SAMPLE-W',
              outputVat: '50',
              inputVat: '0',
              payableParties: [OTHER],
            },
          ],
      fct: on
        ? {
            entries: [
              {
                schemaName: 'JournalEntry',
                name: 'JV-FCT-SAMPLE-W',
                parties: [OTHER],
                vatWithheld: '50',
                inputVat: '0',
              },
            ],
            inputVat: '0',
          }
        : undefined,
    },
  };
  return ret;
}

/** The server: the view reads the saved list; the save keeps it. */
function server(
  start: string[] | null,
  refuse?: () => Error,
  /** Task w1215b: the answer reshaped (only some candidates, say). */
  shape: (r: VatReturn) => VatReturn = (r) => r
) {
  let saved = start;
  const reads: Any[] = [];
  const sent: Any[] = [];
  const focused: Any[] = [];
  const api = {
    view: async (_tk: string, name: string, q: Any = {}) => {
      reads.push([name, { ...q }]);
      return { vatReturn: shape(vatReturn(saved)) };
    },
    setApprovalSettings: async (_tk: string, body: Any) => {
      sent.push(JSON.parse(JSON.stringify(body)));
      if (refuse) throw refuse();
      saved = body.fctChoices.fctContractors ?? [];
      return {
        settings: {},
        changed: true,
        actionId: 'APA-0008',
        fctChoicesRequest: {
          year: body.fctChoices.year,
          changed: true,
          actionId: 'APA-0008',
          words: 'Saved.',
        },
      };
    },
  };
  return {
    reads,
    sent,
    focused,
    mocks: {
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': { api, token: () => TOKEN, handleError },
      'lib/fctChoices': {
        ...fctLib,
        focusTarget: (el: Any) => focused.push(el ?? null),
      },
    },
  };
}
const lastFocus = (s: { focused: Any[] }) =>
  s.focused[s.focused.length - 1] as TestNode | null;

/* 1. The logic --------------------------------------------------------- */

test('fc1 1: when each section shows and opens; what a save sends', (t) => {
  const none = vatReturn(null);
  const on = vatReturn([MARKED]);
  const off = vatReturn([]);
  const nothing: VatFctPart = {
    choices: { fctContractors: { value: null, from: 'none' } },
    fctCandidates: [],
  };
  t.deepEqual(
    [none, on, off, nothing].map(fctLib.vatFctShown),
    [true, true, true, false],
    'shown with a candidate or a saved list; hidden with neither (S3-1)'
  );
  t.ok(
    fctLib.vatFctShown({
      choices: {
        fctContractors: { value: [], from: 'saved', savedFor: '2026' },
      },
      fctCandidates: [],
    }),
    'a saved list alone shows it'
  );
  t.deepEqual(
    [none, on, off].map(fctLib.vatFctNeedsOwner),
    [true, true, false],
    'open: nothing saved; on with an unticked supplier withholding; off is settled'
  );
  t.notOk(
    fctLib.vatFctNeedsOwner(vatReturn([MARKED, OTHER])),
    'on with the supplier ticked and terms decided: one line'
  );
  const undecided = vatReturn([MARKED, OTHER]);
  undecided.fctCandidates![1] = {
    ...undecided.fctCandidates![1],
    notDecided: ['CIT rate'],
  };
  t.ok(
    fctLib.vatFctNeedsOwner(undecided),
    'a marked contractor withholding with a term not decided opens it'
  );
  t.deepEqual(
    [
      fctLib.contractorsToSave(none, true, []),
      fctLib.contractorsToSave(none, true, [OTHER]),
      fctLib.contractorsToSave(none, false, [OTHER]),
    ],
    [[MARKED], [MARKED, OTHER], []],
    'on: the marked and the ticked; off: none (the other’s tick kept aside)'
  );
  t.deepEqual(
    [
      fctLib.listChanged([MARKED, OTHER], [OTHER, MARKED]),
      fctLib.listChanged(null, []),
      fctLib.listChanged([MARKED], []),
    ],
    [false, false, true],
    'order aside'
  );
  t.deepEqual(
    fctLib.shortNames(['a', 'b', 'c', 'd', 'e']),
    { names: 'a, b, c', more: 2 },
    'three names, then a count'
  );
  t.deepEqual(
    [
      fctLib.fctSaveField({
        details: { field: 'fctChoices.fctContractors[1]' },
      }),
      fctLib.fctSaveField({ details: { field: 'fctChoices.year' } }),
      fctLib.fctSaveField(new Error('x')),
    ],
    [{ choice: 'fctContractors', index: 1 }, null, null],
    'a refusal’s row'
  );
  t.deepEqual(
    [
      fctLib.citFctShown(0, undefined),
      fctLib.citFctShown(1, undefined),
      fctLib.citFctShown(0, { value: [], from: 'saved' }),
    ],
    [false, true, true],
    'the CIT section: the year withholds, or a list is saved'
  );
  t.end();
});

/* 2. The VAT page, owner ----------------------------------------------- */

test('fc1 2: the owner chooses; Save and show saves once, reads again, focus on the status', async (t) => {
  signIn();
  const s = server(null);
  const page = await mountPage(VAT_PAGE, {
    route: '/vat-return?period=2026-08',
    mocks: s.mocks,
  });
  await settle(6);
  t.ok(page.one('fct-contractors'), 'the section');
  t.ok(
    page.before('vat-return-preview', 'fct-contractors') &&
      page.before('fct-contractors', 'vat-return-sheet'),
    'under the preview notice, above the form (A2)'
  );
  t.equal(page.one('fct-contractors')!.props['data-open'], 'true', 'open');
  t.equal(
    page.text('fct-contractors-from'),
    en()['fct.from.none'],
    'nothing saved yet'
  );
  const marked = page.one('fct-contractors-marked')!;
  t.ok(flat(marked).includes(MARKED), 'the marked contractor');
  t.ok(
    flat(marked).includes(
      fill(en()['fct.contractors.terms'], {
        vat: '5',
        cit: '5',
        price: en()['fct.contractors.priceIncludes'],
        treaty: '0',
      })
    ),
    'with its terms, from the server’s percents'
  );
  t.equal(
    page.byTest('fct-contractors-withheld').length,
    2,
    'each tagged "VAT withheld in this period"'
  );
  t.equal(
    page.one('fct-contractors-withheld')!.props['data-variant'],
    'outline',
    'an outline Badge (A3)'
  );
  const other = page.one('fct-contractors-other')!;
  t.equal(other.props['data-party'], OTHER, 'the other supplier');
  t.ok(
    flat(other).includes(
      fill(en()['fct.contractors.undecided'], {
        fields: [
          en()['fct.term.vatRate'],
          en()['fct.term.citRate'],
          en()['fct.term.price'],
        ].join(', '),
      })
    ),
    'what is not decided, in words'
  );
  t.equal(inputOf(other)!.props.disabled, true, 'off: its box disabled (A4)');
  check(page.one('fct-contractors-on'), true);
  await settle(2);
  t.equal(
    inputOf(page.one('fct-contractors-other'))!.props.disabled,
    false,
    'on: enabled at once'
  );
  check(page.one('fct-contractors-other'), true);
  await settle(2);
  const readsBefore = s.reads.length;
  await page.click('fct-contractors-save');
  await settle(6);
  t.deepEqual(
    s.sent,
    [
      {
        fctChoices: { year: '2026', fctContractors: [MARKED, OTHER] },
        approverId: 'Sample Owner',
        approverKind: 'human',
        reason: en()['fct.reason.contractors'],
      },
    ],
    'saved once: the marked and the ticked, for the period’s year'
  );
  t.equal(s.reads.length, readsBefore + 1, 'read again');
  t.deepEqual(
    s.reads[s.reads.length - 1],
    ['vat-return', { period: '2026-08' }],
    'the same period, no list in the address'
  );
  t.equal(
    page.one('fct-contractors')!.props['data-open'],
    'false',
    'settled: one line (S3-3)'
  );
  t.equal(
    page.text('fct-contractors-saved'),
    fill(en()['fct.saved'], { id: 'APA-0008' }),
    'the status says it'
  );
  t.equal(
    lastFocus(s)?.props.role,
    'status',
    'focus on the status (announced)'
  );
  t.ok(
    page
      .text('fct-contractors-line')
      .includes(
        fill(en()['fct.contractors.lineOn'], { names: `${OTHER}, ${MARKED}` })
      ),
    'the line: on, and who'
  );
  t.deepEqual(
    page.byTest('of-which-fct').map(flat),
    [
      fill(en()['fct.ofWhich'], { amount: amt('1000000', 'VND') }),
      fill(en()['fct.ofWhich'], { amount: amt('50000', 'VND') }),
    ].map((w) => w.replace(/\s+/g, ' ')),
    '"of which foreign contractors" under [23] and [24]'
  );
  await page.click('fct-contractors-change');
  check(page.one('fct-contractors-other'), false);
  await settle(2);
  t.equal(
    page.text('fct-contractors-saved'),
    '',
    'the last status goes at the first change (ask 2 S4-1)'
  );
  page.unmount();
  t.end();
});

/* 3. Settled, read-only, hidden ---------------------------------------- */

test('fc1 3: one line when settled; Change opens it; others read it; hidden with nothing to choose', async (t) => {
  signIn();
  const s = server([MARKED, OTHER]);
  const page = await mountPage(VAT_PAGE, {
    route: '/vat-return?period=2026-08',
    mocks: s.mocks,
  });
  await settle(6);
  t.equal(page.one('fct-contractors')!.props['data-open'], 'false', 'one line');
  t.equal(page.text('fct-contractors-change'), en()['fct.change'], 'Change');
  await page.click('fct-contractors-change');
  t.equal(page.one('fct-contractors')!.props['data-open'], 'true', 'open');
  t.equal(
    lastFocus(s)?.props['data-test'],
    'fct-contractors-on',
    'focus on the on/off'
  );
  t.equal(
    page.text('fct-contractors-from'),
    fill(en()['fct.from.saved'], { date: day('2026-12-15') }),
    'saved on'
  );
  page.unmount();

  for (const who of ['approver', 'viewer'] as const) {
    signIn('en', who);
    const r = server([MARKED, OTHER]);
    const p = await mountPage(VAT_PAGE, {
      route: '/vat-return?period=2026-08',
      mocks: r.mocks,
    });
    await settle(6);
    t.equal(p.text('fct-contractors-change'), en()['fct.show'], `${who}: Show`);
    await p.click('fct-contractors-change');
    t.equal(
      inputOf(p.one('fct-contractors-on')?.parent ?? null)?.props.disabled ??
        p.one('fct-contractors-on')!.props.disabled,
      true,
      `${who}: the on/off read-only`
    );
    t.equal(
      lastFocus(r)?.props['data-test'],
      'fct-contractors-heading',
      `${who}: Show focuses the heading (ask 2 S3-1)`
    );
    t.notOk(p.one('fct-contractors-save'), `${who}: no save`);
    t.equal(
      p.text('fct-contractors-not-owner'),
      en()['fct.notOwner'],
      `${who}: only the owner changes it`
    );
    p.unmount();

    // Saved off: the tie's link lands on the heading too (boxes disabled).
    const o = server([]);
    const off = await mountPage(VAT_PAGE, {
      route: '/vat-return?period=2026-08',
      mocks: o.mocks,
    });
    await settle(6);
    await off.click('vat-return-choose-contractor');
    await settle(2);
    t.equal(
      lastFocus(o)?.props['data-test'],
      'fct-contractors-heading',
      `${who}: the tie's link focuses the heading`
    );
    off.unmount();
  }

  signIn();
  const plain = await mountPage(VAT_PAGE, {
    route: '/vat-return?period=2026-10',
    mocks: {
      ...server(null).mocks,
      'lib/useApi': {
        api: {
          view: async () => ({
            vatReturn: {
              ...VAT_RETURN_OCTOBER,
              choices: { fctContractors: { value: null, from: 'none' } },
              fctCandidates: [],
            },
          }),
        },
        token: () => TOKEN,
        handleError,
      },
    },
  });
  await settle(6);
  t.ok(plain.one('vat-return-sheet'), 'the return');
  t.notOk(plain.one('fct-contractors'), 'no section with nothing to choose');
  plain.unmount();
  t.end();
});

test('vn11: a supplier whose terms aren’t decided links to the Foreign contractor tax page', async (t) => {
  for (const [who, words] of [
    ['owner', 'fct.contractors.setTerms'],
    ['approver', 'fct.contractors.seeTerms'],
    ['viewer', null],
  ] as const) {
    signIn('en', who);
    const page = await mountPage(VAT_PAGE, {
      route: '/vat-return?period=2026-08',
      mocks: server(null).mocks,
    });
    await settle(6);
    const link = page.one(`fct-contractors-terms-${OTHER}`);
    t.equal(
      link ? flat(link) : null,
      words && en()[words],
      words ? `${who}: the link` : 'a viewer: none, that page wouldn’t show it'
    );
    if (link) {
      const href = String(link.props.href);
      t.ok(
        href.startsWith('/contractor-tax?') &&
          new URLSearchParams(href.split('?')[1]).get('party') === OTHER &&
          href.endsWith('&from=vat-return&period=2026-08'),
        `${href}: the supplier, and the way back`
      );
    }
    t.equal(
      page.one(`fct-contractors-terms-${MARKED}`),
      null,
      'decided: no link'
    );
    page.unmount();
  }
  signIn();
});

/* 4. The sheet --------------------------------------------------------- */

test('fc1 4: the tie’s entries and link; the omission note’s words', async (t) => {
  for (const who of ['owner', 'viewer'] as const) {
    signIn('en', who);
    const s = server(null);
    const sheet = await mountPage(VAT_SHEET, {
      props: { ret: vatReturn(null) },
      mocks: s.mocks,
    });
    const note = flat(
      allNodes(sheet.root).find((n) =>
        flat(n).startsWith('Foreign contractor VAT is not included')
      ) ?? null
    );
    t.ok(
      note.includes(
        en()[
          who === 'owner'
            ? 'vatReturn.notFilled.23choose'
            : 'vatReturn.notFilled.23ask'
        ]
      ),
      `${who}: the omission points ${
        who === 'owner' ? 'at the section' : 'at the owner'
      }`
    );
    sheet.unmount();
  }
  signIn();
  const s = server(null);
  const page = await mountPage(VAT_PAGE, {
    route: '/vat-return?period=2026-08',
    mocks: s.mocks,
  });
  await settle(6);
  t.equal(
    page.text('vat-return-choose-contractor'),
    fill(en()['fct.chooseAbove'], { party: OTHER }),
    'the tie’s withholding row names the supplier'
  );
  await page.click('vat-return-choose-contractor');
  await settle(2);
  t.equal(
    lastFocus(s)?.props['data-test'],
    'fct-contractors-on',
    'off: the link focuses the on/off'
  );
  check(page.one('fct-contractors-on'), true);
  await settle(2);
  await page.click('vat-return-choose-contractor');
  await settle(2);
  const f = lastFocus(s);
  t.ok(
    f?.tag === 'input' && f.parent?.props['data-party'] === OTHER,
    'on: the link focuses that supplier’s box (S3-2)'
  );
  page.unmount();

  const on = await mountPage(VAT_SHEET, {
    props: { ret: vatReturn([MARKED, OTHER]) },
    mocks: server(null).mocks,
  });
  t.ok(
    on
      .text('vat-return-fct-entries')
      .includes(
        fill(en()['fct.tieEntry'], { parties: OTHER, vat: amt('50', 'USD') })
      ),
    'the contractors’ entries, left out of [28]'
  );
  t.notOk(on.one('vat-return-choose-contractor'), 'no link once in use');
  on.unmount();
  const css = fs.readFileSync(VAT_SHEET, 'utf8');
  t.ok(
    /vat-return-printing \.vat-return-no-print \{\s*display: none/.test(css),
    'the link is left out of print'
  );
  t.end();
});

/* 5. A refusal ---------------------------------------------------------- */

test('fc1 5: a refusal: at the button, with the supplier, focus on it; the list kept', async (t) => {
  signIn();
  const s = server(
    null,
    () =>
      new ApiError(
        404,
        'NOT_FOUND',
        `No party named ${OTHER}. Nothing was saved.`,
        { field: 'fctChoices.fctContractors[1]' }
      )
  );
  const page = await mountPage(VAT_PAGE, {
    route: '/vat-return?period=2026-08',
    mocks: s.mocks,
  });
  await settle(6);
  check(page.one('fct-contractors-on'), true);
  await settle(2);
  check(page.one('fct-contractors-other'), true);
  await settle(2);
  const reads = s.reads.length;
  await page.click('fct-contractors-save');
  await settle(4);
  t.ok(
    page
      .text('fct-contractors-save-failed')
      .startsWith(fill(en()['fct.saveFailed'], { why: `${OTHER}: ` })),
    'said with the supplier'
  );
  t.equal(s.reads.length, reads, 'no read again');
  t.equal(
    page.one('fct-contractors')!.props['data-open'],
    'true',
    'the list stays open'
  );
  t.equal(
    inputOf(page.one('fct-contractors-other'))!.props.checked,
    true,
    'the tick kept'
  );
  t.equal(lastFocus(s)?.props.tabindex, '-1', 'focus on the refusal');
  page.unmount();
  t.end();
});

/* 6. The CIT quarters page -------------------------------------------- */

function citServer(
  saved: string[] | null,
  /** Task w1215b: the contractor's payment made after the year end; a saved payment gone. */
  o: { late?: boolean; gone?: string[] } = {}
) {
  let list = saved;
  const s = server(null);
  const sent: Any[] = [];
  const reads: Any[] = [];
  const cand = (name: string, date: string, named: boolean) => ({
    schemaName: 'JournalEntry',
    name,
    date,
    amount: '50',
    parties: name.endsWith('B') ? [OTHER] : [],
    afterYearEnd: date > '2026-12-31',
    named,
  });
  const answer = () => ({
    ...CIT_USD_QUARTERS,
    year: 2026,
    choices: {
      note: 'synthetic',
      priorYearInQ1: { value: null, from: 'none' },
      fctPayments:
        list === null
          ? { value: null, from: 'none' }
          : {
              value: list,
              from: 'saved',
              savedOn: '2026-12-15',
              actionId: 'APA-0009',
            },
    },
    ledger: {
      ...CIT_USD_LEDGER,
      fct: {
        ...CIT_USD_LEDGER.fct!,
        stated: list !== null,
        candidates: [
          cand(
            'JV-SAMPLE-2002B',
            o.late ? '2027-01-15' : '2026-09-20',
            (list ?? []).includes('JV-SAMPLE-2002B')
          ),
          cand(
            'JV-SAMPLE-2001',
            '2026-07-20',
            (list ?? []).includes('JV-SAMPLE-2001')
          ),
        ],
      },
    },
    issues: [
      ...(list === null
        ? [{ code: 'CIT_FCT_PAYMENTS_UNSTATED', message: 'synthetic' }]
        : []),
      ...(o.gone
        ? [
            {
              code: 'FCT_SAVED_PAYMENT_GONE',
              message: 'synthetic',
              payments: o.gone,
              // A code of its own (w1215b verdict FU 1): the page reads it.
              account: '33349 - Sample CIT account (synthetic)',
            },
          ]
        : []),
    ],
  });
  const api = {
    view: async (_tk: string, name: string, q: Any = {}) => {
      reads.push([name, { ...q }]);
      return { citQuarters: answer() };
    },
    setApprovalSettings: async (_tk: string, body: Any) => {
      sent.push(JSON.parse(JSON.stringify(body)));
      list = body.fctChoices.fctPayments ?? [];
      return {
        settings: {},
        changed: true,
        actionId: 'APA-0010',
        fctChoicesRequest: {
          year: '2026',
          changed: true,
          actionId: 'APA-0010',
          words: 'Saved.',
        },
      };
    },
  };
  return {
    ...s,
    sent,
    reads,
    mocks: {
      ...s.mocks,
      'lib/useApi': { api, token: () => TOKEN, handleError },
    },
  };
}

test('fc1 6: the payments of foreign contractors’ CIT: after the ledger check, in date order, saved; the links land on it', async (t) => {
  signIn();
  const s = citServer(null);
  const page = await mountPage(CIT_PAGE, {
    route: '/cit-quarters?year=2026',
    mocks: s.mocks,
  });
  await settle(8);
  t.ok(page.one('fct-payments'), 'the section');
  t.ok(
    page.before('cit-ledger-check', 'fct-payments') ||
      page.before('cit-quarters-ledger', 'fct-payments'),
    'after the ledger check (B1)'
  );
  t.deepEqual(
    page.byTest('fct-payments-row').map((r) => r.parent?.props['data-name']),
    ['JV-SAMPLE-2001', 'JV-SAMPLE-2002B'],
    'in date order'
  );
  t.ok(
    page
      .text('fct-payments-row')
      .includes(fill(en()['fct.payments.withParty'], { party: OTHER })),
    'with the contractor’s payable'
  );
  t.equal(
    page.one('fct-payments-save')!.props['data-variant'],
    'outline',
    'an outline Save and show'
  );
  t.ok(
    page.one('cit-quarters-choose-payments'),
    'the unstated issue links here'
  );
  t.ok(
    flat(page.one('cit-quarters-choose-payments')?.parent ?? null).startsWith(
      en()['citQuarters.issue.CIT_FCT_PAYMENTS_UNSTATED']
    ),
    'in words, not the server’s English'
  );
  await page.click('cit-quarters-choose-payments');
  t.equal(
    lastFocus(s)?.props['data-test'],
    'fct-payments-title',
    'and lands on the heading (S3-2)'
  );
  check(
    page
      .byTest('fct-payments-row')
      .find((r) => r.parent?.props['data-name'] === 'JV-SAMPLE-2002B')!,
    true
  );
  await settle(2);
  const reads = s.reads.length;
  await page.click('fct-payments-save');
  await settle(6);
  t.deepEqual(
    s.sent.map((b) => [b.fctChoices, b.reason]),
    [
      [
        { year: '2026', fctPayments: ['JV-SAMPLE-2002B'] },
        en()['fct.reason.payments'],
      ],
    ],
    'saved once'
  );
  t.equal(s.reads.length, reads + 1, 'read again');
  t.equal(
    page.text('fct-payments-saved'),
    fill(en()['fct.saved'], { id: 'APA-0010' }),
    'the status'
  );
  t.equal(lastFocus(s)?.props.role, 'status', 'focus on the status');
  t.notOk(page.one('cit-quarters-choose-payments'), 'stated: no issue link');
  page.unmount();

  const h = citServer(null);
  const hashed = await mountPage(CIT_PAGE, {
    route: '/cit-quarters?year=2026#fct-payments',
    mocks: h.mocks,
  });
  await settle(8);
  t.equal(
    lastFocus(h)?.props['data-test'],
    'fct-payments-title',
    'the address’s #fct-payments lands on the heading'
  );
  hashed.unmount();

  signIn('en', 'viewer');
  const v = citServer(['JV-SAMPLE-2001']);
  const viewer = await mountPage(CIT_PAGE, {
    route: '/cit-quarters?year=2026',
    mocks: v.mocks,
  });
  await settle(8);
  t.notOk(viewer.one('fct-payments-save'), 'a viewer: no save');
  t.ok(
    viewer
      .byTest('fct-payments-row')
      .every((r) => inputOf(r)?.props.disabled === true),
    'a viewer: the boxes read-only'
  );
  t.equal(
    inputOf(
      viewer
        .byTest('fct-payments-row')
        .find((r) => r.parent?.props['data-name'] === 'JV-SAMPLE-2001')!
    )?.props.checked,
    true,
    'the saved one ticked'
  );
  viewer.unmount();

  const css = fs.readFileSync(
    path.join(src, 'components/CitQuartersSheet.vue'),
    'utf8'
  );
  t.ok(
    /cit-quarters-sheet \.fct-payments,[\s\S]*?display: none/.test(css),
    'the section is left out of print'
  );

  signIn();
  const cr = await mountPage(CIT_RETURN_SHEET, {
    props: {
      ret: {
        ...(await import('../gallery/sample/citReturn')).CIT_RETURN_PAYABLE,
        year: 2026,
        issues: [{ code: 'CIT_FCT_PAYMENTS_UNSTATED', message: 'synthetic' }],
      },
    },
    mocks: server(null).mocks,
  });
  const link = cr.one('cit-return-choose-payments');
  t.equal(
    link?.props.href,
    '/cit-quarters?year=2026#fct-payments',
    'the CIT return links to the section'
  );
  cr.unmount();
  t.end();
});

/* w1215b: fc1's follow-ups ----------------------------------------------- */

test('w1215b (fc1 FU 6): ticked on with nobody to include, Save says so and sends nothing', async (t) => {
  signIn();
  // Only the other supplier: nobody marked.
  const s = server(null, undefined, (r) => ({
    ...r,
    fctCandidates: (r.fctCandidates ?? []).filter((c) => !c.marked),
  }));
  const page = await mountPage(VAT_PAGE, {
    route: '/vat-return?period=2026-08',
    mocks: s.mocks,
  });
  await settle(6);
  t.notOk(page.one('fct-contractors-marked'), 'nobody marked');
  check(page.one('fct-contractors-on'), true);
  await settle(2);
  const reads = s.reads.length;
  await page.click('fct-contractors-save');
  await settle(6);
  t.deepEqual(
    [s.sent.length, s.reads.length - reads],
    [0, 0],
    'nothing sent, nothing read again'
  );
  // Product/UX w1215b S4-1: the section's error Alert, as its other
  // refusals; the status line is left for what was saved.
  t.deepEqual(
    [
      page.text('fct-contractors-save-failed'),
      page.one('fct-contractors-save-failed')?.props['data-tone'] ??
        page.one('fct-contractors-save-failed')?.props.tone,
      page.text('fct-contractors-saved'),
    ],
    [en()['fct.contractors.nothingToInclude'], 'error', ''],
    'the error Alert says why and the way out; the status says nothing'
  );
  // w1215b verdict v2 FU 1 (m11): focus is on the box holding the Alert,
  // not the status line (which has tabindex -1 too).
  const focused = lastFocus(s);
  t.deepEqual(
    [
      focused?.props.tabindex,
      focused?.props.role ?? null,
      !!focused &&
        allNodes(focused).some(
          (n) => n.props['data-test'] === 'fct-contractors-save-failed'
        ),
    ],
    ['-1', null, true],
    'focus on the refusal: the box holding the Alert'
  );
  t.equal(
    page.one('fct-contractors')!.props['data-open'],
    'true',
    'the section stays open'
  );
  // Ticking the supplier then saves it.
  check(page.one('fct-contractors-other'), true);
  await settle(2);
  t.notOk(
    page.one('fct-contractors-save-failed'),
    'the refusal goes at the first change'
  );
  await page.click('fct-contractors-save');
  await settle(6);
  t.deepEqual(
    s.sent.map((b) => b.fctChoices),
    [{ year: '2026', fctContractors: [OTHER] }],
    'then saved with the supplier'
  );
  page.unmount();
  t.end();
});

test('w1215b (fc1 FU 4, FU 8): a payment after the year end says so; a saved payment gone names the CIT account', async (t) => {
  signIn();
  const s = citServer(['JV-SAMPLE-2001'], {
    late: true,
    gone: ['JV-SAMPLE-1999'],
  });
  const page = await mountPage(CIT_PAGE, {
    route: '/cit-quarters?year=2026',
    mocks: s.mocks,
  });
  await settle(8);
  const row = (name: string) =>
    page
      .byTest('fct-payments-row')
      .find((r) => r.parent?.props['data-name'] === name)!;
  const late = (name: string) =>
    allNodes(row(name))
      .filter((n) => n.props['data-test'] === 'fct-payment-after-year-end')
      .map(flat);
  t.deepEqual(
    [late('JV-SAMPLE-2002B'), late('JV-SAMPLE-2001')],
    [[en()['fct.payments.afterYearEnd']], []],
    'the January payment says it was paid after 31 December; the one in the year doesn’t'
  );
  t.ok(
    flat(row('JV-SAMPLE-2002B')).includes(
      `${fill(en()['fct.payments.withParty'], { party: OTHER })}; ${
        en()['fct.payments.afterYearEnd']
      }`
    ),
    'after the contractor’s payable, in the same cell'
  );
  t.ok(
    flat(page.root).includes(
      fill(en()['fct.issue.paymentGone'], {
        account: '33349',
        names: 'JV-SAMPLE-1999',
      })
    ),
    'the gone payment’s words name the issue’s account, by its code'
  );
  page.unmount();

  const cr = await mountPage(CIT_RETURN_SHEET, {
    props: {
      ret: {
        ...(await import('../gallery/sample/citReturn')).CIT_RETURN_PAYABLE,
        year: 2026,
        issues: [
          {
            code: 'FCT_SAVED_PAYMENT_GONE',
            message: 'synthetic',
            payments: ['JV-SAMPLE-1999'],
            account: '3334 - Thuế thu nhập doanh nghiệp',
            from: 'get_cit_quarters',
          },
        ],
      },
    },
    mocks: server(null).mocks,
  });
  t.ok(
    flat(cr.root).includes(
      fill(en()['fct.issue.paymentGone'], {
        account: '3334',
        names: 'JV-SAMPLE-1999',
      })
    ),
    'on the CIT return too, by its code'
  );
  t.ok(
    ['en', 'vi', 'pl'].every((l) =>
      words(l as Lang)['fct.issue.paymentGone'].includes('{account}')
    ),
    'no account typed into the words, in any language'
  );
  cr.unmount();
  t.end();
});

/* 7. The words ---------------------------------------------------------- */

test('fc1 7: the words, in en, vi and pl', (t) => {
  const keys = Object.keys(en()).filter(
    (k) =>
      k.startsWith('fct.') ||
      /^vatReturn\.notFilled\.23[a-z]/.test(k) ||
      k === 'citQuarters.issue.CIT_FCT_PAYMENTS_UNSTATED'
  );
  t.ok(keys.length >= 40, `${keys.length} keys`);
  const holes = (w: string) => (w.match(/\{\w+\}/g) ?? []).sort().join();
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const w = words(lang);
    t.deepEqual(
      keys.filter((k) => !w[k] || w[k] === en()[k]),
      [],
      `${lang}: every key, in ${lang}`
    );
    t.deepEqual(
      keys.filter((k) => holes(w[k] ?? '') !== holes(en()[k])),
      [],
      `${lang}: the same placeholders`
    );
  }
  const used = new Set<string>();
  for (const f of [
    'components/FctContractorsSection.vue',
    'components/FctPaymentsSection.vue',
    'components/VatReturnSheet.vue',
    'components/CitQuartersSheet.vue',
    'components/CitReturnSheet.vue',
  ])
    for (const m of fs
      .readFileSync(path.join(src, f), 'utf8')
      .matchAll(/'(fct\.[\w.]+|vatReturn\.notFilled\.23[a-z]+)'/g))
      used.add(m[1]);
  t.deepEqual(
    [...used].filter((k) => !en()[k]),
    [],
    'every key the sections use is in en'
  );
  t.end();
});

test('fc1: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back', (t) =>
  takeBack(t, before, shared));
