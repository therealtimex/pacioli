/**
 * Secret inputs in the tool-call log (#31, lead r28).
 *
 * Every write call is recorded whole in its `AgentToolCall` row: `request`
 * (what the activity log and the tool-call list show) and `requestHash`
 * (what an idempotent replay compares). A tool that takes a secret, such as
 * a 1099 payee's TIN in `set_party_1099`, names it in its definition
 * (`WriteTool.secretInputs`), and then:
 *
 * - **the stored `request`** keeps it masked: every character but the last
 *   four becomes `*` (`*****1234`), and a value shorter than 8 all `*`;
 * - **the `requestHash`** is taken with it replaced by an HMAC-SHA256 keyed
 *   by the company's redaction key (`Misc.redactionKey`). A plain hash of a
 *   9-digit number could be reversed by trying them all; the keyed one
 *   can't without the key, which no tool or view returns. The same value
 *   keeps the same hash, so a replay still matches and a different value
 *   under the same idempotency key is still refused.
 *
 * The key is made once per company (32 random bytes from `crypto`, set by
 * the core only: the field is readOnly), and never changes: changing it
 * would make every earlier call's hash differ. The HMAC also covers the
 * tool's name (`tool \0 field \0 value`), so renaming a tool with secret
 * inputs changes its hashes: a renamed tool is retired (RETIRED_TOOLS),
 * never given a new name in place. It is made in a step of its
 * own and committed before the call records or runs anything
 * (ensureRedactionKey, core-dev-2's #31 note 2): made inside a transaction
 * that then rolled back, it would be gone while a hash computed with it was
 * kept. It is read back from the database, never from a cached single.
 */
import { createHmac, randomBytes } from 'crypto';
import type { Fyo } from 'fyo';
import { inDbTransaction } from 'models/dbTransaction';
import { AgentToolError } from './errors';
import type { WriteTool } from './types';

/**
 * All but the last four characters as `*`. A value shorter than 8 (a typo
 * of a TIN) is all `*`, so the last four never give away most of it.
 */
export function maskSecret(value: string): string {
  return value.length >= 8
    ? '*'.repeat(value.length - 4) + value.slice(-4)
    : '*'.repeat(value.length);
}

/** Null: this company has none yet. */
export async function storedKey(fyo: Fyo): Promise<string | null> {
  const rows = await fyo.db.getSingleValues({
    fieldname: 'redactionKey',
    parent: 'Misc',
  });
  const value = rows[0]?.value;
  return typeof value === 'string' && value ? value : null;
}

/**
 * The company's redaction key, made and committed first if there is none.
 * Refused inside a transaction (inDbTransaction): a key made there could be
 * rolled back after a hash was taken with it.
 */
export async function ensureRedactionKey(fyo: Fyo): Promise<string> {
  const stored = await storedKey(fyo);
  if (stored) return stored;
  if (inDbTransaction(fyo)) {
    // agent-dev's r74 note 1: what to do, not a bare Error.
    throw new AgentToolError(
      'EXECUTION_ERROR',
      'This company has no redaction key yet, and it is made in a step of its own, outside a database transaction (#31): call the tool again when no transaction is open (not from inside withDbTransaction). Nothing was recorded.',
      { coreError: 'RedactionKeyInTransaction' }
    );
  }
  const misc = await fyo.doc.getDoc('Misc');
  await misc.setAndSync('redactionKey', randomBytes(32).toString('hex'));
  const made = await storedKey(fyo);
  if (!made) {
    throw new AgentToolError(
      'EXECUTION_ERROR',
      'The redaction key could not be stored (#31); nothing was recorded. Call the tool again; if it fails again, check the company file can be written.',
      { coreError: 'RedactionKeyNotStored' }
    );
  }
  return made;
}

const secretsOf = (tool: WriteTool, input: Record<string, unknown>) =>
  (tool.secretInputs ?? []).filter((f) => typeof input[f] === 'string');

/** The request as the log keeps it: each secret masked, `notLogged` gone. */
export function loggedRequest(
  tool: WriteTool,
  request: Record<string, unknown>
): Record<string, unknown> {
  const secrets = secretsOf(tool, request);
  const gone = tool.notLogged ?? [];
  if (!secrets.length && !gone.length) return request;
  const out = { ...request };
  for (const f of secrets) out[f] = maskSecret(request[f] as string);
  for (const f of gone) {
    delete out[f];
    const value = request[f];
    if (typeof value === 'string' || Array.isArray(value))
      out[`${f}Length`] = value.length;
  }
  return out;
}

/** The input the request hash is taken over: each secret keyed-hashed. */
export async function hashedInput(
  fyo: Fyo,
  tool: WriteTool,
  input: Record<string, unknown>,
  /** The key the caller already has (invoke), saving a second read. */
  knownKey?: string
): Promise<Record<string, unknown>> {
  const secrets = secretsOf(tool, input);
  if (!secrets.length) return input;
  const key = knownKey ?? (await ensureRedactionKey(fyo));
  const out = { ...input };
  for (const f of secrets) {
    out[f] = `hmac-sha256:${createHmac('sha256', key)
      .update(`${tool.name}\0${f}\0${input[f] as string}`)
      .digest('hex')}`;
  }
  return out;
}
