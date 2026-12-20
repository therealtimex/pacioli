/**
 * #91 (task 91): the Donors page, rendered with the views mocked, on
 * synthetic data only (the issue's festival sponsor: 1,000 received, 120 in
 * return, 880 deductible; a 300 gift with nothing in return).
 * - The check on top: what needs a letter or a disclosure, or "nothing to
 *   send"; a donor with a letter due says so, a covered one "sent".
 * - Each donor's contributions: received, given in return (with what),
 *   deductible.
 * - "Letter (PDF)" POSTs the approver's donor-letter with the signed-in
 *   name and the year; "Value in return" POSTs contribution-value.
 * - en, vi and pl: the page's words come from the language, every key in
 *   all three.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  checkRows,
  donorYear,
  needsLetter,
  validValue,
} from '../src/lib/donors';
import type { DonorCheck, DonorsView } from '../src/lib/donors';
import { allNodes, mountedNodes, mountPage, settle, textOf } from './sfc';

const pages = path.resolve(__dirname, '../src/pages');

let sharedSession: typeof import('../src/lib/session') | null = null;
let savedSession: Record<string, unknown> | null = null;
let addedNavigator = false;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const posts: { what: string; body: Any }[] = [];
const views: string[] = [];
const focused: { sel: string; found: boolean }[] = [];

const donors = (): DonorsView => ({
  year: 2026,
  currency: 'USD',
  status: 'preview',
  contributionAccounts: [{ account: 'Event Sponsorships', kind: 'Cash' }],
  donors: [
    {
      party: 'Donor Beta',
      contributions: [
        {
          schemaName: 'JournalEntry',
          name: 'JV-1001',
          date: '2026-03-10',
          kind: 'Cash',
          amount: '300.00',
          valueInReturn: '0.00',
          description: null,
          deductible: '300.00',
          quidProQuo: false,
          lines: [
            {
              row: 'r1',
              account: 'Individual Gifts',
              amount: '300.00',
              value: '0.00',
              description: null,
            },
          ],
          acknowledged: true,
          acknowledgment: 'DACK-2026-0001',
        },
      ],
      inKind: [],
      adjustments: [
        {
          schemaName: 'JournalEntry',
          name: 'JV-1009',
          date: '2026-04-05',
          kind: 'Cash',
          amount: '-60.00',
          inLetter: false,
          returnedInFull: false,
        },
      ],
      total: '300.00',
      valueInReturn: '0.00',
      deductible: '300.00',
      lastAcknowledgment: { name: 'DACK-2026-0001', date: '2026-12-08' },
    },
    {
      party: 'Festival Sponsor',
      contributions: [
        {
          schemaName: 'SalesInvoice',
          name: 'SINV-1001',
          date: '2026-06-14',
          kind: 'Cash',
          amount: '1000.00',
          valueInReturn: '120.00',
          description: '2 festival tickets',
          deductible: '880.00',
          quidProQuo: true,
          lines: [
            {
              row: 'r2',
              account: 'Event Sponsorships',
              amount: '1000.00',
              value: '120.00',
              description: '2 festival tickets',
            },
          ],
          acknowledged: false,
          acknowledgment: null,
        },
      ],
      inKind: [],
      adjustments: [],
      total: '1000.00',
      valueInReturn: '120.00',
      deductible: '880.00',
      pledged: '500.00',
      pledges: [
        {
          schemaName: 'SalesInvoice',
          name: 'SINV-1004',
          date: '2026-11-01',
          kind: 'Cash',
          invoiced: '500.00',
          pledged: '500.00',
        },
      ],
      lastAcknowledgment: null,
    },
  ],
  unattributed: { count: 0, total: '0.00', note: '', entries: [] },
  letterMissing: [],
  note: '',
});
const item = (what: string) => ({
  party: 'Festival Sponsor',
  schemaName: 'SalesInvoice',
  name: 'SINV-1001',
  date: '2026-06-14',
  amount: '1000.00',
  valueInReturn: '120.00',
  reason: what,
});
/** Issue 219: a test's own check, from the usual one. */
let checkAs: ((c: DonorCheck) => DonorCheck) | null = null;
const check = (ok: boolean): DonorCheck => ({
  year: 2026,
  currency: 'USD',
  thresholds: { acknowledgment: '250.00', disclosure: '75.00' },
  missingAcknowledgments: ok ? [] : [item('ack')],
  missingDisclosures: ok ? [] : [item('disclosure')],
  inKindNotChecked: [],
  ok,
});

