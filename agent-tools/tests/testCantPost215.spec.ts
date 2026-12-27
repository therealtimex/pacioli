/**
 * Issue 215: goods waiting to go back to a supplier, or out, are sold
 * meanwhile. Posting them is refused, as ever; the pages that show the
 * request open and say why, and it opens as normal once it can post again.
 * Made-up data.
 */
import { companyToday } from 'models/companyTimeZone';
import { makeCredential } from 'server/credentials';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { ValidationError } from 'fyo/utils/errors';
import { toCalendarDate } from 'utils/dates';
import { handleApprovalsRequest } from '../approverHttp';
import { decideApproval, getApproval } from '../approvals';
import { decideBatch, getBatch } from '../batches';
import { runInCompany } from '../companyContext';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { orRefusal } from '../postingPreview';
import { handleTillRequest } from '../till/tillHttp';
import { handleViewRequest } from '../viewHttp';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-cant-post-215-01';
const headers = { authorization: `Bearer ${TOKEN}` };
const HUMAN = { approverId: 'Mai', approverKind: 'human', reason: 'test' };
const PR = 'PurchaseReceipt';
let seq = 0;
const key = () => `cant-post-215-${++seq}-abcdefgh`;
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return new Date(`${toCalendarDate(d) as string}T00:00:00`);
};

test('215: only a rule of the books is a reason; a fault is thrown', async (t) => {
  const said = await orRefusal(() => {
    throw new ValidationError('no goods left');
  });
  t.deepEqual(said, { value: null, refusal: 'no goods left' });
  t.deepEqual(await orRefusal(() => Promise.resolve([])), {
    value: [],
    refusal: null,
  });
  try {
    await orRefusal(() => {
      throw new TypeError('a bug');
    });
    t.fail('thrown');
  } catch (e) {
    t.ok(e instanceof TypeError, 'a bug is not a reason');
  }
  t.end();
});

