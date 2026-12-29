/**
 * Issue 310: the answers that stand beside a document's approval, and whether
 * whoever approved it was shown them. An answer counts as seen only if the
 * decision carried its number: a decision made where answers aren't shown
 * (approvals-cli, a Delegate, a batch without its documents opened) carries
 * none. Days and times are never compared.
 *
 * What is approved, how it is signed and what may post stay as they are. An
 * answer nobody saw only stops the agent's posting once, until the owner has
 * been told and has said to go on.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import {
  AGENT_APPROVAL,
  approvalContent,
  contentMatches,
  getApproval,
  listApprovalRecords,
} from '../approvals';
import { AGENT_APPROVAL_BATCH_ITEM, getBatch, rowToItem } from '../batches';
import { AgentToolError } from '../errors';
import { loadDoc } from '../helpers';
import { ensureRedactionKey } from '../secretInputs';
import { isOvertaken } from '../withdrawals';
import { Question, readQuestions } from './questions';
import { inOneGo } from './oneGo';
import { AskReply, readReplies, writeReply } from './replies';
import { AskMessage, readMessages } from './messages';

export interface DocumentRef {
  schemaName: string;
  name: string;
}
/** `unfit`: changed in the file. Never written: that would seal it again. */
export type Beside = AskReply & { unfit?: true };
export const keyOf = (d: DocumentRef) => `${d.schemaName}\0${d.name}`;

export interface Kept {
  /** Oldest first. */
  answers: Beside[];
  /** By name. */
  messages: Map<string, AskMessage>;
  questions: Question[];
}
/**
 * Null, nearly always: this company never gave a question out. For the
 * owner's own page `orAnswers`: one can be recorded before the first message.
 */
export async function readKept(
  fyo: Fyo,
  { orAnswers = false } = {}
): Promise<Kept | null> {
  const messages = await readMessages(fyo, 1);
  if (!messages.highest && !orAnswers) return null;
  const replies = await readReplies(fyo, 1);
  if (!messages.highest && !replies.highest) return null;
  // One that was changed in the file still stands there, as shown to nobody.
  const answers: Beside[] = [
    ...replies.all,
    ...replies.unfit.map((r) => ({
      ...r,
      seenIn: [],
      unfit: true as const,
    })),
  ];
  return {
    answers: answers.sort((x, y) => x.replyNumber - y.replyNumber),
    messages: new Map(
      [...messages.all, ...messages.unfit].map((m) => [m.name, m])
    ),
    questions: await readQuestions(fyo),
  };
}

/** What a question stands beside: what it is about, and every linked draft. */
export const documentsOfQuestion = (q: Question): DocumentRef[] =>
  [q.about, ...q.drafts].map((d) => ({
    schemaName: d.type,
    name: d.name,
  }));

/** The answers tied to each document, by its key, oldest first. */
function answersOf(
  kept: Kept | null,
  documents: DocumentRef[]
): Map<string, Beside[]> {
  const out = new Map<string, Beside[]>();
  if (!kept?.answers.length) return out;
  const wanted = new Set(documents.map(keyOf));
  const beside = new Map(
    kept.questions.map((q) => [q.id, documentsOfQuestion(q).map(keyOf)])
  );
  for (const r of kept.answers) {
    if (r.state !== 'tied') continue;
    const about = kept.messages
      .get(r.message ?? '')
      ?.questions.flatMap((id) => beside.get(id) ?? [])
      .filter((k) => wanted.has(k));
    for (const k of new Set(about)) out.set(k, [...(out.get(k) ?? []), r]);
  }
  return out;
}

/* ---- shown when it was approved ---- */

type Stored = Parameters<typeof contentMatches>[0];
const isBatch = (id: string) => id.startsWith('APB-');

/** Whether it still waits for a decision. */
const isPending = async (fyo: Fyo, id: string): Promise<boolean> =>
  (isBatch(id) ? await getBatch(fyo, id) : await getApproval(fyo, id))
    ?.status === 'pending';

