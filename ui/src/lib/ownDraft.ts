/**
 * #11: drafts a person makes in the approval UI, and approving them oneself.
 * What the pages say about it, with no Vue, no DOM and no session (tested in
 * ui/tests/testApprovalUi.spec.ts).
 *
 * The approval core decides everything (agent-tools/selfApproval.ts): who
 * drafted it (`draftedBy`, stored and signed), whether a decision is a
 * self-approval, and the refusals. The page only says ahead of time what
 * the core will do, and puts the core's refusals into words.
 */
import type { ApiError, BatchStop } from './api';
import { ADDRESS_GATE } from './apiError';
import { documentTypeName } from './docTypes';
import { tillSectionOf } from './till';
import { credentialRefusalKey, nameMismatchParams } from './credentials';
import { rulesRefusal } from './rulesRefused';
import { session, tn } from './session';
import {
  closesStaleWayOutKeys,
  isHouseholdYearStart,
  sinceSentence,
} from './view';
import {
  andText,
  closeEntryWords,
  vnCloseFacts,
  vnCloseText,
  vnCloseWords,
} from './vnClose';
import type { CloseApproval, OtherEntry } from './vnClose';
import { vatSideRefusalWords } from './vatSide';
import { couponShortRefusal } from './couponUses';
import { settledRefusalWords } from './settledSince';
import { cancelNotApprovable } from './rejectedBefore';
import { amt, day } from './format';
import { approvalStaleWords } from './incomeDistribution';
import type { Approval } from './view';

/** The page's translator (lib/session's t), passed in: no session here. */
type Translate = (
  key: string,
  params?: Record<string, string | number>
) => string;

/**
 * The core's rule for "the same person": trimmed, spaces collapsed, NFC,
 * any letter case ("Lan  Nguyen" = "lan nguyen"). The page uses it only to
 * warn before deciding; the core applies it again and decides.
 */
