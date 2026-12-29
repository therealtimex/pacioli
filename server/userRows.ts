/**
 * Issue 414: the rows of the users and their browsers, as every act on them
 * writes them (server/users.ts, server/people.ts): stored, then signed with the
 * approver key over just that, in one transaction.
 */
import { randomBytes } from 'crypto';
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { recordApprovalEvent } from '../agent-tools/approvalEvents';
import { keyIdFor } from '../agent-tools/approvals';
import { AgentToolError } from '../agent-tools/errors';
import {
  LapsedApproval,
  openApprovalsByBrowser,
} from '../agent-tools/openApprovals';
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  PasswordsBusy,
} from '../agent-tools/passwords';
import { APPROVER_BROWSER_ENDED } from '../agent-tools/signInEnd';
import {
  BrowserRow,
  browserRows,
  approverSignIns,
  browserSignature,
  isCopyOfCompany,
  isUserSigned,
  noteEnded,
  notEndedYet,
  OWNER_SIGN_IN,
  UserRow,
  userRows,
  userSignature,
} from '../agent-tools/signInUsers';
import type { ApproverAct } from './cashiers';
import {
  accountKey,
  confirmations,
  personKey,
} from '../agent-tools/peopleConfirmed';
import { confirmedBy, openOf } from '../agent-tools/peopleLapse';

export const USER = ModelNameEnum.SignInUser;
export const BROWSER = ModelNameEnum.SignInBrowser;
export const newId = (prefix: string) =>
  `${prefix}-${randomBytes(8).toString('hex').toUpperCase()}`;

export const refusedField = (field: string, message: string, reason?: string) =>
  new AgentToolError('VALIDATION_ERROR', `${field}: ${message}`, {
    field,
    ...(reason ? { reason } : {}),
    issues: [{ field, message }],
  });

export const textOf = (value: unknown, field: string): string => {
  if (typeof value !== 'string' || !value)
    throw refusedField(field, 'required');
  return value;
};

export const FAULTS = {
  short: `at least ${PASSWORD_MIN} characters`,
  long: `at most ${PASSWORD_MAX} characters`,
  guessable:
    'easy to guess: it is mostly a common word, a name or a row of keys',
};

/** Too many at once is told as what it is: come again in a moment. */
export async function busyTold<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof PasswordsBusy)
      throw new AgentToolError('SIGN_IN_WAIT', error.message, {
        waitSeconds: 5,
      });
    throw error;
  }
}

export const refuseInCopy = (fyo: Fyo) => {
  if (isCopyOfCompany(fyo))
    throw new AgentToolError(
      'CONFLICT',
      "This is a copy of a company. Nobody signs in to a copy with a password: use the copy's own approver key.",
      { reason: 'company_copy' }
    );
};

/* ------------------------------------------------------------------ */
/* Signed rows                                                          */
/* ------------------------------------------------------------------ */

export type Values = Record<string, string | number | boolean | Date | null>;

export async function writeRow(
  fyo: Fyo,
  table: string,
  id: string,
  values: Values
) {
  const doc = await fyo.doc.getDoc(table, id, { skipDocumentCache: true });
  await doc.setMultiple(values);
  await doc.sync();
}

/**
 * The user's row in the file, if today's key signed it as it stands there. Asked
 * before a change signs it again: what another program wrote into the file while
 * it was open must not be signed with it.
 */
export async function signedUser(
  fyo: Fyo,
  key: string,
  id: string
): Promise<UserRow | null> {
  const [row] = await userRows(fyo, id);
  return row && isUserSigned(key, row) ? row : null;
}

/** As it is stored, then signed over just that, in this transaction. */
export async function signUser(
  fyo: Fyo,
  key: string,
  id: string
): Promise<UserRow> {
  await writeRow(fyo, USER, id, { keyId: keyIdFor(key) });
  const [row] = await userRows(fyo, id);
  await writeRow(fyo, USER, id, { signature: userSignature(key, row) });
  return (await userRows(fyo, id))[0];
}
export async function signBrowser(
  fyo: Fyo,
  key: string,
  id: string
): Promise<BrowserRow> {
  await writeRow(fyo, BROWSER, id, { keyId: keyIdFor(key) });
  const [row] = await browserRows(fyo, id);
  const isApprovers = (await approverSignIns(fyo)).has(String(row.signIn));
  await writeRow(fyo, BROWSER, id, {
    signature: browserSignature(key, row, isApprovers),
  });
  return (await browserRows(fyo, id))[0];
}

/** Refused from now on, also while it is written; again as before if not. */
export async function ending<T>(
  fyo: Fyo,
  ids: string[],
  write: () => Promise<T>
): Promise<T> {
  const fresh = notEndedYet(fyo, ids);
  noteEnded(fyo, fresh);
  try {
    return await withDbTransaction(fyo, write);
  } catch (error) {
    noteEnded(fyo, fresh, false);
    throw error;
  }
}

/** The act is in the file: a full disk here undoes nothing, and is said. */
export function keepBeside(write: () => void): void {
  try {
    write();
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(
      '[pacioli] what ended is recorded in the company file, but not beside it (sign-ins.json): an older company file put back could bring it back:',
      (error as Error).message
    );
  }
}

