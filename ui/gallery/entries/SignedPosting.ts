import { h } from 'vue';
import SignedPosting from '../../src/components/SignedPosting.vue';
import { as, SIGNED_IN } from '../as';
import {
  APPROVED,
  approval,
  US_POSTING,
  VN_POSTING,
} from '../sample/approvals';
import { VN_PARTIES } from '../sample/company';
import type { Approval } from '../../src/lib/view';
import { defineEntry } from '../types';

/** The Vietnamese payment, its posting checked against the draft now. */
const checked = (o: Partial<Approval> = {}) =>
  approval({ posting: VN_POSTING, postingChecked: true, ...o });
const vnd = (a: Approval) => () =>
  as(SIGNED_IN.vnOwner, () =>
    h(SignedPosting, { approval: a, currency: 'VND' })
  );

export default defineEntry({
  id: 'signed-posting',
  title: 'Approvals: what it posts, as signed',
  group: 'Document',
  source: 'SignedPosting.vue',
  about:
    'What a single approval signed it posts: the ledger rows per account and party. Under the table, that the draft still posts exactly this; or the first row that now posts differently, in red (why it can’t go ahead is said in the page’s stop: SignedPostingStop). An approval from before postings were signed says “not recorded”; a cancel shows nothing.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'The payment waiting: the draft still posts exactly this (one party on every row, said once)',
      render: vnd(checked()),
    },
    {
      id: 'posted',
      kind: 'other',
      label: 'Approved and posted: the rows as signed, no check line',
      render: vnd(
        checked({
          status: 'approved',
          effectiveStatus: 'posted',
          decision: APPROVED,
          documentStatus: 'Submitted',
          posted: { at: '2026-12-12T11:41:00.000Z', by: VN_PARTIES.owner },
          postingChecked: false,
        })
      ),
    },
    {
      id: 'us',
      kind: 'other',
      label:
        'A US sales invoice in USD: three rows, one with its cost centre and project',
      render: () =>
        as(SIGNED_IN.owner, () =>
          h(SignedPosting, {
            approval: approval({
              id: 'APR-0412',
              schemaName: 'SalesInvoice',
              name: 'SINV-1042',
              posting: US_POSTING,
              postingChecked: true,
            }),
            currency: 'USD',
          })
        ),
    },
    {
      id: 'error',
      kind: 'error',
      label:
        'The draft now posts differently: its row in red (the reason is in the page’s stop)',
      render: vnd(
        checked({
          status: 'approved',
          effectiveStatus: 'stale',
          decision: APPROVED,
          current: false,
          postsDifferently: {
            account: VN_POSTING[0].account,
            party: VN_PARTIES.supplier,
            approved: 'Dr 35,790,000',
            now: 'Dr 37,790,000',
          },
        })
      ),
    },
    {
      id: 'unverifiable',
      kind: 'other',
      label:
        'Approved under an earlier key: the check speaks of the content, not of posting',
      render: vnd(
        checked({
          status: 'approved',
          effectiveStatus: 'unverifiable',
          decision: { ...APPROVED, signatureCheck: 'earlierKey' },
        })
      ),
    },
    {
      id: 'not-recorded',
      kind: 'other',
      label: 'An approval from before postings were signed',
      render: vnd(approval({ posting: null })),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese: long account and party names (cards below 640 px)',
      alone: true,
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          h(SignedPosting, {
            approval: checked({
              posting: [
                {
                  ...VN_POSTING[0],
                  account:
                    '3311 · Phải trả người bán ngắn hạn (hàng hoá, dịch vụ mua trong nước)',
                  party:
                    'Công ty Cổ phần Thương mại Dịch vụ Kỹ thuật Nông trại Đồi Thông Xanh (sample)',
                },
                {
                  ...VN_POSTING[1],
                  account:
                    '1121 · Tiền gửi ngân hàng: tài khoản thanh toán VND (sample)',
                  party:
                    'Công ty Cổ phần Thương mại Dịch vụ Kỹ thuật Nông trại Đồi Thông Xanh (sample)',
                  credit: '35790000',
                },
              ],
            }),
            currency: 'VND',
          })
        ),
    },
  ],
  notApplicable: {
    focus: 'Rows and words: nothing to act on.',
    disabled: 'Rows and words: nothing to act on.',
    loading: 'Shown with the approval, never on its own.',
  },
});
