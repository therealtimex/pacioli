/**
 * Issue 259: an approval is kept only when what it approves really posts.
 * Approving posts the documents through the unchanged gate and undoes that;
 * asking submits a copy up to the gate. Names and amounts are made up.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { withDbTransaction } from 'models/dbTransaction';
import os from 'os';
import path from 'path';
import setupInstance from 'setup/setupInstance';
import { resolveSetupWizardOptions } from 'server/core';
import test, { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval, getApproval } from '../approvals';
import { batchPostingNotes, decideBatch, getBatchItems } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { undone } from '../postingTrial';
import { returnsCompany } from './returnsCompany';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-tries-posting-259';
const WHO = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const DAY = '2026-03-02';
let seq = 0;

/** Every table's rows, to compare the books before and after. */
async function everyTable(fyo: Fyo) {
  const out: Record<string, string> = {};
  for (const [name, schema] of Object.entries(fyo.schemaMap)) {
    if (!schema || schema.isSingle || schema.isAbstract) continue;
    out[name] = JSON.stringify(await fyo.db.getAllRaw(name, { fields: ['*'] }));
  }
  return out;
}
const changed = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(b).filter((name) => a[name] !== b[name]);

async function refusal(run: () => Promise<unknown>): Promise<Any> {
  try {
    await run();
    return null;
  } catch (error) {
    return error;
  }
}

async function company() {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: 'Trial Test Co',
      bankName: 'Bank',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  const tool = async (name: string, input: Record<string, unknown> = {}) =>
    (
      await invokeAgentTool(fyo, name, {
        idempotencyKey: `tries259-${++seq}-abcdefgh`,
        agentId: 'agent-1',
        reason: 'test',
        ...input,
      })
    ).result as Any;
  const leaf = async (filters: Record<string, unknown>) =>
    (
      await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false } as Any,
        orderBy: 'name',
        order: 'asc',
      })
    )[0].name as string;
  await tool('create_party', { name: 'Buyer', role: 'Customer' });
  await tool('create_item', {
    name: 'Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await leaf({ rootType: 'Income' }),
    expenseAccount: await leaf({ rootType: 'Expense' }),
    tax: null,
  });
  const sale = async () =>
    (
      await tool('create_draft_sales_invoice', {
        party: 'Buyer',
        date: DAY,
        items: [{ item: 'Service', quantity: 2, rate: '100.00', tax: null }],
      })
    ).name as string;
  /** Changed behind Pacioli's back: due before its own date. */
  const spoil = async (name: string, dueDate = '2026-02-01') => {
    await fyo.db.update('SalesInvoice', { name, dueDate: new Date(dueDate) });
    fyo.doc.removeFromCache('SalesInvoice', name);
  };
  const ask = async (name: string) =>
    (await tool('request_approval', { schemaName: 'SalesInvoice', name }))
      .approval.id as string;
  const askAll = async (names: string[]) =>
    (
      await tool('request_batch_approval', {
        documents: names.map((name) => ({ schemaName: 'SalesInvoice', name })),
      })
    ).batch as Any;
  /** A draft payment of the whole of `invoice`, posted or not. */
  const pay = async (invoice: string) => {
    const payment = fyo.doc.getNewDoc('Payment', {
      party: 'Buyer',
      date: new Date(DAY),
      paymentType: 'Receive',
      paymentMethod: 'Cash',
      account: await leaf({ accountType: 'Receivable' }),
      paymentAccount: await leaf({ accountType: 'Cash' }),
      amount: fyo.pesa(200),
      for: [
        {
          referenceType: 'SalesInvoice',
          referenceName: invoice,
          amount: fyo.pesa(200),
        },
      ],
    } as Any);
    await payment.sync();
    return { schemaName: 'Payment', name: String(payment.name) };
  };
  return { fyo, tool, leaf, sale, spoil, ask, askAll, pay };
}

