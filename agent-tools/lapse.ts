/**
 * Lead's discard rule (after #19): decisions stay final; what changes is
 * what "would post it" means for discard_draft.
 *
 * An approval or batch covers a draft only while it can still post it:
 * pending, or approved, unused, not lapsed, and holding the draft's current
 * content. Issue 408: one that today's approver key can't check, or whose
 * approver's sign-in it hasn't signed, covers it too, though it posts nothing.
 * Then:
 * - **stale** (the content differs): it can never post the draft, so it
 *   doesn't block the discard;
 * - **current, and a submit under it was refused** by a core or tool rule
 *   (recorded at submit: `submitRefused`, approvalEvents.ts): the discard is
 *   allowed, and appends `lapsed` to it. A lapsed batch posts none of its
 *   other drafts either;
 * - **current, never refused:** it still blocks, as before;
 * - agent r216 (lead): **a year-end closing draft posting would refuse now**
 *   (the very check posting asks, assertClosingPostable): the discard is
 *   allowed, as if a submit had been tried, and appends `lapsed` with
 *   posting's code (e.g. CLOSING_YEAR_START_STALE). Judged at the discard:
 *   a close that reads current again (the late entry cancelled) still
 *   blocks. A discard posts nothing; the decision is never rewritten.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import {
  CANCEL_REFUSAL_CODES,
  SUBMIT_REFUSAL_CODES,
  eventsOf,
  recordApprovalEvent,
  refusalOf,
} from './approvalEvents';
import type {
  ApprovalAction,
  ApprovalRecord,
  SignatureCheck,
} from './approvals';
import {
  approvalContent,
  approvalSignatureCheck,
  contentMatches,
  describeApproval,
  getApproval,
  listApprovalRecords,
  loadProjected,
  uncheckable,
} from './approvals';
import type { BatchRecord } from './batches';
import {
  AGENT_APPROVAL_BATCH_ITEM,
  CANT_POST,
  batchItemStates,
  batchSignatureCheck,
  getBatch,
  getBatchItem,
  getBatchItems,
  rowsUnchanged,
} from './batches';
import { AgentToolError, toAgentToolError } from './errors';
import { blockedBatch } from './batchRest';
import type { Decision } from './lastDecision';
import {
  batchDecision,
  overruledBy,
  rejectionsAgainst,
  rejectionsOf,
} from './lastDecision';
import {
  assertClosingPostable,
  CLOSING_ENTRY_TYPE,
  ClosingError,
  vnCloseDrafts,
} from 'models/closing/yearEnd';
import {
  DISCOUNT_MOVED,
  VAT_ON_GOODS,
  MONEY_MOVED,
  VAT_DEDUCTED,
  VAT_IN_COST,
} from './postingPreview';
import { currentOrigin, originOf } from './selfApproval';
import {
  isWayEnded,
  APPROVER_REVOKED,
  APPROVER_SIGN_IN_UNVERIFIED,
  keepUnverifiedLapse,
  keyOf,
  lapseNow,
  signInEndOf,
} from './signInEnd';

/** The draft's submit content as it would post now, or null if it can't. */
async function currentContent(fyo: Fyo, schemaName: string, name: string) {
  try {
    return approvalContent(
      await loadProjected(fyo, schemaName, name),
      'submit'
    );
  } catch {
    return null;
  }
}

/**
 * Whether a rejection took back this approval of the document. Its own
 * rejections are read once for each action, when first asked for.
 */
function takenBackRead(fyo: Fyo, schemaName: string, name: string) {
  const read = new Map<ApprovalAction, ReturnType<typeof rejectionsOf>>();
  return async (a: Decision): Promise<boolean> => {
    const { action } = a;
    const of = { schemaName, name, action };
    if (!read.has(action)) read.set(action, rejectionsOf(fyo, of));
    const own = await read.get(action)!;
    const now = { ...a, schemaName, name };
    return Boolean(overruledBy(a, await rejectionsAgainst(fyo, now, own)));
  };
}

