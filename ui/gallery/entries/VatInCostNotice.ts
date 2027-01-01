import { h } from 'vue';
import VatInCostNotice from '../../src/components/VatInCostNotice.vue';
import type { VatInCost } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** Issue 287: agent-tools/vatInCost.ts. Made-up documents. */
const NOTE: VatInCost = {
  who: 'micro',
  group: 2,
  amount: '1200000.00',
  selfOwed: null,
  left: [],
  earlierYear: null,
};
type Left = VatInCost['left'][number];
const left = (o: Partial<Left> = {}): Left => ({
  item: 'Green tea',
  kind: 'price',
  receipts: ['PREC-1001'],
  check: false,
  amount: '1750000.00',
  ...o,
});
const show =
  (
    notes: Partial<VatInCost>[] = [{}],
    context: 'approval' | 'batch' | 'draft' | 'posted' = 'approval',
    lang?: 'vi' | 'pl',
    status = 'pending'
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(VatInCostNotice, {
        notes: notes.map((n, i) => ({
          ...NOTE,
          ...n,
          schemaName: 'PurchaseInvoice',
          name: `PINV-${1042 + i}`,
        })),
        currency: 'VND',
        context,
        status,
      })
    );
const CAME_IN: Partial<VatInCost> = {
  left: [left({ item: 'Oolong', kind: 'cameIn', amount: null, units: 4 })],
};
/** Every kind of thing that needs someone. */
const EVERY: Partial<VatInCost> = {
  left: [
    left(),
    left({ item: 'Black tea', kind: 'notTied', amount: '720000.00' }),
    left({
      item: 'Oolong',
      kind: 'notTied',
      check: true,
      amount: null,
      receipts: ['PREC-1002', 'PREC-1003'],
    }),
    left({ item: 'Cups', kind: 'notReceived', receipts: [], amount: null }),
    left({ item: 'Sencha', kind: 'billed', amount: null }),
    left({ item: 'Assam', kind: 'noted', amount: null, units: 5 }),
    left({ item: 'Oolong', kind: 'cameIn', amount: null, units: 4 }),
    left({ item: 'Matcha', kind: 'priceAgain', amount: '55000.00' }),
    left({ item: 'Matcha', kind: 'pricesAssumed' }),
    left({
      item: 'Matcha',
      kind: 'pricesOther',
      bills: ['PINV-1002'],
      amount: '55000.00',
    }),
    left({
      item: 'Gyokuro',
      kind: 'pricesOther',
      bills: ['PINV-1003'],
      amount: null,
    }),
    left({
      item: 'Hojicha',
      kind: 'toCome',
      units: 9,
      receipts: [],
      amount: '90000.00',
    }),
    left({
      item: 'Rooibos',
      kind: 'toCome',
      units: 4,
      receipts: ['PREC-1004'],
      amount: '64000.00',
    }),
  ],
  earlierYear: '480000.00',
};

export default defineEntry({
  id: 'vat-in-cost-notice',
  title: 'Approval: a bill’s VAT in the cost',
  group: 'Document',
  source: 'VatInCostNotice.vue',
  about:
    'On a purchase invoice draft, its approval and its batch, in Vietnam: a micro-enterprise paying VAT on revenue, a household business or a landlord can’t deduct VAT, so the bill’s VAT is part of the cost (issue 287). A plain note, unless goods would leave an amount on goods received not yet invoiced (3389), or left in an earlier financial year, or the company has to pay some of the VAT to the tax office itself (issue 351, said on the posted bill too): then each has the way that clears it. A batch has one notice, with only the bills that need something. The person can still approve.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nothing to do',
      render: show(),
    },
    {
      id: 'price',
      kind: 'other',
      label: 'The receipt has another price',
      render: show([{ left: [left()] }]),
    },
    {
      id: 'price-units',
      kind: 'other',
      label: 'Another price, and more units than came',
      render: show([{ left: [left({ amount: null })] }]),
    },
    {
      id: 'price-rate',
      kind: 'other',
      label: 'The bill is in dollars: the rate alone can be why',
      render: show([{ left: [left({ byRate: 'USD' })] }]),
    },
    {
      id: 'price-rate-units',
      kind: 'other',
      label: 'The same, and more units than came',
      render: show([{ left: [left({ byRate: 'USD', amount: null })] }]),
    },
    {
      id: 'price-rate-vi',
      kind: 'long',
      label: 'The rate alone can be why, Vietnamese',
      render: show([{ left: [left({ byRate: 'USD' })] }], 'approval', 'vi'),
    },
    {
      id: 'self-owed',
      kind: 'other',
      label: 'A service from abroad, on the posted bill',
      render: show([{ selfOwed: '1200000.00' }], 'posted'),
    },
    {
      id: 'self-owed-vi',
      kind: 'long',
      label: 'A service from abroad, Vietnamese',
      render: show([{ selfOwed: '1200000.00' }], 'posted', 'vi'),
    },
    {
      id: 'self-owed-pl',
      kind: 'long',
      label: 'A service from abroad, Polish',
      render: show([{ selfOwed: '1200000.00' }], 'posted', 'pl'),
    },
    {
      id: 'every',
      kind: 'long',
      label: 'Everything it can say',
      render: show([EVERY]),
    },
    {
      id: 'every-vi',
      kind: 'long',
      label: 'Everything it can say, Vietnamese',
      render: show([EVERY], 'approval', 'vi'),
    },
    {
      id: 'every-pl',
      kind: 'long',
      label: 'Everything it can say, Polish',
      render: show([EVERY], 'approval', 'pl'),
    },
    {
      id: 'came-in',
      kind: 'other',
      label: 'Its goods may have come in already (issue 460)',
      render: show([CAME_IN]),
    },
    {
      id: 'came-in-draft',
      kind: 'other',
      label: 'The same on the draft’s own page',
      render: show([CAME_IN], 'draft', undefined, 'none'),
    },
    {
      id: 'came-in-vi',
      kind: 'long',
      label: 'The same, Vietnamese',
      render: show([CAME_IN], 'approval', 'vi'),
    },
    {
      id: 'came-in-batch',
      kind: 'other',
      label: 'The same in a batch, one with another price too',
      render: show(
        [{}, CAME_IN, { left: [left(), ...CAME_IN.left!] }],
        'batch'
      ),
    },
    {
      id: 'approved',
      kind: 'other',
      label: 'Approved already, not posted',
      render: show([{ left: [left()] }], 'approval', undefined, 'approved'),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch of ten bills, two to look at',
      render: show(
        Array.from({ length: 10 }, (_, i) =>
          i % 5 === 4
            ? { left: [left({ receipts: [`PREC-${1001 + i}`] })] }
            : {}
        ),
        'batch'
      ),
    },
    {
      id: 'batch-many',
      kind: 'long',
      label: 'A batch of thirty to look at: ten, then all',
      render: show(
        Array.from({ length: 30 }, () => ({ left: [left()] })),
        'batch'
      ),
    },
  ],
  notApplicable: {
    focus: 'Its links and its button have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with the approval, never on its own.',
    error: 'It comes with the approval, never on its own.',
  },
});
