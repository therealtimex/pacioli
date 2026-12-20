/**
 * #120 InvoiceNow 3b-6: `prepare_invoicenow_files`
 * (agent-tools/tools/sgInvoiceNowPrepare.ts, agent-tools/sgInvoiceNow/
 * prepare.ts), at the tool level, on a synthetic GST-registered Singapore
 * company with the real approval gate. Every sale posts through the normal
 * path (a draft, request_approval, the approver's signed decision,
 * submit_document); the till sale through its session's close and batch
 * approval. Each test names the mutation it catches.
 *
 * 1. Step 0: bad input, no GST number, and the company's lacks refused once
 *    (INVOICENOW_COMPANY_LACKS), a Peppol ID stored before inf0 as
 *    `0195:<bare UEN>` included (follow-up 1); the mapper's own check names
 *    IMDA's form.
 * 2. The F5 tie: 2026-04 (SR, ZR, ES33, a line discount, an invoice
 *    discount, a credit note, a 3-line rounding case, a credit note without
 *    a reason): every file prepared, the row recorded from the binding and
 *    the pinned inputs, and the manifest's per-code totals equal to the
 *    F5's.
 * 2b. The verifier's S3-1: two documents posted before WP1.1 whose GST is
 *     below the cent each tie, and the totals say a cent's difference is
 *     the F5's rounding alone.
 * 3. The lead's test (d): the period again is byte-identical, one row each,
 *    unchanged.
 * 4. Each refusal class, the run going on past each; a signed SRCA-S sale
 *    prepares (#120 ibt048).
 * 4b. Task gstn and the verifier's S4 (1) and (3) on 3b-6: documents
 *     posted as code before gstn posted them (sgBeforeGstn.ts asBeforeGstn:
 *     no number signed, no placeholder) bind to their approvals; the SRCA-S
 *     one is refused INVOICENOW_CUSTOMER_ACCOUNTING through the real path,
 *     in the narrowed words, and the SR one prepares without IBT-048. A
 *     file for a customer with a number has it in its approval and in
 *     IBT-048. 4b-2 (the L20 verifier's S3-D3b): the tool's description
 *     says that number is the one signed at posting, or confirmed later by
 *     the owner, for the file and for INVOICENOW_CUSTOMER_ACCOUNTING.
 * 4c. Task rd1: a credit note returning part of an SR invoice with a
 *     discount per unit on its line prepares one 381 file; the verifier's
 *     S4 (2): two units returned, 100 off each, PriceAmount = net ÷ 2.
 * 4d. #120 ibt048: signed SRCA-S documents prepare and tie to the F5: an
 *     invoice in 2026 (9%), and a 2026 credit note on a 2023 sale (its
 *     reason, then S23's statement at 8%). L23: the 2023 sale itself is
 *     refused, dated before InvoiceNow began.
 * 4e. #120 ca-threshold: a credit note leaving its SRCA-S sale at S$10,000
 *     or less has print's warning as a manifest note
 *     (CUSTOMER_ACCOUNTING_BELOW_THRESHOLD), never in the bytes, kept when
 *     unchanged; none for the whole sale credited, 11,000.00 left, or an
 *     original of 10,000.00; only earlier, uncancelled credits count. The
 *     shared rule finds nothing before 2019 or for a cancelled note.
 * 4f. The verifier's S4-3: a reason ending in ":" ends with a full stop
 *     before the statement; an sg-sales-2 file with ":." is revised under
 *     sg-sales-3, the reason mapperVersion.
 * 4g. #120 L23, InvoiceNow's date floor (1 November 2025): a document named
 *     but dated before it is refused alone in the floor's words, with no
 *     row and no marker, and never in words naming the owner's page; a
 *     period straddling it selects from 1 November and says so; one
 *     starting on it is as before; one ending before it is refused.
 *     4g-2 (the L23 verifier's S4-1): a named October 2025 draft and a
 *     named October 2025 cancelled sale are refused on the floor too,
 *     never INVOICENOW_NOT_POSTED or INVOICENOW_CANCELLED.
 * 5. Binding refusals: no approval, one never marked used, and the lead's
 *    (b): any other change by a direct row update.
 * 6. An approval decided under the earlier approver key is prepared and
 *    recorded as earlierKey, in the row and the manifest.
 * 7. The lead's test (a): an invoice posted before in2a, its identity
 *    confirmed later, prepares as confirmed-later.
 * 8. Cancellation: before preparation it works (and preparation then
 *    refuses); after it, cancel_document gives INVOICENOW_PREPARED.
 * 9. Revisions: a unit code, then the Peppol ID: versions 2 and 3, the same
 *    UUID, the reasons named, supersedes; the marker keeps its first time
 *    and preparer. 9b (#120 ibt048): a file stored under sg-sales-1 is
 *    revised under today's mapper, the reason mapperVersion.
 * 10. Idempotency: a replay; another input under the same key is a 409.
 * 10b. The verifier's S3-2: an attempt that failed part-way, resumed under
 *     the same key: the same run, the file it stored flagged resumed.
 * 11. Concurrency: two calls through Promise.all: one v1, one unchanged.
 * 12. The lead's test (c), through the test-only seam: a move between build
 *     and commit (the identity snapshot, the Peppol ID, a unit code); the
 *     insert throwing; markInvoiceNowPrepared throwing. Follow-up 2: a
 *     version stored by another preparation, a version taken inside the
 *     transaction, a UNIQUE failure and a name taken. Each leaves no row
 *     and no marker of its own.
 *     The verifier's fix round: when approval.consumedAt moves; a refused
 *     revision says the earlier version stays and the document stays
 *     prepared (S2-1); the insert's fallback, INVOICENOW_NOT_STORED.
 * 13. The bytes' own check refuses a TaxSubtotal or UUID that isn't the
 *     document's.
 * 14. get_invoicenow_file (the coordinator's L19): a stored file's bytes and
 *     hash round-trip; an unknown name is not found.
 * 15. The lead's test (c): marked exactly when it has a row, on every
 *     sales document of the company.
 * 16. Outside Singapore, both tools refuse.
 *
 * Set INVOICENOW_MANIFEST_OUT=<a file> to write test 2's manifest there.
 *
 * All names, numbers, addresses and identifiers are made up.
 */
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  markInvoiceNowPrepared,
  parseSnapshotGstNumber,
} from 'models/baseModels/Invoice/invoiceNow';
import {
  insertInvoiceNowFile,
  InvoiceNowFileError,
  latestInvoiceNowFile,
} from 'models/baseModels/InvoiceNowFile/InvoiceNowFile';
import { withDbTransaction } from 'models/dbTransaction';
import {
  openTillSession,
  recordClosingCount,
} from 'models/inventory/Point of Sale/tillSessionCore';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  getTestFyo,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { DatabaseManager } from 'backend/database/manager';
import { decideApproval, getApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { postUiBatch } from '../approverPost';
import { decideBatch, requestTillSessionBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { sgCustomerAccountingBelowThreshold } from '../print/sgTaxInvoice';
import { invoiceNowBindingOf, pinnedInputsOf } from '../sgInvoiceNow/binding';
import {
  invoiceNowCustomerAccountingText,
  invoiceNowDocumentOf,
} from '../sgInvoiceNow/document';
import {
  InvoiceNowMapError,
  invoiceNowSalesFile,
  MAPPER_VERSION,
} from '../sgInvoiceNow/mapper';
import {
  INVOICENOW_EARLIER_KEY_TEXT,
  INVOICENOW_MANIFEST_FORMAT,
  INVOICENOW_NOT_SENT,
  INVOICENOW_ROUNDING_NOTE,
  invoiceNowExportRun,
  InvoiceNowManifest,
  InvoiceNowManifestFile,
  InvoiceNowManifestRefusal,
  InvoiceNowPrepareSeam,
  invoiceNowSelfCheck,
  setInvoiceNowPrepareSeamForTests,
} from '../sgInvoiceNow/prepare';
import { formatUnits } from '../decimal';
import { recordSale } from '../till/tillWrites';
import { INVOICENOW_NOT_YET } from '../sgInvoiceNow/readiness';
import { INVOICENOW_ROUTE_REASONS } from '../sgInvoiceNow/route';
import { getInvoiceNowFileTool } from '../tools/sgInvoiceNowFile';
import { prepareInvoiceNowFilesTool } from '../tools/sgInvoiceNowPrepare';
import {
  checkInvoiceNowReadinessTool,
  INVOICENOW_CUSTOMER_EXCEPTION_WHY,
} from '../tools/sgInvoiceNowReadiness';
import { asBeforeGstn } from './sgBeforeGstn';

/**
 * #120: words the agent may pass to the owner name no internal slice
 * ("slice 3c") or accountant's question code ("A6", "Q-IN-S4-2").
 */
const INTERNAL_NAME =
  /\bslice \d|question [A-Z]\d|\bQ-IN-|\blead[’']s [A-Z]{1,2}\d|accountant answers [A-Z]\d/;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
const TOKEN = 'synthetic-3b6-prepare-approver-0123456789';
const AGENT_TOKEN = 'synthetic-3b6-prepare-agent-0123456789';
const ROTATED = 'synthetic-3b6-prepare-rotated-0123456789';

const COMPANY = 'Synthetic Prepare Pte. Ltd.';
const GST_NO = 'M91234567X';
const UEN = '202612345A';
const PEPPOL = '0195:SGUEN202612345A';
const BUYER = 'Synthetic Prepare Buyer Pte. Ltd.';
const BUYER_UEN = '202698765B';
const PERSON = 'Synthetic Walk-in Person';
const OVERSEAS = 'Synthetic Overseas Buyer Inc.';
const SUPPLIER = 'Synthetic Prepare Supplier Pte. Ltd.';
const NO_UEN = 'Synthetic Unregistered Buyer';
const LOYAL = 'Synthetic Loyal Buyer Pte. Ltd.';
const WALK_IN = 'Synthetic Till Walk-in';
const ITEM = 'Synthetic consulting service';
const HOURLY = 'Synthetic hourly support';
const TILL_ITEM = 'Synthetic counter service';
const TILL = 'Synthetic Front Till';
const CASHIER = 'Synthetic Cashier';

let seq = 0;
const call = (tool: string, args: Row = {}, key?: string) =>
  invokeAgentTool(
    fyo,
    tool,
    tool.startsWith('get_') || tool.startsWith('list_')
      ? args
      : {
          agentId: 'synthetic-agent',
          reason: 'Synthetic InvoiceNow prepare test',
          idempotencyKey: key ?? `3b6-prepare-${++seq}`,
          ...args,
        }
  );
const run = async (tool: string, args: Row = {}) =>
  (await call(tool, args)).result as Row;
const prepare = async (args: Row, key?: string) =>
  (await call('prepare_invoicenow_files', args, key))
    .result as InvoiceNowManifest;
const named = (...names: string[]) => ({
  documents: names.map((name) => ({ schemaName: 'SalesInvoice', name })),
});

/** The error a promise rejects with, as code, reason, message, details. */
async function failure(p: Promise<unknown>): Promise<Row | null> {
  try {
    await p;
    return null;
  } catch (err) {
    const e = err as Row;
    return {
      code: e.code,
      reason: e.details?.reason,
      message: String(e.message),
      details: e.details,
    };
  }
}

async function approve(schemaName: string, name: string, action?: string) {
  const req = await run('request_approval', {
    schemaName,
    name,
    ...(action ? { action } : {}),
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'synthetic-owner',
      approverKind: 'human',
      reason: 'Checked synthetic document',
    },
    TOKEN
  );
  return req.approval.id as string;
}

/** A line: rate, code (null: none), and the line's other fields. */
type Line = { rate: number; tax: string | null } & Row;

/** A sale (or purchase) built as a draft, approved and posted. */
async function post(
  party: string,
  date: string,
  lines: Line[],
  fields: Row = {},
  schemaName: string = ModelNameEnum.SalesInvoice
): Promise<string> {
  const doc = fyo.doc.getNewDoc(schemaName, {
    party,
    date: parseCalendarDate(date),
    items: lines.map(({ rate, tax, ...more }) => ({
      item: ITEM,
      quantity: 1,
      rate: fyo.pesa(rate),
      ...(tax ? { tax } : {}),
      ...more,
    })),
  } as DocValueMap) as Invoice;
  for (const [field, value] of Object.entries(fields))
    await doc.set(field, value as never);
  await doc.runFormulas();
  await doc.sync();
  await approve(schemaName, doc.name!);
  await run('submit_document', { schemaName, name: doc.name! });
  return doc.name!;
}

/** A credit note against `original`, its every line returned. */
async function postNote(
  original: string,
  date: string,
  reason: string,
  edit?: (note: Invoice) => Promise<void>,
  unreasoned = false
): Promise<string> {
  const sale = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    original
  )) as Invoice;
  const note = withReturnReason(await sale.getReturnDoc(), reason) as Invoice;
  await note.set('date', parseCalendarDate(date));
  if (edit) await edit(note);
  await note.runFormulas();
  await note.sync();
  if (unreasoned) {
    // As a note stored before task rsn asked for a reason: the check runs
    // only before the first insert, so it is approved and posted without.
    await fyo.db.update(ModelNameEnum.SalesInvoice, {
      name: note.name!,
      returnReason: null,
    });
    fyo.doc.removeFromCache(ModelNameEnum.SalesInvoice, note.name!);
  }
  await approve(ModelNameEnum.SalesInvoice, note.name!);
  await run('submit_document', {
    schemaName: ModelNameEnum.SalesInvoice,
    name: note.name!,
  });
  return note.name!;
}

/** A plain SR sale to the buyer, approved and posted. */
const sale = (date: string, rate = 100, more: Row = {}) =>
  post(BUYER, date, [{ rate, tax: 'SR', ...more }]);

/** As posted before #122, as testSgGstF5120's postedBefore122. */
async function postedBefore122<T>(fn: () => Promise<T>): Promise<T> {
  const proto = Invoice.prototype as { taxBaseWay: Invoice['taxBaseWay'] };
  const was = proto.taxBaseWay;
  proto.taxBaseWay = async function (this: Invoice) {
    return this.keepsStoredAmounts ? await was.call(this) : 'old';
  };
  try {
    return await fn();
  } finally {
    proto.taxBaseWay = was;
  }
}

/** As posted before WP1.1, as testSgInvoiceNowMapper120's. */
async function postedBeforeWp11<T>(fn: () => Promise<T>): Promise<T> {
  const proto = Invoice.prototype;
  const was = Object.getOwnPropertyDescriptor(proto, 'minorUnitDecimals')!;
  Object.defineProperty(proto, 'minorUnitDecimals', {
    configurable: true,
    get: () => undefined,
  });
  try {
    return await fn();
  } finally {
    Object.defineProperty(proto, 'minorUnitDecimals', was);
  }
}

/**
 * As code before in2a posted it (testSgInvoiceNowBinding120's
 * postedBeforeIn2a): no legal snapshot field, so the approval signs no
 * `invoiceNow` block and the posted snapshot is null.
 */
async function postedBeforeIn2a(rate: number): Promise<string> {
  const full = fyo.schemaMap.SalesInvoice!;
  const before = {
    ...full,
    fields: full.fields.filter(
      (f) => f.fieldname !== 'partyLegalRegistrationSnapshot'
    ),
  };
  const handler = fyo.doc;
  const getNewDoc = handler.getNewDoc;
  handler.getNewDoc = function (schemaName, data, cacheDoc, schema, ...rest) {
    return getNewDoc.call(
      this,
      schemaName,
      data,
      cacheDoc,
      schemaName === 'SalesInvoice' ? before : schema,
      ...rest
    );
  };
  let name: string | undefined;
  try {
    name = await sale('2026-06-02', rate);
    return name;
  } finally {
    handler.getNewDoc = getNewDoc;
    if (name) handler.removeFromCache('SalesInvoice', name);
  }
}

/** The document's posting approval row. */
async function approvalOf(name: string): Promise<Row> {
  const [a] = (await fyo.db.getAllRaw('AgentApproval', {
    fields: ['name', 'consumedAt'],
    filters: { referenceName: name, action: 'submit' },
  })) as Row[];
  return a;
}

/** The document's stored files, by version. */
async function filesOf(name: string): Promise<Row[]> {
  return (await fyo.db.getAllRaw(ModelNameEnum.InvoiceNowFile, {
    fields: ['*'],
    filters: { documentSchema: 'SalesInvoice', document: name },
    orderBy: 'version',
    order: 'asc',
  })) as Row[];
}

/** The stored preparation marker: [at, by], or [null, null]. */
async function markerOf(name: string): Promise<[unknown, unknown]> {
  const row = (await fyo.db.get(ModelNameEnum.SalesInvoice, name)) as Row;
  return [row.invoiceNowPreparedAt ?? null, row.invoiceNowPreparedBy ?? null];
}

/** No row and no marker for `name`. */
async function nothingLeft(t: test.Test, name: string, label: string) {
  t.deepEqual(
    { rows: (await filesOf(name)).length, marker: await markerOf(name) },
    { rows: 0, marker: [null, null] },
    `${label}: no row and no marker`
  );
}

/** The content the document's posting approval signed. */
async function signedContent(name: string): Promise<Row> {
  return (await getApproval(fyo, (await approvalOf(name)).name))!
    .snapshot as Row;
}

/** The stored file's buyer PartyTaxScheme CompanyID (IBT-048), or null. */
const buyerGstIn = (xml: string) =>
  /<cac:AccountingCustomerParty>[\s\S]*?<cac:PartyTaxScheme>\s*<cbc:CompanyID>([^<]*)<\/cbc:CompanyID>[\s\S]*?<\/cac:AccountingCustomerParty>/u.exec(
    xml
  )?.[1] ?? null;

/** The stored file's IBT-022, or null. */
const noteIn = (xml: string) =>
  /<cbc:Note>([^<]*)<\/cbc:Note>/u.exec(xml)?.[1] ?? null;

const fileOf = (m: InvoiceNowManifest, name: string) =>
  m.files.find((f) => f.document.name === name) as InvoiceNowManifestFile;
const refusalOf = (m: InvoiceNowManifest, name: string) =>
  m.refused.find((r) => r.document.name === name) as InvoiceNowManifestRefusal;

/** This file's database connection, for SQL below the models. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function knexOf(): Promise<any> {
  const proto = DatabaseManager.prototype;
  const was = proto.call;
  let manager: Row | undefined;
  proto.call = function (this: Row, ...args: unknown[]) {
    manager = this;
    return (was as (...a: unknown[]) => unknown).apply(this, args);
  } as typeof was;
  try {
    await fyo.db.exists('Party', 'none');
  } finally {
    proto.call = was;
  }
  return manager!.db.knex;
}

/** `fn` with the seam set, cleared after. */
async function withSeam<T>(s: InvoiceNowPrepareSeam, fn: () => Promise<T>) {
  setInvoiceNowPrepareSeamForTests(s);
  try {
    return await fn();
  } finally {
    setInvoiceNowPrepareSeamForTests(null);
  }
}

/** `fn` with today's approver key `key`. */
async function withKey<T>(key: string, fn: () => Promise<T>) {
  process.env.PACIOLI_APPROVER_TOKEN = key;
  try {
    return await fn();
  } finally {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  }
}

const setSingle = (fieldname: string, value: string | null) =>
  fyo.db.update(ModelNameEnum.AccountingSettings, { [fieldname]: value });

/* ------------------------------------------------------------------ */
/* The company                                                         */
/* ------------------------------------------------------------------ */

const n: Record<string, string> = {};

test('setup: a GST-registered Singapore company with the approval gate, parties, items, units and an address', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: COMPANY,
    bankName: 'Synthetic Prepare Bank',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  await setupInstance(':memory:', options, fyo);
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({
    gstRegistrationNumber: GST_NO,
    taxId: UEN,
  } as DocValueMap);
  await run('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: 'Other Income',
  });
  await run('set_company_peppol_id', { peppolId: PEPPOL });
  await run('set_company_contact', {
    address: {
      addressLine1: '9 Sample Quay',
      city: 'Singapore',
      postalCode: '000009',
      country: 'Singapore',
    },
  });
  for (const [name, role, more] of [
    [BUYER, 'Customer', { taxId: 'M81234567Y' }],
    [PERSON, 'Customer', {}],
    [OVERSEAS, 'Customer', { currency: 'USD' }],
    [SUPPLIER, 'Supplier', { taxId: 'M71234567Z' }],
    [NO_UEN, 'Customer', {}],
    [LOYAL, 'Customer', {}],
    [WALK_IN, 'Customer', {}],
  ] as [string, string, Row][])
    await run('create_party', { name, role, ...more });
  for (const [party, number, individual] of [
    [BUYER, BUYER_UEN, false],
    [PERSON, null, true],
    [OVERSEAS, 'US-SYN-0001', false],
    [SUPPLIER, '202622222X', false],
    [LOYAL, '202633333Y', false],
  ] as [string, string | null, boolean][])
    await run('set_party_legal_identity', {
      party,
      legalRegistrationNumber: number,
      isIndividual: individual,
    });
  const contact = (party: string, address: Row) =>
    run('set_party_contact', { party, address });
  await contact(BUYER, {
    addressLine1: '12 Sample Road',
    city: 'Singapore',
    postalCode: '000012',
    country: 'Singapore',
  });
  await contact(PERSON, {
    addressLine1: '7 Sample Street',
    city: 'Singapore',
    country: 'Singapore',
  });
  await contact(OVERSEAS, {
    addressLine1: '1 Sample Avenue',
    city: 'Sample City',
    postalCode: '00001',
    country: 'United States',
  });
  await contact(SUPPLIER, {
    addressLine1: '3 Sample Lane',
    city: 'Singapore',
    postalCode: '000003',
    country: 'Singapore',
  });
  await contact(NO_UEN, {
    addressLine1: '4 Sample Lane',
    city: 'Singapore',
    postalCode: '000004',
    country: 'Singapore',
  });
  await contact(LOYAL, {
    addressLine1: '5 Sample Lane',
    city: 'Singapore',
    postalCode: '000005',
    country: 'Singapore',
  });
  const item = (name: string, more: Row = {}) =>
    run('create_item', {
      name,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: 'Legal and Professional Fees',
      tax: null,
      ...more,
    });
  await item(ITEM);
  await item(HOURLY, { unit: 'Hour' });
  await item(TILL_ITEM, { tax: 'SR' });
  await run('set_unit_unece_code', { unit: 'Hour', uneceCode: 'HUR' });
  t.equal(
    ((await fyo.db.get('UOM', 'Unit')) as Row).uneceCode,
    'C62',
    'Unit is C62'
  );
  t.end();
});

