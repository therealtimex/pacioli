/**
 * Issue 360: the owner's own device signs what changes the approval rules,
 * for the specs. All names are made up.
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */
import { createHash, createHmac, randomBytes } from 'crypto';
import { saveApprovalRules, SignedOnDevice } from '../approvalRules';
import { challengeFor } from '../passkeyCheck';
import { readPasskeys } from '../passkeys';
import { ChangeStatement, statementTimes } from '../passkeyStatements';
import type { VersionToSign } from '../passkeyVersion';
import { canonical } from '../store';
import { Device, RP_ID } from './passkeyDevice360';
import { Company, TOKEN } from './rulesCompany359';

export const ACT = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  credential: 'owner',
  reason: 'synthetic',
};
/* A version of the rules, as its row is hashed and signed. */

export const sha256 = (s: string) =>
  createHash('sha256').update(s).digest('hex');

export const SIGNED = [
  'version',
  'rules',
  'people',
  'prevHash',
  'cause',
  'reason',
  'took',
  'setAside',
  'setBy',
  'setAt',
  'actionId',
  'keyId',
  'passkey',
  'passkeyStatement',
  'passkeyAssertion',
];
const payload = (row: any) =>
  canonical({
    v: 'rules-1',
    ...Object.fromEntries(SIGNED.map((c) => [c, row[c] ?? undefined])),
  });
/** Signed with the approver key, as whoever can read it could. */
export function sealed(row: any) {
  const signature = createHmac('sha256', TOKEN)
    .update(payload(row))
    .digest('hex');
  return { row: { ...row, signature }, hash: hashOf({ ...row, signature }) };
}
export const hashOf = (row: any) =>
  sha256(canonical([payload(row), row.signature ?? null]));

/** With what, and what the statement says otherwise. */
export interface How {
  device?: Device;
  /** What it signs instead; `v` also of an act there isn't yet. */
  change?: Partial<Omit<ChangeStatement, 'v'>> & { v?: string };
}

export function signer({ fyo }: Pick<Company, 'fyo'>, phone: Device) {
  const signs = async (
    v: VersionToSign,
    at: Date,
    { device = phone, change = {} }: How = {}
  ) => {
    const statement = {
      v: 'passkey-change-1',
      chain: (await readPasskeys(fyo)).id!,
      company: { id: 'main', name: 'Công ty Hoa Sen' },
      rpId: RP_ID,
      approverCredential: 'owner',
      passkey: device.key.credentialId,
      ...statementTimes(at),
      change: 'CHG-0001',
      route: '/api/approvals/rules',
      member: 'rules',
      proposedBy: 'human-1',
      ...v,
      ...change,
    } as ChangeStatement;
    const challenge = challengeFor(randomBytes(32), statement);
    return {
      passkey: statement.passkey,
      passkeyStatement: canonical(statement),
      passkeyAssertion: JSON.stringify(device.sign({ challenge })),
    };
  };
  /** An act of the owner's, first shown and then signed on the device. */
  const signed = async <T>(
    run: (passkey: SignedOnDevice) => Promise<T>,
    how: How = {}
  ): Promise<T> => {
    const now = new Date();
    const at = now.toISOString();
    let shown: VersionToSign | null = null;
    try {
      // Nothing to sign: it is done, or no version comes of it.
      return await run({
        at,
        sign: (v) => {
          shown = v;
          throw new Error('shown');
        },
      });
    } catch (e) {
      if (!shown) throw e;
    }
    const columns = await signs(shown, now, how);
    return run({
      at,
      sign: (v) => {
        if (canonical(v) !== canonical(shown)) throw new Error('changed');
        return columns;
      },
    });
  };
  const save = (list: object[], how: How = {}) =>
    signed(
      (passkey) => saveApprovalRules(fyo, { rules: list, ...ACT, passkey }),
      how
    );
  return { signs, signed, save };
}
