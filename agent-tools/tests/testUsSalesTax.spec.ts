/**
 * Pacioli (#30): US sales tax liability by jurisdiction, on a synthetic US
 * company (preview, needs local review).
 *
 * July 2026, by hand (tax rounded per account per invoice by the core):
 *
 * - June: S0 to Tax Customer CA, 100.00 on "CA LA 8.5" (California 6%, Los
 *   Angeles County 2.5%): CA 6.00, LA 2.50 (July's opening balances).
 * - S1 (07-03) Tax Customer CA, 3 × 33.33 = 99.99 on "CA LA 8.5":
 *   CA 5.9994 → 6.00, LA 2.49975 → 2.50.
 * - S2 (07-08) Tax Customer NV, 2 × 100.00 on "NV 6.85": 13.70.
 * - S3 (07-10) Tax Customer CA, 10.40 on "Alpha City 1" and 10.30 on "Beta
 *   City 1.5", both on City Tax Payable: 0.104 + 0.1545 = 0.2585, posted
 *   0.26; the shares round to 0.10 + 0.15, the cent left goes to the
 *   larger (Beta): 0.10 and 0.16.
 * - S4 (07-12) Tax Exempt Buyer (California, exempt, certificate
 *   EX-CA-001), 500.00 with no tax: exempt sales.
 * - S6 (07-16) Tax Customer NV, 30.00 with no tax: not taxed, Nevada.
 * - S5 (07-15) Tax Customer NV, 40.00 on "Legacy 5" (Old Tax Payable, no
 *   jurisdiction): 2.00, unassigned.
 * - C1 (07-20) credit note against S1, 1 × 33.33: CA −1.9998 → −2.00, LA
 *   −0.83325 → −0.83.
 * - J1 (07-31) CA tax paid: Dr CA Sales Tax Payable 4.00, Cr bank.
 *
 * August: the exemption kept on the invoice (lead r15): A1 (08-05) to the
 * exempt buyer taxed anyway (EXEMPT_CUSTOMER_TAXED), its flag cleared
 * after, a credit note C2 (08-12) against S4 still exempt.
 *
 * All names and figures are made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import type { SalesTaxLiabilityResult } from 'reports/us/salesTaxLiability';
import { postingContentHash } from 'models/posting/postingContent';
import { handleViewRequest } from '../viewHttp';
import { SALES_TAX_CSV_COLUMNS } from '../tools/salesTax';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { principalKey } from '../selfApproval';
import { jurisdictionKey } from 'regional/us/jurisdiction';

const APPROVER_TOKEN = 'test-approver-token-ustax-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const JULY = { fromDate: '2026-07-01', toDate: '2026-07-31' };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `ustax-${tool}-${++seq}`,
    agentId: 'ustax-agent',
    reason: 'US sales tax test',
    ...input,
  });
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (e) {
    return e as Any;
  }
  throw new Error(`${tool} did not fail`);
}
async function post(docs: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents: docs });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== docs.length)
    throw new Error(JSON.stringify(out.stoppedAt));
}
const sale = async (
  party: string,
  date: string,
  items: [string, number, string, string | null][]
) =>
  (
    await write('create_draft_sales_invoice', {
      party,
      date,
      items: items.map(([item, quantity, rate, tax]) => ({
        item,
        quantity,
        rate,
        tax,
      })),
    })
  ).name as string;
const S = (name: string) => ({ schemaName: 'SalesInvoice', name });
const D: Record<string, string> = {};
const AUGUST = { fromDate: '2026-08-01', toDate: '2026-08-31' };
const liability = async (period = JULY) =>
  (await read('get_sales_tax_liability', period)) as SalesTaxLiabilityResult;
/** As the UI sets it: the party's exemption, on the model. */
async function setExempt(
  party: string,
  exempt: boolean,
  certificate: string | null
) {
  const doc = await fyo.doc.getDoc('Party', party);
  await doc.set('salesTaxExempt', exempt);
  await doc.set('exemptionCertificate', certificate);
  await doc.sync();
}

