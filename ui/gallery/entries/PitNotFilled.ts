import { h } from 'vue';
import PitNotFilled from '../../src/components/PitNotFilled.vue';
import { translate } from '../../src/lib/i18n';
import { pitYearWhy } from '../../src/lib/pitYearWords';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { PIT_YEAR_WHOLE } from '../sample/pitYear';
import { defineEntry } from '../types';

const t = (k: string, v?: Record<string, string | number>) =>
  translate('en', k, v);
const show =
  (
    items: { ids: string[]; why: string }[],
    of: 'form' | 'annex' = 'form',
    title = t('vatReturn.notFilledTitle')
  ) =>
  () =>
    as(SIGNED_IN.vnOwner, () =>
      h(PitNotFilled, {
        title,
        items,
        words: (n: { ids: string[]; why: string }) => pitYearWhy(n, t, of),
      })
    );

export default defineEntry({
  id: 'pit-not-filled',
  title: 'PIT returns: what the books don’t tell',
  group: 'Statements',
  source: 'PitNotFilled.vue',
  about:
    'Under the form and the annex (issue 109): the indicators left empty, by their numbers, and why: the payroll doesn’t carry them, or the accountant fills them.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The form’s',
      render: show(PIT_YEAR_WHOLE.notFilled),
    },
    {
      id: 'annex',
      kind: 'other',
      label: 'The annex’s',
      render: show(
        PIT_YEAR_WHOLE.annex.notFilled,
        'annex',
        t('pitYear.annexNotFilledTitle')
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long reason',
      render: show([{ ids: ['20'], why: LONG_WORD }]),
    },
  ],
  notApplicable: {
    focus: 'Nothing in it takes focus.',
    disabled: 'Read only.',
    loading: 'It comes with the return.',
    error: 'It comes with the return.',
  },
});
