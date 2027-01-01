/**
 * Issue 268: withdraw an approval until it is posted. Who approved something
 * takes their own yes back; the owner stops anybody's. It can only stop: the
 * first decision stays as it is, and nothing posts, cancels or is sent by it.
 *
 * **Exactly one of posted and withdrawn.** Everything below is one transaction
 * of the company file, and it begins by reading the documents' own rows. The
 * posting asks its gate inside the transaction that writes, too, so with two
 * programs on one file SQLite refuses the second one's write (`file_busy`).
 * Never by the approval's `consumedAt`: that is written after the posting is
 * saved, so a server stopped in between would give both.
 *
 * What is written: a `lapsed` event, at which older versions stop as well; the
 * signed act (withdrawals.ts); and, for what waits, a new request.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { inOneRequest } from 'models/requestReads';
import { isRawDatabaseError, NotSavedError } from 'utils/sqlError';
import { recordApprovalEvent } from './approvalEvents';
import type {
  ApprovalAction,
  ApprovalRecord,
  PostableSchema,
} from './approvals';
import {
  AGENT_APPROVAL,
  approvalSignatureCheck,
  assertApproverCompany,
  getApproval,
  nextApprovalId,
  requestApproval,
  requireApproverToken,
} from './approvals';
import type { BatchItem, BatchRecord } from './batches';
import {
  AGENT_APPROVAL_BATCH,
  batchSignatureCheck,
  getBatch,
  getBatchItems,
  nextBatchId,
  requestBatchApproval,
} from './batches';
import { BUDGET } from './budgets/budgets';
import { AgentToolError } from './errors';
import { needVersion, WITHDRAW_NEED } from './needVersion';
import type { PasskeyColumns } from './passkeyDecision';
import { NO_PASSKEY_COLUMNS, passkeySigned } from './passkeyDecision';
import type { PostingLine } from './postingPreview';
import { bankAccounts, moneyMoved } from './ruleMoney';
import {
  assertDeciderName,
  nextActionId,
  recordApproverAction,
} from './selfApproval';
import { assertCredentialLive, lapseNow } from './signInEnd';
import { isCustomsPaper } from './vat/customsApproval';
import type {
  MoneyAnswer,
  Withdrawal,
  WithdrawalDetail,
  WithdrawnDocument,
} from './withdrawals';
import {
  APPROVAL_WITHDRAWN,
  isBefore,
  OWNER,
  placeOf,
  WITHDRAWN,
  withdrawalsIn,
} from './withdrawals';
import { decidedAfter } from './withdrawnLock';
import { postedAsMuch } from './withdrawnMoney';
import { noteWithdrawal } from './withdrawnNote';

interface Named {
  schemaName: string;
  name: string;
}

export interface WithdrawInput {
  approverId: string;
  approverKind: 'human' | 'delegate';
  reason: string;
  /**
   * Of a batch: which of its documents; all that didn't post if left out. With
   * what the person said of each: `money` for a payment that goes out.
   */
  documents?: (Named & {
    money?: MoneyAnswer | 'sent';
    then?: 'wait' | 'change';
  })[];
  /** Of one approval, or of every document that says nothing itself. */
  money?: MoneyAnswer | 'sent';
  then?: 'wait' | 'change';
}

export interface Withdrawn {
  withdrawal: Withdrawal;
  /** Said before, in the same words: nothing was written again. */
  replayed: boolean;
}

/** One of what the approval covers, as the withdrawal needs it. */
export interface Covered extends Named {
  posting: PostingLine[] | null;
  /** As it was approved. */
  snapshot: Record<string, unknown>;
  state: 'open' | 'done' | 'gone';
  /** The last withdrawal that took this approval's yes to it back, if one did. */
  stopped?: Withdrawal;
}

/** Issue 378: one act is one request (models/requestReads.ts). */
export function withdrawApproval(
  ...args: Parameters<typeof withdrawNow>
): Promise<Withdrawn> {
  return inOneRequest(args[0], () => withdrawNow(...args));
}