/**
 * The approval or batch under which a submit of the draft would post now
 * (approved, unused, not lapsed, current content, this posting's origin).
 * `unverifiedToo` (issue 408): also one whose approver's sign-in the owner's
 * key hasn't signed. It posts nothing, but it holds the draft, so a refusal is
 * written down for it as for the owner's own. `sent`: the batch that is
 * posting; if it covers the draft, it is the one.
 */
export async function coverOf(
  fyo: Fyo,
  schemaName: string,
  name: string,
  unverifiedToo = false,
  sent: string | null = null
): Promise<{
  id: string;
  kind: 'approval' | 'batch';
  /** task set1 (#129): the content it signed (its shape shows what's in it). */
  snapshot: Record<string, unknown>;
} | null> {
  const content = await currentContent(fyo, schemaName, name);
  if (!content) return null;
  const origin = currentOrigin();
  const ended = async (a: ApprovalRecord | BatchRecord) => {
    const lapse = await lapseNow(fyo, a);
    return (
      !!lapse && !(unverifiedToo && lapse.code === APPROVER_SIGN_IN_UNVERIFIED)
    );
  };
  // Issue 383: one that a later rejection took back would post nothing.
  const takenBack = takenBackRead(fyo, schemaName, name);
  const rows = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
    fields: ['name', 'batch'],
    filters: { referenceType: schemaName, referenceName: name },
  })) as { name: string; batch: string }[];
  const inBatch = async (itemId: string) => {
    const item = await getBatchItem(fyo, itemId);
    if (!item || item.consumedAt) return null;
    // agent-dev N3: content that moved while the draft's rows didn't (a
    // stock cost) still counts as the batch's: the draft wasn't edited.
    if (!contentMatches(item, content) && !(await rowsUnchanged(fyo, item)))
      return null;
    const batch = await getBatch(fyo, item.batch);
    if (!batch || batch.status !== 'approved' || originOf(batch) !== origin)
      return null;
    if (await ended(batch)) return null;
    if (await takenBack(batchDecision(batch, item))) return null;
    return { id: batch.id, kind: 'batch' as const, snapshot: item.snapshot };
  };
  for (const row of rows.filter((r) => sent && r.batch === sent)) {
    const own = await inBatch(row.name);
    if (own) return own;
  }
  for (const a of await listApprovalRecords(fyo, {
    schemaName,
    name,
    action: 'submit',
  })) {
    if (a.status !== 'approved' || a.consumedAt) continue;
    if (originOf(a) !== origin || !contentMatches(a, content)) continue;
    if (await ended(a)) continue;
    if (await takenBack(a)) continue;
    return { id: a.id, kind: 'approval', snapshot: a.snapshot };
  }
  for (const row of rows) {
    const found = await inBatch(row.name);
    if (found) return found;
  }
  return null;
}

/**
 * At submit (submit_document, a batch): a refusal by a core or tool rule,
 * recorded on the approval or batch that covers the draft's current
 * content. Approval refusals (required, pending, stale, …) are not
 * recorded: the approval didn't cover it. `batch`: the one that was sent, so
 * that its page says why it stopped and not another's.
 */
export async function recordSubmitRefusal(
  fyo: Fyo,
  doc: Doc,
  error: unknown,
  by: { agentId?: string | null; key?: string | null; batch?: string }
): Promise<void> {
  const e = error instanceof AgentToolError ? error : toAgentToolError(error);
  if (
    e.details?.lapseCode === APPROVER_SIGN_IN_UNVERIFIED ||
    isWayEnded(e.details?.lapseCode as string)
  )
    return keepUnverified(fyo, doc.schemaName, doc.name as string);
  if (!SUBMIT_REFUSAL_CODES.includes(e.code)) return;
  const schemaName = doc.schemaName;
  const name = doc.name as string;
  if (!(await fyo.db.exists(schemaName, name))) return;
  const submitted = await fyo.db.get(schemaName, name, ['submitted']);
  if (submitted?.submitted) return;
  // Issue 192: a till's sale or return stays locked by an approval that posts
  // nothing. A refusal made under it would let go of it, so it isn't written.
  const till = schemaName === 'SalesInvoice' && !!doc.tillSession;
  const cover = await coverOf(fyo, schemaName, name, !till, by.batch);
  if (!cover || (till && !(await checksNow(fyo, cover)))) return;
  await recordApprovalEvent(fyo, {
    approval: cover.id,
    kind: 'submitRefused',
    schemaName,
    name,
    code: e.code,
    message: e.message,
    agentId: by.agentId ?? null,
    callKey: by.key ?? null,
  });
}

