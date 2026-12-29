/** Issue 379: Month end's two lists as the server gives them; figures made up. */
import type { BacksWithoutNote, WaitingNotes } from '../../src/lib/periodClose';

const account = '3389 - Phải trả, phải nộp khác';

export const WAITING_NOTES: WaitingNotes = {
  count: 4,
  account,
  documents: [
    {
      name: 'PINV-1006',
      date: '2026-08-12',
      party: 'Công ty Hoa Sen',
      receipt: 'PREC-1004',
      goods: [{ item: 'Gạch men 60x60', units: 3 }],
      amount: '300000',
      later: [],
      others: [
        {
          name: 'PREC-1007',
          item: 'Gạch men 60x60',
          units: 3,
          rate: 80000,
          approved: {
            person: 'Nguyễn Thị Mẫu',
            decidedAt: '2026-08-12T03:20:00.000Z',
          },
          since: {
            count: 5,
            most: '60000',
            documents: ['1021', '1022', '1024', '1025', '1027'].map((n) => ({
              schemaName: 'Shipment',
              name: `SHPM-${n}`,
            })),
          },
        },
      ],
    },
    {
      name: 'PINV-1011',
      date: '2026-08-17',
      party: 'Công ty Bình Minh',
      receipt: 'PREC-1009',
      goods: [{ item: 'Sơn trắng 5L', units: 4, left: 1 }],
      amount: '1200000',
      later: [],
      others: [],
    },
    {
      name: 'PINV-1013',
      date: '2026-08-29',
      party: 'Công ty Bình Minh',
      receipt: 'PREC-1010',
      goods: [{ item: 'Cọ lăn', units: 2 }],
      amount: '90000',
      later: [{ name: 'PREC-1015', date: '2026-09-02' }],
      others: [],
    },
    {
      name: 'PINV-1014',
      date: '2026-08-30',
      party: 'Công ty Hoa Sen',
      receipt: 'PREC-1011',
      goods: [{ item: 'Keo dán gạch 25 kg', units: 1 }],
      amount: '110000',
      later: [],
      others: [
        {
          name: 'PREC-1013',
          item: 'Keo dán gạch 25 kg',
          units: 1,
          rate: 100000,
          isSame: true,
        },
      ],
    },
  ],
};

export const BACKS_WITHOUT_NOTE: BacksWithoutNote = {
  count: 4,
  account,
  documents: [
    {
      name: 'PREC-1008',
      date: '2026-08-14',
      party: 'Công ty Hoa Sen',
      receipt: 'PREC-1004',
      goods: [{ item: 'Gạch men 60x60', units: 2 }],
      amount: '200000',
      owed: '220000',
      isPaid: false,
      later: [],
    },
    {
      name: 'PREC-1010',
      date: '2026-08-20',
      party: 'Công ty Hoa Sen',
      receipt: 'PREC-1005',
      goods: [{ item: 'Keo dán gạch', units: 1 }],
      amount: '100000',
      owed: '110000',
      isPaid: false,
      open: '49500',
      later: [],
    },
    {
      name: 'PREC-1012',
      date: '2026-08-30',
      party: 'Công ty Bình Minh',
      receipt: 'PREC-1009',
      goods: [{ item: 'Sơn trắng 5L', units: 1 }],
      amount: '300000',
      owed: '330000',
      isPaid: true,
      later: [{ name: 'PINV-1016', date: '2026-09-03' }],
    },
    {
      name: 'PREC-1018',
      date: '2026-09-02',
      party: 'Công ty Bình Minh',
      receipt: 'PREC-1017',
      goods: [{ item: 'Ống nhựa D27', units: 2 }],
      amount: '160000',
      owed: '176000',
      isPaid: false,
      later: [],
      ifOn: [{ item: 'Ống nhựa D27', bill: 'PINV-1019' }],
    },
  ],
};
