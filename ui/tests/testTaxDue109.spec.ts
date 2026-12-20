/**
 * issue 109 F (task vn11): when a Vietnamese return is due, in words, and
 * the 80% of the corporate tax before and after the fourth quarter's last
 * day: still due, short, partly paid since, and paid late in full (which
 * isn't told it still owes). In the three languages.
 */
import path from 'path';
import test from 'tape';
import * as cit from '../gallery/sample/pitReturn';
import { CIT_RETURN_PAYABLE } from '../gallery/sample/citReturn';
import * as vat from '../gallery/sample/vatReturn';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { provisionalShortWords, taxDueWords } from '../src/lib/taxDue';
import { allNodes, mountPage, textOf } from './sfc';

type Vars = Record<string, string | number>;
const tOf = (lang: Lang) => (key: string, vars?: Vars) => {
  const words = translate(lang, key, vars);
  if (words === key) throw new Error(`${lang}: no words for ${key}`);
  return words;
};
const same = (v: string) => v;
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const due = (dueOn: string, onHoliday = false) => ({
  dueOn,
  lawDay: dueOn,
  onHoliday,
  source: '',
  note: '',
});

test('issue 109 F: when it is due, before and after, and the April holidays', (t) => {
  const en = tOf('en');
  const d = due('2027-02-01');
  t.equal(
    taxDueWords(d, '2027-02-01', en, same),
    'The form and any tax to pay are both due by 2027-02-01.',
    'on the last day it is still due'
  );
  t.equal(
    taxDueWords(d, '2027-02-02', en, same),
    'The form and any tax to pay were both due by 2027-02-01.',
    'the day after'
  );
  for (const lang of LANGS) {
    const words = taxDueWords(
      due('2027-04-30', true),
      '2027-04-01',
      tOf(lang),
      same
    );
    t.notOk(/2027-04-30|\{/.test(words), `${lang}: no date for the holiday`);
    t.ok(/30.*1.*2027/.test(words), `${lang}: both holidays and the year`);
  }
  t.end();
});

const short = (more: object = {}) => ({
  against: 'annualFinalised',
  paid: '10',
  required: '16',
  shortfall: '6',
  dueOn: '2027-02-01',
  paidLate: '0.00',
  stillShort: '6.00',
  ...more,
});
const say = (i: Record<string, unknown>, today: string, lang: Lang = 'en') =>
  provisionalShortWords(i, today, tOf(lang), same, same);

test('issue 109 F: the 80%, while there is time and once it has passed', (t) => {
  t.equal(
    say(short(), '2027-02-01'),
    'Paid so far: 10. To reach 80% of the finalised tax (16), another 6 is due by 2027-02-01.',
    'the last day: still time, no interest'
  );
  t.equal(
    say(short(), '2027-02-02'),
    'Paid by 2027-02-01: 10. That is below 80% of the finalised tax (16), short by 6. Interest runs on it from the next day until it is paid.',
    'the day after: short, and interest runs'
  );
  t.notOk(
    /Interest/.test(say(short({ against: 'annualEstimate' }), '2027-02-02')),
    'against the estimate: no interest said, the rule is on the final tax'
  );
  t.equal(
    say(short({ paidLate: '5.00', stillShort: '1.00' }), '2027-03-01'),
    'Paid by 2027-02-01: 10. That is below 80% of the finalised tax (16), short by 6. Interest runs on it from the next day until it is paid. Paid since then: 5.00. Still short: 1.00.',
    'part of it paid since'
  );
  t.equal(
    say(short({ paidLate: '6.00', stillShort: '0.00' }), '2027-02-01'),
    'Paid so far: 10. To reach 80% of the finalised tax (16), another 6 is due by 2027-02-01.',
    'a payment dated later isn’t "since" before the day has passed'
  );
  t.end();
});

test('issue 109 F (the lead’s pin): paid late and in full isn’t told it still owes', (t) => {
  const full = short({ paidLate: '6.00', stillShort: '0.00' });
  t.equal(
    say(full, '2027-03-01'),
    'Paid by 2027-02-01: 10. That is below 80% of the finalised tax (16), short by 6. Paid since then: 6.00. Nothing is still short; interest may have run until it was paid.',
    'only that interest may have run'
  );
  const still = { en: 'Still short', vi: 'Còn thiếu', pl: 'Nadal brakuje' };
  for (const lang of LANGS) {
    const words = say(full, '2027-03-01', lang);
    t.notOk(words.includes(still[lang as 'en']), `${lang}: nothing owed`);
    t.notOk(/\{/.test(words), `${lang}: every blank filled`);
    t.ok(
      say(
        short({ paidLate: '5.00', stillShort: '1.00' }),
        '2027-03-01',
        lang
      ).includes(still[lang as 'en']),
      `${lang}: said when something is`
    );
  }
  t.end();
});

const mountSheet = (name: string, props: Record<string, unknown>) =>
  mountPage(path.resolve(__dirname, `../src/components/${name}.vue`), {
    props,
  });

test('issue 109 F (verifier S2): another payment may be for the rest of the year: no figure is said to be short', (t) => {
  const i = { paidLate: '2.00', stillShort: null, otherPaid: '6.00' };
  t.equal(
    say(short(i), '2027-04-01'),
    'Paid by 2027-02-01: 10. That is below 80% of the finalised tax (16), short by 6. Interest runs on it from the next day until it is paid. Paid since then for what was set aside in 2026: 2.00. Another 6.00 of this tax was paid in 2027. If any of it was for the rest of 2026’s tax, booked in 2027, it isn’t counted here, so what is still short isn’t known. To count it, give that tax as an earlier year’s on the 2027 CIT return.',
    'what is known, what isn’t, and what to do'
  );
  for (const lang of LANGS) {
    const none = say(short({ ...i, paidLate: '0.00' }), '2027-04-01', lang);
    t.ok(/6\.00/.test(none), `${lang}: named with nothing late on Q4 too`);
    t.notOk(
      /\{|null|undefined/.test(say(short(i), '2027-04-01', lang) + none),
      `${lang}: every blank filled`
    );
  }
  t.end();
});

test('issue 109 F: each return shows when it is due, and none without a date', async (t) => {
  for (const [name, prop, ret] of [
    ['VatReturnSheet', 'ret', Object.values(vat).find(isReturn)],
    ['PitReturnSheet', 'ret', cit.PIT_RETURN_Q3],
    ['CitReturnSheet', 'ret', CIT_RETURN_PAYABLE],
  ] as [string, string, { deadline: object }][]) {
    const page = await mountSheet(name, { [prop]: ret });
    t.equal(page.byTest('tax-due').length, 1, `${name}: said once`);
    page.unmount();
    const none = await mountSheet(name, { [prop]: { ...ret, deadline: null } });
    t.equal(none.byTest('tax-due').length, 0, `${name}: no date, no line`);
    none.unmount();
  }
});

test('#216: an attested revenue-method cooperative sees only a framed profit comparison', async (t) => {
  const page = await mountSheet('CitReturnSheet', {
    ret: CIT_RETURN_PAYABLE,
    comparison: true,
  });
  t.equal(page.byTest('tax-due').length, 0, 'no filing or payment deadline');
  t.equal(page.byTest('cit-return-result').length, 0, 'no standalone payable result');
  t.equal(page.byTest('cit-return-provisional').length, 0, 'no provisional payment instruction');
  t.equal(page.byTest('cit-return-comparison-frame').length, 1, 'formal rows sit in a comparison frame');
  t.equal(page.byTest('cit-return-lines').length, 1, 'formal rows remain available to compare');
  page.unmount();
  t.end();
});

test('issue 109 F (verifier S4-1): no weekend note where the day is said in words', async (t) => {
  for (const [onHoliday, n] of [
    [false, 1],
    [true, 0],
  ] as [boolean, number][]) {
    const page = await mountSheet('TaxDueLine', {
      deadline: due('2027-04-30', onHoliday),
      today: '2027-04-01',
    });
    t.equal(
      textOf(page.byTest('tax-due')[0]).split('Weekends').length - 1,
      n,
      onHoliday ? 'in words: no note' : 'a date: the note'
    );
    page.unmount();
  }
});

test('issue 109 F: CIT by quarter: each quarter’s last day, and reached late', async (t) => {
  const dues = async (c: object, today = '2027-03-01') => {
    const page = await mountSheet('CitQuartersSheet', { cit: c, asOf: today });
    const out = {
      due: page.byTest('cit-quarters-due').map((n) => textOf(n).trim()),
      badge: textOf(page.byTest('cit-quarters-meets')[0]).trim(),
      noRule: page
        .byTest('cit-quarters-deadline')
        .some((n) => textOf(n).includes('before July 2026')),
    };
    page.unmount();
    return out;
  };
  const short = await dues(cit.CIT_2026_SHORT);
  t.equal(short.due.length, 2, 'Q3 and Q4 only: none before the decree');
  t.ok(
    short.due.every((w) => w.startsWith('Pay by ')),
    'with its day'
  );
  t.ok(short.noRule, 'and why the first two have none');
  t.equal(short.badge, 'Not reached', 'still short');
  t.equal((await dues(cit.CIT_2026_STATED)).badge, 'Reached', 'in time');
  t.equal(
    (await dues(cit.CIT_2026_LATE)).badge,
    'Reached late',
    'paid since, in full'
  );
  t.equal(
    (await dues(cit.CIT_2026_LATE, '2027-02-01')).badge,
    'Not reached',
    'a payment dated later, on the last day itself'
  );
  // Product/UX S3: at 390 no date breaks in its middle.
  const page = await mountSheet('CitQuartersSheet', {
    cit: cit.CIT_2026_LATE,
    asOf: '2027-03-01',
  });
  const whole = allNodes(page.root)
    .filter((n) => n.props.class === 'whitespace-nowrap')
    .map((n) => textOf(n));
  t.equal(
    whole.filter((w) => w === '2027-02-01').length,
    3,
    'the last day, whole: its quarter, the 80% row, "To look at"'
  );
  t.ok(whole.includes('2026-11-02'), 'the third quarter’s too');
  page.unmount();
  t.equal(
    (await dues(cit.CIT_2026_UNKNOWN, '2027-04-30')).badge,
    'Not reached',
    'not known whether the rest is paid: not “Reached late”'
  );
  const later = await dues(cit.CIT_2027);
  t.equal(
    later.due[0],
    'Pay on the first working day after 30 April and 1 May 2027',
    'the first quarter in words'
  );
  t.notOk(later.noRule, 'every quarter has its rule: nothing to explain');
});

function isReturn(v: unknown): v is { deadline: object } {
  return !!v && typeof v === 'object' && 'indicators' in v;
}
