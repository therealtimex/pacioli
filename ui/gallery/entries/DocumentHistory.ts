import { h } from 'vue';
import DocumentHistory from '../../src/components/DocumentHistory.vue';
import { historyOf } from '../../src/lib/settlements';
import { LONG_WORD } from '../demo';
import { INVOICE, INVOICE_HISTORY } from '../sample/document';
import { defineEntry } from '../types';

const history = (payload: Parameters<typeof historyOf>[0]) =>
  h(DocumentHistory, {
    rows: historyOf(payload) ?? [],
    schemaName: INVOICE.schemaName,
    name: INVOICE.name,
    label: `Sales invoice ${INVOICE.name}`,
    documentStatus: 'PartlyPaid',
  });

export default defineEntry({
  id: 'document-history',
  title: 'Document history',
  group: 'Document',
  source: 'DocumentHistory.vue',
  about:
    'A document’s history (#69), oldest first: drafted, each approval asked (one never used says so, and why), decided by a Human or a Delegate, posted.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Drafted, one approval not used, posted from a batch',
      render: () => history(INVOICE_HISTORY),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on an approval link',
      render: () => history(INVOICE_HISTORY),
      focus: '[data-test="doc-history-ref"]',
    },
    {
      id: 'drafted',
      kind: 'other',
      label: 'Only drafted, by no one known',
      render: () =>
        history({
          history: [{ at: null, event: 'drafted', by: null, ref: null }],
        }),
    },
    {
      id: 'drafted-person',
      kind: 'other',
      label:
        'Drafted and asked by a person on the screens: the name, no prefix',
      render: () =>
        history({
          history: [
            {
              at: '2026-06-30T01:00:00.000Z',
              event: 'drafted',
              by: 'human:Lan Nguyen',
              ref: null,
            },
          ],
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long text',
      render: () =>
        history({
          ...INVOICE_HISTORY,
          history: INVOICE_HISTORY.history.map((e) => ({
            ...e,
            by: e.by ? `${e.by} ${LONG_WORD}` : null,
          })),
        }),
    },
  ],
  notApplicable: {
    disabled: 'read only: nothing in it can be turned off',
    loading:
      'drawn only once the document view has loaded; the page shows a Skeleton until then',
    error:
      'no error of its own: a view that fails to load is said by the page, above',
  },
});
