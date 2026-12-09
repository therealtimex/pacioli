/**
 * #90 (task 90ui): donor restrictions on the owner's pages, rendered (#58
 * style) with the server's answers stubbed as core-dev-2's "#90 contract"
 * (team/core-dev-2/follow-ups.md, core2 r115) gives them. Synthetic data
 * only (shared rule 9): a festival society with a foundation grant
 * restricted to next year's festival, and a time-restricted pledge.
 * - Statement of Activities by class (`groupBy=netAssetClass`): the
 *   without/with columns in the language's words, the release line +X/−X.
 * - Statement of Financial Position: net assets without and with donor
 *   restrictions under the total.
 * - The Donor restrictions page: each restriction's purpose or time,
 *   received, released, balance, a due one, the releases waiting.
 * - A release from the page is a draft (`restriction-release`) that waits
 *   for approval; never a posting. The refusals in words at their field.
 * - A journal line's restriction picker, and its refusal at the picker.
 * - A company without the pack sees none of it.
 * - en, vi and pl: every key in all three.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { amt } from '../src/lib/format';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  RESTRICTION_REFUSALS,
  canRelease,
  offersRestriction,
  releaseBody,
  releaseIssues,
  restrictionOptions,
  restrictionRefusal,
} from '../src/lib/restrictions';
import type { RestrictionsView } from '../src/lib/restrictions';
import { bsRows } from '../src/lib/statements';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

const pages = path.resolve(__dirname, '../src/pages');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const GRANT = "Next year's festival";
const PLEDGE = 'Lantern parade 2027';

const restrictions = (): RestrictionsView => ({
  asOf: '2026-12-08',
  status: 'open',
  currency: 'USD',
  restrictions: [
    {
      name: GRANT,
      purpose: 'Stage, sound and artists for the 2027 festival',
      kind: 'Purpose',
      availableFrom: null,
      donor: 'Riverside Arts Foundation',
      disabled: false,
      contributed: '5000.00',
      released: '1200.00',
      other: '0.00',
      left: '3800.00',
      due: false,
      pendingReleases: { count: 1, amount: '400.00' },
      entries: [
        {
          entry: 'JV-2001',
          date: '2026-03-02',
          kind: 'contribution',
          amount: '5000.00',
        },
        {
          entry: 'JV-2007',
          date: '2026-10-15',
          kind: 'release',
          amount: '1200.00',
        },
      ],
    },
    {
      name: PLEDGE,
      purpose: 'For use in 2027',
      kind: 'Time',
      availableFrom: '2026-12-01',
      donor: null,
      disabled: false,
      contributed: '750.00',
      released: '0.00',
      other: '0.00',
      left: '750.00',
      due: true,
      pendingReleases: { count: 0, amount: '0.00' },
      entries: [
        {
          entry: 'JV-2003',
          date: '2026-05-20',
          kind: 'contribution',
          amount: '750.00',
        },
      ],
    },
  ],
  totals: {
    contributed: '5750.00',
    released: '1200.00',
    other: '0.00',
    left: '4550.00',
  },
});

const PACK_VIEW = {
  companyName: 'Riverbend Festival Society',
  country: 'United States',
  currency: 'USD',
  currencyDecimals: 2,
  reportingPack: 'us-nonprofit',
  accounts: [
    {
      name: 'Foundation grants',
      rootType: 'Income',
      accountType: 'Income Account',
      parentAccount: 'Revenue and support',
    },
    {
      name: 'Revenue and support',
      rootType: 'Income',
      accountType: null,
      parentAccount: null,
    },
    {
      name: 'Program expenses',
      rootType: 'Expense',
      accountType: 'Expense Account',
      parentAccount: null,
    },
    {
      name: 'Checking',
      rootType: 'Asset',
      accountType: 'Bank',
      parentAccount: null,
    },
    {
      name: 'Net assets with donor restrictions',
      rootType: 'Equity',
      accountType: 'Equity',
      parentAccount: null,
    },
  ],
};
const PLAIN_VIEW = {
  ...PACK_VIEW,
  companyName: 'Plain Shop',
  reportingPack: null,
};

const amounts = (a: [string, string], total: string) => ({ amounts: a, total });
const account = (
  name: string,
  a: [string, string],
  total: string,
  rootType = 'Income'
) => ({
  account: name,
  parentAccount: null,
  rootType,
  accountType: null,
  accountNumber: null,
  level: 1,
  isGroup: false,
  ...amounts(a, total),
});
const soa = () => ({
  by: 'netAssetClass',
  groupBy: 'netAssetClass',
  fromDate: '2026-01-01',
  toDate: '2026-12-08',
  columns: [
    { key: 'withoutDonorRestrictions', label: 'Without donor restrictions' },
    { key: 'withDonorRestrictions', label: 'With donor restrictions' },
  ],
  income: {
    accounts: [
      account('Foundation grants', ['0.00', '5750.00'], '5750.00'),
      account(
        'Net assets released from restrictions',
        ['1200.00', '-1200.00'],
        '0.00'
      ),
    ],
    total: amounts(['1200.00', '4550.00'], '5750.00'),
  },
  expense: {
    accounts: [
      account('Program expenses', ['1200.00', '0.00'], '1200.00', 'Expense'),
    ],
    total: amounts(['1200.00', '0.00'], '1200.00'),
  },
  netProfit: amounts(['0.00', '4550.00'], '4550.00'),
});
const plainPl = () => ({
  fromDate: '2026-01-01',
  toDate: '2026-12-08',
  periodicity: 'none',
  currency: 'USD',
  periods: [
    {
      label: '2026-01-01..2026-12-08',
      fromDate: '2026-01-01',
      toDate: '2026-12-08',
    },
  ],
  comparative: null,
  income: { accounts: [], total: { amounts: ['0.00'], total: '0.00' } },
  expense: { accounts: [], total: { amounts: ['0.00'], total: '0.00' } },
  netProfit: { amounts: ['0.00'], total: '0.00' },
});
const section = (accounts: Any[], total: string) => ({ accounts, total });
const bs = (pack: boolean, compare = false) => ({
  date: '2026-12-08',
  periodStart: '2026-01-01',
  currency: 'USD',
  asset: section(
    [
      {
        account: 'Checking',
        level: 1,
        isGroup: false,
        balance: '4550.00',
        ...(compare ? { comparativeBalance: '0.00' } : {}),
      },
    ],
    '4550.00'
  ),
  liability: section([], '0.00'),
  equity: {
    ...section([], '4550.00'),
    accountsTotal: '0.00',
    profitBroughtForward: '0.00',
    profitForPeriod: '4550.00',
    ...(pack
      ? {
          netAssets: {
            withoutDonorRestrictions: '0.00',
            withDonorRestrictions: '4550.00',
          },
        }
      : {}),
    comparative: compare
      ? {
          accountsTotal: '0.00',
          profitBroughtForward: '0.00',
          profitForPeriod: '0.00',
          total: '0.00',
          netAssets: {
            withoutDonorRestrictions: '0.00',
            withDonorRestrictions: '0.00',
          },
        }
      : null,
  },
  totalAsset: '4550.00',
  totalLiability: '0.00',
  totalEquity: '4550.00',
  totalLiabilityAndEquity: '4550.00',
  balanced: true,
  comparative: compare
    ? {
        compare: 'sameDateLastYear',
        date: '2025-12-08',
        periodStart: '2025-01-01',
        totalAsset: '0.00',
        totalLiability: '0.00',
        totalEquity: '0.00',
        totalLiabilityAndEquity: '0.00',
        balanced: true,
      }
    : null,
});

let sharedSession: typeof import('../src/lib/session') | null = null;
let savedSession: Record<string, unknown> | null = null;
let addedNavigator = false;
const calls: { what: string; args: Any }[] = [];
/** What the next createDraft does: answer, or refuse with this error. */
let refuseWith: ApiError | null = null;

