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
  restrictionFormBody,
  restrictionFormIssue,
  restrictionFormIssues,
  restrictionFormRefusal,
  restrictionFormValues,
  restrictionSavedKey,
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
/** ui r172: what the next restriction write does: answer, or refuse. */
let refuseForm: ApiError | null = null;
/** ui r171 (core2 r169d): the first restriction retired, with money left. */
let retireFirst = false;
/* ui r178: the list by status, and a changes-in-equity view, when set. */
let restrictionsFor: ((status: string) => Any[]) | null = null;
let ceView: Any = null;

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
            const r = restrictions();
            if (restrictionsFor)
              return {
                donorRestrictions: {
                  ...r,
                  restrictions: restrictionsFor(String(q.status ?? 'open')),
                },
              };
            if (retireFirst)
              r.restrictions[0] = { ...r.restrictions[0], disabled: true };
            return { donorRestrictions: r };
          }
          if (route === 'profit-and-loss')
            return {
              profitAndLoss: q.groupBy === 'netAssetClass' ? soa() : plainPl(),
            };
          if (route === 'balance-sheet')
            return { balanceSheet: bs(pack, q.compare === 'sameDateLastYear') };
          if (route === 'dimensions') return { costCenters: [], projects: [] };
          if (route === 'changes-in-equity' && ceView)
            return { changesInEquity: ceView };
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
        // ui r172 (core2 r169): the owner's restriction form.
        donorRestriction: async (_tk: string, body: Any) => {
          calls.push({ what: 'restriction', args: body });
          if (refuseForm) throw refuseForm;
          return {
            success: true,
            restriction: { name: body.name },
            ...(body.action === 'update' ? { changed: true } : {}),
            auditRecord: 'AUD-1',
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
  t.ok(
    canRelease({ ...v.restrictions[0], disabled: true }),
    'ui r171 (core2 r169d): retired with something left: releasable (retiring stops new gifts only)'
  );
  t.notOk(
    canRelease({ ...v.restrictions[0], disabled: true, left: '0.00' }),
    'retired with nothing left: not'
  );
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
    releaseBody(form, 'Sample treasurer', 'rr-1', 2),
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
    releaseBody({ ...form, remark: '  ' }, 'Sample treasurer', 'rr-2', 2),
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
    // Task ga4: the title is PageHeader's one h1.
    t.equal(
      textOf(allNodes(page.root).find((n) => n.tag === 'h1')!)
        .replace(/\s+/g, ' ')
        .trim(),
      m['restrictions.title']
    );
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

/* ui r174 (#90, core2 r169b via agent r219; Product/UX words-r174) */
const invoicePage = (
  side: 'sales' | 'purchase',
  pack = true,
  lang: Lang = 'en'
) =>
  mountPage(path.join(pages, 'NewInvoice.vue'), {
    route: `/new/${side}-invoice`,
    props: { side },
    mocks: mocks(lang, pack),
  });
const fillInvoiceLine = async (page: Any, i: number, item: string) => {
  const line = page.byTest('inv-line')[i];
  const at = (id: string) =>
    allNodes(line).find((n: Any) => n.props['data-test'] === id);
  await setValue(at('inv-item'), item);
  await setValue(at('inv-rate'), '250.00');
};
const submitInvoice = async (page: Any) => {
  await setValue(page.byTest('inv-party')[0], 'Sample donor (synthetic)');
  const f = allNodes(page.root).find((n) => n.tag === 'form')!;
  await (f.props.onSubmit as (e: unknown) => Promise<void>)({
    preventDefault() {},
  });
  await settle();
};

test('ui r174 1: a sales invoice line names its donor restriction; blank sends none; not on a purchase line, nor without the pack', async (t) => {
  const m = words('en');
  calls.length = 0;
  refuseWith = null;
  const page = await invoicePage('sales');
  await settle();
  await page.click('inv-add');
  await fillInvoiceLine(page, 0, 'Gift (sample)');
  await fillInvoiceLine(page, 1, 'Gala ticket (sample)');
  const pickers = () => page.byTest('line-pick-restriction');
  t.equal(pickers().length, 2, 'on each sales line');
  const opts = allNodes(pickers()[0]).filter((n) => n.tag === 'option');
  t.deepEqual(
    [textOf(opts[0]).trim(), ...opts.slice(1).map((n) => n.props.value)],
    [m['draft.restrictionNone'], GRANT, PLEDGE],
    'blank: Without donor restrictions; the restrictions not retired'
  );
  await setValue(pickers()[0], PLEDGE);
  await submitInvoice(page);
  const sent = calls.find((c) => c.what === 'draft:sales-invoice');
  t.deepEqual(
    [
      sent?.args.items[0].donorRestriction,
      'donorRestriction' in (sent?.args.items[1] ?? {}),
    ],
    [PLEDGE, false],
    'the restricted line carries it; the other sends none'
  );
  page.unmount();
  const buy = await invoicePage('purchase');
  await settle();
  const onPurchase = buy.byTest('line-pick-restriction').length;
  buy.unmount();
  const plain = await invoicePage('sales', false);
  await settle();
  const withoutPack = plain.byTest('line-pick-restriction').length;
  plain.unmount();
  t.deepEqual(
    [onPurchase, withoutPack],
    [0, 0],
    'no picker on a purchase line, nor without the pack'
  );
  t.end();
});

test('ui r174 2: a sales line’s restriction refusal at its picker (a retired one, in words)', async (t) => {
  const m = words('en');
  calls.length = 0;
  const page = await invoicePage('sales');
  await settle();
  await fillInvoiceLine(page, 0, 'Gift (sample)');
  await setValue(page.byTest('line-pick-restriction')[0], PLEDGE);
  refuseWith = new ApiError(400, 'VALIDATION_ERROR', 'server words', {
    reason: 'RESTRICTION_DISABLED',
    field: 'items[0].donorRestriction',
    restriction: PLEDGE,
  });
  try {
    await submitInvoice(page);
    const at = page.where('data-field', 'items[0].donorRestriction')[0];
    t.ok(
      at &&
        textOf(at).includes(
          fill(m['restrictions.refusal.RESTRICTION_DISABLED'], {
            restriction: PLEDGE,
          })
        ),
      'said at the picker, in words'
    );
  } finally {
    refuseWith = null;
    page.unmount();
  }
  t.end();
});

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r174 3 (${lang}): Product/UX’s words-r174 at the line’s picker: the item not on income (W1), a pricing rule’s discount (W2), a retired one (W3), each keeping the restriction first`, async (t) => {
    const m = words(lang);
    const cases: [Record<string, unknown>, string][] = [
      [
        {
          reason: 'RESTRICTION_NOT_ALLOWED',
          field: 'items[0].donorRestriction',
        },
        m['restrictions.invoice.notIncome'],
      ],
      // ui r179 (core2 r172): the account named, when given
      [
        {
          reason: 'RESTRICTION_NOT_ALLOWED',
          field: 'items[0].donorRestriction',
          account: '2400 - Deferred revenue',
          accountNumber: '2400',
        },
        fill(m['restrictions.invoice.notIncomeAt'], {
          account: '2400 - Deferred revenue',
        }),
      ],
      [
        {
          reason: 'RESTRICTION_NOT_ALLOWED',
          field: 'items[0].donorRestriction',
          account: 'Program supplies (synthetic)',
          accountNumber: null,
        },
        fill(m['restrictions.invoice.notIncomeAt'], {
          account: 'Program supplies (synthetic)',
        }),
      ],
      [
        {
          reason: 'RESTRICTION_NOT_ALLOWED',
          field: 'items[0].donorRestriction',
          account: null,
          accountNumber: null,
        },
        m['restrictions.invoice.notIncome'],
      ],
      [
        {
          reason: 'RESTRICTION_NOT_ALLOWED',
          field: 'items[0].itemDiscountPercent',
        },
        m['restrictions.invoice.discounted'],
      ],
      [
        {
          reason: 'RESTRICTION_NOT_ALLOWED',
          field: 'items[0].itemDiscountAmount',
        },
        m['restrictions.invoice.discounted'],
      ],
      [
        { reason: 'RESTRICTION_DISABLED', field: 'items[0].donorRestriction' },
        fill(m['restrictions.refusal.RESTRICTION_DISABLED'], {
          restriction: PLEDGE,
        }),
      ],
    ];
    const seen: unknown[] = [];
    for (const [details, text] of cases) {
      const page = await invoicePage('sales', true, lang);
      await settle();
      await fillInvoiceLine(page, 0, 'Gift (sample)');
      await setValue(page.byTest('line-pick-restriction')[0], PLEDGE);
      refuseWith = new ApiError(
        400,
        'VALIDATION_ERROR',
        'server words',
        details
      );
      try {
        await submitInvoice(page);
        const at = page.where('data-field', 'items[0].donorRestriction')[0];
        seen.push([
          at ? textOf(at).includes(text) : false,
          textOf(page.root).includes('server words'),
        ]);
      } finally {
        refuseWith = null;
        page.unmount();
      }
    }
    t.deepEqual(
      seen,
      cases.map(() => [true, false]),
      'each at the picker, in the page’s words, not the server’s'
    );
    t.notOk(
      [
        m['restrictions.invoice.notIncome'],
        m['restrictions.invoice.notIncomeAt'],
        m['restrictions.invoice.discounted'],
        m['restrictions.refusal.RESTRICTION_DISABLED'],
      ].some((w) => w.startsWith(m['draft.restrictionNone'])),
      'no way out leads with Without donor restrictions'
    );
    t.end();
  });
}

test('ui r179 1 (core2 r172; Product/UX words-r179): refusedAccount: a name with its number as it is, else “{number} - {name}”, the name alone without a number, nothing without a name', async (t) => {
  const { refusedAccount, invoiceRestrictionIssue } = await import(
    '../src/lib/restrictions'
  );
  t.deepEqual(
    [
      refusedAccount('Deferred revenue', '2400'),
      refusedAccount('Deferred revenue', null),
      refusedAccount('Deferred revenue', ''),
      refusedAccount(' Deferred revenue ', ' 2400 '),
      refusedAccount(null, '2400'),
      refusedAccount('', '2400'),
      refusedAccount(undefined, undefined),
      refusedAccount('2400 - Deferred revenue', '2400'),
      refusedAccount('1111 - Tiền Việt Nam', '1111'),
      refusedAccount('2400 - Deferred revenue', '24'),
      refusedAccount('2400', '2400'),
      refusedAccount('2400 Deferred revenue', null),
    ],
    [
      '2400 - Deferred revenue',
      'Deferred revenue',
      'Deferred revenue',
      '2400 - Deferred revenue',
      '',
      '',
      '',
      '2400 - Deferred revenue',
      '1111 - Tiền Việt Nam',
      '24 - 2400 - Deferred revenue',
      '2400',
      '2400 Deferred revenue',
    ],
    'a name that starts with its number as it is (Product/UX words-r179 Q1), not doubled; “24” isn’t the start of “2400”'
  );
  const at = (d: Record<string, unknown>) =>
    invoiceRestrictionIssue(
      { reason: 'RESTRICTION_NOT_ALLOWED', ...d },
      'items[2].donorRestriction'
    );
  t.deepEqual(
    at({ account: 'Deferred revenue', accountNumber: '2400' }),
    {
      field: 'items[2].donorRestriction',
      key: 'restrictions.invoice.notIncomeAt',
      params: { account: '2400 - Deferred revenue' },
    },
    'with an account: the new words, at the line’s picker'
  );
  t.deepEqual(
    at({ account: null, accountNumber: null }),
    {
      field: 'items[2].donorRestriction',
      key: 'restrictions.invoice.notIncome',
      params: {},
    },
    'a line with no account: today’s words'
  );
  t.deepEqual(
    at({}),
    {
      field: 'items[2].donorRestriction',
      key: 'restrictions.invoice.notIncome',
      params: {},
    },
    'a server before core2 r172: today’s words'
  );
  t.end();
});

test('ui r174 4 (Product/UX Q3): a journal line naming a retired restriction reads the same words at its picker', async (t) => {
  const m = words('en');
  calls.length = 0;
  const page = await mountPage(path.join(pages, 'NewJournalEntry.vue'), {
    route: '/new/journal-entry',
    mocks: mocks('en'),
  });
  const lines = page.byTest('je-line');
  const at = (i: number, id: string) =>
    allNodes(lines[i]).find((n) => n.props['data-test'] === id);
  await setValue(at(0, 'je-account'), 'Checking');
  await setValue(at(1, 'je-account'), 'Foundation grants');
  await setValue(at(0, 'je-debit'), '750.00');
  await setValue(at(1, 'je-credit'), '750.00');
  await setValue(page.byTest('line-pick-restriction')[0], PLEDGE);
  refuseWith = new ApiError(400, 'VALIDATION_ERROR', 'server words', {
    reason: 'RESTRICTION_DISABLED',
    field: 'lines[1].donorRestriction',
    restriction: PLEDGE,
  });
  try {
    const f = allNodes(page.root).find((n) => n.tag === 'form')!;
    await (f.props.onSubmit as (e: unknown) => Promise<void>)({
      preventDefault() {},
    });
    await settle();
    const node = page.where('data-field', 'lines[1].donorRestriction')[0];
    t.ok(
      node &&
        textOf(node).includes(
          'is retired: no new gift can name it. If this gift is for the same purpose, bring it back first on Donor restrictions; otherwise choose the restriction the donor gave it for.'
        ),
      'W3 at the journal picker'
    );
  } finally {
    refuseWith = null;
    page.unmount();
  }
  t.end();
});

/* ui r178 (core2 r168 sweep 5; Product/UX words-r178) */
const ceRow = (row: string, a: string, b: string) => ({
  row,
  label: row,
  amounts: { retainedEarnings: a, otherEquity: b },
  total: (Number(a) + Number(b)).toFixed(2),
});
const ceOf = (closed: [string, string], comp?: [string, string]) => {
  const rows = (c: [string, string]) => [
    ceRow('opening', '100.00', '50.00'),
    ceRow('profit', '20.00', '5.00'),
    ceRow('profitClosed', ...c),
    ceRow('closing', '120.00', '55.00'),
  ];
  return {
    fromDate: '2026-01-01',
    toDate: '2026-06-30',
    columns: [
      { key: 'retainedEarnings', label: 'Without' },
      { key: 'otherEquity', label: 'With' },
    ],
    rows: rows(closed),
    currency: 'USD',
    accounts: [],
    closingEntries: [],
    comparative: comp
      ? {
          compare: 'previousYear',
          fromDate: '2025-01-01',
          toDate: '2025-06-30',
          rows: rows(comp),
          accounts: [],
          closingEntries: [],
        }
      : null,
    basis: { accounts: [] },
  };
};

test('ui r178 1: the pack’s “Closed to” row is hidden only while every cell, current and comparative, is zero', async (t) => {
  const { ceHiddenRows } = await import('../src/lib/reports');
  const rows = (a: string, b: string) => ceOf([a, b]).rows;
  t.deepEqual(
    ceHiddenRows(true, [rows('0.00', '0.00')]),
    ['profitClosed'],
    'the pack, all zero: hidden'
  );
  t.deepEqual(
    ceHiddenRows(true, [rows('0.00', '0.00'), rows('0.00', '0')]),
    ['profitClosed'],
    'with a comparative, all zero: hidden'
  );
  t.deepEqual(
    ceHiddenRows(true, [rows('0.00', '0.00'), rows('-12.50', '12.50')]),
    [],
    'money in the comparative (even netting to 0.00): shown in both'
  );
  t.deepEqual(
    ceHiddenRows(true, [rows('0.01', '0.00')]),
    [],
    'one cent: shown'
  );
  t.deepEqual(
    ceHiddenRows(false, [rows('0.00', '0.00')]),
    [],
    'not the pack: never hidden'
  );
  t.end();
});

test('ui r178 2: Changes in net assets leaves out the zero “Closed to” row on the pack, and keeps it with money in it or off the pack', async (t) => {
  const shown = async (pack: boolean, view: Any) => {
    ceView = view;
    const page = await mountPage(path.join(pages, 'ChangesInEquity.vue'), {
      route: '/changes-in-equity?from=2026-01-01&to=2026-06-30',
      mocks: mocks('en', pack),
    });
    await settle();
    try {
      return page
        .where('data-row', 'profitClosed')
        .map((n: Any) => textOf(n).replace(/\s+/g, ' ').trim());
    } finally {
      page.unmount();
      ceView = null;
    }
  };
  t.deepEqual(
    await shown(true, ceOf(['0.00', '0.00'], ['0.00', '0.00'])),
    [],
    'pack, zero in both tables: no row'
  );
  const m = words('en');
  const money = await shown(true, ceOf(['0.00', '0.00'], ['-12.50', '12.50']));
  t.equal(
    money.length,
    2,
    'pack, money in the comparative: the row in both tables'
  );
  t.ok(money[0].startsWith(m['np.ce.row.profitClosed']), 'in the pack’s words');
  t.equal(
    (await shown(false, ceOf(['0.00', '0.00']))).length,
    1,
    'off the pack: the row stays, even at zero'
  );
  t.end();
});

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r178 3 (${lang}): restrictions, Open empty: “all released” with a button to All when some exist; the starting sentence when none do`, async (t) => {
    const m = words(lang);
    const all = restrictions().restrictions;
    const view = async (
      byStatus: (s: string) => Any[],
      route = '/donor-restrictions'
    ) => {
      restrictionsFor = byStatus;
      calls.length = 0;
      const page = await mountPage(path.join(pages, 'DonorRestrictions.vue'), {
        route,
        mocks: mocks(lang),
      });
      await settle();
      try {
        return {
          none: page
            .byTest('restrictions-none')
            .map((n) => textOf(n).replace(/\s+/g, ' ').trim()),
          button: page.byTest('restrictions-show-all').length,
          reads: calls
            .filter((c) => c.what === 'view:donor-restrictions')
            .map((c) => c.args.status),
        };
      } finally {
        page.unmount();
        restrictionsFor = null;
      }
    };
    const released = await view((s) => (s === 'all' ? all : []));
    t.deepEqual(
      released,
      {
        // Task ga4: Show all is StateBlock's empty action, beside the words.
        none: [m['restrictions.noneAllReleased']],
        button: 1,
        reads: ['open', 'all'],
      },
      'every one released: W1 and the button; one more read, with all'
    );
    t.deepEqual(
      await view(() => []),
      { none: [m['restrictions.none']], button: 0, reads: ['open', 'all'] },
      'none at all: the starting sentence, no button'
    );
    t.deepEqual(
      (await view((s) => (s === 'all' ? all : all.slice(0, 1)))).reads,
      ['open'],
      'Open not empty: no second read'
    );
    t.deepEqual(
      await view(() => [], '/donor-restrictions?status=released'),
      { none: [m['restrictions.noneAll']], button: 0, reads: ['released'] },
      'another filter, empty: as before, no second read'
    );
    t.end();
  });
}

