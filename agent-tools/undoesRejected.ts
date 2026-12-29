/**
 * Issue 389: a person rejected the cancel of a posted document, and a draft
 * undoes that document another way: a credit or debit note, a return, an
 * entry. Then only a person approves the draft, whenever a Delegate did, for
 * as long as the last decision by a person on that cancel is the no; a yes
 * that could no longer be used itself ends nothing (`usable`). Only tighter:
 * nothing is refused to a person, and nothing is stored.
 *
 * What a draft undoes is read from what it names, never from its words:
 * - `returnAgainst`: a credit or debit note, a return of goods;
 * - a journal entry's `links`;
 * - an entry that settles the document by one of its lines, unless every line
 *   on the other side is on a bank or cash account: money that moved pays it,
 *   anything else writes it off, and one small cash line changes nothing;
 * - a payment of it with a `writeoff`, or whose money isn't on such an account.
 *
 * Bank or Cash is a type that an account can be given without an approval, so
 * it counts only for an account made before the no and not changed since.
 *
 * Not held, and said so in APPROVALS.md: a refund without a write-off, a
 * return of the goods of an invoice, an entry that names nothing.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { lapseNow, waitsForOwner } from './signInEnd';
import type { ApprovalRecord } from './approvals';
import {
  AGENT_APPROVAL,
  documentContentOf,
  getApproval,
  postingContent,
} from './approvals';
import { parseUnits } from './decimal';
import { AgentToolError } from './errors';
import type { Decision } from './lastDecision';
import {
  byPerson,
  isAfter,
  isSigned,
  overruledBy,
  rejectedOf,
  timeOf,
  withdrawnDecision,
} from './lastDecision';
import { withdrawalsIn } from './withdrawals';
import { judgedApproval } from './ruleCounted';
import { refusalUnder, rulesInForce } from './ruleJudgement';

type Named = { schemaName: string; name: string };
type Row = Record<string, unknown>;
interface Undoes extends Named {
  /** Only paid, if all of these are bank or cash accounts. */
  paidBy?: string[];
  /** `paidBy` has the party's account too: exactly one of them is money. */
  payment?: true;
}

const CHUNK = 500;
const keyOf = (d: Named) => `${d.schemaName}\u0000${d.name}`;
const rowsOf = (v: unknown) => (Array.isArray(v) ? (v as Row[]) : []);
const units = (v: unknown) => parseUnits(v) ?? 0n;

/** The documents that a draft's content, as signed, takes back or settles. */
export function undoesOf(snapshot: Record<string, unknown> | null): Undoes[] {
  const c = (documentContentOf(snapshot ?? {}) ?? {}) as Row;
  const out: Undoes[] = [];
  const add = (
    schemaName: unknown,
    name: unknown,
    paid: Pick<Undoes, 'paidBy' | 'payment'> = {}
  ) => {
    if (schemaName && name)
      out.push({ schemaName: String(schemaName), name: String(name), ...paid });
  };
  add(c.schemaName, c.returnAgainst);
  if (c.schemaName === 'JournalEntry') {
    for (const l of rowsOf(c.links)) add(l.linkedType, l.linkedName);
    const lines = rowsOf(c.accounts);
    const side = (l: Row) => units(l.debit) - units(l.credit) > 0n;
    for (const l of lines)
      if (l.referenceName)
        add(l.referenceType, l.referenceName, {
          paidBy: lines
            .filter((x) => side(x) !== side(l))
            .map((x) => String(x.account)),
        });
  }
  if (c.schemaName === 'Payment') {
    // Not by `paymentType`: an older receipt from a supplier can say Pay.
    const paid = {
      paidBy: [String(c.account), String(c.paymentAccount)],
      payment: true as const,
    };
    for (const l of rowsOf(c.for))
      add(l.referenceType, l.referenceName, units(c.writeoff) ? {} : paid);
  }
  return out;
}

/** Words for it: a link, a line or a write-off each can be one of these. */
export const undoesWords = (name: string): string =>
  `takes ${name} back, adjusts it or settles it other than with money in an account from before the rejection`;