function mocks(lang: Lang, pack = true) {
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
    name: 'Sample treasurer',
    lang,
    companyView: pack ? PACK_VIEW : PLAIN_VIEW,
  });
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { checkBuild: async () => undefined },
    'lib/useApi': {
      api: {
        view: async (
          _tk: string,
          route: string,
          q: Record<string, unknown> = {}
        ) => {
          calls.push({ what: `view:${route}`, args: q });
          if (route === 'donor-restrictions') {
            if (!pack)
              throw new ApiError(400, 'VALIDATION_ERROR', 'pack', {
                reason: 'PACK_REQUIRED',
              });
            return { donorRestrictions: restrictions() };
          }
          if (route === 'profit-and-loss')
            return {
              profitAndLoss: q.groupBy === 'netAssetClass' ? soa() : plainPl(),
            };
          if (route === 'balance-sheet')
            return { balanceSheet: bs(pack, q.compare === 'sameDateLastYear') };
          if (route === 'dimensions') return { costCenters: [], projects: [] };
          return {};
        },
        createDraft: async (_tk: string, kind: string, body: Any) => {
          calls.push({ what: `draft:${kind}`, args: body });
          if (refuseWith) throw refuseWith;
          return {
            kind,
            draftedBy: body.draftedBy,
            replayed: false,
            draft:
              kind === 'restriction-release'
                ? {
                    name: 'JV-2010',
                    journalEntry: { name: 'JV-2010' },
                    restriction: body.restriction,
                    amount: body.amount ?? '3800.00',
                    leftAfter: '0.00',
                  }
                : { name: 'JV-2011', journalEntry: { name: 'JV-2011' } },
          };
        },
        approvalSettings: async () => ({
          settings: { requireSecondApprover: false },
        }),
        // v3: the page's own Approve and post (OwnDraftActions).
        requestApproval: async (_tk: string, body: Any) => {
          calls.push({ what: 'request', args: body });
          return {
            approval: {
              id: 'APR-0002',
              status: 'pending',
              schemaName: body.schemaName,
              name: body.name,
              contentHash: 'c'.repeat(64),
            },
          };
        },
        decide: async (_tk: string, id: string, body: Any) => {
          calls.push({ what: `approve:${id}`, args: body });
          return { approval: { id, status: 'approved' } };
        },
        postApproval: async (_tk: string, id: string) => {
          calls.push({ what: `post:${id}`, args: {} });
          return {
            replayed: false,
            approval: { id, status: 'approved', posted: { by: 'x' } },
          };
        },
      },
      token: () => 'synthetic-token',
      handleError: (e: unknown) =>
        e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
    },
  };
}

