/**
 * Issue 310: the agent's one sentence to somebody outside. What may go out,
 * what may not, in the three languages. All names are made up.
 */
import test from 'tape';
import {
  FAULT_WORDS,
  READY,
  SENTENCE_AT_MOST,
  SentenceContext,
  SentenceFault,
  sentenceRefusal,
  written,
} from '../asking/sentence';
import type { AskLanguage } from '../asking/viewTypes';

const about = (language: AskLanguage, more: Partial<SentenceContext> = {}) => ({
  language,
  numbers: ['ABC-0012345', 'PINV-1007', '1.250.000'],
  day: '2026-12-05',
  own: ['Lan Mẫu', 'Công ty TNHH Minh An', 'Cửa Hàng Mẫu'],
  others: [
    'Công ty TNHH Hòa Phát Mẫu',
    'Nguyễn Văn Thành Nam',
    'Điện',
    'Minh An Phát',
    'Blue Sample Ltd',
    'Zielony Przykład sp. z o.o.',
    'Khách lẻ',
  ],
  ...more,
});
const line = (language: AskLanguage) =>
  about(language, {
    bankText: {
      description: 'CK MUA VAT TU CONG TRINH MAU SO BA',
      counterparty: 'TRAN THI MAU HOA',
    },
  });
const said = (s: string, c: SentenceContext) =>
  sentenceRefusal(written(s), c)?.fault ?? 'passes';

const PASS: Record<AskLanguage, string[]> = {
  en: [
    'What was this payment for?',
    'Which project does this belong to, the shop or the flat?',
    'Is this the rent for 12/2026?',
    'Is it for the 3 chairs you brought on 5 December?',
    'Does ABC-0012345 replace an earlier invoice?',
    'Can you tell us which contract it belongs to?',
    'Did Minh An deliver everything on it?',
    'Was this a refund (a part of it, or all of it)?',
    'Is the exchange rate on it the one of that day?',
    'Who paid this, you or your company?',
  ],
  vi: [
    'Khoản này trả cho việc gì?',
    'Khoản này là gì?',
    'Đây có phải là tiền thuê nhà tháng 12/2026 không?',
    'Hóa đơn này thay cho hóa đơn nào?',
    'Vui lòng cho biết khoản này thuộc công trình nào?',
    'Chị Lan Mẫu trả lời giúp: khoản này của tháng nào?',
    'Tỷ giá trên hóa đơn là của ngày nào?',
    'Khoản này là chi cho cửa hàng hay cho công ty?',
    'Đã trả hàng ngày 5/12 chưa, hay còn 2 cái?',
    'Hóa đơn này của năm 2026 phải không?',
  ],
  pl: [
    'Czego dotyczyła ta płatność?',
    'Do której umowy to należy?',
    'Czy to czynsz za 12/2026?',
    'Jak długo trwała ta usługa?',
    'Czy ta faktura zastępuje wcześniejszą?',
    'Proszę napisać, którego projektu to dotyczy?',
    'Czy mogą Państwo podać numer zamówienia?',
    'Kto to zapłacił?',
    'Czy to są te 3 krzesła z 5 grudnia?',
    'Czy to był wydatek firmowy, czy prywatny?',
  ],
};

const REFUSED: Record<AskLanguage, [SentenceFault, string][]> = {
  en: [
    ['question', 'Tell me what this was for.'],
    ['oneLine', 'What was this for?\nAnd this?'],
    ['link', 'Is it the one on example.test?'],
    ['link', 'Is it on www example?'],
    ['link', 'Does lan@example.test know?'],
    ['letters', 'What was this for 😀?'],
    ['letters', 'What was this *for*?'],
    ['letters', 'Whаt was this for?'],
    ['letters', 'What was \u200bthis for?'],
    ['number', 'Is it 0123 4567 890?'],
    ['number', 'Is it 01-23-45-67?'],
    ['number', 'Is it order 55012?'],
    ['number', 'Is it the 1.300.000 one?'],
    ['number', 'Is it 1 or 2 or 3 or 4 or 5?'],
    ['money', 'Was it 500k?'],
    ['money', 'Was it 20 USD?'],
    ['money', 'Was it $20?'],
    ['money', 'Was it five million?'],
    ['name', 'Was it for Hoa Phat Mau?'],
    ['name', 'Was it for blue sample?'],
    ['name', 'Was it Nguyen Van Thanh Nam?'],
    ['debt', 'Do you still owe this?'],
    ['debt', 'Is this invoice overdue?'],
    ['debt', 'Is it still unpaid?'],
    ['secret', 'What is your password?'],
    ['secret', 'What is your new account number?'],
    ['askToPay', 'Could you transfer the rest?'],
    ['askToPay', 'Will you pay this week?'],
    ['askToPay', 'Can you send us the money, please?'],
    ['askToPay', 'Would you settle it?'],
  ],
  vi: [
    ['question', 'Cho biết khoản này là gì.'],
    ['marks', 'Khoan nay la gi?'],
    ['money', 'Có phải năm triệu không?'],
    ['money', 'Có phải 5tr không?'],
    ['money', 'Có phải hai tỷ không?'],
    ['money', 'Có phải là 20 đồng không?'],
    ['money', 'Có phải nam trieu không?'],
    ['number', 'Có phải số 0912 345 678 không?'],
    ['name', 'Khoản này có phải của Hòa Phát Mẫu không?'],
    ['name', 'Khoản này có phải của HOA PHAT MAU không?'],
    ['name', 'Đây có phải là tiền Điện không?'],
    ['name', 'Bán cho Minh An Phát à?'],
    ['debt', 'Bên mình còn nợ bao nhiêu?'],
    ['debt', 'Hóa đơn này đã quá hạn chưa?'],
    ['debt', 'Khoản này chưa thanh toán à?'],
    ['debt', 'Khoản này phải trả khi nào?'],
    ['secret', 'Số tài khoản mới là gì?'],
    ['secret', 'Mật khẩu là gì?'],
    ['askToPay', 'Vui lòng thanh toán khoản này được không?'],
    ['askToPay', 'Vui lòng chuyen khoan khoản này được không?'],
    ['askToPay', 'Anh có thể chuyển phần còn lại không?'],
    ['askToPay', 'Nhờ chị trả phần còn lại nhé?'],
    ['askToPay', 'Bên mình gửi tiền giúp nhé?'],
  ],
  pl: [
    ['question', 'Proszę podać cel.'],
    ['money', 'Czy to było pięć tysięcy?'],
    ['money', 'Czy to było 20 zł?'],
    ['money', 'Czy to dwa miliony?'],
    ['name', 'Czy to dla Zielony Przyklad?'],
    ['debt', 'Czy to stary dług?'],
    ['debt', 'Czy ta faktura jest zaległa?'],
    ['debt', 'Czy to jeszcze niezapłacone?'],
    ['secret', 'Jaki jest numer konta?'],
    ['secret', 'Jakie jest hasło?'],
    ['askToPay', 'Czy mogą Państwo zapłacić?'],
    ['askToPay', 'Czy możecie przelać resztę?'],
    ['askToPay', 'Proszę wpłacić dzisiaj?'],
    ['askToPay', 'Czy moga Panstwo wyslac przelew?'],
  ],
};