export function reasonOf(input: { reason?: string }): string {
  const reason = input.reason?.trim();
  if (reason) return reason;
  throw new AgentToolError(
    'VALIDATION_ERROR',
    'reason: say why the approval is withdrawn. Nothing was withdrawn.',
    { field: 'reason' }
  );
}

async function withdrawNow(
  fyo: Fyo,
  id: string,
  input: WithdrawInput,
  /** `owner`, or the named approver's APC id, as for a decision. */
  credential: string,
  passkey: PasskeyColumns = NO_PASSKEY_COLUMNS,
  device: string | null = null
): Promise<Withdrawn> {
  assertApproverCompany(fyo);
  await assertCredentialLive(fyo, credential, device);
  if (input.approverKind !== 'human')
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      'Only a person withdraws an approval, not a Delegate. Nothing was withdrawn.',
      { field: 'approverKind', reason: 'NEEDS_PERSON' }
    );
  const reason = reasonOf(input);
  await assertDeciderName(fyo, credential, input);
  const token = requireApproverToken(fyo);

  return await withDbTransaction(fyo, async () => {
    // First of all, and in the transaction that writes: see above.
    const meant = await meantBy(
      fyo,
      id,
      { ...input, reason },
      credential,
      token
    );
    if ('same' in meant) return { withdrawal: meant.same, replayed: true };
    const { read, scope, documents } = meant;
    const { batch, of, items, action, covered } = read;
    if (of.passkey && !passkey.passkey)
      throw new AgentToolError(
        'PASSKEY_REQUIRED',
        `Approval ${id} was approved with a passkey, so withdrawing it needs a passkey too. Nothing was withdrawn.`,
        { field: 'passkey', approvalId: id }
      );

    // With what it is for, or not at all: an older version doesn't keep it.
    await needVersion(fyo, WITHDRAW_NEED);
    const wasAsked = await lastPlaces(fyo);
    const open = covered.filter((d) => d.state === 'open');
    // Some of a batch: it doesn't lapse as a whole. The gate and submit_batch
    // leave these out by the signed act.
    if (open.every((d) => d.stopped || documents.some((x) => isSame(x, d))))
      await recordApprovalEvent(fyo, {
        approval: id,
        kind: 'lapsed',
        schemaName: documents[0].schemaName,
        name: documents[0].name,
        code: WITHDRAWN,
        message: `withdrawn by ${input.approverId} before it posted: ${reason}`,
        agentId: `human:${input.approverId}`,
        callKey: null,
      });

    const detail: Omit<WithdrawalDetail, 'newRequest'> = {
      approval: id,
      isBatch: !!batch,
      action,
      documents,
      scope,
      by: credential,
      after: wasAsked,
    };
    const record = async (newRequest: WithdrawalDetail['newRequest']) => {
      const actionId = await nextActionId(fyo);
      return await recordApproverAction(
        fyo,
        {
          action: APPROVAL_WITHDRAWN,
          approverId: input.approverId,
          approverKind: 'human',
          reason,
          // With a passkey, its signature is named in what this key signs.
          detail: { ...detail, newRequest, ...passkeySigned(passkey) },
        },
        { id: actionId, token, rulesVersion: null, rulesHash: null },
        [],
        passkey
      );
    };
    const waits = documents.filter((d) => d.then === 'wait');
    // A till session's batch is asked for again by its cashier, from its page.
    // What posts together isn't asked for without what was withdrawn before.
    const isPart =
      !!batch && isWhole(batch, items) && open.some((d) => d.stopped);
    const actionId =
      (waits.length && !batch?.till && !isPart
        ? await askedAgain(fyo, of, action, waits, input, record)
        : null) ?? (await record(null));
    await noteWithdrawal(fyo, actionId, action, documents);
    return {
      withdrawal: (await withdrawalsIn(fyo)).find((w) => w.id === actionId)!,
      replayed: false,
    };
  });
}

/**
 * What this call would withdraw, with all the checks and nothing written; or
 * the withdrawal that said the same before.
 */
export async function meantBy(
  fyo: Fyo,
  id: string,
  input: WithdrawInput,
  credential: string,
  token: string
): Promise<
  | { same: Withdrawal }
  | {
      read: ReadCovered;
      scope: 'own' | 'owner';
      documents: WithdrawnDocument[];
    }
