/**
 * Issue 397: a notice that an agent's answer has is on its page too, for the
 * four answers an owner in Vietnam files tax from: the VAT invoice lists, the
 * VAT return, a household's tax and its returns.
 * - what the answers can hold is read from the server's source, so a new key
 *   fails here until the page says it or the table below says why not;
 * - contractors' VAT in [24], the 8 % invoices on the lists' page, and the
 *   count of notices on the paper and in the file, on synthetic data only.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import ts from 'typescript';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import type { VatReturn } from '../src/lib/vatReturn';
import { LANGUAGES } from '../src/locales';
import {
  VAT_RETURN_CONTRACTORS_PAID,
  VAT_RETURN_TAX_DAYS,
  VAT_RETURN_TAX_UNPAID,
  VAT_RETURN_OCTOBER,
} from '../gallery/sample/vatReturn';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const ROOT = path.resolve(__dirname, '../..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf-8');
const SHEET = 'ui/src/components/VatReturnSheet.vue';
const RETURN_PAGE = 'ui/src/pages/VatReturn.vue';
const LIST_PAGE = 'ui/src/pages/Vat.vue';
const SECTION = 'ui/src/components/FctContractorsSection.vue';
const CARS = 'ui/src/components/CarLimitSection.vue';
const FILED = 'ui/src/components/VatFiledSection.vue';
const TAX_CARD = 'ui/src/components/HouseholdTaxCard.vue';
const RETURNS_CARD = 'ui/src/components/HouseholdReturnsCard.vue';

const parse = (file: string) =>
  ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);

function find<T extends ts.Node>(
  root: ts.Node,
  is: (n: ts.Node) => n is T,
  fits: (n: T) => boolean
): T[] {
  const out: T[] = [];
  const walk = (n: ts.Node) => {
    if (is(n) && fits(n)) out.push(n);
    ts.forEachChild(n, walk);
  };
  walk(root);
  return out;
}
const nameOf = (n: ts.Node | undefined) =>
  n && (ts.isIdentifier(n) || ts.isStringLiteral(n)) ? n.text : '';

/** Sentences for a person, wherever they stand in an answer. */
const SENTENCE = /^(note|caveat|message|warning|read)$/;

/**
 * An answer's keys: the ones at its top, and each sentence below them. A
 * spread that isn't written out here is "...name".
 */
function keysOf(node: ts.Expression, at = ''): string[] {
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAwaitExpression(node) ||
    ts.isAsExpression(node)
  )
    return keysOf(node.expression, at);
  if (ts.isConditionalExpression(node))
    return [...keysOf(node.whenTrue, at), ...keysOf(node.whenFalse, at)];
  if (!ts.isObjectLiteralExpression(node)) return [];
  return node.properties.flatMap((p) => {
    if (ts.isSpreadAssignment(p)) return spread(p.expression, at);
    const key = nameOf(p.name);
    const own = !at || SENTENCE.test(key) ? [at + key] : [];
    return ts.isPropertyAssignment(p)
      ? [...own, ...keysOf(p.initializer, `${at}${key}.`)]
      : own;
  });
}
function spread(e: ts.Expression, at: string): string[] {
  if (
    ts.isParenthesizedExpression(e) ||
    ts.isAwaitExpression(e) ||
    ts.isAsExpression(e)
  )
    return spread(e.expression, at);
  if (ts.isConditionalExpression(e))
    return [...spread(e.whenTrue, at), ...spread(e.whenFalse, at)];
  if (ts.isObjectLiteralExpression(e)) return keysOf(e, at);
  if (ts.isIdentifier(e)) {
    const [made] = find(
      e.getSourceFile(),
      ts.isVariableDeclaration,
      (v) => nameOf(v.name) === e.text && !!v.initializer
    );
    const keys = made ? spread(made.initializer!, at) : [];
    if (keys.length) return keys;
  }
  const from = ts.isCallExpression(e) ? e.expression : e;
  return at ? [] : [`...${from.getText()}`];
}
const unique = (keys: string[]) => [...new Set(keys)].sort();

/** The strings of a union type. */
function unionOf(file: string, name: string): string[] {
  const [alias] = find(
    parse(file),
    ts.isTypeAliasDeclaration,
    (n) => n.name.text === name
  );
  return find(alias, ts.isStringLiteral, () => true).map((n) => n.text);
}
const membersOf = (file: string, name: string) =>
  find(parse(file), ts.isInterfaceDeclaration, (n) => n.name.text === name)
    .flatMap((n) => [...n.members])
    .map((m) => nameOf(m.name));

