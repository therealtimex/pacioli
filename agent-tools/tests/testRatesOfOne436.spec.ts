/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 436: invoices and bills in another currency that were posted at a rate
 * of 1: named before the yes, at Month end and in the agent's lists, and left out of year-end
 * rates. All names and figures are made up (shared rule 9).
 */
import { foreignInvoicesNotRevalued } from 'models/baseModels/JournalEntry/foreignCurrency';
import test from 'tape';
import type { Any, Company } from './vatCompany287';
import { closeAll, make } from './vatCompany287';

const PI = 'PurchaseInvoice';
const JE = 'JournalEntry';

async function trade() {
  const c = await make('tt133', undefined, true, {});
  for (const [name, role, account] of [
    ['Abroad', 'Supplier', '331'],
    ['Buyer', 'Customer', '131'],
  ])
    await c.fyo.doc
      .getNewDoc('Party', {
        ...{ name, role, currency: 'USD' },
        defaultAccount: c.acc(account),
      })
      .sync();
  return c;
}
const bill = async (
  c: Company,
  ...[exchangeRate, rate, invoiceNumber]: string[]
) => {
  const { name } = await c.bill({
    ...{ party: 'Abroad', exchangeRate },
    ...{ invoiceSeries: '1C26TAA', invoiceNumber },
    items: [{ item: 'Dịch vụ', quantity: 1, rate, tax: 'VAT-10-IN' }],
  });
  await c.post(PI, name);
  return name as string;
};
const rates = (c: Company, rate: string, date = '2026-12-31') =>
  c.write('create_draft_revaluation', {
    ...{ date, invoices: true },
    rates: [{ currency: 'USD', rate }],
  });
const close = (c: Company, fromDate: string, toDate: string) =>
  c.read('get_period_close_check', { fromDate, toDate });
const listed = async (c: Company, side = 'purchase_') =>
  c.read(`list_outstanding_${side}invoices`, {});
const names = (list: Any[] | undefined) => (list ?? []).map((x) => x.name);

test('436: posted at a rate of 1: Month end and the agent’s lists', async (t) => {
  const c = await trade();
  const right = await bill(c, '25340', '8.79', '1');
  t.notOk('ratesOfOne' in (await listed(c)), 'none: the key is absent');
  const before = await close(c, '2026-01-01', '2026-12-31');
  t.notOk('ratesOfOne' in before, 'at Month end too');
  const wrong = await bill(c, '1', '222739', '2');
  const list = await listed(c);
  t.deepEqual(names(list.ratesOfOne), [wrong], 'the wrong one only');
  t.deepEqual(
    [list.ratesOfOne[0].currency, list.ratesOfOne[0].total],
    ['USD', '245012.90']
  );
  t.notOk('ratesOfOne' in (await listed(c, '')), 'not among the sales');
  const { date } = list.ratesOfOne[0];
  const month = date.slice(0, 7);
  const now = await close(c, `${month}-01`, `${month}-28`);
  t.deepEqual(names(now.ratesOfOne.documents), [wrong]);
  t.equal(now.ready, true, 'it stops nothing');
  t.notOk(
    'ratesOfOne' in (await close(c, '2026-01-01', '2026-01-31')),
    'not before its date'
  );
  const open = await close(c, '2026-12-01', '2026-12-31');
  t.deepEqual(names(open.ratesOfOne.documents), [wrong], 'later: while open');
  const paying = await c.write('create_draft_payment', {
    ...{ invoiceType: PI, invoice: wrong, amount: '245012.90' },
    ...{ date: '2026-09-15', exchangeRate: '1', cashAccount: c.acc('1111') },
    paymentMethod: 'Cash',
  });
  await c.post(JE, paying.journalEntry.name);
  const paid = await listed(c);
  t.notOk(names(paid.invoices).includes(wrong), 'paid: nothing is open');
  t.deepEqual(names(paid.ratesOfOne), [wrong], 'and still named');
  t.equal(Number(paid.ratesOfOne[0].owed), 0);
  t.notOk(
    'ratesOfOne' in (await close(c, '2026-12-01', '2026-12-31')),
    'at Month end only in its own month'
  );
  t.ok(names(paid.invoices).includes(right));
  await closeAll();
  t.end();
});