const words = (lang: Lang) => LANGUAGES.find((l) => l.code === lang)!.messages;
/** Fill a words template's parameters, as t() does. */
const fill = (s: string, p: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (_, k) => p[k] ?? `{${k}}`);
/** Type into an Input (its input event) or choose in a Select (its change event). */
const setValue = async (n: TestNode | undefined, v: string) => {
  let done = false;
  for (const key of ['onInput', 'onChange']) {
    const h = n?.props[key];
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function') {
        (f as (x: unknown) => unknown)({ target: { value: v } });
        done = true;
      }
    if (done) break;
  }
  if (!done) throw new Error('no input handler');
  await settle();
};
const inField = (page: Any, field: string, test: string) =>
  allNodes(page.where('data-field', field)[0]).find(
    (n: TestNode) => n.props['data-test'] === test
  );

/* ------------------------------------------------------------------ */

test('#90: the helpers', (t) => {
  const v = restrictions();
  t.ok(canRelease(v.restrictions[0]), 'something left: releasable');
  t.notOk(
    canRelease({ ...v.restrictions[0], left: '0.00' }),
    'nothing left: not'
  );
  t.notOk(canRelease({ ...v.restrictions[0], disabled: true }), 'retired: not');
  t.deepEqual(
    restrictionOptions({
      ...v,
      restrictions: [
        v.restrictions[0],
        { ...v.restrictions[1], disabled: true },
      ],
    }),
    [GRANT]
  );
  t.ok(offersRestriction('Income') && offersRestriction('Equity'));
  t.notOk(
    offersRestriction('Expense') ||
      offersRestriction('Asset') ||
      offersRestriction('Liability')
  );
  const form = {
    restriction: GRANT,
    amount: '400.00',
    date: '2026-12-08',
    remark: 'Deposit for the stage',
  };
  // Second contract correction (2026-12-08): the body has no `reason` (the
  // route sets it, and refuses one sent); the note goes as `userRemark`.
  t.deepEqual(
    releaseBody(form, 'Sample treasurer', 'rr-1'),
    {
      restriction: GRANT,
      amount: '400.00',
      date: '2026-12-08',
      userRemark: 'Deposit for the stage',
      draftedBy: 'Sample treasurer',
      idempotencyKey: 'rr-1',
    },
    'the amount as typed, the note as userRemark, no reason'
  );
  t.deepEqual(
    releaseBody({ ...form, remark: '  ' }, 'Sample treasurer', 'rr-2'),
    {
      restriction: GRANT,
      amount: '400.00',
      date: '2026-12-08',
      draftedBy: 'Sample treasurer',
      idempotencyKey: 'rr-2',
    },
    'no note: no userRemark, and still no reason'
  );
  t.deepEqual(
    releaseIssues({ ...form, remark: '' }, '3800.00'),
    [],
    'the note is optional'
  );
  t.deepEqual(releaseIssues(form, '3800.00'), [], 'a valid release');
  // Contract correction (2026-12-08): the amount is required, no default.
  t.deepEqual(
    releaseIssues({ ...form, amount: '  ' }, '3800.00'),
    [{ field: 'amount', key: 'restrictions.release.needAmount' }],
    'a blank amount is refused at the field, not filled with what is left'
  );
  t.deepEqual(
    releaseIssues({ ...form, amount: '3800.01' }, '3800.00').map((i) => i.key),
    ['restrictions.refusal.RESTRICTION_EXCEEDED']
  );
  t.deepEqual(
    releaseIssues({ ...form, amount: '0' }, '3800.00').map((i) => i.key),
    ['restrictions.release.badAmount']
  );
  t.deepEqual(
    releaseIssues({ ...form, amount: '', date: '' }, '3800.00').map(
      (i) => i.field
    ),
    ['date', 'amount']
  );
  t.deepEqual(
    restrictionRefusal(
      { reason: 'RESTRICTION_EXCEEDED', left: '100.00' },
      { amount: '400.00', restriction: GRANT, date: '2026-12-08' }
    ),
    {
      key: 'restrictions.refusal.RESTRICTION_EXCEEDED',
      params: {
        amount: '400.00',
        restriction: GRANT,
        date: '2026-12-08',
        left: '100.00',
      },
    }
  );
  t.equal(
    restrictionRefusal(
      { reason: 'RESTRICTION_EXCEEDED' },
      { amount: '1', restriction: GRANT, date: '2026-12-08' }
    ),
    null,
    'no left: the server text'
  );
  t.equal(
    restrictionRefusal({ reason: 'COST_CENTER_DISABLED' }),
    null,
    'not a restriction code'
  );
  t.end();
});

