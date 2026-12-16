/**
 * Task w1215 item 1c (#158's transition): the till page's words for
 * DRAFT_TOTAL_CHANGED, the close's refusal of a draft that works out at
 * another total than it was saved and paid at. In the owner's language,
 * naming the draft and the three amounts in the page's number format,
 * without the server's English; the plain words when the particulars are
 * missing.
 */
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import { TILL_REFUSAL_CODES } from '../src/lib/till';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

let session: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function signIn(lang: 'en' | 'vi' | 'pl') {
  if (!session) {
    before = globalsNow();
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    session =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = session.session.lang;
  }
  Object.assign(session.session, {
    role: 'cashier',
    name: 'Dee Sample',
    cashier: null,
    lang,
    companyView: null,
    company: { id: 'sample', name: 'Sample Bakery', currency: 'USD' },
  });
}

const SERVER =
  'Refund SINV-1002 was saved at -2,190.00 but works out at -1,990.00 now …';
const refusal = (details: Record<string, unknown>) =>
  new ApiError(409, 'DRAFT_TOTAL_CHANGED', SERVER, details);

test('w1215 1c: the till page knows the code', (t) => {
  t.ok(
    (TILL_REFUSAL_CODES as readonly string[]).includes('DRAFT_TOTAL_CHANGED'),
    'DRAFT_TOTAL_CHANGED is a till refusal code'
  );
  t.end();
});

for (const [lang, saved, now, paid] of [
  ['en', '2,190.00', '1,990.00', '2,190.00'],
  ['vi', '2.190,00', '1.990,00', '2.190,00'],
  ['pl', '2190,00', '1990,00', '2190,00'],
] as const) {
  test(`w1215 1c, ${lang}: a refund and a sale, in words`, async (t) => {
    signIn(lang);
    const { tillRefusalText } = await import('../src/lib/useTillSend');
    const base = {
      document: 'SINV-1002',
      saved: '-2190.00',
      now: '-1990.00',
      paid: '2190.00',
    };
    const refund = tillRefusalText(refusal({ ...base, isReturn: true }));
    const want = (key: string) =>
      translate(lang, key, {
        document: 'SINV-1002',
        saved,
        now,
        paid,
      }).replace(/ /g, ' ');
    const plain = (s: string | null) => (s ?? '').replace(/[  ]/g, ' ');
    t.equal(
      plain(refund),
      want('till.refusal.draftTotalChangedRefund').replace(/ /g, ' '),
      `the refund: ${refund}`
    );
    t.ok(
      plain(refund).includes(saved) && plain(refund).includes(now),
      'its amounts in the page’s format, without a minus'
    );
    t.notOk(refund?.includes('works out at -'), 'not the server’s English');
    const sale = tillRefusalText(
      refusal({ ...base, isReturn: false, saved: '2190.00', now: '1990.00' })
    );
    t.equal(
      plain(sale),
      want('till.refusal.draftTotalChangedSale').replace(/ /g, ' '),
      `a sale: ${sale}`
    );
    t.equal(
      tillRefusalText(refusal({ document: 'SINV-1002' })),
      translate(lang, 'till.refusal.DRAFT_TOTAL_CHANGED'),
      'without its particulars: the plain words'
    );
  });
}

/* Task lp1 (#178): a counted session's way out, and a sale paid in points. */
for (const lang of ['en', 'vi', 'pl'] as const)
  test(`lp1 #178, ${lang}: a counted session, and a sale paid in points`, async (t) => {
    signIn(lang);
    const { tillRefusalText } = await import('../src/lib/useTillSend');
    const words = (extra: Record<string, unknown>) =>
      (
        tillRefusalText(
          refusal({
            document: 'SINV-1002',
            isReturn: false,
            saved: '0.00',
            now: '-200.00',
            paid: '0.00',
            ...extra,
          })
        ) ?? ''
      )
        .replace(/[\u00a0\u202f]/g, ' ')
        .replace(/\u2212/g, '-');
    const open = words({});
    t.ok(/-200[.,]00/.test(open), `below zero, with its minus: ${open}`);
    const note = translate(lang, 'till.refusal.draftTotalChangedPoints');
    t.equal(words({ points: '200' }), `${open} ${note}`, `and why: ${note}`);
    for (const isReturn of [false, true]) {
      const counted = words({ isReturn, counted: true });
      t.notEqual(counted, words({ isReturn }), `counted: ${counted}`);
      t.notOk(/[{}]|till\./.test(counted), 'every word filled in');
    }
  });

test('w1215 1c: signed out, the globals as before', (t) => {
  takeBack(t, before, session);
});