/** The names among `names` that `read` finds, in parts. */
async function inParts<T>(
  names: string[],
  read: (part: string[]) => Promise<T[]>
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < names.length; i += CHUNK)
    out.push(...(await read(names.slice(i, i + CHUNK))));
  return out;
}

/** A person's yes to the cancel, which only its signature can show. */
const approvedByPerson = (a: ApprovalRecord): boolean =>
  a.status === 'approved' && a.approverKind === 'human' && isSigned(a);

/**
 * Whether that yes could still cancel the document, as the gate would judge
 * it: not lapsed, its sign-in not revoked since, not waiting for the owner to
 * confirm whoever gave it (issue 414: it cancels nothing until then), and the
 * rules in force (a passkey they ask for too) met. Rules that can't be read
 * are not met.
 */
async function usable(fyo: Fyo, a: ApprovalRecord): Promise<boolean> {
  if (await lapseNow(fyo, a)) return false;
  if (await waitsForOwner(fyo, a)) return false;
  try {
    const rules = await rulesInForce(fyo);
    return !rules || !(await refusalUnder(fyo, rules, [judgedApproval(a)], a));
  } catch (error) {
    if (error instanceof AgentToolError) return false;
    throw error;
  }
}

/**
 * For each document, by `keyOf`: the rejections of its cancel by a person that
 * no later approval of it by a person ended, the newest first.
 */
async function standing(
  fyo: Fyo,
  documents: Named[]
): Promise<Map<string, Decision[]>> {
  const asked = new Set(documents.map(keyOf));
  const names = [...new Set(documents.map((d) => d.name))];
  const requests = new Map<string, ApprovalRecord[]>();
  const found = await inParts(
    names,
    (part) =>
      fyo.db.getAllRaw(AGENT_APPROVAL, {
        fields: ['name', 'referenceType', 'referenceName', 'status'],
        filters: { action: 'cancel', referenceName: ['in', part] },
      }) as Promise<Record<string, string>[]>
  );
  const of = (r: Record<string, string>) =>
    keyOf({ schemaName: r.referenceType, name: r.referenceName });
  const rejected = new Set(
    found.filter((r) => r.status === 'rejected').map(of)
  );
  const withdrawn = new Map<string, Decision[]>();
  for (const w of await withdrawalsIn(fyo))
    for (const d of w.action === 'cancel' ? w.documents : [])
      if (asked.has(keyOf(d)))
        withdrawn.set(keyOf(d), [
          ...(withdrawn.get(keyOf(d)) ?? []),
          withdrawnDecision(w),
        ]);
  for (const r of found) {
    const key = of(r);
    if (!asked.has(key) || !(rejected.has(key) || withdrawn.has(key))) continue;
    if (r.status !== 'rejected' && r.status !== 'approved') continue;
    const a = await getApproval(fyo, r.name);
    if (a) requests.set(key, [...(requests.get(key) ?? []), a]);
  }
  const out = new Map<string, Decision[]>();
  for (const [key, all] of requests) {
    const yes: ApprovalRecord[] = [];
    for (const a of all)
      if (approvedByPerson(a) && (await usable(fyo, a))) yes.push(a);
    const no: Decision[] = rejectedOf(all, 'cancel').filter(
      (r) => byPerson(r) && !yes.some((a) => isAfter(a, r))
    );
    // Issue 268: a yes to it that was withdrawn is a no too, until one that
    // may follow it.
    for (const r of withdrawn.get(key) ?? [])
      if (!yes.some((a) => !overruledBy(a, [r]))) no.unshift(r);
    if (no.length) out.set(key, no);
  }
  return out;
}