/** Where its page says a key: what stands in which file; or why it needn't. */
type Said = [file: string, words: string] | string;
const PLAIN = 'a figure or a name, not a notice';

const VAT_RETURN: Record<string, Said> = {
  preview: [RETURN_PAGE, "t('vatReturn.preview')"],
  form: PLAIN,
  source: 'where the form comes from; its notice is `preview`',
  period: PLAIN,
  declares: PLAIN,
  periodLabel: PLAIN,
  fromDate: PLAIN,
  toDate: PLAIN,
  deadline: [SHEET, '<TaxDueLine'],
  percentOfRevenueDays: [RETURN_PAGE, "t('vatReturn.percentDays'"],
  directMethodDays: [RETURN_PAGE, "t('vatReturn.directDays'"],
  '...ownDeclaration': [RETURN_PAGE, '|| ret?.ownDeclaration"'],
  '...vatMethodNotSaved': [RETURN_PAGE, 'v-if="ret?.vatMethodNotSaved"'],
  currency: PLAIN,
  indicators: PLAIN,
  choices: [SECTION, "t('fct.gone'"],
  'choices.note': 'how an agent passes the contractors',
  fctCandidates: [SECTION, "t('fct.contractors.markedTitle')"],
  reducedRate: [SHEET, "t('vatReturn.secondaryWhy'"],
  'reducedRate.note': [SHEET, "t('vatReturn.secondaryWhy'"],
  vatCut: [SHEET, '<VatCutInvoices'],
  salesAcross: [SHEET, '<SalesAcrossPeriods'],
  boughtBefore: [SHEET, '<BoughtBeforeDeduction'],
  'vatCut.note': [SHEET, '<VatCutInvoices'],
  ownTemplates: 'sales that are counted; the lists name each template',
  changes: [SHEET, '<VatReturnChanges'],
  contractorChanges: [SHEET, '<VatReturnContractorChanges'],
  below33311: [SHEET, "t('vatReturn.below33311'"],
  carLimit: [CARS, "t('carLimit.amount'"],
  filed: [FILED, "'vatFiled.on'"],
  lateDocuments:
    'issue 403: the owner’s list, from `vat-filed`; FILED_LATER names them',
  entriesAnswered:
    'issue 470: the owner’s answers, from `vat-filed` (VatFiledEntries)',
  purchasesWithoutVat: PLAIN,
  notByBank: [SHEET, '<NotByBankNotice'],
  namedFor: [SHEET, 'namedOf(i.id)'],
  statePage: 'the way to this page, for an agent to give to the owner',
  vatInCost: [RETURN_PAGE, "t('vatReturn.vatInCost'"],
  'vatInCost.message': [RETURN_PAGE, "t('vatReturn.vatInCost'"],
  fctInput: [SHEET, "t('vatReturn.fctPaid'"],
  'fctInput.read': 'what of the circular was read; `caveat` says what to do',
  'fctInput.caveat': [SHEET, "t('vatReturn.fctPaid'"],
  notFilled: [SHEET, "t('vatReturn.notFilledTitle')"],
  ledger: [SHEET, "t(plain('vatReturn.differs'))"],
  vndFrom: [SHEET, "t('vatReturn.vndFrom'"],
  issues: [SHEET, "t('vatReturn.issuesTitle')"],
  note: 'where the figures are read from; its notice is `preview`',
};

const VAT_LISTS: Record<string, Said> = {
  kind: PLAIN,
  fromDate: PLAIN,
  toDate: PLAIN,
  currency: PLAIN,
  vatAccounts: [LIST_PAGE, "t('vat.accounts'"],
  vndFrom: PLAIN,
  otherInputVat: 'which account holds the VAT; the return counts it',
  recounted: 'for the return: its `changes`',
  splitAnew: 'left out of the answer; for the return',
  selfPaid: 'for the return: its issue BILLS_OWE_VAT',
  selfOwed: 'left out of the answer; for the return',
  importVat: 'left out of the answer; for the return',
  notPaid: 'left out of the answer; for the return',
  mayOwe: 'left out of the answer; for the return',
  imports: 'issue 403: nothing makes a declaration yet; the page comes with it',
  rows: PLAIN,
  byRate: PLAIN,
  total: PLAIN,
  vatInCost: [LIST_PAGE, "t('vat.inCostSome'"],
  vatCut: [LIST_PAGE, '<VatCutInvoices'],
  'vatCut.note': [LIST_PAGE, '<VatCutInvoices'],
  leftoverDiscounts: [LIST_PAGE, "t('vat.leftover')"],
  'leftoverDiscounts.note': [LIST_PAGE, "t('vat.leftover')"],
  noVatPosted: [LIST_PAGE, 't(`vat.noVat.${kind}`)'],
  'noVatPosted.note': [LIST_PAGE, 't(`vat.noVat.${kind}`)'],
  '...vatMethodNotSaved': [LIST_PAGE, '<VatMethodNote'],
  unread: 'named by `vatElsewhere`',
  vatElsewhere: [LIST_PAGE, 'data-test="vat-elsewhere"'],
  'vatElsewhere.note': [LIST_PAGE, 'data-test="vat-elsewhere"'],
};

