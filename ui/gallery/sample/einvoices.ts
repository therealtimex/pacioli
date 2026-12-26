/**
 * issue 114 (task 114p): synthetic e-invoices in the view's shape
 * (`GET /api/view/einvoices`, agent-tools get_einvoice_status), one per
 * state and one per reason, for the gallery and ui/tests. The company,
 * customers, series and codes are made up (shared rule 9).
 */
import type {
  EInvoiceEntry,
  EInvoiceIssue,
  EInvoiceList,
  EInvoiceOne,
  EInvoicing,
} from '../../src/lib/einvoices';

export const EINVOICING_ON: EInvoicing = {
  on: true,
  provider: 'fake',
  providerInstalled: true,
  environment: 'sandbox',
  template: '1',
  // core r113b (ui r158b): the series without its year; the server says
  // the symbol for the company's today.
  series: 'CTSA',
  symbol: '1C26TSA',
  symbolYear: 2026,
  symbolIssues: [],
  from: '2026-10-01',
};
export const EINVOICING_OFF: EInvoicing = { on: false };

const issue = (over: Partial<EInvoiceIssue>): EInvoiceIssue => ({
  name: 'EINV-SINV-1001-original',
  kind: 'original',
  provider: 'fake',
  clientRef: 'sample-vn:SINV-1001',
  status: 'queued',
  attempts: 0,
  series: null,
  number: null,
  issuedAt: null,
  lookupCode: null,
  authorityCode: null,
  providerRef: null,
  errorCode: null,
  errorMessage: null,
  events: [{ at: '2026-10-05T02:00:00.000Z', event: 'queued' }],
  ...over,
});

const entry = (
  invoice: string,
  date: string,
  over: Partial<EInvoiceEntry>
): EInvoiceEntry => ({
  invoice,
  date,
  party: 'Sample Trading Co. (sample)',
  grandTotal: '10800000',
  currency: 'VND',
  state: 'queued',
  reason: null,
  reasonText: null,
  issue: null,
  ...over,
});

const ref = (invoice: string) => ({
  name: `EINV-${invoice}-original`,
  clientRef: `sample-vn:${invoice}`,
});

export const EINV_ISSUED = entry('SINV-1001', '2026-10-05', {
  state: 'issued',
  issue: issue({
    ...ref('SINV-1001'),
    status: 'issued',
    attempts: 1,
    series: 'C26TSA',
    number: '0000123',
    issuedAt: '2026-10-05T02:00:40.000Z',
    lookupCode: 'SAMPLE-LOOKUP-7Q2K',
    authorityCode: 'M1-26-SAMPLE-00123',
    providerRef: 'fake-123',
    events: [
      { at: '2026-10-05T02:00:00.000Z', event: 'queued' },
      { at: '2026-10-05T02:00:30.000Z', event: 'sending' },
      { at: '2026-10-05T02:00:40.000Z', event: 'issued' },
    ],
  }),
});
export const EINV_AWAITING = entry('SINV-1002', '2026-10-06', {
  party: 'Sample Cafe (sample)',
  grandTotal: '2160000',
  state: 'awaiting-code',
  issue: issue({
    ...ref('SINV-1002'),
    status: 'awaiting-code',
    attempts: 1,
    series: 'C26TSA',
    number: '0000124',
    issuedAt: '2026-10-06T03:10:00.000Z',
    lookupCode: 'SAMPLE-LOOKUP-8R3L',
    events: [
      { at: '2026-10-06T03:09:00.000Z', event: 'queued' },
      { at: '2026-10-06T03:09:30.000Z', event: 'sending' },
      { at: '2026-10-06T03:10:00.000Z', event: 'awaiting-code' },
    ],
  }),
});
export const EINV_QUEUED = entry('SINV-1003', '2026-10-07', {
  state: 'queued',
  issue: issue({ ...ref('SINV-1003') }),
});
export const EINV_SENDING = entry('SINV-1004', '2026-10-07', {
  state: 'sending',
  issue: issue({
    ...ref('SINV-1004'),
    status: 'sending',
    attempts: 1,
    events: [
      { at: '2026-10-07T04:00:00.000Z', event: 'queued' },
      { at: '2026-10-07T04:00:30.000Z', event: 'sending' },
    ],
  }),
});
export const EINV_REFUSED = entry('SINV-1005', '2026-10-08', {
  party: 'Sample Builders JSC (sample)',
  grandTotal: '54000000',
  state: 'refused',
  issue: issue({
    ...ref('SINV-1005'),
    status: 'refused',
    attempts: 1,
    errorCode: 'BUYER_TAX_CODE_INVALID',
    errorMessage:
      'Mã số thuế người mua không hợp lệ (buyer tax code 0100000000 is not valid). Account *** used.',
    events: [
      { at: '2026-10-08T01:00:00.000Z', event: 'queued' },
      { at: '2026-10-08T01:00:30.000Z', event: 'sending' },
      { at: '2026-10-08T01:00:35.000Z', event: 'refused' },
    ],
  }),
});
/** Refused by Pacioli itself: nothing was sent (no provider account). */
export const EINV_NO_CREDENTIALS = entry('SINV-1006', '2026-10-08', {
  state: 'refused',
  issue: issue({
    ...ref('SINV-1006'),
    status: 'refused',
    attempts: 0,
    errorCode: 'PACIOLI_NO_CREDENTIALS',
    errorMessage: 'No provider account is set for this company.',
    events: [
      { at: '2026-10-08T01:00:00.000Z', event: 'queued' },
      { at: '2026-10-08T01:00:30.000Z', event: 'not-sent' },
    ],
  }),
});
export const EINV_UNKNOWN = entry('SINV-1007', '2026-10-09', {
  state: 'unknown',
  issue: issue({
    ...ref('SINV-1007'),
    status: 'unknown',
    attempts: 1,
    errorCode: 'UNKNOWN',
    errorMessage: 'timeout: no answer from the provider within 90 s',
    events: [
      { at: '2026-10-09T01:00:00.000Z', event: 'queued' },
      { at: '2026-10-09T01:00:30.000Z', event: 'sending' },
      { at: '2026-10-09T01:02:00.000Z', event: 'unknown' },
    ],
  }),
});
/** After an older company file was put back: another sale had the number. */
export const EINV_OTHER = entry('SINV-1007', '2026-10-09', {
  party: 'Sample Builders JSC (sample)',
  grandTotal: '4400000',
  state: 'unknown',
  issue: issue({
    ...ref('SINV-1007'),
    status: 'unknown',
    errorCode: 'PACIOLI_OTHER_INVOICE',
    errorMessage:
      "The provider already has e-invoice C26TAA 0000007 under SINV-1007's id, and it isn't the same.",
    events: [
      { at: '2026-10-09T01:00:00.000Z', event: 'queued' },
      { at: '2026-10-09T01:00:30.000Z', event: 'looking-up' },
      { at: '2026-10-09T01:00:31.000Z', event: 'other-invoice' },
    ],
  }),
  otherInvoice: {
    series: 'C26TAA',
    number: '0000007',
    tooLittle: false,
    rows: [
      {
        what: 'buyerTaxId',
        books: '0100000009',
        provider: '0100000008-001',
        same: false,
      },
      {
        what: 'buyerName',
        books: 'Sample Builders JSC (sample)',
        provider: 'Sample Trading Ltd (sample)',
        same: false,
      },
      {
        what: 'date',
        books: '2026-10-09',
        provider: '2026-10-07',
        same: false,
      },
      { what: 'currency', books: 'VND', provider: 'VND', same: true },
      { what: 'total', books: '4400000', provider: '11000000', same: false },
      { what: 'vat', books: '400000', provider: '1000000', same: false },
      {
        what: 'lines',
        books: 'Sample advice × 2: 4000000',
        provider: 'Sample advice × 1: 4000000\nSample goods × 3: 6000000',
        same: false,
      },
    ],
  },
});
export const EINV_NEXT = entry('SINV-1008', '2026-10-10', {
  state: 'not-queued-yet',
});
export const EINV_LIST_ROWS: EInvoiceEntry[] = [
  EINV_ISSUED,
  EINV_AWAITING,
  EINV_QUEUED,
  EINV_SENDING,
  EINV_REFUSED,
  EINV_NO_CREDENTIALS,
  EINV_UNKNOWN,
  EINV_NEXT,
];

