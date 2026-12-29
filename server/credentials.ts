/**
 * Pacioli (#95, plan-95, lead core-task r93): the owner makes, lists and
 * revokes the company's named approvers' and viewers' own sign-ins.
 *
 * - The token, `pacioli-approver-` or `pacioli-viewer-` + 32 random bytes
 *   (hex), is answered once and never stored, logged or put in a URL: only
 *   its SHA-256 digest is kept (ApproverCredential.tokenDigest). A lost one
 *   is revoked and made again.
 * - A credential and its audit row (ApproverAction `credential_create` /
 *   `credential_revoke`) are written together, in one transaction.
 * - The company's credentials in memory (agent-tools/personCredential.ts)
 *   follow each write, so a revoked sign-in is refused from the next
 *   request.
 * - Lead r93 answer 1: at a named approver's revoke, what they approved
 *   that hasn't posted lapses (an approval event `lapsed`, code
 *   APPROVER_REVOKED), in the same transaction; the answer lists it.
 * - Issue 359: the row is signed with the approver key when it is made and
 *   when it is revoked (agent-tools/signInSignature.ts), and the revoke of
 *   somebody the approval rules know is a version of the rules too.
 */
import { randomBytes } from 'crypto';
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { recordApprovalEvent } from '../agent-tools/approvalEvents';
import { agentKeyAlways } from '../agent-tools/agentKeyAlways';
import { LapsedApproval, openApprovalsOf } from '../agent-tools/openApprovals';
import type { KeptSecret } from '../agent-tools/keptSecrets';
import {
  APPROVER_TOKEN_PREFIX,
  PersonKind,
  VIEWER_TOKEN_PREFIX,
  companyHasLivePersons,
  livePersonNames,
  livePersons,
  loadedSignInOf,
  loadPersonCredentials,
  notePersonCredential,
  noteRevoked,
  personDigestHex,
} from '../agent-tools/personCredential';
import { companyHasLiveCashiers, loadCashiers } from '../agent-tools/cashierCredential';
import {
  ownerApproverName,
  personName,
  recordApproverAction,
  samePrincipal,
} from '../agent-tools/selfApproval';
import { AgentToolError } from '../agent-tools/errors';
import {
  confirmApprovalRules,
  EndedSignIn,
  goOnWithOlderFile,
  idsNamed,
  keepRevoke,
  recordRevoke,
  revokeHolds,
  rulesNaming,
} from '../agent-tools/approvalRules';
import { signInEndOf } from '../agent-tools/signInEnd';
import { signInRows } from '../agent-tools/signInRow';
import { signSignIn } from '../agent-tools/signInSignature';
import { AGENT_TOKEN_NOTE, ApproverAct } from './cashiers';
import { companies } from './companies';
import { assertNotAUsersName, endUserOf } from './people';

export interface CredentialRow {
  id: string;
  kind: PersonKind;
  fullName: string;
  madeAt: string | null;
  madeBy: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
}

/** Null too for what is no date: a damaged row still has to be shown. */
const iso = (v: unknown) => {
  const date = v ? new Date(v as string) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
};

const rowOf = (r: Record<string, unknown>): CredentialRow => ({
  id: String(r.name),
  kind: r.credentialKind === 'approver' ? 'approver' : 'viewer',
  fullName: String(r.fullName ?? ''),
  madeAt: iso(r.madeAt),
  madeBy: (r.madeBy as string) ?? null,
  revokedAt: iso(r.revokedAt),
  revokedBy: (r.revokedBy as string) ?? null,
  revokeReason: (r.revokeReason as string) ?? null,
});

const FIELDS = [
  'name',
  'credentialKind',
  'fullName',
  'madeAt',
  'madeBy',
  'revokedAt',
  'revokedBy',
  'revokeReason',
];

interface ListedCredential extends CredentialRow {
  openApprovals: string[];
  /** Issue 359: the approval rules that name it, only where there are any. */
  rules?: string[];
  /** Those of them that would have nobody left if it were revoked now. */
  rulesLeftEmpty?: string[];
  /**
   * Issue 365: it lets nobody in, though it isn't revoked here: the owner's
   * key didn't sign it, or its revoke is on record and the row doesn't say so
   * any more.
   */
  doesNotCount?: 'unverified' | 'revoked';
}

/**
 * The company's credentials, oldest first: never a digest. #95 r94
 * (ui-dev's contract E, Product/UX S4 4): each row says what would lapse
 * if it were revoked now (`openApprovals`, the ids revokeCredential would
 * lapse, in its order); a viewer's and a revoked one's are empty.
 */