function mocks(
  lang: Lang,
  ok = false,
  country = 'United States',
  view: () => DonorsView = donors
) {
  if (!sharedSession) {
    if (typeof navigator === 'undefined') {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
      addedNavigator = true;
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    sharedSession =
      require('../src/lib/session') as typeof import('../src/lib/session');
    savedSession = { ...sharedSession.session };
  }
  Object.assign(sharedSession.session, {
    role: 'approver',
    name: 'Sample owner',
    lang,
    // 91b (Product/UX S3 4): Donors is a US company's page.
    companyView: {
      companyName: 'Example Community Fund',
      country,
      currency: 'USD',
    },
  });
  return {
    'lib/focusHeading': {
      ...focusHeading,
      // 91b: where the page moved focus, looked up a turn later as the
      // real focusAfter does (#id on the rendered page).
      focusAfter: (sel: string) =>
        new Promise<boolean>((resolve) =>
          setTimeout(() => {
            const id = /^#(.+)$/.exec(sel)?.[1];
            const found = mountedNodes().some((n) => n.props.id === id);
            focused.push({ sel, found });
            resolve(found);
          }, 0)
        ),
    },
    'lib/build': { checkBuild: async () => undefined },
    'lib/download': {
      downloadBytes: () => undefined,
      downloadText: () => undefined,
    },
    'lib/useApi': {
      api: {
        view: async (_tk: string, route: string) => {
          views.push(route);
          return route === 'donors'
            ? { donors: view() }
            : { donorCheck: checkAs?.(check(ok)) ?? check(ok) };
        },
        donorLetter: async (_tk: string, body: Any) => {
          posts.push({ what: 'letter', body });
          return {
            letter: {
              fileName: 'x.pdf',
              pdfBase64: 'JVBERg==',
              sha256: 'x',
              acknowledgment: 'DACK-2026-0002',
            },
          };
        },
        setContributionValue: async (_tk: string, body: Any) => {
          posts.push({ what: 'value', body });
          return { contributionValue: { changed: true, value: body.value } };
        },
        setDonorSettlementPurpose: async (_tk: string, body: Any) => {
          posts.push({ what: 'settlement', body });
          return { settlementPurpose: { changed: true } };
        },
      },
      token: () => 'synthetic-token',
      handleError: (e: unknown) =>
        e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
    },
  };
}

test('#91: the helpers', (t) => {
  t.equal(donorYear('2025', '2026-12-08'), '2025');
  t.equal(donorYear('20x5', '2026-12-08'), '2026', 'not a year: this year');
  t.equal(donorYear(undefined, '2026-12-08'), '2026');
  t.ok(needsLetter(check(false), 'Festival Sponsor'));
  t.notOk(needsLetter(check(false), 'Donor Beta'));
  t.ok(
    validValue('120.00') &&
      validValue('0') &&
      !validValue('-1') &&
      !validValue('1.234')
  );
  t.end();
});

test('#91 v2: words a treasurer reads right (Product/UX S3 3, 5, 7)', (t) => {
  const en = LANGUAGES.find((l) => l.code === 'en')!.messages;
  t.ok(
    en['donors.status.sent'].startsWith('Letter made'),
    'S3 3: "Letter made", not "sent"'
  );
  t.equal(en['donors.acknowledged.yes'], 'Made');
  t.ok(
    en['donors.none'].includes('Ask your agent'),
    'S3 5: the agent marks the accounts'
  );
  t.equal(
    en['donors.notInLetter'],
    'Not in the letter: check with your tax preparer.'
  );
  for (const l of LANGUAGES) {
    const words = `${l.messages['donors.status.sent']} ${l.messages['donors.acknowledged.yes']} ${l.messages['donors.letterHelp']}`;
    // 91b v2 (Product/UX S4 5): vi "danh sách cần gửi" is the list still
    // to send, not a letter sent.
    t.notOk(
      /sent|gửi|wysła/i.test(words.replace(/cần gửi/g, '')),
      `${l.code}: nothing says sent`
    );
  }
  t.end();
});

test('#91: every donors key in en, vi and pl', (t) => {
  const en = LANGUAGES.find((l) => l.code === 'en')!.messages;
  // A plural's forms are each language's own (vi has only .other).
  const keys = Object.keys(en).filter(
    (k) =>
      (k.startsWith('donors.') || k === 'nav.donors') &&
      !/\.(one|few|many)$/.test(k)
  );
  t.ok(keys.length > 30, `${keys.length} keys`);
  for (const l of LANGUAGES) {
    const missing = keys.filter((k) => !l.messages[k]);
    t.deepEqual(missing, [], `${l.code}: all there`);
  }
  t.end();
});

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`#91: the Donors page in ${lang}`, async (t) => {
    const m = LANGUAGES.find((l) => l.code === lang)!.messages;
    const page = await mountPage(path.join(pages, 'Donors.vue'), {
      route: '/donors?year=2026',
      mocks: mocks(lang),
    });
    t.ok(
      page.text('donors-preview').includes(m['donors.preview']),
      'the preview mark'
    );
    const listed = page.byTest('donors-check-list')[0];
    t.ok(listed, 'the check lists what is missing');
    const items = allNodes(listed).filter(
      (n) => n.props['data-document'] === 'SINV-1001'
    );
    // 91b (Product/UX v1 S4 1): one line, a letter with a disclosure.
    t.deepEqual(
      items.map((n) => n.props['data-what']),
      ['ack-disclosure'],
      'a letter and a disclosure, in one line'
    );
    const sponsor = page.where('data-party', 'Festival Sponsor')[0];
    const beta = page.where('data-party', 'Donor Beta')[0];
    const text = (n: Any) => textOf(n);
    t.ok(
      text(sponsor).includes(m['donors.status.due']),
      'the sponsor: letter due'
    );
    t.ok(
      text(sponsor).includes('2 festival tickets'),
      'what was given in return'
    );
    t.ok(
      text(beta).includes(m['donors.status.sent'].split('{')[0].trim()),
      'Beta: letter sent'
    );
    t.ok(page.text('donor-totals').length > 0, 'totals shown');
    // v2 addendum (lead): an unpaid invoice is pledged, not received.
    t.ok(
      page.text('donor-pledged').includes(m['donors.pledged']) &&
        page.text('donor-pledged').includes('SINV-1004'),
      'the sponsor: pledged, not yet received, with the invoice'
    );
    // v2 (lead): a journal refund the books can't tie to one gift is not in
    // the letter, and the card says so beside it.
    t.ok(
      page.text('donor-adjustment-note').includes(m['donors.notInLetter']),
      'beside the refund: not in the letter'
    );

    posts.length = 0;
    await page.clickWhere('data-test', 'donor-letter');
    t.equal(posts[0]?.what, 'letter', 'Letter (PDF) POSTs the donor letter');
    t.equal(posts[0]?.body.year, 2026);
    t.equal(posts[0]?.body.approverId, 'Sample owner', 'as the signed-in name');
    t.equal(posts[0]?.body.approverKind, 'human');
    page.unmount();
  });
}

