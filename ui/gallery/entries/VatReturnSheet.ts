import { h } from 'vue';
import Alert from '../../src/components/ui/Alert.vue';
import { t } from '../../src/lib/session';
import VatReturnSheet from '../../src/components/VatReturnSheet.vue';
import type { VatReturn } from '../../src/lib/vatReturn';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  VAT_RETURN_NOTHING,
  VAT_RETURN_OCTOBER,
  VAT_RETURN_Q3,
} from '../sample/vatReturn';

const sheet = (ret: VatReturn) => h(VatReturnSheet, { ret });

/** A long, unbroken entry name and a long issue list (it wraps). */
const LONG_RETURN: VatReturn = {
  ...VAT_RETURN_OCTOBER,
  ledger: {
    ...VAT_RETURN_OCTOBER.ledger,
    differences: [
      { ...VAT_RETURN_OCTOBER.ledger.differences[0], name: LONG_WORD },
    ],
  },
  issues: [
    {
      ...VAT_RETURN_OCTOBER.issues[0],
      invoices: Array.from({ length: 14 }, (_, i) => `SINV-${1042 + i}`),
      net: '987654321000.00',
    },
  ],
};

export default defineEntry({
  id: 'vat-return-sheet',
  title: 'VAT return 01/GTGT',
  group: 'Statements',
  source: 'VatReturnSheet.vue',
  about:
    'Vietnam’s VAT return 01/GTGT, a preview (issue 109): the form’s indicators [21]–[43] in its own order with their printed labels, the lines from a secondary source marked, what the books don’t tell, and the tie to 33311 and 1331 with each difference named by its entry.',
  states: [
    {
      id: 'missing-vnd-rate',
      kind: 'other',
      label: 'Missing invoice VND rates: no partial return',
      render: () =>
        h(Alert, { tone: 'info' }, () =>
          t('vatReturn.refused.missingRates', {
            count: '2',
            documents: 'SINV-SAMPLE-USD-1001, PINV-SAMPLE-USD-1002',
          })
        ),
    },
    {
      id: 'usd-books',
      kind: 'other',
      label: 'VND form from USD books: document rates and a USD ledger check',
      render: () =>
        sheet({
          ...VAT_RETURN_OCTOBER,
          vndFrom: {
            asEntered: 2,
            converted: 1,
            documents: [
              {
                referenceType: 'SalesInvoice',
                referenceName: 'SINV-SAMPLE-USD',
                rate: '25555.5',
                source: 'Sample bank buying rate, 2026-10-03',
                history: [
                  { rate: '25000', source: 'Sample bank initial rate' },
                  {
                    rate: '25555.5',
                    source: 'Sample bank buying rate, 2026-10-03',
                  },
                ],
              },
            ],
          },
          ledger: { ...VAT_RETURN_OCTOBER.ledger, currency: 'USD' },
        }),
    },
    {
      id: 'default',
      kind: 'default',
      label:
        'A month: 8% sales in [32]/[33] (secondary), a ledger difference, a sale with no VAT category',
      render: () => sheet(VAT_RETURN_OCTOBER),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'The entry that makes the difference, focused',
      render: () => sheet(VAT_RETURN_OCTOBER),
      focus: '[data-test="vat-return-entry"]',
    },
    {
      id: 'ties',
      kind: 'other',
      label:
        'A quarter that ties to the ledger, more bought than sold (carried forward, the true minus in [36])',
      render: () => sheet(VAT_RETURN_Q3),
    },
    {
      id: 'nothing',
      kind: 'other',
      label: 'A month with nothing bought or sold: [21] ticked',
      render: () => sheet(VAT_RETURN_NOTHING),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'A long, unbroken entry name, fourteen invoices and a large amount (it wraps)',
      render: () => sheet(LONG_RETURN),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on but links to entries.',
    loading: 'Shown once the page has read the return, never on its own.',
    error:
      'The page says the view’s refusal (a period before July 2026, a company not Vietnamese) and its errors above the sheet.',
  },
});
