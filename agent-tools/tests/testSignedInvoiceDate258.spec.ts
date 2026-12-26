/**
 * Issue 258: an approval signs the date printed on the invoice.
 *
 * - Only when set: a bill or a sale without one is signed as before, to the
 *   letter (hashes of v0.4.68).
 * - Set, changed or cleared after the approval: stale, on a bill and on a
 *   sale, alone and in a batch, and the refusal names the date (under a
 *   rule: testSignedInvoiceDateRules258).
 * - An approval stored before the date was signed: its request is asked for
 *   again when the document has one. A posted document's old approval can
 *   still be read, and the document cancelled.
 *
 * A synthetic Vietnamese company; all names and figures are made up (rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { contentHashOf, postingContent } from 'models/posting/postingContent';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import {
  approvalContent,
  decideApproval,
  describeApproval,
  getApproval,
} from '../approvals';
import { decideBatch, describeBatch, getBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { staleCauseWords, whyStale } from '../staleCause';
import { knexOf } from './dbFailures';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-258-invoice-date';
const YES = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const PI = 'PurchaseInvoice';
const SI = 'SalesInvoice';
const SELLER = 'Công ty Mẫu Giấy Bút';
const BUYER = 'Công ty Cổ phần Khách Mẫu';
const ITEM = 'Dịch vụ Mẫu';
const DEC = '2026-12-28';
const JAN = '2027-01-04';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const call = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `t258-${tool}-${++seq}`,
      agentId: 'bill-agent',
      reason: 'issue 258 test',
      ...input,
    })
  ).result as Any;
const refusal = async (run: () => Promise<unknown>): Promise<Any> => {
  try {
    await run();
  } catch (e) {
    return e;
  }
  return { code: 'done', message: '', details: {} };
};
const submit = (schemaName: string, name: string) =>
  call('submit_document', { schemaName, name });

/** A draft with that date printed on it (null for none). */
async function draft(schemaName: string, day: string | null) {
  const { name } = await call(
    schemaName === PI
      ? 'create_draft_purchase_invoice'
      : 'create_draft_sales_invoice',
    {
      party: schemaName === PI ? SELLER : BUYER,
      date: '2026-07-03',
      items: [{ item: ITEM, quantity: 1, rate: '300000', tax: null }],
    }
  );
  if (day) await set(schemaName, name, day);
  return name as string;
}
async function set(schemaName: string, name: string, day: string | null) {
  await new Promise((r) => setTimeout(r, 5));
  const doc = await fyo.doc.getDoc(schemaName, name);
  await doc.setAndSync({ invoiceDate: day });
}
const ask = async (schemaName: string, name: string, action = 'submit') =>
  (await call('request_approval', { schemaName, name, action })).approval;
const approve = (id: string) => decideApproval(fyo, id, YES, APPROVER_TOKEN);
const askAll = async (...documents: { schemaName: string; name: string }[]) =>
  (await call('request_batch_approval', { documents })).batch.id as string;
const page = async (id: string) =>
  (await describeApproval(fyo, (await getApproval(fyo, id)) as Any)) as Any;
const batchPage = async (id: string) =>
  (await describeBatch(fyo, (await getBatch(fyo, id)) as Any, {
    checkCurrent: true,
  })) as Any;
const why = (v: Any) => [v.staleCause ?? null, v.staleDates ?? null];

/** Makes a stored request what v0.4.68 stored: no date in it. */
async function asBefore(table: string, id: string) {
  const knex: Any = await knexOf(fyo);
  const row = await knex(table).where({ name: id }).first();
  const snapshot = JSON.parse(row.snapshot);
  const inner = snapshot.document ?? snapshot;
  if (!inner.invoiceDate) throw new Error('it has no date');
  delete inner.invoiceDate;
  await knex(table)
    .where({ name: id })
    .update({
      snapshot: JSON.stringify(snapshot),
      contentHash: contentHashOf(snapshot),
    });
}

test('setup: a seller, a buyer, a service', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await call('create_party', { name: SELLER, role: 'Supplier' });
  await call('create_party', { name: BUYER, role: 'Customer' });
  await call('create_item', {
    name: ITEM,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    tax: null,
  });
  t.pass('ready');
});

/** Printed by v0.4.68's code (155b32a7) for the first bill and sale here. */
const HASHES: Record<string, string> = {
  PurchaseInvoice:
    '3198619d341a7399b274ea501ff9cf27ab93213bcee56415d33f9f7839e6f38d',
  SalesInvoice:
    'd21a5b0b5fd76fcdd5e7d37fd5ef50937bab4d80a9cff87250b95d5ec76acece',
};

