/**
 * #53 (lead core-task r50/r52/r55): purchase order sign-off above a
 * threshold, the core and the approval core.
 *
 * - The threshold: none stored = never; a stored 0 = every purchase order
 *   with a positive total; cleared (deleted) after 500 = never again. Set on
 *   the approver surface only (setPurchaseOrderApprovalAbove, recorded);
 *   update_accounting_settings refuses it (change A).
 * - Above it, confirmOrder asks the gate (action `confirm`): refused without
 *   a current approved approval; with one, confirmed, the approval used and
 *   named in OrderConfirmed. A changed draft makes it stale. Strictly
 *   above: equal needs none.
 * - The action is in the hashed content: a confirm approval is never a
 *   submit's or a cancel's, and the reverse.
 * - Sales orders never need one; a confirm request for one is refused.
 * - A foreign purchase order: companyTotal at its own rate; with no rate
 *   while a threshold is set, RATE_REQUIRED.
 * - D4: a current approval no longer needed is still used and named.
 * - Change B: a signed-off order may only be reduced (AMEND_NEEDS_SIGNOFF
 *   otherwise); one confirmed without may be amended up to the threshold.
 * - Lapse: cancelling or deleting the order lapses its confirm approvals;
 *   a later order of the same name can't use one (and the backstop holds
 *   when the event was never written).
 * - No gate registered and a sign-off required: refused (fail closed).
 *
 * A synthetic VND company (TT133), synthetic suppliers and amounts (rule 9).
 */
import { orderContent } from 'models/posting/postingContent';
import { PostingRefusedError } from 'models/posting/gate';
import { ModelNameEnum } from 'models/types';
import type { Order } from 'models/baseModels/Order/Order';
import {
  amendOrder,
  cancelOrder,
  confirmOrder,
} from 'models/baseModels/Order/orderActions';
import {
  signOffRequirement,
  signOffThreshold,
} from 'models/baseModels/Order/orderSignoff';
import test from 'tape';
import { getTestFyo, setupTestFyo } from 'tests/helpers';
import {
  approvalContent,
  contentHashOf,
  decideApproval,
  describeApproval,
  findCurrentApproval,
  getApproval,
  listApprovalRecords,
  requestApproval,
} from '../approvals';
import { lapseOf } from '../approvalEvents';
import { APPROVAL_RULE_SET } from '../approvalRules';
import { AgentToolError } from '../errors';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  purchaseOrderApprovalAbove,
  requiresSecondApprover,
  setPurchaseOrderApprovalAbove,
  setRequireSecondApprover,
} from '../selfApproval';
import { setPeriodLock } from 'models/closing/periodLock';
import { accountName, setupVnTestFyo } from './vnFixture';
import {
  fiscalYearStartOn,
  offeredOrganizationTypes,
} from 'models/organizationType';
import { companyToday } from 'models/companyTimeZone';
import { regimeChangeDay } from '../organizationType';
import { knexOf } from './dbFailures';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-po53-0123456789abcd';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const PO = ModelNameEnum.PurchaseOrder;
const SO = ModelNameEnum.SalesOrder;
const SUPPLIER = 'NCC Ký Duyệt';
const ABROAD = 'Northwind Parts Ltd';
const CUSTOMER = 'Khách Ký Duyệt';
const ITEM = 'Hàng Ký Duyệt';
const who = { by: 'po53-agent', reason: 'thử nghiệm' };
const approver = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'đặt ngưỡng',
};
let seq = 0;

const code = async (fn: () => Promise<unknown>): Promise<string> => {
  try {
    await fn();
    return 'ok';
  } catch (e) {
    return String((e as Any).code ?? (e as Error).message);
  }
};
const reload = async (schema: string, name: string) =>
  (await fyo.doc.getDoc(schema, name, { skipDocumentCache: true })) as Order;
async function po(
  quantity: number,
  extra: Record<string, unknown> = {},
  party = SUPPLIER
): Promise<string> {
  const doc = fyo.doc.getNewDoc(PO, {
    party,
    date: '2026-06-10',
    ...extra,
  }) as Order;
  await doc.append('items', { item: ITEM, transferQuantity: quantity });
  await doc.sync();
  return doc.name!;
}
const threshold = (value: string | null) =>
  setPurchaseOrderApprovalAbove(fyo, { value, ...approver });
async function ask(name: string, schemaName: string = PO) {
  return (
    await requestApproval(fyo, {
      schemaName: schemaName as 'PurchaseOrder',
      name,
      action: 'confirm',
      agentId: 'po53-agent',
      reason: 'ký duyệt',
      key: `po53-request-${++seq}`,
    })
  ).record;
}
const approve = (id: string) =>
  decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đồng ý',
    },
    TOKEN
  );
