/**
 * Issues 328, 383: the last decision about a document counts. An approval
 * that isn't later than a rejection of the same document posts, confirms or
 * cancels nothing, whether either was for the document alone or for a batch
 * that holds it, whatever its content was then, and whichever way it was
 * asked for.
 *
 * **A Delegate can't overturn a person.** A cancel that a person rejected is
 * approved by a person only. A draft can be corrected, so there a person is
 * needed only while it is what the person rejected: the same date, party,
 * lines and posting (`essence`), or, for seven days after the rejection, the
 * same party and total (`sameTotal`). Other words in it are no correction.
 * Where the two can't be compared (the rejection isn't signed by today's key,
 * or its content isn't there), a person decides.
 *
 * **Another draft like it.** One that was discarded and made again has another
 * name. So a person's rejection leaves another draft of the same type to a
 * person too (`alike`): with the same party and total for those seven days, and
 * with the same essence once the rejected one is gone, with no limit. That is
 * all it does: it takes back nothing that a person approved.
 *
 * A rejection counts signed or not: it only ever refuses. Nothing is stored
 * for any of this.
 *
 * **The clock.** `decidedAt` is this computer's time, and a clock can go back.
 * So a rejection is never dated before an approval that is there already
 * (`timeOfNo`), and one asked for in a later request of the same asker counts
 * whatever the times say (`isAfter`). An approval is never dated later than the
 * clock: that could make one count.
 *
 * **A person's withdrawal** (issue 268, withdrawals.ts) is one more no here. It
 * goes by the requests' order in the file instead of the time, for any content
 * and without an end, and it leaves the document to who withdrew it and the
 * owner. Another draft like it (`alike`) is left to those two as well.
 *
 * Never for what is posted already: which approval posted a document is read
 * without it (approvalForPosted, batchItemForPosted, sgInvoiceNow/binding.ts).
 */
import type { Fyo } from 'fyo';
import { canonicalJSON } from 'models/posting/postingContent';
import { exemptionIn } from 'models/regionalModels/us/taxExemption';
import { keptInRequest } from 'models/requestReads';
import type { ApprovalAction, ApprovalRecord } from './approvals';
import {
  AGENT_APPROVAL,
  approvalSignatureCheck,
  approverToken,
  contentHashOf,
  documentContentOf,
  getApproval,
  listApprovalRecords,
} from './approvals';
import { partiesOf } from './approvalOverview';
import type { BatchItem, BatchRecord } from './batches';
import {
  AGENT_APPROVAL_BATCH,
  AGENT_APPROVAL_BATCH_ITEM,
  batchSignatureCheck,
  getBatch,
  getBatchItems,
  listBatches,
  rowToItem,
} from './batches';
import { leftOutOf } from './batchRest';
import { parseUnits } from './decimal';
import { AgentToolError } from './errors';
import { dateWords } from './rejectedCancels';
import { originOf, sameAsker } from './selfApproval';
import { rejectedUndone, undoesWords } from './undoesRejected';
import type { Withdrawal } from './withdrawals';
import {
  isBefore,
  mayDecideAfter,
  numberOf,
  OWNER,
  withdrawalsIn,
} from './withdrawals';
import type {
  ApprovalView,
  BatchView,
  ChangedBatchView,
  ChangedLineView,
  ChangedPostingView,
  ChangedSinceView,
  OverruledView,
  RemittanceSaid,
} from './viewTypes';

type Document = { schemaName: string; name: string };

/** A decision on one document: its own request's, or that of a batch. */
export type Decision = Pick<
  ApprovalRecord,
  | 'id'
  | 'action'
  | 'status'
  | 'decidedAt'
  | 'approverKind'
  | 'approverId'
  | 'decisionReason'
  | 'requestReason'
  | 'contentHash'
  | 'snapshot'
  | 'posting'
> & {
  /** The sign-in that decided; null: the owner's, from before #95. */
  approverCredential?: string | null;
  batch?: BatchRecord;
  /** Who asked: a person; none, an agent. */
  draftedBy?: string | null;
  /** Of another draft, by this name: `alike`. */
  as?: string;
  /** Issue 389: of the cancel of this document, which the draft undoes. */
  undoes?: Document;
  /** Issue 268: no rejection, but a yes that a person withdrew. */
  withdrawal?: Withdrawal;
};

export type Overruled = {
  by: string;
  /**
   * `WITHDRAWN`: this yes was withdrawn, or is older than the withdrawal.
   * `NEEDS_WITHDRAWER`: only who withdrew one, or the owner, may approve it.
   */
  why: 'REJECTED_LATER' | 'NEEDS_PERSON' | 'WITHDRAWN' | 'NEEDS_WITHDRAWER';
  as?: string;
  undoes?: Document;
};

/** The batch's decision, as that on one of its documents. */
export const batchDecision = (
  batch: BatchRecord,
  item: BatchItem
): Decision & Document => ({
  schemaName: item.schemaName,
  name: item.name,
  id: batch.id,
  action: 'submit',
  status: batch.status,
  decidedAt: batch.decidedAt,
  approverKind: batch.approverKind,
  approverId: batch.approverId,
  approverCredential: batch.approverCredential,
  decisionReason: batch.decisionReason,
  requestReason: batch.requestReason,
  contentHash: item.contentHash,
  snapshot: item.snapshot,
  posting: item.posting ?? null,
  batch,
});

export const timeOf = (a: Pick<Decision, 'decidedAt'>) =>
  Date.parse(a.decidedAt ?? '');
const seq = (id: string) => Number(/-(\d+)$/.exec(id)?.[1] ?? 0);

/**
 * The rejected ones among `records`, the last decided first. One that doesn't
 * say when (written outside Pacioli) comes before all.
 */
export function rejectedOf<
  T extends Pick<Decision, 'id' | 'decidedAt' | 'action' | 'status'>
>(records: T[], action: ApprovalAction): T[] {
  const at = (a: T) => {
    const time = timeOf(a);
    return Number.isNaN(time) ? Number.MAX_SAFE_INTEGER : time;
  };
  return records
    .filter((a) => a.action === action && a.status === 'rejected')
    .sort((a, b) => at(b) - at(a) || seq(b.id) - seq(a.id));
}

/** Whether today's key signed this decision. */
export function isSigned(a: Decision): boolean {
  let token: string | null = null;
  try {
    token = approverToken();
  } catch {
    token = null;
  }
  if (!token) return false;
  const check = a.batch
    ? batchSignatureCheck(token, a.batch)
    : approvalSignatureCheck(token, a as ApprovalRecord);
  return check === 'valid';
}

/**
 * Whether a person rejected it. A Delegate did only where the signature says
 * so: a record that can't say who counts as a person's.
 */
export const byPerson = (a: Decision): boolean =>
  a.approverKind !== 'delegate' || !isSigned(a);

/* ---- what a draft is, without its words ---- */

const LINE = ['item', 'account', 'quantity', 'rate', 'tax'] as const;
const POSTS = ['account', 'party', 'debit', 'credit'] as const;
type Row = Record<string, unknown>;
type Content = Pick<Decision, 'action' | 'snapshot' | 'posting'>;
interface Essence {
  schemaName: unknown;
  date: string;
  party: string | null;
  items: string[];
  posting: string[];
}

/**
 * What of a stored content makes it another draft. A list, so that a field
 * added later is words until it is named here, and a person decides. Null when
 * it can't be read. An order posts nothing.
 * What a payment settles isn't in it: the same amount moved to another invoice
 * is left to a person too.
 */
