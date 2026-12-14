/**
 * Issue 120, InvoiceNow slice 1: the shared, pure field check
 * (agent-tools/sgInvoiceNow/readiness.ts) and the read-only tool
 * check_invoicenow_readiness (agent-tools/tools/sgInvoiceNowReadiness.ts).
 *
 * The pure check, on data built here: each company, party, document and
 * line lack; the scope by code, a mixed document, the counted rule; the
 * till and simplified exceptions.
 *
 * The tool, on a synthetic Singapore company on its own chart, for
 * 2026-04-01..2026-06-30. Set up with a GST registration number but no
 * UEN yet, and no company address until two sales are posted.
 * Sales:
 * - S0 SR 2000 to the addressed customer, posted before the company had an
 *   address: its snapshot keeps none (COMPANY_NO_ADDRESS, fixed);
 * - S0b SR 1200 to the customer with no address, posted then too: neither
 *   snapshot set, so the addresses are read as they are now
 *   (PARTY_NO_ADDRESS, not fixed);
 * - S1 SR 1500, S3 ES33 100, S5 SR 50 + OS 20 (in scope whole) to the
 *   addressed customer: nothing lacking of their own;
 * - S2 ZR 2000 and S10 SR 1000 (S$1,090: not simplified) to the customer
 *   with no address (PARTY_NO_ADDRESS, fixed);
 * - S4 OS 70 only: out of scope;
 * - S6 SR 100 + a line with no code (LINE_NO_GST_CODE, line 2): in scope;
 * - S7 a line with no code only, S13 a line on the owner's own template:
 *   uncoded;
 * - S8 a till sale SR 1500 and S9 SR 500 (S$545, a simplified tax
 *   invoice) to the customer with no address: no party lacks;
 * - S11 SR 100 in USD at 1.35 to an addressed overseas customer;
 * - S12 a credit note returning one of S1's units;
 * - a cancelled SR 400 and a draft SR 777 (not counted); an SR 800 dated
 *   2026-07-01 (outside the period).
 * Purchases: P1 TX 600 and P3 TXCA 1000 from the registered supplier; P2
 * ZP 300 from the supplier with no GST number (SUPPLIER_NO_GST_NUMBER);
 * P4 EP 40, P5 OP 30, P6 NR 20, P7 ME 5000 and P8 EP 10 + NR 5 (out of
 * scope, P8 under both reasons).
 *
 * #120 L23, InvoiceNow's date floor: an October to December 2025 quarter
 * with two October sales (one with no stored identity, one SRCA-S with no
 * number) and their two November counterparts, 1 November's on the
 * floor's day: read from 1 November and said so; a period ending 31
 * October refused; the owner's page to confirm an older UEN agrees.
 *
 * All names, numbers and figures are made up (shared rule 9).
 */
import fs from 'fs';
import path from 'path';
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import { ModelNameEnum } from 'models/types';
import { SG_GST_PURCHASE_CODES, SG_GST_SALES_CODES } from 'regional/sg';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { handleApprovalsRequest } from '../approverHttp';
import {
  olderIdentityOf,
  OLDER_IDENTITY_FROM,
} from '../invoiceNowOlderIdentity';
import { WHOLE } from '../decimal';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { AGENT_TOOLS } from '../registry';
import {
  checkInvoiceNowDocument,
  InvoiceNowAddress,
  InvoiceNowDocument,
  invoiceNowCompanyLacks,
  invoiceNowCounted,
  invoiceNowCredits,
  invoiceNowLacks,
  invoiceNowLineScope,
  invoiceNowNeedsCorrection,
  invoiceNowReversedText,
  invoiceNowScope,
  INVOICENOW_FROM,
  INVOICENOW_IN_SCOPE,
  INVOICENOW_NOT_YET,
  INVOICENOW_OUT_OF_SCOPE,
} from '../sgInvoiceNow/readiness';
import {
  invoiceNowCustomerAccountingText,
  invoiceNowDocumentOf,
  InvoiceNowFileLine,
  invoiceNowRateMismatches,
} from '../sgInvoiceNow/document';
import { invoiceNowCompanyLacksForFiles } from '../sgInvoiceNow/prepare';
import { PEPPOL_ID_SHAPE } from '../tools/invoiceNowStored';
import { GST_F5_INVOICENOW } from '../tools/sgGstF5';
import {
  INVOICENOW_CUSTOMER_EXCEPTION_WHY,
  INVOICENOW_READINESS_NOTE,
} from '../tools/sgInvoiceNowReadiness';
import { asBeforeGstn, submitAsBeforeGstn } from './sgBeforeGstn';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOOL = 'check_invoicenow_readiness';
const GST_NO = 'M91234567X';
const UEN = '202612345K';
const PEPPOL_ID = '0195:SGUEN202612345K';
const PARTY_UEN = '202698765B';
const DOC_UUID = '00000000-0000-4000-8000-000000000120';
const ITEM = 'Sample Consulting (synthetic)';
const CUSTOMER = 'Sample Customer Pte. Ltd.';
const NO_ADDRESS = 'Sample Walk-in (synthetic)';
const USD_CUSTOMER = 'Sample Overseas Inc. (synthetic)';
const SUPPLIER = 'Sample Supplier Pte. Ltd.';
const UNREGISTERED = 'Sample Unregistered Supplier (synthetic)';
const OWN_ZERO = 'Zero (owner’s own, synthetic)';
const ADDRESS: InvoiceNowAddress = {
  addressLine1: '1 Sample Street',
  postalCode: '000001',
  country: 'Singapore',
};

/* ------------------------------------------------------------------ */
/* The pure check                                                      */
/* ------------------------------------------------------------------ */

function data(over: Partial<InvoiceNowDocument> = {}): InvoiceNowDocument {
  return {
    side: 'sales',
    isReturn: false,
    draft: false,
    currency: 'SGD',
    exchangeRate: 1,
    documentUuid: DOC_UUID,
    company: {
      gstRegistrationNumber: GST_NO,
      uen: UEN,
      peppolId: PEPPOL_ID,
      address: { ...ADDRESS },
      addressFixed: true,
    },
    party: {
      name: CUSTOMER,
      address: { ...ADDRESS },
      addressFixed: true,
      gstRegistrationNumber: null,
      legalIdentity: {
        legalRegistrationNumber: PARTY_UEN,
        isIndividual: false,
      },
    },
    lines: [
      {
        line: 1,
        item: ITEM,
        description: null,
        code: 'SR',
        price: 100,
        quantity: 1,
        unit: 'Unit',
        unitCode: 'C62',
      },
    ],
    customerException: null,
    ...over,
  };
}
const codesOf = (d: InvoiceNowDocument) =>
  invoiceNowLacks(d).map((l) => l.code);
const line = (
  n: number,
  code: string | null,
  more: Partial<InvoiceNowDocument['lines'][number]> = {}
) => ({
  line: n,
  item: ITEM,
  description: null,
  code,
  price: 100,
  quantity: 1,
  unit: 'Unit',
  unitCode: 'C62',
  ...more,
});

/** #120 L30 (B2 step 3): the way out of a number nothing reaches. */
const NOT_SIGNED_WAY =
  'Correct it with a credit note and a new invoice, which signs the customer’s number when it is posted; for a credit note, ask the accountant how to correct it.';

test('pure: a complete SR sale is in scope and lacks nothing', (t) => {
  t.deepEqual(checkInvoiceNowDocument(data()), {
    scope: { kind: 'in' },
    lacks: [],
  });
  t.end();
});

test('pure: every company lack, each with its code and way out', (t) => {
  const c = data().company;
  t.deepEqual(
    invoiceNowCompanyLacks({ ...c, gstRegistrationNumber: null }).map((l) => [
      l.code,
      l.level,
    ]),
    [['COMPANY_NO_GST_NUMBER', 'company']]
  );
  t.deepEqual(
    invoiceNowCompanyLacks({ ...c, uen: '  ' }).map((l) => l.code),
    ['COMPANY_NO_UEN'],
    'a blank UEN is none'
  );
  t.deepEqual(
    invoiceNowCompanyLacks({ ...c, address: null }).map((l) => l.code),
    ['COMPANY_NO_ADDRESS'],
    'no address at all: one lack'
  );
  t.deepEqual(
    invoiceNowCompanyLacks({
      ...c,
      address: { addressLine1: null, postalCode: null, country: null },
    }).map((l) => l.code),
    ['COMPANY_NO_ADDRESS_LINE', 'COMPANY_NO_POSTAL_CODE', 'COMPANY_NO_COUNTRY'],
    'each missing part of an address'
  );
  for (const [field, code] of [
    ['addressLine1', 'COMPANY_NO_ADDRESS_LINE'],
    ['postalCode', 'COMPANY_NO_POSTAL_CODE'],
    ['country', 'COMPANY_NO_COUNTRY'],
  ] as const)
    t.deepEqual(
      codesOf(
        data({ company: { ...c, address: { ...ADDRESS, [field]: '' } } })
      ),
      [code],
      `${code} on a document`
    );
  const [gst] = invoiceNowCompanyLacks({ ...c, gstRegistrationNumber: null });
  t.ok(gst.text.includes('Settings'), 'the GST number: the owner, in Settings');
  const [now] = invoiceNowCompanyLacks({
    ...c,
    address: null,
    addressFixed: false,
  });
  t.ok(
    now.text.endsWith('Add it with set_company_contact.') && !now.fixed,
    'the company as it stands: add it with set_company_contact'
  );
  const [kept] = invoiceNowLacks(
    data({ company: { ...c, address: null, addressFixed: true } })
  );
  t.ok(
    kept.fixed &&
      kept.text.includes('keeps the address it was posted with') &&
      kept.text.includes('credit note and a new invoice'),
    'a posted snapshot without it: fixed, corrected with a credit note and a new invoice'
  );
  t.end();
});

test('pure: every party lack, the snapshot rule and the supplier’s GST number on a purchase only', (t) => {
  const p = data().party;
  t.deepEqual(
    codesOf(data({ party: { ...p, name: null } })),
    ['PARTY_NO_NAME'],
    'no customer named'
  );
  t.deepEqual(codesOf(data({ party: { ...p, address: null } })), [
    'PARTY_NO_ADDRESS',
  ]);
  for (const [field, code] of [
    ['addressLine1', 'PARTY_NO_ADDRESS_LINE'],
    ['postalCode', 'PARTY_NO_POSTAL_CODE'],
    ['country', 'PARTY_NO_COUNTRY'],
  ] as const)
    t.deepEqual(
      codesOf(
        data({ party: { ...p, address: { ...ADDRESS, [field]: null } } })
      ),
      [code],
      code
    );
  const [fixed] = invoiceNowLacks(data({ party: { ...p, address: null } }));
  t.ok(
    fixed.fixed &&
      fixed.level === 'party' &&
      fixed.text.includes(`The customer ${CUSTOMER} has no address`) &&
      fixed.text.includes('set_party_contact for later documents'),
    'posted with the snapshot: fixed'
  );
  const [live] = invoiceNowLacks(
    data({ party: { ...p, address: null, addressFixed: false } })
  );
  t.ok(
    !live.fixed && live.text.endsWith('Add it with set_party_contact.'),
    'read as it is now: add it'
  );
  const purchase = data({
    side: 'purchase',
    lines: [line(1, 'TX')],
    party: { ...p, name: SUPPLIER },
  });
  t.deepEqual(
    codesOf(purchase),
    ['SUPPLIER_NO_GST_NUMBER'],
    'a purchase from a supplier with no GST registration number'
  );
  t.ok(
    invoiceNowLacks(purchase)[0].text.includes(
      'set_party_gst_registration_number'
    ),
    'its way out names set_party_gst_registration_number'
  );
  t.deepEqual(
    codesOf({
      ...purchase,
      party: { ...purchase.party, gstRegistrationNumber: GST_NO },
    }),
    [],
    'with the number: nothing'
  );
  t.deepEqual(
    codesOf(data({ party: { ...p, gstRegistrationNumber: null } })),
    [],
    'a sale’s customer needs no GST number [S15 6.10]'
  );
  t.end();
});

test('pure: line and document lacks', (t) => {
  t.deepEqual(
    invoiceNowLacks(data({ lines: [line(1, 'SR'), line(2, null)] })).map(
      (l) => [l.code, l.lines]
    ),
    [['LINE_NO_GST_CODE', [2]]],
    'an uncoded line beside an SR line'
  );
  t.deepEqual(
    invoiceNowLacks(
      data({ lines: [line(1, 'SR'), line(2, OWN_ZERO), line(3, 'TX')] })
    ).map((l) => [l.code, l.lines]),
    [['LINE_NOT_SG_GST_CODE', [2, 3]]],
    'another template, and the other side’s code'
  );
  t.deepEqual(
    invoiceNowLacks(
      data({ lines: [line(1, 'SR', { item: null, description: '  ' })] })
    ).map((l) => [l.code, l.lines]),
    [['LINE_NO_ITEM_NAME', [1]]],
    'no item name'
  );
  t.deepEqual(
    codesOf(
      data({ lines: [line(1, 'SR', { item: null, description: 'Advice' })] })
    ),
    [],
    'a description is a name'
  );
  t.deepEqual(
    invoiceNowLacks(
      data({
        lines: [
          line(1, 'SR'),
          line(2, 'SR', { price: -5 }),
          line(3, 'SR', { quantity: -1 }),
        ],
      })
    ).map((l) => [l.code, l.lines]),
    [['LINE_NEGATIVE_ON_INVOICE', [2, 3]]],
    'a negative price or quantity on an invoice'
  );
  t.deepEqual(
    codesOf(data({ isReturn: true, lines: [line(1, 'SR', { quantity: -1 })] })),
    [],
    'a credit note’s negative quantity is no lack, nor is its reason'
  );
  t.deepEqual(
    invoiceNowLacks(data({ currency: 'USD', exchangeRate: null })).map((l) => [
      l.code,
      l.level,
    ]),
    [['DOCUMENT_NO_EXCHANGE_RATE', 'document']],
    'a USD invoice without an exchange rate'
  );
  t.deepEqual(
    codesOf(data({ currency: 'USD', exchangeRate: 0 })),
    ['DOCUMENT_NO_EXCHANGE_RATE'],
    'a rate of 0 is none'
  );
  t.deepEqual(
    codesOf(data({ currency: 'USD', exchangeRate: 1.35 })),
    [],
    'with its rate: nothing'
  );
  t.deepEqual(
    codesOf(data({ currency: 'SGD', exchangeRate: null })),
    [],
    'SGD needs no rate'
  );
  const draft = invoiceNowLacks(
    data({ draft: true, lines: [line(1, 'SR'), line(2, null)] })
  )[0];
  t.ok(
    draft.text.endsWith('Give it its code before posting.'),
    'a draft: code it before posting'
  );
  const posted = invoiceNowLacks(
    data({ side: 'purchase', lines: [line(1, 'TX'), line(2, null)] })
  ).find((l) => l.code === 'LINE_NO_GST_CODE')!;
  t.ok(
    posted.text.includes('a debit note and a new purchase invoice'),
    'a posted purchase: a debit note and a new purchase invoice'
  );
  t.end();
});