test('setup: a US company, its sales tax accounts and templates', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Ustax Synthetic Inc',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);

  for (const name of [
    'CA Sales Tax Payable',
    'LA County Tax Payable',
    'NV Sales Tax Payable',
    'City Tax Payable',
    'Old Tax Payable',
  ]) {
    await write('create_account', {
      name,
      parentAccount: 'Duties and Taxes',
      isGroup: false,
    });
  }
  const template = (
    name: string,
    rows: [string, string, string | null, string | null][]
  ) =>
    write('create_tax_template', {
      name,
      details: rows.map(([account, rate, jurisdiction, jurisdictionType]) => ({
        account,
        rate,
        ...(jurisdiction ? { jurisdiction, jurisdictionType } : {}),
      })),
    });
  const caLa = await template('CA LA 8.5', [
    ['CA Sales Tax Payable', '6', 'California', 'State'],
    ['LA County Tax Payable', '2.5', 'Los Angeles County', 'County'],
  ]);
  t.deepEqual(
    caLa.details.map((d: Any) => [
      d.account,
      d.rate,
      d.jurisdiction,
      d.jurisdictionType,
    ]),
    [
      ['CA Sales Tax Payable', 6, 'California', 'State'],
      ['LA County Tax Payable', 2.5, 'Los Angeles County', 'County'],
    ],
    'a template row names its jurisdiction'
  );
  await template('NV 6.85', [
    ['NV Sales Tax Payable', '6.85', 'Nevada', 'State'],
  ]);
  await template('Alpha City 1', [
    ['City Tax Payable', '1', 'Alpha City', 'City'],
  ]);
  await template('Beta City 1.5', [
    ['City Tax Payable', '1.5', 'Beta City', 'City'],
  ]);
  const legacy = await template('Legacy 5', [
    ['Old Tax Payable', '5', null, null],
  ]);
  t.deepEqual(
    [legacy.details[0].jurisdiction, legacy.details[0].jurisdictionType],
    [null, null],
    'a row without one: null'
  );
  t.equal(
    (
      await fails('create_tax_template', {
        name: 'Typeless',
        details: [
          {
            account: 'City Tax Payable',
            rate: '1',
            jurisdictionType: 'City',
          },
        ],
      })
    ).code,
    'VALIDATION_ERROR',
    'a jurisdiction type without a jurisdiction: refused'
  );

  for (const [name, state] of [
    ['Tax Customer CA', 'California'],
    ['Tax Customer NV', 'Nevada'],
    ['Tax Exempt Buyer', 'California'],
  ]) {
    await write('create_party', { name, role: 'Customer' });
    await write('set_party_contact', {
      party: name,
      address: {
        addressLine1: '1 Synthetic Road',
        city: 'Synthetic City',
        state,
        country: 'United States',
      },
    });
  }
  await setExempt('Tax Exempt Buyer', true, 'EX-CA-001');
  const income = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Income' },
      orderBy: 'name',
    })) as Any[]
  )[0].name;
  const expense = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      orderBy: 'name',
    })) as Any[]
  )[0].name;
  await write('create_item', {
    name: 'Tax Widget',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: income,
    expenseAccount: expense,
    rate: '100.00',
    tax: null,
  });
  await write('create_item', {
    name: 'Tax Gadget',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: income,
    expenseAccount: expense,
    rate: '10.00',
    tax: null,
  });
  t.pass('accounts, templates, customers and items');
});

test('the sales of June and July, a credit note and a payment of tax', async (t) => {
  D.S0 = await sale('Tax Customer CA', '2026-06-20', [
    ['Tax Widget', 1, '100.00', 'CA LA 8.5'],
  ]);
  D.S1 = await sale('Tax Customer CA', '2026-07-03', [
    ['Tax Widget', 3, '33.33', 'CA LA 8.5'],
  ]);
  D.S2 = await sale('Tax Customer NV', '2026-07-08', [
    ['Tax Widget', 2, '100.00', 'NV 6.85'],
  ]);
  D.S3 = await sale('Tax Customer CA', '2026-07-10', [
    ['Tax Widget', 1, '10.40', 'Alpha City 1'],
    ['Tax Gadget', 1, '10.30', 'Beta City 1.5'],
  ]);
  D.S4 = await sale('Tax Exempt Buyer', '2026-07-12', [
    ['Tax Widget', 5, '100.00', null],
  ]);
  D.S5 = await sale('Tax Customer NV', '2026-07-15', [
    ['Tax Widget', 1, '40.00', 'Legacy 5'],
  ]);
  D.S6 = await sale('Tax Customer NV', '2026-07-16', [
    ['Tax Gadget', 3, '10.00', null],
  ]);
  await post(['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6'].map((k) => S(D[k])));
  const copy = async (name: string) =>
    (
      (await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['customerTaxExempt', 'exemptionCertificate'],
        filters: { name },
      })) as Any[]
    ).map((r) => [!!r.customerTaxExempt, r.exemptionCertificate ?? null])[0];
  t.deepEqual(
    [await copy(D.S4), await copy(D.S1)],
    [
      [true, 'EX-CA-001'],
      [false, null],
    ],
    "each invoice keeps its customer's exemption as it was made"
  );
  D.C1 = (
    await write('create_draft_credit_note', {
      returnReason: 'Goods returned (test)',
      invoiceType: 'SalesInvoice',
      invoice: D.S1,
      date: '2026-07-20',
      lines: [{ item: 'Tax Widget', quantity: 1 }],
    })
  ).name as string;
  await post([S(D.C1)]);
  const bank = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, accountType: 'Bank' },
      orderBy: 'name',
    })) as Any[]
  )[0].name;
  D.J1 = (
    await write('create_draft_journal_entry', {
      date: '2026-07-31',
      referenceNumber: 'CA-TAX-JUN',
      userRemark: 'synthetic sales tax payment',
      lines: [
        { account: 'CA Sales Tax Payable', debit: '4.00' },
        { account: bank, credit: '4.00' },
      ],
    })
  ).name as string;
  await post([{ schemaName: 'JournalEntry', name: D.J1 }]);
  const tax = async (name: string) =>
    (
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'credit', 'debit'],
        filters: { referenceName: name, reverted: false },
      })) as Any[]
    )
      .filter((r) => / Tax Payable$/.test(r.account))
      .map((r) => [r.account, Number(r.credit) - Number(r.debit)])
      .sort();
  t.deepEqual(
    [await tax(D.S1), await tax(D.S3), await tax(D.C1)],
    [
      [
        ['CA Sales Tax Payable', 6],
        ['LA County Tax Payable', 2.5],
      ],
      [['City Tax Payable', 0.26]],
      [
        ['CA Sales Tax Payable', -2],
        ['LA County Tax Payable', -0.83],
      ],
    ],
    'the core posted the tax by hand: per account, rounded once'
  );
});

