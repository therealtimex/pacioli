/**
 * Issue 457: an approval signs which batch of the goods a line is for, on a
 * sale, a bill, a credit note and a debit note.
 *
 * - Only when set: a line without one is signed as before, to the letter.
 * - Set, changed or taken off after the request: out of date, alone and in a
 *   batch of approvals, and the page and the refusal say so.
 * - A request stored before batches were signed is asked for once more when
 *   the document has one, and stays valid when it has none. A document posted
 *   under it is read as before, and can be cancelled.
 *
 * A synthetic Vietnamese company; all names and figures are made up (rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { contentHashOf, postingContent } from 'models/posting/postingContent';
import test from 'tape';
import {
  contentMatches,
  decideApproval,
  describeApproval,
  getApproval,
  postedContentMatches,
} from '../approvals';
import { decideBatch, describeBatch, getBatch, sourceHashOf } from '../batches';
import { outOfDateOnly } from '../approverHttp';
import { takenBackWords } from '../lastDecision';
import { approvalsPostingGate } from '../postingGate';
import { postedWith } from '../tools/invoices';
import { staleCauseWords, whyStale } from '../staleCause';
import { knexOf } from './dbFailures';
import { closeAll, TOKEN } from './vatCompany287';
import { day, goods } from './vatGoods287';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const SI = 'SalesInvoice';
const PI = 'PurchaseInvoice';
const KINDS = ['sale', 'bill', 'credit note', 'debit note'] as const;
type Kind = typeof KINDS[number];
const typeOf = (kind: Kind) =>
  kind === 'sale' || kind === 'credit note' ? SI : PI;
const YES = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const ITEM = 'Trà mẫu';
const PLAIN = 'Chén mẫu';
const NEW = 'ASKED_BEFORE_GOODS_BATCH';

const refusal = async (run: () => Promise<unknown>): Promise<Any> => {
  try {
    await run();
  } catch (e) {
    return e;
  }
  return { code: 'done', message: '', details: {} };
};

/** A company with the gate; what comes before the case posts without it. */
async function company() {
  let isOpen = true;
  const gate = {
    ...approvalsPostingGate,
    check: (request: Any, fyo: Any) =>
      isOpen
        ? Promise.resolve({ allow: true, ref: 'setup' })
        : approvalsPostingGate.check(request, fyo),
  };
  const g: Any = await goods('FIFO', 'tt133', gate as Any);
  const { fyo } = g;
  const settings = await fyo.doc.getDoc('InventorySettings');
  await settings.setAndSync({ enableBatches: true });
  for (const [name, hasBatch] of [
    [ITEM, true],
    [PLAIN, false],
  ])
    await fyo.doc
      .getNewDoc('Item', {
        ...{ name, hasBatch, rate: 100000, for: 'Both', trackItem: true },
        incomeAccount: g.acc('5111'),
      })
      .sync();
  for (const name of ['L1', 'L2'])
    await fyo.doc.getNewDoc('Batch', { name, item: ITEM }).sync();

  await g.post(
    'PurchaseReceipt',
    { party: 'NCC', date: day('2026-11-01') },
    [
      ...['L1', 'L2'].map((batch) => ({ item: ITEM, batch })),
      { item: PLAIN },
    ].map((l) => ({ ...l, quantity: 50, rate: 60000, location: g.location }))
  );

  /** A draft: goods without batches, and (unless `null`) a line of L1. */
  const draft = async (kind: Kind, batch: string | null = 'L1') => {
    isOpen = true;
    const type = typeOf(kind);
    const isSale = type === SI;
    const rate = 100000;
    const account = g.acc(isSale ? '5111' : '6422');
    const doc = fyo.doc.getNewDoc(type, {
      party: isSale ? 'KH' : 'NCC',
      date: day('2026-11-02'),
      account: g.acc(isSale ? '131' : '331'),
    });
    await doc.append('items', { item: PLAIN, quantity: 1, rate, account });
    if (batch)
      await doc.append('items', {
        ...{ item: ITEM, batch, quantity: 2, rate, account },
      });
    await doc.sync();
    let name = doc.name as string;
    if (kind === 'credit note' || kind === 'debit note') {
      await doc.submit();
      const note = await g.write('create_draft_credit_note', {
        ...{ invoiceType: type, invoice: name, returnReason: 'Hàng lỗi' },
        date: '2026-11-04',
      });
      name = note.name;
    }
    isOpen = false;
    return { schemaName: type, name };
  };
  type Of = { schemaName: string; name: string };
  const load = (of: Of): Promise<Any> =>
    fyo.doc.getDoc(of.schemaName, of.name, { skipDocumentCache: true });
  const set = async (of: Of, batch: string) => {
    await new Promise((r) => setTimeout(r, 5));
    const doc = await load(of);
    const row = doc.items.find((r: Any) => r.item === ITEM);
    await row.set('batch', batch);
    await doc.sync();
  };
  const ask = async (of: Of, action = 'submit') =>
    (await g.write('request_approval', { ...of, action })).approval
      .id as string;
  const page = async (id: string) =>
    (await describeApproval(fyo, (await getApproval(fyo, id)) as Any)) as Any;
  const approve = (id: string) => decideApproval(fyo, id, YES, TOKEN);
  const submit = (of: Of) => g.write('submit_document', of);

  /** What `run` asks for and signs is as in v0.4.89: no batch is seen. */
  const before = async <T>(of: Of, run: () => Promise<T>): Promise<T> => {
    const knex: Any = await knexOf(fyo);
    // Of its invoice too: a credit note is read with it.
    const rows = () => knex(`${of.schemaName}Item`);
    const had = (await rows().whereNotNull('batch')) as {
      name: string;
      parent: string;
      batch: string;
    }[];
    const put = async (batchOf: (batch: string) => string | null) => {
      for (const { name, parent, batch } of had) {
        await rows()
          .where({ name })
          .update({ batch: batchOf(batch) });
        fyo.doc.removeFromCache(of.schemaName, parent);
      }
      // Else posting it would be refused for want of a batch.
      const hasBatch = !!batchOf('any');
      await knex('Item').where({ name: ITEM }).update({ hasBatch });
      fyo.doc.removeFromCache('Item', ITEM);
    };
    await put(() => null);
    try {
      return await run();
    } finally {
      await put((batch) => batch);
    }
  };
  /** Posts by the core alone, as a call does that is cut off right after. */
  const postOnly = async (of: Of) => {
    isOpen = true;
    await (await load(of)).submit();
    isOpen = false;
  };

  /** Makes a used request what v0.4.89 stored: no batch in it. */
  const asBefore = async (table: string, id: string) => {
    const knex: Any = await knexOf(fyo);
    const row = await knex(table).where({ name: id }).first();
    const snapshot = JSON.parse(row.snapshot);
    for (const line of (snapshot.document ?? snapshot).items) delete line.batch;
    await knex(table)
      .where({ name: id })
      .update({
        snapshot: JSON.stringify(snapshot),
        contentHash: contentHashOf(snapshot),
      });
  };
  const does = { draft, load, set, ask, page, approve, submit };
  return { g, fyo, ...does, before, postOnly, asBefore };
}

