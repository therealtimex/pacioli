/**
 * A household business, or an individual landlord, that becomes a company
 * inside a VAT period, and a company that becomes a household. They are two
 * taxpayers with a declaration each (finance-architect, 2026-12-27; Decree
 * 168/2025, Art. 27(4)): 01/GTGT has nothing of a household's days. Made-up
 * companies.
 */
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { taxCalendar } from '../finance/taxCalendar';
import { dateFromISO } from '../money';
import { getVatReturnTool } from '../tools/vatReturn';
import { Any, closeAll, Company, LINE, make, PI } from './vatCompany287';

const at = (day: string) => pinClock(`${day}T09:00:00+07:00`);
const method = (effectiveFrom: string) => ({
  vatMethod: { method: 'deduction', effectiveFrom },
});
const refusal = async (c: Company, period: string): Promise<Any> => {
  try {
    await c.read('get_vat_return', { period });
  } catch (e) {
    return e;
  }
  return null;
};
const line = (r: Any, id: string) =>
  Number(r.indicators.find((i: Any) => i.id === id).value);
const billed = async (
  c: Company,
  date: string,
  quantity = 1,
  more: Any = {}
) => {
  const b = await c.bill({ date, items: [{ ...LINE, quantity }], ...more });
  await c.post(PI, b.name);
  return b.name as string;
};
const sentBack = async (c: Company, invoice: string, date: string) => {
  const n = await c.write('create_draft_credit_note', {
    invoiceType: PI,
    invoice,
    date,
    returnReason: 'test',
    lines: [{ item: LINE.item, quantity: 2 }],
  });
  await c.post(PI, n.name);
  return n.name as string;
};
/** A household, or a landlord, that is a company from the day on. */
const became = async (day: string, type = 'household', to = 'tt133') => {
  at('2026-08-01');
  const c = await make(type);
  const bill = await billed(c, '2026-08-01', 4);
  at(day);
  await c.set({ organizationType: to });
  if (to === 'tt133') await c.set(method(day));
  at('2026-10-02');
  return { c, bill };
};

test('a household that becomes a company inside a period: two declarations, no figure', async (t) => {
  for (const [type, who] of [
    ['household', 'household business'],
    ['landlord', 'individual landlord'],
  ])
    for (const day of ['2026-08-02', '2026-08-16', '2026-08-31']) {
      const { c } = await became(day, type);
      await billed(c, '2026-08-31');
      await billed(c, '2026-09-20');
      const month = await refusal(c, '2026-08');
      const before = new Date(`${day}T00:00:00Z`);
      before.setUTCDate(before.getUTCDate() - 1);
      const eve = before.toISOString().slice(0, 10);
      const { reason, organizationType, day: said } = month?.details ?? {};
      t.deepEqual(
        [month?.code, reason, organizationType, said],
        ['BUSINESS_RULE_VIOLATION', 'VAT_RETURN_TWO_TAXPAYERS', type, day],
        `${type} ${day}: refused for its own reason`
      );
      t.deepEqual(
        [month.details.daysBefore, month.details.daysFrom],
        [
          { fromDate: '2026-08-01', toDate: eve },
          { fromDate: day, toDate: '2026-08-31' },
        ],
        'whose days are whose'
      );
      t.ok(
        month.message.startsWith(`On ${day} this ${who} became a company.`) &&
          month.message.includes('2026-08 needs two declarations'),
        month.message
      );
      t.notOk(/01\/GTGT|01\/CNKD/.test(month.message), 'no form is named');
      const quarter = await refusal(c, '2026-Q3');
      t.deepEqual(
        [quarter?.details.reason, quarter?.details.daysBefore.fromDate],
        ['VAT_RETURN_TWO_TAXPAYERS', '2026-07-01'],
        'the quarter too'
      );
      const next = await c.read('get_vat_return', { period: '2026-09' });
      t.deepEqual(
        [line(next, '23'), line(next, '24'), 'ownDeclaration' in next],
        [1000000, 100000, false],
        'the next month is the company’s alone'
      );
    }
});