test('#90: every key in en, vi and pl, and each refusal has its words', (t) => {
  const en = words('en');
  const keys = Object.keys(en).filter(
    (k) =>
      k.startsWith('restrictions.') ||
      k === 'nav.restrictions' ||
      k.startsWith('pl.class.') ||
      k.startsWith('bs.netAssets') ||
      k === 'pl.groupedNote.netAssetClass' ||
      k === 'draft.col.donorRestriction' ||
      k === 'draft.restrictionNone'
  );
  t.ok(keys.length > 30, `${keys.length} keys`);
  for (const l of LANGUAGES)
    t.deepEqual(
      // ui r140: a plural form a language doesn't use (vi has .other only).
      keys.filter(
        (k) =>
          !l.messages[k] &&
          !(
            /\.(one|few|many)$/.test(k) &&
            l.messages[k.replace(/\.(one|few|many)$/, '.other')]
          )
      ),
      [],
      `${l.code}: all there`
    );
  for (const code of RESTRICTION_REFUSALS)
    t.ok(en[`restrictions.refusal.${code}`], `${code} in words`);
  t.equal(
    en['restrictions.refusal.RESTRICTION_EXCEEDED'],
    'A release of {amount} from "{restriction}" is more than is left on {date} ({left}).',
    "the contract's words"
  );
  t.end();
});

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`#90: the Statement of Activities by donor restriction (${lang})`, async (t) => {
    const m = words(lang);
    calls.length = 0;
    const page = await mountPage(path.join(pages, 'ProfitAndLoss.vue'), {
      route: '/pl?groupBy=netAssetClass',
      mocks: mocks(lang),
    });
    const asked =
      calls.find((c) => c.what === 'view:profit-and-loss')?.args ?? {};
    t.equal(asked.groupBy, 'netAssetClass', 'asks the view by class');
    t.notOk(
      asked.periodicity || asked.compare,
      'no periodicity or comparison with it'
    );
    const heads =
      page.root &&
      allNodes(page.root)
        .filter((n) => n.tag === 'th')
        .map((n) => textOf(n).trim());
    t.ok(
      heads.includes(m['pl.class.withoutDonorRestrictions']),
      'the without column, in the language'
    );
    t.ok(
      heads.includes(m['pl.class.withDonorRestrictions']),
      'the with column, in the language'
    );
    const release = page
      .byTest('pl-row')
      .find((r) =>
        textOf(r).includes('Net assets released from restrictions')
      )!;
    const cells = allNodes(release)
      .filter((n) => n.tag === 'td')
      .map((n) => textOf(n).trim());
    t.ok(
      /1,?200\.00|1[\s.  ]?200[,.]00/.test(cells[1]) && /[−-]/.test(cells[2]),
      `the release +X / −X: ${cells.slice(1).join(' | ')}`
    );
    t.ok(
      page.text('pl-grouped-note').includes(m['pl.groupedNote.netAssetClass']),
      'the note says what the columns are'
    );
    page.unmount();
    t.end();
  });
}

test('#90: the Columns choice offers the classes on a pack company only', async (t) => {
  const page = await mountPage(path.join(pages, 'ProfitAndLoss.vue'), {
    route: '/pl',
    mocks: mocks('en'),
  });
  const opts = allNodes(page.root)
    .filter((n) => n.tag === 'option')
    .map((n) => n.props.value);
  t.ok(opts.includes('netAssetClass'), 'pack: by donor restriction');
  page.unmount();
  calls.length = 0;
  const plain = await mountPage(path.join(pages, 'ProfitAndLoss.vue'), {
    route: '/pl?groupBy=netAssetClass',
    mocks: mocks('en', false),
  });
  t.notOk(
    allNodes(plain.root)
      .filter((n) => n.tag === 'option')
      .some((n) => n.props.value === 'netAssetClass'),
    'no pack: not offered'
  );
  t.notOk(
    calls.find((c) => c.what === 'view:profit-and-loss')?.args.groupBy,
    'no pack: the address is ignored'
  );
  plain.unmount();
  t.end();
});

