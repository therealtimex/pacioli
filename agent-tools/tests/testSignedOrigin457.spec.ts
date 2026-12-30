/**
 * Issue 457: an approval signs which goods document an invoice, a bill or a
 * note was made from and, of a Vietnamese profit remittance, the year and the
 * day of the notice to the tax office.
 *
 * - Only when set: a document without them is signed as before, to the letter.
 * - Set, changed or taken off after the request: out of date.
 * - A request stored before v0.4.90 says so and is asked for once more; a
 *   document that posted under one is read as before, and can be cancelled.
 *
 * Synthetic Vietnamese companies; all names and figures are made up (rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */
import { contentHashOf, postingContent } from 'models/posting/postingContent';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import {
  contentMatches,
  decideApproval,
  describeApproval,
  getApproval,
  postedContentMatches,
} from '../approvals';
import { decideBatch, describeBatch, getBatch, sourceHashOf } from '../batches';
import { invokeAgentTool } from '../invoke';
import { takenBackWords } from '../lastDecision';
import { approvalsPostingGate } from '../postingGate';
import { staleCauseWords, whyStale } from '../staleCause';
import { knexOf } from './dbFailures';
import { setupVnTestFyo } from './vnFixture';
import { closeAll, TOKEN } from './vatCompany287';
import { day, goods } from './vatGoods287';

type Any = any;
type Of = { schemaName: string; name: string };
const SI = 'SalesInvoice';
const PI = 'PurchaseInvoice';
const JE = 'JournalEntry';
const KINDS = ['sale', 'bill', 'credit note', 'debit note'] as const;
type Kind = typeof KINDS[number];
const isOut = (kind: Kind) => kind === 'sale' || kind === 'credit note';
const YES = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const ORIGIN = ['backReference'];
const REMITTANCE = ['profitRemittanceYear', 'remittanceNoticeDate'];
const isBy = (of: Of) => (of.schemaName === JE ? REMITTANCE : ORIGIN);
const newOf = (of: Of) =>
  of.schemaName === JE ? 'ASKED_BEFORE_REMITTANCE' : 'ASKED_BEFORE_ORIGIN';

const refusal = async (run: () => Promise<unknown>): Promise<Any> => {
  try {
    await run();
  } catch (e) {
    return e;
  }
  return { code: 'done', message: '', details: {} };
};
const wait = () => new Promise((r) => setTimeout(r, 5));

