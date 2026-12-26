/** Issue 310: made-up people the agent may ask, for the gallery. */
import type { AnswersBeside } from '../../../agent-tools/viewTypes';
import type {
  AskAnswerView,
  AskingView,
  AskMessageView,
  AskPerson,
  EnteredPerson,
} from '../../../agent-tools/asking/viewTypes';

const person = (more: Partial<AskPerson>): AskPerson => ({
  id: 'ASK-00000001',
  person: 'Lan (sample)',
  party: 'Sample Supplies',
  accounts: [],
  channel: 'zalo',
  address: '+84900000001',
  addressEnd: '0001',
  language: 'vi',
  state: 'approved',
  replaces: null,
  approvedAt: '2026-12-12T09:14:00.000Z',
  approvedBy: 'Sample owner',
  ...more,
});
export const PARTY_PERSON = person({});
export const COMPANY_PERSON = person({
  id: 'ASK-00000002',
  person: 'Hung (sample)',
  party: null,
  accounts: [
    { account: '1010 - Sample Bank', end: '1234' },
    { account: '1020 - Second Bank', end: null },
  ],
  channel: 'email',
  address: 'hung@example.test',
  addressEnd: '@example.test',
  language: 'en',
});
export const ASKING: AskingView = {
  stopped: 'switchedOff',
  limits: {
    perDay: 5,
    perPerson: 1,
    from: '09:00',
    to: '17:00',
    weekdays: [1, 2, 3, 4, 5],
    daysOff: [],
  },
  timeZone: 'America/New_York',
  people: [],
  messages: [],
  answers: [],
  bankAccounts: ['1010 - Sample Bank', '1020 - Second Bank'],
};
// Text and fields as in agent-tools/asking/message.ts (testAskingPage310 compares).
export const ENTERED: EnteredPerson = {
  entered: { ...PARTY_PERSON, state: 'entered', approvedAt: null },
  mark: 'sample',
  example:
    'Kính gửi anh/chị Lan (sample),\n\nĐây là trợ lý kế toán tự động của Sample Company. Chúng tôi muốn hỏi về:\n\nHóa đơn của bên anh/chị ABC-123 ngày 12/12/2026, 1.250.000 VND, số của chúng tôi: PINV-0000\nKhoản này là gì?\n\nVui lòng trả lời ngay trong cuộc trò chuyện này.\n\nĐây không phải là yêu cầu thanh toán và không xác nhận công nợ của bên nào. Trả lời của anh/chị không phải là phê duyệt.\n\nTin nhắn số 1',
  fields: [
    'personName',
    'companyName',
    'documentKind',
    'theirNumber',
    'ownNumber',
    'documentDate',
    'amount',
    'readyQuestion',
    'askedOn',
    'messageNumber',
  ],
  ready: [
    'Khoản này là gì?',
    'Khoản này thanh toán cho những hóa đơn nào?',
    'Đây là tiền đặt cọc hay thanh toán cho hóa đơn?',
    'Khoản này thuộc hợp đồng hoặc đơn hàng nào?',
    'Khoản này có hóa đơn không, và chúng tôi xin bản sao được không?',
    'Khoản này là của tháng nào hoặc kỳ nào?',
    'Hàng hóa hoặc dịch vụ đã được giao chưa?',
    'Thông tin ở đây có gì sai hoặc chưa đủ không?',
  ],
};
export const ENTERED_COMPANY: EnteredPerson = {
  entered: { ...COMPANY_PERSON, state: 'entered', approvedAt: null },
  mark: 'sample',
  example:
    "Hello Hung (sample),\n\nThis is the automated bookkeeping assistant of Sample Company. We have a question about:\n\n1,250,000 VND paid out on 12 December 2026, our account ending in 1234\nWhat was this for?\n\nPlease answer in this conversation.\n\nThis is not a request to pay and doesn't confirm what anyone owes. Your answer approves nothing.\n\nMessage 1",
  fields: [
    'personName',
    'companyName',
    'lineDate',
    'lineAmount',
    'direction',
    'accountEnd',
    'sentence',
    'askedOn',
    'messageNumber',
  ],
  ready: [],
};

const message = (more: Partial<AskMessageView>): AskMessageView => ({
  number: 2,
  person: COMPANY_PERSON.person,
  channel: COMPANY_PERSON.channel,
  addressEnd: COMPANY_PERSON.addressEnd,
  text: ENTERED_COMPANY.example,
  givenOutAt: '2026-12-14T15:02:00.000Z',
  outcome: null,
  outcomeAt: null,
  settledBy: null,
  noReminder: false,
  withoutNumber: [],
  ...more,
});
/** One that nobody knows to be sent, one sent, one not. */
export const MESSAGES: AskMessageView[] = [
  message({}),
  message({
    number: 1,
    person: PARTY_PERSON.person,
    channel: PARTY_PERSON.channel,
    addressEnd: PARTY_PERSON.addressEnd,
    text: ENTERED.example,
    givenOutAt: '2026-12-12T14:20:00.000Z',
    outcome: 'sent',
    outcomeAt: '2026-12-12T14:21:00.000Z',
    withoutNumber: ['PINV-1002'],
  }),
];