test('#90: the Statement of Financial Position splits net assets by class', async (t) => {
  const m = words('en');
  const page = await mountPage(path.join(pages, 'BalanceSheet.vue'), {
    route: '/bs?date=2026-12-08&compare=sameDateLastYear',
    mocks: mocks('en'),
  });
  const split = page
    .byTest('bs-row')
    .filter((r) => r.props['data-kind'] === 'netAssets');
  t.equal(split.length, 2, 'two rows');
  t.ok(
    textOf(split[0]).includes(m['bs.netAssets.withoutDonorRestrictions']),
    'without first'
  );
  t.ok(
    textOf(split[1]).includes(m['bs.netAssets.withDonorRestrictions']) &&
      textOf(split[1]).includes('4,550.00'),
    'with: 4,550.00'
  );
  t.equal(
    allNodes(split[1]).filter((n) => n.tag === 'td').length,
    3,
    'and its comparison'
  );
  t.equal(
    allNodes(split[1]).filter((n) => n.props['data-test'] === 'bs-figure-link')
      .length,
    0,
    'a split, not an account: no link'
  );
  page.unmount();
  const plain = await mountPage(path.join(pages, 'BalanceSheet.vue'), {
    route: '/bs?date=2026-12-08',
    mocks: mocks('en', false),
  });
  t.equal(
    plain.byTest('bs-row').filter((r) => r.props['data-kind'] === 'netAssets')
      .length,
    0,
    'no pack: no split'
  );
  plain.unmount();
  t.end();
});

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`#90: the Donor restrictions page (${lang})`, async (t) => {
    const m = words(lang);
    calls.length = 0;
    const page = await mountPage(path.join(pages, 'DonorRestrictions.vue'), {
      route: '/restrictions',
      mocks: mocks(lang),
    });
    t.equal(page.text('restrictions-title'), m['restrictions.title']);
    t.deepEqual(
      calls.find((c) => c.what === 'view:donor-restrictions')?.args.status,
      'open',
      'open ones by default'
    );
    const grant = page.where('data-restriction', GRANT)[0];
    const pledge = page.where('data-restriction', PLEDGE)[0];
    t.ok(grant && pledge, 'one card each');
    const gt = textOf(grant);
    t.ok(gt.includes('Stage, sound and artists'), 'the purpose');
    t.ok(gt.includes('Riverside Arts Foundation'), 'the donor');
    for (const k of [
      'restrictions.contributed',
      'restrictions.released',
      'restrictions.left',
    ])
      t.ok(gt.includes(m[k]), `${k} labelled`);
    const left = allNodes(grant).find(
      (n) => n.props['data-figure'] === 'left'
    )!;
    t.ok(
      textOf(left).includes(amt('3800.00', 'USD')),
      `the balance: ${textOf(left).trim()}`
    );
    t.ok(
      textOf(
        allNodes(grant).find(
          (n) => n.props['data-test'] === 'restriction-pending'
        )!
      ).includes(m['restrictions.pendingTitle']),
      'a release draft (ui r140: a Draft outline, not "Waiting for approval")'
    );
    const pt = textOf(pledge);
    t.ok(pt.includes(m['restrictions.kind.Time']), 'time restricted');
    t.ok(pt.includes(m['restrictions.due']), 'due');
    t.ok(page.text('restrictions-totals').length > 0, 'totals');
    page.unmount();
    t.end();
  });
}