/** The page in en, with a view of its own. */
const mountDonors = (view: () => DonorsView = donors, country?: string) =>
  mountPage(path.join(pages, 'Donors.vue'), {
    route: '/donors?year=2026',
    mocks: mocks('en', false, country, view),
  });
const en = () => LANGUAGES.find((l) => l.code === 'en')!.messages;
const node = (page: Any, id: string) =>
  allNodes(page.root).find((n) => n.props.id === id) ?? null;
const input = async (page: Any, id: string, value: string) => {
  (node(page, id)!.props.onInput as (e: unknown) => void)({
    target: { value },
  });
  await settle();
};
const submit = async (page: Any) => {
  const f = page.one('donor-value-form');
  await (f.props.onSubmit as (e: unknown) => unknown)({
    preventDefault() {},
  });
  await settle();
};
const lastFocus = () => focused[focused.length - 1];

test('91b item 1 (Product/UX S3 2, v2 S4 2): focus in the value form', async (t) => {
  const page = await mountDonors();
  focused.length = 0;
  await page.clickWhere('id', 've-r2');
  t.ok(page.one('donor-value-form'), 'the form is open');
  t.deepEqual(lastFocus(), { sel: '#v-r2', found: true }, 'on open: Value');

  await input(page, 'v-r2', '12.345');
  await submit(page);
  t.deepEqual(
    lastFocus(),
    { sel: '#v-r2', found: true },
    'a refused value: Value'
  );
  const err = allNodes(page.root).find(
    (n) => n.props['data-test'] === 'field-error'
  );
  t.ok(err?.props.id, 'the error has an id');
  t.equal(
    node(page, 'v-r2')?.props['aria-describedby'],
    err?.props.id,
    'and Value is described by it'
  );

  await input(page, 'v-r2', '25.00');
  await input(page, 'd-r2', '');
  await submit(page);
  t.deepEqual(
    lastFocus(),
    { sel: '#d-r2', found: true },
    'no description: "What was given"'
  );
  t.equal(
    node(page, 'd-r2')?.props['aria-describedby'],
    allNodes(page.root).find((n) => n.props['data-test'] === 'field-error')
      ?.props.id,
    'which the error describes'
  );

  // Cancel: back to the row's button.
  await page.clickWhere('data-test', 'donor-value-cancel');
  t.notOk(page.one('donor-value-form'), 'Cancel closes');
  t.deepEqual(
    lastFocus(),
    { sel: '#ve-r2', found: true },
    'Cancel: the button'
  );

  // Escape closes, focus back on the button.
  await page.clickWhere('id', 've-r2');
  const f = page.one('donor-value-form');
  await (f.props.onKeydown as (e: unknown) => unknown)({
    key: 'Escape',
    preventDefault() {},
    stopPropagation() {},
  });
  await settle();
  t.notOk(page.one('donor-value-form'), 'Escape closes');
  t.deepEqual(
    lastFocus(),
    { sel: '#ve-r2', found: true },
    'Escape: the button'
  );

  // Save: back to the button.
  await page.clickWhere('id', 've-r2');
  await input(page, 'v-r2', '120.00');
  await input(page, 'd-r2', '2 festival tickets');
  await submit(page);
  t.equal(posts[posts.length - 1]?.what, 'value', 'saved');
  t.deepEqual(lastFocus(), { sel: '#ve-r2', found: true }, 'Save: the button');

  // v1 S4 6: each button names its document.
  t.equal(
    node(page, 've-r2')?.props['aria-label'],
    en()['donors.value.editFor'].replace('{document}', 'SINV-1001'),
    'Value in return, SINV-1001'
  );
  page.unmount();
});