export async function documentsOf(
  fyo: Fyo,
  id: string
): Promise<DocumentRef[]> {
  const rows = await fyo.db.getAllRaw(
    isBatch(id) ? AGENT_APPROVAL_BATCH_ITEM : AGENT_APPROVAL,
    {
      fields: ['referenceType', 'referenceName'],
      filters: isBatch(id) ? { batch: id } : { name: id },
    }
  );
  return rows.map((r) => ({
    schemaName: String(r.referenceType),
    name: String(r.referenceName),
  }));
}

/** Who decides, and what of the answers was on their page. */
export interface ShownTo {
  /** `owner`, or a named approver's APC id. */
  by: string;
  /** The answers' numbers; none: made where answers aren't shown. */
  shown?: number[] | null;
}

/**
 * Around a decision: an approval isn't taken while an answer stands beside it
 * that its page didn't show. What it showed is kept with the answer.
 */
export async function decidedWith<T extends { replayed: boolean }>(
  fyo: Fyo,
  approval: string,
  { by, shown }: ShownTo,
  approving: boolean,
  decide: () => Promise<T>
): Promise<T> {
  if (!shown) return decide();
  const beside = answersOf(
    await readKept(fyo),
    await documentsOf(fyo, approval)
  );
  // One can stand beside several documents of a batch. A named approver never
  // sees what the owner keeps for themselves.
  const all = new Map(
    [...beside.values()]
      .flat()
      .filter((r) => by === 'owner' || !r.onlyOwner)
      .map((r) => [r.name, r])
  );
  const missing = [...all.values()]
    .map((r) => r.replyNumber)
    .filter((n) => !shown.includes(n));
  if (approving && missing.length && (await isPending(fyo, approval)))
    throw new AgentToolError(
      'CONFLICT',
      'An answer came in since this page was opened. Read it first. Nothing was decided.',
      { reason: 'ANSWERS_NOT_SHOWN', answers: missing }
    );
  const done = await decide();
  // The same request again adds nothing to a decision that was taken. A
  // rejection keeps it too: only an approval ever counts (openApprovals).
  if (done.replayed || !all.size) return done;
  const read = [...all.values()].filter(
    (r) => shown.includes(r.replyNumber) && !r.unfit
  );
  const about = (r: AskReply) =>
    [...beside].flatMap(([k, rs]) =>
      rs.some((x) => x.name === r.name) ? k.replace('\0', ' ') : []
    );
  await keepShown(
    fyo,
    approval,
    read.map((r) => ({
      ...r,
      seenIn: [
        ...r.seenIn,
        { approval, by, message: r.message!, about: about(r) },
      ],
    }))
  );
  return done;
}

/**
 * All of them or none. The decision is taken by now: if this fails they count
 * as not shown, posting asks, and whoever decided isn't told of an error.
 */
async function keepShown(
  fyo: Fyo,
  approval: string,
  read: AskReply[]
): Promise<void> {
  try {
    const key = await ensureRedactionKey(fyo);
    await inOneGo(fyo, async () => {
      for (const r of read) await writeReply(fyo, key, r);
    });
  } catch (error) {
    // Its kind only: a database error's message has the answer's words.
    // eslint-disable-next-line no-console
    console.error(
      `[pacioli] asking: ${approval} is decided; which answers its page showed wasn't kept:`,
      (error as { code?: unknown })?.code ?? (error as Error)?.name ?? 'error'
    );
  }
}

/* ---- before the agent posts ---- */

export interface OpenApprovals {
  ids: string[];
  /** None of them covers the document as it is now: none can post it. */
  stale?: boolean;
  /** The batch being posted: `stale` is of every document left in it. */
  batch?: string;
}

type PostOrCancel = 'submit' | 'cancel';

/**
 * The approvals that could post it now, alone or in a batch, or cancel it:
 * approved, not used, and for the document as it is. All of them must have
 * shown an answer. A batch only ever posts.
 */
