/**
 * #11 (v0.2): drafts a person makes in the approval UI, and self-approval.
 *
 * A request for approval made from the approver surface records who drafted
 * it (`draftedBy`, the signed-in person). Agent tools never set it: their
 * inputs refuse unknown fields and their code never passes it, so an agent's
 * request always has `draftedBy` null.
 *
 * The two paths stay apart:
 * - **Origin.** Every posting runs under an origin: `agent` (the default,
 *   submit_document / submit_batch) or `approver` (the approver surface's
 *   post route, `runAsApprover`). The posting gate only lets an approval or
 *   batch of the same origin post: an agent cannot post what a person
 *   drafted in the UI, and the UI cannot post what an agent requested.
 * - **Self-approval.** A Human who approves their own UI draft is recorded
 *   as `selfApproved: true` (signed, v3). A Delegate never can, and with
 *   AccountingSettings.requireSecondApprover on nobody can: someone else
 *   must approve. The gate refuses a self-approved posting while the setting
 *   is on, also one approved before it was turned on.
 *
 * Names are compared as the same principal after trimming, collapsing
 * spaces, NFC and letter case ("Lan  Nguyen" = "lan nguyen"). The names are
 * asserted by whoever holds the approver token (APPROVALS.md): these rules
 * record and enforce a policy between people who share it; they are not a
 * security boundary against the token holder.
 */
import { cashOutMakersOf } from './till/cashOutMakers';
import { AsyncLocalStorage } from 'async_hooks';
import { createHmac, timingSafeEqual } from 'crypto';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { noteAct } from './recordedAct';
import {
  THRESHOLD_FIELD,
  signOffThreshold,
} from 'models/baseModels/Order/orderSignoff';
import {
  CompanyTimeZone,
  companyTimeZone,
  storedTimeZone,
  TIME_ZONE_FIELD,
} from 'models/companyTimeZone';
import { moneyString } from 'models/posting/postingContent';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { keyIdFor } from './approvals';
import { AgentToolError } from './errors';
import {
  credentialNameOf,
  livePersonNames,
  loadPersonCredentials,
} from './personCredential';
import type { PasskeyColumns } from './passkeyDecision';
import { signInEndOf } from './signInEnd';
import { canonical } from './store';

export type PostingOrigin = 'agent' | 'approver';

const origin = new AsyncLocalStorage<PostingOrigin>();

/** The origin of the posting being made now; `agent` unless runAsApprover. */
export function currentOrigin(): PostingOrigin {
  return origin.getStore() ?? 'agent';
}

/** Run `fn` as the approver surface's post route. */
export function runAsApprover<T>(fn: () => Promise<T>): Promise<T> {
  return origin.run('approver', fn);
}

/** Which path may post an approval or batch: the one that requested it. */
export function originOf(record: { draftedBy: string | null }): PostingOrigin {
  return record.draftedBy ? 'approver' : 'agent';
}