test('ui r178 5 (verifier-2 r152 S3-1, Product/UX (a)): W1 covers a restriction retired before any gift: “fully released or retired”', async (t) => {
  t.ok(
    words('en')['restrictions.noneAllReleased'].endsWith(
      'has been fully released or retired.'
    ),
    'en'
  );
  t.ok(
    words('vi')['restrictions.noneAllReleased'].endsWith(
      'đã được giải phóng hết hoặc đã ngừng dùng.'
    ),
    'vi, the page’s own word for retired'
  );
  t.ok(
    words('pl')['restrictions.noneAllReleased'].endsWith(
      'zostały już w pełni zwolnione lub wycofane.'
    ),
    'pl, the page’s own word for retired'
  );
  const retired = {
    ...restrictions().restrictions[0],
    disabled: true,
    contributed: '0.00',
    released: '0.00',
    left: '0.00',
  };
  restrictionsFor = (s) => (s === 'all' ? [retired] : []);
  const page = await mountPage(path.join(pages, 'DonorRestrictions.vue'), {
    route: '/donor-restrictions',
    mocks: mocks('en'),
  });
  await settle();
  try {
    t.equal(
      page.byTest('restrictions-all-released').length,
      1,
      'only one retired before any gift: W1, which now says so'
    );
  } finally {
    page.unmount();
    restrictionsFor = null;
  }
  t.end();
});