/**
 * At cancel_document: a refusal by a core or tool rule, recorded on the
 * approval that would have cancelled it, so that whoever approved it can see
 * why nothing happened. It is the submit's record (`submitRefused`): the
 * approval's own `action` says which of the two it was. As there, a refusal
 * by the approval itself isn't recorded. A cancel has no batch, and the
 * approval stays as it is: once the cause is put right, it cancels.
 */
export async function recordCancelRefusal(
  fyo: Fyo,
  doc: Doc,
  error: unknown,
  by: { agentId?: string | null; key?: string | null }
): Promise<void> {
  const e = error instanceof AgentToolError ? error : toAgentToolError(error);
  if (!CANCEL_REFUSAL_CODES.includes(e.code)) return;
  const schemaName = doc.schemaName;
  const name = doc.name as string;
  const row = (await fyo.db.exists(schemaName, name))
    ? await fyo.db.get(schemaName, name, ['submitted', 'cancelled'])
    : null;
  if (!row?.submitted || row.cancelled) return;
  const origin = currentOrigin();
  const of = { schemaName, name, action: 'cancel' as const };
  for (const a of await listApprovalRecords(fyo, of)) {
    if (a.status !== 'approved' || a.consumedAt || originOf(a) !== origin)
      continue;
    // What the page says of it: only one that stands would have cancelled it.
    const now = await describeApproval(fyo, a);
    if (now.effectiveStatus !== 'approved' || now.overruled) continue;
    if (now.rulesNotMet || now.rulesUnverified) continue;
    if ('waitsForOwner' in now) continue;
    await recordApprovalEvent(fyo, {
      approval: a.id,
      kind: 'submitRefused',
      schemaName,
      name,
      code: e.code,
      message: e.message,
      agentId: by.agentId ?? null,
      callKey: by.key ?? null,
    });
    return;
  }
}

/** Whether today's approver key can check this approval or batch. */
async function checksNow(
  fyo: Fyo,
  { id, kind }: { id: string; kind: 'approval' | 'batch' }
): Promise<boolean> {
  const key = keyOf(fyo);
  if (!key) return false;
  if (kind === 'batch') {
    const batch = await getBatch(fyo, id);
    return !!batch && !uncheckable(batchSignatureCheck(key, batch));
  }
  const approval = await getApproval(fyo, id);
  return !!approval && !uncheckable(approvalSignatureCheck(key, approval));
}

/** Issue 365: every approval of it that lapsed so is written down as lapsed. */
async function keepUnverified(fyo: Fyo, schemaName: string, name: string) {
  const of = { schemaName, name };
  for (const a of await listApprovalRecords(fyo, of))
    if (!a.consumedAt) await keepUnverifiedLapse(fyo, a, of);
  const rows = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
    fields: ['batch', 'consumedAt'],
    filters: { referenceType: schemaName, referenceName: name },
  })) as { batch: string; consumedAt: string | null }[];
  for (const { batch: id, consumedAt } of rows) {
    const batch = consumedAt ? null : await getBatch(fyo, id);
    if (batch) await keepUnverifiedLapse(fyo, batch, of);
  }
}

/** Issue 408: approved, but it posts nothing: today's key can't check it. */
interface Unchecked {
  unchecked?: true;
  /** By a named approver: who, as the owner can revoke their sign-in. */
  signIn?: string;
  /** Today's key checks the approval, but it hasn't signed that sign-in. */
  signInNotSigned?: true;
}