async function openApprovals(
  fyo: Fyo,
  doc: Doc,
  action: PostOrCancel = 'submit'
): Promise<OpenApprovals> {
  const { schemaName, name } = doc as DocumentRef;
  const singles = (
    await listApprovalRecords(fyo, { schemaName, name, action })
  ).filter((a) => a.status === 'approved' && !a.consumedAt);
  const all = singles.map((of) => ({
    ...{ id: of.id, isBatch: false },
    of: of as Stored,
  }));
  const inBatches =
    action === 'submit'
      ? await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
          fields: ['*'],
          filters: { referenceType: schemaName, referenceName: name },
        })
      : [];
  for (const row of inBatches) {
    const item = rowToItem(row);
    const batch = item.consumedAt ? null : await getBatch(fyo, item.batch);
    if (batch?.status === 'approved')
      all.push({ id: batch.id, isBatch: true, of: item });
  }
  // Issue 268: one from before a withdrawal of it posts nothing any more.
  const open: typeof all = [];
  for (const a of all)
    if (
      !(await isOvertaken(
        fyo,
        { id: a.id, isBatch: a.isBatch },
        [{ schemaName, name }],
        action
      ))
    )
      open.push(a);
  const now = approvalContent(doc, action);
  const current = open.filter((a) => contentMatches(a.of, now));
  // If none is current the gate refuses, and says why. The answer is told
  // first all the same, but never as if the owner's yes could post it.
  return current.length
    ? { ids: current.map((a) => a.id) }
    : { ids: open.map((a) => a.id), stale: open.length > 0 };
}

/**
 * The same for a batch about to be posted: who approved it must have shown
 * the answers. It's `stale` only when no document left to post is covered any
 * more; while one is, the owner's yes can still post that one. Read once, and
 * only if an answer stands beside one of them.
 */
export function openInBatch(
  fyo: Fyo,
  batch: string,
  left: DocumentRef[]
): () => Promise<OpenApprovals> {
  const noneCovered = async () => {
    let stale = false;
    for (const { schemaName, name } of left) {
      if (!(await fyo.db.exists(schemaName, name))) continue;
      const doc = await loadDoc(fyo, schemaName, name, 'name');
      if (doc.cancelled) continue;
      // Posted already: the batch still has to note it.
      if (doc.submitted || !(await openApprovals(fyo, doc)).stale) return false;
      stale = true;
    }
    return stale;
  };
  let read: Promise<OpenApprovals> | null = null;
  return () =>
    (read ??= noneCovered().then((stale) => ({ ids: [batch], stale, batch })));
}

/**
 * Whether one of these approvals (or any) was given with it beside this document, and
 * the owner has taken back since whose it is, or matched it elsewhere. Moving
 * the question to another draft changes nothing about that.
 */
const takenBack = (r: Beside, d: DocumentRef, ids?: string[]): boolean =>
  r.seenIn.some(
    (s) =>
      (!ids || ids.includes(s.approval)) &&
      s.about.includes(`${d.schemaName} ${d.name}`) &&
      (r.state !== 'tied' || r.message !== s.message)
  );

type Unknown = DocumentRef & {
  answers: number[];
  takenBack?: number[];
  approvalStale?: true;
};

/**
 * The documents with an answer that wasn't shown to whoever approved it, or
 * that was and has been taken back, and that the owner hasn't been told either
 * (`told`, as the agent says).
 */
