import { h } from 'vue';
import SignedPostingStop from '../../src/components/SignedPostingStop.vue';
import { as, SIGNED_IN } from '../as';
import { APPROVED, approval, VN_POSTING } from '../sample/approvals';
import { VN_PARTIES } from '../sample/company';
import type { Approval } from '../../src/lib/view';
import { defineEntry } from '../types';

/** The Vietnamese payment, its posting checked against the draft now. */
const checked = (o: Partial<Approval> = {}) =>
  approval({ posting: VN_POSTING, postingChecked: true, ...o });
const vnd = (a: Approval, lang?: 'vi') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(SignedPostingStop, { approval: a, currency: 'VND' })
  );
const DIFFERS = {
  current: false,
  effectiveStatus: 'stale',
  postsDifferently: {
    account: VN_POSTING[0].account,
    party: VN_PARTIES.supplier,
    approved: 'Dr 35,790,000',
    now: 'Dr 37,790,000',
  },
};

export default defineEntry({
  id: 'signed-posting-stop',
  title: 'Approvals: why what it posts can’t go ahead',
  group: 'Document',
  source: 'SignedPostingStop.vue',
  about:
    'One reason in a single approval’s stop (ApprovalStop): the draft now posts differently (the first differing row, approved against now), its pricing or loyalty changed, or a year-end close or income distribution is out of date. The rows themselves stay under What posts (SignedPosting). No box of its own: the stop gives the tone.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The draft now posts differently: the first differing row',
      render: vnd(checked(DIFFERS)),
    },
    {
      id: 'approved',
      kind: 'other',
      label: 'Approved, then the draft changed',
      render: vnd(
        checked({ ...DIFFERS, status: 'approved', decision: APPROVED })
      ),
    },
    {
      id: 'pricing',
      kind: 'other',
      label: 'The rows are the same, but its loyalty program was switched off',
      render: vnd(
        checked({
          effectiveStatus: 'stale',
          pricingDrift: ['loyalty program Club (sample) is disabled'],
        })
      ),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese: posts differently',
      alone: true,
      render: vnd(checked(DIFFERS), 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Words only: the decision is the page’s.',
    disabled: 'Words only: the decision is the page’s.',
    loading: 'Shown with the approval, never on its own.',
    error: 'It is itself the reason; the page shows its own errors.',
    long: 'Account and party names as SignedPosting’s long state shows them.',
  },
});
