import { h } from 'vue';
import FctReturnSheet from '../../src/components/FctReturnSheet.vue';
import type { FctReturn } from '../../src/lib/fctReturn';
import { LONG_WORD } from '../demo';
import {
  BUSY,
  delta,
  EMPTY,
  harbor,
  HARBOR,
  late,
  LOST,
  MONTH,
  MOVED_IN,
  MOVED_OUT,
  ONE,
  ONE_ASK,
  ONE_LINKED,
  ONE_WITHOUT,
  onOther,
  reinsurer,
  USD,
  GOODS_APART,
} from '../fctReturnSample';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const show =
  (
    ret: FctReturn,
    o: {
      owner?: boolean;
      changed?: Map<string, string>;
      anyMarked?: boolean;
      latest?: string | null;
    } = {}
  ) =>
  () =>
    h(FctReturnSheet, {
      ret,
      owner: true,
      today: '2026-09-01',
      changed: new Map<string, string>(),
      anyMarked: true,
      latest: '2026-10',
      ...o,
    });

export default defineEntry({
  id: 'fct-return-sheet',
  title: 'Contractor tax return 01/NTNN, a month',
  group: 'Statements',
  source: 'FctReturnSheet.vue',
  about:
    'A month of Vietnam’s return of tax withheld from foreign contractors (issue 109): the month’s tax, with what makes it less than whole in the same box; a block for each contractor with the form’s columns (5) to (14), a line each; and what to look at.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One contractor, the books have the same tax',
      render: show(MONTH),
    },
    {
      id: 'busy',
      kind: 'other',
      label:
        'Three contractors: one left out, one that differs from the books, tax with no contractor, seven suppliers not marked',
      render: show(BUSY),
    },
    {
      id: 'reinsurance-only',
      kind: 'other',
      label: 'A month with only a reinsurer: no total, and why',
      render: show({ ...MONTH, contractors: [], otherForm: [onOther] }),
    },
    {
      id: 'one-payment',
      kind: 'other',
      label: 'One payment that also pays a contractor left out',
      render: show({ ...ONE, undecided: [delta] }),
    },
    {
      id: 'one-payment-without',
      kind: 'other',
      label: 'One payment without figures yet',
      render: show(ONE_WITHOUT),
    },
    {
      id: 'link-ask',
      kind: 'other',
      label:
        'One payment, no figures: the box, then which payment each tax entry is for',
      render: show(ONE_ASK),
    },
    {
      id: 'link-ask-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          h(FctReturnSheet, {
            ret: ONE_ASK,
            owner: true,
            today: '2026-09-01',
            changed: new Map<string, string>(),
            anyMarked: true,
            latest: '2026-10',
          })
        ),
    },
    {
      id: 'moved-in-vi',
      kind: 'other',
      label: 'September with the October entry, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          h(FctReturnSheet, {
            ret: MOVED_IN,
            owner: true,
            today: '2026-12-18',
            changed: new Map<string, string>(),
            anyMarked: true,
            latest: '2026-10',
          })
        ),
    },
    {
      id: 'link-ask-approver',
      kind: 'other',
      label: 'The same, for an approver who isn’t the owner: no question',
      render: show(ONE_ASK, { owner: false }),
    },
    {
      id: 'linked',
      kind: 'other',
      label: 'Linked: its tax is in JV-1019, as the owner said, with Change',
      render: show(ONE_LINKED),
    },
    {
      id: 'moved-in',
      kind: 'other',
      label: 'September: an October tax entry counts here, said in the block',
      render: show(MOVED_IN),
    },
    {
      id: 'moved-out',
      kind: 'other',
      label: 'October: the entry went to September, the note alone',
      render: show(MOVED_OUT),
    },
    {
      id: 'lost',
      kind: 'other',
      label: 'A link that no longer holds: the amber line at the top',
      render: show(LOST),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the way to a contractor that differs',
      focus: '[data-test=fct-return-differ] a',
      render: show(BUSY),
    },
    {
      id: 'approver',
      kind: 'other',
      label: 'A named approver: the owner decides the terms',
      render: show(BUSY, { owner: false }),
    },
    {
      id: 'no-total',
      kind: 'other',
      label: 'The only contractor paid is left out: no total',
      render: show({ ...MONTH, contractors: [], undecided: [delta] }),
    },
    {
      id: 'changed',
      kind: 'other',
      label: 'Terms changed after the month ended',
      render: show(MONTH, { changed: new Map([[HARBOR, '2026-11-03']]) }),
    },
    {
      id: 'late-tax',
      kind: 'other',
      label: 'The tax isn’t in this month’s books: the total may be too low',
      render: show({ ...MONTH, contractors: [late] }),
    },
    {
      id: 'reinsurer',
      kind: 'other',
      label: 'A contractor who may be a reinsurer: another form',
      render: show({ ...MONTH, contractors: [reinsurer] }),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'An empty month with things to look at, and the latest month',
      render: show(EMPTY),
    },
    {
      id: 'none-marked',
      kind: 'other',
      label: 'No supplier marked as a contractor',
      render: show(
        { ...EMPTY, possibleContractors: [], ledger: MONTH.ledger },
        { anyMarked: false, latest: null }
      ),
    },
    {
      id: 'usd-books',
      kind: 'other',
      label: 'Books in dollars: the form in đồng, the tie in dollars',
      render: show(USD),
    },
    {
      id: 'goods',
      kind: 'other',
      label: 'Goods and services priced separately, and a payment with no bill',
      render: show({
        ...GOODS_APART,
        issues: [{ code: 'FCT_GOODS_NO_BILL', parties: [HARBOR] }],
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name and a billion-đồng amount',
      render: show({
        ...MONTH,
        contractors: [
          {
            ...harbor,
            party: `${LONG_WORD} (sample)`,
            vatGroup: 'productionTransportConstructionWithMaterials',
            columns: { ...harbor.columns, '5': '123456789012.00' },
          },
        ],
      }),
    },
  ],
  notApplicable: {
    disabled: 'It only reads: links, and one button that shows more.',
    loading: 'The page’s StateBlock shows it.',
    error: 'The page’s StateBlock shows it.',
  },
});
