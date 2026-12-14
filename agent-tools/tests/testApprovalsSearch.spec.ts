/**
 * Task ls1 (#148): `search` on the approvals list (GET /api/approvals
 * ?kind=all), as ApprovalList reads it.
 *
 * - **What it finds:** a single by its id, its document's number or its
 *   party; a journal entry by a row's party; a batch by its id or by any
 *   item's number or party. Capitals and accents are ignored, and every
 *   word must match.
 * - **Signed content only:** after the request, the draft is renamed to
 *   another party, and the search still finds the party as signed (lead's
 *   OK: never the live document).
 * - **Paging and counts:** `total`, `offset` and `limit` page the rows
 *   found. `waitingCount` ignores the search. A search never takes the
 *   counts-only answer (`limit=0&waiting=1`).
 * - **Who sees what:** for the owner key, a named approver's sign-in and a
 *   viewer's sign-in, a search finds exactly the rows that sign-in lists
 *   without one, filtered, never one more. An agent key is still refused.
 *   Nothing about the requests changes: their status, hash and decision.
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import test from 'tape';
import { resolveSetupWizardOptions } from 'server/core';
import { makeCredential } from 'server/credentials';
import setupInstance from 'setup/setupInstance';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { setPurchaseOrderApprovalAbove } from '../selfApproval';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { runInCompany } from '../companyContext';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-approvals-search-01';
const AGENT_TOKEN = 'test-agent-token-approvals-search-0123';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `ls1-${tool}-${++seq}`,
    agentId: 'ls1-agent',
    reason: 'search test',
    ...input,
  });
const get = async (
  query: Record<string, string>,
  token = APPROVER_TOKEN,
  id?: string
) =>
  (await handleApprovalsRequest(
    {
      method: 'GET',
      id,
      query,
      body: undefined,
      headers: { authorization: `Bearer ${token}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
/** The merged list's ids, newest first, every row (limit 500). */
const ids = async (
  extra: Record<string, string> = {},
  token = APPROVER_TOKEN
): Promise<string[]> => {
  const out = await get({ kind: 'all', limit: '500', ...extra }, token);
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  return out.payload.requests.map((r: Any) => r.id as string);
};
const ask = async (schemaName: string, name: string) =>
  (await write('request_approval', { schemaName, name })).approval.id as string;
const sale = async (party: string, date: string, rate = '100.00') =>
  (
    await write('create_draft_sales_invoice', {
      party,
      date,
      items: [{ item: 'LS Service', quantity: 1, rate, tax: null }],
    })
  ).name as string;

const n: Record<string, string> = {};

test('setup: a US company, customers with Vietnamese names, a service', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Search Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const name of [
    'Nguyễn Văn An',
    'Đông Hải Trading',
    'LS Birch',
    'LS Cedar',
    'LS Renamed',
  ])
    await write('create_party', { name, role: 'Customer' });
  await write('create_item', {
    name: 'LS Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    rate: '100.00',
    tax: null,
  });

  // A single to Nguyễn Văn An, waiting.
  n.siAn = await sale('Nguyễn Văn An', '2026-03-02');
  n.askAn = await ask('SalesInvoice', n.siAn);
  // A single to Đông Hải, approved (decided).
  n.siDong = await sale('Đông Hải Trading', '2026-03-03');
  n.askDong = await ask('SalesInvoice', n.siDong);
  await decideApproval(
    fyo,
    n.askDong,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  // A journal entry whose receivable row names LS Cedar.
  const [receivable] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Receivable', isGroup: false },
  })) as { name: string }[];
  const je = await write('create_draft_journal_entry', {
    date: '2026-03-04',
    entryType: 'Journal Entry',
    lines: [
      { account: receivable.name, debit: '40.00', party: 'LS Cedar' },
      { account: 'Sales', credit: '40.00' },
    ],
  });
  n.je = je.name;
  n.askJe = await ask('JournalEntry', n.je);
  // A batch: LS Birch and Nguyễn Văn An.
  n.siBirch = await sale('LS Birch', '2026-03-05');
  n.siAn2 = await sale('Nguyễn Văn An', '2026-03-06');
  n.batch = (
    await write('request_batch_approval', {
      documents: [
        { schemaName: 'SalesInvoice', name: n.siBirch },
        { schemaName: 'SalesInvoice', name: n.siAn2 },
      ],
    })
  ).batch.id as string;
  t.ok(
    n.askAn.startsWith('APR-') && n.batch.startsWith('APB-'),
    'requests made'
  );
  t.deepEqual(
    (await ids()).sort(),
    [n.askAn, n.askDong, n.askJe, n.batch].sort(),
    'four requests in the list'
  );
});

