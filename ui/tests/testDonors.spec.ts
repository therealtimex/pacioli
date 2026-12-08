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
import { donorYear, needsLetter, validValue } from '../src/lib/donors';
import type { DonorCheck, DonorsView } from '../src/lib/donors';
import { allNodes, mountPage, textOf } from './sfc';

const pages = path.resolve(__dirname, '../src/pages');

let sharedSession: typeof import('../src/lib/session') | null = null;
let savedSession: Record<string, unknown> | null = null;
let addedNavigator = false;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const posts: { what: string; body: Any }[] = [];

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
  unattributed: { count: 0, total: '0.00', note: '' },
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
const check = (ok: boolean): DonorCheck => ({
  year: 2026,
  currency: 'USD',
  thresholds: { acknowledgment: '250.00', disclosure: '75.00' },
  missingAcknowledgments: ok ? [] : [item('ack')],
  missingDisclosures: ok ? [] : [item('disclosure')],
  inKindNotChecked: [],
  ok,
});

function mocks(lang: Lang, ok = false) {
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
    companyView: null,
  });
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { checkBuild: async () => undefined },
    'lib/download': {
      downloadBytes: () => undefined,
      downloadText: () => undefined,
    },
    'lib/useApi': {
      api: {
        view: async (_tk: string, route: string) =>
          route === 'donors' ? { donors: donors() } : { donorCheck: check(ok) },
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
    t.notOk(/sent|gửi|wysła/i.test(words), `${l.code}: nothing says sent`);
  }
  t.end();
});

test('#91: every donors key in en, vi and pl', (t) => {
  const en = LANGUAGES.find((l) => l.code === 'en')!.messages;
  const keys = Object.keys(en).filter(
    (k) => k.startsWith('donors.') || k === 'nav.donors'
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
    t.deepEqual(
      items.map((n) => n.props['data-what']),
      ['ack', 'disclosure'],
      'a letter and a disclosure'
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

test('#91: restore the shared session', (t) => {
  if (sharedSession && savedSession)
    Object.assign(sharedSession.session, savedSession);
  if (addedNavigator)
    delete (globalThis as unknown as { navigator?: unknown }).navigator;
  t.end();
});
