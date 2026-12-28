/**
 * Issue 318: the words for a journal entry's lines in another currency, in
 * each language and state; and a line's rate always in words. Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { dollarsOut, dongOut, foreign } from '../gallery/foreignLines';
import { lineRate } from '../src/lib/bankRate';
import { amt, amtNamed, amtShort } from '../src/lib/format';
import { session } from '../src/lib/session';
import { foreignLinesState } from '../src/lib/view';
import { renderSfc } from './sfc';

const file = path.resolve(__dirname, '../src/components/ForeignLinesNote.vue');
const as = async <T>(lang: typeof session.lang, f: () => T | Promise<T>) => {
  const was = session.lang;
  session.lang = lang;
  try {
    return await f();
  } finally {
    session.lang = was;
  }
};
const said = (
  props: Record<string, unknown>,
  lang: typeof session.lang = 'en'
) =>
  as(lang, async () =>
    (await renderSfc(file, { currency: 'VND', state: 'will', ...props }))
      .replace(/<!--.*?-->/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );

const out = foreign([dollarsOut()], { kind: 'gain', amount: '200000.00' });

test('issue 318: money out at another rate, in each language', async (t) => {
  t.equal(
    await said({ lines: out }),
    'Amounts in another currency Bank USD: −400.00 USD at 25,900 VND for 1 USD gives 10,360,000 VND. It will post at 10,160,000 VND. Exchange gain in this entry: 200,000 VND. What leaves an account in another currency, or pays off a debt or an invoice in one, is posted at the rate it has in your books.'
  );
  t.equal(
    await said({ lines: out }, 'vi'),
    'Số tiền bằng loại tiền khác Bank USD: −400,00 USD, tỷ giá 25.900 đồng cho 1 USD, thành 10.360.000 VND. Sẽ ghi sổ 10.160.000 VND. Lãi tỷ giá trong bút toán này: 200.000 VND. Số tiền ra khỏi tài khoản bằng loại tiền khác, hoặc trả một khoản nợ hay hóa đơn bằng loại tiền khác, được ghi theo tỷ giá đang có trên sổ của bạn.'
  );
  t.equal(
    await said({ lines: out }, 'pl'),
    'Kwoty w innej walucie Bank USD: −400,00 USD po kursie 25 900 VND za 1 USD daje 10 360 000 VND. Zostanie zaksięgowane jako 10 160 000 VND. Dodatnia różnica kursowa w tym zapisie: 200 000 VND. Kwota, która wychodzi z konta w innej walucie albo spłaca dług lub fakturę w innej walucie, jest księgowana po kursie, jaki ma w Twoich księgach.'
  );
});

test('issue 318: the other shapes', async (t) => {
  t.equal(
    await said({ lines: foreign([dongOut()]), currency: 'USD' }),
    'Amounts in another currency Bank VND: −254,000,000 VND at 25,400 VND for 1 USD gives 10,000.00 USD.',
    'the issue’s example: nothing else is said'
  );
  const posted = await said({ lines: out, state: 'posted' });
  t.ok(posted.includes('It posted at 10,160,000 VND.'), posted);
  const would = await said({ lines: out, state: 'would' });
  t.ok(would.includes('It would have posted at 10,160,000 VND.'), would);
  const cancel = await said({ lines: out, cancel: true });
  t.ok(
    cancel.startsWith(
      'Amounts in another currency, as the entry posted them '
    ) && cancel.includes('It posted at'),
    cancel
  );
  const none = await said({
    lines: foreign([
      dollarsOut({ rate: null, worked: undefined, entered: '260000.00' }),
    ]),
  });
  t.ok(
    none.includes(
      '−400.00 USD, entered as 260,000 VND; no rate was given. It will post at 10,160,000 VND.'
    ) && !none.includes('books'),
    `every amount says its currency: ${none}`
  );
  const rounding = await said({
    lines: foreign([dollarsOut({ posted: undefined })], {
      kind: 'rounding',
      amount: '1.00',
    }),
  });
  t.ok(
    rounding.endsWith('Rounding difference in this entry: 1 VND.'),
    rounding
  );
  const five = foreign(
    [1, 2, 3, 4, 5].map((n) => dollarsOut({ account: `B${n}` }))
  );
  const closed = await said({ lines: five, limit: 3 });
  t.ok(
    closed.includes('B3:') &&
      !closed.includes('B4:') &&
      closed.endsWith('and 2 more'),
    closed
  );
  const all = await said({ lines: five });
  t.ok(all.includes('B5:') && !all.includes('more'), 'opened: all of them');
});

test('issue 318: will post, posted, or would have', (t) => {
  t.equal(foreignLinesState('pending', false), 'will');
  t.equal(foreignLinesState('approved', false), 'will');
  t.equal(foreignLinesState('partly-posted', false), 'will', 'a batch’s rest');
  t.equal(foreignLinesState('posted', true), 'posted');
  for (const s of ['rejected', 'superseded', 'stale', 'unused', 'lapsed'])
    t.equal(foreignLinesState(s, false), 'would', s);
  t.end();
});

test('432: an amount in a sentence has the currency’s own decimals', (t) =>
  as('en', () => {
    for (const [value, short] of [
      ['21355.09761', '21,355.10'],
      ['-330.98239', '−330.98'],
      ['202.5', '202.50'],
      ['0', '0.00'],
      ['0.0004', '0.0004'],
    ])
      t.equal(amtShort(value, 'INR'), short, `${value}: ${short}`);
    t.equal(amt('21355.09761', 'INR'), '21,355.09761', 'what is signed: exact');
  }));

test('issue 318: a line’s rate is always in words', (t) =>
  as('en', () => {
    t.equal(lineRate('25900', 'USD', 'VND'), '25,900 VND for 1 USD');
    t.equal(lineRate('1.08', 'EUR', 'USD'), '1.08 USD for 1 EUR');
    t.equal(lineRate(String(1 / 25400), 'VND', 'USD'), '25,400 VND for 1 USD');
    t.equal(lineRate('0.000039', 'VND', 'USD'), '0.000039 USD for 1 VND');
    t.equal(lineRate('0', 'USD', 'VND'), '', 'none');
  }));

test('issue 318: a related record’s total names a currency that isn’t the books’', (t) =>
  as('en', () => {
    const was = session.company;
    session.company = { currency: 'USD' } as typeof session.company;
    try {
      t.equal(amtNamed('-254000000.00', 'VND'), '−254,000,000 VND');
      t.equal(
        amtNamed('-300.00', 'USD'),
        '−300.00',
        'the books’ own: as before'
      );
      t.equal(amtNamed('-300.00', null), '−300.00', 'none given: as before');
    } finally {
      session.company = was;
    }
  }));
