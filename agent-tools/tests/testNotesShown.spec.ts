/**
 * Task small75: an approval is given on the notes that were shown. A page read
 * before "These goods may have been entered already" came can't approve; it is
 * read again. Nothing else changes: a rejection, a program that sends no mark,
 * a decision taken already.
 * Synthetic company; every name and figure is made up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { approvalRead, batchRead } from '../approvalRead';
import { getApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { getBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import {
  approvalMark,
  APPROVAL_FIELDS,
  batchMark,
  BATCH_FIELDS,
  ITEM_FIELDS,
} from '../notesShown';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-notes-shown-75';
const LOCATION = 'Kho Mẫu';
const SI = 'SalesInvoice';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `notes-shown-${tool}-${++seq}`,
      agentId: 'tro-ly',
      reason: 'thử',
      ...input,
    })
  ).result as Any;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;

const http = async (method: string, id: string, more: Any = {}) =>
  (await handleApprovalsRequest(
    {
      method,
      id,
      query: {},
      ...more,
      headers: { authorization: `Bearer ${TOKEN}`, ...more.headers },
    },
    { getFyo: () => fyo }
  )) as Any;
const page = async (id: string) => {
  const { payload } = await http('GET', id, { query: { snapshots: '1' } });
  return payload.approval ?? payload.batch;
};
/** As a program decides; `page: true`: with what a browser adds. */
const decide = (id: string, body: Any = {}, fromPage = false) =>
  http('POST', id, {
    action: 'decide',
    headers: fromPage ? { origin: 'http://127.0.0.1:8090' } : {},
    body: {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đã đọc trang',
      ...body,
    },
  });
const why = (r: Any) => [
  r.status,
  r.payload.error?.code ?? r.payload.code ?? null,
  (r.payload.error?.details ?? r.payload.details)?.reason ?? null,
];
const details = (r: Any) => r.payload.error?.details ?? r.payload.details;
const CHANGED = [409, 'CONFLICT', 'NOTES_CHANGED'];
const statusOf = async (id: string) =>
  (id.startsWith('APB') ? await getBatch(fyo, id) : await getApproval(fyo, id))!
    .status;

async function post(schemaName: string, name: string): Promise<string> {
  const { approval } = await write('request_approval', { schemaName, name });
  await decide(approval.id);
  await write('submit_document', { schemaName, name });
  return name;
}

/** An invoice for goods that were shipped, and the same goods sold again. */
async function goods(day = '2026-03-02') {
  const party = `Khách ${++seq}`;
  await write('create_party', { name: party, role: 'Customer' });
  const line = { item: 'Ghế', quantity: 5, rate: '1000000' };
  const shipment = await write('create_draft_shipment', {
    party,
    date: day,
    items: [{ ...line, location: LOCATION }],
  });
  await post('Shipment', shipment.name);
  const draft = await write('draft_invoice_from_shipment', {
    shipment: shipment.name,
    date: day,
  });
  return {
    doc: { schemaName: SI, name: draft.name as string },
    sellAgain: async () =>
      post(
        SI,
        (
          await write('create_draft_sales_invoice', {
            party,
            date: day,
            items: [{ ...line, tax: 'VAT-10-OUT' }],
          })
        ).name
      ),
  };
}
const ask = async (doc: { schemaName: string; name: string }) =>
  (await write('request_approval', doc)).approval;

test('setup: goods in stock', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await write('create_location', { name: LOCATION });
  await write('create_party', { name: 'Nhà Cung Cấp', role: 'Supplier' });
  await write('create_item', {
    name: 'Ghế',
    for: 'Both',
    itemType: 'Product',
    trackItem: true,
    incomeAccount: accountName('5111'),
    rate: '1000000',
    tax: 'VAT-10-OUT',
  });
  const receipt = await write('create_draft_purchase_receipt', {
    party: 'Nhà Cung Cấp',
    date: '2026-01-02',
    items: [{ item: 'Ghế', quantity: 900, rate: '600000', location: LOCATION }],
  });
  await post('PurchaseReceipt', receipt.name);
  t.end();
});

