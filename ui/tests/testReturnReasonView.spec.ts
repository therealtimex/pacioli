/**
 * Pacioli (task rsn): a credit or debit note's reason on the document and
 * approval pages, read from its signed content (documentView), and its
 * label in every language. Made-up names.
 */
import test from 'tape';
import { documentView } from '../src/lib/view';
import en from '../src/locales/en';
import vi from '../src/locales/vi';
import pl from '../src/locales/pl';

const note = (extra: Record<string, unknown>) =>
  documentView(
    {
      schemaName: 'SalesInvoice',
      name: 'CN-1',
      party: 'A Customer',
      date: '2026-03-05',
      isReturn: true,
      returnAgainst: 'INV-1',
      ...extra,
    } as never,
    'USD'
  );

test('a note with a reason: shown right after the invoice it returns, as written', (t) => {
  const v = note({ returnReason: '1 unit returned damaged\nboxed' });
  const keys = v.fields.map(([k]) => k);
  const at = keys.indexOf('field.returnAgainst');
  t.ok(at >= 0, 'return against');
  t.deepEqual(
    v.fields[at + 1],
    ['field.returnReason', '1 unit returned damaged\nboxed'],
    'then the reason, line break kept'
  );
  t.end();
});

test('a note stored before (no reason) and an invoice show no reason', (t) => {
  t.notOk(
    note({}).fields.some(([k]) => k === 'field.returnReason'),
    'an old note: none'
  );
  const inv = documentView(
    {
      schemaName: 'SalesInvoice',
      name: 'INV-2',
      party: 'A Customer',
      date: '2026-03-05',
      returnReason: 'stray',
    } as never,
    'USD'
  );
  t.notOk(
    inv.fields.some(([k]) => k === 'field.returnReason'),
    'not a return: none'
  );
  t.end();
});

test('the label in en, vi and pl', (t) => {
  const label = (m: { messages: Record<string, string> }) =>
    m.messages['field.returnReason'];
  t.equal(label(en), 'Reason');
  t.equal(label(vi), 'Lý do');
  t.equal(label(pl), 'Powód');
  t.end();
});
