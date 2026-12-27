/** Issue 308: made-up recurring documents with open periods. */
import type {
  RecurringOpenPeriod,
  RecurringOpenTemplate,
} from '../../agent-tools/viewTypes';

const period = (
  day: string,
  more: Partial<RecurringOpenPeriod> = {}
): RecurringOpenPeriod => ({
  ...{ period: day, party: 'Example Buyer', why: 'notRun', cause: null },
  ...{ document: null, maybe: [] },
  ...more,
});
const closed = {
  why: 'skipped',
  cause: { is: 'closed', about: '2026-10-31' },
} as const;

export const SALE: RecurringOpenTemplate = {
  template: 'Office cleaning',
  documentType: 'SalesInvoice',
  party: 'Example Buyer',
  parties: ['Example Buyer'],
  each: { amount: '1200.00', currency: 'USD' },
  isOwed: false,
  open: [
    period('2026-10-01', {
      ...closed,
      maybe: [
        {
          ...{ name: 'SINV-1012', date: '2026-10-03', posted: true },
          party: 'Example Buyer',
        },
      ],
    }),
    period('2026-11-01'),
    period('2026-12-01'),
  ],
  stopped: null,
  answered: [],
};
export const BILL: RecurringOpenTemplate = {
  ...SALE,
  ...{ template: 'Shop rent', documentType: 'PurchaseInvoice' },
  ...{ party: 'Example Landlord', parties: ['Example Landlord'] },
  open: [
    period('2026-12-01', {
      ...{ party: 'Example Landlord', why: 'notAsked', document: 'PINV-1043' },
    }),
  ],
};
export const WAGES: RecurringOpenTemplate = {
  ...{ ...SALE, template: 'Wages', documentType: 'JournalEntry' },
  ...{ party: null, parties: [], isOwed: true },
  open: [
    period('2026-11-30', {
      party: null,
      why: 'skipped',
      cause: { is: 'account', about: 'Wages payable' },
    }),
  ],
};
/** Its customer was changed in November. */
export const MOVED: RecurringOpenTemplate = {
  ...{ ...SALE, template: 'Lift service', party: 'Second Buyer' },
  parties: ['Example Buyer', 'Second Buyer'],
  each: null,
  open: [
    period('2026-10-01', {
      maybe: [
        {
          ...{ name: 'SINV-1012', date: '2026-10-03', posted: true },
          party: 'Second Buyer',
        },
      ],
    }),
    period('2026-11-01'),
    period('2026-12-01', { party: 'Second Buyer' }),
  ],
};
export const ENDED: RecurringOpenTemplate = {
  ...{ ...SALE, template: 'Website care', party: 'Second Buyer', open: [] },
  parties: [],
  stopped: {
    ...{ how: 'switchedOff', day: '2026-12-03', agent: 'bookkeeper' },
    ...{ reason: 'the customer left', auditRecord: 'AUD-1', lastDate: null },
  },
};
export const ANSWERED: RecurringOpenTemplate = {
  ...{ ...SALE, template: 'Garden care', open: [] },
  answered: [
    {
      ...{ answer: 'dismissed', how: 'elsewhere', document: 'SINV-1012' },
      ...{ period: '2026-10-01', auditRecord: null, note: '' },
      ...{ by: 'Sample Owner', at: '2026-12-04T08:00:00.000Z' },
    },
    {
      ...{ answer: 'dismissed', how: 'notNeeded', document: null },
      ...{ period: '2026-08-01', auditRecord: null },
      note: 'The garden was closed in August',
      ...{ by: 'Sample Owner', at: '2026-12-04T08:00:00.000Z' },
    },
  ],
};
