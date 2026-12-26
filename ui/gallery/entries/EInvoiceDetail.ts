import { h } from 'vue';
import EInvoiceDetail from '../../src/components/EInvoiceDetail.vue';
import type { EInvoiceEntry } from '../../src/lib/einvoices';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  EINV_ADJUSTED,
  EINV_ADJUSTING_WAITING,
  EINV_AWAITING,
  EINV_ISSUED,
  EINV_NEXT,
  EINV_NO_CREDENTIALS,
  EINV_OTHER,
  EINV_QUEUED,
  EINV_REFUSED,
  EINV_SENDING,
  EINV_UNKNOWN,
  notIssued,
} from '../sample/einvoices';

const detail = (entry: EInvoiceEntry, more: Record<string, unknown> = {}) =>
  h(EInvoiceDetail, { entry, ownerName: 'Sample Owner', ...more });
const owner = { canRetry: true };

export default defineEntry({
  id: 'einvoice-detail',
  title: 'E-invoice',
  group: 'Sales',
  source: 'EInvoiceDetail.vue',
  about:
    'One sales invoice’s e-invoice (issue 114): its state in words and what it means; issued, its series, number, lookup code and the tax authority’s code; refused, the provider’s masked words and what to do; not known, why; not issued, the reason. The owner’s retry for a refused or not-known one; a cancelled invoice says there’s nothing to retry.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Issued, with the tax authority’s code',
      render: () => detail(EINV_ISSUED),
    },
    {
      id: 'awaiting-code',
      kind: 'other',
      label: 'Issued, the tax authority’s code not back yet',
      render: () => detail(EINV_AWAITING),
    },
    {
      id: 'queued',
      kind: 'other',
      label: 'Queued',
      render: () => detail(EINV_QUEUED),
    },
    {
      id: 'sending',
      kind: 'other',
      label: 'Sending',
      render: () => detail(EINV_SENDING),
    },
    {
      id: 'adjusting-waiting',
      kind: 'other',
      label:
        'A credit note’s adjusting e-invoice, queued behind the invoice it adjusts (ui r146)',
      render: () => detail(EINV_ADJUSTING_WAITING),
    },
    {
      id: 'adjusted',
      kind: 'other',
      label: 'An invoice with its credit notes: Adjusted by (ui r146)',
      render: () => detail(EINV_ADJUSTED),
    },
    {
      id: 'retried-sending',
      kind: 'other',
      label: 'Tried again: being sent, the page reads again (ui r146)',
      render: () =>
        detail({ ...EINV_SENDING }, { ...owner, retriedState: 'sending' }),
    },
    {
      id: 'retried-still',
      kind: 'other',
      label:
        'Tried again: still being sent after the last read, reload (ui r146)',
      render: () =>
        detail({ ...EINV_SENDING }, { ...owner, retriedState: 'still' }),
    },
    {
      id: 'next',
      kind: 'other',
      label: 'Next in line (no record yet)',
      render: () => detail(EINV_NEXT),
    },
    {
      id: 'refused-owner',
      kind: 'other',
      label: 'Refused by the provider, the owner’s sign-in: the retry',
      render: () => detail(EINV_REFUSED, owner),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'The retry’s reason, focused',
      render: () => detail(EINV_REFUSED, owner),
      focus: '#einvoice-retry-reason',
    },
    {
      id: 'refused-reader',
      kind: 'other',
      label: 'Refused, a viewer or a named approver: no retry',
      render: () => detail(EINV_REFUSED),
    },
    {
      id: 'refused-cancelled',
      kind: 'other',
      label: 'Refused, the invoice cancelled since: nothing to retry',
      render: () => detail({ ...EINV_REFUSED, invoiceCancelled: true }, owner),
    },
    {
      id: 'no-credentials',
      kind: 'other',
      label: 'Nothing sent: no provider account (Pacioli’s own code)',
      render: () => detail(EINV_NO_CREDENTIALS, owner),
    },
    {
      id: 'unknown',
      kind: 'other',
      label: 'Not known (no answer), the owner’s sign-in',
      render: () => detail(EINV_UNKNOWN, owner),
    },
    {
      id: 'other-invoice',
      kind: 'other',
      label:
        'After an older company file was put back: the provider has another sale’s e-invoice under this number',
      render: () => detail(EINV_OTHER, owner),
    },
    {
      id: 'other-too-little',
      kind: 'other',
      label: 'The same, and the provider tells nothing of it',
      render: () =>
        detail(
          {
            ...EINV_OTHER,
            otherInvoice: {
              ...EINV_OTHER.otherInvoice!,
              rows: [],
              tooLittle: true,
            },
          },
          owner
        ),
    },
    {
      id: 'waits',
      kind: 'other',
      label: 'Queued, and nothing is sent because of another invoice',
      render: () => detail(EINV_QUEUED, { ...owner, stoppedBy: ['SINV-1007'] }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'The retry being sent',
      render: () => detail(EINV_UNKNOWN, { ...owner, retrying: true }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The retry refused',
      render: () =>
        detail(EINV_UNKNOWN, {
          ...owner,
          retryError:
            'SINV-1007’s e-invoice is queued: only a refused or unknown one is retried.',
        }),
    },
    {
      id: 'retried',
      kind: 'other',
      label: 'Tried again: issued (said at the top, focused)',
      render: () =>
        detail({ ...EINV_ISSUED }, { ...owner, retriedState: 'issued' }),
    },
    {
      id: 'retried-unknown',
      kind: 'other',
      label: 'Tried again: still no answer',
      render: () => detail(EINV_UNKNOWN, { ...owner, retriedState: 'unknown' }),
    },
    {
      id: 'unknown-reader',
      kind: 'other',
      label: 'Not known, a viewer or a named approver: the owner can try again',
      render: () => detail(EINV_UNKNOWN),
    },
    {
      id: 'unknown-cancelled',
      kind: 'other',
      label: 'Not known, the invoice cancelled since: nothing to try again',
      render: () => detail({ ...EINV_UNKNOWN, invoiceCancelled: true }, owner),
    },
    {
      id: 'not-signed',
      kind: 'other',
      label: 'Not issued: approved before e-invoicing covered it',
      render: () => detail(notIssued('not-signed')),
    },
    {
      id: 'before-from',
      kind: 'other',
      label: 'Not issued: dated before e-invoicing started',
      render: () => detail(notIssued('before-einvoice-from')),
    },
    {
      id: 'original-refused',
      kind: 'other',
      label: 'Not issued: a credit note posted while its invoice was refused',
      render: () => detail(notIssued('original-refused')),
    },
    {
      id: 'till-sale',
      kind: 'other',
      label: 'Not issued: a till sale',
      render: () => detail(notIssued('till-sale')),
    },
    {
      id: 'draft',
      kind: 'other',
      label: 'Not issued yet: a draft',
      render: () => detail(notIssued('draft')),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken invoice name and provider words',
      render: () =>
        detail(
          {
            ...EINV_REFUSED,
            invoice: LONG_WORD,
            party: LONG_WORD,
            issue: {
              ...EINV_REFUSED.issue!,
              errorCode: LONG_WORD,
              errorMessage: `${LONG_WORD} ${LONG_WORD}`,
            },
          },
          owner
        ),
    },
  ],
  notApplicable: {
    disabled:
      'The retry is shown only when it can be sent; else it isn’t there.',
  },
});