for (const kind of KINDS) {
  test(`${kind}: the batch is signed, only where there is one`, async (t) => {
    const c = await company();
    const of = await c.draft(kind);
    const { snapshot } = await c.page(await c.ask(of));
    const lines = snapshot.items as Any[];
    t.equal(lines.find((l) => l.item === ITEM).batch, 'L1', 'the batch');
    t.notOk('batch' in lines.find((l) => l.item === PLAIN), 'none: no field');
    await closeAll();
  });

  test(`${kind}: another batch after the request: out of date`, async (t) => {
    const c = await company();
    for (const approved of [false, true]) {
      const what = approved ? 'approved' : 'waiting';
      const cause = 'GOODS_BATCH_CHANGED';
      const of = await c.draft(kind);
      const id = await c.ask(of);
      t.equal((await c.page(id)).current, true, `${what}: current at first`);
      if (approved) await c.approve(id);
      await c.set(of, 'L2');
      const seen = await c.page(id);
      t.deepEqual(
        [seen.current, seen.staleCause],
        [false, cause],
        `${what}: its page says why`
      );
      const e = await refusal(() => (approved ? c.submit(of) : c.approve(id)));
      t.equal(e.code, 'APPROVAL_STALE', `${what}: refused`);
      t.ok(e.message.includes(staleCauseWords(cause)), e.message);
      t.notOk((await c.load(of)).submitted, `${what}: nothing posted`);
    }
    await closeAll();
  });

  test(`${kind}: more than the batch changed: no cause`, async (t) => {
    const c = await company();
    const of = await c.draft(kind);
    const id = await c.ask(of);
    await c.set(of, 'L2');
    const doc = await c.load(of);
    await doc.setAndSync({ date: day('2026-11-05') });
    const seen = await c.page(id);
    t.deepEqual([seen.current, seen.staleCause], [false, undefined]);
    await closeAll();
  });

  test(`${kind}: requests from before batches were signed`, async (t) => {
    const c = await company();
    for (const approved of [false, true]) {
      const what = approved ? 'approved' : 'waiting';
      const of = await c.draft(kind);
      const id = await c.before(of, async () => {
        const asked = await c.ask(of);
        if (approved) await c.approve(asked);
        return asked;
      });
      t.equal((await c.page(id)).staleCause, NEW, `${what}: says why`);
      const e = await refusal(() => (approved ? c.submit(of) : c.approve(id)));
      t.equal(e.code, 'APPROVAL_STALE', `${what}: asked for again`);
      t.ok(e.message.includes(staleCauseWords(NEW)), e.message);
      await c.approve(await c.ask(of));
      t.equal((await refusal(() => c.submit(of))).code, 'done', 'it posts');
    }
    // One in a batch of approvals, beside one without batches of goods.
    const [a, b] = [await c.draft(kind), await c.draft(kind, null)];
    const batch = await c.before(a, async () => {
      const asked = await c.g.write('request_batch_approval', {
        documents: [a, b],
      });
      await decideBatch(c.fyo, asked.batch.id, YES, TOKEN);
      return asked.batch;
    });
    // Its rows had their batch then too: nobody edited the draft since.
    await ((await knexOf(c.fyo)) as Any)('AgentApprovalBatchItem')
      .where({ batch: batch.id, referenceName: a.name })
      .update({ sourceHash: await sourceHashOf(c.fyo, a.schemaName, a.name) });
    const seen = (await describeBatch(
      c.fyo,
      (await getBatch(c.fyo, batch.id)) as Any,
      { checkCurrent: true }
    )) as Any;
    t.deepEqual(seen.staleCauses, [{ ...a, cause: NEW }], 'the page names it');
    const e = await refusal(() => c.submit(a));
    t.equal(e.code, 'APPROVAL_STALE', 'in a batch of approvals: refused');
    t.equal((await refusal(() => c.submit(b))).code, 'done', 'the other posts');
    // It posts other amounts now, too: that is said once.
    const mine = async () =>
      ((await knexOf(c.fyo)) as Any)('AgentApprovalBatchItem').where({
        ...{ batch: batch.id, referenceName: a.name },
      });
    const [{ posting, snapshot }] = await mine();
    const other = (lines: Any[]) =>
      lines.map((l) => ({
        ...l,
        ...(Number(l.debit) ? { debit: '7' } : { credit: '7' }),
      }));
    const asked = JSON.parse(snapshot);
    const content = asked.document ?? asked;
    if (content.posting) content.posting = other(content.posting);
    await ((await knexOf(c.fyo)) as Any)('AgentApprovalBatchItem')
      .where({ batch: batch.id, referenceName: a.name })
      .update({
        posting: JSON.stringify(other(JSON.parse(posting))),
        snapshot: JSON.stringify(asked),
      });
    const { message } = await refusal(() => c.submit(a));
    t.equal(message.match(/posts differently/g)?.length, 1, message);
    await closeAll();
  });

  test(`${kind}: a posting cut off before the update, finished after it`, async (t) => {
    const c = await company();
    const knex: Any = await knexOf(c.fyo);
    /** As it is when the program stops between the posting and its end. */
    const cutOff = async (table: string, id: string, key: string) => {
      await c.asBefore(table, id);
      await knex(table)
        .where({ name: id })
        .update({ consumedAt: null, consumedBy: null, consumedByKey: null });
      const cut = await knex('AgentToolCall')
        .where({ name: key })
        .update({ status: 'pending', response: null, bootId: 'before' });
      t.equal(cut, 1, 'the call is kept, unfinished');
    };
    const of = await c.draft(kind);
    const id = await c.ask(of);
    await c.approve(id);
    const again = { ...of, idempotencyKey: 'cut-off-single' };
    await c.g.write('submit_document', again);
    await cutOff('AgentApproval', id, again.idempotencyKey);
    t.equal(
      (await refusal(() => c.g.write('submit_document', again))).code,
      'done',
      'alone: the same call finishes'
    );
    t.ok((await getApproval(c.fyo, id))?.consumedAt, 'its approval is used');

    const inBatch = await c.draft(kind);
    const batchId = await c.before(inBatch, async () => {
      const asked = await c.g.write('request_batch_approval', {
        documents: [inBatch],
      });
      await decideBatch(c.fyo, asked.batch.id, YES, TOKEN);
      return asked.batch.id as string;
    });
    await c.postOnly(inBatch);
    await c.g.write('submit_batch', { batchId });
    const used = await knex('AgentApprovalBatchItem')
      .where({ batch: batchId })
      .first();
    t.ok(used.consumedAt, 'in a batch of approvals: posted by it');
    await closeAll();
  });

  test(`${kind}: such a request, unused, is never what a later one posted`, async (t) => {
    const c = await company();
    const knex: Any = await knexOf(c.fyo);
    const key = 'cut-off-later';
    // The old request, and the later one: in a batch of approvals, or alone.
    for (const [at, [inBatch, isMineIn]] of [
      [false, false],
      [true, false],
      [false, true],
    ].entries()) {
      const what = `${inBatch ? 'in a batch' : 'alone'}, ${at + 1}`;
      const of = await c.draft(kind);
      const askIn = async (isIn: boolean) => {
        if (!isIn) return c.ask(of);
        const { batch } = await c.g.write('request_batch_approval', {
          documents: [of],
        });
        return batch.id as string;
      };
      const old = await c.before(of, async () => {
        const id = await askIn(inBatch);
        if (inBatch) await decideBatch(c.fyo, id, YES, TOKEN);
        else await c.approve(id);
        return id;
      });
      const mine = await askIn(isMineIn);
      if (isMineIn) await decideBatch(c.fyo, mine, YES, TOKEN);
      else await c.approve(mine);
      const call = { ...of, idempotencyKey: `${key}-${at + 1}` };
      await c.g.write('submit_document', call);
      const [table, its] = isMineIn
        ? ['AgentApprovalBatchItem', { batch: mine }]
        : ['AgentApproval', { name: mine }];
      await knex(table)
        .where(its)
        .update({ consumedAt: null, consumedBy: null, consumedByKey: null });
      await knex('AgentToolCall')
        .where({ name: call.idempotencyKey })
        .update({ status: 'pending', response: null, bootId: 'before' });
      if (inBatch) {
        const { postedElsewhere } = await c.g.write('submit_batch', {
          batchId: old,
        });
        t.deepEqual(
          postedElsewhere,
          [{ ...of, approvalId: null }],
          'its batch did not post it, before the other one is marked'
        );
      }
      await c.g.write('submit_document', call);
      const used = await knex(table).where(its).first();
      t.ok(used.consumedAt, `${what}: its own`);
      const usedOld = inBatch
        ? await knex('AgentApprovalBatchItem').where({ batch: old }).first()
        : await getApproval(c.fyo, old);
      t.notOk(usedOld.consumedAt, `${what}: the old one stays unused`);
      t.equal(
        await postedWith(c.fyo, await c.load(of), 'another call'),
        null,
        `${what}: another call posted nothing`
      );
      if (!inBatch) continue;
      const out = await c.g.write('submit_batch', { batchId: old });
      t.deepEqual(
        out.postedElsewhere,
        [{ ...of, approvalId: mine }],
        'its batch says under which it posted'
      );
    }
    await closeAll();
  });

  test(`${kind}: a cancel cut off before the update, finished after it`, async (t) => {
    const c = await company();
    const knex: Any = await knexOf(c.fyo);
    const of = await c.draft(kind);
    await c.approve(await c.ask(of));
    await c.submit(of);
    const call = { ...of, idempotencyKey: 'cut-off-cancel' };
    const id = await c.before(of, async () => {
      const asked = await c.ask(of, 'cancel');
      await c.approve(asked);
      await c.g.write('cancel_document', call);
      return asked;
    });
    await knex('AgentApproval')
      .where({ name: id })
      .update({ consumedAt: null, consumedBy: null, consumedByKey: null });
    await knex('AgentToolCall')
      .where({ name: call.idempotencyKey })
      .update({ status: 'pending', response: null, bootId: 'before' });
    const e = await refusal(() => c.g.write('cancel_document', call));
    t.equal(e.code, 'done', `the same call finishes ${String(e.message)}`);
    t.ok((await getApproval(c.fyo, id))?.consumedAt, 'its approval is used');
    await closeAll();
  });

  test(`${kind}: rejected for its batch: the page names both`, async (t) => {
    const c = await company();
    const reject = (id: string) =>
      decideApproval(
        c.fyo,
        id,
        { ...YES, decision: 'reject', reason: 'the wrong batch' },
        TOKEN
      );
    const quantity = kind.endsWith('note') ? '-2' : '2';
    const units = (batch: string, q: string | null = quantity) => ({
      ...{ item: ITEM, batch, quantity: q },
    });
    /** Rejected, then asked for again: what changed, as the page has it. */
    const again = async (
      of: Any,
      id: string,
      change: () => Promise<unknown>,
      isSame = true
    ) => {
      await reject(id);
      await change();
      const next = await c.ask(of);
      const seen = await c.page(next);
      t.equal(!!seen.needsPerson, isSame, 'as before: who may decide');
      const rejection = (await getApproval(c.fyo, id)) as Any;
      const now = (await getApproval(c.fyo, next)) as Any;
      const words = await takenBackWords(
        ...([c.fyo, now, { by: id, why: 'NEEDS_PERSON' }, rejection] as const)
      );
      return { next, words, changed: seen.rejectedBefore.last[0].changed };
    };
    const of = await c.draft(kind);
    const first = await again(of, await c.ask(of), () => c.set(of, 'L2'));
    t.deepEqual(first.changed, {
      batches: { was: [units('L1')], now: [units('L2')] },
    });
    t.match(first.words, /only which batch of the goods a line is for has ch/);
    const same = await again(of, first.next, async () => {
      const doc = await c.load(of);
      const row = doc.items.find((r: Any) => r.item === PLAIN);
      await row.set('description', 'other words');
      await doc.sync();
    });
    t.deepEqual(same.changed, {}, 'the batch stays: nothing is named');
    t.match(same.words, /nothing that Pacioli compares .* changed since/);

    const old = await c.draft(kind);
    const id = await c.before(old, () => c.ask(old));
    const now = await again(old, id, () => c.set(old, 'L2'));
    t.deepEqual(
      now.changed,
      { batches: { was: [], now: [units('L2')], notNamed: true } },
      'a request from before named none: not that it changed'
    );
    t.match(
      now.words,
      /the rejected request didn't show which batch of the goods/
    );

    const more = await again(
      old,
      now.next,
      async () => {
        await c.set(old, 'L1');
        const doc = await c.load(old);
        const row = doc.items.find((r: Any) => r.item === PLAIN);
        await row.set('quantity', row.quantity / 2);
        await doc.sync();
      },
      false
    );
    t.deepEqual(
      more.changed.batches,
      { was: [units('L2', null)], now: [units('L1', null)] },
      'the lines changed too: each batch once'
    );
    t.equal(more.changed.items.now.length, 1, 'and the lines say theirs');
    await closeAll();
  });

  test(`${kind}: posted under one of two such requests`, async (t) => {
    const c = await company();
    const knex: Any = await knexOf(c.fyo);
    const of = await c.draft(kind);
    const [single, batchId] = await c.before(of, async () => {
      const { batch } = await c.g.write('request_batch_approval', {
        documents: [of],
      });
      await decideBatch(c.fyo, batch.id, YES, TOKEN);
      const id = await c.ask(of);
      await c.approve(id);
      return [id, batch.id as string];
    });
    await c.postOnly(of);
    const doc = await c.load(of);
    const its = () =>
      knex('AgentApprovalBatchItem').where({ batch: batchId }).first();
    const mark = (table: string, name: string, key: string | null) =>
      knex(table)
        .where({ name })
        .update({ consumedAt: key && '2026-11-05', consumedByKey: key });
    const item = (await its()).name as string;
    await mark('AgentApprovalBatchItem', item, 'this call');
    t.equal(
      await postedWith(c.fyo, doc, 'this call'),
      item,
      'in the batch: found by the call that used it'
    );
    // Beside an unused one, whichever the table has first.
    const row = await its();
    for (const [name, created] of [
      ['0-other', '2020-01-01T00:00:00.000Z'],
      ['zz-other', '2035-01-01T00:00:00.000Z'],
    ])
      await knex('AgentApprovalBatchItem').insert({
        ...{ ...row, name, created, consumedAt: null, consumedByKey: null },
      });
    t.equal(await postedWith(c.fyo, doc, 'this call'), item, 'not another');
    await knex('AgentApprovalBatchItem')
      .whereIn('name', ['0-other', 'zz-other'])
      .delete();
    await mark('AgentApprovalBatchItem', item, null);
    await mark('AgentApproval', single, 'this call');
    t.equal(await postedWith(c.fyo, doc, 'this call'), single, 'alone: too');
    const out = await c.g.write('submit_batch', { batchId });
    t.deepEqual(
      out.postedElsewhere,
      [{ ...of, approvalId: single }],
      'the batch names the one that was used'
    );
    t.notOk((await its()).consumedAt, 'and is not marked used');
    await closeAll();
  });

  test(`${kind}: posted under such a request`, async (t) => {
    const c = await company();
    const of = await c.draft(kind);
    const id = await c.ask(of);
    await c.approve(id);
    await c.submit(of);
    await c.asBefore('AgentApproval', id);
    const seen = await c.page(id);
    t.notEqual(seen.effectiveStatus, 'stale', 'its page: not out of date');
    t.equal(seen.staleCause, undefined, 'and no cause');
    t.equal(seen.current, true, 'the document is as it was approved');
    const old = (await getApproval(c.fyo, id)) as Any;
    const now = postingContent(await c.load(of));
    t.notOk(contentMatches(old, now), 'its content names the batch now');
    t.ok(postedContentMatches(old, now), 'the rest is as signed');
    const other = JSON.parse(JSON.stringify(now));
    other.items[0].quantity = '7';
    t.notOk(postedContentMatches(old, other), 'another quantity is still seen');
    const signed = { contentHash: contentHashOf(now), snapshot: now };
    const moved = JSON.parse(JSON.stringify(now));
    moved.items.find((l: Any) => l.batch).batch = 'L2';
    t.notOk(
      postedContentMatches(signed, moved),
      'and so is another batch than one that was signed'
    );
    await c.before(of, async () => c.approve(await c.ask(of, 'cancel')));
    const undo = () => c.g.write('cancel_document', of);
    const e = await refusal(undo);
    t.equal(e.code, 'APPROVAL_STALE', 'an old request to cancel: again');
    t.ok(e.message.includes(staleCauseWords(NEW)), e.message);
    const last = await c.ask(of, 'cancel');
    await c.approve(last);
    t.equal((await refusal(undo)).code, 'done', 'then it is cancelled');
    for (const used of [id, last]) {
      await c.asBefore('AgentApproval', used);
      t.equal((await c.page(used)).current, true, 'cancelled: as it was');
    }
    await closeAll();
  });
}

