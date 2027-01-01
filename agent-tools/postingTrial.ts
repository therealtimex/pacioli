/**
 * Issue 259: an approval is kept only when what it approves really posts.
 *
 * At approving, in one transaction: the decision is recorded, the documents
 * are posted in order by the same code that posts them later, through the
 * unchanged posting gate, and the postings are rolled back to a savepoint. If
 * one is refused, the approval is rolled back too, with posting's reason.
 *
 * At asking there is no approval yet, so a copy of each document is submitted
 * up to the point where the gate would be asked, where it always stops.
 *
 * Issue 328: a cancel likewise, by the code that cancels later. What the core
 * refuses only after the gate (its afterCancel) is found at approving, so
 * nothing said at asking promises that it will go through.
 *
 * A trial ends as a real posting does, with its `submit:` or `cancel:` event:
 * nothing may listen to one of these and write.
 *
 * Nothing loaded before or during a trial may be used after it: what it
 * changed is gone (models/dbTransaction.ts empties the document cache).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import Observable from 'fyo/utils/observable';
import { clearPostedReadingCaches } from 'models/baseModels/Invoice/Invoice';
import { keepingCoupons } from 'models/baseModels/Invoice/couponsKept';
import { withDbTransaction } from 'models/dbTransaction';
import { RETURN_CHECK } from 'models/inventory/costsTaken';
import { creditFirst } from 'models/inventory/creditFirst';
import { leaveCancelWaiting } from './cancelWords';
import {
  namedSteps,
  sayCreditFirst,
  wholeOrder,
  withCheck,
  withOwnCheck,
} from './creditCheck';
import type { CreditCheck, NamedSteps } from './creditCheck';
import { AgentToolError, toAgentToolError } from './errors';
import type { WayFirst } from './receiptCancelOrder';
import { runAsApprover } from './selfApproval';

/** Thrown to roll a trial back; never leaves this file. */
class RolledBack extends Error {}

const turn = () => new Promise<void>((done) => setImmediate(done));
const pause = (ms: number) =>
  new Promise<void>((done) => {
    setTimeout(done, ms);
  });

type Method = (...args: unknown[]) => unknown;

/** What didn't happen, said at the end of an error: at deciding, at asking. */
const NOT_APPROVED = 'Nothing was approved.';
const NOT_ASKED = 'No approval was requested.';