function essence(d: Content): Essence | null {
  const content = documentContentOf(d.snapshot ?? {}) as Row | undefined;
  if (!content?.schemaName || !content.date) return null;
  if (!d.posting && d.action === 'submit') return null;
  const rows = (all: unknown, keys: readonly string[]) =>
    ((all ?? []) as Row[])
      .map((r) =>
        canonicalJSON(Object.fromEntries(keys.map((k) => [k, r[k] ?? null])))
      )
      .sort();
  return {
    schemaName: content.schemaName,
    date: String(content.date),
    party: content.party ? String(content.party) : null,
    items: rows(content.items, LINE),
    posting: rows(d.posting, POSTS),
  };
}

/** Both as they can be compared; null when the rejection can't be relied on. */
function compared(rejected: Decision, now: Decision) {
  if (!isSigned(rejected)) return null;
  if (contentHashOf(rejected.snapshot ?? {}) !== rejected.contentHash)
    return null;
  const [was, is] = [essence(rejected), essence(now)];
  return was && is ? { was, is } : null;
}

/** Whether `now` is what was rejected; null when that can't be told. */
export function sameDraft(rejected: Decision, now: Decision): boolean | null {
  const c = compared(rejected, now);
  return c && canonicalJSON({ ...c.was }) === canonicalJSON({ ...c.is });
}

/**
 * The date printed on the invoice, for who reads what changed (issue 258). Not
 * in `essence`: with another one a draft is still what was rejected, and a
 * person decides.
 */
function invoiceDateOf(d: Content): string | null {
  const content = documentContentOf(d.snapshot ?? {}) as Row | undefined;
  return content?.invoiceDate ? String(content.invoiceDate) : null;
}

/** Issue 407: whether a US sale counts as tax-exempt; likewise. */
const exemptOf = (d: Content) =>
  exemptionIn(documentContentOf(d.snapshot ?? {}) as Row | undefined);

/** Issue 457: what it was made from, and a profit remittance; likewise. */
function madeFromOf(d: Content): string | null {
  const content = documentContentOf(d.snapshot ?? {}) as Row | undefined;
  return content?.backReference ? String(content.backReference) : null;
}
function remittanceOf(d: Content): RemittanceSaid | null {
  const content = documentContentOf(d.snapshot ?? {}) as Row | undefined;
  if (!content?.profitRemittanceYear) return null;
  const { profitRemittanceYear: year, remittanceNoticeDate: day } = content;
  return { year: String(year), noticeDate: day ? String(day) : null };
}

/** The rows of `a` that `b` hasn't got, each as often as it has more. */
const less = (a: string[], b: string[]) => {
  const left = [...b];
  return a.filter((r) => {
    const at = left.indexOf(r);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
};

/**
 * Issue 457: which batches of the goods the lines name; likewise. By line, with
 * its quantity, where the lines are as they were; else each batch once: that
 * the lines changed is said already.
 */
function batchesSince(
  rejected: Content,
  now: Content,
  isSameLines: boolean
): ChangedSinceView['batches'] | null {
  const of = (d: Content) => {
    const content = documentContentOf(d.snapshot ?? {}) as Row | undefined;
    const rows = ((content?.items ?? []) as Row[])
      .filter((r) => r.batch)
      .map(({ item, batch, quantity }) =>
        canonicalJSON({
          item: item ?? null,
          batch: String(batch),
          quantity: isSameLines ? quantity ?? null : null,
        })
      );
    return isSameLines ? rows : [...new Set(rows)];
  };
  const [a, b] = [of(rejected), of(now)];
  const views = (rows: string[]) =>
    rows.map((r) => JSON.parse(r) as ChangedBatchView);
  const [was, is] = [views(less(a, b)), views(less(b, a))];
  if (!was.length && !is.length) return null;
  return { was, now: is, ...(a.length ? {} : { notNamed: true as const }) };
}

/**
 * What changed since a rejection, from what was stored, for who decides; with
 * nothing in it, only words did. Null when that can't be told.
 */
export function changedSince(
  rejected: Decision,
  now: Decision
): ChangedSinceView | null {
  const c = compared(rejected, now);
  if (!c) return null;
  const { was, is } = c;
  const rows = <T>(a: string[], b: string[]) => ({
    was: less(a, b).map((r) => JSON.parse(r) as T),
    now: less(b, a).map((r) => JSON.parse(r) as T),
  });
  const items = rows<ChangedLineView>(was.items, is.items);
  const printed = { was: invoiceDateOf(rejected), now: invoiceDateOf(now) };
  const exemption = { was: exemptOf(rejected), now: exemptOf(now) };
  const isSameLines = !items.was.length && !items.now.length;
  const batches = batchesSince(rejected, now, isSameLines);
  const madeFrom = { was: madeFromOf(rejected), now: madeFromOf(now) };
  const remittance = { was: remittanceOf(rejected), now: remittanceOf(now) };
  const posting = rows<ChangedPostingView>(was.posting, is.posting);
  return {
    ...(was.date !== is.date ? { date: { was: was.date, now: is.date } } : {}),
    ...(printed.was !== printed.now ? { invoiceDate: printed } : {}),
    ...(canonicalJSON(exemption.was) !== canonicalJSON(exemption.now)
      ? { exemption }
      : {}),
    ...(was.party !== is.party
      ? { party: { was: was.party, now: is.party } }
      : {}),
    ...(isSameLines ? {} : { items }),
    ...(batches ? { batches } : {}),
    ...(madeFrom.was !== madeFrom.now ? { madeFrom } : {}),
    ...(canonicalJSON(remittance.was) !== canonicalJSON(remittance.now)
      ? { remittance }
      : {}),
    ...(posting.was.length || posting.now.length ? { posting } : {}),
  };
}

/* ---- the rule ---- */

/**
 * Whether `no` was asked for after `yes`, both by the same asker for this
 * document alone: such a request is made only once the older one was decided or
 * replaced, so it is the later word also where the clock went back in between.
 * An agent's and a person's can wait side by side, and then the numbers say
 * nothing. Batches have numbers of their own, and another draft's request says
 * nothing of this one's.
 */
export const askedLater = (no: Decision, yes: Decision): boolean =>
  ![no, yes].some((d) => d.batch || d.as || d.undoes) &&
  sameAsker(no.draftedBy, yes.draftedBy) &&
  seq(no.id) > seq(yes.id);

/** Whether an approval is surely later than a rejection of the document. */
export const isAfter = (yes: Decision, no: Decision): boolean =>
  timeOf(yes) > timeOf(no) && !askedLater(no, yes);

/** Whether the rejection's own time is after `now`: the clock is behind it. */
export const isAhead = (no: Decision, now: Decision): boolean =>
  Boolean(no.decidedAt) && timeOf(no) > timeOf(now);

/** Of a rejection that counts, where the clock isn't the reason. */
export const COUNTS_AS_LATER =
  "Pacioli counts that rejection as the later decision. Try once more. If it is refused again, stop: asking again gives this same request back. Tell the Human about both requests and why the other one was rejected, and let them decide. Don't change anything only to get a new request.";

/** A clock set forward would let the approval through: never the agent's. */
export const CHECK_CLOCK =
  'the Human to check the date and time of the computer';

/**
 * The time to write for a rejection: the computer's, or that of the newest
 * approval of one of `documents` if that is later. At equal times the rejection
 * counts. Whoever signed the approval: a key that was replaced can be put back.
 */
export async function timeOfNo(
  fyo: Fyo,
  action: ApprovalAction,
  documents: Document[]
): Promise<{ decidedAt: string; isMoved: boolean }> {
  const now = Date.now();
  let time = now;
  const take = (rows: { decidedAt: unknown }[]) => {
    for (const { decidedAt } of rows) {
      const at = decidedAt ? new Date(decidedAt as string).getTime() : NaN;
      if (at > time) time = at;
    }
  };
  const names = new Map<string, string[]>();
  for (const { schemaName, name } of documents) add(names, schemaName, name);
  const approved = { status: 'approved' };
  for (const [referenceType, all] of names)
    for (let i = 0; i < all.length; i += CHUNK) {
      const of = {
        referenceType,
        referenceName: ['in', all.slice(i, i + CHUNK)] as [string, string[]],
      };
      take(
        (await fyo.db.getAllRaw(AGENT_APPROVAL, {
          fields: ['decidedAt'],
          filters: { ...of, ...approved, action },
        })) as { decidedAt: unknown }[]
      );
      // A batch is asked for to post its documents, for nothing else.
      if (action !== 'submit') continue;
      const held = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
        fields: ['batch'],
        filters: of,
      })) as { batch: string }[];
      const batches = [...new Set(held.map((h) => h.batch))];
      for (let j = 0; j < batches.length; j += CHUNK)
        take(
          (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH, {
            fields: ['decidedAt'],
            filters: { ...approved, name: ['in', batches.slice(j, j + CHUNK)] },
          })) as { decidedAt: unknown }[]
        );
    }
  return { decidedAt: new Date(time).toISOString(), isMoved: time > now };
}

