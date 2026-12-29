/**
 * Issue 383: what a later rejection, or a person who withdrew the approval of
 * it (issue 268), leaves out of an approved batch.
 * `submit_batch` asks it before the first posting, and the batch's view says
 * the same.
 */
import type { Fyo } from 'fyo';
import type { BatchItem, BatchRecord } from './batches';
import {
  AGENT_APPROVAL_BATCH_ITEM,
  getBatch,
  getBatchItems,
  outdatedIn,
} from './batches';
import { AGENT_APPROVAL, documentContentOf } from './approvals';
import { undoesWords } from './undoesRejected';
import { AgentToolError } from './errors';
import { coverOf } from './lapse';
import type { Decision, TakenBack } from './lastDecision';
import {
  overruledView,
  takenBackIn,
  unposted,
  whoDecidesAfter,
} from './lastDecision';
import type { DraftRef } from './postingTrial';
import { whyFields } from './staleCause';
import type { NotPostedView } from './viewTypes';

export interface LeftOut {
  /** By item id. */
  out: Map<string, NotPostedView>;
  /** Those of `out` that were rejected or withdrawn. */
  taken: TakenBack[];
  /** The journal entry for which nothing of the batch posts. */
  entry: NotPostedView | null;
}

const CHUNK = 500;
const keyOf = (d: DraftRef) => `${d.schemaName}\u0000${d.name}`;
type Row = Record<string, string | null>;

/** The rows of a table with one of `names` in `field`. */
async function rowsWith(
  fyo: Fyo,
  schemaName: string,
  field: string,
  names: string[],
  fields: string[]
): Promise<Row[]> {
  const out: Row[] = [];
  for (let i = 0; i < names.length; i += CHUNK)
    out.push(
      ...((await fyo.db.getAllRaw(schemaName, {
        fields: [...fields, field],
        filters: { [field]: ['in', names.slice(i, i + CHUNK)] },
      })) as Row[])
    );
  return out;
}

/**
 * Who names one of `drafts`, for each of the types `schemaNames`: what it
 * settles, returns or was made from, as `draftsBefore` (postingTrial.ts) reads
 * it from one document. Asked the other way round, as a batch may have 5,000.
 * Not a payment for the draft credit notes of its invoice: without them more is
 * open on the invoice, never less, so it posts as it was approved.
 * `accounts` is a safety net: an entry that names a draft invoice can't be
 * drafted today (JournalReferenceError).
 */
async function naming(
  fyo: Fyo,
  schemaNames: string[],
  drafts: DraftRef[]
): Promise<{ by: string; on: string }[]> {
  const out: { by: string; on: string }[] = [];
  const gone = new Set(drafts.map(keyOf));
  const names = [...new Set(drafts.map((d) => d.name))];
  const target = (schemaName: string, field: string) =>
    (fyo.getField(schemaName, field) as { target?: string } | undefined)
      ?.target;
  const add = (by: DraftRef, on: DraftRef) =>
    void (gone.has(keyOf(on)) && out.push({ by: keyOf(by), on: on.name }));
  for (const schemaName of schemaNames) {
    for (const table of ['for', 'accounts']) {
      const of = target(schemaName, table);
      if (!of || !fyo.getField(of, 'referenceName')) continue;
      for (const r of await rowsWith(fyo, of, 'referenceName', names, [
        'parent',
        'parentSchemaName',
        'referenceType',
      ]))
        if (r.parentSchemaName === schemaName)
          add(
            { schemaName, name: r.parent! },
            { schemaName: r.referenceType!, name: r.referenceName! }
          );
    }
    for (const field of ['returnAgainst', 'backReference']) {
      const of = target(schemaName, field);
      if (!of) continue;
      for (const r of await rowsWith(fyo, schemaName, field, names, ['name']))
        add({ schemaName, name: r.name! }, { schemaName: of, name: r[field]! });
    }
  }
  return out;
}

/** Those of `items` that another approval, single or batch, was given for. */
async function approvedElsewhere(
  fyo: Fyo,
  batch: BatchRecord,
  items: BatchItem[]
): Promise<Set<string>> {
  const names = [...new Set(items.map((i) => i.name))];
  const of = (r: Row) =>
    keyOf({ schemaName: r.referenceType!, name: r.referenceName! });
  const singles = await rowsWith(fyo, AGENT_APPROVAL, 'referenceName', names, [
    'referenceType',
    'status',
  ]);
  const out = new Set(singles.filter((r) => r.status === 'approved').map(of));
  const approved = new Map<string, boolean>();
  for (const r of await rowsWith(
    fyo,
    AGENT_APPROVAL_BATCH_ITEM,
    'referenceName',
    names,
    ['referenceType', 'batch']
  )) {
    const id = r.batch!;
    if (id === batch.id) continue;
    if (!approved.has(id))
      approved.set(id, (await getBatch(fyo, id))?.status === 'approved');
    if (approved.get(id)) out.add(of(r));
  }
  return out;
}