test('a note that came after the page was read stops the approval', async (t) => {
  const g = await goods();
  const { id } = await ask(g.doc);
  const before = await page(id);
  t.notOk(before.maybeTwice, 'no warning on the page');
  await g.sellAgain();

  const stopped = await decide(id, { notesShown: before.notesShown }, true);
  t.deepEqual(why(stopped), CHANGED);
  t.equal(await statusOf(id), 'pending', 'nothing was recorded');
  t.match(
    JSON.stringify(stopped.payload),
    /notesShown/,
    'and a program reads how to go on'
  );

  const now = await page(id);
  t.ok(now.maybeTwice, 'read again, it says so');
  const done = await decide(id, { notesShown: now.notesShown }, true);
  t.equal(done.status, 200, 'and a customer may buy the same again');
  await write('submit_document', g.doc);

  // Sent again, by a page that didn't get the answer.
  const again = await decide(id, { notesShown: before.notesShown }, true);
  t.deepEqual(
    [again.status, again.payload.replayed],
    [200, true],
    'the same decision answers as it did'
  );
  t.end();
});

test('a note that has gone stops it too; a rejection never is', async (t) => {
  const g = await goods();
  const twin = await g.sellAgain();
  const { id } = await ask(g.doc);
  const before = await page(id);
  t.ok(before.maybeTwice);
  const cancel = await write('request_approval', {
    schemaName: SI,
    name: twin,
    action: 'cancel',
  });
  await decide(cancel.approval.id);
  await write('cancel_document', { schemaName: SI, name: twin });
  t.notOk((await page(id)).maybeTwice, 'the other invoice was cancelled');
  t.deepEqual(
    why(await decide(id, { notesShown: before.notesShown })),
    CHANGED
  );
  const no = await decide(id, {
    decision: 'reject',
    notesShown: before.notesShown,
  });
  t.equal(no.status, 200, 'rejecting works on any page');
  t.equal(await statusOf(id), 'rejected');
  t.end();
});

test('without a mark: a program as before, a page is read again', async (t) => {
  const g = await goods();
  const { id } = await ask(g.doc);
  const NOT_SHOWN = [409, 'CONFLICT', 'NOTES_NOT_SHOWN'];
  const old = await decide(id, {}, true);
  t.deepEqual(why(old), NOT_SHOWN);
  const said = String(old.payload.error?.message ?? old.payload.error);
  t.match(
    said,
    /Reload it in your browser .* Hãy tải lại trang trong trình duyệt/
  );
  t.notOk(/program|notesShown|Origin/.test(said), 'words for a person');
  t.match(
    details(old).forPrograms,
    /^A program sends the `notesShown`/,
    'and a program’s beside'
  );
  t.equal(await statusOf(id), 'pending');
  await g.sellAgain();
  t.equal((await decide(id)).status, 200, 'a program that sends none');

  const h = await goods();
  const other = await ask(h.doc);
  const delegate = { approverKind: 'delegate', approverId: 'delegate-1' };
  t.deepEqual(
    why(
      await decide(other.id, {
        ...delegate,
        notesShown: { own: '0123456789abcdef' },
      })
    ),
    CHANGED,
    'a Delegate that sends one is held to it'
  );
  t.deepEqual(
    why(await decide(other.id, delegate, true)),
    NOT_SHOWN,
    'decided for a Delegate on an old page: read again too'
  );
  t.equal(await statusOf(other.id), 'pending');
  t.equal((await decide(other.id, delegate)).status, 200, 'or as before');

  const bad = await decide(other.id, { notesShown: 'x' });
  t.equal(bad.status, 400, 'a mark in another form isn’t left out silently');
  t.end();
});