test('91b item 2 (Product/UX S3 4): Donors is for a US nonprofit or private foundation only (task w1215b)', async (t) => {
  const { session: ses } = await import('../src/lib/session');
  const was = ses.companyView;
  const navFor = async (country: string, more: Record<string, string> = {}) => {
    ses.companyView = {
      companyName: 'x',
      currency: 'USD',
      country,
      ...more,
    } as never;
    const n = await mountPage(
      path.join(__dirname, '../src/components/SectionPage.vue'),
      // G3 S6: Reports' links are on its own page.
      { route: '/reports', props: { section: 'nav.reports' } }
    );
    const has = allNodes(n.root).some(
      (x) => x.tag === 'a' && x.props.href === '/donors'
    );
    n.unmount();
    return has;
  };
  t.deepEqual(
    [
      await navFor('United States', {
        organizationType: 'nonprofit',
        reportingPack: 'us-nonprofit',
      }),
      await navFor('United States', {
        organizationType: 'private-foundation',
        reportingPack: 'us-nonprofit',
      }),
      await navFor('United States', { organizationType: 'c-corp' }),
      await navFor('United States', {
        organizationType: 'hoa',
        reportingPack: 'us-hoa',
      }),
      await navFor('Vietnam'),
      await navFor('Poland'),
    ],
    [true, true, false, false, false, false],
    'listed for a US nonprofit and a private foundation; not a C corp, an HOA or another country'
  );
  ses.companyView = was;
  views.length = 0;
  const page = await mountDonors(donors, 'Vietnam');
  t.equal(
    page.text('donors-not-us'),
    en()['donors.notUs'],
    'opened directly elsewhere, the page says so'
  );
  t.deepEqual(views, [], 'and reads nothing');
  t.notOk(page.one('donors-check'), 'no check');
  page.unmount();
});

test('91b item 3 (Product/UX S3 6): entries with no donor, as links, and what to do', async (t) => {
  const one = () => ({
    ...donors(),
    unattributed: {
      count: 1,
      total: '45.00',
      note: '',
      entries: [
        {
          schemaName: 'JournalEntry',
          name: 'JV-1020',
          date: '2026-09-01',
          amount: '45.00',
        },
      ],
    },
  });
  const page = await mountDonors(one);
  const text = page.text('donors-unattributed');
  t.ok(text.includes('1 entry '), `"1 entry", not "1 entries" (${text})`);
  t.ok(
    text.includes(en()['donors.unattributedHow']),
    'reverse it and enter it again with the donor'
  );
  t.ok(
    allNodes(page.one('donors-unattributed')).some(
      (n) => n.tag === 'a' && String(n.props.href).includes('JV-1020')
    ),
    'the entry is a link'
  );
  page.unmount();
  // Each language has its own plural forms (vi one, pl four): the "ui
  // i18n" test in testApprovalUi checks them all.
  for (const l of LANGUAGES)
    t.ok(l.messages['donors.unattributed.other'], `${l.code}: the count`);
});

test('91b item 4 (Product/UX S3 8; v2 S4 1): the page says what the letter misses', async (t) => {
  const missing = (letterMissing: ('address' | 'ein')[]) => (): DonorsView => ({
    ...donors(),
    letterMissing,
  });
  const page = await mountDonors(missing(['address', 'ein']));
  t.equal(
    page.text('donors-letter-missing'),
    en()['donors.missing.both'],
    'the address and the EIN, in one sentence'
  );
  t.equal(
    en()['donors.missing.both'],
    "The letters are missing the company's address and EIN. Ask your agent to set them.",
    'v2 S4 1: the words'
  );
  t.ok(page.before('donors-letter-missing', 'donor'), 'above the donors');
  page.unmount();
  const one = await mountDonors(missing(['ein']));
  t.equal(
    one.text('donors-letter-missing'),
    en()['donors.missing.ein'],
    'only the EIN when only it is missing'
  );
  one.unmount();
  const fine = await mountDonors();
  t.notOk(
    fine.one('donors-letter-missing'),
    'nothing said when nothing is missing'
  );
  fine.unmount();
  // 91b v3 (Product/UX S4): the vi words.
  const vi = LANGUAGES.find((l) => l.code === 'vi')!.messages;
  t.deepEqual(
    [
      vi['donors.missing.address'],
      vi['donors.missing.ein'],
      vi['donors.missing.both'],
    ],
    [
      'Thư đang thiếu địa chỉ công ty. Hãy nhờ agent bổ sung địa chỉ.',
      'Thư đang thiếu EIN của công ty. Hãy nhờ agent bổ sung EIN.',
      'Thư đang thiếu địa chỉ và EIN của công ty. Hãy nhờ agent bổ sung cả hai.',
    ],
    'vi: bổ sung, and cả hai for both'
  );
  for (const l of LANGUAGES)
    t.notOk(
      Object.entries(l.messages).some(
        ([k, v]) => k.startsWith('donors.') && /organis/i.test(v)
      ),
      `${l.code}: no "organisation"`
    );
});