/**
 * Which rejection an approval gives way to; null when it counts. `records`:
 * every decision on the document, from both ways of asking, those of batches
 * too (`rejectionsOf`), and those of `othersFor`, for which the time doesn't
 * matter. A Delegate's later rejection outweighs a person's approval too.
 */
export function overruledBy(
  approved: Decision,
  records: Decision[]
): Overruled | null {
  const withdrawn = overruledByWithdrawal(approved, records);
  if (withdrawn) return withdrawn;
  const rejected = rejectedOf(records, approved.action).filter(
    (r) => !r.withdrawal
  );
  // At equal times, or without one, it isn't known to be the last word.
  const last = rejected.find(
    (r) => !r.as && !r.undoes && !isAfter(approved, r)
  );
  if (last) return { by: last.id, why: 'REJECTED_LATER' };
  if (approved.approverKind === 'human') return null;
  const person = rejected.find((r) => personDecides(r, approved));
  return person
    ? {
        by: person.id,
        why: 'NEEDS_PERSON',
        ...(person.as ? { as: person.as } : {}),
        ...(person.undoes ? { undoes: person.undoes } : {}),
      }
    : null;
}

/** Issue 268: the withdrawal that it gives way to. */
function overruledByWithdrawal(
  approved: Decision,
  records: Decision[]
): Overruled | null {
  const here = { id: approved.id, isBatch: Boolean(approved.batch) };
  let needs: Overruled | null = null;
  for (const { withdrawal: w, as, action } of records) {
    if (!w || action !== approved.action) continue;
    if (!as && isBefore(w, here)) return { by: w.id, why: 'WITHDRAWN' };
    if (!isBefore(w, here) && !mayDecideAfter(w, approved))
      needs ??= {
        by: w.id,
        why: 'NEEDS_WITHDRAWER',
        ...(as ? { as } : {}),
      };
  }
  return needs;
}

/** Whether a rejection leaves `now` to a person, whoever is asked. */
export const personDecides = (rejected: Decision, now: Decision): boolean =>
  Boolean(rejected.withdrawal) ||
  (byPerson(rejected) &&
    (now.action === 'cancel' ||
      Boolean(rejected.undoes) ||
      sameDraft(rejected, now) !== false ||
      sameTotal(rejected, now)));

const DAY = 24 * 60 * 60 * 1000;
const ALIKE_DAYS = 7;

/**
 * Type, party and total, as text; null when there is no total to go by. An
 * entry has no party of its own. Goods without a value are left to `essence`.
 */
function partyAndTotal(d: Content): string | null {
  const content = documentContentOf(d.snapshot ?? {}) as Row | undefined;
  if (!content?.schemaName) return null;
  const said = content.grandTotal ?? content.amount;
  let total = said === undefined || said === null ? null : parseUnits(said);
  if (total === null && d.posting) {
    total = 0n;
    for (const row of d.posting) total += parseUnits(row.debit) ?? 0n;
  }
  if (!total) return null;
  return canonicalJSON([
    d.action,
    content.schemaName,
    content.party ? String(content.party) : null,
    String(total),
  ]);
}

/**
 * Not more than seven days before `now` was decided, or before today while it
 * waits; a later one too, and one that doesn't say when.
 */
const recent = (rejected: Decision, now: Decision): boolean =>
  !(timeOf(rejected) < (timeOf(now) || Date.now()) - ALIKE_DAYS * DAY);

/** Rejected lately, with the same party and total. */
function sameTotal(rejected: Decision, now: Decision): boolean {
  const total = recent(rejected, now) ? partyAndTotal(rejected) : null;
  return total !== null && total === partyAndTotal(now);
}

/* ---- reading them ---- */

const keyOf = (d: Document) => `${d.schemaName}\u0000${d.name}`;
const CHUNK = 500;
const add = <T>(to: Map<string, T[]>, key: string, value: T) => {
  const all = to.get(key);
  if (all) all.push(value);
  else to.set(key, [value]);
};

/**
 * The rejected batches that hold each of `documents`, by `keyOf`; read once
 * for all of them. By the stored status: one that was replaced while it waited,
 * or that lapsed, was not rejected.
 */
async function batchRejections(
  fyo: Fyo,
  documents: Document[]
): Promise<Map<string, Decision[]>> {
  const out = new Map<string, Decision[]>();
  const names = new Map<string, string[]>();
  for (const { schemaName, name } of documents) add(names, schemaName, name);
  const batches = new Map<string, BatchRecord | null>();
  for (const [schemaName, all] of names)
    for (let i = 0; i < all.length; i += CHUNK) {
      const held = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
        fields: ['name', 'batch'],
        filters: {
          referenceType: schemaName,
          referenceName: ['in', all.slice(i, i + CHUNK)],
        },
      })) as { name: string; batch: string }[];
      const rejected: string[] = [];
      for (const r of held) {
        if (!batches.has(r.batch))
          batches.set(r.batch, await getBatch(fyo, r.batch));
        if (batches.get(r.batch)?.status === 'rejected') rejected.push(r.name);
      }
      for (let j = 0; j < rejected.length; j += CHUNK)
        for (const row of (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
          fields: ['*'],
          filters: { name: ['in', rejected.slice(j, j + CHUNK)] },
        })) as Row[]) {
          const item = rowToItem(row);
          add(out, keyOf(item), batchDecision(batches.get(item.batch)!, item));
        }
    }
  return out;
}

/** Issue 268: a withdrawal as a decision on `of`, for `overruledBy`. */
export const withdrawnDecision = (
  w: Withdrawal,
  of?: Pick<Decision, 'contentHash' | 'snapshot' | 'posting'> & { as: string }
): Decision => ({
  id: w.id,
  action: w.action,
  status: 'rejected',
  decidedAt: w.at,
  approverKind: 'human',
  approverId: w.approverId,
  approverCredential: w.by,
  decisionReason: w.reason,
  requestReason: '',
  contentHash: '',
  snapshot: {},
  posting: null,
  ...of,
  withdrawal: w,
});