/**
 * The documents that were rejected or withdrawn, unless approved again since,
 * and those that name one of them. Journal entries can belong together with
 * nothing in them that says so (a year-end close; wages and the entry that
 * pays them), so with one left out nothing of the batch posts.
 */
export async function leftOutOf(
  fyo: Fyo,
  batch: BatchRecord,
  items: BatchItem[],
  rejections?: Map<string, Decision[]>
): Promise<LeftOut> {
  const out = new Map<string, NotPostedView>();
  const all = await takenBackIn(fyo, batch, items, rejections);
  if (!all.length) return { out, taken: [], entry: null };
  const drafts = await unposted(
    fyo,
    all.map((x) => x.item)
  );
  const open = new Set(drafts.map((i) => i.id));
  const again = await approvedElsewhere(fyo, batch, drafts);
  const taken: TakenBack[] = [];
  for (const x of all) {
    const { id, schemaName, name } = x.item;
    if (!open.has(id)) continue;
    if (again.has(keyOf(x.item)) && (await coverOf(fyo, schemaName, name)))
      continue;
    taken.push(x);
    const { by, as, undoes } = x.over;
    out.set(id, {
      schemaName,
      name,
      why: 'overruled',
      by,
      ...(as ? { as } : {}),
      ...(undoes ? { undoes } : {}),
      ...withdrawnIn(x),
    });
  }

  const waiting = new Map(
    items
      .filter((i) => !i.consumedAt && !out.has(i.id))
      .map((i) => [keyOf(i), i])
  );
  const types = [...new Set(items.map((i) => i.schemaName))];
  for (let gone: DraftRef[] = [...out.values()]; gone.length; ) {
    const next: BatchItem[] = [];
    for (const { by, on } of await naming(fyo, types, gone)) {
      const item = waiting.get(by);
      if (!item) continue;
      waiting.delete(by);
      next.push(item);
      const { id, schemaName, name } = item;
      out.set(id, { schemaName, name, why: 'waitsFor', on });
    }
    // Posted on another approval already: it waits for nothing.
    const drafted = new Set((await unposted(fyo, next)).map((i) => i.id));
    for (const i of next) if (!drafted.has(i.id)) out.delete(i.id);
    gone = next.filter((i) => drafted.has(i.id));
  }
  const entry = [...out.values()].find((x) => x.schemaName === 'JournalEntry');
  return { out, taken, entry: entry ?? null };
}

/** Issue 268: what a withdrawal, as one of a batch's rejections, says of it. */
function withdrawnIn({ item, rejection }: TakenBack): Partial<NotPostedView> {
  const w = rejection.withdrawal;
  if (!w) return {};
  const its = w.documents.find((d) => keyOf(d) === keyOf(item));
  return {
    withdrawn: {
      then: (its ?? w.documents[0]).then,
      byOwner: w.scope === 'owner',
      who: whoDecidesAfter(w),
      newRequest: w.newRequest?.id ?? null,
    },
  };
}

/** `SINV-7 was rejected after …, and PAY-3 waits for SINV-7`; at most five. */
export function leftOutWords(left: NotPostedView[]): string {
  const said = left
    .slice(0, 5)
    .map((x) =>
      x.why === 'overruled' && x.undoes
        ? `${x.name} ${undoesWords(x.undoes.name)}, and a person ${
            x.withdrawn
              ? 'withdrew the approval to cancel that'
              : 'rejected cancelling that'
          } in ${x.by!}, so only ${
            x.withdrawn?.who ?? 'a person'
          } can approve it`
        : x.why === 'overruled' && x.as
        ? `${x.name} has the same type${
            x.schemaName === 'JournalEntry' ? '' : ', party'
          } and total as ${x.as}, ${
            x.withdrawn
              ? `whose approval was withdrawn in ${x.by!}`
              : `which a person rejected in ${x.by!}`
          }, so only ${x.withdrawn?.who ?? 'a person'} can approve it`
        : x.why === 'overruled' && x.withdrawn
        ? `the approval of ${x.name} was ${
            x.withdrawn.byOwner ? 'stopped by the owner' : 'withdrawn'
          } in ${x.by!} before it posted`
        : x.why === 'overruled'
        ? `${x.name} was rejected in ${x.by!} after this batch was approved`
        : `${x.name} waits for ${x.on!}`
    );
  if (left.length > 5) said.push(`${left.length - 5} more are left out`);
  return said.length > 1
    ? `${said.slice(0, -1).join(', ')}, and ${said[said.length - 1]}`
    : said[0];
}

