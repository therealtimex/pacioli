import { h } from 'vue';
import type { VNodeChild } from 'vue';
import RelatedRecords from '../../src/components/RelatedRecords.vue';
import { batchRelatedRows, relatedRows } from '../../src/lib/related';
import type { LinkKey, RelatedRecord } from '../../src/lib/related';
import { LONG_WORD } from '../demo';
import { as, SIGNED_IN } from '../as';
import { VN_PARTIES } from '../sample/company';
import { defineEntry } from '../types';

const rec = (
  o: Partial<RelatedRecord> & Pick<RelatedRecord, 'how' | 'name'>
): RelatedRecord => ({
  schemaName: 'SalesInvoice',
  status: 'posted',
  date: '2026-10-14',
  party: VN_PARTIES.customer,
  total: '45754500',
  currency: 'VND',
  ...o,
});
/** A journal entry that settles one invoice, links two records, came from a bank line. */
const ENTRY: RelatedRecord[] = [
  rec({ how: 'settles', name: 'SINV-1351', line: 2, settled: '12100000' }),
  rec({
    how: 'linked',
    schemaName: 'JournalEntry',
    name: 'JV-0402',
    remark: 'Trích trước chi phí điện tháng 9',
    total: '3850000',
  }),
  rec({
    how: 'linked',
    schemaName: 'PurchaseInvoice',
    name: 'PINV-0218',
    party: VN_PARTIES.supplier,
    total: '8800000',
  }),
  rec({
    how: 'bankLine',
    schemaName: 'BankStatementLine',
    name: 'BS-2026-10-7',
    party: 'CT TU QUAN CA PHE LA ME',
    total: '-12100000',
  }),
  rec({
    how: 'linkedHere',
    schemaName: 'JournalEntry',
    name: 'JV-0431',
    remark: 'Hoàn nhập phần trích trước còn lại',
    total: '1200000',
  }),
];
type Props = InstanceType<typeof RelatedRecords>['$props'];
const card =
  (p: Props, who = SIGNED_IN.vnOwner, lang?: 'vi') =>
  (): VNodeChild =>
    as({ ...who, lang }, () => h(RelatedRecords, p));
const rows = (
  records: RelatedRecord[],
  approval?: { signed: LinkKey[] | null }
) =>
  relatedRows(records, {
    entryParty: VN_PARTIES.customer,
    companyCurrency: 'VND',
    approval: approval ?? null,
  });

export default defineEntry({
  id: 'related-records',
  title: 'Related records (issue 231)',
  group: 'Document',
  source: 'RelatedRecords.vue',
  about:
    'What a record is related to, in one card: on a journal entry (in place of Settlements) what its lines settle, what it links, the bank line it came from and the entries that link to it; on a linked record, after Payments and credits. A settled amount is a bare figure; any other figure is the record’s total, said as one. A badge only when a record isn’t posted. Two lines per row below 640 px.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A journal entry: settles, links, bank line, linked here',
      render: card({ rows: rows(ENTRY) }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the first record',
      focus: '[data-test=related-record]',
      render: card({ rows: rows(ENTRY) }),
    },
    {
      id: 'approval',
      kind: 'other',
      label:
        'On an approval: the signed rows marked, the bank line and the incoming link not part of it',
      render: card({
        rows: rows(ENTRY, {
          signed: [
            { schemaName: 'JournalEntry', name: 'JV-0402' },
            { schemaName: 'PurchaseInvoice', name: 'PINV-0218' },
          ],
        }),
        approval: true,
      }),
    },
    {
      id: 'stale',
      kind: 'other',
      label:
        'A stale request: a link added and one removed since it was signed',
      render: card({
        rows: rows(ENTRY.slice(0, 2), {
          signed: [
            { schemaName: 'JournalEntry', name: 'JV-0402' },
            { schemaName: 'Payment', name: 'PAY-0190' },
          ],
        }).concat(
          rows([rec({ how: 'linked', name: 'SINV-1362', total: '5500000' })], {
            signed: [],
          })
        ),
        approval: true,
      }),
    },
    {
      id: 'invoice',
      kind: 'other',
      label:
        'On an invoice: the entries that link it (a draft badged, a cancelled one last)',
      render: card({
        rows: rows([
          rec({
            how: 'linkedHere',
            schemaName: 'JournalEntry',
            name: 'JV-0440',
            status: 'cancelled',
            remark: 'Điều chỉnh chiết khấu (đã hủy)',
          }),
          rec({
            how: 'linkedHere',
            schemaName: 'JournalEntry',
            name: 'JV-0431',
            status: 'draft',
            remark: 'Hoàn nhập phần trích trước còn lại',
          }),
        ]),
      }),
    },
    {
      id: 'hint',
      kind: 'other',
      label: 'An agent’s draft related to nothing: the hint names who links',
      render: card({
        rows: [],
        hint: 'Nothing is linked: no record says what this entry adjusts. books-agent drafted it and links its records.',
      }),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch item, compact: what it settles and what it signed',
      render: card({
        rows: batchRelatedRows(
          [
            {
              invoice: { schemaName: 'SalesInvoice', name: 'SINV-1351' },
              party: VN_PARTIES.customer,
              amount: '12100000',
            },
          ],
          {
            schemaName: 'JournalEntry',
            links: [{ linkedType: 'JournalEntry', linkedName: 'JV-0402' }],
          },
          VN_PARTIES.customer,
          'VND'
        ),
        compact: true,
        boxed: false,
      }),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'A viewer: the records as text',
      render: card({ rows: rows(ENTRY), reader: true }, SIGNED_IN.viewer),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'A long party and remark with one word longer than the line, a large total: it wraps',
      render: card({
        rows: rows([
          rec({
            how: 'linked',
            name: 'SINV-1399',
            party: `Công ty Cổ phần Thương mại Dịch vụ Kỹ thuật Nông trại Đồi Thông Xanh (sample) ${LONG_WORD}`,
            total: '123456789012',
          }),
          rec({
            how: 'linked',
            schemaName: 'JournalEntry',
            name: 'JV-0402',
            remark: `Trích trước chi phí điện, nước và internet của văn phòng ${LONG_WORD}`,
          }),
        ]),
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: card({ rows: rows(ENTRY) }, SIGNED_IN.vnOwner, 'vi'),
    },
  ],
  notApplicable: {
    disabled: 'Read only: links, and nothing to press.',
    loading: 'Drawn with its page, from the document view: never on its own.',
    error: 'The page reads it with the document: its error is the page’s.',
  },
});