const confirm = (name: string, schemaName: string = PO) =>
  confirmOrder(fyo, {
    schemaName: schemaName as typeof PO,
    name,
    ...who,
  });
const confirmedNote = async (name: string) => {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['note'],
    filters: { kind: 'OrderConfirmed', targetName: name },
  })) as Any[];
  return rows.length ? JSON.parse(rows[0].note) : null;
};

/**
 * A new purchase order under `name`, the newest one deleted: the PO- series
 * stepped back one, as reusing the number would.
 */
async function remake(name: string): Promise<string> {
  const series = (await fyo.db.getAllRaw('NumberSeries', {
    fields: ['name', 'current'],
    filters: { name: 'PO-' },
  })) as Any[];
  await fyo.db.update('NumberSeries', {
    name: 'PO-',
    current: Number(series[0].current) - 1,
  });
  fyo.doc.removeFromCache('NumberSeries', 'PO-');
  const made = await po(40);
  if (made !== name) throw new Error(`remade as ${made}, not ${name}`);
  return made;
}

test('masters: suppliers (one in USD), a customer, VAT 10%, an item', async () => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: SUPPLIER,
      role: 'Supplier',
      defaultAccount: accountName('331'),
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: ABROAD,
      role: 'Supplier',
      defaultAccount: accountName('331'),
      currency: 'USD',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'GTGT 10 Ký',
      details: [{ account: accountName('1331'), rate: 10 }],
    })
    .sync();
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'GTGT 5 Ký',
      details: [{ account: accountName('1331'), rate: 5 }],
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: ITEM,
      rate: fyo.pesa(1000000),
      for: 'Both',
      incomeAccount: accountName('5113-05'),
      expenseAccount: accountName('64227'),
      tax: 'GTGT 10 Ký',
    })
    .sync();
});

test('the threshold: none stored is never; set on the approver surface, recorded; update_accounting_settings refuses it', async (t) => {
  t.equal(await signOffThreshold(fyo), null, 'none stored');
  const big = await po(40);
  t.deepEqual(
    await signOffRequirement(await reload(PO, big)),
    { required: false, threshold: null, companyTotal: '44000000.00' },
    'none stored: never (44,000,000 with VAT)'
  );

  const set = await threshold('30000000');
  t.deepEqual(
    [set.value, set.changed, Boolean(set.actionId)],
    ['30000000.00', true, true],
    'set on the approver surface, an approver action'
  );
  const action = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['action', 'approverId', 'detail'],
    filters: { name: set.actionId! },
  })) as Any[];
  t.deepEqual(
    [action[0]?.action, JSON.parse(action[0]?.detail ?? '{}')],
    ['set_purchase_order_approval_above', { from: null, to: '30000000.00' }],
    'recorded with who and from/to'
  );

  let refused: Any = null;
  try {
    await invokeAgentTool(fyo, 'update_accounting_settings', {
      idempotencyKey: 'po53-settings-0001',
      agentId: 'po53-agent',
      reason: 'raise it',
      purchaseOrderApprovalAbove: '999999999',
    });
  } catch (e) {
    refused = e;
  }
  t.deepEqual(
    [
      refused instanceof AgentToolError,
      refused?.code,
      refused?.details?.field,
      String(refused?.message).includes('approver surface'),
      await purchaseOrderApprovalAbove(fyo),
    ],
    [
      true,
      'BUSINESS_RULE_VIOLATION',
      'purchaseOrderApprovalAbove',
      true,
      '30000000.00',
    ],
    'an agent tool cannot raise it: refused in words, unchanged'
  );
});

