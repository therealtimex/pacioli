/**
 * G3 S8: Home's sample facts, for the Home Screen (screens/HomePage.vue)
 * and ChartSvg's entry. Synthetic only; names made up, each "(sample)".
 * Pure data, no runtime import from outside sample/.
 *
 * - The year so far by month, as the profit and loss view gives it monthly
 *   (decimal strings in the company's currency; December to today).
 * - What Needs you shows and where the books are: each fact is one the app
 *   reads today (approvals waiting, the lock date, the bank's latest
 *   statements, the overdue view, agent activity), except the next
 *   filing's due date: Pacioli has no due-date source yet, so a page
 *   shows that card and band item only once there is one.
 *
 * The Vietnamese sample company files VAT monthly: November's return is
 * due on 2026-12-20.
 */
import type { ChartMonth } from '../../src/lib/charts';
import { PARTIES, VN_PARTIES } from './company';

/** The sample's today. */
export const HOME_TODAY = '2026-12-12';

const month = (m: number): ChartMonth => {
  const mm = String(m).padStart(2, '0');
  const last = m === 12 ? 12 : new Date(Date.UTC(2026, m, 0)).getUTCDate();
  return m === 12
    ? {
        label: '2026-12-01..2026-12-12',
        fromDate: '2026-12-01',
        toDate: '2026-12-12',
      }
    : {
        label: `2026-${mm}`,
        fromDate: `2026-${mm}-01`,
        toDate: `2026-${mm}-${last}`,
      };
};
/** The fiscal year 2026 to today, by month. */
export const HOME_MONTHS: ChartMonth[] = Array.from({ length: 12 }, (_, i) =>
  month(i + 1)
);

export interface SampleYear {
  currency: string;
  income: string[];
  expense: string[];
  /** Income less expenses, each month. */
  net: string[];
  totals: { income: string; expense: string; net: string };
  /** Cash in the bank accounts, at the last reconciled statement. */
  cash: string;
  cashAsOf: string;
}

/** The Vietnamese sample company (VND): a loss in four months. */
export const VN_YEAR: SampleYear = {
  currency: 'VND',
  income: [
    '697458000',
    '481033000',
    '615863000',
    '740064000',
    '586975000',
    '822477000',
    '641828000',
    '723217000',
    '716530000',
    '481033000',
    '648107000',
    '212540000',
  ],
  expense: [
    '480041000',
    '560525000',
    '650520000',
    '282037000',
    '629824000',
    '532247000',
    '374478000',
    '251188000',
    '467368000',
    '560525000',
    '478089000',
    '158310000',
  ],
  net: [
    '217417000',
    '-79492000',
    '-34657000',
    '458027000',
    '-42849000',
    '290230000',
    '267350000',
    '472029000',
    '249162000',
    '-79492000',
    '170018000',
    '54230000',
  ],
  totals: { income: '7367125000', expense: '5425152000', net: '1941973000' },
  cash: '597336000',
  cashAsOf: '2026-11-28',
};

/** The US sample company (USD): a loss in February. */
export const US_YEAR: SampleYear = {
  currency: 'USD',
  income: [
    '31240.50',
    '29880.00',
    '34120.75',
    '35010.20',
    '33980.00',
    '36540.10',
    '37210.45',
    '35990.00',
    '34870.30',
    '36120.00',
    '38410.60',
    '11240.50',
  ],
  expense: [
    '28410.00',
    '31220.40',
    '29870.15',
    '30120.00',
    '29010.50',
    '30990.00',
    '31460.20',
    '30880.00',
    '31020.75',
    '32110.00',
    '31640.15',
    '9870.25',
  ],
  net: [
    '2830.50',
    '-1340.40',
    '4250.60',
    '4890.20',
    '4969.50',
    '5550.10',
    '5750.25',
    '5110.00',
    '3849.55',
    '4010.00',
    '6770.45',
    '1370.25',
  ],
  totals: { income: '394613.40', expense: '346602.40', net: '48011.00' },
  cash: '48912.07',
  cashAsOf: '2026-12-10',
};

/** What waits for the owner of the Vietnamese sample, most urgent first. */
export const VN_NEEDS = {
  approval: {
    count: 1,
    docType: 'Payment made',
    party: VN_PARTIES.supplier,
    amount: '35790000',
    asked: '18:32',
  },
  /** The month after the lock date, and what keeps it open. */
  close: { month: 'November', openItems: 6, drafts: 4, bankLines: 2 },
  /** No due-date source yet (see above). */
  filing: {
    name: 'VAT return 01/GTGT',
    period: 'November 2026',
    due: '2026-12-20',
    daysLeft: 8,
  },
  overdue: {
    customers: 12,
    total: '2930183000',
    oldestInvoice: 'SINV-1046',
    oldestDays: 340,
  },
};

/** A long supplier's name, for the long state. */
export const LONG_SUPPLIER =
  'Công ty Cổ phần Thương mại Dịch vụ Kỹ thuật Nông trại Đồi Thông Xanh (sample)';

/** Where the books are, per sample. */
export const VN_BAND = {
  closedTo: '2026-10-31',
  openMonth: 'November',
  bankTo: '2026-11-28',
  agentLast: 'Today, 18:32',
  agentWeek: 23,
};
export const US_BAND = {
  closedTo: '2026-11-30',
  bankTo: '2026-12-10',
  filing: { name: 'Form 941', period: 'Q4 2026', due: '2027-01-31' },
  agentLast: 'Today, 09:12',
  agentWeek: 14,
};

/** A company made today: nothing recorded, no agent yet. */
export const NEW_COMPANY = {
  name: 'Thistle & Kite Studio (sample)',
  currency: 'USD',
  started: HOME_TODAY,
  owner: PARTIES.owner,
};