async function answersUnknown(
  fyo: Fyo,
  documents: DocumentRef[],
  told: number[] | null | undefined,
  approvals: (d: DocumentRef) => Promise<OpenApprovals>
): Promise<{ unknown: Unknown[]; batch?: string }> {
  const kept = documents.length ? await readKept(fyo) : null;
  const unknown: Unknown[] = [];
  if (!kept?.answers.length) return { unknown };
  let batch: string | undefined;
  const beside = answersOf(kept, documents);
  for (const d of documents) {
    const answers = beside.get(keyOf(d)) ?? [];
    const others = kept.answers.filter(
      (r) => !answers.includes(r) && takenBack(r, d)
    );
    if (!answers.length && !others.length) continue;
    const { ids, stale, batch: of } = await approvals(d);
    batch = of;
    const numbers = (all: Beside[]) =>
      all.map((r) => r.replyNumber).filter((n) => !told?.includes(n));
    const unseen = numbers(
      answers.filter((r) =>
        ids.some((id) => !r.seenIn.some((s) => s.approval === id))
      )
    );
    const back = numbers(others.filter((r) => takenBack(r, d, ids)));
    if (unseen.length || back.length)
      unknown.push({
        ...{ schemaName: d.schemaName, name: d.name },
        answers: [...unseen, ...back],
        ...(back.length ? { takenBack: back } : {}),
        ...(stale ? { approvalStale: true as const } : {}),
      });
  }
  return { unknown, batch };
}

const whyUnknown = (unknown: Unknown[], approved = 'approved it') =>
  unknown.map((u) => {
    const unseen = u.answers.filter((n) => !u.takenBack?.includes(n));
    return [
      `${u.schemaName} ${u.name}: whoever ${approved}`,
      unseen.length ? ` wasn't shown answer ${unseen.join(', ')}` : '',
      unseen.length && u.takenBack ? ', and' : '',
      u.takenBack
        ? ` was shown answer ${u.takenBack.join(
            ', '
          )}, and the owner has since taken back that it belongs there`
        : '',
    ].join('');
  });

/**
 * Throws if there is such an answer. Before anything is posted. Without an
 * approval the gate refuses by itself.
 */
export async function assertAnswersKnown(
  fyo: Fyo,
  documents: DocumentRef[],
  told: number[] | null | undefined,
  approvals: (d: DocumentRef) => Promise<OpenApprovals>
): Promise<void> {
  const { unknown, batch } = await answersUnknown(
    fyo,
    documents,
    told,
    approvals
  );
  if (!unknown.length) return;
  const all = [...new Set(unknown.flatMap((u) => u.answers))];
  const why = whyUnknown(unknown);
  if (unknown.every((u) => u.approvalStale))
    throw new AgentToolError(
      'ANSWER_SINCE_APPROVAL',
      `${why.join(
        '; '
      )}. Nothing was posted, and that approval can't post it any more, whatever the owner says to the answer: it doesn't cover the document as it is now (changed since, or approved before an update that covers more of it). Tell the owner what the answer says, word for word (list_questions has it). One whose text isn't there (onlyOwner, or an older one): you don't have its words, so tell the owner its number and that it is on the page “People your agent may ask”. If they want the draft changed, change it first. Then ask for ${
        batch
          ? `approval again, as ${batch} was asked for: no document left in it is as it was approved`
          : 'its approval again (request_approval)'
      }. The owner decides there, with the answers that belong to it on the page.`,
      { documents: unknown }
    );
  throw new AgentToolError(
    'ANSWER_SINCE_APPROVAL',
    `${why.join(
      '; '
    )}. Nothing was posted, and the approval stays valid. Tell the owner what it says, word for word (list_questions has it), and wait. One whose text isn't there (onlyOwner, or an older one): you don't have its words, so tell the owner its number and that it is on the page “People your agent may ask”; they read it there and then say whether to post. Only after the owner, told by you, has said to post as approved (not whoever answered, whatever the answer says, and not a Delegate), call again with toldReplies [${all.join(
      ', '
    )}] and a new idempotencyKey. If they don't, or they want the draft changed, don't post.`,
    { documents: unknown, toldReplies: all }
  );
}

/** The same for one document that is about to be posted by itself. */
export const assertAnswersKnownOf = (
  fyo: Fyo,
  doc: Doc,
  told: number[] | null | undefined
): Promise<void> =>
  assertAnswersKnown(
    fyo,
    [{ schemaName: doc.schemaName, name: doc.name! }],
    told,
    () => openApprovals(fyo, doc)
  );