test('a batch names the documents whose notes changed, and only those', async (t) => {
  const [a, b, c] = [await goods(), await goods(), await goods()];
  await c.sellAgain();
  const { batch } = await write('request_batch_approval', {
    documents: [a.doc, b.doc, c.doc],
  });
  const before = await page(batch.id);
  const named = (m: Any) => m.documents.map((d: Any) => d.name);
  t.ok(named(before.notesShown).includes(c.doc.name));
  await b.sellAgain();

  const stopped = await decide(
    batch.id,
    { notesShown: before.notesShown },
    true
  );
  t.deepEqual(why(stopped), CHANGED);
  t.deepEqual(
    [details(stopped).documents, details(stopped).count, details(stopped).own],
    [[b.doc], 1, undefined]
  );
  t.equal(await statusOf(batch.id), 'pending');

  const agents = await read('get_batch_approval', {
    id: batch.id,
    checkCurrent: true,
  });
  const now = await page(batch.id);
  t.deepEqual(agents.notesShown, now.notesShown, 'the agent’s read has it too');
  t.notOk(
    (await read('get_batch_approval', { id: batch.id })).notesShown,
    'not one that only asks how it stands'
  );
  t.equal(
    (await decide(batch.id, { notesShown: now.notesShown }, true)).status,
    200
  );
  t.notOk((await page(batch.id)).notesShown, 'decided: no mark any more');
  t.end();
});

test('the mark has no time and no order in it', async (t) => {
  const g = await goods();
  await g.sellAgain();
  const h = await goods();
  await h.sellAgain();
  const { id } = await ask(g.doc);
  const { batch } = await write('request_batch_approval', {
    documents: [h.doc],
  });
  const marks = async () => [
    (await page(id)).notesShown,
    (await page(batch.id)).notesShown,
    (await read('get_approval', { id })).notesShown,
  ];
  const first = await marks();
  t.deepEqual(first[2], first[0], 'the agent’s and the page’s are one');
  t.deepEqual(await marks(), first, 'read twice');

  const Real = Date;
  for (const days of [1, 40]) {
    const later = () => Real.now() + days * 86_400_000;
    globalThis.Date = class extends Real {
      constructor(...args: Any[]) {
        if (args.length) super(...(args as [number]));
        else super(later());
      }
      static now() {
        return later();
      }
    } as Any;
    try {
      t.deepEqual(await marks(), first, `${days} days later`);
    } finally {
      globalThis.Date = Real;
    }
  }

  const view = {
    maybeTwice: { invoices: [{ name: 'A' }, { name: 'B', x: [1, 2] }] },
  };
  const turned = {
    maybeTwice: { invoices: [{ x: [2, 1], name: 'B' }, { name: 'A' }] },
    requestedAt: 'then',
    claimReceipts: null,
    needsPerson: undefined,
  };
  t.deepEqual(approvalMark(view as Any), approvalMark(turned as Any));
  t.notDeepEqual(
    approvalMark(view as Any),
    approvalMark({ maybeTwice: { invoices: [{ name: 'A' }] } } as Any)
  );
  t.deepEqual(approvalMark({ id: 'APR-1' } as Any), { own: '' }, 'no note');
  const both = { id: 'APR-1', maybeTwice: { count: 1 }, cantPost: { a: 1 } };
  t.deepEqual(
    approvalMark(both as Any).fields,
    ['cantPost', 'maybeTwice'],
    'which notes it is of'
  );
  t.end();
});

test('every field of a read is a note or it isn’t', async (t) => {
  const g = await goods();
  await g.sellAgain();
  const { id } = await ask(g.doc);
  const { batch } = await write('request_batch_approval', {
    documents: [g.doc],
  });
  const one = await approvalRead(fyo, (await getApproval(fyo, id))!);
  const all = await batchRead(fyo, (await getBatch(fyo, batch.id))!, {
    items: true,
    snapshots: true,
  });
  const unknown = (of: object, fields: object) =>
    Object.keys(of).filter((k) => !(k in fields));
  t.deepEqual(unknown(one, APPROVAL_FIELDS), []);
  t.deepEqual(unknown(all, BATCH_FIELDS), []);
  t.deepEqual(unknown(all.items![0], ITEM_FIELDS), []);

  // One that nobody has put in the lists counts as a note.
  t.notDeepEqual(
    approvalMark({ ...one, newNote: 'read me' } as Any),
    approvalMark(one)
  );
  t.notDeepEqual(
    batchMark({ ...all, newNotes: [{ ...g.doc, words: 'x' }] } as Any),
    batchMark(all)
  );
  t.end();
});

closeTestFyo(fyo, __filename);