/** The core's words as a sentence, so that the next one doesn't run into it. */
export const sentence = (text: string) =>
  /[.!?…]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`;

/**
 * Counts the calls on the company's database that haven't ended, so that a
 * write nobody waits for can't land after the rollback and be kept with the
 * approval (issue 300 was one). It can't see one that a timer starts later:
 * nothing a posting runs does that, and nothing new may.
 */
function watchDatabase(fyo: Fyo) {
  const db = fyo.db as unknown as Record<string, unknown>;
  const own = new Map<string, PropertyDescriptor | undefined>();
  let running = 0;
  const wrap = (name: string) => {
    const method = db[name] as Method;
    own.set(name, Object.getOwnPropertyDescriptor(db, name));
    Object.defineProperty(db, name, {
      configurable: true,
      enumerable: true,
      writable: true,
      value: (...args: unknown[]) => {
        const out = method.apply(db, args);
        if (!(out instanceof Promise)) return out;
        running++;
        const ended = () => {
          running--;
        };
        out.then(ended, ended);
        return out;
      },
    });
  };
  for (
    let level: object | null = db;
    level && level !== Object.prototype;
    level = Object.getPrototypeOf(level) as object | null
  )
    for (const [name, property] of Object.entries(
      Object.getOwnPropertyDescriptors(level)
    ))
      if (
        name !== 'constructor' &&
        typeof property.value === 'function' &&
        !own.has(name)
      )
        wrap(name);
  return {
    /** Waits until nothing runs, two turns in a row. */
    async ended(outcome: string, limit = 10_000) {
      const start = performance.now();
      for (let quiet = 0; quiet < 2; ) {
        await turn();
        if (!running) {
          quiet++;
          continue;
        }
        quiet = 0;
        if (performance.now() - start > limit)
          throw new AgentToolError(
            'EXECUTION_ERROR',
            `Trying the posting left a write running, so nothing can be said about it. ${outcome} Try again; if it stays, report it.`
          );
        await pause(1);
      }
    },
    stop() {
      for (const [name, property] of own)
        if (property) Object.defineProperty(db, name, property);
        else delete db[name];
    },
  };
}

/** Runs `fn` and undoes everything it wrote, also when it throws. */
export async function undone<T>(
  fyo: Fyo,
  fn: () => Promise<T>,
  outcome = NOT_APPROVED
): Promise<T> {
  const watch = watchDatabase(fyo);
  let out: { value: T } | undefined;
  try {
    await withDbTransaction(fyo, async () => {
      try {
        out = { value: await fn() };
      } finally {
        await watch.ended(outcome);
      }
      throw new RolledBack();
    });
  } catch (error) {
    if (!(error instanceof RolledBack)) throw error;
  } finally {
    watch.stop();
    clearPostedReadingCaches();
  }
  return out!.value;
}

/** The reason given when posting has no code of its own. */
export const NO_CODE = 'POSTING_WOULD_REFUSE';
const NO_CANCEL_CODE = 'CANCEL_WOULD_REFUSE';

export type PostingRefusal = {
  schemaName: string;
  name: string;
  /** Its place in the batch, from 1, and how many the batch has. */
  place?: { at: number; of: number };
  /** Posting's most precise code, else NO_CODE. */
  reason: string;
  coreCode?: string;
  message: string;
  /** Drafts it may be waiting for (draftsBefore), when there are any. */
  waitsFor?: DraftRef[];
  /** A cancel's: all that goes first, where the refusal worked it out. */
  first?: WayFirst;
  /** A cancel's: the documents the refusal itself names to go first. */
  steps?: NamedSteps;
};
export type DraftRef = { schemaName: string; name: string };

/** Posting's own words and code. An error that is no refusal is thrown. */
function refusalOf(
  item: { schemaName: string; name: string },
  error: { code: string; error: string; details: unknown },
  outcome: string,
  tried: 'posting' | 'cancel' = 'posting'
): PostingRefusal {
  if (error.code === 'EXECUTION_ERROR')
    throw new AgentToolError(
      'EXECUTION_ERROR',
      `Trying the ${tried} of ${item.schemaName} ${
        item.name
      } failed: ${sentence(error.error)} ${outcome}`.trim(),
      {
        ...(error.details as Record<string, unknown> | null),
        schemaName: item.schemaName,
        name: item.name,
      }
    );
  const details = (error.details ?? {}) as Record<string, unknown>;
  const text = (value: unknown) =>
    typeof value === 'string' ? value : undefined;
  // The core's code; for a refusal of the gate itself, the gate's.
  const coreCode =
    text(details.coreCode) ??
    (['BUSINESS_RULE_VIOLATION', 'VALIDATION_ERROR'].includes(error.code)
      ? undefined
      : error.code);
  return {
    schemaName: item.schemaName,
    name: item.name,
    // The more precise one, when posting gives both.
    reason:
      text(details.reason) ??
      coreCode ??
      (tried === 'cancel' ? NO_CANCEL_CODE : NO_CODE),
    ...(coreCode ? { coreCode } : {}),
    // Without the tools' names, when the refusal gives it so: a page shows it.
    message: text(details.words) ?? error.error,
    ...(text(details.way) ? { first: details as unknown as WayFirst } : {}),
  };
}

const asRefusal = (
  item: { schemaName: string; name: string },
  error: unknown,
  outcome: string,
  tried?: 'posting' | 'cancel'
) => {
  const e = toAgentToolError(error);
  const steps = tried === 'cancel' ? namedSteps(error) : null;
  return {
    ...refusalOf(
      item,
      { code: e.code, error: e.message, details: e.details },
      outcome,
      tried
    ),
    ...(steps ? { steps } : {}),
  };
};

/** The same of a cancel, with all that goes first. */
const cancelRefused = async (
  fyo: Fyo,
  item: { schemaName: string; name: string },
  error: unknown,
  outcome: string
): Promise<PostingRefusal> =>
  asRefusal(item, await wholeOrder(fyo, item, error), outcome, 'cancel');

/**
 * Inside the transaction that recorded the approval: posts the document as
 * its later posting will, undoes that, and throws posting's reason if it was
 * refused, which takes the approval back with it.
 */
export async function assertApprovedPosts(
  fyo: Fyo,
  approval: {
    id: string;
    schemaName: string;
    name: string;
    draftedBy?: string | null;
  }
): Promise<void> {
  const { loadDoc } = await import('./helpers');
  const { submitChecked } = await import('./tools/invoices');
  const post = async () => {
    const doc = await loadDoc(fyo, approval.schemaName, approval.name, 'id');
    await submitChecked(fyo, doc);
  };
  const refusal = await undone(fyo, async () => {
    try {
      await (approval.draftedBy ? runAsApprover(post) : post());
      return null;
    } catch (error) {
      return asRefusal(approval, error, NOT_APPROVED);
    }
  });
  if (!refusal) return;
  refusal.waitsFor = await draftsBefore(fyo, approval);
  throw refusedAtDecision(`Approval ${approval.id}`, refusal);
}

/** The same for a batch, in its order, by the code that posts batches. */
export async function assertApprovedBatchPosts(
  fyo: Fyo,
  batch: { id: string; draftedBy?: string | null },
  items: { schemaName: string; name: string }[]
): Promise<void> {
  const { postApprovedBatch } = await import('./tools/batches');
  const post = () =>
    postApprovedBatch(
      fyo,
      { batchId: batch.id },
      { agentId: 'trial', key: `trial-${batch.id}` }
    );
  const refusal = await undone(fyo, async () => {
    const out = await (batch.draftedBy ? runAsApprover(post) : post());
    const stop = out.stoppedAt;
    if (!stop) {
      if (out.complete) return null;
      throw new AgentToolError(
        'EXECUTION_ERROR',
        `Trying the posting of approval batch ${batch.id} ended before its last document. Nothing was approved.`
      );
    }
    const at = items.findIndex(
      (i) => i.schemaName === stop.schemaName && i.name === stop.name
    );
    return {
      ...refusalOf(stop, stop, NOT_APPROVED),
      place: { at: at + 1, of: items.length },
    };
  });
  if (!refusal) return;
  // Those before it in the batch posted in the trial: it didn't wait for them.
  const posted = items.slice(0, refusal.place.at - 1);
  refusal.waitsFor = (await draftsBefore(fyo, refusal)).filter(
    (d) =>
      !posted.some((p) => p.schemaName === d.schemaName && p.name === d.name)
  );
  throw refusedAtDecision(`Approval batch ${batch.id}`, refusal);
}

/**
 * How the drafts it may be waiting for are said. Posting's own words name
 * neither them nor the way out, and can point to a wrong one.
 */
const waiting = (drafts: DraftRef[] = []) =>
  drafts.length
    ? `It may be waiting for ${drafts
        .map((d) => `${d.schemaName} ${d.name}`)
        .join(', ')}, still a draft: post that first`
    : 'If it waits for another draft (its invoice, a credit note, an earlier entry), post that one first';

function refusedAtDecision(what: string, r: PostingRefusal): AgentToolError {
  const { place } = r;
  const before = !place
    ? ''
    : place.at === 1
    ? ` It is the first of ${place.of} in the batch.`
    : ` It is document ${place.at} of ${place.of} in the batch; ${
        place.at === 2 ? 'the one' : `the ${place.at - 1}`
      } before it would post.`;
  return new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${what} can't be approved: posting would refuse ${r.schemaName} ${
      r.name
    }. ${sentence(
      r.message
    )}${before} Nothing was approved; you can still reject it. ${waiting(
      r.waitsFor
    )} and then approve this, or have both asked for in ${
      place ? 'a new' : 'one'
    } batch, in posting order.`,
    {
      field: 'id',
      reason: r.reason,
      ...(r.coreCode ? { coreCode: r.coreCode } : {}),
      ...(r.waitsFor?.length ? { waitsFor: r.waitsFor } : {}),
      schemaName: r.schemaName,
      name: r.name,
      postingRefused: {
        message: sentence(r.message),
        ...(place ? { place } : {}),
      },
    }
  );
}