test('the approver surface: GET and POST /api/approvals/settings set and clear it; the agent token is refused', async (t) => {
  const AGENT = 'test-agent-token-po53-0123456789abcdef';
  const call = (method: 'GET' | 'POST', body?: Any, token = TOKEN) =>
    handleApprovalsRequest(
      {
        method,
        action: 'settings',
        body,
        headers: { authorization: `Bearer ${token}` },
      },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const got = await call('GET');
  // task set1 (issue 129): the Company group's profile rides along; its
  // own spec is testCompanyProfile129.
  // Issue 258: so does the 8 % VAT rate (testVatCutStatus258).
  // Issue 287: and the VAT method, not saved yet (testVatMethod287).
  const { company, vatCut, vatMethod, ...settingsRead } = got.payload.settings;
  t.equal(vatMethod?.method, null, 'and the VAT method, not saved');
  t.equal(vatCut?.through, '2026-12-31', "and the 8 % rate's last day");
  t.equal(company?.countryCode, 'vn', 'and the company, for the Company group');
  t.deepEqual(
    [got.status, settingsRead],
    [
      200,
      {
        requireSecondApprover: false,
        purchaseOrderApprovalAbove: '30000000.00',
        // #84: the company's zone, its country's (a Vietnam company; lead
        // core2 r106: setup stores no zone that wasn't given).
        timeZone: 'Asia/Ho_Chi_Minh',
        timeZoneSource: 'country',
        // #95: the owner's name and whom the agent drafts for, unset.
        ownerApproverName: null,
        agentDraftsFor: null,
        // #107/#98 (core r95): a Vietnam company on TT133, and the
        // country's types.
        organizationType: 'tt133',
        organizationTypes: offeredOrganizationTypes('vn'),
        // #116 (tools r146): the day a change into or out of micro would
        // take effect (its days are pinned in testTt58PeriodGate145).
        microChangeFrom: await regimeChangeDay(fyo, await companyToday(fyo)),
        thisFiscalYearStart: await fiscalYearStartOn(
          fyo,
          await companyToday(fyo)
        ),
        // #114 (agent r205): the e-invoice template and series, unset.
        einvoice: {
          template: null,
          series: null,
          symbol: null,
          einvoicing: 'off',
          // core r113: a series stored with its year would carry a note.
          seriesNote: null,
          // core r113b: no pair, so no symbol, year or issue (off).
          symbolYear: null,
          // core r113c: no pair, so nothing next and no series read.
          symbolNext: null,
          seriesRead: null,
          symbolIssues: [],
        },
        // #111 P5 (core2 r185b): a Vietnam company's year filings, none yet.
        annualFilings: {},
        // set2 (#130): the CIT return's saved choices; none saved here.
        citReturnChoices: {
          nonDeductibleAccounts: [],
          interestAccounts: [],
          interestIncomeAccounts: [],
          years: {},
        },
        // Issue 241 round 2: the lenders' covenant sets; none saved here.
        covenants: [],
        // Issue 308: the owner is told of no new findings, until they choose.
        tellOwner: {
          what: 'off',
          language: null,
          unreadable: false,
          last: null,
          lookedDay: null,
          setAside: 0,
        },
      },
    ],
    'GET: both settings and the time zone (#84)'
  );
  const body = { ...approver, purchaseOrderApprovalAbove: '25000000' };
  const set = await call('POST', body);
  t.deepEqual(
    [
      set.status,
      set.payload.settings.purchaseOrderApprovalAbove,
      set.payload.changed,
      set.payload.actionIds.length,
    ],
    [200, '25000000.00', true, 1],
    'POST: set, one approver action'
  );
  const cleared = await call('POST', {
    ...approver,
    purchaseOrderApprovalAbove: null,
  });
  t.deepEqual(
    [
      cleared.payload.settings.purchaseOrderApprovalAbove,
      await signOffThreshold(fyo),
    ],
    [null, null],
    'POST null: cleared (the stored value deleted)'
  );
  const neither = await call('POST', { ...approver });
  t.equal(neither.status, 400, 'POST with neither setting: refused');
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  const agent = await call('POST', body, AGENT);
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.equal(agent.status, 403, 'the agent token: refused');
  t.equal(await purchaseOrderApprovalAbove(fyo), null, 'unchanged by it');
  await threshold('30000000');
});

let signed = '';
test('above it: confirm refused without an approval; with one, confirmed, the approval used and named', async (t) => {
  signed = await po(40);
  t.equal(
    await code(() => confirm(signed)),
    'APPROVAL_REQUIRED',
    'no approval: refused by the gate'
  );
  t.equal((await reload(PO, signed)).status, 'draft', 'still a draft');

  const a = await ask(signed);
  const order = await reload(PO, signed);
  t.deepEqual(
    [
      a.action,
      (a.snapshot as Any).action,
      (a.snapshot as Any).document.companyTotal,
      a.contentHash,
      a.posting ?? null,
    ],
    [
      'confirm',
      'confirm',
      '44000000.00',
      contentHashOf(approvalContent(order, 'confirm')),
      null,
    ],
    'the request signs { action: confirm, document: the order }, its companyTotal, and no posting'
  );
  t.equal(
    await code(() => confirm(signed)),
    'APPROVAL_PENDING',
    'pending: still refused'
  );
  await approve(a.id);
  const out = (await confirm(signed)) as Any;
  t.deepEqual(
    [
      out.status,
      out.approval,
      (await confirmedNote(signed))?.approval,
      Boolean((await getApproval(fyo, a.id))?.consumedAt),
    ],
    ['confirmed', a.id, a.id, true],
    'approved: confirmed; OrderConfirmed names the approval; the approval is used'
  );
  t.equal(
    (await describeApproval(fyo, (await getApproval(fyo, a.id))!))
      .effectiveStatus,
    'posted',
    'the approval reads as used'
  );
});

test('a changed draft: the approval is stale; strictly above: equal needs none', async (t) => {
  const name = await po(40);
  const a = await ask(name);
  await approve(a.id);
  const doc = await reload(PO, name);
  await doc.items![0].set('transferQuantity', 41);
  await doc.sync();
  t.equal(
    await code(() => confirm(name)),
    'APPROVAL_STALE',
    'a quantity changed after approval: stale, refused'
  );

  const at = async (value: string) => {
    await threshold(value);
    return (await signOffRequirement(await reload(PO, name))).required;
  };
  // 41 × 1,000,000 + 10% = 45,100,000
  t.deepEqual(
    [await at('45100000'), await at('45099999'), await at('45100001')],
    [false, true, false],
    'equal: none; one đồng below: needed; one above: none'
  );
  await threshold('30000000');
});

test('the action is in the hashed content: confirm and submit/cancel never stand in for each other', async (t) => {
  const order = await reload(PO, signed);
  t.notEqual(
    contentHashOf(approvalContent(order, 'confirm')),
    contentHashOf(orderContent(order)),
    'the confirm content is wrapped: its hash is not the bare order content'
  );
  t.deepEqual(
    (await listApprovalRecords(fyo, { name: signed, action: 'submit' })).map(
      (a) => a.id
    ),
    [],
    'a submit filter never lists a confirm approval'
  );
  t.equal(
    (await listApprovalRecords(fyo, { name: signed, action: 'confirm' }))
      .length,
    1,
    'the confirm filter lists it'
  );
  const name = await po(40);
  const a = await ask(name);
  await approve(a.id);
  const doc = await reload(PO, name);
  for (const other of ['submit', 'cancel'] as const) {
    t.equal(
      await code(() =>
        findCurrentApproval(fyo, {
          schemaName: PO,
          name,
          action: other,
          currentContent: approvalContent(doc, 'confirm'),
          postingNow: () => Promise.resolve([]),
        })
      ),
      'APPROVAL_REQUIRED',
      `an approved confirm, asked for as ${other} with the same content: none`
    );
  }
});

test('orderContent: the same after a re-sync; the line cost centre and project only when set, and they move the hash', async (t) => {
  const name = await po(3);
  const doc = await reload(PO, name);
  const before = approvalContent(doc, 'confirm');
  t.notOk(
    'costCenter' in (before.document as Any).items[0] ||
      'project' in (before.document as Any).items[0],
    'no cost centre or project key on a line without them'
  );
  await doc.sync();
  t.equal(
    contentHashOf(approvalContent(await reload(PO, name), 'confirm')),
    contentHashOf(before),
    'saved again unchanged: the same hash'
  );
  await fyo.doc.getNewDoc('CostCenter', { name: 'Trung Tâm Ký' }).sync();
  await fyo.doc.getNewDoc('Project', { name: 'Dự Án Ký' }).sync();
  const withCentre = await reload(PO, name);
  await withCentre.items![0].set('costCenter', 'Trung Tâm Ký');
  await withCentre.sync();
  const centre = approvalContent(await reload(PO, name), 'confirm');
  const withProject = await reload(PO, name);
  await withProject.items![0].set('project', 'Dự Án Ký');
  await withProject.sync();
  const project = approvalContent(await reload(PO, name), 'confirm');
  t.deepEqual(
    [
      (centre.document as Any).items[0].costCenter,
      (project.document as Any).items[0].project,
      contentHashOf(centre) !== contentHashOf(before),
      contentHashOf(project) !== contentHashOf(centre),
    ],
    ['Trung Tâm Ký', 'Dự Án Ký', true, true],
    'set: signed, and each moves the hash'
  );
});

test('sales orders never need one; a confirm request for one is refused', async (t) => {
  const so = fyo.doc.getNewDoc(SO, {
    party: CUSTOMER,
    date: '2026-06-10',
  }) as Order;
  await so.append('items', {
    item: ITEM,
    transferQuantity: 50,
    tax: 'VAT-10-OUT',
  });
  await so.sync();
  t.equal(
    await code(() => ask(so.name!, SO)),
    'CONFLICT',
    'request_approval confirm on a sales order: CONFLICT'
  );
  t.equal(
    await code(() => confirm(so.name!, SO)),
    'ok',
    'a sales order of 55,000,000 confirms without one'
  );
});

test('a foreign purchase order: companyTotal at its own rate; no rate while a threshold is set: RATE_REQUIRED', async (t) => {
  const noRate = await po(1, { currency: 'USD' }, ABROAD);
  t.equal(
    await code(() => ask(noRate)),
    'BUSINESS_RULE_VIOLATION',
    'request: refused'
  );
  t.equal(
    await code(() => confirm(noRate)),
    'RATE_REQUIRED',
    'confirm: RATE_REQUIRED'
  );
  const withRate = await po(
    1,
    { currency: 'USD', exchangeRate: 25000 },
    ABROAD
  );
  const doc = await reload(PO, withRate);
  t.deepEqual(
    [doc.grandTotal?.float, (await signOffRequirement(doc)).companyTotal],
    [1100000, '27500000000.00'],
    'USD 1,100,000 at 25,000: 27,500,000,000 đồng'
  );
});

test('D4: a current approval that is no longer needed is still used and named', async (t) => {
  const name = await po(40);
  const a = await ask(name);
  await approve(a.id);
  await threshold('100000000');
  const out = (await confirm(name)) as Any;
  t.deepEqual(
    [
      out.status,
      out.approval,
      Boolean((await getApproval(fyo, a.id))?.consumedAt),
    ],
    ['confirmed', a.id, true],
    'threshold raised above it: confirmed, the approval used and named'
  );
  await threshold('30000000');
});

test('change B: a signed-off order may only be reduced', async (t) => {
  const line = (await reload(PO, signed)).items![0].name!;
  const amend = (lines: Any[]) =>
    code(() =>
      amendOrder(fyo, { schemaName: PO, name: signed, ...who, lines })
    );
  t.equal(
    await amend([{ orderItem: line, quantity: 39 }]),
    'ok',
    'quantity down (40 → 39): allowed'
  );
  t.equal(
    await amend([{ orderItem: line, quantity: 40 }]),
    'AMEND_NEEDS_SIGNOFF',
    'quantity back up within the approved total (39 → 40): refused'
  );
  t.equal(
    await amend([{ item: ITEM, quantity: 1 }]),
    'AMEND_NEEDS_SIGNOFF',
    'a new line: refused'
  );
  t.equal(
    await amend([{ orderItem: line, rate: 1000001 }]),
    'AMEND_NEEDS_SIGNOFF',
    'rate raised: refused'
  );
  t.equal(
    await amend([{ orderItem: line, tax: 'GTGT 5 Ký' }]),
    'AMEND_NEEDS_SIGNOFF',
    'tax changed (10% → 5%, a lower total): refused'
  );
  t.equal(
    await amend([{ orderItem: line, rate: 900000 }]),
    'ok',
    'rate lowered: allowed'
  );
  const doc = await reload(PO, signed);
  t.deepEqual(
    [doc.items![0].quantity, doc.items![0].rate?.float],
    [39, 900000],
    'only the reductions were applied'
  );

  // A foreign order signed off: a dearer line rate is refused too.
  const usd = await po(2, { currency: 'USD', exchangeRate: 25000 }, ABROAD);
  const a = await ask(usd);
  await approve(a.id);
  await confirm(usd);
  const usdLine = (await reload(PO, usd)).items![0].name!;
  t.equal(
    await code(() =>
      amendOrder(fyo, {
        schemaName: PO,
        name: usd,
        ...who,
        lines: [{ orderItem: usdLine, rate: 1000000.5 }],
      })
    ),
    'AMEND_NEEDS_SIGNOFF',
    'a foreign signed-off order: its rate raised, refused'
  );
});

test('change B: confirmed without a sign-off, amended freely up to the threshold', async (t) => {
  const name = await po(10); // 11,000,000
  await confirm(name);
  t.equal((await confirmedNote(name))?.approval, undefined, 'no approval used');
  const line = (await reload(PO, name)).items![0].name!;
  const amend = (quantity: number) =>
    code(() =>
      amendOrder(fyo, {
        schemaName: PO,
        name,
        ...who,
        lines: [{ orderItem: line, quantity }],
      })
    );
  t.equal(await amend(27), 'ok', 'up to 29,700,000: allowed');
  t.equal(
    await amend(28),
    'AMEND_NEEDS_SIGNOFF',
    '30,800,000, above the threshold: refused'
  );
});

test('lapse: a cancelled or deleted order lapses its confirm approvals; a same-named order can use none', async (t) => {
  const cancelled = await po(40);
  const a = await ask(cancelled);
  await approve(a.id);
  await cancelOrder(fyo, { schemaName: PO, name: cancelled, ...who });
  t.deepEqual(
    [
      (await lapseOf(fyo, a.id))?.code,
      (await describeApproval(fyo, (await getApproval(fyo, a.id))!))
        .effectiveStatus,
    ],
    ['ORDER_CANCELLED', 'lapsed'],
    'cancelled: lapsed'
  );

  const deleted = await po(40);
  const b = await ask(deleted);
  await approve(b.id);
  await (await reload(PO, deleted)).delete();
  t.equal((await lapseOf(fyo, b.id))?.code, 'ORDER_DELETED', 'deleted: lapsed');
  await remake(deleted);
  t.equal(
    contentHashOf(approvalContent(await reload(PO, deleted), 'confirm')),
    b.contentHash,
    'a new order of the same name and content hashes as the approved one'
  );
  t.equal(
    await code(() => confirm(deleted)),
    'APPROVAL_REQUIRED',
    'but the lapsed approval confirms nothing'
  );

  // The backstop: deleted with no event written (a raw delete), then made
  // again under its name: the approval predates the order.
  const raw = await po(40);
  const c = await ask(raw);
  await approve(c.id);
  await fyo.db.delete(PO, raw);
  fyo.doc.removeFromCache(PO, raw);
  t.equal(await lapseOf(fyo, c.id), null, 'no lapse event written');
  await new Promise((r) => setTimeout(r, 5));
  await remake(raw);
  t.equal(
    await code(() => confirm(raw)),
    'APPROVAL_REQUIRED',
    'an approval requested before this order was made: refused'
  );
});

test('0 is a value: every purchase order with a positive total; cleared after 500: never', async (t) => {
  const small = await po(1); // 1,100,000
  await threshold('0');
  t.deepEqual(
    [
      await purchaseOrderApprovalAbove(fyo),
      (await signOffRequirement(await reload(PO, small))).required,
    ],
    ['0.00', true],
    '0 stored: a positive total needs a sign-off'
  );
  await threshold('500');
  await threshold(null);
  const stored = await fyo.db.getSingleValues({
    fieldname: 'purchaseOrderApprovalAbove',
    parent: 'AccountingSettings',
  });
  t.deepEqual(
    [
      stored.length,
      await signOffThreshold(fyo),
      (await signOffRequirement(await reload(PO, small))).required,
    ],
    [0, null, false],
    'cleared after 500: the stored value deleted, never again'
  );
  t.equal(await code(() => confirm(small)), 'ok', 'confirms without one');
});

test('verifier-2 r37 notes: a confirm request in a closed period is not refused; a sales order is never required', async (t) => {
  await threshold('30000000');
  await setPeriodLock(fyo, {
    lockDate: '2026-06-30',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'đóng sổ tháng sáu',
  });
  const name = await po(40); // dated 2026-06-10, inside the closed period
  t.equal(
    await code(() => ask(name)),
    'ok',
    'a confirm posts nothing: requested for a purchase order dated in a closed period'
  );
  const so = fyo.doc.getNewDoc(SO, {
    party: CUSTOMER,
    date: '2026-07-10',
  }) as Order;
  await so.append('items', {
    item: ITEM,
    transferQuantity: 50,
    tax: 'VAT-10-OUT',
  });
  await so.sync();
  t.equal(
    (await signOffRequirement(await reload(SO, so.name!))).required,
    false,
    'a sales order of 55,000,000 above the threshold: not required'
  );
});

test('lead r58: a confirm request that needs no sign-off is refused (below the threshold, or none set)', async (t) => {
  await threshold('30000000');
  const small = await po(10); // 11,000,000
  let below: Any = null;
  try {
    await ask(small);
  } catch (e) {
    below = e;
  }
  t.deepEqual(
    [
      below?.code,
      below?.details?.reason,
      below?.details?.companyTotal,
      below?.details?.threshold,
    ],
    ['CONFLICT', 'SIGN_OFF_NOT_NEEDED', '11000000.00', '30000000.00'],
    `below the threshold: refused (${String(below?.message)})`
  );
  await threshold(null);
  let none: Any = null;
  try {
    await ask(small);
  } catch (e) {
    none = e;
  }
  t.deepEqual(
    [
      none?.code,
      none?.details?.threshold,
      /no threshold is set/.test(String(none?.message)),
    ],
    ['CONFLICT', null, true],
    'no threshold set: refused'
  );
  t.deepEqual(
    await listApprovalRecords(fyo, { name: small, action: 'confirm' }),
    [],
    'no approval was made'
  );
  t.equal(await code(() => confirm(small)), 'ok', 'confirmed without one');
  await threshold('30000000');
});

test('lead r58: the settings POST is one transaction: the second write failing leaves both settings and the log as they were', async (t) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const selfApproval = require('../selfApproval');
  const real = selfApproval.setPurchaseOrderApprovalAbove;
  const actions = async () =>
    (await fyo.db.getAllRaw('ApproverAction', { fields: ['name'] })).length;
  const before = [
    await requiresSecondApprover(fyo),
    await purchaseOrderApprovalAbove(fyo),
    await actions(),
  ];
  let out: Any = null;
  try {
    selfApproval.setPurchaseOrderApprovalAbove = () =>
      Promise.reject(new Error('the second write failed'));
    out = await handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        body: {
          ...approver,
          requireSecondApprover: true,
          purchaseOrderApprovalAbove: '1',
        },
        headers: { authorization: `Bearer ${TOKEN}` },
      },
      { getFyo: () => fyo }
    );
  } finally {
    selfApproval.setPurchaseOrderApprovalAbove = real;
  }
  t.notEqual(out?.status, 200, `refused (${String(out?.status)})`);
  t.deepEqual(
    [
      await requiresSecondApprover(fyo),
      await purchaseOrderApprovalAbove(fyo),
      await actions(),
    ],
    before,
    'requireSecondApprover, the threshold and the approver actions as they were'
  );
});