test('#90: a release is a draft that waits for approval', async (t) => {
  const m = words('en');
  calls.length = 0;
  refuseWith = null;
  const page = await mountPage(path.join(pages, 'DonorRestrictions.vue'), {
    route: '/restrictions',
    mocks: mocks('en'),
  });
  const pledge = page.where('data-restriction', PLEDGE)[0];
  t.ok(
    allNodes(pledge).some(
      (n) => n.props['data-test'] === 'restriction-release'
    ),
    'the pledge can be released'
  );
  await page.clickWhere('data-release', GRANT);
  t.ok(page.one('release-form'), 'the release form opens');
  // Contract correction (2026-12-08): no prefilled amount, and the form
  // refuses to send without one, at the field.
  const amountInput = inField(page, 'amount', 'release-amount');
  t.equal(
    amountInput?.props.value ?? amountInput?.props.modelValue ?? '',
    '',
    'the amount starts empty'
  );
  t.notOk(amountInput?.props.placeholder, 'with no figure suggested in it');
  t.notOk(
    page.where('data-field', 'reason').length || page.one('release-reason'),
    'the form has no reason field (the route sets it)'
  );
  await (
    page.one('release-form')!.props.onSubmit as (e: unknown) => Promise<void>
  )({ preventDefault() {} });
  await settle();
  t.notOk(
    calls.some((c) => c.what === 'draft:restriction-release'),
    'nothing sent without an amount'
  );
  t.ok(
    textOf(page.where('data-field', 'amount')[0]).includes(
      m['restrictions.release.needAmount']
    ),
    'the amount is asked for at its field'
  );
  t.ok(
    page.text('release-form').includes(m['restrictions.release.waitsNote']),
    'it says it waits for approval'
  );
  await setValue(inField(page, 'amount', 'release-amount'), '400.00');
  await setValue(
    inField(page, 'remark', 'release-remark'),
    'Deposit for the stage'
  );
  const form = page.one('release-form')!;
  await (form.props.onSubmit as (e: unknown) => Promise<void>)({
    preventDefault() {},
  });
  await settle();
  const sent = calls.find((c) => c.what === 'draft:restriction-release');
  t.ok(sent, 'POSTs a restriction-release draft');
  t.equal(sent?.args.restriction, GRANT);
  t.equal(sent?.args.amount, '400.00');
  t.notOk('reason' in (sent?.args ?? {}), 'no reason in the request');
  t.equal(sent?.args.userRemark, 'Deposit for the stage', 'the note');
  t.equal(sent?.args.draftedBy, 'Sample treasurer', 'as the signed-in name');
  t.ok(String(sent?.args.idempotencyKey).length > 4, 'with an idempotency key');
  t.notOk(
    calls.some((c) => /post|decide/i.test(c.what)),
    'nothing posted, nothing approved'
  );
  const saved = page.text('release-saved');
  t.ok(
    saved.includes(
      fill(m['restrictions.release.saved'], {
        name: 'JV-2010',
        amount: amt('400.00', 'USD'),
      })
    ),
    `it says the draft waits for approval: ${saved}`
  );
  // v3 (live run): once the owner approves and posts it from here, the
  // figures are read again (released, left, waiting).
  const before = calls.filter(
    (c) => c.what === 'view:donor-restrictions'
  ).length;
  await page.click('own-approve-post');
  await settle();
  await setValue(page.one('own-confirm-reason'), 'Stage deposit paid');
  await page.click('own-confirm-send');
  await settle();
  t.ok(
    calls.some((c) => c.what === 'post:APR-0002'),
    'approved and posted from the page'
  );
  t.ok(
    calls.filter((c) => c.what === 'view:donor-restrictions').length > before,
    'and the restrictions are read again'
  );
  page.unmount();
  t.end();
});

test('#90: a refused release says why at its field', async (t) => {
  const m = words('en');
  const cases: [Any, string, string][] = [
    // v3: the details as the live route sends them (core2 b13b98e8).
    [
      {
        coreCode: 'RESTRICTION_EXCEEDED',
        reason: 'RESTRICTION_EXCEEDED',
        field: 'amount',
        restriction: PLEDGE,
        left: '100.00',
      },
      'amount',
      fill(m['restrictions.refusal.RESTRICTION_EXCEEDED'], {
        amount: '400.00',
        restriction: PLEDGE,
        date: '2026-12-08',
        left: '100.00',
      }),
    ],
    // Live: `field: "amount"` and no `availableFrom`; it is about the date,
    // and the day comes from the page's own list.
    [
      {
        coreCode: 'RESTRICTION_NOT_YET_AVAILABLE',
        reason: 'RESTRICTION_NOT_YET_AVAILABLE',
        field: 'amount',
        restriction: PLEDGE,
      },
      'date',
      fill(m['restrictions.refusal.RESTRICTION_NOT_YET_AVAILABLE'], {
        restriction: PLEDGE,
        availableFrom: '2026-12-01',
      }),
    ],
    [
      { reason: 'RESTRICTION_DISABLED' },
      'restriction',
      fill(m['restrictions.refusal.RESTRICTION_DISABLED'], {
        restriction: PLEDGE,
      }),
    ],
  ];
  for (const [details, field, text] of cases) {
    refuseWith = new ApiError(
      details.reason === 'RESTRICTION_EXCEEDED' ? 422 : 400,
      details.reason === 'RESTRICTION_EXCEEDED'
        ? 'BUSINESS_RULE_VIOLATION'
        : 'VALIDATION_ERROR',
      'server words',
      details
    );
    const page = await mountPage(path.join(pages, 'DonorRestrictions.vue'), {
      route: '/restrictions',
      mocks: mocks('en'),
    });
    await page.clickWhere('data-release', PLEDGE);
    await setValue(inField(page, 'amount', 'release-amount'), '400.00');
    const date = inField(page, 'date', 'release-date');
    await setValue(date, '2026-12-08');
    await (
      page.one('release-form')!.props.onSubmit as (e: unknown) => Promise<void>
    )({ preventDefault() {} });
    await settle();
    const at = page.where('data-field', field)[0];
    const err = allNodes(at).find(
      (n) =>
        n.props['data-test'] === 'field-error' ||
        n.props.role === 'alert' ||
        (n.tag === 'p' && textOf(n).includes(text.slice(0, 10)))
    );
    t.ok(
      err && textOf(at).includes(text),
      `${details.reason} at ${field}: ${textOf(at)
        .replace(/\s+/g, ' ')
        .slice(0, 160)}`
    );
    page.unmount();
  }
  refuseWith = null;
  t.end();
});