test('by jurisdiction: taxable sales, tax, credit notes apart', async (t) => {
  const out = await liability();
  const rows = out.jurisdictions.map((r) => [
    r.jurisdiction,
    r.jurisdictionType,
    r.account,
    r.rate,
    r.taxableSales,
    r.salesTax,
    r.taxableReturns,
    r.returnsTax,
    r.taxable,
    r.tax,
    r.invoices,
    r.creditNotes,
  ]);
  t.deepEqual(
    rows,
    [
      [
        'Alpha City',
        'City',
        'City Tax Payable',
        1,
        '10.40',
        '0.10',
        '0.00',
        '0.00',
        '10.40',
        '0.10',
        1,
        0,
      ],
      [
        'Beta City',
        'City',
        'City Tax Payable',
        1.5,
        '10.30',
        '0.16',
        '0.00',
        '0.00',
        '10.30',
        '0.16',
        1,
        0,
      ],
      [
        'California',
        'State',
        'CA Sales Tax Payable',
        6,
        '99.99',
        '6.00',
        '-33.33',
        '-2.00',
        '66.66',
        '4.00',
        1,
        1,
      ],
      [
        'Los Angeles County',
        'County',
        'LA County Tax Payable',
        2.5,
        '99.99',
        '2.50',
        '-33.33',
        '-0.83',
        '66.66',
        '1.67',
        1,
        1,
      ],
      [
        'Nevada',
        'State',
        'NV Sales Tax Payable',
        6.85,
        '200.00',
        '13.70',
        '0.00',
        '0.00',
        '200.00',
        '13.70',
        1,
        0,
      ],
      [
        null,
        null,
        'Old Tax Payable',
        5,
        '40.00',
        '2.00',
        '0.00',
        '0.00',
        '40.00',
        '2.00',
        1,
        0,
      ],
    ],
    'by hand: a combined template splits, a shared account splits by its rows, a credit note reduces its jurisdictions, an unnamed row is unassigned'
  );
  for (const r of out.jurisdictions) {
    t.ok(
      Math.abs(Number(r.salesTax) - (Number(r.taxableSales) * r.rate) / 100) <=
        0.01,
      `${
        r.jurisdiction ?? 'unassigned'
      }: its tax is its rate × its taxable sales, within a cent`
    );
  }
  t.deepEqual(
    out.issues.map((i) => [i.code, i.invoice]),
    [['JURISDICTION_MISSING', D.S5]],
    'the unassigned row is named once'
  );
});

test('by account: the tax ties to the ledger; payments and the amount owed', async (t) => {
  const out = await liability();
  t.deepEqual(
    out.accounts.map((a) => [
      a.account,
      a.opening,
      a.invoiceTax,
      a.otherMovement,
      a.closing,
      a.byJurisdiction,
      a.ties,
    ]),
    [
      ['CA Sales Tax Payable', '6.00', '4.00', '-4.00', '6.00', '4.00', true],
      ['City Tax Payable', '0.00', '0.26', '0.00', '0.26', '0.26', true],
      ['LA County Tax Payable', '2.50', '1.67', '0.00', '4.17', '1.67', true],
      ['NV Sales Tax Payable', '0.00', '13.70', '0.00', '13.70', '13.70', true],
      ['Old Tax Payable', '0.00', '2.00', '0.00', '2.00', '2.00', true],
    ],
    "by hand: June's tax the opening, July's invoices and notes, the payment, what is owed"
  );
  t.ok(out.ties, 'every account ties');
  t.deepEqual(
    out.accounts.find((a) => a.account === 'CA Sales Tax Payable')!.other,
    [
      {
        referenceType: 'JournalEntry',
        referenceName: D.J1,
        date: '2026-07-31',
        amount: '-4.00',
      },
    ],
    'the payment to the state is the other movement'
  );
});

test('untaxed sales: exempt and not taxed, by the state the invoice kept', async (t) => {
  const out = await liability();
  t.deepEqual(
    [out.exempt, out.notTaxed],
    [
      [
        {
          state: 'California',
          amount: '500.00',
          invoices: 1,
          certificates: ['EX-CA-001'],
        },
      ],
      [{ state: 'Nevada', amount: '30.00', invoices: 1 }],
    ],
    "the exempt buyer's sale with its certificate; the untaxed Nevada sale apart"
  );
  // A later move of the customer does not move a posted sale (#50).
  await write('set_party_contact', {
    party: 'Tax Exempt Buyer',
    address: {
      addressLine1: '2 Synthetic Road',
      city: 'Synthetic City',
      state: 'Oregon',
      country: 'United States',
    },
  });
  t.deepEqual(
    (await liability()).exempt.map((r) => r.state),
    ['California'],
    'the customer moved to Oregon: the sale stays in California'
  );
  await write('set_party_contact', {
    party: 'Tax Exempt Buyer',
    address: {
      addressLine1: '1 Synthetic Road',
      city: 'Synthetic City',
      state: 'California',
      country: 'United States',
    },
  });
});

