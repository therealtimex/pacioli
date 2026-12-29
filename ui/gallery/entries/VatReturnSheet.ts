import { h } from 'vue';
import MissingVndRates from '../../src/components/MissingVndRates.vue';
import VatReturnSheet from '../../src/components/VatReturnSheet.vue';
import type { VatReturn } from '../../src/lib/vatReturn';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  VAT_RETURN_CHANGED,
  VAT_RETURN_CARRIED,
  VAT_RETURN_CARRIED_IN,
  VAT_RETURN_CONTRACTORS,
  VAT_RETURN_CONTRACTORS_LATE,
  VAT_RETURN_CONTRACTORS_NOT_NAMED,
  VAT_RETURN_CONTRACTORS_PAID,
  VAT_RETURN_TAX_DAYS,
  VAT_RETURN_TAX_UNPAID,
  VAT_RETURN_FILED_HIGHER,
  VAT_RETURN_FILED_LATER,
  VAT_RETURN_IMPORTS,
  VAT_RETURN_TOO_LITTLE,
  VAT_RETURN_NOTHING,
  VAT_RETURN_USD_FCT,
  VAT_RETURN_OCTOBER,
  VAT_RETURN_Q3,
} from '../sample/vatReturn';
import { UNCLEAR } from '../sample/vatUnclear427';

const sheet = (ret: VatReturn) => h(VatReturnSheet, { ret });
/** Issue 455: named for two lines, and in no figure. Made up. */
const NAMED: VatReturn = {
  ...VAT_RETURN_OCTOBER,
  notFilled: VAT_RETURN_OCTOBER.notFilled.filter(
    ({ ids }) => !['37', '38'].includes(ids[0])
  ),
  namedFor: [
    {
      line: '37',
      amounts: [
        { period: '2026-08', amount: '300000.00' },
        { period: '2026-09', amount: '1250000.00' },
      ],
      undecided: true,
    },
    { line: '38', amounts: [{ period: '2026-07', amount: '50000.00' }] },
  ],
};
/** What goes by the return before (issue 427). */
const BY_CREDIT = ['22', '40a', '40', '41', '43'];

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

const across = (name: string, invoiceDate: string, vat: string) => ({
  count: 1,
  vat,
  net: `${Number(vat) * 10}.00`,
  currency: 'VND',
  sales: [
    {
      name,
      party: 'Khách Mẫu B',
      invoiceDate,
      delivered: '2026-10-30',
      vat,
      net: `${Number(vat) * 10}.00`,
    },
  ],
});