test('#90: a journal line names its restriction; a refusal shows at the picker', async (t) => {
  const m = words('en');
  calls.length = 0;
  refuseWith = null;
  const page = await mountPage(path.join(pages, 'NewJournalEntry.vue'), {
    route: '/new/journal-entry',
    mocks: mocks('en'),
  });
  const lines = page.byTest('je-line');
  await setValue(
    allNodes(lines[0]).find((n) => n.props['data-test'] === 'je-account'),
    'Checking'
  );
  await setValue(
    allNodes(lines[1]).find((n) => n.props['data-test'] === 'je-account'),
    'Foundation grants'
  );
  const pickers = () => page.byTest('line-pick-restriction');
  t.equal(pickers().length, 1, 'offered on the income line only');
  const opts = allNodes(pickers()[0]).filter((n) => n.tag === 'option');
  t.equal(
    textOf(opts[0]).trim(),
    m['draft.restrictionNone'],
    'blank: without donor restrictions'
  );
  t.deepEqual(
    opts.slice(1).map((n) => n.props.value),
    [GRANT, PLEDGE],
    'the restrictions not retired'
  );
  await setValue(
    allNodes(lines[0]).find((n) => n.props['data-test'] === 'je-debit'),
    '750.00'
  );
  await setValue(
    allNodes(lines[1]).find((n) => n.props['data-test'] === 'je-credit'),
    '750.00'
  );
  await setValue(pickers()[0], PLEDGE);
  refuseWith = new ApiError(400, 'VALIDATION_ERROR', 'server words', {
    reason: 'RESTRICTION_NOT_FOUND',
    field: 'lines[1].donorRestriction',
    restriction: PLEDGE,
  });
  const jeForm = allNodes(page.root).find((n) => n.tag === 'form')!;
  await (jeForm.props.onSubmit as (e: unknown) => Promise<void>)({
    preventDefault() {},
  });
  await settle();
  const sent = calls.find((c) => c.what === 'draft:journal-entry');
  t.equal(sent?.args.lines[1].donorRestriction, PLEDGE, 'the line carries it');
  t.notOk(
    'donorRestriction' in (sent?.args.lines[0] ?? {}),
    'not on the bank line'
  );
  const at = page.where('data-field', 'lines[1].donorRestriction')[0];
  t.ok(
    at &&
      textOf(at).includes(
        fill(m['restrictions.refusal.RESTRICTION_NOT_FOUND'], {
          restriction: PLEDGE,
        })
      ),
    'the refusal at the picker, in words'
  );
  page.unmount();
  refuseWith = null;
  const plain = await mountPage(path.join(pages, 'NewJournalEntry.vue'), {
    route: '/new/journal-entry',
    mocks: mocks('en', false),
  });
  await setValue(
    allNodes(plain.byTest('je-line')[1]).find(
      (n) => n.props['data-test'] === 'je-account'
    ),
    'Foundation grants'
  );
  t.equal(
    plain.byTest('line-pick-restriction').length,
    0,
    'no pack: no picker'
  );
  t.notOk(
    calls.some((c) => c.what === 'view:donor-restrictions' && c.args.__plain),
    'no pack: list not needed'
  );
  plain.unmount();
  t.end();
});