/** What the cases do with a document `of` the company `fyo`. */
function doing(
  fyo: Any,
  write: (tool: string, input: Any) => Promise<Any>,
  openly: <T>(run: () => Promise<T>) => Promise<T>
) {
  const load = (of: Of): Promise<Any> =>
    fyo.doc.getDoc(of.schemaName, of.name, { skipDocumentCache: true });
  const set = async (of: Of, values: Any) => {
    await wait();
    await (await load(of)).setAndSync(values);
  };
  const ask = async (of: Of, action = 'submit') =>
    (await write('request_approval', { ...of, action })).approval.id as string;
  const page = async (id: string) =>
    (await describeApproval(fyo, (await getApproval(fyo, id)) as Any)) as Any;
  const approve = (id: string) => decideApproval(fyo, id, YES, TOKEN);
  const submit = (of: Of) => write('submit_document', of);
  const askBatch = async (documents: Of[]) =>
    (await write('request_batch_approval', { documents })).batch.id as string;
  const approveBatch = (id: string) => decideBatch(fyo, id, YES, TOKEN);
  const pageOfBatch = async (id: string) =>
    (await describeBatch(fyo, (await getBatch(fyo, id)) as Any, {
      checkCurrent: true,
    })) as Any;

  /** What `run` asks for and signs is as in v0.4.89: `of` lacks its fields. */
  const before = async <T>(of: Of, run: () => Promise<T>): Promise<T> => {
    const knex: Any = await knexOf(fyo);
    const row = () => knex(of.schemaName).where({ name: of.name });
    const had = await row().first(...isBy(of));
    const none = Object.fromEntries(isBy(of).map((f) => [f, null]));
    const put = async (values: Any) => {
      await row().update(values);
      fyo.doc.removeFromCache(of.schemaName, of.name);
    };
    await put(none);
    try {
      return await run();
    } finally {
      await put(had);
      await knex('AgentApprovalBatchItem')
        .where({ referenceName: of.name })
        .update({
          sourceHash: await sourceHashOf(fyo, of.schemaName, of.name),
        });
    }
  };
  /** Makes a used request what v0.4.89 stored. */
  const asBefore = async (of: Of, id: string) => {
    const knex: Any = await knexOf(fyo);
    const row = () => knex('AgentApproval').where({ name: id });
    const snapshot = JSON.parse((await row().first()).snapshot);
    for (const f of isBy(of)) delete (snapshot.document ?? snapshot)[f];
    await row().update({
      snapshot: JSON.stringify(snapshot),
      contentHash: contentHashOf(snapshot),
    });
  };
  /** As the program is when it stops between the posting and its end. */
  const cutOff = async (id: string, key: string) => {
    const knex: Any = await knexOf(fyo);
    await knex('AgentApproval')
      .where({ name: id })
      .update({ consumedAt: null, consumedBy: null, consumedByKey: null });
    return (await knex('AgentToolCall').where({ name: key }).update({
      status: 'pending',
      response: null,
      bootId: 'before',
    })) as number;
  };
  return {
    ...{ fyo, write, openly, load, set, ask, page, approve, submit },
    ...{ askBatch, approveBatch, pageOfBatch, before, asBefore, cutOff },
  };
}
type Doing = ReturnType<typeof doing>;

/** Goods came and went; its drafts are made from those goods documents. */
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
  const openly = async <T>(run: () => Promise<T>) => {
    isOpen = true;
    try {
      return await run();
    } finally {
      isOpen = false;
    }
  };
  const item = (await openly(() => g.item())) as string;
  const line = { item, quantity: 4, rate: 60000 };
  const origins = (await openly(async () => ({
    bill: [
      (await g.receive([line], '2026-11-01')).name,
      (await g.receive([line], '2026-11-01')).name,
    ],
    sale: [
      (await g.ship(item, '2026-11-02', 2)).name,
      (await g.ship(item, '2026-11-02', 2)).name,
    ],
  }))) as Record<'bill' | 'sale', string[]>;
  const originsOf = (kind: Kind) => origins[isOut(kind) ? 'sale' : 'bill'];
  /** A draft made from the first of them, or (`false`) from none. */
  const draft = (kind: Kind, isFrom = true): Promise<Of> =>
    openly(async () => {
      const schemaName = isOut(kind) ? SI : PI;
      const doc = g.fyo.doc.getNewDoc(schemaName, {
        party: isOut(kind) ? 'KH' : 'NCC',
        date: day('2026-11-03'),
        account: g.acc(isOut(kind) ? '131' : '331'),
        ...(isFrom ? { backReference: originsOf(kind)[0] } : {}),
      });
      await doc.append('items', {
        ...{ item, quantity: 1, rate: 100000 },
        account: g.acc(isOut(kind) ? '5111' : '3389'),
      });
      await doc.sync();
      if (kind === 'sale' || kind === 'bill')
        return { schemaName, name: doc.name as string };
      await doc.submit();
      const { name } = await g.write('create_draft_credit_note', {
        ...{ invoiceType: schemaName, invoice: doc.name, date: '2026-11-04' },
        returnReason: 'Hàng lỗi',
      });
      return { schemaName, name: String(name) };
    });
  return { ...doing(g.fyo, g.write, openly), draft, originsOf };
}

