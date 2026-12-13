import { h } from 'vue';
import type { VNodeChild } from 'vue';
import DocumentLine from '../../src/components/DocumentLine.vue';
import type { DocumentSummaryLine } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { VN_PARTIES } from '../sample/company';
import { defineEntry } from '../types';

const line = (o: Partial<DocumentSummaryLine> = {}): DocumentSummaryLine => ({
  date: '2026-12-11',
  what: VN_PARTIES.supplier,
  total: '35790000',
  currency: null,
  tag: null,
  cancel: false,
  needsReason: false,
  ...o,
});
/** A batch's row, as the batch page lays it out: number, type, then the line. */
const row =
  (
    l: DocumentSummaryLine,
    o: { reason?: string; full?: boolean; type?: string; name?: string } = {},
    lang?: 'vi'
  ) =>
  (): VNodeChild =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h('div', { class: 'flex flex-wrap items-center gap-x-3 gap-y-1' }, [
        h('span', { class: 'num w-8 text-text-muted' }, '1'),
        h('span', { class: 'font-medium' }, [
          `${o.type ?? 'Payment made'} `,
          h('span', { class: 'id whitespace-nowrap' }, o.name ?? 'PAY-1412'),
        ]),
        h(DocumentLine, { line: l, reason: o.reason, full: o.full }),
      ])
    );
const JOURNAL = line({
  what: '642 · Business management expenses',
  total: '4250000',
  needsReason: true,
});
const REASON =
  'December rent for the Quận 1 shop, paid by bank transfer on 2026-12-01; the landlord’s invoice is attached as the source file and the VAT is not deductible.';

export default defineEntry({
  id: 'document-line',
  title: 'Batch: one document’s line',
  group: 'Document',
  source: 'DocumentLine.vue',
  about:
    'One document’s line in a batch: date, party (a journal entry’s remark or first account), and its total, from what was signed. A journal entry without a remark adds the agent’s reason under it, in the agent’s style, cut to two lines until the document is opened; the facts are never cut.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A payment: date, party, total',
      render: row(line()),
    },
    {
      id: 'foreign',
      kind: 'other',
      label: 'An invoice in another currency: named after the total',
      render: row(
        line({
          what: 'Highland Green Beans Co. (sample)',
          total: '1408.50',
          currency: 'USD',
        }),
        { type: 'Purchase invoice', name: 'PINV-1203' }
      ),
    },
    {
      id: 'agent',
      kind: 'other',
      label:
        'A journal entry without a remark: the agent’s reason, two lines until opened',
      render: row(JOURNAL, {
        reason: REASON,
        type: 'Journal entry',
        name: 'JV-0412',
      }),
    },
    {
      id: 'agent-open',
      kind: 'other',
      label: 'The same, opened: the reason in full',
      render: row(JOURNAL, {
        reason: REASON,
        full: true,
        type: 'Journal entry',
        name: 'JV-0412',
      }),
    },
    {
      id: 'cancel',
      kind: 'other',
      label: 'A cancellation: said after the party',
      render: row(line({ tag: 'summary.cancel', cancel: true }), {
        type: 'Purchase invoice',
        name: 'PINV-1180',
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long party name with one unbroken word, a large total',
      render: row(line({ what: LONG_WORD, total: '123456789012' })),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese: the journal entry and its reason',
      alone: true,
      render: row(
        JOURNAL,
        { reason: REASON, type: 'Bút toán', name: 'JV-0412' },
        'vi'
      ),
    },
  ],
  notApplicable: {
    focus: 'Words only: the batch row’s link and Show are the page’s.',
    disabled: 'Words only: nothing to act on.',
    loading: 'Shown with its batch, never on its own.',
    error: 'What was signed: the batch flags a line that doesn’t balance.',
  },
});