test('91b v2: the later-year credit note, the words, Value described by its warning', async (t) => {
  const m = en();
  const page = await mountDonors(() => {
    const v = donors();
    v.donors[0].adjustments.push({
      schemaName: 'SalesInvoice',
      name: 'SINV-1008',
      date: '2027-02-01',
      kind: 'Cash',
      amount: '-100.00',
      inLetter: false,
      returnedInFull: false,
      laterYear: {
        gift: 'SINV-1008',
        giftYear: 2026,
        creditNotes: [
          {
            schemaName: 'SalesInvoice',
            name: 'SINV-1009',
            date: '2027-02-01',
            amount: '-100.00',
          },
        ],
      },
    });
    // S4 4: a letter made for a gift now pledged, nothing received.
    v.donors.push({
      party: 'Donor Delta',
      contributions: [],
      inKind: [],
      adjustments: [],
      total: '0.00',
      valueInReturn: '0.00',
      deductible: '0.00',
      pledged: '50.00',
      pledges: [],
      lastAcknowledgment: {
        name: 'DACK-2026-0003',
        date: '2026-12-08',
        total: '50.00',
      },
    });
    v.donors[1].contributions[0].lines[0].value = '1200.00';
    return v;
  });
  // S3 1.
  const row = allNodes(page.one('donor-adjustments')).find(
    (n) => n.props['data-test'] === 'donor-later-credit-note'
  );
  t.ok(row, 'the later-year row');
  const rowText = textOf(row!).replace(/\s+/g, ' ');
  t.ok(
    allNodes(row!).some(
      (n) => n.tag === 'a' && String(n.props.href).includes('SINV-1009')
    ),
    'it links to the credit note'
  );
  t.ok(
    rowText.includes(
      m['donors.laterCreditNote']
        .replace('{gift}', 'SINV-1008')
        .replace(/\{year\}/g, '2026')
    ),
    `a credit note on SINV-1008 (a 2026 gift); the 2026 letter isn't changed (${rowText})`
  );
  t.ok(
    m['donors.adjustmentsHelp'] ===
      'Refunds and gifts returned in full are taken off Net received. A credit note in the gift’s own year is taken off that gift, in the letter too; one in a later year isn’t, and is listed here.',
    'v4: the help names Net received; a later year is not netted'
  );
  // S4 4.
  const delta = page.where('data-party', 'Donor Delta')[0];
  t.ok(
    textOf(delta).includes(
      m['donors.status.madeNothingNow']
        .replace('{date}', '2026-12-08')
        .replace('{amount}', '50.00')
    ),
    'Letter made 2026-12-08 for 50.00; nothing received now'
  );
  // S4 3.
  t.equal(
    m['donors.unattributedHow'],
    'Ask your agent to reverse it and enter it again with the donor on the line.'
  );
  // S4 5.
  t.ok(
    LANGUAGES.find((l) => l.code === 'vi')!.messages[
      'donors.letterHelp'
    ].includes('khoản này không còn trong danh sách cần gửi'),
    'vi: the help says the gift leaves the list'
  );
  // S4 2: the over-the-gift warning describes Value.
  await page.clickWhere('id', 've-r2');
  const over = allNodes(page.root).find(
    (n) => n.props['data-test'] === 'donor-value-over' && n.props.id
  );
  t.ok(over, 'the warning in the form has an id');
  t.ok(
    String(node(page, 'v-r2')?.props['aria-describedby'] ?? '')
      .split(' ')
      .includes(String(over?.props.id)),
    'and Value is described by it'
  );
  page.unmount();
});

test('91b v3: the card headline is the letter; net received only when it differs', async (t) => {
  const m = en();
  const page = await mountDonors(() => {
    const v = donors();
    // Beta: 300 in the letter, a 60 journal refund under Adjustments.
    v.donors[0].total = '240.00';
    v.donors[0].deductible = '240.00';
    v.donors[0].letter = {
      total: '300.00',
      valueInReturn: '0.00',
      deductible: '300.00',
    };
    v.donors[1].letter = {
      total: '1000.00',
      valueInReturn: '120.00',
      deductible: '880.00',
    };
    return v;
  });
  const card = (party: string) => page.where('data-party', party)[0];
  const totals = (party: string) =>
    allNodes(card(party)).find((n) => n.props['data-test'] === 'donor-totals');
  const beta = textOf(totals('Donor Beta')!).replace(/\s+/g, ' ');
  t.ok(beta.includes(m['donors.inLetter']), `labelled In the letter (${beta})`);
  t.equal(m['donors.inLetter'], 'In the letter');
  t.deepEqual(
    allNodes(totals('Donor Beta')!)
      .filter((n) => n.tag === 'dd')
      .map((n) => textOf(n).trim()),
    ['300.00', '0.00', '300.00'],
    'Beta: 300 / 0 / 300, as the letter has them'
  );
  const net = allNodes(card('Donor Beta')).find(
    (n) => n.props['data-test'] === 'donor-net-received'
  );
  t.ok(
    net &&
      textOf(net)
        .replace(/\s+/g, ' ')
        .includes(
          m['donors.netReceived']
            .replace('{year}', '2026')
            .replace('{amount}', '240.00')
        ),
    `Net received in 2026: 240.00 (${net && textOf(net)})`
  );
  t.ok(
    allNodes(card('Donor Beta')).some(
      (n) => n.props['data-test'] === 'donor-adjustments'
    ),
    'the Adjustments row stays'
  );
  t.notOk(
    allNodes(card('Festival Sponsor')).some(
      (n) => n.props['data-test'] === 'donor-net-received'
    ),
    'no net line when the letter and the net agree'
  );
  for (const l of LANGUAGES)
    t.ok(
      l.messages['donors.inLetter'] && l.messages['donors.netReceived'],
      `${l.code}: the words`
    );
  page.unmount();
});