test('pure: the scope by code, a mixed document whole, an uncoded one, the counted rule', (t) => {
  for (const code of ['SR', 'SRLVG', 'SRCA-S', 'ZR', 'ES33', 'ESN33'])
    t.deepEqual(invoiceNowScope('sales', [code]), { kind: 'in' }, `${code} in`);
  for (const code of ['TX', 'TXCA', 'ZP'])
    t.deepEqual(
      invoiceNowScope('purchase', [code]),
      { kind: 'in' },
      `${code} in`
    );
  const out: [string, 'sales' | 'purchase', string][] = [
    ['OS', 'sales', 'OUT_OF_SCOPE_SUPPLY'],
    ['SRRC', 'sales', 'REVERSE_CHARGE'],
    ['TXRC-TS', 'purchase', 'REVERSE_CHARGE'],
    ['EP', 'purchase', 'EXEMPT_PURCHASE'],
    ['OP', 'purchase', 'OUT_OF_SCOPE_PURCHASE'],
    ['NR', 'purchase', 'NON_REGISTERED_SUPPLIER'],
    ['BL', 'purchase', 'BLOCKED_INPUT_TAX'],
    ['ME', 'purchase', 'IMPORT_PERMIT'],
  ];
  for (const [code, side, reason] of out)
    t.deepEqual(
      invoiceNowScope(side, [code]),
      { kind: 'out', reasons: [reason] },
      `${code} out: ${reason}`
    );
  t.deepEqual(
    invoiceNowScope('sales', ['SR', 'OS']),
    { kind: 'in' },
    'SR + OS: in scope whole [S15 7.4]'
  );
  t.deepEqual(
    invoiceNowScope('purchase', ['NR', 'EP', 'NR']),
    { kind: 'out', reasons: ['EXEMPT_PURCHASE', 'NON_REGISTERED_SUPPLIER'] },
    'two reasons, each once, in order'
  );
  t.deepEqual(invoiceNowScope('sales', ['OS', null]), { kind: 'uncoded' });
  t.deepEqual(invoiceNowScope('sales', ['SR', null]), { kind: 'in' });
  t.deepEqual(
    invoiceNowScope('sales', ['TX']),
    { kind: 'uncoded' },
    'the other side’s code is no code here'
  );
  t.deepEqual(invoiceNowScope('sales', [OWN_ZERO]), { kind: 'uncoded' });
  t.deepEqual(invoiceNowLineScope('purchase', 'OS'), { kind: 'uncoded' });
  t.deepEqual(
    invoiceNowLacks(
      data({
        lines: [line(1, 'OS', { price: -1 })],
        party: { ...data().party, address: null },
      })
    ),
    [],
    'an out-of-scope document lacks nothing'
  );
  t.deepEqual(
    [
      invoiceNowCounted({ submitted: true, cancelled: false }),
      invoiceNowCounted({ submitted: false, cancelled: false }),
      invoiceNowCounted({ submitted: true, cancelled: true }),
    ],
    ['counted', 'draft', 'cancelled'],
    'only a submitted, not cancelled document counts'
  );
  // Every code a Singapore document takes is placed, so a code added to
  // regional/sg.ts's lists (SG9b's TXCA, TXRC-TS) needs no change here.
  const placed = (side: 'sales' | 'purchase', code: string) =>
    INVOICENOW_IN_SCOPE[side].includes(code) ||
    code in INVOICENOW_OUT_OF_SCOPE[side];
  t.deepEqual(
    [
      ...SG_GST_SALES_CODES.filter((c) => !placed('sales', c)),
      ...SG_GST_PURCHASE_CODES.filter((c) => !placed('purchase', c)),
    ],
    [],
    'every Singapore code is in or out'
  );
  t.end();
});

