import { h } from 'vue';
import VndRateDays from '../../src/components/VndRateDays.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';
import {
  ADVANCED,
  BILL,
  daysProps,
  draftOf,
  ENTRY,
  LONG,
  MANY,
  SALE,
} from '../vndRatesSample';
import type { RateDocument, RateDraft } from '../../src/lib/vndRates';

const DOCS = [SALE, BILL, ENTRY, ADVANCED];
const IN = '2026-08-03|USD|in';
const OUT = '2026-08-03|USD|out';
const show =
  (
    more: Partial<RateDraft>,
    o: {
      docs?: RateDocument[];
      tried?: boolean;
      owner?: boolean;
      refusal?: { key: string; text: string };
      lang?: 'vi';
    } = {}
  ) =>
  () => {
    const draft = draftOf(more);
    return as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      h(VndRateDays, {
        ...daysProps(o.docs ?? DOCS, draft),
        tried: o.tried ?? false,
        owner: o.owner ?? true,
        refusal: o.refusal ?? null,
      })
    );
  };

export default defineEntry({
  id: 'vnd-rate-days',
  title: 'VND rates: the days to fill in',
  group: 'Statements',
  source: 'VndRateDays.vue',
  about:
    'On the VND rates page (issue 111): a row per day, the rate first, then its documents. With two rates a day has a field for each direction its documents take. Under a rate, the number as it was read, on a real document. Enter goes to the next rate; only the page’s button saves. 25 days, then 25 more in place.',
  notApplicable: {
    disabled: 'Before a choice there are no fields, only the documents.',
    loading: 'The page’s Save button carries the wait.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One rate: a field a day',
      render: show({ method: 'one' }),
    },
    {
      id: 'unchosen',
      kind: 'other',
      label: 'Nothing chosen yet: the days and documents alone',
      render: show({}),
    },
    {
      id: 'two',
      kind: 'other',
      label: 'Two rates, typed; a journal entry asked for its side',
      render: show({
        method: 'two',
        typed: { [IN]: '25,380', [OUT]: '25,432.5' },
      }),
    },
    {
      id: 'doubt',
      kind: 'other',
      label: 'The two rates look swapped',
      render: show(
        { method: 'two', typed: { [IN]: '25,900', [OUT]: '25,400' } },
        { tried: true }
      ),
    },
    {
      id: 'own',
      kind: 'other',
      label: 'Another source for one day',
      render: show({
        method: 'two',
        typed: { [IN]: '25,380' },
        own: { [IN]: 'Second Bank (sample), transfer buying, 2026-08-03' },
      }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus in the first rate',
      focus: 'input',
      render: show({ method: 'one' }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'A number that can be read two ways',
      render: show(
        { method: 'two', typed: { [IN]: '25.432' } },
        { tried: true }
      ),
    },
    {
      id: 'refused',
      kind: 'error',
      label: 'The save was refused for this day',
      render: show(
        { method: 'two', typed: { [IN]: '25,380' } },
        {
          refusal: {
            key: IN,
            text: 'SINV-1001 got a rate after you opened this page.',
          },
        }
      ),
    },
    {
      id: 'reader',
      kind: 'other',
      label: 'A named approver: what is missing, no fields',
      render: show({}, { owner: false }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long party name and seven documents in a day',
      render: show({ method: 'one' }, { docs: [LONG, ...MANY.slice(1)] }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese: 25.432,5',
      render: show(
        { method: 'two', typed: { [IN]: '25.380', [OUT]: '25.432,5' } },
        { lang: 'vi' }
      ),
    },
  ],
});