/** For each of `others`, set after the request; each time a new draft. */
async function changesShow(
  t: test.Test,
  c: Doing,
  draft: () => Promise<Of>,
  others: Any[]
) {
  for (const [i, other] of others.entries())
    for (const approved of [false, true]) {
      const what = `${Object.keys(other).join()} ${i}, ${
        approved ? 'approved' : 'waiting'
      }`;
      const of = await draft();
      const id = await c.ask(of);
      t.equal((await c.page(id)).current, true, `${what}: current at first`);
      if (approved) await c.approve(id);
      await c.set(of, other);
      const seen = await c.page(id);
      t.deepEqual(
        [seen.current, seen.staleCause],
        [false, undefined],
        `${what}: out of date, and it was edited`
      );
      const e = await refusal(() => (approved ? c.submit(of) : c.approve(id)));
      t.equal(e.code, 'APPROVAL_STALE', `${what}: refused`);
      t.notOk((await c.load(of)).submitted, `${what}: nothing posted`);
    }
}

async function oldOnesAreAskedAgain(
  t: test.Test,
  c: Doing,
  drafts: (() => Promise<Of>)[],
  plain: () => Promise<Of>
) {
  for (const [i, draft] of drafts.entries()) {
    const approved = i > 0;
    const what = approved ? 'approved' : 'waiting';
    const of = await draft();
    const cause = newOf(of);
    const id = await c.before(of, async () => {
      const asked = await c.ask(of);
      if (approved) await c.approve(asked);
      return asked;
    });
    t.equal((await c.page(id)).staleCause, cause, `${what}: says why`);
    const e = await refusal(() => (approved ? c.submit(of) : c.approve(id)));
    t.equal(e.code, 'APPROVAL_STALE', `${what}: asked for again`);
    t.ok(e.message.includes(staleCauseWords(cause as Any)), e.message);
    await c.approve(await c.ask(of));
    t.equal((await refusal(() => c.submit(of))).code, 'done', 'it posts');
  }
  const [a, b] = [await drafts[0](), await plain()];
  const batch = await c.before(a, async () => {
    const id = await c.askBatch([a, b]);
    await c.approveBatch(id);
    return id;
  });
  t.deepEqual(
    (await c.pageOfBatch(batch)).staleCauses,
    [{ ...a, cause: newOf(a) }],
    'a batch of approvals: its page names it'
  );
  const says = async () => {
    const e = await refusal(() => c.submit(a));
    t.equal(e.code, 'APPROVAL_STALE', 'in it: refused');
    return e.message as string;
  };
  const words =
    `wasn't edited, but approval batch ${batch} doesn't cover it any more. ` +
    `${staleCauseWords(newOf(a) as Any)}.`;
  t.ok((await says()).includes(words), 'and why');
  // A version since then gave its documents another column: the hash of the
  // rows that the batch has no longer comes out.
  await (await knexOf(c.fyo))('AgentApprovalBatchItem')
    .where({ referenceName: a.name })
    .update({ sourceHash: 'of an older version' });
  t.ok((await says()).includes(words), 'the same for an older batch');
  t.deepEqual(
    (await c.pageOfBatch(batch)).staleCauses,
    [{ ...a, cause: newOf(a) }],
    'and on its page'
  );
  const isEntry = a.schemaName === 'JournalEntry';
  t.equal((await refusal(() => c.submit(b))).code, 'done', 'the other posts');
  // And when it posts other amounts now, too.
  await (
    await knexOf(c.fyo)
  )('AgentApprovalBatchItem')
    .where({ referenceName: a.name })
    .update({ posting: await otherAmounts(c, a) });
  t.match(await says(), /It also posts differently[.:] .* Request it again/);
  await c.set(a, { [isEntry ? 'userRemark' : 'terms']: 'edited' });
  t.ok((await says()).includes(' changed after it was put in '), 'edited');
}

/** What its batch has of `of`'s posting, at other amounts. */
async function otherAmounts(c: Doing, of: Of) {
  const row = await (await knexOf(c.fyo))('AgentApprovalBatchItem')
    .where({ referenceName: of.name })
    .first();
  return JSON.stringify(
    (JSON.parse(row.posting as string) as Any[]).map((l) => ({
      ...l,
      ...(Number(l.debit) ? { debit: '7' } : { credit: '7' }),
    }))
  );
}