function check(
  t: test.Test,
  what: string,
  keys: string[],
  said: Record<string, Said>
) {
  t.deepEqual(
    keys.filter((k) => !(k in said)),
    [],
    `${what}: each part of the answer is on the page, or it says why not`
  );
  t.deepEqual(
    Object.keys(said).filter((k) => !keys.includes(k)),
    [],
    `${what}: and nothing that the answer no longer has`
  );
  t.deepEqual(
    Object.entries(said)
      .filter(([, s]) => typeof s !== 'string' && !read(s[0]).includes(s[1]))
      .map(([k]) => k),
    [],
    `${what}: the page has the words`
  );
}

test('397: each notice of the VAT return is on its page', (t) => {
  const literals = find(
    parse('agent-tools/tools/vatReturn.ts'),
    ts.isObjectLiteralExpression,
    (o) =>
      o.properties.some(
        (p) =>
          ts.isPropertyAssignment(p) &&
          nameOf(p.name) === 'form' &&
          nameOf(p.initializer) === '01/GTGT'
      )
  );
  t.equal(literals.length, 1, 'the answer is found');
  check(t, 'VAT return', unique(keysOf(literals[0])), VAT_RETURN);
  t.end();
});

test('397: each notice of the VAT invoice lists is on their page', (t) => {
  const literals = find(
    parse('agent-tools/tools/vnReports.ts'),
    ts.isObjectLiteralExpression,
    (o) =>
      o.properties.some(
        (p) => ts.isSpreadAssignment(p) && nameOf(p.expression) === 'cut'
      ) &&
      o.properties.some(
        (p) => ts.isSpreadAssignment(p) && nameOf(p.expression) === 'list'
      )
  );
  t.ok(literals.length, 'the answer is found');
  const keys = [
    ...membersOf('reports/vn/vatInvoiceList.ts', 'VatListResult'),
    ...keysOf(literals[0]).filter((k) => k !== '...list'),
  ];
  check(t, 'VAT lists', unique(keys), VAT_LISTS);
  t.end();
});

test('397: each note of a household’s tax and returns has a place on its card', async (t) => {
  const tax = await import('../src/lib/householdTax');
  const returns = await import('../src/lib/householdReturns');
  const taxCode: Said = [RETURNS_CARD, 'household-returns-tax-code'];
  // [the server's notes, the lists its card draws, those drawn otherwise]
  for (const [what, keys, lists, otherwise, picks] of [
    [
      'tax',
      unionOf('agent-tools/householdTax.ts', 'HouseholdTaxNote'),
      [...tax.CARD_NOTES],
      {
        noGroup: [TAX_CARD, "'householdTax.noGroupOwner'"],
        noLine: [TAX_CARD, "t('householdTax.noLineShort')"],
        mustSwitch: [TAX_CARD, 'w(mustSwitch.factWords)'],
      },
      (k: string) => read(TAX_CARD).includes(`n.key === '${k}'`),
    ],
    [
      'return',
      unionOf('regional/vnHouseholdReturns.ts', 'HouseholdReturnNote'),
      Object.values(returns.NOTE_PLACES).flat(),
      {
        under: [RETURNS_CARD, 'note(r.reason)'],
        beforeCrossing: [RETURNS_CARD, 'note(r.reason)'],
        over: [RETURNS_CARD, 'note(r.reason)'],
        taxCodeMissing: taxCode,
      },
      (k: string) => read(RETURNS_CARD).includes(` note('${k}')`),
    ],
    [
      'settlement',
      unionOf('agent-tools/householdIncomeTax.ts', 'HouseholdSettlementNote'),
      Object.values(returns.SETTLEMENT_NOTES).flat(),
      {
        // The only note of an answer without a form: all of its notes are said.
        notIncomeYear: [RETURNS_CARD, 'qtt.notes.map('],
        settlementDue: [RETURNS_CARD, 'household-returns-opened-due'],
        taxCodeMissing: taxCode,
      },
      (k: string) => read(RETURNS_CARD).includes(`qttNote('${k}')`),
    ],
  ] as [
    string,
    string[],
    string[],
    Record<string, Said>,
    (k: string) => boolean
  ][]) {
    t.ok(keys.length > 20, `${what}: the server's notes are read`);
    t.deepEqual(
      keys.filter((k) => !lists.includes(k) && !(k in otherwise) && !picks(k)),
      [],
      `${what}: no note is left out without a word`
    );
    t.deepEqual(
      Object.entries(otherwise)
        .filter(([, s]) => !read(s[0]).includes(s[1]))
        .map(([k]) => k),
      [],
      `${what}: those drawn by the card itself are there`
    );
  }
  t.end();
});

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function signIn(lang: Lang = 'en') {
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
  shared.signIn(
    'synthetic-owner-key',
    'Sample Owner',
    'approver',
    null,
    'owner'
  );
  Object.assign(shared.session, {
    lang,
    company: { id: 'sample-vn', name: 'Sample VN (sample)', currency: 'VND' },
    companyView: {
      companyName: 'Sample VN',
      currency: 'VND',
      country: 'Vietnam',
    },
  });
}
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const said = (lang: Lang, key: string, vars: Record<string, string> = {}) =>
  (LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>)[
    key
  ]
    .replace(/\{(\w+)\}/g, (_m, k: string) => vars[k])
    // As `flat`: Polish groups thousands with a no-break space.
    .replace(/\s+/g, ' ');