/** The withdrawals of a yes to this document and action. */
export const withdrawnOf = async (
  fyo: Fyo,
  of: Document & { action: ApprovalAction }
): Promise<Decision[]> =>
  (await withdrawalsIn(fyo))
    .filter(
      (w) =>
        w.action === of.action &&
        w.documents.some((d) => keyOf(d) === keyOf(of))
    )
    .map((w) => withdrawnDecision(w));

/**
 * Every rejection of the document for this action, the newest first; and each
 * withdrawal (issue 268).
 * `singles`: its own requests, where they are read already.
 */
export async function rejectionsOf(
  fyo: Fyo,
  of: Document & { action: ApprovalAction },
  singles?: ApprovalRecord[]
): Promise<Decision[]> {
  const { schemaName, name, action } = of;
  const own: Decision[] = (
    singles ?? (await listApprovalRecords(fyo, { schemaName, name, action }))
  ).filter((a) => a.schemaName === schemaName && a.name === name);
  // A batch is asked for to post its documents, for nothing else.
  own.push(...(await withdrawnOf(fyo, of)));
  if (action !== 'submit') return rejectedOf(own, action);
  const inBatches = (await batchRejections(fyo, [of])).get(keyOf(of)) ?? [];
  return rejectedOf([...own, ...inBatches], action);
}

/**
 * The names of `all` that aren't there any more: discarded, or, an order, which
 * is kept, cancelled.
 */
async function goneOf(
  fyo: Fyo,
  schemaName: string,
  all: string[]
): Promise<Set<string>> {
  const gone = new Set(all);
  const names = [...gone];
  const order = schemaName === 'PurchaseOrder';
  for (let i = 0; i < names.length; i += CHUNK)
    for (const r of (await fyo.db.getAllRaw(schemaName, {
      fields: order ? ['name', 'status'] : ['name'],
      filters: { name: ['in', names.slice(i, i + CHUNK)] },
    })) as { name: string; status?: string }[])
      if (r.status !== 'cancelled') gone.delete(r.name);
  return gone;
}

/** What a draft and a rejection are compared by: `essence`, and the total. */
const keysOf = (d: Content): (string | null)[] => {
  const e = essence(d);
  return [e && canonicalJSON([d.action, { ...e }]), partyAndTotal(d)];
};

interface RejectedDraft {
  of: Document;
  keys: (string | null)[];
  gone: boolean;
  read: () => Promise<Decision | null>;
}

/**
 * The rejections of all drafts of a type since `from`, and the older ones of
 * those that are gone. Kept for the request, as a list of approvals asks for
 * each: any write ends that.
 */
function rejectedDrafts(
  fyo: Fyo,
  schemaName: string,
  from: number
): Promise<RejectedDraft[]> {
  const read = async () => {
    const late = (at: unknown) => !(new Date(at as string).getTime() < from);
    type Held = { name: string; referenceName: string; late: boolean };
    const batches = new Map(
      (await listBatches(fyo, { status: 'rejected' })).map((b) => [b.id, b])
    );
    const ids = [...batches.keys()];
    const singles = (
      (await fyo.db.getAllRaw(AGENT_APPROVAL, {
        fields: ['name', 'referenceName', 'decidedAt'],
        filters: { referenceType: schemaName, status: 'rejected' },
      })) as Record<string, string>[]
    ).map((r) => ({ ...r, late: late(r.decidedAt ?? NaN) } as unknown as Held));
    const held: Held[] = [];
    for (let i = 0; i < ids.length; i += CHUNK)
      for (const r of (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
        fields: ['name', 'referenceName', 'batch'],
        filters: {
          referenceType: schemaName,
          batch: ['in', ids.slice(i, i + CHUNK)],
        },
      })) as Record<string, string>[])
        held.push({
          name: r.name,
          referenceName: r.referenceName,
          late: late(batches.get(r.batch)!.decidedAt ?? NaN),
        });
    const gone = await goneOf(
      fyo,
      schemaName,
      [...singles, ...held].map((r) => r.referenceName)
    );
    // Only what can matter is read whole.
    const matters = (r: Held) => r.late || gone.has(r.referenceName);
    const out: RejectedDraft[] = [];
    const own = singles.filter(matters).map((r) => r.name);
    for (let i = 0; i < own.length; i += CHUNK)
      for (const row of (await fyo.db.getAllRaw(AGENT_APPROVAL, {
        fields: ['name', 'referenceName', 'action', 'snapshot', 'posting'],
        filters: { name: ['in', own.slice(i, i + CHUNK)] },
      })) as Row[]) {
        const action = (row.action as ApprovalAction | null) ?? 'submit';
        if (action === 'cancel') continue;
        const { snapshot, posting = null } = rowToItem(row);
        const name = row.referenceName as string;
        out.push({
          of: { schemaName, name },
          keys: keysOf({ action, snapshot, posting }),
          gone: gone.has(name),
          read: () => getApproval(fyo, row.name as string),
        });
      }
    const rows = held.filter(matters).map((r) => r.name);
    for (let i = 0; i < rows.length; i += CHUNK)
      for (const row of (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
        fields: ['*'],
        filters: { name: ['in', rows.slice(i, i + CHUNK)] },
      })) as Row[]) {
        const item = rowToItem(row);
        const r = batchDecision(batches.get(item.batch)!, item);
        out.push({
          of: { schemaName, name: item.name },
          keys: keysOf(r),
          gone: gone.has(item.name),
          read: () => Promise.resolve(r),
        });
      }
    return out;
  };
  return keptInRequest(fyo, `rejectedDrafts ${schemaName} ${from}`, read);
}

/**
 * For each of `drafts`, by `keyOf`: a person's rejections of other drafts that
 * leave it to a person, each with that draft's name (`as`): of the same party
 * and total in the last seven days, or of the same essence and gone now. Read
 * once for all of them, by what was stored, signed or not. One whose content
 * can't be read isn't found: it would hold every draft of its type.
 */
async function alike(
  fyo: Fyo,
  drafts: (Decision & Document)[]
): Promise<Map<string, Decision[]>> {
  const out = new Map<string, Decision[]>();
  const same = new Map<string, string[]>();
  const total = new Map<string, string[]>();
  const byKey = new Map<string, Decision & Document>();
  for (const d of drafts) {
    if (d.action === 'cancel') continue;
    byKey.set(keyOf(d), d);
    const [e, p] = keysOf(d);
    if (e) add(same, e, keyOf(d));
    if (p) add(total, p, keyOf(d));
  }
  if (!same.size && !total.size) return out;
  // Whole days, so that a list reads them once; one more, whatever zone it is.
  const first = Math.min(...drafts.map((d) => timeOf(d) || Date.now()));
  const from = (Math.floor(first / DAY) - ALIKE_DAYS - 1) * DAY;
  for (const schemaName of new Set(drafts.map((d) => d.schemaName)))
    for (const { of, keys, gone, read } of await rejectedDrafts(
      fyo,
      schemaName,
      from
    )) {
      const [e, p] = keys;
      const twins = (gone && e && same.get(e)) || [];
      const equal = (p && total.get(p)) || [];
      if (!twins.length && !equal.length) continue;
      const r = await read();
      if (!r || !byPerson(r)) continue;
      const to = new Set([
        ...twins,
        ...equal.filter((k) => recent(r, byKey.get(k)!)),
      ]);
      to.delete(keyOf(of));
      // A rejected batch can hold several of them.
      for (const draft of to)
        if (!out.get(draft)?.some((x) => x.id === r.id))
          add(out, draft, { ...r, as: of.name });
    }
  return out;
}