export async function listCredentials(
  fyo: Fyo
): Promise<ListedCredential[]> {
  const naming = await rulesNaming(fyo);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.ApproverCredential, {
    fields: FIELDS,
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[];
  const out: ListedCredential[] = [];
  for (const row of rows.map(rowOf)) {
    const end = row.revokedAt ? null : await signInEndOf(fyo, row.id);
    out.push({
      ...row,
      openApprovals:
        row.kind === 'approver' && !row.revokedAt
          ? (await openApprovalsOf(fyo, row.id)).map((a) => a.id)
          : [],
      ...(row.revokedAt ? {} : naming.get(row.id)),
      ...(end
        ? {
            doesNotCount: end.revokedAt
              ? ('revoked' as const)
              : ('unverified' as const),
          }
        : {}),
    });
  }
  return out;
}

export async function getCredential(
  fyo: Fyo,
  id: string
): Promise<CredentialRow | null> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.ApproverCredential, {
    fields: FIELDS,
    filters: { name: id },
  })) as Record<string, unknown>[];
  return row ? rowOf(row) : null;
}

/**
 * APC-0001, APC-0002, …: in the order made, never reused. Issue 359: nor if
 * the row is gone, when its audit says it was there: the approval rules know
 * a person by this id. A number no count can reach is passed over.
 */
async function nextId(fyo: Fyo): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.ApproverCredential, {
    fields: ['name'],
  })) as { name: string }[];
  const made = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['detail'],
    filters: { action: 'credential_create' },
  })) as { detail: unknown }[];
  const ids = [
    ...rows.map((r) => r.name),
    ...made.map((r) => /"credential":"([^"]+)"/.exec(String(r.detail))?.[1]),
  ];
  const max = ids.reduce((m, id) => {
    const n = Number(/^APC-(\d+)$/.exec(id ?? '')?.[1] ?? 0);
    return n <= 1e12 ? Math.max(m, n) : m;
  }, 0);
  // Issue 359: nor one that a row, a record or the rules have already, as one
  // written by hand can have any number.
  const taken = new Set([...ids, ...(await idsNamed(fyo))]);
  const idOf = (n: number) => `APC-${String(n).padStart(4, '0')}`;
  let next = max + 1;
  while (taken.has(idOf(next))) next++;
  return idOf(next);
}

/**
 * Issue 365: the sign-in that has this name, when none of those that have it
 * counts: whoever is to get the name has no way in yet.
 */
async function heldByOneThatEnded(
  fyo: Fyo,
  fullName: string,
  without?: string
): Promise<string | null> {
  const owner = await ownerApproverName(fyo);
  if (owner && samePrincipal(owner, fullName)) return null;
  const holders = livePersons(fyo, 'approver', without).filter((p) =>
    samePrincipal(p.fullName, fullName)
  );
  for (const { id } of holders)
    if (!(await signInEndOf(fyo, id))) return null;
  return holders[0]?.id ?? null;
}

/**
 * A new named approver or viewer: the row, its audit, and the token
 * (answered once). An approver's name is one person's: not the owner's
 * recorded name, nor another live approver's.
 */
