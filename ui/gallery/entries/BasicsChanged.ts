import { h } from 'vue';
import BasicsChanged from '../../src/components/BasicsChanged.vue';
import type { BooksCheckPage } from '../../src/lib/booksCheck';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

type One = BooksCheckPage['documents'][number];
const one = (
  basic: NonNullable<One['basic']>,
  schemaName: string,
  name: string | null,
  values: One['values'],
  more: Partial<One> = {}
): One => ({
  basic,
  schemaName,
  name,
  date: '',
  first: '',
  what: ['changed'],
  rows: ['document'],
  since: '2026-03-10T08:05:00.000Z',
  without: '2026-03-09T08:12:00.000Z',
  closed: false,
  outOfBalance: null,
  approval: null,
  batch: null,
  columns: [],
  values,
  ...more,
});
const changed = (
  table: string,
  was: Record<string, string | number>,
  is: Record<string, string | number>,
  notKept?: string[]
) => ({
  ...{ table, what: 'changed' as const, was, is },
  ...(notKept ? { notKept } : {}),
});

/** Issue 361, made up: one of each that a person would look for first. */
export const BASICS: One[] = [
  one('account', 'Account', '1112 - Sample bank', [
    changed('Account', { accountType: 'Bank' }, { accountType: 'Cash' }),
  ]),
  one('tax', 'Tax', 'VAT 10% (sample)', [
    changed('TaxDetail', { rate: 10 }, { rate: 8 }),
  ]),
  one('party', 'Party', 'Sample Supplier', [
    changed(
      'Party',
      {},
      { taxId: '0100000002', phone: '000 000 000' },
      ['taxId', 'email']
    ),
  ]),
  one('setting', 'AccountingSettings', 'fiscalYearStart', [
    changed(
      'SingleValue',
      { value: '2026-01-01T00:00:00.000Z' },
      { value: '2026-02-01T00:00:00.000Z' }
    ),
  ]),
];
const REST: One[] = [
  one(
    'account',
    'Account',
    '6422 - Sample costs',
    [
      {
        table: 'Account',
        what: 'missing',
        was: { rootType: 'Expense', parentAccount: '642 - Sample group' },
        is: null,
      },
    ],
    { what: ['missing'] }
  ),
  one('tax', 'Tax', 'VAT 8% (sample)', [
    { table: 'TaxDetail', what: 'missing', was: { rate: 8 }, is: null },
  ]),
  one('address', 'Address', 'Sample Supplier address', [
    changed(
      'Address',
      {},
      { addressLine1: 'Sample street 1, account 000-SAMPLE' },
      ['addressLine1']
    ),
  ]),
  one(
    'party',
    'Party',
    'Sample Customer',
    [
      {
        ...{ table: 'Party', what: 'missing', is: null },
        ...{ was: { role: 'Customer' }, notKept: ['taxId', 'phone'] },
      },
    ],
    { what: ['missing'], customerOnly: true }
  ),
  // Deleted in Pacioli since it was found.
  one('party', 'Party', null, undefined, { what: ['backAgain'] }),
  one('item', 'Item', 'Sample item', [
    { table: 'Item', what: 'changed', was: null, is: {} },
  ]),
  one('bankLine', 'BankStatement', 'BS-0001', [
    changed(
      'BankStatementLine',
      { amount: '-1500000.00000000000' },
      { amount: '-15000000.00000000000' }
    ),
  ]),
  one(
    'decision',
    'TaxFilingChoice',
    '0001',
    [changed('TaxFilingChoice', { actionId: 'a' }, { actionId: 'b' })],
    { date: '2026-01-01', first: '2026-01-01' }
  ),
];
const shows = (documents: One[], lang?: 'vi' | 'pl') =>
  as({ ...SIGNED_IN.owner, lang }, () => h(BasicsChanged, { documents }));

export default defineEntry({
  id: 'basics-changed',
  title: 'Accounts, tax rates, customers and settings changed outside Pacioli',
  group: 'Setup',
  source: 'BasicsChanged.vue',
  about:
    'Issue 361. On the owner’s page, before the documents: what was there and what is there now, what it can have moved, and what to do, once for each kind.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'An account, a tax rate, a supplier and a setting',
      render: () => shows(BASICS),
    },
    {
      id: 'rest',
      kind: 'other',
      label:
        'One that is gone, a line that is gone, an address, and what isn’t known',
      render: () => shows(REST),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'All of them, in Vietnamese',
      render: () => shows([...BASICS, ...REST], 'vi'),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'The first four, in Polish',
      render: () => shows(BASICS, 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Nothing in it takes focus.',
    disabled: 'It only shows.',
    loading: 'It is drawn with its findings.',
    error: 'It reads nothing itself.',
  },
});