/** Why nothing of the batch posts, with a journal entry left out; else null. */
export function nothingPosts(
  batch: BatchRecord,
  left: LeftOut
): AgentToolError | null {
  if (!left.entry) return null;
  const { over, rejection } = left.taken[0];
  const did = rejection.withdrawal ? 'withdrawn' : 'rejected';
  const notPosted = [...left.out.values()];
  return new AgentToolError(
    rejection.withdrawal ? 'APPROVAL_WITHDRAWN' : 'APPROVAL_REJECTED',
    `Approval batch ${batch.id}: ${leftOutWords(notPosted)} (“${
      rejection.decisionReason ?? 'no reason given'
    }”). Journal entries of a batch can belong together, so without ${
      left.entry.name
    } nothing of it posts. Tell the Human why it was ${did} and ask whether the others stand without it; only then ask for them in a new batch. Nothing was posted.`,
    {
      field: 'batchId',
      batchId: batch.id,
      reason: 'JOURNAL_ENTRY_TAKEN_BACK',
      overruledBy: overruledView(over, rejection),
      notPosted,
      ...(rejection.withdrawal ? { withdrawal: rejection.id } : {}),
    }
  );
}

/**
 * The same for one document of an approved batch, posted by itself or
 * discarded: `submit_batch` has looked at the whole batch already.
 */
export async function blockedBatch(
  fyo: Fyo,
  batch: BatchRecord
): Promise<AgentToolError | null> {
  const items = await getBatchItems(fyo, batch.id);
  return items.some((i) => i.schemaName === 'JournalEntry')
    ? nothingPosts(batch, await leftOutOf(fyo, batch, items))
    : null;
}

const GOODS = ['PurchaseReceipt', 'StockMovement', 'Shipment'];
const itemsOf = (i: BatchItem): string[] =>
  (
    (documentContentOf(i.snapshot)?.items as { item?: string }[] | undefined) ??
    []
  ).flatMap((r) => (r.item ? [r.item] : []));

/**
 * Goods don't say where they came from, so what needs those of a receipt that
 * was left out is refused only when its turn comes. Then: which of the goods
 * documents left out have the same items; '' when none.
 */
export function sameGoodsLeftOut(
  left: LeftOut,
  items: BatchItem[],
  stopped: DraftRef
): string {
  if (!GOODS.includes(stopped.schemaName)) return '';
  const at = items.find((i) => keyOf(i) === keyOf(stopped));
  const needs = new Set(at ? itemsOf(at) : []);
  const taken = left.taken
    .filter(({ item }) => GOODS.includes(item.schemaName))
    .filter(({ item }) => itemsOf(item).some((n) => needs.has(n)));
  const names = taken.map((x) => x.item.name);
  if (!names.length) return '';
  const said = [...names.slice(0, 3), ...(names.length > 3 ? ['…'] : [])];
  return ` ${said.join(', ')}, with the same goods, was left out, as ${
    taken.every((x) => x.rejection.withdrawal)
      ? 'its approval was withdrawn'
      : taken.some((x) => x.rejection.withdrawal)
      ? 'it was rejected or its approval withdrawn'
      : 'it was rejected'
  }.`;
}

