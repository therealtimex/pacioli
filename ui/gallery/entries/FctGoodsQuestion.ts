import { h } from 'vue';
import FctGoodsQuestion from '../../src/components/FctGoodsQuestion.vue';
import type { ContractorGoods } from '../../src/lib/fctGoods';
import type { FctContractor } from '../../src/lib/fctTerms';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, views, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

// Synthetic contractors and bills (sample data, shared rule 9).
const HARBOR: FctContractor = {
  party: 'Harbor Machines (sample)',
  terms: {
    foreignContractor: true,
    vatGroup: 'services',
    citLine: 'services',
    securitiesKind: null,
    priceIncludesTax: true,
    treatyCitReliefPercent: 0,
    borneTaxAccount: null,
  },
  vatPercent: 5,
  citPercent: 5,
  notDecided: [],
  returnMonths: ['2026-08', '2026-09'],
  lastChange: null,
  goods: { apart: null, savedOn: null, bills: 0, unanswered: 1 },
};
const line = (
  name: string,
  item: string,
  amount: string,
  o: { imported?: boolean; named?: boolean } = {}
) => ({
  name,
  item,
  description: '',
  amount,
  imported: false,
  named: false,
  ...o,
});
const GOODS: ContractorGoods = {
  party: HARBOR.party,
  more: 0,
  bills: [
    {
      bill: 'PINV-1012',
      date: '2026-09-04',
      currency: 'VND',
      total: '400000000.00',
      goods: '300000000.00',
      apart: null,
      lines: [
        line('a1', 'Packing machine', '300000000.00', { imported: true }),
        line('a2', 'Spare parts', '40000000.00'),
        line('a3', 'Installation and training', '60000000.00'),
      ],
    },
    {
      bill: 'PINV-1007',
      date: '2026-08-11',
      currency: 'VND',
      total: '25000000.00',
      goods: '0.00',
      apart: null,
      lines: [line('b1', 'Remote support', '25000000.00')],
    },
  ],
};
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0438',
  goodsPricedApartRequest: {
    changed: true,
    actionId: 'APA-0438',
    words: 'Saved.',
  },
};
const YES = '[data-test=fct-goods-all-yes]';
const SAVE = '[data-test=fct-goods-save]';
const BILL_YES = '[data-test=fct-goods-PINV-1007-yes]';
const show =
  (
    o: {
      contractor?: FctContractor;
      goods?: ContractorGoods | typeof WAITING;
      a?: Answers;
      act?: (string | [string, string])[];
      lang?: 'vi' | 'pl';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered(
        {
          setApprovalSettings: SAVED,
          view:
            o.goods === WAITING
              ? WAITING
              : views({
                  'contractor-goods': { contractorGoods: o.goods ?? GOODS },
                }),
          ...o.a,
        },
        () =>
          steps(o.act ?? [], () =>
            h(FctGoodsQuestion, {
              contractor: o.contractor ?? HARBOR,
              idBase: 'gallery-fct',
            })
          )
      )
    );
const answeredBills: ContractorGoods = {
  ...GOODS,
  more: 4,
  bills: [
    {
      ...GOODS.bills[0],
      apart: true,
      lines: GOODS.bills[0].lines.map((l) =>
        l.name === 'a2' ? { ...l, named: true } : l
      ),
    },
    { ...GOODS.bills[1], apart: false },
  ],
};

export default defineEntry({
  id: 'fct-goods-question',
  title: 'Foreign contractor tax: goods and services priced separately?',
  group: 'Setup',
  source: 'FctGoodsQuestion.vue',
  about:
    'On the Foreign contractor tax page (issue 382), under the contractor: whether the contract prices goods and services separately, for all their bills, and for a bill that differs. Lines with import VAT are goods by themselves; the owner ticks other imported goods. With a yes, the saved rates are for the services, and goods have no VAT and CIT at 1%. The owner’s only. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nobody has said yet',
      render: show(),
    },
    {
      id: 'yes',
      kind: 'other',
      label: 'Yes: the months whose returns change',
      render: show({ act: [YES] }),
    },
    {
      id: 'bills',
      kind: 'other',
      label: 'Bills with answers of their own, and older ones not shown',
      render: show({ goods: answeredBills }),
    },
    {
      id: 'rates',
      kind: 'other',
      label: 'Rates that are seldom for services: to be checked before a yes',
      render: show({
        contractor: {
          ...HARBOR,
          terms: { ...HARBOR.terms, citLine: 'goods' },
          citPercent: 1,
        },
        act: [YES, SAVE],
      }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on an answer',
      focus: '[data-test=fct-goods-all-no]',
      render: show(),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'The rate for values that aren’t split: no yes',
      render: show({
        contractor: {
          ...HARBOR,
          terms: { ...HARBOR.terms, citLine: 'servicesWithGoodsUnsplit' },
          citPercent: 2,
        },
      }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Reading their bills',
      render: show({ goods: WAITING }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'A yes for a bill with no goods on it',
      render: show({ act: [BILL_YES, SAVE] }),
    },
    {
      id: 'refused',
      kind: 'other',
      label: 'The server couldn’t be reached',
      render: show({
        a: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        act: [YES, SAVE],
      }),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'No bills',
      render: show({ goods: { ...GOODS, bills: [] } }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name, a long line and a billion-đồng amount',
      render: show({
        contractor: { ...HARBOR, party: `Contractor ${LONG_WORD} (sample)` },
        goods: {
          ...answeredBills,
          bills: [
            {
              ...answeredBills.bills[0],
              bill: `PINV-${LONG_WORD}`,
              total: '123456789012.00',
              lines: [
                line('c1', `Machine ${LONG_WORD}`, '123456789012.00', {
                  imported: true,
                }),
              ],
            },
          ],
        },
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, with a yes',
      render: show({ lang: 'vi', act: [YES], goods: answeredBills }),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish, with a yes',
      render: show({ lang: 'pl', act: [YES], goods: answeredBills }),
    },
  ],
});