/** An older request, for a document that posts other amounts now. */
async function saysTheMoneyToo(
  t: test.Test,
  c: Doing,
  draft: () => Promise<Of>
) {
  for (const approved of [false, true]) {
    const of = await draft();
    const id = await c.before(of, async () => {
      const asked = await c.ask(of);
      if (approved) await c.approve(asked);
      return asked;
    });
    const tried = () =>
      refusal(() => (approved ? c.submit(of) : c.approve(id)));
    const same = (await tried()).message as string;
    t.notOk(same.includes('posts differently'), 'the same amounts: no word');
    const row = async () =>
      (await knexOf(c.fyo))('AgentApproval').where({ name: id });
    const [{ posting }] = await row();
    await (
      await knexOf(c.fyo)
    )('AgentApproval')
      .where({ name: id })
      .update({ posting: String(posting).replace(/100000/g, '90000') });
    const e = (await tried()).message as string;
    t.ok(
      new RegExp(
        `It also posts differently[.:] .* ${
          approved ? 'approved' : 'requested'
        }`
      ).test(e),
      e
    );
  }
}

/** Rejected, `other` set, asked for again: what the page says changed. */
async function rejectedSays(
  t: test.Test,
  c: Doing,
  of: Of,
  other: Any,
  expected: { changed: Any; words: RegExp },
  isOld = false
) {
  const id = isOld ? await c.before(of, () => c.ask(of)) : await c.ask(of);
  const no = { ...YES, decision: 'reject' as const, reason: 'not this one' };
  await decideApproval(c.fyo, id, no, TOKEN);
  await c.set(of, other);
  const next = await c.ask(of);
  const seen = await c.page(next);
  t.equal(seen.needsPerson, true, 'as before: a person decides');
  const { changed } = seen.rejectedBefore.last[0];
  t.deepEqual(changed, expected.changed, JSON.stringify(changed));
  const [rejection, now] = [
    (await getApproval(c.fyo, id)) as Any,
    (await getApproval(c.fyo, next)) as Any,
  ];
  const over = { by: id, why: 'NEEDS_PERSON' as const };
  t.match(await takenBackWords(c.fyo, now, over, rejection), expected.words);
}

/** Posted under a request from before: read as before, and cancelled. */
async function postedStaysPosted(t: test.Test, c: Doing, of: Of) {
  const id = await c.ask(of);
  await c.approve(id);
  const call = { ...of, idempotencyKey: `cut-off-${of.name}` };
  await c.write('submit_document', call);
  await c.asBefore(of, id);
  const seen = await c.page(id);
  t.notEqual(seen.effectiveStatus, 'stale', 'its page: not out of date');
  t.equal(seen.staleCause, undefined, 'and no cause');
  t.equal(seen.current, true, 'the document is as it was approved');
  const old = (await getApproval(c.fyo, id)) as Any;
  const now = postingContent(await c.load(of));
  t.notOk(contentMatches(old, now), 'its content has more now');
  t.ok(postedContentMatches(old, now), 'the rest is as signed');
  const field = isBy(of)[0];
  const signed = { contentHash: contentHashOf(now), snapshot: now };
  t.ok(postedContentMatches(signed, now), 'one that was signed: as it is');
  t.notOk(
    postedContentMatches(signed, { ...now, [field]: '1999' }),
    'another one than was signed is still seen'
  );
  t.equal(await c.cutOff(id, call.idempotencyKey), 1, 'cut off after posting');
  t.equal(
    (await refusal(() => c.write('submit_document', call))).code,
    'done',
    'the same call finishes'
  );
  t.ok((await getApproval(c.fyo, id))?.consumedAt, 'under its own approval');
  await c.before(of, async () => c.approve(await c.ask(of, 'cancel')));
  const undo = () => c.write('cancel_document', of);
  const e = await refusal(undo);
  t.equal(e.code, 'APPROVAL_STALE', 'an old request to cancel: again');
  t.ok(e.message.includes(staleCauseWords(newOf(of) as Any)), e.message);
  await c.approve(await c.ask(of, 'cancel'));
  t.equal((await refusal(undo)).code, 'done', 'then it is cancelled');
}

