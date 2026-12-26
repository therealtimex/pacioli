/**
 * Issue 310: which answers belong to a message. Everything else is kept too,
 * and says why the owner has to look at it.
 */
import { needsCare } from '../asking/besideView';
import test from 'tape';
import type { AskMessage } from '../asking/messages';
import { Came, cameFrom, Known, NotTied, whyNotTied } from '../asking/tie';
import type { AskPerson } from '../asking/viewTypes';

const message: AskMessage = {
  name: 'message-7',
  messageNumber: 7,
  person: 'lan',
  kind: 'first',
  remindsOf: null,
  messageText: 'sample',
  channel: 'zalo',
  addressEnd: '5678',
  addressMark: 'mark',
  questions: ['q1'],
  givenOutAt: '2026-06-16T03:00:00.000Z',
  goodUntil: '2026-06-16T03:10:00.000Z',
  outcome: 'sent',
  outcomeAt: '2026-06-16T03:01:00.000Z',
  outcomeBy: 'agent',
  noReminder: false,
  withoutNumber: [],
};
const lan: AskPerson = {
  id: 'lan',
  person: 'Lan',
  party: 'Sample Co',
  accounts: [],
  channel: 'zalo',
  address: '+84912345678',
  addressEnd: '5678',
  language: 'vi',
  state: 'approved',
  replaces: null,
  approvedAt: '2026-06-15T03:00:00.000Z',
  approvedBy: 'owner',
};
const came: Came = {
  number: 7,
  person: null,
  channel: 'zalo',
  fromAddress: '0912 345 678',
};
const known: Known = { behind: false, message, to: lan, country: 'vn' };

test('310 answer: a link or an account number, not a date or an amount', (t) => {
  for (const harmless of [
    'Dạ đúng, 33.000.000 là tiền hàng tháng 11.',
    'Đã chuyển 15.500.000đ ngày 26.12.2026',
    'Paid on 2026-12-26',
    'Ngày 5/12/2026, 1,250,000 VND.',
    'Tiền thuê văn phòng tháng 12.',
  ])
    t.notOk(needsCare(harmless), harmless);
  for (const careful of [
    'tải file ở hoadon.xyz/a',
    'https://mau.example',
    'www.mau.vn',
    'TK mới 001.100.412.345',
    '0011 0041 2345 6',
    'Chuyen 5.000.000 vao 0123456789',
    'Từ 26.12.2026 trả vào 0123-456-789',
  ])
    t.ok(needsCare(careful), careful);
  t.end();
});

test('310 answer: tied only from the approved address, to that message', (t) => {
  t.equal(whyNotTied(came, known), null, 'one number, written another way');
  t.equal(whyNotTied({ ...came, person: 'lan' }, known), null);
  const not: [NotTied, Partial<Came>, Partial<Known>][] = [
    ['restored', {}, { behind: true }],
    ['noNumber', { number: null }, {}],
    ['noSuchMessage', { number: 8 }, { message: undefined }],
    ['notThisPerson', { person: 'hung' }, {}],
    ['personRemoved', {}, { to: undefined }],
    ['notApproved', {}, { to: { ...lan, state: 'changed' } }],
    ['notApproved', {}, { to: { ...lan, state: 'earlierKey' } }],
    ['otherAddress', { fromAddress: '0912345679' }, {}],
    ['otherAddress', { channel: 'whatsapp' }, {}],
    ['otherAddress', { fromAddress: 'Lan' }, {}],
    ['otherAddress', { fromAddress: '' }, {}],
    ['messageFailed', {}, { message: { ...message, outcome: 'failed' } }],
  ];
  for (const [why, c, k] of not)
    t.equal(
      whyNotTied({ ...came, ...c }, { ...known, ...k }),
      why,
      `${why}: ${JSON.stringify(c)}`
    );
  for (const outcome of [null, 'unknown'] as const)
    t.equal(
      whyNotTied(came, { ...known, message: { ...message, outcome } }),
      null,
      'whoever answers has got it'
    );
  for (const state of ['partyChanged', 'standsForMany'] as const)
    t.equal(
      whyNotTied(came, { ...known, to: { ...lan, state } }),
      null,
      `${state}: nobody is asked any more, but this address was approved`
    );
  t.end();
});

test('310 answer: an e-mail address with a name before it', (t) => {
  const mail = (from: string) => cameFrom('email', from, 'vn');
  t.equal(mail('lan@client.example'), 'lan@client.example');
  t.equal(mail('Lan Mẫu <lan@client.example>'), 'lan@client.example');
  t.equal(
    mail('"lan@client.example" <x@other.example>'),
    'x@other.example',
    'the name can say anything'
  );
  for (const from of [
    '<lan@client.example> <x@other.example>',
    'lan@client.example, x@other.example',
    '<lan@client.example> x@other.example',
    'lan',
  ])
    t.equal(mail(from), null, `not one address: ${from}`);
  const to: AskPerson = {
    ...{ ...lan, channel: 'email', address: 'Lan@Client.example' },
  };
  const asked: Known = {
    ...known,
    to,
    message: { ...message, channel: 'email' },
  };
  const from = (fromAddress: string) =>
    whyNotTied({ ...came, channel: 'email', fromAddress }, asked);
  t.equal(from('Lan <lan@client.example>'), null, 'capitals make no other');
  t.equal(from('lan@client.example <x@other.example>'), 'otherAddress');
  t.end();
});