const mocks = (answers: Record<string, unknown>) => ({
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    token: () => 'synthetic-owner-key',
    handleError: String,
    api: { view: async (_t: string, name: string) => answers[name] ?? {} },
  },
});
const sheet = (ret: VatReturn) =>
  mountPage(path.join(ROOT, SHEET), { props: { ret }, mocks: mocks({}) });

/** Issue 258: of two periods. Made up. */
const SOLD = {
  count: 22,
  vat: '900000.00',
  net: '9000000.00',
  currency: 'VND',
  sales: Array.from({ length: 21 }, (_, i) => ({
    name: `SINV-${i + 1}`,
    party: 'Sample party',
    invoiceDate: '2027-01-05',
    delivered: '2026-12-30',
    vat: '40000.00',
    net: '400000.00',
  })),
};
const LEFT = {
  count: 1,
  shipments: [{ name: 'SHPM-7', party: 'Sample party', date: '2026-12-31' }],
};

/** Of [24]'s 5,000,000 in the sample. */
const PAID = '2000000.00';
const CUT = {
  invoices: [
    {
      schemaName: 'PurchaseInvoice',
      name: 'PINV-1',
      party: 'Sample party',
      invoiceDate: '2027-01-05',
      ended: true,
    },
  ],
};

test('397: contractors’ VAT in [24] says when it can be deducted', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as const) {
    signIn(lang);
    const { amt } = await import('../src/lib/format');
    const p = await sheet(VAT_RETURN_CONTRACTORS_PAID);
    const notice = p.one('vat-return-fct-paid');
    t.ok(
      flat(notice).includes(
        said(lang, 'vatReturn.fctPaid', { amount: amt(PAID, 'VND') })
      ),
      `${lang}: with the amount in [24]`
    );
    t.notOk(
      allNodes(p.root).some(
        (n) =>
          String(n.props.class ?? '').includes('vat-return-no-print') &&
          allNodes(n).includes(notice!)
      ),
      `${lang}: printed too`
    );
    t.match(
      flat(p.one('vat-return-secondary')),
      /\[32\], \[33\]/,
      `${lang}: the lines with 8 % sales`
    );
    t.doesNotMatch(
      flat(p.one('vat-return-secondary')),
      /\[2[345]\]/,
      `${lang}: not the lines with contractors’ VAT`
    );
    p.unmount();
  }
  signIn();
  for (const [why, vat] of [
    ['none withheld', '0.00'],
    ['taken back', '-2000000.00'],
  ]) {
    const p = await sheet({
      ...VAT_RETURN_CONTRACTORS_PAID,
      indicators: VAT_RETURN_CONTRACTORS_PAID.indicators.map((i) =>
        i.id === '24' ? { ...i, ofWhichFct: vat } : i
      ),
    });
    t.equal(p.one('vat-return-fct-paid'), null, `${why}: nothing to say`);
    p.unmount();
  }
  const p = await sheet(VAT_RETURN_OCTOBER);
  t.equal(p.one('vat-return-fct-paid'), null, 'no contractor: nothing');
  p.unmount();
  t.end();
});