interface WithdrawnDraft {
  r: Decision;
  of: Document;
  gone: boolean;
  /** It posted since, and is cancelled now. */
  isCancelled: boolean;
}

/** Issue 268: what was withdrawn and isn't posted now, with its content. */
const withdrawnDrafts = (fyo: Fyo): Promise<WithdrawnDraft[]> =>
  keptInRequest(fyo, 'withdrawnDrafts', async () => {
    const out: WithdrawnDraft[] = [];
    for (const w of await withdrawalsIn(fyo)) {
      if (w.action === 'cancel') continue;
      const batch = w.isBatch ? await getBatch(fyo, w.approval) : null;
      const contents: (ApprovalRecord | BatchItem)[] = [];
      if (batch) contents.push(...(await getBatchItems(fyo, batch.id)));
      const single = w.isBatch ? null : await getApproval(fyo, w.approval);
      if (single) contents.push(single);
      for (const c of contents) {
        if (!w.documents.some((d) => keyOf(d) === keyOf(c))) continue;
        const { schemaName, name, contentHash, snapshot } = c;
        const posting = c.posting ?? null;
        const now = await stateOf(fyo, { schemaName, name });
        if (now === 'done') continue;
        out.push({
          r: withdrawnDecision(w, {
            ...{ contentHash, snapshot, posting },
            as: name,
          }),
          of: { schemaName, name },
          gone: (await goneOf(fyo, schemaName, [name])).has(name),
          isCancelled: now === 'cancelled',
        });
      }
    }
    return out;
  });

/** Whether a draft was posted, or an order confirmed; and cancelled after. */
async function stateOf(
  fyo: Fyo,
  { schemaName, name }: Document
): Promise<'open' | 'done' | 'cancelled'> {
  const isOrder = schemaName === 'PurchaseOrder';
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: isOrder ? ['status'] : ['submitted', 'cancelled'],
    filters: { name },
  })) as { status?: string; submitted?: unknown; cancelled?: unknown }[];
  if (!row) return 'open';
  if (isOrder)
    return row.status !== 'draft' && row.status !== 'cancelled'
      ? 'done'
      : 'open';
  if (Number(row.cancelled ?? 0)) return 'cancelled';
  return Number(row.submitted ?? 0) ? 'done' : 'open';
}

/**
 * Issue 268: for each of `drafts`, the withdrawals of another draft like it, as
 * `alike` finds rejections: payments and entries can't be changed, so one that
 * "has to change" is made again under another name. Nothing asked for before
 * the withdrawal.
 */
async function withdrawnAlike(
  fyo: Fyo,
  drafts: (Decision & Document)[]
): Promise<Map<string, Decision[]>> {
  const out = new Map<string, Decision[]>();
  // Once it has posted, its withdrawal binds nobody any more.
  const all = (await withdrawnDrafts(fyo)).filter((x) => !x.isCancelled);
  if (!all.length) return out;
  for (const d of drafts) {
    if (d.action === 'cancel') continue;
    const [same] = keysOf(d);
    for (const { r, of, gone } of all) {
      if (of.schemaName !== d.schemaName || of.name === d.name) continue;
      if (isBefore(r.withdrawal!, { id: d.id, isBatch: Boolean(d.batch) }))
        continue;
      if ((gone && same && same === keysOf(r)[0]) || sameTotal(r, d))
        add(out, keyOf(d), r);
    }
  }
  return out;
}

const NEARBY_DAYS = 30;
interface Nearby {
  w: Withdrawal;
  of: Document;
  party: string;
  isAlike: boolean;
  /** Posted and cancelled since: only what is open of its money matters. */
  isCancelled: boolean;
}
/**
 * Issue 268: for the approver of `drafts`, what was withdrawn for the same
 * customer or supplier in the last days and hasn't posted since. Those like one
 * of the drafts (`isAlike`) also leave it to who withdrew them; the others only
 * inform, as another total under another name can't be told to be the same.
 */
export async function withdrawnNearby(
  fyo: Fyo,
  drafts: (Decision & Document)[]
): Promise<Nearby[]> {
  const like = new Set(
    [...(await withdrawnAlike(fyo, drafts)).values()].flatMap((all) =>
      all.map((r) => `${r.id} ${r.as ?? ''}`)
    )
  );
  const names = new Set(drafts.map(keyOf));
  const partiesIn = (d: Decision) =>
    partiesOf(documentContentOf(d.snapshot) ?? {});
  const parties = new Set(drafts.flatMap(partiesIn));
  const from = Date.now() - NEARBY_DAYS * DAY;
  return (await withdrawnDrafts(fyo)).flatMap(({ r, of, isCancelled }) => {
    const w = r.withdrawal!;
    const isAlike = like.has(`${r.id} ${r.as ?? ''}`);
    const party = partiesIn(r).find((p) => parties.has(p)) ?? '';
    if (names.has(keyOf(of)) || (!isAlike && !party)) return [];
    // Its money may be missing still, however long ago that was.
    if (!isAlike && !isCancelled && timeOf(r) < from) return [];
    return [{ w, of, party, isAlike, isCancelled }];
  });
}

/**
 * What rejections of something else leave a draft to a person: of another draft
 * (`alike`), and of the cancel of what it undoes (issue 389).
 */
async function othersFor(
  fyo: Fyo,
  drafts: (Decision & Document)[]
): Promise<Map<string, Decision[]>> {
  const out = await alike(fyo, drafts);
  for (const [key, undone] of await rejectedUndone(fyo, drafts))
    out.set(key, [...undone, ...(out.get(key) ?? [])]);
  for (const [key, withdrawn] of await withdrawnAlike(fyo, drafts))
    out.set(key, [...withdrawn, ...(out.get(key) ?? [])]);
  return out;
}

/**
 * `own` with those of `othersFor`. A rejected batch can be in both: said once,
 * where its rejection of the draft itself is enough.
 */
const withOthers = (
  own: Decision[],
  others: Decision[] | undefined,
  now: Decision
): Decision[] =>
  others?.length
    ? rejectedOf(
        [
          ...own,
          ...others.filter(
            (r) => !own.some((o) => o.id === r.id && personDecides(o, now))
          ),
        ],
        now.action
      )
    : own;

/** Which of them `overruledBy` named. */
const rejectionOf = (over: Overruled, rejections: Decision[]): Decision =>
  rejections.find((r) => r.id === over.by && r.as === over.as)!;

/**
 * What `overruledBy` is asked with for one approval of a draft: `own`
 * (`rejectionsOf`), and `othersFor` only where that can matter, as it reads
 * every rejection of the type: not once a person approved it (then only the
 * withdrawals of another draft like it, issue 268). Nor for each
 * document while `submit_batch` runs: `leftOutOf` looked for the whole batch
 * just before, so a person's no to ANOTHER, equal draft that comes meanwhile
 * is seen by the next call only.
 */
export async function rejectionsAgainst(
  fyo: Fyo,
  approved: Decision & Document,
  own: Decision[]
): Promise<Decision[]> {
  if (approved.action === 'cancel') return own;
  if (overruledBy(approved, own)) return own;
  const others = await (approved.approverKind === 'human'
    ? withdrawnAlike
    : othersFor)(fyo, [approved]);
  return withOthers(own, others.get(keyOf(approved)), approved);
}

/**
 * The same for each document of a batch by its item's id, read once for all.
 * With those of `othersFor`, for the decision on `batch`; or, `isByPerson`, only
 * the withdrawals among them, as nothing else outweighs a person's yes.
 */
