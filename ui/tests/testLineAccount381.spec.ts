import test from 'tape';
import {
  invoiceBody,
  newInvoiceForm,
  serverIssues,
} from '../src/lib/draftForm';
import { translate } from '../src/lib/i18n';
import {
  fixedAssetChoices,
  fixedAssetHints,
  fixedAssetTax,
} from '../src/lib/lineAccount';

/**
 * Issue 381: on "New purchase invoice" of a company in Vietnam, a line can
 * post to a fixed asset account. The page itself is in testUi242.spec.ts.
 */
const row = (
  name: string,
  parentAccount: string | null,
  rootType = 'Asset'
) => ({
  name,
  parentAccount,
  rootType,
});
const ACCOUNTS = [
  row('211 - TSCĐ', null),
  row('2111 - TSCĐ hữu hình', '211 - TSCĐ'),
  row('2112 - TSCĐ thuê tài chính', '211 - TSCĐ'),
  row('Xe tải', '211 - TSCĐ'),
  row('2141 - Hao mòn', null),
  row('242 - Chi phí trả trước', null),
  row('2428 - Khác', '211 - TSCĐ'),
  row('2412 - XDCB dở dang', null),
  row('2119 - Chi phí', null, 'Expense'),
];

test('381: offers the leaf fixed asset accounts, in Vietnam only', (t) => {
  t.deepEqual(fixedAssetChoices(ACCOUNTS, 'Vietnam'), [
    '2111 - TSCĐ hữu hình',
    '2112 - TSCĐ thuê tài chính',
    '2412 - XDCB dở dang',
    'Xe tải',
  ]);
  t.deepEqual(fixedAssetChoices(ACCOUNTS, 'Singapore'), []);
  t.end();
});

test('381: what is said at a line’s account and at its tax', (t) => {
  const said = (account: string) =>
    fixedAssetHints(ACCOUNTS, account).map((h) => [h.key, h.params?.account]);
  const [asset, progress, leased, tax] = [
    'asset',
    'progress',
    'leased',
    'tax',
  ].map((k) => `draft.lineAccount.${k}`);
  t.deepEqual(said(''), [], 'the item’s account');
  t.deepEqual(said('Xe tải'), [[asset, undefined]]);
  t.deepEqual(said('2412 - XDCB dở dang'), [[progress, undefined]], '241');
  t.deepEqual(
    said('2112 - TSCĐ thuê tài chính'),
    [
      [leased, '2112'],
      [asset, undefined],
    ],
    'the condition first'
  );
  const own = ['VAT-10-IN', 'VAT-10-IN-TSCD'];
  const at = (account: string, chosen: string, taxes = own) =>
    fixedAssetTax({ account, tax: chosen }, taxes);
  t.deepEqual(
    [
      at('Xe tải', 'VAT-10-IN'),
      at('Xe tải', 'VAT-10-IN-TSCD'),
      at('Xe tải', ''),
      at('Xe tải', 'VAT-10-IN', ['VAT-10-IN']),
      at('', 'VAT-10-IN'),
    ],
    ['VAT-10-IN-TSCD', null, null, null, null]
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    for (const key of [
      asset,
      progress,
      leased,
      tax,
      'draft.issue.lineAccountStock',
    ])
      t.notEqual(translate(lang, key, { tax: 'X' }), key, `${lang} ${key}`);
  t.end();
});

test('381: sent on a purchase, only when chosen; a refusal in words', (t) => {
  const form = newInvoiceForm('2026-08-05');
  form.items = [
    { ...form.items[0], item: 'Xe', rate: '1', account: 'Xe tải' },
    { ...form.items[0], item: 'Mực', rate: '1' },
  ];
  const sent = (side: 'sales' | 'purchase') =>
    (invoiceBody(form, side, 'Lan', 'k').items as { account?: string }[]).map(
      (l) => ('account' in l ? l.account : null)
    );
  t.deepEqual(sent('purchase'), ['Xe tải', null]);
  t.deepEqual(sent('sales'), [null, null]);
  const issue = {
    field: 'items[0].account',
    code: 'LINE_ACCOUNT_STOCK_ITEM',
    message: 'm',
  };
  t.equal(
    serverIssues({ issues: [issue] }, [0], 'items')[0].key,
    'draft.issue.lineAccountStock'
  );
  t.end();
});
