/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 381: the owner's answers about a car over the limit, as they are kept.
 * Synthetic.
 */
import test from 'tape';
import { savedFctChoices } from 'models/regionalModels/vn/fctReturnChoices';
import {
  basisOf,
  carLimitAnswers,
  carLimitHistory,
  CarLimitValue,
  parseCarLimit,
  sameBasis,
} from '../carLimitAnswers';
import { parseUnits, ZERO } from '../decimal';
import type { AssetBill } from '../vatCarBills';
import { Any, closeAll, make } from './vatCompany287';

const on25 = (amount: string) => ({
  period: '2026-12',
  line: '25' as const,
  amount,
  enteredIn: null,
});
const value = (more: Partial<CarLimitValue> = {}): CarLimitValue => ({
  bill: 'PINV-1001',
  period: '2026-12',
  cars: [{ line: 'a', price: '2000000000', left: null, answer: 'limited' }],
  basis: {
    lines: [
      { line: 'a', quantity: 1, price: '2000000000', tax: 'VAT-10-IN-TSCD' },
    ],
    notes: [],
    rate: null,
  },
  amount: '40000000',
  counts: [on25('40000000')],
  open: null,
  filed: false,
  after: [],
  ...more,
});

test('issue 381: an answer is kept, replaced and taken back', async (t) => {
  const c = await make('tt133');
  const save = async (v: CarLimitValue | string) =>
    await c.fyo.doc
      .getNewDoc('FctReturnChoice', {
        choice: 'carLimit',
        year: '2026',
        value: typeof v === 'string' ? v : JSON.stringify(v),
        approverId: 'Chủ',
        reason: 'test',
        actionId: 'ACT-1',
      } as Any)
      .sync();
  t.equal((await carLimitAnswers(c.fyo)).size, 0, 'none yet');
  await save(value());
  await save(value({ bill: 'PINV-1002', amount: '1', counts: [on25('1')] }));
  const inForce = async (bill: string) =>
    (await carLimitAnswers(c.fyo)).get(bill);
  const first = (await inForce('PINV-1001'))!;
  t.equal(first.amount, '40000000');
  t.equal(first.approverId, 'Chủ');
  t.equal(first.actionId, 'ACT-1');
  t.ok(first.savedAt);
  await save(value({ amount: '10000000', counts: [on25('10000000')] }));
  t.equal((await inForce('PINV-1001'))!.amount, '10000000', 'the latest');
  await save('{"bill":"PINV-1001"}');
  t.equal((await inForce('PINV-1001'))!.amount, '10000000', 'not readable');
  await save(value({ cars: null }));
  t.equal(await inForce('PINV-1001'), undefined, 'taken back');
  t.equal((await inForce('PINV-1002'))!.amount, '1', 'another bill’s stays');
  t.deepEqual(
    (await carLimitHistory(c.fyo))
      .filter((a) => a.bill === 'PINV-1001')
      .map((a) => [a.amount, !!a.cars]),
    [
      ['40000000', true],
      ['10000000', true],
      ['40000000', false],
    ],
    'all of them are kept'
  );
  t.deepEqual(
    await savedFctChoices(c.fyo, 2026),
    { fctContractors: null, fctPayments: null },
    'the contractors’ choices don’t see them'
  );
});

test('issue 381: a stored answer that can’t be read', (t) => {
  const bad = (v: unknown) =>
    parseCarLimit(typeof v === 'string' ? v : JSON.stringify(v));
  t.deepEqual(bad(value()), value());
  t.ok(bad(value({ counts: [], open: '40000000' })), 'for the accountant');
  t.ok(
    bad(
      value({
        counts: [
          on25('30000000'),
          {
            period: '2027-Q1',
            line: '37',
            amount: '10000000',
            enteredIn: '2027-Q2',
          },
        ],
      })
    ),
    'in two returns'
  );
  for (const [why, v] of [
    ['no JSON', 'x'],
    ['a list', []],
    ['no bill', { ...value(), bill: '' }],
    [
      'an answer of a later version',
      { ...value(), cars: [{ ...value().cars![0], answer: 'other' }] },
    ],
    ['no basis', { ...value(), basis: null }],
    ['no period', value({ counts: [{ ...on25('40000000'), period: '' }] })],
    ['a part that is nowhere', value({ counts: [on25('30000000')] })],
    ['counted twice', value({ open: '40000000' })],
    ['below zero', value({ amount: '-1', counts: [on25('-1')] })],
    [
      'entered on some day',
      value({ counts: [{ ...on25('40000000'), enteredIn: '2027-02-05' }] }),
    ],
  ] as [string, unknown][])
    t.equal(bad(v), null, why);
  t.end();
});

test('issue 381: when the bill is no longer the one answered about', (t) => {
  const bill: AssetBill = {
    document: 'PINV-1001',
    bill: 'PINV-1001',
    isReturn: false,
    lines: ['a', 'b'].map((line) => ({
      line,
      item: 'Ô tô',
      account: '2111',
      vatAccount: '1332',
      quantity: 1,
      tax: 'VAT-10-IN-TSCD',
      net: parseUnits('2000000000')!,
      vat: parseUnits('200000000')!,
      rate: 10,
    })),
    net: parseUnits('4000000000')!,
    vat: parseUnits('400000000')!,
    charged: ZERO,
    owed: false,
  };
  const note = { ...bill, document: 'PINV-1003', isReturn: true };
  const other = { ...note, document: 'PINV-1004', bill: 'PINV-1002' };
  const rate = { rate: '26000', source: 'entered' };
  const was = basisOf('PINV-1001', [bill, other], rate);
  t.deepEqual(was.notes, [], 'another bill’s note isn’t its own');
  t.equal(was.lines[0].price, '2000000000.00');
  const same = (docs: AssetBill[], at: typeof rate | null = rate) =>
    sameBasis(was, basisOf('PINV-1001', docs, at));
  t.ok(same([{ ...bill, lines: [...bill.lines].reverse() }]), 'any order');
  t.notOk(same([bill, note]), 'a debit note');
  t.notOk(same([{ ...bill, lines: [bill.lines[0]] }]), 'a line less');
  t.notOk(
    same([
      {
        ...bill,
        lines: [{ ...bill.lines[0], net: ZERO }, bill.lines[1]],
      },
    ]),
    'another price'
  );
  t.notOk(same([bill], { ...rate, rate: '26100' }), 'another rate');
  t.notOk(same([bill], { ...rate, source: 'bank' }), 'from elsewhere');
  t.notOk(same([bill], null), 'none');
  t.end();
});

test('issue 381: closes', async (t) => {
  await closeAll();
  t.pass('closed');
});
