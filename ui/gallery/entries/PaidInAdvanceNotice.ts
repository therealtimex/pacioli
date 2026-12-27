import { h } from 'vue';
import PaidInAdvanceNotice from '../../src/components/PaidInAdvanceNotice.vue';
import type {
  AllocationMonth,
  DeferredLines,
  PrepaidLines,
} from '../../src/lib/view';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** Issue 319: agent-tools/prepaidLine.ts, allocationMonth.ts. Made up. */
const ACCOUNT = '242 - Chi phí trả trước';
const LINE: PrepaidLines = {
  account: ACCOUNT,
  lines: [1],
  amount: '12000000.00',
  currency: 'VND',
  words: {
    en: `This goes to ${ACCOUNT}. It isn't a cost until its months are posted, and each month needs its own approval.`,
    vi: `Khoản này được ghi vào ${ACCOUNT}. Khoản này chỉ thành chi phí khi từng tháng được ghi sổ, và mỗi tháng cần một phê duyệt riêng.`,
    pl: `Ta kwota trafia na konto ${ACCOUNT}. Kosztem staje się dopiero po zaksięgowaniu kolejnych miesięcy, a każdy miesiąc wymaga osobnego zatwierdzenia.`,
  },
};
const same = (text: string) => ({ en: text, vi: text, pl: text });
const MONTH: AllocationMonth = {
  schedule: 'CPTT-2026-01',
  amount: '1000000.00',
  source: { schemaName: 'PurchaseInvoice', name: 'PINV-1001' },
  words: same(
    `This entry posts 1,000,000 to 6422 - Chi phí quản lý doanh nghiệp for month 1 of 12; the schedule's total is 12,000,000. It spreads PINV-1001, which put 12,000,000 on ${ACCOUNT}.`
  ),
  sourceApproval: {
    approverId: 'Demo Owner',
    decidedAt: '2026-01-06T03:00:00.000Z',
    requestReason:
      'Office insurance for 12 months from January 2026, as the contract says; cost account 6422.',
    draftedBy: null,
  },
};

/** January, with the last three months of the year before. */
const FOUR: AllocationMonth = {
  ...MONTH,
  amount: '4000000.00',
  words: same(
    `This entry posts 4,000,000 to 6422 - Chi phí quản lý doanh nghiệp for months 1 to 4 of 12 (2025-10 – 2026-01); the schedule's total is 12,000,000. It spreads PINV-1001, which put 12,000,000 on ${ACCOUNT}.`
  ),
};

const AHEAD = '3387 - Doanh thu chưa thực hiện';
const INCOME: DeferredLines = {
  account: AHEAD,
  lines: [1],
  amount: '12000000.00',
  currency: 'VND',
  words: same(
    `This goes to ${AHEAD}. It isn't income until its months are posted, and each month needs its own approval.`
  ),
};

export default defineEntry({
  id: 'paid-in-advance-notice',
  title: 'Paid in advance',
  group: 'Document',
  source: 'PaidInAdvanceNotice.vue',
  about:
    'Costs paid in advance (issue 319): on a bill’s approval, that a line isn’t a cost yet; on a month’s entry, which month it is, what it spreads and who approved the bill. It never stops an approval.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A bill',
      render: () => h(PaidInAdvanceNotice, { lines: [LINE] }),
    },
    {
      id: 'income',
      kind: 'other',
      label: 'An invoice',
      render: () => h(PaidInAdvanceNotice, { income: [INCOME] }),
    },
    {
      id: 'unpaid',
      kind: 'other',
      label: 'An invoice the customer hasn’t paid',
      render: () =>
        h(PaidInAdvanceNotice, {
          income: [
            {
              ...INCOME,
              unpaid: {
                amount: '12000000.00',
                words: same(
                  `12,000,000 of this goes to ${AHEAD}, but the customer hasn't paid for it yet. In Vietnam this account is only for money received. Profit isn't affected, but what customers owe and this account would both be too high by it. Ask your accountant before you approve.`
                ),
              },
            },
          ],
        }),
    },
    {
      id: 'month',
      kind: 'other',
      label: 'A month',
      render: () => h(PaidInAdvanceNotice, { months: [MONTH] }),
    },
    {
      id: 'returned',
      kind: 'other',
      label: 'A return, its months booked already',
      render: () =>
        h(PaidInAdvanceNotice, {
          returned: [
            {
              schedule: 'DTCTH-A',
              source: { schemaName: 'SalesInvoice', name: 'SINV-1001' },
              words: same(
                'Once this return posts, nothing is left for DTCTH-A to spread, but 1,000,000 is already booked. After that, “Prepaid and deferred” says what is still to correct, if anything.'
              ),
            },
          ],
        }),
    },
    {
      id: 'stillSpread',
      kind: 'other',
      label: 'A return, a linked entry still spread',
      render: () =>
        h(PaidInAdvanceNotice, {
          returned: [
            {
              schedule: 'DTCTH-B',
              source: { schemaName: 'SalesInvoice', name: 'SINV-1001' },
              entry: 'JV-1001',
              words: same(
                "Journal entry JV-1001 moved income of SINV-1001 to 3387, and schedule DTCTH-B still brings 12,000,000 of it back in later months. This credit note doesn't change that: your income is then too low by up to 12,000,000 until the last of these months."
              ),
              first: {
                by: 'agent',
                words: same(
                  'No month of it is posted yet, so before you approve this, have your agent cancel JV-1001: that stops the schedule.'
                ),
              },
            },
          ],
        }),
    },
    {
      id: 'earlier',
      kind: 'other',
      label: 'With a closed earlier year',
      render: () =>
        h(PaidInAdvanceNotice, {
          months: [
            {
              ...FOUR,
              earlierYear: same(
                '3,000,000 of this belongs to 2025, which is closed. Ask your accountant before you approve.'
              ),
            },
          ],
        }),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'With an open earlier year',
      render: () =>
        h(PaidInAdvanceNotice, {
          months: [
            {
              ...FOUR,
              earlierYear: same(
                '3,000,000 of this belongs to 2025, which is still open. Reject this request, and ask your agent to discard the draft and draft 2025-12 first.'
              ),
            },
          ],
        }),
    },
    {
      id: 'batch',
      kind: 'long',
      label: 'A batch, a long name',
      render: () =>
        h(PaidInAdvanceNotice, {
          months: [1, 2, 3].map((i) => ({
            ...MONTH,
            schemaName: 'JournalEntry',
            name: `JV-100${i}`,
            schedule: i === 3 ? LONG_WORD : `CPTT-${i}`,
          })),
        }),
    },
  ],
  notApplicable: {
    focus: 'It has text only, no control.',
    disabled: 'It has text only, no control.',
    loading: 'It comes with the approval, and is drawn once that is read.',
    error: 'An approval that can’t be read says so itself.',
  },
});