test('ui r178 4: “Show all restrictions” switches the filter to All', async (t) => {
  const all = restrictions().restrictions;
  restrictionsFor = (s) => (s === 'all' ? all : []);
  const page = await mountPage(path.join(pages, 'DonorRestrictions.vue'), {
    route: '/donor-restrictions',
    mocks: mocks('en'),
  });
  await settle();
  try {
    await page.click('restrictions-show-all');
    t.equal(page.route().query.status, 'all', 'status=all');
    t.equal(
      page.byTest('restrictions-show-all').length,
      0,
      'the button is gone'
    );
    t.equal(page.byTest('restrictions-none').length, 0, 'no empty state');
    t.equal(
      page.byTest('restriction').length,
      all.length,
      'the list shows them all'
    );
  } finally {
    page.unmount();
    restrictionsFor = null;
  }
  t.end();
});

/* ui r177 (verifier-2 r150 S3-1 + S4, Product/UX r176 S4) */
test('ui r177 1: focus passes a match that can’t take focus (the FieldError span) and ends at the top list', async (t) => {
  const { canFocus, firstFound, focusSelectors } = await import(
    '../src/lib/draftForm'
  );
  const el = (tagName: string, attrs: Record<string, string> = {}) => ({
    tagName,
    getAttribute: (n: string) => (n in attrs ? attrs[n] : null),
  });
  t.deepEqual(
    [
      canFocus(el('SPAN')),
      canFocus(el('span', { 'data-field': 'items[1].unit' })),
      canFocus(el('DIV')),
      canFocus(el('A')),
    ],
    [false, false, false, false],
    'a span, a plain div, a link without href: no'
  );
  t.deepEqual(
    [
      canFocus(el('INPUT')),
      canFocus(el('select')),
      canFocus(el('TEXTAREA')),
      canFocus(el('BUTTON')),
      canFocus(el('A', { href: '#x' })),
      canFocus(el('DIV', { tabindex: '-1' })),
      canFocus(el('SPAN', { tabindex: '0' })),
    ],
    [true, true, true, true, true, true, true],
    'controls, a link, anything with a tabindex: yes'
  );
  // the page as verifier-2 saw it live, for items[1].unit
  const page: Record<string, ReturnType<typeof el>> = {
    '[data-field="items[1].unit"]': el('SPAN', {
      'data-field': 'items[1].unit',
    }),
    '[data-field="items[1]"]': el('DIV', { tabindex: '-1' }),
    '[data-test="draft-issues"]': el('DIV', { tabindex: '-1' }),
  };
  const find = (s: string) => page[s] ?? null;
  t.equal(
    firstFound(focusSelectors('items[1].unit'), find, canFocus),
    page['[data-field="items[1]"]'],
    'items[1].unit: past the span, to the line'
  );
  t.equal(
    firstFound(focusSelectors('form'), find, canFocus),
    page['[data-test="draft-issues"]'],
    'form (the core-added line alone): the top list'
  );
  t.equal(
    firstFound(focusSelectors('items[7]'), find, canFocus),
    page['[data-test="draft-issues"]'],
    'a place not on the page: the top list'
  );
  t.equal(
    firstFound(focusSelectors('items[1].unit'), find),
    page['[data-field="items[1].unit"]'],
    'without canFocus it would stop at the span (what r175 did)'
  );
  t.end();
});

