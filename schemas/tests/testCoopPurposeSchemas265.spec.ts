/**
 * Issue 265 (task co1 round 2 step 4): a Vietnamese cooperative's purpose
 * for a line is a field on three line tables, in Vietnam only; the marks on
 * posted lines and the members' agreements are tables of their own.
 */
import test from 'tape';
import { getSchemas } from '..';
import type { SelectOption } from '../types';
import AgreementStub from '../regional/vn/CooperativeAgreement.json';
import JournalStub from '../regional/vn/JournalEntryAccount.json';
import PurchaseStub from '../regional/vn/PurchaseInvoiceItem.json';
import SalesStub from '../regional/vn/SalesInvoiceItem.json';

const LINES = [
  'SalesInvoiceItem',
  'PurchaseInvoiceItem',
  'JournalEntryAccount',
];
const TABLES = ['CooperativeMark', 'CooperativeAgreement'];
const PURPOSE = 'cooperativePurpose';

const fieldOf = (country: string, schemaName: string, fieldname: string) =>
  getSchemas(country, [])[schemaName]?.fields.find(
    (f) => f.fieldname === fieldname
  );

test('265: the purpose is on Vietnam’s three line tables and nowhere else', (t) => {
  for (const country of ['vn', 'us', 'in', 'sg', '-']) {
    const map = getSchemas(country, []);
    t.deepEqual(
      Object.values(map)
        .filter((s) => s?.fields.some((f) => f.fieldname === PURPOSE))
        .map((s) => s!.name)
        .sort(),
      country === 'vn' ? [...LINES].sort() : [],
      `${country}: the field`
    );
    t.deepEqual(
      TABLES.filter((n) => !!map[n]),
      country === 'vn' ? TABLES : [],
      `${country}: the tables`
    );
  }
  for (const name of LINES) {
    const f = fieldOf('vn', name, PURPOSE);
    t.notOk(f?.required, `${name}: optional`);
    t.equal(f?.default, undefined, `${name}: no default`);
    t.ok(
      fieldOf('vn', name, 'account') && fieldOf('vn', name, 'parent'),
      `${name}: every field it had`
    );
  }
  for (const stub of [SalesStub, PurchaseStub, JournalStub])
    t.deepEqual(Object.keys(stub), ['name', 'fields'], `${stub.name}: a stub`);
  t.end();
});

test('265: a mark takes the same purposes as a line; what is stated is never edited', (t) => {
  const values = (schemaName: string, fieldname: string) =>
    (
      fieldOf('vn', schemaName, fieldname) as unknown as {
        options: SelectOption[];
      }
    ).options.map((o) => o.value);
  const purposes = values('SalesInvoiceItem', PURPOSE);
  t.equal(purposes.length, 7);
  for (const name of LINES) t.deepEqual(values(name, PURPOSE), purposes, name);
  t.deepEqual(values('CooperativeMark', 'purpose'), purposes, 'a mark');
  for (const name of [...TABLES, 'CooperativeYearStatement']) {
    const map = getSchemas('vn', []);
    const own = map[name]!.fields.filter(
      (f) => !f.meta && f.fieldname !== 'name'
    );
    t.ok(
      own.every((f) => f.readOnly),
      `${name}: every field read-only`
    );
    t.ok(
      own.some((f) => f.fieldname === 'withdrawnAt'),
      `${name}: when it was withdrawn`
    );
  }
  t.equal(AgreementStub.create, false);
  t.end();
});