test('the exemption is kept on the invoice: no cascade, out of the hash', async (t) => {
  const copy = async (name: string) =>
    (
      (await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['customerTaxExempt', 'exemptionCertificate'],
        filters: { name },
      })) as Any[]
    ).map((r) => [!!r.customerTaxExempt, r.exemptionCertificate ?? null])[0];
  // While exempt: A1 taxed anyway (posted), A2 a draft, approved.
  D.A1 = await sale('Tax Exempt Buyer', '2026-08-05', [
    ['Tax Widget', 1, '100.00', 'CA LA 8.5'],
  ]);
  await post([S(D.A1)]);
  D.A2 = await sale('Tax Exempt Buyer', '2026-08-06', [
    ['Tax Gadget', 2, '10.00', null],
  ]);
  const hash = async (name: string) =>
    postingContentHash(
      await fyo.doc.getDoc('SalesInvoice', name, { skipDocumentCache: true })
    );
  const h2 = await hash(D.A2);
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: D.A2,
  });
  const { decideApproval } = await import('../approvals');
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'h',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  // A3: an open draft whose approval is still pending (core-dev-2's note 1,
  // as #45 pinned due dates: the approval's projection must not re-copy).
  D.A3 = await sale('Tax Exempt Buyer', '2026-08-07', [
    ['Tax Gadget', 1, '10.00', null],
  ]);
  const h3 = await hash(D.A3);
  const req3 = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: D.A3,
  });

  // The customer loses the exemption.
  await setExempt('Tax Exempt Buyer', false, null);
  const pending = await read('get_approval', { id: req3.approval.id });
  const { loadProjected } = await import('../approvals');
  const projected = await loadProjected(fyo, 'SalesInvoice', D.A3);
  t.deepEqual(
    [!!projected.customerTaxExempt, projected.exemptionCertificate ?? null],
    [true, 'EX-CA-001'],
    'the projection (what approvals and the gate see) keeps the copy'
  );
  t.deepEqual(
    [
      pending.status,
      pending.effectiveStatus,
      pending.staleCause,
      await copy(D.A3),
      await hash(D.A3),
    ],
    ['pending', 'stale', 'CUSTOMER_EXEMPTION_CHANGED', [true, 'EX-CA-001'], h3],
    "a pending approval no longer counts once the customer's exemption is gone (small points for v0.4.73, #407), by that cause: the draft's copy and hash do not change"
  );
  const a2 = await fyo.doc.getDoc('SalesInvoice', D.A2, {
    skipDocumentCache: true,
  });
  await a2.sync();
  const status = await read('get_approval', { id: req.approval.id });
  t.deepEqual(
    [await copy(D.S4), await copy(D.A1), await copy(D.A2)],
    [
      [true, 'EX-CA-001'],
      [true, 'EX-CA-001'],
      [true, 'EX-CA-001'],
    ],
    'posted invoices and a draft saved again keep the exemption they were made with'
  );
  t.deepEqual(
    [
      await hash(D.A2),
      status.status,
      status.effectiveStatus,
      status.staleCause,
    ],
    [h2, 'approved', 'stale', 'CUSTOMER_EXEMPTION_CHANGED'],
    'the draft hashes as approved; only the customer’s exemption stops its approval'
  );
  a2.customerTaxExempt = false;
  a2.exemptionCertificate = null;
  t.notEqual(
    postingContentHash(a2),
    h2,
    'the copies are in the posting content (issue 407)'
  );
  t.deepEqual(
    (await liability()).exempt,
    [
      {
        state: 'California',
        amount: '500.00',
        invoices: 1,
        certificates: ['EX-CA-001'],
      },
    ],
    "July's exempt sales are unchanged by the customer's new flag"
  );

  // A real change of customer copies again; the same customer again does not.
  const draft = await fyo.doc.getDoc('SalesInvoice', D.A2, {
    skipDocumentCache: true,
  });
  await draft.set('party', 'Tax Customer CA');
  await draft.sync();
  t.deepEqual(
    await copy(D.A2),
    [false, null],
    'another customer: copied again'
  );
  await setExempt('Tax Customer CA', true, 'EX-CA-777');
  const again = await fyo.doc.getDoc('SalesInvoice', D.A2, {
    skipDocumentCache: true,
  });
  await again.set('party', 'Tax Customer CA');
  await again.sync();
  t.deepEqual(
    await copy(D.A2),
    [false, null],
    'its customer set again, unchanged: no copy'
  );
  await setExempt('Tax Customer CA', false, null);
  await write('discard_draft', { schemaName: 'SalesInvoice', name: D.A2 });

  // A credit note takes its invoice's copy, not the customer's flag now.
  D.C2 = (
    await write('create_draft_credit_note', {
      returnReason: 'Goods returned (test)',
      invoiceType: 'SalesInvoice',
      invoice: D.S4,
      date: '2026-08-12',
      lines: [{ item: 'Tax Widget', quantity: 1 }],
    })
  ).name as string;
  t.deepEqual(
    await copy(D.C2),
    [true, 'EX-CA-001'],
    "the credit note keeps S4's exemption"
  );
  await post([S(D.C2)]);

  const aug = await liability(AUGUST);
  t.deepEqual(
    [
      aug.jurisdictions.map((r) => [
        r.jurisdiction,
        r.taxableSales,
        r.salesTax,
      ]),
      aug.exempt,
      aug.issues.map((i) => [i.code, i.invoice]),
    ],
    [
      [
        ['California', '100.00', '6.00'],
        ['Los Angeles County', '100.00', '2.50'],
      ],
      [
        {
          state: 'California',
          amount: '-100.00',
          invoices: 1,
          certificates: ['EX-CA-001'],
        },
      ],
      [['EXEMPT_CUSTOMER_TAXED', D.A1]],
    ],
    'August: the taxed sale to an exempt customer named, its tax by jurisdiction; the credit note reduces exempt sales'
  );
});

