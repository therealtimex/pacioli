/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 319: a bill's line on an account for costs paid in advance. Synthetic
 * (shared rule 9).
 */
import test from 'tape';
import { listApprovalRecords } from '../approvals';
import {
  Any,
  closeAll,
  Company,
  group,
  LINE,
  make,
  PI,
  status,
} from './vatCompany287';

const DEDUCTS = {
  vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
};
const RENT = { ...LINE, rate: '12000000' };
/** Another item: one item can't be on two lines. */
const OTHER = 'Dịch vụ khác';
const other = (c: Company) =>
  c.write('create_item', {
    name: OTHER,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: c.acc('5113'),
    expenseAccount: c.acc('6422'),
    tax: null,
  });
const on = (account: string, more: Any = {}) => ({ ...RENT, account, ...more });
const codes = (p: Promise<Any>) =>
  p.then(
    () => null,
    (e: Any) =>
      e.details?.issues?.map((i: Any) => i.code) ?? [
        e.details?.reason ?? e.details?.coreCode ?? String(e.message),
      ]
  );
const rowsOf = async (c: Company, name: string) =>
  (
    (await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name },
    })) as Any[]
  )
    .map((r) => [r.account, Number(r.debit) - Number(r.credit)] as const)
    .sort((a, b) => a[0].localeCompare(b[0]));

for (const type of ['tt133', 'tt99'])
  test(`319: ${type}, a bill on 242 posts there, with its VAT in its month`, async (t) => {
    const c = await make(type, DEDUCTS);
    const a242 = c.acc('242');
    const bill = await c.bill({ items: [on('242')] });
    const doc = (await c.doc(PI, bill.name)) as Any;
    t.equal(doc.items[0].account, a242, 'the line has it');
    t.deepEqual(bill.prepaidLines.lines, [{ line: 1, account: a242 }]);
    t.match(bill.prepaidLines.message, /create_allocation_schedule/);
    t.match(bill.prepaidLines.message, /at most 3 years/);
    t.doesNotMatch(bill.prepaidLines.message, /tax preparer/);
    t.equal(bill.fixedAssetLines, undefined, 'not a fixed asset');
    const plain = await c.bill({ items: [RENT] });
    t.equal(plain.prepaidLines, undefined, 'nothing on its cost account');

    const asked = await c.write('request_approval', {
      schemaName: PI,
      name: bill.name,
    });
    const read = await c.read('get_approval', { id: asked.approval.id });
    const [note] = read.prepaidLines;
    t.deepEqual(
      [note.account, note.lines, Number(note.amount), note.currency],
      [a242, [1], 12000000, 'VND']
    );
    for (const l of ['en', 'vi', 'pl'])
      t.ok(note.words[l].includes(a242), `${l}: the account by its name`);
    const [record] = await listApprovalRecords(c.fyo, {
      schemaName: PI,
      name: bill.name,
    });
    t.notOk(
      JSON.stringify(record.snapshot ?? '').includes('isn’t a cost'),
      'not signed'
    );

    await c.post(PI, bill.name);
    await c.post(PI, plain.name);
    const [mine, other] = [
      await rowsOf(c, bill.name),
      await rowsOf(c, plain.name),
    ];
    t.deepEqual(
      mine,
      other
        .map(([x, v]) => [x === c.acc('6422') ? a242 : x, v] as const)
        .sort((x, y) => x[0].localeCompare(y[0])),
      'the same rows, but for the account'
    );
    const vat = await c.read('get_vat_return', { period: '2026-08' });
    t.equal(
      Number(vat.indicators.find((i: Any) => i.id === '24')?.value),
      2400000,
      'the VAT of both in the bill’s month'
    );
  });

