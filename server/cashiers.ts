/**
 * Pacioli (#65, plan-65 section 1, lead tools-task r75/r76): the company's
 * approver makes, lists and revokes its cashiers' draft-only sign-ins.
 *
 * - The token, `pacioli-cashier-` + 32 random bytes (hex), is answered once
 *   and never stored, logged or put in a URL: only its SHA-256 digest is
 *   kept (TillCashier.tokenDigest). A lost one is revoked and made again.
 * - A cashier and its audit row (ApproverAction `cashier_create` /
 *   `cashier_revoke`, in that company's own log) are written together, in
 *   one transaction.
 * - The company's cashiers in memory (agent-tools/cashierCredential.ts)
 *   follow each write, so a revoked sign-in is refused from the next
 *   request.
 */
import { randomBytes } from 'crypto';
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import {
  CASHIER_TOKEN_PREFIX,
  cashierDigestHex,
  companyHasLiveCashiers,
  loadCashiers,
  noteCashier,
} from '../agent-tools/cashierCredential';
import { agentKeyAlways } from '../agent-tools/agentKeyAlways';
import { recordedCashierRevokes } from '../agent-tools/cashierRow';
import { CashierState, cashierStates } from '../agent-tools/cashierSignIns';
import {
  recordApproverAction,
  samePrincipal,
} from '../agent-tools/selfApproval';
import { isCashierSigned, signCashier } from '../agent-tools/signInSignature';
import { companies } from './companies';
import { HttpError } from './http';

export interface ApproverAct {
  approverId: string;
  approverKind: 'human' | 'delegate';
  reason: string;
}

export interface CashierRow {
  id: string;
  fullName: string;
  madeAt: string | null;
  madeBy: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
  /**
   * Issue 398: why this live sign-in should be made new: the owner's key
   * hasn't signed it as it is. It still opens the till in this version.
   */
  makeNew?: Exclude<CashierState['signing'], 'signed'>;
  /** Their till session that isn't posted yet: it stays with this sign-in. */
  openSession?: string;
  /** It is closed and waits for the owner to approve and post it. */
  sessionWaits?: true;
}

/** The company's cashiers, oldest first: never a digest. */
export async function listCashiers(fyo: Fyo): Promise<CashierRow[]> {
  const states = await cashierStates(fyo);
  return states.map(({ signing, openSession, sessionWaits, ...row }) => ({
    ...row,
    ...(!row.revokedAt && signing && signing !== 'signed'
      ? { makeNew: signing }
      : {}),
    ...(!row.revokedAt && openSession ? { openSession } : {}),
    ...(!row.revokedAt && sessionWaits ? { sessionWaits } : {}),
  }));
}

/** A person's name as typed: 1 to 140 characters, composed, no controls. */
export function cashierName(value: unknown): string {
  const name = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  // eslint-disable-next-line no-control-regex
  if (!name || name.length > 140 || /[\u0000-\u001f\u007f]/.test(name))
    throw new HttpError(
      400,
      'cashier_fields',
      "fullName: the cashier's name, 1 to 140 characters"
    );
  return name;
}

async function freshId(fyo: Fyo): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const id = `CSH-${randomBytes(4).toString('hex')}`;
    if (!(await fyo.db.exists(ModelNameEnum.TillCashier, id))) return id;
  }
  throw new HttpError(500, 'cashier_id', 'No free cashier id; try again');
}

/**
 * lead r78: the words for the Human when the one open company gets its first
 * live cashier, since nothing else hands the agent its token: from then on
 * the agent tools need it on this machine too (lead r77). That company is
 * always main (main is always open).
 * #68 (lead r85): no file path; the approver shows the token instead.
 */
export const AGENT_TOKEN_NOTE =
  "From now on, agents need this company's agent token on this machine too. Show it (POST /api/agent-token) and give it to your agent.";

