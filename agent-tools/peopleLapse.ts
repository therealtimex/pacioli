/**
 * Issue 414 U3.2b, the Lead's decision of 29 Dec with core-dev's answer: when
 * the owner's passkey that confirmed an approver's password stands behind
 * them no more (a revoke, or the passkeys start anew), every approval of the
 * account it confirmed that isn't posted yet lapses. By person, not by time:
 * an approval doesn't say which confirmation made it count, and at posting it
 * would count by whoever confirms them next. So whoever had a lost device and
 * knew the password can't have it posted by the owner's next honest
 * confirmation. The same for the accounts before a new passphrase that the
 * owner gives with passkeys on. Their own new password only waits.
 *
 * Written in the act's own transaction as `lapsed` approval events: every
 * version reads those as for good (lapseOf, freedByLapse). No table, no
 * stored value. "Not posted" is read from the document's own row as well.
 */
import type { Fyo } from 'fyo';
import { recordApprovalEvent } from './approvalEvents';
import { AGENT_APPROVAL } from './approvals';
import { getBatchItems } from './batches';
import { AgentToolError } from './errors';
import { LapsedApproval, openApprovalsByBrowser } from './openApprovals';
import { ConfirmedPerson, confirmations, personKey } from './peopleConfirmed';
import { APPROVER_CONFIRMATION_ENDED } from './signInEnd';
import { browserRows } from './signInUsers';

export type Confirmed = Awaited<ReturnType<typeof confirmations>>;
const entry = (c: Confirmed[number]) => `${personKey(c.person)}\n${c.passkey}`;

/** The people with a confirmation in `before` that isn't in `after`. */
export function lostIn(before: Confirmed, after: Confirmed): ConfirmedPerson[] {
  const still = new Set(after.map(entry));
  const out = new Map<string, ConfirmedPerson>();
  for (const c of before)
    if (!still.has(entry(c))) out.set(personKey(c.person), c.person);
  return [...out.values()];
}

/** The people that this passkey (credential id) confirmed. */
export const confirmedBy = (all: Confirmed, passkey: string) =>
  lostIn(
    all,
    all.filter((c) => c.passkey !== passkey)
  );

/**
 * Whether what was approved is done, by the document's own row (core-dev's
 * K1): a submit by `submitted`, a cancel by `cancelled`; anything else only
 * by the approval's own use. A batch is done once every item not used is
 * posted (K2): `consumedAt` comes after the posting commits.
 * A row that can't be read counts as not done: it lapses, the careful side.
 */
export async function isDone(fyo: Fyo, open: LapsedApproval): Promise<boolean> {
  try {
    // 339177b3's X: read here, so that no answer carries them.
    const action =
      open.kind === 'batch'
        ? 'submit'
        : String(
            (
              (await fyo.db.getAllRaw(AGENT_APPROVAL, {
                fields: ['name', 'action'],
                filters: { name: open.id },
              })) as Record<string, unknown>[]
            )[0]?.action ?? 'submit'
          );
    const field =
      action === 'cancel'
        ? 'cancelled'
        : action === 'submit'
        ? 'submitted'
        : null;
    if (!field) return false;
    const docs =
      open.kind === 'batch'
        ? (await getBatchItems(fyo, open.id)).filter((i) => !i.consumedAt)
        : [{ schemaName: open.schemaName, name: open.name }];
    return await allDone(fyo, docs, field);
  } catch {
    return false;
  }
}

async function allDone(
  fyo: Fyo,
  docs: { schemaName: string; name: string }[],
  field: string
): Promise<boolean> {
  for (const d of docs)
    try {
      const [row] = (await fyo.db.getAllRaw(d.schemaName, {
        fields: ['name', field],
        filters: { name: d.name },
      })) as Record<string, unknown>[];
      if (!row || Number(row[field]) !== 1) return false;
    } catch {
      return false;
    }
  return true;
}

/**
 * Every approval of these accounts that isn't posted and hasn't lapsed: by
 * the browsers each account signed in with, signed out since or not.
 */