test('450: every bill can be reached from the notice', async (t) => {
  signIn();
  const sales = SOLD.sales;
  const p = await sheet({
    ...VAT_RETURN_OCTOBER,
    boughtBefore: {
      since: '2026-10-01',
      here: { ...SOLD, count: sales.length + 2 },
      maybe: {
        ...{ count: 1, vat: '1', currency: 'VND' },
        bills: [
          { name: 'PINV-77', party: 'A', invoiceDate: '2026-10-09', vat: '1' },
        ],
      },
      message: '',
    },
  });
  const list = flat(p.one('vat-return-bought-here-list'));
  for (const s of sales) t.ok(list.includes(s.name), s.name);
  t.ok(flat(p.one('vat-return-bought-maybe-list')).includes('PINV-77'));
  t.ok(
    String(p.one('vat-return-bought-here-list')?.props.class).includes(
      'vat-return-print-only'
    ),
    'folded, and printed'
  );
  p.unmount();
  t.end();
});

test('226: when contractors’ VAT was paid, loud only if it wasn’t', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as const) {
    signIn(lang);
    const { amt, day } = await import('../src/lib/format');
    const { t: words } = await import('../src/lib/session');
    const n = await import('../src/lib/vatReturnNotices');
    let p = await sheet(VAT_RETURN_TAX_UNPAID);
    const loud = p.one('vat-return-contractor-tax-unpaid');
    const last = amt('5300000', 'VND').replace(/\s/g, ' ');
    t.ok(flat(loud).includes(last), `${lang}: [40] without it`);
    t.equal(loud?.props['data-level'] ?? 'attention', 'attention');
    t.equal(
      p.one('vat-return-fct-paid'),
      null,
      'it takes the general one’s place'
    );
    t.ok(p.one('vat-return-contractor-tax-later'), 'the part that is paid');
    p.unmount();
    p = await sheet(VAT_RETURN_TAX_DAYS);
    t.equal(p.one('vat-return-contractor-tax-unpaid'), null, 'nothing loud');
    for (const [key, date] of [
      ['later', '2026-11-12'],
      ['earlier', '2026-10-14'],
    ])
      t.ok(
        flat(p.one(`vat-return-contractor-tax-${key}`)).includes(day(date)),
        `${lang}: ${key}, the day`
      );
    t.ok(
      flat(p.one('vat-return-contractor-tax-later')).includes(
        said(lang, 'vatReturn.contractorTaxRead', {})
      ),
      `${lang}: a payment that names nobody`
    );
    p.unmount();
    t.deepEqual(
      n
        .vatReturnNotices(VAT_RETURN_TAX_DAYS)
        .filter((k) => /fctInput|contractorTax/.test(k)),
      [],
      'quiet lines aren’t counted'
    );
    t.deepEqual(
      n
        .vatReturnNotices(VAT_RETURN_TAX_UNPAID)
        .filter((k) => /fctInput|contractorTax/.test(k)),
      ['contractorTaxUnpaid'],
      'the loud one is, once'
    );
    t.ok(
      n
        .fileNotices(VAT_RETURN_TAX_DAYS, words, amt)
        .some((x) => x.includes(day('2026-11-12'))),
      `${lang}: in the file too`
    );
  }
  signIn();
  t.end();
});