/**
 * Forgets every document but the settings, which are kept as they are. What a
 * rehearsal changed in memory before the gate is not in the file, and the
 * next one of its batch must not read it.
 */
function forgetDocuments(fyo: Fyo) {
  fyo.doc.docs = new Observable();
  for (const [name, single] of Object.entries(fyo.doc.singles))
    if (single) fyo.doc.docs.set(name, { [name]: single });
}

/** Where a rehearsal always stops: before the gate is asked. */
class ReachedTheGate extends Error {}

/**
 * Submits a fresh copy up to the point where the gate would be asked; the
 * reason it doesn't get there, or null. Call it inside `undone`. It can't
 * post: the copy's own gate step only throws. It takes submit()'s two steps
 * itself: submit() reloads every setting when it ends in a throw, as this
 * always does, and a batch has hundreds. `tillSession`: as if a person had
 * approved that session's batch (issue 325), so that it says what will happen.
 */
export async function rehearse(
  fyo: Fyo,
  item: { schemaName: string; name: string },
  outcome = NOT_ASKED,
  action: 'submit' | 'cancel' = 'submit',
  tillSession: string | null = null
): Promise<PostingRefusal | null> {
  const { assertSubmittable } = await import('./tools/invoices');
  const { assertNoPostedInvoiceFrom } = await import('./stockLinkView');
  const copy: Doc = fyo.doc.getNewDoc(
    item.schemaName,
    { name: item.name },
    false
  );
  await copy.load();
  copy._checkPostingGate = () => Promise.reject(new ReachedTheGate());
  try {
    await fyo.db.savepoint('pacioli_rehearsal');
  } catch (error) {
    // One that was still open was undone.
    forgetDocuments(fyo);
    throw error;
  }
  try {
    if (action === 'cancel') {
      await assertNoPostedInvoiceFrom(fyo, copy);
      await copy.trigger('beforeCancel');
      await copy.setAndSync('cancelled', true);
    } else {
      await assertSubmittable(fyo, copy, tillSession);
      await keepingCoupons(copy, async () => {
        await copy.trigger('beforeSubmit');
        await copy.setAndSync('submitted', true);
      });
    }
  } catch (error) {
    if (action === 'cancel') await sayCreditFirst(fyo, error, item);
    if (error instanceof ReachedTheGate) return null;
    return action === 'cancel'
      ? await cancelRefused(fyo, item, error, outcome)
      : asRefusal(item, error, outcome, 'posting');
  } finally {
    await fyo.db.rollbackToSavepoint('pacioli_rehearsal');
    forgetDocuments(fyo);
  }
  throw new AgentToolError(
    'EXECUTION_ERROR',
    `${item.schemaName} ${item.name}: its rehearsal passed the posting gate's place. Nothing was kept. Report it.`
  );
}

