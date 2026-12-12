/**
 * task k113 (issue 113 C7): a synthetic Vietnamese cooperative's charter,
 * members and checks, for the gallery's cooperative entries.
 */
import type { CooperativeSettings, CoopCharterView } from '../../src/lib/api';
import type { CoopCheck } from '../../src/lib/cooperative';

export const RULES: CoopCharterView = {
  effectiveFrom: '2026-01-01',
  kind: 'cooperative',
  kindLabel: 'Cooperative',
  funds: [
    {
      name: 'Quỹ đầu tư phát triển',
      fromMembersPercent: '20%',
      fromOthersPercent: '10%',
      indivisible: true,
      account: '418-01 - Quỹ đầu tư phát triển',
    },
    {
      name: 'Quỹ dự phòng tài chính',
      fromMembersPercent: '5%',
      fromOthersPercent: '5%',
      indivisible: false,
      account: '418-02 - Quỹ dự phòng tài chính',
    },
  ],
  useSharePercent: '70%',
  externalBasis: 'capital',
  externalBasisLabel: 'by capital',
  useMeasure: 'purchases',
  useMeasureLabel: 'Purchases from members',
  useMeasureItemGroup: null,
  useMeasureAccount: null,
  minInternalPercent: '50%',
  decidedBy: 'Chủ nhiệm HTX Mẫu',
};

export const COOP: CooperativeSettings = {
  asOf: '2026-07-01',
  charter: {
    inForce: RULES,
    changes: [
      {
        change: 'AA-0002',
        effectiveFrom: '2026-01-01',
        words: 'From 2026-01-01: …',
        withdrawable: true,
        rules: RULES,
      },
      {
        change: 'AA-0001',
        effectiveFrom: '2025-07-01',
        words: 'From 2025-07-01: …',
        withdrawable: false,
        rules: {
          ...RULES,
          effectiveFrom: '2025-07-01',
          useSharePercent: '60%',
        },
      },
    ],
  },
  members: {
    members: [
      {
        party: 'Nguyễn Văn An',
        kind: 'official',
        kindLabel: 'Official member',
        since: '2026-01-01',
        holdsCapital: true,
        capitalNote: null,
        words: '',
        capital: '30000000.00',
        capitalPercent: '60%',
      },
      {
        party: 'Trần Thị Bình',
        kind: 'associate-capital',
        kindLabel: 'Associate member with capital',
        since: '2026-02-01',
        holdsCapital: true,
        capitalNote: null,
        words: '',
        capital: '20000000.00',
        capitalPercent: '40%',
      },
    ],
    left: [
      {
        party: 'Lê Văn Cường',
        lastDay: '2026-06-30',
        words: '',
        capital: '0.00',
        capitalPercent: '0%',
      },
    ],
    capitalContributed: '50000000.00',
    changes: [
      {
        change: 'AA-0005',
        party: 'Lê Văn Cường',
        kind: 'left',
        effectiveFrom: '2026-06-30',
        decidedBy: 'Chủ nhiệm HTX Mẫu',
        withdrawable: true,
      },
      {
        change: 'AA-0004',
        party: 'Trần Thị Bình',
        kind: 'associate-capital',
        effectiveFrom: '2026-02-01',
        decidedBy: 'Chủ nhiệm HTX Mẫu',
        withdrawable: true,
      },
      {
        change: 'AA-0003',
        party: 'Nguyễn Văn An',
        kind: 'official',
        effectiveFrom: '2026-01-01',
        decidedBy: 'Chủ nhiệm HTX Mẫu',
        withdrawable: true,
      },
    ],
  },
  accounts: {
    membersCapital: '4111-01 - Vốn góp của thành viên',
    payableToMembers: '3388-01 - Phải trả thành viên',
  },
  notes: { preview: '', noMembers: null },
};

export const EMPTY: CooperativeSettings = {
  ...COOP,
  charter: { inForce: null, changes: [] },
  members: {
    members: [],
    left: [],
    capitalContributed: '0.00',
    changes: [],
  },
  accounts: { membersCapital: null, payableToMembers: null },
};

export const CHECKS_CONTRIBUTION: CoopCheck[] = [
  {
    check: 'memberCap',
    status: 'listed',
    words: 'The tool’s words.',
    source: 'Law on Cooperatives 2023, Art. 74.1',
    details: {
      party: 'Nguyễn Văn An',
      named: 1,
      capital: '34520000.00',
      capitalContributed: '100000000.00',
      percent: '34.52%',
      limitPercent: 30,
    },
  },
  {
    check: 'associatesCap',
    status: 'clear',
    words: 'The tool’s words.',
    source: 'Law on Cooperatives 2023, Art. 74.2',
    details: { percent: '20%', limitPercent: 30 },
  },
  {
    check: 'foreignCap',
    status: 'notChecked',
    words: 'The tool’s words.',
    source: 'Law on Cooperatives 2023, Art. 74.3',
    details: { limitPercent: 30 },
  },
];

export const CHECKS_RETURN: CoopCheck[] = [
  {
    check: 'memberCap',
    status: 'clear',
    words: 'The tool’s words.',
    details: {
      party: 'Trần Thị Bình',
      named: 1,
      percent: '18%',
      limitPercent: 30,
    },
  },
  {
    check: 'art90',
    status: 'listed',
    words: 'The tool’s words.',
    details: {
      party: 'Trần Thị Bình',
      date: '2026-06-30',
      receivable: '1200000.00',
      payable: '300000.00',
    },
  },
];

export const CHECKS_DISPOSAL: CoopCheck[] = [
  {
    check: 'indivisibleDisposal',
    status: 'listed',
    words: 'The tool’s words.',
    details: {
      asset: 'TS-0001',
      proceedsAccount: '1121 - Tiền Việt Nam',
      proceedsInFund: false,
    },
  },
];