test('the list: such a request is out of date, not changed', (t) => {
  for (const [cause, is] of [
    [NEW, true],
    ['GOODS_BATCH_NOT_COVERED', false],
    ['GOODS_BATCH_CHANGED', false],
  ] as const)
    t.equal(outOfDateOnly({ current: false, staleCause: cause } as Any), is);
  t.end();
});

test('the reason, by what was signed and what is there now', (t) => {
  const content = (...batches: (string | null)[]) => ({
    schemaName: SI,
    grandTotal: '100.00',
    items: batches.map((batch) => ({ item: ITEM, ...(batch && { batch }) })),
  });
  const why = (was: Any, now: Any, unedited: boolean) =>
    whyStale({ contentHash: contentHashOf(was), snapshot: was }, now, unedited)
      ?.cause;
  const none = content(null, null);
  const one = content('L1', null);
  t.equal(why(none, one, true), NEW, 'none signed, nobody edited it');
  t.equal(why(none, one, false), 'GOODS_BATCH_NOT_COVERED', 'or edited');
  const cancel = (document: Any) => ({ action: 'cancel', document });
  t.equal(why(cancel(none), cancel(one), true), NEW, 'a request to cancel');
  for (const now of [none, content('L2', null), content('L1', 'L2')])
    t.equal(why(one, now, false), 'GOODS_BATCH_CHANGED', 'one was signed');
  t.equal(why(one, { ...none, grandTotal: '90.00' }, false), undefined);
  t.equal(why(one, content('L1'), false), undefined, 'a line less');
  t.end();
});