test('a single: by its party (capitals and accents ignored), its number, its id', async (t) => {
  for (const search of ['nguyen', 'NGUYỄN', 'nguyễn văn', 'an nguyen'])
    t.deepEqual(
      (await ids({ search })).sort(),
      [n.askAn, n.batch].sort(),
      `"${search}": the single and the batch with an item to Nguyễn Văn An`
    );
  t.deepEqual(
    await ids({ search: 'dong hai' }),
    [n.askDong],
    '"dong hai" finds Đông Hải (đ is d)'
  );
  t.deepEqual(
    await ids({ search: n.siDong.toLowerCase() }),
    [n.askDong],
    'by the document number, lower case'
  );
  t.deepEqual(await ids({ search: n.askJe }), [n.askJe], 'by the request id');
  t.deepEqual(
    await ids({ search: 'nguyen birch' }),
    [n.batch],
    'every word must match: only the batch names both'
  );
  t.deepEqual(
    await ids({ search: 'nguyen zzz' }),
    [],
    'one word that matches nothing: nothing'
  );
  t.deepEqual(
    await ids({ search: '  ' }),
    await ids(),
    'a blank search is no search'
  );
});

test('a journal entry by a row’s party; a batch by its id or an item’s number', async (t) => {
  t.deepEqual(
    await ids({ search: 'cedar' }),
    [n.askJe],
    'the receivable row’s party'
  );
  t.deepEqual(await ids({ search: n.batch }), [n.batch], 'the batch’s id');
  t.deepEqual(await ids({ search: n.siBirch }), [n.batch], 'an item’s number');
  t.deepEqual(await ids({ search: 'birch' }), [n.batch], 'an item’s party');
});

test('the party as signed, never the live document', async (t) => {
  const draft = await fyo.doc.getDoc('SalesInvoice', n.siBirch);
  await draft.setAndSync({ party: 'LS Renamed' });
  t.equal(
    (await fyo.doc.getDoc('SalesInvoice', n.siBirch)).party,
    'LS Renamed',
    'the draft now names LS Renamed'
  );
  t.deepEqual(
    await ids({ search: 'birch' }),
    [n.batch],
    'still found by the party it was asked for'
  );
  t.deepEqual(await ids({ search: 'renamed' }), [], 'not by the live party');
});

test('with the tabs and filters; paging, total and the waiting count', async (t) => {
  t.deepEqual(
    (await ids({ waiting: '1', order: 'asc', search: 'nguyen' })).sort(),
    [n.askAn, n.batch].sort(),
    'Waiting: both'
  );
  t.deepEqual(
    await ids({ waiting: '0', search: 'nguyen' }),
    [],
    'Decided: none'
  );
  t.deepEqual(
    await ids({ waiting: '0', search: 'dong' }),
    [n.askDong],
    'Decided: Đông Hải'
  );
  t.deepEqual(
    await ids({ status: 'approved', search: 'dong' }),
    [n.askDong],
    'with the badge’s word'
  );
  t.deepEqual(
    await ids({ status: 'approved', search: 'nguyen' }),
    [],
    'the badge’s word on rows found only'
  );
  t.deepEqual(
    await ids({ action: 'cancel', search: 'nguyen' }),
    [],
    'with the action filter'
  );

  const all = await get({
    kind: 'all',
    search: 'nguyen',
    limit: '1',
    offset: '0',
  });
  const p2 = await get({
    kind: 'all',
    search: 'nguyen',
    limit: '1',
    offset: '1',
  });
  t.deepEqual(
    [all.payload.total, all.payload.count, p2.payload.total, p2.payload.count],
    [2, 1, 2, 1],
    'total counts the rows found; a page of one each'
  );
  t.notEqual(
    all.payload.requests[0].id,
    p2.payload.requests[0].id,
    'page 2 is the other row'
  );
  const none = await get({ kind: 'all', limit: '0', waiting: '1' });
  const some = await get({
    kind: 'all',
    limit: '0',
    waiting: '1',
    search: 'dong',
  });
  t.equal(none.payload.waitingCount, 3, 'three wait');
  t.equal(some.payload.waitingCount, 3, 'the waiting count ignores the search');
  t.equal(none.payload.total, 3, 'counts only: total is the waiting count');
  t.equal(
    some.payload.total,
    0,
    'with a search, no counts-only answer: Đông Hải doesn’t wait'
  );
});

test('the search is checked: up to 200 characters', async (t) => {
  const long = await get({ kind: 'all', search: 'x'.repeat(201) });
  t.equal(long.status, 400, '201 characters: refused');
  t.ok(JSON.stringify(long.payload).includes('search'), 'naming search');
  t.equal(
    (await get({ kind: 'all', search: 'x'.repeat(200) })).status,
    200,
    '200: fine'
  );
});