test('a used template is frozen in the core', async (t) => {
  const tryRate = async (template: string, rate: number) => {
    const tax = await fyo.doc.getDoc('Tax', template, {
      skipDocumentCache: true,
    });
    await (tax.details as Any[])[0].set('rate', rate);
    try {
      await tax.sync();
      return 'saved';
    } catch (e) {
      return (e as Any).code ?? (e as Error).message;
    }
  };
  t.equal(
    await tryRate('NV 6.85', 7.25),
    'TAX_TEMPLATE_IN_USE',
    "on the model (the UI): a used template's rate refused"
  );
  const nv = await fyo.doc.getDoc('Tax', 'NV 6.85', {
    skipDocumentCache: true,
  });
  await (nv.details as Any[])[0].set('jurisdiction', 'Nevada State');
  let code = '';
  try {
    await nv.sync();
  } catch (e) {
    code = (e as Any).code;
  }
  t.equal(code, 'TAX_TEMPLATE_IN_USE', 'and its jurisdiction');
  // The cached document edited and refused: not what invoices read next.
  const cached = await fyo.doc.getDoc('Tax', 'NV 6.85');
  await (cached.details as Any[])[0].set('rate', 9.99);
  await cached.sync().catch(() => undefined);
  const next = await fyo.doc.getDoc('Tax', 'NV 6.85');
  t.deepEqual(
    [next === cached, Number((next.details as Any[])[0].rate)],
    [false, 6.85],
    'a refused edit leaves the cache: the next reader gets the stored rows'
  );
  const same = await fyo.doc.getDoc('Tax', 'NV 6.85', {
    skipDocumentCache: true,
  });
  await same.sync();
  t.pass('saved again with the same rows: allowed');
  const viaTool = await fails('update_tax_template', {
    template: 'NV 6.85',
    details: [
      {
        account: 'NV Sales Tax Payable',
        rate: '7.25',
        jurisdiction: 'Nevada',
        jurisdictionType: 'State',
      },
    ],
  });
  t.deepEqual(
    [viaTool.code, viaTool.details?.taxCode],
    ['CONFLICT', 'TAX_TEMPLATE_IN_USE'],
    'update_tax_template answers first, as before'
  );
  t.deepEqual(
    (
      (await fyo.db.getAllRaw('TaxDetail', {
        fields: ['rate', 'jurisdiction'],
        filters: { parent: 'NV 6.85' },
      })) as Any[]
    ).map((r) => [Number(r.rate), r.jurisdiction]),
    [[6.85, 'Nevada']],
    'the template unchanged'
  );
  await write('create_tax_template', {
    name: 'Unused 2',
    details: [
      {
        account: 'City Tax Payable',
        rate: '2',
        jurisdiction: 'Gamma City',
        jurisdictionType: 'City',
      },
    ],
  });
  t.equal(await tryRate('Unused 2', 2.5), 'saved', 'an unused one can change');
});

test('a template changed behind the core is named; the ledger still holds', async (t) => {
  // Only a raw write gets past the model now; the report still says so.
  const row = (
    (await fyo.db.getAllRaw('TaxDetail', {
      fields: ['name', 'rate'],
      filters: { parent: 'NV 6.85' },
    })) as Any[]
  )[0];
  await fyo.db.update('TaxDetail', { name: row.name, rate: 7.25 });
  fyo.doc.removeFromCache('Tax', 'NV 6.85');
  const out = await liability();
  t.deepEqual(
    [
      out.jurisdictions.find((r) => r.jurisdiction === 'Nevada')!.salesTax,
      out.accounts.find((a) => a.account === 'NV Sales Tax Payable')!.ties,
      out.issues
        .filter((i) => i.code === 'TAX_NOT_FROM_TEMPLATE')
        .map((i) => i.invoice),
    ],
    ['13.70', true, [D.S2]],
    'the tax stays what was posted, and the invoice is named'
  );
  await fyo.db.update('TaxDetail', { name: row.name, rate: row.rate });
  fyo.doc.removeFromCache('Tax', 'NV 6.85');
  t.equal(
    (await liability()).issues.filter((i) => i.code === 'TAX_NOT_FROM_TEMPLATE')
      .length,
    0,
    'restored'
  );
});

test('CSV columns pinned; the view', async (t) => {
  const csv = async (table: string) =>
    (await read('get_sales_tax_liability', { ...JULY, format: 'csv', table }))
      .csv as string;
  t.deepEqual(
    SALES_TAX_CSV_COLUMNS,
    {
      jurisdictions: [
        'Jurisdiction',
        'Type',
        'Account',
        'Rate',
        'Taxable sales',
        'Sales tax',
        'Taxable returns',
        'Returns tax',
        'Taxable',
        'Tax',
        'Invoices',
        'Credit notes',
      ],
      accounts: [
        'Account',
        'Opening',
        'Invoice tax',
        'Other movement',
        'Closing',
        'By jurisdiction',
        'Ties',
      ],
      exempt: [
        'State',
        'Amount',
        'Invoices',
        'Certificates',
        'Amount without certificate',
        'Invoices without certificate',
      ],
      notTaxed: ['State', 'Amount', 'Invoices'],
    },
    'the columns'
  );
  const j = (await csv('jurisdictions')).trim().split('\n');
  t.deepEqual(
    [j[0], j[3], j.length - 1],
    [
      SALES_TAX_CSV_COLUMNS.jurisdictions.join(','),
      'California,State,CA Sales Tax Payable,6,99.99,6.00,-33.33,-2.00,66.66,4.00,1,1',
      6,
    ],
    'jurisdictions: header, California by hand, a line per row'
  );
  t.deepEqual(
    (await csv('accounts')).trim().split('\n')[1],
    'CA Sales Tax Payable,6.00,4.00,-4.00,6.00,4.00,Y',
    'accounts'
  );
  t.deepEqual(
    (await csv('exempt')).trim().split('\n'),
    [
      'State,Amount,Invoices,Certificates,Amount without certificate,Invoices without certificate',
      'California,500.00,1,EX-CA-001,0.00,0',
    ],
    'exempt'
  );
  t.deepEqual(
    (await csv('notTaxed')).trim().split('\n'),
    ['State,Amount,Invoices', 'Nevada,30.00,1'],
    'not taxed'
  );
  const view = await handleViewRequest(
    {
      method: 'GET',
      route: 'sales-tax',
      query: { from: JULY.fromDate, to: JULY.toDate },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => fyo } as Any
  );
  t.deepEqual(
    [view.status, (view.payload as Any).salesTax.ties],
    [200, true],
    'GET /api/view/sales-tax'
  );
});

