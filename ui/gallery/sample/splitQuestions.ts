/**
 * Issue 265: a made-up cooperative's year that can't be split yet, for the
 * entries of the Income distribution page's questions and answers.
 */
import type {
  SplitAnswerView,
  SplitQuestionLineView,
  SplitQuestionsView,
} from '../../src/lib/splitQuestions';

export const MEMBERS = ['Nguyễn Văn An (sample)', 'Trần Thị Bình (sample)'];
const who = {
  by: 'Chủ nhiệm HTX Mẫu',
  at: '2027-01-15T02:00:00.000Z',
  reason: 'Theo ý kiến kế toán (sample)',
};

export const line = (
  o: Partial<SplitQuestionLineView> = {}
): SplitQuestionLineView => ({
  why: 'mark',
  documentType: 'PurchaseInvoice',
  document: 'PINV-1012',
  date: '2026-03-04',
  account: '632 - Giá vốn hàng bán',
  amount: '-4000000.00',
  party: 'Nhà cung cấp Mẫu',
  lines: ['line-1'],
  purposes: [
    { purpose: 'member-goods', names: [] },
    { purpose: 'member-services', names: [] },
    { purpose: 'others', names: [] },
  ],
  accountSides: [],
  ...o,
});

export const LINES: SplitQuestionLineView[] = [
  line(),
  line({
    document: 'PINV-1019',
    date: '2026-05-20',
    amount: '-6500000.00',
    lines: ['line-2'],
  }),
  line({
    why: 'nobody',
    documentType: 'JournalEntry',
    document: 'JV-1020',
    date: '2026-07-01',
    account: '5113 - Doanh thu dịch vụ',
    amount: '2000000.00',
    party: '',
    lines: ['line-3'],
    purposes: [
      { purpose: 'member-services', names: ['member', 'household'] },
      { purpose: 'others', names: [] },
    ],
  }),
];

export const QUESTIONS: SplitQuestionsView = {
  open: ['agreements', 'lines', 'management', 'tax'],
  agreements: [
    {
      party: MEMBERS[0],
      fiscalYear: '2026',
      amount: '100000000.00',
      first: '2026-02-10',
      last: '2026-11-03',
      documents: [
        {
          schemaName: 'SalesInvoice',
          name: 'SINV-1003',
          date: '2026-02-10',
          amount: '60000000.00',
        },
        {
          schemaName: 'SalesInvoice',
          name: 'SINV-1041',
          date: '2026-11-03',
          amount: '40000000.00',
        },
      ],
    },
    {
      party: MEMBERS[1],
      fiscalYear: '2026',
      amount: '40000000.00',
      first: '2026-06-01',
      last: '2026-06-01',
      documents: [
        {
          schemaName: 'SalesInvoice',
          name: 'SINV-1022',
          date: '2026-06-01',
          amount: '40000000.00',
        },
      ],
    },
  ],
  lines: LINES,
  management: { amount: '30000000.00', revenue: '250000000.00', moved: false },
  tax: { amount: '16000000.00', moved: false },
  shareable: ['632 - Giá vốn hàng bán'],
  members: MEMBERS,
};

/** Goods shipped in December, invoiced in January: 2027 decides. */
export const NEXT_YEAR: SplitQuestionsView['agreements'][number] = {
  party: MEMBERS[1],
  fiscalYear: '2027',
  amount: '-80000000.00',
  first: '2027-01-05',
  last: '2027-01-05',
  documents: [
    {
      schemaName: 'Shipment',
      name: 'SHPM-1007',
      date: '2026-12-30',
      amount: '-80000000.00',
      by: { schemaName: 'SalesInvoice', name: 'SINV-1058', date: '2027-01-05' },
    },
  ],
};

export const statement = (
  kind: string,
  value: Record<string, unknown>,
  moved = false
): SplitAnswerView => ({
  ...who,
  what: 'statement',
  kind,
  value,
  moved,
  takeBack: { withdrawCooperativeYear: { fiscalYear: '2026', kind } },
});

export const ANSWERS: SplitAnswerView[] = [
  statement('tax', { members: '4000000', others: '12000000', fund: '0' }),
  statement('management-basis', {
    numerator: '100000000',
    denominator: '250000000',
    words: 'theo doanh thu',
  }),
  {
    ...who,
    what: 'agreement',
    party: MEMBERS[0],
    began: '2025-01-01',
    ended: null,
    nothingIn: null,
    reaches: [{ fiscalYear: '2025', state: 'posted', entry: 'JV-0901' }],
    takeBack: { withdrawMemberAgreement: { change: 'APA-0201' } },
  },
  {
    ...who,
    what: 'agreement',
    party: MEMBERS[1],
    began: '2026-01-01',
    ended: '2026-12-31',
    nothingIn: '2026',
    reaches: [],
    takeBack: { withdrawMemberAgreement: { change: 'APA-0202' } },
  },
  {
    ...who,
    what: 'mark',
    documentType: 'JournalEntry',
    document: 'JV-1020',
    date: '2026-07-01',
    account: '5113 - Doanh thu dịch vụ',
    amount: '-2000000.00',
    purpose: 'member-services',
    member: MEMBERS[0],
    ofHousehold: true,
    reaches: [],
    takeBack: {
      withdrawCooperativePurpose: {
        documentType: 'JournalEntry',
        document: 'JV-1020',
        line: 'line-3',
      },
    },
  },
];

/** The answer to a save, as far as these components read it. */
export const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0210',
};
