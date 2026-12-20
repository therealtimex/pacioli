import { h } from 'vue';
import ControlFindingsNote from '../../src/components/ControlFindingsNote.vue';
import type {
  ControlFinding,
  DismissedControlFinding,
} from '../../src/lib/view';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const reason = { en: '', vi: '' };
const exact: ControlFinding = {
  rule: 'DUPLICATE_BILL',
  strength: 'exact',
  fingerprint: 'g1',
  others: ['PINV-1001'],
  matchedBy: ['billNumber'],
  reason,
};
const likely: ControlFinding = {
  rule: 'DUPLICATE_BILL',
  strength: 'likely',
  fingerprint: 'g2',
  others: ['PINV-1004'],
  reason,
};
const payment: ControlFinding = {
  rule: 'DUPLICATE_PAYMENT',
  fingerprint: 'g3',
  others: ['PAY-1007'],
  reason,
};
// Issue 237 round 3: the other kinds, a dismissed finding, the page's link.
const unsupported: ControlFinding = {
  rule: 'UNSUPPORTED_MANUAL_JE',
  fingerprint: 'g4',
  markers: ['ROUND_AMOUNT', 'SELF_APPROVED', 'PERIOD_END', 'UNUSUAL_PAIR'],
  others: [],
  reason,
};
const pair: ControlFinding = {
  rule: 'UNUSUAL_PAIR',
  fingerprint: 'g5',
  others: [],
  reason,
};
const price: ControlFinding = {
  rule: 'PRICE_CREEP',
  fingerprint: 'g6',
  others: [],
  reason,
};
const dismissed: DismissedControlFinding = {
  ...exact,
  fingerprint: 'g7',
  dismissal: {
    answer: 'g7-0001',
    category: 'notDuplicate',
    note: 'Two deliveries, two bills: checked with the supplier',
    by: 'Lan Owner',
    at: '2026-04-03T09:12:00.000Z',
  },
};
const link = {
  to: {
    name: 'control-findings',
    query: { from: '2026-03-01', to: '2026-03-31' },
  },
  month: 'March 2026',
};
const note = (findings: ControlFinding[], inBatch = false) =>
  h(ControlFindingsNote, { findings, inBatch });
const UNAVAILABLE = 'control findings unavailable: VALIDATION_ERROR';

export default defineEntry({
  id: 'control-findings-note',
  title: 'Possible duplicate',
  group: 'Document',
  source: 'ControlFindingsNote.vue',
  about:
    'Issue 237: beside a purchase invoice or a payment under review (on its approval, or on its line in a batch), the open control findings that name it: the same bill entered twice (exact: the same e-invoice, Peppol document or supplier’s bill number; likely: the same supplier and total, close dates) or a supplier paid twice. A warning only: approving stays the person’s call and none of it is signed. Round 3: a manual entry with nothing attached (its markers in words), accounts used together for the first time and a price rise, each a quiet note of its own; a dismissed finding as a quiet line; and the link to the month’s findings page.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The same bill number',
      render: () => note([exact]),
    },
    {
      id: 'likely',
      kind: 'other',
      label: 'Same supplier and total',
      render: () => note([likely]),
    },
    {
      id: 'payment',
      kind: 'other',
      label: 'A payment made twice',
      render: () => note([payment]),
    },
    {
      id: 'several',
      kind: 'other',
      label: 'Two findings, by two keys',
      render: () =>
        note([{ ...exact, matchedBy: ['einvoice', 'peppol'] }, likely]),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'In a batch (Reject sends it all back)',
      render: () => note([likely], true),
    },
    {
      id: 'unavailable',
      kind: 'other',
      label: 'The check didn’t run',
      render: () =>
        h(ControlFindingsNote, {
          unavailable: UNAVAILABLE,
          statement: { party: 'Oak Flour Company', date: '2026-03-20' },
        }),
    },
    {
      id: 'suppliers',
      kind: 'other',
      label: 'Two supplier records, one tax ID',
      render: () =>
        note([{ ...exact, suppliers: ['Oak Flour Co', 'Oak Flour Company'] }]),
    },
    {
      id: 'unsupported',
      kind: 'other',
      label: 'A manual entry with nothing attached',
      render: () =>
        h(ControlFindingsNote, { others: [unsupported], findingsLink: link }),
    },
    {
      id: 'pair-price',
      kind: 'other',
      label: 'New account pair; a price rise',
      render: () =>
        h(ControlFindingsNote, { others: [pair, price], findingsLink: link }),
    },
    {
      id: 'dismissed',
      kind: 'other',
      label: 'Dismissed, as a quiet line',
      render: () =>
        h(ControlFindingsNote, { dismissed: [dismissed], findingsLink: link }),
    },
    {
      id: 'with-link',
      kind: 'other',
      label: 'A duplicate, with the month’s link',
      render: () =>
        h(ControlFindingsNote, { findings: [exact], findingsLink: link }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long names (wraps at 390)',
      render: () => note([{ ...likely, others: [LONG_WORD, 'PINV-1009'] }]),
    },
  ],
  notApplicable: {
    focus: 'Lines of text: nothing in it takes focus.',
    disabled: 'Nothing to act on.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
