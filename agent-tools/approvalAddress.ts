/**
 * Issue 360: where people approve on their own device: the address of the
 * approval pages, and the certificate of the web server that is the only way
 * to them (server/approvalListener.ts).
 *
 * Both are the owner's, set through the approval settings. With passkeys, a
 * change waits for the owner's passkey like every other (passkeyChanges.ts).
 *
 * - The passkeys' name is the address's host, exactly. A passkey works under
 *   no other name, so a new address asks for the recovery code as well: it
 *   registers the first passkey there.
 * - A new certificate doesn't end the old one. That ends when somebody has
 *   signed in through the new one, so a mistyped one locks nobody out.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { isIP } from 'net';
import { AgentToolError, validationError } from './errors';
import { recordApproverAction } from './selfApproval';

const SETTINGS = ModelNameEnum.AccountingSettings;

export interface ApprovalAddress {
  /** `https://books.example`, as the browser says it. */
  origin: string | null;
  /** The passkeys' name: the host of it. */
  rpId: string | null;
  /** The web server's certificate, by its SHA-256 (`AB:CD:…`). */
  certificate: string | null;
  /** The one before, until the new one was used once. */
  oldCertificate: string | null;
  /** When the certificate was changed. */
  changedAt: string | null;
}

export interface ApprovalAddressInput {
  origin?: string;
  /** Its SHA-256 fingerprint, with or without colons. */
  certificate?: string;
  /** Ends the old one now. */
  endOldCertificate?: boolean;
}

interface Who {
  approverId: string;
  approverKind: 'human' | 'delegate';
  reason: string;
}

const wrong = (field: string, message: string) =>
  validationError([{ field: `approvalAddress.${field}`, message }]);

/** `AB:CD:…` of a SHA-256 fingerprint however it is written, or null. */
export function fingerprintOf(value: string): string | null {
  const hex = value
    .trim()
    .replace(/^sha-?256(\s+fingerprint)?\s*[=:]\s*/i, '')
    .replace(/[:\s]/g, '')
    .toUpperCase();
  return /^[0-9A-F]{64}$/.test(hex) ? hex.match(/../g)!.join(':') : null;
}

/** An address that passkeys can work under, as a browser writes it. */
function originOf(value: string): { origin: string; rpId: string } {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw wrong('origin', 'an address such as https://approve.example.com');
  }
  const { hostname, origin } = url;
  // Only to try it out: a browser takes passkeys there without HTTPS.
  const trial = url.protocol === 'http:' && hostname === 'localhost';
  if (url.protocol !== 'https:' && !trial)
    throw wrong('origin', 'it has to start with https://');
  if (url.username || url.password || url.search || url.hash)
    throw wrong('origin', 'only the address, without a sign-in or a question');
  if (url.pathname !== '/')
    throw wrong('origin', 'only the address, without a path after the name');
  if (isIP(hostname.replace(/^\[|\]$/g, '')) || hostname.endsWith('.'))
    throw wrong('origin', 'a name, not a number: passkeys need one');
  if (!trial && !hostname.includes('.'))
    throw wrong('origin', 'the whole name, such as approve.example.com');
  return { origin, rpId: hostname };
}

interface Certificates {
  now: string;
  before: string | null;
  changedAt: string;
}
function certificatesIn(value: unknown): Certificates | null {
  try {
    const { now, before, changedAt } = JSON.parse(
      String(value)
    ) as Certificates;
    if (fingerprintOf(now) !== now) return null;
    if (before !== null && fingerprintOf(before) !== before) return null;
    return { now, before, changedAt: String(changedAt) };
  } catch {
    return null;
  }
}

/** From the file each time: nothing kept in memory says who may come in. */
export async function approvalAddress(fyo: Fyo): Promise<ApprovalAddress> {
  const rows = (await fyo.db.getSingleValues(
    { fieldname: 'approvalOrigin', parent: SETTINGS },
    { fieldname: 'approvalRpId', parent: SETTINGS },
    { fieldname: 'approvalProxyCert', parent: SETTINGS }
  )) as { fieldname: string; value: unknown }[];
  const value = (fieldname: string) => {
    const v = rows.find((r) => r.fieldname === fieldname)?.value;
    return v ? String(v) : null;
  };
  const certificates = certificatesIn(value('approvalProxyCert'));
  return {
    origin: value('approvalOrigin'),
    rpId: value('approvalRpId'),
    certificate: certificates?.now ?? null,
    oldCertificate: certificates?.before ?? null,
    changedAt: certificates?.changedAt ?? null,
  };
}

