/**
 * Issue 254 (task da1): an approval whose draft can't post now never says
 * "The draft still posts exactly this." The server says why (`cantPost`);
 * for an invoice, with a code the page words the reason and the way out from.
 * Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import { session } from '../src/lib/session';
import { cantPostWarning, signedPostingState } from '../src/lib/view';
import type { Approval, CantPost } from '../src/lib/view';
import { renderSfc } from './sfc';

const approval = (more: object = {}) =>
  ({
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    posting: [
      { account: 'Debtors', party: 'C', debit: '950.00', credit: '0.00' },
      { account: 'Rounded Off', party: 'C', debit: '50.00', credit: '0.00' },
      { account: 'Service', party: 'C', debit: '0.00', credit: '1000.00' },
    ],
    postsDifferently: null,
    postingChecked: true,
    posted: null,
    documentStatus: 'Draft',
    current: true,
    ...more,
  } as unknown as Approval);

test('issue 254: "still posts exactly this" only for a draft that can post', (t) => {
  t.equal(signedPostingState(approval()), 'same', 'one that can');
  t.equal(
    signedPostingState(approval({ cantPost: [] })),
    'same',
    'nothing stops it'
  );
  for (const status of ['pending', 'approved'])
    t.equal(
      signedPostingState(
        approval({
          status,
          effectiveStatus: status,
          cantPost: [
            {
              schemaName: 'SalesInvoice',
              name: 'SINV-1007',
              message: 'Discount Account is not set: …',
              code: 'DISCOUNT_ACCOUNT_MISSING',
              discount: '$ 50.00',
            },
          ],
        })
      ),
      'signed',
      `${status}, can’t post: its rows are shown, and nothing claimed of them`
    );
  t.end();
});

const file = path.resolve(__dirname, '../src/components/CantPostNow.vue');
const said = async (props: Record<string, unknown>) =>
  (await renderSfc(file, props))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const discount: CantPost = {
  schemaName: 'SalesInvoice',
  name: 'SINV-1007',
  message: 'Discount Account is not set: SERVER WORDS',
  code: 'DISCOUNT_ACCOUNT_MISSING',
  discount: '$ 50.00',
};
const returned: CantPost = {
  schemaName: 'SalesInvoice',
  name: 'SINV-1009',
  message: 'SINV-1009 returns more than is still unreturned on SINV-1001',
  returnAgainst: 'SINV-1001',
  code: 'RETURN_PAST_INVOICE',
};
const goods: CantPost = {
  schemaName: 'Shipment',
  name: 'SHPM-1002',
  message: 'too few goods',
};
const KINDS = ['Single', 'Batch', 'Till'] as const;

test('issue 254: the reason and the way out in each language, and nothing about goods', async (t) => {
  const was = session.lang;
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      session.lang = lang;
      const w = (key: string, params?: Record<string, string>) =>
        translate(lang, `cantPost.${key}`, params);
      for (const status of ['pending', 'approved'])
        for (const kind of KINDS) {
          const text = await said({
            record: { status, effectiveStatus: status },
            items: [discount],
            batch: kind !== 'Single',
            till: kind === 'Till',
          });
          const label = `${lang} ${status} ${kind}`;
          t.ok(text.includes('$ 50.00'), `${label}: the discount`);
          t.ok(text.includes(w('discountWhy', { amount: '$ 50.00' })), label);
          t.ok(text.includes(w(`discount${kind}`)), `${label}: the way out`);
          t.notOk(text.includes('SERVER WORDS'), `${label}: in its language`);
          t.notOk(text.includes('cantPost.'), `${label}: every word is there`);
          t.notOk(
            text.includes(w('title')) || text.includes(w(`${status}${kind}`)),
            `${label}: nothing about goods`
          );
          t.ok(
            text.includes(
              w(status === 'pending' ? 'titlePending' : 'titleDiscount')
            ),
            `${label}: its title`
          );
          t.equal(
            text.includes(w('rejectSingle')) || text.includes(w('rejectBatch')),
            status === 'pending' && kind !== 'Till',
            `${label}: rejecting is offered only where it is a way out`
          );
          if (kind === 'Till') continue;
          t.ok(
            (
              await said({
                record: { status, effectiveStatus: status },
                items: [returned],
                batch: kind === 'Batch',
              })
            ).includes(w(`invoice.${status}${kind}`)),
            `${label}: a return past its invoice has its own way out`
          );
        }
    }
  } finally {
    session.lang = was;
  }
});

test('issue 254: a batch with several kinds of reason: a neutral title, each way out', (t) => {
  const record = { status: 'approved', effectiveStatus: 'approved' };
  const of = (...items: CantPost[]) => {
    const w = cantPostWarning(record, items, 'Batch');
    return [w?.title, w?.keys];
  };
  t.deepEqual(of(goods), ['cantPost.title', ['cantPost.approvedBatch']]);
  t.deepEqual(of(goods, discount), [
    'cantPost.titleAny',
    ['cantPost.approvedBatch', 'cantPost.discountBatch'],
  ]);
  t.deepEqual(of(discount, returned), [
    'cantPost.titleAny',
    ['cantPost.discountBatch', 'cantPost.invoice.approvedBatch'],
  ]);
  t.deepEqual(of(returned)[0], 'cantPost.titleAny');
  t.end();
});
