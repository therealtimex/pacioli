import { h } from 'vue';
import InvoiceNowConfirmForm from '../../src/components/InvoiceNowConfirmForm.vue';
import type { OlderIdentityView } from '../../src/lib/invoiceNowConfirm';
import { confirmKept } from '../../src/lib/invoiceNowConfirm';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';
import {
  OI_BOTH,
  OI_EMPTY,
  OI_MANY,
  OI_SUPPLIER,
  olderIdentityAnswer,
  SG_COMPANY,
} from '../sample/invoiceNowConfirm';

type Step = string | [string, string];
const OWNER = { ...SIGNED_IN.owner, companyView: SG_COMPANY };
const REASON: Step = [
  '[data-test=inc-reason]',
  'Checked against the original invoices in the 2026 file (sample)',
];
const BUSINESS: Step[] = [
  '[data-test=inc-choice-business]',
  ['[data-test=inc-number]', '202612345A'],
];
/** Task gstn piece 2: the customer's GST number typed, as on the invoice. */
const GST: Step = ['[data-test=inc-gst]', 'm21234567k'];

/**
 * A state whose list changes once Confirm is pressed (saved, or refused
 * because someone else got there): `before` until then, `after` from then
 * on. Made afresh for each draw of the state, so two draws (the strip, All
 * states) never share a press (Product/UX as-built S3-5: a shared counter
 * of reads handed one draw's "after" to another).
 */
const flow =
  (
    before: OlderIdentityView,
    after: OlderIdentityView,
    save: unknown
  ): (() => Answers) =>
  () => {
    let pressed = false;
    return {
      view: () => olderIdentityAnswer(pressed ? after : before) as never,
      setApprovalSettings: () => {
        pressed = true;
        return save as never;
      },
    };
  };

const page =
  (
    a: Answers | (() => Answers),
    o: { act?: Step[]; lang?: 'vi' | 'pl'; party?: string } = {}
  ) =>
  () => {
    // Each state starts with nothing kept from an earlier one.
    confirmKept.clear();
    const answers = typeof a === 'function' ? a() : a;
    return as({ ...OWNER, lang: o.lang }, () =>
      answered(answers, () =>
        steps(o.act ?? [], () =>
          h(InvoiceNowConfirmForm, { party: o.party ?? 'sample' })
        )
      )
    );
  };

const SAVED = (count: number, isIndividual = false, gst?: string) => ({
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0120',
  invoiceNowLegacyIdentityRequest: {
    changed: true,
    actionId: 'APA-0120',
    confirmed: [],
    identity: {
      legalRegistrationNumber: isIndividual ? null : '202612345A',
      isIndividual,
    },
    ...(gst ? { gstRegistrationNumber: gst } : {}),
  },
  count,
});

/** OI_BOTH less its first two sales: confirmed by someone else meanwhile. */
const OI_BOTH_LESS: OlderIdentityView = {
  ...OI_BOTH,
  documents: OI_BOTH.documents.slice(2),
  documentsToList: OI_BOTH.documentsToList - 2,
};
/** Nothing left for the customer and supplier. */
const OI_BOTH_EMPTY: OlderIdentityView = {
  ...OI_BOTH,
  documents: [],
  documentsToList: 0,
};
/** What is left after confirming all but the purchases. */
const OI_PURCHASES_LEFT: OlderIdentityView = {
  ...OI_BOTH,
  documents: OI_BOTH.documents.filter((d) => d.side === 'purchase'),
  documentsToList: 4,
};
const UNTICK_PURCHASES: Step[] = [
  '[data-test=inc-show-all]',
  ...OI_BOTH.documents
    .map((d, i) => (d.side === 'purchase' ? `#inc-doc-${i}` : ''))
    .filter(Boolean),
];