test('#90 v3 (S3 M1): a journal line past what is left says so at its figure', async (t) => {
  const m = words('en');
  calls.length = 0;
  const page = await mountPage(path.join(pages, 'NewJournalEntry.vue'), {
    route: '/new/journal-entry',
    mocks: mocks('en'),
  });
  await setValue(inField(page, 'date', 'je-date'), '2026-12-08');
  const lines = page.byTest('je-line');
  const of = (i: number, test: string) =>
    allNodes(lines[i]).find((n) => n.props['data-test'] === test);
  await setValue(of(0, 'je-account'), 'Foundation grants');
  await setValue(of(1, 'je-account'), 'Checking');
  await setValue(of(0, 'je-debit'), '750.00');
  await setValue(of(1, 'je-credit'), '750.00');
  await setValue(page.byTest('line-pick-restriction')[0], GRANT);
  // As the live route answered a refund past the balance (core2 b13b98e8).
  refuseWith = new ApiError(
    422,
    'BUSINESS_RULE_VIOLATION',
    'line 1 (4120 - Grants from foundations and businesses): taking 750.00 from "x" is more than is left on 2026-12-08 (100.00).',
    {
      coreError: 'RestrictionError',
      coreCode: 'RESTRICTION_EXCEEDED',
      reason: 'RESTRICTION_EXCEEDED',
      field: 'lines[0].debit',
      restriction: GRANT,
      left: '100.00',
    }
  );
  const jeForm = allNodes(page.root).find((n) => n.tag === 'form')!;
  await (jeForm.props.onSubmit as (e: unknown) => Promise<void>)({
    preventDefault() {},
  });
  await settle();
  t.ok(
    calls.some((c) => c.what === 'draft:journal-entry'),
    'sent once, refused'
  );
  const at = page.where('data-field', 'lines[0].debit')[0];
  const want = fill(m['restrictions.refusal.lineExceeded'], {
    amount: '750.00',
    restriction: GRANT,
    date: '2026-12-08',
    left: '100.00',
  });
  t.ok(
    at && textOf(at).includes(want),
    `at the line's debit, in words: ${textOf(at ?? page.root)
      .replace(/\s+/g, ' ')
      .slice(0, 200)}`
  );
  t.notOk(
    textOf(page.root).includes('line 1 (4120'),
    "not the server's English"
  );
  page.unmount();
  refuseWith = null;
  t.end();
});

test('#90 v3 (S3 M3): Donor restrictions is in the nav for the nonprofit pack only', async (t) => {
  const { session: ses } = await import('../src/lib/session');
  const was = ses.companyView;
  const navFor = async (reportingPack?: string) => {
    ses.companyView = {
      companyName: 'x',
      currency: 'USD',
      country: 'United States',
      ...(reportingPack ? { reportingPack } : {}),
    } as never;
    const n = await mountPage(
      path.join(__dirname, '../src/components/NavBar.vue'),
      { route: '/tb' }
    );
    const has = allNodes(n.root).some(
      (x) => x.tag === 'a' && x.props.href === '/restrictions'
    );
    n.unmount();
    return has;
  };
  t.deepEqual(
    [await navFor('us-nonprofit'), await navFor(), await navFor('standard')],
    [true, false, false],
    'shown for a company on the US nonprofit pack, not for another US one'
  );
  ses.companyView = was;
  t.end();
});

test('#90 v3 (S3 M6): the comparison column has net assets by class', (t) => {
  const b = bs(true, true) as Any;
  // As the live route answered with compare=previousPeriodEnd.
  b.equity.comparative.netAssets = {
    withoutDonorRestrictions: '300.00',
    withDonorRestrictions: '1200.00',
  };
  const rows = bsRows(b).filter((r) => r.kind === 'netAssets');
  t.deepEqual(
    rows.map((r) => [r.label, r.balance, r.comparative]),
    [
      ['bs.netAssets.withoutDonorRestrictions', '0.00', '300.00'],
      ['bs.netAssets.withDonorRestrictions', '4550.00', '1200.00'],
    ],
    'this year and the comparison, each class'
  );
  t.deepEqual(
    bsRows(bs(true, false) as Any)
      .filter((r) => r.kind === 'netAssets')
      .map((r) => r.comparative),
    ['', ''],
    'no comparison asked: none shown'
  );
  t.end();
});

test('#90 v3 (live run): opened directly, the page reads the list once the company arrives', async (t) => {
  calls.length = 0;
  const m = mocks('en');
  const { session: ses } = await import('../src/lib/session');
  // A reload: the page mounts before the company view has come back.
  ses.companyView = null as never;
  const page = await mountPage(path.join(pages, 'DonorRestrictions.vue'), {
    route: '/restrictions',
    mocks: m,
  });
  t.notOk(
    calls.some((c) => c.what === 'view:donor-restrictions'),
    'nothing read before the company is known'
  );
  ses.companyView = PACK_VIEW as never;
  await settle();
  t.ok(
    calls.some((c) => c.what === 'view:donor-restrictions'),
    'read once it is a nonprofit pack company'
  );
  t.ok(page.where('data-restriction', GRANT).length, 'and listed');
  page.unmount();
  t.end();
});

test('#90: restore the shared session', (t) => {
  if (sharedSession && savedSession)
    Object.assign(sharedSession.session, savedSession);
  if (addedNavigator)
    delete (globalThis as unknown as { navigator?: unknown }).navigator;
  t.end();
});