export async function openOf(
  fyo: Fyo,
  people: Pick<ConfirmedPerson, 'user' | 'signIn' | 'fullName'>[],
  read?: Map<string, LapsedApproval[]>
): Promise<(LapsedApproval & { by: string })[]> {
  if (!people.length) return [];
  const byBrowser = read ?? (await openApprovalsByBrowser(fyo));
  const browsers = await browserRows(fyo);
  const out = new Map<string, LapsedApproval & { by: string }>();
  // Every account of that sign-in (339177b3's K): also one before a
  // passphrase given with passkeys off, and one after, the careful side.
  for (const p of people)
    for (const b of browsers)
      if (b.signIn === p.signIn)
        for (const open of byBrowser.get(String(b.name)) ?? [])
          if (!out.has(open.id) && !(await isDone(fyo, open)))
            out.set(open.id, { ...open, by: p.fullName });
  return [...out.values()].sort((x, y) => x.id.localeCompare(y.id));
}

/** Each of them lapses, written down in the transaction of the act. */
export async function lapseAll(
  fyo: Fyo,
  open: (LapsedApproval & { by: string })[],
  why: (by: string) => string,
  agentId: string
): Promise<string[]> {
  for (const o of open)
    await recordApprovalEvent(fyo, {
      approval: o.id,
      kind: 'lapsed',
      schemaName: o.schemaName,
      name: o.name,
      code: APPROVER_CONFIRMATION_ENDED,
      message: why(o.by),
      agentId,
      callKey: null,
    });
  return open.map((o) => o.id);
}

/** What a revoke of this passkey would lapse now: the device signs for it. */
export async function lapsesOfRevoke(
  fyo: Fyo,
  passkey: string
): Promise<string[]> {
  return (await openOf(fyo, confirmedBy(await confirmedNow(fyo), passkey))).map(
    (o) => o.id
  );
}

/** Who was confirmed, by the signed rows (the Lead's one rule). */
/** What a chain of this file's own would lapse: it confirms nobody yet. */
export async function lapsesOfNewChain(fyo: Fyo): Promise<string[]> {
  return (await openOf(fyo, lostIn(await confirmedNow(fyo), []))).map(
    (o) => o.id
  );
}

export const confirmedNow = (fyo: Fyo) => confirmations(fyo, true);

const docOf = (o: LapsedApproval) => `${o.schemaName} ${o.name}`;

/**
 * What the owner was shown and the device signed (`named`) against what would
 * lapse now: another approval in between is refused, LAPSES_CHANGED, so every
 * button names what it lapses (the Lead). Nothing named: nothing to hold to.
 */
export function sameAsNamed(
  open: LapsedApproval[],
  named: unknown,
  /** Where to start again: the waiting change's list can't change. */
  again: string
): void {
  if (!Array.isArray(named)) return;
  const ids = open.map((o) => o.id);
  const said = named.map(String);
  // 339177b3's S2 (U3.2b): only what would lapse unnamed is refused. Named
  // and lapsing no more (posted meanwhile, by another approval too) harms
  // nobody.
  const added = open.filter((o) => !said.includes(o.id)).map(docOf);
  if (!added.length) return;
  throw new AgentToolError(
    'CONFLICT',
    `Meanwhile ${added.join(
      ', '
    )} was approved, and would lapse with it too. Nothing was changed: ${again}`,
    { reason: 'LAPSES_CHANGED', lapses: ids, documents: open.map(docOf) }
  );
}

/**
 * In the transaction of a link of the passkeys (passkeys.ts `link`), after it
 * is written: whoever lost a confirmation by it has every unposted approval of
 * that account lapse. A revoke's device signed for the list: if another
 * approval came in between, it is refused and the owner looks again.
 */
export async function lapseLost(
  fyo: Fyo,
  before: Confirmed,
  statement: object,
  act: string
): Promise<string[]> {
  const open = await openOf(fyo, lostIn(before, await confirmedNow(fyo)));
  sameAsNamed(
    open,
    (statement as { lapses?: unknown }).lapses,
    'start the revoke again on the device page, and look at what it names. If it keeps happening, remove the approver on Users first: that works at once, and then the revoke goes through.'
  );
  void act;
  // core-dev's S4: no ids in the words the owner reads (older versions too).
  return lapseAll(
    fyo,
    open,
    (by) =>
      `approved by ${by}, whose password the owner's passkey stood behind no more before it posted`,
    'human:owner'
  );
}