export default defineEntry({
  id: 'invoice-now-confirm',
  title: 'Confirm older invoices’ UEN (Singapore)',
  group: 'Statements',
  source: 'InvoiceNowConfirmForm.vue',
  about:
    'Issue 120, task inf0 piece 2: the owner confirms the UEN on one party’s older invoices (posted before Pacioli kept it), from the original invoice, once and for good. Opened from the GST F5 return’s “Confirm older UENs” rows. Both sides on one page, ten rows then Show all, all ticked; a business with its number or an individual; a reason; the line above Confirm says what will be stored. At most 200 at once. The owner’s only. Here the reads and the save are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'A customer and supplier: 13 documents (a credit note, one in USD), nothing chosen yet',
      render: page({ view: olderIdentityAnswer(OI_BOTH) as never }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'The first document’s tick, focused (keyboard from the header)',
      render: page({ view: olderIdentityAnswer(OI_BOTH) as never }),
      focus: '#inc-doc-0',
    },
    {
      id: 'filled',
      kind: 'other',
      label:
        'A business chosen, its UEN and a reason typed: the line above Confirm',
      render: page(
        { view: olderIdentityAnswer(OI_BOTH) as never },
        { act: [...BUSINESS, REASON] }
      ),
    },
    {
      id: 'gst',
      kind: 'other',
      label:
        'gstn: a business, its UEN and the customer’s GST number typed: stored on the sales only, the line above Confirm says so',
      render: page(
        { view: olderIdentityAnswer(OI_BOTH) as never },
        { act: [...BUSINESS, GST, REASON] }
      ),
    },
    {
      id: 'gst-refused',
      kind: 'other',
      label:
        'gstn: the GST number refused by the server, the error at its field',
      render: page(
        flow(
          OI_BOTH,
          OI_BOTH,
          refused(
            400,
            'VALIDATION_ERROR',
            'invoiceNowLegacyIdentity.gstRegistrationNumber: must be at most 20 characters',
            { field: 'invoiceNowLegacyIdentity.gstRegistrationNumber' }
          )
        ),
        { act: [...BUSINESS, GST, REASON, '[data-test=inc-confirm]'] }
      ),
    },
    {
      id: 'done-gst',
      kind: 'other',
      label:
        'gstn: confirmed with the GST number, nothing left: the UEN on all, the GST number on the sales',
      render: page(
        flow(OI_BOTH, OI_BOTH_EMPTY, SAVED(13, false, 'M21234567K')),
        {
          act: [...BUSINESS, GST, REASON, '[data-test=inc-confirm]'],
        }
      ),
    },
    {
      id: 'individual',
      kind: 'other',
      label: 'A supplier only, an individual chosen (the purchases’ help)',
      render: page(
        { view: olderIdentityAnswer(OI_SUPPLIER) as never },
        { act: ['[data-test=inc-choice-individual]', REASON] }
      ),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Confirm with nothing chosen: each error at its field',
      render: page(
        { view: olderIdentityAnswer(OI_BOTH) as never },
        { act: ['[data-test=inc-confirm]'] }
      ),
    },
    {
      id: 'no-number',
      kind: 'other',
      label: 'A business chosen, no number',
      render: page(
        { view: olderIdentityAnswer(OI_BOTH) as never },
        {
          act: [
            '[data-test=inc-choice-business]',
            REASON,
            '[data-test=inc-confirm]',
          ],
        }
      ),
    },
    {
      id: 'gone',
      kind: 'other',
      label:
        'Two confirmed meanwhile (S2-1): the list read again, the two named, the entries kept',
      render: page(
        flow(
          OI_BOTH,
          OI_BOTH_LESS,
          refused(
            422,
            'BUSINESS_RULE_VIOLATION',
            'documents: SINV-1001: choose a posted invoice of this party without a legal identity or prepared file.',
            { field: 'invoiceNowLegacyIdentity.documents' }
          )
        ),
        { act: [...BUSINESS, REASON, '[data-test=inc-confirm]'] }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'Over 200 (S2-2): the oldest 200, 37 after them; a long party name; an individual on the party now',
      render: page({ view: olderIdentityAnswer(OI_MANY) as never }),
    },
    {
      id: 'done-some-left',
      kind: 'other',
      label:
        'Confirmed, the purchases left out: still listed, still unticked, the entries kept',
      render: page(flow(OI_BOTH, OI_PURCHASES_LEFT, SAVED(9)), {
        act: [
          ...UNTICK_PURCHASES,
          ...BUSINESS,
          REASON,
          '[data-test=inc-confirm]',
        ],
      }),
    },
    {
      id: 'done',
      kind: 'other',
      label: 'Confirmed, nothing left: Back to the GST F5 return',
      render: page(flow(OI_SUPPLIER, OI_EMPTY, SAVED(3, true)), {
        act: [
          '[data-test=inc-choice-individual]',
          REASON,
          '[data-test=inc-confirm]',
        ],
      }),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'Nothing left to confirm for the party',
      render: page({ view: olderIdentityAnswer(OI_EMPTY) as never }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Reading the party’s documents',
      render: page({ view: WAITING }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, filled',
      render: page(
        { view: olderIdentityAnswer(OI_BOTH) as never },
        { act: [...BUSINESS, GST, REASON], lang: 'vi' }
      ),
    },
    {
      id: 'pl-gst',
      kind: 'other',
      label:
        'gstn: in Polish, the GST number typed with hyphens: the numbers read whole (Product/UX S3-1)',
      render: page(
        {
          view: olderIdentityAnswer({
            ...OI_BOTH,
            gstNumber: 'M2-1234567-K',
          }) as never,
        },
        {
          act: [...BUSINESS, ['[data-test=inc-gst]', 'm2-1234567-k'], REASON],
          lang: 'pl',
        }
      ),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish, the errors',
      render: page(
        { view: olderIdentityAnswer(OI_BOTH) as never },
        { act: ['[data-test=inc-confirm]'], lang: 'pl' }
      ),
    },
  ],
  notApplicable: {
    disabled:
      'Only the owner opens this page; nothing on it is turned off (Confirm says what is missing at each field).',
  },
});
