/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 436: invoices and bills in another currency that were posted at a rate
 * of 1: named before the yes, at Month end and in the agent's lists, and left out of year-end
 * rates. All names and figures are made up (shared rule 9).
 */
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
