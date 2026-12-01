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
 * The key is made once per company, on the first call that needs it (32
 * random bytes), and never changes: changing it would make every earlier
 * call's hash differ.
 */
import { createHmac, randomBytes } from 'crypto';
import type { Fyo } from 'fyo';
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

async function redactionKey(fyo: Fyo): Promise<string> {
  const stored = (await fyo.getValue('Misc', 'redactionKey')) as
    | string
    | undefined;
  if (stored) return stored;
  const key = randomBytes(32).toString('hex');
  const misc = await fyo.doc.getDoc('Misc');
  await misc.setAndSync('redactionKey', key);
  return key;
}

const secretsOf = (tool: WriteTool, input: Record<string, unknown>) =>
  (tool.secretInputs ?? []).filter((f) => typeof input[f] === 'string');

/** The request as the log keeps it: each secret masked. */
export function loggedRequest(
  tool: WriteTool,
  request: Record<string, unknown>
): Record<string, unknown> {
  const secrets = secretsOf(tool, request);
  if (!secrets.length) return request;
  const out = { ...request };
  for (const f of secrets) out[f] = maskSecret(request[f] as string);
  return out;
}

/** The input the request hash is taken over: each secret keyed-hashed. */
export async function hashedInput(
  fyo: Fyo,
  tool: WriteTool,
  input: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const secrets = secretsOf(tool, input);
  if (!secrets.length) return input;
  const key = await redactionKey(fyo);
  const out = { ...input };
  for (const f of secrets) {
    out[f] = `hmac-sha256:${createHmac('sha256', key)
      .update(`${tool.name}\0${f}\0${input[f] as string}`)
      .digest('hex')}`;
  }
  return out;
}