test('setup: 2026-04, the F5 tie’s period: a mixed sale, its credit note, an individual, a rounding case, a note without a reason', async (t) => {
  // SR, ZR and ES33; a 10% line discount; an invoice discount of 40.
  n.mixed = await post(
    BUYER,
    '2026-04-06',
    [
      {
        rate: 300,
        tax: 'SR',
        quantity: 2,
        itemDiscountPercent: 10,
        description: 'Synthetic advisory, April',
      },
      { rate: 80, tax: 'SR', quantity: 1.5, item: HOURLY },
      { rate: 200, tax: 'ZR' },
      { rate: 150, tax: 'ES33' },
    ],
    {
      dueDate: parseCalendarDate('2026-05-06'),
      setDiscountAmount: true,
      discountAmount: fyo.pesa(40),
      discountAfterTax: false,
    }
  );
  // ZR and ES33 again, so the period's totals for them aren't nil once
  // the credit note returns the mixed sale whole.
  n.zeroRated = await post(BUYER, '2026-04-08', [
    { rate: 120, tax: 'ZR' },
    { rate: 75, tax: 'ES33' },
    { rate: 50, tax: 'SR' },
  ]);
  n.note = await postNote(
    n.mixed,
    '2026-04-20',
    'Synthetic advisory not delivered as agreed'
  );
  n.person = await post(PERSON, '2026-04-14', [
    { rate: 45.5, tax: 'SR', quantity: 3 },
  ]);
  // Three SR lines of 1.5 at 6.67, kept below the cent as before WP1.1:
  // the F5 part is 30.02, the lines to the cent 30.03.
  n.rounding = await postedBeforeWp11(() =>
    post(BUYER, '2026-04-27', [
      { rate: 6.67, tax: 'SR', quantity: 1.5 },
      { rate: 6.67, tax: 'SR', quantity: 1.5 },
      { rate: 6.67, tax: 'SR', quantity: 1.5 },
      { rate: 20, tax: 'OS' },
    ])
  );
  // Stored before task rsn asked for a reason (L5: a reason is worded).
  n.unreasoned = await postNote(
    n.person,
    '2026-04-28',
    'Synthetic reason',
    async (note) => {
      await (note.items as Doc[])[0].set('quantity', -1);
    },
    true
  );
  t.equal(
    ((await fyo.db.get(ModelNameEnum.SalesInvoice, n.unreasoned)) as Row)
      .returnReason ?? null,
    null,
    'a credit note posted without a reason'
  );
  t.end();
});

test('setup: 2026-05, each refusal class beside documents that prepare; a till sale', async (t) => {
  n.usd = await post(OVERSEAS, '2026-05-04', [{ rate: 100, tax: 'SR' }], {
    exchangeRate: 1.35,
  });
  n.purchase = await post(
    SUPPLIER,
    '2026-05-05',
    [{ rate: 600, tax: 'TX' }],
    {},
    ModelNameEnum.PurchaseInvoice
  );
  const program = 'Synthetic Points';
  await run('create_loyalty_program', {
    name: program,
    fromDate: '2026-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 1,
    expiryDays: 365,
    expenseAccount: 'General Expenses',
  });
  await run('set_customer_loyalty_program', { party: LOYAL, program });
  n.earned = await post(LOYAL, '2026-05-06', [{ rate: 1000, tax: 'SR' }]);
  n.loyalty = (
    await run('create_draft_sales_invoice', {
      party: LOYAL,
      date: '2026-05-07',
      items: [{ item: ITEM, quantity: 1, rate: '200.00', tax: 'SR' }],
      redeemLoyaltyPoints: 50,
    })
  ).name as string;
  await approve(ModelNameEnum.SalesInvoice, n.loyalty);
  await run('submit_document', {
    schemaName: ModelNameEnum.SalesInvoice,
    name: n.loyalty,
  });
  n.oldWay = await postedBefore122(() =>
    post(BUYER, '2026-05-08', [{ rate: 1000, tax: 'SR' }], {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(100),
      discountAfterTax: false,
    })
  );
  n.srcaS = await post(BUYER, '2026-05-09', [
    { rate: 6000, tax: 'SRCA-S', quantity: 2 },
  ]);
  n.osOnly = await post(BUYER, '2026-05-11', [{ rate: 70, tax: 'OS' }]);
  n.uncoded = await post(BUYER, '2026-05-12', [{ rate: 30, tax: null }]);
  n.noUen = await post(NO_UEN, '2026-05-13', [{ rate: 100, tax: 'SR' }]);
  n.cancelled = await sale('2026-05-14', 400);
  await approve(ModelNameEnum.SalesInvoice, n.cancelled, 'cancel');
  await run('cancel_document', {
    schemaName: ModelNameEnum.SalesInvoice,
    name: n.cancelled,
  });
  const draft = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: BUYER,
    date: parseCalendarDate('2026-05-15'),
    items: [{ item: ITEM, quantity: 1, rate: fyo.pesa(10), tax: 'SR' }],
  } as DocValueMap) as Invoice;
  await draft.runFormulas();
  await draft.sync();
  n.draft = draft.name!;
  // ESN33, still unused, given 9% (the verifier's S4), then a sale on it.
  const esn33 = await fyo.doc.getDoc(ModelNameEnum.Tax, 'ESN33');
  await (esn33.details as Doc[])[0].set('rate', 9);
  await esn33.sync();
  n.rateOff = await post(BUYER, '2026-05-19', [
    { rate: 100, tax: 'SR' },
    { rate: 300, tax: 'ESN33' },
  ]);
  n.good5 = await sale('2026-05-20', 250);

  const [cash] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Cash', isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  await (
    await fyo.doc.getDoc('PaymentMethod', 'Cash')
  ).setAndSync('account', cash.name);
  await run('create_location', { name: 'Synthetic Shop Floor' });
  await run('set_till_settings', {
    till: TILL,
    customer: WALK_IN,
    location: 'Synthetic Shop Floor',
  });
  const session = (
    await openTillSession(fyo, {
      till: TILL,
      cashier: CASHIER,
      openingCount: [],
    })
  ).session;
  n.till = (
    (await recordSale(fyo, session, {
      idempotencyKey: '3b6-prepare-till-sale',
      draftedBy: CASHIER,
      customer: WALK_IN,
      lines: [{ item: TILL_ITEM, quantity: 1, rate: '100' }],
      payments: [{ method: 'Cash', amount: '109.00' }],
      soldAt: '2026-05-18',
    })) as Row
  ).sale.invoice as string;
  await recordClosingCount(fyo, {
    session,
    closingCount: [{ denomination: 1, count: 109 }],
    by: CASHIER,
  });
  const req = await requestTillSessionBatch(fyo, {
    session,
    draftedBy: CASHIER,
    key: '3b6-prepare-till-close',
  });
  await decideBatch(
    fyo,
    req.batch!.id,
    {
      decision: 'approve',
      approverId: 'synthetic-owner',
      approverKind: 'human',
      reason: 'Counted',
    },
    TOKEN
  );
  const posted = await postUiBatch(fyo, req.batch!.id, 'synthetic-owner');
  t.ok(posted.result.complete, 'the till session’s batch posted');
  t.end();
});

/* ------------------------------------------------------------------ */
/* 1. Step 0                                                           */
/* ------------------------------------------------------------------ */