/** For the settings page: nothing before somebody sets it. */
export async function approvalAddressSettings(
  fyo: Fyo
): Promise<{ approvalAddress?: ApprovalAddress }> {
  const address = await approvalAddress(fyo);
  return address.origin || address.certificate
    ? { approvalAddress: address }
    : {};
}

/** Sets them; nothing if they are that already. The owner's, as a Human. */
export async function setApprovalAddress(
  fyo: Fyo,
  input: ApprovalAddressInput,
  who: Who,
  now = new Date()
): Promise<{ changed: boolean; actionId: string | null }> {
  if (who.approverKind !== 'human')
    throw new AgentToolError(
      'OWNER_ONLY',
      "approvalAddress: only the owner sets where approvals are signed, with the owner's approver key as a Human; a Delegate can't. Nothing was changed.",
      { field: 'approverKind', route: 'settings' }
    );
  return withDbTransaction(fyo, async () => {
    const before = await approvalAddress(fyo);
    const after = { ...before };
    if (input.origin !== undefined)
      Object.assign(after, originOf(input.origin));
    if (input.certificate !== undefined) {
      const certificate = fingerprintOf(input.certificate);
      if (!certificate)
        throw wrong(
          'certificate',
          "the SHA-256 fingerprint of the web server's certificate: 64 letters and digits, with or without colons"
        );
      if (certificate !== before.certificate)
        Object.assign(after, {
          certificate,
          // One that nobody has used yet never becomes the old one.
          oldCertificate:
            before.oldCertificate === certificate
              ? null
              : before.oldCertificate ?? before.certificate,
          changedAt: now.toISOString(),
        });
    }
    if (input.endOldCertificate) after.oldCertificate = null;
    return keep(fyo, before, after, 'set_approval_address', who);
  });
}

/**
 * Somebody signed in through the new certificate, so it is the right one:
 * the old one ends. True if it did now.
 */
export async function newCertificateUsed(
  fyo: Fyo,
  certificate: string,
  approverId: string
): Promise<boolean> {
  return withDbTransaction(fyo, async () => {
    const before = await approvalAddress(fyo);
    if (!before.oldCertificate || before.certificate !== certificate)
      return false;
    const { changed } = await keep(
      fyo,
      before,
      { ...before, oldCertificate: null },
      'approval_certificate_used',
      {
        approverId,
        approverKind: 'human',
        reason: 'The first sign-in through the new certificate',
      }
    );
    return changed;
  });
}

async function keep(
  fyo: Fyo,
  before: ApprovalAddress,
  after: ApprovalAddress,
  action: 'set_approval_address' | 'approval_certificate_used',
  who: Who
): Promise<{ changed: boolean; actionId: string | null }> {
  const changes = (Object.keys(after) as (keyof ApprovalAddress)[]).filter(
    (k) => k !== 'changedAt' && after[k] !== before[k]
  );
  if (!changes.length) return { changed: false, actionId: null };
  const { origin, rpId, certificate, oldCertificate, changedAt } = after;
  // Past the model, which refuses every other change (guardPasskeySettings).
  await fyo.db.update(SETTINGS, {
    approvalOrigin: origin,
    approvalRpId: rpId,
    approvalProxyCert: certificate
      ? JSON.stringify({ now: certificate, before: oldCertificate, changedAt })
      : null,
  });
  await fyo.singles.AccountingSettings?.load();
  const pick = (a: ApprovalAddress) =>
    Object.fromEntries(changes.map((k) => [k, a[k]]));
  const actionId = await recordApproverAction(fyo, {
    action,
    ...who,
    detail: { from: pick(before), to: pick(after) },
  });
  return { changed: true, actionId };
}
