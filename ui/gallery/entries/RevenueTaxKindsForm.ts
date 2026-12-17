import { h } from 'vue';
import RevenueTaxKindsForm from '../../src/components/RevenueTaxKindsForm.vue';
import type { KindsOfYear } from '../../src/lib/revenueTax';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import { KINDS_OF_YEARS } from '../sample/revenueTax';

const form = (setup: KindsOfYear) => h(RevenueTaxKindsForm, { setup });
const [NOW, LAST] = KINDS_OF_YEARS;

export default defineEntry({
  id: 'revenue-tax-kinds-form',
  title: 'Kinds of business form',
  group: 'Setup',
  source: 'RevenueTaxKindsForm.vue',
  about:
    'The owner of a micro-enterprise says which kind of business each business line is for a year, so its revenue gets that kind’s VAT and CIT rates (issue 116). Short options, with the kind in full and both rates under each select; what each kind covers is in a fold. Opened from Tax on revenue.',
  notApplicable: {
    disabled: 'Nothing is disabled: the form is shown to the owner only.',
    loading: 'Save shows the button’s own loading.',
    error:
      'A missing reason is said at the field after Save; a server refusal is the Alert above the buttons (testRevenueTax116Page).',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Last year’s lines, one with no kind, and items with no line',
      render: () => form(LAST),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'On opening, focus on the first line with no kind',
      render: () => form(LAST),
      focus: `#revenue-tax-kind-${LAST.lines.findIndex((l) => !l.kind)}`,
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long business line with an unbroken word, a large amount',
      render: () =>
        form({
          ...NOW,
          lines: [
            {
              businessLine: `Sửa chữa xe máy và bán phụ tùng ${LONG_WORD}`,
              revenueYearToDate: '987654321098.00',
              kind: null,
              lastYearKind: null,
            },
          ],
        }),
    },
    {
      id: 'last-year',
      kind: 'other',
      label: 'Nothing saved for this year: last year’s kinds, said as such',
      render: () =>
        form({
          ...NOW,
          setBy: null,
          lastYear: NOW.year - 1,
          lines: LAST.lines.map((l) => ({
            ...l,
            kind: null,
            lastYearKind: l.kind,
          })),
        }),
    },
    {
      id: 'no-lines',
      kind: 'other',
      label: 'No business line on any item yet',
      render: () => form({ ...NOW, lines: [] }),
    },
  ],
});
