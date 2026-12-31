import { h } from 'vue';
import {
  MADE_STAYS,
  MADE_STAYS_TITLE,
  NOTES_AFTER_CANCEL,
  NOTES_AFTER_CANCEL_LINE,
  NOTES_AFTER_CANCEL_TITLE,
  NOTES_LEFT_OFF,
  NOTES_LEFT_OFF_LINE,
  NOTES_LEFT_OFF_TITLE,
  OFF_AFTER_CANCEL,
  OFF_AFTER_CANCEL_LINE,
  OTHERS_TITLE,
  REST_STAYS,
  USED_STAYS,
  USED_STAYS_LINE,
  REST_STAYS_LINE as LINE,
  WORTH_OUTSIDE,
  WORTH_OUTSIDE_LINE,
  WRONG_WAY_LINE,
  madeStaysLine,
  wrongWayWords,
} from '../../../agent-tools/restStaysWords';
import {
  cutShippedLaterWords,
  fuelShippedLaterWords,
  shippedLaterLine,
} from '../../../agent-tools/vatShippedLaterWords';
import {
  CLOSED_ORDER_LINE,
  NOT_AGAIN,
  WENT_BACK,
} from '../../../agent-tools/closedOrderWords';
import { t } from '../../src/lib/session';
import RestStaysNotice from '../../src/components/RestStaysNotice.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** Issue 440: agent-tools/restStays.ts. Made-up goods. */
const line = (item: string, way: keyof typeof LINE = 'low') => {
  const of = (s: string) =>
    s
      .replace('{item}', item)
      .replace('{amount}', '50.000 đồng')
      .replace('{documents}', 'PREC-1003');
  return { en: of(LINE[way].en), vi: of(LINE[way].vi), pl: of(LINE[way].pl) };
};
const outside = () => {
  const of = (s: string) =>
    s
      .replace('{item}', 'Trà mẫu')
      .replace('{units}', '1')
      .replace('{document}', 'PREC-1004')
      .replace('{value}', '-93.333 đồng')
      .replace('{from}', '10.000 đồng')
      .replace('{to}', '100.000 đồng');
  const { en, vi, pl } = WORTH_OUTSIDE_LINE.several;
  return {
    lines: [{ en: of(en), vi: of(vi), pl: of(pl) }],
    words: WORTH_OUTSIDE,
  };
};
const showOutside = () =>
  h(RestStaysNotice, {
    rests: outside(),
    title: t('worthOutside.title'),
    'data-test': 'worth-outside',
  });