test('397: the paper and the file say how many notices the page has', async (t) => {
  signIn();
  const n = await import('../src/lib/vatReturnNotices');
  const { vatReturnCsv } = await import('../src/lib/vatReturn');
  const { t: words } = await import('../src/lib/session');
  const { amt } = await import('../src/lib/format');
  const none: VatReturn = { ...VAT_RETURN_OCTOBER, issues: [] };
  t.deepEqual(n.vatReturnNotices(none), [], 'a return without a notice');
  const noBills = { rows: [], total: '0' };
  const more: [string, Partial<VatReturn>][] = [
    ['fctInput', { indicators: VAT_RETURN_CONTRACTORS_PAID.indicators }],
    ['vatCut', { vatCut: CUT }],
    ['invoicedLater', { salesAcross: { invoicedLater: SOLD } as Any }],
    ['deliveredEarlier', { salesAcross: { deliveredEarlier: SOLD } as Any }],
    // Issue 336.
    ['beforeDirect', { salesAcross: { beforeDirect: SOLD } as Any }],
    ['maybeBeforeDirect', { salesAcross: { maybeBeforeDirect: SOLD } as Any }],
    ['saidAfterDirect', { salesAcross: { saidAfterDirect: SOLD } as Any }],
    ['beforeDeduction', { salesAcross: { beforeDeduction: SOLD } as Any }],
    ['notInvoiced', { salesAcross: { notInvoiced: LEFT } as Any }],
    ['changes', { changes: {} as Any }],
    ['contractorChanges', { contractorChanges: {} as Any }],
    [
      'notByBank',
      {
        notByBank: { off: noBills, back: noBills, toCheck: [{}] } as Any,
      },
    ],
    ['boughtBefore', { boughtBefore: { here: SOLD } as Any }],
    ['vatInCost', { vatInCost: { invoices: 1, net: '10', vat: '1' } }],
    ['vatMethodNotSaved', { vatMethodNotSaved: { message: 'not saved' } }],
    [
      'otherMethodDays',
      {
        directMethodDays: [{ fromDate: '2026-10-01', toDate: '2026-10-02' }],
      },
    ],
    ['ownDeclaration', { ownDeclaration: { message: 'not in it' } }],
  ];
  for (const [key, part] of more)
    t.deepEqual(n.vatReturnNotices({ ...none, ...part }), [key], key);
  t.deepEqual(
    n.vatReturnNotices({
      ...none,
      vatCut: { invoices: [] },
      notByBank: { off: noBills, back: noBills, toCheck: [] } as Any,
      directMethodDays: [],
    }),
    [],
    'an empty part is no notice'
  );
  const all: VatReturn = Object.assign(
    { ...none },
    ...more.map(([, part]) => part),
    {
      salesAcross: {
        invoicedLater: SOLD,
        deliveredEarlier: SOLD,
        notInvoiced: LEFT,
        message: '',
      },
    }
  );
  const count = said('en', 'vatReturn.noticeCount', { count: '13' });
  t.deepEqual(
    n.fileNotices(all, words, amt),
    [count, said('en', 'vatReturn.fctPaid', { amount: amt(PAID, 'VND') })],
    'the file: the count, and the one on a figure of the form in full'
  );
  t.deepEqual(n.fileNotices(none, words, amt), [], 'nothing without a notice');
  const csv = vatReturnCsv(all, n.fileNotices(all, words, amt));
  const lines = csv.split('\r\n');
  t.ok(
    lines.findIndex((l) => l.startsWith('notice,')) > 0 &&
      lines.findIndex((l) => l.startsWith('notice,')) <
        lines.findIndex((l) => l.startsWith('indicator,')),
    'above the figures'
  );
  t.equal(lines.filter((l) => l.startsWith('notice,')).length, 2);
  t.equal(
    vatReturnCsv(none, []),
    vatReturnCsv(none),
    'and the file without a notice is as it was'
  );

  const paper = await sheet({
    ...VAT_RETURN_CONTRACTORS_PAID,
    issues: [],
  });
  const line = paper.one('vat-return-notice-count');
  t.equal(flat(line), said('en', 'vatReturn.noticeCount', { count: '1' }));
  t.ok(
    String(line?.props.class).includes('vat-return-print-only'),
    'on the paper only'
  );
  paper.unmount();
  const bare = await sheet(none);
  t.equal(bare.one('vat-return-notice-count'), null, 'none: no line');
  bare.unmount();
  t.end();
});

/** The line of the form that something stands under. */
const rowOf = (x: TestNode | null): string =>
  !x ? '' : String(x.props?.['data-indicator'] ?? '') || rowOf(x.parent);