for (const schemaName of [PI, SI]) {
  test(`${schemaName}: signed only when set, else as before`, async (t) => {
    const none = await draft(schemaName, null);
    const content = postingContent(await fyo.doc.getDoc(schemaName, none));
    t.equal('invoiceDate' in content, false, 'none: no key');
    t.equal(contentHashOf(content), HASHES[schemaName], 'as v0.4.68 signs it');
    const dated = await draft(schemaName, DEC);
    const { snapshot } = await ask(schemaName, dated);
    t.equal(snapshot.invoiceDate, DEC, 'set: the day, as stored');
  });

  test(`${schemaName}: set, changed or cleared after the approval`, async (t) => {
    for (const [from, to, cause] of [
      [null, DEC, 'DATE_NOT_COVERED'],
      [DEC, JAN, 'DATE_CHANGED'],
      [DEC, null, 'DATE_REMOVED'],
    ] as [string | null, string | null, Any][]) {
      const dates = { signed: from, now: to };
      const name = await draft(schemaName, from);
      const { id } = await ask(schemaName, name);
      await approve(id);
      await set(schemaName, name, to);
      const seen = await page(id);
      t.equal(seen.effectiveStatus, 'stale', `${cause}: out of date`);
      t.deepEqual(why(seen), [cause, dates], 'the page has cause and dates');
      const e = await refusal(() => submit(schemaName, name));
      t.equal(e.code, 'APPROVAL_STALE', `${cause}: doesn't post`);
      t.ok(e.message.includes(staleCauseWords(cause, dates)), e.message);
      t.ok(
        [from, to].every((d) => !d || e.message.includes(d)),
        'it names the date'
      );
      t.deepEqual(why(e.details), [cause, dates], 'and has it in its details');
      // Asked again, it posts.
      await approve((await ask(schemaName, name)).id);
      t.equal(
        (await refusal(() => submit(schemaName, name))).code,
        'done',
        'asked again: posts'
      );
    }
  });

  test(`${schemaName}: waiting while the date changes`, async (t) => {
    const name = await draft(schemaName, DEC);
    const { id } = await ask(schemaName, name);
    await set(schemaName, name, JAN);
    const e = await refusal(() => approve(id));
    t.equal(e.code, 'APPROVAL_STALE', 'a yes is refused');
    t.ok(e.message.includes(DEC) && e.message.includes(JAN), e.message);
    await set(schemaName, name, DEC);
    t.equal((await refusal(() => approve(id))).code, 'done', 'set back: a yes');
    t.equal(
      (await refusal(() => submit(schemaName, name))).code,
      'done',
      'and it posts'
    );
  });

  test(`${schemaName}: more than the date changed: no cause`, async (t) => {
    const name = await draft(schemaName, DEC);
    const { id } = await ask(schemaName, name);
    await set(schemaName, name, JAN);
    const doc = await fyo.doc.getDoc(schemaName, name);
    await doc.setAndSync({ date: new Date('2026-07-05') });
    t.deepEqual(why(await page(id)), [null, null], 'the page lists changes');
    const e = await refusal(() => approve(id));
    t.equal(e.code, 'APPROVAL_STALE', 'refused');
    t.notOk(/Nothing else changed/.test(e.message), e.message);
  });

  test(`${schemaName}: in a batch, stale for that one only`, async (t) => {
    const make = async (asked: boolean) => {
      const a = await draft(schemaName, DEC);
      const b = await draft(schemaName, null);
      const id = await askAll(...[a, b].map((name) => ({ schemaName, name })));
      if (asked) await decideBatch(fyo, id, YES, APPROVER_TOKEN);
      await set(schemaName, a, JAN);
      return { a, b, id };
    };
    const dates = { signed: DEC, now: JAN };
    const waiting = await make(false);
    t.deepEqual(
      (await batchPage(waiting.id)).staleCauses,
      [{ schemaName, name: waiting.a, cause: 'DATE_CHANGED', dates }],
      'the page names it, with the dates'
    );
    const quick = (await describeBatch(
      fyo,
      (await getBatch(fyo, waiting.id)) as Any,
      { checkCurrent: 'quick', checkDisabled: true }
    )) as Any;
    t.deepEqual(
      quick.staleCauses,
      [{ schemaName, name: waiting.a, cause: 'DATE_CHANGED', dates }],
      'the quick look of a large batch too'
    );
    const no = await refusal(() =>
      decideBatch(fyo, waiting.id, YES, APPROVER_TOKEN)
    );
    t.equal(no.code, 'APPROVAL_STALE', 'a yes is refused');
    t.ok(no.message.includes(JAN), no.message);

    const { a, b } = await make(true);
    const e = await refusal(() => submit(schemaName, a));
    t.equal(e.code, 'APPROVAL_STALE', 'approved: that one doesn’t post');
    t.ok(e.message.includes(staleCauseWords('DATE_CHANGED', dates)), e.message);
    t.deepEqual(why(e.details), ['DATE_CHANGED', dates], 'with the dates');
    t.equal(
      (await refusal(() => submit(schemaName, b))).code,
      'done',
      'the other posts'
    );
  });

  test(`${schemaName}: requests stored before the date was signed`, async (t) => {
    const dates = { signed: null, now: DEC };
    for (const said of [false, true]) {
      const name = await draft(schemaName, DEC);
      const { id } = await ask(schemaName, name);
      if (said) await approve(id);
      await asBefore('AgentApproval', id);
      const what = said ? 'approved' : 'waiting';
      t.deepEqual(why(await page(id)), ['ASKED_BEFORE_DATE', dates], what);
      const e = await refusal(() =>
        said ? submit(schemaName, name) : approve(id)
      );
      t.equal(e.code, 'APPROVAL_STALE', `${what}: refused`);
      t.ok(
        e.message.includes(staleCauseWords('ASKED_BEFORE_DATE', dates)),
        e.message
      );
      await approve((await ask(schemaName, name)).id);
      t.equal(
        (await refusal(() => submit(schemaName, name))).code,
        'done',
        `${what}: asked again, it posts`
      );
    }
    const name = await draft(schemaName, DEC);
    const batch = await askAll({ schemaName, name });
    await decideBatch(fyo, batch, YES, APPROVER_TOKEN);
    const knex: Any = await knexOf(fyo);
    const item = await knex('AgentApprovalBatchItem').where({ batch }).first();
    await asBefore('AgentApprovalBatchItem', item.name);
    const e = await refusal(() => submit(schemaName, name));
    t.equal(e.code, 'APPROVAL_STALE', 'in a batch: refused');
    t.notOk(await posted(name), 'nothing posted');
  });

  test(`${schemaName}: posted under an old approval: read, and cancelled`, async (t) => {
    const name = await draft(schemaName, DEC);
    const { id } = await ask(schemaName, name);
    await approve(id);
    await submit(schemaName, name);
    await asBefore('AgentApproval', id);
    const seen = await page(id);
    t.notEqual(seen.effectiveStatus, 'stale', 'its page: not out of date');
    t.equal(seen.staleCause, undefined, 'and gives no cause');
    // A request to cancel from before the update is asked for again too.
    const old = await ask(schemaName, name, 'cancel');
    await approve(old.id);
    await asBefore('AgentApproval', old.id);
    const cancel = () => call('cancel_document', { schemaName, name });
    const e = await refusal(cancel);
    t.equal(e.code, 'APPROVAL_STALE', 'an old request to cancel: refused');
    t.ok(e.message.includes(DEC), e.message);
    await approve((await ask(schemaName, name, 'cancel')).id);
    t.equal((await refusal(cancel)).code, 'done', 'asked again: cancelled');
    const doc = await fyo.doc.getDoc(schemaName, name);
    t.ok(doc.cancelled, 'it is cancelled');
  });

  for (const was of [null, JAN])
    test(`${schemaName}: the number came later, and the date with it (from ${String(
      was
    )})`, async (t) => {
      const name = await draft(schemaName, was);
      const { id } = await ask(schemaName, name);
      await set(schemaName, name, DEC);
      const doc = await fyo.doc.getDoc(schemaName, name);
      await doc.setAndSync({
        invoiceSeries: '1C26TAA',
        invoiceNumber: String(500 + ++seq),
      });
      const dates = { signed: was, now: DEC };
      t.deepEqual(why(await page(id)), ['NUMBERS_NOT_COVERED', dates], 'both');
      const e = await refusal(() => approve(id));
      t.ok(/series and number/.test(e.message), 'the number');
      t.ok(e.message.includes(DEC), e.message);
    });
}

