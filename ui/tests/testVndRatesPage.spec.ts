/**
 * Pacioli (issue 111, task vn11): the VND rates page. A typed rate is read
 * as one number or refused; it is never cut short.
 */
import test from 'tape';
import type { Lang } from '../src/locales';
import { typedRate } from '../src/lib/vndRates';

const LANGS: Lang[] = ['vi', 'en', 'pl'];
const nbsp = ' ';

test('a typed rate: one reading in every language, whichever marks it uses', (t) => {
  for (const lang of LANGS) {
    for (const [typed, rate] of [
      ['25.432,5', '25432.5'],
      ['25,432.5', '25432.5'],
      ['25432.5', '25432.5'],
      ['25432,5', '25432.5'],
      [' 25 432,5 ', '25432.5'],
      [`25${nbsp}432.5`, '25432.5'],
      ['25432', '25432'],
      ['1.234.567', '1234567'],
      ['1,234,567', '1234567'],
      ['1.234.567,25', '1234567.25'],
      ['25432.125', '25432.125'],
      ['0,125', '0.125'],
      ['165.4320', '165.4320'],
      ['25432.123456789', '25432.123456789'],
    ])
      t.deepEqual(typedRate(typed, lang), { rate }, `${lang}: "${typed}"`);
  }
  t.end();
});

test('one mark before three digits: thousands where the language writes them so, else refused', (t) => {
  t.deepEqual(typedRate('25.432', 'vi'), { rate: '25432' });
  t.deepEqual(typedRate('25,432', 'en'), { rate: '25432' });
  const both = { problem: 'twoWays', grouped: '25432', decimal: '25.4320' };
  for (const [typed, lang] of [
    ['25,432', 'vi'],
    ['25.432', 'en'],
    ['25,432', 'pl'],
    ['25.432', 'pl'],
  ] as [string, Lang][])
    t.deepEqual(typedRate(typed, lang), both, `${lang}: "${typed}" refused`);
  // Each way out it offers has one reading.
  t.deepEqual(typedRate('25.4320', 'pl'), { rate: '25.4320' });
  t.end();
});

test('what is not a rate is refused, never shortened', (t) => {
  for (const lang of LANGS) {
    for (const [typed, problem] of [
      ['', 'empty'],
      ['  ', 'empty'],
      ['25.432,5.1', 'format'],
      ['25,43,2', 'format'],
      ['2543.200.1', 'format'],
      ['25.43,500', 'format'],
      ['25 43', 'format'],
      ['25432,', 'format'],
      ['.5', 'format'],
      ['025432', 'format'],
      ['-25432', 'format'],
      ['25432đ', 'format'],
      ['2.5e4', 'format'],
      ['0', 'zero'],
      ['0,00', 'zero'],
      ['25432.1234567891', 'decimals'],
      ['1234567890', 'long'],
    ])
      t.deepEqual(typedRate(typed, lang), { problem }, `${lang}: "${typed}"`);
  }
  t.end();
});
