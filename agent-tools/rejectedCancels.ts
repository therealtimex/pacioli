/**
 * Issue 328: a cancel that was rejected may be asked for again. Only a cancel:
 * a rejected draft can be changed or made again, a posted document can't, so
 * a rejection "for now" would leave it without a way out.
 *
 * - The rejected request stays rejected. Asking again makes a new one, which
 *   names the newest rejection and says what is different now.
 * - After the second rejection the agent waits, so that nobody is asked until
 *   they give in. Counted per document, whoever asked and for whatever content.
 * - The last decision counts (lastDecision.ts). An approval older than a
 *   rejection cancels nothing, and a Delegate can't overturn a person. Both are
 *   held at deciding and at the posting gate, by what is signed (`decidedAt`,
 *   `approverKind`).
 *
 * Nothing is stored for it: it is all read from the approvals.
 */
import type { Fyo } from 'fyo';
import { companyTimeZone, wallClockIn } from 'models/companyTimeZone';
import type { ApprovalRecord, ApproverKind } from './approvals';
import { leaveCancelWaiting } from './cancelWords';
import { AgentToolError } from './errors';
import {
  CHECK_CLOCK,
  COUNTS_AS_LATER,
  askedLater,
  assertWithdrawnApprovable,
  byPerson,
  isAhead,
  overruledBy,
  rejectedOf,
  timeOf,
  withdrawnOf,
} from './lastDecision';
import type { Overruled } from './lastDecision';
import type { RejectedBeforeView } from './viewTypes';

const DAY = 24 * 60 * 60 * 1000;
/** How long after the last rejection a cancel rejected `count` times waits. */
const waitAfter = (count: number) =>
  count < 2 ? 0 : count === 2 ? DAY : 3 * DAY;
/** The page and the agent get this many, with the count of all. */
const LISTED = 5;

/** The rejected ones among a document's cancel requests, the newest first. */
export const rejectedCancels = (records: ApprovalRecord[]): ApprovalRecord[] =>
  rejectedOf(records, 'cancel');

/** Not before this time; null when it may be asked for now. */
function askAgainFrom(rejected: ApprovalRecord[]): string | null {
  const times = rejected.map(timeOf).filter((t) => !Number.isNaN(t));
  if (!times.length) return null;
  // A rejection in the future (the clock went back) is waited for too: an
  // approval before it would cancel nothing.
  const from = Math.max(...times) + waitAfter(rejected.length);
  return Date.now() < from ? new Date(from).toISOString() : null;
}

const MONTHS =
  'January February March April May June July August September October November December'.split(
    ' '
  );