test('455: an amount named for [37] or [38] is on the page, paper and file', async (t) => {
  const plain: VatReturn = { ...VAT_RETURN_OCTOBER, issues: [] };
  const named: VatReturn = {
    ...plain,
    namedFor: [
      {
        line: '37',
        amounts: [
          { period: '2026-08', amount: '300000.00' },
          { period: '2026-Q2', amount: '7000.00' },
        ],
      },
      { line: '38', amounts: [], undecided: true },
    ],
  };
  const n = await import('../src/lib/vatReturnNotices');
  const { vatReturnCsv } = await import('../src/lib/vatReturn');
  for (const lang of ['en', 'vi', 'pl'] as const) {
    signIn(lang);
    const { t: words } = await import('../src/lib/session');
    const { amt } = await import('../src/lib/format');
    const { periodName } = await import('../src/lib/carLimit');
    const without = said(lang, 'vatReturn.named.without');
    const open = said(lang, 'vatReturn.named.undecided');
    const amount = (value: string, period: string) =>
      said(lang, 'vatReturn.named.amount', {
        amount: amt(value, 'VND'),
        period,
      });
    const inWords = (period: string) => periodName(period, lang, words);
    const page = await sheet(named);
    const under = Object.fromEntries(
      plain.indicators.flatMap(({ id }) => {
        const row = page
          .byTest('named-for')
          .filter((x) => rowOf(x) === id)
          .map(flat);
        return row.length ? [[id, row]] : [];
      })
    );
    t.deepEqual(
      under,
      {
        37: [
          amount('300000.00', inWords('2026-08')),
          amount('7000.00', inWords('2026-Q2')),
        ],
        38: [open],
        ...{ 40: [without], 41: [without], 43: [without] },
      },
      `${lang}: under its line, and under what is worked out from it`
    );
    t.notOk(
      page
        .byTest('named-for')
        .some((x) => String(x.props.class).includes('no-print')),
      `${lang}: on the paper too`
    );
    page.unmount();
    const csv = vatReturnCsv(named, n.fileNotices(named, words, amt));
    const [above, figures] = csv.split('indicator,');
    for (const one of [
      `[37]: ${amount('300000.00', '2026-08')}`,
      `[37]: ${amount('7000.00', '2026-Q2')}`,
      `[38]: ${open}`,
      `[40]: ${without}`,
      `[43]: ${without}`,
    ])
      t.ok(above.replace(/\s+/g, ' ').includes(one), `${lang}: file: ${one}`);
    t.equal(
      figures,
      vatReturnCsv(plain).split('indicator,')[1],
      `${lang}: the figures stay as they are`
    );
  }
  signIn();
  const asked = await sheet({
    ...plain,
    namedFor: [{ line: '37', amounts: [], undecided: true }],
  });
  t.equal(asked.byTest('named-for').length, 1, 'no amount: nothing under [40]');
  asked.unmount();
  const none = await sheet(plain);
  t.equal(none.byTest('named-for').length, 0, 'nothing is named: no line');
  none.unmount();
  t.end();
});

test('258: sales of two periods are named on the return, printed too', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as const) {
    signIn(lang);
    const { amt, day } = await import('../src/lib/format');
    const on = (key: string, date: string) =>
      said(lang, `vatReturn.${key}`, { date: day(date) });
    const vat = amt(SOLD.vat, 'VND');
    const few = {
      ...SOLD,
      count: 2,
      sales: SOLD.sales.slice(0, 2),
    };
    const names = (key: string, date: string) =>
      few.sales.map((s) => `${s.name}, ${on(key, date)}`).join('; ');
    let p = await sheet({
      ...VAT_RETURN_OCTOBER,
      salesAcross: {
        invoicedLater: few,
        deliveredEarlier: few,
        notInvoiced: LEFT,
        message: 'for the agent',
      },
    });
    for (const [key, vars] of [
      [
        'invoicedLater',
        { count: '2', vat, names: names('acrossInvoiced', '2027-01-05') },
      ],
      [
        'deliveredEarlier',
        { count: '2', vat, names: names('acrossDelivered', '2026-12-30') },
      ],
      [
        'notInvoiced',
        { names: `SHPM-7, ${on('acrossDelivered', '2026-12-31')}` },
      ],
    ] as const) {
      const notice = p.one(`vat-return-${key}`);
      t.ok(
        flat(notice).includes(said(lang, `vatReturn.${key}`, vars)),
        `${lang}: ${key}: ${flat(notice).slice(0, 90)}`
      );
      t.notOk(
        allNodes(p.root).some(
          (n) =>
            String(n.props.class ?? '').includes('vat-return-no-print') &&
            allNodes(n).includes(notice!)
        ),
        `${lang}: ${key}: printed too`
      );
      t.equal(p.one(`vat-return-${key}-toggle`), null, 'nothing to unfold');
    }
    t.notOk(flat(p.root).includes('for the agent'), `${lang}: its own words`);
    p.unmount();

    p = await sheet({
      ...VAT_RETURN_OCTOBER,
      salesAcross: { invoicedLater: SOLD, message: '' },
    });
    const list = () => p.one('vat-return-invoicedLater-list');
    const toggle = () => p.one('vat-return-invoicedLater-toggle');
    const isFolded = () =>
      String(list()?.props.class).includes('vat-return-print-only');
    t.ok(
      flat(p.one('vat-return-invoicedLater')).startsWith(
        said(lang, 'vatReturn.invoicedLaterMany', { count: '22', vat })
      ),
      `${lang}: many: the sentence without the names`
    );
    t.ok(isFolded(), 'folded, and on paper');
    t.equal(
      flat(toggle()),
      said(lang, 'vatReturn.acrossShow', { count: '22' })
    );
    await p.click('vat-return-invoicedLater-toggle');
    t.notOk(isFolded(), 'unfolded');
    t.equal(flat(toggle()), said(lang, 'vatReturn.acrossHide'));
    t.ok(
      flat(list()).includes(
        `SINV-1, Sample party, ${on('acrossInvoiced', '2027-01-05')}`
      ) &&
        flat(list()).endsWith(
          said(lang, 'vatReturn.acrossMore', { count: '1' })
        ),
      `${lang}: one a line, and how many more`
    );
    await p.click('vat-return-invoicedLater-toggle');
    t.ok(isFolded(), 'folded again');
    p.unmount();
  }
  signIn();
  const kept = (name: string) => ({
    ...CUT.invoices[0],
    schemaName: 'SalesInvoice',
    name,
    ended: false,
  });
  const p = await sheet({
    ...VAT_RETURN_OCTOBER,
    salesAcross: { deliveredEarlier: SOLD, message: '' },
    vatCut: { invoices: [...CUT.invoices, kept('SINV-1'), kept('SINV-99')] },
  });
  t.match(flat(p.one('vat-return-cut-ended')), /PINV-1/);
  t.match(flat(p.one('vat-return-cut-kept')), /SINV-99/);
  t.doesNotMatch(
    flat(p.one('vat-return-cut-kept')),
    /SINV-1,/,
    'a sale the notice names isn’t asked about twice'
  );
  p.unmount();
  t.end();
});