/** A new cashier: the row, its audit, and the token (answered once). */
export async function makeCashier(
  fyo: Fyo,
  fullName: string,
  who: ApproverAct,
  /** Issue 398: this person's sign-in that ends with it, in one go. */
  replaces?: unknown
): Promise<{
  cashier: CashierRow;
  token: string;
  agentTokenNowRequired?: true;
  agentTokenNote?: string;
}> {
  await loadCashiers(fyo);
  // lead r78/r80 (verifier-2 r63 note 1): the first live cashier (none, or
  // all revoked) of the one company open: the only case where the agent
  // tools answered on loopback without a token. With several companies the
  // token was required already, so the note would say nothing new. Nor with
  // the owner's setting on (issue 363).
  const first =
    !companyHasLiveCashiers(fyo) &&
    companies().length === 1 &&
    !(await agentKeyAlways(fyo)).always;
  const token = `${CASHIER_TOKEN_PREFIX}${randomBytes(32).toString('hex')}`;
  const tokenDigest = cashierDigestHex(token);
  const id = await freshId(fyo);
  const madeAt = new Date();
  const old =
    replaces === undefined ? null : await toReplace(fyo, replaces, fullName);
  const write = async () => {
    if (old) await writeRevoke(fyo, old.id, who, madeAt);
    await fyo.doc
      .getNewDoc(ModelNameEnum.TillCashier, {
        name: id,
        fullName,
        tokenDigest,
        madeAt,
        madeBy: who.approverId,
      })
      .sync();
    await signCashier(fyo, id);
    await recordApproverAction(fyo, {
      action: 'cashier_create',
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: { cashier: id, fullName, ...(old ? { replaces: old.id } : {}) },
    });
  };
  // For a moment both are refused: the new one is known only once it is
  // written.
  if (old) await refusedWhile(fyo, old, () => withDbTransaction(fyo, write));
  else await withDbTransaction(fyo, write);
  noteCashier(fyo, { id, fullName, tokenDigest, revoked: false });
  return {
    cashier: {
      id,
      fullName,
      madeAt: madeAt.toISOString(),
      madeBy: who.approverId,
      revokedAt: null,
      revokedBy: null,
      revokeReason: null,
    },
    token,
    ...(first
      ? {
          agentTokenNowRequired: true as const,
          agentTokenNote: AGENT_TOKEN_NOTE,
        }
      : {}),
  };
}

/** Revoked from the next request on; never undone. */
export async function revokeCashier(
  fyo: Fyo,
  id: string,
  who: ApproverAct
): Promise<CashierRow> {
  await loadCashiers(fyo);
  if (!(await fyo.db.exists(ModelNameEnum.TillCashier, id)))
    throw new HttpError(404, 'cashier_not_found', `No cashier ${id}`);
  const doc = await fyo.doc.getDoc(ModelNameEnum.TillCashier, id, {
    skipDocumentCache: true,
  });
  if (doc.revokedAt || (await recordedCashierRevokes(fyo)).has(id))
    throw new HttpError(
      409,
      'cashier_revoked',
      `Cashier ${id} was revoked already; a revocation is never undone`
    );
  const entry = {
    id,
    fullName: String(doc.fullName ?? ''),
    tokenDigest: String(doc.tokenDigest ?? ''),
  };
  await refusedWhile(fyo, entry, () =>
    withDbTransaction(fyo, () => writeRevoke(fyo, id, who, new Date()))
  );
  const [row] = (await listCashiers(fyo)).filter((c) => c.id === id);
  return row;
}

interface LiveCashier {
  id: string;
  fullName: string;
  tokenDigest: string;
}

/**
 * agent-dev r117 note 1: refused in memory first, so no request between the
 * write and the note gets through; restored if the write fails.
 */
async function refusedWhile(
  fyo: Fyo,
  cashier: LiveCashier,
  write: () => Promise<void>
): Promise<void> {
  noteCashier(fyo, { ...cashier, revoked: true });
  try {
    await write();
  } catch (e) {
    noteCashier(fyo, { ...cashier, revoked: false });
    throw e;
  }
}

/**
 * The revoke and its record. Issue 398: the row is signed again only if it
 * was signed as it stood; the revoke counts by its record in any case.
 */
async function writeRevoke(
  fyo: Fyo,
  id: string,
  who: ApproverAct,
  revokedAt: Date
): Promise<void> {
  const wasSigned = await isCashierSigned(fyo, id);
  const doc = await fyo.doc.getDoc(ModelNameEnum.TillCashier, id, {
    skipDocumentCache: true,
  });
  await doc.setMultiple({
    revokedAt,
    revokedBy: who.approverId,
    revokeReason: who.reason,
  });
  await doc.sync();
  if (wasSigned) await signCashier(fyo, id);
  await recordApproverAction(fyo, {
    action: 'cashier_revoke',
    approverId: who.approverId,
    approverKind: who.approverKind,
    reason: who.reason,
    detail: { cashier: id, fullName: doc.fullName },
  });
}

/** The live sign-in that a new one replaces: the same person's. */
async function toReplace(
  fyo: Fyo,
  id: unknown,
  fullName: string
): Promise<LiveCashier> {
  const old = (await cashierStates(fyo)).find((c) => c.id === id);
  if (old && !old.revokedAt && samePrincipal(old.fullName, fullName)) {
    const doc = await fyo.doc.getDoc(ModelNameEnum.TillCashier, old.id, {
      skipDocumentCache: true,
    });
    return {
      id: old.id,
      fullName: old.fullName,
      tokenDigest: String(doc.tokenDigest ?? ''),
    };
  }
  throw new HttpError(
    400,
    'cashier_replaces',
    `replaces: ${String(
      id
    )} isn't a sign-in of ${fullName}'s that is still there. Nothing was changed.`
  );
}