/** Lets the gate be reached and every core rule run, but fails in afterSubmit. */
function failAfterSubmit(fyo: Fyo, error: Error, late?: () => void) {
  const model = fyo.doc.models.SalesInvoice!.prototype as Any;
  const afterSubmit = model.afterSubmit;
  model.afterSubmit = async function (this: Any) {
    await afterSubmit.call(this);
    late?.();
    throw error;
  };
  return () => {
    model.afterSubmit = afterSubmit;
  };
}

test('259: asking for a document posting would refuse is refused', async (t) => {
  const b = await company();
  const name = await b.sale();
  await b.spoil(name);
  const before = await everyTable(b.fyo);
  const e = await refusal(() => b.ask(name));
  t.equal(e?.code, 'BUSINESS_RULE_VIOLATION', 'refused');
  t.match(String(e?.message), /due date/i, "with posting's reason");
  t.match(String(e?.message), /No approval was requested\. If it waits for/);
  t.notOk(e?.details.waitsFor, 'it settles nothing, so no draft is named');
  t.equal(e?.details.reason, 'POSTING_WOULD_REFUSE', 'a code for no code');
  t.deepEqual(
    changed(before, await everyTable(b.fyo)).filter(
      (n) => n !== 'AgentToolCall'
    ),
    [],
    'and no other table changed'
  );
  await b.fyo.close();
});

test('259: an approval is kept when the document posts', async (t) => {
  const b = await company();
  const name = await b.sale();
  const id = await b.ask(name);
  const before = await everyTable(b.fyo);
  const out = await decideApproval(b.fyo, id, WHO, TOKEN);
  t.equal(out.record.status, 'approved', 'approved');
  t.deepEqual(
    changed(before, await everyTable(b.fyo)),
    ['AgentApproval'],
    'only the approval was written: the posting tried was undone'
  );
  t.equal(out.record.consumedAt ?? null, null, 'and it is not used');
  await b.tool('submit_document', { schemaName: 'SalesInvoice', name });
  t.ok(
    (await getApproval(b.fyo, id))?.consumedAt,
    'the real posting then uses it'
  );
  await b.fyo.close();
});

test('259: an approval is taken back when posting refuses', async (t) => {
  const b = await company();
  const name = await b.sale();
  const id = await b.ask(name);
  const restore = failAfterSubmit(
    b.fyo,
    new ValidationError('Made-up rule: not today.')
  );
  const before = await everyTable(b.fyo);
  const e = await refusal(() => decideApproval(b.fyo, id, WHO, TOKEN));
  restore();
  t.ok(e, 'approving is refused');
  t.match(String(e?.message), /Made-up rule: not today\./, "posting's words");
  t.match(String(e?.message), /Nothing was approved/, 'and says so');
  t.deepEqual(changed(before, await everyTable(b.fyo)), [], 'no table changed');
  t.equal((await getApproval(b.fyo, id))?.status, 'pending', 'still waiting');
  const no = await decideApproval(
    b.fyo,
    id,
    { ...WHO, decision: 'reject', reason: 'as posting says' },
    TOKEN
  );
  t.equal(no.record.status, 'rejected', 'and it can be rejected');
  await b.fyo.close();
});

test('259: an unexpected error approves nothing either', async (t) => {
  const b = await company();
  const id = await b.ask(await b.sale());
  const raw = Object.assign(new Error('SQLITE_BUSY: database is locked'), {
    code: 'SQLITE_BUSY',
  });
  const restore = failAfterSubmit(b.fyo, raw);
  const before = await everyTable(b.fyo);
  const e = await refusal(() => decideApproval(b.fyo, id, WHO, TOKEN));
  restore();
  t.equal(e?.code, 'EXECUTION_ERROR', 'an error, not a refusal');
  t.match(String(e?.message), /Nothing was approved/, 'and says so');
  t.deepEqual(changed(before, await everyTable(b.fyo)), [], 'no table changed');
  await b.fyo.close();
});

