/**
 * Issue 310: the message that Pacioli writes to a person. What it can name is
 * the list the owner was shown when they approved the person, field by field.
 */
import test from 'tape';
import { tightens } from '../asking/limits';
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
const to = { personName: 'Lan', companyName: 'Sample Co', messageNumber: 12 };

test('310 message: names what was promised, and nothing else', (t) => {
  const named = (parts: object, about: object) =>
    Object.keys({ ...parts, ...about }).filter((k) => k !== 'about');
  t.deepEqual(named(to, bill).sort(), [...FIELDS_OF.party].sort());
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
    messageText('en', { ...to, about: [bill] }),
    [
      'Hello Lan,',
      'This is the automated bookkeeping assistant of Sample Co. We have a question about:',
      'Your invoice HD-77 of 3 December 2026, 5,000,000 VND, our number PINV-1001\nWhich month is this for?',
      'Please answer in this conversation.',
      "This is not a request to pay and doesn't confirm what anyone owes. Your answer approves nothing.",
      'Message 12',
    ].join('\n\n')
  );
  const vi = messageText('vi', { ...to, about: [bill] });
  t.match(vi, /Hóa đơn của bạn HD-77 ngày 03\/12\/2026, 5\.000\.000 VND/);
  t.match(vi, /không xác nhận công nợ của bên nào/);
  const pl = messageText('pl', { ...to, about: [line] });
  t.match(pl, /wypłata 1\u00a0234,50 USD z 04\.12\.2026/);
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