test('a used template: an empty jurisdiction may be filled in, not changed or cleared (lead r20)', async (t) => {
  const tpl = async () =>
    (
      (await fyo.db.getAllRaw('TaxDetail', {
        fields: ['jurisdiction', 'jurisdictionType'],
        filters: { parent: 'Legacy 5' },
      })) as Any[]
    ).map((r) => [r.jurisdiction ?? null, r.jurisdictionType ?? null]);
  const filled = await write('update_tax_template', {
    template: 'Legacy 5',
    details: [
      { account: 'Old Tax Payable', rate: '5', jurisdiction: 'Old Town' },
    ],
  });
  const history = (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['kind', 'before', 'after'],
    filters: { targetType: 'Tax', targetName: 'Legacy 5' },
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, string>[];
  const last = history[history.length - 1];
  t.deepEqual(
    [
      filled.changed,
      await tpl(),
      last.kind,
      JSON.parse(last.before).details[0].jurisdiction ?? null,
      JSON.parse(last.after).details[0].jurisdiction,
    ],
    [true, [['Old Town', null]], 'TaxTemplateChanged', null, 'Old Town'],
    'used (S5 posted on it): the empty jurisdiction filled in by the tool, recorded before and after'
  );
  const july = await liability();
  t.deepEqual(
    [
      july.jurisdictions
        .filter((r) => r.account === 'Old Tax Payable')
        .map((r) => [r.jurisdiction, r.taxableSales, r.salesTax]),
      july.issues.filter((i) => i.code === 'JURISDICTION_MISSING').length,
      july.accounts.find((a) => a.account === 'Old Tax Payable')!.ties,
    ],
    [[['Old Town', '40.00', '2.00']], 0, true],
    'the unassigned tax now has its jurisdiction; nothing else moved'
  );

  // The type, by the model (the UI): also a fill.
  const doc = await fyo.doc.getDoc('Tax', 'Legacy 5', {
    skipDocumentCache: true,
  });
  await (doc.details as Any[])[0].set('jurisdictionType', 'City');
  await doc.sync();
  t.deepEqual(
    await tpl(),
    [['Old Town', 'City']],
    'the empty type filled in on the model'
  );

  // Set: no longer changed or cleared, by the tool or the model.
  const tool = async (
    jurisdiction: string | null,
    jurisdictionType: string | null
  ) => {
    const e = await fails('update_tax_template', {
      template: 'Legacy 5',
      details: [
        {
          account: 'Old Tax Payable',
          rate: '5',
          ...(jurisdiction ? { jurisdiction } : {}),
          ...(jurisdictionType ? { jurisdictionType } : {}),
        },
      ],
    });
    return [e.code, e.details?.taxCode];
  };
  const model = async (field: string, value: string | null) => {
    const d = await fyo.doc.getDoc('Tax', 'Legacy 5', {
      skipDocumentCache: true,
    });
    await (d.details as Any[])[0].set(field, value);
    try {
      await d.sync();
      return 'saved';
    } catch (e) {
      return (e as Any).code;
    }
  };
  const refused = ['CONFLICT', 'TAX_TEMPLATE_IN_USE'];
  t.deepEqual(
    [
      await tool('New Town', 'City'),
      await tool(null, null),
      await tool('Old Town', 'County'),
      await model('jurisdiction', 'New Town'),
      await model('jurisdiction', null),
      await model('jurisdictionType', null),
      await tpl(),
    ],
    [
      refused,
      refused,
      refused,
      'TAX_TEMPLATE_IN_USE',
      'TAX_TEMPLATE_IN_USE',
      'TAX_TEMPLATE_IN_USE',
      [['Old Town', 'City']],
    ],
    'set to another, cleared, or the type changed: refused by the tool and by the core'
  );
});

test('one jurisdiction, one spelling: stored as first spelled, reported in one row (tools-dev #30 review)', async (t) => {
  const samples = [
    'California',
    '  california ',
    'CALIFORNIA',
    'Ｃａｌｉｆｏｒｎｉａ',
    'Cali​fornia',
    'São  Paulo',
    'Los\tAngeles  County',
  ];
  t.deepEqual(
    samples.map(jurisdictionKey),
    samples.map(principalKey),
    'the fold is principalKey (party and budget names)'
  );

  const made = await write('create_tax_template', {
    name: 'CA 6 again',
    details: [
      {
        account: 'CA Sales Tax Payable',
        rate: '6',
        jurisdiction: '  california ',
        jurisdictionType: 'State',
      },
    ],
  });
  t.equal(
    made.details[0].jurisdiction,
    'California',
    '"  california " on a second template is stored as "California"'
  );
  const nfd = await write('create_tax_template', {
    name: 'Unused 3',
    details: [
      {
        account: 'City Tax Payable',
        rate: '1',
        jurisdiction: 'São   Tome',
        jurisdictionType: 'City',
      },
    ],
  });
  t.equal(
    nfd.details[0].jurisdiction,
    'São Tome',
    'a new one: composed (NFC), spaces collapsed'
  );

  // A row written around the tool, spelled "california ".
  await write('create_tax_template', {
    name: 'CA 6 raw',
    details: [{ account: 'CA Sales Tax Payable', rate: '6' }],
  });
  const raw = (
    (await fyo.db.getAllRaw('TaxDetail', {
      fields: ['name'],
      filters: { parent: 'CA 6 raw' },
    })) as Any[]
  )[0];
  await fyo.db.update('TaxDetail', {
    name: raw.name,
    jurisdiction: 'california ',
    jurisdictionType: 'State',
  });
  fyo.doc.removeFromCache('Tax', 'CA 6 raw');

  D.A4 = await sale('Tax Customer CA', '2026-08-20', [
    ['Tax Widget', 1, '50.00', 'CA 6 again'],
  ]);
  D.A5 = await sale('Tax Customer CA', '2026-08-21', [
    ['Tax Widget', 1, '10.00', 'CA 6 raw'],
  ]);
  await post([S(D.A4), S(D.A5)]);
  const aug = await liability(AUGUST);
  t.deepEqual(
    aug.jurisdictions
      .filter((r) => r.account === 'CA Sales Tax Payable')
      .map((r) => [r.jurisdiction, r.taxableSales, r.salesTax, r.invoices]),
    [['California', '160.00', '9.60', 3]],
    'August: A1 (CA LA 8.5), A4 ("california" stored as California) and A5 (raw "california ") in one California row'
  );
  t.equal(
    aug.accounts.find((a) => a.account === 'CA Sales Tax Payable')!.ties,
    true,
    'and it ties to the ledger'
  );

  // A re-spelling of the same jurisdiction is not a change on a used template.
  const respelt = await write('update_tax_template', {
    template: 'NV 6.85',
    details: [
      {
        account: 'NV Sales Tax Payable',
        rate: '6.85',
        jurisdiction: 'NEVADA ',
        jurisdictionType: 'State',
      },
    ],
  });
  const nv = await fyo.doc.getDoc('Tax', 'NV 6.85', {
    skipDocumentCache: true,
  });
  await (nv.details as Any[])[0].set('jurisdiction', 'nevada');
  let code = 'saved';
  try {
    await nv.sync();
  } catch (e) {
    code = (e as Any).code;
  }
  t.deepEqual(
    [respelt.changed, code],
    [false, 'saved'],
    'used: "NEVADA " by the tool is no change; "nevada" on the model is not refused'
  );
  const back = await fyo.doc.getDoc('Tax', 'NV 6.85', {
    skipDocumentCache: true,
  });
  await (back.details as Any[])[0].set('jurisdiction', 'Nevada');
  await back.sync();
});

test('September: a foreign invoice in USD; a discount before tax measured alike on taxed and untaxed lines (verifier-2 r20)', async (t) => {
  const SEPTEMBER = { fromDate: '2026-09-01', toDate: '2026-09-30' };
  await write('create_party', {
    name: 'Tax Euro Buyer',
    role: 'Customer',
    currency: 'EUR',
  });
  await write('set_party_contact', {
    party: 'Tax Euro Buyer',
    address: {
      addressLine1: '3 Synthetic Road',
      city: 'Synthetic City',
      state: 'California',
      country: 'United States',
    },
  });
  D.E1 = (
    await write('create_draft_sales_invoice', {
      party: 'Tax Euro Buyer',
      date: '2026-09-03',
      exchangeRate: '1.0833',
      items: [
        { item: 'Tax Widget', quantity: 3, rate: '33.33', tax: 'CA LA 8.5' },
        { item: 'Tax Gadget', quantity: 1, rate: '10.00', tax: null },
      ],
    })
  ).name as string;
  await post([S(D.E1)]);

  // A 10% pricing rule on Tax Gadget from 09-10, the discount before tax.
  const expense = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      orderBy: 'name',
    })) as Any[]
  )[0].name;
  await write('update_accounting_settings', {
    enablePricingRule: true,
    enableDiscounting: true,
    discountAccount: expense,
  });
  await write('create_pricing_rule', {
    title: '10% off Tax Gadget',
    items: [{ item: 'Tax Gadget' }],
    discount: { kind: 'percentage', value: '10' },
    validFrom: '2026-09-10',
    validTo: '2026-09-30',
  });
  await setExempt('Tax Exempt Buyer', true, 'EX-CA-001');
  D.X1 = await sale('Tax Exempt Buyer', '2026-09-12', [
    ['Tax Gadget', 10, '10.00', null],
  ]);
  D.X2 = await sale('Tax Customer CA', '2026-09-13', [
    ['Tax Gadget', 10, '10.00', 'CA LA 8.5'],
  ]);
  await post([S(D.X1), S(D.X2)]);
  const debtors = async (name: string) =>
    Number(
      (
        (await fyo.db.getAllRaw('SalesInvoice', {
          fields: ['grandTotal'],
          filters: { name },
        })) as Any[]
      )[0].grandTotal
    );

  const sep = await liability(SEPTEMBER);
  t.deepEqual(
    [
      sep.jurisdictions
        .filter(
          (r) =>
            r.jurisdiction === 'California' ||
            r.jurisdiction === 'Los Angeles County'
        )
        .map((r) => [r.jurisdiction, r.taxableSales, r.invoices]),
      sep.exempt,
      sep.notTaxed,
      await debtors(D.X1),
    ],
    [
      [
        ['California', '198.32', 2],
        ['Los Angeles County', '198.32', 2],
      ],
      [
        {
          state: 'California',
          amount: '90.00',
          invoices: 1,
          certificates: ['EX-CA-001'],
        },
      ],
      [{ state: 'California', amount: '10.83', invoices: 1 }],
      90,
    ],
    'E1 in USD at 1.0833 (99.99 -> 108.32 taxed, 10.00 -> 10.83 untaxed); X2 taxed on 90.00 after its 10%, and X1 exempt at 90.00, what the customer owes, not 100.00'
  );
  t.ok(
    sep.accounts.every((a) => a.ties),
    'every account ties to the ledger'
  );
});