export async function makeCredential(
  fyo: Fyo,
  input: {
    kind: PersonKind;
    fullName: unknown;
    /** Issue 365: this person's sign-in that ends with it, in one go. */
    replaces?: unknown;
    /** Issue 414 U3.2b: the key the owner's passkey signed for. */
    kept?: KeptSecret;
  },
  who: ApproverAct,
  /**
   * Issue 414: for a user with a password: written with the row, in the same
   * transaction. The token is dropped then, so no long key opens anything.
   */
  withUser?: (id: string) => Promise<void>
): Promise<{
  credential: CredentialRow;
  token: string;
  /** What lapsed with the one that this replaces. */
  lapsed?: LapsedApproval[];
  agentTokenNowRequired?: true;
  agentTokenNote?: string;
}> {
  const fullName = personName(input.fullName, 'fullName');
  await loadPersonCredentials(fyo);
  await loadCashiers(fyo);
  const old =
    input.replaces === undefined
      ? null
      : await toReplace(fyo, input.replaces, { kind: input.kind, fullName });
  if (input.kind === 'approver') {
    const owner = await ownerApproverName(fyo);
    const taken =
      (owner && samePrincipal(owner, fullName)) ||
      livePersonNames(fyo, 'approver', old?.id).some((n) =>
        samePrincipal(n, fullName)
      );
    const held = taken && (await heldByOneThatEnded(fyo, fullName, old?.id));
    if (held)
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `fullName: ${held}, a sign-in of ${fullName} that doesn't count any more, still has this name. Make a new one in its place (Users, "Make a new one"), or revoke it first.`,
        { field: 'fullName', credential: held }
      );
    if (taken)
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `fullName: ${fullName} already decides here (${
          owner && samePrincipal(owner, fullName)
            ? "the owner's approver key"
            : 'a live approver sign-in'
        }); each person decides under one name.`,
        { field: 'fullName' }
      );
  }
  // As #65 (lead r78/r80): the first live person on this machine while
  // one company is open: from then on the agent tools need the agent's
  // token on loopback too.
  const first =
    !companyHasLivePersons(fyo) &&
    !companyHasLiveCashiers(fyo) &&
    companies().length === 1 &&
    // Issue 363: with the owner's setting on, it was needed already.
    !(await agentKeyAlways(fyo)).always;
  await assertNotAUsersName(fyo, fullName, old?.id);
  const prefix =
    input.kind === 'approver' ? APPROVER_TOKEN_PREFIX : VIEWER_TOKEN_PREFIX;
  const token = input.kept?.secret ?? `${prefix}${randomBytes(32).toString('hex')}`;
  const tokenDigest = personDigestHex(token);
  // core-dev's D4: made when the device was asked, for this kind of person.
  if (input.kept && (!token.startsWith(prefix) || tokenDigest !== input.kept.stored))
    throw new AgentToolError(
      'CONFLICT',
      "What was confirmed is a key for another kind of person. Discard the change and ask again."
    );
  const madeAt = new Date();
  let lapsed: LapsedApproval[] = [];
  const write = async () => {
    if (old) lapsed = await writeRevoke(fyo, old, who, madeAt);
    const id = await nextId(fyo);
    await fyo.doc
      .getNewDoc(ModelNameEnum.ApproverCredential, {
        name: id,
        credentialKind: input.kind,
        fullName,
        tokenDigest,
        madeAt,
        madeBy: who.approverId,
      })
      .sync();
    await signSignIn(fyo, id);
    await recordApproverAction(fyo, {
      action: 'credential_create',
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: {
        credential: id,
        kind: input.kind,
        fullName,
        ...(old ? { replaces: old.id } : {}),
      },
    });
    await withUser?.(id);
    return id;
  };
  const putBack = old ? refuseFromNow(fyo, old) : () => undefined;
  let id: string;
  try {
    id = await withDbTransaction(fyo, write);
  } catch (e) {
    putBack();
    throw e;
  }
  if (old) await keepRevoke(fyo);
  // Issue 365: as it is stored, with the owner's signature on it.
  const [stored] = await signInRows(fyo, id);
  notePersonCredential(fyo, stored);
  return {
    credential: (await getCredential(fyo, id))!,
    token,
    ...(old ? { lapsed } : {}),
    ...(first
      ? {
          agentTokenNowRequired: true as const,
          agentTokenNote: AGENT_TOKEN_NOTE,
        }
      : {}),
  };
}

/**
 * Revoked from the next request on; never undone. A named approver's
 * approvals not yet posted lapse with it (lead r93 answer 1).
 */
export async function revokeCredential(
  fyo: Fyo,
  id: string,
  who: ApproverAct
): Promise<{ credential: CredentialRow; lapsed: LapsedApproval[] }> {
  await loadPersonCredentials(fyo);
  const before = await getCredential(fyo, id);
  if (!before)
    throw new AgentToolError('NOT_FOUND', `No approver or viewer sign-in ${id}`, {
      field: 'id',
    });
  if (before.revokedAt && (await revokeHolds(fyo, id)))
    throw new AgentToolError(
      'CONFLICT',
      `Sign-in ${id} was revoked already; a revocation is never undone`,
      { field: 'id', revokedAt: before.revokedAt }
    );
  const revokedAt = new Date();
  const putBack = refuseFromNow(fyo, before);
  let lapsed: LapsedApproval[] = [];
  try {
    lapsed = await withDbTransaction(fyo, () =>
      writeRevoke(fyo, before, who, revokedAt)
    );
  } catch (e) {
    putBack();
    throw e;
  }
  await keepRevoke(fyo);
  return { credential: (await getCredential(fyo, id))!, lapsed };
}

