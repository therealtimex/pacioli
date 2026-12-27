import { h } from 'vue';
import DecisionRecord from '../../src/components/DecisionRecord.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import {
  APPROVED,
  DELEGATE,
  NAMED_REVOKED,
  REJECTED,
} from '../sample/approvals';
import { VN_PARTIES } from '../sample/company';
import type { Decision } from '../../src/lib/view';
import { defineEntry } from '../types';

type Props = InstanceType<typeof DecisionRecord>['$props'];
const record =
  (decision: Decision, o: Omit<Props, 'decision'> = {}) =>
  () =>
    h(DecisionRecord, { decision, ...o });
const POSTED = { at: '2026-12-12T11:41:00.000Z', by: VN_PARTIES.owner };
/** Approved under an earlier approver key, not posted. */
const EARLIER: Decision = {
  ...APPROVED,
  signatureValid: null,
  signatureCheck: 'earlierKey',
};

/** Issue 414: an older Pacioli dropped the browser it was approved in. */
const NO_BROWSER: Decision = {
  ...APPROVED,
  signatureValid: true,
  signatureCheck: 'browserDropped',
};

export default defineEntry({
  id: 'decision-record',
  title: 'Approvals: the decision',
  group: 'Document',
  source: 'DecisionRecord.vue',
  about:
    'The decision as recorded: approved or rejected, by whom (a Human or a Delegate) and when, with which sign-in, the reason, and whether the signature checks. A lapsed request keeps its decision: the page says it lapsed above it (see “Approvals: lapsed”).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Approved by the owner, signature checked, posted',
      render: record(APPROVED, { posted: POSTED }),
    },
    {
      id: 'rejected',
      kind: 'other',
      label: 'Rejected, with the owner’s reason',
      render: record(REJECTED),
    },
    {
      id: 'browser-dropped',
      kind: 'other',
      label: 'Approved by password; an older Pacioli dropped the browser',
      render: record(NO_BROWSER, { effectiveStatus: 'unverifiable' }),
    },
    {
      id: 'delegate',
      kind: 'other',
      label: 'Approved by a Delegate, on the owner’s authority',
      render: record(DELEGATE),
    },
    {
      id: 'self',
      kind: 'other',
      label: 'Drafted and approved by the same person: said as one',
      render: record(
        { ...APPROVED, selfApproved: true },
        { draftedBy: VN_PARTIES.owner }
      ),
    },
    {
      id: 'revoked',
      kind: 'other',
      label: 'A named approver, whose sign-in was revoked since',
      render: record(NAMED_REVOKED),
    },
    {
      id: 'earlier-key',
      kind: 'other',
      label:
        'Signed with an earlier approver key, not posted: ask the agent again',
      render: record(EARLIER, {
        effectiveStatus: 'unverifiable',
        againVia: 'agent',
      }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'A till batch under an earlier key: focus on its session’s link',
      focus: '[data-test=decision-till-link]',
      render: record(EARLIER, {
        effectiveStatus: 'unverifiable',
        againVia: 'till',
        tillSession: 'TS-0318',
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The signature doesn’t check: it says so in red',
      render: record({
        ...APPROVED,
        signatureValid: false,
        signatureCheck: 'invalid',
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese: a long reason with one unbroken word',
      alone: true,
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          record(
            {
              ...APPROVED,
              reason: `Đã đối chiếu với sao kê ngân hàng ngày 2026-12-11 và hoá đơn PINV-1199 của nhà cung cấp; số tiền khớp, tài khoản nhận đúng ${LONG_WORD}`,
            },
            { posted: POSTED }
          )()
        ),
    },
  ],
  notApplicable: {
    disabled: 'A record: nothing to act on but the till’s link.',
    loading: 'Shown with the approval, never on its own.',
  },
});