/** Issue 480: a production was cancelled, a goods return has a value on it. */
const showMade = (end: keyof typeof MADE_STAYS, items = ['Bàn gỗ mẫu']) => {
  const of = (s: string, item: string, i = 0) =>
    s
      .replace('{movement}', 'SMOV-1001')
      .replace('{documents}', i ? 'PREC-1004, PREC-1005' : 'PREC-1004')
      .split('{return}')
      .join('PREC-1004')
      .split('{finished}')
      .join(item)
      .split('{material}')
      .join('Gỗ tấm mẫu')
      .replace('{amount}', '600.000 đồng');
  const words = MADE_STAYS[end];
  return h(RestStaysNotice, {
    rests: {
      lines: items.map((item, i) => {
        const { en, vi, pl } = madeStaysLine(
          i ? 'transfer' : 'production',
          i ? 'low' : 'high'
        );
        return {
          en: of(en, item, i),
          vi: of(vi, item, i),
          pl: of(pl, item, i),
        };
      }),
      words: {
        en: of(words.en, ''),
        vi: of(words.vi, ''),
        pl: of(words.pl, ''),
      },
      title: MADE_STAYS_TITLE.production,
    },
    'data-test': 'made-stays',
  });
};
const showWrongWay = (way: keyof typeof WRONG_WAY_LINE) => {
  const of = (s: string) =>
    s
      .replace('{document}', 'SHPM-1002')
      .replace('{items}', 'Trà mẫu')
      .replace('{amount}', '75.196 đồng');
  const { en, vi, pl } = WRONG_WAY_LINE[way];
  return h(RestStaysNotice, {
    rests: {
      lines: [{ en: of(en), vi: of(vi), pl: of(pl) }],
      words: wrongWayWords(way, false),
    },
    title: t('returnsWrongWay.title'),
    'data-test': 'returns-wrong-way',
  });
};
const showUsed = (
  when: 'asked' | 'cancelled',
  ways: (keyof typeof USED_STAYS_LINE)[] = [
    when === 'asked' ? 'high' : 'several',
  ]
) => {
  const of = (s: string) =>
    s
      .replace('{item}', 'Trà mẫu')
      .replace('{account}', '6422 - Chi phí quản lý doanh nghiệp')
      .replace('{amount}', '50.000 đồng')
      .replace('{documents}', 'PREC-1003, PINV-1002');
  const shown = ways.every((w) => w === 'others')
    ? 'others'
    : ways.includes('unknown')
    ? 'unknown'
    : 'amounts';
  return h(RestStaysNotice, {
    rests: {
      lines: ways.map((w) => {
        const { en, vi, pl } = USED_STAYS_LINE[w];
        return { en: of(en), vi: of(vi), pl: of(pl) };
      }),
      words: USED_STAYS[shown][when],
    },
    title: t('usedStays.title'),
    folds: true,
    'data-test': 'used-stays',
  });
};
/** An invoice of a closed order, or its cancel: agent-tools/closedOrder.ts. */
const showClosed = (kind: 'back' | 'cancel', side: 'sale' | 'purchase') => {
  const words = (kind === 'back' ? WENT_BACK : NOT_AGAIN)[side];
  const of = (s: string) =>
    s
      .replace('{order}', side === 'sale' ? 'SO-1004' : 'PO-1004')
      .replace('{item}', 'Bàn gỗ')
      .replace('{units}', '6');
  const it = of(CLOSED_ORDER_LINE);
  return h(RestStaysNotice, {
    rests: {
      lines: [{ en: it, vi: it, pl: it }],
      words: { en: of(words.en), vi: of(words.vi), pl: of(words.pl) },
    },
    title: t(`closedOrder.${kind}`),
    'data-test': 'closed-order',
  });
};
const showCancelled = (ways: (keyof typeof OFF_AFTER_CANCEL_LINE)[]) => {
  const of = (s: string, i: number, date: string) =>
    s
      .replace(/\{item\}/g, `Trà mẫu ${i + 1}`)
      .replace('{made}', 'Hộp quà mẫu')
      .replace('{date}', date)
      .replace('{amount}', '250.000 đồng')
      .replace('{documents}', 'PREC-1003');
  const isKnown = ways.some((w) => w === 'high' || w === 'low');
  return h(RestStaysNotice, {
    rests: {
      lines: ways.map((w, i) => {
        const { en, vi, pl } = OFF_AFTER_CANCEL_LINE[w];
        return {
          en: of(en, i, '31 Dec 2026'),
          vi: of(vi, i, '31/12/2026'),
          pl: of(pl, i, '31.12.2026'),
        };
      }),
      words: OFF_AFTER_CANCEL[isKnown ? 'known' : 'unknown'],
    },
    title: t('offAfterCancel.title'),
    'data-test': 'off-after-cancel',
  });
};
/** Issue 488: before an earlier debit note is cancelled, and afterwards. */
const showNotes = (when: 'before' | 'after') => {
  const lines =
    when === 'after' ? NOTES_AFTER_CANCEL_LINE : NOTES_LEFT_OFF_LINE;
  const of = (s: string, later: string) =>
    s
      .replace(/\{(note|cancelled)\}/g, 'PINV-1002')
      .replace(/\{later\}/g, later)
      .replace('{receipt}', 'PREC-1001')
      .replace('{account}', '3389 - Hàng đã nhận chưa có hóa đơn')
      .replace('{amount}', '16.000 đồng');
  return h(RestStaysNotice, {
    rests: {
      lines: (['exact', 'unsure'] as const).map((way, i) => {
        const [{ en, vi, pl }, later] = [lines[way], `PINV-${1003 + i}`];
        const on = (date: string) =>
          when === 'after' ? `${later} (${date})` : later;
        return {
          en: of(en, on('5 Nov 2026')),
          vi: of(vi, on('05/11/2026')),
          pl: of(pl, on('05.11.2026')),
        };
      }),
      words: when === 'after' ? NOTES_AFTER_CANCEL : NOTES_LEFT_OFF,
      title: when === 'after' ? NOTES_AFTER_CANCEL_TITLE : NOTES_LEFT_OFF_TITLE,
    },
  });
};
const showShippedLater = (kind: 'cut' | 'fuel', count = 2) =>
  h(RestStaysNotice, {
    rests: {
      lines: Array.from({ length: count }, (_, i) =>
        shippedLaterLine({
          ...{ kind, name: `SINV-${1001 + i}`, date: '2026-12-30' },
          ...{ party: 'Khách Mẫu', through: '2026-12-31' },
          lines: [
            {
              ...{ line: 1, isPart: i === 1 },
              item: kind === 'cut' ? 'Tủ mẫu' : 'Dầu mẫu',
            },
          ],
          shipments: [{ name: `SHPM-${1001 + i}`, date: '2027-01-04' }],
        })
      ),
      words:
        kind === 'cut'
          ? cutShippedLaterWords('2026-12-31', 'Nghị định 174/2025/NĐ-CP', null)
          : fuelShippedLaterWords(
              '2026-12-31',
              {
                question: {
                  en: 'Pacioli can’t tell: is any of this petrol, diesel, kerosene, fuel oil or aviation fuel?',
                  vi: 'Pacioli không biết được: ở đây có xăng, dầu diesel, dầu hỏa, dầu mazut hoặc nhiên liệu bay không?',
                  pl: 'Pacioli tego nie wie: czy jest tu benzyna, olej napędowy, nafta, olej opałowy lub paliwo lotnicze?',
                },
                rule: {
                  en: 'Check when the buyer took ownership or got the right to use it, usually at handover. Through 31/12/2026 the usual treatment is “not declared”.',
                  vi: 'Hãy kiểm tra khi nào bên mua nhận quyền sở hữu hoặc quyền sử dụng, thường là lúc giao hàng. Đến hết ngày 31/12/2026, thông thường là “không phải kê khai, tính nộp”.',
                  pl: 'Sprawdź, kiedy nabywca uzyskał własność lub prawo do korzystania z niego, zwykle przy wydaniu. Do 31/12/2026 zwykle nie deklaruje się VAT.',
                },
              },
              false
            ),
    },
    title: t(`vatShippedLater.${kind}`),
    'data-test': `${kind === 'cut' ? 'vat-cut' : 'fuel'}-shipped-later`,
  });
