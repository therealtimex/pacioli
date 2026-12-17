/**
 * Task vn11 (issue 111): the VND rates page's sample documents, for its
 * parts' entries. Made-up parties and figures (shared rule 9).
 */
import { reactive } from 'vue';
import { newDraft, rateDays, readFields } from '../src/lib/vndRates';
import type {
  RateDocument,
  RateDraft,
  RecordedRate,
} from '../src/lib/vndRates';
import { session } from '../src/lib/session';
import { LONG_WORD } from './demo';

const BUYER = 'Harbor Buyer (sample)';
const doc = (
  referenceType: string,
  n: number,
  date: string,
  amount: string,
  side: 'in' | 'out' | null,
  party: string | null = BUYER
): RateDocument => ({
  referenceType,
  referenceName: `${referenceType === 'SalesInvoice' ? 'SINV' : 'PINV'}-${n}`,
  date,
  party,
  currency: 'USD',
  amount,
  side,
});
export const SALE = doc('SalesInvoice', 1001, '2026-08-03', '1200.00', 'in');
export const BILL = doc('PurchaseInvoice', 1001, '2026-08-03', '300.00', 'out');
export const ENTRY: RateDocument = {
  ...doc('JournalEntry', 1, '2026-08-06', '70.00', null, null),
  referenceName: 'JV-1004',
};
export const ADVANCED: RateDocument = {
  ...doc('SalesInvoice', 1006, '2026-08-20', '1000.00', 'in'),
  advances: [{ payment: 'PAY-1002', date: '2026-08-05', amount: '400.00' }],
};
export const LONG: RateDocument = {
  ...SALE,
  party: `Holding ${LONG_WORD} and Partners (sample)`,
};
export const MANY = Array.from({ length: 7 }, (_, i) => ({
  ...SALE,
  referenceName: `SINV-${1001 + i}`,
}));
export const recorded = (d: RateDocument, rate: string): RecordedRate => ({
  ...d,
  name: `VR-${d.referenceName}`,
  rate,
  source: `Sample Bank, transfer average, ${d.date}`,
  recordedBy: 'Sample Owner',
  recordedAt: '2026-09-01T03:00:00.000Z',
  earlier: 0,
});

export const SOURCES = {
  both: 'Sample Bank, transfer average',
  in: 'Sample Bank, transfer buying rate',
  out: 'Sample Bank, transfer selling rate',
};
export const draftOf = (more: Partial<RateDraft> = {}) =>
  reactive({ ...newDraft(), sources: { ...SOURCES }, ...more });

/** VndRateDays' props for a draft, read again as it changes. */
export function daysProps(docs: RateDocument[], draft: RateDraft) {
  const days = rateDays(docs, draft.method, draft.sides);
  return {
    days,
    reads: readFields(days, draft, { recorded: [], last: [] }, session.lang),
    draft,
    booksCurrency: 'USD',
    owner: true,
    tried: false,
    refusal: null as { key: string; text: string } | null,
  };
}