export async function rejectionsIn(
  fyo: Fyo,
  items: BatchItem[],
  batch: BatchRecord,
  isByPerson = false
): Promise<Map<string, Decision[]>> {
  if (!items.length) return new Map();
  const all = await batchRejections(fyo, items);
  const asked = new Set(items.map(keyOf));
  const names = [...new Set(items.map((i) => i.name))];
  for (let i = 0; i < names.length; i += CHUNK)
    for (const r of (await fyo.db.getAllRaw(AGENT_APPROVAL, {
      fields: ['name', 'referenceType', 'referenceName'],
      filters: {
        status: 'rejected',
        referenceName: ['in', names.slice(i, i + CHUNK)],
      },
    })) as Record<string, string>[]) {
      const key = keyOf({ schemaName: r.referenceType, name: r.referenceName });
      const a = asked.has(key) && (await getApproval(fyo, r.name));
      if (a) add<Decision>(all, key, a);
    }
  for (const w of await withdrawalsIn(fyo))
    for (const d of w.action === 'submit' ? w.documents : [])
      if (asked.has(keyOf(d))) add(all, keyOf(d), withdrawnDecision(w));
  const others = await (isByPerson ? withdrawnAlike : othersFor)(
    fyo,
    items.map((i) => batchDecision(batch, i))
  );
  return new Map(
    items.flatMap((i): [string, Decision[]][] => {
      const own = rejectedOf(all.get(keyOf(i)) ?? [], 'submit');
      const rejected = withOthers(
        own,
        others.get(keyOf(i)),
        batchDecision(batch, i)
      );
      return rejected.length ? [[i.id, rejected]] : [];
    })
  );
}

export interface TakenBack {
  item: BatchItem;
  over: Overruled;
  rejection: Decision;
}

/**
 * The documents of an approved batch, not posted by it yet, for which its
 * approval no longer counts, in its order.
 */
export async function takenBackIn(
  fyo: Fyo,
  batch: BatchRecord,
  items: BatchItem[],
  read?: Map<string, Decision[]>
): Promise<TakenBack[]> {
  if (batch.status !== 'approved') return [];
  const open = items.filter((i) => !i.consumedAt);
  const rejections =
    read ??
    (await rejectionsIn(fyo, open, batch, batch.approverKind === 'human'));
  return open.flatMap((item) => {
    const rejected = rejections.get(item.id) ?? [];
    const over = overruledBy(batchDecision(batch, item), rejected);
    return over ? [{ item, over, rejection: rejectionOf(over, rejected) }] : [];
  });
}

/* ---- what the agent and the approver are told ---- */

/** Which rejection, for a view: read live, not signed. */
export const overruledView = (
  over: Overruled,
  rejection: Decision
): OverruledView => ({
  ...over,
  ...(rejection.batch ? { batch: true as const } : {}),
  at: rejection.decidedAt,
  approver: rejection.approverId,
  reason: rejection.decisionReason,
});

/** `the same type, party and total`: an entry, for one, has no party. */
const sameAs = (d: Content): string => {
  const content = documentContentOf(d.snapshot ?? {}) as Row | undefined;
  return `the same type${content?.party ? ', party' : ''} and total`;
};

/** Why a person's rejection leaves `now` to a person. */
function stillWhy(rejection: Decision, now: Decision): string {
  if (rejection.undoes)
    return `this draft ${undoesWords(rejection.undoes.name)}`;
  if (rejection.as) return `this draft is of ${sameAs(now)}`;
  const same = sameDraft(rejection, now);
  if (same === null) return "Pacioli can't tell whether it was corrected since";
  if (!same)
    return `it is still of ${sameAs(now)}, less than ${ALIKE_DAYS} days later`;
  const changed = changedSince(rejection, now) ?? {};
  const { batches, madeFrom, remittance } = changed;
  /** What only changed, and what the rejected request didn't show. */
  const only: string[] = [];
  const notShown: string[] = [];
  if (changed.exemption) only.push("the sale's exemption from sales tax");
  if (batches)
    (batches.notNamed ? notShown : only).push(
      'which batch of the goods a line is for'
    );
  if (madeFrom)
    (madeFrom.was ? only : notShown).push(
      'which goods document it was made from'
    );
  if (remittance)
    (remittance.was ? only : notShown).push(
      'the year whose profit it remits and the day of the notice'
    );
  const said = !only.length
    ? 'nothing that Pacioli compares (date, party, lines, posting) has changed since'
    : `only ${only.join(' and ')} ${
        only.length > 1 ? 'have' : 'has'
      } changed since`;
  return notShown.length
    ? `${said} (the rejected request didn't show ${notShown.join(' and ')})`
    : said;
}

/**
 * Why an approval of a draft no longer counts, and how to go on: the same words
 * at the posting gate and in the agent's views. Not a cancel's, which has its
 * own way back (rejectedCancels.ts).
 */
export async function takenBackWords(
  fyo: Fyo,
  approved: Decision,
  over: Overruled,
  rejection: Decision,
  fromUi = false
): Promise<string> {
  if (rejection.withdrawal)
    return await withdrawnWords(fyo, approved, over, rejection.withdrawal);
  const on = await dateWords(fyo, rejection.decidedAt);
  const where = `${rejection.batch ? 'batch ' : ''}${rejection.id}`;
  const said = `(${[where, on, rejection.approverId ?? 'the approver']
    .filter(Boolean)
    .join(', ')}: “${rejection.decisionReason ?? 'no reason given'}”)`;
  if (over.undoes)
    return `A person rejected cancelling ${
      over.undoes.name
    } ${said}, and ${stillWhy(rejection, approved)}: the approval in ${
      approved.id
    } by a Delegate doesn't count. Tell the Human before going on, and don't undo ${
      over.undoes.name
    } another way. If they want this draft, ask for approval again, for a person to decide.`;
  if (over.why === 'NEEDS_PERSON')
    return `A person said no to ${
      over.as ?? 'this draft'
    } ${said}, and ${stillWhy(rejection, approved)}: the approval in ${
      approved.id
    } by a Delegate doesn't count. Ask for approval again, for a person to decide; tell the Human why it was rejected.`;
  // Asked for alone, exactly what was rejected alone is refused (issue 328).
  const refused =
    !rejection.batch && rejection.contentHash === approved.contentHash;
  return `A later decision said no to this draft ${said}: the earlier approval in ${
    approved.id
  } no longer counts. ${
    refused
      ? 'Tell the Human why it was rejected. Change the draft before asking again; only if the Human says nothing in it is wrong, discard it and make it again.'
      : `Ask for approval again${
          fromUi ? ' from the approval UI' : ''
        }, or change the draft first; tell the Human why it was rejected.`
  }`;
}

/** Issue 268: who may approve after a withdrawal, as words. */
export const whoDecidesAfter = (w: Withdrawal): string =>
  w.scope === 'own' && w.by !== OWNER && w.isSigned
    ? `${w.approverId} or the owner`
    : 'the owner';

/**
 * Issue 268: how the agent asks again for a draft that waits after a withdrawal
 * with no new request. One that was ever rejected alone isn't asked for alone
 * again as it is, and it can't be changed either.
 */
export async function askAgainWords(
  fyo: Fyo,
  { schemaName, name }: Document,
  action: ApprovalAction
): Promise<string> {
  const isRejected =
    action === 'submit' &&
    (await listApprovalRecords(fyo, { schemaName, name, action })).some(
      (a) => a.status === 'rejected'
    );
  return isRejected
    ? `Ask for its approval again in a batch with only this draft (request_batch_approval { documents: [{ schemaName: "${schemaName}", name: "${name}" }] }), as it was rejected before`
    : 'Ask for its approval again';
}

