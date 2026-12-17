import { h } from 'vue';
import VndRateSetup from '../../src/components/VndRateSetup.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import { draftOf } from '../vndRatesSample';
import type { RateDraft } from '../../src/lib/vndRates';

const NONE = { both: '', in: '', out: '' };
const show =
  (
    more: Partial<RateDraft>,
    o: { open?: boolean; needsSource?: boolean; lang?: 'vi' | 'pl' } = {}
  ) =>
  () => {
    const draft = draftOf(more);
    return as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      h(VndRateSetup, {
        draft,
        open: o.open ?? true,
        needsSource: o.needsSource ?? false,
      })
    );
  };

export default defineEntry({
  id: 'vnd-rate-setup',
  title: 'VND rates: which rate, and its source',
  group: 'Statements',
  source: 'VndRateSetup.vue',
  about:
    'Above the list on the VND rates page (issue 111), once for all days: one average rate, or buying for money in and selling for money out. Nothing is chosen for the owner. Each source is typed without a date; each day’s date, or words such as “average for August 2026”, is added. Done, it closes to one line.',
  notApplicable: {
    disabled: 'Nothing is ever off: the owner can always change the choice.',
    loading: 'The page saves, not this part.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nothing chosen yet',
      render: show({ sources: { ...NONE } }),
    },
    {
      id: 'two',
      kind: 'other',
      label: 'Two rates, a source for each',
      render: show({ method: 'two' }),
    },
    {
      id: 'closed',
      kind: 'other',
      label: 'Done: one line',
      render: show({ method: 'two' }, { open: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the first choice',
      focus: '[data-test=rates-method-one]',
      render: show({ sources: { ...NONE } }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Saved without a source: said at the field',
      render: show(
        { method: 'one', sources: { ...NONE } },
        { needsSource: true }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long source on the closed line',
      render: show(
        { method: 'one', sources: { ...NONE, both: `Bank ${LONG_WORD}` } },
        { open: false }
      ),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, two rates',
      render: show({ method: 'two' }, { lang: 'vi' }),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish, nothing chosen',
      render: show({ sources: { ...NONE } }, { lang: 'pl' }),
    },
  ],
});