test('91b item 5: the S4s on the page', async (t) => {
  const m = en();
  const page = await mountDonors(() => {
    const v = donors();
    const s = v.donors[1];
    // v2 S4 3: made for 300, changed since.
    s.contributions[0].madeFor = {
      acknowledgment: 'DACK-2026-0001',
      amount: '300.00',
    };
    // #220: an unresolved settlement is separate from the known cash.
    s.contributions[0].writtenOff = '400.00';
    s.contributions[0].unresolved = '400.00';
    s.contributions[0].settlementReviews = [{
      sourceType: 'Payment', sourceName: 'PAY-1001', sourceRow: 'pay-row-1',
      invoice: 'SINV-1001', date: '2026-06-15', amount: '400.00',
      purpose: 'unknown', evidence: null, setBy: null, setAt: null,
    }];
    // Product/UX S3: not once a letter covers it.
    v.donors[0].contributions[0].writtenOff = '10.00';
    v.donors[0].contributions[0].acknowledged = true;
    // v1 S4 5: a value above the gift.
    s.contributions[0].lines[0].value = '1200.00';
    // v1 S4 7: an in-kind-only donor.
    v.donors.push({
      party: 'Donor Zeta',
      contributions: [],
      inKind: [
        {
          ...s.contributions[0],
          kind: 'In-kind',
          name: 'JV-1030',
          note: '',
        },
      ],
      adjustments: [],
      total: '0.00',
      valueInReturn: '0.00',
      deductible: '0.00',
      lastAcknowledgment: null,
    });
    return v;
  });
  // v1 S4 1: one line for a letter with a disclosure.
  const items = allNodes(page.one('donors-check-list')).filter(
    (n) => n.props['data-document'] === 'SINV-1001'
  );
  t.equal(items.length, 1, 'SINV-1001 is listed once');
  t.ok(
    textOf(items[0]).includes(
      m['donors.check.needsAckAndDisclosure'].replace('{value}', '120.00')
    ),
    'needs a letter with a disclosure of the 120.00'
  );
  // v1 S4 2: said once, under the check.
  t.equal(page.byTest('donors-letter-help').length, 1, 'the letter help once');
  t.ok(
    page.before('donors-check', 'donors-letter-help') &&
      page.before('donors-letter-help', 'donor'),
    'under the check'
  );
  // v1 S4 3.
  t.equal(
    m['donors.inKind.help'],
    'Letters for gifts of goods come later. They describe the gift without a value.'
  );
  // v2 S4 3.
  const sponsor = page.where('data-party', 'Festival Sponsor')[0];
  t.ok(
    textOf(sponsor).includes(
      m['donors.acknowledged.changed'].replace('{amount}', '300.00')
    ),
    'Made for 300.00, changed since'
  );
  // #220: the exact gift/settlement pair is reviewed before totals.
  const off = page.byTest('donor-settlement-review');
  t.equal(off.length, 1, 'one donor needs settlement review');
  t.ok(textOf(off[0]).includes('SINV-1001') && textOf(off[0]).includes('PAY-1001') && textOf(off[0]).includes('400.00'), 'exact pair and gift share');
  t.equal(page.byTest('donor-letter-held').length, 1, 'letter hold explained');
  t.ok(textOf(sponsor).includes(m['donors.settlement.unresolvedTotal'].replace('{amount}', '400.00')), 'unresolved is separate from counted total');
  t.ok(
    textOf(sponsor).indexOf(textOf(off[0]).trim()) <
      textOf(sponsor).indexOf(m['donors.inLetter']),
    'before what is in the letter'
  );
  // Issue 219: how to correct it, on the donor it is about only; and what
  // the totals count, in the note under the check.
  t.deepEqual(
    page
      .where('data-test', 'donor')
      .filter((n) => textOf(n).includes(m['donors.changedHow']))
      .map((n) => n.props['data-party']),
    ['Festival Sponsor'],
    'how to send a corrected letter'
  );
  t.ok(
    textOf(page.one('donors-letter-help')).includes(m['donors.receivedOnly']),
    'the totals count money received'
  );
  // v1 S4 5.
  t.ok(
    textOf(sponsor).includes(m['donors.value.overGift']),
    'More than the gift'
  );
  // v1 S4 7.
  const zeta = page.where('data-party', 'Donor Zeta')[0];
  const zn = allNodes(zeta);
  t.notOk(
    zn.some(
      (n) =>
        ['donor-totals', 'donor-letter'].includes(
          String(n.props['data-test'])
        ) || n.tag === 'table'
    ),
    'an in-kind-only donor: no cash totals, no table, no letter button'
  );
  page.unmount();
});

test('91b item 5 (v2 S4 1): a part-paid pledge names its invoice', async (t) => {
  const page = await mountDonors(() => {
    const v = donors();
    v.donors[1].pledges = [
      {
        schemaName: 'SalesInvoice',
        name: 'SINV-1003',
        date: '2026-06-01',
        kind: 'Cash',
        invoiced: '100.00',
        pledged: '40.00',
      },
    ];
    v.donors[1].pledged = '40.00';
    return v;
  });
  t.ok(page.text('donor-pledged').includes('SINV-1003'), 'SINV-1003 is named');
  page.unmount();
});

