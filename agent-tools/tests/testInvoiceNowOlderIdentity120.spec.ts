/**
 * #120, task inf0 piece 2 (lic): GET /api/view/invoicenow-older-identity,
 * one party's older documents whose UEN the owner confirms
 * (agent-tools/invoiceNowOlderIdentity.ts), on a synthetic Singapore
 * company.
 *
 * 1. The list is exactly the documents the readiness check flags
 *    PARTY_LEGAL_ID_NOT_CONFIRMED for this party, both sides, oldest first,
 *    a credit note marked: not a document with a stored identity, an
 *    out-of-scope one, a cancelled one, a draft, another party's, or one
 *    dated before 1 November 2025.
 * 2. The owner's confirmation (the unchanged settings route) of the listed
 *    documents empties it.
 * 3. At most `limit`; documentsToList counts them all.
 * 4. Refused: an unknown party, a company with no GST number, outside
 *    Singapore, an unknown token.
 *
 * All names, numbers and identifiers are made up.
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { olderIdentityOf } from '../invoiceNowOlderIdentity';
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo();
const TOKEN = 'synthetic-lic-owner-token-0123456789';
const GST_NO = 'M91234567X';
const PEPPOL_ID = '0195:SGUEN202612345K';
const ITEM = 'Sample Lic Service (synthetic)';
const BOTH = 'Sample Lic Partner Pte. Ltd.';
const OTHER = 'Sample Lic Other Pte. Ltd.';
const OUT = 'Sample Lic Out (synthetic)';
const who = { agentId: 'synthetic-agent', reason: 'Synthetic lic test' };
let seq = 0;
const n: Record<string, string> = {};

async function write(tool: string, input: Record<string, unknown>) {
  return (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `lic-${tool}-${++seq}`,
      ...who,
      ...input,
    })
  ).result as Any;
}

type Line = [number, string];

async function invoice(
  kind: 'sales' | 'purchase',
  party: string,
  date: string,
  lines: Line[],
  state: 'posted' | 'draft' = 'posted'
): Promise<Invoice> {
  const doc = fyo.doc.getNewDoc(
    kind === 'sales'
      ? ModelNameEnum.SalesInvoice
      : ModelNameEnum.PurchaseInvoice,
    {
      party,
      account: kind === 'sales' ? 'Debtors' : 'Creditors',
      date: parseCalendarDate(date),
      items: lines.map(([rate, tax]) => ({
        item: ITEM,
        rate: fyo.pesa(rate),
        quantity: 1,
        ...(tax ? { tax } : {}),
      })),
    } as DocValueMap
  ) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  if (state === 'posted') await doc.submit();
  return doc;
}

/** Posted before Pacioli kept the identity: the snapshot cleared. */
async function older(schemaName: string, name: string) {
  await fyo.db.update(schemaName, {
    name,
    partyLegalRegistrationSnapshot: null,
  });
}

const view = async (party: string, token = TOKEN) =>
  handleViewRequest(
    {
      method: 'GET',
      route: 'invoicenow-older-identity',
      headers: { authorization: `Bearer ${token}` },
      query: { party },
    },
    { getFyo: () => fyo }
  );

const names = (v: Any) => (v.documents as Any[]).map((d) => d.name);

test('setup: a Singapore company, two parties on both sides, older and newer documents', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: 'Sample Lic Trading Pte. Ltd.',
    bankName: 'Sample Bank',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  await setupInstance(':memory:', options, fyo);
  try {
    await olderIdentityOf(fyo, BOTH);
    t.fail('answered without a GST number');
  } catch (err) {
    t.equal(
      (err as AgentToolError).details?.reason,
      'INVOICENOW_NO_GST_NUMBER',
      'refused without a GST number'
    );
  }
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ gstRegistrationNumber: GST_NO } as DocValueMap);
  await write('set_company_peppol_id', { peppolId: PEPPOL_ID });
  for (const name of [BOTH, OTHER, OUT])
    await write('create_party', { name, role: 'Both', taxId: 'M81234567Y' });
  for (const name of [BOTH, OTHER, OUT])
    await write('set_party_legal_identity', {
      party: name,
      legalRegistrationNumber: '202698765B',
      isIndividual: false,
    });
  await write('create_item', {
    name: ITEM,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: null,
  });

  // Listed: older sales and a purchase of BOTH, and a credit note.
  n.S1 = (await invoice('sales', BOTH, '2026-04-06', [[1500, 'SR']])).name!;
  n.P1 = (await invoice('purchase', BOTH, '2026-04-06', [[600, 'TX']])).name!;
  n.S2 = (await invoice('sales', BOTH, '2026-02-03', [[200, 'ZR']])).name!;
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
  n.C1 = note.name!;
  // Not listed: posted with its identity (newer); out of scope (OS only);
  // cancelled; a draft; another party's; before 1 November 2025.
  n.withIdentity = (
    await invoice('sales', BOTH, '2026-04-07', [[100, 'SR']])
  ).name!;
  n.outOfScope = (
    await invoice('sales', BOTH, '2026-04-08', [[70, 'OS']])
  ).name!;
  const cancelled = await invoice('sales', BOTH, '2026-04-09', [[400, 'SR']]);
  await cancelled.cancel();
  n.cancelled = cancelled.name!;
  n.draft = (
    await invoice('sales', BOTH, '2026-04-10', [[777, 'SR']], 'draft')
  ).name!;
  n.other = (await invoice('sales', OTHER, '2026-04-06', [[300, 'SR']])).name!;
  n.early = (await invoice('sales', BOTH, '2026-01-20', [[900, 'SR']])).name!;
  // Synthetic: dated before 1 November 2025 (the F5 page's floor).
  await fyo.db.update('SalesInvoice', {
    name: n.early,
    date: parseCalendarDate('2025-10-20'),
  });

  for (const [schema, name] of [
    ['SalesInvoice', n.S1],
    ['PurchaseInvoice', n.P1],
    ['SalesInvoice', n.S2],
    ['SalesInvoice', n.C1],
    ['SalesInvoice', n.outOfScope],
    ['SalesInvoice', n.cancelled],
    ['SalesInvoice', n.other],
    ['SalesInvoice', n.early],
  ])
    await older(schema, name);
  t.end();
});

