/**
 * Issue 310: the message that Pacioli writes to a person. What it can name is
 * the list the owner was shown when they approved the person, field by field.
 */
import test from 'tape';
import { endOf, phoneOf } from '../asking/address';
import { mayRemind, tightens } from '../asking/limits';
import {
  AboutDocument,
  AboutLine,
  exampleMessage,
  FIELDS_OF,
  messageText,
} from '../asking/message';
import type { AskLanguage } from '../asking/viewTypes';

const LANGUAGES: AskLanguage[] = ['vi', 'en', 'pl'];
const bill: AboutDocument = {
  documentKind: 'theirInvoice',
  theirNumber: 'HD-77',
  ownNumber: 'PINV-1001',
  documentDate: '2026-12-03',
  amount: { value: '5000000.00', currency: 'VND' },
  sentence: 'Which month is this for?',
};
const line: AboutLine = {
  lineDate: '2026-12-04',
  lineAmount: { value: '-1234.5', currency: 'USD' },
  direction: 'out',
  accountEnd: '4321',
  sentence: 'What was this for?',
};
const to = {
  ...{ personName: 'Lan', companyName: 'Sample Co', messageNumber: 12 },
  askedOn: '2026-12-01',
};

test('310 message: names what was promised, and nothing else', (t) => {
  const named = (parts: object, about: object) =>
    Object.keys({ ...parts, ...about }).filter((k) => k !== 'about');
  // An outsider's sentence is a ready question, and the owner is told so.
  t.deepEqual(
    named(to, bill).sort(),
    FIELDS_OF.party.map((f) => (f === 'readyQuestion' ? 'sentence' : f)).sort()
  );
  t.deepEqual(named(to, line).sort(), [...FIELDS_OF.company].sort());

  // Each field is seen in the text, so none stands in the list for nothing.
  for (const lang of LANGUAGES) {
    const doc = messageText(lang, { ...to, about: [bill] });
    for (const seen of ['Lan', 'Sample Co', 'HD-77', 'PINV-1001', '12'])
      t.ok(doc.includes(seen), `${lang}: ${seen}`);
    t.ok(doc.includes(bill.sentence), lang);
    const moved = messageText(lang, { ...to, about: [line] });
    t.ok(moved.includes('4321'), `${lang}: the end of the account`);
    t.notOk(moved.includes('-1'), `${lang}: in or out, never a minus`);
  }
  t.end();
});

test('310 message: the text, word for word', (t) => {
  t.equal(
    messageText('en', { ...to, askedOn: null, about: [bill] }),
    [
      'Hello Lan,',
      'This is the automated bookkeeping assistant of Sample Co. We have a question about:',
      'Your invoice HD-77 of 3 December 2026, 5,000,000 VND, our number PINV-1001\nWhich month is this for?',
      'Please answer in this conversation.',
      "This is not a request to pay and doesn't confirm what anyone owes. Your answer approves nothing.",
      'Message 12',
    ].join('\n\n')
  );
  const vi = messageText('vi', { ...to, askedOn: null, about: [bill] });
  t.match(
    vi,
    /Hóa đơn của bên anh\/chị HD-77 ngày 03\/12\/2026, 5\.000\.000 VND/
  );
  t.match(vi, /không xác nhận công nợ của bên nào/);
  const pl = messageText('pl', { ...to, askedOn: null, about: [line] });
  t.match(pl, /wydatek 1\u00a0234,50 USD z 04\.12\.2026/);
  t.end();
});

test('310 message: the second time says so, and never that somebody owes', (t) => {
  for (const [lang, said] of [
    ['en', 'We asked you about this on 1 December 2026 and may have'],
    ['vi', 'Chúng tôi đã hỏi anh/chị về việc này ngày 01/12/2026 và'],
    ['pl', 'Pytaliśmy o to 01.12.2026 i mogliśmy przeoczyć'],
  ] as const) {
    const second = messageText(lang, { ...to, about: [bill] });
    const first = messageText(lang, { ...to, askedOn: null, about: [bill] });
    t.ok(second.includes(said), lang);
    t.notOk(first.includes(said), `${lang}: not in a first one`);
    t.equal(
      second
        .split('\n\n')
        .filter((p) => !p.includes(said))
        .join('\n\n'),
      first,
      `${lang}: one line more, nothing else`
    );
    t.notOk(/remind|nhắc|ponagl|przypomn/i.test(second), `${lang}: its words`);
  }
  t.end();
});