test('the model: a party set X -> Y -> X keeps the stored copy; a re-spelling is stored as first spelled (verifier-2 r20 notes)', async (t) => {
  const draft = await sale('Tax Customer CA', '2026-09-20', [
    ['Tax Widget', 1, '5.00', null],
  ]);
  const doc = await fyo.doc.getDoc('SalesInvoice', draft, {
    skipDocumentCache: true,
  });
  await doc.set('party', 'Tax Exempt Buyer');
  const mid = [!!doc.customerTaxExempt, doc.exemptionCertificate ?? null];
  await doc.set('party', 'Tax Customer CA');
  await doc.sync();
  const stored = (
    (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['customerTaxExempt', 'exemptionCertificate'],
      filters: { name: draft },
    })) as Any[]
  ).map((r) => [!!r.customerTaxExempt, r.exemptionCertificate ?? null])[0];
  t.deepEqual(
    [mid, stored],
    [
      [true, 'EX-CA-001'],
      [false, null],
    ],
    "CA -> the exempt buyer -> CA before saving: CA's copy, not the exempt buyer's"
  );
  await write('discard_draft', { schemaName: 'SalesInvoice', name: draft });

  // verifier-2 r21 note 1: an exempt customer's draft keeps its whole copy
  // (flag and certificate) when the party goes away and back, or is re-sent
  // by update_draft_invoice. The party's certificate changes in between, so
  // the stored copy and a fresh read of the party differ.
  const copyOf = async (name: string) =>
    (
      (await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['customerTaxExempt', 'exemptionCertificate'],
        filters: { name },
      })) as Any[]
    ).map((r) => [!!r.customerTaxExempt, r.exemptionCertificate ?? null])[0];
  const exemptDraft = await sale('Tax Exempt Buyer', '2026-09-21', [
    ['Tax Widget', 1, '5.00', null],
  ]);
  const created = await copyOf(exemptDraft);
  await setExempt('Tax Exempt Buyer', true, 'EX-CA-002');
  const away = await fyo.doc.getDoc('SalesInvoice', exemptDraft, {
    skipDocumentCache: true,
  });
  await away.set('party', 'Tax Customer CA');
  await away.set('party', 'Tax Exempt Buyer');
  await away.sync();
  const back = await copyOf(exemptDraft);
  await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: exemptDraft,
    party: 'Tax Exempt Buyer',
    date: '2026-09-21',
    items: [{ item: 'Tax Widget', quantity: 2, rate: '5.00', tax: null }],
  });
  const resent = await copyOf(exemptDraft);
  await setExempt('Tax Exempt Buyer', true, 'EX-CA-001');
  t.deepEqual(
    [created, back, resent],
    [
      [true, 'EX-CA-001'],
      [true, 'EX-CA-001'],
      [true, 'EX-CA-001'],
    ],
    'the exempt buyer -> CA -> the exempt buyer, and re-sent by update_draft_invoice: the stored copy, certificate included (not the party\'s new EX-CA-002)'
  );
  await write('discard_draft', { schemaName: 'SalesInvoice', name: exemptDraft });

  const tax = await fyo.doc.getDoc('Tax', 'NV 6.85', {
    skipDocumentCache: true,
  });
  await (tax.details as Any[])[0].set('jurisdiction', '  NEVADA ');
  await tax.sync();
  t.equal(
    (
      (await fyo.db.getAllRaw('TaxDetail', {
        fields: ['jurisdiction'],
        filters: { parent: 'NV 6.85' },
      })) as Any[]
    )[0].jurisdiction,
    'Nevada',
    '"  NEVADA " on the model is stored as "Nevada"'
  );
  const fresh = await fyo.doc.getNewDoc('Tax', {
    name: 'Unused 4',
    details: [
      { account: 'City Tax Payable', rate: 1, jurisdiction: ' alpha   city ' },
    ],
  });
  await fresh.sync();
  t.equal(
    (
      (await fyo.db.getAllRaw('TaxDetail', {
        fields: ['jurisdiction'],
        filters: { parent: 'Unused 4' },
      })) as Any[]
    )[0].jurisdiction,
    'Alpha City',
    'a new template on the model: the existing spelling'
  );
});

