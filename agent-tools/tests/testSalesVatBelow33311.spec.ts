/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * VAT on sales on an account below 33311 with a number of its own, such as 01
 * (issue 427): the lists, the return and the calendar read the accounts whose
 * number begins with 33311, so they name this one and what is on it. 33311-01 is
 * counted: testVatOnSalesTwin427.
 * Synthetic companies (shared rule 9).
 */
import test from 'tape';
import { parseCalendarDate } from 'utils/dates';
import { AgentToolError } from '../errors';
import { MONTHLY } from './carCompany381';
import { Any, closeAll, Company, make } from './vatCompany287';
import { file } from './vatFiled403';

const OCTOBER = { fromDate: '2026-10-01', toDate: '2026-10-31' };
const GROUP = 'Nhóm 33311-9';
const BELOW = '01 - VAT chi nhánh';
const HELD = '3387-VAT - Thuế chờ thu tiền';
const OLD = 'Thuế chờ (tệp cũ)';
const OLD_TO = 'Thuế bán ra (tệp cũ)';
const HELD_BELOW = '33311-02 - Thuế chờ thu tiền';

async function company(
  settings?: Any,
  /** Only this one of the templates: another one can hide a fault. */
  only?: string
): Promise<Company> {
  const c = await make('tt133', settings, false);
  const { fyo } = c;
  const parentOf = async (code: string) =>
    (await fyo.getValue('Account', c.acc(code), 'parentAccount')) as string;
  await fyo.doc
    .getNewDoc('Account', {
      name: GROUP,
      accountNumber: '33311-9',
      parentAccount: await parentOf('33311'),
      rootType: 'Liability',
      isGroup: true,
    })
    .sync();
  for (const [name, accountNumber, parentAccount, rootType] of [
    // Below 33311, by a number of its own: not read.
    [BELOW, '01', GROUP, 'Liability'],
    [HELD, '3387-VAT', await parentOf('33311'), 'Liability'],
    [HELD_BELOW, '33311-02', await parentOf('33311'), 'Liability'],
    [OLD, null, await parentOf('33311'), 'Liability'],
    [OLD_TO, null, await parentOf('33311'), 'Liability'],
    ['1331-01 - VAT chi nhánh', '1331-01', await parentOf('1331'), 'Asset'],
  ])
    await fyo.doc
      .getNewDoc('Account', {
        name,
        accountNumber,
        parentAccount,
        rootType,
        accountType: 'Tax',
      })
      .sync();
  for (const [name, details] of Object.entries({
    'Bán 10': [{ account: BELOW, rate: 10 }],
    'Bán chờ 10': [{ account: HELD, payment_account: BELOW, rate: 10 }],
    'Bán đúng 10': [{ account: c.acc('33311'), rate: 10 }],
    'Bán chờ đúng 10': [
      { account: HELD, payment_account: c.acc('33311'), rate: 10 },
    ],
    'Chờ 02 đúng': [
      { account: HELD_BELOW, payment_account: c.acc('33311'), rate: 10 },
    ],
    'Chờ 02': [{ account: HELD_BELOW, payment_account: BELOW, rate: 10 }],
    'Chờ cũ': [{ account: OLD, payment_account: OLD_TO, rate: 10 }],
    'Chờ cũ khác': [{ account: OLD, payment_account: HELD, rate: 10 }],
    'Mua 10': [{ account: '1331-01 - VAT chi nhánh', rate: 10 }],
    'Mua nước ngoài': [
      { account: c.acc('1331'), rate: 10 },
      { account: BELOW, rate: -10 },
    ],
  }))
    if (!only || name === only)
      await fyo.doc.getNewDoc('Tax', { name, details }).sync();
  return c;
}