export interface DiscardCovers {
  /** What still blocks the discard. */
  approvals: ({ id: string; action: string; status: string } & Unchecked)[];
  batches: ({
    id: string;
    status: string;
    item: string;
    /** The batch holds nothing else. */
    alone: boolean;
  } & Unchecked)[];
  /** The draft was rejected before: asked for alone, it would be refused. */
  rejectedBefore?: true;
  /**
   * Approved and current, but a submit under it was refused, or (agent
   * r216, `closing`) it's a year-end closing draft posting would refuse
   * now: they lapse.
   */
  lapsing: {
    id: string;
    kind: 'approval' | 'batch';
    code: string | null;
    closing?: true;
    /**
     * Task lp1 (#182): signed with an approver key replaced since. Only a
     * till session's return of a points sale (heldPointsReturn.ts) sets it:
     * discardCovers never does, so no other draft lapses anything by it.
     */
    earlierKey?: true;
  }[];
}

/**
 * agent r216: the code posting would refuse a year-end closing draft with
 * now (assertClosingPostable, posting's own check), or null: not a closing
 * draft, or it would post.
 */
async function closingRefusal(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<string | null> {
  if (schemaName !== 'JournalEntry') return null;
  const doc = await fyo.doc.getDoc(schemaName, name);
  if (doc.entryType !== CLOSING_ENTRY_TYPE) return null;
  try {
    await assertClosingPostable(doc);
  } catch (e) {
    if (e instanceof ClosingError) return e.code;
    throw e;
  }
  return null;
}

const aloneIn = async (fyo: Fyo, batch: string) =>
  (await fyo.db.count(AGENT_APPROVAL_BATCH_ITEM, { filters: { batch } })) === 1;

/**
 * Whether its lapse lets go of the draft. Issue 408: never because the owner's
 * key hasn't signed the approver's sign-in, whether today's key can check the
 * approval itself or not. It posts nothing, and holds the draft, as before
 * issue 365: else one changed row in the company file would free all that this
 * person approved. The owner ends it by revoking the sign-in; so does any
 * other lapse written down since.
 */
export async function freedByLapse(
  fyo: Fyo,
  a: ApprovalRecord | BatchRecord
): Promise<boolean> {
  const lapse = await lapseNow(fyo, a);
  if (lapse?.code !== APPROVER_SIGN_IN_UNVERIFIED) return !!lapse;
  if (
    (await eventsOf(fyo, a.id)).some(
      (e) => e.kind === 'lapsed' && e.code !== APPROVER_SIGN_IN_UNVERIFIED
    )
  )
    return true;
  const end = await signInEndOf(fyo, a.approverCredential);
  return end?.code === APPROVER_REVOKED;
}

/** Of one that holds the draft: whether it can post it, and if not, why. */
async function uncheckedOf(
  fyo: Fyo,
  a: ApprovalRecord | BatchRecord,
  check: SignatureCheck | null
): Promise<Unchecked> {
  const signIn = String(a.approverId);
  if (uncheckable(check)) {
    const end = await signInEndOf(fyo, a.approverCredential);
    return { unchecked: true, ...(end ? { signIn } : {}) };
  }
  // `freedByLapse` let go of every other lapse.
  return (await lapseNow(fyo, a))
    ? { unchecked: true, signIn, signInNotSigned: true }
    : {};
}

/** Whether nothing that holds the draft can post it, as today's key is. */
export const onlyUnchecked = ({
  approvals,
  batches,
}: Pick<DiscardCovers, 'approvals' | 'batches'>): boolean =>
  [...approvals, ...batches].every((a) => a.unchecked);

/** The approvals and batches that would still post this draft. */
export async function discardCovers(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<DiscardCovers> {
  const out: DiscardCovers = { approvals: [], batches: [], lapsing: [] };
  const contentNow = await currentContent(fyo, schemaName, name);
  // Issue 383: what a later rejection took back can't post the draft, so it
  // doesn't hold it. Nor does it lapse: a batch's others keep their approval.
  const takenBack = takenBackRead(fyo, schemaName, name);
  const key = keyOf(fyo);

  for (const a of await listApprovalRecords(fyo, { schemaName, name })) {
    if (a.status === 'pending') {
      out.approvals.push({ id: a.id, action: a.action, status: a.status });
      continue;
    }
    if (a.status !== 'approved' || a.consumedAt) continue;
    const check = key ? approvalSignatureCheck(key, a) : null;
    if (await freedByLapse(fyo, a)) continue;
    if (await takenBack(a)) continue;
    // Stale: it can never post this draft.
    const content =
      a.action === 'submit'
        ? contentNow
        : await loadProjected(fyo, schemaName, name)
            .then((d) => approvalContent(d, a.action))
            .catch(() => null);
    if (!content || !contentMatches(a, content)) continue;
    const refusal = await refusalOf(fyo, a.id, schemaName, name);
    const closing =
      !refusal && a.action === 'submit'
        ? await closingRefusal(fyo, schemaName, name)
        : null;
    if (refusal) {
      out.lapsing.push({ id: a.id, kind: 'approval', code: refusal.code });
    } else if (closing) {
      out.lapsing.push({
        id: a.id,
        kind: 'approval',
        code: closing,
        closing: true,
      });
    } else {
      out.approvals.push({
        id: a.id,
        action: a.action,
        status: a.status,
        ...(await uncheckedOf(fyo, a, check)),
      });
    }
  }

  const rows = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
    fields: ['name', 'batch', 'consumedAt'],
    filters: { referenceType: schemaName, referenceName: name },
  })) as { name: string; batch: string; consumedAt: string | null }[];
  for (const i of rows) {
    if (i.consumedAt) continue;
    const batch = await getBatch(fyo, i.batch);
    if (!batch) continue;
    if (batch.status === 'pending') {
      out.batches.push({
        id: batch.id,
        status: batch.status,
        item: i.name,
        alone: await aloneIn(fyo, batch.id),
      });
      continue;
    }
    if (batch.status !== 'approved') continue;
    const check = key ? batchSignatureCheck(key, batch) : null;
    if (await freedByLapse(fyo, batch)) continue;
    const item = await getBatchItem(fyo, i.name);
    if (item && (await takenBack(batchDecision(batch, item)))) continue;
    if (await blockedBatch(fyo, batch)) continue;
    // As the batch would post it: projected in its order.
    const read = (await batchItemStates(fyo, batch.id)).get(i.name);
    // Issue 215: posting would refuse it now, but it is as approved: it
    // counts as current, so only a submit that was refused lets it go.
    const state = read === CANT_POST ? 'current' : read;
    // agent-dev N2/N3: an item that posts differently, or whose content
    // moved while its rows didn't (the draft wasn't edited), was refused
    // under the batch when a submit was; the discard lapses it then.
    const moved =
      state === 'posts differently' ||
      state === MONEY_MOVED ||
      state === VAT_IN_COST ||
      state === VAT_DEDUCTED ||
      state === DISCOUNT_MOVED ||
      state === VAT_ON_GOODS ||
      (state === 'changed' &&
        item !== null &&
        (await rowsUnchanged(fyo, item)));
    if (state !== 'current' && !moved) continue;
    const refusal = await refusalOf(fyo, batch.id, schemaName, name);
    // agent r216: a closing draft posting would refuse now, as for a single.
    const closing =
      !refusal && state === 'current'
        ? await closingRefusal(fyo, schemaName, name)
        : null;
    if (refusal) {
      out.lapsing.push({ id: batch.id, kind: 'batch', code: refusal.code });
    } else if (closing) {
      out.lapsing.push({
        id: batch.id,
        kind: 'batch',
        code: closing,
        closing: true,
      });
    } else if (state === 'current') {
      out.batches.push({
        id: batch.id,
        status: batch.status,
        item: i.name,
        alone: await aloneIn(fyo, batch.id),
        ...(await uncheckedOf(fyo, batch, check)),
      });
    }
    // Moved and never refused: it can't post as approved, so it doesn't
    // block (as a stale one).
  }
  if (out.approvals.length || out.batches.length) {
    const of = { schemaName, name, action: 'submit' as const };
    // Not a withdrawal: a batch of it alone is then no new one (`askAnew`).
    const noes = (await rejectionsOf(fyo, of)).filter((r) => !r.withdrawal);
    if (noes.length) out.rejectedBefore = true;
  }
  return out;
}