export function principalKey(name: string): string {
  // NFKC folds compatibility forms (full-width "Ｌａｎ" is "Lan"); format
  // characters such as a zero-width space are dropped (verifier-2 r18 note 1).
  return name
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function samePrincipal(a: string | null, b: string | null): boolean {
  return !!a && !!b && principalKey(a) === principalKey(b);
}

/**
 * Whether two requests come from the same asker: the same person, or both from
 * an agent (no `draftedBy`). A new request replaces only the waiting ones of
 * its own asker, so an agent's and a person's can wait side by side.
 */
export const sameAsker = (
  a: string | null | undefined,
  b: string | null | undefined
): boolean => (a && b ? samePrincipal(a, b) : !a && !b);

/* ------------------------------------------------------------------ */
/* The setting                                                         */
/* ------------------------------------------------------------------ */

export async function requiresSecondApprover(fyo: Fyo): Promise<boolean> {
  const values = await fyo.db.getSingleValues({
    fieldname: 'requireSecondApprover',
    parent: ModelNameEnum.AccountingSettings,
  });
  const value = values[0]?.value;
  return value === true || value === 1 || value === '1';
}

/**
 * What a self-approval decision would be, or the refusal. `approve` of a UI
 * draft by the person who drafted it.
 */
export async function selfApprovalOf(
  fyo: Fyo,
  record: {
    id: string;
    draftedBy: string | null;
    draftedFor?: string | null;
    /** Task lp1 (#182, issue 199): a till batch's other makers (TillHeader). */
    till?: { alsoMadeBy?: string; countedBy?: string } | null;
  },
  input: {
    decision: 'approve' | 'reject';
    approverId: string;
    approverKind: 'human' | 'delegate';
  },
  // #95: the credential deciding (`owner` or APC-…); see draftedForSelf.
  credential: string | null = null,
  /**
   * Issue 375: the documents decided, whose till cash-out entries have the
   * session's makers (cashOutMakers.ts); none: as before.
   */
  documents: readonly { schemaName: string; name: string }[] = []
): Promise<boolean> {
  if (input.decision !== 'approve') return false;
  const cashOut = documents.length
    ? await cashOutMakersOf(fyo, documents)
    : [];
  if (draftedForSelf(record, input, credential)) {
    if (await requiresSecondApprover(fyo)) {
      // #95 r94 (Product/UX S3 4, lead item 5): one sentence for both
      // cases; whose draft it was is in the details.
      throw new AgentToolError(
        'SECOND_APPROVER_REQUIRED',
        SECOND_APPROVER_WORDS,
        {
          field: 'approverId',
          approvalId: record.id,
          draftedFor: record.draftedFor ?? null,
          draftedForName: await credentialNameOf(
            fyo,
            record.draftedFor ?? null
          ),
        }
      );
    }
    return true;
  }
  const maker =
    // Unreadable: nobody counts as not having made it.
    cashOut === null
      ? input.approverId
      : [
          record.draftedBy,
          record.till?.alsoMadeBy ?? null,
          record.till?.countedBy ?? null,
          ...cashOut,
        ].find((m) => samePrincipal(m, input.approverId));
  if (!maker) return false;

  if (input.approverKind === 'delegate') {
    throw new AgentToolError(
      'SELF_APPROVAL_REFUSED',
      `${
        record.id
      } was drafted in the approval UI by ${maker}; a Delegate cannot approve a draft the same principal made. A Human, or another approver, must decide it. Nothing was decided.`,
      { field: 'approverKind', draftedBy: maker }
    );
  }

  if (await requiresSecondApprover(fyo)) {
    throw new AgentToolError(
      'SECOND_APPROVER_REQUIRED',
      SECOND_APPROVER_WORDS,
      { field: 'approverId', approvalId: record.id, draftedBy: maker }
    );
  }

  return true;
}

/**
 * Finding AO (v0.4.59): of those the rules name, who would be refused
 * because a second approver is required (they made it: drafted it, or made
 * the till session whose cash-out it is). Asks the decision's own check, so
 * the two can't disagree. Only what the page shows changes: who may
 * approve is decided at the decision, as before. Someone without a name is
 * kept (their decision would say).
 */
export async function leftOutBySecondApprover<
  P extends { id: string; name: string | null }
>(
  fyo: Fyo,
  record: Parameters<typeof selfApprovalOf>[1],
  people: readonly P[],
  documents: readonly { schemaName: string; name: string }[]
): Promise<P[]> {
  if (!people.length || !(await requiresSecondApprover(fyo))) return [];
  const out: P[] = [];
  for (const p of people) {
    if (!p.name) continue;
    try {
      await selfApprovalOf(
        fyo,
        record,
        { decision: 'approve', approverId: p.name, approverKind: 'human' },
        p.id,
        documents
      );
    } catch (error) {
      if (
        error instanceof AgentToolError &&
        error.code === 'SECOND_APPROVER_REQUIRED'
      )
        out.push(p);
      else throw error;
    }
  }
  return out;
}

/**
 * #95 r94 (Product/UX S3 4): a decision refused under Require a Second
 * Approver, in the words the decide panel shows.
 */
export const SECOND_APPROVER_WORDS =
  "This company requires a second approver: you can't approve what you drafted, or what the agent drafted for you. Nothing was approved or posted.";

/** The gate's check: a self-approved posting while the setting is on. */
export async function assertSelfApprovalAllowed(
  fyo: Fyo,
  record: {
    id: string;
    selfApproved: boolean;
    draftedBy: string | null;
    approverId?: string | null;
    till?: { alsoMadeBy?: string } | null;
  },
  details: Record<string, unknown>,
  /** Issue 375: as for selfApprovalOf, read again at posting. */
  documents: readonly { schemaName: string; name: string }[] = []
) {
  if (documents.length && (await requiresSecondApprover(fyo))) {
    const makers = await cashOutMakersOf(fyo, documents);
    const by = record.approverId ?? null;
    if (makers === null || makers.some((m) => samePrincipal(m, by)))
      throw new AgentToolError(
        'SECOND_APPROVER_REQUIRED',
        makers === null
          ? `${record.id} posts the cash taken out at the close of a till session whose makers can't be read, and this company requires a second approver: it can't be known that ${
              by ?? '?'
            } didn't make it. Request approval again. Nothing was posted.`
          : `${record.id} was approved by ${
              by ?? '?'
            }, who made the till session whose cash taken out it posts, and this company requires a second approver: someone else must approve it. Request approval again. Nothing was posted.`,
        { ...details, approvalId: record.id, approverId: by }
      );
  }
  if (record.selfApproved && (await requiresSecondApprover(fyo))) {
    // Task lp1 (#182): of two makers, the one who approved it.
    const by = record.till?.alsoMadeBy ? record.approverId : record.draftedBy;
    throw new AgentToolError(
      'SECOND_APPROVER_REQUIRED',
      `${record.id} was self-approved by ${by ?? '?'}, and this company now requires a second approver: someone other than the drafter must approve it. Request approval again. Nothing was posted.`,
      { ...details, approvalId: record.id, draftedBy: record.draftedBy }
    );
  }
}

/**
 * Issue 199: whether posting would refuse `record` for that one reason now
 * (the setting may have been switched on since the approval). Asks posting's
 * own check, so the two can't disagree.
 */
export async function secondApproverNeededToPost(
  fyo: Fyo,
  record: Parameters<typeof assertSelfApprovalAllowed>[1]
): Promise<boolean> {
  try {
    await assertSelfApprovalAllowed(fyo, record, {});
    return false;
  } catch (error) {
    if (
      error instanceof AgentToolError &&
      error.code === 'SECOND_APPROVER_REQUIRED'
    )
      return true;
    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* Approver actions (audit log)                                        */
/* ------------------------------------------------------------------ */

export const APPROVER_ACTION = 'ApproverAction';

export interface ApproverActionRecord {
  id: string;
  action: string;
  approverId: string;
  /** `system`: Pacioli itself (#87: the approver key replaced at a start). */
  approverKind: 'human' | 'delegate' | 'system';
  reason: string;
  detail: Record<string, unknown>;
  at: string | null;
}

export async function nextActionId(fyo: Fyo): Promise<string> {
  const rows = (await fyo.db.getAllRaw(APPROVER_ACTION, {
    fields: ['name'],
  })) as { name: string }[];
  // Issue 359: a row written by hand can have any number. One that can't be
  // counted on from is passed over, and a name already there isn't taken.
  const max = rows.reduce((m, r) => {
    const n = Number(/^APA-(\d+)$/.exec(r.name)?.[1] ?? 0);
    return n <= 1e12 ? Math.max(m, n) : m;
  }, 0);
  const names = new Set(rows.map((r) => r.name));
  const nameOf = (n: number) => `APA-${String(n).padStart(4, '0')}`;
  let next = max + 1;
  while (names.has(nameOf(next))) next++;
  return nameOf(next);
}

/** Issue 359: a change of the approval rules is recorded and signed. */
export interface ActionSigning {
  id: string;
  token: string;
  /** Null, both: what is signed isn't about a version of the rules. */
  rulesVersion: number | null;
  rulesHash: string | null;
}

interface ActionContent {
  id: string;
  action: string;
  approverId: string;
  approverKind: string;
  reason: string;
  /** As stored: JSON. */
  detail: string;
  rulesVersion: number | null;
  rulesHash: string | null;
  keyId: string;
}

function signedAction(token: string, a: ActionContent) {
  const { rulesVersion, rulesHash, keyId } = a;
  const signature = createHmac('sha256', token)
    .update(
      canonical({
        v: 'action-1',
        id: a.id,
        action: a.action,
        approverId: a.approverId,
        approverKind: a.approverKind,
        reason: a.reason,
        detail: a.detail,
        rulesVersion,
        rulesHash,
        keyId,
      })
    )
    .digest('hex');
  return { rulesVersion, rulesHash, keyId, signature };
}

/** The columns a recorded action's signature is over (and it itself). */
export const ACTION_SIGNED_FIELDS = [
  'name',
  'action',
  'approverId',
  'approverKind',
  'reason',
  'detail',
  'rulesVersion',
  'rulesHash',
  'keyId',
  'signature',
];

/** Whether `token` signed this row; false for an unsigned one. */
export function actionRowVerifies(
  token: string,
  row: Record<string, unknown>
): boolean {
  if (typeof row.signature !== 'string') return false;
  const content = {
    ...row,
    id: row.name,
    // Stored as 0 where it is about no version.
    rulesVersion: row.rulesVersion || null,
    rulesHash: row.rulesHash || null,
  } as unknown as ActionContent;
  const expected = signedAction(token, content).signature;
  const given = Buffer.from(row.signature);
  return (
    given.length === expected.length &&
    timingSafeEqual(Buffer.from(expected), given)
  );
}

export async function approverActionVerifies(
  fyo: Fyo,
  token: string,
  id: string
): Promise<boolean> {
  const [row] = (await fyo.db.getAllRaw(APPROVER_ACTION, {
    fields: ACTION_SIGNED_FIELDS,
    filters: { name: id },
  })) as Record<string, unknown>[];
  return !!row && actionRowVerifies(token, row);
}

/** Issue 360: where a person approves on their own device, or null. */
export const approvalOrigin = async (fyo: Fyo): Promise<string | null> =>
  ((await fyo.getValue('AccountingSettings', 'approvalOrigin')) as
    | string
    | undefined) || null;

const withoutNames = (detail: Record<string, unknown>, lists: string[]) => ({
  ...detail,
  ...Object.fromEntries(
    lists.map((key) => {
      const rows = detail[key];
      if (!Array.isArray(rows))
        throw new Error(`${key} is no list in what is recorded`);
      return [
        key,
        (rows as { name: string }[]).map(({ name: _, ...rest }) => rest),
      ];
    })
  ),
});

export async function recordApproverAction(
  fyo: Fyo,
  args: Omit<ApproverActionRecord, 'id' | 'at'>,
  signing?: ActionSigning,
  /**
   * Issue 360: lists in the detail whose rows got their names only now. A
   * person's device shows and signs everything but those names: they are
   * others each time.
   */
  listsWithNewNames: string[] = [],
  /** Issue 268: a person's device signed this act. */
  passkey?: PasskeyColumns
): Promise<string> {
  const id = signing?.id ?? (await nextActionId(fyo));
  const detail = JSON.stringify(args.detail);
  noteAct(args.action, withoutNames(args.detail, listsWithNewNames));
  await fyo.doc
    .getNewDoc(
      APPROVER_ACTION,
      {
        name: id,
        action: args.action,
        approverId: args.approverId,
        approverKind: args.approverKind,
        reason: args.reason,
        detail,
        ...(signing
          ? signedAction(signing.token, {
              ...args,
              id,
              detail,
              rulesVersion: signing.rulesVersion,
              rulesHash: signing.rulesHash,
              keyId: keyIdFor(signing.token),
            })
          : {}),
        ...(passkey?.passkey ? passkey : {}),
      } as DocValueMap,
      false
    )
    .sync();
  return id;
}

export async function listApproverActions(
  fyo: Fyo,
  limit = 100
): Promise<ApproverActionRecord[]> {
  const rows = (await fyo.db.getAllRaw(APPROVER_ACTION, {
    fields: [
      'name',
      'action',
      'approverId',
      'approverKind',
      'reason',
      'detail',
      'created',
    ],
    orderBy: 'name',
    order: 'desc',
    limit,
  })) as Record<string, unknown>[];
  return rows.map((r) => {
    let detail: Record<string, unknown> = {};
    try {
      detail = JSON.parse(r.detail as string) as Record<string, unknown>;
    } catch {
      detail = {};
    }
    const created = r.created ? new Date(r.created as string) : null;
    return {
      id: r.name as string,
      action: r.action as string,
      approverId: r.approverId as string,
      approverKind: r.approverKind as ApproverActionRecord['approverKind'],
      reason: r.reason as string,
      detail,
      at: created && !Number.isNaN(+created) ? created.toISOString() : null,
    };
  });
}

/**
 * Turn "Require a second approver" on or off: an approver action, recorded.
 * Returns the action id, or null when the value was already that.
 */
export async function setRequireSecondApprover(
  fyo: Fyo,
  input: {
    value: boolean;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{ value: boolean; changed: boolean; actionId: string | null }> {
  const before = await requiresSecondApprover(fyo);
  if (before === input.value) {
    return { value: before, changed: false, actionId: null };
  }

  // Lead r58 (agent-dev's note 3): the setting and its record together.
  const actionId = await withDbTransaction(fyo, async () => {
    const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
    await settings.setAndSync('requireSecondApprover', input.value);
    return recordApproverAction(fyo, {
      action: 'set_require_second_approver',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: { from: before, to: input.value },
    });
  });
  return { value: input.value, changed: true, actionId };
}

/* ------------------------------------------------------------------ */
/* #95: the owner key's name ("approver 1")                            */
/* ------------------------------------------------------------------ */

export const OWNER_NAME_FIELD = 'ownerApproverName';

/** #95: the name the owner key decides as a Human, or null (not set). */
export async function ownerApproverName(fyo: Fyo): Promise<string | null> {
  const values = await fyo.db.getSingleValues({
    fieldname: OWNER_NAME_FIELD,
    parent: ModelNameEnum.AccountingSettings,
  });
  const value = values[0]?.value;
  return typeof value === 'string' && value.trim() ? value : null;
}

/** A person's name as typed: 1 to 140 characters, composed, no controls. */
export function personName(value: unknown, field: string): string {
  const name = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  // eslint-disable-next-line no-control-regex
  if (!name || name.length > 140 || /[\u0000-\u001f\u007f]/.test(name))
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `${field}: a person's name, 1 to 140 characters`,
      { field, issues: [{ field, message: "a person's name, 1 to 140 characters" }] }
    );
  return name;
}

/**
 * #95 (lead r93 answer 5): once the owner's name is set, a Human decision
 * with the owner key records that name; any other is refused
 * (APPROVER_NAME_MISMATCH), a live named approver's included. A Delegate
 * decides as before, under its own id. A named approver's decision already
 * carries its sign-in's name (approverHttp.ts, withOwnName).
 */
export async function assertDeciderName(
  fyo: Fyo,
  credential: string,
  input: { approverId: string; approverKind: 'human' | 'delegate' }
): Promise<void> {
  if (credential !== 'owner' || input.approverKind !== 'human') return;
  const name = await ownerApproverName(fyo);
  if (!name || samePrincipal(name, input.approverId)) return;
  throw new AgentToolError(
    'APPROVER_NAME_MISMATCH',
    `The owner's approver key decides as ${name} (as the owner set it), not as ${input.approverId}. Decide as ${name}, or as a Delegate; another person decides with their own approver sign-in. Nothing was decided.`,
    { field: 'approverId', ownerApproverName: name }
  );
}

/**
 * #95: set the owner key's name, or with null clear it (the stored value
 * deleted). An approver action, recorded. Refused when it is a live named
 * approver's name: one name, one person.
 */
export async function setOwnerApproverName(
  fyo: Fyo,
  input: {
    value: string | null;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{ value: string | null; changed: boolean; actionId: string | null }> {
  const value =
    input.value === null ? null : personName(input.value, OWNER_NAME_FIELD);
  if (value !== null) {
    await loadPersonCredentials(fyo);
    if (livePersonNames(fyo, 'approver').some((n) => samePrincipal(n, value)))
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `${OWNER_NAME_FIELD}: ${value} is a named approver's name; each person decides under one name.`,
        { field: OWNER_NAME_FIELD }
      );
  }
  const before = await ownerApproverName(fyo);
  if (before === value) return { value, changed: false, actionId: null };
  const actionId = await withDbTransaction(fyo, async () => {
    const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
    if (value === null) {
      await fyo.db.delete(ModelNameEnum.AccountingSettings, OWNER_NAME_FIELD);
      await settings.load();
    } else {
      await settings.setAndSync(OWNER_NAME_FIELD, value);
    }
    return recordApproverAction(fyo, {
      action: 'set_owner_approver_name',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: { from: before, to: value },
    });
  });
  return { value, changed: true, actionId };
}

/* ------------------------------------------------------------------ */
/* #84: the company's time zone                                        */
/* ------------------------------------------------------------------ */

/**
 * #84 (lead r90 answer 3): set the company's time zone, or with null go
 * back to its country's (the stored value deleted: a Single keeps its row
 * on set(null)). An approver action, recorded with what was in force
 * before and after. The name is checked by the caller (timeZoneName).
 */
export async function setCompanyTimeZone(
  fyo: Fyo,
  input: {
    value: string | null;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  timeZone: CompanyTimeZone;
  changed: boolean;
  actionId: string | null;
}> {
  const stored = await storedTimeZone(fyo);
  const before = await companyTimeZone(fyo);
  if (stored === input.value) {
    return { timeZone: before, changed: false, actionId: null };
  }

  const actionId = await withDbTransaction(fyo, async () => {
    const settings = await fyo.doc.getDoc(ModelNameEnum.SystemSettings);
    if (input.value === null) {
      await fyo.db.delete(ModelNameEnum.SystemSettings, TIME_ZONE_FIELD);
      await settings.load();
    } else {
      await settings.setAndSync(TIME_ZONE_FIELD, input.value);
    }
    const after = await companyTimeZone(fyo);
    return recordApproverAction(fyo, {
      action: 'set_company_time_zone',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        from: before.timeZone,
        fromSource: before.timeZoneSource,
        to: after.timeZone,
        toSource: after.timeZoneSource,
      },
    });
  });
  return { timeZone: await companyTimeZone(fyo), changed: true, actionId };
}

/* ------------------------------------------------------------------ */
/* #53: the purchase order sign-off threshold                          */
/* ------------------------------------------------------------------ */

/**
 * The sign-off threshold as a decimal string, or null when none is stored
 * (never). 0 is a value: every purchase order with a positive total.
 */
export async function purchaseOrderApprovalAbove(
  fyo: Fyo
): Promise<string | null> {
  const value = await signOffThreshold(fyo);
  return value ? moneyString(value) : null;
}

/**
 * #53 (lead r52 change A): set or clear the purchase order sign-off
 * threshold, an approver action, recorded; the agent tools can't
 * (update_accounting_settings refuses it). null clears it, deleting the
 * stored value (a Single keeps its row on set(null), lead r55 3). Returns
 * the action id, or null when the value was already that.
 */
export async function setPurchaseOrderApprovalAbove(
  fyo: Fyo,
  input: {
    value: string | null;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  value: string | null;
  changed: boolean;
  actionId: string | null;
}> {
  const before = await purchaseOrderApprovalAbove(fyo);
  const to = input.value === null ? null : moneyString(fyo.pesa(input.value));
  if (before === to) {
    return { value: before, changed: false, actionId: null };
  }

  // Lead r58 (agent-dev's note 3): the setting and its record together.
  const actionId = await withDbTransaction(fyo, async () => {
    const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
    if (to === null) {
      await fyo.db.delete(ModelNameEnum.AccountingSettings, THRESHOLD_FIELD);
      await settings.load();
    } else {
      await settings.setAndSync(THRESHOLD_FIELD, fyo.pesa(to));
    }
    return recordApproverAction(fyo, {
      action: 'set_purchase_order_approval_above',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: { from: before, to },
    });
  });
  return { value: to, changed: true, actionId };
}

/* ------------------------------------------------------------------ */
/* #95 P2: whom the company's agent drafts for                         */
/* ------------------------------------------------------------------ */

export const AGENT_DRAFTS_FOR_FIELD = 'agentDraftsFor';

/**
 * #95 P2 (plan-95 §5, lead r93 answer 4): `owner`, a named approver's
 * APC id, or null (unknown). The owner's recorded statement, not proof.
 */
export async function agentDraftsFor(fyo: Fyo): Promise<string | null> {
  const values = await fyo.db.getSingleValues({
    fieldname: AGENT_DRAFTS_FOR_FIELD,
    parent: ModelNameEnum.AccountingSettings,
  });
  const value = values[0]?.value;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * #95 P2: an agent's request drafted for the credential now deciding, by a
 * Human. A Delegate's decision is unchanged (it decides for the owner's key
 * as before; plan-95 §5 is about two people).
 */
export function draftedForSelf(
  record: { draftedBy: string | null; draftedFor?: string | null },
  input: { approverKind: 'human' | 'delegate' },
  credential: string | null
): boolean {
  return (
    !record.draftedBy &&
    !!record.draftedFor &&
    !!credential &&
    input.approverKind === 'human' &&
    record.draftedFor === credential
  );
}

export async function setAgentDraftsFor(
  fyo: Fyo,
  input: {
    value: string | null;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{ value: string | null; changed: boolean; actionId: string | null }> {
  const value = input.value === null ? null : input.value.trim();
  if (value !== null && value !== 'owner') {
    const [row] = (await fyo.db.getAllRaw(ModelNameEnum.ApproverCredential, {
      fields: ['name', 'credentialKind', 'revokedAt'],
      filters: { name: value },
    })) as Record<string, unknown>[];
    if (!row || row.credentialKind !== 'approver' || row.revokedAt)
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `${AGENT_DRAFTS_FOR_FIELD}: "owner" or a live named approver's sign-in (APC-…); ${value} is ${
          !row
            ? 'not one'
            : row.revokedAt
            ? 'revoked'
            : "a viewer's"
        }.`,
        { field: AGENT_DRAFTS_FOR_FIELD }
      );
    // Issue 365: nor one that the owner's key didn't sign.
    const end = await signInEndOf(fyo, value);
    if (end)
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `${AGENT_DRAFTS_FOR_FIELD}: ${value} doesn't count any more: ${
          end.revokedAt
            ? 'it was revoked'
            : "the owner's key hasn't signed it. Make that person a new sign-in first"
        }.`,
        { field: AGENT_DRAFTS_FOR_FIELD, reason: end.code }
      );
  }
  const before = await agentDraftsFor(fyo);
  if (before === value) return { value, changed: false, actionId: null };
  const actionId = await withDbTransaction(fyo, async () => {
    const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
    if (value === null) {
      await fyo.db.delete(ModelNameEnum.AccountingSettings, AGENT_DRAFTS_FOR_FIELD);
      await settings.load();
    } else {
      await settings.setAndSync(AGENT_DRAFTS_FOR_FIELD, value);
    }
    return recordApproverAction(fyo, {
      action: 'set_agent_drafts_for',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: { from: before, to: value },
    });
  });
  return { value, changed: true, actionId };
}