for (const kind of KINDS) {
  test(`${kind}: what it was made from is signed, where it is`, async (t) => {
    const c = await company();
    const of = await c.draft(kind);
    const { snapshot } = await c.page(await c.ask(of));
    t.equal(snapshot.backReference, c.originsOf(kind)[0]);
    const plain = await c.draft(kind, false);
    const content = (await c.page(await c.ask(plain))).snapshot;
    t.notOk('backReference' in content, 'from none: no field');
    await closeAll();
  });

  test(`${kind}: another goods document after the request`, async (t) => {
    const c = await company();
    await changesShow(t, c, () => c.draft(kind), [
      { backReference: c.originsOf(kind)[1] },
      { backReference: null },
    ]);
    await changesShow(t, c, () => c.draft(kind, false), [
      { backReference: c.originsOf(kind)[0] },
    ]);
    await closeAll();
  });

  test(`${kind}: requests from before it was signed`, async (t) => {
    const c = await company();
    const draft = () => c.draft(kind);
    await oldOnesAreAskedAgain(t, c, [draft, draft], () =>
      c.draft(kind, false)
    );
    await saysTheMoneyToo(t, c, draft);
    await closeAll();
  });

  test(`${kind}: rejected for what it was made from`, async (t) => {
    const c = await company();
    const [was, now] = c.originsOf(kind);
    await rejectedSays(
      t,
      c,
      await c.draft(kind),
      { backReference: now },
      {
        changed: { madeFrom: { was, now } },
        words: /only which goods document it was made from has changed since/,
      }
    );
    await rejectedSays(
      t,
      c,
      await c.draft(kind),
      { backReference: now },
      {
        changed: { madeFrom: { was: null, now } },
        words: /didn't show which goods document it was made from\)/,
      },
      true
    );
    await closeAll();
  });

  test(`${kind}: posted under such a request`, async (t) => {
    const c = await company();
    await postedStaysPosted(t, c, await c.draft(kind));
    await closeAll();
  });
}

let isOpenVn = true;
const vn = getTestFyo({
  postingGate: {
    ...approvalsPostingGate,
    check: (request: Any, fyo: Any) =>
      isOpenVn
        ? Promise.resolve({ allow: true, ref: 'setup' })
        : approvalsPostingGate.check(request, fyo),
  } as Any,
});
setupVnTestFyo(vn, __filename, { fiscalYear: 2025 });