test('refused: a bad period; jurisdictions outside the US', async (t) => {
  t.deepEqual(
    [
      (
        await fails('get_sales_tax_liability', {
          fromDate: '2026-08-01',
          toDate: '2026-07-31',
        })
      ).code,
    ],
    ['VALIDATION_ERROR'],
    'from after to'
  );
  const other = getTestFyo();
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(other, {
      country: 'India',
      companyName: 'Ustax Other Pvt Ltd',
    }),
    other
  );
  const err = async (tool: string, input: Record<string, unknown>) => {
    try {
      await invokeAgentTool(other, tool, input);
    } catch (e) {
      return (e as Any).code;
    }
    return 'no error';
  };
  t.deepEqual(
    [
      await err('get_sales_tax_liability', JULY),
      await err('create_tax_template', {
        idempotencyKey: 'ustax-other-1',
        agentId: 'a',
        reason: 'r',
        name: 'Other 5',
        details: [{ account: 'IGST', rate: '5', jurisdiction: 'Somewhere' }],
      }),
      !!other.schemaMap.TaxDetail!.fields.find(
        (f) => f.fieldname === 'jurisdiction'
      ),
      !!other.schemaMap.SalesInvoice!.fields.find(
        (f) => f.fieldname === 'customerTaxExempt'
      ),
    ],
    ['BUSINESS_RULE_VIOLATION', 'VALIDATION_ERROR', false, false],
    'India: no sales tax report, no jurisdiction on a template row, no fields'
  );
  await other.close();
});

closeTestFyo(fyo, __filename);