/**
 * What frees a draft that an approval or a batch still holds. An approval
 * can't be taken back as such; a later rejection of the same draft does it
 * (issue 383), so rejecting one that waits is enough. Asked for as it was
 * approved, the approved request is only given back. So it is asked for in
 * another way: alone in a batch, alone, or, if both are approved, in a batch
 * with one more. One that was rejected before (an older approval can still
 * hold it, as a clock that went back left them) isn't asked for alone again;
 * a batch of it alone is then always a new one (`askAnew`, batches.ts).
 */
export function wayToFree(
  {
    approvals,
    batches,
    rejectedBefore,
  }: Pick<DiscardCovers, 'approvals' | 'batches' | 'rejectedBefore'>,
  { schemaName, name }: { schemaName: string; name: string }
): string {
  const all = [...approvals, ...batches];
  if (!all.length) return '';
  if (all.some((a) => a.status === 'pending'))
    return `A pending one must be rejected first.${
      all.some((a) => a.status === 'approved')
        ? ' That takes the approved one back too.'
        : ''
    }`;
  const document = `schemaName: "${schemaName}", name: "${name}"`;
  const inBatch = `request_batch_approval { documents: [{ ${document} }] }`;
  const aloneInBatch = `for this draft alone in a batch (${inBatch})`;
  if (onlyUnchecked({ approvals, batches })) {
    const names = (of: (string | undefined)[]) =>
      [...new Set(of)].join(' and ');
    const unsigned = all.filter((a) => a.signInNotSigned);
    const other = all.filter((a) => !a.signInNotSigned);
    const people = all.map((a) => a.signIn);
    const why = [
      ...(other.length
        ? [`The key in use now can't check ${names(other.map((a) => a.id))}`]
        : []),
      ...(unsigned.length
        ? [
            `${names(
              unsigned.map((a) => a.id)
            )} lapsed, as the owner's key hadn't signed the sign-in of ${names(
              unsigned.map((a) => a.signIn)
            )} when that was checked`,
          ]
        : []),
    ].join(', and ');
    return `${why}, so nothing posts under ${
      all.length > 1 ? 'them' : 'it'
    }, but the draft stays held. Ask for its approval again${
      rejectedBefore
        ? `, alone in a batch (${inBatch})`
        : ` (request_approval { ${document} })`
    }, and the owner decides: approved, it posts; rejected, it can be discarded. If that is refused because its period is closed, submit it instead (submit_document): that is refused too, and then it can be discarded.${
      people.every(Boolean)
        ? ` Or the owner revokes the sign-in of ${names(
            people
          )} in Settings: then it can be discarded too, but nothing else that they approved and that isn't posted yet will post either.`
        : ''
    }`;
  }
  const ask = rejectedBefore
    ? aloneInBatch
    : !approvals.length
    ? `for this draft alone (request_approval { ${document} })`
    : batches.some((b) => b.alone)
    ? `for this draft and one other in one batch (request_batch_approval { documents: [{ ${document} }, …] }; the other is rejected with it, and a person can approve it when you ask for it again)`
    : aloneInBatch;
  return `An approved one stops holding it once the draft is rejected: if the Human doesn't want it posted, ask ${ask}, say in the reason that it is to be rejected so that the draft can be discarded, and tell the Human to reject it. It also stops once a submit under it was refused, or once the draft changed.`;
}