async function post(
  c: Company,
  schemaName: 'SalesInvoice' | 'PurchaseInvoice',
  taxes: string[],
  date = '2026-10-05'
): Promise<Any> {
  const sales = schemaName === 'SalesInvoice';
  const doc = c.fyo.doc.getNewDoc(schemaName, {
    party: sales ? 'KH' : 'NCC',
    account: c.acc(sales ? '131' : '331'),
    date: parseCalendarDate(date),
    items: taxes.map((tax) => ({
      item: 'Dịch vụ',
      account: c.acc(sales ? '5113' : '6422'),
      quantity: 1,
      rate: c.fyo.pesa(1_000_000),
      tax,
    })),
  }) as Any;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

const listOf = (c: Company, kind = 'sales', more = {}) =>
  c.read('get_vat_invoice_list', { kind, ...OCTOBER, ...more });
const rowsOf = (list: Any) => list.rows.map((r: Any) => [r.net, r.vat]);
const named = (list: Any) =>
  (list.vatElsewhere?.invoices ?? []).map((r: Any) => [r.account, r.vat]);
const returnOf = async (c: Company, period = '2026-10') => {
  const r = await c.read('get_vat_return', { period });
  const line = (id: string) =>
    Number(r.indicators.find((i: Any) => i.id === id)?.value ?? 0);
  return {
    line,
    messages: r.issues.map((i: Any) => String(i.message)),
    issues: r.issues.map((i: Any) => [i.code, i.net ?? null, i.vat ?? null]),
  };
};
const calendarOf = async (c: Company, asOf = '2026-10-31') => {
  const cal = await c.read('get_tax_calendar', {
    asOf,
    horizon: '13weeks',
    vatFrequency: 'monthly',
  });
  const issue = cal.issues.find((i: Any) => i.code === 'TAX_ON_OTHER_ACCOUNTS');
  return {
    accounts: issue?.accounts ?? [],
    message: String(issue?.message ?? ''),
    unknown: cal.unknown.some((o: Any) => o.id === 'vn-vat-elsewhere'),
  };
};
const LEFT = ['SALES_ON_OWN_TEMPLATE', '1000000.00', '100000.00'];

test('a sale with VAT on 33311-01 is named, with its right amounts', async (t) => {
  const c = await company();
  const sale = await post(c, 'SalesInvoice', ['Bán 10']);
  const list = await listOf(c);
  t.deepEqual(rowsOf(list), [['1000000', '0']], 'its price without the VAT');
  t.deepEqual(named(list), [[BELOW, '100000']], 'and the VAT is named');
  t.ok(
    list.vatElsewhere.note.includes('own number begins with 33311'),
    'with why it isn’t read'
  );
  const { csv } = await listOf(c, 'sales', { format: 'csv' });
  t.ok(csv.includes(`Chưa gồm thuế 100.000 hạch toán ở tài khoản`), 'CSV too');
  const back = await returnOf(c);
  t.deepEqual(back.issues, [LEFT], 'the return has both amounts');
  t.equal(back.line('28'), 0, 'and leaves them out, as it says');
  t.ok(
    back.messages[0].includes('work out [40] and [43] again. Then the Human'),
    'with what follows from it'
  );
  const cal = await calendarOf(c);
  t.deepEqual([cal.accounts, cal.unknown], [[BELOW], true], 'the calendar');
  t.ok(cal.message.includes('own number begins with 33311'));
  t.deepEqual((await calendarOf(c, '2026-10-04')).accounts, [], 'not before');

  const note = (await sale.getReturnDoc()) as Any;
  await note.set('date', parseCalendarDate('2026-10-06'));
  await note.set('returnReason', 'Hàng trả lại (mẫu)');
  await note.sync();
  await note.submit();
  const after = await listOf(c);
  t.deepEqual(
    [after.total.net, after.vatElsewhere.vat],
    ['0', '0.00'],
    'a credit note takes all of it back'
  );
  t.deepEqual((await returnOf(c)).issues, [], 'nothing is left to name');
  t.deepEqual((await calendarOf(c)).accounts, []);
  t.end();
});

test('the month after: [22] doesn’t count it, and says so', async (t) => {
  const c = await company();
  await post(c, 'SalesInvoice', ['Bán 10']);
  await post(c, 'PurchaseInvoice', ['Mua 10', 'Mua 10', 'Mua 10']);
  const next = await returnOf(c, '2026-11');
  t.equal(next.line('22'), 300_000, 'from the books');
  t.deepEqual(next.issues, [['SALES_VAT_NOT_IN_22', null, '100000.00']]);
  const stated = await c.read('get_vat_return', {
    period: '2026-11',
    carriedForwardIn: '200000',
  });
  t.deepEqual(stated.issues, [], 'not when it is stated');
  t.end();
});

test('the month before is recorded as filed without it', async (t) => {
  const c = await company(MONTHLY);
  await post(c, 'SalesInvoice', ['Bán 10']);
  await post(c, 'PurchaseInvoice', ['Mua 10', 'Mua 10', 'Mua 10']);
  const saved = await file(c as Any, '2026-10', { '40': 0, '43': 0.3 });
  t.equal(saved.status, 200, 'as Pacioli showed it');
  const next = await returnOf(c, '2026-11');
  t.equal(next.line('22'), 300_000, 'its [43]');
  t.deepEqual(next.issues, [['SALES_VAT_NOT_IN_FILED', null, '100000.00']]);
  const { issues } = await c.read('get_vat_return', { period: '2026-11' });
  t.deepEqual([issues[0].account, issues[0].period], [BELOW, '2026-10']);
  const stated = await c.read('get_vat_return', {
    period: '2026-11',
    carriedForwardIn: '200000',
  });
  t.deepEqual(
    stated.issues.map((i: Any) => i.code),
    ['FILED_43_NOT_USED'],
    'not when [22] is stated'
  );
  const second = await file(c as Any, '2026-11', { '40': 0, '43': 0.3 });
  t.equal(second.status, 200);
  t.deepEqual((await returnOf(c, '2026-12')).issues, [], 'for one month only');
  t.end();
});

test('recorded as filed with it, as the page asks (finding CN)', async (t) => {
  const differs = async (c: Company, period: string) => {
    const { issues } = await c.read('get_vat_return', { period });
    return String(
      issues.find((i: Any) => i.code === 'FILED_DIFFERS')?.message ?? ''
    );
  };
  const notCounted = async (c: Company, asOf = '2026-11-30') => {
    const cal = await c.read('get_tax_calendar', {
      asOf,
      horizon: '13weeks',
    });
    const row = cal.unknown.find((o: Any) => o.id === 'vn-vat-elsewhere');
    const said = cal.issues.find(
      (i: Any) => i.code === 'TAX_ON_OTHER_ACCOUNTS'
    );
    const all = (row?.notCounted ?? []).map((x: Any) => [x.period, x.vat]);
    t.deepEqual(said?.notCounted ?? [], row?.notCounted ?? [], 'in both');
    for (const [period, vat] of all)
      t.ok(said.message.includes(`${vat} in ${period} on ${BELOW}`));
    return all;
  };
  const books = async () => {
    const c = await company(MONTHLY);
    await post(c, 'SalesInvoice', ['Bán 10']);
    await post(c, 'PurchaseInvoice', ['Mua 10', 'Mua 10', 'Mua 10']);
    return c;
  };

  const c = await books();
  t.deepEqual(await notCounted(c), [['2026-10', '100000.00']], 'its month');
  await file(c as Any, '2026-10', { '40': 0, '43': 0.2 });
  const said = await differs(c, '2026-10');
  t.match(said, /is the 100000\.00 of VAT on sales on /);
  t.ok(said.includes(BELOW), 'by its account');
  t.doesNotMatch(said, /mistyped|nothing recorded/);
  const next = await returnOf(c, '2026-11');
  t.deepEqual(next.issues, [['FILED_22_NOT_BOOKS', null, null]], 'not asked');
  t.match(next.messages[0], /books have 300000\.00.* is the 100000\.00 of VAT/);
  t.match(next.messages[0], /nothing is left to do/);
  t.deepEqual(await notCounted(c), [], 'nor in the calendar');

  // One more since: that one isn't on the record.
  await post(c, 'SalesInvoice', ['Bán 10', 'Bán 10'], '2026-10-09');
  t.equal(await differs(c, '2026-10'), said, 'the record is as it was');
  t.deepEqual((await returnOf(c, '2026-11')).issues, [
    ['SALES_VAT_NOT_IN_FILED', null, '200000.00'],
    ['FILED_22_NOT_BOOKS', null, null],
  ]);
  t.deepEqual(await notCounted(c), [['2026-10', '200000.00']]);
  // And two that count: then this VAT isn't all of the difference.
  await post(c, 'SalesInvoice', ['Bán đúng 10', 'Bán đúng 10'], '2026-10-10');
  const both = (await returnOf(c, '2026-11')).messages;
  t.ok(
    both.some((x: string) =>
      /books have 100000\.00.*ask your accountant/.test(x)
    )
  );

  // Another amount than what was named is no reason.
  const other = await books();
  await file(other as Any, '2026-10', { '40': 0, '43': 0.15 });
  t.match(await differs(other, '2026-10'), /150000\.00 more .* mistyped/);
  const asked = await returnOf(other, '2026-11');
  t.deepEqual(asked.issues, [
    ['SALES_VAT_NOT_IN_FILED', null, '100000.00'],
    ['FILED_22_NOT_BOOKS', null, null],
  ]);
  t.match(asked.messages[1], /ask your accountant/, 'with no reason named');
  // A credit note goes the other way.
  const noted = await books();
  const [{ name }] = (await noted.fyo.db.getAllRaw('SalesInvoice', {
    fields: ['name'],
  })) as { name: string }[];
  await file(noted as Any, '2026-10', { '40': 0, '43': 0.2 });
  const back = (await (
    (await noted.fyo.doc.getDoc('SalesInvoice', name)) as Any
  ).getReturnDoc()) as Any;
  await back.set('returnReason', 'Trả hàng (mẫu)');
  await back.set('date', parseCalendarDate('2026-11-20'));
  await back.sync();
  await back.submit();
  t.deepEqual(await notCounted(noted), [['2026-11', '-100000.00']]);
  await file(noted as Any, '2026-11', { '40': 0, '43': 0.3 });
  const less100 = await differs(noted, '2026-11');
  t.match(less100, /is the 100000\.00 of VAT that credit notes take back on /);
  t.doesNotMatch(less100, /mistyped/);
  t.deepEqual(await notCounted(noted, '2026-12-31'), []);

  // And less than Pacioli's own neither.
  const less = await books();
  await file(less as Any, '2026-10', { '40': 0, '43': 0.4 });
  t.match(await differs(less, '2026-10'), /100000\.00 less .* mistyped/);
  t.end();
});

test('beside VAT on 33311, each line has its own', async (t) => {
  const c = await company();
  await post(c, 'SalesInvoice', ['Bán đúng 10', 'Bán 10']);
  const list = await listOf(c);
  t.deepEqual(
    [rowsOf(list), named(list)],
    [
      [
        ['1000000', '100000'],
        ['1000000', '0'],
      ],
      [[BELOW, '100000']],
    ]
  );
  const back = await returnOf(c);
  t.deepEqual(back.issues, [LEFT]);
  t.deepEqual([back.line('32'), back.line('33')], [1_000_000, 100_000]);
  t.end();
});

test('VAT that waits for the payment, to go to 33311-01 then', async (t) => {
  const c = await company(undefined, 'Bán chờ 10');
  const sale = await post(c, 'SalesInvoice', ['Bán chờ 10']);
  const look = async (when: string) => {
    const list = await listOf(c);
    t.deepEqual(rowsOf(list), [['1000000', '0']], `${when}: the list`);
    t.deepEqual(named(list), [[HELD, '100000']], `${when}: named`);
    t.deepEqual((await returnOf(c)).issues, [LEFT], `${when}: the return`);
    t.deepEqual(
      (await calendarOf(c)).accounts,
      [BELOW],
      `${when}: the calendar`
    );
  };
  await look('unpaid');
  const pay = sale.getPayment() as Any;
  await pay.set('date', parseCalendarDate('2026-10-20'));
  await pay.set('referenceId', 'mẫu-1');
  await pay.set('clearanceDate', parseCalendarDate('2026-10-20'));
  await pay.sync();
  await pay.submit();
  await look('paid');
  t.end();
});

test('VAT that waits below 33311 is named once, where something looks', async (t) => {
  for (const [template, vat, to, notices, credit] of [
    // It is counted: nothing is wrong.
    ['Chờ 02 đúng', '100000', [], [], 200_000],
    // And here, for as long as it waits.
    ['Chờ 02', '100000', [], [], 200_000],
    // Nothing looks at where it goes: then it is named where it waits.
    ...['Chờ cũ', 'Chờ cũ khác'].map((name) => [
      name,
      '0',
      [OLD],
      [['SALES_VAT_NOT_IN_22', null, '100000.00']],
      300_000,
    ]),
  ] as [string, string, string[], unknown[], number][]) {
    const c = await company();
    await post(c, 'SalesInvoice', [template]);
    await post(c, 'PurchaseInvoice', ['Mua 10', 'Mua 10', 'Mua 10']);
    const list = await listOf(c);
    t.deepEqual(rowsOf(list), [['1000000', vat]], `${template}: the list`);
    t.equal(named(list).length, to.length, `${template}: named`);
    t.deepEqual((await calendarOf(c)).accounts, to, `${template}: calendar`);
    const next = await returnOf(c, '2026-11');
    t.deepEqual(next.issues, notices, `${template}: the month after`);
    t.equal(next.line('22'), credit, `${template}: [22]`);
  }
  t.end();
});

test('VAT that a payment moves away from 33311-02 is named then', async (t) => {
  const c = await company();
  const sale = await post(c, 'SalesInvoice', ['Chờ 02']);
  await post(c, 'PurchaseInvoice', ['Mua 10', 'Mua 10', 'Mua 10']);
  const pay = sale.getPayment() as Any;
  await pay.set('date', parseCalendarDate('2026-10-20'));
  await pay.set('referenceId', 'mẫu-2');
  await pay.set('clearanceDate', parseCalendarDate('2026-10-20'));
  await pay.sync();
  await pay.submit();
  t.deepEqual((await calendarOf(c)).accounts, [BELOW]);
  const next = await returnOf(c, '2026-11');
  t.deepEqual(next.issues, [['SALES_VAT_NOT_IN_22', null, '100000.00']]);
  t.equal(next.line('22'), 300_000);
  t.end();
});

test('VAT that the company owes itself there', async (t) => {
  const c = await company(undefined, 'Mua nước ngoài');
  await post(c, 'PurchaseInvoice', ['Mua nước ngoài']);
  t.deepEqual((await calendarOf(c)).accounts, [BELOW], 'the calendar names it');
  t.end();
});

test('what the list reads isn’t named', async (t) => {
  const c = await company();
  await post(c, 'SalesInvoice', ['Bán đúng 10']);
  await post(c, 'SalesInvoice', ['Bán chờ đúng 10']);
  await post(c, 'PurchaseInvoice', ['Mua 10']);
  const [sales, bills] = [await listOf(c), await listOf(c, 'purchase')];
  t.deepEqual(rowsOf(sales), [
    ['1000000', '100000'],
    ['1000000', '100000'],
  ]);
  t.deepEqual(rowsOf(bills), [['1000000', '100000']], 'a bill on 1331-01');
  t.deepEqual([named(sales), named(bills)], [[], []]);
  const back = await returnOf(c);
  t.deepEqual(back.issues, []);
  t.deepEqual(
    [back.line('24'), back.line('28'), back.line('40')],
    [100_000, 200_000, 100_000]
  );
  t.deepEqual((await calendarOf(c)).accounts, []);
  t.end();
});

test('without an account 33311 at all, the list refuses', async (t) => {
  const c = await company();
  const { fyo } = c;
  await post(c, 'SalesInvoice', ['Bán 10']);
  // As in a file from Frappe Books: none of Pacioli's templates either.
  for (const { name } of (await fyo.db.getAllRaw('Tax', {
    fields: ['name'],
  })) as { name: string }[])
    if (name.startsWith('VAT-')) await fyo.db.delete('Tax', name);
  await fyo.db.update('Account', { name: c.acc('33311'), accountNumber: '' });
  let refused: Any = null;
  try {
    await listOf(c);
  } catch (e) {
    refused = e;
  }
  t.ok(refused instanceof AgentToolError, 'instead of VAT 0');
  t.equal(refused?.details?.reason, 'VAT_LIST_NO_ACCOUNT');
  t.ok(String(refused?.message).includes(BELOW), 'and says where the tax is');
  t.end();
});

test('close', closeAll);