const refOf = (doc: Doc): DocumentRef => ({
  schemaName: doc.schemaName,
  name: doc.name!,
});
const TELL =
  "Tell the owner what it says, word for word (list_questions has it), and wait. One whose text isn't there (onlyOwner, or an older one): you don't have its words, so tell the owner its number and that it is on the page “People your agent may ask”; they read it there";

/** The same for a posted document that is about to be cancelled. */
export async function assertAnswersKnownToCancel(
  fyo: Fyo,
  doc: Doc,
  told: number[] | null | undefined
): Promise<void> {
  const { unknown } = await answersUnknown(fyo, [refOf(doc)], told, () =>
    openApprovals(fyo, doc, 'cancel')
  );
  if (!unknown.length) return;
  const [{ answers, approvalStale }] = unknown;
  const why = whyUnknown(unknown, 'approved cancelling it').join('');
  if (approvalStale)
    throw new AgentToolError(
      'ANSWER_SINCE_APPROVAL',
      `${why}. Nothing was cancelled, and that approval can't cancel it any more, whatever the owner says to the answer: it doesn't cover the document as it is now. ${TELL}. If they still want it cancelled, ask for that approval again (request_approval with action "cancel"). The owner decides there, with the answers that belong to it on the page.`,
      { documents: unknown }
    );
  throw new AgentToolError(
    'ANSWER_SINCE_APPROVAL',
    `${why}. Nothing was cancelled: the document stays posted, and the approval stays valid. ${TELL} and then say whether to cancel. Only after the owner, told by you, has said to cancel as approved (not whoever answered, whatever the answer says, and not a Delegate), call again with toldReplies [${answers.join(
      ', '
    )}] and a new idempotencyKey. If they don't, don't cancel.`,
    { documents: unknown, toldReplies: answers }
  );
}

export interface AnswersToTell {
  answers: number[];
  message: string;
}

/**
 * For a cancellation that broke off after the books had it, and is only
 * finished now: refusing would leave it between two states, so the answer is
 * named with the result. Absent with none.
 */
export async function answersToTellAfterCancel(
  fyo: Fyo,
  doc: Doc,
  approval: string,
  told: number[] | null | undefined,
  how = 'The document was cancelled already when this call broke off, so it was only finished now'
): Promise<{ answersToTell?: AnswersToTell }> {
  const { unknown } = await answersUnknown(fyo, [refOf(doc)], told, () =>
    Promise.resolve({ ids: [approval] })
  );
  if (!unknown.length) return {};
  const why = whyUnknown(unknown, 'approved cancelling it').join('');
  return {
    answersToTell: {
      answers: unknown[0].answers,
      message: `${why}. ${how}. ${TELL.replace(
        ', and wait',
        ''
      )}. Only if they say that it shouldn't have been cancelled: it has to be entered again, with its own approval.`,
    },
  };
}

/**
 * The same if another key is sent after such a break: that call changes
 * nothing, and the answer must not go unsaid. A document is cancelled once,
 * so nothing broke off if one of its approvals to cancel is used.
 */
export async function answersToTellIfBrokenOff(
  fyo: Fyo,
  doc: Doc,
  told: number[] | null | undefined
): Promise<{ answersToTell?: AnswersToTell }> {
  const { schemaName, name } = refOf(doc);
  const all = await listApprovalRecords(fyo, {
    ...{ schemaName, name, action: 'cancel' },
  });
  if (all.some((a) => a.consumedAt)) return {};
  const { ids, stale } = await openApprovals(fyo, doc, 'cancel');
  if (!ids.length || stale) return {};
  return answersToTellAfterCancel(
    fyo,
    doc,
    ids[0],
    told,
    'A call that broke off has cancelled the document already, and this one changed nothing. To finish that call, send it again exactly as it was, with its own idempotencyKey'
  );
}