test('ui r177 2: the top list takes focus (tabindex -1) on New sales invoice and the journal entry', async (t) => {
  const page = await invoicePage('sales', true, 'en');
  await settle();
  await fillInvoiceLine(page, 0, 'Gift (sample)');
  refuseWith = new ApiError(400, 'VALIDATION_ERROR', 'server words', {
    issues: [
      {
        field: 'items[3]',
        message: 'a product-discount rule added a free item (agent)',
        code: 'PRICING_RULE_FREE_ITEMS',
        params: { lineNumber: 4, rule: null, item: 'Gift bag (sample)' },
      },
    ],
  });
  try {
    await submitInvoice(page);
    t.deepEqual(
      page.byTest('draft-issues').map((n: Any) => String(n.props.tabindex)),
      ['-1'],
      'invoice: the top list can take focus'
    );
  } finally {
    refuseWith = null;
    page.unmount();
  }
  const je = await mountPage(path.join(pages, 'NewJournalEntry.vue'), {
    route: '/new/journal-entry',
    mocks: mocks('en'),
  });
  const lines = je.byTest('je-line');
  const pick = (i: number, k: string) =>
    allNodes(lines[i]).find((n) => n.props['data-test'] === k);
  await setValue(pick(0, 'je-account'), 'Checking');
  await setValue(pick(1, 'je-account'), 'Foundation grants');
  await setValue(pick(0, 'je-debit'), '750.00');
  await setValue(pick(1, 'je-credit'), '750.00');
  refuseWith = new ApiError(400, 'VALIDATION_ERROR', 'server words', {
    issues: [{ field: '', message: 'a refusal of the whole entry (agent)' }],
  });
  try {
    const jeForm = allNodes(je.root).find((n) => n.tag === 'form')!;
    await (jeForm.props.onSubmit as (e: unknown) => Promise<void>)({
      preventDefault() {},
    });
    await settle();
    t.deepEqual(
      je.byTest('draft-issues').map((n: Any) => String(n.props.tabindex)),
      ['-1'],
      'journal entry: the top list can take focus'
    );
  } finally {
    refuseWith = null;
    je.unmount();
  }
  t.end();
});