export const isOpen = (row: { endedAt: unknown }) => !row.endedAt;

/**
 * Ends these rows and signs them so. As they stand in the file, whoever wrote
 * them: an ended row lets nobody in, so signing one vouches for its end only.
 */
export async function endRows(
  fyo: Fyo,
  key: string,
  rows: { users?: UserRow[]; browsers: BrowserRow[] },
  by: string,
  endReason: string
) {
  const values = { endedAt: new Date(), endedBy: by, endReason };
  for (const { name } of rows.users ?? []) {
    await writeRow(fyo, USER, String(name), values);
    await signUser(fyo, key, String(name));
  }
  for (const { name } of rows.browsers) {
    await writeRow(fyo, BROWSER, String(name), values);
    await signBrowser(fyo, key, String(name));
  }
}
/**
 * What was approved in these browsers and hasn't posted lapses, each written
 * down in the same transaction. Where the owner ends them, or makes the account
 * anew: never for the person's own sign-out or new password. `signedOut`: those
 * of them that had ended before and still had something open.
 */
export async function lapseWhatTheyApproved(
  fyo: Fyo,
  browsers: BrowserRow[],
  who: ApproverAct
): Promise<{ lapsed: string[]; signedOut: string[] }> {
  const lapsed: LapsedApproval[] = [];
  const byBrowser = await openApprovalsByBrowser(fyo);
  const its = browsers.filter((b) => byBrowser.has(String(b.name)));
  for (const row of its) {
    const id = String(row.name);
    for (const open of byBrowser.get(id)!) {
      await recordApprovalEvent(fyo, {
        approval: open.id,
        kind: 'lapsed',
        schemaName: open.schemaName,
        name: open.name,
        code: APPROVER_BROWSER_ENDED,
        message: isOpen(row)
          ? `approved in the signed-in browser ${id}, ended by ${who.approverId} before it posted: ${who.reason}`
          : `approved in the browser ${id}, which had signed out; taken back by ${who.approverId} before it posted: ${who.reason}`,
        agentId: `human:${who.approverId}`,
        callKey: null,
      });
      lapsed.push(open);
    }
  }
  return {
    lapsed: lapsed.map((l) => l.id),
    signedOut: idsOf(its.filter((b) => !isOpen(b))),
  };
}

/**
 * Beforehand: what would lapse, by the owner's browser it was approved in; also
 * one that has signed out since.
 */
export async function wouldLapse(fyo: Fyo): Promise<Map<string, string[]>> {
  const byBrowser = await openApprovalsByBrowser(fyo);
  return new Map(
    idsOf((await browserRows(fyo)).filter((b) => b.signIn === OWNER_SIGN_IN))
      .filter((id) => byBrowser.has(id))
      .map((id) => [id, byBrowser.get(id)!.map((o) => o.id)])
  );
}
/**
 * Issue 414 U3.2b (the Lead's D2, and of 29 Dec): who waits again if an
 * owner's passkey is revoked, by that passkey's credential id: each person it
 * confirmed, with what that account approved that isn't posted yet. It lapses
 * with the revoke, and the device signs for exactly that list
 * (agent-tools/peopleLapse.ts). The device page names them before the revoke.
 */
export async function waitAgainByPasskey(fyo: Fyo): Promise<
  Map<
    string,
    {
      fullName: string;
      approvals: string[];
      documents: { schemaName: string; name: string }[];
      staysIn: boolean;
    }[]
  >
> {
  const out: Awaited<ReturnType<typeof waitAgainByPasskey>> = new Map();
  // Who lapses: by the signed rows, as a revoke reads them (the Lead's rule);
  // who waits again: by what confirms them now.
  const confirmed = await confirmations(fyo, true);
  if (!confirmed.length) return out;
  const usableNow = await confirmations(fyo);
  const accounts = new Set(
    (await userRows(fyo)).filter(isOpen).map((r) => accountKey(r))
  );
  for (const passkey of new Set(confirmed.map((c) => c.passkey))) {
    const people = confirmedBy(confirmed, passkey);
    const open = await openOf(fyo, people);
    // The same person, also as accounts they had before: named once, each
    // approval once (openOf names every approval once, by the person).
    const isNow = new Map<string, boolean>();
    for (const p of people)
      isNow.set(
        p.fullName,
        !!isNow.get(p.fullName) || accounts.has(personKey(p))
      );
    const mine = [...isNow].flatMap(([fullName, now]) => {
      const its = open.filter((o) => o.by === fullName);
      return now || its.length
        ? [
            {
              fullName,
              approvals: its.map((o) => o.id),
              documents: its.map(({ schemaName, name }) => ({
                schemaName,
                name,
              })),
              staysIn: usableNow.some(
                (c) =>
                  c.passkey !== passkey &&
                  c.person.fullName === fullName &&
                  accounts.has(personKey(c.person))
              ),
            },
          ]
        : [];
    });
    if (mine.length) out.set(passkey, mine);
  }
  return out;
}

export const idsOf = (rows: { name: unknown }[]) =>
  rows.map((r) => String(r.name));
export const digestsOf = (rows: BrowserRow[]) =>
  rows.map((r) => String(r.tokenDigest));