test('310 limits: two working days before anybody is asked again', (t) => {
  const week = { weekdays: [1, 2, 3, 4, 5], daysOff: ['2026-06-17'] };
  const may = (asked: string, today: string, of = week) =>
    mayRemind(of, asked, today);
  // 2026-06-15 is a Monday.
  t.notOk(may('2026-06-15', '2026-06-15'), 'the same day');
  t.notOk(may('2026-06-15', '2026-06-16'), 'one day');
  t.notOk(may('2026-06-15', '2026-06-17'), 'a day off counts for nothing');
  t.ok(may('2026-06-15', '2026-06-18'));
  t.notOk(may('2026-06-19', '2026-06-22'), 'Friday to Monday is one');
  t.ok(may('2026-06-19', '2026-06-23'));
  t.ok(
    may('2026-06-19', '2026-06-21', { weekdays: [6, 7], daysOff: [] }),
    'by the owner’s weekdays'
  );
  t.notOk(may('2026-06-19', '2026-06-01'), 'a clock moved back');
  t.end();
});

test('310 message: a draft has no amount; several are numbered', (t) => {
  const draft = { ...bill, amount: null, theirNumber: 'PINV-1001' };
  const text = messageText('en', { ...to, about: [draft, bill] });
  t.match(text, /1\. Your invoice PINV-1001 of 3 December 2026\n/);
  t.match(text, /2\. Your invoice HD-77/);
  t.equal(text.split('5,000,000').length, 2, 'only the posted one');
  const unnamed = messageText('en', {
    ...to,
    about: [{ ...bill, theirNumber: null }],
  });
  t.match(unnamed, /Your invoice of 3 December 2026, 5,000,000 VND/);
  t.end();
});

test('310 message: the example has everything that can go out', (t) => {
  for (const lang of LANGUAGES) {
    const say = (of: 'party' | 'company', ends: string[]) =>
      exampleMessage(lang, {
        ...to,
        of,
        ends,
        currency: 'VND',
        day: '2026-12-26',
      });
    t.match(say('party', []), /ABC-123.*PINV-0000/s, lang);
    const sold = exampleMessage(lang, {
      ...{ ...to, of: 'party', ends: [], buys: true },
      ...{ currency: 'USD', day: '2026-12-26' },
    });
    t.match(sold, /ABC-123.*SINV-0000/s, `${lang}: to a customer, our invoice`);
    t.notOk(/PINV/.test(sold), lang);
    t.match(sold, /1\D?250[.,]00 USD/, `${lang}: an everyday sum`);
    t.match(say('company', ['1111', '2222']), /1111.*2222/s, lang);
    t.notOk(/null|undefined/.test(say('company', [])), lang);
  }
  t.end();
});

test('310 limits: what only refuses more, each limit by itself', (t) => {
  const now = {
    ...{ perDay: 5, perPerson: 2, from: '09:00', to: '17:00' },
    ...{ weekdays: [1, 2, 3], daysOff: ['2027-01-01'] },
  };
  const tighter = {
    ...{ perDay: 4, perPerson: 1, from: '10:00', to: '16:00' },
    ...{ weekdays: [1, 2], daysOff: ['2027-01-01', '2027-02-05'] },
  };
  const looser = {
    ...{ perDay: 6, perPerson: 3, from: '08:59', to: '17:01' },
    ...{ weekdays: [1, 2, 3, 6], daysOff: [] },
  };
  t.ok(tightens(now, now), 'the same');
  t.ok(tightens(now, tighter), 'all of them');
  for (const [k, v] of Object.entries(looser))
    t.notOk(tightens(now, { ...tighter, [k]: v }), `${k} is looser`);
  t.end();
});

test('310 address: one telephone number, one way to write it', (t) => {
  const same: [string, string, string[]][] = [
    ['vn', '+84912345678', ['0912 345 678', '84912345678', '0084912345678']],
    ['vn', '+84912345678', ['+84 (0)912-345-678', '912345678']],
    ['vn', '+842438251234', ['024 3825 1234', '+84 24 3825 1234']],
    ['pl', '+48600100200', ['600 100 200', '+48 600-100-200', '48600100200']],
    ['sg', '+6591234567', ['9123 4567', '+65 9123 4567', '6591234567']],
    ['us', '+12125551234', ['(212) 555-1234', '1 212 555 1234']],
    ['us', '+12125551234', ['+1 212.555.1234']],
    ['in', '+919876543210', ['98765 43210', '098765 43210', '919876543210']],
    ['ch', '+41791234567', ['+41 79 123 45 67', '0041 79 123 45 67']],
  ];
  for (const [country, kept, typed] of same)
    for (const v of typed)
      t.equal(phoneOf(v, country), kept, `${country} ${v}`);
  t.notEqual(
    phoneOf('212 555 1234', 'us'),
    phoneOf('312 555 1234', 'us'),
    'another area code is another person'
  );
  for (const [country, v] of [
    ['ch', '079 123 45 67'],
    ['', '0912 345 678'],
    ['vn', '0912 345 67'],
    ['sg', '+65 9123 456'],
    ['vn', '1203630251@g.us'],
    ['vn', '-1001234567890'],
  ])
    t.equal(phoneOf(v, country), null, `${country} ${v}: refused`);
  t.deepEqual(
    ['+84912345678', 'lan@minhan.example', '@lanmau'].map(endOf),
    ['5678', '@minhan.example', 'au'],
    'what a list shows'
  );
  t.end();
});
