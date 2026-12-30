import { h } from 'vue';
import ChangedSince from '../../src/components/ChangedSince.vue';
import type { RejectedBeforeView } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

type Changed = RejectedBeforeView['last'][number]['changed'];
const line = (rate: string, item = 'Demo Beans') => ({
  item,
  account: '511 - Doanh thu bán hàng và cung cấp dịch vụ',
  quantity: '10',
  rate,
  tax: 'VAT-8',
});
const ofBatch = (batch: string) => ({
  item: 'Demo Beans',
  batch,
  quantity: '10',
});
const posts = (account: string, debit: string, credit: string) => ({
  account,
  party: null,
  debit,
  credit,
});
const all: Changed = {
  date: { was: '2026-12-01', now: '2026-12-10' },
  party: { was: null, now: 'Demo Customer' },
  items: { was: [line('90000')], now: [line('95000')] },
  posting: {
    was: [posts('131', '900000', '0'), posts('511', '0', '900000')],
    now: [posts('131', '950000', '0'), posts('511', '0', '950000')],
  },
};
const shown = (changed: Changed, lang: 'en' | 'vi' | 'pl' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(ChangedSince, { changed }));

export default defineEntry({
  id: 'changed-since',
  title: 'What changed since a rejection',
  group: 'Document',
  source: 'ChangedSince.vue',
  about:
    'Issue 383. In the lists of earlier rejections: a sentence, then for each kind of change (date, customer or supplier, lines, amounts on accounts) what it was and what it is now, each under its own label. Compared by the server from what was stored at the rejection. Display only.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Everything changed',
      render: () => shown(all),
    },
    {
      id: 'same',
      kind: 'other',
      label: 'Nothing that counts changed',
      render: () => shown({}),
    },
    {
      id: 'invoice-date',
      kind: 'other',
      label: 'Only the date printed on the invoice',
      render: () =>
        shown({ invoiceDate: { was: '2027-01-04', now: '2026-12-28' } }),
    },
    {
      id: 'invoice-date-new',
      kind: 'other',
      label: 'The rejected request showed no date on the invoice',
      render: () => shown({ invoiceDate: { was: null, now: '2026-12-28' } }),
    },
    {
      id: 'exemption',
      kind: 'other',
      label: 'The customer came to count as tax-exempt',
      render: () =>
        shown({ exemption: { was: null, now: { certificate: 'EX-1' } } }),
    },
    {
      id: 'batches',
      kind: 'other',
      label: 'Only which batch of the goods a line is for',
      render: () =>
        shown({
          batches: { was: [ofBatch('L1')], now: [ofBatch('L2')] },
        }),
    },
    {
      id: 'batches-new',
      kind: 'other',
      label: 'The rejected request named no batch of the goods',
      render: () =>
        shown({
          batches: { was: [], now: [ofBatch('L2')], notNamed: true },
        }),
    },
    {
      id: 'made-from',
      kind: 'other',
      label: 'Another goods document, another profit remittance',
      render: () =>
        shown({
          madeFrom: { was: 'PREC-1001', now: 'PREC-1002' },
          remittance: {
            was: { year: '2024', noticeDate: null },
            now: { year: '2025', noticeDate: '2026-11-02' },
          },
        }),
    },
    {
      id: 'unknown',
      kind: 'other',
      label: 'It can’t be told',
      render: () => shown(null),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => shown(all, 'vi'),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: () => shown(all, 'pl'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long word (wraps at 390)',
      render: () =>
        shown({ items: { was: [line('1', LONG_WORD)], now: [line('2')] } }),
    },
  ],
  notApplicable: {
    focus: 'Nothing here takes focus.',
    disabled: 'Nothing here can be switched off.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
