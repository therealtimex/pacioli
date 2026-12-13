import { h } from 'vue';
import { LONG_WORD } from '../demo';
import type { VNodeChild } from 'vue';
import BankAccounts from '../../src/components/BankAccounts.vue';
import type { BankAccountView } from '../../src/lib/views';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const account = (o: Partial<BankAccountView> = {}): BankAccountView => ({
  account: '1121 · Bank account (sample)',
  currency: 'VND',
  foreign: false,
  ledgerBalance: '597336000',
  baseLedgerBalance: '597336000',
  latestStatement: {
    name: 'BST-2026-11',
    date: '2026-11-28',
    closingBalance: '597336000',
    ledgerBalance: '597336000',
    difference: '0',
    reconciled: true,
  },
  unreconciledLines: 0,
  ...o,
});
const MATCHES = account();
const DIFFERS = account({
  account: '1122 · Second bank account (sample)',
  ledgerBalance: '84120000',
  baseLedgerBalance: '84120000',
  latestStatement: {
    name: 'BST2-2026-11',
    date: '2026-11-30',
    closingBalance: '86320000',
    ledgerBalance: '84120000',
    difference: '2200000',
    reconciled: false,
  },
  unreconciledLines: 3,
});
const USD = account({
  account: '1122 · USD account (sample)',
  currency: 'USD',
  foreign: true,
  ledgerBalance: '12480.50',
  baseLedgerBalance: '317129505',
  latestStatement: {
    name: 'BST-USD-2026-11',
    date: '2026-11-30',
    closingBalance: '12480.50',
    ledgerBalance: '12480.50',
    difference: '0',
    reconciled: true,
  },
});
const NONE = account({
  account: '1111 · Cash',
  ledgerBalance: '15200000',
  baseLedgerBalance: '15200000',
  latestStatement: null,
});
const NO_BALANCES = account({
  account: '1123 · Savings account (sample)',
  latestStatement: {
    name: 'BST3-2026-11',
    date: '2026-11-30',
    closingBalance: null,
    ledgerBalance: '200000000',
    difference: null,
    reconciled: null,
  },
});
const list =
  (accounts: BankAccountView[], selected?: string, lang?: 'vi') =>
  (): VNodeChild =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(BankAccounts, { accounts, selected })
    );

export default defineEntry({
  id: 'bank-accounts',
  title: 'Bank accounts',
  group: 'Statements',
  source: 'BankAccounts.vue',
  about:
    'Each bank account: its ledger balance, the latest statement’s closing balance beside the books on that date, and the difference as stated, after the reconciling items. A table from 768 px of window; cards below, so the warning is never scrolled out of view. Each account opens its bank page.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two accounts: one matches, one differs with three lines to match',
      render: list([MATCHES, DIFFERS]),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The statement and the books differ: said in red',
      render: list([DIFFERS], DIFFERS.account),
    },
    {
      id: 'kinds',
      kind: 'other',
      label:
        'A USD account (both currencies), no statement yet, a statement without balances',
      render: list([USD, NONE, NO_BALANCES]),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'A long account name with one word longer than the line, large balances: it wraps',
      render: list([
        account({
          account: `1121 · Tiền gửi ngân hàng: tài khoản thanh toán VND (sample) ${LONG_WORD}`,
          ledgerBalance: '123456789012345',
        }),
      ]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: list([MATCHES, DIFFERS, NONE], undefined, 'vi'),
    },
  ],
  notApplicable: {
    focus:
      'Each account is a link-style button with the shared focus ring; the table (768 px of window and up) and the cards (below) each hold one, and a state’s one selector can’t name the one on screen at every width.',
    disabled: 'Each account always opens its page.',
    loading: 'The page holds its place while the accounts load.',
  },
});