test('397: Download gives the notices with the figures', async (t) => {
  signIn();
  const { amt } = await import('../src/lib/format');
  const files: [string, string][] = [];
  const page = await mountPage(path.join(ROOT, RETURN_PAGE), {
    route: '/vat-return?period=2026-10',
    mocks: {
      ...mocks({ 'vat-return': { vatReturn: VAT_RETURN_CONTRACTORS_PAID } }),
      'lib/download': {
        downloadText: (text: string, name: string) =>
          void files.push([name, text]),
      },
    },
  });
  await settle(10);
  await page.click('csv');
  await settle(4);
  t.equal(files.length, 1, 'one file');
  t.equal(files[0]?.[0], '01GTGT-2026-10.csv');
  for (const words of [
    said('en', 'vatReturn.noticeCount', { count: '1' }),
    said('en', 'vatReturn.fctPaid', { amount: amt(PAID, 'VND') }),
  ])
    t.ok(
      files[0]?.[1].includes(words.replace(/"/g, '""')),
      `in the file: ${words}`
    );
  page.unmount();
  t.end();
});

test('397: the VAT invoice lists name the 8 % invoices after its last day', async (t) => {
  signIn();
  const list = {
    kind: 'purchase',
    fromDate: '2027-01-01',
    toDate: '2027-01-31',
    currency: 'VND',
    vatAccounts: ['1331'],
    rows: [
      {
        invoice: 'PINV-1',
        date: '2027-01-05',
        invoiceSeries: null,
        invoiceNumber: null,
        invoiceDate: '2027-01-05',
        party: 'Sample party',
        taxId: null,
        isReturn: false,
        rate: '8',
        net: '1000000',
        vat: '80000',
      },
    ],
    byRate: [{ rate: '8', invoices: 1, net: '1000000', vat: '80000' }],
    total: { invoices: 1, net: '1000000', vat: '80000' },
  };
  const open = async (vatInvoices: unknown) => {
    const page = await mountPage(path.join(ROOT, LIST_PAGE), {
      route: '/vat?kind=purchase&from=2027-01-01&to=2027-01-31',
      mocks: mocks({ 'vat-invoices': { vatInvoices } }),
    });
    await settle(10);
    return page;
  };
  let page = await open({ ...list, vatCut: CUT });
  t.ok(
    flat(page.one('vat-return-cut')).includes(said('en', 'vatReturn.cutWhy')),
    'in the words of the return’s page'
  );
  t.match(flat(page.one('vat-return-cut-ended')), /PINV-1, Sample party/);
  page.unmount();
  page = await open(list);
  t.ok(page.one('vat-rates'), 'the list is there');
  t.equal(page.one('vat-return-cut'), null, 'without one, nothing');
  page.unmount();
  t.end();
});

test('397: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  takeBack(t, before, shared);
});
