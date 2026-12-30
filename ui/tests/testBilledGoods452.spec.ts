/**
 * Issue 452: a debit note at another price than goods that went back, billed.
 * The question stands in parts, each answer apart; its short sentence is above
 * the decision; and Month end is no all clear with it. Synthetic (shared rule
 * 9).
 */
import path from 'path';
import test from 'tape';
import { goodsBackAbove, goodsBackAboveText } from '../src/lib/goodsBack';
import { readFirst } from '../src/lib/periodClose';
import type { PeriodCloseCheck } from '../src/lib/periodClose';
import type { GoodsBack } from '../src/lib/view';
import { mountSfc, textOf } from './sfc';

const notice = path.resolve(__dirname, '../src/components/GoodsBackNotice.vue');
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

const inAll = (text: string) => ({ en: text, vi: text, pl: text });
const note = (more: Partial<GoodsBack> = {}): GoodsBack => ({
  kind: 'note',
  source: { schemaName: 'PurchaseReceipt', name: 'PREC-SYN-1' },
  goods: [],
  returns: [{ name: 'PREC-SYN-2', date: '2026-11-02' }],
  words: inAll('The fact.\nIf it is so, this.\nIf not, that.'),
  above: inAll('Before you approve PINV-SYN-2, look at PREC-SYN-2.'),
  ...more,
});
const parts = (n: GoodsBack) => {
  ses.session.lang = 'en';
  const m = mountSfc(notice, { notes: [n] });
  const row = m.byTest('goods-back-row');
  const out = (row?.children ?? [])
    .map((x) => textOf(x as Parameters<typeof textOf>[0]).trim())
    .filter(Boolean);
  m.unmount();
  return out;
};

test('452: the fact, then each answer apart', (t) => {
  t.deepEqual(parts(note({ billed: ['PREC-SYN-2'] })), [
    'The fact.',
    'If it is so, this.',
    'If not, that.',
  ]);
  t.equal(parts(note()).length, 1, 'other questions stay in one piece');
  t.end();
});

test('452: above the decision, with the name once', (t) => {
  const n = note({ billed: ['PREC-SYN-2'] });
  t.equal(goodsBackAbove(n), 'goodsBack.aboveSame', 'its title');
  const own = 'Before you approve PINV-SYN-2, look at PREC-SYN-2.';
  const at = { schemaName: 'PurchaseInvoice' };
  t.equal(goodsBackAboveText({ ...n, ...at, name: 'PINV-SYN-2' }, 'en'), own);
  t.equal(
    goodsBackAboveText({ ...n, ...at, name: 'PINV-SYN-9' }, 'en'),
    `PINV-SYN-9: ${own}`,
    'a sentence without the name gets it'
  );
  t.end();
});

test('452: Month end is read first', (t) => {
  const matchedAtOtherPrice = { count: 1, documents: [] };
  t.ok(readFirst({ matchedAtOtherPrice } as unknown as PeriodCloseCheck));
  t.notOk(readFirst({} as PeriodCloseCheck));
  t.end();
});

test('452: put the session back', (t) => {
  Object.assign(ses.session, saved);
  if (addedNavigator) delete (globalThis as { navigator?: unknown }).navigator;
  t.end();
});