test("lead r61 (verifier-2 r38 note 1): each setter's own transaction: its ApproverAction write failing leaves the setting, the cached settings and the log as they were", async (t) => {
  const actions = async () =>
    (await fyo.db.getAllRaw('ApproverAction', { fields: ['name'] })).length;
  const cached = () => fyo.singles.AccountingSettings;
  // The ApproverAction document's sync fails; any other document saves.
  const failingLog = async (fn: () => Promise<unknown>) => {
    const real = fyo.doc.getNewDoc.bind(fyo.doc);
    fyo.doc.getNewDoc = ((schemaName: string, ...rest: Any[]) => {
      const doc = real(schemaName, ...rest);
      if (schemaName === 'ApproverAction') {
        doc.sync = () => Promise.reject(new Error('the log write failed'));
      }
      return doc;
    }) as typeof fyo.doc.getNewDoc;
    try {
      return await code(fn);
    } finally {
      fyo.doc.getNewDoc = real;
    }
  };

  await threshold('30000000');
  const before = [
    await purchaseOrderApprovalAbove(fyo),
    (cached()?.purchaseOrderApprovalAbove as Any)?.float,
    await requiresSecondApprover(fyo),
    Boolean(cached()?.requireSecondApprover),
    await actions(),
  ];
  const t1 = await failingLog(() => threshold('777'));
  const t2 = await failingLog(() =>
    setRequireSecondApprover(fyo, { value: true, ...approver })
  );
  t.deepEqual(
    [t1 !== 'ok', t2 !== 'ok'],
    [true, true],
    `both setters refused (${t1}; ${t2})`
  );
  t.deepEqual(
    [
      await purchaseOrderApprovalAbove(fyo),
      (cached()?.purchaseOrderApprovalAbove as Any)?.float,
      await requiresSecondApprover(fyo),
      Boolean(cached()?.requireSecondApprover),
      await actions(),
    ],
    before,
    'the stored and cached threshold, requireSecondApprover and the approver actions as they were'
  );
});