test('436: year-end rates leave it out, unless the rate is about 1', async (t) => {
  const c = await trade();
  const right = await bill(c, '25340', '8.79', '1');
  const wrong = await bill(c, '1', '222739', '2');
  const out = await rates(c, '26000');
  t.deepEqual(
    out.lines.map((l: Any) => l.invoice?.name),
    [right],
    'a line for the right one only'
  );
  t.ok(Math.abs(Number(out.net)) < 10000, `no loss of billions (${out.net})`);
  t.deepEqual(names(out.leftOut), [wrong]);
  const [one] = out.leftOut;
  t.equal(one.atOne, true);
  t.notOk('booked' in one || 'gain' in one, 'no figure from a wrong amount');
  t.ok(one.note.includes('at an exchange rate of 1'));
  await c.post(JE, out.journalEntry.name);
  const after = await close(c, '2026-01-01', '2026-12-31');
  const left = after.yearEnd.foreignInvoicesNotRevalued;
  t.deepEqual(names(left), [wrong], 'and it stays in the year’s list');
  t.equal(left[0].leftOut.atOne, true);
  await closeAll();
  t.end();
});

test('436: two currencies of about the same value', async (t) => {
  const c = await trade();
  const same = await bill(c, '1', '1000', '1');
  const draft = await rates(c, '1.05', '2026-11-30');
  t.notOk('leftOut' in draft, 'a rate of about 1: as any other');
  t.equal(Number(draft.net), -55);
  await c.post(JE, draft.journalEntry.name);
  t.deepEqual(
    await foreignInvoicesNotRevalued(c.fyo, '2026-11-30'),
    [],
    'the year’s list goes by those rates'
  );
  const far = await rates(c, '26000');
  t.equal(far.journalEntry, null);
  t.deepEqual(names(far.leftOut), [same]);
  t.deepEqual(
    [far.leftOut[0].booked.dates, Number(far.leftOut[0].booked.gain)],
    [['2026-11-30'], -55],
    'what rates booked before'
  );
  t.ok(/have booked 55(\.00)? VND of loss/.test(far.leftOut[0].note));
  const year = await rates(c, '1.05');
  t.equal(year.journalEntry, null, 'nothing to book');
  t.notOk('leftOut' in year);
  await closeAll();
  t.end();
});

/** As Frappe Books recorded it: 100,000 đồng, no amount in dollars. */
async function oldPayment(c: Company, bill: string, name = 'PAY-OLD-1') {
  const [at, party] = [new Date('2026-09-15T00:00:00.000Z'), 'Abroad'];
  const amount = c.fyo.pesa(100000);
  await c.fyo.db.insert('Payment', {
    ...{ name, party, date: at, paymentType: 'Pay' },
    ...{ account: c.acc('1111'), paymentAccount: c.acc('331') },
    ...{ paymentMethod: 'Cash', numberSeries: 'PAY-', submitted: true },
    ...{ amount, amountPaid: amount, writeoff: c.fyo.pesa(0) },
    ...{ cancelled: false, created: at, modified: at },
    ...{ createdBy: 'old', modifiedBy: 'old' },
    for: [
      {
        ...{ name: `${name}-0`, parent: name, idx: 0, amount },
        ...{ parentSchemaName: 'Payment', parentFieldname: 'for' },
        ...{ referenceType: PI, referenceName: bill },
      },
    ],
  } as Any);
}

test('436: also paid in part by Frappe Books: the rate of 1 is the reason', async (t) => {
  const c = await trade();
  const both = await bill(c, '1', '222739', '1');
  await oldPayment(c, both);
  const { leftOut } = await rates(c, '26000');
  t.equal(leftOut.length, 1, 'named once');
  t.deepEqual(
    [leftOut[0].atOne, leftOut[0].payments, Number(leftOut[0].owed)],
    [true, [], 145012.94],
    'what is left, by the bill in whole đồng'
  );
  t.notOk('gain' in leftOut[0] || 'booked' in leftOut[0], 'no estimate');
  const near = await rates(c, '1.05');
  t.notOk('leftOut' in near, 'at about 1 it counts, with what was paid');
  t.deepEqual(
    [near.first[0].name, near.first[0].payments, Number(near.first[0].owed)],
    [both, ['PAY-OLD-1'], 145012.94]
  );
  t.equal(
    Number(near.net),
    Math.round(145012.94 - 145012.94 * 1.05),
    'by what is left, not by the whole bill'
  );
  await c.post(JE, near.journalEntry.name);
  t.deepEqual(
    await foreignInvoicesNotRevalued(c.fyo, '2026-12-31'),
    [],
    'and the year’s list goes by those rates'
  );
  const far = await rates(c, '26000');
  t.deepEqual(
    [names(far.leftOut), far.leftOut[0].atOne, 'first' in far],
    [[both], true, false],
    'at another rate it is left out again'
  );
  await closeAll();
  t.end();
});

