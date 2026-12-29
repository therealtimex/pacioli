import { h } from 'vue';
import {
  REST_STAYS,
  REST_STAYS_LINE as LINE,
  WORTH_OUTSIDE,
  WORTH_OUTSIDE_LINE,
  WRONG_WAY_LINE,
  wrongWayWords,
} from '../../../agent-tools/restStaysWords';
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
const show = (items: string[]) =>
  h(RestStaysNotice, {
    rests: {
      lines: items.map((x, i) => line(x, WAYS[i % 3])),
      words: REST_STAYS,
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
    'Issue 440, at average cost. Goods went back to the supplier, and goods sold before that come back too. Beside the customer’s return, beside the cancel of a sale, and at Month end until the goods are sold again. It gives the most that it can be, and stops nothing.',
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