/** `25 December 2026` or, with the time, `25 December 2026, 10:00 (UTC)`. */
export async function dateWords(fyo: Fyo, iso: string | null, time = false) {
  if (!iso) return null;
  const { timeZone } = await companyTimeZone(fyo);
  // Never a time that is still too early: the next whole minute.
  const minute = 60 * 1000;
  const at = time ? Math.ceil(Date.parse(iso) / minute) * minute : iso;
  const [day, clock] = wallClockIn(new Date(at), timeZone).split('T');
  const [y, m, d] = day.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}${
    time ? `, ${clock.slice(0, 5)} (${timeZone})` : ''
  }`;
}

const OTHER_WAY =
  "Don't undo it another way: no credit note, return or entry in its place.";

type OfDocument = { schemaName: string; name: string };

/**
 * The refusal, with how to go on. `next: "wait"` once the rejection is named
 * or at the gate, and only while there is something to wait for.
 */
async function rejectedError(
  fyo: Fyo,
  of: OfDocument,
  rejected: ApprovalRecord[],
  given: {
    named?: boolean;
    atGate?: boolean;
    /** The gate: why an approval that there is doesn't count. */
    because?: string;
    details?: Record<string, unknown>;
  } = {}
): Promise<AgentToolError> {
  const [newest] = rejected;
  const count = rejected.length;
  const from = askAgainFrom(rejected);
  const next =
    from && (given.named || given.atGate) ? 'wait' : 'name_rejection';
  const on = await dateWords(fyo, newest.decidedAt);
  const was = `was rejected in ${newest.id} by ${
    newest.approverId ?? 'the approver'
  }${on ? ` on ${on}` : ''}: “${
    newest.decisionReason ?? 'no reason given'
  }”. Rejected ${count === 1 ? '1 time' : `${count} times`}.`;
  const again = `request_approval with rejected: "${newest.id}" and a reason that says what is different now`;
  const how = from
    ? `It can't be asked for again before ${(await dateWords(
        fyo,
        from,
        true
      ))!}. Tell the owner now. After that, ask again only if the reason for the rejection is gone: ${again}.`
    : `Ask again only if the reason for the rejection is gone: tell the owner first, then ${again}.`;
  const { schemaName, name } = of;
  return new AgentToolError(
    'APPROVAL_REJECTED',
    `${
      given.atGate ? 'The' : 'name: the'
    } cancel of ${schemaName} ${name} ${was}${
      given.because ? ` ${given.because}` : ''
    } ${how} ${OTHER_WAY} ${
      given.atGate ? 'Nothing was posted.' : 'Nothing was requested.'
    }`,
    {
      field: 'name',
      approvalId: newest.id,
      contentHash: newest.contentHash,
      ...given.details,
      rejected: newest.id,
      count,
      askAgainFrom: from,
      next,
    }
  );
}

/**
 * Friction, not a proof: another wording of the same reason passes. Case,
 * spaces and punctuation aside (finding AP, v0.4.59: a full stop added
 * passed).
 */
const plain = (reason: string) =>
  reason
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');

/** `rejected` on what isn't a cancel, in the words a rejected draft has. */
export function assertRejectedNotNamed(rejected: string | null): void {
  if (rejected === null) return;
  throw new AgentToolError(
    'VALIDATION_ERROR',
    'rejected: only a cancel can be asked for again after a rejection. For a draft: tell the Human why it was rejected, and change it before asking again; only if the Human says nothing in it is wrong, discard it and make it again. Nothing was requested.',
    { field: 'rejected' }
  );
}

/** Asking again: the newest rejection is named, and the reason is a new one. */
export async function assertRejectionNamed(
  fyo: Fyo,
  asked: OfDocument & { rejected: string | null; reason: string },
  records: ApprovalRecord[]
): Promise<void> {
  const rejected = rejectedCancels(records);
  if (!rejected.length) {
    if (asked.rejected === null) return;
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `rejected: no cancel of ${asked.schemaName} ${asked.name} was rejected. Leave it out. Nothing was requested.`,
      { field: 'rejected' }
    );
  }
  if (asked.rejected !== rejected[0].id)
    throw await rejectedError(fyo, asked, rejected);
  const same = rejected.find(
    (a) => plain(a.requestReason ?? '') === plain(asked.reason)
  );
  if (same)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `reason: the same as in ${same.id}, which was rejected. Say what is different now. Nothing was requested.`,
      { field: 'reason', approvalId: same.id }
    );
  // Finding AP (v0.4.59): nor the rejection's own words given back.
  const theirs = rejected.find(
    (a) => !!a.decisionReason && plain(a.decisionReason) === plain(asked.reason)
  );
  if (theirs)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `reason: the words of the rejection of ${theirs.id}. Say what is different now, in your own words: Pacioli doesn't judge the reason, the owner reads it. Nothing was requested.`,
      { field: 'reason', approvalId: theirs.id }
    );
}

/** Asking again: not before the wait is over. */
export async function assertWaited(
  fyo: Fyo,
  of: OfDocument,
  records: ApprovalRecord[]
): Promise<void> {
  const rejected = rejectedCancels(records);
  if (rejected.length && askAgainFrom(rejected))
    throw await rejectedError(fyo, of, rejected, { named: true });
}

/** The posting gate: why `approved`, which verifies, cancels nothing. */
export async function cancelOverruled(
  fyo: Fyo,
  approved: ApprovalRecord,
  records: ApprovalRecord[],
  details: Record<string, unknown>
): Promise<AgentToolError | null> {
  const over = overruledBy(approved, records);
  if (!over) return null;
  return rejectedError(fyo, approved, rejectedCancels(records), {
    atGate: true,
    because:
      over.why === 'REJECTED_LATER'
        ? `It was approved in ${approved.id}, but the rejection in ${over.by} counts.`
        : `It was approved in ${approved.id} by a Delegate, but a person rejected it in ${over.by}: only a person can approve it now.`,
    details: {
      ...details,
      approved: approved.id,
      ...(over.why === 'NEEDS_PERSON' ? { needsPerson: true } : {}),
    },
  });
}