export const EINV_LIST: EInvoiceList = {
  einvoicing: EINVOICING_ON,
  counts: {
    issued: 1,
    'awaiting-code': 1,
    queued: 1,
    sending: 1,
    refused: 2,
    unknown: 1,
    'not-queued-yet': 1,
    'not-issued': 0,
  },
  total: EINV_LIST_ROWS.length,
  truncated: false,
  invoices: EINV_LIST_ROWS,
};
export const EINV_LIST_EMPTY: EInvoiceList = {
  einvoicing: EINVOICING_ON,
  counts: {
    issued: 0,
    'awaiting-code': 0,
    queued: 0,
    sending: 0,
    refused: 0,
    unknown: 0,
    'not-queued-yet': 0,
    'not-issued': 0,
  },
  total: 0,
  truncated: false,
  invoices: [],
};
export const EINV_LIST_OFF: EInvoiceList = { einvoicing: EINVOICING_OFF };

/** A not-issued invoice, by reason (its own page and the invoice page). */
export const notIssued = (reason: string, reasonText = ''): EInvoiceEntry =>
  entry('SINV-0990', '2026-09-28', {
    state: 'not-issued',
    reason,
    reasonText,
  });

/** One invoice, as `?invoice=` answers. */
export const one = (e: EInvoiceEntry): EInvoiceOne => ({
  einvoicing: EINVOICING_ON,
  ...e,
});

/**
 * ui r146 (tools r138/r139, round 6a): a credit note's adjusting e-invoice,
 * queued behind its original (SINV-1005, refused); and an original with its
 * credit notes, one issued and one queued.
 */
export const EINV_ADJUSTING_WAITING = entry('SINV-1010', '2026-10-20', {
  kind: 'adjusting',
  adjusts: 'SINV-1005',
  waitingFor: 'SINV-1005',
  invoiceCancelled: false,
  grandTotal: '-1080000',
  state: 'queued',
  issue: issue({
    ...ref('SINV-1010'),
    name: 'EINV-SINV-1010-adjusting',
    kind: 'adjusting',
    events: [{ at: '2026-10-20T02:00:00.000Z', event: 'queued' }],
  }),
});
export const EINV_ADJUSTED: EInvoiceEntry = {
  ...EINV_ISSUED,
  kind: 'original',
  adjusts: null,
  waitingFor: null,
  invoiceCancelled: false,
  adjustments: [
    {
      creditNote: 'SINV-1011',
      date: '2026-10-21',
      state: 'issued',
      series: 'C26TAA',
      number: '0000043',
      total: '-1080000',
    },
    {
      creditNote: 'SINV-1012',
      date: '2026-10-22',
      state: 'queued',
      series: null,
      number: null,
      total: '-540000',
    },
  ],
};
export const EINV_LIST_ADJUSTING: EInvoiceList = {
  ...EINV_LIST,
  invoices: [...(EINV_LIST.invoices ?? []), EINV_ADJUSTING_WAITING],
};