test('the list is the readiness check’s PARTY_LEGAL_ID_NOT_CONFIRMED documents of this party', async (t) => {
  const r = await view(BOTH);
  t.equal(r.status, 200, JSON.stringify(r.payload).slice(0, 300));
  const v = (r.payload as Any).olderIdentity;
  t.deepEqual(
    names(v),
    [n.S2, n.S1, n.P1, n.C1],
    'oldest first, sales before purchases on a day'
  );
  t.deepEqual(v.party, {
    id: BOTH,
    name: BOTH,
    sides: ['sales', 'purchase'],
  });
  t.equal(v.documentsToList, 4);
  t.deepEqual(
    v.documents.map((d: Any) => [d.schemaName, d.side, d.isReturn]),
    [
      ['SalesInvoice', 'sales', false],
      ['SalesInvoice', 'sales', false],
      ['PurchaseInvoice', 'purchase', false],
      ['SalesInvoice', 'sales', true],
    ],
    'sides and the credit note marked'
  );
  t.ok(
    v.documents.every(
      (d: Any) =>
        /^\d{4}-\d{2}-\d{2}$/.test(d.date) &&
        Number.isFinite(Number(d.total)) &&
        typeof d.currency === 'string'
    ),
    'each has a date, a total and its currency'
  );
  t.deepEqual(
    v.partyNow,
    { legalRegistrationNumber: '202698765B', isIndividual: false },
    'the party now, for reference'
  );
  t.equal(
    v.gstNumber,
    'M81234567Y',
    'gstn: the party’s GST number now, sales listed'
  );

  // The readiness tool's own rows for this party and code, over the same
  // span, are the same documents.
  const ready = (
    await invokeAgentTool(fyo, 'check_invoicenow_readiness', {
      from: '2025-11-01',
      to: '2026-12-31',
      limit: 500,
    })
  ).result as Any;
  const flagged = (ready.documents as Any[])
    .filter(
      (d) =>
        d.party === BOTH &&
        (d.lacks as Any[]).some(
          (l) => l.code === 'PARTY_LEGAL_ID_NOT_CONFIRMED'
        )
    )
    .map((d) => d.name)
    .sort();
  t.deepEqual(
    [...names(v)].sort(),
    flagged,
    'the same documents as the readiness check'
  );
  t.end();
});

test('at most limit; documentsToList counts them all', async (t) => {
  const v = await olderIdentityOf(fyo, BOTH, 2);
  t.deepEqual(names(v), [n.S2, n.S1]);
  t.equal(v.documentsToList, 4);
  t.end();
});

test('refused: unknown party, viewer; another party sees only its own', async (t) => {
  const missing = await view('Sample Nobody (synthetic)');
  t.equal(missing.status, 404, 'an unknown party is not found');
  t.equal((missing.payload as Any).code, 'NOT_FOUND');
  const anon = await view(BOTH, 'not-a-token');
  t.ok(
    anon.status === 401 || anon.status === 403,
    'an unknown token is refused'
  );
  const other = (await view(OTHER)).payload as Any;
  t.deepEqual(names(other.olderIdentity), [n.other]);
  t.deepEqual(other.olderIdentity.party.sides, ['sales']);
  t.end();
});

test('the owner’s confirmation of the listed documents empties the list', async (t) => {
  const v = (await view(BOTH)).payload as Any;
  const r = await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      headers: { authorization: `Bearer ${TOKEN}` },
      body: {
        invoiceNowLegacyIdentity: {
          party: BOTH,
          legalRegistrationNumber: '202698765B',
          isIndividual: false,
          documents: v.olderIdentity.documents.map((d: Any) => ({
            schemaName: d.schemaName,
            name: d.name,
          })),
        },
        approverId: 'synthetic-owner',
        approverKind: 'human',
        reason: 'Checked the original invoices',
      },
    },
    { getFyo: () => fyo }
  );
  t.equal(r.status, 200, JSON.stringify(r.payload).slice(0, 300));
  const after = ((await view(BOTH)).payload as Any).olderIdentity;
  t.deepEqual(after.documents, [], 'nothing left to confirm');
  t.equal(after.documentsToList, 0);
  t.deepEqual(after.party.sides, []);
  t.end();
});

test('refused outside Singapore', async (t) => {
  const settings = fyo.singles.SystemSettings!;
  const country = settings.countryCode;
  settings.countryCode = 'us';
  try {
    await olderIdentityOf(fyo, BOTH);
    t.fail('answered outside Singapore');
  } catch (err) {
    t.equal(
      (err as AgentToolError).details?.reason,
      'INVOICENOW_NOT_SINGAPORE'
    );
  } finally {
    settings.countryCode = country;
  }
  t.end();
});

test('close', async (t) => {
  await fyo.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