test('1. step 0: bad input, no GST number and the company’s lacks refuse the call once; a Peppol ID stored as 0195:<UEN> is a company lack (follow-up 1)', async (t) => {
  const april = { from: '2026-04-01', to: '2026-04-30' };
  for (const [label, args, field] of [
    ['neither a period nor documents', {}, 'from'],
    ['from alone', { from: '2026-04-01' }, 'to'],
    ['to before from', { from: '2026-04-30', to: '2026-04-01' }, 'to'],
    ['a document named twice', named(n.mixed, n.mixed), 'documents[1]'],
    [
      'a named document outside the period',
      { ...named(n.good5), ...april },
      'documents[0]',
    ],
  ] as [string, Row, string][]) {
    const f = await failure(prepare(args));
    t.deepEqual(
      [f?.code, f?.details?.field],
      ['VALIDATION_ERROR', field],
      `${label}: VALIDATION_ERROR on ${field}`
    );
  }
  const tooMany = await failure(
    prepare({
      documents: Array.from({ length: 201 }, (_, i) => ({
        schemaName: 'SalesInvoice',
        name: `SINV-${i}`,
      })),
    })
  );
  t.equal(tooMany?.code, 'VALIDATION_ERROR', '201 documents: VALIDATION_ERROR');

  await setSingle('gstRegistrationNumber', '');
  const noGst = await failure(prepare(april));
  await setSingle('gstRegistrationNumber', GST_NO);
  t.deepEqual(
    [noGst?.code, noGst?.reason],
    ['BUSINESS_RULE_VIOLATION', 'INVOICENOW_NO_GST_NUMBER'],
    'no GST number: INVOICENOW_NO_GST_NUMBER'
  );

  // Mutation caught: drop the company-lack refusal (each document would
  // be refused alone, or prepared, and the call would answer).
  const lacking = async (field: string, value: string | null) => {
    await setSingle(field, value);
    try {
      return await failure(prepare(april));
    } finally {
      await setSingle(field, field === 'taxId' ? UEN : PEPPOL);
    }
  };
  const bare = await lacking('peppolId', '0195:202612345A');
  t.deepEqual(
    [bare?.code, bare?.reason],
    ['BUSINESS_RULE_VIOLATION', 'INVOICENOW_COMPANY_LACKS'],
    '0195:<bare UEN>: refused once, a company lack'
  );
  t.deepEqual(
    (bare?.details?.lacks as Row[]).map((l) => l.code),
    ['COMPANY_PEPPOL_ID_FORM'],
    'its lack'
  );
  t.match(
    String((bare?.details?.lacks as Row[])[0].text),
    /isn’t in IMDA’s form.*0195:SGUEN202612345A.*for this UEN, 0195:SGUEN202612345A.*set_company_peppol_id/,
    'naming IMDA’s form, the form for this UEN, and the way out'
  );
  t.match(bare?.message ?? '', /COMPANY_PEPPOL_ID_FORM/, 'the call names it');
  const none = await lacking('peppolId', '');
  t.deepEqual(
    (none?.details?.lacks as Row[]).map((l) => l.code),
    ['COMPANY_NO_PEPPOL_ID'],
    'no Peppol ID: COMPANY_NO_PEPPOL_ID, in the shared check’s words'
  );
  const noUen = await lacking('taxId', '');
  t.deepEqual(
    (noUen?.details?.lacks as Row[]).map((l) => l.code),
    ['COMPANY_NO_UEN'],
    'no UEN: COMPANY_NO_UEN'
  );
  t.equal(
    (await fyo.db.getAllRaw(ModelNameEnum.InvoiceNowFile, { fields: ['name'] }))
      .length,
    0,
    'nothing was stored by any of them'
  );

  // The mapper's own check (follow-up 1). Mutation caught: the mapper back
  // on the 0195: prefix alone.
  const { file } = await invoiceNowDocumentOf(fyo, 'SalesInvoice', n.person, {
    strict: true,
  });
  const pinned = await pinnedInputsOf(
    fyo,
    file.lines.map((l) => l.unit)
  );
  let refused: InvoiceNowMapError | null = null;
  try {
    invoiceNowSalesFile(file, {
      ...pinned,
      seller: { ...pinned.seller, peppolId: '0195:202612345A' },
    });
  } catch (err) {
    refused = err as InvoiceNowMapError;
  }
  t.equal(refused?.code, 'INVOICENOW_UNMAPPABLE', 'the mapper refuses it');
  t.match(
    refused?.message ?? '',
    /isn’t in IMDA’s form.*SGUEN, SGUXN or SGGST.*0195:SGUEN<UEN>/,
    'naming IMDA’s form'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 2. The F5 tie                                                       */
/* ------------------------------------------------------------------ */

let aprilKey = '';
let april: InvoiceNowManifest;

test('2. the F5 tie: 2026-04 prepared whole; each row recorded from the binding and pinned inputs; the per-code totals equal the F5’s', async (t) => {
  aprilKey = '3b6-prepare-april';
  april = await prepare({ from: '2026-04-01', to: '2026-04-30' }, aprilKey);
  if (process.env.INVOICENOW_MANIFEST_OUT)
    fs.writeFileSync(
      process.env.INVOICENOW_MANIFEST_OUT,
      `${JSON.stringify(april, null, 2)}\n`
    );
  const period = [
    n.mixed,
    n.zeroRated,
    n.person,
    n.note,
    n.rounding,
    n.unreasoned,
  ];
  t.equal(april.format, INVOICENOW_MANIFEST_FORMAT, 'the manifest’s format');
  t.equal(april.notSent, INVOICENOW_NOT_SENT, 'it says nothing was sent');
  t.deepEqual(april.period, { from: '2026-04-01', to: '2026-04-30' });
  t.deepEqual(
    april.files.map((f) => f.document.name),
    period,
    'every document of the period, by date'
  );
  t.deepEqual(april.refused, [], 'none refused');
  t.deepEqual(
    [april.counts.prepared, april.counts.unchanged, april.counts.refused],
    [6, 0, 0]
  );
  t.ok(
    april.files.every(
      (f) =>
        f.version === 1 &&
        !f.revision &&
        !f.unchanged &&
        f.supersedes === null &&
        f.checks.irasSchematron ===
          'not run by Pacioli; your Access Point validates the file'
    ),
    'each a first version'
  );

  for (const name of period) {
    const f = fileOf(april, name);
    const [row] = await filesOf(name);
    const doc = (await fyo.db.get('SalesInvoice', name)) as Row;
    const approvals = (await fyo.db.getAllRaw('AgentApproval', {
      fields: ['name', 'contentHash'],
      filters: { referenceName: name, action: 'submit' },
    })) as Row[];
    t.deepEqual(
      {
        name: row.name,
        version: row.version,
        documentUuid: row.documentUuid,
        sha256: row.sha256,
        approvalRef: row.approvalRef,
        approvalKind: row.approvalKind,
        approvalContentHash: row.approvalContentHash,
        approvalSignatureCheck: row.approvalSignatureCheck,
        identitySource: row.identitySource,
        exportRun: row.exportRun,
        idempotencyKey: row.idempotencyKey,
        preparedBy: row.preparedBy,
        preparedByKind: row.preparedByKind,
        mapperVersion: row.mapperVersion,
        supersedes: row.supersedes ?? null,
        revisionReasons: row.revisionReasons ?? null,
      },
      {
        name: `INF-${name}-v1`,
        version: 1,
        documentUuid: doc.documentUuid,
        sha256: f.sha256,
        approvalRef: approvals[0].name,
        approvalKind: 'approval',
        approvalContentHash: approvals[0].contentHash,
        approvalSignatureCheck: 'valid',
        identitySource: 'signed',
        exportRun: april.exportRun,
        idempotencyKey: aprilKey,
        preparedBy: 'synthetic-agent',
        preparedByKind: 'agent',
        mapperVersion: MAPPER_VERSION,
        supersedes: null,
        revisionReasons: null,
      },
      `${name}: the row, from the binding and the write fields`
    );
    t.deepEqual(
      [f.uuid, f.file, f.fileName, f.approval.ref],
      [doc.documentUuid, row.name, `${row.name}.xml`, approvals[0].name],
      `${name}: the manifest’s file`
    );
    t.deepEqual(
      JSON.parse(row.sellerIdentity),
      {
        name: COMPANY,
        uen: UEN,
        gstNumber: GST_NO,
        peppolId: PEPPOL,
        gstRegistered: true,
      },
      `${name}: the pinned seller`
    );
    const validation = JSON.parse(row.validation);
    t.equal(
      validation.irasSchematron,
      'not run by Pacioli',
      `${name}: Schematron not run`
    );
    t.deepEqual(
      [validation.pacioli, validation.f5Tie.result, validation.lacks],
      ['passed', 'passed', []],
      `${name}: Pacioli’s checks`
    );
    const marker = await markerOf(name);
    t.ok(marker[0], `${name}: marked`);
    t.equal(marker[1], 'synthetic-agent', `${name}: by the preparer`);
  }
  t.deepEqual(
    JSON.parse((await filesOf(n.mixed))[0].unitCodes),
    { Hour: 'HUR', Unit: 'C62' },
    'the pinned unit codes'
  );
  t.equal(
    JSON.parse((await filesOf(n.unreasoned))[0].validation).creditNoteReason,
    'derived',
    'a credit note without a reason: worded, recorded as derived (L5)'
  );
  t.ok(
    fileOf(april, n.unreasoned).notes.some((x) => x.code === 'REASON_DERIVED'),
    'and noted in the manifest'
  );
  t.deepEqual(
    april.files
      .flatMap((f) => f.notes)
      .filter((x) => INTERNAL_NAME.test(x.text))
      .map((x) => x.code),
    [],
    'no note names an internal slice, decision or question code (S3-1)'
  );
  t.ok(
    fileOf(april, n.rounding).notes.some(
      (x) => x.code === 'LINE_ROUNDING_RESIDUE' && x.amount === '-0.01'
    ),
    'the rounding case needed the residue'
  );

  const f5 = await run('get_gst_f5_return', { period: '2026-04' });
  const rows = (f5.byCode.sales as Row[]).filter((r) => r.invoices > 0);
  t.deepEqual(
    april.totals.byCode.map((r) => r.code).sort(),
    rows.map((r) => r.code).sort(),
    'the same codes as the F5'
  );
  for (const r of rows) {
    const total = april.totals.byCode.find((x) => x.code === r.code)!;
    t.deepEqual(
      [total.files, total.f5, total.tallies],
      [{ base: r.base, gst: r.gst }, { base: r.base, gst: r.gst }, true],
      `${r.code}: the files and the F5 both ${r.base} and ${r.gst}`
    );
  }
  t.equal(april.totals.tallies, true, 'the whole tallies');
  t.ok(
    april.totals.byCode.find((x) => x.code === 'SR')!.files.base.length,
    'SR is counted'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 2b. Rounding across documents (the verifier's S3-1)                */
/* ------------------------------------------------------------------ */

test('2b. two documents posted before WP1.1, each with GST below the cent, tie one by one; the totals say the cent’s difference is the F5’s rounding', async (t) => {
  // Mutation caught: roundingOnly never set (a difference with no reason).
  const july = [
    await postedBeforeWp11(() =>
      post(BUYER, '2026-07-06', [{ rate: 5.5, tax: 'SR' }])
    ),
    await postedBeforeWp11(() =>
      post(BUYER, '2026-07-07', [{ rate: 5.5, tax: 'SR' }])
    ),
  ];
  const m = await prepare({ from: '2026-07-01', to: '2026-07-31' });
  t.deepEqual(m.refused, [], 'none refused');
  t.deepEqual(
    m.files.map((f) => [f.document.name, f.checks.f5Tie]),
    july.map((name) => [name, 'passed']),
    'each document ties with the F5 on its own'
  );
  const f5 = await run('get_gst_f5_return', { period: '2026-07' });
  const sr = (f5.byCode.sales as Row[]).find((r) => r.code === 'SR')!;
  t.deepEqual(
    [sr.base, sr.gst],
    ['11.00', '0.99'],
    'the F5: 0.495 twice, 0.99'
  );
  t.deepEqual(
    m.totals.byCode,
    [
      {
        code: 'SR',
        files: { base: '11.00', gst: '1.00' },
        f5: { base: '11.00', gst: '0.99' },
        tallies: false,
        roundingOnly: true,
        note: INVOICENOW_ROUNDING_NOTE,
      },
    ],
    'the files carry 0.50 each; the code says the difference is rounding'
  );
  t.deepEqual(
    [m.totals.tallies, m.totals.roundingOnly],
    [false, true],
    'the totals: not tallying, from rounding alone'
  );
  t.match(
    INVOICENOW_ROUNDING_NOTE,
    /Every document ties with the GST F5 on its own.*rounds the sum.*It isn’t a fault/,
    'its words'
  );
  t.notOk(
    april.totals.roundingOnly ||
      april.totals.byCode.some((x) => x.roundingOnly || x.note),
    'a period that tallies carries neither'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 3. The lead's test (d)                                              */
/* ------------------------------------------------------------------ */

test('3. the lead’s test (d): the period again is byte-identical, one row each, unchanged', async (t) => {
  // Mutation caught: drop the unchanged short-circuit (the insert refuses
  // the same bytes, and the document is refused).
  const again = await prepare({ from: '2026-04-01', to: '2026-04-30' });
  t.deepEqual(again.refused, [], 'none refused');
  t.ok(
    again.files.every((f) => f.unchanged && f.version === 1),
    'each unchanged, version 1'
  );
  t.deepEqual(
    again.files.map((f) => f.sha256),
    april.files.map((f) => f.sha256),
    'the same SHA-256s'
  );
  for (const name of [n.mixed, n.note, n.rounding]) {
    const rows = await filesOf(name);
    t.equal(rows.length, 1, `${name}: one row`);
    const { file } = await invoiceNowDocumentOf(fyo, 'SalesInvoice', name, {
      strict: true,
    });
    const rebuilt = invoiceNowSalesFile(
      file,
      await pinnedInputsOf(
        fyo,
        file.lines.map((l) => l.unit)
      )
    );
    t.ok(
      Buffer.from(rows[0].xml as string, 'utf8').equals(rebuilt.xml),
      `${name}: the stored bytes are byte-identical to a rebuild`
    );
  }
  t.deepEqual(
    [again.counts.prepared, again.counts.unchanged],
    [0, 6],
    'counted as unchanged'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 4. Each refusal class                                               */
/* ------------------------------------------------------------------ */

test('4. each refusal class, with its code and words; the run goes on past each', async (t) => {
  const may = await prepare({ from: '2026-05-01', to: '2026-05-31' });
  const expect: [string, string, RegExp][] = [
    [
      n.usd,
      'INVOICENOW_FOREIGN_CURRENCY',
      /is in USD\. Pacioli prepares InvoiceNow files for SGD documents only: a document in another currency needs a file that also gives its totals in SGD, as IRAS asks, and Pacioli doesn’t make that kind of file\.$/,
    ],
    [
      n.loyalty,
      'INVOICENOW_LOYALTY',
      /redeems loyalty points\. Whether IRAS wants GST on the price after the points is a question for an accountant that is still open, so Pacioli doesn’t make a file for it\.$/,
    ],
    [n.oldWay, 'INVOICENOW_OLD_DISCOUNT', /before Pacioli took discounts/],
    [n.osOnly, 'INVOICENOW_OUT_OF_SCOPE', /no line in InvoiceNow’s scope/],
    [n.uncoded, 'INVOICENOW_UNCODED', /no line with an IRAS code/],
    [n.noUen, 'INVOICENOW_LACKS', /lacks data IRAS needs.*PARTY_NO_LEGAL_ID/],
    [n.cancelled, 'INVOICENOW_CANCELLED', /is cancelled/],
    [n.draft, 'INVOICENOW_NOT_POSTED', /is a draft/],
    [
      n.till,
      'INVOICENOW_TILL_SALE',
      /is a till sale\. IRAS lets point-of-sale sales go as daily totals, so Pacioli doesn’t make a file for it on its own: it could later be counted twice beside a daily total\. Pacioli doesn’t make daily-total files either\.$/,
    ],
    [n.rateOff, 'INVOICENOW_RATE_MISMATCH', /ESN33, which is 0% GST/],
  ];
  for (const [name, code, words] of expect) {
    const r = refusalOf(may, name);
    t.equal(r?.code, code, `${name}: ${code}`);
    t.match(r?.text ?? '', words, `${name}: in its words`);
    t.notOk(
      INTERNAL_NAME.test(r?.text ?? ''),
      `${name}: no internal slice or question code`
    );
    await nothingLeft(t, name, name);
  }
  t.deepEqual(
    refusalOf(may, n.noUen).lacks?.map((l) => l.code),
    ['PARTY_NO_LEGAL_ID'],
    'the lack itself'
  );
  t.deepEqual(
    may.files.map((f) => f.document.name).sort(),
    [n.earned, n.srcaS, n.good5].sort(),
    'the documents after each refusal still prepared; the SRCA-S sale too, its customer’s GST number signed (#120 ibt048; the unsigned refusal: 4b)'
  );
  t.equal(may.counts.refused, expect.length, 'every refusal counted');
  t.equal(may.counts.refusedByCode.INVOICENOW_TILL_SALE, 1, 'by code');

  const listed = await prepare({
    documents: [
      { schemaName: 'PurchaseInvoice', name: n.purchase },
      { schemaName: 'SalesInvoice', name: 'SINV-NOT-THERE' },
      { schemaName: 'SalesInvoice', name: n.good5 },
    ],
  });
  t.equal(
    refusalOf(listed, n.purchase).code,
    'INVOICENOW_PURCHASE',
    'a named purchase: INVOICENOW_PURCHASE'
  );
  t.match(
    refusalOf(listed, n.purchase).text,
    /is a purchase\. Pacioli prepares InvoiceNow files for sales invoices and credit notes only\.$/,
    'in its words'
  );
  t.equal(
    refusalOf(listed, 'SINV-NOT-THERE').code,
    'INVOICENOW_NOT_FOUND',
    'a missing one: INVOICENOW_NOT_FOUND'
  );
  t.deepEqual(
    listed.files.map((f) => [f.document.name, f.unchanged]),
    [[n.good5, true]],
    'the run goes on: the named sale, already prepared, unchanged'
  );
  t.equal(listed.period, null, 'named only: no period');
  t.end();
});

/* ------------------------------------------------------------------ */
/* 4b. SRCA-S before and after gstn; 4c. rd1                          */
/* ------------------------------------------------------------------ */

test('4b. task gstn, the verifier’s S4 (1) and (3): posted as before gstn, an SRCA-S sale binds and is refused INVOICENOW_CUSTOMER_ACCOUNTING; an SR sale binds and prepares without IBT-048; a file for a customer with a number carries it, signed', async (t) => {
  const UNREGISTERED = 'Synthetic Unregistered Trade Buyer Pte. Ltd.';
  await run('create_party', { name: UNREGISTERED, role: 'Customer' });
  await run('set_party_legal_identity', {
    party: UNREGISTERED,
    legalRegistrationNumber: '202644444W',
    isIndividual: false,
  });
  await run('set_party_contact', {
    party: UNREGISTERED,
    address: {
      addressLine1: '6 Sample Lane',
      city: 'Singapore',
      postalCode: '000006',
      country: 'Singapore',
    },
  });
  const now = await failure(
    post(UNREGISTERED, '2026-06-29', [
      { rate: 6000, tax: 'SRCA-S', quantity: 2 },
    ])
  );
  t.ok(
    /SG_SRCA_S_NO_CUSTOMER_GST/.test(JSON.stringify(now)),
    `posted the normal way today, gstn refuses it at posting (${now?.message})`
  );
  // S4 (1): posted as code before gstn posted them, through the approval
  // gate: no number signed and none stored, no placeholder ever.
  const older = await asBeforeGstn(() =>
    post(UNREGISTERED, '2026-06-29', [
      { rate: 6000, tax: 'SRCA-S', quantity: 2 },
    ])
  );
  const olderSale = await asBeforeGstn(() => sale('2026-06-26', 300));
  // The customer records its number since (adding one is always allowed):
  // the file never reads it (L15/L16).
  await run('set_party_gst_registration_number', {
    party: UNREGISTERED,
    gstRegistrationNumber: 'M61234567W',
  });
  const fixture = JSON.parse(
    fs.readFileSync(
      path.join(
        __dirname,
        '../../tests/fixtures/approval-content-gstn/sg.json'
      ),
      'utf8'
    )
  ) as Row;
  const snapshotOf = async (name: string) =>
    ((await fyo.db.get('SalesInvoice', name)) as Row)
      .partyLegalRegistrationSnapshot;
  for (const [name, label] of [
    [older, 'the older SRCA-S sale'],
    [olderSale, 'the older SR sale'],
  ]) {
    t.deepEqual(
      Object.keys((await signedContent(name)).invoiceNow as Row),
      Object.keys(fixture.posted.content.invoiceNow as Row),
      `${label}: its approval signs {partyLegalIdentity} alone, as the approvals signed at gstn’s base (tests/fixtures/approval-content-gstn)`
    );
    t.equal(
      parseSnapshotGstNumber(await snapshotOf(name)),
      null,
      `${label}: no number stored`
    );
    const bound = await invoiceNowBindingOf(fyo, 'SalesInvoice', name);
    t.deepEqual(
      bound.ok
        ? [bound.ok, bound.identitySource, bound.signatureCheck]
        : [bound.ok, bound.code, bound.text],
      [true, 'signed', 'valid'],
      `${label}: it binds to its approval, signed and valid`
    );
  }
  t.deepEqual(
    [
      ((await fyo.db.get('Party', UNREGISTERED)) as Row).taxId,
      ((await fyo.db.get('Party', BUYER)) as Row).taxId,
    ],
    ['M61234567W', 'M81234567Y'],
    'both customers have a GST number now'
  );

  const m = await prepare(named(older, olderSale, n.srcaS));
  const r = refusalOf(m, older);
  t.deepEqual(
    [r?.code, r?.text, r?.more ?? []],
    [
      'INVOICENOW_CUSTOMER_ACCOUNTING',
      `${older} is a customer-accounting sale (a line on SRCA-S) posted before Pacioli signed the customer’s GST registration number with it, or for a customer with none then. Its InvoiceNow file must carry that number (IBT-048) [S15 §11.21], and a file never takes it from the customer as it is now, so no file is made from it. A change to the customer now won’t reach it, so it stays refused. Correct it with a credit note and a new invoice, which signs the customer’s number when it is posted; for a credit note, ask the accountant how to correct it. An ordinary sale posted without the number gets its file all the same, without the customer’s GST registration number (IBT-048).`,
      [],
    ],
    'the older SRCA-S sale: refused through the real path, in the narrowed words, for that reason alone'
  );
  await nothingLeft(t, older, 'the older SRCA-S sale');
  const prepared = fileOf(m, olderSale);
  t.deepEqual(
    [
      prepared?.version,
      prepared?.checks.f5Tie,
      prepared?.approval.identitySource,
    ],
    [1, 'passed', 'signed'],
    'the older SR sale: prepared, version 1, bound as signed'
  );
  const olderXml = (await filesOf(olderSale))[0].xml as string;
  t.deepEqual(
    [buyerGstIn(olderXml), olderXml.split('<cac:PartyTaxScheme>').length - 1],
    [null, 1],
    'the older SR sale: no IBT-048 (the seller’s PartyTaxScheme only), though its customer has a number now'
  );

  // S4 (3): a prepared file for a customer with a GST number carries the
  // number its approval signed, in IBT-048.
  for (const name of [n.srcaS, n.mixed]) {
    const signed = (await signedContent(name)).invoiceNow as Row;
    const [row] = await filesOf(name);
    t.deepEqual(
      [
        signed.partyGstRegistrationNumber,
        buyerGstIn(row.xml as string),
        row.approvalContentHash,
      ],
      [
        'M81234567Y',
        'M81234567Y',
        (
          (await fyo.db.get(
            'AgentApproval',
            (
              await approvalOf(name)
            ).name
          )) as Row
        ).contentHash,
      ],
      `${name}: the number in its signed approval content and in its file’s IBT-048, the file bound to that approval`
    );
  }
  t.equal(
    fileOf(m, n.srcaS)?.unchanged,
    true,
    'the signed SRCA-S sale, prepared in test 4: unchanged'
  );
  t.end();
});

test('4b-2. the L20 verifier’s S3-D3b: the tool’s description says the customer’s GST number (IBT-048) is the one signed at posting, or confirmed later by the owner, for the file and for INVOICENOW_CUSTOMER_ACCOUNTING; never “signed at posting” alone', (t) => {
  // Mutation caught: either phrase back to "signed at posting" alone.
  const d = prepareInvoiceNowFilesTool.description;
  t.ok(
    d.includes(
      'The customer’s GST registration number (IBT-048) is the one signed at posting, or confirmed later by the owner with an older invoice’s UEN, never read from the customer now'
    ),
    'IBT-048: signed at posting, or confirmed later by the owner; never read from the customer now'
  );
  t.ok(
    d.includes(
      'INVOICENOW_CUSTOMER_ACCOUNTING (an SRCA-S document with no customer GST registration number signed at posting, or confirmed later by the owner: where its UEN also waits on the owner’s confirmation, the owner confirms the number with it on /invoicenow/confirm?party=<party>, not an agent; otherwise it stays refused, its way out a credit note and a new invoice, which signs the number when it is posted: the new invoice gets the file, and the original stays refused; for a credit note, ask the accountant how)'
    ),
    'INVOICENOW_CUSTOMER_ACCOUNTING: neither signed nor confirmed; the owner’s way out where the UEN waits too, else refused'
  );
  t.deepEqual(
    [
      ...d.matchAll(/signed at posting(?!, or confirmed later by the owner)/g),
    ].map((m) => d.slice(Math.max(0, m.index! - 60), m.index! + 40)),
    [],
    'no “signed at posting” without “or confirmed later by the owner”'
  );
  t.end();
});

test('4c. task rd1: a credit note returning part of an SR invoice, its line discounted by an amount per unit, prepares one 381 file that ties', async (t) => {
  const sold = await post(BUYER, '2026-06-28', [
    { rate: 1000, tax: 'SR', quantity: 2 },
  ]);
  const note = await postNote(
    sold,
    '2026-06-30',
    'Synthetic unit returned, 100 off it as agreed',
    async (doc) => {
      const line = (doc.items as Doc[])[0];
      await line.set('quantity', -1);
      await line.set('setItemDiscountAmount', true);
      await line.set('itemDiscountAmount', fyo.pesa(100));
    }
  );
  const m = await prepare(named(note));
  t.deepEqual(m.refused, [], 'none refused (no RATE_MISMATCH)');
  const f = fileOf(m, note);
  t.deepEqual(
    [f?.document.type, f?.version, f?.checks.f5Tie],
    ['credit-note', 1, 'passed'],
    'one credit note file, its F5 tie passed'
  );
  const xml = (await filesOf(note))[0].xml as string;
  t.ok(
    xml.includes('<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>'),
    'a 381'
  );
  const lines = xml.match(
    /<cac:CreditNoteLine>[\s\S]*?<\/cac:CreditNoteLine>/gu
  );
  t.equal(lines?.length, 1, 'one line');
  const amountIn = (block: string, tag: string) =>
    new RegExp(`<cbc:${tag} currencyID="SGD">([^<]*)</cbc:${tag}>`, 'u').exec(
      block
    )?.[1];
  t.deepEqual(
    [
      amountIn(lines![0], 'LineExtensionAmount'),
      amountIn(lines![0], 'PriceAmount'),
    ],
    ['900.00', '900.00'],
    'the line: 1,000 less 100 off the unit, its net unit price 900.00'
  );
  const subtotal =
    /<cac:TaxSubtotal>\s*<cbc:TaxableAmount currencyID="SGD">([^<]*)<\/cbc:TaxableAmount>\s*<cbc:TaxAmount currencyID="SGD">([^<]*)<\/cbc:TaxAmount>\s*<cac:TaxCategory>\s*<cbc:ID>([^<]*)<\/cbc:ID>/u.exec(
      xml
    );
  t.deepEqual(
    subtotal?.slice(1),
    ['900.00', '81.00', 'SR'],
    'its TaxSubtotal: SR 900.00 and 81.00'
  );
  const { file } = await invoiceNowDocumentOf(fyo, 'SalesInvoice', note, {
    strict: true,
  });
  t.deepEqual(
    file.parts.parts
      .filter((p) => p.code)
      .map((p) => [p.code, formatUnits(p.base, 2), formatUnits(p.gst, 2)]),
    [['SR', '-900.00', '-81.00']],
    'the F5 part: SR −900.00 and −81.00, the subtotal signed back'
  );
  t.deepEqual(
    m.totals.byCode,
    [
      {
        code: 'SR',
        files: { base: '-900.00', gst: '-81.00' },
        f5: { base: '-900.00', gst: '-81.00' },
        tallies: true,
      },
    ],
    'the totals tally'
  );
  t.end();
});

test('4c-2. the verifier’s S4 (2): a credit note returning two units of an SR invoice, 100 off each unit: PriceAmount is the net ÷ the quantity', async (t) => {
  // Mutation caught: PriceAmount from the posted rate (1,000) or the net
  // undivided (1,800).
  const sold = await post(BUYER, '2026-06-27', [
    { rate: 1000, tax: 'SR', quantity: 2 },
  ]);
  const note = await postNote(
    sold,
    '2026-06-30',
    'Synthetic two units returned, 100 off each as agreed',
    async (doc) => {
      const line = (doc.items as Doc[])[0];
      await line.set('setItemDiscountAmount', true);
      await line.set('itemDiscountAmount', fyo.pesa(100));
    }
  );
  const m = await prepare(named(note));
  t.deepEqual(m.refused, [], 'none refused');
  t.equal(fileOf(m, note)?.checks.f5Tie, 'passed', 'its F5 tie passed');
  const xml = (await filesOf(note))[0].xml as string;
  const line = /<cac:CreditNoteLine>[\s\S]*?<\/cac:CreditNoteLine>/u.exec(
    xml
  )?.[0] as string;
  const value = (tag: string) =>
    new RegExp(`<cbc:${tag}[^>]*>([^<]*)</cbc:${tag}>`, 'u').exec(line)?.[1];
  const [quantity, net, price] = [
    value('CreditedQuantity'),
    value('LineExtensionAmount'),
    value('PriceAmount'),
  ];
  t.deepEqual(
    [quantity, net, price],
    ['2', '1800.00', '900.00'],
    'two units of 1,000 less 100 each: 1,800.00 net, 900.00 a unit'
  );
  t.equal(
    Number(price) * Number(quantity),
    Number(net),
    'PriceAmount × CreditedQuantity = LineExtensionAmount'
  );
  t.end();
});

test('4d. #120 ibt048: signed SRCA-S documents prepare, IBT-048, SRCA-S at 0, IBT-022 with the statement at the original invoice’s date rate; each ties to the F5; L23: the 2023 sale itself is outside InvoiceNow', async (t) => {
  // Mutations caught: the SRCA-S refusal kept for signed documents; the
  // statement's rate fixed at 9%; a credit note's statement on its own
  // date; the reason dropped from a credit note's Note. L23: the floor
  // ignored for a named document (the 2023 sale prepared), or applied to
  // the original's date instead of the document's (the 2026 note refused).
  const y2023 = await post(BUYER, '2023-06-20', [
    { rate: 1000, tax: 'SRCA-S', quantity: 12 },
  ]);
  const note2023 = await postNote(
    y2023,
    '2026-06-24',
    'Synthetic unit returned from the 2023 delivery',
    async (doc) => {
      await (doc.items as Doc[])[0].set('quantity', -1);
    }
  );
  const m = await prepare(named(y2023, note2023));
  t.deepEqual(
    [
      m.refused.map((r) => [r.document.name, r.code, r.more]),
      m.files.map((f) => f.document.name),
    ],
    [[[y2023, 'INVOICENOW_DATED_BEFORE_START', undefined]], [note2023]],
    'L23: the 2023 sale refused alone, dated before InvoiceNow began; its 2026 credit note prepared'
  );
  await nothingLeft(t, y2023, 'L23: the 2023 sale');
  // The 2023 sale's own 8% statement is the mapper's (its spec, srca2023).
  const expect: [string, string, string, string, string][] = [
    [
      n.srcaS,
      'Sale made under customer accounting. Customer to account for GST of SGD 1080.00.',
      '12000.00',
      'Invoice',
      '2026: 9% of 12,000.00',
    ],
    [
      note2023,
      'Synthetic unit returned from the 2023 delivery. Customer accounting: Customer to account for output tax adjustment of -SGD 80.00 to IRAS.',
      '1000.00',
      'CreditNote',
      'a 2026 credit note on the 2023 sale: its reason, then the statement at the original’s 8%',
    ],
  ];
  for (const [name, note, base, type, label] of expect) {
    const [row] = await filesOf(name);
    const xml = row.xml as string;
    const validation = JSON.parse(row.validation);
    t.deepEqual(
      [
        row.fileType,
        buyerGstIn(xml),
        noteIn(xml),
        xml.split('<cbc:Note>').length - 1,
      ],
      [type, 'M81234567Y', note, 1],
      `${label}: IBT-048 and one IBT-022`
    );
    t.ok(
      xml.includes(
        `<cbc:TaxableAmount currencyID="SGD">${base}</cbc:TaxableAmount>\n      <cbc:TaxAmount currencyID="SGD">0.00</cbc:TaxAmount>\n      <cac:TaxCategory>\n        <cbc:ID>SRCA-S</cbc:ID>\n        <cbc:Percent>0</cbc:Percent>`
      ) &&
        xml.includes(
          '<cac:ClassifiedTaxCategory>\n        <cbc:ID>SRCA-S</cbc:ID>\n        <cbc:Percent>0</cbc:Percent>'
        ),
      `${label}: the subtotal and the line SRCA-S at 0, ${base}`
    );
    const sign = type === 'CreditNote' ? '-' : '';
    t.deepEqual(
      [validation.f5Tie.result, validation.f5Tie.byCode],
      ['passed', [{ code: 'SRCA-S', base: `${sign}${base}`, gst: '0.00' }]],
      `${label}: the F5 tie passed, the SRCA-S part ${sign}${base} with no output tax`
    );
  }
  t.deepEqual(
    m.totals.byCode,
    [
      {
        code: 'SRCA-S',
        files: { base: '-1000.00', gst: '0.00' },
        f5: { base: '-1000.00', gst: '0.00' },
        tallies: true,
      },
    ],
    'the totals: the 1,000.00 credited, the file as the F5'
  );
  // The F5 return holds an SRCA-S sale in Box 1 at its value, with no
  // output tax for the supplier: the file's subtotal.
  const f5 = await run('get_gst_f5_return', { period: '2026-05' });
  const srcaRow = (f5.byCode.sales as Row[]).find((r) => r.code === 'SRCA-S');
  t.deepEqual(
    [srcaRow?.base, srcaRow?.gst],
    ['12000.00', '0.00'],
    'May’s F5: SRCA-S 12,000.00 and no GST, as n.srcaS’s TaxSubtotal'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 4e. #120 ca-threshold: print's below-threshold warning as a note    */
/* ------------------------------------------------------------------ */

const BELOW_CODE = 'CUSTOMER_ACCOUNTING_BELOW_THRESHOLD';
/** The note's words [S23 §9.5.2, §9.5.3], word for word. */
const BELOW = (original: string, remaining: string) =>
  `This credit brings the value of ${original} under customer accounting to S$${remaining} before GST, at or below IRAS's S$10,000 threshold [S23 §9.5.3]. This file carries only IRAS's statement for a credit given, the customer's output tax adjustment [S23 §9.5.2]. IRAS then expects either the whole of ${original} to be credited and a standard-rated tax invoice issued for the revised value, with GST charged (9.5.3(a)), or one credit note to show both the supplier's and the customer's output tax adjustments (9.5.3(b)), unless the supplier applies customer accounting to that customer regardless of value under IRAS's option, with a written agreement jointly notified to the Comptroller and the yearly conditions met [S23 §9.3.3]. Pacioli doesn't write 9.5.3(b)'s second statement. Check with the owner or their accountant before the file is handed to the Access Point.`;
/** A signed SRCA-S sale to the buyer, `quantity` × `rate`, posted. */
const srcaSale = (date: string, rate: number, quantity: number) =>
  post(BUYER, date, [{ rate, tax: 'SRCA-S', quantity }]);
/** A credit note returning `quantity` units of its sale's line (all, without). */
const srcaCredit = (
  original: string,
  date: string,
  quantity?: number,
  reason = 'Synthetic prescribed goods returned'
) =>
  postNote(
    original,
    date,
    reason,
    quantity === undefined
      ? undefined
      : async (doc) => {
          await (doc.items as Doc[])[0].set('quantity', -quantity);
        }
  );
/** A file's below-threshold notes in a manifest. */
const belowIn = (m: InvoiceNowManifest, name: string) =>
  (fileOf(m, name)?.notes ?? []).filter((x) => x.code === BELOW_CODE);

test('4e. #120 ca-threshold: a credit note leaving its SRCA-S sale at S$10,000 or less gets print’s warning as a note beside the file, never in it; re-prepared it is unchanged and keeps the note', async (t) => {
  // Mutations caught: the note in the bytes; the note making a revision;
  // the note dropped from the manifest of an unchanged file.
  const sold = await srcaSale('2026-08-03', 1000, 12);
  const note = await srcaCredit(sold, '2026-08-04', 3);
  const m = await prepare(named(sold, note));
  t.deepEqual(m.refused, [], 'none refused');
  t.deepEqual(
    belowIn(m, note),
    [
      {
        code: BELOW_CODE,
        text: BELOW(sold, '9,000.00'),
        invoice: sold,
        original: '12000.00',
        remaining: '9000.00',
      },
    ],
    '12,000.00 less a credit of 3,000.00 leaves 9,000.00: the note, print’s words for a file, with the figures'
  );
  t.deepEqual(belowIn(m, sold), [], 'the sale itself: no such note');

  // The bytes are the mapper's alone: with or without the note, the same.
  const [row] = await filesOf(note);
  const { file } = await invoiceNowDocumentOf(fyo, 'SalesInvoice', note, {
    strict: true,
  });
  const bare = invoiceNowSalesFile(
    file,
    await pinnedInputsOf(
      fyo,
      file.lines.map((l) => l.unit)
    )
  );
  t.deepEqual(
    [row.sha256, fileOf(m, note).sha256, row.xml],
    [bare.sha256, bare.sha256, bare.xml.toString('utf8')],
    'the stored bytes are the mapper’s, which knows nothing of the note: the same SHA-256'
  );
  t.deepEqual(
    [
      noteIn(row.xml as string),
      /threshold|9,000|9000\.00|9\.5\.3/.test(row.xml as string),
    ],
    [
      'Synthetic prescribed goods returned. Customer accounting: Customer to account for output tax adjustment of -SGD 270.00 to IRAS.',
      false,
    ],
    'the file: its reason and §9.5.2’s statement only, nothing of the note'
  );
  t.deepEqual(
    (JSON.parse(row.validation).notes as Row[]).filter(
      (x) => x.code === BELOW_CODE
    ),
    belowIn(m, note),
    'the record’s validation summary keeps the note too'
  );

  const again = await prepare(named(note));
  t.deepEqual(
    [
      fileOf(again, note).unchanged,
      fileOf(again, note).version,
      fileOf(again, note).sha256,
      (await filesOf(note)).length,
      belowIn(again, note),
    ],
    [true, 1, bare.sha256, 1, belowIn(m, note)],
    'prepared again: unchanged, one row, the same bytes, the note still in the manifest'
  );
  t.end();
});

test('4e-2. #120 ca-threshold: no note when the whole sale is credited, when 11,000.00 is left, or on an original of exactly 10,000.00', async (t) => {
  // Mutations caught: the note when nothing is left; the note when the
  // original was S$10,000 or less; the threshold moved.
  const whole = await srcaSale('2026-08-05', 1000, 12);
  const all = await srcaCredit(whole, '2026-08-06');
  const over = await srcaSale('2026-08-05', 1000, 12);
  const little = await srcaCredit(over, '2026-08-06', 1);
  const ten = await srcaSale('2026-08-05', 1000, 10);
  const fromTen = await srcaCredit(ten, '2026-08-06', 1);
  const m = await prepare(named(all, little, fromTen));
  t.deepEqual(
    [m.refused, m.files.length],
    [[], 3],
    'all three credit notes prepared'
  );
  t.deepEqual(
    belowIn(m, all),
    [],
    'the whole 12,000.00 credited: 0.00 left, no note (what IRAS asks first)'
  );
  t.deepEqual(
    belowIn(m, little),
    [],
    'a credit of 1,000.00: 11,000.00 left, still over, no note'
  );
  t.deepEqual(
    belowIn(m, fromTen),
    [],
    'an original of exactly 10,000.00, less 1,000.00: never over, no note'
  );
  t.end();
});

test('4e-3. #120 ca-threshold: two credits of 1,500.00: the second gets the note, the first doesn’t, even prepared again after the second; a cancelled earlier credit counts for nothing', async (t) => {
  // Mutations caught: later credits counted for a posted note; a
  // cancelled credit counted; earlier credits ignored.
  const sold = await srcaSale('2026-08-07', 1500, 8);
  const first = await srcaCredit(sold, '2026-08-08', 1);
  t.deepEqual(
    belowIn(await prepare(named(first)), first),
    [],
    'the first, 1,500.00: 10,500.00 left, no note'
  );
  const second = await srcaCredit(sold, '2026-08-09', 1);
  t.deepEqual(
    belowIn(await prepare(named(second)), second).map((x) => [
      x.text,
      (x as Row).original,
      (x as Row).remaining,
    ]),
    [[BELOW(sold, '9,000.00'), '12000.00', '9000.00']],
    'the second, 1,500.00: with the first, 9,000.00 left, the note'
  );
  const firstAgain = await prepare(named(first));
  t.deepEqual(
    [fileOf(firstAgain, first).unchanged, belowIn(firstAgain, first)],
    [true, []],
    'the first prepared again, the second posted since: unchanged, and still no note (only earlier credits count)'
  );

  const withCancelled = await srcaSale('2026-08-10', 1000, 12);
  const cancelled = await srcaCredit(withCancelled, '2026-08-11', 2);
  await approve('SalesInvoice', cancelled, 'cancel');
  await run('cancel_document', { schemaName: 'SalesInvoice', name: cancelled });
  t.ok(
    ((await fyo.db.get('SalesInvoice', cancelled)) as Row).cancelled,
    'the credit of 2,000.00 is cancelled'
  );
  const after = await srcaCredit(withCancelled, '2026-08-12', 1);
  t.deepEqual(
    belowIn(await prepare(named(after)), after),
    [],
    'a credit of 1,000.00 after the cancelled one: it counts for nothing, 11,000.00 left, no note'
  );
  t.end();
});

test('4e-4. #120 ca-threshold: the one rule, sgCustomerAccountingBelowThreshold, called as prepare calls it: nothing for a credit of a sale before 2019 (whose file is refused anyway) or for a cancelled credit note', async (t) => {
  // Mutations caught: the warning before 2019 (print's 2018 case credits
  // too little to reach the threshold, and the mapper refuses the file);
  // a cancelled note warned (prepare refuses cancelled documents first).
  const rule = async (name: string) => {
    const doc = (await fyo.doc.getDoc('SalesInvoice', name)) as Invoice;
    await doc.load();
    const found = await sgCustomerAccountingBelowThreshold(fyo, doc);
    return found && [found.invoice, found.remainingText];
  };
  const old = await srcaSale('2018-06-15', 1000, 12);
  const oldNote = await srcaCredit(old, '2026-08-15', 3);
  t.equal(
    await rule(oldNote),
    null,
    'a credit leaving 9,000.00 of a sale dated 2018: customer accounting hadn’t begun, nothing'
  );
  const m = await prepare(named(oldNote));
  t.deepEqual(
    [refusalOf(m, oldNote)?.code, m.files.length],
    ['INVOICENOW_UNMAPPABLE', 0],
    'and its file is refused: no rate before 2019'
  );
  const from2019 = await srcaSale('2019-01-01', 1000, 12);
  t.deepEqual(
    await rule(await srcaCredit(from2019, '2026-08-15', 3)),
    [from2019, '9,000.00'],
    'the same credit of a sale dated 1 Jan 2019: 9,000.00 left, found'
  );

  const sold = await srcaSale('2026-08-15', 1000, 12);
  const note = await srcaCredit(sold, '2026-08-16', 3);
  t.deepEqual(
    await rule(note),
    [sold, '9,000.00'],
    'posted, a credit of 3,000.00: found'
  );
  await approve('SalesInvoice', note, 'cancel');
  await run('cancel_document', { schemaName: 'SalesInvoice', name: note });
  t.equal(
    await rule(note),
    null,
    'the same credit note cancelled: it counts for nothing, nothing found'
  );
  t.end();
});

test('4f. #120 ca-threshold S4 (a): a reason ending in ":" gets a full stop before the statement, not ":."; a file stored under sg-sales-2 with ":." is revised under sg-sales-3, the reason mapperVersion', async (t) => {
  // Mutations caught: noteOf keeping a trailing ":"; MAPPER_VERSION not
  // bumped (the new bytes would be a revision for "document").
  const sold = await srcaSale('2026-08-13', 1000, 12);
  const note = await srcaCredit(
    sold,
    '2026-08-14',
    1,
    'Synthetic goods returned, see the delivery note:'
  );
  const binding = await invoiceNowBindingOf(fyo, 'SalesInvoice', note);
  if (!binding.ok) throw new Error(binding.text);
  const { file } = await invoiceNowDocumentOf(fyo, 'SalesInvoice', note, {
    strict: true,
  });
  const pinned = await pinnedInputsOf(
    fyo,
    file.lines.map((l) => l.unit)
  );
  const statement =
    'Customer accounting: Customer to account for output tax adjustment of -SGD 90.00 to IRAS.';
  const today = invoiceNowSalesFile(file, pinned).xml.toString('utf8');
  t.equal(
    noteIn(today),
    `Synthetic goods returned, see the delivery note. ${statement}`,
    'today’s Note: the ":" gives way to a full stop'
  );
  // sg-sales-2's bytes for this input: the same, with its ":." Note.
  const old = `Synthetic goods returned, see the delivery note:. ${statement}`;
  const before = today.replace(noteIn(today) as string, old);
  t.notEqual(before, today, 'sg-sales-2’s bytes differ');
  await insertInvoiceNowFile(fyo, {
    schemaName: 'SalesInvoice',
    document: note,
    documentUuid: file.documentUuid as string,
    fileType: 'CreditNote',
    xml: before,
    preparedBy: 'synthetic-agent',
    preparedByKind: 'agent',
    approvalRef: binding.approvalRef,
    approvalKind: binding.approvalKind,
    approvalContentHash: binding.approvalContentHash,
    approvalSignatureCheck: binding.signatureCheck,
    documentContentHash: binding.documentContentHash,
    identitySource: binding.identitySource,
    sellerIdentity: { ...pinned.seller, gstRegistered: true },
    unitCodes: pinned.unitCodes,
    mapperVersion: 'sg-sales-2',
  });
  await markInvoiceNowPrepared(fyo, 'SalesInvoice', note, 'synthetic-agent');
  const v2 = fileOf(await prepare(named(note)), note);
  t.deepEqual(
    [v2?.version, v2?.revision, v2?.revisionReasons, v2?.supersedes],
    [2, true, ['mapperVersion'], `INF-${note}-v1`],
    'version 2, superseding version 1, the reason mapperVersion alone'
  );
  t.deepEqual(
    (await filesOf(note)).map((r) => [
      r.version,
      r.mapperVersion,
      noteIn(r.xml as string),
    ]),
    [
      [1, 'sg-sales-2', old],
      [
        2,
        'sg-sales-3',
        `Synthetic goods returned, see the delivery note. ${statement}`,
      ],
    ],
    'version 1 under sg-sales-2 with ":."; version 2 under sg-sales-3 with the full stop'
  );
  t.equal(
    MAPPER_VERSION,
    'sg-sales-3',
    'the mapper version (#120 ca-threshold)'
  );
  t.end();
});

test('4f-2. #120 sweep 6 (B5): a credit note whose reason is marks alone is prepared, its Note the statement alone, with REASON_WITHOUT_WORDS in the manifest; prepared again it is unchanged and keeps the note', async (t) => {
  // Mutation caught: the note not pushed (the manifest would have none).
  const sold = await srcaSale('2026-08-20', 1000, 12);
  const note = await srcaCredit(sold, '2026-08-21', 1, ' : ');
  const statement =
    'Customer accounting: Customer to account for output tax adjustment of -SGD 90.00 to IRAS.';
  const first = fileOf(await prepare(named(note)), note);
  const words = `The credit note’s reason, " : ", has no words, so its Note carries the customer-accounting statement alone. Check with the owner whether to correct the credit note before the file goes to the Access Point.`;
  t.deepEqual(
    (first?.notes ?? []).map((x) => [x.code, x.text]),
    [['REASON_WITHOUT_WORDS', words]],
    'the manifest notes it, in plain words'
  );
  t.notOk(
    INTERNAL_NAME.test(words),
    'its words name no internal slice or question code'
  );
  t.equal(
    noteIn((await filesOf(note))[0].xml as string),
    statement,
    'the file’s Note: the statement alone'
  );
  const again = fileOf(await prepare(named(note)), note);
  t.deepEqual(
    [again?.unchanged, again?.version, (again?.notes ?? []).map((x) => x.code)],
    [true, 1, ['REASON_WITHOUT_WORDS']],
    'prepared again: unchanged, version 1, the note kept'
  );
  t.equal(
    MAPPER_VERSION,
    'sg-sales-3',
    'no byte changed, so the mapper version stays'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 4g. #120 L23: InvoiceNow's date floor                               */
/* ------------------------------------------------------------------ */

test('4g. #120 L23: a document named but dated before 1 November 2025 is refused in the floor’s words, no row, no marker; a straddling period selects from 1 November and says so; one ending 31 October is refused', async (t) => {
  // Mutations caught: the floor ignored (the October sale prepared, or
  // selected by the period); a straddling period read from its own first
  // day; the floor off by a day (31 October prepared, or 1 November
  // refused); the floor applied to the period's end, not each document's
  // date (October selected from a period ending in November).
  const oct31 = await sale('2025-10-31', 310);
  const nov1 = await sale('2025-11-01', 111);
  const nov20 = await sale('2025-11-20', 120);
  // An October SRCA-S sale as posted before Pacioli kept the identity (no
  // snapshot): on or after the floor its file's refusal would name the
  // owner's page to confirm an older UEN, which never lists it.
  const octOlder = await srcaSale('2025-10-15', 1000, 12);
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name: octOlder,
    partyLegalRegistrationSnapshot: null,
  });
  fyo.doc.removeFromCache(ModelNameEnum.SalesInvoice, octOlder);
  const floorWords = (name: string, date: string) =>
    `${name} is dated ${date}, before InvoiceNow began on 1 November 2025, the earliest date the requirement applies to any business [S15 5.5(a)]. It isn’t InvoiceNow data, so no file is made from it.`;
  const WHY =
    'Documents dated before 1 November 2025 are outside InvoiceNow: it is the earliest date the requirement applies to any business, a newly incorporated company that registers for GST voluntarily (IRAS e-Tax Guide on the GST InvoiceNow Requirement, 3rd ed., 7 Dec 2026, 5.5(a)); every other business joins later.';

  const named1 = await prepare(named(oct31, octOlder));
  t.deepEqual(
    [
      named1.refused.map((r) => [r.document.name, r.code, r.text, r.more]),
      named1.files,
      named1.counts.refusedByCode,
    ],
    [
      [
        [
          oct31,
          'INVOICENOW_DATED_BEFORE_START',
          floorWords(oct31, '2025-10-31'),
          undefined,
        ],
        [
          octOlder,
          'INVOICENOW_DATED_BEFORE_START',
          floorWords(octOlder, '2025-10-15'),
          undefined,
        ],
      ],
      [],
      { INVOICENOW_DATED_BEFORE_START: 2 },
    ],
    'each October document named: refused alone, in the floor’s words, no file'
  );
  t.notOk(
    JSON.stringify(named1).includes('/invoicenow/'),
    'never the words naming the owner’s page, which doesn’t list them'
  );
  await nothingLeft(t, oct31, 'oct31');
  await nothingLeft(t, octOlder, 'octOlder');

  const straddling = await prepare({ from: '2025-10-01', to: '2025-11-30' });
  t.deepEqual(
    [
      straddling.counts.selected,
      straddling.files.map((f) => f.document.name),
      straddling.refused,
      straddling.period,
      straddling.readFrom,
      straddling.readFromText,
    ],
    [
      2,
      [nov1, nov20],
      [],
      { from: '2025-10-01', to: '2025-11-30' },
      '2025-11-01',
      `${WHY} So Pacioli read this period from 2025-11-01, not from 2025-10-01: its documents dated before 2025-11-01 are left out.`,
    ],
    'October to November: 1 and 20 November prepared, October not selected; the manifest says it read from 1 November, and why'
  );
  await nothingLeft(t, oct31, 'oct31 after the period');
  await nothingLeft(t, octOlder, 'octOlder after the period');

  const fromFloor = await prepare({ from: '2025-11-01', to: '2025-11-30' });
  t.deepEqual(
    [
      fromFloor.files.map((f) => [f.document.name, f.unchanged]),
      'readFrom' in fromFloor,
      'readFromText' in fromFloor,
    ],
    [
      [
        [nov1, true],
        [nov20, true],
      ],
      false,
      false,
    ],
    'a period starting on 1 November: as before, the same two files, nothing said of a floor'
  );

  const both = await prepare({
    ...named(oct31, nov1),
    from: '2025-10-01',
    to: '2025-11-30',
  });
  t.deepEqual(
    [
      both.refused.map((r) => [r.document.name, r.code]),
      both.files.map((f) => f.document.name),
      'readFrom' in both,
    ],
    [[[oct31, 'INVOICENOW_DATED_BEFORE_START']], [nov1], false],
    'named with a straddling period: the October one refused, 1 November’s file; the documents named are the selection'
  );

  const october = await failure(
    prepare({ from: '2025-10-01', to: '2025-10-31' })
  );
  t.deepEqual(
    [october?.code, october?.reason, october?.message],
    [
      'BUSINESS_RULE_VIOLATION',
      'INVOICENOW_PERIOD_BEFORE_START',
      `The period 2025-10-01 to 2025-10-31 ends before 1 November 2025, so none of its documents is InvoiceNow data. ${WHY} Nothing was prepared.`,
    ],
    'a period ending 31 October 2025: refused, nothing prepared'
  );
  await nothingLeft(t, oct31, 'oct31 after the refusal');
  t.end();
});

test('4g-2. #120 L23 (the verifier’s S4-1): an October 2025 draft and an October 2025 cancelled sale, each named, are refused on the floor, whatever their state: INVOICENOW_DATED_BEFORE_START, not INVOICENOW_NOT_POSTED or INVOICENOW_CANCELLED; no row, no marker', async (t) => {
  // Mutation caught: the floor checked after the state (a draft gets
  // INVOICENOW_NOT_POSTED's "post it, then prepare", which only leads to
  // a second refusal on the floor; a cancelled one INVOICENOW_CANCELLED).
  const octCancelled = await sale('2025-10-20', 420);
  await approve(ModelNameEnum.SalesInvoice, octCancelled, 'cancel');
  await run('cancel_document', {
    schemaName: ModelNameEnum.SalesInvoice,
    name: octCancelled,
  });
  const draft = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: BUYER,
    date: parseCalendarDate('2025-10-22'),
    items: [{ item: ITEM, quantity: 1, rate: fyo.pesa(10), tax: 'SR' }],
  } as DocValueMap) as Invoice;
  await draft.runFormulas();
  await draft.sync();
  const octDraft = draft.name!;
  const [cancelledRow, draftRow] = (await Promise.all(
    [octCancelled, octDraft].map(
      async (name) =>
        (
          await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
            fields: ['submitted', 'cancelled'],
            filters: { name },
          })
        )[0]
    )
  )) as { submitted: unknown; cancelled: unknown }[];
  t.deepEqual(
    [
      [!!cancelledRow.submitted, !!cancelledRow.cancelled],
      [!!draftRow.submitted, !!draftRow.cancelled],
    ],
    [
      [true, true],
      [false, false],
    ],
    'the October sale is cancelled, the October draft not posted'
  );

  const floorWords = (name: string, date: string) =>
    `${name} is dated ${date}, before InvoiceNow began on 1 November 2025, the earliest date the requirement applies to any business [S15 5.5(a)]. It isn’t InvoiceNow data, so no file is made from it.`;
  const out = await prepare(named(octDraft, octCancelled));
  t.deepEqual(
    [
      out.refused.map((r) => [r.document.name, r.code, r.text, r.more]),
      out.files,
      out.counts.refusedByCode,
    ],
    [
      [
        [
          octDraft,
          'INVOICENOW_DATED_BEFORE_START',
          floorWords(octDraft, '2025-10-22'),
          undefined,
        ],
        [
          octCancelled,
          'INVOICENOW_DATED_BEFORE_START',
          floorWords(octCancelled, '2025-10-20'),
          undefined,
        ],
      ],
      [],
      { INVOICENOW_DATED_BEFORE_START: 2 },
    ],
    'the October draft and the October cancelled sale: each refused on the floor, in its words, never INVOICENOW_NOT_POSTED or INVOICENOW_CANCELLED; no file'
  );
  t.notOk(
    /INVOICENOW_NOT_POSTED|INVOICENOW_CANCELLED|is a draft|is cancelled/.test(
      JSON.stringify(out)
    ),
    'neither the draft’s nor the cancelled document’s refusal, nor their words'
  );
  await nothingLeft(t, octDraft, 'octDraft');
  await nothingLeft(t, octCancelled, 'octCancelled');
  t.end();
});

/* ------------------------------------------------------------------ */
/* 5. Binding refusals                                                 */
/* ------------------------------------------------------------------ */

test('5. no approval, an approval never marked used, and the lead’s (b): any other change refused', async (t) => {
  n.gone = await sale('2026-06-03', 101);
  const [gone] = (await fyo.db.getAllRaw('AgentApproval', {
    fields: ['name'],
    filters: { referenceName: n.gone },
  })) as Row[];
  await fyo.db.delete('AgentApproval', gone.name);
  n.unused = await sale('2026-06-04', 102);
  const [unused] = (await fyo.db.getAllRaw('AgentApproval', {
    fields: ['name'],
    filters: { referenceName: n.unused },
  })) as Row[];
  await fyo.db.update('AgentApproval', {
    name: unused.name,
    consumedAt: null,
    consumedBy: null,
    consumedByKey: null,
  });
  n.changed = await sale('2026-06-05', 103);
  const [line] = (await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['name'],
    filters: { parent: n.changed },
  })) as Row[];
  await fyo.db.update('SalesInvoiceItem', {
    name: line.name,
    rate: '104.00',
    amount: '104.00',
  });
  const m = await prepare(named(n.gone, n.unused, n.changed));
  t.equal(refusalOf(m, n.gone).code, 'INVOICENOW_NOT_APPROVED', 'no approval');
  t.equal(
    refusalOf(m, n.unused).code,
    'INVOICENOW_APPROVAL_NOT_CONSUMED',
    'never marked used'
  );
  t.match(
    refusalOf(m, n.unused).text,
    /same idempotency key/,
    'with the way out'
  );
  t.equal(
    refusalOf(m, n.changed).code,
    'INVOICENOW_APPROVAL_MISMATCH',
    'a posted line changed directly: mismatch'
  );
  for (const name of [n.gone, n.unused, n.changed])
    await nothingLeft(t, name, name);
  t.end();
});

/* ------------------------------------------------------------------ */
/* 6. earlierKey                                                       */
/* ------------------------------------------------------------------ */

test('6. an approval decided under the earlier approver key is prepared, and the row and the manifest record it', async (t) => {
  // Mutation caught: drop the earlierKey record (the row's
  // approvalSignatureCheck fixed to valid, or the manifest's words).
  n.earlier = await sale('2026-06-06', 105);
  const m = await withKey(ROTATED, () => prepare(named(n.earlier)));
  const f = fileOf(m, n.earlier);
  t.equal(f?.approval.signatureCheck, 'earlierKey', 'the manifest says so');
  t.equal(f?.approval.signatureNote, INVOICENOW_EARLIER_KEY_TEXT, 'in words');
  t.match(
    INVOICENOW_EARLIER_KEY_TEXT,
    /earlier approver key.*today’s key can’t check.*posting gate checked it/,
    'the words'
  );
  t.equal(
    (await filesOf(n.earlier))[0].approvalSignatureCheck,
    'earlierKey',
    'the row records it'
  );
  t.notOk(
    fileOf(april, n.mixed).approval.signatureNote,
    'a valid one carries no note'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 7. The lead's test (a)                                              */
/* ------------------------------------------------------------------ */

test('7. the lead’s test (a): posted before in2a, its identity confirmed later by the owner, prepares as confirmed-later', async (t) => {
  n.legacy = await postedBeforeIn2a(110);
  const before = await prepare(named(n.legacy));
  t.deepEqual(
    [
      refusalOf(before, n.legacy)?.code,
      refusalOf(before, n.legacy)?.lacks?.map((l) => l.code),
    ],
    ['INVOICENOW_LACKS', ['PARTY_LEGAL_ID_NOT_CONFIRMED']],
    'before the confirmation: the lack, the owner confirms it'
  );
  const confirmed = await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      headers: { authorization: `Bearer ${TOKEN}` },
      body: {
        invoiceNowLegacyIdentity: {
          party: BUYER,
          legalRegistrationNumber: BUYER_UEN,
          isIndividual: false,
          documents: [{ schemaName: 'SalesInvoice', name: n.legacy }],
        },
        approverId: 'synthetic-owner',
        approverKind: 'human',
        reason: 'Confirmed number on original paper',
      },
    },
    { getFyo: () => fyo }
  );
  t.equal(confirmed.status, 200, 'the owner confirms it');
  const actionId = (confirmed.payload as Row).actionId as string;
  const stored = JSON.parse(
    ((await fyo.db.get('SalesInvoice', n.legacy)) as Row)
      .partyLegalRegistrationSnapshot
  );
  const after = await prepare(named(n.legacy));
  const f = fileOf(after, n.legacy);
  t.equal(f?.approval.identitySource, 'confirmed-later', 'prepared');
  const confirmation = {
    confirmedAt: stored.provenance.confirmedAt,
    confirmedBy: 'synthetic-owner',
    reason: 'Confirmed number on original paper',
    actionId,
  };
  t.deepEqual(
    f?.approval.identityConfirmation,
    confirmation,
    'the manifest names the confirmation'
  );
  const [row] = await filesOf(n.legacy);
  t.equal(row.identitySource, 'confirmed-later', 'the row records it');
  t.deepEqual(
    JSON.parse(row.validation).identityConfirmation,
    confirmation,
    'with the confirmation’s time, preparer, reason and action in validation'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 8. Cancellation                                                     */
/* ------------------------------------------------------------------ */

test('8. cancellation works before preparation, and preparation then refuses; after it, cancel_document gives INVOICENOW_PREPARED', async (t) => {
  n.cancelFirst = await sale('2026-06-08', 120);
  await approve('SalesInvoice', n.cancelFirst, 'cancel');
  await run('cancel_document', {
    schemaName: 'SalesInvoice',
    name: n.cancelFirst,
  });
  t.ok(
    ((await fyo.db.get('SalesInvoice', n.cancelFirst)) as Row).cancelled,
    'before preparation, the cancel works'
  );
  const m = await prepare(named(n.cancelFirst));
  t.equal(
    refusalOf(m, n.cancelFirst).code,
    'INVOICENOW_CANCELLED',
    'a cancel committed first: preparation refuses'
  );
  await nothingLeft(t, n.cancelFirst, 'cancelled first');

  n.preparedFirst = await sale('2026-06-09', 121);
  await prepare(named(n.preparedFirst));
  t.equal((await filesOf(n.preparedFirst)).length, 1, 'prepared');
  const f = await failure(
    (async () => {
      await approve('SalesInvoice', n.preparedFirst, 'cancel');
      await run('cancel_document', {
        schemaName: 'SalesInvoice',
        name: n.preparedFirst,
      });
    })()
  );
  t.ok(f, 'after preparation, the cancel is refused');
  t.ok(
    f?.details?.coreCode === 'INVOICENOW_PREPARED' ||
      /InvoiceNow file has been prepared/.test(f?.message ?? ''),
    `with INVOICENOW_PREPARED (${f?.code}: ${f?.message})`
  );
  t.notOk(
    ((await fyo.db.get('SalesInvoice', n.preparedFirst)) as Row).cancelled,
    'still posted'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 9. Revisions                                                        */
/* ------------------------------------------------------------------ */

test('9. revisions: a unit code, then the Peppol ID: versions 2 and 3 of the same UUID, the reason named; the marker keeps its first value', async (t) => {
  // Mutations caught: version = latest (not latest + 1); revisionReasons
  // always ['document'].
  n.revised = await post(BUYER, '2026-06-10', [
    { rate: 80, tax: 'SR', item: HOURLY, quantity: 2 },
  ]);
  const v1 = fileOf(await prepare(named(n.revised)), n.revised);
  const marker = await markerOf(n.revised);
  await run('set_unit_unece_code', { unit: 'Hour', uneceCode: 'HRS' });
  const v2 = fileOf(
    await prepare({ ...named(n.revised), agentId: 'synthetic-agent-2' }),
    n.revised
  );
  t.deepEqual(
    {
      version: v2.version,
      uuid: v2.uuid,
      revision: v2.revision,
      unchanged: v2.unchanged,
      reasons: v2.revisionReasons,
      supersedes: v2.supersedes,
    },
    {
      version: 2,
      uuid: v1.uuid,
      revision: true,
      unchanged: false,
      reasons: ['unitCode:Hour'],
      supersedes: `INF-${n.revised}-v1`,
    },
    'a changed unit code: version 2, the same UUID, the reason named'
  );
  t.notEqual(v2.sha256, v1.sha256, 'new bytes');
  t.deepEqual(
    await markerOf(n.revised),
    marker,
    'the marker keeps its first time and preparer'
  );
  const rows = await filesOf(n.revised);
  t.deepEqual(
    rows.map((r) => [r.version, r.preparedBy, r.supersedes ?? null]),
    [
      [1, 'synthetic-agent', null],
      [2, 'synthetic-agent-2', `INF-${n.revised}-v1`],
    ],
    'each version keeps its own preparer'
  );
  t.deepEqual(
    JSON.parse(rows[1].revisionReasons),
    ['unitCode:Hour'],
    'the row records the reason'
  );

  await run('set_company_peppol_id', { peppolId: '0195:SGUXN202612345A' });
  const v3 = fileOf(await prepare(named(n.revised)), n.revised);
  await run('set_company_peppol_id', { peppolId: PEPPOL });
  await run('set_unit_unece_code', { unit: 'Hour', uneceCode: 'HUR' });
  t.deepEqual(
    [v3.version, v3.uuid, v3.revisionReasons, v3.supersedes],
    [3, v1.uuid, ['seller.peppolId'], `INF-${n.revised}-v2`],
    'a changed Peppol ID: version 3, the reason named'
  );
  t.end();
});

test('9b. #120 ibt048: a file stored under sg-sales-1, without IBT-048, is revised under today’s mapper (sg-sales-2 on): version 2, the reason mapperVersion', async (t) => {
  const name = await sale('2026-06-11', 90);
  const binding = await invoiceNowBindingOf(fyo, 'SalesInvoice', name);
  if (!binding.ok) throw new Error(binding.text);
  const { file } = await invoiceNowDocumentOf(fyo, 'SalesInvoice', name, {
    strict: true,
  });
  const pinned = await pinnedInputsOf(
    fyo,
    file.lines.map((l) => l.unit)
  );
  // sg-sales-1's bytes for this input: today's without the buyer's
  // PartyTaxScheme, the one change sg-sales-2 makes to a file that isn't
  // SRCA-S (the golden files' diff).
  const today = invoiceNowSalesFile(file, pinned).xml.toString('utf8');
  const ibt048 =
    '\n      <cac:PartyTaxScheme>\n        <cbc:CompanyID>M81234567Y</cbc:CompanyID>\n        <cac:TaxScheme>\n          <cbc:ID>GST</cbc:ID>\n        </cac:TaxScheme>\n      </cac:PartyTaxScheme>\n      <cac:PartyLegalEntity>\n        <cbc:RegistrationName>Synthetic Prepare Buyer';
  t.equal(today.split(ibt048).length, 2, 'today’s bytes have IBT-048 once');
  const before = today.replace(
    ibt048,
    '\n      <cac:PartyLegalEntity>\n        <cbc:RegistrationName>Synthetic Prepare Buyer'
  );
  await insertInvoiceNowFile(fyo, {
    schemaName: 'SalesInvoice',
    document: name,
    documentUuid: file.documentUuid as string,
    fileType: 'Invoice',
    xml: before,
    preparedBy: 'synthetic-agent',
    preparedByKind: 'agent',
    approvalRef: binding.approvalRef,
    approvalKind: binding.approvalKind,
    approvalContentHash: binding.approvalContentHash,
    approvalSignatureCheck: binding.signatureCheck,
    documentContentHash: binding.documentContentHash,
    identitySource: binding.identitySource,
    sellerIdentity: { ...pinned.seller, gstRegistered: true },
    unitCodes: pinned.unitCodes,
    mapperVersion: 'sg-sales-1',
  });
  await markInvoiceNowPrepared(fyo, 'SalesInvoice', name, 'synthetic-agent');
  const v2 = fileOf(await prepare(named(name)), name);
  t.deepEqual(
    [v2?.version, v2?.revision, v2?.revisionReasons, v2?.supersedes],
    [2, true, ['mapperVersion'], `INF-${name}-v1`],
    'version 2, superseding version 1, the reason mapperVersion alone'
  );
  const rows = await filesOf(name);
  t.deepEqual(
    rows.map((r) => [r.version, r.mapperVersion, buyerGstIn(r.xml as string)]),
    [
      [1, 'sg-sales-1', null],
      [2, MAPPER_VERSION, 'M81234567Y'],
    ],
    'version 1 under sg-sales-1 without IBT-048; version 2 under today’s mapper with it'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 10. Idempotency                                                     */
/* ------------------------------------------------------------------ */

test('10. idempotency: the same key and input replay; the same key with other input is a 409', async (t) => {
  n.idem = await sale('2026-06-11', 130);
  const first = await call(
    'prepare_invoicenow_files',
    named(n.idem),
    '3b6-prepare-idem'
  );
  const again = await call(
    'prepare_invoicenow_files',
    named(n.idem),
    '3b6-prepare-idem'
  );
  t.equal(again.idempotency?.replayed, true, 'replayed');
  t.deepEqual(
    again.result,
    JSON.parse(JSON.stringify(first.result)),
    'the original manifest'
  );
  t.equal((await filesOf(n.idem)).length, 1, 'one row');
  const other = await failure(
    call('prepare_invoicenow_files', named(n.idem, n.mixed), '3b6-prepare-idem')
  );
  t.equal(other?.code, 'IDEMPOTENCY_KEY_REUSED', 'other input: refused');
  t.end();
});

/* ------------------------------------------------------------------ */
/* 10b. A resumed attempt (the verifier's S3-2)                       */
/* ------------------------------------------------------------------ */

test('10b. an attempt that failed part-way, resumed under the same key: the same run, the file it stored flagged resumed and counted prepared', async (t) => {
  // Mutations caught: the run not derived from the key (another run on the
  // resumed attempt); resumed files reported as unchanged.
  const key = '3b6-prepare-resume';
  const [one, two] = [
    await sale('2026-06-26', 157),
    await sale('2026-06-27', 158),
  ];
  const failed = await withSeam(
    {
      beforeInsert: ({ name }) => {
        if (name === two) throw new Error('Synthetic stop mid-run');
      },
    },
    () => failure(prepare(named(one, two), key))
  );
  t.ok(failed, 'the first attempt fails on the second document');
  const [kept] = await filesOf(one);
  t.deepEqual(
    [
      (await filesOf(one)).length,
      kept.exportRun,
      kept.idempotencyKey,
      (await filesOf(two)).length,
    ],
    [1, invoiceNowExportRun(key), key, 0],
    'the first document’s file stands, under the run the key gives; the second has none'
  );
  const resumed = await prepare(named(one, two), key);
  t.equal(resumed.exportRun, kept.exportRun, 'the same run');
  t.deepEqual(
    [one, two].map((name) => {
      const f = fileOf(resumed, name);
      return [f.version, f.unchanged, f.resumed ?? false];
    }),
    [
      [1, false, true],
      [1, false, false],
    ],
    'the earlier attempt’s file flagged resumed; the second prepared now'
  );
  t.deepEqual(
    [resumed.counts.prepared, resumed.counts.unchanged, resumed.counts.files],
    [2, 0, 2],
    'both counted as prepared by this call'
  );
  t.deepEqual(
    [(await filesOf(one)).length, (await filesOf(two))[0]?.exportRun],
    [1, kept.exportRun],
    'one row each, under one run'
  );
  const again = await prepare(named(one, two));
  t.ok(
    again.files.every((f) => f.unchanged && !f.resumed),
    'under another key: unchanged, not resumed'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 11. Concurrency                                                     */
/* ------------------------------------------------------------------ */

test('11. concurrency: two calls on one document through Promise.all give one v1, and the other reports unchanged', async (t) => {
  n.race = await sale('2026-06-12', 140);
  const [a, b] = await Promise.all([
    prepare(named(n.race)),
    prepare(named(n.race)),
  ]);
  const files = [fileOf(a, n.race), fileOf(b, n.race)];
  t.deepEqual(
    files.map((f) => [f.version, f.unchanged]).sort(),
    [
      [1, false],
      [1, true],
    ],
    'one prepared v1, the other unchanged'
  );
  t.equal((await filesOf(n.race)).length, 1, 'exactly one row');
  t.end();
});

/* ------------------------------------------------------------------ */
/* 12. The lead's test (c) and follow-up 2, through the seam           */
/* ------------------------------------------------------------------ */

test('12a. a move between build and commit: the identity snapshot, the Peppol ID, a unit code, when the approval was marked used; each refused, nothing left', async (t) => {
  // Mutation caught: skip the re-verify (each would be stored).
  const consumed: Record<string, string> = {};
  for (const [label, move, restore, moved] of [
    [
      'the identity snapshot',
      async (name: string) => {
        const raw = ((await fyo.db.get('SalesInvoice', name)) as Row)
          .partyLegalRegistrationSnapshot as string;
        await fyo.db.update('SalesInvoice', {
          name,
          partyLegalRegistrationSnapshot: ` ${raw}`,
        });
      },
      async (name: string) => {
        const raw = ((await fyo.db.get('SalesInvoice', name)) as Row)
          .partyLegalRegistrationSnapshot as string;
        await fyo.db.update('SalesInvoice', {
          name,
          partyLegalRegistrationSnapshot: raw.trim(),
        });
      },
      ['partyLegalRegistrationSnapshot'],
    ],
    [
      'the Peppol ID',
      () => setSingle('peppolId', '0195:SGUEN202600001Z'),
      () => setSingle('peppolId', PEPPOL),
      ['seller.peppolId'],
    ],
    [
      'a unit code',
      () => fyo.db.update('UOM', { name: 'Unit', uneceCode: 'H87' }),
      () => fyo.db.update('UOM', { name: 'Unit', uneceCode: 'C62' }),
      ['unitCode:Unit'],
    ],
    // The verifier's S3-3. Mutation caught: the re-verify ignoring
    // approval.consumedAt.
    [
      'when the approval was marked used',
      async (name: string) => {
        const a = await approvalOf(name);
        consumed[name] = a.consumedAt as string;
        await fyo.db.update('AgentApproval', {
          name: a.name,
          consumedAt: new Date('2026-06-30T00:00:00.000Z'),
        });
      },
      async (name: string) =>
        fyo.db.update('AgentApproval', {
          name: (await approvalOf(name)).name,
          consumedAt: new Date(consumed[name]),
        }),
      ['approval.consumedAt'],
    ],
  ] as [
    string,
    (name: string) => Promise<unknown>,
    (name: string) => Promise<unknown>,
    string[]
  ][]) {
    const name = await sale('2026-06-15', 150);
    const m = await withSeam(
      {
        afterBuild: async () => {
          await move(name);
        },
      },
      () => prepare(named(name))
    );
    await restore(name);
    const r = refusalOf(m, name);
    t.deepEqual(
      [r?.code, r?.moved],
      ['INVOICENOW_CHANGED_DURING_PREPARATION', moved],
      `${label}: refused, naming what moved`
    );
    t.ok(
      (r?.text ?? '').endsWith(
        ').' +
          ' Nothing was stored and it isn’t marked prepared: prepare it again to build its file from what is stored now.'
      ),
      `${label}: before the first file, its words say nothing was stored and it isn’t marked (${r?.text})`
    );
    await nothingLeft(t, name, label);
    const later = await prepare(named(name));
    t.equal(
      fileOf(later, name)?.version,
      1,
      `${label}: prepared once restored`
    );
  }
  t.end();
});

test('12a-2. the verifier’s S2-1: a refused revision says version 1 stays the latest and the document stays prepared; INVOICENOW_NOT_STORED, first and revision', async (t) => {
  // Mutation caught: the old words back ("Nothing was stored and it isn’t
  // marked prepared") for a document prepared since version 1.
  const REVISION =
    'Nothing new was stored: version 1 stays the latest, and the document stays prepared (it can’t be cancelled).';
  const name = await sale('2026-06-24', 155);
  t.equal(fileOf(await prepare(named(name)), name)?.version, 1, 'version 1');
  const marker = await markerOf(name);
  // New bytes (another Peppol ID), and the snapshot moves meanwhile.
  await setSingle('peppolId', '0195:SGUEN202600001Z');
  const raw = ((await fyo.db.get('SalesInvoice', name)) as Row)
    .partyLegalRegistrationSnapshot as string;
  const m = await withSeam(
    {
      afterBuild: async () => {
        await fyo.db.update('SalesInvoice', {
          name,
          partyLegalRegistrationSnapshot: ` ${raw}`,
        });
      },
    },
    () => prepare(named(name))
  );
  await fyo.db.update('SalesInvoice', {
    name,
    partyLegalRegistrationSnapshot: raw,
  });
  const r = refusalOf(m, name);
  t.equal(r?.code, 'INVOICENOW_CHANGED_DURING_PREPARATION', 'refused');
  t.equal(
    r?.text,
    `SalesInvoice ${name} changed while its file was being prepared (partyLegalRegistrationSnapshot: its customer’s legal identity). ${REVISION} Prepare it again to build its file from what is stored now.`,
    'a revision: the words say version 1 stays and the document stays prepared'
  );
  t.doesNotMatch(
    r?.text ?? '',
    /isn’t marked prepared/,
    'never “isn’t marked”'
  );
  t.deepEqual(
    [(await filesOf(name)).length, await markerOf(name)],
    [1, marker],
    'version 1 alone, the marker as it was'
  );

  // The insert's fallback (the verifier's S4): a refusal the helper gives
  // that prepare doesn't map, for a revision and then a first file.
  const db = fyo.db as unknown as Row;
  const failing = (doc: string) =>
    withSeam(
      {
        beforeInsert: () => {
          const insert = fyo.db.insert.bind(fyo.db);
          db.insert = (schemaName: string, ...rest: unknown[]) => {
            if (schemaName === ModelNameEnum.InvoiceNowFile)
              throw new InvoiceNowFileError(
                'INVOICENOW_FILE_INVALID',
                'Synthetic refusal from the record'
              );
            return (insert as (...a: unknown[]) => unknown)(
              schemaName,
              ...rest
            );
          };
        },
      },
      async () => {
        try {
          return await prepare(named(doc));
        } finally {
          delete db.insert;
        }
      }
    );
  const revised = refusalOf(await failing(name), name);
  t.deepEqual(
    [revised?.code, revised?.text],
    [
      'INVOICENOW_NOT_STORED',
      `SalesInvoice ${name}: Pacioli couldn’t store its file (Synthetic refusal from the record). ${REVISION} Report it as a fault in Pacioli, with the document’s number.`,
    ],
    'NOT_STORED for a revision: version 1 stays, the document stays prepared'
  );
  t.deepEqual(
    [(await filesOf(name)).length, await markerOf(name)],
    [1, marker],
    'still version 1 alone'
  );
  await setSingle('peppolId', PEPPOL);

  const fresh = await sale('2026-06-25', 156);
  const first = refusalOf(await failing(fresh), fresh);
  t.deepEqual(
    [first?.code, first?.text],
    [
      'INVOICENOW_NOT_STORED',
      `SalesInvoice ${fresh}: Pacioli couldn’t store its file (Synthetic refusal from the record). Nothing was stored and it isn’t marked prepared. Report it as a fault in Pacioli, with the document’s number.`,
    ],
    'NOT_STORED before the first file: its words as before'
  );
  await nothingLeft(t, fresh, 'NOT_STORED');
  t.end();
});

test('12b. step 6: the insert throws (another UUID by then; a failure of its own); nothing is left', async (t) => {
  const name = await sale('2026-06-16', 160);
  const uuid = ((await fyo.db.get('SalesInvoice', name)) as Row).documentUuid;
  const m = await withSeam(
    {
      beforeInsert: () =>
        fyo.db.update('SalesInvoice', {
          name,
          documentUuid: '0b6e0000-0000-4000-8000-000000000001',
        }),
    },
    () => prepare(named(name))
  );
  t.equal(
    refusalOf(m, name)?.code,
    'INVOICENOW_CHANGED_DURING_PREPARATION',
    'the insert refused another UUID: a change during preparation'
  );
  t.equal(
    ((await fyo.db.get('SalesInvoice', name)) as Row).documentUuid,
    uuid,
    'rolled back: the UUID as it was'
  );
  await nothingLeft(t, name, 'the insert refused');

  const db = fyo.db as unknown as Row;
  const f = await withSeam(
    {
      beforeInsert: () => {
        const insert = fyo.db.insert.bind(fyo.db);
        db.insert = (schemaName: string, map: DocValueMap) => {
          if (schemaName === ModelNameEnum.InvoiceNowFile)
            throw new Error('Synthetic storage failure');
          return insert(schemaName, map);
        };
      },
    },
    async () => {
      try {
        return await failure(prepare(named(name)));
      } finally {
        delete db.insert;
      }
    }
  );
  t.ok(f, 'an insert failing for its own reason fails the call');
  await nothingLeft(t, name, 'the insert failed');
  t.end();
});

test('12c. step 7: markInvoiceNowPrepared throws; the row is rolled back', async (t) => {
  // Mutations caught: mark before the insert (the marker would be set
  // first, and nothing would throw), or outside the transaction (the row
  // would stay).
  const name = await sale('2026-06-17', 170);
  const raw = ((await fyo.db.get('SalesInvoice', name)) as Row)
    .partyLegalRegistrationSnapshot;
  const m = await withSeam(
    {
      afterInsert: () =>
        fyo.db.update('SalesInvoice', {
          name,
          partyLegalRegistrationSnapshot: JSON.stringify({
            legalRegistrationNumber: null,
            isIndividual: false,
          }),
        }),
    },
    () => prepare(named(name))
  );
  const r = refusalOf(m, name);
  t.equal(r?.code, 'INVOICENOW_MARK_REFUSED', 'refused');
  t.match(r?.text ?? '', /can’t be marked prepared: Confirm the legal/);
  t.equal(
    ((await fyo.db.get('SalesInvoice', name)) as Row)
      .partyLegalRegistrationSnapshot,
    raw,
    'rolled back: the snapshot as it was'
  );
  await nothingLeft(t, name, 'the marker refused');
  t.end();
});

test('12d. follow-up 2: another preparation’s version, before the transaction or inside it, a UNIQUE failure and a name taken are refused, never a raw SQLite error', async (t) => {
  // Before the transaction: another preparation stores v1 and its marker.
  const first = await sale('2026-06-18', 180);
  const m = await withSeam(
    {
      afterBuild: async () => {
        const { file } = await invoiceNowDocumentOf(
          fyo,
          'SalesInvoice',
          first,
          { strict: true }
        );
        const pinned = await pinnedInputsOf(
          fyo,
          file.lines.map((l) => l.unit)
        );
        const ours = invoiceNowSalesFile(file, pinned);
        const [row] = await filesOf(n.mixed);
        await withDbTransaction(fyo, async () => {
          await insertInvoiceNowFile(fyo, {
            schemaName: 'SalesInvoice',
            document: first,
            documentUuid: file.documentUuid as string,
            fileType: 'Invoice',
            xml: Buffer.concat([ours.xml, Buffer.from('<!-- other -->\n')]),
            preparedBy: 'synthetic-other',
            preparedByKind: 'agent',
            approvalRef: row.approvalRef,
            approvalKind: 'approval',
            approvalContentHash: row.approvalContentHash,
            approvalSignatureCheck: 'valid',
            documentContentHash: row.documentContentHash,
            identitySource: 'signed',
            sellerIdentity: { ...pinned.seller, gstRegistered: true },
            unitCodes: pinned.unitCodes,
            mapperVersion: MAPPER_VERSION,
          });
          await markInvoiceNowPrepared(
            fyo,
            'SalesInvoice',
            first,
            'synthetic-other'
          );
        });
      },
    },
    () => prepare(named(first))
  );
  t.deepEqual(
    [refusalOf(m, first)?.code, refusalOf(m, first)?.moved],
    ['INVOICENOW_CHANGED_DURING_PREPARATION', ['latestVersion']],
    'a version stored between build and commit: refused'
  );
  t.match(
    refusalOf(m, first)?.text ?? '',
    /another preparation stored a version of its file first\)\. Nothing new was stored: version 1 stays the latest, and the document stays prepared \(it can’t be cancelled\)\. Prepare it again/,
    'in words: the other preparation’s version 1 stays, and the document is prepared now'
  );
  t.deepEqual(
    [
      (await filesOf(first)).map((r) => r.preparedBy),
      (await markerOf(first))[1],
    ],
    [['synthetic-other'], 'synthetic-other'],
    'only the other preparation’s row and marker'
  );
  const v2 = fileOf(await prepare(named(first)), first);
  t.deepEqual(
    [v2?.version, v2?.revisionReasons],
    [2, ['document']],
    'prepared again: version 2, its reason `document` (no pinned input moved)'
  );

  // Inside the transaction: a version taken just before the insert.
  const second = await sale('2026-06-19', 190);
  const taken = await withSeam(
    {
      beforeInsert: async () => {
        const [row] = await filesOf(n.mixed);
        const { file } = await invoiceNowDocumentOf(
          fyo,
          'SalesInvoice',
          second,
          { strict: true }
        );
        await insertInvoiceNowFile(fyo, {
          ...JSON.parse(JSON.stringify(row)),
          schemaName: 'SalesInvoice',
          document: second,
          documentUuid: file.documentUuid as string,
          xml: '<synthetic/>',
          sha256: undefined,
          version: 1,
          revisionReasons: null,
          sellerIdentity: JSON.parse(row.sellerIdentity),
          unitCodes: JSON.parse(row.unitCodes),
          validation: null,
          preparedAt: undefined,
          covers: null,
        });
      },
    },
    () => prepare(named(second))
  );
  t.equal(
    refusalOf(taken, second)?.code,
    'INVOICENOW_CHANGED_DURING_PREPARATION',
    'a version taken inside the transaction: refused'
  );
  await nothingLeft(t, second, 'a version taken: both rolled back');

  // A UNIQUE failure at the table (the same row inserted twice).
  // Mutation caught: drop the UNIQUE mapping (a raw database error).
  const third = await sale('2026-06-20', 200);
  const db = fyo.db as unknown as Row;
  const unique = await withSeam(
    {
      beforeInsert: () => {
        const insert = fyo.db.insert.bind(fyo.db);
        db.insert = async (schemaName: string, map: DocValueMap) => {
          if (schemaName === ModelNameEnum.InvoiceNowFile)
            await insert(schemaName, map);
          return insert(schemaName, map);
        };
      },
    },
    async () => {
      try {
        return await prepare(named(third));
      } finally {
        delete db.insert;
      }
    }
  );
  t.deepEqual(
    [refusalOf(unique, third)?.code, refusalOf(unique, third)?.moved],
    ['INVOICENOW_CHANGED_DURING_PREPARATION', ['latestVersion']],
    'a UNIQUE failure: refused as another preparation’s version'
  );
  t.doesNotMatch(
    refusalOf(unique, third)?.text ?? '',
    /SQLITE|constraint|INSERT/i,
    'no raw database text'
  );
  await nothingLeft(t, third, 'a UNIQUE failure');

  // The name taken by another document's file (same number, purchases).
  const fourth = await sale('2026-06-21', 210);
  const knex = await knexOf();
  const template = (
    (await knex(ModelNameEnum.InvoiceNowFile)
      .where({ name: `INF-${n.mixed}-v1` })
      .select()) as Row[]
  )[0];
  const nameTaken = await withSeam(
    {
      beforeInsert: () =>
        knex(ModelNameEnum.InvoiceNowFile).insert({
          ...template,
          name: `INF-${fourth}-v1`,
          documentSchema: 'PurchaseInvoice',
          document: fourth,
        }),
    },
    () => prepare(named(fourth))
  );
  t.equal(
    refusalOf(nameTaken, fourth)?.code,
    'INVOICENOW_FILE_NAME_TAKEN',
    'the name taken: its own refusal'
  );
  t.match(
    refusalOf(nameTaken, fourth)?.text ?? '',
    /already another document’s/,
    'in words'
  );
  t.equal(
    (
      (await knex(ModelNameEnum.InvoiceNowFile)
        .where({ name: `INF-${fourth}-v1` })
        .select('name')) as Row[]
    ).length,
    0,
    'rolled back'
  );
  await nothingLeft(t, fourth, 'the name taken');
  t.end();
});

/* ------------------------------------------------------------------ */
/* 13. The bytes' own check                                            */
/* ------------------------------------------------------------------ */

test('13. the bytes’ own check refuses a TaxSubtotal that isn’t the F5 part, and a UUID that isn’t the document’s', async (t) => {
  const { file } = await invoiceNowDocumentOf(fyo, 'SalesInvoice', n.mixed, {
    strict: true,
  });
  const mapped = invoiceNowSalesFile(
    file,
    await pinnedInputsOf(
      fyo,
      file.lines.map((l) => l.unit)
    )
  );
  const ok = invoiceNowSelfCheck(file, mapped);
  t.equal(ok.ok, true, 'the real bytes pass');
  const text = mapped.xml.toString('utf8');
  const off = text.replace(
    /(<cbc:TaxableAmount currencyID="SGD">)([^<]*)/u,
    (_, open: string, v: string) => `${open}${(Number(v) + 1).toFixed(2)}`
  );
  const tie = invoiceNowSelfCheck(file, {
    ...mapped,
    xml: Buffer.from(off, 'utf8'),
  });
  t.equal(!tie.ok && tie.code, 'INVOICENOW_F5_MISMATCH', 'a subtotal off');
  t.match((!tie.ok && tie.text) || '', /doesn’t tally with the GST F5/);
  const uuid = invoiceNowSelfCheck(file, {
    ...mapped,
    xml: Buffer.from(
      text.replace(file.documentUuid as string, '00000000-0000-4000-8000-0000'),
      'utf8'
    ),
  });
  t.equal(!uuid.ok && uuid.code, 'INVOICENOW_UNMAPPABLE', 'another UUID');
  t.end();
});

/* ------------------------------------------------------------------ */
/* 14. get_invoicenow_file                                             */
/* ------------------------------------------------------------------ */

test('14. get_invoicenow_file: the stored text is the file’s bytes, their SHA-256 the row’s; an unknown name is not found', async (t) => {
  // Mutation caught: the read rebuilding or re-encoding the text (another
  // hash), or answering another row.
  for (const name of [n.mixed, n.note]) {
    const f = fileOf(april, name);
    const got = (await call('get_invoicenow_file', { name: f.file }))
      .result as Row;
    const bytes = Buffer.from(got.xml as string, 'utf8');
    const [row] = await filesOf(name);
    t.deepEqual(
      {
        name: got.name,
        schemaName: got.schemaName,
        document: got.document,
        documentUuid: got.documentUuid,
        version: got.version,
        fileType: got.fileType,
        sha256: got.sha256,
        size: got.size,
        supersedes: got.supersedes,
        fileName: got.fileName,
      },
      {
        name: f.file,
        schemaName: 'SalesInvoice',
        document: name,
        documentUuid: f.uuid,
        version: 1,
        fileType: name === n.note ? 'CreditNote' : 'Invoice',
        sha256: f.sha256,
        size: f.size,
        supersedes: null,
        fileName: f.fileName,
      },
      `${name}: the record, as the manifest named it`
    );
    t.equal(
      createHash('sha256').update(bytes).digest('hex'),
      got.sha256,
      `${name}: the bytes’ SHA-256 is sha256`
    );
    t.equal(bytes.length, got.size, `${name}: and their size`);
    t.ok(
      bytes.equals(Buffer.from(row.xml as string, 'utf8')),
      `${name}: byte for byte the stored row`
    );
    t.ok(
      !Number.isNaN(Date.parse(got.preparedAt as string)),
      `${name}: preparedAt is a time`
    );
  }
  const v2 = (
    await call('get_invoicenow_file', { name: `INF-${n.revised}-v2` })
  ).result as Row;
  t.deepEqual(
    [v2.version, v2.supersedes],
    [2, `INF-${n.revised}-v1`],
    'a revision names the version it supersedes'
  );
  const unknown = await failure(
    call('get_invoicenow_file', { name: 'INF-SINV-9999-v1' })
  );
  t.deepEqual(
    [unknown?.code, unknown?.reason],
    ['NOT_FOUND', 'INVOICENOW_FILE_NOT_FOUND'],
    'an unknown name: not found'
  );
  t.match(
    unknown?.message ?? '',
    /no stored InvoiceNow file named INF-SINV-9999-v1/
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 15. Marker ⇔ row                                                    */
/* ------------------------------------------------------------------ */

test('15. the lead’s test (c): every sales document is marked exactly when it has at least one row', async (t) => {
  const docs = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'invoiceNowPreparedAt', 'invoiceNowPreparedBy'],
  })) as Row[];
  const off: string[] = [];
  let marked = 0;
  for (const d of docs) {
    const rows = (await filesOf(d.name)).length;
    const isMarked = !!(d.invoiceNowPreparedAt || d.invoiceNowPreparedBy);
    if (isMarked) marked++;
    if (isMarked !== rows > 0) off.push(`${d.name}: ${rows} rows`);
    const latest = await latestInvoiceNowFile(fyo, 'SalesInvoice', d.name);
    if (latest && latest.version !== rows) off.push(`${d.name}: versions`);
  }
  t.deepEqual(off, [], `marked ⇔ a row, on all ${docs.length} documents`);
  t.ok(marked > 10 && marked < docs.length, `${marked} marked, the rest not`);
  t.end();
});

test('#120 reversed originals: an SRCA-S sale and its credit note, both without the customer’s GST number, reversed in full: readiness says so, and both stay refused in the same words; the new invoice gets its file', async (t) => {
  // Mutations caught: prepare skipping or accepting a reversed original or
  // its note; readiness's credits or link changing the refusal.
  const REVERSED = 'Synthetic Reversed Trade Buyer Pte. Ltd.';
  await run('create_party', { name: REVERSED, role: 'Customer' });
  await run('set_party_legal_identity', {
    party: REVERSED,
    legalRegistrationNumber: '202655555X',
    isIndividual: false,
  });
  await run('set_party_contact', {
    party: REVERSED,
    address: {
      addressLine1: '7 Sample Lane',
      city: 'Singapore',
      postalCode: '000007',
      country: 'Singapore',
    },
  });
  const original = await asBeforeGstn(() =>
    post(REVERSED, '2026-09-14', [{ rate: 6000, tax: 'SRCA-S', quantity: 2 }])
  );
  const before = refusalOf(await prepare(named(original)), original);
  const note = await postNote(original, '2026-09-15', 'Wrong customer number');
  await run('set_party_gst_registration_number', {
    party: REVERSED,
    gstRegistrationNumber: 'M65555555X',
  });
  const corrected = await post(REVERSED, '2026-09-16', [
    { rate: 6000, tax: 'SRCA-S', quantity: 2 },
  ]);

  const r = (
    await invokeAgentTool(fyo, 'check_invoicenow_readiness', {
      from: '2026-09-14',
      to: '2026-09-16',
    })
  ).result as Row;
  const doc = (name: string) =>
    (r.documents as Row[]).find((d) => d.name === name);
  t.deepEqual(
    [
      (doc(original)?.credits as Row)?.full,
      (doc(original)?.credits as Row)?.left,
      doc(note)?.reverses,
      r.counts.reversed,
      doc(corrected),
    ],
    [true, '0.00', original, 2, undefined],
    'readiness: the sale reversed in full, its note leaving with it, both counted reversed; the new invoice lacks nothing'
  );

  const m = await prepare(named(original, note, corrected));
  const after = refusalOf(m, original);
  const noteRefused = refusalOf(m, note);
  t.deepEqual(
    [
      before?.code,
      after?.code,
      after?.text,
      after?.more ?? [],
      noteRefused?.code,
      noteRefused?.text,
      fileOf(m, original),
      fileOf(m, note),
    ],
    [
      'INVOICENOW_CUSTOMER_ACCOUNTING',
      'INVOICENOW_CUSTOMER_ACCOUNTING',
      before?.text,
      [],
      'INVOICENOW_CUSTOMER_ACCOUNTING',
      invoiceNowCustomerAccountingText(note, null),
      undefined,
      undefined,
    ],
    'reversed in full, the sale is still refused, byte for byte in the words it had before its note; its note is refused in the same rule’s words; neither has a file'
  );
  t.equal(
    after?.text,
    invoiceNowCustomerAccountingText(original, null),
    'the sale’s words are the rule’s own, unchanged'
  );
  await nothingLeft(t, original, 'the reversed sale');
  await nothingLeft(t, note, 'its credit note');
  const filed = fileOf(m, corrected);
  t.deepEqual(
    [filed?.version, filed?.checks.f5Tie, refusalOf(m, corrected)],
    [1, 'passed', undefined],
    'the new invoice, which signs the customer’s number: its file, version 1, tied to the F5'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Issue 120 (Q4 sweep): a sale whose discount never posted            */
/* ------------------------------------------------------------------ */

/**
 * 2 × 100.00 on SR and 2 × 100.00 on ZR, each 10% off, drafted while
 * discounting is on, then approved and posted after it is switched off:
 * posted at full price, 418.00, its lines still carrying the discount.
 */
async function draftedOnPostedOff(
  date: string,
  afterTax: boolean
): Promise<string> {
  await run('update_accounting_settings', { enableDiscounting: true });
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: BUYER,
    date: parseCalendarDate(date),
    items: ['SR', 'ZR'].map((tax) => ({
      item: ITEM,
      quantity: 2,
      rate: fyo.pesa(100),
      tax,
      itemDiscountPercent: 10,
    })),
  } as DocValueMap) as Invoice;
  await doc.set('discountAfterTax', afterTax);
  await doc.runFormulas();
  await doc.sync();
  await run('update_accounting_settings', { enableDiscounting: false });
  await approve(ModelNameEnum.SalesInvoice, doc.name!);
  await run('submit_document', {
    schemaName: ModelNameEnum.SalesInvoice,
    name: doc.name!,
  });
  return doc.name!;
}

/**
 * A stored file's amounts: each line's LineExtensionAmount, each
 * TaxSubtotal as [code, taxable, tax], and the PayableAmount.
 */
function amountsOf(xml: string) {
  return {
    lines: [
      ...xml.matchAll(
        /<cac:InvoiceLine>[\s\S]*?<cbc:LineExtensionAmount currencyID="SGD">([^<]*)</gu
      ),
    ].map((x) => x[1]),
    subtotals: [
      ...xml.matchAll(
        /<cac:TaxSubtotal>\s*<cbc:TaxableAmount currencyID="SGD">([^<]*)<\/cbc:TaxableAmount>\s*<cbc:TaxAmount currencyID="SGD">([^<]*)<\/cbc:TaxAmount>\s*<cac:TaxCategory>\s*<cbc:ID>([^<]*)<\/cbc:ID>/gu
      ),
    ].map((x) => [x[3], x[1], x[2]]),
    payable: /<cbc:PayableAmount currencyID="SGD">([^<]*)</u.exec(xml)?.[1],
  };
}

/** What the file of such a sale holds: what it posted. */
const POSTED_AMOUNTS = {
  lines: ['200.00', '200.00'],
  subtotals: [
    ['SR', '200.00', '18.00'],
    ['ZR', '200.00', '0.00'],
  ],
  payable: '418.00',
};

test('P1 (issue 120, Q4 sweep): a sale drafted with a 10% line discount while discounting is on, posted after it is switched off, gets a file at what it posted: lines 200.00, SR 200.00 with 18.00, ZR 200.00, payable 418.00; prepared again with discounting switched on, it is unchanged', async (t) => {
  // Mutations caught: a posted invoice read with discounting always on
  // (lines 180.00, SR taxable 180.00 with 18.00 of tax, payable 378.00); a
  // posted invoice that isn't a till sale read by today's setting, as the
  // receipt reads it (a version 2 at 180.00, switched on).
  try {
    const name = await draftedOnPostedOff('2026-07-20', false);
    const m = await prepare(named(name));
    const f = fileOf(m, name);
    t.deepEqual(
      [m.refused, f?.version, f?.checks.f5Tie],
      [[], 1, 'passed'],
      'prepared: version 1, its F5 tie passed'
    );
    t.deepEqual(
      amountsOf((await filesOf(name))[0].xml as string),
      POSTED_AMOUNTS,
      'the file: lines 200.00, SR 200.00 with 18.00, ZR 200.00, payable 418.00'
    );
    await run('update_accounting_settings', { enableDiscounting: true });
    const again = await prepare(named(name));
    const g = fileOf(again, name);
    t.deepEqual(
      [again.refused, g?.version, g?.unchanged, (await filesOf(name)).length],
      [[], 1, true, 1],
      'prepared again with discounting switched on: the same bytes, still version 1'
    );
  } finally {
    await run('update_accounting_settings', { enableDiscounting: true });
  }
  t.end();
});

test('P2 (issue 120, Q4 sweep): the same sale with its discounts after tax is prepared, not refused as INVOICENOW_OLD_DISCOUNT, at what it posted', async (t) => {
  // Mutation caught: a posted invoice read with discounting always on
  // (its 41.80 discount after tax refused as INVOICENOW_OLD_DISCOUNT).
  try {
    const name = await draftedOnPostedOff('2026-07-21', true);
    const m = await prepare(named(name));
    const f = fileOf(m, name);
    t.deepEqual(
      [m.refused.map((r) => r.code), f?.version, f?.checks.f5Tie],
      [[], 1, 'passed'],
      'prepared, none refused: version 1, its F5 tie passed'
    );
    t.deepEqual(
      amountsOf((await filesOf(name))[0].xml as string),
      POSTED_AMOUNTS,
      'the file: lines 200.00, SR 200.00 with 18.00, ZR 200.00, payable 418.00'
    );
  } finally {
    await run('update_accounting_settings', { enableDiscounting: true });
  }
  t.end();
});

test('#181: a posted sale whose 0.05 discount does not move rounded GST prepares an InvoiceNow file', async (t) => {
  const name = await post(BUYER, '2026-07-25', [{ rate: 200, tax: 'SR' }], {
    setDiscountAmount: true,
    discountAmount: fyo.pesa(0.05),
    discountAfterTax: false,
  });
  const manifest = await prepare(named(name));
  const file = fileOf(manifest, name);
  t.deepEqual(
    manifest.refused.map((r) => r.code),
    [],
    'no old-discount refusal'
  );
  t.equal(file?.checks.f5Tie, 'passed', 'file ties to the F5');
  t.end();
});

test('close the Singapore company', async (t) => {
  await fyo.close();
  t.end();
});

/* ------------------------------------------------------------------ */
/* 16. Outside Singapore                                               */
/* ------------------------------------------------------------------ */

test('16. outside Singapore, both tools refuse', async (t) => {
  const us: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'United States',
      currency: 'USD',
      companyName: 'Synthetic Prepare US Inc',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
    us
  );
  const f = await failure(
    invokeAgentTool(us, 'prepare_invoicenow_files', {
      from: '2026-04-01',
      to: '2026-04-30',
      agentId: 'synthetic-agent',
      reason: 'Synthetic InvoiceNow prepare test',
      idempotencyKey: '3b6-prepare-us-1',
    })
  );
  t.deepEqual(
    [f?.code, f?.reason],
    ['BUSINESS_RULE_VIOLATION', 'INVOICENOW_NOT_SINGAPORE'],
    'refused'
  );
  t.match(
    f?.message ?? '',
    /isn't set up as a Singapore company \(its country is United States\).*Nothing was prepared/,
    'in words'
  );
  const read = await failure(
    invokeAgentTool(us, 'get_invoicenow_file', { name: 'INF-SINV-1001-v1' })
  );
  t.deepEqual(
    [read?.code, read?.reason],
    ['BUSINESS_RULE_VIOLATION', 'INVOICENOW_NOT_SINGAPORE'],
    'get_invoicenow_file refuses too'
  );
  t.match(read?.message ?? '', /It has no InvoiceNow files/, 'in words');
  await us.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

test('#120 L30 (the verifier’s S2-1): a correction files the new invoice, never the original; no description or doc says the original is refused only until it is corrected', (t) => {
  // Nothing checks whether a document was credited: after the correction
  // the original is still refused and flagged, and only the new invoice
  // gets a file. Mutation caught: "until it is corrected" in a description.
  const read = (rel: string) =>
    fs.readFileSync(path.join(__dirname, rel), 'utf8');
  const texts: [string, string][] = [
    ['prepare_invoicenow_files', prepareInvoiceNowFilesTool.description],
    ['check_invoicenow_readiness', checkInvoiceNowReadinessTool.description],
    ['agent-tools/README.md', read('../README.md')],
    ['docs/invoicenow-files.md', read('../../docs/invoicenow-files.md')],
    [
      'docs/invoicenow-stored-data.md',
      read('../../docs/invoicenow-stored-data.md'),
    ],
    ['docs/statutory-forms.md', read('../../docs/statutory-forms.md')],
  ];
  t.deepEqual(
    texts
      .filter(([, x]) =>
        /until (it is|it’s|it's) corrected|once (it is |it’s |it's )?corrected/i.test(
          x
        )
      )
      .map(([at]) => at),
    [],
    'no description or doc says the original is refused only until it is corrected'
  );
  const WAY =
    'a credit note and a new invoice, which signs the number when it is posted: the new invoice gets the file, and the original stays refused';
  t.deepEqual(
    [
      prepareInvoiceNowFilesTool.description,
      checkInvoiceNowReadinessTool.description,
    ].map((d) => [
      d.includes(WAY),
      d.includes('for a credit note, ask the accountant how'),
    ]),
    [
      [true, true],
      [true, true],
    ],
    'both descriptions: the way out, the new invoice filed and the original still refused, the accountant for a credit note'
  );
  t.end();
});

test('#120: the InvoiceNow tools’ descriptions and fixed words name no internal slice or question code', (t) => {
  const words: [string, string][] = [
    ['prepare_invoicenow_files', prepareInvoiceNowFilesTool.description],
    ['get_invoicenow_file', getInvoiceNowFileTool.description],
    ['check_invoicenow_readiness', checkInvoiceNowReadinessTool.description],
    ['the till sale’s why', INVOICENOW_CUSTOMER_EXCEPTION_WHY],
    // #120 L30 (B2 step 3): the refusal's way out for a number nothing reaches.
    [
      'INVOICENOW_CUSTOMER_ACCOUNTING, nothing reaching it',
      invoiceNowCustomerAccountingText('SINV-X', null),
    ],
    ...INVOICENOW_NOT_YET.map((x): [string, string] => [x.code, x.text]),
    ...Object.entries(INVOICENOW_ROUTE_REASONS),
  ];
  t.deepEqual(
    words.filter(([, text]) => INTERNAL_NAME.test(text)).map(([at]) => at),
    [],
    'none names one'
  );
  t.end();
});
