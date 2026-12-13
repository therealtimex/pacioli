import { h } from 'vue';
import { LONG_WORD } from '../demo';
import type { VNodeChild } from 'vue';
import SettlesList from '../../src/components/SettlesList.vue';
import type { Settlement } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { VN_PARTIES } from '../sample/company';
import { defineEntry } from '../types';

const settle = (
  name: string,
  amount: string,
  party: string | null = VN_PARTIES.customer
): Settlement => ({
  schemaName: 'JournalEntry',
  name: 'JV-0415',
  invoice: { schemaName: 'SalesInvoice', name },
  party,
  amount,
});
const TWO = [settle('SINV-1351', '45754500'), settle('SINV-1362', '12100000')];
type Props = InstanceType<typeof SettlesList>['$props'];
const list = (p: Props, lang?: 'vi') => (): VNodeChild =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(SettlesList, p));

export default defineEntry({
  id: 'settles-list',
  title: 'Batch: what a journal entry settles',
  group: 'Document',
  source: 'SettlesList.vue',
  about:
    'What a journal entry settles: each invoice linked to its page, and the amount. The entry’s own party isn’t repeated on every row: a row names its party only when it differs, and when the entry’s line shows a remark instead, the list names the party once, first.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two invoices of the party the line already shows',
      render: list({ settles: TWO, entryParty: VN_PARTIES.customer }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the first invoice',
      focus: '[data-test=settles-invoice]',
      render: list({ settles: TWO, entryParty: VN_PARTIES.customer }),
    },
    {
      id: 'party-once',
      kind: 'other',
      label: 'The line shows a remark: the party said once, first',
      render: list({
        settles: TWO,
        entryParty: VN_PARTIES.customer,
        partyShown: false,
      }),
    },
    {
      id: 'parties',
      kind: 'other',
      label: 'Invoices of another party: each row names it',
      render: list({
        settles: [
          TWO[0],
          settle('SINV-1370', '8800000', 'Tiệm Bánh Mì Cô Ba (sample)'),
        ],
        entryParty: VN_PARTIES.customer,
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'A long party name with one word longer than the line, a large amount: it wraps',
      render: list({
        settles: [
          settle(
            'SINV-1351',
            '123456789012',
            `Công ty Cổ phần Thương mại Dịch vụ Kỹ thuật Nông trại Đồi Thông Xanh (sample) ${LONG_WORD}`
          ),
        ],
        entryParty: VN_PARTIES.customer,
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: list(
        { settles: TWO, entryParty: VN_PARTIES.customer, partyShown: false },
        'vi'
      ),
    },
  ],
  notApplicable: {
    disabled: 'Links only.',
    loading: 'Shown with its batch, never on its own.',
    error: 'What was signed: nothing to fail.',
  },
});