test('#91: nothing to send', async (t) => {
  const m = LANGUAGES.find((l) => l.code === 'en')!.messages;
  const page = await mountPage(path.join(pages, 'Donors.vue'), {
    route: '/donors?year=2026',
    mocks: mocks('en', true),
  });
  t.equal(
    page.text('donors-check-ok'),
    m['donors.check.ok'].replace('{year}', '2026')
  );
  page.unmount();
  t.end();
});

test('issue 219 (Product/UX S2): a letter that no longer matches is to send, whatever the amount', async (t) => {
  const m = en();
  checkAs = (c) => ({
    ...c,
    missingAcknowledgments: [],
    missingDisclosures: [],
    lettersToCorrect: [
      {
        ...item('no longer matches'),
        party: 'Festival Sponsor',
        amount: '200.00',
        valueInReturn: '0.00',
        letter: 'DACK-2026-0001',
        letterAmount: '400.00',
        letterValueInReturn: '0.00',
      },
    ],
    ok: false,
  });
  try {
    const page = await mountPage(path.join(pages, 'Donors.vue'), {
      route: '/donors?year=2026',
      mocks: mocks('en', false),
    });
    t.equal(page.byTest('donors-check-ok').length, 0, 'not "nothing to send"');
    const rows = allNodes(page.one('donors-check-list')).filter(
      (n) => n.props['data-what']
    );
    t.deepEqual(
      rows.map((n) => [n.props['data-what'], n.props['data-document']]),
      [['correct', 'SINV-1001']],
      'listed under Letters to send'
    );
    t.ok(
      textOf(rows[0]).includes(
        m['donors.check.toCorrect'].replace('{amount}', '400.00')
      ),
      'with what its letter says'
    );
    const badge = page
      .where('data-party', 'Festival Sponsor')
      .flatMap((n: Any) => allNodes(n))
      .find((n: Any) => n.props['data-test'] === 'donor-status');
    t.equal(textOf(badge!).trim(), m['donors.status.correct'], 'its badge');
    t.equal(badge!.props['data-variant'], 'warning', 'amber');
    page.unmount();
  } finally {
    checkAs = null;
  }
  t.end();
});

test('#220: an unknown gift settlement holds the donor letter and names the exact pair', async (t) => {
  const view = () => {
    const v = donors();
    const gift = v.donors[1].contributions[0];
    gift.amount = '970.00';
    gift.unresolved = '30.00';
    gift.settlementReviews = [
      { sourceType: 'Payment', sourceName: 'PAY-1017', sourceRow: 'alloc-1', invoice: gift.name,
        date: '2026-06-15', amount: '30.00', purpose: 'unknown', evidence: null, setBy: null, setAt: null },
      { sourceType: 'JournalEntry', sourceName: 'JV-1018', sourceRow: 'alloc-2', invoice: gift.name,
        date: '2026-06-16', amount: '10.00', purpose: 'forgiven', evidence: 'owner message', setBy: 'Sample owner', setAt: '2026-12-19T00:00:00.000Z' },
    ];
    return v;
  };
  checkAs = (c) => ({ ...c,
    unresolvedSettlements: [{ party: 'Festival Sponsor', gift: 'SINV-1001', date: '2026-06-14',
      sourceType: 'Payment', settlement: 'PAY-1017', sourceRow: 'alloc-1', amount: '30.00' }], ok: false });
  try {
    const page = await mountPage(path.join(pages, 'Donors.vue'), {
      route: '/donors?year=2026', mocks: mocks('en', false, undefined, view),
    });
    t.equal(page.byTest('donors-check-ok').length, 0, 'no empty check');
    t.equal(page.byTest('donors-check-held').length, 1, 'top check shows hold');
    t.equal(page.byTest('donors-check-hold-row').length, 1, 'top check links the exact row');
    t.equal(page.byTest('donors-check-list').length, 0, 'held donor is separate from letters due');
    const sponsor = page.where('data-party', 'Festival Sponsor')[0];
    t.ok(textOf(sponsor).includes(en()['donors.status.held']), 'header shows hold');
    t.equal(allNodes(sponsor).filter((n) => n.props['data-test'] === 'donor-settlement-row').length, 2, 'separate rows for two settlements');
    t.ok(textOf(sponsor).includes('PAY-1017') && textOf(sponsor).includes('JV-1018'), 'both sources named');
    t.ok(textOf(sponsor).includes(en()['donors.settlement.unresolvedLine'].replace('{amount}', '30.00')), 'unresolved amount separate');
    t.ok(textOf(sponsor).includes(en()['donors.settlement.forgivenLine'].replace('{amount}', '10.00')), 'forgiven amount separate');
    const letter = allNodes(sponsor).find((n) => n.props['data-test'] === 'donor-letter');
    t.equal(letter?.props.disabled, true, 'PDF action unavailable');
    page.unmount();
  } finally { checkAs = null; }
});