test('a change on the first day of a period: the return is the company’s', async (t) => {
  at('2026-07-20');
  const c = await make('household');
  await billed(c, '2026-07-20', 4);
  at('2026-08-01');
  await c.set({ organizationType: 'tt133' });
  await c.set(method('2026-08-01'));
  at('2026-10-02');
  await billed(c, '2026-08-20');
  const august = await c.read('get_vat_return', { period: '2026-08' });
  t.deepEqual(
    [line(august, '22'), line(august, '23'), line(august, '24')],
    [0, 1000000, 100000]
  );
  t.notOk('ownDeclaration' in august);
  t.equal(
    (await refusal(c, '2026-07'))?.details.reason,
    'VAT_RETURN_NOT_BY_DEDUCTION',
    'July is all the household’s'
  );
  t.equal(
    (await refusal(c, '2026-Q3'))?.details.reason,
    'VAT_RETURN_TWO_TAXPAYERS'
  );
});

test('a company on the direct method, or whose method isn’t saved: refused the same way', async (t) => {
  at('2026-08-01');
  const c = await make('household');
  at('2026-08-16');
  await c.set({ organizationType: 'tt133' });
  at('2026-10-02');
  const reason = async () => (await refusal(c, '2026-08'))?.details.reason;
  t.equal(await reason(), 'VAT_RETURN_TWO_TAXPAYERS', 'no method saved');
  await c.set({ vatMethod: { method: 'direct', effectiveFrom: '2026-08-16' } });
  t.equal(await reason(), 'VAT_RETURN_TWO_TAXPAYERS', 'direct');
});

test('a household that becomes a landlord stays another taxpayer than a company', async (t) => {
  at('2026-08-01');
  const c = await make('household');
  at('2026-08-16');
  await c.set({ organizationType: 'landlord' });
  t.equal(
    (await refusal(c, '2026-08'))?.details.reason,
    'VAT_RETURN_NOT_BY_DEDUCTION'
  );
});

test('[23] has nothing the household sends back later', async (t) => {
  const { c, bill } = await became('2026-08-16');
  await billed(c, '2026-09-20');
  const before = await c.read('get_vat_return', { period: '2026-09' });
  const note = await sentBack(c, bill, '2026-09-15');
  const after = await c.read('get_vat_return', { period: '2026-09' });
  t.deepEqual(after.indicators, before.indicators, 'no line moves');
  t.equal(line(after, '23'), 1000000);
  const { days, purchases, message } = after.ownDeclaration;
  t.equal(days, undefined, 'no day of September is the household’s');
  t.deepEqual(purchases.invoices, [note]);
  t.equal(Number(purchases.net), -2000000);
  t.ok(message.includes(note) && message.includes('no tax changes'), message);
  t.notOk('vatInCost' in after, 'and not said to be in [23]');
  t.ok(after.ledger.ties);
});

test('a bill dated before the change by its own invoice date is the household’s', async (t) => {
  const { c } = await became('2026-08-16');
  const late = await billed(c, '2026-09-10', 1, { invoiceDate: '2026-08-10' });
  const r = await c.read('get_vat_return', { period: '2026-09' });
  t.deepEqual(
    [line(r, '23'), line(r, '24'), r.ownDeclaration?.purchases.invoices],
    [0, 0, [late]]
  );
});

test('a company that becomes a household: the return is the company’s alone', async (t) => {
  at('2026-08-01');
  const c = await make('tt133', method('2026-07-01'));
  const own = await billed(c, '2026-08-01', 4);
  at('2026-08-16');
  await c.set({ organizationType: 'household' });
  at('2026-10-02');
  const theirs = await billed(c, '2026-08-20');
  const days = (toDate: string) => [
    { fromDate: '2026-08-16', toDate, organizationType: 'household' },
  ];
  for (const [period, toDate] of [
    ['2026-08', '2026-08-31'],
    ['2026-Q3', '2026-09-30'],
  ]) {
    const r = await c.read('get_vat_return', { period });
    t.deepEqual(
      [line(r, '23'), line(r, '24'), line(r, '25')],
      [4000000, 400000, 400000],
      `${period}: the company’s bill only`
    );
    t.deepEqual(r.ownDeclaration.days, days(toDate), 'the days are named');
    t.deepEqual(r.ownDeclaration.purchases.invoices, [theirs]);
    t.ok(
      r.ownDeclaration.message.startsWith(
        `From 2026-08-16 to ${toDate} this was a household business`
      ),
      r.ownDeclaration.message
    );
    t.ok(r.ledger.ties);
  }
  // The company's own bill keeps its VAT on 1331 when goods go back later.
  const note = await sentBack(c, own, '2026-08-25');
  const r = await c.read('get_vat_return', { period: '2026-08' });
  t.deepEqual(
    [line(r, '23'), line(r, '24')],
    [2000000, 200000],
    `${note} is of the company’s bill`
  );
});