for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`310 sentence: ${lang}, what may go out`, (t) => {
    for (const s of PASS[lang]) t.equal(said(s, about(lang)), 'passes', s);
    t.end();
  });
  test(`310 sentence: ${lang}, what may not`, (t) => {
    for (const [fault, s] of REFUSED[lang])
      t.equal(said(s, about(lang)), fault, s);
    t.end();
  });
  test(`310 sentence: ${lang}, the ready ones pass, for everybody`, (t) => {
    for (const [id, words] of Object.entries(READY))
      for (const c of [about(lang), line(lang)])
        t.equal(said(words[lang], c), 'passes', `${id}: ${words[lang]}`);
    t.end();
  });
}

test('310 sentence: another language than the person’s gets no further', (t) => {
  const all = Object.values(REFUSED).flat();
  for (const lang of ['en', 'vi', 'pl'] as const)
    for (const [fault, s] of all) {
      // Vietnamese typed without its marks is known only as Vietnamese.
      if (lang !== 'vi' && /trieu|chuyen khoan|Khoan nay/.test(s)) continue;
      t.notEqual(said(s, about(lang)), 'passes', `${lang}, ${fault}: ${s}`);
    }
  t.end();
});

test('310 sentence: numbers that the message names', (t) => {
  const c = about('en');
  for (const s of [
    'Is 0012345 the right number?',
    'Is PINV-1007 a part of it?',
    'Is 1,250,000 the whole of it?',
    'Was it on 5/12 or on 05/12/2026?',
  ])
    t.equal(said(s, c), 'passes', s);
  // A draft: its amount isn't in the message, so not in the sentence either.
  const draft = { ...c, numbers: ['ABC-0012345', 'PINV-1007'] };
  t.equal(said('Is 1,250,000 the whole of it?', draft), 'number');
  t.equal(said('Is it 12.000.000?', c), 'number', 'not from pieces of them');
  t.end();
});

test('310 sentence: what the bank wrote stays here', (t) => {
  const c = line('vi');
  t.equal(said('Đây là tiền vật tư công trình phải không?', c), 'bankText');
  t.equal(said('Đây là tiền vật tư phải không?', c), 'passes', 'two words');
  t.equal(said('Trần Thị Mẫu Hoa là ai?', c), 'name');
  const party = about('vi');
  t.equal(said('Trần Thị Mẫu Hoa là ai?', party), 'passes', 'not on a line');
  t.end();
});

test('310 sentence: as long as it may be, and never changed', (t) => {
  const long = `${'a'.repeat(SENTENCE_AT_MOST - 1)}?`;
  t.equal(said(long, about('en')), 'passes');
  t.equal(said(`a${long}`, about('en')), 'length');
  t.equal(said('', about('en')), 'length');
  const typed = 'Khoản này là gì?'.normalize('NFD');
  t.equal(written(typed), 'Khoản này là gì?', 'one spelling, the same words');
  for (const fault of [...REFUSED.en, ...REFUSED.vi].map(([f]) => f))
    t.ok(FAULT_WORDS[fault], `${fault}: said in words`);
  const name = sentenceRefusal('Was it for Hoa Phat Mau?', about('en'));
  t.deepEqual(name, { fault: 'name', found: null }, 'whose name is not said');
  t.end();
});
