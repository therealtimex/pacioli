import { h } from 'vue';
import VatFiledPlaces from '../../src/components/VatFiledPlaces.vue';
import type { VatFiledPage } from '../../src/lib/vatFiled';
import type { FiledCanBe } from '../../src/lib/vatFiledFor';
import { as, SIGNED_IN, steps } from '../as';
import { FILED_SAID, FILED_UNSAID, FILED_FOR_MANY } from '../sample/vatFiled';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/** Issue 427: which [22] a filed return had. */
const WHICH_22: FiledCanBe = {
  ...{ of: 'in22/2026-08', period: '2026-08', way: 'against' },
  ...{ most: '90000000.00', left: '90000000.00', on: [], beside: 1 },
  in22: { shown: '320000000.00', filed: '230000000.00' },
  places: { can: ['own', 'none'], unrecorded: [] },
};
const sale = (n: number, vat: string): FiledCanBe => ({
  ...{ of: `SalesInvoice/SINV-10${n}`, period: '2026-08', way: 'against' },
  ...{ most: vat, left: vat, on: [], beside: 1 },
  places: { can: ['own', 'none'], unrecorded: [] },
});
const asking = (...canBe: FiledCanBe[]): VatFiledPage => ({
  ...FILED_UNSAID,
  now: FILED_UNSAID.now && { ...FILED_UNSAID.now, canBe },
});
const SAID_22: FiledCanBe = {
  ...{ ...WHICH_22, left: '0.00' },
  on: [{ period: '2026-08', at: 'own' }],
};
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0011',
};
const OPEN = ['[data-test=vat-filed-places-open]'];
const FILLED: (string | [string, string])[] = [
  ...OPEN,
  ['[data-of="PurchaseInvoice/PINV-1001"] select', 'own'],
  ['[data-of="PurchaseInvoice/PINV-1002"] select', 'unrecorded'],
  [
    '[data-of="PurchaseInvoice/PINV-1002"] [data-test=vat-filed-place-in]',
    '2026-09',
  ],
];
const SAVE = [...FILLED, '[data-test=vat-filed-place-save]'];
const view =
  (
    page: VatFiledPage,
    o: {
      act?: (string | [string, string])[];
      lang?: 'vi';
      api?: Answers;
      owner?: boolean;
      ask?: '22' | 'Sales';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered(o.api ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () =>
          h(VatFiledPlaces, { page, owner: o.owner ?? true, ask: o.ask })
        )
      )
    );

export default defineEntry({
  id: 'vat-filed-places',
  title: 'VAT return: which return has a bill or sale',
  group: 'Statements',
  source: 'VatFiledPlaces.vue',
  about:
    'Vietnam (issue 403): which filed return has a bill or sale that Pacioli names for an earlier period, where no [37] or [38] tells it. Only the owner says it.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nothing said yet',
      render: view(FILED_UNSAID),
    },
    {
      id: 'form',
      kind: 'other',
      label: 'The owner opens the list',
      render: view(FILED_UNSAID, { act: OPEN }),
    },
    {
      id: 'filled',
      kind: 'other',
      label: 'Filled in',
      render: view(FILED_UNSAID, { act: FILLED }),
    },
    { id: 'said', kind: 'other', label: 'Said', render: view(FILED_SAID) },
    {
      id: 'missing',
      kind: 'other',
      label: 'Saved too early',
      render: view(FILED_UNSAID, {
        act: [...OPEN, '[data-test=vat-filed-place-save]'],
      }),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'Many documents: the first five',
      render: view(FILED_FOR_MANY, { act: OPEN }),
    },
    {
      id: 'which-22',
      kind: 'other',
      label: 'Which [22] the filed return had (issue 427)',
      render: view(asking(WHICH_22)),
    },
    {
      id: 'which-22-form',
      kind: 'other',
      label: 'Which [22]: the owner opens it',
      render: view(asking(WHICH_22), { act: OPEN }),
    },
    {
      id: 'which-22-said',
      kind: 'other',
      label: 'Which [22]: said',
      render: view(asking(SAID_22)),
    },
    {
      id: 'which-22-and-sales',
      kind: 'other',
      label: 'Which [22], and sales on accounts below 33311',
      render: view(
        asking(sale(21, '40000000.00'), sale(22, '50000000.00'), WHICH_22),
        { act: OPEN }
      ),
    },
    {
      id: 'which-22-asked',
      kind: 'other',
      label: 'The same, from the notice: at the question on [22]',
      render: view(
        asking(sale(21, '40000000.00'), sale(22, '50000000.00'), WHICH_22),
        { ask: '22' }
      ),
    },
    {
      id: 'which-22-vi',
      kind: 'other',
      label: 'Which [22], in Vietnamese',
      render: view(asking(WHICH_22), { act: OPEN, lang: 'vi' }),
    },
    {
      id: 'reader',
      kind: 'disabled',
      label: 'Somebody who can’t record: no button',
      render: view(FILED_SAID, { owner: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus',
      focus: '[data-test=vat-filed-place-at]',
      render: view(FILED_UNSAID, { act: OPEN }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: view(FILED_UNSAID, {
        act: SAVE,
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: view(FILED_UNSAID, {
        act: SAVE,
        api: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: view(FILED_UNSAID, {
        lang: 'vi',
        act: [...OPEN, '[data-test=vat-filed-place-save]'],
      }),
    },
  ],
});
