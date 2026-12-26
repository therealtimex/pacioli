/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 381: a journal entry with a supplier's VAT is told that it won't be
 * on the VAT return, and the bill it names is. Synthetic (shared rule 9).
 */
import test from 'tape';
import { Any, closeAll, Company, group, JE, make, PI } from './vatCompany287';

const DAY = '2026-08-05';
const DEDUCTS = {
  vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
};
const CAR = [
  { account: '211', debit: '2000000000' },
  { account: '1332', debit: '200000000' },
  { account: '331', credit: '2200000000', party: 'NCC' },
];
const entry = (c: Company, lines: Any[], more: Any = {}) =>
  c.write('create_draft_journal_entry', {
    date: DAY,
    userRemark: 'test',
    lines,
    ...more,
  });
const inTt133 = (lines: Any[]) =>
  lines.map((l) => (l.account === '211' ? { ...l, account: '2111' } : l));

test('381: an entry with a supplier’s VAT names the bill, in both charts', async (t) => {
  for (const type of ['tt133', 'tt99']) {
    const c = await make(type, DEDUCTS);
    const lines = type === 'tt133' ? inTt133(CAR) : CAR;
    const d = await entry(c, lines);
    const n = d.vatNotOnReturn;
    t.deepEqual(
      [n?.amount, n?.suppliers, n?.template],
      ['200000000.00', ['NCC'], null],
      type
    );
    t.ok(/create_draft_purchase_invoice/.test(n.message), 'the way');
    // True: the return has nothing of it.
    await c.post(JE, d.name);
    const boxes = async () => {
      const r = await c.read('get_vat_return', { period: '2026-08' });
      return ['23', '24', '25'].map((id) =>
        Number(r.indicators.find((i: Any) => i.id === id)?.value ?? 0)
      );
    };
    t.deepEqual(await boxes(), [0, 0, 0], 'not on the return');
    const posted = await c.read('get_document', {
      schemaName: JE,
      name: d.name,
    });
    t.notOk(JSON.stringify(posted).includes('vatNotOnReturn'), 'only a draft');

    // The way it names, to its end.
    await c.post(JE, d.name, 'cancel');
    const { created, documents } = await c.write('import_purchase_invoices', {
      layout: 'vat-list',
      account: type === 'tt133' ? '2111' : '211',
      content: [
        'Ký hiệu,Số hóa đơn,Ngày lập,MST,Tên,Tiền chưa thuế,Thuế suất,Thuế GTGT,Tiền tệ,Trạng thái',
        '1C26TAA,1,05/08/2026,0109990009,NCC,2000000000,10%,200000000,VND,Gốc',
      ].join('\n'),
    });
    t.equal(created, 1);
    await c.post(PI, documents[0].name);
    t.deepEqual(await boxes(), [2000000000, 200000000, 200000000], 'on it');
  }
});

test('381: said only of a supplier’s VAT', async (t) => {
  const c = await make('tt133', DEDUCTS);
  const cost = { account: '6422', debit: '1000000' };
  const vat = { account: '1331', debit: '100000' };
  const owed = (credit: string) => ({ account: '331', credit, party: 'NCC' });
  const cases: [string, boolean, Any[], Any?][] = [
    ['a cost', true, [cost, vat, owed('1100000')]],
    ['no VAT', false, [cost, owed('1000000')]],
    [
      'customs VAT',
      false,
      [cost, vat, { account: '33312', credit: '100000' }, owed('1000000')],
    ],
    [
      'VAT set off',
      false,
      [
        { account: '33311', debit: '100000' },
        { account: '1331', credit: '100000' },
      ],
    ],
    [
      'given back',
      false,
      [
        { account: '331', debit: '1100000', party: 'NCC' },
        { account: '6422', credit: '1000000' },
        { account: '1331', credit: '100000' },
      ],
    ],
    [
      'an opening',
      false,
      [cost, vat, owed('1100000')],
      { entryType: 'Opening Entry' },
    ],
  ];
  for (const [label, isTold, lines, more] of cases)
    t.equal(
      Boolean((await entry(c, lines, more)).vatNotOnReturn),
      isTold,
      label
    );

  const bill = await c.bill();
  await c.post(PI, bill.name);
  const linked = await entry(c, [cost, vat, owed('1100000')], {
    links: [{ schemaName: PI, name: bill.name }],
  });
  t.notOk(linked.vatNotOnReturn, 'one that corrects a bill');
});

test('381: a company that can’t deduct VAT hears that instead', async (t) => {
  const c = await make('micro', group(1));
  const d = await entry(c, [
    { account: '642', debit: '1000000' },
    { account: '133', debit: '100000' },
    { account: '331', credit: '1100000', party: 'NCC' },
  ]);
  t.deepEqual([!!d.vatNotDeducted, !!d.vatNotOnReturn], [true, false]);
});

test('close', closeAll);