/* ui r175 (Product/UX r174 S3s, verifier-2 r148 S3s + S4) */
test('ui r175 1: focus goes to the field’s control, then the place, then its line', async (t) => {
  const { focusSelectors, firstFound } = await import('../src/lib/draftForm');
  const F = '[data-field="items[1].donorRestriction"]';
  t.deepEqual(
    focusSelectors('items[1].donorRestriction'),
    [
      `${F} input, ${F} select, ${F} textarea`,
      F,
      '[data-field="items[1]"]',
      '[data-test="draft-issues"]',
    ],
    'the control first, the wrapper after, then the line, then the top list (ui r177)'
  );
  t.deepEqual(
    focusSelectors('items[0]'),
    [
      '[data-field="items[0]"] input, [data-field="items[0]"] select, [data-field="items[0]"] textarea',
      '[data-field="items[0]"]',
      '[data-test="draft-issues"]',
    ],
    'a whole-line issue: its own place, no repeat'
  );
  t.deepEqual(focusSelectors('party').length, 3, 'not a line: three');
  const found: string[] = [];
  t.equal(
    firstFound(['a', 'b', 'c'], (x) => (found.push(x), x === 'b' ? 'B' : null)),
    'B'
  );
  t.deepEqual(found, ['a', 'b'], 'stops at the first found');
  t.end();
});

test('ui r175 2: a line’s refusal with no field of its own is said under that line; a restriction refusal on line 2 at line 2’s picker, described by its sentence', async (t) => {
  const m = words('en');
  const twoLines = async () => {
    const page = await invoicePage('sales');
    await settle();
    await page.click('inv-add');
    await fillInvoiceLine(page, 0, 'Gift (sample)');
    await fillInvoiceLine(page, 1, 'Raffle ticket (sample)');
    await setValue(page.byTest('line-pick-restriction')[1], PLEDGE);
    return page;
  };
  const under = (page: Any, i: number) =>
    allNodes(page.byTest('inv-line')[i])
      .filter((n: Any) => n.props['data-test'] === 'inv-line-issues')
      .map((n: Any) => textOf(n).trim());
  const cases: [Record<string, unknown>, string, [string[], string[]]][] = [
    [
      {
        issues: [
          {
            field: 'items[0]',
            message: 'pricing rule PRLE-1001 needs discounts on (sample)',
          },
        ],
      },
      'a whole-line refusal',
      [['pricing rule PRLE-1001 needs discounts on (sample)'], []],
    ],
    [
      {
        issues: [
          {
            field: 'items[1].itemDiscountPercent',
            message: 'a field the form lacks (sample)',
          },
        ],
      },
      'a field the form doesn’t show, on line 2',
      [[], ['a field the form lacks (sample)']],
    ],
  ];
  for (const [details, what, want] of cases) {
    const page = await twoLines();
    refuseWith = new ApiError(400, 'VALIDATION_ERROR', 'server words', details);
    try {
      await submitInvoice(page);
      t.deepEqual([under(page, 0), under(page, 1)], want, what);
    } finally {
      refuseWith = null;
      page.unmount();
    }
  }
  const page = await twoLines();
  refuseWith = new ApiError(400, 'VALIDATION_ERROR', 'server words', {
    reason: 'RESTRICTION_DISABLED',
    field: 'items[1].donorRestriction',
    restriction: PLEDGE,
  });
  try {
    await submitInvoice(page);
    const at = (i: number) =>
      page.where('data-field', `items[${i}].donorRestriction`)[0];
    const words3 = fill(m['restrictions.refusal.RESTRICTION_DISABLED'], {
      restriction: PLEDGE,
    });
    const sel = page.byTest('line-pick-restriction')[1];
    const err = allNodes(at(1)).find(
      (n) => n.props['data-test'] === 'field-error'
    );
    t.deepEqual(
      [
        textOf(at(0)).includes(words3),
        textOf(at(1)).includes(words3),
        sel.props['aria-describedby'],
        err?.props.id,
        page.byTest('line-pick-restriction')[0].props['aria-describedby'] ??
          null,
      ],
      [false, true, 'inv-1-dr-error', 'inv-1-dr-error', null],
      'verifier-2 r148 S4: at line 2’s picker, not line 1’s; its select described by the sentence'
    );
  } finally {
    refuseWith = null;
    page.unmount();
  }
  t.end();
});