test('lead r62: a confirm\'s refusals end in its own words: "Nothing was confirmed.", never "posted"', async (t) => {
  await threshold('30000000');
  const name = await po(40);
  const message = async () => {
    try {
      await confirm(name);
    } catch (e) {
      return String((e as Error).message);
    }
    return 'confirmed';
  };
  const none = await message();
  const a = await ask(name);
  const pending = await message();
  t.deepEqual(
    [
      none.endsWith('Nothing was confirmed.'),
      pending.endsWith('Nothing was confirmed.'),
      /posted/.test(none + pending),
    ],
    [true, true, false],
    `no approval, and pending: "${none}" / "${pending}"`
  );
  await approve(a.id);
  t.equal(await message(), 'confirmed', 'approved: confirmed');

  // verifier-2 r39 note 1: the likeliest one an agent sees, a rejection.
  const rejectedOrder = await po(40);
  const r = await ask(rejectedOrder);
  await decideApproval(
    fyo,
    r.id,
    {
      decision: 'reject',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'quá nhiều',
    },
    TOKEN
  );
  let rejected = '';
  try {
    await confirm(rejectedOrder);
  } catch (e) {
    rejected = String((e as Error).message);
  }
  t.ok(
    /was rejected by human-1/.test(rejected) &&
      rejected.endsWith('Nothing was confirmed.') &&
      !/posted/.test(rejected),
    `rejected: "${rejected}"`
  );
});