> {
  const read = await readCovered(fyo, id);
  const { batch, items, action, covered } = read;
  const same = saidBefore(input, covered, credential);
  if (same) {
    const { documents: named } = input;
    await assertNotSince(
      fyo,
      id,
      covered.filter((d) => !named || named.some((x) => isSame(x, d)))
    );
    return { same };
  }
  const scope = await scopeNow(fyo, read, credential, token);
  return {
    read,
    scope,
    documents: await chosen(fyo, id, input, covered, action, batch, items),
  };
}

/** An approval and what it covers, by the documents' own rows. */
export async function readCovered(fyo: Fyo, id: string) {
  const single = await getApproval(fyo, id);
  const batch = single ? null : await getBatch(fyo, id);
  const of = single ?? batch;
  if (!of)
    throw new AgentToolError('NOT_FOUND', `Approval "${id}" does not exist`, {
      field: 'id',
    });
  const items = batch ? await getBatchItems(fyo, id) : [];
  const action: ApprovalAction = single?.action ?? 'submit';
  const covered: Covered[] = [];
  const all = await withdrawalsIn(fyo);
  for (const d of single ? [single] : items)
    covered.push({
      schemaName: d.schemaName,
      name: d.name,
      posting: d.posting ?? null,
      snapshot: d.snapshot,
      state: await stateOf(fyo, d, action),
      stopped: all.find(
        (w) =>
          w.action === action &&
          isBefore(w, { id, isBatch: !!batch }) &&
          w.documents.some((x) => isSame(x, d))
      ),
    });
  return { single, batch, of, items, action, covered };
}
export type ReadCovered = Awaited<ReturnType<typeof readCovered>>;

/** Whether this person can withdraw it now, and as whom; else it throws. */
export async function scopeNow(
  fyo: Fyo,
  { single, batch, of, covered }: ReadCovered,
  credential: string,
  token: string
): Promise<'own' | 'owner'> {
  const { id } = of;
  const lapse = of.status === 'approved' ? await lapseNow(fyo, of) : null;
  if (lapse?.code === WITHDRAWN) {
    await assertNotSince(fyo, id, covered);
    throw conflict(id, 'ALREADY_WITHDRAWN', 'was withdrawn already');
  }
  if (of.status !== 'approved')
    throw conflict(
      id,
      'NOT_APPROVED',
      `is ${of.status}, so there is no approval to withdraw`
    );
  if (lapse)
    throw conflict(id, 'LAPSED', 'lapsed already, so it posts nothing');
  const check = single
    ? approvalSignatureCheck(token, single)
    : batchSignatureCheck(token, batch!);
  if (check !== 'valid')
    throw conflict(
      id,
      'NOT_CHECKED',
      "can't be checked with the approver key in use now, so it posts nothing"
    );
  if (
    covered.some((d) => d.schemaName === BUDGET || isCustomsPaper(d.schemaName))
  )
    throw conflict(
      id,
      'IN_FORCE',
      'took effect when it was approved, so there is nothing left to withdraw: cancel or revise the document instead'
    );
  return scopeOf(of, credential);
}

export const isSame = (a: Named, b: Named) =>
  a.schemaName === b.schemaName && a.name === b.name;

/**
 * The withdrawal that said this already, if the call asks for nothing new:
 * every document it is for (none named: all that didn't post) is withdrawn
 * already, with these answers, and this person did so for this reason. Else it
 * isn't a repeat, and "withdrawn" would be said of what still posts.
 */
function saidBefore(
  input: WithdrawInput,
  covered: Covered[],
  credential: string
): Withdrawal | null {
  const { documents } = input;
  const meant = documents
    ? covered.filter((d) => {
        const said = documents.find((x) => isSame(x, d));
        // What was sent stays approved: it wasn't to be withdrawn.
        return said && (said.money ?? input.money) !== 'sent';
      })
    : covered.filter((d) => d.state === 'open' || d.stopped);
  if (documents?.some((d) => !covered.some((x) => isSame(x, d)))) return null;
  if (!meant.length || !meant.every((d) => d.stopped && !d.stopped.overtaken))
    return null;
  const isTheirs = ({ stopped: w }: Covered) =>
    w!.by === credential &&
    w!.approverId === input.approverId &&
    w!.reason === input.reason;
  // Beside theirs, what had been withdrawn before it: the call left it out.
  if (!meant.every((d) => (!documents && !isTheirs(d)) || isAnswered(d, input)))
    return null;
  return meant
    .filter(isTheirs)
    .map((d) => d.stopped!)
    .reduce<Withdrawal | null>(
      (a, b) => (a && placeOf(a.id) > placeOf(b.id) ? a : b),
      null
    );
}