/* ui r176 (agent r222; Product/UX words-r222, words-r176) */
test('ui r176 1: a line refusal’s code in the owner’s words; a fact missing, or a code without words, keeps the agent’s message', async (t) => {
  const { lineRefusalWords, serverIssues, withLineWords } = await import(
    '../src/lib/draftForm'
  );
  const W = (code: string, facts: Record<string, unknown>) =>
    lineRefusalWords({ code, facts });
  t.deepEqual(
    [
      W('PRICING_RULE_DISCOUNTS_OFF', {
        lineNumber: 1,
        rule: 'PRLE-1001',
        kind: 'percentage',
      }),
      W('PRICING_RULE_COUPON_ONLY', { rule: 'PRLE-1002' }),
      W('PRICING_RULE_FREE_ITEMS', { rule: 'PRLE-1003', item: 'Gift' }),
      W('PRICING_RULE_FREE_ITEMS', { rule: null, item: 'Gift bag (sample)' }),
      W('PRICING_RULE_OTHER_UNIT', {
        rule: 'PRLE-1004',
        unit: 'Bag',
        stockUnit: 'kg',
      }),
    ],
    [
      { key: 'draft.lineRefusal.discountsOff', params: { rule: 'PRLE-1001' } },
      { key: 'draft.lineRefusal.couponOnly', params: { rule: 'PRLE-1002' } },
      { key: 'draft.lineRefusal.freeItems', params: { rule: 'PRLE-1003' } },
      {
        key: 'draft.lineRefusal.freeItemAdded',
        params: { item: 'Gift bag (sample)' },
      },
      {
        key: 'draft.lineRefusal.otherUnit',
        params: { rule: 'PRLE-1004', unit: 'Bag', stockUnit: 'kg' },
      },
    ],
    'each code to its words and the facts they name'
  );
  t.deepEqual(
    [
      W('PRICING_RULE_DISCOUNTS_OFF', {}),
      W('PRICING_RULE_OTHER_UNIT', { rule: 'PRLE-1004', unit: 'Bag' }),
      W('PRICING_RULE_FREE_ITEMS', { rule: null }),
      W('PRICING_RULE_COUPON_NOT_KEPT', {
        rule: 'PRLE-1002',
        coupon: 'SPRING10',
      }),
      W('STOCK_LINE_ONE_LOCATION', { lineNumber: 2 }),
      lineRefusalWords({}),
    ],
    [null, null, null, null, null, null],
    'a fact missing, a code the owner can’t meet here, or none: null (the agent’s message stands)'
  );
  const issues = serverIssues(
    {
      issues: [
        {
          field: 'items[0]',
          message: 'agent words 1',
          code: 'PRICING_RULE_FREE_ITEMS',
          params: { lineNumber: 1, rule: 'PRLE-1003' },
        },
        {
          field: 'items[2]',
          message: 'agent words 2',
          code: 'PRICING_RULE_FREE_ITEMS',
          params: { lineNumber: 3, rule: null, item: 'Gift bag (sample)' },
        },
      ],
    },
    [0, 2],
    'items'
  );
  t.deepEqual(
    issues.map((i) => [i.field, i.code, i.facts?.rule ?? null]),
    [
      ['items[0]', 'PRICING_RULE_FREE_ITEMS', 'PRLE-1003'],
      ['form', 'PRICING_RULE_FREE_ITEMS', null],
    ],
    'serverIssues keeps the code and facts; a line past what was sent goes to the top (form)'
  );
  t.deepEqual(
    withLineWords(issues).map((i) => [i.field, i.key]),
    [['items[0]', 'draft.lineRefusal.freeItems']],
    'the core-added line skipped when a line already says FREE_ITEMS with its rule'
  );
  t.deepEqual(
    withLineWords(issues.slice(1)).map((i) => [i.field, i.key]),
    [['form', 'draft.lineRefusal.freeItemAdded']],
    'alone, it’s said at the top'
  );
  t.end();
});

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r176 2 (${lang}): New sales invoice says a line’s refusal by its code under the line, the core-added free line at the top; a code without words keeps the agent’s message`, async (t) => {
    const m = words(lang);
    const run = async (issues: Any[]) => {
      const page = await invoicePage('sales', true, lang);
      await settle();
      await page.click('inv-add');
      await fillInvoiceLine(page, 0, 'Gift (sample)');
      await fillInvoiceLine(page, 1, 'Raffle ticket (sample)');
      refuseWith = new ApiError(400, 'VALIDATION_ERROR', 'server words', {
        issues,
      });
      try {
        await submitInvoice(page);
        const under = (i: number) =>
          allNodes(page.byTest('inv-line')[i])
            .filter((n: Any) => n.props['data-test'] === 'inv-line-issues')
            .map((n: Any) => textOf(n).trim());
        return [
          under(0),
          under(1),
          page.byTest('draft-issues').map((n) => textOf(n).trim()),
        ];
      } finally {
        refuseWith = null;
        page.unmount();
      }
    };
    t.deepEqual(
      await run([
        {
          field: 'items[1]',
          message: 'pricing rule PRLE-1001 takes a percentage discount (agent)',
          code: 'PRICING_RULE_DISCOUNTS_OFF',
          params: {
            lineNumber: 2,
            item: 'Raffle ticket (sample)',
            rule: 'PRLE-1001',
            kind: 'percentage',
          },
        },
      ]),
      [
        [],
        [fill(m['draft.lineRefusal.discountsOff'], { rule: 'PRLE-1001' })],
        [],
      ],
      'discounts off: under line 2, in the page’s words'
    );
    t.deepEqual(
      await run([
        {
          field: 'items[1].unit',
          message: 'unit (agent)',
          code: 'PRICING_RULE_OTHER_UNIT',
          params: {
            lineNumber: 2,
            rule: 'PRLE-1004',
            unit: 'Bag',
            stockUnit: 'kg',
          },
        },
      ]),
      [
        [],
        [
          fill(m['draft.lineRefusal.otherUnit'], {
            rule: 'PRLE-1004',
            unit: 'Bag',
            stockUnit: 'kg',
          }),
        ],
        [],
      ],
      'another unit (items[N].unit): under its line'
    );
    t.deepEqual(
      await run([
        {
          field: 'items[2]',
          message: 'a product-discount rule added a free item (agent)',
          code: 'PRICING_RULE_FREE_ITEMS',
          params: { lineNumber: 3, rule: null, item: 'Gift bag (sample)' },
        },
      ]),
      [
        [],
        [],
        [
          fill(m['draft.lineRefusal.freeItemAdded'], {
            item: 'Gift bag (sample)',
          }),
        ],
      ],
      'the line the core added: at the top'
    );
    t.deepEqual(
      await run([
        {
          field: 'items[0]',
          message: 'coupon SPRING10 was not kept (agent)',
          code: 'PRICING_RULE_COUPON_NOT_KEPT',
          params: { lineNumber: 1, rule: 'PRLE-1002', coupon: 'SPRING10' },
        },
      ]),
      [['coupon SPRING10 was not kept (agent)'], [], []],
      'a code without words: the agent’s message, as before'
    );
    t.end();
  });
}

test('ui r176 3 (Product/UX words-r176 edit 1): vi names the pricing page’s “Chính sách giá”, the r174 sentence too', (t) => {
  const vi = words('vi');
  t.ok(vi['restrictions.invoice.discounted'].startsWith('Một chính sách giá'));
  t.notOk(
    Object.entries(vi).some(
      ([k, v]) =>
        (k.startsWith('draft.lineRefusal.') ||
          k === 'restrictions.invoice.discounted') &&
        /quy tắc giá/i.test(v)
    ),
    'no “quy tắc giá” left in these'
  );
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
      path.join(__dirname, '../src/components/SectionPage.vue'),
      // G3 S6: Reports' links are on its own page.
      { route: '/reports', props: { section: 'nav.reports' } }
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

/* ---- ui r172 (core2 r169; Product/UX words-core2-r169, words-r172) ---- */
const submit = async (page: Any) => {
  await (
    page.one('restriction-form')!.props.onSubmit as (
      e: unknown
    ) => Promise<void>
  )({ preventDefault() {} });
  for (let i = 0; i < 4; i++) await settle();
};
const check = async (n: TestNode | undefined, on: boolean) => {
  (n!.props.onChange as (e: unknown) => void)({ target: { checked: on } });
  await settle();
};
const flat = (x: string) => x.replace(/\s+/g, ' ').trim();

test('ui r171 (core2 r169d): a retired restriction with money left still shows Release; the Retired hint says so', async (t) => {
  retireFirst = true;
  const m = words('en');
  const page = await mountPage(path.join(pages, 'DonorRestrictions.vue'), {
    route: '/restrictions',
    mocks: mocks('en'),
  });
  try {
    const card = page.byTest('restriction')[0];
    t.equal(
      card?.props['data-restriction'],
      GRANT,
      'the retired one is listed'
    );
    t.equal(
      allNodes(card).filter(
        (n) => n.props['data-test'] === 'restriction-release'
      ).length,
      1,
      'Release on its card'
    );
    t.equal(
      m['restrictions.form.retiredHint'],
      'No new gift can name it. What’s left can still be released or returned, and its figures stay.',
      'Product/UX’s hint'
    );
  } finally {
    retireFirst = false;
    page.unmount();
  }
  t.end();
});

test('ui r172 1: the form’s helpers: a new one says everything, a change only what differs; the saved line; refusals at their field', (t) => {
  const pledge = restrictions().restrictions[1];
  const v = restrictionFormValues(null);
  t.deepEqual(
    [
      restrictionFormIssue(v, true)?.field,
      restrictionFormIssue({ ...v, name: 'X' }, true)?.field,
    ],
    ['name', 'purpose'],
    'a new one needs a name, then a purpose'
  );
  t.deepEqual(
    restrictionFormIssue({ ...v, name: 'X', purpose: 'Y', kind: 'Time' }, true),
    { field: 'availableFrom', key: 'restrictions.form.refusal.needDay' },
    'a time one needs its day (the server’s refusal, said first)'
  );
  t.deepEqual(
    restrictionFormBody({
      ...v,
      name: ' Roof fund ',
      purpose: ' New roof ',
      kind: 'Time',
      availableFrom: '2027-01-01',
      donor: ' ',
      longLivedAssets: true,
    }),
    {
      action: 'create',
      name: 'Roof fund',
      purpose: 'New roof',
      kind: 'Time',
      availableFrom: '2027-01-01',
      longLivedAssets: true,
    },
    'new: trimmed, no empty donor'
  );
  const same = restrictionFormValues(pledge as Any);
  t.deepEqual(
    restrictionFormBody(same, pledge as Any),
    { action: 'update', name: PLEDGE },
    'unchanged: only the name'
  );
  t.deepEqual(
    restrictionFormBody(
      {
        ...same,
        disabled: true,
        availableFrom: '2026-12-15',
        donor: 'Riverside Arts Foundation',
      },
      pledge as Any
    ),
    {
      action: 'update',
      name: PLEDGE,
      availableFrom: '2026-12-15',
      donor: 'Riverside Arts Foundation',
      disabled: true,
    },
    'a change: only what differs'
  );
  t.deepEqual(
    [
      restrictionSavedKey({ action: 'create' }),
      restrictionSavedKey({ action: 'update', disabled: true, purpose: 'x' }),
      restrictionSavedKey({ action: 'update', disabled: false }),
      restrictionSavedKey({ action: 'update', purpose: 'x' }),
    ],
    [
      'restrictions.form.saved.added',
      'restrictions.form.saved.retired',
      'restrictions.form.saved.back',
      'restrictions.form.saved.changed',
    ],
    'added, retired, brought back, changed'
  );
  const typed = {
    ...v,
    name: "next YEAR's festival",
    donor: 'Nobody (sample)',
  };
  t.deepEqual(
    [
      restrictionFormRefusal(
        {
          code: 'CONFLICT',
          message: `name: donor restriction "${GRANT}" already exists (names are compared without regard to letter case); change it with update_donor_restriction, or choose another name`,
          details: { field: 'name' },
        },
        typed
      ),
      restrictionFormRefusal(
        { code: 'VALIDATION_ERROR', details: { field: 'availableFrom' } },
        typed
      ),
      restrictionFormRefusal(
        { code: 'NOT_FOUND', details: { field: 'donor' } },
        typed
      ),
      restrictionFormRefusal(
        { code: 'VALIDATION_ERROR', details: { reason: 'PACK_REQUIRED' } },
        typed
      ),
    ],
    [
      {
        field: 'name',
        key: 'restrictions.form.refusal.taken',
        params: { name: GRANT },
      },
      {
        field: 'availableFrom',
        key: 'restrictions.form.refusal.needDay',
        params: {},
      },
      {
        field: 'donor',
        key: 'restrictions.form.refusal.noDonor',
        params: { name: 'Nobody (sample)' },
      },
      null,
    ],
    'the name as kept (letter case and all); the day; the donor; anything else above the form'
  );
  t.end();
});

test('ui r172 2: the owner adds a restriction: checked first, then sent with who and why, said saved, and listed (All)', async (t) => {
  calls.length = 0;
  refuseForm = null;
  const m = words('en');
  const page = await mountPage(path.join(pages, 'DonorRestrictions.vue'), {
    route: '/restrictions',
    mocks: mocks('en'),
  });
  t.deepEqual(
    [
      page.byTest('restriction-add').length,
      page.byTest('restriction-edit').length,
    ],
    [1, 2],
    'the owner: Add, and Change on each card'
  );
  await page.click('restriction-add');
  t.ok(page.one('restriction-form'), 'the form opens');
  t.equal(
    page.text('restriction-form').includes(m['restrictions.form.titleNew']),
    true,
    'New donor restriction'
  );
  await submit(page);
  t.ok(
    textOf(page.where('data-field', 'name')[0]).includes(
      m['restrictions.form.needName']
    ),
    'the name asked for at its field'
  );
  t.ok(
    textOf(page.where('data-field', 'purpose')[0]).includes(
      m['restrictions.form.needPurpose']
    ),
    'ui r171 (Product/UX r172 S4): an empty Save asks for the purpose too, at once'
  );
  t.deepEqual(
    restrictionFormIssues(
      { ...restrictionFormValues(null), kind: 'Time' },
      true
    ).map((i) => i.field),
    ['name', 'purpose', 'availableFrom'],
    'ui r171: every missing field, in the form’s order'
  );
  await setValue(page.one('restriction-form-name'), 'Roof fund (sample)');
  await setValue(
    page.one('restriction-form-purpose'),
    'A new roof for the hall'
  );
  await (page.where('data-kind', 'Time')[0].props.onChange as () => void)();
  await settle();
  await submit(page);
  t.ok(
    textOf(page.where('data-field', 'availableFrom')[0]).includes(
      m['restrictions.form.refusal.needDay']
    ),
    'a time one: the day asked for at its field'
  );
  t.notOk(
    calls.some((c) => c.what === 'restriction'),
    'nothing sent yet'
  );
  await setValue(page.one('restriction-form-available-from'), '2027-01-01');
  await check(page.one('restriction-form-long-lived'), true);
  await submit(page);
  const sent = calls.find((c) => c.what === 'restriction')?.args;
  t.deepEqual(
    sent,
    {
      action: 'create',
      name: 'Roof fund (sample)',
      purpose: 'A new roof for the hall',
      kind: 'Time',
      availableFrom: '2027-01-01',
      longLivedAssets: true,
      approverId: 'Sample treasurer',
      approverKind: 'human',
      reason: m['restrictions.form.reason'],
    },
    'POST /api/approvals/donor-restrictions: the owner’s name and the page’s reason'
  );
  t.equal(
    flat(page.text('restriction-form-saved')),
    fill(m['restrictions.form.saved.added'], { name: 'Roof fund (sample)' }),
    'said added'
  );
  t.equal(
    page.route().query.status,
    undefined,
    'the filter stays (core2 r169c: Open is not fully released, so a new one is listed)'
  );
  t.ok(
    calls.filter((c) => c.what === 'view:donor-restrictions').length >= 2,
    'and the list is read again'
  );
  t.notOk(page.byTest('restriction-form').length, 'the form closes');
  page.unmount();
  const { session: ses } = await import('../src/lib/session');
  for (const who of [{ credential: 'APPR-0001' }, { role: 'viewer' }]) {
    Object.assign(ses, who);
    const other = await mountPage(path.join(pages, 'DonorRestrictions.vue'), {
      route: '/restrictions',
      mocks: { ...mocks('en'), ...{} },
    });
    Object.assign(ses, who);
    await settle();
    t.deepEqual(
      [
        other.byTest('restriction-add').length,
        other.byTest('restriction-edit').length,
      ],
      [0, 0],
      `${JSON.stringify(who)}: no Add, no Change (owner only)`
    );
    other.unmount();
    Object.assign(ses, { credential: undefined, role: 'approver' });
  }
  t.end();
});

for (const lang of ['vi', 'pl'] as Lang[]) {
  test(`ui r172 3 (${lang}): the server’s refusals at their field in the page’s words; its own text the title`, async (t) => {
    const m = words(lang);
    const server = `name: donor restriction "${GRANT}" already exists (names are compared without regard to letter case); change it with update_donor_restriction, or choose another name`;
    const cases: [ApiError, string, string][] = [
      [
        new ApiError(409, 'CONFLICT', server, { field: 'name' }),
        'name',
        fill(m['restrictions.form.refusal.taken'], { name: GRANT }),
      ],
      [
        new ApiError(
          404,
          'NOT_FOUND',
          'donor: "Nobody (sample)" doesn\'t exist',
          { field: 'donor' }
        ),
        'donor',
        fill(m['restrictions.form.refusal.noDonor'], {
          name: 'Nobody (sample)',
        }),
      ],
    ];
    for (const [err, field, text] of cases) {
      refuseForm = err;
      const page = await mountPage(path.join(pages, 'DonorRestrictions.vue'), {
        route: '/restrictions',
        mocks: mocks(lang),
      });
      await page.click('restriction-add');
      await setValue(page.one('restriction-form-name'), "next YEAR's festival");
      await setValue(page.one('restriction-form-purpose'), 'Stage (sample)');
      await setValue(page.one('restriction-form-donor'), 'Nobody (sample)');
      await submit(page);
      const at = page.where('data-field', field)[0];
      const fe = allNodes(at).find(
        (n) => n.props['data-test'] === 'field-error'
      );
      t.deepEqual(
        [flat(textOf(fe!)), fe?.props.title],
        [text, err.message],
        `${err.code} at ${field}`
      );
      t.notOk(
        page.byTest('restriction-form-saved').length,
        'nothing said saved'
      );
      page.unmount();
    }
    refuseForm = null;
    t.end();
  });
}

test('ui r172 4: a change keeps name and kind, sends only what differs; retired is said so; nothing changed, nothing said', async (t) => {
  calls.length = 0;
  refuseForm = null;
  const m = words('pl');
  const page = await mountPage(path.join(pages, 'DonorRestrictions.vue'), {
    route: '/restrictions',
    mocks: mocks('pl'),
  });
  await page.clickWhere('data-edit', PLEDGE);
  const form = page.one('restriction-form')!;
  t.deepEqual(
    [
      flat(textOf(allNodes(form).find((n) => n.tag === 'h3')!)),
      page.byTest('restriction-form-name').length,
      page.byTest('restriction-form-kind').length,
      page.byTest('restriction-form-available-from').length,
      page.byTest('restriction-edit').length,
    ],
    [fill(m['restrictions.form.titleEdit'], { name: PLEDGE }), 0, 0, 1, 1],
    'Zmień „…”: no name, no kind (they stay), its day; its own Change hidden'
  );
  await check(page.one('restriction-form-retired'), true);
  await submit(page);
  t.deepEqual(
    calls.find((c) => c.what === 'restriction')?.args,
    {
      action: 'update',
      name: PLEDGE,
      disabled: true,
      approverId: 'Sample treasurer',
      approverKind: 'human',
      reason: m['restrictions.form.reason'],
    },
    'only disabled'
  );
  t.equal(
    flat(page.text('restriction-form-saved')),
    fill(m['restrictions.form.saved.retired'], { name: PLEDGE }),
    'Wycofano …'
  );
  t.equal(page.route().query.status, undefined, 'the list stays as it was');
  page.unmount();
  t.end();
});

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r172 5 (${lang}): a release’s page says what it does; one other waiting, several, and more than is left after`, async (t) => {
    const m = words(lang);
    mocks(lang);
    const base = {
      restriction: GRANT,
      amount: '1000.00',
      date: '2026-08-31',
      leftNow: '3000.00',
      leftAfter: '2000.00',
    };
    const shown = async (otherPending: Any) => {
      const c = await mountPage(
        path.resolve(__dirname, '../src/components/RestrictionReleaseCard.vue'),
        {
          route: '/',
          props: { release: { ...base, otherPending }, currency: 'USD' },
          mocks: {},
        }
      );
      const out = [
        flat(c.text('release-card-facts')),
        c.byTest('release-card-others').length
          ? flat(c.text('release-card-others'))
          : null,
        c.byTest('release-card-more').length,
      ];
      c.unmount();
      return out;
    };
    const { day } = await import('../src/lib/format');
    const facts = fill(m['restrictions.releaseCard.facts'], {
      amount: amt('1000.00', 'USD'),
      restriction: GRANT,
      date: day('2026-08-31'),
      leftNow: amt('3000.00', 'USD'),
      leftAfter: amt('2000.00', 'USD'),
    });
    const { translateCount } = await import('../src/lib/i18n');
    t.deepEqual(
      [
        await shown({ count: 0, amount: '0.00', moreThanLeftAfter: false }),
        await shown({ count: 1, amount: '500.00', moreThanLeftAfter: false }),
        await shown({ count: 2, amount: '2500.00', moreThanLeftAfter: true }),
      ],
      [
        [flat(facts), null, 0],
        [
          flat(facts),
          flat(
            fill(m['restrictions.releaseCard.another'], {
              amount: amt('500.00', 'USD'),
            })
          ),
          0,
        ],
        [
          flat(facts),
          flat(
            `${translateCount(lang, 'restrictions.releaseCard.others', 2, {
              amount: amt('2500.00', 'USD'),
            })} ${m['restrictions.releaseCard.more']}`
          ),
          1,
        ],
      ],
      'alone; another; two, more than is left after'
    );
    t.end();
  });
}

test('#90: restore the shared session', (t) => {
  if (sharedSession && savedSession)
    Object.assign(sharedSession.session, savedSession);
  if (addedNavigator)
    delete (globalThis as unknown as { navigator?: unknown }).navigator;
  t.end();
});