test('436: rates that left it out for its rate of 1 didn’t count it', async (t) => {
  const c = await trade();
  const right = await bill(c, '25340', '8.79', '1');
  await oldPayment(c, right);
  const both = await bill(c, '1', '222739', '2');
  await oldPayment(c, both, 'PAY-OLD-2');
  const far = await rates(c, '26000', '2026-11-30');
  t.deepEqual([names(far.first), names(far.leftOut)], [[right], [both]]);
  await c.post(JE, far.journalEntry.name);
  const near = await rates(c, '1.05');
  t.deepEqual(names(near.first), [both], 'so it is new in these');
  await closeAll();
  t.end();
});

test('436: a sale too, with a gain', async (t) => {
  const c = await trade();
  const { name } = await c.write('create_draft_sales_invoice', {
    ...{ party: 'Buyer', date: '2026-08-05', exchangeRate: '1' },
    items: [{ item: 'Dịch vụ', quantity: 1, rate: '1000', tax: 'VAT-10-OUT' }],
  });
  await c.post('SalesInvoice', name);
  t.deepEqual(names((await listed(c, '')).ratesOfOne), [name]);
  const draft = await rates(c, '1.05', '2026-11-30');
  await c.post(JE, draft.journalEntry.name);
  const far = await rates(c, '26000');
  t.deepEqual(names(far.leftOut), [name]);
  t.equal(Number(far.leftOut[0].booked.gain), 55);
  await closeAll();
  t.end();
});

const typed = (c: Company, exchangeRate: string, rate = '8.79') =>
  c.bill({
    ...{ party: 'Abroad', exchangeRate },
    items: [{ item: 'Dịch vụ', quantity: 1, rate, tax: 'VAT-10-IN' }],
  });
const asked = async (c: Company, schemaName: string, name: string) =>
  (await c.write('request_approval', { schemaName, name })).approval;

test('436: before the yes, also where the books have one already', async (t) => {
  const c = await trade();
  const one = await typed(c, '1', '222739');
  const first = await asked(c, PI, one.name);
  t.deepEqual(
    [first.rateCheck[0].isOne, first.rateCheck[0].books],
    [true, null],
    'the first document in dollars'
  );
  await c.post(PI, one.name);
  const again = (await asked(c, PI, (await typed(c, '1', '222739')).name))
    .rateCheck[0];
  t.deepEqual(
    [again.isOne, again.books.isOne, again.warning],
    [true, true, undefined],
    'the next one, no longer silent'
  );
  const right = (await asked(c, PI, (await typed(c, '25340')).name))
    .rateCheck[0];
  t.deepEqual(
    [right.isOne, right.books.isOne, right.direction],
    [undefined, true, 'above'],
    'a right one: it is the books’ rate that is wrong'
  );
  const own = await c.bill();
  t.notOk(
    'rateCheck' in (await asked(c, PI, own.name)),
    'nothing for a bill in đồng'
  );
  await closeAll();
  t.end();
});

test('436: half a đồng is no loss from rates, and a payment’s refusal', async (t) => {
  const c = await trade();
  const right = await bill(c, '25340', '100', '1');
  // 1,113,695 + 10% = 1,225,064.50 "USD"; the ledger has 1,225,065.
  const wrong = await bill(c, '1', '1113695', '2');
  const { leftOut } = await rates(c, '26000');
  t.deepEqual(names(leftOut), [wrong]);
  t.notEqual(Number(leftOut[0].owed), Number(leftOut[0].bookValue), 'half');
  t.notOk('booked' in leftOut[0], 'no rates were posted');
  t.notOk(/have booked/.test(leftOut[0].note), leftOut[0].note);

  const refused = async (invoice: string, amount: string) => {
    try {
      await c.write('create_draft_payment', {
        ...{ invoiceType: PI, invoice, amount, exchangeRate: '25340' },
        ...{ date: '2026-09-15', cashAccount: c.acc('1111') },
        paymentMethod: 'Cash',
      });
    } catch (error) {
      const { message, details } = error as Any;
      return `${message} ${JSON.stringify(details ?? '')}`;
    }
    return '';
  };
  for (const amount of ['48.35', '2000000']) {
    const words = await refused(wrong, amount);
    t.ok(/posted at an exchange rate of 1/.test(words), `${amount}: ${words}`);
    t.ok(/show the accountant before it is paid/.test(words));
    t.notOk(/or pay the full|enable them with/.test(words), 'proposes neither');
  }
  const usual = await refused(right, '48.35');
  t.ok(/enable them with/.test(usual), 'another bill: as before');
  t.notOk(/rate of 1/.test(usual));
  await closeAll();
  t.end();
});
