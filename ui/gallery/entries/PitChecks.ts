import { h } from 'vue';
import PitChecks from '../../src/components/PitChecks.vue';
import { translate } from '../../src/lib/i18n';
import type { Lang } from '../../src/lib/i18n';
import type { PitCheck } from '../../src/lib/pitReturn';
import { quarterRows } from '../../src/lib/pitYear';
import { pitYearChecks } from '../../src/lib/pitYearWords';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { PIT_YEAR_MISSING, PIT_YEAR_WHOLE } from '../sample/pitYear';
import { defineEntry } from '../types';

const words =
  (lang: Lang) => (k: string, v?: Record<string, string | number>) =>
    translate(lang, k, v);
/** August not pasted, Q3 filed 1m short, the ledger differing. */
const items = (lang: Lang = 'en') =>
  pitYearChecks(
    PIT_YEAR_MISSING,
    {
      missing: ['2026-08'],
      rows: quarterRows(PIT_YEAR_MISSING, { '2026-Q3': '11000000' }),
    },
    words(lang)
  );
const show =
  (lang?: 'vi', of: (lang: Lang) => PitCheck[] = items) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(PitChecks, { items: of(lang ?? 'en') })
    );

export default defineEntry({
  id: 'pit-checks',
  title: 'PIT returns: what to look at',
  group: 'Statements',
  source: 'PitChecks.vue',
  about:
    'At the top of the year’s and the quarter’s payroll tax return (issue 109): each thing to look at, with a link that moves to its section; when there is nothing, one quiet line.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A month with no payroll, a quarter that differs, the ledger',
      render: show(),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: show('vi'),
    },
    {
      id: 'nothing',
      kind: 'other',
      label: 'Nothing to look at',
      render: show(undefined, (lang) =>
        pitYearChecks(
          PIT_YEAR_WHOLE,
          { missing: [], rows: quarterRows(PIT_YEAR_WHOLE, {}) },
          words(lang)
        )
      ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the first link',
      focus: '[data-test=pit-return-issues] a',
      render: show(),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long entry name',
      render: show(undefined, (lang) =>
        items(lang).map((i, n) =>
          n === 2 ? { ...i, entries: [`JV-${LONG_WORD}`] } : i
        )
      ),
    },
  ],
  notApplicable: {
    disabled: 'Links only.',
    loading: 'It comes with the return.',
    error: 'It comes with the return.',
  },
});
