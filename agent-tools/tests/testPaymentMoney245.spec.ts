/**
 * Task ac1 (#245), shared with rcp1 (#262): paymentMoneyOf, the money that
 * moved, what was written off and the debt settled. Made-up figures.
 */
import test from 'tape';
import { paymentMoneyOf } from '../paymentMoney';

const PAY = { paymentType: 'Receive', amount: '110000.00', writeoff: '10000' };

test('ac1: paymentMoneyOf: the money that moved is the amount less the write-off', (t) => {
  t.deepEqual(paymentMoneyOf(PAY), {
    paymentType: 'Receive',
    moved: '100000.00',
    writtenOff: '10000.00',
    settled: '110000.00',
  });
  t.deepEqual(
    paymentMoneyOf({ paymentType: 'Pay', amount: '100.10', writeoff: '0.05' }),
    {
      paymentType: 'Pay',
      moved: '100.05',
      writtenOff: '0.05',
      settled: '100.10',
    },
    'money out, exact'
  );
  t.equal(
    paymentMoneyOf({ ...PAY, writeoff: '110000.00' })?.moved,
    '0.00',
    'written off in full: nothing moved, still said'
  );
  t.end();
});

test('ac1: paymentMoneyOf: null without a write-off, a direction, or a readable figure', (t) => {
  for (const writeoff of ['0', '0.00', '', null, undefined, 'ten'])
    t.equal(
      paymentMoneyOf({ ...PAY, writeoff }),
      null,
      `write-off ${writeoff}`
    );
  for (const amount of ['', null, undefined, 'many'])
    t.equal(paymentMoneyOf({ ...PAY, amount }), null, `amount ${amount}`);
  for (const paymentType of [null, undefined, '', 'Transfer'])
    t.equal(
      paymentMoneyOf({ ...PAY, paymentType }),
      null,
      `direction ${paymentType}`
    );
  t.end();
});