test('259: a write nobody waits for is undone with the trial', async (t) => {
  const b = await company();
  const name = await b.sale();
  const id = await b.ask(name);
  const late = () => {
    void (async () => {
      // Long enough to land after the postings are undone, unless waited for.
      for (let i = 0; i < 200; i++)
        await b.fyo.db.getAllRaw('Party', { fields: ['name'] });
      await b.fyo.db.update('Party', { name: 'Buyer', email: 'late@x.test' });
    })();
  };
  const model = b.fyo.doc.models.SalesInvoice!.prototype as Any;
  const afterSubmit = model.afterSubmit;
  model.afterSubmit = async function (this: Any) {
    await afterSubmit.call(this);
    late();
  };
  await decideApproval(b.fyo, id, WHO, TOKEN);
  model.afterSubmit = afterSubmit;
  await new Promise((done) => setTimeout(done, 500));
  const [party] = await b.fyo.db.getAllRaw('Party', {
    fields: ['email'],
    filters: { name: 'Buyer' },
  });
  t.notOk(party.email, 'nothing of it is left');
  await b.fyo.close();
});

test('259: undone gives back the value, and the methods it watched', async (t) => {
  const b = await company();
  const own = Object.getOwnPropertyNames(b.fyo.db).sort();
  const before = await everyTable(b.fyo);
  const out = await undone(b.fyo, async () => {
    await b.fyo.db.update('Party', { name: 'Buyer', email: 'a@x.test' });
    return 7;
  });
  t.equal(out, 7, 'the value');
  const thrown = await refusal(() =>
    undone(b.fyo, async () => {
      await b.fyo.db.update('Party', { name: 'Buyer', email: 'b@x.test' });
      throw new Error('broken');
    })
  );
  t.equal(thrown?.message, 'broken', 'its own error');
  t.deepEqual(changed(before, await everyTable(b.fyo)), [], 'nothing written');
  t.deepEqual(
    Object.getOwnPropertyNames(b.fyo.db).sort(),
    own,
    'the database is as it was'
  );
  await b.fyo.close();
});

test('259: an approval of other content fails the trial', async (t) => {
  const b = await company();
  const name = await b.sale();
  const id = await b.ask(name);
  // The draft changes in the same transaction, after the checks.
  const update = b.fyo.db.update.bind(b.fyo.db);
  let done = false;
  b.fyo.db.update = async (schemaName, values) => {
    await update(schemaName, values);
    if (schemaName !== 'AgentApproval' || done) return;
    done = true;
    await update('SalesInvoice', { name, date: new Date('2026-03-04') });
  };
  const before = await everyTable(b.fyo);
  const e = await refusal(() => decideApproval(b.fyo, id, WHO, TOKEN));
  b.fyo.db.update = update;
  t.equal(e?.details?.coreCode, 'APPROVAL_STALE', "the gate's own refusal");
  t.deepEqual(changed(before, await everyTable(b.fyo)), [], 'no table changed');
  await b.fyo.close();
});

test('259: a payment asked for before its invoice: the way out is said', async (t) => {
  const b = await company();
  const invoice = await b.sale();
  const pay = await b.pay(invoice);
  const sale = { schemaName: 'SalesInvoice', name: invoice };
  const e = await refusal(() => b.tool('request_approval', pay));
  t.equal(e?.code, 'BUSINESS_RULE_VIOLATION', 'refused');
  t.deepEqual(e?.details.waitsFor, [sale], 'the draft it waits for is named');
  t.ok(
    String(e?.message).endsWith(
      `It may be waiting for SalesInvoice ${invoice}, still a draft: post that first, or ask for approval of both in one batch, in posting order.`
    ),
    String(e?.message)
  );
  const { batch } = await b.tool('request_batch_approval', {
    documents: [sale, pay],
  });
  t.ok(batch.id, 'both in one batch can be asked for');
  await decideBatch(b.fyo, batch.id, WHO, TOKEN);
  t.equal(
    (await b.tool('submit_batch', { batchId: batch.id })).complete,
    true,
    'and post'
  );
  await b.fyo.close();
});

