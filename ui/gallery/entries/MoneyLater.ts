import { h } from 'vue';
import type { MoneyLaterOfferView } from '../../../agent-tools/viewTypes';
import MoneyLater from '../../src/components/MoneyLater.vue';
import { LONG_WORD } from '../demo';
import { as, SIGNED_IN, steps } from '../as';
import { VN_PARTIES } from '../sample/company';
import { defineEntry } from '../types';

type Asked = MoneyLaterOfferView;
const one = (o: Partial<Asked> = {}): Asked => ({
  ...{ withdrawal: 'APA-0031', schemaName: 'Payment', name: 'PAY-1412' },
  ...{ said: 'unknown', passkey: false, draft: 'same' },
  pays: {
    to: VN_PARTIES.supplier,
    amounts: [{ amount: '12500000', currency: 'VND' }],
    from: ['1121 - Ngân hàng Mẫu'],
  },
  payments: [
    {
      ...{ schemaName: 'Payment', name: 'PAY-1415', date: '2026-06-05' },
      ...{ amount: '12000000', party: VN_PARTIES.supplier },
    },
    {
      ...{ schemaName: 'JournalEntry', name: 'JV-1033', date: '2026-06-04' },
      ...{ amount: '500000', party: null },
    },
  ],
  ...o,
});
const OPEN = '[data-test=money-later-open]';
const shown =
  (asked: Asked[], selectors: Parameters<typeof steps>[0] = []) =>
  () =>
    as(SIGNED_IN.vnOwner, () =>
      steps(selectors, () =>
        h(MoneyLater, {
          ...{ id: 'APR-1068', asked, currency: 'VND' },
          reread: () => Promise.resolve(),
        })
      )
    );

export default defineEntry({
  id: 'money-later',
  title: 'Approvals: was the money of a withdrawn one sent?',
  group: 'Document',
  source: 'MoneyLater.vue',
  about:
    'On the request whose approval was withdrawn, for who withdrew it and the owner: what they say later of its money, about what was withdrawn and not the draft of today. It says what to do now. It posts and approves nothing.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nobody knows yet',
      render: shown([one()]),
    },
    {
      id: 'asked',
      kind: 'other',
      label: 'The question',
      render: shown([one()], [OPEN]),
    },
    {
      id: 'sent',
      kind: 'other',
      label: 'It was sent: on which day',
      render: shown([one()], [OPEN, '[data-later=sent]']),
    },
    {
      id: 'other',
      kind: 'other',
      label: 'Another amount or payee: which payments in the books',
      render: shown([one()], [OPEN, '[data-later=sentOther]']),
    },
    {
      id: 'missing',
      kind: 'error',
      label: 'Saved without an answer',
      render: shown([one()], [OPEN, '[data-test=money-later-save]']),
    },
    {
      id: 'next',
      kind: 'other',
      label: 'What to do now, by how the draft stands',
      render: shown([
        one({ said: 'sent', on: '2026-06-05' }),
        one({
          ...{ said: 'sent', on: '2026-06-05', name: 'PAY-1417' },
          request: 'APR-1070',
        }),
        one({ said: 'sentOther', request: 'APR-1071', name: 'PAY-1418' }),
        one({
          ...{ said: 'sent', on: '2026-06-05', name: 'PAY-1413' },
          draft: 'changed',
        }),
        one({
          ...{ said: 'sent', on: '2026-06-05', name: 'PAY-1414' },
          draft: 'gone',
        }),
        one({
          ...{ said: 'sent', on: '2026-06-05', name: 'PAY-1419' },
          draft: 'gone',
          entered: [{ schemaName: 'Payment', name: 'PAY-1421' }],
        }),
        one({
          ...{ said: 'sent', on: '2026-06-05', name: 'PAY-1422' },
          ...{ draft: 'same', dated: '2026-06-04' },
          entered: [{ schemaName: 'Payment', name: 'PAY-1423' }],
        }),
        one({ draft: 'posted', name: 'PAY-1416' }),
      ]),
    },
    {
      id: 'books',
      kind: 'other',
      label: 'It was sent, and what the books have',
      render: shown([
        one({
          ...{ said: 'sent', on: '2026-06-05', draft: 'gone' },
          otherDay: [
            { schemaName: 'Payment', name: 'PAY-1415', date: '2026-06-08' },
          ],
        }),
        one({
          ...{ said: 'sent', on: '2026-06-05', name: 'PAY-1413' },
          inBooks: [{ schemaName: 'Payment', name: 'PAY-1419' }],
        }),
        one({
          ...{ said: 'sent', on: '2026-06-05', name: 'PAY-1414' },
          ...{ request: 'APR-1070' },
          inBooks: [{ schemaName: 'Payment', name: 'PAY-1420' }],
        }),
      ]),
    },
    {
      id: 'day',
      kind: 'other',
      label: 'It was sent on another day than the draft or the books say',
      render: shown([
        one({
          ...{ said: 'sent', on: '2026-06-05', dated: '2026-06-04' },
          request: 'APR-1070',
        }),
        one({
          ...{ said: 'sent', on: '2026-06-05', dated: '2026-06-04' },
          name: 'PAY-1413',
        }),
        one({
          ...{ said: 'sent', on: '2026-06-05', name: 'PAY-1414' },
          ...{ request: 'APR-1071', draft: 'changed' },
        }),
        one({
          ...{ said: 'sent', on: '2026-06-05', name: 'PAY-1416' },
          draft: 'posted',
          inBooks: [{ schemaName: 'Payment', name: 'PAY-1416' }],
          wrongDay: [
            { schemaName: 'Payment', name: 'PAY-1416', date: '2026-06-04' },
          ],
        }),
      ]),
    },
    {
      id: 'passkey',
      kind: 'other',
      label: 'Approved with a passkey, on a device without one',
      render: shown([one({ passkey: true })]),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long names',
      render: shown(
        [one({ pays: { ...one().pays!, to: LONG_WORD } })],
        [OPEN, '[data-later=sentOther]']
      ),
    },
  ],
  notApplicable: {
    focus:
      'Its question takes the focus when it is opened, and its fields have the app’s own focus ring.',
    disabled: 'Only while an answer is being saved.',
    loading: 'It comes with its page, never on its own.',
  },
});