/** Issue 268: the same for a withdrawal, and what the agent does now. */
export async function withdrawnWords(
  fyo: Fyo,
  approved: { id: string; name?: string },
  over: Overruled | null,
  w: Withdrawal
): Promise<string> {
  const on = await dateWords(fyo, w.at);
  const said = `(${[numberOf(w), on, w.approverId]
    .filter(Boolean)
    .join(', ')}: “${w.reason}”)`;
  const who = whoDecidesAfter(w);
  if (over?.why === 'NEEDS_WITHDRAWER')
    return `${
      over.as
        ? `${over.as} is like this draft, and its approval was withdrawn ${said}. So only ${who} can approve this one`
        : `An approval of it was withdrawn ${said}, so only ${who} can approve it`
    }: the approval in ${
      approved.id
    } doesn't count. Ask for approval again, for ${who} to decide.`;
  const its = w.documents.filter((d) => d.name === approved.name);
  const of = its.length ? its : w.documents;
  const next = of.every((d) => d.then === 'change')
    ? `It has to change first: correct the draft, or discard it and make it again, and then ask for approval; only ${who} can approve it.`
    : w.newRequest
    ? `Don't change the draft and don't ask again: ${w.newRequest.id} waits for ${who} to decide.`
    : `Don't change the draft. ${
        of.length === 1
          ? await askAgainWords(fyo, of[0], w.action)
          : 'Ask for its approval again'
      }, for ${who} to decide.`;
  if (w.overtaken)
    return `this company file was put back from a backup. After that backup was made, ${
      w.approverId
    } ${w.scope === 'own' ? 'withdrew' : 'stopped'} the approval in ${
      approved.id
    } (${[on, `“${w.reason}”`]
      .filter(Boolean)
      .join(': ')}), so it posts nothing. ${next} Tell the Human.`;
  return `The approval in ${approved.id} was ${
    w.scope === 'own' ? 'withdrawn' : 'stopped by the owner'
  } ${said}, so it posts nothing. ${next} Tell the Human.`;
}

/** Issue 268: a withdrawn approval at the gate, where nothing else counts. */
export async function withdrawnError(
  fyo: Fyo,
  of: Document & { action: ApprovalAction },
  approval: string,
  details: Record<string, unknown>
): Promise<AgentToolError> {
  const all = await withdrawalsIn(fyo);
  const w = all.find((x) => x.approval === approval);
  const words = w
    ? await withdrawnWords(fyo, { id: approval, name: of.name }, null, w)
    : `The approval in ${approval} was withdrawn before it posted, so it posts nothing. Ask for approval again, for the owner to decide, and tell the Human.`;
  return new AgentToolError(
    'APPROVAL_WITHDRAWN',
    `${of.schemaName} ${of.name}: ${words} ${nothingDone(of.action)}`,
    {
      ...details,
      approved: approval,
      reason: 'WITHDRAWN',
      ...(w ? { overruledBy: withdrawnBy(w), withdrawal: w.id } : {}),
    }
  );
}

const withdrawnBy = (w: Withdrawal): OverruledView =>
  overruledView({ by: w.id, why: 'WITHDRAWN' }, withdrawnDecision(w));

const nothingDone = (action: ApprovalAction) =>
  action === 'confirm'
    ? 'Nothing was confirmed.'
    : action === 'cancel'
    ? 'Nothing was cancelled.'
    : 'Nothing was posted.';

/** The posting gate: why `approved`, which verifies, allows nothing. */
export async function takenBackError(
  fyo: Fyo,
  of: Document,
  approved: Decision,
  over: Overruled,
  rejections: Decision[],
  details: Record<string, unknown>,
  fromUi = false
): Promise<AgentToolError> {
  const rejection = rejectionOf(over, rejections);
  return new AgentToolError(
    rejection.withdrawal ? 'APPROVAL_WITHDRAWN' : 'APPROVAL_REJECTED',
    `${of.schemaName} ${of.name}: ${await takenBackWords(
      fyo,
      approved,
      over,
      rejection,
      fromUi
    )} ${nothingDone(approved.action)}`,
    {
      ...details,
      reason: over.why,
      approved: approved.id,
      overruledBy: overruledView(over, rejection),
      ...(over.why === 'NEEDS_PERSON' ? { needsPerson: true } : {}),
      ...(rejection.withdrawal ? { withdrawal: rejection.id } : {}),
    }
  );
}

/**
 * Issue 268: approving what only who withdrew it, or the owner, may approve;
 * or a request from before the withdrawal, which would post nothing.
 */
export function assertWithdrawnApprovable(
  id: string,
  of: Document,
  over: Overruled,
  rejection: Decision
): void {
  const w = rejection.withdrawal;
  if (!w) return;
  const who = whoDecidesAfter(w);
  const what = `${of.schemaName} ${of.name}`;
  const number = numberOf(w);
  const numbered = number ? ` (${number})` : '';
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    over.why === 'WITHDRAWN'
      ? `Approval ${id} was asked for before the approval of ${what} was withdrawn${numbered}, so approving it would post nothing. Ask for approval again, for ${who} to decide. Nothing was approved; it can be rejected.`
      : `Approval ${id}: ${
          over.as
            ? `${over.as} is like ${what}, and its approval was withdrawn`
            : `the approval of ${what} was withdrawn`
        }${numbered}, so only ${who} can approve ${
          over.as ? 'this one' : 'it'
        } now. Nothing was approved; it can be rejected.`,
    {
      field: 'id',
      reason: over.why,
      withdrawal: w.id,
      ...(over.as ? { as: over.as } : {}),
      mayDecide: w.isSigned && w.scope === 'own' ? [w.by, OWNER] : [OWNER],
    }
  );
}

/**
 * Approving a draft, alone or in a batch: refused early for what the gate would
 * refuse later. Rejecting works for everybody who may decide.
 */