test('a cancel request and a purchase order’s confirm request: found by the party as signed (wrapped content)', async (t) => {
  // Đông Hải's invoice was approved above: post it, then ask to cancel it.
  await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: n.siDong,
  });
  const cancel = (
    await write('request_approval', {
      schemaName: 'SalesInvoice',
      name: n.siDong,
      action: 'cancel',
    })
  ).approval.id as string;
  // A purchase order to Đỗ Supplies over the sign-off threshold.
  await write('create_party', { name: 'Đỗ Supplies', role: 'Supplier' });
  await setPurchaseOrderApprovalAbove(fyo, {
    value: '50.00',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'sign-off above 50',
  });
  const po = (
    await write('create_draft_purchase_order', {
      party: 'Đỗ Supplies',
      date: '2026-03-07',
      items: [{ item: 'LS Service', quantity: 2, rate: '100.00', tax: null }],
    })
  ).name as string;
  const confirm = (
    await write('request_approval', {
      schemaName: 'PurchaseOrder',
      name: po,
      action: 'confirm',
    })
  ).approval.id as string;
  t.deepEqual(
    [await ids({ action: 'cancel' }), await ids({ action: 'confirm' })],
    [[cancel], [confirm]],
    'both listed, under their actions'
  );
  t.deepEqual(
    await ids({ search: 'ĐÔNG hai' }),
    [cancel, n.askDong],
    'the cancel request by its party, capitals and accents ignored, beside the submit'
  );
  t.deepEqual(
    await ids({ action: 'cancel', search: 'dong' }),
    [cancel],
    'with the action filter'
  );
  t.deepEqual(
    await ids({ search: 'do supplies' }),
    [confirm],
    'the confirm request by its supplier'
  );
  t.deepEqual(await ids({ search: po }), [confirm], 'and by its number');
});

test('who sees what: each sign-in finds only what it lists; nothing about the requests changes', async (t) => {
  const act = {
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'ls1 test',
  };
  const approver = (
    await makeCredential(
      fyo,
      { kind: 'approver', fullName: 'LS Approver' },
      act
    )
  ).token;
  const viewer = (
    await makeCredential(fyo, { kind: 'viewer', fullName: 'LS Viewer' }, act)
  ).token;
  t.ok(
    approver.startsWith('pacioli-approver-') &&
      viewer.startsWith('pacioli-viewer-'),
    'two sign-ins made'
  );

  const before: Record<string, Any> = {};
  for (const id of [n.askAn, n.askDong, n.askJe, n.batch]) {
    const one = (await get({}, APPROVER_TOKEN, id)).payload;
    const r = one.approval ?? one.batch;
    before[id] = [r.status, r.contentHash ?? r.batchHash, r.decision];
  }
  const searches = ['nguyen', 'dong', 'cedar', n.batch, n.siBirch, 'zzz'];
  // A person's sign-in is the request's company's (the server runs each
  // request inside it).
  const company = {
    id: 'main',
    fyo: () => fyo,
    approverToken: () => APPROVER_TOKEN,
    agentToken: () => undefined,
  };
  await runInCompany(company, async () => {
    for (const [who, token] of [
      ['the owner', APPROVER_TOKEN],
      ['a named approver', approver],
      ['a viewer', viewer],
    ] as const) {
      const tabs: Record<string, string>[] = [
        { waiting: '1', order: 'asc' },
        { waiting: '0' },
        {},
      ];
      for (const tab of tabs) {
        const listed = await ids(tab, token);
        for (const search of searches) {
          const found = await ids({ ...tab, search }, token);
          const owner = await ids({ ...tab, search }, APPROVER_TOKEN);
          t.ok(
            found.every((id) => listed.includes(id)) &&
              JSON.stringify(found) === JSON.stringify(owner) &&
              JSON.stringify(found) ===
                JSON.stringify(listed.filter((id) => owner.includes(id))),
            `${who}, ${JSON.stringify(tab)}, "${search}": ${
              found.length
            } found, all listed without the search, in its order`
          );
        }
      }
    }
  });
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  try {
    const agent = await get({ kind: 'all', search: 'nguyen' }, AGENT_TOKEN);
    t.equal(agent.status, 403, 'the agent key is still refused (403)');
  } finally {
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  }
  for (const id of Object.keys(before)) {
    const one = (await get({}, APPROVER_TOKEN, id)).payload;
    const r = one.approval ?? one.batch;
    t.deepEqual(
      [r.status, r.contentHash ?? r.batchHash, r.decision],
      before[id],
      `${id}: status, hash and decision unchanged`
    );
  }
});

test('teardown: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
