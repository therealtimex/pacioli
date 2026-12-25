/**
 * Finding AR (v0.4.59): a posted goods return's own page says what went back,
 * what isn't returned after it, and the day the goods really left.
 * Synthetic (shared rule 9).
 */
import path from 'path';
import test from 'tape';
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

const note = (more: Partial<GoodsBack> = {}): GoodsBack => ({
  kind: 'return',
  source: { schemaName: 'PurchaseReceipt', name: 'PREC-SYN-13' },
  goods: [
    { item: 'Synthetic tile', line: 'r1', came: 10, goes: 2, notReturned: 8 },
  ],
  returns: [],
  ...more,
});
const shown = (n: GoodsBack, lang: 'en' | 'vi' | 'pl' = 'en') => {
  ses.session.lang = lang;
  const m = mountSfc(notice, { notes: [n] });
  const text = textOf(m.root).replace(/\s+/g, ' ');
  const day = m.byTest('goods-back-went-back-on');
  m.unmount();
  return { text, hasDay: !!day };
};

test('AR: a draft return says what goes now, a posted one what went', (t) => {
  const draft = shown(note());
  t.ok(
    draft.text.includes(
      'Synthetic tile: 2 go back now. Not returned after this: 8 of 10.'
    ),
    draft.text
  );
  t.notOk(draft.hasDay, 'no day of its own: none shown');
  const posted = shown(note({ isPosted: true, wentBackOn: '2026-12-11' }));
  t.ok(
    posted.text.includes(
      'Synthetic tile: 2 went back. Not returned after this: 8 of 10.'
    ),
    posted.text
  );
  t.ok(posted.hasDay, 'the day the goods really left');
  t.ok(
    /The return’s notes give .*11.* as the day the goods really left; the return is dated later\./.test(
      posted.text
    ),
    posted.text
  );
  for (const lang of ['vi', 'pl'] as const) {
    const other = shown(
      note({ isPosted: true, wentBackOn: '2026-12-11' }),
      lang
    );
    t.notOk(
      other.text.includes('goodsBack.') || /[{}]/.test(other.text),
      other.text
    );
    t.notEqual(other.text, posted.text, `${lang}: its own words`);
  }
  t.end();
});

test('close', (t) => {
  Object.assign(ses.session, saved);
  if (addedNavigator) delete (globalThis as { navigator?: unknown }).navigator;
  t.end();
});
