import path from 'path';
import test from 'tape';
import { cartBody, cartIssues, typedMoney } from '../src/lib/till';
import type { CartLine } from '../src/lib/till';
import { renderSfc } from './sfc';

const CART = path.join(__dirname, '../src/components/till/CartTable.vue');
const line = (more: object) =>
  ({
    item: { item: 'Rice', rate: '20000', available: null, unit: 'Kg' },
    ...{ quantity: '1', rate: '20000', discountPercent: '0' },
    ...more,
  } as unknown as CartLine);

test('the till reads a price and money, and never asks', async (t) => {
  const sent = (more: object, currency = 'VND') =>
    cartBody([line(more)], true, currency)[0];
  const said = (more: object, currency = 'VND') =>
    cartIssues([line(more)], currency).map((i) => i.key);
  t.notOk('rate' in sent({}), 'its own price is not sent');
  t.equal(sent({ rate: '1.500.000' }).rate, '1500000');
  t.equal(sent({ rate: '500.000' }).rate, '500000');
  t.equal(sent({ rate: '1.234' }, 'USD').rate, '1.234', 'as it always was');
  t.deepEqual(
    [said({ rate: '500.000' }), said({ rate: '1.234' }, 'USD')],
    [[], []]
  );
  t.deepEqual(
    [said({ rate: '' }), said({ rate: 'x' })],
    [['till.issue.rate'], ['till.issue.rate']]
  );
  t.deepEqual(
    ['1,250', '500,000'].map((rate) => said({ rate }, 'USD')),
    [['till.issue.rate'], ['till.issue.rate']],
    'mostly 1250: never 1.25'
  );
  t.deepEqual(said({ rate: '909,091' }), ['till.issue.rate'], 'nor in đồng');
  t.equal(sent({ rate: '1.250' }, 'USD').rate, '1.250');
  t.equal(sent({ rate: '12,50' }, 'USD').rate, '12.50');
  t.equal(sent({ rate: '1,250.50' }, 'USD').rate, '1250.50');
  t.deepEqual(said({ quantity: '1.250' }), [], 'from a scale');
  t.equal(sent({ quantity: '1.250' }).quantity, '1.250');
  const own = { item: 'Rice', rate: '1234.567', available: null, unit: 'Kg' };
  t.notOk('rate' in sent({ item: own, rate: '1234.567' }));
  t.deepEqual(
    ['500.000', '', ' ', '500.00', '0'].map((x) => typedMoney(x, 'VND')),
    ['500000', '', '', '?', '0']
  );
  const page = (rate: string) =>
    renderSfc(CART, {
      ...{ cart: [line({ rate })], issues: [], currency: 'VND' },
      ...{ canChangeRate: true, canEditDiscount: false },
    });
  t.ok((await page('500.000')).includes('Read as 500,000 VND'));
  t.notOk((await page('500000')).includes('Read as'), 'nothing to say');
  t.notOk((await page('20000')).includes('Read as'), 'its own price');
  t.end();
});
