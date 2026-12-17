/**
 * Task lp1 (follow-ups 28 and 29): approving a payment, or a journal line,
 * whose invoice was settled since is refused. The page words it from the
 * refusal's details in English, Vietnamese and Polish, single and batch; the
 * server's English sentence when a detail is missing. Synthetic only.
 */
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { refusalText } from '../src/lib/ownDraft';
import { session } from '../src/lib/session';

type Any = Record<string, unknown>;
const SERVER = 'Approval APR-0002 can’t be approved: the server’s sentence.';
const ONE: Any = {
  field: 'id',
  reason: 'SETTLED_SINCE',
  at: 'single',
  schemaName: 'Payment',
  name: 'PAY-1002',
  paymentType: 'Receive',
  invoice: 'SINV-1001',
  currency: 'VND',
  takes: '100000.00000000000',
  left: '40000.00000000000',
  nothingLeft: false,
  part: false,
};
const BATCH = { ...ONE, at: 'batch', documents: 3 };
const NONE = { left: '0', nothingLeft: true };

const said = (lang: Lang, details: Any) => {
  session.lang = lang;
  return refusalText(
    new ApiError(409, 'BUSINESS_RULE_VIOLATION', SERVER, details),
    'decide.refused',
    (k, p) => translate(lang, k, p),
    { sentence: true }
  );
};

test('the refusal of what an invoice no longer owes, in the page’s language', (t) => {
  const before = session.lang;
  const WORDS: [Lang, string, Any, string][] = [
    [
      'en',
      'one',
      ONE,
      'Payment received PAY-1002 settles 100,000 VND of SINV-1001, which owes only 40,000 VND. Nothing was approved. Reject this request. PAY-1002 is then drafted again for 40,000 VND or less.',
    ],
    [
      'vi',
      'one',
      ONE,
      'Phiếu thu PAY-1002 tất toán 100.000 VND của SINV-1001, nhưng SINV-1001 chỉ còn 40.000 VND chưa tất toán. Chưa có gì được duyệt. Hãy từ chối yêu cầu này. Sau đó PAY-1002 được lập lại với số tiền không quá 40.000 VND.',
    ],
    [
      'vi',
      'a batch, after the ones before it',
      { ...BATCH, ...NONE, afterOthers: true },
      'Phiếu thu PAY-1002 tất toán 100.000 VND của SINV-1001, nhưng sau các chứng từ đứng trước trong lô này, SINV-1001 không còn khoản nào chưa tất toán. Chưa có gì được duyệt. Hãy từ chối lô này. Sau đó PAY-1002 được bỏ. Các chứng từ còn lại của lô được gửi duyệt lại.',
    ],
    [
      'pl',
      'several invoices',
      { ...BATCH, part: true },
      'Płatność przychodząca PAY-1002 rozlicza 100 000 VND z SINV-1001, a do rozliczenia zostało tylko 40 000 VND. Nic nie zatwierdzono. Odrzuć pakiet. Potem PAY-1002 trzeba przygotować od nowa, z kwotą dla SINV-1001 nie większą niż 40 000 VND. O zatwierdzenie pozostałych dokumentów pakietu trzeba poprosić ponownie.',
    ],
  ];
  for (const [lang, what, details, words] of WORDS)
    t.equal(
      said(lang, details).replace(/[\u00a0\u202f]/g, ' '),
      words,
      `${lang}, ${what}`
    );

  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const T = (k: string, p?: Record<string, string>) => translate(lang, k, p);
    const at = { name: 'PAY-1002', invoice: 'SINV-1001' };
    for (const [what, details, end] of [
      ['nothing left', { ...ONE, ...NONE }, T('settled.discard', at)],
      [
        'nothing left of one of several',
        { ...ONE, ...NONE, part: true },
        T('settled.without', at),
      ],
      [
        'cancelled',
        { ...ONE, ...NONE, takes: undefined, left: undefined, cancelled: true },
        T('settled.discard', at),
      ],
      [
        'a batch of one',
        { ...BATCH, ...NONE, documents: 1 },
        T('settled.discard', at),
      ],
      ['a batch of three', { ...BATCH, ...NONE }, T('settled.rest')],
    ] as [string, Any, string][]) {
      const words = said(lang, details);
      t.ok(
        words.endsWith(end) && !/[{}]|settled\./.test(words),
        `${lang}, ${what}: ${words}`
      );
    }
    for (const gone of ['at', 'name', 'invoice', 'currency', 'takes', 'left'])
      t.ok(
        said(lang, { ...ONE, [gone]: undefined }).includes(SERVER),
        `${lang}, no ${gone}: the server’s sentence`
      );
  }
  session.lang = before;
  t.end();
});