test('a profit remittance: its year and the day of the notice', async (t) => {
  isOpenVn = false;
  // closeAll of the companies above has taken it away.
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  let seq = 0;
  const c = doing(
    vn,
    async (tool, input) =>
      (
        await invokeAgentTool(vn, tool, {
          ...{ idempotencyKey: `origin-${++seq}`, agentId: 'agent-1' },
          ...{ reason: 'test', ...input },
        })
      ).result,
    (run) => run()
  );
  /** Paid in 2025, so it can be approved with what is missing in words. */
  const draft = async (more: Any = {}): Promise<Of> => {
    const its = await c.write('create_draft_journal_entry', {
      date: '2025-12-15',
      lines: [
        { account: '4212', debit: '1000000' },
        { account: '3388-05', credit: '1000000' },
      ],
      ...more,
    });
    return { schemaName: JE, name: String(its.name ?? its.draft?.name) };
  };
  const YEAR = { profitRemittanceYear: '2024' };
  const NOTICE = { ...YEAR, remittanceNoticeDate: '2025-12-01' };
  const of = await draft(NOTICE);
  const { snapshot } = await c.page(await c.ask(of));
  t.deepEqual(
    REMITTANCE.map((f) => snapshot[f]),
    ['2024', '2025-12-01'],
    'both are signed'
  );
  const plain = (await c.page(await c.ask(await draft()))).snapshot;
  t.notOk(
    REMITTANCE.some((f) => f in plain),
    'another entry: no field'
  );
  await changesShow(t, c, () => draft(NOTICE), [
    { profitRemittanceYear: '2023' },
    { remittanceNoticeDate: day('2025-12-02') },
    { remittanceNoticeDate: null },
  ]);
  await changesShow(t, c, () => draft(YEAR), [
    { remittanceNoticeDate: day('2025-12-02') },
  ]);
  await changesShow(t, c, () => draft(), [YEAR]);
  await oldOnesAreAskedAgain(
    t,
    c,
    [() => draft(NOTICE), () => draft(YEAR)],
    () => draft()
  );
  const later = { remittanceNoticeDate: day('2025-12-02') };
  const now = { year: '2024', noticeDate: '2025-12-02' };
  await rejectedSays(t, c, await draft(NOTICE), later, {
    changed: { remittance: { was: { ...now, noticeDate: '2025-12-01' }, now } },
    words: /only the year whose profit it remits and the day of the notice has/,
  });
  await rejectedSays(
    t,
    c,
    await draft(NOTICE),
    later,
    {
      changed: { remittance: { was: null, now } },
      words: /didn't show the year whose profit it remits/,
    },
    true
  );
  await postedStaysPosted(t, c, await draft(NOTICE));
  t.end();
});
closeTestFyo(vn, __filename);

test('the reason, and free goods, by what was signed', (t) => {
  const content = (more: Any, line: Any = {}) => ({
    ...{ schemaName: SI, grandTotal: '100.00', ...more },
    items: [{ item: 'A', ...line }, { item: 'B' }],
  });
  const why = (was: Any, now: Any, unedited = true) =>
    whyStale({ contentHash: contentHashOf(was), snapshot: was }, now, unedited)
      ?.cause;
  const none = content({});
  const from = { backReference: 'SHPM-1' };
  const NEW = 'ASKED_BEFORE_ORIGIN';
  t.equal(why(none, content(from)), NEW, 'what it was made from');
  t.equal(why(none, content(from, { batch: 'L1' })), NEW, 'and a batch');
  t.equal(why(none, content({}, { isFreeItem: true })), NEW, 'a free line');
  t.equal(why(none, content(from), false), undefined, 'edited: it says so');
  t.equal(
    why(content({}, { batch: 'L1' }), content(from, { batch: 'L1' })),
    NEW,
    'the batch was signed already'
  );
  t.equal(
    why(content({}, { batch: 'L2' }), content(from, { batch: 'L1' })),
    undefined,
    'another batch as well'
  );
  t.equal(
    why(none, { ...content(from), grandTotal: '90.00' }),
    undefined,
    'another total as well'
  );
  t.equal(why(content(from), none), undefined, 'one was signed: an edit');
  const cancel = (document: Any) => ({ action: 'cancel', document });
  t.equal(why(cancel(none), cancel(content(from))), NEW, 'to cancel');
  const entry = (more: Any) => ({
    schemaName: JE,
    date: '2025-12-15',
    ...more,
  });
  t.equal(
    why(entry({}), entry({ profitRemittanceYear: '2024' })),
    'ASKED_BEFORE_REMITTANCE'
  );
  const invoice = (isFreeItem: Any): Any => ({
    ...{ schemaName: SI, items: [{ item: 'A', isFreeItem }], taxes: [] },
    ...{ fyo: vn, get: () => null },
  });
  const linesOf = (free: Any) => postingContent(invoice(free)).items as Any[];
  t.equal(linesOf(true)[0].isFreeItem, true, 'a free line is signed as one');
  t.notOk('isFreeItem' in linesOf(false)[0], 'any other as before');
  t.end();
});
