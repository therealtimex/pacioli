import { h } from 'vue';
import ContractorTaxDays from '../../src/components/ContractorTaxDays.vue';
import type { ContractorTaxDays as Days } from '../../src/lib/vatReturn';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import {
  VAT_RETURN_TAX_DAYS,
  VAT_RETURN_TAX_UNPAID,
} from '../sample/vatReturn';
import { defineEntry } from '../types';

const UNPAID = VAT_RETURN_TAX_UNPAID.fctInput!.taxDays!;
const PAID = VAT_RETURN_TAX_DAYS.fctInput!.taxDays!;
const show = (days: Days) => h(ContractorTaxDays, { days, currency: 'VND' });

export default defineEntry({
  id: 'contractor-tax-days',
  title: 'When a foreign contractor’s VAT was paid',
  group: 'Statements',
  source: 'ContractorTaxDays.vue',
  about:
    'Above the figures of Vietnam’s VAT return (issue 226): VAT withheld for foreign contractors that the books haven’t paid to the State, with the figures without it, and quietly the day where it was paid in another period. In no figure; printed too.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A part not paid, a part paid later',
      render: () => show(UNPAID),
    },
    {
      id: 'default-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () => show(UNPAID)),
    },
    {
      id: 'credit',
      kind: 'other',
      label: 'Not paid, on a return with a credit',
      render: () =>
        show({
          unpaid: {
            ...UNPAID.unpaid!,
            without: {
              ...UNPAID.unpaid!.without,
              '40': '0.00',
              '43': '700000.00',
            },
          },
          message: '',
        }),
    },
    {
      id: 'days',
      kind: 'other',
      label: 'Paid in another period, on both returns; one names no contractor',
      render: () => show(PAID),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name (wraps at 390)',
      render: () =>
        show({
          unpaid: { ...UNPAID.unpaid!, parties: [LONG_WORD] },
          later: [{ ...PAID.later![0], parties: [LONG_WORD] }],
          message: '',
        }),
    },
  ],
  notApplicable: {
    focus: 'Only links to entries, as in any text.',
    disabled: 'Nothing here is disabled.',
    loading: 'Shown once the page has read its figures.',
    error: 'The page says its own errors.',
  },
});
