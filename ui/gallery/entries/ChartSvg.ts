import { defineComponent, h } from 'vue';
import ChartSvg from '../../src/components/ChartSvg.vue';
import type { ChartSeries } from '../../src/lib/charts';
import { compactNumber, shortMonth } from '../../src/lib/charts';
import { amt, periodText } from '../../src/lib/format';
import { session } from '../../src/lib/session';
import { as, SIGNED_IN } from '../as';
import type { SampleSession } from '../as';
import { HOME_MONTHS, US_YEAR, VN_YEAR } from '../sample/home';
import type { SampleYear } from '../sample/home';
import { defineEntry } from '../types';

/**
 * A chart as Home draws it (HomeCharts): a figure named by its caption,
 * the months of the year so far, ticks and tooltips in the session's
 * language. HomeCharts reads the server, so the gallery shows ChartSvg.
 */
const Chart = defineComponent({
  props: {
    year: { type: Object as () => SampleYear, required: true },
    which: { type: String as () => 'income' | 'net', required: true },
    longMonths: { type: Boolean, default: false },
  },
  setup(p) {
    return () => {
      const cur = p.year.currency;
      const series: ChartSeries[] =
        p.which === 'net'
          ? [
              {
                key: 'net',
                label: 'Net profit',
                kind: 'bar',
                tone: 3,
                lossTone: 'danger',
                values: p.year.net,
              },
            ]
          : [
              {
                key: 'income',
                label: 'Income',
                kind: 'bar',
                tone: 1,
                values: p.year.income,
              },
              {
                key: 'expense',
                label: 'Expenses',
                kind: 'bar',
                tone: 2,
                hatch: true,
                values: p.year.expense,
              },
            ];
      const categories = HOME_MONTHS.map((m) => ({
        short: p.longMonths ? periodText(m.label) : shortMonth(m, session.lang),
        long: periodText(m.label),
      }));
      return h('figure', { class: 'space-y-2 min-w-0' }, [
        h(
          'figcaption',
          { id: 'chart-sample-caption', class: 'font-medium' },
          p.which === 'net'
            ? `Net profit by month, 2026 (${cur})`
            : `Income and expenses by month, 2026 (${cur})`
        ),
        h(ChartSvg, {
          idBase: 'chart-sample',
          labelledby: 'chart-sample-caption',
          categories,
          series,
          tick: (n: number) => compactNumber(n, session.lang),
          format: (v: string) => `${amt(v, cur)} ${cur}`,
        }),
      ]);
    };
  },
});

const chart = (
  who: SampleSession,
  year: SampleYear,
  which: 'income' | 'net',
  longMonths = false
) => as(who, () => h(Chart, { year, which, longMonths }));

export default defineEntry({
  id: 'chart-svg',
  title: 'Chart',
  group: 'Statements',
  source: 'ChartSvg.vue',
  about:
    "Home’s charts (#26): bars and lines by month, drawn at the box’s width. Each mark has its month, series and figure as a tooltip; the chart is an image named by its caption, and the page puts its figures in a table under it. G3 S8: `lossTone: 'danger'` draws a bar below zero in the danger colour, so a month with a loss is red, below the line (Home’s net profit). HomeCharts reads the server, so the gallery shows ChartSvg with the samples’ months.",
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Income and expenses by month (VND): expenses hatched',
      render: () => chart(SIGNED_IN.vnOwner, VN_YEAR, 'income'),
    },
    {
      id: 'loss',
      kind: 'other',
      label: 'Net profit by month (VND): four months with a loss, in red',
      render: () => chart(SIGNED_IN.vnOwner, VN_YEAR, 'net'),
    },
    {
      id: 'loss-usd',
      kind: 'other',
      label: 'Net profit by month (USD): a loss in February, in red',
      render: () => chart(SIGNED_IN.owner, US_YEAR, 'net'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese, each month by its dates: labels thin out to fit',
      render: () =>
        chart({ ...SIGNED_IN.vnOwner, lang: 'vi' }, VN_YEAR, 'net', true),
    },
  ],
  notApplicable: {
    focus:
      'an image: nothing in it takes focus (its figures are in the table under it)',
    disabled: 'nothing to turn off',
    loading: 'drawn once its data is in; the page shows a Skeleton until then',
    error: 'no error of its own: the page says a load that failed',
  },
});