test('close', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
});

/* ------------------------------------------------------------------ */
/* No gate registered: fail closed                                     */
/* ------------------------------------------------------------------ */

const plain = getTestFyo({ postingGate: null });
setupTestFyo(plain, `${__filename}-plain`);

test('no gate registered: a required sign-off refuses the confirm (fail closed); below it, as before', async (t) => {
  await plain.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Plain Supplier',
      role: 'Supplier',
    })
    .sync();
  await plain.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Plain Item',
      rate: plain.pesa(100),
      for: 'Both',
    })
    .sync();
  const make = async (q: number) => {
    const d = plain.doc.getNewDoc(PO, {
      party: 'Plain Supplier',
      date: '2026-06-10',
    }) as Order;
    await d.append('items', { item: 'Plain Item', transferQuantity: q });
    await d.sync();
    return d.name!;
  };
  const settings = await plain.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('purchaseOrderApprovalAbove', plain.pesa(1000));
  const above = await make(20);
  let err: Any = null;
  try {
    await confirmOrder(plain, { schemaName: PO, name: above, ...who });
  } catch (e) {
    err = e;
  }
  t.deepEqual(
    [err instanceof PostingRefusedError, err?.code],
    [true, 'POSTING_GATE_MISSING'],
    'above: refused, no gate'
  );
  const below = await make(5);
  t.equal(
    await code(() =>
      confirmOrder(plain, { schemaName: PO, name: below, ...who })
    ),
    'ok',
    'below: confirmed as before #53'
  );

  // A company with approval rules, and nothing here that can read them. On
  // purpose a version without a rule, and not signed: any version means that
  // the company had rules, and only a gate can tell what they say.
  const ruled = await make(4);
  const knex = (await knexOf(plain)) as Any;
  const row: Any = {
    name: 'RULES-1',
    version: 1,
    rules: '[]',
    created: '2026-06-10',
    modified: '2026-06-10',
    createdBy: 'x',
    modifiedBy: 'x',
  };
  const columns = await knex(APPROVAL_RULE_SET).columnInfo();
  for (const [column, info] of Object.entries<Any>(columns))
    if (!(column in row) && !info.nullable && info.defaultValue === null)
      row[column] = '';
  await knex(APPROVAL_RULE_SET).insert(row);
  const confirmRuled = () =>
    confirmOrder(plain, { schemaName: PO, name: ruled, ...who });
  const refusedByRules = async (what: string) => {
    let byRules: Any = null;
    try {
      await confirmRuled();
    } catch (e) {
      byRules = e;
    }
    t.deepEqual(
      [byRules instanceof PostingRefusedError, byRules?.code],
      [true, 'POSTING_GATE_MISSING'],
      `below the threshold, but ${what}: refused`
    );
    t.match(byRules?.message ?? '', /this company has approval rules/);
    const [stored] = (await plain.db.getAllRaw(PO, {
      fields: ['status'],
      filters: { name: ruled },
    })) as Any[];
    t.equal(stored.status, 'draft', 'and it is still a draft');
  };
  await refusedByRules('the company has approval rules');
  // Somebody deleted them from the file: a recorded change still names them.
  await knex(APPROVAL_RULE_SET).del();
  await knex('ApproverAction').insert({
    name: 'APA-1',
    approverId: 'x',
    approverKind: 'human',
    reason: 'x',
    action: 'set_approval_rules',
    rulesVersion: 1,
    rulesHash: 'a'.repeat(64),
    created: '2026-06-10',
    modified: '2026-06-10',
    createdBy: 'x',
    modifiedBy: 'x',
  });
  await refusedByRules('something names a version of rules that are gone');
  await knex('ApproverAction').where({ name: 'APA-1' }).del();
  t.equal(await code(confirmRuled), 'ok', 'the same order without rules');
  await plain.close();
});
