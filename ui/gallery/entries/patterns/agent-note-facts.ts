import { h } from 'vue';
import DocumentLine from '../../../src/components/DocumentLine.vue';
import Card from '../../../src/components/ui/Card.vue';
import type { DocumentSummaryLine } from '../../../src/lib/view';
import { as, SIGNED_IN } from '../../as';
import { defineEntry } from '../../types';
import { LONG_SENTENCE } from '../../demo';

const JE: DocumentSummaryLine = {
  date: '2026-11-30',
  what: 'Rent expense',
  total: '2400.00',
  currency: null,
  tag: null,
  cancel: false,
  needsReason: true,
};

const line = (reason: string | null, full = false) =>
  h(
    'div',
    {
      class:
        'flex flex-wrap items-baseline gap-x-2 rounded-md border border-border p-3',
    },
    [h(DocumentLine, { line: JE, reason, full })]
  );

/** The facts as a batch's summary lays them out: label: value, two columns from 640 px. */
const facts = () =>
  h(Card, { class: 'p-4 sm:p-6 space-y-2' }, () => [
    h('dl', { class: 'grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1' }, [
      h('div', { class: 'flex gap-2' }, [
        h('dt', { class: 'text-text-muted' }, 'Documents:'),
        h('dd', null, '3 documents (journal entries) · 0 of 3 posted'),
      ]),
      h('div', { class: 'flex gap-2' }, [
        h('dt', { class: 'text-text-muted' }, 'Dates:'),
        h('dd', null, '2026-11-01 – 2026-11-30'),
      ]),
    ]),
    h('div', { class: 'space-y-2' }, [line('November rent, per the lease')]),
  ]);

export default defineEntry({
  id: 'pattern-agent-note-facts',
  title: 'The agent’s note and the facts',
  group: 'Patterns',
  source: 'components/DocumentLine.vue',
  about:
    'The facts come from the signed content and are never cut; the agent’s words go beside them, never in their place: italic, in the agent’s colour, with a rule on the left, cut to two lines until the document is opened.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A batch’s facts grid, and a line with the agent’s note',
      render: () => as(SIGNED_IN.owner, facts),
    },
    {
      id: 'no-note',
      kind: 'other',
      label: 'No note: the facts alone',
      render: () => as(SIGNED_IN.owner, () => line(null)),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long note: two lines until opened',
      render: () =>
        as(SIGNED_IN.owner, () =>
          h('div', { class: 'space-y-2' }, [
            line(LONG_SENTENCE),
            line(LONG_SENTENCE, true),
          ])
        ),
    },
  ],
  notApplicable: {
    focus: 'read, not focused (the line’s Show content is the page’s)',
    disabled: 'read, not used',
    loading:
      'the note comes after the facts; until then, the facts alone (no note)',
    error: 'a note that can’t be read isn’t shown: the facts alone (no note)',
  },
});