test('259: approving says the way out too', async (t) => {
  const b = await company();
  const invoice = await b.sale();
  const sale = { schemaName: 'SalesInvoice', name: invoice };
  const pay = await b.pay(invoice);
  const batchOf = async (documents: unknown[]) =>
    (await b.tool('request_batch_approval', { documents })).batch.id as string;

  const wrong = await batchOf([pay, sale]);
  const e = await refusal(() => decideBatch(b.fyo, wrong, WHO, TOKEN));
  t.deepEqual(e?.details?.postingRefused?.place, { at: 1, of: 2 });
  t.deepEqual(e?.details?.waitsFor, [sale], 'the one after it is named');
  t.ok(
    String(e?.message).endsWith(
      `Nothing was approved; you can still reject it. It may be waiting for SalesInvoice ${invoice}, still a draft: post that first and then approve this, or have both asked for in a new batch, in posting order.`
    ),
    String(e?.message)
  );

  const right = await batchOf([sale, pay]);
  const model = b.fyo.doc.models.Payment!.prototype as Any;
  const beforeSubmit = model.beforeSubmit;
  model.beforeSubmit = () => Promise.reject(new ValidationError('Not today'));
  const e2 = await refusal(() => decideBatch(b.fyo, right, WHO, TOKEN));
  model.beforeSubmit = beforeSubmit;
  t.deepEqual(e2?.details?.postingRefused?.place, { at: 2, of: 2 });
  t.notOk(e2?.details?.waitsFor, 'one before it in the batch is not named');
  t.match(String(e2?.message), /Not today\. It is document 2 of 2/);
  t.match(String(e2?.message), /If it waits for another draft/);

  const other = await b.sale();
  await decideApproval(b.fyo, await b.ask(other), WHO, TOKEN);
  await b.tool('submit_document', { schemaName: 'SalesInvoice', name: other });
  const paid = await b.pay(other);
  const { approval } = await b.tool('request_approval', paid);
  // Taken back behind Pacioli's back, so that the payment waits for it.
  await b.fyo.db.update('SalesInvoice', { name: other, submitted: false });
  b.fyo.doc.removeFromCache('SalesInvoice', other);
  model.beforeSubmit = () => Promise.reject(new ValidationError('Not today'));
  const e3 = await refusal(() =>
    decideApproval(b.fyo, approval.id, WHO, TOKEN)
  );
  model.beforeSubmit = beforeSubmit;
  t.deepEqual(
    e3?.details?.waitsFor,
    [{ schemaName: 'SalesInvoice', name: other }],
    'and for one document'
  );
  await b.fyo.db.update('SalesInvoice', { name: other, submitted: true });
  await b.fyo.close();
});