/** Whether a withdrawn document was withdrawn with the answers of this call. */
function isAnswered(d: Covered, input: WithdrawInput): boolean {
  const said = input.documents?.find((x) => isSame(x, d));
  const was = d.stopped!.documents.find((x) => isSame(x, d))!;
  // Only a payment that goes out has an answer about its money.
  return (
    was.then === (said?.then ?? input.then ?? 'wait') &&
    (!was.money || was.money === (said?.money ?? input.money))
  );
}

/** "Withdrawn" is no answer for what was approved again, or posted, since. */
async function assertNotSince(
  fyo: Fyo,
  id: string,
  covered: Covered[]
): Promise<void> {
  for (const d of covered) {
    if (!d.stopped) continue;
    const since = await decidedAfter(fyo, d.stopped, d, ['approved']);
    if (!since) continue;
    const what = `${d.schemaName} ${d.name}`;
    throw new AgentToolError(
      'CONFLICT',
      `Approval ${id} was withdrawn, but ${what} was approved again since, in ${since}${
        d.state === 'done'
          ? `, and is ${DONE[d.stopped.action]} by now`
          : `. To stop that one, withdraw ${since}`
      }. Nothing was withdrawn.`,
      { field: 'id', reason: 'APPROVED_SINCE', approvalId: id, since }
    );
  }
}

/** It posts together or not at all: a till session, a close, wages. */
export const isWhole = (batch: BatchRecord, items: BatchItem[]): boolean =>
  !!batch.till || items.some((i) => i.schemaName === 'JournalEntry');

const conflict = (id: string, reason: string, why: string) =>
  new AgentToolError(
    'CONFLICT',
    `Approval ${id} ${why}. Nothing was withdrawn.`,
    { field: 'id', reason, approvalId: id }
  );

/** Rule 1: their own, by the sign-in's id; the owner anybody's. */
function scopeOf(
  a: ApprovalRecord | BatchRecord,
  credential: string
): 'own' | 'owner' {
  // Null: decided before named sign-ins, with the owner's key.
  const decidedBy = a.approverCredential ?? OWNER;
  if (a.approverKind === 'human' && decidedBy === credential) return 'own';
  if (credential === OWNER) return 'owner';
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `Approval ${a.id} was approved by ${
      a.approverId ?? 'somebody else'
    }: only they or the owner can withdraw it. Nothing was withdrawn.`,
    { field: 'id', reason: 'NOT_YOUR_APPROVAL', approvalId: a.id }
  );
}

/** By the document's own row: posted, cancelled or confirmed; or not there. */
async function stateOf(
  fyo: Fyo,
  { schemaName, name }: Named,
  action: ApprovalAction
): Promise<Covered['state']> {
  // An order or a budget has a status; customs papers stand once confirmed.
  const hasStatus = action === 'confirm' && !isCustomsPaper(schemaName);
  const field = hasStatus
    ? 'status'
    : action === 'cancel'
    ? 'cancelled'
    : 'submitted';
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: [field],
    filters: { name },
  })) as Record<string, unknown>[];
  if (!row) return 'gone';
  if (!hasStatus) return Number(row[field] ?? 0) ? 'done' : 'open';
  return row.status === 'draft' ? 'open' : 'done';
}

const DONE: Record<ApprovalAction, string> = {
  submit: 'posted',
  cancel: 'cancelled',
  confirm: 'confirmed',
};