/**
 * The drafts this one may be waiting for: what it settles, returns or was made
 * from, and for a payment also their credit notes.
 */
async function draftsBefore(
  fyo: Fyo,
  item: { schemaName: string; name: string }
): Promise<DraftRef[]> {
  const doc = (await fyo.doc.getDoc(item.schemaName, item.name, {
    skipDocumentCache: true,
  })) as Doc & Record<string, unknown>;
  type Row = { referenceType?: string; referenceName?: string };
  const named = [
    ...((doc.for as Row[] | undefined) ?? []),
    ...((doc.accounts as Row[] | undefined) ?? []),
  ].map((r) => [r.referenceType, r.referenceName]);
  for (const field of ['returnAgainst', 'backReference'])
    named.push([
      (fyo.getField(item.schemaName, field) as { target?: string } | undefined)
        ?.target,
      doc[field] as string | undefined,
    ]);
  const out = new Map<string, DraftRef>();
  const add = async (schemaName: string, filters: Record<string, string>) => {
    for (const { name } of (await fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      filters: { ...filters, submitted: false },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[])
      if (schemaName !== item.schemaName || name !== item.name)
        out.set(`${schemaName} ${name}`, { schemaName, name });
  };
  for (const [schemaName, name] of named) {
    if (!schemaName || !name || !fyo.getField(schemaName, 'submitted'))
      continue;
    await add(schemaName, { name });
    if (
      item.schemaName === 'Payment' &&
      fyo.getField(schemaName, 'returnAgainst')
    )
      await add(schemaName, { returnAgainst: name });
  }
  return [...out.values()];
}

/** At asking for one document: refused with posting's reason, before anyone decides. */
export async function assertWouldPost(
  fyo: Fyo,
  item: { schemaName: string; name: string }
): Promise<void> {
  const refusal = await undone(fyo, () => rehearse(fyo, item), NOT_ASKED);
  if (!refusal) return;
  const waitsFor = await draftsBefore(fyo, item);
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `name: posting would refuse ${item.schemaName} ${item.name}. ${sentence(
      refusal.message
    )} ${NOT_ASKED} ${waiting(
      waitsFor
    )}, or ask for approval of both in one batch, in posting order.`,
    {
      field: 'name',
      reason: refusal.reason,
      ...(refusal.coreCode ? { coreCode: refusal.coreCode } : {}),
      ...(waitsFor.length ? { waitsFor } : {}),
      schemaName: item.schemaName,
      name: item.name,
    }
  );
}

