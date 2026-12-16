/**
 * issue 138 (task vn9): made-up samples of the owner's money card. 2026,
 * income method: synthetic names and amounts only.
 */
import type {
  OwnerMoneyCard,
  OwnerMoneyRow,
} from '../../src/lib/householdOwner';

export const ownerRow = (
  n: number,
  description: string,
  amount: string,
  more: Partial<OwnerMoneyRow> = {}
): OwnerMoneyRow => ({
  referenceType: 'JournalEntry',
  referenceName: `JV-${1000 + n}`,
  date: `2026-${String(1 + (n % 12)).padStart(2, '0')}-05`,
  description,
  amount,
  matched: ['chủ hộ'],
  answer: null,
  correction: null,
  ...more,
});

const none = { en: '', vi: '', pl: '' };
const limit = {
  en: 'Pacioli only finds entries whose description says so.',
  vi: 'Pacioli chỉ tìm được các bút toán có diễn giải nêu rõ điều này.',
  pl: 'Pacioli znajduje tylko zapisy, których opis na to wskazuje.',
};
export const OWNER_NONE: OwnerMoneyCard = {
  year: 2026,
  from: '2026-01-01',
  to: '2026-12-31',
  putIn: { total: '0.00' },
  takenOut: {
    total: '0.00',
    byKind: {
      takenOut: '0.00',
      personalSpending: '0.00',
      ownerPay: '0.00',
      unstated: '0.00',
    },
  },
  toCheck: {
    count: 0,
    unanswered: 0,
    total: '0.00',
    costs: { words: none, total: '0.00', documents: [], effect: null },
    revenue: { words: none, total: '0.00', documents: [], effect: null },
    answered: [],
    limit,
  },
};
export const OWNER_RECORDED: OwnerMoneyCard = {
  ...OWNER_NONE,
  putIn: { total: '50000000.00' },
  takenOut: {
    total: '35000000.00',
    byKind: {
      takenOut: '30000000.00',
      personalSpending: '5000000.00',
      ownerPay: '0.00',
      unstated: '0.00',
    },
  },
};

/** A card asking about `costs` and `revenue`, as the server counts them. */
export const asking = (
  costs: OwnerMoneyRow[],
  revenue: OwnerMoneyRow[] = [],
  answered: OwnerMoneyCard['toCheck']['answered'] = []
): OwnerMoneyCard => ({
  ...OWNER_RECORDED,
  toCheck: {
    ...OWNER_NONE.toCheck,
    count: costs.length + revenue.length,
    unanswered: [...costs, ...revenue].filter((r) => !r.answer).length,
    costs: {
      words: none,
      total: '0.00',
      documents: costs,
      effect: costs.length
        ? {
            pitAsBooked: '62475000.00',
            pitIfAllOwners: '68250000.00',
            difference: '5775000.00',
          }
        : null,
    },
    revenue: {
      words: none,
      total: '0.00',
      documents: revenue,
      effect: revenue.length
        ? {
            pitAsBooked: '62475000.00',
            pitIfAllOwners: '57225000.00',
            difference: '-5250000.00',
          }
        : null,
    },
    answered,
  },
});

const by = { by: 'Chủ Hộ Mẫu', at: '2027-01-01T02:00:00.000Z' };
export const CASH_ROW = ownerRow(1, 'Chủ hộ rút tiền', '30000000.00');
export const SCHOOL_ROW = ownerRow(2, 'Tiền học của con', '25000000.00');
export const FAMILY_ROW = ownerRow(3, 'Chi sinh hoạt gia đình', '8000000.00');
export const SALE_ROW = ownerRow(4, 'Chủ hộ nộp tiền', '50000000.00');

export const OWNER_ASKING = asking(
  [CASH_ROW, SCHOOL_ROW, FAMILY_ROW],
  [SALE_ROW]
);
/** Each place an answered row can be. */
export const OWNER_ANSWERED = asking(
  [
    { ...CASH_ROW, answer: { answer: 'owner', ...by } },
    {
      ...SCHOOL_ROW,
      answer: { answer: 'owner', ...by },
      correction: { approval: 'APR-0007', status: 'pending' },
    },
    {
      ...ownerRow(5, 'Tiền tiêu vặt', '2000000.00'),
      answer: { answer: 'owner', ...by },
      correction: { approval: 'APR-0008', status: 'approved' },
    },
  ],
  [],
  [{ ...FAMILY_ROW, side: 'costs', answer: { answer: 'business', ...by } }]
);
export const OWNER_MANY = asking(
  Array.from({ length: 12 }, (_, i) =>
    ownerRow(20 + i, `Chi sinh hoạt gia đình, lần ${i + 1}`, '1500000.00')
  )
);