const show = (items: string[]) =>
  h(RestStaysNotice, {
    rests: {
      lines: items.map((x, i) => line(x, WAYS[i % 3])),
      words: REST_STAYS.amounts,
    },
  });
const WAYS = ['low', 'high', 'either'] as const;
const TEAS = [1, 2, 3, 4, 5, 6, 7].map((n) => `Trà mẫu ${n}`);

export default defineEntry({
  id: 'rest-stays',
  title: 'The cost of goods sold can be off after goods came back',
  group: 'Document',
  source: 'RestStaysNotice.vue',
  about:
    'Issue 440. Goods went back to the supplier, and goods sold before that come back too. Beside the customer’s return, beside the cancel of a sale, and at Month end until the goods are sold again. Issues 443, 451, 467, 480, 258 and 462 use it at Month end, each with a title of its own. It gives an amount where one is known, and stops nothing.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One item',
      render: () => show(['Trà mẫu']),
    },
    {
      id: 'default-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () => show(['Trà mẫu'])),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'Seven items: five in sight, the rest one press away',
      render: () => show(TEAS),
    },
    {
      id: 'outside',
      kind: 'other',
      label: 'Issue 443, at Month end: with a title of its own',
      render: showOutside,
    },
    {
      id: 'outside-both',
      kind: 'other',
      label: 'Both at Month end, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          h('div', { class: 'space-y-4' }, [show(['Trà mẫu']), showOutside()])
        ),
    },
    {
      id: 'used-asked',
      kind: 'other',
      label: 'Beside the request to cancel a stock issue or a production',
      render: () => showUsed('asked'),
    },
    {
      id: 'used-asked-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () => showUsed('asked')),
    },
    {
      id: 'used-cancelled',
      kind: 'other',
      label:
        'The same at Month end after the cancel, one receipt at two prices',
      render: () => showUsed('cancelled'),
    },
    {
      id: 'used-cancelled-pl',
      kind: 'other',
      label: 'The same, in Polish',
      render: () =>
        as({ ...SIGNED_IN.owner, lang: 'pl' }, () => showUsed('cancelled')),
    },
    {
      id: 'used-unknown',
      kind: 'other',
      label: 'First in, first out, another use stands: no amount',
      render: () => showUsed('asked', ['unknown', 'others']),
    },
    {
      id: 'used-others-vi',
      kind: 'other',
      label: 'Only other sales or uses can be off, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          showUsed('cancelled', ['others'])
        ),
    },
    {
      id: 'sale-others',
      kind: 'other',
      label: 'The cancel of a sale: only other sales or uses can be off',
      render: () =>
        h(RestStaysNotice, {
          rests: {
            lines: [line('Trà mẫu', 'others')],
            words: REST_STAYS.others.asked,
            title: OTHERS_TITLE,
          },
          folds: true,
        }),
    },
    {
      id: 'sale-others-cancelled',
      kind: 'other',
      label: 'The same at Month end, after the cancel',
      render: () =>
        h(RestStaysNotice, {
          rests: {
            lines: [line('Trà mẫu', 'others')],
            words: REST_STAYS.others.cancelled,
            title: OTHERS_TITLE,
          },
          folds: true,
        }),
    },
    {
      id: 'sale-unknown-pl',
      kind: 'other',
      label: 'A sale without an amount, in Polish',
      render: () =>
        as({ ...SIGNED_IN.owner, lang: 'pl' }, () =>
          h(RestStaysNotice, {
            rests: {
              lines: [line('Trà mẫu', 'unknown'), line('Trà mẫu', 'others')],
              words: REST_STAYS.unknown,
            },
          })
        ),
    },
    {
      id: 'used-outside',
      kind: 'other',
      label: 'With the notice about the stock value, the same item',
      render: () =>
        h('div', { class: 'space-y-4' }, [
          showUsed('cancelled'),
          showOutside(),
        ]),
    },
    {
      id: 'made',
      kind: 'other',
      label: 'Issue 480, at Month end: a cancelled production, with steps',
      render: () => showMade('route'),
    },
    {
      id: 'made-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () => showMade('route')),
    },
    {
      id: 'made-stop-pl',
      kind: 'other',
      label: 'Two items, for the accountant, in Polish',
      render: () =>
        as({ ...SIGNED_IN.owner, lang: 'pl' }, () =>
          showMade('stop', ['Bàn gỗ mẫu', 'Ghế gỗ mẫu'])
        ),
    },
    {
      id: 'made-stop',
      kind: 'other',
      label: 'The same, in English',
      render: () => showMade('stop', ['Bàn gỗ mẫu', 'Ghế gỗ mẫu']),
    },
    {
      id: 'wrong-way',
      kind: 'other',
      label: 'Issue 451, at Month end: a return posted the wrong way round',
      render: () => showWrongWay('exact'),
    },
    {
      id: 'wrong-way-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () => showWrongWay('exact')),
    },
    {
      id: 'wrong-way-unsure',
      kind: 'other',
      label: 'Issue 451: something else is in the difference too, no amount',
      render: () => showWrongWay('unsure'),
    },
    {
      id: 'closed-back',
      kind: 'other',
      label: 'A closed order: goods that went back are on the bill',
      render: () => showClosed('back', 'purchase'),
    },
    {
      id: 'closed-cancel',
      kind: 'other',
      label: 'A closed order: the cancel of an invoice it won’t take again',
      render: () => showClosed('cancel', 'sale'),
    },
    {
      id: 'closed-cancel-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          showClosed('cancel', 'sale')
        ),
    },
    {
      id: 'after-cancel',
      kind: 'other',
      label: 'Issue 467, at the end of a year: cancelled after later sales',
      render: () => showCancelled(['high', 'low']),
    },
    ...(['vi', 'pl'] as const).map((lang) => ({
      id: `after-cancel-${lang}`,
      kind: 'other' as const,
      label: `The same, one of them without an amount, ${lang}`,
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang }, () =>
          showCancelled(['high', 'late', 'made'])
        ),
    })),
    {
      id: 'after-cancel-unknown',
      kind: 'other',
      label: 'Issue 467, without any amount',
      render: () => showCancelled(['late', 'changed', 'made', 'from', 'same']),
    },
    ...(['before', 'after'] as const).flatMap((when) => [
      {
        id: `notes-${when}`,
        kind: 'other' as const,
        label:
          when === 'before'
            ? 'Issue 488, at approval: a later debit note depends on it'
            : 'Issue 488, at Month end: an earlier debit note was cancelled',
        render: () => showNotes(when),
      },
      ...(['vi', 'pl'] as const).map((lang) => ({
        id: `notes-${when}-${lang}`,
        kind: 'other' as const,
        label: `The same, ${lang}`,
        render: () => as({ ...SIGNED_IN.vnOwner, lang }, () => showNotes(when)),
      })),
    ]),
    {
      id: 'vat-shipped-later',
      kind: 'other',
      label: 'Issue 258, at December’s Month end: 8% VAT, goods left later',
      render: () => showShippedLater('cut', 7),
    },
    ...(['vi', 'pl'] as const).map((lang) => ({
      id: `vat-shipped-later-${lang}`,
      kind: 'other' as const,
      label: `Both, 8% and fuel (issue 462), ${lang}`,
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang }, () =>
          h('div', { class: 'space-y-4' }, [
            showShippedLater('cut'),
            showShippedLater('fuel'),
          ])
        ),
    })),
    {
      id: 'long',
      kind: 'long',
      label: 'An item with a long, unbroken name',
      render: () => show([LONG_WORD]),
    },
  ],
  notApplicable: {
    focus: 'Nothing in it takes focus.',
    disabled: 'Nothing here is disabled.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'The page says its own errors.',
  },
});
