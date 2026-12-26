/** Issue 310: made-up people the agent may ask, for the gallery. */
import type {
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
  }),
];