test('259: a trial that fails is no refusal, and the batch is there', async (t) => {
  const b = await company();
  const names = [await b.sale(), await b.sale()];
  const model = b.fyo.doc.models.SalesInvoice!.prototype as Any;
  const beforeSubmit = model.beforeSubmit;
  model.beforeSubmit = async function (this: Any) {
    if (this.name === names[0]) throw new TypeError(`broken (reading 'x')`);
    await beforeSubmit.call(this);
  };
  const alone = await refusal(() => b.ask(names[0]));
  const batch = await b.askAll(names);
  model.beforeSubmit = beforeSubmit;
  t.equal(alone?.code, 'EXECUTION_ERROR', 'asking for it alone fails');
  t.match(String(alone?.message), /\. No approval was requested\.$/);
  t.notOk(/Nothing was approved/.test(String(alone?.message)), 'nor approved');
  t.ok(batch.id, 'the batch is made, and the agent learns its id');
  t.deepEqual(
    batch.postingMayRefuse?.map((n: Any) => [n.name, n.index, n.code]),
    [[names[0], 0, 'POSTING_NOT_TRIED']],
    'with a note on the one that could not be tried'
  );
  t.match(
    batch.postingMayRefuse[0].message,
    /failed: .*\. The documents before/
  );

  const items = await getBatchItems(b.fyo, batch.id);
  const pending = { status: 'pending' as const };
  const exists = b.fyo.db.exists.bind(b.fyo.db);
  b.fyo.db.exists = () => Promise.reject(new Error('no reading'));
  const none = await batchPostingNotes(b.fyo, pending, items);
  b.fyo.db.exists = exists;
  t.deepEqual(
    none.postingMayRefuse?.map((n) => n.code),
    ['POSTING_NOT_TRIED', 'POSTING_NOT_TRIED'],
    'nor does a draft that cannot be read stop it'
  );
  const savepoint = b.fyo.db.savepoint;
  b.fyo.db.savepoint = () => Promise.reject(new Error('busy'));
  const skipped = await batchPostingNotes(b.fyo, pending, items);
  b.fyo.db.savepoint = savepoint;
  t.match(
    String(skipped.postingNotesSkipped?.message),
    /^They couldn't be tried: .*busy.*\. Approving tries them all\.$/,
    'nor a trial that cannot begin'
  );
  await b.fyo.db.delete('SalesInvoice', names[0]);
  b.fyo.doc.removeFromCache('SalesInvoice', names[0]);
  t.deepEqual(
    await batchPostingNotes(b.fyo, pending, items),
    {},
    'one that is gone has no note'
  );
  await b.fyo.close();
});

test('259: a rehearsal asks what submitting asks: a price rule changed since', async (t) => {
  const b = await company();
  await b.fyo.singles.AccountingSettings!.setAndSync('enablePricingRule', true);
  const rule = b.fyo.doc.getNewDoc('PricingRule', {
    title: 'At 90',
    isEnabled: true,
    priceDiscountType: 'rate',
    discountRate: b.fyo.pesa(90),
    discountType: 'Price Discount',
    priority: '1',
    appliedItems: [{ item: 'Service' }],
  } as Any);
  await rule.sync();
  const batch = await b.askAll([await b.sale()]);
  const items = await getBatchItems(b.fyo, batch.id);
  t.notOk(batch.postingMayRefuse, 'nothing to note while the rule stands');
  await rule.setAndSync('discountRate', b.fyo.pesa(80));
  const { postingMayRefuse } = await batchPostingNotes(
    b.fyo,
    { status: 'pending' },
    items
  );
  t.deepEqual(
    postingMayRefuse?.map((n) => n.code),
    ['APPROVAL_STALE']
  );
  await b.fyo.close();
});

test('259: posting’s words end as a sentence before ours follow', async (t) => {
  const b = await company();
  const batch = await b.askAll([await b.sale()]);
  const items = await getBatchItems(b.fyo, batch.id);
  const model = b.fyo.doc.models.SalesInvoice!.prototype as Any;
  const { validate } = model;
  model.validate = () => Promise.reject(new ValidationError('It is too late'));
  const { postingMayRefuse } = await batchPostingNotes(
    b.fyo,
    { status: 'pending' },
    items
  );
  const e = await refusal(() => decideBatch(b.fyo, batch.id, WHO, TOKEN));
  model.validate = validate;
  t.match(
    String(postingMayRefuse?.[0].message),
    /: It is too late\. The documents before it/,
    'in the note'
  );
  t.equal(e?.details?.postingRefused?.message, 'It is too late.', 'for a page');
  await b.fyo.close();
});