test('319: which accounts, and what an update keeps', async (t) => {
  const c = await make('tt133', DEDUCTS);
  for (const account of ['6421', '153', '1331', '3387', '3388', '331'])
    t.deepEqual(
      await codes(c.bill({ items: [on(account)] })),
      ['LINE_ACCOUNT_NOT_ALLOWED'],
      account
    );
  const refused = await c.bill({ items: [on('6421')] }).catch((e: Any) => e);
  t.deepEqual(refused.details.issues[0].allowed, ['fixedAsset', 'prepaid']);
  const own = await c.bill({ items: [on('6422')] });
  t.equal(own.items[0].account, c.acc('6422'), 'the item’s own, by its code');
  t.equal(own.prepaidLines, undefined);
  t.deepEqual(await codes(c.bill({ items: [on('99999')] })), [
    'LINE_ACCOUNT_NOT_USABLE',
  ]);
  t.deepEqual(
    await codes(c.bill({ items: [on('242', { item: 'Hàng', tax: null })] })),
    ['LINE_ACCOUNT_STOCK_ITEM']
  );

  await other(c);
  const bill = await c.bill({
    items: [on('242'), on('2111', { item: OTHER })],
  });
  t.ok(bill.fixedAssetLines && bill.prepaidLines, 'both kinds on one bill');
  const update = (items: Any[]) =>
    c.write('update_draft_invoice', {
      schemaName: PI,
      name: bill.name,
      party: 'NCC',
      date: '2026-08-05',
      items,
    });
  t.deepEqual(await codes(update([RENT])), ['LINE_ACCOUNT_LEFT_OUT']);
  const kept = await update([on('242')]);
  t.equal(kept.prepaidLines.lines.length, 1, 'given again: kept');
  const back = await update([{ ...RENT, account: null }]);
  t.equal(back.prepaidLines, undefined, 'null: the item’s account');
});

/** No tool or page enters a discount on a bill: older files have them. */
const discounted = async (
  c: { bill: Company['bill']; doc: Company['doc'] },
  items: Any[],
  more: Any = {}
) => {
  const { name } = await c.bill({ items });
  const doc = (await c.doc(PI, name)) as Any;
  await doc.items[0].set('itemDiscountPercent', 10);
  await doc.setMultiple(more);
  await doc.sync();
  return name as string;
};

test('319: a discount that comes off the line is right, one apart is refused', async (t) => {
  const c = await make('tt133', DEDUCTS);
  const s = (await c.fyo.doc.getDoc('AccountingSettings')) as Any;
  await s.setAndSync({
    enableDiscounting: true,
    discountAccount: c.acc('5111'),
  });
  const ask = (name: string) =>
    c.write('request_approval', { schemaName: PI, name });
  const net = await discounted(c, [on('242')]);
  await c.post(PI, net);
  t.equal(
    new Map(await rowsOf(c, net)).get(c.acc('242')),
    10800000,
    'before tax: the net is on 242'
  );
  const apart = await discounted(c, [on('242')], { discountAfterTax: true });
  const refused = await ask(apart).catch((e: Any) => e);
  t.match(String(refused.message), /ask.* the accountant how to book it/);
  t.equal(
    refused.details?.reason ?? refused.details?.coreCode,
    'PREPAID_LINE_DISCOUNT',
    JSON.stringify(refused.details)
  );
  const plain = await discounted(c, [RENT], { discountAfterTax: true });
  t.ok((await ask(plain)).approval, 'without a prepaid line as before');
});

test('319: a bill in dollars is on 242 at its own rate', async (t) => {
  const c = await make('tt133', DEDUCTS);
  await c.write('create_party', {
    name: 'NCC USD',
    role: 'Supplier',
    currency: 'USD',
  });
  const usd = await c.bill({
    party: 'NCC USD',
    payableAccount: c.acc('331'),
    exchangeRate: '25000',
    items: [on('242', { rate: '1080' })],
  });
  const asked = await c.write('request_approval', {
    schemaName: PI,
    name: usd.name,
  });
  const approval = await c.read('get_approval', { id: asked.approval.id });
  t.deepEqual(
    [
      Number(approval.prepaidLines[0].amount),
      approval.prepaidLines[0].currency,
    ],
    [1080, 'USD'],
    'the approval has the dollars'
  );
  await c.post(PI, usd.name);
  t.equal(new Map(await rowsOf(c, usd.name)).get(c.acc('242')), 27000000);
});

test('319: VAT that can’t be deducted is on 242 too', async (t) => {
  for (const [type, settings] of [
    ['micro', group(1)],
    ['household', status('revenuePercent')],
  ] as const) {
    const c = await make(type, settings);
    const bill = await c.bill({ items: [on('242')] }).catch((e: Any) => e);
    t.ok(bill.name && bill.prepaidLines, `${type}: ${String(bill.message)}`);
    if (!bill.prepaidLines) continue;
    await c.post(PI, bill.name);
    t.equal(
      new Map(await rowsOf(c, bill.name)).get(c.acc('242')),
      13200000,
      `${type}: with its VAT`
    );
  }
});

test('close', closeAll);
