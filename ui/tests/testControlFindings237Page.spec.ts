/**
 * Issue 237 round 3 (3b): the Control findings page and the notes for
 * every kind (Product/UX 237 r3).
 *
 * - The page's helpers: groups by kind in the spec's order, open first;
 *   the status filter; the categories a finding takes; the counts; what
 *   changed, in words; a finding's line per kind; the person's own part.
 * - The note beside a document: the other kinds at the note level (amber
 *   stays the duplicates'), a manual entry's markers in words, one note
 *   when an entry is both unsupported and a new pair, the dismissed line,
 *   and the month's link only when given.
 * - The page: its route, under Month end in the menu, a viewer reads it
 *   with no forms; Month end's reminder row links to it.
 * - Its words exist in en, vi and pl with the same placeholders.
 * - Product/UX 237 r3b: a draft's note says its own figures and links to
 *   the month, not a line (S2-1); the two listings of one entry link to
 *   each other (Q1); the markers one per line (Q2); a viewer has no
 *   out-of-date prompt (Q3); the filter is Tabs (S3-1); the past sign-offs
 *   have a heading (S3-2).
 *
 * Synthetic values only (rule 9).
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import {
  allowedCategories,
  changesWords,
  draftFigureWords,
  findingGroups,
  findingsLinkFor,
  itemsWithOtherFindings,
  listDiff,
  monthOf,
  nextOpenFinding,
  openKindsWords,
  orderedMarkers,
  otherFindings,
  pageFindingLine,
  samePersonWords,
  statusFilter,
  totalCounts,
} from '../src/lib/controlFindings';
import type { LogFinding } from '../src/lib/controlFindings';
import { redirectFor, VIEWER_PAGES } from '../src/lib/credentials';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import type { ControlFinding } from '../src/lib/view';
import { loadSfc } from './sfc';

const words =
  (lang: Lang) => (key: string, params?: Record<string, string | number>) =>
    translate(lang, key, params);
const en = words('en');
const money = (a: string, c?: string) => `${c ?? ''} ${a}`.trim();
const finding = (
  rule: LogFinding['rule'],
  fingerprint: string,
  status: LogFinding['status'],
  extra: Partial<LogFinding> = {}
): LogFinding => ({
  rule,
  fingerprint,
  status,
  subject: [{ schemaName: 'JournalEntry', name: `DOC-${fingerprint}` }],
  facts: {},
  answers: [],
  ...extra,
});

test('the page’s groups: the spec’s order, open then dismissed then resolved; the filter', (t) => {
  const all = [
    finding('PRICE_CREEP', 'p1', 'open'),
    finding('UNSUPPORTED_MANUAL_JE', 'j1', 'resolved'),
    finding('DUPLICATE_BILL', 'b1', 'dismissed'),
    finding('UNSUPPORTED_MANUAL_JE', 'j2', 'open'),
    finding('DUPLICATE_BILL', 'b2', 'open'),
    finding('UNSUPPORTED_MANUAL_JE', 'j3', 'dismissed'),
  ];
  t.deepEqual(
    findingGroups(all).map((g) => [
      g.rule,
      g.findings.map((f) => f.fingerprint),
    ]),
    [
      ['DUPLICATE_BILL', ['b2', 'b1']],
      ['UNSUPPORTED_MANUAL_JE', ['j2', 'j3', 'j1']],
      ['PRICE_CREEP', ['p1']],
    ],
    'duplicates first; within a kind open, dismissed, resolved; empty kinds left out'
  );
  t.deepEqual(
    findingGroups(all, 'dismissed').map((g) =>
      g.findings.map((f) => f.fingerprint)
    ),
    [['b1'], ['j3']],
    'filtered to one status'
  );
  t.deepEqual(
    [
      statusFilter('open'),
      statusFilter('nope'),
      statusFilter(undefined),
      statusFilter(['open']),
    ],
    ['open', 'all', 'all', 'all'],
    'the address’s filter, all by default'
  );
  t.deepEqual(
    totalCounts({
      DUPLICATE_BILL: { open: 1, dismissed: 1, resolved: 0 },
      UNSUPPORTED_MANUAL_JE: { open: 1, dismissed: 1, resolved: 1 },
    }),
    { open: 2, dismissed: 2, resolved: 1, all: 5 },
    'the counts over every kind'
  );
  t.end();
});

test('S3-2: only the categories the server takes; the person’s own part said', (t) => {
  t.deepEqual(
    allowedCategories({ strength: 'exact' }),
    ['notDuplicate', 'other'],
    'an exact duplicate: not a duplicate, or other'
  );
  t.equal(
    allowedCategories({ strength: 'likely' }).length,
    5,
    'otherwise all five'
  );
  const je = finding('UNSUPPORTED_MANUAL_JE', 'j', 'open', {
    facts: { approver: 'Lan Owner', drafter: 'Lan Owner' },
  });
  t.equal(
    samePersonWords(je, 'Lan Owner', en),
    'You made and approved DOC-j: the record will say so.',
    'approved and drafted'
  );
  t.equal(
    samePersonWords(
      { ...je, facts: { approver: 'Lan Owner' } },
      'Lan Owner',
      en
    ),
    'You approved DOC-j: the record will say so.',
    'approved'
  );
  t.equal(samePersonWords(je, 'Rae Reviewer', en), '', 'someone else: nothing');
  t.end();
});

test('a finding’s line on the page, per kind', (t) => {
  const bill = finding('DUPLICATE_BILL', 'b', 'open', {
    strength: 'exact',
    subject: [
      { schemaName: 'PurchaseInvoice', name: 'PINV-0110' },
      { schemaName: 'PurchaseInvoice', name: 'PINV-0113' },
    ],
    facts: { matchedBy: ['billNumber'] },
  });
  t.equal(
    pageFindingLine(bill, en, money),
    'PINV-0110, PINV-0113 look like the same bill: the same supplier’s bill number.'
  );
  const je = finding('UNSUPPORTED_MANUAL_JE', 'j', 'open', {
    subject: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-1053',
        currency: 'USD',
        amount: '1000.00',
      },
    ],
    facts: { totalDebit: '1000.00' },
  });
  t.equal(
    pageFindingLine(je, en, money),
    'JV-1053, USD 1000.00: nothing attached.'
  );
  const pair = finding('UNUSUAL_PAIR', 'u', 'open', {
    subject: [{ schemaName: 'JournalEntry', name: 'JV-1054' }],
    facts: { pairs: [{ debit: 'Office Rent', credit: 'Sales' }] },
  });
  t.equal(
    pageFindingLine(pair, en, money),
    'JV-1054: Office Rent debited with Sales credited.'
  );
  const price = finding('PRICE_CREEP', 'p', 'open', {
    subject: [{ schemaName: 'PurchaseInvoice', name: 'PINV-0120' }],
    facts: {
      item: 'Copy paper case',
      party: 'Supplier M',
      currency: 'USD',
      price: '116.00',
      reasons: [{ reason: 'JUMP', baseline: '105.00', risePercent: '10.48' }],
    },
  });
  t.equal(
    pageFindingLine(price, en, money),
    'PINV-0120: Copy paper case from Supplier M at USD 116.00, 10.48% above USD 105.00, its recent price.'
  );
  t.end();
});

test('what changed, in words (Q4, S3-1)', (t) => {
  const before = [
    finding('DUPLICATE_BILL', 'a', 'open', {
      subject: [{ schemaName: 'PurchaseInvoice', name: 'PINV-0110' }],
    }),
    finding('PRICE_CREEP', 'c', 'open', {
      subject: [{ schemaName: 'PurchaseInvoice', name: 'PINV-0120' }],
    }),
  ];
  const after = [
    { ...before[0], status: 'resolved' as const },
    finding('DUPLICATE_BILL', 'n', 'open', {
      subject: [{ schemaName: 'PurchaseInvoice', name: 'PINV-0118' }],
    }),
  ];
  const changes = listDiff(before, after);
  t.equal(
    changesWords(changes, en),
    '1 new (PINV-0118); 1 resolved (PINV-0110); 1 no longer found (PINV-0120)'
  );
  t.equal(changesWords(undefined, en), '', 'nothing to say: nothing');
  t.end();
});

test('beside a document: the other kinds, one note for an unsupported entry, the month’s link', (t) => {
  const f = (rule: ControlFinding['rule'], markers?: string[]) =>
    ({
      rule,
      fingerprint: rule,
      others: [],
      reason: { en: '', vi: '' },
      ...(markers ? { markers } : {}),
    } as ControlFinding);
  t.deepEqual(
    otherFindings([
      f('DUPLICATE_BILL'),
      f('UNSUPPORTED_MANUAL_JE'),
      f('UNUSUAL_PAIR'),
    ]).map((x) => x.rule),
    ['UNSUPPORTED_MANUAL_JE'],
    'the new pair is one of the unsupported entry’s markers: one note'
  );
  t.deepEqual(
    otherFindings([f('UNUSUAL_PAIR'), f('PRICE_CREEP')]).map((x) => x.rule),
    ['UNUSUAL_PAIR', 'PRICE_CREEP'],
    'a supported entry’s new pair keeps its own note'
  );
  t.deepEqual(
    orderedMarkers(['ROUND_AMOUNT', 'SELF_APPROVED', 'PERIOD_END']),
    ['SELF_APPROVED', 'PERIOD_END', 'ROUND_AMOUNT'],
    'the most telling marker first'
  );
  t.deepEqual(monthOf('2026-02-14'), { from: '2026-02-01', to: '2026-02-28' });
  t.deepEqual(
    findingsLinkFor('2026-03-20', 'en', true),
    {
      to: {
        name: 'control-findings',
        query: { from: '2026-03-01', to: '2026-03-31' },
      },
      month: 'March 2026',
    },
    'the document’s month'
  );
  t.equal(
    findingsLinkFor('2026-03-20', 'en', false),
    null,
    'not allowed: none'
  );
  t.equal(findingsLinkFor(null, 'en', true), null, 'no date: none');
  t.end();
});

test('the note renders the other kinds quietly, the dismissed line and the link', async (t) => {
  const Note = loadSfc(
    path.resolve(__dirname, '../src/components/ControlFindingsNote.vue')
  ) as DefineComponent;
  const render = async (props: Record<string, unknown>) => {
    const { createMemoryHistory, createRouter } = await import('vue-router');
    const { APP_ROUTES } = await import('../gallery/routes');
    const router = createRouter({
      history: createMemoryHistory(),
      routes: APP_ROUTES.map(([p, name]) => ({
        path: p,
        name,
        component: { template: '<i />' },
      })),
    });
    const app = createSSRApp({ render: () => h(Note, props) });
    app.use(router);
    return renderToString(app);
  };
  const link = findingsLinkFor('2026-03-20', 'en', true);
  const unsupported = {
    rule: 'UNSUPPORTED_MANUAL_JE',
    fingerprint: 'g4',
    markers: ['ROUND_AMOUNT', 'SELF_APPROVED'],
    others: [],
    reason: { en: '', vi: '' },
  };
  const out = await render({ others: [unsupported], findingsLink: link });
  const text = out.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
  t.ok(
    /data-level="note"/.test(out) && !/data-level="attention"/.test(out),
    'the note level, not amber'
  );
  t.ok(
    text.includes(
      'Nothing attached to this entry. Approved by the person who made it; a round amount. Nothing shows where this entry comes from.'
    ),
    `its title, its markers most telling first, then what can be done (${text})`
  );
  t.ok(
    out.includes(
      'href="/control-findings?from=2026-03-01&amp;to=2026-03-31#finding-g4"'
    ) && text.includes('See all findings for March 2026'),
    'the month’s page, at the finding'
  );
  const quiet = await render({
    dismissed: [
      {
        ...unsupported,
        dismissal: {
          answer: 'g4-0001',
          category: 'supportElsewhere',
          note: 'The lease is in the office binder',
          by: 'Lan Owner',
          at: null,
        },
      },
    ],
  });
  const quietText = quiet.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
  t.ok(
    quiet.includes('data-test="control-finding-dismissed"') &&
      quietText.includes('Checked and dismissed by Lan Owner') &&
      quietText.includes('The support is kept elsewhere') &&
      quietText.includes('The lease is in the office binder') &&
      !quiet.includes('href="/control-findings'),
    'S3-3: dismissed, by whom and why; no link without one given'
  );
  t.end();
});

test('Product/UX 237 r3b S2-1: a draft’s figures in the note’s words; a folded pair keeps its accounts', (t) => {
  const pairs = [{ debit: 'Travel Expenses', credit: 'Creditors' }];
  const price = {
    item: 'Toner cartridge',
    party: 'Inkwell Supplies',
    currency: 'USD',
    price: '104.00',
    baseline: '81.00',
    risePercent: '28.4',
    reason: 'JUMP',
  };
  const f = (rule: ControlFinding['rule'], draft?: ControlFinding['draft']) =>
    ({
      rule,
      fingerprint: rule,
      others: [],
      reason: { en: '', vi: '' },
      ...(draft ? { draft } : {}),
    } as ControlFinding);
  t.equal(
    draftFigureWords(f('UNUSUAL_PAIR', { pairs }), en, money),
    'This entry has Travel Expenses debited with Creditors credited.',
    'a new pair: its accounts'
  );
  t.equal(
    draftFigureWords(f('PRICE_CREEP', { price }), en, money),
    'Toner cartridge at USD 104.00, 28.4% above USD 81.00, its recent price.',
    'a price rise: the price, the rise and the recent price'
  );
  t.equal(
    draftFigureWords(
      f('PRICE_CREEP', { price: { ...price, reason: 'DRIFT' } }),
      words('pl'),
      money,
      (v) => v.replace('.', ',')
    ),
    'Toner cartridge po USD 104.00, o 28,4% więcej niż USD 81.00, cena z początku roku.',
    'in the page’s language and number form'
  );
  t.equal(
    draftFigureWords(f('PRICE_CREEP'), en, money),
    '',
    'posted (no draft): no figures, as before (choice 4)'
  );
  t.deepEqual(
    otherFindings([
      f('UNSUPPORTED_MANUAL_JE', {}),
      f('UNUSUAL_PAIR', { pairs }),
    ]).map((x) => [x.rule, x.draft]),
    [['UNSUPPORTED_MANUAL_JE', { pairs }]],
    'one note for the draft entry, with the pair’s accounts'
  );
  t.end();
});

test('Product/UX 237 r3b S2-1: a draft’s note says its figures and links to the month, not a line; a posted one is unchanged', async (t) => {
  const Note = loadSfc(
    path.resolve(__dirname, '../src/components/ControlFindingsNote.vue')
  ) as DefineComponent;
  const { createMemoryHistory, createRouter } = await import('vue-router');
  const { APP_ROUTES } = await import('../gallery/routes');
  const render = async (props: Record<string, unknown>) => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: APP_ROUTES.map(([p, name]) => ({
        path: p,
        name,
        component: { template: '<i />' },
      })),
    });
    const app = createSSRApp({ render: () => h(Note, props) });
    app.use(router);
    return renderToString(app);
  };
  const flat = (html: string) =>
    html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
  const findingsLink = findingsLinkFor('2026-03-27', 'en', true);
  const rise = {
    rule: 'PRICE_CREEP',
    fingerprint: 'p9',
    others: [],
    reason: { en: '', vi: '' },
  };
  const draft = await render({
    others: [
      {
        ...rise,
        draft: {
          price: {
            item: 'Toner cartridge',
            party: 'Inkwell Supplies',
            currency: 'USD',
            price: '104.00',
            baseline: '81.00',
            risePercent: '28.4',
            reason: 'JUMP',
          },
        },
      },
    ],
    findingsLink,
  });
  t.ok(
    /104\.00/.test(flat(draft)) &&
      /28\.4% above/.test(flat(draft)) &&
      /81\.00, its recent price\./.test(flat(draft)),
    `the draft bill’s note gives the price and the recent price (${flat(
      draft
    )})`
  );
  t.ok(
    draft.includes(
      'href="/control-findings?from=2026-03-01&amp;to=2026-03-31"'
    ) &&
      !draft.includes('#finding-p9') &&
      flat(draft).includes('See March 2026’s findings (posted documents)') &&
      !flat(draft).includes('See all findings for'),
    'the month’s page, no line promised'
  );
  const posted = await render({ others: [rise], findingsLink });
  t.ok(
    posted.includes(
      'href="/control-findings?from=2026-03-01&amp;to=2026-03-31#finding-p9"'
    ) &&
      flat(posted).includes('See all findings for March 2026') &&
      !/104\.00/.test(flat(posted)),
    'posted: no figures, the link at its line (choice 4)'
  );
  const entry = await render({
    others: [
      {
        rule: 'UNSUPPORTED_MANUAL_JE',
        fingerprint: 'j5',
        markers: ['UNUSUAL_PAIR'],
        others: [],
        reason: { en: '', vi: '' },
        draft: { pairs: [{ debit: 'Travel Expenses', credit: 'Creditors' }] },
      },
    ],
    findingsLink,
  });
  t.ok(
    flat(entry).includes(
      'This entry has Travel Expenses debited with Creditors credited.'
    ) && !entry.includes('#finding-j5'),
    'a draft entry: the pair’s accounts, the month’s page'
  );
  t.end();
});

test('Product/UX 237 r3b: the page’s cross-links, markers one per line, the viewer’s sign-off panel, Tabs, the history heading', (t) => {
  const page = fs.readFileSync(
    path.resolve(__dirname, '../src/pages/ControlFindings.vue'),
    'utf8'
  );
  t.ok(
    /<ul\s+v-if="markerWords\(f\)\.length"[\s\S]{0,120}data-test="finding-markers"[\s\S]{0,80}<li\s+v-for="m in orderedMarkers\(f\.markers\)"/.test(
      page
    ) && !/join\(' · '\)/.test(page),
    'Q2: the markers a list, one per line, in the server’s order'
  );
  t.ok(
    /v-if="m === 'UNUSUAL_PAIR' && partner\(f\)"[\s\S]{0,80}:to="hereAt\(partner\(f\)!\)"/.test(
      page
    ) &&
      /v-if="f\.rule === 'UNUSUAL_PAIR' && partner\(f\)"[\s\S]{0,200}controlFindings\.page\.alsoListed[\s\S]{0,200}:to="hereAt\(partner\(f\)!\)"/.test(
        page
      ),
    'Q1: the entry’s pair marker links to the pair, the pair says it is also listed above'
  );
  t.ok(
    /f\.rule === 'UNSUPPORTED_MANUAL_JE'\s+\? 'UNUSUAL_PAIR'\s+: f\.rule === 'UNUSUAL_PAIR'\s+\? 'UNSUPPORTED_MANUAL_JE'/.test(
      page
    ) && /x\.subject\[0\]\?\.name === doc/.test(page),
    'Q1: the partner is the other journal kind for the same entry'
  );
  t.ok(
    /if \(status\.value !== 'all' && status\.value !== f\.status\) delete query\.status;/.test(
      page
    ),
    'Q1: a cross-link shows its finding whatever the filter'
  );
  t.ok(
    /<Notice\s+v-if="canAnswer && latest\?\.changedSince"/.test(page) &&
      /v-if="s\.changedSince" data-test="sign-changed"/.test(page),
    'Q3: the out-of-date prompt only for those who sign; every reader keeps “Changed since”'
  );
  t.ok(
    /<Tabs\s+:model-value="status"\s+:items="statusTabs"[\s\S]{0,160}id-base="findings-status"\s+controls="findings-panel"/.test(
      page
    ) &&
      /id="findings-panel"\s+role="tabpanel"\s+:aria-labelledby="`findings-status-\$\{status\}`"/.test(
        page
      ) &&
      !/aria-pressed/.test(page),
    'S3-1: the status filter is the Tabs component, its panel labelled by the chosen tab'
  );
  t.ok(
    /<h3\s+v-if="canAnswer && data\.signOffs\.length"\s+id="sign-history-title"[\s\S]{0,160}controlFindings\.page\.sign\.history[\s\S]{0,200}<ul\s+v-if="data\.signOffs\.length"/.test(
      page
    ),
    'S3-2: the past sign-offs under their own heading, after the form'
  );
  t.equal(en('controlFindings.page.sign.history'), 'Past sign-offs');
  t.end();
});

test('the page: its route, under Month end, a viewer reads it with no forms; Month end links to it', (t) => {
  const src = (f: string) =>
    fs.readFileSync(path.resolve(__dirname, '../src', f), 'utf8');
  t.ok(
    /path: '\/control-findings',\s+name: 'control-findings',\s+component: ControlFindings,/.test(
      src('router.ts')
    ),
    'its route'
  );
  t.ok(
    /const MONTH_END: Link\[\] = \[\s+\{ to: '\/month-end', key: 'nav\.closing' \},[\s\S]{0,200}\{ to: '\/control-findings', key: 'nav\.controlFindings' \},/.test(
      src('lib/nav.ts')
    ),
    'Q2: in Month end, beside Closing'
  );
  t.ok(
    VIEWER_PAGES.has('control-findings') &&
      redirectFor('viewer', false, 'control-findings') === null,
    'S3-4: a viewer opens it'
  );
  const page = src('pages/ControlFindings.vue');
  t.ok(
    /const canAnswer = computed\(\(\) => session\.role === 'approver'\);/.test(
      page
    ) &&
      /<template v-if="canAnswer && f\.status !== 'resolved'">/.test(page) &&
      /<form\s+v-if="canAnswer"\s+class="space-y-2"\s+data-test="sign-form"/.test(
        page
      ),
    'S3-4: the forms only for the owner and named approvers'
  );
  t.ok(
    /err instanceof ApiError && err\.code === 'CONFLICT'[\s\S]{0,400}listDiff\(read\.findings, now\)/.test(
      page
    ) && !/signNote\.value = ''[\s\S]{0,40}CONFLICT/.test(page),
    'S3-1: a refused sign-off reads again and says what changed; the note stays'
  );
  t.ok(
    /<details data-test="sign-details">/.test(page) &&
      !/\{\{[^}]*digest[^}]*\}\}/.test(
        page.replace(
          /<details data-test="sign-details">[\s\S]*?<\/details>/g,
          ''
        )
      ),
    'Q4: the digest only in the closed record details'
  );
  t.ok(
    /<details data-test="findings-population">/.test(page),
    'S4: what was examined in a closed disclosure'
  );
  const monthEnd = src('pages/MonthEnd.vue');
  t.ok(
    /check\.data\.value\?\.openControlFindings/.test(monthEnd) &&
      /:to="findingsPage\(period\)"\s+data-test="check-control-findings-link"/.test(
        monthEnd
      ) &&
      !/openControlFindings[\s\S]{0,40}ready/.test(monthEnd),
    'Q2: Month end’s reminder row, for the same period; ready unchanged'
  );
  t.end();
});

test('mutant pins (r3b): focus after an answer, Month end’s kinds, the batch’s quiet count, the page’s bindings', (t) => {
  const order = [
    finding('DUPLICATE_BILL', 'a', 'open'),
    finding('DUPLICATE_BILL', 'b', 'open'),
    finding('DUPLICATE_BILL', 'c', 'dismissed'),
    finding('DUPLICATE_BILL', 'd', 'open'),
  ];
  const now = order.map((f) =>
    f.fingerprint === 'b' ? { ...f, status: 'dismissed' as const } : f
  );
  t.deepEqual(
    [
      nextOpenFinding(order, now, 'b')?.fingerprint,
      nextOpenFinding(order, now, 'd')?.fingerprint,
      nextOpenFinding(
        order,
        now.map((f) => ({ ...f, status: 'dismissed' as const })),
        'b'
      ),
    ],
    ['d', 'a', undefined],
    'the next open finding after the answered one, skipping the dismissed, wrapping round; none left: undefined'
  );
  t.equal(
    openKindsWords({ DUPLICATE_BILL: 2, PRICE_CREEP: 0, UNUSUAL_PAIR: 1 }, en),
    `${en('controlFindings.kind.DUPLICATE_BILL')}: 2; ${en(
      'controlFindings.kind.UNUSUAL_PAIR'
    )}: 1`,
    'Month end’s reminder names only the kinds with open findings'
  );
  const cf = (rule: ControlFinding['rule']) =>
    ({
      rule,
      fingerprint: rule,
      others: [],
      reason: { en: '', vi: '' },
    } as ControlFinding);
  t.equal(
    itemsWithOtherFindings([
      { controlFindings: [cf('DUPLICATE_BILL')] },
      { controlFindings: [cf('PRICE_CREEP')] },
      { controlFindings: [cf('DUPLICATE_BILL'), cf('UNSUPPORTED_MANUAL_JE')] },
      {},
    ]),
    2,
    'the batch’s quiet count leaves out items with only duplicates'
  );
  const src = (f: string) =>
    fs.readFileSync(path.resolve(__dirname, '../src', f), 'utf8');
  const page = src('pages/ControlFindings.vue');
  const conflictBranch =
    /err\.code === 'CONFLICT'\) \{([\s\S]*?)\n      return;/.exec(page)?.[1] ??
    '';
  t.ok(
    conflictBranch.includes('listDiff') &&
      !/signNote\.value\s*=/.test(conflictBranch),
    'a refused sign-off keeps the person’s note'
  );
  t.ok(
    /const p = closeDefault\(lockDate, today\(\)\);/.test(page) &&
      /if \(session\.role !== 'viewer'\)\s+try \{\s+lockDate = \(await api\.periodLock\(token\(\)\)\)\.periodLock\.lockDate;/.test(
        page
      ),
    'the default period follows the lock date, as Month end’s does'
  );
  t.ok(
    /<p\s+v-if="answerLine\(f\)"\s+class="text-sm text-text-muted"\s+data-test="finding-answer"/.test(
      page
    ) && /if \(!a \|\| f\.status !== 'dismissed'\) return '';/.test(page),
    'a dismissed finding shows who dismissed it, and why'
  );
  t.ok(
    /@update:model-value="\(v\) => setStatus\(v as FindingStatus \| 'all'\)"/.test(
      page
    ) && /function setStatus\(s: FindingStatus \| 'all'\) \{/.test(page),
    'choosing a tab sets the filter'
  );
  t.ok(
    /const next = nextOpenFinding\(order, after, f\.fingerprint\);/.test(page),
    'focus goes to the next open finding'
  );
  t.ok(
    /kinds: openKindsWords\(open\.rules, t\)/.test(src('pages/MonthEnd.vue')) &&
      /itemsWithOtherFindings\(batch\.value\?\.items \?\? \[\]\)/.test(
        src('pages/BatchDetail.vue')
      ),
    'Month end and the batch use them'
  );
  t.end();
});

test('round 3’s words exist in en, vi and pl, with the same placeholders', (t) => {
  const file = fs.readFileSync(
    path.resolve(__dirname, '../src/locales/en.ts'),
    'utf8'
  );
  const keys = [
    ...new Set(
      file.match(
        /'(?:controlFindings\.(?:page|kind|noteTitle|noteBody|note|marker|category)\.[\w.]+|controlFindings\.(?:seeAll|seeMonth|dismissedLine|otherSummary)|close\.controlFindings(?:Link)?|nav\.controlFindings)'/g
      ) ?? []
    ),
  ].map((k) => k.slice(1, -1));
  t.ok(keys.length > 100, `${keys.length} keys`);
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const key of keys)
    for (const lang of ['vi', 'pl'] as Lang[]) {
      const raw = translate(lang, key);
      t.notEqual(raw, key, `${lang} ${key}`);
      t.equal(
        holes(raw),
        holes(translate('en', key)),
        `${lang} ${key}: placeholders`
      );
    }
  t.ok(
    keys.every((k) => !/\.(one|other|few|many)$/.test(k)),
    'no key ends like a plural form'
  );
  t.end();
});
