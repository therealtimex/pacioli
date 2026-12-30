/**
 * Issue 457: which batch of the goods a line is for stands under its item, on
 * an invoice's lines and on a goods document's, on the draft and on the
 * approval; where a request didn't cover it, nothing is shown. Synthetic
 * (shared rule 9).
 */
import path from 'path';
import test from 'tape';
import type { Snapshot } from '../src/lib/view';
import { mountSfc, textOf } from './sfc';

const content = path.resolve(
  __dirname,
  '../src/components/DocumentContent.vue'
);
let addedNavigator = false;
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { language: 'en' },
  });
  addedNavigator = true;
}
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ses =
  require('../src/lib/session') as typeof import('../src/lib/session');
const saved = { ...ses.session };

const invoice = (batch?: string) =>
  ({
    schemaName: 'SalesInvoice',
    name: 'SINV-SYN-1',
    party: 'Synthetic buyer',
    date: '2026-11-02',
    currency: 'VND',
    grandTotal: '200000.00',
    netTotal: '200000.00',
    taxes: [],
    items: [
      {
        item: 'Synthetic tea',
        account: 'Sales',
        quantity: '2',
        rate: '100000.00',
        amount: '200000.00',
        ...(batch ? { batch } : {}),
      },
    ],
  } as unknown as Snapshot);
const goods = (more: Record<string, unknown>) =>
  ({
    schemaName: 'Shipment',
    name: 'SHPM-SYN-1',
    party: 'Synthetic buyer',
    date: '2026-11-02',
    items: [
      {
        item: 'Synthetic tea',
        location: 'Stores',
        quantity: '2',
        rate: '60000.00',
        amount: '120000.00',
        ...more,
      },
    ],
  } as unknown as Snapshot);
const shown = (
  snapshot: Snapshot,
  at: string,
  lang: 'en' | 'vi' | 'pl' = 'en'
) => {
  ses.session.lang = lang;
  const m = mountSfc(content, { snapshot, onApproval: true });
  const node = m.byTest(at);
  const text = node ? textOf(node).replace(/\s+/g, ' ').trim() : null;
  m.unmount();
  return text;
};

test('457: an invoice line names its batch', (t) => {
  t.equal(shown(invoice('L1'), 'item-batch'), 'Batch: L1');
  t.equal(shown(invoice('L1'), 'item-batch', 'vi'), 'Lô hàng: L1');
  t.equal(shown(invoice('L1'), 'item-batch', 'pl'), 'Partia: L1');
  t.equal(shown(invoice(), 'item-batch'), null, 'none covered: none shown');
  t.end();
});

test('457: a goods line too, beside its serial number', (t) => {
  const at = 'stock-line-batch';
  t.equal(shown(goods({ batch: 'L1' }), at), 'Batch: L1');
  t.equal(
    shown(goods({ batch: 'L1', serialNumber: 'SN-1' }), at),
    'Batch: L1 · SN-1'
  );
  t.equal(shown(goods({ serialNumber: 'SN-1' }), at), 'SN-1');
  t.equal(shown(goods({}), at), null);
  t.end();
});

test('457: put the session back', (t) => {
  Object.assign(ses.session, saved);
  if (addedNavigator) delete (globalThis as { navigator?: unknown }).navigator;
  t.end();
});