export default defineEntry({
  id: 'vat-return-sheet',
  title: 'VAT return 01/GTGT',
  group: 'Statements',
  source: 'VatReturnSheet.vue',
  about:
    'Vietnam’s VAT return 01/GTGT, a preview (issue 109): the form’s indicators [21]–[43] in its own order with their printed labels, the lines from a secondary source marked, what the books don’t tell, and the tie to 33311 and 1331 with each difference named by its entry.',
  states: [
    {
      id: 'contractors',
      kind: 'other',
      label: 'Bills of foreign contractors whose VAT is withheld (issue 298)',
      render: () => sheet(VAT_RETURN_CONTRACTORS),
    },
    {
      id: 'contractors-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          sheet(VAT_RETURN_CONTRACTORS)
        ),
    },
    {
      id: 'imports',
      kind: 'other',
      label: 'VAT paid at customs, which the return leaves out (issue 403)',
      render: () => sheet(VAT_RETURN_IMPORTS),
    },
    {
      id: 'imports-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          sheet(VAT_RETURN_IMPORTS)
        ),
    },
    {
      id: 'filed-later',
      kind: 'other',
      label: 'What no filed return has, by month and reason (issue 403)',
      render: () => sheet(VAT_RETURN_FILED_LATER),
    },
    {
      id: 'filed-later-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          sheet(VAT_RETURN_FILED_LATER)
        ),
    },
    {
      id: 'filed-higher',
      kind: 'other',
      label: 'A filed [37] and [38] higher than what Pacioli named (issue 403)',
      render: () => sheet(VAT_RETURN_FILED_HIGHER),
    },
    {
      id: 'filed-higher-vi',
      kind: 'other',
      label: 'That, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          sheet(VAT_RETURN_FILED_HIGHER)
        ),
    },
    {
      id: 'contractors-paid',
      kind: 'other',
      label: 'VAT withheld for foreign contractors in [24] (issue 397)',
      render: () => sheet(VAT_RETURN_CONTRACTORS_PAID),
    },
    {
      id: 'contractors-paid-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          sheet(VAT_RETURN_CONTRACTORS_PAID)
        ),
    },
    {
      id: 'contractors-tax-unpaid',
      kind: 'other',
      label: 'Contractors’ VAT in [24] that the books haven’t paid (issue 226)',
      render: () => sheet(VAT_RETURN_TAX_UNPAID),
    },
    {
      id: 'contractors-tax-days',
      kind: 'other',
      label: 'Paid in another period than it is deducted in, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          sheet(VAT_RETURN_TAX_DAYS)
        ),
    },
    {
      id: 'contractors-late',
      kind: 'other',
      label:
        'Foreign contractors changed after the last day to file (issue 298)',
      render: () => sheet(VAT_RETURN_CONTRACTORS_LATE),
    },
    {
      id: 'contractors-late-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          sheet(VAT_RETURN_CONTRACTORS_LATE)
        ),
    },
    {
      id: 'contractors-not-named',
      kind: 'other',
      label: 'Suppliers marked as foreign contractors, but none chosen',
      render: () => sheet(VAT_RETURN_CONTRACTORS_NOT_NAMED),
    },
    {
      id: 'contractors-carried',
      kind: 'other',
      label:
        'VAT withheld for foreign contractors: [22] was lower before, and entries that name nobody',
      render: () => sheet(VAT_RETURN_CARRIED),
    },
    {
      id: 'carried-from-the-books',
      kind: 'other',
      label:
        '[22] from the books: higher before, an entry that names nobody, VAT added for contractors, a refund',
      render: () => sheet(VAT_RETURN_CARRIED_IN),
    },
    {
      id: 'changed-long',
      kind: 'other',
      label:
        'Changed since earlier versions: twelve lines, both kinds, and an earlier period (issues 289, 291)',
      render: () => sheet(VAT_RETURN_CHANGED),
    },
    {
      id: 'changed-too-little',
      kind: 'other',
      label: 'Changed since earlier versions: a missed sale, nine lines',
      render: () => sheet(VAT_RETURN_TOO_LITTLE),
    },
    {
      id: 'unclear-427',
      kind: 'other',
      label: 'VAT below 33311 that can’t be told of old returns (427)',
      render: () =>
        sheet({ ...VAT_RETURN_OCTOBER, issues: UNCLEAR.unclear } as VatReturn),
    },
    {
      id: 'unclear-427-one',
      kind: 'other',
      label: 'One month alone: nothing is folded (427)',
      render: () =>
        sheet({
          ...VAT_RETURN_OCTOBER,
          issues: (UNCLEAR.unclear as VatReturn['issues']).slice(1),
        }),
    },
    {
      id: 'unclear-427-papers',
      kind: 'other',
      label: 'Papers one by one, also cancelled ones: no amount (427)',
      render: () =>
        sheet({ ...VAT_RETURN_OCTOBER, issues: UNCLEAR.papers } as VatReturn),
    },
    {
      id: 'late-444',
      kind: 'other',
      label: 'Entered late, and the corrected return may lack it (444)',
      render: () =>
        sheet({
          ...VAT_RETURN_OCTOBER,
          issues: (UNCLEAR.late as VatReturn['issues']).map((x) => ({
            ...x,
            periods: (x.periods as unknown[]).slice(0, 1),
            say: x.say?.slice(0, 4),
          })),
        } as VatReturn),
    },
    {
      id: 'unclear-427-wrong',
      kind: 'other',
      label: 'The same before July 2026, and a wrong [22] (427)',
      render: () =>
        sheet({ ...VAT_RETURN_OCTOBER, issues: UNCLEAR.wrong } as VatReturn),
    },
    {
      id: 'older-22',
      kind: 'other',
      label:
        'An earlier return was filed with the [22] of an older version (431)',
      render: () =>
        sheet({
          ...VAT_RETURN_OCTOBER,
          issues: [
            {
              code: 'FILED_WITH_OLDER_22',
              period: '2026-08',
              before: '4100000.00',
              now: '1100000.00',
              reasons: [{ why: 'twice', amount: '3000000.00' }],
              message: 'from the server',
            },
          ],
        }),
    },
    {
      id: 'old-below',
      kind: 'other',
      label:
        'After an old month with VAT below 33311: [22] goes by its return (427)',
      render: () =>
        sheet({
          ...VAT_RETURN_OCTOBER,
          indicators: VAT_RETURN_OCTOBER.indicators.map((i) =>
            BY_CREDIT.includes(i.id) ? { ...i, value: null } : i
          ),
          notFilled: [
            {
              ids: BY_CREDIT,
              below33311: true,
              period: '2026-09',
              why: 'from the server',
            },
          ],
        }),
    },
    {
      id: 'old-below-more',
      kind: 'other',
      label: 'The same with more old returns to record (427)',
      render: () =>
        sheet({
          ...VAT_RETURN_OCTOBER,
          indicators: VAT_RETURN_OCTOBER.indicators.map((i) =>
            BY_CREDIT.includes(i.id) ? { ...i, value: null } : i
          ),
          notFilled: [
            {
              ids: BY_CREDIT,
              below33311: true,
              period: '2026-08',
              more: 1,
              why: 'from the server',
            },
          ],
        }),
    },
    {
      id: 'by-returns',
      kind: 'other',
      label: '[22] by Pacioli’s own return for the month before (427)',
      render: () =>
        sheet({
          ...VAT_RETURN_OCTOBER,
          indicators: VAT_RETURN_OCTOBER.indicators.map((i) =>
            i.id === '22'
              ? {
                  ...i,
                  source: 'returns',
                  byReturns: { since: '2026-08', made: '2026-09' },
                }
              : i
          ),
        }),
    },
    {
      id: 'below-33311-old',
      kind: 'other',
      label: 'The old month itself, with VAT on 33311-01 and no record (427)',
      render: () =>
        sheet({
          ...VAT_RETURN_OCTOBER,
          below33311: {
            accounts: ['33311-01 - Thuế GTGT chi nhánh'],
            vat: '1200000.00',
            old: true,
          },
        }),
    },
    {
      id: 'usd-fct',
      kind: 'other',
      label:
        'Contractor payments in VND with a USD ledger and changed document rate',
      render: () => sheet(VAT_RETURN_USD_FCT),
    },
    {
      id: 'missing-vnd-rate',
      kind: 'other',
      label: 'Missing invoice VND rates: no partial return',
      render: () =>
        h(MissingVndRates, {
          owner: true,
          count: 52,
          kind: 'vat-return',
          period: '2026-Q3',
          documents: [
            ...Array.from({ length: 35 }, (_, i) => ({
              referenceType: 'SalesInvoice',
              referenceName: `SINV-SAMPLE-USD-${1001 + i}`,
            })),
            ...Array.from({ length: 17 }, (_, i) => ({
              referenceType: 'PurchaseInvoice',
              referenceName: `PINV-SAMPLE-USD-${1001 + i}`,
            })),
          ],
        }),
    },
    {
      id: 'usd-books',
      kind: 'other',
      label: 'VND form from USD books: document rates and a USD ledger check',
      render: () =>
        sheet({
          ...VAT_RETURN_OCTOBER,
          indicators: VAT_RETURN_OCTOBER.indicators.map((i) => {
            if (i.id === '22')
              return {
                ...i,
                value: '0.00',
                source: 'not stated: 0',
                fromLedger: undefined,
              };
            if (i.id === '40a' || i.id === '40')
              return { ...i, value: '5100000.00' };
            return i;
          }),
          notFilled: [
            { ids: ['22'], why: 'The prior filed VND return is needed.' },
            {
              ids: ['23', '24'],
              why: 'Contractor VAT requires the contractor details.',
            },
            ...VAT_RETURN_OCTOBER.notFilled,
          ],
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
          ledger: {
            ...VAT_RETURN_OCTOBER.ledger,
            currency: 'USD',
            outputVat: {
              ...VAT_RETURN_OCTOBER.ledger.outputVat,
              ledger: '409.45',
              declared28: '397.64',
              difference: '11.81',
            },
            inputVat: {
              ...VAT_RETURN_OCTOBER.ledger.inputVat,
              ledger: '196.85',
              declared24: '196.85',
              difference: '0.00',
            },
            differences: VAT_RETURN_OCTOBER.ledger.differences.map((d) => ({
              ...d,
              outputVat: '11.81',
              inputVat: '0.00',
            })),
          },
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
      id: 'cut-ended',
      kind: 'other',
      label:
        '8% invoices dated after that rate ended: a bill to check, a sale kept at 8%',
      render: () =>
        sheet({
          ...VAT_RETURN_OCTOBER,
          vatCut: {
            invoices: [
              {
                schemaName: 'PurchaseInvoice',
                name: 'PINV-1031',
                party: 'Công ty Mẫu A',
                invoiceDate: '2027-01-04',
                ended: true,
              },
              {
                schemaName: 'SalesInvoice',
                name: 'SINV-1066',
                party: 'Khách Mẫu B',
                invoiceDate: '2027-01-05',
                ended: false,
              },
            ],
          },
        }),
    },
    {
      id: 'across-periods',
      kind: 'other',
      label:
        'Sales delivered in one period and invoiced in another, and goods without an invoice (issue 258)',
      render: () =>
        sheet({
          ...VAT_RETURN_OCTOBER,
          salesAcross: {
            invoicedLater: across('SINV-1071', '2026-11-03', '1250000.00'),
            deliveredEarlier: across('SINV-1044', '2026-10-02', '400000.00'),
            notInvoiced: {
              count: 1,
              shipments: [
                { name: 'SHPM-1019', party: 'Khách Mẫu B', date: '2026-10-30' },
              ],
            },
            message: '',
          },
        }),
    },
    {
      id: 'named',
      kind: 'other',
      label: 'Named for [37] and [38], and in no figure yet (issue 455)',
      render: () => sheet(NAMED),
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