const FILE = {
  fileName: 'contract-sample.pdf',
  mediaType: 'application/pdf',
  sha256: 'a'.repeat(64),
};
const answer = (more: Partial<AskAnswerView>): AskAnswerView => ({
  number: 1,
  person: PARTY_PERSON.person,
  to: PARTY_PERSON.person,
  fromOther: false,
  newAddress: false,
  fits: [],
  shown: false,
  message: 1,
  channel: 'zalo',
  text: 'Phí thiết kế tháng 11, theo hợp đồng số 12.',
  day: '2026-12-13',
  recordedAt: '2026-12-13T15:00:00.000Z',
  from: '0001',
  state: 'tied',
  why: null,
  careful: false,
  removed: false,
  onlyOwner: false,
  read: false,
  files: [],
  documents: [{ schemaName: 'PurchaseInvoice', name: 'PINV-1001' }],
  afterPosting: false,
  matchedLate: false,
  changedInFile: false,
  ...more,
});
/** One tied, one from another address, one that came too late. */
export const ANSWERS: AskAnswerView[] = [
  answer({
    number: 3,
    text: 'That was the deposit for the new office, not rent.',
    day: '2026-12-16',
    person: COMPANY_PERSON.person,
    message: 2,
    channel: 'email',
    from: '@example.test',
    documents: [{ schemaName: 'JournalEntry', name: 'JV-1004' }],
    afterPosting: true,
    matchedLate: false,
    files: [FILE],
  }),
  answer({
    number: 2,
    person: null,
    to: null,
    message: 1,
    text: 'Please pay to our new account 0123 456 789.',
    day: '2026-12-15',
    from: '0900 000 777',
    careful: true,
    state: 'unmatched',
    why: 'otherAddress',
    documents: [],
  }),
  answer({}),
];
/** What the owner matched though it came from another address. */
export const MATCHED: AskAnswerView = {
  ...ANSWERS[1],
  ...{ state: 'tied', why: null, from: '0777', to: PARTY_PERSON.person },
  fromOther: true,
  documents: ANSWERS[2].documents,
};
/** From an address approved after the message had gone to the earlier one. */
export const NEW_ADDRESS: AskAnswerView = {
  ...ANSWERS[2],
  ...{ number: 7, from: '0888', newAddress: true },
};
export const PUT_ASIDE: AskAnswerView[] = [
  { ...ANSWERS[1], state: 'putAside', from: '0777' },
  {
    ...ANSWERS[1],
    ...{ number: 4, from: '0777', text: '', careful: false, removed: true },
    state: 'putAside',
  },
  answer({ number: 5, onlyOwner: true }),
];
/** Beside an approval: an answer, one only the owner reads, one still open. */
export const BESIDE: AnswersBeside = {
  documents: [
    {
      schemaName: 'PurchaseInvoice',
      name: 'PINV-1001',
      answers: [
        {
          number: 1,
          person: PARTY_PERSON.person,
          channel: 'zalo',
          day: '2026-12-13',
          text: 'Phí thiết kế tháng 11, theo hợp đồng số 12.\nTài khoản mới: 0123 456 789',
          fromOther: false,
          newAddress: false,
          files: [FILE],
          careful: true,
          question: { text: 'Khoản này là gì?', message: 1, nth: 1, of: 2 },
          changedOn: '2026-12-14',
          about: null,
          afterPosting: false,
          matchedLate: false,
          changedInFile: false,
        },
        {
          number: 6,
          person: 'Mai (sample)',
          channel: 'email',
          day: '2026-12-14',
          text: null,
          fromOther: false,
          newAddress: false,
          files: [],
          careful: false,
          question: { text: 'What was this for?', message: 4, nth: 1, of: 1 },
          changedOn: null,
          about: null,
          afterPosting: false,
          matchedLate: false,
          changedInFile: false,
        },
      ],
      open: [
        {
          person: COMPANY_PERSON.person,
          askedOn: '2026-12-14',
          confirmed: false,
        },
      ],
      unmatched: [
        { number: 7, person: COMPANY_PERSON.person, day: '2026-12-15' },
      ],
    },
  ],
  shown: [1],
  words: '',
};