export function principalKey(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function samePrincipal(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  return !!a && !!b && principalKey(a) === principalKey(b);
}

/** The refusals the confirm steps explain, by the core's code. */
export const REFUSALS: Record<string, string> = {
  SELF_APPROVAL_REFUSED: 'own.refused.selfApproval',
  SECOND_APPROVER_REQUIRED: 'own.refused.secondApprover',
  FORBIDDEN: 'own.refused.agentsRequest',
  APPROVAL_PENDING: 'own.refused.pending',
  APPROVAL_REJECTED: 'own.refused.rejected',
  APPROVAL_STALE: 'own.refused.stale',
  APPROVAL_INVALID: 'own.refused.invalid',
  // #35: dated on or before the lock date; the words use details.lockDate
  // and details.date ("The books are closed until …; this is dated …").
  PERIOD_LOCKED: 'own.refused.periodLocked',
};

/** The i18n key that explains a refusal, or null for any other error. */
export function refusalKey(code: string): string | null {
  return REFUSALS[code] ?? null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A refusal by its code and details, in words, or null when the code is
 * not one the pages explain (ui r141, Product/UX on r140: the words alone,
 * as handleError's, without "(CODE)" after them). PERIOD_LOCKED names the
 * lock date and the document's date (written the language's way by t);
 * without them it says so plainly.
 */
export function refusalWords(
  code: string,
  details: unknown,
  t: Translate
): string | null {
  // Issue 359: first, as its reasons are the narrower ones.
  const rules = rulesRefusal({ code, details }, t('rules.owner'));
  if (rules) return t(rules.key, rules.params);
  if (
    (details as { coreCode?: unknown } | null)?.coreCode ===
    'INVOICENOW_PREPARED'
  )
    return t('own.refused.invoiceNowPrepared');
  // task gstn (issue 120): an SRCA-S sale whose customer has no GST number.
  if (
    (details as { coreCode?: unknown } | null)?.coreCode ===
    'SG_SRCA_S_NO_CUSTOMER_GST'
  )
    return t('own.refused.srcaSNoCustomerGst');
  // #95: a viewer's, a named approver's or the owner key's refusals (their
  // codes are core-dev's issue/95-viewers, not yet in the server's list).
  const person = credentialRefusalKey(code);
  if (person) return t(person, nameMismatchParams(details, session.name));
  const key = refusalKey(code);
  if (!key) return null;
  if (code === 'PERIOD_LOCKED') {
    const d = (details ?? {}) as Record<string, unknown>;
    const lockDate = typeof d.lockDate === 'string' ? d.lockDate : '';
    const date = typeof d.date === 'string' ? d.date : '';
    return ISO_DATE.test(lockDate) && ISO_DATE.test(date)
      ? t(key, { lockDate, date })
      : t('own.refused.periodLockedPlain');
  }
  return t(key);
}

/**
 * A refusal in words; any other error (no words of ours) as `fallback`,
 * with its code to look up ("… refused: CODE: message").
 */
/**
 * ui r166 (Product/UX r125 S2): a decision refused because the year-end
 * close is out of date (APPROVAL_STALE with details.closingStale), not
 * "the draft changed after it was approved". In English, the server's own
 * sentence (W3, written for the page and the agent); in another language,
 * the page's title and way out around the server's English clause.
 */
export function closingStaleWords(err: ApiError, t: Translate): string | null {
  if (err.code !== 'APPROVAL_STALE') return null;
  type Stale = {
    since?: unknown;
    facts?: unknown;
    otherEntry?: OtherEntry;
    closeApprovals?: CloseApproval[];
  };
  const d = (err.details ?? {}) as {
    closingStale?: Stale;
    notCurrent?: { closingStale?: Stale }[];
    /** How many documents the batch holds (absent from an older server). */
    documents?: unknown;
  };
  const isStale = (c: Stale | undefined): c is Stale & { since: string } =>
    typeof c?.since === 'string';
  // ui r168 (core2 r167): a Vietnamese close's reason from its facts.
  const reason = (c: Stale & { since: string }) => {
    const named = c.otherEntry?.name;
    const w = vnCloseWords(vnCloseFacts(c), { named });
    if (w) return vnCloseText(w);
    // After "… is out of date:" the clause goes on as it comes.
    return named
      ? `${c.since}${/[.!?]$/.test(c.since) ? '' : '.'}`
      : sinceSentence(c.since);
  };
  const single = d.closingStale;
  // core r125c: a batch's refusal lists its items; a close's has the clause.
  const items = Array.isArray(d.notCurrent) ? d.notCurrent : [];
  const closes = items.map((n) => n?.closingStale).filter(isStale);
  if (!isStale(single) && !closes.length) return null;
  if (session.lang === 'en' && err.message) return err.message;
  // Task lp1: a household's old year start: the approval page's own words.
  if (isStale(single) && isHouseholdYearStart(single) && !single.otherEntry)
    return `${t('signedPosting.householdYearStartTitle')} ${t(
      'signedPosting.householdYearStartWayOut'
    )}`;
  if (isStale(single)) {
    // ui r170 (core2 r170; words-r170): a Vietnamese close is one unit: the
    // other entry out of date (W1), and every pending approval of the close
    // in the way out (W2, the server's passive at a refused decision).
    const unit = single.closeApprovals ?? [];
    const self = unit.find(
      (c) => c.id === (err.details as { approvalId?: unknown })?.approvalId
    );
    const other = single.otherEntry;
    const ids = unit.map((c) => c.id);
    return [
      t('signedPosting.closingTitle'),
      ...(other
        ? [
            ...(self ? [t('closeUnit.notAlone', { name: self.name })] : []),
            t('closeUnit.otherEntry', {
              name: other.name,
              entry: closeEntryWords(other.entry),
            }),
          ]
        : []),
      reason(single),
      ids.length > 1
        ? tn('closeUnit.refused', ids.length, {
            ids: andText(ids, session.lang),
          })
        : // words-r167 Q3: a Vietnamese close names every draft that goes.
          t(
            single.facts
              ? 'signedPosting.closingWayOutVn'
              : 'signedPosting.closingWayOut'
          ),
    ].join(' ');
  }
  const changed = items.length - closes.length;
  return [
    t('batch.closesStale', { count: closes.length }),
    ...closes.map((c) =>
      isHouseholdYearStart(c)
        ? t('signedPosting.householdYearStartTitle')
        : reason(c)
    ),
    ...closesStaleWayOutKeys(
      closes,
      typeof d.documents === 'number' ? d.documents : items.length
    ).map((key) => t(key)),
    ...(changed > 0 ? [t('batch.notCurrent', { count: changed })] : []),
  ].join(' ');
}

/**
 * task g113 (d113 FU 4): approving an income distribution out of date is
 * refused (APPROVAL_STALE with `distributionStale`): the approval page's
 * own words, the title, the fact and the way out (reject it), or null.
 */
export function distributionStaleRefusal(
  err: ApiError,
  t: Translate
): string | null {
  if (err.code !== 'APPROVAL_STALE') return null;
  const stale = (err.details as { distributionStale?: unknown } | null)
    ?.distributionStale as Approval['distributionStale'];
  if (!stale?.fact || typeof stale.fiscalYear !== 'string') return null;
  const w = approvalStaleWords(
    stale,
    t,
    (v) => amt(v, session.company?.currency ?? null),
    day
  );
  return `${t('dist.approval.title')} ${w.text} ${w.wayOut}`;
}

export function refusalText(
  err: ApiError,
  fallback: string,
  t: Translate,
  /**
   * ui r164 (the r162 as-built follow-up): a business-rule refusal's
   * message is a sentence written for the owner (a partnership's closed
   * year, …), so say it without its code. Only the callers that ask.
   */
  opts: { sentence?: boolean } = {}
): string {
  // The web address in front of Pacioli answered, not Pacioli: its words.
  if (err.code === ADDRESS_GATE) return t('app.addressGate');
  const plain = opts.sentence && err.code === 'BUSINESS_RULE_VIOLATION';
  const closing = closingStaleWords(err, t);
  if (closing) return closing;
  const distribution = distributionStaleRefusal(err, t);
  if (distribution) return distribution;
  // core2 r183: approving an older draft on the other side's VAT template.
  const vatSide = vatSideRefusalWords(err, t);
  if (vatSide) return vatSide;
  // Task lp1: approving what an invoice no longer owes.
  const settled = settledRefusalWords(err, t);
  if (settled) return settled;
  // Issue 328: approving a cancel that was rejected before.
  const rejected = cancelNotApprovable(err.details, t);
  if (rejected) return rejected;
  // Issue 327: a till's coupon with too few uses left.
  const coupons = couponShortRefusal(err.details, { t, tn });
  if (coupons) return `${coupons} ${t('couponShort.nothingApproved')}`;
  return (
    refusalWords(err.code, err.details, t) ??
    t(fallback, {
      message: plain ? err.message : `${err.code}: ${err.message}`,
    })
  );
}

/**
 * A batch post that stopped: how many posted, the document it stopped at,
 * and why (the refusal in words, else the core's message). Never "posted".
 */
export function batchStopText(
  posted: number,
  stop: BatchStop,
  t: Translate
): string {
  return t('own.batchStopped', {
    posted,
    doc: `${documentTypeName(t, stop.schemaName)} ${stop.name}`,
    reason:
      couponShortRefusal(stop.details, { t, tn }) ??
      refusalWords(stop.code, stop.details, t) ??
      `${stop.code}: ${stop.error}`,
  });
}

/**
 * What the decide step says before a decision on a draft someone made in
 * the UI, or null when the decider did not draft it.
 */
export function ownDraftNote(args: {
  draftedBy: string | null | undefined;
  /** Issue 182: a till batch's second maker. */
  alsoMadeBy?: string | null;
  /** Issue 199: who counted a cashier's session, when an approver did. */
  countedBy?: string | null;
  /** Issue 199: a cashier's session: the approver asked or counted. */
  cashiers?: boolean;
  approverKind: 'human' | 'delegate';
  approverId: string;
  requireSecondApprover: boolean;
}): string | null {
  if (
    !samePrincipal(args.draftedBy, args.approverId) &&
    !samePrincipal(args.alsoMadeBy, args.approverId) &&
    !samePrincipal(args.countedBy, args.approverId)
  )
    return null;
  if (args.approverKind === 'delegate') return 'own.note.delegate';
  if (args.cashiers)
    return args.requireSecondApprover
      ? 'own.note.cashiersSecond'
      : 'own.note.cashiersSelf';
  return args.requireSecondApprover ? 'own.note.second' : 'own.note.self';
}

/**
 * The request's reason, stored with it in English like every record's
 * (shown where an agent's reason would be).
 */
export function requestReason(draftedBy: string, summary: string): string {
  const what = summary.trim().replace(/\s+/g, ' ');
  return `Drafted in the approval UI by ${draftedBy.trim()}${
    what ? `: ${what}` : ''
  }`.slice(0, 2000);
}

/**
 * #87 (verifier-2 r117 note 2): a draft made in the approval UI, approved
 * under an approver key replaced since (`unverifiable`), posts nothing until
 * it is approved again. Its page asks for approval again (the core makes a
 * new request; the old one stays as decided), since no other page can: the
 * new-draft pages only make new drafts.
 *
 * Issue 359: the same when the approval rules ask for another approval now,
 * and when the sign-in that approved it was revoked, as a confirmation of the
 * rules does after a key change. The new request has the document as it is
 * now, and the rules say who approves it.
 */
export function canRequestOwnAgain(a: MaybeAgain): boolean {
  return ownAgainKey(a) !== null;
}

interface MaybeAgain {
  draftedBy?: string | null;
  action?: string;
  effectiveStatus?: string;
  posted?: unknown;
  rulesNotMet?: string;
  rulesApply?: unknown[];
  lapsed?: { code: string | null } | null;
  documentStatus?: string | null;
}

/** Why it is asked for again from its page, as an i18n key; null: it isn't. */
export function ownAgainKey(a: MaybeAgain): string | null {
  if (!a.draftedBy || a.action !== 'submit' || a.posted) return null;
  if (a.effectiveStatus === 'unverifiable')
    return a.rulesApply?.length
      ? 'own.requestAgainTextRules'
      : 'own.requestAgainText';
  if (a.effectiveStatus === 'approved' && a.rulesNotMet)
    return 'own.requestAgainRules';
  if (a.effectiveStatus !== 'lapsed' || a.documentStatus !== 'Draft')
    return null;
  if (a.lapsed?.code === 'APPROVER_SIGN_IN_UNVERIFIED')
    return 'own.requestAgainUnverified';
  if (a.lapsed?.code === 'APPROVER_BROWSER_ENDED')
    return 'own.requestAgainBrowser';
  if (a.lapsed?.code === 'APPROVER_CONFIRMATION_ENDED')
    return 'own.requestAgainConfirmation';
  return a.lapsed?.code === 'APPROVER_REVOKED'
    ? 'own.requestAgainRevoked'
    : null;
}

/**
 * #87 S2 (Product/UX r168; verifier r122 note 1): who can ask again for an
 * `unverifiable` single, for DecisionRecord's sentence: this page (a UI
 * draft it can ask for), the agent (an agent's request), or null (a UI
 * draft this page can't ask for: the general sentence).
 */
export function approvalAgainVia(a: MaybeAgain): 'ui' | 'agent' | null {
  if (canRequestOwnAgain(a)) return 'ui';
  return a.draftedBy ? null : 'agent';
}

/**
 * The same for a batch: a till session's (its session page asks again,
 * checked first: a till batch's draftedBy is its cashier), an agent's, or
 * null (a UI batch).
 */
export function batchAgainVia(b: {
  summary?: unknown;
  draftedBy?: string | null;
}): 'till' | 'agent' | null {
  if (tillSectionOf(b.summary)) return 'till';
  return b.draftedBy ? null : 'agent';
}

/**
 * Issue 359: who asks again for an approved batch that the approval rules
 * don't accept any more, as an i18n key. No page can ask for a batch but its
 * till session's, so for any other it is the agent.
 */
export function batchRulesNext(b: {
  summary?: unknown;
  draftedBy?: string | null;
  rulesNotMet?: string;
  effectiveStatus?: string | null;
}): string | undefined {
  if (!b.rulesNotMet || b.effectiveStatus === 'unverifiable') return undefined;
  return batchAgainVia(b) === 'till'
    ? 'rules.request.againTill'
    : 'rules.request.againAgent';
}

/** The same for one document: a draft made here has its own button for it. */
export const approvalRulesNext = (
  a: MaybeAgain,
  isAskedAgain: boolean
): string | undefined =>
  a.rulesNotMet &&
  a.effectiveStatus !== 'unverifiable' &&
  !isAskedAgain &&
  approvalAgainVia(a) === 'agent'
    ? 'rules.request.againAgent'
    : undefined;

/**
 * #87 (verifier-2 r118): the request again from a UI draft's approval page.
 * The draft's maker stays its maker, whoever is signed in and asks: the
 * approval's own draftedBy, not the asker (else the drafter could approve
 * their own draft with Require a second approver on). The reason names
 * both. The core keeps the first recorded drafter too.
 */
export function requestAgainBody(
  a: { draftedBy: string; schemaName: string; name: string },
  askedBy: string
): {
  draftedBy: string;
  askedBy: string;
  reason: string;
  schemaName: string;
  name: string;
} {
  const drafter = a.draftedBy.trim();
  const asker = askedBy.trim();
  const base = requestReason(drafter, a.name);
  return {
    draftedBy: drafter,
    // #87 (Product/UX r168): who pressed, recorded and shown as such.
    askedBy: asker || drafter,
    reason: (asker && asker.toLowerCase() !== drafter.toLowerCase()
      ? `${base}; asked again by ${asker}`
      : `${base}; asked again`
    ).slice(0, 2000),
    schemaName: a.schemaName,
    name: a.name,
  };
}

/**
 * #87 (Product/UX r168), S3 (lead r173): "Asked again by … at …, for …'s
 * draft." and why the earlier one didn't stand: approved with an earlier
 * key, or failing under today's. For a single approval (the UI's route and
 * the agent's) and a till session's newer batch. `name` shows a stored
 * name (a cashier's id as their name on the batch page).
 */
export function askedAgainWords(
  g: {
    by: string;
    at: string | null;
    draftedBy: string | null;
    earlier: { id: string; status: string; signatureCheck: string | null };
  },
  t: Translate,
  when: (iso: string) => string,
  name: (who: string) => string = (w) => w
): string {
  const at = g.at ? when(g.at) : '';
  const by = name(g.by);
  const drafter = g.draftedBy ? name(g.draftedBy) : null;
  const asked =
    drafter && !samePrincipal(by, drafter)
      ? t('own.askedAgainFor', { by, at, drafter })
      : t('own.askedAgainBy', { by, at });
  const check = g.earlier.signatureCheck;
  const why =
    g.earlier.status === 'approved' &&
    (check === 'earlierKey' || check === 'noKey')
      ? t('own.earlierKey', { id: g.earlier.id })
      : g.earlier.status === 'approved' && check === 'rulesDropped'
      ? t('own.earlierRulesDropped', { id: g.earlier.id })
      : g.earlier.status === 'approved' && check === 'browserDropped'
      ? t('own.earlierBrowserDropped', { id: g.earlier.id })
      : g.earlier.status === 'approved' && check === 'invalid'
      ? t('own.earlierInvalid', { id: g.earlier.id })
      : '';
  return why ? `${asked} ${why}` : asked;
}

/** Issue 287: an approved request, single or in a batch, can still post it. */
export function approvedToPost(
  approvals: {
    action?: string;
    status: string;
    effectiveStatus?: string;
    posted?: unknown;
  }[],
  batches: { status: string; effectiveStatus?: string }[] = []
): boolean {
  return (
    approvals.some(
      (a) =>
        (a.action ?? 'submit') === 'submit' &&
        !a.posted &&
        a.status === 'approved' &&
        (a.effectiveStatus ?? 'approved') === 'approved'
    ) ||
    batches.some(
      (b) =>
        b.status === 'approved' &&
        ['approved', 'partly-posted'].includes(b.effectiveStatus ?? 'approved')
    )
  );
}

/**
 * Issue 231 part 2 (Product/UX S2-1): where a draft's own requests stand,
 * for its drafter's page: `waiting` while one can still post it (pending,
 * or approved and not yet posted, single or in a batch), so changing files
 * or links sends it back; `stale` when the last ones went out of date
 * (the page asks again); `none` when there is none.
 */
export function requestState(
  approvals: {
    action?: string;
    status: string;
    effectiveStatus?: string;
    posted?: unknown;
  }[],
  batches: { status: string; effectiveStatus?: string }[] = []
): 'none' | 'waiting' | 'stale' {
  const live = (status: string, effective?: string) =>
    (status === 'pending' || status === 'approved') &&
    (effective ?? status) === status;
  const submits = approvals.filter((a) => (a.action ?? 'submit') === 'submit');
  if (
    submits.some((a) => !a.posted && live(a.status, a.effectiveStatus)) ||
    batches.some((b) => live(b.status, b.effectiveStatus))
  )
    return 'waiting';
  if (
    submits.some((a) => a.effectiveStatus === 'stale') ||
    batches.some((b) => b.effectiveStatus === 'stale')
  )
    return 'stale';
  return 'none';
}