/** The bank and cash accounts among `names`, each with the time it is so from. */
async function moneyAccounts(
  fyo: Fyo,
  names: string[]
): Promise<Map<string, number>> {
  const from = new Map<string, number>();
  if (!names.length) return from;
  const time = (at: unknown) => new Date(at as string).getTime();
  for (const a of await inParts(
    names,
    (part) =>
      fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountType', 'created'],
        filters: { name: ['in', part] },
      }) as Promise<Record<string, string>[]>
  ))
    if (a.accountType === 'Bank' || a.accountType === 'Cash')
      from.set(a.name, time(a.created ?? NaN));
  // NaN stays: when it can't be told, it doesn't count.
  for (const r of await inParts(
    [...from.keys()],
    (part) =>
      fyo.db.getAllRaw('AuditRecord', {
        fields: ['targetName', 'created'],
        filters: {
          kind: 'AccountChanged',
          targetType: 'Account',
          targetName: ['in', part],
        },
      }) as Promise<Record<string, string>[]>
  ))
    from.set(
      r.targetName,
      Math.max(from.get(r.targetName)!, time(r.created ?? NaN))
    );
  return from;
}

/**
 * For each of `drafts`, by type and name: the rejected cancels of what it
 * undoes, each with that document (`undoes`), as decisions on the draft.
 */
export async function rejectedUndone(
  fyo: Fyo,
  drafts: (Pick<Decision, 'action' | 'snapshot'> & Named)[]
): Promise<Map<string, Decision[]>> {
  const out = new Map<string, Decision[]>();
  const named = drafts
    .filter((d) => d.action !== 'cancel')
    .map((d) => ({ d, undoes: undoesOf(d.snapshot) }))
    .filter((x) => x.undoes.length);
  if (!named.length) return out;
  const no = await standing(
    fyo,
    named.flatMap((x) => x.undoes)
  );
  if (!no.size) return out;
  const held = named.flatMap(({ d, undoes }) =>
    undoes.filter((u) => no.has(keyOf(u))).map((u) => ({ d, u }))
  );
  const money = await moneyAccounts(fyo, [
    ...new Set(held.flatMap((x) => x.u.paidBy ?? [])),
  ]);
  for (const { d, u } of held) {
    const rejected = no.get(keyOf(u))!;
    const first = Math.min(...rejected.map(timeOf));
    // Whether money that was there before the no pays it.
    const by = u.payment
      ? u.paidBy!.filter((a) => money.has(a))
      : u.paidBy ?? [];
    // Money from one bank account to another settles nothing of a party's.
    const pays = u.payment ? by.length === 1 : by.length > 0;
    if (pays && by.every((a) => money.get(a)! < first)) continue;
    const undoes = { schemaName: u.schemaName, name: u.name };
    const all = out.get(keyOf(d)) ?? [];
    for (const r of rejected)
      if (!all.some((x) => x.id === r.id))
        // Issue 268: a withdrawn yes to the cancel holds this as a no does.
        all.push({ ...r, action: d.action, undoes, withdrawal: undefined });
    out.set(keyOf(d), all);
  }
  return out;
}

/** What a draft tool tells of it, at once: `undoes`, or nothing. */
export async function undoesNote(
  fyo: Fyo,
  doc: Doc
): Promise<{ undoes?: UndoesNote[] }> {
  const { schemaName } = doc;
  const name = String(doc.name);
  const draft = {
    schemaName,
    name,
    action: 'submit' as const,
    snapshot: postingContent(doc),
  };
  const found = (await rejectedUndone(fyo, [draft])).get(keyOf(draft)) ?? [];
  // The newest rejection of each document.
  const of = new Map<string, Decision>();
  for (const r of found)
    if (!of.has(keyOf(r.undoes!))) of.set(keyOf(r.undoes!), r);
  if (!of.size) return {};
  return {
    undoes: [...of.values()].map((r) => ({
      ...r.undoes!,
      rejected: r.id,
      at: r.decidedAt,
      by: r.approverId,
      reason: r.decisionReason,
      words: `A person rejected cancelling ${r.undoes!.name} in ${r.id} (“${
        r.decisionReason ?? 'no reason given'
      }”). This draft ${undoesWords(
        r.undoes!.name
      )}. Tell the Human, and go on only if they want it: then a person has to approve it.`,
    })),
  };
}

export interface UndoesNote extends Named {
  /** The rejected request for its cancel. */
  rejected: string;
  at: string | null;
  by: string | null;
  reason: string | null;
  words: string;
}