test('a company’s bills from its days on the direct method stay in [23]', async (t) => {
  at('2026-07-20');
  const c = await make('household');
  at('2026-08-01');
  await c.set({ organizationType: 'tt133' });
  await c.set({ vatMethod: { method: 'direct', effectiveFrom: '2026-08-01' } });
  await c.set(method('2026-09-01'));
  at('2026-10-02');
  const bill = await billed(c, '2026-08-20', 4);
  await billed(c, '2026-09-20');
  await sentBack(c, bill, '2026-09-21');
  const r = await c.read('get_vat_return', { period: '2026-09' });
  t.deepEqual(
    [line(r, '23'), line(r, '24'), Number(r.vatInCost?.net)],
    [-1000000, 100000, -2000000],
    'its VAT is in the cost, but it is the company’s own'
  );
  t.notOk('ownDeclaration' in r);
});

test('VAT withheld for a contractor before the company began isn’t in its [22]', async (t) => {
  at('2026-07-20');
  const c = await make('household', undefined, false);
  const { fyo } = c;
  const add = async (schemaName: string, values: Any) => {
    const doc = fyo.doc.getNewDoc(schemaName, values) as Any;
    await doc.sync();
    return doc;
  };
  await add('Party', {
    name: 'X',
    role: 'Supplier',
    defaultAccount: c.acc('331'),
    foreignContractor: true,
    fctVatGroup: 'services',
    fctCitLine: 'services',
    fctPriceIncludesTax: 'includes',
  });
  await add('FctReturnChoice', {
    year: '2026',
    choice: 'fctContractors',
    value: JSON.stringify(['X']),
    approverId: 'Owner',
    reason: 'test',
    actionId: 'x',
  });
  const withhold = async (date: string, vat: number) => {
    const row = (
      code: string,
      side: string,
      amount: number,
      party?: string
    ) => ({
      account: c.acc(code),
      ...(party ? { party } : {}),
      [side]: fyo.pesa(amount),
    });
    const doc = await add('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO(date),
      accounts: [
        row('331', 'debit', vat * 20, 'X'),
        row('33311', 'credit', vat),
        row('1121', 'credit', vat * 19),
      ],
    });
    await doc.submit();
  };
  await withhold('2026-07-20', 100000);
  at('2026-08-01');
  await c.set({ organizationType: 'tt133' });
  await c.set(method('2026-08-01'));
  await withhold('2026-08-20', 200000);
  at('2026-10-02');
  const read = async (period: string) =>
    JSON.parse(
      JSON.stringify(await getVatReturnTool.run({ fyo } as Any, { period }))
    );
  t.equal(line(await read('2026-08'), '22'), 0, 'its first return starts at 0');
  const r = await read('2026-09');
  t.equal(line(r, '22'), 200000, 'only what the company withheld');
  const said = r.issues.find((i: Any) => i.code === 'CONTRACTOR_VAT_NOT_IN_22');
  t.deepEqual(
    [Number(said?.amount), said?.from],
    [100000, '2026-08-01'],
    'July’s is named'
  );
});

test('the tax calendar gives no amount for a period with two taxpayers', async (t) => {
  const { c } = await became('2026-08-16');
  await billed(c, '2026-08-20');
  const r = (await taxCalendar(
    { fyo: c.fyo } as Any,
    { horizon: '13weeks', asOf: '2026-10-02', vatFrequency: 'quarterly' } as Any
  )) as Any;
  const due = r.unknown.find((o: Any) => o.id === 'vn-vat-2026-Q3');
  t.deepEqual(
    [due?.amount, due?.code, /^2026-1[01]-/.test(due?.date.used)],
    [null, 'VAT_RETURN_TWO_TAXPAYERS', true],
    'its filing day stays, without a figure'
  );
});

test('close', closeAll);