test('259: a write that pauses for two turns is waited for', async (t) => {
  const b = await company();
  const turn = () => new Promise((done) => setImmediate(done));
  await undone(b.fyo, async () => {
    void (async () => {
      await turn();
      await turn();
      await b.fyo.db.update('Party', { name: 'Buyer', email: 'slow@x.test' });
    })();
  });
  await new Promise((done) => setTimeout(done, 200));
  const [party] = await b.fyo.db.getAllRaw('Party', {
    fields: ['email'],
    filters: { name: 'Buyer' },
  });
  t.notOk(party.email, 'nothing of it is left');
  await b.fyo.close();
});

test('259: a rehearsal reads nothing the one before it changed in memory', async (t) => {
  const b = await company();
  const batch = await b.askAll([await b.sale(), await b.sale()]);
  const items = await getBatchItems(b.fyo, batch.id);
  const model = b.fyo.doc.models.SalesInvoice!.prototype as Any;
  const beforeSubmit = model.beforeSubmit;
  const seen: unknown[] = [];
  model.beforeSubmit = async function (this: Any) {
    await beforeSubmit.call(this);
    const buyer = (await this.fyo.doc.getDoc('Party', 'Buyer')) as Any;
    seen.push(buyer.phone ?? null);
    buyer.phone = 'changed';
  };
  const settings = b.fyo.singles.AccountingSettings;
  await batchPostingNotes(b.fyo, { status: 'pending' }, items);
  model.beforeSubmit = beforeSubmit;
  t.deepEqual(seen, [null, null], 'the second reads the party as it is');
  t.equal(b.fyo.singles.AccountingSettings, settings, 'the settings stay');
  await b.fyo.close();
});

test('259: a batch names the document, its place and the reason', async (t) => {
  const b = await company();
  const names = [await b.sale(), await b.sale(), await b.sale()];
  const batch = await b.askAll(names);
  t.notOk(batch.postingMayRefuse, 'nothing to note while all can post');
  await b.spoil(names[1]);
  const [items, row] = [
    await getBatchItems(b.fyo, batch.id),
    { status: 'pending' as const },
  ];
  const before = await everyTable(b.fyo);
  const read = async (input: Any) =>
    (
      await invokeAgentTool(b.fyo, 'get_batch_approval', {
        id: batch.id,
        ...input,
      })
    ).result as Any;
  t.notOk((await read({})).postingMayRefuse, 'a plain read tries nothing');
  t.equal(
    (await read({ checkCurrent: true })).postingMayRefuse?.length,
    1,
    'with checkCurrent it does'
  );
  const { postingMayRefuse } = await batchPostingNotes(b.fyo, row, items);
  t.deepEqual(
    postingMayRefuse?.map((n) => [n.name, n.index]),
    [[names[1], 1]],
    'the note names the one'
  );
  t.match(
    String(postingMayRefuse?.[0].message),
    /^Posting may refuse .*due date/i
  );
  t.deepEqual(
    changed(before, await everyTable(b.fyo)),
    [],
    'a note writes nothing'
  );
  t.deepEqual(
    await batchPostingNotes(b.fyo, { status: 'approved' }, items),
    {},
    'none once it is decided'
  );
  const many = Array.from({ length: 501 }, () => items[0]);
  t.deepEqual(
    (await batchPostingNotes(b.fyo, row, many)).postingNotesSkipped,
    {
      documents: 501,
      above: 500,
      message:
        'Not tried one by one, because there are more than 500; approving tries them all.',
    },
    'above 500 it says that none was tried'
  );
  const told = async (length: number) =>
    (
      await batchPostingNotes(
        b.fyo,
        row,
        Array.from({ length }, () => items[0])
      )
    ).postingNotesSkipped?.message ?? '';
  t.notOk((await told(1000)).includes('minutes'), '1,000: nothing on the time');
  t.match(
    await told(1001),
    /Approving or posting 1001 documents can take minutes\. .* wait until it ends.*never send it again with a new idempotencyKey.*Batches of up to 1000 are quicker: .* in posting order/,
    'above 1,000 the agent is told that it takes minutes, and what to do meanwhile'
  );
  await b.fyo.close();
});

