/**
 * Pacioli, Spike 02 / WP1.3: document and ledger dates are calendar dates that
 * do not shift with the process timezone.
 *
 * Run under several `TZ` values (UTC, America/Los_Angeles, Asia/Kolkata,
 * Pacific/Kiritimati): the stored strings asserted here are the same in all
 * of them, so a company file written in one timezone reads back the same
 * calendar dates in any other.
 */
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import {
  isCalendarDateField,
  parseCalendarDate,
  storedCalendarDateToDate,
  toCalendarDate,
} from 'utils/dates';
import { Invoice } from '../Invoice/Invoice';
import { Payment } from '../Payment/Payment';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const DAY = '2026-11-20';
const STORED = `${DAY}T00:00:00.000Z`;
const tz = process.env.TZ ?? '(local)';

test(`[${tz}] utils/dates`, (t) => {
  const d = parseCalendarDate(DAY);
  t.equal(toCalendarDate(d), DAY, 'local midnight → same calendar date');
  t.equal(toCalendarDate(DAY), DAY, 'calendar string kept');
  t.equal(toCalendarDate(storedCalendarDateToDate(STORED)!), DAY);
  t.equal(toCalendarDate(storedCalendarDateToDate(DAY)!), DAY);
  t.equal(storedCalendarDateToDate('2026-11-20T10:00:00.000Z'), undefined, 'instant');
  t.throws(() => parseCalendarDate('2026-02-30'), /calendar date/);
  t.throws(() => parseCalendarDate('20-11-2026'), /calendar date/);

  const field = fyo.getField(ModelNameEnum.SalesInvoice, 'date');
  t.ok(isCalendarDateField(field), 'SalesInvoice.date is a calendar date field');
  t.ok(isCalendarDateField(fyo.getField(ModelNameEnum.Payment, 'date')));
  t.notOk(
    isCalendarDateField(fyo.getField(ModelNameEnum.AccountingLedgerEntry, 'date')),
    'ledger entry dates are written by LedgerPosting'
  );
  t.end();
});

const raw = async (schemaName: string, name: string) =>
  (
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['date'],
      filters: { name },
    })) as { date: string }[]
  )[0].date;

let invoiceName = '';

test(`[${tz}] invoice dated ${DAY}: stored, posted and read back as ${DAY}`, async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Calendar Co', role: 'Both' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, { name: 'Day Pass', rate: fyo.pesa(100), for: 'Both' })
    .sync();

  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Calendar Co',
    account: 'Debtors',
    date: parseCalendarDate(DAY),
    items: [{ item: 'Day Pass', rate: fyo.pesa(100), quantity: 1 }],
  }) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  invoiceName = doc.name!;

  t.equal(await raw(ModelNameEnum.SalesInvoice, invoiceName), STORED, 'draft stored');

  await doc.submit();
  t.equal(await raw(ModelNameEnum.SalesInvoice, invoiceName), STORED, 'submitted');

  const entries = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date'],
    filters: { referenceName: invoiceName },
  })) as { date: string }[];
  t.ok(entries.length >= 2, `${entries.length} ledger entries`);
  t.ok(
    entries.every((e) => e.date === STORED),
    `ledger dates ${[...new Set(entries.map((e) => e.date))].join(', ')}`
  );

  fyo.doc.removeFromCache(ModelNameEnum.SalesInvoice, invoiceName);
  const loaded = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    invoiceName
  )) as Invoice;
  t.equal(toCalendarDate(loaded.date as Date), DAY, 'reloaded calendar date');
});

test(`[${tz}] a YYYY-MM-DD string set on the document posts the same day`, async (t) => {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.PurchaseInvoice, {
    party: 'Calendar Co',
    account: 'Creditors',
    items: [{ item: 'Day Pass', rate: fyo.pesa(40), quantity: 1 }],
  }) as Invoice;
  await doc.set('date', DAY);
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();

  const stored = await raw(ModelNameEnum.PurchaseInvoice, doc.name!);
  t.equal(toCalendarDate(storedCalendarDateToDate(stored)!), DAY, `stored ${stored}`);

  const entries = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date'],
    filters: { referenceName: doc.name! },
  })) as { date: string }[];
  t.ok(entries.every((e) => e.date === STORED), 'ledger dated the same day');
});

test(`[${tz}] payment dated ${DAY}`, async (t) => {
  const invoice = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    invoiceName
  )) as Invoice;
  const payment = invoice.getPayment() as Payment;
  await payment.set('date', parseCalendarDate(DAY));
  await payment.sync();
  await payment.submit();

  t.equal(await raw(ModelNameEnum.Payment, payment.name!), STORED, 'payment stored');
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date'],
    filters: { referenceName: payment.name! },
  })) as { date: string }[];
  t.ok(entries.length > 0 && entries.every((e) => e.date === STORED), 'payment ledger');
});

test(`[${tz}] instants keep their time`, async (t) => {
  const at = new Date('2026-11-20T15:45:12.000Z');
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Calendar Co',
    account: 'Debtors',
    date: at,
    items: [{ item: 'Day Pass', rate: fyo.pesa(1), quantity: 1 }],
  }) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  t.equal(await raw(ModelNameEnum.SalesInvoice, doc.name!), at.toISOString());
});

test(`[${tz}] fiscal year from a YYYY-MM-DD string`, async (t) => {
  const values = await fyo.db.getSingleValues(
    { fieldname: 'fiscalYearStart', parent: 'AccountingSettings' },
    { fieldname: 'fiscalYearEnd', parent: 'AccountingSettings' }
  );
  // #57: the helper's year runs 1 April to 31 March (it ended on 1 April).
  const want: Record<string, RegExp> = {
    fiscalYearStart: /^\d{4}-04-01$/,
    fiscalYearEnd: /^\d{4}-03-31$/,
  };
  for (const v of values) {
    const day = toCalendarDate(v.value as Date | string);
    t.ok(want[v.fieldname].test(day ?? ''), `${v.fieldname} ${String(day)}`);
  }
});

closeTestFyo(fyo, __filename);
