/**
 * issue 128 (task fc1): synthetic foreign contractor choices for the
 * gallery (shared rule 9: every name a stand-in).
 */
import type {
  FctCandidate,
  FctPaymentCandidate,
  VatFctPart,
} from '../../src/lib/fctChoices';

export const FCT_MARKED = 'Mẫu nhà thầu A (sample)';
export const FCT_OTHER = 'Mẫu nhà cung cấp B (sample)';

const marked = (party: string, inUse: boolean): FctCandidate => ({
  party,
  marked: true,
  terms: {
    vatGroup: 'services',
    vatPercent: 5,
    citLine: 'services',
    citPercent: 5,
    priceIncludesTax: true,
    treatyCitReliefPercent: 0,
  },
  notDecided: [],
  withheldInPeriod: true,
  inUse,
});
const other = (party: string, inUse: boolean): FctCandidate => ({
  party,
  marked: false,
  terms: null,
  notDecided: ['VAT rate', 'CIT rate', 'contract price'],
  withheldInPeriod: true,
  inUse,
});

/** The VAT return's part: nothing saved, a list saved, or saved off. */
export function fctVat(list: string[] | null, many = false): VatFctPart {
  const on = (list ?? []).length > 0;
  const extra = many
    ? Array.from({ length: 4 }, (_, i) =>
        marked(
          `Mẫu công ty tư vấn kỹ thuật quốc tế số ${
            i + 1
          } trách nhiệm hữu hạn (sample)`,
          on
        )
      )
    : [];
  return {
    choices: {
      fctContractors:
        list === null
          ? { value: null, from: 'none' }
          : {
              value: list,
              from: 'saved',
              savedFor: '2026',
              savedOn: '2026-12-15',
              actionId: 'APA-0007',
            },
    },
    fctCandidates: [
      marked(FCT_MARKED, on),
      other(FCT_OTHER, on && (list ?? []).includes(FCT_OTHER)),
      ...extra,
    ],
  };
}

/** Payments from 3334 that could pay a contractor's CIT, in a year. */
export function fctPayments(
  count = 3,
  named: string[] = [],
  /**
   * Task w1215b (fc1 FU 4, FU 5): `usd`, amounts the size a USD sheet
   * shows (the VND ones at 25,000 to the dollar); `lateLast`, the last
   * payment made after the year end, in January.
   */
  o: { usd?: boolean; lateLast?: boolean } = {}
) {
  return Array.from({ length: count }, (_, i): FctPaymentCandidate => {
    const late = !!o.lateLast && i === count - 1;
    const vnd = 1000000 + i * 250000;
    return {
      schemaName: 'JournalEntry',
      name: `JV-SAMPLE-${2001 + i}`,
      date: late
        ? '2027-01-20'
        : `2026-${String(1 + (i % 12)).padStart(2, '0')}-${String(
            10 + (i % 18)
          ).padStart(2, '0')}`,
      amount: o.usd ? (vnd / 25000).toFixed(2) : String(vnd),
      parties: i % 2 ? [FCT_OTHER] : [],
      afterYearEnd: late,
      named: named.includes(`JV-SAMPLE-${2001 + i}`),
    };
  });
}