/** The posting gate: the newest request for the cancel was rejected. */
export const cancelRejected = (
  fyo: Fyo,
  of: OfDocument,
  records: ApprovalRecord[],
  details: Record<string, unknown>
): Promise<AgentToolError> => {
  const rejected = rejectedCancels(records);
  return rejectedError(fyo, of, rejected, {
    atGate: true,
    details: {
      ...details,
      approverId: rejected[0].approverId,
      decisionReason: rejected[0].decisionReason,
    },
  });
};

/**
 * Approving a cancel: refused early for what the gate would refuse later.
 * Rejecting works for everybody who may decide.
 */
export async function assertCancelApprovable(
  fyo: Fyo,
  request: ApprovalRecord,
  who: { approverKind: ApproverKind; approverCredential: string },
  records: ApprovalRecord[]
): Promise<void> {
  const now = {
    ...request,
    ...who,
    decidedAt: new Date().toISOString(),
  };
  const withdrawn = await withdrawnOf(fyo, request);
  const over = overruledBy(now, [...records, ...withdrawn]);
  if (!over) return;
  const w = withdrawn.find((r) => r.id === over.by);
  if (w) return assertWithdrawnApprovable(request.id, request, over, w);
  const what = `${request.schemaName} ${request.name}`;
  if (over.why === 'NEEDS_PERSON')
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Approval ${request.id}: a person rejected the cancel of ${what} before (${over.by}), so only a person can approve it now. Nothing was approved; a Delegate may reject it.`,
      {
        field: 'approverKind',
        reason: 'CANCEL_NEEDS_PERSON',
        rejected: over.by,
      }
    );
  const no = rejectedCancels(records).find((r) => r.id === over.by)!;
  const at = no.decidedAt && (await dateWords(fyo, no.decidedAt, true));
  const ahead = isAhead(no, now);
  const checkClock = `ask ${CHECK_CLOCK}, and never change them yourself`;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `Approval ${
      request.id
    } can't be approved yet: the cancel of ${what} was rejected in ${
      over.by
    }, ${
      ahead
        ? `recorded with the time ${at!}, which is later than this computer's time now. An approval would count as the older decision and cancel nothing. ${leaveCancelWaiting(
            `${checkClock}. If they are right, wait until that time`
          )}`
        : at
        ? `recorded with the time ${at}. ${COUNTS_AS_LATER} Nothing was approved.`
        : `which does not say when, so Pacioli can’t tell which decision is the later one. ${leaveCancelWaiting(
            checkClock
          )}`
    }`,
    {
      field: 'id',
      reason: 'REJECTED_LATER',
      rejected: over.by,
      ...(ahead ? { laterThanNow: true } : {}),
    }
  );
}

/**
 * What the approver and the agent are told of it, read live and not signed.
 * `records`: the document's requests, or more.
 */
export function rejectedBefore(
  a: ApprovalRecord,
  records: ApprovalRecord[],
  /** The document can still be cancelled. */
  posted: boolean
): {
  rejectedBefore?: RejectedBeforeView;
  needsPerson?: true;
  overruled?: Overruled;
} {
  if (a.action !== 'cancel' || a.status === 'superseded') return {};
  const all = rejectedCancels(
    records.filter((r) => r.schemaName === a.schemaName && r.name === a.name)
  );
  // Between two rejections the time tells; an approval may be older than its
  // time says (`askedLater`).
  const isLater = (r: ApprovalRecord) =>
    timeOf(r) > timeOf(a) || (a.status === 'approved' && askedLater(r, a));
  const before = all.filter(
    (r) => r.id !== a.id && (a.status === 'pending' || !isLater(r))
  );
  const overruled =
    posted && a.status === 'approved' && !a.consumedAt
      ? overruledBy(a, all)
      : null;
  return {
    ...(before.length
      ? {
          rejectedBefore: {
            count: before.length,
            askAgainFrom:
              posted && a.status === 'rejected' ? askAgainFrom(all) : null,
            last: before.slice(0, LISTED).map((r) => ({
              id: r.id,
              at: r.decidedAt,
              by: r.approverId,
              byKind: r.approverKind,
              reason: r.decisionReason,
              asked: r.requestReason,
            })),
          },
        }
      : {}),
    ...(a.status === 'pending' && before.some(byPerson)
      ? { needsPerson: true as const }
      : {}),
    ...(overruled ? { overruled } : {}),
  };
}
