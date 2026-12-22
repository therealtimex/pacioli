/**
 * Issue 265: Month end names an approved income distribution that can't be
 * posted: why, what ends it, and that the period isn't ready until then.
 * Under its own approval (or batch), in each language; nothing is said of
 * an approval whose distribution would post. Made-up figures.
 */
import path from 'path';
import test from 'tape';
import * as focusHeading from '../src/lib/focusHeading';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

const PAGE = path.resolve(__dirname, '../src/pages/MonthEnd.vue');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

const approval = (id: string, name: string) => ({
  id,
  action: 'submit',
  status: 'approved',
  schemaName: 'JournalEntry',
  name,
  date: '2027-01-15',
});
const CHECK = {
  fromDate: '2027-01-01',
  toDate: '2027-01-31',
  currency: 'VND',
  ready: false,
  drafts: { count: 0, documents: [] },
  openApprovals: {
    count: 3,
    approvals: [approval('APR-0002', 'JV-1001'), approval('APR-0003', 'JV-7')],
    batches: [
      {
        id: 'APB-0001',
        status: 'approved',
        openItems: 1,
        inPeriod: 1,
        documents: [
          { schemaName: 'JournalEntry', name: 'JV-1003', date: '2027-01-15' },
        ],
      },
    ],
  },
  distributionsNotPosting: [
    {
      approvalId: 'APR-0002',
      name: 'JV-1001',
      date: '2027-01-15',
      stale: {
        kind: 'posted',
        why: 'synthetic',
        fiscalYear: '2026',
        fact: { what: 'posted', entries: ['JV-1002'] },
      },
    },
    {
      approvalId: 'APB-0001',
      name: 'JV-1003',
      date: '2027-01-15',
      stale: {
        kind: 'changed',
        why: 'synthetic',
        fiscalYear: '2026',
        fact: { what: 'membership', parties: ['Thành viên A (synthetic)'] },
        replacedBy: { entry: 'JV-1004', approvalId: null },
      },
    },
  ],
  unreconciledBankLines: { count: 0, lines: [] },
  trialBalance: { balanced: true, totals: {} },
  lock: { lockDate: '2026-12-31', lastChange: null, periodLocked: false },
  yearEnd: null,
};

test('Month end names an approved distribution that can’t post, and only that', async (t) => {
  forgetCompiled();
  if (typeof navigator === 'undefined')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en' },
    });
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { session } =
    require('../src/lib/session') as typeof import('../src/lib/session');
  const saved = { ...session };
  try {
    for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
      Object.assign(session, {
        role: 'approver',
        credential: 'owner',
        name: 'Owner A (sample)',
        lang,
        companyView: null,
      });
      const page = await mountPage(PAGE, {
        route: '/month-end?from=2027-01-01&to=2027-01-31',
        mocks: {
          'lib/focusHeading': { ...focusHeading },
          'lib/build': { checkBuild: async () => undefined },
          'lib/useApi': {
            api: {
              periodLock: async () => ({
                periodLock: {
                  lockDate: '2026-12-31',
                  lastChange: null,
                  history: [],
                },
              }),
              view: async () => ({ periodClose: CHECK }),
            },
            token: () => 'synthetic-token',
            handleError: (e: unknown) => (e as Error).message,
          },
        },
      });
      try {
        await settle(8);
        const w = (key: string, p: Record<string, string> = {}) =>
          translate(lang, key, p);
        t.deepEqual(
          page.byTest('check-distribution-stays').map(flat),
          [
            `JV-1001: ${w('dist.approval.stalePostedApproved', {
              year: '2026',
              entries: 'JV-1002',
            })} ${w('dist.approval.wayOutApprovedDiscard')} ${w(
              'dist.monthEndStays'
            )}`,
            `JV-1003: ${w('dist.approval.staleSplitApproved', {
              fact: w('dist.fact.membership', {
                parties: 'Thành viên A (synthetic)',
              }),
            })} ${w('dist.approval.wayOutApprovedReplaced', {
              entry: 'JV-1004',
            })} ${w('dist.monthEndStays')}`,
          ],
          `${lang}: why it stays and the whole way out; JV-7 says nothing`
        );
      } finally {
        page.unmount();
      }
    }
  } finally {
    Object.assign(session, saved);
  }
  t.end();
});
