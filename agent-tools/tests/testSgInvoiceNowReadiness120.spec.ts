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
 * All names, numbers and figures are made up (shared rule 9).
 */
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
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { AGENT_TOOLS } from '../registry';
import {
  checkInvoiceNowDocument,
  InvoiceNowAddress,
  InvoiceNowDocument,
  invoiceNowCompanyLacks,
  invoiceNowCounted,
  invoiceNowLacks,
  invoiceNowLineScope,
  invoiceNowScope,
  INVOICENOW_IN_SCOPE,
  INVOICENOW_NOT_YET,
  INVOICENOW_OUT_OF_SCOPE,
} from '../sgInvoiceNow/readiness';
import { GST_F5_INVOICENOW } from '../tools/sgGstF5';
import {
  INVOICENOW_CUSTOMER_EXCEPTION_WHY,
  INVOICENOW_READINESS_NOTE,
} from '../tools/sgInvoiceNowReadiness';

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
/* The tool                                                            */
/* ------------------------------------------------------------------ */

const fyo: Fyo = getTestFyo();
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
    r.notYetInPacioli.map((x: Any) => [x.code, x.slice]),
    [['SUPPLIER_PEPPOL_ID', '3d']],
    'in1c: the four in2a stores are checked now; only a supplier’s Peppol ID is left'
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

test('close the company', async (t) => {
  await fyo.close();
  t.end();
});
