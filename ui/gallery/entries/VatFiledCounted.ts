import { h } from 'vue';
import VatFiledCounted from '../../src/components/VatFiledCounted.vue';
import { as, SIGNED_IN, steps } from '../as';
import { FILED_FOR, FILED_SAID } from '../sample/vatFiled';
import { defineEntry } from '../types';

const view =
  (o: { owner?: boolean; lang?: 'vi'; said?: boolean } = {}) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      steps([], () =>
        h(VatFiledCounted, {
          line: '38',
          parts: o.said
            ? FILED_SAID.countedFor![0].parts
            : FILED_FOR.now!.unasked![0].parts,
          items: FILED_FOR.now!.canBe!,
          owner: o.owner ?? true,
        })
      )
    );

export default defineEntry({
  id: 'vat-filed-counted',
  title: 'VAT return: what a filed [37] or [38] counts for',
  group: 'Statements',
  source: 'VatFiledCounted.vue',
  about:
    'Vietnam (issue 403): a figure that is exactly what Pacioli named counts without a question. By chance it can have been for something else, so what it counts for stands beside it, with a way to change it.',
  notApplicable: {
    loading: 'It reads nothing; the record around it does.',
    error: 'It sends nothing; its button opens the list.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Exactly what was named',
      render: view(),
    },
    {
      id: 'said',
      kind: 'other',
      label: 'As the owner said, with something else',
      render: view({ said: true }),
    },
    {
      id: 'reader',
      kind: 'disabled',
      label: 'Somebody who can’t change it',
      render: view({ owner: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus',
      focus: '[data-test=vat-filed-counted-change]',
      render: view(),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: view({ lang: 'vi', said: true }),
    },
  ],
});