/**
 * agent r217 (verifier r170 S4; Product/UX words-r217): the way out a
 * year-end closing draft's DRAFT_IN_APPROVAL says, when only approved
 * covers block it (a pending one is rejected first, as ever):
 * - its approved batch holds another closing draft posting would refuse
 *   now: discarding that one first lapses the batch (r216);
 * - a Vietnamese close's draft under its own approved approval: it still
 *   posts as approved; post it, and the close drafted again closes what's
 *   left (core2 r166).
 * Null otherwise: the refusal's words stay as they were.
 */
export async function closingWayOut(
  fyo: Fyo,
  schemaName: string,
  name: string,
  open: DiscardCovers,
  named: string
): Promise<{ words: string; discardFirst?: string[] } | null> {
  if (schemaName !== 'JournalEntry') return null;
  const doc = await fyo.doc.getDoc(schemaName, name);
  if (doc.entryType !== CLOSING_ENTRY_TYPE) return null;
  if (open.approvals.some((a) => a.status !== 'approved')) return null;
  if (open.batches.some((b) => b.status !== 'approved')) return null;

  if (open.batches.length === 1 && !open.approvals.length) {
    const batch = open.batches[0].id;
    const stale: string[] = [];
    for (const i of await getBatchItems(fyo, batch)) {
      if (i.consumedAt) continue;
      if (i.schemaName !== 'JournalEntry' || i.name === name) continue;
      const row = (await fyo.db.getAllRaw(schemaName, {
        fields: ['submitted', 'cancelled'],
        filters: { name: i.name } as never,
      })) as { submitted?: unknown; cancelled?: unknown }[];
      if (!row.length || Number(row[0].submitted) || Number(row[0].cancelled))
        continue;
      if (await closingRefusal(fyo, schemaName, i.name)) stale.push(i.name);
    }
    if (!stale.length) return null;
    const names =
      stale.length === 1
        ? stale[0]
        : `${stale.slice(0, -1).join(', ')} and ${stale[stale.length - 1]}`;
    // Product/UX words-r217 Q1: the batch can't post, so no "would post
    // it"; the steps in order.
    return {
      words: `${schemaName} ${name} is in ${named}. ${names}, in the same batch, can't be posted now, so discard ${
        stale.length === 1 ? stale[0] : 'one of them'
      } first; that lapses ${batch}, and then ${
        stale.length === 1 ? name : 'the rest'
      } can be discarded. Nothing was deleted.`,
      discardFirst: stale,
    };
  }

  if (
    open.approvals.length === 1 &&
    !open.batches.length &&
    !onlyUnchecked(open) &&
    (await vnCloseDrafts(doc))
  )
    // Q2: post it, don't ask (the owner approved exactly this). Only
    // here: posting's closing checks take it now (else it lapsed, r216).
    return {
      words: `${schemaName} ${name} is in ${named} and still posts as approved. Post it (submit_document), then draft the close again; that drafts only what's left. Nothing was deleted.`,
    };
  return null;
}

/** At the discard, in its transaction: each lapsing approval or batch lapses. */
export async function recordLapses(
  fyo: Fyo,
  lapsing: DiscardCovers['lapsing'],
  draft: { schemaName: string; name: string },
  by: { agentId?: string | null; key?: string | null }
) {
  for (const l of lapsing) {
    await recordApprovalEvent(fyo, {
      approval: l.id,
      kind: 'lapsed',
      schemaName: draft.schemaName,
      name: draft.name,
      code: l.code,
      message: l.earlierKey
        ? 'discarded after the approver key was replaced: the key in use now can’t check this approval, so it ended'
        : l.closing
        ? `discarded while posting would refuse it (${String(l.code)})`
        : `discarded after its submit was refused (${String(l.code)})`,
      agentId: by.agentId ?? null,
      callKey: by.key ?? null,
    });
  }
  // Issue 365: what lapsed by its approver's sign-in stays so without this
  // draft, also when the sign-in counts again (the old key put back).
  await keepUnverified(fyo, draft.schemaName, draft.name);
}
