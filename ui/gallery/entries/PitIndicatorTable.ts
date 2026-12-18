import { h } from 'vue';
import PitIndicatorTable from '../../src/components/PitIndicatorTable.vue';
import { translate } from '../../src/lib/i18n';
import type { Lang } from '../../src/lib/i18n';
import type { PitIndicator } from '../../src/lib/pitReturn';
import { pitYearLine } from '../../src/lib/pitYearWords';
import { as, SIGNED_IN } from '../as';
import { LONG } from '../demo';
import { PIT_RETURN_Q3 } from '../sample/pitReturn';
import { PIT_YEAR_WHOLE } from '../sample/pitYear';
import { defineEntry } from '../types';

const year =
  (lang?: 'vi', indicators = PIT_YEAR_WHOLE.indicators) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(PitIndicatorTable, {
        indicators,
        currency: 'VND',
        title: PIT_YEAR_WHOLE.form,
        words: (i: PitIndicator) =>
          pitYearLine(i.id, lang ?? 'en', (k, v) =>
            translate((lang ?? 'en') as Lang, k, v)
          ),
      })
    );

export default defineEntry({
  id: 'pit-indicator-table',
  title: 'PIT returns: the form’s indicators',
  group: 'Statements',
  source: 'PitIndicatorTable.vue',
  about:
    'The indicators of 05/QTT-TNCN or 05/KK-TNCN (issue 109): the printed Vietnamese label, the reader’s words under it, the sum it is, a badge for a secondary source, people as a count and money in the return’s currency. Stacked at 560 and below.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The year’s form',
      render: year(),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese: the printed labels only',
      render: year('vi'),
    },
    {
      id: 'quarter',
      kind: 'other',
      label: 'The quarter’s form',
      render: () =>
        as(SIGNED_IN.vnOwner, () =>
          h(PitIndicatorTable, {
            indicators: PIT_RETURN_Q3.indicators,
            currency: 'VND',
            title: PIT_RETURN_Q3.form,
            words: (i: PitIndicator) =>
              translate('en', `pitReturn.line.${i.id}`),
          })
        ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long label',
      render: year(
        undefined,
        PIT_YEAR_WHOLE.indicators.map((i, n) =>
          n === 0 ? { ...i, label: `${i.label} ${LONG}` } : i
        )
      ),
    },
  ],
  notApplicable: {
    focus: 'Nothing in it takes focus.',
    disabled: 'Read only.',
    loading: 'It comes with the return.',
    error: 'It comes with the return.',
  },
});