export async function assertDraftApprovable(
  fyo: Fyo,
  id: string,
  documents: { of: Document; now: Decision; rejections: Decision[] }[]
): Promise<void> {
  const held = documents.flatMap(({ of, now, rejections }) => {
    const over = overruledBy(now, rejections);
    return over
      ? [{ of, now, over, rejection: rejectionOf(over, rejections) }]
      : [];
  });
  if (!held.length) return;
  for (const h of held)
    assertWithdrawnApprovable(id, h.of, h.over, h.rejection);
  const later = held.filter((h) => h.over.why === 'REJECTED_LATER');
  const ahead = later.find((h) => isAhead(h.rejection, h.now));
  const first = ahead ?? later[0];
  const which = [
    ...held
      .slice(0, 5)
      .map(({ of, now, over, rejection }) =>
        first
          ? `${of.schemaName} ${of.name} (${over.by})`
          : `${of.schemaName} ${of.name}: a person rejected ${
              over.undoes ? `cancelling ${over.undoes.name}` : over.as ?? 'it'
            } in ${over.by}, and ${stillWhy(rejection, now)}`
      ),
    ...(held.length > 5 ? ['…'] : []),
  ].join(first ? ', ' : '; ');
  const list = held.map((h) => ({
    schemaName: h.of.schemaName,
    name: h.of.name,
    rejected: h.over.by,
    ...(h.over.as ? { as: h.over.as } : {}),
    ...(h.over.undoes ? { undoes: h.over.undoes } : {}),
  }));
  if (!first)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Approval ${id}: only a person can approve it now. ${which}. Nothing was approved; a Delegate may reject it.`,
      {
        field: 'approverKind',
        reason: 'DRAFT_NEEDS_PERSON',
        rejected: held[0].over.by,
        documents: list,
      }
    );
  const at = await dateWords(fyo, first.rejection.decidedAt, true);
  // Nothing approves it before that time; a new one doesn't wait. A draft
  // that a request waits for can't be discarded, so the rejecting goes first,
  // and that is the Human's.
  const takeAway =
    first.of.schemaName === 'PurchaseOrder'
      ? 'cancel the order'
      : 'discard the draft';
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `Approval ${id} can't be approved yet: ${which} was rejected${
      ahead
        ? `, recorded with the time ${at!}, which is later than this computer's time now. An approval would count as the older decision and post nothing. Ask ${CHECK_CLOCK}; never change them yourself. If they are right, tell the Human why it was rejected before. Only if they still want it: they reject this request, then ${takeAway}, make it again and ask for approval.`
        : at
        ? `, recorded with the time ${at}. ${COUNTS_AS_LATER}`
        : ` without a time, so Pacioli can’t tell which decision is the later one. An approval would count as the older decision and post nothing. Ask ${CHECK_CLOCK}; never change them yourself.`
    } Nothing was approved.`,
    {
      field: 'id',
      reason: 'REJECTED_LATER',
      ...(ahead ? { laterThanNow: true } : {}),
      rejected: first.over.by,
      documents: list,
    }
  );
}

const LISTED = 5;
const asRejectedBefore = (r: Decision, now: Decision) => ({
  id: r.id,
  ...(r.batch ? { batch: true as const } : {}),
  ...(r.as ? { as: r.as } : {}),
  ...(r.undoes ? { undoes: r.undoes } : {}),
  at: r.decidedAt,
  by: r.approverId,
  byKind: r.approverKind,
  reason: r.decisionReason,
  asked: r.requestReason,
  // Of a cancel, there is nothing to compare a draft with.
  ...(r.undoes ? {} : { changed: changedSince(r, now) }),
});

/**
 * What the approver and the agent are told of a draft's rejections, read live
 * and not signed. `a`: a request that can still be used.
 */
export async function draftRejections(
  fyo: Fyo,
  a: ApprovalRecord,
  own: Decision[]
): Promise<Pick<ApprovalView, 'rejectedBefore' | 'needsPerson' | 'overruled'>> {
  const others = await othersFor(fyo, [a]);
  const rejections = withOthers(own, others.get(keyOf(a)), a);
  const over = a.status === 'approved' ? overruledBy(a, rejections) : null;
  const rejection = over && rejectionOf(over, rejections);
  const before = rejections.filter(
    (r) =>
      !r.withdrawal &&
      (a.status === 'pending' ||
        (timeOf(r) < timeOf(a) &&
          !(a.status === 'approved' && askedLater(r, a))))
  );
  return {
    ...(before.length
      ? {
          rejectedBefore: {
            count: before.length,
            askAgainFrom: null,
            last: before.slice(0, LISTED).map((r) => asRejectedBefore(r, a)),
          },
        }
      : {}),
    ...(a.status === 'pending' && rejections.some((r) => personDecides(r, a))
      ? { needsPerson: true as const }
      : {}),
    ...(over && rejection
      ? {
          overruled: {
            ...overruledView(over, rejection),
            words: await takenBackWords(
              fyo,
              a,
              over,
              rejection,
              originOf(a) === 'approver'
            ),
          },
        }
      : {}),
  };
}

const LISTED_IN_BATCH = 20;

/**
 * The same for the documents of a batch that it hasn't posted. `wontPost`: the
 * ids of all that it doesn't post any more, for their rows on the page.
 */
export async function batchRejectionsView(
  fyo: Fyo,
  batch: BatchRecord,
  items: BatchItem[]
): Promise<
  Pick<
    BatchView,
    'rejectedBefore' | 'needsPerson' | 'overruled' | 'leftOut'
  > & { wontPost?: Set<string> }
> {
  if (batch.supersededBy || batch.status === 'rejected') return {};
  const open = items.filter((i) => !i.consumedAt);
  const rejections = await rejectionsIn(fyo, open, batch);
  if (!rejections.size) return {};
  const drafts = await unposted(
    fyo,
    open.filter((i) => rejections.has(i.id))
  );
  const { out, taken, entry } = await leftOutOf(fyo, batch, open, rejections);
  const left = taken.length ? await unposted(fyo, open) : [];
  const nothingPosts = entry || (out.size > 0 && out.size === left.length);
  const before = drafts.flatMap((item) => {
    const now = batchDecision(batch, item);
    const last = rejections
      .get(item.id)!
      .find(
        (r) =>
          !r.withdrawal &&
          (batch.status === 'pending' || timeOf(r) < timeOf(now))
      );
    return last ? [{ item, now, last }] : [];
  });
  // Those that a person has to decide first: that is what to look at.
  const shown = before
    .map((b) => ({ ...b, same: personDecides(b.last, b.now) ? 0 : 1 }))
    .sort((a, b) => a.same - b.same)
    .slice(0, LISTED_IN_BATCH);
  return {
    ...(before.length
      ? {
          rejectedBefore: {
            count: before.length,
            documents: shown.map(({ item, now, last }) => ({
              schemaName: item.schemaName,
              name: item.name,
              ...asRejectedBefore(last, now),
            })),
          },
        }
      : {}),
    ...(batch.status === 'pending' &&
    drafts.some((item) =>
      rejections
        .get(item.id)!
        .some((r) => personDecides(r, batchDecision(batch, item)))
    )
      ? { needsPerson: true as const }
      : {}),
    ...(taken.length
      ? {
          overruled: await Promise.all(
            taken
              .slice(0, LISTED_IN_BATCH)
              .map(async ({ item, over, rejection }) => ({
                schemaName: item.schemaName,
                name: item.name,
                ...overruledView(over, rejection),
                words: await takenBackWords(
                  fyo,
                  batchDecision(batch, item),
                  over,
                  rejection,
                  originOf(batch) === 'approver'
                ),
              }))
          ),
          leftOut: {
            count: out.size,
            documents: [...out.values()].slice(0, LISTED_IN_BATCH),
            ...(nothingPosts ? { nothingPosts: true as const } : {}),
            ...(entry && left.length > out.size
              ? {
                  alsoHeld: {
                    entry: entry.name,
                    count: left.length - out.size,
                  },
                }
              : {}),
          },
          wontPost: new Set(nothingPosts ? left.map((i) => i.id) : out.keys()),
        }
      : {}),
  };
}

/** Those of `items` that aren't posted: drafts, and discarded ones. */
export async function unposted(
  fyo: Fyo,
  items: BatchItem[]
): Promise<BatchItem[]> {
  const posted = new Set<string>();
  const names = new Map<string, string[]>();
  for (const { schemaName, name } of items) add(names, schemaName, name);
  for (const [schemaName, all] of names)
    for (let i = 0; i < all.length; i += CHUNK)
      for (const { name, submitted } of (await fyo.db.getAllRaw(schemaName, {
        fields: ['name', 'submitted'],
        filters: { name: ['in', all.slice(i, i + CHUNK)] },
      })) as { name: string; submitted?: unknown }[])
        if (Number(submitted ?? 0)) posted.add(keyOf({ schemaName, name }));
  return items.filter((i) => !posted.has(keyOf(i)));
}