/** Issue 268: the same after a withdrawal, one sentence for each case. */
function withdrawnNext(left: NotPostedView[]): string {
  const its = left.filter((x) => x.withdrawn && !x.undoes);
  if (!its.length) return '';
  const of = (all: NotPostedView[]) =>
    `${all
      .slice(0, 5)
      .map((x) => x.name)
      .join(', ')}${all.length > 5 ? ` and ${all.length - 5} more` : ''}`;
  const who = [...new Set(its.map((x) => x.withdrawn!.who))].join('; ');
  // A draft like one that was withdrawn isn't locked itself.
  const own = its.filter((x) => !x.as);
  const waits = own.filter(
    (x) => x.withdrawn!.then === 'wait' && x.withdrawn!.newRequest
  );
  const ask = own.filter(
    (x) => x.withdrawn!.then === 'wait' && !x.withdrawn!.newRequest
  );
  const change = own.filter((x) => x.withdrawn!.then === 'change');
  const alike = its.filter((x) => x.as);
  const by = `, for ${who} to decide.`;
  return [
    waits.length
      ? ` Don't change ${of(waits)} and don't ask again: ${[
          ...new Set(waits.map((x) => x.withdrawn!.newRequest)),
        ].join(', ')} waits for ${who} to decide.`
      : '',
    ask.length
      ? ` Don't change ${of(ask)}: ask for approval of it as it is${by}`
      : '',
    change.length
      ? ` ${of(change)} has to change first: correct it, then ask again${by}`
      : '',
    alike.length ? ` Ask for approval of ${of(alike)} by itself${by}` : '',
  ].join('');
}

/** What to do about them, after `leftOutWords`. */
export const leftOutNext = (left: NotPostedView[]): string =>
  `Tell the Human why.${
    left.some((x) => x.undoes)
      ? " Don't undo another way what a person wanted to keep: go on with such a draft only if the Human wants it, and a person has to approve it."
      : ''
  }${
    left.some((x) => x.why === 'overruled' && !x.undoes && !x.withdrawn)
      ? " Ask for approval of what was rejected again, or change that draft first; what waits for it can't post before it."
      : ''
  }${withdrawnNext(left)}`;

type Outdated = DraftRef & Partial<ReturnType<typeof whyFields>>;

/**
 * Issue 407: where an approved batch stops at a document that it no longer
 * covers for a known cause (`staleCause`): that one and the others that can be
 * told now, unless they were approved by themselves since, and the way on. The gate takes a
 * document's own approval in a batch too, so the others keep theirs. Words
 * only: nothing is posted, asked for or decided here. Not for a till
 * session's batch, or one that a person drafted: these are asked for again on
 * their own page.
 */
export async function outdatedStop(
  fyo: Fyo,
  batch: BatchRecord,
  stopped: DraftRef & { code: string; details: unknown }
): Promise<{ outdated: Outdated[]; words: string } | null> {
  const {
    staleCause,
    staleDates,
    staleExemption,
    staleCustomer,
    staleLeft,
    staleRest,
  } = (stopped.details ?? {}) as Partial<ReturnType<typeof whyFields>>;
  if (stopped.code !== 'APPROVAL_STALE' || !staleCause) return null;
  if (batch.till || batch.draftedBy) return null;
  const open = await unposted(fyo, await getBatchItems(fyo, batch.id));
  // `outdatedIn` doesn't look for every cause, so the one it stopped at is
  // put first, whatever its cause is.
  const outdated: Outdated[] = [
    {
      schemaName: stopped.schemaName,
      name: stopped.name,
      staleCause,
      ...(staleDates ? { staleDates } : {}),
      ...(staleExemption ? { staleExemption } : {}),
      ...(staleCustomer ? { staleCustomer } : {}),
      ...(staleLeft ? { staleLeft } : {}),
      ...(staleRest ? { staleRest } : {}),
    },
  ];
  // Not one with an approval of its own since. `coverOf` can also answer with
  // this batch, where only what an unedited draft posts has moved.
  for (const { schemaName, name, ...why } of await outdatedIn(fyo, batch, open))
    if (
      keyOf({ schemaName, name }) !== keyOf(stopped) &&
      (await coverOf(fyo, schemaName, name))?.kind !== 'approval'
    )
      outdated.push({ schemaName, name, ...whyFields(why) });
  const more = outdated.length - 5;
  const names = `${outdated
    .slice(0, 5)
    .map((d) => d.name)
    .join(', ')}${more > 0 ? ` and ${more} more (\`outdated\`)` : ''}`;
  return {
    outdated,
    words: ` No longer covered in this batch: ${names}. ${
      open.length > outdated.length
        ? 'Its other documents keep the approval unless they have changed too: submit_batch then stops there and says so. '
        : ''
    }Tell the Human why (\`staleCause\`), and ask for approval of ${
      outdated.length > 1 ? 'each of these' : 'this one'
    } by itself (request_approval), not of the whole batch. Once approved, call submit_batch again with a new idempotencyKey: it posts them in their place, and goes on with the others.`,
  };
}