async function posted(name: string) {
  const rows = await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['name'],
    filters: { referenceName: name },
  });
  return rows.length > 0;
}

test('rejected for its date: a later request names both dates', async (t) => {
  const name = await draft(PI, JAN);
  let last = await ask(PI, name);
  /** Rejected, given that date, and asked for again. */
  const again = async (day: string | null) => {
    await decideApproval(
      fyo,
      last.id,
      { ...YES, decision: 'reject', reason: 'the date is wrong' },
      APPROVER_TOKEN
    );
    await set(PI, name, day);
    last = await ask(PI, name);
    t.equal(last.needsPerson, true, 'the rule is as before: a person decides');
    return last.rejectedBefore.last[0].changed;
  };
  t.deepEqual(await again(DEC), { invoiceDate: { was: JAN, now: DEC } });
  t.deepEqual(await again(null), { invoiceDate: { was: DEC, now: null } });
  const day = '2026-12-30';
  t.deepEqual(await again(day), { invoiceDate: { was: null, now: day } });
});

test('cancelling: the date in the document it cancels', async (t) => {
  const name = await draft(PI, DEC);
  await approve((await ask(PI, name)).id);
  await submit(PI, name);
  const doc = await fyo.doc.getDoc(PI, name);
  const now = approvalContent(doc, 'cancel') as Any;
  const then = JSON.parse(JSON.stringify(now));
  const inner = then.document ?? then;
  t.equal(inner.invoiceDate, DEC, 'it is signed there too');
  delete inner.invoiceDate;
  t.deepEqual(
    whyStale({ snapshot: then, contentHash: contentHashOf(then) }, now, true),
    { cause: 'ASKED_BEFORE_DATE', dates: { signed: null, now: DEC } },
    'and the cause is found in it'
  );
});

closeTestFyo(fyo, __filename);