test('#220: a fully forgiven gift keeps its earlier letter in manual correction', async (t) => {
  const view = () => {
    const v = donors();
    const gift = v.donors[1].contributions[0];
    gift.amount = '0.00';
    gift.madeFor = { acknowledgment: 'DACK-2026-0001', amount: '1000.00' };
    gift.settlementReviews = [{ sourceType: 'JournalEntry', sourceName: 'JV-1019',
      sourceRow: 'alloc-zero', invoice: gift.name, date: '2026-06-15', amount: '1000.00',
      purpose: 'forgiven', evidence: 'owner record', setBy: 'Sample owner', setAt: '2026-12-19T00:00:00.000Z' }];
    return v;
  };
  checkAs = (c) => ({ ...c, missingAcknowledgments: [], missingDisclosures: [],
    lettersToCorrect: [{ ...item('manual correction'), party: 'Festival Sponsor', amount: '0.00',
      letter: 'DACK-2026-0001', letterAmount: '1000.00', letterValueInReturn: '120.00',
      manualCorrection: true }], ok: false });
  try {
    const page = await mountPage(path.join(pages, 'Donors.vue'), {
      route: '/donors?year=2026', mocks: mocks('en', false, undefined, view),
    });
    t.equal(page.byTest('donors-check-ok').length, 0, 'check remains unresolved');
    t.equal(page.byTest('donors-check-list').length, 0, 'manual correction is separate from letters to send');
    t.ok(textOf(page.one('donors-check-manual')).includes('DACK-2026-0001'), 'manual group names prior letter');
    const sponsor = page.where('data-party', 'Festival Sponsor')[0];
    t.ok(textOf(sponsor).includes(en()['donors.status.manual']), 'distinct header state');
    t.equal(allNodes(sponsor).filter((n) => n.props['data-test'] === 'donor-manual-correction').length, 1,
      'manual way out shown in donor card');
    const letter = allNodes(sponsor).find((n) => n.props['data-test'] === 'donor-letter');
    t.equal(letter?.props.disabled, true, 'no zero-dollar letter action');
    page.unmount();
  } finally { checkAs = null; }
});

test('#220: evidence stays visible after a decision is corrected to unresolved', async (t) => {
  const page = await mountDonors(() => {
    const v = donors();
    v.donors[1].contributions[0].settlementReviews = [{
      sourceType: 'Payment', sourceName: 'PAY-1020', sourceRow: 'alloc-corrected',
      invoice: 'SINV-1001', date: '2026-06-15', amount: '30.00',
      purpose: 'unknown', evidence: 'New owner record conflicts with the first decision',
      setBy: 'Sample owner', setAt: '2026-12-19T00:00:00.000Z',
    }];
    return v;
  });
  const evidence = page.byTest('donor-settlement-evidence');
  t.equal(evidence.length, 1, 'corrected unknown row shows its saved evidence');
  t.ok(textOf(evidence[0]).includes('Sample owner'), 'actor remains visible');
  t.ok(textOf(evidence[0]).includes('New owner record'), 'evidence remains visible');
  page.unmount();
});

test('issue 219 (Product/UX S4): Letters to send by donor, as the cards are', (t) => {
  const base = check(false);
  const at = (party: string, name: string) => ({ ...item('x'), party, name });
  const rows = checkRows({
    ...base,
    missingAcknowledgments: [at('Zeta', 'SINV-1'), at('Alpha', 'SINV-2')],
    missingDisclosures: [at('Mid', 'SINV-3'), at('Alpha', 'SINV-4')],
    lettersToCorrect: [
      {
        ...at('Beta', 'SINV-5'),
        letter: 'DACK-2026-0001',
        letterAmount: '1.00',
        letterValueInReturn: '0.00',
      },
    ],
  });
  t.deepEqual(
    rows.map((r) => [r.party, r.name]),
    [
      ['Alpha', 'SINV-2'],
      ['Alpha', 'SINV-4'],
      ['Beta', 'SINV-5'],
      ['Mid', 'SINV-3'],
      ['Zeta', 'SINV-1'],
    ],
    'by donor; a donor’s own rows in their order'
  );
  t.end();
});

test('#91: restore the shared session', (t) => {
  if (sharedSession && savedSession)
    Object.assign(sharedSession.session, savedSession);
  if (addedNavigator)
    delete (globalThis as unknown as { navigator?: unknown }).navigator;
  t.end();
});

test('task vp1 (issue 154, Product/UX ga4 ask 4 S4-1): what the letters miss is said only when a letter is due', async (t) => {
  const missing = (): DonorsView => ({
    ...donors(),
    letterMissing: ['address', 'ein'],
  });
  // A letter due (the check lists a contribution): said, as before.
  const due = await mountDonors(missing);
  t.equal(
    due.text('donors-letter-missing'),
    en()['donors.missing.both'],
    'a letter due: the address and the EIN said'
  );
  due.unmount();
  // Nothing to send this year (the check is clear): not said.
  const none = await mountPage(path.join(pages, 'Donors.vue'), {
    route: '/donors?year=2025',
    mocks: mocks('en', true, undefined, missing),
  });
  try {
    t.ok(none.one('donors-check-ok'), 'the check: nothing to send');
    t.notOk(
      none.one('donors-letter-missing'),
      'no letter due: nothing said about what a letter lacks'
    );
  } finally {
    none.unmount();
  }
});