/** al1's follow-up 11: three months of an allocation, room for two. */
async function threeMonths(t: Test) {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const c = (await returnsCompany(fyo, false)) as Any;
  const invoice = await c.invoice(DAY, 6);
  await c.plan('A', invoice, { months: 3 });
  const names: string[] = [];
  for (const month of ['2026-03', '2026-04', '2026-05'])
    names.push((await c.allocate(month)).journalEntry.name);
  await c.giveBack(invoice, '2026-04-10', 1);
  const ask = async (list: string[]) =>
    (
      await c.write('request_batch_approval', {
        documents: list.map((name) => ({ schemaName: 'JournalEntry', name })),
      })
    ).batch.id as string;
  t.equal(names.length, 3, 'three months are drafted');
  return { fyo, c, names, ask };
}

test('259: a batch whose last document no longer fits is not approved', async (t) => {
  const { fyo, c, names, ask } = await threeMonths(t);
  const token = process.env.PACIOLI_APPROVER_TOKEN!;
  const id = await ask(names);
  const before = await everyTable(fyo);
  const e = await refusal(() => decideBatch(fyo, id, WHO, token));
  t.equal(e?.details?.coreCode, 'ALLOCATION_SOURCE_RETURNED', "posting's code");
  t.deepEqual(e?.details?.postingRefused?.place, { at: 3, of: 3 }, 'the third');
  t.match(e?.message, /both asked for in a new batch, in posting order\.$/);
  t.match(String(e?.message), /the 2 before it would post/, 'in words');
  t.deepEqual(changed(before, await everyTable(fyo)), [], 'no table changed');
  await decideBatch(fyo, id, { ...WHO, decision: 'reject' }, token);
  const two = await ask(names.slice(0, 2));
  const asked = await everyTable(fyo);
  await decideBatch(fyo, two, WHO, token);
  t.deepEqual(
    changed(asked, await everyTable(fyo)),
    ['AgentApprovalBatch'],
    'the first two are approved, and only that is written'
  );
  const out = await c.write('submit_batch', { batchId: two });
  t.deepEqual([out.posted, out.complete], [2, true], 'and both post');
  await fyo.close();
});

test('259: a trial inside another transaction undoes only itself', async (t) => {
  const b = await company();
  await withDbTransaction(b.fyo, async () => {
    await b.fyo.db.update('Party', { name: 'Buyer', email: 'kept@x.test' });
    await undone(b.fyo, () =>
      b.fyo.db.update('Party', { name: 'Buyer', email: 'gone@x.test' })
    );
  });
  const [party] = await b.fyo.db.getAllRaw('Party', {
    fields: ['email'],
    filters: { name: 'Buyer' },
  });
  t.equal(party.email, 'kept@x.test', 'what was written before it stays');
  await b.fyo.close();
});

test('259: a server that stops in the middle leaves nothing', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-cut259-'));
  const file = path.join(dir, 'company.db');
  const run = (step: string) => {
    const out = spawnSync(
      './scripts/runner.sh',
      ['agent-tools/tests/approvalCutShort259.ts', step, file],
      {
        encoding: 'utf8',
        env: { ...process.env, IS_TEST: 'true', PACIOLI_APPROVER_TOKEN: TOKEN },
      }
    );
    const line = /^RESULT (.*)$/m.exec(out.stdout)?.[1];
    if (!line) t.comment(out.stderr.slice(-1500));
    return line ? JSON.parse(line) : null;
  };
  const waiting = { approval: ['pending'], ledger: 0, submitted: [false] };
  t.deepEqual(run('make'), waiting, 'an approval waits');
  t.deepEqual(
    run('approve'),
    { approval: ['approved'], ledger: 2, submitted: [true] },
    'it stops while the approval and the posting are both written'
  );
  t.deepEqual(run('read'), waiting, 'opened again, neither is there');
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});

test('259: cleanup', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