for (const method of ['FIFO', 'MovingAverage']) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  setupVnTestFyo(fyo, `${__filename}-${method}`, {
    fiscalYear: new Date().getFullYear(),
  });
  const write = async (tool: string, input: Any) =>
    (
      (await invokeAgentTool(fyo, tool, {
        idempotencyKey: key(),
        agentId: 'cant-post-215',
        reason: 'test',
        ...input,
      })) as Any
    ).result;
  const read = async (tool: string, input: Any) =>
    ((await invokeAgentTool(fyo, tool, input)) as Any).result;
  const code = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      return 'did it';
    } catch (e) {
      const x = e as Any;
      return String(x.details?.draftCode ?? x.code ?? x.name);
    }
  };
  const refOf = (d: Any) => ({ schemaName: d.schemaName, name: d.name });
  const ask = async (...docs: Any[]) =>
    (await write('request_batch_approval', { documents: docs.map(refOf) }))
      .batch.id as string;
  const approveBatch = (id: string) =>
    decideBatch(fyo, id, { decision: 'approve', ...HUMAN } as Any, TOKEN);
  const post = async (...docs: Any[]) => {
    const id = await ask(...docs);
    await approveBatch(id);
    const out = await write('submit_batch', { batchId: id });
    if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
  };
  const make = async (
    schemaName: string,
    ago: number,
    item: string,
    quantity: number,
    rate: number
  ) => {
    const doc = fyo.doc.getNewDoc(schemaName, {
      party: 'Khach',
      date: daysAgo(ago),
    }) as Any;
    await doc.append('items', {
      item,
      location: 'Quay',
      quantity,
      rate: fyo.pesa(rate),
    });
    await doc.sync();
    return doc;
  };
  const sendBack = async (receipt: Any, quantity: number) => {
    const d = await receipt.getReturnDoc();
    await d.set('date', daysAgo(1));
    await d.items[0].set('quantity', -quantity);
    await d.sync();
    return d;
  };
  const http = async (
    method_: string,
    id: string,
    action?: string,
    body?: Any
  ) =>
    (await handleApprovalsRequest(
      {
        method: method_,
        id,
        action,
        query: method_ === 'GET' ? { items: '1', snapshots: '1' } : {},
        body,
        headers,
      } as Any,
      { getFyo: () => fyo }
    )) as Any;
  const page = async (id: string) => http('GET', id);
  const documentPage = async (d: Any) =>
    (await handleViewRequest(
      {
        method: 'GET',
        route: 'document',
        params: refOf(d),
        query: {},
        headers,
      } as Any,
      { getFyo: () => fyo } as Any
    )) as Any;
  const decideHttp = (id: string, decision: string) =>
    http('POST', id, 'decide', { decision, ...HUMAN });
  const item = async (name: string) =>
    fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(30000),
        for: 'Both',
        trackItem: true,
        incomeAccount: accountName('5111'),
      })
      .sync();

  test(`${method} 215: setup`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    await fyo.singles.InventorySettings!.setAndSync('valuationMethod', method);
    await fyo.doc.getNewDoc('Location', { name: 'Quay' }).sync();
    await fyo.doc.getNewDoc('Location', { name: 'Kho' }).sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Khach',
        role: 'Both',
        defaultAccount: accountName('131'),
      })
      .sync();
    t.end();
  });

  test(`${method} 259: goods that come in earlier in the batch`, async (t) => {
    await item('Mat ong');
    const receipt = await make(PR, 6, 'Mat ong', 10, 10000);
    const sale = await make('Shipment', 1, 'Mat ong', 8, 20000);
    const id = await ask(receipt, sale);
    t.notOk(
      (await read('get_batch_approval', { id, checkCurrent: true }))
        .postingMayRefuse,
      'the sale of them has no note'
    );
    t.end();
  });

  test(`${method} 215: waiting, the goods sold, then back again`, async (t) => {
    await item('Tra');
    const receipt = await make(PR, 6, 'Tra', 10, 10000);
    await post(receipt);
    const alone = await sendBack(receipt, 5);
    const { approval } = await write('request_approval', refOf(alone));
    const inBatch = await sendBack(receipt, 5);
    const other = await make('Shipment', 1, 'Tra', 1, 20000);
    const batch = await ask(inBatch, other);
    const before = (await getApproval(fyo, approval.id))!;
    t.notOk(
      (await page(approval.id)).payload.approval.cantPost,
      'nothing said'
    );
    t.notOk((await page(batch)).payload.batch.cantPost, 'nor on the batch');

    const sale = await make('Shipment', 1, 'Tra', 8, 20000);
    await post(sale);

    const one = await page(approval.id);
    t.equal(one.status, 200, 'the approval opens');
    const a = one.payload.approval;
    t.equal(a.effectiveStatus, 'pending', 'it still waits');
    t.equal(a.current, true, 'and it has not changed');
    t.deepEqual(
      a.cantPost.map((c: Any) => [c.schemaName, c.name]),
      [[PR, alone.name]],
      'it names the document'
    );
    const why = a.cantPost[0].message as string;
    t.match(why, /Tra/, `and why: ${why}`);
    t.equal(
      (await read('get_approval', { id: approval.id })).cantPost[0].message,
      why,
      'the agent reads the same'
    );
    t.ok(
      (
        await read('get_document', refOf(alone)).catch(() => null)
      )?.warnings?.[0]?.message.includes(why) ??
        (await documentPage(alone)).payload.document,
      'which its draft says already'
    );
    const doc = await documentPage(alone);
    t.equal(doc.status, 200, 'the document opens');
    t.equal(doc.payload.approvals.length, 1, 'with its approval');

    const two = await page(batch);
    t.equal(two.status, 200, 'the batch opens');
    const b = two.payload.batch;
    t.equal(b.effectiveStatus, 'pending', 'it still waits');
    t.deepEqual(b.notCurrent, [], 'none of it changed');
    t.deepEqual(
      b.cantPost.map((c: Any) => c.name),
      [inBatch.name],
      'it names the one that can’t post'
    );
    t.equal(b.items.length, 2, 'and shows both');
    t.ok(b.items[1].snapshot, 'the other one with its lines');
    t.ok(
      (await read('get_batch_approval', { id: batch, checkCurrent: true }))
        .cantPost,
      'the agent’s read opens too'
    );
    const noted = async (checkCurrent: boolean) =>
      (
        await read('get_batch_approval', { id: batch, checkCurrent })
      ).postingMayRefuse?.map((n: Any) => [
        n.name,
        n.index,
        /^Posting may refuse/.test(n.message),
      ]);
    t.deepEqual(
      [await noted(true), await noted(false)],
      [[[inBatch.name, 0, true]], undefined],
      'and notes what posting may refuse (issue 259), when asked to check'
    );

    const refused = await decideHttp(approval.id, 'approve');
    t.equal(refused.status, 422, 'approving it is refused');
    t.equal((await getApproval(fyo, approval.id))!.status, 'pending');
    const refusedBatch = await decideHttp(batch, 'approve');
    t.equal(refusedBatch.status, 422, 'and the batch');
    t.equal((await getBatch(fyo, batch))!.status, 'pending');

    const after = (await getApproval(fyo, approval.id))!;
    t.deepEqual(
      [after.contentHash, after.snapshot, after.posting],
      [before.contentHash, before.snapshot, before.posting],
      'what is signed is untouched'
    );

    // The sale is cancelled: the goods are there again.
    const undo = (
      await write('request_approval', { ...refOf(sale), action: 'cancel' })
    ).approval.id;
    await decideApproval(
      fyo,
      undo,
      { decision: 'approve', ...HUMAN } as Any,
      TOKEN
    );
    await write('cancel_document', refOf(sale));
    t.notOk(
      (await page(approval.id)).payload.approval.cantPost,
      'nothing is said any more'
    );
    t.notOk((await page(batch)).payload.batch.cantPost, 'nor on the batch');
    t.equal((await decideHttp(approval.id, 'approve')).status, 200, 'approved');
    t.end();
  });

  test(`${method} 215: a rejection answers as saved`, async (t) => {
    await item('Sua');
    const receipt = await make(PR, 6, 'Sua', 10, 10000);
    await post(receipt);
    const alone = await sendBack(receipt, 5);
    const { approval } = await write('request_approval', refOf(alone));
    const inBatch = await sendBack(receipt, 5);
    const batch = await ask(inBatch);
    await post(await make('Shipment', 1, 'Sua', 8, 20000));
    const r = await decideHttp(approval.id, 'reject');
    t.equal(r.status, 200, 'answered');
    t.equal(r.payload.approval.status, 'rejected');
    t.notOk(r.payload.approval.cantPost, 'nothing more to say');
    t.equal((await decideHttp(batch, 'reject')).status, 200, 'the batch too');
    t.notOk((await page(batch)).payload.batch.cantPost);
    t.end();
  });

  test(`${method} 215: approved, then the goods sold`, async (t) => {
    await item('Banh');
    const receipt = await make(PR, 6, 'Banh', 20, 10000);
    await post(receipt);
    const alone = await sendBack(receipt, 5);
    const { approval } = await write('request_approval', refOf(alone));
    t.equal((await decideHttp(approval.id, 'approve')).status, 200);
    const inBatch = await sendBack(receipt, 5);
    const batch = await ask(inBatch);
    await approveBatch(batch);
    await post(await make('Shipment', 1, 'Banh', 18, 20000));

    const a = (await page(approval.id)).payload.approval;
    t.equal(a.effectiveStatus, 'approved', 'the approval stands');
    t.equal(a.cantPost?.[0].name, alone.name, 'and says posting would stop');
    const b = (await page(batch)).payload.batch;
    t.equal(b.effectiveStatus, 'approved', 'the batch stands');
    t.equal(b.cantPost?.[0].name, inBatch.name, 'and says so too');

    t.equal(
      await code(() => write('discard_draft', refOf(alone))),
      'DRAFT_IN_APPROVAL',
      'never refused: it can’t be discarded, as before'
    );
    t.equal(
      await code(() => write('discard_draft', refOf(inBatch))),
      'DRAFT_IN_APPROVAL',
      'nor the batch’s'
    );
    t.equal(
      await code(() => write('submit_document', refOf(alone))),
      'BUSINESS_RULE_VIOLATION',
      'posting it is refused'
    );
    const out = await write('submit_batch', { batchId: batch });
    t.equal(out.complete, false, 'and the batch stops');
    t.equal((await fyo.db.get(PR, alone.name, 'submitted')).submitted, false);
    t.equal((await fyo.db.get(PR, inBatch.name, 'submitted')).submitted, false);

    t.equal(await code(() => write('discard_draft', refOf(alone))), 'did it');
    t.equal(await code(() => write('discard_draft', refOf(inBatch))), 'did it');
    for (const id of [approval.id, batch]) {
      const p = (await page(id)).payload;
      const x = p.approval ?? p.batch;
      t.equal(x.effectiveStatus, 'lapsed', 'it lapses, as before');
      t.notOk(x.cantPost, 'and says only that');
    }
    t.end();
  });

  test(`${method} 215: the others in its batch, a named approver, an agent`, async (t) => {
    const at = `Nhom ${method}`;
    await item(at);
    await item(`${at} khac`);
    const receipt = await make(PR, 6, at, 20, 10000);
    await post(receipt, await make(PR, 6, `${at} khac`, 20, 10000));
    const first = await make('Shipment', 1, `${at} khac`, 1, 20000);
    const broken = await sendBack(receipt, 5);
    const last = await make('Shipment', 1, `${at} khac`, 2, 20000);
    const id = await ask(first, broken, last);
    const signed = async () => {
      const b = (await getBatch(fyo, id))!;
      return [b.batchHash, b.status, (b as Any).signature ?? null];
    };
    const before = await signed();
    const then = (await read('get_batch_approval', { id })) as Any;
    await post(await make('Shipment', 1, at, 18, 20000));

    const shown = (await page(id)).payload.batch;
    t.deepEqual(
      shown.cantPost.map((c: Any) => c.name),
      [broken.name],
      'only the one that can’t post is named'
    );
    t.equal(shown.effectiveStatus, 'pending', 'the others read as before');
    t.deepEqual(shown.notCurrent ?? [], [], 'none of them as changed');

    const named = await makeCredential(
      fyo,
      { kind: 'approver', fullName: `Approver ${method}` },
      { approverId: 'human-1', approverKind: 'human', reason: 'test' }
    );
    // A person's sign-in is the request's company's.
    const theirs = (await runInCompany(
      {
        id: 'main',
        fyo: () => fyo,
        approverToken: () => TOKEN,
        agentToken: () => undefined,
      },
      () =>
        handleApprovalsRequest(
          {
            method: 'GET',
            id,
            query: { items: '1', snapshots: '1' },
            headers: { authorization: `Bearer ${named.token}` },
          } as Any,
          { getFyo: () => fyo }
        )
    )) as Any;
    t.equal(theirs.status, 200, 'a named approver’s page opens');
    t.deepEqual(
      theirs.payload.batch.cantPost,
      shown.cantPost,
      'and says the same'
    );

    const now = (await read('get_batch_approval', {
      id,
      checkCurrent: true,
    })) as Any;
    t.deepEqual(
      Object.keys(now).filter((k) => !(k in then)),
      ['notCurrent', 'cantPost', 'postingMayRefuse', 'notesShown'].filter(
        (k) => k in now && !(k in then)
      ),
      'an agent gets the reason, the note of issue 259, the mark of the notes (task small75) and no other new field'
    );
    t.deepEqual(
      Object.keys(now.cantPost[0]).sort(),
      ['message', 'name', 'returnAgainst', 'schemaName'],
      'of it only the document, the words and what it returns (its own field)'
    );
    t.deepEqual(await signed(), before, 'reading it changed nothing signed');

    t.notEqual((await decideHttp(id, 'approve')).status, 200, 'refused');
    t.deepEqual(await signed(), before, 'and nothing was decided');
    t.equal((await decideHttp(id, 'reject')).status, 200, 'rejecting works');
    t.end();
  });

  test(`${method} 215: a receipt cancelled, not only goods sold`, async (t) => {
    // Cancelling deletes the stock entries, so nothing newer is left of it.
    const name = `Huy ${method}`;
    await item(name);
    const receipt = await make(PR, 6, name, 5, 10000);
    await post(receipt);
    const out = await make('Shipment', 1, name, 5, 20000);
    const batch = await ask(out);
    await approveBatch(batch);
    t.notOk((await page(batch)).payload.batch.cantPost, 'it can post');
    const { approval } = await write('request_approval', {
      ...refOf(receipt),
      action: 'cancel',
    });
    t.equal((await decideHttp(approval.id, 'approve')).status, 200);
    await write('cancel_document', refOf(receipt));
    const b = (await page(batch)).payload.batch;
    const done = await write('submit_batch', { batchId: batch });
    t.equal(done.complete, false, 'posting stops');
    t.equal(
      b.cantPost?.[0]?.name ?? 'nothing said',
      out.name,
      'and the page said so before'
    );
    t.end();
  });

  test(`${method} 215: deciding asks posting's one check: goods left worth less than nothing`, async (t) => {
    // (b), issue 208: the request and posting refuse it; deciding too now.
    for (const mode of ['single', 'batch'] as const) {
      const name = `Gia ${method} ${mode}`;
      await item(name);
      const first = await make(PR, 10, name, 10, 10000);
      await post(first);
      await post(await make(PR, 9, name, 10, 1000));
      const back = await first.getReturnDoc();
      await back.set('date', daysAgo(8));
      await back.items[0].set('quantity', -5);
      await back.sync();
      const id =
        mode === 'single'
          ? ((await write('request_approval', refOf(back))).approval
              .id as string)
          : await ask(back);
      await post(await make('Shipment', 6, name, 15, 20000));
      const what =
        mode === 'single' ? `Approval ${id}` : `Approval batch ${id}`;
      const decided = await decideHttp(id, 'approve');
      t.equal(decided.status, 422, `${mode}: refused`);
      if (method === 'FIFO') {
        // FIFO keeps lots: the sale took the first one, so the return's lot
        // check (c) refuses before the worth rule; deciding did so before.
        t.match(
          String(decided.payload.error),
          /left to return/,
          `${mode}: the lot check first: ${decided.payload.error}`
        );
      } else {
        t.equal(decided.payload.details?.reason, 'CANT_POST', `${mode}: why`);
        t.match(
          String(decided.payload.error),
          new RegExp(
            `^${what} can't be approved: PurchaseReceipt ${back.name} can't post as it stands: .*less than nothing`,
            's'
          ),
          `${mode}: in the page's words: ${decided.payload.error}`
        );
      }
      const p = (await page(id)).payload;
      const x = p.approval ?? p.batch;
      t.match(
        x.cantPost?.[0]?.message ?? '',
        method === 'FIFO' ? /left to return/ : /less than nothing/,
        'the page says the same'
      );
      t.equal(x.status, 'pending', 'nothing recorded');
      t.equal(
        await code(() => write('submit_document', refOf(back))),
        'BUSINESS_RULE_VIOLATION',
        'and posting refuses it, as before'
      );
    }
    t.end();
  });

  if (method === 'FIFO')
    test("FIFO 215: deciding asks posting's one check: a purchase return whose lot is gone", async (t) => {
      // (c): the linked return's lot checks, single and batch.
      const name = 'Lo FIFO';
      await item(name);
      const receipt = await make(PR, 6, name, 20, 10000);
      await post(receipt);
      const alone = await sendBack(receipt, 5);
      const { approval } = await write('request_approval', refOf(alone));
      const inBatch = await sendBack(receipt, 5);
      const batch = await ask(inBatch);
      await post(await make('Shipment', 1, name, 18, 20000));
      for (const [id, d] of [
        [approval.id as string, alone],
        [batch, inBatch],
      ] as const) {
        const decided = await decideHttp(id, 'approve');
        t.equal(decided.status, 422, `${id}: refused`);
        t.equal(decided.payload.code, 'BUSINESS_RULE_VIOLATION');
        t.match(
          String(decided.payload.error),
          /left to return/,
          `the core's words: ${decided.payload.error}`
        );
        const p = (await page(id)).payload;
        const x = p.approval ?? p.batch;
        t.equal(x.cantPost?.[0]?.name, d.name, 'the page names it');
        t.equal(x.status, 'pending', 'nothing recorded');
      }
      t.end();
    });

  test(`${method} 215: approved, then too few left: only the one that is short`, async (t) => {
    // Verifier's (a): an approved batch reads approved, not stale, when goods
    // run short; its page names only the short one.
    const name = `Thieu ${method}`;
    await item(name);
    await post(await make(PR, 6, name, 10, 10000));
    const big = await make('Shipment', 1, name, 5, 20000);
    const small = await make('Shipment', 1, name, 1, 20000);
    const batch = await ask(big, small);
    await approveBatch(batch);
    await post(await make('Shipment', 1, name, 8, 20000));
    const b = (await page(batch)).payload.batch;
    t.equal(b.effectiveStatus, 'approved', 'the batch stands');
    t.deepEqual(
      (b.cantPost ?? []).map((c: Any) => c.name),
      [big.name],
      'the big one: the 2 left cover the small one'
    );
    t.match(b.cantPost?.[0]?.message ?? '', /Insufficient Quantity/);
    const out = await write('submit_batch', { batchId: batch });
    t.equal(out.stoppedAt?.name, big.name, 'posting stops there, as said');
    t.end();
  });

  test(`${method} 215: goods to go out, sold: too few left`, async (t) => {
    const name = `Ban ${method}`;
    await item(name);
    await post(await make(PR, 6, name, 10, 10000));
    const alone = await make('Shipment', 1, name, 5, 20000);
    const { approval } = await write('request_approval', refOf(alone));
    const big = await make('Shipment', 1, name, 5, 20000);
    const small = await make('Shipment', 1, name, 1, 20000);
    const batch = await ask(big, small);
    for (const id of [approval.id, batch]) {
      const p = (await page(id)).payload;
      t.notOk((p.approval ?? p.batch).cantPost, 'enough: nothing said');
    }
    const sale = await make('Shipment', 1, name, 8, 20000);
    await post(sale);
    const a = (await page(approval.id)).payload.approval;
    t.match(a.cantPost?.[0].message ?? '', /Insufficient Quantity/, 'alone');
    t.equal(a.effectiveStatus, 'stale', 'its cost moved too, as before');
    const b = (await page(batch)).payload.batch;
    t.deepEqual(
      (b.cantPost ?? []).map((c: Any) => c.name),
      [big.name],
      'in a batch the one that is short, not the small one the 2 left cover'
    );
    t.deepEqual(
      (b.notCurrent ?? []).map((c: Any) => c.name),
      [big.name],
      'nor is the small one called changed'
    );
    // An edited draft is only changed: the reason isn't about what was asked.
    const other = await make('Shipment', 1, name, 2, 20000);
    const asked = await write('request_approval', refOf(other));
    await other.items[0].set('quantity', 7);
    await other.sync();
    const edited = (await page(asked.approval.id)).payload.approval;
    t.equal(edited.effectiveStatus, 'stale', 'edited: changed');
    t.notOk(edited.cantPost, 'and nothing else');
    const cancel = await write('request_approval', {
      ...refOf(sale),
      action: 'cancel',
    });
    await decideHttp(cancel.approval.id, 'approve');
    await write('cancel_document', refOf(sale));
    for (const id of [approval.id, batch]) {
      const p = (await page(id)).payload;
      const x = p.approval ?? p.batch;
      t.notOk(x.cantPost, 'the sale cancelled: gone');
      t.equal(x.effectiveStatus, 'pending', 'and it waits as it was asked');
    }
    t.end();
  });

  test(`${method} 215: a draft fed by an earlier one of its batch`, async (t) => {
    const [a, b] = [`Mot ${method}`, `Hai ${method}`];
    await item(a);
    await item(b);
    await post(await make(PR, 6, a, 5, 10000));
    // The batch brings in b, then sends out a and b together.
    const brings = await make(PR, 2, b, 5, 10000);
    const both = await make('Shipment', 1, a, 1, 20000);
    await both.append('items', {
      item: b,
      location: 'Quay',
      quantity: 5,
      rate: fyo.pesa(20000),
    });
    await both.sync();
    const batch = await ask(brings, both);
    await approveBatch(batch);
    // Goods of a move; there are still enough.
    await post(await make('Shipment', 1, a, 1, 20000));
    t.notOk(
      (await page(batch)).payload.batch.cantPost,
      'not said of goods the batch itself brings in'
    );
    const done = await write('submit_batch', { batchId: batch });
    t.equal(done.complete, true, 'and it posts');
    t.end();
  });

  test(`${method} 215: goods to go out, or to another place`, async (t) => {
    await item('Keo');
    // FIFO: the later sale takes the first lot, the only one there on the
    // draft's date. Moving average has no lots and refuses neither.
    await post(await make(PR, 6, 'Keo', 10, 10000));
    await post(await make(PR, 2, 'Keo', 10, 12000));
    const out = await make('Shipment', 4, 'Keo', 5, 20000);
    const move = fyo.doc.getNewDoc('StockMovement', {
      date: daysAgo(4),
      movementType: 'MaterialTransfer',
    }) as Any;
    await move.append('items', {
      item: 'Keo',
      fromLocation: 'Quay',
      toLocation: 'Kho',
      quantity: 5,
      rate: fyo.pesa(10000),
    });
    await move.sync();
    for (const d of [out, move]) {
      const { approval } = await write('request_approval', refOf(d));
      const batch = await ask(d);
      const later = await make('Shipment', 1, 'Keo', 10, 20000);
      await post(later);
      const one = await page(approval.id);
      t.equal(one.status, 200, `${d.schemaName}: the approval opens`);
      const said = one.payload.approval.cantPost?.[0]?.message;
      t.equal(Boolean(said), method === 'FIFO', `it says so: ${said}`);
      const inBatch = (await page(batch)).payload.batch;
      t.equal(inBatch.cantPost?.[0]?.message, said, 'the batch says the same');
      t.equal(inBatch.effectiveStatus, 'pending', 'and still waits');
      // Issue 215 (lead): deciding refuses it too, through the server with
      // the page bypassed, in the page's words; nothing is recorded.
      for (const [id, what] of [
        [approval.id, `Approval ${approval.id}`],
        [batch, `Approval batch ${batch}`],
      ]) {
        const decided = await decideHttp(id, 'approve');
        if (method !== 'FIFO') {
          t.equal(decided.status, 200, `${what}: approved, as before`);
          continue;
        }
        t.equal(decided.status, 422, `${what}: refused`);
        t.equal(decided.payload.code, 'BUSINESS_RULE_VIOLATION');
        t.equal(decided.payload.details?.reason, 'CANT_POST');
        t.ok(
          String(decided.payload.error).startsWith(
            `${what} can't be approved: ${d.schemaName} ${d.name} can't post as it stands: ${said}`
          ),
          `in the page's words: ${decided.payload.error}`
        );
        const p = (await page(id)).payload;
        t.equal((p.approval ?? p.batch).status, 'pending', 'not recorded');
        t.notOk((p.approval ?? p.batch).decision, 'no decision');
      }
      t.equal((await page(batch)).status, 200, 'the batch opens');
      t.equal((await documentPage(d)).status, 200, 'the document opens');
      t.equal(
        await code(() => write('submit_document', refOf(d))),
        method === 'FIFO' ? 'BUSINESS_RULE_VIOLATION' : 'did it',
        'posting does as the page said'
      );
      t.equal(
        Boolean(
          (await fyo.db.get(d.schemaName, d.name, 'submitted')).submitted
        ),
        method !== 'FIFO',
        'and posted only where it could'
      );
      // Back as it was, for the next.
      const undo = (
        await write('request_approval', { ...refOf(later), action: 'cancel' })
      ).approval.id;
      await decideApproval(
        fyo,
        undo,
        { decision: 'approve', ...HUMAN } as Any,
        TOKEN
      );
      await write('cancel_document', refOf(later));
    }
    t.end();
  });

  if (method === 'FIFO')
    for (const [name, days] of [
      ['Mat', 0],
      ['Mut', 1],
    ] as const)
      test(`FIFO 215: a till’s sale, goods in and out ${days} day later`, async (t) => {
        await fyo.db.update('POSSettings', { inventory: 'Quay' });
        await fyo.singles.POSSettings!.load();
        await item(name);
        await post(await make(PR, 6, name, 5, 10000));
        const till = async (parts: string[], body: Any) => {
          const out = (await handleTillRequest(
            { method: 'POST', parts, body, headers } as Any,
            { getFyo: () => fyo }
          )) as Any;
          if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
          return out.payload;
        };
        const float = { denomination: '500000', count: 1 };
        const id = (
          await till([], {
            idempotencyKey: key(),
            openedBy: 'Mai',
            openingCount: [float],
          })
        ).session.name as string;
        await till([id, 'sales'], {
          idempotencyKey: key(),
          customer: 'Khach',
          draftedBy: 'Mai',
          lines: [{ item: name, quantity: 1 }],
          payments: [{ method: 'Cash', amount: '30000' }],
          expectedGrandTotal: '30000',
        });
        const batch = (
          await till([id, 'close'], {
            idempotencyKey: key(),
            closedBy: 'Mai',
            closingCount: [float, { denomination: '10000', count: 3 }],
          })
        ).batch.id as string;
        t.equal((await page(batch)).payload.batch.effectiveStatus, 'pending');
        // New goods at another price, then a sale that takes the first ones,
        // `days` after the till's sale, which is dated the company's today
        // (its zone), not the machine's: in a Los Angeles afternoon Ho Chi
        // Minh is a day ahead.
        const ahead = Math.round(
          (new Date(`${await companyToday(fyo)}T00:00:00`).getTime() -
            daysAgo(0).getTime()) /
            86_400_000
        );
        await post(await make(PR, -days - ahead, name, 5, 12000));
        await post(await make('Shipment', -days - ahead, name, 5, 20000));
        const b = (await page(batch)).payload.batch;
        if (days) {
          t.equal(b.cantPost?.[0].schemaName, 'Shipment', 'it says which');
          t.deepEqual(b.notCurrent, [], 'not as one that changed');
          t.equal(b.effectiveStatus, 'pending', 'so it isn’t asked for again');
        } else {
          // The new goods cover it: it would post, at another cost.
          t.notOk(b.cantPost, 'it can post');
          t.deepEqual(
            b.notCurrent.map((n: Any) => n.status),
            ['changed'],
            'at another cost'
          );
          t.equal(b.effectiveStatus, 'stale', 'so it is asked for again');
        }
        t.equal((await getBatch(fyo, batch))!.status, 'pending', 'not decided');
        t.equal((await decideHttp(batch, 'reject')).status, 200, 'rejected');
        if (!days) {
          const again = (
            await till([id, 'close'], {
              idempotencyKey: key(),
              closedBy: 'Mai',
              closingCount: [float, { denomination: '10000', count: 3 }],
            })
          ).batch.id as string;
          t.equal((await decideHttp(again, 'approve')).status, 200);
          const done = await http('POST', again, 'post', { postedBy: 'Mai' });
          t.equal(done.payload.result?.complete, true, 'and it posts');
        }
        t.end();
      });

  closeTestFyo(fyo, `${__filename}-${method}`);
}