/** Rules 5 and 6: which documents, with the answer about the money of each. */
async function chosen(
  fyo: Fyo,
  id: string,
  input: WithdrawInput,
  covered: Covered[],
  action: ApprovalAction,
  batch: BatchRecord | null,
  items: BatchItem[]
): Promise<WithdrawnDocument[]> {
  const open = covered.filter((d) => d.state === 'open');
  const done = covered.filter((d) => d.state === 'done');
  const tooLate = (which: Covered[]) =>
    new AgentToolError(
      'CONFLICT',
      `${which
        .slice(0, 5)
        .map((d) => `${d.schemaName} ${d.name}`)
        .join(', ')} ${which.length > 1 ? 'are' : 'is'} ${
        DONE[action]
      } already, so it is too late to withdraw approval ${id}.${
        action === 'submit' ? ' To undo it, cancel what was posted.' : ''
      } Nothing was withdrawn.`,
      {
        field: 'id',
        reason: 'TOO_LATE',
        approvalId: id,
        documents: which.map(({ schemaName, name }) => ({ schemaName, name })),
      }
    );
  const together = !!batch && isWhole(batch, items);
  if (together && done.length) throw tooLate(done);
  if (!open.length)
    throw done.length
      ? tooLate(done)
      : conflict(id, 'GONE', 'is for a draft that was discarded since');

  const named = input.documents;
  for (const d of named ?? []) {
    const c = covered.find((x) => isSame(x, d));
    if (!c)
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `documents: ${d.schemaName} ${d.name} isn't in approval ${id}. Nothing was withdrawn.`,
        { field: 'documents' }
      );
    if (c.state === 'done') throw tooLate([c]);
    if (c.stopped && !isAnswered(c, input))
      throw conflict(
        id,
        'ALREADY_WITHDRAWN',
        `was withdrawn already for ${d.schemaName} ${d.name}, with other answers`
      );
    // It isn't withdrawn twice, so "done" may only be said if it stands still.
    await assertNotSince(fyo, id, [c]);
  }
  // What was withdrawn before isn't withdrawn twice: it may be approved anew.
  const rest = open.filter((d) => !d.stopped);
  if (!rest.length)
    throw conflict(id, 'ALREADY_WITHDRAWN', 'was withdrawn already');
  const mine = named
    ? rest.filter((d) => named.some((x) => isSame(x, d)))
    : rest;
  if (!mine.length && named?.some((x) => open.some((d) => isSame(x, d))))
    throw conflict(id, 'ALREADY_WITHDRAWN', 'was withdrawn already for these');
  if (!mine.length)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      'documents: name at least one that is still a draft. Nothing was withdrawn.',
      { field: 'documents' }
    );
  if (together && mine.length < rest.length)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Approval ${id}: its documents post together, so all of them are withdrawn or none. Nothing was withdrawn.`,
      { field: 'documents', reason: 'WHOLE_BATCH', approvalId: id }
    );

  const banks =
    action === 'submit' ? await bankAccounts(fyo) : new Set<string>();
  const out: WithdrawnDocument[] = [];
  const sent: Covered[] = [];
  const unanswered: Covered[] = [];
  for (const d of mine) {
    const said = named?.find((x) => isSame(x, d));
    const then = said?.then ?? input.then ?? 'wait';
    const { schemaName, name } = d;
    if (action !== 'submit' || batch?.till || !paysOut(d, banks)) {
      out.push({ schemaName, name, then });
      continue;
    }
    const money = said?.money ?? input.money;
    if (!money) unanswered.push(d);
    else if (money === 'sent') sent.push(d);
    else if (money === 'sentOther' && then !== 'change')
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${schemaName} ${name}: another amount was sent, or to another payee, so this draft has to change. Nothing was withdrawn.`,
        { field: 'then', reason: 'HAS_TO_CHANGE' }
      );
    else out.push({ schemaName, name, money, then });
  }
  const names = (of: Covered[]) => of.map((d) => d.name).join(', ');
  if (unanswered.length)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `money: was the money of ${names(
        unanswered
      )} sent already, to this payee and in this amount? Nothing was withdrawn.`,
      {
        field: 'money',
        reason: 'MONEY_NOT_ANSWERED',
        documents: unanswered.map(({ schemaName, name }) => ({
          schemaName,
          name,
        })),
      }
    );
  // What was sent stays approved, so that the books get it. Of a batch that
  // posts together, nothing can be left behind then.
  if (sent.length && (together || !out.length)) {
    // Entered twice: what was sent can be the other one.
    const asMuch = [];
    for (const d of sent) asMuch.push(...(await postedAsMuch(fyo, d)));
    const others = asMuch.map((p) => `${p.name} (${p.date})`).join(', ');
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `The money of ${names(
        sent
      )} was sent as approved, so this approval can't be withdrawn. It stays approved and still posts, so that the books show the money. If another detail is wrong, ask the accountant before anything is reversed, and don't pay again.${
        others
          ? ` But the books already have as much: ${others}. If that is the money that was sent, this one wasn't: say "not sent".`
          : ''
      } Nothing was withdrawn.`,
      {
        ...{ field: 'money', reason: 'MONEY_SENT', approvalId: id },
        ...(asMuch.length ? { asMuch } : {}),
      }
    );
  }
  return out;
}

/** Money of the company's goes out by it, or that can't be read. */
export function paysOut(d: Covered, banks: Set<string>): boolean {
  if (d.schemaName !== 'Payment' && d.schemaName !== 'JournalEntry')
    return false;
  if (!d.posting) return true;
  const { out } = moneyMoved(d.posting, banks);
  return out === null || out > 0n;
}

async function lastPlaces(fyo: Fyo): Promise<WithdrawalDetail['after']> {
  const last = async (schemaName: string) => {
    let max = 0;
    for (const { name } of (await fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
    })) as { name: string }[])
      max = Math.max(max, placeOf(name));
    return max;
  };
  return {
    approval: await last(AGENT_APPROVAL),
    batch: await last(AGENT_APPROVAL_BATCH),
  };
}

/**
 * The new request, with the act that names it. Null if it can't be made: the
 * withdrawal holds all the same, and the agent's next request is this one.
 */
async function askedAgain(
  fyo: Fyo,
  of: ApprovalRecord | BatchRecord,
  action: ApprovalAction,
  waits: WithdrawnDocument[],
  input: WithdrawInput,
  record: (newRequest: WithdrawalDetail['newRequest']) => Promise<string>
): Promise<string | null> {
  const args = {
    agentId: of.requestedBy,
    reason: `Asked again when the approval in ${of.id} was withdrawn. ${of.requestReason}`,
    draftedBy: of.draftedBy,
    askedBy: of.draftedBy ? input.approverId : null,
  };
  const ask = async (isBatch: boolean) => {
    const id = await (isBatch ? nextBatchId : nextApprovalId)(fyo);
    return await withDbTransaction(fyo, async () => {
      // The act first: what it says of older requests decides which stand.
      const actionId = await record({ id, isBatch });
      const key = `withdrawn-${actionId}`;
      const made = isBatch
        ? (
            await requestBatchApproval(fyo, {
              ...args,
              key,
              documents: waits.map(({ schemaName, name }) => ({
                schemaName: schemaName as PostableSchema,
                name,
              })),
            })
          ).batch
        : (
            await requestApproval(fyo, {
              ...args,
              key,
              schemaName: waits[0].schemaName as PostableSchema,
              name: waits[0].name,
              action,
            })
          ).record;
      if (made.id !== id || made.status !== 'pending')
        throw new AgentToolError(
          'CONFLICT',
          `${made.id} stands for it already`,
          { field: 'id' }
        );
      return actionId;
    });
  };
  const several = !('schemaName' in of) && waits.length > 1;
  try {
    return await ask(several).catch((error) => {
      // Rejected alone before, it isn't asked for alone again as it is; a
      // batch with only that draft is.
      if (
        several ||
        action !== 'submit' ||
        (error as AgentToolError)?.code !== 'APPROVAL_REJECTED'
      )
        throw error;
      return ask(true);
    });
  } catch (error) {
    // A database error stops the withdrawal too: nothing can be saved now.
    if (error instanceof NotSavedError || isRawDatabaseError(error))
      throw error;
    // Anything else, the core's own errors too, is only about the new request.
    if (!(error instanceof AgentToolError))
      // eslint-disable-next-line no-console
      console.error('[pacioli] withdrawal: no new request', error);
    return null;
  }
}
