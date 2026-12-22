/**
 * Issue 276: the rate of a đồng document on books kept in another currency
 * is shown as the bank prints it, in the page's language; any other as the
 * number it is.
 */
import test from 'tape';
import { shownRate } from '../src/lib/bankRate';
import { session } from '../src/lib/session';

const STORED = String(1 / 25400);

test('issue 276: a đồng rate reads as the bank prints it', (t) => {
  const before = session.lang;
  for (const [lang, words] of [
    ['en', '25,400 VND for 1 USD'],
    ['vi', '25.400 đồng cho 1 USD'],
    ['pl', '25 400 VND za 1 USD'],
  ] as const) {
    session.lang = lang;
    t.equal(shownRate(STORED, 'VND', 'USD').replace(/\s/g, ' '), words, lang);
  }
  session.lang = 'en';
  t.equal(
    shownRate(String(1 / 25432.5), 'VND', 'USD'),
    '25,432.5 VND for 1 USD'
  );
  t.equal(shownRate('0.00004', 'VND', 'USD'), '25,000 VND for 1 USD');
  session.lang = before;
  t.end();
});

test('issue 276: other rates are shown as before', (t) => {
  const before = session.lang;
  session.lang = 'en';
  t.equal(shownRate('0.000039', 'VND', 'USD'), '0.000039', 'an older bill');
  t.equal(shownRate('25400', 'USD', 'VND'), '25,400', 'books in đồng');
  t.equal(shownRate('0.5', 'GBP', 'USD'), '0.5', 'another currency');
  t.equal(shownRate(null, 'VND', 'USD'), '', 'none');
  t.equal(shownRate('0.00004', 'VND', null), '0.00004', 'books not known yet');
  session.lang = before;
  t.end();
});