test('pure: a till sale skips the party’s lacks; the company’s stay', (t) => {
  const bare = {
    ...data().party,
    name: null,
    address: null,
  };
  t.deepEqual(
    codesOf(data({ party: bare })),
    ['PARTY_NO_NAME'],
    'without the exception'
  );
  t.deepEqual(codesOf(data({ party: { ...bare, name: CUSTOMER } })), [
    'PARTY_NO_ADDRESS',
  ]);
  for (const customerException of ['till'] as const) {
    t.deepEqual(
      codesOf(data({ party: { ...bare, name: CUSTOMER }, customerException })),
      [],
      `${customerException}: no party lack`
    );
    t.deepEqual(
      codesOf(
        data({
          party: bare,
          customerException,
          company: { ...data().company, uen: null },
        })
      ),
      ['COMPANY_NO_UEN'],
      `${customerException}: the company’s lacks stay`
    );
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* In1c: in2a's stored data, in the pure check                          */
/* ------------------------------------------------------------------ */

test('pure, in1c: the party’s legal identity from the snapshot: a number, an individual, neither, none', (t) => {
  const p = data().party;
  const id = (
    legalRegistrationNumber: string | null,
    isIndividual = false
  ) => ({ legalRegistrationNumber, isIndividual });
  t.deepEqual(codesOf(data()), [], 'a number: no lack');
  t.deepEqual(
    codesOf(data({ party: { ...p, legalIdentity: id('US-SAMPLE-0001') } })),
    [],
    'an overseas registration number counts'
  );
  t.deepEqual(
    codesOf(data({ party: { ...p, legalIdentity: id(null, true) } })),
    [],
    'an individual files NA: no lack'
  );
  t.deepEqual(
    codesOf(
      data({ party: { ...p, address: null, legalIdentity: id(null, true) } })
    ),
    [],
    'an individual customer’s address isn’t asked for either [S15 9.7]'
  );
  const purchase = (over: Partial<InvoiceNowDocument['party']>) =>
    data({
      side: 'purchase',
      lines: [line(1, 'TX')],
      party: { ...p, name: SUPPLIER, gstRegistrationNumber: GST_NO, ...over },
    });
  t.deepEqual(
    codesOf(purchase({ address: null, legalIdentity: id(null, true) })),
    ['PARTY_NO_ADDRESS'],
    'an individual supplier lacks no UEN, but its address is still asked for'
  );

  const [neither] = invoiceNowLacks(
    data({ party: { ...p, legalIdentity: id(null) } })
  );
  t.deepEqual(
    [neither.code, neither.level, neither.fixed, neither.lines],
    ['PARTY_NO_LEGAL_ID', 'party', true, []],
    'neither: posted without it, fixed'
  );
  t.ok(
    neither.text.includes('IBT-047, IRASC5-034') &&
      neither.text.includes('"NA" for an individual') &&
      neither.text.includes('set_party_legal_identity for later documents') &&
      neither.text.includes('credit note and a new invoice'),
    'the buyer’s UEN on a sale, cited; the way out is a correction'
  );
  const [supplier] = invoiceNowLacks(purchase({ legalIdentity: id('  ') }));
  t.ok(
    supplier.code === 'PARTY_NO_LEGAL_ID' &&
      supplier.fixed &&
      supplier.text.includes(`The supplier ${SUPPLIER}`) &&
      supplier.text.includes('IBT-030') &&
      supplier.text.includes('debit note and a new purchase invoice'),
    'the supplier on a purchase (a blank number is none): the seller’s UEN, cited'
  );
  const [draft] = invoiceNowLacks(
    data({ draft: true, party: { ...p, legalIdentity: id(null) } })
  );
  t.ok(
    draft.code === 'PARTY_NO_LEGAL_ID' &&
      !draft.fixed &&
      draft.text.endsWith(
        'Add it with set_party_legal_identity before posting.'
      ),
    'a draft: added before posting, not fixed'
  );

  const [none] = invoiceNowLacks(
    data({ party: { ...p, legalIdentity: null } })
  );
  t.deepEqual(
    [none.code, none.level, none.fixed],
    ['PARTY_LEGAL_ID_NOT_CONFIRMED', 'party', false],
    'no snapshot: not confirmed, not fixed'
  );
  t.ok(
    none.text.includes(
      'The owner confirms the identity on the original invoice'
    ) &&
      none.text.includes('invoiceNowLegacyIdentity') &&
      none.text.includes('an agent can’t') &&
      none.text.includes('It needs no correction.') &&
      !none.text.includes('set_party_legal_identity') &&
      !none.text.includes('credit note'),
    'the owner’s one-time confirmation, not an agent’s tool, not a correction'
  );
  t.deepEqual(
    codesOf(
      data({ party: { ...p, legalIdentity: null }, customerException: 'till' })
    ),
    [],
    'a till sale skips it'
  );
  t.deepEqual(
    codesOf(
      data({
        party: { ...p, legalIdentity: id(null) },
        customerException: 'till',
      })
    ),
    [],
    'a till sale skips it, posted without one too'
  );
  t.deepEqual(
    codesOf(data({ party: { ...p, name: null, legalIdentity: null } })),
    ['PARTY_NO_NAME'],
    'no party named: only that'
  );
  t.end();
});

test('pure, in1c: the company’s Peppol ID, the document UUID, the unit codes', (t) => {
  const c = data().company;
  const [peppol] = invoiceNowCompanyLacks({ ...c, peppolId: ' ' });
  t.deepEqual(
    [peppol.code, peppol.level, peppol.fixed],
    ['COMPANY_NO_PEPPOL_ID', 'company', false],
    'no Peppol ID: a company lack'
  );
  t.ok(
    peppol.text.includes('IBT-034') &&
      peppol.text.includes('IBT-049') &&
      peppol.text.includes('set_company_peppol_id') &&
      peppol.text.includes('0195:SGUEN<UEN>') &&
      peppol.text.includes('0195:SGUEN202612345A') &&
      !peppol.text.includes('such as 0195:)'),
    'both sides need it; the agent sets it, IMDA’s format with an example, not a bare scheme'
  );
  t.deepEqual(
    codesOf(
      data({
        side: 'purchase',
        lines: [line(1, 'TX')],
        company: { ...c, peppolId: null },
        party: { ...data().party, gstRegistrationNumber: GST_NO },
      })
    ),
    ['COMPANY_NO_PEPPOL_ID'],
    'on a purchase too'
  );
  t.deepEqual(
    codesOf(
      data({ company: { ...c, peppolId: null }, customerException: 'till' })
    ),
    ['COMPANY_NO_PEPPOL_ID'],
    'on a till sale too'
  );

  const [uuid] = invoiceNowLacks(data({ documentUuid: '' }));
  t.deepEqual(
    [uuid.code, uuid.level, uuid.fixed],
    ['DOCUMENT_NO_UUID', 'document', true],
    'a posted document without its UUID: fixed'
  );
  t.ok(
    uuid.text.includes('report it as a fault in Pacioli') &&
      uuid.text.includes('IRASC5-008') &&
      !uuid.text.includes('credit note'),
    'it says to report it, not how to fix it'
  );
  t.deepEqual(
    invoiceNowLacks(
      data({
        side: 'purchase',
        lines: [line(1, 'TX')],
        party: { ...data().party, gstRegistrationNumber: GST_NO },
        documentUuid: ' ',
      })
    ).map((l) => [l.code, l.level, l.fixed]),
    [['DOCUMENT_NO_UUID', 'document', true]],
    'a posted purchase without its UUID too (the verifier’s V8)'
  );
  t.deepEqual(
    codesOf(data({ draft: true, documentUuid: null })),
    [],
    'a draft has none until it is posted'
  );

  const units = invoiceNowLacks(
    data({
      lines: [
        line(1, 'SR'),
        line(2, 'SR', { unit: 'Hour', unitCode: null }),
        line(3, 'SR', { unit: 'Box', unitCode: '' }),
        line(4, 'SR', { unit: 'Hour', unitCode: null }),
      ],
    })
  );
  t.deepEqual(
    units.map((l) => [l.code, l.level, l.lines, l.fixed]),
    [['LINE_NO_UNIT_CODE', 'line', [2, 3, 4], false]],
    'lines whose unit has no code, read live: not fixed'
  );
  t.ok(
    units[0].text.startsWith(
      'Lines 2, 3 and 4 are in the units "Hour" and "Box", with no UN/ECE unit code'
    ) &&
      units[0].text.includes('IBT-130, IRASC5-061') &&
      units[0].text.includes('set_unit_unece_code'),
    units[0].text
  );
  t.ok(
    invoiceNowLacks(
      data({ lines: [line(1, 'SR', { unit: null, unitCode: null })] })
    )[0].text.startsWith('Line 1 is in the unit "Unit"'),
    'a line with no unit: "Unit"'
  );
  t.deepEqual(
    codesOf(
      data({
        lines: [line(1, 'OS', { unitCode: null })],
        documentUuid: null,
        company: { ...c, peppolId: null },
      })
    ),
    [],
    'out of scope: nothing'
  );
  t.end();
});

test('pure, L20: COMPANY_PEPPOL_ID_FORM, a Peppol ID set but not in IMDA’s form: prepare’s own rule, shared, its shape only', (t) => {
  const c = data().company;
  // Each in both checks: the rule's verdict, readiness's lack, prepare's.
  const ids = [
    PEPPOL_ID,
    '0195:SGUXN T26UF0001A',
    '0195:SGUXNT26UF0001A',
    '0195:SGGSTM91234567X',
    '0195:SGUEN201999999Z',
    '202612345K',
    '0195:202612345K',
    'SGUEN202612345K',
    '0195:sguen202612345k',
    '0195:SGABC202612345K',
    '0195:SGUEN',
    '9999:SGUEN202612345K',
  ];
  const said = ids.map((id) => {
    const lacks = invoiceNowCompanyLacks({ ...c, peppolId: id });
    const form = lacks.filter((l) => l.code === 'COMPANY_PEPPOL_ID_FORM');
    const files = invoiceNowCompanyLacksForFiles({
      identity: { gstRegistrationNumber: GST_NO, uen: UEN, peppolId: id },
      company: {
        email: null,
        phone: null,
        address: { ...ADDRESS } as Any,
      },
      units: new Map(),
    });
    return [
      id,
      !PEPPOL_ID_SHAPE.test(id),
      form.length === 1,
      files.some((l) => l.code === 'COMPANY_PEPPOL_ID_FORM'),
      lacks.some((l) => l.code === 'COMPANY_NO_PEPPOL_ID'),
    ];
  });
  t.deepEqual(
    said,
    ids.map((id) => {
      const bad = !PEPPOL_ID_SHAPE.test(id);
      return [id, bad, bad, bad, false];
    }),
    'each ID: readiness’s lack exactly when prepare’s rule refuses it, as prepare’s own step 0 does; never “no Peppol ID”'
  );
  t.deepEqual(
    said.map((x) => x[1]),
    [
      false,
      true,
      false,
      false,
      false,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ],
    'the form: 0195:, then SGUEN, SGUXN or SGGST and the number; a bare UEN, no scheme, lower case, another type or no number are not'
  );
  t.notOk(
    invoiceNowCompanyLacks({ ...c, peppolId: '0195:SGUEN201999999Z' }).length,
    'its shape only, as prepare’s: a UEN in it that isn’t the company’s is no lack'
  );
  const [form] = invoiceNowCompanyLacks({ ...c, peppolId: '202612345K' });
  t.deepEqual(
    [form.code, form.level, form.lines, form.fixed],
    ['COMPANY_PEPPOL_ID_FORM', 'company', [], false],
    'company level, not fixed: setting it reaches every document'
  );
  t.equal(
    form.text,
    'The company’s Peppol ID 202612345K isn’t in IMDA’s form, and IRAS needs it in every invoice’s data: the seller’s electronic address on a sale (IBT-034) and the buyer’s on a purchase (IBT-049, IRASC5-027). IMDA’s form is the scheme 0195:, then SGUEN, SGUXN or SGGST and the number: for a business with a UEN, 0195:SGUEN<UEN>, such as 0195:SGUEN202612345A. The agent sets it again with set_company_peppol_id, as the Access Point gives it.',
    'its words: the ID, IRAS’s rule, IMDA’s form, the way out as COMPANY_NO_PEPPOL_ID’s (set_company_peppol_id)'
  );
  t.deepEqual(
    [
      codesOf(data({ company: { ...c, peppolId: '202612345K' } })),
      codesOf(
        data({
          company: { ...c, peppolId: '202612345K' },
          lines: [line(1, 'OS')],
        })
      ),
      codesOf(data({ company: { ...c, peppolId: '  ' } })),
    ],
    [['COMPANY_PEPPOL_ID_FORM'], [], ['COMPANY_NO_PEPPOL_ID']],
    'an in-scope document has it, an out-of-scope one nothing; a blank ID is “no Peppol ID”, not its form'
  );
  // The rule is imported, never copied (the brief: share the check).
  const src = fs.readFileSync(
    path.resolve(__dirname, '../sgInvoiceNow/readiness.ts'),
    'utf8'
  );
  t.ok(
    src.includes(
      "import { PEPPOL_ID_SHAPE } from '../tools/invoiceNowStored';"
    ) && !/0195:SG\(|SGUEN\|/.test(src),
    'readiness imports PEPPOL_ID_SHAPE and holds no copy of the pattern'
  );
  t.end();
});

test('pure, L20: an SRCA-S sale or credit note without the customer’s GST number signed at posting; a draft’s number now', (t) => {
  const srca = [line(1, 'SRCA-S')];
  const signed = (
    v: string | null | undefined,
    over: Partial<InvoiceNowDocument> = {}
  ) => {
    const d = data({ lines: srca, ...over });
    return data({
      lines: srca,
      ...over,
      party: {
        ...d.party,
        ...(v === undefined ? {} : { signedGstRegistrationNumber: v }),
      },
    });
  };
  t.deepEqual(
    [
      codesOf(signed(null)),
      codesOf(signed(null, { isReturn: true })),
      codesOf(signed('  ')),
      codesOf(signed('M81234567Y')),
      codesOf(signed('M81234567Y', { isReturn: true })),
      codesOf(signed(undefined)),
      codesOf(signed(null, { lines: [line(1, 'SR')] })),
      codesOf(signed(null, { lines: [line(1, 'SR'), line(2, 'SRCA-S')] })),
      codesOf(signed(null, { customerException: 'till' })),
      codesOf(signed(null, { side: 'purchase', lines: [line(1, 'TX')] })),
    ],
    [
      ['CUSTOMER_GST_NUMBER_NOT_SIGNED'],
      ['CUSTOMER_GST_NUMBER_NOT_SIGNED'],
      ['CUSTOMER_GST_NUMBER_NOT_SIGNED'],
      [],
      [],
      [],
      [],
      ['CUSTOMER_GST_NUMBER_NOT_SIGNED'],
      ['CUSTOMER_GST_NUMBER_NOT_SIGNED'],
      ['SUPPLIER_NO_GST_NUMBER'],
    ],
    'none signed: an SRCA-S invoice, an SRCA-S credit note, a blank number, a mixed sale, a till sale (the file needs it all the same); signed, or not read (the file’s strict check): nothing; no SRCA-S line, or a purchase: nothing'
  );
  const [sale] = invoiceNowLacks(signed(null));
  const [note] = invoiceNowLacks(signed(null, { isReturn: true }));
  t.deepEqual(
    [sale.level, sale.lines, sale.fixed, note.fixed],
    ['party', [], true, true],
    'party level, fixed by posting'
  );
  t.equal(
    sale.text,
    'The document is a customer-accounting sale (a line on SRCA-S), and the customer’s GST registration number wasn’t kept with it when it was posted (it was posted before Pacioli kept it, or the customer had none then, or its UEN was confirmed later without it). IRAS needs it in the document’s data (IBT-048) [S15 11.21]. A change to the customer now won’t reach this document, so it stays refused: Pacioli makes no InvoiceNow file for it. Correct it with a credit note and a new invoice, which signs the customer’s number when it is posted; for a credit note, ask the accountant how to correct it. An ordinary sale posted without the number gets its file all the same, without the customer’s GST registration number (IBT-048).',
    'a stored identity, no number: not kept at posting, IRAS’s rule, a change now won’t reach it, so no file; an ordinary sale’s file is made without it; no promise'
  );

  // No stored identity (posted before Pacioli kept the UEN): the owner's
  // page lists it for its UEN and confirms the number with it. A till sale
  // has no UEN asked of it, so the page doesn't list it: the honest words.
  const older = (over: Partial<InvoiceNowDocument> = {}) => {
    const d = signed(null, over);
    return { ...d, party: { ...d.party, legalIdentity: null } };
  };
  const notSignedOf = (d: InvoiceNowDocument) =>
    invoiceNowLacks(d).find((l) => l.code === 'CUSTOMER_GST_NUMBER_NOT_SIGNED');
  t.deepEqual(
    [
      codesOf(older()),
      codesOf(older({ isReturn: true })),
      codesOf(older({ customerException: 'till' })),
    ],
    [
      ['PARTY_LEGAL_ID_NOT_CONFIRMED', 'CUSTOMER_GST_NUMBER_NOT_SIGNED'],
      ['PARTY_LEGAL_ID_NOT_CONFIRMED', 'CUSTOMER_GST_NUMBER_NOT_SIGNED'],
      ['CUSTOMER_GST_NUMBER_NOT_SIGNED'],
    ],
    'no stored identity: the UEN to confirm beside the number; a till sale: the number only'
  );
  t.deepEqual(
    [
      notSignedOf(older())?.text,
      notSignedOf(older({ isReturn: true }))?.text.slice(0, 92),
      notSignedOf(older({ customerException: 'till' }))?.text,
    ],
    [
      `The document is a customer-accounting sale (a line on SRCA-S), posted before Pacioli kept the customer’s UEN and GST registration number with each invoice, so the number isn’t kept with it. IRAS needs it in the document’s data (IBT-048) [S15 11.21], and a change to the customer now won’t reach this document. The owner confirms the number from the original invoice in the same confirmation as the customer’s UEN, on Pacioli’s page Confirm older invoices’ UEN (/invoicenow/confirm?party=${encodeURIComponent(
        CUSTOMER
      )}, the owner’s sign-in only); an agent can’t. Until then Pacioli makes no InvoiceNow file for it.`,
      'The document is a customer-accounting credit note (a line on SRCA-S), posted before Pacioli ',
      sale.text,
    ],
    'no stored identity: the owner confirms the number with the UEN, on the page for its party, not an agent; a till sale (not on the page): the honest words'
  );
  // The file's refusal says the same, by the same rule.
  t.deepEqual(
    [
      invoiceNowCustomerAccountingText('SINV-1', CUSTOMER).includes(
        `/invoicenow/confirm?party=${encodeURIComponent(CUSTOMER)}`
      ),
      /stays refused|without the customer’s GST registration number \(IBT-048\)/.test(
        invoiceNowCustomerAccountingText('SINV-1', CUSTOMER)
      ),
      invoiceNowCustomerAccountingText('SINV-1', null).endsWith(
        'A change to the customer now won’t reach it, so it stays refused. Correct it with a credit note and a new invoice, which signs the customer’s number when it is posted; for a credit note, ask the accountant how to correct it. An ordinary sale posted without the number gets its file all the same, without the customer’s GST registration number (IBT-048).'
      ),
      invoiceNowCustomerAccountingText('SINV-1', null).includes(
        '/invoicenow/confirm'
      ),
    ],
    [true, false, true, false],
    'the file’s refusal: the page for a document with no stored identity; the honest words, and an ordinary sale’s file without the number, otherwise'
  );
  t.ok(
    note.text.startsWith(
      'The document is a customer-accounting credit note (a line on SRCA-S), and the customer’s GST registration number wasn’t kept'
    ),
    'a credit note says so'
  );
  t.notOk(
    [sale.text, note.text].some((x) => /gstn|piece 2|L1[56]/.test(x)),
    'no internal task names'
  );

  // A draft: the customer's number now (a later caller; the tool checks
  // posted documents only).
  const draft = (
    gst: string | null,
    over: Partial<InvoiceNowDocument> = {}
  ) => {
    const d = data({ lines: srca, draft: true, documentUuid: null, ...over });
    return { ...d, party: { ...d.party, gstRegistrationNumber: gst } };
  };
  t.deepEqual(
    [
      codesOf(draft(null)),
      codesOf(draft(null, { isReturn: true })),
      codesOf(draft('M81234567Y')),
      codesOf(draft(null, { lines: [line(1, 'SR')] })),
      codesOf({
        ...draft(null),
        party: { ...draft(null).party, signedGstRegistrationNumber: null },
      }),
    ],
    [
      ['CUSTOMER_NO_GST_NUMBER'],
      ['CUSTOMER_NO_GST_NUMBER'],
      [],
      [],
      ['CUSTOMER_NO_GST_NUMBER'],
    ],
    'a draft: its customer’s number now, never “not signed”'
  );
  const [d1] = invoiceNowLacks(draft(null));
  const [d2] = invoiceNowLacks(draft(null, { isReturn: true }));
  t.deepEqual(
    [d1.level, d1.fixed, d1.text, d2.text],
    [
      'party',
      false,
      `The customer ${CUSTOMER} has no GST registration number (its Tax ID), and IRAS needs it in the data of a customer-accounting sale (a line on SRCA-S) (IBT-048) [S15 11.21]. Add it with set_party_gst_registration_number before posting: posting is refused without it.`,
      `The customer ${CUSTOMER} has no GST registration number (its Tax ID), and IRAS needs it in the data of a customer-accounting credit note (a line on SRCA-S) (IBT-048) [S15 11.21]. Add it with set_party_gst_registration_number before posting: the note keeps the number it is posted with, and a number added later won’t reach it.`,
    ],
    'a draft’s words: present tense, add it before posting'
  );
  t.end();
});

test('pure, L20: LINE_RATE_MISMATCH, the lines the file’s rule finds posted at another rate, carried with their numbers', (t) => {
  const two = [line(1, 'SR'), line(2, 'ESN33')];
  const off = (
    lines: { line: number; code: string; rate: number }[],
    over: Partial<InvoiceNowDocument> = {}
  ) => invoiceNowLacks(data({ lines: two, rateMismatches: lines, ...over }));
  t.deepEqual(
    [
      codesOf(data({ lines: two })),
      codesOf(data({ lines: two, rateMismatches: [] })),
    ],
    [[], []],
    'none found, or not read: nothing'
  );
  const [one] = off([{ line: 2, code: 'ESN33', rate: 0 }]);
  t.deepEqual(
    [one.code, one.level, one.lines, one.fixed],
    ['LINE_RATE_MISMATCH', 'line', [2], true],
    'line level, its line, fixed by posting'
  );
  t.equal(
    one.text,
    'Line 2 was posted with GST at a rate other than its code’s (ESN33 is 0% GST), and IRAS’s data states each line’s GST rate beside its amounts (IBT-152), so they would disagree. Its GST template doesn’t have the code’s rate. A posted invoice can’t be edited: the agent can correct it with a credit note and a new invoice, for the owner to approve. Ask the accountant which GST template the new invoice should use.',
    'its words: IRAS’s rule, then the way out: a credit note and a new invoice, and the accountant for the template'
  );
  const [many] = off([
    { line: 3, code: 'SR', rate: 9 },
    { line: 1, code: 'SR', rate: 9 },
    { line: 2, code: 'ESN33', rate: 0 },
  ]);
  const manyStart =
    'Lines 1, 2 and 3 were posted with GST at rates other than their codes’ (SR is 9% and ESN33 is 0% GST), and IRAS’s ';
  t.deepEqual(
    [many.lines, many.text.slice(0, manyStart.length)],
    [[1, 2, 3], manyStart],
    'several: in order, each code’s rate once'
  );
  const [note] = off([{ line: 2, code: 'ESN33', rate: 0 }], {
    isReturn: true,
  });
  const purchase = off([{ line: 1, code: 'TX', rate: 9 }], {
    side: 'purchase',
    lines: [line(1, 'TX')],
  }).find((l) => l.code === 'LINE_RATE_MISMATCH')!;
  const [draft] = off([{ line: 2, code: 'ESN33', rate: 0 }], {
    draft: true,
    documentUuid: null,
  });
  t.ok(
    note.text.endsWith(
      'Its GST template doesn’t have the code’s rate. A posted note can’t be edited: the owner should ask their accountant how to correct it.'
    ) &&
      purchase.text.endsWith(
        'A posted purchase invoice can’t be edited: the agent can correct it with a debit note and a new purchase invoice, for the owner to approve. Ask the accountant which GST template the new purchase invoice should use.'
      ) &&
      draft.text.endsWith(
        'Give it a template at its code’s rate (the accountant says which) before posting.'
      ) &&
      !draft.fixed,
    'a note: the accountant; a purchase: a debit note; a draft: before posting, not fixed'
  );
  // The file's own rule, on lines with their GST: what it finds is what
  // the check carries.
  const posted = (
    n: number,
    code: string,
    base: bigint,
    gst: bigint
  ): InvoiceNowFileLine => ({
    line: n,
    item: ITEM,
    description: null,
    quantity: 1,
    unit: 'Unit',
    code,
    rate: null,
    base,
    gst,
  });
  const W = WHOLE;
  const found = invoiceNowRateMismatches([
    posted(1, 'SR', 100n * W, 9n * W),
    posted(2, 'ESN33', 300n * W, 27n * W),
    posted(3, 'SR', 50n * W, 4n * W),
    posted(4, 'OS', 20n * W, 0n),
  ]);
  const [same] = off(found);
  t.deepEqual(
    [found.map((m) => m.line), same.lines],
    [
      [2, 3],
      [2, 3],
    ],
    'the rule finds lines 2 and 3; the lack carries the same lines'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* The tool                                                            */
/* ------------------------------------------------------------------ */

const fyo: Fyo = getTestFyo();
test('pure, reversed originals: the money rule, by grand totals in the original’s currency, in whole cents', (t) => {
  const sgd = (grandTotal: number | string) => ({
    grandTotal,
    currency: 'SGD',
  });
  const note = (
    name: string,
    date: string,
    grandTotal: number | string,
    currency = 'SGD'
  ) => ({ name, date, grandTotal, currency });
  const brief = (c: ReturnType<typeof invoiceNowCredits>) =>
    c && [c.total, c.credited, c.left, c.full];
  t.deepEqual(
    invoiceNowCredits(sgd(12000), [note('CN-1', '2026-08-05', -12000)]),
    {
      notes: [{ name: 'CN-1', date: '2026-08-05', grandTotal: '12000.00' }],
      currency: 'SGD',
      total: '12000.00',
      credited: '12000.00',
      left: '0.00',
      full: true,
    },
    'one note equal to the total: full, nothing left, the amount positive'
  );
  t.deepEqual(
    brief(invoiceNowCredits(sgd(12000), [note('CN-1', '2026-08-05', -6000)])),
    ['12000.00', '6000.00', '6000.00', false],
    'a note for half: partial, half left'
  );
  t.deepEqual(
    invoiceNowCredits(sgd('12000.00'), [
      note('CN-2', '2026-09-10', '-6000.00'),
      note('CN-1b', '2026-08-05', -2000),
      note('CN-1a', '2026-08-05', -4000),
    ]),
    {
      notes: [
        { name: 'CN-1a', date: '2026-08-05', grandTotal: '4000.00' },
        { name: 'CN-1b', date: '2026-08-05', grandTotal: '2000.00' },
        { name: 'CN-2', date: '2026-09-10', grandTotal: '6000.00' },
      ],
      currency: 'SGD',
      total: '12000.00',
      credited: '12000.00',
      left: '0.00',
      full: true,
    },
    'three notes adding up to the total: full; the notes by date, then name'
  );
  t.deepEqual(
    [
      brief(
        invoiceNowCredits(sgd('100.004'), [note('CN', '2026-08-05', -100)])
      ),
      brief(
        invoiceNowCredits(sgd(100), [
          note('CN-a', '2026-08-05', '-49.996'),
          note('CN-b', '2026-08-06', '-50.004'),
        ])
      ),
      brief(invoiceNowCredits(sgd('100.01'), [note('CN', '2026-08-05', -100)])),
      brief(invoiceNowCredits(sgd(0.3), [note('CN', '2026-08-05', 0.1 + 0.2)])),
      brief(invoiceNowCredits(sgd('0.005'), [note('CN', '2026-08-05', 0)])),
    ],
    [
      ['100.00', '100.00', '0.00', true],
      ['100.00', '100.00', '0.00', true],
      ['100.01', '100.00', '0.01', false],
      ['0.30', '0.30', '0.00', true],
      ['0.01', '0.00', '0.01', false],
    ],
    'each document to the cent first: 0.004 left is nothing (full), and so are two notes of 49.996 and 50.004; 0.01 left is partial; 0.1 + 0.2 is 0.30; 0.005 is a cent'
  );
  t.deepEqual(
    [
      brief(
        invoiceNowCredits(sgd(12000), [
          note('CN-1', '2026-08-05', -6000),
          note('CN-USD', '2026-08-06', -6000, 'USD'),
        ])
      ),
      invoiceNowCredits(sgd(12000), [
        note('CN-1', '2026-08-05', -6000),
        note('CN-USD', '2026-08-06', -6000, 'USD'),
      ])?.notes.map((x) => x.name),
      invoiceNowCredits(sgd(12000), [
        note('CN-USD', '2026-08-06', -12000, 'USD'),
      ]),
      invoiceNowCredits(sgd(12000), []),
    ],
    [['12000.00', '6000.00', '6000.00', false], ['CN-1'], null, null],
    'a note in another currency isn’t counted: partial, and not listed; with no note counted, no credits'
  );
  t.deepEqual(
    brief(
      invoiceNowCredits(sgd(12000), [
        note('CN-1', '2026-08-05', -9000),
        note('CN-2', '2026-08-06', -9000),
      ])
    ),
    ['12000.00', '18000.00', '0.00', true],
    'more credited than the total: full, and left never goes below 0.00'
  );
  t.deepEqual(
    [
      brief(
        invoiceNowCredits(sgd('0.01'), [note('CN-1', '2026-08-05', '-0.005')])
      ),
      brief(
        invoiceNowCredits(sgd('100.015'), [
          note('CN-1', '2026-08-05', '-100.015'),
        ])
      ),
    ],
    [
      ['0.01', '0.01', '0.00', true],
      ['100.02', '100.02', '0.00', true],
    ],
    'a note stored negative at half a cent rounds away from zero, as a positive one does: full'
  );
  // Every form, ready and not: the originals, then their notes only when
  // some are counted, the head's number the total of both.
  const reversedForms: [number, number, boolean, string][] = [
    [
      1,
      0,
      true,
      'Ready, except 1 reversed document that gets no InvoiceNow file: an original whose posted credit or debit notes reverse it in full.',
    ],
    [
      1,
      0,
      false,
      'Not ready: other documents or the company still need something. Also, 1 reversed document gets no InvoiceNow file: an original whose posted credit or debit notes reverse it in full.',
    ],
    [
      2,
      0,
      true,
      'Ready, except 2 reversed documents that get no InvoiceNow file: originals whose posted credit or debit notes reverse them in full.',
    ],
    [
      2,
      0,
      false,
      'Not ready: other documents or the company still need something. Also, 2 reversed documents get no InvoiceNow file: originals whose posted credit or debit notes reverse them in full.',
    ],
    [
      1,
      1,
      true,
      'Ready, except 2 reversed documents that get no InvoiceNow file: 1 original whose posted credit or debit notes reverse it in full, and 1 of those notes, which lacks data too.',
    ],
    [
      1,
      1,
      false,
      'Not ready: other documents or the company still need something. Also, 2 reversed documents get no InvoiceNow file: 1 original whose posted credit or debit notes reverse it in full, and 1 of those notes, which lacks data too.',
    ],
    [
      1,
      2,
      true,
      'Ready, except 3 reversed documents that get no InvoiceNow file: 1 original whose posted credit or debit notes reverse it in full, and 2 of those notes, which lack data too.',
    ],
    [
      1,
      2,
      false,
      'Not ready: other documents or the company still need something. Also, 3 reversed documents get no InvoiceNow file: 1 original whose posted credit or debit notes reverse it in full, and 2 of those notes, which lack data too.',
    ],
    [
      2,
      1,
      true,
      'Ready, except 3 reversed documents that get no InvoiceNow file: 2 originals whose posted credit or debit notes reverse them in full, and 1 of those notes, which lacks data too.',
    ],
    [
      2,
      1,
      false,
      'Not ready: other documents or the company still need something. Also, 3 reversed documents get no InvoiceNow file: 2 originals whose posted credit or debit notes reverse them in full, and 1 of those notes, which lacks data too.',
    ],
    [
      3,
      2,
      true,
      'Ready, except 5 reversed documents that get no InvoiceNow file: 3 originals whose posted credit or debit notes reverse them in full, and 2 of those notes, which lack data too.',
    ],
    [
      3,
      2,
      false,
      'Not ready: other documents or the company still need something. Also, 5 reversed documents get no InvoiceNow file: 3 originals whose posted credit or debit notes reverse them in full, and 2 of those notes, which lack data too.',
    ],
  ];
  t.deepEqual(
    reversedForms.map(([o, k, ready]) => invoiceNowReversedText(o, k, ready)),
    reversedForms.map(([, , , text]) => text),
    'the words naming reversed documents, ready or not: one original or more, with none, one or more of their notes'
  );
  t.deepEqual(
    [invoiceNowReversedText(0, 2, true), invoiceNowReversedText(0, 1, false)],
    [
      'Ready, except 2 reversed documents that get no InvoiceNow file: credit or debit notes that reverse their originals in full and lack data too.',
      'Not ready: other documents or the company still need something. Also, 1 reversed document gets no InvoiceNow file: credit or debit notes that reverse their originals in full and lack data too.',
    ],
    'no original among them (a note is only counted with its original): the notes alone, never "0 originals"'
  );
  t.end();
});

test('pure, reversed originals: only a document that needs a correction is reversed, by the GST F5 page’s own rule for "Need a correction"', (t) => {
  const lack = (code: string, fixed = true) => ({ code, fixed });
  const cases: [
    string,
    'sales' | 'purchase',
    { code: string; fixed: boolean }[],
    boolean
  ][] = [
    ['nothing lacking', 'sales', [], false],
    [
      'a unit code the agent adds',
      'sales',
      [lack('LINE_NO_UNIT_CODE', false)],
      false,
    ],
    [
      'the supplier’s GST number',
      'purchase',
      [lack('SUPPLIER_NO_GST_NUMBER', false)],
      false,
    ],
    [
      'a draft’s customer GST number',
      'sales',
      [lack('CUSTOMER_NO_GST_NUMBER', false)],
      false,
    ],
    [
      'an address read as it is now',
      'sales',
      [lack('PARTY_NO_ADDRESS', false)],
      false,
    ],
    [
      'an older UEN the owner confirms',
      'sales',
      [lack('PARTY_LEGAL_ID_NOT_CONFIRMED', false)],
      false,
    ],
    [
      'a number not signed, beside an older UEN',
      'sales',
      [
        lack('CUSTOMER_GST_NUMBER_NOT_SIGNED'),
        lack('PARTY_LEGAL_ID_NOT_CONFIRMED', false),
      ],
      false,
    ],
    [
      'a number not signed, an identity stored',
      'sales',
      [lack('CUSTOMER_GST_NUMBER_NOT_SIGNED')],
      true,
    ],
    [
      'a sale’s customer address as posted (check the customer)',
      'sales',
      [lack('PARTY_NO_POSTAL_CODE')],
      false,
    ],
    [
      'a sale posted without its customer’s UEN (check the customer)',
      'sales',
      [lack('PARTY_NO_LEGAL_ID')],
      false,
    ],
    [
      'a purchase’s supplier address as posted',
      'purchase',
      [lack('PARTY_NO_ADDRESS')],
      true,
    ],
    [
      'a purchase posted without its supplier’s UEN',
      'purchase',
      [lack('PARTY_NO_LEGAL_ID')],
      true,
    ],
    [
      'a sale’s customer UEN and its UUID',
      'sales',
      [lack('PARTY_NO_LEGAL_ID'), lack('DOCUMENT_NO_UUID')],
      true,
    ],
    [
      'a rate mismatch and a unit code',
      'sales',
      [lack('LINE_RATE_MISMATCH'), lack('LINE_NO_UNIT_CODE', false)],
      true,
    ],
    [
      'a UUID and the supplier’s GST number',
      'purchase',
      [lack('DOCUMENT_NO_UUID'), lack('SUPPLIER_NO_GST_NUMBER', false)],
      true,
    ],
  ];
  t.deepEqual(
    cases.map(([label, side, lacks]) => [
      label,
      invoiceNowNeedsCorrection({ side, lacks }),
    ]),
    cases.map(([label, , , needs]) => [label, needs]),
    'a lack nothing outside the document clears, unless a sale’s are all its customer’s as posted'
  );
  t.end();
});

const who = {
  agentId: 'sg-invoicenow-120',
  reason: 'InvoiceNow slice 1 test (synthetic)',
};
let seq = 0;
const k = (s: string) => `sg-invoicenow-120-${s}-${++seq}`;
const n: Record<string, string> = {};
const PERIOD = { from: '2026-04-01', to: '2026-06-30' };

async function write(tool: string, input: Record<string, unknown>) {
  return (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k(tool),
      ...who,
      ...input,
    })
  ).result as Any;
}

const check = async (input: Record<string, unknown> = PERIOD) =>
  (await invokeAgentTool(fyo, TOOL, input)).result as Any;

async function refusal(input: Record<string, unknown> = PERIOD) {
  try {
    await check(input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${TOOL} unexpectedly answered`);
}

/** A line: [rate, code ('' for none), quantity]. */
type Line = [number, string, number?];

async function invoice(
  kind: 'sales' | 'purchase',
  party: string,
  date: string,
  lines: Line[],
  fields: Record<string, unknown> = {},
  state: 'posted' | 'draft' = 'posted'
): Promise<Invoice> {
  const doc = fyo.doc.getNewDoc(
    kind === 'sales'
      ? ModelNameEnum.SalesInvoice
      : ModelNameEnum.PurchaseInvoice,
    {
      party,
      date: parseCalendarDate(date),
      items: lines.map(([rate, tax, quantity]) => ({
        item: ITEM,
        rate: fyo.pesa(rate),
        quantity: quantity ?? 1,
        ...(tax ? { tax } : {}),
      })),
    } as DocValueMap
  ) as Invoice;
  for (const [field, value] of Object.entries(fields))
    await doc.set(field, value as never);
  await doc.runFormulas();
  await doc.sync();
  if (state === 'posted') await doc.submit();
  return doc;
}

const contact = (party: string, address: Record<string, string>) =>
  write('set_party_contact', { party, address });

/** In1c: a party's legal identity, by in2a's setter. */
const identify = (
  party: string,
  legalRegistrationNumber: string | null,
  isIndividual = false
) =>
  write('set_party_legal_identity', {
    party,
    legalRegistrationNumber,
    isIndividual,
  });

/** Every row of every table, to show the tool writes nothing. */
async function everything(): Promise<string> {
  const out: Record<string, unknown> = {};
  for (const schema of Object.values(fyo.schemaMap)) {
    if (!schema || schema.isSingle || schema.isAbstract) continue;
    const fields = schema.fields
      .filter((f) => !f.computed && f.fieldtype !== 'Table')
      .map((f) => f.fieldname);
    out[schema.name] = await fyo.db.getAllRaw(schema.name, {
      fields,
      orderBy: 'name',
      order: 'asc',
    });
  }
  return JSON.stringify(out);
}

test('the tool is registered, read-only', (t) => {
  t.equal(AGENT_TOOLS[TOOL]?.kind, 'read');
  t.ok(
    AGENT_TOOLS[TOOL].description.includes('sends nothing') &&
      AGENT_TOOLS[TOOL].description.includes('builds no file') &&
      AGENT_TOOLS[TOOL].description.includes('7.1 to 7.4'),
    'its description: what it checks, nothing sent, no file, the scope’s source'
  );
  t.end();
});

test('setup: a Singapore company on its own chart, then refused outside Singapore and without a GST registration number', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: 'Sample Trading Pte. Ltd.',
    bankName: 'Sample Bank',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  await setupInstance(':memory:', options, fyo);

  const none = await refusal();
  t.deepEqual(
    [none.code, none.details?.reason],
    ['BUSINESS_RULE_VIOLATION', 'INVOICENOW_NO_GST_NUMBER'],
    'no GST registration number: refused'
  );
  t.ok(none.message.includes('Nothing was read'), none.message);

  const settings = fyo.singles.SystemSettings!;
  const country = settings.countryCode;
  settings.countryCode = 'us';
  try {
    const err = await refusal();
    t.deepEqual(
      [err.code, err.details?.reason],
      ['BUSINESS_RULE_VIOLATION', 'INVOICENOW_NOT_SINGAPORE'],
      'another country: refused'
    );
  } finally {
    settings.countryCode = country;
  }

  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ gstRegistrationNumber: GST_NO } as DocValueMap);
  // In1c: the company's Peppol ID (in2a's setter), so only the in1c tests
  // below see it missing.
  await write('set_company_peppol_id', { peppolId: PEPPOL_ID });
  const backwards = await refusal({ from: '2026-06-30', to: '2026-04-01' });
  t.deepEqual(
    [backwards.code, backwards.details?.field],
    ['VALIDATION_ERROR', 'to'],
    'to before from'
  );
  t.end();
});

test('setup: parties, an item, templates; two sales before the company has an address', async (t) => {
  await write('create_party', { name: CUSTOMER, role: 'Customer' });
  // In1c: each party has its UEN before anything is posted, so only the
  // in1c tests below see one missing.
  await identify(CUSTOMER, PARTY_UEN);
  await contact(CUSTOMER, {
    addressLine1: '12 Sample Road',
    city: 'Singapore',
    postalCode: '000012',
    country: 'Singapore',
  });
  await write('create_party', { name: NO_ADDRESS, role: 'Customer' });
  await identify(NO_ADDRESS, '202611111W');
  await write('create_party', {
    name: USD_CUSTOMER,
    role: 'Customer',
    currency: 'USD',
  });
  await identify(USD_CUSTOMER, 'US-SAMPLE-0001');
  await contact(USD_CUSTOMER, {
    addressLine1: '1 Sample Avenue',
    city: 'Sample City',
    postalCode: '00000',
    country: 'United States',
  });
  await write('create_party', {
    name: SUPPLIER,
    role: 'Supplier',
    taxId: 'M81234567Y',
  });
  await identify(SUPPLIER, '202622222X');
  await contact(SUPPLIER, {
    addressLine1: '3 Sample Lane',
    city: 'Singapore',
    postalCode: '000003',
    country: 'Singapore',
  });
  await write('create_party', { name: UNREGISTERED, role: 'Supplier' });
  await identify(UNREGISTERED, '202633333Y');
  await contact(UNREGISTERED, {
    addressLine1: '4 Sample Lane',
    city: 'Singapore',
    postalCode: '000004',
    country: 'Singapore',
  });
  await write('create_item', {
    name: ITEM,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: null,
  });
  await write('create_tax_template', {
    name: OWN_ZERO,
    details: [{ account: 'GST-Output', rate: '0' }],
  });
  // TXCA: SG9b's setup makes it (two rows); before SG9b a one-row
  // template under the name stands in.
  if (!(await fyo.db.exists(ModelNameEnum.Tax, 'TXCA')))
    await fyo.doc
      .getNewDoc(ModelNameEnum.Tax, {
        name: 'TXCA',
        details: [{ account: 'GST-Input', rate: 9 }],
      })
      .sync();

  n.S0 = (await invoice('sales', CUSTOMER, '2026-04-01', [[2000, 'SR']])).name!;
  n.S0b = (
    await invoice('sales', NO_ADDRESS, '2026-04-02', [[1200, 'SR']])
  ).name!;
  t.equal(
    await fyo.getValue(
      ModelNameEnum.SalesInvoice,
      n.S0,
      'companyAddressSnapshot'
    ),
    null,
    'S0 kept no company address'
  );
  await write('set_company_contact', {
    address: {
      addressLine1: '9 Sample Quay',
      city: 'Singapore',
      postalCode: '000009',
      country: 'Singapore',
    },
  });
  t.end();
});

test('setup: the period’s sales and purchases', async (t) => {
  n.S1 = (await invoice('sales', CUSTOMER, '2026-04-06', [[1500, 'SR']])).name!;
  n.S2 = (
    await invoice('sales', NO_ADDRESS, '2026-04-07', [[2000, 'ZR']])
  ).name!;
  n.S3 = (
    await invoice('sales', CUSTOMER, '2026-04-08', [[100, 'ES33']])
  ).name!;
  n.S4 = (await invoice('sales', CUSTOMER, '2026-04-09', [[70, 'OS']])).name!;
  n.S5 = (
    await invoice('sales', CUSTOMER, '2026-04-10', [
      [50, 'SR'],
      [20, 'OS'],
    ])
  ).name!;
  n.S6 = (
    await invoice('sales', CUSTOMER, '2026-04-13', [
      [100, 'SR'],
      [20, ''],
    ])
  ).name!;
  n.S7 = (await invoice('sales', CUSTOMER, '2026-04-14', [[30, '']])).name!;
  const session = await openTillSession(fyo, {
    cashier: 'Sample Cashier',
    openingCount: [{ denomination: 50, count: 1 }],
  });
  n.session = session.session;
  n.S8 = (
    await invoice('sales', NO_ADDRESS, '2026-04-15', [[1500, 'SR']], {
      tillSession: session.session,
      isPOS: true,
    })
  ).name!;
  n.S9 = (
    await invoice('sales', NO_ADDRESS, '2026-04-16', [[500, 'SR']])
  ).name!;
  n.S10 = (
    await invoice('sales', NO_ADDRESS, '2026-04-17', [[1000, 'SR']])
  ).name!;
  n.S11 = (
    await invoice('sales', USD_CUSTOMER, '2026-04-20', [[100, 'SR']], {
      exchangeRate: 1.35,
    })
  ).name!;
  const s1 = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    n.S1
  )) as Invoice;
  const note = withReturnReason(await s1.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate('2026-05-04'));
  await (note.items as Doc[])[0].set('quantity', -1);
  await note.runFormulas();
  await note.sync();
  await note.submit();
  n.S12 = note.name!;
  n.S13 = (
    await invoice('sales', CUSTOMER, '2026-05-05', [[10, OWN_ZERO]])
  ).name!;
  const cancelled = await invoice('sales', CUSTOMER, '2026-05-06', [
    [400, 'SR'],
  ]);
  await cancelled.cancel();
  n.cancelled = cancelled.name!;
  n.draft = (
    await invoice('sales', CUSTOMER, '2026-05-07', [[777, 'SR']], {}, 'draft')
  ).name!;
  await invoice('sales', NO_ADDRESS, '2026-07-01', [[800, 'SR']]);

  n.P1 = (
    await invoice('purchase', SUPPLIER, '2026-04-06', [[600, 'TX']])
  ).name!;
  n.P2 = (
    await invoice('purchase', UNREGISTERED, '2026-04-07', [[300, 'ZP']])
  ).name!;
  n.P3 = (
    await invoice('purchase', SUPPLIER, '2026-04-08', [[1000, 'TXCA']])
  ).name!;
  await invoice('purchase', UNREGISTERED, '2026-04-09', [[40, 'EP']]);
  await invoice('purchase', UNREGISTERED, '2026-04-10', [[30, 'OP']]);
  await invoice('purchase', UNREGISTERED, '2026-04-13', [[20, 'NR']]);
  await invoice('purchase', SUPPLIER, '2026-04-14', [[5000, 'ME']]);
  await invoice('purchase', UNREGISTERED, '2026-04-15', [
    [10, 'EP'],
    [5, 'NR'],
  ]);
  t.equal(
    (
      (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, n.S9)) as Invoice
    ).baseGrandTotal?.float.toFixed(2),
    '545.00',
    'S9: S$545 including GST'
  );
  t.end();
});

/** The listed documents as [name, scope, [code, lines, fixed]...]. */
const listed = (r: Any) =>
  (r.documents as Any[]).map((d) => [
    d.name,
    d.scope,
    ...(d.lacks as Any[]).map((l) => [l.code, l.lines, l.fixed]),
  ]);

test('the counts, the company’s lacks once (no UEN yet), the documents with lacks of their own', async (t) => {
  const r = await check();
  t.deepEqual(r.period, PERIOD);
  t.equal(r.ready, false);
  t.deepEqual(
    r.companyLacks.map((l: Any) => l.code),
    ['COMPANY_NO_UEN'],
    'the company: no UEN (its address is set now)'
  );
  t.deepEqual(
    { ...r.counts, outOfScopeByReason: undefined },
    {
      documents: 23,
      inScope: 15,
      ready: 0,
      withLacks: 7,
      reversed: 0,
      waitingOnCompany: 8,
      uncoded: 2,
      outOfScope: 6,
      outOfScopeByReason: undefined,
      notCounted: { drafts: 1, cancelled: 1 },
    },
    'in scope 15 (S0, S0b, S1, S2, S3, S5, S6, S8 to S12, P1 to P3), seven with lacks, the other eight waiting on the company’s UEN; uncoded S7 and S13; out S4 and P4 to P8; the draft and the cancelled sale aside'
  );
  t.deepEqual(
    r.counts.outOfScopeByReason.map((x: Any) => [
      x.reason,
      x.codes,
      x.documents,
    ]),
    [
      ['OUT_OF_SCOPE_SUPPLY', ['OS'], 1],
      ['EXEMPT_PURCHASE', ['EP'], 2],
      ['OUT_OF_SCOPE_PURCHASE', ['OP'], 1],
      ['NON_REGISTERED_SUPPLIER', ['NR'], 2],
      ['IMPORT_PERMIT', ['ME'], 1],
    ],
    'out by reason, P8 under both of its'
  );
  const meText = r.counts.outOfScopeByReason.find(
    (x: Any) => x.reason === 'IMPORT_PERMIT'
  ).text as string;
  t.ok(
    meText.includes('This is provisional until the accountant confirms it;') &&
      !meText.includes('Q-IN'),
    'ME: provisional, pending the accountant, with no question ID (sweep-3a2, the verifier’s S4-3)'
  );
  t.notOk(
    AGENT_TOOLS[TOOL].description.includes('Q-IN'),
    'nor in the tool’s description'
  );
  t.deepEqual(
    [
      INVOICENOW_CUSTOMER_EXCEPTION_WHY.includes(
        'IRAS exempts a sale only where a simplified tax invoice is issued [S15 9.7, footnote 11]'
      ),
      AGENT_TOOLS[TOOL].description.includes(
        'a simplified tax invoice is exempt only where one is issued, 9.7 footnote 11,'
      ),
      AGENT_TOOLS[TOOL].description.includes('7.12'),
    ],
    [true, true, false],
    'the simplified tax invoice’s exemption cited as S15 9.7 footnote 11, not 7.12 (sweep-3a2, the verifier’s S4-2)'
  );
  t.deepEqual(
    listed(r),
    [
      [n.S0, 'in', ['COMPANY_NO_ADDRESS', [], true]],
      [n.S0b, 'in', ['PARTY_NO_ADDRESS', [], false]],
      [n.P2, 'in', ['SUPPLIER_NO_GST_NUMBER', [], false]],
      [n.S2, 'in', ['PARTY_NO_ADDRESS', [], true]],
      [n.S6, 'in', ['LINE_NO_GST_CODE', [2], false]],
      [n.S7, 'uncoded', ['LINE_NO_GST_CODE', [1], false]],
      [n.S9, 'in', ['PARTY_NO_ADDRESS', [], true]],
      [n.S10, 'in', ['PARTY_NO_ADDRESS', [], true]],
      [n.S13, 'uncoded', ['LINE_NOT_SG_GST_CODE', [1], false]],
    ],
    'by date: S0 posted without the company’s address (fixed), S0b read as now (no snapshot), P2’s supplier, S2, S9 and S10 posted without the customer’s address (fixed), S6’s line 2, the uncoded S7 and S13; not S8 (till); the company’s UEN on none'
  );
  const s0 = r.documents[0];
  t.deepEqual(
    [s0.schemaName, s0.type, s0.date, s0.party],
    ['SalesInvoice', 'Sales Invoice', '2026-04-01', CUSTOMER]
  );
  t.equal(
    r.documents.find((d: Any) => d.name === n.P2).type,
    'Purchase Invoice'
  );
  t.deepEqual(
    r.customerDetailsNotChecked,
    { till: 1, why: INVOICENOW_CUSTOMER_EXCEPTION_WHY },
    'S8 at the till: why, in the answer. Sweep-3a2 (the lead): S9, a non-till S$500 SR sale that could print as a simplified tax invoice, is checked and lacks its customer’s address'
  );
  t.deepEqual(
    [r.documentsListed, r.documentsToList],
    [9, 9],
    'all nine listed'
  );
  t.deepEqual(r.notYetInPacioli, INVOICENOW_NOT_YET, 'the "not yet" block');
  t.deepEqual(
    r.notYetInPacioli.map((x: Any) => Object.keys(x).sort()),
    [['code', 'text']],
    'each entry is {code, text}: no internal work name in the answer'
  );
  t.deepEqual(
    r.notYetInPacioli.map((x: Any) => x.code),
    ['SUPPLIER_PEPPOL_ID'],
    'only a supplier’s Peppol ID is left'
  );
  t.deepEqual(
    [r.invoiceNow, r.note],
    [GST_F5_INVOICENOW, INVOICENOW_READINESS_NOTE],
    'when to comply (SG9a’s line, Pacioli doesn’t send), and nothing sent'
  );
  t.ok(r.note.includes('sends nothing'));
  t.deepEqual(r.scope.purchases, ['TX', 'TXCA', 'ZP']);
  t.end();
});

test('limit: the first documents only, the total beside', async (t) => {
  const r = await check({ ...PERIOD, limit: 2 });
  t.deepEqual(
    [r.documents.map((d: Any) => d.name), r.documentsListed, r.documentsToList],
    [[n.S0, n.S0b], 2, 9]
  );
  t.end();
});

test('read-only: nothing in the database changes, no record is left', async (t) => {
  const before = await everything();
  const audits = await fyo.db.count(ModelNameEnum.AuditRecord);
  await check();
  t.equal(await everything(), before, 'every table’s rows as they were');
  t.equal(
    await fyo.db.count(ModelNameEnum.AuditRecord),
    audits,
    'no audit record'
  );
  t.end();
});

test('with the UEN, the eight are ready', async (t) => {
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ taxId: UEN } as DocValueMap);
  const r = await check();
  t.deepEqual(r.companyLacks, []);
  t.deepEqual(
    [r.counts.ready, r.counts.withLacks, r.counts.waitingOnCompany, r.ready],
    [8, 7, 0, false]
  );
  t.end();
});

test('set_party_gst_registration_number adds the supplier’s number: its lack goes', async (t) => {
  await write('set_party_gst_registration_number', {
    party: UNREGISTERED,
    gstRegistrationNumber: 'M71234567Z',
  });
  const r = await check();
  t.notOk(
    r.documents.some((d: Any) => d.name === n.P2),
    'P2 no longer listed'
  );
  t.deepEqual([r.counts.ready, r.counts.withLacks], [9, 6]);
  t.end();
});

test('the snapshot rule: the customer’s address added now reaches only the sale posted without snapshots', async (t) => {
  await contact(NO_ADDRESS, {
    addressLine1: '5 Sample Walk',
    city: 'Singapore',
    postalCode: '000005',
    country: 'Singapore',
  });
  const r = await check();
  t.deepEqual(
    listed(r).filter((x) =>
      [n.S0b, n.S2, n.S9, n.S10].includes(x[0] as string)
    ),
    [
      [n.S2, 'in', ['PARTY_NO_ADDRESS', [], true]],
      [n.S9, 'in', ['PARTY_NO_ADDRESS', [], true]],
      [n.S10, 'in', ['PARTY_NO_ADDRESS', [], true]],
    ],
    'S0b is clear; S2, S9 and S10 keep the address they were posted with'
  );
  t.end();
});

test('sweep-3a2: a company lack counts a document as waiting only when it needs it (the verifier’s S4-1)', async (t) => {
  const before = await check();
  // The company's address loses a part (its postal code: the street is
  // required, so the app can't leave it blank). The documents posted with
  // a complete company address keep it; S0b, posted without keeping any
  // address, reads the company's as it stands.
  await write('set_company_contact', {
    address: {
      addressLine1: '9 Sample Quay',
      city: 'Singapore',
      country: 'Singapore',
    },
  });
  const r = await check();
  t.deepEqual(
    r.companyLacks.map((l: Any) => l.code),
    ['COMPANY_NO_POSTAL_CODE'],
    'the company lacks its postal code'
  );
  t.deepEqual(
    [r.counts.ready, r.counts.withLacks, r.counts.waitingOnCompany],
    [before.counts.ready - 1, before.counts.withLacks, 1],
    'with the UEN set, those posted with a complete company address stay ready; only S0b waits on the company'
  );
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ taxId: '' } as DocValueMap);
  const noUen = await check();
  t.deepEqual(
    [noUen.counts.ready, noUen.counts.withLacks, noUen.counts.waitingOnCompany],
    [0, before.counts.withLacks, before.counts.ready],
    'the UEN cleared too: every document with nothing of its own waits on the company'
  );
  await s.setAndSync({ taxId: UEN } as DocValueMap);
  await write('set_company_contact', {
    address: {
      addressLine1: '9 Sample Quay',
      city: 'Singapore',
      postalCode: '000009',
      country: 'Singapore',
    },
  });
  t.end();
});

/* ------------------------------------------------------------------ */
/* In1c: in2a's stored data, through the tool                           */
/* ------------------------------------------------------------------ */

const PRIVATE = 'Sample Private Person (synthetic)';
const NO_UEN = 'Sample No-UEN Customer (synthetic)';
const NO_UEN_SUPPLIER = 'Sample No-UEN Supplier (synthetic)';
const HOURLY = 'Sample Hourly Service (synthetic)';

/** The counts tie: each in-scope document counted once, each document once. */
function ties(t: test.Test, r: Any, label: string) {
  const c = r.counts;
  t.deepEqual(
    [c.inScope, c.documents],
    [
      c.ready + c.withLacks + c.waitingOnCompany,
      c.inScope + c.uncoded + c.outOfScope,
    ],
    `${label}: the counts tie`
  );
}

/** One listed document as [name, scope, [code, lines, fixed]...], if listed. */
const row = (r: Any, name: string) => listed(r).find((x) => x[0] === name);
const lackOf = (r: Any, name: string, code: string) =>
  (r.documents as Any[])
    .find((d) => d.name === name)
    ?.lacks.find((l: Any) => l.code === code);

test('in1c: the party’s legal identity, from the posted snapshot, never the party now; not on a till sale', async (t) => {
  await write('create_party', { name: PRIVATE, role: 'Customer' });
  await identify(PRIVATE, null, true);
  await write('create_party', { name: NO_UEN, role: 'Customer' });
  await contact(NO_UEN, {
    addressLine1: '6 Sample Road',
    city: 'Singapore',
    postalCode: '000006',
    country: 'Singapore',
  });
  await write('create_party', {
    name: NO_UEN_SUPPLIER,
    role: 'Supplier',
    taxId: 'M61234567W',
  });
  await contact(NO_UEN_SUPPLIER, {
    addressLine1: '7 Sample Lane',
    city: 'Singapore',
    postalCode: '000007',
    country: 'Singapore',
  });
  const before = await check();
  n.L1 = (await invoice('sales', PRIVATE, '2026-06-01', [[100, 'SR']])).name!;
  n.L2 = (await invoice('sales', NO_UEN, '2026-06-02', [[100, 'SR']])).name!;
  n.L3 = (
    await invoice('purchase', NO_UEN_SUPPLIER, '2026-06-03', [[100, 'TX']])
  ).name!;
  n.L4 = (await invoice('sales', CUSTOMER, '2026-06-04', [[100, 'SR']])).name!;
  n.L5 = (
    await invoice('sales', NO_UEN, '2026-06-05', [[100, 'SR']], {
      tillSession: n.session,
      isPOS: true,
    })
  ).name!;
  t.deepEqual(
    JSON.parse(
      (await fyo.getValue(
        ModelNameEnum.SalesInvoice,
        n.L1,
        'partyLegalRegistrationSnapshot'
      )) as string
    ),
    { legalRegistrationNumber: null, isIndividual: true },
    'L1’s snapshot, fixed by posting: an individual'
  );
  // L4: as a document posted before in2a, its snapshot blanked directly.
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name: n.L4,
    partyLegalRegistrationSnapshot: null,
  });

  const r = await check();
  ties(t, r, 'with the five');
  t.equal(
    row(r, n.L1),
    undefined,
    'L1, to an individual with no address: no lack (NA), the address not asked for'
  );
  t.deepEqual(
    row(r, n.L2),
    [n.L2, 'in', ['PARTY_NO_LEGAL_ID', [], true]],
    'L2, posted without the customer’s UEN: fixed'
  );
  t.deepEqual(
    row(r, n.L3),
    [n.L3, 'in', ['PARTY_NO_LEGAL_ID', [], true]],
    'L3, the supplier on a purchase'
  );
  t.deepEqual(
    row(r, n.L4),
    [n.L4, 'in', ['PARTY_LEGAL_ID_NOT_CONFIRMED', [], false]],
    'L4, no snapshot: not confirmed, though its customer has a UEN now'
  );
  t.equal(row(r, n.L5), undefined, 'L5 at the till: not checked');
  t.ok(
    lackOf(r, n.L2, 'PARTY_NO_LEGAL_ID').text.includes('IRASC5-034') &&
      lackOf(r, n.L3, 'PARTY_NO_LEGAL_ID').text.includes('IBT-030') &&
      lackOf(r, n.L4, 'PARTY_LEGAL_ID_NOT_CONFIRMED').text.includes(
        'The owner confirms the identity on the original invoice'
      ) &&
      lackOf(r, n.L4, 'PARTY_LEGAL_ID_NOT_CONFIRMED').text.includes(
        'POST /api/approvals/settings with invoiceNowLegacyIdentity'
      ) &&
      lackOf(r, n.L4, 'PARTY_LEGAL_ID_NOT_CONFIRMED').text.includes(
        `on Pacioli’s page Confirm older invoices’ UEN (/invoicenow/confirm?party=${encodeURIComponent(
          CUSTOMER
        )}, the owner’s sign-in only, opened from the GST F5 return’s InvoiceNow data)`
      ) &&
      !/no screen/.test(lackOf(r, n.L4, 'PARTY_LEGAL_ID_NOT_CONFIRMED').text),
    'each cites its rule; L4’s way out is the owner’s page for its party, opened from the F5’s InvoiceNow data (L20: no “no screen for it yet”), or the owner’s endpoint'
  );
  t.deepEqual(
    [
      r.counts.inScope - before.counts.inScope,
      r.counts.ready - before.counts.ready,
      r.counts.withLacks - before.counts.withLacks,
      r.customerDetailsNotChecked.till,
    ],
    [5, 2, 3, 2],
    'five more in scope: L1 and L5 ready, L2 to L4 with lacks; two till sales'
  );

  await identify(NO_UEN, '202644444Z');
  await identify(NO_UEN_SUPPLIER, '202655555Z');
  const later = await check();
  t.deepEqual(
    [row(later, n.L2), row(later, n.L3)],
    [
      [n.L2, 'in', ['PARTY_NO_LEGAL_ID', [], true]],
      [n.L3, 'in', ['PARTY_NO_LEGAL_ID', [], true]],
    ],
    'the parties’ UEN added now: posting fixed it, so L2 and L3 still lack it'
  );
  t.end();
});

test('in1c: the owner’s legacy confirmation clears PARTY_LEGAL_ID_NOT_CONFIRMED', async (t) => {
  const TOKEN = 'synthetic-in1c-approver-0123456789';
  const old = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  try {
    const res = await handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        headers: { authorization: `Bearer ${TOKEN}` },
        body: {
          invoiceNowLegacyIdentity: {
            party: CUSTOMER,
            legalRegistrationNumber: PARTY_UEN,
            isIndividual: false,
            documents: [{ schemaName: 'SalesInvoice', name: n.L4 }],
          },
          approverId: 'synthetic-owner',
          approverKind: 'human',
          reason: 'Checked the UEN on the original invoice (synthetic)',
        },
      },
      { getFyo: () => fyo }
    );
    t.equal(res.status, 200, JSON.stringify(res.payload).slice(0, 200));
  } finally {
    if (old === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = old;
  }
  const r = await check();
  ties(t, r, 'confirmed');
  t.equal(row(r, n.L4), undefined, 'L4 is ready once the owner confirms');
  t.end();
});

test('in1c: the company’s Peppol ID, cleared and set again with set_company_peppol_id', async (t) => {
  const before = await check();
  t.notOk(
    before.companyLacks.some((l: Any) => l.code === 'COMPANY_NO_PEPPOL_ID'),
    'set: no lack'
  );
  await write('set_company_peppol_id', { peppolId: null });
  const r = await check();
  ties(t, r, 'no Peppol ID');
  t.deepEqual(
    r.companyLacks.map((l: Any) => l.code),
    ['COMPANY_NO_PEPPOL_ID'],
    'cleared: the company lacks it, said once'
  );
  t.notOk(
    (r.documents as Any[]).some((d) =>
      d.lacks.some((l: Any) => l.code === 'COMPANY_NO_PEPPOL_ID')
    ),
    'on no document'
  );
  t.deepEqual(
    [r.ready, r.counts.ready, r.counts.withLacks, r.counts.waitingOnCompany],
    [false, 0, before.counts.withLacks, before.counts.ready],
    'every in-scope document with nothing of its own waits on the company, sales and purchases alike'
  );
  await write('set_company_peppol_id', { peppolId: PEPPOL_ID });
  const back = await check();
  t.deepEqual(
    [back.companyLacks, back.counts.ready, back.counts.waitingOnCompany],
    [[], before.counts.ready, 0],
    'set again: ready as before'
  );
  t.end();
});

test('in1c: a unit with no UN/ECE code, then coded with set_unit_unece_code; Unit is C62', async (t) => {
  await write('create_item', {
    name: HOURLY,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: null,
    unit: 'Hour',
  });
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date: parseCalendarDate('2026-06-08'),
    items: [
      { item: ITEM, rate: fyo.pesa(100), quantity: 1, tax: 'SR' },
      { item: HOURLY, rate: fyo.pesa(50), quantity: 2, tax: 'SR' },
    ],
  } as DocValueMap) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  n.U1 = doc.name!;
  t.deepEqual(
    ((doc.items ?? []) as Doc[]).map((i) => i.unit),
    ['Unit', 'Hour'],
    'its lines’ units'
  );
  const r = await check();
  ties(t, r, 'an hourly line');
  t.deepEqual(
    row(r, n.U1),
    [n.U1, 'in', ['LINE_NO_UNIT_CODE', [2], false]],
    'line 2, in Hour: no code; line 1, in Unit: C62'
  );
  t.ok(
    lackOf(r, n.U1, 'LINE_NO_UNIT_CODE').text.includes('"Hour"'),
    'names the unit'
  );
  await write('set_unit_unece_code', { unit: 'Hour', uneceCode: 'HUR' });
  t.equal(row(await check(), n.U1), undefined, 'coded: the lack goes at once');
  t.end();
});

test('in1c: the document UUID, present on posting, missing only if blanked in the database', async (t) => {
  const uuid = (await fyo.getValue(
    ModelNameEnum.SalesInvoice,
    n.S1,
    'documentUuid'
  )) as string;
  t.ok(/^[0-9a-f-]{36}$/.test(uuid), 'S1 has its UUID from posting');
  const before = await check();
  t.notOk(
    (before.documents as Any[]).some((d) =>
      d.lacks.some((l: Any) => l.code === 'DOCUMENT_NO_UUID')
    ),
    'none lacks one'
  );
  n.V1 = (await invoice('sales', CUSTOMER, '2026-06-09', [[100, 'SR']])).name!;
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name: n.V1,
    documentUuid: null,
  });
  const r = await check();
  ties(t, r, 'a blanked UUID');
  t.deepEqual(
    row(r, n.V1),
    [n.V1, 'in', ['DOCUMENT_NO_UUID', [], true]],
    'blanked directly: DOCUMENT_NO_UUID, fixed'
  );
  t.ok(
    lackOf(r, n.V1, 'DOCUMENT_NO_UUID').text.includes(
      'report it as a fault in Pacioli'
    ),
    'its text says to report it'
  );
  n.V2 = (
    await invoice('purchase', SUPPLIER, '2026-06-10', [[100, 'TX']])
  ).name!;
  await fyo.db.update(ModelNameEnum.PurchaseInvoice, {
    name: n.V2,
    documentUuid: null,
  });
  const p = await check();
  ties(t, p, 'a purchase’s blanked UUID');
  t.deepEqual(
    row(p, n.V2),
    [n.V2, 'in', ['DOCUMENT_NO_UUID', [], true]],
    'a purchase blanked directly: DOCUMENT_NO_UUID, fixed (the verifier’s V8)'
  );
  t.end();
});

test('in1c: a snapshot the parser can’t read records no identity: PARTY_NO_LEGAL_ID, fixed, never the owner’s confirmation', async (t) => {
  n.L6 = (await invoice('sales', CUSTOMER, '2026-06-11', [[100, 'SR']])).name!;
  // Written raw, as no Pacioli writer would (posting and the legacy route
  // write JSON only): the verifier's S3-1.
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name: n.L6,
    partyLegalRegistrationSnapshot: 'not a snapshot (synthetic)',
  });
  const r = await check();
  ties(t, r, 'an unreadable snapshot');
  t.deepEqual(
    row(r, n.L6),
    [n.L6, 'in', ['PARTY_NO_LEGAL_ID', [], true]],
    'read as neither a number nor the individual mark: fixed, a correction; not PARTY_LEGAL_ID_NOT_CONFIRMED, though its customer has a UEN now'
  );
  t.end();
});

const AUGUST = { from: '2026-08-01', to: '2026-08-31' };
const CA_SIGNED = 'Sample Builder Pte. Ltd. (synthetic)';
const CA_NONE = 'Sample Contractor & Sons (synthetic)';

test('L20: the three codes on posted documents, as the file’s preparation refuses them; drafts not checked', async (t) => {
  await write('create_party', {
    name: CA_SIGNED,
    role: 'Customer',
    taxId: 'M81111111A',
  });
  await identify(CA_SIGNED, '202677777A');
  await contact(CA_SIGNED, {
    addressLine1: '7 Sample Crescent',
    city: 'Singapore',
    postalCode: '000007',
    country: 'Singapore',
  });
  await write('create_party', { name: CA_NONE, role: 'Customer' });
  await identify(CA_NONE, '202688888B');
  await contact(CA_NONE, {
    addressLine1: '8 Sample Crescent',
    city: 'Singapore',
    postalCode: '000008',
    country: 'Singapore',
  });
  // C1: customer accounting, the customer's number signed at posting.
  n.C1 = (
    await invoice('sales', CA_SIGNED, '2026-08-03', [[6000, 'SRCA-S', 2]])
  ).name!;
  // C2: one stored as before Pacioli signed the number (sgBeforeGstn), to
  // a customer with none; C3: a credit note on it, posted now, with none
  // to sign.
  const c2 = await invoice(
    'sales',
    CA_NONE,
    '2026-08-04',
    [[6000, 'SRCA-S', 2]],
    {},
    'draft'
  );
  await submitAsBeforeGstn(c2);
  n.C2 = c2.name!;
  const note = withReturnReason(await c2.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate('2026-08-05'));
  await (note.items as Doc[])[0].set('quantity', -1);
  await note.runFormulas();
  await note.sync();
  await note.submit();
  n.C3 = note.name!;
  // C4: the pack's ESN33, still unused, given 9% as the Tax form would
  // (the file's own rule: the verifier's S4 on Percent), then a sale on it.
  const esn33 = await fyo.doc.getDoc(ModelNameEnum.Tax, 'ESN33');
  await (esn33.details as Doc[])[0].set('rate', 9);
  await esn33.sync();
  n.C4 = (
    await invoice('sales', CUSTOMER, '2026-08-06', [
      [100, 'SR'],
      [300, 'ESN33'],
    ])
  ).name!;
  // A draft SRCA-S sale to the customer with no number: not checked.
  await invoice(
    'sales',
    CA_NONE,
    '2026-08-07',
    [[6000, 'SRCA-S', 2]],
    {},
    'draft'
  );

  const r = await check(AUGUST);
  ties(t, r, 'August');
  t.deepEqual(
    [
      listed(r),
      r.counts.ready,
      r.counts.notCounted,
      r.companyLacks,
      r.documents.some((d: Any) =>
        d.lacks.some((l: Any) => l.code === 'CUSTOMER_NO_GST_NUMBER')
      ),
    ],
    [
      [
        [n.C2, 'in', ['CUSTOMER_GST_NUMBER_NOT_SIGNED', [], true]],
        [n.C3, 'in', ['CUSTOMER_GST_NUMBER_NOT_SIGNED', [], true]],
        [n.C4, 'in', ['LINE_RATE_MISMATCH', [2], true]],
      ],
      1,
      { drafts: 1, cancelled: 0 },
      [],
      false,
    ],
    'C1 signed: ready; C2 and its credit note C3 with none signed: fixed; C4’s line 2 at another rate: fixed; the draft counted aside, never checked (no CUSTOMER_NO_GST_NUMBER from the tool)'
  );
  t.ok(
    lackOf(r, n.C3, 'CUSTOMER_GST_NUMBER_NOT_SIGNED').text.startsWith(
      'The document is a customer-accounting credit note (a line on SRCA-S)'
    ) &&
      lackOf(r, n.C4, 'LINE_RATE_MISMATCH').text.startsWith(
        'Line 2 was posted with GST at a rate other than its code’s (ESN33 is 0% GST)'
      ),
    'the credit note says so; the rate names the code and its rate'
  );

  // The file's loader (strict) on the same documents: it refuses the same
  // ones, and the rate rule finds the same line.
  const strictOf = async (name: string) =>
    (
      await invoiceNowDocumentOf(fyo, ModelNameEnum.SalesInvoice, name, {
        strict: true,
      })
    ).file;
  const codes = async (name: string) =>
    (await strictOf(name)).refusals.map((x) => x.code);
  t.deepEqual(
    [
      (await codes(n.C1)).includes('INVOICENOW_CUSTOMER_ACCOUNTING'),
      (await codes(n.C2)).includes('INVOICENOW_CUSTOMER_ACCOUNTING'),
      (await codes(n.C3)).includes('INVOICENOW_CUSTOMER_ACCOUNTING'),
      (await codes(n.C4)).includes('INVOICENOW_RATE_MISMATCH'),
      invoiceNowRateMismatches((await strictOf(n.C4)).lines).map((m) => m.line),
      lackOf(r, n.C4, 'LINE_RATE_MISMATCH').lines,
      (await codes(n.C1)).includes('INVOICENOW_RATE_MISMATCH'),
    ],
    [false, true, true, true, [2], [2], false],
    'readiness and the loader agree: C1 neither; C2 and C3 refused for customer accounting; C4 for its rate, the same line'
  );

  // The customer's number added now doesn't reach a posted document.
  await write('set_party_gst_registration_number', {
    party: CA_NONE,
    gstRegistrationNumber: 'M82222222B',
  });
  const later = await check(AUGUST);
  t.deepEqual(
    [row(later, n.C2), row(later, n.C3)],
    [
      [n.C2, 'in', ['CUSTOMER_GST_NUMBER_NOT_SIGNED', [], true]],
      [n.C3, 'in', ['CUSTOMER_GST_NUMBER_NOT_SIGNED', [], true]],
    ],
    'the customer’s number added now: posting fixed it, so C2 and C3 still lack it'
  );

  // A Peppol ID not in IMDA's form, stored before Pacioli checked it (the
  // setter refuses one now): the company's lack, said once.
  await fyo.db.update(ModelNameEnum.AccountingSettings, {
    peppolId: '202612345K',
  });
  const form = await check(AUGUST);
  ties(t, form, 'the Peppol ID’s form');
  t.deepEqual(
    [
      form.companyLacks.map((l: Any) => [l.code, l.level, l.fixed]),
      form.ready,
      form.counts.ready,
      form.counts.waitingOnCompany,
      form.documents.some((d: Any) =>
        d.lacks.some((l: Any) => l.code === 'COMPANY_PEPPOL_ID_FORM')
      ),
    ],
    [[['COMPANY_PEPPOL_ID_FORM', 'company', false]], false, 0, 1, false],
    'the company lacks it, said once; C1 waits on it; on no document'
  );
  t.ok(
    form.companyLacks[0].text.includes('202612345K isn’t in IMDA’s form') &&
      form.companyLacks[0].text.includes('set_company_peppol_id'),
    form.companyLacks[0].text
  );
  await write('set_company_peppol_id', { peppolId: PEPPOL_ID });
  t.deepEqual(
    (await check(AUGUST)).companyLacks,
    [],
    'set again in IMDA’s form: no lack'
  );
  t.end();
});

test('L20: the customer’s GST number the owner confirms with an older UEN is read as the file reads it; one with a stored identity stays refused', async (t) => {
  const SEPTEMBER = { from: '2026-09-01', to: '2026-09-30' };
  const OLDER = 'Sample Older Contractor & Co (synthetic)';
  const OLDER_UEN = '202699999C';
  const OLDER_GST = 'M83333333C';
  await write('create_party', {
    name: OLDER,
    role: 'Customer',
    taxId: OLDER_GST,
  });
  await identify(OLDER, OLDER_UEN);
  await contact(OLDER, {
    addressLine1: '9 Sample Crescent',
    city: 'Singapore',
    postalCode: '000009',
    country: 'Singapore',
  });
  // C5: as posted before Pacioli kept the identity (no snapshot at all),
  // which the owner's page lists for its UEN. C6: an identity kept, the
  // number not (as before Pacioli signed it): the page doesn't list it.
  n.C5 = (
    await invoice('sales', OLDER, '2026-09-03', [[6000, 'SRCA-S', 2]])
  ).name!;
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name: n.C5,
    partyLegalRegistrationSnapshot: null,
  });
  await (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, n.C5)).load();
  n.C6 = (
    await asBeforeGstn(() =>
      invoice('sales', OLDER, '2026-09-04', [[6000, 'SRCA-S', 2]])
    )
  ).name!;
  const strictOf = async (name: string) =>
    (
      await invoiceNowDocumentOf(fyo, ModelNameEnum.SalesInvoice, name, {
        strict: true,
      })
    ).file;
  const refusalOf = async (name: string) =>
    (await strictOf(name)).refusals.find(
      (x) => x.code === 'INVOICENOW_CUSTOMER_ACCOUNTING'
    );
  const page = `/invoicenow/confirm?party=${encodeURIComponent(OLDER)}`;

  const r = await check(SEPTEMBER);
  ties(t, r, 'September');
  t.deepEqual(
    [row(r, n.C5)?.slice(2), row(r, n.C6)?.slice(2)],
    [
      [
        ['PARTY_LEGAL_ID_NOT_CONFIRMED', [], false],
        ['CUSTOMER_GST_NUMBER_NOT_SIGNED', [], true],
      ],
      [['CUSTOMER_GST_NUMBER_NOT_SIGNED', [], true]],
    ],
    'C5, no stored identity: the UEN and the number; C6, an identity kept without the number: the number'
  );
  const c5 = lackOf(r, n.C5, 'CUSTOMER_GST_NUMBER_NOT_SIGNED').text;
  const c6 = lackOf(r, n.C6, 'CUSTOMER_GST_NUMBER_NOT_SIGNED').text;
  const c5File = (await refusalOf(n.C5))?.text ?? '';
  const c6File = (await refusalOf(n.C6))?.text ?? '';
  t.deepEqual(
    [
      c5.includes(page) && c5.includes('the owner’s sign-in only'),
      c6.includes('so it stays refused') && !c6.includes('/invoicenow/'),
      c5File.includes(page),
      c6File.includes('so it stays refused') &&
        !c6File.includes('/invoicenow/'),
      [c5, c6, c5File, c6File].some((x) => /later version/.test(x)),
      // #120 L30 (B2 step 3): the same way out as the page's "Need a
      // correction", in both; none where the owner's page clears it.
      [c6, c6File].every((x) => x.includes(NOT_SIGNED_WAY)),
      [c5, c5File].some((x) => x.includes('credit note and a new invoice')),
    ],
    [true, true, true, true, false, true, false],
    'readiness and the file’s refusal agree: C5 names the owner’s page for its party; C6 stays refused, its way out a credit note and a new invoice, in the same words; no promise of a later version'
  );

  // The owner confirms C5's UEN and the customer's number in one act.
  const TOKEN = 'synthetic-l20-approver-0123456789';
  const old = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  try {
    const res = await handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        headers: { authorization: `Bearer ${TOKEN}` },
        body: {
          invoiceNowLegacyIdentity: {
            party: OLDER,
            legalRegistrationNumber: OLDER_UEN,
            isIndividual: false,
            gstRegistrationNumber: OLDER_GST,
            documents: [{ schemaName: 'SalesInvoice', name: n.C5 }],
          },
          approverId: 'synthetic-owner',
          approverKind: 'human',
          reason:
            'Checked the UEN and GST number on the original invoice (synthetic)',
        },
      },
      { getFyo: () => fyo }
    );
    t.equal(res.status, 200, JSON.stringify(res.payload).slice(0, 200));
  } finally {
    if (old === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = old;
  }
  const after = await check(SEPTEMBER);
  ties(t, after, 'confirmed');
  t.deepEqual(
    [
      row(after, n.C5),
      (await strictOf(n.C5)).partyGstRegistrationNumber,
      await refusalOf(n.C5),
      row(after, n.C6)?.slice(2),
      !!(await refusalOf(n.C6)),
    ],
    [
      undefined,
      OLDER_GST,
      undefined,
      [['CUSTOMER_GST_NUMBER_NOT_SIGNED', [], true]],
      true,
    ],
    'C5 confirmed: ready, the loader reading the same number and refusing nothing for it; C6 (not on the page) still refused, by both'
  );
  t.end();
});

test('L23: InvoiceNow’s date floor, 1 November 2025: an October to December 2025 quarter is read from 1 November and says so, October’s documents neither listed nor counted; a period ending 31 October is refused; the owner’s page agrees', async (t) => {
  // Mutations caught: the floor ignored by the tool; the floor applied to
  // the period's end instead of each document's date; a straddling period
  // read from its own first day; the floor off by a day (31 October
  // counted, or 1 November left out).
  const FLOOR = 'Sample Floor Trading Pte. Ltd. (synthetic)';
  await write('create_party', { name: FLOOR, role: 'Customer' });
  await identify(FLOOR, '202655555E');
  await contact(FLOOR, {
    addressLine1: '5 Sample Crescent',
    city: 'Singapore',
    postalCode: '000005',
    country: 'Singapore',
  });
  /** As posted before Pacioli kept the identity: no snapshot at all. */
  const older = async (doc: Invoice) => {
    await fyo.db.update(ModelNameEnum.SalesInvoice, {
      name: doc.name!,
      partyLegalRegistrationSnapshot: null,
    });
    await doc.load();
    return doc.name!;
  };
  /** An SRCA-S sale stored as before Pacioli signed the number: none. */
  const unsigned = async (date: string) => {
    const doc = await invoice(
      'sales',
      FLOOR,
      date,
      [[6000, 'SRCA-S', 2]],
      {},
      'draft'
    );
    await submitAsBeforeGstn(doc);
    return doc.name!;
  };
  n.O1 = await older(
    await invoice('sales', FLOOR, '2025-10-15', [[500, 'SR']])
  );
  n.O2 = await unsigned('2025-10-31');
  n.N1 = await older(
    await invoice('sales', FLOOR, '2025-11-01', [[500, 'SR']])
  );
  n.N2 = await unsigned('2025-11-03');
  const WHY =
    'Documents dated before 1 November 2025 are outside InvoiceNow: it is the earliest date the requirement applies to any business, a newly incorporated company that registers for GST voluntarily (IRAS e-Tax Guide on the GST InvoiceNow Requirement, 3rd ed., 7 Dec 2026, 5.5(a)); every other business joins later.';
  const page = `/invoicenow/confirm?party=${encodeURIComponent(FLOOR)}`;

  const QUARTER = { from: '2025-10-01', to: '2025-12-31' };
  const r = await check(QUARTER);
  ties(t, r, 'October to December 2025');
  t.deepEqual(
    [
      r.period,
      r.readFrom,
      r.readFromText,
      listed(r),
      r.counts.documents,
      r.counts.notCounted,
    ],
    [
      QUARTER,
      '2025-11-01',
      `${WHY} So Pacioli read this period from 2025-11-01, not from 2025-10-01: its documents dated before 2025-11-01 are left out.`,
      [
        [n.N1, 'in', ['PARTY_LEGAL_ID_NOT_CONFIRMED', [], false]],
        [n.N2, 'in', ['CUSTOMER_GST_NUMBER_NOT_SIGNED', [], true]],
      ],
      2,
      { drafts: 0, cancelled: 0 },
    ],
    'read from 1 November, and said so: 1 and 3 November listed and counted; 15 and 31 October neither'
  );
  t.ok(
    lackOf(r, n.N1, 'PARTY_LEGAL_ID_NOT_CONFIRMED').text.includes(page),
    '1 November’s names the owner’s page, which lists it'
  );

  // The owner's page lists what the quarter's readiness flags for its UEN
  // (one floor, held by this spec until lic's file imports it).
  t.deepEqual(
    [
      (await olderIdentityOf(fyo, FLOOR)).documents.map((d) => d.name),
      OLDER_IDENTITY_FROM,
    ],
    [
      (r.documents as Any[])
        .filter((d) =>
          (d.lacks as Any[]).some(
            (l) => l.code === 'PARTY_LEGAL_ID_NOT_CONFIRMED'
          )
        )
        .map((d) => d.name),
      INVOICENOW_FROM,
    ],
    'the owner’s page and readiness agree on the same documents, from the same floor'
  );

  // A period starting on the floor's day: as before, nothing said of it.
  const fromFloor = await check({ from: '2025-11-01', to: '2025-12-31' });
  const { period: _asked, readFrom: _f, readFromText: _w, ...read } = r;
  const { period: _same, ...asBefore } = fromFloor;
  t.deepEqual(
    [asBefore, 'readFrom' in fromFloor, 'readFromText' in fromFloor],
    [read, false, false],
    'from 1 November: the same answer, no readFrom'
  );
  t.deepEqual(
    listed(await check({ from: '2025-11-01', to: '2025-11-01' })).map(
      (x) => x[0]
    ),
    [n.N1],
    '1 November alone: its sale, the floor’s day counted'
  );

  for (const period of [
    { from: '2025-10-01', to: '2025-10-31' },
    { from: '2025-10-31', to: '2025-10-31' },
  ]) {
    const err = await refusal(period);
    t.deepEqual(
      [err.code, err.details?.reason, err.message],
      [
        'BUSINESS_RULE_VIOLATION',
        'INVOICENOW_PERIOD_BEFORE_START',
        `The period ${period.from} to ${period.to} ends before 1 November 2025, so none of its documents is InvoiceNow data. ${WHY} Nothing was read.`,
      ],
      `${period.from} to ${period.to}: not in scope, refused, nothing read`
    );
  }
  t.end();
});

/** Reversed originals: a listed document's `credits`, and its row whole. */
const creditsOf = (r: Any, name: string) =>
  (r.documents as Any[]).find((d) => d.name === name)?.credits;
const docOf = (r: Any, name: string) =>
  (r.documents as Any[]).find((d) => d.name === name);
/**
 * Reversed documents are named whenever there are any, both ways: the
 * words exactly when counts.reversed is above 0 (none when it is 0), so a
 * ready answer with reversed documents always names them.
 */
function named(t: test.Test, r: Any, label: string) {
  ties(t, r, label);
  t.equal(
    typeof r.reversedText === 'string',
    r.counts.reversed > 0,
    `${label}: reversedText exactly when counts.reversed is above 0`
  );
  t.notOk(
    r.ready === true &&
      r.counts.reversed > 0 &&
      typeof r.reversedText !== 'string',
    `${label}: never ready with reversed documents left unnamed`
  );
  if (typeof r.reversedText === 'string')
    t.equal(
      Number(/(\d+) reversed documents?\b/.exec(r.reversedText)?.[1]),
      r.counts.reversed,
      `${label}: the words' number is counts.reversed`
    );
  // counts.reversed is counted before the limit: equal to the rows marked
  // reversed when every row to list is listed, at least them otherwise.
  const marked = (r.documents as Any[]).filter(
    (d) => d.reversed === true
  ).length;
  if (r.documentsToList === r.documentsListed)
    t.equal(
      r.counts.reversed,
      marked,
      `${label}: counts.reversed is the rows marked reversed`
    );
  else
    t.ok(
      r.counts.reversed >= marked,
      `${label}: counts.reversed, of all rows to list, at least the rows marked reversed`
    );
}
/** A credit note returning `units` of each line of `original`. */
async function reverse(
  original: string,
  date: string,
  units: number,
  state: 'posted' | 'draft' = 'posted',
  schemaName: string = ModelNameEnum.SalesInvoice
): Promise<Invoice> {
  const sale = (await fyo.doc.getDoc(schemaName, original)) as Invoice;
  const note = withReturnReason(await sale.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate(date));
  for (const item of note.items as Doc[]) await item.set('quantity', -units);
  await note.runFormulas();
  await note.sync();
  if (state === 'posted') await note.submit();
  return note;
}
/** An original reversed with one of its notes, which lacks data too. */
const NOT_READY_WITH_NOTE =
  'Not ready: other documents or the company still need something. Also, 2 reversed documents get no InvoiceNow file: 1 original whose posted credit or debit notes reverse it in full, and 1 of those notes, which lacks data too.';
const READY_WITH_NOTE =
  'Ready, except 2 reversed documents that get no InvoiceNow file: 1 original whose posted credit or debit notes reverse it in full, and 1 of those notes, which lacks data too.';
/** Two originals reversed, their notes lacking nothing, so not counted. */
const READY_TWO_ORIGINALS =
  'Ready, except 2 reversed documents that get no InvoiceNow file: originals whose posted credit or debit notes reverse them in full.';

test('reversed originals: C2’s credits from its posted notes, at any date; its lacking note C3 leaves with it only once it is reversed in full; a draft counts for nothing; a cancelled note brings both back', async (t) => {
  const partial = await check(AUGUST);
  named(t, partial, 'partial');
  const halfC2 = {
    notes: [{ name: n.C3, date: '2026-08-05', grandTotal: '6000.00' }],
    currency: 'SGD',
    total: '12000.00',
    credited: '6000.00',
    left: '6000.00',
    full: false,
  };
  t.deepEqual(
    [
      creditsOf(partial, n.C2),
      row(partial, n.C2),
      row(partial, n.C3),
      Object.keys(docOf(partial, n.C3)),
      partial.counts.reversed,
      partial.reversedText,
    ],
    [
      halfC2,
      [n.C2, 'in', ['CUSTOMER_GST_NUMBER_NOT_SIGNED', [], true]],
      [n.C3, 'in', ['CUSTOMER_GST_NUMBER_NOT_SIGNED', [], true]],
      ['schemaName', 'type', 'name', 'date', 'party', 'scope', 'lacks'],
      0,
      undefined,
    ],
    'C2, an SRCA-S sale of 12,000.00 (GST 0), half credited by C3: partial, 6,000.00 left, listed with its lack; C3 stays as it is, with neither credits nor a link; none reversed'
  );

  // The rest, as a draft dated after the period: it counts for nothing.
  const rest = await reverse(n.C2, '2026-09-10', 1, 'draft');
  const draft = await check(AUGUST);
  named(t, draft, 'a draft note');
  t.deepEqual(
    [creditsOf(draft, n.C2), draft.counts.reversed],
    [halfC2, 0],
    'a draft note for the rest: still half credited'
  );

  // Posted, though dated after the period: C2 is reversed in full.
  await rest.submit();
  const full = await check(AUGUST);
  named(t, full, 'reversed');
  t.deepEqual(
    [
      creditsOf(full, n.C2),
      row(full, n.C2),
      docOf(full, n.C3).reverses,
      row(full, n.C3),
      [docOf(full, n.C2).reversed, docOf(full, n.C3).reversed],
      full.counts.reversed,
      full.ready,
      full.reversedText,
    ],
    [
      {
        notes: [
          { name: n.C3, date: '2026-08-05', grandTotal: '6000.00' },
          { name: rest.name, date: '2026-09-10', grandTotal: '6000.00' },
        ],
        currency: 'SGD',
        total: '12000.00',
        credited: '12000.00',
        left: '0.00',
        full: true,
      },
      [n.C2, 'in', ['CUSTOMER_GST_NUMBER_NOT_SIGNED', [], true]],
      n.C2,
      [n.C3, 'in', ['CUSTOMER_GST_NUMBER_NOT_SIGNED', [], true]],
      [true, true],
      2,
      false,
      NOT_READY_WITH_NOTE,
    ],
    'the note for the rest, posted, dated 10 September, counts in August: C2 reversed in full, its lack kept; C3, lacking data itself, leaves with it (reverses C2), its lack kept; both counted reversed; C4 still lacks, so not ready, in words naming the two'
  );

  // Cancelled: both back as they were.
  await rest.cancel();
  const back = await check(AUGUST);
  named(t, back, 'cancelled');
  t.deepEqual(
    [
      creditsOf(back, n.C2),
      'reverses' in docOf(back, n.C3),
      'reversed' in docOf(back, n.C2) || 'reversed' in docOf(back, n.C3),
      back.counts.reversed,
      back.reversedText,
    ],
    [halfC2, false, false, 0, undefined],
    'the note cancelled: C2 half credited again, C3 without its link, neither marked, none reversed'
  );
  t.end();
});

const OCTOBER = { from: '2026-10-01', to: '2026-10-31' };
const NOVEMBER = { from: '2026-11-01', to: '2026-11-30' };
const DECEMBER = { from: '2026-12-01', to: '2026-12-10' };
const CA_REVERSED = 'Sample Reversed Customer (synthetic)';

test('reversed originals: an SRCA-S sale and its note, both posted without the customer’s number, the only documents lacking: ready, except the two, in words', async (t) => {
  await write('create_party', { name: CA_REVERSED, role: 'Customer' });
  await identify(CA_REVERSED, '202699999C');
  await contact(CA_REVERSED, {
    addressLine1: '9 Sample Crescent',
    city: 'Singapore',
    postalCode: '000009',
    country: 'Singapore',
  });
  const sold = await invoice(
    'sales',
    CA_REVERSED,
    '2026-11-02',
    [[6000, 'SRCA-S', 2]],
    {},
    'draft'
  );
  await submitAsBeforeGstn(sold);
  const note = await reverse(sold.name!, '2026-11-03', 2);
  const r = await check(NOVEMBER);
  named(t, r, 'November');
  t.deepEqual(
    [
      listed(r),
      creditsOf(r, sold.name!)?.full,
      docOf(r, note.name!)?.reverses,
      r.counts.withLacks,
      r.counts.reversed,
      r.companyLacks,
      r.ready,
      r.reversedText,
    ],
    [
      [
        [sold.name, 'in', ['CUSTOMER_GST_NUMBER_NOT_SIGNED', [], true]],
        [note.name, 'in', ['CUSTOMER_GST_NUMBER_NOT_SIGNED', [], true]],
      ],
      true,
      sold.name,
      2,
      2,
      [],
      true,
      READY_WITH_NOTE,
    ],
    'the sale reversed in full by its note; the note, lacking the number too, leaves with it; nothing else lacks: ready, except the two, named, the note as one of those notes'
  );
  t.end();
});

test('reversed originals: a paid sale reversed later; a legacy total not in whole cents; an invoice with negative lines and no link never counts', async (t) => {
  // An invoice with a negative line and no link: not a note.
  const unlinked = await invoice('sales', CA_NONE, '2026-10-15', [
    [-6000, 'SRCA-S', 1],
  ]);
  const october = await check(OCTOBER);
  named(t, october, 'October');
  t.deepEqual(
    [
      lackOf(october, unlinked.name!, 'LINE_NEGATIVE_ON_INVOICE')?.lines,
      Object.keys(docOf(october, unlinked.name!) ?? {}).filter(
        (x) => x === 'credits' || x === 'reverses'
      ),
    ],
    [[1], []],
    'flagged LINE_NEGATIVE_ON_INVOICE itself, with neither credits nor a link'
  );

  // Each original listed by a lack of its own: its UUID blanked in the
  // database (as in1c's), again before each read, as a note's posting
  // saves its original.
  const blank = async (...names: string[]) => {
    for (const name of names) {
      await fyo.db.update(ModelNameEnum.SalesInvoice, {
        name,
        documentUuid: null,
      });
      fyo.doc.removeFromCache(ModelNameEnum.SalesInvoice, name);
    }
  };
  // A paid sale, then half credited: partial, though nothing is outstanding.
  const paid = await invoice('sales', CA_NONE, '2026-12-01', [
    [6000, 'SRCA-S', 2],
  ]);
  const pay = (await (paid as Any).getPayment()) as Any;
  await pay.sync();
  await pay.submit();
  const outstanding = async () =>
    String(
      ((await fyo.db.get(ModelNameEnum.SalesInvoice, paid.name!)) as Any)
        .outstandingAmount
    );
  const unpaid = await outstanding();
  await reverse(paid.name!, '2026-12-02', 1);
  await blank(paid.name!);
  const half = await check(DECEMBER);
  named(t, half, 'paid, half credited');
  t.deepEqual(
    [
      unpaid,
      creditsOf(half, paid.name!)?.left,
      creditsOf(half, paid.name!)?.full,
      half.counts.reversed,
    ],
    ['0', '6000.00', false, 0],
    'paid in full, then half credited: nothing outstanding, but 6,000.00 not yet credited; the unlinked negative invoice of the same customer counts for nothing'
  );
  await reverse(paid.name!, '2026-12-03', 1);

  // A legacy sale whose total isn't in whole cents (as before Pacioli
  // rounded), reversed by two notes of its lines' amounts.
  const legacy = await invoice('sales', CA_NONE, '2026-12-04', [
    [6000, 'SRCA-S', 2],
  ]);
  await reverse(legacy.name!, '2026-12-05', 1);
  await reverse(legacy.name!, '2026-12-06', 1);
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name: legacy.name!,
    grandTotal: '12000.004',
  });
  await blank(paid.name!, legacy.name!);
  const r = await check(DECEMBER);
  named(t, r, 'December');
  const brief = (name: string) => {
    const c = creditsOf(r, name);
    return (
      c && [
        c.notes.map((x: Any) => [x.date, x.grandTotal]),
        c.total,
        c.credited,
        c.left,
        c.full,
      ]
    );
  };
  t.deepEqual(
    [
      brief(paid.name!),
      brief(legacy.name!),
      r.counts.reversed,
      r.ready,
      r.reversedText,
    ],
    [
      [
        [
          ['2026-12-02', '6000.00'],
          ['2026-12-03', '6000.00'],
        ],
        '12000.00',
        '12000.00',
        '0.00',
        true,
      ],
      [
        [
          ['2026-12-05', '6000.00'],
          ['2026-12-06', '6000.00'],
        ],
        '12000.00',
        '12000.00',
        '0.00',
        true,
      ],
      2,
      true,
      READY_TWO_ORIGINALS,
    ],
    'the paid sale reversed later: full; the legacy total of 12,000.004 is 12,000.00 to the cent: full; both reversed, their notes signed and lacking nothing: ready, except the two, named as originals only, since their notes get their files'
  );
  const first = await check({ ...DECEMBER, limit: 1 });
  named(t, first, 'December, limit 1');
  t.deepEqual(
    [
      first.documents.map((d: Any) => [d.name, d.reversed]),
      first.documentsListed,
      first.documentsToList,
      first.counts.reversed,
      first.reversedText,
    ],
    [[[paid.name, true]], 1, 2, 2, READY_TWO_ORIGINALS],
    'a limit below the reversed rows: one listed, but counts.reversed and the words keep both'
  );
  t.end();
});

const LATE_OCTOBER = { from: '2026-10-20', to: '2026-10-26' };
const NO_NUMBER_SUPPLIER = 'Sample Unnumbered Supplier (synthetic)';
const UNADDRESSED = 'Sample Unaddressed Customer (synthetic)';

test('reversed originals: only one that needs a correction; a lack someone can still clear, or a customer to check, keeps it and its note where they are', async (t) => {
  await write('create_party', { name: NO_NUMBER_SUPPLIER, role: 'Supplier' });
  await identify(NO_NUMBER_SUPPLIER, '202611111D');
  await contact(NO_NUMBER_SUPPLIER, {
    addressLine1: '11 Sample Road',
    city: 'Singapore',
    postalCode: '000011',
    country: 'Singapore',
  });
  await write('create_party', { name: UNADDRESSED, role: 'Customer' });
  await identify(UNADDRESSED, '202622222E');
  // A purchase whose only lack the agent clears (the supplier's GST
  // number), reversed in full by its debit note.
  const bought = await invoice('purchase', NO_NUMBER_SUPPLIER, '2026-10-20', [
    [600, 'TX'],
  ]);
  const debit = await reverse(
    bought.name!,
    '2026-10-21',
    1,
    'posted',
    ModelNameEnum.PurchaseInvoice
  );
  // A sale whose only lack is its customer's address as posted (checked
  // against the customer), reversed in full by its credit note.
  const sold = await invoice('sales', UNADDRESSED, '2026-10-22', [
    [1000, 'SR'],
  ]);
  const credit = await reverse(sold.name!, '2026-10-23', 1);
  const marks = (r: Any) =>
    [bought.name!, debit.name!, sold.name!, credit.name!].map((name) => [
      name,
      creditsOf(r, name)?.full ?? null,
      docOf(r, name)?.reverses ?? null,
      docOf(r, name)?.reversed ?? null,
    ]);

  const r = await check(LATE_OCTOBER);
  named(t, r, 'late October');
  t.deepEqual(
    [listed(r), marks(r), r.counts.reversed, r.ready, r.reversedText],
    [
      [
        [bought.name, 'in', ['SUPPLIER_NO_GST_NUMBER', [], false]],
        [debit.name, 'in', ['SUPPLIER_NO_GST_NUMBER', [], false]],
        [sold.name, 'in', ['PARTY_NO_ADDRESS', [], true]],
        [credit.name, 'in', ['PARTY_NO_ADDRESS', [], true]],
      ],
      [
        [bought.name, true, null, null],
        [debit.name, null, null, null],
        [sold.name, true, null, null],
        [credit.name, null, null, null],
      ],
      0,
      false,
      undefined,
    ],
    'both reversed in full (credits full), but neither needs a correction: the purchase’s lack the agent clears, the sale’s customer to check; not reversed, their notes unlinked, none counted, not ready'
  );

  // The purchase also lacks its UUID now, which nothing outside it clears:
  // it needs a correction, so it is reversed, and its debit note with it.
  await fyo.db.update(ModelNameEnum.PurchaseInvoice, {
    name: bought.name!,
    documentUuid: null,
  });
  fyo.doc.removeFromCache(ModelNameEnum.PurchaseInvoice, bought.name!);
  const later = await check(LATE_OCTOBER);
  named(t, later, 'late October, the UUID blanked');
  t.deepEqual(
    [
      row(later, bought.name!),
      marks(later),
      later.counts.reversed,
      later.ready,
      later.reversedText,
    ],
    [
      [
        bought.name,
        'in',
        ['SUPPLIER_NO_GST_NUMBER', [], false],
        ['DOCUMENT_NO_UUID', [], true],
      ],
      [
        [bought.name, true, null, true],
        [debit.name, null, bought.name, true],
        [sold.name, true, null, null],
        [credit.name, null, null, null],
      ],
      2,
      false,
      NOT_READY_WITH_NOTE,
    ],
    'a lack to correct beside the one the agent clears: the purchase is reversed and its debit note leaves with it; the sale to check stays; not ready, the two named'
  );
  const cut = await check({ ...LATE_OCTOBER, limit: 1 });
  named(t, cut, 'late October, limit 1');
  t.deepEqual(
    [
      cut.documents.map((d: Any) => [d.name, d.reversed]),
      cut.documentsListed,
      cut.documentsToList,
      cut.counts.reversed,
      cut.reversedText,
    ],
    [[[bought.name, true]], 1, 4, 2, NOT_READY_WITH_NOTE],
    'a limit that keeps the reversed purchase but cuts its listed debit note: counts.reversed and the words still count the note'
  );
  t.ok(
    (AGENT_TOOLS[TOOL].description as string).includes(
      'A credit or debit note dated in a later period than its original is listed in that period as it is, not as reversed.'
    ),
    'the description states the limit: a note in a later period than its original is listed as it is'
  );
  t.end();
});

const LATE_DECEMBER = { from: '2026-12-20', to: '2026-12-31' };

test('reversed originals: a USD sale reversed in full by its USD credit note, compared in its own currency, not the company’s', async (t) => {
  const sold = await invoice(
    'sales',
    USD_CUSTOMER,
    '2026-12-21',
    [[100, 'SR']],
    { exchangeRate: 1.35 }
  );
  const credit = await reverse(sold.name!, '2026-12-22', 1);
  // Listed by a lack nothing outside it clears: its UUID blanked.
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name: sold.name!,
    documentUuid: null,
  });
  fyo.doc.removeFromCache(ModelNameEnum.SalesInvoice, sold.name!);
  const r = await check(LATE_DECEMBER);
  named(t, r, 'late December, in USD');
  const c = creditsOf(r, sold.name!);
  t.deepEqual(
    [
      c?.notes.map((x: Any) => x.name),
      c?.currency,
      c?.total,
      c?.credited,
      c?.full,
      docOf(r, sold.name!)?.reversed,
      r.counts.reversed,
      r.reversedText,
    ],
    [
      [credit.name],
      'USD',
      '109.00',
      '109.00',
      true,
      true,
      1,
      'Ready, except 1 reversed document that gets no InvoiceNow file: an original whose posted credit or debit notes reverse it in full.',
    ],
    'the USD sale and its USD note compared in USD: credits in USD, full, reversed; its note lacks nothing and isn’t counted'
  );
  t.end();
});

test('close the company', async (t) => {
  await fyo.close();
  t.end();
});