/** A document that a refused cancel names, and whether it is still a draft. */
type InTheWay = DraftRef &
  CreditCheck & {
    status: 'draft' | 'posted';
    /** A draft that a request still holds, and what frees it. */
    held?: { by: string[]; words: string };
  };

/**
 * The documents made from this one, or its returns, that the refusal names.
 * The core says only their numbers; a draft can't be cancelled, only
 * discarded, so which it is decides what to do.
 */
async function inTheWay(
  fyo: Fyo,
  item: DraftRef,
  { message, first, steps }: PostingRefusal
): Promise<InTheWay[]> {
  if (first) return withHolds(fyo, inTheWayOf(first));
  const out: InTheWay[] = [];
  // Issue 485: those the refusal names, in its order; then what is linked.
  for (const { schemaName, name } of steps?.first ?? []) {
    const isPosted = await fyo.getValue(schemaName, name, 'submitted');
    out.push({ schemaName, name, status: isPosted ? 'posted' : 'draft' });
  }
  if (steps?.isAll) return withOwnCheck(fyo, item, await withHolds(fyo, out));
  const named = new Set(message.split(/[\s,;:()]+|\.(?=\s|$)/));
  for (const schemaName of [
    'SalesInvoice',
    'PurchaseInvoice',
    'Shipment',
    'PurchaseReceipt',
  ])
    for (const link of ['returnAgainst', 'backReference']) {
      const field = fyo.getField(schemaName, link) as
        | { target?: string }
        | undefined;
      if (field?.target !== item.schemaName) continue;
      for (const row of (await fyo.db.getAllRaw(schemaName, {
        fields: ['name', 'submitted'],
        filters: { [link]: item.name, cancelled: false },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string; submitted: unknown }[])
        if (named.has(row.name) && !out.some((d) => d.name === row.name))
          out.push({
            schemaName,
            name: row.name,
            status: Number(row.submitted) ? 'posted' : 'draft',
          });
    }
  const held = await withHolds(fyo, out);
  // Where the refusal asks it of the return itself, its data do too.
  return message.includes(RETURN_CHECK) ? withOwnCheck(fyo, item, held) : held;
}

/** The same of a refusal that knows all of them, in their order. */
const inTheWayOf = ({ cancelFirst, discardFirst }: WayFirst): InTheWay[] =>
  discardFirst
    ? [{ ...discardFirst, status: 'draft' }]
    : (cancelFirst ?? []).map(({ schemaName, name }) => ({
        schemaName,
        name,
        status: 'posted',
      }));

async function withHolds(fyo: Fyo, docs: InTheWay[]): Promise<InTheWay[]> {
  const posted = docs.filter((d) => d.status === 'posted');
  const out = withCheck(docs, await creditFirst(fyo, posted));
  const { discardCovers, wayToFree } = await import('./lapse');
  for (const d of out) {
    if (d.status !== 'draft') continue;
    const covers = await discardCovers(fyo, d.schemaName, d.name);
    const by = [...covers.approvals, ...covers.batches].map(
      (a) => `${a.id} (${a.status})`
    );
    if (by.length) d.held = { by, words: wayToFree(covers, d) };
  }
  return out;
}

/** What to do about them first, with the tool for each; '' for none. */
const clearTheWay = (docs: InTheWay[], { steps }: PostingRefusal) =>
  // Issue 485: such a refusal says the order itself, or to cancel nothing.
  (steps?.isAll ? [] : docs)
    .map(({ schemaName, name, status }) =>
      status === 'draft'
        ? `discard the draft ${schemaName} ${name} (discard_draft { schemaName: "${schemaName}", name: "${name}" })`
        : `cancel ${schemaName} ${name} (request_approval { schemaName: "${schemaName}", name: "${name}", action: "cancel" })`
    )
    .join(', and ');

/** Discarding a draft that is held is refused: its way out comes with it. */
const heldWords = (docs: InTheWay[]) =>
  docs
    .map(({ name, held }) =>
      held
        ? ` ${name} is in ${held.by.join(
            ', '
          )}, so discard_draft refuses it for now. ${held.words}`
        : ''
    )
    .join('');

const cancelDetails = (field: string, r: PostingRefusal, docs: InTheWay[]) => ({
  field,
  action: 'cancel',
  reason: r.reason,
  ...(r.coreCode ? { coreCode: r.coreCode } : {}),
  schemaName: r.schemaName,
  name: r.name,
  ...(docs.length ? { inTheWay: docs } : {}),
  ...(r.first?.cancelFirst ? { cancelFirst: r.first.cancelFirst } : {}),
  postingRefused: {
    // A page shows the documents under it: what to check goes before them.
    message: [sentence(r.message), r.first?.checkFirst]
      .filter(Boolean)
      .join(' '),
  },
});

/**
 * Issue 328: `assertApprovedPosts` for a cancel. `cancelChecked` is all that
 * cancel_document asks: the checks for payments, an e-invoice, used points and
 * later costs, which also run before this to say what to do, are the core's or
 * the gate's own. Always as the agent's: a page never asks for a cancel, so no
 * cancel has a `draftedBy` (else this needs runAsApprover, as a posting does).
 */
export async function assertApprovedCancels(
  fyo: Fyo,
  approval: { id: string; schemaName: string; name: string }
): Promise<void> {
  const { loadDoc } = await import('./helpers');
  const { cancelChecked } = await import('./tools/invoices');
  const refusal = await undone(fyo, async () => {
    try {
      const doc = await loadDoc(fyo, approval.schemaName, approval.name, 'id');
      await cancelChecked(fyo, doc);
      return null;
    } catch (error) {
      return await cancelRefused(fyo, approval, error, NOT_APPROVED);
    }
  });
  if (!refusal) return;
  const docs = await inTheWay(fyo, approval, refusal);
  const { first } = refusal;
  if (first)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Approval ${approval.id} can't be approved: cancelling ${
        approval.schemaName
      } ${approval.name} would be refused. ${sentence(
        refusal.message
      )} Nothing was approved.${
        docs.length
          ? ` ${first.way}${heldWords(docs)} Don't reject it for this: once ` +
            `that is done, approve this same request.`
          : ''
      }`,
      cancelDetails('id', refusal, docs)
    );
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `Approval ${approval.id} can't be approved: cancelling ${
      approval.schemaName
    } ${approval.name} would be refused. ${sentence(
      refusal.message
    )} ${leaveCancelWaiting(
      clearTheWay(docs, refusal) || undefined
    )}${heldWords(docs)}`,
    cancelDetails('id', refusal, docs)
  );
}

/** Issue 328: `assertWouldPost` for a cancel, as far as the gate. */
export async function assertWouldCancel(
  fyo: Fyo,
  item: { schemaName: string; name: string }
): Promise<void> {
  const refusal = await undone(
    fyo,
    () => rehearse(fyo, item, NOT_ASKED, 'cancel'),
    NOT_ASKED
  );
  if (!refusal) return;
  const docs = await inTheWay(fyo, item, refusal);
  const { first } = refusal;
  if (first)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `name: cancelling ${item.schemaName} ${
        item.name
      } would be refused. ${sentence(refusal.message)} ${NOT_ASKED}${
        docs.length ? ` ${first.way}${heldWords(docs)}` : ''
      }`,
      cancelDetails('name', refusal, docs)
    );
  const step = clearTheWay(docs, refusal);
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `name: cancelling ${item.schemaName} ${
      item.name
    } would be refused. ${sentence(refusal.message)} ${NOT_ASKED}${
      step ? ` First ${step}, then ask again.${heldWords(docs)}` : ''
    }`,
    cancelDetails('name', refusal, docs)
  );
}