/** The live sign-in that a new one replaces: the same person's, and kind. */
async function toReplace(
  fyo: Fyo,
  id: unknown,
  { kind, fullName }: { kind: PersonKind; fullName: string }
): Promise<CredentialRow> {
  const old = typeof id === 'string' ? await getCredential(fyo, id) : null;
  if (old && !old.revokedAt && old.kind === kind)
    if (samePrincipal(old.fullName, fullName)) return old;
  throw new AgentToolError(
    'VALIDATION_ERROR',
    `replaces: ${String(id)} isn't a sign-in of ${fullName}'s of this kind that is still there. Nothing was changed.`,
    { field: 'replaces' }
  );
}

/**
 * As #65 (agent-dev r117 note 1): refused in memory first, so no request
 * between this and the write gets through. The caller puts it back if the
 * write fails: as it was in memory, whatever the file says by then.
 */
function refuseFromNow(
  fyo: Fyo,
  { id }: CredentialRow
): () => void {
  const was = loadedSignInOf(fyo, id);
  // Not read into memory: nobody gets in with it.
  if (!was) return () => undefined;
  noteRevoked(fyo, id, true);
  return () => noteRevoked(fyo, id, was.revoked);
}

/** The revoke in the file, what lapses with it, and its record: together. */
async function writeRevoke(
  fyo: Fyo,
  { id, kind, fullName }: CredentialRow,
  who: ApproverAct,
  revokedAt: Date,
  { isRecorded = false, with: partOf }: Partial<EndedSignIn> = {}
): Promise<LapsedApproval[]> {
  const doc = await fyo.doc.getDoc(ModelNameEnum.ApproverCredential, id, {
    skipDocumentCache: true,
  });
  await doc.setMultiple({
    revokedAt,
    revokedBy: who.approverId,
    revokeReason: who.reason,
  });
  await doc.sync();
  const open = kind === 'approver' ? await openApprovalsOf(fyo, id) : [];
  for (const l of open)
    await recordApprovalEvent(fyo, {
      approval: l.id,
      kind: 'lapsed',
      schemaName: l.schemaName,
      name: l.name,
      code: 'APPROVER_REVOKED',
      message: `approved with ${fullName}'s approver sign-in ${id}, revoked by ${who.approverId} before it posted: ${who.reason}`,
      agentId: `human:${who.approverId}`,
      callKey: null,
    });
  await signSignIn(fyo, id);
  await endUserOf(fyo, id, who, fullName);
  if (isRecorded) return open;
  await recordRevoke(fyo, {
    approverId: who.approverId,
    approverKind: who.approverKind,
    reason: who.reason,
    id,
    revokedAt: revokedAt.toISOString(),
    detail: {
      credential: id,
      kind,
      fullName,
      lapsed: open.map((l) => l.id),
      ...(partOf ? { with: partOf } : {}),
    },
  });
  return open;
}

/** When a sign-in was revoked, as the file says it; now if that is no date. */
const dateOr = (at: string) =>
  Number.isNaN(Date.parse(at)) ? new Date() : new Date(at);

/**
 * Issue 359: the owner confirms which approval rules apply. The sign-ins that
 * this ends are revoked with it, as `revokeCredential` does: all of it is
 * written, or nothing. So are those that were revoked before and whose rows
 * don't say so any more, as in an older file put back: at the time it was.
 */
export const confirmRules = (
  fyo: Fyo,
  act: Parameters<typeof confirmApprovalRules>[1]
): Promise<{ actionId: string }> =>
  endingSignIns(fyo, act, (revoke) => confirmApprovalRules(fyo, act, revoke));

/** Issue 360: the owner goes on with an older file: the same, with it. */
export const acceptOlderFile = (
  fyo: Fyo,
  act: Parameters<typeof goOnWithOlderFile>[1]
): Promise<{ actionId: string }> =>
  endingSignIns(fyo, act, (revoke) => goOnWithOlderFile(fyo, act, revoke));

async function endingSignIns<T>(
  fyo: Fyo,
  act: ApproverAct,
  run: (revoke: (ended: EndedSignIn[]) => Promise<void>) => Promise<T>
): Promise<T> {
  await loadPersonCredentials(fyo);
  const refused = new Map<string, () => void>();
  try {
    return await run(async (ended) => {
      const rows: CredentialRow[] = [];
      for (const { id } of ended) rows.push((await getCredential(fyo, id))!);
      for (const row of rows) refused.set(row.id, refuseFromNow(fyo, row));
      for (const [i, end] of ended.entries())
        await writeRevoke(fyo, rows[i], act, dateOr(end.at), end);
    });
  } catch (e) {
    // The confirmation can be written and its copy beside the file not.
    for (const [id, putBack] of refused)
      if (!(await getCredential(fyo, id))?.revokedAt) putBack();
    throw e;
  }
}
